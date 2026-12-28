/**
 * CARGA DEL PALLET ARMADA CON CAJAS: con la medida de la caja se calcula cuántas entran por capa
 * sobre la tarima (probando la caja derecha y girada), cuántas capas hasta el alto máximo y el peso.
 */
import type { PalletType, RackConfiguration } from './types'

export interface LoadSpec {
  /**
   * 'block': la carga es un bloque. 'boxes': cajas apiladas sobre la tarima. 'manual' (sólo como carga
   * propia de un nivel): ese nivel es un estante de carga manual, sin pallets.
   */
  mode: 'block' | 'boxes' | 'rolls' | 'manual'
  /**
   * Con carga manual (el módulo entero o un nivel): cómo se ve lo que hay en el estante: un bulto,
   * cajas apiladas o rollos. Sin esto, un bulto.
   */
  shape?: LoadShape
  boxW: number
  boxD: number
  boxH: number
  /** Peso de cada caja (kg). */
  boxKg: number
  /** Alto máximo de la carga sobre la tarima (mm). */
  maxHeight: number
  /** Rollos (de tela): diámetro y largo (mm), peso de cada uno (kg), cómo van acostados (sin esto, como entren más) y el color. */
  rollDia?: number
  rollLen?: number
  rollKg?: number
  rollAlong?: 'front' | 'deep'
  rollColor?: string
  /**
   * Altura de la mercadería sobre la tarima (mm), con la carga en bloque. Sin valor, la carga llena lo
   * que deja libre el nivel. Si se elige y no entra, se dibuja igual (en rojo) y se avisa.
   */
  height?: number
  /** Cajas que se sacaron del pallet (número de caja: ver boxNumber). Las de arriba bajan a ocupar el lugar. */
  removed?: number[]
  /** Peso propio de algunas cajas (número de caja → kg). Las demás pesan boxKg. */
  weights?: Record<string, number>
  /** Comentario sobre esta carga (qué es, de quién, cómo se manipula…). Se ve en el 3D del módulo. */
  note?: string
  /** Cuántos pallets lleva ESTE nivel (sólo como carga propia de un nivel): de 1 hasta los que entran en el módulo. */
  pallets?: number
}

/** En el 3D, el "número de caja" con el que se elige la carga entera (el bloque), no una caja. */
export const WHOLE_LOAD = -1

export const DEFAULT_LOAD: LoadSpec = { mode: 'block', boxW: 400, boxD: 300, boxH: 300, boxKg: 12, maxHeight: 1200, rollDia: 300, rollLen: 1500, rollKg: 40 }
/** Cómo se ve una carga: un bloque (bulto), cajas apiladas o rollos acostados. */
export type LoadShape = 'block' | 'boxes' | 'rolls'
export const ROLL_COLORS = [['#7d8fa6', 'Gris azulado'], ['#f1ebdd', 'Crudo'], ['#1f2a44', 'Azul marino'], ['#b23a48', 'Bordó'], ['#3c6e47', 'Verde'], ['#d9a441', 'Mostaza'], ['#2b2b2b', 'Negro'], ['#e6b8c8', 'Rosa']] as const
/** La forma de una carga: en pallets, la del modo; en carga manual, la elegida para el estante (o un bulto). */
export const shapeOf = (load: LoadSpec, manual: boolean): LoadShape => (manual ? load.shape ?? 'block' : load.mode === 'boxes' || load.mode === 'rolls' ? load.mode : 'block')
/** Lo que mide la unidad en alto: la caja o el diámetro del rollo. */
export const unitHeight = (load: LoadSpec, shape: LoadShape) => (shape === 'rolls' ? load.rollDia ?? DEFAULT_LOAD.rollDia! : load.boxH)
/**
 * Dónde apoya la carga de un estante de carga manual (sin tarima): el ancho de un lugar (o el del
 * estante entero menos los bordes) por el fondo del rack menos un poco.
 */
export const shelfArea = (depth: number, front: number, shelfWidth?: number, /** Estantería metálica: se usa casi todo el estante. */ tight = false) => (tight
  ? { front: shelfWidth ? shelfWidth - 40 : front, deep: depth - 20 }
  : { front: shelfWidth ? Math.max(300, shelfWidth - 150) : front, deep: Math.max(300, depth - 60) })
/** Peso de la tarima vacía (madera). */
export const PALLET_TARE = 25

