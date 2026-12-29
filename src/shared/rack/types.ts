/**
 * Modelo de dominio del Rack Selectivo.
 * Todas las medidas en milímetros (mm) y los pesos en kilogramos (kg).
 *
 * Jerarquía: FILA → BASTIDOR | MÓDULO | BASTIDOR … → NIVEL → POSICIÓN → PALLET
 */

import type { ObjectShape } from '../plan/types'
import type { SectionShape } from './section'

/** Un objeto propio del catálogo "Mis piezas" (una caja o un cilindro con nombre), para poner en el depósito. */
export type ObjectType = ObjectShape & { id: string }

/** Lo que el usuario configura. */
export interface RackConfiguration {
  /** Luz libre del módulo = largo de la viga (entre columnas). */
  width: number
  /** Profundidad del bastidor. */
  depth: number
  /** Altura de las columnas. */
  height: number
  /** Niveles de almacenamiento (incluye el piso si floorStorage = true). */
  levels: number
  /** Posiciones de pallet que el cliente necesita. */
  positions: number
  /** Se usa el piso como primer nivel de almacenamiento. */
  floorStorage: boolean
  /** Tipo de pallet (id del catálogo). */
  palletTypeId: string
  /** Peso por pallet. */
  palletWeight: number
  /**
   * Carga por pallet de cada plano de vigas (de abajo hacia arriba; null = palletWeight). Así un nivel
   * puede llevar 500 kg y otro 1000 kg. Los pallets en el piso usan palletWeight.
   */
  levelWeights?: (number | null)[]
  /**
   * Carga propia de los pallets de algunos planos de vigas (de abajo hacia arriba; null = la de todo
   * el módulo): así en un mismo módulo un nivel lleva cajas y otro un bloque, o cajas de otra medida.
   */
  levelLoads?: (Partial<import('./load').LoadSpec> | null)[]
  /**
   * Lo propio de un pallet solo: su peso y su comentario. La clave es "plano:lugar" (plano -1 = el piso;
   * lugar 0 = el primero de izquierda a derecha). Lo que no está es como los demás de su nivel.
   */
  /** El nombre de los pallets de cada plano de vigas (de abajo hacia arriba; null = el de todo el módulo). */
  levelNotes?: (string | null)[]
  palletLoads?: Record<string, { kg?: number; note?: string; /** Ese pallet se sacó: el lugar queda vacío. */ off?: boolean; /** Lo que tiene distinto su cartel (lo demás, como el de todos). */ card?: LoadCardStyle }>
  /**
   * Para qué es el rack. Sin valor: para pallets. 'manual': estantería de carga manual (sin pallets):
   * cada nivel es un estante con piso (de chapa, salvo que se elija otro) y la carga se da por estante.
   */
  loadKind?: 'manual'
  /** 'auto' = el motor decide cuántos pallets entran por módulo. */
  palletsPerModule: number | 'auto'
  /** Distribución en el depósito. */
  layout: WarehouseLayout
  /**
   * Tramos con medidas propias (altura, largo de viga, niveles). Vacío = rack uniforme
   * con las medidas de arriba. Con tramos, width/height/levels reflejan el rack completo.
   */
  sections?: RackSection[]
  /** Medidas del pallet cuando palletTypeId = 'custom'. */
  customPallet?: { front: number; deep: number; height: number }
  /**
   * Altura de cada plano de vigas elegida a mano (mm desde el piso, de abajo hacia arriba). Si no
   * está (o no coincide con la cantidad de planos), las vigas se reparten parejas.
   */
  beamElevations?: number[]
  /**
   * Perfil de viga de cada plano de vigas (de abajo hacia arriba; null = el del módulo). Así la de
   * abajo puede ser más fuerte y la de arriba más liviana.
   */
  levelBeamIds?: (string | null)[]
  /** Garra de cada plano de vigas (de abajo hacia arriba): normal (sin valor), tope, doble (dos garras, una arriba de la otra) o tope doble. */
  levelClaws?: (ClawKind | null)[]
  /**
   * Cuánto aguanta el par de vigas de cada perfil (id → kg), puesto a mano para este módulo: reemplaza
   * la tabla de fábrica (sirve, por ejemplo, para un largo que la tabla no cubre).
   */
  beamLoads?: Record<string, number>
  /** Alto propio de algunos bastidores (índice del bastidor → mm). Nunca más bajo que sus vigas. */
  frameHeights?: Record<number, number>
  /** Piezas propias de algunos pórticos (índice → riendas y bases). Si no, las que salen de la regla. */
  frameParts?: Record<number, FrameParts>
  /** Cómo son TODOS los pórticos mientras no tengan piezas propias (se elige en el módulo inicial). */
  frameDefault?: FrameParts
  /** Pórtico triple: con una tercera columna (ver shared/rack/triple). Sin esto, pórtico simple. `depth` es el fondo total en los dos. */
  triple?: TripleFrame
  /** Rack penetrable (drive-in): cada módulo es una calle (ver shared/rack/driveIn). `depth` sale solo de los pallets que van al fondo. */
  driveIn?: DriveIn
  /** Estantería metálica (ver shared/rack/shelving): cada nivel es un estante de chapa; `loadKind` es siempre 'manual'. */
  shelving?: Shelving
  /**
   * Los módulos del proyecto (A, B, C…): ver shared/rack/modules. Los campos de arriba (width, height,
   * levels…) son los del módulo que se está editando (`moduleId`); los demás esperan acá.
   */
  moduleTypes?: { id: string; name: string; spec: Pick<RackConfiguration, 'width' | 'depth' | 'height' | 'levels' | 'floorStorage' | 'beamElevations' | 'uprightId' | 'beamId' | 'frameDefault' | 'accessories'>
    & Partial<Pick<RackConfiguration, 'levelBeamIds' | 'levelClaws' | 'beamLoads' | 'triple' | 'driveIn' | 'shelving'>>
    // el pallet y la carga de ese módulo (los guardados antes de esto no los traen: usan los del que se edita)
    & Partial<Pick<RackConfiguration, 'palletTypeId' | 'customPallet' | 'palletWeight' | 'palletsPerModule' | 'load' | 'levelWeights' | 'loadKind' | 'levelLoads' | 'palletLoads' | 'levelNotes'>> }[]
  moduleId?: string
  /** Cómo es la carga del pallet: un bloque, o cajas apiladas (ver shared/rack/load.ts). */
  load?: import('./load').LoadSpec
  /** Perfiles elegidos a mano. 'auto' = el motor elige el más liviano que alcanza. */
  uprightId?: string
  beamId?: string
  /** "Mis piezas": tipos de columna y de viga creados por el usuario, además de los de fábrica. */
  customProfiles?: { uprights: UprightProfile[]; beams: BeamProfile[]; objects?: ObjectType[] }
  accessories?: Partial<AccessoryConfig>
}

