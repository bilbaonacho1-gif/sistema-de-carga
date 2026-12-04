/**
 * CONECTORES Y GUARDARRAÍL de Sistemas de Carga (en mm, chapa plegada):
 *  - «Conector entre racks» (plano «Conector entre racks y a pared regulable»): una C de 110 de alto, del largo
 *    de la separación (estándar 300), con un ala de 40 en cada punta que se abulona a la columna (dos bulones
 *    a 75, a 17 de arriba y 18 de abajo);
 *  - «Conector regulable a pared»: una chapa de 350 × 130 abulonada al costado de la columna de atrás y,
 *    en la punta, un ala de 40 contra la pared con dos ojales;
 *  - «Guardarraíl» de 1000 (fila simple) o 2300 (1000 + 300 + 1000, par espalda con espalda): 300 de alto,
 *    un poste en cada punta de cada pórtico con su base y su pestaña al piso, la punta en V hacia el
 *    pasillo, y una baranda en C de 150 de alto abulonada a los postes; el de 2300 lleva un apoyo en el medio.
 * Ejes como en el pórtico: x = 0 en el eje de la columna, z = 0 la cara de la columna (+z hacia el pasillo), y arriba.
 */
import * as THREE from 'three'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { VISUAL } from '../../../shared/rack/technicalSpecs'
import type { UprightProfile } from '../../../shared/rack/types'
import { COLORS, m } from '../materials'
import { sheetOutline, type P } from './beams'
import { anchor, merge, rise } from './protectors'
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

/** Conector entre racks: z = 0 en la cara de la columna de atrás de la fila de adelante, hacia -z hasta la otra. */
export function spacerGeometry(gapMm: number, color: string) {
  return cached(store, `spacer-${gapMm}-${color}`, () => {
    const H = 110, wing = 40, t = 2.5
    // la C vista desde arriba: el alma a un costado (x = +20) y las alas de 40 contra las dos columnas
    const parts = [paint(rise(sheetOutline([[-wing / 2, -gapMm], [wing / 2, -gapMm], [wing / 2, 0], [-wing / 2, 0]], t), H), color)]
    for (const y of [H - 17, 18]) {
      parts.push(...bolt(0, y, -t, 'z', -1))
      parts.push(...bolt(0, y, -gapMm + t, 'z', 1))
    }
    return merge(parts)
  })
}

/** Conector regulable a pared: z = 0 en la cara de atrás de la columna de atrás (la columna queda hacia +z). */
export function wallTieGeometry(profile: UprightProfile, color: string) {
  return cached(store, `walltie-${profile.id}-${color}`, () => {
    const L = 350, H = 130, wing = 40, t = 3, overlap = 50
    const xs = profile.faceWidth / 2 + 1
    const parts = [paint(rise(sheetOutline([[xs, overlap], [xs, overlap - L], [xs + wing, overlap - L]], t), H), color)]
    // dos bulones al costado de la columna y dos tarugos en los ojales del ala de la pared
    for (const y of [H / 2 - 37.5, H / 2 + 37.5]) parts.push(...bolt(xs + t, y, 25, 'x', 1))
    for (const y of [H / 2 - 30, H / 2 + 30]) {
      // el ojal (vertical, para regular la altura) con el tarugo
      parts.push(paint(plate([[-4, -9], [4, -9], [4, 9], [-4, 9]].map(([a, b]) => [xs + wing / 2 + 4 + a, y + b] as P), 0.6, overlap - L + t), '#26292d'))
      parts.push(...bolt(xs + wing / 2 + 4, y, overlap - L + t, 'z', 1))
    }
    return merge(parts)
  })
}

/**
 * Guardarraíl de cabecera: `side` = hacia qué lado del pórtico queda (-1 el de la izquierda, +1 el de la
 * derecha); `gapMm` = separación del par espalda con espalda (null = fila simple: el de 1000).
 */
