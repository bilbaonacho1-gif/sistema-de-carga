import { describe, expect, it } from 'vitest'
import { addProduct, asProduct, moduleList, productOf, selectModule } from '../rack/modules'
import { DEFAULT_CONFIGURATION } from '../rack/technicalSpecs'
import { depotBreakdown } from './breakdown'
import { planChecks } from './checks'
import { buildDepot, depotProducts, depotSummaryText, moduleSize, placeCounts } from './depot'
import { rectanglePlan } from './geometry'
import { DEFAULT_LAYOUT } from './layout'
import { fitPlacement, joinRacks } from './racks'
import type { Plan, RackPlacement } from './types'

const plan: Plan = rectanglePlan(30_000, 20_000)
const shelf = asProduct(DEFAULT_CONFIGURATION, 'estanteria')
const both = addProduct(DEFAULT_CONFIGURATION, 'estanteria')
const id = (p: string) => moduleList(both).find((m) => productOf(m.spec) === p)!.id
const zone = (z: object): Plan => ({ ...plan, rackAreas: [{ id: 'z', name: 'Z', x: 200, y: 200, w: 29_000, d: 19_000, ...z }] })

describe('estantería en el plano', () => {
  it('se llena sola con su pasillo y las filas dobles casi pegadas', () => {
    const d = buildDepot(plan, shelf, DEFAULT_LAYOUT)
    expect(d.racks.length).toBeGreaterThan(4)
    expect(d.issues).toEqual({})
    const pair = d.racks.find((r) => r.placement.pair)!
    expect(pair.placement.depth).toBe(2 * 420 + 10)
    // el mismo fondo en el 3D
    expect(pair.structure.totalDepth).toBe(pair.placement.depth)
    expect(pair.structure.totalWidth).toBe(pair.placement.length)
    const ys = d.racks.map((r) => r.placement).sort((a, b) => a.y - b.y)
    expect(ys[1].y - (ys[0].y + ys[0].depth)).toBe(1000)
    expect(d.counts.spacers).toBe(0)
  })
  it('el pasillo propio se puede cambiar', () => {
    const d = buildDepot(plan, { ...shelf, shelving: { aisle: 1500 } }, DEFAULT_LAYOUT)
    const ys = d.racks.map((r) => r.placement).sort((a, b) => a.y - b.y)
    expect(ys[1].y - (ys[0].y + ys[0].depth)).toBe(1500)
  })
  it('combinada con selectivo en una zona, cada uno con lo suyo y sin importar cuál se esté editando', () => {
    const z = zone({ parts: [{ module: id('selectivo'), share: 1 }, { module: id('estanteria'), share: 1 }] })
    const a = buildDepot(z, selectModule(both, id('selectivo')), DEFAULT_LAYOUT)
    const b = buildDepot(z, selectModule(both, id('estanteria')), DEFAULT_LAYOUT)
    expect(b.layout.placements).toEqual(a.layout.placements)
    expect(a.issues).toEqual({})
    expect(depotProducts(a)).toBe('rack selectivo y estantería')
    const { pallets, shelves } = placeCounts(a.racks)
    expect(pallets).toBeGreaterThan(0)
    expect(shelves).toBeGreaterThan(0)
    expect(pallets + shelves).toBe(a.positions)
    expect(depotSummaryText(z, a, DEFAULT_LAYOUT)).toContain('estantes de estantería')
    const bd = depotBreakdown(a.racks)
    expect(bd.shelves).toBe(shelves)
    expect(bd.frames).toBeGreaterThan(0)
    expect(bd.shelfColumns).toBeGreaterThan(0)
  })
  it('un penetrable que se está editando no le cambia nada a la zona de selectivo', () => {
    const two = addProduct(DEFAULT_CONFIGURATION, 'penetrable'), sel = moduleList(two)[0].id
    const z = zone({ type: sel })
    expect(buildDepot(z, two, DEFAULT_LAYOUT).layout.placements).toEqual(buildDepot(z, selectModule(two, sel), DEFAULT_LAYOUT).layout.placements)
  })
  it('una fila de estantería no se une con una de selectivo', () => {
    const { size } = moduleSize(both)
    const r = (x: number, type: string, n: string): RackPlacement => fitPlacement({ id: n, x, y: 5000, orientation: 'x', modules: 2, length: 0, depth: 0, pair: false, type }, size)
    const a = r(1000, id('estanteria'), 'a'), s = r(1000 + a.length - 40, id('selectivo'), 's'), a2 = r(1000 + a.length - 40, id('estanteria'), 'a2')
    expect(joinRacks({ ...plan, racks: [a, s] }, ['a', 's'], size)).toBeNull()
    expect(joinRacks({ ...plan, racks: [a, a2] }, ['a', 'a2'], size)?.plan.racks).toHaveLength(1)
  })
  it('los pasillos angostos sólo se avisan si hay racks', () => {
    const p = { id: 'a', x: 1000, y: 1000, orientation: 'x', modules: 2, length: 2000, depth: 420, pair: false } as RackPlacement
    const texts = (byHand: boolean) => planChecks(plan, { racks: [{ placement: p, height: 2000, byHand }], issues: {}, aisle: 1000 }).map((c) => c.text).join()
    expect(texts(true)).not.toContain('autoelevador')
    expect(texts(false)).toContain('autoelevador')
  })
})
