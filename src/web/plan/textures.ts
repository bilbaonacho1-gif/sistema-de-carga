/**
 * LAS TEXTURAS EN EL NAVEGADOR: las que vienen hechas se dibujan acá (repetibles sin que se note la
 * unión) y las subidas se piden al servidor una sola vez. De cada una salen el mapa para el 3D, con su
 * medida real, y la miniatura para elegirla.
 */
import { useEffect, useState } from 'react'
import * as THREE from 'three'
import { isBuiltIn, surfaceTexture, type SurfaceTexture } from '../../shared/plan/surfaces'

/* ------------------------------ De dónde salen las subidas ------------------------------ */

export interface SharedTexture { id: string; name: string; thumb: string; owner: string | null }
export interface TextureSource {
  image(id: string): Promise<string>
  list(): Promise<SharedTexture[]>
  /** Guarda una imagen para todos y devuelve su id. */
  save(name: string, image: string, thumb: string): Promise<string>
  hide(id: string): Promise<unknown>
  canEdit(): boolean
}
/** Lo conecta la app que tiene servidor (ver cotizador/main). Sin esto, sólo están las que vienen hechas. */
export const textureBridge: { source: TextureSource | null } = { source: null }

/* ------------------------------ Las que vienen hechas ------------------------------ */

const N = 512
/** Números al azar pero siempre los mismos: la textura sale igual cada vez. */
function random(seed: number) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647 } }
type G = CanvasRenderingContext2D

/** Manchas suaves que dan la vuelta por los bordes (así la repetición no se nota). */
function clouds(g: G, r: () => number, n: number, size: number, alpha: number) {
  for (let i = 0; i < n; i++) {
    const x = r() * N, y = r() * N, R = size * (0.4 + r()), v = r() < 0.5 ? '0,0,0' : '255,255,255', a = alpha * r()
    for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) {
      const cx = x + dx, cy = y + dy
      if (cx < -R || cy < -R || cx > N + R || cy > N + R) continue
      const q = g.createRadialGradient(cx, cy, 0, cx, cy, R)
      q.addColorStop(0, `rgba(${v},${a})`); q.addColorStop(1, `rgba(${v},0)`)
      g.fillStyle = q; g.fillRect(cx - R, cy - R, 2 * R, 2 * R)
    }
  }
}
function grain(g: G, r: () => number, amount: number) {
  const d = g.getImageData(0, 0, N, N)
  for (let i = 0; i < d.data.length; i += 4) { const k = (r() - 0.5) * amount; d.data[i] += k; d.data[i + 1] += k; d.data[i + 2] += k }
  g.putImageData(d, 0, 0)
}
const fill = (g: G, c: string) => { g.fillStyle = c; g.fillRect(0, 0, N, N) }
const tone = (c: [number, number, number], k: number) => `rgb(${c.map((v) => Math.round(Math.max(0, Math.min(255, v * k)))).join()})`
/** Una pieza con luz arriba a la izquierda y sombra abajo a la derecha. Lo que se sale por un borde sigue del otro. */
function piece(g: G, x: number, y: number, w: number, h: number, color: string, edge: number) {
  for (const X of x + w > N ? [x, x - N] : [x]) {
    g.fillStyle = color; g.fillRect(X, y, w, h)
    g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(X, y, w, edge); g.fillRect(X, y, edge, h)
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(X, y + h - edge, w, edge); g.fillRect(X + w - edge, y, edge, h)
  }
}

