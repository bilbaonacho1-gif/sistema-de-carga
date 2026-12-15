import { describe, expect, it } from 'vitest'
import { buildDepot, moduleSize, placementStructure } from '../plan/depot'
import { rectanglePlan } from '../plan/geometry'
import { DEFAULT_LAYOUT } from '../plan/layout'
import { attachRack, fitPlacement, moduleTypeAt, rackDims, setModuleType } from '../plan/racks'
import type { RackPlacement } from '../plan/types'
import { activeModuleId, addModule, addSavedModule, configFor, moduleList, packModule, readSavedModule, removeModule, renameModule, selectModule, withOwnLoads } from './modules'
import type { RackConfiguration } from './types'
import { DEFAULT_CONFIGURATION } from './technicalSpecs'
import { wholeDepotArea } from '../plan/edit'
/** Depósito rectangular con todo marcado como zona de racks. */
const zoned = (l: number, w: number) => wholeDepotArea(rectanglePlan(l, w))


const rack = (over: Partial<RackPlacement> = {}): RackPlacement => ({ id: 'r1', x: 2000, y: 2000, orientation: 'x', modules: 3, length: 0, depth: 0, pair: false, ...over })

describe('módulos del proyecto (A, B, C…)', () => {
  it('un proyecto sin módulos creados tiene uno solo, el A, y todo sigue como antes', () => {
    const c = DEFAULT_CONFIGURATION
    expect(moduleList(c).map((m) => m.name)).toEqual(['A'])
    expect(configFor(c, undefined)).toBe(c)
    expect(configFor(c, 'no-existe')).toBe(c)
    expect(moduleSize(c).size.types).toBeUndefined()
  })

  it('crear un módulo copia el que se está editando y pasa a editar el nuevo', () => {
    const b = addModule(DEFAULT_CONFIGURATION)
    expect(moduleList(b).map((m) => m.name)).toEqual(['A', 'B'])
    expect(activeModuleId(b)).toBe('B')
    // se cambia el B: el A queda como estaba
    const edited = { ...b, height: 9000, width: 2300 }
    expect(configFor(edited, 'A').height).toBe(DEFAULT_CONFIGURATION.height)
    expect(configFor(edited, 'B').height).toBe(9000)
    // volver a editar el A guarda el B en la lista
    const back = selectModule(edited, 'A')
    expect([back.height, back.width]).toEqual([DEFAULT_CONFIGURATION.height, DEFAULT_CONFIGURATION.width])
    expect(configFor(back, 'B')).toMatchObject({ height: 9000, width: 2300 })
    expect(moduleList(back).find((m) => m.id === 'B')!.spec.height).toBe(9000)
  })

  it('cada rack sale con las medidas de su módulo, y cambiar el módulo los cambia a todos', () => {
    let c = addModule(DEFAULT_CONFIGURATION)                 // B, en edición
    c = { ...c, height: 9000, width: 1800, depth: 1000, levels: 5 }
    const size = moduleSize(c).size
    expect(Object.keys(size.types!)).toEqual(['A', 'B'])
    const a = rack({ id: 'a' }), b = rack({ id: 'b', type: 'B' })
    // un rack sin módulo usa el primero (A), aunque se esté editando el B
    expect(rackDims(a, size).width).toBe(DEFAULT_CONFIGURATION.width)
    expect(rackDims(b, size)).toMatchObject({ width: 1800, depth: 1000 })
    expect(fitPlacement(b, size).length).toBeLessThan(fitPlacement(a, size).length)
    expect(placementStructure(c, a).config.height).toBe(DEFAULT_CONFIGURATION.height)
    expect(placementStructure(c, b).config).toMatchObject({ height: 9000, width: 1800, levels: 5 })
    // se le cambia el alto al módulo B: su rack lo sigue
    const taller = { ...c, height: 10_000 }
    expect(placementStructure(taller, b).config.height).toBe(10_000)
    expect(placementStructure(taller, a).config.height).toBe(DEFAULT_CONFIGURATION.height)
    // lo propio de un rack sigue mandando sobre su módulo
    expect(placementStructure(taller, { ...b, height: 7000 }).config.height).toBe(7000)
  })

  it('los accesorios y los colores son de cada módulo', () => {
    const a0 = { ...DEFAULT_CONFIGURATION, accessories: { ...DEFAULT_CONFIGURATION.accessories, beamColor: 'rojo' as const, backMesh: false } }
    let c = addModule(a0)                                    // B, en edición: arranca con los del A
    expect(c.accessories).toEqual(a0.accessories)
    c = { ...c, accessories: { ...c.accessories, beamColor: 'azul' as const, uprightColor: 'naranja' as const, backMesh: true } }
    expect(placementStructure(c, rack({ type: 'B' })).accessories).toMatchObject({ beamColor: 'azul', uprightColor: 'naranja', backMesh: true })
    expect(placementStructure(c, rack({ type: 'A' })).accessories).toMatchObject({ beamColor: 'rojo', backMesh: false })
    // al volver a editar el A, se ven los suyos; y los del B quedaron guardados
    const back = selectModule(c, 'A')
    expect(back.accessories).toMatchObject({ beamColor: 'rojo', backMesh: false })
    expect(placementStructure(back, rack({ type: 'B' })).accessories.beamColor).toBe('azul')
    // un módulo guardado antes de este cambio (sin accesorios propios) no se rompe
    const old = { ...back, moduleTypes: back.moduleTypes!.map((m) => (m.id === 'B' ? { ...m, spec: { ...m.spec, accessories: undefined } } : m)) }
    expect(placementStructure(old, rack({ type: 'B' })).accessories.beamColor).toBe('rojo')
  })

  it('el depósito se llena con el módulo elegido, o cada zona con el suyo', () => {
    let c = addModule(DEFAULT_CONFIGURATION)
    c = { ...c, width: 1800, height: 8000 }                  // B: más corto y más alto
    const plan = { ...zoned(40_000, 20_000), wallHeight: 12_000 }
    const all = buildDepot({ ...plan, racks: undefined }, c, DEFAULT_LAYOUT)
    expect(all.layout.placements.every((p) => p.type === 'A')).toBe(true)
    const withB = buildDepot({ ...plan, racks: undefined }, c, { ...DEFAULT_LAYOUT, type: 'B' })
    expect(withB.layout.placements.every((p) => p.type === 'B')).toBe(true)
    expect(withB.racks.every((r) => r.structure.config.height === 8000)).toBe(true)
    // con vigas más cortas entran más módulos por fila
    expect(withB.layout.placements[0].modules).toBeGreaterThan(all.layout.placements[0].modules)
    const zones = buildDepot({ ...plan, racks: undefined, rackAreas: [
      { id: 'z1', x: 1000, y: 1000, w: 15_000, d: 18_000, name: 'Zona A' },
      { id: 'z2', x: 22_000, y: 1000, w: 15_000, d: 18_000, name: 'Zona B', type: 'B' },
    ] }, c, DEFAULT_LAYOUT)
    expect(new Set(zones.layout.placements.filter((p) => p.x < 20_000).map((p) => p.type))).toEqual(new Set(['A']))
    expect(new Set(zones.layout.placements.filter((p) => p.x > 20_000).map((p) => p.type))).toEqual(new Set(['B']))
  })

  it('dos racks pegados se unen aunque sean de distinto módulo: comparten el pórtico de la unión', () => {
    let c = addModule(DEFAULT_CONFIGURATION)
    c = { ...c, width: 1800 }                                 // B: viga más corta
    const size = moduleSize(c).size
    const first = fitPlacement(rack({ id: 'a', modules: 2 }), size)
    const next = (type?: string) => fitPlacement(rack({ id: 'b', modules: 2, x: first.x + first.length + 100, ...(type ? { type } : {}) }), size)
    expect(attachRack({ ...zoned(60_000, 20_000), racks: [first, next()] }, 'b', size)).not.toBeNull()
    expect(attachRack({ ...zoned(60_000, 20_000), racks: [first, next('A')] }, 'b', size)).not.toBeNull()
    const mixed = attachRack({ ...zoned(60_000, 20_000), racks: [first, next('B')] }, 'b', size)!
    expect(mixed).not.toBeNull()
    // queda UN rack de 4 módulos: los dos primeros A y los otros dos B
    expect(mixed.plan.racks).toHaveLength(1)
    const r = mixed.plan.racks![0]
    expect(r.modules).toBe(4)
    expect([0, 1, 2, 3].map((k) => moduleTypeAt(r, k, size))).toEqual(['A', 'A', 'B', 'B'])
    // 5 pórticos (no 6): el de la unión es uno solo
    const s = placementStructure(c, r)
    expect(s.frames).toHaveLength(5)
    expect(s.modules.map((m) => m.width)).toEqual([DEFAULT_CONFIGURATION.width, DEFAULT_CONFIGURATION.width, 1800, 1800])
    expect(r.length).toBe(2 * DEFAULT_CONFIGURATION.width + 2 * 1800 + 5 * s.upright.faceWidth)
  })

  it('en una misma fila cada módulo puede ir con un módulo distinto del proyecto (A, B, C…)', () => {
    let c = addModule(DEFAULT_CONFIGURATION)                  // B (se está editando)
    c = { ...c, width: 1800, height: 8000, levels: 5, palletWeight: 500, accessories: { ...c.accessories, decking: 'wood' as const } }
    c = selectModule(c, 'A')                                  // se vuelve a editar el A: el B queda guardado
    const size = moduleSize(c).size
    let r = fitPlacement(rack({ id: 'a', modules: 3 }), size)
    r = setModuleType(r, 1, 'B', size)
    expect(r.mods).toEqual({ 1: { type: 'B' } })
    const s = placementStructure(c, r)
    const A = DEFAULT_CONFIGURATION
    // el del medio mide lo de B; los pórticos son 4 y los dos que lo sostienen suben a la altura de B
    expect(s.modules.map((m) => m.width)).toEqual([A.width, 1800, A.width])
    expect(s.frames.map((f) => f.height)).toEqual([A.height, 8025, 8025, A.height])
    expect(s.modules[1].levels).toHaveLength(5)
    expect(s.modules[0].levels).toHaveLength(A.levels)
    // y lleva su carga y sus accesorios (no los de la fila)
    expect(s.modules[1].own?.config.palletWeight).toBe(500)
    expect(s.modules[0].own).toBeUndefined()
    const beamsB = s.modules[1].levels.filter((l) => l.hasBeam).length
    expect(s.counts.deckWood).toBe(beamsB * s.modules[1].palletsPerModule)
    const only = (type: string) => placementStructure(c, fitPlacement(rack({ id: 'x', modules: 1, type }), size)).totalCapacity
    expect(s.totalCapacity).toBe(2 * only('A') + only('B'))
    // volver a ponerlo como la fila lo deja como el resto
    expect(setModuleType(r, 1, 'A', size).mods).toBeUndefined()
    expect(setModuleType(r, 1, 'A', size).length).toBe(fitPlacement(rack({ id: 'a', modules: 3 }), size).length)
  })

  it('renombrar y borrar: siempre queda uno, y los racks del borrado pasan al primero', () => {
    let c = addModule(addModule(DEFAULT_CONFIGURATION))      // A, B, C (editando C)
    c = renameModule(c, 'B', 'Túnel')
    expect(moduleList(c).map((m) => m.name)).toEqual(['A', 'Túnel', 'C'])
    c = removeModule(c, 'C')
    expect(moduleList(c).map((m) => m.id)).toEqual(['A', 'B'])
    expect(activeModuleId(c)).toBe('A')
    // un rack que era del C ahora sale con el A
    expect(placementStructure(c, rack({ type: 'C' })).config.height).toBe(DEFAULT_CONFIGURATION.height)
    c = removeModule(removeModule(c, 'B'), 'A')
    expect(moduleList(c)).toHaveLength(1)
    // el que sigue después de borrar no repite letra
    expect(moduleList(addModule(addModule(removeModule(addModule(addModule(DEFAULT_CONFIGURATION)), 'B')))).map((m) => m.name)).toEqual(['A', 'C', 'D', 'E'])
  })
})

