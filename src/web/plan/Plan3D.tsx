/**
 * El depósito en 3D: piso, paredes (las curvas se arman con tramos cortos), columnas,
 * tabiques, portones, zonas libres, zonas de racks, pasillos marcados y los racks. No es sólo para mirar: tocando cualquier cosa
 * se selecciona y arrastrándola se mueve sobre el piso (columnas, tabiques, zonas, portones a lo
 * largo de su pared, esquinas del contorno y racks). Arrastrar el fondo gira la cámara.
 */
import { Environment, Grid, Lightformer, OrbitControls } from '@react-three/drei'
import { Canvas, invalidate, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { restoreCamera, saveCamera } from '../three/cameraMemory'
import { memo, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import * as THREE from 'three'
import { Stairs } from '../three/Stairs'
import { edges, edgeLength, rayToPolygon, nearestOnEdge, outlinePolygon, planBounds, pointInPolygon, edgeHeight, outlineSegments } from '../../shared/plan/geometry'
import { metros } from '../../shared/units'
import type { PlacedRack } from '../../shared/plan/depot'
import { addObject, gapKey, moveVertex, updateRect, newId } from '../../shared/plan/edit'
import { placementAngle, placementBounds, placementRect, type RackModuleSize } from '../../shared/plan/layout'
import { fitPlacement, freezeRacks, mapRacks, moveRack, moveRackWithin, rackSelection, selectedRackIds, pasteRacks } from '../../shared/plan/racks'
import { snapRack } from '../../shared/plan/guides'
import { isPicked, moveItems, toggleItem } from '../../shared/plan/selection'
import type { Plan, PlanPoint, PlanSelection, RackPlacement } from '../../shared/plan/types'
import { isFigure } from '../../shared/plan/types'
import { fmt } from '../lib/format'
import { BeamDragContext, BraceDragContext, LoadCardsContext, ShowNotesContext, ShowWeightsContext, RackModel, RackPickContext, SupportDragContext, WallTieFramesContext, type PickedPart } from '../three/RackModel'
import { pieceDrag } from '../three/pieceDrag'
import { useDesigner } from '../pages/designer/designerStore'
import { levelMoves } from '../../shared/rack/shelving'
import { withSupportPositions } from '../../shared/rack/levelAccessories'
import { defaultModuleId, patchModuleAccessories } from '../../shared/rack/modules'
import { LightModel } from '../three/Animated'
import { BakedRacks } from './BakedRacks'
import { ShadowKeeper } from './ShadowKeeper'
import { aisleGaps } from './PlanNotes'
import { Door3D, Puerta3D } from './Door3D'
import { doorEdge, doorKind, doorSpan, doorWall } from '../../shared/plan/doors'
import { braceLines, bracePoints, frameTop, loadTopOf, type BracePoint } from '../../shared/plan/braces'
import { MATERIALS, paintMaterial } from '../three/materials'
import { uprightGeometry } from '../three/geometry/upright'
import { basePlateGeometry } from '../three/geometry/parts'
import { backAt, backDir, spacersOn } from '../../shared/plan/wallTies'
import { wallTieSpec } from '../../shared/rack/connectors'
import { bracePlanClick, bracePointClick } from './braceTool'
import { RackInstances, type InstanceStats } from './RackInstances'
import { EYE_HEIGHT, Forklift, Person  } from './Figures'
import { Stacker } from './Stacker'
import { usePlan, type DimKind } from './planStore'
import { SignPost } from './Signs3D'
import { Paint3D, PaintDraft3D } from './Paint3D'
import { paintStep } from '../../shared/plan/paint'
import { boxInMeters, useSurfaceMap } from './textures'
import { partRects, productShort } from '../../shared/plan/zoneParts'
import { inkOf, inkOn, lineOf, tintsIn } from '../../shared/plan/tints'
import { flyBridge, isFlying as flyingNow, FLY_KEYS, type FlyKey } from './fly'
import { photoBridge, photoFrame, photoSpots } from './photos'
import { attachTouchNav, isTouchScreen } from '../three/touchNav'
import { useDock } from '../components/dock'

const m = (mm: number) => mm / 1000
const RED = '#be1e30'

/** Paredes, tabiques y piso con el color elegido en «Datos del depósito» (un material por color, compartido). */
const tinted = new Map<string, THREE.MeshStandardMaterial>()
function surfaceMaterial(kind: 'wall' | 'inner' | 'floor', color?: string, map?: THREE.Texture | null): THREE.Material {
  if (!color && !map) return MAT[kind]
  const key = `${kind}|${color ?? ''}|${map?.uuid ?? ''}`
  let mt = tinted.get(key)
  if (!mt) {
    const c = new THREE.Color(color ?? '#ffffff')
    // con textura y sin color, un poco más baja: con las luces de la escena queda como la imagen (si no, sale lavada)
    if (!color) c.multiplyScalar(kind === 'floor' ? 0.48 : 0.85)
    // los tabiques, un poco más oscuros que las paredes (como ahora), para que se distingan
    if (kind === 'inner') c.multiplyScalar(0.9)
    // las que ya no se usan se sueltan (probando medidas de una textura se arman muchas)
    if (tinted.size >= 40) { const [k, old] = tinted.entries().next().value!; old.dispose(); tinted.delete(k) }
    mt = new THREE.MeshStandardMaterial({ color: c, map: map ?? null, roughness: kind === 'floor' ? 1 : 0.9, side: kind === 'wall' ? THREE.DoubleSide : THREE.FrontSide })
    tinted.set(key, mt)
  }
  return mt
}

const MAT = {
  wall: new THREE.MeshStandardMaterial({ color: '#d9dce0', roughness: 0.9, side: THREE.DoubleSide }),
  column: new THREE.MeshStandardMaterial({ color: '#7d838a', roughness: 0.7 }),
  inner: new THREE.MeshStandardMaterial({ color: '#c3c7cc', roughness: 0.9 }),
  door: new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.5, metalness: 0.2 }),
  floor: new THREE.MeshStandardMaterial({ color: '#f7f7f5', roughness: 1 }),
  // la zona libre: el relleno no se ve (queda para poder agarrarla) y el borde va en rojo
  zone: new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0, depthWrite: false }),
  zoneEdge: new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.9, depthWrite: false }),
  selected: new THREE.MeshStandardMaterial({ color: RED, roughness: 0.6, emissive: RED, emissiveIntensity: 0.25 }),
  zoneSelected: new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.14, depthWrite: false }),
  handle: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 }),
  reserved: new THREE.MeshBasicMaterial({ color: '#6b7280', transparent: true, opacity: 0.28, depthWrite: false }),
  area: new THREE.MeshBasicMaterial({ color: '#2f6fb8', transparent: true, opacity: 0.16, depthWrite: false }),
  areaSelected: new THREE.MeshBasicMaterial({ color: '#2f6fb8', transparent: true, opacity: 0.3, depthWrite: false }),
  aisle: new THREE.MeshBasicMaterial({ color: '#f2c230', transparent: true, opacity: 0.6, depthWrite: false }),
  aisleSelected: new THREE.MeshBasicMaterial({ color: '#e0a100', transparent: true, opacity: 0.85, depthWrite: false }),
  /** Caja invisible para tocar un rack (más liviana que tocar cada pieza). */
  rackHit: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  rackSelected: new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.14, depthWrite: false }),
  rackIssue: new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.3, depthWrite: false }),
  /** La copia que se está por pegar (sigue al puntero). */
  ghost: new THREE.MeshBasicMaterial({ color: '#e07b1a', transparent: true, opacity: 0.35, depthWrite: false }),
}

/** El material de siempre con el color que le eligieron (uno por color, para no repetirlos). */
const tints = new Map<string, THREE.Material>()
function tint(kind: 'column' | 'zone' | 'zoneEdge' | 'zoneSelected' | 'area' | 'areaSelected' | 'aisle' | 'aisleSelected', color: string | undefined): THREE.Material {
  if (!color) return MAT[kind]
  const key = `${kind}|${color}`
  let hit = tints.get(key)
  if (!hit) {
    const mat = MAT[kind].clone()
    mat.color.set(kind === 'zoneEdge' ? lineOf(color) : color)
    // el azul de siempre es apenas un tinte; uno elegido se tiene que reconocer
    if (kind === 'area') mat.opacity = 0.32
    if (kind === 'areaSelected') mat.opacity = 0.5
    if (kind === 'aisle') mat.opacity = 0.75
    hit = mat
    tints.set(key, hit)
  }
  return hit
}
/** Marca roja en el piso alrededor de algo elegido que lleva color propio: así se ve el color mientras se lo elige. */
function PickedMark({ w, d }: { w: number; d: number }) {
  return <>{zoneEdges(w + 0.5, d + 0.5, 0.12).map((e, i) => (
    <mesh key={i} material={MAT.zoneEdge} rotation-x={-Math.PI / 2} position={[e.x, 0.014, e.z]} renderOrder={5} raycast={() => null}><planeGeometry args={[e.w, e.d]} /></mesh>
  ))}</>
}

/**
 * Paredes del contorno como UNA pieza continua: cada esquina se corta a inglete (como un marco),
 * así las curvas no muestran uniones ni superposiciones.
 */
/**
 * Las paredes del contorno, una malla por pared (así se pueden tocar y cada una puede tener su alto).
 * `points` es el contorno en tramos cortos y `edgeOf[k]` dice de qué pared es el tramo k → k+1. Las
 * esquinas van a inglete; donde una pared es más alta que la de al lado, se tapa el canto.
 */
function wallGeometries(points: PlanPoint[], edgeOf: number[], heightOf: (edge: number) => number, thickness: number): Map<number, THREE.BufferGeometry> {
  const n = points.length
  const t = m(thickness) / 2
  const normal = (a: PlanPoint, b: PlanPoint) => { const L = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (a.y - b.y) / L, y: (b.x - a.x) / L } }
  // desplazamiento a cada lado de la pared en cada esquina (inglete, con tope en esquinas muy agudas)
  const off = points.map((p, i) => {
    const n1 = normal(points[(i - 1 + n) % n], p), n2 = normal(p, points[(i + 1) % n])
    let mx = n1.x + n2.x, my = n1.y + n2.y
    const ml = Math.hypot(mx, my) || 1
    mx /= ml; my /= ml
    const k = Math.min(3, 1 / Math.max(0.2, mx * n1.x + my * n1.y))
    return { x: mx * k * t, y: my * k * t }
  })
  const P = (i: number, side: 1 | -1, h: number) => [m(points[i].x) + side * off[i].x, m(h), m(points[i].y) + side * off[i].y]
  const byEdge = new Map<number, { pos: number[]; uv: number[] }>()
  // la textura va en metros: a lo largo del contorno (sigue de una pared a la otra) y para arriba desde el piso
  const along = [0]
  for (let k = 0; k < n; k++) along.push(along[k] + m(Math.hypot(points[(k + 1) % n].x - points[k].x, points[(k + 1) % n].y - points[k].y)))
  for (let k = 0; k < n; k++) {
    const H = heightOf(edgeOf[k])
    if (H <= 0) continue
    const j = (k + 1) % n
    let side = byEdge.get(edgeOf[k])
    if (!side) { side = { pos: [], uv: [] }; byEdge.set(edgeOf[k], side) }
    const { pos, uv } = side
    // u0 → u1: de a hacia b; v0 → v1: de a hacia d
    const quad = (a: number[], b: number[], c: number[], d: number[], u0 = 0, u1 = 2 * t, v0 = 0, v1 = 2 * t) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d)
      uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1)
    }
    const s0 = along[k], s1 = along[k + 1], top = m(H)
    quad(P(k, 1, 0), P(j, 1, 0), P(j, 1, H), P(k, 1, H), s0, s1, 0, top)        // una cara
    quad(P(j, -1, 0), P(k, -1, 0), P(k, -1, H), P(j, -1, H), -s1, -s0, 0, top)  // la otra (al revés, para que no se vea espejada)
    quad(P(k, 1, H), P(j, 1, H), P(j, -1, H), P(k, -1, H), s0, s1)              // arriba
    // canto al costado, donde la pared de al lado es más baja (o no está)
    const before = heightOf(edgeOf[(k - 1 + n) % n]), after = heightOf(edgeOf[j])
    if (edgeOf[(k - 1 + n) % n] !== edgeOf[k] && before < H) quad(P(k, 1, before), P(k, -1, before), P(k, -1, H), P(k, 1, H), 0, 2 * t, m(before), top)
    if (edgeOf[j] !== edgeOf[k] && after < H) quad(P(j, -1, after), P(j, 1, after), P(j, 1, H), P(j, -1, H), 0, 2 * t, m(after), top)
  }
  const out = new Map<number, THREE.BufferGeometry>()
  for (const [edge, { pos, uv }] of byEdge) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.computeVertexNormals()
    out.set(edge, g)
  }
  return out
}

/* ------------------------------ Arrastrar sobre el piso ------------------------------ */

/** Mueve algo con el puntero: recibe cuánto se corrió (mm del plano) desde que se lo tocó. */
type Apply = (dx: number, dy: number, free: boolean) => void

/** Las cuatro franjas del borde de una zona (centro y medida de cada una, en metros, respecto del centro de la zona). */
function zoneEdges(w: number, d: number, t: number): { x: number; z: number; w: number; d: number }[] {
  const e = Math.min(t, w / 2, d / 2)
  return [
    { x: 0, z: -d / 2 + e / 2, w, d: e }, { x: 0, z: d / 2 - e / 2, w, d: e },
    { x: -w / 2 + e / 2, z: 0, w: e, d: Math.max(0.01, d - 2 * e) }, { x: w / 2 - e / 2, z: 0, w: e, d: Math.max(0.01, d - 2 * e) },
  ]
}

/* ------------------------------ Carteles ------------------------------ */

const labelCache = new Map<string, { tex: THREE.CanvasTexture; aspect: number }>()
/** Un texto como imagen (se arma una sola vez por texto): para los carteles del piso y los avisos. */
function labelTexture(text: string, color: string, bg?: string): { tex: THREE.CanvasTexture; aspect: number } {
  const key = `${text}|${color}|${bg ?? ''}`
  let hit = labelCache.get(key)
  if (!hit) {
    const c = document.createElement('canvas'), ctx = c.getContext('2d')!
    const font = '700 64px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
    ctx.font = font
    const pad = bg ? 30 : 8, w = Math.ceil(ctx.measureText(text).width) + pad * 2, h = 104
    c.width = w; c.height = h
    if (bg) {
      ctx.fillStyle = bg
      if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(0, 0, w, h, 26); ctx.fill() } else ctx.fillRect(0, 0, w, h)
    }
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(text, w / 2, h / 2 + 4)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    hit = { tex, aspect: w / h }
    labelCache.set(key, hit)
  }
  return hit
}

/** Cartel pintado en el piso, en el medio de una zona (a lo largo si la zona es angosta y larga). */
/** Lo que dice el cartel de una zona libre: el nombre que le pusieron, o «ZONA LIBRE» si quedó el de siempre (o ninguno). */
const zoneLabel = (name?: string) => { const n = (name ?? '').trim(); return n && n.toLowerCase() !== 'zona libre' ? n.toUpperCase() : 'ZONA LIBRE' }

