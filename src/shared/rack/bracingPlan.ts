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
