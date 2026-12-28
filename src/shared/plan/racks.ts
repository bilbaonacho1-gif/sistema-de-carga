/**
 * UBICACIÓN LIBRE DE RACKS: mover, girar, duplicar, cambiar módulos y avisar cuando un rack
 * se pisa con otro, con una columna, un tabique, una zona libre o un pasillo, o queda fuera del depósito.
 * La primera edición copia la distribución automática al plano (`plan.racks`).
 */
import { newId } from './edit'
import { edges, outlinePolygon, pointInPolygon } from './geometry'
import { autoLayout, depotBox, placementAngle, placementBounds, placementCenter, placementPolygon, placementRect, rotateAround, type LaneSize, type LayoutOptions, type LayoutResult, type RackModuleSize } from './layout'
import type { ModulePieces, Plan, PlanPoint, PlanSelection, RackPlacement } from './types'
import { UPRIGHT_PROFILES } from '../rack/technicalSpecs'

type Rect = { x: number; y: number; w: number; h: number }

/** Medidas del módulo de este rack: las del depósito, o las propias si se cambiaron sus piezas. */
export function rackDims(p: RackPlacement, size: RackModuleSize): { width: number; depth: number; upright: number; gap: number; aisle?: number; mid?: number; lane?: LaneSize } {
  const up = p.uprightId && p.uprightId !== 'auto' ? size.uprightWidths?.[p.uprightId] ?? UPRIGHT_PROFILES.find((u) => u.id === p.uprightId)?.faceWidth : undefined
  // las medidas de su módulo (A, B, C…); encima, las que se le cambiaron a este rack
  const t = size.types?.[p.type ?? ''] ?? (size.defaultType ? size.types?.[size.defaultType] : undefined)
  const mid = t ? t.mid : size.mid
  // (el fondo de un penetrable sale de sus pallets: no se cambia rack por rack)
  const lane = t ? t.lane : size.lane
  return { width: p.beamLength ?? t?.width ?? size.width, depth: (lane ? undefined : p.frameDepth) ?? t?.depth ?? size.depth, upright: up ?? t?.upright ?? size.upright, gap: t?.backToBackGap ?? size.backToBackGap, ...((t ? t.aisle : size.aisle) ? { aisle: t ? t.aisle : size.aisle } : {}), ...(mid ? { mid } : {}), ...(lane ? { lane } : {}) }
}

/**
 * Las filas de un rack visto de arriba: a cuánto del borde empieza cada una (dos en un par) y de qué lado
 * está su frente. `at(z)` lleva una medida desde el frente de la fila a una medida desde el borde del rack.
 */
export function rowBands(p: RackPlacement, size: RackModuleSize): { off: number; at(z: number): number }[] {
  const { depth: D, gap } = rackDims(p, size)
  // igual que en el 3D: a lo largo de X el frente de la fila queda abajo; a lo largo de Y, a la izquierda. En
  // un par, cada fila mira para su lado
  return (p.pair ? [0, D + gap] : [0]).map((off, i) => {
    const frontFirst = p.pair ? i === 0 : p.orientation === 'y'
    return { off, at: (z: number) => off + (frontFirst ? z : D - z) }
  })
}

/** El módulo del proyecto con el que está armado un rack (el suyo, o el primero si no dice). */
export const typeOf = (p: RackPlacement, size: RackModuleSize): string | undefined => (p.type && size.types?.[p.type] ? p.type : size.defaultType)

/** Largo de viga de cada módulo del rack (cada uno puede tener el suyo). */
export function moduleWidths(p: RackPlacement, size: RackModuleSize): number[] {
  const w = rackDims(p, size).width
  // un módulo armado con otro módulo del proyecto (B, C…) lleva el largo de viga de ese
  return Array.from({ length: Math.max(1, Math.round(p.modules)) }, (_, k) => p.mods?.[k]?.width ?? size.types?.[moduleTypeAt(p, k, size) ?? '']?.width ?? w)
}

/** Con qué módulo del proyecto está armado el módulo `k` de un rack: el suyo, o el de la fila. */
export function moduleTypeAt(p: RackPlacement, k: number, size: RackModuleSize): string | undefined {
  const own = p.mods?.[k]?.type
  return own && size.types?.[own] ? own : typeOf(p, size)
}

/** Pone el módulo `k` de un rack con otro módulo del proyecto (o, con el de la fila, lo deja como el resto). */
export function setModuleType(p: RackPlacement, k: number, type: string, size: RackModuleSize): RackPlacement {
  const mods = { ...p.mods }
  // al cambiar de módulo, las vigas propias que tenía (largo, perfil, alturas) ya no valen
  const next: ModulePieces = type === typeOf(p, size) ? {} : { type }
  if (Object.keys(next).length) mods[k] = next; else delete mods[k]
  return fitPlacement({ ...p, mods: Object.keys(mods).length ? mods : undefined }, size)
}

/** Centro de cada columna a lo largo del rack (uno más que módulos). */
export function frameCenters(p: RackPlacement, size: RackModuleSize): number[] {
  const up = rackDims(p, size).upright
  const out = [up / 2]
  for (const w of moduleWidths(p, size)) out.push(out[out.length - 1] + w + up)
  return out
}

/** Largo y profundidad de un rack según el módulo elegido (por si cambiaron las medidas del rack). */
export function fitPlacement(p: RackPlacement, size: RackModuleSize): RackPlacement {
  const modules = Math.max(1, Math.round(p.modules))
  const d = rackDims(p, size)
  const widths = moduleWidths(p, size)
  // un penetrable con dos entradas necesita pasillo de los dos lados: no va espalda con espalda
  const pair = p.pair && !d.lane?.through
  return {
    ...p, modules, pair,
    length: widths.reduce((n, w) => n + w, 0) + (modules + 1) * d.upright,
    depth: pair ? 2 * d.depth + d.gap : d.depth,
  }
}

