/**
 * Visor del depósito: el plano (2D, editable) o el depósito en 3D (también editable: se toca y
 * se arrastra), con los racks ubicados si los hay. Lo seleccionado tiene su barra de acciones.
 */
import { StackerIcon } from './PlanAnnotations'
import { configFor, moduleList, beamLevelsOf, levelsLabel, levelWord, productName } from '../../shared/rack/modules'
import { SHELVING } from '../../shared/rack/shelving'
import { Camera, PaintRoller, Grid3x3, Ruler, AlertTriangle, ArrowDown, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, Box, ChevronsDown, ChevronsUp, Crosshair, Move, Undo2, Redo2, Lock, LockOpen, ChevronDown, ChevronRight, Combine, Copy, Focus, Footprints, Forklift, Link2, MessageSquare, PersonStanding, Scissors, Map as MapIcon, Maximize2, Package, RotateCw, Trash2 } from 'lucide-react'
import { rackNames } from './PlanNotes'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PlacedRack } from '../../shared/plan/depot'
import { hideDim, rotateFigure, removeItem, removeVertex, setEdgeHeight } from '../../shared/plan/edit'
import { itemsOf, removeItems } from '../../shared/plan/selection'
import { duplicateWithin, fitPlacement, freezeRacks, joinRacks, mapRacks, rackSelection, removeRacks, selectedRackIds, moveRack, nearestWall, rackDims, rotateRack, setRackAngle, setRackModules, setRackPair, snapRackToWall, splitRack, typeOf } from '../../shared/plan/racks'
import { outlinePolygon, planBounds, pointInPolygon } from '../../shared/plan/geometry'
import { placementAngle, placementCenter, placementRect } from '../../shared/plan/layout'
import { metros } from '../../shared/units'
import { NumberStepper } from '../components/fields'
import type { PickItem, Plan, PlanSelection, RackPlacement } from '../../shared/plan/types'
import { isFigure } from '../../shared/plan/types'
import { Field, Segmented, Select, Spinner } from '../components/ui'
import { PlanEditor, type PlanRackLayer } from './PlanEditor'
import { PlanPanel } from './PlanPanel'
import { PaintBar } from './PaintFields'
import { SpacingFields } from './SpacingFields'
import { DIM_KINDS, usePlan } from './planStore'
import { flyBridge, isFlying, type FlyKey } from './fly'
import { photoBridge } from './photos'
import { downloadPhoto, planPng } from './exportPlan'
import { RackParts, WallTieNote, removePickedPiece } from './RackParts'
import { isTouchScreen } from '../three/touchNav'
import { Joystick, TouchCoach, TouchPad } from '../three/TouchUi'
import type { RackConfiguration } from '../../shared/rack/types'

const Plan3D = lazy(() => import('./Plan3D').then((x) => ({ default: x.Plan3D })))

/** Con muchos pallets el 3D se pone pesado: arriba de este número arrancan ocultos. */
const MANY_PALLETS = 5000