/** Un tramo: varios módulos iguales dentro de la misma fila. */
export interface RackSection {
  modules: number
  /** Largo de viga (luz libre del módulo). */
  width: number
  /** Altura de las columnas del tramo. */
  height: number
  /** Niveles de almacenamiento del tramo (incluye el piso si floorStorage = true). */
  levels: number
  /** Altura de cada viga del tramo (si no, las del rack). */
  beamElevations?: number[]
  /** Perfil de viga del tramo (si no, el del rack). */
  beamId?: string
  /** Si este tramo usa el piso como primer nivel (si no está, como el rack). false = paso libre abajo. */
  floorStorage?: boolean
  /**
   * Lo propio de este tramo cuando está armado con OTRO módulo del proyecto (B, C…): su pallet, su
   * carga, sus accesorios y sus vigas por nivel. El fondo y la columna son siempre los de la fila,
   * porque comparten los pórticos.
   */
  spec?: Partial<RackConfiguration>
  /** El id de ese módulo del proyecto (B, C…). */
  kind?: string
}

/** Una punta de la fila (mirando desde el pasillo): la cabecera de la izquierda o la de la derecha. */
export type RowEnd = 'left' | 'right'

/** Lo editable de un conector: largo y alto de la chapa (mm) y a qué alturas va (mm desde el piso; sin esto, la del plano). */
export interface ConnectorSpec {
  length?: number
  width?: number
  heights?: number[]
}

export interface ConnectorsConfig {
  /** Conector entre racks (par espalda con espalda): su largo es la separación entre las dos filas. */
  spacer?: ConnectorSpec
  /** Conector regulable a pared: atrás, en la fila que da a la pared, y también en las puntas de la fila que se elijan. */
  wall?: ConnectorSpec & { ends?: RowEnd[] }
}

