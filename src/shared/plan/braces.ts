/**
 * ARRIOSTRES SUPERIORES. Una columna de rack (o un perfil) puesta arriba de todo, de punta a punta: de la
 * columna de un pórtico a la del rack de enfrente cruzando el pasillo, a una columna del edificio o,
 * si de ese lado el pasillo da contra una pared (del contorno o un tabique), a la pared.
 *
 * El programa marca los puntos donde puede apoyar (las columnas de cada pórtico y las columnas del
 * edificio) y el usuario elige a mano de cuál a cuál va (`braceBetween`). Para repartirlos a lo largo de
 * un pasillo, `spreadBraces` busca solo el rack de enfrente y el pórtico que le queda más derecho.
 */
import { dropBraces } from './edit'
import { frameCenters, rackDims } from './racks'
import { wallGap } from './wallTies'
import type { PlacedRack } from './depot'
import { placementAngle, placementCenter, rotateAround, type RackModuleSize } from './layout'
import { isColumnEnd, isRackEnd, isWallEnd, type BraceColumnEnd, type BraceFarEnd, type BraceRackEnd, type Plan, type PlanBrace, type PlanColumn, type PlanPoint, type RackPlacement } from './types'

/** Hasta cuánto se busca solo un rack, una columna o una pared enfrente (mm). */
export const BRACE_MAX_GAP = 8000
/** Más largo que esto no va un arriostre (mm), lo elija quien lo elija. */
export const BRACE_MAX_SPAN = 12_000

const startOf = (r: RackPlacement) => (r.orientation === 'x' ? r.x : r.y)
const acrossOf = (r: RackPlacement) => (r.orientation === 'x' ? r.y : r.x)
const alongAt = (r: RackPlacement, size: RackModuleSize, frame: number) => startOf(r) + (frameCenters(r, size)[frame] ?? 0)
const point = (r: RackPlacement, along: number, across: number): PlanPoint => (r.orientation === 'x' ? { x: along, y: across } : { x: across, y: along })
/** Hacia dónde queda el lado `side` de un rack (cruzando el pasillo), sin su giro. */
const acrossDir = (r: RackPlacement, side: -1 | 1): PlanPoint => (r.orientation === 'x' ? { x: 0, y: side } : { x: side, y: 0 })
/** Un punto del plano llevado a las coordenadas del rack derecho (sin su giro): a lo largo y a lo ancho. */
function localOf(r: RackPlacement, p: PlanPoint): { along: number; across: number } {
  const q = rotateAround(p, placementCenter(r), -placementAngle(r))
  return r.orientation === 'x' ? { along: q.x, across: q.y } : { along: q.y, across: q.x }
}

/* ------------------------------ Puntos donde apoya un arriostre ------------------------------ */

/** Un lugar donde puede apoyar un arriostre: una columna de un pórtico (cuál de las dos) o una columna del edificio. */
export type BracePoint =
  | { kind: 'rack'; rack: string; frame: number; col: 0 | 1; x: number; y: number }
  | { kind: 'column'; column: string; x: number; y: number }

/** Dónde está en el plano la columna `col` del pórtico `frame` de un rack (con su giro, si lo tiene). */
export function rackColumnPoint(r: RackPlacement, size: RackModuleSize, frame: number, col: 0 | 1): PlanPoint {
  const p = point(r, alongAt(r, size, frame), acrossOf(r) + (col ? r.depth : 0))
  return rotateAround(p, placementCenter(r), placementAngle(r))
}

/** Todos los puntos donde puede apoyar un arriostre: las dos columnas de cada pórtico de cada rack, y las columnas del edificio. */
export function bracePoints(plan: Plan, racks: RackPlacement[], size: RackModuleSize): BracePoint[] {
  const out: BracePoint[] = []
  // (una estantería no lleva arriostres: es baja y liviana)
  for (const r of racks) if (!rackDims(r, size).aisle) for (let f = 0; f <= r.modules; f++) for (const col of [0, 1] as const) out.push({ kind: 'rack', rack: r.id, frame: f, col, ...rackColumnPoint(r, size, f, col) })
  for (const c of plan.columns) out.push({ kind: 'column', column: c.id, x: c.x, y: c.y })
  return out
}

