import { describe, expect, it } from 'vitest'
import { buildDepot } from './depot'
import { rectanglePlan } from './geometry'
import { DEFAULT_LAYOUT, autoLayout, placementAngle, placementCenter, placementPolygon, placementRect, type RackModuleSize } from './layout'
import { addRack, attachRack, duplicateRack, extendRack, fitPlacement, footOverlap, footprint, freezeRacks, joinRacks, moveRack, nearestWall, normalizeAngle, rackIssues, rotateRack, setRackAngle, setRackModules, snapRackToWall, splitRack, removeRackModule } from './racks'
import { DEFAULT_CONFIGURATION } from '../rack/technicalSpecs'
import type { Plan, RackPlacement } from './types'
import { wholeDepotArea } from './edit'
/** Depósito rectangular con todo marcado como zona de racks. */
const zoned = (l: number, w: number) => wholeDepotArea(rectanglePlan(l, w))


const size: RackModuleSize = { width: 2700, depth: 1000, upright: 100, backToBackGap: 200 }
const rack = (o: Partial<RackPlacement> = {}): RackPlacement => fitPlacement({ id: 'a', x: 2000, y: 2000, orientation: 'x', modules: 3, length: 0, depth: 0, pair: false, ...o }, size)

describe('ubicación libre de racks', () => {
  const plan = zoned(30_000, 20_000)

  it('ajusta largo y profundidad al módulo', () => {
    expect(rack().length).toBe(3 * 2700 + 4 * 100)
    expect(rack({ pair: true }).depth).toBe(2 * 1000 + 200)
  })

  it('la primera edición copia la distribución automática y después no la vuelve a pisar', () => {
    const auto = autoLayout(plan, size, DEFAULT_LAYOUT).placements
    const p = freezeRacks(plan, auto)
    expect(p.racks).toHaveLength(auto.length)
    expect(freezeRacks(p, [])).toBe(p)
  })

  it('mueve, gira sobre su centro, duplica y cambia módulos', () => {
    const p = { ...plan, racks: [rack()] }
    expect(moveRack(p, 'a', 5000, 6000).racks![0]).toMatchObject({ x: 5000, y: 6000 })
    const r0 = placementRect(p.racks[0]), r1 = placementRect(rotateRack(p, 'a').racks![0])
    expect(r1.w).toBe(r0.h)
    expect(r1.x + r1.w / 2).toBeCloseTo(r0.x + r0.w / 2, -1)
    const d = duplicateRack(p, 'a', 3000)
    expect(d.plan.racks).toHaveLength(2)
    expect(d.plan.racks![1].y).toBe(2000 + 1000 + 3000)
    expect(setRackModules(p, 'a', 7).racks![0].modules).toBe(7)
  })

  it('avisa cuando un rack se pisa, choca o queda afuera', () => {
    const p = {
      ...plan,
      columns: [{ id: 'c', x: 20_500, y: 2500, shape: 'rect' as const, w: 400, d: 400 }],
      zones: [{ id: 'z', x: 10_000, y: 15_000, w: 3000, d: 3000, name: 'Oficina' }],
    }
    const racks = [
      rack({ id: 'ok', x: 2000, y: 10_000 }),
      rack({ id: 'col', x: 18_000, y: 2000 }),
      rack({ id: 'zona', x: 9000, y: 15_500 }),
      rack({ id: 'fuera', x: 25_000, y: 2000 }),
      rack({ id: 'p1', x: 2000, y: 5000 }),
      rack({ id: 'p2', x: 4000, y: 5500 }),
    ]
    const issues = rackIssues(p, racks)
    expect(issues.ok).toBeUndefined()
    expect(issues.col).toMatch(/columna/)
    expect(issues.zona).toMatch(/zona/)
    expect(issues.fuera).toMatch(/fuera/)
    expect(issues.p1).toMatch(/otro rack/)
    expect(issues.p2).toMatch(/otro rack/)
  })

  it('la distribución automática no tiene interferencias', () => {
    const p = { ...plan, columns: [{ id: 'c', x: 15_000, y: 10_000, shape: 'rect' as const, w: 400, d: 400 }] }
    expect(rackIssues(p, autoLayout(p, size, DEFAULT_LAYOUT).placements)).toEqual({})
  })

  it('el depósito usa los racks a mano y los cuenta', () => {
    const one = addRack(plan, size, 4)
    const depot = buildDepot(one.plan, DEFAULT_CONFIGURATION, DEFAULT_LAYOUT)
    expect(depot.manual).toBe(true)
    expect(depot.layout.placements).toHaveLength(1)
    expect(depot.layout.modules).toBe(4)
    expect(depot.issues).toEqual({})
  })
})