export interface AccessoryConfig {
  /** Protectores de columna del lado del pasillo. */
  protectors: 'none' | 'ends' | 'all'
  /** Guardarraíles en las cabeceras de fila. */
  guardrails: boolean
  /** Conectores superiores que unen las filas por arriba. */
  topTies: boolean
  /** Conector regulable a pared: uno por pórtico, arriba de la columna de atrás de la fila que da a la pared. */
  wallTies?: boolean
  /** Medidas y ubicación de los conectores escritas a mano (sin esto, las del plano). */
  connectors?: ConnectorsConfig
  /** Cruces de arriostramiento en la cara posterior. */
  crossBracing: boolean
  /** Carteles de capacidad (uno por módulo). */
  capacitySigns: boolean
  /** Piso apoyado sobre las vigas de cada nivel (tablilla = la de selectivo; ranurada = la de pasarela). */
  decking: DeckKind
  /** Travesaños de apoyo de pallet (refuerzo entre vigas). */
  palletSupports: boolean
  /** Forma del protector: chapa en ángulo (en V), en U envolvente, o poste de tubo delante de la columna. */
  protectorType: ProtectorType
  /** Defensa de cabecera: baranda de largueros o marco en arco. */
  guardrailType: GuardrailType
  /** Malla de fondo (anticaída) en la cara de atrás de cada módulo. */
  backMesh: boolean
  /**
   * Lo de cada nivel de vigas por separado (de abajo hacia arriba: 0 = Viga 1). Lo que no se elige
   * para un nivel, es como el resto (los valores de arriba).
   */
  levels?: LevelAccessories[]
  /**
   * En cuántas piezas (tablillas o paneles) va el piso de cada nivel, en cada módulo: con 8 en una viga
   * de 2 m son 8 piezas de 25 cm. Sin esto, una pieza por pallet. Cada nivel puede tener su cantidad.
   */
  deckSlats?: number
  /** Ancho de la tablilla de selectivo: 150 o 200 mm (sin esto, 200). */
  slatWidth?: 150 | 200
  /** La tablilla arriba de una viga cajón o sigma lleva un ángulo en la viga que la sujeta (en la Z va metida en el escalón). */
  slatAngle?: boolean
  /** Cuántos travesaños de apoyo lleva cada nivel, en cada módulo. Sin esto, dos por pallet. Cada nivel puede tener su cantidad. */
  supportCount?: number
  /** Lado del cuadradito de la malla de alambre (piso de malla y malla de fondo), en mm. Sin esto, 50 (5 × 5 cm). */
  meshCell?: number
  /** Carteles de fila en las cabeceras (la letra o el número de cada fila). */
  rowSigns: boolean
  /** Guía en el piso a lo largo de cada fila, para el autoelevador. */
  floorGuide: boolean
  /** Colores de pintura. */
  beamColor: PaintColor
  uprightColor: UprightColor
  protectorColor: PaintColor
  /** Cómo es el cartel de peso pegado en la carga (sin esto, el de siempre). */
  loadCard?: LoadCardStyle
}

