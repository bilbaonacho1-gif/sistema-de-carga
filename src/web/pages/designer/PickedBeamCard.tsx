/**
 * LA VIGA ELEGIDA en el 3D del módulo (tocándola o después de arrastrarla): su tarjeta, a la derecha
 * de la vista. Su altura, lo que queda libre arriba y abajo, agregar otra viga arriba o abajo, su
 * perfil y su garra, y sacarla.
 */
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { profilesOf } from '../../../shared/rack/profiles'
import { DRIVE_IN } from '../../../shared/rack/driveIn'
import { levelMoves, SHELVING } from '../../../shared/rack/shelving'
import { levelWord } from '../../../shared/rack/modules'
import { DESIGN_RULES } from '../../../shared/rack/technicalSpecs'
import type { RackStructure } from '../../../shared/rack/types'
import { metros } from '../../../shared/units'
import { NumberStepper } from '../../components/fields'
import { Button, Field, Segmented } from '../../components/ui'
import { addBeam, newBeamSpot, removeBeam, setBeamElevation } from './beamEdit'
import { useDesigner } from './designerStore'
import { BeamSelect } from './BeamOptions'

export function PickedBeamCard({ s }: { s: RackStructure }) {
  const { config, update, pickedBeam, pickBeam } = useDesigner()
  const levels = s.rows[0]?.modules[0]?.levels ?? []
  const beams = levels.filter((l) => l.hasBeam)
  if (pickedBeam === null || !beams[pickedBeam]) return null
  const i = pickedBeam, b = beams[i]
  // penetrable: es un nivel de riel (lo que baja del apoyo del pallet son el riel y su ménsula)
  const shelf = !!config.shelving, lane = !!config.driveIn || shelf, w = levelWord(config), mv = levelMoves(shelf, s.config.height)
  const least = shelf ? SHELVING.levels.min : 1, lastOne = shelf ? `Lleva por lo menos ${SHELVING.levels.min} estantes` : `Es ${w.el} ${w.ultimo} ${w.one}`
  const drop = shelf ? SHELVING.lip : lane ? DRIVE_IN.drop : (b.beam ?? s.beam).height
  const below = i > 0 ? beams[i - 1].elevation : 0
  const up = beams[i + 1]
  const freeBelow = Math.max(0, Math.round(b.elevation - drop - below))
  const freeAbove = Math.max(0, Math.round(up ? up.elevation - (lane ? drop : (up.beam ?? s.beam).height) - b.elevation : s.config.height - b.elevation))
  const catalog = profilesOf(config).beams
  const ownIds = config.levelBeamIds ?? [], claws = config.levelClaws ?? []
  const setBeamAt = (id: string) => { const arr = beams.map((_, k) => ownIds[k] ?? null); arr[i] = id || null; update({ levelBeamIds: arr.some(Boolean) ? arr : undefined }) }
  const setClaw = (tope: boolean) => { const arr = beams.map((_, k) => (claws[k] === 'tope' ? 'tope' as const : null)); arr[i] = tope ? 'tope' : null; update({ levelClaws: arr.some(Boolean) ? arr : undefined }) }
  const above = newBeamSpot(s, i, 'above'), under = newBeamSpot(s, i, 'below')
  const full = config.levels >= DESIGN_RULES.limits.levels.max
  return (
    <div className="plan-sel picked-box picked-beam">
      <h2 className="section-label">{w.One} {i + 1} de {beams.length}{i === beams.length - 1 ? ` · ${w.el} de arriba` : ''}</h2>
      <NumberStepper label="Altura (desde el piso)" meters value={b.elevation} min={shelf ? mv.min : 50} max={s.config.height} step={shelf ? mv.step : 50} typedStep={shelf ? mv.step : 50} onChange={(v) => setBeamElevation(s, i, v)}
        hint={lane ? 'También lo podés arrastrar con el mouse en el 3D.' : 'También la podés arrastrar con el mouse en el 3D.'} />
      <div className="picked-beam__free">
        <span><ArrowUp size={13} aria-hidden /> libre {metros(freeAbove)}{up ? '' : ' (hasta arriba)'}</span>
        <span><ArrowDown size={13} aria-hidden /> libre {metros(freeBelow)}{i === 0 ? ' (hasta el piso)' : ''}</span>
      </div>
      {/* agregar otra viga: va al medio del hueco y después se acomoda arrastrándola */}
      <div className="picked-beam__add">
        <Button size="sm" icon={Plus} disabled={above === null} title={above === null ? (full ? `Ya tiene el máximo de ${w.many}` : `No hay lugar arriba de ${w.este} ${w.one}`) : `Va a ${metros(above)}`} onClick={() => addBeam(s, i, 'above')}>{w.One} arriba</Button>
        <Button size="sm" icon={Plus} disabled={under === null} title={under === null ? (full ? `Ya tiene el máximo de ${w.many}` : `No hay lugar abajo de ${w.este} ${w.one}`) : `Va a ${metros(under)}`} onClick={() => addBeam(s, i, 'below')}>{w.One} abajo</Button>
      </div>
      {!lane && <><Field label="Perfil">{(id) => (
        <BeamSelect id={id} value={ownIds[i] && catalog.some((x) => x.id === ownIds[i]) ? ownIds[i]! : ''} onChange={setBeamAt} beams={catalog}>
          <option value="">Como las demás ({s.beam.name})</option>
        </BeamSelect>
      )}</Field>
      <Field label="Garra">{() => (
        <Segmented label={`Garra de la viga ${i + 1}`} value={claws[i] === 'tope' ? 'tope' : 'normal'} onChange={(v) => setClaw(v === 'tope')}
          options={[{ value: 'normal', label: 'Normal' }, { value: 'tope', label: 'Tope' }]} />
      )}</Field></>}
      <Button size="sm" icon={Trash2} disabled={beams.length <= least} title={beams.length <= least ? lastOne : undefined} onClick={() => removeBeam(s, i)}>Sacar {w.este} {w.one} (o Supr)</Button>
      <button type="button" className="link-btn" onClick={() => pickBeam(null)}>Listo (soltar {w.el} {w.one})</button>
    </div>
  )
}