describe('depósitos grandes', () => {
  it('distribuye, arma y revisa un depósito de 300 × 300 m rápido', () => {
    const big = zoned(300_000, 300_000)
    const t0 = performance.now()
    const auto = autoLayout(big, size, DEFAULT_LAYOUT).placements
    const depot = buildDepot(big, DEFAULT_CONFIGURATION, DEFAULT_LAYOUT)
    expect(auto.length).toBeGreaterThan(40)          // filas largas de muchos módulos
    expect(depot.positions).toBeGreaterThan(10_000)
    // a mano: miles de racks cortos, todos revisados contra todos (con la grilla, no par contra par)
    const many: RackPlacement[] = []
    for (let i = 0; i < 40; i++) for (let j = 0; j < 60; j++)
      many.push(fitPlacement({ id: `r${i}-${j}`, x: 2000 + i * 7000, y: 2000 + j * 4800, orientation: 'x', modules: 2, length: 0, depth: 0, pair: false }, size))
    const t1 = performance.now()
    expect(Object.keys(rackIssues(big, many))).toHaveLength(0)
    expect(performance.now() - t1).toBeLessThan(1000)
    expect(performance.now() - t0).toBeLessThan(5000)
  })
})

describe('zonas libres y zonas de racks mandan', () => {
  it('un rack no se deja arrastrar a una zona libre: se queda en el borde', async () => {
    const { moveRackWithin } = await import('./racks')
    const plan = { ...zoned(40_000, 20_000), zones: [{ id: 'z', x: 20_000, y: 0, w: 10_000, d: 20_000, name: 'Oficinas' }], racks: [rack({ x: 2000, y: 5000 })] }
    // hacia la derecha, adentro de la zona libre: no se mueve
    const r1 = moveRackWithin(plan, 'a', 21_000, 5000, size).racks![0]
    expect(r1.x).toBe(2000)
    // en diagonal: se desliza en Y, sin entrar a la zona
    const r2 = moveRackWithin(plan, 'a', 21_000, 9000, size).racks![0]
    expect(r2).toMatchObject({ x: 2000, y: 9000 })
    // a un lugar libre, sí
    expect(moveRackWithin(plan, 'a', 5000, 8000, size).racks![0]).toMatchObject({ x: 5000, y: 8000 })
  })

  it('la zona de racks guía pero no obliga: los nuevos caen adentro y los que se mueven pueden salir', async () => {
    const { moveRackWithin, blockedReason, guarded } = await import('./racks')
    const area = { id: 'a1', x: 10_000, y: 5000, w: 20_000, d: 10_000, name: 'Zona A' }
    const plan = { ...rectanglePlan(40_000, 20_000), rackAreas: [area], racks: [rack({ x: 12_000, y: 6000 })] }
    expect(blockedReason(plan, plan.racks[0])).toBeNull()
    // afuera de la zona también va (adentro del depósito)
    expect(moveRackWithin(plan, 'a', 2000, 6000, size).racks![0].x).toBe(2000)
    expect(blockedReason(plan, rack({ x: 2000, y: 6000 }))).toBeNull()
    // agregar: cae adentro de la zona
    const added = addRack(plan, size)
    const nuevo = added.plan.racks!.find((r) => r.id === added.id)!
    const b = placementRect(fitPlacement(nuevo, size))
    expect(b.x >= area.x && b.y >= area.y && b.x + b.w <= area.x + area.w && b.y + b.h <= area.y + area.d).toBe(true)
    // un módulo más que lo saca de la zona se acepta (sigue adentro del depósito)
    const largo = { ...plan, racks: [rack({ x: 12_000, y: 6000, modules: 6 })] }
    expect(guarded(largo, setRackModules(largo, 'a', 7), 'a', size)).not.toBe(largo)
  })

  it('marcar una zona libre no toca los racks armados a mano: el que queda abajo se avisa', async () => {
    const { usePlan } = await import('../../web/plan/planStore')
    const s = usePlan.getState()
    s.commit(() => ({ ...zoned(40_000, 20_000), racks: [rack()] }))
    usePlan.getState().commit((p) => ({ ...p, zones: [...p.zones, { id: 'z', x: 0, y: 0, w: 15_000, d: 8000, name: 'Libre' }] }))
    const plan = usePlan.getState().plan
    expect(plan.racks).toHaveLength(1)
    expect(Object.keys(rackIssues(plan, plan.racks!))).toHaveLength(1)
    usePlan.getState().undo()
    expect(Object.keys(rackIssues(usePlan.getState().plan, usePlan.getState().plan.racks!))).toHaveLength(0)
  })
})

