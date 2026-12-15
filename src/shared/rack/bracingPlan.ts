/**
 * CÓMO VAN LAS RIENDAS DEL PÓRTICO (plano «Riendas de pórticos» de Sistemas de Carga):
 *  - una rienda horizontal abajo, a 75 del piso, y otra arriba, a 75 (o la fila de agujeros de abajo) del tope;
 *  - entre las dos, diagonales en zigzag con un paso de 525 de alto cada una (1050 la «V»): el paso no
 *    cambia con la profundidad del pórtico (con 1000 de fondo la diagonal mide 1043 + 30; con 700, 799 + 30);
 *  - desde los 5025 mm de alto lleva doble rienda horizontal en el medio (dos horizontales una fila de
 *    agujeros aparte) para mejorar el revirado: el pórtico queda como dos tramos con su zigzag cada uno;
 *  - los bulones van a 49 mm de cada cara del pórtico (902 entre bulones con 1000 de fondo).
 * Todo en mm, desde el piso.
 */
export const BRACE = { pitch: 525, first: 75, row: 75, doubleFrom: 5025, boltFromFace: 49, overhang: 15 } as const

export interface BracingPlan {
  /** Alturas de las horizontales. */
  horizontals: number[]
  /** Cada diagonal: de la altura `from` a la `to`; `startBack` = arranca en la columna de atrás. */
  diagonals: { from: number; to: number; startBack: boolean }[]
}

/** Las riendas de un pórtico de ese alto según el plano. */
export function bracingPlan(heightMm: number): BracingPlan {
  const { pitch, first, row } = BRACE
  const top = Math.max(first + row, Math.floor((heightMm - first) / row) * row)
  const sections: [number, number][] = []
  if (heightMm < BRACE.doubleFrom) sections.push([first, top])
  else {
    // doble horizontal en el medio: los dos tramos con su zigzag, separados una fila de agujeros
    const n = Math.max(2, Math.floor((top - first - row) / pitch))
    const split = first + Math.floor(n / 2) * pitch
    sections.push([first, split], [split + row, top])
  }
  const horizontals: number[] = []
  const diagonals: BracingPlan['diagonals'] = []
  // el zigzag sigue de tramo en tramo: el de arriba arranca del lado donde terminó el de abajo
  let back = false
  for (const [a, b] of sections) {
    horizontals.push(a, b)
    for (let y = a; y + pitch <= b; y += pitch) { diagonals.push({ from: y, to: y + pitch, startBack: back }); back = !back }
  }
  return { horizontals, diagonals }
}

/** Distancia entre bulones (mm) de un pórtico de esa profundidad. */
export const boltSpan = (depthMm: number) => depthMm - 2 * BRACE.boltFromFace
/** Largo de corte de cada rienda (mm): entre bulones más 15 de cada punta (el «+ 30» del plano). */
export const horizontalLength = (depthMm: number) => Math.round(boltSpan(depthMm)) + 2 * BRACE.overhang
export const diagonalLength = (depthMm: number) => Math.round(Math.hypot(boltSpan(depthMm), BRACE.pitch)) + 2 * BRACE.overhang

/** La fila de agujeros más cercana a esa altura (mm), entre la primera y el tope del pórtico. */
export const braceRow = (heightMm: number, y: number) => {
  const { first, row } = BRACE
  const top = Math.max(first + row, Math.floor((heightMm - first) / row) * row)
  return Math.min(top, Math.max(first, first + Math.round((y - first) / row) * row))
}

/**
 * Los nudos del zigzag (mm, de abajo hacia arriba) como quedan en el pórtico: cada uno en una fila
 * de agujeros, ordenados, sin dos en la misma fila y dentro del pórtico. Sin alturas (o con menos de
 * dos), repartidos parejos entre la primera fila y el tope, con una diagonal entre cada dos.
 */
