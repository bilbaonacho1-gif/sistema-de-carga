/** Estado del editor del plano: el plano, la herramienta, la selección y el historial. */
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { FlyMode } from './fly'
import { emptyPlan, newId } from '../../shared/plan/edit'
import { PAINT_DEFAULTS } from '../../shared/plan/paint'
import { DEFAULT_LAYOUT, type LayoutOptions } from '../../shared/plan/layout'
import type { ObjectShape, PaintStyle, Plan, PlanPaint, PlanPoint, PlanSelection, SymbolKind, RackPlacement } from '../../shared/plan/types'
import type { BracePoint } from '../../shared/plan/braces'

/** Una pieza de un rack: los largueros de un nivel (plane = número de viga, de abajo hacia arriba) o las columnas. */
/** Persona parada en el depósito: posición en el plano (mm), hacia dónde mira y cuánto levanta la vista. */
export interface Walk { x: number; y: number; yaw: number; pitch: number }

export type RackPiece = { rack: string; kind: 'beam'; module: number; plane: number } | { rack: string; kind: 'upright'; frame: number }

/**
 * Guardado en el navegador. Mientras se arrastra algo el plano cambia en cada movimiento: se guarda
 * recién cuando se deja de mover (300 ms), así un depósito grande no traba el arrastre.
 */
const pending = new Map<string, ReturnType<typeof setTimeout>>()
const safeStorage = {
  getItem: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  setItem: (k: string, v: string) => {
    clearTimeout(pending.get(k))
    pending.set(k, setTimeout(() => { try { localStorage.setItem(k, v) } catch { /* sin memoria */ } }, 300))
  },
  removeItem: (k: string) => { try { localStorage.removeItem(k) } catch { /* sin memoria */ } },
}

/** Las solapas del sistema: el depósito, las piezas propias, los proyectos guardados y la administración de usuarios. */
export type Section = 'deposito' | 'piezas' | 'proyectos' | 'admin'

export type PlanTool = 'select' | 'outline' | 'column' | 'wall' | 'door' | 'puerta' | 'zone' | 'area' | 'aisle' | 'measure' | 'dim' | 'text' | 'symbol' | 'calibrate' | 'rackdraw' | 'rackpaste' | 'object' | 'brace' | 'paint'

/** Capas del plano que se pueden apagar (como en AutoCAD). */
export type PlanLayer = 'grilla' | 'calco' | 'paredes' | 'zonas' | 'areas' | 'pasillos' | 'racks' | 'numeros' | 'columnas' | 'tabiques' | 'portones' | 'textos' | 'simbolos' | 'pintura' | 'cotasPropias'

/** Pasos del cotizador de depósitos: primero el lugar, después el rack y su distribución. */
// (el pallet y la carga van dentro de Módulos: cada módulo tiene los suyos)
export const FLOW = ['deposito', 'rack', 'distribucion', 'arriostres', 'resumen'] as const
export type FlowStep = (typeof FLOW)[number]

/** El plano arranca vacío: el depósito se crea escribiendo sus medidas o dibujándolo. */
export const DEFAULT_PLAN = emptyPlan()

/** ¿Es el depósito de ejemplo con el que arrancaba antes (32 × 22 m, sin nada)? */
function isOldSample(p?: Plan): boolean {
  if (!p) return false
  const pts = p.outline?.points ?? []
  const sample = [[0, 0], [32_000, 0], [32_000, 22_000], [0, 22_000]]
  return pts.length === 4 && pts.every((q, i) => q.x === sample[i][0] && q.y === sample[i][1])
    && !p.columns?.length && !p.walls?.length && !p.doors?.length && !p.zones?.length && !p.racks && !p.rackAreas?.length && !p.aisles?.length
}
const HISTORY = 80

/**
 * Si cambian las zonas libres, las zonas de racks o los pasillos, los racks vuelven a ubicarse solos
 * (también si estaban movidos a mano): así nunca quedan racks en una zona libre o fuera de la zona
 * de racks. Ctrl+Z vuelve a como estaba.
 */
function withMarks(_prev: Plan, next: Plan): Plan {
  // Los racks armados a mano (módulo por módulo) ya no se pisan con el llenado automático al marcar
  // una zona o un pasillo: quedan donde están y, si alguno molesta, se avisa en la revisión.
  return next
}