export function PlanStage({ rackLayer, racks, summary, reserveRight }: { rackLayer?: PlanRackLayer; racks?: PlacedRack[]; summary?: ReactNode; /** Píxeles a la derecha que tapa un panel suelto (el plano se encuadra dejándolos libres). */ reserveRight?: number }) {
  const { view3d: want3d, setView3d, plan, isolate, setIsolate, selection, walk, setWalk, tool, setTool, symbolKind, setSymbolKind, lock3d, setLock3d, flyMode, setFlyMode, allDims, setAllDims, showWeights, setShowWeights, showNotes, setShowNotes, photoMode, setPhotoMode } = usePlan()
  // figuras para ver la escala: se elige cuál y se toca el piso (en el plano o en el 3D) donde va
  const placing = tool === 'symbol' && isFigure(symbolKind) ? symbolKind : null
  // herramienta Arriostre: se prende y se tocan racks (del lado del pasillo) para poner o sacar arriostres
  const braceNote = usePlan((s) => s.braceNote)
  // aviso corto arriba del plano: se va solo a los 6 segundos
  const notice = usePlan((s) => s.notice)
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => usePlan.getState().setNotice(null), 6000)
    return () => clearTimeout(t)
  }, [notice])
  const braceTool = () => { setTool(tool === 'brace' ? 'select' : 'brace'); setWalk(null) }
  // la herramienta Arriostre vive en el paso Arriostres (ahí arranca prendida)
  const flowStep = usePlan((s) => s.flowStep)
  const bracePick = usePlan((s) => s.bracePick)
  const place = (kind: 'persona' | 'autoelevador' | 'apilador') => { if (placing === kind) setTool('select'); else { setSymbolKind(kind); setTool('symbol'); setWalk(null) } }
  // vista a pie: arranca en un lugar libre (un pasillo) cerca del centro, mirando a lo largo
  const startWalk = () => {
    if (walk) { setWalk(null); return }
    const spot = freeSpot(plan, rackLayer?.racks ?? [])
    // mirando a lo largo del pasillo (como van las filas), hacia el lado más largo del depósito
    const b = planBounds(plan), alongX = (rackLayer?.racks[0]?.orientation ?? 'x') === 'x'
    const yaw = alongX ? (spot.x < (b.minX + b.maxX) / 2 ? -Math.PI / 2 : Math.PI / 2) : (spot.y < (b.minY + b.maxY) / 2 ? Math.PI : 0)
    setWalk({ ...spot, yaw, pitch: 0 })
    setTool('select')
    setView3d(true)
  }
  // sin depósito todavía no hay nada que ver en 3D: se queda en el plano
  const empty = plan.outline.points.length < 3
  const view3d = want3d && !empty
  const [fit, setFit] = useState(0)
  const fitTick = usePlan((s) => s.fitTick)
  const viewOnly = usePlan((s) => s.viewOnly)
  const pallets = (racks ?? []).reduce((n, r) => n + r.structure.pallets.length, 0)
  const [loads, setLoads] = useState<boolean | null>(null)
  // el 3D se maneja como un dron (el mouse apunta, "Adelante" va para allá), salvo a pie o viendo un rack solo
  // con pantalla táctil (celular o tablet) la ayuda habla de los dedos
  const touchScreen = isTouchScreen()
  const fly = usePlan(isFlying)
  // con el dedo ya están las flechitas y los gestos: la otra manera de volar es para el mouse y el teclado
  const arrows = fly && !touchScreen && flyMode === 'flechas'
  // con muchos racks el 3D va en lote y las cajas no pesan: se ven siempre; con pocos racks muy largos, sólo si no son demasiadas
  // viendo un rack solo, los pallets se ven siempre (son pocos)
  const isoOn = !!isolate?.length && !!racks?.some((r) => isolate.includes(r.placement.id))
  const showLoads = loads ?? (isoOn || (racks?.length ?? 0) > 30 || pallets <= MANY_PALLETS)
  const selIds = selectedRackIds(selection)
  useKeys3d(view3d, rackLayer, racks)
  // modo foto (en el plano y en el 3D): el escenario ocupa toda la pantalla; el plano se vuelve a encuadrar al entrar
  const photoOn = photoMode && !empty
  useEffect(() => { if (photoOn) setFit((n) => n + 1) }, [photoOn])
  return (
    <section className={`plan-stage${photoOn ? ' plan-stage--photo' : ''}`} aria-label={view3d ? 'Depósito en 3D' : 'Plano del depósito'}>
      <div className="plan-stage__bar">
        {!empty && <Segmented label="Vista" value={view3d ? '3d' : '2d'} onChange={(v) => setView3d(v === '3d')}
          options={[{ value: '2d', label: <><MapIcon size={15} aria-hidden /> Plano</> }, { value: '3d', label: <><Box size={15} aria-hidden /> 3D</> }]} />}
        {!view3d && !empty && <button type="button" className="vp-btn" onClick={() => setFit((n) => n + 1)}><Maximize2 size={14} aria-hidden /> Encuadrar</button>}
        {!empty && <>
          <button type="button" className={`vp-btn${walk && view3d ? ' is-active' : ''}`} aria-pressed={!!walk && view3d} onClick={startWalk} title="Recorrer el depósito a la altura de los ojos de una persona"><Footprints size={14} aria-hidden /> A&nbsp;pie</button>
          {/* todas las cotas de los racks en el 3D: largo, alto, fondo y lo libre en cada punta */}
          {view3d && <button type="button" className={`vp-btn${allDims ? ' is-active' : ''}`} aria-pressed={allDims} onClick={() => setAllDims(!allDims)}
            title="Ver todas las medidas: el largo, el alto y el fondo de cada rack, los pasillos y lo libre en cada punta hasta el rack siguiente o la pared">
            <Ruler size={14} aria-hidden /> Cotas
          </button>}
          {view3d && <DimKindsMenu />}
          <button type="button" className="vp-btn" onClick={() => setPhotoMode(true)} title={view3d ? 'Modo foto: se esconde toda la interfaz (paneles, grilla, cotas y carteles) y el depósito queda limpio para recorrerlo y sacar capturas. Esc sale.' : 'Modo foto: se esconde toda la interfaz y la grilla, y el plano queda limpio para sacar capturas; «Sacar foto» lo baja en PNG. Esc sale.'}><Camera size={14} aria-hidden /> Foto</button>
          {!viewOnly && <>
          <button type="button" className={`vp-btn vp-btn--icon${placing === 'persona' ? ' is-active' : ''}`} aria-pressed={placing === 'persona'} onClick={() => place('persona')} title="Poner una persona para ver la escala" aria-label="Poner una persona para ver la escala"><PersonStanding size={16} aria-hidden /></button>
          <button type="button" className={`vp-btn${tool === 'text' ? ' is-active' : ''}`} aria-pressed={tool === 'text'} onClick={() => { setTool(tool === 'text' ? 'select' : 'text'); setWalk(null) }}
            title="Poner un texto o un comentario: tocá donde va. Se ve en el plano y en el 3D.">
            <MessageSquare size={14} aria-hidden /> Texto
          </button>
          <button type="button" className={`vp-btn${tool === 'paint' ? ' is-active' : ''}`} aria-pressed={tool === 'paint'} onClick={() => { setTool(tool === 'paint' ? 'select' : 'paint'); setWalk(null) }}
            title="Pintura de piso: dibujar líneas en el piso, con su color y su ancho" ><PaintRoller size={14} aria-hidden /> Pintar</button>
          {rackLayer && !!rackLayer.racks.length && flowStep === 'arriostres' && (
            <button type="button" className={`vp-btn${tool === 'brace' ? ' is-active' : ''}`} aria-pressed={tool === 'brace'} onClick={braceTool}
              title="Poner arriostres: tocá una columna (los puntos marcados) y después la otra punta. Apagado, se eligen y se mueven las cosas como siempre.">
              <Link2 size={14} aria-hidden /> Arriostre
            </button>
          )}
          <button type="button" className={`vp-btn vp-btn--icon${placing === 'autoelevador' ? ' is-active' : ''}`} aria-pressed={placing === 'autoelevador'} onClick={() => place('autoelevador')} title="Poner un autoelevador para ver la escala" aria-label="Poner un autoelevador para ver la escala"><Forklift size={16} aria-hidden /></button>
          <button type="button" className={`vp-btn vp-btn--icon${placing === 'apilador' ? ' is-active' : ''}`} aria-pressed={placing === 'apilador'} onClick={() => place('apilador')} title="Poner un apilador eléctrico (con timón o con operador a bordo)" aria-label="Poner un apilador eléctrico (con timón o con operador a bordo)"><StackerIcon size={16} aria-hidden /></button>
          </>}
        </>}
        {view3d && !walk && !viewOnly && (
          <button type="button" className={`vp-btn${lock3d ? '' : ' is-active'}`} aria-pressed={!lock3d} onClick={() => setLock3d(!lock3d)}
            title={lock3d ? 'La edición está bloqueada: nada se mueve al arrastrar. Tocá para poder mover cosas.' : 'Se pueden mover cosas arrastrando. Tocá para bloquear y sólo mirar.'}>
            {lock3d ? <><Lock size={14} aria-hidden /> Bloqueado</> : <><LockOpen size={14} aria-hidden /> Editando</>}
          </button>
        )}
        {view3d && !!racks?.length && (<>
          <label className="plan-snap plan-stage__loads"><input type="checkbox" checked={showLoads} onChange={(e) => setLoads(e.target.checked)} /> <Package size={14} aria-hidden /> {racks?.length && racks.every((r) => r.structure.shelving) ? 'Ver carga' : 'Ver pallets'}</label>
          {showLoads && <label className="plan-snap plan-stage__loads" title="El cartel con el peso en cada pallet"><input type="checkbox" checked={showWeights} onChange={(e) => setShowWeights(e.target.checked)} /> Ver pesos</label>}
          {showLoads && <label className="plan-snap plan-stage__loads" title="El nombre de cada pallet"><input type="checkbox" checked={showNotes} onChange={(e) => setShowNotes(e.target.checked)} /> Ver nombres</label>}
        </>)}
        {view3d && selIds.length > 0 && !isoOn && (
          <button type="button" className="vp-btn" onClick={() => setIsolate(selIds)}><Focus size={14} aria-hidden /> Ver solo {selIds.length === 1 ? 'este rack' : `estos ${selIds.length}`}</button>
        )}
        {summary && <div className="plan-stage__summary">{summary}</div>}
      </div>
      <div className="plan-stage__body">
        {view3d
          ? <Suspense fallback={<Spinner />}><Plan3D key={fitTick} cameraStamp={fitTick} plan={plan} racks={racks} showLoads={showLoads} issues={rackLayer?.issues} size={rackLayer?.size} /></Suspense>
          : <PlanEditor fitRequest={fit + fitTick} rackLayer={rackLayer} reserveRight={reserveRight} />}
        {photoOn && <PhotoBar view3d={view3d} />}
        {view3d && isoOn && (
          <div className="iso-pill" role="status">
            <span>Viendo solo {isolate!.length === 1 ? 'este rack' : `estos ${isolate!.length} racks`}</span>
            <button type="button" onClick={() => setIsolate(null)}>Ver todos</button>
          </div>
        )}
        {view3d && walk && (
          <div className="walk" role="group" aria-label="Vista a pie">
            <div className="iso-pill walk__pill" role="status">
              <span>Vista a pie · ojos a 1,65 m</span>
              <button type="button" onClick={() => setWalk(null)}>Salir</button>
            </div>
            {touchScreen
              // en el celular: el joystick camina (adelante, atrás y de costado) y el otro dedo mira
              ? <>
                <Joystick label="Caminar: arrastrá la perilla hacia donde querés ir" onMove={(x, y, dt) => usePlan.getState().walkBy(y * 2200 * dt, 0, x * 1500 * dt)} />
                <TouchCoach id="pie">Joystick para caminar · arrastrá el dedo para mirar</TouchCoach>
              </>
              // con mouse: las flechas, que mientras se las mantiene apretadas caminan (o giran) sin parar
              : <>
                <div className="walk__pad">
                  <WalkBtn move={1} turn={0} label="Avanzar"><ArrowUp size={24} aria-hidden /></WalkBtn>
                  <WalkBtn move={0} turn={1} label="Girar a la izquierda"><ArrowLeft size={24} aria-hidden /></WalkBtn>
                  <WalkBtn move={-1} turn={0} label="Retroceder"><ArrowDown size={24} aria-hidden /></WalkBtn>
                  <WalkBtn move={0} turn={-1} label="Girar a la derecha"><ArrowRight size={24} aria-hidden /></WalkBtn>
                </div>
                <p className="plan-stage__hint">Mantené apretadas las flechas (o WASD) para caminar · arrastrá para mirar · clic en el piso para ir hasta ahí · Esc sale</p>
              </>}
          </div>
        )}
        {view3d && fly && <>
          {/* con mouse: la cruz del medio marca hacia dónde se va con "Adelante"; con el dedo se gira, se pellizca y se arrastra, sin botones */}
          {!touchScreen && !arrows && <span className="fly__aim" aria-hidden />}
          <div className={`fly${arrows ? ' fly--arrows' : ''}`} role="group" aria-label="Vuelo por el depósito">
            {arrows && <div className="fly__pad">
              {ARROWS.map(({ k, icon, text, hint, keys }) => <FlyBtn key={k} k={k} label={`${hint} (${keys})`}>{icon}<span>{text}</span></FlyBtn>)}
            </div>}
            {!touchScreen && !arrows && <>
              <FlyBtn k="forward" label="Adelante: hacia donde estás mirando"><ArrowUp size={18} aria-hidden /> Adelante</FlyBtn>
              <FlyBtn k="back" label="Atrás"><ArrowDown size={18} aria-hidden /> Atrás</FlyBtn>
            </>}
            {touchScreen && <button type="button" className="fly__aimbtn" onClick={() => flyBridge.aim?.()} title={selIds.length ? 'Ir hasta el rack elegido y mirarlo' : 'Mirar los racks'}><Crosshair size={18} aria-hidden /> Apuntar al rack</button>}
            <button type="button" className="fly__home" onClick={() => flyBridge.home?.()} title="Volver a ver todo el depósito">Ver todo</button>
            {!touchScreen && <button type="button" className="fly__home" onClick={() => setFlyMode(arrows ? 'mira' : 'flechas')}
              title={arrows ? 'Volver a la manera de siempre: apuntás con el mouse y "Adelante" va hacia la cruz del medio' : 'Otra manera de moverse: flechas para adelante, atrás, subir y bajar, sin tener que apuntar'}>
              {arrows ? <><Crosshair size={16} aria-hidden /> Usar la mira</> : <><Move size={16} aria-hidden /> Usar flechas</>}
            </button>}
          </div>
          {/* con el dedo: flechitas para moverse (más fáciles que los gestos), junto con los gestos */}
          {touchScreen && <TouchPad hold={(k, on) => flyBridge.hold?.(k, on)} label="Moverse por el depósito" />}
          {touchScreen && !isoOn && <TouchCoach id="deposito">Un dedo apunta a dónde mirás · abrí dos dedos para avanzar, cerralos para retroceder · "Apuntar al rack" te lleva hasta él</TouchCoach>}
        </>}
        {placing && <p className="plan-stage__hint plan-stage__hint--place">Tocá el piso donde va {placing === 'persona' ? 'la persona' : placing === 'apilador' ? 'el apilador' : 'el autoelevador'}{view3d ? '' : ' (después miralo en 3D)'} · Esc termina</p>}
        {tool === 'paint' && !photoOn && <PaintBar in3d={view3d} raised={arrows} />}
        {notice && <p className="plan-stage__notice" role="alert"><AlertTriangle size={15} aria-hidden /> {notice}</p>}
        {tool === 'brace' && <p className="plan-stage__hint plan-stage__hint--place">{braceNote ?? (bracePick ? 'Ahora tocá la otra punta: la columna de enfrente, una columna del edificio o la pared · Esc cancela' : 'Tocá una columna (los puntos marcados): de ahí sale el arriostre. Después tocá la otra punta')}</p>}
        {tool === 'text' && view3d && <p className="plan-stage__hint plan-stage__hint--place">Tocá el piso donde va el comentario: después escribís lo que dice en el panel "Editando" · Esc termina</p>}
        {tool === 'rackpaste' && view3d && <p className="plan-stage__hint plan-stage__hint--place">Tocá el piso donde va la copia · Esc termina</p>}
        {tool === 'object' && view3d && <p className="plan-stage__hint plan-stage__hint--place">{usePlan.getState().placeObject?.id ? 'Tocá el piso donde va el objeto (podés poner varios) · Esc termina' : 'Tocá el piso donde va la escalera · Esc termina'}</p>}
        {view3d && !isoOn && !walk && !placing && tool !== 'rackpaste' && tool !== 'object' && tool !== 'brace' && tool !== 'text' && tool !== 'paint' && (
          <p className="plan-stage__hint">{touchScreen
            ? 'Un dedo apunta a dónde mirás · abrí dos dedos para avanzar y cerralos para retroceder · las flechas también te mueven · doble toque va hasta ahí'
            : arrows
            ? `Mantené apretadas las flechas de abajo · teclado: W y S adelante y atrás, ↑ y ↓ subir y bajar, ← y → girar · arrastrá para mirar${viewOnly || lock3d ? ' · doble clic en un rack para ir hasta él' : ' · tocá algo para elegirlo y arrastralo para moverlo'}`
            : viewOnly || lock3d
            ? 'Arrastrá para apuntar (también para arriba) · Adelante (o W) va hacia la cruz · la rueda avanza hacia el mouse · doble clic en un rack para ir hasta él'
            : 'Tocá algo para elegirlo y arrastralo para moverlo · con el rack elegido, otro toque elige una viga o una columna (Supr la saca) · arrastrá el fondo para apuntar · Adelante (o W) va hacia la cruz'}</p>
        )}
      </div>
    </section>
  )
}

