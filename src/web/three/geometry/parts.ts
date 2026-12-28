/**
 * Geometría de las piezas (en metros), con las proporciones de rack_selectivo.blend.
 * Ejes: X a lo largo de la fila, Y arriba, Z hacia el pasillo (cara frontal en z = 0).
 */
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { VISUAL } from '../../../shared/rack/technicalSpecs'
import type { BeamProfile, PalletType, UprightProfile, ClawKind } from '../../../shared/rack/types'
import { clawTope, clawDouble } from '../../../shared/rack/types'
import { COLORS, m } from '../materials'
import { riendasGeometry } from './bracing'
import { protectorU, protectorV } from './protectors'
import { customBeamGeometry } from './custom'
import { sheetOutline } from './beams'
import { box, cached, hexNut, merge, paint } from './utils'

const store = new Map<string, THREE.BufferGeometry>()

/* ---------- Bastidor: las riendas (horizontales y diagonales en zigzag), ver bracing.ts ---------- */
export function bracingGeometry(profile: UprightProfile, heightMm: number, depthMm: number, diagonals?: number, horizontals = 2, nodes?: number[]) {
  return riendasGeometry(profile, heightMm, depthMm, diagonals, horizontals, false, nodes)
}

/* ---------- Base de la columna (planos «BASES 90 - 110 - 130» y «UNION BASE PATA») ---------- */
/**
 * Una chapa en L: la placa del piso (60 mm más ancha que la columna × 95 de fondo, con dos agujeros
 * de Ø18 para las brocas, a 20 del costado y 41 del fondo) y, adelante, la pestaña trapezoidal de 60 mm
 * de alto (abajo, el ancho de la placa; arriba, el de la columna) con dos ranuras de 10 × 20 por donde
 * se abulona la columna (2 bulones de 3/8" × 3/4"). La columna apoya en la placa con su cara frontal
 * contra la pestaña.
 */
export function basePlateGeometry(profile: UprightProfile) {
  return cached(store, `plate2-${profile.id}:${profile.faceWidth}x${profile.depth}x${profile.thickness}`, () => {
    const W = profile.faceWidth, Wb = W + 60, t = VISUAL.basePlate.thickness
    const deep = 95, flangeH = 60, slotGap = W - 49
    const mm = (v: number) => m(v)
    const parts: THREE.BufferGeometry[] = []
    // placa del piso (con los dos agujeros de las brocas)
    const floor = new THREE.Shape([new THREE.Vector2(-Wb / 2, -(deep - t)), new THREE.Vector2(Wb / 2, -(deep - t)), new THREE.Vector2(Wb / 2, t), new THREE.Vector2(-Wb / 2, t)].map((p) => new THREE.Vector2(mm(p.x), mm(p.y))))
    const anchorZ = -(deep - t) + 41
    for (const sx of [-1, 1]) floor.holes.push(new THREE.Path(Array.from({ length: 16 }, (_, k) => { const a = (k / 16) * Math.PI * 2; return new THREE.Vector2(mm(sx * (Wb / 2 - 20) + 9 * Math.cos(a)), mm(anchorZ + 9 * Math.sin(a))) })))
    const fg = new THREE.ExtrudeGeometry(floor, { depth: mm(t), bevelEnabled: false, curveSegments: 1 })
    // la forma se armó en x–z: se acuesta (el y de la forma queda como z, y el espesor hacia abajo; se sube t)
    fg.rotateX(Math.PI / 2); fg.translate(0, mm(t), 0)
    parts.push(paint(fg, COLORS.red))
    // pestaña de adelante: trapecio con las dos ranuras de los bulones
    const tz = new THREE.Shape([new THREE.Vector2(-Wb / 2, 0), new THREE.Vector2(Wb / 2, 0), new THREE.Vector2(W / 2, flangeH), new THREE.Vector2(-W / 2, flangeH)].map((p) => new THREE.Vector2(mm(p.x), mm(p.y))))
    for (const sx of [-1, 1]) {
      const cx = sx * slotGap / 2, r = 5, y0 = flangeH - 10 - 20 + r, y1 = flangeH - 10 - r
      const pts: THREE.Vector2[] = []
      for (let k = 0; k <= 8; k++) { const a = Math.PI + (k / 8) * Math.PI; pts.push(new THREE.Vector2(mm(cx + r * Math.cos(a)), mm(y0 + r * Math.sin(a)))) }
      for (let k = 0; k <= 8; k++) { const a = (k / 8) * Math.PI; pts.push(new THREE.Vector2(mm(cx + r * Math.cos(a)), mm(y1 + r * Math.sin(a)))) }
      tz.holes.push(new THREE.Path(pts))
    }
    const fl = new THREE.ExtrudeGeometry(tz, { depth: mm(t), bevelEnabled: false, curveSegments: 1 })
    parts.push(paint(fl, COLORS.red))
    // los dos bulones que toman la columna (cabeza adelante, en las ranuras)
    for (const sx of [-1, 1]) {
      const p: [number, number, number] = [mm(sx * slotGap / 2), mm(flangeH - 10 - 10), mm(t + 3)]
      // adelante, arandela plana de 3/8" y la cabeza del bulón (la arandela cuadrada va del lado de adentro)
      const washer = new THREE.CylinderGeometry(mm(10), mm(10), mm(1.5), 16); washer.rotateX(Math.PI / 2); washer.translate(p[0], p[1], mm(t + 0.75))
      parts.push(paint(washer, COLORS.galvanized))
      parts.push(paint(hexNut(p, mm(8), mm(6), 'z'), COLORS.galvanized))
      parts.push(paint(box([p[0], p[1], -mm(profile.thickness) - mm(0.8)], [mm(18), mm(18), mm(1.6)]), COLORS.galvanized))
    }
    // las brocas al piso: arandela y cabeza
    for (const sx of [-1, 1]) {
      const p: [number, number, number] = [mm(sx * (Wb / 2 - 20)), mm(t + 4), mm(anchorZ)]
      parts.push(paint(hexNut([p[0], mm(t + 0.8), p[2]], mm(14), mm(1.6)), COLORS.galvanized))
      parts.push(paint(hexNut(p, mm(9), mm(7)), COLORS.galvanized))
    }
    return merge(parts)
  })
}

