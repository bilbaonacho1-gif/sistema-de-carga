/**
 * PIEZAS DEL RACK PENETRABLE, copiadas de las fotos de obra de Sistemas de Carga (en mm):
 *  - la ménsula: una C de chapa con la boca al frente, soldada a una abrazadera que toma el frente y los
 *    costados de la columna y se abulona a sus ranuras. Entre dos calles sale para los dos lados; en las
 *    puntas, para uno solo;
 *  - el riel: un ángulo galvanizado de punta a punta de la calle, con el alma en la punta de las ménsulas y
 *    el ala arriba, donde apoya el pallet.
 * Ejes como en el pórtico: x = 0 en el eje de la columna, z = 0 el frente del rack (hacia atrás es -z). La
 * altura de cada nivel es donde apoya el pallet: la cara de arriba del riel.
 */
import * as THREE from 'three'
import type { Portico } from '../../../shared/rack/driveIn'
import type { UprightProfile } from '../../../shared/rack/types'
import { COLORS, m } from '../materials'
import { box, cached, hexNut, merge, paint } from './utils'

const store = new Map<string, THREE.BufferGeometry>()

export const ARM = { height: 90, depth: 45, t: 4, sleeve: 3, above: 22, below: 70, side: 48 } as const
export const RAIL = { t: 3, web: 96 } as const
/** Hasta dónde sale el riel de cada punta del rack: lo que ocupa la ménsula por delante de la columna. */
export const RAIL_OUT = ARM.sleeve + ARM.depth

/** Una caja de x0..x1, y0..y1, z0..z1 (mm). */
const slab = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
  box([m((x0 + x1) / 2), m((y0 + y1) / 2), m((z0 + z1) / 2)], [m(Math.abs(x1 - x0)), m(Math.abs(y1 - y0)), m(Math.abs(z1 - z0))])

/** Una ménsula de la línea: a qué altura apoya el pallet y cuánto sale de la columna para cada lado (0 = nada). */
export interface Arm { y: number; left: number; right: number }

/** Las ménsulas de toda una línea de columnas: en cada pórtico, una en la columna de adelante y otra en la de atrás. */
export function armsGeometry(u: UprightProfile, porticos: Portico[], arms: Arm[], color: string, detailed: boolean) {
  const key = `arms-${u.id}-${u.faceWidth}x${u.depth}-${porticos.map((p) => `${p.at}+${p.depth}`).join('_')}-${arms.map((a) => `${a.y}.${a.left}.${a.right}`).join('_')}-${color}-${detailed ? 'd' : 'l'}`
  return cached(store, key, () => {
    const half = u.faceWidth / 2, A = ARM
    // una columna mirando al frente, con todas sus ménsulas
    const one: THREE.BufferGeometry[] = []
    for (const a of arms) {
      const top = a.y - RAIL.t, bottom = top - A.height
      const x0 = a.left ? -half - a.left : -half - A.sleeve, x1 = a.right ? half + a.right : half + A.sleeve
      const z0 = A.sleeve, z1 = z0 + A.depth
      // la C: el alma contra la abrazadera y las dos alas hacia el frente
      one.push(slab(x0, x1, bottom, top, z0, z0 + A.t), slab(x0, x1, top - A.t, top, z0, z1), slab(x0, x1, bottom, bottom + A.t, z0, z1))
      // la abrazadera: el frente (partido al medio, como la columna) y los dos costados
      const s0 = bottom - A.below, s1 = top + A.above, split = Math.min(9, half * 0.18)
      for (const k of [-1, 1]) {
        one.push(slab(k * split, k * (half + A.sleeve), s0, s1, 0, A.sleeve))
        one.push(slab(k * half, k * (half + A.sleeve), s0, s1, -Math.min(A.side, u.depth * 0.8), A.sleeve))
      }
    }
    const red = one.length ? paint(merge(one), color) : null
    const parts: THREE.BufferGeometry[] = []
    const bolts: THREE.BufferGeometry[] = []
    if (detailed) for (const a of arms) for (const k of [-1, 1])
      bolts.push(hexNut([m(k * half * 0.52), m(a.y - RAIL.t - A.height - A.below / 2), m(A.sleeve + 4)], m(9), m(8), 'z'))
    const steel = bolts.length ? paint(merge(bolts), COLORS.galvanized) : null
    const place = (g: THREE.BufferGeometry | null, z: number, turn: boolean) => {
      if (!g) return
      const c = g.clone()
      if (turn) c.rotateY(Math.PI)
      c.translate(0, 0, m(z))
      parts.push(c)
    }
    // (en la de atrás la ménsula mira para atrás: girada, lo de la izquierda pasa a la derecha, así que se espeja)
    const even = arms.every((a) => a.left === a.right)
    const mirror = (g: THREE.BufferGeometry | null) => {
      if (!g || even) return g
      const c = g.clone().applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1))
      // al espejar, las caras quedan para adentro: se da vuelta el orden de cada triángulo
      const p = c.getAttribute('position'), n = c.getAttribute('normal'), col = c.getAttribute('color')
      for (let i = 0; i < p.count; i += 3) for (const at of [p, n, col]) {
        if (!at) continue
        const x = at.getX(i + 1), y = at.getY(i + 1), z = at.getZ(i + 1)
        at.setXYZ(i + 1, at.getX(i + 2), at.getY(i + 2), at.getZ(i + 2)); at.setXYZ(i + 2, x, y, z)
      }
      return c
    }
    const redBack = mirror(red)
    for (const p of porticos) {
      place(red, -p.at, false); place(steel, -p.at, false)
      place(redBack, -(p.at + p.depth), true); place(steel, -(p.at + p.depth), true)
    }
    return parts.length ? merge(parts) : new THREE.BufferGeometry()
  }, 60)
}

/** Los dos rieles de una calle en un nivel: x = 0 en la cara de la columna izquierda, y = 0 donde apoya el pallet. */
export function railsGeometry(widthMm: number, depthMm: number, reachMm: number) {
  return cached(store, `rails-${widthMm}-${depthMm}-${reachMm}`, () => {
    const z0 = RAIL_OUT, z1 = -depthMm - RAIL_OUT, wing = Math.max(50, reachMm - 12)
    const side = (tip: number, k: 1 | -1) => [
      slab(tip - k * wing, tip, -RAIL.t, 0, z0, z1),
      slab(tip, tip + k * RAIL.t, -RAIL.web, 0, z0, z1),
    ]
    return merge([...side(reachMm, 1), ...side(widthMm - reachMm, -1)])
  }, 40)
}

/** Las dos guías de piso de una calle: un ángulo a cada lado, al pie de las columnas. */
export function laneGuidesGeometry(widthMm: number, depthMm: number) {
  return cached(store, `guides-${widthMm}-${depthMm}`, () => {
    const h = 70, w = 45, t = 5
    return merge([
      slab(0, w, 0, t, 0, -depthMm), slab(w - t, w, 0, h, 0, -depthMm),
      slab(widthMm - w, widthMm, 0, t, 0, -depthMm), slab(widthMm - w, widthMm - w + t, 0, h, 0, -depthMm),
    ])
  }, 40)
}
