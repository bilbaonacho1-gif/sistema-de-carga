/**
 * APILADOR ELÉCTRICO a escala, distinto del autoelevador: no tiene contrapeso, se apoya en dos patas
 * que van debajo de las horquillas y es mucho más corto y angosto (0,8 m). Dos modelos:
 *  - "timon": de conductor a pie, con el timón atrás;
 *  - "cabina": con el operador parado a bordo y techo protector.
 * Mira hacia -Z (las horquillas), como el autoelevador. Las piezas se juntan en una malla por material.
 */
import * as THREE from 'three'
import { useEffect, useMemo } from 'react'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { STACKER_COLORS, STACKER_DEFAULTS, stackerHeights } from '../../shared/plan/stacker'
import type { PlanSymbol } from '../../shared/plan/types'

const std = (color: string, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
const M = {
  black: std('#262a2f', 0.55, 0.05),
  rubber: std('#2b2f34', 0.9),
  gray: std('#7b828a', 0.55, 0.1),
  steel: std('#aeb4ba', 0.4, 0.35),
  yellow: std('#f2b705', 0.45),
  red: std('#d4161c', 0.4),
  wheel: std('#a8672f', 0.7),
  picked: new THREE.MeshStandardMaterial({ color: '#be1e30', roughness: 0.6, emissive: '#be1e30', emissiveIntensity: 0.25 }),
}
type Part = Exclude<keyof typeof M, 'picked'> | 'paint'
type V3 = [number, number, number]

/** Junta piezas por material; todas sin índice, para poder unirlas. */
class Builder {
  parts = new Map<Part, THREE.BufferGeometry[]>()
  add(m: Part, g: THREE.BufferGeometry) {
    const n = g.index ? g.toNonIndexed() : g
    n.deleteAttribute('uv')
    this.parts.set(m, [...(this.parts.get(m) ?? []), n])
  }
  box(m: Part, [x, y, z]: V3, [w, h, d]: V3, rotX = 0) { this.add(m, new THREE.BoxGeometry(w, h, d).rotateX(rotX).translate(x, y, z)) }
  round(m: Part, [x, y, z]: V3, [w, h, d]: V3, r: number, rotX = 0) { this.add(m, new RoundedBoxGeometry(w, h, d, 3, r).rotateX(rotX).translate(x, y, z)) }
  /** Un caño o barra de un punto a otro. */
  rod(m: Part, a: V3, b: V3, r: number, seg = 10) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), dir = B.clone().sub(A)
    const g = new THREE.CylinderGeometry(r, r, dir.length(), seg)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()))
    this.add(m, g.translate(...A.add(B).multiplyScalar(0.5).toArray()))
  }
  wheel(m: Part, [x, y, z]: V3, r: number, w: number) { this.add(m, new THREE.CylinderGeometry(r, r, w, 24).rotateZ(Math.PI / 2).translate(x, y, z)) }
  /** Un perfil visto de costado (puntos z, y) con ancho `w`, centrado en `x`. */
  side(m: Part, pts: [number, number][], x: number, w: number, bevel = 0) {
    const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)))
    const g = new THREE.ExtrudeGeometry(shape, { depth: w - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 3 })
    this.add(m, g.translate(0, 0, -(w - bevel * 2) / 2).rotateY(-Math.PI / 2).translate(x, 0, 0))
  }
  build() { return [...this.parts].map(([m, gs]) => ({ m, geo: mergeGeometries(gs, false)! })) }
}

