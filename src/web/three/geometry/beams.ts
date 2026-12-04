/**
 * Las vigas de Sistemas de Carga, con el corte de la chapa doblada (dobleces con radio):
 *  - cajón conformada: dos C metidas una en la otra (arriba y abajo se ve el escalón donde se solapan);
 *  - sigma: perfil abierto hacia adentro del rack, con las pestañas de 16 y el alma entrada en diagonal hacia el pasillo;
 *  - Z: arriba, del lado del pasillo, sube a la altura final y adentro baja un escalón donde apoya la tablilla.
 * La pieza mide 1 m sobre X (se escala al largo real), centrada; +Z es el lado del pasillo.
 * (Medidas de la Z provisorias hasta tener el plano.)
 */
import * as THREE from 'three'
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ZETA_STEP } from '../../../shared/rack/technicalSpecs'
import type { BeamProfile } from '../../../shared/rack/types'
import { m } from '../materials'
import { cached } from './utils'

export type P = [number, number]
const SEG_ARC = 4

/** Redondea las esquinas de una polilínea abierta con un radio. */
function fillet(pts: P[], r: number): P[] {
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
    const steps = Math.max(2, Math.ceil((Math.abs(turn) / (Math.PI / 2)) * SEG_ARC))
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
export function sheetOutline(chain: P[], t: number, innerR = t): P[] {
  const mid = fillet(offset(chain, t / 2), innerR + t / 2)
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

/** Los cortes de chapa de cada tipo (mm; u = hacia el pasillo, v = arriba; centrados). Cada cadena es la cara de afuera y el espesor va a su izquierda (hacia adentro). */
function sections(beam: BeamProfile): { chain: P[]; t: number; r?: number }[] {
  const h = beam.height / 2, d = beam.depth / 2
  if (beam.kind === 'sigma') {
    // plano «Vigas sigma»: pestañas de 16 adentro; afuera (pasillo) el alma entra 14 en diagonal (18°) a lo largo
    // de 43 desde cada ala, y en el medio queda derecha (14 en la de 100, 44 en la de 130, 73 en la de 159)
    const t = 2, lip = 16, inset = 14, slope = 43
    return [{ t, r: 3.5, chain: ([[-d, h - lip], [-d, h], [d, h], [d - inset, h - slope], [d - inset, -h + slope], [d, -h], [-d, -h], [-d, -h + lip]] as P[]).reverse() }]
  }
  if (beam.kind === 'zeta') {
    const t = 2, top = 15, lip = 10
    return [{ t, chain: [[-d, -h + lip], [-d, -h], [d, -h], [d, h], [d - top, h], [d - top, h - ZETA_STEP], [-d, h - ZETA_STEP], [-d, h - ZETA_STEP - lip]] }]
  }
  // cajón: la C de afuera (abierta hacia adentro del rack) y la de adentro (abierta hacia el pasillo) metida en la otra
  const t = 1.5, over = 8
  return [
    { t, chain: ([[-d + over, h], [d, h], [d, -h], [-d + over, -h]] as P[]).reverse() },
    { t, chain: [[d - over, h - t], [-d, h - t], [-d, -h + t], [d - over, -h + t]] },
  ]
}

const store = new Map<string, THREE.BufferGeometry>()

/**
 * La viga del tipo que sea (1 m sobre X). back = la de atrás del módulo: espejada, así el lado de
 * adentro del rack (donde abre la sigma o está el escalón de la Z) mira hacia el frente.
 */
export function kindBeamGeometry(beam: BeamProfile, back = false): THREE.BufferGeometry {
  return cached(store, `kbeam-${beam.kind}-${beam.height}x${beam.depth}-${back ? 'b' : 'f'}`, () => {
    const parts = sections(beam).map(({ chain, t, r }) => {
      const outline = sheetOutline(chain, t, r ?? t)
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

/** Dónde apoya la tablilla sobre esta viga: mm por debajo de la cara de arriba (la Z la lleva metida en el escalón). */
export const slatDrop = (beam: BeamProfile) => (beam.kind === 'zeta' ? ZETA_STEP : 0)
