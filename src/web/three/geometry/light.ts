/**
 * PIEZAS LIVIANAS para el depósito (donde una misma pieza se repite cientos de veces): se ven igual que
 * las del módulo, pero sin lo que nunca se llega a ver (los cartones de adentro de la pila, el lado de
 * adentro de una viga cajón) y con los dobleces en menos pasos. Para tocar una caja suelta se usa la del módulo.
 */
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { m } from '../materials'
import { cached } from './utils'

const store = new Map<string, THREE.BufferGeometry>()
interface Pile { cols: number; rows: number; w: number; d: number }
interface Unit { n: number; col: number; row: number; slot: number }

/** Los seis lados de una caja, en el orden en que los arma three.js. */
const SIDES: [number, number, number][] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
const keyOf = (c: number, r: number, s: number) => `${c}.${r}.${s}`

interface Quad { pos: number[]; uv: number[] }
/** Cada lado de un cartón (dos triángulos, plano de punta a punta) con el mismo pedazo de dibujo que le toca en la caja redondeada. */
function sideQuads(W: number, H: number, D: number, r: number): Quad[] {
  const g = new RoundedBoxGeometry(W, H, D, 1, r), P = g.getAttribute('position'), T = g.getAttribute('uv'), per = P.count / 6, half = [W / 2, H / 2, D / 2]
  return SIDES.map((n, s) => {
    // el paño del medio de los 3 × 3 de cada lado: de ahí se estira hasta el borde
    const at = s * per + 4 * 6, axis = n.findIndex((k) => k !== 0), pos: number[] = [], uv: number[] = []
    const pts = Array.from({ length: 6 }, (_, k) => ({ p: [P.getX(at + k), P.getY(at + k), P.getZ(at + k)], t: [T.getX(at + k), T.getY(at + k)] }))
    for (const q of pts) {
      const to = q.p.map((v, i) => (i === axis ? v : Math.sign(v) * half[i]))
      pos.push(...to)
      for (const c of [0, 1]) {
        let t = q.t[c]
        for (const i of [0, 1, 2]) {
          if (i === axis) continue
          // cuánto cambia el dibujo a lo largo de este eje (entre dos puntas del paño que sólo difieren en él)
          const o = pts.find((x) => Math.abs(x.p[i] - q.p[i]) > 1e-6 && [0, 1, 2].every((j) => j === i || Math.abs(x.p[j] - q.p[j]) < 1e-6))
          if (o) t += ((q.t[c] - o.t[c]) / (q.p[i] - o.p[i])) * (to[i] - q.p[i])
        }
        uv.push(Math.min(1, Math.max(0, t)))
      }
    }
    return { pos, uv }
  })
}

/** Cuánto se separan los cartones entre sí, y a qué profundidad está el fondo de esa ranura (m). */
const GAP = 0.006, SLIT = 0.02
/** Un punto del dibujo donde el cartón es liso (sin cinta, etiqueta ni borde): de ese color es el fondo. */
const PLAIN: [number, number] = [0.5, 0.8]

/**
 * La pila de cartones, sólo con los lados que dan para afuera. `all` son todas las cajas de la pila
 * (también las de otro peso, que van en otra malla): tapan igual. Entre cartón y cartón queda la ranura,
 * con su fondo de cartón.
 */
