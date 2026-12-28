import { describe, expect, it } from 'vitest'
import { braceBetween, braceColumnTarget, braceEnds, bracePoints, braceTargets, braceToWall, braceWallTarget, nearestBracePoint, spreadAllBraces, spreadBraces, type BracePoint } from './braces'
import { buildDepot, placementStructure } from './depot'
import { removeItem, setColumnHeight } from './edit'
import { rectanglePlan } from './geometry'
import { DEFAULT_LAYOUT } from './layout'
import { fitPlacement } from './racks'
import type { Plan, RackPlacement } from './types'
import { DEFAULT_CONFIGURATION } from '../rack/technicalSpecs'

const size = { width: 2700, depth: 1100, upright: 100, backToBackGap: 200 }
const rack = (id: string, y: number, x = 2000, modules = 4): RackPlacement => fitPlacement({ id, x, y, orientation: 'x', modules, length: 0, depth: 0, pair: false }, size)
/** El punto marcado de la columna `col` del pórtico `frame` del rack `id`. */
const pt = (plan: Plan, id: string, frame: number, col: 0 | 1): BracePoint => bracePoints(plan, plan.racks ?? [], size).find((p) => p.kind === 'rack' && p.rack === id && p.frame === frame && p.col === col)!
const colPt = (plan: Plan, column: string): BracePoint => bracePoints(plan, plan.racks ?? [], size).find((p) => p.kind === 'column' && p.column === column)!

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
    const e = braceEnds(rectanglePlan(40_000, 20_000), [a, b], { id: 'x', a: { rack: 'a', frame: 1 }, b: { rack: 'b', frame: 1 } }, size)!
    expect(e.length).toBe(3000)
    expect(e.a.y).toBe(2000 + 1100)
    expect(e.b.y).toBe(2000 + 1100 + 3000)
    const plan: Plan = { ...rectanglePlan(40_000, 20_000), racks: [a, b], braces: [{ id: 'x', a: { rack: 'a', frame: 1 }, b: { rack: 'b', frame: 1 } }] }
    const depot = buildDepot(plan, { ...DEFAULT_CONFIGURATION, depth: 1100 }, DEFAULT_LAYOUT)
    expect(depot.braces).toEqual([3000])
    expect(depot.materials.find((l) => l.code.startsWith('ARRIOSTRE-PASILLO'))?.qty).toBe(1)
    // si se borra un rack, el arriostre deja de contar
    expect(buildDepot({ ...plan, racks: [a] }, { ...DEFAULT_CONFIGURATION, depth: 1100 }, DEFAULT_LAYOUT).braces).toEqual([])
    // los arriostres viejos (sin decir qué columna) y los nuevos (de punto a punto) caen en el mismo lugar
    const e2 = braceEnds(rectanglePlan(40_000, 20_000), [a, b], { id: 'x', a: { rack: 'a', frame: 1, col: 1 }, b: { rack: 'b', frame: 1, col: 0 } }, size)!
    expect(e2).toEqual(e)
    // a una columna del edificio, con o sin el lado anotado
    const col = { id: 'c', x: 2000 + 2 * 2800 + 50, y: 2000 + 1100 + 2000 + 200, shape: 'rect' as const, w: 400, d: 400 }
    const withCol = { ...rectanglePlan(40_000, 20_000), columns: [col] }
    const old = braceEnds(withCol, [a, b], { id: 'x', a: { rack: 'a', frame: 2 }, b: { column: 'c', side: 1 } }, size)!
    expect(old).toEqual(braceEnds(withCol, [a, b], { id: 'x', a: { rack: 'a', frame: 2, col: 1 }, b: { column: 'c' } }, size))
    expect(old.length).toBe(2000)
  })
})

