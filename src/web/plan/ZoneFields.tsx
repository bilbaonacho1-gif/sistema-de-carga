/**
 * QUÉ VA EN CADA ZONA DE RACKS: un producto o varios combinados. Los módulos de rack selectivo se
 * llenan solos; penetrable y estanterías, mientras no se armen, dejan su lugar reservado y marcado.
 */
import { ArrowLeftRight, LayoutGrid, Lock, Trash2 } from 'lucide-react'
import { moduleSize } from '../../shared/plan/depot'
import { updateRect } from '../../shared/plan/edit'
import { fillZone, racksInZone } from '../../shared/plan/racks'
import type { PlanRackArea, PlanZonePart } from '../../shared/plan/types'
import { partLabel, partPercents, PRODUCTS, setPercent, togglePart, withParts, zoneParts } from '../../shared/plan/zoneParts'
import { defaultModuleId, moduleColor, moduleList } from '../../shared/rack/modules'
import type { RackConfiguration } from '../../shared/rack/types'
import { metros, metrosNum } from '../../shared/units'
import { NumberStepper } from '../components/fields'
import { Button, Field, Segmented, Select } from '../components/ui'
import { useDesigner } from '../pages/designer/designerStore'
import { usePlan } from './planStore'

const RESERVED = PRODUCTS.filter((p) => !p.ready) as unknown as { id: 'penetrable' | 'estanteria'; name: string; short: string }[]

/** Los módulos del proyecto y el que usa una zona cuando no eligió ninguno. */
function useZoneModules(config: RackConfiguration) {
  const chosen = usePlan((s) => s.layout.type)
  const mods = moduleList(config)
  const whole = chosen && mods.some((m) => m.id === chosen) ? chosen : defaultModuleId(config)
  // con un solo módulo en el proyecto no hace falta la letra
  const name = (id: string) => (mods.length > 1 ? mods.find((m) => m.id === id)?.name : undefined)
  // el módulo de una parte (si no eligió, o el que tenía ya no está, el de todo el depósito)
  const moduleOf = (p: PlanZonePart) => (p.module && mods.some((m) => m.id === p.module) ? p.module : whole)
  return { mods, whole, name, moduleOf }
}

/** El color y el nombre de una parte: el del módulo, o un rayado gris si es un lugar reservado. */
function Dot({ index }: { index: number }) {
  const c = moduleColor(index)
  return <i className={index < 0 ? 'zone-dot zone-dot--reserved' : 'zone-dot'} style={index < 0 ? undefined : { background: c.fill, borderColor: c.stroke }} aria-hidden />
}