/** Los tipos de cota del 3D del depósito, para elegir cuáles se ven. */
export type DimKind = 'paredes' | 'tabiques' | 'pasillos' | 'largo' | 'fondo' | 'alto' | 'libre' | 'propias'
export const DIM_KINDS: { id: DimKind; label: string }[] = [
  { id: 'paredes', label: 'Largo de las paredes' },
  { id: 'tabiques', label: 'Largo de los tabiques' },
  { id: 'pasillos', label: 'Pasillos entre filas' },
  { id: 'largo', label: 'Largo de cada rack' },
  { id: 'fondo', label: 'Fondo de cada rack' },
  { id: 'alto', label: 'Alto de cada rack' },
  { id: 'libre', label: 'Libre en las puntas' },
  { id: 'propias', label: 'Cotas puestas a mano' },
]

interface PlanState {
  plan: Plan
  past: Plan[]
  future: Plan[]
  tool: PlanTool
  /** Lo que pasó con el último toque de la herramienta Arriostre (se muestra arriba del plano). */
  braceNote: string | null
  /** Herramienta Arriostre: la primera punta ya elegida (falta tocar la otra). */
  bracePick: BracePoint | null
  setBracePick(p: BracePoint | null): void
  /** Aviso corto arriba del plano (por ejemplo, por qué no se pudo poner un rack). Se borra solo. */
  notice: string | null
  setNotice(n: string | null): void
  setBraceNote(n: string | null): void
  selection: PlanSelection
  /** Puntos del contorno o de la pared que se está dibujando. */
  draft: PlanPoint[]
  snap: boolean
  /** Cada cuánto se acomoda lo que se dibuja o se arrastra (mm): 1 m por defecto. */
  snapStep: number
  /** Cotas del plano (como en AutoCAD) a la vista. */
  showCotas: boolean
  /** Tamaño de las cotas y los números de fila en el 3D (1 = el de siempre). */
  dimScale: number
  /** En el 3D, todas las cotas de los racks: largo, alto y fondo de cada fila y lo libre en cada punta. */
  allDims: boolean
  /** Qué cotas se ven en el 3D (cada tipo se prende y apaga por separado). Lo que no está, se ve. */
  dimKinds: Partial<Record<DimKind, boolean>>
  setDimKind(k: DimKind, v: boolean): void
  /** Los carteles de peso de cada pallet en el 3D del depósito. */
  showWeights: boolean
  setShowWeights(v: boolean): void
  /** El nombre de cada pallet en el 3D del depósito (aparte del peso). */
  showNotes: boolean
  setShowNotes(v: boolean): void
  setAllDims(v: boolean): void
  setDimScale(v: number): void
  view3d: boolean
  /** Qué se está editando en el cotizador: el rack o el plano del depósito. */
  workspace: 'rack' | 'deposito'
  /** Paso actual del cotizador de depósitos. */
  flowStep: FlowStep
  /** Opciones de la distribución automática (pasillos, orientación…). */
  layout: LayoutOptions
  /** Cambio con historial (deshacer vuelve a como estaba antes). */
  commit(fn: (p: Plan) => Plan): void
  /** Guarda una copia antes de empezar a arrastrar… */
  begin(): void
  /** …y los cambios del arrastre no suman pasos al historial. */
  live(fn: (p: Plan) => Plan): void
  undo(): void
  redo(): void
  setTool(t: PlanTool): void
  select(s: PlanSelection): void
  setDraft(d: PlanPoint[]): void
  setSnap(v: boolean): void
  setSnapStep(v: number): void
  /** Imán a objetos: el clic se pega a esquinas, puntas, medios y centros. */
  osnap: boolean
  setOsnap(v: boolean): void
  /** Capas apagadas. */
  hidden: Partial<Record<PlanLayer, boolean>>
  toggleLayer(l: PlanLayer): void
  /** Entre varios racks elegidos, el que se está editando (se marca en el plano). */
  focusRack: string | null
  setFocusRack(id: string | null): void
  /** "Ver solo este": racks que se miran aislados (los demás quedan apagados). */
  isolate: string[] | null
  setIsolate(ids: string[] | null): void
  /**
   * Vista "a pie" en el 3D (como el muñequito de un mapa): dónde está parada la persona (mm del
   * plano) y hacia dónde mira (radianes). null = vista normal desde arriba.
   */
  walk: Walk | null
  setWalk(w: Walk | null): void
  /** Sacando fotos del 3D: sin grilla, sin cotas, sin carteles de aviso ni nada elegido (no se guarda). */
  photo: boolean
  setPhoto(v: boolean): void
  /** Modo foto: se esconde toda la interfaz y el 3D queda limpio para navegar y sacar capturas. */
  photoMode: boolean
  setPhotoMode(v: boolean): void
  /** En modo foto, lo que se suma a gusto: la grilla del fondo y las medidas (arrancan apagadas). */
  photoGrid: boolean
  photoDims: boolean
  setPhotoGrid(v: boolean): void
  setPhotoDims(v: boolean): void
  /** Camina `move` mm hacia donde mira y gira `turn` radianes. */
  /** Caminar `move` mm hacia donde se mira, girar `turn` rad y dar `side` mm de costado (a la derecha). */
  walkBy(move: number, turn: number, side?: number): void
  /** Cómo se vuela en el 3D: con la mira o con flechas (queda guardado en cada compu). */
  flyMode: FlyMode
  setFlyMode(m: FlyMode): void
  /** En el 3D, edición bloqueada: se puede mover la vista, pero nada se elige ni se mueve (así no se corre algo sin querer). */
  lock3d: boolean
  setLock3d(v: boolean): void
  /** Sólo mirar (el link para el cliente): se puede mover la vista, pero nada se elige, se mueve ni se cambia. */
  viewOnly: boolean
  setViewOnly(v: boolean): void
  /** Objeto propio que se está poniendo en el depósito (se pone uno con cada clic). */
  placeObject: (ObjectShape & { id?: string }) | null
  setPlaceObject(o: (ObjectShape & { id?: string }) | null): void
  /** Racks copiados (Ctrl+C o "Copiar"), listos para pegar donde se toque el plano. */
  clipRacks: RackPlacement[] | null
  setClipRacks(r: RackPlacement[] | null): void
  /** Sección a la vista: el depósito (plano y racks) o el taller de piezas propias. */
  section: Section
  setSection(s: Section): void
  /** Pieza de metal tocada en el 3D (de un rack visto solo): una viga (plano de carga) o las columnas. */
  piece: RackPiece | null
  setPiece(p: RackPiece | null): void
  /** Símbolo que pone la herramienta Símbolos. */
  symbolKind: SymbolKind
  /** Pintura de piso: cómo va la línea que se dibuja (color, ancho, llena o punteada). */
  paintStyle: PaintStyle
  setPaintStyle(s: Partial<PaintStyle>): void
  /** Termina la línea que se está pintando y la deja elegida, con su panel abierto. */
  finishPaint(closed?: boolean): void
  /** Dibujar fila de racks: simple o doble (espalda con espalda). */
  rackDrawPair: boolean
  /** El módulo del proyecto (A, B, C…) con el que se ponen los racks nuevos. null = el primero. */
  rackType: string | null
  setRackType(id: string | null): void
  /** Marcando un sector para un módulo: la zona de racks que se dibuje nace con ese módulo. */
  areaType: string | null
  /** Pasa a marcar en el plano el sector donde va ese módulo. */
  markArea(type: string): void
  setRackDrawPair(v: boolean): void
  setSymbolKind(k: SymbolKind): void
  /** Modo "elegir varios": tocar un rack lo suma a la selección (como Shift + clic). */
  multi: boolean
  setMulti(v: boolean): void
  setShowCotas(v: boolean): void
  setView3d(v: boolean): void
  setWorkspace(w: 'rack' | 'deposito'): void
  setFlowStep(s: FlowStep): void
  setLayout(patch: Partial<LayoutOptions>): void
  /** Pedido de volver a encuadrar el plano (por ejemplo, al crear el depósito desde el ayudante). */
  fitTick: number
  requestFit(): void
  /** Vuelve a empezar: depósito inicial, primer paso y opciones de fábrica. */
  resetAll(): void
  /** Deja la vista como recién abierta: todas las capas a la vista, imanes y cotas prendidos, sin nada elegido ni aislado. No toca el plano. */
  resetView(): void
}

