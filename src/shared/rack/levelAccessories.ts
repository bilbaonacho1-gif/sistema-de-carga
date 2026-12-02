/**
 * ACCESORIOS NIVEL POR NIVEL: el piso, los travesaños y la malla de fondo de cada nivel de vigas.
 * Lo que un nivel no elige es como el resto (lo de "para todos los niveles").
 */
import type { AccessoryConfig, LevelAccessories } from './types'

export const levelDecking = (acc: AccessoryConfig, plane: number): AccessoryConfig['decking'] => acc.levels?.[plane]?.decking ?? acc.decking
export const levelSupports = (acc: AccessoryConfig, plane: number): boolean => acc.levels?.[plane]?.palletSupports ?? acc.palletSupports
export const levelBackMesh = (acc: AccessoryConfig, plane: number): boolean => acc.levels?.[plane]?.backMesh ?? acc.backMesh
/** En cuántas piezas va el piso de un nivel en cada módulo (0 = no se eligió: una por pallet). */
export const levelSlats = (acc: AccessoryConfig, plane: number): number => acc.levels?.[plane]?.slats ?? acc.deckSlats ?? 0
export const MAX_SLATS = 40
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
      ...(['none', 'wood', 'mesh', 'steel'].includes(o.decking as string) ? { decking: o.decking } : {}),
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
