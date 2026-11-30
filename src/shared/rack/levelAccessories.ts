/**
 * ACCESORIOS NIVEL POR NIVEL: el piso, los travesaños y la malla de fondo de cada nivel de vigas.
 * Lo que un nivel no elige es como el resto (lo de "para todos los niveles").
 */
import type { AccessoryConfig, LevelAccessories } from './types'

export const levelDecking = (acc: AccessoryConfig, plane: number): AccessoryConfig['decking'] => acc.levels?.[plane]?.decking ?? acc.decking
export const levelSupports = (acc: AccessoryConfig, plane: number): boolean => acc.levels?.[plane]?.palletSupports ?? acc.palletSupports
export const levelBackMesh = (acc: AccessoryConfig, plane: number): boolean => acc.levels?.[plane]?.backMesh ?? acc.backMesh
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
    }
  })
  return out.some((l) => Object.keys(l).length) ? out : undefined
}