export function lightBoxesGeometry(s: Pile, boxH: number, boxes: Unit[], all: Unit[]) {
  const id = (l: Unit[]) => l.map((b) => keyOf(b.col, b.row, b.slot)).join('_')
  return cached(store, `boxes-${s.cols}x${s.rows}-${s.w}x${s.d}x${boxH}-${id(boxes)}${boxes === all || boxes.length === all.length ? '' : `|${id(all)}`}`, () => {
    const W = m(s.w), D = m(s.d), H = m(boxH), size = [W, H, D]
    const quads = sideQuads(W - GAP, H - GAP, D - GAP, GAP), taken = new Set(all.map((b) => keyOf(b.col, b.row, b.slot)))
    const near = (b: Unit, n: number[]) => taken.has(keyOf(b.col + n[0], b.row + n[2], b.slot + n[1]))
    const pos: number[] = [], nor: number[] = [], uv: number[] = []
    const x0 = -(s.cols * W) / 2 + W / 2, z0 = -(s.rows * D) / 2 + D / 2
    for (const b of boxes) {
      const c = [x0 + b.col * W, b.slot * H + H / 2, z0 + b.row * D]
      SIDES.forEach((n, k) => {
        if (near(b, n)) return
        const q = quads[k], axis = n.findIndex((v) => v !== 0)
        for (let i = 0; i < 6; i++) {
          pos.push(c[0] + q.pos[i * 3], c[1] + q.pos[i * 3 + 1], c[2] + q.pos[i * 3 + 2]); nor.push(...n); uv.push(q.uv[i * 2], q.uv[i * 2 + 1])
        }
        for (let i = 0; i < 6; i++) {
          for (let a = 0; a < 3; a++) {
            // el fondo llega hasta el medio de la ranura si al lado hay otro cartón; si no, hasta el canto (no asoma)
            const v = q.pos[i * 3 + a], e = [0, 0, 0]; e[a] = Math.sign(v)
            pos.push(c[a] + (a === axis ? v - n[a] * SLIT : near(b, e) ? (e[a] * size[a]) / 2 : v))
          }
          nor.push(...n); uv.push(...PLAIN)
        }
      })
    }
    return build(pos, nor, uv)
  }, 120)
}

/** Los rollos acostados con menos lados; del que está rodeado por los cuatro costados quedan sólo las puntas que dan para afuera. */
export function lightRollsGeometry(s: Pile & { rotated: boolean }, dia: number, rolls: Unit[], all: Unit[]) {
  const id = (l: Unit[]) => l.map((b) => keyOf(b.col, b.row, b.slot)).join('_')
  return cached(store, `rolls-${s.cols}x${s.rows}-${s.w}x${s.d}x${dia}-${s.rotated ? 'f' : 'd'}-${id(rolls)}${rolls.length === all.length ? '' : `|${id(all)}`}`, () => {
    const W = m(s.w), D = m(s.d), H = m(dia), r = H / 2 - 0.004, half = ((s.rotated ? W : D) - 0.01) / 2, N = 16
    const taken = new Set(all.map((b) => keyOf(b.col, b.row, b.slot)))
    const x0 = -(s.cols * W) / 2 + W / 2, z0 = -(s.rows * D) / 2 + D / 2
    const pos: number[] = [], nor: number[] = [], uv: number[] = []
    const ring = Array.from({ length: N + 1 }, (_, k) => { const a = (k / N) * Math.PI * 2; return [Math.cos(a), Math.sin(a)] })
    for (const b of rolls) {
      const c = [x0 + b.col * W, b.slot * H + H / 2, z0 + b.row * D]
      // (a = a lo ancho del rollo, y = arriba, l = a lo largo)
      const put = (a: number, y: number, l: number, n: [number, number, number], t: [number, number]) => {
        if (s.rotated) { pos.push(c[0] + l, c[1] + y, c[2] - a); nor.push(n[2], n[1], -n[0]) } else { pos.push(c[0] + a, c[1] + y, c[2] + l); nor.push(...n) }
        uv.push(...t)
      }
      const next = (across: number, up: number, along: number) => taken.has(s.rotated ? keyOf(b.col + along, b.row - across, b.slot + up) : keyOf(b.col + across, b.row + along, b.slot + up))
      const buried = next(1, 0, 0) && next(-1, 0, 0) && next(0, 1, 0) && (b.slot === 0 || next(0, -1, 0))
      if (!buried) for (let k = 0; k < N; k++) {
        const [c0, s0] = ring[k], [c1, s1] = ring[k + 1], A = [c0, s0, -1], B = [c1, s1, -1], C = [c1, s1, 1], E = [c0, s0, 1]
        for (const v of [A, B, C, A, C, E]) put(v[0] * r, v[1] * r, v[2] * half, [v[0], v[1], 0], [(v === A || v === E ? k : k + 1) / N, (v[2] + 1) / 2])
      }
      for (const e of [1, -1]) {
        if (next(0, 0, e)) continue
        for (let k = 1; k < N - 1; k++) for (const j of e > 0 ? [0, k, k + 1] : [0, k + 1, k]) put(ring[j][0] * r, ring[j][1] * r, e * half, [0, 0, e], [ring[j][0] / 2 + 0.5, ring[j][1] / 2 + 0.5])
      }
    }
    return build(pos, nor, uv)
  }, 120)
}

function build(pos: number[], nor: number[], uv: number[]) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.computeBoundingSphere()
  return g
}
