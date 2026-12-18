/**
 * ARRIOSTRES SUPERIORES. Un caño (o perfil) arriba de todo que une la columna de un pórtico con la del
 * rack de enfrente, cruzando el pasillo; con una columna del edificio que le quede enfrente; o, si de ese
 * lado el pasillo da contra una pared (del contorno o un tabique), con la pared. Se pone desde un pórtico:
 * el sistema busca el rack que tiene enfrente (de cada lado) y, en él, el pórtico que le queda más
 * derecho; una columna del edificio más cerca que ese rack gana; si no hay rack ni columna, busca la pared.
 */
import { dropBraces } from './edit'
import { frameCenters } from './racks'
import { wallGap } from './wallTies'
import type { PlacedRack } from './depot'
import { placementAngle, type RackModuleSize } from './layout'
import { isColumnEnd, isRackEnd, isWallEnd, type BraceColumnEnd, type BraceFarEnd, type BraceRackEnd, type Plan, type PlanBrace, type PlanColumn, type PlanPoint, type RackPlacement } from './types'

/** Hasta cuánto se cruza con un arriostre (mm): más lejos no hay rack ni pared "enfrente". */
export const BRACE_MAX_GAP = 8000

const startOf = (r: RackPlacement) => (r.orientation === 'x' ? r.x : r.y)
const acrossOf = (r: RackPlacement) => (r.orientation === 'x' ? r.y : r.x)
const alongAt = (r: RackPlacement, size: RackModuleSize, frame: number) => startOf(r) + (frameCenters(r, size)[frame] ?? 0)
const point = (r: RackPlacement, along: number, across: number): PlanPoint => (r.orientation === 'x' ? { x: along, y: across } : { x: across, y: along })
/** Hacia dónde queda el lado `side` de un rack (cruzando el pasillo). */
const acrossDir = (r: RackPlacement, side: -1 | 1): PlanPoint => (r.orientation === 'x' ? { x: 0, y: side } : { x: side, y: 0 })

export interface BraceTarget { rack: string; frame: number; gap: number; side: -1 | 1 }