/** Mástil de dos tramos, cilindros, cadenas, carro, horquillas y patas: igual en los dos modelos. */
function mastAndForks(b: Builder, s: Pick<PlanSymbol, 'maxLift' | 'lift'>, frame: Part, guardFrom: number) {
  const h = stackerHeights(s), C = h.closed / 1000, up = h.rise / 1000, L = h.lift / 1000
  for (const x of [-0.31, 0.31]) {
    b.box(frame, [x, C / 2 + 0.03, 0.03], [0.05, C - 0.06, 0.15])
    b.box(frame, [x * 0.9, C / 2 + 0.03, 0.095], [0.05, C - 0.06, 0.02])
  }
  b.box(frame, [0, C - 0.05, 0.095], [0.67, 0.1, 0.03])
  b.box(frame, [0, 0.2, 0.095], [0.67, 0.14, 0.03])
  // tramo interior: sube la mitad que las horquillas
  const innerH = C - 0.1
  for (const x of [-0.25, 0.25]) b.box('steel', [x, 0.08 + up + innerH / 2, 0.02], [0.05, innerH, 0.1])
  for (const y of [innerH - 0.02, 0.2]) b.box(frame, [0, 0.08 + up + y, 0.03], [0.5, 0.08, 0.04])
  // cilindros (y el vástago que asoma) y cadenas hasta el carro
  for (const x of [-0.17, 0.17]) {
    b.rod('black', [x, 0.15, 0.06], [x, C - 0.2, 0.06], 0.028, 14)
    if (up > 0.02) b.rod('steel', [x, C - 0.22, 0.06], [x, C - 0.1 + up, 0.06], 0.017, 12)
    b.box('black', [x * 0.55, (L + 0.35 + C + up - 0.06) / 2, 0], [0.022, Math.max(0.02, C + up - 0.06 - L - 0.35), 0.012])
  }
  // reja de protección del lado del operador
  for (let y = guardFrom; y < C - 0.18; y += 0.05) b.box('black', [0, y, 0.115], [0.56, 0.004, 0.004])
  for (const x of [-0.14, 0, 0.14]) b.box('black', [x, (guardFrom + C - 0.15) / 2, 0.115], [0.005, C - 0.15 - guardFrom, 0.005])
  // carro portahorquillas
  for (const y of [L + 0.02, L + 0.38]) b.box('black', [0, y, -0.075], [0.64, 0.09, 0.035])
  for (const x of [-0.21, 0.21]) b.box('black', [x, L + 0.2, -0.05], [0.04, 0.42, 0.06])
  // horquillas: talón grueso, punta fina
  for (const x of [-0.19, 0.19]) {
    b.side('black', [[-0.09, L + 0.42], [-0.13, L + 0.42], [-0.14, L], [-1.24, L - 0.012], [-1.27, L - 0.028], [-1.24, L - 0.034], [-0.6, L - 0.058], [-0.09, L - 0.058]], x, 0.17)
    // patas de apoyo, en el piso debajo de cada horquilla, con los rodillos
    b.side(frame, [[0.1, 0.025], [0.1, 0.085], [-1.12, 0.085], [-1.18, 0.06], [-1.16, 0.025]], x, 0.14)
    for (const z of [-1.0, -1.1]) b.wheel('wheel', [x, 0.04, z], 0.04, 0.08)
  }
}

/** De conductor a pie: carrocería baja, zócalo negro y timón. */
function walkie(b: Builder) {
  b.round('black', [0, 0.245, 0.45], [0.8, 0.37, 0.68], 0.05)
  b.box('black', [0, 0.45, 0.17], [0.8, 0.8, 0.12])
  b.side('paint', [[0.21, 0.4], [0.77, 0.4], [0.775, 0.49], [0.7, 0.53], [0.62, 0.57], [0.585, 0.66], [0.56, 0.83], [0.52, 0.87], [0.21, 0.87]], 0, 0.77, 0.025)
  // tablero, parada de emergencia y llave
  b.round('black', [0, 0.873, 0.36], [0.62, 0.025, 0.24], 0.01)
  b.rod('red', [0.14, 0.88, 0.38], [0.14, 0.915, 0.38], 0.032, 18)
  b.rod('steel', [-0.02, 0.88, 0.38], [-0.02, 0.9, 0.38], 0.014, 12)
  b.box('steel', [-0.2, 0.887, 0.37], [0.12, 0.006, 0.07])
  // base del timón, brazo, cabezal y las dos manijas cerradas
  b.round('paint', [0, 0.53, 0.72], [0.26, 0.18, 0.2], 0.06)
  b.rod('steel', [-0.07, 0.6, 0.77], [0.07, 0.6, 0.77], 0.02, 14)
  b.round('black', [0, 0.87, 0.835], [0.065, 0.58, 0.05], 0.018, 0.22)
  b.round('black', [0, 1.2, 0.915], [0.12, 0.2, 0.075], 0.03, 0.22)
  b.round('yellow', [0, 1.19, 0.957], [0.06, 0.13, 0.012], 0.004, 0.22)
  b.round('red', [0, 1.315, 0.94], [0.1, 0.045, 0.075], 0.02, 0.22)
  for (const x of [-1, 1]) {
    b.add('black', new THREE.TorusGeometry(0.075, 0.017, 10, 28).scale(1.15, 0.95, 1).rotateX(0.22).translate(x * 0.135, 1.215, 0.925))
    b.round('yellow', [x * 0.075, 1.285, 0.935], [0.05, 0.03, 0.03], 0.01, 0.22)
  }
  b.wheel('rubber', [0, 0.115, 0.5], 0.115, 0.08)
  for (const x of [-0.31, 0.31]) b.wheel('wheel', [x, 0.06, 0.6], 0.06, 0.05)
}

