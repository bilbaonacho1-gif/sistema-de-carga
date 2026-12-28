/**
 * PIEZAS DE UN RACK. En el 3D, con el rack visto solo, se toca una viga o una columna y acá se
 * cambia SÓLO esa pieza (marcada en amarillo en los dos lados):
 *  - una viga: su altura (sólo esa viga), y el largo y el perfil de las vigas de su módulo (el
 *    hueco entre dos columnas: las vigas de un mismo hueco miden lo mismo);
 *  - una columna: su alto (nunca más bajo que las vigas que sostiene).
 * Más abajo, plegado, lo que vale para todo el rack (largo, perfiles, alturas, alto y fondo).
 */
import { depthLimits } from '../../shared/rack/triple'
import { AlertTriangle, Focus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { placementStructure } from '../../shared/plan/depot'
import { wallTieStatus } from '../../shared/plan/wallTies'
import { dropBraces } from '../../shared/plan/edit'
import { freezeRacks, guarded, mapRacks, moduleTypeAt, rackSelection, removeRackModule, setModuleType, typeOf } from '../../shared/plan/racks'
import { levelWord, moduleColor, moduleList } from '../../shared/rack/modules'
import { isColumnEnd, isRackEnd, isWallEnd, type BraceFarEnd, type ModulePieces, type RackPlacement } from '../../shared/plan/types'
import { profilesOf } from '../../shared/rack/profiles'
import { DESIGN_RULES } from '../../shared/rack/technicalSpecs'
import { levelMoves, SHELVING } from '../../shared/rack/shelving'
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

/** Alturas de viga con una cambiada: sin pasar el tope de la columna y sin pisar a las vecinas. */
function withBeamAt(elevs: number[], i: number, v: number, height: number, shelving?: unknown): number[] {
  const arr = [...elevs]
  const { gap: GAP, min, top } = levelMoves(shelving, height)
  arr[i] = Math.max(min + i * GAP, Math.min(v, top - (arr.length - 1 - i) * GAP))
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

const freeHint = (lv: LevelLayout | undefined, shelving?: unknown) => !lv || !Number.isFinite(lv.clearHeight) ? undefined
  : shelving ? `Libre hasta el de arriba: ${metros(lv.clearHeight)}`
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
    if (elevs.length <= (s.shelving ? SHELVING.levels.min : 1)) return false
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
 * Arriostres superiores que tocan este pórtico (se ven y se sacan desde acá). Ponerlos y editarlos es
 * cosa del paso "Arriostres": ahí el programa marca las columnas y se eligen de punta a punta.
 */
function BraceControls({ r, frame, rackLayer }: { r: RackPlacement; frame: number; rackLayer: PlanRackLayer }) {
  const { plan, commit } = usePlan()
  const mine = (plan.braces ?? []).filter((b) => (b.a.rack === r.id && b.a.frame === frame) || (isRackEnd(b.b) && b.b.rack === r.id && b.b.frame === frame))
  const other = (b: (typeof mine)[number]): BraceFarEnd => (b.a.rack === r.id && b.a.frame === frame ? b.b : b.a)
  const names = rackNames(rackLayer.racks)
  const remove = (id: string) => commit((p) => dropBraces(p, [id]))
  const goBraces = () => { const st = usePlan.getState(); st.setFlowStep('arriostres') }
  return (
    <div className="brace-ctl">
      <span className="field__label">Arriostre superior</span>
      {mine.map((b) => { const o = other(b); return (
        <div key={b.id} className="brace-ctl__row">
          <span>{isWallEnd(o) ? 'Hasta la pared de enfrente' : isColumnEnd(o) ? 'Hasta la columna del edificio' : `Hasta el pórtico ${o.frame + 1} de ${names.get(o.rack) ? `la fila ${names.get(o.rack)}` : 'el rack de enfrente'}`}</span>
          <button type="button" className="rack-part__x" aria-label="Sacar este arriostre" title="Sacar este arriostre" onClick={() => remove(b.id)}><Trash2 size={15} aria-hidden /></button>
        </div>
      ) })}
      <button type="button" className="rack-part__del" onClick={goBraces}>{mine.length ? 'Editar los arriostres en el paso Arriostres' : '+ Poner un arriostre (paso Arriostres)'}</button>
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
  // penetrable: sus "vigas" son niveles de riel, y el fondo sale de los pallets
  const shelf = config.shelving, lane = config.driveIn, w = levelWord(config), mv = levelMoves(shelf, config.height), least = shelf ? SHELVING.levels.min : 1
  const long = shelf ? SHELVING.width : L.width, tall = shelf ? SHELVING.height : L.height, deepLimits = shelf ? SHELVING.depth : depthLimits(config.triple)
  // sólo se mezclan los que pueden compartir pórticos: selectivos entre sí, o penetrables del mismo fondo
  const family = (id: string) => JSON.stringify([size.types?.[id]?.lane ?? null, size.types?.[id]?.aisle ?? null])
  const mixable = kinds.filter((k) => family(k.id) === family(typeOf(r, size) ?? ''))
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
          {mixable.length > 1 && (
            <div className="mod-kind" role="group" aria-label="Con qué módulo del proyecto está armado este módulo">
              <span>Armado con el módulo</span>
              <div className="mod-kind__list">
                {mixable.map((k) => {
                  const i = kinds.indexOf(k)
                  const on = kindAt(m) === k.id
                  return (
                    <button key={k.id} type="button" className={`mod-kind__b${on ? ' is-on' : ''}`} aria-pressed={on}
                      style={{ '--mk': moduleColor(i).stroke, '--mkf': moduleColor(i).fill } as CSSProperties}
                      onClick={() => { if (!on) set(setModuleType(r, m, k.id, size)) }}>{k.name}</button>
                  )
                })}
              </div>
              <p className="muted small">Comparte los pórticos con los módulos de al lado (no se duplican). El fondo y la columna son los de la fila.</p>
            </div>
          )}
          <p className="rack-part__sub">Sus {w.many}, de abajo hacia arriba</p>
          {mbeams.map((b, i) => (
            <div key={b.index} className={`rack-part__row rack-part__beam${mine.plane === i ? ' is-picked' : ''}`}
              onFocusCapture={() => { if (mine.plane !== i) setPiece({ rack: r.id, kind: 'beam', module: m, plane: i }) }}>
              <NumberStepper label={`${w.One} ${i + 1}${i === mbeams.length - 1 ? ` (${w.el} de arriba)` : ''}`} meters value={b.elevation} min={mv.min} max={mod.height} step={mv.step} typedStep={mv.step}
                onChange={(v) => setMod(m, { beamElevations: withBeamAt(elevs, i, v, mod.height, shelf) })} hint={freeHint(mod.levels[b.index], shelf)} />
              {/* sacar sólo esta viga (por ejemplo, la de abajo para que pase el autoelevador) */}
              <button type="button" className="rack-part__x" disabled={mbeams.length <= least} aria-label={lane ? `Sacar el nivel ${i + 1} de esta calle` : `Sacar ${w.el} ${w.one} ${i + 1} de este módulo`}
                title={mbeams.length <= least ? shelf ? `Lleva por lo menos ${least} estantes` : lane ? 'Es el último nivel de esta calle' : 'Es la última viga de este módulo: para dejar el hueco entero, partí el rack' : shelf ? 'Sacar este estante' : lane ? 'Sacar este nivel (y sus pallets)' : 'Sacar esta viga (y los pallets que apoyan en ella)'}
                onClick={() => { setMod(m, { beamElevations: elevs.filter((_, k) => k !== i) }); setPiece({ rack: r.id, kind: 'beam', module: m, plane: -1 }) }}>
                <Trash2 size={15} aria-hidden />
              </button>
            </div>
          ))}
          {(mod.own?.config ?? config).floorStorage && (
            <Switch label="Paso libre abajo" checked={!!o?.noFloor} onChange={(v) => setMod(m, { noFloor: v || undefined })}
              hint="Sin pallets en el piso de este módulo, para que pase el autoelevador." />
          )}
          <NumberStepper label={shelf ? 'Frente de este módulo' : lane ? 'Ancho de esta calle' : 'Largo de las vigas de este módulo'} meters value={mod.width} min={long.min} max={long.max} step={100} typedStep={10}
            onChange={(v) => setMod(m, { width: v === baseWidth ? undefined : v })}
            hint={o?.width ? 'Propio de este módulo' : o?.type ? `El de su módulo (${metros(baseWidth)})` : `Como el resto (${metros(width)})`} />
          {!lane && !shelf && <Field label="Perfil de las vigas de este módulo" hint={o?.beamId ? 'Propio de este módulo' : `Como el resto · ahora ${mod.beam.name}`}>{(id) => (
            <BeamSelect id={id} value={o?.beamId ?? ''} onChange={(v) => setMod(m, { beamId: v || undefined })} beams={all.beams} text={(b) => b.name}>
              <option value="">Como el resto</option>
            </BeamSelect>
          )}</Field>}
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
      const bases = (f.bases[0] ? 1 : 0) + (f.bases[1] ? 1 : 0) + (f.mid?.base ? 1 : 0)
      pickedCard = (
        <section className="rack-part is-picked" aria-label="Pórtico elegido">
          <h4>Pórtico {k + 1} de {r.modules + 1}</h4>
          <p className="rack-part__sum">{f.mid ? 3 : 2} columnas ({f.columns[0] === f.columns[1] ? metros(f.columns[0]) : `${metros(f.columns[0])} y ${metros(f.columns[1])}`}) · {bases === 1 ? '1 base' : `${bases} bases`} · {(f.diagonals + f.horizontals) * (f.mid ? 2 : 1)} riendas{f.mid && ` · ${f.mid.stubs.length} micro tramos`}</p>
          <NumberStepper label="Alto de las dos columnas" meters value={ownH ?? height} min={L.height.min} max={L.height.max} step={100} typedStep={10}
            onChange={(v) => { const fh = { ...r.frameHeights, [k]: v }; const one = { ...r.frameParts?.[k] }; delete one.frontHeight; delete one.backHeight; delete one.midHeight; const fp = { ...r.frameParts }; if (Object.keys(one).length) fp[k] = one; else delete fp[k]; set({ frameHeights: fh, frameParts: Object.keys(fp).length ? fp : undefined }) }}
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
          <BraceControls r={r} frame={k} rackLayer={rackLayer} />
        </section>
      )
    }
  }

  return (
    <div className="rack-parts">
      <h3 className="rack-list__t">Piezas de este rack</h3>
      {inIso
        ? !pickedCard && <p className="muted small">Tocá {shelf ? 'un estante' : lane ? 'un riel o una columna' : 'una viga o una columna'} en el 3D: se marca en amarillo y acá cambiás sólo esa pieza. Con Suprimir se saca sólo lo elegido ({w.el} {w.one} o el módulo), no {shelf ? 'la fila entera' : 'el rack entero'}.</p>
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
      {!shelf && <div className="mod-chips" role="group" aria-label="Pórticos de este rack">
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
      </div>}
      {!pickedCard && <p className="muted small">Elegí un módulo para cambiarle o sacarle {w.many}{mixable.length > 1 ? ', o para armarlo con otro módulo del proyecto (A, B, C…)' : ''}{shelf ? '' : ', o un pórtico para cambiarle las riendas o las bases'}.</p>}
      {pickedCard}
      {note && <p className="rack-editor__issue"><AlertTriangle size={14} aria-hidden /> {note}</p>}
      {changed > 0 && <p className="muted small">{changed === 1 ? 'Una pieza tiene' : `${changed} piezas tienen`} medidas propias.</p>}

      <details className="plan-more rack-parts__all">
        <summary>{shelf ? 'Toda esta estantería' : 'Todo este rack'}</summary>
        <section className="rack-part" aria-label="Vigas de todo el rack">
          <h4>{shelf ? 'Estantes (todos)' : lane ? 'Calles y niveles (todos)' : 'Vigas (todas)'}</h4>
          <NumberStepper label={shelf ? 'Frente del estante' : lane ? 'Ancho de calle' : 'Largo de viga'} meters value={width} min={long.min} max={long.max} step={100} typedStep={10}
            onChange={(v) => set({ beamLength: v === config.width ? undefined : v })}
            hint={r.beamLength === undefined ? `Como el resto del depósito (${metros(config.width)})` : `Propio · el depósito tiene ${metros(config.width)}`} />
          {!lane && !shelf && <Field label="Perfil de viga" hint={profileHint(r.beamId, s.beam.name)}>{(id) => (
            <BeamSelect id={id} value={r.beamId ?? ''} onChange={(v) => set({ beamId: v || undefined })} beams={all.beams} text={(b) => b.name}>
              <option value="">Como el resto</option>
              <option value="auto">Automática (la más liviana que alcanza)</option>
            </BeamSelect>
          )}</Field>}
          <p className="rack-part__sub">{lane ? 'Altura de cada nivel (desde el piso, donde apoya el pallet)' : `Altura de cada ${w.one} (desde el piso)`}</p>
          {beams.map((b, i) => (
            <NumberStepper key={b.index} label={`${w.One} ${i + 1}${i === beams.length - 1 ? ` (${w.el} de arriba)` : ''}`} meters value={b.elevation} min={mv.min} max={height} step={mv.step} typedStep={mv.step}
              onChange={(v) => set({ beamElevations: withBeamAt(beams.map((x) => x.elevation), i, v, height, shelf) })} hint={freeHint(levels[b.index], shelf)} />
          ))}
          {ownElev && <button type="button" className="link-btn" onClick={() => set({ beamElevations: undefined })}>{lane || shelf ? `Repartir los ${w.many} parejos` : 'Repartir las vigas parejas'}</button>}
        </section>
        <section className="rack-part" aria-label="Columnas de todo el rack">
          <h4>Columnas (todas)</h4>
          <NumberStepper label="Alto de las columnas" meters value={height} min={tall.min} max={tall.max} step={500} typedStep={10}
            onChange={(v) => set({ height: v === config.height ? undefined : v })}
            hint={r.height === undefined ? `Como el resto (${metros(config.height)})` : `Propio · el resto tiene ${metros(config.height)}`} />
          {lane ? <p className="muted small">El fondo sale de los pallets de cada calle: {metros(config.depth)}. Se cambia en el paso Productos.</p> : <NumberStepper label={shelf ? 'Fondo del estante' : config.triple ? 'Fondo total del pórtico (triple)' : 'Fondo del pórtico'} meters value={depth} min={deepLimits.min} max={deepLimits.max} step={50} typedStep={10}
            onChange={(v) => set({ frameDepth: v === config.depth ? undefined : v })}
            hint={r.frameDepth === undefined ? `Como el resto (${metros(config.depth)})` : `Propio · el resto tiene ${metros(config.depth)}`} />}
          {!shelf && <Field label="Perfil de la columna" hint={profileHint(r.uprightId, s.upright.name)}>{(id) => (
            <Select id={id} value={r.uprightId ?? ''} onChange={(e) => set({ uprightId: e.target.value || undefined })}>
              <option value="">Como el resto</option>
              <option value="auto">Automática (la más liviana que alcanza)</option>
              {all.uprights.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </Select>
          )}</Field>}
        </section>
        {!shelf && <button type="button" className="link-btn" onClick={() => usePlan.getState().setSection('piezas')}>Crear mis propias piezas…</button>}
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
