/**
 * PIEZAS DE UN RACK. En el 3D, con el rack visto solo, se toca una viga o un parante y acá se
 * cambia SÓLO esa pieza (marcada en amarillo en los dos lados):
 *  - una viga: su altura (sólo esa viga), y el largo y el perfil de las vigas de su módulo (el
 *    hueco entre dos parantes: las vigas de un mismo hueco miden lo mismo);
 *  - un parante: su alto (nunca más bajo que las vigas que sostiene).
 * Más abajo, plegado, lo que vale para todo el rack (largo, perfiles, alturas, alto y fondo).
 */
import { AlertTriangle, Focus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { placementStructure } from '../../shared/plan/depot'
import { wallTieStatus } from '../../shared/plan/wallTies'
import { addBrace, braceColumnTarget, braceHeightFor, braceTargets, braceWallTarget, spreadBraces } from '../../shared/plan/braces'
import { dropBraces, newId } from '../../shared/plan/edit'
import { freezeRacks, guarded, mapRacks, moduleTypeAt, rackSelection, removeRackModule, setModuleType } from '../../shared/plan/racks'
import { moduleColor, moduleList } from '../../shared/rack/modules'
import { isColumnEnd, isRackEnd, isWallEnd, type BraceFarEnd, type ModulePieces, type RackPlacement } from '../../shared/plan/types'
import { isOwnProfile, profilesOf } from '../../shared/rack/profiles'
import { DESIGN_RULES } from '../../shared/rack/technicalSpecs'
import { BRACE, braceLayout } from '../../shared/rack/bracingPlan'
import type { FrameParts, LevelLayout, RackConfiguration, RackStructure } from '../../shared/rack/types'
import { metros } from '../../shared/units'
import { NumberStepper, Switch } from '../components/fields'
import { Field, Select } from '../components/ui'
import type { PlanRackLayer } from './PlanEditor'
import { usePlan, type RackPiece } from './planStore'
import { rackNames } from './PlanNotes'
import { BeamSelect } from '../pages/designer/BeamOptions'

const L = DESIGN_RULES.limits
const OWN: (keyof RackPlacement)[] = ['beamLength', 'frameDepth', 'beamElevations', 'uprightId', 'beamId', 'height', 'mods', 'frameHeights', 'frameParts']
const GAP = 200

/** Alturas de viga con una cambiada: sin pasar el tope del parante y sin pisar a las vecinas. */
function withBeamAt(elevs: number[], i: number, v: number, height: number): number[] {
  const arr = [...elevs]
  const top = height - DESIGN_RULES.topMargin
  arr[i] = Math.max(DESIGN_RULES.holePitch + i * GAP, Math.min(v, top - (arr.length - 1 - i) * GAP))
  for (let k = i + 1; k < arr.length; k++) arr[k] = Math.max(arr[k], arr[k - 1] + GAP)
  for (let k = i - 1; k >= 0; k--) arr[k] = Math.min(arr[k], arr[k + 1] - GAP)
  return arr
}

/** Saca lo vacío: un módulo sin nada propio deja de estar en la lista. */
function cleanMods(mods: Record<number, ModulePieces>): Record<number, ModulePieces> | undefined {
  const out: Record<number, ModulePieces> = {}
  for (const [k, v] of Object.entries(mods)) {
    const o = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)) as ModulePieces
    if (Object.keys(o).length) out[Number(k)] = o
  }
  return Object.keys(out).length ? out : undefined
}

const freeHint = (lv: LevelLayout | undefined) => !lv || !Number.isFinite(lv.clearHeight) ? undefined
  : lv.loadHeight < DESIGN_RULES.minLoadHeight ? `⚠ Libre hasta la de arriba: ${metros(lv.clearHeight)}: no entra un pallet`
  : `Libre hasta la de arriba: ${metros(lv.clearHeight)}`

/**
 * Saca SÓLO la pieza elegida en el 3D (no el rack entero): una viga de un módulo, o el módulo entero
 * (el rack se acorta, o queda partido en dos si era uno del medio). Un pórtico solo no se saca.
 * Devuelve false si no había nada para sacar.
 */
