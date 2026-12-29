/**
 * Panel izquierdo del depósito: herramientas con su instructivo, arranque rápido,
 * grilla de columnas y las medidas de lo que esté seleccionado.
 */
import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, Underline, Box, Circle, DoorClosed, DoorOpen, Footprints, Grid3x3, LayoutGrid, Minus as WallIcon, MousePointer2, MoveHorizontal, PaintRoller, PenLine, Redo2, RotateCcw, RotateCw, Ruler, Shapes, Square, Trash2, Type, Undo2, type LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { columnGrid, hideDim, itemsOutside, NEW_STAIRS, removeItem, removeOutside, removeVertex, rotateAisle, setEdgeHeight, setEdgeLength, setSag, splitEdge, updateObject, updateRect , stairSteps } from '../../shared/plan/edit'
import { arcOf, edgeHeight, edgeLength, edges, planArea, planPerimeter, rectanglePlan } from '../../shared/plan/geometry'
import { FLOOR_COLORS, fontCss, TEXT_COLORS, TEXT_FONTS, WALL_COLORS, type ObjectShape, type PickItem, type Plan, type PlanText, type RackPlacement , isFigure } from '../../shared/plan/types'
import { STACKER_COLORS, STACKER_DEFAULTS, STACKER_MIN_LIFT, stackerHeights } from '../../shared/plan/stacker'
import { describeItems, removeItems, selectionOf } from '../../shared/plan/selection'
import { OBJECT_COLORS } from '../../shared/rack/technicalSpecs'
import { Colors, SurfaceColor } from '../components/Colors'
import { NumberStepper, Switch } from '../components/fields'
import { Button, Field, Input, KeyValue, Segmented, Select } from '../components/ui'
import { fmt } from '../lib/format'
import { usePlan, type PlanTool } from './planStore'
import { SYMBOLS, SYMBOL_KINDS } from './PlanAnnotations'
import { PersonFields } from './PersonFields'
import { PaintEditor, PaintFields, PaintTool } from './PaintFields'
import { TextureField } from './TextureField'
import { SpacingFields } from './SpacingFields'
import { TintField } from './TintField'
import { ZoneProducts } from './ZoneFields'
import { metros } from '../../shared/units'
import { DEFAULT_DOOR_COLOR, DOOR_COLORS, DOOR_DEFAULTS, doorEdge, doorKind, doorWall } from '../../shared/plan/doors'

export const TOOLS: { id: PlanTool; label: string; icon: LucideIcon; help: string }[] = [
  { id: 'select', label: 'Seleccionar', icon: MousePointer2, help: 'Arrastrá los puntos rojos para mover las esquinas (con Shift apretado se mueven derecho, sólo en horizontal o sólo en vertical). Tocá una pared para escribir su largo o curvarla (arrastrando su manija del medio). Doble clic en una pared agrega un punto. Arrastrá el fondo para moverte y usá la rueda para acercar.' },
  { id: 'outline', label: 'Dibujar contorno', icon: PenLine, help: 'Hacé clic en la primera esquina. Después escribí el largo de cada pared (ej. 40) y Enter: va hacia donde apunta el mouse. También podés hacer clic en cada esquina. Para cerrar, tocá el primer punto o Enter. Con Shift apretado la línea queda derecha (horizontal o vertical). Esc cancela.' },
  { id: 'column', label: 'Columna', icon: Square, help: 'Clic donde va cada columna. Después la podés arrastrar o escribir su medida. Para muchas columnas iguales usá "Grilla de columnas".' },
  { id: 'wall', label: 'Tabique', icon: WallIcon, help: 'Clic donde empieza la pared interna; después clic donde termina, o escribí su largo y Enter. Sigue encadenando la siguiente desde donde terminó; Esc termina. Con Shift apretado el tabique queda derecho.' },
  { id: 'door', label: 'Portón', icon: DoorOpen, help: 'Clic sobre una pared del contorno o un tabique para poner un portón. Arrastralo para correrlo a lo largo de la pared.' },
  { id: 'puerta', label: 'Puerta', icon: DoorClosed, help: 'Clic sobre un tabique o una pared para poner una puerta chica (de una hoja). Después elegís su ancho, su alto, su color y un texto.' },
  { id: 'zone', label: 'Zona libre', icon: Box, help: 'Clic para marcar un área donde no van racks (oficinas, carga y descarga). Después ajustá su medida y su nombre.' },
  { id: 'area', label: 'Zona de racks', icon: LayoutGrid, help: 'Arrastrá un rectángulo donde querés los racks: se llenan solos con filas y pasillos. Podés marcar varias zonas, cada una con filas horizontales o verticales. Si no marcás ninguna, se usa todo el depósito.' },
  { id: 'aisle', label: 'Pasillo', icon: Footprints, help: 'Arrastrá de punta a punta por donde pasa el pasillo (sale con el ancho de pasillo elegido) o marcá un rectángulo. Un clic solo hace un pasillo de lado a lado. Ahí no van racks: las filas se acomodan a cada lado o se cortan.' },
]

