/** La PINTURA DE PISO en el 3D: tiras planas apoyadas en el piso, y la que se está dibujando (punto por punto con el mouse o el dedo). */
import { useThree, type ThreeElements } from '@react-three/fiber'
import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { nextPaintPoint, paintPath, paintStep, paintTriangles, stripTriangles } from '../../shared/plan/paint'
import { snapPoints } from '../../shared/plan/snap'
import type { PlanPaint, PlanPoint, RackPlacement } from '../../shared/plan/types'
import { usePlan } from './planStore'

const m = (mm: number) => mm / 1000

const materials = new Map<string, THREE.MeshStandardMaterial>()
/** Pintura vial: mate, un material por color. No escribe profundidad: es finita y si no parpadearía contra el piso. */
function floorPaint(color: string) {
  let mt = materials.get(color)
  if (!mt) {
    // un poco más bajo: con las luces de la escena queda del color elegido (si no, sale lavado)
    mt = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.42), roughness: 0.75, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    materials.set(color, mt)
  }
  return mt
}
const EDGE = new THREE.MeshBasicMaterial({ color: '#be1e30', transparent: true, opacity: 0.45, depthWrite: false })
const HIT = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
const DOT = new THREE.MeshBasicMaterial({ color: '#ffffff' })
const DOT_EDGE = new THREE.MeshBasicMaterial({ color: '#be1e30' })

/** Los triángulos (mm del plano) como una malla acostada, mirando para arriba. */
function Flat({ tris, ...props }: { tris: number[] } & Omit<ThreeElements['mesh'], 'geometry'>) {
  const g = useMemo(() => {
    const n = tris.length / 2, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3)
    for (let t = 0; t < n; t += 3) for (let k = 0; k < 3; k++) {
      // del plano (y para abajo) al 3D (z hacia adelante) el sentido se invierte: 0, 2, 1
      const from = (t + ((3 - k) % 3)) * 2, to = (t + k) * 3
      pos[to] = m(tris[from]); pos[to + 2] = m(tris[from + 1]); nor[to + 1] = 1
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)).setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  }, [tris])
  useEffect(() => () => g.dispose(), [g])
  return <mesh geometry={g} {...props} />
}

const none = () => null
type Handlers = Partial<Pick<ThreeElements['mesh'], 'onPointerDown' | 'onPointerOver' | 'onPointerOut'>>

export function Paint3D({ line, order, selected, edge, handle, handlers, pointHandlers }: {
  line: PlanPaint; /** Cuál es (la última pintada va arriba). */ order: number; selected: boolean; /** Ancho del borde rojo al elegirla (mm) y medida de los puntos (m). */ edge: number; handle: number
  handlers: Handlers; pointHandlers(index: number): Handlers
}) {
  const tris = useMemo(() => paintTriangles(line), [line])
  const wide = useMemo(() => { const path = paintPath(line), closed = path.length > line.points.length; return { hit: stripTriangles(path, Math.max(line.width, 350), closed), edge: selected ? stripTriangles(path, line.width + edge * 2, closed) : null } }, [line, selected, edge])
  return (
    <group>
      {wide.edge && <Flat tris={wide.edge} material={EDGE} position-y={0.0075} renderOrder={2.5} raycast={none} />}
      <Flat tris={tris} material={floorPaint(line.color)} position-y={0.008} renderOrder={2.6 + Math.min(order, 300) / 1000} receiveShadow raycast={none} />
      {/* más ancha e invisible: para tocarla fácil (también en los espacios de una punteada) */}
      <Flat tris={wide.hit} material={HIT} position-y={0.014} {...handlers} />
      {selected && line.points.map((q, i) => (
        <mesh key={i} position={[m(q.x), handle * 0.3, m(q.y)]} material={DOT_EDGE} {...pointHandlers(i)}><cylinderGeometry args={[handle * 0.8, handle * 0.8, handle * 0.6, 20]} /></mesh>
      ))}
    </group>
  )
}

