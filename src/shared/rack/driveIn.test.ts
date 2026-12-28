import { describe, expect, it } from 'vitest'
import { calculateRackStructure } from './calculateRackStructure'
import { betweenRails, driveInDepth, driveInPallet, driveInPorticos, frameShare, laneWidth, sanitizeDriveIn, toDriveIn } from './driveIn'
import { addModule, configFor, moduleList } from './modules'
import { DEFAULT_CONFIGURATION, PALLET_TYPES } from './technicalSpecs'
import type { RackConfiguration } from './types'

const arlog = PALLET_TYPES.find((p) => p.id === 'arlog')!
const pen = (patch: Partial<RackConfiguration> = {}, lanes = 3): RackConfiguration => {
  const c = { ...DEFAULT_CONFIGURATION, ...toDriveIn(DEFAULT_CONFIGURATION, arlog), ...patch } as RackConfiguration
  return { ...c, positions: lanes * (c.driveIn?.deep ?? 1) * c.levels }
}

describe('rack penetrable', () => {
  it('el pallet va con el lado largo atravesado y la calle le deja aire a los costados', () => {
    expect(driveInPallet(arlog, {}).front).toBe(1200)
    expect(driveInPallet(arlog, { narrow: true }).front).toBe(1000)
    expect(laneWidth(arlog, {})).toBe(1350)
    expect(betweenRails(1350, 1200)).toBe(1040)
  })

  it('el fondo sale de cuántos pallets van uno detrás del otro', () => {
    expect(driveInDepth(arlog, { deep: 5 })).toBe(5250)
    expect(calculateRackStructure(pen({ depth: 900 })).config.depth).toBe(5250)
    expect(calculateRackStructure(pen({ driveIn: { deep: 8, gap: 0 } })).config.depth).toBe(8000)
  })

  it('reparte los pórticos: el primero al frente, el último atrás y sin pisarse', () => {
    for (const depth of [2100, 3150, 5250, 8400, 21_000]) {
      const p = driveInPorticos(depth, { deep: 2 })
      expect(p[0].at).toBe(0)
      expect(p[p.length - 1].at + p[p.length - 1].depth).toBe(depth)
      p.slice(1).forEach((q, i) => { expect(q.at).toBeGreaterThan(p[i].at + p[i].depth); expect(q.at - p[i].at - p[i].depth).toBeLessThanOrEqual(1300) })
      expect(frameShare(depth, p)).toBeLessThanOrEqual(1)
    }
    expect(driveInPorticos(5250, { deep: 5, frames: 4 })).toHaveLength(4)
  })

  it('un lugar por pallet: calles por niveles por pallets de fondo', () => {
    const s = calculateRackStructure(pen())
    expect(s.modules).toHaveLength(3)
    expect(s.positionsAvailable).toBe(3 * 3 * 5)
    const depths = [...new Set(s.positions.filter((p) => p.module === 0).map((p) => p.depthAt))].sort((a, b) => a! - b!)
    expect(depths).toEqual([525, 1575, 2625, 3675, 4725])
  })

  it('cuenta columnas, ménsulas, rieles y vigas', () => {
    const s = calculateRackStructure(pen()), n = s.driveIn!.porticos.length
    expect(s.counts.frames).toBe(4 * n)
    expect(s.counts.uprights).toBe(4 * n * 2)
    // dos niveles de riel: las dos líneas del medio llevan ménsula doble y las dos puntas simple
    expect(s.counts.armsDouble).toBe(2 * 2 * n * 2)
    expect(s.counts.armsSingle).toBe(2 * 2 * n * 2)
    expect(s.counts.rails).toBe(3 * 2 * 2)
    // arriba, una por pórtico y la de la última columna; atrás, una por nivel de riel
    expect(s.counts.beams).toBe(3 * (n + 1 + 2))
    // por adelante no va ninguna viga: por ahí entra el autoelevador
    expect(s.beams.length === 0).toBe(true)
    const q = (code: string) => s.materials.find((m) => m.code.startsWith(code))?.qty
    expect(q('MENSULA-DOBLE')).toBe(s.counts.armsDouble)
    expect(q('RIEL-PEN')).toBe(12)
    expect(s.materials.filter((m) => m.code.startsWith('COL-')).reduce((a, m) => a + m.qty, 0)).toBe(s.counts.uprights)
    expect(s.materials.filter((m) => m.code.startsWith('VIGA-')).reduce((a, m) => a + m.qty, 0)).toBe(s.counts.beams)
  })

  it('con dos entradas no lleva vigas atrás', () => {
    const one = calculateRackStructure(pen()), two = calculateRackStructure(pen({ driveIn: { deep: 5, through: true } }))
    expect(one.counts.beams - two.counts.beams).toBe(3 * 2)
    expect(two.positionsAvailable).toBe(one.positionsAvailable)
  })

  it('todos los niveles entran debajo de las vigas de arriba', () => {
    for (const levels of [2, 3, 4]) {
      const s = calculateRackStructure(pen({ levels, height: 6000 }))
      const up = s.modules[0].levels
      expect(up).toHaveLength(levels)
      for (const l of up) expect(l.clearHeight).toBeGreaterThan(900)
      expect(up[up.length - 1].elevation + up[up.length - 1].clearHeight).toBeLessThan(6000)
    }
  })

  it('avisa si la calle es angosta', () => {
    const w = (width: number) => calculateRackStructure(pen({ width })).warnings.map((x) => x.code)
    expect(w(1350).some((c) => c.startsWith('width-') || c.startsWith('lane-'))).toBe(false)
    expect(w(1220).some((c) => c.startsWith('width-'))).toBe(true)
    expect(w(1900).some((c) => c.startsWith('lane-'))).toBe(true)
  })

  it('cada módulo del proyecto guarda si es penetrable', () => {
    const c = addModule({ ...DEFAULT_CONFIGURATION })
    const [a, b] = moduleList(c)
    const two = { ...c, ...toDriveIn(c, arlog) } as RackConfiguration
    expect(configFor(two, b.id).driveIn).toEqual({ deep: 5 })
    expect(configFor(two, a.id).driveIn).toBeUndefined()
  })

  it('lo guardado se revisa', () => {
    expect(sanitizeDriveIn(undefined)).toBeUndefined()
    expect(sanitizeDriveIn({ deep: 500, gap: -4, through: 1 })).toEqual({ deep: 30, through: true, gap: 0 })
    expect(sanitizeDriveIn({})).toEqual({ deep: 4 })
  })
})
