/**
 * ROLLOS DE TELA acostados. La forma sale del modelo "Fabric Rool" de Paubr en Sketchfab, licencia
 * CC BY 4.0 (sketchfab.com/3d-models/fabric-rool-6ed8a7f49e81406287bab1b9e3abd2ad): la tela enrollada con
 * la última vuelta que termina en un escalón, y el tubo de adentro, que asoma en las dos puntas. Se arma
 * con el diámetro y el largo de cada rollo (el modelo estirado se deformaría), y las imágenes del modelo
 * están en textures/tela.webp (mitad izquierda, la trama; mitad derecha, la punta) y textures/tubo.webp
 * (veta, y la punta del tubo).
 *
 * Van en dos mallas, tela y tubo, porque el color elegido tiñe sólo la tela.
 */
import * as THREE from 'three'
import { m } from '../materials'
import { cached } from './utils'

export interface RollPile { cols: number; rows: number; w: number; d: number; rotated: boolean }
export interface RollUnit { n: number; col: number; row: number; slot: number }
type V3 = [number, number, number]

/** Cuánto sobresale la última vuelta y hasta dónde se nota (del modelo, más pegada: los rollos van uno contra otro). */
const FLAP = 0.05, FADE = 1.4
/** Radio del tubo contra el de la tela, y cuánto asoma en cada punta (m). */
const CORE = 0.42, STUB = 0.022
const LOOSE = 0.004
/** Con más rollos que éstos en un pallet (finitos), en el depósito van más simples: si no, tarda el doble en dibujarse. */
const MANY = 24
/** El largo de tela que entra en la imagen de la trama (m): un rollo más largo la estira. */
const CLOTH = 1.9