/* ---------- Protector de columna: en ángulo (punta en V), en U envolvente o poste de tubo ---------- */
export function protectorGeometry(profile: UprightProfile, type: 'angulo' | 'u' | 'poste' | 'bajo' = 'angulo', color: string = COLORS.red) {
  return cached(store, `prot2-${type}-${color}-${profile.id}:${profile.faceWidth}x${profile.depth}x${profile.thickness}`, () => {
    // los de los planos de Sistemas de Carga
    if (type === 'angulo') return protectorV(profile, color)
    if (type === 'u') return protectorU(profile, color)
    const parts: THREE.BufferGeometry[] = []
    if (type === 'poste') {
      // poste de tubo cuadrado delante de la columna, con su placa abulonada al piso
      const side = m(VISUAL.post.side), h = m(VISUAL.post.height), plate = m(VISUAL.post.plate), z = side / 2 + 0.03
      parts.push(paint(box([0, h / 2, z], [side, h, side]), color))
      parts.push(paint(box([0, 0.004, z], [plate, 0.008, plate]), color))
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(paint(hexNut([sx * (plate / 2 - 0.02), 0.012, z + sz * (plate / 2 - 0.02)], 0.008, 0.008), COLORS.galvanized))
      return merge(parts)
    }
    // el bajo: petiso y con la punta chata (seis caras)
    const h = m(VISUAL.lowProtector.height)
    const e = 0.005
    const xs = m(profile.faceWidth) / 2 + 0.045
    const zBack = -(m(profile.depth) + 0.005)
    const zFold = 0.03
    const zTip = 0.095

    const sheet = (x1: number, z1: number, x2: number, z2: number) => {
      const len = Math.hypot(x2 - x1, z2 - z1) + e
      const ang = Math.atan2(z2 - z1, x2 - x1)
      return box([(x1 + x2) / 2, h / 2, (z1 + z2) / 2], [len, h, e], new THREE.Euler(0, -ang, 0))
    }
    for (const s of [-1, 1]) {
      parts.push(paint(sheet(s * xs, zBack, s * xs, zFold), color))      // costado
      parts.push(paint(sheet(s * xs, zFold, s * xs * 0.45, zTip * 0.85), color))   // cara inclinada
      const xf = s * (xs + 0.032)
      parts.push(paint(box([xf, 0.004, zBack + 0.03], [0.064, 0.008, 0.06]), color))   // pestaña
      for (const z of [zBack + 0.015, zBack + 0.045])
        parts.push(paint(hexNut([xf + s * 0.006, 0.012, z], 0.008, 0.008), COLORS.galvanized))
    }
    parts.push(paint(sheet(-xs * 0.45, zTip * 0.85, xs * 0.45, zTip * 0.85), color))   // punta chata
    return merge(parts)
  })
}

