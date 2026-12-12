/**
 * RACKS "HORNEADOS": el mismo modelo con todo el detalle, pero dibujado en pocas pasadas.
 *
 * El modelo del cotizador arma un objeto por pieza (miles por depósito) y cada uno es una orden
 * aparte para la placa de video. Acá cada estructura distinta se arma UNA vez, escondida; sus piezas
 * se funden en una malla por material y esa malla se repite (InstancedMesh) en todos los racks que
 * tienen esa misma estructura. Se ve igual y la placa trabaja cientos de veces menos.
 *
 * Lo que cambia respecto del modelo vivo: las piezas no entran animadas (StillModel) y los parantes van
 * livianos (LightModel). Para tocar piezas (un rack visto solo) se sigue usando el modelo vivo.
 */
import { invalidate } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ContextType } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { PlacedRack } from '../../shared/plan/depot'
import type { RackPlacement } from '../../shared/plan/types'
import type { RackStructure } from '../../shared/rack/types'
import { LightModel, StillModel } from '../three/Animated'
import { LoadCardsContext, RackModel, RackPickContext, ShowNotesContext, ShowWeightsContext, WallTieFramesContext } from '../three/RackModel'
import { spacersOn } from '../../shared/plan/wallTies'
import { placementMatrix } from './RackInstances'

interface Baked { geometry: THREE.BufferGeometry; material: THREE.Material; cast: boolean; receive: boolean }

const NO_PICK = { picked: null, onPick: () => {} }
const KEEP = ['position', 'normal', 'uv', 'color']

/** Funde todas las mallas de un grupo en una por material (en las coordenadas del grupo). */
function bake(root: THREE.Group): Baked[] {
  root.updateWorldMatrix(true, true)
  const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert()
  const local = new THREE.Matrix4()
  const groups = new Map<string, { material: THREE.Material; cast: boolean; receive: boolean; parts: THREE.BufferGeometry[] }>()
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry || Array.isArray(mesh.material)) return
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()
    for (const name of Object.keys(g.attributes)) if (!KEEP.includes(name)) g.deleteAttribute(name)
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    local.multiplyMatrices(inverse, mesh.matrixWorld)
    g.applyMatrix4(local)
    // una pieza espejada queda con las caras al revés: se dan vuelta
    if (local.determinant() < 0) {
      for (const name of Object.keys(g.attributes)) {
        const a = g.getAttribute(name) as THREE.BufferAttribute, n = a.itemSize, arr = a.array as Float32Array
        for (let i = 0; i + 3 * n <= arr.length; i += 3 * n) for (let k = 0; k < n; k++) { const t = arr[i + n + k]; arr[i + n + k] = arr[i + 2 * n + k]; arr[i + 2 * n + k] = t }
      }
    }
    const key = `${mesh.material.uuid}|${mesh.castShadow ? 1 : 0}${mesh.receiveShadow ? 1 : 0}|${Object.keys(g.attributes).sort().join()}`
    let group = groups.get(key)
    if (!group) { group = { material: mesh.material, cast: mesh.castShadow, receive: mesh.receiveShadow, parts: [] }; groups.set(key, group) }
    group.parts.push(g)
  })
  const out: Baked[] = []
  for (const g of groups.values()) {
    const geometry = g.parts.length === 1 ? g.parts[0] : mergeGeometries(g.parts, false)
    if (g.parts.length > 1) g.parts.forEach((p) => p.dispose())
    if (!geometry) continue
    geometry.computeBoundingSphere()
    out.push({ geometry, material: g.material, cast: g.cast, receive: g.receive })
  }
  return out
}

/** Arma una estructura escondida, la funde y avisa (después se desmonta). */
function Oven({ structure, cards, ties, onDone }: { structure: RackStructure; cards: { weights: boolean; notes: boolean }; ties: Ties; onDone(parts: Baked[]): void }) {
  const ref = useRef<THREE.Group>(null)
  useLayoutEffect(() => { if (ref.current) onDone(bake(ref.current)) }, []) // eslint-disable-line react-hooks/exhaustive-deps -- se hornea una vez, al armarse
  return (
    // dispose={null}: al desmontarse no se liberan los materiales compartidos (los sigue usando la malla fundida)
    <group ref={ref} visible={false} dispose={null}>
      <LightModel.Provider value>
        <StillModel.Provider value>
          <RackPickContext.Provider value={NO_PICK}>
            {/* cada carga con su cartel de peso, igual que en el módulo */}
            {/* los conectores a pared van sólo donde el plano dice (y los del par se pueden haber sacado): cada variante se hornea aparte */}
            <WallTieFramesContext.Provider value={ties}>
              <LoadCardsContext.Provider value><ShowWeightsContext.Provider value={cards.weights}><ShowNotesContext.Provider value={cards.notes}><RackModel structure={structure} /></ShowNotesContext.Provider></ShowWeightsContext.Provider></LoadCardsContext.Provider>
            </WallTieFramesContext.Provider>
          </RackPickContext.Provider>
        </StillModel.Provider>
      </LightModel.Provider>
    </group>
  )
}

/** Las mallas fundidas de una estructura, repetidas en el lugar de cada rack que la usa. */
function Copies({ parts, placements }: { parts: Baked[]; placements: RackPlacement[] }) {
  const count = placements.length
  const meshes = useMemo(() => parts.map((p) => {
    const im = new THREE.InstancedMesh(p.geometry, p.material, count)
    im.castShadow = p.cast
    im.receiveShadow = p.receive
    return im
  }), [parts, count])
  useLayoutEffect(() => {
    const mtx = new THREE.Matrix4()
    for (const im of meshes) {
      placements.forEach((p, i) => im.setMatrixAt(i, placementMatrix(p, mtx)))
      im.instanceMatrix.needsUpdate = true
      im.computeBoundingSphere()
    }
    invalidate()
  }, [meshes, placements])
  // la malla repetida se libera; la geometría fundida es de quien la horneó
  useEffect(() => () => { for (const im of meshes) im.dispose() }, [meshes])
  return <>{meshes.map((im, i) => <primitive key={i} object={im} dispose={null} />)}</>
}

