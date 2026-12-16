/**
 * CONECTORES Y GUARDARRAÍL de Sistemas de Carga (en mm, chapa plegada):
 *  - «Conector entre racks» (plano «Conector entre racks y a pared regulable»): una C de 110 de alto, del largo
 *    de la separación (estándar 300), con un ala de 40 en cada punta que se abulona a la columna (dos bulones
 *    a 75, a 17 de arriba y 18 de abajo);
 *  - «Conector regulable a pared»: una chapa de 350 × 130 abulonada al costado de la columna de atrás y,
 *    en la punta, un ala de 40 contra la pared con dos ojales;
 *  - «Guardarraíl» de 1000 (fila simple) o 2300 (1000 + 300 + 1000, par espalda con espalda): el protector
 *    en V de cada columna de la cabecera (abraza la columna y su base, así que crece con la pata) y una
 *    baranda en C de 150 de alto abulonada al costado de afuera de esos protectores, a 300 de alto;
 *    el de 2300 lleva un apoyo en el medio.
 * Ejes como en el pórtico: x = 0 en el eje de la columna, z = 0 la cara de la columna (+z hacia el pasillo), y arriba.
 */
import * as THREE from 'three'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { VISUAL } from '../../../shared/rack/technicalSpecs'
import type { UprightProfile } from '../../../shared/rack/types'
import { COLORS, m } from '../materials'
import { sheetOutline, type P } from './beams'
import { anchor, merge, protectorV, protectorVDims, rise } from './protectors'
import { cached, hexNut, paint } from './utils'

const store = new Map<string, THREE.BufferGeometry>()

/** Un bulón con arandela: la cabeza mirando hacia `dir` sobre el eje dado, apoyada en (x, y, z). */
function bolt(x: number, y: number, z: number, axis: 'x' | 'z', dir: 1 | -1) {
  const at = (k: number): [number, number, number] => (axis === 'x' ? [m(x + dir * k), m(y), m(z)] : [m(x), m(y), m(z + dir * k)])
  const washer = new THREE.CylinderGeometry(m(11), m(11), m(1.5), 16)
  if (axis === 'x') washer.rotateZ(Math.PI / 2); else washer.rotateX(Math.PI / 2)
  washer.translate(...at(0.75))
  return [paint(washer, COLORS.galvanized), paint(hexNut(at(1.5 + 3.5), m(9.5), m(7), axis), COLORS.galvanized)]
}

/** Una chapa plana parada (contorno en x, y) de espesor `t`, desde z = `at` hacia +z. */
function plate(outline: P[], t: number, at: number) {
  const shape = new THREE.Shape(outline.map(([a, b]) => new THREE.Vector2(m(a), m(b))))
  const g = new THREE.ExtrudeGeometry(shape, { depth: m(t), bevelEnabled: false, curveSegments: 1 })
  g.deleteAttribute('uv')
  g.translate(0, 0, m(at))
  return toCreasedNormals(g, (35 * Math.PI) / 180)
}

/** Conector entre racks: z = 0 en la cara de la columna de atrás de la fila de adelante, hacia -z hasta la otra. `H` = el alto de la C (110 en el plano). */
export function spacerGeometry(gapMm: number, color: string, H = 110) {
  return cached(store, `spacer-${gapMm}-${H}-${color}`, () => {
    const wing = 40, t = 2.5
    // la C vista desde arriba: el alma a un costado (x = +20) y las alas de 40 contra las dos columnas
    const parts = [paint(rise(sheetOutline([[-wing / 2, -gapMm], [wing / 2, -gapMm], [wing / 2, 0], [-wing / 2, 0]], t), H), color)]
    for (const y of H >= 70 ? [H - 17, 18] : [H / 2]) {
      parts.push(...bolt(0, y, -t, 'z', -1))
      parts.push(...bolt(0, y, -gapMm + t, 'z', 1))
    }
    return merge(parts)
  })
}

