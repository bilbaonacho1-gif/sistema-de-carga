/**
 * Las PERSONAS del depósito: qué está haciendo cada una (la pose) y cómo va vestida. Sólo datos: el
 * dibujo está en web/plan/person. Lo que no está puesto es lo de siempre (camisa azul, casco amarillo).
 */
export const PERSON_POSES = [
  { id: 'parado', name: 'De pie' },
  { id: 'caminando', name: 'Caminando' },
  { id: 'cintura', name: 'Manos en la cintura' },
  { id: 'senalando', name: 'Señalando' },
  { id: 'saludando', name: 'Saludando' },
  { id: 'planilla', name: 'Con planilla' },
  { id: 'escaner', name: 'Con lector' },
  { id: 'handy', name: 'Con handy' },
  { id: 'caja', name: 'Llevando una caja' },
  { id: 'estante', name: 'Guardando arriba' },
  { id: 'agachado', name: 'Levantando del piso' },
  { id: 'sentado', name: 'Sentado' },
  { id: 'zorra', name: 'Con zorra' },
] as const
export type PersonPose = (typeof PERSON_POSES)[number]['id']

export interface PersonLook {
  pose?: PersonPose
  /** Colores (#rrggbb). En el casco y el chaleco, 'no' = sin. */
  helmet?: string
  vest?: string
  shirt?: string
  pants?: string
  skin?: string
  hair?: string
  /** Altura sin el casco (mm). */
  tall?: number
}

export const PERSON_TALL = { min: 1500, max: 2050, default: 1750 }
export const PERSON_DEFAULTS: Required<PersonLook> = {
  pose: 'parado', helmet: '#f5c400', vest: '#ff6a1a', shirt: '#2446a8', pants: '#3b3d42', skin: '#e3a583', hair: '#3b2a20', tall: PERSON_TALL.default,
}
const c = (id: string, name: string, hex: string) => ({ id, name, hex })
export const PERSON_COLORS = {
  helmet: [c('amarillo', 'Amarillo', '#f5c400'), c('blanco', 'Blanco', '#f4f4f1'), c('rojo', 'Rojo', '#c8202c'), c('azul', 'Azul', '#1f5fb4'), c('verde', 'Verde', '#2e8b4f'), c('naranja', 'Naranja', '#ee7518')],
  vest: [c('naranja', 'Naranja flúo', '#ff6a1a'), c('amarillo', 'Amarillo flúo', '#d8ee1c'), c('rojo', 'Rojo', '#d0202c'), c('azul', 'Azul', '#1f4fa3')],
  shirt: [c('azul', 'Azul', '#2446a8'), c('celeste', 'Celeste', '#8fb7dd'), c('blanco', 'Blanco', '#eceeef'), c('gris', 'Gris', '#8b9097'), c('negro', 'Negro', '#25282d'), c('rojo', 'Rojo', '#b3202c'), c('verde', 'Verde', '#3b6b45'), c('beige', 'Beige', '#c9b48c')],
  pants: [c('grafito', 'Grafito', '#3b3d42'), c('azul', 'Azul de trabajo', '#26365c'), c('jean', 'Jean', '#4a6a92'), c('beige', 'Beige', '#b39c72'), c('verde', 'Verde', '#46553a'), c('negro', 'Negro', '#1f2125')],
  skin: [c('clara', 'Clara', '#f1c3a6'), c('media', 'Media', '#e3a583'), c('triguena', 'Trigueña', '#bf8259'), c('morena', 'Morena', '#8d5a3b'), c('oscura', 'Oscura', '#5d3a27')],
  hair: [c('castano', 'Castaño', '#3b2a20'), c('negro', 'Negro', '#17130f'), c('rubio', 'Rubio', '#c79a4e'), c('colorado', 'Colorado', '#d9641f'), c('canoso', 'Canoso', '#a9a9a6')],
}

const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined)
/** El aspecto completo: lo elegido, y lo de siempre donde falta o no se entiende. */
export function personLook(l: PersonLook | undefined): Required<PersonLook> {
  const D = PERSON_DEFAULTS, tall = Number(l?.tall)
  return {
    pose: PERSON_POSES.some((p) => p.id === l?.pose) ? l!.pose! : D.pose,
    helmet: l?.helmet === 'no' ? 'no' : hex(l?.helmet) ?? D.helmet, vest: l?.vest === 'no' ? 'no' : hex(l?.vest) ?? D.vest,
    shirt: hex(l?.shirt) ?? D.shirt, pants: hex(l?.pants) ?? D.pants, skin: hex(l?.skin) ?? D.skin, hair: hex(l?.hair) ?? D.hair,
    tall: Number.isFinite(tall) && tall > 0 ? Math.min(PERSON_TALL.max, Math.max(PERSON_TALL.min, tall)) : D.tall,
  }
}
