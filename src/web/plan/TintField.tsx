/** El color de una zona, un pasillo, una columna o el autoelevador: el de siempre, los de la lista u "Otro". */
import { TINTS } from '../../shared/plan/tints'
import { OBJECT_COLORS } from '../../shared/rack/technicalSpecs'
import { SurfaceColor } from '../components/Colors'
import { Button } from '../components/ui'

const FIRST = { zone: 'El de siempre (rojo)', area: 'El de siempre (azul)', aisle: 'El de siempre (amarillo)', column: 'El de siempre (gris)', autoelevador: 'El del modelo' }

export function TintField({ kind, value, onChange, others = 0, all, onAll }: {
  kind: keyof typeof TINTS; value?: string; onChange(color: string | undefined): void
  /** Cuántos más hay con otro color, cómo se los nombra ("todos los pasillos") y qué hacer para pintarlos igual. */
  others?: number; all?: string; onAll?(): void
}) {
  // (sin repetir el de siempre si ya está en la lista)
  const colors = [{ id: 'siempre', name: FIRST[kind], hex: TINTS[kind] as string }, ...OBJECT_COLORS.filter((c) => c.hex !== TINTS[kind])]
  return <>
    <SurfaceColor label="Color" colors={colors} value={value} onChange={onChange} />
    {others > 0 && onAll && <Button size="sm" onClick={onAll}>Usar este color en {all}</Button>}
  </>
}
