import { describe, expect, it } from 'vitest'
import { braceEnds, braceTargets } from './braces'
import { buildDepot, placementStructure } from './depot'
import { setColumnHeight } from './edit'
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
  it('cada columna del pórtico del arriostre puede tener su alto: una más baja y la otra más alta', () => {
    const one = setColumnHeight(setColumnHeight(a, 1, 'front', 8000), 1, 'back', 6500)
    const f = placementStructure(DEFAULT_CONFIGURATION, one).frames.find((x) => x.key === 1)!
    expect(f.columns).toEqual([8025, 6525]) // columnas cada 75, para arriba
    // los demás pórticos no cambian
    expect(placementStructure(DEFAULT_CONFIGURATION, one).frames.find((x) => x.key === 2)!.columns).toEqual([DEFAULT_CONFIGURATION.height, DEFAULT_CONFIGURATION.height])
    // y cambiar una sola deja la otra como estaba
    expect(placementStructure(DEFAULT_CONFIGURATION, setColumnHeight(one, 1, 'back', 7000)).frames.find((x) => x.key === 1)!.columns).toEqual([8025, 7050])
  })
  it('va de borde a borde cruzando el pasillo y suma en la lista de materiales', () => {
    const e = braceEnds([a, b], { id: 'x', a: { rack: 'a', frame: 1 }, b: { rack: 'b', frame: 1 } }, size)!
    expect(e.length).toBe(3000)
    expect(e.a.y).toBe(2000 + 1100)
    expect(e.b.y).toBe(2000 + 1100 + 3000)
    const plan: Plan = { ...rectanglePlan(40_000, 20_000), racks: [a, b], braces: [{ id: 'x', a: { rack: 'a', frame: 1 }, b: { rack: 'b', frame: 1 } }] }
    const depot = buildDepot(plan, { ...DEFAULT_CONFIGURATION, depth: 1100 }, DEFAULT_LAYOUT)
    expect(depot.braces).toEqual([3000])
    expect(depot.materials.find((l) => l.code.startsWith('ARRIOSTRE-PASILLO'))?.qty).toBe(1)
    // si se borra un rack, el arriostre deja de contar
    expect(buildDepot({ ...plan, racks: [a] }, { ...DEFAULT_CONFIGURATION, depth: 1100 }, DEFAULT_LAYOUT).braces).toEqual([])
  })
})

describe('herramienta Arriostre (tocar un rack)', () => {
  it('pone el arriostre del lado tocado, sube las columnas y, tocando de nuevo, lo saca', async () => {
    const { toggleBraceAt } = await import('./braces')
    const a = rack('a', 2000), b = rack('b', 2000 + 1100 + 3000)
    const plan: Plan = { ...rectanglePlan(40_000, 20_000), racks: [a, b] }
    // tocar el rack "a" del lado de "b" (borde de abajo en y), cerca del pórtico 2
    const at = { x: 2000 + 2 * 2800 + 50, y: 2000 + 1000 }
    const one = toggleBraceAt(plan, size, at, () => 7600, 'x')
    expect(one.result).toBe('added')
    expect(one.plan.braces).toEqual([{ id: 'x', a: { rack: 'a', frame: 2 }, b: { rack: 'b', frame: 2 } }])
    expect(one.plan.racks!.find((r) => r.id === 'a')!.frameHeights).toEqual({ 2: 7900 })
    expect(one.plan.racks!.find((r) => r.id === 'b')!.frameHeights).toEqual({ 2: 7900 })
    expect(toggleBraceAt(one.plan, size, at, () => 7600, 'y').result).toBe('removed')
    // tocando del otro lado (donde no hay nada) va igual al único rack de enfrente
    expect(toggleBraceAt(plan, size, { x: at.x, y: 2000 + 50 }, () => 0, 'z').plan.braces?.[0].b.rack).toBe('b')
    // fuera de un rack no hace nada
    expect(toggleBraceAt(plan, size, { x: 30_000, y: 15_000 }, () => 0, 'w').result).toBe('none')
  })
})

describe('sacar un arriostre', () => {
  it('las columnas que se subieron vuelven a ser como el resto (salvo que otro las use)', async () => {
    const { toggleBraceAt } = await import('./braces')
    const { removeItem } = await import('./edit')
    const a = rack('a', 2000), b = rack('b', 2000 + 1100 + 3000)
    const plan: Plan = { ...rectanglePlan(40_000, 20_000), racks: [a, b] }
    const at = { x: 2000 + 2 * 2800 + 50, y: 2000 + 1000 }
    const one = toggleBraceAt(plan, size, at, () => 7600, 'x').plan
    const gone = removeItem(one, 'brace', 'x')
    expect(gone.braces).toBeUndefined()
    expect(gone.racks!.every((r) => !r.frameHeights)).toBe(true)
  })
})
