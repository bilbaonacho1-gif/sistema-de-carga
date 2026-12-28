/**
 * QUÉ VA EN CADA ZONA DE RACKS: un producto solo o varios combinados. Cada parte es un módulo del
 * proyecto (A, B, C…: selectivo, penetrable o estantería) o, en proyectos de antes, un producto que
 * todavía no se armaba: ese deja su lugar reservado. Combinados, se reparten la zona uno al lado del otro o uno arriba del otro,
 * con un pasillo en el medio.
 */
import type { PlanRackArea, PlanZonePart } from './types'

/**
 * Los productos que se arman. `ready: false` = se ve, pero con candado. Penetrable y estanterías ya están hechos:
 * esperan que la fábrica confirme las medidas; con `ready: true` se vuelven a abrir (y `available` en catalog.ts).
 */
export const PRODUCTS: { id: 'selectivo' | 'penetrable' | 'estanteria'; name: string; short: string; note: string; ready: boolean }[] = [
  { id: 'selectivo', name: 'Rack selectivo', short: 'Selectivo', note: 'Pallets por nivel, con acceso directo a cada uno', ready: true },
  { id: 'penetrable', name: 'Rack penetrable', short: 'Penetrable', note: 'El autoelevador entra en las calles: más pallets en el mismo lugar', ready: false },
  { id: 'estanteria', name: 'Estanterías', short: 'Estanterías', note: 'Estantes de chapa para carga a mano, sin pallets', ready: false },
]

type Rect = { x: number; y: number; w: number; d: number }
/** ¿Se puede armar hoy? */
export const productReady = (id: string): boolean => !!PRODUCTS.find((p) => p.id === id)?.ready
export const productShort = (id: string) => PRODUCTS.find((p) => p.id === id)?.short ?? id

/** Las partes de una zona. Sin nada elegido (`undefined` en `module`), va el módulo de todo el depósito. */
export const zoneParts = (a: PlanRackArea): PlanZonePart[] => (a.parts?.length ? a.parts : [{ ...(a.type ? { module: a.type } : {}), share: 1 }])

const same = (p: PlanZonePart, q: Pick<PlanZonePart, 'module' | 'product'>) => (p.product ?? null) === (q.product ?? null) && (p.module ?? null) === (q.module ?? null)

/** Lo que cambia en la zona al dejarle estas partes (una sola de selectivo es una zona común, como siempre). */
export function withParts(parts: PlanZonePart[]): Pick<PlanRackArea, 'type' | 'parts'> {
  if (!parts.length) return { type: undefined, parts: undefined }
  if (parts.length === 1 && !parts[0].product) return { type: parts[0].module, parts: undefined }
  return { type: undefined, parts }
}

/** Suma o saca un producto de la zona. `whole`: el módulo que usa la zona cuando no eligió ninguno. Siempre queda uno. */
export function togglePart(a: PlanRackArea, what: Pick<PlanZonePart, 'module' | 'product'>, whole: string): Pick<PlanRackArea, 'type' | 'parts'> {
  const parts = zoneParts(a).map((p) => (p.product || p.module ? p : { ...p, module: whole }))
  if (parts.some((p) => same(p, what))) return withParts(parts.length > 1 ? parts.filter((p) => !same(p, what)) : parts)
  // el nuevo entra con una parte igual al promedio de las que hay
  const avg = parts.reduce((n, p) => n + p.share, 0) / parts.length
  return withParts([...parts, { ...what, share: avg }])
}

/** Cuánto de la zona ocupa cada parte, en % (suman 100). */
export function partPercents(parts: PlanZonePart[]): number[] {
  const total = parts.reduce((n, p) => n + p.share, 0) || 1
  const out = parts.map((p) => Math.round((p.share / total) * 100))
  out[out.length - 1] += 100 - out.reduce((n, v) => n + v, 0)
  return out
}

/** Cambia el % de una parte: las demás se reparten lo que queda en la misma proporción. */
export function setPercent(parts: PlanZonePart[], index: number, percent: number): PlanZonePart[] {
  const v = Math.min(95, Math.max(5, percent))
  const rest = parts.reduce((n, p, i) => (i === index ? n : n + p.share), 0) || 1
  return parts.map((p, i) => ({ ...p, share: i === index ? v : (p.share / rest) * (100 - v) }))
}

/** El rectángulo de cada parte adentro de la zona, con `gap` (el pasillo) entre una y otra. */
export function partRects(a: PlanRackArea, gap: number): (Rect & { part: PlanZonePart })[] {
  const parts = zoneParts(a), total = parts.reduce((n, p) => n + p.share, 0) || 1
  const side = a.split !== 'y', len = side ? a.w : a.d
  // en una zona muy chica no entra el pasillo: van pegadas
  const g = len > gap * (parts.length - 1) * 2 ? gap : 0
  const free = len - g * (parts.length - 1)
  let at = 0, sum = 0
  return parts.map((part) => {
    sum += part.share
    const end = Math.round((free * sum) / total), size = end - at, from = at + g * parts.indexOf(part)
    at = end
    return { part, ...(side ? { x: a.x + from, y: a.y, w: size, d: a.d } : { x: a.x, y: a.y + from, w: a.w, d: size }) }
  })
}

/** La zona girada 90° en el sentido del reloj: lo que iba al lado pasa a ir arriba y abajo (y al revés, dado vuelta). */
export function rotateParts(a: PlanRackArea): Pick<PlanRackArea, 'parts' | 'split'> {
  if (!a.parts) return {}
  return a.split === 'y' ? { split: 'x', parts: [...a.parts].reverse() } : { split: 'y', parts: a.parts }
}

/** Al borrar un módulo del proyecto: sale de la zona (si era lo único que tenía, va el de todo el depósito). */
export function dropModule(a: PlanRackArea, module: string): PlanRackArea {
  if (a.type === module) return { ...a, type: undefined }
  return a.parts?.some((p) => p.module === module) ? { ...a, ...withParts(a.parts.filter((p) => p.module !== module)) } : a
}

/** "Selectivo A + Penetrable B": qué va en la zona. `name` da el nombre de cada módulo con su producto. */
export function partLabel(p: PlanZonePart, name?: (id: string) => string | undefined): string {
  if (p.product) return productShort(p.product)
  return (p.module && name?.(p.module)) || 'Selectivo'
}
