/**
 * RIENDAS del pórtico, según el plano «RIENDAS 90 - 110 - 130» de Sistemas de Carga:
 *  - cada rienda es una U de chapa de 30 de ala: 28 de ancho para la T-90, 40 para la T-110 y 50
 *    para la T-130 (chapa 18, 16 y 14), con un agujero de Ø10 a 15 mm de cada punta;
 *  - entra por atrás de la columna, en el cuello (la parte angosta), y se abulona con un bulón
 *    BYT de 5/16" que atraviesa la columna de lado a lado;
 *  - en cada bulón van dos riendas, una contra cada pared (la horizontal y la diagonal, o dos
 *    diagonales); donde llega una sola, el otro lado lo llena un «tubito» separador de 28, 38 o
 *    48 mm. Por eso las riendas se van alternando de lado.
 *  - cómo se reparten (zigzag de 525, doble horizontal en el medio desde 5025): ver shared/rack/bracingPlan.ts.
 * Ejes del pórtico: x = 0 en el eje de las columnas, z = 0 la cara de la columna de adelante, y arriba.
 */
import * as THREE from 'three'
import { BRACE, bracingPlan } from '../../../shared/rack/bracingPlan'
import { VISUAL } from '../../../shared/rack/technicalSpecs'
import type { UprightProfile } from '../../../shared/rack/types'
import { m } from '../materials'
import { sheetOutline, type P } from './beams'
import { cached, hexNut, merge } from './utils'

/** Medidas de la rienda y su bulón según la columna (mm). */
function spec(profile: UprightProfile) {
  const w = profile.faceWidth / 2
  // el cuello de la columna: 15 mm más angosto por lado que el frente
  const neck = w - 15
  const inside = neck - profile.thickness
  // ancho de la U por columna (plano): 28 / 40 / 50; nunca más que la mitad de adentro del cuello
  const nominal = profile.faceWidth <= 95 ? 28 : profile.faceWidth <= 115 ? 40 : 50
  const width = Math.min(nominal, inside - 0.5)
  const t = profile.faceWidth <= 95 ? 1.25 : profile.faceWidth <= 115 ? 1.6 : 2
  // el bulón va a 49 mm de cada cara del pórtico (plano «Riendas de pórticos»: 902 entre bulones con 1000 de fondo)
  const zBolt = BRACE.boltFromFace
  return { neck, inside, width, t, zBolt, flange: 30, tube: width, boltR: 4 }
}

interface Bar { za: number; ya: number; zb: number; yb: number; side: 1 | -1 }

/** Las riendas del pórtico (mm) y los bulones donde se juntan. */
function layout(profile: UprightProfile, heightMm: number, depthMm: number, diagonals?: number, horizontals = 2) {
  const H = VISUAL.holes, s = spec(profile)
  // cada unión en una fila de agujeros
  const snap = (y: number) => H.startAt + Math.round((y - H.startAt) / H.pitch) * H.pitch
  const y0 = H.startAt
  const y1 = Math.max(y0 + H.pitch, snap(heightMm - 150) > heightMm - 100 ? snap(heightMm - 150) - H.pitch : snap(heightMm - 150))
  const zF = -s.zBolt, zB = -(depthMm - s.zBolt)
  const bars: Bar[] = []
  let side: 1 | -1 = 1
  const push = (za: number, ya: number, zb: number, yb: number) => { bars.push({ za, ya, zb, yb, side }); side = side === 1 ? -1 : 1 }
  const plan = bracingPlan(heightMm)
  if ((diagonals ?? plan.diagonals.length) === plan.diagonals.length && horizontals === plan.horizontals.length) {
    // las del plano: de abajo hacia arriba, cada horizontal con el zigzag de su tramo (cada una contra la otra pared que la anterior)
    const hs = [...plan.horizontals]
    for (const d of plan.diagonals) {
      while (hs.length && hs[0] <= d.from) { const y = hs.shift()!; push(zF, y, zB, y) }
      d.startBack ? push(zB, d.from, zF, d.to) : push(zF, d.from, zB, d.to)
    }
    for (const y of hs) push(zF, y, zB, y)
  } else {
    // las que se le pusieron a mano: repartidas parejo entre la de abajo y la de arriba
    const n = diagonals ?? plan.diagonals.length
    const ys = Array.from({ length: n + 1 }, (_, i) => snap(y0 + ((y1 - y0) * i) / Math.max(1, n)))
    const hy = horizontals <= 0 ? [] : horizontals === 1 ? [y0] : Array.from({ length: horizontals }, (_, i) => snap(y0 + ((y1 - y0) * i) / (horizontals - 1)))
    if (hy.length) push(zF, hy[0], zB, hy[0])
    for (let i = 0; i < n; i++) i % 2 === 0 ? push(zF, ys[i], zB, ys[i + 1]) : push(zB, ys[i], zF, ys[i + 1])
    for (const y of hy.slice(1)) push(zF, y, zB, y)
  }
  // los bulones: uno por cada punta de rienda (las que coinciden comparten el bulón)
  const nodes = new Map<string, { z: number; y: number; sides: Set<number> }>()
  for (const b of bars) for (const [z, y] of [[b.za, b.ya], [b.zb, b.yb]]) {
    const k = `${z}:${y}`
    const nd = nodes.get(k) ?? { z, y, sides: new Set<number>() }
    nd.sides.add(b.side); nodes.set(k, nd)
  }
  return { s, bars, nodes: [...nodes.values()] }
}

