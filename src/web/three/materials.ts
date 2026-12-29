import { invalidate } from '@react-three/fiber'
import * as THREE from 'three'
import { DEFAULT_LOAD_CARD, type LoadCardStyle } from '../../shared/rack/types'
import { GALVANIZED, PAINT_COLORS } from '../../shared/rack/technicalSpecs'
import clothUrl from './textures/tela.webp?url'
import tubeUrl from './textures/tubo.webp?url'

/** mm → metros (la escena 3D trabaja en metros). */
export const m = (mm: number) => mm / 1000

/** Colores del modelo rack_selectivo.blend. */
export const COLORS = {
  galvanized: '#c3c8cd',
  brace: '#a9afb5',
  red: '#c3241f',
  dark: '#151515',
  wood: '#c9a273',
  cardboard: '#bf8f5c',
  yellow: '#f2c230',
  mesh: '#8d949b',
} as const

/** Materiales compartidos: una sola instancia para todas las piezas. */
export const MATERIALS = {
  galvanized: new THREE.MeshStandardMaterial({ color: COLORS.galvanized, metalness: 0.75, roughness: 0.38 }),
  brace: new THREE.MeshStandardMaterial({ color: COLORS.brace, metalness: 0.7, roughness: 0.42 }),
  red: new THREE.MeshStandardMaterial({ color: COLORS.red, metalness: 0.15, roughness: 0.42 }),
  /** Piezas de varios colores fusionadas (color por vértice: rojo + bulones + ventanas). */
  painted: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.25, roughness: 0.42 }),
  wood: new THREE.MeshStandardMaterial({ color: COLORS.wood, roughness: 0.85 }),
  cardboard: new THREE.MeshStandardMaterial({ color: COLORS.cardboard, roughness: 0.9 }),
  yellow: new THREE.MeshStandardMaterial({ color: COLORS.yellow, metalness: 0.15, roughness: 0.45 }),
  mesh: new THREE.MeshStandardMaterial({ color: COLORS.mesh, metalness: 0.6, roughness: 0.5, wireframe: true }),
  plate: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 }),
}

/* ---------- Colores de pintura (vigas, columnas y protecciones) ---------- */

const paintCache = new Map<string, THREE.Material>()
/** Tono de un color de pintura (o del galvanizado). */
export const paintHex = (id: string): string => (id === 'galvanizado' ? GALVANIZED.hex : id[0] === '#' ? id : PAINT_COLORS.find((c) => c.id === id)?.hex ?? COLORS.red)
/** Material de una pieza pintada de ese color; 'galvanizado' y 'rojo' son los de siempre. */
export function paintMaterial(id: string): THREE.Material {
  if (id === 'galvanizado') return MATERIALS.galvanized
  if (id === 'rojo') return MATERIALS.red
  let mat = paintCache.get(id)
  if (!mat) { mat = new THREE.MeshStandardMaterial({ color: paintHex(id), metalness: 0.15, roughness: 0.42 }); paintCache.set(id, mat) }
  return mat
}
/** ¿Se confunde con el amarillo de la pieza tocada? (vale para el amarillo de siempre y para uno parecido) */
export const looksYellow = (id: string) => {
  const a = new THREE.Color(paintHex(id)).getHSL({ h: 0, s: 0, l: 0 }), b = new THREE.Color(COLORS.yellow).getHSL({ h: 0, s: 0, l: 0 })
  return a.s > 0.4 && Math.abs(a.h - b.h) < 0.06
}
/** Diagonales y travesaños del bastidor: galvanizados, o del color de la columna si va pintado. */
export const braceMaterial = (uprightColor: string): THREE.Material => (uprightColor === 'galvanizado' ? MATERIALS.brace : paintMaterial(uprightColor))
const perforatedCache = new Map<THREE.Material, THREE.Material>()
/**
 * El mismo material con los agujeros recortados por una imagen (para las chapas de la columna liviano):
 * se ve de los dos lados y los agujeros dejan pasar la vista y la sombra.
 */
export function perforatedMaterial(base: THREE.Material, holes: THREE.Texture): THREE.Material {
  let mat = perforatedCache.get(base)
  if (!mat) {
    mat = base.clone()
    Object.assign(mat, { alphaMap: holes, alphaTest: 0.5, side: THREE.DoubleSide, alphaToCoverage: true })
    perforatedCache.set(base, mat)
  }
  return mat
}
/** Chapa gris de los pisos de nivel. */
export const STEEL_DECK = new THREE.MeshStandardMaterial({ color: '#8f969d', metalness: 0.55, roughness: 0.5 })
/** Para marcar la pieza tocada cuando lo amarillo no se distingue (vigas amarillas). */
export const PICK_BLUE = new THREE.MeshStandardMaterial({ color: '#2f8fff', metalness: 0.1, roughness: 0.45 })