function FloorLabel({ rect, text, color, y }: { rect: { x: number; y: number; w: number; d: number }; text: string; color: string; y: number }) {
  const { tex, aspect } = labelTexture(text, color)
  const along = rect.d > rect.w * 1.4
  const long = m(along ? rect.d : rect.w), short = m(along ? rect.w : rect.d)
  const h = Math.min(short * 0.5, (long * 0.85) / aspect, 1.4)
  if (h < 0.12) return null
  return (
    <mesh position={[m(rect.x + rect.w / 2), y, m(rect.y + rect.d / 2)]} rotation={[-Math.PI / 2, 0, along ? Math.PI / 2 : 0]} renderOrder={4} raycast={() => null}>
      <planeGeometry args={[h * aspect, h]} />
      <meshBasicMaterial map={tex} transparent depthWrite={false} />
    </mesh>
  )
}

const DIM_INK = '#1f5f8b'
const DIM_LINE = new THREE.MeshBasicMaterial({ color: DIM_INK })
/**
 * Un cartel que mira a la cámara con su tamaño en el depósito (`size`, en metros de alto), pero que
 * al acercarse no crece más que un poco de la pantalla (de cerca no tapa todo) y de lejos no se achica
 * tanto que no se lea.
 */
function CappedSprite({ position, size, aspect, map, handlers }: { position: [number, number, number]; size: number; aspect: number; map: THREE.Texture; handlers?: object }) {
  const ref = useRef<THREE.Sprite>(null)
  const at = useMemo(() => new THREE.Vector3(...position), [position[0], position[1], position[2]]) // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(({ camera }) => {
    const s = ref.current
    if (!s) return
    // como mucho, unos 3,5 % del alto de la pantalla (de cerca no tapa todo) y como poco un 2,2 % (de lejos se lee)
    const dist = camera.position.distanceTo(at)
    const h = Math.max(dist * 0.022, Math.min(size, dist * 0.035))
    if (Math.abs(s.scale.y - h) > 1e-4) s.scale.set(h * aspect, h, 1)
  })
  return (
    <sprite ref={ref} position={position} scale={[size * aspect, size, 1]} renderOrder={8} {...handlers}>
      <spriteMaterial map={map} transparent depthWrite={false} depthTest={false} />
    </sprite>
  )
}

/**
 * Una cota en el 3D: la línea en el piso de punta a punta, con sus topes, y un cartel con la medida
 * que siempre mira a la cámara (a la altura `up`). `handlers`: para tocarla y elegirla (y eliminarla).
 */
function Dim3D({ a, b, text, size, up, selected, color = DIM_INK, handlers }: { a: PlanPoint; b: PlanPoint; text: string; size: number; up: number; selected?: boolean; color?: string; handlers?: object }) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy)
  const { tex, aspect } = labelTexture(text, selected ? '#ffffff' : color, selected ? RED : '#ffffff')
  const ang = Math.atan2(dy, dx), w = Math.max(0.03, size * 0.07)
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  return (
    <group>
      {len > 1 && <>
        <mesh material={DIM_LINE} position={[m(mid.x), 0.025, m(mid.y)]} rotation-y={-ang} raycast={() => null}><boxGeometry args={[m(len), 0.01, w]} /></mesh>
        {[a, b].map((q, i) => (
          <mesh key={i} material={DIM_LINE} position={[m(q.x), 0.025, m(q.y)]} rotation-y={-ang} raycast={() => null}><boxGeometry args={[w, 0.01, size * 0.7]} /></mesh>
        ))}
      </>}
      {/* el cartel se ve siempre, aunque quede atrás de un rack (es una anotación, como en el plano) */}
      <CappedSprite position={[m(mid.x), up, m(mid.y)]} size={size} aspect={aspect} map={tex} handlers={handlers} />
    </group>
  )
}

interface RackMeasure { key: string; a: PlanPoint; b: PlanPoint; text: string; vertical?: boolean; h?: number; free?: boolean; /** A qué altura va el cartel (en veces el tamaño del cartel): así los de una misma punta no se pisan. */ lift?: number }
/**
 * Todas las medidas de los racks: el largo de cada fila (por el frente), su fondo, su alto (en una
 * punta) y lo libre en cada punta hasta el rack siguiente o la pared. Medidas en mm del plano.
 */
/** De qué tipo es cada medida de rack, por su clave (`r:id:l` largo, `:d` fondo, `:h` alto, `:e0`/`:e1` libre). */
const measureKind = (key: string): DimKind => { const t = key.slice(key.lastIndexOf(':') + 1); return t === 'l' ? 'largo' : t === 'd' ? 'fondo' : t === 'h' ? 'alto' : 'libre' }

function rackMeasures(plan: Plan, racks: PlacedRack[]): RackMeasure[] {
  const poly = plan.outline.points.length >= 3 ? outlinePolygon(plan.outline, 300) : []
  // los racks girados en ángulo no llevan cotas derechas (ni cuentan como vecinos en línea)
  const straight = racks.filter((r) => !placementAngle(r.placement))
  const rects = straight.map((r) => ({ id: r.placement.id, b: placementRect(r.placement) }))
  const out: RackMeasure[] = []
  // el hueco entre dos racks de la misma línea se mide una sola vez (no desde los dos racks)
  const seen = new Set<string>()
  for (const r of straight) {
    const p = r.placement, b = placementRect(p), id = p.id, along = p.orientation === 'x'
    const off = 350
    // el largo, por un costado de la fila; el fondo, cruzando la punta de arriba/izquierda
    if (along) {
      out.push({ key: `r:${id}:l`, a: { x: b.x, y: b.y - off }, b: { x: b.x + b.w, y: b.y - off }, text: `rack ${metros(Math.round(b.w))}` })
      out.push({ key: `r:${id}:d`, a: { x: b.x - off, y: b.y }, b: { x: b.x - off, y: b.y + b.h }, text: `fondo ${metros(Math.round(b.h))}`, lift: 4.2 })
    } else {
      out.push({ key: `r:${id}:l`, a: { x: b.x - off, y: b.y }, b: { x: b.x - off, y: b.y + b.h }, text: `rack ${metros(Math.round(b.h))}` })
      out.push({ key: `r:${id}:d`, a: { x: b.x, y: b.y - off }, b: { x: b.x + b.w, y: b.y - off }, text: `fondo ${metros(Math.round(b.w))}`, lift: 4.2 })
    }
    // el alto: en la esquina del final de la fila (el fondo va en el comienzo: así no se juntan los carteles)
    const top = Math.max(0, ...r.structure.frames.map((f) => Math.max(...f.columns)))
    const corner = along ? { x: b.x + b.w + 500, y: b.y } : { x: b.x, y: b.y + b.h + 500 }
    if (top > 0) out.push({ key: `r:${id}:h`, a: corner, b: corner, h: top, vertical: true, text: `alto ${metros(top)}` })
    // lo libre en cada punta: hasta el rack que sigue en la misma línea, o hasta la pared
    const mid = along ? b.y + b.h / 2 : b.x + b.w / 2
    for (const sign of [-1, 1] as const) {
      const start = along ? { x: sign < 0 ? b.x : b.x + b.w, y: mid } : { x: mid, y: sign < 0 ? b.y : b.y + b.h }
      const dir = along ? { x: sign, y: 0 } : { x: 0, y: sign }
      let dist = poly.length ? rayToPolygon(start, dir, poly) ?? Infinity : Infinity
      let toRack = false
      for (const o of rects) {
        if (o.id === id) continue
        const ob = o.b
        // otro rack que se cruza con esta línea, más adelante en esa dirección
        const crosses = along ? ob.y < b.y + b.h - 50 && ob.y + ob.h > b.y + 50 : ob.x < b.x + b.w - 50 && ob.x + ob.w > b.x + 50
        if (!crosses) continue
        const d = along ? (sign > 0 ? ob.x - (b.x + b.w) : b.x - (ob.x + ob.w)) : (sign > 0 ? ob.y - (b.y + b.h) : b.y - (ob.y + ob.h))
        if (d >= -1 && d < dist) { dist = Math.max(0, d); toRack = true }
      }
      if (!Number.isFinite(dist) || dist < 100 || dist > 60_000) continue
      const end = { x: start.x + dir.x * dist, y: start.y + dir.y * dist }
      if (toRack) {
        const k = [start, end].map((q) => `${Math.round(q.x / 100)},${Math.round(q.y / 100)}`).sort().join('|')
        if (seen.has(k)) continue
        seen.add(k)
      }
      // a ras del piso (el fondo va más arriba, en la misma punta)
      out.push({ key: `r:${id}:e${sign < 0 ? 0 : 1}`, a: start, b: end, text: `libre ${metros(Math.round(dist))}`, free: true, lift: 0.6 })
    }
  }
  return out
}

/** Una cota vertical (el alto de un rack): una línea parada con sus topes y el cartel a media altura. Medidas en mm. */
function VDim3D({ at, h, text, size, selected, handlers }: { at: PlanPoint; h: number; text: string; size: number; selected?: boolean; handlers?: object }) {
  const { tex, aspect } = labelTexture(text, selected ? '#ffffff' : DIM_INK, selected ? RED : '#ffffff')
  const x = m(at.x), z = m(at.y), H = m(h)
  return (
    <group>
      <mesh material={DIM_LINE} position={[x, H / 2, z]} raycast={() => null}><boxGeometry args={[0.025, H, 0.025]} /></mesh>
      {[0, H].map((y) => <mesh key={y} material={DIM_LINE} position={[x, y, z]} raycast={() => null}><boxGeometry args={[0.3, 0.025, 0.025]} /></mesh>)}
      <CappedSprite position={[x, H / 2, z]} size={size} aspect={aspect} map={tex} handlers={handlers} />
    </group>
  )
}

/**
 * Cotas y medidas en el 3D, como en el plano: el largo de cada pared (por afuera), el de los tabiques,
 * el ancho de los pasillos entre filas, el número de cada fila y las cotas puestas a mano. Se apagan
 * con "Cotas" y con las capas, igual que en el plano; cada una se toca para elegirla y eliminarla.
 */
function Dims3D({ plan, placements, racks, span }: { plan: Plan; placements: RackPlacement[]; racks: PlacedRack[]; span: number }) {
  const showCotas = usePlan((s) => s.showCotas)
  const allDims = usePlan((s) => s.allDims)
  const rackDims = useMemo(() => (allDims ? rackMeasures(plan, racks) : []), [allDims, plan, racks])
  const dimScale = usePlan((s) => s.dimScale) || 1
  const hidden = usePlan((s) => s.hidden)
  const kinds = usePlan((s) => s.dimKinds)
  // cada tipo de cota se elige por separado (lo que no se eligió, se ve)
  const want = (k: DimKind) => kinds[k] !== false
  const selection = usePlan((s) => s.selection)
  const drag = useDrag()
  const poly = useMemo(() => (plan.outline.points.length >= 3 ? outlinePolygon(plan.outline, 300) : []), [plan.outline])
  const gaps = useMemo(() => aisleGaps(placements), [placements])
  if (!showCotas || poly.length < 3) return null
  // más chicas que antes (de cerca tapaban todo) y con el tamaño que se elija en Capas
  const size = Math.min(0.85, Math.max(0.42, span * 0.016)) * dimScale
  const es = edges(plan.outline)
  const gone = new Set(plan.noDims ?? [])
  const isSel = (key: string) => selection?.kind === 'cota' && selection.id === key
  const pick = (key: string) => drag({ kind: 'cota', id: key })
  return (
    <>
      {/* el largo de cada pared: la línea por afuera y la medida arriba de la pared */}
      {want('paredes') && es.map((e) => {
        const key = `e${e.index}`
        const len = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y)
        // la cota eliminada, o la de una pared eliminada, no va
        if (len < 800 || gone.has(key) || edgeHeight(plan, e.index) <= 0) return null
        const n = { x: -(e.b.y - e.a.y) / len, y: (e.b.x - e.a.x) / len }
        const mid = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 }
        // hacia afuera: el lado donde un punto cercano ya no cae adentro del depósito
        const out = pointInPolygon({ x: mid.x + n.x * 500, y: mid.y + n.y * 500 }, poly) ? -1 : 1
        const d = 900 * out
        return <Dim3D key={key} a={{ x: e.a.x + n.x * d, y: e.a.y + n.y * d }} b={{ x: e.b.x + n.x * d, y: e.b.y + n.y * d }} text={metros(Math.round(edgeLength(e)))}
          size={size} up={m(edgeHeight(plan, e.index)) + size * 0.9} selected={isSel(key)} handlers={pick(key)} />
      })}
      {/* tabiques */}
      {want('tabiques') && !hidden.tabiques && plan.walls.map((w) => {
        const key = `w:${w.id}`
        const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)
        if (len < 800 || gone.has(key)) return null
        const c = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }
        return <Dim3D key={key} a={c} b={c} text={metros(Math.round(len))} size={size * 0.8} up={m(w.height ?? plan.wallHeight) + size * 0.8} color="#4b5058" selected={isSel(key)} handlers={pick(key)} />
      })}
      {/* pasillos entre filas y número de cada fila */}
      {want('pasillos') && !hidden.racks && !hidden.numeros && <>
        {gaps.map((g) => {
          const key = gapKey(g)
          return gone.has(key) ? null : <Dim3D key={key} a={{ x: g.x1, y: g.y1 }} b={{ x: g.x2, y: g.y2 }} text={`pasillo ${metros(Math.round(g.value))}`} size={size * 0.75} up={size * 0.75} selected={isSel(key)} handlers={pick(key)} />
        })}
        {/* (los números de fila van en el plano: en el 3D tapaban todo y no sumaban) */}
      </>}
      {/* con «Cotas» prendido: el largo, el alto y el fondo de cada fila y lo libre en cada punta */}
      {!hidden.racks && rackDims.map((d) => gone.has(d.key) || !want(measureKind(d.key)) ? null : d.vertical
        ? <VDim3D key={d.key} at={d.a} h={d.h!} text={d.text} size={size * 0.7} selected={isSel(d.key)} handlers={pick(d.key)} />
        : <Dim3D key={d.key} a={d.a} b={d.b} text={d.text} size={size * 0.7} up={size * 0.7 * (d.lift ?? 1.4)} color={d.free ? '#1d7a46' : DIM_INK} selected={isSel(d.key)} handlers={pick(d.key)} />)}
      {/* cotas puestas a mano */}
      {want('propias') && !hidden.cotasPropias && (plan.dims ?? []).map((d) => (
        <Dim3D key={`d${d.id}`} a={d.a} b={d.b} text={metros(Math.round(Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y)))} size={size * 0.85} up={size * 0.85}
          selected={selection?.kind === 'dim' && selection.id === d.id} handlers={drag({ kind: 'dim', id: d.id })} />
      ))}
    </>
  )
}

const POLE = new THREE.MeshBasicMaterial({ color: '#24272b' })
/**
 * Un texto del plano visto en 3D: un cartel de comentario (siempre mira a la cámara) clavado en el
 * punto donde se puso, con su color. Se toca para elegirlo y cambiarlo, y se arrastra para moverlo.
 */
