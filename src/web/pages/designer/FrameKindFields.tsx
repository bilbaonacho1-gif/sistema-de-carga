/**
 * PÓRTICO SIMPLE O TRIPLE: con dos columnas o con tres. Es de lo primero que se decide del módulo, porque
 * cambia el fondo, las vigas (tres por nivel) y el piso (de punta a punta). Con triple se elige además el
 * fondo de cada tramo, para dónde mira la columna del medio y la viga del medio.
 */
import type { RackConfiguration, RackStructure } from '../../../shared/rack/types'
import { profilesOf } from '../../../shared/rack/profiles'
import { beamCapacityForSpan } from '../../../shared/rack/rules'
import { DEFAULT_CONFIGURATION, DESIGN_RULES } from '../../../shared/rack/technicalSpecs'
import { baysOf, loadsDeep, middleAt, MIN_BAY, toSimple, toTriple } from '../../../shared/rack/triple'
import { metros } from '../../../shared/units'
import { NumberStepper } from '../../components/fields'
import { Field, Segmented } from '../../components/ui'
import { fmt } from '../../lib/format'
import { BeamSelect } from './BeamOptions'
import { DriveInFields } from './DriveInFields'
import { ShelvingFields } from './ShelvingFields'
import { useDesigner } from './designerStore'

const L = DESIGN_RULES.limits
const STANDARD = DEFAULT_CONFIGURATION.depth

/** El pórtico visto de arriba: cada columna con su boca (la parte abierta) y, si es triple, el micro tramo. El frente, abajo. */
function FrameSketch({ kind, middle = 'front' }: { kind: 'simple' | 'triple'; middle?: 'front' | 'back' }) {
  const C = 11
  // una columna con el frente en `x`: `dir` = para dónde mira (-1 = a la izquierda, que es el pasillo)
  const col = (x: number, dir: 1 | -1, key: string, cls = 'fk-col') => <path key={key} className={cls} d={`M${x - dir * C} 4 h${dir * C} v14 h${-dir * C}`} />
  const mid = 60, midDir = middle === 'front' ? -1 : 1
  return (
    <svg className="fk-sketch" viewBox="0 0 120 22" aria-hidden>
      <line className="fk-brace" x1={8} x2={112} y1={11} y2={11} />
      {col(4, -1, 'a')}
      {kind === 'triple' && <>{col(mid, midDir, 'm')}{col(mid - midDir * -1.5, midDir === -1 ? 1 : -1, 's', 'fk-stub')}</>}
      {col(116, 1, 'b')}
    </svg>
  )
}

export function FrameKindFields({ s }: { s: RackStructure }) {
  const { config, update } = useDesigner()
  if (config.shelving) return <ShelvingFields />
  if (config.driveIn) return <DriveInFields s={s} />
  const triple = config.triple
  const setTriple = (patch: Partial<NonNullable<RackConfiguration['triple']>>) => update({ triple: { ...triple, ...patch } })
  // para dónde queda, visto de costado: cada opción con su dibujo
  const kinds = [
    { id: 'simple', name: 'Pórtico simple', note: 'Dos columnas', on: !triple },
    { id: 'triple', name: 'Pórtico triple', note: 'Tres columnas y tres vigas', on: !!triple },
  ] as const
  const choose = (id: 'simple' | 'triple') => { if ((id === 'triple') !== !!triple) update(id === 'triple' ? toTriple(config) : toSimple(config)) }
  return (
    <div className="fk">
      <span className="field__label">Tipo de pórtico</span>
      <div className="fk__pick" role="radiogroup" aria-label="Tipo de pórtico">
        {kinds.map((k) => (
          <button key={k.id} type="button" role="radio" aria-checked={k.on} className={`fk__item${k.on ? ' is-on' : ''}`} onClick={() => choose(k.id)}>
            <FrameSketch kind={k.id} middle={triple?.middle} />
            <strong>{k.name}</strong><span>{k.note}</span>
          </button>
        ))}
      </div>
      {triple ? <TripleFields s={s} set={setTriple} /> : (
        <NumberStepper label="Profundidad del pórtico" meters value={config.depth} min={L.depth.min} max={L.depth.max} step={50} typedStep={10} slider onChange={(depth) => update({ depth })}
          hint={config.depth === STANDARD ? `Estándar: ${metros(STANDARD)}` : <><span className="late">No es el estándar ({metros(STANDARD)}).</span> <button type="button" className="link-btn" onClick={() => update({ depth: STANDARD })}>Poner {metros(STANDARD)}</button></>} />
      )}
    </div>
  )
}

function TripleFields({ s, set }: { s: RackStructure; set(patch: Partial<NonNullable<RackConfiguration['triple']>>): void }) {
  const { config, update } = useDesigner()
  const triple = config.triple!, first = middleAt(config), second = config.depth - first
  // cambiar un tramo no mueve el otro: el fondo total es la suma de los dos
  const setBays = (a: number, b: number) => update({ depth: a + b, triple: { ...triple, first: a === b ? undefined : a } })
  const bay = { min: MIN_BAY, max: L.depth.max }
  const deep = config.loadKind === 'manual' ? 1 : loadsDeep(config, s.pallet)
  const want = Math.min(bay.max, s.pallet.deep)
  const middle = triple.middle ?? 'front'
  const beams = profilesOf(config).beams.filter((b) => b.kind !== 'zeta')
  const mid = s.modules[0]?.midBeam
  const half = Math.round(s.levelLoad / 2)
  return (
    <>
      <div className="own-fields">
        <NumberStepper label="Tramo de adelante" meters value={first} min={bay.min} max={bay.max} step={50} typedStep={10} onChange={(v) => setBays(v, second)} />
        <NumberStepper label="Tramo de atrás" meters value={second} min={bay.min} max={bay.max} step={50} typedStep={10} onChange={(v) => setBays(first, v)} />
      </div>
      <p className="muted small">
        Fondo total: <strong>{metros(config.depth)}</strong>. {config.loadKind === 'manual' ? 'Cada estante ocupa todo el fondo.'
          : deep === 2 ? <>Van dos pallets al fondo, uno por tramo.{want > Math.min(...baysOf(config)) && <> <button type="button" className="link-btn" onClick={() => setBays(want, want)}>Poner los dos tramos de {metros(want)}, como el pallet</button></>}</>
          : 'Va una sola carga larga, apoyada en las tres vigas.'}
      </p>
      <Field label="La columna del medio mira" hint={middle === 'front'
        ? 'Como la de adelante: los micro tramos quedan del lado del pasillo.'
        : 'Como la de atrás: los micro tramos quedan del lado de atrás.'}>{() => (
        <Segmented label="La columna del medio mira" value={middle} onChange={(v) => set({ middle: v === 'back' ? 'back' : undefined })}
          options={[{ value: 'front', label: 'Para adelante' }, { value: 'back', label: 'Para atrás' }]} />
      )}</Field>
      <Field label="Viga del medio" hint={mid ? `Lleva el doble que las otras: ${fmt(half)} kg por nivel. ${triple.beamId ? '' : `Automática: ${mid.name}. `}Aguanta ${fmt(Math.round(beamCapacityForSpan(profilesOf(config).beams.find((b) => b.id === mid.id) ?? mid, config.width) / 2))} kg.` : undefined}>{(id) => (
        <BeamSelect id={id} value={triple.beamId ?? 'auto'} onChange={(v) => set({ beamId: v === 'auto' ? undefined : v })} beams={beams}>
          <option value="auto">Automática (la que alcanza para el doble)</option>
        </BeamSelect>
      )}</Field>
    </>
  )
}