/** Los racks de enfrente de un pórtico (uno por lado, el más cercano), a no más de `maxGap` de pasillo. */
export function braceTargets(racks: RackPlacement[], id: string, frame: number, size: RackModuleSize, maxGap = BRACE_MAX_GAP): BraceTarget[] {
  const r = racks.find((x) => x.id === id)
  // un rack girado en ángulo no lleva arriostres (no tiene racks "enfrente" en el mismo eje)
  if (!r || frame < 0 || frame > r.modules || placementAngle(r)) return []
  const X = alongAt(r, size, frame)
  const lo = acrossOf(r), hi = lo + r.depth
  const best = new Map<number, BraceTarget>()
  for (const o of racks) {
    if (o.id === id || o.orientation !== r.orientation || placementAngle(o) || X < startOf(o) || X > startOf(o) + o.length) continue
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
  if (!r || frame < 0 || frame > r.modules || placementAngle(r) || plan.outline.points.length < 3) return null
  const from = point(r, alongAt(r, size, frame), side === 1 ? acrossOf(r) + r.depth : acrossOf(r))
  const gap = wallGap(plan, from, acrossDir(r, side))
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

/** Dónde arranca y termina un arriostre en el plano (en el borde de cada rack, del lado del pasillo; o en la cara de la pared). Null si ya no existe alguna de las dos puntas. */
export function braceEnds(plan: Plan, racks: RackPlacement[], br: PlanBrace, size: RackModuleSize): { a: PlanPoint; b: PlanPoint; length: number } | null {
  const ra = racks.find((x) => x.id === br.a.rack)
  if (!ra || br.a.frame > ra.modules || placementAngle(ra)) return null
  if (isColumnEnd(br.b)) {
    const c = plan.columns.find((x) => x.id === (br.b as BraceColumnEnd).column)
    const X = alongAt(ra, size, br.a.frame)
    const gap = c ? columnGap(ra, X, br.b.side, c) : null
    if (gap === null || gap > BRACE_MAX_GAP) return null
    const a = point(ra, X, br.b.side === 1 ? acrossOf(ra) + ra.depth : acrossOf(ra))
    const d = acrossDir(ra, br.b.side)
    return { a, b: { x: a.x + d.x * gap, y: a.y + d.y * gap }, length: gap }
  }
  if (isWallEnd(br.b)) {
    const t = braceWallTarget(plan, racks, ra.id, br.a.frame, size, br.b.wall)
    if (!t) return null
    const a = point(ra, alongAt(ra, size, br.a.frame), br.b.wall === 1 ? acrossOf(ra) + ra.depth : acrossOf(ra))
    const d = acrossDir(ra, br.b.wall)
    return { a, b: { x: a.x + d.x * t.gap, y: a.y + d.y * t.gap }, length: t.gap }
  }
  const rb = racks.find((x) => x.id === (br.b as BraceRackEnd).rack)
  if (!rb || ra.orientation !== rb.orientation || placementAngle(rb) || br.b.frame > rb.modules) return null
  const up = acrossOf(rb) >= acrossOf(ra) + ra.depth
  const ea = up ? acrossOf(ra) + ra.depth : acrossOf(ra), eb = up ? acrossOf(rb) : acrossOf(rb) + rb.depth
  const a = point(ra, alongAt(ra, size, br.a.frame), ea), b = point(rb, alongAt(rb, size, br.b.frame), eb)
  return { a, b, length: Math.round(Math.hypot(b.x - a.x, b.y - a.y)) }
}

/** Alto de la columna más alta de ese pórtico (de cualquier fila del rack), en mm. */
export function frameTop(r: PlacedRack, frame: number): number {
  const cols = r.structure.frames.filter((f) => f.key === frame).flatMap((f) => f.columns)
  return cols.length ? Math.max(...cols) : r.structure.config.height
}

/** Los arriostres que siguen valiendo, con sus puntas, su largo, si van a la pared o a una columna del edificio, y su altura (la columna más baja de las dos, o la del pórtico si va a la pared o a una columna). */
export interface BraceLine { brace: PlanBrace; a: PlanPoint; b: PlanPoint; length: number; height: number; toWall: boolean; toColumn: boolean }
export function braceLines(plan: Plan, racks: PlacedRack[], size: RackModuleSize): BraceLine[] {
  const placements = racks.map((r) => r.placement)
  return (plan.braces ?? []).flatMap((brace): BraceLine[] => {
    const ends = braceEnds(plan, placements, brace, size)
    const ra = racks.find((r) => r.placement.id === brace.a.rack)
    if (!ends || !ra) return []
    if (isWallEnd(brace.b)) return [{ brace, ...ends, height: frameTop(ra, brace.a.frame), toWall: true, toColumn: false }]
    if (isColumnEnd(brace.b)) return [{ brace, ...ends, height: frameTop(ra, brace.a.frame), toWall: false, toColumn: true }]
    const rb = racks.find((r) => r.placement.id === (brace.b as BraceRackEnd).rack)
    if (!rb) return []
    return [{ brace, ...ends, height: Math.min(frameTop(ra, brace.a.frame), frameTop(rb, brace.b.frame)), toWall: false, toColumn: false }]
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

/** De qué lado del rack `r` está el rack `o` (1 = del lado de su frente, -1 = del lado de su espalda). */
const rackSide = (r: RackPlacement, o: RackPlacement): -1 | 1 => (acrossOf(o) >= acrossOf(r) + r.depth ? 1 : -1)

/** Si en el pórtico `frame` del rack `r` ya hay un arriostre hacia el lado `side` (a un rack, a la pared o a una columna). */
function hasBraceAt(plan: Plan, racks: RackPlacement[], r: RackPlacement, frame: number, side: -1 | 1): boolean {
  const sideOf = (other: string) => { const o = racks.find((q) => q.id === other); return o ? rackSide(r, o) : 0 }
  return (plan.braces ?? []).some((b) => (b.a.rack === r.id && b.a.frame === frame && (isWallEnd(b.b) ? b.b.wall === side : isColumnEnd(b.b) ? b.b.side === side : sideOf(b.b.rack) === side))
    || (isRackEnd(b.b) && b.b.rack === r.id && b.b.frame === frame && sideOf(b.a.rack) === side))
}

/**
 * Reparte arriostres a lo largo del pasillo, como se hace en obra: desde el pórtico `frame` del rack `id`,
 * uno cada `every` pórticos hacia los dos lados hasta las puntas de la fila, cada uno hasta el rack de
 * enfrente del lado `side`. Los pórticos que ya tienen arriostre de ese lado, o que no tienen rack
 * enfrente, se saltean. `plan` tiene que tener los racks fijos (freezeRacks). Devuelve cuántos puso.
 */
export function spreadBraces(plan: Plan, size: RackModuleSize, id: string, frame: number, side: -1 | 1, every: number, loadTop: (id: string) => number, newId: () => string): { plan: Plan; added: number } {
  const racks = plan.racks ?? []
  const r = racks.find((x) => x.id === id)
  if (!r || every < 1) return { plan, added: 0 }
  let added = 0
  for (let f = frame % every; f <= r.modules; f += every) {
    if (hasBraceAt(plan, racks, r, f, side)) continue
    const t = braceTargets(racks, id, f, size).find((x) => x.side === side)
    if (!t) continue
    plan = addBrace(plan, { rack: id, frame: f }, { rack: t.rack, frame: t.frame }, loadTop, newId())
    added++
  }
  return { plan, added }
}

/**
 * Herramienta "Arriostre": se toca un rack del lado del pasillo, a la altura del pórtico. Se pone un
 * arriostre desde el pórtico más cercano hasta el rack de enfrente de ese lado (o hasta una columna del
 * edificio que esté más cerca, o hasta la pared si de ese lado no hay rack ni columna) y se suben las
 * columnas; si ahí ya había uno, se saca. `plan` tiene que tener los racks fijos (freezeRacks).
 */
export function toggleBraceAt(plan: Plan, size: RackModuleSize, at: PlanPoint, loadTop: (id: string) => number, newBraceId: string):
  { plan: Plan; result: 'added' | 'removed' | 'none'; reason?: string; toWall?: boolean; toColumn?: boolean } {
  const racks = plan.racks ?? []
  const r = racks.find((q) => { const x0 = q.orientation === 'x' ? q.x : q.y, y0 = acrossOf(q); const al = q.orientation === 'x' ? at.x : at.y, ac = q.orientation === 'x' ? at.y : at.x; return al >= x0 - 100 && al <= x0 + q.length + 100 && ac >= y0 - 100 && ac <= y0 + q.depth + 100 })
  if (!r) return { plan, result: 'none', reason: 'Tocá un rack.' }
  if (placementAngle(r)) return { plan, result: 'none', reason: 'Los arriostres no van en racks girados en ángulo: enderezalo (ángulo 0) para ponerle uno.' }
  const along = r.orientation === 'x' ? at.x : at.y, across = r.orientation === 'x' ? at.y : at.x
  const centers = frameCenters(r, size).map((c) => c + startOf(r))
  const frame = centers.reduce((k, c, i) => (Math.abs(c - along) < Math.abs(centers[k] - along) ? i : k), 0)
  const side: 1 | -1 = across >= acrossOf(r) + r.depth / 2 ? 1 : -1
  const sideOf = (other: string) => { const o = racks.find((q) => q.id === other); return o ? rackSide(r, o) : 0 }
  // si en ese pórtico ya hay un arriostre hacia ese lado (a un rack, a la pared o a una columna), se saca
  const here = (plan.braces ?? []).find((b) => (b.a.rack === r.id && b.a.frame === frame && (isWallEnd(b.b) ? b.b.wall === side : isColumnEnd(b.b) ? b.b.side === side : sideOf(b.b.rack) === side))
    || (isRackEnd(b.b) && b.b.rack === r.id && b.b.frame === frame && sideOf(b.a.rack) === side))
  if (here) return { plan: dropBraces(plan, [here.id]), result: 'removed' }
  const targets = braceTargets(racks, r.id, frame, size)
  const t = targets.find((x) => x.side === side)
  // una columna del edificio entre medio (más cerca que el rack de enfrente) gana
  const c = braceColumnTarget(plan, racks, r.id, frame, size, side)
  if (c && (!t || c.gap < t.gap)) return { plan: addBrace(plan, { rack: r.id, frame }, { column: c.column, side }, loadTop, newBraceId), result: 'added', toColumn: true }
  if (t) return { plan: addBrace(plan, { rack: r.id, frame }, { rack: t.rack, frame: t.frame }, loadTop, newBraceId), result: 'added' }
  const w = braceWallTarget(plan, racks, r.id, frame, size, side)
  if (w) return { plan: addBrace(plan, { rack: r.id, frame }, { wall: side }, loadTop, newBraceId), result: 'added', toWall: true }
  if (targets.length === 1) return { plan: addBrace(plan, { rack: r.id, frame }, { rack: targets[0].rack, frame: targets[0].frame }, loadTop, newBraceId), result: 'added' }
  return { plan, result: 'none', reason: `De ese lado no hay un rack enfrente, ni una columna del edificio, ni una pared a menos de ${BRACE_MAX_GAP / 1000} m.` }
}