/* ---------- Viga caja: largo 1 m sobre X (se escala al largo real) ---------- */
export function beamGeometry(beam: BeamProfile) {
  if (beam.shape) return customBeamGeometry(beam.shape)
  return cached(store, `beam-${beam.id}:${beam.height}x${beam.depth}`, () => {
    const g = new RoundedBoxGeometry(1, m(beam.height), m(beam.depth), 2, 0.006)
    return g
  })
}

/**
 * Conector (escuadra soldada a la punta de la viga). side = +1 extremo derecho, -1 izquierdo.
 * Origen: cara interna de la columna, a la cota superior de la viga.
 *  - ala frontal: apoya sobre la cara de la columna y tapa la columna de ranuras (ganchos)
 *  - ala lateral: corre por el costado de la columna; ahí se suelda la viga
 */
/**
 * Dónde queda la garra respecto de la viga (mm, desde el tope de la viga): centrada, con el mismo sobrante
 * arriba y abajo (Gabi: «descentrada sólo si es tope»; la tope va corrida dos ranuras para arriba y sube
 * desde la viga). Las uñas no van a una distancia fija del tope de la garra: caen en las filas de la matriz
 * de la columna (cada 75, ≡ 46 con la viga a un múltiplo de 75) que quedan dentro de la garra.
 */
function clawFrame(beamHeight: number, claw: ClawKind) {
  // la doble son dos garras, una arriba de la otra: el doble de alto y de uñas
  const H = VISUAL.connectorHeight * (clawDouble(claw) ? 2 : 1)
  const top = (H - beamHeight) / 2 + (clawTope(claw) ? 150 : 0), bottom = top - H
  // filas de ranuras (y ≡ 46 mod 75) con lugar para la uña y su ventana: la ranura baja 15 y la ventana sube 8
  const hooks: number[] = []
  for (let y = 46 + 75 * Math.ceil((bottom - 46) / 75); y <= top; y += 75) if (y - 15 >= bottom + 4 && y + 8 <= top - 4) hooks.push(y)
  return { H, top, bottom, hooks: hooks.reverse() }
}

