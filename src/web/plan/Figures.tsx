/**
 * FIGURAS PARA VER LA ESCALA en el 3D: una persona (1,75 m, con casco amarillo) y un autoelevador.
 * Se ponen en el plano como símbolos y acá se ven de cuerpo entero, al lado de los racks.
 *
 * Son modelos 3D de verdad (archivos .glb, livianos). Mientras se cargan, o si no cargan, se ve la
 * figura simple de siempre.
 *  - Persona: "Persona Formal" de JohnMora en Sketchfab (licencia Sketchfab Standard), achicada y
 *    con un casco agregado acá.
 *  - Autoelevador: modelo que mandó Sistemas de Carga, a escala real (1,2 m de ancho, 3,4 m de largo).
 */
import { useGLTF } from '@react-three/drei'
import { Component, Suspense, useMemo, type ReactNode } from 'react'
import * as THREE from 'three'
import { STACKER_DEFAULTS } from '../../shared/plan/types'
import forkliftUrl from './models/autoelevador.glb?url'
import personUrl from './models/operario.glb?url'

const F = {
  skin: new THREE.MeshStandardMaterial({ color: '#dba77e', roughness: 0.8 }),
  shirt: new THREE.MeshStandardMaterial({ color: '#2f6fb8', roughness: 0.8 }),
  vest: new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.7 }),
  pants: new THREE.MeshStandardMaterial({ color: '#30353c', roughness: 0.85 }),
  helmet: new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.4 }),
  body: new THREE.MeshStandardMaterial({ color: '#ea5b17', roughness: 0.5, metalness: 0.15 }),
  dark: new THREE.MeshStandardMaterial({ color: '#22262b', roughness: 0.7 }),
  steel: new THREE.MeshStandardMaterial({ color: '#8f969d', roughness: 0.5, metalness: 0.6 }),
  green: new THREE.MeshStandardMaterial({ color: '#1f8a4c', roughness: 0.5, metalness: 0.15 }),
  picked: new THREE.MeshStandardMaterial({ color: '#be1e30', roughness: 0.6, emissive: '#be1e30', emissiveIntensity: 0.25 }),
}

/** Altura de la persona y de sus ojos (m). */
export const PERSON_HEIGHT = 1.75
export const EYE_HEIGHT = 1.65