describe('el pallet y la carga son de cada módulo', () => {
  it('cada módulo guarda su peso, su pallet y sus pallets por módulo', () => {
    let c: RackConfiguration = { ...DEFAULT_CONFIGURATION, palletWeight: 1000, palletsPerModule: 2 }
    c = addModule(c) // B, copia de A
    c = { ...c, palletWeight: 500, palletsPerModule: 3, palletTypeId: 'custom', customPallet: { front: 800, deep: 1200, height: 144 }, load: { mode: 'boxes', boxW: 400, boxD: 300, boxH: 300, boxKg: 10, maxHeight: 1500 } }
    const a = configFor(c, 'A'), b = configFor(c, 'B')
    expect([a.palletWeight, a.palletsPerModule, a.palletTypeId]).toEqual([1000, 2, DEFAULT_CONFIGURATION.palletTypeId])
    expect(a.customPallet).toEqual(DEFAULT_CONFIGURATION.customPallet)
    expect(a.load).toBeUndefined()
    expect([b.palletWeight, b.palletsPerModule, b.palletTypeId]).toEqual([500, 3, 'custom'])
    // al volver al A, lo del B queda guardado y arriba queda lo del A
    const back = selectModule(c, 'A')
    expect(back.palletWeight).toBe(1000)
    expect(back.load).toBeUndefined()
    expect(configFor(back, 'B').load?.mode).toBe('boxes')
  })

  it('lo vacío de un módulo no se hereda del otro después de guardar y abrir', () => {
    let c: RackConfiguration = { ...DEFAULT_CONFIGURATION }
    c = addModule(c)
    c = { ...c, load: { mode: 'boxes', boxW: 400, boxD: 300, boxH: 300, boxKg: 10, maxHeight: 1500 }, beamElevations: [1500, 3000] }
    const opened = JSON.parse(JSON.stringify(c)) as RackConfiguration
    expect(configFor(opened, 'A').load).toBeUndefined()
    expect(configFor(opened, 'A').beamElevations).toBeUndefined()
    expect(selectModule(opened, 'A').load).toBeUndefined()
  })

  it('un módulo guardado sin carga se queda con la que había cuando se cambia la de otro', () => {
    let c: RackConfiguration = { ...DEFAULT_CONFIGURATION, palletWeight: 1200 }
    c = addModule(c)
    // como venía guardado antes: el A sin datos de carga
    c = { ...c, moduleTypes: c.moduleTypes!.map((m) => { const { palletTypeId: _t, customPallet: _c, palletWeight: _w, palletsPerModule: _p, load: _l, ...spec } = m.spec; return { ...m, spec } }) }
    expect(configFor(c, 'A').palletWeight).toBe(1200)
    const changed = { ...withOwnLoads(c), palletWeight: 700 }
    expect(configFor(changed, 'A').palletWeight).toBe(1200)
    expect(configFor(changed, 'B').palletWeight).toBe(700)
  })
})