export interface Stack {
  /** Cajas a lo ancho (frente del pallet) y a lo fondo, y si van giradas. */
  cols: number
  rows: number
  rotated: boolean
  perLayer: number
  layers: number
  total: number
  /** Medida de cada caja como queda apoyada (a lo ancho y a lo fondo del pallet). */
  w: number
  d: number
  /** Alto de la carga (mm) y su peso (kg, sin la tarima). */
  height: number
  weight: number
  /** Las cajas que quedan, una por una: su número, su pila (a lo ancho y a lo fondo), a qué altura queda apoyada (0 = sobre la tarima) y cuánto pesa. */
  boxes: StackBox[]
}
export interface StackBox { n: number; col: number; row: number; slot: number; kg: number }

/** Número de una caja dentro del pallet: capa (0 = abajo), y su lugar a lo ancho y a lo fondo. */
export const boxNumber = (s: { cols: number; rows: number }, layer: number, col: number, row: number) => layer * s.cols * s.rows + col * s.rows + row

/** Cómo se apilan las cajas sobre la tarima (sin pasarse del borde ni del alto máximo). */
export function stackBoxes(pallet: { front: number; deep: number }, load: LoadSpec): Stack {
  const fit = (w: number, d: number) => ({ cols: Math.floor(pallet.front / w), rows: Math.floor(pallet.deep / d) })
  const a = fit(load.boxW, load.boxD), b = fit(load.boxD, load.boxW)
  const rotated = b.cols * b.rows > a.cols * a.rows
  const f = rotated ? b : a
  const perLayer = Math.max(0, f.cols * f.rows)
  const layers = load.boxH > 0 ? Math.max(0, Math.floor(load.maxHeight / load.boxH)) : 0
  // caja por caja: las que se sacaron no están y las de arriba bajan; cada una con su peso
  const gone = new Set(load.removed ?? [])
  const boxes: StackBox[] = []
  for (let col = 0; col < f.cols; col++) for (let row = 0; row < f.rows; row++) {
    let slot = 0
    for (let layer = 0; layer < layers; layer++) {
      const n = boxNumber(f, layer, col, row)
      if (gone.has(n)) continue
      const own = load.weights?.[n]
      boxes.push({ n, col, row, slot: slot++, kg: Number.isFinite(own) && (own as number) > 0 ? (own as number) : load.boxKg })
    }
  }
  const tallest = boxes.reduce((m, b) => Math.max(m, b.slot + 1), 0)
  return {
    cols: f.cols, rows: f.rows, rotated, perLayer, layers, total: boxes.length,
    w: rotated ? load.boxD : load.boxW, d: rotated ? load.boxW : load.boxD,
    height: tallest * load.boxH, weight: Math.round(boxes.reduce((n, b) => n + b.kg, 0)),
    boxes,
  }
}

/**
 * ROLLOS ACOSTADOS (tela, alfombra, papel): van a lo largo del frente o del fondo, uno al lado del otro
 * y en capas, como las cajas (en `w` y `d` queda lo que ocupa cada uno a lo ancho y a lo fondo; la
 * capa mide el diámetro). Sin `rollAlong`, se acuestan como entren más.
 */
export function stackRolls(area: { front: number; deep: number }, load: LoadSpec): Stack {
  const dia = Math.max(1, load.rollDia ?? DEFAULT_LOAD.rollDia!), len = Math.max(1, load.rollLen ?? DEFAULT_LOAD.rollLen!), kg = load.rollKg ?? DEFAULT_LOAD.rollKg!
  // a lo largo del frente: la cantidad a lo ancho es por el largo; a lo largo del fondo, por el diámetro.
  // Un rollo más largo que el pallet va igual (uno, sobresaliendo de los dos lados), como en los racks de telas.
  const along = (L: number) => (len <= L ? Math.floor(L / len) : 1)
  const alongFront = { cols: along(area.front), rows: Math.floor(area.deep / dia) }
  const alongDeep = { cols: Math.floor(area.front / dia), rows: along(area.deep) }
  const front = load.rollAlong ? load.rollAlong === 'front' : alongFront.cols * alongFront.rows >= alongDeep.cols * alongDeep.rows
  const f = front ? alongFront : alongDeep
  const perLayer = Math.max(0, f.cols * f.rows)
  const layers = Math.max(0, Math.floor(load.maxHeight / dia))
  const gone = new Set(load.removed ?? [])
  const boxes: StackBox[] = []
  for (let col = 0; col < f.cols; col++) for (let row = 0; row < f.rows; row++) {
    let slot = 0
    for (let layer = 0; layer < layers; layer++) {
      const n = boxNumber(f, layer, col, row)
      if (gone.has(n)) continue
      const own = load.weights?.[n]
      boxes.push({ n, col, row, slot: slot++, kg: Number.isFinite(own) && (own as number) > 0 ? (own as number) : kg })
    }
  }
  const tallest = boxes.reduce((m, b) => Math.max(m, b.slot + 1), 0)
  return {
    cols: f.cols, rows: f.rows, rotated: front, perLayer, layers, total: boxes.length,
    w: front ? len : dia, d: front ? dia : len,
    height: tallest * dia, weight: Math.round(boxes.reduce((n, b) => n + b.kg, 0)),
    boxes,
  }
}
/** Cuánto sobresale el rollo de cada lado (mm; 0 si entra). */
export const rollOverhang = (area: { front: number; deep: number }, load: LoadSpec, s: Stack) => Math.max(0, ((load.rollLen ?? DEFAULT_LOAD.rollLen!) - (s.rotated ? area.front : area.deep)) / 2)
/** Las unidades de una carga según su forma (null = es un bloque). */
export const stackOf = (area: { front: number; deep: number }, load: LoadSpec, shape: LoadShape): Stack | null =>
  shape === 'boxes' ? stackBoxes(area, load) : shape === 'rolls' ? stackRolls(area, load) : null