function Note3D({ text, size, color, selected, handlers }: { text: string; size: number; color?: string; selected: boolean; handlers: object }) {
  const { tex, aspect } = labelTexture(text || 'Texto', selected ? '#ffffff' : color ?? '#1f2328', selected ? RED : '#ffffff')
  // el alto del cartel sigue el tamaño del texto (entre 35 cm y 2,5 m), y va a la altura de los ojos o más
  const h = Math.min(2.5, Math.max(0.35, m(size) * 1.6))
  const up = Math.max(2.2, h * 1.4)
  return (
    <group>
      <mesh material={POLE} position={[0, up / 2, 0]} raycast={() => null}><cylinderGeometry args={[0.02, 0.02, up, 6]} /></mesh>
      <mesh material={POLE} position={[0, 0.01, 0]} rotation-x={-Math.PI / 2} raycast={() => null}><circleGeometry args={[0.09, 16]} /></mesh>
      {/* el cartel se ve entero siempre (si no, una pared cercana lo cortaba al medio) */}
      <sprite position={[0, up + h / 2, 0]} scale={[h * aspect, h, 1]} renderOrder={9} {...handlers}>
        <spriteMaterial map={tex} transparent depthWrite={false} depthTest={false} />
      </sprite>
    </group>
  )
}

/** Aviso flotando arriba de un rack con problema: dice por qué está en rojo. Siempre mira a la cámara. */
function IssueTag({ at, text, size }: { at: [number, number, number]; text: string; size: number }) {
  const { tex, aspect } = labelTexture(text, '#ffffff', RED)
  return (
    <sprite position={at} scale={[size * aspect, size, 1]} renderOrder={10} raycast={() => null}>
      <spriteMaterial map={tex} transparent depthTest={false} depthWrite={false} />
    </sprite>
  )
}

/* ------------------------------ Pegar ------------------------------ */

/** Dónde queda el centro de lo copiado al pegarlo en `at`: se alinea con los racks vecinos (y sus pasillos). */
function pasteCenter(clip: RackPlacement[], at: PlanPoint, size: RackModuleSize, others: RackPlacement[]): PlanPoint {
  const bs = clip.map((r) => placementRect(fitPlacement(r, size)))
  const cx = (Math.min(...bs.map((b) => b.x)) + Math.max(...bs.map((b) => b.x + b.w))) / 2
  const cy = (Math.min(...bs.map((b) => b.y)) + Math.max(...bs.map((b) => b.y + b.h))) / 2
  const first = { ...bs[0], x: bs[0].x + Math.round(at.x - cx), y: bs[0].y + Math.round(at.y - cy) }
  const g = snapRack(first, others.map(placementRect), usePlan.getState().layout.aisle, 400)
  return { x: at.x + g.x - first.x, y: at.y + g.y - first.y }
}

/** La copia que se está por pegar: unas cajas transparentes que siguen al puntero por el piso. */
function PasteGhost({ size, others, defaultHeight }: { size: RackModuleSize; others: RackPlacement[]; defaultHeight: number }) {
  const clip = usePlan((s) => (s.tool === 'rackpaste' ? s.clipRacks : null))
  const { camera, gl } = useThree()
  const group = useRef<THREE.Group>(null)
  const latest = useRef(others)
  latest.current = others
  const boxes = useMemo(() => {
    if (!clip?.length) return []
    const bs = clip.map((r) => ({ b: placementRect(fitPlacement(r, size)), h: r.height ?? defaultHeight }))
    const cx = (Math.min(...bs.map(({ b }) => b.x)) + Math.max(...bs.map(({ b }) => b.x + b.w))) / 2
    const cy = (Math.min(...bs.map(({ b }) => b.y)) + Math.max(...bs.map(({ b }) => b.y + b.h))) / 2
    return bs.map(({ b, h }) => ({ x: m(b.x + b.w / 2 - cx), z: m(b.y + b.h / 2 - cy), w: m(b.w), d: m(b.h), h: m(h) }))
  }, [clip, size, defaultHeight])
  useEffect(() => {
    if (!clip?.length) return
    const el = gl.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    const move = (ev: PointerEvent) => {
      const g = group.current
      if (!g) return
      const r = el.getBoundingClientRect()
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
      if (ray.ray.intersectPlane(floor, hit)) {
        const c = pasteCenter(clip, { x: hit.x * 1000, y: hit.z * 1000 }, size, latest.current)
        g.position.set(m(c.x), 0, m(c.y))
        g.visible = true
      } else g.visible = false
      invalidate()
    }
    const leave = () => { if (group.current) group.current.visible = false; invalidate() }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    return () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave) }
  }, [clip, size, camera, gl])
  if (!boxes.length) return null
  return (
    <group ref={group} visible={false}>
      {boxes.map((b, i) => (
        <mesh key={i} position={[b.x, b.h / 2, b.z]} material={MAT.ghost} raycast={() => null}>
          <boxGeometry args={[b.w, b.h, b.d]} />
        </mesh>
      ))}
    </group>
  )
}

/** ¿Se está poniendo algo con un clic en el piso (pegar racks, un objeto o una figura)? Entonces no se agarra nada. */
const placingNow = () => {
  const s = usePlan.getState()
  return s.tool === 'rackpaste' || s.tool === 'text' || s.tool === 'paint' || (s.tool === 'object' && !!s.placeObject) || (s.tool === 'symbol' && isFigure(s.symbolKind))
}

/**
 * Al tocar un objeto: se lo selecciona, se frena la cámara y, mientras se arrastra, se proyecta
 * el puntero sobre un plano horizontal a la altura donde se lo agarró (así acompaña a la mano).
 */
/** Los racks a la vista (para mover varias cosas juntas aunque los racks los haya puesto el llenado automático). */
let sceneRacks: RackPlacement[] = []
/** Para la herramienta Arriostre: medidas del módulo y hasta dónde llega la carga de cada rack. */
let sceneSize: RackModuleSize | undefined
let sceneTops: Record<string, number> = {}

function useDrag() {
  const { camera, gl, controls } = useThree()
  return (select: PlanSelection, apply?: Apply) => ({
    onPointerDown: (e: ThreeEvent<PointerEvent>) => {
      if (e.button !== 0) return
      const s = usePlan.getState()
      // caminando a pie, o mirando solamente (link del cliente), no se agarra ni se mueve nada
      if (s.walk || s.viewOnly) return
      // herramienta Arriostre: tocar un rack elige la columna más cercana al toque; un arriostre que ya está se elige para editarlo
      if (s.tool === 'brace') {
        if (select?.kind === 'brace') { e.stopPropagation(); s.select(select); return }
        if (select?.kind === 'rack' && sceneSize) { e.stopPropagation(); bracePlanClick({ x: e.point.x * 1000, y: e.point.z * 1000 }, { racks: sceneRacks, size: sceneSize, tops: sceneTops }, 700) }
        return
      }
      // poniendo algo con un clic (pegar, un objeto, una figura): el clic es para el piso, no para agarrar lo que hay
      if (placingNow()) return
      // con la edición bloqueada no se elige ni se mueve nada: el toque es sólo para mirar
      if (s.lock3d) return
      e.stopPropagation()
      // Ctrl / Shift + clic: lo suma o lo saca de lo elegido, sea un rack o cualquier otra cosa (sin moverlo)
      if (select && 'id' in select && select.kind !== 'cota' && (e.shiftKey || e.ctrlKey || e.metaKey || s.multi)) {
        s.select(toggleItem(s.selection, { kind: select.kind, id: select.id }))
        return
      }
      // si es una de varias cosas elegidas, se mueven todas juntas
      const many = s.selection?.kind === 'many' && select && 'id' in select && isPicked(s.selection, select.kind, select.id) ? s.selection.items : null
      if (many) {
        const racks = sceneRacks
        let base: Plan | null = null
        apply = (dx, dy, free) => { base ??= usePlan.getState().plan; const b = base; usePlan.getState().live(() => moveItems(b, many, snapTo(dx, free), snapTo(dy, free), racks)) }
      } else s.select(select)
      // con la edición bloqueada se elige, pero no se mueve nada (y el arrastre gira la vista)
      if (!apply || s.lock3d) return
      const move3d = apply
      // mientras se arrastra, la vista no se mueve (ni girando ni apuntando)
      const ctrl = controls as unknown as { enabled: boolean } | null
      const wasEnabled = ctrl?.enabled ?? false
      if (ctrl) ctrl.enabled = false
      flyBridge.moving = true
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -e.point.y)
      const start = e.point.clone()
      const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3()
      let started = false
      const move = (ev: PointerEvent) => {
        const r = gl.domElement.getBoundingClientRect()
        ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
        ray.setFromCamera(ndc, camera)
        if (!ray.ray.intersectPlane(plane, hit)) return
        const dx = (hit.x - start.x) * 1000, dy = (hit.z - start.z) * 1000
        if (!started) { if (Math.hypot(dx, dy) < 30) return; usePlan.getState().begin(); started = true }
        move3d(dx, dy, ev.altKey)
      }
      const up = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', up)
        if (ctrl) ctrl.enabled = wasEnabled
        flyBridge.moving = false
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', up)
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => { const st = usePlan.getState(); if (placingNow() || st.viewOnly || (st.lock3d && st.tool !== 'brace')) return; e.stopPropagation(); gl.domElement.style.cursor = apply ? 'grab' : 'pointer' },
    onPointerOut: () => { gl.domElement.style.cursor = '' },
  })
}

/** Redondea al imán elegido (1 m por defecto) si está prendido (Alt mueve libre). */
const snapTo = (v: number, free: boolean) => {
  const { snap, snapStep } = usePlan.getState()
  return snap && !free ? Math.round(v / snapStep) * snapStep : Math.round(v)
}

/** Lo mismo para la pintura de piso, que va más fina (de a 10 cm como mucho). */
const snapPaint = (v: number, free: boolean) => {
  const { snap, snapStep } = usePlan.getState(), step = paintStep(snapStep)
  return snap && !free ? Math.round(v / step) * step : Math.round(v)
}

/** Qué quiere decir cada color del piso (sólo lo que hay en este depósito). */
function Legend({ plan, issues }: { plan: Plan; issues?: Record<string, string> }) {
  const bad = Object.keys(issues ?? {}).length
  const items: [string, string, string][] = [
    ...(plan.rackAreas?.length ? [['area', 'Zona de racks', 'Ahí van los racks'] as [string, string, string]] : []),
    ...(plan.zones.length ? [['zone', 'Zona libre', 'Ahí no van racks'] as [string, string, string]] : []),
    ...(plan.aisles?.length ? [['aisle', 'Pasillo', 'Queda libre para pasar'] as [string, string, string]] : []),
    ...(bad ? [['issue', bad === 1 ? '1 rack en rojo' : `${bad} racks en rojo`, 'Están mal ubicados: el cartel dice por qué'] as [string, string, string]] : []),
  ]
  if (!items.length) return null
  return (
    <ul className="plan3d__legend" aria-label="Qué es cada color">
      {items.map(([k, name, what]) => (
        <li key={k} title={what}>
          {(k === 'issue' ? [undefined] : tintsIn(k === 'area' ? plan.rackAreas : k === 'zone' ? plan.zones : plan.aisles)).map((c) => (
            <i key={c ?? 'siempre'} className={`plan3d__sw plan3d__sw--${k}`} style={!c ? undefined : k === 'zone' ? { boxShadow: `inset 0 0 0 2px ${lineOf(c)}` } : { background: c, opacity: k === 'area' ? 0.6 : 1 }} aria-hidden />
          ))} {name}
        </li>
      ))}
    </ul>
  )
}

/** Una caja con la textura a su medida real (tabiques y pedazos de pared). */
function MeterBox({ w, h, d, y0 = 0 }: { w: number; h: number; d: number; y0?: number }) {
  const g = useMemo(() => boxInMeters(w, h, d, y0), [w, h, d, y0])
  useEffect(() => () => g.dispose(), [g])
  return <primitive object={g} attach="geometry" />
}

/* ------------------------------ Racks ------------------------------ */

const stubMaterials = new Map<string, THREE.Material>()
/** Un pedazo de pared, del color de las paredes y un poco transparente (la pared entera está más baja o apagada). */
function stubMaterial(color?: string, map?: THREE.Texture | null): THREE.Material {
  const key = `${color ?? ''}|${map?.uuid ?? ''}`
  let mt = stubMaterials.get(key)
  if (!mt) {
    mt = new THREE.MeshStandardMaterial({ color: new THREE.Color(color ?? (map ? '#ffffff' : '#d9dce0')), map: map ?? null, roughness: 0.9, transparent: true, opacity: 0.6, depthWrite: false })
    stubMaterials.set(key, mt)
  }
  return mt
}

/**
 * Donde un conector a pared llega más arriba de lo que mide la pared ahí (paredes bajas, de 1 m, para
 * ver los racks), se dibuja un pedacito de pared a la altura del conector: así se ve agarrado a la pared
 * y no flotando en el aire.
 */
function WallTieStubs({ plan, racks }: { plan: Plan; racks: PlacedRack[] }) {
  const map = useSurfaceMap(plan.wallTexture)
  const t = Math.max(100, plan.wallThickness)
  const stubs: { key: string; at: PlanPoint; dir: PlanPoint; y0: number; y1: number }[] = []
  for (const r of racks) {
    if (!r.wallBehind) continue
    const p = r.placement, s = r.structure
    const row = s.rows[s.rows.length - 1]
    const dir = backDir(p)
    for (const [k, hit] of Object.entries(r.wallBehind)) {
      const f = row?.frames.find((x) => x.index === Number(k))
      if (!f) continue
      const spec = wallTieSpec(s.accessories, f.columns[1])
      if (hit.gap > spec.reach || !spec.heights.length) continue
      const lo = Math.min(...spec.heights), hi = Math.max(...spec.heights) + spec.width
      // la pared llega: no hace falta
      if (hit.top >= hi) continue
      const face = backAt(p, f.x)
      stubs.push({ key: `${p.id}-${k}`, at: { x: face.x + dir.x * hit.gap, y: face.y + dir.y * hit.gap }, dir, y0: Math.max(hit.top, lo - 250), y1: hi + 250 })
    }
  }
  if (!stubs.length) return null
  const mat = stubMaterial(plan.wallColor, map)
  return <>{stubs.map((st) => (
    <mesh key={st.key} material={mat} position={[m(st.at.x + st.dir.x * t / 2), m((st.y0 + st.y1) / 2), m(st.at.y + st.dir.y * t / 2)]} rotation-y={Math.atan2(st.dir.x, st.dir.y)} castShadow>
      <MeterBox w={0.5} h={m(st.y1 - st.y0)} d={m(t)} y0={m(st.y0)} />
    </mesh>
  ))}</>
}

/**
 * Un rack ubicado: el modelo del cotizador arma la fila a lo largo de +X con el frente en z = 0 y
 * la profundidad hacia -z; se corre a su lugar y, si la fila va a lo largo del plano, se gira 90°.
 * Sólo se vuelve a dibujar si cambia su lugar o su estructura.
 */
