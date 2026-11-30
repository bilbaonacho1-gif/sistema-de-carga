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
