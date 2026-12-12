/**
 * Conector regulable a pared (plano «Conector entre racks y a pared regulable»): la chapa (350 de largo, si
 * no se cambia) va abulonada a la columna y llega con su ala hasta la pared. Sólo sirve donde el rack queda
 * contra una pared (del contorno o un tabique), a menos de lo que alcanza (el largo menos el solape, más la
 * regulación): de espaldas, en la columna de atrás; y, si se eligió, en las puntas de la fila.
 *
 * Cada rack ubicado puede pedirlo o sacarlo desde la barrita del plano (`connectors.wall`), y corregir a
 * mano cuántos lleva (`connectors.wallQty`). Sin eso, va según el módulo (Accesorios → Conectores y arriostres).
 */
import { edgeHeight, outlineSegments, rayToPolygon } from './geometry'
import { placementAngle, placementCenter, rotateAround } from './layout'
import type { Plan, PlanPoint, PlanWall, RackPlacement } from './types'
import type { RackStructure, RowEnd } from '../rack/types'
import { wallTieSpec } from '../rack/connectors'

/** Hasta cuánto llega el conector del plano desde la cara de la columna (mm): 350 − 50 de solape, más la regulación. */
export const WALL_TIE_REACH = 450

/** El rectángulo que ocupa un tabique en el plano. */
function wallPolygon(w: PlanWall): PlanPoint[] {
  const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, l = Math.hypot(dx, dy) || 1
  const nx = (-dy / l) * (w.thickness / 2), ny = (dx / l) * (w.thickness / 2)
  return [{ x: w.a.x + nx, y: w.a.y + ny }, { x: w.b.x + nx, y: w.b.y + ny }, { x: w.b.x - nx, y: w.b.y - ny }, { x: w.a.x - nx, y: w.a.y - ny }]
}

/** Lo que hay desde un punto, en una dirección, hasta la pared más cercana: cuánto falta (mm) y qué alto tiene esa pared ahí. */
export interface WallHit { gap: number; top: number }

/** Un rayo contra un tramo de pared: cuánto hay hasta él, o null si no lo cruza. */
function rayToSegment(p: PlanPoint, dir: PlanPoint, a: PlanPoint, b: PlanPoint): number | null {
  const sx = b.x - a.x, sy = b.y - a.y
  const den = dir.x * sy - dir.y * sx
  if (Math.abs(den) < 1e-9) return null
  const t = ((a.x - p.x) * sy - (a.y - p.y) * sx) / den
  const u = ((a.x - p.x) * dir.y - (a.y - p.y) * dir.x) / den
  return t > 1e-6 && u >= 0 && u <= 1 ? t : null
}

/**
 * La pared más cercana desde un punto del plano en una dirección: el contorno (descontando su espesor,
 * con el alto de esa pared) o un tabique (con el suyo; 3 m si no tiene). Null si no hay ninguna.
 */
export function wallHit(plan: Plan, pt: PlanPoint, dir: PlanPoint): WallHit | null {
  let best: WallHit | null = null
  if (plan.outline.points.length >= 3) {
    const seg = outlineSegments(plan.outline)
    for (let i = 0; i < seg.points.length; i++) {
      const t = rayToSegment(pt, dir, seg.points[i], seg.points[(i + 1) % seg.points.length])
      if (t === null) continue
      const gap = t - plan.wallThickness / 2
      if (!best || gap < best.gap) best = { gap, top: edgeHeight(plan, seg.edgeOf[i]) }
    }
  }
  for (const w of plan.walls) {
    const d = rayToPolygon(pt, dir, wallPolygon(w))
    if (d !== null && (!best || d < best.gap)) best = { gap: d, top: Math.min(plan.wallHeight > 0 ? plan.wallHeight : Infinity, w.height ?? 3000) }
  }
  return best
}

/** Cuánto hay desde un punto del plano, en una dirección, hasta la pared más cercana (el contorno, descontando su espesor, o un tabique). Infinity si no hay ninguna. */
export function wallGap(plan: Plan, pt: PlanPoint, dir: PlanPoint): number {
  return wallHit(plan, pt, dir)?.gap ?? Infinity
}

/** Un punto del rack (en coordenadas del rack derecho) llevado a donde queda con el giro del rack. */
const turned = (p: RackPlacement, pt: PlanPoint): PlanPoint => rotateAround(pt, placementCenter(p), placementAngle(p))
/** Una dirección del rack derecho, girada con el rack. */
const turnedDir = (p: RackPlacement, d: PlanPoint): PlanPoint => rotateAround(d, { x: 0, y: 0 }, placementAngle(p))
/** La espalda del rack: hacia dónde da y dónde queda la de cada pórtico (a `along` mm del principio de la fila). */
export const backDir = (p: RackPlacement) => turnedDir(p, p.orientation === 'x' ? { x: 0, y: -1 } : { x: 1, y: 0 })
export const backAt = (p: RackPlacement, along: number) => turned(p, p.orientation === 'x' ? { x: p.x + along, y: p.y } : { x: p.x + p.depth, y: p.y + along })

/** Si este rack lleva conector a pared: lo que se le pidió en la barrita del plano o, si no, lo del módulo. */
export const wallTiesOn = (p: RackPlacement, s: RackStructure): boolean => p.connectors?.wall ?? !!s.accessories.wallTies

