/**
 * MANEJO "DRON" DE LA CÁMARA para el visor del módulo (igual que el 3D del depósito): no gira
 * alrededor de un centro. Arrastrando se apunta a donde se quiere mirar (también para arriba);
 * "Adelante" (o W, o la flecha) va derecho hacia allá, subiendo o bajando solo, y "Atrás" vuelve; la
 * rueda avanza hacia donde está el puntero y el doble clic lleva hasta la pieza tocada.
 *
 * Las vistas de la barra (Frontal, Lateral, Superior, 3D) siguen andando: las mueve CameraRig con
 * OrbitControls (que acá queda sin manejar el mouse). Cuando el dron se mueve, avisa con un "start"
 * para que esa animación se corte, como cuando el usuario toma el control.
 */
import { pieceDrag } from './pieceDrag'
import { attachTouchNav } from './touchNav'
import { useThree } from '@react-three/fiber'
import { useEffect, type MutableRefObject } from 'react'
import * as THREE from 'three'

export type DroneKey = 'forward' | 'back' | 'turnLeft' | 'turnRight' | 'up' | 'down'
export interface DroneBridge {
  /** Mantener apretado (true) o soltar (false) un movimiento: adelante, atrás, girar, subir o bajar. */
  hold(key: DroneKey, on: boolean): void
  /** Un empujón hacia donde se mira (1) o para atrás (-1). */
  nudge(sign: number): void
  /** Acercarse a un punto (por ejemplo, el pallet elegido) y quedar mirándolo, a `dist` metros. */
  goTo?(to: THREE.Vector3, dist?: number): void
  /** Apuntar al rack: quedar mirándolo entero desde donde se está (acercándose si está lejos). */
  aim?(): void
}

interface Controls extends THREE.EventDispatcher<{ start: object; change: object; end: object }> {
  enabled: boolean
  target: THREE.Vector3
  update(): void
}