describe('la capacidad del depósito con módulos de distinta carga', () => {
  it('cada rack suma con el peso de su módulo, y en el plano lleva sus pallets', () => {
    let c: RackConfiguration = { ...DEFAULT_CONFIGURATION, palletWeight: 1000, palletsPerModule: 2, floorStorage: true, levels: 3 }
    c = addModule(c)
    c = { ...c, palletWeight: 400, palletsPerModule: 3 }
    const plan = { ...zoned(30000, 20000), racks: [rack({ id: 'a', type: 'A', modules: 2 }), rack({ id: 'b', type: 'B', y: 8000, modules: 1 })] }
    const depot = buildDepot(plan, c, DEFAULT_LAYOUT)
    const [ra, rb] = depot.racks
    expect(ra.structure.config.palletWeight).toBe(1000)
    expect(rb.structure.config.palletWeight).toBe(400)
    expect(depot.capacity).toBe(ra.structure.positionsAvailable * 1000 + rb.structure.positionsAvailable * 400)
    const { size } = moduleSize(c)
    expect(size.types!.A.pallets).toBe(2)
    expect(size.types!.B.pallets).toBe(3)
  })
})

describe('módulos guardados en la cuenta', () => {
  it('se guarda el que se edita y se suma a otro proyecto como un módulo más', () => {
    const origin: RackConfiguration = { ...DEFAULT_CONFIGURATION, width: 1800, height: 8000, levels: 5, palletWeight: 700 }
    const saved = readSavedModule(JSON.parse(JSON.stringify(packModule(origin))))!
    expect(saved.spec.width).toBe(1800)
    const other: RackConfiguration = { ...DEFAULT_CONFIGURATION }
    const next = addSavedModule(other, 'Liviano', saved)
    expect(moduleList(next).map((m) => m.name)).toEqual(['A', 'Liviano'])
    expect([next.width, next.height, next.levels, next.palletWeight]).toEqual([1800, 8000, 5, 700])
    // el A del proyecto sigue como estaba
    expect(configFor(next, 'A').width).toBe(DEFAULT_CONFIGURATION.width)
    // usarlo dos veces no repite el nombre
    expect(moduleList(addSavedModule(next, 'Liviano', saved)).map((m) => m.name)).toEqual(['A', 'Liviano', 'Liviano 2'])
  })

  it('lo que no es un módulo no se lee', () => {
    expect(readSavedModule(null)).toBeNull()
    expect(readSavedModule({ spec: { width: 'x' } })).toBeNull()
  })

  it('las piezas propias que usa viajan con el módulo', () => {
    const mine = { id: 'mp-1', name: 'Parante mío', faceWidth: 120, depth: 90, thickness: 2.5, maxLoad: 9000, maxHeight: 12000 }
    const origin = { ...DEFAULT_CONFIGURATION, uprightId: 'mp-1', customProfiles: { uprights: [mine], beams: [] } } as unknown as RackConfiguration
    const saved = readSavedModule(JSON.parse(JSON.stringify(packModule(origin))))!
    const next = addSavedModule({ ...DEFAULT_CONFIGURATION }, 'Con parante', saved)
    expect(next.uprightId).toBe('mp-1')
    expect(next.customProfiles?.uprights.map((u) => u.id)).toEqual(['mp-1'])
  })
})