describe('herramienta Arriostre (de punto a punto)', () => {
  const a = rack('a', 2000), b = rack('b', 2000 + 1100 + 3000)
  const plan: Plan = { ...rectanglePlan(40_000, 20_000), racks: [a, b] }
  it('marca las dos columnas de cada pórtico y las columnas del edificio, y encuentra la más cercana al toque', () => {
    const pts = bracePoints({ ...plan, columns: [{ id: 'c', x: 9000, y: 9000, shape: 'rect', w: 400, d: 400 }] }, [a, b], size)
    // 5 pórticos × 2 columnas × 2 racks + 1 columna del edificio
    expect(pts).toHaveLength(21)
    expect(pt(plan, 'a', 2, 1)).toMatchObject({ x: 2000 + 50 + 2 * 2800, y: 2000 + 1100 })
    expect(pt(plan, 'a', 2, 0)).toMatchObject({ y: 2000 })
    expect(nearestBracePoint(pts, { x: 7700, y: 3000 }, 400)).toMatchObject({ kind: 'rack', rack: 'a', frame: 2, col: 1 })
    expect(nearestBracePoint(pts, { x: 7700, y: 2500 }, 300)).toBeNull()
  })
  it('une las dos columnas tocadas, sube las columnas y, tocando las mismas dos, lo saca', () => {
    const one = braceBetween(plan, size, pt(plan, 'a', 2, 1), pt(plan, 'b', 2, 0), () => 7600, 'x')
    expect(one.result).toBe('added')
    expect(one.length).toBe(3000)
    expect(one.plan.braces).toEqual([{ id: 'x', a: { rack: 'a', frame: 2, col: 1 }, b: { rack: 'b', frame: 2, col: 0 } }])
    expect(one.plan.racks!.find((r: RackPlacement) => r.id === 'a')!.frameHeights).toEqual({ 2: 7900 })
    expect(one.plan.racks!.find((r: RackPlacement) => r.id === 'b')!.frameHeights).toEqual({ 2: 7900 })
    // en cualquier orden, es el mismo arriostre
    expect(braceBetween(one.plan, size, pt(plan, 'b', 2, 0), pt(plan, 'a', 2, 1), () => 7600, 'y').result).toBe('removed')
    // dos columnas cualesquiera: también en diagonal (el pórtico 2 con el 3 de enfrente)
    const diag = braceBetween(plan, size, pt(plan, 'a', 2, 1), pt(plan, 'b', 3, 0), () => 7600, 'd')
    expect(diag.result).toBe('added')
    expect(diag.length).toBe(Math.round(Math.hypot(2800, 3000)))
    // el mismo punto dos veces, o dos columnas del edificio, no
    expect(braceBetween(plan, size, pt(plan, 'a', 2, 1), pt(plan, 'a', 2, 1), () => 0, 'n').result).toBe('none')
    // demasiado largo (más de 12 m) tampoco
    const far = rack('b', 2000 + 1100 + 13_000)
    const farPlan: Plan = { ...rectanglePlan(40_000, 30_000), racks: [a, far] }
    expect(braceBetween(farPlan, size, pt(farPlan, 'a', 2, 1), pt(farPlan, 'b', 2, 0), () => 0, 'f').result).toBe('none')
  })
  it('en un rack girado en ángulo las columnas están donde quedan con el giro', () => {
    const turned: RackPlacement = { ...a, angle: 90 }
    const tPlan: Plan = { ...plan, racks: [turned, b] }
    const p = pt(tPlan, 'a', 0, 0)
    // el rack (11,3 m de largo, 1,1 de fondo) gira sobre su centro: la primera columna queda arriba, en el eje vertical del centro
    const cx = 2000 + 11_300 / 2, cy = 2000 + 550
    expect(Math.round(p.x)).toBe(Math.round(cx + 550))
    expect(Math.round(p.y)).toBe(Math.round(cy - (11_300 / 2 - 50)))
    const one = braceBetween(tPlan, size, pt(tPlan, 'a', 4, 1), pt(tPlan, 'b', 2, 0), () => 0, 'g')
    expect(one.result).toBe('added')
    expect(braceEnds(one.plan, one.plan.racks!, one.plan.braces![0], size)).not.toBeNull()
  })
})

describe('sacar un arriostre', () => {
  it('las columnas que se subieron vuelven a ser como el resto (salvo que otro las use)', () => {
    const a = rack('a', 2000), b = rack('b', 2000 + 1100 + 3000)
    const plan: Plan = { ...rectanglePlan(40_000, 20_000), racks: [a, b] }
    const one = braceBetween(plan, size, pt(plan, 'a', 2, 1), pt(plan, 'b', 2, 0), () => 7600, 'x').plan
    const gone = removeItem(one, 'brace', 'x')
    expect(gone.braces).toBeUndefined()
    expect(gone.racks!.every((r: RackPlacement) => !r.frameHeights)).toBe(true)
  })
})

