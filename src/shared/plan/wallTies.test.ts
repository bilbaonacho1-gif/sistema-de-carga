import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIGURATION } from '../rack/technicalSpecs'
import { buildDepot, placementStructure } from './depot'
import { rectanglePlan } from './geometry'
import type { RackPlacement } from './types'
import { spacerQty, spacersOn, wallBehind, wallTieFrames, wallTieQty, wallTieStatus, wallTiesOn } from './wallTies'
import { snapRackToWall } from './racks'
import { DEFAULT_LAYOUT } from './layout'

const config = { ...DEFAULT_CONFIGURATION, accessories: { ...DEFAULT_CONFIGURATION.accessories, wallTies: true } }
const place = (over: Partial<RackPlacement>): RackPlacement => ({ id: 'r1', x: 3000, y: 300, orientation: 'x', modules: 2, length: 4780, depth: 1000, pair: false, ...over })

describe('conector regulable a pared: sólo donde el rack queda de espaldas a una pared', () => {
  const plan = rectanglePlan(20_000, 10_000) // paredes de 200: el contorno es el eje de la pared
  it('la fila pegada a la pared de arriba lleva uno por pórtico', () => {
    const p = place({})
    const s = placementStructure(config, p)
    expect(wallTieFrames(plan, p, s)).toEqual(s.rows[0].frames.map((f) => f.index))
  })
  it('una fila en el medio del depósito, o un par espalda con espalda, no llevan', () => {
    const mid = place({ y: 5000 })
    expect(wallTieFrames(plan, mid, placementStructure(config, mid))).toEqual([])
    const pair = place({ pair: true, depth: 2300 })
    expect(wallTieFrames(plan, pair, placementStructure(config, pair))).toEqual([])
  })
  it('una fila vertical pegada a la pared de la derecha también', () => {
    const p = place({ orientation: 'y', x: 20_000 - 100 - 200 - 1000, y: 3000 })
    const s = placementStructure(config, p)
    expect(wallTieFrames(plan, p, s)).toHaveLength(s.rows[0].frames.length)
  })
  it('un tabique cuenta como pared', () => {
    const withWall = { ...plan, walls: [{ id: 'w', a: { x: 0, y: 4000 }, b: { x: 20_000, y: 4000 }, thickness: 150 }] }
    const p = place({ y: 4000 + 75 + 200 })
    const s = placementStructure(config, p)
    expect(wallTieFrames(withWall, p, s)).toHaveLength(s.rows[0].frames.length)
    expect(wallTieFrames(plan, p, s)).toEqual([])
  })
  it('explica a cuánto queda la espalda de la pared y hasta dónde llega el conector', () => {
    const near = place({})
    const st = wallTieStatus(plan, near, placementStructure(config, near))
    expect(st.gap).toBe(200) // y = 300 − la media pared de 100
    expect(st.reach).toBe(450)
    expect(st.frames).toHaveLength(st.total)
    // a 60 cm no llega: ningún pórtico, pero se sabe cuánto falta
    const farther = place({ y: 100 + 600 })
    const st2 = wallTieStatus(plan, farther, placementStructure(config, farther))
    expect(st2.gap).toBe(600)
    expect(st2.frames).toEqual([])
    // en el medio del depósito la pared de atrás queda lejísimos
    const mid = place({ y: 5000 })
    expect(wallTieStatus(plan, mid, placementStructure(config, mid)).gap).toBe(4900)
  })
  it('con el accesorio apagado no hay ninguno', () => {
    const p = place({})
    expect(wallTieFrames(plan, p, placementStructure(DEFAULT_CONFIGURATION, p))).toEqual([])
  })
})

describe('conector a pared en un rack girado en ángulo', () => {
  const plan = rectanglePlan(20_000, 10_000)
  it('pegado a un tabique en diagonal, todos los pórticos llevan conector y la espalda queda al pasillo pedido', () => {
    const diag = { ...plan, walls: [{ id: 'w', a: { x: 2000, y: 9000 }, b: { x: 9000, y: 2000 }, thickness: 100 }] }
    const loose = place({ x: 2500, y: 2500, modules: 2 })
    // lejos y derecho: la espalda no llega a ninguna pared
    expect(wallTieFrames(diag, loose, placementStructure(config, loose))).toEqual([])
    const p = (snapRackToWall({ ...diag, racks: [loose] }, 'r1', 200).racks ?? [])[0]
    expect(p.angle).toBeDefined()
    const s = placementStructure(config, p)
    const st = wallTieStatus(diag, p, s)
    expect(st.gap).toBeCloseTo(200, 0)
    expect(wallTieFrames(diag, p, s)).toEqual(s.rows[0].frames.map((f) => f.index))
  })
})