/** El punto más cercano a `at`, si está a menos de `maxDist` (mm). */
export function nearestBracePoint(points: BracePoint[], at: PlanPoint, maxDist: number): BracePoint | null {
  let best: BracePoint | null = null, d0 = maxDist
  for (const p of points) {
    const d = Math.hypot(p.x - at.x, p.y - at.y)
    if (d < d0) { best = p; d0 = d }
  }
  return best
}

/** Si dos puntos son el mismo. */
export const samePoint = (p: BracePoint, q: BracePoint) => (p.kind === 'rack' && q.kind === 'rack' ? p.rack === q.rack && p.frame === q.frame && p.col === q.col : p.kind === 'column' && q.kind === 'column' ? p.column === q.column : false)

/* ------------------------------ Qué hay enfrente de un pórtico (para repartir solos) ------------------------------ */

export interface BraceTarget { rack: string; frame: number; gap: number; side: -1 | 1 }

/** Los racks de enfrente de un pórtico (uno por lado, el más cercano), a no más de `maxGap` de pasillo. */
export function braceTargets(racks: RackPlacement[], id: string, frame: number, size: RackModuleSize, maxGap = BRACE_MAX_GAP): BraceTarget[] {
  const r = racks.find((x) => x.id === id)
  // un rack girado en ángulo no tiene racks "enfrente" en el mismo eje: sus arriostres se eligen a mano
  if (!r || frame < 0 || frame > r.modules || placementAngle(r) || rackDims(r, size).aisle) return []
  const X = alongAt(r, size, frame)
  const lo = acrossOf(r), hi = lo + r.depth
  const best = new Map<number, BraceTarget>()
  for (const o of racks) {
    if (o.id === id || o.orientation !== r.orientation || placementAngle(o) || rackDims(o, size).aisle || X < startOf(o) || X > startOf(o) + o.length) continue
    const olo = acrossOf(o), ohi = olo + o.depth
    const side = olo >= hi ? 1 : ohi <= lo ? -1 : 0
    if (!side) continue
    const gap = side === 1 ? olo - hi : lo - ohi
    if (gap > maxGap) continue
    const centers = frameCenters(o, size).map((c) => c + startOf(o))
    const j = centers.reduce((k, c, i) => (Math.abs(c - X) < Math.abs(centers[k] - X) ? i : k), 0)
    const was = best.get(side)
    if (!was || gap < was.gap) best.set(side, { rack: o.id, frame: j, gap, side: side as -1 | 1 })
  }
  return [...best.values()].sort((a, b) => a.gap - b.gap)
}

/**
 * La pared que un pórtico tiene enfrente del lado `side` (cruzando el pasillo), si está a no más de
 * `maxGap`: cuánto hay desde el borde del rack hasta su cara. Null si no hay pared de ese lado.
 */
export function braceWallTarget(plan: Plan, racks: RackPlacement[], id: string, frame: number, size: RackModuleSize, side: -1 | 1, maxGap = BRACE_MAX_GAP): { gap: number; side: -1 | 1 } | null {
  const r = racks.find((x) => x.id === id)
  if (!r || frame < 0 || frame > r.modules || plan.outline.points.length < 3) return null
  const from = rackColumnPoint(r, size, frame, side === 1 ? 1 : 0)
  const gap = wallGap(plan, from, rotateAround(acrossDir(r, side), { x: 0, y: 0 }, placementAngle(r)))
  return Number.isFinite(gap) && gap >= 0 && gap <= maxGap ? { gap: Math.round(gap), side } : null
}

/**
 * Cuánto hay desde el borde del rack (del lado `side`) hasta la cara de la columna `c` del edificio, si la
 * columna le queda enfrente al pórtico (su cuerpo, con 20 cm de margen, cubre el eje del pórtico). Null si no.
 */
function columnGap(r: RackPlacement, X: number, side: -1 | 1, c: PlanColumn): number | null {
  const along = r.orientation === 'x' ? c.x : c.y, across = r.orientation === 'x' ? c.y : c.x
  const halfAlong = (r.orientation === 'x' ? c.w : c.d) / 2, halfAcross = (r.orientation === 'x' ? c.d : c.w) / 2
  if (Math.abs(along - X) > halfAlong + 200) return null
  const edge = side === 1 ? acrossOf(r) + r.depth : acrossOf(r)
  const gap = side === 1 ? across - halfAcross - edge : edge - (across + halfAcross)
  return gap >= 0 ? Math.round(gap) : null
}

