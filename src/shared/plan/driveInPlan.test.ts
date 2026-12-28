import { describe, expect, it } from 'vitest'
import { activeModuleId, addProduct, asProduct, fitLane, moduleList, productOf } from '../rack/modules'
import { DEFAULT_CONFIGURATION } from '../rack/technicalSpecs'
import type { RackConfiguration } from '../rack/types'
import { depotBreakdown } from './breakdown'
import { buildDepot, depotProducts, moduleSize } from './depot'
import { rectanglePlan } from './geometry'
import { autoLayout, DEFAULT_LAYOUT, placementAngle, placementRect } from './layout'
import { fitPlacement, joinRacks, rowBands } from './racks'
import type { Plan } from './types'

const lane = asProduct(DEFAULT_CONFIGURATION, 'penetrable')
const through: RackConfiguration = { ...lane, driveIn: { ...lane.driveIn!, through: true } }
const plan = rectanglePlan(40_000, 45_000)
const name = () => ({ id: 'A', name: 'A' })

/** Lo libre delante de cada boca de calle: hasta otro rack o hasta la pared. */
function mouths(c: RackConfiguration, orientation: 'x' | 'y') {
  const size = moduleSize(c).size, { placements } = autoLayout(plan, size, { ...DEFAULT_LAYOUT, orientation })
  expect(placements.length).toBeGreaterThan(0)
  const wall = orientation === 'x' ? 45_000 : 40_000
  const span = (p: (typeof placements)[number]) => { const r = placementRect(p); return orientation === 'x' ? [r.y, r.y + r.h] : [r.x, r.x + r.w] }
  return placements.flatMap((p) => {
    const [a] = span(p), D = size.depth, turned = placementAngle(p) === 180
    return rowBands(p, size).flatMap((b) => {
      const flip = (z: number) => (turned ? p.depth - b.at(z) : b.at(z))
      return (size.lane!.through ? [[0, D], [D, 0]] : [[0, D]]).map(([mouth, end]) => {
        const at = a + flip(mouth), dir = Math.sign(flip(mouth) - flip(end))
        const others = placements.filter((q) => q !== p).map(span).flat().concat(0, wall)
        return Math.min(...others.map((v) => (v - at) * dir).filter((v) => v >= -1))
      })
    })
  })
}

describe('penetrable en el depósito', () => {
  it('cada calle da a un pasillo, en las dos orientaciones', () => {
    for (const c of [lane, through]) for (const o of ['x', 'y'] as const) for (const free of mouths(c, o)) expect(free).toBeGreaterThanOrEqual(DEFAULT_LAYOUT.aisle - 1)
  })
  it('con dos entradas nunca va espalda con espalda', () => {
    const size = moduleSize(through).size
    expect(autoLayout(plan, size, DEFAULT_LAYOUT).placements.some((p) => p.pair)).toBe(false)
    expect(fitPlacement({ id: 'a', x: 0, y: 0, orientation: 'x', modules: 2, length: 0, depth: 0, pair: true }, size)).toMatchObject({ pair: false, depth: size.depth })
  })
  it('el desglose cuenta todos los pórticos de la línea, las ménsulas y los rieles', () => {
    const p: Plan = { ...plan, racks: [fitPlacement({ id: 'a', x: 5000, y: 5000, orientation: 'x', modules: 3, length: 0, depth: 0, pair: false }, moduleSize(lane).size)] }
    const d = buildDepot(p, lane, DEFAULT_LAYOUT), b = depotBreakdown(d.racks, name), s = d.racks[0].structure
    const line = s.driveIn!.porticos.length
    expect(b.frames).toBe(4 * line)
    expect(b.columns).toBe(8 * line)
    expect(b.frames).toBe(s.counts.frames)
    expect(b.beams).toBe(s.counts.beams)
    expect(b.beamGroups.reduce((n, g) => n + g.beams, 0)).toBe(s.counts.beams)
    expect(b.frameGroups[0].depth).toBe(s.driveIn!.porticos[0].depth)
    expect(b.arms).toBeGreaterThan(0)
    expect(b.rails).toBe(3 * 2 * s.beamLevels)
    expect(depotProducts(d)).toBe('rack penetrable')
    expect(d.positions).toBe(3 * lane.driveIn!.deep * s.storageLevels)
  })
  it('no se une con un selectivo ni con uno que entra del otro lado', () => {
    const c = addProduct(DEFAULT_CONFIGURATION, 'penetrable'), size = moduleSize(c).size, B = activeModuleId(c)
    const at = (id: string, x: number, more: object) => fitPlacement({ id, x, y: 5000, orientation: 'x', modules: 1, length: 0, depth: 0, pair: false, type: B, ...more }, size)
    const a = at('a', 1000, {}), next = (more: object) => ({ ...plan, racks: [a, at('b', 1000 + a.length, more)] })
    expect(joinRacks(next({}), ['a', 'b'], size)).not.toBeNull()
    expect(joinRacks(next({ angle: 180 }), ['a', 'b'], size)).toBeNull()
    expect(joinRacks(next({ type: 'A' }), ['a', 'b'], size)).toBeNull()
  })
})

describe('cambiar de producto', () => {
  it('ida y vuelta, y como módulo nuevo sin tocar el que estaba', () => {
    expect(productOf(lane)).toBe('penetrable')
    const back = asProduct(lane, 'selectivo')
    expect(back).toMatchObject({ width: DEFAULT_CONFIGURATION.width, depth: DEFAULT_CONFIGURATION.depth, levels: DEFAULT_CONFIGURATION.levels, driveIn: undefined })
    const two = moduleList(addProduct(DEFAULT_CONFIGURATION, 'penetrable'))
    expect(two.map((m) => productOf(m.spec))).toEqual(['selectivo', 'penetrable'])
    expect(two[0].spec.width).toBe(DEFAULT_CONFIGURATION.width)
  })
  it('la calle acompaña al pallet si estaba justa, y si no se respeta', () => {
    const custom = (c: RackConfiguration) => fitLane(c, { ...c, palletTypeId: 'custom', customPallet: { front: 1400, deep: 1000, height: 144 } })
    expect(custom(lane).width).toBe(1400 + (lane.width - 1200))
    expect(custom({ ...lane, width: 1500 }).width).toBe(1500)
    expect(fitLane(lane, { ...lane, driveIn: { ...lane.driveIn!, deep: 8 } }).depth).toBeGreaterThan(lane.depth)
  })
})
