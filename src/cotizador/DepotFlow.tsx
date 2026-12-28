/**
 * COTIZADOR DE DEPÓSITOS, paso a paso:
 *   1 Depósito → 2 Rack (el módulo inicial y sus accesorios) → 3 Carga → 4 Distribución → 5 Resumen
 * Primero se dibuja el lugar; el rack es el módulo que se repite; la distribución calcula
 * cuántos racks entran en ESE depósito (filas, pasillos, columnas y zonas) y todo lo demás
 * (materiales, presupuesto) sale del depósito completo.
 */
import { FrameKindFields } from '../web/pages/designer/FrameKindFields'
import { BeamSelect } from '../web/pages/designer/BeamOptions'
import { useDesignerHistory } from '../web/pages/designer/designerHistory'
import { BraceEditor } from '../web/plan/BraceEditor'
import { loadTopOf } from '../shared/plan/braces'
import { AlertTriangle, BookmarkPlus, Check, Eye, LayoutGrid, Lock, Printer, Save, ChevronLeft, ClipboardPaste, ChevronRight, Download, Lightbulb, Mail, Phone, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { buildDepot, depotProducts, moduleSize, placeCounts, placeRows, rowsTitle, type Depot } from '../shared/plan/depot'
import { planArea } from '../shared/plan/geometry'
import { placementRect } from '../shared/plan/layout'
import { addRack, freezeRacks, rackSelection, moduleTypeAt } from '../shared/plan/racks'
import { calculateRackStructure } from '../shared/rack/calculateRackStructure'
import { beamCapacityForSpan } from '../shared/rack/rules'
import { diagonalLength, horizontalLength } from '../shared/rack/bracingPlan'
import { CONTACT, DEFAULT_CONFIGURATION, DESIGN_RULES, OFFICIAL_REFERENCE } from '../shared/rack/technicalSpecs'
import { moduleKits } from '../shared/rack/kits'
import { activeModuleId, addModule, addProduct, asProduct, productOf, type RackProduct, addSavedModule, defaultModuleId, MAX_MODULES, moduleColor, moduleList, packModule, readSavedModule, removeModule, renameModule, selectModule, beamLevelsOf, levelsLabel, productName } from '../shared/rack/modules'
import { SHELVING, shelfAisle } from '../shared/rack/shelving'
import { typeOf } from '../shared/plan/racks'
import { beamName, PIECE_LIMITS as P, profilesOf, uprightName, isAutoUprightName } from '../shared/rack/profiles'
import type { BeamProfile, FrameParts, RackStructure, UprightProfile } from '../shared/rack/types'
import { NumberStepper, Switch } from '../web/components/fields'
import { Button, Field, Input, KeyValue, Segmented, Select } from '../web/components/ui'
import { fmt, plural } from '../web/lib/format'
import { AccessoriesStep, AccGroup, BeamHeights, LoadStep, MaterialsList, downloadMaterials } from '../web/pages/designer/CotizadorPanel'
import { Viewport, Warnings } from '../web/pages/designer/CotizadorView'
import { useDesigner } from '../web/pages/designer/designerStore'
import { PaintTool } from '../web/plan/PaintFields'
import { ZoneList } from '../web/plan/ZoneFields'
import { FillOptionsDialog } from '../web/plan/FillOptions'
import { dropModule, PRODUCTS } from '../shared/plan/zoneParts'
import { MarkTools, PlanDepotData, PlanToolbar, Selection } from '../web/plan/PlanPanel'
import { ColumnResizer, DockPanel, DropZones, useDock, useDockLayout } from '../web/components/dock'
import { CalcoPanel, ChecksPanel, ExportPanel, LayersPanel } from '../web/plan/PlanModules'
import { planChecks } from '../shared/plan/checks'
import { FLOW, usePlan, type FlowStep } from '../web/plan/planStore'
import { MultiRackEditor, PlanStage, RackEditor } from '../web/plan/PlanWorkspace'
import { BraceStep } from '../web/plan/BraceStep'
import type { PlanRackLayer } from '../web/plan/PlanEditor'
import { StartProjectContext } from '../web/plan/startContext'
import { useToast } from '../web/components/overlays'
import { canEdit, clientLink, clientLinkCode, CloudError, deleteModule, listModules, saveModule, useAuth, type SavedModuleInfo } from './cloud'
import { requestSave, resetWorkspace, saveAsNew, saveNow, useProject } from './projects'
import { useSaveWithFeedback } from './SaveDialogs'
import { depotBreakdown } from '../shared/plan/breakdown'
import { downloadReportCsv, openReport } from './report'
import { metros, metrosNum } from '../shared/units'

const L = DESIGN_RULES.limits
const mm = metros
const kg = (n: number) => `${fmt(n)} kg`
/** El largo de la rienda de cada tramo del pórtico (uno solo si los dos miden lo mismo). */
const lengthsOf = (bays: number[], len: (depth: number) => number) => [...new Set(bays.map(len))].join(' y ')

const META: Record<FlowStep, { title: string; short: string; help: string }> = {
  deposito: { title: 'Tu depósito', short: 'Depósito', help: 'Dibujá el lugar: contorno, columnas, portones y las zonas donde no van racks. Si ya sabés dónde van los racks y los pasillos, marcalos con "Zona de racks" y "Pasillo". Todo lo demás se calcula a partir de este plano.' },
  rack: { title: 'Los productos', short: 'Productos', help: 'Acá elegís qué producto armar (por ahora, rack selectivo; los que tienen candado vienen después) y creás sus módulos (A, B, C…), cada uno con sus medidas, sus vigas, sus pórticos, sus perfiles, su pallet y su carga (cada nivel puede llevar la suya). Quedan guardados en el proyecto. Después, en Distribución, elegís cuál va en cada lugar y los copiás.' },
  distribucion: { title: 'Cuántos racks entran', short: 'Distribución', help: 'Primero marcá la zona de racks: los racks sólo se ubican adentro de una. Después armalos desde un módulo inicial (lo ponés, le sumás módulos, lo copiás y pegás) o dejá que el sistema llene la zona solo.' },
  arriostres: { title: 'Arriostres superiores', short: 'Arriostres', help: 'Los arriostres van arriba de todo: una columna de rack acostada, de la columna de un pórtico a la del rack de enfrente (o a una columna del edificio, o a la pared). El programa marca los puntos donde pueden apoyar: tocá uno y después el otro. También se reparten solos, uno cada tantos pórticos, y cada uno se edita desde la lista.' },
  resumen: { title: 'Resumen y materiales', short: 'Resumen', help: 'El depósito completo: racks, posiciones y todas las piezas. Acá se baja la lista de materiales; el plano sale del panel "Exportar".' },
}

/** El depósito calculado con la configuración actual (lo usan el panel, el visor y el presupuesto). */
export function useDepot(): { depot: Depot; preview: RackStructure } {
  const plan = usePlan((s) => s.plan)
  const layout = usePlan((s) => s.layout)
  const config = useDesigner((s) => s.config)
  const depot = useMemo(() => buildDepot(plan, config, layout), [plan, config, layout])
  // vista previa del rack: el módulo inicial (un solo módulo, con sus dos pórticos) con las medidas elegidas
  const preview = useMemo(() => {
    const { sample } = moduleSize(config)
    return calculateRackStructure({
      ...sample.config, sections: [], positions: sample.palletsPerModule * sample.storageLevels,
      layout: { ...sample.config.layout, rows: 1, backToBack: false },
    })
  }, [config])
  return { depot, preview }
}

/** El ancho de la ventana y dónde termina (px desde arriba) la barra del plano: con más botones o menos ancho pasa a dos renglones. */
function useStageBar(inPlan: boolean): { width: number; bottom: number } {
  const [bottom, setBottom] = useState(0)
  const [width, setWidth] = useState(() => (typeof window === 'undefined' ? 1366 : window.innerWidth))
  useEffect(() => {
    const bar = document.querySelector('.plan-stage__bar')
    if (!bar) return
    const measure = () => { setBottom(Math.round(bar.getBoundingClientRect().bottom)); setWidth(window.innerWidth) }
    const seen = new ResizeObserver(measure)
    seen.observe(bar)
    window.addEventListener('resize', measure)
    return () => { seen.disconnect(); window.removeEventListener('resize', measure) }
  }, [inPlan])
  return { width, bottom }
}

export function DepotFlow() {
  const { flowStep } = usePlan()
  // al cambiar de paso se vuelven a ver todos los racks
  useEffect(() => {
    const st = usePlan.getState()
    st.setIsolate(null)
    // en el paso Arriostres la herramienta ya está prendida; al salir, se apaga
    if (flowStep === 'arriostres') st.setTool('brace'); else if (st.tool === 'brace') st.setTool('select')
    // cada paso arranca con sus paneles desde arriba
    for (const col of document.querySelectorAll('.dock-col__scroll')) col.scrollTo({ top: 0 })
  }, [flowStep])
  const { depot, preview } = useDepot()
  const plan = usePlan((s) => s.plan)
  const config = useDesigner((s) => s.config)
  const { size } = useMemo(() => moduleSize(config), [config])
  // los racks se ven en el plano desde el primer paso (mientras se dibuja el depósito ya se ve cuántos entran)
  const showRacks = flowStep !== 'rack'
  const rackView = flowStep === 'rack'
  const tops = useMemo(() => Object.fromEntries(depot.racks.map((r) => [r.placement.id, loadTopOf(r)])), [depot.racks])
  const rackLayer = showRacks ? { racks: depot.layout.placements, size, issues: depot.issues, tops, config } : undefined
  // lo que se está editando en el plano va arriba de todo en el panel (en lugar de la ayuda del paso)
  const selection = usePlan((s) => s.selection)
  const editing = !rackView && !!selection && ((selection.kind !== 'rack' && selection.kind !== 'racks') || !!rackLayer)
  // pintando el piso: el mismo panel trae el color, el ancho y el punteado de lo que se dibuja
  const painting = usePlan((s) => s.tool === 'paint') && !rackView
  const defaults = { height: config.height, levels: config.levels, config }
  // al tocar algo en el plano, su panel "Editando" sube a la vista (en pantallas bajas quedaba escondido abajo)
  const selKey = painting ? 'pintura' : !editing || !selection ? '' : `${selection.kind}:${'id' in selection ? selection.id : 'ids' in selection ? selection.ids.join() : 'items' in selection ? selection.items.map((i) => i.id).join() : 'index' in selection ? selection.index : ''}`
  useEffect(() => {
    if (!selKey) return
    // lo que se toca en el plano siempre se ve: su panel se abre
    useDock.getState().set('editar', { collapsed: false })
    const t = requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>('[data-dock-id="editar"]'), col = el?.closest<HTMLElement>('.dock-col__scroll')
      if (!el || !col) return
      const top = el.getBoundingClientRect().top - col.getBoundingClientRect().top + col.scrollTop - 6
      col.scrollTo({ top, behavior: 'smooth' })
    })
    return () => cancelAnimationFrame(t)
  }, [selKey])
  const area = planArea(plan.outline)
  // revisión del plano (sólo con racks a la vista se revisan los racks)
  const layoutOpts = usePlan((s) => s.layout)
  const checks = useMemo(() => planChecks(plan, {
    racks: showRacks ? depot.racks.map((r) => ({ placement: r.placement, height: r.structure.config.height, byHand: !!r.structure.shelving })) : [],
    issues: showRacks ? depot.issues : {},
    aisle: layoutOpts.aisle,
  }), [plan, depot, showRacks, layoutOpts.aisle])
  // datos del rótulo de la lámina
  const sheet = {
    title: `Plano de depósito · ${depotProducts(depot)}`,
    rows: [
      ['Fecha', new Date().toLocaleDateString('es-AR')],
      ['Superficie', `${fmt(Math.round(area))} m²`],
      ...placeRows(depot.racks).map(([k, n]) => [k, fmt(n)]),
      [rowsTitle(depot.racks), fmt(depot.layout.rows)],
      ['Módulos', fmt(depot.layout.modules)],
      [depot.sample.shelving ? 'Estantería' : 'Rack', `${metrosNum(depot.sample.config.width)} × ${metrosNum(depot.sample.config.depth)} × ${metros(depot.sample.config.height)}`],
      ['Capacidad estimada', kg(depot.capacity)],
      ['Pasillos', metros(layoutOpts.aisle)],
    ] as [string, string][],
    note: 'Simulación de referencia: no reemplaza el cálculo estructural. Medidas en metros.',
  }
  // módulos del panel en este paso (como en Photoshop: cada uno se achica o se saca por separado)
  // al empezar sin proyecto abierto, la tarjeta de inicio pide también el nombre: se crea y queda guardado
  const toast = useToast()
  const user = useAuth((s) => s.user)
  const noProject = useProject((s) => !s.current && !s.shared)
  const [projectName, setProjectName] = useState('')
  const startProject = useMemo(() => (canEdit(user) && noProject ? {
    name: projectName, setName: setProjectName,
    onStart: () => {
      const name = projectName.trim()
      setProjectName('')
      // proyecto nuevo: el módulo arranca con las medidas estándar (2,30 m de viga, 1 m de fondo…), no con las
      // que habían quedado en este navegador de otro trabajo. Si se armó recién, antes de crear el proyecto, se respeta.
      if (!useDesignerHistory.getState().undo) useDesigner.getState().reset()
      // y la vista arranca limpia (capas, imanes…), no como quedó en el anterior
      resetWorkspace()
      saveAsNew(name).then(() => toast.ok(`Proyecto "${name}" creado. Los cambios se guardan solos.`))
        .catch((e) => toast.error(`${e instanceof CloudError ? e.message : 'No se pudo crear el proyecto.'} Podés guardarlo después con el botón Guardar.`))
    },
    openSaved: () => usePlan.getState().setSection('proyectos'),
  } : null), [user, noProject, projectName, toast])
  const modules = MODULES[flowStep]
  const panelsMoved = useDock((st) => Object.values(st.panels).some((x) => x.place !== undefined))
  const defs: { id: string; title: string; collapsed?: boolean; body: React.ReactNode }[] = [
    { id: 'pasos', title: `Paso ${FLOW.indexOf(flowStep) + 1} · ${META[flowStep].title}`, body: <>
      <Steps />
      {/* sólo si se movió o se achicó algún panel */}
      {panelsMoved && <button type="button" className="link-btn dock-reset" onClick={() => useDock.getState().reset()}>Volver a ordenar los paneles</button>}
    </> },
    ...(painting ? [{ id: 'editar', title: 'Pintura de piso', body: <PaintTool /> }] : editing ? [{ id: 'editar', title: 'Editando', body: selection?.kind === 'rack' && rackLayer ? <RackEditor rackLayer={rackLayer} defaults={defaults} />
      : selection?.kind === 'racks' && rackLayer ? <MultiRackEditor rackLayer={rackLayer} defaults={defaults} />
      : selection?.kind === 'brace' && rackLayer ? <BraceEditor key={selection.id} id={selection.id} rackLayer={rackLayer} racks={depot.racks} /> : <Selection racks={rackLayer?.racks} /> }] : []),
    ...modules.map((m) => ({ ...m, body: <>
      {m.id === 'herramientas' && <div className="plan-panel"><PlanToolbar showSelection={false} /></div>}
      {m.id === 'deposito-datos' && <div className="plan-panel"><PlanDepotData /></div>}
      {m.id === 'marcar' && <MarkTools />}
      {m.id === 'capas' && <LayersPanel />}
      {m.id === 'calco' && <CalcoPanel />}
      {m.id === 'revision' && <ChecksPanel checks={checks} />}
      {m.id === 'exportar' && <ExportPanel racks={showRacks ? depot.layout.placements : []} size={size} sheet={sheet} />}
      {m.id === 'carga' && <>
        <LoadNote />
        <LoadStep s={preview} />
      </>}
      {m.id === 'accesorios' && <>
        <AccessoriesNote />
        <AccessoriesStep s={depot.sample} counts={depot.counts} multiRow={depot.layout.rows > 1} closed />
      </>}
      {m.id === 'paso' && <>
        <StepBody step={flowStep} depot={depot} preview={preview} rackLayer={rackLayer} />
        {rackView && <Warnings warnings={preview.warnings.filter((w) => w.code !== 'free-positions')} />}
        {flowStep === 'resumen' && <>
          <p className="disclaimer">Simulación de referencia: no reemplaza el cálculo estructural. Toda configuración la valida el departamento técnico.</p>
          <div className="cz-contact">
            <strong>{CONTACT.company}</strong>
            <a href={`tel:${CONTACT.phone.replace(/\D/g, '')}`}><Phone size={14} aria-hidden /> {CONTACT.phone}</a>
            <a href={`mailto:${CONTACT.email}`}><Mail size={14} aria-hidden /> {CONTACT.email}</a>
            <span>{CONTACT.address}</span>
          </div>
        </>}
      </>}
    </> })),
  ]
  // como en Adobe: cada módulo va en la columna de la izquierda, en la de la derecha o suelto
  // "Editando" (lo que se tocó en el plano) arranca suelto a la derecha, arriba del plano: no empuja los paneles ni achica el plano
  // …y abajo de la barra del plano: en pantallas chicas la barra ocupa dos renglones y el panel le tapaba los números
  const bar = useStageBar(!rackView)
  const initial = { editar: { place: 'float' as const, w: 320, x: Math.max(380, bar.width - 344), y: Math.max(108, bar.bottom + 6) } }
  const place = useDockLayout(defs.map((d) => d.id), initial)
  // mientras "Editando" va suelto a la derecha, el plano se encuadra dejándole ese lugar libre
  const editFloat = useDock((st) => (st.panels.editar?.place ?? 'float') === 'float')
  const cols = useDock((st) => st.cols)
  const byId = new Map(defs.map((d) => [d.id, d]))
  // cuántas cosas hay para revisar (se ve aunque el panel esté cerrado)
  const toCheck = checks.filter((c) => c.level !== 'consejo').length
  const panel = (id: string) => {
    const d = byId.get(id)!
    return <DockPanel key={id} id={id} title={d.title} defaultCollapsed={d.collapsed} solo={id !== 'pasos'} badge={id === 'revision' && toCheck > 0 ? toCheck : undefined} initial={initial[id as 'editar']}>{d.body}</DockPanel>
  }
  const hasL = place.left.length > 0, hasR = place.right.length > 0

  return (
    <div className={`designer depot depot--cols${hasL ? ' has-left' : ''}${hasR ? ' has-right' : ''}`}
      style={{ '--dock-l': `${cols.left}px`, '--dock-r': `${cols.right}px` } as React.CSSProperties}>
      {hasL && <aside className="dock-col dock-col--left" data-dock-col="left" aria-label="Paneles de la izquierda">
        <div className="dock-col__scroll">{place.left.map(panel)}</div>
        <ColumnResizer side="left" />
      </aside>}
      {rackView
        ? <Viewport s={preview} />
        : <StartProjectContext.Provider value={startProject}>
            <PlanStage rackLayer={rackLayer} racks={showRacks ? depot.racks : undefined} reserveRight={editFloat ? 336 : 0}
              summary={area > 0 && <DepotStrip depot={depot} area={area} />} />
          </StartProjectContext.Provider>}
      {hasR && <aside className="dock-col dock-col--right" data-dock-col="right" aria-label="Paneles de la derecha">
        <div className="dock-col__scroll">{place.right.map(panel)}</div>
        <ColumnResizer side="right" />
      </aside>}
      {place.float.map(panel)}
      <DropZones />
    </div>
  )
}

