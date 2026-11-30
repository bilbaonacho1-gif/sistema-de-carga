import { describe, expect, it } from 'vitest'
import { braceEnds, braceTargets } from './braces'
import { buildDepot } from './depot'
import { rectanglePlan } from './geometry'
import { DEFAULT_LAYOUT } from './layout'
import { fitPlacement } from './racks'
import type { Plan, RackPlacement } from './types'
import { DEFAULT_CONFIGURATION } from '../rack/technicalSpecs'

const size = { width: 2700, depth: 1100, upright: 100, backToBackGap: 200 }
const rack = (id: string, y: number, x = 2000, modules = 4): RackPlacement => fitPlacement({ id, x, y, orientation: 'x', modules, length: 0, depth: 0, pair: false }, size)

describe('arriostres sobre el pasillo', () => {
  // dos racks enfrentados con un pasillo de 3 m entre medio, y uno más lejos
  const a = rack('a', 2000), b = rack('b', 2000 + 1100 + 3000), c = rack('c', 2000 + 2 * 1100 + 3000 + 3000)
  it('encuentra el rack de enfrente y el pórtico que le queda derecho', () => {
    const t = braceTargets([a, b, c], 'a', 2, size)
    expect(t).toEqual([{ rack: 'b', frame: 2, gap: 3000, side: 1 }])
    // el del medio tiene racks de los dos lados
    expect(braceTargets([a, b, c], 'b', 0, size).map((x) => x.rack).sort()).toEqual(['a', 'c'])
    // corrido: el pórtico más cercano
    const d = rack('d', 2000 + 1100 + 3000, 2000 + 2800)
    expect(braceTargets([a, d], 'a', 2, size)[0]).toMatchObject({ rack: 'd', frame: 1 })
  })
  it('va de borde a borde cruzando el pasillo y suma en la lista de materiales', () => {
    const e = braceEnds([a, b], { id: 'x', a: { rack: 'a', frame: 1 }, b: { rack: 'b', frame: 1 } }, size)!
    expect(e.length).toBe(3000)
    expect(e.a.y).toBe(2000 + 1100)
    expect(e.b.y).toBe(2000 + 1100 + 3000)
    const plan: Plan = { ...rectanglePlan(40_000, 20_000), racks: [a, b], braces: [{ id: 'x', a: { rack: 'a', frame: 1 }, b: { rack: 'b', frame: 1 } }] }
    const depot = buildDepot(plan, DEFAULT_CONFIGURATION, DEFAULT_LAYOUT)
    expect(depot.braces).toEqual([3000])
    expect(depot.materials.find((l) => l.code.startsWith('ARRIOSTRE-PASILLO'))?.qty).toBe(1)
    // si se borra un rack, el arriostre deja de contar
    expect(buildDepot({ ...plan, racks: [a] }, DEFAULT_CONFIGURATION, DEFAULT_LAYOUT).braces).toEqual([])
  })
})
