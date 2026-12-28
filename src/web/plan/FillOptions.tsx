/**
 * "SE LLENA SOLO", CON OPCIONES: las maneras de llenar el depósito (o una zona) dibujadas una al lado
 * de la otra, con cuánto entra en cada una. Se toca la que gusta y queda puesta.
 */
import { useMemo } from 'react'
import { moduleSize } from '../../shared/plan/depot'
import { fillOptions, withOrientations, type FillOption } from '../../shared/plan/fillOptions'
import { planBounds } from '../../shared/plan/geometry'
import { placementRect } from '../../shared/plan/layout'
import { fillZone, racksInZone } from '../../shared/plan/racks'
import type { Plan, RackPlacement } from '../../shared/plan/types'
import { partRects } from '../../shared/plan/zoneParts'
import { defaultModuleId, moduleColor, moduleList } from '../../shared/rack/modules'
import { shelfAisle } from '../../shared/rack/shelving'
import { metros } from '../../shared/units'
import { Dialog } from '../components/overlays'
import { Button } from '../components/ui'
import { fmt, plural } from '../lib/format'
import { useDesigner } from '../pages/designer/designerStore'
import { outlineD } from './PlanEditor'
import { usePlan } from './planStore'

/** El depósito en chiquito, con los racks de la opción (y en gris los que quedan como están). */
function Mini({ plan, placements, kept, colorOf, gap }: { plan: Plan; placements: RackPlacement[]; kept: RackPlacement[]; colorOf(t?: string): { fill: string; stroke: string }; gap: number }) {
  const b = planBounds(plan), W = b.maxX - b.minX, H = b.maxY - b.minY, pad = Math.max(W, H) * 0.03
  const px = Math.max(W, H * 1.5) / 230
  const rect = (r: RackPlacement, c: { fill: string; stroke: string }) => { const q = placementRect(r); return <rect key={r.id} x={q.x} y={q.y} width={q.w} height={q.h} fill={c.fill} stroke={c.stroke} strokeWidth={px * 0.8} /> }
  return (
    <svg className="fill-opt__plan" viewBox={`${b.minX - pad} ${b.minY - pad} ${W + pad * 2} ${H + pad * 2}`} aria-hidden>
      <path d={outlineD(plan)} fill="#fff" stroke="#2b2e33" strokeWidth={px * 1.6} />
      {plan.zones.map((z) => <rect key={z.id} x={z.x} y={z.y} width={z.w} height={z.d} fill="#fbe3e6" stroke="#be1e30" strokeWidth={px * 0.6} />)}
      {(plan.aisles ?? []).map((a) => <rect key={a.id} x={a.x} y={a.y} width={a.w} height={a.d} fill="#fff0b3" />)}
      {(plan.rackAreas ?? []).map((a) => <g key={a.id}>
        {a.parts && partRects(a, gap).filter((r) => r.part.product).map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={r.d} fill="#dfe2e6" />)}
        <rect x={a.x} y={a.y} width={a.w} height={a.d} fill="none" stroke="#2f6fb8" strokeWidth={px * 0.7} strokeDasharray={`${px * 4} ${px * 2.5}`} />
      </g>)}
      {kept.map((r) => rect(r, { fill: '#e3e5e8', stroke: '#9aa1aa' }))}
      {placements.map((r) => rect(r, colorOf(r.type)))}
      {plan.walls.map((w) => <line key={w.id} x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y} stroke="#2b2e33" strokeWidth={Math.max(w.thickness, px)} />)}
      {plan.columns.map((c) => <rect key={c.id} x={c.x - c.w / 2} y={c.y - c.d / 2} width={c.w} height={c.d} fill="#2b2e33" stroke="#2b2e33" strokeWidth={px * 0.6} />)}
    </svg>
  )
}

