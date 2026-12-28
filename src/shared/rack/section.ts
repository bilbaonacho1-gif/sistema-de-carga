/**
 * FORMA DE UNA PIEZA: el corte (la sección) dibujado con puntos, en milímetros. La pieza es esa
 * forma estirada a lo largo: una viga a lo largo del módulo, una columna a lo alto del rack.
 *
 * Coordenadas del corte: x hacia la derecha, y hacia abajo (como en pantalla).
 *  - viga: x = ancho (fondo del rack), y = alto (arriba es y chico).
 *  - columna, visto desde arriba: x = frente, y = fondo (y = 0 es la cara del pasillo).
 *
 * Dos maneras de leer los puntos: "de chapa" (los puntos son la línea de la chapa doblada, con su
 * espesor; puede ser abierta como una C o cerrada como una caja) o "maciza" (los puntos son el
 * contorno, relleno: así entra un perfil dibujado en AutoCAD).
 */
export interface Pt {
  x: number; y: number
  /** Radio de este doblez (mm, por dentro de la chapa). Si no está, el de toda la pieza. */
  r?: number
}
export interface SectionPart {
  points: Pt[]
  /** Radio de los dobleces (mm, por dentro de la chapa). 0 = esquinas vivas. */
  radius?: number
  /** El último punto se une con el primero. */
  closed: boolean
  /** Contorno relleno (si no, chapa doblada con espesor). Sólo con forma cerrada. */
  solid: boolean
  /** Espesor de la chapa (mm). */
  thickness: number
}
/**
 * La forma de una pieza. Puede estar hecha de VARIAS formas (dos chapas, una caja con un refuerzo…):
 * la primera son estos mismos campos y las demás van en `more`, todas en las mismas coordenadas.
 */
export interface SectionShape extends SectionPart {
  more?: SectionPart[]
}

export const SHAPE_LIMITS = { points: 80, size: 320, thickness: { min: 1, max: 12 }, radius: { min: 0, max: 40 }, parts: 8 }
const r1 = (n: number) => Math.round(n * 10) / 10

/** Todas las formas de la pieza, de la primera a la última. */
export function partsOf(s: SectionShape): SectionPart[] {
  const { more, ...main } = s
  return [main, ...(more ?? [])]
}
/** Arma la pieza con sus formas (la primera es la principal). */
export function fromParts(parts: SectionPart[]): SectionShape {
  const [main, ...more] = parts
  return more.length ? { ...main, more } : { ...main }
}
const movePart = <T extends SectionPart>(p: T, f: (q: Pt) => { x: number; y: number }): T => ({ ...p, points: p.points.map((q) => ({ ...q, ...f(q) })) })
/** Corre una forma (dx, dy). */
export const shiftPart = <T extends SectionPart>(p: T, dx: number, dy: number): T => movePart(p, (q) => ({ x: r1(q.x + dx), y: r1(q.y + dy) }))

export function shapeBounds(pts: Pt[]): { x: number; y: number; w: number; h: number } {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** Corre la pieza (con todas sus formas) para que arranque en (0, 0). */
export function normalizeShape(s: SectionShape): SectionShape {
  const parts = partsOf(s)
  const b = shapeBounds(parts.flatMap((p) => p.points))
  return fromParts(parts.map((p) => shiftPart(p, -b.x, -b.y)))
}

/** Una forma con sus valores válidos, sin correrla de lugar (o undefined si no hay con qué). */
function cleanPart(s: Partial<SectionPart> | undefined): SectionPart | undefined {
  if (!s || !Array.isArray(s.points)) return undefined
  const rad = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.min(SHAPE_LIMITS.radius.max, n) : undefined }
  let pts: Pt[] = s.points.map((p) => { const r = rad(p?.r); return { x: Number(p?.x), y: Number(p?.y), ...(r !== undefined && p?.r !== undefined ? { r } : {}) } })
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
  pts = pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 0.05).slice(0, SHAPE_LIMITS.points)
  const closed = !!s.closed && pts.length >= 3
  if (pts.length < 2) return undefined
  const b = shapeBounds(pts)
  if (b.w < 1 && b.h < 1) return undefined
  const t = Number(s.thickness)
  return {
    points: pts, closed, solid: closed && !!s.solid,
    ...(rad(s.radius) ? { radius: rad(s.radius) } : {}),
    thickness: Math.min(SHAPE_LIMITS.thickness.max, Math.max(SHAPE_LIMITS.thickness.min, Number.isFinite(t) && t > 0 ? t : 2.5)),
  }
}

