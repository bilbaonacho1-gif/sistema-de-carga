/**
 * EL CUERPO en cada pose. Se toma la malla del modelo, se decide de qué parte es cada punto (cuánto está
 * "más allá" del hombro, del codo, de la rodilla…) y se lo gira alrededor de cada articulación, de la punta
 * hacia el centro. Como cada punto gira de a poco, los codos y las rodillas doblan sin achicarse.
 * El resultado se guarda: diez personas en la misma pose comparten la geometría.
 */
import * as THREE from 'three'
import type { PersonPose } from '../../../shared/plan/person'
import { REST, rigOf, type Joint, type Rig } from './pose'

const HEIGHT = 1.75
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** Las partes que se pintan distinto. */
export type Region = 'skin' | 'shirt' | 'pants' | 'shoes'
interface Part {
  region: Region
  index: Uint32Array
  pos: Float32Array
  nor: Float32Array
  uv: Float32Array
  /** Por punto: hombro, codo, muñeca, dedos, cadera, rodilla, tobillo, cintura, cuello. */
  w: Float32Array
}
const N = 9

/** Cuánto pertenece un punto a cada parte del cuerpo. */
function weigh(region: Region, x0: number, y: number, z: number, out: Float32Array, o: number) {
  const x = Math.abs(x0), S = REST.shoulder, E = REST.elbow, W = REST.wrist, K = REST.knuckle
  // el brazo: debajo de la axila está separado del cuerpo; arriba, se pasa de a poco del hombro al pecho
  const up = smooth(1.27, 1.42, y), half = 0.012 + up * 0.05
  const arm = region === 'pants' || region === 'shoes' || (region === 'skin' && y > 1.44) ? 0 : smooth(0.182 - up * 0.012 - half, 0.182 - up * 0.012 + half, x)
  const along = (a: readonly number[], b: readonly number[]) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return ((x - b[0]) * dx + (y - b[1]) * dy) / l }
  out[o] = arm
  out[o + 1] = arm * smooth(-0.05, 0.05, along(S, E))
  out[o + 2] = region === 'skin' ? arm * smooth(-0.02, 0.02, along(E, W)) : 0
  // los dedos (el pulgar, adelante, no se cierra)
  out[o + 3] = region === 'skin' ? arm * smooth(-0.012, 0.02, along(W, K)) * (1 - smooth(0.032, 0.046, z)) : 0
  const low = arm > 0 && y < 1.27 ? 0 : 1
  const leg = low * (1 - smooth(0.8, 0.99, y)) * smooth(0, 0.045, x)
  out[o + 4] = region === 'shoes' ? 1 : leg
  out[o + 5] = region === 'shoes' ? 1 : low * (1 - smooth(0.43, 0.57, y))
  out[o + 6] = region === 'shoes' ? 1 : 0
  out[o + 7] = Math.max(smooth(0.94, 1.16, y), arm)
  out[o + 8] = region === 'skin' ? smooth(1.46, 1.55, y) * (1 - arm) : 0
}

/** Suaviza el paso del pecho al brazo siguiendo la malla, para que la axila no haga pliegues. */
function relax(p: Part, passes: number) {
  const n = p.pos.length / 3, ids = new Int32Array(n), seen = new Map<string, number>()
  for (let i = 0; i < n; i++) { const k = `${Math.round(p.pos[i * 3] * 5000)},${Math.round(p.pos[i * 3 + 1] * 5000)},${Math.round(p.pos[i * 3 + 2] * 5000)}`; let id = seen.get(k); if (id === undefined) { id = seen.size; seen.set(k, id) } ids[i] = id }
  const m = seen.size
  for (const c of [0, 1, 4, 7]) {
    let val = new Float32Array(m)
    for (let i = 0; i < n; i++) val[ids[i]] = p.w[i * N + c]
    for (let s = 0; s < passes; s++) {
      const sum = new Float32Array(m), cnt = new Float32Array(m)
      for (let t = 0; t < p.index.length; t += 3) for (let e = 0; e < 3; e++) { const a = ids[p.index[t + e]], b = ids[p.index[t + ((e + 1) % 3)]]; sum[a] += val[b]; sum[b] += val[a]; cnt[a]++; cnt[b]++ }
      const next = new Float32Array(m)
      for (let i = 0; i < m; i++) next[i] = cnt[i] ? val[i] * 0.5 + (sum[i] / cnt[i]) * 0.5 : val[i]
      val = next
    }
    for (let i = 0; i < n; i++) p.w[i * N + c] = val[ids[i]]
  }
}

export interface Body { parts: Part[]; skinMap: THREE.Texture; clothMap: THREE.Texture; skinNormal: THREE.Texture | null; clothNormal: THREE.Texture | null }