/** El cartel de peso que va pegado en cada carga: qué dice, de qué tamaño, de qué colores, en qué cara y dónde. */
export interface LoadCardStyle {
  /** El título chico arriba del número (sin esto, "PESO POR PALLET"; vacío = sin título). */
  title?: string
  /** Tamaño relativo al de siempre (0,5 = la mitad, 2 = el doble). */
  scale?: number
  /** En qué caras va (sin esto, frente y atrás). 'front', 'both' y 'all' son de proyectos guardados antes: se leen con `cardFaces`. */
  faces?: LoadCardFace[] | 'front' | 'both' | 'all'
  /** Dónde queda en la cara, de 0 a 1: `x` 0 = izquierda, 1 = derecha; `y` 0 = abajo, 1 = arriba (sin esto, al medio). */
  x?: number
  y?: number
  /** Colores: el fondo, la franja del costado, el número y el texto chico. */
  bg?: string
  band?: string
  ink?: string
  text?: string
  /** Sin el borde oscuro. */
  noBorder?: boolean
}
/** Las caras de la carga, mirando el rack de frente (desde el pasillo). */
export const LOAD_CARD_FACES = ['front', 'back', 'left', 'right'] as const
export type LoadCardFace = (typeof LOAD_CARD_FACES)[number]
/** En qué caras va el cartel, siempre en el mismo orden. Sin nada que sirva, las de siempre: frente y atrás. */
export function cardFaces(style: { faces?: unknown } | undefined): LoadCardFace[] {
  const f = style?.faces
  if (f === 'all') return [...LOAD_CARD_FACES]
  if (f === 'front') return ['front']
  const own = Array.isArray(f) ? LOAD_CARD_FACES.filter((x) => f.includes(x)) : []
  return own.length ? own : ['front', 'back']
}
/** El título de siempre del cartel, según lo que se carga: un pallet o un estante de estantería. */
export const cardTitle = (shelving: unknown): string => (shelving ? 'PESO POR ESTANTE' : DEFAULT_LOAD_CARD.title)
export const DEFAULT_LOAD_CARD = { title: 'PESO POR PALLET', scale: 1, x: 0.5, y: 0.5, bg: '#ffffff', band: '#be1e30', ink: '#0d0f11', text: '#4b5563' } as const satisfies LoadCardStyle
/** Hasta dónde se achica y se agranda. */
export const LOAD_CARD_SCALE = { min: 0.3, max: 2.5 }
/**
 * Sólo lo que se cambió, dentro de lo razonable (o nada). `own`: es el de un pallet solo, así que también se
 * guarda lo que es igual al de siempre (si no, ganaría lo elegido para todos).
 */
export function sanitizeLoadCard(c: unknown, own = false): LoadCardStyle | undefined {
  if (!c || typeof c !== 'object') return undefined
  const x = c as Record<string, unknown>
  const out: LoadCardStyle = {}
  const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : undefined)
  const unit = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, Math.round(v * 100) / 100)) : undefined)
  if (typeof x.title === 'string' && (own || x.title.trim() !== DEFAULT_LOAD_CARD.title)) out.title = x.title.trim().slice(0, 40)
  if (typeof x.scale === 'number' && Number.isFinite(x.scale) && (own || Math.round(x.scale * 100) !== 100)) out.scale = Math.min(LOAD_CARD_SCALE.max, Math.max(LOAD_CARD_SCALE.min, Math.round(x.scale * 100) / 100))
  const faces = cardFaces(x)
  if (own ? x.faces !== undefined : faces.join() !== 'front,back') out.faces = faces
  const px = unit(x.x), py = unit(x.y)
  if (px !== undefined && (own || px !== 0.5)) out.x = px
  if (py !== undefined && (own || py !== 0.5)) out.y = py
  for (const k of ['bg', 'band', 'ink', 'text'] as const) { const v = hex(x[k]); if (v && (own || v !== DEFAULT_LOAD_CARD[k])) out[k] = v }
  if (x.noBorder === true || (own && x.noBorder === false)) out.noBorder = x.noBorder
  return Object.keys(out).length ? out : undefined
}

export type ProtectorType = 'angulo' | 'u' | 'poste' | 'bajo'
export type GuardrailType = 'baranda' | 'arco'
/** Un color de pintura: uno de los de siempre o cualquier otro (#rrggbb). */
export type PaintColor = 'rojo' | 'naranja' | 'amarillo' | 'azul' | 'gris' | `#${string}`
/** Las columnas, además, pueden ir galvanizados (sin pintar). */
export type UprightColor = PaintColor | 'galvanizado'

/** Una línea de la lista de materiales. */
export interface MaterialLine {
  code: string
  group: 'Estructura' | 'Fijación' | 'Accesorios'
  name: string
  detail?: string
  qty: number
  /** Precio unitario si está cargado en la lista de precios. */
  unitPrice?: number
}

export interface WarehouseLayout {
  /** Cantidad de filas de rack. */
  rows: number
  /** Ancho de pasillo entre filas. */
  aisleWidth: number
  /** Filas apareadas espalda con espalda (unidas con distanciadores). */
  backToBack: boolean
  /** Medidas del depósito (opcional, 0 = no se controla). */
  warehouseLength: number
  warehouseWidth: number
}

/* ---------- Catálogo técnico ---------- */

export interface PalletType {
  id: string
  name: string
  /** Lado que queda de frente al pasillo (a lo largo de la viga). */
  front: number
  /** Lado que apoya sobre las dos vigas (profundidad). */
  deep: number
  height: number
}