describe('varios racks y medidas propias', () => {
  it('elegir con un recuadro, mover juntos y frenar si uno no entra', async () => {
    const { racksInBox, moveRacksBy } = await import('./racks')
    const plan = { ...zoned(40_000, 20_000), zones: [{ id: 'z', x: 0, y: 15_000, w: 40_000, d: 5000, name: 'Libre' }],
      racks: [rack({ id: 'a', x: 2000, y: 2000 }), rack({ id: 'b', x: 2000, y: 6000 }), rack({ id: 'c', x: 20_000, y: 2000 })] }
    expect(racksInBox(plan.racks, 0, 0, 12_000, 10_000).sort()).toEqual(['a', 'b'])
    const moved = moveRacksBy(plan, ['a', 'b'], 1000, 1000, size)
    expect(moved.racks!.filter((r) => r.id !== 'c').map((r) => [r.x, r.y])).toEqual([[3000, 3000], [3000, 7000]])
    // 'b' entraría en la zona libre: se mueven sólo en X
    const frenado = moveRacksBy(plan, ['a', 'b'], 1000, 9000, size)
    expect(frenado.racks!.find((r) => r.id === 'b')).toMatchObject({ x: 3000, y: 6000 })
  })

  it('un rack con altura y niveles propios suma sus posiciones', () => {
    const plan = { ...zoned(40_000, 20_000), racks: [rack({ id: 'a' }), rack({ id: 'b', y: 6000 })] }
    const config = { ...DEFAULT_CONFIGURATION, levels: 3 }
    const antes = buildDepot(plan, config, DEFAULT_LAYOUT).positions
    const alto = { ...plan, racks: [plan.racks[0], { ...plan.racks[1], levels: 5, height: 8000 }] }
    const despues = buildDepot(alto, config, DEFAULT_LAYOUT)
    expect(despues.positions).toBeGreaterThan(antes)
    expect(despues.racks[1].structure.config.height).toBe(8000)
  })
})

