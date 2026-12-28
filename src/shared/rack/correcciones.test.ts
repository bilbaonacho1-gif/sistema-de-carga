import { describe, expect, it } from 'vitest'
import { calculateRackStructure } from './calculateRackStructure'
import { DEFAULT_CONFIGURATION, DESIGN_RULES } from './technicalSpecs'

const base = { ...DEFAULT_CONFIGURATION, height: 6000, levels: 3, floorStorage: true, sections: [] }

describe('correcciones de Sistemas de Carga', () => {
  it('la malla es una malla grande por nivel (no una por pallet)', () => {
    const s = calculateRackStructure({ ...base, accessories: { ...DEFAULT_CONFIGURATION.accessories, decking: 'mesh' } })
    const planes = s.rows[0].modules[0].levels.filter((l) => l.hasBeam).length
    expect(s.counts.deckMesh).toBe(s.rows.length * s.rows[0].modules.length * planes)
    const w = calculateRackStructure({ ...base, accessories: { ...DEFAULT_CONFIGURATION.accessories, decking: 'wood' } })
    expect(w.counts.deckWood).toBe(s.counts.deckMesh * s.rows[0].modules[0].palletsPerModule)
  })
  it('las columnas se hacen de alturas cada 75: la del módulo, redondeada para arriba', () => {
    const s = calculateRackStructure({ ...base, height: 4000 })
    for (const f of s.rows[0].frames) expect(f.columns).toEqual([4050, 4050])
    const own = calculateRackStructure({ ...base, height: 4000, frameHeights: { 0: 4400 } })
    expect(own.rows[0].frames[0].columns).toEqual([4425, 4425])
    expect(DESIGN_RULES.columnStep).toBe(75)
  })
  it('si un módulo combinado pide una columna más pesado, el pórtico compartido lo toma', () => {
    const light = calculateRackStructure({ ...base, uprightId: 'P80' })
    expect(light.upright.id).toBe('P80')
    const mixed = calculateRackStructure({ ...base, uprightId: 'P80', sections: [{ modules: 1, width: 2300, height: 6000, levels: 3 }, { modules: 1, width: 2300, height: 6000, levels: 3, kind: 'B', spec: { uprightId: 'P120' } }] })
    expect(mixed.upright.id).toBe('P120')
  })
})
