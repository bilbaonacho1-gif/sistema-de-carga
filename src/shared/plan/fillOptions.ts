/**
 * OPCIONES PARA LLENAR SOLO: el mismo depósito (o una sola zona) llenado de varias maneras, con los
 * pasillos que ya están elegidos, para verlas una al lado de la otra y elegir.
 */
import type { RackConfiguration } from '../rack/types'
import { cachedStructure, moduleSize } from './depot'
import { autoLayout, type LayoutOptions, type RackModuleSize } from './layout'
import { fillZone } from './racks'
import type { Plan, RackPlacement } from './types'

type Orient = 'x' | 'y'
export interface FillOption {
  id: string
  title: string
  detail: string
  /** Lo que cambia al elegirla: la distribución y para dónde van las filas de cada zona. */
  layout: Pick<LayoutOptions, 'orientation' | 'backToBack' | 'crossAisle'>
  areas: Record<string, Orient | undefined>
  placements: RackPlacement[]
  positions: number
  rows: number
  modules: number
  /** Es como está ahora. */
  current: boolean
}

const signature = (list: RackPlacement[]) => list.map((p) => `${p.type ?? ''}|${p.x}|${p.y}|${p.orientation}|${p.modules}|${p.pair}`).sort().join(';')
const positionsOf = (config: RackConfiguration, list: RackPlacement[]) => list.reduce((n, p) => n + cachedStructure(config, p).positionsAvailable, 0)

/** El plano con las filas de cada zona para donde dice la opción. */
export function withOrientations(plan: Plan, areas: FillOption['areas']): Plan {
  return plan.rackAreas?.length ? { ...plan, rackAreas: plan.rackAreas.map((a) => (a.id in areas ? { ...a, orientation: areas[a.id] } : a)) } : plan
}

/**
 * Las maneras de llenar, de la que más pallets lleva a la que menos, sin repetidas ni vacías.
 * `areaId`: sólo esa zona, dejando los racks de afuera como están.
 */
export function fillOptions(plan: Plan, config: RackConfiguration, layout: LayoutOptions, areaId?: string): FillOption[] {
  const size: RackModuleSize = moduleSize(config).size
  const zones = (plan.rackAreas ?? []).filter((a) => !areaId || a.id === areaId)
  if (areaId && !zones.length) return []
  const run = (l: FillOption['layout'], areas: FillOption['areas']) => {
    const p = withOrientations(plan, areas), opt = { ...layout, ...l }
    return areaId ? fillZone(p, size, opt, areaId).fresh : autoLayout(p, size, opt).placements
  }
  const all = (o: Orient | undefined) => Object.fromEntries(zones.map((a) => [a.id, o]))
  const own = Object.fromEntries(zones.map((a) => [a.id, a.orientation]))
  const now = { orientation: layout.orientation, backToBack: layout.backToBack, crossAisle: layout.crossAisle }
  const nowKey = !areaId && !plan.racks ? signature(run(now, own)) : null

  const out: FillOption[] = [], seen = new Set<string>()
  const add = (id: string, title: string, detail: string, l: FillOption['layout'], areas: FillOption['areas']) => {
    const placements = run(l, areas), key = signature(placements)
    if (!placements.length || seen.has(key)) return
    seen.add(key)
    out.push({
      id, title, detail, layout: l, areas, placements, positions: positionsOf(config, placements), current: key === nowKey,
      rows: placements.reduce((n, p) => n + (p.pair ? 2 : 1), 0), modules: placements.reduce((n, p) => n + p.modules * (p.pair ? 2 : 1), 0),
    })
  }
  for (const backToBack of [true, false]) for (const crossAisle of [undefined, true]) {
    const l = { backToBack, crossAisle }
    const detail = `${backToBack ? 'Filas dobles, espalda con espalda' : 'Filas simples: pasillo adelante de cada una'}${crossAisle ? ', con un pasillo que las cruza al medio' : ''}`
    for (const o of ['x', 'y'] as const) add(`${o}${backToBack ? 2 : 1}${crossAisle ? 'c' : ''}`, o === 'x' ? 'Filas horizontales' : 'Filas verticales', detail, { ...l, orientation: o }, all(o))
    // con varias zonas: cada una para el lado en que le entran más
    if (zones.length > 1) {
      const best = Object.fromEntries(zones.map((a) => {
        const count = (o: Orient) => positionsOf(config, autoLayout({ ...plan, rackAreas: [{ ...a, orientation: o }] }, size, { ...layout, ...l }).placements)
        return [a.id, count('y') > count('x') ? 'y' : 'x'] as [string, Orient]
      }))
      add(`m${backToBack ? 2 : 1}${crossAisle ? 'c' : ''}`, 'Cada zona para su mejor lado', detail, { ...l, orientation: layout.orientation }, best)
    }
  }
  // si lo de ahora no es ninguna de esas (por ejemplo, zonas giradas a mano), también se muestra
  if (nowKey && !out.some((o) => o.current)) add('ahora', 'Como está ahora', 'Lo que tenés puesto', now, own)
  return out.sort((a, b) => b.positions - a.positions || b.modules - a.modules)
}