const PlacedRackModel = memo(function PlacedRackModel({ rack, showLoads }: { rack: PlacedRack; showLoads: boolean }) {
  const { placement: p, structure } = rack
  const s = useMemo(() => (showLoads ? structure : { ...structure, pallets: [] }), [structure, showLoads])
  const ties = useMemo(() => ({
    frames: rack.wallFrames ?? [], ends: rack.wallEnds ?? [], spacers: spacersOn(p),
    gaps: rack.wallBehind ? Object.fromEntries(Object.entries(rack.wallBehind).map(([k, v]) => [k, v.gap])) : undefined,
  }), [rack.wallFrames, rack.wallEnds, rack.wallBehind, p])
  const model = <WallTieFramesContext.Provider value={ties}><RackModel structure={s} /></WallTieFramesContext.Provider>
  const placed = p.orientation === 'x'
    ? <group position={[m(p.x), 0, m(p.y + p.depth)]}>{model}</group>
    : <group position={[m(p.x), 0, m(p.y)]} rotation-y={-Math.PI / 2}>{model}</group>
  // girado en ángulo: sobre el centro de su rectángulo (giro horario del plano = −Y en el 3D)
  const a = placementAngle(p)
  if (!a) return placed
  const b = placementRect(p), cx = m(b.x + b.w / 2), cz = m(b.y + b.h / 2)
  return <group position={[cx, 0, cz]} rotation-y={(-a * Math.PI) / 180}><group position={[-cx, 0, -cz]}>{placed}</group></group>
}, (a, b) => a.showLoads === b.showLoads && a.rack.structure === b.rack.structure && (a.rack.wallFrames ?? []).join() === (b.rack.wallFrames ?? []).join() && (a.rack.wallEnds ?? []).join() === (b.rack.wallEnds ?? []).join()
  && JSON.stringify(a.rack.wallBehind ?? null) === JSON.stringify(b.rack.wallBehind ?? null) && a.rack.placement.connectors === b.rack.placement.connectors
  && a.rack.placement.x === b.rack.placement.x && a.rack.placement.y === b.rack.placement.y && placementAngle(a.rack.placement) === placementAngle(b.rack.placement)
  && a.rack.placement.orientation === b.rack.placement.orientation && a.rack.placement.depth === b.rack.placement.depth)

/* ------------------------------ Escena ------------------------------ */

interface Props { plan: Plan; racks?: PlacedRack[]; showLoads?: boolean; issues?: Record<string, string>; size?: RackModuleSize; cameraStamp?: number }

/**
 * A partir de esta cantidad de módulos (contando las dos filas de un rack doble) los racks se dibujan
 * simplificados (cajas, en lote) en vez de con todo el detalle. Lo que pesa son los módulos, no la
 * cantidad de racks: 40 racks cortos van con detalle; 20 filas larguísimas, no.
 */
const MANY_MODULES = 640
/** En un celular o una tablet, antes: la placa de video es más chica. También es desde donde se dibuja con menos puntos por pantalla. */
const SOME_MODULES = 320
const tooMany = (n: number) => n > (isTouchScreen() ? SOME_MODULES : MANY_MODULES)
const modulesIn = (racks: PlacedRack[] | undefined) => (racks ?? []).reduce((n, r) => n + r.structure.rows.length * r.structure.modulesPerRow, 0)

/** En una pantalla angosta (un celular parado) la cámara arranca más lejos, para que entre todo el depósito. */
function narrowFactor(aspect: number): number {
  return aspect >= 1.2 ? 1 : Math.min(3.2, 1.8 / Math.max(0.35, aspect))
}
/** Desde dónde se ve todo el depósito: en pantallas angostas, más lejos y más desde arriba (así lo llena de alto). */
function homeSpot(center: THREE.Vector3, span: number, k: number): [number, number, number] {
  const up = k > 1 ? 1.45 : 1, back = k > 1 ? 0.8 : 1
  return [center.x + span * 0.7 * k * back, span * 0.75 * k * up, center.z + span * 1.05 * k * back]
}

export function Plan3D(props: Props) {
  // (el lienzo ocupa casi toda la pantalla: con eso alcanza para saber si es angosto)
  const startK = typeof window === 'undefined' ? 1 : narrowFactor(window.innerWidth / Math.max(1, window.innerHeight * 0.72))
  const { plan } = props
  // la cámara se ubica una sola vez: después la maneja el usuario (y no salta al mover cosas)
  const [view] = useState(() => {
    const b = planBounds(plan)
    const center = new THREE.Vector3(m((b.minX + b.maxX) / 2), 0, m((b.minY + b.maxY) / 2))
    return { center, span: Math.max(m(b.maxX - b.minX), m(b.maxY - b.minY), 5), half: { x: m(b.maxX - b.minX) / 2, z: m(b.maxY - b.minY) / 2 } }
  })
  const { center, span, half } = view
  const [stats, setStats] = useState<InstanceStats | null>(null)
  const zoomRef = useRef<((k: number) => void) | null>(null)
  const modules = modulesIn(props.racks), many = tooMany(modules)
  const walking = usePlan((s) => !!s.walk)
  const photo = usePlan((s) => s.photo), photoGrid = usePlan((s) => s.photoGrid)
  useEffect(() => { if (!many) setStats(null) }, [many])
  return (
    <div className="plan3d">
    {/* frameloop "demand": se dibuja sólo cuando algo cambia o se mueve la cámara (depósitos grandes) */}
    <Canvas shadows frameloop="demand" dpr={[1, modules > SOME_MODULES ? 1.25 : 2]} camera={{ fov: 40, near: 0.1, far: Math.max(2000, span * 10), position: homeSpot(center, span, startK) }}
      onPointerMissed={() => { const s = usePlan.getState(); s.select(null); s.setPiece(null) }}>
      <color attach="background" args={['#eef0f2']} />
      <hemisphereLight args={['#ffffff', '#cfd3d8', 1]} />
      {/* reflejos del galvanizado (tablillas, riendas): el mismo entorno de paneles de luz que el módulo; sin esto el metal sale oscuro */}
      <Environment resolution={256} frames={1}>
        <Lightformer intensity={2.2} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[20, 20, 1]} />
        <Lightformer intensity={1.2} position={[-8, 2, 4]} rotation-y={Math.PI / 2} scale={[12, 4, 1]} />
        <Lightformer intensity={1.6} position={[8, 3, 6]} rotation-y={-Math.PI / 2} scale={[12, 4, 1]} />
        <Lightformer intensity={0.6} color="#ffe9e9" position={[0, 1, -10]} scale={[20, 3, 1]} />
      </Environment>
      <directionalLight position={[center.x + span, span * 1.5, center.z + span * 0.6]} intensity={1.4} castShadow shadow-bias={-0.0005} shadow-normalBias={0.05}
        shadow-mapSize={[2048, 2048]} shadow-camera-left={-span} shadow-camera-right={span} shadow-camera-top={span} shadow-camera-bottom={-span} />
      {(!photo || photoGrid) && <Grid position={[0, -0.002, 0]} infiniteGrid cellSize={1} sectionSize={5} cellColor="#dfe2e6" sectionColor="#c9cdd2" fadeDistance={span * 4} />}
      <Scene {...props} span={span} onStats={setStats} />
      <ShadowKeeper />
      {/* la rueda acerca hacia donde está el puntero y el clic derecho corre la vista sobre el piso: así se llega a cualquier rincón */}
      <OrbitControls makeDefault target={center} enableDamping zoomToCursor screenSpacePanning={false} maxPolarAngle={Math.PI / 2 - 0.02} minDistance={2} maxDistance={span * 6} />
      <FlyControls center={center} span={span} half={half} racks={props.racks} />
      <WalkControls center={center} span={span} />
      <ZoomBridge zoomRef={zoomRef} min={2} max={span * 6} />
      <IsolateCamera racks={props.racks} center={center} span={span} />
      <CameraMemory stamp={props.cameraStamp ?? 0} />
      <PhotoBridge center={center} span={span} half={half} racks={props.racks} />
    </Canvas>
    {!walking && <div className="zoom-btns" role="group" aria-label="Zoom">
      <button type="button" onClick={() => zoomRef.current?.(1 / 1.4)} aria-label="Acercar" title="Acercar">+</button>
      <button type="button" onClick={() => zoomRef.current?.(1.4)} aria-label="Alejar" title="Alejar">−</button>
    </div>}
    {!walking && <Legend plan={plan} issues={props.issues} />}
    {stats && (
      <div className="plan3d__stats" aria-live="polite">
        {fmt(stats.racks)} racks · {fmt(stats.pieces)} piezas{stats.detail !== 'completo' && <> · vista {stats.detail === 'medio' ? 'simplificada' : 'sólo estructura'} para que no se trabe</>}
      </div>
    )}
    </div>
  )
}

/**
 * Saca las fotos del depósito: desde cada punto de vista, dibuja y guarda la imagen del lienzo. Mientras
 * tanto la cámara se mueve sola y después vuelve a donde estaba.
 */
function PhotoBridge({ center, span, half, racks }: { center: THREE.Vector3; span: number; half: { x: number; z: number }; racks?: PlacedRack[] }) {
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene), camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update(): void; enabled: boolean } | null
  useEffect(() => {
    photoBridge.shoot = async (only?: number[]) => {
      const pos0 = camera.position.clone(), tgt0 = controls?.target.clone()
      const out: { name: string; url: string }[] = []
      // se encuadran los racks (lo que se quiere mostrar); sin racks, el depósito
      const fr = photoFrame((racks ?? []).map((r) => ({ ...placementRect(r.placement), height: r.structure.config.height })), { center, span, half })
      const spots = photoSpots(fr.center, fr.span, fr.half, fr.top)
      for (let i = 0; i < spots.length; i++) {
        if (only && !only.includes(i)) continue
        const sp = spots[i]
        camera.position.set(...sp.at)
        if (controls) { controls.target.set(...sp.look); controls.update() } else camera.lookAt(...sp.look)
        camera.updateMatrixWorld()
        // dos cuadros: el primero deja que lo que depende de la cámara (carteles, niveles de detalle) se acomode
        await new Promise((r) => requestAnimationFrame(r))
        gl.render(scene, camera)
        out.push({ name: sp.name, url: gl.domElement.toDataURL('image/jpeg', 0.92) })
      }
      camera.position.copy(pos0)
      if (controls && tgt0) { controls.target.copy(tgt0); controls.update() }
      invalidate()
      return out
    }
    photoBridge.snap = () => { gl.render(scene, camera); return gl.domElement.toDataURL('image/jpeg', 0.92) }
    return () => { photoBridge.shoot = null; photoBridge.snap = null }
  }, [gl, scene, camera, controls, center, span, half, racks])
  return null
}

