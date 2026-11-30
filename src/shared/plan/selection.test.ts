import { describe, expect, it } from 'vitest'
import { pasteClip, copySelection } from './clipboard'
import { rectanglePlan } from './geometry'
import { addItems, describeItems, itemsInBox, itemsOf, moveItems, removeItems, selectionOf, toggleItem } from './selection'
import type { Plan, RackPlacement } from './types'

const rack = (id: string, x: number, y: number): RackPlacement => ({ id, x, y, orientation: 'x', modules: 2, length: 5600, depth: 1100, pair: false })
const base = (): Plan => ({
  ...rectanglePlan(30000, 20000),
  columns: [{ id: 'c1', x: 5000, y: 5000, shape: 'rect', w: 300, d: 300 }],
  zones: [{ id: 'z1', x: 20000, y: 2000, w: 4000, d: 3000, name: 'Oficina' }],
  walls: [{ id: 'w1', a: { x: 1000, y: 15000 }, b: { x: 6000, y: 15000 }, thickness: 150 }],
  texts: [{ id: 't1', x: 8000, y: 8000, text: 'Hola', size: 400 }],
  racks: [rack('r1', 2000, 2000), rack('r2', 2000, 6000)],
})

describe('elegir varias cosas a la vez', () => {
  it('Ctrl + clic suma cosas de distinto tipo, y tocar de nuevo una la saca', () => {
    let sel = toggleItem(null, { kind: 'rack', id: 'r1' })
    expect(sel).toEqual({ kind: 'rack', id: 'r1' })
    sel = toggleItem(sel, { kind: 'rack', id: 'r2' })
    expect(sel).toEqual({ kind: 'racks', ids: ['r1', 'r2'] })
    sel = toggleItem(sel, { kind: 'column', id: 'c1' })
    expect(sel?.kind).toBe('many')
    expect(itemsOf(sel)).toHaveLength(3)
    sel = toggleItem(sel, { kind: 'rack', id: 'r1' })
    sel = toggleItem(sel, { kind: 'rack', id: 'r2' })
    expect(sel).toEqual({ kind: 'column', id: 'c1' })
    expect(selectionOf([])).toBeNull()
  })

  it('se mueven todas juntas', () => {
    const p = base()
    const items = [{ kind: 'rack' as const, id: 'r1' }, { kind: 'column' as const, id: 'c1' }, { kind: 'wall' as const, id: 'w1' }, { kind: 'text' as const, id: 't1' }]
    const q = moveItems(p, items, 1000, -500, p.racks!)
    expect(q.racks!.find((r) => r.id === 'r1')).toMatchObject({ x: 3000, y: 1500 })
    expect(q.racks!.find((r) => r.id === 'r2')).toMatchObject({ x: 2000, y: 6000 })
    expect(q.columns[0]).toMatchObject({ x: 6000, y: 4500 })
    expect(q.walls[0].a).toEqual({ x: 2000, y: 14500 })
    expect(q.texts![0]).toMatchObject({ x: 9000, y: 7500 })
    expect(q.zones[0]).toMatchObject({ x: 20000, y: 2000 })
  })

  it('se borran todas juntas', () => {
    const p = base()
    const q = removeItems(p, [{ kind: 'rack', id: 'r2' }, { kind: 'zone', id: 'z1' }, { kind: 'text', id: 't1' }], p.racks!)
    expect(q.racks!.map((r) => r.id)).toEqual(['r1'])
    expect(q.zones).toHaveLength(0)
    expect(q.texts).toHaveLength(0)
    expect(q.columns).toHaveLength(1)
  })

  it('el recuadro elige lo que queda adentro (los racks con tocarlos), sin llevarse la zona donde están', () => {
    const p = { ...base(), rackAreas: [{ id: 'a1', x: 0, y: 0, w: 15000, d: 12000, name: 'Zona A' }] }
    const got = itemsInBox(p, p.racks!, 1500, 1500, 6000, 7000)
    expect(got.map((i) => `${i.kind}:${i.id}`).sort()).toEqual(['column:c1', 'rack:r1', 'rack:r2'])
    expect(describeItems(got)).toBe('2 racks y 1 columna')
    expect(addItems({ kind: 'text', id: 't1' }, got)?.kind).toBe('many')
  })

  it('sin saber cuáles son los racks del llenado automático, no se tocan', () => {
    const p = { ...base(), racks: undefined }
    expect(removeItems(p, [{ kind: 'rack', id: 'r1' }, { kind: 'column', id: 'c1' }], []).racks).toBeUndefined()
  })

  it('copiar y pegar una mezcla deja elegido todo lo pegado', () => {
    const p = base()
    const sel = selectionOf([{ kind: 'rack', id: 'r1' }, { kind: 'column', id: 'c1' }])
    const clip = copySelection(p, sel, p.racks!)!
    expect(clip.items).toHaveLength(2)
    const r = pasteClip(p, clip, 1000, 1000, p.racks!)
    expect(r.plan.racks).toHaveLength(3)
    expect(r.plan.columns).toHaveLength(2)
    expect(r.selection?.kind).toBe('many')
  })
})

describe('desglose de la obra', () => {
  it('cuenta pórticos (con columnas, bases y riendas), vigas y lo de cada módulo, y coincide con la lista de materiales', async () => {
    const { buildDepot } = await import('./depot')
    const { depotBreakdown } = await import('./breakdown')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const { DEFAULT_LAYOUT } = await import('./layout')
    const plan = { ...rectanglePlan(30000, 20000), racks: [rack('a', 2000, 2000), { ...rack('b', 2000, 8000), pair: true, modules: 3 }] }
    const depot = buildDepot(plan, { ...DEFAULT_CONFIGURATION }, DEFAULT_LAYOUT)
    const b = depotBreakdown(depot.racks, () => ({ id: 'A', name: 'A' }))
    // un rack simple de 2 módulos (3 pórticos) y uno doble de 3 (4 + 4 pórticos)
    expect(b.rows).toBe(3)
    expect(b.modules).toBe(8)
    expect(b.frames).toBe(11)
    expect(b.columns).toBe(22)
    expect(b.initial).toBe(3)
    expect(b.extra).toBe(5)
    expect(b.bases).toBe(depot.counts.basePlates)
    expect(b.diagonals).toBe(depot.counts.diagonals)
    expect(b.horizontals).toBe(depot.counts.horizontals)
    expect(b.beams).toBe(depot.counts.beams)
    expect(b.byModule[0]).toMatchObject({ name: 'A', rows: 3, modules: 8, frames: 11 })
    expect(b.positions).toBe(depot.positions)
  })
})