/** Con operador a bordo: plataforma, laterales, consola y techo protector. */
function rideOn(b: Builder) {
  b.round('gray', [0, 0.34, 0.4], [0.84, 0.58, 0.56], 0.04)
  b.side('paint', [[0.13, 0.63], [0.66, 0.63], [0.62, 0.74], [0.13, 0.78]], 0, 0.8, 0.02)
  // plataforma con goma y los laterales que contienen al operador
  b.round('gray', [0, 0.1, 0.92], [0.84, 0.12, 0.6], 0.05)
  b.box('rubber', [0, 0.166, 0.9], [0.66, 0.015, 0.48])
  for (const x of [-0.385, 0.385]) {
    b.side('gray', [[0.62, 0.08], [1.18, 0.08], [1.2, 0.36], [0.62, 0.36]], x, 0.075, 0.02)
    b.side('paint', [[0.4, 0.42], [1.16, 0.33], [1.16, 0.86], [1.1, 0.95], [0.84, 0.95], [0.72, 0.76], [0.4, 0.72]], x, 0.075, 0.02)
    b.rod('black', [x, 0.93, 0.86], [x, 1.02, 0.9], 0.016)
    b.rod('black', [x, 1.02, 0.9], [x, 1.02, 1.08], 0.018)
    b.rod('black', [x, 1.02, 1.08], [x, 0.93, 1.11], 0.016)
    // parante inclinado del techo
    b.side('gray', [[0.14, 0.74], [0.3, 0.74], [0.5, 2.2], [0.36, 2.2]], x, 0.06, 0.012)
  }
  // consola con pantalla, mando y volante chico
  b.round('black', [0, 0.8, 0.44], [0.62, 0.08, 0.32], 0.03, 0.25)
  b.box('steel', [-0.16, 0.846, 0.42], [0.14, 0.006, 0.09], 0.25)
  b.rod('red', [0.03, 0.835, 0.42], [0.03, 0.875, 0.43], 0.028, 18)
  b.rod('black', [0.2, 0.82, 0.45], [0.2, 0.95, 0.47], 0.02, 14)
  b.round('black', [0.2, 0.96, 0.47], [0.07, 0.05, 0.09], 0.02)
  // techo: marco y barrotes, para ver la carga de arriba
  for (const x of [-0.385, 0.385]) b.round('gray', [x, 2.21, 0.76], [0.06, 0.06, 0.84], 0.02)
  for (const z of [0.37, 1.15]) b.round('gray', [0, 2.21, z], [0.83, 0.06, 0.06], 0.02)
  for (let z = 0.5; z < 1.1; z += 0.13) b.box('gray', [0, 2.21, z], [0.76, 0.035, 0.02])
  b.wheel('rubber', [0, 0.115, 0.62], 0.115, 0.09)
  for (const x of [-0.33, 0.33]) b.wheel('wheel', [x, 0.06, 0.95], 0.06, 0.05)
}

export function Stacker({ s, selected }: { s: Pick<PlanSymbol, 'model' | 'maxLift' | 'lift' | 'color'>; selected?: boolean }) {
  const model = s.model ?? STACKER_DEFAULTS.model
  const parts = useMemo(() => {
    const b = new Builder()
    mastAndForks(b, { maxLift: s.maxLift, lift: s.lift }, model === 'cabina' ? 'gray' : 'black', model === 'cabina' ? 0.9 : 0.95)
    if (model === 'cabina') rideOn(b); else walkie(b)
    return b.build()
  }, [model, s.maxLift, s.lift])
  useEffect(() => () => parts.forEach((p) => p.geo.dispose()), [parts])
  const color = s.color ?? STACKER_COLORS[model]
  const paint = useMemo(() => std(color, 0.32, 0.05), [color])
  useEffect(() => () => paint.dispose(), [paint])
  return (
    <group>
      {parts.map((p) => <mesh key={p.m} geometry={p.geo} material={selected ? M.picked : p.m === 'paint' ? paint : M[p.m]} castShadow receiveShadow />)}
    </group>
  )
}
