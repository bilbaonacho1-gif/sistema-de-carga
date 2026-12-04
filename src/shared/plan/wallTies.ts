/**
 * Conector regulable a pared (plano «Conector entre racks y a pared regulable»): la chapa de 350 va
 * abulonada a la columna de atrás y llega con su ala hasta la pared. Sólo sirve donde el rack queda
 * de espaldas a una pared (del contorno o un tabique), a menos de WALL_TIE_REACH de ella.
 */
import { outlinePolygon, rayToPolygon } from './geometry'
import type { Plan, PlanPoint, PlanWall, RackPlacement } from './types'
import type { RackStructure } from '../rack/types'

/** Hasta cuánto llega el conector desde la cara de atrás de la columna (mm): 350 − 50 de solape, más la regulación. */
export const WALL_TIE_REACH = 450

/** El rectángulo que ocupa un tabique en el plano. */
function wallPolygon(w: PlanWall): PlanPoint[] {
  const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, l = Math.hypot(dx, dy) || 1
  const nx = (-dy / l) * (w.thickness / 2), ny = (dx / l) * (w.thickness / 2)
  return [{ x: w.a.x + nx, y: w.a.y + ny }, { x: w.b.x + nx, y: w.b.y + ny }, { x: w.b.x - nx, y: w.b.y - ny }, { x: w.a.x - nx, y: w.a.y - ny }]
}

/**
 * Los pórticos de un rack ubicado que quedan contra una pared por atrás (por su `index` en la fila).
 * Un par espalda con espalda no da a la pared con ninguna de sus dos filas.
 */
export function wallTieFrames(plan: Plan, p: RackPlacement, s: RackStructure): number[] {
  if (p.pair || !s.accessories.wallTies || plan.outline.points.length < 3) return []
  const poly = outlinePolygon(plan.outline)
  const half = plan.wallThickness / 2
  const walls = plan.walls.map(wallPolygon)
  // la fila corre a lo largo de +x (o de +y, girada): la espalda queda arriba (o a la derecha)
  const dir = p.orientation === 'x' ? { x: 0, y: -1 } : { x: 1, y: 0 }
  const row = s.rows[0]
  if (!row) return []
  return row.frames.filter((f) => {
    const pt = p.orientation === 'x' ? { x: p.x + f.x, y: p.y } : { x: p.x + p.depth, y: p.y + f.x }
    const toOutline = rayToPolygon(pt, dir, poly)
    let gap = toOutline === null ? Infinity : toOutline - half
    for (const w of walls) { const d = rayToPolygon(pt, dir, w); if (d !== null && d < gap) gap = d }
    return gap <= WALL_TIE_REACH
  }).map((f) => f.index)
}