describe('perfil de viga de cada nivel', () => {
  it('cada plano de vigas puede llevar su perfil; la lista de materiales, la altura libre y el aviso de carga lo toman', async () => {
    const { calculateRackStructure } = await import('./calculateRackStructure')
    const { BEAM_PROFILES } = await import('./technicalSpecs')
    const strong = [...BEAM_PROFILES].sort((a, b) => b.height - a.height)[0], light = [...BEAM_PROFILES].sort((a, b) => a.height - b.height)[0]
    const base: RackConfiguration = { ...DEFAULT_CONFIGURATION, levels: 4, floorStorage: true, positions: 6, beamId: strong.id }
    const s = calculateRackStructure({ ...base, levelBeamIds: [null, null, light.id] })
    const planes = s.modules[0].levels.filter((l) => l.hasBeam)
    expect(planes.map((l) => (l.beam ?? s.modules[0].beam).id)).toEqual([strong.id, strong.id, light.id])
    const names = s.materials.filter((l) => l.code.startsWith('VIGA-')).map((l) => `${l.code.split('-')[1]}:${l.qty}`)
    expect(names).toContain(`${light.id}:${2 * s.modules.length}`)
    expect(names).toContain(`${strong.id}:${4 * s.modules.length}`)
    // sin perfiles propios, todas iguales
    const t = calculateRackStructure(base)
    expect(t.modules[0].levels.some((l) => l.beam)).toBe(false)
    // un perfil que no existe se ignora
    expect(calculateRackStructure({ ...base, levelBeamIds: ['no-existe'] }).config.levelBeamIds).toBeUndefined()
  })
})

