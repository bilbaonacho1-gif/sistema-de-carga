/**
 * PORTÓN: marco de acero oscuro con la franja amarilla y negra de seguridad en la parte baja de las
 * jambas y, adentro, la hoja. La hoja es un modelo de portón corredizo de caño y chapa (models/porton.glb:
 * "PORTON" de larin.carlos en Sketchfab, licencia CC BY 4.0, fundido en dos mallas, la hoja y las ruedas,
 * y llevado a metros); va con su color y se adapta al ancho y al alto de cada portón. Mientras carga, o si no carga, va una hoja
 * seccional armada acá. Va sobre la pared y se ve de los dos lados. El origen es el centro del vano a
 * la altura del piso; X corre a lo largo de la pared.
 */
import { useGLTF } from '@react-three/drei'
import { Component, Suspense, useMemo, type ReactNode } from 'react'
import * as THREE from 'three'
import gateUrl from './models/porton.glb?url'
import doorUrl from './models/puerta.glb?url'

/** Medidas del modelo (m): la hoja (el paño de caño y chapa) y, debajo, sus ruedas. */
const GATE = { width: 7.2, height: 2.094, depth: 0.05, wheels: 0.114 }
/** El color del modelo original (un marrón casi negro, chapa pintada). */
const GATE_MAT = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.0328, 0.0186, 0.0186), roughness: 0.4, metalness: 0 })

class Fallback extends Component<{ simple: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.simple : this.props.children }
}

/**
 * La hoja del portón: el modelo tal cual (su paño de chapa plegada entre caños y sus ruedas abajo). A lo
 * ancho se lleva al ancho del vano; a lo alto, en vez de estirarlo, se apilan los paños que entren
 * (un portón de 4,5 m son dos paños), así las tablillas conservan su proporción. `depth`: el espesor
 * del marco del portón (1,4 veces la pared).
 */
function GateLeaf({ width, height, depth, color, selected }: { width: number; height: number; depth: number; color?: string; selected: boolean }) {
  const { scene } = useGLTF(gateUrl, false, true)
  const { leaf, wheels } = useMemo(() => {
    let leaf: THREE.BufferGeometry | null = null, wheels: THREE.BufferGeometry | null = null
    scene.traverse((o) => { const mesh = o as THREE.Mesh; if (!mesh.isMesh) return; if (mesh.name === 'ruedas') wheels = mesh.geometry; else if (!leaf) leaf = mesh.geometry })
    return { leaf: leaf as THREE.BufferGeometry | null, wheels: wheels as THREE.BufferGeometry | null }
  }, [scene])
  if (!leaf) return null
  const mat = selected ? SELECTED : leafMaterial(color)
  // la pared no tiene hueco: va una hoja apoyada en cada cara (así se ve entera, con sus tablillas, de los dos lados)
  const wallHalf = depth / 2.8, out = depth / 2 - wallHalf
  const leafDepth = Math.max(0.02, out * 0.9)
  const sx = width / GATE.width, sz = leafDepth / GATE.depth
  const body = Math.max(0.3, height - GATE.wheels)
  const rows = Math.max(1, Math.round(body / GATE.height)), sy = body / (rows * GATE.height)
  return (
    <>
      {[1, -1].map((side) => (
        <group key={side} position={[0, GATE.wheels, side * (wallHalf + leafDepth / 2)]} rotation-y={side === 1 ? 0 : Math.PI}>
          {Array.from({ length: rows }, (_, k) => (
            <mesh key={k} geometry={leaf} material={mat} position={[0, k * GATE.height * sy, 0]} scale={[sx, sy, sz]} castShadow receiveShadow />
          ))}
          {wheels && <mesh geometry={wheels} material={mat} scale={[sx, 1, sz]} castShadow />}
          {/* un fondo oscuro pegado a la pared: entre tablilla y tablilla no se ve la pared clara */}
          <mesh material={mat} position={[0, body / 2, -leafDepth / 2 + 0.003]}><boxGeometry args={[width - 0.01, body, 0.004]} /></mesh>
        </group>
      ))}
    </>
  )
}