/** Deja una pieza válida (o undefined si no hay con qué): sin puntos repetidos, dentro del tamaño máximo. */
export function sanitizeShape(s: Partial<SectionShape> | undefined): SectionShape | undefined {
  if (!s) return undefined
  const parts = [s, ...(Array.isArray(s.more) ? s.more : [])].map(cleanPart).filter((p): p is SectionPart => !!p).slice(0, SHAPE_LIMITS.parts)
  if (!parts.length) return undefined
  const b = shapeBounds(parts.flatMap((p) => p.points))
  // más grande que lo permitido: se achica entera
  const k = Math.min(1, SHAPE_LIMITS.size / Math.max(b.w, b.h))
  return fromParts(parts.map((p) => movePart(p, (q) => ({ x: r1((q.x - b.x) * k), y: r1((q.y - b.y) * k) }))))
}

/** Estira o achica una forma para que mida w × h, sin moverla de su lugar. */
export function resizeShape<T extends SectionPart>(s: T, w: number, h: number): T {
  const b = shapeBounds(s.points)
  const kx = b.w > 0.01 ? w / b.w : 1, ky = b.h > 0.01 ? h / b.h : 1
  return movePart(s, (p) => ({ x: r1(b.x + (p.x - b.x) * kx), y: r1(b.y + (p.y - b.y) * ky) }))
}

/** Agranda o achica la pieza entera (todas sus formas juntas) `k` veces. */
export function scaleShape(s: SectionShape, k: number): SectionShape {
  return normalizeShape(fromParts(partsOf(s).map((p) => movePart(p, (q) => ({ x: r1(q.x * k), y: r1(q.y * k) })))))
}

/* ------------------------------ Formas para empezar ------------------------------ */

export type PresetId = 'caja' | 'c' | 'u' | 'l' | 'omega' | 'doble-t' | 'macizo'
export const PRESETS: { id: PresetId; name: string }[] = [
  { id: 'caja', name: 'Caja' }, { id: 'c', name: 'C' }, { id: 'u', name: 'U' }, { id: 'l', name: 'L (ángulo)' },
  { id: 'omega', name: 'Omega' }, { id: 'doble-t', name: 'Doble T' }, { id: 'macizo', name: 'Maciza' },
]

export function presetShape(id: PresetId, w: number, h: number, t = 2.5): SectionShape {
  const lip = r1(Math.min(w, h) * 0.2), f = r1(w * 0.22), a = r1(Math.max(t * 1.5, Math.min(w, h) * 0.14))
  const mk = (points: Pt[], closed: boolean, solid = false): SectionShape => ({ points, closed, solid, thickness: t })
  switch (id) {
    case 'caja': return mk([{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }], true)
    case 'c': return mk([{ x: lip, y: h }, { x: 0, y: h }, { x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: w - lip, y: h }], false)
    case 'u': return mk([{ x: 0, y: h }, { x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }], false)
    case 'l': return mk([{ x: 0, y: 0 }, { x: 0, y: h }, { x: w, y: h }], false)
    case 'omega': return mk([{ x: 0, y: h }, { x: f, y: h }, { x: f, y: 0 }, { x: w - f, y: 0 }, { x: w - f, y: h }, { x: w, y: h }], false)
    case 'doble-t': return mk([
      { x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: a }, { x: w / 2 + a / 2, y: a }, { x: w / 2 + a / 2, y: h - a }, { x: w, y: h - a }, { x: w, y: h },
      { x: 0, y: h }, { x: 0, y: h - a }, { x: w / 2 - a / 2, y: h - a }, { x: w / 2 - a / 2, y: a }, { x: 0, y: a },
    ].map((p) => ({ x: r1(p.x), y: r1(p.y) })), true, true)
    case 'macizo': return mk([{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }], true, true)
  }
}

/* ------------------------------ Contorno (para dibujar y para el 3D) ------------------------------ */

