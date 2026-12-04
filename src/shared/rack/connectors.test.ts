import { describe, expect, it } from 'vitest'
import { calculateRackStructure } from './calculateRackStructure'
import { DEFAULT_CONFIGURATION, DESIGN_RULES } from './technicalSpecs'

const base = { ...DEFAULT_CONFIGURATION, height: 4000, levels: 3, positions: 24, sections: [] }
const acc = (a: Partial<typeof DEFAULT_CONFIGURATION.accessories>) => ({ ...DEFAULT_CONFIGURATION.accessories, ...a })

describe('conectores y guardarraíles (planos de Sistemas de Carga)', () => {
  it('la separación estándar entre racks espalda con espalda es de 300', () => {
    expect(DESIGN_RULES.backToBackGap).toBe(300)
  })
  it('guardarraíl de 1000 en la fila simple y de 2300 en el par espalda con espalda', () => {
    const simple = calculateRackStructure({ ...base, accessories: acc({ guardrails: true }) })
    expect(simple.materials.find((m) => m.code === 'GUARD-1000')?.qty).toBe(2)
    const par = calculateRackStructure({ ...base, accessories: acc({ guardrails: true }), layout: { ...base.layout, rows: 3, backToBack: true } })
    expect(par.materials.find((m) => m.code === 'GUARD-2300')?.qty).toBe(2)
    expect(par.materials.find((m) => m.code === 'GUARD-1000')?.qty).toBe(2) // la tercera fila queda sola
  })
  it('conector regulable a pared: uno por pórtico de la fila que da a la pared', () => {
    const s = calculateRackStructure({ ...base, accessories: acc({ wallTies: true }) })
    expect(s.materials.find((m) => m.code === 'CONEC-PARED')?.qty).toBe(s.rows[0].frames.length)
    const pares = calculateRackStructure({ ...base, accessories: acc({ wallTies: true }), layout: { ...base.layout, rows: 2, backToBack: true } })
    expect(pares.materials.find((m) => m.code === 'CONEC-PARED')).toBeUndefined()
  })
  it('el conector entre racks lleva el largo de la separación', () => {
    const s = calculateRackStructure({ ...base, layout: { ...base.layout, rows: 2, backToBack: true } })
    expect(s.materials.find((m) => m.code === 'DIST-ESP')?.name).toBe('Conector entre racks de 300 mm')
  })
})
