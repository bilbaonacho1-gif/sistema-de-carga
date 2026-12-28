/**
 * LA ESTRUCTURA ELEGIDA en el 3D del módulo (tocando una columna o sus riendas): su tarjeta, a la
 * derecha de la vista. Lo que vale para todos los pórticos del módulo: altura, fondo, perfil del
 * columna, cada columna, riendas, bases y color.
 */
import type { FrameParts, RackStructure } from '../../../shared/rack/types'
import { profilesOf } from '../../../shared/rack/profiles'
import { DEFAULT_CONFIGURATION, DESIGN_RULES } from '../../../shared/rack/technicalSpecs'
import { metros } from '../../../shared/units'
import { NumberStepper, Switch } from '../../components/fields'
import { Field, Select } from '../../components/ui'
import { useDesigner } from './designerStore'

const L = DESIGN_RULES.limits

export function PickedFrameCard({ s }: { s: RackStructure }) {
  const { config, update, pickFrame, updateAccessories } = useDesigner()
  const f = s.rows[0]?.frames[0]
  if (!f) return null
  const d = config.frameDefault
  const set = (patch: Partial<FrameParts>) => {
    const next: FrameParts = { ...d, ...patch }
    for (const k of Object.keys(next) as (keyof FrameParts)[]) if (next[k] === undefined || next[k] === false) delete next[k]
    update({ frameDefault: Object.keys(next).length ? next : undefined })
  }
  const uprights = profilesOf(config).uprights
  const galv = s.accessories.uprightColor === 'galvanizado'
  return (
    <div className="plan-sel picked-box picked-frame">
      <h2 className="section-label">Estructura · pórticos del módulo</h2>
      <p className="muted small">Vale para todos los pórticos de este módulo. Para cambiar un pórtico solo, andá a Distribución y tocá el rack.</p>
      <NumberStepper label="Altura" meters value={config.height} min={L.height.min} max={L.height.max} step={100} typedStep={10} onChange={(height) => update({ height })} />
      <NumberStepper label="Profundidad del pórtico" meters value={config.depth} min={L.depth.min} max={L.depth.max} step={50} typedStep={10} onChange={(depth) => update({ depth })}
        hint={config.depth === DEFAULT_CONFIGURATION.depth ? `Estándar: ${metros(DEFAULT_CONFIGURATION.depth)}` : <><span className="late">No es el estándar.</span> <button type="button" className="link-btn" onClick={() => update({ depth: DEFAULT_CONFIGURATION.depth })}>Poner {metros(DEFAULT_CONFIGURATION.depth)}</button></>} />
      <Field label="Columna" hint={`Ahora: ${s.upright.name}`}>{(id) => (
        <Select id={id} value={config.uprightId ?? 'auto'} onChange={(e) => update({ uprightId: e.target.value })}>
          <option value="auto">Automático (el que alcanza)</option>
          {uprights.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </Select>
      )}</Field>
      <div className="picked-frame__two">
        <NumberStepper label="Columna de adelante" meters value={f.columns[0]} min={L.height.min} max={L.height.max} step={100} typedStep={10} onChange={(frontHeight) => set({ frontHeight })} />
        <NumberStepper label="Columna de atrás" meters value={f.columns[1]} min={L.height.min} max={L.height.max} step={100} typedStep={10} onChange={(backHeight) => set({ backHeight })} />
      </div>
      <div className="picked-frame__two">
        <NumberStepper label="Riendas diagonales" value={f.diagonals} min={0} max={60} step={1} onChange={(diagonals) => set({ diagonals })} />
        <NumberStepper label="Riendas horizontales" value={f.horizontals} min={0} max={20} step={1} onChange={(horizontals) => set({ horizontals })} />
      </div>
      <Switch label="Base de adelante" checked={f.bases[0]} onChange={(v) => set({ noBaseFront: v ? undefined : true })} />
      <Switch label="Base de atrás" checked={f.bases[1]} onChange={(v) => set({ noBaseBack: v ? undefined : true })} />
      <Switch label="Columnas galvanizadas" checked={galv} onChange={(v) => updateAccessories({ uprightColor: v ? 'galvanizado' : 'azul' })}
        hint={galv ? 'Sin pintar.' : 'Pintados (el color se cambia en Accesorios → Colores).'} />
      {d && <button type="button" className="link-btn" onClick={() => update({ frameDefault: undefined })}>Volver a los pórticos de siempre</button>}
      <button type="button" className="link-btn" onClick={() => pickFrame(false)}>Listo (soltar la estructura)</button>
    </div>
  )
}
