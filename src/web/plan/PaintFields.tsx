/** PINTURA DE PISO: el panel (color, ancho, llena o punteada) y la barrita que se ve mientras se dibuja. */
import { Check, PaintRoller, Trash2, Undo2 } from 'lucide-react'
import { DASH_DEFAULT, isDashed, PAINT_COLORS, PAINT_DASH, PAINT_WIDTH, paintLength } from '../../shared/plan/paint'
import { removeItem } from '../../shared/plan/edit'
import type { PaintStyle } from '../../shared/plan/types'
import { metros } from '../../shared/units'
import { NumberStepper, Switch } from '../components/fields'
import { Button, KeyValue, Segmented } from '../components/ui'
import { Colors } from '../components/Colors'
import { usePlan } from './planStore'

export function PaintFields({ style: s, onChange }: { style: PaintStyle; onChange(patch: Partial<PaintStyle>): void }) {
  const dashed = isDashed(s)
  return (
    <>
      <Colors label="Color" colors={PAINT_COLORS} value={s.color} onChange={(color) => onChange({ color })} />
      <NumberStepper label="Ancho de la línea" meters value={s.width} min={PAINT_WIDTH.min} max={PAINT_WIDTH.max} step={50} typedStep={10} onChange={(width) => onChange({ width })} />
      <div className="field">
        <span className="field__label">Cómo va la línea</span>
        <Segmented label="Cómo va la línea" value={dashed ? 'punteada' : 'llena'} options={[{ value: 'llena', label: 'Llena' }, { value: 'punteada', label: 'Punteada' }]}
          onChange={(v) => { if ((v === 'punteada') !== dashed) onChange(v === 'punteada' ? DASH_DEFAULT : { dash: undefined, gap: undefined }) }} />
      </div>
      {dashed && (
        <div className="plan-xy">
          <NumberStepper label="Trazo" meters value={s.dash!} min={PAINT_DASH.min} max={PAINT_DASH.max} step={100} typedStep={10} onChange={(dash) => onChange({ dash })} />
          <NumberStepper label="Espacio" meters value={s.gap!} min={PAINT_DASH.min} max={PAINT_DASH.max} step={100} typedStep={10} onChange={(gap) => onChange({ gap })} />
        </div>
      )}
    </>
  )
}

/** Con la herramienta prendida: cómo va a salir la línea que se dibuja. */
export function PaintTool() {
  const { paintStyle, setPaintStyle } = usePlan()
  return (
    <div className="plan-sel">
      <PaintFields style={paintStyle} onChange={setPaintStyle} />
      <p className="muted small">Tocá el piso punto por punto, en el plano o en el 3D. Enter, doble clic o «Terminar» la deja lista; tocando el primer punto se cierra. Con Shift va derecha.</p>
    </div>
  )
}

/** Una línea elegida: se le cambia todo, y se puede pintar otra igual. */
export function PaintEditor({ id }: { id: string }) {
  const { plan, commit, select, setPaintStyle, setTool, view3d, lock3d } = usePlan()
  const l = plan.paints?.find((x) => x.id === id)
  if (!l) return null
  const upd = (patch: Partial<typeof l>) => commit((pl) => ({ ...pl, paints: pl.paints?.map((x) => (x.id === id ? { ...x, ...patch } : x)) }))
  return (
    <div className="plan-sel">
      <h2 className="section-label">Pintura de piso</h2>
      <PaintFields style={l} onChange={upd} />
      {l.points.length > 2 && <Switch label="Cerrada (vuelve al primer punto)" checked={!!l.closed} onChange={(closed) => upd({ closed: closed || undefined })} />}
      <KeyValue items={[['Largo total', metros(paintLength(l))]]} />
      <p className="muted small">{view3d && lock3d ? 'Para moverla en el 3D tocá «Bloqueado» (arriba).' : 'Arrastrala para moverla, o arrastrá sus puntos para cambiarle la forma.'}</p>
      <Button size="sm" icon={PaintRoller} onClick={() => { setPaintStyle({ color: l.color, width: l.width, dash: l.dash, gap: l.gap }); setTool('paint') }}>Pintar otra igual</Button>
      <Button size="sm" variant="ghost" icon={Trash2} onClick={() => { commit((pl) => removeItem(pl, 'paint', id)); select(null) }}>Quitar la línea</Button>
    </div>
  )
}

/** Mientras se dibuja: cuánto va y los botones (en el celular no hay Enter ni Esc). */
export function PaintBar({ in3d, raised }: { in3d: boolean; /** Con las flechas de vuelo abajo, va más arriba. */ raised?: boolean }) {
  const { draft, setDraft, finishPaint, setTool } = usePlan()
  const n = draft.length
  return (
    <div className={`plan-editor__hint paint-bar${in3d ? ' paint-bar--3d' : ''}${raised ? ' paint-bar--up' : ''}`} role="group" aria-label="Pintura de piso">
      <span role="status">{!n ? 'Pintura: tocá el piso donde empieza la línea.' : n === 1 ? 'Ahora tocá el punto que sigue.' : <><strong>{metros(paintLength({ points: draft }))}</strong> · seguí tocando puntos</>}</span>
      {n > 0 && <button type="button" onClick={() => setDraft(draft.slice(0, -1))} title="Sacar el último punto (Ctrl+Z)"><Undo2 size={14} aria-hidden /> Sacar punto</button>}
      {n > 1 && <button type="button" className="is-main" onClick={() => finishPaint()} title="Terminar la línea (Enter o doble clic)"><Check size={14} aria-hidden /> Terminar</button>}
      {!n && <button type="button" onClick={() => setTool('select')} title="Dejar de pintar (Esc)">Salir</button>}
    </div>
  )
}
