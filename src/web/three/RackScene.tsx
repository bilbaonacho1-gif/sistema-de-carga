import { Environment, Grid, Lightformer, Line, OrbitControls } from '@react-three/drei'
import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject } from 'react'
import * as THREE from 'three'
import type { RackStructure } from '../../shared/rack/types'
import type { CameraView } from './types'
import { CameraRig, structureBounds } from './CameraRig'
import { Dimensions } from './Dimensions'
import { LabelProjector, sceneLabels } from './labels'
import { photoWithLabels } from './photo'
import { m } from './materials'
import { BeamDragContext, BoxPickContext, RackModel, ShowLoadContext, ShowNotesContext, ShowWeightsContext, SupportDragContext } from './RackModel'
import { DroneControls, type DroneBridge } from './DroneControls'

const BG = '#f2f3f5'

interface Props {
  structure: RackStructure
  showDimensions?: boolean
  /** false = sin la grilla del piso (modo foto). */
  grid?: boolean
  /** Para sacar la vista tal como está (JPG): se le cuelga la función mientras la escena vive. */
  snapRef?: MutableRefObject<(() => string) | null>
  view?: CameraView
  viewRequest?: number
  /** false = vista de presentación (pantalla inicial): gira sola, sin zoom ni paneo. */
  interactive?: boolean
  /** Se llama cuando el usuario mueve la cámara a mano. */
  onUserControl?: () => void
  /** Manejo "dron" (como el 3D del depósito): los botones de afuera se conectan por acá. Sin esto, se gira alrededor del rack. */
  drone?: MutableRefObject<DroneBridge | null>
  /** false = pallets vacíos, sin las cajas encima. */
  showLoad?: boolean
  /** La cámara se acuerda de dónde quedó con esta clave (al volver a la vista sigue ahí). */
  memoryKey?: string
  /** Un clic en el vacío (ni viga ni nada que se pueda elegir): para soltar lo elegido. */
  onPointerMissed?: () => void
  /** Con esto, las cajas de los pallets se pueden tocar (para elegir una y cambiarla o sacarla). */
  boxPick?: { picked: { plane: number; n: number; slot?: number } | null; onPick(b: { plane: number; n: number; slot?: number }, at?: import('three').Vector3): void; onCard?(plane: number, slot: number, spot: { x?: number; y?: number; scale?: number }): void }
  /** Para ubicar los travesaños arrastrándolos con el mouse (el 3D del módulo). */
  supportDrag?: { onMove(plane: number, positions: number[]): void }
  /** Para subir o bajar una viga arrastrándola (el 3D del módulo). */
  beamDrag?: { onMove(plane: number, elevation: number, module: number): void }
  /** false = sin los carteles de peso de los pallets. */
  showWeights?: boolean
  /** false = sin el nombre de cada pallet. */
  showNotes?: boolean
}

export function RackScene({ structure, showDimensions = false, grid = true, snapRef, view = 'iso', viewRequest = 0, interactive = true, onUserControl, drone, showLoad = true, memoryKey, onPointerMissed, boxPick, supportDrag, beamDrag, showWeights = true, showNotes = true }: Props) {
  const labels = useMemo(() => sceneLabels(structure, showDimensions, view), [structure, showDimensions, view])
  const bounds = useMemo(() => structureBounds(structure), [structure])
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 2]}
      camera={{ fov: 35, near: 0.05, far: 800, position: [10, 7, 12] }}
      gl={{ antialias: true }}
      onPointerMissed={onPointerMissed}
    >
      <color attach="background" args={[BG]} />
      <hemisphereLight args={['#ffffff', '#d5d8dc', 0.85]} />
      <KeyLight structure={structure} />
      {/* reflejos del galvanizado: entorno armado con paneles de luz (no descarga HDRI) */}
      <Environment resolution={256} frames={1}>
        <Lightformer intensity={2.2} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[20, 20, 1]} />
        <Lightformer intensity={1.2} position={[-8, 2, 4]} rotation-y={Math.PI / 2} scale={[12, 4, 1]} />
        <Lightformer intensity={1.6} position={[8, 3, 6]} rotation-y={-Math.PI / 2} scale={[12, 4, 1]} />
        <Lightformer intensity={0.6} color="#ffe9e9" position={[0, 1, -10]} scale={[20, 3, 1]} />
      </Environment>

      <Floor grid={grid} />
      {snapRef && <SnapBridge snapRef={snapRef} />}
      <WarehouseOutline structure={structure} />
      <ShowLoadContext.Provider value={showLoad}><BoxPickContext.Provider value={boxPick ?? null}><SupportDragContext.Provider value={supportDrag ?? null}><BeamDragContext.Provider value={beamDrag ?? null}><ShowWeightsContext.Provider value={showWeights}><ShowNotesContext.Provider value={showNotes}><RackModel structure={structure} /></ShowNotesContext.Provider></ShowWeightsContext.Provider></BeamDragContext.Provider></SupportDragContext.Provider></BoxPickContext.Provider></ShowLoadContext.Provider>
      {showDimensions && <Dimensions structure={structure} view={view} />}
      <LabelProjector labels={labels} />

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        maxPolarAngle={Math.PI / 2 - 0.01}
        minDistance={1.2}
        maxDistance={250}
        screenSpacePanning
        autoRotate={!interactive}
        autoRotateSpeed={0.5}
        enableZoom={interactive}
        enablePan={interactive}
        enableRotate={interactive}
      />
      <CameraRig structure={structure} view={view} viewRequest={viewRequest} withDimensions={showDimensions} onUserControl={onUserControl} memoryKey={memoryKey} />
      {interactive && drone && <DroneControls bounds={bounds} bridge={drone} />}
    </Canvas>
  )
}

