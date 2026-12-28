import { describe, expect, it } from 'vitest'
import { copySelection, moveSelection, pasteClip } from './clipboard'
import { planToDxf } from './dxf'
import { emptyPlan, removeItem } from './edit'
import { dashPaths, nextPaintPoint, paintBounds, paintLength, paintTriangles, stripTriangles } from './paint'
import { describeItems, itemsBounds, itemsInBox, moveItems } from './selection'
import { rotatePlan } from './transform'
import type { Plan, PlanPaint } from './types'

const area = (t: number[]) => { let a = 0; for (let i = 0; i < t.length; i += 6) a += ((t[i + 2] - t[i]) * (t[i + 5] - t[i + 1]) - (t[i + 3] - t[i + 1]) * (t[i + 4] - t[i])) / 2; return a }
const L: PlanPaint = { id: 'i1', points: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }], color: '#f2c230', width: 100 }
const plan: Plan = { ...emptyPlan(), outline: { points: [{ x: 0, y: 0 }, { x: 10_000, y: 0 }, { x: 10_000, y: 8000 }, { x: 0, y: 8000 }], sags: [0, 0, 0, 0] }, paints: [L] }

describe('pintura de piso', () => {
  it('mide el largo, abierta y cerrada', () => {
    expect(paintLength(L)).toBe(7000)
    expect(paintLength({ ...L, closed: true })).toBe(12_000)
  })

  it('la tira llena cubre el largo por el ancho, con la esquina completa', () => {
    // un codo a 90°: 4 m + 3 m de 10 cm, y la esquina no se pisa ni queda abierta
    expect(area(paintTriangles(L))).toBeCloseTo(7000 * 100, 0)
    // un cuadrado cerrado: el marco entero
    const sq = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }, { x: 0, y: 1000 }]
    expect(area(paintTriangles({ ...L, points: sq, closed: true }))).toBeCloseTo(1100 ** 2 - 900 ** 2, 0)
  })

  it('en un ángulo muy cerrado no sale una punta larguísima', () => {
    const t = stripTriangles([{ x: 0, y: 0 }, { x: 5000, y: 0 }, { x: 0, y: 200 }], 100)
    expect(Math.max(...t.filter((_, i) => i % 2 === 0))).toBeLessThan(5200)
    expect(t.every(Number.isFinite)).toBe(true)
  })

  it('punteada: trazos y espacios parejos, doblando en la esquina', () => {
    const d = dashPaths(L.points, 500, 500)
    expect(d).toHaveLength(7)
    expect(d[0]).toEqual([{ x: 0, y: 0 }, { x: 500, y: 0 }])
    // con trazos de 1 m cada 70 cm, el tercero arranca a 3,40 m y dobla en la esquina
    const e = dashPaths(L.points, 1000, 700)
    expect(e[2]).toEqual([{ x: 3400, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 400 }])
    expect(area(paintTriangles({ ...L, dash: 500, gap: 500 }))).toBeCloseTo(3500 * 100, 0)
  })

  it('al dibujar: imán, línea derecha y cierre tocando el primer punto', () => {
    const o = { tol: 200, step: 100 }
    expect(nextPaintPoint({ x: 1234, y: 560 }, [], o).p).toEqual({ x: 1200, y: 600 })
    // casi alineada: queda derecha; con Shift, siempre
    expect(nextPaintPoint({ x: 5000, y: 260 }, [{ x: 0, y: 0 }], o).p).toEqual({ x: 5000, y: 0 })
    expect(nextPaintPoint({ x: 5000, y: 3000 }, [{ x: 0, y: 0 }], { ...o, straight: true }).p).toEqual({ x: 5000, y: 0 })
    expect(nextPaintPoint({ x: 5030, y: 90 }, [], { ...o, snaps: [{ x: 5055, y: 55, kind: 'esquina' }] }).p).toEqual({ x: 5055, y: 55 })
    expect(nextPaintPoint({ x: 90, y: 60 }, L.points, o)).toEqual({ p: { x: 0, y: 0 }, closes: true })
  })

  it('se copia, se mueve, se elige con un recuadro, gira con el depósito y se borra como todo lo demás', () => {
    expect(paintBounds(L)).toEqual({ x: -50, y: -50, w: 4100, h: 3100 })
    const sel = { kind: 'paint', id: 'i1' } as const
    const r = pasteClip(plan, copySelection(plan, sel, [])!, 1000, 500, [])
    expect(r.plan.paints).toHaveLength(2)
    expect(r.plan.paints![1].points[0]).toEqual({ x: 1000, y: 500 })
    expect(plan.paints![0].points[0]).toEqual({ x: 0, y: 0 })
    expect(moveSelection(plan, sel, 100, 200, []).paints![0].points[2]).toEqual({ x: 4100, y: 3200 })
    expect(moveItems(plan, [sel], 100, 0, []).paints![0].points[0]).toEqual({ x: 100, y: 0 })
    expect(itemsInBox(plan, [], -10, -10, 5000, 5000)).toEqual([sel])
    expect(itemsInBox(plan, [], -10, -10, 3000, 5000)).toEqual([])
    expect(itemsBounds(plan, [sel], [])).toEqual(paintBounds(L))
    expect(describeItems([sel, { kind: 'paint', id: 'b' }])).toBe('2 líneas pintadas')
    expect(paintLength(rotatePlan(plan).paints![0])).toBe(7000)
    expect(removeItem(plan, 'paint', 'i1').paints).toEqual([])
  })

  it('sale en el archivo de AutoCAD, en su capa y con su ancho', () => {
    const dxf = planToDxf(plan)
    expect(dxf).toContain('PINTURA_PISO')
    expect(dxf).toContain('\n40\n100\n41\n100\n')
  })
})
