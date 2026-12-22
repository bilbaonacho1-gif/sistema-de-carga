/**
 * PROYECTOS: los depósitos guardados, de todos los usuarios. Se guarda lo que se está armando con un
 * nombre (y un segundo nombre, ej. "Frávega" / "Terraza"), se deja, se empieza otro y después se
 * sigue con el mismo; cualquiera que edite abre y sigue el de otro. Con un buscador y un filtro por
 * usuario, porque van a ser muchos. Para pasarle uno a alguien de afuera está el link del cliente.
 */
import { Check, Copy, Eye, FolderOpen, Link2, Pencil, Plus, RefreshCw, Save, Share2, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useToast } from '../web/components/overlays'
import { Button, Field, Input, SearchInput, Select, Textarea } from '../web/components/ui'
import { usePlan } from '../web/plan/planStore'
import { canEdit, clientLink, clientLinkCode, CloudError, codeFrom, deleteProject, editProject, listProjects, shareLink, shareProject, useAuth, type ProjectInfo } from './cloud'
import { closeProject, confirmLeave, hasWork, openByCode, openProject, saveAsNew, saveNow, startNew, useProject } from './projects'
import { useSaveWithFeedback } from './SaveDialogs'

const say = (e: unknown) => (e instanceof CloudError ? e.message : 'No se pudo hacer.')
const when = (iso: string) => new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })
const STATUS = { saved: 'Guardado', dirty: 'Con cambios sin guardar', saving: 'Guardando…', error: 'No se pudo guardar' }
/** Para buscar sin que importen mayúsculas ni acentos. */
const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** El nombre completo de un proyecto: "Frávega · Terraza". */
export const fullName = (p: { name: string; subtitle?: string | null }) => (p.subtitle ? `${p.name} · ${p.subtitle}` : p.name)

