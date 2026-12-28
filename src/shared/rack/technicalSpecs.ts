/**
 * DATOS TÉCNICOS — el único archivo que hay que tocar cuando Sistemas de Carga
 * entregue las medidas y capacidades reales. El resto del programa lee de acá.
 *
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │ OFFICIAL_REFERENCE: publicado en sistemasdecargas.com.ar/rackselectivo   │
 * │ El resto (catálogo de perfiles/vigas, holguras, etc.) son VALORES        │
 * │ ILUSTRATIVOS para la demo y deben reemplazarse por los de fábrica.       │
 * └──────────────────────────────────────────────────────────────────────────┘
 */
import type { AccessoryConfig, BeamProfile, PalletType, RackConfiguration, UprightProfile } from './types'

/** Datos publicados por la empresa (referencia, no certificación). */
export const OFFICIAL_REFERENCE = {
  source: 'https://sistemasdecargas.com.ar/rackselectivo/',
  /** "altura máxima de hasta 10 metros" */
  maxHeight: 10_000,
  /** "Admitiendo un peso para pallets de 1500 …" */
  maxPalletWeight: 1_500,
  /** "… y 3000 de carga por plano" */
  maxLevelLoad: 3_000,
} as const

export const CONTACT = {
  company: 'Sistemas de Carga S.A.',
  phone: '0810-220-2030',
  email: 'info@sistemasdecargas.com.ar',
  address: 'Rutherford 4669, Malvinas Argentinas, Buenos Aires',
} as const

/* ------------------------------------------------------------------------ */
/* Catálogo (ILUSTRATIVO)                                                   */
/* ------------------------------------------------------------------------ */

export const PALLET_TYPES: PalletType[] = [
  { id: 'arlog', name: 'Arlog 1,00 × 1,20 m', front: 1000, deep: 1200, height: 144 },
  { id: 'euro', name: 'Europeo 0,80 × 1,20 m', front: 800, deep: 1200, height: 144 },
  { id: 'americano', name: 'Americano 1,016 × 1,219 m', front: 1016, deep: 1219, height: 150 },
  { id: 'industrial', name: 'Industrial 1,20 × 1,00 m', front: 1200, deep: 1000, height: 144 },
]

/** Columnas, de menor a mayor. El motor elige el primero que soporta la carga. */
export const UPRIGHT_PROFILES: UprightProfile[] = [
  // las columnas de Sistemas de Carga (planos «PATAS 90 - 110 - 130»): todas de 64 mm de fondo
  // (los ids quedan como estaban, así los proyectos guardados siguen eligiendo la misma columna)
  { id: 'P80', name: 'Columna T-90', faceWidth: 90, depth: 64, thickness: 2, maxFrameLoad: 9_000 },
  { id: 'P100', name: 'Columna T-110', faceWidth: 110, depth: 64, thickness: 2, maxFrameLoad: 16_000 },
  { id: 'P120', name: 'Columna T-130', faceWidth: 130.6, depth: 64, thickness: 2.5, maxFrameLoad: 24_000 },
]

/** Capacidad por PAR de vigas (un plano de carga) por alto de cajón (tabla de referencia): de acá salen las alturas reales por proporción. */
const CAJON_TABLE: Record<number, number[]> = {
  100: [2_600, 2_000, 1_600, 1_200],
  120: [3_400, 3_000, 2_500, 2_000],
  140: [4_500, 3_800, 3_200, 2_700],
  160: [5_500, 4_800, 4_000, 3_400],
}
const SPANS = [1800, 2300, 2700, 3300]
/** Capacidad de una viga de altura h: entre dos de la tabla, proporcional; fuera de la tabla, con el cuadrado de la altura. */
function capacityByHeight(h: number, factor = 1): BeamProfile['capacityBySpan'] {
  const keys = Object.keys(CAJON_TABLE).map(Number)
  const at = (k: number) => CAJON_TABLE[k]
  return SPANS.map((maxSpan, i) => {
    let c: number
    if (CAJON_TABLE[h]) c = at(h)[i]
    else if (h < keys[0]) c = at(keys[0])[i] * (h / keys[0]) ** 2
    else if (h > keys[keys.length - 1]) { const k = keys[keys.length - 1]; c = at(k)[i] * (h / k) ** 2 }
    else { const lo = Math.max(...keys.filter((k) => k < h)), hi = Math.min(...keys.filter((k) => k > h)); c = at(lo)[i] + ((at(hi)[i] - at(lo)[i]) * (h - lo)) / (hi - lo) }
    return { maxSpan, capacity: Math.round((c * factor) / 50) * 50 }
  })
}