function Scene({ plan, racks = [], showLoads = true, issues = {}, size, span, onStats }: Props & { span: number; onStats(s: InstanceStats): void }) {
  const showWeights = usePlan((s) => s.showWeights), showNotes = usePlan((s) => s.showNotes)
  const selection = usePlan((s) => s.selection)
  // las capas apagadas tampoco se ven en el 3D
  const hidden = usePlan((s) => s.hidden)
  const aisleGap = usePlan((s) => s.layout.aisle)
  // sacando fotos: sin cotas ni carteles de aviso
  const photo = usePlan((s) => s.photo), photoDims = usePlan((s) => s.photoDims)
  const drag = useDrag()
  const live = usePlan((s) => s.live)
  const wallMap = useSurfaceMap(plan.wallTexture), floorMap = useSurfaceMap(plan.floorTexture)
  const poly = useMemo(() => outlinePolygon(plan.outline, 300), [plan.outline])
  // una malla por pared del contorno, cada una con su alto
  const wallMeshes = useMemo(() => {
    const seg = outlineSegments(plan.outline, 300)
    return wallGeometries(seg.points, seg.edgeOf, (i) => edgeHeight(plan, i), plan.wallThickness)
  }, [plan.outline, plan.wallHeight, plan.wallThickness]) // eslint-disable-line react-hooks/exhaustive-deps -- el alto sale de outline y wallHeight
  useEffect(() => () => { for (const g of wallMeshes.values()) g.dispose() }, [wallMeshes])
  const floor = useMemo(() => {
    // la figura se dibuja en XY y se acuesta: (x, y) del plano → (x, -y) para que quede en +z
    const shape = new THREE.Shape(poly.map((p) => new THREE.Vector2(m(p.x), -m(p.y))))
    return new THREE.ShapeGeometry(shape)
  }, [poly])
  const placements: RackPlacement[] = useMemo(() => racks.map((r) => r.placement), [racks])
  const tops = useMemo(() => Object.fromEntries(racks.map((r) => [r.placement.id, loadTopOf(r)])), [racks])
  sceneRacks = placements
  sceneSize = size
  sceneTops = tops
  // las columnas llegan hasta el techo; sin paredes, un poco más arriba que el rack más alto (o 6 m)
  const columnH = plan.wallHeight > 0 ? plan.wallHeight : Math.max(6000, ...racks.map((r) => r.structure.config.height + 1000))
  // "ver solo este": se dibujan sólo los racks aislados (los cambios se siguen haciendo sobre todos)
  const isolate = usePlan((s) => s.isolate)
  const shown = useMemo(() => {
    if (!isolate) return racks
    const ids = new Set(isolate)
    const only = racks.filter((r) => ids.has(r.placement.id))
    return only.length ? only : racks
  }, [racks, isolate])
  const shownPlacements = useMemo(() => shown.map((r) => r.placement), [shown])
  // con muchísimos módulos a la vista, van simplificados
  const simple = tooMany(modulesIn(shown))
  const isSel = (kind: string, id: string | number) => (!!selection && selection.kind === kind && ('id' in selection ? selection.id : 'index' in selection ? selection.index : undefined) === id)
    || (selection?.kind === 'many' && typeof id === 'string' && isPicked(selection, kind, id))
  const selRacks = useMemo(() => new Set(selectedRackIds(selection)), [selection])
  // un solo rack elegido: se dibuja aparte, con sus piezas para tocar
  const selOne = selection?.kind === 'rack' ? selection.id : null
  const pickRack = selOne && shown === racks ? shown.find((r) => r.placement.id === selOne) ?? null : null
  const bakedRacks = useMemo(() => (pickRack ? shown.filter((r) => r !== pickRack) : shown), [shown, pickRack])
  const isRackSel = (id: string) => selRacks.has(id)
  const handle = Math.max(0.18, span * 0.006)
  const tag = Math.min(1.6, Math.max(0.55, span * 0.022))

  return (
    <>
      <mesh geometry={floor} material={surfaceMaterial('floor', plan.floorColor, floorMap)} rotation-x={-Math.PI / 2} position={[0, 0.001, 0]} receiveShadow
        onClick={(e) => {
          // un clic (sin arrastrar) en el piso: a pie, caminar hasta ahí; con la herramienta de figuras, poner una
          if (e.delta > 4) return
          const s = usePlan.getState()
          const at = { x: Math.round(e.point.x * 1000), y: Math.round(e.point.z * 1000) }
          if (s.walk) { e.stopPropagation(); s.setWalk({ ...s.walk, ...at }) }
          // pintando: los puntos los pone PaintDraft3D
          else if (s.tool === 'paint') return
          else if (s.tool === 'rackpaste' && s.clipRacks?.length && size) {
            // pegar lo copiado donde se tocó el piso (queda la herramienta para pegar más)
            e.stopPropagation()
            let ids: string[] = []
            const c = pasteCenter(s.clipRacks, at, size, placements)
            const pasted = pasteRacks(freezeRacks(s.plan, placements), s.clipRacks, c, size)
            s.commit(() => pasted.plan); ids = pasted.ids
            s.select(rackSelection(ids))
          }
          else if (s.tool === 'object' && s.placeObject) {
            // poner el objeto elegido en "Mis piezas" donde se tocó el piso
            e.stopPropagation()
            let id = ''
            s.commit((pl) => { const r = addObject(pl, s.placeObject!, at, s.placeObject!.id); id = r.id; return r.plan })
            // la escalera de "Herramientas" se pone una sola vez y queda elegida para cambiarla
            if (!s.placeObject.id) s.setPlaceObject(null)
            usePlan.getState().select({ kind: 'object', id })
          }
          else if (s.tool === 'text') {
            // un comentario donde se tocó el piso: queda elegido para escribirle lo que dice
            e.stopPropagation()
            const id = newId('t')
            s.commit((pl) => ({ ...pl, texts: [...(pl.texts ?? []), { id, ...at, text: 'Comentario', size: 500 }] }))
            s.setTool('select')
            usePlan.getState().select({ kind: 'text', id })
          }
          else if (s.tool === 'symbol' && isFigure(s.symbolKind)) {
            e.stopPropagation()
            const id = newId('s')
            s.commit((pl) => ({ ...pl, symbols: [...(pl.symbols ?? []), { id, ...at, kind: s.symbolKind }] }))
            s.setTool('select')
            // queda elegida (aunque el 3D esté bloqueado): se abre su panel, con la pose y la ropa
            usePlan.getState().select({ kind: 'symbol', id })
          }
          // herramienta Arriostre: el piso cerca de una columna la elige; lejos de todo, con una punta elegida, busca la pared de enfrente
          else if (s.tool === 'brace') {
            e.stopPropagation()
            if (size) bracePlanClick(at, { racks: sceneRacks, size, tops: sceneTops }, 700)
          }
          // un clic en el piso vacío suelta lo elegido (con Ctrl o Shift no: se está sumando a la selección)
          // (lo que va apoyado en el piso, una zona o una línea pintada, está a milímetros: cuenta como algo delante)
          // (sólo si lo primero que toca el clic es el piso: si hay un rack, una pared o algo delante, ese clic es suyo)
          else if (!e.ctrlKey && !e.shiftKey && !e.metaKey && (s.selection || s.piece) && !(e.intersections[0] && (s.lock3d ? e.intersections[0].distance < e.distance - 0.05 : e.intersections[0].eventObject !== e.eventObject))) { s.select(null); s.setPiece(null) }
        }} />

      {/* objetos propios (los de "Mis piezas"): cajas y cilindros con sus medidas, giro y altura */}
      {(plan.objects ?? []).map((o) => o.shape === 'escalera' ? (
        <Stairs key={o.id} o={o} selected={isSel('object', o.id)} selectedMaterial={MAT.selected} position={[m(o.x), m(o.z), m(o.y)]} rotation-y={(-o.rot * Math.PI) / 180}
          {...drag({ kind: 'object', id: o.id }, (dx, dy, free) => live((pl) => ({ ...pl, objects: pl.objects?.map((q) => (q.id === o.id ? { ...q, x: snapTo(o.x + dx, free), y: snapTo(o.y + dy, free) } : q)) })))} />
      ) : (
        <mesh key={o.id} position={[m(o.x), m(o.z) + m(o.h) / 2, m(o.y)]} rotation-y={(-o.rot * Math.PI) / 180} castShadow
          material={isSel('object', o.id) ? MAT.selected : objectMaterial(o.color)}
          {...drag({ kind: 'object', id: o.id }, (dx, dy, free) => live((pl) => ({ ...pl, objects: pl.objects?.map((q) => (q.id === o.id ? { ...q, x: snapTo(o.x + dx, free), y: snapTo(o.y + dy, free) } : q)) })))}>
          {o.shape === 'cilindro' ? <cylinderGeometry args={[m(o.w) / 2, m(o.w) / 2, m(o.h), 32]} /> : <boxGeometry args={[m(o.w), m(o.h), m(o.d)]} />}
        </mesh>
      ))}

      {/* los símbolos del plano: personas y autoelevadores como figuras (para ver la escala); el resto, un cartel en un poste */}
      {!hidden.simbolos && (plan.symbols ?? []).map((f) => (
        <group key={f.id} position={[m(f.x), 0, m(f.y)]} rotation-y={(-(f.rot ?? 0) * Math.PI) / 180}
          onClick={(e: ThreeEvent<MouseEvent>) => {
            // con el 3D bloqueado tocarla no la elige: se avisa cómo se edita
            const s = usePlan.getState()
            if (!s.lock3d || s.viewOnly || s.walk || e.delta > 6 || placingNow() || s.tool === 'brace') return
            e.stopPropagation()
            s.setNotice(f.kind === 'persona' ? 'El 3D está bloqueado. Para cambiarle la pose o la ropa, tocá "Bloqueado" (arriba) y después la persona.' : 'El 3D está bloqueado. Para editarlo, tocá "Bloqueado" (arriba) y volvé a tocarlo.')
          }}
          {...drag({ kind: 'symbol', id: f.id }, (dx, dy, free) => live((pl) => ({ ...pl, symbols: pl.symbols?.map((q) => (q.id === f.id ? { ...q, x: snapTo(f.x + dx, free), y: snapTo(f.y + dy, free) } : q)) })))}>
          {/* de lejos la persona es finita: se la puede tocar en todo su contorno, no sólo justo en el cuerpo */}
          {f.kind === 'persona' && <mesh visible={false} position={[0, 0.95, 0]}><boxGeometry args={[0.7, 1.9, 0.6]} /></mesh>}
          {f.kind === 'persona' ? <Person look={f.look} selected={isSel('symbol', f.id)} /> : f.kind === 'autoelevador' ? <><Forklift selected={isSel('symbol', f.id)} color={f.color} />{f.color && isSel('symbol', f.id) && <PickedMark w={1.3} d={3.5} />}</> : f.kind === 'apilador' ? <Stacker s={f} selected={isSel('symbol', f.id)} /> : <SignPost kind={f.kind} selected={isSel('symbol', f.id)} />}
        </group>
      ))}

      {/* paredes del contorno (viendo un rack solo, no están: taparían el rack) */}
      {shown === racks && !hidden.paredes && [...wallMeshes].map(([i, g]) => (
        // tocando una pared (sin arrastrar) se elige, para cambiarle el alto
        <mesh key={`pared${i}`} geometry={g} material={isSel('edge', i) ? MAT.selected : surfaceMaterial('wall', plan.wallColor, wallMap)} castShadow
          onClick={(e: ThreeEvent<MouseEvent>) => {
            const s = usePlan.getState()
            if (e.delta > 6 || s.walk || s.viewOnly || placingNow() || (s.lock3d && s.tool !== 'brace')) return
            // si hay algo delante (un rack), el clic es de eso y no de la pared de atrás
            if (e.intersections[0] && e.intersections[0].distance < e.distance - 0.05) return
            e.stopPropagation()
            // herramienta Arriostre: tocar la pared de enfrente lleva el arriostre hasta ella
            if (s.tool === 'brace') { if (size) bracePlanClick({ x: Math.round(e.point.x * 1000), y: Math.round(e.point.z * 1000) }, { racks: sceneRacks, size, tops: sceneTops }, 700); return }
            s.select({ kind: 'edge', index: i })
          }} />
      ))}

      {/* esquinas del contorno: se arrastran para cambiar la forma del depósito */}
      {!hidden.paredes && plan.outline.points.map((p, i) => (
        <mesh key={`v${i}`} position={[m(p.x), m(Math.max(edgeHeight(plan, i), edgeHeight(plan, (i - 1 + plan.outline.points.length) % plan.outline.points.length))) + handle * 0.6, m(p.y)]} material={isSel('vertex', i) ? MAT.selected : MAT.handle}
          {...drag({ kind: 'vertex', index: i }, (dx, dy, free) => live((pl) => moveVertex(pl, i, { x: snapTo(p.x + dx, free), y: snapTo(p.y + dy, free) })))}>
          <cylinderGeometry args={[handle, handle, handle * 1.2, 20]} />
        </mesh>
      ))}

      {/* cotas y medidas, como en el plano (viendo un rack solo, no) */}
      {shown === racks && (!photo || photoDims) && <Dims3D plan={plan} placements={placements} racks={racks} span={span} />}

      {/* los textos del plano: carteles de comentario; se tocan para cambiarlos y se arrastran para moverlos */}
      {!hidden.textos && (plan.texts ?? []).map((t) => (
        <group key={t.id} position={[m(t.x), 0, m(t.y)]}>
          <Note3D text={t.text} size={t.size} color={t.color} selected={isSel('text', t.id)}
            handlers={drag({ kind: 'text', id: t.id }, (dx, dy, free) => live((pl) => ({ ...pl, texts: pl.texts?.map((x) => (x.id === t.id ? { ...x, x: snapTo(t.x + dx, free), y: snapTo(t.y + dy, free) } : x)) })))} />
        </group>
      ))}

      {/* portones: seccionales, con su marco, sus hojas y la franja de seguridad; se corren a lo largo de la pared */}
      {/* sin paredes no hay portones a la vista (quedan guardados para cuando vuelvan las paredes) */}
      {!hidden.portones && plan.doors.map((d) => {
        const span = doorSpan(plan, d), wall = doorWall(plan, d)
        // en una pared sin alto (o un tabique que ya no está) no hay portón a la vista (queda guardado)
        if (!span || wall.height <= 0 || (d.wall && hidden.tabiques)) return null
        const { c, t } = span
        const T = m(wall.thickness) * 1.4
        return (
          <group key={d.id} position={[m(c.x), 0, m(c.y)]} rotation-y={-Math.atan2(t.y, t.x)}>
            {doorKind(d) === 'puerta'
              ? <Puerta3D width={m(d.width)} height={m(Math.min(d.height, wall.height))} thickness={T} color={d.color} selected={isSel('door', d.id)} />
              : <Door3D width={m(d.width)} height={m(d.height)} thickness={T} color={d.color} selected={isSel('door', d.id)} />}
            {/* su nombre ("Acceso A"), arriba del portón */}
            {d.label !== false && !!d.name?.trim() && (() => {
              const { tex, aspect } = labelTexture(d.name.trim().toUpperCase(), '#ffffff', '#24272b')
              const h = Math.min(0.9, Math.max(0.4, m(d.width) * 0.12))
              return <sprite position={[0, m(d.height) + h * 0.8, 0]} scale={[h * aspect, h, 1]} renderOrder={9} raycast={() => null}><spriteMaterial map={tex} transparent depthTest={false} depthWrite={false} /></sprite>
            })()}
            {/* caja invisible para tocarlo y correrlo */}
            <mesh material={MAT.rackHit} position={[0, m(d.height) / 2, 0]}
              {...drag({ kind: 'door', id: d.id }, (dx, dy) => live((pl) => ({
                ...pl, doors: pl.doors.map((x) => { const e = x.id === d.id ? doorEdge(pl, x) : null; return e ? { ...x, t: nearestOnEdge(e, { x: c.x + dx, y: c.y + dy }).t } : x }),
              })))}>
              <boxGeometry args={[m(d.width), m(d.height), T * 1.2]} />
            </mesh>
          </group>
        )
      })}

      {/* tabiques */}
      {!hidden.tabiques && plan.walls.map((w) => {
        const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)
        if (len < 1) return null
        // alto propio del tabique, o 3 m (sin pasar el alto de las paredes, si hay); con alto 0 queda sólo en el plano
        const h = Math.min(plan.wallHeight > 0 ? plan.wallHeight : Infinity, w.height ?? 3000)
        if (h <= 0) return null
        return (
          <mesh key={w.id} material={isSel('wall', w.id) ? MAT.selected : surfaceMaterial('inner', plan.wallColor, wallMap)} position={[m((w.a.x + w.b.x) / 2), m(h) / 2, m((w.a.y + w.b.y) / 2)]}
            rotation-y={-Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x)} castShadow receiveShadow
            {...drag({ kind: 'wall', id: w.id }, (dx, dy, free) => live((pl) => ({
              ...pl, walls: pl.walls.map((x) => {
                if (x.id !== w.id) return x
                const ax = snapTo(w.a.x + dx, free), ay = snapTo(w.a.y + dy, free)
                return { ...x, a: { x: ax, y: ay }, b: { x: w.b.x + ax - w.a.x, y: w.b.y + ay - w.a.y } }
              }),
            })))}>
            <MeterBox w={m(len) + m(w.thickness) * 0.5} h={m(h)} d={m(w.thickness)} />
          </mesh>
        )
      })}

      {/* columnas */}
      {!hidden.columnas && plan.columns.map((c) => (
        <mesh key={c.id} material={isSel('column', c.id) && !c.color ? MAT.selected : tint('column', c.color)} position={[m(c.x), m(columnH) / 2, m(c.y)]} castShadow
          {...drag({ kind: 'column', id: c.id }, (dx, dy, free) => live((pl) => ({
            ...pl, columns: pl.columns.map((x) => (x.id === c.id ? { ...x, x: snapTo(c.x + dx, free), y: snapTo(c.y + dy, free) } : x)),
          })))}>
          {c.shape === 'round'
            ? <cylinderGeometry args={[m(c.w) / 2, m(c.w) / 2, m(columnH), 24]} />
            : <boxGeometry args={[m(c.w), m(columnH), m(c.d)]} />}
          {c.color && isSel('column', c.id) && <group position-y={-m(columnH) / 2}><PickedMark w={m(c.w)} d={m(c.shape === 'round' ? c.w : c.d)} /></group>}
        </mesh>
      ))}

      {/* zonas libres */}
      {!hidden.zonas && plan.zones.map((z) => (
        // sólo el borde en rojo (el relleno se mezclaba con el amarillo de los pasillos); adentro se sigue pudiendo agarrar
        <group key={z.id} position={[m(z.x + z.w / 2), 0, m(z.y + z.d / 2)]}
          {...drag({ kind: 'zone', id: z.id }, (dx, dy, free) => live((pl) => ({
            ...pl, zones: pl.zones.map((x) => (x.id === z.id ? { ...x, x: snapTo(z.x + dx, free), y: snapTo(z.y + dy, free) } : x)),
          })))}>
          <mesh material={tint(isSel('zone', z.id) ? 'zoneSelected' : 'zone', z.color)} rotation-x={-Math.PI / 2} position-y={0.01} renderOrder={1}>
            <planeGeometry args={[m(z.w), m(z.d)]} />
          </mesh>
          {zoneEdges(m(z.w), m(z.d), isSel('zone', z.id) ? 0.3 : 0.18).map((e, i) => (
            <mesh key={i} material={tint('zoneEdge', z.color)} rotation-x={-Math.PI / 2} position={[e.x, 0.012, e.z]} renderOrder={3}>
              <planeGeometry args={[e.w, e.d]} />
            </mesh>
          ))}
        </group>
      ))}
      {/* cada zona dice qué es, además del color */}
      {/* el cartel de la zona libre: su nombre si le pusieron uno; si no, «zona libre» */}
      {!hidden.zonas && plan.zones.map((z) => <FloorLabel key={`t-${z.id}`} rect={z} text={zoneLabel(z.name)} color={z.color ? inkOf(z.color) : '#8f1423'} y={0.013} />)}
      {!hidden.areas && (plan.rackAreas ?? []).filter((a) => !a.parts).map((a) => <FloorLabel key={`t-${a.id}`} rect={a} text="ZONA DE RACKS" color={a.color ? inkOf(a.color) : '#1f4f86'} y={0.006} />)}
      {/* con varios productos: el lugar reservado de los que todavía no se arman, en gris y con su nombre */}
      {!hidden.areas && (plan.rackAreas ?? []).filter((a) => a.parts).flatMap((a) => partRects(a, aisleGap).filter((r) => r.part.product).map((r, i) => (
        <group key={`r-${a.id}-${i}`}>
          <mesh material={MAT.reserved} rotation-x={-Math.PI / 2} position={[m(r.x + r.w / 2), 0.005, m(r.y + r.d / 2)]} raycast={() => null}><planeGeometry args={[m(r.w), m(r.d)]} /></mesh>
          <FloorLabel rect={r} text={`${productShort(r.part.product!).toUpperCase()} · RESERVADO`} color="#3f4650" y={0.0065} />
        </group>
      )))}
      {!hidden.pasillos && (plan.aisles ?? []).map((a) => <FloorLabel key={`t-${a.id}`} rect={a} text={(a.name?.trim() || 'PASILLO').toUpperCase()} color={a.color ? inkOn(a.color) : '#5c4300'} y={0.009} />)}
      {/* por qué un rack está en rojo: el motivo, arriba del rack (en las fotos, no) */}
      {!hidden.racks && !photo && shown.filter(({ placement: p }) => issues[p.id]).slice(0, 80).map(({ placement: p, structure }) => {
        const b = placementRect(p)
        return <IssueTag key={`why-${p.id}`} text={issues[p.id]} size={tag} at={[m(b.x + b.w / 2), m(structure.config.height) + tag * 0.9, m(b.y + b.h / 2)]} />
      })}
      {size && <PasteGhost size={size} others={placements} defaultHeight={racks[0]?.structure.config.height ?? 6000} />}

      {/* zonas de racks (tinte azul) y pasillos marcados (amarillo) sobre el piso */}
      {!hidden.areas && (plan.rackAreas ?? []).map((a) => (
        <mesh key={a.id} material={tint(isSel('area', a.id) ? 'areaSelected' : 'area', a.color)} rotation-x={-Math.PI / 2} position={[m(a.x + a.w / 2), 0.004, m(a.y + a.d / 2)]}
          {...drag({ kind: 'area', id: a.id }, (dx, dy, free) => live((pl) => updateRect(pl, 'area', a.id, () => ({ x: snapTo(a.x + dx, free), y: snapTo(a.y + dy, free) }))))}>
          <planeGeometry args={[m(a.w), m(a.d)]} />
        </mesh>
      ))}
      {!hidden.pasillos && (plan.aisles ?? []).map((a) => (
        <mesh key={a.id} renderOrder={2} material={tint(isSel('aisle', a.id) ? 'aisleSelected' : 'aisle', a.color)} rotation-x={-Math.PI / 2} position={[m(a.x + a.w / 2), 0.007, m(a.y + a.d / 2)]}
          {...drag({ kind: 'aisle', id: a.id }, (dx, dy, free) => live((pl) => updateRect(pl, 'aisle', a.id, () => ({ x: snapTo(a.x + dx, free), y: snapTo(a.y + dy, free) }))))}>
          <planeGeometry args={[m(a.w), m(a.d)]} />
        </mesh>
      ))}

      {/* pintura de piso */}
      {!hidden.pintura && (plan.paints ?? []).map((l, i) => (
        <Paint3D key={l.id} line={l} order={i} selected={!photo && isSel('paint', l.id)} edge={Math.max(30, span * 1.5)} handle={handle}
          handlers={drag({ kind: 'paint', id: l.id }, (dx, dy, free) => live((pl) => ({ ...pl, paints: pl.paints?.map((q) => (q.id === l.id ? { ...q, points: l.points.map((o) => ({ x: o.x + snapPaint(dx, free), y: o.y + snapPaint(dy, free) })) } : q)) })))}
          pointHandlers={(k) => drag({ kind: 'paint', id: l.id }, (dx, dy, free) => live((pl) => ({ ...pl, paints: pl.paints?.map((q) => (q.id === l.id ? { ...q, points: l.points.map((o, j) => (j === k ? { x: snapPaint(o.x + dx, free), y: snapPaint(o.y + dy, free) } : o)) } : q)) })))} />
      ))}
      <PaintDraft3D racks={placements} handle={handle} />

      {/* muchos racks: en lote, con una sola malla invisible para tocarlos y arrastrarlos */}
      {simple && !hidden.racks && <>
        <RackInstances racks={shown} showLoads={showLoads} onStats={onStats} />
        <RackHitInstances racks={shown} placements={shownPlacements}
          onDown={(e, p) => drag({ kind: 'rack', id: p.id }, (dx, dy, free) => live((pl) => (size ? moveRackWithin(freezeRacks(pl, placements), p.id, snapTo(p.x + dx, free), snapTo(p.y + dy, free), size) : moveRack(freezeRacks(pl, placements), p.id, snapTo(p.x + dx, free), snapTo(p.y + dy, free))))).onPointerDown(e)} />
        {shown.filter(({ placement: p }) => isRackSel(p.id) || issues[p.id]).map(({ placement: p, structure }) => {
          const b = placementRect(p)
          const H = m(structure.config.height) + 0.02
          return (
            <mesh key={`mark-${p.id}`} material={isRackSel(p.id) ? MAT.rackSelected : MAT.rackIssue} position={[m(b.x + b.w / 2), H / 2, m(b.y + b.h / 2)]} rotation-y={(-placementAngle(p) * Math.PI) / 180} raycast={() => null}>
              <boxGeometry args={[m(b.w) + 0.04, H, m(b.h) + 0.04]} />
            </mesh>
          )
        })}
      </>}

      {/* pocos racks: el modelo con todo el detalle y, encima, una caja invisible para tocarlo y arrastrarlo */}
      {/* todos juntos: horneados (se ven igual, en pocas pasadas); uno visto solo: vivo, para tocar sus piezas */}
      {!simple && !hidden.racks && (shown !== racks
        ? shown.map((r) => <PickableRack key={r.placement.id} rack={r} showLoads={showLoads} all={racks} isolated={!photo} />)
        : <>
          <BakedRacks racks={bakedRacks} showLoads={showLoads} showWeights={showWeights} showNotes={showNotes} />
          {/* el rack elegido va "vivo": con otro toque se elige una viga o una columna suyo (y Supr saca sólo esa pieza) */}
          {pickRack && <PickableRack key={pickRack.placement.id} rack={pickRack} showLoads={showLoads} all={racks} />}
        </>)}
      {!hidden.racks && shown === racks && size && <Braces plan={plan} racks={racks} size={size} />}
      {!hidden.racks && shown === racks && size && <BracePoints plan={plan} racks={racks} size={size} tops={tops} />}
      {!hidden.racks && shown === racks && <WallTieStubs plan={plan} racks={racks} />}
      {/* viendo un rack solo no hay caja para agarrarlo: se tocan sus piezas (vigas y columnas) */}
      {!simple && !hidden.racks && shown === racks && shown.map(({ placement: p, structure }) => {
        const b = placementRect(p)
        const H = m(structure.config.height) + 0.02
        const mat = isRackSel(p.id) ? MAT.rackSelected : issues[p.id] ? MAT.rackIssue : MAT.rackHit
        return (
          <mesh key={`hit-${p.id}`} material={mat} position={[m(b.x + b.w / 2), H / 2, m(b.y + b.h / 2)]} rotation-y={(-placementAngle(p) * Math.PI) / 180}
            {...drag({ kind: 'rack', id: p.id }, (dx, dy, free) => live((pl) => (size ? moveRackWithin(freezeRacks(pl, placements), p.id, snapTo(p.x + dx, free), snapTo(p.y + dy, free), size) : moveRack(freezeRacks(pl, placements), p.id, snapTo(p.x + dx, free), snapTo(p.y + dy, free)))))}>
            <boxGeometry args={[m(b.w) + 0.04, H, m(b.h) + 0.04]} />
          </mesh>
        )
      })}
    </>
  )
}

