import { describe, expect, it } from 'vitest'
import { copySelection, pasteClip } from './clipboard'
import { rectanglePlan } from './geometry'
import { rotatePlan } from './transform'
import { contrast, inkOf, inkOn, lineOf, paleOf, tintsIn } from './tints'

describe('color de zonas, pasillos, columnas y autoelevador', () => {
  it('con cualquier color el nombre y el borde se leen', () => {
    for (const c of ['#ffffff', '#fff200', '#f2c230', '#00ffff', '#123456', '#000000']) {
      expect(contrast(inkOf(c))).toBeGreaterThanOrEqual(4.5)
      expect(contrast(lineOf(c))).toBeGreaterThanOrEqual(1.6)
      expect(paleOf(c)).toMatch(/^#[0-9a-f]{6}$/)
    }
    // un color que ya se lee queda igual
    expect(inkOf('#123456')).toBe('#123456')
    expect(lineOf('#f2c230')).toBe('#f2c230')
    expect(inkOn('#123456')).toBe('#ffffff')
    expect(inkOn('#f2c230')).toBe('#1f2328')
  })
  it('las referencias llevan cada color una sola vez', () => {
    expect(tintsIn([{}, { color: '#112233' }, { color: '#112233' }, {}])).toEqual([undefined, '#112233'])
    expect(tintsIn(undefined)).toEqual([])
  })
  it('el color va con la cosa al copiarla y al girar el plano', () => {
    const base = rectanglePlan(20_000, 12_000)
    const plan = { ...base, columns: [{ id: 'c1', x: 5000, y: 5000, shape: 'rect' as const, w: 400, d: 400, color: '#aa00aa' }], aisles: [{ id: 'p1', x: 0, y: 0, w: 3000, d: 9000, color: '#00aa00' }] }
    const clip = copySelection(plan, { kind: 'column', id: 'c1' }, [])!
    expect(pasteClip(plan, clip, 1000, 0, []).plan.columns.map((c) => c.color)).toEqual(['#aa00aa', '#aa00aa'])
    expect(rotatePlan(plan).aisles![0].color).toBe('#00aa00')
  })
})