/** La pared que tiene detrás cada pórtico de la fila (por su `index`): cuánto falta y qué alto tiene ahí. Sin pared detrás, no está. */
export function wallBehind(plan: Plan, p: RackPlacement, s: RackStructure): Record<number, WallHit> {
  const out: Record<number, WallHit> = {}
  const row = s.rows[0]
  if (!row || plan.outline.points.length < 3) return out
  const dir = backDir(p)
  for (const f of row.frames) { const h = wallHit(plan, backAt(p, f.x), dir); if (h && h.gap >= 0) out[f.index] = h }
  return out
}

/**
 * Los pórticos de un rack ubicado que llevan conector a pared por atrás (por su `index` en la fila): los
 * que quedan a menos de lo que alcanza el conector. Un par espalda con espalda no da a la pared con ninguna
 * de sus dos filas, salvo que se le pida a ese rack desde la barrita: ahí va en la fila de atrás. Y si se
 * le pidió a un rack y ningún pórtico llega, van en todos igual (el rack está contra la pared aunque el
 * plano no la tenga dibujada ahí).
 */
export function wallTieFrames(plan: Plan, p: RackPlacement, s: RackStructure): number[] {
  const asked = p.connectors?.wall === true
  if (!wallTiesOn(p, s) || (p.pair && !asked) || plan.outline.points.length < 3) return []
  const reach = wallTieSpec(s.accessories, 0).reach
  const row = s.rows[0]
  if (!row) return []
  const behind = wallBehind(plan, p, s)
  const near = row.frames.filter((f) => (behind[f.index]?.gap ?? Infinity) <= reach).map((f) => f.index)
  return near.length || !asked ? near : row.frames.map((f) => f.index)
}

/**
 * Las puntas de un rack ubicado que quedan contra una pared de costado (y se eligió ponerles conector):
 * 'left' es la cabecera del principio de la fila y 'right' la del final.
 */
export function wallTieEnds(plan: Plan, p: RackPlacement, s: RackStructure): RowEnd[] {
  const spec = wallTieSpec(s.accessories, 0)
  if (!wallTiesOn(p, s) || !spec.ends.length || plan.outline.points.length < 3) return []
  const row = s.rows[0]
  if (!row) return []
  const last = row.frames[row.frames.length - 1]
  const along = turnedDir(p, p.orientation === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 })
  const at = (x: number): PlanPoint => turned(p, p.orientation === 'x' ? { x: p.x + x, y: p.y + p.depth / 2 } : { x: p.x + p.depth / 2, y: p.y + x })
  const out: RowEnd[] = []
  if (spec.ends.includes('left') && wallGap(plan, at(0), { x: -along.x, y: -along.y }) <= spec.reach) out.push('left')
  if (spec.ends.includes('right') && last && wallGap(plan, at(last.x), along) <= spec.reach) out.push('right')
  return out
}

/** Cuántos conectores a pared van por columna: uno por cada altura elegida (una, si no se eligió). */
export const wallTiesPerColumn = (s: RackStructure) => Math.max(1, wallTieSpec(s.accessories, Math.max(0, ...s.rows.flatMap((r) => r.frames.map((f) => f.columns[1])))).heights.length)

/**
 * Cuántos conectores a pared lleva un rack ubicado: los que salen solos (uno por pórtico contra la pared
 * y por punta elegida, a cada altura) y los que quedan, si se corrigió la cantidad a mano en la barrita.
 */
export function wallTieQty(plan: Plan, p: RackPlacement, s: RackStructure): { auto: number; qty: number } {
  const auto = (wallTieFrames(plan, p, s).length + wallTieEnds(plan, p, s).length * s.rows.length) * wallTiesPerColumn(s)
  return { auto, qty: wallTiesOn(p, s) ? Math.max(0, p.connectors?.wallQty ?? auto) : 0 }
}

/** Si un rack ubicado lleva conectores entre racks: es un par espalda con espalda y no se los sacó desde la barrita. */
export const spacersOn = (p: RackPlacement): boolean => p.pair && p.connectors?.between !== false

/**
 * Cuántos conectores entre racks lleva un rack ubicado: en un par, los que salen solos (dos por pórtico,
 * o uno por altura elegida) o la cantidad corregida a mano; un rack simple no lleva.
 */
export function spacerQty(p: RackPlacement, s: RackStructure): { auto: number; qty: number } {
  const auto = p.pair ? s.counts.spacers : 0
  return { auto, qty: spacersOn(p) ? Math.max(0, p.connectors?.betweenQty ?? auto) : 0 }
}

/**
 * Cómo le queda el conector a pared a un rack ubicado, para explicarlo en el panel: en qué pórticos va,
 * en qué puntas, a cuánto queda su espalda de la pared más cercana (el pórtico más cercano, mm; Infinity
 * si no hay pared detrás) y hasta cuánto llega el conector.
 */
export function wallTieStatus(plan: Plan, p: RackPlacement, s: RackStructure): { on: boolean; frames: number[]; ends: RowEnd[]; gap: number; reach: number; total: number } {
  const spec = wallTieSpec(s.accessories, 0)
  const row = s.rows[0]
  const gaps = Object.values(wallBehind(plan, p, s)).map((h) => h.gap)
  return { on: wallTiesOn(p, s), frames: wallTieFrames(plan, p, s), ends: wallTieEnds(plan, p, s), gap: gaps.length ? Math.min(...gaps) : Infinity, reach: spec.reach, total: row?.frames.length ?? 0 }
}