/** Resultado de distribución a partir de racks ubicados a mano. */
export function manualLayout(racks: RackPlacement[], size: RackModuleSize): LayoutResult {
  const placements = racks.map((r) => fitPlacement(r, size))
  return {
    placements,
    rows: placements.reduce((n, p) => n + (p.pair ? 2 : 1), 0),
    modules: placements.reduce((n, p) => n + p.modules * (p.pair ? 2 : 1), 0),
  }
}

/** El plano con los racks a mano: si todavía no hay, se copian los de la distribución automática. */
export function freezeRacks(plan: Plan, placements: RackPlacement[]): Plan {
  return plan.racks ? plan : { ...plan, racks: placements.map((p) => ({ ...p })) }
}

const mapRack = (plan: Plan, id: string, fn: (r: RackPlacement) => RackPlacement): Plan =>
  ({ ...plan, racks: (plan.racks ?? []).map((r) => (r.id === id ? fn(r) : r)) })

export function moveRack(plan: Plan, id: string, x: number, y: number): Plan {
  return mapRack(plan, id, (r) => ({ ...r, x: Math.round(x), y: Math.round(y) }))
}

/** Gira 90° sobre su centro. */
export function rotateRack(plan: Plan, id: string): Plan {
  return mapRack(plan, id, (r) => {
    const b = placementRect(r)
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2
    return { ...r, orientation: r.orientation === 'x' ? 'y' : 'x', x: Math.round(cx - b.h / 2), y: Math.round(cy - b.w / 2) }
  })
}

/** Un ángulo llevado a (−180, 180] (a 180° el rack ocupa lo mismo pero con la espalda del otro lado). */
export const normalizeAngle = (deg: number) => { let a = ((deg % 360) + 360) % 360; if (a > 180) a -= 360; return Math.round(a * 10) / 10 }

/** Gira un rack en ángulo (grados, sobre su centro), además de su orientación. Con 0 queda derecho. */
export function setRackAngle(plan: Plan, id: string, deg: number): Plan {
  const a = normalizeAngle(deg)
  return mapRack(plan, id, (r) => { if (a) return { ...r, angle: a }; const { angle: _drop, ...rest } = r; return rest })
}

/**
 * La pared más cercana a un punto (una del contorno o un tabique): su ángulo en grados, el punto de
 * la pared más cercano, a cuánto queda y su espesor. Null si el plano no tiene paredes.
 */
export function nearestWall(plan: Plan, at: PlanPoint): { angle: number; foot: PlanPoint; dist: number; thickness: number } | null {
  const segs = [
    ...(plan.outline.points.length >= 3 ? edges(plan.outline).map((e) => ({ a: e.a, b: e.b, thickness: plan.wallThickness })) : []),
    ...plan.walls.map((w) => ({ a: w.a, b: w.b, thickness: w.thickness })),
  ]
  let best: { angle: number; foot: PlanPoint; dist: number; thickness: number } | null = null
  for (const sg of segs) {
    const dx = sg.b.x - sg.a.x, dy = sg.b.y - sg.a.y, l2 = dx * dx + dy * dy
    if (!l2) continue
    const t = Math.max(0, Math.min(1, ((at.x - sg.a.x) * dx + (at.y - sg.a.y) * dy) / l2))
    const foot = { x: sg.a.x + dx * t, y: sg.a.y + dy * t }
    const dist = Math.hypot(at.x - foot.x, at.y - foot.y)
    if (!best || dist < best.dist) best = { angle: (Math.atan2(dy, dx) * 180) / Math.PI, foot, dist, thickness: sg.thickness }
  }
  return best
}

/**
 * El mismo rack, sin moverse de su centro ni cambiar de orientación, girado para quedar paralelo a una
 * pared y con la espalda hacia ella (`u` apunta del centro del rack a la pared). La espalda de una fila
 * a lo largo de +x da hacia −y; girada 90° (orientación 'y'), hacia +x.
 */
function faceWall(q: RackPlacement, u: PlanPoint): RackPlacement {
  const a = (Math.atan2(u.x, -u.y) * 180) / Math.PI // giro de una fila 'x' para que su espalda apunte a `u`
  const angle = normalizeAngle(a - (q.orientation === 'x' ? 0 : 90))
  const { angle: _drop, ...rest } = q
  return angle ? { ...rest, angle } : rest
}

/**
 * Gira un rack para que quede paralelo a la pared más cercana, con la espalda hacia ella (sin moverlo).
 * Con `size`, mide el rack ajustado al módulo (el largo guardado puede estar viejo).
 */
export function alignRackToWall(plan: Plan, id: string, size?: RackModuleSize): Plan {
  const r0 = (plan.racks ?? []).find((x) => x.id === id)
  if (!r0) return plan
  const r = size ? fitPlacement(r0, size) : r0
  const c = placementCenter(r)
  const w = nearestWall(plan, c)
  if (!w || w.dist < 1) return plan
  return mapRack(plan, id, (q) => faceWall(q, { x: (w.foot.x - c.x) / w.dist, y: (w.foot.y - c.y) / w.dist }))
}

/**
 * Pega un rack a la pared más cercana: paralelo a ella, con la espalda a `gap` mm de la cara de la
 * pared (el eje de la pared menos medio espesor). Se mueve por su centro, derecho hacia la pared.
 */
