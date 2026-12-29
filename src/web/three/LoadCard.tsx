/**
 * La tarjeta de una carga: el peso y, si tiene, el comentario. Va pegada en las caras elegidas (sin
 * elegir, el frente y atrás, así se lee también desde el otro lado de la fila).
 *
 * En el 3D del módulo además se edita con la mano: se toca para elegirla, se arrastra para moverla por
 * la cara, y del botón de la punta se agranda o se achica. En el depósito sólo se ve.
 */
import { useRef, useState } from 'react'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { cardFaces, DEFAULT_LOAD_CARD, LOAD_CARD_SCALE, type LoadCardFace, type LoadCardStyle } from '../../shared/rack/types'
import { loadCard, m } from './materials'
import { pieceDrag } from './pieceDrag'

export type CardSpot = Pick<LoadCardStyle, 'x' | 'y' | 'scale'>
interface Props {
  weight: string; note: string; style?: LoadCardStyle
  /** Medidas de la cara, en mm: centro en alto, ancho y alto. `z` es la mitad del fondo y `x`, la del ancho (si la carga sobresale del ancho `w` que tiene el cartel). */
  y: number; z: number; w: number; x?: number; h: number
  /** Para editarla con el mouse o el dedo (el 3D del módulo). */
  edit?: { selected: boolean; onPick(at: THREE.Vector3): void; onMove(spot: CardSpot): void }
}

const GRIP = new THREE.MeshBasicMaterial({ color: '#be1e30', transparent: true, depthTest: false, toneMapped: false })
const GRIP_EDGE = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthTest: false, toneMapped: false })
const unit = (v: number) => Math.min(1, Math.max(0, v))
/** El lugar en la cara (0 a 1) que deja el centro del cartel a `d` metros del medio, con `gap` metros para moverse. */
const spotOf = (d: number, gap: number) => (gap > 1e-4 ? unit(d / gap + 0.5) : 0.5)

