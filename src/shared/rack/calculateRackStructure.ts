/**
 * MOTOR DE CONFIGURACIÓN
 *
 * calculateRackStructure(configuración) → estructura completa (tramos, pórticos, módulos,
 * niveles, vigas, posiciones, pallets, accesorios, lista de materiales y advertencias).
 * El modelo 3D, el resumen y el presupuesto se construyen SOLO a partir de este resultado.
 *
 * Una fila se arma tramo por tramo: cada tramo tiene su altura, largo de viga y niveles.
 * Los módulos vecinos comparten el pórtico del medio, que toma la altura mayor.
 */
import { loadAt, manualAt, palletKg, palletOff, palletsAt, shapeOf, stackOf, shelfArea } from './load'
import { DECK_KINDS, levelBackMesh, levelDecking, levelPieces, levelSupportCount, levelSupports, MAX_SLATS, MAX_SUPPORTS, meshByLevel, sanitizeLevels } from './levelAccessories'
import { buildMaterials } from './bom'
import { braceLayout, braceNodeHeights, bracingFromNodes } from './bracingPlan'
import { backOf, crossSpans, pickShelf, sanitizeShelving, shelfLevels, SHELF_POST, SHELVING, sheetsFor, shelvingAccessories, shelvingWarnings, sideOf } from './shelving'
import { DRIVE_IN, betweenRails, driveInDepth, driveInPallet, driveInPorticos, frameShare, sanitizeDriveIn } from './driveIn'
import { baysOf, columnsPerLine, depthLimits, loadCenters, loadsDeep, outerShare, sanitizeTriple, stubsOf } from './triple'
import {
  BEAM_PROFILES, DEFAULT_ACCESSORIES, DESIGN_RULES, VISUAL, OFFICIAL_REFERENCE, PAINT_COLORS, PALLET_TYPES, UPRIGHT_PROFILES,
} from './technicalSpecs'
import { beamCapacityForSpan, defaultRules, type StructuralRules } from './rules'
import { backToBackGapOf, sanitizeConnectors, wallTieSpec } from './connectors'
import { profilesOf, sanitizeProfiles } from './profiles'
import { metros } from '../units'
import type {
  AccessoryConfig, BeamLayout, BeamProfile, FrameLayout, LevelLayout, ModuleLayout, PaintColor, PalletType, PositionSlot,
  RackConfiguration, RackSection, RackStructure, RackWarning, RowLayout, UprightProfile, ClawKind,
} from './types'
import { CLAW_KINDS, clawDouble, clawTope, sanitizeLoadCard } from './types'

export interface Catalog {
  pallets: PalletType[]
  uprights: UprightProfile[]
  beams: BeamProfile[]
}

export const defaultCatalog: Catalog = {
  pallets: PALLET_TYPES,
  uprights: UPRIGHT_PROFILES,
  beams: BEAM_PROFILES,
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const snap = (v: number, step: number) => Math.round(v / step) * step
const fmt = (n: number) => n.toLocaleString('es-AR')
const num = (v: unknown) => (typeof v === 'number' ? v : Number(v))
const range = (v: unknown, r: { min: number; max: number }, fallback = r.min) => clamp(Math.round(num(v)) || fallback, r.min, r.max)

const paint = <T extends string>(v: unknown, fallback: T): PaintColor | T =>
  (PAINT_COLORS.some((c) => c.id === v) ? (v as PaintColor) : typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? (v.toLowerCase() as PaintColor) : fallback)

/** Lo propio de cada pallet, revisado: sólo pesos válidos y comentarios cortos. */
function sanitizePalletLoads(v: unknown): RackConfiguration['palletLoads'] {
  if (!v || typeof v !== 'object') return undefined
  const out: NonNullable<RackConfiguration['palletLoads']> = {}
  for (const [k, raw] of Object.entries(v as Record<string, { kg?: unknown; note?: unknown; off?: unknown; card?: unknown }>).slice(0, 200)) {
    if (!/^-?\d+:\d+$/.test(k) || !raw || typeof raw !== 'object') continue
    const kg = Number.isFinite(raw.kg) && (raw.kg as number) > 0 ? Math.min(DESIGN_RULES.limits.palletWeight.max, Math.round(raw.kg as number)) : undefined
    const note = typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, 80) : undefined
    const off = raw.off === true, card = sanitizeLoadCard(raw.card, true)
    if (kg !== undefined || note !== undefined || off || card) out[k] = { ...(kg !== undefined ? { kg } : {}), ...(note !== undefined ? { note } : {}), ...(off ? { off } : {}), ...(card ? { card } : {}) }
  }
  return Object.keys(out).length ? out : undefined
}

/** Cuántos conectores a pared lleva cada columna (una altura o varias). */
const wallTieCount = (acc: AccessoryConfig, frames: { columns: [number, number] | number[] }[]) =>
  Math.max(1, wallTieSpec(acc, frames.length ? Math.max(...frames.map((f) => f.columns[1])) : 0).heights.length)

function sanitizeAccessories(a: Partial<AccessoryConfig> | undefined): AccessoryConfig {
  const x = { ...DEFAULT_ACCESSORIES, ...(a && typeof a === 'object' ? a : {}) }
  return {
    protectors: ['none', 'ends', 'all'].includes(x.protectors) ? x.protectors : DEFAULT_ACCESSORIES.protectors,
    guardrails: !!x.guardrails,
    topTies: !!x.topTies,
    ...(x.wallTies ? { wallTies: true } : {}),
    ...(sanitizeConnectors(x.connectors) ? { connectors: sanitizeConnectors(x.connectors) } : {}),
    crossBracing: !!x.crossBracing,
    capacitySigns: !!x.capacitySigns,
    ...(sanitizeLoadCard(x.loadCard) ? { loadCard: sanitizeLoadCard(x.loadCard) } : {}),
    decking: DECK_KINDS.includes(x.decking) ? x.decking : 'none',
    palletSupports: !!x.palletSupports,
    protectorType: ['angulo', 'u', 'poste', 'bajo'].includes(x.protectorType) ? x.protectorType : DEFAULT_ACCESSORIES.protectorType,
    guardrailType: ['baranda', 'arco'].includes(x.guardrailType) ? x.guardrailType : DEFAULT_ACCESSORIES.guardrailType,
    backMesh: !!x.backMesh,
    ...(Number.isFinite(x.meshCell) && x.meshCell !== 50 ? { meshCell: Math.max(20, Math.min(200, Math.round(x.meshCell as number))) } : {}),
    levels: sanitizeLevels(x.levels),
    ...(Number.isFinite(x.deckSlats) && (x.deckSlats as number) >= 1 ? { deckSlats: Math.min(MAX_SLATS, Math.round(x.deckSlats as number)) } : {}),
    ...(x.slatAngle ? { slatAngle: true } : {}),
    ...(x.slatWidth === 150 ? { slatWidth: 150 as const } : {}),
    ...(Number.isFinite(x.supportCount) && (x.supportCount as number) >= 1 ? { supportCount: Math.min(MAX_SUPPORTS, Math.round(x.supportCount as number)) } : {}),
    rowSigns: !!x.rowSigns,
    floorGuide: !!x.floorGuide,
    beamColor: paint(x.beamColor, DEFAULT_ACCESSORIES.beamColor),
    uprightColor: x.uprightColor === 'galvanizado' ? 'galvanizado' : paint(x.uprightColor, 'galvanizado' as never),
    protectorColor: paint(x.protectorColor, DEFAULT_ACCESSORIES.protectorColor),
  }
}

