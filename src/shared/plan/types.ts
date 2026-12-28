/**
 * PLANO DEL DEPÓSITO. Medidas en mm. Ejes del plano: x hacia la derecha, y hacia abajo
 * (como se dibuja en pantalla); en el 3D, y del plano pasa a ser z.
 */

import type { PersonLook } from './person'
import type { SurfaceTexture } from './surfaces'
import type { FrameParts } from '../rack/types'

export interface PlanPoint { x: number; y: number }

/** Contorno cerrado: la pared i va del punto i al i+1 (la última vuelve al primero). */
export interface PlanOutline {
  points: PlanPoint[]
  /**
   * Flecha de cada pared en mm: 0 = recta; ≠ 0 = arco que pasa por los dos extremos y
   * se separa esa distancia del medio de la recta (positivo = hacia la izquierda de la pared).
   */
  sags: number[]
  /** Alto propio de cada pared (mm). Sin valor (o null), el alto general de las paredes. 0 = esa pared no está. */
  heights?: (number | null)[]
}

export interface PlanColumn {
  id: string
  x: number
  y: number
  shape: 'rect' | 'round'
  /** Ancho (o diámetro) y fondo. */
  w: number
  d: number
  /** Color elegido (#rrggbb). Sin esto, el de siempre (ver tints.ts). */
  color?: string
}

/** Pared o tabique interno, de a hasta b. */
export interface PlanWall {
  id: string
  a: PlanPoint
  b: PlanPoint
  thickness: number
  /** Alto del tabique (mm). Sin esto, 3 m. */
  height?: number
}

/**
 * Portón o puerta sobre una pared del contorno (`edge`) o sobre un tabique (`wall`, y `edge` -1):
 * `t` = posición del centro (0 a 1 a lo largo de la pared).
 */
export interface PlanDoor {
  id: string
  edge: number
  /** El tabique donde está (en vez de una pared del contorno). */
  wall?: string
  t: number
  width: number
  height: number
  /** Portón (de depósito, seccional) o puerta (de una hoja, como las de los tabiques). Sin esto, portón. */
  kind?: 'porton' | 'puerta'
  /** Color de la hoja (uno de DOOR_COLORS). */
  color?: string
  /** Cómo se llama ("Acceso A"): es lo que dice el cartel. Sin nombre, "Portón" y su ancho. */
  name?: string
  /** false = sin cartel en el plano. */
  label?: boolean
}

/** Zona que no se puede ocupar con racks (oficinas, carga y descarga…). */
export interface PlanZone {
  id: string
  x: number
  y: number
  w: number
  d: number
  name: string
  /** Color elegido (#rrggbb). Sin esto, el de siempre (ver tints.ts). */
  color?: string
}

/**
 * Zona de racks: rectángulo donde van los racks. Si el plano tiene alguna, la distribución
 * automática llena sólo esas zonas (cada una con su propia orientación de filas).
 */
export interface PlanRackArea {
  id: string
  x: number
  y: number
  w: number
  d: number
  name: string
  /** Hacia dónde corren las filas en esta zona (si no está, la orientación general). */
  orientation?: 'x' | 'y'
  /** Con qué módulo del proyecto se llena esta zona (si no está, el elegido para todo el depósito). */
  type?: string
  /** Varios productos en la misma zona, o uno que todavía no se arma (ver zoneParts.ts). Si está, `type` no se usa. */
  parts?: PlanZonePart[]
  /** Cómo se reparten la zona: 'x' = uno al lado del otro, 'y' = uno arriba del otro. */
  split?: 'x' | 'y'
  /** Color elegido (#rrggbb). Sin esto, el de siempre (ver tints.ts). */
  color?: string
}

/** Una parte de una zona de racks: un módulo de rack selectivo, o el lugar reservado de otro producto. */
export interface PlanZonePart {
  module?: string
  product?: 'penetrable' | 'estanteria'
  /** Cuánto de la zona ocupa, en proporción a las demás. */
  share: number
}

/**
 * Pasillo marcado a mano (para autoelevadores, circulación…): ahí no van racks. Si corre en el
 * mismo sentido que las filas, las filas se reparten a cada lado; si las cruza, las corta.
 */