/** La carga elegida en la configuración (o la de fábrica). */
export const loadOf = (c: RackConfiguration): LoadSpec => ({ ...DEFAULT_LOAD, ...c.load })

/**
 * La carga de los pallets de un plano de vigas (0 = el de más abajo): la propia de ese nivel si la
 * tiene, o la de todo el módulo. Los pallets del piso (plano -1) llevan la de todo el módulo.
 */
export const loadAt = (c: RackConfiguration, plane: number): LoadSpec => {
  const own = plane >= 0 ? c.levelLoads?.[plane] : null
  return own ? { ...DEFAULT_LOAD, ...c.load, ...own } : loadOf(c)
}

export type { PalletType }

/** ¿Ese plano de vigas es un estante de carga manual (sin pallets)? Lo es todo el módulo, o sólo ese nivel. */
export const manualAt = (c: RackConfiguration, plane: number): boolean => c.loadKind === 'manual' || (plane >= 0 && c.levelLoads?.[plane]?.mode === 'manual')

/** Los pallets que van en ese plano de vigas: los propios del nivel (hasta los que entran en el módulo), o los del módulo. Un estante manual lleva uno. */
export function palletsAt(c: RackConfiguration, plane: number, ppm: number): number {
  if (manualAt(c, plane)) return 1
  const own = plane >= 0 ? c.levelLoads?.[plane]?.pallets : undefined
  return Number.isFinite(own) && (own as number) >= 1 ? Math.min(ppm, Math.round(own as number)) : ppm
}

/** La clave de un pallet en `palletLoads`: su plano de vigas (-1 = el piso) y su lugar en el nivel. */
export const palletKey = (plane: number, slot: number) => `${plane}:${slot}`
/** ¿Ese pallet se sacó? (su lugar queda vacío) */
export const palletOff = (c: Pick<RackConfiguration, 'palletLoads'>, plane: number, slot: number): boolean => !!c.palletLoads?.[palletKey(plane, slot)]?.off
/** Lo que pesa UN pallet: lo propio de ese pallet, o lo de su nivel, o lo del módulo. Si se sacó, nada. */
export function palletKg(c: Pick<RackConfiguration, 'palletLoads' | 'levelWeights' | 'palletWeight'>, plane: number, slot: number): number {
  if (palletOff(c, plane, slot)) return 0
  const own = c.palletLoads?.[palletKey(plane, slot)]?.kg
  if (Number.isFinite(own) && (own as number) > 0) return own as number
  return plane >= 0 ? c.levelWeights?.[plane] ?? c.palletWeight : c.palletWeight
}

/**
 * El nombre (o comentario) de UN pallet: el suyo; si no, el de los pallets de su viga; si no, el de
 * todos los pallets del módulo. Vacío si no tiene.
 */
export function palletNote(c: Pick<RackConfiguration, 'palletLoads' | 'levelNotes' | 'levelLoads' | 'load'>, plane: number, slot: number): string {
  const own = c.palletLoads?.[palletKey(plane, slot)]?.note
  if (own) return own
  if (plane >= 0) { const lv = c.levelNotes?.[plane] ?? c.levelLoads?.[plane]?.note; if (lv) return lv }
  return c.load?.note ?? ''
}
