import { describe, expect, it } from 'vitest'
import { stackerHeights } from './stacker'

describe('apilador eléctrico', () => {
  it('con las horquillas abajo mide lo del mástil cerrado', () => {
    const h = stackerHeights({})
    expect(h.closed).toBe(2150)
    expect(h.top).toBe(2150)
  })
  it('el tramo interior sube la mitad que las horquillas y siempre queda por encima de ellas', () => {
    for (const maxLift of [1500, 3300, 5500, 8000]) for (const lift of [150, 1000, maxLift]) {
      const h = stackerHeights({ maxLift, lift })
      expect(h.top - h.closed).toBeCloseTo((h.lift - 150) / 2)
      expect(h.top).toBeGreaterThan(h.lift + 400)
      // el tramo interior no se sale del fijo
      expect(h.rise).toBeLessThan(h.closed - 300)
    }
  })
  it('las horquillas no pasan de lo que levanta', () => {
    expect(stackerHeights({ maxLift: 2000, lift: 5000 }).lift).toBe(2000)
  })
})