describe('cuánto aguanta cada viga, puesto a mano', () => {
  it('reemplaza la tabla de fábrica para ese perfil (cada perfil con el suyo) y se usa en el cálculo', async () => {
    const { calculateRackStructure } = await import('./calculateRackStructure')
    const { beamCapacityForSpan } = await import('./rules')
    const { BEAM_PROFILES } = await import('./technicalSpecs')
    const big = [...BEAM_PROFILES].sort((a, b) => b.height - a.height)[0], small = [...BEAM_PROFILES].sort((a, b) => a.height - b.height)[0]
    // un largo que la tabla no cubre: la viga "no aguanta nada" y salta el aviso
    const base: RackConfiguration = { ...DEFAULT_CONFIGURATION, width: 3600, beamId: big.id, palletWeight: 1500 }
    const a = calculateRackStructure(base)
    expect(beamCapacityForSpan(a.beam, 3600)).toBe(0)
    expect(a.warnings.some((w) => w.code.startsWith('beam-'))).toBe(true)
    // con lo que aguanta puesto a mano, deja de avisar
    const b = calculateRackStructure({ ...base, beamLoads: { [big.id]: 5000, [small.id]: 1200 } })
    expect(beamCapacityForSpan(b.beam, 3600)).toBe(5000)
    expect(b.warnings.some((w) => w.code.startsWith('beam-'))).toBe(false)
    // otro perfil tiene su propio peso: puesto en un nivel, avisa que no alcanza
    const c = calculateRackStructure({ ...base, levels: 3, beamLoads: { [big.id]: 5000, [small.id]: 1200 }, levelBeamIds: [null, small.id] })
    expect(c.warnings.find((w) => w.code.includes('-v1'))?.message).toMatch(/viga 2/)
    // un perfil que no existe se descarta
    expect(calculateRackStructure({ ...base, beamLoads: { nada: 3000 } }).config.beamLoads).toBeUndefined()
  })
})

describe('garra de cada viga', () => {
  it('cada plano puede ir con garra tope; la lista de materiales la separa', async () => {
    const { calculateRackStructure } = await import('./calculateRackStructure')
    const base: RackConfiguration = { ...DEFAULT_CONFIGURATION, levels: 4, floorStorage: true, positions: 6 }
    const s = calculateRackStructure({ ...base, levelClaws: ['tope', null, null] })
    expect(s.modules[0].levels.filter((l) => l.hasBeam).map((l) => l.claw ?? 'normal')).toEqual(['tope', 'normal', 'normal'])
    const vigas = s.materials.filter((l) => l.code.startsWith('VIGA-'))
    expect(vigas.map((l) => l.name.includes('garra tope'))).toEqual(expect.arrayContaining([true, false]))
    expect(vigas.find((l) => l.name.includes('garra tope'))!.qty).toBe(2 * s.modules.length)
    expect(calculateRackStructure({ ...base, levelClaws: ['cualquiera' as 'tope'] }).config.levelClaws).toBeUndefined()
  })
})

