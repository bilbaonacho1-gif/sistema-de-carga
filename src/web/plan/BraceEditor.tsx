/**
 * EL ARRIOSTRE ELEGIDO (tocado en el plano, en el 3D o en la lista del paso Arriostres): de qué columna a
 * cuál va (otro rack, la pared o una columna del edificio), su largo, su altura (la de las columnas de los
 * pórticos), correrlo al pórtico de al lado, repetirlo a lo largo del pasillo, cómo se llama en la lista
 * de materiales, y sacarlo.
 */
import { AlertTriangle, ChevronLeft, ChevronRight, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { braceCols, braceColumnTarget, braceEnds, braceTargets, braceWallTarget, frameTop, loadTopOf, spreadBraces } from '../../shared/plan/braces'
import type { PlacedRack } from '../../shared/plan/depot'
import { dropBraces, newId, setColumnHeight, setFrameHeight } from '../../shared/plan/edit'
import { freezeRacks } from '../../shared/plan/racks'
import { isColumnEnd, isRackEnd, isWallEnd, type Plan, type PlanBrace } from '../../shared/plan/types'
import { DESIGN_RULES } from '../../shared/rack/technicalSpecs'
import { metros } from '../../shared/units'
import { NumberStepper } from '../components/fields'
import { Field } from '../components/ui'
import type { PlanRackLayer } from './PlanEditor'
import { rackNames } from './PlanNotes'
import { usePlan } from './planStore'

const L = DESIGN_RULES.limits
/** Más largo que esto, la columna que hace de arriostre va empalmada (una columna viene de hasta 6 m). */
const ONE_PIECE = 6000

/** ¿Algún otro arriostre usa ese pórtico? (entonces sus columnas se quedan como están) */
const usedElsewhere = (plan: Plan, id: string, rack: string, frame: number) =>
  (plan.braces ?? []).some((b) => b.id !== id && ((b.a.rack === rack && b.a.frame === frame) || (isRackEnd(b.b) && b.b.rack === rack && b.b.frame === frame)))

export function BraceEditor({ id, rackLayer, racks }: { id: string; rackLayer: PlanRackLayer; racks: PlacedRack[] }) {
  const { plan, commit, select } = usePlan()
  const [every, setEvery] = useState(5)
  const [spreadNote, setSpreadNote] = useState<string | null>(null)
  const br = plan.braces?.find((b) => b.id === id)
  if (!br) return <p className="muted small">Ese arriostre ya no está.</p>
  const names = rackNames(rackLayer.racks)
  const ends = braceEnds(plan, rackLayer.racks, br, rackLayer.size)
  const toWall = isWallEnd(br.b), toColumn = isColumnEnd(br.b)
  // la punta de enfrente, si es un rack
  const bEnd = isRackEnd(br.b) ? br.b : null
  const ra = racks.find((r) => r.placement.id === br.a.rack)
  const rb = bEnd ? racks.find((r) => r.placement.id === bEnd.rack) : undefined
  const remove = () => { commit((p) => dropBraces(p, [id])); select(null) }
  if (!ends || !ra || (bEnd && !rb)) return (
    <div className="plan-sel">
      <h2 className="section-label">Arriostre</h2>
      <p className="rack-editor__issue"><AlertTriangle size={14} aria-hidden /> {toWall ? 'Ya no hay una pared enfrente de esa columna (o quedó a más de 12 m).' : toColumn ? 'Ya no está esa columna del edificio (o quedó a más de 12 m).' : 'Ya no están las dos columnas que unía (o quedaron a más de 12 m).'}</p>
      <button type="button" className="rack-part__del" onClick={remove}><Trash2 size={14} aria-hidden /> Sacar este arriostre</button>
    </div>
  )
  const cols = braceCols(br, rackLayer.racks)
  /** Hacia qué lado del rack de salida va (desde la columna 1, hacia abajo/derecha del plano; desde la 0, hacia arriba/izquierda). */
  const sideA: -1 | 1 = cols.a === 1 ? 1 : -1
  const height = rb && bEnd ? Math.min(frameTop(ra, br.a.frame), frameTop(rb, bEnd.frame)) : frameTop(ra, br.a.frame)
  const loadTop = Math.max(loadTopOf(ra), rb ? loadTopOf(rb) : 0)
  const fila = (rack: string) => (names.get(rack) ? `la fila ${names.get(rack)}` : 'un rack')
  const patch = (fn: (b: PlanBrace) => PlanBrace) => commit((p) => ({ ...p, braces: (p.braces ?? []).map((b) => (b.id === id ? fn(b) : b)) }))
  /** La altura del arriostre: las columnas de los pórticos a esa altura. */
  const setHeight = (h: number) => commit((p) => {
    const base = freezeRacks(p, rackLayer.racks)
    return { ...base, racks: (base.racks ?? []).map((q) => (q.id === br.a.rack ? setFrameHeight(q, br.a.frame, h) : bEnd && q.id === bEnd.rack ? setFrameHeight(q, bEnd.frame, h) : q)) }
  })
  /** Una sola columna de uno de los pórticos (una puede quedar más baja y la otra más alta). */
  const setColumn = (rack: string, frame: number, side: 'front' | 'back', h: number) => commit((p) => {
    const base = freezeRacks(p, rackLayer.racks)
    return { ...base, racks: (base.racks ?? []).map((q) => (q.id === rack ? setColumnHeight(q, frame, side, h) : q)) }
  })
  /** Las dos columnas de un pórtico, como están ahora: [la de adelante, la de atrás]. */
  const columnsOf = (r: PlacedRack, frame: number): [number, number] => r.structure.frames.find((f) => f.key === frame)?.columns ?? [height, height]
  const ends2 = [{ r: ra, frame: br.a.frame, rack: br.a.rack }, ...(rb && bEnd ? [{ r: rb, frame: bEnd.frame, rack: bEnd.rack }] : [])]
  const uneven = ends2.some((e) => { const c = columnsOf(e.r, e.frame); return c[0] !== c[1] }) || (rb && bEnd ? frameTop(ra, br.a.frame) !== frameTop(rb, bEnd.frame) : false)
  /** Correr el arriostre un pórtico para un lado: las columnas de los pórticos nuevos suben y las de los viejos vuelven a ser como el resto. */
  const target = (step: number): { a: number; b?: number } | null => {
    const f = br.a.frame + step
    if (f < 0 || f > ra.placement.modules) return null
    if (isWallEnd(br.b)) return braceWallTarget(plan, rackLayer.racks, br.a.rack, f, rackLayer.size, br.b.wall) ? { a: f } : null
    // a una columna del edificio: sólo si desde el pórtico nuevo se sigue llegando a la misma columna
    if (isColumnEnd(br.b)) return braceColumnTarget(plan, rackLayer.racks, br.a.rack, f, rackLayer.size, sideA)?.column === br.b.column ? { a: f } : null
    const t = braceTargets(rackLayer.racks, br.a.rack, f, rackLayer.size).find((x) => x.rack === bEnd!.rack)
    return t ? { a: f, b: t.frame } : null
  }
  const move = (step: number) => {
    const t = target(step)
    if (!t) return
    commit((p) => {
      const base = freezeRacks(p, rackLayer.racks)
      const racksNext = (base.racks ?? []).map((q) => {
        let out = q
        if (q.id === br.a.rack && !usedElsewhere(base, id, q.id, br.a.frame)) out = setFrameHeight(out, br.a.frame, undefined)
        if (bEnd && q.id === bEnd.rack && !usedElsewhere(base, id, q.id, bEnd.frame)) out = setFrameHeight(out, bEnd.frame, undefined)
        if (q.id === br.a.rack) out = setFrameHeight(out, t.a, height)
        if (bEnd && t.b !== undefined && q.id === bEnd.rack) out = setFrameHeight(out, t.b, height)
        return out
      })
      return { ...base, racks: racksNext, braces: (base.braces ?? []).map((b) => (b.id === id ? { ...b, a: { ...b.a, frame: t.a }, b: !isRackEnd(b.b) || t.b === undefined ? b.b : { ...b.b, frame: t.b } } : b)) }
    })
  }
  /** Repetir este arriostre a lo largo del pasillo: uno cada N pórticos, desde este hasta las puntas de la fila. */
  const spread = () => commit((p) => {
    const res = spreadBraces(freezeRacks(p, rackLayer.racks), rackLayer.size, br.a.rack, br.a.frame, sideA, every, (rid) => rackLayer.tops?.[rid] ?? loadTop, () => newId('ar'))
    setSpreadNote(res.added ? `Se pusieron ${res.added} arriostre${res.added === 1 ? '' : 's'} más, uno cada ${every} pórticos.` : `No había dónde poner más: los pórticos cada ${every} ya tienen el suyo (o no tienen rack enfrente).`)
    return res.plan
  })
  const canSpread = !!bEnd && ra.placement.modules >= every && braceTargets(rackLayer.racks, br.a.rack, br.a.frame, rackLayer.size).some((t) => t.side === sideA)
  const defaultName = toWall ? 'Arriostre superior a la pared' : toColumn ? 'Arriostre superior a la columna' : 'Arriostre superior sobre el pasillo'
  return (
    <div className="plan-sel brace-editor">
      <h2 className="section-label">{toWall ? 'Arriostre a la pared' : toColumn ? 'Arriostre a la columna del edificio' : 'Arriostre sobre el pasillo'}</h2>
      <p className="muted small">De la columna del pórtico {br.a.frame + 1} de {fila(br.a.rack)} {bEnd ? `a la del pórtico ${bEnd.frame + 1} de ${fila(bEnd.rack)}` : toColumn ? 'a la columna del edificio' : 'a la pared de enfrente'} · {metros(ends.length)} de largo · una columna {ra.structure.upright.name ?? ra.structure.upright.id} acostada, tomada con una base en cada punta.</p>
      {ends.length > ONE_PIECE && <p className="muted small"><AlertTriangle size={13} aria-hidden /> Más de {ONE_PIECE / 1000} m: va empalmada (dos tramos de columna).</p>}
      <NumberStepper label="Altura" meters value={height} min={L.height.min} max={L.height.max + 4000} step={100} typedStep={10}
        onChange={setHeight} hint={toWall ? 'Va arriba de todo: las columnas de este pórtico quedan a esta altura; en la pared se fija a la misma altura.' : toColumn ? 'Va arriba de todo: las columnas de este pórtico quedan a esta altura; en la columna del edificio se fija a la misma altura.' : 'Va arriba de todo: las columnas de los dos pórticos quedan a esta altura. Abajo podés dejar cada columna a su alto.'} />
      {/* cada columna por separado: por ejemplo, alta la que sostiene el arriostre y más baja la otra */}
      <details className="plan-more brace-editor__cols" open={uneven}>
        <summary>Alto de cada columna por separado</summary>
        <p className="muted small">Una puede quedar más baja y otra más alta. El arriostre apoya en la más alta de cada pórtico; nunca quedan por debajo de las vigas que sostienen.</p>
        {ends2.map((e, i) => {
          const c = columnsOf(e.r, e.frame)
          return (
            <div key={i} className="brace-editor__frame">
              <strong>Pórtico {e.frame + 1} de {fila(e.rack)}</strong>
              <div className="plan-xy">
                <NumberStepper label="Columna de adelante" meters value={c[0]} min={L.height.min} max={L.height.max} step={100} typedStep={10} onChange={(v) => setColumn(e.rack, e.frame, 'front', v)} />
                <NumberStepper label="Columna de atrás" meters value={c[1]} min={L.height.min} max={L.height.max} step={100} typedStep={10} onChange={(v) => setColumn(e.rack, e.frame, 'back', v)} />
              </div>
            </div>
          )
        })}
      </details>
      {height <= loadTop && <p className="rack-editor__issue"><AlertTriangle size={14} aria-hidden /> La carga de arriba llega a {metros(Math.round(loadTop / 10) * 10)}: así el arriostre queda metido entre la carga. Subilo.</p>}
      <div className="brace-editor__move">
        <button type="button" className="vp-btn" disabled={!target(-1)} onClick={() => move(-1)}><ChevronLeft size={14} aria-hidden /> Pórtico anterior</button>
        <button type="button" className="vp-btn" disabled={!target(1)} onClick={() => move(1)}>Pórtico siguiente <ChevronRight size={14} aria-hidden /></button>
      </div>
      {/* en obra no va uno por pórtico: se reparten cada 3, 4 o 5 pórticos a lo largo del pasillo */}
      {canSpread && (
        <div className="brace-ctl__spread">
          <label className="brace-ctl__every">Repetirlo cada
            <select value={every} onChange={(e) => setEvery(Number(e.target.value))} aria-label="Cada cuántos pórticos va un arriostre">
              {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            pórticos
          </label>
          <button type="button" className="rack-part__del" onClick={spread}>+ Repetir a lo largo del pasillo, desde este hasta las puntas</button>
          {spreadNote && <p className="muted small">{spreadNote}</p>}
        </div>
      )}
      <Field label="Cómo se llama en la lista de materiales" hint={`Por ejemplo el perfil o el caño que se usa. Vacío: ${defaultName}.`}>{(fid) => (
        <input id={fid} className="input" defaultValue={br.name ?? ''} placeholder={defaultName}
          onBlur={(e) => { const v = e.target.value.trim(); if (v !== (br.name ?? '')) patch((b) => ({ ...b, name: v || undefined })) }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
      )}</Field>
      <button type="button" className="rack-part__del" onClick={remove}><Trash2 size={14} aria-hidden /> Sacar este arriostre (o Supr)</button>
    </div>
  )
}
