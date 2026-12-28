/**
 * COLUMNA (columna) de Sistemas de Carga, según los planos «PATAS 90 - 110 - 130»: columnas T-90,
 * T-110 y T-130 de 64 mm de fondo. El corte es una C abierta hacia atrás:
 *  - cara frontal (la del pasillo) con un pliegue central de 10 mm hacia adentro y, a cada lado,
 *    una columna de ranuras troqueladas («matrizado»: 12 mm de ancho con un abultamiento de 16 mm,
 *    30 mm de alto) a 18,5 mm del borde, cada 75 mm;
 *  - costados con un escalón hacia adentro; los agujeros de Ø10 (cada 75 mm) van en el cuello, a 49 mm
 *    del frente, que es donde se abulonan las riendas (el tramo del frente del costado va liso);
 *  - atrás, una pestaña doblada hacia adentro en cada lado.
 * Ejes locales (metros): cara frontal en z = 0 mirando a +Z, el perfil se mete hacia -Z, x = 0 en el
 * eje de la columna, y = 0 en el piso.
 */
import * as THREE from 'three'
import { BRACE } from '../../../shared/rack/bracingPlan'
import { VISUAL } from '../../../shared/rack/technicalSpecs'
import type { UprightProfile } from '../../../shared/rack/types'
import { m } from '../materials'
import { customUprightGeometry } from './custom'
import { cached, hexNut, merge } from './utils'

const H = VISUAL.holes

/* ------------------------------ El corte ------------------------------ */

type P = [number, number]
/** Un tramo recto del corte (mm, en x–z): de `a` a `b`; `slot` = la columna de ranuras, `round` = la de agujeros redondos (a cuántos mm de `a`). */
interface Seg { a: P; b: P; slot?: number; round?: number }

/**
 * Los tramos del corte de la columna (mm), mirada desde arriba. Medidas de los planos: ancho de la
 * cara frontal `faceWidth`, fondo `depth`, pliegue central de 26 mm de base y 10 de profundidad,
 * escalón en los costados a 20,4 mm del frente, atrás 10 mm más angosta, y pestañas de 10 mm.
 */
export function columnSection(profile: UprightProfile): Seg[] {
  const w = profile.faceWidth / 2, d = profile.depth
  // (en la T-90 el pliegue se angosta 1 mm, así la ranura abultada no se come el borde de la chapa)
  const g = Math.min(H.grooveHalfBase, w - H.frontColumnFromEdge - H.bulgeRadius - 0.5), gt = Math.min(H.grooveHalfTop, g - 4), gd = H.grooveDepth
  // atrás la columna se angosta (el «cuello»: 30 mm menos que el frente) y las pestañas abren hacia
  // afuera hasta 10 mm menos que el frente, con una vuelta corta hacia adelante (planos: 90 → 60 / 80)
  const neck = w - 15, lipOut = w - 5, hook = 4.7
  const step = 20.4, stepEnd = step + 11
  const col = w - H.frontColumnFromEdge
  const half: Seg[] = [
    { a: [w, 0], b: [g, 0], slot: w - col },                       // cara frontal, de la punta al pliegue
    { a: [g, 0], b: [gt, -gd] },                                      // pared del pliegue
    { a: [gt, -gd], b: [0, -gd] },                                    // fondo del pliegue
    { a: [w, -step], b: [w, 0] },                                     // costado, tramo del frente (liso)
    { a: [neck, -stepEnd], b: [w, -step] },                           // el escalón hacia el cuello
    { a: [neck, -d], b: [neck, -stepEnd], round: d - BRACE.boltFromFace }, // el cuello, con los agujeros de las riendas
    { a: [lipOut, -d], b: [neck, -d] },                               // pestaña, abre hacia afuera
    { a: [lipOut, -d + hook], b: [lipOut, -d] },                      // la vuelta de la pestaña
  ]
  // el otro lado, espejado (los tramos se recorren al revés para que el espesor quede hacia adentro)
  const mirror = half.map((s): Seg => ({ a: [-s.b[0], s.b[1]], b: [-s.a[0], s.a[1]], ...(s.slot !== undefined ? { slot: segLen(s) - s.slot } : {}), ...(s.round !== undefined ? { round: segLen(s) - s.round } : {}) }))
  return [...half, ...mirror]
}
const segLen = (s: Seg) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])

