/**
 * SEPARACIÓN ENTRE LO ELEGIDO: se eligen varios racks (u otras cosas), se escribe el pasillo o la
 * separación, y se acomodan solos.
 */
import { AlignVerticalSpaceAround, MoveVertical } from 'lucide-react'
import { useMemo, useState } from 'react'
import { rackIssues } from '../../shared/plan/racks'
import { bestAxis, evenGap, lineGaps, spaceLines, spaceOut, type SpaceAnchor, type SpaceAxis } from '../../shared/plan/spacing'
import type { PickItem, RackPlacement } from '../../shared/plan/types'
import { metros } from '../../shared/units'
import { NumberStepper } from '../components/fields'
import { Button, Field, Segmented } from '../components/ui'
import { plural } from '../lib/format'
import { usePlan } from './planStore'

export function SpacingFields({ items, racks }: { items: PickItem[]; racks: RackPlacement[] }) {
  const { plan, commit, layout } = usePlan()
  const auto = useMemo(() => bestAxis(plan, items, racks), [plan, items, racks])
  const [axisPick, setAxis] = useState<SpaceAxis | null>(null)
  const [anchor, setAnchor] = useState<SpaceAnchor>('primero')
  const [typed, setTyped] = useState<number | null>(null)
  const axis = axisPick ?? auto
  const lines = useMemo(() => spaceLines(plan, items, racks, axis), [plan, items, racks, axis])
  const other = useMemo(() => spaceLines(plan, items, racks, axis === 'x' ? 'y' : 'x').length, [plan, items, racks, axis])
  if (lines.length < 2 && other < 2) return null
  const gaps = lineGaps(lines), same = gaps.length > 0 && gaps.every((g) => Math.abs(g - gaps[0]) <= 1)
  const onlyRacks = items.every((i) => i.kind === 'rack')
  const rows = onlyRacks && racks.filter((r) => items.some((i) => i.id === r.id)).every((r) => (r.orientation === 'x') === (axis === 'y'))
  // lo que se ve en el campo: lo escrito; si no, lo que ya tienen si es parejo; si no, el pasillo de siempre
  const gap = typed ?? (same && gaps[0] >= 0 ? gaps[0] : layout.aisle)
  const even = evenGap(lines)
  const apply = (g: number) => { setTyped(Math.round(g)); commit((p) => spaceOut(p, items, racks, g, axis, anchor)) }
  const bad = onlyRacks ? Object.entries(rackIssues(plan, racks)).filter(([id]) => items.some((i) => i.id === id)) : []
  const name = rows ? 'Pasillo entre las filas elegidas' : 'Separación entre lo elegido'
  const vertical = axis === 'y'
  return (
    <section className="spacing" aria-label="Separar lo elegido">
      <h3 className="rack-list__t">Separar solos</h3>
      {lines.length < 2
        ? <p className="muted small">Para este lado están todos en la misma línea: probá con el otro.</p>
        : <>
          <NumberStepper label={name} meters value={gap} min={0} max={50_000} step={500} typedStep={10} onChange={apply} />
          {!(same && gaps[0] === gap) && <Button size="sm" variant="primary" icon={MoveVertical} onClick={() => apply(gap)} block>Separar a {metros(gap)}</Button>}
          <p className="muted small">{same ? `Ahora están todos a ${gaps[0] < 0 ? 'una medida en que se pisan' : metros(gaps[0])}.`
            : `Ahora: ${gaps.slice(0, 6).map((g) => (g < 0 ? 'se pisan' : metros(g))).join(' · ')}${gaps.length > 6 ? '…' : ''}.`} Se mide de borde a borde.</p>
        </>}
      {lines.length > 1 && other > 1 || axisPick ? (
        <Field label="Para qué lado se separan">{() => (
          <Segmented label="Para qué lado se separan" value={axis} onChange={(a) => { setAxis(a); setTyped(null) }}
            options={[{ value: 'y', label: 'Arriba y abajo' }, { value: 'x', label: 'A los costados' }]} />
        )}</Field>
      ) : null}
      {lines.length > 1 && <Field label="Cuál se queda quieto">{() => (
        <Segmented label="Cuál se queda quieto" value={anchor} onChange={setAnchor}
          options={[{ value: 'primero', label: vertical ? 'El de arriba' : 'El primero' }, { value: 'medio', label: 'El medio' }, { value: 'ultimo', label: vertical ? 'El de abajo' : 'El último' }]} />
      )}</Field>}
      {even !== null && !same && <Button size="sm" title="Todos a la misma medida, sin mover los de las puntas" icon={AlignVerticalSpaceAround} onClick={() => { setTyped(null); commit((p) => spaceOut(p, items, racks, even, axis)) }} block>Repartir parejo ({metros(Math.round(even / 10) * 10)})</Button>}
      {bad.length > 0 && <p className="note note--amber">{plural(bad.length, 'rack quedó', 'racks quedaron')} en rojo: {bad[0][1].toLowerCase()}. Probá con menos separación, cambiá cuál se queda quieto o volvé con Ctrl+Z.</p>}
    </section>
  )
}