/** La columna del edificio que un pórtico tiene enfrente del lado `side` (la más cercana, a no más de `maxGap`), y cuánto hay hasta su cara. */
export function braceColumnTarget(plan: Plan, racks: RackPlacement[], id: string, frame: number, size: RackModuleSize, side: -1 | 1, maxGap = BRACE_MAX_GAP): { column: string; gap: number; side: -1 | 1 } | null {
  const r = racks.find((x) => x.id === id)
  if (!r || frame < 0 || frame > r.modules || placementAngle(r)) return null
  const X = alongAt(r, size, frame)
  let best: { column: string; gap: number; side: -1 | 1 } | null = null
  for (const c of plan.columns) {
    const gap = columnGap(r, X, side, c)
    if (gap !== null && gap <= maxGap && (!best || gap < best.gap)) best = { column: c.id, gap, side }
  }
  return best
}

/* ------------------------------ Dónde está cada arriostre ------------------------------ */

/** Qué columna de cada pórtico usa un arriostre: la que dice, o (en los viejos) la del lado del pasillo. */
export function braceCols(br: PlanBrace, racks: RackPlacement[]): { a: 0 | 1; b?: 0 | 1 } {
  if (isWallEnd(br.b)) return { a: br.a.col ?? (br.b.wall === 1 ? 1 : 0) }
  if (isColumnEnd(br.b)) return { a: br.a.col ?? (br.b.side === 1 ? 1 : 0) }
  const ra = racks.find((x) => x.id === br.a.rack), rb = racks.find((x) => x.id === (br.b as BraceRackEnd).rack)
  const up = !!ra && !!rb && acrossOf(rb) >= acrossOf(ra) + ra.depth
  return { a: br.a.col ?? (up ? 1 : 0), b: br.b.col ?? (up ? 0 : 1) }
}

/** El punto de la columna del edificio `c` más cercano a `from` (su cara, de ese lado). */
function columnFace(c: PlanColumn, from: PlanPoint): PlanPoint {
  if (c.shape === 'round') {
    const d = Math.hypot(from.x - c.x, from.y - c.y) || 1, rr = c.w / 2
    return { x: c.x + ((from.x - c.x) / d) * rr, y: c.y + ((from.y - c.y) / d) * rr }
  }
  return { x: Math.min(c.x + c.w / 2, Math.max(c.x - c.w / 2, from.x)), y: Math.min(c.y + c.d / 2, Math.max(c.y - c.d / 2, from.y)) }
}

/** Dónde arranca y termina un arriostre en el plano (en la columna de cada pórtico; en la cara de la columna del edificio o de la pared). Null si ya no existe alguna de las dos puntas o quedó demasiado largo. */
export function braceEnds(plan: Plan, racks: RackPlacement[], br: PlanBrace, size: RackModuleSize): { a: PlanPoint; b: PlanPoint; length: number } | null {
  const ra = racks.find((x) => x.id === br.a.rack)
  if (!ra || br.a.frame > ra.modules) return null
  const cols = braceCols(br, racks)
  const a = rackColumnPoint(ra, size, br.a.frame, cols.a)
  const len = (b: PlanPoint) => Math.round(Math.hypot(b.x - a.x, b.y - a.y))
  if (isColumnEnd(br.b)) {
    const c = plan.columns.find((x) => x.id === (br.b as BraceColumnEnd).column)
    if (!c) return null
    const b = columnFace(c, a)
    return len(b) <= BRACE_MAX_SPAN ? { a, b, length: len(b) } : null
  }
  if (isWallEnd(br.b)) {
    if (plan.outline.points.length < 3) return null
    const d = rotateAround(acrossDir(ra, br.b.wall), { x: 0, y: 0 }, placementAngle(ra))
    const gap = wallGap(plan, a, d)
    if (!Number.isFinite(gap) || gap < 0 || gap > BRACE_MAX_SPAN) return null
    return { a, b: { x: a.x + d.x * gap, y: a.y + d.y * gap }, length: Math.round(gap) }
  }
  const rb = racks.find((x) => x.id === (br.b as BraceRackEnd).rack)
  if (!rb || br.b.frame > rb.modules) return null
  const b = rackColumnPoint(rb, size, br.b.frame, cols.b ?? 0)
  return len(b) <= BRACE_MAX_SPAN ? { a, b, length: len(b) } : null
}