function StairsIcon({ size = 18 }: { size?: number | string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 20h5v-5h5v-5h5V5h3" /></svg>
}

/** Herramientas para medir y anotar el plano (como en AutoCAD). */
export const NOTE_TOOLS: { id: PlanTool; label: string; icon: LucideIcon; help: string }[] = [
  { id: 'measure', label: 'Medir', icon: Ruler, help: 'Clic en un punto y clic en el otro: te dice la distancia, y cuánto es en horizontal y en vertical. No queda dibujado. El clic se pega a esquinas, puntas y centros (cuadradito naranja). Con Shift apretado la medida va derecha.' },
  { id: 'dim', label: 'Cota', icon: MoveHorizontal, help: 'Clic en un extremo y clic en el otro: queda una cota dibujada con su medida. Después la podés correr, borrar o cambiarle la separación. Con Shift apretado la cota va derecha.' },
  { id: 'text', label: 'Texto', icon: Type, help: 'Clic donde va el texto, escribilo y Enter. Sirve para nombrar sectores (Oficina, Expedición, Recepción…).' },
  { id: 'symbol', label: 'Símbolo', icon: Shapes, help: 'Elegí el símbolo de abajo y hacé clic donde va cada uno: matafuegos, salidas de emergencia, baños, tablero, carga de autoelevadores… Con "Pintura de piso" dibujás líneas en el piso.' },
]
const PAINT = { id: 'paint' as PlanTool, label: 'Pintura de piso', icon: PaintRoller, help: 'Elegí el color, el ancho y si va llena o punteada, y tocá el piso punto por punto, en el plano o en el 3D. Enter, doble clic o "Terminar" la deja lista; tocando el primer punto se cierra. Con Shift va derecha y con Ctrl+Z sacás el último punto.' }
const STAIRS = { label: 'Escalera', icon: StairsIcon, help: 'Tocá dónde va, en el plano o en el 3D. Queda elegida para cambiarle el largo, el ancho, el alto, los peldaños, si es abierta o cerrada y los colores. Se mueve arrastrándola.' }
const OBJECT = { label: 'Objeto', icon: Box, help: 'Tocá dónde va el objeto que elegiste en "Mis piezas". Podés poner varios; Esc termina.' }
const CALIBRATE = { id: 'calibrate' as PlanTool, label: 'Escala del fondo', icon: Ruler, help: 'Clic en dos puntos de una medida que conozcas del plano de fondo y escribí cuánto mide en la realidad.' }

/** El panel del depósito completo (con su marco). */
export function PlanPanel() {
  return <section className="designer__panel plan-panel" aria-label="Plano del depósito"><PlanTools /></section>
}

/** Herramientas, instructivo, lo seleccionado y los datos del depósito (sin el marco). */
/** `showSelection`: las medidas de lo seleccionado van acá (si no, las muestra quien lo usa, arriba de todo). */
export function PlanTools({ showSelection = true }: { showSelection?: boolean } = {}) {
  return (
    <>
      <PlanToolbar showSelection={showSelection} />
      <h2 className="section-label">Depósito</h2>
      <PlanDepotData />
    </>
  )
}

/** Herramientas de dibujo, su instructivo, deshacer, imán y cotas. */
export function PlanToolbar({ showSelection = true }: { showSelection?: boolean } = {}) {
  const { tool, setTool, plan, undo, redo, past, future, snap, setSnap, snapStep, setSnapStep, showCotas, setShowCotas, osnap, setOsnap, symbolKind, setSymbolKind } = usePlan()
  const placing = usePlan((s) => s.placeObject), setPlaceObject = usePlan((s) => s.setPlaceObject)
  // la escalera de acá no viene de "Mis piezas" (no tiene id): se pone una y queda elegida
  const stairsOn = tool === 'object' && !!placing && !placing.id
  const current = tool === 'object' ? (stairsOn ? STAIRS : OBJECT) : [...TOOLS, ...NOTE_TOOLS, PAINT].find((t) => t.id === tool) ?? CALIBRATE
  return (
    <>
      <div className="plan-tools" role="toolbar" aria-label="Herramientas">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className={`plan-tool${tool === t.id ? ' is-active' : ''}`} aria-pressed={tool === t.id} onClick={() => setTool(t.id)} title={t.label}>
            <t.icon size={18} aria-hidden /><span>{t.label}</span>
          </button>
        ))}
        <button type="button" className={`plan-tool${tool === 'paint' ? ' is-active' : ''}`} aria-pressed={tool === 'paint'} onClick={() => setTool('paint')} title="Pintar líneas en el piso">
          <PaintRoller size={18} aria-hidden /><span>Pintar piso</span>
        </button>
        <button type="button" className={`plan-tool${stairsOn ? ' is-active' : ''}`} aria-pressed={stairsOn} onClick={() => setPlaceObject(NEW_STAIRS)} title="Poner una escalera">
          <StairsIcon size={18} /><span>Escalera</span>
        </button>
      </div>
      <span className="plan-tools__k">Medir y anotar</span>
      <div className="plan-tools" role="toolbar" aria-label="Medir y anotar">
        {NOTE_TOOLS.map((t) => (
          <button key={t.id} type="button" className={`plan-tool${tool === t.id ? ' is-active' : ''}`} aria-pressed={tool === t.id} onClick={() => setTool(t.id)} title={t.label}>
            <t.icon size={18} aria-hidden /><span>{t.label}</span>
          </button>
        ))}
      </div>
      {tool === 'symbol' && (
        <div className="symbol-pick" role="radiogroup" aria-label="Qué símbolo poner">
          <button type="button" role="radio" aria-checked={false} className="symbol-pick__b symbol-pick__b--wide" onClick={() => setTool('paint')} style={{ color: '#a87900' }}>
            <PaintRoller size={18} aria-hidden /><span>Pintura de piso (líneas a mano)</span>
          </button>
          {SYMBOL_KINDS.map((k) => {
            const d = SYMBOLS[k]
            return (
              <button key={k} type="button" role="radio" aria-checked={tool === 'symbol' && symbolKind === k} className={`symbol-pick__b${tool === 'symbol' && symbolKind === k ? ' is-active' : ''}`}
                onClick={() => setSymbolKind(k)} title={d.label} style={{ color: d.color }}>
                <d.icon size={18} aria-hidden /><span>{d.label}</span>
              </button>
            )
          })}
        </div>
      )}
      <p className="cot-help"><current.icon size={16} aria-hidden /><span>{current.help}</span></p>
      <div className="plan-history">
        <Button size="sm" variant="ghost" icon={Undo2} onClick={undo} disabled={!past.length}>Deshacer</Button>
        <Button size="sm" variant="ghost" icon={Redo2} onClick={redo} disabled={!future.length}>Rehacer</Button>
        <span className="plan-toggles">
          <label className="plan-snap" title="Lo que dibujás o arrastrás se acomoda a esta medida (Alt para mover libre)">Imán
            <select className="plan-snap__select" value={snap ? snapStep : 0}
              onChange={(e) => { const v = Number(e.target.value); setSnap(v > 0); if (v > 0) setSnapStep(v) }}>
              <option value={1000}>1 m</option>
              <option value={500}>50 cm</option>
              <option value={100}>10 cm</option>
              <option value={0}>Sin imán</option>
            </select>
          </label>
          <label className="plan-snap" title="El clic se pega a esquinas, puntas, medios y centros de lo que ya está dibujado"><input type="checkbox" checked={osnap} onChange={(e) => setOsnap(e.target.checked)} /> Imán a objetos</label>
          <label className="plan-snap"><input type="checkbox" checked={showCotas} onChange={(e) => setShowCotas(e.target.checked)} /> Cotas</label>
        </span>
      </div>

      {plan.outline.points.length < 3 && tool !== 'outline'
        ? <p className="note note--blue">Empezá escribiendo el largo y el ancho del depósito en el plano, o dibujalo a mano con "Dibujar contorno" (clic en cada esquina y escribís el largo de cada pared).</p>
        : showSelection && (tool === 'paint' ? <PaintTool /> : <Selection />)}

    </>
  )
}

/** Datos del depósito: superficie, paredes, arranque rápido y grilla de columnas. */
export function PlanDepotData() {
  const { plan, commit } = usePlan()
  const outside = itemsOutside(plan).size
  return (
    <>
      <KeyValue items={[
        ['Superficie', `${fmt(Math.round(planArea(plan.outline)))} m²`],
        ['Perímetro', `${(planPerimeter(plan.outline) / 1000).toLocaleString('es-AR', { maximumFractionDigits: 2 })} m`],
        ['Paredes', fmt(plan.outline.points.length)],
        ['Columnas', fmt(plan.columns.length)],
        ...(plan.rackAreas?.length ? [['Zonas de racks', fmt(plan.rackAreas.length)] as [string, string]] : []),
        ...(plan.aisles?.length ? [['Pasillos marcados', fmt(plan.aisles.length)] as [string, string]] : []),
      ]} />
      {outside > 0 && (
        <div className="note note--amber plan-outside">
          <span>{outside === 1 ? 'Quedó 1 elemento' : `Quedaron ${outside} elementos`} fuera del contorno (marcados en rojo punteado).</span>
          <Button size="sm" onClick={() => commit(removeOutside)}>Quitar lo que quedó afuera</Button>
        </div>
      )}
      <NumberStepper label={plan.outline.heights?.some((h) => h !== null && h !== undefined) ? 'Altura de las demás paredes' : 'Altura de las paredes'} meters value={plan.wallHeight} min={0} max={20_000} step={1000} typedStep={10}
        onChange={(wallHeight) => commit((p) => ({ ...p, wallHeight }))}
        hint={plan.wallHeight === 0 ? 'Sin paredes: en el 3D el depósito se ve abierto desde cualquier lado.' : 'Con 0 no hay paredes y en el 3D se ve todo desde cualquier lado.'} />
      {/* eliminar todas las paredes de una (o volver a ponerlas) */}
      {plan.outline.points.length >= 3 && (plan.wallHeight > 0 || plan.outline.heights?.some((h) => (h ?? 0) > 0)
        ? <Button size="sm" variant="ghost" icon={Trash2} onClick={() => commit((p) => ({ ...p, wallHeight: 0, outline: { ...p.outline, heights: undefined } }))}>Eliminar todas las paredes</Button>
        : <Button size="sm" variant="ghost" onClick={() => commit((p) => ({ ...p, wallHeight: 8000, outline: { ...p.outline, heights: undefined } }))}>Volver a poner las paredes</Button>)}
      <EdgeHeights />
      <NumberStepper label="Espesor de las paredes" meters value={plan.wallThickness} min={100} max={600} step={10}
        onChange={(wallThickness) => commit((p) => ({ ...p, wallThickness }))} />
      {/* los colores y las texturas del 3D: paredes (y tabiques) y piso. Al poner una textura se ve como es; un color elegido después la tiñe */}
      {plan.outline.points.length >= 3 && <>
        <SurfaceColor label="Color de las paredes (en el 3D)" colors={WALL_COLORS} value={plan.wallColor} onChange={(wallColor) => commit((p) => ({ ...p, wallColor }))} />
        <TextureField on="wall" label="Textura de las paredes (en el 3D)" value={plan.wallTexture} onChange={(t) => commit((p) => ({ ...p, wallTexture: t, ...(t && t.id !== p.wallTexture?.id ? { wallColor: undefined } : {}) }))} />
        <SurfaceColor label="Color del piso (en el 3D)" colors={FLOOR_COLORS} value={plan.floorColor} onChange={(floorColor) => commit((p) => ({ ...p, floorColor }))} />
        <TextureField on="floor" label="Textura del piso (en el 3D)" value={plan.floorTexture} onChange={(t) => commit((p) => ({ ...p, floorTexture: t, ...(t && t.id !== p.floorTexture?.id ? { floorColor: undefined } : {}) }))} />
      </>}

      <QuickStart />
      <ColumnGrid />
    </>
  )
}