export interface PlanAisle {
  id: string
  x: number
  y: number
  w: number
  d: number
  /** Cómo se llama (sin esto, «Pasillo»). */
  name?: string
  /** Color elegido (#rrggbb). Sin esto, el de siempre (ver tints.ts). */
  color?: string
}

/** Texto suelto sobre el plano (aclaraciones, nombres de sectores…). `size` = alto de letra en mm. */
export interface PlanText {
  id: string; x: number; y: number; text: string; size: number
  /** Tipografía (id de TEXT_FONTS); sin esto, la del sistema. */
  font?: string
  /** Negrita (sin esto, sí: como se veían los textos siempre). */
  bold?: boolean
  italic?: boolean
  underline?: boolean
  /** Color de la letra; sin esto, casi negro. */
  color?: string
  /** Alineación respecto del punto donde se puso; sin esto, centrado. */
  align?: 'left' | 'center' | 'right'
}

/** Las tipografías de los textos del plano: las de siempre, que tiene cualquier computadora. */
export const TEXT_FONTS: { id: string; name: string; css: string }[] = [
  { id: 'sistema', name: 'La del sistema', css: 'var(--f-body), system-ui, sans-serif' },
  { id: 'arial', name: 'Arial', css: 'Arial, Helvetica, Arimo, "Liberation Sans", sans-serif' },
  { id: 'verdana', name: 'Verdana', css: 'Verdana, Geneva, "DejaVu Sans", sans-serif' },
  { id: 'tahoma', name: 'Tahoma', css: 'Tahoma, Verdana, "DejaVu Sans", sans-serif' },
  { id: 'trebuchet', name: 'Trebuchet MS', css: '"Trebuchet MS", "Lucida Grande", sans-serif' },
  { id: 'times', name: 'Times New Roman', css: '"Times New Roman", Times, Tinos, "Liberation Serif", serif' },
  { id: 'georgia', name: 'Georgia', css: 'Georgia, "DejaVu Serif", serif' },
  { id: 'courier', name: 'Courier New', css: '"Courier New", Courier, Cousine, "Liberation Mono", monospace' },
]
export const fontCss = (id: string | undefined) => (TEXT_FONTS.find((f) => f.id === id) ?? TEXT_FONTS[0]).css

/** Colores para los textos. */
export const TEXT_COLORS: { id: string; name: string; hex: string }[] = [
  { id: 'negro', name: 'Negro', hex: '#1f2328' }, { id: 'gris', name: 'Gris', hex: '#6b7178' }, { id: 'rojo', name: 'Rojo', hex: '#c3241f' },
  { id: 'naranja', name: 'Naranja', hex: '#d9641c' }, { id: 'verde', name: 'Verde', hex: '#2e8b57' }, { id: 'azul', name: 'Azul', hex: '#1f4fa3' }, { id: 'violeta', name: 'Violeta', hex: '#6b3fa0' },
]

/** Símbolos que se pueden poner en el plano (matafuegos, salidas, baños…). */
export type SymbolKind = 'matafuego' | 'hidrante' | 'salida' | 'botiquin' | 'banio' | 'tablero' | 'cargador' | 'autoelevador' | 'apilador' | 'picking' | 'anden' | 'persona'
/** Los símbolos que en el 3D son figuras a escala (se giran para que miren hacia donde van). */
export const FIGURE_KINDS: SymbolKind[] = ['persona', 'autoelevador', 'apilador']
export const isFigure = (k: SymbolKind | string | undefined): boolean => !!k && (FIGURE_KINDS as string[]).includes(k)
/** Forma y medidas de un objeto propio: una caja, un cilindro o una escalera, con su nombre y su color. */
export interface ObjectShape {
  name: string
  shape: 'caja' | 'cilindro' | 'escalera'
  /** Largo, ancho y alto (mm). En un cilindro, el largo es el diámetro. En una escalera, el largo es lo que avanza. */
  w: number
  d: number
  h: number
  /** Color (#rrggbb). En la escalera, el de los peldaños. */
  color: string
  /** Escalera: cuántos peldaños (sin esto, uno cada 18 cm de alto). */
  steps?: number
  /** Escalera: con vacío abajo (sólo peldaños sobre las zancas); sin esto, cerrada (bloque escalonado). */
  open?: boolean
  /** Escalera: color de la estructura (zancas, bloque y baranda). */
  color2?: string
}
/** Un objeto propio puesto en el depósito: dónde está su centro, cuánto está girado y a qué altura del piso. */
export interface PlanObject extends ObjectShape {
  id: string
  x: number
  y: number
  /** Giro en grados. */
  rot: number
  /** Altura desde el piso (mm): 0 = apoyado en el piso. */
  z: number
  /** Tipo de "Mis piezas" del que salió. */
  typeId?: string
}