export function snapRackToWall(plan: Plan, id: string, gap: number, size?: RackModuleSize): Plan {
  const r0 = (plan.racks ?? []).find((x) => x.id === id)
  if (!r0) return plan
  const r = size ? fitPlacement(r0, size) : r0
  const c = placementCenter(r)
  const w = nearestWall(plan, c)
  if (!w || w.dist < 1) return plan
  const u = { x: (w.foot.x - c.x) / w.dist, y: (w.foot.y - c.y) / w.dist }
  const want = r.depth / 2 + gap + w.thickness / 2
  const nc = { x: w.foot.x - u.x * want, y: w.foot.y - u.y * want }
  return mapRack(plan, id, (q) => {
    const f = faceWall(q, u), b = placementRect(size ? fitPlacement(f, size) : f)
    return { ...f, x: Math.round(nc.x - b.w / 2), y: Math.round(nc.y - b.h / 2) }
  })
}

/** Copia al lado (del lado de la profundidad, dejando un pasillo). Devuelve el plano y el id nuevo. */
export function duplicateRack(plan: Plan, id: string, aisle: number): { plan: Plan; id: string } {
  const r = (plan.racks ?? []).find((x) => x.id === id)
  if (!r) return { plan, id }
  const nid = newId('r')
  const off = r.depth + aisle
  const d = rotateAround(r.orientation === 'x' ? { x: 0, y: off } : { x: off, y: 0 }, { x: 0, y: 0 }, placementAngle(r))
  const copy = { ...r, id: nid, x: Math.round(r.x + d.x), y: Math.round(r.y + d.y) }
  return { plan: { ...plan, racks: [...(plan.racks ?? []), copy] }, id: nid }
}

export function setRackModules(plan: Plan, id: string, modules: number): Plan {
  return mapRack(plan, id, (r) => ({ ...r, modules: Math.max(1, Math.min(120, Math.round(modules))) }))
}

export function setRackPair(plan: Plan, id: string, pair: boolean): Plan {
  return mapRack(plan, id, (r) => ({ ...r, pair }))
}

/**
 * Rack nuevo: en el primer lugar libre más cerca del centro de una zona de racks, sin pisar zonas
 * libres, pasillos ni otros racks. Si no hay zona de racks, o no queda lugar en ninguna, no se pone
 * (devuelve id vacío y el plano como estaba).
 */
export function addRack(plan: Plan, size: RackModuleSize, modules = 5): { plan: Plan; id: string } {
  const id = newId('r')
  const base = fitPlacement({ id, x: 0, y: 0, orientation: 'x', modules, length: 0, depth: 0, pair: false }, size)
  // de 5 módulos para abajo, hasta que entre
  for (let m = modules; m >= 1; m--) {
    const spot = findSpot(plan, fitPlacement({ ...base, modules: m }, size), size)
    if (spot) return { plan: { ...plan, racks: [...(plan.racks ?? []), spot] }, id }
  }
  return { plan, id: '' }
}

/** Primer lugar donde el rack entra (sin pisar nada ni a otro rack), buscando desde el centro: de las zonas de racks, o de todo el depósito si no hay. */
function findSpot(plan: Plan, r: RackPlacement, size: RackModuleSize): RackPlacement | null {
  const pts = plan.outline.points
  if (pts.length < 3) return null
  const areas = plan.rackAreas?.length ? plan.rackAreas : [depotBox(plan)]
  const regions = areas.map((a) => ({ x0: a.x, y0: a.y, x1: a.x + a.w, y1: a.y + a.d }))
  const others = (plan.racks ?? []).map((o) => footprint(fitPlacement(o, size)))
  for (const g of regions) {
    const b = placementRect(r)
    const step = Math.max(500, Math.round(Math.max(g.x1 - g.x0, g.y1 - g.y0) / 60))
    const cands: { x: number; y: number; d: number }[] = []
    const cx = (g.x0 + g.x1 - b.w) / 2, cy = (g.y0 + g.y1 - b.h) / 2
    for (let x = g.x0; x + b.w <= g.x1; x += step)
      for (let y = g.y0; y + b.h <= g.y1; y += step) cands.push({ x, y, d: Math.hypot(x - cx, y - cy) })
    cands.sort((a, c) => a.d - c.d)
    for (const c of cands.slice(0, 4000)) {
      const cand = { ...r, x: Math.round(c.x), y: Math.round(c.y) }
      const cb = footprint(cand)
      if (!blockedReason(plan, cand) && !others.some((o) => footOverlap(cb, o))) return cand
    }
  }
  return null
}

/**
 * Llena una sola zona con lo que tiene elegido y deja como están los racks de afuera: los que estaban
 * adentro (su centro) se cambian por los nuevos, y ninguno nuevo pisa a uno que queda.
 */
export function fillZone(plan: Plan, size: RackModuleSize, options: LayoutOptions, areaId: string): { plan: Plan; added: number; fresh: RackPlacement[] } {
  const a = plan.rackAreas?.find((z) => z.id === areaId)
  if (!a) return { plan, added: 0, fresh: [] }
  const inside = new Set(racksInZone(plan, size, areaId))
  const kept = (plan.racks ?? []).filter((r) => !inside.has(r.id))
  const feet = kept.map((r) => footprint(fitPlacement(r, size)))
  const fresh = autoLayout({ ...plan, rackAreas: [a] }, size, options).placements
    .filter((p) => !feet.some((f) => footOverlap(f, footprint(p)))).map((p) => ({ ...p, id: newId('r') }))
  return { plan: { ...plan, racks: [...kept, ...fresh] }, added: fresh.length, fresh }
}

/** Los racks (a mano) que tienen su centro adentro de una zona. */
export function racksInZone(plan: Plan, size: RackModuleSize, areaId: string): string[] {
  const a = plan.rackAreas?.find((z) => z.id === areaId)
  if (!a) return []
  return (plan.racks ?? []).filter((r) => { const c = placementCenter(fitPlacement(r, size)); return c.x > a.x && c.x < a.x + a.w && c.y > a.y && c.y < a.y + a.d }).map((r) => r.id)
}