describe('accesorios nivel por nivel', () => {
  it('el entablillado puede ir en la cantidad de tablillas que se elija, distinta en cada nivel', async () => {
    const { calculateRackStructure } = await import('./calculateRackStructure')
    const base: RackConfiguration = { ...DEFAULT_CONFIGURATION, levels: 3, floorStorage: true, positions: 4 }
    const plain = calculateRackStructure({ ...base, accessories: { ...base.accessories, decking: 'wood' } })
    const planes = plain.modules[0].levels.filter((l) => l.hasBeam).length, mods = plain.modules.length
    expect(planes).toBe(2)
    // sin elegir cantidad: una pieza por pallet, como siempre
    expect(plain.counts.deckWood).toBe(planes * mods * plain.modules[0].palletsPerModule)
    // 8 tablillas por nivel en todos; y después el de arriba con 5
    const eight = calculateRackStructure({ ...base, accessories: { ...base.accessories, decking: 'wood', deckSlats: 8 } })
    expect(eight.accessories.deckSlats).toBe(8)
    expect(eight.counts.deckWood).toBe(8 * planes * mods)
    const mixed = calculateRackStructure({ ...base, accessories: { ...base.accessories, decking: 'wood', deckSlats: 8, levels: [{}, { slats: 5 }] } })
    expect(mixed.counts.deckWood).toBe((8 + 5) * mods)
    // valores raros no rompen: negativos o enormes quedan en rango
    const odd = calculateRackStructure({ ...base, accessories: { ...base.accessories, decking: 'wood', deckSlats: -3, levels: [{ slats: 999 }, {}] } })
    expect(odd.accessories.deckSlats).toBeUndefined()
    expect(odd.accessories.levels?.[0].slats).toBe(40)
  })

  it('cada nivel elige su piso, travesaños y malla de fondo', async () => {
    const { calculateRackStructure } = await import('./calculateRackStructure')
    const base: RackConfiguration = { ...DEFAULT_CONFIGURATION, levels: 3, floorStorage: true, positions: 4 }
    const a = calculateRackStructure(base)
    const planes = a.modules[0].levels.filter((l) => l.hasBeam).length
    const ppm = a.modules[0].palletsPerModule
    const mods = a.modules.length
    // la de arriba con madera, las de abajo sin nada
    const top = planes - 1
    const levels = Array.from({ length: planes }, (_, i) => (i === top ? { decking: 'wood' as const, backMesh: true } : {}))
    const s = calculateRackStructure({ ...base, accessories: { ...base.accessories, decking: 'none', levels } })
    expect(s.counts.deckWood).toBe(ppm * mods)
    expect(s.counts.deckMesh).toBe(0)
    expect(s.counts.backMeshLevels).toBe(mods)
    expect(s.counts.backMesh).toBe(0)
    const codes = s.materials.map((l) => l.code)
    expect(codes).toContain('PISO-MAD')
    expect(codes).toContain('MALLA-FONDO-NIVEL')
    // todos con malla menos el de arriba
    const t = calculateRackStructure({ ...base, accessories: { ...base.accessories, decking: 'mesh', levels: levels.map((_, i) => (i === top ? { decking: 'none' as const } : {})) } })
    expect(t.counts.deckMesh).toBe(mods * (planes - 1)) // una malla grande por nivel
    expect(t.counts.deckWood).toBe(0)
    // basura se ignora
    expect(calculateRackStructure({ ...base, accessories: { ...base.accessories, levels: [{ decking: 'oro' as 'wood' }] } }).config.accessories?.levels).toBeUndefined()
  })
})

describe('carga distinta en cada nivel', () => {
  it('cada plano lleva su peso: vigas con el suyo, pórticos con la suma, capacidad por posición', async () => {
    const { calculateRackStructure } = await import('./calculateRackStructure')
    const base: RackConfiguration = { ...DEFAULT_CONFIGURATION, levels: 3, floorStorage: true, positions: 4, palletWeight: 1000 }
    const a = calculateRackStructure(base)
    const ppm = a.palletsPerModule
    // arriba 500 kg, abajo como siempre (1000)
    const s = calculateRackStructure({ ...base, levelWeights: [null, 500] })
    expect(s.config.levelWeights).toEqual([null, 500])
    expect(s.levelLoad).toBe(ppm * 1000)
    expect(s.maxFrameLoad).toBeLessThan(a.maxFrameLoad)
    const perLevel = s.positions.length / 3
    expect(s.totalCapacity).toBe(perLevel * 1000 + perLevel * 1000 + perLevel * 500)
    expect(a.totalCapacity).toBe(s.positions.length * 1000)
    // la carga por nivel viaja con el módulo
    const packed = packModule({ ...base, levelWeights: [null, 500] })
    expect(packed.spec.levelWeights).toEqual([null, 500])
    // basura afuera
    expect(calculateRackStructure({ ...base, levelWeights: ['x' as unknown as number] }).config.levelWeights).toBeUndefined()
  })
})

describe('cada pallet con lo suyo', () => {
  it('un pallet puede tener su propio peso y comentario, sin cambiar a los demás', async () => {
    const { calculateRackStructure } = await import('./calculateRackStructure')
    const base: RackConfiguration = { ...DEFAULT_CONFIGURATION, levels: 3, floorStorage: true, positions: 1, palletWeight: 1000 }
    const plain = calculateRackStructure(base)
    expect(plain.palletsPerModule).toBe(2)
    // 2 pallets × 3 niveles × 1000 kg
    expect(plain.totalCapacity).toBe(6000)
    // el segundo pallet de la viga de arriba pesa 400 kg y lleva un comentario; uno del piso, 1500
    const s = calculateRackStructure({ ...base, palletLoads: { '1:1': { kg: 400, note: 'Frágil' }, '-1:0': { kg: 1500 }, 'x': { kg: 5 } as never } })
    expect(s.config.palletLoads).toEqual({ '1:1': { kg: 400, note: 'Frágil' }, '-1:0': { kg: 1500 } })
    expect(s.totalCapacity).toBe(6000 - 600 + 500)
    // el plano más cargado sigue siendo el de 2 × 1000 (el de arriba lleva 1400)
    expect(s.levelLoad).toBe(2000)
    // un pallet que se sacó deja su lugar vacío: no se dibuja ni pesa (la posición sigue existiendo)
    const full = calculateRackStructure({ ...base, positions: 6 })
    const off = calculateRackStructure({ ...base, positions: 6, palletLoads: { '0:1': { off: true } } })
    expect(full.pallets).toHaveLength(6)
    expect(off.pallets).toHaveLength(5)
    expect(off.positionsAvailable).toBe(plain.positionsAvailable)
    expect(off.totalCapacity).toBe(5000)
    // y vuelve a ser como los demás al sacarle lo propio
    expect(calculateRackStructure({ ...base, palletLoads: {} }).config.palletLoads).toBeUndefined()
  })
})

