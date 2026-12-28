/**
 * RACK PENETRABLE (drive-in): calles en las que entra el autoelevador. No hay vigas que crucen la calle
 * entre pallet y pallet: cada pallet apoya sus dos costados en rieles que corren de punta a punta, sobre
 * ménsulas abulonadas a las columnas.
 *
 * Cómo entra en el motor de siempre: una CALLE es un módulo. `width` es la luz de la calle (entre
 * columnas), los planos de vigas son los niveles de riel y el fondo del rack (`depth`) sale solo de
 * cuántos pallets van uno detrás del otro. En cada línea de columnas van varios pórticos seguidos.
 *
 * Con una entrada (contra una pared, o dos bloques espalda con espalda) sale primero el último que entró
 * (LIFO) y atrás lleva vigas en cada nivel. Con dos entradas se carga por un lado y se saca por el otro
 * (FIFO): atrás queda abierto.
 *
 * Medidas sacadas de las fotos de obra del catálogo de Sistemas de Carga; faltan los planos de fábrica de
 * la ménsula y del riel, así que las cargas no se validan contra una tabla (se avisa).
 */
import { DEFAULT_CONFIGURATION } from './technicalSpecs'
import type { DriveIn, PalletType, RackConfiguration } from './types'

export const DRIVE_IN = {
  deep: { min: 2, max: 30 },
  /** Aire entre un pallet y el que sigue. */
  gap: { min: 0, max: 300, auto: 50 },
  /** Aire a cada lado del pallet en la calle. */
  side: 75,
  minSide: 40,
  maxSide: 150,
  /** Cuánto apoya el pallet sobre cada riel. */
  seat: 80,
  /** Lo que bajan la ménsula y el riel desde donde apoya el pallet. */
  drop: 100,
  /** Entre la carga de arriba y la viga superior. */
  topGap: 75,
  /** Fondo de cada pórtico, y hasta dónde se separan dos seguidos. */
  frame: { min: 500, max: 1500, auto: 1000 },
  frames: { min: 1, max: 40 },
  maxOpening: 1300,
  /** Lo publicado en sistemasdecargas.com.ar/racks-penetrables. */
  maxPalletWeight: 3000,
} as const

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/** Lo elegido para el penetrable, revisado (sin nada = no es penetrable). */
export function sanitizeDriveIn(v: unknown): DriveIn | undefined {
  if (!v || typeof v !== 'object') return undefined
  const d = v as DriveIn, R = DRIVE_IN
  const num = (x: unknown, r: { min: number; max: number }) => (Number.isFinite(x) ? clamp(Math.round(x as number), r.min, r.max) : undefined)
  const gap = num(d.gap, R.gap), frame = num(d.frame, R.frame), frames = num(d.frames, R.frames)
  return {
    deep: num(d.deep, R.deep) ?? 4,
    ...(d.through ? { through: true as const } : {}), ...(d.narrow ? { narrow: true as const } : {}),
    ...(gap !== undefined && gap !== R.gap.auto ? { gap } : {}), ...(frame !== undefined ? { frame } : {}), ...(frames !== undefined ? { frames } : {}),
  }
}

/** El pallet como va en la calle: con el lado largo atravesado (apoya en los dos rieles), salvo que se pida al revés. */
export function driveInPallet(p: PalletType, d: Pick<DriveIn, 'narrow'>): PalletType {
  const long = Math.max(p.front, p.deep), short = Math.min(p.front, p.deep), front = d.narrow ? short : long, deep = d.narrow ? long : short
  return front === p.front && deep === p.deep ? p : { ...p, id: `${p.id}-girado`, front, deep }
}

/** Lo que ocupa cada pallet a lo largo de la calle, con su aire. */
export const palletPitch = (p: PalletType, d: DriveIn): number => driveInPallet(p, d).deep + (d.gap ?? DRIVE_IN.gap.auto)
/** El fondo de todo el rack (mm). */
export const driveInDepth = (p: PalletType, d: DriveIn): number => d.deep * palletPitch(p, d)
/** El ancho de calle que pide el pallet. */
export const laneWidth = (p: PalletType, d: Pick<DriveIn, 'narrow'>): number => driveInPallet(p, d).front + 2 * DRIVE_IN.side

