/**
 * Piezas del cotizador que no dependen de la app de gestión: visor 3D con sus cotas,
 * placa "Tu configuración" y advertencias. Las usan la página de la app y el cotizador suelto.
 */
import { PickedFrameCard } from './PickedFrameCard'
import { removeBeam, setBeamElevation } from './beamEdit'
import { PickedBeamCard } from './PickedBeamCard'
import { redoDesigner, undoDesigner, useDesignerHistory } from './designerHistory'
import { WHOLE_LOAD } from '../../../shared/rack/load'
import { withSupportPositions } from '../../../shared/rack/levelAccessories'
import { useDock } from '../../components/dock'
import { removePicked } from './boxEdit'
import { PickedBox } from './CotizadorPanel'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Camera, Crosshair, Grid3x3, Redo2, Ruler, Undo2 } from 'lucide-react'
import { downloadPhoto } from '../../plan/exportPlan'
import type { DroneBridge } from '../../three/DroneControls'
import { isTouchScreen } from '../../three/touchNav'
import { TouchCoach, TouchPad } from '../../three/TouchUi'
import type { RackStructure, RackWarning } from '../../../shared/rack/types'
import { fmt, plural } from '../../lib/format'
import { useIsMobile } from '../../lib/useMediaQuery'
import { sceneLabels, bindLabel } from '../../three/labels'
import { RackScene } from '../../three/RackScene'
import type { CameraPreset } from '../../three/types'
import { patchCard } from './CardFields'
import { useDesigner } from './designerStore'
import { metros } from '../../../shared/units'

const mm = metros
const kg = (n: number) => `${fmt(n)} kg`

/* ------------------------------ Visor 3D ------------------------------ */

const VIEWS: { id: CameraPreset; label: string }[] = [
  { id: 'front', label: 'Frontal' }, { id: 'side', label: 'Lateral' }, { id: 'top', label: 'Superior' }, { id: 'iso', label: '3D' },
]

export function Viewport({ s }: { s: RackStructure }) {
  const { showDimensions, view, viewRequest, setView, releaseView, toggleDimensions } = useDesigner()
  // las cajas de los pallets se tocan para elegirlas (se cambian o se sacan en "Pallet y carga")
  const pickedBox = useDesigner((st) => st.pickedBox)
  const pickedBeam = useDesigner((st) => st.pickedBeam)
  const pickedFrame = useDesigner((st) => st.pickedFrame)
  const hist = useDesignerHistory()
  const boxPick = useMemo(() => ({
    picked: pickedBox,
    onPick: (b: { plane: number; n: number; slot?: number }, at?: import('three').Vector3) => {
      const st = useDesigner.getState()
      const same = st.pickedBox?.plane === b.plane && st.pickedBox.n === b.n && (st.pickedBox.slot ?? 0) === (b.slot ?? 0)
      st.pickBox(same ? null : b)
      // el panel de la carga se abre, en el nivel de esa caja si ese nivel tiene carga propia
      // (la carga entera de un nivel abre ese nivel, tenga o no carga propia)
      if (!same) { st.setLoadLevel(b.plane >= 0 && (b.n === WHOLE_LOAD || st.config.levelLoads?.[b.plane]) ? b.plane : null); useDesigner.getState().pickBox(b); useDock.getState().set('carga', { collapsed: false })
        // la cámara se acerca a lo elegido (un pallet, de más lejos que una caja)
        if (at) drone.current?.goTo?.(at, b.n === WHOLE_LOAD ? 5.5 : 3) }
    },
    // el cartel movido o agrandado con la mano
    onCard: (plane: number, slot: number, spot: { x?: number; y?: number; scale?: number }) => patchCard(spot, { plane, slot }),
  }), [pickedBox])
  // modo foto: sin cotas ni grilla, salvo que se las sume con los botones de la barrita
  const [photo, setPhoto] = useState(false)
  const [photoDims, setPhotoDims] = useState(false)
  const [photoGrid, setPhotoGrid] = useState(false)
  const dims = photo ? photoDims : showDimensions
  const labels = useMemo(() => sceneLabels(s, dims, view), [s, dims, view])
  const delta = useStructureDelta(s)
  const isMobile = useIsMobile()
  const touchScreen = isTouchScreen()
  // se maneja como el 3D del depósito: arrastrar apunta, Adelante y Atrás van hacia la cruz
  const drone = useRef<DroneBridge | null>(null)
  // con o sin pallets (sin pallets se ven bien las vigas, las garras y los pisos)
  const [loads, setLoads] = useState(() => { try { return localStorage.getItem('sdc-modulo-sin-pallets') !== '1' } catch { return true } })
  const toggleLoads = () => setLoads((v) => { try { localStorage.setItem('sdc-modulo-sin-pallets', v ? '1' : '0') } catch { /* sin memoria */ } return !v })
  // con o sin las cajas arriba de los pallets (los pallets quedan, vacíos)
  const [boxes, setBoxes] = useState(() => { try { return localStorage.getItem('sdc-modulo-sin-cajas') !== '1' } catch { return true } })
  const [weights, setWeights] = useState(() => { try { return localStorage.getItem('sdc-modulo-sin-pesos') !== '1' } catch { return true } })
  const toggleWeights = () => setWeights((v) => { try { localStorage.setItem('sdc-modulo-sin-pesos', v ? '1' : '0') } catch { /* sin memoria */ } return !v })
  const [notes, setNotes] = useState(() => { try { return localStorage.getItem('sdc-modulo-sin-nombres') !== '1' } catch { return true } })
  const toggleNotes = () => setNotes((v) => { try { localStorage.setItem('sdc-modulo-sin-nombres', v ? '1' : '0') } catch { /* sin memoria */ } return !v })
  const toggleBoxes = () => setBoxes((v) => { try { localStorage.setItem('sdc-modulo-sin-cajas', v ? '1' : '0') } catch { /* sin memoria */ } return !v })
  const shown = useMemo(() => (loads ? s : { ...s, pallets: [] }), [s, loads])
  // la viga elegida se suelta tocando el vacío del 3D, cualquier otro lado de la pantalla o con Esc
  // (la estructura al día, para el atajo de teclado)
  const sRef = useRef(s); sRef.current = s
  const typing0 = (e: KeyboardEvent) => !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')
  const unpick = () => { const st = useDesigner.getState(); if (st.pickedBeam !== null) st.pickBeam(null) }
  const unpickBox = () => { const st = useDesigner.getState(); if (st.pickedBox) st.pickBox(null) }
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null
      // (tocar la tarjeta de la viga elegida, o la vista, no la suelta)
      if (t?.closest?.('.beam-heights, .designer__view canvas, .picked-float')) return
      unpick()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { unpick(); unpickBox(); useDesigner.getState().pickFrame(false) }
      // Ctrl+Z deshace y Ctrl+Y (o Ctrl+Mayús+Z) rehace lo cambiado en el módulo (escribiendo en un campo, lo de ese campo)
      const typing = !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')
      if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redoDesigner(); else undoDesigner(); return }
      if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === 'y') { e.preventDefault(); redoDesigner(); return }
      // Supr con una caja elegida: se saca del pallet
      if ((e.key === 'Delete' || e.key === 'Backspace') && useDesigner.getState().pickedBox && !(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')) { e.preventDefault(); removePicked() }
      // Supr con una viga elegida (y ningún pallet): se saca esa viga
      else if ((e.key === 'Delete' || e.key === 'Backspace') && useDesigner.getState().pickedBeam !== null && !useDesigner.getState().pickedBox && !typing0(e)) { e.preventDefault(); removeBeam(sRef.current, useDesigner.getState().pickedBeam!) }
    }
    document.addEventListener('pointerdown', down)
    window.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', down); window.removeEventListener('keydown', key) }
  }, [])
  // arrastrar un travesaño en el 3D: ese nivel queda con esa cantidad y cada uno donde se lo dejó
  const supportDrag = useMemo(() => ({
    onMove(plane: number, positions: number[]) {
      const st = useDesigner.getState()
      st.updateAccessories(withSupportPositions(st.config.accessories ?? {}, plane, positions))
    },
  }), [])
  // arrastrar una viga en el 3D: queda a esa altura (las vecinas se corren lo justo para no pisarse)
  const beamDrag = useMemo(() => ({
    onMove(plane: number, elevation: number) { setBeamElevation(s, plane, elevation); useDesigner.getState().pickBeam(plane) },
  }), [s])
  // modo foto: se esconde toda la interfaz y queda el rack limpio a pantalla completa; "Sacar foto" baja la vista (JPG)
  const snapRef = useRef<(() => string) | null>(null)
  const [shots, setShots] = useState(0)
  const [flash, setFlash] = useState('')
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(''), 2200); return () => clearTimeout(t) }, [flash])
  useEffect(() => {
    if (!photo) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPhoto(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [photo])
  const enterPhoto = () => { unpick(); unpickBox(); useDesigner.getState().pickFrame(false); setPhotoDims(false); setPhotoGrid(false); setPhoto(true) }
  const snap = async () => {
    const url = snapRef.current?.()
    if (!url) return
    const k = shots + 1
    setShots(k)
    const d = new Date(), pad = (x: number) => String(x).padStart(2, '0')
    await downloadPhoto(url, `foto-${k}-modulo-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.jpg`)
    setFlash(`Foto ${k} guardada`)
  }
  return (
    <section className={`designer__view${photo ? ' designer__view--photo' : ''}`} aria-label="Vista 3D del rack">
      <RackScene structure={shown} grid={!photo || photoGrid} snapRef={snapRef} showDimensions={dims} view={view} viewRequest={viewRequest} onUserControl={releaseView} drone={drone} showLoad={boxes} memoryKey="modulo" onPointerMissed={() => { unpick(); unpickBox(); useDesigner.getState().pickFrame(false) }} boxPick={boxPick} supportDrag={supportDrag} beamDrag={beamDrag} showWeights={weights} showNotes={notes} />
      {/* lo elegido (un pallet o una caja): su tarjeta flota a la derecha, sobre la vista */}
      {pickedBox
        ? <aside className="picked-float" aria-label="Lo elegido" onPointerDown={(e) => e.stopPropagation()}><PickedBox s={s} /></aside>
        : pickedBeam !== null ? <aside className="picked-float" aria-label="La viga elegida" onPointerDown={(e) => e.stopPropagation()}><PickedBeamCard s={s} /></aside>
        : pickedFrame && <aside className="picked-float" aria-label="La estructura elegida" onPointerDown={(e) => e.stopPropagation()}><PickedFrameCard s={s} /></aside>}
      {/* con mouse: la cruz marca hacia dónde va "Adelante"; con el dedo se gira alrededor de lo tocado, se pellizca y se arrastra */}
      {!touchScreen && <span className="fly__aim" aria-hidden />}
      <div className="fly" role="group" aria-label="Moverse por la vista">
        {!touchScreen && <>
          <DroneBtn bridge={drone} k="forward" label="Adelante: hacia donde estás mirando"><ArrowUp size={18} aria-hidden /> Adelante</DroneBtn>
          <DroneBtn bridge={drone} k="back" label="Atrás"><ArrowDown size={18} aria-hidden /> Atrás</DroneBtn>
        </>}
        {touchScreen && <button type="button" className="fly__aimbtn" onClick={() => drone.current?.aim?.()} title="Quedar mirando el rack"><Crosshair size={18} aria-hidden /> Apuntar al rack</button>}
        <button type="button" className="fly__home" onClick={() => setView('iso')} title="Volver a ver todo el rack">Ver todo</button>
      </div>
      {touchScreen && <>
        <div className="zoom-btns" role="group" aria-label="Zoom">
          <button type="button" onClick={() => drone.current?.nudge(1)} aria-label="Acercar" title="Acercar">+</button>
          <button type="button" onClick={() => drone.current?.nudge(-1)} aria-label="Alejar" title="Alejar">−</button>
        </div>
        {/* flechitas: más fáciles que los gestos; van junto con ellos */}
        <TouchPad hold={(k, on) => drone.current?.hold(k, on)} label="Moverse por la vista" />
        <TouchCoach id="modulo">Flechas para moverte · "Apuntar al rack" lo centra · un dedo gira · dos dedos acercan</TouchCoach>
      </>}
      <div className="label-layer" aria-hidden="true">
        {labels.map((l) => l.kind === 'dim' ? (
          <div key={l.id} ref={bindLabel(l.id)} className={`dim-label dim-label--${l.spec.tone}`}>
            <span className="dim-label__caption">{l.spec.caption}</span>
            {/* las dos medidas: la útil (lo que se puede usar) y la entera */}
            {l.spec.useful
              ? l.spec.mainCaption
                ? <>
                  <span className="dim-label__value dim-label__value--useful"><em>{l.spec.mainCaption}</em> {metros(l.spec.value)}</span>
                  <span className="dim-label__value"><em>{l.spec.useful.caption}</em> {metros(l.spec.useful.value)}</span>
                </>
                : <>
                  <span className="dim-label__value dim-label__value--useful"><em>{l.spec.useful.caption}</em> {metros(l.spec.useful.value)}</span>
                  <span className="dim-label__value"><em>ENTERA</em> {metros(l.spec.value)}</span>
                </>
              : <span className="dim-label__value">{metros(l.spec.value)}</span>}
          </div>
        ) : <div key={l.id} ref={bindLabel(l.id)} className="warehouse-label">{l.text}</div>)}
      </div>
      <div className="vp-toolbar" role="toolbar" aria-label="Vistas">
        <div className="vp-toolbar__group">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" className={`vp-btn${view === v.id ? ' is-active' : ''}`} aria-pressed={view === v.id} onClick={() => setView(v.id)}>{v.label}</button>
          ))}
        </div>
        <div className="vp-toolbar__group">
          <button type="button" className={`vp-btn vp-btn--measure${showDimensions ? ' is-active' : ''}`} aria-pressed={showDimensions} onClick={toggleDimensions}>
            <span className="measure-icon" aria-hidden /> Medidas
          </button>
          {/* (en una estantería no hay pallets: la carga se ve o no se ve) */}
          {!s.shelving && <button type="button" className={`vp-btn${loads && boxes ? ' is-active' : ''}`} aria-pressed={loads && boxes} disabled={!loads} onClick={toggleBoxes} title={boxes ? 'Sacar las cajas (quedan los pallets vacíos)' : 'Mostrar las cajas'}>
            Cajas
          </button>}
          <button type="button" className={`vp-btn${loads ? ' is-active' : ''}`} aria-pressed={loads} onClick={toggleLoads} title={s.shelving ? (loads ? 'Dejar los estantes vacíos en la vista' : 'Mostrar lo que hay en los estantes') : loads ? 'Sacar los pallets de la vista' : 'Mostrar los pallets'}>
            {s.shelving ? 'Carga' : 'Pallets'}
          </button>
          <button type="button" className={`vp-btn${loads && weights ? ' is-active' : ''}`} aria-pressed={loads && weights} disabled={!loads} onClick={toggleWeights} title={weights ? 'Sacar los carteles de peso de los pallets' : 'Mostrar el peso en cada pallet'}>
            Pesos
          </button>
          <button type="button" className={`vp-btn${loads && notes ? ' is-active' : ''}`} aria-pressed={loads && notes} disabled={!loads} onClick={toggleNotes} title={notes ? 'Sacar los nombres de los pallets' : 'Mostrar el nombre de cada pallet'}>
            Nombres
          </button>
          <button type="button" className="vp-btn" onClick={() => setView('iso')}>Reiniciar</button>
          <button type="button" className="vp-btn" onClick={enterPhoto} title="Modo foto: se esconde toda la interfaz, la grilla y las cotas; el rack queda limpio para mirarlo y sacar capturas. Esc sale."><Camera size={14} aria-hidden /> Foto</button>
          {/* deshacer y rehacer lo cambiado en el módulo (también Ctrl+Z y Ctrl+Y) */}
          <button type="button" className="vp-btn vp-btn--icon" onClick={undoDesigner} disabled={!hist.undo} aria-label="Deshacer" title="Deshacer (Ctrl+Z)"><Undo2 size={15} aria-hidden /></button>
          <button type="button" className="vp-btn vp-btn--icon" onClick={redoDesigner} disabled={!hist.redo} aria-label="Rehacer" title="Rehacer (Ctrl+Y)"><Redo2 size={15} aria-hidden /></button>
        </div>
      </div>
      {delta && (
        <div className="delta" key={delta.id} role="status">
          {delta.items.map((d) => <span key={d.text} className={`delta__item${d.sign < 0 ? ' delta__item--minus' : ''}`}>{d.text}</span>)}
        </div>
      )}
      {photo && (
        <div className="photo-bar" role="group" aria-label="Modo foto">
          <button type="button" className="photo-bar__snap" onClick={snap} title="Baja la vista tal como está, en JPG"><Camera size={18} aria-hidden /> Sacar foto</button>
          <button type="button" className={`photo-bar__toggle${photoDims ? ' is-active' : ''}`} aria-pressed={photoDims} onClick={() => setPhotoDims(!photoDims)} title="Sumar o sacar las medidas"><Ruler size={15} aria-hidden /> Medidas</button>
          <button type="button" className={`photo-bar__toggle${photoGrid ? ' is-active' : ''}`} aria-pressed={photoGrid} onClick={() => setPhotoGrid(!photoGrid)} title="Sumar o sacar la grilla del fondo"><Grid3x3 size={15} aria-hidden /> Grilla</button>
          {flash && <span className="photo-bar__flash" role="status">{flash}</span>}
          <button type="button" className="photo-bar__exit" onClick={() => setPhoto(false)} title="Volver a la interfaz (también con Esc)">Salir</button>
        </div>
      )}
      {!isMobile && <p className="vp-hint">{s.shelving ? 'Tocá un estante o lo que tiene arriba para editarlo · arrastrá un estante para subirlo o bajarlo' : s.driveIn ? 'Tocá un riel, un pallet o una columna para editarlo · arrastrá un riel para subirlo o bajarlo' : 'Tocá una viga, un pallet o una columna para editarlo · arrastrá una viga para subirla o bajarla'} · arrastrá el fondo para apuntar · Adelante (o W) va hacia la cruz · la rueda avanza hacia el mouse · doble clic en una pieza para ir hasta ella</p>}
    </section>
  )
}

/** Un botón del dron: mientras se lo mantiene apretado, la cámara avanza (o retrocede). */
function DroneBtn({ bridge, k, label, children }: { bridge: React.MutableRefObject<DroneBridge | null>; k: 'forward' | 'back'; label: string; children: ReactNode }) {
  const stop = () => bridge.current?.hold(k, false)
  return (
    <button type="button" aria-label={label} title={label}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); bridge.current?.hold(k, true) }}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) bridge.current?.nudge(k === 'forward' ? 1 : -1) }}>
      {children}
    </button>
  )
}

function useStructureDelta(s: RackStructure) {
  const prev = useRef<RackStructure | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [delta, setDelta] = useState<{ id: number; items: { text: string; sign: number }[] } | null>(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    const p = prev.current
    prev.current = s
    if (!p || !s.shelving !== !p.shelving) return
    const diffs: [number, string, string][] = [
      [s.modules.length - p.modules.length, 'módulo', 'módulos'],
      [s.shelving || p.shelving ? 0 : s.counts.frames - p.counts.frames, 'pórtico', 'pórticos'],
      [s.shelving || p.shelving ? 0 : s.counts.beams - p.counts.beams, 'viga', 'vigas'],
      [s.positionsAvailable - p.positionsAvailable, s.shelving ? 'estante' : 'posición', s.shelving ? 'estantes' : 'posiciones'],
    ]
    const items = diffs.filter(([n]) => n).map(([n, one, many]) => ({ text: `${n > 0 ? '+' : '−'}${plural(Math.abs(n), one, many)}`, sign: Math.sign(n) }))
    if (!items.length) return
    setDelta({ id: Date.now(), items })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setDelta(null), 3200)
  }, [s])
  return delta
}