/**
 * MODO FOTO: la única interfaz a la vista. "Sacar foto" baja la vista tal como está (JPG, igual que una
 * captura de pantalla pero sin nada encima); se navega como siempre (arrastrar, rueda, W/S o las flechas).
 */
function PhotoBar({ view3d }: { view3d: boolean }) {
  const { photoGrid, setPhotoGrid, photoDims, setPhotoDims } = usePlan()
  const [n, setN] = useState(0)
  const [flash, setFlash] = useState('')
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(''), 2200); return () => clearTimeout(t) }, [flash])
  // Esc sale (también en el plano, donde no corren las teclas del 3D)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') usePlan.getState().setPhotoMode(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const snap = async () => {
    // en el 3D, la vista tal como está (JPG); en el plano, el plano limpio entero (PNG)
    const url = view3d ? photoBridge.snap?.() : await planPng(usePlan.getState().plan)
    if (!url) return
    const k = n + 1
    setN(k)
    const d = new Date(), pad = (x: number) => String(x).padStart(2, '0')
    await downloadPhoto(url, `${view3d ? 'foto' : 'plano'}-${k}-deposito-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.${view3d ? 'jpg' : 'png'}`)
    setFlash(`${view3d ? 'Foto' : 'Plano'} ${k} guardad${view3d ? 'a' : 'o'}`)
  }
  return (
    <div className="photo-bar" role="group" aria-label="Modo foto">
      <button type="button" className="photo-bar__snap" onClick={snap} title={view3d ? 'Baja la vista tal como está, en JPG' : 'Baja el plano limpio, en PNG'}><Camera size={18} aria-hidden /> {view3d ? 'Sacar foto' : 'Bajar el plano (PNG)'}</button>
      <button type="button" className={`photo-bar__toggle${photoDims ? ' is-active' : ''}`} aria-pressed={photoDims} onClick={() => setPhotoDims(!photoDims)} title="Sumar o sacar las medidas"><Ruler size={15} aria-hidden /> Medidas</button>
      <button type="button" className={`photo-bar__toggle${photoGrid ? ' is-active' : ''}`} aria-pressed={photoGrid} onClick={() => setPhotoGrid(!photoGrid)} title="Sumar o sacar la grilla del fondo"><Grid3x3 size={15} aria-hidden /> Grilla</button>
      {flash && <span className="photo-bar__flash" role="status">{flash}</span>}
      <button type="button" className="photo-bar__exit" onClick={() => usePlan.getState().setPhotoMode(false)} title="Volver a la interfaz (también con Esc)">Salir</button>
    </div>
  )
}

