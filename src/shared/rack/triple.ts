/**
 * PÓRTICO TRIPLE: un pórtico con una tercera columna. En vez de dos columnas son tres (adelante, al
 * medio y atrás) y dos tramos de riendas; cada nivel lleva tres vigas y el piso va de punta a punta,
 * apoyado en las tres.
 *
 * `config.depth` es SIEMPRE el fondo total del pórtico, simple o triple (lo que ocupa en el plano, el
 * largo del piso, la cabecera…). Acá se guarda sólo dónde va la columna del medio y para dónde mira.
 *
 * La columna del medio mira para un lado: por la boca (la parte abierta, atrás del frente) le entran las
 * riendas de UN tramo. Las del otro tramo llegan contra su frente y no tienen de dónde agarrarse: ahí
 * va un micro tramo de columna abulonado frente contra frente, uno en cada altura donde llega una rienda.
 *
 * Quién carga qué: las vigas de los costados se llevan lo que hay de su lado; la del medio, la mitad de
 * todo el nivel. Por eso la del medio necesita el doble (lo mismo que un par que llevara el nivel entero).
 */
import { DESIGN_RULES } from './technicalSpecs'
import { driveInPorticos, type Portico } from './driveIn'
import type { BracingPlan } from './bracingPlan'
import type { PalletType, RackConfiguration, TripleFrame } from './types'

/** Lo mínimo que mide cada tramo (mm). */
export const MIN_BAY = 200
/** Lo que mide un micro tramo (mm): dos pasos de ranuras, con el bulón de la rienda en el medio. */
export const STUB_LENGTH = 150
/** Aire entre los dos pallets que van uno detrás del otro (mm). */
const DEEP_GAP = 20

type WithDepth = Pick<RackConfiguration, 'depth' | 'triple' | 'driveIn'>

/** Entre qué medidas puede estar el fondo total: con pórtico triple, el doble que el simple. */
export const depthLimits = (triple: unknown): { min: number; max: number } => {
  const d = DESIGN_RULES.limits.depth
  return triple ? { min: 2 * Math.max(d.min, MIN_BAY), max: 2 * d.max } : d
}

/** Lo elegido para el pórtico triple, revisado (sin nada = pórtico simple). */
export function sanitizeTriple(v: unknown, depth: number, beamExists: (id: string) => boolean): TripleFrame | undefined {
  if (!v || typeof v !== 'object') return undefined
  const t = v as TripleFrame
  const first = Number.isFinite(t.first) ? Math.min(depth - MIN_BAY, Math.max(MIN_BAY, Math.round(t.first as number))) : undefined
  return {
    ...(first !== undefined && first !== Math.round(depth / 2) ? { first } : {}),
    ...(t.middle === 'back' ? { middle: 'back' as const } : {}),
    ...(typeof t.beamId === 'string' && beamExists(t.beamId) ? { beamId: t.beamId } : {}),
  }
}

/** A cuánto del frente va la cara de la columna del medio (mm). */
export const middleAt = (c: WithDepth): number => c.triple?.first ?? Math.round(c.depth / 2)

/**
 * Los tramos con riendas de una línea de columnas, de adelante hacia atrás: el pórtico (uno solo si es
 * simple), los dos tramos del triple, o cada pórtico de un penetrable.
 */
export function tramosOf(c: WithDepth): Portico[] {
  if (c.driveIn) return driveInPorticos(c.depth, c.driveIn)
  return c.triple ? [{ at: 0, depth: middleAt(c) }, { at: middleAt(c), depth: c.depth - middleAt(c) }] : [{ at: 0, depth: c.depth }]
}
/** El fondo de cada tramo, de adelante hacia atrás. */
export const baysOf = (c: WithDepth): number[] => tramosOf(c).map((t) => t.depth)
/** Cuántas columnas lleva cada línea. */
export const columnsPerLine = (c: WithDepth): number => tramosOf(c).length * (c.driveIn ? 2 : 1) + (c.driveIn ? 0 : 1)

/** El mismo pórtico triple con otro fondo total: la columna del medio queda en la misma proporción. */
export function withDepth(c: WithDepth, depth: number): { depth: number; triple?: TripleFrame } {
  if (!c.triple) return { depth }
  return { depth, triple: c.triple.first === undefined ? c.triple : { ...c.triple, first: Math.round((c.triple.first * depth) / c.depth) } }
}

/** Pasa de pórtico simple a triple: se agrega un tramo igual al que había, del otro lado. */
export const toTriple = (c: WithDepth): { depth: number; triple: TripleFrame } => ({ depth: Math.min(depthLimits(true).max, Math.max(depthLimits(true).min, c.depth * 2)), triple: {} })
/** Vuelve a pórtico simple: queda el tramo de adelante. */
export const toSimple = (c: WithDepth): { depth: number; triple: undefined } => ({ depth: middleAt(c), triple: undefined })

/**
 * Cuántas cargas van una detrás de la otra: una por tramo, o una sola si es tan larga que apoya en las
 * vigas de las dos puntas.
 */
export const loadsDeep = (c: WithDepth & Pick<RackConfiguration, 'loadKind'>, pallet: Pick<PalletType, 'deep'>): number =>
  (c.driveIn ? c.driveIn.deep : c.triple && c.loadKind !== 'manual' && pallet.deep < c.depth - 120 ? 2 : 1)

/**
 * El centro de cada carga a lo largo del fondo (mm desde el frente, hacia atrás). Con dos, cada una en el
 * medio de su tramo; si así se pisarían, se corren las dos lo mismo hacia afuera.
 */
export function loadCenters(c: WithDepth, deep: number, palletDeep: number): number[] {
  // penetrable: uno detrás del otro, repartidos en todo el fondo de la calle
  if (c.driveIn) return Array.from({ length: deep }, (_, i) => (c.depth * (i + 0.5)) / deep)
  if (deep === 1) return [c.depth / 2]
  const [a, b] = baysOf(c)
  const push = Math.max(0, (palletDeep + DEEP_GAP - (a + b) / 2) / 2)
  return [a / 2 - push, a + b / 2 + push]
}

/** Qué parte de la carga del nivel le toca al par de vigas de los costados (la del medio lleva el resto). */
export function outerShare(c: WithDepth, deep: number): number {
  if (!c.triple) return 1
  return deep === 2 ? 0.5 : Math.max(...baysOf(c)) / c.depth
}

/** Un micro tramo de columna: de qué altura a qué altura va (mm). */
export interface Stub { from: number; to: number }

/**
 * Los micro tramos del pórtico: uno por cada altura donde una rienda llega a la cara cerrada de la
 * columna del medio. Donde llegan dos seguidas (la doble horizontal), va uno solo más largo.
 */
export function stubsOf(plan: BracingPlan, middle: TripleFrame['middle']): Stub[] {
  // la columna del medio mira adelante: su boca da al tramo de atrás, y el que necesita los micro tramos es
  // el de adelante, donde sus riendas llegan a la columna de atrás del tramo (y al revés si mira atrás)
  const atBack = middle !== 'back'
  const ys = new Set(plan.horizontals)
  for (const d of plan.diagonals) ys.add(d.startBack === atBack ? d.from : d.to)
  const half = STUB_LENGTH / 2
  const out: Stub[] = []
  for (const y of [...ys].sort((a, b) => a - b)) {
    const last = out[out.length - 1]
    if (last && y - half < last.to) last.to = y + half
    else out.push({ from: Math.max(0, y - half), to: y + half })
  }
  return out
}
