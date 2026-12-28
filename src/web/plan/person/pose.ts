/**
 * EL ESQUELETO de la persona. El modelo 3D es una malla quieta (parada, con los brazos abiertos); acá
 * están sus articulaciones y cada pose, dicha con pocas cosas: dónde van las muñecas y los tobillos, para
 * dónde apuntan codos y rodillas, y cuánto se inclinan la cintura y la cabeza. Todo en metros, para una
 * persona de 1,75 m que mira hacia +Z (su izquierda es +X), con el piso en y = 0.
 */
import * as THREE from 'three'
import type { PersonPose } from '../../../shared/plan/person'

export type V3 = [number, number, number]
const v = (a: V3) => new THREE.Vector3(...a)
const side = (a: V3, s: 1 | -1) => new THREE.Vector3(a[0] * s, a[1], a[2])

/** Articulaciones del modelo como viene (las de la izquierda; la derecha es el espejo). */
export const REST = {
  shoulder: [0.175, 1.42, -0.045] as V3, elbow: [0.312, 1.14, -0.058] as V3, wrist: [0.435, 0.91, -0.012] as V3,
  knuckle: [0.462, 0.83, -0.002] as V3, finger: [0.472, 0.79, 0] as V3, tip: [0.483, 0.74, 0] as V3,
  hip: [0.095, 0.9, -0.03] as V3, knee: [0.155, 0.5, -0.02] as V3, ankle: [0.187, 0.095, -0.035] as V3,
  pelvis: [0, 0.92, -0.03] as V3, spine: [0, 1.04, -0.02] as V3, neck: [0, 1.5, -0.045] as V3,
}

interface Arm { to: V3; pole: V3; fingers: V3; thumb: V3; curl?: number; point?: boolean }
interface Leg { to: V3; pole?: V3; /** Punta para abajo (+), y girada hacia afuera, en grados. */ pitch?: number; out?: number }
interface PoseDef { move?: V3; pelvis?: V3; spine?: V3; head?: V3; armL: Arm; armR: Arm; legL: Leg; legR: Leg }

const mirror = (a: V3): V3 => [-a[0], a[1], a[2]]
const mirrorArm = (a: Arm): Arm => ({ ...a, to: mirror(a.to), pole: mirror(a.pole), fingers: mirror(a.fingers), thumb: mirror(a.thumb) })
const mirrorLeg = (l: Leg): Leg => ({ ...l, to: mirror(l.to), pole: l.pole && mirror(l.pole) })
const HANG: Arm = { to: [0.25, 0.872, 0.01], pole: [0.35, 0, -1], fingers: [-0.03, -1, 0.12], thumb: [-0.25, 0.1, 1], curl: 0.45 }
const STAND: Leg = { to: [0.115, 0.095, -0.035], out: 6 }
const legs = (l: Leg) => ({ legL: l, legR: mirrorLeg(l) })
const arms = (a: Arm) => ({ armL: a, armR: mirrorArm(a) })