/**
 * Conector regulable a pared (de espaldas): z = 0 en la cara de atrás de la columna de atrás (la columna
 * queda hacia +z); la chapa de `L` × `H` va al costado de la columna y sale hacia -z hasta la pared.
 */
export function wallTieGeometry(profile: UprightProfile, color: string, L = 350, H = 130) {
  return cached(store, `walltie-${profile.id}-${L}x${H}-${color}`, () => {
    const wing = 40, t = 3, overlap = 50
    const xs = profile.faceWidth / 2 + 1
    const parts = [paint(rise(sheetOutline([[xs, overlap], [xs, overlap - L], [xs + wing, overlap - L]], t), H), color)]
    // dos bulones al costado de la columna y dos tarugos en los ojales del ala de la pared
    for (const y of H >= 100 ? [H / 2 - 37.5, H / 2 + 37.5] : [H / 2]) parts.push(...bolt(xs + t, y, 25, 'x', 1))
    for (const y of H >= 90 ? [H / 2 - 30, H / 2 + 30] : [H / 2]) {
      // el ojal (vertical, para regular la altura) con el tarugo
      parts.push(paint(plate([[-4, -9], [4, -9], [4, 9], [-4, 9]].map(([a, b]) => [xs + wing / 2 + 4 + a, y + b] as P), 0.6, overlap - L + t), '#26292d'))
      parts.push(...bolt(xs + wing / 2 + 4, y, overlap - L + t, 'z', 1))
    }
    return merge(parts)
  })
}

/** Una chapa plana parada en el plano z–y (contorno en z, y) de espesor `t`, desde x = `at` hacia -x. */
function plateX(outline: P[], t: number, at: number) {
  const g = plate(outline, t, 0)
  g.rotateY(-Math.PI / 2)
  g.translate(m(at), 0, 0)
  return g
}

/**
 * Conector a pared en la punta de la fila: la misma chapa, abulonada a la cara del frente de la columna
 * de la cabecera y saliendo hacia afuera de la fila (`side` = -1 a la izquierda, +1 a la derecha) hasta
 * la pared de costado, con el ala de 40 doblada hacia atrás, contra la pared. x = 0 en el eje de la
 * columna, z = 0 en su cara del frente.
 */
export function endTieGeometry(profile: UprightProfile, color: string, side: 1 | -1, L = 350, H = 130) {
  return cached(store, `endtie-${profile.id}-${side}-${L}x${H}-${color}`, () => {
    const wing = 40, t = 3, overlap = 50
    const x0 = side * (profile.faceWidth / 2 - overlap), x1 = side * (profile.faceWidth / 2 - overlap + L)
    // la chapa queda entre z = 1 y z = 1 + t (el espesor va a la izquierda del recorrido)
    const zf = side > 0 ? 1 : 1 + t
    const chain: P[] = side > 0 ? [[x0, zf], [x1, zf], [x1, zf - wing]] : [[x1, zf - wing], [x1, zf], [x0, zf]]
    const parts = [paint(rise(sheetOutline(chain, t), H), color)]
    // dos bulones a la columna (en su columna de ranuras), con la cabeza hacia el pasillo
    const xb = side * (profile.faceWidth / 2 - VISUAL.holes.frontColumnFromEdge)
    for (const y of H >= 100 ? [H / 2 - 37.5, H / 2 + 37.5] : [H / 2]) parts.push(...bolt(xb, y, 1 + t, 'z', 1))
    // los ojales (verticales, para regular la altura) con sus tarugos, en el ala contra la pared
    const zc = 1 - wing / 2 - 2
    for (const y of H >= 90 ? [H / 2 - 30, H / 2 + 30] : [H / 2]) {
      parts.push(paint(plateX([[-4, -9], [4, -9], [4, 9], [-4, 9]].map(([a, b]) => [zc + a, y + b] as P), 0.6, side > 0 ? x1 + t + 0.6 : x1 - t), '#26292d'))
      parts.push(...bolt(x1 + side * t, y, zc, 'x', side))
    }
    return merge(parts)
  })
}

