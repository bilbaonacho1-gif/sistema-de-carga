import { describe, expect, it } from 'vitest'
import { bracingPlan, diagonalLength, horizontalLength } from './bracingPlan'

describe('riendas de pórticos (plano de Sistemas de Carga)', () => {
  it('2025 mm: horizontal a 75 y arriba, tres diagonales de 525', () => {
    const p = bracingPlan(2025)
    expect(p.horizontals).toEqual([75, 1950])
    expect(p.diagonals.map((d) => [d.from, d.to])).toEqual([[75, 600], [600, 1125], [1125, 1650]])
  })
  it('6000 mm: doble horizontal en el medio (2700 y 2775), 11 diagonales y la de arriba a 5925', () => {
    const p = bracingPlan(6000)
    expect(p.horizontals).toEqual([75, 2700, 2775, 5925])
    expect(p.diagonals).toHaveLength(11)
    expect(p.diagonals[p.diagonals.length - 1].to).toBe(5925)
    // el tramo de arriba arranca del lado donde terminó el de abajo
    expect(p.diagonals[5].startBack).toBe(!p.diagonals[4].startBack)
  })
  it('por debajo de 5025 no lleva doble horizontal; desde 5025 sí', () => {
    expect(bracingPlan(4050).horizontals).toHaveLength(2)
    expect(bracingPlan(5025).horizontals).toHaveLength(4)
  })
  it('largos de corte: 1043 + 30 y 902 + 30 con 1000 de fondo; 799 + 30 con 700', () => {
    // (el plano redondea a 1043; el cálculo da 1043,7)
    expect(Math.abs(diagonalLength(1000) - 1073)).toBeLessThanOrEqual(1)
    expect(horizontalLength(1000)).toBe(932)
    expect(Math.abs(diagonalLength(700) - 829)).toBeLessThanOrEqual(1)
  })
})
