/**
 * Dónde quedó la cámara de una vista 3D, para que al volver (cambiar de paso, pasar de Plano a 3D,
 * cambiar algo que vuelve a armar la escena) siga mirando donde estaba en vez de saltar a la vista completa.
 * Vive en memoria: al recargar la página se arranca de nuevo.
 */
import * as THREE from 'three'

export interface CameraPose { position: THREE.Vector3; quaternion: THREE.Quaternion; target: THREE.Vector3; stamp: number }

const poses = new Map<string, CameraPose>()

/** Guarda la cámara; `stamp` es lo que la invalida (otro proyecto, una vista pedida a propósito). */
export function saveCamera(key: string, camera: THREE.Camera, target: THREE.Vector3, stamp: number) {
  poses.set(key, { position: camera.position.clone(), quaternion: camera.quaternion.clone(), target: target.clone(), stamp })
}

/** Vuelve a poner la cámara donde estaba (si es del mismo `stamp`); true si la puso. */
export function restoreCamera(key: string, camera: THREE.Camera, controls: { target: THREE.Vector3; update(): void } | null, stamp: number): boolean {
  const p = poses.get(key)
  if (!p || p.stamp !== stamp || !controls) return false
  camera.position.copy(p.position)
  controls.target.copy(p.target)
  controls.update()
  camera.quaternion.copy(p.quaternion)
  camera.updateMatrixWorld()
  return true
}
