/**
 * DESGLOSE DE LA OBRA: lo que lleva el depósito entero, contado pieza por pieza a partir de los
 * racks ya calculados. Los pórticos se agrupan por medida (alto de columnas, fondo y perfil) con sus
 * columnas, bases y riendas; las vigas por perfil y largo; y, con varios módulos (A, B…), lo de cada uno.
 */
import { DESIGN_RULES } from '../rack/technicalSpecs'
import { moduleSplit } from '../rack/kits'
import { baysOf } from '../rack/triple'
import { clawTope, clawDouble } from '../rack/types'
import type { PlacedRack } from './depot'

export interface FrameGroup {
  /** Alto de las columnas (la de adelante y la de atrás) y fondo del pórtico, en mm. */
  front: number
  back: number
  depth: number
  /** Pórtico triple: el alto de la columna del medio. */
  mid?: number
  /** El fondo de cada tramo (uno, o dos con pórtico triple): de eso sale el largo de las riendas. */
  bays: number[]
  /** Micro tramos de columna (sólo con pórtico triple). */
  stubs: number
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
  stubs: number
  /** Rack penetrable: ménsulas y rieles. */
  arms: number
  rails: number
  /** Estantería: columnas, estantes (y cuáles) y cruces. */
  shelfColumns: number
  shelves: number
  crosses: number
  shelfGroups: { name: string; shelves: number }[]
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
  let rows = 0, modules = 0, safetyPins = 0, anchorBolts = 0, levels = 0, positions = 0, capacity = 0, arms = 0, rails = 0, shelfColumns = 0, crosses = 0
  const shelves = new Map<string, number>()
  for (const r of racks) {
    const s = r.structure
    const nRows = r.placement.pair ? 2 : 1
    rows += nRows
    modules += s.modules.length
    safetyPins += s.counts.safetyPins
    anchorBolts += s.counts.anchorBolts
    arms += s.counts.armsDouble + s.counts.armsSingle
    rails += s.counts.rails
    // penetrable: en cada línea de columnas van varios pórticos sueltos, uno detrás del otro
    const lane = s.driveIn, per = lane ? lane.porticos.length : 1
    levels = Math.max(levels, s.storageLevels)
    positions += s.positionsAvailable
    capacity += s.totalCapacity
    if (s.shelving) {
      shelfColumns += s.counts.uprights
      crosses += s.counts.sideCrosses + s.counts.backCrosses
      for (const m of s.modules) for (const l of m.levels) { const name = (l.beam ?? m.beam).name; shelves.set(name, (shelves.get(name) ?? 0) + 1) }
    }
    else for (const f of s.frames) {
      const [front, back] = f.columns
      const bays = lane ? [lane.porticos[0].depth] : baysOf(s.config), depth = lane ? bays[0] : s.config.depth, mid = f.mid?.height
      const key = `${front}|${back}|${mid ?? ''}|${bays.join('+')}|${depth}|${s.upright.id}`
      const g = frames.get(key) ?? { front, back, ...(mid ? { mid } : {}), bays, stubs: 0, depth, upright: s.upright.name, frames: 0, columns: 0, bases: 0, diagonals: 0, horizontals: 0 }
      g.frames += per
      g.columns += (bays.length + 1) * per
      g.bases += ((f.bases[0] ? 1 : 0) + (f.bases[1] ? 1 : 0) + (f.mid?.base ? 1 : 0)) * per
      g.diagonals += f.diagonals * bays.length * per
      g.horizontals += f.horizontals * bays.length * per
      g.stubs += f.mid?.stubs.length ?? 0
      frames.set(key, g)
    }
    // penetrable: las vigas atan las columnas arriba y, con una sola entrada, atrás en cada nivel
    if (lane) for (const m of s.modules) {
      const key = `${m.beam.id}|${m.width}|`, g = beams.get(key) ?? { beam: m.beam.name, length: m.width, beams: 0 }
      g.beams += lane.topBeams.length + (lane.through ? 0 : m.levels.filter((l) => l.hasBeam).length)
      beams.set(key, g)
    }
    else if (!s.shelving) for (const m of s.modules)
      for (const lv of m.levels) {
        if (!lv.hasBeam) continue
        const tope = clawTope(lv.claw), dbl = clawDouble(lv.claw)
        // el par de los costados y, con pórtico triple, la del medio
        for (const [bp, qty] of [[lv.beam ?? m.beam, DESIGN_RULES.beamsPerLevel], ...(m.midBeam ? [[m.midBeam, 1]] : [])] as [typeof m.beam, number][]) {
        const key = `${bp.id}|${m.width}|${tope ? 'T' : ''}${dbl ? 'D' : ''}`
        const g = beams.get(key) ?? { beam: `${bp.name}${tope && dbl ? ' (garra tope doble)' : tope ? ' (garra tope)' : dbl ? ' (garra doble)' : ''}`, length: m.width, beams: 0 }
        g.beams += qty
        beams.set(key, g)
        }
      }
    if (moduleOf) {
      const t = moduleOf(r)
      const g = mods.get(t.id) ?? { id: t.id, name: t.name, rows: 0, modules: 0, frames: 0, positions: 0 }
      g.rows += nRows
      g.modules += s.modules.length
      g.frames += s.shelving ? 0 : s.frames.length * per
      g.positions += s.positionsAvailable
      mods.set(t.id, g)
    }
  }
  const frameGroups = [...frames.values()].sort((a, b) => b.frames - a.frames || a.front - b.front)
  const beamGroups = [...beams.values()].sort((a, b) => a.length - b.length)
  const split = moduleSplit(rows, modules)
  const sum = (k: keyof Pick<FrameGroup, 'frames' | 'columns' | 'bases' | 'diagonals' | 'horizontals' | 'stubs'>) => frameGroups.reduce((n, g) => n + g[k], 0)
  return {
    rows, modules, initial: split.initial, extra: split.extra,
    frames: sum('frames'), columns: sum('columns'), bases: sum('bases'), diagonals: sum('diagonals'), horizontals: sum('horizontals'), stubs: sum('stubs'), arms, rails,
    shelfColumns, crosses, shelves: [...shelves.values()].reduce((n, q) => n + q, 0), shelfGroups: [...shelves].map(([name, q]) => ({ name, shelves: q })),
    beams: beamGroups.reduce((n, g) => n + g.beams, 0), safetyPins, anchorBolts, levels, positions, capacity,
    frameGroups, beamGroups, byModule: [...mods.values()],
  }
}