const ids = new WeakMap<object, number>()
let nextId = 0
const idOf = (o: object) => { let id = ids.get(o); if (!id) { id = ++nextId; ids.set(o, id) } return id }
const withoutLoads = new WeakMap<RackStructure, RackStructure>()
/**
 * La misma estructura con otra forma de mostrar los carteles («Ver pesos» y «Ver nombres»): otro
 * objeto, así se hornea aparte. Siempre el mismo objeto para la misma estructura y la misma forma.
 */
const variants = new WeakMap<RackStructure, Map<string, RackStructure>>()
const cardsOf = new WeakMap<RackStructure, { weights: boolean; notes: boolean }>()
function withCards(s: RackStructure, weights: boolean, notes: boolean): RackStructure {
  if (weights && notes) return s
  let by = variants.get(s)
  if (!by) { by = new Map(); variants.set(s, by) }
  const k = `${weights ? 1 : 0}${notes ? 1 : 0}`
  let b = by.get(k)
  if (!b) { b = { ...s }; by.set(k, b); cardsOf.set(b, { weights, notes }) }
  return b
}
/** Los conectores de un rack ubicado, como los lee el modelo: pórticos y puntas con conector a pared, a cuánto queda la pared y si el par lleva conectores entre racks. */
type Ties = NonNullable<ContextType<typeof WallTieFramesContext>>
const NO_TIES: Ties = { frames: [], ends: [] }
const tiesOf = new WeakMap<RackStructure, Ties>()
const tieVariants = new WeakMap<RackStructure, Map<string, RackStructure>>()
/**
 * La misma estructura con otros conectores (contra la pared, o sin los del par): otro objeto, así se
 * hornea aparte. Los racks con los mismos conectores (lo común: toda una fila contra la misma pared) comparten.
 */
function withTies(s: RackStructure, r: PlacedRack): RackStructure {
  const gaps = r.wallBehind ? Object.fromEntries(Object.entries(r.wallBehind).map(([k, v]) => [k, Math.round(v.gap / 10) * 10])) : undefined
  const ties: Ties = { frames: r.wallFrames ?? [], ends: r.wallEnds ?? [], gaps, spacers: spacersOn(r.placement) }
  const k = `${ties.frames.join(',')}|${ties.ends.join(',')}|${gaps ? Object.entries(gaps).map(([a, b]) => `${a}:${b}`).join(',') : ''}|${ties.spacers ? 1 : 0}`
  if (k === '|||1' || (k === '|||0' && !r.placement.pair)) return s
  let by = tieVariants.get(s)
  if (!by) { by = new Map(); tieVariants.set(s, by) }
  let v = by.get(k)
  if (!v) {
    v = { ...s }; by.set(k, v); tiesOf.set(v, ties)
    const cards = cardsOf.get(s); if (cards) cardsOf.set(v, cards)
  }
  return v
}
/** La estructura sin los pallets (para "Ver pallets" apagado), siempre el mismo objeto. */
function bare(s: RackStructure): RackStructure {
  let b = withoutLoads.get(s)
  if (!b) { b = { ...s, pallets: [] }; withoutLoads.set(s, b) }
  return b
}

/**
 * Todos los racks del depósito con el detalle completo. Los racks con la misma estructura comparten
 * las mallas: mover uno sólo cambia su lugar.
 */
export function BakedRacks({ racks, showLoads, showWeights = true, showNotes = true }: { racks: PlacedRack[]; showLoads: boolean; showWeights?: boolean; showNotes?: boolean }) {
  const byStructure = useMemo(() => {
    const map = new Map<RackStructure, RackPlacement[]>()
    for (const r of racks) {
      const s0 = showLoads ? r.structure : bare(r.structure)
      const s = withTies(showLoads ? withCards(s0, showWeights, showNotes) : s0, r)
      const list = map.get(s)
      if (list) list.push(r.placement); else map.set(s, [r.placement])
    }
    return map
  }, [racks, showLoads, showWeights, showNotes])
  const [baked, setBaked] = useState<Map<RackStructure, Baked[]>>(() => new Map())
  const live = useRef(baked)
  live.current = baked
  // lo horneado de estructuras que ya no están se libera
  useEffect(() => {
    const gone = [...baked.keys()].filter((s) => !byStructure.has(s))
    if (!gone.length) return
    setBaked((prev) => {
      const next = new Map(prev)
      for (const s of gone) { next.get(s)?.forEach((p) => p.geometry.dispose()); next.delete(s) }
      return next
    })
  }, [byStructure, baked])
  useEffect(() => () => { for (const parts of live.current.values()) parts.forEach((p) => p.geometry.dispose()) }, [])

  return (
    <>
      {[...byStructure.keys()].filter((s) => !baked.has(s)).map((s) => (
        <Oven key={`o${idOf(s)}`} structure={s} cards={cardsOf.get(s) ?? { weights: true, notes: true }} ties={tiesOf.get(s) ?? NO_TIES} onDone={(parts) => setBaked((prev) => new Map(prev).set(s, parts))} />
      ))}
      {[...byStructure].map(([s, placements]) => {
        const parts = baked.get(s)
        return parts ? <Copies key={`c${idOf(s)}`} parts={parts} placements={placements} /> : null
      })}
    </>
  )
}
