/**
 * Conector regulable a pared (plano «Conector entre racks y a pared regulable»): la chapa (350 de largo, si
 * no se cambia) va abulonada a la columna y llega con su ala hasta la pared. Sólo sirve donde el rack queda
 * contra una pared (del contorno o un tabique), a menos de lo que alcanza (el largo menos el solape, más la
 * regulación): de espaldas, en la columna de atrás; y, si se eligió, en las puntas de la fila.
 */
import { outlinePolygon, rayToPolygon } from './geometry'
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

/** Cuánto hay desde un punto del plano, en una dirección, hasta la pared más cercana (el contorno, descontando su espesor, o un tabique). Infinity si no hay ninguna. */
export function wallGap(plan: Plan, pt: PlanPoint, dir: PlanPoint): number {
  const poly = outlinePolygon(plan.outline)
  const toOutline = rayToPolygon(pt, dir, poly)
  let gap = toOutline === null ? Infinity : toOutline - plan.wallThickness / 2
  for (const w of plan.walls) { const d = rayToPolygon(pt, dir, wallPolygon(w)); if (d !== null && d < gap) gap = d }
  return gap
}

/**
 * Los pórticos de un rack ubicado que quedan contra una pared por atrás (por su `index` en la fila).
 * Un par espalda con espalda no da a la pared con ninguna de sus dos filas.
 */
/** Un punto del rack (en coordenadas del rack derecho) llevado a donde queda con el giro del rack. */
const turned = (p: RackPlacement, pt: PlanPoint): PlanPoint => rotateAround(pt, placementCenter(p), placementAngle(p))
/** Una dirección del rack derecho, girada con el rack. */
const turnedDir = (p: RackPlacement, d: PlanPoint): PlanPoint => rotateAround(d, { x: 0, y: 0 }, placementAngle(p))
/** La espalda del rack: hacia dónde da y dónde queda la de cada pórtico (a `along` mm del principio de la fila). */
const backDir = (p: RackPlacement) => turnedDir(p, p.orientation === 'x' ? { x: 0, y: -1 } : { x: 1, y: 0 })
const backAt = (p: RackPlacement, along: number) => turned(p, p.orientation === 'x' ? { x: p.x + along, y: p.y } : { x: p.x + p.depth, y: p.y + along })

export function wallTieFrames(plan: Plan, p: RackPlacement, s: RackStructure): number[] {
  if (p.pair || !s.accessories.wallTies || plan.outline.points.length < 3) return []
  const reach = wallTieSpec(s.accessories, 0).reach
  // la fila corre a lo largo de +x (o de +y, girada): la espalda queda arriba (o a la derecha); con ángulo, todo gira
  const dir = backDir(p)
  const row = s.rows[0]
  if (!row) return []
  return row.frames.filter((f) => wallGap(plan, backAt(p, f.x), dir) <= reach).map((f) => f.index)
}

/**
 * Las puntas de un rack ubicado que quedan contra una pared de costado (y se eligió ponerles conector):
 * 'left' es la cabecera del principio de la fila y 'right' la del final.
 */
export function wallTieEnds(plan: Plan, p: RackPlacement, s: RackStructure): RowEnd[] {
  const spec = wallTieSpec(s.accessories, 0)
  if (!s.accessories.wallTies || !spec.ends.length || plan.outline.points.length < 3) return []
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

/**
 * Cómo le queda el conector a pared a un rack ubicado, para explicarlo en el panel: en qué pórticos va,
 * en qué puntas, a cuánto queda su espalda de la pared más cercana (el pórtico más cercano, mm; Infinity
 * si no hay pared detrás) y hasta cuánto llega el conector.
 */
export function wallTieStatus(plan: Plan, p: RackPlacement, s: RackStructure): { frames: number[]; ends: RowEnd[]; gap: number; reach: number; total: number } {
  const spec = wallTieSpec(s.accessories, 0)
  const row = s.rows[0]
  const dir = backDir(p)
  const gaps = row && plan.outline.points.length >= 3 ? row.frames.map((f) => wallGap(plan, backAt(p, f.x), dir)) : []
  return { frames: wallTieFrames(plan, p, s), ends: wallTieEnds(plan, p, s), gap: gaps.length ? Math.min(...gaps) : Infinity, reach: spec.reach, total: row?.frames.length ?? 0 }
}