const BRACE_HIT = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
const POINT_MAT = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4, emissive: '#2f6fb8', emissiveIntensity: 0.35 })
const PICK_MAT = new THREE.MeshStandardMaterial({ color: '#2f6fb8', roughness: 0.4, emissive: '#2f6fb8', emissiveIntensity: 0.6 })
const UP = new THREE.Vector3(0, 1, 0)
/**
 * Arriostres superiores: literalmente una columna de rack (la columna del rack del que sale, con sus
 * agujeros) acostada arriba de todo, de la columna de un pórtico a la del de enfrente (o a la columna del
 * edificio, o a la pared), tomada en cada punta con una base roja como la del piso. Se tocan para elegirlos.
 */
function Braces({ plan, racks, size }: { plan: Plan; racks: PlacedRack[]; size: RackModuleSize }) {
  const lines = useMemo(() => braceLines(plan, racks, size), [plan, racks, size])
  const selection = usePlan((s) => s.selection)
  const drag = useDrag()
  return <>{lines.map((l) => {
    // el eje del arriostre va 12 cm por debajo de la punta de la columna: la base (vertical, contra la cara de la columna) la toma en su tramo de arriba
    const a = new THREE.Vector3(m(l.a.x), m(l.height) - 0.12, m(l.a.y)), b = new THREE.Vector3(m(l.b.x), m(l.height) - 0.12, m(l.b.y))
    const L = a.distanceTo(b)
    if (L < 0.05) return null
    const q = new THREE.Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize())
    const profile = l.rack.structure.upright
    const geo = uprightGeometry(profile, Math.max(100, Math.round(l.length / 10) * 10))
    const plate = basePlateGeometry(profile)
    const sel = isPicked(selection, 'brace', l.brace.id)
    const mat = sel ? MATERIALS.yellow : paintMaterial(l.rack.structure.accessories.uprightColor)
    return (
      <group key={l.brace.id} position={a} quaternion={q}>
        {/* la columna acostada con la cara de las ranuras hacia arriba, y una base en cada punta */}
        <group rotation-y={-Math.PI / 2}>
          <mesh geometry={geo} material={mat} castShadow raycast={() => null} />
          <mesh geometry={plate} material={sel ? MATERIALS.yellow : MATERIALS.painted} castShadow raycast={() => null} />
          <group position={[0, L, 0]} rotation-z={Math.PI}><mesh geometry={plate} material={sel ? MATERIALS.yellow : MATERIALS.painted} castShadow raycast={() => null} /></group>
        </group>
        {/* más gruesa e invisible: para tocarlo fácil */}
        <mesh material={BRACE_HIT} position={[0, L / 2, 0]} {...drag({ kind: 'brace', id: l.brace.id })}>
          <boxGeometry args={[0.4, L, 0.4]} />
        </mesh>
      </group>
    )
  })}</>
}

/** Herramienta Arriostre: los puntos donde puede apoyar (arriba de cada columna de cada pórtico, y de las columnas del edificio). Se tocan para elegir de cuál a cuál va. */
function BracePoints({ plan, racks, size, tops }: { plan: Plan; racks: PlacedRack[]; size: RackModuleSize; tops: Record<string, number> }) {
  const tool = usePlan((s) => s.tool)
  const pick = usePlan((s) => s.bracePick)
  const on = tool === 'brace'
  const points = useMemo(() => (on ? bracePoints(plan, racks.map((r) => r.placement), size) : []), [on, plan, racks, size])
  const ys = useMemo(() => {
    const byId = new Map(racks.map((r) => [r.placement.id, r]))
    const maxTop = Math.max(2000, ...racks.map((r) => Math.max(...r.structure.frames.flatMap((f) => f.columns))))
    return points.map((p) => (p.kind === 'rack' ? frameTop(byId.get(p.rack)!, p.frame) : maxTop))
  }, [points, racks])
  const ref = useRef<THREE.InstancedMesh>(null)
  const r = Math.max(0.09, Math.min(0.16, 0.012 * Math.sqrt(size.width / 100)))
  useEffect(() => {
    const im = ref.current
    if (!im) return
    const mtx = new THREE.Matrix4()
    points.forEach((p, i) => { mtx.makeTranslation(m(p.x), m(ys[i]) + r, m(p.y)); im.setMatrixAt(i, mtx) })
    im.count = points.length
    im.instanceMatrix.needsUpdate = true
    invalidate()
  }, [points, ys, r])
  if (!on || !points.length) return null
  const layer = { racks: racks.map((x) => x.placement), size, tops }
  const onDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0 || e.instanceId === undefined) return
    const p: BracePoint | undefined = points[e.instanceId]
    if (!p) return
    e.stopPropagation()
    bracePointClick(p, layer)
  }
  const pickY = pick ? (points.findIndex((p) => (p.kind === 'rack' && pick.kind === 'rack' ? p.rack === pick.rack && p.frame === pick.frame && p.col === pick.col : p.kind === 'column' && pick.kind === 'column' && p.column === pick.column))) : -1
  return (
    <>
      <instancedMesh key={points.length} ref={ref} args={[undefined, undefined, points.length]} material={POINT_MAT} onPointerDown={onDown} frustumCulled={false}>
        <sphereGeometry args={[r, 12, 10]} />
      </instancedMesh>
      {pick && pickY >= 0 && (
        <mesh position={[m(pick.x), m(ys[pickY]) + r, m(pick.y)]} material={PICK_MAT} raycast={() => null}>
          <sphereGeometry args={[r * 1.8, 16, 12]} />
        </mesh>
      )}
    </>
  )
}

/** Cajas invisibles de todos los racks en una sola malla: el toque dice qué rack es (instanceId). */
function RackHitInstances({ racks, placements, onDown }: {
  racks: PlacedRack[]; placements: RackPlacement[]; onDown(e: ThreeEvent<PointerEvent>, p: RackPlacement): void
}) {
  const gl = useThree((s) => s.gl)
  const mesh = useMemo(() => {
    const g = new THREE.BoxGeometry(1, 1, 1)
    const im = new THREE.InstancedMesh(g, MAT.rackHit, racks.length)
    const mtx = new THREE.Matrix4()
    racks.forEach(({ placement: p, structure }, i) => {
      const b = placementRect(p)
      const H = m(structure.config.height) + 0.02
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (-placementAngle(p) * Math.PI) / 180)
      im.setMatrixAt(i, mtx.compose(new THREE.Vector3(m(b.x + b.w / 2), H / 2, m(b.y + b.h / 2)), q, new THREE.Vector3(m(b.w) + 0.04, H, m(b.h) + 0.04)))
    })
    im.instanceMatrix.needsUpdate = true
    im.computeBoundingSphere()
    return im
  }, [racks])
  useEffect(() => () => { mesh.geometry.dispose(); mesh.dispose() }, [mesh])
  return (
    <primitive object={mesh}
      onPointerDown={(e: ThreeEvent<PointerEvent>) => { const p = e.instanceId !== undefined ? placements[e.instanceId] : undefined; if (p) onDown(e, p) }}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); gl.domElement.style.cursor = 'grab' }}
      onPointerOut={() => { gl.domElement.style.cursor = '' }} />
  )
}

/** Conecta los botones + y − (fuera del lienzo) con la cámara: la acerca o aleja hacia donde mira. */
function ZoomBridge({ zoomRef, min, max }: { zoomRef: MutableRefObject<((k: number) => void) | null>; min: number; max: number }) {
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update(): void } | null
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    zoomRef.current = (k) => {
      if (flyingNow(usePlan.getState()) && flyBridge.nudge) { flyBridge.nudge(k < 1 ? 1 : -1); return }
      if (!controls) return
      const off = camera.position.clone().sub(controls.target)
      const d = Math.min(max, Math.max(min, off.length() * k))
      camera.position.copy(controls.target).add(off.setLength(d))
      controls.update()
      invalidate()
    }
    return () => { zoomRef.current = null }
  }, [camera, controls, invalidate, zoomRef, min, max])
  return null
}