/* ------------------------------ Lo seleccionado ------------------------------ */

/** Las medidas de lo seleccionado en el plano (pared, esquina, columna, zona, pasillo…). */
export function Selection({ racks: layerRacks = [] }: { racks?: RackPlacement[] } = {}) {
  const { plan, selection, commit, select, layout } = usePlan()
  if (!selection) return <p className="muted small">Tocá una pared, una esquina, una columna, una zona o un pasillo para ver y escribir sus medidas.</p>
  const del = (fn: (p: Plan) => Plan) => { commit(fn); select(null) }

  if (selection.kind === 'many') {
    // varias cosas elegidas con Ctrl o Shift
    const rackItems = selection.items.filter((i) => i.kind === 'rack')
    const racks = layerRacks
    return (
      <div className="plan-sel">
        <h2 className="section-label">{selection.items.length} cosas elegidas</h2>
        <p className="muted small">{describeItems(selection.items)}.</p>
        <ul className="muted small plan-sel__tips">
          <li>Arrastrá cualquiera y se mueven todas juntas, en el plano o en el 3D (también con las flechas del teclado).</li>
          <li>Ctrl + clic suma o saca una. Ctrl + arrastrar el fondo elige todo lo que quede en el recuadro.</li>
          <li>Ctrl+C y Ctrl+V las copia; Supr las borra.</li>
        </ul>
        <SpacingFields key={selection.items.map((i) => i.id).join()} items={selection.items} racks={racks} />
        <GroupFields items={selection.items} />
        {rackItems.length > 0 && rackItems.length < selection.items.length && (
          <Button size="sm" variant="ghost" onClick={() => select(selectionOf(rackItems))}>Dejar elegidos sólo los racks (para cambiarles las medidas juntos)</Button>
        )}
        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => del((pl) => removeItems(pl, selection.items, racks))}>Borrar todo lo elegido</Button>
        <Button size="sm" variant="ghost" onClick={() => select(null)}>No elegir nada</Button>
      </div>
    )
  }

  if (selection.kind === 'vertex') {
    const p = plan.outline.points[selection.index]
    if (!p) return null
    return (
      <div className="plan-sel">
        <h2 className="section-label">Esquina {selection.index + 1}</h2>
        <NumberStepper label="Posición X" meters value={p.x} min={-500_000} max={500_000} step={1000} typedStep={10}
          onChange={(x) => commit((pl) => ({ ...pl, outline: { ...pl.outline, points: pl.outline.points.map((q, j) => (j === selection.index ? { ...q, x } : q)) } }))} />
        <NumberStepper label="Posición Y" meters value={p.y} min={-500_000} max={500_000} step={1000} typedStep={10}
          onChange={(y) => commit((pl) => ({ ...pl, outline: { ...pl.outline, points: pl.outline.points.map((q, j) => (j === selection.index ? { ...q, y } : q)) } }))} />
        <Button size="sm" variant="ghost" icon={Trash2} disabled={plan.outline.points.length <= 3} onClick={() => del((pl) => removeVertex(pl, selection.index))}>Quitar esquina</Button>
      </div>
    )
  }

  if (selection.kind === 'edge') {
    const e = edges(plan.outline)[selection.index]
    if (!e) return null
    const curved = !!arcOf(e)
    const chord = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y)
    return (
      <div className="plan-sel">
        <h2 className="section-label">Pared {selection.index + 1}</h2>
        <Field label="Forma">{() => (
          <Segmented label="Forma" value={curved ? 'curva' : 'recta'}
            onChange={(v) => commit((pl) => setSag(pl, selection.index, v === 'recta' ? 0 : -Math.round(chord / 6)))}
            options={[{ value: 'recta', label: 'Recta' }, { value: 'curva', label: 'Curva' }]} />
        )}</Field>
        {curved ? <>
          <NumberStepper label="Flecha (cuánto se curva)" meters value={Math.abs(e.sag)} min={50} max={Math.round(chord / 2)} step={1000} typedStep={10}
            onChange={(v) => commit((pl) => setSag(pl, selection.index, Math.sign(e.sag || -1) * v))}
            hint={`Largo del arco: ${metros(edgeLength(e))} · cuerda ${metros(chord)}`} />
          <Button size="sm" variant="ghost" onClick={() => commit((pl) => setSag(pl, selection.index, -e.sag))}>Curvar para el otro lado</Button>
        </> : (
          <NumberStepper label="Largo" meters value={Math.round(chord)} min={100} max={500_000} step={1000} typedStep={10}
            onChange={(v) => commit((pl) => setEdgeLength(pl, selection.index, v))}
            hint="La pared siguiente se corre: si el depósito es rectangular, sigue siendo rectángulo. También podés tocar la medida en el plano y escribirla." />
        )}
        <NumberStepper label="Alto de esta pared" meters value={edgeHeight(plan, selection.index)} min={0} max={20_000} step={1000} typedStep={10}
          onChange={(h) => commit((pl) => setEdgeHeight(pl, selection.index, h))}
          hint={plan.outline.heights?.[selection.index] !== null && plan.outline.heights?.[selection.index] !== undefined
            ? <>Tiene su propio alto (con 0, esta pared no está). <button type="button" className="link-btn" onClick={() => commit((pl) => setEdgeHeight(pl, selection.index, null))}>Igual que las demás ({metros(plan.wallHeight)})</button></>
            : 'Con 0, esta pared no está (en el 3D se ve abierto de ese lado).'} />
        {edgeHeight(plan, selection.index) > 0
          ? <Button size="sm" icon={Trash2} onClick={() => commit((pl) => setEdgeHeight(pl, selection.index, 0))}>Eliminar esta pared (o Supr)</Button>
          : <>
            <p className="note note--amber">Esta pared está eliminada: de ese lado el depósito queda abierto y no se dibuja en el plano.</p>
            <Button size="sm" onClick={() => commit((pl) => setEdgeHeight(pl, selection.index, plan.wallHeight > 0 ? null : 8000))}>Volver a poner la pared</Button>
          </>}
        <Button size="sm" variant="ghost" onClick={() => { commit((pl) => splitEdge(pl, selection.index)); select({ kind: 'vertex', index: selection.index + 1 }) }}>Agregar esquina en el medio</Button>
      </div>
    )
  }

  if (selection.kind === 'column') {
    const c = plan.columns.find((x) => x.id === selection.id)
    if (!c) return null
    const upd = (patch: Partial<typeof c>) => commit((pl) => ({ ...pl, columns: pl.columns.map((x) => (x.id === c.id ? { ...x, ...patch } : x)) }))
    return (
      <div className="plan-sel">
        <h2 className="section-label">Columna</h2>
        <Field label="Forma">{() => (
          <Segmented label="Forma" value={c.shape} onChange={(shape) => upd({ shape })}
            options={[{ value: 'rect', label: <><Square size={14} aria-hidden /> Cuadrada</> }, { value: 'round', label: <><Circle size={14} aria-hidden /> Redonda</> }]} />
        )}</Field>
        <NumberStepper label={c.shape === 'round' ? 'Diámetro' : 'Ancho'} meters value={c.w} min={100} max={3000} step={50} onChange={(w) => upd(c.shape === 'round' ? { w, d: w } : { w })} />
        {c.shape === 'rect' && <NumberStepper label="Fondo" meters value={c.d} min={100} max={3000} step={50} onChange={(d) => upd({ d })} />}
        <TintField kind="column" value={c.color} onChange={(color) => upd({ color })} others={plan.columns.filter((x) => x.color !== c.color).length} all="todas las columnas"
          onAll={() => commit((pl) => ({ ...pl, columns: pl.columns.map((x) => ({ ...x, color: c.color })) }))} />
        <div className="plan-xy">
          <NumberStepper label="X" meters value={c.x} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(x) => upd({ x })} />
          <NumberStepper label="Y" meters value={c.y} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(y) => upd({ y })} />
        </div>
        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => del((pl) => removeItem(pl, 'column', c.id))}>Quitar columna</Button>
      </div>
    )
  }

  if (selection.kind === 'cota') {
    return (
      <div className="plan-sel">
        <h2 className="section-label">Cota</h2>
        <p className="muted small">Podés sacar esta medida sola; las demás quedan. Para que vuelvan todas: Capas → «Volver a mostrar las cotas eliminadas».</p>
        <Button size="sm" icon={Trash2} onClick={() => del((pl) => hideDim(pl, selection.id))}>Eliminar esta cota (o Supr)</Button>
      </div>
    )
  }

  if (selection.kind === 'wall') {
    const w = plan.walls.find((x) => x.id === selection.id)
    if (!w) return null
    const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)
    return (
      <div className="plan-sel">
        <h2 className="section-label">Tabique</h2>
        <NumberStepper label="Largo" meters value={Math.round(len)} min={100} max={500_000} step={1000} typedStep={10}
          onChange={(v) => commit((pl) => ({ ...pl, walls: pl.walls.map((x) => {
            if (x.id !== w.id) return x
            const k = v / (len || 1)
            return { ...x, b: { x: Math.round(x.a.x + (x.b.x - x.a.x) * k), y: Math.round(x.a.y + (x.b.y - x.a.y) * k) } }
          }) }))} />
        <div className="plan-xy">
          <NumberStepper label="Desde X" meters value={w.a.x} min={-500_000} max={500_000} step={1000} typedStep={10}
            onChange={(x) => commit((pl) => ({ ...pl, walls: pl.walls.map((q) => (q.id === w.id ? { ...q, a: { x, y: q.a.y }, b: { x: q.b.x + x - q.a.x, y: q.b.y } } : q)) }))} />
          <NumberStepper label="Desde Y" meters value={w.a.y} min={-500_000} max={500_000} step={1000} typedStep={10}
            onChange={(y) => commit((pl) => ({ ...pl, walls: pl.walls.map((q) => (q.id === w.id ? { ...q, a: { x: q.a.x, y }, b: { x: q.b.x, y: q.b.y + y - q.a.y } } : q)) }))} />
        </div>
        <NumberStepper label="Espesor" meters value={w.thickness} min={50} max={600} step={10}
          onChange={(thickness) => commit((pl) => ({ ...pl, walls: pl.walls.map((x) => (x.id === w.id ? { ...x, thickness } : x)) }))} />
        <NumberStepper label="Alto" meters value={wallTall(plan, w)} min={0} max={roofMax(plan)} step={500} typedStep={10}
          onChange={(height) => commit((pl) => ({ ...pl, walls: pl.walls.map((x) => (x.id === w.id ? { ...x, height } : x)) }))} />
        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => del((pl) => removeItem(pl, 'wall', w.id))}>Quitar tabique</Button>
      </div>
    )
  }

  if (selection.kind === 'door') {
    const d = plan.doors.find((x) => x.id === selection.id)
    if (!d) return null
    const upd = (patch: Partial<typeof d>) => commit((pl) => ({ ...pl, doors: pl.doors.map((x) => (x.id === d.id ? { ...x, ...patch } : x)) }))
    const puerta = doorKind(d) === 'puerta'
    const que = puerta ? 'puerta' : 'portón'
    const wallMax = d.wall ? doorWall(plan, d).height : roofMax(plan)
    return (
      <div className="plan-sel">
        <h2 className="section-label">{puerta ? 'Puerta' : 'Portón'}{d.wall ? ' (en un tabique)' : ''}</h2>
        <Field label="Qué es">{() => (
          <Segmented label="Qué es" value={puerta ? 'puerta' : 'porton'} options={[{ value: 'porton', label: 'Portón' }, { value: 'puerta', label: 'Puerta' }]}
            onChange={(v) => upd(v === 'puerta' ? { kind: 'puerta', color: d.color ?? DEFAULT_DOOR_COLOR, ...DOOR_DEFAULTS.puerta } : { kind: undefined, ...DOOR_DEFAULTS.porton })} />
        )}</Field>
        <Field label="Texto" hint={`Lo que dice el cartel, por ejemplo "${puerta ? 'Oficina' : 'Acceso A'}". Vacío: "${puerta ? 'Puerta' : 'Portón'}" y su ancho.`}>{(id) => (
          <Input id={id} value={d.name ?? ''} maxLength={40} placeholder={puerta ? 'Oficina' : 'Acceso A'} onChange={(e) => upd({ name: e.target.value || undefined })} />
        )}</Field>
        <Switch label="Mostrar el cartel" checked={d.label !== false} onChange={(v) => upd({ label: v ? undefined : false })} hint={`Apagado, ${puerta ? 'la puerta' : 'el portón'} queda sin texto en el plano y en el 3D.`} />
        <Colors label="Color" colors={DOOR_COLORS} value={d.color ?? (puerta ? DEFAULT_DOOR_COLOR : undefined)} onChange={(color) => upd({ color })} />
        <NumberStepper label="Ancho" meters value={d.width} min={puerta ? 600 : 800} max={puerta ? 3000 : 12_000} step={puerta ? 100 : 500} typedStep={10} onChange={(width) => upd({ width })} />
        {(() => {
          const e = doorEdge(plan, d)
          if (!e) return null
          const L = edgeLength(e)
          const from = Math.round(d.t * L - d.width / 2)
          return <NumberStepper label={d.wall ? 'Distancia desde la punta del tabique' : 'Distancia desde la esquina'} meters value={Math.max(0, from)} min={0} max={Math.max(0, Math.round(L - d.width))} step={d.wall ? 500 : 1000} typedStep={10}
            onChange={(v) => upd({ t: Math.min(1, Math.max(0, (v + d.width / 2) / (L || 1))) })}
            hint={d.wall ? `Desde donde empieza el tabique hasta el borde de la ${que}.` : `Desde la esquina ${d.edge + 1} hasta el borde del ${que}.`} />
        })()}
        <NumberStepper label="Alto" meters value={d.height} min={puerta ? 1800 : 2000} max={Math.max(2000, wallMax)} step={puerta ? 100 : 500} typedStep={10} onChange={(height) => upd({ height })}
          hint={d.wall && d.height > wallMax ? <span className="late">Más alto que el tabique ({metros(wallMax)}): en el 3D se recorta.</span> : undefined} />
        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => del((pl) => removeItem(pl, 'door', d.id))}>Quitar {que}</Button>
      </div>
    )
  }

  if (selection.kind === 'area') {
    const a = plan.rackAreas?.find((x) => x.id === selection.id)
    if (!a) return null
    const upd = (patch: Partial<typeof a>) => commit((pl) => updateRect(pl, 'area', a.id, () => patch))
    return (
      <div className="plan-sel">
        <h2 className="section-label">Zona de racks</h2>
        <Field label="Nombre">{(id) => <Input id={id} value={a.name} onChange={(e) => upd({ name: e.target.value })} />}</Field>
        <Field label="Filas">{() => (
          <Segmented label="Filas" value={a.orientation ?? layout.orientation} onChange={(orientation) => upd({ orientation })}
            options={[{ value: 'x', label: 'Horizontales' }, { value: 'y', label: 'Verticales' }]} />
        )}</Field>
        <ZoneProducts area={a} />
        <TintField kind="area" value={a.color} onChange={(color) => upd({ color })} others={(plan.rackAreas ?? []).filter((x) => x.color !== a.color).length} all="todas las zonas de racks"
          onAll={() => commit((pl) => ({ ...pl, rackAreas: pl.rackAreas?.map((x) => ({ ...x, color: a.color })) }))} />
        <div className="plan-xy">
          <NumberStepper label="Ancho" meters value={a.w} min={1000} max={500_000} step={1000} typedStep={10} onChange={(w) => upd({ w })} />
          <NumberStepper label="Fondo" meters value={a.d} min={1000} max={500_000} step={1000} typedStep={10} onChange={(d) => upd({ d })} />
        </div>
        <div className="plan-xy">
          <NumberStepper label="X" meters value={a.x} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(x) => upd({ x })} />
          <NumberStepper label="Y" meters value={a.y} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(y) => upd({ y })} />
        </div>
        <p className="muted small">Arrastrá el borde o el nombre para moverla y la manija de la esquina para cambiar el tamaño.</p>
        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => del((pl) => removeItem(pl, 'area', a.id))}>Quitar zona de racks</Button>
      </div>
    )
  }

  if (selection.kind === 'aisle') {
    const a = plan.aisles?.find((x) => x.id === selection.id)
    if (!a) return null
    const vertical = a.d > a.w
    const width = vertical ? a.w : a.d, length = vertical ? a.d : a.w
    const upd = (patch: Partial<typeof a>) => commit((pl) => updateRect(pl, 'aisle', a.id, () => patch))
    return (
      <div className="plan-sel">
        <h2 className="section-label">Pasillo {vertical ? 'vertical' : 'horizontal'}</h2>
        <Field label="Nombre" hint="Se escribe en el pasillo, en el plano y en el 3D (sin nombre dice «Pasillo»).">{(id) => <Input id={id} value={a.name ?? ''} maxLength={40} placeholder="Pasillo central" onChange={(e) => upd({ name: e.target.value || undefined })} />}</Field>
        <TintField kind="aisle" value={a.color} onChange={(color) => upd({ color })} others={(plan.aisles ?? []).filter((x) => x.color !== a.color).length} all="todos los pasillos"
          onAll={() => commit((pl) => ({ ...pl, aisles: pl.aisles?.map((x) => ({ ...x, color: a.color })) }))} />
        <NumberStepper label="Ancho del pasillo" meters value={width} min={800} max={20_000} step={500} typedStep={10}
          onChange={(v) => upd(vertical ? { w: v, x: Math.round(a.x + (a.w - v) / 2) } : { d: v, y: Math.round(a.y + (a.d - v) / 2) })}
          hint={width === 3000 ? 'Lo habitual: 3 m.' : <>Lo habitual es 3 m. <button type="button" className="link-btn" onClick={() => upd(vertical ? { w: 3000, x: Math.round(a.x + (a.w - 3000) / 2) } : { d: 3000, y: Math.round(a.y + (a.d - 3000) / 2) })}>Volver a 3 m</button></>} />
        <NumberStepper label="Largo" meters value={length} min={1000} max={500_000} step={1000} typedStep={10} onChange={(v) => upd(vertical ? { d: v } : { w: v })} />
        <div className="plan-xy">
          <NumberStepper label="X" meters value={a.x} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(x) => upd({ x })} />
          <NumberStepper label="Y" meters value={a.y} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(y) => upd({ y })} />
        </div>
        <Button size="sm" variant="ghost" icon={vertical ? RotateCcw : RotateCw} onClick={() => commit((pl) => rotateAisle(pl, a.id))}>Girar 90°</Button>
        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => del((pl) => removeItem(pl, 'aisle', a.id))}>Quitar pasillo</Button>
      </div>
    )
  }

  if (selection.kind === 'text') {
    const t = plan.texts?.find((x) => x.id === selection.id)
    if (!t) return null
    const upd = (patch: Partial<typeof t>) => commit((pl) => ({ ...pl, texts: pl.texts?.map((x) => (x.id === t.id ? { ...x, ...patch } : x)) }))
    return (
      <div className="plan-sel">
        <h2 className="section-label">Texto</h2>
        <Field label="Qué dice">{(id) => <Input id={id} value={t.text} onChange={(e) => upd({ text: e.target.value })} />}</Field>
        <TextStyle t={t} onChange={upd} />
        <div className="plan-xy">
          <NumberStepper label="X" meters value={t.x} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(x) => upd({ x })} />
          <NumberStepper label="Y" meters value={t.y} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(y) => upd({ y })} />
        </div>
        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => del((pl) => removeItem(pl, 'text', t.id))}>Quitar texto</Button>
      </div>
    )
  }

  if (selection.kind === 'object') {
    const o = plan.objects?.find((x) => x.id === selection.id)
    if (!o) return null
    const upd = (patch: Partial<typeof o>) => commit((pl) => updateObject(pl, o.id, patch))
    return (
      <div className="plan-sel">
        <h2 className="section-label">Objeto</h2>
        <Field label="Nombre">{(id) => <Input id={id} value={o.name} maxLength={40} onChange={(e) => upd({ name: e.target.value })} />}</Field>
        <ObjectFields o={o} onChange={upd} placed />
        <NumberStepper label="Altura desde el piso" meters value={o.z} min={0} max={20_000} step={100} typedStep={10} onChange={(z) => upd({ z })} hint={o.z ? undefined : 'Apoyado en el piso'} />
        <NumberStepper label="Giro" unit="°" value={o.rot} min={0} max={345} step={15} typedStep={1} onChange={(rot) => upd({ rot })} />
        <div className="plan-xy">
          <NumberStepper label="X" meters value={o.x} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(x) => upd({ x })} />
          <NumberStepper label="Y" meters value={o.y} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(y) => upd({ y })} />
        </div>
        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => del((pl) => removeItem(pl, 'object', o.id))}>Quitar objeto</Button>
      </div>
    )
  }

  if (selection.kind === 'paint') return <PaintEditor id={selection.id} />

  if (selection.kind === 'symbol') {
    const sy = plan.symbols?.find((x) => x.id === selection.id)
    if (!sy) return null
    const upd = (patch: Partial<typeof sy>) => commit((pl) => ({ ...pl, symbols: pl.symbols?.map((x) => (x.id === sy.id ? { ...x, ...patch } : x)) }))
    return (
      <div className="plan-sel">
        <h2 className="section-label">Símbolo</h2>
        <Field label="Qué es">{(id) => (
          <Select id={id} value={sy.kind} onChange={(e) => upd({ kind: e.target.value as typeof sy.kind })}>
            {SYMBOL_KINDS.map((k) => <option key={k} value={k}>{SYMBOLS[k].label}</option>)}
          </Select>
        )}</Field>
        {/* lo primero de una persona es su pose: va arriba, antes de la posición */}
        {sy.kind === 'persona' && (
          <PersonFields look={sy.look} onChange={(look) => upd({ look })} others={(plan.symbols ?? []).filter((x) => x.kind === 'persona' && x.id !== sy.id).length}
            onAll={(clothes) => commit((pl) => ({ ...pl, symbols: pl.symbols?.map((x) => (x.kind === 'persona' ? { ...x, look: { ...x.look, ...clothes } } : x)) }))} />
        )}
        <div className="plan-xy">
          <NumberStepper label="X" meters value={sy.x} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(x) => upd({ x })} />
          <NumberStepper label="Y" meters value={sy.y} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(y) => upd({ y })} />
        </div>
        {/* las personas y los autoelevadores son figuras: se giran para que miren hacia donde va */}
        {isFigure(sy.kind) && <>
          <NumberStepper label="Giro" unit="°" value={sy.rot ?? 0} min={0} max={345} step={15} typedStep={1} onChange={(rot) => upd({ rot })}
            hint="Hacia dónde mira. También con la tecla R (gira de a 45°)." />
          <Button size="sm" icon={RotateCw} onClick={() => upd({ rot: ((sy.rot ?? 0) + 90) % 360 })}>Girar 90°</Button>
        </>}
        {sy.kind === 'autoelevador' && (
          <TintField kind="autoelevador" value={sy.color} onChange={(color) => upd({ color })} others={(plan.symbols ?? []).filter((x) => x.kind === 'autoelevador').filter((x) => x.color !== sy.color).length} all="todos los autoelevadores"
            onAll={() => commit((pl) => ({ ...pl, symbols: pl.symbols?.map((x) => (x.kind === 'autoelevador' ? { ...x, color: sy.color } : x)) }))} />
        )}
        {sy.kind === 'apilador' && (() => {
          const h = stackerHeights(sy), model = sy.model ?? STACKER_DEFAULTS.model
          return <>
            <Field label="Modelo">{() => (
              <Segmented label="Modelo de apilador" value={model} onChange={(m) => upd({ model: m })}
                options={[{ value: 'timon', label: 'Con timón (a pie)' }, { value: 'cabina', label: 'Operador a bordo' }]} />
            )}</Field>
            <NumberStepper label="Hasta dónde levanta" meters value={h.maxLift} min={1500} max={8000} step={100} typedStep={10} onChange={(maxLift) => upd({ maxLift, lift: Math.min(h.lift, maxLift) })}
              hint={`El mástil mide ${metros(h.closed)} bajo y ${metros(h.max)} con todo arriba.`} />
            <NumberStepper label="Altura de las horquillas" meters value={h.lift} min={STACKER_MIN_LIFT} max={h.maxLift} step={100} typedStep={10} onChange={(lift) => upd({ lift })}
              hint={`Así, el mástil llega a ${metros(h.top)}.`} />
            <SurfaceColor label="Color" colors={[{ id: 'fabrica', name: 'El del modelo', hex: STACKER_COLORS[model] }, ...OBJECT_COLORS]} value={sy.color} onChange={(color) => upd({ color })} />
          </>
        })()}
        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => del((pl) => removeItem(pl, 'symbol', sy.id))}>Quitar símbolo</Button>
      </div>
    )
  }

  if (selection.kind === 'dim') {
    const d = plan.dims?.find((x) => x.id === selection.id)
    if (!d) return null
    const L = Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y)
    return (
      <div className="plan-sel">
        <h2 className="section-label">Cota · {metros(L)}</h2>
        <NumberStepper label="Separación de la línea" meters value={d.offset} min={-50_000} max={50_000} step={500} typedStep={10}
          onChange={(offset) => commit((pl) => ({ ...pl, dims: pl.dims?.map((x) => (x.id === d.id ? { ...x, offset } : x)) }))}
          hint="Corre la línea de la cota hacia un lado o el otro (con signo menos, al otro lado)." />
        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => del((pl) => removeItem(pl, 'dim', d.id))}>Quitar cota</Button>
      </div>
    )
  }

  if (selection.kind !== 'zone') return null
  const z = plan.zones.find((x) => x.id === selection.id)
  if (!z) return null
  const upd = (patch: Partial<typeof z>) => commit((pl) => ({ ...pl, zones: pl.zones.map((x) => (x.id === z.id ? { ...x, ...patch } : x)) }))
  return (
    <div className="plan-sel">
      <h2 className="section-label">Zona libre</h2>
      <Field label="Nombre">{(id) => <Input id={id} value={z.name} onChange={(e) => upd({ name: e.target.value })} />}</Field>
      <TintField kind="zone" value={z.color} onChange={(color) => upd({ color })} others={plan.zones.filter((x) => x.color !== z.color).length} all="todas las zonas libres"
        onAll={() => commit((pl) => ({ ...pl, zones: pl.zones.map((x) => ({ ...x, color: z.color })) }))} />
      <NumberStepper label="Ancho" meters value={z.w} min={500} max={200_000} step={1000} typedStep={10} onChange={(w) => upd({ w })} />
      <NumberStepper label="Fondo" meters value={z.d} min={500} max={200_000} step={1000} typedStep={10} onChange={(d) => upd({ d })} />
      <div className="plan-xy">
        <NumberStepper label="X" meters value={z.x} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(x) => upd({ x })} />
        <NumberStepper label="Y" meters value={z.y} min={-500_000} max={500_000} step={1000} typedStep={10} onChange={(y) => upd({ y })} />
      </div>
      <Button size="sm" variant="ghost" icon={Trash2} onClick={() => del((pl) => removeItem(pl, 'zone', z.id))}>Quitar zona</Button>
    </div>
  )
}