/**
 * `rot`: hacia dónde mira, en grados (para las figuras: personas, autoelevadores y apiladores).
 * El apilador lleva además su modelo (con timón o con operador a bordo), hasta dónde levanta, a qué
 * altura están ahora las horquillas (mm) y el color de la carrocería. La persona, su pose y su ropa.
 */
export interface PlanSymbol { id: string; x: number; y: number; kind: SymbolKind; rot?: number; model?: 'timon' | 'cabina'; maxLift?: number; lift?: number; color?: string; look?: PersonLook }

/** Cota puesta a mano entre dos puntos (como DIM en AutoCAD); `offset` corre la línea hacia un costado. */
export interface PlanDim { id: string; a: PlanPoint; b: PlanPoint; offset: number }

/** Cómo va una línea de pintura en el piso: color, ancho y, si va punteada, el largo del trazo y del espacio (mm). */
export interface PaintStyle { color: string; width: number; dash?: number; gap?: number }
/** Una línea pintada en el piso, dibujada punto por punto. `closed`: vuelve al primer punto. */
export interface PlanPaint extends PaintStyle { id: string; points: PlanPoint[]; closed?: boolean }

/** Un rack ubicado en el plano: una fila (o un par de filas espalda con espalda) de módulos. */
export interface RackPlacement {
  id: string
  /** Esquina superior izquierda del rectángulo que ocupa, en mm del plano. */
  x: number
  y: number
  orientation: 'x' | 'y'
  /**
   * Giro en grados sobre el centro de su rectángulo, además de la orientación (para seguir una pared
   * en diagonal). Positivo: en el sentido de las agujas del reloj mirando el plano. Sin esto, 0.
   */
  angle?: number
  modules: number
  /** Con qué módulo del proyecto está armado (A, B, C…). Sin esto, el primero. */
  type?: string
  /** Largo a lo largo de la fila (mm). */
  length: number
  /** Profundidad que ocupa (mm): una fila, o las dos del par más su separación. */
  depth: number
  pair: boolean
  /** Medidas propias de este rack (si no están, las del rack elegido para todo el depósito). */
  levels?: number
  height?: number
  /** Piezas propias de este rack: largo de viga, fondo del bastidor, altura de cada viga y perfiles. */
  beamLength?: number
  frameDepth?: number
  beamElevations?: number[]
  uprightId?: string
  beamId?: string
  /** Piezas propias de algunos módulos (índice del módulo, de 0): largo, perfil y altura de sus vigas. */
  mods?: Record<number, ModulePieces>
  /** Alto propio de algunos columnas (índice del bastidor, de 0 → mm). */
  frameHeights?: Record<number, number>
  /** Riendas y bases propias de algunos pórticos (índice del pórtico, de 0). */
  frameParts?: Record<number, FrameParts>
  /** Conectores de este rack, elegidos desde la barrita del plano (sin esto, lo del módulo y lo que sale solo). */
  connectors?: RackConnectors
}

/**
 * Conectores de un rack ubicado (barrita negra del plano → "Conectores"). Lo que no está, sale solo:
 * el conector a pared según el módulo (Accesorios → Conectores y arriostres) y los pórticos que quedan
 * contra una pared; los conectores entre racks, en todo par espalda con espalda.
 */
export interface RackConnectors {
  /** Conector regulable a pared en este rack: sí o no (sin esto, lo del módulo). Con sí, se ponen solos en los pórticos que dan a la pared. */
  wall?: boolean
  /** Cuántos conectores a pared lleva, si se corrigió a mano la cantidad que sale sola (más 4, más 5…). */
  wallQty?: number
  /** Conectores entre racks (las dos filas del par espalda con espalda): sí o no (sin esto, sí en todo par). */
  between?: boolean
  /** Cuántos conectores entre racks lleva, si se corrigió a mano la cantidad que sale sola. */
  betweenQty?: number
}

