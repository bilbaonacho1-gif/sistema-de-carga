/**
 * USUARIOS Y PROYECTOS EN EL SERVIDOR. El sistema corre entero en el navegador; lo único que vive
 * afuera son los usuarios (quién entra y con qué permiso) y los proyectos guardados de cada uno.
 * El servidor es una base de Supabase: se le habla por funciones (ver supabase/migrations), y cada
 * una revisa la ficha de la sesión antes de hacer nada. La clave de acá abajo es la pública (la que
 * va en el navegador): no da acceso a las tablas, sólo deja llamar a esas funciones.
 */
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { SharedTexture, TextureSource } from '../web/plan/textures'

/**
 * La sesión se guarda sólo mientras dura la pestaña (sessionStorage): al cerrar el navegador y volver a
 * entrar se pide el usuario y la contraseña de nuevo; recargar la página no la pierde. No rompe si el
 * guardado está bloqueado (modo privado, etc.).
 */
const sessionOnly = {
  getItem: (k: string) => { try { return sessionStorage.getItem(k) } catch { return null } },
  setItem: (k: string, v: string) => { try { sessionStorage.setItem(k, v) } catch { /* sin memoria */ } },
  removeItem: (k: string) => { try { sessionStorage.removeItem(k) } catch { /* sin memoria */ } },
}
// antes la sesión quedaba en el navegador para siempre: lo que haya quedado de eso se borra
try { localStorage.removeItem('sdc-sesion') } catch { /* sin memoria */ }

const API = 'https://yhqjvosqnyhgtpgfvcrt.supabase.co/rest/v1/rpc/'
const KEY = 'sb_publishable_CIyzhTcXxHmVOxzK9-IY2A_QuI3iEDv'

export type Role = 'viewer' | 'editor' | 'admin'
export interface User { id: string; username: string; full_name: string; role: Role; must_change: boolean }
export interface AdminUser {
  id: string; username: string; full_name: string; role: Role; status: 'pending' | 'active' | 'blocked'
  note: string | null; created_at: string; last_login: string | null; must_change: boolean; projects: number
}
export interface ProjectInfo {
  id: string; name: string; subtitle: string | null; comment: string | null
  /** De quién es (quien lo creó) y si es del usuario que está adentro. */
  owner_id: string; owner: string; owner_user: string; mine: boolean
  /** Quién lo guardó por última vez (si se sabe). */
  updated_by: string | null
  share_code: string | null; view_code: string | null; created_at: string; updated_at: string
}

export const ROLES: { id: Role; name: string; what: string }[] = [
  { id: 'viewer', name: 'Solo ver', what: 'Entra y abre proyectos que le comparten con un código. No guarda proyectos propios.' },
  { id: 'editor', name: 'Editar', what: 'Arma depósitos y guarda sus proyectos. Los puede compartir con un código.' },
  { id: 'admin', name: 'Administrador', what: 'Todo lo anterior y, además, maneja los usuarios: da acceso, cambia permisos, bloquea y elimina.' },
]
export const roleName = (r: Role) => ROLES.find((x) => x.id === r)?.name ?? r

/** Lo que contesta el servidor cuando algo no se puede, dicho para la persona. */
const MESSAGES: Record<string, string> = {
  credenciales: 'El usuario o la contraseña no coinciden.',
  espera: 'Demasiados intentos seguidos. Esperá unos minutos y probá de nuevo.',
  pendiente: 'Tu pedido de acceso todavía no fue aprobado. Avisale al administrador.',
  bloqueado: 'Tu usuario está bloqueado. Hablá con el administrador.',
  sesion: 'La sesión se cerró. Volvé a entrar.',
  permiso: 'Tu usuario no tiene permiso para hacer eso.',
  nombre: 'Escribí el nombre (entre 3 y 60 letras).',
  usuario: 'El usuario tiene que tener entre 3 y 30 letras o números (puede llevar punto, guion o espacio).',
  usuario_usado: 'Ese usuario ya existe. Elegí otro.',
  clave: 'La contraseña tiene que tener al menos 5 caracteres.',
  clave_actual: 'La contraseña actual no es esa.',
  clave_igual: 'La contraseña nueva tiene que ser distinta de la actual.',
  muchos_pedidos: 'Hay demasiados pedidos de acceso esperando. Avisale al administrador.',
  ultimo_admin: 'Tiene que quedar al menos un administrador activo.',
  vos_mismo: 'No te podés eliminar a vos mismo.',
  no_existe: 'Eso ya no existe (puede que lo hayan borrado).',
  codigo: 'Ese código no corresponde a ningún proyecto compartido.',
  link: 'Este link ya no está disponible. Pedile uno nuevo a quien te lo mandó.',
  muchos: 'Llegaste al máximo de proyectos guardados. Borrá alguno que no uses.',
  dato: 'El dato no es válido.',
  nombre_modulo: 'Escribí un nombre para el módulo.',
  imagen: 'Esa imagen no se pudo guardar. Probá con otra más liviana (JPG o PNG).',
  muchas_texturas: 'Hay demasiadas texturas guardadas. Sacá de la lista alguna que no usen.',
  muchos_modulos: 'Llegaste al máximo de módulos guardados. Borrá alguno que no uses.',
}
export class CloudError extends Error {
  code: string
  constructor(code: string, message?: string) { super(message ?? MESSAGES[code] ?? 'No se pudo hacer.'); this.code = code }
}
const NO_SERVER = 'No se pudo conectar con el servidor. Revisá internet y probá de nuevo.'

