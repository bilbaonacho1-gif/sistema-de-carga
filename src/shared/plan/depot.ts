/**
 * EL DEPÓSITO COMPLETO: cada rack ubicado se arma con el mismo motor del cotizador
 * (calculateRackStructure) y se suman posiciones, capacidad y la lista de materiales.
 */
import { middleAt, withDepth } from '../rack/triple'
import { activeModuleId, configFor, defaultModuleId, moduleList, specOf } from '../rack/modules'
import { calculateRackStructure, sanitizeConfiguration } from '../rack/calculateRackStructure'
import { backToBackGapOf } from '../rack/connectors'
import { shelfAisle } from '../rack/shelving'
import type { ComponentCounts, MaterialLine, RackConfiguration, RackSection, RackStructure, RowEnd } from '../rack/types'
import { planArea } from './geometry'
import { spacerQty, wallBehind, wallTieEnds, wallTieFrames, wallTieQty, type WallHit } from './wallTies'
import { autoLayout, type LayoutOptions, type LayoutResult, type RackModuleSize } from './layout'
import { manualLayout, rackIssues } from './racks'
import type { Plan, RackPlacement } from './types'
import { metros } from '../units'
import { profilesOf } from '../rack/profiles'
import { topSlats } from '../rack/levelAccessories'
import { braceLines } from './braces'

export interface PlacedRack {
  placement: RackPlacement
  structure: RackStructure
  /** Pórticos (índice en la fila) que quedan contra una pared y llevan conector regulable a pared. */
  wallFrames?: number[]
  /** Puntas de la fila que quedan contra una pared de costado y llevan conector a pared (si se eligió ponerlos en las puntas). */
  wallEnds?: RowEnd[]
  /** La pared que tiene detrás cada pórtico con conector (por su índice): a cuánto queda y qué alto tiene ahí, para que el conector llegue hasta ella en el 3D. */
  wallBehind?: Record<number, WallHit>
}

export interface Depot {
  layout: LayoutResult
  /** Racks ubicados a mano (si no, los ubicó la distribución automática). */
  manual: boolean
  /** Racks con problemas: id → motivo (se pisa, choca con una columna, queda afuera…). */
  issues: Record<string, string>
  racks: PlacedRack[]
  /** Un módulo de muestra del rack elegido (para medidas y perfiles). */
  sample: RackStructure
  positions: number
  capacity: number
  materials: MaterialLine[]
  /** Piezas de todos los racks juntos (para los accesorios). */
  counts: ComponentCounts
  /** Arriostres superiores (sobre el pasillo o a la pared): largo de cada uno (mm). */
  braces: number[]
}

/** Los arriostres superiores en la lista de materiales: uno por largo (redondeado a 5 cm), aparte los que van a la pared y los que van a una columna del edificio. */
type BraceKind = 'pasillo' | 'pared' | 'columna'
const BRACE_KIND: Record<BraceKind, { name: string; code: string; detail: string }> = {
  pasillo: { name: 'Arriostre superior sobre el pasillo', code: 'PASILLO', detail: 'une las columnas de dos racks enfrentados sobre el pasillo' },
  pared: { name: 'Arriostre superior a la pared', code: 'PARED', detail: 'de la columna de un rack a la pared, cruzando el pasillo' },
  columna: { name: 'Arriostre superior a la columna', code: 'COLUMNA', detail: 'de la columna de un rack a una columna del edificio, cruzando el pasillo' },
}
function braceMaterials(list: { length: number; name?: string; toWall?: boolean; toColumn?: boolean }[]): MaterialLine[] {
  const by = new Map<string, { len: number; name: string; qty: number; kind: BraceKind }>()
  for (const b of list) {
    const kind: BraceKind = b.toWall ? 'pared' : b.toColumn ? 'columna' : 'pasillo'
    const len = Math.ceil(b.length / 50) * 50, name = b.name?.trim() || BRACE_KIND[kind].name
    const k = `${len}|${name}|${kind}`
    const g = by.get(k) ?? { len, name, qty: 0, kind }
    g.qty++
    by.set(k, g)
  }
  return [...by.values()].sort((a, b) => a.len - b.len || a.name.localeCompare(b.name)).map((g) => ({
    code: `ARRIOSTRE-${BRACE_KIND[g.kind].code}-${g.len}-${g.name.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}`, group: 'Estructura', qty: g.qty, name: g.name,
    detail: `${metros(g.len)} de largo · ${BRACE_KIND[g.kind].detail}`,
  }))
}