/** El corte en U de la rienda (mm; u = x, v = perpendicular a la rienda en el plano del pórtico), abierta hacia -v. */
function uSection(width: number, flange: number, t: number, detailed: boolean): P[] {
  const a = width / 2, h = flange / 2
  const chain: P[] = [[a, -h], [a, h], [-a, h], [-a, -h]]
  if (detailed) return sheetOutline(chain, t)
  // liviana: sin radios
  return [[a, -h], [a, h], [-a, h], [-a, -h], [-a + t, -h], [-a + t, h - t], [a - t, h - t], [a - t, -h]]
}

const store = new Map<string, THREE.BufferGeometry>()
const keyOf = (p: UprightProfile, h: number, d: number, dg?: number, hz = 2) => `${p.id}:${p.faceWidth}x${p.depth}x${p.thickness}-${h}-${d}-${dg ?? 'a'}-${hz}`

/** Las riendas del pórtico (en metros). detailed = con los dobleces redondeados (en el módulo). */
export function riendasGeometry(profile: UprightProfile, heightMm: number, depthMm: number, diagonals?: number, horizontals = 2, detailed = false) {
  return cached(store, `riendas-${detailed ? 'd' : 'l'}-${keyOf(profile, heightMm, depthMm, diagonals, horizontals)}`, () => {
    const { s, bars } = layout(profile, heightMm, depthMm, diagonals, horizontals)
    const outline = uSection(s.width, s.flange, s.t, detailed)
    const shape = new THREE.Shape(outline.map(([u, v]) => new THREE.Vector2(m(u), m(v))))
    const parts: THREE.BufferGeometry[] = bars.map((b) => {
      const dz = b.zb - b.za, dy = b.yb - b.ya
      const len = Math.hypot(dz, dy)
      // la rienda pasa 15 mm más allá de cada bulón (el agujero está a 15 de la punta)
      const g = new THREE.ExtrudeGeometry(shape, { depth: m(len + 30), bevelEnabled: false, curveSegments: 1 })
      g.translate(0, 0, -m(15))
      // la U queda con x = u, «arriba» = v; se gira para que el largo (z de la forma) vaya de a hacia b
      // (base derecha: x × arriba = largo; si «arriba» queda para abajo, se gira media vuelta sobre el largo y la U abre hacia abajo)
      const dir = new THREE.Vector3(0, dy, dz).normalize()
      const flip = dz < 0 ? -1 : 1
      const up = new THREE.Vector3(0, dz, -dy).normalize().multiplyScalar(flip)
      const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(flip, 0, 0), up, dir)
      g.applyMatrix4(basis)
      // contra una pared del cuello u otra
      const x = b.side * (s.inside - s.width / 2 - 0.2)
      g.translate(m(x), m(b.ya), m(b.za))
      return g
    })
    if (!parts.length) parts.push(new THREE.BoxGeometry(0.001, 0.001, 0.001).translate(0, -1, 0))
    return merge(parts)
  })
}

/** Los bulones BYT de 5/16" de cada unión (cabeza, tuerca y la varilla) y los tubitos separadores. */
export function riendasBoltsGeometry(profile: UprightProfile, heightMm: number, depthMm: number, diagonals?: number, horizontals = 2) {
  return cached(store, `bulones-${keyOf(profile, heightMm, depthMm, diagonals, horizontals)}`, () => {
    const { s, nodes } = layout(profile, heightMm, depthMm, diagonals, horizontals)
    const parts: THREE.BufferGeometry[] = []
    const outer = s.neck + 0.5
    for (const nd of nodes) {
      const z = m(nd.z), y = m(nd.y)
      // varilla de lado a lado, cabeza hexagonal de un lado y tuerca del otro
      const rod = new THREE.CylinderGeometry(m(s.boltR), m(s.boltR), m(2 * outer + 14), 8)
      rod.rotateZ(Math.PI / 2); rod.translate(0, y, z); parts.push(rod)
      const head = hexNut([0, 0, 0], m(7.3), m(5.5)); head.rotateZ(Math.PI / 2); head.translate(-m(outer + 2.75), y, z); parts.push(head)
      const nut = hexNut([0, 0, 0], m(7.3), m(6.5)); nut.rotateZ(Math.PI / 2); nut.translate(m(outer + 3.25), y, z); parts.push(nut)
      // si llega una sola rienda, el tubito separador ocupa el otro lado
      for (const side of [1, -1]) if (!nd.sides.has(side)) {
        const tube = new THREE.CylinderGeometry(m(6), m(6), m(s.tube), 14)
        tube.rotateZ(Math.PI / 2); tube.translate(m(side * (s.inside - s.width / 2 - 0.2)), y, z); parts.push(tube)
      }
    }
    if (!parts.length) parts.push(new THREE.BoxGeometry(0.001, 0.001, 0.001).translate(0, -1, 0))
    return merge(parts)
  })
}