/**
 * Guardarraíl de cabecera: `side` = hacia qué lado del pórtico queda (-1 el de la izquierda, +1 el de la
 * derecha); `gapMm` = separación del par espalda con espalda (null = fila simple: el de 1000).
 */
export function guardrailGeometry(depthMm: number, gapMm: number | null, side: 1 | -1, color: string, profile: UprightProfile) {
  return cached(store, `guard-${depthMm}-${gapMm ?? 's'}-${side}-${color}-${profile.id}:${profile.faceWidth}x${profile.depth}x${profile.thickness}`, () => {
    const { height: H, railHeight: RH } = VISUAL.guardrail
    const pv = protectorVDims(profile)
    // la baranda va pegada al costado de afuera de los protectores (Gabi: los protectores del guardarraíl
    // tienen que quedar agarrando las columnas, no parados afuera del pórtico)
    const x = (v: number) => side * v
    const pt = (v: number, z: number): P => [x(v), z]
    const T = 6, sheet = 2.5, lip = 20
    const rail = [pv.outer + 4, pv.outer + 4 + 52]
    // cada columna de la cabecera: su cara y hacia dónde mira (+1 = al pasillo de adelante)
    const columns: [number, 1 | -1][] = gapMm === null ? [[0, 1], [-depthMm, -1]] : [[0, 1], [-depthMm, -1], [-depthMm - gapMm, 1], [-2 * depthMm - gapMm, -1]]
    const parts: THREE.BufferGeometry[] = []
    for (const [zc, facing] of columns) {
      // el protector en V de la columna, mirando a su pasillo
      const g = protectorV(profile, color)
      if (facing === -1) g.rotateY(Math.PI)
      g.translate(0, 0, m(zc))
      parts.push(g)
      // los dos bulones de la baranda al costado del protector
      for (const y of [H - RH + 47, H - 49]) parts.push(...bolt(x(rail[0]), y, zc - facing * 50, 'x', side))
    }
    // la baranda: una C de 150, con el alma contra los protectores y las pestañas de 20 hacia adentro;
    // va de punta a punta de los protectores
    const z0 = pv.zF, L = (gapMm === null ? depthMm : 2 * depthMm + gapMm) + 2 * pv.zF
    const railChain: P[] = [[rail[1], H - RH + lip], [rail[1], H - RH], [rail[0], H - RH], [rail[0], H], [rail[1], H], [rail[1], H - lip]]
    const outline = sheetOutline(railChain, sheet)
    const shape = new THREE.Shape(outline.map(([v, y]) => new THREE.Vector2(m(x(v)), m(y))))
    const rg = new THREE.ExtrudeGeometry(shape, { depth: m(L), bevelEnabled: false, curveSegments: 1 })
    rg.deleteAttribute('uv')
    rg.translate(0, 0, m(z0) - m(L))
    parts.push(paint(toCreasedNormals(rg, (35 * Math.PI) / 180), color))
    // el de 2300: un apoyo en el medio, debajo de la baranda, con su base y dos pestañas
    if (gapMm !== null) {
      const zc = -depthMm - gapMm / 2
      parts.push(paint(rise(sheetOutline([pt(rail[0] + 4, zc + 45), pt(rail[1] - 4, zc + 45), pt(rail[1] - 4, zc - 45), pt(rail[0] + 4, zc - 45)], sheet), H - RH - T, T), color))
      parts.push(paint(rise([pt(rail[0] - 5, zc - 95), pt(rail[1], zc - 95), pt(rail[1], zc + 95), pt(rail[0] - 5, zc + 95)], T), color))
      for (const s of [-1, 1]) {
        parts.push(paint(rise([pt(rail[0] - 65, zc + s * 47), pt(rail[0] - 5, zc + s * 47), pt(rail[0] - 5, zc + s * 95), pt(rail[0] - 65, zc + s * 95)], T), color))
        parts.push(...anchor(x(rail[0] - 35), zc + s * 71, T), ...anchor(x(rail[1] - 25), zc + s * 71, T))
      }
    }
    return merge(parts)
  })
}