/* ------------------------------ Placa de carga ------------------------------ */

export function LoadPlate({ s, compact }: { s: RackStructure; compact?: boolean }) {
  return (
    <div className={`plate${compact ? ' plate--compact' : ''}`}>
      <span className="plate__rivet plate__rivet--tl" aria-hidden /><span className="plate__rivet plate__rivet--tr" aria-hidden />
      <span className="plate__rivet plate__rivet--bl" aria-hidden /><span className="plate__rivet plate__rivet--br" aria-hidden />
      <div className="plate__band"><span>Tu configuración</span><span className="plate__band-sub">{s.shelving ? 'Estantería' : `Rack ${s.driveIn ? 'penetrable' : 'selectivo'}`}</span></div>
      <div className="plate__grid">
        <div className="plate__figure"><span className="plate__figure-value">{fmt(s.positionsRequested)}</span><span className="plate__figure-label">{s.shelving ? 'Estantes' : 'Posiciones'}</span></div>
        <div className="plate__figure"><span className="plate__figure-value">{fmt(s.beamLevels)}</span><span className="plate__figure-label">{s.shelving ? 'Estantes por módulo' : s.driveIn ? (s.config.floorStorage ? 'Niveles + piso' : 'Niveles') : s.config.floorStorage ? 'Vigas + piso' : 'Vigas'}</span></div>
        <div className="plate__figure"><span className="plate__figure-value">{fmt(s.shelving ? s.modules.length : s.palletsPerLevel)}</span><span className="plate__figure-label">{s.shelving ? 'Módulos' : 'Pallets por nivel'}</span></div>
        <div className="plate__figure"><span className="plate__figure-value">{fmt(s.config.palletWeight)}<small> kg</small></span><span className="plate__figure-label">{s.shelving ? 'Por estante' : 'Por pallet'}</span></div>
      </div>
      <dl className="plate__rows">
        <div className="plate__row"><dt>Altura</dt><dd>{mm(s.config.height)}</dd></div>
        <div className="plate__row"><dt>Ancho total</dt><dd>{mm(s.totalWidth)}</dd></div>
        <div className="plate__row"><dt>Profundidad</dt><dd>{mm(s.totalDepth)}</dd></div>
        <div className="plate__row"><dt>Carga por plano</dt><dd>{kg(s.levelLoad)}</dd></div>
        <div className="plate__row plate__row--strong"><dt>Capacidad total estimada</dt><dd>{kg(s.totalCapacity)}</dd></div>
      </dl>
      <dl className="plate__rows plate__rows--parts">
        {s.shelving
          ? <div className="plate__row"><dt>Columnas</dt><dd>{fmt(s.counts.uprights)}</dd></div>
          : <><div className="plate__row"><dt>Pórticos</dt><dd>{fmt(s.counts.frames)}</dd></div>
        <div className="plate__row"><dt>Vigas</dt><dd>{fmt(s.counts.beams)}</dd></div>
        <div className="plate__row"><dt>Posiciones disponibles</dt><dd>{fmt(s.positionsAvailable)}</dd></div></>}
      </dl>
      <div className="plate__foot">{s.shelving ? s.beam.name : `${s.upright.name} · ${s.beam.name} · Pallet ${s.pallet.name}`}</div>
    </div>
  )
}

const TAG: Record<RackWarning['level'], string> = { validation: 'Validación técnica', warning: 'Atención', info: 'Dato' }

export function Warnings({ warnings }: { warnings: RackWarning[] }) {
  if (!warnings.length) return null
  const order = { validation: 0, warning: 1, info: 2 }
  return (
    <ul className="warnings" aria-live="polite">
      {[...warnings].sort((a, b) => order[a.level] - order[b.level]).map((w) => (
        <li key={w.code} className={`warning warning--${w.level}`}><span className="warning__tag">{TAG[w.level]}</span><span>{w.message}</span></li>
      ))}
    </ul>
  )
}

