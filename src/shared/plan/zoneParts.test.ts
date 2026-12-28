import { describe, expect, it } from 'vitest'
import { rectanglePlan } from './geometry'
import { autoLayout, DEFAULT_LAYOUT, placementRect, type RackModuleSize } from './layout'
import { fillZone, racksInZone } from './racks'
import { rotatePlan } from './transform'
import type { Plan, PlanRackArea } from './types'
import { dropModule, partPercents, partRects, setPercent, togglePart, zoneParts } from './zoneParts'

const A = { width: 2700, depth: 1100, upright: 80 }, B = { width: 1800, depth: 800, upright: 80 }
const size: RackModuleSize = { ...A, backToBackGap: 200, types: { a: A, b: B }, defaultType: 'a' }
const zone: PlanRackArea = { id: 'z', name: 'Zona A', x: 0, y: 0, w: 40_000, d: 30_000 }
const withZone = (z: Partial<PlanRackArea>): Plan => ({ ...rectanglePlan(40_000, 30_000), rackAreas: [{ ...zone, ...z }] })

describe('productos de una zona', () => {
  it('suma y saca productos, y siempre queda uno', () => {
    const dos = { ...zone, ...togglePart(zone, { module: 'b' }, 'a') }
    expect(zoneParts(dos).map((p) => p.module)).toEqual(['a', 'b'])
    expect(partPercents(zoneParts(dos))).toEqual([50, 50])
    const tres = { ...dos, ...togglePart(dos, { product: 'penetrable' }, 'a') }
    expect(partPercents(zoneParts(tres)).reduce((n, v) => n + v, 0)).toBe(100)
    // sacando hasta que queda uno de selectivo, vuelve a ser una zona común
    const una = { ...dos, ...togglePart(dos, { module: 'a' }, 'a') }
    expect(una).toMatchObject({ type: 'b', parts: undefined })
    expect(zoneParts({ ...una, ...togglePart(una, { module: 'b' }, 'a') })).toHaveLength(1)
  })
  it('cambiar un % reparte el resto', () => {
    const p = setPercent([{ module: 'a', share: 1 }, { module: 'b', share: 1 }, { product: 'penetrable', share: 2 }], 0, 40)
    expect(partPercents(p)).toEqual([40, 20, 40])
  })
  it('las partes entran justo en la zona, con el pasillo entre medio', () => {
    const [p, q] = partRects({ ...zone, parts: [{ module: 'a', share: 3 }, { module: 'b', share: 1 }] }, 3000)
    expect(p.x).toBe(0)
    expect(q.x - (p.x + p.w)).toBe(3000)
    expect(q.x + q.w).toBe(40_000)
    const v = partRects({ ...zone, split: 'y', parts: [{ module: 'a', share: 1 }, { module: 'b', share: 1 }] }, 3000)
    expect([v[0].y, v[1].y + v[1].d, v[0].w]).toEqual([0, 30_000, 40_000])
  })
  it('cada parte se llena con su módulo y lo reservado queda sin racks', () => {
    const area = { parts: [{ module: 'a', share: 1 }, { module: 'b', share: 1 }, { product: 'penetrable' as const, share: 1 }] }
    const plan = withZone(area), r = autoLayout(plan, size, DEFAULT_LAYOUT)
    const [ra, rb, rp] = partRects(plan.rackAreas![0], DEFAULT_LAYOUT.aisle)
    for (const [t, box] of [['a', ra], ['b', rb]] as const) {
      const mine = r.placements.filter((p) => p.type === t)
      expect(mine.length).toBeGreaterThan(0)
      for (const p of mine) { const b = placementRect(p); expect(b.x).toBeGreaterThanOrEqual(box.x); expect(b.x + b.w).toBeLessThanOrEqual(box.x + box.w) }
    }
    expect(r.placements.some((p) => placementRect(p).x + placementRect(p).w > rp.x)).toBe(false)
    expect(new Set(r.placements.map((p) => p.id)).size).toBe(r.placements.length)
  })
  it('una zona sólo reservada no lleva racks', () => {
    expect(autoLayout(withZone({ parts: [{ product: 'estanteria', share: 1 }] }), size, DEFAULT_LAYOUT).placements).toEqual([])
  })
  it('girar el depósito gira también el reparto', () => {
    const area = { split: 'y' as const, parts: [{ module: 'a', share: 3 }, { module: 'b', share: 1 }] }
    const g = rotatePlan(withZone(area)).rackAreas![0]
    // lo de arriba queda a la derecha
    const [first, last] = partRects(g, 0)
    expect([first.part.module, last.part.module]).toEqual(['b', 'a'])
    expect(last.w).toBe(22_500)
    let p = withZone(area)
    for (let i = 0; i < 4; i++) p = rotatePlan(p)
    expect(partRects(p.rackAreas![0], 0)).toEqual(partRects(withZone(area).rackAreas![0], 0))
  })
  it('al borrar un módulo sale de la zona', () => {
    const z = { ...zone, parts: [{ module: 'a', share: 1 }, { module: 'b', share: 1 }] }
    expect(dropModule(z, 'b')).toMatchObject({ type: 'a', parts: undefined })
    expect(dropModule({ ...zone, type: 'b' }, 'b').type).toBeUndefined()
  })
  it('llenar una zona no toca los racks de afuera ni los pisa', () => {
    const base = { ...rectanglePlan(60_000, 30_000), rackAreas: [{ ...zone, w: 30_000, parts: [{ module: 'a', share: 1 }, { module: 'b', share: 1 }] }] }
    const afuera = { id: 'fuera', x: 45_000, y: 5000, orientation: 'x' as const, modules: 2, length: 0, depth: 0, pair: false }
    const adentro = { ...afuera, id: 'dentro', x: 10_000 }
    const r = fillZone({ ...base, racks: [afuera, adentro] }, size, DEFAULT_LAYOUT, 'z')
    expect(r.added).toBeGreaterThan(1)
    expect(r.plan.racks!.map((x) => x.id)).toContain('fuera')
    expect(r.plan.racks!.map((x) => x.id)).not.toContain('dentro')
    expect(racksInZone(r.plan, size, 'z')).toHaveLength(r.added)
  })
})