/** Luz principal con sombras, ajustada al tamaño de la estructura. */
function KeyLight({ structure }: { structure: RackStructure }) {
  const light = useRef<THREE.DirectionalLight>(null)
  const scene = useThree((s) => s.scene)
  const box = useMemo(() => structureBounds(structure), [structure])

  useLayoutEffect(() => {
    const l = light.current
    if (!l) return
    const center = box.getCenter(new THREE.Vector3())
    const radius = box.getSize(new THREE.Vector3()).length() / 2 + 1
    l.position.copy(center).add(new THREE.Vector3(0.25, 1, 0.35).normalize().multiplyScalar(radius * 2))
    l.target.position.copy(center)
    scene.add(l.target)
    const cam = l.shadow.camera
    cam.left = -radius; cam.right = radius; cam.top = radius; cam.bottom = -radius
    cam.near = 0.1; cam.far = radius * 4
    cam.updateProjectionMatrix()
    l.shadow.mapSize.set(radius > 25 ? 4096 : 2048, radius > 25 ? 4096 : 2048)
    l.shadow.map?.dispose()
    l.shadow.map = null
    return () => { scene.remove(l.target) }
  }, [box, scene])

  return <directionalLight ref={light} intensity={1.6} castShadow shadow-bias={-0.0004} shadow-normalBias={0.02} />
}

/** Baja la vista tal como está: un cuadro recién dibujado, en JPG, con los rótulos (las cotas) que flotan encima. */
function SnapBridge({ snapRef }: { snapRef: MutableRefObject<(() => string) | null> }) {
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene), camera = useThree((s) => s.camera)
  useEffect(() => {
    snapRef.current = () => {
      gl.render(scene, camera)
      const layer = gl.domElement.closest('.designer__view')?.querySelector<HTMLElement>('.label-layer')
      return photoWithLabels(gl.domElement, layer)
    }
    return () => { snapRef.current = null }
  }, [gl, scene, camera, snapRef])
  return null
}

function Floor({ grid = true }: { grid?: boolean }) {
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[600, 600]} />
        <shadowMaterial transparent opacity={0.09} />
      </mesh>
      {grid && <Grid
        position={[0, 0.001, 0]}
        infiniteGrid
        cellSize={0.5}
        sectionSize={2.5}
        cellThickness={0.6}
        sectionThickness={1}
        cellColor="#dfe2e6"
        sectionColor="#c9cdd2"
        fadeDistance={70}
        fadeStrength={1.5}
      />}
    </group>
  )
}

/** Contorno del depósito (si el usuario cargó sus medidas). */
function WarehouseOutline({ structure }: { structure: RackStructure }) {
  const { warehouseLength, warehouseWidth, aisleWidth } = structure.config.layout
  if (!warehouseLength || !warehouseWidth) return null
  const x0 = -0.5
  const z0 = m(aisleWidth)
  const L = m(warehouseLength)
  const W = m(warehouseWidth)
  const pts: [number, number, number][] = [[x0, 0.01, z0], [x0 + L, 0.01, z0], [x0 + L, 0.01, z0 - W], [x0, 0.01, z0 - W], [x0, 0.01, z0]]
  // el rótulo "DEPÓSITO …" lo dibuja la capa HTML (ver labels.tsx)
  return <Line points={pts} color="#b82134" lineWidth={1.5} dashed dashSize={0.4} gapSize={0.25} />

}