/** Alto de la columna más alta de ese pórtico (de cualquier fila del rack), en mm. */
export function frameTop(r: PlacedRack, frame: number): number {
  const cols = r.structure.frames.filter((f) => f.key === frame).flatMap((f) => f.columns)
  return cols.length ? Math.max(...cols) : r.structure.config.height
}

/** Los arriostres que siguen valiendo, con sus puntas, su largo, si van a la pared o a una columna del edificio, su altura (la columna más baja de las dos, o la del pórtico si va a la pared o a una columna) y el rack del que salen (su perfil de columna es el del arriostre). */
export interface BraceLine { brace: PlanBrace; a: PlanPoint; b: PlanPoint; length: number; height: number; toWall: boolean; toColumn: boolean; rack: PlacedRack }
export function braceLines(plan: Plan, racks: PlacedRack[], size: RackModuleSize): BraceLine[] {
  const placements = racks.map((r) => r.placement)
  return (plan.braces ?? []).flatMap((brace): BraceLine[] => {
    const ends = braceEnds(plan, placements, brace, size)
    const ra = racks.find((r) => r.placement.id === brace.a.rack)
    if (!ends || !ra) return []
    if (isWallEnd(brace.b)) return [{ brace, ...ends, height: frameTop(ra, brace.a.frame), toWall: true, toColumn: false, rack: ra }]
    if (isColumnEnd(brace.b)) return [{ brace, ...ends, height: frameTop(ra, brace.a.frame), toWall: false, toColumn: true, rack: ra }]
    const rb = racks.find((r) => r.placement.id === (brace.b as BraceRackEnd).rack)
    if (!rb) return []
    return [{ brace, ...ends, height: Math.min(frameTop(ra, brace.a.frame), frameTop(rb, brace.b.frame)), toWall: false, toColumn: false, rack: ra }]
  })
}

/** Hasta dónde llega la carga de arriba de un rack (mm): un arriostre tiene que pasar por encima. */
export function loadTopOf(r: PlacedRack): number {
  const s = r.structure
  return Math.max(0, ...s.modules.map((mod) => { const t = mod.levels[mod.levels.length - 1]; return t ? t.elevation + s.pallet.height + t.loadHeight : 0 }))
}

/** Las dos columnas de un pórtico a `h` como mínimo (si eran más bajas). */
export function raiseFrame(q: RackPlacement, f: number, h: number): RackPlacement {
  const now = q.frameHeights?.[f] ?? q.height ?? 0
  const parts = { ...q.frameParts?.[f] }
  if (now >= h && (parts.frontHeight ?? h) >= h && (parts.backHeight ?? h) >= h) return q
  delete parts.frontHeight; delete parts.backHeight
  const fp = { ...q.frameParts }
  if (Object.keys(parts).length) fp[f] = parts; else delete fp[f]
  return { ...q, frameHeights: { ...q.frameHeights, [f]: Math.max(h, q.frameHeights?.[f] ?? 0) }, frameParts: Object.keys(fp).length ? fp : undefined }
}

/** Altura a la que se suben las columnas para un arriostre: 30 cm por encima de la carga más alta, redondeada a 10 cm. */
export const braceHeightFor = (loadTop: number) => Math.ceil((loadTop + 300) / 100) * 100

/** Pone un arriostre desde un pórtico hasta otro (o hasta la pared, o una columna del edificio) y sube sus columnas por encima de la carga. `plan` tiene que tener los racks fijos (freezeRacks). */
export function addBrace(plan: Plan, a: BraceRackEnd, b: BraceFarEnd, loadTop: (id: string) => number, id: string): Plan {
  const need = braceHeightFor(Math.max(loadTop(a.rack), isRackEnd(b) ? loadTop(b.rack) : 0))
  const racks = (plan.racks ?? []).map((q) => (q.id === a.rack ? raiseFrame(q, a.frame, need) : isRackEnd(b) && q.id === b.rack ? raiseFrame(q, b.frame, need) : q))
  return { ...plan, racks, braces: [...(plan.braces ?? []), { id, a, b }] }
}

