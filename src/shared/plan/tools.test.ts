import { describe, expect, it } from 'vitest'
import { planChecks } from './checks'
import { planToDxf } from './dxf'
import { rectanglePlan } from './geometry'
import { nearestSnap, snapPoints } from './snap'
import type { Plan, RackPlacement } from './types'

const rack = (o: Partial<RackPlacement> = {}): RackPlacement => ({ id: 'r1', x: 2000, y: 2000, orientation: 'x', modules: 3, length: 8400, depth: 1100, pair: false, ...o })

describe('imán a objetos', () => {
  it('se pega a la esquina del depósito, al medio de una pared y a una columna', () => {
    const plan = { ...rectanglePlan(30_000, 20_000), columns: [{ id: 'c', x: 10_000, y: 10_000, shape: 'rect' as const, w: 400, d: 400 }] }
    const pts = snapPoints(plan)
    expect(nearestSnap(pts, { x: 30_200, y: -150 }, 500)).toMatchObject({ x: 30_000, y: 0, kind: 'esquina' })
    expect(nearestSnap(pts, { x: 15_100, y: 20_100 }, 500)).toMatchObject({ x: 15_000, y: 20_000, kind: 'medio' })
    expect(nearestSnap(pts, { x: 10_050, y: 9_950 }, 500)).toMatchObject({ x: 10_000, y: 10_000, kind: 'centro' })
    expect(nearestSnap(pts, { x: 5000, y: 5000 }, 500)).toBeNull()
  })
})

describe('revisión del plano', () => {
  it('avisa si el rack toca el techo, si el pasillo es angosto y si un rack tapa un portón', () => {
    const plan = { ...rectanglePlan(30_000, 20_000), wallHeight: 6000, doors: [{ id: 'd', edge: 0, t: 0.1, width: 4000, height: 4500 }] }
    const checks = planChecks(plan, { racks: [{ placement: rack({ x: 1000, y: 1000 }), height: 6000 }], issues: {}, aisle: 2000 })
    const texts = checks.map((c) => c.text).join(' | ')
    expect(texts).toMatch(/no deja 0,3 m libres bajo el techo/)
    expect(texts).toMatch(/angostos/)
    expect(texts).toMatch(/delante de un portón/)
    expect(checks.find((c) => /techo/.test(c.text))?.target).toEqual({ kind: 'rack', id: 'r1' })
  })

  it('sin paredes (alto 0) no hay techo: no avisa que los racks lo tocan', () => {
    const plan = { ...rectanglePlan(30_000, 20_000), wallHeight: 0 }
    const checks = planChecks(plan, { racks: [{ placement: rack({ y: 12_000 }), height: 12_000 }], issues: {}, aisle: 3000 })
    expect(checks.some((c) => /techo/.test(c.text))).toBe(false)
  })

  it('sin problemas, sólo quedan consejos', () => {
    const plan = { ...rectanglePlan(30_000, 20_000), symbols: [{ id: 's', x: 1, y: 1, kind: 'salida' as const }, { id: 'm', x: 2, y: 2, kind: 'matafuego' as const }], doors: [{ id: 'd', edge: 0, t: 0.9, width: 3000, height: 4000 }] }
    const checks = planChecks(plan, { racks: [{ placement: rack({ y: 12_000 }), height: 6000 }], issues: {}, aisle: 3000 })
    expect(checks.filter((c) => c.level !== 'consejo')).toEqual([])
  })
})

describe('exportar a AutoCAD', () => {
  it('arma un DXF con capas, contorno, columnas, racks con bastidores y cotas', () => {
    const plan = { ...rectanglePlan(30_000, 20_000), columns: [{ id: 'c', x: 10_000, y: 10_000, shape: 'round' as const, w: 400, d: 400 }],
      dims: [{ id: 'k', a: { x: 0, y: 0 }, b: { x: 30_000, y: 0 }, offset: -1000 }], texts: [{ id: 't', x: 5000, y: 5000, text: 'Oficina', size: 400 }] }
    const dxf = planToDxf(plan, [rack()], { width: 2700, depth: 1100, upright: 80, backToBackGap: 200 }, new Map([['r1', 'A1']]))
    expect(dxf.startsWith('0\nSECTION')).toBe(true)
    expect(dxf.trimEnd().endsWith('EOF')).toBe(true)
    for (const s of ['CONTORNO', 'RACKS', 'BASTIDORES', 'COTAS', 'CIRCLE', 'Oficina', 'A1', '30 m']) expect(dxf).toContain(s)
    // el contorno va con Y hacia arriba (20 m de fondo → y = -20000)
    expect(dxf).toContain('\n-20000\n')
    // 4 bastidores para 3 módulos
    expect(dxf.split('\n8\nBASTIDORES\n').length - 1).toBe(4)
  })
})

