import { describe, expect, it } from 'vitest'
import { calculateRackStructure } from './calculateRackStructure'
import { backToBackGapOf, sanitizeConnectors, spacerSpec, wallTieSpec } from './connectors'
import { DEFAULT_ACCESSORIES, DEFAULT_CONFIGURATION } from './technicalSpecs'
import type { AccessoryConfig } from './types'
import { buildDepot } from '../plan/depot'
import { rectanglePlan } from '../plan/geometry'
import { DEFAULT_LAYOUT } from '../plan/layout'

const acc = (over: Partial<AccessoryConfig>): AccessoryConfig => ({ ...DEFAULT_ACCESSORIES, ...over })
const base = { ...DEFAULT_CONFIGURATION, height: 4500, levels: 3, positions: 4 }

describe('conectores editables: largo, alto y dónde van', () => {
  it('sin tocar nada, van como en el plano', () => {
    const sp = spacerSpec(DEFAULT_ACCESSORIES, 4500), wt = wallTieSpec(DEFAULT_ACCESSORIES, 4500)
    expect([sp.length, sp.width, sp.heights, sp.manual]).toEqual([300, 110, [1600, 3150], false])
    expect([wt.length, wt.width, wt.heights, wt.ends, wt.reach]).toEqual([350, 130, [4170], [], 450])
  })
  it('el largo del conector entre racks es la separación del par: mueve la fila de atrás y cambia el guardarraíl', () => {
    const a = acc({ guardrails: true, connectors: { spacer: { length: 400, width: 120 } } })
    const s = calculateRackStructure({ ...base, layout: { ...base.layout, rows: 2, backToBack: true }, accessories: a })
    expect(backToBackGapOf(s.accessories)).toBe(400)
    expect(s.rows[1].zFront).toBe(-(2 * base.depth + 400))
    expect(s.materials.find((m) => m.code === 'DIST-ESP')?.name).toBe('Conector entre racks de 400 mm')
    expect(s.materials.find((m) => m.code === 'DIST-ESP')?.detail).toContain('C de 120')
    expect(s.materials.find((m) => m.code === `GUARD-${2 * base.depth + 400}`)?.qty).toBe(2)
  })
  it('las alturas elegidas cuentan: tres alturas son tres por pórtico', () => {
    const a = acc({ connectors: { spacer: { heights: [800, 2000, 3500] } } })
    const s = calculateRackStructure({ ...base, layout: { ...base.layout, rows: 2, backToBack: true }, accessories: a })
    expect(s.counts.spacers).toBe(s.rows[0].frames.length * 3)
    expect(s.materials.find((m) => m.code === 'DIST-ESP')?.detail).toContain('0,8 m, 2 m, 3,5 m')
  })
  it('conector a pared: dos alturas y en las dos puntas de la fila', () => {
    const a = acc({ wallTies: true, connectors: { wall: { length: 500, heights: [2000, 4000], ends: ['left', 'right'] } } })
    const s = calculateRackStructure({ ...base, accessories: a })
    // cada pórtico de espaldas × 2 alturas + 2 puntas × 2 alturas
    expect(s.counts.wallTies).toBe(s.rows[0].frames.length * 2 + 2 * 2)
    expect(wallTieSpec(s.accessories, 4500).reach).toBe(600)
    expect(s.materials.find((m) => m.code === 'CONEC-PARED')?.detail).toContain('500 × 130')
    expect(s.materials.find((m) => m.code === 'CONEC-PARED')?.detail).toContain('las dos puntas')
  })
  it('lo escrito se limpia: lo igual al plano no se guarda, las alturas se ordenan y las puntas sólo valen izquierda o derecha', () => {
    expect(sanitizeConnectors({ spacer: { length: 300, width: 110 }, wall: { ends: [] } })).toBeUndefined()
    expect(sanitizeConnectors({ spacer: { length: 5000, heights: [3000, 1000, 1000, 50] }, wall: { ends: ['right', 'arriba'] } }))
      .toEqual({ spacer: { length: 1500, heights: [100, 1000, 3000] }, wall: { ends: ['right'] } })
    const s = calculateRackStructure({ ...base, accessories: acc({ connectors: { spacer: { length: 300 } } }) })
    expect(s.accessories.connectors).toBeUndefined()
  })
  it('en el depósito, el de la punta va sólo donde la punta queda contra una pared', () => {
    const plan = { ...rectanglePlan(20_000, 10_000), racks: [{ id: 'r1', x: 300, y: 300, orientation: 'x' as const, modules: 2, length: 2700, depth: 1000, pair: false }] }
    const cfg = { ...base, accessories: acc({ wallTies: true, connectors: { wall: { ends: ['left', 'right'] } } }) }
    const d = buildDepot(plan, cfg, DEFAULT_LAYOUT)
    // la fila arranca a 300 de la pared de la izquierda (a 200 del eje de la pared de 200): esa punta sí; la derecha queda lejos
    expect(d.racks[0].wallEnds).toEqual(['left'])
    expect(d.racks[0].wallFrames).toEqual([0, 1, 2])
    expect(d.materials.find((l) => l.code === 'CONEC-PARED')?.qty).toBe(3 + 1)
  })
})
