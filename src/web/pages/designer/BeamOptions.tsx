import type { BeamProfile } from '../../../shared/rack/types'

const GROUPS: { kind: BeamProfile['kind'] | 'own'; label: string }[] = [
  { kind: 'cajon', label: 'Cajón conformada (7 a 22 cm)' },
  { kind: 'sigma', label: 'Sigma (tablilla arriba)' },
  { kind: 'zeta', label: 'Z (tablilla metida en el escalón)' },
  { kind: 'own', label: 'Mis perfiles' },
]

/** Las vigas para un <select>, agrupadas por tipo: cajón, sigma, Z y las propias. */
export function BeamOptions({ beams, text = (b) => b.name }: { beams: BeamProfile[]; text?: (b: BeamProfile) => string }) {
  return <>
    {GROUPS.map((g) => {
      const list = beams.filter((b) => (b.kind ?? 'own') === g.kind)
      if (!list.length) return null
      return <optgroup key={g.label} label={g.label}>{list.map((b) => <option key={b.id} value={b.id}>{text(b)}</option>)}</optgroup>
    })}
  </>
}