describe('copiar, pegar y mover', () => {
  it('pega una columna corrida y mueve un texto con las flechas', async () => {
    const { copySelection, pasteClip, moveSelection } = await import('./clipboard')
    const plan = { ...rectanglePlan(30_000, 20_000), columns: [{ id: 'c', x: 5000, y: 5000, shape: 'rect' as const, w: 400, d: 400 }], texts: [{ id: 't', x: 1000, y: 1000, text: 'Hola', size: 400 }] }
    const clip = copySelection(plan, { kind: 'column', id: 'c' }, [])!
    const r = pasteClip(plan, clip, 1000, 1000, [])
    expect(r.plan.columns).toHaveLength(2)
    expect(r.plan.columns[1]).toMatchObject({ x: 6000, y: 6000 })
    expect(r.selection).toMatchObject({ kind: 'column' })
    expect(moveSelection(plan, { kind: 'text', id: 't' }, 100, -100, []).texts![0]).toMatchObject({ x: 1100, y: 900 })
  })

  it('pega varios racks y quedan elegidos', async () => {
    const { copySelection, pasteClip } = await import('./clipboard')
    const plan = rectanglePlan(30_000, 20_000)
    const racks = [rack({ id: 'a' }), rack({ id: 'b', y: 6000 })]
    const r = pasteClip(plan, copySelection(plan, { kind: 'racks', ids: ['a', 'b'] }, racks)!, 0, 8000, racks)
    expect(r.plan.racks).toHaveLength(4)
    expect(r.selection).toMatchObject({ kind: 'racks' })
  })
})

describe('guías para ubicar racks', () => {
  it('se alinea con otra fila y se pega dejando el pasillo justo', async () => {
    const { snapRack } = await import('./guides')
    const otro = { x: 2000, y: 2000, w: 20_000, h: 2300 }
    // pedido 200 mm corrido en X y casi a 3 m de pasillo en Y
    const r = snapRack({ x: 2200, y: 2000 + 2300 + 2900, w: 20_000, h: 2300 }, [otro], 3000, 400)
    expect(r.x).toBe(2000)
    expect(r.y).toBe(2000 + 2300 + 3000)
    expect(r.guides.find((g) => g.kind === 'gap')?.value).toBe(3000)
    expect(r.guides.some((g) => g.kind === 'align')).toBe(true)
    // lejos de todo: queda donde se pidió
    expect(snapRack({ x: 30_000, y: 30_000, w: 1000, h: 1000 }, [otro], 3000, 400)).toMatchObject({ x: 30_000, y: 30_000, guides: [] })
  })

  it('mide la distancia a las paredes y al rack de al lado', async () => {
    const { clearances } = await import('./guides')
    const poly = [{ x: 0, y: 0 }, { x: 40_000, y: 0 }, { x: 40_000, y: 20_000 }, { x: 0, y: 20_000 }]
    const g = clearances({ x: 5000, y: 5000, w: 10_000, h: 1000 }, poly, [{ x: 5000, y: 9000, w: 10_000, h: 1000 }])
    const v = g.map((x) => Math.round(x.value!)).sort((a, b) => a - b)
    // izquierda 5 m (pared), arriba 5 m (pared), abajo 3 m (otro rack), derecha 25 m (pared)
    expect(v).toEqual([3000, 5000, 5000, 25_000])
  })
})

