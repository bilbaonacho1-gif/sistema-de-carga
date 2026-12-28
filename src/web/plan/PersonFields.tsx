/** El panel de una PERSONA del depósito: qué está haciendo, su casco, su chaleco, su ropa y su altura. */
import { useEffect, useRef } from 'react'
import { PERSON_COLORS, PERSON_DEFAULTS, PERSON_POSES, PERSON_TALL, personLook, type PersonLook, type PersonPose } from '../../shared/plan/person'
import { NumberStepper, Switch } from '../components/fields'
import { Button } from '../components/ui'
import { rigOf } from './person/pose'

/** La pose en palitos, vista de tres cuartos: sale del mismo esqueleto que el 3D. */
const icons = new Map<PersonPose, { lines: string; head: [number, number] }>()
function poseIcon(id: PersonPose) {
  let i = icons.get(id)
  if (i) return i
  const j = rigOf(id).joints, a = 0.62
  const at = (k: string): [number, number] => { const p = j[k]; return [Math.round((-p.x * Math.cos(a) + p.z * Math.sin(a)) * 400) / 10, Math.round((2 - p.y) * 400) / 10] }
  const path = (...ks: string[]) => `M${ks.map((k) => at(k).join(' ')).join('L')}`
  i = { head: at('head'), lines: ['L', 'R'].map((s) => path('neck', `shoulder${s}`, `elbow${s}`, `wrist${s}`, `hand${s}`) + path('pelvis', `hip${s}`, `knee${s}`, `ankle${s}`, `toe${s}`)).join('') + path('neck', 'pelvis') }
  icons.set(id, i)
  return i
}
function PoseIcon({ id }: { id: PersonPose }) {
  const i = poseIcon(id)
  return <svg viewBox="-34 -2 68 84" aria-hidden><path d={i.lines} /><circle cx={i.head[0]} cy={i.head[1]} r={5.2} /></svg>
}

/** Colores para tocar, y uno cualquiera (se aplica al cerrar la paleta, así queda un solo paso para deshacer). */
export function Colors({ label, colors, value, onChange }: { label: string; colors: { id: string; name: string; hex: string }[]; value: string; onChange(hex: string): void }) {
  const input = useRef<HTMLInputElement>(null), apply = useRef(onChange), own = !colors.some((c) => c.hex === value)
  useEffect(() => { apply.current = onChange })
  useEffect(() => {
    const el = input.current
    if (!el) return
    const done = () => apply.current(el.value)
    el.addEventListener('change', done)
    return () => el.removeEventListener('change', done)
  }, [])
  return (
    <div className="field">
      <span className="field__label">{label}</span>
      <div className="swatches" role="radiogroup" aria-label={label}>
        {colors.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={value === c.hex} className={`swatch swatch--dot${value === c.hex ? ' is-on' : ''}`} title={c.name} aria-label={c.name} onClick={() => onChange(c.hex)}>
            <i style={{ background: c.hex }} aria-hidden />
          </button>
        ))}
        <label className={`swatch swatch--any${own ? ' is-on' : ''}`} title="Otro color">
          <input ref={input} type="color" key={value} defaultValue={value} aria-label={`${label}: otro color`} />Otro
        </label>
      </div>
    </div>
  )
}

export function PersonFields({ look, onChange, others, onAll }: { look?: PersonLook; onChange(l: PersonLook): void; /** Cuántas personas más hay. */ others: number; onAll(clothes: PersonLook): void }) {
  const L = personLook(look), set = (p: PersonLook) => onChange({ ...look, ...p })
  return (
    <>
      <div className="field">
        <span className="field__label">Qué está haciendo</span>
        <div className="pose-pick" role="radiogroup" aria-label="Pose">
          {PERSON_POSES.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={L.pose === p.id} className={`pose-pick__b${L.pose === p.id ? ' is-on' : ''}`} onClick={() => set({ pose: p.id })}>
              <PoseIcon id={p.id} /><span>{p.name}</span>
            </button>
          ))}
        </div>
      </div>
      <Switch label="Con casco" checked={L.helmet !== 'no'} onChange={(v) => set({ helmet: v ? PERSON_DEFAULTS.helmet : 'no' })} />
      {L.helmet !== 'no' && <Colors label="Color del casco" colors={PERSON_COLORS.helmet} value={L.helmet} onChange={(helmet) => set({ helmet })} />}
      <Switch label="Con chaleco reflectivo" checked={L.vest !== 'no'} onChange={(v) => set({ vest: v ? PERSON_DEFAULTS.vest : 'no' })} />
      {L.vest !== 'no' && <Colors label="Color del chaleco" colors={PERSON_COLORS.vest} value={L.vest} onChange={(vest) => set({ vest })} />}
      <Colors label="Camisa" colors={PERSON_COLORS.shirt} value={L.shirt} onChange={(shirt) => set({ shirt })} />
      <Colors label="Pantalón" colors={PERSON_COLORS.pants} value={L.pants} onChange={(pants) => set({ pants })} />
      <Colors label="Piel" colors={PERSON_COLORS.skin} value={L.skin} onChange={(skin) => set({ skin })} />
      <Colors label="Pelo" colors={PERSON_COLORS.hair} value={L.hair} onChange={(hair) => set({ hair })} />
      <NumberStepper label="Altura" meters value={L.tall} min={PERSON_TALL.min} max={PERSON_TALL.max} step={50} typedStep={10} onChange={(tall) => set({ tall })} hint="Sin contar el casco." />
      {others > 0 && <Button size="sm" onClick={() => onAll({ helmet: L.helmet, vest: L.vest, shirt: L.shirt, pants: L.pants })}>Vestir igual a {others === 1 ? 'la otra persona' : `las otras ${others} personas`}</Button>}
    </>
  )
}