/* ------------------------------ Arranque rápido y columnas ------------------------------ */

function QuickStart() {
  const { commit, select } = usePlan()
  const [L, setL] = useState(32_000)
  const [W, setW] = useState(22_000)
  return (
    <details className="plan-more">
      <summary>Empezar con un depósito rectangular</summary>
      <NumberStepper label="Largo" meters value={L} min={2000} max={500_000} step={1000} typedStep={10} onChange={setL} />
      <NumberStepper label="Ancho" meters value={W} min={2000} max={500_000} step={1000} typedStep={10} onChange={setW} />
      <Button size="sm" onClick={() => { commit((p) => rectanglePlan(L, W, { wallHeight: p.wallHeight, wallThickness: p.wallThickness, racks: p.racks ? [] : undefined })); select(null) }} block>
        Reemplazar el plano por {fmt(L / 1000)} × {fmt(W / 1000)} m
      </Button>
    </details>
  )
}

function ColumnGrid() {
  const { commit } = usePlan()
  const [dx, setDx] = useState(10_000)
  const [dy, setDy] = useState(10_000)
  const [size, setSize] = useState(400)
  return (
    <details className="plan-more">
      <summary><Grid3x3 size={15} aria-hidden /> Grilla de columnas</summary>
      <NumberStepper label="Separación a lo largo" meters value={dx} min={2000} max={50_000} step={1000} typedStep={10} onChange={setDx} />
      <NumberStepper label="Separación a lo ancho" meters value={dy} min={2000} max={50_000} step={1000} typedStep={10} onChange={setDy} />
      <NumberStepper label="Medida de la columna" meters value={size} min={150} max={1500} step={50} onChange={setSize} />
      <Button size="sm" onClick={() => commit((p) => columnGrid(p, dx, dy, size))} block>Generar columnas (reemplaza las actuales)</Button>
    </details>
  )
}