export function removePickedPiece(piece: RackPiece, rackLayer: PlanRackLayer, s: RackStructure): boolean {
  const st = usePlan.getState()
  const r = rackLayer.racks.find((x) => x.id === piece.rack)
  if (!r || piece.kind !== 'beam') return false
  const base = freezeRacks(st.plan, rackLayer.racks)
  if (piece.plane >= 0) {
    const mod = s.rows[0]?.modules.find((x) => x.key === piece.module)
    const elevs = mod?.levels.filter((l) => l.hasBeam).map((l) => l.elevation) ?? []
    if (elevs.length <= 1) return false
    const mods = cleanMods({ ...r.mods, [piece.module]: { ...r.mods?.[piece.module], beamElevations: elevs.filter((_, k) => k !== piece.plane) } })
    st.commit(() => mapRacks(base, [r.id], (q) => ({ ...q, mods })))
    st.setPiece({ ...piece, plane: -1 })
    return true
  }
  const res = removeRackModule(base, r.id, piece.module, rackLayer.size)
  st.commit(() => res.plan)
  st.setPiece(null)
  // se sigue viendo lo que quedó del rack
  if (st.isolate?.includes(r.id)) {
    const iso = [...st.isolate.filter((id) => id !== r.id), ...res.ids]
    st.setIsolate(iso.length ? iso : null)
  }
  st.select(res.ids.length ? rackSelection([res.ids[0]]) : null)
  return true
}

/**
 * Arriostre superior desde este pórtico: une su columna, arriba de todo, con la del rack de enfrente
 * (el sistema busca el rack y el pórtico que le quedan derecho), con una columna del edificio que tenga
 * enfrente o, si de ese lado el pasillo da contra una pared, con la pared. Va a la altura de la columna más baja: para que pase por encima de la carga, se
 * suben las columnas de los dos lados.
 */
