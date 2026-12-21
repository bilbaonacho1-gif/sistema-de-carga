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
  it('con racks de distinto fondo, alto y largo de viga, separa cada medida en su línea', async () => {
    const { buildDepot } = await import('./depot')
    const { depotBreakdown } = await import('./breakdown')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const { DEFAULT_LAYOUT } = await import('./layout')
    // tres racks de 2 módulos: el de siempre (2,7 × 1,1, 6 m), uno más bajo y angosto, y uno del alto de siempre pero de 0,9 de fondo
    const plan = { ...rectanglePlan(40000, 30000), racks: [
      rack('a', 2000, 2000),
      { ...rack('b', 2000, 8000), frameDepth: 900, beamLength: 2300, height: 5000 },
      { ...rack('c', 2000, 14000), frameDepth: 900 },
    ] }
    const depot = buildDepot(plan, { ...DEFAULT_CONFIGURATION, width: 2700, depth: 1100 }, DEFAULT_LAYOUT)
    const b = depotBreakdown(depot.racks)
    // pórticos: tres medidas (6 m × 1,1; 5,025 m × 0,9; 6 m × 0,9), tres pórticos cada una
    expect(b.frameGroups.map((g) => [g.front, g.depth, g.frames])).toEqual(expect.arrayContaining([[6000, 1100, 3], [5025, 900, 3], [6000, 900, 3]]))
    expect(b.frameGroups).toHaveLength(3)
    // vigas: dos largos (las del rack bajo y angosto aparte de las de los otros dos)
    const beamsOf = (id: string) => depot.racks.find((r) => r.placement.id === id)!.structure.counts.beams
    expect(b.beamGroups.map((g) => [g.length, g.beams])).toEqual([[2300, beamsOf('b')], [2700, beamsOf('a') + beamsOf('c')]])
    // y en la lista de materiales: las riendas de cada fondo y las vigas de cada largo en su línea…
    const codes = depot.materials.map((l) => l.code)
    expect(codes).toEqual(expect.arrayContaining(['RIENDA-D-1100', 'RIENDA-D-900', 'RIENDA-H-1100', 'RIENDA-H-900', 'VIGA-V158-2700', 'VIGA-V158-2300', 'COL-P80-6000', 'COL-P80-5025']))
    // …y la columna de 6 m, que es la misma pieza en pórticos de 1,1 y de 0,9 de fondo, en una sola línea sin decir un fondo que no vale para todas
    const col = depot.materials.find((l) => l.code === 'COL-P80-6000')!
    expect(col.qty).toBe(12)
    expect(col.detail).toBe('Columna T-90, galvanizada')
    expect(depot.materials.find((l) => l.code === 'COL-P80-5025')!.detail).toContain('0,9 m de fondo')
    // las dos columnas juntas en la lista, aunque la de 5,025 m sea de un rack que vino después
    const i = codes.indexOf('COL-P80-6000'), j = codes.indexOf('COL-P80-5025')
    expect(Math.abs(i - j)).toBe(1)
  })
})