/* ------------------------------ Dónde puede ir un rack ------------------------------ */

/**
 * Por qué un rack NO puede ir donde está (o null si puede): tiene que quedar adentro del depósito y
 * fuera de las zonas libres y de los pasillos. Las zonas de racks no obligan: guían el llenado
 * automático y dónde cae un rack nuevo, pero un rack a mano va donde se quiera.
 */
export function blockedReason(plan: Plan, r: RackPlacement, poly = plan.outline.points.length >= 3 ? outlinePolygon(plan.outline, 200) : null): string | null {
  const b = placementRect(r), f = footprint(r)
  if (poly && !(placementAngle(r) ? footInside(f, poly) : rectInside(b, poly))) return 'Queda fuera del depósito'
  if (plan.zones.some((z) => footOverlap(f, rectFoot({ x: z.x, y: z.y, w: z.w, h: z.d })))) return 'Pisa una zona libre'
  if ((plan.aisles ?? []).some((a) => footOverlap(f, rectFoot({ x: a.x, y: a.y, w: a.w, h: a.d })))) return 'Pisa un pasillo'
  return null
}

/**
 * Cambio de un rack que sólo se acepta si el rack sigue pudiendo ir donde queda (si ya estaba mal
 * ubicado, se acepta igual, para poder sacarlo de ahí). Devuelve el plano sin cambios si no.
 */
export function guarded(before: Plan, after: Plan, id: string, size: RackModuleSize): Plan {
  const a = after.racks?.find((r) => r.id === id)
  if (!a || !blockedReason(after, fitPlacement(a, size))) return after
  const b = before.racks?.find((r) => r.id === id)
  return b && !blockedReason(before, fitPlacement(b, size)) ? before : after
}

/**
 * Mover un rack sin dejarlo entrar en zonas libres, pasillos ni salir de la zona de racks: si el
 * lugar pedido no se puede, se desliza por el borde (sólo en X o sólo en Y) o se queda donde estaba.
 */
export function moveRackWithin(plan: Plan, id: string, x: number, y: number, size: RackModuleSize): Plan {
  const r = plan.racks?.find((q) => q.id === id)
  if (!r) return plan
  const cur = fitPlacement(r, size)
  if (blockedReason(plan, cur)) return moveRack(plan, id, x, y)
  for (const [tx, ty] of [[x, y], [x, r.y], [r.x, y]]) {
    if (!blockedReason(plan, { ...cur, x: Math.round(tx), y: Math.round(ty) })) return moveRack(plan, id, tx, ty)
  }
  return plan
}

/** Duplicar al lado donde entre (de un lado, del otro, o a continuación); null si no entra en ningún lado. */
export function duplicateWithin(plan: Plan, id: string, aisle: number, size: RackModuleSize): { plan: Plan; id: string } | null {
  const r = plan.racks?.find((x) => x.id === id)
  if (!r) return null
  const cur = fitPlacement(r, size)
  const across = cur.depth + (rackDims(cur, size).aisle ?? aisle), along = cur.length + 200
  const offs = (cur.orientation === 'x'
    ? [[0, across], [0, -across], [along, 0], [-along, 0]]
    : [[across, 0], [-across, 0], [0, along], [0, -along]])
    .map(([dx, dy]) => { const d = rotateAround({ x: dx, y: dy }, { x: 0, y: 0 }, placementAngle(cur)); return [Math.round(d.x), Math.round(d.y)] })
  const others = (plan.racks ?? []).map((o) => footprint(fitPlacement(o, size)))
  for (const [dx, dy] of offs) {
    const cand = { ...r, id: newId('r'), x: r.x + dx, y: r.y + dy }
    const cb = footprint(fitPlacement(cand, size))
    if (!blockedReason(plan, fitPlacement(cand, size)) && !others.some((o) => footOverlap(cb, o))) return { plan: { ...plan, racks: [...(plan.racks ?? []), cand] }, id: cand.id }
  }
  return null
}

/* ------------------------------ Interferencias ------------------------------ */

const TOL = 2 // mm: tocarse no es pisarse

function overlap(a: Rect, b: Rect): boolean {
  return a.x + TOL < b.x + b.w && b.x + TOL < a.x + a.w && a.y + TOL < b.y + b.h && b.y + TOL < a.y + a.h
}

/** Lo que ocupa un rack en el plano, con su giro: sus 4 esquinas. */
export const footprint = (p: RackPlacement): PlanPoint[] => placementPolygon(p)
const rectFoot = (b: Rect): PlanPoint[] => [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }]
const isAxisRect = (f: PlanPoint[]) => f.length === 4 && f[0].y === f[1].y && f[1].x === f[2].x && f[2].y === f[3].y && f[3].x === f[0].x
const footRect = (f: PlanPoint[]): Rect => ({ x: f[0].x, y: f[0].y, w: f[1].x - f[0].x, h: f[3].y - f[0].y })

/** ¿Se pisan dos racks (o un rack y un rectángulo)? Derechos: por rectángulo; girados: separando por ejes (SAT). Tocarse no cuenta. */
export function footOverlap(a: PlanPoint[], b: PlanPoint[]): boolean {
  if (isAxisRect(a) && isAxisRect(b)) return overlap(footRect(a), footRect(b))
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length]
      const nx = -(q.y - p.y), ny = q.x - p.x, l = Math.hypot(nx, ny) || 1
      const ax = nx / l, ay = ny / l
      const pa = a.map((v) => v.x * ax + v.y * ay), pb = b.map((v) => v.x * ax + v.y * ay)
      if (Math.max(...pa) <= Math.min(...pb) + TOL || Math.max(...pb) <= Math.min(...pa) + TOL) return false
    }
  }
  return true
}

