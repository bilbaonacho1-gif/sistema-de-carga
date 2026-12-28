import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIGURATION } from '../rack/technicalSpecs'
import { buildDepot } from './depot'
import { fillOptions, withOrientations } from './fillOptions'
import { rectanglePlan } from './geometry'
import { autoLayout, DEFAULT_LAYOUT, placementRect, type RackModuleSize } from './layout'
import type { Plan } from './types'

const plan: Plan = { ...rectanglePlan(60_000, 40_000), racks: undefined }
const zones: Plan = { ...plan, rackAreas: [{ id: 'a', name: 'A', x: 0, y: 0, w: 40_000, d: 16_000 }, { id: 'b', name: 'B', x: 44_000, y: 0, w: 14_000, d: 40_000 }] }
const size: RackModuleSize = { width: 2700, depth: 1100, upright: 80, backToBackGap: 200 }

describe('opciones para llenar solo', () => {
  it('varias maneras distintas, de más a menos pallets, y marca la que está puesta', () => {
    const list = fillOptions(plan, DEFAULT_CONFIGURATION, DEFAULT_LAYOUT)
    expect(list.length).toBeGreaterThanOrEqual(6)
    expect(list.map((o) => o.positions)).toEqual(list.map((o) => o.positions).sort((a, b) => b - a))
    expect(list.filter((o) => o.current).map((o) => o.id)).toEqual(['x2'])
  })
  it('lo que muestra es lo que queda al elegirla', () => {
    for (const p of [plan, zones]) for (const o of fillOptions(p, DEFAULT_CONFIGURATION, DEFAULT_LAYOUT)) {
      const d = buildDepot(withOrientations(p, o.areas), DEFAULT_CONFIGURATION, { ...DEFAULT_LAYOUT, ...o.layout })
      expect([d.positions, d.layout.rows, d.layout.modules]).toEqual([o.positions, o.rows, o.modules])
      expect(d.issues).toEqual({})
    }
  })
  it('con varias zonas, cada una para su mejor lado no es peor que todas iguales', () => {
    const list = fillOptions(zones, DEFAULT_CONFIGURATION, DEFAULT_LAYOUT)
    const same = list.filter((o) => ['x2', 'y2'].includes(o.id)).map((o) => o.positions)
    expect(list[0].positions).toBeGreaterThanOrEqual(Math.max(...same))
  })
  it('para una sola zona cuenta sólo lo de esa zona', () => {
    const afuera = { id: 'r', x: 46_000, y: 5000, orientation: 'x' as const, modules: 2, length: 0, depth: 0, pair: false }
    const list = fillOptions({ ...zones, racks: [afuera] }, DEFAULT_CONFIGURATION, DEFAULT_LAYOUT, 'a')
    expect(list.length).toBeGreaterThan(2)
    for (const o of list) for (const p of o.placements) expect(placementRect(p).x + placementRect(p).w).toBeLessThanOrEqual(40_000)
  })
  it('sin lugar para ningún rack no hay opciones', () => {
    expect(fillOptions({ ...rectanglePlan(3000, 3000), racks: undefined }, DEFAULT_CONFIGURATION, DEFAULT_LAYOUT)).toEqual([])
  })
  it('el pasillo del medio deja libre el ancho de un pasillo y no pone racks encima', () => {
    const r = autoLayout(plan, size, { ...DEFAULT_LAYOUT, crossAisle: true }), sin = autoLayout(plan, size, DEFAULT_LAYOUT)
    expect(r.placements.length).toBe(sin.placements.length * 2)
    for (const p of r.placements) { const b = placementRect(p); expect(b.x + b.w <= 28_500 || b.x >= 31_500).toBe(true) }
    // en una zona corta no se parte
    const corta: Plan = { ...plan, rackAreas: [{ id: 'a', name: 'A', x: 0, y: 0, w: 12_000, d: 20_000 }] }
    expect(autoLayout(corta, size, { ...DEFAULT_LAYOUT, crossAisle: true })).toEqual(autoLayout(corta, size, DEFAULT_LAYOUT))
  })
})
