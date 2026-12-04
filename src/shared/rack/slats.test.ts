import { describe, expect, it } from 'vitest'
import { calculateRackStructure } from './calculateRackStructure'
import { DEFAULT_CONFIGURATION } from './technicalSpecs'

const base = { ...DEFAULT_CONFIGURATION, height: 6000, levels: 3, floorStorage: true, sections: [] }
const withDeck = (decking: 'tablilla' | 'ranurada', extra: object = {}) =>
  calculateRackStructure({ ...base, accessories: { ...DEFAULT_CONFIGURATION.accessories, decking, ...extra } })

describe('tablillas de chapa (planos de Sistemas de Carga)', () => {
  it('sin cantidad elegida van las que entran a lo ancho del módulo (200 mm por defecto)', () => {
    const s = withDeck('tablilla')
    const mods = s.rows.flatMap((r) => r.modules)
    const expected = mods.reduce((n, mod) => n + mod.levels.filter((l) => l.hasBeam).length * Math.floor(mod.width / 200), 0)
    expect(s.counts.deckSlat200).toBe(expected)
    expect(s.counts.deckSlat150).toBe(0)
    expect(s.materials.find((m) => m.code === 'TABLILLA-200')?.qty).toBe(expected)
  })
  it('la de 150 entra más veces y va en su propia línea', () => {
    const s150 = withDeck('tablilla', { slatWidth: 150 })
    expect(s150.counts.deckSlat150).toBeGreaterThan(withDeck('tablilla').counts.deckSlat200)
    expect(s150.materials.some((m) => m.code === 'TABLILLA-150')).toBe(true)
  })
  it('la ranurada es de 205 y cuenta como piso', () => {
    const s = withDeck('ranurada')
    const mod = s.rows[0].modules[0]
    expect(s.counts.deckSlatRan).toBeGreaterThanOrEqual(Math.floor(mod.width / 205))
    expect(s.counts.deckPanels).toBe(s.counts.deckSlatRan)
    expect(s.materials.find((m) => m.code === 'TABLILLA-RAN')?.name).toContain('205 × 50')
  })
  it('con la cantidad elegida, va esa cantidad', () => {
    const s = withDeck('ranurada', { deckSlats: 4 })
    const planes = s.rows.flatMap((r) => r.modules).reduce((n, mod) => n + mod.levels.filter((l) => l.hasBeam).length, 0)
    expect(s.counts.deckSlatRan).toBe(4 * planes)
  })
  it('un valor de piso desconocido queda sin piso', () => {
    const s = calculateRackStructure({ ...base, accessories: { ...DEFAULT_CONFIGURATION.accessories, decking: 'otra' as never } })
    expect(s.accessories.decking).toBe('none')
  })
})