describe('girar, agrandar y achicar', () => {
  it('pasillo: girar sobre su centro, +/- sin moverse y estirar desde un lado', async () => {
    const { rotateRect, growRect, resizeRect, fitToDepot } = await import('./transform')
    const a = { id: 'p', x: 0, y: 10_000, w: 40_000, d: 3000 }
    expect(rotateRect(a)).toEqual({ id: 'p', x: 18_500, y: -8500, w: 3000, d: 40_000 })
    expect(growRect(a, 'd', 1000)).toMatchObject({ y: 9500, d: 4000 })
    expect(growRect(a, 'd', -10_000)).toMatchObject({ d: 500 })
    expect(resizeRect(a, ['l'], { x: 5000, y: 0 })).toMatchObject({ x: 5000, w: 35_000 })
    expect(fitToDepot(rectanglePlan(30_000, 20_000), a)).toMatchObject({ x: 0, w: 30_000 })
  })

  it('girar el depósito entero: el rectángulo de 40 × 20 pasa a 20 × 40 y lo de adentro gira con él', async () => {
    const { rotatePlan } = await import('./transform')
    const plan = { ...rectanglePlan(40_000, 20_000), zones: [{ id: 'z', x: 0, y: 0, w: 10_000, d: 5000, name: 'Oficina' }], racks: [rack({ x: 2000, y: 2000 })] }
    const r = rotatePlan(plan)
    const xs = r.outline.points.map((p) => p.x), ys = r.outline.points.map((p) => p.y)
    expect(Math.max(...xs) - Math.min(...xs)).toBe(20_000)
    expect(Math.max(...ys) - Math.min(...ys)).toBe(40_000)
    expect(r.zones[0]).toMatchObject({ w: 5000, d: 10_000 })
    expect(r.racks![0].orientation).toBe('y')
    // cuatro giros: vuelve a como estaba
    expect(rotatePlan(rotatePlan(rotatePlan(r))).outline.points).toEqual(plan.outline.points)
  })

  it('girar el depósito: las escaleras, las personas y las máquinas se mudan y giran con él', async () => {
    const { rotatePlan } = await import('./transform')
    const obj = { id: 'o', name: 'Escalera', shape: 'escalera' as const, w: 3000, d: 1000, h: 3000, color: '#888888', x: 5000, y: 2000, rot: 0, z: 0 }
    const plan: Plan = { ...rectanglePlan(40_000, 20_000), objects: [obj], symbols: [{ id: 'p', x: 5000, y: 2000, kind: 'persona', rot: 270 }, { id: 'm', x: 5000, y: 2000, kind: 'matafuego' }] }
    const r = rotatePlan(plan)
    // estaba a 5 m de la izquierda y 2 m de arriba: queda a 5 m de arriba y 2 m de la derecha (el centro no se mueve)
    expect(r.objects![0]).toMatchObject({ x: 28_000, y: -5000, rot: 90 })
    expect(r.symbols![0]).toMatchObject({ x: 28_000, y: -5000, rot: 0 })
    expect(r.symbols![1].rot).toBeUndefined()
    const back = rotatePlan(rotatePlan(rotatePlan(r)))
    expect(back.objects).toEqual(plan.objects)
    expect(back.symbols).toEqual(plan.symbols)
  })

  it('girar el depósito: cada arriostre, módulo distinto y espalda queda donde le toca, en los cuatro giros', async () => {
    const { rotatePlan } = await import('./transform')
    const { braceEnds } = await import('./braces')
    const { fitPlacement, frameCenters } = await import('./racks')
    const { backAt } = await import('./wallTies')
    const own = { mods: { 0: { width: 1500 } }, frameHeights: { 0: 9000 } }
    const size = { width: 2700, depth: 1100, upright: 100, backToBackGap: 200 }
    const mk = (o: Partial<RackPlacement>) => fitPlacement(rack({ ...own, ...o }), size)
    for (const orientation of ['x', 'y'] as const) {
      const far = orientation === 'x' ? { x: 4000, y: 8000 } : { x: 8000, y: 4000 }
      let plan: Plan = {
        ...rectanglePlan(40_000, 20_000), columns: [{ id: 'c', x: 12_000, y: 12_000, shape: 'round', w: 300, d: 300 }],
        racks: [mk({ id: 'a', x: 4000, y: 4000, orientation }), mk({ id: 'b', ...far, orientation }), mk({ id: 'w', x: 11_000, y: 4000, orientation, connectors: { wall: true } }), mk({ id: 'g', x: 30_000, y: 11_000, orientation, angle: 30 })],
        braces: [
          { id: '1', a: { rack: 'a', frame: 1, col: 1 }, b: { rack: 'b', frame: 1, col: 0 } },
          { id: '2', a: { rack: 'a', frame: 0 }, b: { rack: 'b', frame: 0 } },
          { id: '3', a: { rack: 'a', frame: 0, col: 0 }, b: { wall: -1 } },
          { id: '4', a: { rack: 'b', frame: 1, col: 1 }, b: { column: 'c' } },
          { id: '5', a: { rack: 'w', frame: 1, col: 0 }, b: { wall: -1 } },
          { id: '6', a: { rack: 'g', frame: 1, col: 1 }, b: { wall: 1 } },
        ],
      }
      const start = plan
      const at = (p: { x: number; y: number }) => ({ x: 20_000 - (p.y - 10_000), y: 10_000 + (p.x - 20_000) })
      const near = (p: { x: number; y: number }, q: { x: number; y: number }) => expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(5)
      for (let i = 0; i < 4; i++) {
        const next = rotatePlan(plan)
        plan.braces!.forEach((br, k) => {
          const e0 = braceEnds(plan, plan.racks!, br, size)!, e1 = braceEnds(next, next.racks!, next.braces![k], size)!
          expect(e0, `arriostre ${br.id}`).toBeTruthy()
          near(e1.a, at(e0.a)); near(e1.b, at(e0.b))
        })
        // la espalda del rack con conector a pared
        const w0 = plan.racks![2], w1 = next.racks![2]
        near(backAt(w1, frameCenters(w1, size)[1]), at(backAt(w0, frameCenters(w0, size)[1])))
        plan = next
      }
      expect(plan.racks).toEqual(start.racks)
      expect(plan.braces).toEqual(start.braces)
    }
  })
})

