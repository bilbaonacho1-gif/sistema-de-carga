/**
 * LA VIGA ELEGIDA en el 3D del módulo (tocándola o después de arrastrarla): su tarjeta, a la derecha
 * de la vista. Su altura, lo que queda libre arriba y abajo, agregar otra viga arriba o abajo, su
 * perfil y su garra, y sacarla.
 */
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { profilesOf } from '../../../shared/rack/profiles'
import { DESIGN_RULES } from '../../../shared/rack/technicalSpecs'
import type { RackStructure } from '../../../shared/rack/types'
import { metros } from '../../../shared/units'
import { NumberStepper } from '../../components/fields'
import { Button, Field, Segmented, Select } from '../../components/ui'
import { addBeam, newBeamSpot, removeBeam, setBeamElevation } from './beamEdit'
import { useDesigner } from './designerStore'
import { BeamOptions } from './BeamOptions'

export function PickedBeamCard({ s }: { s: RackStructure }) {
  const { config, update, pickedBeam, pickBeam } = useDesigner()
  const levels = s.rows[0]?.modules[0]?.levels ?? []
  const beams = levels.filter((l) => l.hasBeam)
  if (pickedBeam === null || !beams[pickedBeam]) return null
  const i = pickedBeam, b = beams[i]
  const profile = b.beam ?? s.beam
  const below = i > 0 ? beams[i - 1].elevation : 0
  const up = beams[i + 1]
  const freeBelow = Math.max(0, Math.round(b.elevation - profile.height - below))
  const freeAbove = Math.max(0, Math.round(up ? up.elevation - (up.beam ?? s.beam).height - b.elevation : s.config.height - b.elevation))
  const catalog = profilesOf(config).beams
  const ownIds = config.levelBeamIds ?? [], claws = config.levelClaws ?? []
  const setBeamAt = (id: string) => { const arr = beams.map((_, k) => ownIds[k] ?? null); arr[i] = id || null; update({ levelBeamIds: arr.some(Boolean) ? arr : undefined }) }
  const setClaw = (tope: boolean) => { const arr = beams.map((_, k) => (claws[k] === 'tope' ? 'tope' as const : null)); arr[i] = tope ? 'tope' : null; update({ levelClaws: arr.some(Boolean) ? arr : undefined }) }
  const above = newBeamSpot(s, i, 'above'), under = newBeamSpot(s, i, 'below')
  const full = config.levels >= DESIGN_RULES.limits.levels.max
  return (
    <div className="plan-sel picked-box picked-beam">
      <h2 className="section-label">Viga {i + 1} de {beams.length}{i === beams.length - 1 ? ' · la de arriba' : ''}</h2>
      <NumberStepper label="Altura (desde el piso)" meters value={b.elevation} min={50} max={s.config.height} step={50} typedStep={50} onChange={(v) => setBeamElevation(s, i, v)}
        hint="También la podés arrastrar con el mouse en el 3D." />
      <div className="picked-beam__free">
        <span><ArrowUp size={13} aria-hidden /> libre {metros(freeAbove)}{up ? '' : ' (hasta arriba)'}</span>
        <span><ArrowDown size={13} aria-hidden /> libre {metros(freeBelow)}{i === 0 ? ' (hasta el piso)' : ''}</span>
      </div>
      {/* agregar otra viga: va al medio del hueco y después se acomoda arrastrándola */}
      <div className="picked-beam__add">
        <Button size="sm" icon={Plus} disabled={above === null} title={above === null ? (full ? 'Ya tiene el máximo de vigas' : 'No hay lugar arriba de esta viga') : `Va a ${metros(above)}`} onClick={() => addBeam(s, i, 'above')}>Viga arriba</Button>
        <Button size="sm" icon={Plus} disabled={under === null} title={under === null ? (full ? 'Ya tiene el máximo de vigas' : 'No hay lugar abajo de esta viga') : `Va a ${metros(under)}`} onClick={() => addBeam(s, i, 'below')}>Viga abajo</Button>
      </div>
      <Field label="Perfil">{(id) => (
        <Select id={id} value={ownIds[i] && catalog.some((x) => x.id === ownIds[i]) ? ownIds[i]! : ''} onChange={(e) => setBeamAt(e.target.value)}>
          <option value="">Como las demás ({s.beam.name})</option>
          <BeamOptions beams={catalog} />
        </Select>
      )}</Field>
      <Field label="Garra">{() => (
        <Segmented label={`Garra de la viga ${i + 1}`} value={claws[i] === 'tope' ? 'tope' : 'normal'} onChange={(v) => setClaw(v === 'tope')}
          options={[{ value: 'normal', label: 'Normal' }, { value: 'tope', label: 'Tope' }]} />
      )}</Field>
      <Button size="sm" icon={Trash2} disabled={beams.length <= 1} title={beams.length <= 1 ? 'Es la última viga' : undefined} onClick={() => removeBeam(s, i)}>Sacar esta viga (o Supr)</Button>
      <button type="button" className="link-btn" onClick={() => pickBeam(null)}>Listo (soltar la viga)</button>
    </div>
  )
}