/** Las vigas de un módulo (el hueco entre dos columnas) con medidas propias. */
export interface ModulePieces {
  /** Con qué módulo del proyecto (A, B, C…) está armado ESTE módulo, si no es el de la fila. Comparte los pórticos con sus vecinos. */
  type?: string
  width?: number
  beamId?: string
  /** Altura de cada viga de este módulo (de abajo hacia arriba). Pueden ser menos que en el resto: las que se borraron. */
  beamElevations?: number[]
  /** Sin pallets en el piso de este módulo: queda el paso libre (por ejemplo, para el autoelevador). */
  noFloor?: boolean
}

/** Colores para las paredes (y los tabiques) en el 3D. El primero es el de siempre (sin color elegido). */
export const WALL_COLORS: { id: string; name: string; hex: string }[] = [
  { id: 'default', name: 'Como viene (gris claro)', hex: '#d9dce0' },
  { id: 'blanco', name: 'Blanco', hex: '#f2f2ef' },
  { id: 'crema', name: 'Crema', hex: '#e9dfc6' },
  { id: 'celeste', name: 'Celeste', hex: '#c9dbe8' },
  { id: 'verde', name: 'Verde claro', hex: '#cfe0cc' },
  { id: 'amarillo', name: 'Amarillo', hex: '#efd98a' },
  { id: 'gris', name: 'Gris', hex: '#a7adb4' },
  { id: 'chapa', name: 'Chapa', hex: '#8e9aa6' },
  { id: 'ladrillo', name: 'Ladrillo', hex: '#b5654a' },
  { id: 'azul', name: 'Azul', hex: '#4f6d8f' },
  { id: 'antracita', name: 'Antracita', hex: '#4a5058' },
]
/** Colores para el piso en el 3D. El primero es el de siempre. */
export const FLOOR_COLORS: { id: string; name: string; hex: string }[] = [
  { id: 'default', name: 'Como viene (hormigón claro)', hex: '#f7f7f5' },
  { id: 'hormigon', name: 'Hormigón', hex: '#c9cbcc' },
  { id: 'gris', name: 'Gris oscuro', hex: '#7d8287' },
  { id: 'verde', name: 'Verde epoxi', hex: '#3f7a58' },
  { id: 'azul', name: 'Azul epoxi', hex: '#3f6b8a' },
  { id: 'rojo', name: 'Rojo epoxi', hex: '#9a3a30' },
  { id: 'amarillo', name: 'Amarillo', hex: '#d9b545' },
  { id: 'beige', name: 'Beige', hex: '#d8c9a8' },
  { id: 'madera', name: 'Madera', hex: '#b08a5a' },
  { id: 'negro', name: 'Negro', hex: '#2e3236' },
]

export interface Plan {
  outline: PlanOutline
  /** Alto de las paredes del contorno (mm). 0 = sin paredes: el depósito se ve abierto desde cualquier lado. */
  wallHeight: number
  wallThickness: number
  /** Color de las paredes y los tabiques en el 3D (uno de WALL_COLORS). Sin esto, gris claro. */
  wallColor?: string
  /** Color del piso en el 3D (uno de FLOOR_COLORS). Sin esto, hormigón claro. */
  floorColor?: string
  /** Textura de las paredes (y los tabiques) y del piso en el 3D. Con un color elegido, el color la tiñe. */
  wallTexture?: SurfaceTexture
  floorTexture?: SurfaceTexture
  columns: PlanColumn[]
  walls: PlanWall[]
  doors: PlanDoor[]
  zones: PlanZone[]
  /** Zonas de racks (opcional: si no hay, se usa todo el depósito). */
  rackAreas?: PlanRackArea[]
  /** Pasillos marcados a mano. */
  aisles?: PlanAisle[]
  /** Anotaciones: textos, símbolos y cotas propias. */
  texts?: PlanText[]
  symbols?: PlanSymbol[]
  /** Objetos propios puestos en el depósito (los que se crean en "Mis piezas"). */
  objects?: PlanObject[]
  dims?: PlanDim[]
  /** Pintura de piso: líneas dibujadas a mano. */
  paints?: PlanPaint[]
  /**
   * Racks ubicados a mano. Si no hay, los ubica la distribución automática; al mover, girar o
   * borrar uno, la distribución se copia acá y desde ahí se edita libremente.
   */
  racks?: RackPlacement[]
  /**
   * Cotas automáticas que se eliminaron una por una (su clave: "e0" la de la pared 0, "total-x",
   * "total-y", "w:<tabique>", "g:<pasillo>"). Las demás se siguen viendo.
   */
  noDims?: string[]
  /** Arriostres superiores sobre el pasillo: unen, arriba de todo, un pórtico de un rack con el de enfrente. */
  braces?: PlanBrace[]
}