/**
 * Una flecha de la vista a pie: mientras se la mantiene apretada se camina (move: 1 adelante, -1 atrás)
 * o se gira (turn: 1 a la izquierda, -1 a la derecha), parejo, sin saltos. Un toque corto da un paso.
 */
function WalkBtn({ move, turn, label, children }: { move: number; turn: number; label: string; children: ReactNode }) {
  const timer = useRef(0), raf = useRef(0)
  const stop = () => { window.clearTimeout(timer.current); cancelAnimationFrame(raf.current); raf.current = 0 }
  const go = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    stop()
    let last = performance.now()
    // unos 2 m por segundo caminando y unos 70° por segundo girando
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now
      usePlan.getState().walkBy(move * 2000 * dt, turn * 1.2 * dt)
      raf.current = requestAnimationFrame(tick)
    }
    usePlan.getState().walkBy(move * 120, turn * 0.06)
    raf.current = requestAnimationFrame(tick)
  }
  useEffect(() => stop, [])
  return (
    <button type="button" aria-label={label} title={label} onPointerDown={go} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') usePlan.getState().walkBy(move * 600, turn * Math.PI / 12) }}>
      {children}
    </button>
  )
}

/** Las flechas de la otra manera de volar, en el orden en que van: arriba y abajo, y a la derecha subir y bajar. */
const ARROWS: { k: FlyKey; icon: ReactNode; text: string; hint: string; keys: string }[] = [
  { k: 'turnLeft', icon: <Undo2 size={18} aria-hidden />, text: 'Girar', hint: 'Girar a la izquierda', keys: 'tecla ←' },
  { k: 'forward', icon: <ArrowUp size={20} aria-hidden />, text: 'Adelante', hint: 'Adelante, a la misma altura', keys: 'tecla W' },
  { k: 'turnRight', icon: <Redo2 size={18} aria-hidden />, text: 'Girar', hint: 'Girar a la derecha', keys: 'tecla →' },
  { k: 'up', icon: <ChevronsUp size={20} aria-hidden />, text: 'Subir', hint: 'Subir', keys: 'tecla ↑' },
  { k: 'left', icon: <ArrowLeft size={20} aria-hidden />, text: 'Izquierda', hint: 'Correrse a la izquierda', keys: 'tecla A' },
  { k: 'back', icon: <ArrowDown size={20} aria-hidden />, text: 'Atrás', hint: 'Atrás, a la misma altura', keys: 'tecla S' },
  { k: 'right', icon: <ArrowRight size={20} aria-hidden />, text: 'Derecha', hint: 'Correrse a la derecha', keys: 'tecla D' },
  { k: 'down', icon: <ChevronsDown size={20} aria-hidden />, text: 'Bajar', hint: 'Bajar', keys: 'tecla ↓' },
]

/** Un botón del vuelo: mientras se lo mantiene apretado, la cámara se mueve. */
function FlyBtn({ k, label, children }: { k: FlyKey; label: string; children: ReactNode }) {
  const stop = () => flyBridge.hold?.(k, false)
  return (
    <button type="button" className="fly__btn--move" aria-label={label} title={label}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); flyBridge.hold?.(k, true) }}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      // con el teclado (Enter o espacio): un empujón corto
      onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { flyBridge.hold?.(k, true); window.setTimeout(stop, 220) } }}>
      {children}
    </button>
  )
}