export function LoadCard({ weight, note, y, z, w, x = w / 2, h, style, edit }: Props) {
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null
  const drag = useRef<{ kind: 'move' | 'size'; u: number; v: number; orbit: boolean; moved: boolean } | null>(null)
  const justDragged = useRef(false)
  const liveRef = useRef<CardSpot | null>(null)
  const [live, setLive] = useState<CardSpot | null>(null)
  const root = useRef<THREE.Group>(null)
  // sin peso ni nombre a la vista, no hay cartel
  if (!weight && !note) return null
  const card = loadCard(weight, note, style)
  if (!card) return null
  const st = { ...DEFAULT_LOAD_CARD, ...(style ?? {}), ...(live ?? {}) }
  // que entre en la cara: hasta el 70 % del ancho y el 60 % del alto (y el tamaño elegido, sin pasarse de la cara)
  const base = Math.min(m(w) * 0.82, m(h) * 0.7 * card.aspect, 1.2), most = Math.min(m(w) * 0.96, m(h) * 0.96 * card.aspect)
  const width = Math.min(base * st.scale, most), height = width / card.aspect
  // en los costados el cartel tampoco se pasa del fondo de la carga
  const side = Math.min(1, (m(z) * 2 * 0.96) / width)
  const selected = !!edit?.selected
  // elegido, se dibuja arriba del amarillo del pallet elegido (si no, no se ve cómo queda)
  const mat = selected ? card.top : card.mat

  /** Dónde está el mouse en la cara, en metros desde su centro. */
  const at = (e: ThreeEvent<PointerEvent>, plane: THREE.Object3D) => {
    const o = plane.getWorldPosition(new THREE.Vector3()), n = new THREE.Vector3(0, 0, 1).transformDirection(plane.matrixWorld)
    const hit = e.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, o), new THREE.Vector3())
    return hit ? plane.worldToLocal(hit) : null
  }
  /** Lo que hace falta para moverlo (`move`) o cambiarle el tamaño (`size`) agarrado de una cara. */
  const handlers = (kind: 'move' | 'size', faceW: number, k: number, d: number, dy: number) => {
    if (!edit) return {}
    const faceOf = (e: ThreeEvent<PointerEvent>) => e.eventObject.parent!
    const stop = (e: ThreeEvent<PointerEvent>) => {
      const g = drag.current
      if (!g) return
      e.stopPropagation()
      drag.current = null; pieceDrag.active = false; document.body.style.cursor = ''
      if (controls && g.orbit) controls.enabled = true
      ;(e.target as Element | null)?.releasePointerCapture?.(e.pointerId)
      const to = liveRef.current
      liveRef.current = null; setLive(null)
      if (g.moved && to) { justDragged.current = true; window.setTimeout(() => { justDragged.current = false }, 60); edit.onMove(to) }
    }
    return {
      onPointerOver: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); if (!drag.current) document.body.style.cursor = !selected ? 'pointer' : kind === 'move' ? 'move' : 'nesw-resize' },
      onPointerOut: () => { if (!drag.current) document.body.style.cursor = '' },
      onPointerDown: (e: ThreeEvent<PointerEvent>) => {
        // (sin elegirlo no se mueve: arrastrando desde un cartel también se gira la vista)
        if (e.button !== 0 || !selected) return
        const p = at(e, faceOf(e))
        if (!p) return
        e.stopPropagation()
        const orbit = !!controls?.enabled
        if (controls && orbit) controls.enabled = false
        // al mover se guarda de dónde se lo agarró; al agrandar, la punta de enfrente, que queda quieta
        drag.current = kind === 'move' ? { kind, u: p.x - d, v: p.y - dy, orbit, moved: false } : { kind, u: d - (width * k) / 2, v: dy - (height * k) / 2, orbit, moved: false }
        pieceDrag.active = true
        ;(e.target as Element | null)?.setPointerCapture?.(e.pointerId)
      },
      onPointerMove: (e: ThreeEvent<PointerEvent>) => {
        const g = drag.current
        if (!g || g.kind !== kind) return
        e.stopPropagation()
        const p = at(e, faceOf(e))
        if (!p) return
        if (kind === 'move') {
          const nx = p.x - g.u, ny = p.y - g.v
          if (!g.moved && Math.hypot(nx - d, ny - dy) < 0.012) return
          g.moved = true
          liveRef.current = { x: spotOf(nx, faceW - width * k), y: spotOf(ny, m(h) - height) }
        } else {
          // el ancho que pide el mouse, por el lado que más tira; el cartel no cambia de forma
          const want = Math.max(p.x - g.u, (p.y - g.v) * card.aspect) / k
          const wide = Math.min(most, base * LOAD_CARD_SCALE.max, Math.max(base * LOAD_CARD_SCALE.min, want)), tall = wide / card.aspect
          g.moved = true
          liveRef.current = { scale: wide / base, x: spotOf(g.u + (wide * k) / 2, faceW - wide * k), y: spotOf(g.v + (tall * k) / 2, m(h) - tall) }
        }
        setLive(liveRef.current)
      },
      onPointerUp: stop, onPointerCancel: stop,
      onClick: (e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation()
        if (e.delta > 5 || justDragged.current || selected) return
        edit.onPick(root.current!.getWorldPosition(new THREE.Vector3()))
      },
    }
  }

  const X = m(x) + 0.006, Z = m(z) + 0.006
  // cada cara: su centro, para dónde mira, cuánto mide de ancho y cuánto se achica el cartel
  const FACES: Record<LoadCardFace, { pos: [number, number, number]; turn: number; wide: number; k: number }> = {
    front: { pos: [0, 0, Z], turn: 0, wide: m(w), k: 1 }, back: { pos: [0, 0, -Z], turn: Math.PI, wide: m(w), k: 1 },
    right: { pos: [X, 0, 0], turn: Math.PI / 2, wide: m(z) * 2, k: side }, left: { pos: [-X, 0, 0], turn: -Math.PI / 2, wide: m(z) * 2, k: side },
  }
  const grip = Math.min(0.045, height * 0.22)
  return (
    <group ref={root} position={[0, m(y), 0]}>
      {cardFaces(style).map((f) => {
        const { pos, turn, wide, k } = FACES[f]
        // dónde queda en la cara: 0,5 = al medio; corrido hasta el borde sin salirse
        const d = (st.x - 0.5) * Math.max(0, wide - width * k), dy = (st.y - 0.5) * Math.max(0, m(h) - height)
        return (
          <group key={f} position={pos} rotation-y={turn}>
            <mesh material={mat} position={[d, dy, 0]} scale={k} renderOrder={selected ? 6 : 0} {...(edit ? handlers('move', wide, k, d, dy) : { raycast: () => null })}>
              <planeGeometry args={[width, height]} />
            </mesh>
            {/* la manija para el tamaño, en la punta de arriba a la derecha */}
            {selected && <>
              <mesh material={GRIP_EDGE} position={[d + (width * k) / 2, dy + (height * k) / 2, 0.002]} renderOrder={7} raycast={() => null}><circleGeometry args={[grip * 1.3, 28]} /></mesh>
              <mesh material={GRIP} position={[d + (width * k) / 2, dy + (height * k) / 2, 0.004]} renderOrder={8} {...handlers('size', wide, k, d, dy)}><circleGeometry args={[grip, 28]} /></mesh>
            </>}
          </group>
        )
      })}
    </group>
  )
}