export interface Portico { /** A cuánto del frente empieza (mm). */ at: number; depth: number }
/**
 * Los pórticos de una línea de columnas, uno detrás del otro y repartidos parejos: el primero al ras del
 * frente y el último al ras de atrás.
 */
export function driveInPorticos(depth: number, d: DriveIn): Portico[] {
  const R = DRIVE_IN
  const want = d.frame ?? R.frame.auto
  let n = d.frames ?? Math.max(2, Math.ceil((depth + R.maxOpening) / (want + R.maxOpening)))
  n = clamp(n, 1, Math.max(1, Math.floor(depth / 300)))
  if (n === 1) return [{ at: 0, depth }]
  // si no entran con aire en el medio, se achican: tan hondos como el hueco que queda entre ellos
  const room = depth / (2 * n - 1)
  const f = Math.min(want, d.frame ? Math.floor(depth / n) : (depth - n * want) / (n - 1) < 400 ? Math.floor(room / 50) * 50 || Math.floor(room) : want)
  const step = (depth - f) / (n - 1)
  return Array.from({ length: n }, (_, i) => ({ at: Math.round(i * step), depth: f }))
}

/** Hasta dónde salen la ménsula y el riel desde la columna: lo justo para que el pallet apoye bien. */
export const railReach = (width: number, palletFront: number): number => Math.max(60, Math.round((width - palletFront) / 2) + DRIVE_IN.seat)
/** Lo que queda libre entre los dos rieles de una calle: por ahí pasa el autoelevador. */
export const betweenRails = (width: number, palletFront: number): number => width - 2 * railReach(width, palletFront)

/** Qué parte de la carga de una calle le toca al pórtico que más lleva (el del medio, con medio hueco de cada lado). */
export function frameShare(depth: number, porticos: Portico[]): number {
  if (porticos.length < 2) return 1
  const reach = porticos.map((p, i) => {
    const from = i === 0 ? 0 : (porticos[i - 1].at + porticos[i - 1].depth + p.at) / 2
    const to = i === porticos.length - 1 ? depth : (p.at + p.depth + porticos[i + 1].at) / 2
    return to - from
  })
  return Math.min(1, Math.max(...reach) / depth)
}

/**
 * Pasa un módulo a penetrable con las medidas que pide su pallet. Lo que es sólo del selectivo (pórtico
 * triple, vigas por nivel, pisos) deja de usarse.
 */
export function toDriveIn(c: RackConfiguration, pallet: PalletType): Partial<RackConfiguration> {
  const driveIn: DriveIn = { deep: 5 }
  return {
    driveIn, width: laneWidth(pallet, driveIn), depth: driveInDepth(pallet, driveIn), height: Math.max(c.height, 6000), levels: 3, floorStorage: true,
    triple: undefined, loadKind: undefined, beamElevations: undefined, levelBeamIds: undefined, levelClaws: undefined, levelLoads: undefined, levelWeights: undefined, levelNotes: undefined, palletLoads: undefined,
    frameDefault: undefined, beamId: 'auto', uprightId: 'auto', palletsPerModule: 'auto', accessories: { ...c.accessories, floorGuide: true },
  }
}

/** De vuelta a rack selectivo, con las medidas estándar. */
export function toSelective(c: RackConfiguration): Partial<RackConfiguration> {
  const d = DEFAULT_CONFIGURATION
  return {
    driveIn: undefined, width: d.width, depth: d.depth, levels: d.levels, floorStorage: d.floorStorage, beamElevations: undefined, frameDefault: undefined,
    beamId: 'auto', uprightId: 'auto', accessories: { ...c.accessories, floorGuide: false },
  }
}