/** Medidas de un módulo del rack configurado (las que usa la distribución). */
export function moduleSize(config: RackConfiguration): { size: RackModuleSize; sample: RackStructure } {
  const c = sanitizeConfiguration({ ...config, sections: [], layout: { ...config.layout, rows: 1, backToBack: false, warehouseLength: 0, warehouseWidth: 0 } })
  const sample = calculateRackStructure({ ...c, positions: 1 })
  // las medidas de cada módulo del proyecto (A, B, C…): cada rack usa las del suyo
  const list = moduleList(config)
  const types = list.length > 1 || config.moduleTypes?.length ? Object.fromEntries(list.map((m) => {
    // cada módulo con su pallet: cuántos entran y de qué medida (para dibujarlos en el plano)
    const of = (cc: RackConfiguration, s: RackStructure) => ({ width: cc.width, depth: cc.depth, ...(cc.triple ? { mid: middleAt(cc) / cc.depth } : {}), ...laneOf(s), upright: s.upright.faceWidth, backToBackGap: backToBackGapOf(s.accessories), name: m.name, pallets: cc.loadKind === 'manual' ? 0 : s.palletsAcross, palletFront: s.pallet.front, palletDeep: s.pallet.deep, slats: slatsOf(s) })
    if (m.id === activeModuleId(config)) return [m.id, of(c, sample)]
    const mc = sanitizeConfiguration({ ...configFor(config, m.id), sections: [], layout: c.layout })
    return [m.id, of(mc, calculateRackStructure({ ...mc, positions: 1 }))]
  })) : undefined
  return { sample, size: { width: c.width, depth: c.depth, ...(c.triple ? { mid: middleAt(c) / c.depth } : {}), ...laneOf(sample), upright: sample.upright.faceWidth, backToBackGap: backToBackGapOf(sample.accessories),
    uprightWidths: Object.fromEntries(profilesOf(c).uprights.map((u) => [u.id, u.faceWidth])),
    ...(types ? { types, defaultType: defaultModuleId(config) } : {}),
    pallets: c.loadKind === 'manual' ? 0 : sample.palletsAcross, palletFront: sample.pallet.front, palletDeep: sample.pallet.deep, slats: slatsOf(sample) } }
}

/** Lo que hace falta de un penetrable o de una estantería para ubicarlos y dibujarlos en el plano. */
const laneOf = (s: RackStructure) => (s.shelving ? { aisle: shelfAisle(s.shelving) } : s.driveIn ? { lane: { deep: s.driveIn.deep, through: s.driveIn.through, porticos: s.driveIn.porticos } } : {})

/** Las tablillas del piso de arriba de un módulo (lo que se ve en el plano, mirando de arriba). */
const slatsOf = (s: RackStructure) => topSlats(s.accessories, s.modules[0]?.levels.filter((l) => l.hasBeam).length ?? 0)

/**
 * Los tramos del rack: uno solo si todos sus módulos son iguales; si algún módulo tiene sus propias
 * vigas (largo, perfil o alturas), un tramo por cada grupo de módulos seguidos iguales.
 */
function rackSections(p: RackPlacement, c: RackConfiguration, all: RackConfiguration): RackSection[] {
  const base: RackSection = { modules: p.modules, width: c.width, height: c.height, levels: c.levels }
  const mods = p.mods ? Object.entries(p.mods).filter(([k]) => Number(k) < p.modules) : []
  if (!mods.length) return [base]
  const out: RackSection[] = []
  let lastKey = ''
  // el módulo del proyecto de la fila, y los otros con los que están armados algunos de sus módulos
  const rowType = p.type && all.moduleTypes?.some((t) => t.id === p.type) ? p.type : defaultModuleId(all)
  const typed = new Map<string, { c: RackConfiguration; spec: RackSection['spec'] }>()
  const typeOf = (id: string | undefined) => {
    if (!id || id === rowType || !all.moduleTypes?.some((t) => t.id === id)) return null
    let t = typed.get(id)
    if (!t) { const tc = sanitizeConfiguration({ ...configFor(all, id), sections: [], layout: c.layout }); t = { c: tc, spec: specOf(tc) }; typed.set(id, t) }
    return t
  }
  for (let m = 0; m < p.modules; m++) {
    const o = p.mods?.[m]
    const t = typeOf(o?.type), b = t?.c ?? c
    // este módulo puede tener menos vigas (las que se borraron) y el piso libre (un paso)
    const floor = b.floorStorage && !o?.noFloor
    const beams = o?.beamElevations?.length ?? (b.floorStorage ? b.levels - 1 : b.levels)
    const sec: RackSection = {
      modules: 1, width: o?.width ?? b.width, height: t ? p.height ?? b.height : c.height, levels: beams + (floor ? 1 : 0),
      ...(o?.beamElevations ? { beamElevations: o.beamElevations } : {}),
      ...(o?.beamId ? { beamId: o.beamId } : {}),
      ...(o?.noFloor ? { floorStorage: false } : t ? { floorStorage: b.floorStorage } : {}),
    }
    const key = JSON.stringify({ ...sec, modules: 0, t: t ? o!.type : '' })
    // (lo del módulo va aparte de la clave: es el mismo objeto para todos los de ese módulo)
    if (t) { sec.spec = t.spec; sec.kind = o!.type }
    if (key === lastKey) out[out.length - 1].modules++
    else { out.push(sec); lastKey = key }
  }
  return out
}