describe('medidas estándar', () => {
  it('un proyecto nuevo arranca con pórticos de 1 m de profundidad y vigas de 2,30 m', async () => {
    expect(DEFAULT_CONFIGURATION.depth).toBe(1000)
    expect(DEFAULT_CONFIGURATION.width).toBe(2300)
    // y en 2,30 m siguen entrando dos pallets por nivel
    const { calculateRackStructure } = await import('./calculateRackStructure')
    expect(calculateRackStructure({ ...DEFAULT_CONFIGURATION, positions: 1 }).palletsPerModule).toBe(2)
  })
})

describe('estantería de carga manual (sin pallets)', () => {
  it('un lugar por estante, sin pallets en el piso y la carga por estante', async () => {
    const { calculateRackStructure } = await import('./calculateRackStructure')
    // (el piso de tablillas lo propone el panel al elegir carga manual; acá viene elegido, y se puede sacar)
    const base: RackConfiguration = { ...DEFAULT_CONFIGURATION, levels: 4, floorStorage: true, positions: 4, palletWeight: 400, loadKind: 'manual', accessories: { ...DEFAULT_CONFIGURATION.accessories, decking: 'tablilla' } }
    const s = calculateRackStructure(base)
    expect(s.config.loadKind).toBe('manual')
    expect(s.config.floorStorage).toBe(false)
    expect(s.palletsPerModule).toBe(1)
    expect(s.modules[0].levels.every((l) => l.hasBeam)).toBe(true)
    // la carga del nivel es la del estante (no por la cantidad de pallets)
    expect(s.levelLoad).toBe(400)
    expect(s.totalCapacity).toBe(s.positions.length * 400)
    // estantería: viga Z con tablillas en todos los estantes
    expect(s.beam.kind).toBe('zeta')
    expect(s.accessories.decking).toBe('tablilla')
    expect(s.counts.deckSlat200 + s.counts.deckSlat150).toBeGreaterThan(0)
    expect(s.materials.some((l) => l.code.startsWith('TAB') || /tablilla/i.test(l.name))).toBe(true)
    // sin avisos de pallet (voladizo, holguras, altura libre para el pallet)
    expect(s.warnings.filter((w) => ['depth', 'overhang', 'clearance', 'pallet-weight'].includes(w.code) || w.code.startsWith('ppm') || w.code.startsWith('width'))).toEqual([])
    // se puede elegir otro piso, o sacarlo («sin» también vale en carga manual); y viaja con el módulo
    expect(calculateRackStructure({ ...base, accessories: { ...base.accessories, decking: 'mesh' } }).counts.deckMesh).toBeGreaterThan(0)
    const bare = calculateRackStructure({ ...base, accessories: { ...base.accessories, decking: 'none' } })
    expect(bare.accessories.decking).toBe('none')
    expect(bare.counts.deckSlat200 + bare.counts.deckSlat150 + bare.counts.deckMesh).toBe(0)
    expect(packModule(base).spec.loadKind).toBe('manual')
    // para pallets, todo como antes
    expect(calculateRackStructure({ ...base, loadKind: undefined }).config.loadKind).toBeUndefined()
  })
})