/** Corre una línea `d` hacia su izquierda (esquinas en inglete). */
export function offsetLine(pts: Pt[], closed: boolean, d: number): Pt[] {
  const n = pts.length
  const normal = (a: Pt, b: Pt) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: -(b.y - a.y) / l, y: (b.x - a.x) / l } }
  return pts.map((p, i) => {
    const prev = closed ? pts[(i - 1 + n) % n] : pts[i - 1], next = closed ? pts[(i + 1) % n] : pts[i + 1]
    const n1 = prev && normal(prev, p), n2 = next && normal(p, next)
    if (n1 && n2) {
      const mx = n1.x + n2.x, my = n1.y + n2.y, len = Math.hypot(mx, my)
      if (len < 1e-6) return { x: p.x + n1.x * d, y: p.y + n1.y * d }
      const ux = mx / len, uy = my / len
      const k = d / Math.max(0.3, ux * n1.x + uy * n1.y)
      return { x: p.x + ux * k, y: p.y + uy * k }
    }
    const nn = (n1 || n2)!
    return { x: p.x + nn.x * d, y: p.y + nn.y * d }
  })
}

/* ------------------------------ Dobleces ------------------------------ */

const deg = (rad: number) => (rad * 180) / Math.PI
const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y)

/** ¿El punto i es un doblez (tiene un tramo de cada lado)? */
export const isBend = (s: SectionPart, i: number) => s.closed || (i > 0 && i < s.points.length - 1)

/**
 * Ángulo del doblez en el punto i, en grados: 180 = la chapa sigue derecha, 90 = doblez a escuadra.
 * `side` dice para qué lado dobla (1 o -1; 0 si está derecha).
 */
export function bendAt(s: SectionPart, i: number): { angle: number; side: 1 | -1 | 0 } | null {
  if (!isBend(s, i)) return null
  const n = s.points.length, a = s.points[(i - 1 + n) % n], p = s.points[i], b = s.points[(i + 1) % n]
  const ux = p.x - a.x, uy = p.y - a.y, vx = b.x - p.x, vy = b.y - p.y
  const turn = deg(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy))   // cuánto gira: 0 = derecho
  return { angle: Math.round((180 - Math.abs(turn)) * 10) / 10, side: Math.abs(turn) < 0.05 ? 0 : turn > 0 ? 1 : -1 }
}

/**
 * Dobla la chapa en el punto i hasta dejar ese ángulo (180 = derecha), como en una plegadora: el
 * resto de la chapa (los puntos que siguen) gira alrededor del doblez y ningún tramo cambia de largo.
 */
export function setBend<T extends SectionPart>(s: T, i: number, angle: number, side?: 1 | -1): T {
  const cur = bendAt(s, i)
  if (!cur) return s
  const dir = side ?? (cur.side || 1)
  const oldTurn = cur.side * (180 - cur.angle), newTurn = dir * (180 - Math.min(180, Math.max(5, angle)))
  const t = ((newTurn - oldTurn) * Math.PI) / 180, c = Math.cos(t), sn = Math.sin(t), p = s.points[i]
  return {
    ...s, points: s.points.map((q, k) => (k <= i ? q : { ...q, x: r1(p.x + (q.x - p.x) * c - (q.y - p.y) * sn), y: r1(p.y + (q.x - p.x) * sn + (q.y - p.y) * c) })),
  }
}

/** Largo de cada tramo (del punto i al siguiente). */
export function segmentLengths(s: SectionPart): number[] {
  const n = s.points.length
  return Array.from({ length: s.closed ? n : n - 1 }, (_, i) => r1(dist(s.points[i], s.points[(i + 1) % n])))
}

/** Cambia el largo del tramo que sale del punto i: lo que sigue de la chapa se corre con él. */
export function setSegmentLength<T extends SectionPart>(s: T, i: number, length: number): T {
  const n = s.points.length, a = s.points[i], b = s.points[(i + 1) % n], l = dist(a, b)
  if (l < 0.01 || length <= 0) return s
  const dx = ((b.x - a.x) / l) * (length - l), dy = ((b.y - a.y) / l) * (length - l)
  return { ...s, points: s.points.map((q, k) => (k > i ? { ...q, x: r1(q.x + dx), y: r1(q.y + dy) } : q)) }
}

/** Desarrollo de la chapa: la suma de los tramos (el ancho de la chapa antes de doblarla). */
export const developedLength = (s: SectionPart) => Math.round(segmentLengths(s).reduce((a, b) => a + b, 0))

/**
 * La línea de la chapa con los dobleces redondeados: cada esquina con radio se cambia por un arco
 * (el radio se mide por dentro de la chapa; si no entra en los tramos vecinos, se achica).
 */