/** Estructura de un rack ubicado: una fila, o un par espalda con espalda, de `modules` módulos. */
export function placementStructure(all: RackConfiguration, p: RackPlacement): RackStructure {
  // las medidas del módulo con el que está armado (A, B, C…)
  const config = configFor(all, p.type)
  // un rack puede tener su propia altura y cantidad de niveles
  const c = sanitizeConfiguration({
    ...config, height: p.height ?? config.height, levels: p.levels ?? config.levels,
    // piezas propias: largo de viga, fondo del pórtico, altura de cada viga y perfiles
    // (con pórtico triple, la columna del medio queda en la misma proporción)
    width: p.beamLength ?? config.width, ...withDepth(config, p.frameDepth ?? config.depth),
    beamElevations: p.beamElevations ?? config.beamElevations,
    uprightId: p.uprightId ?? config.uprightId, beamId: p.beamId ?? config.beamId,
    // un rack con su propia viga la usa en todos los niveles
    levelBeamIds: p.beamId ? undefined : config.levelBeamIds,
  })
  return calculateRackStructure({
    ...c,
    sections: rackSections(p, c, all),
    frameHeights: p.frameHeights,
    frameParts: p.frameParts,
    layout: { ...c.layout, rows: p.pair ? 2 : 1, backToBack: p.pair, warehouseLength: 0, warehouseWidth: 0 },
  })
}

/**
 * Los racks iguales (mismos módulos, simple o doble) comparten la estructura: así, al mover un
 * rack no se recalculan ni se vuelven a dibujar los demás.
 */
const structures = new WeakMap<RackConfiguration, Map<string, RackStructure>>()
export function cachedStructure(config: RackConfiguration, p: RackPlacement): RackStructure {
  let byKey = structures.get(config)
  if (!byKey) { byKey = new Map(); structures.set(config, byKey) }
  const key = `${p.type ?? ''}|${p.modules}|${p.pair}|${p.levels ?? ''}|${p.height ?? ''}|${p.beamLength ?? ''}|${p.frameDepth ?? ''}|${p.beamElevations?.join(',') ?? ''}|${p.uprightId ?? ''}|${p.beamId ?? ''}|${p.mods ? JSON.stringify(p.mods) : ''}|${p.frameHeights ? JSON.stringify(p.frameHeights) : ''}|${p.frameParts ? JSON.stringify(p.frameParts) : ''}`
  let s = byKey.get(key)
  if (!s) { s = placementStructure(config, p); byKey.set(key, s) }
  return s
}

/**
 * Suma las listas de materiales de varios racks (misma pieza = mismo código). El código ya lleva la
 * medida que hace distinta a la pieza (alto de columna, fondo de la rienda, largo de la viga), así que
 * los racks de distintas medidas quedan en líneas aparte. Si la misma pieza viene con detalles
 * distintos (una columna de 6 m que en un rack va en pórticos de 1,1 m de fondo y en otro de 0,9 m),
 * queda lo que tienen en común, y no el detalle del primero como si valiera para todas.
 */