describe('carga distinta en cada nivel del módulo', () => {
  it('abajo estantes de carga manual, arriba pallets', async () => {
    const { calculateRackStructure } = await import('./calculateRackStructure')
    const base: RackConfiguration = { ...DEFAULT_CONFIGURATION, levels: 4, floorStorage: false, positions: 4, palletWeight: 1000 }
    const a = calculateRackStructure(base)
    const ppm = a.palletsPerModule
    // los dos niveles de abajo, de carga manual con 300 kg por estante
    const s = calculateRackStructure({ ...base, levelLoads: [{ mode: 'manual' }, { mode: 'manual' }], levelWeights: [300, 300] })
    const lv = s.modules[0].levels
    expect(lv.map((l) => !!l.manual)).toEqual([true, true, false, false])
    // un lugar por estante manual y los pallets de siempre arriba
    const perLevel = (i: number) => s.positions.filter((p) => p.module === 0 && p.row === 0 && p.level === i).length
    expect([perLevel(0), perLevel(1), perLevel(2), perLevel(3)]).toEqual([1, 1, ppm, ppm])
    // la carga del estante es la del estante entero; arriba, por pallet
    expect(s.levelLoad).toBe(ppm * 1000)
    expect(s.totalCapacity).toBe(s.modules.length * (300 + 300 + 2 * ppm * 1000))
    // el piso del estante manual lo propone el panel al elegirlo, pero no se fuerza: «sin» vale también ahí
    expect(s.accessories.levels?.[0]?.decking).toBeUndefined()
    expect(s.accessories.decking).toBe(a.accessories.decking)
  })
  it('cajas: las sacadas no cuentan, las de arriba bajan y cada una puede pesar distinto', async () => {
    const { stackBoxes, boxNumber, DEFAULT_LOAD, loadAt } = await import('./load')
    const pallet = { front: 1000, deep: 1200 }
    const spec = { ...DEFAULT_LOAD, mode: 'boxes' as const, boxW: 500, boxD: 400, boxH: 300, boxKg: 10, maxHeight: 900 }
    const full = stackBoxes(pallet, spec)
    expect(full.total).toBe(full.perLayer * 3)
    expect(full.weight).toBe(full.total * 10)
    const n0 = boxNumber(full, 0, 0, 0), n2 = boxNumber(full, 2, 0, 0)
    const cut = stackBoxes(pallet, { ...spec, removed: [n0], weights: { [n2]: 25 } })
    expect(cut.total).toBe(full.total - 1)
    expect(cut.weight).toBe((full.total - 2) * 10 + 25)
    // en esa pila quedan dos cajas, apoyadas abajo y encima
    expect(cut.boxes.filter((b) => b.col === 0 && b.row === 0).map((b) => b.slot)).toEqual([0, 1])
    // la carga propia de un nivel
    const c: RackConfiguration = { ...DEFAULT_CONFIGURATION, load: { ...DEFAULT_LOAD }, levelLoads: [null, { ...spec }] }
    expect(loadAt(c, 1).mode).toBe('boxes')
    expect(loadAt(c, 0).mode).toBe('block')
    expect(loadAt(c, -1).mode).toBe('block')
  })
})

describe('altura de la mercadería', () => {
  it('la elige el usuario; si no entra no se saca: queda marcada y se avisa', async () => {
    const { calculateRackStructure } = await import('./calculateRackStructure')
    const { DEFAULT_LOAD } = await import('./load')
    const base: RackConfiguration = { ...DEFAULT_CONFIGURATION, height: 6000, levels: 4, floorStorage: true, positions: 4 }
    const auto = calculateRackStructure(base)
    expect(auto.modules[0].levels.some((l) => l.over)).toBe(false)
    // una altura que entra
    const ok = calculateRackStructure({ ...base, load: { ...DEFAULT_LOAD, height: 800 } })
    expect(ok.modules[0].levels.map((l) => l.loadHeight)).toEqual([800, 800, 800, 800])
    expect(ok.warnings.some((w) => w.code.startsWith('load-over'))).toBe(false)
    // una que no entra: sigue ahí, con su altura, marcada
    const big = calculateRackStructure({ ...base, load: { ...DEFAULT_LOAD, height: 2500 } })
    expect(big.modules[0].levels.every((l) => l.loadHeight === 2500)).toBe(true)
    expect(big.modules[0].levels.filter((l) => l.over).length).toBeGreaterThan(0)
    expect(big.pallets.length).toBe(auto.pallets.length)
    expect(big.warnings.some((w) => w.code.startsWith('load-over'))).toBe(true)
    // sólo un nivel con otra altura
    const one = calculateRackStructure({ ...base, levelLoads: [null, { ...DEFAULT_LOAD, height: 2500 }] })
    expect(one.modules[0].levels.map((l) => !!l.over)).toEqual([false, false, true, false])
  })
})

describe('pallets propios de un nivel', () => {
  it('un nivel puede llevar menos pallets que los demás: sólo cambia ese nivel, sus lugares y su carga', async () => {
    const { calculateRackStructure } = await import('./calculateRackStructure')
    const base: RackConfiguration = { ...DEFAULT_CONFIGURATION, levels: 3, floorStorage: false, palletsPerModule: 3, width: 3600, positions: 9 }
    const all = calculateRackStructure(base)
    const one = calculateRackStructure({ ...base, levelLoads: [null, { mode: 'block', pallets: 1 }] })
    const slots = (s: typeof all, level: number) => s.pallets.filter((p) => p.module === 0 && p.level === level)
    expect(slots(all, 1)).toHaveLength(3)
    expect(slots(one, 1)).toHaveLength(1)
    expect(slots(one, 0)).toHaveLength(3)
    expect(slots(one, 2)).toHaveLength(3)
    // el único pallet queda en el medio del módulo
    expect(slots(one, 1)[0].x).toBeCloseTo(slots(one, 0)[1].x, 0)
    // la carga del plano con un pallet es la de un pallet; el rack sigue con sus 3 por módulo
    expect(one.palletsPerModule).toBe(3)
    expect(one.levelLoad).toBe(3 * base.palletWeight)
    // nunca más que los que entran
    expect(slots(calculateRackStructure({ ...base, levelLoads: [{ mode: 'block', pallets: 9 }] }), 0)).toHaveLength(3)
  })
})
