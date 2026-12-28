/**
 * FIGURAS PARA VER LA ESCALA en el 3D: una persona (ver ./person) y un autoelevador.
 * Se ponen en el plano como símbolos y acá se ven de cuerpo entero, al lado de los racks.
 *
 * Son modelos 3D de verdad (archivos .glb, livianos). Mientras se cargan, o si no cargan, se ve la
 * figura simple de siempre.
 *  - Autoelevador: modelo que mandó Sistemas de Carga, a escala real (1,2 m de ancho, 3,4 m de largo).
 */
import { useGLTF } from '@react-three/drei'
import { Component, Suspense, useEffect, useMemo, type ReactNode } from 'react'
import * as THREE from 'three'
import forkliftUrl from './models/autoelevador.glb?url'
import type { PersonLook } from '../../shared/plan/person'
import { PersonModel } from './person/Person'

const F = {
  skin: new THREE.MeshStandardMaterial({ color: '#dba77e', roughness: 0.8 }),
  shirt: new THREE.MeshStandardMaterial({ color: '#2f6fb8', roughness: 0.8 }),
  vest: new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.7 }),
  pants: new THREE.MeshStandardMaterial({ color: '#30353c', roughness: 0.85 }),
  helmet: new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.4 }),
  body: new THREE.MeshStandardMaterial({ color: '#ea5b17', roughness: 0.5, metalness: 0.15 }),
  dark: new THREE.MeshStandardMaterial({ color: '#22262b', roughness: 0.7 }),
  steel: new THREE.MeshStandardMaterial({ color: '#8f969d', roughness: 0.5, metalness: 0.6 }),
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
function SimpleForklift({ selected, color }: { selected?: boolean; color?: string }) {
  const own = useBody(color, F.body), body = selected && !color ? F.picked : own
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

/* ------------------------------ Los modelos 3D ------------------------------ */

/** Si un modelo no carga (sin internet, archivo dañado), queda la figura simple. */
class Fallback extends Component<{ simple: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.simple : this.props.children }
}

/** Una copia del modelo para cada figura puesta; elegida, va toda en rojo. */
function useCopy(scene: THREE.Object3D, selected: boolean | undefined, body?: THREE.Material) {
  return useMemo(() => {
    const o = scene.clone(true)
    o.traverse((x) => {
      const mesh = x as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.castShadow = true
      if (selected) mesh.material = F.picked
      else if (body && (mesh.material as THREE.Material).name === 'carroceria') mesh.material = body
    })
    return o
  }, [scene, selected, body])
}

/** La pintura de la carrocería del color elegido (sin color, la que se le pasa). */
function useBody(color: string | undefined, fallback?: THREE.Material) {
  const paint = useMemo(() => (color ? new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1 }) : undefined), [color])
  useEffect(() => () => paint?.dispose(), [paint])
  return paint ?? fallback
}

/** El autoelevador a escala real, apoyado en el piso, con las uñas hacia -Z. */
function ForkliftModel({ selected, color }: { selected?: boolean; color?: string }) {
  const { scene } = useGLTF(forkliftUrl, false, true)
  // con un color elegido se pinta sólo la carrocería, y se sigue viendo también al tocarlo (abajo queda la marca roja)
  const body = useBody(color)
  const model = useCopy(scene, selected && !color, body)
  return <primitive object={model} />
}

/** Una persona con su pose y su ropa, parada en el piso (origen entre los pies, mira hacia -Z). */
export function Person({ look, selected }: { look?: PersonLook; selected?: boolean }) {
  const simple = <SimplePerson selected={selected} />
  return <Fallback simple={simple}><Suspense fallback={simple}><PersonModel look={look} selected={selected} /></Suspense></Fallback>
}

/** Un autoelevador contrapesado a escala real (mira hacia -Z). */
export function Forklift({ selected, color }: { selected?: boolean; color?: string }) {
  const simple = <SimpleForklift selected={selected} color={color} />
  return <Fallback simple={simple}><Suspense fallback={simple}><ForkliftModel selected={selected} color={color} /></Suspense></Fallback>
}