export function guardrailGeometry(depthMm: number, gapMm: number | null, side: 1 | -1, color: string) {
  return cached(store, `guard-${depthMm}-${gapMm ?? 's'}-${side}-${color}`, () => {
    const { height: H, railHeight: RH, offset } = VISUAL.guardrail
    const x = (v: number) => side * (offset + v)
    const pt = (v: number, z: number): P => [x(v), z]
    const T = 6, sheet = 2.5
    // a lo ancho (v, desde el pórtico hacia afuera): pestaña al piso, poste con su base y la baranda
    const tab = [0, 55], base = [60, 205], post = [72, 192], cap = [55, 210], rail = [212, 264], lip = 20
    const sections: [number, number][] = gapMm === null ? [[0, -depthMm]] : [[0, -depthMm], [-depthMm - gapMm, -2 * depthMm - gapMm]]
    const L = gapMm === null ? depthMm : 2 * depthMm + gapMm
    const parts: THREE.BufferGeometry[] = []
    for (const [z0, z1] of sections) {
      for (const [ze, dir] of [[z0, -1], [z1, 1]] as const) {
        // dir: hacia adentro del pórtico
        parts.push(paint(rise([pt(base[0], ze), pt(base[1], ze), pt(base[1], ze + dir * 90), pt(base[0], ze + dir * 90)], T), color))
        parts.push(paint(rise([pt(tab[0], ze), pt(tab[1], ze), pt(tab[1], ze + dir * 125), pt(tab[0], ze + dir * 125)], T), color))
        for (const k of [21, 104]) parts.push(...anchor(x((tab[0] + tab[1]) / 2), ze + dir * k, T))
        // el poste: un tramo de columna (C abierta hacia el medio), sobre su base
        parts.push(paint(rise(sheetOutline([pt(post[0], ze + dir * 75), pt(post[0], ze), pt(post[1], ze), pt(post[1], ze + dir * 75)], sheet), H - T, T), color))
        // la punta en V hacia afuera del pórtico, envolviendo el poste
        const mid = (cap[0] + cap[1]) / 2
        parts.push(paint(rise(sheetOutline([pt(cap[0], ze + dir * 60), pt(cap[0], ze), pt(mid, ze - dir * 80), pt(cap[1], ze), pt(cap[1], ze + dir * 60)], 3), H), color))
        // los dos bulones de la baranda a este poste
        for (const y of [197, 251]) parts.push(...bolt(x(rail[0]), y, ze + dir * 37, 'x', side))
      }
    }
    // la baranda: una C de 150, con el alma contra los postes y las pestañas de 20 hacia adentro
    const railChain: P[] = [[rail[1], H - RH + lip], [rail[1], H - RH], [rail[0], H - RH], [rail[0], H], [rail[1], H], [rail[1], H - lip]]
    const outline = sheetOutline(railChain, sheet)
    const shape = new THREE.Shape(outline.map(([v, y]) => new THREE.Vector2(m(x(v)), m(y))))
    const rg = new THREE.ExtrudeGeometry(shape, { depth: m(L), bevelEnabled: false, curveSegments: 1 })
    rg.deleteAttribute('uv')
    rg.translate(0, 0, -m(L))
    parts.push(paint(toCreasedNormals(rg, (35 * Math.PI) / 180), color))
    // el de 2300: un apoyo en el medio, debajo de la baranda, con su base y dos pestañas
    if (gapMm !== null) {
      const zc = -depthMm - gapMm / 2
      parts.push(paint(rise(sheetOutline([pt(rail[0] + 4, zc + 45), pt(rail[1] - 4, zc + 45), pt(rail[1] - 4, zc - 45), pt(rail[0] + 4, zc - 45)], sheet), H - RH - T, T), color))
      parts.push(paint(rise([pt(rail[0] - 5, zc - 95), pt(rail[1], zc - 95), pt(rail[1], zc + 95), pt(rail[0] - 5, zc + 95)], T), color))
      for (const s of [-1, 1]) {
        parts.push(paint(rise([pt(130, zc + s * 47), pt(rail[0] - 5, zc + s * 47), pt(rail[0] - 5, zc + s * 95), pt(130, zc + s * 95)], T), color))
        parts.push(...anchor(x(165), zc + s * 71, T), ...anchor(x(rail[1] - 25), zc + s * 71, T))
      }
    }
    return merge(parts)
  })
}