/**
 * Un lugar libre para pararse: el punto más cerca del centro del depósito que queda adentro y a más
 * de 60 cm de cualquier rack (o sea, en un pasillo).
 */
function freeSpot(plan: Plan, racks: RackPlacement[]): { x: number; y: number } {
  const b = planBounds(plan)
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2
  const poly = outlinePolygon(plan.outline, 300)
  const rects = racks.map(placementRect)
  const free = (x: number, y: number) => pointInPolygon({ x, y }, poly) && !rects.some((r) => x > r.x - 600 && x < r.x + r.w + 600 && y > r.y - 600 && y < r.y + r.h + 600)
  const max = Math.max(b.maxX - b.minX, b.maxY - b.minY)
  for (let d = 0; d <= max; d += 500)
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, x = Math.round(cx + Math.cos(a) * d), y = Math.round(cy + Math.sin(a) * d)
      if (free(x, y)) return { x, y }
    }
  return { x: Math.round(cx), y: Math.round(cy) }
}

/** Borra lo seleccionado (los racks automáticos se copian al plano antes de borrar uno). */
function removeSelection(p: Plan, sel: PlanSelection, layer?: PlanRackLayer): Plan {
  if (!sel) return p
  // una pared del contorno: se elimina (queda sin pared de ese lado)
  if (sel.kind === 'edge') return setEdgeHeight(p, sel.index, 0)
  // una cota automática: deja de verse (las demás siguen)
  if (sel.kind === 'cota') return hideDim(p, sel.id)
  if (sel.kind === 'vertex') return removeVertex(p, sel.index)
  if (sel.kind === 'rack' || sel.kind === 'racks') return removeRacks(freezeRacks(p, layer?.racks ?? []), selectedRackIds(sel))
  if (sel.kind === 'many') return removeItems(p, sel.items, layer?.racks ?? [])
  return removeItem(p, sel.kind, sel.id)
}

/** En 3D (el plano tiene los suyos): Supr borra, Ctrl+Z / Ctrl+Y deshacen y rehacen, Esc deselecciona. */
function useKeys3d(active: boolean, layer?: PlanRackLayer, racks?: PlacedRack[]) {
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return
      const s = usePlan.getState()
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) s.redo(); else s.undo() }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); s.redo() }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        // copiar los racks elegidos
        const ids = selectedRackIds(s.selection)
        const picked = (layer?.racks ?? []).filter((r) => ids.includes(r.id))
        if (picked.length) { e.preventDefault(); s.setClipRacks(picked) }
      }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') { if (s.clipRacks?.length) { e.preventDefault(); s.setTool('rackpaste') } }
      else if (e.key === 'Escape' && s.photoMode) s.setPhotoMode(false)
      else if (e.key === 'Escape') { if (s.tool === 'paint' && s.draft.length) s.setDraft([]); else if (s.tool === 'object') s.setPlaceObject(null); else if (s.tool !== 'select') s.setTool('select'); else if (!s.selection && s.isolate) s.setIsolate(null); else s.select(null) }
      // pintando el piso: Enter termina la línea y Retroceso saca el último punto
      else if (s.tool === 'paint' && e.key === 'Enter') { e.preventDefault(); s.finishPaint() }
      else if (s.tool === 'paint' && e.key === 'Backspace') { e.preventDefault(); s.setDraft(s.draft.slice(0, -1)) }
      else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && s.selection?.kind === 'symbol') {
        // R gira la persona o el autoelevador elegido (Mayús+R, para el otro lado)
        const id = s.selection.id
        s.commit((p) => rotateFigure(p, id, e.shiftKey ? -45 : 45))
      }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && s.piece && layer) {
        // con una pieza elegida (viendo el rack solo): se saca sólo esa pieza, no el rack entero
        e.preventDefault()
        const pr = racks?.find((x) => x.placement.id === s.piece!.rack)
        if (pr) removePickedPiece(s.piece, layer, pr.structure)
      }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && s.selection) {
        e.preventDefault()
        const sel = s.selection
        s.commit((p) => removeSelection(p, sel, layer))
        s.select(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, layer, racks])
}

/** Qué cotas se ven en el 3D: una lista para prender y apagar cada tipo (paredes, tabiques, pasillos, largo, fondo, alto, libre, propias). */
function DimKindsMenu() {
  const { dimKinds, setDimKind, showCotas, setShowCotas, allDims, setAllDims } = usePlan()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])
  const on = (k: string) => dimKinds[k as keyof typeof dimKinds] !== false
  const rackKind = (k: string) => ['largo', 'fondo', 'alto', 'libre'].includes(k)
  return (
    <div className="dim-menu" ref={ref}>
      <button type="button" className="vp-btn vp-btn--icon" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)} title="Elegir qué cotas se ven" aria-label="Elegir qué cotas se ven"><ChevronDown size={14} aria-hidden /></button>
      {open && (
        <div className="dim-menu__pop" role="group" aria-label="Qué cotas se ven">
          <label className="dim-menu__row dim-menu__row--all"><input type="checkbox" checked={showCotas} onChange={() => setShowCotas(!showCotas)} /><span>Todas las cotas</span></label>
          {DIM_KINDS.map((k) => (
            <label key={k.id} className="dim-menu__row">
              <input type="checkbox" checked={showCotas && on(k.id) && (!rackKind(k.id) || allDims)} disabled={!showCotas}
                onChange={(e) => { setDimKind(k.id, e.target.checked); if (e.target.checked && rackKind(k.id) && !allDims) setAllDims(true) }} />
              <span>{k.label}</span>
            </label>
          ))}
          <p className="muted small">Cada cota también se puede tocar y eliminar sola.</p>
        </div>
      )}
    </div>
  )
}

/**
 * Lo que se puede hacer con el rack seleccionado: módulos, simple o doble, girar, duplicar y borrar.
 * Va en el panel de la izquierda (arriba de todo) mientras el rack está seleccionado.
 */
/** Las medidas "de siempre" de un rack: las del módulo con el que está armado. */
function forModule(all: RackDefaults, type: string | undefined): RackDefaults {
  if (!all.config) return all
  const config = configFor(all.config, type)
  return { height: config.height, levels: config.levels, config }
}