export interface UprightProfile {
  id: string
  name: string
  faceWidth: number
  depth: number
  thickness: number
  /** Carga máxima por bastidor (referencial). */
  maxFrameLoad: number
  /** Forma propia del corte (dibujada con puntos); si no, la C perforada de siempre. */
  shape?: SectionShape
}

export interface BeamProfile {
  id: string
  name: string
  height: number
  depth: number
  /** Capacidad por par de vigas según la luz. Ordenado por maxSpan ascendente. */
  capacityBySpan: { maxSpan: number; capacity: number }[]
  /** Forma propia del corte (dibujada con puntos); si no, la caja de siempre. */
  shape?: SectionShape
  /** Tipo de viga de Sistemas de Carga: cajón (la de siempre), sigma o Z (con escalón para la tablilla). */
  kind?: 'cajon' | 'sigma' | 'zeta'
  /** No la elige la selección automática (se elige a mano). */
  noAuto?: boolean
}

/* ---------- Resultado del motor ---------- */

export type Facing = 1 | -1

/**
 * Las piezas de un pórtico que se pueden cambiar: cuántas riendas lleva (diagonales y horizontales)
 * y si le falta alguna base. Las dos columnas van siempre.
 */
/** Un pórtico triple: dónde va la columna del medio, para dónde mira y qué viga lleva. */
export interface TripleFrame {
  /** Fondo del tramo de adelante (mm). Sin esto, la mitad del total: los dos tramos iguales. */
  first?: number
  /** Para dónde mira la columna del medio: al frente (como la de adelante) o para atrás. Sin esto, al frente. */
  middle?: 'front' | 'back'
  /** Perfil de la viga del medio. Sin esto, la más liviana que alcanza para lo que le toca (el doble). */
  beamId?: string
}

/** Un rack penetrable: cuántos pallets van uno detrás del otro y por dónde se entra. */
export interface DriveIn {
  deep: number
  /** Dos entradas (FIFO: se carga por un lado y se saca por el otro). Sin esto, una sola (LIFO). */
  through?: true
  /** El pallet entra con el lado corto atravesado en la calle. Sin esto, con el largo. */
  narrow?: true
  /** Aire entre un pallet y el que sigue (mm). */
  gap?: number
  /** Fondo de cada pórtico (mm) y cuántos van en cada línea de columnas. Sin esto, los que hacen falta. */
  frame?: number
  frames?: number
}

/** El penetrable resuelto: con qué se dibuja y se cuenta. */
export interface DriveInLayout {
  deep: number
  through: boolean
  /** Los pórticos de cada línea de columnas, de adelante hacia atrás. */
  porticos: { at: number; depth: number }[]
  /** Dónde van las vigas de arriba (mm desde el frente): una por pórtico y la de la última columna. */
  topBeams: number[]
}

/** Una estantería: cómo se cierran los costados y el fondo, y su pasillo. */
export interface Shelving {
  /** Costados: abiertos, con chapa en las puntas de la fila, o con chapa en todos. Sin esto, con cruces. */
  sides?: 'open' | 'ends' | 'all'
  /** Fondo: abierto o con chapa. Sin esto, con cruces cada algunos cuerpos. */
  back?: 'open' | 'sheet'
  /** Pasillo entre filas de estanterías (mm): se anda a pie, así que no es el de los racks. */
  aisle?: number
}

export interface FrameParts {
  diagonals?: number
  horizontals?: number
  /**
   * Dónde van las riendas: la altura (mm, desde el piso) de cada nudo del zigzag, de abajo hacia arriba.
   * Entre cada dos nudos va una diagonal (dos nudos en filas seguidas = doble horizontal). Con esto,
   * `diagonals` y `horizontals` salen de los nudos.
   */
  braceNodes?: number[]
  /** Sin la base de la columna del lado del pasillo. */
  noBaseFront?: boolean
  /** Sin la base de la columna de atrás. */
  noBaseBack?: boolean
  /** Alto propio de la columna de adelante o de la de atrás (mm): una puede ser más alta que la otra. */
  frontHeight?: number
  backHeight?: number
  /** En un pórtico triple: el alto de la columna del medio y si va sin su base. */
  midHeight?: number
  noBaseMid?: boolean
}