/** La tela (`light`: menos lados y sin lo que tapan los rollos de al lado) o el tubo de cada rollo. */
function build(part: 'tela' | 'tubo', s: RollPile, dia: number, rolls: RollUnit[], all: RollUnit[], light: boolean) {
  const W = m(s.w), D = m(s.d), H = m(dia), R = H / 2 - LOOSE, len = (s.rotated ? W : D) - 0.01
  const stub = Math.min(STUB, len * 0.03), half = len / 2 - stub, r = R * CORE
  const simple = light && all.length > MANY
  const taken = new Set(all.map((b) => `${b.col}.${b.row}.${b.slot}`))
  const x0 = -(s.cols * W) / 2 + W / 2, z0 = -(s.rows * D) / 2 + D / 2
  const pos: number[] = [], nor: number[] = [], uv: number[] = []
  for (const b of rolls) {
    const c = [x0 + b.col * W, b.slot * H + H / 2, z0 + b.row * D]
    // (a = a lo ancho del rollo, y = arriba, l = a lo largo)
    const put = (p: V3, n: V3, u: number, v: number) => {
      if (s.rotated) { pos.push(c[0] + p[2], c[1] + p[1], c[2] - p[0]); nor.push(n[2], n[1], -n[0]) } else { pos.push(c[0] + p[0], c[1] + p[1], c[2] + p[2]); nor.push(...n) }
      uv.push(u, v)
    }
    const next = (across: number, up: number, along: number) => light && taken.has(s.rotated ? `${b.col + along}.${b.row - across}.${b.slot + up}` : `${b.col + across}.${b.row + along}.${b.slot + up}`)
    // lo que tapa del todo: los cuatro costados (abajo, la tarima)
    const buried = light && next(1, 0, 0) && next(-1, 0, 0) && next(0, 1, 0) && (b.slot === 0 || next(0, -1, 0))
    // cada rollo, con el borde de la tela para otro lado (siempre hacia abajo, como cuelga), así no se ven todos iguales
    const turn = -0.5 - ((b.n * 0.618) % 1) * 2.2
    const dir = (t: number): [number, number] => [Math.cos(turn + t), Math.sin(turn + t)]

    if (part === 'tela') {
      const N = simple ? 10 : light ? 18 : 44
      // (en la vuelta los puntos van más juntos al lado del escalón, donde el radio cambia)
      const ring = Array.from({ length: N + 1 }, (_, k) => {
        const t = (k / N) * Math.PI * 2, [x, y] = dir(t), rad = R * (1 - FLAP + FLAP * Math.max(0, 1 - t / FADE))
        return { x, y, rad, u: 0.004 + (k / N) * 0.49 }
      })
      const v1 = Math.min(1, len / CLOTH)
      if (!buried) {
        for (let k = 0; k < N; k++) {
          const A = ring[k], B = ring[k + 1]
          const q = (P: typeof A, e: number) => put([P.x * P.rad, P.y * P.rad, e * half], [P.x, P.y, 0], P.u, e < 0 ? 0 : v1)
          q(A, -1); q(B, -1); q(B, 1); q(A, -1); q(B, 1); q(A, 1)
        }
        // el escalón: el canto de la última vuelta
        const A = ring[0], B = ring[N], n: V3 = [A.y, -A.x, 0]
        const q = (P: typeof A, e: number) => put([A.x * P.rad, A.y * P.rad, e * half], n, 0.004 + (P === A ? 0 : 0.01), e < 0 ? 0 : v1)
        q(B, -1); q(A, -1); q(A, 1); q(B, -1); q(A, 1); q(B, 1)
      }
      for (const e of [1, -1]) {
        if (next(0, 0, e)) continue
        const flat = (x: number, y: number) => put([x, y, e * half], [0, 0, e], 0.75 + (x / R) * 0.2355, 0.5 + (y / R) * 0.471)
        const tri = (a: [number, number], b1: [number, number], c1: [number, number]) => { flat(...a); if (e > 0) { flat(...b1); flat(...c1) } else { flat(...c1); flat(...b1) } }
        // (liviana: un abanico desde el borde; el medio lo tapa el tubo)
        const edge: [number, number] = [ring[N].x * ring[N].rad, ring[N].y * ring[N].rad]
        for (let k = 0; k < (light ? N - 1 : N); k++) {
          const A = ring[k], B = ring[k + 1], a: [number, number] = [A.x * A.rad, A.y * A.rad], b1: [number, number] = [B.x * B.rad, B.y * B.rad]
          if (light) { tri(edge, a, b1); continue }
          // (en el módulo el tubo es hueco: la tela llega hasta el tubo y no tapa el agujero)
          const i = r * 0.92, a0: [number, number] = [A.x * i, A.y * i], b0: [number, number] = [B.x * i, B.y * i]
          tri(a0, a, b1); tri(a0, b1, b0)
        }
      }
      continue
    }

    const N = simple ? 6 : light ? 8 : 28, deep = light ? 0 : r * 1.6, hole = r * 0.84
    const pts = Array.from({ length: N + 1 }, (_, k) => dir((k / N) * Math.PI * 2))
    for (const e of [1, -1]) {
      if (next(0, 0, e)) continue
      const end = len / 2
      const wall = (rad: number, from: number, to: number, out: number) => {
        for (let k = 0; k < N; k++) {
          const q = (i: number, l: number) => put([pts[i][0] * rad, pts[i][1] * rad, e * l], [pts[i][0] * out, pts[i][1] * out, 0], ((i % N) / N) * 0.49 + 0.004, l === from ? 0.1 : 0.4)
          if (e * out > 0) { q(k, from); q(k + 1, from); q(k + 1, to); q(k, from); q(k + 1, to); q(k, to) } else { q(k + 1, from); q(k, from); q(k, to); q(k + 1, from); q(k, to); q(k + 1, to) }
        }
      }
      const disc = (rad: number, at: number, k0: number) => {
        // la punta: la imagen ya trae el anillo de madera con el hueco oscuro; adentro, sólo lo oscuro
        for (let k = 1; k < N - 1; k++) for (const i of e > 0 ? [0, k, k + 1] : [0, k + 1, k]) {
          const [x, y] = pts[i]
          put([x * rad, y * rad, e * at], [0, 0, e], 0.75 + x * 0.25 * k0, 0.5 + y * 0.5 * k0)
        }
      }
      // (con muchos rollos finitos, el tubo va al ras de la tela)
      if (simple) { disc(r, half + 0.003, 0.98); continue }
      wall(r, half - 0.002, end, 1)
      if (light) disc(r, end, 0.98)
      else {
        for (let k = 0; k < N; k++) {
          const q = (i: number, rad: number) => put([pts[i][0] * rad, pts[i][1] * rad, e * end], [0, 0, e], 0.75 + pts[i][0] * 0.25 * (rad === r ? 0.98 : 0.9), 0.5 + pts[i][1] * 0.5 * (rad === r ? 0.98 : 0.9))
          if (e > 0) { q(k, hole); q(k, r); q(k + 1, r); q(k, hole); q(k + 1, r); q(k + 1, hole) } else { q(k, hole); q(k + 1, r); q(k, r); q(k, hole); q(k + 1, hole); q(k + 1, r) }
        }
        wall(hole, end - deep, end, -1)
        disc(hole, end - deep, 0.6)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.computeBoundingSphere()
  // (en el módulo cada rollo tiene la misma cantidad de triángulos: por la cara tocada se sabe cuál es)
  g.userData = { numbers: rolls.map((b) => b.n), tris: rolls.length ? pos.length / 9 / rolls.length : 0 }
  return g
}

const store = new Map<string, THREE.BufferGeometry>()
const idOf = (l: RollUnit[]) => l.map((b) => `${b.n}.${b.col}.${b.row}.${b.slot}`).join('_')

/** Los rollos de una pila (los de `rolls`; `all` son todos, que tapan aunque vayan en otra malla). */
export function rollsGeometry(part: 'tela' | 'tubo', s: RollPile, dia: number, rolls: RollUnit[], all: RollUnit[] = rolls, light = false) {
  const key = `${part}${light ? '-l' : ''}-${s.cols}x${s.rows}-${s.w}x${s.d}x${dia}-${s.rotated ? 'f' : 'd'}-${idOf(rolls)}${!light || rolls.length === all.length ? '' : `|${idOf(all)}`}`
  return cached(store, key, () => build(part, s, dia, rolls, all, light), 160)
}