export function mergeMaterials(lists: MaterialLine[][]): MaterialLine[] {
  const by = new Map<string, MaterialLine>()
  for (const l of lists.flat()) {
    const prev = by.get(l.code)
    if (!prev) { by.set(l.code, { ...l }); continue }
    prev.qty += l.qty
    if (prev.detail !== l.detail) {
      const detail = commonDetail(prev.detail, l.detail)
      if (detail) prev.detail = detail
      else delete prev.detail
    }
  }
  // las piezas de la misma familia juntas (todas las columnas, después todas las riendas…), aunque
  // la medida de un rack haya aparecido después de otras piezas
  const family = (code: string) => code.replace(/-\d.*$/, '')
  const order = new Map<string, number>()
  for (const code of by.keys()) if (!order.has(family(code))) order.set(family(code), order.size)
  return [...by.values()].sort((a, b) => order.get(family(a.code))! - order.get(family(b.code))!)
}

/** Lo que dos detalles tienen en común, por tramos separados con " · " (desde el principio). */
function commonDetail(a?: string, b?: string): string | undefined {
  if (!a || !b) return undefined
  const x = a.split(' · '), y = b.split(' · ')
  const same: string[] = []
  for (let i = 0; i < Math.min(x.length, y.length) && x[i] === y[i]; i++) same.push(x[i])
  return same.length ? same.join(' · ') : undefined
}

function sumCounts(list: ComponentCounts[], zero: ComponentCounts): ComponentCounts {
  const out = Object.fromEntries(Object.keys(zero).map((k) => [k, 0])) as unknown as ComponentCounts
  for (const c of list) for (const k of Object.keys(out) as (keyof ComponentCounts)[]) out[k] += c[k]
  return out
}

export function buildDepot(plan: Plan, config: RackConfiguration, options: LayoutOptions): Depot {
  const { size, sample } = moduleSize(config)
  const layout = plan.racks ? manualLayout(plan.racks, size) : autoLayout(plan, size, options)
  const racks: PlacedRack[] = layout.placements.map((placement) => {
    const structure = cachedStructure(config, placement)
    const wallFrames = wallTieFrames(plan, placement, structure)
    const wallEnds = wallTieEnds(plan, placement, structure)
    const behind = wallFrames.length ? wallBehind(plan, placement, structure) : {}
    const near = Object.fromEntries(wallFrames.filter((f) => behind[f]).map((f) => [f, behind[f]]))
    return { placement, structure, ...(wallFrames.length ? { wallFrames } : {}), ...(wallEnds.length ? { wallEnds } : {}), ...(Object.keys(near).length ? { wallBehind: near } : {}) }
  })
  const positions = racks.reduce((n, r) => n + r.structure.positionsAvailable, 0)
  // los conectores a pared van sólo en los pórticos (y las puntas) que quedan contra una pared del plano, a cada altura elegida;
  // los conectores entre racks, en cada par espalda con espalda. Cada rack puede pedirlos, sacarlos o corregir la cantidad desde la barrita.
  const wallTies = racks.reduce((n, r) => n + wallTieQty(plan, r.placement, r.structure).qty, 0)
  const spacers = racks.reduce((n, r) => n + spacerQty(r.placement, r.structure).qty, 0)
  const braceList = plan.racks ? braceLines(plan, racks, size).map((b) => ({ length: b.length, name: b.brace.name, toWall: b.toWall, toColumn: b.toColumn })) : []
  // la línea del conector a pared sale del rack de muestra, por si ningún módulo lo tiene y algún rack lo pidió
  const wallLine = sample.materials.find((l) => l.code === 'CONEC-PARED') ?? calculateRackStructure({ ...sample.config, accessories: { ...sample.config.accessories, wallTies: true } }).materials.find((l) => l.code === 'CONEC-PARED')
  const materials = mergeMaterials([...racks.map((r) => r.structure.materials), braceMaterials(braceList), wallTies > 0 && wallLine ? [{ ...wallLine, qty: 0 }] : []])
    .map((l) => (l.code === 'CONEC-PARED' ? { ...l, qty: wallTies } : l.code === 'DIST-ESP' ? { ...l, qty: spacers } : l)).filter((l) => l.qty > 0)
  const braces = braceList.map((b) => b.length)
  return {
    layout, racks, sample, positions,
    manual: !!plan.racks,
    issues: rackIssues(plan, layout.placements),
    // cada rack con la carga de su módulo
    capacity: racks.reduce((n, r) => n + r.structure.totalCapacity, 0),
    materials,
    braces,
    counts: { ...sumCounts(racks.map((r) => r.structure.counts), sample.counts), wallTies, spacers },
  }
}

const n = (v: number) => v.toLocaleString('es-AR')

