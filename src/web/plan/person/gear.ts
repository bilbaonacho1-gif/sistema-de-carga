/**
 * LO QUE LLEVA PUESTO la persona y lo que tiene en las manos: el casco de obra (casquete con nervios,
 * visera, canaleta, arnés y barbijo), el chaleco reflectivo, y los colores de la piel, el pelo y la ropa.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { PersonPose } from '../../../shared/plan/person'
import type { V3 } from './pose'
import { VEST_BOX } from './body'

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const flat = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n }
const std = (color: string, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
export const GEAR = {
  strap: std('#23262b', 0.85), paper: std('#f7f7f4', 0.9), board: std('#6d4a2c', 0.75), metal: std('#9aa1a8', 0.4, 0.5), dark: std('#22262b', 0.6), yellow: std('#f2b705', 0.5),
  carton: std('#c39a63', 0.9), tape: std('#d9bf8f', 0.6), wood: std('#b98d57', 0.85), red: std('#c8202c', 0.45), screen: std('#8fd0e8', 0.25),
}
export type GearMat = keyof typeof GEAR

/* ------------------------------ Casco ------------------------------ */

/** Borde del casco (en la cabeza del modelo quieto): centro y medias medidas. */
const RIM = { y: 1.683, z: -0.02, a: 0.108, b: 0.13, h: 0.108 }

/** Una superficie de `rows` × `cols` puntos, cerrada alrededor. */
function surface(rows: V3[][]): THREE.BufferGeometry {
  const cols = rows[0].length, pos: number[] = [], idx: number[] = []
  for (const r of rows) for (const p of r) pos.push(...p)
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < cols; j++) {
    const a = i * cols + j, b = i * cols + ((j + 1) % cols), c = a + cols, d = b + cols
    idx.push(a, c, b, b, c, d)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
  return g
}

let helmetGeo: { shell: THREE.BufferGeometry; strap: THREE.BufferGeometry } | null = null
/** El casco, listo para poner con la matriz de la cabeza. */
export function helmetGeometry() {
  if (helmetGeo) return helmetGeo
  const COLS = 180, UP = 48
  const angle = (j: number) => (j / COLS) * Math.PI * 2          // 0 = adelante (+Z)
  // contorno un poco más cuadrado que una elipse, como los cascos de verdad
  const ring = (t: number, k: number, y: number): V3 => {
    const s = Math.sin(t), c = Math.cos(t), e = 2.25, r = 1 / Math.pow(Math.abs(s) ** e + Math.abs(c) ** e, 1 / e)
    return [s * r * RIM.a * k, y, RIM.z + c * r * RIM.b * k]
  }
  const dome = (inset: number, ribs: boolean) => Array.from({ length: UP + 1 }, (_, i) => {
    const f = (i / UP) * (Math.PI / 2), k = Math.pow(Math.cos(f), 0.86), y = Math.pow(Math.sin(f), 0.94)
    return Array.from({ length: COLS }, (_, j) => {
      const p = ring(angle(j), Math.max(0.0001, k) * (1 - inset / 0.128), RIM.y + y * (RIM.h - inset))
      if (ribs) {
        // tres nervios de adelante hacia atrás: el del medio más ancho y más alto
        const x = Math.abs(p[0]), high = smooth(0.3, 0.72, y)
        const rib = Math.max(0.0075 * (1 - smooth(0.009, 0.021, x)), 0.005 * (1 - smooth(0.003, 0.012, Math.abs(x - 0.042)))) * high
        p[1] += rib; const l = Math.hypot(p[0], p[2] - RIM.z) || 1; p[2] += ((p[2] - RIM.z) / l) * rib * 0.6
      }
      return p
    })
  })
  // visera adelante y canaleta alrededor
  const lip = (out: number, down: number) => Array.from({ length: COLS }, (_, j) => {
    const t = angle(j), c = Math.cos(t), peak = Math.pow(Math.max(0, c), 2.2), [x, , z] = ring(t, 1, 0)
    const w = (0.009 + 0.04 * peak) * out, l = Math.hypot(x, z - RIM.z)
    return [x + (x / l) * w * (1 - 0.55 * peak), RIM.y - down - (0.009 * peak + 0.002) * out, z + ((z - RIM.z) / l) * w] as V3
  })
  const outside = surface([lip(1, 0), lip(0.5, -0.0015), ...dome(0, true)].map((r) => r))
  const edge = surface([lip(1, 0.0035), lip(1, 0)]), under = surface([dome(0.0035, false)[0].map((p) => [p[0], p[1] - 0.0035, p[2]] as V3), lip(1, 0.0035)])
  const inside = surface([...dome(0.0035, false)].reverse())
  // cresta de la canaleta y los dos encastres de los costados
  const lugs = [-1, 1].map((s) => new RoundedBoxGeometry(0.012, 0.02, 0.034, 2, 0.004).translate(s * (RIM.a + 0.002), RIM.y + 0.014, RIM.z + 0.006))
  const shell = mergeGeometries([outside, edge, under, inside, ...lugs].map(flat), false)!
  // vincha del arnés, perilla de atrás y barbijo
  const band = surface([-0.004, -0.03].map((dy) => Array.from({ length: 48 }, (_, j) => { const t = (j / 48) * Math.PI * 2, back = Math.max(0, -Math.cos(t)); return [Math.sin(t) * 0.0875, RIM.y + dy - back * 0.018, -0.022 + Math.cos(t) * 0.105] as V3 })))
  const knob = new THREE.CylinderGeometry(0.016, 0.016, 0.014, 20).rotateX(Math.PI / 2).translate(0, RIM.y - 0.038, -0.133)
  const strapPath = (s: 1 | -1, from: V3) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(s * from[0], from[1], from[2]), new THREE.Vector3(s * 0.083, 1.625, 0.02), new THREE.Vector3(s * 0.062, 1.56, 0.036), new THREE.Vector3(s * 0.03, 1.523, 0.044), new THREE.Vector3(0, 1.517, 0.046)]), 20, 0.0032, 6)
  const strap = mergeGeometries([band, knob, strapPath(1, [0.092, RIM.y, 0.015]), strapPath(-1, [0.092, RIM.y, 0.015])].map(flat), false)!
  return (helmetGeo = { shell, strap })
}

