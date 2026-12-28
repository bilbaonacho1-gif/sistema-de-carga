/**
 * Las vigas de Sistemas de Carga, con el corte de la chapa doblada (dobleces con radio):
 *  - cajón conformada: dos C de 28 espalda con espalda (56 de ancho), con las pestañas de 12 juntas en el medio,
 *    una canaleta redonda en cada ala y dos nervios en cada costado;
 *  - sigma: perfil abierto hacia adentro del rack, con las pestañas de 16 y el alma entrada en diagonal hacia el pasillo;
 *  - Z: abajo un ala con pestaña adentro, el alma en diagonal, arriba el ala de la tablilla y el ángulo que sube del lado del pasillo.
 * La pieza mide 1 m sobre X (se escala al largo real), centrada; +Z es el lado del pasillo.
 */
import * as THREE from 'three'
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ZETA_BODY } from '../../../shared/rack/technicalSpecs'
import type { BeamProfile } from '../../../shared/rack/types'
import { m } from '../materials'
import { cached } from './utils'

export type P = [number, number]
const SEG_ARC = 4

/** Redondea las esquinas de una polilínea abierta con un radio. */
function fillet(pts: P[], r: number, light = false): P[] {
  const out: P[] = [pts[0]]
  for (let i = 1; i < pts.length - 1; i++) {
    const [p0, p, p1] = [pts[i - 1], pts[i], pts[i + 1]]
    const l1 = Math.hypot(p[0] - p0[0], p[1] - p0[1]), l2 = Math.hypot(p1[0] - p[0], p1[1] - p[1])
    const d1: P = [(p[0] - p0[0]) / l1, (p[1] - p0[1]) / l1], d2: P = [(p1[0] - p[0]) / l2, (p1[1] - p[1]) / l2]
    const cross = d1[0] * d2[1] - d1[1] * d2[0]
    const turn = Math.atan2(cross, d1[0] * d2[0] + d1[1] * d2[1])
    if (Math.abs(turn) < 1e-4) { out.push(p); continue }
    const cut = Math.min(r * Math.tan(Math.abs(turn) / 2), l1 * 0.49, l2 * 0.49)
    const rr = cut / Math.tan(Math.abs(turn) / 2)
    const t1: P = [p[0] - d1[0] * cut, p[1] - d1[1] * cut]
    const side = cross > 0 ? 1 : -1
    const c: P = [t1[0] - d1[1] * rr * side, t1[1] + d1[0] * rr * side]
    const a0 = Math.atan2(t1[1] - c[1], t1[0] - c[0])
    const steps = light ? 1 : Math.max(2, Math.ceil((Math.abs(turn) / (Math.PI / 2)) * SEG_ARC))
    for (let k = 0; k <= steps; k++) { const a = a0 + (turn * k) / steps; out.push([c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr]) }
  }
  out.push(pts[pts.length - 1])
  return out
}

/** Corre una polilínea abierta hacia su izquierda (dist > 0), con esquinas a inglete. */
function offset(pts: P[], dist: number): P[] {
  const nrm = (a: P, b: P): P => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l] }
  return pts.map((p, i) => {
    let n: P
    if (i === 0) n = nrm(pts[0], pts[1])
    else if (i === pts.length - 1) n = nrm(pts[i - 1], pts[i])
    else {
      const na = nrm(pts[i - 1], p), nb = nrm(p, pts[i + 1])
      const s: P = [na[0] + nb[0], na[1] + nb[1]]
      const k = Math.max(0.2, s[0] * na[0] + s[1] * na[1])
      n = [s[0] / k, s[1] / k]
    }
    return [p[0] + n[0] * dist, p[1] + n[1] * dist]
  })
}

/** El contorno cerrado de una chapa doblada: `chain` es una cara de la chapa (mm) y el espesor va a su izquierda. */
export function sheetOutline(chain: P[], t: number, innerR = t, light = false): P[] {
  const mid = fillet(offset(chain, t / 2), innerR + t / 2, light)
  return [...offset(mid, t / 2), ...offset(mid, -t / 2).reverse()]
}

/** Extruye un contorno (u = z, v = y, en mm) a lo largo de 1 m sobre X, centrado. */
function extrude(outline: P[]): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([u, v]) => new THREE.Vector2(m(u), m(v))))
  const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 1 })
  g.rotateY(-Math.PI / 2)
  g.translate(0.5, 0, 0)
  return g
}