/**
 * Las herramientas para marcar dónde van los racks (zonas de racks y pasillos), sueltas: para usar
 * en el paso de la distribución sin volver al plano del depósito.
 */
export function MarkTools() {
  const { tool, setTool, plan } = usePlan()
  const ids: PlanTool[] = ['select', 'area', 'aisle']
  const current = TOOLS.find((t) => t.id === tool && ids.includes(t.id))
  const n = (plan.rackAreas?.length ?? 0), k = (plan.aisles?.length ?? 0)
  return (
    <div className="mark-tools">
      <h2 className="section-label">Dónde van los racks</h2>
      <div className="plan-tools" role="toolbar" aria-label="Marcar zonas de racks y pasillos">
        {TOOLS.filter((t) => ids.includes(t.id)).map((t) => (
          <button key={t.id} type="button" className={`plan-tool${tool === t.id ? ' is-active' : ''}`} aria-pressed={tool === t.id} onClick={() => setTool(t.id)} title={t.label}>
            <t.icon size={18} aria-hidden /><span>{t.label}</span>
          </button>
        ))}
      </div>
      <p className="muted small">
        {current && current.id !== 'select' ? current.help
          : n || k ? `${n ? `${n} ${n === 1 ? 'zona de racks' : 'zonas de racks'}` : 'Sin zona de racks (se llena todo el depósito)'}${k ? ` · ${k} ${k === 1 ? 'pasillo marcado' : 'pasillos marcados'}` : ''}. Tocá una zona o un pasillo en el plano para cambiarlo.`
            : 'Si querés, marcá en el plano dónde van los racks; sin zona, se llena todo el depósito y los racks a mano van donde quieras. También podés marcar los pasillos que necesitás.'}
      </p>
    </div>
  )
}