export function DroneControls({ bounds, bridge }: { bounds: THREE.Box3; bridge?: MutableRefObject<DroneBridge | null> }) {
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const controls = useThree((s) => s.controls) as unknown as Controls | null
  const invalidate = useThree((s) => s.invalidate)

  useEffect(() => {
    if (!controls) return
    controls.enabled = false
    const el = gl.domElement
    const center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3())
    const span = Math.max(size.x, size.y, size.z, 3)
    const ROOM = Math.max(12, span * 1.5)
    const held = new Set<DroneKey>()
    let raf = 0, last = 0, tween = 0, fast = false
    const view = () => camera.getWorldDirection(new THREE.Vector3())
    /** Que la cámara no se vaya lejísimos ni se meta bajo el piso. */
    const keep = () => {
      const p = camera.position
      p.set(Math.min(bounds.max.x + ROOM, Math.max(bounds.min.x - ROOM, p.x)), Math.min(span * 4 + 10, Math.max(0.25, p.y)), Math.min(bounds.max.z + ROOM, Math.max(bounds.min.z - ROOM, p.z)))
    }
    /** El punto "mirado" de OrbitControls va adelante de la cámara (así las vistas de la barra arrancan desde acá). */
    const syncTarget = () => { controls.target.copy(camera.position).addScaledVector(view(), Math.max(1, camera.position.distanceTo(center))) }
    const took = () => { cancelAnimationFrame(tween); controls.dispatchEvent({ type: 'start' }) }
    const toFloor = (d: THREE.Vector3) => (d.y < -0.02 ? camera.position.y / -d.y : Infinity)
    const speed = (d: THREE.Vector3) => Math.min(span * 0.6, Math.max(0.8, Math.min(toFloor(d), camera.position.distanceTo(center), span * 2) * 0.8))
    const look = (dYaw: number, dPitch: number) => {
      const d = view()
      const yaw = Math.atan2(-d.x, -d.z) + dYaw
      const pitch = Math.max(-1.5, Math.min(1.4, Math.asin(Math.max(-1, Math.min(1, d.y))) + dPitch))
      camera.rotation.set(pitch, yaw, 0, 'YXZ')
      syncTarget(); invalidate()
    }
    const tick = (now: number) => {
      raf = 0
      if (!held.size) return
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const d = view()
      const go = (held.has('forward') ? 1 : 0) - (held.has('back') ? 1 : 0)
      camera.position.addScaledVector(d, go * speed(d) * (fast ? 2.5 : 1) * dt)
      const rise = (held.has('up') ? 1 : 0) - (held.has('down') ? 1 : 0)
      if (rise) camera.position.y += rise * speed(d) * 0.7 * dt
      const turn = (held.has('turnLeft') ? 1 : 0) - (held.has('turnRight') ? 1 : 0)
      if (turn) look(turn * 1.2 * dt, 0)
      keep(); syncTarget(); invalidate()
      raf = requestAnimationFrame(tick)
    }
    const hold = (key: DroneKey, on: boolean) => {
      if (on) { held.add(key); took() } else held.delete(key)
      if (on && !raf) { last = performance.now(); raf = requestAnimationFrame(tick) }
    }
    const nudge = (sign: number) => { took(); const d = view(); camera.position.addScaledVector(d, sign * speed(d) * 0.5); keep(); syncTarget(); invalidate() }
    if (bridge) bridge.current = {
      hold, nudge, goTo: (to, dist = 3) => glide(to.clone(), dist),
      // mirar el rack desde donde se está; metido adentro o lejísimos, a una distancia en la que se lo vea
      aim: () => glide(center.clone(), Math.min(Math.max(camera.position.distanceTo(center), span * 0.9), span * 2), true),
    }

    // arrastrar: apuntar
    let drag: { x: number; y: number } | null = null
    // (con el dedo no se apunta: los gestos del celular giran alrededor de lo tocado, más abajo)
    const down = (e: PointerEvent) => { if (e.button === 0 && e.pointerType !== 'touch') drag = { x: e.clientX, y: e.clientY } }
    const move = (e: PointerEvent) => {
      // si se está arrastrando una pieza, ese movimiento no es para apuntar la cámara
      if (pieceDrag.active) { drag = null; return }
      if (!drag) return
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y
      if (!dx && !dy) return
      drag = { x: e.clientX, y: e.clientY }
      took(); look(dx * 0.005, dy * 0.005)
    }
    const up = () => { drag = null }
    // la rueda: hacia donde está el puntero
    const ray = new THREE.Raycaster()
    const ndc = (e: MouseEvent) => { const r = el.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1) }
    const wheel = (e: WheelEvent) => {
      e.preventDefault(); took()
      ray.setFromCamera(ndc(e), camera)
      const d = ray.ray.direction
      camera.position.addScaledVector(d, (e.deltaY < 0 ? 1 : -1) * Math.max(0.15, speed(d) * 0.2))
      keep(); syncTarget(); invalidate()
    }
    // doble clic: ir hasta la pieza tocada (queda a una distancia cómoda, mirándola)
    const dbl = (e: MouseEvent) => {
      ray.setFromCamera(ndc(e), camera)
      const hit = ray.intersectObjects(scene.children, true).find((h) => h.object.visible && (h.object as THREE.Mesh).isMesh)
      if (!hit) return
      glide(hit.point.clone(), Math.max(1.5, span * 0.25))
    }
    /** Va hasta `to` (queda a `reach` metros como mucho, o justo a `reach` con `exact`, desde donde está mirando) y lo mira. */
    const glide = (to: THREE.Vector3, reach: number, exact = false) => {
      took()
      const from = camera.position.clone()
      const back = from.clone().sub(to); if (back.lengthSq() < 1e-6) back.set(1, 0.5, 1); back.setLength(exact ? reach : Math.min(back.length(), reach))
      const dest = to.clone().add(back)
      const t0 = performance.now()
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / 380), s = 1 - (1 - k) ** 3
        camera.position.lerpVectors(from, dest, s)
        camera.lookAt(to); syncTarget(); invalidate()
        if (k < 1) tween = requestAnimationFrame(step)
      }
      tween = requestAnimationFrame(step)
    }
    // con el dedo (celular o tablet): un dedo gira alrededor de la pieza tocada, dos acercan y corren la vista, doble toque va hasta ahí
    const detachTouch = attachTouchNav({
      el, camera: camera as THREE.PerspectiveCamera, scene, span, center: () => center,
      active: () => !pieceDrag.active, keep, onStart: took, onChange: () => { syncTarget(); invalidate() },
      goTo: (p) => glide(p, Math.max(1.5, span * 0.25)), minPitch: -0.7, minDist: 0.6,
    })
    const KEYS: Record<string, DroneKey> = { arrowup: 'forward', w: 'forward', arrowdown: 'back', s: 'back', q: 'turnLeft', e: 'turnRight', r: 'up', f: 'down' }
    const typing = (e: KeyboardEvent) => !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')
    const kd = (e: KeyboardEvent) => { const k = KEYS[e.key.toLowerCase()]; if (!k || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return; e.preventDefault(); fast = e.shiftKey; hold(k, true) }
    const ku = (e: KeyboardEvent) => { const k = KEYS[e.key.toLowerCase()]; if (k) hold(k, false); fast = e.shiftKey }
    const blur = () => { held.clear(); drag = null }
    el.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('dblclick', dbl)
    window.addEventListener('keydown', kd)
    window.addEventListener('keyup', ku)
    window.addEventListener('blur', blur)
    return () => {
      if (bridge) bridge.current = null
      detachTouch()
      cancelAnimationFrame(raf); cancelAnimationFrame(tween)
      el.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('dblclick', dbl)
      window.removeEventListener('keydown', kd)
      window.removeEventListener('keyup', ku)
      window.removeEventListener('blur', blur)
      controls.enabled = true
    }
  }, [controls, camera, gl, scene, invalidate, bounds, bridge])
  return null
}
