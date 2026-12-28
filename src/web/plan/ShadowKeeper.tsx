/**
 * La SOMBRA se dibuja sólo cuando algo cambió de lugar. Hacer la sombra es dibujar otra vez todo el
 * depósito desde la luz; antes se rehacía en cada cuadro, aunque sólo se moviera la cámara. Justo
 * antes de cada dibujo (también el de las fotos) se miran las piezas que hacen sombra: si alguna se
 * movió, apareció o cambió, la sombra se rehace; si no, vale la que está.
 */
import { useThree } from '@react-three/fiber'
import { useEffect } from 'react'
import * as THREE from 'three'

const mix = (h: number, n: number) => Math.imul(h ^ n, 16777619)
const f = new Float32Array(1), i32 = new Int32Array(f.buffer)
const mixFloat = (h: number, n: number) => { f[0] = n; return mix(h, i32[0]) }

/** Una huella de todo lo que cambia la sombra: las luces y las piezas que la hacen (dónde están, qué forma tienen y cuántas son). */
export function shadowStamp(scene: THREE.Object3D): number {
  let h = 2166136261
  const visit = (o: THREE.Object3D) => {
    if (!o.visible) return
    const mesh = o as THREE.InstancedMesh, light = o as THREE.DirectionalLight
    if (o.castShadow && (mesh.isMesh || light.isLight)) {
      h = mix(h, o.id)
      const e = o.matrixWorld.elements
      for (let k = 0; k < 16; k++) h = mixFloat(h, e[k])
      if (mesh.isMesh) {
        const pos = mesh.geometry.attributes.position as THREE.BufferAttribute | undefined, mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
        h = mix(mix(mix(h, mesh.geometry.id), pos?.version ?? 0), mat ? (mat as THREE.Material & { id: number }).id * 2 + (mat.visible ? 1 : 0) : 0)
        if (mesh.isInstancedMesh) h = mix(mix(h, mesh.count), mesh.instanceMatrix.version)
      } else {
        // la luz: para dónde apunta, qué abarca y si su sombra ya está hecha
        const t = light.target?.matrixWorld.elements, cam = light.shadow?.camera as THREE.OrthographicCamera | undefined
        if (t) for (const k of [12, 13, 14]) h = mixFloat(h, t[k])
        if (cam) for (const v of [cam.left, cam.right, cam.top, cam.bottom, cam.near, cam.far]) h = mixFloat(h, v ?? 0)
        h = mix(h, light.shadow?.map ? 1 : 0)
      }
    }
    for (const c of o.children) visit(c)
  }
  visit(scene)
  return h
}

export function ShadowKeeper() {
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene)
  useEffect(() => {
    let last: number | null = null
    const before = scene.onBeforeRender, reset = () => { last = null }
    gl.shadowMap.autoUpdate = false
    scene.onBeforeRender = () => {
      const now = shadowStamp(scene)
      if (now !== last) { gl.shadowMap.needsUpdate = true; last = now }
    }
    // si la placa de video se reinicia, la sombra guardada se pierde
    gl.domElement.addEventListener('webglcontextrestored', reset)
    return () => { scene.onBeforeRender = before; gl.shadowMap.autoUpdate = true; gl.domElement.removeEventListener('webglcontextrestored', reset) }
  }, [gl, scene])
  return null
}