export function ProjectsSection() {
  const toast = useToast()
  const user = useAuth((s) => s.user)
  const edit = canEdit(user)
  const { current, shared, status, error } = useProject()
  const [list, setList] = useState<ProjectInfo[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [blank, setBlank] = useState('')
  const [blankSub, setBlankSub] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  // el buscador y el filtro por usuario (vacío = todos)
  const [q, setQ] = useState('')
  const [who, setWho] = useState('')
  // el proyecto al que se le están cambiando el nombre, el segundo nombre y el comentario
  const [editing, setEditing] = useState<{ id: string; name: string; subtitle: string; comment: string } | null>(null)
  // el proyecto del que se está mostrando el código para compartir
  const [sharing, setSharing] = useState<string | null>(null)
  // el proyecto del que se está mostrando el link para el cliente
  const [client, setClient] = useState<string | null>(null)
  const load = useCallback(async () => {
    try { setList(await listProjects()); setLoadError(null) } catch (e) { setLoadError(say(e)) }
  }, [])
  useEffect(() => { void load() }, [load])
  // los usuarios que tienen proyectos (para el filtro), con cuántos tiene cada uno
  const owners = useMemo(() => {
    const m = new Map<string, { name: string; n: number }>()
    for (const p of list ?? []) { const o = m.get(p.owner_id); if (o) o.n++; else m.set(p.owner_id, { name: p.owner, n: 1 }) }
    return [...m.entries()].map(([id, o]) => ({ id, ...o })).sort((a, b) => a.name.localeCompare(b.name, 'es'))
  }, [list])
  const shown = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean)
    return (list ?? []).filter((p) => (!who || p.owner_id === who)
      && words.every((w) => plain(`${p.name} ${p.subtitle ?? ''} ${p.comment ?? ''} ${p.owner} ${p.owner_user}`).includes(w)))
  }, [list, q, who])

  const { save, dialog: saveDialog } = useSaveWithFeedback()
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try { await fn(); if (done) toast.ok(done) } catch (e) { toast.error(say(e)) } finally { setBusy(false) }
    await load()
  }
  /** Antes de cambiar lo que hay en pantalla: si no está guardado en un proyecto, se pregunta. */
  const okToReplace = () => current || shared || !hasWork() || window.confirm('Lo que tenés armado ahora no está guardado en ningún proyecto y se va a perder. ¿Seguir igual?')
  const goDepot = () => usePlan.getState().setSection('deposito')

  // antes de cambiar de proyecto: si el abierto tiene cambios sin guardar, se pregunta qué hacer
  const open = (p: ProjectInfo) => { if (okToReplace()) void run(async () => { if (!(await confirmLeave())) return; await openProject(p.id); goDepot() }, edit ? (p.mine ? `Abriste "${fullName(p)}".` : `Abriste "${fullName(p)}", de ${p.owner}. Lo que cambies queda en ese mismo proyecto cuando guardes.`) : `Estás mirando "${fullName(p)}".`) }
  const saveCurrentAs = () => run(async () => { await saveAsNew(name); setName('') }, 'Proyecto guardado. Los próximos cambios se guardan con Ctrl+S o el disquete.')
  const startBlank = () => { if (okToReplace()) void run(async () => { if (!(await confirmLeave())) return; await startNew(blank, blankSub); setBlank(''); setBlankSub(''); goDepot() }, 'Proyecto nuevo creado.') }
  const openCode = () => { if (okToReplace()) void run(async () => { if (!(await confirmLeave())) return; const p = await openByCode(codeFrom(code)); setCode(''); goDepot(); toast.ok(p.mine ? `Abriste tu proyecto "${p.name}".` : `Abriste "${p.name}", de ${p.owner}.`) }) }
  const startEdit = (p: ProjectInfo) => { setEditing({ id: p.id, name: p.name, subtitle: p.subtitle ?? '', comment: p.comment ?? '' }); setSharing(null); setClient(null) }
  const saveEdit = () => {
    if (!editing || !editing.name.trim()) return
    const e = editing
    void run(async () => {
      await editProject(e.id, e)
      if (current?.id === e.id) useProject.setState({ current: { ...current, name: e.name.trim(), subtitle: e.subtitle.trim() || null } })
      setEditing(null)
    }, 'Guardado.')
  }
  const remove = (p: ProjectInfo) => {
    if (!window.confirm(`¿Eliminar el proyecto "${fullName(p)}"${p.mine ? '' : `, de ${p.owner}`}? No se puede recuperar.`)) return
    void run(async () => { await deleteProject(p.id); if (current?.id === p.id) closeProject() }, 'Proyecto eliminado.')
  }
  const admin = user?.role === 'admin'
  const share = (p: ProjectInfo, on: boolean) => run(async () => { await shareProject(p.id, on); setSharing(on ? p.id : null) }, on ? undefined : 'Ya no está compartido: el código dejó de servir.')
  const forClient = (p: ProjectInfo, on: boolean) => run(async () => {
    // el link del cliente muestra lo guardado: si hay cambios, primero se guardan
    if (on && current?.id === p.id && status !== 'saved' && (await saveNow()) !== 'saved') throw new CloudError('x', useProject.getState().error ?? 'Primero guardá los cambios (hay una versión más nueva o falló el guardado).')
    await clientLinkCode(p.id, on); setClient(on ? p.id : null); if (on) setSharing(null)
  }, on ? undefined : 'El link del cliente dejó de funcionar.')
  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); toast.ok(`${what} copiado.`) } catch { toast.error('No se pudo copiar. Seleccionalo y copialo a mano.') }
  }

  return (
    <div className="proj">
      {saveDialog}
      {/* lo que hay en pantalla */}
      <section className="proj__card proj__now">
        <h2>Lo que tenés abierto</h2>
        {current ? <>
          <p className="proj__name"><FolderOpen size={18} aria-hidden /> <strong>{fullName(current)}</strong>{current.owner && <span className="proj__owner">de {current.owner}</span>} <span className={`proj__st proj__st--${status}`}>{STATUS[status]}</span></p>
          {status === 'error' && <p className="acc__error">{error}</p>}
          <p className="muted small">Los cambios se guardan cuando apretás Guardar (o Ctrl+S). Podés cerrarlo, abrir otro y después seguir con este.</p>
          <div className="proj__btns">
            <Button icon={Save} onClick={() => { setBusy(true); void save(() => { setBusy(false); void load() }) }} disabled={busy || status === 'saved'}>Guardar ahora</Button>
            <Button icon={X} onClick={() => run(async () => { if (await confirmLeave()) { closeProject(); toast.ok('Proyecto cerrado. Lo que ves en pantalla ya no se guarda en él.') } })} disabled={busy}>Cerrar el proyecto</Button>
          </div>
        </> : shared ? <>
          <p className="note note--blue">Estás mirando <b>{shared.name}</b>, de <b>{shared.owner}</b>. Tu usuario es de solo ver: lo que cambies acá no se guarda.</p>
        </> : <>
          <p className="muted">{hasWork() ? 'Lo que estás armando no está guardado en ningún proyecto: solo está en esta computadora.' : 'No hay ningún proyecto abierto.'}</p>
          {edit && hasWork() && <SaveAs label="Guardarlo como proyecto" name={name} setName={setName} onSave={saveCurrentAs} busy={busy} placeholder="Nombre del proyecto (ej. Depósito Pérez)" />}
        </>}
      </section>

      <section className="proj__card">
        <header className="proj__head"><h2>Todos los proyectos</h2><Button size="sm" variant="ghost" icon={RefreshCw} onClick={load}>Actualizar</Button></header>
        <p className="muted small">Los proyectos de todos los usuarios. Buscá por nombre, segundo nombre, comentario o quién lo hizo, o quedate con los de una sola persona.</p>
        <div className="proj__filters">
          <SearchInput value={q} onChange={setQ} placeholder="Buscar un proyecto…" />
          <Select value={who} onChange={(e) => setWho(e.target.value)} aria-label="De quién">
            <option value="">Todos los usuarios ({list?.length ?? 0})</option>
            {owners.map((o) => <option key={o.id} value={o.id}>{o.name}{o.id === user?.id ? ' (yo)' : ''} ({o.n})</option>)}
          </Select>
        </div>
        {loadError && <p className="acc__error">{loadError}</p>}
        {list && !list.length && <p className="muted">Todavía no hay ningún proyecto guardado.</p>}
        {list && list.length > 0 && !shown.length && <p className="muted">Ningún proyecto coincide con eso.</p>}
        {list && shown.length > 0 && shown.length < list.length && <p className="muted small">{shown.length} de {list.length}</p>}
        <ul className="proj__list">
          {shown.map((p) => (
            <li key={p.id} className={current?.id === p.id ? 'is-open' : ''}>
              {editing?.id === p.id ? (
                <form className="proj__edit" onSubmit={(e) => { e.preventDefault(); saveEdit() }}>
                  <div className="proj__edit-row">
                    <Field label="Nombre">{(id) => <Input id={id} value={editing.name} maxLength={80} autoFocus onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="Ej. Frávega" />}</Field>
                    <Field label="Segundo nombre" optional>{(id) => <Input id={id} value={editing.subtitle} maxLength={80} onChange={(e) => setEditing({ ...editing, subtitle: e.target.value })} placeholder="Ej. Terraza" />}</Field>
                  </div>
                  <Field label="Comentario" optional>{(id) => <Textarea id={id} value={editing.comment} maxLength={600} rows={2} onChange={(e) => setEditing({ ...editing, comment: e.target.value })} placeholder="Lo que haga falta recordar de este proyecto" />}</Field>
                  <div className="proj__btns">
                    <Button size="sm" variant="primary" icon={Check} type="submit" disabled={busy || !editing.name.trim()}>Guardar</Button>
                    <Button size="sm" variant="ghost" icon={X} onClick={() => setEditing(null)} disabled={busy}>Cancelar</Button>
                  </div>
                </form>
              ) : <>
                <div className="proj__row">
                  <div className="proj__info">
                    <strong>{p.name}{p.subtitle && <em className="proj__sub"> · {p.subtitle}</em>}</strong>
                    <span><b className="proj__owner">{p.mine ? 'mío' : `de ${p.owner}`}</b> · guardado el {when(p.updated_at)}{p.updated_by && p.updated_by !== p.owner ? ` por ${p.updated_by}` : ''}{current?.id === p.id ? ' · abierto ahora' : ''}{p.share_code ? ' · compartido' : ''}{p.view_code ? ' · con link de cliente' : ''}</span>
                    {p.comment && <span className="proj__comment">{p.comment}</span>}
                  </div>
                  <div className="proj__btns">
                    {current?.id !== p.id && <Button size="sm" variant="primary" icon={FolderOpen} onClick={() => open(p)} disabled={busy}>Abrir</Button>}
                    {edit && <>
                      <Button size="sm" icon={Eye} onClick={() => (p.view_code ? (setClient(client === p.id ? null : p.id), setSharing(null)) : forClient(p, true))} disabled={busy} title="Un link para que el cliente lo vea, sin poder cambiar nada">Link para el cliente</Button>
                      <Button size="sm" icon={Share2} onClick={() => (p.share_code ? (setSharing(sharing === p.id ? null : p.id), setClient(null)) : share(p, true))} disabled={busy} title="Un código para pasárselo a otro usuario del sistema">Compartir</Button>
                      <Button size="sm" icon={Pencil} onClick={() => startEdit(p)} disabled={busy} aria-label={`Editar el nombre y el comentario de ${p.name}`}>Editar</Button>
                      {(p.mine || admin) && <Button size="sm" icon={Trash2} onClick={() => remove(p)} disabled={busy} aria-label={`Eliminar ${p.name}`}>Eliminar</Button>}
                    </>}
                  </div>
                </div>
                {client === p.id && p.view_code && (
                  <div className="proj__share proj__share--client">
                    <p>Mandale este <b>link al cliente</b>. Lo abre sin usuario ni contraseña y ve el plano y el 3D: se puede mover y acercar, pero <b>no puede cambiar ni marcar nada</b>. Siempre ve la última versión guardada.</p>
                    <div className="proj__code">
                      <input readOnly value={clientLink(p.view_code)} onFocus={(e) => e.target.select()} aria-label="Link para el cliente" />
                      <Button size="sm" variant="primary" icon={Copy} onClick={() => copy(clientLink(p.view_code!), 'Link')}>Copiar link</Button>
                      <a className="btn btn--secondary btn--sm" href={clientLink(p.view_code)} target="_blank" rel="noreferrer">Ver cómo lo ve</a>
                    </div>
                    <button type="button" className="link-btn" onClick={() => forClient(p, false)}>Apagar el link (deja de funcionar)</button>
                  </div>
                )}
                {sharing === p.id && p.share_code && (
                  <div className="proj__share">
                    <p>Pasale este <b>código</b> a quien quieras. Lo pega en "Abrir con un código" y abre el proyecto (también lo puede encontrar en esta lista).</p>
                    <div className="proj__code">
                      <code>{p.share_code}</code>
                      <Button size="sm" icon={Copy} onClick={() => copy(p.share_code!, 'Código')}>Copiar código</Button>
                      <Button size="sm" icon={Link2} onClick={() => copy(shareLink(p.share_code!), 'Link')}>Copiar link</Button>
                    </div>
                    <button type="button" className="link-btn" onClick={() => share(p, false)}>Dejar de compartirlo</button>
                  </div>
                )}
              </>}
            </li>
          ))}
        </ul>
      </section>

      {edit ? <>
        <div className="proj__cols">
          <section className="proj__card">
            <h2>Empezar un proyecto nuevo</h2>
            <p className="muted small">Arranca en blanco. {current ? 'El que tenés abierto queda guardado.' : ''}</p>
            <form className="proj__inline" onSubmit={(e) => { e.preventDefault(); startBlank() }}>
              <Field label="Nombre">{(id) => <Input id={id} value={blank} maxLength={80} onChange={(e) => setBlank(e.target.value)} placeholder="Ej. Frávega" />}</Field>
              <Field label="Segundo nombre" optional>{(id) => <Input id={id} value={blankSub} maxLength={80} onChange={(e) => setBlankSub(e.target.value)} placeholder="Ej. Terraza" />}</Field>
              <Button variant="primary" icon={Plus} type="submit" disabled={busy || !blank.trim()}>Crear</Button>
            </form>
          </section>
          <CodeBox code={code} setCode={setCode} onOpen={openCode} busy={busy} />
        </div>
      </> : <>
        <CodeBox code={code} setCode={setCode} onOpen={openCode} busy={busy} />
        <p className="note note--blue">Tu usuario es de <b>solo ver</b>: podés abrir y mirar cualquier proyecto, pero no guardar cambios ni crear proyectos. Si necesitás editar, pedile al administrador que te cambie el permiso.</p>
      </>}
    </div>
  )
}

function SaveAs({ label, name, setName, onSave, busy, placeholder }: { label: string; name: string; setName(v: string): void; onSave(): void; busy: boolean; placeholder: string }) {
  return (
    <form className="proj__inline" onSubmit={(e) => { e.preventDefault(); onSave() }}>
      <Field label={label}>{(id) => <Input id={id} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={placeholder} />}</Field>
      <Button variant="primary" icon={Check} type="submit" disabled={busy || !name.trim()}>Guardar</Button>
    </form>
  )
}

function CodeBox({ code, setCode, onOpen, busy }: { code: string; setCode(v: string): void; onOpen(): void; busy: boolean }) {
  return (
    <section className="proj__card">
      <h2>Abrir con un código</h2>
      <p className="muted small">Si alguien te compartió un proyecto, pegá acá el código o el link que te pasó.</p>
      <form className="proj__inline" onSubmit={(e) => { e.preventDefault(); onOpen() }}>
        <Field label="Código o link">{(id) => <Input id={id} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Ej. CZMJMVLN" autoComplete="off" />}</Field>
        <Button icon={FolderOpen} type="submit" disabled={busy || codeFrom(code).length !== 8}>Abrir</Button>
      </form>
    </section>
  )
}