export function roundedLine(s: SectionPart): Pt[] {
  const n = s.points.length
  const lens = s.points.map((p, i) => dist(p, s.points[(i + 1) % n]))
  const out: Pt[] = []
  s.points.forEach((p, i) => {
    const inner = p.r ?? s.radius ?? 0
    const bend = inner > 0 ? bendAt(s, i) : null
    if (!bend || bend.side === 0) { out.push({ x: p.x, y: p.y }); return }
    const a = s.points[(i - 1 + n) % n], b = s.points[(i + 1) % n]
    const la = lens[(i - 1 + n) % n], lb = lens[i]
    const turn = ((180 - bend.angle) * Math.PI) / 180
    // radio en el eje de la chapa; la distancia del vértice al arranque del arco no pasa de medio tramo
    let R = inner + (s.solid ? 0 : s.thickness / 2)
    let d = R * Math.tan(turn / 2)
    const max = Math.min(la, lb) * 0.48
    if (d > max) { d = max; R = d / Math.tan(turn / 2) }
    if (d < 0.2) { out.push({ x: p.x, y: p.y }); return }
    const ua = { x: (a.x - p.x) / la, y: (a.y - p.y) / la }, ub = { x: (b.x - p.x) / lb, y: (b.y - p.y) / lb }
    const start = { x: p.x + ua.x * d, y: p.y + ua.y * d }
    // centro del arco: sobre la bisectriz, hacia adentro del doblez
    const bx = ua.x + ub.x, by = ua.y + ub.y, bl = Math.hypot(bx, by) || 1
    const h = R / Math.cos(turn / 2)
    const c = { x: p.x + (bx / bl) * h, y: p.y + (by / bl) * h }
    const a0 = Math.atan2(start.y - c.y, start.x - c.x)
    const steps = Math.max(2, Math.ceil(deg(turn) / 15))
    for (let k = 0; k <= steps; k++) {
      const t = a0 + bend.side * turn * (k / steps)
      out.push({ x: c.x + R * Math.cos(t), y: c.y + R * Math.sin(t) })
    }
  })
  return out
}

const area = (pts: Pt[]) => pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + (p.x * q.y - q.x * p.y) }, 0) / 2

export interface Outline { outer: Pt[]; holes: Pt[][] }

/** El contorno de material de UNA forma: un polígono exterior y, si es una caja de chapa, su hueco. */
export function sectionOutline(s: SectionPart): Outline {
  const line = roundedLine(s)
  if (s.closed && s.solid) return { outer: line, holes: [] }
  const a = offsetLine(line, s.closed, s.thickness / 2), b = offsetLine(line, s.closed, -s.thickness / 2)
  if (!s.closed) return { outer: [...a, ...b.reverse()], holes: [] }
  return Math.abs(area(a)) >= Math.abs(area(b)) ? { outer: a, holes: [b] } : { outer: b, holes: [a] }
}

/** El contorno de material de cada forma de la pieza. */
export const sectionOutlines = (s: SectionShape): Outline[] => partsOf(s).map(sectionOutline)

/** El rectángulo que ocupa el material de toda la pieza. */
export const materialBounds = (s: SectionShape) => shapeBounds(sectionOutlines(s).flatMap((o) => o.outer))

/** Ancho y alto totales del material de la pieza (con el espesor de la chapa). */
export function sectionSize(s: SectionShape): { w: number; h: number } {
  const b = materialBounds(s)
  return { w: Math.round(b.w), h: Math.round(b.h) }
}

/* ------------------------------ Cargar un dibujo de AutoCAD (DXF) ------------------------------ */

interface Path { points: Pt[]; closed: boolean }

/** Une tramos sueltos (líneas y arcos) que se tocan por las puntas. */
function chain(segs: Pt[][], tol: number): Path[] {
  const left = segs.map((s) => [...s])
  const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) <= tol
  const out: Path[] = []
  while (left.length) {
    let cur = left.pop()!
    for (let grown = true; grown;) {
      grown = false
      for (let i = 0; i < left.length; i++) {
        const s = left[i], a = cur[0], b = cur[cur.length - 1]
        if (near(b, s[0])) cur = [...cur, ...s.slice(1)]
        else if (near(b, s[s.length - 1])) cur = [...cur, ...[...s].reverse().slice(1)]
        else if (near(a, s[s.length - 1])) cur = [...s, ...cur.slice(1)]
        else if (near(a, s[0])) cur = [...[...s].reverse(), ...cur.slice(1)]
        else continue
        left.splice(i, 1); grown = true; break
      }
    }
    const closed = cur.length > 3 && near(cur[0], cur[cur.length - 1])
    out.push({ points: closed ? cur.slice(0, -1) : cur, closed })
  }
  return out
}

