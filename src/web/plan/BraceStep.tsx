/**
 * PASO "ARRIOSTRES": los arriostres superiores del depósito, todos juntos. Se ponen de punta a punta
 * tocando los puntos que marca el programa (las columnas de cada pórtico y las del edificio), se
 * reparten solos a lo largo de los pasillos, y cada uno se elige de la lista para subirlo, correrlo,
 * cambiarle el nombre o sacarlo.
 */
import { Link2, MousePointer2, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { braceLines, spreadAllBraces } from '../../shared/plan/braces'
import type { PlacedRack } from '../../shared/plan/depot'
import { dropBraces, newId } from '../../shared/plan/edit'
import { freezeRacks } from '../../shared/plan/racks'
import { isColumnEnd, isWallEnd } from '../../shared/plan/types'
import { metros } from '../../shared/units'
import { Segmented } from '../components/ui'
import type { PlanRackLayer } from './PlanEditor'
import { rackNames } from './PlanNotes'
import { usePlan } from './planStore'

export function BraceStep({ rackLayer, racks }: { rackLayer?: PlanRackLayer; racks: PlacedRack[] }) {
  const { plan, tool, setTool, selection, select, commit } = usePlan()
  const [every, setEvery] = useState(5)
  const [note, setNote] = useState<string | null>(null)
  const lines = useMemo(() => (rackLayer ? braceLines(plan, racks, rackLayer.size) : []), [plan, racks, rackLayer])
  if (!rackLayer || !racks.length) return <p className="muted">Todavía no hay racks: ubicalos en el paso Distribución y después poné los arriostres acá.</p>
  const names = rackNames(rackLayer.racks)
  const fila = (id: string) => (names.get(id) ? `fila ${names.get(id)}` : 'rack')
  const valid = new Set(lines.map((l) => l.brace.id))
  const lost = (plan.braces ?? []).filter((b) => !valid.has(b.id))
  const total = lines.reduce((n, l) => n + l.length, 0)
  const selId = selection?.kind === 'brace' ? selection.id : null
  const spread = () => commit((p) => {
    const res = spreadAllBraces(freezeRacks(p, rackLayer.racks), rackLayer.size, every, (id) => rackLayer.tops?.[id] ?? 0, () => newId('ar'))
    setNote(res.added ? `Se pusieron ${res.added} arriostre${res.added === 1 ? '' : 's'}, uno cada ${every} pórticos en cada pasillo. Después acomodá a mano los que quieras.` : 'No había dónde poner más: cada pasillo ya tiene los suyos (o las filas no tienen otra enfrente).')
    return res.plan
  })
  const removeAll = () => { commit((p) => dropBraces(p, (p.braces ?? []).map((b) => b.id))); select(null) }
  return (
    <div className="brace-step">
      <Segmented label="Qué hacer en el plano" value={tool === 'brace' ? 'poner' : 'elegir'} onChange={(v) => setTool(v === 'poner' ? 'brace' : 'select')}
        options={[{ value: 'poner', label: <><Link2 size={14} aria-hidden /> Poner arriostres</> }, { value: 'elegir', label: <><MousePointer2 size={14} aria-hidden /> Elegir y mover</> }]} />
      <p className="muted small">{tool === 'brace'
        ? 'Tocá un punto (la columna de un pórtico, o una columna del edificio) y después el otro: el arriostre queda de punta a punta. Para llevarlo a la pared, tocá la pared de enfrente. Tocando las dos mismas puntas de uno que ya está, se saca.'
        : 'Tocá un arriostre en el plano, en el 3D o en la lista para subirlo, correrlo de pórtico, repetirlo a lo largo del pasillo o sacarlo.'}</p>
      {/* repartir solos, como se hace en obra: uno cada tantos pórticos en cada pasillo */}
      <div className="brace-ctl__spread">
        <label className="brace-ctl__every">Repartir solos: uno cada
          <select value={every} onChange={(e) => setEvery(Number(e.target.value))} aria-label="Cada cuántos pórticos va un arriostre">
            {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          pórticos
        </label>
        <button type="button" className="rack-part__del" onClick={spread}>+ Repartir en todos los pasillos</button>
        {note && <p className="muted small">{note}</p>}
      </div>
      <div className="brace-step__head">
        <strong>{lines.length ? `${lines.length} arriostre${lines.length === 1 ? '' : 's'} · ${metros(total)} en total` : 'Todavía no hay arriostres'}</strong>
        {(lines.length > 0 || lost.length > 0) && <button type="button" className="link-btn" onClick={removeAll}>Sacar todos</button>}
      </div>
      {lines.length > 0 && (
        <ol className="brace-step__list">
          {lines.map((l, i) => {
            const b = l.brace
            const to = isWallEnd(b.b) ? 'la pared' : isColumnEnd(b.b) ? 'columna del edificio' : `${fila(b.b.rack)} · pórtico ${b.b.frame + 1}`
            return (
              <li key={b.id} className={selId === b.id ? 'is-on' : ''}>
                <button type="button" className="brace-step__item" onClick={() => select({ kind: 'brace', id: b.id })} title="Elegir este arriostre para editarlo">
                  <span className="brace-step__n">{i + 1}</span>
                  <span className="brace-step__txt"><b>{fila(b.a.rack)} · pórtico {b.a.frame + 1}</b> → {to}<small>{metros(l.length)} · a {metros(l.height)}{b.name ? ` · ${b.name}` : ''}</small></span>
                </button>
                <button type="button" className="rack-part__x" aria-label="Sacar este arriostre" title="Sacar este arriostre" onClick={() => { commit((p) => dropBraces(p, [b.id])); if (selId === b.id) select(null) }}><Trash2 size={15} aria-hidden /></button>
              </li>
            )
          })}
        </ol>
      )}
      {lost.length > 0 && <p className="muted small">{lost.length === 1 ? 'Hay un arriostre que ya no vale' : `Hay ${lost.length} arriostres que ya no valen`} (se movió o se borró lo que unía): <button type="button" className="link-btn" onClick={() => commit((p) => dropBraces(p, lost.map((b) => b.id)))}>sacarlos</button></p>}
    </div>
  )
}