/** Los módulos de cada paso (además de "Pasos" y, si hay algo elegido, "Editando"). */
const MODULES: Record<FlowStep, { id: string; title: string; collapsed?: boolean }[]> = {
  deposito: [
    { id: 'herramientas', title: 'Herramientas' }, { id: 'deposito-datos', title: 'Datos del depósito', collapsed: true },
    { id: 'calco', title: 'Calcar un plano', collapsed: true }, { id: 'capas', title: 'Capas', collapsed: true },
    { id: 'revision', title: 'Revisión del plano', collapsed: true }, { id: 'exportar', title: 'Exportar', collapsed: true },
  ],
  rack: [{ id: 'paso', title: 'Productos del proyecto' }, { id: 'carga', title: 'Pallet y carga', collapsed: true }, { id: 'accesorios', title: 'Accesorios', collapsed: true }],
  distribucion: [
    { id: 'paso', title: 'Distribución' }, { id: 'marcar', title: 'Dónde van los racks', collapsed: true },
    { id: 'herramientas', title: 'Herramientas', collapsed: true }, { id: 'capas', title: 'Capas', collapsed: true },
    { id: 'revision', title: 'Revisión del plano', collapsed: true }, { id: 'exportar', title: 'Exportar', collapsed: true },
  ],
  arriostres: [
    { id: 'paso', title: 'Arriostres' }, { id: 'capas', title: 'Capas', collapsed: true },
    { id: 'revision', title: 'Revisión del plano', collapsed: true }, { id: 'exportar', title: 'Exportar', collapsed: true },
  ],
  resumen: [{ id: 'paso', title: 'Resumen y materiales' }, { id: 'revision', title: 'Revisión del plano', collapsed: true }, { id: 'exportar', title: 'Exportar', collapsed: true }],
}

