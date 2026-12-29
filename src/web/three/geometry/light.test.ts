import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { BeamProfile, PalletType } from '../../../shared/rack/types'
import { shadowStamp } from '../../plan/ShadowKeeper'
import { kindBeamGeometry } from './beams'
import { lightBoxesGeometry } from './light'
import { boxesGeometry } from './parts'
import { rollsGeometry } from './rolls'

const pallet = { id: 'arlog', name: 'ARLOG', front: 1000, deep: 1200, height: 145 } as PalletType
const pile = { cols: 3, rows: 3, w: 330, d: 400, rotated: false }
const units = (cols: number, rows: number, slots: number) => Array.from({ length: cols * rows * slots }, (_, i) => ({ n: i + 1, col: i % cols, row: Math.floor(i / cols) % rows, slot: Math.floor(i / (cols * rows)) }))
const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3
/** Cada triángulo tiene que mirar para el mismo lado que su normal (si no, no se ve). */
function facing(g: THREE.BufferGeometry) {
  const P = g.getAttribute('position'), N = g.getAttribute('normal'), v = (i: number) => new THREE.Vector3().fromBufferAttribute(P, i)
  for (let i = 0; i < P.count; i += 3) {
    const a = v(i), n = v(i + 1).sub(a).cross(v(i + 2).sub(a))
    if (n.length() < 1e-9) continue
    if (n.normalize().dot(new THREE.Vector3().fromBufferAttribute(N, i)) < 0.5) return false
  }
  return true
}
const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox! }
const same = (a: THREE.Box3, b: THREE.Box3, tol: number) => a.min.distanceTo(b.min) < tol && a.max.distanceTo(b.max) < tol
/** Qué se ve desde un punto: dónde pega el rayo y qué pedacito del dibujo toca. */
function look(g: THREE.BufferGeometry, from: [number, number, number], dir: [number, number, number]) {
  const r = new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...dir).normalize())
  return r.intersectObject(new THREE.Mesh(g, new THREE.MeshBasicMaterial()))[0]
}

describe('piezas livianas del depósito', () => {
  it('la pila de cartones ocupa lo mismo, con muchos menos triángulos', () => {
    const all = units(3, 3, 4), full = boxesGeometry(pallet, pile, 300, all), light = lightBoxesGeometry(pile, 300, all, all)
    expect(tris(light)).toBeLessThan(tris(full) / 10)
    expect(facing(light)).toBe(true)
    expect(same(box(light), box(full), 0.001)).toBe(true)
  })
  it('cada cartón muestra el mismo pedazo de dibujo que el del módulo', () => {
    const all = units(3, 3, 2), full = boxesGeometry(pallet, pile, 300, all), light = lightBoxesGeometry(pile, 300, all, all)
    for (const [from, dir] of [[[0.1, 0.2, 3], [0, 0, -1]], [[-0.4, 0.4, -3], [0, 0, 1]], [[3, 0.08, 0.3], [-1, 0, 0]], [[-3, 0.5, -0.45], [1, 0, 0]], [[0.4, 3, 0.1], [0, -1, 0]]] as [[number, number, number], [number, number, number]][]) {
      const a = look(full, from, dir), b = look(light, from, dir)
      expect(b.point.distanceTo(a.point)).toBeLessThan(0.002)
      expect(b.uv!.distanceTo(a.uv!)).toBeLessThan(0.01)
    }
  })
  it('un cartón con lugar vacío al lado muestra ese costado; el de otro peso tapa igual', () => {
    const all = units(3, 1, 1), one = [all[0]], solo = lightBoxesGeometry(pile, 300, one, one), beside = lightBoxesGeometry(pile, 300, one, all)
    expect(tris(solo)).toBe(6 * 4)
    expect(tris(beside)).toBe(5 * 4)
  })
  it('los rollos ocupan lo mismo en los dos sentidos', () => {
    for (const rotated of [false, true]) {
      const s = { ...pile, rotated }, all = units(3, 3, 4)
      const [full, light] = [false, true].map((l) => (['tela', 'tubo'] as const).map((p) => rollsGeometry(p, s, 300, all, all, l)))
      expect(tris(light[0]) + tris(light[1])).toBeLessThan((tris(full[0]) + tris(full[1])) / 3)
      for (const g of [...full, ...light]) expect(facing(g)).toBe(true)
      expect(same(box(light[0]), box(full[0]), 0.02)).toBe(true)
      // el tubo asoma de la tela en las dos puntas, sin pasarse del largo del rollo
      const axis = rotated ? 'x' : 'z', L = (rotated ? 3 * 0.33 : 3 * 0.4) / 2
      expect(box(full[1]).max[axis]).toBeGreaterThan(box(full[0]).max[axis])
      expect(box(full[1]).max[axis]).toBeLessThanOrEqual(L)
      // y ningún rollo se sale de su lugar (el borde suelto no toca al de al lado)
      const one = box(rollsGeometry('tela', s, 300, [all[0]]))
      expect(one.max.y - one.min.y).toBeLessThanOrEqual(0.3)
    }
  })
  it('tocando un rollo se sabe cuál es', () => {
    const s = { ...pile, rotated: false }, all = units(3, 3, 4)
    for (const p of ['tela', 'tubo'] as const) {
      const g = rollsGeometry(p, s, 300, all)
      expect(g.userData.tris * all.length).toBe(tris(g))
    }
  })
  it('las vigas miden igual y pesan menos', () => {
    for (const [kind, height, depth] of [['cajon', 100, 56], ['sigma', 130, 50], ['zeta', 128, 68]] as const) for (const back of [false, true]) {
      const beam = { id: kind, name: kind, kind, height, depth } as unknown as BeamProfile
      const full = kindBeamGeometry(beam, back), light = kindBeamGeometry(beam, back, true)
      expect(tris(light)).toBeLessThan(tris(full) / 2)
      expect(facing(light)).toBe(true)
      expect(same(box(light), box(full), 0.002)).toBe(true)
      // desde el pasillo se ve en el mismo lugar
      const a = look(full, [0.1, 0.01, 1], [0, 0, -1]), b = look(light, [0.1, 0.01, 1], [0, 0, -1])
      expect(b.point.distanceTo(a.point)).toBeLessThan(0.001)
    }
  })
})

describe('la sombra', () => {
  it('se rehace sólo cuando cambia algo que la hace', () => {
    const scene = new THREE.Scene(), mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()), floor = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial())
    const copies = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2), light = new THREE.DirectionalLight()
    mesh.castShadow = copies.castShadow = light.castShadow = true
    scene.add(mesh, floor, copies, light, light.target)
    const stamp = () => { scene.updateMatrixWorld(); return shadowStamp(scene) }
    let last = stamp()
    const changed = () => { const now = stamp(), yes = now !== last; last = now; return yes }
    expect(changed()).toBe(false)
    floor.position.x = 3; expect(changed()).toBe(false) // el piso no hace sombra
    mesh.position.x = 0.01; expect(changed()).toBe(true)
    copies.setMatrixAt(1, new THREE.Matrix4().makeTranslation(2, 0, 0)); copies.instanceMatrix.needsUpdate = true; expect(changed()).toBe(true)
    light.position.x = 5; expect(changed()).toBe(true)
    mesh.visible = false; expect(changed()).toBe(true)
    scene.remove(copies); expect(changed()).toBe(true)
    expect(changed()).toBe(false)
  })
})