/* ------------------------------ Texturas ------------------------------ */

const cache = <T,>(max: number) => { const m = new Map<string, T>(); return (key: string, make: () => T) => { let x = m.get(key); if (x === undefined) { x = make(); m.set(key, x); if (m.size > max) m.delete(m.keys().next().value!) } return x } }
const canvasTexture = (c: HTMLCanvasElement, like?: THREE.Texture) => {
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  if (like) { t.flipY = like.flipY; t.wrapS = like.wrapS; t.wrapT = like.wrapT }
  return t
}
function pixels(t: THREE.Texture) {
  const img = t.image as ImageBitmap, c = document.createElement('canvas')
  c.width = img.width; c.height = img.height
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.drawImage(img, 0, 0)
  return { c, x, d: x.getImageData(0, 0, c.width, c.height) }
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

const skins = cache<THREE.Texture>(24)
/** La cara y las manos con otro tono de piel y de pelo: el pelo es lo bien anaranjado de la textura original. */
export const skinTexture = (map: THREE.Texture, skin: string, hair: string) => skins(`${skin}${hair}`, () => {
  const { c, x, d } = pixels(map), S = rgb(skin), H = rgb(hair), a = d.data
  for (let i = 0; i < a.length; i += 4) {
    const [r, g, b] = [a[i], a[i + 1], a[i + 2]], k = smooth(2.15, 2.9, (r + 3) / (b + 3)), h = Math.min(1.7, 0.35 + (r / 226) * 0.75)
    a[i] = Math.min(255, (r / 243) * S[0] * (1 - k) + H[0] * h * k); a[i + 1] = Math.min(255, (g / 168) * S[1] * (1 - k) + H[1] * h * k); a[i + 2] = Math.min(255, (b / 138) * S[2] * (1 - k) + H[2] * h * k)
  }
  x.putImageData(d, 0, 0)
  return canvasTexture(c, map)
})

const cloths = cache<THREE.Texture>(2)
/** La ropa en gris claro (con sus sombras y botones), para que tome el color elegido. Los zapatos quedan como son. */
export const clothTexture = (map: THREE.Texture) => cloths('ropa', () => {
  const { c, x, d } = pixels(map), a = d.data, W = c.width, H = c.height
  for (let i = 0; i < a.length; i += 4) {
    const px = (i / 4) % W, py = Math.floor(i / 4 / W), shirt = py / H > 0.54, pants = !shirt && px / W > 0.545
    if (!shirt && !pants) continue
    const l = shirt ? 0.25 * a[i] + 0.35 * a[i + 1] + 0.4 * a[i + 2] : 0.3 * a[i] + 0.6 * a[i + 1] + 0.1 * a[i + 2], k = shirt ? 200 + (l - 82) * 0.8 : 200 + (l - 66) * 1.2
    a[i] = a[i + 1] = a[i + 2] = Math.max(120, Math.min(255, k))
  }
  x.putImageData(d, 0, 0)
  return canvasTexture(c, map)
})

const vests = cache<THREE.Texture>(12)
/** El chaleco: a la izquierda el frente, a la derecha la espalda. Lo transparente recorta el cuello y las sisas. */
export const vestTexture = (color: string) => vests(color, () => {
  const W = 1024, H = 704, c = document.createElement('canvas'), x = c.getContext('2d')!
  c.width = W; c.height = H
  const { x: X, y0, y1 } = VEST_BOX
  for (const back of [false, true]) {
    const ox = back ? W * 0.75 : W * 0.25, px = (m: number) => ox + (m / X) * W * 0.25, py = (y: number) => H * (1 - (y - y0) / (y1 - y0))
    x.save(); x.beginPath(); x.rect(back ? W / 2 : 0, 0, W / 2, H); x.clip()
    const edge = () => {
      x.beginPath()
      const hem = 0.925, arm = 1.255, neck = back ? 1.475 : 1.19
      x.moveTo(px(-X * 1.1), py(hem)); x.lineTo(px(-X * 1.1), py(arm)); x.lineTo(px(-0.168), py(arm))
      x.quadraticCurveTo(px(-0.128), py(1.32), px(-0.142), py(1.6)); x.lineTo(px(-0.084), py(1.6)); x.lineTo(px(-0.084), py(1.47))
      if (back) x.quadraticCurveTo(px(0), py(neck - 0.02), px(0.084), py(1.47)); else { x.lineTo(px(0), py(neck)); x.lineTo(px(0.084), py(1.47)) }
      x.lineTo(px(0.084), py(1.6)); x.lineTo(px(0.142), py(1.6)); x.quadraticCurveTo(px(0.128), py(1.32), px(0.168), py(arm)); x.lineTo(px(X * 1.1), py(arm)); x.lineTo(px(X * 1.1), py(hem)); x.closePath()
    }
    edge(); x.save(); x.clip()
    x.fillStyle = color; x.fillRect(back ? W / 2 : 0, 0, W / 2, H)
    // bandas reflectivas: dos a la cintura y una por hombro, con su borde
    const tape = (x0: number, yA: number, x1: number, yB: number) => {
      const l = px(x0), t = py(yA), w = px(x1) - l, h = py(yB) - t, thin = Math.min(w, h)
      x.fillStyle = 'rgba(0,0,0,.16)'; x.fillRect(l - 2, t - 2, w + 4, h + 4)
      const g = x.createLinearGradient(l, t, h > w ? l + thin : l, h > w ? t : t + thin)
      g.addColorStop(0, '#c9ced3'); g.addColorStop(0.5, '#f3f5f6'); g.addColorStop(1, '#c3c8cd'); x.fillStyle = g; x.fillRect(l, t, w, h)
    }
    for (const s of [-1, 1]) tape(s > 0 ? 0.093 : -0.129, 1.6, s > 0 ? 0.129 : -0.093, 1.12)
    tape(-X * 1.1, 1.155, X * 1.1, 1.11); tape(-X * 1.1, 1.04, X * 1.1, 0.995)
    if (!back) { x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(px(0) - 2, py(neckLine), 4, H) }
    x.restore()
    // ribete
    edge(); x.lineWidth = 9; x.strokeStyle = 'rgba(30,32,36,.75)'; x.stroke(); x.restore()
  }
  return canvasTexture(c)
})
const neckLine = 1.19

/* ------------------------------ Lo que tiene en las manos ------------------------------ */

class Parts {
  all = new Map<GearMat, THREE.BufferGeometry[]>()
  add(m: GearMat, g: THREE.BufferGeometry, at?: THREE.Matrix4) { if (at) g.applyMatrix4(at); this.all.set(m, [...(this.all.get(m) ?? []), flat(g)]) }
  box(m: GearMat, [x, y, z]: V3, [w, h, d]: V3, at?: THREE.Matrix4, r = 0) { this.add(m, (r ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d)).translate(x, y, z), at) }
  rod(m: GearMat, a: V3, b: V3, r: number, at?: THREE.Matrix4, seg = 12) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), dir = B.clone().sub(A), g = new THREE.CylinderGeometry(r, r, dir.length(), seg)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()))
    this.add(m, g.translate(...A.add(B).multiplyScalar(0.5).toArray()), at)
  }
  build() { return [...this.all].map(([mat, gs]) => ({ mat, geo: mergeGeometries(gs, false)! })) }
}
const place = (at: V3, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1))

