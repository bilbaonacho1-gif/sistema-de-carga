/**
 * PORTONES Y PUERTAS: van sobre una pared del contorno (`edge`) o sobre un tabique (`wall`). Acá está
 * dónde queda cada uno (su centro y hacia dónde corre la pared), en qué pared se pone uno nuevo y
 * los colores de las puertas (los cinco del modelo 3D).
 */
import { edges, edgeHeight, nearestOnEdge, pointOnEdge, tangentOnEdge, type Edge } from './geometry'
import { metros } from '../units'
import type { Plan, PlanDoor, PlanPoint } from './types'

/** Los colores de las puertas, los del modelo 3D ("5 doors"). */
export const DOOR_COLORS: { id: string; name: string; hex: string }[] = [
  { id: 'verde', name: 'Verde', hex: '#1e4d26' },
  { id: 'gris', name: 'Gris', hex: '#9a9a99' },
  { id: 'blanco', name: 'Blanco', hex: '#dcdad9' },
  { id: 'azul', name: 'Azul', hex: '#2b4a6b' },
  { id: 'rojo', name: 'Rojo', hex: '#8a2923' },
]
export const DEFAULT_DOOR_COLOR = DOOR_COLORS[1].hex

/** Medidas con las que arranca cada tipo (mm). */
export const DOOR_DEFAULTS = { porton: { width: 4000, height: 4500 }, puerta: { width: 900, height: 2100 } } as const

export const doorKind = (d: Pick<PlanDoor, 'kind'>): 'porton' | 'puerta' => d.kind ?? 'porton'

/** La pared donde está: una del contorno o un tabique, como tramo recto (o curvo, si es del contorno). */
export function doorEdge(plan: Plan, d: Pick<PlanDoor, 'edge' | 'wall'>): Edge | null {
  if (d.wall) {
    const w = plan.walls.find((x) => x.id === d.wall)
    return w ? { index: -1, a: w.a, b: w.b, sag: 0 } : null
  }
  return edges(plan.outline)[d.edge] ?? null
}

/** Alto y espesor de la pared donde está (en un tabique sin alto, 3 m; sin pasar el de las paredes si hay). */
export function doorWall(plan: Plan, d: Pick<PlanDoor, 'edge' | 'wall'>): { height: number; thickness: number } {
  if (d.wall) {
    const w = plan.walls.find((x) => x.id === d.wall)
    const h = Math.min(plan.wallHeight > 0 ? plan.wallHeight : Infinity, w?.height ?? 3000)
    return { height: w ? h : 0, thickness: w?.thickness ?? plan.wallThickness }
  }
  return { height: edgeHeight(plan, d.edge), thickness: plan.wallThickness }
}

/** Dónde queda: el centro, la tangente de la pared y las dos puntas del vano (mm del plano). */
export function doorSpan(plan: Plan, d: PlanDoor): { c: PlanPoint; t: PlanPoint; a: PlanPoint; b: PlanPoint } | null {
  const e = doorEdge(plan, d)
  if (!e) return null
  const c = pointOnEdge(e, d.t), t = tangentOnEdge(e, d.t)
  return { c, t, a: { x: c.x - t.x * d.width / 2, y: c.y - t.y * d.width / 2 }, b: { x: c.x + t.x * d.width / 2, y: c.y + t.y * d.width / 2 } }
}

/** La pared (del contorno o tabique) más cercana a un punto, con la posición a lo largo; null si ninguna queda a `max` mm. */
export function nearestDoorSpot(plan: Plan, p: PlanPoint, max: number): { edge: number; wall?: string; t: number } | null {
  const cands = [
    ...edges(plan.outline).map((ed) => ({ edge: ed.index, wall: undefined as string | undefined, ...nearestOnEdge(ed, p) })),
    ...plan.walls.map((w) => ({ edge: -1, wall: w.id as string | undefined, ...nearestOnEdge({ index: -1, a: w.a, b: w.b, sag: 0 }, p) })),
  ].sort((a, b) => a.distance - b.distance)
  const best = cands[0]
  return best && best.distance < max ? { edge: best.edge, ...(best.wall ? { wall: best.wall } : {}), t: best.t } : null
}

/** Lo que dice el cartel: el nombre, o el tipo y su ancho. */
export function doorLabel(d: PlanDoor): string {
  const n = d.name?.trim()
  return n ? n.toUpperCase() : `${doorKind(d) === 'puerta' ? 'PUERTA' : 'PORTÓN'} ${metros(d.width)}`
}