/** `areaId`: sólo esa zona (los racks de afuera no se tocan). Sin él, todo el depósito. */
export function FillOptionsDialog({ areaId, onClose }: { areaId?: string; onClose(): void }) {
  const { plan, layout, commit, setLayout, select, tool, setTool } = usePlan()
  const config = useDesigner((s) => s.config)
  const options = useMemo(() => fillOptions(plan, config, layout, areaId), [plan, config, layout, areaId])
  const size = useMemo(() => moduleSize(config).size, [config])
  const mods = useMemo(() => moduleList(config), [config])
  const colorOf = (t?: string) => moduleColor(Math.max(0, mods.findIndex((m) => m.id === t)))
  const area = plan.rackAreas?.find((a) => a.id === areaId)
  const inside = useMemo(() => new Set(areaId ? racksInZone(plan, size, areaId) : (plan.racks ?? []).map((r) => r.id)), [plan, size, areaId])
  const kept = areaId ? (plan.racks ?? []).filter((r) => !inside.has(r.id)) : []
  const best = options[0]?.positions ?? 0
  // con estanterías se cuentan estantes, y van con su propio pasillo (se anda a pie)
  const used = [...new Set(options.flatMap((o) => o.placements.map((r) => r.type ?? defaultModuleId(config))))].map((id) => mods.find((m) => m.id === id)?.spec)
  const shelf = used.find((x) => x?.shelving)?.shelving, onlyShelf = !!shelf && used.every((x) => x?.shelving)
  const unit = onlyShelf ? ['estante', 'estantes'] : shelf ? ['lugar', 'lugares'] : ['posición', 'posiciones']
  const aisle = onlyShelf ? metros(shelfAisle(shelf)) : `${metros(layout.aisle)}${shelf ? ` (${metros(shelfAisle(shelf))} entre estanterías)` : ''}`

  const choose = (o: FillOption) => {
    if (areaId) commit((p) => fillZone(withOrientations(p, o.areas), size, { ...layout, ...o.layout }, areaId).plan)
    else {
      commit((p) => ({ ...withOrientations(p, o.areas), racks: undefined }))
      setLayout(o.layout)
      select(null)
      if (tool === 'rackdraw' || tool === 'rackpaste') setTool('select')
    }
    onClose()
  }
  return (
    <Dialog open onClose={onClose} width={1040} title={area ? `¿Cómo llenamos ${area.name}?` : '¿Cómo lo llenamos?'} footer={<Button onClick={onClose}>Cancelar</Button>}>
      {options.length > 0 && <p className="muted small fill-opt__help">Tocá la que más te guste y queda puesta. Van con pasillos de {aisle}{areaId ? '' : '; después podés cambiarlos'}.</p>}
      {inside.size > 0 && options.length > 0 && <p className="note note--amber">{area
        ? `${inside.size === 1 ? 'El rack que está' : `Los ${inside.size} racks que están`} adentro de ${area.name} se ${inside.size === 1 ? 'cambia' : 'cambian'} por los nuevos. Los de afuera quedan como están.`
        : `Se ${inside.size === 1 ? 'cambia el rack que armaste' : `cambian los ${inside.size} racks que armaste`} a mano por los de la opción que elijas (Ctrl+Z los devuelve).`}</p>}
      {options.length === 0 && <p className="note note--amber">No entra ningún rack{area ? ` en ${area.name}` : ''} con pasillos de {metros(layout.aisle)}: {area ? 'agrandá la zona' : 'revisá las medidas y las zonas'} o achicá el pasillo.</p>}
      <div className="fill-opts">
        {options.map((o) => (
          <button key={o.id} type="button" className={`fill-opt${o.current ? ' is-now' : ''}`} onClick={() => choose(o)}>
            <Mini plan={plan} placements={o.placements} kept={kept} colorOf={colorOf} gap={layout.aisle} />
            <span className="fill-opt__top"><strong>{o.title}</strong>
              {o.positions === best && <em>Entran más</em>}
              {o.current && <em className="is-now">Puesta ahora</em>}
            </span>
            <span className="fill-opt__n"><b>{fmt(o.positions)}</b> {o.positions === 1 ? unit[0] : unit[1]}{o.positions < best && <small> {fmt(best - o.positions)} menos</small>}</span>
            <span className="fill-opt__sub">{plural(o.rows, 'fila', 'filas')} · {plural(o.modules, 'módulo', 'módulos')}</span>
            <span className="fill-opt__sub">{o.detail}</span>
          </button>
        ))}
      </div>
    </Dialog>
  )
}
