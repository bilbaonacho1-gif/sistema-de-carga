/**
 * SEPARAR SOLO LO ELEGIDO: varios racks (u otras cosas del plano) quedan a la separación que se pide,
 * medida de borde a borde. Lo que está en la misma línea (una fila partida por una columna, por
 * ejemplo) se mueve junto, como una sola.
 */
import { itemsBounds, moveItems } from './selection'
import type { PickItem, PickKind, Plan, RackPlacement } from './types'

export type SpaceAxis = 'x' | 'y'
/** Qué queda quieto al separar: el primero (arriba o a la izquierda), el medio del grupo o el último. */
export type SpaceAnchor = 'primero' | 'medio' | 'ultimo'
export interface SpaceLine { items: PickItem[]; from: number; to: number }

/** Lo que tiene sentido separar (un portón va en su pared; una cota y un arriostre siguen a lo que miden o unen). */
const SPACEABLE: PickKind[] = ['rack', 'column', 'wall', 'zone', 'area', 'aisle', 'text', 'symbol', 'object', 'paint']

/** Lo elegido, agrupado en líneas de arriba a abajo ('y') o de izquierda a derecha ('x'). */
export function spaceLines(plan: Plan, items: PickItem[], racks: RackPlacement[], axis: SpaceAxis): SpaceLine[] {
  const boxes = items.filter((i) => SPACEABLE.includes(i.kind)).flatMap((item) => {
    const b = itemsBounds(plan, [item], racks)
    if (!b) return []
    return [axis === 'y' ? { item, a: b.y, b: b.y + b.h, c: b.x, d: b.x + b.w } : { item, a: b.x, b: b.x + b.w, c: b.y, d: b.y + b.h }]
  }).sort((p, q) => p.a - q.a || p.c - q.c)
  const lines: (typeof boxes)[] = []
  for (const x of boxes) {
    // va en una línea si están a la misma altura (más de la mitad) y no se pisan: uno al lado del otro
    const home = lines.find((l) => l.every((y) => {
      const together = Math.min(x.b, y.b) - Math.max(x.a, y.a) >= Math.min(x.b - x.a, y.b - y.a) / 2
      return together && Math.min(x.d, y.d) - Math.max(x.c, y.c) <= 0
    }))
    if (home) home.push(x); else lines.push([x])
  }
  return lines.map((l) => ({ items: l.map((x) => x.item), from: Math.min(...l.map((x) => x.a)), to: Math.max(...l.map((x) => x.b)) })).sort((p, q) => p.from - q.from || p.to - q.to)
}

/** Las separaciones que hay ahora entre una línea y la siguiente (negativa: se pisan). */
export const lineGaps = (lines: SpaceLine[]) => lines.slice(1).map((l, i) => Math.round(l.from - lines[i].to))

/** Para dónde se separa si no se elige: el pasillo entre las filas, o el lado en que hay más líneas. */
export function bestAxis(plan: Plan, items: PickItem[], racks: RackPlacement[]): SpaceAxis {
  const x = spaceLines(plan, items, racks, 'x').length, y = spaceLines(plan, items, racks, 'y').length
  const ids = new Set(items.filter((i) => i.kind === 'rack').map((i) => i.id)), own = racks.filter((r) => ids.has(r.id))
  if (own.length > 1 && own.length === items.length && own.every((r) => r.orientation === own[0].orientation)) {
    const across: SpaceAxis = own[0].orientation === 'x' ? 'y' : 'x'
    if ((across === 'y' ? y : x) > 1) return across
  }
  return x > y ? 'x' : 'y'
}

/** Mueve cada línea a su lugar nuevo (`starts`: dónde empieza cada una). */
function place(plan: Plan, lines: SpaceLine[], starts: number[], racks: RackPlacement[], axis: SpaceAxis): Plan {
  let p = plan
  lines.forEach((l, i) => {
    const d = Math.round(starts[i] - l.from)
    p = moveItems(p, l.items, axis === 'x' ? d : 0, axis === 'y' ? d : 0, racks)
  })
  return p
}

/** Deja lo elegido con `gap` mm entre una línea y la siguiente. */
export function spaceOut(plan: Plan, items: PickItem[], racks: RackPlacement[], gap: number, axis: SpaceAxis, anchor: SpaceAnchor = 'primero'): Plan {
  const lines = spaceLines(plan, items, racks, axis)
  if (lines.length < 2) return plan
  const first = lines[0].from, end = Math.max(...lines.map((l) => l.to))
  const total = lines.reduce((n, l) => n + l.to - l.from, 0) + gap * (lines.length - 1)
  let at = anchor === 'primero' ? first : anchor === 'ultimo' ? end - total : (first + end - total) / 2
  return place(plan, lines, lines.map((l) => { const s = at; at += l.to - l.from + gap; return s }), racks, axis)
}

/** La separación pareja que entra entre la primera línea y la última, sin moverlas (null si no alcanza el lugar). */
export function evenGap(lines: SpaceLine[]): number | null {
  if (lines.length < 3) return null
  const g = (Math.max(...lines.map((l) => l.to)) - lines[0].from - lines.reduce((n, l) => n + l.to - l.from, 0)) / (lines.length - 1)
  return g >= 0 ? g : null
}
