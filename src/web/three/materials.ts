import * as THREE from 'three'
import { GALVANIZED, PAINT_COLORS } from '../../shared/rack/technicalSpecs'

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

/* ---------- Colores de pintura (vigas, parantes y protecciones) ---------- */

const paintCache = new Map<string, THREE.Material>()
/** Tono de un color de pintura (o del galvanizado). */
export const paintHex = (id: string): string => (id === 'galvanizado' ? GALVANIZED.hex : PAINT_COLORS.find((c) => c.id === id)?.hex ?? COLORS.red)
/** Material de una pieza pintada de ese color; 'galvanizado' y 'rojo' son los de siempre. */
export function paintMaterial(id: string): THREE.Material {
  if (id === 'galvanizado') return MATERIALS.galvanized
  if (id === 'rojo') return MATERIALS.red
  let mat = paintCache.get(id)
  if (!mat) { mat = new THREE.MeshStandardMaterial({ color: paintHex(id), metalness: 0.15, roughness: 0.42 }); paintCache.set(id, mat) }
  return mat
}
/** Diagonales y travesaños del bastidor: galvanizados, o del color del parante si va pintado. */
export const braceMaterial = (uprightColor: string): THREE.Material => (uprightColor === 'galvanizado' ? MATERIALS.brace : paintMaterial(uprightColor))
const perforatedCache = new Map<THREE.Material, THREE.Material>()
/**
 * El mismo material con los agujeros recortados por una imagen (para las chapas del parante liviano):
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
 * La malla de alambre de un paño de `w` × `h` metros: siempre cuadraditos de 5 × 5 cm, sea el piso de
 * un nivel o la malla de fondo. (El paño es un plano; lo que queda entre los alambres es transparente.)
 */
export function wireMeshMaterial(w: number, h: number): THREE.Material {
  const cols = Math.max(1, Math.round(w / WIRE_CELL)), rows = Math.max(1, Math.round(h / WIRE_CELL))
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

const cardCache = new Map<string, { mat: THREE.Material; aspect: number }>()
/** Una etiqueta blanca con el peso de la carga y, debajo, su comentario (si tiene). `aspect` = ancho / alto. */
export function loadCard(weight: string, note: string): { mat: THREE.Material; aspect: number } | null {
  const key = `${weight}|${note}`
  const made = cardCache.get(key)
  if (made) return made
  if (typeof document === 'undefined') return null
  const lines = [weight, ...wrapText(note, 22).slice(0, 3)].filter(Boolean)
  const W = 512, H = 70 + (lines.length - 1) * 54 + 40
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const g = cv.getContext('2d')
  if (!g) return null
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H)
  g.strokeStyle = '#24272b'; g.lineWidth = 8; g.strokeRect(4, 4, W - 8, H - 8)
  g.textAlign = 'center'; g.textBaseline = 'middle'
  lines.forEach((t, i) => {
    g.fillStyle = i === 0 && weight ? '#16181b' : '#3a3f45'
    g.font = i === 0 && weight ? '800 58px Arial, sans-serif' : '600 40px Arial, sans-serif'
    g.fillText(t, W / 2, i === 0 ? 58 : 58 + 62 + (i - 1) * 54 - (weight ? 0 : 10), W - 40)
  })
  const map = new THREE.CanvasTexture(cv)
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4
  const out = { mat: new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }), aspect: W / H }
  if (cardCache.size > 200) cardCache.clear()
  cardCache.set(key, out)
  return out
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
