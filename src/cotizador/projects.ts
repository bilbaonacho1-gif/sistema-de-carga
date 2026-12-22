/**
 * PROYECTOS: lo que se está armando (plano, racks, distribución y piezas) se guarda en el servidor
 * con un nombre, para dejarlo, empezar otro y después seguir con el mismo. Los proyectos son de
 * todos: cualquiera que edite abre y sigue el de otro. Se guarda a la clásica (Word, Excel): con el
 * botón Guardar o Ctrl+S; mientras tanto, arriba dice "Cambios sin guardar". Al salir con cambios se
 * pregunta qué hacer, y si otra persona guardó el mismo proyecto en el medio, avisa antes de pisarlo.
 */
import { clearDesignerHistory } from '../web/pages/designer/designerHistory'
import { useCalco } from '../web/plan/calco'
import { useDock } from '../web/components/dock'
import { useEffect } from 'react'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { DEFAULT_LAYOUT } from '../shared/plan/layout'
import type { Plan } from '../shared/plan/types'
import { mergeProfiles } from '../shared/rack/profiles'
import { DEFAULT_CONFIGURATION } from '../shared/rack/technicalSpecs'
import type { RackConfiguration } from '../shared/rack/types'
import { useDesigner } from '../web/pages/designer/designerStore'
import { FLOW, usePlan, type FlowStep } from '../web/plan/planStore'
import { canEdit, CloudError, getProject, openShared, saveProject, useAuth } from './cloud'

/** Qué pasó al guardar: guardado; otro guardó en el medio (no se pisó nada); falló; o no había proyecto. */
export type SaveResult = 'saved' | 'conflict' | 'error' | 'nothing'

interface Snapshot { v: 1; plan: Plan; layout: typeof DEFAULT_LAYOUT; config: RackConfiguration; /** Capas apagadas (paredes, cotas…): el link del cliente se ve igual que acá. */ hidden?: Record<string, boolean> }

interface ProjectState {
  /** El proyecto que está abierto (lo que se cambia se guarda en él). Si es de otro, dice de quién. */
  current: { id: string; name: string; subtitle?: string | null; owner?: string | null } | null
  /** Se está mirando (sin poder guardar) un proyecto que compartió otro. */
  shared: { name: string; owner: string } | null
  status: 'saved' | 'dirty' | 'saving' | 'error'
  error: string | null
  /** La fecha de la versión del servidor que está en pantalla (la que se abrió o se guardó): para saber si otro guardó después. */
  remoteAt: string | null
  /** Cuándo se guardó por última vez acá (para el "Guardado 11:26" de arriba). */
  savedAt: string | null
  /** Al guardar, se encontró que otra persona guardó el proyecto después de que se abrió acá. */
  conflict: { by: string | null; at: string } | null
  /** Hay que decidir qué hacer con los cambios sin guardar antes de dejar el proyecto. */
  leaveAsk: { resolve(ok: boolean): void } | null
  /** Sube cada vez que se pide guardar (el botón del disquete, Ctrl+S, el botón del Resumen). */
  saveTick: number
  /**
   * De qué usuario es lo que está en pantalla (el plano, el rack, las piezas y el proyecto abierto).
   * Si en este navegador entra otro, lo de este queda guardado aparte y el otro ve sólo lo suyo.
   */
  owner: string | null
}
const safe = {
  getItem: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  setItem: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* sin memoria */ } },
  removeItem: (k: string) => { try { localStorage.removeItem(k) } catch { /* sin memoria */ } },
}
export const useProject = create<ProjectState>()(persist(() => ({ current: null, shared: null, status: 'saved', error: null, remoteAt: null, savedAt: null, conflict: null, leaveAsk: null, saveTick: 0, owner: null } as ProjectState),
  // los cambios sin guardar sobreviven a cerrar la pestaña: al volver sigue diciendo "sin guardar"
  { name: 'sdc-proyecto', storage: createJSONStorage(() => safe), partialize: (s) => ({ current: s.current, shared: s.shared, owner: s.owner, remoteAt: s.remoteAt, savedAt: s.savedAt, status: s.status === 'saved' ? 'saved' : 'dirty' }) }))

/** Pedir que se guarde (lo atiende el botón de guardar del encabezado: guarda, o pregunta el nombre si todavía no es un proyecto). */
export const requestSave = () => useProject.setState((s) => ({ saveTick: s.saveTick + 1 }))

/** Lo que se está armando ahora, listo para guardar. */
export function snapshot(): Snapshot {
  const p = usePlan.getState()
  const hidden = Object.fromEntries(Object.entries(p.hidden).filter(([, v]) => v))
  return { v: 1, plan: p.plan, layout: p.layout, config: useDesigner.getState().config, ...(Object.keys(hidden).length ? { hidden } : {}) }
}
/** ¿Hay algo armado en pantalla? (un depósito dibujado) */
export const hasWork = () => usePlan.getState().plan.outline.points.length >= 3