/** Altos de la viga cajón (Sistemas de Carga las hace de 158 y de 176): se elige a mano cuál va. */
export const CAJON_HEIGHTS = [158, 176] as const
/** Ancho de la viga cajón (plano «Vigas cajón conformadas»: dos C de 28). */
export const CAJON_DEPTH = 56
/** Alto del cuerpo de la viga Z, hasta el ala donde apoya la tablilla (plano «Vigas zetas»). */
export const ZETA_BODY = 68

/**
 * Vigas de Sistemas de Carga:
 *  - cajón conformada (plano «Vigas cajón conformadas»): 56 de ancho y 158 o 176 de alto, a elección
 *    (la automática toma la más liviana de las dos que alcanza);
 *  - sigma (plano «Vigas sigma»): largueros V1, V2 y V3 de 100, 130 y 159 de alto × 55, abiertos hacia
 *    adentro del rack, con garras de 220; la tablilla va arriba;
 *  - Z (plano «Vigas zetas»): una sola, 30 de ancho, cuerpo de 68 y arriba el ángulo de 28 que sube del lado
 *    del pasillo (96 en total); la tablilla va metida antes de la altura final.
 * (Las capacidades son ILUSTRATIVAS.)
 */
export const BEAM_PROFILES: BeamProfile[] = [
  ...CAJON_HEIGHTS.map((h): BeamProfile => ({ id: `V${h}`, name: `Viga cajón ${h} × ${CAJON_DEPTH}`, height: h, depth: CAJON_DEPTH, kind: 'cajon', capacityBySpan: capacityByHeight(h) })),
  ...([[100, 'V1'], [130, 'V2'], [159, 'V3']] as const).map(([h, v]): BeamProfile => ({ id: `S${h}`, name: `Viga sigma ${h} × 55 (larguero ${v})`, height: h, depth: 55, kind: 'sigma', capacityBySpan: capacityByHeight(h, 0.85), noAuto: true })),
  // la Z es una sola (la de ángulo de 28 para tablilla, 96 en total); la de 83 para madera del plano no se hace
  { id: 'Z96', name: 'Viga Z 96 × 30 (ángulo para tablilla)', height: 96, depth: 30, kind: 'zeta', capacityBySpan: capacityByHeight(96, 0.8), noAuto: true },
]

/* ------------------------------------------------------------------------ */
/* Reglas de diseño (ILUSTRATIVAS)                                          */
/* ------------------------------------------------------------------------ */