const FRAME = new THREE.MeshStandardMaterial({ color: '#2a2d32', roughness: 0.55, metalness: 0.5 })
const PANEL = new THREE.MeshStandardMaterial({ color: '#d5d9de', roughness: 0.45, metalness: 0.55 })
const PANEL_ALT = new THREE.MeshStandardMaterial({ color: '#c6cbd1', roughness: 0.45, metalness: 0.55 })
const GROOVE = new THREE.MeshStandardMaterial({ color: '#8d949c', roughness: 0.7, metalness: 0.3 })
const GLASS = new THREE.MeshStandardMaterial({ color: '#1d2933', roughness: 0.15, metalness: 0.6 })
const RUBBER = new THREE.MeshStandardMaterial({ color: '#151719', roughness: 0.95 })
const SELECTED = new THREE.MeshStandardMaterial({ color: '#be1e30', roughness: 0.5, emissive: '#be1e30', emissiveIntensity: 0.3 })

let hazard: THREE.MeshStandardMaterial | null = null
/** Franjas amarillas y negras en diagonal (la demarcación de seguridad). Sin navegador, amarillo liso. */
function hazardMaterial(): THREE.MeshStandardMaterial {
  if (hazard) return hazard
  const flat = new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.6 })
  if (typeof document === 'undefined') return (hazard = flat)
  const S = 128, cv = document.createElement('canvas')
  cv.width = S; cv.height = S
  const g = cv.getContext('2d')
  if (!g) return (hazard = flat)
  g.fillStyle = '#f2c230'; g.fillRect(0, 0, S, S)
  g.fillStyle = '#17191c'
  for (let i = -S; i < S * 2; i += S / 2) { g.beginPath(); g.moveTo(i, S); g.lineTo(i + S / 4, S); g.lineTo(i + S / 4 + S, 0); g.lineTo(i + S, 0); g.closePath(); g.fill() }
  const map = new THREE.CanvasTexture(cv)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.repeat.set(1, 3)
  return (hazard = new THREE.MeshStandardMaterial({ map, roughness: 0.6 }))
}

/** Material de la hoja con el color elegido (uno por color, compartido). */
const leafMats = new Map<string, THREE.MeshStandardMaterial>()
function leafMaterial(color?: string): THREE.MeshStandardMaterial {
  if (!color) return GATE_MAT
  let mt = leafMats.get(color)
  if (!mt) { mt = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1 }); leafMats.set(color, mt) }
  return mt
}

