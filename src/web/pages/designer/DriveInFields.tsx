/**
 * RACK PENETRABLE: lo que se elige de la calle. Cuántos pallets van uno detrás del otro, por dónde entra el
 * autoelevador, el ancho y cómo apoya el pallet. El fondo del rack no se escribe: sale de los pallets.
 */
import { driveInPorticos, DRIVE_IN, laneWidth } from '../../../shared/rack/driveIn'
import { DESIGN_RULES } from '../../../shared/rack/technicalSpecs'
import type { DriveIn, RackStructure } from '../../../shared/rack/types'
import { metros } from '../../../shared/units'
import { NumberStepper } from '../../components/fields'
import { Field, Segmented } from '../../components/ui'
import { fmt, plural } from '../../lib/format'
import { useDesigner } from './designerStore'

const L = DESIGN_RULES.limits

/** La calle vista de arriba: los pallets en fila y por dónde se entra. */
function LaneSketch({ deep, through }: { deep: number; through: boolean }) {
  const n = Math.min(deep, 14), w = 160 / n
  return (
    <svg className="lane-sketch" viewBox="0 0 220 44" aria-hidden>
      <path className="lane-sketch__rail" d={`M30 6h160M30 38h160${through ? '' : 'M190 6v32'}`} />
      {Array.from({ length: n }, (_, i) => <rect key={i} className="lane-sketch__pallet" x={30 + i * w + 1.5} y={10} width={w - 3} height={24} rx={1.5} />)}
      <path className="lane-sketch__in" d="M4 22h18m-6-6 6 6-6 6" />
      {through && <path className="lane-sketch__in" d="M198 22h18m-6-6 6 6-6 6" />}
    </svg>
  )
}

export function DriveInFields({ s }: { s: RackStructure }) {
  const { config, update } = useDesigner()
  const d = config.driveIn!, lane = s.driveIn
  if (!lane) return null
  const set = (patch: Partial<DriveIn>) => {
    const next = { ...d, ...patch }
    for (const k of Object.keys(next) as (keyof DriveIn)[]) if (next[k] === undefined) delete next[k]
    update({ driveIn: next })
  }
  const best = laneWidth(s.pallet, d), autoFrames = driveInPorticos(s.config.depth, { ...d, frames: undefined }).length
  const square = s.pallet.front === s.pallet.deep
  return (
    <div className="fk">
      <LaneSketch deep={lane.deep} through={lane.through} />
      <Field label="Entrada del autoelevador" hint={lane.through
        ? 'Se carga por un lado y se saca por el otro: sale primero lo que entró primero (FIFO). Lleva un pasillo de cada lado.'
        : 'Se carga y se saca por el mismo lado: sale primero lo último que entró (LIFO). Puede ir contra la pared.'}>{() => (
        <Segmented label="Entrada del autoelevador" value={lane.through ? 'dos' : 'una'} onChange={(v) => set({ through: v === 'dos' || undefined })}
          options={[{ value: 'una', label: 'Una entrada' }, { value: 'dos', label: 'Dos entradas' }]} />
      )}</Field>
      <NumberStepper label="Pallets de fondo" value={lane.deep} min={DRIVE_IN.deep.min} max={DRIVE_IN.deep.max} step={1} slider onChange={(deep) => set({ deep })}
        hint={<>El rack queda de <strong>{metros(s.config.depth)}</strong> de fondo. En cada calle entran {plural(lane.deep * s.storageLevels, 'pallet', 'pallets')}.</>} />
      <NumberStepper label="Ancho de la calle (entre columnas)" meters value={config.width} min={L.width.min} max={L.width.max} step={50} typedStep={10} slider onChange={(width) => update({ width })}
        hint={config.width === best ? `Justo para el pallet: ${metros(DRIVE_IN.side)} libres de cada lado.` : <>Para este pallet va {metros(best)}. <button type="button" className="link-btn" onClick={() => update({ width: best })}>Poner {metros(best)}</button></>} />
      {!square && (
        <Field label="El pallet apoya" hint={`De frente mide ${metros(s.pallet.front)} y de fondo ${metros(s.pallet.deep)}.`}>{() => (
          <Segmented label="El pallet apoya" value={d.narrow ? 'corto' : 'largo'} onChange={(v) => set({ narrow: v === 'corto' || undefined })}
            options={[{ value: 'largo', label: 'Con el lado largo' }, { value: 'corto', label: 'Con el lado corto' }]} />
        )}</Field>
      )}
      <div className="own-fields">
        <NumberStepper label="Aire entre pallets" meters value={d.gap ?? DRIVE_IN.gap.auto} min={DRIVE_IN.gap.min} max={DRIVE_IN.gap.max} step={10} onChange={(gap) => set({ gap })} />
        <NumberStepper label="Pórticos por línea" value={lane.porticos.length} min={DRIVE_IN.frames.min} max={DRIVE_IN.frames.max} step={1} onChange={(frames) => set({ frames: frames === autoFrames ? undefined : frames })}
          hint={d.frames === undefined ? 'Los que hacen falta' : <button type="button" className="link-btn" onClick={() => set({ frames: undefined })}>Volver a {fmt(autoFrames)}</button>} />
      </div>
      <NumberStepper label="Fondo de cada pórtico" meters value={lane.porticos[0].depth} min={DRIVE_IN.frame.min} max={DRIVE_IN.frame.max} step={50} typedStep={10} onChange={(frame) => set({ frame: frame === DRIVE_IN.frame.auto ? undefined : frame })} />
    </div>
  )
}