describe('partir y unir racks', () => {
  const size = { width: 2700, depth: 1100, upright: 100, backToBackGap: 200 }
  const plan = (racks: RackPlacement[]): Plan => ({ ...zoned(60_000, 20_000), racks })
  const base: RackPlacement = { id: 'a', x: 2000, y: 2000, orientation: 'x', modules: 10, length: 0, depth: 0, pair: true }

  it('partir deja dos racks seguidos con los módulos repartidos', () => {
    const out = splitRack(plan([base]), 'a', 4, size)!
    const [first, second] = out.plan.racks!
    expect([first.modules, second.modules]).toEqual([4, 6])
    expect(second.x).toBe(first.x + first.length)
    expect(second.y).toBe(first.y)
    expect(second.pair).toBe(true)
    expect(out.ids).toEqual([first.id, second.id])
  })
  it('las piezas propias de cada módulo quedan en la mitad que les toca', () => {
    const out = splitRack(plan([{ ...base, mods: { 1: { width: 1800 }, 7: { beamId: 'V160' } }, frameHeights: { 4: 8000, 9: 7000 } }]), 'a', 4, size)!
    const [first, second] = out.plan.racks!
    expect(first.mods).toEqual({ 1: { width: 1800 } })
    expect(second.mods).toEqual({ 3: { beamId: 'V160' } })
    expect(first.frameHeights).toEqual({ 4: 8000 })
    expect(second.frameHeights).toEqual({ 0: 8000, 5: 7000 })
  })
  it('un rack de un solo módulo no se parte', () => {
    expect(splitRack(plan([{ ...base, modules: 1 }]), 'a', 1, size)).toBeNull()
  })
  it('unir vuelve a dejar un solo rack con todos los módulos', () => {
    const cut = splitRack(plan([base]), 'a', 4, size)!
    const out = joinRacks(cut.plan, cut.ids, size)!
    expect(out.plan.racks).toHaveLength(1)
    expect(out.plan.racks![0].modules).toBe(10)
    expect(out.plan.racks![0].x).toBe(2000)
  })
  it('no une racks de otra fila ni de distinta altura', () => {
    const other: RackPlacement = { ...base, id: 'b', y: 9000 }
    expect(joinRacks(plan([base, other]), ['a', 'b'], size)).toBeNull()
    const cut = splitRack(plan([base]), 'a', 4, size)!
    const tall = { ...cut.plan, racks: cut.plan.racks!.map((r, i) => (i === 1 ? { ...r, height: 9000 } : r)) }
    expect(joinRacks(tall, cut.ids, size)).toBeNull()
  })
})

describe('módulo inicial y módulos de continuación', () => {
  const size = { width: 2700, depth: 1100, upright: 100, backToBackGap: 200 }
  const plan = (racks: RackPlacement[]): Plan => ({ ...zoned(60_000, 20_000), racks })
  const one: RackPlacement = { id: 'a', x: 10_000, y: 5000, orientation: 'x', modules: 1, length: 0, depth: 0, pair: false }

  it('sumar un módulo al final alarga el rack sin moverlo', () => {
    const out = extendRack(plan([one]), 'a', 'end', size)!
    expect(out.racks![0]).toMatchObject({ modules: 2, x: 10_000, length: 2 * 2700 + 3 * 100 })
  })
  it('sumar un módulo al principio corre el arranque para ese lado y deja el final donde estaba', () => {
    const before = fitPlacement(one, size)
    const out = extendRack(plan([one]), 'a', 'start', size)!
    const r = out.racks![0]
    expect(r.modules).toBe(2)
    expect(r.x).toBe(10_000 - 2800)
    expect(r.x + r.length).toBe(before.x + before.length)
  })
  it('al sumar al principio, las piezas propias siguen en el mismo módulo', () => {
    const out = extendRack(plan([{ ...one, modules: 2, mods: { 1: { width: 1800 } }, frameHeights: { 2: 8000 } }]), 'a', 'start', size)!
    expect(out.racks![0].mods).toEqual({ 2: { width: 1800 } })
    expect(out.racks![0].frameHeights).toEqual({ 3: 8000 })
  })
  it('no suma un módulo si se sale del depósito', () => {
    expect(extendRack(plan([{ ...one, x: 57_000 }]), 'a', 'end', size)).toBeNull()
  })
  it('un módulo pegado a continuación de otro se une y comparte el parante', () => {
    const first = fitPlacement(one, size)
    // lo dejo un poco corrido y desalineado, como al soltarlo con el mouse
    const loose: RackPlacement = { ...one, id: 'b', x: first.x + first.length + 250, y: 5120 }
    const out = attachRack(plan([one, loose]), 'b', size)!
    expect(out.plan.racks).toHaveLength(1)
    const r = out.plan.racks![0]
    expect(r.modules).toBe(2)
    expect([r.x, r.y]).toEqual([10_000, 5000])                 // el primero no se movió
    expect(r.length).toBe(2 * 2700 + 3 * 100)                  // tres parantes, no cuatro
    expect(out.id).toBe('a')
  })
  it('también se une si se pega antes, sin mover al que ya estaba', () => {
    const loose: RackPlacement = { ...one, id: 'b', x: 10_000 - 2900 - 300, y: 4900 }
    const r = attachRack(plan([one, loose]), 'b', size)!.plan.racks![0]
    expect(r.modules).toBe(2)
    expect(r.x + r.length).toBe(10_000 + 2900)                 // el final del original quedó en su lugar
  })
  it('no une si está lejos, en otra fila o es de otro tipo', () => {
    expect(attachRack(plan([one, { ...one, id: 'b', x: 20_000 }]), 'b', size)).toBeNull()
    expect(attachRack(plan([one, { ...one, id: 'b', x: 12_950, y: 9000 }]), 'b', size)).toBeNull()
    expect(attachRack(plan([one, { ...one, id: 'b', x: 12_950, pair: true }]), 'b', size)).toBeNull()
  })
})