describe('piezas propias de un rack', () => {
  it('el largo de viga y el fondo propios cambian lo que ocupa el rack', async () => {
    const { fitPlacement } = await import('./racks')
    const size = { width: 2700, depth: 1100, upright: 100, backToBackGap: 200 }
    const base = fitPlacement(rack(), size)
    expect(base.length).toBe(3 * 2700 + 4 * 100)
    const own = fitPlacement(rack({ beamLength: 2000, frameDepth: 900, pair: true }), size)
    expect(own.length).toBe(3 * 2000 + 4 * 100)
    expect(own.depth).toBe(2 * 900 + 200)
  })
  it('la estructura usa las piezas del rack (largo, perfil y altura de cada viga)', async () => {
    const { placementStructure } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const s = placementStructure(DEFAULT_CONFIGURATION, rack({ beamLength: 1800, beamId: 'V176', uprightId: 'P120' }))
    expect(s.config.width).toBe(1800)
    expect(s.upright.id).toBe('P120')
    expect(s.rows[0].modules[0].beam.id).toBe('V176')
  })
})

describe('una pieza sola de un rack', () => {
  it('cambiar una viga de un módulo no cambia los otros módulos', async () => {
    const { placementStructure } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const plain = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 4 }))
    const elev = plain.rows[0].modules[0].levels.filter((l) => l.hasBeam).map((l) => l.elevation)
    const changed = [...elev]; changed[0] = elev[0] + 300
    const s = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 4, mods: { 2: { beamElevations: changed, width: 1800 } } }))
    const beamsOf = (m: number) => s.rows[0].modules.find((x) => x.key === m)!.levels.filter((l) => l.hasBeam).map((l) => l.elevation)
    expect(beamsOf(2)[0]).toBe(changed[0])
    expect(beamsOf(1)).toEqual(elev)
    expect(beamsOf(3)).toEqual(elev)
    expect(s.rows[0].modules.find((x) => x.key === 2)!.width).toBe(1800)
    expect(s.rows[0].modules.find((x) => x.key === 1)!.width).toBe(DEFAULT_CONFIGURATION.width)
  })
  it('una columna solo cambia de alto, pero nunca queda más bajo que sus vigas', async () => {
    const { placementStructure } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const tall = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 3, frameHeights: { 1: 8000 } }))
    expect(tall.rows[0].frames.find((f) => f.key === 1)!.height).toBe(8025) // columnas cada 75
    expect(tall.rows[0].frames.find((f) => f.key === 2)!.height).toBe(DEFAULT_CONFIGURATION.height)
    const low = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 3, frameHeights: { 1: 500 } }))
    const top = low.rows[0].modules[0].levels.filter((l) => l.hasBeam).pop()!
    expect(low.rows[0].frames.find((f) => f.key === 1)!.height).toBeGreaterThan(top.elevation)
  })
  it('en un rack doble, la fila de atrás queda enfrentada con la de adelante', async () => {
    const { placementStructure } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const s = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 3, pair: true, mods: { 0: { width: 1800 } } }))
    const [front, back] = s.rows
    const total = s.totalWidth
    const f0 = front.modules.find((x) => x.key === 0)!, b0 = back.modules.find((x) => x.key === 0)!
    expect(b0.width).toBe(1800)
    // la de atrás está girada 180°: su posición se mide desde el otro extremo
    expect(total - b0.xEnd).toBeCloseTo(f0.xStart)
  })
})