export const usePlan = create<PlanState>()(
  persist(
    (set) => ({
      plan: DEFAULT_PLAN,
      past: [],
      future: [],
      braceNote: null,
      setBraceNote: (braceNote) => set({ braceNote }),
      bracePick: null,
      setBracePick: (bracePick) => set({ bracePick }),
      notice: null,
      setNotice: (notice) => set({ notice }),
      tool: 'select',
      selection: null,
      draft: [],
      snap: true,
      snapStep: 1000,
      showCotas: true,
      dimScale: 1,
      allDims: false,
      showWeights: true,
      setShowWeights: (showWeights) => set({ showWeights }),
      showNotes: true,
      setShowNotes: (showNotes) => set({ showNotes }),
      setAllDims: (allDims) => set(allDims ? { allDims, showCotas: true } : { allDims }),
      dimKinds: {},
      setDimKind: (k, v) => set((s) => ({ dimKinds: { ...s.dimKinds, [k]: v }, ...(v ? { showCotas: true } : {}) })),
      setDimScale: (dimScale) => set({ dimScale }),
      view3d: false,
      workspace: 'rack',
      flowStep: 'deposito',
      layout: DEFAULT_LAYOUT,
      // mirando solamente (viewOnly), nada de esto hace efecto: ni cambios, ni elegir, ni herramientas
      commit: (fn) => set((s) => (s.viewOnly ? s : { plan: withMarks(s.plan, fn(s.plan)), past: [...s.past, s.plan].slice(-HISTORY), future: [] })),
      begin: () => set((s) => (s.viewOnly ? s : { past: [...s.past, s.plan].slice(-HISTORY), future: [] })),
      live: (fn) => set((s) => (s.viewOnly ? s : { plan: withMarks(s.plan, fn(s.plan)) })),
      undo: () => set((s) => {
        // pintando el piso: primero se saca el último punto
        if (s.tool === 'paint' && s.draft.length) return { draft: s.draft.slice(0, -1) }
        const prev = s.viewOnly ? undefined : s.past[s.past.length - 1]
        return prev ? { plan: prev, past: s.past.slice(0, -1), future: [s.plan, ...s.future], selection: null } : s
      }),
      redo: () => set((s) => {
        const next = s.viewOnly ? undefined : s.future[0]
        return next ? { plan: next, future: s.future.slice(1), past: [...s.past, s.plan], selection: null } : s
      }),
      setTool: (tool) => set((s) => (s.viewOnly ? s : { tool, draft: [], selection: null, areaType: null, bracePick: null, braceNote: null })),
      // la pieza elegida (una viga, una columna) sólo queda si sigue elegido su rack
      select: (selection) => set((s) => (s.viewOnly ? s : { selection, piece: s.piece && selection?.kind === 'rack' && selection.id === s.piece.rack ? s.piece : null })),
      setDraft: (draft) => set({ draft }),
      setSnap: (snap) => set({ snap }),
      setSnapStep: (snapStep) => set({ snapStep }),
      osnap: true,
      setOsnap: (osnap) => set({ osnap }),
      hidden: {},
      toggleLayer: (l) => set((s) => ({ hidden: { ...s.hidden, [l]: !s.hidden[l] } })),
      focusRack: null,
      setFocusRack: (focusRack) => set({ focusRack }),
      isolate: null,
      setIsolate: (isolate) => set((s) => ({ isolate, piece: isolate ? s.piece : null })),
      piece: null,
      setPiece: (piece) => set({ piece }),
      section: 'deposito',
      setSection: (section) => set({ section }),
      flyMode: 'mira',
      setFlyMode: (flyMode) => set({ flyMode }),
      lock3d: true,
      setLock3d: (lock3d) => set({ lock3d, notice: null }),
      viewOnly: false,
      setViewOnly: (viewOnly) => set(viewOnly ? { viewOnly, selection: null, tool: 'select', draft: [], lock3d: true, isolate: null, piece: null } : { viewOnly }),
      placeObject: null,
      setPlaceObject: (placeObject) => set((s) => (s.viewOnly ? s : { placeObject, tool: placeObject ? 'object' : 'select', draft: [] })),
      clipRacks: null,
      setClipRacks: (clipRacks) => set({ clipRacks }),
      walk: null,
      setWalk: (walk) => set({ walk }),
      photo: false,
      setPhoto: (photo) => set({ photo }),
      photoMode: false,
      setPhotoMode: (photoMode) => set({ photoMode, photo: photoMode, selection: null, piece: null, photoGrid: false, photoDims: false }),
      photoGrid: false,
      photoDims: false,
      setPhotoGrid: (photoGrid) => set({ photoGrid }),
      setPhotoDims: (photoDims) => set({ photoDims }),
      walkBy: (move, turn, side = 0) => set((s) => {
        if (!s.walk) return s
        const yaw = s.walk.yaw + turn
        // adelante es hacia donde se mira; de costado, perpendicular (a la derecha de la mirada)
        const fx = -Math.sin(yaw), fy = -Math.cos(yaw)
        return { walk: { ...s.walk, yaw, x: Math.round(s.walk.x + fx * move - fy * side), y: Math.round(s.walk.y + fy * move + fx * side) } }
      }),
      symbolKind: 'matafuego',
      paintStyle: PAINT_DEFAULTS,
      setPaintStyle: (p) => set((s) => ({ paintStyle: { ...s.paintStyle, ...p } })),
      finishPaint: (closed) => set((s) => {
        if (s.viewOnly || s.tool !== 'paint') return s
        if (s.draft.length < 2) return { draft: [] }
        const id = newId('i')
        const line: PlanPaint = { ...s.paintStyle, id, points: s.draft, ...(closed && s.draft.length > 2 ? { closed: true } : {}) }
        return { plan: { ...s.plan, paints: [...(s.plan.paints ?? []), line] }, past: [...s.past, s.plan].slice(-HISTORY), future: [], draft: [], tool: 'select', selection: { kind: 'paint', id } }
      }),
      rackDrawPair: true,
      rackType: null,
      setRackType: (rackType) => set({ rackType }),
      areaType: null,
      markArea: (areaType) => set((s) => (s.viewOnly ? s : { tool: 'area', draft: [], selection: null, areaType })),
      setRackDrawPair: (rackDrawPair) => set({ rackDrawPair }),
      setSymbolKind: (symbolKind) => set({ symbolKind, tool: 'symbol', draft: [] }),
      multi: false,
      setMulti: (multi) => set({ multi }),
      setShowCotas: (showCotas) => set({ showCotas }),
      setView3d: (view3d) => set({ view3d }),
      setWorkspace: (workspace) => set({ workspace }),
      setFlowStep: (flowStep) => set({ flowStep }),
      setLayout: (patch) => set((s) => ({ layout: { ...s.layout, ...patch } })),
      fitTick: 0,
      requestFit: () => set((s) => ({ fitTick: s.fitTick + 1 })),
      resetAll: () => set({ plan: DEFAULT_PLAN, past: [], future: [], selection: null, draft: [], tool: 'select', flowStep: 'deposito', layout: DEFAULT_LAYOUT, view3d: false }),
      resetView: () => set((s) => ({
        hidden: {}, showCotas: true, dimScale: 1, snap: true, snapStep: 1000, osnap: true, lock3d: true, view3d: false,
        tool: 'select', selection: null, draft: [], isolate: null, walk: null, piece: null, focusRack: null, multi: false,
        rackType: null, areaType: null, rackDrawPair: true, placeObject: null, clipRacks: null, braceNote: null, bracePick: null, notice: null,
        fitTick: s.fitTick + 1,
      })),
    }),
    {
      name: 'sdc-plan',
      version: 3,
      // v2: el plano arranca vacío; si quedó guardado el depósito de ejemplo sin tocar, se vacía
      migrate: (persisted, version) => {
        const p = (persisted ?? {}) as Partial<PlanState>
        let out = version < 2 && isOldSample(p.plan) ? { ...p, plan: emptyPlan() } : p
        // v3: el pasillo de cabecera pasa a 3 m por defecto (era 1,5 m)
        if (version < 3 && out.layout?.endGap === 1500) out = { ...out, layout: { ...out.layout, endGap: 3000 } }
        return out as PlanState
      },
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => ({ plan: s.plan, lock3d: s.lock3d, flyMode: s.flyMode, paintStyle: s.paintStyle, snap: s.snap, snapStep: s.snapStep, osnap: s.osnap, hidden: s.hidden, showCotas: s.showCotas, dimScale: s.dimScale, allDims: s.allDims, dimKinds: s.dimKinds, showWeights: s.showWeights, showNotes: s.showNotes, workspace: s.workspace, view3d: s.view3d, flowStep: s.flowStep, layout: s.layout }),
      // estados guardados antes de la distribución no tienen estas opciones
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<PlanState>
        // el paso "Accesorios" ahora es parte del paso "Rack"
        const flowStep = p.flowStep && (FLOW as readonly string[]).includes(p.flowStep) ? p.flowStep : p.flowStep ? 'rack' : current.flowStep
        return { ...current, ...p, flowStep, layout: { ...DEFAULT_LAYOUT, ...p.layout } }
      },
    },
  ),
)