export function connectorGeometry(side: 1 | -1, profile: UprightProfile, beam: BeamProfile, color: string = COLORS.red, claw: ClawKind = 'normal') {
  return cached(store, `conn-${color}-${side}-${claw}-${profile.id}:${profile.faceWidth}x${profile.depth}x${profile.thickness}-${beam.id}:${beam.height}x${beam.depth}`, () => {
    if (beam.kind === 'sigma' && !beam.shape) return sigmaClaw(side, profile, beam, color, claw)
    const e = 0.005
    const fr = clawFrame(beam.height, claw)
    const H = m(fr.H), top = m(fr.top)
    const y0 = top - H
    const width = m(profile.faceWidth) / 2 - m(VISUAL.holes.grooveHalfBase) - 0.002 + e
    const bd = m(beam.depth)
    const xcMm = profile.faceWidth / 2 - VISUAL.holes.frontColumnFromEdge
    const xc = side * m(xcMm)
    // el ala frontal, con una ventana por uña (la ranura baja 15 y la ventana sube 8): se ve la ranura de la columna
    const face = new THREE.Shape([[-e, y0], [width - e, y0], [width - e, y0 + H], [-e, y0 + H]].map(([x, y]) => new THREE.Vector2(x, y)))
    for (const y of fr.hooks) face.holes.push(new THREE.Path([[xcMm - 6, y - 15], [xcMm + 6, y - 15], [xcMm + 6, y + 8], [xcMm - 6, y + 8]].map(([x, yy]) => new THREE.Vector2(m(x), m(yy)))))
    const fg = new THREE.ExtrudeGeometry(face, { depth: e, bevelEnabled: false, curveSegments: 1 })
    if (side < 0) { fg.scale(-1, 1, 1); flipWinding(fg) }
    const parts = [
      paint(fg, color),
      paint(box([-side * e / 2, y0 + H / 2, -(bd - e) / 2 + e / 2], [e, H, bd]), color),
    ]
    // la uña: una lengüeta recta a 30°, del borde de arriba de la ventana hacia atrás, metida en la ranura
    const tilt = Math.PI / 6, run = 23
    for (const y of fr.hooks) {
      const tab = box([0, 0, 0], [0.012, m(run) / Math.cos(tilt), 0.0015])
      tab.rotateX(tilt)
      tab.translate(xc, m(y - 3.5), (e + (e - m(run) * Math.tan(tilt))) / 2)
      parts.push(paint(tab, color))
    }
    // el bulón de seguridad, entre las dos uñas de arriba
    const nutY = fr.hooks.length > 1 ? (fr.hooks[0] + fr.hooks[1]) / 2 : fr.hooks[0] - 37.5
    parts.push(paint(hexNut([xc, m(nutY), e + 0.003], 0.007, 0.006, 'z'), COLORS.galvanized))
    return merge(parts.map((g) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g }))
  })
}

/**
 * La garra de la viga sigma (plano «Vigas sigma y garras»): 220 de alto, ubicada por la matriz; la cara de
 * 50 apoya en el frente de la columna con tres uñas cada 75 (la de abajo a 16 del borde) y dos agujeros
 * redondos (el de arriba lleva la traba de seguridad); el costado de 62 va contra el lateral de la
 * columna y ahí se suelda la viga. Chapa de 2,5 o 3,2 mm.
 */