describe('sacar un solo módulo de un rack', () => {
  const size = { width: 2700, depth: 1100, upright: 100, backToBackGap: 200 }
  const plan = (racks: RackPlacement[]): Plan => ({ ...zoned(60_000, 20_000), racks: racks.map((r) => fitPlacement(r, size)) })
  const base: RackPlacement = { id: 'a', x: 2000, y: 2000, orientation: 'x', modules: 5, length: 0, depth: 0, pair: false }
  it('uno del medio: quedan dos racks, sin mover nada', () => {
    const out = removeRackModule(plan([{ ...base, mods: { 3: { beamId: 'V160' } }, frameHeights: { 4: 8000 } }]), 'a', 2, size)
    const [first, second] = out.plan.racks!
    expect([first.modules, second.modules]).toEqual([2, 2])
    expect(first.x).toBe(2000)
    // el segundo arranca donde estaba el pórtico 3 (después del hueco del módulo sacado)
    expect(second.x).toBe(2000 + 3 * (2700 + 100))
    expect(second.mods).toEqual({ 0: { beamId: 'V160' } })
    expect(second.frameHeights).toEqual({ 1: 8000 })
    expect(out.ids).toEqual(['a', second.id])
  })
  it('el de una punta: el rack se acorta', () => {
    const a = removeRackModule(plan([base]), 'a', 4, size)
    expect(a.plan.racks!.map((r) => [r.x, r.modules])).toEqual([[2000, 4]])
    const b = removeRackModule(plan([base]), 'a', 0, size)
    expect(b.plan.racks!.map((r) => [r.x, r.modules])).toEqual([[2000 + 2800, 4]])
    expect(b.ids).toEqual(['a'])
  })
  it('con un solo módulo se va el rack', () => {
    expect(removeRackModule(plan([{ ...base, modules: 1 }]), 'a', 0, size).plan.racks).toEqual([])
  })
})

