/**
 * PIEZAS DE LA ESTANTERÍA, copiadas de las fotos de obra de Sistemas de Carga (en mm):
 *  - la columna: un perfil C liviano con dos hileras de ranuras en la cara y la costura al medio, sobre un
 *    patín chico (sin placa abulonada);
 *  - el estante: una bandeja de chapa con el borde doblado, ranuras ovaladas en el frente y refuerzos omega
 *    por debajo, abulonada a las columnas;
 *  - las cruces de planchuela con un bulón al medio, y las chapas de cierre.
 * Ejes como en el pórtico: x = 0 en el eje de la columna (o en su cara, para el estante), z = 0 el frente
 * (hacia atrás es -z). La altura de cada estante es su cara de arriba.
 */
import * as THREE from 'three'
import { SHELF_POST, SHELVING } from '../../../shared/rack/shelving'
import { m } from '../materials'
import { box, cached, hexNut, merge } from './utils'

const store = new Map<string, THREE.BufferGeometry>()
const LIP = SHELVING.lip, FACE = SHELF_POST.faceWidth, DEEP = SHELF_POST.depth, T = 2

/** Una caja de x0..x1, y0..y1, z0..z1 (mm). */
const slab = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
  box([m((x0 + x1) / 2), m((y0 + y1) / 2), m((z0 + z1) / 2)], [m(Math.abs(x1 - x0)), m(Math.abs(y1 - y0)), m(Math.abs(z1 - z0))])

/** Una chapa de frente (plano XY, `t` de espesor hacia atrás) con agujeros ovalados. */
function slotted(x0: number, x1: number, y0: number, y1: number, holes: { x: number; y: number; w: number; h: number }[], t: number) {
  const s = new THREE.Shape([[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => new THREE.Vector2(m(x), m(y))))
  for (const o of holes) {
    const c = Math.min(o.w, o.h) * 0.4, a = o.w / 2, b = o.h / 2
    s.holes.push(new THREE.Path([[-a + c, -b], [a - c, -b], [a, -b + c], [a, b - c], [a - c, b], [-a + c, b], [-a, b - c], [-a, -b + c]].map(([x, y]) => new THREE.Vector2(m(o.x + x), m(o.y + y)))))
  }
  return new THREE.ExtrudeGeometry(s, { depth: m(t), bevelEnabled: false }).translate(0, 0, -m(t))
}

/** La columna, con el frente en z = 0. Con detalle lleva las ranuras de verdad; con muchas juntas, lisa. */
export function postGeometry(height: number, detailed: boolean) {
  return cached(store, `post-${height}-${detailed}`, () => {
    const a = FACE / 2, g = [
      slab(-a, -a + T, 0, height, 0, -DEEP), slab(a - T, a, 0, height, 0, -DEEP),
      slab(-a, -a + 11, 0, height, -DEEP + T, -DEEP), slab(a - 11, a, 0, height, -DEEP + T, -DEEP),
      // el patín
      slab(-a - 8, a + 8, 0, 4, 6, -DEEP - 6),
    ]
    if (!detailed) g.push(slab(-a, a, 0, height, 0, -T))
    else for (const k of [-1, 1]) {
      const holes = []
      for (let y = 40; y < height - 15; y += SHELVING.pitch * 2) holes.push({ x: k * 11, y, w: 8, h: 20 })
      // (cada media cara por separado: queda la costura al medio)
      g.push(slotted(k < 0 ? -a : 1, k < 0 ? -1 : a, 0, height, holes, T))
    }
    return merge(g)
  }, 40)
}

/** El estante: x = 0 en la cara de la columna izquierda, y = 0 arriba. */
export function shelfGeometry(width: number, depth: number, detailed: boolean) {
  return cached(store, `shelf-${width}-${depth}-${detailed}`, () => {
    const x0 = 1, x1 = width - 1, t = 1.2, back = -depth
    const g = [
      slab(x0, x1, -t, 0, 0, back), slab(x0, x1, -LIP, 0, back, back + t),
      slab(x0, x0 + t, -LIP, 0, 0, back), slab(x1 - t, x1, -LIP, 0, 0, back),
      // el dobladillo de abajo, adelante y atrás
      slab(x0, x1, -LIP, -LIP + t, 0, -14), slab(x0, x1, -LIP, -LIP + t, back, back + 14),
    ]
    // los omega: uno cada unos 200 de fondo, de punta a punta
    const n = Math.max(1, Math.round(depth / 200))
    for (let i = 0; i < n; i++) { const z = back * ((i + 0.5) / n); g.push(slab(x0 + 20, x1 - 20, -20, -t, z - 25, z + 25)) }
    if (!detailed) g.push(slab(x0, x1, -LIP, 0, 0, -t))
    else {
      const holes = [], k = Math.floor((x1 - x0 - 60) / 50), from = (x0 + x1 - k * 50) / 2
      for (let i = 0; i <= k; i++) holes.push({ x: from + i * 50, y: -LIP / 2, w: 22, h: 8 })
      g.push(slotted(x0, x1, -LIP, 0, holes, t))
    }
    return merge(g)
  }, 40)
}

/** Los bulones de un estante: en cada punta, uno en la cara de la columna de adelante y otro en la de atrás. */
export function shelfBoltsGeometry(width: number, depth: number) {
  return cached(store, `bolts-${width}-${depth}`, () => merge([-9, width + 9].flatMap((x) => [3, -depth - 3].map((z) => hexNut([m(x), m(-LIP / 2), m(z)], m(6.5), m(6), 'z')))), 40)
}

/** Una cruz: dos planchuelas entre (a0, y0) y (a1, y1) y el bulón del medio. En el plano XY, con el espesor en z. */
function cross(a0: number, a1: number, y0: number, y1: number) {
  const dx = a1 - a0, dy = y1 - y0, len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx), c: [number, number] = [m((a0 + a1) / 2), m((y0 + y1) / 2)]
  return merge([
    box([c[0], c[1], 0], [m(len), m(25), m(3)], undefined).translate(-c[0], -c[1], 0).rotateZ(ang).translate(c[0], c[1], 0),
    box([c[0], c[1], m(3)], [m(len), m(25), m(3)], undefined).translate(-c[0], -c[1], 0).rotateZ(-ang).translate(c[0], c[1], 0),
    hexNut([c[0], c[1], m(6)], m(7), m(6), 'z'),
  ])
}