function sigmaClaw(side: 1 | -1, profile: UprightProfile, beam: BeamProfile, color: string, claw: ClawKind) {
  const t = 3.2, lat = 62
  // centrada en la viga, con las uñas en las filas de la matriz (ver clawFrame)
  const { H, top, bottom, hooks } = clawFrame(beam.height, claw)
  // la cara de adelante: 50 según el plano, sea cual sea la columna (en la T-90 y la T-110 pasa por encima del
  // pliegue del medio, que va hundido; Gabi: con menos «le faltan milímetros»)
  const wF = 50
  const xc = profile.faceWidth / 2 - VISUAL.holes.frontColumnFromEdge
  // los agujeros redondos, 20 arriba de las dos primeras uñas (el de arriba lleva la traba de seguridad)
  const pins = hooks.slice(0, 2).map((y) => y + 20).filter((y) => y + 4 <= top - 3)
  const face = new THREE.Shape([[-t, bottom], [wF, bottom], [wF, top], [-t, top]].map(([x, y]) => new THREE.Vector2(m(x), m(y))))
  // las ventanas de las uñas (la uña se dobla para atrás desde el borde de abajo de la ventana, entra en la
  // ranura y queda enganchada apoyando en el borde de abajo de la ranura, a 15 del centro) y los agujeros de Ø8
  const seat = -15, uT = 3
  for (const y of hooks) face.holes.push(new THREE.Path([[xc - 6, y + seat + uT], [xc + 6, y + seat + uT], [xc + 6, y + seat + uT + 20], [xc - 6, y + seat + uT + 20]].map(([x, yy]) => new THREE.Vector2(m(x), m(yy)))))
  for (const y of pins) face.holes.push(new THREE.Path(Array.from({ length: 12 }, (_, k) => { const a = (k / 12) * Math.PI * 2; return new THREE.Vector2(m(xc + 4 * Math.cos(a)), m(y + 4 * Math.sin(a))) })))
  const fg = new THREE.ExtrudeGeometry(face, { depth: m(t), bevelEnabled: false, curveSegments: 1 })
  if (side < 0) { fg.scale(-1, 1, 1); flipWinding(fg) }
  const parts: THREE.BufferGeometry[] = [paint(fg, color)]
  // el costado (62) contra el lateral de la columna, donde va soldada la viga
  parts.push(paint(box([-side * m(t / 2), m((top + bottom) / 2), m(t - lat / 2)], [m(t), m(H), m(lat)]), color))
  // las uñas: pasan por la ranura apoyadas en su borde de abajo y bajan detrás de la cara de la columna,
  // dobladas con radio (Gabi: una L a 90° queda «re violenta»; la uña real tiene una curva)
  for (const y of hooks) {
    const top = y + seat + uT
    // la cara de afuera del doblez (arriba y atrás), el espesor hacia adentro; en (z, y)
    const outline = sheetOutline([[0, top], [-12, top], [-12, top - 13]], uT, 4)
    const shape = new THREE.Shape(outline.map(([u, v]) => new THREE.Vector2(m(u), m(v))))
    const g = new THREE.ExtrudeGeometry(shape, { depth: m(11), bevelEnabled: false, curveSegments: 1 })
    g.rotateY(-Math.PI / 2); g.translate(side * m(xc) + m(11) / 2, 0, 0)
    parts.push(paint(g, color))
  }
  // la traba de seguridad en el agujero de arriba: el pasador con su cabeza
  if (pins.length) {
    const pin = new THREE.CylinderGeometry(m(3.5), m(3.5), m(22), 10); pin.rotateX(Math.PI / 2); pin.translate(side * m(xc), m(pins[0]), -m(6))
    parts.push(paint(pin, COLORS.galvanized))
    const head = new THREE.CylinderGeometry(m(6), m(6), m(2.5), 14); head.rotateX(Math.PI / 2); head.translate(side * m(xc), m(pins[0]), m(t + 1.25))
    parts.push(paint(head, COLORS.galvanized))
  }
  return merge(parts.map((g) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g }))
}

/** Da vuelta el orden de los triángulos (después de espejar una geometría). */
function flipWinding(g: THREE.BufferGeometry) {
  const idx = g.index
  if (idx) { for (let i = 0; i < idx.count; i += 3) { const b = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, b) } return }
  const pos = g.getAttribute('position') as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i += 3) {
    const x = pos.getX(i + 1), y = pos.getY(i + 1), z = pos.getZ(i + 1)
    pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2)); pos.setXYZ(i + 2, x, y, z)
  }
  g.computeVertexNormals()
}

/* ---------- Pallet de madera (tablas, largueros y tacos) ---------- */
export function palletGeometry(p: PalletType) {
  return cached(store, `pallet-${p.id}`, () => {
    const F = m(p.front)
    const Dp = m(p.deep)
    const H = m(p.height)
    const e = 0.022
    const parts: THREE.BufferGeometry[] = []
    const zs = [-(Dp / 2 - 0.07), 0, Dp / 2 - 0.07]
    const xs = [-(F / 2 - 0.05), 0, F / 2 - 0.05]
    for (let i = 0; i < 5; i++) parts.push(box([0, H - e / 2, -(Dp / 2 - 0.07) + (i * (Dp - 0.14)) / 4], [F, e, 0.14]))
    for (const x of xs) {
      parts.push(box([x, H - e * 1.5, 0], [0.1, e, Dp]))
      parts.push(box([x, e / 2, 0], [0.1, e, Dp]))
      for (const z of zs) parts.push(box([x, e + (H - 3 * e) / 2, z], [0.1, H - 3 * e, 0.14]))
    }
    return merge(parts)
  })
}

/* ---------- Carga (caja de cartón) ---------- */
export function loadGeometry(p: PalletType, heightMm: number, light = false) {
  const h = Math.round(heightMm / 10) * 10
  return cached(store, `load-${p.id}-${h}${light ? '-l' : ''}`, () => {
    const g = new RoundedBoxGeometry(m(p.front) - 0.04, m(h), m(p.deep) - 0.1, light ? 1 : 2, 0.012)
    g.translate(0, m(h) / 2, 0)
    return g
  }, 40)
}

