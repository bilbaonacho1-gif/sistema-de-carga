/**
 * GUARDADO A LA CLÁSICA: el cartel de arriba ("Cambios sin guardar" / "Guardado 11:26"), la pregunta
 * al dejar un proyecto con cambios (guardar, descartar o quedarse) y el aviso cuando otra persona
 * guardó el mismo proyecto en el medio (pisar, ver lo de la otra persona o cancelar).
 */
import { AlertTriangle, Eye, Save, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Dialog, useToast } from '../web/components/overlays'
import { Button } from '../web/components/ui'
import { CloudError } from './cloud'
import { openProject, saveNow, useProject, type SaveResult } from './projects'

const hour = (iso: string) => {
  const d = new Date(iso), today = new Date()
  const t = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })
  return d.toDateString() === today.toDateString() ? t : `${d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })} ${t}`
}

/**
 * Para el encabezado, cuando lo que hay en pantalla todavía no es un proyecto: avisa que no está
 * guardado. Con un proyecto abierto, el estado (y la hora del último guardado) va en el cartelito
 * del proyecto, al lado de las solapas.
 */
export function SaveStatus({ drawn }: { drawn: boolean }) {
  const current = useProject((s) => s.current)
  if (current || !drawn) return null
  return <span className="cz-saved cz-saved--dirty" role="status">Sin guardar como proyecto</span>
}

/**
 * Guarda y cuenta cómo fue. Si otra persona guardó en el medio, abre el aviso para decidir; el
 * resultado final llega por `onDone` (true si quedó guardado).
 */
export function useSaveWithFeedback() {
  const toast = useToast()
  const [conflict, setConflict] = useState<{ onDone(saved: boolean): void } | null>(null)
  const save = async (onDone?: (saved: boolean) => void) => {
    const r = await saveNow()
    settle(r, onDone)
  }
  const settle = (r: SaveResult, onDone?: (saved: boolean) => void) => {
    if (r === 'saved') { toast.ok('Guardado.'); onDone?.(true) }
    else if (r === 'conflict') setConflict({ onDone: (ok) => { setConflict(null); onDone?.(ok) } })
    else { if (r === 'error') toast.error(useProject.getState().error ?? 'No se pudo guardar.'); onDone?.(false) }
  }
  const dialog = conflict ? <ConflictDialog onDone={conflict.onDone} /> : null
  return { save, dialog }
}

/** Otra persona guardó el proyecto después de que se abrió acá: pisar lo de ella, mirar lo que guardó, o no hacer nada. */
export function ConflictDialog({ onDone }: { onDone(saved: boolean): void }) {
  const toast = useToast()
  const { current, conflict, remoteAt } = useProject()
  const [busy, setBusy] = useState<'save' | 'open' | null>(null)
  if (!current || !conflict) return null
  const force = async () => {
    setBusy('save')
    const r = await saveNow(true)
    setBusy(null)
    if (r === 'saved') { toast.ok('Guardado.'); onDone(true) } else { toast.error(useProject.getState().error ?? 'No se pudo guardar.'); onDone(false) }
  }
  const look = async () => {
    setBusy('open')
    try { await openProject(current.id); toast.ok(`Abriste lo que guardó ${conflict.by ?? 'la otra persona'}. Lo tuyo se descartó.`); onDone(false) }
    catch (e) { toast.error(e instanceof CloudError ? e.message : 'No se pudo abrir.'); onDone(false) } finally { setBusy(null) }
  }
  return (
    <Dialog open onClose={() => onDone(false)} title="Alguien más guardó este proyecto" width={480}
      footer={<>
        <Button variant="ghost" onClick={() => onDone(false)} disabled={!!busy}>Cancelar</Button>
        <Button icon={Eye} onClick={look} loading={busy === 'open'} disabled={!!busy}>Ver lo que guardó</Button>
        <Button variant="danger" icon={Save} onClick={force} loading={busy === 'save'} disabled={!!busy}>Guardar igual (pisar)</Button>
      </>}>
      <p style={{ margin: 0 }}>
        <AlertTriangle size={16} aria-hidden style={{ verticalAlign: '-3px', color: 'var(--amber, #b7791f)' }} />{' '}
        <strong>{conflict.by ?? 'Otra persona'}</strong> guardó <strong>{current.name}</strong> a las {hour(conflict.at)}{remoteAt ? `, después de que lo abriste acá (versión de las ${hour(remoteAt)})` : ''}.
      </p>
      <p className="muted small" style={{ margin: '8px 0 0' }}>
        Si guardás igual, lo que hizo esa persona se pierde. Si querés ver lo que guardó, se abre su versión y se descarta lo tuyo. Cancelar deja todo como está, sin guardar.
      </p>
    </Dialog>
  )
}

/** Al dejar un proyecto con cambios sin guardar: guardar, descartar o quedarse. */
export function LeaveDialog() {
  const { current, leaveAsk } = useProject()
  const [busy, setBusy] = useState(false)
  const { save, dialog } = useSaveWithFeedback()
  if (!leaveAsk || !current) return null
  const keep = async () => {
    setBusy(true)
    await save((ok) => { setBusy(false); if (ok) leaveAsk.resolve(true) })
  }
  return (
    <>
      <Dialog open onClose={() => leaveAsk.resolve(false)} title={`¿Guardar los cambios de "${current.name}"?`} width={460}
        footer={<>
          <Button variant="ghost" onClick={() => leaveAsk.resolve(false)} disabled={busy}>Cancelar</Button>
          <Button icon={Trash2} onClick={() => leaveAsk.resolve(true)} disabled={busy}>Descartar</Button>
          <Button variant="primary" icon={Save} onClick={keep} loading={busy} autoFocus>Guardar</Button>
        </>}>
        <p style={{ margin: 0 }}>Hay cambios que todavía no están guardados en el proyecto{current.owner ? ` (de ${current.owner})` : ''}.</p>
        <p className="muted small" style={{ margin: '8px 0 0' }}>Si los descartás, el proyecto queda como estaba la última vez que se guardó.</p>
      </Dialog>
      {dialog}
    </>
  )
}