/**
 * Forma, medidas y color de un objeto propio (se usa acá y en "Mis piezas"). `placed`: ya está en el
 * depósito; ahí una escalera no ofrece ser caja o cilindro (parecían otros tipos de escalera).
 */
export function ObjectFields({ o, onChange, placed = false }: { o: ObjectShape; onChange(patch: Partial<ObjectShape>): void; placed?: boolean }) {
  const stairs = o.shape === 'escalera'
  return <>
    {!(placed && stairs) && <Field label="Forma">{() => (
      <Segmented label="Forma" value={o.shape} onChange={(shape) => onChange(shape === 'escalera' ? { shape, w: Math.max(o.w, 1500), d: Math.min(o.d, 1500), h: Math.max(o.h, 1000), color2: o.color2 ?? '#30353c' } : { shape })}
        options={[{ value: 'caja', label: 'Caja' }, { value: 'cilindro', label: 'Cilindro' }, { value: 'escalera', label: 'Escalera' }]} />
    )}</Field>}
    {stairs && <Field label="Tipo de escalera" hint={o.open ? 'Sólo los peldaños sobre las zancas: se ve a través.' : 'Un bloque escalonado, sin vacío abajo.'}>{() => (
      <Segmented label="Tipo de escalera" value={o.open ? 'abierta' : 'cerrada'} onChange={(v) => onChange({ open: v === 'abierta' })}
        options={[{ value: 'abierta', label: 'Abierta' }, { value: 'cerrada', label: 'Cerrada' }]} />
    )}</Field>}
    <div className="plan-xy">
      <NumberStepper label={o.shape === 'cilindro' ? 'Diámetro' : stairs ? 'Largo (lo que avanza)' : 'Largo'} meters value={o.w} min={50} max={30_000} step={100} typedStep={10} onChange={(w) => onChange({ w })} />
      {o.shape !== 'cilindro' && <NumberStepper label="Ancho" meters value={o.d} min={50} max={30_000} step={100} typedStep={10} onChange={(d) => onChange({ d })} />}
    </div>
    <NumberStepper label="Alto" meters value={o.h} min={10} max={20_000} step={100} typedStep={10} onChange={(h) => onChange({ h })} />
    {stairs && <>
      <NumberStepper label="Peldaños" value={stairSteps(o)} min={2} max={80} step={1} onChange={(steps) => onChange({ steps })}
        hint={`Cada peldaño sube ${Math.round(o.h / stairSteps(o))} mm y avanza ${Math.round(o.w / stairSteps(o))} mm.${o.steps !== undefined ? '' : ' Automático: uno cada 18 cm.'}`} />
    </>}
    <Colors label={stairs ? 'Color de los peldaños' : 'Color'} colors={OBJECT_COLORS} value={o.color} onChange={(color) => onChange({ color })} />
    {stairs && <Colors label="Color de la estructura (zancas, baranda)" colors={OBJECT_COLORS} value={o.color2 ?? '#30353c'} onChange={(color2) => onChange({ color2 })} />}
  </>
}