export interface FrameLayout {
  id: string
  row: number
  index: number
  /** Número del bastidor contado desde la fila de adelante (en la de atrás de un par, van al revés). */
  key: number
  /** Centro del bastidor a lo largo de la fila (eje X local de la fila). */
  x: number
  /** Altura del bastidor (la mayor de los dos módulos que sostiene). */
  height: number
  /** Riendas del pórtico: diagonales y horizontales. */
  diagonals: number
  horizontals: number
  /** Alturas propias de los nudos de las riendas (mm): sólo si se ubicaron a mano. */
  braceNodes?: number[]
  /** Si lleva base la columna de adelante (lado del pasillo) y la de atrás. */
  bases: [boolean, boolean]
  /** Alto de la columna de adelante y de la de atrás (pueden ser distintas). `height` es la más baja: hasta ahí llegan las riendas. */
  columns: [number, number]
  /** Pórtico triple: la columna del medio y los micro tramos donde se agarran las riendas del lado cerrado. */
  mid?: { height: number; base: boolean; stubs: { from: number; to: number }[] }
}

export interface ModuleLayout {
  id: string
  row: number
  index: number
  /** Número del módulo contado desde la fila de adelante (en la de atrás de un par, van al revés). */
  key: number
  /** Inicio de la luz libre (cara interna de la columna izquierdo). */
  xStart: number
  xEnd: number
  /** Bastidores que lo limitan: comparte el derecho con el módulo siguiente. */
  leftFrame: number
  rightFrame: number
  /** Tramo al que pertenece y sus medidas. */
  section: number
  width: number
  height: number
  /** Pallets por nivel del módulo (con pórtico triple, los de los dos tramos). */
  palletsPerModule: number
  /** Cuántos de esos van uno al lado del otro. */
  palletsAcross: number
  levels: LevelLayout[]
  beam: BeamProfile
  /** Pórtico triple: el perfil de la viga del medio. */
  midBeam?: BeamProfile
  /** Si el módulo está armado con otro módulo del proyecto: su configuración, su pallet y sus accesorios. */
  own?: { config: RackConfiguration; pallet: PalletType; accessories: AccessoryConfig; kind?: string }
}

export interface LevelLayout {
  index: number
  /** Cota de apoyo del pallet (piso = 0, si no cara superior de la viga). */
  elevation: number
  hasBeam: boolean
  /** Altura libre disponible hasta la viga siguiente (o hasta el tope). */
  clearHeight: number
  /** Perfil propio de las vigas de este nivel (si no, el del módulo: ModuleLayout.beam). */
  beam?: BeamProfile
  /** Garra de las vigas de este nivel: sin esto, normal (baja desde la viga); "tope" sube desde la viga; "doble" son dos garras. */
  claw?: Exclude<ClawKind, 'normal'>
  /** Estante de carga manual: sin pallets (un solo lugar que ocupa todo el estante). */
  manual?: true
  /** La mercadería elegida es más alta que lo que deja libre el nivel: se dibuja igual, en rojo. */
  over?: true
  /** Altura de la carga dibujada sobre el pallet. */
  loadHeight: number
}

export interface BeamLayout {
  id: string
  row: number
  module: number
  level: number
  side: 'front' | 'mid' | 'back'
  length: number
  elevation: number
}

export interface PositionSlot {
  id: string
  /** Orden de llenado (0 = primera posición). */
  order: number
  row: number
  module: number
  level: number
  slot: number
  /** Centro del pallet en X local de la fila. */
  x: number
  /** Centro del pallet a lo largo del fondo (mm desde el frente). */
  depthAt: number
  elevation: number
  occupied: boolean
}

export interface RowLayout {
  index: number
  /** Z de la cara frontal (la que da al pasillo). */
  zFront: number
  facing: Facing
  frames: FrameLayout[]
  modules: ModuleLayout[]
}

export type WarningLevel = 'info' | 'warning' | 'validation'

export interface RackWarning {
  code: string
  level: WarningLevel
  message: string
}

/** Piso, travesaños y malla de fondo de un nivel de vigas (sin valor: como el resto). */
/** El piso de un nivel: tablilla = tablilla de selectivo (150/200 × 30); ranurada = la de pasarela (205 × 50). */
export type DeckKind = 'none' | 'wood' | 'mesh' | 'steel' | 'tablilla' | 'ranurada'