export const POSES: Record<PersonPose, PoseDef> = {
  parado: { ...arms(HANG), ...legs(STAND) },
  caminando: {
    move: [0, -0.03, 0], spine: [3, 6, 0], pelvis: [0, -5, 0],
    armL: { ...HANG, to: [0.262, 0.93, -0.2], fingers: [0, -1, -0.1] }, armR: mirrorArm({ ...HANG, to: [0.245, 0.96, 0.22], fingers: [-0.05, -0.9, 0.5] }),
    legL: { to: [0.095, 0.115, 0.27], pitch: -16, out: 4 }, legR: { to: [-0.095, 0.17, -0.34], pitch: 36, out: 4 },
  },
  cintura: { ...arms({ to: [0.222, 1.0, -0.005], pole: [1, 0, -0.55], fingers: [-0.55, -0.35, 0.8], thumb: [-0.1, 0.5, -0.8], curl: 0.25 }), ...legs({ to: [0.155, 0.095, -0.035], out: 10 }) },
  senalando: {
    spine: [0, 8, 0], head: [-4, -10, 0], armL: HANG,
    armR: { to: [-0.27, 1.5, 0.56], pole: [-0.6, -1, 0], fingers: [-0.12, 0.12, 1], thumb: [0.6, 0.8, 0], curl: 1, point: true }, ...legs(STAND),
  },
  saludando: { head: [-3, 0, 0], armL: HANG, armR: { to: [-0.4, 1.64, 0.13], pole: [-0.6, -1, -0.1], fingers: [-0.12, 1, 0.05], thumb: [1, 0.1, 0.1], curl: 0.02 }, ...legs(STAND) },
  planilla: {
    head: [22, 4, 0], spine: [2, 0, 0],
    armL: { to: [0.2, 1.06, 0.225], pole: [0.7, -0.6, -0.6], fingers: [-0.85, 0.1, 0.5], thumb: [0.1, 0.9, 0.3], curl: 0.3 },
    armR: { to: [-0.115, 1.17, 0.235], pole: [-0.8, -0.6, -0.4], fingers: [0.5, -0.25, 0.75], thumb: [0.5, 0.85, 0], curl: 0.75 }, ...legs(STAND),
  },
  escaner: {
    head: [6, 4, 0], spine: [2, 6, 0], armL: HANG,
    armR: { to: [-0.12, 1.24, 0.36], pole: [-0.6, -1, -0.3], fingers: [0.05, -0.12, 1], thumb: [0.35, 0.95, 0.1], curl: 0.95 }, legL: { ...STAND, to: [0.115, 0.095, 0.05] }, legR: { ...mirrorLeg(STAND), to: [-0.12, 0.095, -0.13], out: 18 },
  },
  handy: {
    head: [4, -8, 0], armL: { to: [0.222, 1.0, -0.005], pole: [1, 0, -0.55], fingers: [-0.55, -0.35, 0.8], thumb: [-0.1, 0.5, -0.8], curl: 0.25 },
    armR: { to: [-0.12, 1.45, 0.17], pole: [-0.7, -1, 0], fingers: [0.35, 0.75, 0.3], thumb: [0.6, 0.1, -0.7], curl: 0.8 }, ...legs(STAND),
  },
  caja: { spine: [-5, 0, 0], ...arms({ to: [0.215, 1.0, 0.235], pole: [0.75, -0.4, -0.7], fingers: [-0.22, -0.25, 0.9], thumb: [-0.05, 1, 0.25], curl: 0.1 }), ...legs(STAND) },
  estante: {
    head: [-24, 0, 0], spine: [-4, 0, 0], move: [0, 0.035, 0], ...arms({ to: [0.205, 1.8, 0.3], pole: [0.9, -0.5, 0.3], fingers: [-0.12, 0.45, 0.85], thumb: [-0.2, 0.85, -0.45], curl: 0.1 }),
    legL: { to: [0.1, 0.13, 0.05], pitch: 16 }, legR: { to: [-0.11, 0.14, -0.13], pitch: 20 },
  },
  agachado: {
    move: [0, -0.4, -0.17], pelvis: [24, 0, 0], spine: [16, 0, 0], head: [-14, 0, 0],
    ...arms({ to: [0.245, 0.28, 0.4], pole: [0.8, 0.3, -0.6], fingers: [-0.18, -0.55, 0.75], thumb: [-0.05, 0.8, 0.55], curl: 0.1 }),
    legL: { to: [0.2, 0.095, 0.03], pole: [0.38, 0, 1], out: 16 }, legR: { to: [-0.2, 0.14, -0.13], pole: [-0.38, 0, 1], out: 16, pitch: 22 },
  },
  sentado: { move: [0, -0.36, -0.1], spine: [5, 0, 0], ...arms({ to: [0.15, 0.63, 0.17], pole: [0.8, 0, -0.7], fingers: [-0.05, -0.22, 1], thumb: [-1, 0.15, 0], curl: 0.15 }), ...legs({ to: [0.15, 0.095, 0.31], out: 8 }) },
  zorra: {
    spine: [7, 0, 0], pelvis: [4, 0, 0], move: [0, -0.02, 0], ...arms({ to: [0.12, 1.0, 0.36], pole: [0.8, -0.5, -0.6], fingers: [0.05, -0.1, 1], thumb: [-1, 0.1, 0], curl: 1 }),
    legL: { to: [0.095, 0.11, 0.17], pitch: -8 }, legR: { to: [-0.095, 0.15, -0.3], pitch: 30 },
  },
}

