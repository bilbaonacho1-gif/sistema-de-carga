import type { ReactNode } from 'react'
import { CAJON_RANGE } from '../../../shared/rack/technicalSpecs'
import type { BeamProfile } from '../../../shared/rack/types'
import { NumberStepper } from '../../components/fields'
import { Select } from '../../components/ui'

const GROUPS: { kind: BeamProfile['kind'] | 'own'; label: string }[] = [
  { kind: 'cajon', label: 'Cajón conformada' },
  { kind: 'sigma', label: 'Sigma (tablilla arriba)' },
  { kind: 'zeta', label: 'Z (tablilla metida antes de la altura final)' },
  { kind: 'own', label: 'Mis perfiles' },
]

/** La cajón que aparece en la lista cuando todavía no se eligió una: después el alto se pone a mano. */
const CAJON_DEFAULT = 'V100'
const cajonOf = (beams: BeamProfile[], id?: string) => beams.find((b) => b.id === id && b.kind === 'cajon')

/**
 * Las vigas para un <select>, agrupadas por tipo. La cajón va UNA sola vez (no hay modelos: el alto lo
 * regulan a mano en la máquina, de 7 a 22 cm): si la elegida es una cajón, la opción es esa.
 */
export function BeamOptions({ beams, value, text = (b) => b.name }: { beams: BeamProfile[]; value?: string; text?: (b: BeamProfile) => string }) {
  return <>
    {GROUPS.map((g) => {
      const list = beams.filter((b) => (b.kind ?? 'own') === g.kind)
      if (!list.length) return null
      if (g.kind === 'cajon') {
        const cur = cajonOf(list, value) ?? list.find((b) => b.id === CAJON_DEFAULT) ?? list[0]
        return <optgroup key={g.label} label={g.label}>
          <option value={cur.id}>{cajonOf(list, value) ? text(cur) : `Viga cajón (alto a mano, de ${CAJON_RANGE.min / 10} a ${CAJON_RANGE.max / 10} cm)`}</option>
        </optgroup>
      }
      return <optgroup key={g.label} label={g.label}>{list.map((b) => <option key={b.id} value={b.id}>{text(b)}</option>)}</optgroup>
    })}
  </>
}

/**
 * El <select> de la viga y, si es una cajón, el alto puesto a mano (de 70 a 220 mm, al milímetro).
 * `children` son las opciones que van antes (Automática, Como el resto…) y `after` las de después.
 */
export function BeamSelect({ id, value, onChange, beams, text, children, after }: {
  id?: string; value: string; onChange(id: string): void; beams: BeamProfile[]; text?: (b: BeamProfile) => string; children?: ReactNode; after?: ReactNode
}) {
  const cajon = cajonOf(beams, value)
  return <>
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {children}
      <BeamOptions beams={beams} value={value} text={text} />
      {after}
    </Select>
    {cajon && (
      <NumberStepper label="Alto de la viga cajón" unit="mm" value={cajon.height} min={CAJON_RANGE.min} max={CAJON_RANGE.max} step={10} typedStep={1}
        onChange={(h) => onChange(`V${h}`)} hint="56 de ancho; el alto lo regulan a mano en la máquina." />
    )}
  </>
}