/** Lleva cualquier entrada a valores válidos (el usuario puede tipear cualquier cosa). */
export function sanitizeConfiguration(c: RackConfiguration): RackConfiguration {
  const L = DESIGN_RULES.limits
  // estantería de carga manual: sin pallets en el piso y un "lugar" por estante (el piso lo propone el panel al
  // elegir carga manual, pero se puede sacar: «sin» en accesorios vale también ahí)
  // penetrable: siempre con pallets, y sin lo que es sólo del selectivo
  // estantería: siempre de carga manual y sin nada de los racks
  const shelving = sanitizeShelving(c.shelving)
  if (shelving) c = { ...c, driveIn: undefined, triple: undefined, loadKind: 'manual', beamId: 'auto', uprightId: 'auto', levelBeamIds: undefined, levelClaws: undefined, frameHeights: undefined, frameParts: undefined, frameDefault: undefined }
  const widthRange = shelving ? SHELVING.width : L.width, heightRange = shelving ? SHELVING.height : L.height
  const driveIn = sanitizeDriveIn(c.driveIn)
  if (driveIn) c = { ...c, loadKind: undefined, triple: undefined, levelBeamIds: undefined, levelClaws: undefined, palletsPerModule: 'auto', levelLoads: c.levelLoads?.map((l) => (l?.mode === 'manual' ? null : l)) }
  const manual = c.loadKind === 'manual'
  if (manual) c = { ...c, floorStorage: false, palletsPerModule: 1 }
  const minLevels = c.floorStorage ? 2 : 1
  const levelRange = { min: Math.max(minLevels, L.levels.min), max: L.levels.max }
  // (hasta un tramo por módulo: así cada módulo de un rack del plano puede tener sus piezas)
  // piezas de fábrica + las creadas por el usuario
  const customProfiles = sanitizeProfiles(c.customProfiles)
  const all = profilesOf({ customProfiles })
  const sections: RackSection[] = (Array.isArray(c.sections) ? c.sections : []).slice(0, L.sectionModules.max).map((s) => ({
    modules: range(s?.modules, L.sectionModules, 1),
    width: range(s?.width, widthRange),
    height: range(s?.height, heightRange),
    // un tramo puede no usar el piso (paso para el autoelevador): ahí alcanza con un nivel
    levels: range(s?.levels, typeof s?.floorStorage === 'boolean' && !s.floorStorage ? { min: 1, max: L.levels.max } : levelRange, minLevels),
    ...(typeof s?.floorStorage === 'boolean' ? { floorStorage: s.floorStorage } : {}),
    ...(Array.isArray(s?.beamElevations) ? { beamElevations: s.beamElevations } : {}),
    ...(!shelving && s?.beamId && all.beams.some((b) => b.id === s.beamId) ? { beamId: s.beamId } : {}),
    ...(s?.spec && typeof s.spec === 'object' ? { spec: s.spec, ...(typeof s.kind === 'string' ? { kind: s.kind } : {}) } : {}),
  }))
  const cp = c.customPallet
  // perfil de cada plano de vigas: sólo perfiles que existen (el resto, como el módulo)
  const levelBeamIds = Array.isArray(c.levelBeamIds) && c.levelBeamIds.some((id) => typeof id === 'string' && all.beams.some((b) => b.id === id))
    ? c.levelBeamIds.slice(0, L.levels.max).map((id) => (typeof id === 'string' && all.beams.some((b) => b.id === id) ? id : null))
    : undefined
  const depth = range(c.depth, shelving ? SHELVING.depth : depthLimits(c.triple))
  const out: RackConfiguration = {
    ...c,
    width: range(c.width, widthRange),
    depth,
    // (en el medio no va una viga Z: su ala para arriba cortaría el piso, que pasa de punta a punta)
    triple: sanitizeTriple(c.triple, depth, (id) => all.beams.some((b) => b.id === id && b.kind !== 'zeta')),
    height: range(c.height, heightRange),
    levels: range(c.levels, levelRange, minLevels),
    positions: range(c.positions, L.positions, 1),
    palletWeight: clamp(Math.round(num(c.palletWeight)) || 0, L.palletWeight.min, L.palletWeight.max),
    palletsPerModule: c.palletsPerModule === 'auto' ? 'auto' : range(c.palletsPerModule, { min: 1, max: 4 }),
    // carga por pallet de cada plano de vigas (null = la de siempre)
    levelWeights: Array.isArray(c.levelWeights) && c.levelWeights.some((w) => Number.isFinite(w) && (w as number) > 0)
      ? c.levelWeights.slice(0, L.levels.max).map((w) => (Number.isFinite(w) && (w as number) > 0 ? clamp(Math.round(w as number), L.palletWeight.min, L.palletWeight.max) : null))
      : undefined,
    levelBeamIds,
    // garra de cada plano de vigas: sólo vale "tope" (el resto, normal)
    levelClaws: Array.isArray(c.levelClaws) && c.levelClaws.some((x) => x && x !== 'normal' && CLAW_KINDS.includes(x)) ? c.levelClaws.slice(0, L.levels.max).map((x) => (x && x !== 'normal' && CLAW_KINDS.includes(x) ? x : null)) : undefined,
    // cuánto aguanta cada viga puesto a mano: sólo vigas que existen, dentro de lo razonable
    beamLoads: c.beamLoads && typeof c.beamLoads === 'object' && Object.keys(c.beamLoads).some((id) => all.beams.some((b) => b.id === id))
      ? Object.fromEntries(Object.entries(c.beamLoads).filter(([id, v]) => all.beams.some((b) => b.id === id) && Number.isFinite(v) && v > 0).map(([id, v]) => [id, Math.round(Math.min(Math.max(v, 100), 50_000))]))
      : undefined,
    layout: {
      ...c.layout,
      rows: range(c.layout?.rows, L.rows, 1),
      aisleWidth: range(c.layout?.aisleWidth, L.aisleWidth),
      backToBack: !!c.layout?.backToBack,
      warehouseLength: Math.max(0, Math.round(num(c.layout?.warehouseLength)) || 0),
      warehouseWidth: Math.max(0, Math.round(num(c.layout?.warehouseWidth)) || 0),
    },
    sections,
    customPallet: {
      front: range(cp?.front, L.palletFront, 1000),
      deep: range(cp?.deep, L.palletDeep, 1200),
      height: range(cp?.height, L.palletHeight, 144),
    },
    uprightId: all.uprights.some((u) => u.id === c.uprightId) ? c.uprightId : 'auto',
    beamId: all.beams.some((b) => b.id === c.beamId) ? c.beamId : 'auto',
    ...(customProfiles.uprights.length || customProfiles.beams.length || customProfiles.objects?.length ? { customProfiles } : { customProfiles: undefined }),
    accessories: sanitizeAccessories(c.accessories),
    driveIn,
    shelving,
    loadKind: manual ? 'manual' : undefined,
    // carga propia de algunos niveles: sólo las que traen algo
    levelLoads: !manual && Array.isArray(c.levelLoads) && c.levelLoads.some((l) => l && typeof l === 'object') ? c.levelLoads.slice(0, L.levels.max).map((l) => (l && typeof l === 'object' ? l : null)) : undefined,
    palletLoads: sanitizePalletLoads(c.palletLoads),
  }
  // penetrable: el fondo no se elige, sale de los pallets que van uno detrás del otro
  if (driveIn) out.depth = driveInDepth(resolvePallet(out), driveIn)
  // con tramos, los valores generales describen el rack completo (los usan cotas y resumen)
  if (sections.length) {
    out.width = sections[0].width
    out.height = Math.max(...sections.map((s) => s.height))
    out.levels = Math.max(...sections.map((s) => s.levels))
  }
  return out
}

/** El pallet configurado: uno del catálogo o el pallet a medida. */
export function resolvePallet(config: RackConfiguration, catalog: Catalog = defaultCatalog): PalletType {
  if (config.palletTypeId === 'custom' && config.customPallet) {
    const { front, deep, height } = config.customPallet
    return { id: `custom-${front}x${deep}x${height}`, name: `A medida ${fmt(front)} × ${fmt(deep)}`, front, deep, height }
  }
  return catalog.pallets.find((p) => p.id === config.palletTypeId) ?? catalog.pallets[0]
}

