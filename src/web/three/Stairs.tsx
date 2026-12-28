/**
 * ESCALERA (objeto propio): peldaños parejos entre el piso y el alto, con laterales (zancas) y
 * baranda. Cerrada, es un bloque escalonado; abierta ("vacío abajo"), sólo los peldaños sobre las
 * zancas. Los peldaños van de un color y la estructura (zancas, bloque, baranda) de otro.
 * Sube a lo largo del largo: arranca en un extremo y llega al alto en el otro.
 */
import * as THREE from 'three'
import { useMemo } from 'react'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { ObjectShape } from '../../shared/plan/types'
import { stairSteps } from '../../shared/plan/edit'

const mm = (n: number) => n / 1000
const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rotZ = 0) => {
  const g = new THREE.BoxGeometry(sx, sy, sz)
  if (rotZ) g.rotateZ(rotZ)
  g.translate(cx, cy, cz)
  return g
}
const merge = (parts: THREE.BufferGeometry[]) => (parts.length ? mergeGeometries(parts, false)! : new THREE.BufferGeometry())

/** Las dos mallas de la escalera (peldaños y estructura), centradas en el objeto, apoyadas en y = 0. Medidas del objeto en mm. */
export function stairsGeometry(o: Pick<ObjectShape, 'w' | 'd' | 'h' | 'steps' | 'open'>): { treads: THREE.BufferGeometry; frame: THREE.BufferGeometry } {
  const L = mm(o.w), D = mm(o.d), H = mm(o.h), n = stairSteps(o)
  const t = L / n, r = H / n
  const x0 = -L / 2
  const treadT = Math.min(0.04, r * 0.4)
  const treads: THREE.BufferGeometry[] = [], frame: THREE.BufferGeometry[] = []
  for (let i = 0; i < n; i++) {
    const top = (i + 1) * r
    // el peldaño: una chapa sobre cada escalón
    treads.push(box(x0 + (i + 0.5) * t, top - treadT / 2, 0, t - 0.004, treadT, D - 0.004))
    // cerrada: el bloque de abajo de cada escalón, hasta el final del largo
    if (!o.open) frame.push(box(x0 + i * t + (L - i * t) / 2, (top - treadT) / 2, 0, L - i * t, top - treadT, D))
  }
  if (o.open) {
    // zancas: dos planchuelas inclinadas de punta a punta, justo debajo de los peldaños
    const len = Math.hypot(L, H), ang = Math.atan2(H, L), th = Math.min(0.12, Math.max(0.06, r * 0.7))
    for (const z of [-(D / 2 - 0.02), D / 2 - 0.02]) frame.push(box(0, H / 2 + r / 2 - treadT - th / 2, z, len, th, 0.04, ang))
  }
  // baranda a los dos lados: parantes cada dos peldaños y el pasamanos a 0,9 m sobre el peldaño
  const rail = 0.9, every = Math.max(1, Math.round(0.9 / t))
  const posts = Array.from({ length: n }, (_, i) => i).filter((i) => i % every === 0 || i === n - 1)
  for (const z of [-(D / 2 - 0.03), D / 2 - 0.03]) {
    for (const i of posts) { const x = x0 + (i + 0.5) * t, y = (i + 1) * r; frame.push(box(x, y + rail / 2, z, 0.03, rail, 0.03)) }
    const xa = x0 + 0.5 * t, ya = r + rail, xb = x0 + (n - 0.5) * t, yb = n * r + rail
    frame.push(box((xa + xb) / 2, (ya + yb) / 2, z, Math.hypot(xb - xa, yb - ya) + 0.03, 0.04, 0.04, Math.atan2(yb - ya, xb - xa)))
  }
  return { treads: merge(treads), frame: merge(frame) }
}

/** La escalera en el 3D: dos mallas (peldaños y estructura). El grupo recibe los eventos (arrastre, selección). */
export function Stairs({ o, selected, selectedMaterial, ...rest }: { o: ObjectShape; selected?: boolean; selectedMaterial?: THREE.Material } & Record<string, unknown>) {
  const geo = useMemo(() => stairsGeometry(o), [o.w, o.d, o.h, o.steps, o.open])
  const mats = useMemo(() => ({
    treads: new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.75, metalness: 0.15 }),
    frame: new THREE.MeshStandardMaterial({ color: o.color2 ?? '#30353c', roughness: 0.6, metalness: 0.3 }),
  }), [o.color, o.color2])
  return (
    <group {...rest}>
      <mesh geometry={geo.treads} material={selected && selectedMaterial ? selectedMaterial : mats.treads} castShadow receiveShadow />
      <mesh geometry={geo.frame} material={selected && selectedMaterial ? selectedMaterial : mats.frame} castShadow receiveShadow />
    </group>
  )
}