export const DESIGN_RULES = {
  /** Holgura mínima entre pallets y entre pallet y columna. */
  minPalletGap: 75,
  /** Espacio libre mínimo sobre la carga hasta la viga siguiente. */
  minTopClearance: 100,
  /** Distancia del último larguero al tope de la columna. */
  topMargin: 150,
  /** Si no se usa el piso, altura del primer larguero. */
  firstBeamWithoutFloor: 200,
  /** Los largueros se enganchan cada este paso (perforación de la columna). */
  /** Las vigas van a alturas múltiplo de este paso: las ranuras de la columna (plano «PATAS») van cada 75. */
  holePitch: 75,
  /** Las columnas se hacen de alturas que cambian cada este paso (plano «PATAS»: ranuras cada 75). */
  columnStep: 75,
  /** Altura máxima de carga dibujada sobre un pallet. */
  maxLoadHeight: 1_600,
  minLoadHeight: 250,
  /** Paso aproximado de las diagonales del pórtico. */
  diagonalPitch: 650,
  /** Separación entre filas espalda con espalda (el conector entre racks estándar es de 300). */
  backToBackGap: 300,
  spacersPerFrame: 2,
  anchorBoltsPerPlate: 4,
  /** 'front' = un protector por columna del lado del pasillo. */
  protectorRule: 'front' as 'front' | 'ends' | 'none',
  beamsPerLevel: 2,
  /** Voladizo recomendado del pallet sobre cada viga (profundidad). */
  palletOverhang: { min: 0, max: 150 },
  limits: {
    // (Gabi, dic 2025: frente hasta 5000 («una exageración», por los túneles largos), profundidad de 200 a 2500, altura hasta 15 m y los niveles que hagan falta)
    width: { min: 1200, max: 5000 },
    depth: { min: 200, max: 2500 },
    height: { min: 1500, max: 15_000 },
    levels: { min: 1, max: 20 },
    positions: { min: 1, max: 10_000 },
    palletWeight: { min: 50, max: 4_000 },
    rows: { min: 1, max: 30 },
    aisleWidth: { min: 1500, max: 5000 },
    /** Tramos por fila y módulos por tramo. */
    sections: { min: 1, max: 12 },
    sectionModules: { min: 1, max: 120 },
    /** Pallet a medida. */
    palletFront: { min: 400, max: 2000 },
    palletDeep: { min: 400, max: 2000 },
    palletHeight: { min: 80, max: 300 },
  },
  /** Cruces de arriostramiento: una cada este número de módulos (mínimo una por fila). */
  modulesPerCrossBrace: 5,
  /** Travesaños de apoyo por posición de pallet. */
  supportsPerPallet: 2,
} as const

/** Accesorios con los que arranca una configuración nueva. */
export const DEFAULT_ACCESSORIES: AccessoryConfig = {
  protectors: 'all',
  guardrails: false,
  topTies: false,
  crossBracing: false,
  capacitySigns: false,
  decking: 'none',
  palletSupports: false,
  protectorType: 'angulo',
  guardrailType: 'baranda',
  backMesh: false,
  rowSigns: false,
  floorGuide: false,
  beamColor: 'rojo',
  uprightColor: 'galvanizado',
  protectorColor: 'rojo',
}

/** Colores de pintura que se ven en las obras de la empresa (nombre y tono para dibujar). */
export const PAINT_COLORS: { id: 'rojo' | 'naranja' | 'amarillo' | 'azul' | 'gris'; name: string; hex: string }[] = [
  { id: 'rojo', name: 'Rojo', hex: '#c3241f' },
  { id: 'naranja', name: 'Naranja', hex: '#ea5b17' },
  { id: 'amarillo', name: 'Amarillo', hex: '#f2c230' },
  { id: 'azul', name: 'Azul', hex: '#1f4fa3' },
  { id: 'gris', name: 'Gris', hex: '#6f7780' },
]
/** Colores para los objetos propios (los de pintura y algunos más). */
export const OBJECT_COLORS: { id: string; name: string; hex: string }[] = [
  { id: 'gris', name: 'Gris', hex: '#8f969d' }, { id: 'rojo', name: 'Rojo', hex: '#c3241f' }, { id: 'naranja', name: 'Naranja', hex: '#ea5b17' },
  { id: 'amarillo', name: 'Amarillo', hex: '#f2c230' }, { id: 'azul', name: 'Azul', hex: '#1f4fa3' }, { id: 'verde', name: 'Verde', hex: '#2e8b57' },
  { id: 'madera', name: 'Madera', hex: '#c9a273' }, { id: 'negro', name: 'Negro', hex: '#30353c' }, { id: 'blanco', name: 'Blanco', hex: '#f4f4f2' },
]
export const GALVANIZED = { id: 'galvanizado' as const, name: 'Galvanizado', hex: '#c3c8cd' }
/** Cómo se nombra un color de pintura; uno elegido de la paleta, por su código (es lo que se le pasa al pintor). */
export const colorName = (id: string) => (id === 'galvanizado' ? GALVANIZED.name : id[0] === '#' ? `Color ${id}` : PAINT_COLORS.find((c) => c.id === id)?.name ?? id)

