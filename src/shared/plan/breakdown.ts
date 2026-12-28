/**
 * DESGLOSE DE LA OBRA: lo que lleva el depósito entero, contado pieza por pieza a partir de los
 * racks ya calculados. Los pórticos se agrupan por medida (alto de columnas, fondo y perfil) con sus
 * columnas, bases y riendas; las vigas por perfil y largo; y, con varios módulos (A, B…), lo de cada uno.
 */
import { DESIGN_RULES } from '../rack/technicalSpecs'
import { moduleSplit } from '../rack/kits'
import { clawTope, clawDouble } from '../rack/types'
import type { PlacedRack } from './depot'

export interface FrameGroup {
  /** Alto de las columnas (la de adelante y la de atrás) y fondo del pórtico, en mm. */
  front: number
  back: number
  depth: number
  upright: string
  frames: number
  columns: number
  bases: number
  diagonals: number
  horizontals: number
}
export interface BeamGroup { beam: string; length: number; beams: number }
export interface ModuleGroup { id: string; name: string; rows: number; modules: number; frames: number; positions: number }

export interface Breakdown {
  rows: number
  modules: number
  initial: number
  extra: number
  frames: number
  columns: number
  bases: number
  diagonals: number
  horizontals: number
  beams: number
  safetyPins: number
  anchorBolts: number
  levels: number
  positions: number
  capacity: number
  frameGroups: FrameGroup[]
  beamGroups: BeamGroup[]
  byModule: ModuleGroup[]
  /** Arriostres sobre el pasillo: largo de cada uno (mm). Los pone quien arma el desglose (salen del plano). */
  braces?: number[]
}

/**
 * @param racks los racks calculados del depósito (Depot.racks)
 * @param moduleOf para cada rack, el id y el nombre de su módulo (A, B…), si el proyecto tiene varios
 */
export function depotBreakdown(racks: PlacedRack[], moduleOf?: (r: PlacedRack) => { id: string; name: string }): Breakdown {
  const frames = new Map<string, FrameGroup>()
  const beams = new Map<string, BeamGroup>()
  const mods = new Map<string, ModuleGroup>()
  let rows = 0, modules = 0, safetyPins = 0, anchorBolts = 0, levels = 0, positions = 0, capacity = 0
  for (const r of racks) {
    const s = r.structure
    const nRows = r.placement.pair ? 2 : 1
    rows += nRows
    modules += s.modules.length
    safetyPins += s.counts.safetyPins
    anchorBolts += s.counts.anchorBolts
    levels = Math.max(levels, s.storageLevels)
    positions += s.positionsAvailable
    capacity += s.totalCapacity
    for (const f of s.frames) {
      const [front, back] = f.columns
      const key = `${front}|${back}|${s.config.depth}|${s.upright.id}`
      const g = frames.get(key) ?? { front, back, depth: s.config.depth, upright: s.upright.name, frames: 0, columns: 0, bases: 0, diagonals: 0, horizontals: 0 }
      g.frames++
      g.columns += 2
      g.bases += (f.bases[0] ? 1 : 0) + (f.bases[1] ? 1 : 0)
      g.diagonals += f.diagonals
      g.horizontals += f.horizontals
      frames.set(key, g)
    }
    for (const m of s.modules)
      for (const lv of m.levels) {
        if (!lv.hasBeam) continue
        const bp = lv.beam ?? m.beam
        const tope = clawTope(lv.claw), dbl = clawDouble(lv.claw)
        const key = `${bp.id}|${m.width}|${tope ? 'T' : ''}${dbl ? 'D' : ''}`
        const g = beams.get(key) ?? { beam: `${bp.name}${tope && dbl ? ' (garra tope doble)' : tope ? ' (garra tope)' : dbl ? ' (garra doble)' : ''}`, length: m.width, beams: 0 }
        g.beams += DESIGN_RULES.beamsPerLevel
        beams.set(key, g)
      }
    if (moduleOf) {
      const t = moduleOf(r)
      const g = mods.get(t.id) ?? { id: t.id, name: t.name, rows: 0, modules: 0, frames: 0, positions: 0 }
      g.rows += nRows
      g.modules += s.modules.length
      g.frames += s.frames.length
      g.positions += s.positionsAvailable
      mods.set(t.id, g)
    }
  }
  const frameGroups = [...frames.values()].sort((a, b) => b.frames - a.frames || a.front - b.front)
  const beamGroups = [...beams.values()].sort((a, b) => a.length - b.length)
  const split = moduleSplit(rows, modules)
  const sum = (k: keyof Pick<FrameGroup, 'frames' | 'columns' | 'bases' | 'diagonals' | 'horizontals'>) => frameGroups.reduce((n, g) => n + g[k], 0)
  return {
    rows, modules, initial: split.initial, extra: split.extra,
    frames: sum('frames'), columns: sum('columns'), bases: sum('bases'), diagonals: sum('diagonals'), horizontals: sum('horizontals'),
    beams: beamGroups.reduce((n, g) => n + g.beams, 0), safetyPins, anchorBolts, levels, positions, capacity,
    frameGroups, beamGroups, byModule: [...mods.values()],
  }
}
