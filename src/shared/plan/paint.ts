/**
 * PINTURA DE PISO: las líneas pintadas del depósito (sendas, pasillos, sectores). Se dibujan punto por
 * punto con un color y un ancho, llenas o punteadas. Acá está la cuenta (sin pantalla): el largo, los
 * trazos de una línea punteada y las tiras que se dibujan sobre el piso en el 3D. Todo en milímetros.
 */
import { nearestSnap, type SnapPoint } from './snap'
import type { PaintStyle, PlanPaint, PlanPoint } from './types'

/** Colores de pintura vial, los de siempre en un depósito. */
export const PAINT_COLORS: { id: string; name: string; hex: string }[] = [
  { id: 'amarillo', name: 'Amarillo', hex: '#f2c230' }, { id: 'blanco', name: 'Blanco', hex: '#ffffff' }, { id: 'rojo', name: 'Rojo', hex: '#c3241f' },
  { id: 'verde', name: 'Verde', hex: '#2e8b57' }, { id: 'azul', name: 'Azul', hex: '#1f5fae' }, { id: 'naranja', name: 'Naranja', hex: '#e8741c' }, { id: 'negro', name: 'Negro', hex: '#22262b' },
]
export const PAINT_WIDTH = { min: 20, max: 3000 }
export const PAINT_DASH = { min: 50, max: 10_000 }
/** Al pasar una línea a punteada: trazos de 50 cm cada 50 cm. */
export const DASH_DEFAULT = { dash: 500, gap: 500 }
export const PAINT_DEFAULTS: PaintStyle = { color: PAINT_COLORS[0].hex, width: 100 }

export const isDashed = (s: PaintStyle) => !!s.dash && !!s.gap

const dist = (a: PlanPoint, b: PlanPoint) => Math.hypot(b.x - a.x, b.y - a.y)
/** Los puntos de la línea, con el primero repetido al final si está cerrada. */
export const paintPath = (p: { points: PlanPoint[]; closed?: boolean }): PlanPoint[] => (p.closed && p.points.length > 2 ? [...p.points, p.points[0]] : p.points)

/** Largo de la línea (mm), de punta a punta. */
export const paintLength = (p: { points: PlanPoint[]; closed?: boolean }) => paintPath(p).reduce((n, q, i, l) => (i ? n + dist(l[i - 1], q) : 0), 0)

/** Dibujo de la línea para el plano (SVG). */
export const paintD = (p: { points: PlanPoint[]; closed?: boolean }) => (p.points.length ? `M${p.points.map((q) => `${q.x} ${q.y}`).join('L')}${p.closed && p.points.length > 2 ? 'Z' : ''}` : '')

/** Los trazos de una línea punteada: cada uno con sus puntos (dobla en las esquinas, como la pintura). */
export function dashPaths(path: PlanPoint[], dash: number, gap: number): PlanPoint[][] {
  if (!(dash > 0) || !(gap > 0)) return path.length > 1 ? [path] : []
  const out: PlanPoint[][] = []
  let on = true, left = dash
  let cur: PlanPoint[] = path.length ? [path[0]] : []
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], L = dist(a, b)
    if (L < 0.01) continue
    let s = 0
    while (L - s > left) {
      s += left
      const q = { x: a.x + ((b.x - a.x) * s) / L, y: a.y + ((b.y - a.y) * s) / L }
      if (on) { cur.push(q); out.push(cur); cur = [] } else cur = [q]
      on = !on
      left = on ? dash : gap
    }
    left -= L - s
    if (on) cur.push(b)
  }
  if (on && cur.length > 1) out.push(cur)
  return out.filter((d) => d.length > 1 && d.some((q, i) => i > 0 && dist(d[i - 1], q) > 0.5))
}

/**
 * Los triángulos (x, y seguidos) de una tira de `width` a lo largo de los puntos, con las esquinas
 * completas. En un ángulo muy cerrado la esquina va cortada, para que no salga una punta larguísima.
 */