// lo último que se guardó (o se abrió), para no guardar de más; y un freno mientras se carga un proyecto
let lastSaved = ''
let loading = false

/** Pone en pantalla un proyecto guardado. Devuelve false si los datos no sirven. */
function apply(data: unknown): boolean {
  const d = data as Partial<Snapshot> | null
  if (!d || typeof d !== 'object' || !d.plan || !Array.isArray(d.plan.outline?.points)) return false
  loading = true
  try {
    const base: Partial<Plan> = { wallHeight: 8000, wallThickness: 200, columns: [], walls: [], doors: [], zones: [] }
    const plan = { ...base, ...d.plan } as Plan
    const mine = useDesigner.getState().config.customProfiles
    // las piezas propias de este navegador no se pierden: se suman a las que trae el proyecto
    const pieces = d.config?.customProfiles ? mergeProfiles(mine, { uprights: d.config.customProfiles.uprights ?? [], beams: d.config.customProfiles.beams ?? [], objects: d.config.customProfiles.objects }).profiles : mine
    useDesigner.setState({ config: { ...DEFAULT_CONFIGURATION, ...d.config, customProfiles: pieces } })
    clearDesignerHistory()
    const st = usePlan.getState()
    usePlan.setState({
      plan, layout: { ...DEFAULT_LAYOUT, ...d.layout }, past: [], future: [], selection: null, draft: [], tool: 'select',
      // las capas apagadas van con el proyecto (y con el link del cliente); un proyecto viejo las deja como estaban
      ...(d.hidden ? { hidden: d.hidden as typeof st.hidden } : {}),
      isolate: null, walk: null, piece: null, section: 'deposito', flowStep: plan.outline.points.length >= 3 ? 'distribucion' : 'deposito',
    })
    st.requestFit()
  } finally { loading = false }
  lastSaved = JSON.stringify(snapshot())
  return true
}
const now = () => new Date().toISOString()

/** Para el link del cliente: pone el proyecto en pantalla sin guardarlo ni abrirlo como propio. */
export const showForView = (data: unknown) => apply(data)

const fail = (e: unknown) => (e instanceof CloudError ? e.message : 'No se pudo guardar.')

/**
 * Guarda ya el proyecto abierto (si cambió algo). Antes mira si otra persona lo guardó después de que
 * se abrió acá: si pasó, no pisa nada y devuelve 'conflict' (queda en `conflict` quién y cuándo) para
 * que quien guarda decida. Con `force`, guarda igual.
 */
export async function saveNow(force = false): Promise<SaveResult> {
  const { current, remoteAt } = useProject.getState()
  if (!current || !canEdit(useAuth.getState().user)) return 'nothing'
  const snap = snapshot(), text = JSON.stringify(snap)
  if (text === lastSaved) { useProject.setState({ status: 'saved', error: null }); return 'saved' }
  useProject.setState({ status: 'saving', error: null })
  try {
    if (!force && remoteAt) {
      const remote = await getProject(current.id)
      if (remote.updated_at !== remoteAt) { useProject.setState({ status: 'dirty', conflict: { by: remote.updated_by, at: remote.updated_at } }); return 'conflict' }
    }
    const r = await saveProject(current.id, '', snap)
    lastSaved = text
    // si mientras se guardaba hubo más cambios, quedan como sin guardar
    useProject.setState({ status: JSON.stringify(snapshot()) === lastSaved ? 'saved' : 'dirty', remoteAt: r.updated_at, savedAt: now(), conflict: null })
    return 'saved'
  } catch (e) {
    useProject.setState({ status: 'error', error: fail(e) })
    return 'error'
  }
}

/**
 * Antes de dejar el proyecto abierto (abrir otro, empezar uno, cerrarlo, salir): si tiene cambios sin
 * guardar, pregunta qué hacer (guardar, descartar o quedarse). Devuelve si se puede seguir.
 */
export function confirmLeave(): Promise<boolean> {
  const { current, status } = useProject.getState()
  if (!current || !canEdit(useAuth.getState().user) || status === 'saved') return Promise.resolve(true)
  return new Promise((resolve) => useProject.setState({ leaveAsk: { resolve: (ok) => { useProject.setState({ leaveAsk: null }); resolve(ok) } } }))
}

/** Guarda lo que hay en pantalla como un proyecto nuevo y lo deja abierto. */
export async function saveAsNew(name: string, subtitle = ''): Promise<void> {
  const snap = snapshot()
  const r = await saveProject(null, name, snap, subtitle)
  lastSaved = JSON.stringify(snap)
  useProject.setState({ current: { id: r.id, name: name.trim(), subtitle: subtitle.trim() || null, owner: null }, shared: null, status: 'saved', error: null, remoteAt: r.updated_at, savedAt: now(), conflict: null })
}