/** Cotas de los niveles: el piso (si se usa) y un plano de vigas por cada nivel restante. */
function computeLevels(
  height: number, storageLevels: number, floorStorage: boolean, pallet: PalletType, beamHeight: number,
  custom?: number[],
  /** Perfil propio de cada plano de vigas (de abajo hacia arriba), si lo tiene. */
  ownBeams?: (BeamProfile | undefined)[],
  /** Garra de cada plano de vigas (de abajo hacia arriba). */
  claws?: (ClawKind | null)[],
  /** Qué planos de vigas son estantes de carga manual (sin pallets). */
  manualAtPlane: (plane: number) => boolean = () => false,
  /** Altura de la mercadería elegida para los pallets de ese plano (-1 = el piso); sin valor, llena el nivel. */
  wantedHeight: (plane: number) => number | undefined = () => undefined,
  /** Alto de la viga del medio (pórtico triple): la luz libre es hasta la más alta de las tres. */
  midHeight = 0,
  /** Penetrable: hasta dónde llega la carga de arriba (la viga superior va por encima de todo). */
  roof?: number,
): { levels: LevelLayout[]; tight: boolean } {
  const bh = (i: number) => Math.max(ownBeams?.[i]?.height ?? beamHeight, midHeight)
  const R = DESIGN_RULES
  const beamLevels = floorStorage ? storageLevels - 1 : storageLevels
  const topBeam = roof ? roof - R.minLoadHeight : height - R.topMargin

  const beamElevations: number[] = []
  if (roof) {
    // todos los niveles van adentro de las columnas: el de arriba también necesita su lugar
    const first = floorStorage ? 0 : R.firstBeamWithoutFloor, pitch = (roof - first) / storageLevels
    for (let i = floorStorage ? 1 : 0; i < storageLevels; i++) beamElevations.push(snap(first + i * pitch, R.holePitch))
  } else if (floorStorage) {
    const pitch = topBeam / beamLevels
    for (let i = 1; i <= beamLevels; i++) beamElevations.push(snap(i * pitch, R.holePitch))
  } else {
    const first = R.firstBeamWithoutFloor
    const pitch = beamLevels > 1 ? (topBeam - first) / (beamLevels - 1) : 0
    for (let i = 0; i < beamLevels; i++) beamElevations.push(snap(first + i * pitch, R.holePitch))
  }

  // alturas de viga elegidas a mano (una por plano de vigas): se acomodan al paso de los agujeros,
  // quedan entre el piso y el tope de la columna y nunca una debajo de la anterior
  if (custom && custom.length === beamLevels) {
    let prev = 0
    for (let i = 0; i < beamLevels; i++) {
      const v = Number(custom[i])
      if (!Number.isFinite(v) || v <= 0) continue
      const minV = prev + bh(i) + R.holePitch
      beamElevations[i] = clamp(snap(v, R.holePitch), Math.max(R.holePitch, minV), topBeam)
      prev = beamElevations[i]
    }
  }

  const supports = floorStorage ? [0, ...beamElevations] : beamElevations
  const levels: LevelLayout[] = supports.map((elevation, index) => {
    const next = supports[index + 1]
    // el plano de vigas de este nivel (0 = el más bajo) y el de arriba, con sus perfiles
    const plane = floorStorage ? index - 1 : index
    const clearHeight = next !== undefined ? next - bh(plane + 1) - elevation : roof ? roof - elevation : Infinity
    const own = elevation > 0 ? ownBeams?.[plane] : undefined
    const claw = elevation > 0 ? claws?.[plane] : null
    const shelf = elevation > 0 && manualAtPlane(plane)
    return { index, elevation, hasBeam: elevation > 0, clearHeight, loadHeight: 0, ...(own ? { beam: own } : {}), ...(claw && claw !== 'normal' ? { claw } : {}), ...(shelf ? { manual: true as const } : {}) }
  })

  let tight = false
  for (const lv of levels) {
    // estante de carga manual: no hay pallet que tenga que entrar; se dibujan bultos bajos
    if (lv.manual) {
      const room = lv.clearHeight - R.minTopClearance
      lv.loadHeight = Number.isFinite(room) ? Math.round(clamp(room * 0.55, 150, 600)) : 0
      continue
    }
    const usable = lv.clearHeight - pallet.height - R.minTopClearance
    // mercadería de una altura elegida: va esa, entre o no. Se marca (y se dibuja en rojo) sólo si llega a
    // tocar la viga de arriba: que le queden menos de los 100 de luz no es un error, es cosa del cliente
    const wanted = wantedHeight(lv.hasBeam ? (floorStorage ? lv.index - 1 : lv.index) : -1)
    if (wanted !== undefined && wanted > 0) {
      lv.loadHeight = Math.round(wanted)
      if (Number.isFinite(lv.clearHeight) && wanted > lv.clearHeight - pallet.height) lv.over = true
      continue
    }
    if (Number.isFinite(usable) && usable < R.minLoadHeight) tight = true
    lv.loadHeight = Number.isFinite(usable) ? clamp(usable, R.minLoadHeight, R.maxLoadHeight) : 0
  }
  if (roof) return { levels, tight }
  // el nivel superior no tiene viga encima: copia la altura de carga del nivel de abajo
  const top = levels[levels.length - 1]
  if (wantedHeight(top.hasBeam ? (floorStorage ? top.index - 1 : top.index) : -1)) return { levels, tight }
  top.loadHeight = top.manual ? 400 : levels.length > 1 && !levels[levels.length - 2].manual ? levels[levels.length - 2].loadHeight : R.maxLoadHeight * 0.8
  return { levels, tight }
}

interface SectionCalc {
  index: number
  sec: RackSection
  /** La configuración y el pallet con los que se calcula el tramo (los de la fila, o los de su módulo). */
  cfg: RackConfiguration
  pallet: PalletType
  own: boolean
  /** Pallets por nivel uno al lado del otro, y cuántas filas hay al fondo (dos con pórtico triple). */
  ppm: number
  deep: number
  levelLoad: number
  /** Lo que de eso le toca al par de vigas de los costados. */
  outerLoad: number
  midBeam?: BeamProfile
  /** Lo que cargan todos los planos de vigas de un módulo juntos (cada uno con su peso). */
  planesTotal: number
  beam: BeamProfile
  beamCapacity: number
  beamOk: boolean
  levels: LevelLayout[]
  beamLevels: number
}

