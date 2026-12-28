/**
 * APILADOR ELÉCTRICO: las medidas que hacen a su mástil de dos tramos. El tramo fijo queda siempre
 * igual; el interior sube la mitad de lo que suben las horquillas. Todo en mm.
 */
import type { PlanSymbol } from './types'

export const STACKER_DEFAULTS = { model: 'timon', maxLift: 3300, lift: 150 } as const
export const STACKER_MIN_LIFT = 150
export const STACKER_COLORS = { timon: '#e5341d', cabina: '#f2b705' } as const

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/** `closed`: alto con el mástil bajo · `top`: hasta dónde llega el mástil con las horquillas a `lift` · `max`: todo arriba. */
export function stackerHeights(s: Pick<PlanSymbol, 'maxLift' | 'lift'>) {
  const maxLift = clamp(s.maxLift ?? STACKER_DEFAULTS.maxLift, 1500, 8000)
  const lift = clamp(s.lift ?? STACKER_DEFAULTS.lift, STACKER_MIN_LIFT, maxLift)
  const closed = maxLift / 2 + 500
  const rise = (lift - STACKER_MIN_LIFT) / 2
  return { maxLift, lift, closed, rise, top: closed + rise, max: closed + (maxLift - STACKER_MIN_LIFT) / 2 }
}