/** Llama a una función del servidor. Si contesta { ok: false }, tira el error con su mensaje. */
async function rpc<T extends object>(fn: string, args: Record<string, unknown>): Promise<T> {
  let res: Response
  try {
    res = await fetch(API + fn, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args) })
  } catch { throw new CloudError('red', NO_SERVER) }
  if (!res.ok) throw new CloudError('red', res.status >= 500 || res.status === 404 ? NO_SERVER : `El servidor contestó un error (${res.status}).`)
  const data = (await res.json()) as T & { ok?: boolean; error?: string }
  if (data?.ok === false) {
    // sesión vencida, o usuario bloqueado o eliminado mientras estaba adentro: se lo saca
    if (data.error === 'sesion' && useAuth.getState().token) useAuth.getState().drop()
    throw new CloudError(data.error ?? 'error')
  }
  return data
}

/* ------------------------------ Sesión ------------------------------ */

interface AuthState {
  token: string | null
  user: User | null
  /** checking: viendo si la sesión guardada sirve · out: sin sesión · in: adentro · offline: no se llegó al servidor */
  state: 'checking' | 'out' | 'in' | 'offline'
  /** Pedidos de acceso esperando (sólo lo ve el administrador). */
  pending: number
  /** Recién entró con usuario y contraseña (no es una recarga): se le pregunta con qué sigue. */
  fresh: boolean
  check(): Promise<void>
  login(user: string, pass: string): Promise<void>
  logout(): Promise<void>
  /** Saca la sesión de este navegador sin avisar al servidor (cuando ya no sirve). */
  drop(): void
}

export const useAuth = create<AuthState>()(persist((set, get) => ({
  token: null, user: null, state: 'checking', pending: 0, fresh: false,
  check: async () => {
    const token = get().token
    if (!token) { set({ state: 'out', user: null, pending: 0 }); return }
    try {
      const r = await rpc<{ user: User; pending: number }>('sdc_me', { p_token: token })
      set({ user: r.user, pending: r.pending, state: 'in' })
    } catch (e) {
      if (e instanceof CloudError && e.code === 'red') set({ state: get().user ? 'in' : 'offline' })
      // con 'sesion', rpc ya la sacó
    }
  },
  login: async (user, pass) => {
    const r = await rpc<{ token: string; user: User }>('sdc_login', { p_user: user, p_pass: pass })
    set({ token: r.token, user: r.user, state: 'in', pending: 0, fresh: true })
    void get().check()
  },
  logout: async () => {
    const token = get().token
    get().drop()
    if (token) try { await rpc('sdc_logout', { p_token: token }) } catch { /* ya está afuera igual */ }
  },
  drop: () => set({ token: null, user: null, state: 'out', pending: 0, fresh: false }),
}), { name: 'sdc-sesion', storage: createJSONStorage(() => sessionOnly), partialize: (s) => ({ token: s.token }) }))

const token = () => useAuth.getState().token ?? ''
export const canEdit = (u: User | null) => u?.role === 'editor' || u?.role === 'admin'

export const requestAccess = (name: string, user: string, pass: string, note: string) =>
  rpc('sdc_request_access', { p_name: name, p_user: user, p_pass: pass, p_note: note || null })

export async function changePassword(oldPass: string, newPass: string) {
  await rpc('sdc_change_password', { p_token: token(), p_old: oldPass, p_new: newPass })
  const u = useAuth.getState().user
  if (u) useAuth.setState({ user: { ...u, must_change: false } })
}

/* ------------------------------ Administración ------------------------------ */

export const adminUsers = async () => (await rpc<{ users: AdminUser[] }>('sdc_admin_users', { p_token: token() })).users
export const adminSet = (id: string, patch: { role?: Role; status?: 'active' | 'blocked' }) =>
  rpc('sdc_admin_set', { p_token: token(), p_id: id, p_role: patch.role ?? null, p_status: patch.status ?? null })
export const adminDelete = (id: string) => rpc('sdc_admin_delete', { p_token: token(), p_id: id })
export const adminPassword = (id: string, pass: string) => rpc('sdc_admin_password', { p_token: token(), p_id: id, p_new: pass })
export const adminCreate = (name: string, user: string, pass: string, role: Role) =>
  rpc('sdc_admin_create', { p_token: token(), p_name: name, p_user: user, p_pass: pass, p_role: role })

/* ------------------------------ Proyectos ------------------------------ */

export const listProjects = async () => (await rpc<{ projects: ProjectInfo[] }>('sdc_projects', { p_token: token() })).projects
export const getProject = async (id: string) =>
  (await rpc<{ project: { id: string; name: string; subtitle: string | null; comment: string | null; owner: string; mine: boolean; data: unknown; share_code: string | null; updated_at: string
    /** Quién lo guardó por última vez (si se sabe). */
    updated_by: string | null } }>('sdc_project_get', { p_token: token(), p_id: id })).project
export const saveProject = (id: string | null, name: string, data: unknown, subtitle?: string) =>
  rpc<{ id: string; updated_at: string }>('sdc_project_save', { p_token: token(), p_id: id, p_name: name, p_data: data, p_subtitle: subtitle ?? null })
/** Nombre, segundo nombre y comentario de un proyecto (de cualquiera: los proyectos son de todos). */
export const editProject = (id: string, info: { name: string; subtitle: string; comment: string }) =>
  rpc('sdc_project_edit', { p_token: token(), p_id: id, p_name: info.name, p_subtitle: info.subtitle, p_comment: info.comment })
export const deleteProject = (id: string) => rpc('sdc_project_delete', { p_token: token(), p_id: id })
export const shareProject = async (id: string, on: boolean) =>
  (await rpc<{ share_code: string | null }>('sdc_project_share', { p_token: token(), p_id: id, p_on: on })).share_code
export const openShared = async (code: string) =>
  (await rpc<{ project: { name: string; subtitle: string | null; data: unknown; updated_at: string; owner: string; mine: boolean; id: string } }>('sdc_project_shared', { p_token: token(), p_code: code })).project

/* ------------------------------ Módulos guardados ------------------------------ */

export interface SavedModuleInfo { id: string; name: string; data: unknown; updated_at: string }
/** Los módulos que el usuario guardó en su cuenta (para usarlos en cualquier proyecto). */
export const listModules = async () => (await rpc<{ modules: SavedModuleInfo[] }>('sdc_modules', { p_token: token() })).modules
/** Guarda un módulo en la cuenta. Con un nombre que ya estaba, lo reemplaza. */
export const saveModule = (name: string, data: unknown) => rpc<{ id: string }>('sdc_module_save', { p_token: token(), p_name: name, p_data: data })
export const deleteModule = (id: string) => rpc('sdc_module_delete', { p_token: token(), p_id: id })

/* ------------------------------ Texturas de pared y piso (de todos) ------------------------------ */

/** Las texturas que subieron todos, para las paredes y el piso del 3D (ver web/plan/textures). */
export const textureSource: TextureSource = {
  image: async (id) => (await rpc<{ image: string }>('sdc_texture', { p_id: id })).image,
  list: async () => (token() ? (await rpc<{ textures: SharedTexture[] }>('sdc_textures', { p_token: token() })).textures : []),
  save: async (name, image, thumb) => (await rpc<{ id: string }>('sdc_texture_save', { p_token: token(), p_name: name, p_image: image, p_thumb: thumb })).id,
  hide: (id) => rpc('sdc_texture_hide', { p_token: token(), p_id: id }),
  canEdit: () => canEdit(useAuth.getState().user),
}

/** Prende o apaga el link para el cliente de un proyecto (sólo mirar, sin usuario). Devuelve su código. */
export const clientLinkCode = async (id: string, on: boolean) =>
  (await rpc<{ view_code: string | null }>('sdc_project_client', { p_token: token(), p_id: id, p_on: on })).view_code
/** Lo que ve el cliente con su link: no hace falta usuario. */
export const viewProject = async (code: string) =>
  (await rpc<{ project: { name: string; data: unknown; updated_at: string } }>('sdc_view', { p_code: code })).project
export const clientLink = (code: string) => `${window.location.origin}${window.location.pathname}?ver=${code}`

/** Del texto pegado (un código suelto o un link entero) saca el código. */
export function codeFrom(text: string): string {
  const fromLink = /[?&]proyecto=([A-Za-z0-9]+)/.exec(text)?.[1]
  return (fromLink ?? text).replace(/[^A-Za-z0-9]/g, '').toUpperCase()
}
export const shareLink = (code: string) => `${window.location.origin}${window.location.pathname}?proyecto=${code}`