/**
 * El programa como recién abierto: cada proyecto arranca con todas las capas a la vista, los imanes
 * y las cotas prendidos, los paneles en su lugar de siempre, la vista del módulo con pallets y cajas,
 * y sin el plano calcado del proyecto anterior. Lo que es de la persona y no del proyecto (dónde
 * puso cada panel, sus piezas, sus módulos guardados) no se toca.
 */
export function resetWorkspace() {
  // lo que se cambió en el módulo de otro proyecto ya no se puede deshacer (también después de cargar lo nuevo)
  clearDesignerHistory(); window.setTimeout(clearDesignerHistory, 0)
  usePlan.getState().resetView()
  useDesigner.setState((s) => ({ showDimensions: true, view: 'iso', viewRequest: s.viewRequest + 1, pickedBeam: null, pickedBox: null, pickedFrame: false }))
  useCalco.getState().set(null)
  // los paneles: abiertos y cerrados como al empezar (el lugar donde los puso cada uno se respeta)
  useDock.getState().resetCollapsed()
  try { for (const k of ['sdc-modulo-sin-pallets', 'sdc-modulo-sin-cajas', 'sdc-modulo-sin-pesos', 'sdc-modulo-sin-nombres', 'sdc-legend']) localStorage.removeItem(k) } catch { /* sin memoria */ }
}

/** Deja todo en blanco (plano y rack) sin tocar ningún proyecto guardado. */
export function clearWork() {
  loading = true
  try { useDesigner.getState().reset(); usePlan.getState().resetAll(); resetWorkspace() } finally { loading = false }
  lastSaved = ''
  useProject.setState({ current: null, shared: null, status: 'saved', error: null, remoteAt: null, savedAt: null, conflict: null })
}

/* ------------------------------ Cada usuario con lo suyo ------------------------------ */

/**
 * Lo que se está armando vive en este navegador (para no perderlo si se corta internet o se cierra
 * la pestaña). Para que una cuenta nunca vea lo de otra en la misma computadora, lo de cada usuario
 * se guarda aparte: al salir (o si entra otro) se aparta, y al volver a entrar se le devuelve.
 */
const stashKey = (userId: string) => `sdc-trabajo-${userId}`
interface Stash { v: 1; plan: Plan; layout: typeof DEFAULT_LAYOUT; flowStep: string; config: RackConfiguration; current: ProjectState['current']; shared: ProjectState['shared']; remoteAt?: string | null; savedAt?: string | null; dirty?: boolean }

/** Deja todo en blanco, también las piezas propias (son de quien estaba). */
function clearAll() {
  clearWork()
  loading = true
  try { useDesigner.setState((s) => ({ config: { ...s.config, customProfiles: undefined } })) } finally { loading = false }
}

/** Aparta lo que hay en pantalla como trabajo de ese usuario. */
function stash(userId: string) {
  const p = usePlan.getState(), pr = useProject.getState()
  const data: Stash = { v: 1, plan: p.plan, layout: p.layout, flowStep: p.flowStep, config: useDesigner.getState().config, current: pr.current, shared: pr.shared, remoteAt: pr.remoteAt, savedAt: pr.savedAt, dirty: pr.status !== 'saved' }
  safe.setItem(stashKey(userId), JSON.stringify(data))
}

/** Devuelve lo que ese usuario había dejado en este navegador (si había algo). */
function unstash(userId: string) {
  let d: Stash | null = null
  try { d = JSON.parse(safe.getItem(stashKey(userId)) ?? 'null') as Stash | null } catch { d = null }
  if (!d || d.v !== 1 || !d.plan || !Array.isArray(d.plan.outline?.points)) return
  loading = true
  try {
    useDesigner.setState({ config: { ...DEFAULT_CONFIGURATION, ...d.config } })
    clearDesignerHistory()
    usePlan.setState({ plan: d.plan, layout: { ...DEFAULT_LAYOUT, ...d.layout }, past: [], future: [], selection: null, draft: [], tool: 'select', isolate: null, walk: null, piece: null,
      // (el paso "carga" ahora está dentro de Módulos)
      flowStep: d.flowStep === 'carga' ? 'rack' : (FLOW as readonly string[]).includes(d.flowStep) ? (d.flowStep as FlowStep) : 'deposito' })
    usePlan.getState().requestFit()
  } finally { loading = false }
  // lo que quedó sin guardar sigue sin guardar
  lastSaved = d.dirty ? '' : JSON.stringify(snapshot())
  useProject.setState({ current: d.current, shared: d.shared, status: d.dirty ? 'dirty' : 'saved', error: null, remoteAt: d.remoteAt ?? null, savedAt: d.savedAt ?? null, conflict: null })
}