export function braceNodeHeights(heightMm: number, diagonals: number, nodes?: number[]): number[] {
  const { first, row } = BRACE
  const top = Math.max(first + row, Math.floor((heightMm - first) / row) * row)
  let ys: number[]
  const own = nodes?.filter((v) => Number.isFinite(v)) ?? []
  if (own.length >= 2) ys = own.map((v) => braceRow(heightMm, v)).sort((a, b) => a - b)
  else {
    const n = Math.max(1, diagonals)
    ys = Array.from({ length: n + 1 }, (_, i) => braceRow(heightMm, first + ((top - first) * i) / n))
  }
  // sin dos nudos en la misma fila: el de arriba sube una fila (y si no hay lugar arriba, el de abajo baja)
  for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + row)
  for (let i = ys.length - 1; i >= 0; i--) ys[i] = Math.min(ys[i], top - (ys.length - 1 - i) * row)
  for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + row)
  return ys
}

/**
 * Las riendas de un pórtico a partir de los nudos de su zigzag: una diagonal entre cada dos nudos, salvo
 * donde dos quedan en filas seguidas: ahí van dos horizontales (la doble del plano) y el zigzag sigue
 * del otro lado. Las horizontales de abajo y de arriba van siempre donde dice el plano (a 75 del piso
 * y en la última fila de agujeros), haya o no un nudo ahí.
 */
export function bracingFromNodes(heightMm: number, nodes: number[]): BracingPlan & { nodes: number[] } {
  const { first, row } = BRACE
  const top = Math.max(first + row, Math.floor((heightMm - first) / row) * row)
  const horizontals = new Set<number>([first, top])
  const diagonals: BracingPlan['diagonals'] = []
  let back = false
  for (let i = 0; i + 1 < nodes.length; i++) {
    const from = nodes[i], to = nodes[i + 1]
    if (to - from <= row) { horizontals.add(from); horizontals.add(to); continue }
    diagonals.push({ from, to, startBack: back }); back = !back
  }
  return { nodes, horizontals: [...horizontals].sort((a, b) => a - b), diagonals }
}

/** Los nudos del zigzag del plano (las puntas de cada diagonal). */
export const planNodes = (heightMm: number) => [...new Set(bracingPlan(heightMm).diagonals.flatMap((d) => [d.from, d.to]))].sort((a, b) => a - b)

/**
 * Cómo quedan las riendas de un pórtico: con nudos propios, según ellos; si no, las del plano cuando
 * las cantidades son las del plano, y si no repartidas parejas (las horizontales de más, entre medio).
 */
export function braceLayout(heightMm: number, diagonals?: number, horizontals?: number, nodes?: number[]): BracingPlan & { nodes: number[] } {
  if (nodes && nodes.length >= 2) return bracingFromNodes(heightMm, braceNodeHeights(heightMm, nodes.length - 1, nodes))
  const plan = bracingPlan(heightMm)
  const nd = diagonals ?? plan.diagonals.length, nh = horizontals ?? plan.horizontals.length
  if (nd === plan.diagonals.length && nh === plan.horizontals.length) return { ...plan, nodes: planNodes(heightMm) }
  const ys = braceNodeHeights(heightMm, nd)
  const y0 = ys[0], y1 = ys[ys.length - 1]
  const hs = nh <= 0 ? [] : nh === 1 ? [y0] : Array.from({ length: nh }, (_, i) => braceRow(heightMm, y0 + ((y1 - y0) * i) / (nh - 1)))
  const diag: BracingPlan['diagonals'] = nd <= 0 ? [] : Array.from({ length: nd }, (_, i) => ({ from: ys[i], to: ys[i + 1], startBack: i % 2 === 1 }))
  return { nodes: ys, horizontals: [...new Set(hs)].sort((a, b) => a - b), diagonals: diag }
}

/** Largo de corte de una diagonal que sube `riseMm` entre bulones (mm). */
export const diagonalLengthFor = (depthMm: number, riseMm: number) => Math.round(Math.hypot(boltSpan(depthMm), riseMm)) + 2 * BRACE.overhang