/** Lee el modelo una sola vez: a 1,75 m, con los pies en el piso, separado en piel, camisa, pantalón y zapatos. */
export function readBody(scene: THREE.Object3D): Body {
  scene.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(scene), k = HEIGHT / (box.max.y - box.min.y || 1), cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2
  const parts: Part[] = [], maps: Record<string, THREE.MeshStandardMaterial> = {}
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const g = mesh.geometry, cloth = /ropa/i.test(mesh.name)
    maps[cloth ? 'cloth' : 'skin'] = mesh.material as THREE.MeshStandardMaterial
    const P = g.attributes.position, NO = g.attributes.normal, U = g.attributes.uv, n = P.count
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), p = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld)
    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld)
      pos[i * 3] = (p.x - cx) * k; pos[i * 3 + 1] = (p.y - box.min.y) * k; pos[i * 3 + 2] = (p.z - cz) * k
      p.fromBufferAttribute(NO, i).applyMatrix3(nm).normalize().toArray(nor, i * 3)
      uv[i * 2] = U.getX(i); uv[i * 2 + 1] = U.getY(i)
    }
    // de qué parte es cada triángulo: en la ropa lo dice la textura; de la piel quedan la cabeza y las manos (lo demás va tapado)
    const idx = g.index!, lists: Partial<Record<Region, number[]>> = {}
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2)
      let r: Region | null
      if (cloth) r = uv[a * 2 + 1] > 0.54 ? 'shirt' : uv[a * 2] > 0.545 ? 'pants' : 'shoes'
      else { const X = Math.abs(pos[a * 3]), Y = pos[a * 3 + 1]; r = (Y > 1.462 && X < (Y > 1.54 ? 0.13 : 0.078)) || (X > 0.39 && Y < 0.97) ? 'skin' : null }
      if (r) (lists[r] ??= []).push(a, b, c)
    }
    for (const [region, list] of Object.entries(lists) as [Region, number[]][]) {
      const map = new Map<number, number>(), index = new Uint32Array(list.length)
      list.forEach((old, i) => { let q = map.get(old); if (q === undefined) { q = map.size; map.set(old, q) } index[i] = q })
      const m = map.size, part: Part = { region, index, pos: new Float32Array(m * 3), nor: new Float32Array(m * 3), uv: new Float32Array(m * 2), w: new Float32Array(m * N) }
      for (const [old, q] of map) {
        part.pos.set(pos.subarray(old * 3, old * 3 + 3), q * 3); part.nor.set(nor.subarray(old * 3, old * 3 + 3), q * 3); part.uv.set(uv.subarray(old * 2, old * 2 + 2), q * 2)
        weigh(region, pos[old * 3], pos[old * 3 + 1], pos[old * 3 + 2], part.w, q * N)
      }
      if (region === 'shirt') relax(part, 4)
      parts.push(part)
    }
  })
  return { parts, skinMap: maps.skin.map!, clothMap: maps.cloth.map!, skinNormal: maps.skin.normalMap, clothNormal: maps.cloth.normalMap }
}

/* ------------------------------ Doblar la malla ------------------------------ */

const I = new THREE.Quaternion(), Q = new THREE.Quaternion()
function rotate(p: THREE.Vector3, n: THREE.Vector3, j: Joint, w: number) {
  if (w <= 0.001) return
  Q.copy(I).slerp(j.q, w)
  p.sub(j.at).applyQuaternion(Q).add(j.at); n.applyQuaternion(Q)
}

function poser(r: Rig) {
  // los dedos se cierran en dos tramos, hacia la palma (que en el modelo quieto mira al cuerpo)
  const fingers = ([0, 1] as const).map((i) => {
    const s = i === 0 ? 1 : -1, ax = new THREE.Vector3(0, 0, 1), a = -s * r.curl[i] * 1.25
    return [{ at: new THREE.Vector3(REST.finger[0] * s, REST.finger[1], REST.finger[2]), q: new THREE.Quaternion().setFromAxisAngle(ax, a * 1.1) }, { at: new THREE.Vector3(REST.knuckle[0] * s, REST.knuckle[1], REST.knuckle[2]), q: new THREE.Quaternion().setFromAxisAngle(ax, a) }] as [Joint, Joint]
  })
  return (p: THREE.Vector3, n: THREE.Vector3, w: Float32Array, o: number) => {
    const i = p.x >= 0 ? 0 : 1, A = r.arms[i], L = r.legs[i]
    if (w[o] > 0) {
      const f = r.point[i] && p.z > 0.006 ? 0 : w[o + 3]
      if (f > 0) { rotate(p, n, fingers[i][0], f * (1 - smooth(REST.finger[1] - 0.012, REST.finger[1] + 0.012, p.y))); rotate(p, n, fingers[i][1], f) }
      rotate(p, n, A.end, w[o + 2]); rotate(p, n, A.mid, w[o + 1]); rotate(p, n, A.root, w[o])
    }
    if (w[o + 4] > 0) { rotate(p, n, L.end, w[o + 6]); rotate(p, n, L.mid, w[o + 5]); rotate(p, n, L.root, w[o + 4]) }
    rotate(p, n, r.neck, w[o + 8]); rotate(p, n, r.spine, w[o + 7]); rotate(p, n, r.pelvis, 1); p.add(r.move)
  }
}