/** Qué productos hay puestos: "rack selectivo", "rack selectivo y penetrable", "rack selectivo y estantería"… */
export function depotProducts(depot: Pick<Depot, 'racks' | 'sample'>): string {
  const list = depot.racks.length ? depot.racks.map((r) => r.structure) : [depot.sample]
  const lane = list.some((s) => s.driveIn), sel = list.some((s) => !s.driveIn && !s.shelving), shelf = list.some((s) => s.shelving)
  const racks = [...(sel ? ['selectivo'] : []), ...(lane ? ['penetrable'] : [])].join(' y ')
  return [...(racks ? [`rack ${racks}`] : []), ...(shelf ? ['estantería'] : [])].join(' y ')
}

/** Cuánto entra: posiciones de pallet, estantes de estantería, o las dos cosas. */
export function placeCounts(racks: Pick<PlacedRack, 'structure'>[]): { pallets: number; shelves: number } {
  let pallets = 0, shelves = 0
  for (const r of racks) if (r.structure.shelving) shelves += r.structure.positionsAvailable; else pallets += r.structure.positionsAvailable
  return { pallets, shelves }
}
/** Lo mismo en renglones («Posiciones de pallet», «Estantes»), sólo con lo que hay. */
export function placeRows(racks: Pick<PlacedRack, 'structure'>[], pallets = 'Posiciones de pallet'): [string, number][] {
  const c = placeCounts(racks)
  return [...(c.pallets || !c.shelves ? [[pallets, c.pallets] as [string, number]] : []), ...(c.shelves ? [['Estantes', c.shelves] as [string, number]] : [])]
}
/** «Filas de rack», «Filas de estanterías» o, con de todo, «Filas». */
export function rowsTitle(racks: Pick<PlacedRack, 'structure'>[]): string {
  const shelf = racks.filter((r) => r.structure.shelving).length
  return !shelf ? 'Filas de rack' : shelf === racks.length ? 'Filas de estanterías' : 'Filas'
}
function depotPlaces(depot: Pick<Depot, 'racks'>): string {
  const { pallets, shelves } = placeCounts(depot.racks)
  return [...(pallets || !shelves ? [`${n(pallets)} posiciones de pallet`] : []), ...(shelves ? [`${n(shelves)} estantes de estantería`] : [])].join(' · ')
}

/** Texto del depósito completo para el pedido de presupuesto. */
export function depotSummaryText(plan: Plan, depot: Depot, options: LayoutOptions): string {
  const s = depot.sample
  const c = s.config
  return [
    'DEPÓSITO',
    `Superficie: ${n(Math.round(planArea(plan.outline)))} m² · ${n(plan.columns.length)} columnas · altura de paredes ${metros(plan.wallHeight)}`,
    '',
    'DISTRIBUCIÓN',
    `${n(depot.layout.rows)} filas de ${depotProducts(depot)}${options.backToBack ? ' (dobles espalda con espalda)' : ''} · ${n(depot.layout.modules)} módulos (${n(Math.min(depot.layout.rows, depot.layout.modules))} iniciales + ${n(Math.max(0, depot.layout.modules - depot.layout.rows))} adicionales)`,
    depot.manual ? 'Racks ubicados a mano sobre el plano' : `Pasillos de ${metros(options.aisle)} · filas ${options.orientation === 'x' ? 'a lo largo' : 'a lo ancho'} del depósito`,
    ...(Object.keys(depot.issues).length ? [`ATENCIÓN: ${n(Object.keys(depot.issues).length)} racks con interferencias (se pisan, chocan con columnas o quedan fuera)`] : []),
    `${depotPlaces(depot)} · capacidad estimada ${n(depot.capacity)} kg`,
    '',
    s.shelving ? 'ESTANTERÍA' : 'RACK',
    `${s.shelving ? 'Frente' : 'Largo de viga'} ${metros(c.width)} · profundidad ${metros(c.depth)} · altura ${metros(c.height)} · ${n(c.levels)} ${s.shelving ? 'estantes' : 'niveles'}`,
    `${c.loadKind === 'manual' ? `Carga manual · ${n(c.palletWeight)} kg por estante` : `Pallet ${s.pallet.name} · ${n(c.palletWeight)} kg`} · ${s.upright.name} · ${s.beam.name}`,
    '',
    'LISTA DE MATERIALES (todo el depósito)',
    ...depot.materials.map((l) => `${n(l.qty)} × ${l.name}${l.detail ? ` (${l.detail})` : ''}`),
  ].join('\n')
}