describe('la zona de racks es opcional', () => {
  const size = { width: 2700, depth: 1100, upright: 100, backToBackGap: 200 }
  it('sin zona marcada se llena todo el depósito y los racks a mano van donde se quiera', async () => {
    const { autoLayout, DEFAULT_LAYOUT } = await import('./layout')
    const { addRack, blockedReason, fitPlacement } = await import('./racks')
    const bare = rectanglePlan(40_000, 20_000)
    expect(autoLayout(bare, size, DEFAULT_LAYOUT).placements.length).toBeGreaterThan(0)
    const r = fitPlacement({ id: 'a', x: 5000, y: 5000, orientation: 'x', modules: 3, length: 0, depth: 0, pair: false }, size)
    expect(blockedReason(bare, r)).toBeNull()
    expect(addRack(bare, size).id).not.toBe('')
    // con una zona: el llenado va adentro; a mano, afuera también se puede
    const withZone = { ...bare, rackAreas: [{ id: 'z', x: 2000, y: 2000, w: 20_000, d: 10_000, name: 'Zona A' }] }
    expect(blockedReason(withZone, r)).toBeNull()
    expect(blockedReason(withZone, { ...r, x: 26_000 })).toBeNull()
    expect(addRack(withZone, size).id).not.toBe('')
    const auto = autoLayout(withZone, size, DEFAULT_LAYOUT)
    expect(auto.placements.length).toBeGreaterThan(0)
    expect(auto.placements.every((p) => p.x >= 2000 && p.x + p.length <= 22_000)).toBe(true)
    // todo el depósito como zona
    expect(wholeDepotArea(bare).rackAreas).toEqual([expect.objectContaining({ x: 0, y: 0, w: 40_000, d: 20_000 })])
  })
})

describe('puertas en tabiques', () => {
  it('una puerta va sobre el tabique más cercano, se queda con él y se va con él', async () => {
    const { doorEdge, doorSpan, doorWall, nearestDoorSpot, doorLabel } = await import('./doors')
    const { removeItem, removeVertex } = await import('./edit')
    const base = rectanglePlan(40_000, 20_000)
    const plan = { ...base, walls: [{ id: 'w1', a: { x: 10_000, y: 5000 }, b: { x: 10_000, y: 15_000 }, thickness: 150, height: 2500 }] }
    // cerca del tabique (y lejos del contorno): va en el tabique, a mitad de camino
    const spot = nearestDoorSpot(plan, { x: 10_300, y: 10_000 }, 1500)!
    expect(spot).toMatchObject({ edge: -1, wall: 'w1' })
    expect(spot.t).toBeCloseTo(0.5, 2)
    // cerca de la pared del contorno: va en la pared
    expect(nearestDoorSpot(plan, { x: 20_000, y: 200 }, 1500)).toMatchObject({ edge: 0 })
    const door = { id: 'd1', ...spot, width: 900, height: 2100, kind: 'puerta' as const, color: '#1e4d26' }
    const withDoor = { ...plan, doors: [door] }
    expect(doorEdge(withDoor, door)!.a).toEqual({ x: 10_000, y: 5000 })
    expect(doorSpan(withDoor, door)!.c).toEqual({ x: 10_000, y: 10_000 })
    expect(doorWall(withDoor, door)).toEqual({ height: 2500, thickness: 150 })
    expect(doorLabel(door)).toBe('PUERTA 0,9 m')
    expect(doorLabel({ ...door, name: 'Oficina' })).toBe('OFICINA')
    // cambiar el contorno no la toca; borrar el tabique se la lleva
    expect(removeVertex({ ...withDoor, outline: { points: [...base.outline.points, { x: 20_000, y: 25_000 }], sags: [0, 0, 0, 0, 0] } }, 4).doors).toEqual([door])
    expect(removeItem(withDoor, 'wall', 'w1').doors).toEqual([])
  })
})