/** Debajo del casco el pelo va aplastado: lo que sobresale se mete adentro. */
function underHelmet(p: THREE.Vector3) {
  if (p.y < 1.665) return
  const c = [0, 1.665, -0.02], r = [0.088, 0.09, 0.106], d = Math.hypot((p.x - c[0]) / r[0], (p.y - c[1]) / r[1], (p.z - c[2]) / r[2])
  if (d > 1) { const t = 1 / d, f = smooth(1.665, 1.69, p.y); p.set(p.x * (1 + (t - 1) * f), c[1] + (p.y - c[1]) * (1 + (t - 1) * f), c[2] + (p.z - c[2]) * (1 + (t - 1) * f)) }
}

export interface Posed { rig: Rig; skin: THREE.BufferGeometry; shirt: THREE.BufferGeometry; pants: THREE.BufferGeometry; shoes: THREE.BufferGeometry; vest: THREE.BufferGeometry }

function bake(part: Part, r: Rig, hat: boolean): THREE.BufferGeometry {
  const put = poser(r), n = part.pos.length / 3, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), p = new THREE.Vector3(), q = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    p.fromArray(part.pos, i * 3); q.fromArray(part.nor, i * 3)
    if (hat && part.region === 'skin') underHelmet(p)
    put(p, q, part.w, i * N)
    p.toArray(pos, i * 3); q.normalize().toArray(nor, i * 3)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(part.uv, 2)); g.setIndex(new THREE.BufferAttribute(part.index, 1))
  return g
}

/** El chaleco: el torso de la camisa, un poco más afuera, con la textura puesta de frente (la forma la recorta la textura). */
export const VEST_BOX = { x: 0.24, y0: 0.88, y1: 1.54 }
function bakeVest(shirt: Part, r: Rig): THREE.BufferGeometry {
  const put = poser(r), pos: number[] = [], nor: number[] = [], uv: number[] = [], p = new THREE.Vector3(), q = new THREE.Vector3(), I = shirt.index
  for (let t = 0; t < I.length; t += 3) {
    const v = [I[t], I[t + 1], I[t + 2]]
    if (v.some((i) => shirt.w[i * N] > 0.8 || (shirt.pos[i * 3 + 1] < 1.27 && shirt.w[i * N] > 0.3))) continue
    // adelante o atrás, según el triángulo entero
    const back = v.reduce((a, i) => a + shirt.nor[i * 3 + 2], 0) < 0
    for (const i of v) {
      p.fromArray(shirt.pos, i * 3); q.fromArray(shirt.nor, i * 3)
      uv.push(0.25 + (p.x / VEST_BOX.x) * 0.25 + (back ? 0.5 : 0), (p.y - VEST_BOX.y0) / (VEST_BOX.y1 - VEST_BOX.y0))
      p.addScaledVector(q, 0.016)
      put(p, q, shirt.w, i * N); pos.push(p.x, p.y, p.z); q.normalize(); nor.push(q.x, q.y, q.z)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return g
}

const posed = new Map<string, Posed>()
/** La persona en una pose (se calcula una vez y se comparte). */
export function poseBody(body: Body, pose: PersonPose, hat: boolean): Posed {
  const key = `${pose}${hat ? '+casco' : ''}`
  let g = posed.get(key)
  if (!g) {
    const rig = rigOf(pose), of = (region: Region) => { const p = body.parts.find((x) => x.region === region)!; return bake(p, rig, hat) }
    const twin = posed.get(`${pose}${hat ? '' : '+casco'}`)
    g = { rig, skin: of('skin'), shirt: twin?.shirt ?? of('shirt'), pants: twin?.pants ?? of('pants'), shoes: twin?.shoes ?? of('shoes'), vest: twin?.vest ?? bakeVest(body.parts.find((x) => x.region === 'shirt')!, rig) }
    posed.set(key, g)
  }
  return g
}