/** Una persona de 1,75 m parada en el piso (origen entre los pies): la figura simple. */
function SimplePerson({ selected }: { selected?: boolean }) {
  const shirt = selected ? F.picked : F.shirt
  return (
    <group>
      {[-0.09, 0.09].map((x) => <mesh key={x} material={F.pants} position={[x, 0.42, 0]} castShadow><boxGeometry args={[0.13, 0.84, 0.15]} /></mesh>)}
      <mesh material={shirt} position={[0, 1.13, 0]} castShadow><boxGeometry args={[0.4, 0.58, 0.22]} /></mesh>
      <mesh material={F.vest} position={[0, 1.16, 0]}><boxGeometry args={[0.42, 0.4, 0.24]} /></mesh>
      {[-0.26, 0.26].map((x) => <mesh key={x} material={shirt} position={[x, 1.1, 0]} castShadow><boxGeometry args={[0.1, 0.6, 0.12]} /></mesh>)}
      <mesh material={F.skin} position={[0, 1.56, 0]} castShadow><sphereGeometry args={[0.11, 16, 12]} /></mesh>
      <mesh material={F.helmet} position={[0, 1.62, 0]}><sphereGeometry args={[0.125, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
    </group>
  )
}

/** Un autoelevador contrapesado: unos 2,2 m de alto y 3,3 m de largo con las uñas (mira hacia -Z). La figura simple. */
function SimpleForklift({ selected }: { selected?: boolean }) {
  const body = selected ? F.picked : F.body
  return (
    <group>
      <mesh material={body} position={[0, 0.62, 0.35]} castShadow><boxGeometry args={[1.15, 0.75, 1.9]} /></mesh>
      <mesh material={F.dark} position={[0, 0.5, 1.2]} castShadow><boxGeometry args={[1.1, 0.7, 0.35]} /></mesh>
      <mesh material={F.dark} position={[0, 1.05, 0.45]}><boxGeometry args={[0.5, 0.35, 0.5]} /></mesh>
      {[[-0.5, -0.45], [0.5, -0.45], [-0.5, 1.15], [0.5, 1.15]].map(([x, z]) => <mesh key={`${x}${z}`} material={F.dark} position={[x, 1.55, z]}><boxGeometry args={[0.06, 1.15, 0.06]} /></mesh>)}
      <mesh material={F.dark} position={[0, 2.14, 0.35]} castShadow><boxGeometry args={[1.1, 0.06, 1.7]} /></mesh>
      {[-0.32, 0.32].map((x) => <mesh key={x} material={F.steel} position={[x, 1.1, -0.72]} castShadow><boxGeometry args={[0.1, 2.2, 0.12]} /></mesh>)}
      <mesh material={F.steel} position={[0, 0.5, -0.8]}><boxGeometry args={[0.9, 0.45, 0.06]} /></mesh>
      {[-0.25, 0.25].map((x) => <mesh key={x} material={F.steel} position={[x, 0.08, -1.38]}><boxGeometry args={[0.12, 0.05, 1.15]} /></mesh>)}
      {[[-0.55, -0.35], [0.55, -0.35], [-0.5, 1.0], [0.5, 1.0]].map(([x, z]) => (
        <mesh key={`w${x}${z}`} material={F.dark} position={[x, 0.3, z]} rotation-z={Math.PI / 2}><cylinderGeometry args={[0.3, 0.3, 0.22, 16]} /></mesh>
      ))}
    </group>
  )
}

/**
 * APILADOR ELÉCTRICO (de conductor a pie): cuerpo compacto con la batería, timón atrás, dos patas
 * con rueditas adelante (entre ellas van las horquillas), mástil de dos tramos y horquillas a la
 * altura elegida. `mast` y `lift` en mm: con el mástil se ve hasta dónde llega en el pasillo.
 */
export function Stacker({ selected, mast, lift }: { selected?: boolean; mast?: number; lift?: number }) {
  const body = selected ? F.picked : F.green
  const M = Math.max(1.5, (mast ?? STACKER_DEFAULTS.mast) / 1000)
  const L = Math.max(0.05, Math.min(M - 0.3, (lift ?? STACKER_DEFAULTS.lift) / 1000))
  // el mástil: el tramo fijo hasta M (o 2 m) y el interior que sube con las horquillas si pasan del fijo
  const fixed = Math.min(M, Math.max(1.8, M * 0.6))
  const inner = Math.min(M, Math.max(fixed, L + 0.9))
  return (
    <group>
      {/* cuerpo (batería y motor) y tapa */}
      <mesh material={body} position={[0, 0.62, 0.55]} castShadow><boxGeometry args={[0.8, 1.15, 0.7]} /></mesh>
      <mesh material={F.dark} position={[0, 1.22, 0.55]}><boxGeometry args={[0.76, 0.06, 0.66]} /></mesh>
      {/* timón: el brazo que baja hacia atrás y el manillar */}
      <mesh material={F.dark} position={[0, 1.0, 1.15]} rotation-x={-0.9} castShadow><boxGeometry args={[0.06, 0.06, 0.9]} /></mesh>
      <mesh material={F.dark} position={[0, 0.74, 1.5]}><boxGeometry args={[0.42, 0.08, 0.16]} /></mesh>
      {/* rueda motriz atrás y las dos patas con rueditas adelante */}
      <mesh material={F.dark} position={[0, 0.13, 0.75]} rotation-z={Math.PI / 2}><cylinderGeometry args={[0.13, 0.13, 0.1, 16]} /></mesh>
      {[-0.32, 0.32].map((x) => <group key={x}>
        <mesh material={body} position={[x, 0.07, -0.55]} castShadow><boxGeometry args={[0.12, 0.1, 1.35]} /></mesh>
        <mesh material={F.dark} position={[x, 0.07, -1.1]} rotation-z={Math.PI / 2}><cylinderGeometry args={[0.06, 0.06, 0.08, 12]} /></mesh>
      </group>)}
      {/* mástil fijo (dos perfiles) con el travesaño, y el tramo interior */}
      {[-0.28, 0.28].map((x) => <mesh key={x} material={F.steel} position={[x, fixed / 2, 0.12]} castShadow><boxGeometry args={[0.08, fixed, 0.1]} /></mesh>)}
      <mesh material={F.steel} position={[0, fixed - 0.05, 0.12]}><boxGeometry args={[0.64, 0.08, 0.08]} /></mesh>
      {inner > fixed && [-0.19, 0.19].map((x) => <mesh key={`i${x}`} material={F.steel} position={[x, inner / 2, 0.1]} castShadow><boxGeometry args={[0.06, inner, 0.08]} /></mesh>)}
      {/* carro portahorquillas y las horquillas a la altura elegida */}
      <mesh material={F.dark} position={[0, L + 0.3, 0.02]}><boxGeometry args={[0.7, 0.5, 0.05]} /></mesh>
      {[-0.19, 0.19].map((x) => <mesh key={`f${x}`} material={F.steel} position={[x, L + 0.025, -0.58]} castShadow><boxGeometry args={[0.1, 0.05, 1.15]} /></mesh>)}
    </group>
  )
}

/* ------------------------------ Los modelos 3D ------------------------------ */

const HELMET = new THREE.MeshStandardMaterial({ color: '#f5c400', roughness: 0.35, metalness: 0.05 })

/** Si un modelo no carga (sin internet, archivo dañado), queda la figura simple. */
class Fallback extends Component<{ simple: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.simple : this.props.children }
}

/** Una copia del modelo para cada figura puesta; elegida, va toda en rojo. */
function useCopy(scene: THREE.Object3D, selected: boolean | undefined, fit?: (o: THREE.Object3D) => void) {
  return useMemo(() => {
    const o = scene.clone(true)
    fit?.(o)
    o.traverse((x) => {
      const mesh = x as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.castShadow = true
      if (selected) mesh.material = F.picked
    })
    return o
  }, [scene, selected]) // eslint-disable-line react-hooks/exhaustive-deps -- fit no cambia
}

/** La persona de 1,75 m, parada en el piso, mirando hacia +Z. */
function PersonModel({ selected }: { selected?: boolean }) {
  const { scene } = useGLTF(personUrl, false, true)
  const model = useCopy(scene, selected, (o) => {
    // a 1,75 m de alto, con los pies en el piso y centrada
    const b = new THREE.Box3().setFromObject(o)
    const k = PERSON_HEIGHT / (b.max.y - b.min.y || 1)
    o.scale.multiplyScalar(k)
    o.position.set(-(b.min.x + b.max.x) / 2 * k, -b.min.y * k, -(b.min.z + b.max.z) / 2 * k)
  })
  const hat = selected ? F.picked : HELMET
  return (
    <group>
      <primitive object={model} />
      {/* casco de obra: el casquete, el ala y la cresta de arriba */}
      <mesh material={hat} position={[0, 1.645, -0.014]} scale={[0.12, 0.122, 0.138]} castShadow>
        <sphereGeometry args={[1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      <mesh material={hat} position={[0, 1.647, 0.01]} scale={[1, 1, 1.2]} castShadow>
        <cylinderGeometry args={[0.132, 0.136, 0.012, 28]} />
      </mesh>
      <mesh material={hat} position={[0, 1.762, -0.014]} castShadow>
        <boxGeometry args={[0.028, 0.018, 0.17]} />
      </mesh>
    </group>
  )
}

/** El autoelevador a escala real, apoyado en el piso, con las uñas hacia -Z. */
function ForkliftModel({ selected }: { selected?: boolean }) {
  const { scene } = useGLTF(forkliftUrl, false, true)
  const model = useCopy(scene, selected)
  return <primitive object={model} />
}

/** Una persona de 1,75 m con casco, parada en el piso (origen entre los pies). */
export function Person({ selected }: { selected?: boolean }) {
  const simple = <SimplePerson selected={selected} />
  return <Fallback simple={simple}><Suspense fallback={simple}><PersonModel selected={selected} /></Suspense></Fallback>
}

/** Un autoelevador contrapesado a escala real (mira hacia -Z). */
export function Forklift({ selected }: { selected?: boolean }) {
  const simple = <SimpleForklift selected={selected} />
  return <Fallback simple={simple}><Suspense fallback={simple}><ForkliftModel selected={selected} /></Suspense></Fallback>
}
