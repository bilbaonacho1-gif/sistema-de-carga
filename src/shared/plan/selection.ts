/**
 * ELEGIR VARIAS COSAS A LA VEZ (como en AutoCAD): con Ctrl o Shift + clic se suman o se sacan cosas
 * de cualquier tipo (racks, columnas, zonas, pasillos, tabiques, textos…), y con Ctrl o Shift +
 * arrastrar un recuadro se eligen todas las que quedan adentro. Después se mueven, se copian o se
 * borran juntas. Funciones puras: reciben el plano y devuelven otro.
 */
import { removeItem } from './edit'
import { placementBounds } from './layout'
import { paintBounds } from './paint'
import { freezeRacks, mapRacks, racksInBox, removeRacks } from './racks'
import type { PickItem, PickKind, Plan, PlanSelection, RackPlacement } from './types'

const PICK_KINDS: PickKind[] = ['rack', 'column', 'wall', 'door', 'zone', 'area', 'aisle', 'text', 'symbol', 'object', 'dim', 'paint', 'brace']

/** Las cosas elegidas, una por una (una esquina o una pared del contorno no cuentan). */
export function itemsOf(sel: PlanSelection): PickItem[] {
  if (!sel) return []
  if (sel.kind === 'many') return sel.items
  if (sel.kind === 'racks') return sel.ids.map((id) => ({ kind: 'rack', id }))
  if (sel.kind === 'vertex' || sel.kind === 'edge' || sel.kind === 'cota') return []
  return [{ kind: sel.kind, id: sel.id }]
}

/** La selección que corresponde a esas cosas: una sola, varios racks, o una mezcla. */
export function selectionOf(items: PickItem[]): PlanSelection {
  const seen = new Set<string>()
  const list = items.filter((i) => PICK_KINDS.includes(i.kind) && !seen.has(`${i.kind}:${i.id}`) && seen.add(`${i.kind}:${i.id}`))
  if (!list.length) return null
  if (list.length === 1) return { kind: list[0].kind, id: list[0].id } as PlanSelection
  if (list.every((i) => i.kind === 'rack')) return { kind: 'racks', ids: list.map((i) => i.id) }
  return { kind: 'many', items: list }
}

export const sameItem = (a: PickItem, b: PickItem) => a.kind === b.kind && a.id === b.id
export const isPicked = (sel: PlanSelection, kind: string, id: string) => itemsOf(sel).some((i) => i.kind === kind && i.id === id)

/** Ctrl + clic: si estaba elegida la saca, si no la suma. */
export function toggleItem(sel: PlanSelection, item: PickItem): PlanSelection {
  const items = itemsOf(sel)
  return selectionOf(items.some((i) => sameItem(i, item)) ? items.filter((i) => !sameItem(i, item)) : [...items, item])
}

/** Suma cosas a lo que ya estaba elegido (el recuadro). */
export const addItems = (sel: PlanSelection, more: PickItem[]): PlanSelection => selectionOf([...itemsOf(sel), ...more])

/** Mueve todas las cosas elegidas juntas. Los portones no se mueven (van sobre su pared). */
export function moveItems(plan: Plan, items: PickItem[], dx: number, dy: number, racks: RackPlacement[]): Plan {
  if (!dx && !dy) return plan
  const has = (k: PickKind) => new Set(items.filter((i) => i.kind === k).map((i) => i.id))
  const mv = <T extends { id: string; x: number; y: number }>(list: T[] | undefined, ids: Set<string>) =>
    list && ids.size ? list.map((x) => (ids.has(x.id) ? { ...x, x: x.x + dx, y: x.y + dy } : x)) : list
  const shift = (q: { x: number; y: number }) => ({ x: q.x + dx, y: q.y + dy })
  let p = plan
  const rackIds = [...has('rack')]
  if (rackIds.length && (p.racks || racks.length)) p = mapRacks(freezeRacks(p, racks), rackIds, (r) => ({ ...r, x: r.x + dx, y: r.y + dy }))
  const walls = has('wall'), dims = has('dim'), paints = has('paint')
  return {
    ...p,
    columns: mv(p.columns, has('column'))!,
    zones: mv(p.zones, has('zone'))!,
    rackAreas: mv(p.rackAreas, has('area')),
    aisles: mv(p.aisles, has('aisle')),
    texts: mv(p.texts, has('text')),
    symbols: mv(p.symbols, has('symbol')),
    objects: mv(p.objects, has('object')),
    walls: walls.size ? p.walls.map((w) => (walls.has(w.id) ? { ...w, a: shift(w.a), b: shift(w.b) } : w)) : p.walls,
    dims: dims.size ? p.dims?.map((d) => (dims.has(d.id) ? { ...d, a: shift(d.a), b: shift(d.b) } : d)) : p.dims,
    paints: paints.size ? p.paints?.map((l) => (paints.has(l.id) ? { ...l, points: l.points.map(shift) } : l)) : p.paints,
  }
}

/** Borra todas las cosas elegidas. */
export function removeItems(plan: Plan, items: PickItem[], racks: RackPlacement[]): Plan {
  const rackIds = items.filter((i) => i.kind === 'rack').map((i) => i.id)
  // los racks del llenado automático sólo se pueden tocar sabiendo cuáles son (si no, se perderían todos)
  let p = rackIds.length && (plan.racks || racks.length) ? removeRacks(freezeRacks(plan, racks), rackIds) : plan
  for (const i of items) if (i.kind !== 'rack') p = removeItem(p, i.kind, i.id)
  return p
}