/**
 * Una punta de arriostre en un rack: el rack, el número de pórtico (de 0) y cuál de las dos columnas del
 * pórtico (0 la del borde de arriba/izquierda del rack en el plano, 1 la del borde de abajo/derecha). Sin
 * `col` (arriostres viejos), la columna del lado del pasillo: la que mira a la otra punta.
 */
export interface BraceRackEnd { rack: string; frame: number; col?: 0 | 1 }
/** Una punta de arriostre en la pared: de qué lado del rack `a` está la pared (+1 hacia abajo/derecha del plano, −1 hacia arriba/izquierda). */
export interface BraceWallEnd { wall: -1 | 1 }
/** Una punta de arriostre en una columna del edificio: cuál (y, en los viejos, de qué lado del rack `a` estaba). */
export interface BraceColumnEnd { column: string; side?: -1 | 1 }
/** La punta de enfrente de un arriostre: otro rack, la pared o una columna del edificio. */
export type BraceFarEnd = BraceRackEnd | BraceWallEnd | BraceColumnEnd
export const isWallEnd = (e: BraceFarEnd): e is BraceWallEnd => 'wall' in e
export const isColumnEnd = (e: BraceFarEnd): e is BraceColumnEnd => 'column' in e
export const isRackEnd = (e: BraceFarEnd): e is BraceRackEnd => 'rack' in e

/**
 * Un arriostre superior: de la columna de un pórtico (rack y número de pórtico, de 0) a la del rack de
 * enfrente cruzando el pasillo, a la pared (del contorno o un tabique) si el pasillo da contra una pared,
 * o a una columna del edificio que tenga enfrente.
 */
export interface PlanBrace {
  id: string; a: BraceRackEnd; b: BraceFarEnd
  /** Cómo se llama en la lista de materiales (perfil o caño). Sin esto, "Arriostre superior sobre el pasillo" (o "a la pared" / "a la columna"). */
  name?: string
}

/** Lo que se puede seleccionar en el editor. */
export type PlanSelection =
  | { kind: 'vertex'; index: number }
  | { kind: 'edge'; index: number }
  | { kind: 'column'; id: string }
  | { kind: 'wall'; id: string }
  | { kind: 'door'; id: string }
  | { kind: 'zone'; id: string }
  | { kind: 'area'; id: string }
  | { kind: 'aisle'; id: string }
  | { kind: 'brace'; id: string }
  /** Una cota automática (la clave está en Plan.noDims): se elige para eliminarla. */
  | { kind: 'cota'; id: string }
  | { kind: 'text'; id: string }
  | { kind: 'symbol'; id: string }
  | { kind: 'object'; id: string }
  | { kind: 'dim'; id: string }
  | { kind: 'paint'; id: string }
  | { kind: 'rack'; id: string }
  /** Varios racks a la vez (Ctrl o Shift + clic, o Ctrl o Shift + arrastrar un recuadro). */
  | { kind: 'racks'; ids: string[] }
  /** Varias cosas de distinto tipo a la vez (racks, columnas, zonas…): ver shared/plan/selection. */
  | { kind: 'many'; items: PickItem[] }
  | null

/** Una cosa del plano que se puede elegir junto con otras. */
export interface PickItem { kind: PickKind; id: string }
export type PickKind = 'rack' | 'column' | 'wall' | 'door' | 'zone' | 'area' | 'aisle' | 'text' | 'symbol' | 'object' | 'dim' | 'paint' | 'brace'