/**
 * Al entrar: si lo que hay en pantalla es de otro usuario, se aparta y se trae lo de este. Si no se
 * sabe de quién es (quedó de antes de este cambio) y tiene abierto un proyecto que no es de este
 * usuario, se deja en blanco.
 */
export async function bindUser(userId: string): Promise<void> {
  const { owner, current } = useProject.getState()
  if (owner === userId) return
  if (owner) {
    stash(owner)
    clearAll()
    unstash(userId)
  } else if (safe.getItem(stashKey(userId))) {
    // la pantalla quedó en blanco al salir el anterior: vuelve lo que este usuario había dejado
    clearAll()
    unstash(userId)
  } else if (current) {
    try { await getProject(current.id) } catch (e) { if (e instanceof CloudError && e.code === 'no_existe') clearAll() }
  }
  useProject.setState({ owner: userId })
}

/** Al salir: lo de este usuario queda apartado para cuando vuelva, y la pantalla queda en blanco. */
export function leaveUser() {
  const { owner } = useProject.getState()
  if (owner) stash(owner)
  clearAll()
  useProject.setState({ owner: null })
}

/** Empieza un proyecto vacío con ese nombre (y, si se quiere, un segundo nombre). */
export async function startNew(name: string, subtitle = ''): Promise<void> {
  clearWork()
  await saveAsNew(name, subtitle)
}

/** Abre un proyecto (propio o de otro: se sigue en el mismo). Quien es de "solo ver" lo mira sin guardar. */
export async function openProject(id: string): Promise<void> {
  const p = await getProject(id)
  const other = useProject.getState().current?.id !== p.id
  if (!apply(p.data)) throw new CloudError('dato', 'Ese proyecto está dañado y no se puede abrir.')
  // otro proyecto: la vista arranca limpia (capas, paneles…), no como quedó en el anterior
  if (other) resetWorkspace()
  if (canEdit(useAuth.getState().user)) useProject.setState({ current: { id: p.id, name: p.name, subtitle: p.subtitle, owner: p.mine ? null : p.owner }, shared: null, status: 'saved', error: null, remoteAt: p.updated_at, savedAt: null, conflict: null })
  else useProject.setState({ current: null, shared: { name: p.name, owner: p.owner }, status: 'saved', error: null, remoteAt: null, conflict: null })
}

/** Abre con su código un proyecto que compartió otro: quien edita lo sigue en el mismo proyecto; quien sólo ve, lo mira. */
export async function openByCode(code: string): Promise<{ name: string; owner: string; mine: boolean }> {
  const p = await openShared(code)
  if (!apply(p.data)) throw new CloudError('dato', 'Ese proyecto está dañado y no se puede abrir.')
  resetWorkspace()
  if (canEdit(useAuth.getState().user)) useProject.setState({ current: { id: p.id, name: p.name, subtitle: p.subtitle, owner: p.mine ? null : p.owner }, shared: null, status: 'saved', error: null, remoteAt: p.updated_at, savedAt: null, conflict: null })
  else useProject.setState({ current: null, shared: { name: p.name, owner: p.owner }, status: 'saved', error: null, remoteAt: null, conflict: null })
  return { name: p.name, owner: p.owner, mine: p.mine }
}

export const closeProject = () => useProject.setState({ current: null, shared: null, status: 'saved', error: null, remoteAt: null, savedAt: null, conflict: null })

/** Con un proyecto abierto, cada cambio lo deja como "sin guardar" (se guarda con el botón o Ctrl+S). Va montado una sola vez. */
export function useUnsavedChanges() {
  useEffect(() => {
    const touch = () => {
      if (loading) return
      const { current, status } = useProject.getState()
      if (!current || !canEdit(useAuth.getState().user)) return
      if (status !== 'dirty') useProject.setState({ status: 'dirty' })
    }
    const a = usePlan.subscribe((s, prev) => { if (s.plan !== prev.plan || s.layout !== prev.layout) touch() })
    const b = useDesigner.subscribe((s, prev) => { if (s.config !== prev.config) touch() })
    // al cerrar la pestaña con cambios sin guardar, el navegador avisa
    const leave = (e: BeforeUnloadEvent) => { const st = useProject.getState().status; if (useProject.getState().current && (st === 'dirty' || st === 'saving')) e.preventDefault() }
    window.addEventListener('beforeunload', leave)
    // un proyecto abierto en otra sesión: lo que hay en pantalla es lo último guardado, salvo que haya quedado sin guardar
    if (useProject.getState().current && !lastSaved && useProject.getState().status === 'saved') lastSaved = JSON.stringify(snapshot())
    return () => { a(); b(); window.removeEventListener('beforeunload', leave) }
  }, [])
}
