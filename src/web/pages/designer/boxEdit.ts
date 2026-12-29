/**
 * LA CARGA DE CADA NIVEL Y SUS CAJAS. La carga del módulo (config.load) vale para todos los niveles;
 * un nivel puede tener la suya (config.levelLoads[plano]). Acá está cómo se cambia una u otra, y
 * cómo se saca o se le cambia el peso a una caja tocada en el 3D.
 */
import { DEFAULT_LOAD, loadAt, PALLET_TARE, palletKey, shapeOf, shelfArea, stackOf, WHOLE_LOAD, type LoadSpec } from '../../../shared/rack/load'
import { calculateRackStructure } from '../../../shared/rack/calculateRackStructure'
import { DESIGN_RULES } from '../../../shared/rack/technicalSpecs'
import type { LoadCardStyle, RackConfiguration } from '../../../shared/rack/types'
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
  const resized = (['boxW', 'boxD', 'boxH', 'rollDia', 'rollLen', 'rollAlong', 'shape', 'mode'] as const).some((k) => patch[k] !== undefined && patch[k] !== cur[k])
  const next: LoadSpec = { ...cur, ...patch, ...(resized ? { removed: undefined, weights: undefined } : {}) }
  // el peso del pallet (con la tarima) o del estante sale de lo que se apila
  const manual = own ? next.mode === 'manual' : c.loadKind === 'manual'
  const shape = shapeOf(next, manual)
  const pallet = palletOf(c)
  const stack = shape === 'block' ? null : stackOf(manual ? shelfArea(c.depth, pallet.front, own || c.shelving ? c.width : undefined, !!c.shelving) : pallet, next, shape)
  const weight = stack ? fitKg(stack.weight + (manual ? 0 : PALLET_TARE)) : undefined
  if (own) {
    const levelLoads = [...(c.levelLoads ?? [])]; levelLoads[plane!] = next
    const levelWeights = weight === undefined ? c.levelWeights : Array.from({ length: Math.max(c.levelWeights?.length ?? 0, plane! + 1) }, (_, i) => (i === plane ? weight : c.levelWeights?.[i] ?? null))
    st.update({ levelLoads, levelWeights })
  } else st.update({ load: next, ...(weight === undefined ? {} : { palletWeight: weight }) })
  if (resized) st.pickBox(null)
}

/** Le da (o le saca) carga propia a un nivel. Arranca como copia de la del módulo. */
export function setOwnLoad(plane: number, on: boolean, mode?: LoadSpec['mode'], extra?: Partial<LoadSpec>) {
  const st = useDesigner.getState(), c = st.config
  const n = Math.max(c.levelLoads?.length ?? 0, plane + 1)
  const levelLoads = Array.from({ length: n }, (_, i) => (i === plane ? (on ? { ...DEFAULT_LOAD, ...c.load, removed: undefined, weights: undefined, ...(mode ? { mode } : {}), ...extra } : null) : c.levelLoads?.[i] ?? null))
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

/** Lo propio de UN pallet (su peso, su comentario): lo que se pasa vacío vuelve a ser como los demás. */
export function setPalletOwn(plane: number, slot: number, patch: { kg?: number; note?: string; off?: boolean; card?: LoadCardStyle }) {
  const st = useDesigner.getState()
  const all = { ...st.config.palletLoads }
  const key = palletKey(plane, slot)
  const next = { ...all[key], ...patch }
  for (const k of Object.keys(next) as (keyof typeof next)[]) if (next[k] === undefined || next[k] === '' || next[k] === false) delete next[k]
  if (Object.keys(next).length) all[key] = next; else delete all[key]
  st.update({ palletLoads: Object.keys(all).length ? all : undefined })
}

/** Saca lo elegido: una caja de su pallet, o el pallet entero (su lugar queda vacío). */
export function removePicked() {
  const st = useDesigner.getState(), b = st.pickedBox
  if (!b) return
  if (b.n !== WHOLE_LOAD) { removePickedBox(); return }
  setPalletOwn(b.plane, b.slot ?? 0, { off: true })
  useDesigner.getState().pickBox(null)
}

/** Vuelven todos los pallets que se sacaron (lo demás de cada pallet, su peso y su comentario, queda). */
export function restorePallets() {
  const st = useDesigner.getState()
  const all = Object.fromEntries(Object.entries(st.config.palletLoads ?? {}).map(([k, v]) => { const { off: _off, ...rest } = v; return [k, rest] as const }).filter(([, v]) => Object.keys(v).length))
  st.update({ palletLoads: Object.keys(all).length ? all : undefined })
}

/**
 * Un nombre para muchos pallets juntos: los de una viga (`plane` ≥ 0), los del piso (-1) o todos los
 * del módulo (null). Los pallets de ese grupo que tenían un nombre propio pasan a llevar éste.
 * Vacío: sin nombre (vuelven a llevar el de más arriba, si hay).
 */
export function setGroupNote(plane: number | null, note: string | undefined) {
  const st = useDesigner.getState(), c = st.config
  const clean = note?.trim() || undefined
  // los nombres propios de los pallets del grupo se sacan (así todos muestran el del grupo)
  const inGroup = (key: string) => plane === null || Number(key.split(':')[0]) === plane
  const pallets: NonNullable<typeof c.palletLoads> = {}
  for (const [k, v] of Object.entries(c.palletLoads ?? {})) {
    const { note: _n, ...rest } = v
    const next = inGroup(k) ? rest : v
    if (Object.keys(next).length) pallets[k] = next
  }
  if (plane === null) {
    // todo el módulo: el nombre va en la carga del módulo; las vigas con nombre propio lo pierden
    const levelLoads = c.levelLoads?.map((l) => { if (!l) return l; const { note: _n, ...rest } = l; return rest })
    st.update({ load: { ...DEFAULT_LOAD, ...c.load, note: clean }, levelNotes: undefined, levelLoads, palletLoads: Object.keys(pallets).length ? pallets : undefined })
  } else if (plane >= 0) {
    const levelNotes = Array.from({ length: Math.max(c.levelNotes?.length ?? 0, plane + 1) }, (_, i) => (i === plane ? clean ?? null : c.levelNotes?.[i] ?? null))
    const levelLoads = c.levelLoads?.map((l, i) => { if (!l || i !== plane) return l; const { note: _n, ...rest } = l; return rest })
    st.update({ levelNotes: levelNotes.some(Boolean) ? levelNotes : undefined, levelLoads, palletLoads: Object.keys(pallets).length ? pallets : undefined })
  } else {
    // el piso: cada pallet del piso con ese nombre
    const ppm = Math.max(1, ...Object.keys(c.palletLoads ?? {}).map((k) => Number(k.split(':')[1]) + 1), 4)
    for (let slot = 0; slot < ppm; slot++) {
      const k = palletKey(-1, slot)
      const v = { ...pallets[k], ...(clean ? { note: clean } : {}) }
      if (Object.keys(v).length) pallets[k] = v; else delete pallets[k]
    }
    st.update({ palletLoads: Object.keys(pallets).length ? pallets : undefined })
  }
}