describe('lista de materiales con piezas propias en un rack', () => {
  it('cada largo y cada perfil de viga distinto sale en su renglón, y cada alto de bastidor también', async () => {
    const { placementStructure } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const plain = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 4 }))
    const own = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 4, mods: { 1: { width: 1800 }, 2: { beamId: 'V176' } }, frameHeights: { 0: 8000 } }))
    const vigas = (s: typeof own) => s.materials.filter((m) => m.code.startsWith('VIGA-'))
    const basts = (s: typeof own) => s.materials.filter((m) => m.code.startsWith('COL-'))
    expect(vigas(plain)).toHaveLength(1)
    expect(vigas(own)).toHaveLength(3)                       // la de siempre, la corta y la de otro perfil
    expect(vigas(own).some((m) => m.code.includes('-1800'))).toBe(true)
    expect(vigas(own).some((m) => m.code.includes('V176'))).toBe(true)
    // no se pierden ni se duplican vigas: la cantidad total es la misma
    const total = (s: typeof own) => vigas(s).reduce((n, m) => n + m.qty, 0)
    expect(total(own)).toBe(total(plain))
    expect(basts(own)).toHaveLength(2)                       // las columnas del pórtico alto van aparte
    expect(basts(own).reduce((n, m) => n + m.qty, 0)).toBe(basts(plain).reduce((n, m) => n + m.qty, 0))
  })
  it('el depósito suma las piezas de los racks distintos', async () => {
    const { buildDepot } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const { DEFAULT_LAYOUT } = await import('./layout')
    const plan = { ...rectanglePlan(40_000, 20_000), racks: [rack({ id: 'a', modules: 4 }), rack({ id: 'b', y: 9000, modules: 4, mods: { 0: { width: 1800 } } })] }
    const depot = buildDepot(plan, DEFAULT_CONFIGURATION, DEFAULT_LAYOUT)
    const vigas = depot.materials.filter((m) => m.code.startsWith('VIGA-'))
    expect(vigas.length).toBe(2)
    expect(vigas.reduce((n, m) => n + m.qty, 0)).toBe(depot.racks.reduce((n, r) => n + r.structure.counts.beams, 0))
  })
})