/**
 * El alto de cada pared del contorno por separado (por ejemplo, un lado abierto y los otros con
 * pared). También se cambia tocando la pared en el plano o en el 3D.
 */
function EdgeHeights() {
  const { plan, commit, select } = usePlan()
  const es = edges(plan.outline)
  if (es.length < 3) return null
  const own = plan.outline.heights?.some((h) => h !== null && h !== undefined)
  return (
    <details className="plan-more" open={own}>
      <summary>Alto de cada pared por separado</summary>
      <p className="muted small">Con 0 esa pared no está. También podés tocar una pared en el plano o en el 3D.</p>
      {es.length > 12
        ? <p className="muted small">Este depósito tiene {es.length} paredes: tocá la que quieras en el plano para cambiarle el alto.</p>
        : es.map((e) => (
          <div key={e.index} className="edge-h" onFocus={() => select({ kind: 'edge', index: e.index })}>
            <NumberStepper label={`Pared ${e.index + 1} · ${metros(Math.round(edgeLength(e)))} de largo`} meters value={edgeHeight(plan, e.index)} min={0} max={20_000} step={1000} typedStep={10}
              onChange={(h) => commit((pl) => setEdgeHeight(pl, e.index, h))} />
          </div>
        ))}
      {own && <Button size="sm" variant="ghost" onClick={() => commit((pl) => ({ ...pl, outline: { ...pl.outline, heights: undefined } }))}>Todas con el mismo alto ({metros(plan.wallHeight)})</Button>}
    </details>
  )
}

/** Hasta dónde pueden subir un tabique o un portón: el alto de las paredes (sin paredes, 20 m). */
const roofMax = (plan: Plan) => (plan.wallHeight > 0 ? plan.wallHeight : 20_000)
/** El alto de un tabique: el suyo, o 3 m; nunca más que las paredes (si hay). */
const wallTall = (plan: Plan, w: Plan['walls'][number]) => Math.min(roofMax(plan), w.height ?? 3000)

/* ------------------------------ Formato de los textos ------------------------------ */

type TextFormat = Pick<PlanText, 'size' | 'font' | 'bold' | 'italic' | 'underline' | 'color' | 'align'>
const TEXT_SIZES = [{ value: 300, label: 'Chico' }, { value: 600, label: 'Mediano' }, { value: 1000, label: 'Grande' }, { value: 2000, label: 'Enorme' }]

/** Tipografía, tamaño, negrita, cursiva, subrayado, alineación y color de un texto (o de varios juntos). */
function TextStyle({ t, onChange }: { t: TextFormat; onChange(patch: Partial<TextFormat>): void }) {
  const bold = t.bold !== false
  const align = t.align ?? 'center'
  const toggle = (on: boolean, label: string, Icon: LucideIcon, patch: Partial<TextFormat>) => (
    <button type="button" className={`txt-btn${on ? ' is-on' : ''}`} aria-pressed={on} title={label} aria-label={label} onClick={() => onChange(patch)}><Icon size={16} aria-hidden /></button>
  )
  return <>
    <Field label="Tipografía">{(id) => (
      <Select id={id} value={TEXT_FONTS.some((f) => f.id === t.font) ? t.font : 'sistema'} onChange={(e) => onChange({ font: e.target.value === 'sistema' ? undefined : e.target.value })}
        style={{ fontFamily: fontCss(t.font) }}>
        {TEXT_FONTS.map((f) => <option key={f.id} value={f.id} style={{ fontFamily: f.css }}>{f.name}</option>)}
      </Select>
    )}</Field>
    <div className="txt-tools" role="toolbar" aria-label="Formato del texto">
      {toggle(bold, 'Negrita', Bold, { bold: !bold })}
      {toggle(!!t.italic, 'Cursiva', Italic, { italic: !t.italic || undefined })}
      {toggle(!!t.underline, 'Subrayado', Underline, { underline: !t.underline || undefined })}
      <span className="txt-tools__sep" aria-hidden />
      {toggle(align === 'left', 'Alinear a la izquierda', AlignLeft, { align: 'left' })}
      {toggle(align === 'center', 'Centrar', AlignCenter, { align: undefined })}
      {toggle(align === 'right', 'Alinear a la derecha', AlignRight, { align: 'right' })}
    </div>
    <Field label="Tamaño">{() => (
      <Segmented label="Tamaño" value={String(TEXT_SIZES.find((x) => x.value === t.size)?.value ?? '')} onChange={(v) => onChange({ size: Number(v) })}
        options={TEXT_SIZES.map((x) => ({ value: String(x.value), label: x.label }))} />
    )}</Field>
    <NumberStepper label="Alto de la letra (a medida)" meters value={t.size} min={100} max={5000} step={100} typedStep={10} onChange={(size) => onChange({ size })} />
    <SurfaceColor label="Color del texto" colors={TEXT_COLORS} value={t.color} onChange={(color) => onChange({ color })} />
  </>
}

