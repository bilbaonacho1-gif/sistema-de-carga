/**
 * LAS VIGAS DEL MÓDULO, UNA POR UNA: cambiarle la altura a una, agregar otra arriba o abajo y sacar
 * una. Al agregar o sacar, lo que cada plano de vigas tenía propio (perfil, garra, peso, carga,
 * accesorios, pallets) se corre con su viga, así no queda en la viga equivocada.
 */
import { DESIGN_RULES } from '../../../shared/rack/technicalSpecs'
import { levelMoves, SHELVING } from '../../../shared/rack/shelving'
import type { RackConfiguration, RackStructure } from '../../../shared/rack/types'
import { useDesigner } from './designerStore'

const L = DESIGN_RULES.limits

/** Las vigas del módulo, de abajo hacia arriba (su altura desde el piso). */
export const beamElevationsOf = (s: RackStructure): number[] => (s.rows[0]?.modules[0]?.levels ?? []).filter((l) => l.hasBeam).map((l) => l.elevation)

/** Una viga a otra altura: las vecinas se corren lo justo para no pisarse. */
export function setBeamElevation(s: RackStructure, i: number, v: number) {
  const arr = beamElevationsOf(s)
  if (i < 0 || i >= arr.length) return
  arr[i] = v
  const { gap, min } = levelMoves(s.shelving, s.config.height)
  for (let k = i + 1; k < arr.length; k++) arr[k] = Math.max(arr[k], arr[k - 1] + gap)
  for (let k = i - 1; k >= 0; k--) arr[k] = Math.min(arr[k], arr[k + 1] - gap)
  if (arr[0] < min) return
  useDesigner.getState().update({ beamElevations: arr })
}

/** Dónde iría una viga nueva arriba o abajo de la `i` (en el medio del hueco). Null si no hay lugar. */
export function newBeamSpot(s: RackStructure, i: number, where: 'above' | 'below'): number | null {
  const arr = beamElevationsOf(s)
  if (i < 0 || i >= arr.length || s.config.levels >= L.levels.max) return null
  const { step, room, top } = levelMoves(s.shelving, s.config.height)
  const from = where === 'above' ? arr[i] : i > 0 ? arr[i - 1] : 0
  const to = where === 'above' ? (i + 1 < arr.length ? arr[i + 1] : top) : arr[i]
  if (to - from < room) return null
  return Math.round((from + to) / 2 / step) * step
}

/** Corre lo propio de cada plano de vigas al agregar (`add`) o sacar una viga en el lugar `at`. */
function shiftPlanes(c: RackConfiguration, at: number, add: boolean): Partial<RackConfiguration> {
  const list = <T,>(arr: (T | null)[] | undefined, empty: T | null): (T | null)[] | undefined => {
    if (!arr) return undefined
    const out = [...arr]
    while (out.length < at) out.push(empty)
    if (add) out.splice(at, 0, empty); else out.splice(at, 1)
    return out.some((x) => x !== null && x !== undefined && !(typeof x === 'object' && !Object.keys(x as object).length)) ? out : undefined
  }
  const levels = list(c.accessories?.levels as (object | null)[] | undefined, {})?.map((l) => l ?? {})
  const pallets = c.palletLoads ? Object.fromEntries(Object.entries(c.palletLoads).flatMap(([k, v]) => {
    const [plane, slot] = k.split(':').map(Number)
    if (plane < at) return [[k, v] as const]
    if (!add && plane === at) return []
    return [[`${plane + (add ? 1 : -1)}:${slot}`, v] as const]
  })) : undefined
  return {
    levelBeamIds: list(c.levelBeamIds, null), levelClaws: list(c.levelClaws, null), levelWeights: list(c.levelWeights, null), levelLoads: list(c.levelLoads, null),
    accessories: { ...c.accessories, levels: levels as NonNullable<RackConfiguration['accessories']>['levels'] },
    palletLoads: pallets && Object.keys(pallets).length ? pallets : undefined,
  }
}

/** Agrega una viga arriba o abajo de la `i`. Devuelve qué número de viga quedó la nueva (o null si no hay lugar). */
export function addBeam(s: RackStructure, i: number, where: 'above' | 'below'): number | null {
  const spot = newBeamSpot(s, i, where)
  if (spot === null) return null
  const arr = beamElevationsOf(s)
  const at = where === 'above' ? i + 1 : i
  arr.splice(at, 0, spot)
  const st = useDesigner.getState()
  st.update({ levels: st.config.levels + 1, beamElevations: arr, ...shiftPlanes(st.config, at, true) })
  st.pickBeam(at)
  return at
}

/** Saca la viga `i` (siempre queda al menos una). Las demás no se mueven. */
export function removeBeam(s: RackStructure, i: number): boolean {
  const arr = beamElevationsOf(s)
  if (arr.length <= (s.shelving ? SHELVING.levels.min : 1) || i < 0 || i >= arr.length) return false
  arr.splice(i, 1)
  const st = useDesigner.getState()
  st.update({ levels: st.config.levels - 1, beamElevations: arr, ...shiftPlanes(st.config, i, false) })
  st.pickBeam(null)
  return true
}
