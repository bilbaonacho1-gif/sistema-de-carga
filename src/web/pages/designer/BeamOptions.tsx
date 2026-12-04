import type { ReactNode } from 'react'
import type { BeamProfile } from '../../../shared/rack/types'
import { Select } from '../../components/ui'

const GROUPS: { kind: BeamProfile['kind'] | 'own'; label: string }[] = [
  { kind: 'cajon', label: 'Cajón conformada' },
  { kind: 'sigma', label: 'Sigma (tablilla arriba)' },
  { kind: 'zeta', label: 'Z (tablilla metida antes de la altura final)' },
  { kind: 'own', label: 'Mis perfiles' },
]

/** Las vigas para un <select>, agrupadas por tipo (cajón de 158 o 176, sigma, Z y las propias). */
export function BeamOptions({ beams, text = (b) => b.name }: { beams: BeamProfile[]; value?: string; text?: (b: BeamProfile) => string }) {
  return <>
    {GROUPS.map((g) => {
      const list = beams.filter((b) => (b.kind ?? 'own') === g.kind)
      if (!list.length) return null
      return <optgroup key={g.label} label={g.label}>{list.map((b) => <option key={b.id} value={b.id}>{text(b)}</option>)}</optgroup>
    })}
  </>
}

/**
 * El <select> de la viga. `children` son las opciones que van antes (Automática, Como el resto…) y
 * `after` las de después.
 */
export function BeamSelect({ id, value, onChange, beams, text, children, after }: {
  id?: string; value: string; onChange(id: string): void; beams: BeamProfile[]; text?: (b: BeamProfile) => string; children?: ReactNode; after?: ReactNode
}) {
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {children}
      <BeamOptions beams={beams} value={value} text={text} />
      {after}
    </Select>
  )
}