/* ------------------------------ Varias cosas juntas ------------------------------ */

const same = (vals: number[]) => vals.every((v) => v === vals[0])
const plural2 = (n: number, one: string, many: string) => (n === 1 ? `El ${one}` : `Los ${n} ${many}`)

/**
 * Con varias cosas elegidas: las medidas que tienen en común, para cambiarlas todas de una vez (por
 * ejemplo el largo, el espesor y el alto de varios tabiques). Si eran distintas, muestra la de la
 * primera y avisa; lo que se ponga vale para todas.
 */
function GroupFields({ items }: { items: PickItem[] }) {
  const { plan, commit } = usePlan()
  const ids = (k: PickItem['kind']) => new Set(items.filter((i) => i.kind === k).map((i) => i.id))
  const out: ReactNode[] = []
  const differ = (vals: number[]) => (same(vals) ? undefined : 'Ahora no son iguales: lo que pongas vale para todos.')

  const wallIds = ids('wall'), walls = plan.walls.filter((w) => wallIds.has(w.id))
  if (walls.length > 1) {
    const lens = walls.map((w) => Math.round(Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)))
    const heights = walls.map((w) => wallTall(plan, w))
    const each = (fn: (w: (typeof walls)[number]) => Partial<(typeof walls)[number]>) => commit((pl) => ({ ...pl, walls: pl.walls.map((w) => (wallIds.has(w.id) ? { ...w, ...fn(w) } : w)) }))
    out.push(
      <fieldset key="w" className="group-fields">
        <legend>{plural2(walls.length, 'tabique', 'tabiques')}</legend>
        <NumberStepper label="Largo" meters value={lens[0]} min={100} max={500_000} step={1000} typedStep={10} hint={differ(lens)}
          onChange={(v) => each((w) => { const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1, k = v / L; return { b: { x: Math.round(w.a.x + (w.b.x - w.a.x) * k), y: Math.round(w.a.y + (w.b.y - w.a.y) * k) } } })} />
        <NumberStepper label="Espesor" meters value={walls[0].thickness} min={50} max={600} step={10} hint={differ(walls.map((w) => w.thickness))} onChange={(thickness) => each(() => ({ thickness }))} />
        <NumberStepper label="Alto" meters value={heights[0]} min={0} max={roofMax(plan)} step={500} typedStep={10} hint={differ(heights)} onChange={(height) => each(() => ({ height }))} />
      </fieldset>,
    )
  }

  const colIds = ids('column'), cols = plan.columns.filter((c) => colIds.has(c.id))
  if (cols.length > 1) {
    const each = (fn: (c: (typeof cols)[number]) => Partial<(typeof cols)[number]>) => commit((pl) => ({ ...pl, columns: pl.columns.map((c) => (colIds.has(c.id) ? { ...c, ...fn(c) } : c)) }))
    const round = cols.every((c) => c.shape === 'round')
    out.push(
      <fieldset key="c" className="group-fields">
        <legend>{plural2(cols.length, 'columna', 'columnas')}</legend>
        <Field label="Forma">{() => (
          <Segmented label="Forma" value={round ? 'round' : 'rect'} onChange={(shape) => each((c) => (shape === 'round' ? { shape, d: c.w } : { shape }))}
            options={[{ value: 'rect', label: <><Square size={14} aria-hidden /> Cuadradas</> }, { value: 'round', label: <><Circle size={14} aria-hidden /> Redondas</> }]} />
        )}</Field>
        <NumberStepper label={round ? 'Diámetro' : 'Ancho'} meters value={cols[0].w} min={100} max={3000} step={50} hint={differ(cols.map((c) => c.w))} onChange={(w) => each((c) => (c.shape === 'round' ? { w, d: w } : { w }))} />
        {!round && <NumberStepper label="Fondo" meters value={cols[0].d} min={100} max={3000} step={50} hint={differ(cols.map((c) => c.d))} onChange={(d) => each((c) => (c.shape === 'round' ? {} : { d }))} />}
        <TintField kind="column" value={cols[0].color} onChange={(color) => each(() => ({ color }))} />
      </fieldset>,
    )
  }

  const doorIds = ids('door'), doors = plan.doors.filter((d) => doorIds.has(d.id))
  if (doors.length > 1) {
    const each = (patch: Partial<(typeof doors)[number]>) => commit((pl) => ({ ...pl, doors: pl.doors.map((d) => (doorIds.has(d.id) ? { ...d, ...patch } : d)) }))
    out.push(
      <fieldset key="d" className="group-fields">
        <legend>{plural2(doors.length, 'portón', 'portones')}</legend>
        <NumberStepper label="Ancho" meters value={doors[0].width} min={800} max={12_000} step={500} typedStep={10} hint={differ(doors.map((d) => d.width))} onChange={(width) => each({ width })} />
        <NumberStepper label="Alto" meters value={doors[0].height} min={2000} max={roofMax(plan)} step={500} typedStep={10} hint={differ(doors.map((d) => d.height))} onChange={(height) => each({ height })} />
      </fieldset>,
    )
  }

  // varias líneas pintadas: el color, el ancho y el punteado de todas a la vez
  const paintIds = ids('paint'), paints = (plan.paints ?? []).filter((l) => paintIds.has(l.id))
  if (paints.length > 1) {
    out.push(
      <fieldset key="paint" className="group-fields">
        <legend>{plural2(paints.length, 'línea pintada', 'líneas pintadas')}</legend>
        <PaintFields style={paints[0]} onChange={(patch) => commit((pl) => ({ ...pl, paints: pl.paints?.map((l) => (paintIds.has(l.id) ? { ...l, ...patch } : l)) }))} />
      </fieldset>,
    )
  }

  // zonas libres, zonas de racks y pasillos: ancho y fondo
  const rects: ['zone' | 'area' | 'aisle', string, string, { id: string; w: number; d: number; color?: string }[]][] = [
    ['zone', 'zona libre', 'zonas libres', plan.zones], ['area', 'zona de racks', 'zonas de racks', plan.rackAreas ?? []], ['aisle', 'pasillo', 'pasillos', plan.aisles ?? []],
  ]
  for (const [kind, one, many, list] of rects) {
    const set = ids(kind), rs = list.filter((r) => set.has(r.id))
    if (rs.length < 2) continue
    const each = (patch: { w?: number; d?: number; color?: string }) => commit((pl) => {
      const fix = <T extends { id: string }>(xs: T[] | undefined) => xs?.map((r) => (set.has(r.id) ? { ...r, ...patch } : r))
      return kind === 'zone' ? { ...pl, zones: fix(pl.zones)! } : kind === 'area' ? { ...pl, rackAreas: fix(pl.rackAreas) } : { ...pl, aisles: fix(pl.aisles) }
    })
    out.push(
      <fieldset key={kind} className="group-fields">
        <legend>{plural2(rs.length, one, many)}</legend>
        <div className="plan-xy">
          <NumberStepper label="Ancho" meters value={rs[0].w} min={500} max={500_000} step={1000} typedStep={10} hint={differ(rs.map((r) => r.w))} onChange={(w) => each({ w })} />
          <NumberStepper label="Fondo" meters value={rs[0].d} min={500} max={500_000} step={1000} typedStep={10} hint={differ(rs.map((r) => r.d))} onChange={(d) => each({ d })} />
        </div>
        <TintField kind={kind} value={rs[0].color} onChange={(color) => each({ color })} />
      </fieldset>,
    )
  }

  const textIds = ids('text'), texts = (plan.texts ?? []).filter((t) => textIds.has(t.id))
  if (texts.length > 1) {
    out.push(
      <fieldset key="t" className="group-fields">
        <legend>{plural2(texts.length, 'texto', 'textos')}</legend>
        <TextStyle t={texts[0]} onChange={(patch) => commit((pl) => ({ ...pl, texts: pl.texts?.map((t) => (textIds.has(t.id) ? { ...t, ...patch } : t)) }))} />
      </fieldset>,
    )
  }
  return out.length ? <>{out}</> : null
}