/** Una caja de cartón de `w` × `h` × `d` con su cinta. */
function carton(b: Parts, at: THREE.Matrix4, w: number, h: number, d: number) {
  b.box('carton', [0, 0, 0], [w, h, d], at)
  b.box('tape', [0, h / 2 + 0.0008, 0], [w * 1.001, 0.0016, 0.05], at)
  for (const s of [-1, 1]) b.box('tape', [s * (w / 2 + 0.0008), h / 2 - 0.035, 0], [0.0016, 0.07, 0.05], at)
}

const props = new Map<PersonPose, { mat: GearMat; geo: THREE.BufferGeometry }[]>()
export function propsOf(pose: PersonPose) {
  let p = props.get(pose)
  if (p) return p
  const b = new Parts()
  if (pose === 'caja') carton(b, place([0, 1.05, 0.355], -0.07), 0.4, 0.28, 0.32)
  if (pose === 'agachado') carton(b, place([0, 0.29, 0.52]), 0.45, 0.32, 0.36)
  if (pose === 'estante') carton(b, place([0, 1.87, 0.42], -0.1), 0.38, 0.25, 0.3)
  if (pose === 'planilla') {
    const at = place([0.035, 1.125, 0.325], -0.95, 0.06)
    b.box('board', [0, 0, 0], [0.23, 0.32, 0.005], at, 0.002); b.box('paper', [0, -0.01, 0.0035], [0.205, 0.28, 0.002], at)
    b.box('metal', [0, 0.143, 0.007], [0.09, 0.022, 0.01], at, 0.003)
    for (let i = 0; i < 8; i++) b.box('dark', [-0.02, 0.085 - i * 0.026, 0.0048], [0.13, 0.002, 0.0006], at)
    b.rod('dark', [-0.055, 1.165, 0.325], [-0.085, 1.25, 0.275], 0.004)
  }
  if (pose === 'escaner') {
    const at = place([-0.113, 1.255, 0.44], 0.06, -0.05)
    b.box('dark', [0, 0.045, 0.02], [0.062, 0.05, 0.13], at, 0.012); b.box('yellow', [0, 0.074, 0.01], [0.05, 0.012, 0.1], at, 0.005); b.box('red', [0, 0.045, 0.086], [0.046, 0.022, 0.004], at)
    b.box('dark', [0, -0.035, -0.02], [0.034, 0.12, 0.042], at, 0.012); b.box('screen', [0, 0.084, -0.01], [0.036, 0.003, 0.05], at)
  }
  if (pose === 'handy') {
    const at = place([-0.075, 1.545, 0.185], -0.15, 0.5, 0.12)
    b.box('dark', [0, 0, 0], [0.055, 0.12, 0.034], at, 0.007); b.rod('dark', [0.018, 0.06, 0], [0.018, 0.17, 0], 0.006, at); b.box('screen', [0, 0.03, 0.018], [0.034, 0.022, 0.002], at); b.rod('yellow', [-0.014, 0.06, 0], [-0.014, 0.075, 0], 0.007, at)
  }
  if (pose === 'sentado') {
    b.box('wood', [0, 0.44, -0.12], [0.5, 0.04, 0.34], undefined, 0.006)
    for (const x of [-0.21, 0.21]) for (const z of [-0.25, 0.01]) b.box('wood', [x, 0.21, z], [0.04, 0.42, 0.04])
    for (const x of [-0.21, 0.21]) b.box('wood', [x, 0.14, -0.12], [0.025, 0.04, 0.24])
  }
  if (pose === 'zorra') {
    // zorra hidráulica: timón, bomba, dos uñas de 1,15 m y sus ruedas
    b.rod('red', [0, 0.36, 0.86], [0, 0.98, 0.5], 0.017)
    b.rod('dark', [-0.17, 1.005, 0.46], [0.17, 1.005, 0.46], 0.015); b.rod('red', [-0.17, 1.005, 0.46], [0, 0.94, 0.52], 0.01); b.rod('red', [0.17, 1.005, 0.46], [0, 0.94, 0.52], 0.01)
    b.rod('red', [0, 0.18, 0.88], [0, 0.42, 0.88], 0.05, undefined, 20); b.rod('metal', [0, 0.42, 0.88], [0, 0.49, 0.88], 0.022)
    for (const x of [-0.07, 0.07]) b.rod('dark', [x - 0.025, 0.09, 0.86], [x + 0.025, 0.09, 0.86], 0.09, undefined, 24)
    b.box('red', [0, 0.27, 0.99], [0.52, 0.36, 0.05], undefined, 0.015); b.box('red', [0, 0.17, 0.94], [0.2, 0.05, 0.14])
    for (const x of [-0.19, 0.19]) { b.box('red', [x, 0.115, 1.57], [0.16, 0.045, 1.16], undefined, 0.012); for (const z of [1.95, 2.03]) b.rod('dark', [x - 0.035, 0.041, z], [x + 0.035, 0.041, z], 0.041, undefined, 18) }
  }
  p = b.build(); props.set(pose, p)
  return p
}
