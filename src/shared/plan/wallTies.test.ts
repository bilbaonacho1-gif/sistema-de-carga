import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIGURATION } from '../rack/technicalSpecs'
import { placementStructure } from './depot'
import { rectanglePlan } from './geometry'
import type { RackPlacement } from './types'
import { wallTieFrames, wallTieStatus } from './wallTies'
import { snapRackToWall } from './racks'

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