function BraceControls({ r, frame, top, loadTop, rackLayer }: { r: RackPlacement; frame: number; top: number; loadTop: number; rackLayer: PlanRackLayer }) {
  const { plan, commit } = usePlan()
  const mine = (plan.braces ?? []).filter((b) => (b.a.rack === r.id && b.a.frame === frame) || (isRackEnd(b.b) && b.b.rack === r.id && b.b.frame === frame))
  const other = (b: (typeof mine)[number]): BraceFarEnd => (b.a.rack === r.id && b.a.frame === frame ? b.b : b.a)
  const targets = braceTargets(rackLayer.racks, r.id, frame, rackLayer.size)
    .filter((t) => !mine.some((b) => { const o = other(b); return isRackEnd(o) && o.rack === t.rack && o.frame === t.frame }))
  // una columna del edificio enfrente (de cada lado), si no hay ya un arriostre hasta ella
  const columns = ([-1, 1] as const).map((side) => braceColumnTarget(plan, rackLayer.racks, r.id, frame, rackLayer.size, side)).filter((c) => !!c)
    .filter((c) => !mine.some((b) => { const o = other(b); return isColumnEnd(o) && o.column === c.column }))
  // del lado donde no hay rack ni columna enfrente, la pared (si está a menos de 8 m)
  const sideUsed = (side: -1 | 1) => targets.some((t) => t.side === side) || braceTargets(rackLayer.racks, r.id, frame, rackLayer.size).some((t) => t.side === side)
    || columns.some((c) => c.side === side) || mine.some((b) => { const o = other(b); return (isWallEnd(o) && o.wall === side) || (isColumnEnd(o) && o.side === side) })
  const walls = ([-1, 1] as const).filter((side) => !sideUsed(side)).map((side) => braceWallTarget(plan, rackLayer.racks, r.id, frame, rackLayer.size, side)).filter((w) => !!w)
  const need = braceHeightFor(loadTop)
  /** Pone el arriostre y sube las columnas de los pórticos para que pase por encima de la carga. */
  const add = (b: BraceFarEnd) => commit((p) => addBrace(freezeRacks(p, rackLayer.racks), { rack: r.id, frame }, b,
    (id) => rackLayer.tops?.[id] ?? loadTop, newId('ar')))
  const names = rackNames(rackLayer.racks)
  const remove = (id: string) => commit((p) => dropBraces(p, [id]))
  // en obra no va uno por pórtico: se reparten cada 3, 4 o 5 pórticos a lo largo del pasillo (más seguido cuanto más alto el rack)
  const [every, setEvery] = useState(5)
  const [spreadNote, setSpreadNote] = useState<string | null>(null)
  const spread = (side: -1 | 1, who: string) => commit((p) => {
    const res = spreadBraces(freezeRacks(p, rackLayer.racks), rackLayer.size, r.id, frame, side, every, (id) => rackLayer.tops?.[id] ?? loadTop, () => newId('ar'))
    setSpreadNote(res.added ? `Se pusieron ${res.added} arriostre${res.added === 1 ? '' : 's'} hasta ${who}, uno cada ${every} pórticos.` : `No había dónde poner más arriostres hasta ${who}: los pórticos cada ${every} ya tienen el suyo.`)
    return res.plan
  })
  const fila = (id: string) => (names.get(id) ? `la fila ${names.get(id)}` : 'el rack de enfrente')
  // el reparto se ofrece cuando hay rack enfrente (con o sin arriostre ya en este pórtico) y la fila tiene más pórticos que el paso
  const spreadTargets = r.modules >= every ? braceTargets(rackLayer.racks, r.id, frame, rackLayer.size) : []
  const any = mine.length > 0 || targets.length > 0 || columns.length > 0 || walls.length > 0
  return (
    <div className="brace-ctl">
      <span className="field__label">Arriostre superior</span>
      {mine.map((b) => { const o = other(b); return (
        <div key={b.id} className="brace-ctl__row">
          <span>{isWallEnd(o) ? 'Hasta la pared de enfrente' : isColumnEnd(o) ? 'Hasta la columna del edificio de enfrente' : `Hasta el pórtico ${o.frame + 1} de ${names.get(o.rack) ? `la fila ${names.get(o.rack)}` : 'el rack de enfrente'}`}</span>
          <button type="button" className="rack-part__x" aria-label="Sacar este arriostre" title="Sacar este arriostre" onClick={() => remove(b.id)}><Trash2 size={15} aria-hidden /></button>
        </div>
      ) })}
      {targets.map((t) => (
        <button key={`${t.rack}-${t.frame}`} type="button" className="rack-part__del" onClick={() => add({ rack: t.rack, frame: t.frame })}>
          + Poner arriostre hasta {names.get(t.rack) ? `la fila ${names.get(t.rack)}` : 'el rack de enfrente'} · pasillo de {metros(t.gap)}
        </button>
      ))}
      {columns.map((c) => (
        <button key={`col-${c.side}`} type="button" className="rack-part__del" onClick={() => add({ column: c.column, side: c.side })}>
          + Poner arriostre hasta la columna del edificio · a {metros(c.gap)}
        </button>
      ))}
      {walls.map((w) => (
        <button key={`wall-${w.side}`} type="button" className="rack-part__del" onClick={() => add({ wall: w.side })}>
          + Poner arriostre hasta la pared · a {metros(w.gap)}
        </button>
      ))}
      {spreadTargets.length > 0 && (
        <div className="brace-ctl__spread">
          <label className="brace-ctl__every">Repartir uno cada
            <select value={every} onChange={(e) => setEvery(Number(e.target.value))} aria-label="Cada cuántos pórticos va un arriostre">
              {[3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            pórticos
          </label>
          {spreadTargets.map((t) => (
            <button key={`spread-${t.rack}`} type="button" className="rack-part__del" onClick={() => spread(t.side, fila(t.rack))}>
              + Repartir hasta {fila(t.rack)} · cada {every} pórticos, desde este hasta las puntas
            </button>
          ))}
          {spreadNote && <p className="muted small">{spreadNote}</p>}
        </div>
      )}
      {!any && <p className="muted small">No hay un rack enfrente, ni una columna del edificio, ni una pared (a menos de 8 m) a la altura de este pórtico.</p>}
      {any && (top <= loadTop
        ? <p className="rack-editor__issue"><AlertTriangle size={14} aria-hidden /> El arriostre va arriba de la columna ({metros(top)}) y la carga de arriba llega a {metros(Math.round(loadTop / 10) * 10)}: subí la columna de este pórtico (y la del de enfrente) para que pase por encima.</p>
        : <p className="muted small">Va arriba de todo, a {metros(top)} (o a la columna más baja de las dos). Pasa por encima de la carga ({metros(Math.round(loadTop / 10) * 10)}).</p>)}
      {(targets.length > 0 || columns.length > 0 || walls.length > 0) && !mine.length && <p className="muted small">Al ponerlo, las columnas del pórtico (y las del de enfrente) suben a {metros(need)} (si eran más bajas) para que pase por encima de la carga.</p>}
    </div>
  )
}

/**
 * Dónde le queda el conector regulable a pared a este rack: en qué pórticos va y, si no va, por qué
 * (a cuánto queda la espalda de la pared y hasta dónde llega el conector).
 */
export function WallTieNote({ r, config }: { r: RackPlacement; config: RackConfiguration }) {
  const plan = usePlan((st) => st.plan)
  const st = wallTieStatus(plan, r, placementStructure(config, r))
  if (!st.on) return null
  const cm = (mm: number) => `${Math.round(mm / 10)} cm`
  const ends = st.ends.length === 2 ? ' y en las dos puntas de la fila' : st.ends[0] === 'left' ? ' y en la punta izquierda de la fila' : st.ends[0] === 'right' ? ' y en la punta derecha de la fila' : ''
  let text: string
  if (r.pair && !st.frames.length) text = `Un par espalda con espalda no da a la pared por atrás: el conector a pared${st.ends.length ? ` va sólo${ends.replace(' y en', ' en')}` : ' sólo iría en las puntas de la fila (se eligen en Accesorios → Conectores y arriostres). Para ponerlo igual en la fila de atrás, tildá "a pared" en la barrita del plano'}.`
  else if (st.frames.length === st.total && st.total) text = `Conector a pared en los ${st.total} pórticos${ends}: la espalda queda a ${cm(Math.max(0, st.gap))} de la pared (llega hasta ${cm(st.reach)}).`
  else if (st.frames.length) text = `Conector a pared en ${st.frames.length} de ${st.total} pórticos${ends}: los demás quedan a más de ${cm(st.reach)} de la pared.`
  else if (!Number.isFinite(st.gap)) text = `Sin conector a pared${ends ? ` por atrás (va${ends.replace(' y en', ' en')})` : ''}: no hay pared detrás de este rack.`
  else text = `Sin conector a pared${ends ? ` por atrás (va${ends.replace(' y en', ' en')})` : ''}: la espalda queda a ${cm(st.gap)} de la pared y el conector llega hasta ${cm(st.reach)}. Acercá el rack ("Pegar a la pared" en la barrita) o alargá la chapa en Accesorios → Conectores y arriostres.`
  return <p className={`muted small wall-tie-note${!st.frames.length && !r.pair && Number.isFinite(st.gap) ? ' wall-tie-note--off' : ''}`}>{text}</p>
}

/**
 * `config`: la configuración con las medidas del módulo de la fila. `project`: la del proyecto entero
 * (con todos sus módulos A, B, C…), para poder armar cada módulo de la fila con uno distinto.
 */
export function RackParts({ r, rackLayer, config, project = config }: { r: RackPlacement; rackLayer: PlanRackLayer; config: RackConfiguration; project?: RackConfiguration }) {
  const { plan, commit, piece, setPiece, isolate, setIsolate, view3d, setView3d } = usePlan()
  const [note, setNote] = useState<string | null>(null)
  const s = useMemo(() => placementStructure(project, r), [project, r])
  // los módulos del proyecto: con más de uno, cada módulo de la fila puede ir con uno distinto
  const kinds = moduleList(project)
  const size = rackLayer.size
  const kindAt = (m: number) => moduleTypeAt(r, m, size) ?? kinds[0].id
  const mine = piece?.rack === r.id ? piece : null
  const all = profilesOf(config)
  const pickedKey = mine ? (mine.kind === 'beam' ? `b${mine.module}-${mine.plane}` : `u${mine.frame}`) : ''
  // al tocar una pieza en el 3D, su lugar en el panel queda a la vista
  useEffect(() => {
    if (!pickedKey) return
    requestAnimationFrame(() => document.querySelector('.rack-part.is-picked')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }, [pickedKey])

  const base = freezeRacks(plan, rackLayer.racks)
  /** Cambia piezas de este rack; si con la medida nueva no entra donde está, no se aplica y se avisa. */
  const set = (patch: Partial<RackPlacement>) => {
    const after = guarded(base, mapRacks(base, [r.id], (q) => ({ ...q, ...patch })), r.id, rackLayer.size)
    if (after === base) { setNote('Con esa medida el rack no entra donde está: pisaría una zona libre o un pasillo.'); return }
    commit(() => after)
    setNote(null)
  }
  const setMod = (m: number, patch: Partial<ModulePieces>) => set({ mods: cleanMods({ ...r.mods, [m]: { ...r.mods?.[m], ...patch } }) })
  /** Cambia las riendas o las bases de un pórtico (lo que queda como "lo de siempre" no se guarda). */
  const setFrameParts = (f: number, patch: Partial<FrameParts>) => {
    const one = Object.fromEntries(Object.entries({ ...r.frameParts?.[f], ...patch }).filter(([, v]) => v !== undefined)) as FrameParts
    const next = { ...r.frameParts }
    if (Object.keys(one).length) next[f] = one; else delete next[f]
    set({ frameParts: Object.keys(next).length ? next : undefined })
  }

  const width = r.beamLength ?? config.width, depth = r.frameDepth ?? config.depth, height = r.height ?? config.height
  const row = s.rows[0]
  // módulo "como el resto" (sin vigas propias) para las alturas de todo el rack
  const plainMod = row?.modules.find((mod) => !r.mods?.[mod.key]) ?? row?.modules[0]
  const levels = plainMod?.levels ?? []
  const beams = levels.filter((l) => l.hasBeam)
  const ownElev = !!r.beamElevations && r.beamElevations.length === beams.length
  const own = OWN.some((k) => r[k] !== undefined)
  const changed = Object.keys(r.mods ?? {}).length + new Set([...Object.keys(r.frameHeights ?? {}), ...Object.keys(r.frameParts ?? {})]).size
  const inIso = view3d && !!isolate?.includes(r.id)
  // hasta dónde llega la carga de arriba (un arriostre sobre el pasillo tiene que pasar por encima)
  const loadTop = Math.max(0, ...s.modules.map((mod) => { const t = mod.levels[mod.levels.length - 1]; return t ? t.elevation + s.pallet.height + t.loadHeight : 0 }))
  const profileHint = (id: string | undefined, name: string) => (id === undefined ? `Como el resto · ahora ${name}` : id === 'auto' ? `Automático · ahora ${name}` : 'Propio')

  // la pieza tocada
  let pickedCard = null
  if (mine?.kind === 'beam' && row) {
    const mod = row.modules.find((x) => x.key === mine.module)
    const mbeams = mod?.levels.filter((l) => l.hasBeam) ?? []
    if (mod) {
      const m = mine.module, o = r.mods?.[m]
      const elevs = mbeams.map((x) => x.elevation)
      // lo "de siempre" de este módulo: lo de la fila o, si está armado con otro módulo del proyecto, lo de ese
      const baseWidth = o?.type ? size.types?.[kindAt(m)]?.width ?? width : width
      const ownPieces = !!o && (o.width !== undefined || o.beamId !== undefined || o.beamElevations !== undefined || o.noFloor !== undefined)
      pickedCard = (
        <section className="rack-part is-picked" aria-label="Módulo elegido">
          <h4>Módulo {m + 1} de {r.modules}</h4>
          {/* con qué módulo del proyecto está armado ESTE módulo: se puede ir variando a lo largo de la fila */}
          {kinds.length > 1 && (
            <div className="mod-kind" role="group" aria-label="Con qué módulo del proyecto está armado este módulo">
              <span>Armado con el módulo</span>
              <div className="mod-kind__list">
                {kinds.map((k, i) => {
                  const on = kindAt(m) === k.id
                  return (
                    <button key={k.id} type="button" className={`mod-kind__b${on ? ' is-on' : ''}`} aria-pressed={on}
                      style={{ '--mk': moduleColor(i).stroke, '--mkf': moduleColor(i).fill } as CSSProperties}
                      onClick={() => { if (!on) set(setModuleType(r, m, k.id, size)) }}>{k.name}</button>
                  )
                })}
              </div>
              <p className="muted small">Comparte los pórticos con los módulos de al lado (no se duplican). El fondo y el parante son los de la fila.</p>
            </div>
          )}
          <p className="rack-part__sub">Sus vigas, de abajo hacia arriba</p>
          {mbeams.map((b, i) => (
            <div key={b.index} className={`rack-part__row rack-part__beam${mine.plane === i ? ' is-picked' : ''}`}
              onFocusCapture={() => { if (mine.plane !== i) setPiece({ rack: r.id, kind: 'beam', module: m, plane: i }) }}>
              <NumberStepper label={`Viga ${i + 1}${i === mbeams.length - 1 ? ' (la de arriba)' : ''}`} meters value={b.elevation} min={75} max={mod.height} step={75} typedStep={75}
                onChange={(v) => setMod(m, { beamElevations: withBeamAt(elevs, i, v, mod.height) })} hint={freeHint(mod.levels[b.index])} />
              {/* sacar sólo esta viga (por ejemplo, la de abajo para que pase el autoelevador) */}
              <button type="button" className="rack-part__x" disabled={mbeams.length <= 1} aria-label={`Sacar la viga ${i + 1} de este módulo`}
                title={mbeams.length <= 1 ? 'Es la última viga de este módulo: para dejar el hueco entero, partí el rack' : 'Sacar esta viga (y los pallets que apoyan en ella)'}
                onClick={() => { setMod(m, { beamElevations: elevs.filter((_, k) => k !== i) }); setPiece({ rack: r.id, kind: 'beam', module: m, plane: -1 }) }}>
                <Trash2 size={15} aria-hidden />
              </button>
            </div>
          ))}
          {(mod.own?.config ?? config).floorStorage && (
            <Switch label="Paso libre abajo" checked={!!o?.noFloor} onChange={(v) => setMod(m, { noFloor: v || undefined })}
              hint="Sin pallets en el piso de este módulo, para que pase el autoelevador." />
          )}
          <NumberStepper label="Largo de las vigas de este módulo" meters value={mod.width} min={L.width.min} max={L.width.max} step={100} typedStep={10}
            onChange={(v) => setMod(m, { width: v === baseWidth ? undefined : v })}
            hint={o?.width ? 'Propio de este módulo' : o?.type ? `El de su módulo (${metros(baseWidth)})` : `Como el resto (${metros(width)})`} />
          <Field label="Perfil de las vigas de este módulo" hint={o?.beamId ? 'Propio de este módulo' : `Como el resto · ahora ${mod.beam.name}`}>{(id) => (
            <BeamSelect id={id} value={o?.beamId ?? ''} onChange={(v) => setMod(m, { beamId: v || undefined })} beams={all.beams} text={(p) => `${p.name}${isOwnProfile(config, p.id) ? ' (mía)' : ''}`}>
              <option value="">Como el resto</option>
            </BeamSelect>
          )}</Field>
          {ownPieces && <button type="button" className="link-btn" onClick={() => setMod(m, { width: undefined, beamId: undefined, beamElevations: undefined, noFloor: undefined })}>Dejar este módulo como el resto</button>}
          {/* sacar sólo este módulo: el rack se acorta (o queda partido en dos si es uno del medio) */}
          <button type="button" className="rack-part__del" onClick={() => removePickedPiece({ rack: r.id, kind: 'beam', module: m, plane: -1 }, rackLayer, s)}>
            <Trash2 size={14} aria-hidden /> {r.modules <= 1 ? 'Sacar este módulo (es el único: se va el rack)' : m === 0 || m === r.modules - 1 ? 'Sacar sólo este módulo (el rack se acorta)' : 'Sacar sólo este módulo (el rack queda partido en dos)'}
          </button>
        </section>
      )
    }
  } else if (mine?.kind === 'upright' && row) {
    const f = row.frames.find((x) => x.key === mine.frame)
    if (f) {
      const k = mine.frame, ownH = r.frameHeights?.[k], op = r.frameParts?.[k]
      const bases = (f.bases[0] ? 1 : 0) + (f.bases[1] ? 1 : 0)
      pickedCard = (
        <section className="rack-part is-picked" aria-label="Pórtico elegido">
          <h4>Pórtico {k + 1} de {r.modules + 1}</h4>
          <p className="rack-part__sum">2 columnas ({f.columns[0] === f.columns[1] ? metros(f.columns[0]) : `${metros(f.columns[0])} y ${metros(f.columns[1])}`}) · {bases === 1 ? '1 base' : `${bases} bases`} · {f.diagonals + f.horizontals} riendas</p>
          <NumberStepper label="Alto de las dos columnas" meters value={ownH ?? height} min={L.height.min} max={L.height.max} step={100} typedStep={10}
            onChange={(v) => { const fh = { ...r.frameHeights, [k]: v }; const one = { ...r.frameParts?.[k] }; delete one.frontHeight; delete one.backHeight; const fp = { ...r.frameParts }; if (Object.keys(one).length) fp[k] = one; else delete fp[k]; set({ frameHeights: fh, frameParts: Object.keys(fp).length ? fp : undefined }) }}
            hint={ownH ? 'Propio · no puede quedar más bajo que las vigas que sostiene' : `Como el resto (${metros(height)})`} />
          {/* una columna más alta que la otra (por ejemplo, donde va un arriostre superior) */}
          <div className="plan-xy">
            <NumberStepper label="Columna de adelante" meters value={f.columns[0]} min={L.height.min} max={L.height.max} step={100} typedStep={10}
              onChange={(v) => setFrameParts(k, { frontHeight: v })} hint={op?.frontHeight === undefined ? 'Igual que la otra' : 'Propia'} />
            <NumberStepper label="Columna de atrás" meters value={f.columns[1]} min={L.height.min} max={L.height.max} step={100} typedStep={10}
              onChange={(v) => setFrameParts(k, { backHeight: v })} hint={op?.backHeight === undefined ? 'Igual que la otra' : 'Propia'} />
          </div>
          <p className="muted small">Una columna puede ser más alta que la otra, por ejemplo donde va un arriostre superior. La de adelante es la del lado del pasillo.</p>
          <div className="plan-xy">
            <NumberStepper label="Riendas diagonales" value={f.diagonals} min={0} max={60} step={1} onChange={(v) => setFrameParts(k, { diagonals: v, braceNodes: undefined })}
              hint={f.braceNodes ? 'Según los nudos' : op?.diagonals === undefined ? 'Las de siempre' : 'Propias'} />
            <NumberStepper label="Riendas horizontales" value={f.horizontals} min={0} max={20} step={1} onChange={(v) => setFrameParts(k, { horizontals: v, braceNodes: undefined })}
              hint={f.braceNodes ? 'Según los nudos' : op?.horizontals === undefined ? 'Las de siempre' : 'Propias'} />
          </div>
          <BraceNodes f={f} onChange={(nodes) => setFrameParts(k, { braceNodes: nodes })} />
          <Switch label="Base de adelante" checked={f.bases[0]} onChange={(v) => setFrameParts(k, { noBaseFront: v ? undefined : true })} hint="La de la columna del lado del pasillo." />
          <Switch label="Base de atrás" checked={f.bases[1]} onChange={(v) => setFrameParts(k, { noBaseBack: v ? undefined : true })} />
          {(ownH !== undefined || op) && <button type="button" className="link-btn" onClick={() => { const fh = { ...r.frameHeights }, fp = { ...r.frameParts }; delete fh[k]; delete fp[k]; set({ frameHeights: Object.keys(fh).length ? fh : undefined, frameParts: Object.keys(fp).length ? fp : undefined }) }}>Dejar este pórtico como el resto</button>}
          <p className="muted small">El fondo y el perfil de las columnas son iguales en todo el rack: se cambian abajo, en "Todo este rack".</p>
          <p className="muted small">Un pórtico solo no se saca (sostiene dos módulos): para achicar el rack, elegí un módulo y sacalo.</p>
          <BraceControls r={r} frame={k} top={Math.max(...f.columns)} loadTop={loadTop} rackLayer={rackLayer} />
        </section>
      )
    }
  }

  return (
    <div className="rack-parts">
      <h3 className="rack-list__t">Piezas de este rack</h3>
      {inIso
        ? !pickedCard && <p className="muted small">Tocá una viga o un parante en el 3D: se marca en amarillo y acá cambiás sólo esa pieza. Con Suprimir se saca sólo lo elegido (la viga o el módulo), no el rack entero.</p>
        : <button type="button" className="vp-btn rack-parts__go" onClick={() => { setIsolate([r.id]); setView3d(true) }}>
            <Focus size={14} aria-hidden /> Verlo solo en 3D y tocar sus piezas
          </button>}
      {/* elegir un módulo del rack (sin ir al 3D) para cambiarle o sacarle vigas */}
      <div className="mod-chips" role="group" aria-label="Módulos de este rack">
        <span>Módulo</span>
        {Array.from({ length: r.modules }, (_, m) => {
          const on = mine?.kind === 'beam' && mine.module === m
          return (
            <button key={m} type="button" className={`mod-chip${on ? ' is-on' : ''}${r.mods?.[m] ? ' is-own' : ''}${kinds.length > 1 ? ' mod-chip--kind' : ''}`} aria-pressed={on}
              style={kinds.length > 1 ? { '--mk': moduleColor(Math.max(0, kinds.findIndex((k) => k.id === kindAt(m)))).stroke } as CSSProperties : undefined}
              title={`Módulo ${m + 1}${kinds.length > 1 ? ` · armado con el módulo ${kinds.find((k) => k.id === kindAt(m))?.name ?? ''}` : ''}${r.mods?.[m] ? ' (con cambios propios)' : ''}`}
              onClick={() => setPiece(on ? null : { rack: r.id, kind: 'beam', module: m, plane: -1 })}>{m + 1}{kinds.length > 1 && <small>{kinds.find((k) => k.id === kindAt(m))?.name.slice(0, 2)}</small>}</button>
          )
        })}
      </div>
      {/* elegir un pórtico (dos columnas con sus bases y sus riendas) */}
      <div className="mod-chips" role="group" aria-label="Pórticos de este rack">
        <span>Pórtico</span>
        {Array.from({ length: r.modules + 1 }, (_, f) => {
          const on = mine?.kind === 'upright' && mine.frame === f
          const own = r.frameHeights?.[f] !== undefined || !!r.frameParts?.[f]
          return (
            <button key={f} type="button" className={`mod-chip${on ? ' is-on' : ''}${own ? ' is-own' : ''}`} aria-pressed={on}
              title={own ? `Pórtico ${f + 1} (con cambios propios)` : `Pórtico ${f + 1}`}
              onClick={() => setPiece(on ? null : { rack: r.id, kind: 'upright', frame: f })}>{f + 1}</button>
          )
        })}
      </div>
      {!pickedCard && <p className="muted small">Elegí un módulo para cambiarle o sacarle vigas{kinds.length > 1 ? ', o para armarlo con otro módulo del proyecto (A, B, C…)' : ''}, o un pórtico para cambiarle las riendas o las bases.</p>}
      {pickedCard}
      {note && <p className="rack-editor__issue"><AlertTriangle size={14} aria-hidden /> {note}</p>}
      {changed > 0 && <p className="muted small">{changed === 1 ? 'Una pieza tiene' : `${changed} piezas tienen`} medidas propias.</p>}

      <details className="plan-more rack-parts__all">
        <summary>Todo este rack</summary>
        <section className="rack-part" aria-label="Vigas de todo el rack">
          <h4>Vigas (todas)</h4>
          <NumberStepper label="Largo de viga" meters value={width} min={L.width.min} max={L.width.max} step={100} typedStep={10}
            onChange={(v) => set({ beamLength: v === config.width ? undefined : v })}
            hint={r.beamLength === undefined ? `Como el resto del depósito (${metros(config.width)})` : `Propio · el depósito tiene ${metros(config.width)}`} />
          <Field label="Perfil de viga" hint={profileHint(r.beamId, s.beam.name)}>{(id) => (
            <BeamSelect id={id} value={r.beamId ?? ''} onChange={(v) => set({ beamId: v || undefined })} beams={all.beams} text={(b) => `${b.name}${isOwnProfile(config, b.id) ? ' (mía)' : ''}`}>
              <option value="">Como el resto</option>
              <option value="auto">Automática (la más liviana que alcanza)</option>
            </BeamSelect>
          )}</Field>
          <p className="rack-part__sub">Altura de cada viga (desde el piso)</p>
          {beams.map((b, i) => (
            <NumberStepper key={b.index} label={`Viga ${i + 1}${i === beams.length - 1 ? ' (la de arriba)' : ''}`} meters value={b.elevation} min={75} max={height} step={75} typedStep={75}
              onChange={(v) => set({ beamElevations: withBeamAt(beams.map((x) => x.elevation), i, v, height) })} hint={freeHint(levels[b.index])} />
          ))}
          {ownElev && <button type="button" className="link-btn" onClick={() => set({ beamElevations: undefined })}>Repartir las vigas parejas</button>}
        </section>
        <section className="rack-part" aria-label="Parantes de todo el rack">
          <h4>Parantes (todos)</h4>
          <NumberStepper label="Alto de los parantes" meters value={height} min={L.height.min} max={L.height.max} step={500} typedStep={10}
            onChange={(v) => set({ height: v === config.height ? undefined : v })}
            hint={r.height === undefined ? `Como el resto (${metros(config.height)})` : `Propio · el resto tiene ${metros(config.height)}`} />
          <NumberStepper label="Fondo del pórtico" meters value={depth} min={L.depth.min} max={L.depth.max} step={50} typedStep={10}
            onChange={(v) => set({ frameDepth: v === config.depth ? undefined : v })}
            hint={r.frameDepth === undefined ? `Como el resto (${metros(config.depth)})` : `Propio · el resto tiene ${metros(config.depth)}`} />
          <Field label="Perfil del parante" hint={profileHint(r.uprightId, s.upright.name)}>{(id) => (
            <Select id={id} value={r.uprightId ?? ''} onChange={(e) => set({ uprightId: e.target.value || undefined })}>
              <option value="">Como el resto</option>
              <option value="auto">Automático (el más liviano que alcanza)</option>
              {all.uprights.map((u) => <option key={u.id} value={u.id}>{u.name}{isOwnProfile(config, u.id) ? ' (mío)' : ''}</option>)}
            </Select>
          )}</Field>
        </section>
        <button type="button" className="link-btn" onClick={() => usePlan.getState().setSection('piezas')}>Crear mis propias piezas…</button>
      </details>

      {own && <button type="button" className="link-btn rack-editor__reset"
        onClick={() => { set({ beamLength: undefined, frameDepth: undefined, beamElevations: undefined, uprightId: undefined, beamId: undefined, height: undefined, mods: undefined, frameHeights: undefined, frameParts: undefined }); setPiece(null) }}>
        Volver todas las piezas a como el resto</button>}
    </div>
  )
}

/**
 * Dónde van las riendas del pórtico: la altura de cada nudo del zigzag (de abajo hacia arriba). Se
 * cambian acá de a 75 (una fila de agujeros) o arrastrando las bolitas amarillas en el 3D del rack
 * visto solo. Entre cada dos nudos va una diagonal; dos nudos en filas seguidas son la doble horizontal.
 */
function BraceNodes({ f, onChange }: { f: { height: number; diagonals: number; horizontals: number; braceNodes?: number[] }; onChange(nodes: number[] | undefined): void }) {
  const [open, setOpen] = useState(false)
  const nodes = braceLayout(f.height, f.diagonals, f.horizontals, f.braceNodes).nodes
  const own = !!f.braceNodes
  const top = Math.max(BRACE.first + BRACE.row, Math.floor((f.height - BRACE.first) / BRACE.row) * BRACE.row)
  return (
    <div className="rack-part__nodes">
      <button type="button" className="link-btn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? 'Ocultar la ubicación de las riendas' : `Ubicación de las riendas (${nodes.length} nudos${own ? ', propia' : ''})`}
      </button>
      {open && (
        <>
          <p className="muted small">La altura de cada nudo del zigzag, de abajo hacia arriba, de a una fila de agujeros (75 mm). Con el rack visto solo, en el 3D las bolitas amarillas de cada nudo se arrastran para arriba o para abajo.</p>
          <div className="plan-xy">
            {nodes.map((y, i) => (
              <NumberStepper key={i} label={`Nudo ${i + 1}${i === nodes.length - 1 ? ' (arriba)' : ''}`} meters value={y} step={BRACE.row} typedStep={BRACE.row}
                min={i > 0 ? nodes[i - 1] + BRACE.row : BRACE.first} max={i + 1 < nodes.length ? nodes[i + 1] - BRACE.row : top}
                onChange={(v) => onChange(nodes.map((n, k) => (k === i ? v : n)))} />
            ))}
          </div>
          {own && <button type="button" className="link-btn" onClick={() => onChange(undefined)}>Repartir las riendas parejas otra vez</button>}
        </>
      )}
    </div>
  )
}