export function RackEditor({ rackLayer, defaults: all }: { rackLayer: PlanRackLayer; defaults: RackDefaults }) {
  const { selection, commit, select, layout, plan } = usePlan()
  /** Medida escrita que no se pudo aplicar (el rack quedaría en un lugar prohibido). */
  const [rejected, setRejected] = useState<{ n: number; why: string } | null>(null)
  if (selection?.kind !== 'rack') return null
  const r = rackLayer.racks.find((x) => x.id === selection.id)
  if (!r) return null
  const placements = rackLayer.racks
  const size = rackLayer.size
  const base = freezeRacks(plan, placements)
  // el cambio se aplica siempre: si el rack queda pisando algo o afuera, se ve en rojo con el motivo
  const tryEdit = (fn: (p: Plan) => Plan): Plan | null => fn(base)
  const pair = tryEdit((p) => setRackPair(p, r.id, !r.pair))
  const rotated = tryEdit((p) => rotateRack(p, r.id))
  const dup = duplicateWithin(base, r.id, layout.aisle, size)
  // girado en ángulo: para seguir una pared en diagonal
  const angle = placementAngle(r)
  const wall = nearestWall(plan, placementCenter(r))
  const onWall = wall ? (snapRackToWall(base, r.id, layout.wallGap ?? 200, size).racks ?? []).find((q) => q.id === r.id) : undefined
  const alreadyOnWall = !!onWall && onWall.x === r.x && onWall.y === r.y && onWall.orientation === r.orientation && placementAngle(onWall) === angle
  const apply = (next: Plan | null) => { if (next) commit(() => next) }
  const noRoom = 'No entra: pisaría una zona libre o un pasillo'
  const issue = rackLayer.issues?.[r.id]
  // el módulo del proyecto con el que está armado: sus medidas son "las de siempre" de este rack
  const mods = all.config ? moduleList(all.config) : []
  const mine = typeOf(r, size) ?? mods[0]?.id
  const defaults = forModule(all, r.type)
  const lane = rackDims(r, size).lane
  const what = defaults.config ? productName(defaults.config) : ''
  return (
    <div className="plan-sel rack-editor">
      <h2 className="section-label">{what && what !== 'Selectivo' ? what : 'Rack'} {r.pair ? 'doble (espalda con espalda)' : 'simple'}</h2>
      <span className="muted small">{metros(fitPlacement(r, size).length)} × {metros(fitPlacement(r, size).depth)}</span>
      {issue && <p className="rack-editor__issue"><AlertTriangle size={14} aria-hidden /> {issue}</p>}
      {mods.length > 1 && (
        <Field label="Módulo" hint="Con qué módulo del proyecto está armado este rack.">{(id) => (
          <Select id={id} value={mine} onChange={(e) => { const next = tryEdit((p) => mapRacks(p, [r.id], (q) => fitPlacement({ ...q, type: e.target.value }, size))); if (next) { commit(() => next); setRejected(null) } else setRejected({ n: (rejected?.n ?? 0) + 1, why: 'Con ese módulo el rack no entra donde está.' }) }}>
            {mods.map((m) => <option key={m.id} value={m.id}>Módulo {m.name}{mods.some((x) => x.spec.driveIn || x.spec.shelving) ? ` · ${productName(m.spec).toLowerCase()}` : ''}</option>)}
          </Select>
        )}</Field>
      )}
      {/* todo escrito a mano: si el rack no entra ahí, no se aplica y se avisa */}
      <div key={`${r.id}-${rejected?.n ?? 0}`} className="rack-editor__fields">
        <NumberStepper label="Módulos" value={r.modules} min={1} max={120} step={1}
          onChange={(v) => { const next = tryEdit((p) => setRackModules(p, r.id, v)); if (next) { commit(() => next); setRejected(null) } else setRejected({ n: (rejected?.n ?? 0) + 1, why: noRoom }) }}
          hint={`1 inicial${r.modules > 1 ? ` + ${r.modules - 1} ${r.modules === 2 ? 'adicional' : 'adicionales'}` : ''}${r.pair ? ' en cada fila' : ''}`} />
        <div className="plan-xy">
          <NumberStepper label="X" meters value={r.x} min={-500_000} max={500_000} step={1000} typedStep={10}
            onChange={(x) => { const next = tryEdit((p) => moveRack(p, r.id, x, r.y)); if (next) { commit(() => next); setRejected(null) } else setRejected({ n: (rejected?.n ?? 0) + 1, why: 'Ahí no entra: pisaría una zona libre o un pasillo.' }) }} />
          <NumberStepper label="Y" meters value={r.y} min={-500_000} max={500_000} step={1000} typedStep={10}
            onChange={(y) => { const next = tryEdit((p) => moveRack(p, r.id, r.x, y)); if (next) { commit(() => next); setRejected(null) } else setRejected({ n: (rejected?.n ?? 0) + 1, why: 'Ahí no entra: pisaría una zona libre o un pasillo.' }) }} />
        </div>
      </div>
      {rejected && <p className="rack-editor__issue"><AlertTriangle size={14} aria-hidden /> {rejected.why}</p>}
      <div className="rack-editor__fields rack-editor__angle">
        <NumberStepper label="Ángulo" unit="°" value={angle} min={-180} max={180} step={5} typedStep={1}
          onChange={(v) => { commit(() => setRackAngle(base, r.id, v)); setRejected(null) }}
          hint={angle ? `Girado sobre su centro${Math.abs(angle) % 90 ? ' (positivo: en el sentido del reloj). Sin arriostres ni guías mientras esté en ángulo' : angle === 180 ? ': la espalda quedó del otro lado' : ''}.` : 'Derecho. Giralo para seguir una pared en diagonal.'} />
        <button type="button" className="vp-btn" disabled={!wall || alreadyOnWall} title={!wall ? 'El plano no tiene paredes' : alreadyOnWall ? 'Ya está pegado a esa pared' : `Lo gira paralelo a la pared más cercana y lo deja a ${metros(layout.wallGap ?? 200)} de ella (la espalda contra la pared)`}
          onClick={() => { commit(() => snapRackToWall(base, r.id, layout.wallGap ?? 200, size)); setRejected(null) }}>Pegar a la pared más cercana</button>
        {angle !== 0 && <button type="button" className="vp-btn" onClick={() => { commit(() => setRackAngle(base, r.id, 0)); setRejected(null) }}>Enderezar</button>}
      </div>
      {/* con las piezas a mano, el alto va con las columnas (abajo) */}
      <RackOverrides racks={[r]} defaults={defaults} onlyLevels={!!defaults.config} onChange={(patch) => commit(() => mapRacks(base, [r.id], (q) => ({ ...q, ...patch })))} />
      <div className="rack-editor__actions">
        {/* con una sola entrada, por qué lado se entra: da vuelta el rack en su lugar (un doble ya mira para los dos lados) */}
        {lane && !lane.through && !r.pair && <button type="button" className="vp-btn" title="Da vuelta el rack en su lugar: la boca de las calles queda del otro lado" onClick={() => commit(() => setRackAngle(base, r.id, angle > 0 ? angle - 180 : angle + 180))}><ArrowLeftRight size={14} aria-hidden /> Entrada del otro lado</button>}
        {!lane?.through && <button type="button" className="vp-btn" disabled={!pair} title={pair ? undefined : noRoom} onClick={() => apply(pair)}>{r.pair ? 'Hacer simple' : 'Hacer doble'}</button>}
        <button type="button" className="vp-btn" disabled={!rotated} title={rotated ? undefined : noRoom} onClick={() => apply(rotated)}><RotateCw size={14} aria-hidden /> Girar</button>
        <button type="button" className="vp-btn" disabled={!dup} title={dup ? undefined : 'No hay lugar al lado para otro rack igual'} onClick={() => { if (dup) { commit(() => dup.plan); select({ kind: 'rack', id: dup.id }) } }}><Copy size={14} aria-hidden /> Duplicar</button>
        <button type="button" className="vp-btn" onClick={() => { commit((p) => removeSelection(p, selection, rackLayer)); select(null) }}><Trash2 size={14} aria-hidden /> Borrar</button>
      </div>
      <SplitRack key={`${r.id}-${r.modules}`} r={r} base={base} size={size} />
      {defaults.config && <RackParts r={r} rackLayer={rackLayer} config={defaults.config} project={all.config} />}
      {defaults.config && <WallTieNote r={r} config={defaults.config} />}
      <p className="muted small">Arrastralo en el plano o en el 3D para moverlo: no entra en zonas libres ni pasillos. Supr lo borra, Esc termina.</p>
    </div>
  )
}