describe('borrar una viga de un módulo y dejar el paso libre', () => {
  it('sacando la viga de abajo de un módulo, sólo ese módulo pierde ese nivel', async () => {
    const { placementStructure } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const plain = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 4 }))
    const elev = plain.rows[0].modules[0].levels.filter((l) => l.hasBeam).map((l) => l.elevation)
    expect(elev.length).toBeGreaterThan(1)
    const s = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 4, mods: { 1: { beamElevations: elev.slice(1) } } }))
    const beams = (m: number) => s.rows[0].modules.find((x) => x.key === m)!.levels.filter((l) => l.hasBeam).map((l) => l.elevation)
    expect(beams(1)).toEqual(elev.slice(1))
    expect(beams(0)).toEqual(elev)
    expect(beams(2)).toEqual(elev)
    // hay menos vigas y menos posiciones que en el rack entero
    expect(s.counts.beams).toBe(plain.counts.beams - 2)
    expect(s.positionsAvailable).toBeLessThan(plain.positionsAvailable)
  })
  it('con el paso libre abajo, ese módulo no lleva pallets en el piso', async () => {
    const { placementStructure } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const config = { ...DEFAULT_CONFIGURATION, floorStorage: true, levels: 3 }
    const plain = placementStructure(config, rack({ modules: 3 }))
    const elev = plain.rows[0].modules[0].levels.filter((l) => l.hasBeam).map((l) => l.elevation)
    const s = placementStructure(config, rack({ modules: 3, mods: { 1: { noFloor: true, beamElevations: elev.slice(1) } } }))
    const onFloor = (st: typeof s, m: number) => st.pallets.filter((p) => p.module === m && p.elevation === 0).length
    expect(onFloor(plain, 1)).toBeGreaterThan(0)
    expect(onFloor(s, 1)).toBe(0)
    expect(onFloor(s, 0)).toBe(onFloor(plain, 0))
    // lo de arriba del paso sigue: queda la viga más alta con sus pallets
    expect(s.rows[0].modules[1].levels.filter((l) => l.hasBeam).map((l) => l.elevation)).toEqual(elev.slice(1))
  })
})

describe('el pórtico por sus piezas: columnas, bases y riendas', () => {
  it('cada pórtico lleva 2 columnas, 2 bases y sus riendas, y salen en renglones separados', async () => {
    const { placementStructure } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const s = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 3 }))
    const porticos = s.rows[0].frames.length
    expect(porticos).toBe(4)
    const qty = (prefix: string) => s.materials.filter((m) => m.code.startsWith(prefix)).reduce((n, m) => n + m.qty, 0)
    expect(qty('COL-')).toBe(porticos * 2)
    expect(qty('BASE-')).toBe(porticos * 2)
    expect(qty('RIENDA-D-')).toBe(s.rows[0].frames.reduce((n, f) => n + f.diagonals, 0))
    expect(qty('RIENDA-H-')).toBe(s.rows[0].frames.reduce((n, f) => n + f.horizontals, 0))
    expect(s.materials.some((m) => m.code.startsWith('BAST-'))).toBe(false)
  })
  it('agregar riendas o sacar una base a un pórtico cambia sólo ese pórtico y la lista de materiales', async () => {
    const { placementStructure } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const plain = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 3 }))
    const d0 = plain.rows[0].frames[0].diagonals
    const s = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 3, frameParts: { 1: { diagonals: d0 + 3, noBaseBack: true } } }))
    const f = (k: number) => s.rows[0].frames.find((x) => x.key === k)!
    expect(f(1).diagonals).toBe(d0 + 3)
    expect(f(1).bases).toEqual([true, false])
    expect(f(0).diagonals).toBe(d0)
    expect(f(0).bases).toEqual([true, true])
    expect(s.counts.diagonals).toBe(plain.counts.diagonals + 3)
    expect(s.counts.basePlates).toBe(plain.counts.basePlates - 1)
    expect(s.counts.anchorBolts).toBe(plain.counts.anchorBolts - 4)
  })
  it('lo que se elige para los pórticos en el módulo inicial vale para todos, salvo el que tiene lo suyo', async () => {
    const { placementStructure } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const plain = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 3 }))
    const d0 = plain.rows[0].frames[0].diagonals, h = DEFAULT_CONFIGURATION.height
    const config = { ...DEFAULT_CONFIGURATION, frameDefault: { diagonals: d0 + 2, backHeight: h + 1000 } }
    const s = placementStructure(config, rack({ modules: 3, frameParts: { 2: { diagonals: d0 } } }))
    const f = (k: number) => s.rows[0].frames.find((x) => x.key === k)!
    expect([f(0).diagonals, f(1).diagonals, f(2).diagonals, f(3).diagonals]).toEqual([d0 + 2, d0 + 2, d0, d0 + 2])
    // la columna de atrás más alta va en todos (también en el que tiene sus propias riendas)
    expect(s.rows[0].frames.every((x) => x.columns[0] === h && x.columns[1] === h + 1050)).toBe(true) // 7000 → 7050 (cada 75)
    expect(s.counts.diagonals).toBe(plain.counts.diagonals + 2 * 3)
  })
  it('módulo inicial y adicional: el inicial lleva 2 pórticos y el adicional suma 1, y juntos dan la fila entera', async () => {
    const { moduleKits, moduleSplit } = await import('../rack/kits')
    const { placementStructure } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const { initial, extra } = moduleKits(DEFAULT_CONFIGURATION)
    const qty = (lines: { code: string; qty: number }[], prefix: string) => lines.filter((l) => l.code.startsWith(prefix)).reduce((n, l) => n + l.qty, 0)
    expect(qty(initial, 'COL-')).toBe(4)
    expect(qty(extra, 'COL-')).toBe(2)
    expect(qty(initial, 'BASE-')).toBe(4)
    expect(qty(extra, 'BASE-')).toBe(2)
    expect(qty(extra, 'VIGA-')).toBe(qty(initial, 'VIGA-'))
    // una fila de 5 módulos = 1 inicial + 4 adicionales, pieza por pieza (en la estructura)
    const five = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 5 }))
    for (const prefix of ['COL-', 'BASE-', 'VIGA-', 'RIENDA-D-', 'RIENDA-H-']) expect(qty(five.materials, prefix)).toBe(qty(initial, prefix) + 4 * qty(extra, prefix))
    expect(moduleSplit(5, 30)).toEqual({ initial: 5, extra: 25 })
    expect(moduleSplit(0, 0)).toEqual({ initial: 0, extra: 0 })
  })
  it('al partir un rack, las riendas propias siguen con su pórtico', async () => {
    const { splitRack } = await import('./racks')
    const size = { width: 2700, depth: 1100, upright: 100, backToBackGap: 200 }
    const plan = { ...rectanglePlan(60_000, 20_000), racks: [rack({ modules: 6, frameParts: { 1: { diagonals: 9 }, 5: { noBaseFront: true } } })] }
    const [a, b] = splitRack(plan, 'r1', 3, size)!.plan.racks!
    expect(a.frameParts).toEqual({ 1: { diagonals: 9 } })
    expect(b.frameParts).toEqual({ 2: { noBaseFront: true } })
  })
})