const DRAW: Record<string, (g: G, r: () => number) => void> = {
  ladrillo(g, r) {
    fill(g, '#b9b2a6')
    const w = N / 4, h = N / 16
    for (let j = 0; j < 16; j++) for (let i = 0; i < 4; i++) piece(g, i * w + (j % 2 ? w / 2 : 0) + 3, j * h + 3, w - 5, h - 5, tone([172, 88, 62], 0.82 + r() * 0.34), 2)
    grain(g, r, 26)
  },
  bloque(g, r) {
    fill(g, '#a3a5a5')
    const w = N / 4, h = N / 8
    for (let j = 0; j < 8; j++) for (let i = 0; i < 4; i++) piece(g, i * w + (j % 2 ? w / 2 : 0) + 2, j * h + 2, w - 4, h - 4, tone([190, 192, 191], 0.94 + r() * 0.1), 2)
    clouds(g, r, 30, 50, 0.07); grain(g, r, 30)
  },
  chapa(g) {
    // cinco ondas por metro
    for (let x = 0; x < N; x++) {
      const k = 0.5 + 0.5 * Math.sin((x / N) * Math.PI * 2 * 5), v = 150 + 85 * Math.pow(k, 0.8)
      g.fillStyle = `rgb(${v | 0},${(v + 3) | 0},${(v + 6) | 0})`; g.fillRect(x, 0, 1, N)
    }
  },
  panel(g) {
    fill(g, '#eef0f0')
    for (let i = 0; i < 2; i++) {
      const x = (i * N) / 2
      for (let k = 1; k < 8; k++) { g.fillStyle = 'rgba(0,0,0,.05)'; g.fillRect(x + k * 32, 0, 2, N); g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(x + k * 32 + 2, 0, 1, N) }
      g.fillStyle = '#8f9598'; g.fillRect(x, 0, 3, N); g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(x + 3, 0, 3, N)
    }
  },
  revoque(g, r) { fill(g, '#dcdad4'); clouds(g, r, 90, 70, 0.06); grain(g, r, 22) },
  hormigon(g, r) {
    fill(g, '#c3c5c4'); clouds(g, r, 120, 90, 0.06); grain(g, r, 16)
    g.fillStyle = '#85898a'; g.fillRect(0, 0, N, 2); g.fillRect(0, 0, 2, N)
    g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(0, 2, N, 1); g.fillRect(2, 0, 1, N)
  },
  alisado(g, r) { fill(g, '#b9bcbc'); clouds(g, r, 220, 80, 0.045); clouds(g, r, 260, 26, 0.05); grain(g, r, 12) },
  ceramica(g, r) {
    fill(g, '#a9a69f')
    const w = N / 4
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) piece(g, i * w + 2, j * w + 2, w - 4, w - 4, tone([226, 221, 210], 0.96 + r() * 0.06), 1)
    clouds(g, r, 40, 40, 0.05); grain(g, r, 8)
  },
  adoquin(g, r) {
    // espiga: piezas de 2 × 1 que se traban de a cuartos
    fill(g, '#77766f')
    const u = N / 8
    const put = (x: number, y: number, w: number, h: number) => {
      const c = tone([158, 154, 146], 0.84 + r() * 0.3)
      for (const dy of y + h > N ? [0, -N] : [0]) piece(g, x + 2, y + dy + 2, w - 4, h - 4, c, 2)
    }
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const k = (((i - j) % 4) + 4) % 4
      if (k === 0) put(i * u, j * u, 2 * u, u)
      else if (k === 2) put(i * u, ((j + 7) % 8) * u, u, 2 * u)
    }
    grain(g, r, 26)
  },
  semilla(g) {
    fill(g, '#a4a9ad')
    const u = N / 8
    g.lineCap = 'round'
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const x = (i + 0.5) * u, y = (j + 0.5) * u, s = ((i + j) % 2 ? 1 : -1) * u * 0.27, t = u * 0.27
      for (const [d, c, lw] of [[2.5, 'rgba(0,0,0,.3)', 11], [0, '#c3c8cb', 10], [-1.5, '#e6e9ea', 4]] as const) {
        g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.moveTo(x - s + d, y - t + d); g.lineTo(x + s + d, y + t + d); g.stroke()
      }
    }
  },
  madera(g, r) {
    const h = N / 16
    for (let j = 0; j < 16; j++) {
      const c = tone([178, 132, 84], 0.84 + r() * 0.3), cut = r() * N
      g.fillStyle = c; g.fillRect(0, j * h, N, h)
      for (let k = 0; k < 7; k++) {
        const y = j * h + 2 + r() * (h - 4), a = 1 + r() * 2, f = 1 + Math.floor(r() * 2), p = r() * 6
        g.strokeStyle = `rgba(70,38,12,${0.08 + r() * 0.14})`; g.lineWidth = 1; g.beginPath()
        for (let x = 0; x <= N; x += 8) g.lineTo(x, y + a * Math.sin((x / N) * Math.PI * 2 * f + p))
        g.stroke()
      }
      g.fillStyle = 'rgba(45,25,8,.6)'; g.fillRect(0, j * h, N, 1.5); g.fillRect(cut, j * h, 1.5, h)
    }
  },
}
const drawn = new Map<string, HTMLCanvasElement>()
export function builtInCanvas(id: string): HTMLCanvasElement {
  let c = drawn.get(id)
  if (!c) {
    c = document.createElement('canvas'); c.width = c.height = N
    const g = c.getContext('2d', { willReadFrequently: true })!
    DRAW[id](g, random(id.length * 7919 + id.charCodeAt(0)))
    drawn.set(id, c)
  }
  return c
}
const thumbs = new Map<string, string>()
export function builtInThumb(id: string): string {
  let t = thumbs.get(id)
  if (!t) {
    // un pedazo de la imagen, para que se reconozca en chiquito
    const c = document.createElement('canvas'); c.width = c.height = 96
    const part = id === 'hormigon' ? N : N / 2
    c.getContext('2d')!.drawImage(builtInCanvas(id), 0, 0, part, part, 0, 0, 96, 96)
    t = c.toDataURL('image/jpeg', 0.8); thumbs.set(id, t)
  }
  return t
}