/** La ficha de una zona: qué productos van, cuánto ocupa cada uno y cómo se reparten. */
export function ZoneProducts({ area }: { area: PlanRackArea }) {
  const { plan, commit, layout, setNotice } = usePlan()
  const config = useDesigner((s) => s.config)
  const { mods, whole, moduleOf } = useZoneModules(config)
  const parts = zoneParts(area).map((p) => (p.product ? p : { ...p, module: moduleOf(p) }))
  const pct = partPercents(parts)
  const upd = (patch: Partial<PlanRackArea>) => commit((pl) => updateRect(pl, 'area', area.id, () => patch))
  const rows: { key: string; what: Pick<PlanZonePart, 'module' | 'product'>; title: string; note: string; index: number }[] = [
    ...mods.map((m, i) => ({ key: m.id, what: { module: m.id }, title: mods.length > 1 ? `Selectivo ${m.name}` : 'Rack selectivo', note: `${metrosNum(m.spec.width)} × ${metrosNum(m.spec.depth)} × ${metros(m.spec.height)}`, index: i })),
    ...RESERVED.map((p) => ({ key: p.id, what: { product: p.id }, title: p.name, note: 'Reserva el lugar', index: -1 })),
  ]
  const at = (w: Pick<PlanZonePart, 'module' | 'product'>) => parts.findIndex((p) => (w.product ? p.product === w.product : !p.product && p.module === w.module))
  const fill = () => {
    const size = moduleSize(config).size, inside = racksInZone(plan, size, area.id).length
    if (inside && !window.confirm(`¿Llenar ${area.name}? ${inside === 1 ? 'El rack que está' : `Los ${inside} racks que están`} adentro se ${inside === 1 ? 'cambia' : 'cambian'} por los nuevos. Los de afuera quedan como están.`)) return
    const r = fillZone(plan, size, layout, area.id)
    if (!r.added) { setNotice(`No entra ningún rack en ${area.name}: agrandá la zona o achicá el pasillo.`); return }
    commit(() => r.plan)
  }
  const fillable = parts.some((p) => !p.product)
  return (
    <div className="field zone-prods">
      <span className="field__label">¿Qué va en esta zona? Podés elegir varios</span>
      <ul className="zone-prods__list">
        {rows.map((r) => {
          const k = at(r.what), on = k >= 0
          return (
            <li key={r.key} className={on ? 'is-on' : undefined}>
              <label>
                <input type="checkbox" checked={on} disabled={on && parts.length === 1} onChange={() => upd(togglePart(area, r.what, whole))} />
                <Dot index={r.index} />
                <span><strong>{r.title}{r.what.product && <Lock size={12} aria-label="Todavía no se arma" />}</strong><small>{r.note}</small></span>
              </label>
              {on && parts.length > 1 && (
                <NumberStepper label="Ocupa (%)" value={pct[k]} min={5} max={95} step={5} onChange={(v) => upd(withParts(setPercent(parts, k, v)))} />
              )}
            </li>
          )
        })}
      </ul>
      {parts.some((p) => p.product) && <p className="muted small">Lo que tiene candado todavía no se arma: por ahora queda el lugar reservado y marcado en el plano, sin racks.</p>}
      {parts.length > 1 && <>
        <Field label="Cómo se reparten la zona">{() => (
          <Segmented label="Cómo se reparten la zona" value={area.split ?? 'x'} onChange={(split) => upd({ split })}
            options={[{ value: 'x', label: 'Uno al lado del otro' }, { value: 'y', label: 'Uno arriba del otro' }]} />
        )}</Field>
        <Button size="sm" icon={ArrowLeftRight} onClick={() => upd(withParts([...parts].reverse()))}>Dar vuelta el orden</Button>
      </>}
      {fillable && (plan.racks
        ? <Button size="sm" variant="primary" icon={LayoutGrid} onClick={fill}>Llenar esta zona</Button>
        : <p className="muted small">La zona se llena sola con lo que elijas{parts.length > 1 ? `, con un pasillo de ${metros(layout.aisle)} entre uno y otro` : ''}.</p>)}
    </div>
  )
}

/** Las zonas marcadas, con lo que va en cada una: se cambia ahí mismo o, para combinar, en la ficha de la zona. */
export function ZoneList() {
  const { plan, commit, select, selection } = usePlan()
  const config = useDesigner((s) => s.config)
  const { mods, whole, name, moduleOf } = useZoneModules(config)
  const areas = plan.rackAreas ?? []
  if (!areas.length) return null
  return (
    <ul className="sectors__list zone-list">
      {areas.map((a) => {
        const parts = zoneParts(a).map((p) => (p.product ? p : { ...p, module: moduleOf(p) }))
        const only = parts.length === 1 ? parts[0].product ?? parts[0].module : 'varios'
        const pick = (v: string) => {
          if (v === 'varios') { select({ kind: 'area', id: a.id }); return }
          const product = RESERVED.find((p) => p.id === v)?.id
          commit((pl) => updateRect(pl, 'area', a.id, () => withParts([product ? { product, share: 1 } : { module: v, share: 1 }])))
        }
        return (
          <li key={a.id} className={selection?.kind === 'area' && selection.id === a.id ? 'is-on' : undefined}>
            <button type="button" className="sectors__name" onClick={() => select({ kind: 'area', id: a.id })} title="Elegirla, para ver y cambiar lo que lleva">
              {parts.map((p, i) => <Dot key={i} index={p.product ? -1 : mods.findIndex((m) => m.id === p.module)} />)}
              {a.name} <span>{metrosNum(a.w)} × {metros(a.d)}</span>
            </button>
            <Select aria-label={`Qué va en ${a.name}`} value={only} onChange={(e) => pick(e.target.value)}>
              {mods.map((m) => <option key={m.id} value={m.id}>{mods.length > 1 ? `Selectivo ${m.name}` : 'Selectivo'}{m.id === whole && mods.length > 1 ? ' (el general)' : ''}</option>)}
              {RESERVED.map((p) => <option key={p.id} value={p.id}>{p.short} (reservar)</option>)}
              <option value="varios">{parts.length > 1 ? parts.map((p) => partLabel(p, name)).join(' + ') : 'Combinar varios…'}</option>
            </Select>
            <button type="button" className="sectors__del" aria-label={`Sacar ${a.name}`} title="Sacar esta zona"
              onClick={() => { commit((p) => ({ ...p, rackAreas: p.rackAreas?.filter((x) => x.id !== a.id) })); select(null) }}><Trash2 size={15} aria-hidden /></button>
          </li>
        )
      })}
    </ul>
  )
}