/** Dibujando: la línea tal como va a quedar, hasta donde está el mouse. Cada clic en el piso agrega un punto. */
export function PaintDraft3D({ racks, handle }: { racks: RackPlacement[]; handle: number }) {
  const tool = usePlan((s) => s.tool)
  return tool === 'paint' ? <Drawing racks={racks} handle={handle} /> : null
}

function Drawing({ racks, handle }: { racks: RackPlacement[]; handle: number }) {
  const { camera, gl } = useThree()
  const draft = usePlan((s) => s.draft), style = usePlan((s) => s.paintStyle), plan = usePlan((s) => s.plan), osnap = usePlan((s) => s.osnap)
  const snaps = useMemo(() => (osnap ? snapPoints(plan, racks) : []), [osnap, plan, racks])
  const [cursor, setCursor] = useState<PlanPoint | null>(null)
  useEffect(() => {
    const el = gl.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    const at = (e: MouseEvent) => {
      const r = el.getBoundingClientRect(), s = usePlan.getState()
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
      // apuntando al cielo o al horizonte no hay piso para pintar
      if (!ray.ray.intersectPlane(floor, hit) || hit.distanceTo(camera.position) > 400) return null
      // el imán agarra a unos 12 píxeles, esté cerca o lejos
      const mmPerPx = (hit.distanceTo(camera.position) * 2 * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360) * 1000) / r.height
      return nextPaintPoint({ x: hit.x * 1000, y: hit.z * 1000 }, s.draft, { snaps: e.altKey ? [] : snaps, tol: mmPerPx * 12, step: s.snap && !e.altKey ? paintStep(s.snapStep) : 1, straight: e.shiftKey })
    }
    let down: { x: number; y: number } | null = null
    const pdown = (e: PointerEvent) => { down = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null }
    const move = (e: PointerEvent) => { if (e.pointerType === 'mouse') setCursor(at(e)?.p ?? null) }
    const leave = () => setCursor(null)
    const click = (e: MouseEvent) => {
      // si se arrastró, era para mirar para otro lado
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return
      const s = usePlan.getState()
      // doble clic: la línea termina en el punto que ya se puso
      if (e.detail > 1 && s.draft.length > 1) { s.finishPaint(); return }
      const n = at(e)
      if (!n) return
      if (n.closes) { s.finishPaint(true); return }
      const last = s.draft[s.draft.length - 1]
      if (!last || Math.hypot(n.p.x - last.x, n.p.y - last.y) > 1) s.setDraft([...s.draft, n.p])
    }
    el.addEventListener('pointerdown', pdown); el.addEventListener('pointermove', move); el.addEventListener('pointerleave', leave); el.addEventListener('click', click)
    const cur = el.style.cursor
    el.style.cursor = 'crosshair'
    return () => {
      el.removeEventListener('pointerdown', pdown); el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); el.removeEventListener('click', click)
      el.style.cursor = cur
    }
  }, [camera, gl, snaps])
  const points = useMemo(() => (cursor && draft.length ? [...draft, cursor] : draft), [draft, cursor])
  const tris = useMemo(() => paintTriangles({ ...style, points }), [style, points])
  const dot = (q: PlanPoint, key: string | number, r: number) => (
    <group key={key} position={[m(q.x), 0.02, m(q.y)]} rotation-x={-Math.PI / 2}>
      <mesh material={DOT_EDGE} raycast={none}><circleGeometry args={[r * 1.35, 20]} /></mesh>
      <mesh material={DOT} position-z={0.005} raycast={none}><circleGeometry args={[r, 20]} /></mesh>
    </group>
  )
  return (
    <group>
      <Flat tris={tris} material={floorPaint(style.color)} position-y={0.008} renderOrder={2.95} receiveShadow raycast={none} />
      {draft.map((q, i) => dot(q, i, handle * (i ? 0.4 : 0.55)))}
      {cursor && dot(cursor, 'cursor', handle * 0.35)}
    </group>
  )
}