/* ------------------------------ Pasos ------------------------------ */

/** Cambiar de paso a mano: lo que estaba elegido en el plano se suelta (cada paso arranca limpio). */
const goStep = (id: FlowStep) => {
  const s = usePlan.getState(); s.select(null); s.setFlowStep(id)
  // cada paso arranca ordenado: abierto su panel principal y cerrados los demás
  const d = useDock.getState()
  for (const m of MODULES[id]) d.set(m.id, { collapsed: !!m.collapsed })
}

function Steps() {
  const flowStep = usePlan((s) => s.flowStep)
  const i = FLOW.indexOf(flowStep)
  // la ayuda del paso se puede esconder (queda como se dejó); en una pantalla baja arranca escondida para dejar lugar
  const [help, setHelp] = useState(() => {
    try { return localStorage.getItem('sdc-ayuda-paso') === '1' } catch { return false }
  })
  const toggleHelp = () => { setHelp(!help); try { localStorage.setItem('sdc-ayuda-paso', help ? '0' : '1') } catch { /* sin memoria */ } }
  const next = FLOW[i + 1]
  return (
    <>
      <ol className="cot-steps cot-steps--bar" aria-label="Pasos">
        {FLOW.map((id, j) => (
          <li key={id}>
            <button type="button" className={`cot-step${j === i ? ' is-current' : ''}${j < i ? ' is-done' : ''}`} aria-current={j === i ? 'step' : undefined} onClick={() => goStep(id)} title={META[id].title}>
              <span className="cot-step__n">{j + 1}</span>
              <span className="cot-step__t">{META[id].short}</span>
            </button>
          </li>
        ))}
      </ol>
      {/* una sola fila: volver, la ayuda del paso y seguir */}
      <div className="cot-nav">
        <Button size="sm" variant="ghost" icon={ChevronLeft} disabled={i === 0} onClick={() => goStep(FLOW[i - 1])}>Anterior</Button>
        <button type="button" className={`cot-help-more${help ? ' is-on' : ''}`} onClick={toggleHelp} aria-pressed={help} title="Qué se hace en este paso"><Lightbulb size={14} aria-hidden /> Ayuda</button>
        {next && <Button size="sm" variant="primary" onClick={() => goStep(next)}>{META[next].short} <ChevronRight size={15} aria-hidden /></Button>}
      </div>
      {help && <p className="cot-help"><Lightbulb size={15} aria-hidden /><span>{META[flowStep].help}</span>
        <button type="button" className="cot-help__x" onClick={toggleHelp} aria-label="Esconder la ayuda de este paso" title="Esconder la ayuda">×</button></p>}
    </>
  )
}

function StepBody({ step, depot, preview, rackLayer }: { step: FlowStep; depot: Depot; preview: RackStructure; rackLayer?: PlanRackLayer }) {
  switch (step) {
    case 'deposito': return null
    case 'rack': return <RackStep s={preview} />
    case 'distribucion': return <LayoutStep depot={depot} />
    case 'arriostres': return <BraceStep rackLayer={rackLayer} racks={depot.racks} />
    case 'resumen': return <SummaryStep depot={depot} />
  }
}

/** El producto adelante de las medidas de un módulo (el selectivo, que es lo común, no se aclara). */
const productTag = (m: Parameters<typeof productOf>[0]) => (productOf(m) === 'selectivo' ? '' : `${productName(m)} `)

/* ------------------------------ 2. Rack ------------------------------ */