/* ------------------------------ De la pose a los giros ------------------------------ */

const deg = Math.PI / 180
const euler = (a: V3 | undefined) => new THREE.Quaternion().setFromEuler(new THREE.Euler((a?.[0] ?? 0) * deg, (a?.[1] ?? 0) * deg, (a?.[2] ?? 0) * deg, 'YXZ'))
/** Marco de una pieza: para dónde va y para dónde mira. */
function frame(dir: THREE.Vector3, look: THREE.Vector3): THREE.Quaternion {
  const x = dir.clone().normalize(), y = look.clone().addScaledVector(x, -look.dot(x))
  if (y.lengthSq() < 1e-6) y.set(0.01, 1, 0.02).addScaledVector(x, -x.y)
  y.normalize()
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)))
}
const turn = (from: THREE.Quaternion, to: THREE.Quaternion) => to.clone().multiply(from.clone().invert())

/** Codo o rodilla: dados el hombro, la muñeca y para dónde se dobla. */
function bend(a: THREE.Vector3, c: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): { mid: THREE.Vector3; end: THREE.Vector3 } {
  const dir = c.clone().sub(a), d = Math.min(dir.length(), (l1 + l2) * 0.9985)
  dir.normalize()
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x))
  const p = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize()
  return { mid: a.clone().addScaledVector(dir, x).addScaledVector(p, h), end: a.clone().addScaledVector(dir, d) }
}

/** Una articulación: el punto alrededor del que gira (en el modelo quieto) y cuánto. */
export interface Joint { at: THREE.Vector3; q: THREE.Quaternion }
export interface Limb { root: Joint; mid: Joint; end: Joint }
export interface Rig {
  pelvis: Joint; move: THREE.Vector3; spine: Joint; neck: Joint
  /** [izquierda, derecha] */
  arms: [Limb, Limb]; legs: [Limb, Limb]
  /** Cuánto se cierran los dedos y si el índice queda estirado. */
  curl: [number, number]; point: [boolean, boolean]
  /** Dónde queda cada articulación (para el dibujito de la pose). */
  joints: Record<string, THREE.Vector3>
}

