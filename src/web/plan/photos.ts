/**
 * FOTOS DEL DEPÓSITO: las vistas que se sacan solas para el presupuesto (sin grilla, sin cotas ni
 * carteles). El 3D conecta `photoBridge.shoot` mientras está a la vista; el panel de exportar lo llama.
 */
import type * as THREE from 'three'

export interface PhotoSpot { name: string; at: [number, number, number]; look: [number, number, number] }

export interface Photo { name: string; url: string }
export const photoBridge: { shoot: null | ((only?: number[]) => Promise<Photo[]>); /** La vista tal como está (modo foto): un JPG. */ snap: null | (() => string) } = { shoot: null, snap: null }

/**
 * Desde dónde se saca cada foto (metros): se encuadra lo que importa, los racks (si no hay, el depósito).
 * `c` = centro, `half` = la mitad de cada lado, `h` = el rack más alto. La cámara se aleja lo justo para
 * que entre todo (la esfera que envuelve los racks, con el campo visual de 40°).
 */
export function photoSpots(c: THREE.Vector3, _span: number, half: { x: number; z: number }, h = 6): PhotoSpot[] {
  const R = Math.max(2.5, Math.hypot(half.x, half.z, h / 2))
  const d = (R / Math.sin((40 / 2) * (Math.PI / 180))) * 1.08
  const mid: [number, number, number] = [c.x, h / 2, c.z]
  const from = (dx: number, dy: number, dz: number): [number, number, number] => {
    const n = Math.hypot(dx, dy, dz)
    return [c.x + (dx / n) * d, h / 2 + (dy / n) * d, c.z + (dz / n) * d]
  }
  return [
    { name: 'Vista general', at: from(0.75, 0.55, 1.0), look: mid },
    { name: 'Vista general desde el otro lado', at: from(-0.75, 0.55, 1.0), look: mid },
    { name: 'Desde atrás', at: from(0.65, 0.55, -1.0), look: mid },
    { name: 'Vista alta', at: from(0.1, 1.0, 0.45), look: mid },
    { name: 'A la altura de una persona', at: [c.x, 1.7, c.z + half.z + Math.max(5, d * 0.45)], look: [c.x, Math.min(h * 0.4, 3), c.z] },
  ]
}

/** El encuadre de las fotos: los racks (si hay), o el depósito entero. Todo en metros. */
export function photoFrame(racks: { x: number; y: number; w: number; h: number; height: number }[], depot: { center: THREE.Vector3; span: number; half: { x: number; z: number } }) {
  if (!racks.length) return { ...depot, top: 6 }
  const minX = Math.min(...racks.map((r) => r.x)), maxX = Math.max(...racks.map((r) => r.x + r.w))
  const minY = Math.min(...racks.map((r) => r.y)), maxY = Math.max(...racks.map((r) => r.y + r.h))
  const half = { x: (maxX - minX) / 2000, z: (maxY - minY) / 2000 }
  return { center: depot.center.clone().set((minX + maxX) / 2000, 0, (minY + maxY) / 2000), span: Math.max(half.x, half.z) * 2 || 5, half, top: Math.max(...racks.map((r) => r.height)) / 1000 }
}