describe('una columna del pórtico más alta que la otra', () => {
  it('sólo cambia esa columna, y sale aparte en la lista de materiales', async () => {
    const { placementStructure } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const plain = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 3 }))
    const H = DEFAULT_CONFIGURATION.height
    const s = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 3, frameParts: { 2: { backHeight: H + 1500 } } }))
    const f = (k: number) => s.rows[0].frames.find((x) => x.key === k)!
    expect(f(2).columns).toEqual([H, H + 1500])
    expect(f(1).columns).toEqual([H, H])
    // las riendas llegan hasta la columna más baja: no cambian
    expect(f(2).height).toBe(H)
    expect(s.counts.diagonals).toBe(plain.counts.diagonals)
    const cols = s.materials.filter((m) => m.code.startsWith('COL-'))
    expect(cols).toHaveLength(2)
    expect(cols.find((m) => m.code.endsWith(`-${H + 1500}`))?.qty).toBe(1)
    expect(cols.reduce((n, m) => n + m.qty, 0)).toBe(plain.materials.filter((m) => m.code.startsWith('COL-')).reduce((n, m) => n + m.qty, 0))
  })
  it('una columna nunca queda por debajo de las vigas que sostiene', async () => {
    const { placementStructure } = await import('./depot')
    const { DEFAULT_CONFIGURATION } = await import('../rack/technicalSpecs')
    const s = placementStructure(DEFAULT_CONFIGURATION, rack({ modules: 2, frameParts: { 1: { frontHeight: 500 } } }))
    const top = s.rows[0].modules[0].levels.filter((l) => l.hasBeam).pop()!
    expect(s.rows[0].frames.find((x) => x.key === 1)!.columns[0]).toBeGreaterThan(top.elevation)
  })
})