export function Door3D({ width, height, thickness, color, selected = false }: { width: number; height: number; thickness: number; color?: string; selected?: boolean }) {
  const parts = useMemo(() => {
    const jamb = Math.min(0.16, width * 0.06)
    const head = Math.min(0.22, height * 0.07)
    const inner = width - 2 * jamb, clear = height - head
    // hojas de unos 55 cm, todas iguales
    const n = Math.max(3, Math.round(clear / 0.55))
    const h = clear / n
    // las mirillas van en la hoja que queda a la altura de los ojos
    const eye = Math.min(n - 1, Math.max(1, Math.floor(1.55 / h)))
    const wins = Math.max(2, Math.min(6, Math.floor(inner / 0.9)))
    return { jamb, head, inner, clear, n, h, eye, wins }
  }, [width, height])
  const { jamb, head, inner, clear, n, h, eye, wins } = parts
  const T = thickness
  const haz = hazardMaterial()
  const stripe = Math.min(1.1, clear * 0.3)
  const sectional = <>
      {/* hojas: una arriba de la otra, con la junta entre medio */}
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} material={i % 2 ? PANEL_ALT : PANEL} position={[0, i * h + h / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[inner, h - 0.018, T * 0.92]} />
        </mesh>
      ))}
      {Array.from({ length: n - 1 }, (_, i) => (
        <mesh key={`j${i}`} material={GROOVE} position={[0, (i + 1) * h, 0]}>
          <boxGeometry args={[inner, 0.018, T * 0.8]} />
        </mesh>
      ))}
      {/* nervios de cada hoja (dos líneas finas) */}
      {Array.from({ length: n }, (_, i) => [0.33, 0.66].map((f) => (
        <mesh key={`r${i}${f}`} material={GROOVE} position={[0, i * h + h * f, 0]}>
          <boxGeometry args={[inner - 0.02, 0.006, T * 0.94]} />
        </mesh>
      )))}
      {/* mirillas */}
      {Array.from({ length: wins }, (_, i) => {
        const w = Math.min(0.5, (inner / wins) * 0.55)
        return (
          <mesh key={`w${i}`} material={GLASS} position={[-inner / 2 + (inner / wins) * (i + 0.5), eye * h + h / 2, 0]}>
            <boxGeometry args={[w, Math.min(0.28, h * 0.5), T * 0.98]} />
          </mesh>
        )
      })}
      {/* burlete de goma contra el piso */}
      <mesh material={RUBBER} position={[0, 0.02, 0]}>
        <boxGeometry args={[inner, 0.04, T * 0.96]} />
      </mesh>
      {/* guía de arriba (donde enrolla o corre la hoja) */}
      <mesh material={FRAME} position={[0, clear - 0.03, 0]}>
        <boxGeometry args={[inner, 0.06, T * 1.02]} />
      </mesh>
  </>
  return (
    <group>
      {/* marco: dos jambas y el dintel, un poco más salidos que la hoja */}
      {[-1, 1].map((k) => (
        <mesh key={k} material={selected ? SELECTED : FRAME} position={[k * (width / 2 - jamb / 2), height / 2, 0]} castShadow>
          <boxGeometry args={[jamb, height, T * 1.12]} />
        </mesh>
      ))}
      <mesh material={selected ? SELECTED : FRAME} position={[0, height - head / 2, 0]} castShadow>
        <boxGeometry args={[width, head, T * 1.12]} />
      </mesh>
      {/* franja de seguridad en la parte baja de las jambas (de los dos lados de la pared) */}
      {[-1, 1].flatMap((k) => [-1, 1].map((z) => (
        <mesh key={`${k}${z}`} material={haz} position={[k * (width / 2 - jamb / 2), stripe / 2, z * (T * 0.56 + 0.004)]}>
          <boxGeometry args={[jamb, stripe, 0.008]} />
        </mesh>
      )))}
      {/* la hoja: el modelo del portón; mientras carga (o si falla), la seccional */}
      <Fallback simple={sectional}><Suspense fallback={sectional}>
        <GateLeaf width={inner} height={clear - 0.02} depth={T} color={color} selected={selected} />
      </Suspense></Fallback>
    </group>
  )
}

/* ------------------------------ Puerta (de una hoja) ------------------------------ */

/**
 * Medidas del modelo de la puerta (models/puerta.glb: una hoja y su marco del modelo "5 doors" que
 * pasó el cliente, sin texturas, en metros, con Z hacia arriba y el frente hacia +Y): la hoja mide
 * 1,01 × 2,069, con 5 cm de espesor y los picaportes; el marco va corrido en X respecto de la hoja.
 */
const PUERTA = { width: 1.01, height: 2.069, leafX: 0.009, frameX: -1.349 }
/**
 * El marco: del color de la hoja, un poco más oscuro y mate. (Era un gris casi negro y metálico: con la
 * sombra encima se veía negro y con los dientes del mapa de sombras en los bordes.)
 */
const frameMats = new Map<string, THREE.MeshStandardMaterial>()
function frameMaterial(color?: string): THREE.MeshStandardMaterial {
  const key = color ?? ''
  let mt = frameMats.get(key)
  if (!mt) { mt = new THREE.MeshStandardMaterial({ color: new THREE.Color(color ?? '#9a9a99').multiplyScalar(0.72), roughness: 0.75, metalness: 0 }); frameMats.set(key, mt) }
  return mt
}

/**
 * La hoja y el marco del modelo, al ancho y al alto pedidos; con más de 1,5 m, dos hojas. La pared no
 * tiene hueco (y es más gruesa que la hoja), así que va una hoja apoyada en cada cara, con el picaporte
 * hacia afuera: se ve entera de los dos lados.
 */