/**
 * Lo que queda dentro de un recuadro. Los racks cuentan con que lo toque (como siempre); lo demás
 * tiene que quedar entero adentro, así un recuadro sobre unos racks no se lleva también la zona de
 * racks o el pasillo donde están.
 */
export function itemsInBox(plan: Plan, racks: RackPlacement[], x0: number, y0: number, x1: number, y1: number): PickItem[] {
  const bx0 = Math.min(x0, x1), by0 = Math.min(y0, y1), bx1 = Math.max(x0, x1), by1 = Math.max(y0, y1)
  const pt = (q: { x: number; y: number }) => q.x >= bx0 && q.x <= bx1 && q.y >= by0 && q.y <= by1
  const rect = (r: { x: number; y: number; w: number; d: number }) => pt(r) && pt({ x: r.x + r.w, y: r.y + r.d })
  const out: PickItem[] = racksInBox(racks, x0, y0, x1, y1).map((id) => ({ kind: 'rack', id }))
  for (const c of plan.columns) if (pt(c)) out.push({ kind: 'column', id: c.id })
  for (const z of plan.zones) if (rect(z)) out.push({ kind: 'zone', id: z.id })
  for (const a of plan.rackAreas ?? []) if (rect(a)) out.push({ kind: 'area', id: a.id })
  for (const a of plan.aisles ?? []) if (rect(a)) out.push({ kind: 'aisle', id: a.id })
  for (const w of plan.walls) if (pt(w.a) && pt(w.b)) out.push({ kind: 'wall', id: w.id })
  for (const t of plan.texts ?? []) if (pt(t)) out.push({ kind: 'text', id: t.id })
  for (const s of plan.symbols ?? []) if (pt(s)) out.push({ kind: 'symbol', id: s.id })
  for (const o of plan.objects ?? []) if (pt({ x: o.x - o.w / 2, y: o.y - o.d / 2 }) && pt({ x: o.x + o.w / 2, y: o.y + o.d / 2 })) out.push({ kind: 'object', id: o.id })
  for (const d of plan.dims ?? []) if (pt(d.a) && pt(d.b)) out.push({ kind: 'dim', id: d.id })
  for (const l of plan.paints ?? []) if (l.points.every(pt)) out.push({ kind: 'paint', id: l.id })
  return out
}

const NAMES: Record<PickKind, [string, string]> = {
  rack: ['rack', 'racks'], column: ['columna', 'columnas'], wall: ['tabique', 'tabiques'], door: ['portón o puerta', 'portones y puertas'],
  zone: ['zona libre', 'zonas libres'], area: ['zona de racks', 'zonas de racks'], aisle: ['pasillo', 'pasillos'],
  text: ['texto', 'textos'], symbol: ['símbolo', 'símbolos'], object: ['objeto', 'objetos'], dim: ['medida', 'medidas'], paint: ['línea pintada', 'líneas pintadas'], brace: ['arriostre', 'arriostres'],
}

/** "3 racks, 2 columnas y 1 pasillo". */
export function describeItems(items: PickItem[]): string {
  const parts = PICK_KINDS.map((k) => [k, items.filter((i) => i.kind === k).length] as const).filter(([, n]) => n)
    .map(([k, n]) => `${n} ${NAMES[k][n === 1 ? 0 : 1]}`)
  return parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`
}

/** El rectángulo que ocupa lo elegido (para la barra de acciones y para encuadrar). */
export function itemsBounds(plan: Plan, items: PickItem[], racks: RackPlacement[]): { x: number; y: number; w: number; h: number } | null {
  const xs: number[] = [], ys: number[] = []
  const add = (x: number, y: number) => { xs.push(x); ys.push(y) }
  for (const i of items) {
    switch (i.kind) {
      case 'rack': { const r = racks.find((x) => x.id === i.id) ?? plan.racks?.find((x) => x.id === i.id); if (r) { const b = placementBounds(r); add(b.x, b.y); add(b.x + b.w, b.y + b.h) } break }
      case 'column': { const c = plan.columns.find((x) => x.id === i.id); if (c) { add(c.x - c.w / 2, c.y - c.d / 2); add(c.x + c.w / 2, c.y + c.d / 2) } break }
      case 'zone': case 'area': case 'aisle': {
        const list = i.kind === 'zone' ? plan.zones : i.kind === 'area' ? plan.rackAreas ?? [] : plan.aisles ?? []
        const r = list.find((x) => x.id === i.id); if (r) { add(r.x, r.y); add(r.x + r.w, r.y + r.d) } break
      }
      case 'wall': { const w = plan.walls.find((x) => x.id === i.id); if (w) { add(w.a.x, w.a.y); add(w.b.x, w.b.y) } break }
      case 'dim': { const d = plan.dims?.find((x) => x.id === i.id); if (d) { add(d.a.x, d.a.y); add(d.b.x, d.b.y) } break }
      case 'text': case 'symbol': { const t = (i.kind === 'text' ? plan.texts : plan.symbols)?.find((x) => x.id === i.id); if (t) add(t.x, t.y); break }
      case 'object': { const o = plan.objects?.find((x) => x.id === i.id); if (o) { add(o.x - o.w / 2, o.y - o.d / 2); add(o.x + o.w / 2, o.y + o.d / 2) } break }
      case 'paint': { const l = plan.paints?.find((x) => x.id === i.id); if (l) { const b = paintBounds(l); add(b.x, b.y); add(b.x + b.w, b.y + b.h) } break }
      default: break
    }
  }
  if (!xs.length) return null
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}