/* ------------------------------ El mapa para el 3D ------------------------------ */

type Picture = HTMLCanvasElement | HTMLImageElement
const pictures = new Map<string, Promise<Picture>>()
const ready = new Map<string, Picture>()
function picture(id: string): Promise<Picture> {
  let p = pictures.get(id)
  if (!p) {
    p = (async () => {
      if (!textureBridge.source) throw new Error('sin servidor')
      const src = await textureBridge.source.image(id), img = new Image()
      img.src = src
      await img.decode()
      ready.set(id, img)
      return img
    })()
    // si no se pudo traer, la próxima vez se vuelve a pedir
    p.catch(() => pictures.delete(id))
    pictures.set(id, p)
  }
  return p
}

const maps = new Map<string, THREE.Texture>()
function mapOf(t: SurfaceTexture, pic: Picture): THREE.Texture {
  const key = `${t.id}|${t.size}|${t.turn ? 1 : 0}|${t.mirror ? 1 : 0}`
  let map = maps.get(key)
  if (!map) {
    // las medidas que ya no se usan sueltan su lugar en la placa (si vuelven a hacer falta, se arman de nuevo)
    if (maps.size >= 12) { const [k, old] = maps.entries().next().value!; old.dispose(); maps.delete(k) }
    map = new THREE.Texture(pic)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 8
    map.wrapS = map.wrapT = t.mirror ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping
    // las paredes y el piso llevan las coordenadas en metros
    const w = t.size / 1000
    map.repeat.set(1 / w, pic.width / pic.height / w)
    if (t.turn) map.rotation = Math.PI / 2
    map.needsUpdate = true
    maps.set(key, map)
  }
  return map
}

/** El mapa de la textura elegida (null si no hay, o mientras llega la imagen: se ve el color liso). */
export function useSurfaceMap(raw: SurfaceTexture | undefined): THREE.Texture | null {
  const t = surfaceTexture(raw), id = t?.id
  const [, arrived] = useState(0)
  useEffect(() => {
    if (!id || isBuiltIn(id) || ready.has(id)) return
    let alive = true
    picture(id).then(() => { if (alive) arrived((n) => n + 1) }).catch(() => { /* queda el color liso */ })
    return () => { alive = false }
  }, [id])
  if (!t) return null
  const pic = isBuiltIn(t.id) ? builtInCanvas(t.id) : ready.get(t.id)
  return pic ? mapOf(t, pic) : null
}

/** Una caja con las coordenadas de la textura en metros (el dibujo mide lo mismo en todas sus caras). */
export function boxInMeters(w: number, h: number, d: number, y0 = 0): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv as THREE.BufferAttribute
  const faces: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]
  for (let i = 0; i < uv.count; i++) { const [a, b] = faces[Math.floor(i / 4)]; uv.setXY(i, uv.getX(i) * a, uv.getY(i) * b + (b === h ? y0 : 0)) }
  return g
}

/* ------------------------------ Subir una imagen ------------------------------ */

/** La imagen elegida, achicada para que pese poco, y su miniatura. */
export async function readUpload(file: File): Promise<{ name: string; image: string; thumb: string }> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    try { await img.decode() } catch { throw new Error('No se pudo abrir esa imagen. Probá con un JPG o un PNG.') }
    const shrink = (side: number, q: number) => {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k))
      const g = c.getContext('2d')!
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
      return c.toDataURL('image/jpeg', q)
    }
    let image = shrink(1024, 0.85)
    // una foto con muchísimo detalle: un poco más comprimida
    if (image.length > 1_500_000) image = shrink(1024, 0.6)
    const name = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 40) || 'Textura'
    return { name, image, thumb: shrink(120, 0.75) }
  } finally { URL.revokeObjectURL(url) }
}