/* ---------- Carga armada con cajas apiladas sobre la tarima ---------- */
/**
 * Las cajas que se le pasan (cada una en su pila y a su altura), fundidas en una sola malla. En
 * userData quedan el número de cada caja, en orden, y cuántos triángulos lleva cada una: así, al
 * tocar la malla, se sabe qué caja es.
 */
export function boxesGeometry(p: PalletType, s: { cols: number; rows: number; w: number; d: number }, boxH: number, boxes: { n: number; col: number; row: number; slot: number }[]) {
  return cached(store, `boxes-${p.id}-${p.front}-${p.deep}-${s.cols}x${s.rows}-${s.w}x${s.d}x${boxH}-${boxes.map((b) => `${b.n}.${b.col}.${b.row}.${b.slot}`).join('_')}`, () => {
    const gap = 0.006
    const W = m(s.w), D = m(s.d), H = m(boxH)
    const parts: THREE.BufferGeometry[] = []
    const x0 = -(s.cols * W) / 2 + W / 2, z0 = -(s.rows * D) / 2 + D / 2
    for (const b of boxes) {
      const g = new RoundedBoxGeometry(W - gap, H - gap, D - gap, 1, 0.006)
      g.translate(x0 + b.col * W, b.slot * H + H / 2, z0 + b.row * D)
      parts.push(g)
    }
    const tris = parts.length ? (parts[0].index ? parts[0].index.count : parts[0].attributes.position.count) / 3 : 0
    const out = parts.length ? merge(parts) : new THREE.BufferGeometry()
    out.userData = { numbers: boxes.map((b) => b.n), tris }
    return out
  }, 120)
}

/**
 * Rollos acostados (uno por caja de la pila, con el mismo número): a lo largo del frente si la pila
 * está "girada", si no a lo largo del fondo. Misma malla fundida y mismo userData que las cajas.
 */
export function rollsGeometry(p: PalletType, s: { cols: number; rows: number; w: number; d: number; rotated: boolean }, dia: number, rolls: { n: number; col: number; row: number; slot: number }[]) {
  return cached(store, `rolls-${p.id}-${p.front}-${p.deep}-${s.cols}x${s.rows}-${s.w}x${s.d}x${dia}-${s.rotated ? 'f' : 'd'}-${rolls.map((b) => `${b.n}.${b.col}.${b.row}.${b.slot}`).join('_')}`, () => {
    const W = m(s.w), D = m(s.d), H = m(dia)
    const r = H / 2 - 0.004, len = (s.rotated ? W : D) - 0.01
    const parts: THREE.BufferGeometry[] = []
    const x0 = -(s.cols * W) / 2 + W / 2, z0 = -(s.rows * D) / 2 + D / 2
    for (const b of rolls) {
      const g = new THREE.CylinderGeometry(r, r, len, 28, 1)
      // el cilindro nace parado: acostado a lo largo del frente (X) o del fondo (Z)
      if (s.rotated) g.rotateZ(Math.PI / 2); else g.rotateX(Math.PI / 2)
      g.translate(x0 + b.col * W, b.slot * H + H / 2, z0 + b.row * D)
      parts.push(g.toNonIndexed())
    }
    const tris = parts.length ? parts[0].attributes.position.count / 3 : 0
    const out = parts.length ? merge(parts) : new THREE.BufferGeometry()
    out.userData = { numbers: rolls.map((b) => b.n), tris }
    return out
  }, 120)
}

/** Dónde queda el centro de una caja (para marcarla cuando está elegida). */
export function boxCenter(s: { cols: number; rows: number; w: number; d: number }, boxH: number, b: { col: number; row: number; slot: number }): [number, number, number] {
  const W = m(s.w), D = m(s.d), H = m(boxH)
  return [-(s.cols * W) / 2 + W / 2 + b.col * W, b.slot * H + H / 2, -(s.rows * D) / 2 + D / 2 + b.row * D]
}