/** Si dos puntas son la misma (la misma columna del mismo pórtico, la misma columna del edificio, la misma pared). */
const sameEnd = (p: BraceFarEnd, q: BraceFarEnd, racks: RackPlacement[], colOf: (e: BraceRackEnd) => 0 | 1) =>
  isRackEnd(p) && isRackEnd(q) ? p.rack === q.rack && p.frame === q.frame && (p.col ?? colOf(p)) === (q.col ?? colOf(q))
  : isColumnEnd(p) && isColumnEnd(q) ? p.column === q.column
  : isWallEnd(p) && isWallEnd(q) ? p.wall === q.wall && racks.length >= 0 : false

/** El arriostre que ya une esas dos puntas (en cualquier orden), si hay. */
export function findBrace(plan: Plan, racks: RackPlacement[], a: BraceRackEnd, b: BraceFarEnd): PlanBrace | undefined {
  return (plan.braces ?? []).find((br) => {
    const cols = braceCols(br, racks)
    const colOf = (e: BraceRackEnd) => (e === br.a ? cols.a : (cols.b ?? 0))
    const same = (p: BraceFarEnd, q: BraceFarEnd) => sameEnd(p, q, racks, colOf)
    return (same(br.a, a) && same(br.b, b)) || (same(br.a, b) && same(br.b, a))
  })
}

export type BraceResult = { plan: Plan; result: 'added' | 'removed' | 'none'; reason?: string; length?: number }

/**
 * Un arriostre de punta a punta, entre dos puntos marcados (dos columnas de rack, o una de rack y una
 * del edificio). Si ya había uno entre esas dos puntas, se saca. `plan` tiene que tener los racks fijos.
 */
export function braceBetween(plan: Plan, size: RackModuleSize, p: BracePoint, q: BracePoint, loadTop: (id: string) => number, id: string): BraceResult {
  if (samePoint(p, q)) return { plan, result: 'none', reason: 'Son el mismo punto: tocá la otra punta.' }
  if (p.kind !== 'rack' && q.kind !== 'rack') return { plan, result: 'none', reason: 'Un arriostre sale siempre de la columna de un rack: va de ahí a otra columna de rack, a una columna del edificio o a la pared.' }
  const [from, to] = p.kind === 'rack' ? [p, q] : [q as Extract<BracePoint, { kind: 'rack' }>, p]
  const a: BraceRackEnd = { rack: from.rack, frame: from.frame, col: from.col }
  const b: BraceFarEnd = to.kind === 'rack' ? { rack: to.rack, frame: to.frame, col: to.col } : { column: to.column }
  const racks = plan.racks ?? []
  const was = findBrace(plan, racks, a, b)
  if (was) return { plan: dropBraces(plan, [was.id]), result: 'removed' }
  const ends = braceEnds(plan, racks, { id, a, b }, size)
  if (!ends) return { plan, result: 'none', reason: `Queda demasiado largo (${(Math.hypot(q.x - p.x, q.y - p.y) / 1000).toFixed(1).replace('.', ',')} m): más de ${BRACE_MAX_SPAN / 1000} m no va.` }
  return { plan: addBrace(plan, a, b, loadTop, id), result: 'added', length: ends.length }
}

/**
 * Un arriostre desde una columna de rack hasta la pared que tiene enfrente, hacia donde se tocó (`at`).
 * Si ya había uno de esa columna a esa pared, se saca. `plan` tiene que tener los racks fijos.
 */