/** ¿Un punto queda estrictamente adentro de lo que ocupa un rack (con su giro), agrandado `grow` mm por lado? */
function insideFoot(pt: PlanPoint, p: RackPlacement, grow = 0): boolean {
  const b = placementRect(p)
  const q = rotateAround(pt, { x: b.x + b.w / 2, y: b.y + b.h / 2 }, -placementAngle(p))
  return strictlyInside(q, { x: b.x - grow, y: b.y - grow, w: b.w + 2 * grow, h: b.h + 2 * grow })
}

/** ¿Un rack girado queda dentro del contorno? Sus esquinas (un poco hacia adentro) adentro, ninguna pared que lo cruce y ningún vértice del contorno metido en él. */
function footInside(f: PlanPoint[], poly: PlanPoint[]): boolean {
  const cx = f.reduce((n, q) => n + q.x, 0) / f.length, cy = f.reduce((n, q) => n + q.y, 0) / f.length
  const inner = f.map((q) => { const d = Math.hypot(q.x - cx, q.y - cy) || 1; return { x: q.x - ((q.x - cx) / d) * TOL * 1.5, y: q.y - ((q.y - cy) / d) * TOL * 1.5 } })
  if (inner.some((q) => !pointInPolygon(q, poly))) return false
  if (poly.some((v) => pointInPolygon(v, inner))) return false
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], c = poly[(i + 1) % poly.length]
    for (let k = 0; k < inner.length; k++) if (segmentsCross(a, c, inner[k], inner[(k + 1) % inner.length])) return false
  }
  return true
}

function strictlyInside(p: PlanPoint, b: Rect): boolean {
  return p.x > b.x + TOL && p.x < b.x + b.w - TOL && p.y > b.y + TOL && p.y < b.y + b.h - TOL
}

/**
 * ¿El rectángulo queda dentro del contorno? Exacto y rápido (no depende del largo del rack): las 4
 * esquinas adentro, ninguna pared que cruce sus bordes y ningún vértice del contorno metido en él.
 * Se mira un poco hacia adentro, para que un rack apoyado justo sobre la línea de la pared no cuente.
 */
function rectInside(b: Rect, poly: PlanPoint[]): boolean {
  const x0 = b.x + TOL, x1 = b.x + b.w - TOL, y0 = b.y + TOL, y1 = b.y + b.h - TOL
  const corners = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]
  if (corners.some((p) => !pointInPolygon(p, poly))) return false
  if (poly.some((v) => strictlyInside(v, b))) return false
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], c = poly[(i + 1) % poly.length]
    if (Math.max(a.x, c.x) < x0 || Math.min(a.x, c.x) > x1 || Math.max(a.y, c.y) < y0 || Math.min(a.y, c.y) > y1) continue
    for (let k = 0; k < 4; k++) if (segmentsCross(a, c, corners[k], corners[(k + 1) % 4])) return false
  }
  return true
}

function segmentsCross(p1: PlanPoint, p2: PlanPoint, q1: PlanPoint, q2: PlanPoint): boolean {
  const o = (a: PlanPoint, b: PlanPoint, c: PlanPoint) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x))
  const d1 = o(p1, p2, q1), d2 = o(p1, p2, q2), d3 = o(q1, q2, p1), d4 = o(q1, q2, p2)
  return d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0 && d1 !== d2 && d3 !== d4
}


/** Problemas de cada rack (id → motivo). Los que no tienen problemas no aparecen. */
export function rackIssues(plan: Plan, racks: RackPlacement[]): Record<string, string> {
  const out: Record<string, string> = {}
  if (plan.outline.points.length < 3) return out
  const poly = outlinePolygon(plan.outline, 200)
  const rects = racks.map(placementBounds)
  const feet = racks.map(footprint)
  // grilla de 10 m: cada rack se compara sólo con los que caen en sus mismas celdas (miles de racks al instante)
  const CELL = 10_000
  const grid = new Map<string, number[]>()
  const cells = (b: Rect) => {
    const out: string[] = []
    for (let i = Math.floor(b.x / CELL); i <= Math.floor((b.x + b.w) / CELL); i++)
      for (let j = Math.floor(b.y / CELL); j <= Math.floor((b.y + b.h) / CELL); j++) out.push(`${i},${j}`)
    return out
  }
  rects.forEach((b, i) => { for (const c of cells(b)) (grid.get(c) ?? grid.set(c, []).get(c)!).push(i) })
  const neighbours = (b: Rect, i: number) => {
    const found = new Set<number>()
    for (const c of cells(b)) for (const j of grid.get(c) ?? []) if (j !== i) found.add(j)
    return found
  }
  racks.forEach((r, i) => {
    const b = rects[i], f = feet[i]
    if (!(placementAngle(r) ? footInside(f, poly) : rectInside(b, poly))) { out[r.id] = 'Queda fuera del depósito'; return }
    const why = blockedReason(plan, r, poly)
    if (why) { out[r.id] = why; return }
    if (plan.columns.some((c) => footOverlap(f, rectFoot({ x: c.x - c.w / 2, y: c.y - c.d / 2, w: c.w, h: c.d })))) { out[r.id] = 'Choca con una columna'; return }
    const hitsWall = plan.walls.some((w) => {
      const half = w.thickness / 2
      const n = Math.max(1, Math.ceil(Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) / 100))
      for (let k = 0; k <= n; k++) if (insideFoot({ x: w.a.x + ((w.b.x - w.a.x) * k) / n, y: w.a.y + ((w.b.y - w.a.y) * k) / n }, r, half)) return true
      return false
    })
    if (hitsWall) { out[r.id] = 'Choca con un tabique'; return }
    for (const j of neighbours(b, i)) if (footOverlap(f, feet[j])) { out[r.id] = 'Se pisa con otro rack'; break }
  })
  return out
}