/** Sólo la cara de afuera de la chapa (la de `chain`), a lo largo de 1 m sobre X: para la viga cajón, que es cerrada y por dentro no se ve. */
function skin(chain: P[], t: number, r: number): THREE.BufferGeometry {
  const line = offset(fillet(offset(chain, t / 2), r + t / 2, true), -t / 2), pos: number[] = []
  for (let i = 0; i < line.length - 1; i++) {
    const [z0, y0] = line[i].map(m), [z1, y1] = line[i + 1].map(m)
    // la chapa queda a la izquierda del recorrido: la cara mira a la derecha
    pos.push(-0.5, y0, z0, 0.5, y1, z1, -0.5, y1, z1, -0.5, y0, z0, 0.5, y0, z0, 0.5, y1, z1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}

/** Los cortes de chapa de cada tipo (mm; u = hacia el pasillo, v = arriba; centrados). Cada cadena es la cara de afuera y el espesor va a su izquierda (hacia adentro). */
function sections(beam: BeamProfile, light = false): { chain: P[]; t: number; r?: number }[] {
  const h = beam.height / 2, d = beam.depth / 2
  if (beam.kind === 'sigma') {
    // plano «Vigas sigma»: pestañas de 16 adentro; afuera (pasillo) el alma entra 14 en diagonal (18°) a lo largo
    // de 43 desde cada ala, y en el medio queda derecha (14 en la de 100, 44 en la de 130, 73 en la de 159)
    const t = 2, lip = 16, inset = 14, slope = 43
    return [{ t, r: 3.5, chain: ([[-d, h - lip], [-d, h], [d, h], [d - inset, h - slope], [d - inset, -h + slope], [d, -h], [-d, -h], [-d, -h + lip]] as P[]).reverse() }]
  }
  if (beam.kind === 'zeta') {
    // plano «Vigas zetas»: ala de abajo de 30 con pestaña de 10 adentro, el alma en diagonal hasta arriba
    // del lado de adentro, el ala de la tablilla a 68 y el ángulo que sube del lado del pasillo (28 o 15)
    const t = 2, lip = 10
    return [{ t, r: 3, chain: [[-d, -h + lip], [-d, -h], [d, -h], [-d, -h + ZETA_BODY], [d, -h + ZETA_BODY], [d, h]] }]
  }
  // cajón (plano «Vigas cajón conformadas»): dos C de 28, espalda con espalda, con las pestañas de 12 juntas en el medio;
  // en cada ala una canaleta redonda centrada a 14 del costado y en cada costado dos nervios a 17,5 del medio
  const t = 1.5, lipLen = 12, g = 0.05, gr = 5.5, rib = { at: 17.5, deep: 2.5, half: 8, flat: 3 }
  const groove = (cx: number, y: number, dir: 1 | -1, from: number): P[] => {
    // de un lado al otro de la canaleta, en el sentido en que se recorre el ala (from = signo del avance en x)
    const pts: P[] = []
    const n = light ? 4 : 8
    for (let k = 0; k <= n; k++) { const a = (Math.PI * k) / n; pts.push([cx - from * gr * Math.cos(a), y - dir * gr * Math.sin(a)]) }
    return pts
  }
  const ribs = (x: number, inward: 1 | -1): P[] => [rib.at, -rib.at].flatMap((yc): P[] => [
    [x, yc + rib.half], [x + inward * rib.deep, yc + rib.flat], [x + inward * rib.deep, yc - rib.flat], [x, yc - rib.half],
  ])
  // la mitad de un lado (s = -1 la de adentro, +1 la del pasillo), recorrida con la chapa siempre a la izquierda
  const half = (s: 1 | -1): P[] => {
    const xc = s * (d / 2)
    const chain: P[] = [
      [s * g, h - lipLen], [s * g, h],
      ...groove(xc, h, 1, s),
      [s * d, h],
      ...ribs(s * d, (-s) as 1 | -1),
      [s * d, -h],
      ...groove(xc, -h, -1, (-s) as 1 | -1),
      [s * g, -h], [s * g, -h + lipLen],
    ]
    return s === -1 ? chain : chain.reverse()
  }
  return [{ t, r: 1.5, chain: half(-1) }, { t, r: 1.5, chain: half(1) }]
}

const store = new Map<string, THREE.BufferGeometry>()

/**
 * La viga del tipo que sea (1 m sobre X). back = la de atrás del módulo: espejada, así el lado de
 * adentro del rack (donde abre la sigma o está el escalón de la Z) mira hacia el frente.
 * light = la del depósito: los dobleces en menos pasos y, en la cajón, sin el lado de adentro.
 */
export function kindBeamGeometry(beam: BeamProfile, back = false, light = false): THREE.BufferGeometry {
  return cached(store, `kbeam-${beam.kind}-${beam.height}x${beam.depth}-${back ? 'b' : 'f'}${light ? 'l' : ''}`, () => {
    const parts = sections(beam, light).map(({ chain, t, r }) => {
      if (light && beam.kind === 'cajon') return mergeVertices(skin(chain, t, r ?? t), 1e-6)
      const outline = sheetOutline(chain, t, r ?? t, light)
      const g = extrude(outline)
      g.deleteAttribute('uv')
      return mergeVertices(g, 1e-6)
    })
    let g = mergeGeometries(parts, false)!
    g = toCreasedNormals(g, (35 * Math.PI) / 180)
    if (back) {
      g.scale(1, 1, -1)
      // al espejar se dan vuelta las caras: se invierte el orden de cada triángulo
      const pos = g.getAttribute('position') as THREE.BufferAttribute, nor = g.getAttribute('normal') as THREE.BufferAttribute
      for (let i = 0; i < pos.count; i += 3) {
        for (const a of [pos, nor]) {
          const x = a.getX(i + 1), y = a.getY(i + 1), z = a.getZ(i + 1)
          a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2))
          a.setXYZ(i + 2, x, y, z)
        }
      }
    }
    g.computeBoundingSphere()
    return g
  })
}

/** Dónde apoya la tablilla sobre esta viga: mm por debajo de la cara de arriba (la Z la lleva metida, sobre el ala del cuerpo). */
export const slatDrop = (beam: BeamProfile) => (beam.kind === 'zeta' ? Math.max(0, beam.height - ZETA_BODY - 2) : 0)
