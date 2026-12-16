/**
 * PROTECTORES de columna de Sistemas de Carga (chapa plegada, 300 de alto, 4 brocas de 12 × 70):
 *  - «Protector» (en V): envuelve la columna y su base; dos costados de 130 hacia atrás, la punta en V
 *    65 adelante y, abajo de cada costado, una pestaña de 50 × 130 al piso con dos brocas;
 *  - «Protector U»: una U del ancho de la pata y 80 de fondo, parada delante de la columna (abierta
 *    hacia ella), soldada a una placa de 210 × 100 con cuatro brocas.
 * Ejes: x = 0 en el eje de la columna, z = 0 la cara de adelante de la columna (+z hacia el pasillo), y arriba.
 */
import * as THREE from 'three'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { VISUAL } from '../../../shared/rack/technicalSpecs'
import type { UprightProfile } from '../../../shared/rack/types'
import { COLORS, m } from '../materials'
import { sheetOutline, type P } from './beams'
import { hexNut, merge as mergeAll, paint } from './utils'

/** Junta las piezas (sin coordenadas de textura: no todas las tienen). */
export const merge = (parts: THREE.BufferGeometry[]) => mergeAll(parts.map((g) => { if (g.getAttribute('uv')) g.deleteAttribute('uv'); return g }))

const H = VISUAL.protector.height, T = VISUAL.protector.thickness

/** Levanta un contorno de planta (u = x, v = z, mm) `h` mm de alto desde `y0`. */
export function rise(outline: P[], h: number, y0 = 0) {
  const shape = new THREE.Shape(outline.map(([u, v]) => new THREE.Vector2(m(u), m(-v))))
  const g = new THREE.ExtrudeGeometry(shape, { depth: m(h), bevelEnabled: false, curveSegments: 1 })
  g.rotateX(-Math.PI / 2).translate(0, m(y0), 0)
  g.deleteAttribute('uv')
  return toCreasedNormals(g, (35 * Math.PI) / 180)
}

/** La broca de 12 × 70 al piso: arandela y tuerca, apoyadas sobre una chapa de espesor `t`. */
export function anchor(x: number, z: number, t: number) {
  return [
    paint(new THREE.CylinderGeometry(m(12), m(12), m(2), 18).translate(m(x), m(t + 1), m(z)), COLORS.galvanized),
    paint(hexNut([m(x), m(t + 2 + 5), m(z)], m(10.5), m(10)), COLORS.galvanized),
    paint(new THREE.CylinderGeometry(m(6), m(6), m(8), 10).translate(m(x), m(t + 2 + 10 + 4), m(z)), COLORS.galvanized),
  ]
}

/** Medidas del protector en V (mm, desde el eje de la columna): el costado va por afuera de la base
 *  (60 más ancha que la cara), 130 hacia atrás desde 15 delante de la cara; la punta, 65 más adelante. */
export function protectorVDims(profile: UprightProfile) {
  const xi = (profile.faceWidth + 60) / 2 + 5, zF = 15, back = 130, tip = 65, flange = 50
  return { xi, zF, back, tip, flange, outer: xi + T, flangeOuter: xi + T + flange }
}

/** El protector en V: rodea la columna y la base (el ancho va según la pata). */
export function protectorV(profile: UprightProfile, color: string) {
  // por afuera de la base de la columna (que es 60 más ancha que la cara), y delante de sus bulones
  const { xi, zF, back, tip, flange } = protectorVDims(profile)
  const parts: THREE.BufferGeometry[] = []
  parts.push(paint(rise(sheetOutline([[-xi, zF - back], [-xi, zF], [0, zF + tip], [xi, zF], [xi, zF - back]], T), H), color))
  for (const s of [-1, 1]) {
    // la pestaña al piso, hacia afuera de cada costado, con sus dos brocas
    const x0 = s * (xi + T), x1 = s * (xi + T + flange)
    parts.push(paint(rise([[x0, zF - back], [x1, zF - back], [x1, zF], [x0, zF]], T), color))
    for (const z of [zF - back + 35, zF - 35]) parts.push(...anchor(s * (xi + T + flange / 2), z, T))
  }
  return merge(parts)
}

/** El protector en U: delante de la columna, abierto hacia ella, con su placa y cuatro brocas. */
export function protectorU(profile: UprightProfile, color: string) {
  const xi = profile.faceWidth / 2 + 2, zB = 6, deep = 80, plateDeep = 100
  const Wp = Math.max(210, 2 * (xi + T + 34))
  const parts: THREE.BufferGeometry[] = []
  parts.push(paint(rise(sheetOutline([[-xi, zB], [-xi, zB + deep], [xi, zB + deep], [xi, zB]], T), H), color))
  // la placa con el hueco de la U
  const a = Wp / 2, xo = xi + T
  parts.push(paint(rise([[-a, zB], [-xo, zB], [-xo, zB + deep + T], [xo, zB + deep + T], [xo, zB], [a, zB], [a, zB + plateDeep], [-a, zB + plateDeep]], T), color))
  for (const s of [-1, 1]) for (const z of [zB + 25, zB + 75]) parts.push(...anchor(s * (a - 22), z, T))
  return merge(parts)
}
