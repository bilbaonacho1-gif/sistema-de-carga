/** TEXTURAS DE PARED Y PISO: cuáles vienen hechas y cómo se guarda la elegida en el plano. */
export interface SurfaceTexture {
  /** Una de TEXTURES, o el id de una imagen subida (guardada para todos en el servidor). */
  id: string
  /** Cuánto mide en la realidad el ancho de la imagen (mm): de ahí sale cada cuánto se repite. */
  size: number
  /** Girada un cuarto de vuelta. */
  turn?: boolean
  /** Repetida en espejo: disimula la unión entre una copia y la siguiente. */
  mirror?: boolean
}
export type SurfaceKind = 'wall' | 'floor'

export const TEXTURE_SIZE = { min: 200, max: 60_000, upload: 2000 }

/** Las que vienen hechas (se dibujan en el momento: no pesan nada). `size`: ancho real del dibujo. */
export const TEXTURES: { id: string; name: string; size: number; on: SurfaceKind }[] = [
  { id: 'ladrillo', name: 'Ladrillo', size: 1040, on: 'wall' },
  { id: 'bloque', name: 'Bloque de hormigón', size: 1600, on: 'wall' },
  { id: 'chapa', name: 'Chapa acanalada', size: 1000, on: 'wall' },
  { id: 'panel', name: 'Panel térmico', size: 2000, on: 'wall' },
  { id: 'revoque', name: 'Revoque', size: 3000, on: 'wall' },
  { id: 'hormigon', name: 'Hormigón con juntas', size: 5000, on: 'floor' },
  { id: 'alisado', name: 'Hormigón alisado', size: 4000, on: 'floor' },
  { id: 'ceramica', name: 'Cerámica', size: 1200, on: 'floor' },
  { id: 'adoquin', name: 'Adoquín', size: 1200, on: 'floor' },
  { id: 'semilla', name: 'Chapa antideslizante', size: 600, on: 'floor' },
  { id: 'madera', name: 'Madera', size: 2400, on: 'floor' },
]
export const isBuiltIn = (id: string) => TEXTURES.some((t) => t.id === id)

/** Lo guardado, revisado: sin id o con una medida rara no hay textura (o queda con una medida posible). */
export function surfaceTexture(t: SurfaceTexture | undefined | null): SurfaceTexture | null {
  if (!t || typeof t.id !== 'string' || !(isBuiltIn(t.id) || /^[0-9a-f-]{36}$/i.test(t.id))) return null
  const own = TEXTURES.find((x) => x.id === t.id)?.size ?? TEXTURE_SIZE.upload
  const size = Number.isFinite(t.size) ? Math.min(TEXTURE_SIZE.max, Math.max(TEXTURE_SIZE.min, t.size)) : own
  return { id: t.id, size, ...(t.turn ? { turn: true } : {}), ...(t.mirror ? { mirror: true } : {}) }
}