/* ------------------------------ Agujeros ------------------------------ */

/** La ranura troquelada: 12 mm de ancho, con un abultamiento redondo de 16 mm en el medio, 30 mm de alto. (cx, cy) en metros. */
export function slotOutline(cx: number, cy: number): THREE.Vector2[] {
  const a = m(H.slotHalfWidth), R = m(H.bulgeRadius), top = m(H.slotHalfHeight)
  const yb = Math.sqrt(Math.max(0, R * R - a * a))   // donde la recta corta al círculo
  const th = Math.atan2(yb, a)
  const n = 10
  const pts: [number, number][] = [[-a, top], [a, top], [a, yb]]
  for (let k = 1; k < n; k++) { const t = th - (2 * th * k) / n; pts.push([R * Math.cos(t), R * Math.sin(t)]) }
  pts.push([a, -yb], [a, -top], [-a, -top], [-a, -yb])
  for (let k = 1; k < n; k++) { const t = Math.PI + th - (2 * th * k) / n; pts.push([R * Math.cos(t), R * Math.sin(t)]) }
  pts.push([-a, yb])
  return pts.map(([x, y]) => new THREE.Vector2(cx + x, cy + y))
}

/** El agujero redondo del cuello, donde se abulonan las riendas (Ø10). */
function roundOutline(cx: number, cy: number): THREE.Vector2[] {
  const r = m(H.sideHoleRadius)
  return Array.from({ length: 14 }, (_, k) => { const t = (k / 14) * Math.PI * 2; return new THREE.Vector2(cx + r * Math.cos(t), cy + r * Math.sin(t)) })
}

/** Alturas (m) de cada fila de agujeros a lo largo de la columna. */
function holeRows(heightMm: number): number[] {
  const rows: number[] = []
  for (let y = H.startAt; y <= heightMm - H.endMargin; y += H.pitch) rows.push(m(y))
  return rows
}

/* ------------------------------ Las chapas ------------------------------ */

/**
 * Lleva una chapa armada en el plano local (u a lo largo del tramo, y arriba, espesor en +Z) a su
 * lugar en la columna: u corre de `a` a `b` y el espesor va hacia adentro del corte.
 */
function place(g: THREE.BufferGeometry, s: Seg) {
  const ax = m(s.a[0]), az = m(s.a[1]), bx = m(s.b[0]), bz = m(s.b[1])
  const L = Math.hypot(bx - ax, bz - az) || 1e-6
  const ux = (bx - ax) / L, uz = (bz - az) / L
  // normal hacia adentro del corte: u girado 90°
  const nx = -uz, nz = ux
  const mtx = new THREE.Matrix4().set(
    ux, 0, nx, ax,
    0, 1, 0, 0,
    uz, 0, nz, az,
    0, 0, 0, 1,
  )
  g.applyMatrix4(mtx)
  return g
}

/** Una chapa de un tramo, con sus agujeros si los tiene. */
function plateGeometry(s: Seg, Hm: number, t: number, rows: number[]): THREE.BufferGeometry {
  const L = m(segLen(s))
  const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(L, 0), new THREE.Vector2(L, Hm), new THREE.Vector2(0, Hm)])
  if (s.slot !== undefined) for (const y of rows) shape.holes.push(new THREE.Path(slotOutline(m(s.slot), y)))
  if (s.round !== undefined) for (const y of rows) shape.holes.push(new THREE.Path(roundOutline(m(s.round), y)))
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 1 })
  return place(g, s)
}

const store = new Map<string, THREE.BufferGeometry>()
const keyOf = (p: UprightProfile, h: number) => `${p.id}:${p.faceWidth}x${p.depth}x${p.thickness}-${h}`