/**
 * Partir un rack largo en dos: se elige después de qué módulo. Quedan dos racks seguidos que se
 * mueven y se editan por separado (y se pueden volver a unir eligiendo los dos).
 */
function SplitRack({ r, base, size }: { r: RackPlacement; base: Plan; size: PlanRackLayer['size'] }) {
  const { commit, select } = usePlan()
  const [at, setAt] = useState(Math.ceil(r.modules / 2))
  const [failed, setFailed] = useState(false)
  if (r.modules < 2) return null
  const split = () => {
    const out = splitRack(base, r.id, at, size)
    if (!out) { setFailed(true); return }
    commit(() => out.plan)
    select(rackSelection(out.ids))
  }
  return (
    <details className="plan-more rack-split">
      <summary>Partir este rack en dos</summary>
      <NumberStepper label="Después del módulo" value={at} min={1} max={r.modules - 1} step={1} onChange={(v) => { setAt(v); setFailed(false) }}
        hint={`Quedan dos racks: uno de ${at} y otro de ${r.modules - at} ${r.modules - at === 1 ? 'módulo' : 'módulos'}`} />
      <button type="button" className="vp-btn" onClick={split}><Scissors size={14} aria-hidden /> Partir en dos</button>
      {failed && <p className="rack-editor__issue"><AlertTriangle size={14} aria-hidden /> No entra partido: los dos racks juntos son un poquito más largos (llevan una columna más). Sacale un módulo o corré el rack.</p>}
    </details>
  )
}

/** Altura y niveles del rack elegido para todo el depósito (lo que tiene un rack sin medidas propias). */
export interface RackDefaults { height: number; levels: number; /** El rack de todo el depósito (para editar las piezas de uno). */ config?: RackConfiguration }

/**
 * Altura y niveles propios de uno o varios racks. Si muestran "como el resto", usan los del rack
 * elegido para todo el depósito.
 */
function RackOverrides({ racks, defaults, onChange, onlyLevels }: { racks: RackPlacement[]; defaults: RackDefaults; onChange(patch: Partial<RackPlacement>): void; onlyLevels?: boolean }) {
  const same = <K extends 'levels' | 'height'>(k: K) => (racks.every((r) => r[k] === racks[0][k]) ? racks[0][k] : undefined)
  const levels = same('levels'), height = same('height')
  const own = racks.some((r) => r.levels !== undefined || r.height !== undefined)
  // los niveles son los planos de vigas: el piso no cuenta (se dice "piso + 2 niveles")
  const shelf = !!defaults.config?.shelving
  const floor = defaults.config?.floorStorage ?? false, f = floor ? 1 : 0
  const say = (n: number) => levelsLabel(n, floor, defaults.config?.driveIn, defaults.config?.shelving)
  return (
    <div className="rack-editor__fields">
      <NumberStepper label={`${defaults.config ? levelWord(defaults.config).Many : 'Vigas'} ${racks.length > 1 ? '(todos los elegidos)' : 'de este rack'}`} value={beamLevelsOf(levels ?? defaults.levels, floor)} min={shelf ? SHELVING.levels.min : 1} max={10 - f} step={1}
        onChange={(v) => onChange({ levels: v + f === defaults.levels ? undefined : v + f })}
        hint={levels === undefined ? `Como el resto (${say(defaults.levels)})` : `Propio (${say(levels)}) · el resto tiene ${say(defaults.levels)}`} />
      {!onlyLevels && <NumberStepper label={racks.length > 1 ? 'Altura (todos los elegidos)' : 'Altura de este rack'} meters value={height ?? defaults.height} min={shelf ? SHELVING.height.min : 2000} max={16_000} step={shelf ? 100 : 500} typedStep={10}
        onChange={(v) => onChange({ height: v === defaults.height ? undefined : v })}
        hint={height === undefined ? `Como el resto (${metros(defaults.height)})` : `Propia · el resto tiene ${metros(defaults.height)}`} />}
      {own && !onlyLevels && <button type="button" className="link-btn rack-editor__reset" onClick={() => onChange({ levels: undefined, height: undefined })}>Volver a las medidas de todos</button>}
    </div>
  )
}