/** Las cruces de un costado, de la columna de adelante a la de atrás (x = 0: el eje de la línea de columnas). */
export function sideCrossGeometry(depth: number, spans: { from: number; to: number }[]) {
  return cached(store, `side-${depth}-${spans.map((s) => `${s.from}.${s.to}`).join('_')}`, () =>
    merge(spans.map((s) => cross(12, depth - 12, s.from, s.to))).rotateY(Math.PI / 2), 40)
}
/** Las cruces del fondo de un cuerpo, por atrás de las columnas. */
export function backCrossGeometry(width: number, depth: number, spans: { from: number; to: number }[]) {
  return cached(store, `back-${width}-${depth}-${spans.map((s) => `${s.from}.${s.to}`).join('_')}`, () =>
    merge(spans.map((s) => cross(-FACE / 2, width + FACE / 2, s.from, s.to))).translate(0, 0, m(-depth - 5)), 40)
}

/** Las chapas que cierran un paño de `len` por `height`, una arriba de la otra, con la junta a la vista (plano XY, x desde 0). */
export function sheetsGeometry(len: number, height: number, count: number) {
  return cached(store, `sheets-${len}-${height}-${count}`, () => {
    const h = (height - 60) / count
    return merge(Array.from({ length: count }, (_, i) => slab(0, len, 60 + i * h + (i ? 3 : 0), 60 + (i + 1) * h, -0.6, 0.6)))
  }, 40)
}

/** Los bultos de un estante: cajas de distinto alto, una al lado de la otra (el centro del estante en x = 0, z = 0). */
export function bundlesGeometry(front: number, deep: number, height: number) {
  return cached(store, `bundles-${front}-${deep}-${height}`, () => {
    const n = Math.max(1, Math.round(front / 270)), w = front / n
    return merge(Array.from({ length: n }, (_, i) => {
      const h = height * [1, 0.72, 0.88, 0.6][(i + n) % 4], x = -front / 2 + (i + 0.5) * w
      return slab(x - w / 2 + 6, x + w / 2 - 6, 0, h, deep / 2 - 12, -deep / 2 + 12 + (i % 2) * deep * 0.08)
    }))
  }, 40)
}

