import { describe, expect, it } from 'vitest'
import { calculateRackStructure } from './calculateRackStructure'
import { buildMaterials } from './bom'
import { colorName, DEFAULT_ACCESSORIES, DEFAULT_CONFIGURATION } from './technicalSpecs'
import type { AccessoryConfig } from './types'

const withColors = (a: Partial<Record<keyof AccessoryConfig, unknown>>) =>
  calculateRackStructure({ ...DEFAULT_CONFIGURATION, accessories: { ...DEFAULT_ACCESSORIES, ...a } as AccessoryConfig })

describe('un color cualquiera en vigas, columnas y protecciones', () => {
  it('se guarda y sale con su código en la lista de materiales', () => {
    const s = withColors({ beamColor: '#7A3FB0', uprightColor: '#2fa8a0', protectorColor: '#ff7a00' })
    expect([s.accessories.beamColor, s.accessories.uprightColor, s.accessories.protectorColor]).toEqual(['#7a3fb0', '#2fa8a0', '#ff7a00'])
    const text = JSON.stringify(buildMaterials(s))
    expect(text).toContain('color #7a3fb0')
    expect(text).toContain('color #2fa8a0')
  })
  it('lo que no es un color vuelve al de siempre', () => {
    const s = withColors({ beamColor: '#zzz', uprightColor: 'violeta', protectorColor: 7 })
    expect([s.accessories.beamColor, s.accessories.uprightColor, s.accessories.protectorColor]).toEqual(['rojo', 'galvanizado', 'rojo'])
    expect(colorName('azul')).toBe('Azul')
  })
})