export function braceToWall(plan: Plan, size: RackModuleSize, p: Extract<BracePoint, { kind: 'rack' }>, at: PlanPoint, loadTop: (id: string) => number, id: string): BraceResult {
  const racks = plan.racks ?? []
  const r = racks.find((x) => x.id === p.rack)
  if (!r) return { plan, result: 'none', reason: 'Ese rack ya no está.' }
  const side: -1 | 1 = localOf(r, at).across >= acrossOf(r) + r.depth / 2 ? 1 : -1
  if (side !== (p.col ? 1 : -1)) return { plan, result: 'none', reason: 'Tocá la pared del lado de afuera de esa columna (hacia el pasillo), o la otra columna del pórtico.' }
  const a: BraceRackEnd = { rack: p.rack, frame: p.frame, col: p.col }, b: BraceFarEnd = { wall: side }
  const was = findBrace(plan, racks, a, b)
  if (was) return { plan: dropBraces(plan, [was.id]), result: 'removed' }
  const ends = braceEnds(plan, racks, { id, a, b }, size)
  if (!ends) return { plan, result: 'none', reason: `De ese lado no hay una pared a menos de ${BRACE_MAX_SPAN / 1000} m. Tocá una columna (los puntos) o una pared de enfrente.` }
  return { plan: addBrace(plan, a, b, loadTop, id), result: 'added', length: ends.length }
}

/** Hacia qué lado del rack `r` sale el arriostre `br` desde el pórtico `frame` (0 si no toca ese pórtico o ya no vale). */
function braceSideAt(plan: Plan, racks: RackPlacement[], size: RackModuleSize, br: PlanBrace, r: RackPlacement, frame: number): -1 | 0 | 1 {
  const ends = braceEnds(plan, racks, br, size)
  if (!ends) return 0
  const far = br.a.rack === r.id && br.a.frame === frame ? ends.b : isRackEnd(br.b) && br.b.rack === r.id && br.b.frame === frame ? ends.a : null
  if (!far) return 0
  return localOf(r, far).across >= acrossOf(r) + r.depth / 2 ? 1 : -1
}

/** Si en el pórtico `frame` del rack `r` ya hay un arriostre hacia el lado `side` (a un rack, a la pared o a una columna). */
const hasBraceAt = (plan: Plan, racks: RackPlacement[], size: RackModuleSize, r: RackPlacement, frame: number, side: -1 | 1) =>
  (plan.braces ?? []).some((b) => braceSideAt(plan, racks, size, b, r, frame) === side)

/**
 * Reparte arriostres a lo largo del pasillo, como se hace en obra: desde el pórtico `frame` del rack `id`,
 * uno cada `every` pórticos hacia los dos lados hasta las puntas de la fila, cada uno hasta el rack de
 * enfrente del lado `side` (en la columna de cada pórtico que da al pasillo). Los pórticos que ya tienen
 * arriostre de ese lado, o que no tienen rack enfrente, se saltean. `plan` tiene que tener los racks fijos
 * (freezeRacks). Devuelve cuántos puso.
 */
export function spreadBraces(plan: Plan, size: RackModuleSize, id: string, frame: number, side: -1 | 1, every: number, loadTop: (id: string) => number, newId: () => string): { plan: Plan; added: number } {
  const racks = plan.racks ?? []
  const r = racks.find((x) => x.id === id)
  if (!r || every < 1) return { plan, added: 0 }
  let added = 0
  for (let f = frame % every; f <= r.modules; f += every) {
    if (hasBraceAt(plan, plan.racks ?? [], size, r, f, side)) continue
    const t = braceTargets(racks, id, f, size).find((x) => x.side === side)
    if (!t) continue
    plan = addBrace(plan, { rack: id, frame: f, col: side === 1 ? 1 : 0 }, { rack: t.rack, frame: t.frame, col: side === 1 ? 0 : 1 }, loadTop, newId())
    added++
  }
  return { plan, added }
}

/** Reparte arriostres en todos los pasillos del depósito: en cada fila, uno cada `every` pórticos hasta la fila de enfrente. Devuelve cuántos puso. */
export function spreadAllBraces(plan: Plan, size: RackModuleSize, every: number, loadTop: (id: string) => number, newId: () => string): { plan: Plan; added: number } {
  let added = 0
  for (const r of plan.racks ?? []) {
    // cada pasillo una sola vez: desde la fila de arriba/izquierda hacia la de enfrente
    const res = spreadBraces(plan, size, r.id, 0, 1, every, loadTop, newId)
    plan = res.plan; added += res.added
  }
  return { plan, added }
}
