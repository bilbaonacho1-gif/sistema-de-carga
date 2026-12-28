/**
 * Una PERSONA de cuerpo entero en el 3D, para ver la escala: con su pose, su ropa y su casco (ver
 * shared/plan/person). Origen entre los pies, mirando hacia -Z, como el autoelevador y la flechita del plano.
 * Modelo: "Persona Formal" de JohnMora en Sketchfab (licencia Sketchfab Standard), achicado; el esqueleto,
 * las poses, el casco y el chaleco son de acá.
 */
import { useGLTF } from '@react-three/drei'
import { useMemo } from 'react'
import * as THREE from 'three'
import { personLook, type PersonLook } from '../../../shared/plan/person'
import personUrl from '../models/operario.glb?url'
import { poseBody, readBody, type Body } from './body'
import { clothTexture, GEAR, helmetGeometry, propsOf, skinTexture, vestTexture } from './gear'
import { headMatrix } from './pose'

let read: Body | null = null
const mats = new Map<string, THREE.MeshStandardMaterial>()
const mat = (key: string, make: () => THREE.MeshStandardMaterialParameters) => { let m = mats.get(key); if (!m) { m = new THREE.MeshStandardMaterial(make()); mats.set(key, m) } return m }
const RING = new THREE.MeshBasicMaterial({ color: '#be1e30', transparent: true, opacity: 0.85, depthWrite: false })

export function PersonModel({ look, selected }: { look?: PersonLook; selected?: boolean }) {
  const { scene } = useGLTF(personUrl, false, true)
  const L = personLook(look), hat = L.helmet !== 'no', body = (read ??= readBody(scene))
  const g = poseBody(body, L.pose, hat)
  const head = useMemo(() => headMatrix(g.rig), [g])
  const skin = mat(`piel${L.skin}${L.hair}`, () => ({ map: skinTexture(body.skinMap, L.skin, L.hair), normalMap: body.skinNormal, roughness: 0.75 }))
  const cloth = (what: string, color: string) => mat(`${what}${color}`, () => ({ map: clothTexture(body.clothMap), normalMap: body.clothNormal, color: new THREE.Color(color).multiplyScalar(1.55), roughness: 0.88, side: THREE.DoubleSide }))
  const hats = helmetGeometry()
  return (
    <group rotation-y={Math.PI} scale={L.tall / 1750}>
      <mesh geometry={g.skin} material={skin} castShadow />
      <mesh geometry={g.shirt} material={cloth('camisa', L.shirt)} castShadow />
      <mesh geometry={g.pants} material={cloth('pantalon', L.pants)} castShadow />
      <mesh geometry={g.shoes} material={mat('zapatos', () => ({ map: clothTexture(body.clothMap), normalMap: body.clothNormal, color: '#ffffff', roughness: 0.6 }))} castShadow />
      {L.vest !== 'no' && <mesh geometry={g.vest} material={mat(`chaleco${L.vest}`, () => ({ map: vestTexture(L.vest), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6 }))} castShadow />}
      {hat && (
        <group matrixAutoUpdate={false} matrix={head}>
          <mesh geometry={hats.shell} material={mat(`casco${L.helmet}`, () => ({ color: L.helmet, roughness: 0.32, side: THREE.DoubleSide }))} castShadow />
          <mesh geometry={hats.strap} material={GEAR.strap} />
        </group>
      )}
      {propsOf(L.pose).map((p) => <mesh key={p.mat} geometry={p.geo} material={GEAR[p.mat]} castShadow />)}
      {/* elegida: un aro rojo en el piso, así se siguen viendo los colores mientras se cambian */}
      {selected && <mesh material={RING} rotation-x={-Math.PI / 2} position-y={0.012}><ringGeometry args={[0.42, 0.5, 48]} /></mesh>}
    </group>
  )
}