export function uprightGeometry(profile: UprightProfile, heightMm: number): THREE.BufferGeometry {
  if (profile.shape) return customUprightGeometry(profile.shape, heightMm)
  return cached(store, keyOf(profile, heightMm), () => {
    const Hm = m(heightMm), t = m(profile.thickness), rows = holeRows(heightMm)
    return merge(columnSection(profile).map((s) => plateGeometry(s, Hm, t, rows)))
  }, 8)
}

const stubStore = new Map<string, THREE.BufferGeometry>()
/**
 * Los micro tramos de columna de un pórtico triple (ver shared/rack/triple): pedazos cortos de la misma
 * columna, todos en una sola pieza. Sus ranuras coinciden con las de la columna del medio (la primera, a
 * 46 de su borde de abajo). `detailed` = con sus agujeros; si no, chapas lisas (con muchos racks).
 */
export function stubsGeometry(profile: UprightProfile, stubs: { from: number; to: number }[], detailed: boolean): THREE.BufferGeometry {
  return cached(stubStore, `micro-${detailed ? 'd' : 'l'}-${keyOf(profile, 0)}-${stubs.map((s) => `${s.from}:${s.to}`).join(',')}`, () => {
    const parts: THREE.BufferGeometry[] = []
    for (const st of stubs) {
      const len = st.to - st.from, rows: number[] = []
      if (detailed) for (let y = H.startAt - H.pitch; y <= len - H.endMargin; y += H.pitch) rows.push(m(y))
      const piece = profile.shape ? [customUprightGeometry(profile.shape, len).clone()] : columnSection(profile).map((s) => plateGeometry(s, m(len), m(profile.thickness), rows))
      for (const g of piece) { g.translate(0, m(st.from), 0); parts.push(g) }
    }
    if (!parts.length) parts.push(new THREE.BoxGeometry(0.001, 0.001, 0.001).translate(0, -1, 0))
    return merge(parts)
  })
}

/** Los bulones que toman cada micro tramo a la columna del medio, frente contra frente: en las ranuras, de a cuatro. */
export function stubBoltsGeometry(profile: UprightProfile, stubs: { from: number; to: number }[]): THREE.BufferGeometry {
  return cached(stubStore, `micro-bulones-${keyOf(profile, 0)}-${stubs.map((s) => `${s.from}:${s.to}`).join(',')}`, () => {
    const parts: THREE.BufferGeometry[] = [], x = profile.faceWidth / 2 - H.frontColumnFromEdge, t = profile.thickness
    for (const st of stubs) for (const y of [st.from + H.startAt - H.pitch, st.to - H.endMargin]) for (const sx of [-1, 1]) {
      const rod = new THREE.CylinderGeometry(m(4.5), m(4.5), m(2 * t + 14), 8)
      rod.rotateX(Math.PI / 2); rod.translate(m(sx * x), m(y), 0); parts.push(rod)
      for (const k of [-1, 1]) { const nut = hexNut([0, 0, 0], m(8), m(6)); nut.rotateX(Math.PI / 2); nut.translate(m(sx * x), m(y), m(k * (t + 3))); parts.push(nut) }
    }
    if (!parts.length) parts.push(new THREE.BoxGeometry(0.001, 0.001, 0.001).translate(0, -1, 0))
    return merge(parts)
  })
}

/* ------------------------------ Columna liviana ------------------------------ */

/** Ancho (mm) de la franja que lleva la imagen del agujero, centrada en cada columna de agujeros. */
const STRIP = 25
let holeTex: THREE.CanvasTexture | null = null
/**
 * Los agujeros como imagen (blanco = chapa, negro = agujero), un paso de alto que se repite hacia
 * arriba: la mitad izquierda, la ranura troquelada del frente; la derecha, el agujero redondo de los
 * costados. Se usa como recorte (alphaMap) para no modelar cada agujero cuando hay muchos racks.
 */
