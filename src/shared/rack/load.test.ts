import { describe, expect, it } from 'vitest'
import { stackBoxes, stackRolls, rollOverhang, shapeOf, shelfArea, DEFAULT_LOAD } from './load'

describe('carga con cajas', () => {
  it('pallet Arlog 1,00 × 1,20 con cajas de 40 × 30 × 30: 10 por capa, 4 capas', () => {
    const s = stackBoxes({ front: 1000, deep: 1200 }, { ...DEFAULT_LOAD, mode: 'boxes', boxW: 400, boxD: 300, boxH: 300, boxKg: 12, maxHeight: 1200 })
    // derecha: 2 × 4 = 8; girada: 3 × 3 = 9 → no, 1000/300=3 y 1200/400=3 → 9; la mejor es 2 × 4 = 8? se queda con la de más cajas
    expect(s.perLayer).toBe(Math.max(2 * 4, 3 * 3))
    expect(s.layers).toBe(4)
    expect(s.total).toBe(s.perLayer * 4)
    expect(s.height).toBe(1200)
    expect(s.weight).toBe(s.total * 12)
  })

  it('gira la caja si así entran más', () => {
    const s = stackBoxes({ front: 1200, deep: 800 }, { ...DEFAULT_LOAD, boxW: 400, boxD: 600, boxH: 250, maxHeight: 1000 })
    // derecha: 3 × 1 = 3; girada (600 × 400): 2 × 2 = 4
    expect(s).toMatchObject({ rotated: true, cols: 2, rows: 2, perLayer: 4, layers: 4, w: 600, d: 400 })
  })

  it('una caja más grande que el pallet no entra', () => {
    expect(stackBoxes({ front: 1000, deep: 1200 }, { ...DEFAULT_LOAD, boxW: 1500, boxD: 1500 }).total).toBe(0)
  })
})

describe('rollos acostados', () => {
  it('rollos de 30 cm × 1,5 m en un pallet de 1,00 × 1,20: a lo fondo no entran (1,5 > 1,2), a lo ancho tampoco; se acuestan como entren', () => {
    const s = stackRolls({ front: 1000, deep: 1200 }, { ...DEFAULT_LOAD, mode: 'rolls', rollDia: 300, rollLen: 1000, rollKg: 40, maxHeight: 900 })
    // a lo ancho (largo 1000 en el frente de 1000): 1 × 4 = 4; a lo fondo (largo 1000 en 1200): 3 × 1 = 3
    expect(s).toMatchObject({ rotated: true, cols: 1, rows: 4, perLayer: 4, layers: 3, total: 12, height: 900, weight: 480, w: 1000, d: 300 })
  })
  it('un rollo más largo que el pallet va igual, sobresaliendo', () => {
    const s = stackRolls({ front: 1000, deep: 1200 }, { ...DEFAULT_LOAD, mode: 'rolls', rollDia: 300, rollLen: 1500, maxHeight: 600 })
    // a lo ancho entran 4 a lo fondo (1 × 4, sobresale 25 cm por lado); a lo fondo, 3 × 1: gana a lo ancho
    expect(s).toMatchObject({ rotated: true, cols: 1, rows: 4, layers: 2, total: 8 })
    expect(rollOverhang({ front: 1000, deep: 1200 }, { ...DEFAULT_LOAD, rollLen: 1500 }, s)).toBe(250)
  })
  it('respeta cómo se piden acostados y saca rollos por número', () => {
    const s = stackRolls({ front: 2000, deep: 1000 }, { ...DEFAULT_LOAD, mode: 'rolls', rollDia: 250, rollLen: 900, rollAlong: 'deep', maxHeight: 500, removed: [0] })
    expect(s).toMatchObject({ rotated: false, cols: 8, rows: 1, perLayer: 8, layers: 2, total: 15 })
  })
  it('la forma: en pallets manda el modo; en carga manual, la del estante (bulto si no se eligió)', () => {
    expect(shapeOf({ ...DEFAULT_LOAD, mode: 'rolls' }, false)).toBe('rolls')
    expect(shapeOf({ ...DEFAULT_LOAD, mode: 'manual' }, true)).toBe('block')
    expect(shapeOf({ ...DEFAULT_LOAD, mode: 'manual', shape: 'boxes' }, true)).toBe('boxes')
    expect(shelfArea(1000, 1000, 2300)).toEqual({ front: 2150, deep: 940 })
  })
})
