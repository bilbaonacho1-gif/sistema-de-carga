import { describe, expect, it } from 'vitest'
import { calculateRackStructure } from './calculateRackStructure'
import { addProduct, asProduct, moduleList, productOf } from './modules'
import { crossSpans, pickShelf, shelfElevations, shelvesFor, SHELVING } from './shelving'
import { DEFAULT_CONFIGURATION } from './technicalSpecs'
import type { RackConfiguration } from './types'

const base = asProduct(DEFAULT_CONFIGURATION, 'estanteria')
const calc = (patch: Partial<RackConfiguration> = {}, modules = 3) => {
  const c = { ...base, ...patch }
  return calculateRackStructure({ ...c, positions: modules * c.levels })
}
const codes = (s: ReturnType<typeof calc>) => s.materials.map((l) => l.code)
const warn = (s: ReturnType<typeof calc>) => s.warnings.map((w) => w.code)

describe('estantería: el estante sale de la tabla publicada', () => {
  it('elige el más liviano que alcanza para ese fondo', () => {
    expect(pickShelf(900, 420, 80).beam.id).toBe('E429080')
    expect(pickShelf(900, 420, 81).beam.id).toBe('E4290150')
    expect(pickShelf(900, 600, 300).beam.id).toBe('E6090300')
    expect(pickShelf(900, 300, 500).beam.id).toBe('E3090500')
    expect(shelvesFor(900, 300).map((s) => s.kg)).toEqual([60, 100, 250, 500])
  })
  it('avisa si la carga no alcanza y si la medida no está en la tabla', () => {
    expect(pickShelf(900, 900, 400)).toMatchObject({ ok: false, capacity: 220 })
    expect(warn(calc({ depth: 900, palletWeight: 400 }))).toContain('shelf-load')
    expect(warn(calc({ width: 1200 }))).toContain('shelf-size')
    expect(warn(calc())).not.toContain('shelf-load')
    expect(warn(calc())).not.toContain('shelf-size')
  })
})

describe('estantería: los estantes', () => {
  it('el primero va casi al piso, el último arriba de todo y el resto parejos', () => {
    expect(shelfElevations(2000, 5)).toEqual([100, 575, 1050, 1525, 2000])
    expect(shelfElevations(2000, 2)).toEqual([100, 2000])
  })
  it('respeta las alturas a mano sin que se pisen', () => {
    const at = shelfElevations(2000, 4, [200, 210, 1200, 5000])
    expect(at[0]).toBe(200)
    expect(at[3]).toBe(2000)
    for (let i = 1; i < 4; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(SHELVING.lip + SHELVING.minGap)
  })
  it('entran muchos estantes en poca altura y siguen en orden', () => {
    const s = calc({ height: 900, levels: 20 })
    const at = s.modules[0].levels.map((l) => l.elevation)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(at[at.length - 1]).toBeLessThanOrEqual(900)
  })
  it('las cruces van entre dos estantes, una cada 3 m de alto', () => {
    const lv = (h: number, n: number) => shelfElevations(h, n).map((elevation) => ({ elevation }))
    expect(crossSpans(lv(2000, 5), 2000)).toHaveLength(1)
    expect(crossSpans(lv(5500, 10), 5500)).toHaveLength(2)
    for (const c of crossSpans(lv(5500, 10), 5500)) expect(c.to).toBeGreaterThan(c.from)
  })
})

describe('estantería: el cuerpo entero', () => {
  it('cuenta estantes, columnas compartidas, cruces y bulones, y nada de los racks', () => {
    const s = calc()
    expect(s.modules).toHaveLength(3)
    expect(s.counts).toMatchObject({ shelves: 15, shelfBolts: 120, uprights: 8, basePlates: 0, sideCrosses: 4, backCrosses: 1, beams: 0, safetyPins: 0, diagonals: 0, protectors: 0, spacers: 0, deckPanels: 0, anchorBolts: 0 })
    expect(s.totalWidth).toBe(3 * 900 + 4 * 40)
    expect(s.totalHeight).toBeGreaterThanOrEqual(2000)
    expect(s.beams).toHaveLength(0)
    expect(codes(s).filter((c) => /^(VIGA|COL-|BASE|RIENDA|PAS-SEG|ANC-M12|PROT|TABLILLA|DIST)/.test(c))).toEqual([])
    expect(s.materials.find((l) => l.code === 'EST-E4290150')?.qty).toBe(15)
    expect(s.materials.find((l) => l.code === 'EST-COL-2000')?.qty).toBe(8)
  })
  it('con chapas en vez de cruces, las cuenta por alto', () => {
    const s = calc({ shelving: { sides: 'ends', back: 'sheet' } })
    expect(s.counts).toMatchObject({ sideSheets: 4, sideCrosses: 2, backSheets: 6, backCrosses: 0 })
    const all = calc({ shelving: { sides: 'all', back: 'open' } })
    expect(all.counts).toMatchObject({ sideSheets: 8, sideCrosses: 0, backSheets: 0, backCrosses: 0 })
  })
  it('acepta las medidas chicas que un rack no', () => {
    const s = calc({ width: 700, depth: 300, height: 1200, levels: 4, palletWeight: 60 })
    expect(s.config).toMatchObject({ width: 700, depth: 300, height: 1200, levels: 4, loadKind: 'manual', floorStorage: false })
  })
  it('la carga que no entra entre dos estantes se avisa', () => {
    const load = { mode: 'block' as const, shape: 'boxes' as const, boxW: 300, boxD: 300, boxH: 300, boxKg: 5, maxHeight: 900 }
    expect(warn(calc({ load })).some((c) => c.startsWith('shelf-over'))).toBe(true)
  })
})

describe('estantería: un producto más del proyecto', () => {
  it('se suma como módulo y al volver a selectivo quedan medidas de rack', () => {
    const c = addProduct(DEFAULT_CONFIGURATION, 'estanteria')
    expect(moduleList(c).map((m) => productOf(m.spec))).toEqual(['selectivo', 'estanteria'])
    for (const p of ['selectivo', 'penetrable'] as const) {
      const back = asProduct(base, p)
      expect(productOf(back)).toBe(p)
      expect(back.width).toBeGreaterThanOrEqual(1200)
      expect(back.loadKind).toBeUndefined()
    }
  })
})