function RackStep({ s }: { s: RackStructure }) {
  const { config, update } = useDesigner()
  const minLevels = config.floorStorage ? 2 : 1
  const autoUpright = !config.uprightId || config.uprightId === 'auto'
  const autoBeam = !config.beamId || config.beamId === 'auto'
  const all = profilesOf(config)
  // columna y viga: se eligen de la lista o se ponen a mano (quedan guardados en "Mis piezas")
  const own = { uprights: config.customProfiles?.uprights ?? [], beams: config.customProfiles?.beams ?? [], objects: config.customProfiles?.objects }
  const myBeam = own.beams.find((b) => b.id === config.beamId), myUpright = own.uprights.find((u) => u.id === config.uprightId)
  const newId = (prefix: string) => `${prefix}${Math.random().toString(36).slice(2, 7)}`
  const fit = (v: number, r: { min: number; max: number }) => Math.min(r.max, Math.max(r.min, Math.round(v)))
  /** Una viga propia que arranca con las medidas de la que está puesta ahora. */
  const newBeam = () => {
    const b: BeamProfile = {
      id: newId('mv-'), name: '', height: fit(s.beam.height, P.beamHeight), depth: fit(s.beam.depth, P.beamDepth),
      capacityBySpan: [{ maxSpan: P.beamSpan.max, capacity: fit(beamCapacityForSpan(s.beam, s.config.width) || 2000, P.beamCapacity) }],
    }
    b.name = beamName(b)
    update({ customProfiles: { ...own, beams: [...own.beams, b] }, beamId: b.id })
  }
  const newUpright = () => {
    const u: UprightProfile = {
      id: newId('mp-'), name: '', faceWidth: fit(s.upright.faceWidth, P.uprightFace), depth: fit(s.upright.depth, P.uprightDepth),
      thickness: s.upright.thickness, maxFrameLoad: fit(s.upright.maxFrameLoad, P.uprightLoad),
    }
    u.name = uprightName(u)
    update({ customProfiles: { ...own, uprights: [...own.uprights, u] }, uprightId: u.id })
  }
  // el nombre sigue a las medidas mientras no se le haya puesto uno propio
  const setBeam = (patch: Partial<BeamProfile>) => myBeam && update({ customProfiles: { ...own, beams: own.beams.map((b) => {
    if (b.id !== myBeam.id) return b
    const next = { ...b, ...patch }
    return b.name === beamName(b) ? { ...next, name: beamName(next) } : next
  }) } })
  const setUpright = (patch: Partial<UprightProfile>) => myUpright && update({ customProfiles: { ...own, uprights: own.uprights.map((u) => {
    if (u.id !== myUpright.id) return u
    const next = { ...u, ...patch }
    return isAutoUprightName(u) ? { ...next, name: uprightName(next) } : next
  }) } })
  const lane = config.driveIn
  const planes = lane ? plural(s.beamLevels, 'nivel de riel', 'niveles de riel') : plural(s.beamLevels, 'viga', 'vigas')
  const toPieces = () => usePlan.getState().setSection('piezas')
  if (config.shelving) return (
    <div className="cot-fields">
      <ProductPicker />
      <ModuleTabs />
      <FrameKindFields s={s} />
      <NumberStepper label="Altura" meters value={config.height} min={SHELVING.height.min} max={SHELVING.height.max} step={100} typedStep={25} slider onChange={(height) => update({ height })} />
      <NumberStepper label="Cantidad de estantes" value={config.levels} min={SHELVING.levels.min} max={SHELVING.levels.max} step={1} slider onChange={(levels) => update({ levels })}
        hint="En cada módulo, contando el de abajo y el de arriba." />
      <BeamHeights s={s} />
      <Kits />
    </div>
  )
  return (
    <div className="cot-fields">
      <ProductPicker />
      <ModuleTabs />
      {/* de las primeras cosas que se deciden: pórtico simple (dos columnas) o triple (tres) */}
      <FrameKindFields s={s} />
      {/* (el ancho de la calle de un penetrable va con lo de la calle, arriba) */}
      {!lane && <NumberStepper label="Largo de viga (ancho del módulo)" meters value={config.width} min={L.width.min} max={L.width.max} step={50} typedStep={10} slider onChange={(width) => update({ width })}
        hint={<>{config.loadKind === 'manual' ? 'El largo de cada estante' : `${plural(s.palletsPerModule, 'pallet', 'pallets')} por nivel en cada módulo`}{config.width !== DEFAULT_CONFIGURATION.width && <> · <button type="button" className="link-btn" onClick={() => update({ width: DEFAULT_CONFIGURATION.width })}>Poner el estándar ({mm(DEFAULT_CONFIGURATION.width)})</button></>}</>} />}
      <NumberStepper label="Altura" meters value={config.height} min={L.height.min} max={L.height.max} step={75} typedStep={75} slider onChange={(height) => update({ height })}
        hint={config.height > OFFICIAL_REFERENCE.maxHeight ? <span className="late">Supera los {mm(OFFICIAL_REFERENCE.maxHeight)} publicados.</span> : undefined} />
      {/* los niveles son los planos de vigas: el piso no cuenta (se dice "piso + 2 niveles") */}
      <NumberStepper label="Niveles por módulo" value={beamLevelsOf(config.levels, config.floorStorage)} min={Math.max(1, beamLevelsOf(minLevels, config.floorStorage))} max={L.levels.max - (config.floorStorage ? 1 : 0)} step={1} slider
        onChange={(v) => update({ levels: v + (config.floorStorage ? 1 : 0) })} hint={config.loadKind === 'manual' ? undefined : <>Este módulo: <strong>{levelsLabel(config.levels, config.floorStorage, lane)}</strong>. El piso no cuenta.</>} />
      {/* al sacar o poner el piso, las vigas quedan como están: sólo cambia si hay pallets abajo */}
      {config.loadKind === 'manual'
        ? <p className="muted small">Estantería de carga manual: {plural(s.beamLevels, 'estante', 'estantes')} por módulo, cada uno con su piso. Se elige en "Pallet y carga".</p>
        : <Switch label="Pallets en el piso" checked={config.floorStorage}
        onChange={(floorStorage) => update({ floorStorage, levels: floorStorage ? Math.min(L.levels.max, config.levels + 1) : Math.max(1, config.levels - 1) })}
        hint={config.floorStorage ? `Piso + ${planes}: abajo también van pallets` : `Abajo queda libre · ${planes}`} />}
      <AccGroup title={lane ? 'Columna' : 'Columna y viga'} summary={`${autoUpright ? 'columna automática' : s.upright.name}${lane ? '' : ` · ${autoBeam ? 'viga automática' : s.beam.name}`}`}>
        <Field label="Columna" hint={autoUpright ? `Automático: ${s.upright.name}.` : undefined}>{(id) => (
          <Select id={id} value={config.uprightId ?? 'auto'} onChange={(e) => (e.target.value === 'nuevo' ? newUpright() : update({ uprightId: e.target.value }))}>
            <option value="auto">Automática (la más liviana que alcanza)</option>
            {all.uprights.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            <option value="nuevo">+ Poner las medidas yo…</option>
          </Select>
        )}</Field>
        {myUpright && (
          <div className="own-piece">
            <strong>Tu columna</strong>
            {myUpright.shape
              ? <p className="muted small">Mide {myUpright.faceWidth} × {myUpright.depth} mm: sale de la forma que dibujaste en "Mis piezas".</p>
              : <>
                  <div className="own-fields">
                    <NumberStepper label="Frente" unit="mm" value={myUpright.faceWidth} min={P.uprightFace.min} max={P.uprightFace.max} step={10} typedStep={1} onChange={(faceWidth) => setUpright({ faceWidth })} />
                    <NumberStepper label="Fondo" unit="mm" value={myUpright.depth} min={P.uprightDepth.min} max={P.uprightDepth.max} step={5} typedStep={1} onChange={(depth) => setUpright({ depth })} />
                  </div>
                  <NumberStepper label="Espesor de la chapa" unit="mm" value={myUpright.thickness} min={P.uprightThickness.min} max={P.uprightThickness.max} step={0.5} onChange={(thickness) => setUpright({ thickness })} />
                </>}
            <button type="button" className="link-btn" onClick={toPieces}>Nombre y forma, en "Mis piezas"…</button>
          </div>
        )}
        {!lane && <Field label="Viga" hint={autoBeam ? `Automática: ${s.beam.name} para ${kg(s.outerLoad)} por nivel${config.triple ? ', lo que les toca a las de los costados' : ''}.` : config.triple ? `A las de los costados les tocan ${kg(s.outerLoad)} por nivel.` : `Carga por nivel: ${kg(s.levelLoad)}.`}>{(id) => (
          <BeamSelect id={id} value={config.beamId ?? 'auto'} onChange={(v) => (v === 'nueva' ? newBeam() : update({ beamId: v }))} beams={all.beams}
            text={(b) => b.name}
            after={<option value="nueva">+ Poner las medidas yo…</option>}>
            <option value="auto">Automática (la más liviana que alcanza)</option>
          </BeamSelect>
        )}</Field>}
        {myBeam && !lane && (
          <div className="own-piece">
            <strong>Tu viga</strong>
            {myBeam.shape
              ? <p className="muted small">Mide {myBeam.height} × {myBeam.depth} mm (alto × ancho): sale de la forma que dibujaste en "Mis piezas".</p>
              : <div className="own-fields">
                  <NumberStepper label="Alto" unit="mm" value={myBeam.height} min={P.beamHeight.min} max={P.beamHeight.max} step={10} typedStep={1} onChange={(height) => setBeam({ height })} />
                  <NumberStepper label="Ancho" unit="mm" value={myBeam.depth} min={P.beamDepth.min} max={P.beamDepth.max} step={10} typedStep={1} onChange={(depth) => setBeam({ depth })} />
                </div>}
            <button type="button" className="link-btn" onClick={toPieces}>Nombre, forma y otros largos, en "Mis piezas"…</button>
          </div>
        )}
        {!myBeam && !myUpright && <p className="muted small">Elegí una de la lista o poné vos las medidas con la última opción. Las tuyas quedan guardadas en "Mis piezas".</p>}
      </AccGroup>
      <BeamHeights s={s} />
      <FrameDefaults s={s} />
      <Kits />
    </div>
  )
}

/**
 * Qué producto se arma. Tocar otro pasa al módulo que ya haya de ese producto; si no hay ninguno, el que
 * está a la vista cambia de producto, salvo que ya tenga racks puestos: ahí se crea un módulo nuevo.
 */
function ProductPicker() {
  const config = useDesigner((st) => st.config)
  const racks = usePlan((st) => st.plan.racks)
  const toast = useToast()
  const now = productOf(config), active = activeModuleId(config)
  const choose = (product: RackProduct) => {
    if (product === now) return
    const there = moduleList(config).find((m) => productOf(m.spec) === product)
    const used = (racks ?? []).some((r) => (r.type ?? defaultModuleId(config)) === active || Object.values(r.mods ?? {}).some((o) => o.type === active))
    if (!there && used && moduleList(config).length >= MAX_MODULES) { toast.error(`Ya hay ${MAX_MODULES} módulos: borrá uno para sumar otro.`); return }
    const next = there ? selectModule(config, there.id) : used ? addProduct(config, product) : asProduct(config, product)
    useDesigner.setState({ config: next })
    if (!there && used) toast.ok(`Se creó el módulo ${moduleList(next).find((m) => m.id === activeModuleId(next))?.name}: ${product === 'estanteria' ? 'estantería' : product}. Los racks que ya pusiste quedan como estaban.`)
  }
  return (
    <div className="prod-pick" role="radiogroup" aria-label="Qué producto armar">
      {PRODUCTS.map((pr) => (
        <button key={pr.id} type="button" role="radio" aria-checked={pr.id === now} className={`prod-pick__item${pr.id === now ? ' is-on' : pr.ready ? '' : ' is-locked'}`} disabled={!pr.ready} onClick={() => choose(pr.id as RackProduct)}
          title={pr.id === now ? 'Es el producto que estás armando' : pr.ready ? `Armar ${pr.id === 'estanteria' ? 'estanterías' : `un ${pr.name.toLowerCase()}`}` : 'Todavía no está: viene en una próxima versión'}>
          <span className="prod-pick__mark">{pr.id === now ? <Check size={14} aria-hidden /> : pr.ready ? <Plus size={14} aria-hidden /> : <Lock size={13} aria-hidden />}</span>
          <strong>{pr.name}</strong>
          <span className="prod-pick__note">{pr.ready || pr.id === now ? pr.note : 'Próximamente'}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * Los módulos del proyecto: A, B, C… Se elige cuál editar (lo de abajo son sus medidas), se crean
 * nuevos copiando el que está a la vista, se les cambia el nombre y se borran.
 */
function ModuleTabs() {
  const config = useDesigner((st) => st.config)
  const list = moduleList(config), active = activeModuleId(config)
  const current = list.find((m) => m.id === active) ?? list[0]
  const setConfig = (next: typeof config) => useDesigner.setState({ config: next })
  // cuántos racks del plano están armados con cada módulo
  const racks = usePlan((st) => st.plan.racks)
  // (también cuentan los racks que tienen ALGÚN módulo armado con ese, aunque la fila sea de otro)
  const usedBy = (id: string) => (racks ?? []).filter((r) => (r.type ?? defaultModuleId(config)) === id || Object.values(r.mods ?? {}).some((o) => o.type === id)).length
  const remove = () => {
    const n = usedBy(active), first = list.find((m) => m.id !== active)!
    if (!window.confirm(`¿Borrar el módulo ${current.name}?${n ? ` Hay ${n === 1 ? '1 rack armado' : `${n} racks armados`} con él: ${n === 1 ? 'pasa' : 'pasan'} a ser del módulo ${first.name}.` : ''}`)) return
    const next = removeModule(config, active), fallback = defaultModuleId(next)
    // los racks, las zonas y lo elegido para llenar que usaban este módulo pasan al primero que queda
    const p = usePlan.getState()
    p.commit((pl) => ({
      ...pl, racks: pl.racks?.map((r) => ((r.type ?? defaultModuleId(config)) === active ? { ...r, type: fallback } : r.type ? r : { ...r, type: defaultModuleId(config) })),
      rackAreas: pl.rackAreas?.map((a) => dropModule(a, active)),
    }))
    if (p.layout.type === active) p.setLayout({ type: undefined })
    if (p.rackType === active) p.setRackType(null)
    setConfig(next)
  }
  return (
    <div className="mods">
      <div className="mods__row" role="tablist" aria-label="Módulos del proyecto">
        {list.map((m, i) => (
          <button key={m.id} type="button" role="tab" aria-selected={m.id === active} className={`mods__tab${m.id === active ? ' is-on' : ''}`} onClick={() => setConfig(selectModule(config, m.id))}
            title={`Módulo ${m.name} (${productName(m.spec).toLowerCase()}): ${m.spec.shelving ? 'estante' : m.spec.driveIn ? 'calle' : 'viga'} de ${mm(m.spec.width)}, ${mm(m.spec.depth)} de fondo, ${mm(m.spec.height)} de alto, ${levelsLabel(m.spec.levels, m.spec.floorStorage, m.spec.driveIn, m.spec.shelving)}`}>
            <i style={{ background: moduleColor(i).fill, borderColor: moduleColor(i).stroke }} aria-hidden />
            <strong>{m.name}</strong>
            <span>{productTag(m.spec)}{metrosNum(m.spec.width)} × {metrosNum(m.spec.depth)} × {mm(m.spec.height)}</span>
          </button>
        ))}
        <button type="button" className="mods__add" disabled={list.length >= MAX_MODULES} onClick={() => setConfig(addModule(config))} title="Crea un módulo nuevo, copia del que estás viendo">
          <Plus size={15} aria-hidden /> Nuevo módulo
        </button>
      </div>
      <div className="mods__now">
        <Field label={`Nombre del módulo que estás editando`}>{(id) => (
          <Input id={id} value={current.name} maxLength={24} onChange={(e) => e.target.value.trim() && setConfig(renameModule(config, active, e.target.value))} />
        )}</Field>
        {list.length > 1 && <button type="button" className="mods__del" onClick={remove} title="Borrar este módulo" aria-label={`Borrar el módulo ${current.name}`}><Trash2 size={16} aria-hidden /></button>}
      </div>
      <SavedModules name={current.name} full={list.length >= MAX_MODULES} />
      <p className="muted small">
        {list.length === 1
          ? 'Este es el módulo A. Con "Nuevo módulo" creás el B, el C… (arrancan como copia del que estás viendo). Quedan guardados en el proyecto.'
          : `Lo de abajo son las medidas del módulo ${current.name}${usedBy(active) ? ` (${usedBy(active) === 1 ? '1 rack lo usa' : `${usedBy(active)} racks lo usan`}: si lo cambiás, cambian)` : ''}. En Distribución elegís cuál va en cada lugar.`}
      </p>
    </div>
  )
}

/**
 * Los módulos guardados en la cuenta del usuario: el que se está editando se guarda con un nombre y
 * después se puede usar en cualquier otro proyecto (entra como un módulo más, copia del guardado).
 */
function SavedModules({ name, full }: { name: string; full: boolean }) {
  const user = useAuth((s) => s.user)
  const toast = useToast()
  const [saved, setSaved] = useState<SavedModuleInfo[] | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () => listModules().then(setSaved).catch(() => setSaved((prev) => prev ?? []))
  useEffect(() => { if (user) void load() }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps -- se cargan al entrar
  if (!user) return null
  const fail = (e: unknown) => toast.error(e instanceof CloudError ? e.message : 'No se pudo hacer.')
  const save = async () => {
    const asked = window.prompt('¿Con qué nombre lo guardás en tu cuenta? Después lo podés usar en cualquier proyecto.', name)
    const nm = asked?.trim()
    if (!nm) return
    const same = saved?.find((m) => m.name.toLowerCase() === nm.toLowerCase())
    if (same && !window.confirm(`Ya tenés guardado un módulo "${same.name}". ¿Lo reemplazás por este?`)) return
    setBusy(true)
    try { await saveModule(nm, packModule(useDesigner.getState().config)); await load(); toast.ok(`Módulo "${nm}" guardado en tu cuenta.`) } catch (e) { fail(e) }
    setBusy(false)
  }
  const use = (m: SavedModuleInfo) => {
    const data = readSavedModule(m.data)
    if (!data) { toast.error('Ese módulo guardado no se puede leer.'); return }
    useDesigner.setState((st) => ({ config: addSavedModule(st.config, m.name, data) }))
    toast.ok(`Módulo "${m.name}" sumado al proyecto.`)
  }
  const remove = async (m: SavedModuleInfo) => {
    if (!window.confirm(`¿Borrar "${m.name}" de tus módulos guardados? Los proyectos que ya lo usan no cambian.`)) return
    try { await deleteModule(m.id); await load() } catch (e) { fail(e) }
  }
  const sizeOf = (m: SavedModuleInfo) => { const s = readSavedModule(m.data)?.spec; return s ? `${productTag(s)}${metrosNum(s.width)} × ${metrosNum(s.depth)} × ${mm(s.height)} · ${levelsLabel(s.levels, s.floorStorage, s.driveIn, s.shelving)}` : '' }
  return (
    <div className="mods__saved">
      {canEdit(user) && <Button icon={BookmarkPlus} size="sm" onClick={save} disabled={busy} block>Guardar este módulo en mi cuenta</Button>}
      {!!saved?.length && (
        <details className="plan-more" open={saved.length <= 4}>
          <summary>Mis módulos guardados ({saved.length})</summary>
          <ul className="mods__saved-list">
            {saved.map((m) => (
              <li key={m.id}>
                <span><strong>{m.name}</strong><small>{sizeOf(m)}</small></span>
                <button type="button" className="link-btn" disabled={full} onClick={() => use(m)} title={full ? 'El proyecto ya tiene el máximo de módulos' : 'Lo suma a este proyecto como un módulo más'}>Usar acá</button>
                {canEdit(user) && <button type="button" className="sectors__del" aria-label={`Borrar ${m.name} de mis módulos guardados`} title="Borrarlo de mi cuenta" onClick={() => remove(m)}><Trash2 size={15} aria-hidden /></button>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

/**
 * El pallet y la carga son de cada módulo: con más de uno en el proyecto, acá se elige de cuál se
 * está cargando (los mismos botones que en "Módulos", sin crear ni borrar).
 */
/** De qué módulo es el pallet y la carga que se están eligiendo. */
function LoadNote() {
  const config = useDesigner((st) => st.config)
  const list = moduleList(config), current = list.find((m) => m.id === activeModuleId(config)) ?? list[0]
  if (list.length < 2) return null
  return <p className="muted small">Son el pallet y la carga del <b>módulo {current.name}</b>: cada módulo tiene los suyos.</p>
}

/** De qué módulo son los accesorios y los colores que se están eligiendo. */
function AccessoriesNote() {
  const config = useDesigner((st) => st.config)
  const list = moduleList(config), current = list.find((m) => m.id === activeModuleId(config)) ?? list[0]
  return (
    <p className="muted small">
      Protección, pisos, refuerzos, señalización y colores.{' '}
      {list.length > 1 ? <>Son los del <b>módulo {current.name}</b>: cada módulo tiene los suyos.</> : 'Van en todos los racks armados con este módulo.'}
    </p>
  )
}

/** Qué piezas lleva el módulo inicial y qué suma cada módulo adicional. */
function Kits() {
  const config = useDesigner((st) => st.config)
  const kits = useMemo(() => moduleKits(config), [config])
  const count = (lines: { qty: number }[]) => lines.reduce((n, l) => n + l.qty, 0)
  return (
    <AccGroup title="Qué lleva cada módulo" summary={`inicial ${fmt(count(kits.initial))} piezas · adicional ${fmt(count(kits.extra))}`}>
      <p className="muted small">Cada fila arranca con un <b>módulo inicial</b> ({config.shelving ? 'cuatro columnas y sus estantes' : config.driveIn ? 'una calle entre dos líneas de pórticos' : 'dos pórticos y sus vigas'}: se sostiene solo) y sigue con <b>módulos adicionales</b> ({config.shelving ? 'dos columnas y sus estantes: comparte las del anterior' : config.driveIn ? 'otra calle: suma una sola línea de pórticos' : 'un pórtico y sus vigas: se enganchan al anterior'}).</p>
      <h4 className="kit__t">Módulo inicial</h4>
      <MaterialsList lines={kits.initial} bare />
      <h4 className="kit__t">Cada módulo adicional suma</h4>
      <MaterialsList lines={kits.extra} bare />
    </AccGroup>
  )
}

/**
 * Los pórticos del módulo inicial: dos columnas, sus bases y sus riendas. Lo que se elige acá vale
 * para todos los pórticos; después, en el plano, cada pórtico se puede cambiar por separado.
 */
function FrameDefaults({ s }: { s: RackStructure }) {
  const { config, update } = useDesigner()
  const d = config.frameDefault
  const f = s.rows[0]?.frames[0]
  if (!f) return null
  const set = (patch: Partial<FrameParts>) => {
    const next: FrameParts = { ...d, ...patch }
    for (const k of Object.keys(next) as (keyof FrameParts)[]) if (next[k] === undefined || next[k] === false) delete next[k]
    update({ frameDefault: Object.keys(next).length ? next : undefined })
  }
  const bases = (f.bases[0] ? 1 : 0) + (f.bases[1] ? 1 : 0) + (f.mid?.base ? 1 : 0)
  const heights = [f.columns[0], ...(f.mid ? [f.mid.height] : []), f.columns[1]], times = f.mid ? 2 : 1
  const cols = new Set(heights).size === 1 ? mm(heights[0]) : heights.map((h) => mm(h)).join(f.mid ? ', ' : ' y ')
  return (
    <AccGroup title="Pórticos" summary={`${f.mid ? 3 : 2} columnas (${cols}) · ${bases === 1 ? '1 base' : `${bases} bases`} · ${(f.diagonals + f.horizontals) * times} riendas${f.mid ? ` · ${f.mid.stubs.length} micro tramos` : ''}`} defaultOpen={!!d}>
      <p className="muted small">Cada pórtico son {f.mid ? 'tres' : 'dos'} columnas, sus bases y sus riendas{f.mid ? ' (las mismas en los dos tramos)' : ''}. Lo que elijas acá vale para todos; después, en el plano, podés cambiar un pórtico solo.</p>
      <p className="muted small"><b>Arriostre sobre el pasillo:</b> une dos racks enfrentados, así que se pone en <b>Distribución</b>: tocá un rack, elegí un número de "Pórtico" y abajo de su tarjeta tocá "Poner arriostre".</p>
      <div className="own-fields">
        <NumberStepper label="Riendas diagonales" value={f.diagonals} min={0} max={60} step={1} onChange={(diagonals) => set({ diagonals })}
          hint={d?.diagonals === undefined ? 'Las de siempre' : 'Elegidas'} />
        <NumberStepper label="Riendas horizontales" value={f.horizontals} min={0} max={20} step={1} onChange={(horizontals) => set({ horizontals })}
          hint={d?.horizontals === undefined ? 'Las de siempre' : 'Elegidas'} />
      </div>
      <div className="own-fields">
        <NumberStepper label="Columna de adelante" meters value={f.columns[0]} min={L.height.min} max={L.height.max} step={75} typedStep={75}
          onChange={(frontHeight) => set({ frontHeight })} hint={d?.frontHeight === undefined ? 'El alto del rack' : 'Propia'} />
        <NumberStepper label="Columna de atrás" meters value={f.columns[1]} min={L.height.min} max={L.height.max} step={75} typedStep={75}
          onChange={(backHeight) => set({ backHeight })} hint={d?.backHeight === undefined ? 'El alto del rack' : 'Propia'} />
        {f.mid && <NumberStepper label="Columna del medio" meters value={f.mid.height} min={L.height.min} max={L.height.max} step={75} typedStep={75}
          onChange={(midHeight) => set({ midHeight })} hint={d?.midHeight === undefined ? 'El alto del rack' : 'Propia'} />}
      </div>
      <p className="muted small">Una columna puede ser más alta que la otra, por ejemplo donde va un arriostre superior. La de adelante es la del lado del pasillo.</p>
      <Switch label="Base de adelante" checked={f.bases[0]} onChange={(v) => set({ noBaseFront: v ? undefined : true })} hint="La de la columna del lado del pasillo." />
      {f.mid && <Switch label="Base del medio" checked={f.mid.base} onChange={(v) => set({ noBaseMid: v ? undefined : true })} />}
      <Switch label="Base de atrás" checked={f.bases[1]} onChange={(v) => set({ noBaseBack: v ? undefined : true })} />
      {d && <button type="button" className="link-btn" onClick={() => update({ frameDefault: undefined })}>Volver a los pórticos de siempre</button>}
    </AccGroup>
  )
}

/* ------------------------------ 4. Distribución ------------------------------ */

/**
 * Las zonas de racks: opcionales. Sin ninguna marcada, se usa todo el depósito y los racks van donde
 * se quiera; acá queda la opción de marcar una (arrastrando en el plano). Con zonas, una línea para sumar otra.
 */
function RackZones() {
  const { plan, tool, setTool, setView3d, select } = usePlan()
  const n = plan.rackAreas?.length ?? 0
  const marking = tool === 'area'
  const mark = () => { if (marking) { setTool('select'); return } setView3d(false); select(null); setTool('area') }
  if (!n) return (
    <div className="zone-have">
      <span>Sin zona de racks: se usa <b>todo el depósito</b> y los racks van donde quieras.</span>
      <button type="button" className={`link-btn${marking ? ' is-on' : ''}`} onClick={mark}>{marking ? 'Arrastrala en el plano… (Esc termina)' : '+ Marcar una zona de racks'}</button>
    </div>
  )
  return (
    <div className="zone-have">
      <span><b>{n}</b> {n === 1 ? 'zona de racks marcada' : 'zonas de racks marcadas'}</span>
      <button type="button" className={`link-btn${marking ? ' is-on' : ''}`} onClick={mark}>{marking ? 'Arrastrala en el plano…' : '+ Marcar otra'}</button>
      <ZoneList />
      <p className="muted small">Para poner varios productos en la misma zona, elegí "Combinar varios…".</p>
    </div>
  )
}

function LayoutStep({ depot }: { depot: Depot }) {
  const { layout, setLayout, plan, commit, select, multi, setMulti, tool, setTool, rackDrawPair, setRackDrawPair, clipRacks, markArea, areaType } = usePlan()
  const config = useDesigner((s) => s.config)
  // la otra orientación, para comparar
  const other = useMemo(() => buildDepot(plan, config, { ...layout, orientation: layout.orientation === 'x' ? 'y' : 'x' }), [plan, config, layout])
  const area = planArea(plan.outline)
  const used = depot.layout.placements.reduce((n, p) => { const r = placementRect(p); return n + (r.w * r.h) / 1e6 }, 0)
  const issues = Object.entries(depot.issues)
  // los módulos del proyecto y cuál está elegido para poner
  const mods = useMemo(() => moduleList(config), [config])
  const { rackType, setRackType } = usePlan()
  const shelves = mods.filter((m) => m.spec.shelving), found = placeCounts(depot.racks)
  const places = !found.shelves ? 'posiciones' : found.pallets ? 'lugares' : 'estantes'
  const [picking, setPicking] = useState(false)
  const pick = rackType && mods.some((m) => m.id === rackType) ? rackType : mods[0].id
  const add = () => {
    const r = addRack(freezeRacks(plan, depot.layout.placements), moduleSize(config).size)
    if (!r.id) { usePlan.getState().setNotice('No queda lugar para otro rack adentro de las zonas de racks. Agrandá una zona o marcá otra.'); return }
    commit(() => r.plan)
    select({ kind: 'rack', id: r.id })
  }
  const results = (
    <>
      <KeyValue items={[
        [rowsTitle(depot.racks), fmt(depot.layout.rows)],
        ['Módulos', fmt(depot.layout.modules)],
        ...placeRows(depot.racks).map(([k, n]): [string, string] => [k, fmt(n)]),
        ['Capacidad estimada', kg(depot.capacity)],
        ['Piso ocupado por racks', area ? `${fmt(Math.round((used / area) * 100))} %` : '—'],
      ]} />
      {issues.length > 0 && (
        <div className="note note--amber depot-issues">
          <strong><AlertTriangle size={14} aria-hidden /> {plural(issues.length, 'rack con problemas', 'racks con problemas')}</strong>
          <ul>{issues.slice(0, 6).map(([id, why]) => (
            <li key={id}><button type="button" onClick={() => select({ kind: 'rack', id })}>{why}</button></li>
          ))}</ul>
        </div>
      )}
      <div className="multi-pick">
        <label className="plan-snap"><input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} /> Elegir varios racks</label>
        <button type="button" className="link-btn" onClick={() => select(rackSelection(depot.layout.placements.map((p) => p.id)))}>Elegir todos</button>
      </div>
      <p className="muted small">{multi ? 'Tocá cada rack para sumarlo, o arrastrá un recuadro sobre el plano.' : 'Para elegir varios: Ctrl + clic en cada uno, o Ctrl + arrastrar un recuadro.'} Después cambiás módulos, altura o niveles de todos juntos, o de cada uno por separado.</p>
      <Button icon={Plus} onClick={add} block>Agregar un rack</Button>
    </>
  )

  // cómo se arman los racks: a mano desde un módulo inicial (lo normal) o llenando el depósito solo
  const mode = <>
    {picking && <FillOptionsDialog onClose={() => setPicking(false)} />}
    <Field label="¿Cómo armás los racks?">{() => (
      <Segmented label="Cómo se arman los racks" value={depot.manual ? 'mano' : 'solos'}
        onChange={(v) => {
          if (v === 'mano') { commit((p) => freezeRacks(p, depot.layout.placements)); return }
          // (se eligen viéndolas: recién al tocar una se llena)
          setPicking(true)
        }}
        options={[{ value: 'mano', label: 'Lo armo yo' }, { value: 'solos', label: 'Se llena solo' }]} />
    )}</Field>
  </>

  if (depot.manual) return (
    <div className="cot-fields">
      {mode}
      <RackZones />
      <ol className="mod-steps">
        <li><b>{mods.length > 1 ? 'Elegí el módulo y ponelo' : 'Poné el módulo inicial'}</b> tocando el plano donde va.</li>
        <li><b>Sumale módulos adicionales</b> con el <i>+</i> de cada punta.</li>
        <li><b>Copialo y pegalo</b> (Ctrl+C y Ctrl+V): si lo pegás a continuación de otro, se unen.</li>
      </ol>
      <div className="rack-tools">
        {mods.length > 1 && (
          <Field label="¿Qué módulo ponés?">{() => (
            <div className="mods__pick" role="radiogroup" aria-label="Módulo para poner">
              {mods.map((m, i) => (
                <button key={m.id} type="button" role="radio" aria-checked={m.id === pick} className={`mods__tab${m.id === pick ? ' is-on' : ''}`} onClick={() => setRackType(m.id)}>
                  <i style={{ background: moduleColor(i).fill, borderColor: moduleColor(i).stroke }} aria-hidden /><strong>{m.name}</strong>
                  <span>{productTag(m.spec)}{metrosNum(m.spec.width)} × {metrosNum(m.spec.depth)} × {mm(m.spec.height)}</span>
                </button>
              ))}
            </div>
          )}</Field>
        )}
        <Button icon={Plus} variant={tool === 'rackdraw' ? 'primary' : undefined} onClick={() => setTool(tool === 'rackdraw' ? 'select' : 'rackdraw')} block>
          {tool === 'rackdraw' ? 'Tocá el plano… (Esc termina)' : mods.length > 1 ? `Poner un módulo ${mods.find((m) => m.id === pick)?.name ?? ''}` : 'Poner un módulo inicial'}
        </Button>
        {mods.find((m) => m.id === pick)?.spec.driveIn?.through
          ? <p className="muted small">Con dos entradas va siempre simple: necesita un pasillo de cada lado.</p>
          : <Segmented label="Simple o doble" value={rackDrawPair ? 'doble' : 'simple'} onChange={(v) => setRackDrawPair(v === 'doble')}
          options={[{ value: 'simple', label: 'Simple' }, { value: 'doble', label: 'Doble (espalda con espalda)' }]} />}
        {!!clipRacks?.length && (
          <Button icon={ClipboardPaste} variant={tool === 'rackpaste' ? 'primary' : undefined} onClick={() => setTool(tool === 'rackpaste' ? 'select' : 'rackpaste')} block>
            {tool === 'rackpaste' ? 'Tocá donde va la copia… (Esc termina)' : 'Pegar lo copiado'}
          </Button>
        )}
      </div>
      {!depot.layout.placements.length
        ? <p className="note note--blue">Todavía no hay racks. Poné el módulo inicial, o elegí "Se llena solo" para ver rápido cuántos entran.</p>
        : results}
      {depot.layout.placements.length > 0 && (
        <Button variant="ghost" icon={Trash2} block onClick={() => { if (window.confirm('¿Sacar todos los racks y empezar de cero?')) { commit((p) => ({ ...p, racks: [] })); select(null) } }}>
          Sacar todos los racks
        </Button>
      )}
    </div>
  )

  return (
    <div className="cot-fields">
      {mode}
      <Button icon={LayoutGrid} variant="primary" onClick={() => setPicking(true)} block>Ver opciones para llenarlo</Button>
      <RackZones />
      {mods.length > 1 && (() => {
        const areas = plan.rackAreas ?? []
        const whole = layout.type && mods.some((m) => m.id === layout.type) ? layout.type : mods[0].id
        const picked = mods.find((m) => m.id === pick) ?? mods[0]
        const marking = tool === 'area' && !!areaType
        return (
          <div className="sectors">
            <span className="field__label">¿Qué módulo va en cada sector?</span>
            <div className="mods__pick" role="radiogroup" aria-label="Módulo del sector que vas a marcar">
              {mods.map((m, i) => (
                <button key={m.id} type="button" role="radio" aria-checked={m.id === picked.id} className={`mods__tab${m.id === picked.id ? ' is-on' : ''}`}
                  onClick={() => { setRackType(m.id); if (marking) markArea(m.id) }}>
                  <i style={{ background: moduleColor(i).fill, borderColor: moduleColor(i).stroke }} aria-hidden /><strong>{m.name}</strong>
                  <span>{productTag(m.spec)}{metrosNum(m.spec.width)} × {metrosNum(m.spec.depth)} × {mm(m.spec.height)}</span>
                </button>
              ))}
            </div>
            <Button icon={Plus} variant={marking ? 'primary' : undefined} onClick={() => (marking ? setTool('select') : markArea(picked.id))} block>
              {marking ? `Arrastrá en el plano el sector del ${picked.name}… (Esc termina)` : `Marcar el sector del módulo ${picked.name}`}
            </Button>
            {areas.length > 0
              ? <p className="muted small">Cada sector se llena con lo que tiene elegido (arriba lo cambiás o combinás varios). Lo que queda sin marcar no lleva racks. Para mover o agrandar un sector, agarralo del borde en el plano.</p>
              : <>
                <p className="muted small">Elegí el módulo, tocá el botón y arrastrá en el plano el lado donde va. Repetilo con cada módulo. Si no marcás nada, todo el depósito se llena con uno solo:</p>
                <Field label="Módulo para todo el depósito">{(id) => (
                  <Select id={id} value={whole} onChange={(e) => setLayout({ type: e.target.value })}>
                    {mods.map((m) => <option key={m.id} value={m.id}>Módulo {m.name} · {metrosNum(m.spec.width)} × {metrosNum(m.spec.depth)} × {mm(m.spec.height)}</option>)}
                  </Select>
                )}</Field>
              </>}
          </div>
        )
      })()}
      <Field label={plan.rackAreas?.length ? 'Filas (de las zonas sin orientación propia)' : 'Filas'}>{() => (
        <Segmented label="Orientación de las filas" value={layout.orientation} onChange={(orientation) => setLayout({ orientation })}
          options={[{ value: 'x', label: 'Horizontales' }, { value: 'y', label: 'Verticales' }]} />
      )}</Field>
      {other.positions > depot.positions && (
        <button type="button" className="note note--blue depot-tip" onClick={() => setLayout({ orientation: layout.orientation === 'x' ? 'y' : 'x' })}>
          Con filas {layout.orientation === 'x' ? 'verticales' : 'horizontales'} entran <strong>{fmt(other.positions)} {places}</strong> ({fmt(other.positions - depot.positions)} más). Tocá para cambiar.
        </button>
      )}
      {shelves.length > 0 && <p className="muted small">Entre las estanterías queda su propio pasillo ({[...new Set(shelves.map((m) => metros(shelfAisle(m.spec.shelving!))))].join(' o ')}): se cambia en Productos.</p>}
      <NumberStepper label={shelves.length ? 'Ancho de pasillo (racks)' : 'Ancho de pasillo'} meters value={layout.aisle} min={1200} max={6000} step={500} typedStep={10} onChange={(aisle) => setLayout({ aisle })}
        hint={layout.aisle === 3000 ? 'Lo habitual: 3 m.' : <>Lo habitual es 3 m. <button type="button" className="link-btn" onClick={() => setLayout({ aisle: 3000 })}>Volver a 3 m</button></>} />
      <Switch label="Filas espalda con espalda" checked={layout.backToBack} onChange={(backToBack) => setLayout({ backToBack })}
        hint="Dos filas unidas por la espalda comparten un pasillo: entran más racks." />
      <Switch label="Pasillo que cruza al medio" checked={!!layout.crossAisle} onChange={(v) => setLayout({ crossAisle: v || undefined })}
        hint="Corta las filas largas por la mitad, para pasar de un pasillo a otro sin dar toda la vuelta." />
      <details className="plan-more">
        <summary>Separaciones</summary>
        <NumberStepper label="Pasillo de cabecera (contra las paredes)" meters value={layout.endGap} min={0} max={8000} step={500} typedStep={10} onChange={(endGap) => setLayout({ endGap })}
          hint={layout.endGap === 3000 ? 'Lo habitual: 3 m, para dar la vuelta con el autoelevador.' : <>Lo habitual es 3 m. <button type="button" className="link-btn" onClick={() => setLayout({ endGap: 3000 })}>Volver a 3 m</button></>} />
        <NumberStepper label="Separación de la pared" meters value={layout.wallGap} min={0} max={2000} step={50} onChange={(wallGap) => setLayout({ wallGap })} />
        <NumberStepper label="Separación de columnas y zonas" meters value={layout.obstacleGap} min={0} max={2000} step={50} onChange={(obstacleGap) => setLayout({ obstacleGap })} />
      </details>
      {results}
      <p className="muted small">Si movés un rack, pasa solo a "Lo armo yo". Ahí podés partirlo, sumarle módulos o copiarlo y pegarlo.</p>
      {!depot.layout.placements.length && <p className="note note--amber">No entra ningún rack: revisá el plano, el ancho de pasillo o las separaciones.</p>}
    </div>
  )
}

/* ------------------------------ 6. Resumen ------------------------------ */

function SummaryStep({ depot }: { depot: Depot }) {
  // con varios módulos en el proyecto: cuántos hay puestos de cada uno
  const config = useDesigner((st) => st.config)
  const size = useMemo(() => moduleSize(config).size, [config])
  const list = moduleList(config)
  const byModule: [string, string][] = list.length > 1 ? list.map((m) => {
    // módulo por módulo: en una fila puede haber módulos armados con otro que el de la fila
    let mods = 0, rows = 0
    for (const p of depot.layout.placements) {
      const k = (p.pair ? 2 : 1)
      const n = Array.from({ length: p.modules }, (_, i) => moduleTypeAt(p, i, size)).filter((t) => t === m.id).length
      mods += n * k
      if (n) rows += k
    }
    return [`Módulo ${m.name}`, `${fmt(mods)} en ${plural(rows, 'fila', 'filas')} · ${kg(m.spec.palletWeight ?? config.palletWeight)} por ${m.spec.shelving ? 'estante' : m.spec.loadKind === 'manual' ? 'estante (carga manual)' : 'pallet'}`]
  }) : []
  // el desglose de la obra entera: pórticos con sus columnas, bases y riendas, vigas, etc.
  const b = useMemo(() => depotBreakdown(depot.racks, (r) => {
    const id = typeOf(r.placement, size) ?? defaultModuleId(config)
    return { id, name: list.find((m) => m.id === id)?.name ?? id }
  }), [depot.racks, size, config]) // eslint-disable-line react-hooks/exhaustive-deps -- list sale de config
  const project = useProject((st) => st.current?.name) ?? 'Depósito'
  const plan = usePlan((st) => st.plan)
  const toast = useToast()
  const input = () => ({ project, area: planArea(plan.outline), breakdown: { ...b, braces: depot.braces }, materials: depot.materials })
  const file = `desglose-${project.toLowerCase().replace(/[^a-z0-9áéíóúñü]+/gi, '-').replace(/^-|-$/g, '') || 'deposito'}`
  return (
    <div className="cot-fields">
      <h3 className="desglose__title">Desglose de la obra</h3>
      <KeyValue items={[
        [rowsTitle(depot.racks), fmt(b.rows)],
        ['Módulos', `${fmt(b.modules)} (${fmt(b.initial)} iniciales + ${fmt(b.extra)} adicionales)`],
        ...byModule,
        ...((b.frames || !b.shelves ? [['Pórticos', b.frameGroups.length > 1 ? `${fmt(b.frames)} en ${b.frameGroups.length} medidas` : fmt(b.frames)],
        ['Columnas', fmt(b.columns)],
        ['Bases', fmt(b.bases)],
        ['Riendas diagonales', fmt(b.diagonals)],
        ['Riendas horizontales', fmt(b.horizontals)]] : []) as [string, string][]),
        ...(b.stubs ? [['Micro tramos de columna', fmt(b.stubs)] as [string, string]] : []),
        ...(b.arms ? [['Ménsulas de penetrable', fmt(b.arms)], ['Rieles de penetrable', fmt(b.rails)]] as [string, string][] : []),
        ...((b.beams || !b.shelves ? [['Vigas', b.beamGroups.length > 1 ? `${fmt(b.beams)} en ${b.beamGroups.length} largos` : fmt(b.beams)],
        ['Pasadores de seguridad', fmt(b.safetyPins)]] : []) as [string, string][]),
        ...((b.shelves ? [['Estantes', fmt(b.shelves)], ['Columnas de estantería', fmt(b.shelfColumns)], ['Cruces de estantería', fmt(b.crosses)]] : []) as [string, string][]),
        ['Anclajes al piso', fmt(b.anchorBolts)],
        ...(depot.braces.length ? [['Arriostres sobre el pasillo', `${fmt(depot.braces.length)} (${metrosNum(depot.braces.reduce((a, x) => a + x, 0))} m en total)`] as [string, string]] : []),
        ...placeRows(depot.racks).filter(([k]) => k !== 'Estantes').map(([k, n]): [string, string] => [k, fmt(n)]),
        ['Capacidad estimada', kg(depot.capacity)],
      ]} />
      {/* cada medida de pórtico y cada largo de viga en su línea: con racks de distinto fondo, alto o largo de viga, se ve cuántos van de cada una */}
      {b.frameGroups.length > 0 && (
        <div className="desglose">
          <span className="field__label">Pórticos por medida</span>
          <ul>
            {b.frameGroups.map((g) => (
              <li key={`${g.front}-${g.back}-${g.mid ?? ''}-${g.bays.join('+')}-${g.upright}`}>
                <strong>{fmt(g.frames)} × {g.front === g.back ? mm(g.front) : `${mm(g.front)} / ${mm(g.back)}`} de alto · {mm(g.depth)} de fondo{g.bays.length > 1 && ` · triple (${g.bays.map(mm).join(' + ')})`}</strong>
                <span>{g.upright} · {fmt(g.columns)} columnas · {fmt(g.bases)} bases · {fmt(g.diagonals)} riendas diagonales de {lengthsOf(g.bays, diagonalLength)} mm · {fmt(g.horizontals)} horizontales de {lengthsOf(g.bays, horizontalLength)} mm{g.stubs > 0 && ` · ${fmt(g.stubs)} micro tramos`}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {b.shelfGroups.length > 0 && (
        <div className="desglose">
          <span className="field__label">Estantes por medida</span>
          <ul>{b.shelfGroups.map((g) => <li key={g.name}><strong>{fmt(g.shelves)}</strong><span>{g.name}</span></li>)}</ul>
        </div>
      )}
      {b.beamGroups.length > 0 && (
        <div className="desglose">
          <span className="field__label">Vigas por largo</span>
          <ul>
            {b.beamGroups.map((g) => (
              <li key={`${g.beam}-${g.length}`}>
                <strong>{fmt(g.beams)} × {mm(g.length)}</strong>
                <span>{g.beam}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Button icon={Printer} variant="primary" block onClick={() => { if (!openReport(input())) toast.error('El navegador bloqueó la ventana nueva: permití las ventanas emergentes para este sitio.') }}>
        Ver e imprimir el desglose (PDF)
      </Button>
      <Button icon={Download} onClick={() => downloadReportCsv(input(), file)} block>Descargar el desglose (Excel)</Button>
      <details className="plan-more">
        <summary>Lista de materiales completa</summary>
        <MaterialsList lines={depot.materials} />
        <Button icon={Download} variant="ghost" onClick={() => downloadMaterials(depot.materials, `materiales-deposito-${depot.positions}-posiciones`)} block>Descargar sólo la lista (CSV)</Button>
      </details>
      <SaveAtEnd />
    </div>
  )
}

/** Al final del recorrido: guardar el proyecto (si ya es un proyecto, dice que está guardado). */
function SaveAtEnd() {
  const user = useAuth((s) => s.user)
  const { current, status } = useProject()
  if (!canEdit(user)) return null
  const saved = !!current && status === 'saved'
  const toast = useToast()
  const [link, setLink] = useState('')
  const { save, dialog } = useSaveWithFeedback()
  const sendToClient = async () => {
    if (!current) return
    try {
      // el link muestra lo guardado: con cambios sin guardar, primero se guardan
      if (status !== 'saved' && (await saveNow()) !== 'saved') { toast.error('Primero guardá los cambios: el link muestra lo que está guardado.'); return }
      const code = await clientLinkCode(current.id, true)
      if (!code) return
      const url = clientLink(code)
      setLink(url)
      try { await navigator.clipboard.writeText(url); toast.ok('Link para el cliente copiado.') } catch { toast.ok('Link listo: copialo del cuadro de abajo.') }
    } catch (e) { toast.error(e instanceof CloudError ? e.message : 'No se pudo armar el link.') }
  }
  return (
    <>
      <Button variant="primary" icon={Save} onClick={() => (current ? void save() : requestSave())} disabled={saved} block>{current ? (saved ? 'Proyecto guardado' : 'Guardar los cambios') : 'Guardar como proyecto'}</Button>
      <p className="muted small">{current ? `Se guarda en "${current.name}". También con Ctrl+S o el disquete de arriba.` : 'Todavía no es un proyecto: ponele un nombre y queda en Proyectos.'}</p>
      {dialog}
      {/* terminado el proyecto: un link para que el cliente lo vea sin poder tocar nada */}
      {current && <>
        <Button icon={Eye} onClick={sendToClient} block>Link para el cliente (solo ver)</Button>
        {link && <div className="proj__share proj__share--client">
          <p><b>Link copiado.</b> Mandáselo al cliente: se le abre en 3D (también puede ver el plano), se mueve, pero no cambia ni marca nada.</p>
          <input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Link para el cliente" />
        </div>}
      </>}
    </>
  )
}

/* ------------------------------ Placa del depósito ------------------------------ */

/** Los números del depósito en una franja, arriba del plano. */
export function DepotStrip({ depot, area }: { depot: Depot; area: number }) {
  return (
    <dl className="depot-strip">
      {placeRows(depot.racks, 'Posiciones').map(([k, n]) => <div key={k}><dt>{k}</dt><dd>{fmt(n)}</dd></div>)}
      <div><dt>Filas</dt><dd>{fmt(depot.layout.rows)}</dd></div>
      <div><dt>Módulos</dt><dd>{fmt(depot.layout.modules)}</dd></div>
      <div><dt>Superficie</dt><dd>{fmt(Math.round(area))} m²</dd></div>
      <div className="depot-strip__strong"><dt>Capacidad</dt><dd>{kg(depot.capacity)}</dd></div>
    </dl>
  )
}

export function DepotPlate({ depot, area, compact }: { depot: Depot; area: number; compact?: boolean }) {
  const s = depot.sample, hasShelves = depot.racks.some((r) => r.structure.shelving)
  // cada módulo puede llevar otra carga: si los racks puestos no pesan todos igual, se dice de cuánto a cuánto
  const weights = depot.racks.flatMap((r) => [r.structure.config.palletWeight, ...(r.structure.config.levelWeights ?? []).filter((w): w is number => !!w)])
  const low = weights.length ? Math.min(...weights) : s.config.palletWeight, high = weights.length ? Math.max(...weights) : s.config.palletWeight
  return (
    <div className={`plate${compact ? ' plate--compact' : ''}`}>
      <span className="plate__rivet plate__rivet--tl" aria-hidden /><span className="plate__rivet plate__rivet--tr" aria-hidden />
      <span className="plate__rivet plate__rivet--bl" aria-hidden /><span className="plate__rivet plate__rivet--br" aria-hidden />
      <div className="plate__band"><span>Tu depósito</span><span className="plate__band-sub">{depotProducts(depot).replace(/^./, (c) => c.toUpperCase())}</span></div>
      <div className="plate__grid">
        {placeRows(depot.racks, 'Posiciones').map(([k, n]) => <div key={k} className="plate__figure"><span className="plate__figure-value">{fmt(n)}</span><span className="plate__figure-label">{k}</span></div>)}
        <div className="plate__figure"><span className="plate__figure-value">{fmt(depot.layout.rows)}</span><span className="plate__figure-label">{rowsTitle(depot.racks)}</span></div>
        <div className="plate__figure"><span className="plate__figure-value">{fmt(depot.layout.modules)}</span><span className="plate__figure-label">Módulos</span></div>
        {placeRows(depot.racks).length < 2 && <div className="plate__figure"><span className="plate__figure-value">{fmt(s.beamLevels)}</span><span className="plate__figure-label">{s.shelving ? 'Estantes por módulo' : s.driveIn ? (s.config.floorStorage ? 'Niveles + piso' : 'Niveles') : s.config.floorStorage ? 'Vigas + piso' : 'Vigas'}</span></div>}
      </div>
      <dl className="plate__rows">
        <div className="plate__row"><dt>Superficie</dt><dd>{fmt(Math.round(area))} m²</dd></div>
        <div className="plate__row"><dt>{s.shelving ? 'Estantería' : 'Rack'}</dt><dd>{metrosNum(s.config.width)} × {metrosNum(s.config.depth)} × {metros(s.config.height)}</dd></div>
        <div className="plate__row"><dt>Carga por {!hasShelves ? 'pallet' : depot.racks.every((r) => r.structure.shelving) ? 'estante' : 'pallet o estante'}</dt><dd>{low === high ? kg(low) : `${fmt(low)} a ${kg(high)}`}</dd></div>
        <div className="plate__row plate__row--strong"><dt>Capacidad total estimada</dt><dd>{kg(depot.capacity)}</dd></div>
      </dl>
      <div className="plate__foot">{s.shelving ? s.beam.name : `${s.upright.name} · ${s.beam.name} · Pallet ${s.pallet.name}`}</div>
    </div>
  )
}
