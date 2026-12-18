/**
 * Herramienta "Arriostre" (en el plano y en el 3D): tocar un rack del lado del pasillo pone un
 * arriostre hasta el rack de enfrente, una columna del edificio o, si no hay, hasta la pared (o lo saca si ya estaba). Ver shared/plan/braces.
 */
import { toggleBraceAt } from '../../shared/plan/braces'
import { newId } from '../../shared/plan/edit'
import { freezeRacks } from '../../shared/plan/racks'
import type { PlanPoint } from '../../shared/plan/types'
import type { PlanRackLayer } from './PlanEditor'
import { usePlan } from './planStore'

export function braceClick(at: PlanPoint, layer: Pick<PlanRackLayer, 'racks' | 'size' | 'tops'>) {
  const s = usePlan.getState()
  const r = toggleBraceAt(freezeRacks(s.plan, layer.racks), layer.size, at, (id) => layer.tops?.[id] ?? 0, newId('ar'))
  if (r.result === 'none') { s.setBraceNote(r.reason ?? null); return }
  s.commit(() => r.plan)
  s.setBraceNote(r.result === 'added' ? (r.toWall ? 'Arriostre puesto hasta la pared (las columnas del pórtico subieron por encima de la carga). Tocá de nuevo ahí para sacarlo.' : r.toColumn ? 'Arriostre puesto hasta la columna del edificio (las columnas del pórtico subieron por encima de la carga). Tocá de nuevo ahí para sacarlo.' : 'Arriostre puesto (las columnas de los dos pórticos subieron por encima de la carga). Tocá de nuevo ahí para sacarlo.') : 'Arriostre sacado.')
}