/** "Ver solo este": la cámara va a los racks aislados; al volver a ver todos, vuelve a la vista general. */
function IsolateCamera({ racks = [], center, span }: { racks?: PlacedRack[]; center: THREE.Vector3; span: number }) {
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update(): void } | null
  const invalidate = useThree((s) => s.invalidate)
  const isolate = usePlan((s) => s.isolate)
  const key = isolate?.join(',') ?? ''
  const first = useRef(true)
  useEffect(() => {
    if (!controls) return
    const ids = new Set(isolate ?? [])
    const only = racks.filter((r) => ids.has(r.placement.id))
    // al abrir el 3D sin nada aislado, la cámara queda donde arranca
    if (!only.length && first.current) { first.current = false; return }
    first.current = false
    let target: THREE.Vector3, dist: number
    if (only.length) {
      const bs = only.map((r) => placementBounds(r.placement))
      const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y))
      const x1 = Math.max(...bs.map((b) => b.x + b.w)), y1 = Math.max(...bs.map((b) => b.y + b.h))
      const h = Math.max(...only.map((r) => m(r.structure.config.height)))
      target = new THREE.Vector3(m((x0 + x1) / 2), h / 3, m((y0 + y1) / 2))
      dist = Math.max(m(x1 - x0), m(y1 - y0), h * 2) * 1.15 + 4
    } else {
      target = center.clone()
      dist = new THREE.Vector3(span * 0.7, span * 0.75, span * 1.05).length()
    }
    const dir = new THREE.Vector3(0.7, 0.75, 1.05).normalize()
    controls.target.copy(target)
    camera.position.copy(target).add(dir.multiplyScalar(dist))
    controls.update()
    invalidate()
  }, [key, controls]) // eslint-disable-line react-hooks/exhaustive-deps -- sólo al aislar o volver
  return null
}

/** Rack visto solo: sus vigas y columnas se tocan para editarlos (se marcan en amarillo). */
function PickableRack({ rack, showLoads, all, isolated = false }: { rack: PlacedRack; showLoads: boolean; /** Todos los racks (para fijarlos al cambiar una pieza). */ all: PlacedRack[]; /** Visto solo: sus vigas y travesaños se arrastran. */ isolated?: boolean }) {
  const weights = usePlan((s) => s.showWeights), notes = usePlan((s) => s.showNotes)
  const id = rack.placement.id
  const piece = usePlan((s) => (s.piece?.rack === id ? s.piece : null))
  const key = piece ? (piece.kind === 'beam' ? `b${piece.module}-${piece.plane}` : `u${piece.frame}`) : ''
  const value = useMemo(() => ({
    picked: piece ? (piece.kind === 'beam' ? { kind: 'beam' as const, module: piece.module, plane: piece.plane } : { kind: 'upright' as const, frame: piece.frame }) : null,
    onPick: (p: PickedPart) => {
      const s = usePlan.getState()
      if (s.tool === 'brace' || s.lock3d) return
      s.select({ kind: 'rack', id })
      s.setPiece({ rack: id, ...p })
      useDock.getState().set('editar', { collapsed: false })
    },
  }), [key, id]) // eslint-disable-line react-hooks/exhaustive-deps -- piece se compara por su clave
  // las columnas van livianos (los agujeros como imagen): se ven igual y un rack largo no traba
  // sus travesaños se ubican arrastrándolos: quedan así en el módulo del proyecto con el que está armado (A, B, C…)
  const type = rack.placement.type
  const supports = useMemo(() => ({
    onMove(plane: number, positions: number[], kind?: string) {
      useDesigner.setState((st) => ({ config: patchModuleAccessories(st.config, kind ?? type ?? defaultModuleId(st.config), (a) => withSupportPositions(a, plane, positions)) }))
    },
  }), [type])
  // sus vigas se suben o se bajan arrastrándolas: queda como la altura propia de las vigas de ese módulo
  const beams = useMemo(() => ({
    onMove(plane: number, elevation: number, module: number) {
      const mod = rack.structure.rows[0]?.modules.find((x) => x.key === module)
      if (!mod) return
      const arr = mod.levels.filter((l) => l.hasBeam).map((l) => l.elevation)
      if (plane < 0 || plane >= arr.length) return
      const { gap, min } = levelMoves(rack.structure.shelving, rack.structure.config.height)
      arr[plane] = elevation
      for (let k = plane + 1; k < arr.length; k++) arr[k] = Math.max(arr[k], arr[k - 1] + gap)
      for (let k = plane - 1; k >= 0; k--) arr[k] = Math.min(arr[k], arr[k + 1] - gap)
      if (arr[0] < min) return
      const st = usePlan.getState()
      const base = freezeRacks(st.plan, all.map((r) => r.placement))
      st.commit(() => mapRacks(base, [id], (q) => ({ ...q, mods: { ...q.mods, [module]: { ...q.mods?.[module], beamElevations: arr } } })))
      st.setPiece({ rack: id, kind: 'beam', module, plane })
    },
  }), [rack.structure, all, id])
  // las riendas de un pórtico se ubican arrastrando sus nudos: quedan como alturas propias de ese pórtico
  const braces = useMemo(() => ({
    onMove(frameKey: number, nodes: number[]) {
      const st = usePlan.getState()
      const base = freezeRacks(st.plan, all.map((r) => r.placement))
      st.commit(() => mapRacks(base, [id], (q) => ({ ...q, frameParts: { ...q.frameParts, [frameKey]: { ...q.frameParts?.[frameKey], braceNodes: nodes } } })))
      st.setPiece({ rack: id, kind: 'upright', frame: frameKey })
    },
  }), [all, id])
  return (
    <LightModel.Provider value><RackPickContext.Provider value={value}>
      <SupportDragContext.Provider value={isolated ? supports : null}><BeamDragContext.Provider value={isolated ? beams : null}><BraceDragContext.Provider value={isolated ? braces : null}>
        <LoadCardsContext.Provider value><ShowWeightsContext.Provider value={weights}><ShowNotesContext.Provider value={notes}><PlacedRackModel rack={rack} showLoads={showLoads} /></ShowNotesContext.Provider></ShowWeightsContext.Provider></LoadCardsContext.Provider>
      </BraceDragContext.Provider></BeamDragContext.Provider></SupportDragContext.Provider>
    </RackPickContext.Provider></LightModel.Provider>
  )
}

/**
 * VUELO (como un dron sobre el depósito): así se maneja siempre la vista 3D. No gira alrededor de un
 * centro: arrastrando con el mouse se apunta a donde se quiere mirar (también para arriba) y
 * "Adelante" (o W, o la flecha) va derecho hacia allá, subiendo o bajando solo; "Atrás" vuelve. La
 * rueda avanza hacia donde está el puntero. Una cruz en el medio marca hacia dónde se va. El doble
 * clic lleva hasta lo que se tocó (un rack, un rincón).
 *
 * El que prefiere no apuntar cambia a FLECHAS: adelante y atrás a la misma altura, girar, y subir y bajar aparte.
 *
 * Viendo un rack solo, la vista vuelve a girar alrededor de él (para tocar sus piezas): ahí el
 * teclado corre la vista sobre el piso, Q y E giran, R y F suben y bajan.
 */
/** Al volver al 3D (desde el plano o desde otro paso) la cámara sigue donde había quedado. */
function CameraMemory({ stamp }: { stamp: number }) {
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update(): void } | null
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    if (!controls) return
    if (restoreCamera('deposito', camera, controls, stamp)) invalidate()
    return () => saveCamera('deposito', camera, controls.target, stamp)
  }, [controls, camera, stamp, invalidate])
  return null
}