/** Varios racks elegidos a la vez: lo mismo que con uno, aplicado a todos (cada uno sólo si entra). */
export function MultiRackEditor({ rackLayer, defaults }: { rackLayer: PlanRackLayer; defaults: RackDefaults }) {
  const { selection, commit, select, plan } = usePlan()
  const [note, setNote] = useState<string | null>(null)
  const ids = selectedRackIds(selection)
  const items = useMemo<PickItem[]>(() => itemsOf(selection), [selection])
  const racks = rackLayer.racks.filter((r) => ids.includes(r.id))
  if (racks.length < 2) return null
  const size = rackLayer.size
  const base = freezeRacks(plan, rackLayer.racks)
  /** Aplica el cambio rack por rack (el que quede pisando algo o afuera se ve en rojo). */
  const each = (fn: (p: Plan, id: string) => Plan) => {
    let p = base
    for (const id of ids) p = fn(p, id)
    commit(() => p)
    setNote(null)
  }
  const modules = racks.every((r) => r.modules === racks[0].modules) ? racks[0].modules : undefined
  const joined = joinRacks(base, ids, size)
  const names = rackNames(rackLayer.racks)
  return (
    <div className="plan-sel rack-editor">
      <h2 className="section-label">{racks.length} racks elegidos</h2>
      <h3 className="rack-list__t">Todos juntos</h3>
      <span className="muted small">Ctrl + clic suma o saca un rack · arrastrá uno para moverlos juntos</span>
      <SpacingFields key={ids.join()} items={items} racks={rackLayer.racks} />
      <NumberStepper label="Módulos (todos)" value={modules ?? racks[0].modules} min={1} max={120} step={1}
        onChange={(v) => each((p, id) => setRackModules(p, id, v))} hint={modules === undefined ? 'Ahora tienen distintos módulos' : undefined} />
      <RackOverrides racks={racks} defaults={defaults} onChange={(patch) => commit(() => mapRacks(base, ids, (q) => ({ ...q, ...patch })))} />
      <div className="rack-editor__actions">
        <button type="button" className="vp-btn" onClick={() => each((p, id) => setRackPair(p, id, false))}>Todos simples</button>
        <button type="button" className="vp-btn" onClick={() => each((p, id) => setRackPair(p, id, true))}>Todos dobles</button>
        <button type="button" className="vp-btn" onClick={() => each((p, id) => rotateRack(p, id))}><RotateCw size={14} aria-hidden /> Girar cada uno</button>
        <button type="button" className="vp-btn" onClick={() => { commit(() => removeRacks(base, ids)); select(null) }}><Trash2 size={14} aria-hidden /> Borrar los {racks.length}</button>
        <button type="button" className="vp-btn" disabled={!joined} title={joined ? undefined : 'Para unirlos tienen que estar en la misma fila, uno al lado del otro, y tener la misma altura, niveles y columna'}
          onClick={() => { if (joined) { commit(() => joined.plan); select({ kind: 'rack', id: joined.id }) } }}><Combine size={14} aria-hidden /> Unir en uno</button>
      </div>
      {note && <p className="rack-editor__issue"><AlertTriangle size={14} aria-hidden /> {note}</p>}

      {/* cada uno por separado: tocás uno, se abre y lo cambiás sin tocar a los demás */}
      <h3 className="rack-list__t">Cada uno por separado</h3>
      <p className="muted small">Para poner un arriostre sobre el pasillo, abrí uno acá abajo, elegí un número de "Pórtico" y tocá "Poner arriostre".</p>
      <ul className="rack-list">
        {racks.map((r) => <RackItem key={r.id} r={r} name={names.get(r.id)} rackLayer={rackLayer} defaults={defaults} ids={ids} />)}
      </ul>
      <button type="button" className="link-btn" onClick={() => select(null)}>Terminar (deseleccionar)</button>
    </div>
  )
}

/** Un rack de la selección, editable por separado (se abre tocándolo). */
function RackItem({ r, name, rackLayer, defaults, ids }: { r: RackPlacement; name?: string; rackLayer: PlanRackLayer; defaults: RackDefaults; ids: string[] }) {
  const { plan, commit, select, layout, focusRack, setFocusRack } = usePlan()
  const open = focusRack === r.id
  const size = rackLayer.size
  const base = freezeRacks(plan, rackLayer.racks)
  // el cambio se aplica siempre: si el rack queda pisando algo o afuera, se ve en rojo con el motivo
  const tryEdit = (fn: (p: Plan) => Plan): Plan | null => fn(base)
  const rot = open ? tryEdit((p) => rotateRack(p, r.id)) : null
  const pair = open ? tryEdit((p) => setRackPair(p, r.id, !r.pair)) : null
  const dup = open ? duplicateWithin(base, r.id, layout.aisle, size) : null
  const len = fitPlacement(r, size).length
  return (
    <li className={`rack-list__i${open ? ' is-open' : ''}`}>
      <button type="button" className="rack-list__h" onClick={() => setFocusRack(open ? null : r.id)} aria-expanded={open}>
        {open ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
        <strong>{name ? `Fila ${name}` : 'Rack'}</strong>
        <span>{r.modules} mód. · {r.pair ? 'doble' : 'simple'} · {metros(len)}{r.levels !== undefined || r.height !== undefined || r.mods || r.frameHeights || r.beamLength || r.beamId || r.uprightId ? ' · medidas propias' : ''}</span>
      </button>
      {open && (
        <div className="rack-list__b">
          <NumberStepper label="Módulos" value={r.modules} min={1} max={120} step={1}
            onChange={(v) => { const next = tryEdit((p) => setRackModules(p, r.id, v)); if (next) commit(() => next) }} />
          <RackOverrides racks={[r]} defaults={forModule(defaults, r.type)} onlyLevels={!!defaults.config} onChange={(patch) => commit(() => mapRacks(base, [r.id], (q) => ({ ...q, ...patch })))} />
          <div className="rack-editor__actions">
            <button type="button" className="vp-btn" disabled={!rot} onClick={() => rot && commit(() => rot)}><RotateCw size={14} aria-hidden /> Girar</button>
            <button type="button" className="vp-btn" disabled={!pair} onClick={() => pair && commit(() => pair)}>{r.pair ? 'Hacer simple' : 'Hacer doble'}</button>
            <button type="button" className="vp-btn" disabled={!dup} onClick={() => { if (dup) { commit(() => dup.plan); select({ kind: 'racks', ids: [...ids, dup.id] }); setFocusRack(dup.id) } }}><Copy size={14} aria-hidden /> Duplicar</button>
            <button type="button" className="vp-btn" onClick={() => { const rest = ids.filter((x) => x !== r.id); select(rest.length === 1 ? { kind: 'rack', id: rest[0] } : { kind: 'racks', ids: rest }); setFocusRack(null) }}>Sacar de la selección</button>
            <button type="button" className="vp-btn" onClick={() => { const rest = ids.filter((x) => x !== r.id); commit(() => removeRacks(base, [r.id])); select(rest.length === 1 ? { kind: 'rack', id: rest[0] } : rest.length ? { kind: 'racks', ids: rest } : null); setFocusRack(null) }}><Trash2 size={14} aria-hidden /> Borrar este</button>
          </div>
          {/* las piezas de este rack (vigas y columnas), igual que con un rack solo */}
          {defaults.config && <RackParts r={r} rackLayer={rackLayer} config={forModule(defaults, r.type).config!} project={defaults.config} />}
        </div>
      )}
    </li>
  )
}

/** Panel + visor del depósito, sin racks (vista suelta del plano). */
export function PlanWorkspace() {
  return (
    <div className="plan-layout">
      <PlanPanel />
      <PlanStage />
    </div>
  )
}