const boxMats = new Map<number, THREE.MeshStandardMaterial>()
/** Cartón con una etiqueta que dice cuánto pesa la caja (se ve en cada cara). Sin navegador (pruebas), cartón liso. */
const rollMats = new Map<string, THREE.MeshStandardMaterial>()
const pictures = new Map<string, THREE.Texture>()
/** Una imagen de los rollos (se comparte entre todos los colores). Sin navegador (pruebas), ninguna. */
function picture(url: string): THREE.Texture | null {
  if (typeof document === 'undefined') return null
  let t = pictures.get(url)
  if (!t) {
    // (el depósito se dibuja sólo cuando algo cambia: al llegar la imagen hay que pedirlo)
    t = new THREE.TextureLoader().load(url, () => invalidate())
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    pictures.set(url, t)
  }
  return t
}
let tube: THREE.MeshStandardMaterial | undefined
/** El tubo de adentro de los rollos. */
export const tubeMaterial = () => (tube ??= new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, map: picture(tubeUrl) }))
/** Tela enrollada: mate, con su trama, del color elegido (sin color, gris azulado). */
export function rollMaterial(hex?: string): THREE.MeshStandardMaterial {
  const key = hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toLowerCase() : '#7d8fa6'
  const made = rollMats.get(key)
  if (made) return made
  const mat = new THREE.MeshStandardMaterial({ color: key, roughness: 0.95, metalness: 0, map: picture(clothUrl) })
  rollMats.set(key, mat)
  return mat
}

export function boxMaterial(kg: number): THREE.MeshStandardMaterial {
  const key = Math.round(kg * 10) / 10
  const made = boxMats.get(key)
  if (made) return made
  if (typeof document === 'undefined') return MATERIALS.cardboard
  const S = 256
  const cv = document.createElement('canvas')
  cv.width = S; cv.height = S
  const g = cv.getContext('2d')
  if (!g) return MATERIALS.cardboard
  g.fillStyle = COLORS.cardboard; g.fillRect(0, 0, S, S)
  // cinta de embalar y el borde de la caja
  g.fillStyle = 'rgba(255, 240, 210, .38)'; g.fillRect(0, S * 0.44, S, S * 0.12)
  g.strokeStyle = 'rgba(70, 45, 20, .55)'; g.lineWidth = 6; g.strokeRect(3, 3, S - 6, S - 6)
  // la etiqueta con el peso
  const text = `${String(key).replace('.', ',')} kg`
  g.fillStyle = '#fff'; g.fillRect(S * 0.14, S * 0.6, S * 0.72, S * 0.27)
  g.strokeStyle = '#24272b'; g.lineWidth = 3; g.strokeRect(S * 0.14, S * 0.6, S * 0.72, S * 0.27)
  g.fillStyle = '#16181b'; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.font = `800 ${text.length > 6 ? 40 : 50}px Arial, sans-serif`
  g.fillText(text, S / 2, S * 0.74)
  const map = new THREE.CanvasTexture(cv)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.9 })
  boxMats.set(key, mat)
  return mat
}

/* ---------- Malla de alambre (piso de malla y malla de fondo): cuadraditos de 5 × 5 cm ---------- */

/** Lado del cuadradito de la malla (m). */
export const WIRE_CELL = 0.05
let wireTile: THREE.CanvasTexture | null = null
const wireCache = new Map<string, THREE.Material>()
/**
 * La malla de alambre de un paño de `w` × `h` metros, con cuadraditos de `cell` metros de lado (5 × 5 cm
 * si no se elige otra), sea el piso de un nivel o la malla de fondo. (El paño es un plano; lo que queda entre los alambres es transparente.)
 */
export function wireMeshMaterial(w: number, h: number, cell = WIRE_CELL): THREE.Material {
  const cols = Math.max(1, Math.round(w / cell)), rows = Math.max(1, Math.round(h / cell))
  const key = `${cols}x${rows}`
  let mat = wireCache.get(key)
  if (mat) return mat
  if (!wireTile) {
    const c = document.createElement('canvas'); c.width = c.height = 64
    const g = c.getContext('2d')!
    g.clearRect(0, 0, 64, 64)
    // un alambre a lo largo de cada borde del cuadradito (unos 4 mm de los 50)
    g.fillStyle = '#aeb5bc'
    g.fillRect(0, 0, 64, 5); g.fillRect(0, 0, 5, 64)
    wireTile = new THREE.CanvasTexture(c)
    wireTile.colorSpace = THREE.SRGBColorSpace
  }
  const map = wireTile.clone()
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.repeat.set(cols, rows)
  map.anisotropy = 8
  map.needsUpdate = true
  mat = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide, metalness: 0.5, roughness: 0.5 })
  wireCache.set(key, mat)
  return mat
}

