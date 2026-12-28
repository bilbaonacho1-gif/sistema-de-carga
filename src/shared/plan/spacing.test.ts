import { describe, expect, it } from 'vitest'
import { rectanglePlan } from './geometry'
import { bestAxis, evenGap, lineGaps, spaceLines, spaceOut } from './spacing'
import type { PickItem, Plan, RackPlacement } from './types'

const rack = (id: string, x: number, y: number, o: 'x' | 'y' = 'x', length = 10_000, depth = 1000): RackPlacement => ({ id, x, y, orientation: o, modules: 4, length, depth, pair: false })
const setup = (racks: RackPlacement[], more: Partial<Plan> = {}): Plan => ({ ...rectanglePlan(60_000, 40_000), racks, ...more })
const pick = (racks: RackPlacement[]): PickItem[] => racks.map((r) => ({ kind: 'rack', id: r.id }))
const ys = (p: Plan) => p.racks!.map((r) => r.y), xs = (p: Plan) => p.racks!.map((r) => r.x)

describe('separar lo elegido', () => {
  it('deja el pasillo pedido entre las filas, sin mover la primera ni correrlas de costado', () => {
    const rs = [rack('c', 3000, 9000), rack('a', 1000, 1000), rack('b', 2000, 2500)], plan = setup(rs)
    expect(bestAxis(plan, pick(rs), rs)).toBe('y')
    const r = spaceOut(plan, pick(rs), rs, 3000, 'y')
    expect(ys(r)).toEqual([9000, 1000, 5000])
    expect(xs(r)).toEqual([3000, 1000, 2000])
    expect(lineGaps(spaceLines(r, pick(rs), r.racks!, 'y'))).toEqual([3000, 3000])
  })
  it('se puede dejar quieto el último o el medio', () => {
    const rs = [rack('a', 0, 10_000), rack('b', 0, 12_000)], plan = setup(rs)
    expect(ys(spaceOut(plan, pick(rs), rs, 3000, 'y', 'ultimo'))).toEqual([8000, 12_000])
    expect(ys(spaceOut(plan, pick(rs), rs, 3000, 'y', 'medio'))).toEqual([9000, 13_000])
  })
  it('una fila partida se mueve junta, y los que están encimados se separan', () => {
    const rs = [rack('a', 0, 0), rack('b1', 0, 2000), rack('b2', 12_000, 2000), rack('c', 0, 2300)], plan = setup(rs)
    expect(spaceLines(plan, pick(rs), rs, 'y').map((l) => l.items.map((i) => i.id))).toEqual([['a'], ['b1', 'b2'], ['c']])
    expect(ys(spaceOut(plan, pick(rs), rs, 3000, 'y'))).toEqual([0, 4000, 4000, 8000])
  })
  it('filas verticales: se separan de costado; una a continuación de la otra, a lo largo', () => {
    const v = [rack('a', 0, 0, 'y', 10_000), rack('b', 1500, 0, 'y', 10_000)]
    expect(bestAxis(setup(v), pick(v), v)).toBe('x')
    const vf = v.map((r) => ({ ...r }))
    expect(xs(spaceOut(setup(v), pick(v), vf, 2500, 'x'))).toEqual([0, 3500])
    const l = [rack('a', 0, 0), rack('b', 10_100, 0)]
    expect(bestAxis(setup(l), pick(l), l)).toBe('x')
    expect(xs(spaceOut(setup(l), pick(l), l, 4000, 'x'))).toEqual([0, 14_000])
  })
  it('también columnas y objetos, y no toca lo que no se eligió', () => {
    const rs = [rack('z', 0, 30_000)]
    const plan = setup(rs, { columns: [{ id: 'c1', x: 1000, y: 5000, shape: 'rect', w: 400, d: 400 }, { id: 'c2', x: 2000, y: 5000, shape: 'rect', w: 400, d: 400 }, { id: 'c3', x: 9000, y: 5000, shape: 'rect', w: 400, d: 400 }] })
    const items: PickItem[] = [{ kind: 'column', id: 'c1' }, { kind: 'column', id: 'c2' }]
    const r = spaceOut(plan, items, rs, 5000, 'x')
    expect(r.columns.map((c) => c.x)).toEqual([1000, 6400, 9000])
    expect(r.racks).toEqual(plan.racks)
  })
  it('repartir parejo no mueve las puntas', () => {
    const rs = [rack('a', 0, 0), rack('b', 0, 2000), rack('c', 0, 9000)], plan = setup(rs)
    const g = evenGap(spaceLines(plan, pick(rs), rs, 'y'))!
    expect(g).toBe(3500)
    expect(ys(spaceOut(plan, pick(rs), rs, g, 'y'))).toEqual([0, 4500, 9000])
  })
  it('con los racks del llenado automático los pasa a mano y conserva a los demás', () => {
    const rs = [rack('a', 0, 0), rack('b', 0, 2000), rack('c', 0, 9000)]
    const r = spaceOut({ ...setup(rs), racks: undefined }, pick(rs.slice(0, 2)), rs, 3000, 'y')
    expect(ys(r)).toEqual([0, 4000, 9000])
  })
})