/* ------------------------------ Varios racks a la vez ------------------------------ */

/** Los racks seleccionados (uno o varios). */
export function selectedRackIds(sel: PlanSelection): string[] {
  if (!sel) return []
  if (sel.kind === 'rack') return [sel.id]
  if (sel.kind === 'racks') return sel.ids
  if (sel.kind === 'many') return sel.items.filter((i) => i.kind === 'rack').map((i) => i.id)
  return []
}

/** Selección de racks a partir de una lista (uno solo queda como selección simple). */
export function rackSelection(ids: string[]): PlanSelection {
  return ids.length === 0 ? null : ids.length === 1 ? { kind: 'rack', id: ids[0] } : { kind: 'racks', ids }
}

export function removeRacks(plan: Plan, ids: string[]): Plan {
  const drop = new Set(ids)
  return { ...plan, racks: (plan.racks ?? []).filter((r) => !drop.has(r.id)) }
}

/** Cambia varios racks a la vez con la misma función. */
export function mapRacks(plan: Plan, ids: string[], fn: (r: RackPlacement) => RackPlacement): Plan {
  const set = new Set(ids)
  return { ...plan, racks: (plan.racks ?? []).map((r) => (set.has(r.id) ? fn(r) : r)) }
}

/**
 * Mueve varios racks juntos (la misma distancia). Si alguno quedaría en un lugar prohibido, se
 * prueba sólo en X o sólo en Y; si tampoco, no se mueven.
 */
export function moveRacksBy(plan: Plan, ids: string[], dx: number, dy: number, size: RackModuleSize): Plan {
  const set = new Set(ids)
  const racks = (plan.racks ?? []).filter((r) => set.has(r.id))
  const poly = plan.outline.points.length >= 3 ? outlinePolygon(plan.outline, 200) : null
  const ok = (ddx: number, ddy: number) => racks.every((r) => {
    const cur = fitPlacement(r, size)
    return !!blockedReason(plan, cur, poly) || !blockedReason(plan, { ...cur, x: r.x + ddx, y: r.y + ddy }, poly)
  })
  for (const [tx, ty] of [[dx, dy], [dx, 0], [0, dy]]) {
    if (ok(tx, ty)) return mapRacks(plan, ids, (r) => ({ ...r, x: Math.round(r.x + tx), y: Math.round(r.y + ty) }))
  }
  return plan
}

/** Racks cuyo rectángulo toca el recuadro [x0,y0]–[x1,y1] (selección arrastrando). */
export function racksInBox(racks: RackPlacement[], x0: number, y0: number, x1: number, y1: number): string[] {
  const bx = Math.min(x0, x1), by = Math.min(y0, y1), bw = Math.abs(x1 - x0), bh = Math.abs(y1 - y0)
  return racks.filter((r) => overlap(placementBounds(r), { x: bx, y: by, w: bw, h: bh })).map((r) => r.id)
}

/* ------------------------------ Partir y unir racks ------------------------------ */

/** Las piezas propias (de módulos y de columnas) de un pedazo del rack: módulos `from`..`to` (sin incluir `to`). */
function partsOf(r: RackPlacement, from: number, to: number): Pick<RackPlacement, 'mods' | 'frameHeights' | 'frameParts'> {
  const mods = Object.fromEntries(Object.entries(r.mods ?? {}).filter(([k]) => +k >= from && +k < to).map(([k, v]) => [+k - from, v]))
  const slice = <T,>(o: Record<number, T> | undefined) => { const x = Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => +k >= from && +k <= to).map(([k, v]) => [+k - from, v])); return Object.keys(x).length ? (x as Record<number, T>) : undefined }
  return { mods: Object.keys(mods).length ? mods : undefined, frameHeights: slice(r.frameHeights), frameParts: slice(r.frameParts) }
}

const along = (r: RackPlacement, d: number): Pick<RackPlacement, 'x' | 'y'> => (r.orientation === 'x' ? { x: Math.round(r.x + d), y: r.y } : { x: r.x, y: Math.round(r.y + d) })

/**
 * Parte un rack en dos después del módulo `at` (1 = después del primero). Quedan dos racks seguidos,
 * cada uno con sus columnas de punta: por eso el conjunto se alarga el ancho de una columna. Si así
 * no entra, se corre ese poquito para el otro lado. Devuelve null si no se puede (un solo módulo o sin lugar).
 */
export function splitRack(plan: Plan, id: string, at: number, size: RackModuleSize): { plan: Plan; ids: [string, string] } | null {
  const r = plan.racks?.find((x) => x.id === id)
  if (!r || r.modules < 2) return null
  const k = Math.max(1, Math.min(r.modules - 1, Math.round(at)))
  const up = rackDims(r, size).upright
  const wasBad = !!blockedReason(plan, fitPlacement(r, size))
  for (const shift of [0, -up]) {
    const first = fitPlacement({ ...r, ...along(r, shift), modules: k, ...partsOf(r, 0, k) }, size)
    const second = fitPlacement({ ...r, id: newId('r'), ...along(first, first.length), modules: r.modules - k, ...partsOf(r, k, r.modules) }, size)
    if (!wasBad && (blockedReason(plan, first) || blockedReason(plan, second))) continue
    return { plan: { ...plan, racks: (plan.racks ?? []).flatMap((x) => (x.id === id ? [first, second] : [x])) }, ids: [first.id, second.id] }
  }
  return null
}