/* ---------- Tarjeta de una carga: su peso y su comentario ---------- */

interface Card { mat: THREE.Material; aspect: number; /** El mismo, para dibujarlo arriba del amarillo de lo elegido. */ readonly top: THREE.Material }
const cardCache = new Map<string, Card>()
/**
 * La etiqueta de una carga, como la de un bulto: una franja roja al costado, «PESO POR PALLET» y el
 * peso bien grande; debajo, el comentario (si tiene). Sin peso (cajas), sólo el comentario.
 * `aspect` = ancho / alto.
 */
export function loadCard(weight: string, note: string, style?: LoadCardStyle): Card | null {
  const st = { ...DEFAULT_LOAD_CARD, ...(style ?? {}) }
  const title = (style?.title ?? DEFAULT_LOAD_CARD.title).trim()
  const key = `${weight}|${note}|${title}|${st.bg}|${st.band}|${st.ink}|${st.text}|${st.noBorder ? 'nb' : ''}`
  const made = cardCache.get(key)
  if (made) return made
  if (typeof document === 'undefined') return null
  const notes = wrapText(note, 19).slice(0, 3)
  const W = 500, head = weight ? (title ? 200 : 160) : 0, body = notes.length ? 28 + notes.length * 56 + 18 : 0
  const H = Math.max(120, head + body)
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const g = cv.getContext('2d')
  if (!g) return null
  const r = 26
  // la etiqueta: de puntas redondeadas, con borde oscuro (salvo que se saque) y los colores elegidos
  g.beginPath(); g.moveTo(r, 0); g.arcTo(W, 0, W, H, r); g.arcTo(W, H, 0, H, r); g.arcTo(0, H, 0, 0, r); g.arcTo(0, 0, W, 0, r); g.closePath()
  g.fillStyle = st.bg; g.fill()
  g.save(); g.clip()
  // franja de color al costado
  g.fillStyle = st.band; g.fillRect(0, 0, 34, H)
  if (notes.length && weight) { g.fillStyle = shade(st.bg, -0.05); g.fillRect(34, head, W - 34, H - head) }
  g.restore()
  if (!st.noBorder) { g.lineWidth = 8; g.strokeStyle = '#1b1e22'; g.stroke() }
  g.textAlign = 'left'; g.textBaseline = 'alphabetic'
  if (weight) {
    if (title) { g.fillStyle = st.text; g.font = '700 30px Arial, sans-serif'; g.fillText(title.toUpperCase(), 60, 54, W - 84) }
    // el número grande y la unidad más chica al lado
    const [num, unit = ''] = weight.split(' ')
    const base = title ? 170 : 130
    g.fillStyle = st.ink; g.font = '900 124px Arial, sans-serif'
    g.fillText(num, 56, base, W - 160)
    const nw = Math.min(g.measureText(num).width, W - 160)
    g.fillStyle = st.band; g.font = '800 60px Arial, sans-serif'
    g.fillText(unit, 56 + nw + 14, base)
  }
  g.fillStyle = st.text; g.font = 'italic 600 44px Arial, sans-serif'
  notes.forEach((t, i) => g.fillText(t, 60, head + 28 + 44 + i * 56, W - 84))
  const map = new THREE.CanvasTexture(cv)
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8
  const mat = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, toneMapped: false })
  let top: THREE.Material | undefined
  const out: Card = { mat, aspect: W / H, get top() { if (!top) { top = mat.clone(); top.transparent = true } return top } }
  if (cardCache.size > 200) cardCache.clear()
  cardCache.set(key, out)
  return out
}
/** Un color un poco más oscuro (k < 0) o más claro (k > 0). */
function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16)
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)))
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('')}`
}
function wrapText(text: string, max: number): string[] {
  const out: string[] = []
  let line = ''
  for (const w of text.trim().split(/\s+/).filter(Boolean)) {
    if (line && (line + ' ' + w).length > max) { out.push(line); line = w } else line = line ? `${line} ${w}` : w
  }
  if (line) out.push(line)
  return out
}
