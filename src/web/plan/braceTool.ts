/**
 * Herramienta "Arriostre" (en el plano y en el 3D): se toca un punto (una columna de un pórtico o una
 * columna del edificio, que el programa marca) y después el otro: el arriostre queda de punta a punta.
 * Si en vez de un punto se toca una pared de enfrente, va hasta la pared. Tocar un arriostre que ya
 * está (sus dos mismas puntas) lo saca. Ver shared/plan/braces.
 */
import { BRACE_MAX_SPAN, braceBetween, bracePoints, braceToWall, nearestBracePoint, samePoint, type BracePoint, type BraceResult } from '../../shared/plan/braces'
import { newId } from '../../shared/plan/edit'
import { freezeRacks } from '../../shared/plan/racks'
import type { PlanPoint } from '../../shared/plan/types'
import { metros } from '../../shared/units'
import type { PlanRackLayer } from './PlanEditor'
import { usePlan } from './planStore'

type Layer = Pick<PlanRackLayer, 'racks' | 'size' | 'tops'>

export const BRACE_HINT_FIRST = 'Tocá una columna (los puntos marcados): de ahí sale el arriostre'
export const BRACE_HINT_SECOND = 'Ahora tocá la otra punta: la columna de enfrente, una columna del edificio o la pared · Esc cancela'

/** Qué pasó, en palabras, arriba del plano. */
function tell(r: BraceResult) {
  const s = usePlan.getState()
  if (r.result === 'none') { s.setBraceNote(r.reason ?? null); return }
  s.commit(() => r.plan)
  s.setBracePick(null)
  s.setBraceNote(r.result === 'added' ? `Arriostre puesto, de ${metros(r.length ?? 0)} (las columnas subieron por encima de la carga). ${BRACE_HINT_FIRST}.` : `Arriostre sacado. ${BRACE_HINT_FIRST}.`)
}

/** Se tocó un punto marcado. */
export function bracePointClick(p: BracePoint, layer: Layer) {
  const s = usePlan.getState()
  const pick = s.bracePick
  if (!pick) {
    s.setBracePick(p)
    s.setBraceNote(p.kind === 'column' ? `Columna del edificio elegida. ${BRACE_HINT_SECOND}` : BRACE_HINT_SECOND)
    return
  }
  if (samePoint(pick, p)) { s.setBracePick(null); s.setBraceNote(BRACE_HINT_FIRST); return }
  tell(braceBetween(freezeRacks(s.plan, layer.racks), layer.size, pick, p, (id) => layer.tops?.[id] ?? 0, newId('ar')))
}

/** Se tocó el plano (o el piso, o un rack) en `at`: el punto más cercano si hay uno a mano; si no, con una punta ya elegida, la pared de enfrente. `tol` en mm. */
export function bracePlanClick(at: PlanPoint, layer: Layer, tol: number) {
  const s = usePlan.getState()
  const near = nearestBracePoint(bracePoints(s.plan, layer.racks, layer.size), at, tol)
  if (near) { bracePointClick(near, layer); return }
  const pick = s.bracePick
  if (!pick) { s.setBraceNote(`${BRACE_HINT_FIRST}.`); return }
  if (pick.kind !== 'rack') { s.setBraceNote('Desde una columna del edificio el arriostre va a la columna de un rack: tocá uno de los puntos de un pórtico.'); return }
  if (Math.hypot(at.x - pick.x, at.y - pick.y) > BRACE_MAX_SPAN) { s.setBraceNote(`Eso queda a más de ${BRACE_MAX_SPAN / 1000} m. ${BRACE_HINT_SECOND}`); return }
  tell(braceToWall(freezeRacks(s.plan, layer.racks), layer.size, pick, at, (id) => layer.tops?.[id] ?? 0, newId('ar')))
}