describe('racks girados en ángulo', () => {
  const plan = zoned(30_000, 20_000)

  it('el ángulo se normaliza a (−180, 180] y con 0 desaparece', () => {
    expect(normalizeAngle(135)).toBe(135)
    expect(normalizeAngle(-180)).toBe(180)
    expect(normalizeAngle(360)).toBe(0)
    expect(normalizeAngle(-270)).toBe(90)
    const p = { ...plan, racks: [rack()] }
    expect(setRackAngle(p, 'a', 30).racks![0].angle).toBe(30)
    expect(setRackAngle(setRackAngle(p, 'a', 30), 'a', 0).racks![0]).not.toHaveProperty('angle')
  })

  it('gira sobre su centro: el centro no se mueve y las esquinas sí', () => {
    const r = rack({ angle: 45 })
    const c0 = placementCenter(rack()), c1 = placementCenter(r)
    expect(c1).toEqual(c0)
    const f = placementPolygon(r)
    expect(f).toHaveLength(4)
    // la diagonal de las esquinas opuestas mide lo mismo que la del rectángulo derecho
    const b = placementRect(rack())
    expect(Math.hypot(f[2].x - f[0].x, f[2].y - f[0].y)).toBeCloseTo(Math.hypot(b.w, b.h), 3)
    expect(f[1].y).toBeGreaterThan(f[0].y) // 45° horario: la punta derecha baja
  })

  it('dos racks se pisan sólo si de verdad se cruzan sus siluetas giradas', () => {
    const a = rack({ x: 2000, y: 2000 })
    // derecho al lado: no se pisan por el rectángulo
    const b = rack({ id: 'b', x: 2000, y: 3100 })
    expect(footOverlap(footprint(a), footprint(b))).toBe(false)
    // el mismo girado 20° cruza al de al lado
    expect(footOverlap(footprint({ ...a, angle: 20 }), footprint(b))).toBe(true)
    // y uno girado lejos no toca
    expect(footOverlap(footprint({ ...a, angle: 20 }), footprint(rack({ id: 'c', x: 2000, y: 8000 })))).toBe(false)
    const issues = rackIssues(plan, [{ ...a, angle: 20 }, b])
    expect(issues.a).toBe('Se pisa con otro rack')
  })

  it('girado contra la pared queda afuera; derecho en el mismo lugar no', () => {
    const r = rack({ x: 100, y: 500 })
    expect(rackIssues(plan, [r]).a).toBeUndefined()
    expect(rackIssues(plan, [{ ...r, angle: 30 }]).a).toBe('Queda fuera del depósito')
  })

  it('se pega a la pared más cercana con la espalda contra ella y el pasillo pedido', () => {
    // un tabique en diagonal (45°) cerca del rack
    const diag = { ...plan, walls: [{ id: 'w', a: { x: 4000, y: 12_000 }, b: { x: 14_000, y: 2000 }, thickness: 150 }] }
    const r = rack({ x: 9000, y: 9000, modules: 2 })
    const w = nearestWall(diag, placementCenter(r))!
    expect(w.angle).toBeCloseTo(-45, 3)
    const snapped = snapRackToWall({ ...diag, racks: [r] }, 'a', 200).racks![0]
    // paralelo al tabique, sin cambiar de orientación, con la espalda (hacia −y, girada) mirando al tabique (que queda arriba a la izquierda)
    expect(snapped.orientation).toBe('x')
    expect(placementAngle(snapped)).toBeCloseTo(-45, 3)
    // su centro queda a fondo/2 + pasillo + medio espesor del eje del tabique
    const c = placementCenter(snapped), w2 = nearestWall(diag, c)!
    expect(w2.dist).toBeCloseTo(snapped.depth / 2 + 200 + 75, 0)
    // y no se pisa ni queda afuera
    expect(rackIssues(diag, [snapped]).a).toBeUndefined()
  })

  it('duplicar y sumar módulo siguen el giro del rack', () => {
    const p = { ...plan, racks: [rack({ x: 8000, y: 8000, angle: 90 })] }
    const d = duplicateRack(p, 'a', 1000)
    const copy = d.plan.racks![1]
    // a 90°, "al lado" (profundidad + pasillo) es hacia −x
    expect(copy.x).toBe(8000 - 2000)
    expect(copy.y).toBe(8000)
    expect(rackIssues(d.plan, d.plan.racks!)).toEqual({})
  })
})
