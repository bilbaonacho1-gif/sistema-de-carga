/**
 * MANEJO CON EL DEDO de las vistas 3D (celular y tablet). En el visor del módulo, como en cualquier
 * app de 3D del teléfono:
 *  - un dedo gira la cámara alrededor de lo que se tocó (un rack, una viga, un punto del piso), que se
 *    queda quieto en la pantalla; al soltar, el giro sigue un poquito y frena;
 *  - dos dedos: pellizcar acerca o aleja hacia lo que hay entre los dedos, y arrastrarlos corre la
 *    vista (lo que está bajo los dedos los sigue);
 *  - doble toque: ir hasta ahí.
 * En el depósito (volando, con `fly`) es en primera persona: un dedo apunta la mirada, abrir dos dedos
 * avanza hacia donde se mira y cerrarlos retrocede.
 * No usa botones: los de la pantalla quedan para "Ver todo" y el zoom.
 */
import * as THREE from 'three'

export interface TouchNavOptions {
  el: HTMLElement
  camera: THREE.PerspectiveCamera
  scene: THREE.Scene
  /** Tamaño de la escena (m): hasta dónde se busca el piso bajo el dedo. */
  span: number
  /** El centro de lo que se mira, cuando el dedo no toca nada. */
  center: () => THREE.Vector3
  /** Si ahora los gestos son para la cámara (y no para arrastrar una pieza o un rack). */
  active: () => boolean
  /** Deja la cámara dentro de los límites (y arriba del piso). */
  keep: () => void
  /** Al empezar un gesto: cortar las animaciones de la cámara. */
  onStart?: () => void
  /** Después de mover la cámara: sincronizar y redibujar. */
  onChange: () => void
  /** Doble toque sobre un punto: ir hasta ahí. */
  goTo: (point: THREE.Vector3) => void
  /** Hasta dónde baja la mirada al girar, respecto de lo tocado (rad). El piso lo cuida `keep`. */
  minPitch?: number
  /** Lo más cerca que se llega pellizcando (m). */
  minDist?: number
  /**
   * EN PRIMERA PERSONA (el depósito, volando): un dedo apunta la mirada sin moverse de lugar, abrir
   * dos dedos avanza hacia donde se mira y cerrarlos retrocede; arrastrar los dos corre la vista de
   * costado. Sin esto, un dedo gira alrededor de lo tocado y el pellizco acerca a lo que hay entre
   * los dedos (el visor de un módulo).
   */
  fly?: {
    look(dYaw: number, dPitch: number): void
    /** Avanzar (px > 0) o retroceder, por los píxeles que se abrieron o cerraron los dedos. */
    travel(px: number): void
    strafe(dx: number, dy: number): void
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const FLOOR = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

export function attachTouchNav(o: TouchNavOptions): () => void {
  const { el, camera, scene } = o
  const minPitch = o.minPitch ?? -0.6, minDist = o.minDist ?? 1.2
  const ray = new THREE.Raycaster()
  const ndc = (x: number, y: number) => { const r = el.getBoundingClientRect(); return new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1) }
  /** Qué hay bajo el dedo: una pieza, o el piso (si está a la vista y no lejísimos), o nada. */
  const under = (x: number, y: number): THREE.Vector3 | null => {
    ray.setFromCamera(ndc(x, y), camera)
    const hit = ray.intersectObjects(scene.children, true).find((h) => h.object.visible && (h.object as THREE.Mesh).isMesh && h.point.y > -0.5)
    if (hit) return hit.point.clone()
    const f = ray.ray.intersectPlane(FLOOR, new THREE.Vector3())
    return f && f.distanceTo(camera.position) < o.span * 4 ? f : null
  }
  const onFloor = (p: THREE.Vector3) => p.y < 0.05
  const floorAt = (x: number, y: number) => { ray.setFromCamera(ndc(x, y), camera); return ray.ray.intersectPlane(FLOOR, new THREE.Vector3()) }

  // un dedo: girar alrededor de `pivot`
  let one: { x: number; y: number; x0: number; y0: number; pivot: THREE.Vector3; vx: number; vy: number; t: number; moved: boolean } | null = null
  // dos dedos: pellizcar y correr, con `anchor` (lo que hay entre los dedos) siguiéndolos
  let two: { dist: number; mid: { x: number; y: number }; anchor: THREE.Vector3 } | null = null
  let inertia = 0
  let lastTap = { t: 0, x: 0, y: 0 }

  const orbit = (pivot: THREE.Vector3, dx: number, dy: number) => {
    const off = camera.position.clone().sub(pivot)
    const r = Math.max(0.05, off.length())
    const yaw = Math.atan2(off.x, off.z) - dx * 0.006
    const pitch = clamp(Math.asin(clamp(off.y / r, -1, 1)) + dy * 0.005, minPitch, 1.45)
    camera.position.set(pivot.x + r * Math.cos(pitch) * Math.sin(yaw), pivot.y + r * Math.sin(pitch), pivot.z + r * Math.cos(pitch) * Math.cos(yaw))
    o.keep()
    camera.lookAt(pivot)
    o.onChange()
  }
  /** Corre la cámara en el plano de la pantalla, lo justo para que `anchor` siga a los dedos. */
  const panScreen = (anchor: THREE.Vector3, dx: number, dy: number) => {
    const dist = camera.position.distanceTo(anchor)
    const perPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, el.clientHeight)
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0)
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
    camera.position.addScaledVector(right, -dx * perPx).addScaledVector(up, dy * perPx)
  }
  const stopInertia = () => { cancelAnimationFrame(inertia); inertia = 0 }
  const pair = (t: TouchList) => ({ mid: { x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 }, dist: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) })
  const startOne = (t: Touch) => { one = { x: t.clientX, y: t.clientY, x0: t.clientX, y0: t.clientY, pivot: under(t.clientX, t.clientY) ?? o.center(), vx: 0, vy: 0, t: performance.now(), moved: false } }
  const startTwo = (ts: TouchList) => { const p = pair(ts); two = { dist: p.dist, mid: p.mid, anchor: under(p.mid.x, p.mid.y) ?? one?.pivot ?? o.center() }; one = null }

  const tstart = (e: TouchEvent) => {
    if (!o.active()) { one = null; two = null; return }
    stopInertia(); o.onStart?.()
    if (e.touches.length === 1) startOne(e.touches[0])
    else if (e.touches.length >= 2) startTwo(e.touches)
  }
  const tmove = (e: TouchEvent) => {
    if (!o.active()) { one = null; two = null; return }
    if (!one && !two) return
    e.preventDefault()
    if (e.touches.length >= 2) {
      if (!two) startTwo(e.touches)
      const p = pair(e.touches), tw = two!
      if (o.fly) {
        // en primera persona: abrir avanza, cerrar retrocede; arrastrar los dos corre la vista
        if (tw.dist > 0 && p.dist > 0) o.fly.travel(p.dist - tw.dist)
        const dx = p.mid.x - tw.mid.x, dy = p.mid.y - tw.mid.y
        if (dx || dy) o.fly.strafe(dx, dy)
        tw.dist = p.dist; tw.mid = p.mid
        o.keep(); o.onChange()
        return
      }
      // pellizcar: hacia lo que hay entre los dedos (abrir acerca, cerrar aleja), sin pasarlo
      if (tw.dist > 0 && p.dist > 0) {
        const to = tw.anchor.clone().sub(camera.position), len = to.length()
        const step = Math.min((1 - tw.dist / p.dist) * len, len - minDist)
        if (Math.abs(step) > 1e-4) camera.position.addScaledVector(to.normalize(), step)
      }
      // arrastrar con los dos: lo que hay bajo los dedos los sigue (sobre el piso si eso es el piso)
      const dx = p.mid.x - tw.mid.x, dy = p.mid.y - tw.mid.y
      if (dx || dy) {
        let done = false
        if (onFloor(tw.anchor)) {
          const a = floorAt(tw.mid.x, tw.mid.y), b = floorAt(p.mid.x, p.mid.y)
          if (a && b && a.distanceTo(b) < o.span * 0.5) { camera.position.add(a.sub(b).setY(0)); done = true }
        }
        if (!done) panScreen(tw.anchor, dx, dy)
      }
      tw.dist = p.dist; tw.mid = p.mid
      o.keep(); o.onChange()
      return
    }
    if (one && e.touches.length === 1) {
      const t = e.touches[0], now = performance.now()
      const dx = t.clientX - one.x, dy = t.clientY - one.y
      const dt = Math.max(1, now - one.t)
      // la velocidad, suavizada, para la inercia al soltar
      one.vx = one.vx * 0.6 + (dx / dt) * 0.4; one.vy = one.vy * 0.6 + (dy / dt) * 0.4
      one.x = t.clientX; one.y = t.clientY; one.t = now
      if (Math.hypot(t.clientX - one.x0, t.clientY - one.y0) > 6) one.moved = true
      if (!one.moved) return
      // en primera persona el dedo apunta la mirada (como con el mouse); si no, gira alrededor de lo tocado
      if (o.fly) { o.fly.look(dx * 0.005, dy * 0.005); o.onChange() } else orbit(one.pivot, dx, dy)
    }
  }
  const tend = (e: TouchEvent) => {
    if (e.touches.length === 0) {
      if (one) {
        const t = e.changedTouches[0], now = performance.now()
        if (!one.moved && t) {
          // doble toque: ir hasta ahí
          if (now - lastTap.t < 320 && Math.hypot(t.clientX - lastTap.x, t.clientY - lastTap.y) < 30) {
            o.goTo(under(t.clientX, t.clientY) ?? one.pivot); lastTap = { t: 0, x: 0, y: 0 }
          } else lastTap = { t: now, x: t.clientX, y: t.clientY }
        } else if (!o.fly && Math.hypot(one.vx, one.vy) > 0.05 && now - one.t < 120) {
          // inercia: sigue girando y frena
          const { pivot } = one
          let vx = one.vx, vy = one.vy, last = now
          const spin = (ts: number) => {
            const dt = Math.min(50, ts - last); last = ts
            orbit(pivot, vx * dt, vy * dt)
            const k = Math.pow(0.9, dt / 16); vx *= k; vy *= k
            inertia = Math.hypot(vx, vy) > 0.01 ? requestAnimationFrame(spin) : 0
          }
          inertia = requestAnimationFrame(spin)
        }
      }
      one = null; two = null
      return
    }
    // quedó un dedo después de dos: se sigue girando con ése
    if (e.touches.length === 1 && o.active()) { two = null; startOne(e.touches[0]) }
  }
  el.addEventListener('touchstart', tstart, { passive: true })
  el.addEventListener('touchmove', tmove, { passive: false })
  el.addEventListener('touchend', tend)
  el.addEventListener('touchcancel', tend)
  return () => {
    stopInertia()
    el.removeEventListener('touchstart', tstart)
    el.removeEventListener('touchmove', tmove)
    el.removeEventListener('touchend', tend)
    el.removeEventListener('touchcancel', tend)
  }
}

/** Pantalla táctil (celular o tablet): los gestos del dedo manejan el 3D y la ayuda habla de ellos. */
export const isTouchScreen = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches
