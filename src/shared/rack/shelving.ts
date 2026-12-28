/**
 * ESTANTERÍA METÁLICA (carga manual, picking). Bandejas de chapa abulonadas a columnas ranuradas livianas:
 * no hay vigas ni pallets. Cada módulo es un cuerpo de estantes; dos cuerpos seguidos comparten la columna.
 *
 * Cómo entra en el motor de siempre: cada estante es un nivel (`levels`), `width` y `depth` son el frente y
 * el fondo del estante y `palletWeight` es la carga por estante.
 *
 * Los estantes son los publicados (sistemasdecargas.com.ar/estanterias, «Tabla de cargas y medidas de las
 * estanterías»). Lo demás (columna, cruces, chapas de cierre) está sacado de las fotos de obra de la misma
 * página: faltan los planos de fábrica, así que la columna no se valida contra una tabla (se avisa).
 */
import { DEFAULT_ACCESSORIES, DEFAULT_CONFIGURATION, DESIGN_RULES } from './technicalSpecs'
import { metros } from '../units'
import type { AccessoryConfig, BeamProfile, LevelLayout, RackConfiguration, RackWarning, Shelving, UprightProfile } from './types'

export interface ShelfModel { code: string; width: number; depth: number; kg: number; line: 'Standard' | 'Pesada' }

const shelf = (code: string, depth: number, kg: number, line: ShelfModel['line']): ShelfModel => ({ code, width: 900, depth, kg, line })
/** La tabla publicada: qué estante hay para cada fondo y cuánto aguanta. */
export const SHELF_TABLE: ShelfModel[] = [
  shelf('E309060', 300, 60, 'Standard'), shelf('E3090100', 300, 100, 'Standard'), shelf('E3090250', 300, 250, 'Pesada'), shelf('E3090500', 300, 500, 'Pesada'),
  shelf('E429080', 420, 80, 'Standard'), shelf('E4290150', 420, 150, 'Standard'), shelf('E4290300', 420, 300, 'Pesada'),
  shelf('E6090150', 600, 150, 'Standard'), shelf('E6090220', 600, 220, 'Pesada'), shelf('E6090300', 600, 300, 'Pesada'),
  shelf('E9090150', 900, 150, 'Standard'), shelf('E9090220', 900, 220, 'Pesada'),
]
export const SHELF_DEPTHS = [...new Set(SHELF_TABLE.map((s) => s.depth))]

export const SHELVING = {
  width: { min: 500, max: 1500, std: 900 },
  depth: { min: 250, max: 1200 },
  height: { min: 900, max: DESIGN_RULES.limits.height.max },
  levels: { min: 2, max: DESIGN_RULES.limits.levels.max },
  /** Alto del doblez del estante (lo que se ve de frente). */
  lip: 35,
  /** Altura del primer estante. */
  first: 100,
  /** Cada cuánto se puede correr un estante (ranuras de la columna). */
  pitch: 25,
  /** Aire mínimo entre un estante y el de arriba. */
  minGap: 75,
  /** Dos filas espalda con espalda van casi pegadas. */
  pairGap: 10,
  boltsPerShelf: 8,
  /** Una cruz de costado cada este alto, y una de fondo cada estos cuerpos. */
  crossEvery: 3000,
  backCrossEvery: 3,
  /** Alto de cada chapa de cierre. */
  sheet: 1000,
  /** Pasillo para una persona con un carrito. */
  aisle: { min: 700, max: 6000, auto: 1000 },
  /** Más alta que esto (veces el fondo), conviene fijarla. */
  slender: 5,
} as const

/** La columna: un perfil ranurado liviano (no es de las del rack, así que no está en el catálogo). */
export const SHELF_POST: UprightProfile = { id: 'EST', name: 'Columna de estantería', faceWidth: 40, depth: 35, thickness: 2, maxFrameLoad: 0 }

/** Lo elegido para la estantería, revisado (sin nada = no es estantería). */
export function sanitizeShelving(v: unknown): Shelving | undefined {
  if (!v || typeof v !== 'object') return undefined
  const s = v as Shelving, A = SHELVING.aisle
  const aisle = Number.isFinite(s.aisle) ? Math.min(A.max, Math.max(A.min, Math.round(s.aisle as number))) : A.auto
  return {
    ...(s.sides === 'open' || s.sides === 'ends' || s.sides === 'all' ? { sides: s.sides } : {}),
    ...(s.back === 'open' || s.back === 'sheet' ? { back: s.back } : {}),
    ...(aisle !== A.auto ? { aisle } : {}),
  }
}

/** El pasillo entre filas de estanterías. */
export const shelfAisle = (s: Shelving): number => s.aisle ?? SHELVING.aisle.auto

/** Los estantes de la tabla para esa medida, del más liviano al más fuerte (ninguno si la medida no es de la tabla). */
export const shelvesFor = (width: number, depth: number): ShelfModel[] => SHELF_TABLE.filter((s) => s.width === width && s.depth === depth).sort((a, b) => a.kg - b.kg)

/** El estante para una carga: el más liviano que alcanza. Fuera de la tabla, uno a medida (sin carga publicada). */
export function pickShelf(width: number, depth: number, kg: number): { model?: ShelfModel; beam: BeamProfile; capacity: number; ok: boolean } {
  const list = shelvesFor(width, depth), model = list.find((s) => s.kg >= kg) ?? list[list.length - 1]
  const base = { height: SHELVING.lip, depth: 20, noAuto: true }
  if (!model) return { beam: { ...base, id: `MED-${depth}x${width}`, name: `Estante a medida de ${depth} × ${width}`, capacityBySpan: [] }, capacity: 0, ok: true }
  return { model, beam: { ...base, id: model.code, name: `Estante ${model.code} (${depth} × ${width}, ${model.kg} kg)`, capacityBySpan: [{ maxSpan: width, capacity: model.kg }] }, capacity: model.kg, ok: model.kg >= kg }
}

const snap = (v: number) => Math.round(v / SHELVING.pitch) * SHELVING.pitch
/** Altura de cada estante: el primero casi al piso, el último arriba de todo y el resto parejos; o las elegidas a mano. */
export function shelfElevations(height: number, count: number, custom?: number[]): number[] {
  const S = SHELVING, step = S.lip + S.minGap
  const even = Array.from({ length: count }, (_, i) => (i === count - 1 ? height : snap(S.first + (i * (height - S.first)) / (count - 1))))
  if (!custom || custom.length !== count) return even
  let prev = -Infinity
  return custom.map((v, i) => {
    // cada uno arriba del anterior y dejando lugar para los que faltan
    const max = height - (count - 1 - i) * step, want = Number.isFinite(v) && v > 0 ? v : even[i]
    prev = Math.max(Math.max(S.lip + S.pitch, prev + step), Math.min(max, want >= height ? height : snap(want)))
    return Math.min(prev, height)
  })
}

/** Los niveles de un cuerpo. `wanted`: el alto de las cajas o rollos elegidos para ese estante, si los hay. */
export function shelfLevels(height: number, count: number, custom?: number[], wanted: (plane: number) => number | undefined = () => undefined): LevelLayout[] {
  const at = shelfElevations(height, count, custom)
  const levels: LevelLayout[] = at.map((elevation, index) => {
    const clearHeight = index + 1 < count ? at[index + 1] - SHELVING.lip - elevation : Infinity
    const own = wanted(index)
    const loadHeight = own ?? (Number.isFinite(clearHeight) ? Math.round(Math.min(600, Math.max(40, clearHeight * 0.7))) : 0)
    return { index, elevation, hasBeam: true, manual: true, clearHeight, loadHeight, ...(own !== undefined && own > clearHeight ? { over: true as const } : {}) }
  })
  // el de arriba no tiene techo: los bultos, como los del estante de abajo
  const top = levels[levels.length - 1]
  if (wanted(top.index) === undefined) top.loadHeight = levels.length > 1 ? levels[levels.length - 2].loadHeight : 300
  return levels
}

/** Entre qué alturas va cada cruz: en los huecos entre estantes, una cada 3 m de alto. */
export function crossSpans(levels: Pick<LevelLayout, 'elevation'>[], height: number): { from: number; to: number }[] {
  const at = levels.map((l) => l.elevation)
  if (at.length < 2) return [{ from: Math.min(150, height / 4), to: height - 50 }]
  const n = Math.max(1, Math.ceil(height / SHELVING.crossEvery)), out: { from: number; to: number }[] = []
  for (let i = 0; i < n; i++) {
    const goal = ((i + 0.4) / n) * height
    let a = 0
    at.forEach((_, k) => { if (k + 1 < at.length && Math.abs((at[k] + at[k + 1]) / 2 - goal) < Math.abs((at[a] + at[a + 1]) / 2 - goal)) a = k })
    // con los estantes muy juntos, la cruz abarca más de un hueco
    let b = a + 1
    while (at[b] - at[a] < 350 && b + 1 < at.length) b++
    while (at[b] - at[a] < 350 && a > 0) a--
    if (!out.some((s) => s.from === at[a])) out.push({ from: at[a], to: at[b] - SHELVING.lip })
  }
  return out
}

/** Qué lleva cada línea de columnas al costado: una cruz, chapa o nada. */
export const sideOf = (s: Shelving, isEnd: boolean): 'cross' | 'sheet' | 'open' =>
  (s.sides === 'open' ? 'open' : s.sides === 'all' || (s.sides === 'ends' && isEnd) ? 'sheet' : 'cross')
/** Qué lleva cada cuerpo en el fondo. */
export const backOf = (s: Shelving, index: number): 'cross' | 'sheet' | 'open' =>
  (s.back === 'open' ? 'open' : s.back === 'sheet' ? 'sheet' : index % SHELVING.backCrossEvery === 0 ? 'cross' : 'open')
/** Cuántas chapas tapan ese alto. */
export const sheetsFor = (height: number): number => Math.max(1, Math.ceil((height - 100) / SHELVING.sheet))

/** Cómo se mueven los niveles al acomodarlos a mano: los estantes van de a poco y mucho más juntos que las vigas. */
export const levelMoves = (shelving: unknown, height: number) => (shelving
  ? { step: SHELVING.pitch, gap: SHELVING.lip + SHELVING.minGap, min: SHELVING.lip + SHELVING.pitch, top: height, room: 2 * (SHELVING.lip + SHELVING.minGap) }
  : { step: DESIGN_RULES.holePitch, gap: 200, min: DESIGN_RULES.holePitch, top: height - DESIGN_RULES.topMargin, room: 500 })

/** Los accesorios que valen en una estantería: los del rack (protectores, vigas, conectores) no van. */
export const shelvingAccessories = (a: AccessoryConfig): AccessoryConfig => ({
  ...a, protectors: 'none', guardrails: false, topTies: false, wallTies: false, crossBracing: false, capacitySigns: false, decking: 'none', palletSupports: false,
  backMesh: false, levels: undefined, slatAngle: undefined, deckSlats: undefined, supportCount: undefined, floorGuide: false, connectors: { spacer: { length: SHELVING.pairGap } },
})

/** Los avisos propios de la estantería. */
export function shelvingWarnings(c: RackConfiguration, over: number[], models: ReturnType<typeof pickShelf>[]): RackWarning[] {
  const out: RackWarning[] = []
  const special = models.find((m) => !m.model), short = models.find((m) => !m.ok)
  if (special) out.push({ code: 'shelf-size', level: 'validation', message: `Los estantes de ${metros(c.depth)} de fondo por ${metros(c.width)} de frente no están en la tabla publicada (900 de frente; 300, 420, 600 o 900 de fondo): van a medida y la carga la tiene que validar Sistemas de Carga.` })
  if (short) out.push({ code: 'shelf-load', level: 'validation', message: `El estante de ${metros(c.depth)} × ${metros(c.width)} aguanta hasta ${short.capacity} kg según la tabla publicada. Bajá la carga o elegí otro fondo.` })
  for (const k of over) out.push({ code: `shelf-over-${k}`, level: 'warning', message: `Lo que va en el estante ${k + 1} es más alto que el hueco: toca el estante de arriba (se ve en rojo). Subí el de arriba o apilá menos.` })
  if (c.height > c.depth * SHELVING.slender) out.push({ code: 'shelf-slender', level: 'info', message: `Mide ${metros(c.height)} de alto y ${metros(c.depth)} de fondo: conviene fijarla a la pared, al piso o a otra estantería.` })
  out.push({ code: 'shelf-check', level: 'info', message: 'Estantería: la carga de cada estante sale de la tabla publicada; la columna la tiene que validar Sistemas de Carga (todavía no está cargada su tabla).' })
  return out
}

/** Pasa un módulo a estantería con las medidas de arranque. Lo que es sólo de los racks deja de usarse. */
export function toShelving(c: RackConfiguration): Partial<RackConfiguration> {
  return {
    ...CLEAN, shelving: {}, driveIn: undefined, loadKind: 'manual', width: SHELVING.width.std, depth: 420, height: 2000, levels: 5, floorStorage: false, palletWeight: 150, load: undefined,
    accessories: { ...DEFAULT_ACCESSORIES, protectors: 'none', beamColor: 'gris', uprightColor: 'galvanizado', rowSigns: !!c.accessories?.rowSigns },
  }
}

/** Lo que hay que deshacer al dejar de ser estantería, antes de pasar a otro producto. */
export function leaveShelving(c: RackConfiguration): RackConfiguration {
  const d = DEFAULT_CONFIGURATION
  return { ...c, ...CLEAN, shelving: undefined, loadKind: undefined, width: d.width, depth: d.depth, height: d.height, levels: d.levels, floorStorage: d.floorStorage, palletWeight: d.palletWeight, load: undefined, accessories: { ...DEFAULT_ACCESSORIES } }
}

const CLEAN = {
  triple: undefined, beamElevations: undefined, levelBeamIds: undefined, levelClaws: undefined, levelLoads: undefined, levelWeights: undefined, levelNotes: undefined, palletLoads: undefined,
  frameDefault: undefined, beamId: 'auto', uprightId: 'auto', palletsPerModule: 'auto',
} as const satisfies Partial<RackConfiguration>