/**
 * Saca un solo módulo del rack (el hueco entre dos pórticos), sin mover nada de lo demás: si es el de
 * una punta, el rack se acorta; si es uno del medio, queda partido en dos racks (cada uno con sus
 * pórticos de punta). Con un solo módulo, se va el rack. Devuelve los racks que quedan.
 */
export function removeRackModule(plan: Plan, id: string, m: number, size: RackModuleSize): { plan: Plan; ids: string[] } {
  const r = plan.racks?.find((x) => x.id === id)
  if (!r) return { plan, ids: [] }
  if (r.modules <= 1) return { plan: { ...plan, racks: (plan.racks ?? []).filter((x) => x.id !== id) }, ids: [] }
  const k = Math.max(0, Math.min(r.modules - 1, Math.round(m)))
  const up = rackDims(r, size).upright
  const starts = frameCenters(r, size).map((c) => c - up / 2)
  const out: RackPlacement[] = []
  if (k > 0) out.push(fitPlacement({ ...r, modules: k, ...partsOf(r, 0, k) }, size))
  if (k < r.modules - 1) out.push(fitPlacement({ ...r, id: k > 0 ? newId('r') : r.id, ...along(r, starts[k + 1]), modules: r.modules - k - 1, ...partsOf(r, k + 1, r.modules) }, size))
  return { plan: { ...plan, racks: (plan.racks ?? []).flatMap((x) => (x.id === id ? out : [x])) }, ids: out.map((x) => x.id) }
}

/** Si dos racks pueden compartir pórticos: los dos selectivos, las dos estanterías, o los dos penetrables con el mismo fondo y la entrada del mismo lado. */
function sameLanes(a: RackPlacement, b: RackPlacement, size: RackModuleSize): boolean {
  const da = rackDims(a, size), db = rackDims(b, size), la = da.lane, lb = db.lane
  // (sólo las estanterías tienen pasillo propio)
  if (!da.aisle !== !db.aisle) return false
  if (!la || !lb) return !la === !lb
  return JSON.stringify(la) === JSON.stringify(lb) && placementAngle(a) === placementAngle(b)
}

/**
 * Une racks que están en la misma fila, uno a continuación del otro (tocándose o casi), en uno solo.
 * Tienen que ser del mismo tipo (simple o doble) y del mismo fondo y columna. Si son de distinto módulo
 * del proyecto (A, B, C…) o las vigas de alguno son distintas, cada módulo conserva lo suyo y comparten
 * el pórtico de la unión. Devuelve null si no se pueden unir.
 */
export function joinRacks(plan: Plan, ids: string[], size: RackModuleSize): { plan: Plan; id: string } | null {
  const set = new Set(ids)
  const rs = (plan.racks ?? []).filter((r) => set.has(r.id)).map((r) => fitPlacement(r, size))
  if (rs.length < 2) return null
  const o = rs[0].orientation
  const pos = (r: RackPlacement) => (o === 'x' ? r.x : r.y), across = (r: RackPlacement) => (o === 'x' ? r.y : r.x)
  rs.sort((a, b) => pos(a) - pos(b))
  const f = rs[0]
  // de distinto módulo del proyecto (A, B, C…) también se unen: cada módulo conserva el suyo y comparten el pórtico
  const sameType = (r: RackPlacement) => typeOf(r, size) === typeOf(f, size)
  const same = (r: RackPlacement) => sameLanes(r, f, size) && r.orientation === o && r.pair === f.pair && Math.abs(across(r) - across(f)) <= 50
    && (sameType(r) ? r.height === f.height && r.levels === f.levels && r.frameDepth === f.frameDepth : rackDims(r, size).depth === rackDims(f, size).depth && r.levels === undefined && f.levels === undefined && r.height === f.height)
    && (r.uprightId ?? 'auto') === (f.uprightId ?? 'auto')
  if (!rs.every(same)) return null
  const up = rackDims(f, size).upright
  for (let i = 1; i < rs.length; i++) {
    const gap = pos(rs[i]) - (pos(rs[i - 1]) + rs[i - 1].length)
    if (gap < -up - 50 || gap > 600) return null
  }
  const mods: Record<number, ModulePieces> = {}, frames: Record<number, number> = {}, parts: NonNullable<RackPlacement['frameParts']> = {}
  let off = 0
  for (const r of rs) {
    for (let m = 0; m < r.modules; m++) {
      const e: ModulePieces = { ...r.mods?.[m] }
      // los de otro módulo del proyecto lo conservan
      if (!sameType(r) && !e.type) e.type = typeOf(r, size)
      // las vigas distintas a las del primero quedan como propias de cada módulo
      if (sameType(r) && r.beamLength !== f.beamLength && e.width === undefined) e.width = rackDims(r, size).width
      if (!sameType(r) && r.beamLength !== undefined && e.width === undefined) e.width = r.beamLength
      if (r.beamId !== f.beamId && e.beamId === undefined && r.beamId && r.beamId !== 'auto') e.beamId = r.beamId
      if (r.beamElevations && r.beamElevations.join() !== f.beamElevations?.join() && !e.beamElevations) e.beamElevations = r.beamElevations
      if (Object.keys(e).length) mods[off + m] = e
    }
    for (const [k, v] of Object.entries(r.frameHeights ?? {})) if (frames[off + +k] === undefined) frames[off + +k] = v
    for (const [k, v] of Object.entries(r.frameParts ?? {})) if (parts[off + +k] === undefined) parts[off + +k] = v
    off += r.modules
  }
  const merged = fitPlacement({ ...f, modules: off, mods: Object.keys(mods).length ? mods : undefined, frameHeights: Object.keys(frames).length ? frames : undefined, frameParts: Object.keys(parts).length ? parts : undefined }, size)
  return { plan: { ...plan, racks: (plan.racks ?? []).filter((r) => r.id === f.id || !set.has(r.id)).map((r) => (r.id === f.id ? merged : r)) }, id: f.id }
}

