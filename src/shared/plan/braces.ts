/**
 * ARRIOSTRES SOBRE EL PASILLO. Un caño (o perfil) arriba de todo que une la columna de un pórtico con
 * la del rack de enfrente, cruzando el pasillo. Se pone desde un pórtico: el sistema busca el rack que
 * tiene enfrente (de cada lado) y, en él, el pórtico que le queda más derecho.
 */
import { frameCenters } from './racks'
import type { PlacedRack } from './depot'
import type { RackModuleSize } from './layout'
import type { Plan, PlanBrace, PlanPoint, RackPlacement } from './types'

const startOf = (r: RackPlacement) => (r.orientation === 'x' ? r.x : r.y)
const acrossOf = (r: RackPlacement) => (r.orientation === 'x' ? r.y : r.x)
const alongAt = (r: RackPlacement, size: RackModuleSize, frame: number) => startOf(r) + (frameCenters(r, size)[frame] ?? 0)
const point = (r: RackPlacement, along: number, across: number): PlanPoint => (r.orientation === 'x' ? { x: along, y: across } : { x: across, y: along })

export interface BraceTarget { rack: string; frame: number; gap: number; side: -1 | 1 }

/** Los racks de enfrente de un pórtico (uno por lado, el más cercano), a no más de `maxGap` de pasillo. */
export function braceTargets(racks: RackPlacement[], id: string, frame: number, size: RackModuleSize, maxGap = 8000): BraceTarget[] {
  const r = racks.find((x) => x.id === id)
  if (!r || frame < 0 || frame > r.modules) return []
  const X = alongAt(r, size, frame)
  const lo = acrossOf(r), hi = lo + r.depth
  const best = new Map<number, BraceTarget>()
  for (const o of racks) {
    if (o.id === id || o.orientation !== r.orientation || X < startOf(o) || X > startOf(o) + o.length) continue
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

/** Dónde arranca y termina un arriostre en el plano (en el borde de cada rack, del lado del pasillo). Null si ya no existe alguno de los dos. */
export function braceEnds(racks: RackPlacement[], br: PlanBrace, size: RackModuleSize): { a: PlanPoint; b: PlanPoint; length: number } | null {
  const ra = racks.find((x) => x.id === br.a.rack), rb = racks.find((x) => x.id === br.b.rack)
  if (!ra || !rb || ra.orientation !== rb.orientation || br.a.frame > ra.modules || br.b.frame > rb.modules) return null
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

/** Los arriostres que siguen valiendo, con sus puntas, su largo y su altura (la columna más baja de las dos). */
export function braceLines(plan: Plan, racks: PlacedRack[], size: RackModuleSize): { brace: PlanBrace; a: PlanPoint; b: PlanPoint; length: number; height: number }[] {
  const placements = racks.map((r) => r.placement)
  return (plan.braces ?? []).flatMap((brace) => {
    const ends = braceEnds(placements, brace, size)
    const ra = racks.find((r) => r.placement.id === brace.a.rack), rb = racks.find((r) => r.placement.id === brace.b.rack)
    if (!ends || !ra || !rb) return []
    return [{ brace, ...ends, height: Math.min(frameTop(ra, brace.a.frame), frameTop(rb, brace.b.frame)) }]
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

/** Pone un arriostre entre dos pórticos y sube sus columnas por encima de la carga. `plan` tiene que tener los racks fijos (freezeRacks). */
export function addBrace(plan: Plan, a: { rack: string; frame: number }, b: { rack: string; frame: number }, loadTop: (id: string) => number, id: string): Plan {
  const need = braceHeightFor(Math.max(loadTop(a.rack), loadTop(b.rack)))
  const racks = (plan.racks ?? []).map((q) => (q.id === a.rack ? raiseFrame(q, a.frame, need) : q.id === b.rack ? raiseFrame(q, b.frame, need) : q))
  return { ...plan, racks, braces: [...(plan.braces ?? []), { id, a, b }] }
}

/**
 * Herramienta "Arriostre": se toca un rack del lado del pasillo, a la altura del pórtico. Se pone un
 * arriostre desde el pórtico más cercano hasta el rack de enfrente de ese lado (y se suben las
 * columnas); si ahí ya había uno, se saca. `plan` tiene que tener los racks fijos (freezeRacks).
 */
export function toggleBraceAt(plan: Plan, size: RackModuleSize, at: PlanPoint, loadTop: (id: string) => number, newBraceId: string):
  { plan: Plan; result: 'added' | 'removed' | 'none'; reason?: string } {
  const racks = plan.racks ?? []
  const r = racks.find((q) => { const x0 = q.orientation === 'x' ? q.x : q.y, y0 = acrossOf(q); const al = q.orientation === 'x' ? at.x : at.y, ac = q.orientation === 'x' ? at.y : at.x; return al >= x0 - 100 && al <= x0 + q.length + 100 && ac >= y0 - 100 && ac <= y0 + q.depth + 100 })
  if (!r) return { plan, result: 'none', reason: 'Tocá un rack.' }
  const along = r.orientation === 'x' ? at.x : at.y, across = r.orientation === 'x' ? at.y : at.x
  const centers = frameCenters(r, size).map((c) => c + startOf(r))
  const frame = centers.reduce((k, c, i) => (Math.abs(c - along) < Math.abs(centers[k] - along) ? i : k), 0)
  const side: 1 | -1 = across >= acrossOf(r) + r.depth / 2 ? 1 : -1
  const sideOf = (other: string) => { const o = racks.find((q) => q.id === other); return o && acrossOf(o) >= acrossOf(r) + r.depth ? 1 : -1 }
  // si en ese pórtico ya hay un arriostre hacia ese lado, se saca
  const here = (plan.braces ?? []).find((b) => (b.a.rack === r.id && b.a.frame === frame && sideOf(b.b.rack) === side) || (b.b.rack === r.id && b.b.frame === frame && sideOf(b.a.rack) === side))
  if (here) {
    const braces = (plan.braces ?? []).filter((b) => b.id !== here.id)
    return { plan: { ...plan, braces: braces.length ? braces : undefined }, result: 'removed' }
  }
  const targets = braceTargets(racks, r.id, frame, size)
  const t = targets.find((x) => x.side === side) ?? (targets.length === 1 ? targets[0] : undefined)
  if (!t) return { plan, result: 'none', reason: 'De ese lado no hay un rack enfrente (cruzando un pasillo).' }
  return { plan: addBrace(plan, { rack: r.id, frame }, { rack: t.rack, frame: t.frame }, loadTop, newBraceId), result: 'added' }
}