export interface LevelAccessories {
  decking?: DeckKind
  /** En cuántas piezas (tablillas o paneles) va el piso de este nivel en cada módulo. 0 = una por pallet. */
  slats?: number
  /** Cuántos travesaños de apoyo lleva este nivel en cada módulo. 0 = dos por pallet. */
  supports?: number
  /** Dónde va cada travesaño de este nivel, a lo largo de la viga (0 = una punta, 1 = la otra). Si no, repartidos. */
  supportPos?: number[]
  palletSupports?: boolean
  backMesh?: boolean
}

export interface ComponentCounts {
  /** Pórtico triple: micro tramos de columna abulonados a la del medio. */
  stubs: number
  frames: number
  uprights: number
  beams: number
  connectors: number
  safetyPins: number
  diagonals: number
  horizontals: number
  basePlates: number
  anchorBolts: number
  protectors: number
  spacers: number
  guardrails: number
  topTies: number
  wallTies: number
  crossBraces: number
  capacitySigns: number
  deckPanels: number
  palletSupports: number
  backMesh: number
  /** Pisos por tipo (deckPanels es el total). */
  deckWood: number
  /** Ángulos para tablillas: uno por viga con piso (cajón o sigma). */
  slatAngles: number
  deckMesh: number
  deckSteel: number
  /** Tablillas de chapa: de selectivo de 150 y de 200, y ranuradas (de pasarela). */
  deckSlat150: number
  deckSlat200: number
  deckSlatRan: number
  /** Mallas de fondo de un solo nivel (cuando no todos los niveles la llevan). */
  backMeshLevels: number
  rowSigns: number
  floorGuides: number
  /** Penetrable: ménsulas (dobles entre dos calles, simples en las puntas) y rieles de toda la calle. */
  armsDouble: number
  armsSingle: number
  rails: number
  /** Estantería: estantes, sus bulones, cruces y chapas de cierre. */
  shelves: number
  shelfBolts: number
  sideCrosses: number
  backCrosses: number
  sideSheets: number
  backSheets: number
}

export interface RackStructure {
  config: RackConfiguration
  pallet: PalletType
  upright: UprightProfile
  /** Viga del primer tramo (cada módulo lleva la suya en ModuleLayout.beam). */
  beam: BeamProfile
  /** Tramos resueltos (un rack uniforme tiene uno solo). */
  sections: RackSection[]
  accessories: AccessoryConfig
  /** Si es un rack penetrable. */
  driveIn?: DriveInLayout
  /** Si es una estantería. */
  shelving?: Shelving

  rows: RowLayout[]
  frames: FrameLayout[]
  modules: ModuleLayout[]
  beams: BeamLayout[]
  levels: LevelLayout[]
  positions: PositionSlot[]
  pallets: PositionSlot[]

  modulesPerRow: number
  palletsPerModule: number
  /** Cuántos de esos van uno al lado del otro (con pórtico triple hay dos filas al fondo). */
  palletsAcross: number
  palletsPerLevel: number
  storageLevels: number
  beamLevels: number
  positionsAvailable: number
  positionsRequested: number

  totalWidth: number
  totalDepth: number
  totalHeight: number
  /** Capacidad total = posiciones disponibles × peso por pallet. */
  totalCapacity: number
  /** Carga por nivel de un módulo (plano de carga). */
  levelLoad: number
  /** Carga sobre el bastidor más exigido. */
  maxFrameLoad: number
  /** Capacidad del par de vigas elegido para la luz configurada. */
  beamCapacity: number
  /** Lo que le toca al par de vigas de los costados en cada nivel (con pórtico simple, todo el nivel). */
  outerLoad: number

  counts: ComponentCounts
  materials: MaterialLine[]
  warnings: RackWarning[]
}

/** La garra de una viga: normal, tope (corrida para arriba), doble (dos encastres, una garra arriba de la otra) o tope doble. */
export type ClawKind = 'normal' | 'tope' | 'doble' | 'tope-doble'
export const clawTope = (c?: string | null) => c === 'tope' || c === 'tope-doble'
export const clawDouble = (c?: string | null) => c === 'doble' || c === 'tope-doble'
export const clawOf = (tope: boolean, double: boolean): ClawKind | null => (tope ? (double ? 'tope-doble' : 'tope') : double ? 'doble' : null)
export const CLAW_KINDS: ClawKind[] = ['normal', 'tope', 'doble', 'tope-doble']
