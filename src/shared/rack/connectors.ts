/**
 * Los conectores (plano «Conector entre racks y a pared regulable»), con sus medidas y su ubicación
 * editables desde Accesorios → Conectores y arriostres. Sin nada elegido, van como en el plano:
 *  - conector entre racks: el largo es la separación del par espalda con espalda (300), la C mide 110 de
 *    alto y va a 35 % y 70 % del alto del pórtico (más uno arriba si hay conectores superiores);
 *  - conector regulable a pared: chapa de 350 × 130, a 200 del tope de la columna de atrás; también puede
 *    ir en la punta de la fila (la cabecera que queda contra una pared de costado), si se elige.
 */
import { DESIGN_RULES } from './technicalSpecs'
import type { AccessoryConfig, ConnectorsConfig, RowEnd } from './types'

export const CONNECTOR_DEFAULTS = {
  spacer: { length: DESIGN_RULES.backToBackGap, width: 110 },
  wall: { length: 350, width: 130, fromTop: 200 },
} as const

/** Límites de lo que se puede escribir (mm). */
export const CONNECTOR_LIMITS = {
  length: { min: 100, max: 1500 },
  width: { min: 50, max: 400 },
  height: { min: 100, max: DESIGN_RULES.limits.height.max },
  /** Cuántas alturas distintas puede llevar cada conector. */
  maxHeights: 6,
} as const

export const ROW_ENDS: RowEnd[] = ['left', 'right']

const snap50 = (v: number) => Math.round(v / 50) * 50

/** La separación entre las dos filas de un par espalda con espalda: el largo del conector entre racks. */
export const backToBackGapOf = (acc: { connectors?: AccessoryConfig['connectors'] } | undefined) => acc?.connectors?.spacer?.length ?? CONNECTOR_DEFAULTS.spacer.length

/** El conector entre racks: largo, alto y a qué alturas va (mm desde el piso) en un pórtico de `frameHeight`. */
export function spacerSpec(acc: { connectors?: AccessoryConfig['connectors'] } | undefined, frameHeight: number) {
  const s = acc?.connectors?.spacer
  const length = s?.length ?? CONNECTOR_DEFAULTS.spacer.length
  const width = s?.width ?? CONNECTOR_DEFAULTS.spacer.width
  const heights = s?.heights?.length ? s.heights.filter((h) => h + width <= frameHeight) : [0.35, 0.7].map((k) => snap50(frameHeight * k))
  return { length, width, heights, manual: !!s?.heights?.length }
}

/** El conector a pared: largo, alto, hasta dónde llega desde la columna, a qué alturas va en una columna de `columnHeight`, y en qué puntas de la fila. */
export function wallTieSpec(acc: { connectors?: AccessoryConfig['connectors'] } | undefined, columnHeight: number) {
  const w = acc?.connectors?.wall
  const length = w?.length ?? CONNECTOR_DEFAULTS.wall.length
  const width = w?.width ?? CONNECTOR_DEFAULTS.wall.width
  const heights = w?.heights?.length ? w.heights.filter((h) => h + width <= columnHeight + 50) : [Math.max(CONNECTOR_LIMITS.height.min, columnHeight - CONNECTOR_DEFAULTS.wall.fromTop - width)]
  return { length, width, heights, ends: w?.ends ?? [], manual: !!w?.heights?.length, reach: wallTieReach(length) }
}

/** Hasta cuánto llega el conector a pared desde la cara de la columna: el largo menos los 50 de solape, más la regulación de los ojales. */
export const wallTieReach = (length: number) => length - 50 + 150

/** Deja los conectores escritos a mano dentro de los límites (o nada, si no se tocó nada). */
export function sanitizeConnectors(c: unknown): ConnectorsConfig | undefined {
  if (!c || typeof c !== 'object') return undefined
  const src = c as Record<string, unknown>
  const num = (v: unknown, r: { min: number; max: number }, def: number) => (Number.isFinite(v) && Math.round(v as number) !== def ? Math.min(r.max, Math.max(r.min, Math.round(v as number))) : undefined)
  const heights = (v: unknown) => {
    if (!Array.isArray(v)) return undefined
    const hs = [...new Set(v.filter((h) => Number.isFinite(h)).map((h) => Math.min(CONNECTOR_LIMITS.height.max, Math.max(CONNECTOR_LIMITS.height.min, Math.round(h as number)))))].sort((a, b) => a - b)
    return hs.length ? hs.slice(0, CONNECTOR_LIMITS.maxHeights) : undefined
  }
  const part = (p: unknown, def: { length: number; width: number }) => {
    if (!p || typeof p !== 'object') return undefined
    const x = p as Record<string, unknown>
    const out = {
      ...(num(x.length, CONNECTOR_LIMITS.length, def.length) !== undefined ? { length: num(x.length, CONNECTOR_LIMITS.length, def.length) } : {}),
      ...(num(x.width, CONNECTOR_LIMITS.width, def.width) !== undefined ? { width: num(x.width, CONNECTOR_LIMITS.width, def.width) } : {}),
      ...(heights(x.heights) ? { heights: heights(x.heights) } : {}),
    }
    return out
  }
  const spacer = part(src.spacer, CONNECTOR_DEFAULTS.spacer)
  const wallBase = part(src.wall, CONNECTOR_DEFAULTS.wall)
  const endsRaw = (src.wall as Record<string, unknown> | undefined)?.ends
  const ends = Array.isArray(endsRaw) ? ROW_ENDS.filter((e) => endsRaw.includes(e)) : []
  const wall = wallBase || ends.length ? { ...(wallBase ?? {}), ...(ends.length ? { ends } : {}) } : undefined
  const out = { ...(spacer && Object.keys(spacer).length ? { spacer } : {}), ...(wall && Object.keys(wall).length ? { wall } : {}) }
  return Object.keys(out).length ? out : undefined
}