describe('arriostre a la pared (cuando el pasillo da contra una pared)', () => {
  // un rack solo a 2,5 m de la pared de arriba (el contorno es el eje de la pared: 200 de espesor)
  const a = rack('a', 2500 + 100)
  const plan: Plan = { ...rectanglePlan(40_000, 20_000), racks: [a] }
  it('encuentra la pared de enfrente y mide hasta su cara', () => {
    expect(braceWallTarget(plan, [a], 'a', 2, size, -1)).toEqual({ gap: 2500, side: -1 })
    // del otro lado la pared queda a más de 8 m
    expect(braceWallTarget(plan, [a], 'a', 2, size, 1)).toBeNull()
    // un tabique también cuenta
    const withWall: Plan = { ...plan, walls: [{ id: 'w', a: { x: 0, y: 2600 + 1100 + 3000 }, b: { x: 40_000, y: 2600 + 1100 + 3000 }, thickness: 150 }] }
    expect(braceWallTarget(withWall, [a], 'a', 2, size, 1)).toEqual({ gap: 3000 - 75, side: 1 })
  })
  it('va de la columna del rack a la cara de la pared (tocando la pared), sube sólo las columnas de ese pórtico y suma aparte en materiales', () => {
    // la columna de arriba del pórtico 2, y después un toque en la pared de arriba
    const one = braceToWall(plan, size, pt(plan, 'a', 2, 0) as Extract<BracePoint, { kind: 'rack' }>, { x: 2000 + 2 * 2800 + 50, y: 100 }, () => 7600, 'x')
    expect(one.result).toBe('added')
    expect(one.plan.braces).toEqual([{ id: 'x', a: { rack: 'a', frame: 2, col: 0 }, b: { wall: -1 } }])
    // desde esa columna, hacia el otro lado (a través del rack) no va
    expect(braceToWall(plan, size, pt(plan, 'a', 2, 0) as Extract<BracePoint, { kind: 'rack' }>, { x: 7650, y: 9000 }, () => 0, 'z').result).toBe('none')
    expect(one.plan.racks![0].frameHeights).toEqual({ 2: 7900 })
    const e = braceEnds(one.plan, one.plan.racks!, one.plan.braces![0], size)!
    expect(e.a.y).toBe(2600)
    expect(e.b.y).toBe(100)
    expect(e.length).toBe(2500)
    const depot = buildDepot(one.plan, { ...DEFAULT_CONFIGURATION, depth: 1100 }, DEFAULT_LAYOUT)
    expect(depot.braces).toEqual([2500])
    const line = depot.materials.find((l) => l.code.startsWith('ARRIOSTRE-PARED'))
    expect(line?.qty).toBe(1)
    expect(line?.name).toBe('Arriostre superior a la pared')
    // tocando de nuevo se saca y la columna vuelve
    const two = braceToWall(one.plan, size, pt(plan, 'a', 2, 0) as Extract<BracePoint, { kind: 'rack' }>, { x: 2000 + 2 * 2800 + 50, y: 100 }, () => 7600, 'y')
    expect(two.result).toBe('removed')
    expect(two.plan.racks![0].frameHeights).toBeUndefined()
    // si el rack se aleja de la pared (más de 12 m), el arriostre deja de valer
    const moved = { ...one.plan, racks: [{ ...a, y: 16_000 }] }
    expect(braceEnds(moved, moved.racks, one.plan.braces![0], size)).toBeNull()
  })
})

