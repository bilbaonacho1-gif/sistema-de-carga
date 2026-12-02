/**
 * DESHACER Y REHACER EN EL MÓDULO (Ctrl+Z / Ctrl+Y). Guarda cómo estaba la configuración antes de
 * cada cambio. Los cambios seguidos (arrastrar un deslizador, escribir un número) cuentan como uno
 * solo. Al abrir otro proyecto o empezar de nuevo, la historia se borra.
 */
import { create } from 'zustand'
import type { RackConfiguration } from '../../../shared/rack/types'
import { useDesigner } from './designerStore'

const MAX = 60
const past: RackConfiguration[] = [], future: RackConfiguration[] = []
let last = useDesigner.getState().config, lastAt = 0, applying = false

/** Cuántos pasos hay para deshacer y para rehacer (para prender y apagar los botones). */
export const useDesignerHistory = create(() => ({ undo: 0, redo: 0 }))
const publish = () => useDesignerHistory.setState({ undo: past.length, redo: future.length })

useDesigner.subscribe((s) => {
  if (s.config === last) return
  if (applying) { last = s.config; return }
  const now = Date.now()
  // cambios seguidos (menos de medio segundo entre uno y otro) son un solo paso
  if (now - lastAt > 500 || !past.length) { past.push(last); if (past.length > MAX) past.shift() }
  future.length = 0
  last = s.config; lastAt = now
  publish()
})

function go(from: RackConfiguration[], to: RackConfiguration[]): boolean {
  const next = from.pop()
  if (!next) return false
  to.push(last)
  applying = true
  // lo elegido (una viga, un pallet) puede no existir más: se suelta
  try { useDesigner.setState({ config: next, pickedBeam: null, pickedBox: null }) } finally { applying = false }
  lastAt = 0
  publish()
  return true
}

export const undoDesigner = () => go(past, future)
export const redoDesigner = () => go(future, past)

/** Otro proyecto (o uno nuevo): lo de antes ya no se puede deshacer. */
export function clearDesignerHistory() {
  past.length = 0; future.length = 0
  last = useDesigner.getState().config; lastAt = 0
  publish()
}
