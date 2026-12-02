/**
 * LA CARGA DE CADA NIVEL Y SUS CAJAS. La carga del módulo (config.load) vale para todos los niveles;
 * un nivel puede tener la suya (config.levelLoads[plano]). Acá está cómo se cambia una u otra, y
 * cómo se saca o se le cambia el peso a una caja tocada en el 3D.
 */
import { DEFAULT_LOAD, loadAt, PALLET_TARE, stackBoxes, WHOLE_LOAD, type LoadSpec } from '../../../shared/rack/load'
import { calculateRackStructure } from '../../../shared/rack/calculateRackStructure'
import { DESIGN_RULES } from '../../../shared/rack/technicalSpecs'
import type { RackConfiguration } from '../../../shared/rack/types'
import { useDesigner } from './designerStore'

const L = DESIGN_RULES.limits
const fitKg = (kg: number) => Math.max(L.palletWeight.min, Math.min(L.palletWeight.max, Math.round(kg)))

/** El pallet con el que se arman las cajas (el del módulo). */
const palletOf = (c: RackConfiguration) => calculateRackStructure({ ...c, sections: [], positions: 1 }).pallet

/**
 * Cambia la carga de un nivel (`plane` ≥ 0 y con carga propia) o la de todo el módulo. Con cajas, el
 * peso del pallet sale de las cajas (más la tarima). Si cambia la medida de la caja, las cajas sacadas
 * y los pesos propios se olvidan (ya no son las mismas cajas).
 */
export function patchLoad(plane: number | null, patch: Partial<LoadSpec>) {
  const st = useDesigner.getState(), c = st.config
  const own = plane !== null && plane >= 0 && !!c.levelLoads?.[plane]
  const cur = own ? loadAt(c, plane!) : { ...DEFAULT_LOAD, ...c.load }
  const resized = (['boxW', 'boxD', 'boxH'] as const).some((k) => patch[k] !== undefined && patch[k] !== cur[k])
  const next: LoadSpec = { ...cur, ...patch, ...(resized ? { removed: undefined, weights: undefined } : {}) }
  const weight = next.mode === 'boxes' ? fitKg(stackBoxes(palletOf(c), next).weight + PALLET_TARE) : undefined
  if (own) {
    const levelLoads = [...(c.levelLoads ?? [])]; levelLoads[plane!] = next
    const levelWeights = weight === undefined ? c.levelWeights : Array.from({ length: Math.max(c.levelWeights?.length ?? 0, plane! + 1) }, (_, i) => (i === plane ? weight : c.levelWeights?.[i] ?? null))
    st.update({ levelLoads, levelWeights })
  } else st.update({ load: next, ...(weight === undefined ? {} : { palletWeight: weight }) })
  if (resized) st.pickBox(null)
}

/** Le da (o le saca) carga propia a un nivel. Arranca como copia de la del módulo. */
export function setOwnLoad(plane: number, on: boolean, mode?: LoadSpec['mode']) {
  const st = useDesigner.getState(), c = st.config
  const n = Math.max(c.levelLoads?.length ?? 0, plane + 1)
  const levelLoads = Array.from({ length: n }, (_, i) => (i === plane ? (on ? { ...DEFAULT_LOAD, ...c.load, removed: undefined, weights: undefined, ...(mode ? { mode } : {}) } : null) : c.levelLoads?.[i] ?? null))
  st.update({ levelLoads: levelLoads.some(Boolean) ? levelLoads : undefined })
  st.pickBox(null)
}

/** La carga a la que pertenece la caja elegida: la propia de su nivel, o la del módulo (plane null). */
export function pickedScope(c: RackConfiguration, plane: number): number | null {
  return plane >= 0 && c.levelLoads?.[plane] ? plane : null
}

/** Saca del pallet la caja elegida (las de arriba bajan). */
export function removePickedBox() {
  const st = useDesigner.getState(), b = st.pickedBox
  // (la carga entera no se saca así: es una caja lo que se saca)
  if (!b || b.n === WHOLE_LOAD) return
  const scope = pickedScope(st.config, b.plane)
  const cur = scope === null ? { ...DEFAULT_LOAD, ...st.config.load } : loadAt(st.config, scope)
  const weights = { ...cur.weights }; delete weights[b.n]
  patchLoad(scope, { removed: [...new Set([...(cur.removed ?? []), b.n])], weights: Object.keys(weights).length ? weights : undefined })
  st.pickBox(null)
}

/** El peso propio de la caja elegida (null = como las demás). */
export function setPickedBoxKg(kg: number | null) {
  const st = useDesigner.getState(), b = st.pickedBox
  if (!b) return
  const scope = pickedScope(st.config, b.plane)
  const cur = scope === null ? { ...DEFAULT_LOAD, ...st.config.load } : loadAt(st.config, scope)
  const weights = { ...cur.weights }
  if (kg === null || kg === cur.boxKg) delete weights[b.n]; else weights[b.n] = kg
  patchLoad(scope, { weights: Object.keys(weights).length ? weights : undefined })
}

/**
 * Cambia algo de la carga elegida entera (el bloque de un nivel): si ese nivel usaba la carga de todos,
 * pasa a tener la suya, así el cambio (por ejemplo, el comentario) queda sólo en ese nivel. El piso
 * (plane -1) lleva la carga del módulo.
 */
export function patchWholeLoad(plane: number, patch: Partial<LoadSpec>) {
  const picked = useDesigner.getState().pickedBox
  if (plane >= 0 && !useDesigner.getState().config.levelLoads?.[plane]) setOwnLoad(plane, true)
  patchLoad(plane >= 0 ? plane : null, patch)
  if (picked) useDesigner.getState().pickBox(picked)
}

/** Cuánto pesa cada pallet de un nivel (plane -1 = el piso, que lleva el peso del módulo). */
export function setLevelWeight(plane: number, kg: number) {
  const st = useDesigner.getState(), c = st.config
  if (plane < 0) { st.update({ palletWeight: kg }); return }
  const arr = Array.from({ length: Math.max(c.levelWeights?.length ?? 0, plane + 1) }, (_, i) => c.levelWeights?.[i] ?? null)
  arr[plane] = kg === c.palletWeight ? null : kg
  st.update({ levelWeights: arr.some((x) => x) ? arr : undefined })
}