describe('arriostre a una columna del edificio', () => {
  // un rack con una columna del edificio a 2 m de su frente, derecho al pórtico 2; más allá, otro rack
  const a = rack('a', 2000), b = rack('b', 2000 + 1100 + 6000)
  const col = { id: 'c', x: 2000 + 2 * 2800, y: 2000 + 1100 + 2000 + 200, shape: 'rect' as const, w: 400, d: 400 }
  const plan: Plan = { ...rectanglePlan(40_000, 20_000), racks: [a, b], columns: [col] }
  it('encuentra la columna de enfrente y mide hasta su cara', () => {
    expect(braceColumnTarget(plan, [a, b], 'a', 2, size, 1)).toEqual({ column: 'c', gap: 2000, side: 1 })
    // a otro pórtico la columna no le queda enfrente
    expect(braceColumnTarget(plan, [a, b], 'a', 0, size, 1)).toBeNull()
    // del otro lado no hay
    expect(braceColumnTarget(plan, [a, b], 'a', 2, size, -1)).toBeNull()
  })
  it('de la columna del rack a la cara de la columna del edificio: sube sólo este pórtico y suma aparte en materiales', () => {
    const one = braceBetween(plan, size, pt(plan, 'a', 2, 1), colPt(plan, 'c'), () => 7600, 'x')
    expect(one.result).toBe('added')
    expect(one.plan.braces).toEqual([{ id: 'x', a: { rack: 'a', frame: 2, col: 1 }, b: { column: 'c' } }])
    expect(one.plan.racks!.find((r: RackPlacement) => r.id === 'a')!.frameHeights).toEqual({ 2: 7900 })
    expect(one.plan.racks!.find((r: RackPlacement) => r.id === 'b')!.frameHeights).toBeUndefined()
    const e = braceEnds(one.plan, one.plan.racks!, one.plan.braces![0], size)!
    expect(e.a.y).toBe(3100)
    expect(e.b.y).toBe(5100)
    expect(e.length).toBe(2000)
    // (con el ancho de módulo de este test, para que el pórtico 2 le quede derecho a la columna)
    const depot = buildDepot(one.plan, { ...DEFAULT_CONFIGURATION, depth: 1100, width: 2700 }, DEFAULT_LAYOUT)
    expect(depot.braces).toEqual([2000])
    const line = depot.materials.find((l) => l.code.startsWith('ARRIOSTRE-COLUMNA'))
    expect(line?.qty).toBe(1)
    expect(line?.name).toBe('Arriostre superior a la columna')
    // tocando las mismas dos puntas (en el otro orden) se saca y la columna del rack vuelve
    const two = braceBetween(one.plan, size, colPt(plan, 'c'), pt(plan, 'a', 2, 1), () => 7600, 'y')
    expect(two.result).toBe('removed')
    expect(two.plan.racks![0].frameHeights).toBeUndefined()
    // si se borra la columna del edificio, el arriostre se va con ella y la columna del rack baja
    const gone = removeItem(one.plan, 'column', 'c')
    expect(gone.braces ?? []).toEqual([])
    expect(gone.racks![0].frameHeights).toBeUndefined()
  })
})

describe('repartir arriostres cada N pórticos a lo largo del pasillo', () => {
  // dos filas de 14 módulos enfrentadas, pasillo de 3 m
  const a = rack('a', 2000, 2000, 14), b = rack('b', 2000 + 1100 + 3000, 2000, 14)
  const plan: Plan = { ...rectanglePlan(60_000, 20_000), racks: [a, b] }
  let n = 0
  const id = () => `s${n++}`
  it('pone uno cada 5 desde el pórtico elegido hacia los dos lados, hasta las puntas', () => {
    const res = spreadBraces(plan, size, 'a', 7, 1, 5, () => 7600, id)
    // pórticos 2, 7, 12 (de 0 a 14)
    expect(res.added).toBe(3)
    expect(res.plan.braces!.map((x) => [x.a.frame, (x.b as { frame: number }).frame])).toEqual([[2, 2], [7, 7], [12, 12]])
    expect(res.plan.racks!.find((r) => r.id === 'a')!.frameHeights).toEqual({ 2: 7900, 7: 7900, 12: 7900 })
    // repetir no duplica
    expect(spreadBraces(res.plan, size, 'a', 7, 1, 5, () => 7600, id).added).toBe(0)
    // del otro lado no hay rack: no pone nada
    expect(spreadBraces(plan, size, 'a', 7, -1, 5, () => 7600, id).added).toBe(0)
    // los que reparte son de punto a punto: la columna del pasillo de cada pórtico
    expect(res.plan.braces![0]).toMatchObject({ a: { rack: 'a', frame: 2, col: 1 }, b: { rack: 'b', frame: 2, col: 0 } })
  })
  it('repartir en todo el depósito: cada pasillo una vez, desde el pórtico 0', () => {
    // tres filas: dos pasillos
    const c = rack('c', 2000 + 2 * (1100 + 3000), 2000, 14)
    const all = spreadAllBraces({ ...plan, racks: [a, b, c] }, size, 5, () => 7600, id)
    // pórticos 0, 5, 10 en cada uno de los dos pasillos
    expect(all.added).toBe(6)
    expect(all.plan.braces!.map((x) => `${x.a.rack}${x.a.frame}`).sort()).toEqual(['a0', 'a10', 'a5', 'b0', 'b10', 'b5'])
    expect(spreadAllBraces(all.plan, size, 5, () => 7600, id).added).toBe(0)
  })
})