/* ------------------------------ Módulo inicial y módulos de continuación ------------------------------ */

/** Un módulo más el ancho de una columna: lo que se alarga un rack al sumarle un módulo. */
const modulePitch = (r: RackPlacement, size: RackModuleSize) => { const d = rackDims(r, size); return d.width + d.upright }

/**
 * Suma `n` módulos en una punta del rack (módulos de continuación: comparten la columna con el
 * anterior). 'end' los agrega al final; 'start' al principio, corriendo el arranque para ese lado.
 * Devuelve null si con los módulos nuevos no entra (pisaría algo o saldría del depósito).
 */
export function extendRack(plan: Plan, id: string, side: 'start' | 'end', size: RackModuleSize, n = 1): Plan | null {
  const r = plan.racks?.find((x) => x.id === id)
  if (!r || r.modules + n > 120 || n < 1) return null
  let next: RackPlacement
  if (side === 'end') next = { ...r, modules: r.modules + n }
  else {
    // las piezas propias de cada módulo y de cada columna se corren n lugares
    const shift = <T,>(o: Record<number, T> | undefined) => (o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [+k + n, v])) as Record<number, T> : undefined)
    next = { ...r, ...along(r, -n * modulePitch(r, size)), modules: r.modules + n, mods: shift(r.mods), frameHeights: shift(r.frameHeights), frameParts: shift(r.frameParts) }
  }
  const fitted = fitPlacement(next, size)
  if (blockedReason(plan, fitted) && !blockedReason(plan, fitPlacement(r, size))) return null
  return { ...plan, racks: (plan.racks ?? []).map((x) => (x.id === id ? fitted : x)) }
}

/**
 * Si el rack quedó a continuación de otro de la misma fila (tocándolo o casi, y alineado), los une
 * en uno solo que comparte la columna del medio: así un módulo pegado al lado de otro pasa a ser su
 * módulo de continuación. El otro rack no se mueve. Devuelve null si no hay con quién unirlo (o son
 * distintos: uno simple y otro doble, otra altura, otra columna…).
 */
export function attachRack(plan: Plan, id: string, size: RackModuleSize, reach = 600): { plan: Plan; id: string } | null {
  const raw = plan.racks?.find((x) => x.id === id)
  if (!raw) return null
  const me = fitPlacement(raw, size)
  const o = me.orientation
  const pos = (r: RackPlacement) => (o === 'x' ? r.x : r.y), across = (r: RackPlacement) => (o === 'x' ? r.y : r.x)
  const up = rackDims(me, size).upright
  let best: { other: RackPlacement; before: boolean; gap: number } | null = null
  for (const x of plan.racks ?? []) {
    // también se unen los de distinto módulo del proyecto (A con B…): comparten el pórtico de la unión en vez de duplicarlo
    if (x.id === id || x.orientation !== o || x.pair !== me.pair || placementAngle(x) !== placementAngle(me) || !sameLanes(x, me, size)) continue
    const other = fitPlacement(x, size)
    if (Math.abs(across(other) - across(me)) > 400) continue
    // yo después del otro, o yo antes del otro (se permite que se pisen hasta medio módulo)
    const after = pos(me) - (pos(other) + other.length), before = pos(other) - (pos(me) + me.length)
    for (const [gap, isBefore] of [[after, false], [before, true]] as const)
      if (gap <= reach && gap >= -modulePitch(me, size) / 2 && (!best || Math.abs(gap) < Math.abs(best.gap))) best = { other, before: isBefore, gap }
  }
  if (!best) return null
  // me acomodo en línea con el otro, compartiendo su columna de punta
  const b = best.other
  const p = best.before ? pos(b) - me.length + up : pos(b) + b.length - up
  const snapped = { ...raw, ...(o === 'x' ? { x: Math.round(p), y: b.y } : { x: b.x, y: Math.round(p) }) }
  const lined = { ...plan, racks: (plan.racks ?? []).map((x) => (x.id === id ? snapped : x)) }
  return joinRacks(lined, [b.id, id], size)
}

/**
 * Pega racks copiados con el centro del grupo en `at`. Cada copia que queda a continuación de otro
 * rack se une a él. Devuelve el plano y los racks que quedaron (para dejarlos elegidos).
 */
export function pasteRacks(plan: Plan, clip: RackPlacement[], at: PlanPoint, size: RackModuleSize): { plan: Plan; ids: string[] } {
  if (!clip.length) return { plan, ids: [] }
  const fitted = clip.map((r) => fitPlacement(r, size))
  const bs = fitted.map(placementRect)
  const cx = (Math.min(...bs.map((b) => b.x)) + Math.max(...bs.map((b) => b.x + b.w))) / 2
  const cy = (Math.min(...bs.map((b) => b.y)) + Math.max(...bs.map((b) => b.y + b.h))) / 2
  const dx = Math.round(at.x - cx), dy = Math.round(at.y - cy)
  let ids = fitted.map(() => newId('r'))
  let next: Plan = { ...plan, racks: [...(plan.racks ?? []), ...fitted.map((r, i) => ({ ...r, id: ids[i], x: r.x + dx, y: r.y + dy }))] }
  ids = ids.map((id) => { const j = attachRack(next, id, size); if (j) { next = j.plan; return j.id } return id })
  return { plan: next, ids: [...new Set(ids)] }
}