export function stripTriangles(path: PlanPoint[], width: number, closed = false, out: number[] = []): number[] {
  const pts = path.filter((q, i) => !i || dist(path[i - 1], q) > 0.5)
  const h = width / 2, n = pts.length - 1
  if (n < 1) return out
  const dir = pts.slice(1).map((q, i) => { const L = dist(pts[i], q); return { x: (q.x - pts[i].x) / L, y: (q.y - pts[i].y) / L } })
  // siempre en el mismo sentido (así todas miran para arriba)
  const tri = (a: PlanPoint, b: PlanPoint, c: PlanPoint) => {
    const k = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
    if (Math.abs(k) < 0.01) return
    if (k > 0) out.push(a.x, a.y, b.x, b.y, c.x, c.y); else out.push(a.x, a.y, c.x, c.y, b.x, b.y)
  }
  const side = (p: PlanPoint, d: PlanPoint, s: number): PlanPoint => ({ x: p.x - d.y * h * s, y: p.y + d.x * h * s })
  /** La esquina entre un tramo y el siguiente: el punto en común de cada costado, o null si el ángulo es muy cerrado. */
  const joint = (p: PlanPoint, a: PlanPoint, b: PlanPoint, len: number) => {
    const c = 1 + a.x * b.x + a.y * b.y
    // c = 2·cos²(mitad del ángulo): el pico mide h/cos; más de 4 veces, o más largo que los tramos, va cortado
    if (c < 0.125 || h * Math.sqrt(2 / c) > Math.max(len, h * 1.5)) return null
    const mx = -(a.y + b.y) / c, my = (a.x + b.x) / c
    return [1, -1].map((s) => ({ x: p.x + mx * h * s, y: p.y + my * h * s }))
  }
  const loop = closed && n > 2 && dist(pts[0], pts[n]) < 0.5
  const joints = pts.map((p, i) => {
    if (i > 0 && i < n) return joint(p, dir[i - 1], dir[i], Math.min(dist(pts[i - 1], p), dist(p, pts[i + 1])))
    return loop ? joint(p, dir[n - 1], dir[0], Math.min(dist(pts[n - 1], pts[n]), dist(pts[0], pts[1]))) : null
  })
  for (let i = 0; i < n; i++) {
    const a = joints[i] ?? [side(pts[i], dir[i], 1), side(pts[i], dir[i], -1)]
    const b = joints[i + 1] ?? [side(pts[i + 1], dir[i], 1), side(pts[i + 1], dir[i], -1)]
    tri(a[0], a[1], b[1]); tri(a[0], b[1], b[0])
    // la esquina cortada: el triángulo que falta del lado de afuera
    const next = i + 1 < n ? dir[i + 1] : loop ? dir[0] : null
    if (next && !joints[i + 1]) {
      const s = dir[i].x * next.y - dir[i].y * next.x > 0 ? -1 : 1
      tri(pts[i + 1], side(pts[i + 1], dir[i], s), side(pts[i + 1], next, s))
    }
  }
  return out
}

/** Todas las tiras de una línea pintada (una sola si va llena; un trazo por vez si va punteada). */
export function paintTriangles(p: PaintStyle & { points: PlanPoint[]; closed?: boolean }): number[] {
  const path = paintPath(p), closed = path.length > p.points.length
  if (!isDashed(p)) return stripTriangles(path, p.width, closed)
  const out: number[] = []
  for (const d of dashPaths(path, p.dash!, p.gap!)) stripTriangles(d, p.width, false, out)
  return out
}

/** El rectángulo que ocupa la pintura, con su ancho. */
export function paintBounds(p: PlanPaint): { x: number; y: number; w: number; h: number } {
  const xs = p.points.map((q) => q.x), ys = p.points.map((q) => q.y), h = p.width / 2
  const x = Math.min(...xs) - h, y = Math.min(...ys) - h
  return { x, y, w: Math.max(...xs) + h - x, h: Math.max(...ys) + h - y }
}

/** Cada cuánto se acomoda la pintura (mm): lo del imán, pero nunca más de 10 cm (de a 1 m no se puede seguir una fila). */
export const paintStep = (step: number) => Math.min(step, 100)

/**
 * El punto que va si se toca en `raw`: el primero (y se cierra), uno de imán (esquinas, puntas, centros)
 * o el de la grilla, derecho con el anterior si está casi alineado o con `straight` (Shift).
 */
export function nextPaintPoint(raw: PlanPoint, draft: PlanPoint[], o: { snaps?: SnapPoint[]; tol: number; step: number; straight?: boolean }): { p: PlanPoint; closes: boolean } {
  const first = draft[0], last = draft[draft.length - 1]
  if (draft.length >= 3 && dist(raw, first) <= o.tol) return { p: first, closes: true }
  const near = o.snaps?.length ? nearestSnap(o.snaps, raw, o.tol) : null
  const p = near ? { x: Math.round(near.x), y: Math.round(near.y) } : { x: Math.round(raw.x / o.step) * o.step, y: Math.round(raw.y / o.step) * o.step }
  if (!last || (near && !o.straight)) return { p, closes: false }
  const dx = Math.abs(p.x - last.x), dy = Math.abs(p.y - last.y)
  const flat = o.straight ? dx >= dy : o.step > 1 && dy < dx * 0.08, up = o.straight ? dx < dy : o.step > 1 && dx < dy * 0.08
  return { p: flat ? { x: p.x, y: last.y } : up ? { x: last.x, y: p.y } : p, closes: false }
}
