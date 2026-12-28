import { describe, expect, it } from 'vitest'
import { calculateRackStructure, sanitizeConfiguration } from './calculateRackStructure'
import { DEFAULT_CONFIGURATION } from './technicalSpecs'
import { bracingPlan } from './bracingPlan'
import { baysOf, loadCenters, loadsDeep, stubsOf, toSimple, toTriple } from './triple'
import { addModule, configFor, moduleList, packModule, readSavedModule, selectModule } from './modules'
import { placementStructure } from '../plan/depot'
import { moduleSize } from '../plan/depot'
import { rackDims, rowBands } from '../plan/racks'
import { depotBreakdown } from '../plan/breakdown'
import { parseOrder } from '../assistant'
import type { RackConfiguration } from './types'

const base: RackConfiguration = { ...DEFAULT_CONFIGURATION, sections: [], positions: 1 }
const triple = (p: Partial<RackConfiguration> = {}): RackConfiguration => ({ ...base, ...toTriple(base), ...p })
const qty = (s: ReturnType<typeof calculateRackStructure>, code: RegExp) => s.materials.filter((l) => code.test(l.code)).reduce((n, l) => n + l.qty, 0)

describe('pórtico triple', () => {
  it('se agrega un tramo igual del otro lado, y al volver a simple queda como estaba', () => {
    const c = sanitizeConfiguration(triple())
    expect(c.depth).toBe(2000)
    expect(baysOf(c)).toEqual([1000, 1000])
    expect(toSimple(c)).toEqual({ depth: 1000, triple: undefined })
  })

  it('un pórtico simple no cambia en nada', () => {
    const s = calculateRackStructure(base)
    expect(s.frames[0].mid).toBeUndefined()
    expect(s.modules[0].midBeam).toBeUndefined()
    expect(s.counts.stubs).toBe(0)
    expect(s.outerLoad).toBe(s.levelLoad)
    expect(s.positions.every((p) => p.depthAt === s.config.depth / 2)).toBe(true)
  })

  it('lleva tres columnas, tres bases, tres vigas por nivel y riendas en los dos tramos', () => {
    const one = calculateRackStructure({ ...base, positions: 6 }), s = calculateRackStructure(triple({ positions: 12 }))
    expect(s.modules).toHaveLength(one.modules.length)
    const f = s.frames.length, levels = s.modules[0].levels.filter((l) => l.hasBeam).length
    expect(s.counts.uprights).toBe(f * 3)
    expect(s.counts.basePlates).toBe(f * 3)
    expect(s.counts.beams).toBe(s.modules.length * levels * 3)
    expect(s.counts.diagonals).toBe(one.counts.diagonals * 2)
    expect(s.counts.horizontals).toBe(one.counts.horizontals * 2)
    // la lista de materiales dice lo mismo
    expect(qty(s, /^COL-/)).toBe(s.counts.uprights)
    expect(qty(s, /^VIGA-/)).toBe(s.counts.beams)
    expect(qty(s, /^RIENDA-D-1000/)).toBe(s.counts.diagonals)
    expect(qty(s, /^RIENDA-H-1000/)).toBe(s.counts.horizontals)
    expect(qty(s, /^MICRO-/)).toBe(s.counts.stubs)
  })

  it('con tramos distintos, cada rienda sale con el largo de su tramo', () => {
    const s = calculateRackStructure(triple({ depth: 2200, triple: { first: 1000 } }))
    expect(baysOf(s.config)).toEqual([1000, 1200])
    expect(qty(s, /^RIENDA-H-1000/)).toBe(s.counts.horizontals / 2)
    expect(qty(s, /^RIENDA-H-1200/)).toBe(s.counts.horizontals / 2)
  })

  it('un micro tramo por cada altura donde llega una rienda al lado cerrado, según para dónde mira la del medio', () => {
    const plan = bracingPlan(3000)
    // 75 y 2925 las horizontales; las diagonales llegan atrás en 600, 1650, 2700 y salen de adelante en 75, 1125, 2175
    const front = stubsOf(plan, 'front'), back = stubsOf(plan, 'back')
    const at = (l: { from: number; to: number }[]) => l.map((s) => (s.from + s.to) / 2)
    expect(at(front)).toEqual([75, 600, 1650, 2700, 2925])
    expect(at(back)).toEqual([75, 1125, 2175, 2925])
    // la doble horizontal del medio (dos a 75 una de la otra) lleva uno solo más largo
    expect(stubsOf({ horizontals: [600, 675], diagonals: [] }, 'front')).toEqual([{ from: 525, to: 750 }])
  })

  it('la viga del medio tiene que aguantar el doble que las de los costados', () => {
    const s = calculateRackStructure(triple({ palletWeight: 700 }))
    // dos pallets por tramo: el nivel lleva 4; al par de los costados le toca la mitad
    expect(s.levelLoad).toBe(2800)
    expect(s.outerLoad).toBe(1400)
    expect(s.beamCapacity).toBeGreaterThanOrEqual(1400)
    expect(s.modules[0].midBeam).toBeDefined()
    // muy cargada: avisa cuál es la que no alcanza, y se puede elegir a mano
    const heavy = calculateRackStructure(triple({ palletWeight: 4000 }))
    expect(heavy.warnings.some((w) => w.code === 'beam-mid-0')).toBe(true)
    const own = calculateRackStructure(triple({ palletWeight: 700, triple: { beamId: 'V176' } }))
    expect(own.modules[0].midBeam!.id).toBe('V176')
    // la Z no va en el medio (cortaría el piso)
    expect(calculateRackStructure(triple({ triple: { beamId: 'Z96' } })).config.triple).toEqual({})
  })

  it('van dos pallets al fondo sin pisarse, o una sola carga si es larga', () => {
    const s = calculateRackStructure(triple({ positions: 12 }))
    expect(s.palletsPerModule).toBe(s.palletsAcross * 2)
    expect(s.positionsAvailable).toBe(s.palletsPerModule * s.storageLevels * s.modulesPerRow)
    expect(new Set(s.positions.filter((p) => p.level === 0 && p.module === 0).map((p) => p.slot)).size).toBe(s.palletsPerModule)
    const [a, b] = loadCenters(s.config, 2, s.pallet.deep)
    expect(b - a).toBeGreaterThanOrEqual(s.pallet.deep)
    // 2 × 1200 en 2000 salen de más: avisa; con tramos de 1200, no
    expect(s.warnings.some((w) => w.code === 'overhang')).toBe(true)
    expect(calculateRackStructure(triple({ depth: 2400 })).warnings.some((w) => w.code === 'overhang' || w.code === 'depth')).toBe(false)
    expect(loadsDeep(triple(), { deep: 1900 })).toBe(1)
  })

  it('el piso va de punta a punta: las mismas piezas, del largo del pórtico entero', () => {
    const acc = { ...base.accessories, decking: 'tablilla' as const }
    const one = calculateRackStructure({ ...base, accessories: acc }), s = calculateRackStructure(triple({ accessories: acc }))
    expect(qty(s, /^TABLILLA/)).toBe(qty(one, /^TABLILLA/))
    expect(s.materials.find((l) => /^TABLILLA/.test(l.code))!.detail).toContain('sobre las tres vigas')
    expect(s.warnings.some((w) => w.code === 'triple-deck')).toBe(false)
    expect(calculateRackStructure(triple()).warnings.some((w) => w.code === 'triple-deck')).toBe(true)
  })

  it('avisa si la garra de la viga del medio cae sobre un micro tramo', () => {
    const at = (elev: number) => calculateRackStructure(triple({ levels: 1, floorStorage: false, beamElevations: [elev] })).warnings.some((w) => w.code === 'triple-claw')
    expect(at(1650)).toBe(true)
    expect(at(1275)).toBe(false)
  })

  it('es de cada módulo: el B puede ser triple y el A no, y se guarda en la cuenta', () => {
    let c: RackConfiguration = addModule(base)
    const [a, b] = moduleList(c).map((m) => m.id)
    c = { ...c, ...toTriple(c), triple: { middle: 'back' } }
    expect(configFor(c, b).triple).toEqual({ middle: 'back' })
    expect(configFor(c, a).triple).toBeUndefined()
    expect(selectModule(c, a).triple).toBeUndefined()
    expect(readSavedModule(JSON.parse(JSON.stringify(packModule(c))))!.spec.triple).toEqual({ middle: 'back' })
  })

  it('en el plano ocupa el fondo entero; con otro fondo, la columna del medio queda en proporción', () => {
    const c = triple({ depth: 2000, triple: { first: 800 } })
    const { size } = moduleSize(c)
    const p = { id: 'r', x: 0, y: 0, orientation: 'x' as const, modules: 2, pair: false, length: 0, depth: 2000 }
    expect(rackDims(p, size)).toMatchObject({ depth: 2000, mid: 0.4 })
    // a lo largo de X el frente está abajo: 800 desde ahí
    expect(rowBands(p, size)[0].at(800)).toBe(1200)
    expect(rowBands({ ...p, pair: true }, size).map((b) => b.at(800))).toEqual([800, 2000 + size.backToBackGap + 1200])
    expect(baysOf(placementStructure(c, { ...p, frameDepth: 1500 }).config)).toEqual([600, 900])
    const s = placementStructure(c, { ...p, pair: true })
    const b = depotBreakdown([{ placement: { ...p, pair: true }, structure: s } as never])
    expect(b.columns).toBe(s.counts.uprights)
    expect(b.bases).toBe(s.counts.basePlates)
    expect(b.beams).toBe(s.counts.beams)
    expect(b.stubs).toBe(s.counts.stubs)
  })

  it('se le puede pedir al Ayudante', () => {
    expect(parseOrder('pórtico triple con 2,8 m de fondo')).toMatchObject({ triple: true, depth: 2800 })
    expect(parseOrder('pasalo a portico simple')).toMatchObject({ triple: false })
    expect(parseOrder('racks de 6 m de alto').triple).toBeUndefined()
  })
})