/**
 * LISTA DE PRECIOS (vacía hasta que Sistemas de Carga cargue la suya).
 * Clave = código de la pieza en la lista de materiales (ver bom.ts), valor = precio unitario.
 * Ej.: { 'PROT-ANG': 18500, 'PAS-SEG': 350 }. Si una pieza no tiene precio, el
 * cotizador muestra sólo la cantidad y no calcula el total.
 */
export const PRICE_LIST: Record<string, number> = {}

/* ------------------------------------------------------------------------ */
/* Geometría visual (tomada del modelo rack_selectivo.blend)                */
/* ------------------------------------------------------------------------ */

export const VISUAL = {
  /** Agujeros y pliegue de las columnas (planos «PATAS 90 - 110 - 130»), en mm. */
  holes: {
    /** Cada cuánto se repiten las ranuras y los agujeros (30 de ranura + 45 de chapa). */
    pitch: 75,
    /** La ranura troquelada: 12 de ancho, abultada a 16 en el medio, 30 de alto. */
    slotHalfWidth: 6,
    bulgeRadius: 8,
    slotHalfHeight: 15,
    /** Del borde de la cara frontal al centro de cada columna de ranuras (18,5 + 6). */
    frontColumnFromEdge: 24.5,
    /** Agujero redondo de los costados: Ø10, en el cuello a la altura del bulón de las riendas (BRACE.boltFromFace). */
    sideHoleRadius: 5,
    /** El pliegue central de la cara frontal: 26 de base, 10 de profundidad. */
    grooveHalfBase: 13,
    grooveHalfTop: 5,
    grooveDepth: 10,
    /** La primera fila de ranuras: así las uñas de la garra (a 29 del tope de la viga) caen en una ranura con la viga a un múltiplo de 75. */
    startAt: 121,
    /** Hasta dónde llegan las ranuras: la última fila queda a 29 del tope (las columnas van de a 75, y 75k + 46 = 75(k+1) − 29). */
    endMargin: 29,
  },
  /** La garra (plano «Vigas sigma y garras»): 220 de alto, con tres uñas cada 75. */
  connectorHeight: 220,
  /** Base de la columna: chapa de 4 mm (el resto de las medidas sale del ancho de la columna). */
  basePlate: { width: 150, depth: 95, thickness: 4 },
  /** Protectores en V y en U (planos «Protector» y «Protector U»): 300 de alto, chapa de 4,75 (3/16"). */
  protector: { height: 300, thickness: 4.75 },
  brace: { width: 50, thickness: 30 },
  /** Guardarraíl de cabecera (plano «Guardarrails de 1000 y 2300»): 300 de alto, baranda en C de 150; la baranda va abulonada a los protectores en V de las columnas de la cabecera. */
  guardrail: { height: 300, railHeight: 150 },
  sign: { width: 300, height: 200, elevation: 1500 },
  deck: { thickness: 25 },
  post: { side: 90, height: 600, plate: 160 },
  lowProtector: { height: 220 },
  rowSign: { width: 300, height: 300, elevation: 2200 },
  floorGuide: { height: 100, offset: 300 },
  arch: { height: 450, tube: 60, gap: 20 },
} as const

export const DEFAULT_CONFIGURATION: RackConfiguration = {
  width: 2300,
  depth: 1000,
  height: 6000,
  levels: 3,
  positions: 18,
  floorStorage: true,
  palletTypeId: 'arlog',
  palletWeight: 1500,
  palletsPerModule: 'auto',
  layout: {
    rows: 1,
    aisleWidth: 3000,
    backToBack: false,
    warehouseLength: 0,
    warehouseWidth: 0,
  },
  sections: [],
  customPallet: { front: 1000, deep: 1200, height: 144 },
  uprightId: 'auto',
  beamId: 'auto',
  accessories: DEFAULT_ACCESSORIES,
}
