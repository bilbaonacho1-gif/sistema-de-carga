import { describe, expect, it } from 'vitest'
import { rectanglePlan } from './geometry'
import { autoLayout, DEFAULT_LAYOUT, placementRect, type RackModuleSize } from './layout'
import { wholeDepotArea } from './edit'
/** Depósito rectangular con todo marcado como zona de racks (sin zona no se ubica ningún rack). */
const zoned = (l: number, w: number) => wholeDepotArea(rectanglePlan(l, w))


const rack: RackModuleSize = { width: 2700, depth: 1100, upright: 80, backToBackGap: 200 }

describe('distribución automática', () => {
  it('el depósito del plano de AutoCAD: fila simple, 9 dobles y fila simple', () => {
    // 42.100 × 41.788 mm, filas a lo largo de los 41.788 mm, pasillos de 1.800 mm
    const plan = zoned(42_100, 41_788)
    const r = autoLayout(plan, rack, { ...DEFAULT_LAYOUT, orientation: 'y', aisle: 1800, wallGap: 0, endGap: 1000 })
    expect(r.placements.map((p) => (p.pair ? 2 : 1))).toEqual([1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1])
    expect(r.rows).toBe(20)
    expect(r.placements.every((p) => p.modules === 14)).toBe(true)
    expect(r.modules).toBe(20 * 14)
    // todos los racks quedan adentro del depósito
    for (const p of r.placements) {
      const b = placementRect(p)
      expect(b.x).toBeGreaterThanOrEqual(0)
      expect(b.x + b.w).toBeLessThanOrEqual(42_100)
      expect(b.y + b.h).toBeLessThanOrEqual(41_788)
    }
  })

  it('una columna en el camino parte la fila en dos', () => {
    const plan = zoned(30_000, 10_000)
    const opt = { ...DEFAULT_LAYOUT, endGap: 1500 }
    const libre = autoLayout(plan, rack, opt)
    plan.columns = [{ id: 'c1', x: 15_000, y: 900, shape: 'rect', w: 400, d: 400 }]
    const conColumna = autoLayout(plan, rack, opt)
    const primeraFila = (r: typeof libre) => r.placements.filter((p) => p.y === libre.placements[0].y)
    expect(primeraFila(libre)).toHaveLength(1)
    expect(primeraFila(conColumna)).toHaveLength(2)
    expect(conColumna.modules).toBeLessThan(libre.modules)
  })

  it('no pone racks en una zona libre', () => {
    const plan = zoned(30_000, 20_000)
    plan.zones = [{ id: 'z', x: 0, y: 0, w: 30_000, d: 6000, name: 'Oficinas' }]
    const r = autoLayout(plan, rack, DEFAULT_LAYOUT)
    expect(r.placements.length).toBeGreaterThan(0)
    expect(r.placements.every((p) => placementRect(p).y >= 6000)).toBe(true)
  })

  it('las filas pueden ir a lo largo o a lo ancho', () => {
    const plan = zoned(40_000, 20_000)
    const largo = autoLayout(plan, rack, { ...DEFAULT_LAYOUT, orientation: 'x' })
    const ancho = autoLayout(plan, rack, { ...DEFAULT_LAYOUT, orientation: 'y' })
    expect(largo.placements[0].length).toBeGreaterThan(ancho.placements[0].length)
    expect(ancho.placements.every((p) => placementRect(p).h === p.length)).toBe(true)
  })

  it('en un depósito con forma de L no hay racks afuera', () => {
    const plan = zoned(20_000, 20_000)
    plan.outline = { points: [{ x: 0, y: 0 }, { x: 20_000, y: 0 }, { x: 20_000, y: 10_000 }, { x: 10_000, y: 10_000 }, { x: 10_000, y: 20_000 }, { x: 0, y: 20_000 }], sags: [0, 0, 0, 0, 0, 0] }
    const r = autoLayout(plan, rack, DEFAULT_LAYOUT)
    for (const p of r.placements) {
      const b = placementRect(p)
      // nada en el hueco de la L (x > 10 m e y > 10 m)
      expect(b.x + b.w > 10_000 && b.y + b.h > 10_000).toBe(false)
    }
  })
})

it('los pasillos arrancan en 3 m, entre filas y en las cabeceras', () => {
  expect(DEFAULT_LAYOUT.aisle).toBe(3000)
  expect(DEFAULT_LAYOUT.endGap).toBe(3000)
})