describe('conectores rack por rack (barrita del plano)', () => {
  const plan = rectanglePlan(20_000, 10_000)
  it('un par pegado a la pared no lleva, salvo que se le pida: ahí van en la fila de atrás', () => {
    const pair = place({ pair: true, depth: 2300 })
    expect(wallTieFrames(plan, pair, placementStructure(config, pair))).toEqual([])
    const asked = { ...pair, connectors: { wall: true } }
    const s = placementStructure(config, asked)
    expect(wallTieFrames(plan, asked, s)).toEqual(s.rows[0].frames.map((f) => f.index))
    expect(wallTieQty(plan, asked, s).qty).toBe(s.rows[0].frames.length)
  })
  it('pedido en un rack aunque el módulo no lo tenga; sacado en un rack aunque el módulo lo tenga', () => {
    const p = place({ connectors: { wall: true } })
    const s = placementStructure(DEFAULT_CONFIGURATION, p)
    expect(wallTiesOn(p, s)).toBe(true)
    expect(wallTieFrames(plan, p, s)).toHaveLength(s.rows[0].frames.length)
    const off = place({ connectors: { wall: false } })
    expect(wallTieFrames(plan, off, placementStructure(config, off))).toEqual([])
    expect(wallTieQty(plan, off, placementStructure(config, off)).qty).toBe(0)
  })
  it('pedido a mano y sin pared al alcance, van en todos los pórticos igual', () => {
    const far = place({ y: 5000, connectors: { wall: true } })
    const s = placementStructure(config, far)
    expect(wallTieFrames(plan, far, s)).toHaveLength(s.rows[0].frames.length)
    // pero si es el módulo el que los pide, sólo los que llegan (ninguno)
    const mod = place({ y: 5000 })
    expect(wallTieFrames(plan, mod, placementStructure(config, mod))).toEqual([])
  })
  it('la cantidad se corrige a mano (más 4, más 5…) sin perder la que sale sola', () => {
    const p = place({ connectors: { wallQty: 7 } })
    const s = placementStructure(config, p)
    const q = wallTieQty(plan, p, s)
    expect(q.auto).toBe(s.rows[0].frames.length)
    expect(q.qty).toBe(7)
  })
  it('conectores entre racks: en todo par salen solos (dos por pórtico), se pueden sacar o corregir', () => {
    const pair = place({ pair: true, depth: 2300 })
    const s = placementStructure(config, pair)
    expect(spacersOn(pair)).toBe(true)
    expect(spacerQty(pair, s)).toEqual({ auto: s.rows[0].frames.length * 2, qty: s.rows[0].frames.length * 2 })
    expect(spacerQty({ ...pair, connectors: { between: false } }, s).qty).toBe(0)
    expect(spacerQty({ ...pair, connectors: { betweenQty: 5 } }, s).qty).toBe(5)
    const single = place({})
    expect(spacersOn(single)).toBe(false)
    expect(spacerQty(single, placementStructure(config, single)).qty).toBe(0)
  })
  it('sabe qué alto tiene la pared detrás de cada pórtico (para apoyar el conector aunque la pared sea baja)', () => {
    const low = { ...plan, wallHeight: 1000 }
    const p = place({})
    const behind = wallBehind(low, p, placementStructure(config, p))
    const hits = Object.values(behind)
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.every((h) => h.gap === 200 && h.top === 1000)).toBe(true)
  })
  it('el depósito suma los conectores de cada rack como quedaron', () => {
    const racks: RackPlacement[] = [place({ id: 'a' }), place({ id: 'b', x: 9000, connectors: { wallQty: 10 } }), place({ id: 'c', x: 3000, y: 5000, pair: true, depth: 2300, connectors: { between: false } })]
    const depot = buildDepot({ ...plan, racks }, config, DEFAULT_LAYOUT)
    const frames = depot.racks[0].structure.rows[0].frames.length
    expect(depot.counts.wallTies).toBe(frames + 10)
    expect(depot.counts.spacers).toBe(0)
    expect(depot.materials.find((l) => l.code === 'CONEC-PARED')?.qty).toBe(frames + 10)
    expect(depot.materials.find((l) => l.code === 'DIST-ESP')).toBeUndefined()
    // un módulo sin conector a pared, pero un rack que lo pidió: la línea aparece igual
    const asked = buildDepot({ ...plan, racks: [place({ id: 'a', connectors: { wall: true } })] }, DEFAULT_CONFIGURATION, DEFAULT_LAYOUT)
    expect(asked.materials.find((l) => l.code === 'CONEC-PARED')?.qty).toBe(frames)
  })
})
