/**
 * ACCESORIOS NIVEL POR NIVEL: el piso, los travesaños y la malla de fondo de cada nivel de vigas.
 * Lo que un nivel no elige es como el resto (lo de "para todos los niveles").
 */
import { VISUAL } from './technicalSpecs'
import type { AccessoryConfig, DeckKind, LevelAccessories } from './types'

export const DECK_KINDS: DeckKind[] = ['none', 'wood', 'mesh', 'steel', 'tablilla', 'ranurada']
/** Cómo se llama cada piso en una frase («lleva piso de …»). */
export const deckName = (d: DeckKind): string =>
  d === 'wood' ? 'madera (entablillado)' : d === 'mesh' ? 'malla' : d === 'tablilla' ? 'tablillas de chapa' : d === 'ranurada' ? 'tablilla ranurada' : d === 'none' ? 'nada' : 'chapa'
/** Ancho de cada tablilla de chapa (mm; 0 = el piso no va en tablillas de medida fija). */
export const slatPieceWidth = (acc: AccessoryConfig, d: DeckKind): number => (d === 'ranurada' ? 205 : d === 'tablilla' ? (acc.slatWidth ?? 200) : 0)
/** Alto del piso sobre la viga (mm): la tablilla de selectivo 30, la ranurada 50. */
export const deckThickness = (d: DeckKind): number => (d === 'tablilla' ? 30 : d === 'ranurada' ? 50 : VISUAL.deck.thickness)

export const levelDecking = (acc: AccessoryConfig, plane: number): AccessoryConfig['decking'] => acc.levels?.[plane]?.decking ?? acc.decking
export const levelSupports = (acc: AccessoryConfig, plane: number): boolean => acc.levels?.[plane]?.palletSupports ?? acc.palletSupports
export const levelBackMesh = (acc: AccessoryConfig, plane: number): boolean => acc.levels?.[plane]?.backMesh ?? acc.backMesh
/** En cuántas piezas va el piso de un nivel en cada módulo (0 = no se eligió: una por pallet). */
export const levelSlats = (acc: AccessoryConfig, plane: number): number => acc.levels?.[plane]?.slats ?? acc.deckSlats ?? 0
export const MAX_SLATS = 40
/**
 * Cuántas piezas de piso lleva un nivel en un módulo de ese ancho: las que se eligieron; si no, las
 * tablillas de chapa que entran a lo ancho, la malla una sola (una malla grande por nivel) y los
 * otros pisos uno por pallet.
 */
export function levelPieces(acc: AccessoryConfig, plane: number, widthMm: number, palletsPerModule: number): number {
  const n = levelSlats(acc, plane)
  if (n) return n
  const d = levelDecking(acc, plane)
  if (d === 'mesh') return 1
  const w = slatPieceWidth(acc, d)
  return w ? Math.max(1, Math.floor(widthMm / w)) : palletsPerModule
}
export const MAX_SUPPORTS = 30
/** Cuántos travesaños se eligieron para un nivel, en cada módulo (0 = no se eligió: dos por pallet). */
export const levelSupportCount = (acc: AccessoryConfig, plane: number): number => acc.levels?.[plane]?.supports ?? acc.supportCount ?? 0
/**
 * Dónde va cada uno de los `n` travesaños de un nivel a lo largo de la viga (0 a 1): donde se los
 * ubicó a mano o, si no, repartidos parejo.
 */
export function supportPositions(acc: AccessoryConfig, plane: number, n: number): number[] {
  const own = acc.levels?.[plane]?.supportPos
  if (own && own.length === n) return own
  return Array.from({ length: n }, (_, i) => (i + 0.5) / n)
}
/** ¿Algún nivel tiene su propia malla de fondo? (si no, va una malla entera por módulo, como siempre) */
export const meshByLevel = (acc: AccessoryConfig) => !!acc.levels?.some((l) => l && typeof l.backMesh === 'boolean')

/** Lo de cada nivel, revisado (sólo valores válidos). */
export function sanitizeLevels(v: unknown): LevelAccessories[] | undefined {
  if (!Array.isArray(v)) return undefined
  const out = v.slice(0, 12).map((x): LevelAccessories => {
    const o = (x && typeof x === 'object' ? x : {}) as LevelAccessories
    return {
      ...(DECK_KINDS.includes(o.decking as DeckKind) ? { decking: o.decking } : {}),
      ...(typeof o.palletSupports === 'boolean' ? { palletSupports: o.palletSupports } : {}),
      ...(typeof o.backMesh === 'boolean' ? { backMesh: o.backMesh } : {}),
      ...(Number.isFinite(o.slats) ? { slats: Math.max(0, Math.min(MAX_SLATS, Math.round(o.slats as number))) } : {}),
      ...(Number.isFinite(o.supports) ? { supports: Math.max(0, Math.min(MAX_SUPPORTS, Math.round(o.supports as number))) } : {}),
      ...(Array.isArray(o.supportPos) && o.supportPos.length <= MAX_SUPPORTS && o.supportPos.every((v) => Number.isFinite(v))
        ? { supportPos: o.supportPos.map((v) => Math.max(0, Math.min(1, Math.round(v * 1000) / 1000))) } : {}),
    }
  })
  return out.some((l) => Object.keys(l).length) ? out : undefined
}

/** Los accesorios con los travesaños de un nivel en esas posiciones (ese nivel queda con esa cantidad). */
export function withSupportPositions<A extends { levels?: LevelAccessories[] }>(acc: A, plane: number, positions: number[]): A {
  const cur = acc.levels ?? []
  const levels = Array.from({ length: Math.max(cur.length, plane + 1) }, (_, i) => ({ ...cur[i] }))
  levels[plane] = { ...levels[plane], supports: positions.length, supportPos: positions }
  return { ...acc, levels }
}

/** En el plano, visto de arriba: en cuántas tablillas va el piso del nivel más alto que lleva piso (0 = entero o sin piso). */
export function topSlats(acc: AccessoryConfig, planes: number): number {
  for (let k = planes - 1; k >= 0; k--) if (levelDecking(acc, k) !== 'none') return levelSlats(acc, k)
  return 0
}