function FlyControls({ center, span, half, racks }: { center: THREE.Vector3; span: number; half: { x: number; z: number }; racks?: PlacedRack[] }) {
  const camera = useThree((s) => s.camera)
  // (los racks al día, sin rearmar los controles cada vez que cambian)
  const racksRef = useRef(racks); racksRef.current = racks
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean; target: THREE.Vector3; update(): void } | null
  const invalidate = useThree((s) => s.invalidate)
  const flying = usePlan(flyingNow)
  useEffect(() => {
    if (!controls) return
    const el = gl.domElement
    const held = new Set<FlyKey>()
    let fast = false, raf = 0, last = 0, tween = 0
    // el punto al que se mira no se va del depósito (con un margen): así nadie se pierde en el piso vacío
    const EDGE = 3
    const inside = (v: THREE.Vector3) => v.set(
      Math.min(center.x + half.x + EDGE, Math.max(center.x - half.x - EDGE, v.x)), v.y,
      Math.min(center.z + half.z + EDGE, Math.max(center.z - half.z - EDGE, v.z)))
    const keep = () => {
      const t = controls.target, was = t.clone()
      inside(t)
      camera.position.x += t.x - was.x; camera.position.z += t.z - was.z
      camera.position.y = Math.min(span * 5, Math.max(0.8, camera.position.y))
    }
    // volando no hay punto al que se mira: lo que no sale del depósito es la cámara misma
    // (la vista general arranca más lejos que eso: desde afuera se puede entrar, pero no irse más lejos)
    const kept = camera.position.clone()
    const keepCamera = () => {
      const p = camera.position
      // con flechas se puede ir más atrás que la vista general (si no, "Atrás" choca y la cámara se va de costado)
      const ROOM = usePlan.getState().flyMode === 'flechas' ? Math.max(8, span) : 8
      p.set(Math.min(Math.max(center.x + half.x + ROOM, kept.x), Math.max(Math.min(center.x - half.x - ROOM, kept.x), p.x)),
        Math.min(Math.max(span * 3, kept.y), Math.max(0.4, p.y)),
        Math.min(Math.max(center.z + half.z + ROOM, kept.z), Math.max(Math.min(center.z - half.z - ROOM, kept.z), p.z)))
      kept.copy(p)
    }
    const isFlying = () => flyingNow(usePlan.getState())
    // lo mismo al acercar con la rueda hacia un punto lejano o al correr la vista con el clic derecho
    const onChange = () => { if (!usePlan.getState().walk && !isFlying()) keep() }
    const events = controls as unknown as { addEventListener(type: string, fn: () => void): void; removeEventListener(type: string, fn: () => void): void }
    events.addEventListener('change', onChange)
    /** Hasta dónde llega la vista sobre el piso en esa dirección (Infinity si mira para arriba). */
    const toFloor = (dir: THREE.Vector3) => (dir.y < -0.02 ? camera.position.y / -dir.y : Infinity)
    /** Cuánto se avanza por segundo volando: más rápido lejos, más despacio cerca de lo que se mira. */
    const flySpeed = (dir: THREE.Vector3) => Math.min(span * 0.5, Math.max(2.5, Math.min(toFloor(dir), span * 0.6) * 0.8))
    const tick = (now: number) => {
      raf = 0
      if (!held.size || usePlan.getState().walk) { held.clear(); return }
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const view = new THREE.Vector3()
      camera.getWorldDirection(view)
      if (isFlying() && usePlan.getState().flyMode === 'flechas') {
        // con flechas: adelante y atrás a la misma altura, sin importar si se mira para arriba o para abajo
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize()
        const fwd = new THREE.Vector3(right.z, 0, -right.x)
        const on = (a: FlyKey, b: FlyKey) => (held.has(a) ? 1 : 0) - (held.has(b) ? 1 : 0)
        // más rápido desde lo alto, más despacio cerca del piso
        const step = Math.min(span * 0.35, Math.max(2.5, camera.position.y * 0.8)) * (fast ? 2.5 : 1) * dt
        camera.position.addScaledVector(fwd, on('forward', 'back') * step).addScaledVector(right, on('right', 'left') * step)
        camera.position.y += on('up', 'down') * step * 0.6
        const turn = on('turnLeft', 'turnRight')
        if (turn) look(turn * 1.2 * dt * (fast ? 1.8 : 1), 0)
        keepCamera()
        invalidate()
        raf = requestAnimationFrame(tick)
        return
      }
      if (isFlying()) {
        // como un dron: derecho hacia donde se mira (si se mira para arriba, sube)
        const step = flySpeed(view) * (fast ? 2.5 : 1) * dt
        const go = (held.has('forward') ? 1 : 0) - (held.has('back') ? 1 : 0)
        if (go) camera.position.addScaledVector(view, go * step)
        const fwd = view.clone().setY(0)
        if (fwd.lengthSq() > 1e-4) {
          fwd.normalize()
          const side = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0)
          if (side) camera.position.addScaledVector(new THREE.Vector3(-fwd.z, 0, fwd.x), side * step)
        }
        const rise = (held.has('up') ? 1 : 0) - (held.has('down') ? 1 : 0)
        if (rise) camera.position.y += rise * step * 0.7
        const turn = (held.has('turnLeft') ? 1 : 0) - (held.has('turnRight') ? 1 : 0)
        if (turn) look(turn * 1.2 * dt * (fast ? 1.8 : 1), 0)
        keepCamera()
        invalidate()
        raf = requestAnimationFrame(tick)
        return
      }
      const dist = camera.position.distanceTo(controls.target)
      const speed = Math.min(span, Math.max(3, dist * 0.9)) * (fast ? 2.5 : 1) * dt
      // hacia adelante: a donde mira la cámara, sobre el piso
      const fwd = view.clone(); fwd.y = 0
      if (fwd.lengthSq() < 1e-4) { fwd.set(0, 1, 0).applyQuaternion(camera.quaternion); fwd.y = 0 }
      fwd.normalize()
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x)
      const move = new THREE.Vector3()
      if (held.has('forward')) move.add(fwd)
      if (held.has('back')) move.sub(fwd)
      if (held.has('right')) move.add(right)
      if (held.has('left')) move.sub(right)
      if (move.lengthSq()) { move.normalize().multiplyScalar(speed); camera.position.add(move); controls.target.add(move) }
      const rise = (held.has('up') ? 1 : 0) - (held.has('down') ? 1 : 0)
      if (rise) camera.position.y += rise * speed * 0.7
      const turn = (held.has('turnLeft') ? 1 : 0) - (held.has('turnRight') ? 1 : 0)
      if (turn) {
        // gira en el lugar: lo que se mueve es el punto al que mira
        const off = controls.target.clone().sub(camera.position).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn * 1.2 * dt * (fast ? 1.8 : 1))
        controls.target.copy(camera.position).add(off)
      }
      keep()
      controls.update(); invalidate()
      raf = requestAnimationFrame(tick)
    }
    /** Volando: gira la mirada (izquierda/derecha y arriba/abajo), sin moverse de lugar. */
    function look(dYaw: number, dPitch: number) {
      const d = new THREE.Vector3()
      camera.getWorldDirection(d)
      const yaw = Math.atan2(-d.x, -d.z) + dYaw
      const pitch = Math.max(-1.5, Math.min(1.4, Math.asin(Math.max(-1, Math.min(1, d.y))) + dPitch))
      camera.rotation.set(pitch, yaw, 0, 'YXZ')
      invalidate()
    }
    const hold = (key: FlyKey, on: boolean) => {
      if (on) held.add(key); else held.delete(key)
      if (on && !raf) { cancelAnimationFrame(tween); last = performance.now(); raf = requestAnimationFrame(tick) }
    }
    /** Lleva la cámara, de a poco, a mirar `to` desde `from`. */
    const glide = (toTarget: THREE.Vector3, toPos: THREE.Vector3) => {
      cancelAnimationFrame(tween)
      const t0 = performance.now(), fromTarget = controls.target.clone(), fromPos = camera.position.clone()
      // volando, se arranca desde lo que se está mirando (no desde un centro viejo)
      if (isFlying()) { const d = new THREE.Vector3(); camera.getWorldDirection(d); fromTarget.copy(camera.position).addScaledVector(d, 10) }
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / 380), e = 1 - (1 - k) ** 3
        controls.target.lerpVectors(fromTarget, toTarget, e)
        camera.position.lerpVectors(fromPos, toPos, e)
        camera.lookAt(controls.target)
        if (!isFlying()) controls.update()
        invalidate()
        if (k < 1) tween = requestAnimationFrame(step)
      }
      tween = requestAnimationFrame(step)
    }
    const home = () => glide(center.clone(), new THREE.Vector3(...homeSpot(center, span, narrowFactor(el.clientWidth / Math.max(1, el.clientHeight)))))
    const ray = new THREE.Raycaster()
    const ndcOf = (e: MouseEvent) => { const r = el.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1) }
    // doble clic: ir hasta lo que se tocó y dejarlo de centro
    const dbl = (e: MouseEvent) => {
      // con Ctrl o Shift se están eligiendo varias cosas: dos clics seguidos no son para ir hasta ahí
      if (usePlan.getState().walk || usePlan.getState().tool === 'paint' || e.ctrlKey || e.shiftKey || e.metaKey) return
      ray.setFromCamera(ndcOf(e), camera)
      const hit = ray.intersectObjects(scene.children, true).find((h) => h.object.visible && h.point.y > -0.5)
      const floor = new THREE.Vector3()
      const at = hit?.point ?? ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), floor)
      if (!at) return
      const to = inside(new THREE.Vector3(at.x, Math.min(3, Math.max(0, at.y)), at.z))
      const off = isFlying() ? camera.position.clone().sub(to) : camera.position.clone().sub(controls.target)
      off.setLength(Math.max(Math.min(off.length(), 8), off.length() * 0.5))
      glide(to, to.clone().add(off))
    }
    // volando: un empujón (botones + y −)
    const nudge = (sign: number) => {
      const d = new THREE.Vector3(); camera.getWorldDirection(d)
      camera.position.addScaledVector(d, sign * flySpeed(d) * 0.6)
      keepCamera(); invalidate()
    }
    // volando: arrastrar mira; la rueda avanza o retrocede hacia donde está el puntero
    let dragging: { x: number; y: number } | null = null
    const pdown = (e: PointerEvent) => { if (isFlying() && e.button === 0 && !flyBridge.moving && e.pointerType !== 'touch') dragging = { x: e.clientX, y: e.clientY } }
    const pmove = (e: PointerEvent) => {
      // arrastrando una pieza (un travesaño): ese movimiento no es para mirar
      if (pieceDrag.active) { dragging = null; return }
      if (!dragging || !isFlying() || flyBridge.moving) return
      const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y
      dragging = { x: e.clientX, y: e.clientY }
      cancelAnimationFrame(tween)
      look(dx * 0.005, dy * 0.005)
    }
    const pup = () => { dragging = null }
    const wheel = (e: WheelEvent) => {
      if (!isFlying()) return
      e.preventDefault()
      cancelAnimationFrame(tween)
      ray.setFromCamera(ndcOf(e), camera)
      const d = ray.ray.direction
      camera.position.addScaledVector(d, (e.deltaY < 0 ? 1 : -1) * Math.min(span * 0.15, Math.max(0.8, Math.min(toFloor(d), span) * 0.18)))
      keepCamera(); invalidate()
    }
    const goToPoint = (at: THREE.Vector3) => {
      const to = inside(new THREE.Vector3(at.x, Math.min(3, Math.max(0, at.y)), at.z))
      const off = camera.position.clone().sub(to)
      off.setLength(Math.max(Math.min(off.length(), 8), off.length() * 0.5))
      glide(to, to.clone().add(off))
    }
    // "Apuntar al rack" (celular): va hasta el rack elegido, o hasta todos los racks si no hay ninguno
    // elegido (o al medio del depósito si no hay racks), y queda mirándolo desde arriba, no muy lejos
    const aim = () => {
      const all = racksRef.current ?? []
      const sel = new Set(selectedRackIds(usePlan.getState().selection))
      const chosen = all.filter((r) => sel.has(r.placement.id))
      const use = chosen.length ? chosen : all
      let to = center.clone(), reach = span * 0.6
      if (use.length) {
        const rs = use.map((r) => placementBounds(r.placement))
        const minX = Math.min(...rs.map((r) => r.x)), maxX = Math.max(...rs.map((r) => r.x + r.w))
        const minY = Math.min(...rs.map((r) => r.y)), maxY = Math.max(...rs.map((r) => r.y + r.h))
        const h = Math.max(...use.map((r) => r.structure.config.height)) / 1000
        to = new THREE.Vector3((minX + maxX) / 2000, Math.min(3, h / 2), (minY + maxY) / 2000)
        reach = chosen.length ? Math.max(6, h * 1.6) : Math.max(12, Math.max(maxX - minX, maxY - minY) / 1000 * 1.1)
      }
      const off = camera.position.clone().sub(to)
      if (off.lengthSq() < 1e-4) off.set(1, 0.6, 1)
      // con un rack elegido se queda donde está (si no está lejos); con todos, a la distancia justa para verlos enteros
      off.setLength(chosen.length ? Math.max(5, Math.min(off.length(), reach)) : reach)
      // un poco desde arriba, que se vea entero
      off.y = Math.max(off.y, reach * 0.35)
      glide(to, to.clone().add(off))
    }
    // con el dedo (celular o tablet), volando, en primera persona: un dedo apunta la mirada, abrir dos
    // dedos avanza hacia donde se mira (cerrarlos retrocede), arrastrarlos corre la vista, doble toque va hasta ahí
    const detachTouch = attachTouchNav({
      el, camera: camera as THREE.PerspectiveCamera, scene, span, center: () => center,
      active: () => isFlying() && !flyBridge.moving && !pieceDrag.active,
      keep: keepCamera, onStart: () => cancelAnimationFrame(tween), onChange: invalidate, goTo: goToPoint, minPitch: 0.04, minDist: 1.5,
      fly: {
        look: (dYaw, dPitch) => look(dYaw, dPitch),
        // abrir los dedos unos 200 px es un segundo de vuelo (más rápido lejos, más despacio cerca del piso)
        travel: (px) => { const d = new THREE.Vector3(); camera.getWorldDirection(d); camera.position.addScaledVector(d, flySpeed(d) * px / 200) },
        strafe: (dx, dy) => {
          const d = new THREE.Vector3(); camera.getWorldDirection(d)
          const perPx = flySpeed(d) / 300
          const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
          camera.position.addScaledVector(right, -dx * perPx).addScaledVector(up, dy * perPx)
        },
      },
    })
    // (viendo un rack solo no se vuela: ahí las teclas son las de siempre)
    const keyOf = (e: KeyboardEvent) => FLY_KEYS[isFlying() ? usePlan.getState().flyMode : 'mira'][e.key.toLowerCase()]
    const typing = (e: KeyboardEvent) => !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')
    const down = (e: KeyboardEvent) => {
      const k = keyOf(e)
      if (!k || e.ctrlKey || e.metaKey || e.altKey || typing(e) || usePlan.getState().walk) return
      e.preventDefault()
      fast = e.shiftKey
      hold(k, true)
    }
    const up = (e: KeyboardEvent) => { const k = keyOf(e); if (k) hold(k, false); fast = e.shiftKey }
    const blur = () => { held.clear(); dragging = null }
    // al cambiar de manera de volar se sueltan las teclas apretadas (la misma tecla pasa a ser otra cosa)
    const offMode = usePlan.subscribe((s, was) => { if (s.flyMode !== was.flyMode) held.clear() })
    flyBridge.hold = hold; flyBridge.home = home; flyBridge.nudge = nudge; flyBridge.aim = aim
    el.addEventListener('dblclick', dbl)
    el.addEventListener('pointerdown', pdown)
    window.addEventListener('pointermove', pmove)
    window.addEventListener('pointerup', pup)
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      offMode()
      flyBridge.hold = null; flyBridge.home = null; flyBridge.nudge = null; flyBridge.aim = null
      events.removeEventListener('change', onChange)
      cancelAnimationFrame(raf); cancelAnimationFrame(tween)
      el.removeEventListener('dblclick', dbl)
      el.removeEventListener('pointerdown', pdown)
      window.removeEventListener('pointermove', pmove)
      window.removeEventListener('pointerup', pup)
      el.removeEventListener('wheel', wheel)
      detachTouch()
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [controls, camera, gl, scene, invalidate, center, span, half])

  // al prender el vuelo, el giro alrededor de un centro se apaga; al apagarlo, se vuelve a girar
  // alrededor de lo que se estaba mirando
  const firstLook = useRef(true)
  useEffect(() => {
    if (!flying || !controls) return
    controls.enabled = false
    // al abrir el 3D la cámara mira al medio del depósito (si no, mira al origen, que es una esquina)
    if (firstLook.current) { firstLook.current = false; camera.lookAt(center) }
    const d = new THREE.Vector3()
    camera.getWorldDirection(d)
    camera.rotation.set(Math.asin(Math.max(-1, Math.min(1, d.y))), Math.atan2(-d.x, -d.z), 0, 'YXZ')
    invalidate()
    return () => {
      if (usePlan.getState().walk) return // la vista a pie se encarga de la cámara
      camera.getWorldDirection(d)
      const p = camera.position
      // el nuevo centro: donde la vista toca el piso; si se miraba para arriba, un punto adelante en el piso
      const reach = d.y < -0.15 ? Math.min(p.y / -d.y, span) : 0
      const flat = d.clone().setY(0)
      if (flat.lengthSq() < 1e-4) flat.set(0, 0, -1)
      flat.normalize()
      const target = reach ? p.clone().addScaledVector(d, reach) : new THREE.Vector3(p.x + flat.x * 10, 0, p.z + flat.z * 10)
      target.y = Math.max(0, target.y)
      // la cámara nunca queda debajo de su centro (el giro normal no mira desde abajo)
      if (p.y < target.y + 0.5) p.y = target.y + 0.5
      controls.target.copy(target)
      controls.enabled = true
      controls.update()
      invalidate()
    }
  }, [flying, controls, camera, invalidate, span, center])
  return null
}

/**
 * VISTA A PIE (como soltar el muñequito en un mapa): la cámara va a la altura de los ojos de una
 * persona parada en el depósito. Arrastrar gira la vista, las flechas o WASD caminan, la rueda
 * avanza o retrocede y un clic en el piso lleva hasta ahí. Al salir, vuelve la vista de antes.
 */
function WalkControls({ center, span }: { center: THREE.Vector3; span: number }) {
  const walk = usePlan((s) => s.walk)
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const gl = useThree((s) => s.gl)
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean; target: THREE.Vector3; update(): void } | null
  const invalidate = useThree((s) => s.invalidate)
  const active = !!walk

  // al entrar se guarda la vista de arriba; al salir se la devuelve
  useEffect(() => {
    if (!active || !controls) return
    const saved = { pos: camera.position.clone(), target: controls.target.clone() }
    controls.enabled = false
    camera.fov = 62; camera.near = 0.05; camera.updateProjectionMatrix()
    return () => {
      // si el 3D se abrió ya caminando no hay vista de arriba guardada: se vuelve a la general
      const fromAbove = saved.pos.y > EYE_HEIGHT + 1
      camera.position.copy(fromAbove ? saved.pos : new THREE.Vector3(center.x + span * 0.7, span * 0.75, center.z + span * 1.05))
      camera.fov = 40; camera.near = 0.1; camera.updateProjectionMatrix()
      controls.target.copy(fromAbove ? saved.target : center); controls.enabled = true; controls.update()
      invalidate()
    }
  }, [active, controls, camera, invalidate, center, span])

  // la cámara sigue a la persona
  useEffect(() => {
    if (!walk) return
    camera.position.set(m(walk.x), EYE_HEIGHT, m(walk.y))
    camera.rotation.set(walk.pitch, walk.yaw, 0, 'YXZ')
    invalidate()
  }, [walk, camera, invalidate])

  // mirar arrastrando, caminar con el teclado y la rueda
  useEffect(() => {
    if (!active) return
    const el = gl.domElement
    let last: { x: number; y: number; id: number } | null = null
    // con dos dedos en la pantalla se camina (pellizcando), no se mira
    let fingers = 0
    // (sólo sigue al dedo que tocó el lienzo: el del joystick es otro)
    const down = (e: PointerEvent) => { if (e.button === 0) last = { x: e.clientX, y: e.clientY, id: e.pointerId } }
    const move = (e: PointerEvent) => {
      if (!last || fingers > 1 || (last.id >= 0 && e.pointerId !== last.id)) return
      const s = usePlan.getState()
      if (!s.walk) return
      const dx = e.clientX - last.x, dy = e.clientY - last.y
      last = { x: e.clientX, y: e.clientY, id: e.pointerId }
      s.setWalk({ ...s.walk, yaw: s.walk.yaw + dx * 0.005, pitch: Math.max(-1.2, Math.min(1.2, s.walk.pitch + dy * 0.005)) })
    }
    const up = () => { last = null }
    const wheel = (e: WheelEvent) => { e.preventDefault(); usePlan.getState().walkBy(e.deltaY < 0 ? 1000 : -1000, 0) }
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return
      const s = usePlan.getState(), k = e.key.toLowerCase()
      const step = e.shiftKey ? 1500 : 500, turn = Math.PI / 12
      if (k === 'arrowup' || k === 'w') s.walkBy(step, 0)
      else if (k === 'arrowdown' || k === 's') s.walkBy(-step, 0)
      else if (k === 'arrowleft' || k === 'a') s.walkBy(0, turn)
      else if (k === 'arrowright' || k === 'd') s.walkBy(0, -turn)
      else if (k === 'escape') s.setWalk(null)
      else return
      e.preventDefault(); e.stopPropagation()
    }
    // pellizcar: abrir los dedos avanza, cerrarlos retrocede
    let pinch = 0
    const tdist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const tstart = (e: TouchEvent) => { fingers = e.touches.length; if (fingers === 2) { pinch = tdist(e.touches); last = null } }
    const tmove = (e: TouchEvent) => {
      fingers = e.touches.length
      if (fingers !== 2) return
      e.preventDefault()
      const d = tdist(e.touches)
      if (pinch > 0) usePlan.getState().walkBy((d - pinch) * 18, 0)
      pinch = d
    }
    const tend = (e: TouchEvent) => { fingers = e.touches.length; if (fingers < 2) pinch = 0; if (fingers === 1) last = { x: e.touches[0].clientX, y: e.touches[0].clientY, id: -1 } }
    el.addEventListener('touchstart', tstart, { passive: true })
    el.addEventListener('touchmove', tmove, { passive: false })
    el.addEventListener('touchend', tend)
    el.addEventListener('touchcancel', tend)
    el.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', key, true)
    return () => {
      el.removeEventListener('touchstart', tstart)
      el.removeEventListener('touchmove', tmove)
      el.removeEventListener('touchend', tend)
      el.removeEventListener('touchcancel', tend)
      el.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', key, true)
    }
  }, [active, gl])
  return null
}

const objectMats = new Map<string, THREE.Material>()
/** Material de un objeto propio, por color (uno por color, compartido). */
export function objectMaterial(color: string): THREE.Material {
  let mat = objectMats.get(color)
  if (!mat) { mat = new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.1 }); objectMats.set(color, mat) }
  return mat
}