/**
 * Lee el corte de una pieza de un archivo DXF (texto): polilíneas, líneas y arcos. El trazo más
 * grande es la forma principal; si hay más trazos, quedan como otras formas de la misma pieza. Devuelve la forma (cerrada = contorno macizo; abierta = chapa) o null si no hay.
 */
export function shapeFromDxf(text: string): SectionShape | null {
  const lines = text.split(/\r?\n/)
  const pairs: [number, string][] = []
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([parseInt(lines[i].trim(), 10), lines[i + 1].trim()])
  let i = pairs.findIndex((p, k) => p[0] === 2 && p[1] === 'ENTITIES' && pairs[k - 1]?.[1] === 'SECTION')
  if (i < 0) i = 0
  const paths: Path[] = [], segs: Pt[][] = []
  let poly: Path | null = null
  while (i < pairs.length) {
    if (pairs[i][0] !== 0) { i++; continue }
    const type = pairs[i][1]
    if (type === 'ENDSEC' && paths.length + segs.length > 0) break
    const data: [number, string][] = []
    for (i++; i < pairs.length && pairs[i][0] !== 0; i++) data.push(pairs[i])
    const num = (code: number) => { const d = data.find((x) => x[0] === code); return d ? parseFloat(d[1]) : NaN }
    if (type === 'LWPOLYLINE') {
      const xs = data.filter((d) => d[0] === 10).map((d) => parseFloat(d[1])), ys = data.filter((d) => d[0] === 20).map((d) => parseFloat(d[1]))
      const pts = xs.map((x, k) => ({ x, y: ys[k] })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
      if (pts.length >= 2) paths.push({ points: pts, closed: (num(70) & 1) === 1 })
    } else if (type === 'POLYLINE') poly = { points: [], closed: (num(70) & 1) === 1 }
    else if (type === 'VERTEX' && poly) { const p = { x: num(10), y: num(20) }; if (Number.isFinite(p.x) && Number.isFinite(p.y)) poly.points.push(p) }
    else if (type === 'SEQEND' && poly) { if (poly.points.length >= 2) paths.push(poly); poly = null }
    else if (type === 'LINE') {
      const a = { x: num(10), y: num(20) }, b = { x: num(11), y: num(21) }
      if ([a.x, a.y, b.x, b.y].every(Number.isFinite)) segs.push([a, b])
    } else if (type === 'ARC') {
      const c = { x: num(10), y: num(20) }, r = num(40)
      let a0 = num(50), a1 = num(51)
      if ([c.x, c.y, r, a0, a1].every(Number.isFinite)) {
        if (a1 < a0) a1 += 360
        const n = Math.max(2, Math.ceil((a1 - a0) / 30))
        segs.push(Array.from({ length: n + 1 }, (_, k) => { const t = ((a0 + ((a1 - a0) * k) / n) * Math.PI) / 180; return { x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) } }))
      }
    }
  }
  if (segs.length) {
    const all = segs.flat()
    const b = shapeBounds(all)
    paths.push(...chain(segs, Math.max(b.w, b.h) * 0.002 + 1e-6))
  }
  if (!paths.length) return null
  const size = (p: Path) => { const b = shapeBounds(p.points); return b.w * b.h + (b.w + b.h) }
  // el trazo más grande es la forma principal; los demás (si no son migas) van como formas aparte
  const sorted = [...paths].sort((a, b) => size(b) - size(a))
  const bb = shapeBounds(sorted[0].points), min = Math.max(bb.w, bb.h) * 0.04
  const keep = sorted.filter((p, i) => { const b = shapeBounds(p.points); return i === 0 || Math.max(b.w, b.h) >= min }).slice(0, SHAPE_LIMITS.parts)
  const part = (p: Path): SectionPart => {
    let pts = p.points
    // demasiados puntos (curvas): se toma uno cada tantos
    if (pts.length > SHAPE_LIMITS.points) { const step = pts.length / SHAPE_LIMITS.points; pts = Array.from({ length: SHAPE_LIMITS.points }, (_, k) => pts[Math.floor(k * step)]) }
    // en AutoCAD la y va hacia arriba: se da vuelta
    return { points: pts.map((q) => ({ x: q.x, y: -q.y })), closed: p.closed, solid: p.closed, thickness: 2.5 }
  }
  return sanitizeShape(fromParts(keep.map(part))) ?? null
}
