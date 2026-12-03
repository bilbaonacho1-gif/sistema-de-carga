/**
 * Columnas y bases con detalle, modeladas en Blender (tools/blender/piezas.py): dobleces con radio,
 * ranuras troqueladas con las puntas redondeadas, cantos matados y la tornillería con arandela,
 * tuerca y rosca. Se usan en el módulo (pocos racks); con muchos racks sigue la versión liviana.
 *
 * Cada .glb trae un «tramo» de 75 mm con una fila de agujeros (se apila hacia arriba), un «liso» de
 * 1 m sin agujeros (se estira), la «tapa» de arriba, la «base» y la «tornilleria».
 * Mientras se descargan, el programa dibuja la columna de siempre.
 */
import { useSyncExternalStore } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { VISUAL } from '../../../shared/rack/technicalSpecs'
import type { UprightProfile } from '../../../shared/rack/types'
import { COLORS, m } from '../materials'
import p80 from '../models/columna-P80.glb?url'
import p100 from '../models/columna-P100.glb?url'
import p120 from '../models/columna-P120.glb?url'
import { cached, paint } from './utils'

/** Los perfiles que tienen modelo, con las medidas con que se modelaron. */
const MODELS: Record<string, { url: string; faceWidth: number; depth: number; thickness: number }> = {
  P80: { url: p80, faceWidth: 90, depth: 64, thickness: 2 },
  P100: { url: p100, faceWidth: 110, depth: 64, thickness: 2 },
  P120: { url: p120, faceWidth: 130.6, depth: 64, thickness: 2.5 },
}

interface Parts { tramo: THREE.BufferGeometry; liso: THREE.BufferGeometry; tapa: THREE.BufferGeometry; base: THREE.BufferGeometry; tornilleria: THREE.BufferGeometry }

const parts = new Map<string, Parts>()
const loading = new Set<string>()
const listeners = new Set<() => void>()
let version = 0

function load(id: string) {
  if (parts.has(id) || loading.has(id)) return
  const model = MODELS[id]
  if (!model) return
  loading.add(id)
  new GLTFLoader().load(model.url, (gltf) => {
    const found: Partial<Parts> = {}
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const g = (mesh.geometry as THREE.BufferGeometry).clone()
      mesh.updateWorldMatrix(true, false)
      g.applyMatrix4(mesh.matrixWorld)
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name)
      found[mesh.name.split('.')[0] as keyof Parts] = g
    })
    if (found.tramo && found.liso && found.tapa && found.base && found.tornilleria) {
      parts.set(id, found as Parts)
      version++
      listeners.forEach((l) => l())
    }
  }, undefined, () => { /* sin el modelo queda la columna de siempre */ })
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** Si el perfil tiene modelo con detalle (y es el estándar, sin medidas cambiadas). */
function modelFor(profile: UprightProfile) {
  const model = MODELS[profile.id]
  if (!model || profile.shape) return null
  if (model.faceWidth !== profile.faceWidth || model.depth !== profile.depth || model.thickness !== profile.thickness) return null
  return model
}

/** Las piezas con detalle del perfil (las pide la primera vez); null mientras se descargan o si no hay modelo. */
export function useDetailedParts(profile: UprightProfile, enabled = true): Parts | null {
  useSyncExternalStore(subscribe, () => version)
  if (!enabled || !modelFor(profile)) return null
  load(profile.id)
  return parts.get(profile.id) ?? null
}

/** Junta geometrías indexadas sin desarmarlas (una columna alta lleva muchos tramos iguales). */
function mergeIndexed(list: THREE.BufferGeometry[]) {
  const g = mergeGeometries(list, false)
  if (!g) throw new Error('No se pudo armar la columna')
  g.computeBoundingSphere()
  return g
}

const store = new Map<string, THREE.BufferGeometry>()
const baseStore = new Map<string, THREE.BufferGeometry>()

/** La columna con detalle: liso abajo, un tramo por cada fila de agujeros y liso arriba, con la tapa. */
export function detailedUprightGeometry(p: Parts, profile: UprightProfile, heightMm: number) {
  return cached(store, `det-${profile.id}-${heightMm}`, () => {
    const H = VISUAL.holes, half = H.pitch / 2
    const rows: number[] = []
    for (let y = H.startAt; y <= heightMm - H.endMargin; y += H.pitch) rows.push(y)
    const list: THREE.BufferGeometry[] = []
    const plain = (from: number, to: number) => {
      if (to - from < 0.01) return
      list.push(p.liso.clone().applyMatrix4(new THREE.Matrix4().makeScale(1, m(to - from), 1).setPosition(0, m(from), 0)))
    }
    // arranca arriba de la chapa de la base (abajo la base dobla con radio y la columna asomaría)
    const from = VISUAL.basePlate.thickness
    if (!rows.length) plain(from, heightMm)
    else {
      plain(from, rows[0] - half)
      for (const y of rows) list.push(p.tramo.clone().translate(0, m(y), 0))
      plain(rows[rows.length - 1] + half, heightMm)
    }
    list.push(p.tapa.clone().translate(0, m(heightMm), 0))
    return mergeIndexed(list)
  }, 8)
}

/** La base con detalle: la chapa en L pintada y la tornillería galvanizada (para el material con colores por vértice). */
export function detailedBaseGeometry(p: Parts, profile: UprightProfile) {
  return cached(baseStore, `detbase-${profile.id}`, () => mergeIndexed([paint(p.base.clone(), COLORS.red), paint(p.tornilleria.clone(), COLORS.galvanized)]), 8)
}