export function slotTexture(): THREE.CanvasTexture {
  if (holeTex) return holeTex
  const W = 128, Ht = 128
  const c = document.createElement('canvas')
  c.width = W; c.height = Ht
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, W, Ht)
  ctx.fillStyle = '#000'
  const draw = (pts: THREE.Vector2[], cx: number) => {
    ctx.beginPath()
    pts.forEach((p, i) => {
      const x = cx + (p.x * 1000 / STRIP) * (W / 2), y = Ht / 2 - (p.y * 1000 / H.pitch) * Ht
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
    })
    ctx.closePath(); ctx.fill()
  }
  draw(slotOutline(0, 0), W / 4)
  draw(roundOutline(0, 0), (3 * W) / 4)
  holeTex = new THREE.CanvasTexture(c)
  holeTex.wrapS = THREE.ClampToEdgeWrapping
  holeTex.wrapT = THREE.RepeatWrapping
  holeTex.anisotropy = 8
  return holeTex
}

const lightStore = new Map<string, { body: THREE.BufferGeometry; plates: THREE.BufferGeometry }>()
/**
 * La misma columna, liviana: las chapas con agujeros son planos con el agujero como imagen y el resto
 * son chapas lisas. Unas 100 caras en vez de decenas de miles. `plates` va con el material perforado
 * (ver perforatedMaterial) y `body` con el material común.
 */
export function lightUprightGeometry(profile: UprightProfile, heightMm: number): { body: THREE.BufferGeometry; plates: THREE.BufferGeometry } {
  const key = keyOf(profile, heightMm)
  const hit = lightStore.get(key)
  if (hit) return hit
  const Hm = m(heightMm), t = m(profile.thickness), rows = holeRows(heightMm)
  // de dónde a dónde hay agujeros (medio paso antes de la primera fila y después de la última)
  const yA = Math.min(Hm, m(H.startAt - H.pitch / 2)), yB = rows.length ? Math.min(Hm, rows[rows.length - 1] + m(H.pitch / 2)) : yA
  const pos: number[] = [], nor: number[] = [], uv: number[] = []
  const body: THREE.BufferGeometry[] = []
  const WHITE = 0.002
  for (const s of columnSection(profile)) {
    const hole = s.slot ?? s.round
    if (hole === undefined) { body.push(plateGeometry(s, Hm, t, [])); continue }
    const L = segLen(s), half = s.slot !== undefined ? 0.25 : 0.75
    // a lo largo del tramo: antes de la franja, la franja con el agujero, y después (las dos puntas, chapa lisa)
    const cuts = [0, Math.max(0, hole - STRIP / 2), Math.min(L, hole + STRIP / 2), L]
    const U = (u: number, inStrip: boolean) => (inStrip ? half + ((u - hole) / STRIP) * 0.5 : WHITE)
    const ax = s.a[0], az = s.a[1], ux = (s.b[0] - s.a[0]) / L, uz = (s.b[1] - s.a[1]) / L
    const nx = -uz, nz = ux
    for (const k of [0, profile.thickness]) {
      const at = (u: number, y: number): [number, number, number] => [m(ax + ux * u + nx * k), y, m(az + uz * u + nz * k)]
      const normal: [number, number, number] = k === 0 ? [-nx, 0, -nz] : [nx, 0, nz]
      for (let b = 0; b < 3; b++) {
        const u0 = cuts[b], u1 = cuts[b + 1]
        if (u1 - u0 < 1e-6) continue
        const strip = b === 1
        for (const [y0, y1, holes] of [[0, yA, false], [yA, yB, true], [yB, Hm, false]] as [number, number, boolean][]) {
          if (y1 - y0 < 1e-6) continue
          const V = (y: number) => ((y - yA) * 1000) / H.pitch
          const c: [number, number][] = [[u0, y0], [u1, y0], [u1, y1], [u0, y1]]
          const order = k === 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]
          for (const i of order) {
            const [u, y] = c[i]
            pos.push(...at(u, y)); nor.push(...normal)
            uv.push(strip && holes ? U(u, true) : WHITE, holes ? V(y) : 0)
          }
        }
      }
    }
  }
  const plates = new THREE.BufferGeometry()
  plates.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  plates.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  plates.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  plates.computeBoundingSphere()
  const out = { body: merge(body), plates }
  lightStore.set(key, out)
  if (lightStore.size > 40) {
    const [oldKey, old] = lightStore.entries().next().value as [string, typeof out]
    lightStore.delete(oldKey)
    old.body.dispose(); old.plates.dispose()
  }
  return out
}
