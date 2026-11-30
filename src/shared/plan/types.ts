/**
 * PLANO DEL DEPÓSITO. Medidas en mm. Ejes del plano: x hacia la derecha, y hacia abajo
 * (como se dibuja en pantalla); en el 3D, y del plano pasa a ser z.
 */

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

/** Portón sobre una pared del contorno: `t` = posición del centro (0 a 1 a lo largo de la pared). */
export interface PlanDoor {
  id: string
  edge: number
  t: number
  width: number
  height: number
}

/** Zona que no se puede ocupar con racks (oficinas, carga y descarga…). */
export interface PlanZone {
  id: string
  x: number
  y: number
  w: number
  d: number
  name: string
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
}

/** Texto suelto sobre el plano (aclaraciones, nombres de sectores…). `size` = alto de letra en mm. */
export interface PlanText { id: string; x: number; y: number; text: string; size: number }

/** Símbolos que se pueden poner en el plano (matafuegos, salidas, baños…). */
export type SymbolKind = 'matafuego' | 'hidrante' | 'salida' | 'botiquin' | 'banio' | 'tablero' | 'cargador' | 'autoelevador' | 'picking' | 'anden' | 'persona'
/** Forma y medidas de un objeto propio: una caja o un cilindro, con su nombre y su color. */
export interface ObjectShape {
  name: string
  shape: 'caja' | 'cilindro'
  /** Largo, ancho y alto (mm). En un cilindro, el largo es el diámetro. */
  w: number
  d: number
  h: number
  /** Color (#rrggbb). */
  color: string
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

export interface PlanSymbol { id: string; x: number; y: number; kind: SymbolKind }

/** Cota puesta a mano entre dos puntos (como DIM en AutoCAD); `offset` corre la línea hacia un costado. */
export interface PlanDim { id: string; a: PlanPoint; b: PlanPoint; offset: number }

/** Un rack ubicado en el plano: una fila (o un par de filas espalda con espalda) de módulos. */
export interface RackPlacement {
  id: string
  /** Esquina superior izquierda del rectángulo que ocupa, en mm del plano. */
  x: number
  y: number
  orientation: 'x' | 'y'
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
  /** Alto propio de algunos parantes (índice del bastidor, de 0 → mm). */
  frameHeights?: Record<number, number>
  /** Riendas y bases propias de algunos pórticos (índice del pórtico, de 0). */
  frameParts?: Record<number, FrameParts>
}

/** Las vigas de un módulo (el hueco entre dos parantes) con medidas propias. */
export interface ModulePieces {
  width?: number
  beamId?: string
  /** Altura de cada viga de este módulo (de abajo hacia arriba). Pueden ser menos que en el resto: las que se borraron. */
  beamElevations?: number[]
  /** Sin pallets en el piso de este módulo: queda el paso libre (por ejemplo, para el autoelevador). */
  noFloor?: boolean
}

export interface Plan {
  outline: PlanOutline
  /** Alto de las paredes del contorno (mm). 0 = sin paredes: el depósito se ve abierto desde cualquier lado. */
  wallHeight: number
  wallThickness: number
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
  /**
   * Racks ubicados a mano. Si no hay, los ubica la distribución automática; al mover, girar o
   * borrar uno, la distribución se copia acá y desde ahí se edita libremente.
   */
  racks?: RackPlacement[]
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
  | { kind: 'text'; id: string }
  | { kind: 'symbol'; id: string }
  | { kind: 'object'; id: string }
  | { kind: 'dim'; id: string }
  | { kind: 'rack'; id: string }
  /** Varios racks a la vez (Ctrl o Shift + clic, o Ctrl o Shift + arrastrar un recuadro). */
  | { kind: 'racks'; ids: string[] }
  /** Varias cosas de distinto tipo a la vez (racks, columnas, zonas…): ver shared/plan/selection. */
  | { kind: 'many'; items: PickItem[] }
  | null

/** Una cosa del plano que se puede elegir junto con otras. */
export interface PickItem { kind: PickKind; id: string }
export type PickKind = 'rack' | 'column' | 'wall' | 'door' | 'zone' | 'area' | 'aisle' | 'text' | 'symbol' | 'object' | 'dim'