export function rigOf(id: PersonPose): Rig {
  const P = POSES[id], pelvis = { at: v(REST.pelvis), q: euler(P.pelvis) }, spine = { at: v(REST.spine), q: euler(P.spine) }, neck = { at: v(REST.neck), q: euler(P.head) }, move = v(P.move ?? [0, 0, 0])
  // de la persona ya inclinada al modelo quieto, y al revés
  const fromPelvis = (p: THREE.Vector3) => p.clone().sub(move).sub(pelvis.at).applyQuaternion(pelvis.q.clone().invert()).add(pelvis.at)
  const fromSpine = (p: THREE.Vector3) => fromPelvis(p).sub(spine.at).applyQuaternion(spine.q.clone().invert()).add(spine.at)
  const toPelvis = (p: THREE.Vector3) => p.clone().sub(pelvis.at).applyQuaternion(pelvis.q).add(pelvis.at).add(move)
  const toSpine = (p: THREE.Vector3) => toPelvis(p.clone().sub(spine.at).applyQuaternion(spine.q).add(spine.at))
  const trunk = pelvis.q.clone().multiply(spine.q).invert(), base = pelvis.q.clone().invert()
  const joints: Rig['joints'] = { pelvis: toPelvis(pelvis.at), neck: toSpine(neck.at), head: toSpine(neck.at.clone().add(new THREE.Vector3(0, 0.14, 0.03).applyQuaternion(neck.q))) }

  const arm = (A: Arm, s: 1 | -1, key: string): Limb => {
    const S = side(REST.shoulder, s), E = side(REST.elbow, s), W = side(REST.wrist, s), T = side(REST.tip, s)
    const pole = v(A.pole).applyQuaternion(trunk)
    const { mid, end } = bend(S, fromSpine(v(A.to)), S.distanceTo(E), E.distanceTo(W), pole)
    // el codo del modelo quieto apunta para atrás
    const back = new THREE.Vector3(0, 0, -1)
    const q1 = turn(frame(E.clone().sub(S), back), frame(mid.clone().sub(S), pole)), q2 = turn(frame(W.clone().sub(E), back), frame(end.clone().sub(mid), pole))
    const q3 = turn(frame(T.clone().sub(W), new THREE.Vector3(0, 0, 1)), frame(v(A.fingers).applyQuaternion(trunk), v(A.thumb).applyQuaternion(trunk)))
    joints[`shoulder${key}`] = toSpine(S); joints[`elbow${key}`] = toSpine(mid); joints[`wrist${key}`] = toSpine(end)
    joints[`hand${key}`] = toSpine(end.clone().add(T.clone().sub(W).applyQuaternion(q3)))
    return { root: { at: S, q: q1 }, mid: { at: E, q: q1.clone().invert().multiply(q2) }, end: { at: W, q: q2.clone().invert().multiply(q3) } }
  }
  const leg = (G: Leg, s: 1 | -1, key: string): Limb => {
    const S = side(REST.hip, s), E = side(REST.knee, s), W = side(REST.ankle, s), fwd = new THREE.Vector3(0, 0, 1)
    const pole = v(G.pole ?? [s * 0.08, 0, 1]).applyQuaternion(base)
    const { mid, end } = bend(S, fromPelvis(v(G.to)), S.distanceTo(E), E.distanceTo(W), pole)
    const q1 = turn(frame(E.clone().sub(S), fwd), frame(mid.clone().sub(S), pole)), q2 = turn(frame(W.clone().sub(E), fwd), frame(end.clone().sub(mid), pole))
    const q3 = base.clone().multiply(euler([G.pitch ?? 0, s * (G.out ?? 0), 0]))
    joints[`hip${key}`] = toPelvis(S); joints[`knee${key}`] = toPelvis(mid); joints[`ankle${key}`] = toPelvis(end)
    joints[`toe${key}`] = toPelvis(end.clone().add(new THREE.Vector3(0, -0.06, 0.16).applyQuaternion(q3)))
    return { root: { at: S, q: q1 }, mid: { at: E, q: q1.clone().invert().multiply(q2) }, end: { at: W, q: q2.clone().invert().multiply(q3) } }
  }
  return {
    pelvis, move, spine, neck, arms: [arm(P.armL, 1, 'L'), arm(P.armR, -1, 'R')], legs: [leg(P.legL, 1, 'L'), leg(P.legR, -1, 'R')],
    curl: [P.armL.curl ?? 0, P.armR.curl ?? 0], point: [!!P.armL.point, !!P.armR.point], joints,
  }
}

/** Matriz de la cabeza (para el casco) y de cada mano (para lo que lleva), a partir del modelo quieto. */
export function headMatrix(r: Rig): THREE.Matrix4 { return chain([r.pelvis, r.spine, r.neck], r.move) }
export function handMatrix(r: Rig, i: 0 | 1): THREE.Matrix4 { const a = r.arms[i]; return chain([r.pelvis, r.spine, a.root, a.mid, a.end], r.move) }
function chain(js: Joint[], move: THREE.Vector3): THREE.Matrix4 {
  const M = new THREE.Matrix4().makeTranslation(move.x, move.y, move.z)
  for (const j of js) M.multiply(new THREE.Matrix4().makeTranslation(j.at.x, j.at.y, j.at.z)).multiply(new THREE.Matrix4().makeRotationFromQuaternion(j.q)).multiply(new THREE.Matrix4().makeTranslation(-j.at.x, -j.at.y, -j.at.z))
  return M
}