export function calculateRackStructure(
  input: RackConfiguration,
  rules: StructuralRules = defaultRules,
  baseCatalog: Catalog = defaultCatalog,
): RackStructure {
  const config = sanitizeConfiguration(input)
  // el catálogo con el que se calcula: el de fábrica más las piezas propias del usuario
  const catalog: Catalog = config.customProfiles || config.beamLoads ? { ...baseCatalog, ...profilesOf(config, baseCatalog) } : baseCatalog
  const warnings: RackWarning[] = []
  const warn = (w: RackWarning) => { if (!warnings.some((x) => x.code === w.code)) warnings.push(w) }
  const R = DESIGN_RULES
  const { layout } = config
  const driveIn = config.driveIn, shelving = config.shelving
  /** Lo que en un penetrable no va: nada que cruce la calle ni pisos en los niveles. */
  const onlyFor = (a: AccessoryConfig): AccessoryConfig => (shelving ? shelvingAccessories(a) : driveIn ? {
    ...a, decking: 'none', palletSupports: false, backMesh: false, levels: undefined, slatAngle: undefined, deckSlats: undefined, supportCount: undefined,
    guardrails: false, topTies: false, capacitySigns: false, rowSigns: false, crossBracing: a.crossBracing && !driveIn.through,
  } : a)
  const acc = onlyFor(config.accessories as AccessoryConfig)
  const manual = config.loadKind === 'manual'
  // carga manual: no hay pallet; lo que se apoya en cada estante ocupa casi todo el estante
  const palletOf = (cfg: RackConfiguration): PalletType => (cfg.loadKind === 'manual'
    ? { id: 'manual', name: 'Carga manual', ...shelfArea(cfg.depth, cfg.width, cfg.width, !!cfg.shelving), height: 0 }
    : cfg.driveIn ? driveInPallet(resolvePallet(cfg, catalog), cfg.driveIn) : resolvePallet(cfg, catalog))
  const pallet: PalletType = palletOf(config)
  // un tramo armado con otro módulo del proyecto: su configuración (con el fondo y la columna de la fila) y su pallet
  const ownBySpec = new Map<object, { cfg: RackConfiguration; pallet: PalletType }>()
  const ownOf = (sec: RackSection) => {
    if (!sec.spec) return null
    let o = ownBySpec.get(sec.spec)
    if (!o) {
      const cfg = sanitizeConfiguration({ ...config, ...sec.spec, depth: config.depth, triple: config.triple, driveIn: config.driveIn, shelving: config.shelving, sections: [] })
      cfg.accessories = onlyFor(cfg.accessories as AccessoryConfig)
      o = { cfg, pallet: palletOf(cfg) }
      ownBySpec.set(sec.spec, o)
    }
    return o
  }
  const multi = config.sections!.length > 0
  const label = (i: number) => (multi ? `Tramo ${i + 1}: ` : '')

  /* ---- 1. Pallets por módulo según el largo de viga ---- */
  const ppmFor = (width: number, i: number, cfg: RackConfiguration = config, pallet: PalletType = palletOf(cfg)) => {
    if (cfg.loadKind === 'manual') return 1
    if (cfg.driveIn) {
      const side = (width - pallet.front) / 2
      if (side < DRIVE_IN.minSide) warn({ code: `width-${i}`, level: 'validation', message: `${label(i)}la calle de ${metros(width)} es angosta para un pallet de ${metros(pallet.front)} de frente: quedan ${metros(Math.max(0, Math.round(side)))} por lado. Se recomienda ${metros(pallet.front + 2 * DRIVE_IN.side)}.` })
      else if (side > DRIVE_IN.maxSide) warn({ code: `lane-${i}`, level: 'warning', message: `${label(i)}la calle de ${metros(width)} es ancha para un pallet de ${metros(pallet.front)} de frente: las ménsulas quedan muy largas. Se recomienda ${metros(pallet.front + 2 * DRIVE_IN.side)}.` })
      return 1
    }
    const auto = rules.palletsPerModule(width, pallet)
    let ppm = cfg.palletsPerModule === 'auto' ? auto : cfg.palletsPerModule
    if (ppm < 1) {
      ppm = 1
      warn({ code: `width-${i}`, level: 'validation', message: `${label(i)}el largo de viga (${metros(width)}) no alcanza para un pallet ${pallet.name} con sus holguras.` })
    } else if (ppm > auto) {
      warn({ code: `ppm-${i}`, level: 'warning', message: `${label(i)}${ppm} pallets por módulo no entran con la holgura mínima de ${metros(R.minPalletGap)}. Aumentá el largo de viga.` })
    }
    return ppm
  }

  /* ---- 2. Tramos: el rack uniforme es un solo tramo que crece con las posiciones ---- */
  let sections: RackSection[]
  if (multi) {
    sections = config.sections!
  } else {
    const ppm = ppmFor(config.width, 0)
    const modules = rules.modulesForPositions(Math.ceil(config.positions / layout.rows), ppm * loadsDeep(config, pallet), config.levels)
    sections = [{ modules, width: config.width, height: config.height, levels: config.levels }]
  }

  const rowConfig = config, rowPallet = pallet
  /** Altura de la mercadería elegida para los pallets de un plano (-1 = el piso): la del bloque, o la de las cajas apiladas. */
  const wantedOf = (cfg: RackConfiguration, pallet: PalletType, secWidth: number) => (plane: number): number | undefined => {
    const load = loadAt(cfg, plane)
    if (cfg.loadKind === 'manual' || manualAt(cfg, plane)) {
      // estante de carga manual con cajas o rollos: tan alto como lo que se apila
      const shape = shapeOf(load, true)
      if (shape === 'block') return undefined
      const h = stackOf(shelfArea(cfg.depth, pallet.front, cfg.loadKind === 'manual' ? undefined : secWidth, !!cfg.shelving), load, shape)?.height ?? 0
      return h > 0 ? h : undefined
    }
    const shape = shapeOf(load, false)
    if (shape !== 'block') { const h = stackOf(pallet, load, shape)?.height ?? 0; return h > 0 ? h : undefined }
    return load.height && load.height > 0 ? load.height : undefined
  }
  /** Los lugares de un nivel: los que van uno al lado del otro y, con pórtico triple, otra fila igual atrás. */
  const slotsAt = (cfg: RackConfiguration, plane: number, ppm: number, deep: number) => {
    const across = cfg.driveIn ? 1 : palletsAt(cfg, plane, ppm)
    return Array.from({ length: across * deep }, (_, i) => ({ slot: Math.floor(i / across) * ppm + (i % across), col: i % across, line: Math.floor(i / across), across }))
  }
  /** Carga por pallet del plano de vigas k (contando desde abajo). */
  const weightOf = (cfg: RackConfiguration) => (k: number) => cfg.levelWeights?.[k] ?? cfg.palletWeight
  const calcs: SectionCalc[] = sections.map((sec, index) => {
    // el tramo se calcula con lo de la fila o, si está armado con otro módulo, con lo de ese módulo
    const mine = ownOf(sec)
    const config = mine?.cfg ?? rowConfig, pallet = mine?.pallet ?? rowPallet
    const weightAt = weightOf(config), wantedAt = wantedOf(config, pallet, sec.width)
    // cada tramo puede tener su propio perfil de viga y sus alturas de viga
    const forcedBeam = catalog.beams.find((b) => b.id === (sec.beamId ?? config.beamId))
    const ppm = ppmFor(sec.width, index, config, pallet)
    // con pórtico triple van dos cargas al fondo, una por tramo (o una sola, si es larga)
    const deep = loadsDeep(config, pallet), share = outerShare(config, deep)
    const floor = sec.floorStorage ?? config.floorStorage
    const nBeams = floor ? sec.levels - 1 : sec.levels
    // carga de cada plano de vigas (cada nivel puede llevar su peso); las vigas van con el más cargado
    // (un estante de carga manual lleva su carga entera, no por pallet)
    // (cada pallet puede tener su propio peso, y un nivel puede llevar menos pallets: el plano lleva la suma de los suyos)
    const planeLoads = Array.from({ length: Math.max(1, nBeams) }, (_, k) => (manualAt(config, k) ? weightAt(k) : slotsAt(config, k, ppm, deep).map((x) => palletKg(config, k, x.slot)).reduce((a, b) => a + b, 0)))
    const levelLoad = Math.max(...planeLoads)
    const planesTotal = nBeams > 0 ? planeLoads.reduce((a, b) => a + b, 0) : 0
    const outerLoad = Math.round(levelLoad * share)
    const carries = config.triple ? 'a las vigas de los costados les tocan' : 'el nivel lleva'
    let beam: BeamProfile, beamCapacity: number, beamOk: boolean
    if (shelving) {
      // el estante de la tabla que alcanza para el más cargado (todos los del cuerpo, iguales)
      const pick = pickShelf(sec.width, config.depth, levelLoad)
      beam = pick.beam; beamCapacity = pick.capacity; beamOk = pick.ok
    } else if (config.driveIn) {
      // las vigas del penetrable atan las columnas arriba (y atrás): no llevan pallets
      beam = forcedBeam ?? catalog.beams.find((b) => !b.noAuto) ?? catalog.beams[0]
      beamCapacity = beamCapacityForSpan(beam, sec.width)
      beamOk = true
    } else if (forcedBeam) {
      beam = forcedBeam
      beamCapacity = beamCapacityForSpan(forcedBeam, sec.width)
      beamOk = beamCapacity >= outerLoad
    } else {
      // estantería de carga manual: primero la viga Z (la del plano «Vigas zetas», con el ángulo para la tablilla); si no alcanza, las del rack
      const auto = catalog.beams.filter((b) => !b.noAuto)
      const pool = config.loadKind === 'manual' ? [...catalog.beams.filter((b) => b.kind === 'zeta' && !b.shape), ...auto] : auto
      ;({ beam, capacity: beamCapacity, ok: beamOk } = rules.selectBeam(pool, sec.width, outerLoad))
    }
    // la viga del medio de un pórtico triple: lleva la mitad del nivel ella sola, o sea lo mismo que cada viga de
    // un par que cargara el nivel entero (el doble que las de los costados)
    let midBeam: BeamProfile | undefined
    if (config.triple) {
      const forced = catalog.beams.find((b) => b.id === config.triple!.beamId)
      const pick = forced ? { beam: forced, capacity: beamCapacityForSpan(forced, sec.width) } : rules.selectBeam(catalog.beams.filter((b) => !b.noAuto && b.kind !== 'zeta'), sec.width, levelLoad)
      midBeam = pick.beam
      if (pick.capacity < levelLoad) warn({
        code: `beam-mid-${index}`, level: 'validation',
        message: `${label(index)}la viga del medio (${midBeam.name}) lleva la mitad del nivel ella sola: ${fmt(Math.round(levelLoad / 2))} kg, y aguanta ${fmt(Math.round(pick.capacity / 2))} kg con ${metros(sec.width)} de luz. ${forced ? 'Elegí una mayor o dejala en automática.' : 'Ninguna del catálogo alcanza: bajá la carga o acortá la viga.'}`,
      })
    }
    // perfil propio de cada plano de vigas (salvo en un tramo o módulo que tiene su propia viga)
    const ownBeams = !sec.beamId && config.levelBeamIds
      ? config.levelBeamIds.map((id) => (id ? catalog.beams.find((b) => b.id === id) : undefined))
      : undefined
    const { levels, tight } = shelving ? { levels: shelfLevels(sec.height, sec.levels, sec.beamElevations ?? config.beamElevations, wantedAt), tight: false } : computeLevels(sec.height, sec.levels, floor, pallet, config.driveIn ? DRIVE_IN.drop : beam.height, sec.beamElevations ?? config.beamElevations, ownBeams, config.levelClaws, (k) => manualAt(config, k), wantedAt, midBeam?.height, config.driveIn ? sec.height - beam.height - DRIVE_IN.topGap : undefined)
    // cada plano con perfil propio también tiene que aguantar la carga del nivel
    // (se nombran como en la pantalla: Viga 1 es la más baja)
    levels.filter((lv) => lv.hasBeam).forEach((lv, k) => {
      if (!lv.beam) return
      const cap = beamCapacityForSpan(lv.beam, sec.width)
      const mine = Math.round(planeLoads[k] * share)
      if (cap < mine) warn({
        code: `beam-${index}-v${k}`, level: 'validation',
        message: `${label(index)}la viga ${k + 1} (${lv.beam.name}) soporta ${fmt(cap)} kg con ${metros(sec.width)} de luz y ${carries} ${fmt(mine)} kg. Elegí una viga mayor para ese nivel.`,
      })
    })
    // la mercadería que no entra no se saca: se avisa (y en el 3D se ve en rojo, atravesando la viga)
    if (!shelving) levels.filter((lv) => lv.over).forEach((lv) => warn({
      code: `load-over-${index}-${lv.index}`, level: 'warning',
      message: `${label(index)}la mercadería ${lv.hasBeam ? `del nivel ${config.driveIn ? 'del riel' : 'de la viga'} a ${metros(lv.elevation)}` : 'de los pallets del piso'} mide ${metros(lv.loadHeight)} y hay ${metros(Math.max(0, lv.clearHeight - pallet.height))} desde el pallet hasta ${config.driveIn ? 'lo que tiene arriba: lo toca (se ve en rojo). Subí el riel de arriba' : 'la viga de arriba: toca la viga (se ve en rojo). Subí la viga de arriba'} o bajá la mercadería.`,
    }))
    if (tight) warn({ code: 'clearance', level: 'warning', message: `${label(index)}la altura libre entre niveles es insuficiente para el pallet y la carga. Reducí la cantidad de niveles o aumentá la altura.` })
    if (!beamOk && !shelving) {
      warn({
        code: `beam-${index}`, level: 'validation',
        message: forcedBeam
          ? `${label(index)}la ${beam.name} soporta ${fmt(beamCapacity)} kg con ${metros(sec.width)} de luz y ${carries} ${fmt(outerLoad)} kg. Elegí una viga mayor o dejá la selección automática.`
          : `${label(index)}ninguna viga del catálogo cubre ${fmt(outerLoad)} kg en una luz de ${metros(sec.width)}. La configuración ingresada requiere validación técnica.`,
      })
    }
    return { index, sec, cfg: config, pallet, own: !!mine, ppm, deep, levelLoad, outerLoad, midBeam, planesTotal, beam, beamCapacity, beamOk, levels, beamLevels: nBeams }
  })

  /* ---- 3. Columna: uno para todo el rack, según el pórtico más cargado ---- */
  const totalModules = calcs.reduce((n, c) => n + c.sec.modules, 0)
  // cada pórtico carga la suma de los niveles (cada uno con su peso)
  const moduleLoad = Math.max(...calcs.map((c) => c.planesTotal))
  // (en un penetrable, cada línea de columnas son varios pórticos que se reparten la calle)
  const porticos = driveIn ? driveInPorticos(config.depth, driveIn) : []
  const maxFrameLoad = Math.round((totalModules > 1 ? moduleLoad : moduleLoad / 2) * (driveIn ? frameShare(config.depth, porticos) : 1))
  // elegido a mano: el de la fila o, si algún módulo combinado pide otro, el más pesado de todos (el pórtico es compartido)
  const forcedUpright = [config.uprightId, ...calcs.map((c) => c.cfg.uprightId)]
    .map((id) => catalog.uprights.find((u) => u.id === id)).filter((u): u is UprightProfile => !!u)
    .sort((a, b) => b.maxFrameLoad - a.maxFrameLoad)[0]
  let upright: UprightProfile, uprightOk: boolean
  if (shelving) {
    upright = SHELF_POST
    uprightOk = true
  } else if (forcedUpright) {
    upright = forcedUpright
    uprightOk = forcedUpright.maxFrameLoad >= maxFrameLoad
  } else {
    ({ upright, ok: uprightOk } = rules.selectUpright(catalog.uprights, maxFrameLoad))
  }

  /* ---- 4. Módulos en orden a lo largo de la fila ---- */
  const perModule = calcs.flatMap((c) => Array.from({ length: c.sec.modules }, () => c))
  const uw = upright.faceWidth
  const framesPerRow = rules.framesPerRow(totalModules)
  const autoFrameHeight = (i: number) => Math.max(perModule[i - 1]?.sec.height ?? 0, perModule[i]?.sec.height ?? 0)
  /** Lo mínimo que puede medir un pórtico: por encima de la viga más alta de los módulos que sostiene. */
  const minFrameHeight = (i: number) => Math.max(0, ...[perModule[i - 1], perModule[i]].filter(Boolean).map((c) => {
    const top = c!.levels.filter((l) => l.hasBeam).pop()
    return top ? top.elevation + (top.beam ?? c!.beam).height + R.holePitch : 0
  }))
  // las columnas se hacen de alturas cada 75 (ranuras del plano «PATAS»): la que pide el módulo, redondeada para arriba
  const step = (h: number) => shelving ? h : Math.min(R.limits.height.max, Math.ceil(h / R.columnStep) * R.columnStep)
  const frameHeight = (i: number) => {
    const own = config.frameHeights?.[i]
    return step(own ? clamp(Math.round(own), Math.max(minFrameHeight(i), R.limits.height.min), R.limits.height.max) : autoFrameHeight(i))
  }
  const rowLength = perModule.reduce((n, c) => n + c.sec.width, 0) + framesPerRow * uw

  const rows: RowLayout[] = []
  const D = config.depth
  for (let r = 0; r < layout.rows; r++) {
    let zFront: number
    let facing: 1 | -1 = 1
    if (layout.backToBack) {
      const pair = Math.floor(r / 2)
      const gap = backToBackGapOf(acc)
      const z0 = -pair * (2 * D + gap + layout.aisleWidth)
      if (r % 2 === 0) zFront = z0
      else { zFront = z0 - 2 * D - gap; facing = -1 }
    } else {
      zFront = -r * (D + layout.aisleWidth)
    }
    // la cantidad la decide la regla (por defecto módulos + 1, compartidos); si una regla
    // pide más, los pórticos extra se ubican a continuación
    // la fila de atrás de un par está girada: sus módulos van en orden inverso para quedar
    // enfrentados con los de adelante (key = número del módulo / pórtico contado desde adelante)
    const rev = facing === -1
    const order = rev ? [...perModule].reverse() : perModule
    const fx: number[] = [uw / 2]
    order.forEach((c, i) => fx.push(fx[i] + uw + c.sec.width))
    const last = fx.length - 1
    const frames: FrameLayout[] = Array.from({ length: framesPerRow }, (_, i) => {
      const x = i <= last ? fx[i] : fx[last] + (i - last) * uw * 2
      const key = rev ? last - Math.min(i, last) : Math.min(i, last)
      // el pórtico: dos columnas, sus riendas (las de la regla, o las que se le pusieron) y sus bases
      const h = frameHeight(key), own = config.frameDefault || config.frameParts?.[key] ? { ...config.frameDefault, ...config.frameParts?.[key] } : undefined
      const count = (v: number | undefined, auto: number, max: number) => (Number.isFinite(v) ? clamp(Math.round(v as number), 0, max) : auto)
      // cada columna puede tener su alto (por ejemplo, una más alta para un arriostre superior), nunca por debajo de las vigas
      const col = (v: number | undefined) => (Number.isFinite(v) && (v as number) > 0 ? step(clamp(Math.round(v as number), Math.max(minFrameHeight(key), R.limits.height.min), R.limits.height.max)) : h)
      const columns: [number, number] = [col(own?.frontHeight), col(own?.backHeight)]
      const midCol = config.triple ? col(own?.midHeight) : undefined
      const low = Math.min(...columns, midCol ?? Infinity)
      // riendas ubicadas a mano: las cantidades salen de los nudos
      const nodes = Array.isArray(own?.braceNodes) && own!.braceNodes!.filter((v) => Number.isFinite(v)).length >= 2 ? braceNodeHeights(low, 0, own!.braceNodes) : undefined
      const byNodes = nodes ? bracingFromNodes(low, nodes) : undefined
      const diagonals = shelving ? 0 : byNodes ? byNodes.diagonals.length : count(own?.diagonals, rules.diagonalsPerFrame(low), 60)
      const horizontals = shelving ? 0 : byNodes ? byNodes.horizontals.length : count(own?.horizontals, rules.horizontalsPerFrame(low), 20)
      return {
        id: `r${r}-f${i}`, row: r, index: i, key, x, height: low, columns, diagonals, horizontals,
        // pórtico triple: la columna del medio, con sus micro tramos (las riendas son iguales en los dos tramos)
        ...(midCol ? { mid: { height: midCol, base: !own?.noBaseMid, stubs: stubsOf(braceLayout(low, diagonals, horizontals, nodes), config.triple?.middle) } } : {}),
        ...(nodes ? { braceNodes: nodes } : {}),
        bases: [!shelving && !own?.noBaseFront, !shelving && !own?.noBaseBack] as [boolean, boolean],
      }
    })
    const modules: ModuleLayout[] = order.map((c, m) => {
      const xStart = fx[m] + uw / 2
      return {
        id: `r${r}-m${m}`, row: r, index: m, key: rev ? totalModules - 1 - m : m, xStart, xEnd: xStart + c.sec.width, leftFrame: m, rightFrame: m + 1,
        section: c.index, width: c.sec.width, height: c.sec.height, palletsPerModule: c.ppm * c.deep, palletsAcross: c.ppm, levels: c.levels, beam: c.beam,
        ...(c.midBeam ? { midBeam: c.midBeam } : {}),
        ...(c.own ? { own: { config: c.cfg, pallet: c.pallet, accessories: c.cfg.accessories as AccessoryConfig, kind: c.sec.kind } } : {}),
      }
    })
    rows.push({ index: r, zFront, facing, frames, modules })
  }

  /* ---- 5. Vigas ---- */
  const beams: BeamLayout[] = []
  for (const row of rows)
    for (const mod of row.modules)
      for (const lv of mod.levels)
        if (lv.hasBeam && !driveIn && !shelving)
          for (const side of config.triple ? (['front', 'mid', 'back'] as const) : (['front', 'back'] as const))
            beams.push({ id: `${mod.id}-l${lv.index}-${side}`, row: row.index, module: mod.index, level: lv.index, side, length: mod.width, elevation: lv.elevation })

  /* ---- 6. Posiciones (orden de llenado: crece hacia la derecha) ---- */
  const positions: PositionSlot[] = []
  let order = 0
  for (let m = 0; m < totalModules; m++)
    for (const row of rows) {
      const mod = row.modules[m]
      const pallet = mod.own?.pallet ?? rowPallet
      const cfg = mod.own?.config ?? config
      for (const lv of mod.levels) {
        const plane = lv.hasBeam ? mod.levels.slice(0, lv.index).filter((l) => l.hasBeam).length : -1
        // un estante de carga manual es un solo lugar, en el medio del módulo; un nivel puede llevar
        // menos pallets que los demás (quedan repartidos a lo ancho igual)
        const deep = lv.manual ? 1 : loadsDeep(cfg, pallet), centers = loadCenters(cfg, deep, pallet.deep)
        const places = lv.manual ? [{ slot: 0, col: 0, line: 0, across: 1 }] : slotsAt(cfg, plane, mod.palletsAcross, deep)
        // (en un penetrable se llena primero el fondo de la calle)
        if (driveIn) places.reverse()
        for (const { slot: s, col, line, across } of places) {
          const gap = (mod.width - across * pallet.front) / (across + 1)
          positions.push({
            id: `${mod.id}-l${lv.index}-s${s}`, order, row: row.index, module: m, level: lv.index, slot: s,
            x: lv.manual ? mod.xStart + mod.width / 2 : mod.xStart + gap + col * (pallet.front + gap) + pallet.front / 2,
            depthAt: centers[line],
            elevation: lv.elevation,
            // con tramos se dibuja el rack lleno; el uniforme se llena hasta las posiciones pedidas
            // (un pallet que se sacó deja su lugar vacío)
            occupied: (multi || order < config.positions) && !palletOff(cfg, plane, s),
          })
          order++
        }
      }
    }
  const pallets = positions.filter((p) => p.occupied)

  /* ---- 7. Totales ---- */
  const zMin = Math.min(...rows.map((r) => (r.facing === 1 ? r.zFront - D : r.zFront)))
  const zMax = Math.max(...rows.map((r) => (r.facing === 1 ? r.zFront : r.zFront + D)))
  const totalDepth = zMax - zMin
  const totalHeight = Math.max(...calcs.map((c) => {
    const top = c.levels[c.levels.length - 1]
    return Math.max(c.sec.height, top.elevation + c.pallet.height + top.loadHeight)
  }))
  const positionsAvailable = positions.length
  const allFrames = rows.flatMap((r) => r.frames)
  const allModules = rows.flatMap((r) => r.modules)

  /* ---- 8. Piezas y accesorios ---- */
  const pairs = layout.backToBack ? Math.floor(layout.rows / 2) : 0
  const bays = baysOf(config).length
  // penetrable: vigas arriba (una por pórtico y la de la última columna) y, si tiene una sola entrada, atrás en cada nivel de riel
  const topBeams = driveIn ? [...porticos.map((p) => p.at), config.depth] : []
  const railLevels = (mod: ModuleLayout | undefined) => mod?.levels.filter((l) => l.hasBeam) ?? []
  const beamCount = shelving ? 0 : driveIn ? allModules.reduce((n, mod) => n + topBeams.length + (driveIn.through ? 0 : railLevels(mod).length), 0) : allModules.reduce((n, mod) => n + mod.levels.filter((l) => l.hasBeam).length * (rules.beamsPerLevel() + (mod.midBeam ? 1 : 0)), 0)
  // lo de cada nivel de vigas: cuántas posiciones llevan cada piso y travesaños, y cuántas mallas de un nivel
  const byLevel = { wood: 0, mesh: 0, steel: 0, slat150: 0, slat200: 0, ranurada: 0, supports: 0, meshPanels: 0, angles: 0 }
  const rowAcc = acc
  for (const mod of allModules)
    mod.levels.filter((l) => l.hasBeam).forEach((lv, plane) => {
      // cada módulo con sus accesorios (los de la fila, o los de su módulo del proyecto)
      const acc = mod.own?.accessories ?? rowAcc
      const d = levelDecking(acc, plane)
      // el piso va en las piezas que se eligieron para el nivel; si no, las tablillas que entran a lo ancho, o una por pallet
      const n = levelPieces(acc, plane, mod.width, mod.palletsAcross)
      if (d === 'tablilla') byLevel[acc.slatWidth === 150 ? 'slat150' : 'slat200'] += n
      else if (d !== 'none') byLevel[d] += n
      // el ángulo que sujeta la tablilla: en las dos vigas del nivel (la Z no lo lleva: la tablilla va en el escalón)
      if (d !== 'none' && acc.slatAngle && (lv.beam ?? mod.beam).kind !== 'zeta') byLevel.angles += 2
      // travesaños: los que se eligieron para el nivel; si no, dos por pallet
      if (levelSupports(acc, plane)) byLevel.supports += levelSupportCount(acc, plane) || mod.palletsAcross * R.supportsPerPallet
      if (levelBackMesh(acc, plane)) byLevel.meshPanels++
    })
  const rowBlocks = layout.backToBack ? Math.ceil(layout.rows / 2) : layout.rows
  const tiedJoins = layout.backToBack ? pairs : layout.rows - 1
  // la defensa de cabecera reemplaza al protector del pórtico de punta: con defensas, los protectores
  // van solo en los pórticos del medio (en U, en V, poste o bajo: cualquiera chocaría con la defensa)
  const guardedEnds = acc.guardrails ? Math.min(2, framesPerRow) : 0
  const protectorsPerRow = acc.protectors === 'all' ? framesPerRow - guardedEnds : acc.protectors === 'ends' ? Math.min(2, framesPerRow) - guardedEnds : 0
  const porticosPerLine = driveIn ? porticos.length : 1
  const basePlates = porticosPerLine * allFrames.reduce((n, f) => n + (f.bases[0] ? 1 : 0) + (f.bases[1] ? 1 : 0) + (f.mid?.base ? 1 : 0), 0)
  // ménsulas: en cada columna y nivel, una doble si hay calle con riel de los dos lados, o una simple
  let armsDouble = 0, armsSingle = 0
  if (driveIn) for (const row of rows) for (const f of row.frames) {
    const left = new Set(railLevels(row.modules[f.index - 1]).map((l) => l.elevation)), right = new Set(railLevels(row.modules[f.index]).map((l) => l.elevation))
    const both = [...left].filter((e) => right.has(e)).length, cols = porticos.length * 2
    armsDouble += both * cols
    armsSingle += (left.size + right.size - 2 * both) * cols
  }
  // estantería: estantes, cruces y chapas de los costados (por línea de columnas) y del fondo (por cuerpo)
  const shelves = shelving ? allModules.reduce((n, mod) => n + mod.levels.length, 0) : 0
  const closing = { sideCrosses: 0, sideSheets: 0, backCrosses: 0, backSheets: 0 }
  if (shelving) for (const row of rows) {
    for (const f of row.frames) {
      const kind = sideOf(shelving, f.index === 0 || f.index === row.frames.length - 1), mod = row.modules[f.index] ?? row.modules[f.index - 1]
      if (kind === 'sheet') closing.sideSheets += sheetsFor(f.height)
      else if (kind === 'cross' && mod) closing.sideCrosses += crossSpans(mod.levels, mod.height).length
    }
    for (const mod of row.modules) {
      const kind = backOf(shelving, mod.key)
      if (kind === 'sheet') closing.backSheets += sheetsFor(mod.height)
      else if (kind === 'cross') closing.backCrosses += crossSpans(mod.levels, mod.height).length
    }
  }
  const counts = {
    frames: allFrames.length * porticosPerLine,
    uprights: allFrames.length * columnsPerLine(config),
    stubs: allFrames.reduce((n, f) => n + (f.mid?.stubs.length ?? 0), 0),
    beams: beamCount,
    connectors: beamCount * 2,
    safetyPins: beamCount * 2,
    diagonals: allFrames.reduce((n, f) => n + f.diagonals * bays, 0),
    horizontals: allFrames.reduce((n, f) => n + f.horizontals * bays, 0),
    basePlates: basePlates,
    anchorBolts: basePlates * R.anchorBoltsPerPlate,
    // (en un penetrable, en la boca de cada calle: de los dos lados si se entra por los dos)
    protectors: layout.rows * protectorsPerRow * (driveIn?.through ? 2 : 1),
    // conectores entre racks: los de cada pórtico del par (a las alturas elegidas, o dos por pórtico)
    spacers: shelving ? 0 : pairs * rules.spacersPerPair(framesPerRow, allFrames.length ? Math.max(...allFrames.map((f) => f.height)) : 0, acc),
    guardrails: acc.guardrails ? rowBlocks * 2 : 0,
    topTies: acc.topTies ? tiedJoins * framesPerRow : 0,
    // la fila que da a la pared: la última (o la que queda sola en un depósito de pares espalda con espalda)
    wallTies: acc.wallTies ? (layout.backToBack ? layout.rows % 2 : 1) * framesPerRow * wallTieCount(acc, allFrames)
      // y en las puntas de la fila que se eligieron: uno por fila en cada punta
      + layout.rows * wallTieSpec(acc, 0).ends.length * wallTieCount(acc, allFrames) : 0,
    crossBraces: acc.crossBracing ? layout.rows * Math.max(1, Math.ceil(totalModules / R.modulesPerCrossBrace)) : 0,
    capacitySigns: acc.capacitySigns ? layout.rows * totalModules : 0,
    // piso y travesaños: nivel por nivel (cada nivel puede tener lo suyo)
    deckPanels: byLevel.wood + byLevel.mesh + byLevel.steel + byLevel.slat150 + byLevel.slat200 + byLevel.ranurada,
    deckWood: byLevel.wood, deckMesh: byLevel.mesh, deckSteel: byLevel.steel, slatAngles: byLevel.angles,
    deckSlat150: byLevel.slat150, deckSlat200: byLevel.slat200, deckSlatRan: byLevel.ranurada,
    palletSupports: byLevel.supports,
    // una malla por módulo y por fila, en la cara de atrás; o, si se eligió nivel por nivel, una por nivel
    backMesh: !meshByLevel(acc) && acc.backMesh ? layout.rows * totalModules : 0,
    backMeshLevels: meshByLevel(acc) ? byLevel.meshPanels : 0,
    // un cartel en cada cabecera y una guía por fila
    rowSigns: acc.rowSigns ? layout.rows * 2 : 0,
    // (en un penetrable, las dos guías de cada calle)
    floorGuides: acc.floorGuide ? (driveIn ? allModules.length * 2 : layout.rows) : 0,
    armsDouble, armsSingle,
    shelves, shelfBolts: shelves * SHELVING.boltsPerShelf, ...closing,
    rails: driveIn ? allModules.reduce((n, mod) => n + railLevels(mod).length * 2, 0) : 0,
  }

  /* ---- 9. Advertencias técnicas ---- */
  const VALIDATION = 'La configuración ingresada requiere validación técnica.'
  const levelLoad = Math.max(...calcs.map((c) => c.levelLoad))
  const heaviest = Math.max(config.palletWeight, ...(config.levelWeights ?? []).map((w) => w ?? 0))
  const maxPallet = driveIn ? DRIVE_IN.maxPalletWeight : OFFICIAL_REFERENCE.maxPalletWeight
  if (!manual && heaviest > maxPallet)
    warn({ code: 'pallet-weight', level: 'validation', message: `Peso por pallet de ${fmt(heaviest)} kg: supera la referencia publicada de ${fmt(maxPallet)} kg. ${VALIDATION}` })
  // (la referencia publicada es de un pórtico simple: con triple, se compara lo que lleva cada tramo)
  const outerLoad = Math.max(...calcs.map((c) => c.outerLoad))
  if (!driveIn && !shelving && outerLoad > OFFICIAL_REFERENCE.maxLevelLoad)
    warn({ code: 'level-load', level: 'validation', message: `Carga por plano${config.triple ? ' en cada tramo' : ''} de ${fmt(outerLoad)} kg: supera la referencia publicada de ${fmt(OFFICIAL_REFERENCE.maxLevelLoad)} kg por plano. ${VALIDATION}` })
  if (config.height > OFFICIAL_REFERENCE.maxHeight)
    warn({ code: 'height', level: 'validation', message: `Altura de ${metros(config.height)}: supera la altura máxima publicada de ${metros(OFFICIAL_REFERENCE.maxHeight)}. ${VALIDATION}` })
  if (!uprightOk)
    warn({
      code: 'upright', level: 'validation',
      message: forcedUpright
        ? `El ${upright.name} soporta ${fmt(upright.maxFrameLoad)} kg por pórtico y el más cargado lleva ${fmt(maxFrameLoad)} kg. Elegí una columna mayor o dejá la selección automática.`
        : `La carga por pórtico (${fmt(maxFrameLoad)} kg) supera los perfiles del catálogo. ${VALIDATION}`,
    })

  const overhang = (pallet.deep - config.depth) / 2
  const beamDepth = Math.max(...calcs.flatMap((c) => [c.beam.depth, ...c.levels.map((l) => l.beam?.depth ?? 0)]))
  if (shelving) shelvingWarnings(config, [...new Set(calcs.flatMap((c) => c.levels.filter((l) => l.over).map((l) => l.index)))], calcs.map((c) => pickShelf(c.sec.width, config.depth, c.levelLoad))).forEach(warn)
  else if (manual) { /* sin pallet no hay voladizo que revisar */ }
  else if (driveIn) {
    const free = Math.min(...allModules.map((mod) => betweenRails(mod.width, mod.own?.pallet.front ?? pallet.front)))
    warn({ code: 'drive-truck', level: 'info', message: `Entre los rieles de cada calle quedan ${metros(free)}: el autoelevador tiene que ser más angosto que eso.` })
    warn({ code: 'drive-check', level: 'info', message: 'Penetrable: la ménsula y el riel los tiene que validar Sistemas de Carga (todavía no está cargada su tabla de resistencia).' })
  }
  else if (config.triple && loadsDeep(config, pallet) === 2) {
    // dos pallets al fondo, uno por tramo: se juntan sobre la viga del medio
    const [near, far] = loadCenters(config, 2, pallet.deep)
    const out = Math.max(pallet.deep / 2 - near, far + pallet.deep / 2 - config.depth)
    if (pallet.deep < Math.max(...baysOf(config)) - 2 * beamDepth)
      warn({ code: 'depth', level: 'validation', message: `El pallet (${metros(pallet.deep)}) no llega a apoyar sobre las dos vigas de su tramo (${baysOf(config).map(metros).join(' + ')} de fondo).` })
    else if (out > R.palletOverhang.max)
      warn({ code: 'overhang', level: 'warning', message: `Dos pallets de ${metros(pallet.deep)} al fondo salen ${metros(Math.round(out))} por lado en un pórtico triple de ${metros(config.depth)}. Se recomienda que cada tramo mida ${metros(pallet.deep)}.` })
    const bare = calcs.some((c) => c.levels.filter((l) => l.hasBeam && !l.manual).some((_, k) => { const a = c.cfg.accessories as AccessoryConfig; return levelDecking(a, k) === 'none' && !levelSupports(a, k) }))
    if (bare) warn({ code: 'triple-deck', level: 'warning', message: 'Con pórtico triple, los dos pallets se juntan arriba de la viga del medio y casi no apoyan en ella: poné piso o travesaños en los niveles (en Accesorios).' })
  }
  else if (pallet.deep < config.depth - 2 * beamDepth)
    warn({ code: 'depth', level: 'validation', message: `El pallet (${metros(pallet.deep)}) no llega a apoyar sobre las dos vigas con una profundidad de ${metros(config.depth)}.` })
  else if (overhang > R.palletOverhang.max)
    warn({ code: 'overhang', level: 'warning', message: `Voladizo del pallet de ${metros(overhang)} por lado. Se recomienda un pórtico más profundo.` })

  // los micro tramos y las garras de la viga del medio van en la misma cara de la columna: si coinciden, chocan
  if (config.triple) {
    const claw = VISUAL.connectorHeight
    const clash = new Map<number, number>()
    for (const row of rows.slice(0, 1)) for (const mod of row.modules) for (const lv of mod.levels) {
      if (!lv.hasBeam || !mod.midBeam) continue
      const top = lv.elevation - mod.midBeam.height / 2 + (claw * (clawDouble(lv.claw) ? 2 : 1)) / 2 + (clawTope(lv.claw) ? 150 : 0), bottom = top - claw * (clawDouble(lv.claw) ? 2 : 1)
      for (const f of [row.frames[mod.leftFrame], row.frames[mod.rightFrame]]) for (const st of f?.mid?.stubs ?? []) if (st.from < top && st.to > bottom) clash.set(lv.elevation, Math.round((st.from + st.to) / 2))
    }
    if (clash.size) warn({
      code: 'triple-claw', level: 'warning',
      message: `Pórtico triple: ${[...clash].map(([beam, at]) => `la garra de la viga del medio a ${metros(beam)} cae sobre el micro tramo de la rienda a ${metros(at)}`).join('; ')}. Corré esa viga o esa rienda para que no se toquen.`,
    })
  }

  if (!multi && positionsAvailable > config.positions)
    warn({ code: 'free-positions', level: 'info', message: `Los módulos se completan enteros: la estructura ofrece ${positionsAvailable} posiciones (${positionsAvailable - config.positions} libres para crecer).` })
  if (acc.topTies && tiedJoins === 0)
    warn({ code: 'top-ties', level: 'info', message: 'Los conectores superiores unen filas entre sí: con una sola fila no se usan.' })

  if (layout.warehouseLength > 0 && rowLength > layout.warehouseLength)
    warn({ code: 'fit-length', level: 'warning', message: `El largo total (${metros(rowLength)}) excede el largo del depósito (${metros(layout.warehouseLength)}).` })
  if (layout.warehouseWidth > 0 && totalDepth > layout.warehouseWidth)
    warn({ code: 'fit-width', level: 'warning', message: `La profundidad total (${metros(totalDepth)}) excede el ancho del depósito (${metros(layout.warehouseWidth)}).` })

  const first = calcs[0]
  const structure: RackStructure = {
    config, pallet, upright, beam: first.beam, sections, accessories: acc,
    ...(driveIn ? { driveIn: { deep: driveIn.deep, through: !!driveIn.through, porticos, topBeams } } : {}),
    ...(shelving ? { shelving } : {}),
    rows, frames: allFrames, modules: allModules, beams, levels: first.levels, positions, pallets,
    modulesPerRow: totalModules,
    palletsPerModule: first.ppm * first.deep, palletsAcross: first.ppm,
    palletsPerLevel: calcs.reduce((n, c) => n + c.ppm * c.deep * c.sec.modules, 0) * layout.rows,
    storageLevels: Math.max(...calcs.map((c) => c.sec.levels)),
    beamLevels: Math.max(...calcs.map((c) => c.beamLevels)),
    positionsAvailable,
    positionsRequested: multi ? positionsAvailable : config.positions,
    totalWidth: rowLength, totalDepth, totalHeight,
    // cada posición con el peso de su nivel (en el piso, el de siempre)
    totalCapacity: positions.reduce((n, p) => {
      // (en la fila de atrás de un par los módulos van al revés: se busca el de esa fila)
      const mod = rows[p.row]?.modules[p.module]
      const lv = mod?.levels, cfg = mod?.own?.config ?? config
      if (!lv?.[p.level]?.hasBeam) return n + palletKg(cfg, -1, p.slot)
      const plane = lv.slice(0, p.level).filter((l) => l.hasBeam).length
      return n + (lv[p.level].manual ? weightOf(cfg)(plane) : palletKg(cfg, plane, p.slot))
    }, 0),
    levelLoad, outerLoad, maxFrameLoad,
    beamCapacity: Math.min(...calcs.map((c) => c.beamCapacity)),
    counts, materials: [], warnings,
  }
  structure.materials = buildMaterials(structure)
  return structure
}