describe('zonas de racks y pasillos dibujados', () => {
  const inside = (b: { x: number; y: number; w: number; h: number }, z: { x: number; y: number; w: number; d: number }) =>
    b.x >= z.x && b.y >= z.y && b.x + b.w <= z.x + z.w && b.y + b.h <= z.y + z.d

  it('con zonas de racks, sólo se llenan esas zonas', () => {
    const plan = zoned(60_000, 40_000)
    const z1 = { id: 'a1', x: 2000, y: 2000, w: 25_000, d: 15_000, name: 'Zona A' }
    const z2 = { id: 'a2', x: 32_000, y: 20_000, w: 20_000, d: 15_000, name: 'Zona B', orientation: 'y' as const }
    plan.rackAreas = [z1, z2]
    const r = autoLayout(plan, rack, DEFAULT_LAYOUT)
    const enA = r.placements.filter((p) => p.id.startsWith('z1-'))
    const enB = r.placements.filter((p) => p.id.startsWith('z2-'))
    expect(enA.length).toBeGreaterThan(0)
    expect(enB.length).toBeGreaterThan(0)
    expect(enA.every((p) => inside(placementRect(p), z1) && p.orientation === 'x')).toBe(true)
    expect(enB.every((p) => inside(placementRect(p), z2) && p.orientation === 'y')).toBe(true)
    // todo el depósito entra mucho más que las dos zonas
    // todo el depósito como zona: entran más
    expect(autoLayout(zoned(60_000, 40_000), rack, DEFAULT_LAYOUT).modules).toBeGreaterThan(r.modules)
    // sin ninguna zona de racks no se ubica nada
    expect(autoLayout({ ...plan, rackAreas: [] }, rack, DEFAULT_LAYOUT).modules).toBe(0)
  })

  it('un pasillo que cruza las filas las corta', () => {
    const plan = zoned(40_000, 20_000)
    plan.aisles = [{ id: 'p', x: 18_000, y: 0, w: 4000, d: 20_000 }]
    const r = autoLayout(plan, rack, DEFAULT_LAYOUT)
    for (const p of r.placements) {
      const b = placementRect(p)
      expect(b.x + b.w <= 18_000 || b.x >= 22_000).toBe(true)
    }
    expect(r.placements.some((p) => p.x >= 22_000)).toBe(true)
  })

  it('un pasillo a lo largo de las filas reparte las filas a cada lado, con pares pegados al pasillo', () => {
    const plan = zoned(40_000, 30_000)
    plan.aisles = [{ id: 'p', x: 0, y: 14_000, w: 40_000, d: 4000 }]
    const r = autoLayout(plan, rack, DEFAULT_LAYOUT)
    for (const p of r.placements) {
      const b = placementRect(p)
      expect(b.y + b.h <= 14_000 || b.y >= 18_000).toBe(true)
    }
    const abajo = r.placements.filter((p) => p.y >= 18_000).sort((a, b) => a.y - b.y)
    expect(abajo[0].pair).toBe(true)
    expect(abajo[0].y).toBe(18_000 + DEFAULT_LAYOUT.obstacleGap)
  })

  it('un rack que pisa un pasillo se marca', async () => {
    const { rackIssues } = await import('./racks')
    const plan = zoned(40_000, 20_000)
    plan.aisles = [{ id: 'p', x: 10_000, y: 0, w: 3000, d: 20_000 }]
    const issues = rackIssues(plan, [{ id: 'x', x: 8000, y: 5000, orientation: 'x', modules: 2, length: 5600, depth: 1100, pair: false }])
    expect(issues.x).toBe('Pisa un pasillo')
  })
})

describe('tabiques en diagonal', () => {
  it('un tabique en diagonal sólo tapa por donde pasa (no todo el rectángulo que lo encierra)', async () => {
    const { rackIssues } = await import('./racks')
    const plan = zoned(60_000, 40_000)
    const libre = autoLayout(plan, rack, DEFAULT_LAYOUT)
    plan.walls = [{ id: 'w', a: { x: 0, y: 40_000 }, b: { x: 30_000, y: 0 }, thickness: 150 }]
    const r = autoLayout(plan, rack, DEFAULT_LAYOUT)
    // antes quedaba casi nada (la caja del tabique tapaba media planta); ahora entra la mayor parte
    expect(r.modules).toBeGreaterThan(libre.modules * 0.6)
    // y ningún rack queda atravesado por el tabique
    expect(Object.values(rackIssues(plan, r.placements))).not.toContain('Choca con un tabique')
  })
})

describe('depósito completo', () => {
  it('suma posiciones y materiales de todos los racks', async () => {
    const { buildDepot } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const plan = zoned(42_100, 41_788)
    const opt = { ...DEFAULT_LAYOUT, orientation: 'y' as const, aisle: 1800, wallGap: 0, endGap: 1000 }
    // (el depósito del plano de AutoCAD tiene pórticos de 1,1 m de fondo)
    const d = buildDepot(plan, { ...DEFAULT_CONFIGURATION, width: 2700, depth: 1100, levels: 4 }, opt)
    // 19 filas × 14 módulos × 2 pallets × 4 niveles (con la separación de 300 entre pares entran 19; con 200 entraban 20)
    const filas = 19
    expect(d.positions).toBe(filas * 14 * 2 * 4)
    const columnas = d.materials.filter((l) => l.code.startsWith('COL-')).reduce((n, l) => n + l.qty, 0)
    expect(columnas).toBe(filas * 15 * 2)   // 15 pórticos por fila de 14 módulos, 2 columnas cada uno
    expect(d.materials.find((l) => l.code.startsWith('BASE-'))?.qty).toBe(filas * 15 * 2)
    const vigas = d.materials.filter((l) => l.code.startsWith('VIGA-')).reduce((n, l) => n + l.qty, 0)
    expect(vigas).toBe(filas * 14 * 3 * 2) // 3 planos de vigas (el piso no lleva), 2 vigas por plano
    expect(d.materials.find((l) => l.code === 'DIST-ESP')?.qty).toBeGreaterThan(0)   // los pares llevan distanciadores
  })
})