function PuertaLeaf({ width, height, thickness, color, selected }: { width: number; height: number; thickness: number; color?: string; selected: boolean }) {
  const { scene } = useGLTF(doorUrl, false, true)
  const { hoja, marco } = useMemo(() => {
    let hoja: THREE.BufferGeometry | null = null, marco: THREE.BufferGeometry | null = null
    scene.traverse((o) => { const mesh = o as THREE.Mesh; if (!mesh.isMesh) return; if (mesh.name === 'marco') marco = mesh.geometry; else if (mesh.name === 'hoja') hoja = mesh.geometry })
    return { hoja: hoja as THREE.BufferGeometry | null, marco: marco as THREE.BufferGeometry | null }
  }, [scene])
  if (!hoja) return null
  const mat = selected ? SELECTED : leafMaterial(color)
  const leaves = width > 1.5 ? 2 : 1
  const lw = width / leaves
  const sy = height / PUERTA.height
  // `thickness` es 1,4 veces la pared: la cara de la pared queda a thickness / 2,8 del eje
  const wallHalf = thickness / 2.8
  return (
    <>
      {[1, -1].map((side) => (
        // el modelo tiene Z hacia arriba y el frente (picaporte, marco) hacia +Y: acostado -90° en X el
        // frente mira a -Z; girado 180° (la cara de +Z) mira a +Z. En las dos, hacia afuera de la pared.
        <group key={side} position={[0, 0, side * wallHalf]} rotation-y={side === 1 ? Math.PI : 0}>
          <group rotation-x={-Math.PI / 2}>
            {marco && <mesh geometry={marco} material={selected ? SELECTED : frameMaterial(color)} position={[-PUERTA.frameX * (width / PUERTA.width), 0, 0]} scale={[width / PUERTA.width, 1, sy]} castShadow />}
            {Array.from({ length: leaves }, (_, k) => {
              const sx = lw / PUERTA.width
              const cx = -width / 2 + lw * (k + 0.5)
              // la segunda hoja va espejada (el picaporte al medio); 6 mm más afuera que el marco, para que no se pisen
              return <mesh key={k} geometry={hoja} material={mat} position={[cx - PUERTA.leafX * sx * (k ? -1 : 1), 0, -0.006]} scale={[k ? -sx : sx, 1, sy]} castShadow />
            })}
          </group>
        </group>
      ))}
    </>
  )
}

/** Puerta sencilla mientras carga el modelo (o si no carga): el marco y una hoja lisa. */
function PuertaSimple({ width, height, thickness, color, selected }: { width: number; height: number; thickness: number; color?: string; selected: boolean }) {
  const mat = selected ? SELECTED : leafMaterial(color)
  const j = 0.05
  return (
    <group>
      {[-1, 1].map((k) => <mesh key={k} material={frameMaterial(color)} position={[k * (width / 2 - j / 2), height / 2, 0]}><boxGeometry args={[j, height, thickness * 1.1]} /></mesh>)}
      <mesh material={frameMaterial(color)} position={[0, height - j / 2, 0]}><boxGeometry args={[width, j, thickness * 1.1]} /></mesh>
      <mesh material={mat} position={[0, (height - j) / 2, 0]} castShadow><boxGeometry args={[width - 2 * j, height - j, thickness / 1.4 + 0.06]} /></mesh>
    </group>
  )
}

/**
 * PUERTA chica (de una o dos hojas), para los tabiques y las paredes: el modelo con su marco, en el
 * color elegido. El origen es el centro del vano al nivel del piso; X corre a lo largo de la pared.
 */
export function Puerta3D({ width, height, thickness, color, selected = false }: { width: number; height: number; thickness: number; color?: string; selected?: boolean }) {
  const simple = <PuertaSimple width={width} height={height} thickness={thickness} color={color} selected={selected} />
  return (
    <Fallback simple={simple}><Suspense fallback={simple}>
      <PuertaLeaf width={width} height={height} thickness={thickness} color={color} selected={selected} />
    </Suspense></Fallback>
  )
}
