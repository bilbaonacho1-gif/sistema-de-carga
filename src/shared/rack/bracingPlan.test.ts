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

describe('riendas ubicadas a mano (nudos)', async () => {
  const { braceLayout, braceNodeHeights, bracingFromNodes, planNodes } = await import('./bracingPlan')
  it('los nudos del plano reproducen el plano (zigzag de 525 y doble horizontal desde 5025)', () => {
    for (const h of [3000, 4500, 6000, 7500]) {
      const plan = bracingPlan(h)
      const own = bracingFromNodes(h, planNodes(h))
      expect(own.diagonals.map((d) => [d.from, d.to])).toEqual(plan.diagonals.map((d) => [d.from, d.to]))
      expect(own.horizontals).toEqual(plan.horizontals)
    }
  })
  it('cada nudo cae en una fila de agujeros, ordenado, sin dos en la misma fila ni fuera del pórtico', () => {
    const ys = braceNodeHeights(4000, 0, [3990, 75, 1700, 1690, 20])
    expect(ys).toEqual([75, 150, 1725, 1800, 3900])
  })
  it('con nudos propios, las cantidades salen de ellos y el largo de cada diagonal de su paso', () => {
    const l = braceLayout(4000, 5, 2, [75, 1125, 2175, 3900])
    expect(l.diagonals.map((d) => d.to - d.from)).toEqual([1050, 1050, 1725])
    expect(l.horizontals).toEqual([75, 3900])
    // si el último nudo queda más abajo, la horizontal de arriba sigue en la última fila
    const short = braceLayout(4000, 5, 2, [150, 1200, 2250])
    expect(short.diagonals).toHaveLength(2)
    expect(short.horizontals).toEqual([75, 3900])
  })
  it('sin nudos, las cantidades pedidas a mano se reparten parejas', () => {
    const l = braceLayout(4000, 2, 3)
    expect(l.diagonals).toHaveLength(2)
    expect(l.horizontals).toHaveLength(3)
    expect(l.nodes[0]).toBe(75)
  })
})
