/**
 * PANEL DEL COTIZADOR (columna izquierda). Dos formas de usarlo:
 *  - Paso a paso: un paso por vez, con una ayuda corta y Anterior / Siguiente.
 *  - Ver todo: todas las opciones juntas, para quien ya sabe qué quiere.
 * Cada cambio rearma la estructura y el 3D al instante.
 */
import { DRIVE_IN } from '../../../shared/rack/driveIn'
import { levelMoves, SHELVING } from '../../../shared/rack/shelving'
import { beamLevelsOf, levelsLabel, levelWord } from '../../../shared/rack/modules'
import { useEffect, useState, type ReactNode } from 'react'
import { Calculator, ChevronLeft, ChevronRight, Copy, Download, Lightbulb, Plus, Trash2, Warehouse } from 'lucide-react'
import { PRODUCT_TYPES, type ProductGroup } from '../../../shared/catalog'
import { materialsTotal } from '../../../shared/rack/bom'
import { beamCapacityForSpan } from '../../../shared/rack/rules'
import { colorName, DEFAULT_CONFIGURATION, DESIGN_RULES, GALVANIZED, OFFICIAL_REFERENCE, PAINT_COLORS, PALLET_TYPES } from '../../../shared/rack/technicalSpecs'
import type { AccessoryConfig, ComponentCounts, ConnectorSpec, ConnectorsConfig, LevelAccessories, MaterialLine, RackStructure, RowEnd, UprightColor } from '../../../shared/rack/types'
import { clawTope, clawDouble, clawOf, cardTitle, DEFAULT_LOAD_CARD, sanitizeLoadCard, type LoadCardStyle } from '../../../shared/rack/types'
import { deckName, levelBackMesh, levelDecking, levelSlats, slatPieceWidth, levelSupportCount, levelSupports, MAX_SLATS, MAX_SUPPORTS } from '../../../shared/rack/levelAccessories'

import { Colors, SurfaceColor, type ColorOption } from '../../components/Colors'
import { NumberStepper, Switch } from '../../components/fields'
import { Badge, Button, Field, KeyValue, Segmented, Select } from '../../components/ui'
import { fmt, plural } from '../../lib/format'
import { STEPS, useDesigner, type StepId } from './designerStore'
import { metros } from '../../../shared/units'
import { PIECE_LIMITS, profilesOf, tableCapacity } from '../../../shared/rack/profiles'
import { DEFAULT_LOAD, loadAt, loadOf, PALLET_TARE, ROLL_COLORS, rollOverhang, shapeOf, shelfArea, stackBoxes, stackOf, unitHeight, WHOLE_LOAD, palletKey, palletNote } from '../../../shared/rack/load'
import { patchLoad, pickedScope, removePickedBox, setOwnLoad, setPickedBoxKg, setPalletOwn, removePicked, restorePallets, setGroupNote } from './boxEdit'
import { FrameKindFields } from './FrameKindFields'
import { BeamSelect } from './BeamOptions'
import { CONNECTOR_DEFAULTS, CONNECTOR_LIMITS, spacerSpec, wallTieSpec } from '../../../shared/rack/connectors'

const L = DESIGN_RULES.limits
const mm = metros
const kg = (n: number) => `${fmt(n)} kg`

const META: Record<StepId, { title: string; short: string; help: string }> = {
  producto: { title: 'Qué querés cotizar', short: 'Producto', help: 'Elegí el sistema. Los que dicen "Próximamente" se van sumando al sistema.' },
  medidas: { title: 'Medidas del rack', short: 'Medidas', help: 'Alto, profundidad y largo de viga. Si una parte del rack tiene otra altura u otro largo de viga, activá "Tramos con medidas distintas".' },
  carga: { title: 'Pallet y carga', short: 'Carga', help: 'El pallet define cuántos entran por módulo. Si el cliente usa uno especial, elegí "A medida" y cargá sus medidas.' },
  estructura: { title: 'Estructura y distribución', short: 'Estructura', help: 'La columna y la viga se eligen solas según la carga. Si querés otra, elegila y el sistema te avisa si no alcanza.' },
  accesorios: { title: 'Accesorios', short: 'Accesorios', help: 'Protección, seguridad y piso de los niveles. Cada accesorio suma sus piezas a la lista de materiales.' },
  resumen: { title: 'Resumen y materiales', short: 'Resumen', help: 'Todas las piezas que lleva el rack. Desde acá se pide el presupuesto o se agrega al almacén.' },
}

/** Qué puede hacer el resumen. Sin onWarehouse (cotizador suelto o sin permiso) no aparece "Agregar al almacén". */
export interface PanelActions { onQuote(): void; onWarehouse?: () => void; quoteLabel?: string }

export function CotizadorPanel({ s, actions }: { s: RackStructure; actions: PanelActions }) {
  const { mode, setMode } = useDesigner()
  return (
    <section className="designer__panel cotizador" aria-label="Cotizador">
      <Segmented label="Modo del panel" value={mode} onChange={setMode}
        options={[{ value: 'guiado', label: 'Paso a paso' }, { value: 'todo', label: 'Ver todo' }]} />
      {mode === 'guiado'
        ? <Guided s={s} actions={actions} />
        : STEPS.filter((id) => id !== 'producto').map((id) => (
          <div key={id} className="cot-block">
            <h2 className="section-label">{META[id].short}</h2>
            <StepBody id={id} s={s} actions={actions} />
          </div>
        ))}
    </section>
  )
}

function Guided({ s, actions }: { s: RackStructure; actions: PanelActions }) {
  const { step, goTo } = useDesigner()
  const i = STEPS.indexOf(step)
  const next = STEPS[i + 1]
  return (
    <>
      <ol className="cot-steps" aria-label="Pasos">
        {STEPS.map((id, j) => (
          <li key={id}>
            <button type="button" className={`cot-step${j === i ? ' is-current' : ''}${j < i ? ' is-done' : ''}`} aria-current={j === i ? 'step' : undefined} onClick={() => goTo(id)} title={META[id].title}>
              <span className="cot-step__n">{j + 1}</span>
              <span className="cot-step__t">{META[id].short}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="cot-head">
        <span className="cot-head__k">Paso {i + 1} de {STEPS.length}</span>
        <h2 className="cot-head__t">{META[step].title}</h2>
      </div>
      <p className="cot-help"><Lightbulb size={16} aria-hidden /><span>{META[step].help}</span></p>
      <StepBody id={step} s={s} actions={actions} />
      <div className="cot-nav">
        <Button variant="ghost" icon={ChevronLeft} disabled={i === 0} onClick={() => goTo(STEPS[i - 1])}>Anterior</Button>
        {next && <Button variant="primary" onClick={() => goTo(next)}>{META[next].short} <ChevronRight size={16} aria-hidden /></Button>}
      </div>
    </>
  )
}

function StepBody({ id, s, actions }: { id: StepId; s: RackStructure; actions: PanelActions }) {
  switch (id) {
    case 'producto': return <ProductStep />
    case 'medidas': return <DimensionsStep s={s} />
    case 'carga': return <LoadStep s={s} />
    case 'estructura': return <StructureStep s={s} />
    case 'accesorios': return <AccessoriesStep s={s} />
    case 'resumen': return <SummaryStep s={s} actions={actions} />
  }
}

/* ------------------------------ 1. Producto ------------------------------ */

function ProductStep() {
  const { productId, setProduct, goTo } = useDesigner()
  const groups = [...new Set(PRODUCT_TYPES.map((p) => p.group))] as ProductGroup[]
  return (
    <div className="cot-products">
      {groups.map((g) => (
        <div key={g} className="cot-products__group">
          <h3 className="cot-products__title">{g}</h3>
          {PRODUCT_TYPES.filter((p) => p.group === g).map((p) => (
            <button key={p.id} type="button" disabled={!p.available}
              className={`cot-product${productId === p.id ? ' is-selected' : ''}`}
              aria-pressed={productId === p.id}
              onClick={() => { setProduct(p.id); goTo('medidas') }}>
              <span className="cot-product__name">{p.name}{!p.available && <Badge>Próximamente</Badge>}</span>
              <span className="cot-product__summary">{p.summary}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}

/* ------------------------------ 2. Medidas ------------------------------ */

function DimensionsStep({ s }: { s: RackStructure }) {
  const { config, update, setSections } = useDesigner()
  const multi = (config.sections?.length ?? 0) > 0, shelf = !!config.shelving
  const minLevels = config.floorStorage ? 2 : 1
  const toggleSections = (on: boolean) => {
    if (on) setSections([{ modules: s.modulesPerRow, width: s.config.width, height: s.config.height, levels: s.config.levels }])
    // al volver a un rack uniforme se conservan las medidas del primer tramo y las posiciones que había
    else update({ sections: [], width: s.sections[0].width, height: s.sections[0].height, levels: s.sections[0].levels, positions: s.positionsAvailable })
  }
  return (
    <div className="cot-fields">
      <FrameKindFields s={s} />
      {!shelf && <Switch label="Tramos con medidas distintas" checked={multi} onChange={toggleSections}
        hint="Partes del rack con otra altura, otro largo de viga u otra cantidad de niveles." />}
      {multi ? <Sections s={s} /> : <>
        {!shelf && <NumberStepper label="Largo de viga (ancho del módulo)" meters value={config.width} min={L.width.min} max={L.width.max} step={50} typedStep={10} slider onChange={(width) => update({ width })} />}
        <NumberStepper label="Altura" meters value={config.height} min={shelf ? SHELVING.height.min : L.height.min} max={L.height.max} step={100} typedStep={10} slider onChange={(height) => update({ height })}
          hint={!shelf && config.height > OFFICIAL_REFERENCE.maxHeight ? <span className="late">Supera los {mm(OFFICIAL_REFERENCE.maxHeight)} publicados.</span> : undefined} />
        <NumberStepper label={shelf ? 'Cantidad de estantes en total' : 'Cantidad de posiciones'} value={config.positions} min={L.positions.min} max={L.positions.max} step={1} slider onChange={(positions) => update({ positions })}
          hint={`${shelf ? plural(s.storageLevels, 'estante', 'estantes') : plural(s.palletsPerModule * s.storageLevels, 'posición', 'posiciones')} por módulo · crece hacia la derecha`} />
        <NumberStepper label={shelf ? 'Estantes por módulo' : 'Niveles por módulo'} value={beamLevelsOf(config.levels, config.floorStorage)} min={shelf ? SHELVING.levels.min : Math.max(1, beamLevelsOf(minLevels, config.floorStorage))} max={L.levels.max - (config.floorStorage ? 1 : 0)} step={1} slider
          onChange={(v) => update({ levels: v + (config.floorStorage ? 1 : 0) })} hint={shelf ? undefined : <>Este módulo: <strong>{levelsLabel(config.levels, config.floorStorage, config.driveIn)}</strong>. El piso no cuenta.</>} />
      </>}
      {!shelf && <Switch label="Usar el piso como primer nivel" checked={config.floorStorage}
        onChange={(floorStorage) => update({
          floorStorage,
          levels: Math.max(config.levels, floorStorage ? 2 : 1),
          sections: (config.sections ?? []).map((x) => ({ ...x, levels: Math.max(x.levels, floorStorage ? 2 : 1) })),
        })}
        hint={`${plural(s.beamLevels, 'plano', 'planos')} de vigas`} />}
    </div>
  )
}

function Sections({ s }: { s: RackStructure }) {
  const { config, updateSection, addSection, duplicateSection, removeSection } = useDesigner()
  const sections = config.sections ?? []
  const minLevels = config.floorStorage ? 2 : 1
  return (
    <div className="cot-sections">
      {sections.map((sec, i) => {
        const mod = s.modules.find((m) => m.section === i && m.row === 0)
        const positions = mod ? sec.modules * mod.palletsPerModule * sec.levels : 0
        return (
          <div key={i} className="cot-section">
            <div className="cot-section__head">
              <strong>Tramo {i + 1}</strong>
              <span className="muted small">{plural(positions, 'posición', 'posiciones')}{mod && ` · ${mod.beam.name}`}</span>
              <span className="cot-section__tools">
                <button type="button" className="icon-btn" onClick={() => duplicateSection(i)} aria-label={`Duplicar tramo ${i + 1}`} title="Duplicar"><Copy size={15} /></button>
                {sections.length > 1 && <button type="button" className="icon-btn" onClick={() => removeSection(i)} aria-label={`Quitar tramo ${i + 1}`} title="Quitar"><Trash2 size={15} /></button>}
              </span>
            </div>
            <NumberStepper label="Módulos" value={sec.modules} min={L.sectionModules.min} max={L.sectionModules.max} step={1} onChange={(modules) => updateSection(i, { modules })} />
            <NumberStepper label="Largo de viga" meters value={sec.width} min={L.width.min} max={L.width.max} step={50} typedStep={10} onChange={(width) => updateSection(i, { width })} />
            <NumberStepper label="Altura" meters value={sec.height} min={L.height.min} max={L.height.max} step={100} typedStep={10} onChange={(height) => updateSection(i, { height })} />
            <NumberStepper label="Niveles" value={sec.levels} min={minLevels} max={L.levels.max} step={1} onChange={(levels) => updateSection(i, { levels })} />
          </div>
        )
      })}
      {sections.length < L.sections.max && <Button icon={Plus} onClick={addSection} block>Agregar tramo</Button>}
    </div>
  )
}

/* ------------------------------ 3. Pallet y carga ------------------------------ */

export function LoadStep({ s }: { s: RackStructure }) {
  const { config, update, updateAccessories } = useDesigner()
  const custom = config.palletTypeId === 'custom'
  const cp = config.customPallet ?? { front: 1000, deep: 1200, height: 144 }
  const manual = config.loadKind === 'manual'
  /** Para pallets o estantería de carga manual (sin pallets: cada nivel es un estante con piso). */
  const setKind = (v: 'pallet' | 'manual') => {
    if ((v === 'manual') === manual) return
    if (v === 'manual') {
      // estantería: sin pallets en el piso (el nivel del piso pasa a ser un estante bajo, misma cantidad de niveles),
      // estantes de tablillas sobre viga Z y una carga por estante de estantería (la de pallets es demasiada para la Z)
      update({ loadKind: 'manual', floorStorage: false, ...(config.palletWeight > 800 ? { palletWeight: 500 } : {}) })
      if (config.accessories?.decking === undefined || config.accessories.decking === 'none') updateAccessories({ decking: 'tablilla' })
    } else update({ loadKind: undefined, ...(config.palletWeight < 800 ? { palletWeight: DEFAULT_CONFIGURATION.palletWeight } : {}) })
  }
  // la carga puede ser la de todos los niveles o la propia de uno
  const { loadLevel, setLoadLevel } = useDesigner()
  const planes = s.modules[0]?.levels.filter((l) => l.hasBeam) ?? []
  const scope = loadLevel !== null && loadLevel < planes.length ? loadLevel : null
  const kind = (
    <Field label="¿Qué guarda este módulo?" hint={manual ? 'Carga manual: cada nivel es un estante de tablillas sobre viga Z y se carga a mano. No lleva pallets. Si la carga por estante es mucha para la Z, pasa a viga de rack.' : 'Rack selectivo: los pallets apoyan sobre las vigas.'}>{() => (
      <Segmented label="Qué guarda este módulo" value={manual ? 'manual' : 'pallet'} onChange={setKind}
        options={[{ value: 'pallet', label: 'Pallets' }, { value: 'manual', label: 'Carga manual (estantes)' }]} />
    )}</Field>
  )
  if (manual) return (
    <div className="cot-fields">
      {!config.shelving && kind}
      <LoadEditor s={s} plane={null} manual />
      {shapeOf(loadOf(config), true) === 'block' && <NumberStepper label={config.levelWeights?.some((w) => w) ? 'Carga por estante (los demás)' : 'Carga por estante'} unit="kg" value={config.palletWeight} min={L.palletWeight.min} max={L.palletWeight.max} step={config.shelving ? 10 : 50} typedStep={1} onChange={(palletWeight) => update({ palletWeight })}
        hint={config.shelving ? `Repartidos en cada estante · ${plural(s.beamLevels, 'estante', 'estantes')} por módulo.` : `Lo que carga cada estante (cada nivel de un módulo). El par de vigas se revisa con esa carga · ${plural(s.beamLevels, 'estante', 'estantes')} por módulo.`} />}
      <LevelWeights s={s} />
      <LoadCardEditor />
      {!config.shelving && <p className="muted small">Los estantes llevan <b>piso de {deckName(s.accessories.decking)}</b>. Se cambia, nivel por nivel si hace falta, en Accesorios → Pisos y niveles.</p>}
    </div>
  )
  // en un penetrable van siempre pallets, uno por nivel a lo ancho de la calle
  const lane = !!config.driveIn
  return (
    <div className="cot-fields">
      {!lane && kind}
      <Field label="Tipo de pallet">{(id) => (
        <Select id={id} value={config.palletTypeId} onChange={(e) => update({ palletTypeId: e.target.value })}>
          {PALLET_TYPES.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          <option value="custom">A medida…</option>
        </Select>
      )}</Field>
      {custom && <div className="cot-inline">
        <NumberStepper label="Frente" meters value={cp.front} min={L.palletFront.min} max={L.palletFront.max} step={10} onChange={(front) => update({ customPallet: { ...cp, front } })} />
        <NumberStepper label="Fondo" meters value={cp.deep} min={L.palletDeep.min} max={L.palletDeep.max} step={10} onChange={(deep) => update({ customPallet: { ...cp, deep } })} />
        <NumberStepper label="Alto del pallet" meters value={cp.height} min={L.palletHeight.min} max={L.palletHeight.max} step={5} onChange={(height) => update({ customPallet: { ...cp, height } })} />
      </div>}
      {/* lo elegido en el 3D (un pallet o una caja) se edita en su tarjeta, a la derecha de la vista */}
      {Object.values(config.palletLoads ?? {}).some((v) => v.off) && (
        <p className="note note--amber">Sacaste {plural(Object.values(config.palletLoads ?? {}).filter((v) => v.off).length, 'pallet', 'pallets')} de este módulo. <button type="button" className="link-btn" onClick={restorePallets}>Volver a ponerlos</button></p>
      )}
      {planes.length > 0 && (
        <Field label="¿De qué nivel es la carga?" hint={scope === null ? 'La carga de todos los niveles. Tocá un nivel para darle una distinta (cajas en uno, bloque en otro, carga manual abajo…).' : undefined}>{() => (
          <Segmented label="De qué nivel es la carga" value={scope === null ? 'todos' : String(scope)} onChange={(v) => setLoadLevel(v === 'todos' ? null : Number(v))}
            options={[{ value: 'todos', label: 'Todos' }, ...planes.map((_, k) => ({ value: String(k), label: `N${k + 1}${config.levelLoads?.[k] ? ' •' : ''}` }))]} />
        )}</Field>
      )}
      {/* un nombre para todos los pallets juntos (del módulo, o de la viga elegida arriba) */}
      <GroupName key={scope === null ? 'todos' : scope} plane={scope} />
      {scope === null ? <>
        <LoadEditor s={s} plane={null} />
      {loadOf(config).mode !== 'boxes' && <NumberStepper label={config.levelWeights?.some((w) => w) ? 'Carga por pallet (los demás niveles)' : 'Carga por pallet'} unit="kg" value={config.palletWeight} min={L.palletWeight.min} max={L.palletWeight.max} step={50} typedStep={1} onChange={(palletWeight) => update({ palletWeight })}
        hint={config.palletWeight > OFFICIAL_REFERENCE.maxPalletWeight ? <span className="late">Supera la referencia de {kg(OFFICIAL_REFERENCE.maxPalletWeight)}.</span> : `Referencia publicada: hasta ${kg(OFFICIAL_REFERENCE.maxPalletWeight)} por pallet.`} />}
        <LevelWeights s={s} />
      </> : <LevelLoad s={s} plane={scope} />}
      {scope === null && <LoadCardEditor />}
      {scope === null && !manual && !lane && <Field label="Pallets por nivel" hint={`Cuántos pallets van uno al lado del otro en cada nivel del módulo · ${plural(s.palletsPerLevel, 'pallet', 'pallets')} por nivel en todo el rack. Tocá un nivel arriba para que uno lleve menos.`}>{() => (
        <Segmented label="Pallets por nivel" value={String(config.palletsPerModule)} onChange={(v) => update({ palletsPerModule: v === 'auto' ? 'auto' : Number(v) })}
          options={[{ value: 'auto', label: 'Auto' }, ...[1, 2, 3, 4].map((n) => ({ value: String(n), label: String(n) }))]} />
      )}</Field>}
    </div>
  )
}

const FABRICS: ColorOption[] = ROLL_COLORS.map(([hex, name]) => ({ id: hex, hex, name }))
/** Colores a elegir para el cartel de peso (el primero es el de siempre de cada parte). */
const CARD_COLORS = {
  bg: [{ id: '#ffffff', hex: '#ffffff', name: 'Blanco' }, { id: '#fff3b0', hex: '#fff3b0', name: 'Amarillo claro' }, { id: '#ffd166', hex: '#ffd166', name: 'Amarillo' }, { id: '#d1fae5', hex: '#d1fae5', name: 'Verde claro' }, { id: '#dbeafe', hex: '#dbeafe', name: 'Celeste' }, { id: '#fde2e4', hex: '#fde2e4', name: 'Rosa' }, { id: '#1b1e22', hex: '#1b1e22', name: 'Negro' }, { id: '#be1e30', hex: '#be1e30', name: 'Rojo' }],
  band: [{ id: '#be1e30', hex: '#be1e30', name: 'Rojo' }, { id: '#1b1e22', hex: '#1b1e22', name: 'Negro' }, { id: '#f59e0b', hex: '#f59e0b', name: 'Naranja' }, { id: '#16a34a', hex: '#16a34a', name: 'Verde' }, { id: '#2563eb', hex: '#2563eb', name: 'Azul' }, { id: '#ffffff', hex: '#ffffff', name: 'Blanco' }],
  ink: [{ id: '#0d0f11', hex: '#0d0f11', name: 'Negro' }, { id: '#be1e30', hex: '#be1e30', name: 'Rojo' }, { id: '#2563eb', hex: '#2563eb', name: 'Azul' }, { id: '#16a34a', hex: '#16a34a', name: 'Verde' }, { id: '#ffffff', hex: '#ffffff', name: 'Blanco' }],
  text: [{ id: '#4b5563', hex: '#4b5563', name: 'Gris' }, { id: '#0d0f11', hex: '#0d0f11', name: 'Negro' }, { id: '#be1e30', hex: '#be1e30', name: 'Rojo' }, { id: '#2563eb', hex: '#2563eb', name: 'Azul' }, { id: '#ffffff', hex: '#ffffff', name: 'Blanco' }],
} satisfies Record<string, ColorOption[]>

/**
 * El cartel de peso pegado en la carga: qué dice arriba, de qué tamaño, de qué colores, en qué caras
 * y dónde queda en la cara. Es del módulo (va en los accesorios, así se guarda con él).
 */
export function LoadCardEditor() {
  const { config, updateAccessories } = useDesigner()
  const st = { ...DEFAULT_LOAD_CARD, title: cardTitle(config.shelving), ...(config.accessories?.loadCard ?? {}) }
  const set = (patch: Partial<LoadCardStyle>) => updateAccessories({ loadCard: sanitizeLoadCard({ ...(config.accessories?.loadCard ?? {}), ...patch }) })
  const custom = !!config.accessories?.loadCard
  const faces = st.faces
  const colors = (k: keyof typeof CARD_COLORS, label: string) => <Colors label={label} colors={CARD_COLORS[k]} value={st[k]} onChange={(hex) => set({ [k]: hex })} />
  return (
    <AccGroup title="Cartel de peso" summary={custom ? 'a medida' : 'el de siempre'} defaultOpen={custom}>
      <p className="muted small">El cartel que va pegado en cada carga con el peso y el comentario. Se ve con «Pesos» y «Nombres» prendidos en el 3D.</p>
      <Field label="Qué dice arriba del número" hint="Vacío: sin título.">{(id) => (
        <input id={id} className="input" type="text" value={st.title} maxLength={40} placeholder={cardTitle(config.shelving)} onChange={(e) => set({ title: e.target.value })} />
      )}</Field>
      <NumberStepper label="Tamaño" unit="%" value={Math.round(st.scale * 100)} min={30} max={250} step={10} onChange={(v) => set({ scale: v / 100 })} hint="100 % es el tamaño de siempre. No se pasa de la cara de la carga." />
      <Field label="En qué caras">{() => (
        <Segmented label="En qué caras va el cartel" value={faces} onChange={(v) => set({ faces: v })}
          options={[{ value: 'front', label: 'Frente' }, { value: 'both', label: 'Frente y atrás' }, { value: 'all', label: 'Las cuatro' }]} />
      )}</Field>
      <div className="acc__two">
        <Field label="Ubicación: de izquierda a derecha">{() => (
          <Segmented label="Ubicación horizontal" value={st.x <= 0.25 ? 'l' : st.x >= 0.75 ? 'r' : 'c'} onChange={(v) => set({ x: v === 'l' ? 0.05 : v === 'r' ? 0.95 : 0.5 })}
            options={[{ value: 'l', label: 'Izq.' }, { value: 'c', label: 'Centro' }, { value: 'r', label: 'Der.' }]} />
        )}</Field>
        <Field label="Ubicación: de abajo a arriba">{() => (
          <Segmented label="Ubicación vertical" value={st.y <= 0.25 ? 'b' : st.y >= 0.75 ? 't' : 'm'} onChange={(v) => set({ y: v === 'b' ? 0.05 : v === 't' ? 0.95 : 0.5 })}
            options={[{ value: 'b', label: 'Abajo' }, { value: 'm', label: 'Medio' }, { value: 't', label: 'Arriba' }]} />
        )}</Field>
      </div>
      {colors('bg', 'Color del cartel')}
      {colors('band', 'Franja del costado y unidad')}
      {colors('ink', 'Color del número')}
      {colors('text', 'Color del título y el comentario')}
      <Switch label="Sin borde" checked={!!st.noBorder} onChange={(v) => set({ noBorder: v })} />
      {custom && <Button variant="ghost" onClick={() => updateAccessories({ loadCard: undefined })}>Volver al cartel de siempre</Button>}
    </AccGroup>
  )
}

/**
 * Carga distinta en cada nivel (por ejemplo, 500 kg arriba y 1000 kg abajo). Cada par de vigas se
 * revisa con la carga de su nivel y los pórticos con la suma. Lo que no se toca lleva la de siempre.
 */
function LevelWeights({ s }: { s: RackStructure }) {
  const { config, update } = useDesigner()
  const planes = s.modules[0]?.levels.filter((l) => l.hasBeam) ?? []
  if (!planes.length) return null
  const own = config.levelWeights ?? []
  const mixed = own.some((w) => w)
  const set = (k: number, w: number) => {
    const arr = planes.map((_, i) => own[i] ?? null)
    arr[k] = w === config.palletWeight ? null : w
    update({ levelWeights: arr.some((x) => x) ? arr : undefined })
  }
  const ppm = s.palletsPerModule
  return (
    <details className="plan-more level-weights" open={mixed}>
      <summary>Carga distinta en cada {config.shelving ? 'estante' : 'nivel'}{mixed ? ' (elegida)' : ''}</summary>
      {config.shelving ? <p className="muted small">Cada estante puede llevar su peso: se elige solo el que aguanta.</p> : <p className="muted small">Cada nivel puede llevar su peso por {config.loadKind === 'manual' ? 'estante' : 'pallet'}. Las vigas de cada nivel se revisan con su carga y los pórticos con la suma de todos.</p>}
      {[...planes].map((lv, k) => ({ lv, k })).reverse().map(({ lv, k }) => {
        const w = own[k] ?? config.palletWeight
        return (
          <div key={k} className={`level-weights__row${own[k] ? ' is-own' : ''}`}>
            <NumberStepper label={`${config.shelving ? 'Estante' : 'Nivel'} ${k + 1}${k === planes.length - 1 ? ' (arriba)' : ''} · ${metros(lv.elevation)}`} unit="kg" value={w}
              min={L.palletWeight.min} max={L.palletWeight.max} step={config.shelving ? 10 : 50} onChange={(v) => set(k, v)}
              hint={config.shelving ? `${own[k] ? 'Propia de este estante' : 'Como los demás'} · ${(lv.beam ?? s.beam).name}` : `${own[k] ? 'Propia de este nivel' : 'Como los demás'} · el par de vigas lleva ${kg(w * ppm)}`} />
          </div>
        )
      })}
      {config.floorStorage && <p className="muted small">En el piso: {kg(config.palletWeight)} por pallet (la carga de siempre).</p>}
      {mixed && <Button size="sm" variant="ghost" onClick={() => update({ levelWeights: undefined })}>Todos los {config.shelving ? 'estantes' : 'niveles'} con la misma carga</Button>}
    </details>
  )
}

/* ------------------------------ Altura de cada viga ------------------------------ */

/**
 * Edición fina: la altura de cada plano de vigas (desde el piso), uno por uno. Tocando una viga en
 * el 3D se elige acá. "Repartir parejas" vuelve a la distribución automática.
 */
/**
 * Cuánto aguanta un par de vigas de ese perfil, con el largo del módulo. Se puede poner a mano (por
 * ejemplo, para un largo que la tabla de fábrica no cubre): queda para ese perfil en este módulo, y
 * cada perfil tiene el suyo.
 */
export function BeamLoadField({ beamId, beamName, s, label }: { beamId: string; beamName: string; s: RackStructure; label?: string }) {
  const { config, update } = useDesigner()
  const own = config.beamLoads?.[beamId]
  const table = tableCapacity(config, beamId, s.config.width)
  const value = own ?? table
  const set = (v: number | null) => {
    const next = { ...config.beamLoads }
    if (v === null) delete next[beamId]; else next[beamId] = v
    update({ beamLoads: Object.keys(next).length ? next : undefined })
  }
  return (
    <NumberStepper label={label ?? `Cuánto aguanta el par de ${beamName}`} unit="kg" value={value} min={PIECE_LIMITS.beamCapacity.min} max={PIECE_LIMITS.beamCapacity.max} step={100} typedStep={10}
      onChange={(v) => set(v)}
      hint={own !== undefined
        ? <>Lo pusiste vos (con cualquier largo). {table > 0 ? <>La tabla de fábrica dice {fmt(table)} kg con {metros(s.config.width)}. </> : null}<button type="button" className="link-btn" onClick={() => set(null)}>Volver a la tabla</button></>
        : table > 0 ? `Según la tabla, con ${metros(s.config.width)} de largo. Si sabés otro valor, ponelo.` : <span className="late">La tabla no cubre {metros(s.config.width)} de largo: poné cuánto aguanta.</span>} />
  )
}

export function BeamHeights({ s }: { s: RackStructure }) {
  const { config, update, pickedBeam, pickBeam } = useDesigner()
  const levels = s.rows[0]?.modules[0]?.levels ?? []
  const beams = levels.filter((l) => l.hasBeam)
  const custom = !!config.beamElevations && config.beamElevations.length === beams.length
  // al tocar una viga en el 3D, su campo queda a la vista
  useEffect(() => { if (pickedBeam !== null) document.querySelector('.beam-heights__row.is-picked')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [pickedBeam])
  // perfil de cada viga: el propio de ese nivel, o el del módulo
  const catalog = profilesOf(config).beams
  const ownIds = config.levelBeamIds ?? []
  const setBeamAt = (i: number, id: string) => {
    const arr = beams.map((_, k) => ownIds[k] ?? null)
    arr[i] = id || null
    update({ levelBeamIds: arr.some(Boolean) ? arr : undefined })
  }
  // garra de cada viga: normal (sin valor) o tope
  const claws = config.levelClaws ?? []
  // penetrable: cada "viga" es un nivel de riel, sin perfil ni garra para elegir
  const shelf = !!config.shelving, lane = !!config.driveIn || shelf, w = levelWord(config), { one, el } = w, mv = levelMoves(shelf, s.config.height), least = shelf ? SHELVING.levels.min : 1
  const setClawAt = (i: number, patch: { tope?: boolean; double?: boolean }) => {
    const arr = beams.map((_, k) => claws[k] ?? null)
    arr[i] = clawOf(patch.tope ?? clawTope(claws[i]), patch.double ?? clawDouble(claws[i]))
    update({ levelClaws: arr.some(Boolean) ? arr : undefined })
  }
  const setAt = (i: number, v: number) => {
    const arr = beams.map((b) => b.elevation)
    arr[i] = v
    // las de arriba no pueden quedar por debajo: se corren lo justo
    for (let k = i + 1; k < arr.length; k++) arr[k] = Math.max(arr[k], arr[k - 1] + mv.gap)
    update({ beamElevations: arr })
  }
  return (
    <details className="plan-more beam-heights" open={pickedBeam !== null || custom}>
      <summary>{shelf ? 'Altura de cada estante' : lane ? 'Altura de cada nivel de riel' : 'Cada viga: altura, perfil y garra'}{custom ? ' (a mano)' : ''}</summary>
      <p className="muted small beam-stack__intro">Como se ve de frente: {el} {one} de arriba primero y el piso abajo. También podés tocar {shelf ? 'un estante' : lane ? 'un riel' : 'una viga'} en el 3D.</p>
      {/* el rack de frente: los dos columnas a los costados y, entre ellos, cada viga con lo suyo */}
      <div className="beam-stack">
        {[...beams].map((b, i) => ({ b, i })).reverse().map(({ b, i }) => {
          const lv = levels[b.index]
          const profile = lv.beam ?? s.beam
          return (
            <div key={b.index} className="beam-stack__item">
              <div className={`beam-heights__row beam-card${pickedBeam === i ? ' is-picked' : ''}`} onFocusCapture={() => pickBeam(i)}>
                {/* la viga: una barra con su nombre y su altura, y el tacho para sacarla */}
                <div className="beam-card__bar">
                  <span className="beam-card__n">{i + 1}</span>
                  <strong>{w.One} {i + 1}{i === beams.length - 1 ? ` · ${el} de arriba` : ''}<small>a {metros(b.elevation)} del piso</small></strong>
                  {/* sacar esta viga: queda una menos (las demás no se mueven) */}
                  <button type="button" className="beam-card__x" disabled={beams.length <= least} aria-label={`Sacar ${el} ${one} ${i + 1}`}
                    title={beams.length <= least ? (shelf ? `Lleva por lo menos ${least}` : `Es ${el} ${w.ultimo} ${one}`) : lane ? `Sacar este ${one} (queda uno menos)` : 'Sacar esta viga (queda una menos)'}
                    onClick={() => {
                      const ids = beams.map((_, k) => ownIds[k] ?? null).filter((_, k) => k !== i)
                      const cl = beams.map((_, k) => claws[k] ?? null).filter((_, k) => k !== i)
                      update({ levels: config.levels - 1, beamElevations: beams.filter((_, k) => k !== i).map((x) => x.elevation), levelBeamIds: ids.some(Boolean) ? ids : undefined, levelClaws: cl.some(Boolean) ? cl : undefined }); pickBeam(null)
                    }}>
                    <Trash2 size={15} aria-hidden />
                  </button>
                </div>
                <div className="beam-card__body">
                  <NumberStepper label="Altura (desde el piso)" meters value={b.elevation} min={mv.min} max={s.config.height} step={mv.step} typedStep={mv.step} onChange={(v) => setAt(i, v)} />
                  {/* cada viga puede llevar otro perfil (por ejemplo, más fuerte abajo y más liviana arriba) */}
                  {!lane && <><Field label="Perfil">{(id) => (
                    <BeamSelect id={id} value={ownIds[i] && catalog.some((x) => x.id === ownIds[i]) ? ownIds[i]! : ''} onChange={(v) => setBeamAt(i, v)} beams={catalog}>
                      <option value="">Como las demás ({s.beam.name})</option>
                    </BeamSelect>
                  )}</Field>
                  <Field label="Garra" hint={clawTope(claws[i]) ? 'Tope: la garra sube desde la viga.' : 'Normal: la garra baja desde la viga.'}>{() => (
                    <Segmented label={`Garra de la viga ${i + 1}`} value={clawTope(claws[i]) ? 'tope' : 'normal'} onChange={(v) => setClawAt(i, { tope: v === 'tope' })}
                      options={[{ value: 'normal', label: 'Normal' }, { value: 'tope', label: 'Tope' }]} />
                  )}</Field>
                  {/* garra doble: dos garras, una arriba de la otra (el doble de encastres), para vigas muy cargadas */}
                  <Switch label="Garra doble" checked={clawDouble(claws[i])} onChange={(v) => setClawAt(i, { double: v })}
                    hint={clawDouble(claws[i]) ? 'Dos garras, una arriba de la otra: el doble de encastres.' : 'Una garra por punta.'} /></>}
                </div>
              </div>
              {/* lo que queda libre debajo de esta viga, hasta la de abajo o el piso */}
              {(() => {
                const below = i > 0 ? levels[beams[i - 1].index] : config.floorStorage ? levels[0] : null
                const free = below && Number.isFinite(below.clearHeight) ? below.clearHeight : i === 0 && !config.floorStorage ? b.elevation - (shelf ? SHELVING.lip : lane ? DRIVE_IN.drop : profile.height) : null
                return free !== null && free > 0 ? <div className="beam-stack__gap"><span>libre {metros(Math.round(free))}</span></div> : null
              })()}
            </div>
          )
        })}
        {/* el piso: no es una viga; se saca con su tacho y abajo queda libre (las vigas no se mueven) */}
        {shelf ? null : config.floorStorage ? (
          <div className="beam-stack__floor">
            <strong>Piso<small>pallets apoyados en el piso</small></strong>
            <button type="button" className="beam-card__x" aria-label="Sacar los pallets del piso" title="Sacar los pallets del piso: abajo queda libre"
              onClick={() => update({ floorStorage: false, levels: Math.max(1, config.levels - 1) })}>
              <Trash2 size={15} aria-hidden />
            </button>
          </div>
        ) : (
          <p className="beam-heights__nofloor">Abajo queda libre (sin pallets en el piso). <button type="button" className="link-btn" onClick={() => update({ floorStorage: true, levels: Math.min(L.levels.max, config.levels + 1) })}>Volver a ponerlos</button></p>
        )}
      </div>
      {custom && <Button size="sm" variant="ghost" onClick={() => { update({ beamElevations: undefined }); pickBeam(null) }}>Repartir {lane ? 'parejos' : 'parejas'} otra vez</Button>}
      {ownIds.some(Boolean) && <Button size="sm" variant="ghost" onClick={() => update({ levelBeamIds: undefined })}>Todas las vigas con el mismo perfil</Button>}
      <p className="muted small">Esto vale para todos los módulos. Para sacarle {lane ? `un ${one}` : 'una viga'} a un módulo solo{lane ? '' : ' (por ejemplo, para que pase el autoelevador)'}, andá a Distribución, tocá {shelf ? 'la estantería' : 'el rack'} y elegí el módulo.</p>
    </details>
  )
}

/* ------------------------------ La carga: bloque o cajas apiladas ------------------------------ */

/** Cómo es la carga del pallet: un bloque, o cajas que se apilan solas sobre la tarima. */
/** La carga de todo el módulo (`plane` null) o la propia de un nivel: un bloque, o cajas apiladas con su medida y su peso. */
function LoadEditor({ s, plane, manual = false }: { s: RackStructure; plane: number | null; /** Estante de carga manual (sin tarima): la forma es la del estante. */ manual?: boolean }) {
  const { config } = useDesigner()
  const load = plane === null ? loadOf(config) : loadAt(config, plane)
  const shape = shapeOf(load, manual)
  // dónde apoya: la tarima, o el piso del estante (de un lugar, o del estante entero si es un nivel manual)
  const area = manual ? shelfArea(config.depth, s.pallet.front, plane === null && !config.shelving ? undefined : config.width, !!config.shelving) : s.pallet
  const stack = stackOf(area, load, shape === 'block' ? 'boxes' : shape) ?? stackBoxes(area, load)
  const unit = unitHeight(load, shape)
  // alto libre (sobre la tarima) del nivel, o el menor de todos: las capas que no entran no se ponen
  const beamLevels = s.rows[0]?.modules[0]?.levels ?? []
  const frees = (plane === null ? beamLevels : beamLevels.filter((l) => l.hasBeam).slice(plane, plane + 1)).map((l) => l.clearHeight - (manual ? 0 : s.pallet.height) - DESIGN_RULES.minTopClearance).filter((h) => Number.isFinite(h) && h > 0)
  const free = frees.length ? Math.min(...frees) : 0
  const fitLayers = Math.min(stack.layers, Math.floor(free / Math.max(1, unit)))
  const set = (patch: Partial<typeof load>) => patchLoad(plane, patch)
  const where = manual ? 'estante' : 'pallet'
  const rolls = shape === 'rolls'
  return <>
    {(plane === null || manual) && <Field label={manual ? 'Qué hay en el estante' : 'Cómo es la carga'} hint={manual ? 'Un bulto, cajas o rollos apoyados directo en el estante. Tocá una caja o un rollo en el 3D para cambiarle el peso o sacarlo.' : undefined}>{() => (
      <Segmented label={manual ? 'Qué hay en el estante' : 'Cómo es la carga'} value={shape} onChange={(v) => set(manual ? { shape: v } : { mode: v })}
        options={[{ value: 'block', label: manual ? 'Un bulto' : 'Un bloque' }, { value: 'boxes', label: 'Cajas apiladas' }, { value: 'rolls', label: 'Rollos de tela' }]} />
    )}</Field>}
    {plane === null && !manual && shape === 'block' && <LoadHeight s={s} plane={null} />}
    {rolls && <>
      <div className="cot-inline">
        <NumberStepper label="Diámetro del rollo" meters value={load.rollDia ?? DEFAULT_LOAD.rollDia!} min={50} max={1500} step={50} typedStep={10} onChange={(rollDia) => set({ rollDia })} />
        <NumberStepper label="Largo del rollo" meters value={load.rollLen ?? DEFAULT_LOAD.rollLen!} min={200} max={4000} step={100} typedStep={10} onChange={(rollLen) => set({ rollLen })} />
      </div>
      <div className="cot-inline">
        <NumberStepper label="Peso de cada rollo" unit="kg" value={load.rollKg ?? DEFAULT_LOAD.rollKg!} min={1} max={500} step={1} onChange={(rollKg) => set({ rollKg })} />
        <Field label="Acostados" hint={stack.rotated ? 'A lo largo del frente (de columna a columna).' : 'A lo largo del fondo (de adelante hacia atrás).'}>{() => (
          <Segmented label="Cómo van acostados los rollos" value={load.rollAlong ?? 'auto'} onChange={(v) => set({ rollAlong: v === 'auto' ? undefined : v })}
            options={[{ value: 'auto', label: 'Como entren más' }, { value: 'front', label: 'A lo ancho' }, { value: 'deep', label: 'A lo fondo' }]} />
        )}</Field>
      </div>
      <SurfaceColor label="Color de la tela" colors={FABRICS} value={load.rollColor} onChange={(rollColor) => set({ rollColor })} />
      <NumberStepper label="Alto máximo de la carga" meters value={load.maxHeight} min={200} max={3000} step={100} typedStep={10} onChange={(maxHeight) => set({ maxHeight })}
        hint={free ? `${plane === null ? (config.shelving ? 'Cada estante' : 'Cada nivel del rack') : 'Este nivel'} deja ${metros(free)} libres${manual ? '' : ' arriba del pallet'}.` : undefined} />
      <LoadDiagram pallet={{ ...area, height: manual ? 0 : s.pallet.height }} stack={stack} boxH={unit} fitLayers={fitLayers} round />
      <KeyValue items={[
        ['Rollos por capa', stack.perLayer ? `${stack.perLayer} (${stack.cols} × ${stack.rows}${stack.rotated ? ', a lo ancho' : ', a lo fondo'})` : 'no entra ninguno'],
        ['Capas', fmt(stack.layers)],
        [`Rollos por ${where}`, `${fmt(stack.total)}${load.removed?.length ? ` (${plural(load.removed.length, 'sacado', 'sacados')})` : ''}`],
        ['Alto de la carga', metros(stack.height)],
        [manual ? 'Peso del estante' : 'Peso por pallet', manual ? kg(stack.weight) : `${kg(stack.weight + PALLET_TARE)} (con la tarima)`],
      ]} />
      {(!!load.removed?.length || !!Object.keys(load.weights ?? {}).length) && <Button size="sm" variant="ghost" onClick={() => set({ removed: undefined, weights: undefined })}>Volver a poner todos los rollos iguales</Button>}
      {stack.perLayer === 0 && <p className="note note--amber">Los rollos no entran en el {where}: probá acostarlos para el otro lado o con un diámetro menor.</p>}
      {stack.perLayer > 0 && rollOverhang(area, load, stack) > 0 && <p className="muted small">El rollo es más largo que el {where}: sobresale {metros(rollOverhang(area, load, stack))} de cada lado.</p>}
      {stack.layers > fitLayers && stack.perLayer > 0 && (
        <p className="note note--amber">Los rollos llegan a {metros(stack.height)} y {plane === null ? 'hay niveles con' : 'en este nivel hay'} {metros(free)} libres: entran {fitLayers} {fitLayers === 1 ? 'capa' : 'capas'}. Los que no entran se ven en rojo.</p>
      )}
    </>}
    {shape === 'boxes' && <>
      <div className="cot-inline">
        <NumberStepper label="Ancho de la caja" meters value={load.boxW} min={50} max={2000} step={50} typedStep={10} onChange={(boxW) => set({ boxW })} />
        <NumberStepper label="Fondo de la caja" meters value={load.boxD} min={50} max={2000} step={50} typedStep={10} onChange={(boxD) => set({ boxD })} />
      </div>
      <div className="cot-inline">
        <NumberStepper label="Alto de la caja" meters value={load.boxH} min={50} max={2000} step={50} typedStep={10} onChange={(boxH) => set({ boxH })} />
        <NumberStepper label="Peso de cada caja" unit="kg" value={load.boxKg} min={1} max={500} step={1} onChange={(boxKg) => set({ boxKg })} />
      </div>
      <NumberStepper label="Alto máximo de la carga" meters value={load.maxHeight} min={200} max={3000} step={100} typedStep={10} onChange={(maxHeight) => set({ maxHeight })}
        hint={free ? `${plane === null ? 'Cada nivel del rack' : 'Este nivel'} deja ${metros(free)} libres${manual ? '' : ' arriba del pallet'}.` : undefined} />
      <LoadDiagram pallet={{ ...area, height: manual ? 0 : s.pallet.height }} stack={stack} boxH={load.boxH} fitLayers={fitLayers} />
      <KeyValue items={[
        ['Cajas por capa', stack.perLayer ? `${stack.perLayer} (${stack.cols} × ${stack.rows}${stack.rotated ? ', giradas' : ''})` : 'no entra ninguna'],
        ['Capas', fmt(stack.layers)],
        [`Cajas por ${where}`, `${fmt(stack.total)}${load.removed?.length ? ` (${plural(load.removed.length, 'sacada', 'sacadas')})` : ''}`],
        ['Alto de la carga', metros(stack.height)],
        [manual ? 'Peso del estante' : 'Peso por pallet', manual ? kg(stack.weight) : `${kg(stack.weight + PALLET_TARE)} (con la tarima)`],
      ]} />
      <p className="muted small">El peso va escrito en cada caja. Tocá una caja en el 3D para cambiarle el peso o sacarla.</p>
      {(!!load.removed?.length || !!Object.keys(load.weights ?? {}).length) && <Button size="sm" variant="ghost" onClick={() => set({ removed: undefined, weights: undefined })}>Volver a poner todas las cajas iguales</Button>}
      {stack.perLayer === 0 && <p className="note note--amber">La caja es más grande que el {where}: no entra ninguna.</p>}
      {stack.layers > fitLayers && stack.perLayer > 0 && (
        <p className="note note--amber">Las cajas llegan a {metros(stack.height)} y {plane === null ? 'hay niveles con' : 'en este nivel hay'} {metros(free)} libres: entran {fitLayers} {fitLayers === 1 ? 'capa' : 'capas'}. Las que no entran se ven en rojo. Bajá el alto máximo, subí {config.shelving ? 'el estante de arriba o poné menos estantes' : 'la viga de arriba o poné menos niveles'}.</p>
      )}
      {!manual && stack.weight + PALLET_TARE > OFFICIAL_REFERENCE.maxPalletWeight && <p className="note note--amber">El pallet pesa {kg(stack.weight + PALLET_TARE)}: supera la referencia de {kg(OFFICIAL_REFERENCE.maxPalletWeight)}.</p>}
    </>}
  </>
}

/** Dibujo de la carga: vista de arriba (cómo van las cajas en la tarima) y de costado (las capas). */
/**
 * Altura de la mercadería sobre el pallet (con la carga en bloque): la elige el usuario. Si no entra en
 * el nivel no se saca: queda en rojo en el 3D y se avisa. "Automática" vuelve a llenar lo que deja el nivel.
 */
function LoadHeight({ s, plane }: { s: RackStructure; plane: number | null }) {
  const { config } = useDesigner()
  const load = plane === null ? loadOf(config) : loadAt(config, plane)
  const levels = s.rows[0]?.modules[0]?.levels ?? []
  const mine = plane === null ? levels : levels.filter((l) => l.hasBeam).slice(plane, plane + 1)
  const auto = mine.find((l) => l.loadHeight > 0)?.loadHeight ?? 1200
  const over = mine.filter((l) => l.over).length
  return (
    <NumberStepper label="Altura de la mercadería" meters value={load.height ?? auto} min={100} max={3000} step={100} typedStep={10}
      onChange={(height) => patchLoad(plane, { height })}
      hint={load.height
        ? <>{over ? <span className="late">Toca la viga de arriba en {plane === null ? plural(over, 'nivel', 'niveles') : 'este nivel'}: se ve en rojo. </span> : 'Sobre el pallet, sin contar la tarima. '}<button type="button" className="link-btn" onClick={() => patchLoad(plane, { height: undefined })}>Automática (llenar el nivel)</button></>
        : 'Automática: llena lo que deja libre cada nivel. Escribí la altura real de la mercadería.'} />
  )
}

/**
 * La altura de la mercadería, desde la tarjeta del pallet elegido. Vale para los pallets de su viga:
 * si esa viga llevaba la carga de todas, pasa a tener la suya (las demás no cambian). En el piso, es
 * la carga del módulo. Si no entra hasta la viga de arriba, se avisa y se ve en rojo.
 */
function PickedLoadHeight({ s, plane }: { s: RackStructure; plane: number }) {
  const { config } = useDesigner()
  const load = plane >= 0 ? loadAt(config, plane) : loadOf(config)
  const levels = s.rows[0]?.modules[0]?.levels ?? []
  const lv = plane >= 0 ? levels.filter((l) => l.hasBeam)[plane] : levels.find((l) => !l.hasBeam)
  if (!lv || load.mode === 'manual') return null
  if (load.mode === 'boxes') return <p className="muted small">Con cajas, la altura de la carga sale de las cajas apiladas (en «Pallet y carga»).</p>
  const free = Math.max(0, Math.round(lv.clearHeight - s.pallet.height))
  const set = (height: number) => {
    const st = useDesigner.getState(), picked = st.pickedBox
    if (plane >= 0 && !st.config.levelLoads?.[plane]) setOwnLoad(plane, true)
    patchLoad(plane >= 0 ? plane : null, { height })
    if (picked) useDesigner.getState().pickBox(picked)
  }
  return (
    <NumberStepper label={plane >= 0 ? `Altura de la carga (viga ${plane + 1})` : 'Altura de la carga (piso)'} meters value={load.height ?? lv.loadHeight} min={100} max={3000} step={50} typedStep={10}
      onChange={set}
      hint={<>{!Number.isFinite(lv.clearHeight) ? 'Es la viga de arriba: no tiene otra encima. ' : lv.over ? <span className="late">Toca la viga de arriba: hay {metros(free)} desde el pallet (se ve en rojo). </span> : `Desde el pallet hasta la viga de arriba: ${metros(free)}. `}
        {plane >= 0 ? 'Vale para los pallets de esta viga.' : 'Vale para el piso y las vigas que no tienen carga propia.'}</>} />
  )
}

/**
 * El nombre de un pallet, y ponerle ese mismo nombre de una a todos los de su viga o a todos los del
 * módulo (así no hay que ir pallet por pallet).
 */
function GroupName({ plane }: { plane: number | null }) {
  const config = useDesigner((st) => st.config)
  const cur = plane === null ? config.load?.note ?? '' : config.levelNotes?.[plane] ?? config.levelLoads?.[plane]?.note ?? ''
  const [text, setText] = useState(cur)
  useEffect(() => setText(cur), [cur])
  const save = () => { if (text.trim() !== cur) setGroupNote(plane, text) }
  return (
    <Field label={plane === null ? 'Nombre de los pallets (todo el módulo)' : `Nombre de los pallets de la viga ${plane + 1}`}
      hint="Se ve escrito en cada pallet. Para cambiarle el nombre a uno solo, tocalo en el 3D.">{(id) => (
      <input id={id} className="input" value={text} maxLength={80} placeholder="Por ejemplo: cliente X, frágil, bebidas"
        onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
    )}</Field>
  )
}

function PalletName({ plane, slot, shelf }: { plane: number; slot: number; /** Es lo de un estante, no un pallet. */ shelf?: boolean }) {
  const config = useDesigner((st) => st.config)
  const own = config.palletLoads?.[palletKey(plane, slot)]?.note ?? ''
  const shown = palletNote(config, plane, slot)
  const [text, setText] = useState(own)
  useEffect(() => setText(own), [own])
  const save = () => { const v = text.trim(); if (v !== own) setPalletOwn(plane, slot, { note: v || undefined }) }
  const v = text.trim() || shown
  return (
    <div className="pallet-name">
      <Field label={shelf ? 'Qué hay en este estante' : 'Nombre de este pallet'} hint={!own && shown ? `Lleva el de su grupo: «${shown}». Escribí otro para cambiar sólo éste.` : 'Qué es, de quién, cómo se manipula… Se ve escrito en su carga.'}>{(id) => (
        <input id={id} className="input" value={text} maxLength={80} placeholder={shown || 'Por ejemplo: frágil, cliente X'}
          onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
      )}</Field>
      {/* el mismo nombre para muchos pallets de una vez */}
      <div className="pallet-name__all">
        <span>Ponérselo a</span>
        {!shelf && <button type="button" className="vp-btn" disabled={!v} onClick={() => setGroupNote(plane >= 0 ? plane : -1, v)}>{plane >= 0 ? `Toda la viga ${plane + 1}` : 'Todo el piso'}</button>}
        <button type="button" className="vp-btn" disabled={!v} onClick={() => setGroupNote(null, v)}>Todo el módulo</button>
      </div>
    </div>
  )
}

/** La caja tocada en el 3D: su peso (sólo el de esa caja) y sacarla del pallet. */
export function PickedBox({ s }: { s: RackStructure }) {
  const { config, pickedBox, pickBox } = useDesigner()
  if (!pickedBox) return null
  const scope = pickedScope(config, pickedBox.plane)
  const load = scope === null ? loadOf(config) : loadAt(config, scope)
  // la carga entera (el bloque de un nivel, o lo que hay en un estante): su peso y su comentario
  if (pickedBox.n === WHOLE_LOAD) {
    const p = pickedBox.plane, slot = pickedBox.slot ?? 0
    const own = config.palletLoads?.[palletKey(p, slot)]
    const base = p >= 0 ? config.levelWeights?.[p] ?? config.palletWeight : config.palletWeight
    const where = p >= 0 ? `viga ${p + 1}` : 'piso'
    // en una estantería es lo que hay en un estante: no hay pallets ni lugares
    if (config.shelving) return (
      <div className="plan-sel picked-box">
        <h2 className="section-label">Lo del estante {p + 1}</h2>
        <p className="muted small">Lo que cambies acá es sólo de este estante; los demás quedan como están.</p>
        <NumberStepper label="Peso en este estante" unit="kg" value={own?.kg ?? base} min={L.palletWeight.min} max={L.palletWeight.max} step={10} typedStep={1}
          onChange={(v) => setPalletOwn(p, slot, { kg: v === base ? undefined : v })}
          hint={own?.kg !== undefined ? <>Propio de este estante. <button type="button" className="link-btn" onClick={() => setPalletOwn(p, slot, { kg: undefined })}>Como los demás ({kg(base)})</button></> : `Como los demás (${kg(base)}).`} />
        <PalletName key={`${p}-${slot}`} plane={p} slot={slot} shelf />
        <Button size="sm" icon={Trash2} onClick={removePicked}>Dejar este estante vacío (o Supr)</Button>
        <button type="button" className="link-btn" onClick={() => pickBox(null)}>Listo (soltar)</button>
      </div>
    )
    return (
      <div className="plan-sel picked-box">
        <h2 className="section-label">Pallet elegido · {where} · lugar {slot + 1}</h2>
        <p className="muted small">Lo que cambies acá es sólo de este pallet; los demás quedan como están.</p>
        <NumberStepper label="Peso de este pallet" unit="kg" value={own?.kg ?? base} min={L.palletWeight.min} max={L.palletWeight.max} step={50} typedStep={1}
          onChange={(v) => setPalletOwn(p, slot, { kg: v === base ? undefined : v })}
          hint={own?.kg !== undefined ? <>Propio de este pallet. <button type="button" className="link-btn" onClick={() => setPalletOwn(p, slot, { kg: undefined })}>Como los demás ({kg(base)})</button></> : `Como los demás de ${p >= 0 ? 'su nivel' : 'el piso'} (${kg(base)}).`} />
        <PalletName key={`${p}-${slot}`} plane={p} slot={slot} />
        <PickedLoadHeight s={s} plane={p} />
        <Button size="sm" icon={Trash2} onClick={removePicked}>Sacar este pallet (o Supr)</Button>
        <button type="button" className="link-btn" onClick={() => pickBox(null)}>Listo (soltar el pallet)</button>
      </div>
    )
  }
  const pickedManual = config.loadKind === 'manual' || (scope !== null && load.mode === 'manual')
  const pickedShape = shapeOf(load, pickedManual)
  const pickedArea = pickedManual ? shelfArea(config.depth, s.pallet.front, scope === null && !config.shelving ? undefined : config.width, !!config.shelving) : s.pallet
  const box = pickedShape === 'block' ? undefined : stackOf(pickedArea, load, pickedShape)?.boxes.find((b) => b.n === pickedBox.n)
  if (!box) return null
  const own = load.weights?.[pickedBox.n] !== undefined
  const isRoll = pickedShape === 'rolls'
  const eachKg = isRoll ? load.rollKg ?? DEFAULT_LOAD.rollKg! : load.boxKg
  const others = isRoll ? 'los demás' : 'las demás'
  return (
    <div className="plan-sel picked-box">
      <h2 className="section-label">{isRoll ? 'Rollo elegido' : 'Caja elegida'}</h2>
      <p className="muted small">Capa {box.slot + 1} · vale para {scope === null ? (pickedManual ? 'todos los estantes de este módulo' : 'todos los pallets de este módulo') : (pickedManual ? `el estante del nivel ${scope + 1}` : `los pallets del nivel ${scope + 1}`)} (todos llevan la misma carga).</p>
      <NumberStepper label={`Peso de ${isRoll ? 'este rollo' : 'esta caja'}`} unit="kg" value={box.kg} min={1} max={500} step={1} onChange={(kg) => setPickedBoxKg(kg)}
        hint={own ? <>Propio de {isRoll ? 'este rollo' : 'esta caja'}. <button type="button" className="link-btn" onClick={() => setPickedBoxKg(null)}>Como {others} ({kg(eachKg)})</button></> : `Como ${others} (${kg(eachKg)}).`} />
      <Field label="Comentario de esta carga" hint="Se ve arriba de las cajas.">{(id) => (
        <input id={id} className="input" key={`${scope}-${load.note ?? ''}`} defaultValue={load.note ?? ''} maxLength={80} placeholder="Por ejemplo: frágil, cliente X"
          onBlur={(e) => { const v = e.target.value.trim(); if (v !== (load.note ?? '')) { const b = pickedBox; patchLoad(scope, { note: v || undefined }); pickBox(b) } }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
      )}</Field>
      <Button size="sm" icon={Trash2} onClick={removePickedBox}>Sacar {isRoll ? 'este rollo' : 'esta caja'} (o Supr)</Button>
      <button type="button" className="link-btn" onClick={() => pickBox(null)}>Listo (soltar {isRoll ? 'el rollo' : 'la caja'})</button>
    </div>
  )
}

/** La carga propia de un nivel: como los demás, un bloque, cajas, o carga manual (estante sin pallets). */
function LevelLoad({ s, plane }: { s: RackStructure; plane: number }) {
  const { config, update, updateAccessories } = useDesigner()
  const own = config.levelLoads?.[plane]
  const mode = own ? own.mode ?? 'block' : 'igual'
  const w = config.levelWeights?.[plane] ?? config.palletWeight
  const setWeight = (v: number) => {
    const arr = Array.from({ length: Math.max(config.levelWeights?.length ?? 0, plane + 1) }, (_, i) => config.levelWeights?.[i] ?? null)
    arr[plane] = v === config.palletWeight ? null : v
    update({ levelWeights: arr.some((x) => x) ? arr : undefined })
  }
  const choose = (v: 'igual' | 'block' | 'boxes' | 'rolls' | 'manual') => {
    if (v === 'igual') { setOwnLoad(plane, false); return }
    if (own) patchLoad(plane, { mode: v }); else setOwnLoad(plane, true, v)
    // un estante de carga manual necesita piso: si ese nivel no tiene, entablillado
    if (v === 'manual' && levelDecking(s.accessories, plane) === 'none') {
      const levels = Array.from({ length: Math.max(s.accessories.levels?.length ?? 0, plane + 1) }, (_, i) => ({ ...s.accessories.levels?.[i] }))
      levels[plane] = { ...levels[plane], decking: 'wood' }
      updateAccessories({ levels })
    }
  }
  const lv = s.modules[0]?.levels.filter((l) => l.hasBeam)[plane]
  return <>
    <Field label={`Carga del nivel ${plane + 1}${lv ? ` (${config.driveIn ? 'riel' : 'viga'} a ${metros(lv.elevation)})` : ''}`} hint={mode === 'igual' ? 'Lleva la misma carga que los demás niveles.' : mode === 'manual' ? 'Estante de carga manual: sin pallets, se carga a mano sobre el piso del estante.' : 'Este nivel lleva su propia carga.'}>{() => (
      <Segmented label={`Carga del nivel ${plane + 1}`} value={mode} onChange={choose}
        options={[{ value: 'igual', label: 'Como los demás' }, { value: 'block', label: 'Bloque' }, { value: 'boxes', label: 'Cajas' }, { value: 'rolls', label: 'Rollos' }, { value: 'manual', label: 'Manual' }]} />
    )}</Field>
    {(mode === 'boxes' || mode === 'rolls') && <LoadEditor s={s} plane={plane} />}
    {mode === 'manual' && <LoadEditor s={s} plane={plane} manual />}
    {mode === 'block' && <LoadHeight s={s} plane={plane} />}
    {mode !== 'manual' && config.loadKind !== 'manual' && !config.driveIn && (
      <Field label={`Pallets en el nivel ${plane + 1}`} hint={own?.pallets ? `Sólo este nivel lleva ${plural(Math.min(s.palletsAcross, own.pallets), 'pallet', 'pallets')}; los demás, ${s.palletsAcross}.` : `Como los demás niveles: ${plural(s.palletsAcross, 'pallet', 'pallets')} por módulo (se cambia en Todos).`}>{() => (
        <Segmented label={`Pallets en el nivel ${plane + 1}`} value={own?.pallets ? String(Math.min(s.palletsAcross, own.pallets)) : 'igual'}
          onChange={(v) => { const pallets = v === 'igual' ? undefined : Number(v); if (own) patchLoad(plane, { pallets }); else setOwnLoad(plane, true, undefined, { pallets }) }}
          options={[{ value: 'igual', label: 'Como los demás' }, ...Array.from({ length: s.palletsAcross }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))]} />
      )}</Field>
    )}
    {(mode === 'block' || (mode === 'manual' && shapeOf(loadAt(config, plane), true) === 'block')) && (
      <NumberStepper label={mode === 'manual' ? 'Carga de este estante' : 'Carga por pallet de este nivel'} unit="kg" value={w} min={L.palletWeight.min} max={L.palletWeight.max} step={50} typedStep={1} onChange={setWeight}
        hint={mode === 'manual' ? `Todo lo que carga el estante. Lleva piso de ${deckName(levelDecking(s.accessories, plane))} (se cambia en Accesorios → Pisos y niveles).` : config.driveIn ? `En la calle, este nivel lleva ${kg(w * s.driveIn!.deep)}.` : `El par de vigas lleva ${kg(w * s.palletsPerModule)}.`} />
    )}
  </>
}

function LoadDiagram({ pallet, stack, boxH, fitLayers, round }: { pallet: { front: number; deep: number; height: number }; stack: ReturnType<typeof stackBoxes>; boxH: number; fitLayers: number; /** Rollos: de costado se ven redondos. */ round?: boolean }) {
  const k = 130 / Math.max(pallet.front, pallet.deep)
  const PW = pallet.front * k, PD = pallet.deep * k
  const ox = (PW - stack.cols * stack.w * k) / 2, oz = (PD - stack.rows * stack.d * k) / 2
  const shown = Math.min(stack.layers, 10)
  const sideK = Math.min(k, 120 / Math.max(1, shown * boxH + pallet.height))
  const SW = pallet.front * sideK, PH = pallet.height * sideK, BH = boxH * sideK
  return (
    <div className="load-diagram" aria-label="Dibujo de cómo van las cajas">
      <figure>
        <svg width={PW + 2} height={PD + 2} viewBox={`-1 -1 ${PW + 2} ${PD + 2}`}>
          <rect width={PW} height={PD} fill="#e8c9a0" stroke="#8a5a2b" />
          {Array.from({ length: stack.cols * stack.rows }, (_, n) => {
            const i = n % stack.cols, j = Math.floor(n / stack.cols)
            return <rect key={n} x={ox + i * stack.w * k + 0.6} y={oz + j * stack.d * k + 0.6} width={stack.w * k - 1.2} height={stack.d * k - 1.2} fill="#d9a86c" stroke="#7a5230" strokeWidth={0.8} />
          })}
        </svg>
        <figcaption>De arriba</figcaption>
      </figure>
      <figure>
        <svg width={SW + 2} height={PH + shown * BH + 2} viewBox={`-1 -1 ${SW + 2} ${PH + shown * BH + 2}`}>
          {Array.from({ length: shown }, (_, l) => (
            <g key={l} opacity={l < fitLayers ? 1 : 0.3}>
              {Array.from({ length: stack.cols }, (_, i) => (
                round && !stack.rotated
                  ? <ellipse key={i} cx={(SW - stack.cols * stack.w * sideK) / 2 + (i + 0.5) * stack.w * sideK} cy={(shown - 1 - l) * BH + BH / 2} rx={stack.w * sideK / 2 - 0.5} ry={BH / 2 - 0.5} fill="#8fa3bb" stroke="#4d607a" strokeWidth={0.8} />
                  : <rect key={i} x={(SW - stack.cols * stack.w * sideK) / 2 + i * stack.w * sideK + 0.5} y={(shown - 1 - l) * BH + 0.5} width={stack.w * sideK - 1} height={BH - 1} rx={round ? BH / 2 : 0} fill={round ? '#8fa3bb' : '#d9a86c'} stroke={round ? '#4d607a' : '#7a5230'} strokeWidth={0.8} />
              ))}
            </g>
          ))}
          <rect x={0} y={shown * BH} width={SW} height={PH} fill="#b07a45" />
        </svg>
        <figcaption>De costado{stack.layers > fitLayers ? ' (en claro, lo que no entra)' : ''}</figcaption>
      </figure>
    </div>
  )
}

/* ------------------------------ 4. Estructura ------------------------------ */

function StructureStep({ s }: { s: RackStructure }) {
  const { config, update, updateLayout } = useDesigner()
  const autoUpright = config.uprightId === 'auto' || !config.uprightId
  const autoBeam = config.beamId === 'auto' || !config.beamId, shelf = !!config.shelving
  return (
    <div className="cot-fields">
      {!shelf && <><Field label="Columna" hint={autoUpright ? `Automático: ${s.upright.name}. El pórtico más cargado lleva ${kg(s.maxFrameLoad)}.` : `El pórtico más cargado lleva ${kg(s.maxFrameLoad)}.`}>{(id) => (
        <Select id={id} value={config.uprightId ?? 'auto'} onChange={(e) => update({ uprightId: e.target.value })}>
          <option value="auto">Automática (la más liviana que alcanza)</option>
          {profilesOf(config).uprights.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </Select>
      )}</Field>
      <Field label="Viga" hint={autoBeam ? `Automático: se elige por tramo según la luz y la carga del nivel (${kg(s.levelLoad)}).` : `Carga por nivel: ${kg(s.levelLoad)}.`}>{(id) => (
        <BeamSelect id={id} value={config.beamId ?? 'auto'} onChange={(v) => update({ beamId: v })} beams={profilesOf(config).beams} text={(b) => `${b.name} · ${kg(beamCapacityForSpan(b, s.config.width))} con ${mm(s.config.width)}`}>
          <option value="auto">Automática (la más liviana que alcanza)</option>
        </BeamSelect>
      )}</Field></>}
      <NumberStepper label={shelf ? 'Filas de estanterías' : 'Filas de rack'} value={config.layout.rows} min={L.rows.min} max={L.rows.max} step={1} onChange={(rows) => updateLayout({ rows })} />
      {config.layout.rows > 1 && <>
        <NumberStepper label="Ancho de pasillo" meters value={config.layout.aisleWidth} min={L.aisleWidth.min} max={L.aisleWidth.max} step={100} onChange={(aisleWidth) => updateLayout({ aisleWidth })} />
        <Switch label="Filas espalda con espalda" checked={config.layout.backToBack} onChange={(backToBack) => updateLayout({ backToBack })}
          hint={shelf ? 'Dos filas pegadas por la espalda: un solo pasillo para las dos.' : 'Dos filas unidas por la espalda con distanciadores: un solo pasillo para las dos.'} />
      </>}
      <KeyValue items={[
        ['Módulos por fila', fmt(s.modulesPerRow)],
        ...(shelf ? [['Estantes', fmt(s.positionsAvailable)]] : [['Pórticos', fmt(s.counts.frames)], ['Vigas', fmt(s.counts.beams)], ['Posiciones totales', fmt(s.positionsAvailable)]]) as [string, string][],
        ['Medidas', `${metros(s.totalWidth)} × ${metros(s.totalDepth)} × ${metros(s.config.height)}`],
      ]} />
    </div>
  )
}

/* ------------------------------ 5. Accesorios ------------------------------ */

/**
 * Accesorios, en grupos que se abren y se cierran: a la vista queda la protección (lo de todos los
 * días) y lo demás plegado, con un resumen de lo elegido. En el depósito, `counts` trae las
 * cantidades de todos los racks juntos.
 */
export function AccessoriesStep({ s, counts, multiRow, closed }: { s: RackStructure; counts?: ComponentCounts; multiRow?: boolean
  /** Arranca con los grupos cerrados (salvo los que ya tienen algo elegido). */
  closed?: boolean }) {
  const { updateAccessories, config } = useDesigner()
  const a = s.accessories
  // en un penetrable no van pisos, defensas ni carteles de selectivo: esos grupos no se muestran
  const lane = s.driveIn
  const c = counts ?? s.counts
  const set = (patch: Partial<AccessoryConfig>) => updateAccessories(patch)
  const qty = (n: number) => (n ? ` · ${plural(n, 'pieza', 'piezas')}` : '')
  const on = (...flags: boolean[]) => { const n = flags.filter(Boolean).length; return n ? `${n} ${n === 1 ? 'elegido' : 'elegidos'}` : 'nada elegido' }
  // una estantería no lleva protecciones, pisos ni conectores de rack
  if (s.shelving) return (
    <div className="cot-fields">
      <AccGroup title="Señalización" summary={on(a.rowSigns)} defaultOpen={!closed || a.rowSigns}>
        <Switch label="Carteles de fila" checked={a.rowSigns} onChange={(rowSigns) => set({ rowSigns })} hint={`Un cartel en cada cabecera, para la letra o el número de la fila${qty(c.rowSigns)}.`} />
      </AccGroup>
      <AccGroup title="Colores" summary={`estantes ${colorName(a.beamColor).toLowerCase()} · columnas ${colorName(a.uprightColor).toLowerCase()}`} defaultOpen>
        <RackColor label="Estantes" value={a.beamColor} options={PAINT_COLORS} onChange={(beamColor) => set({ beamColor })} />
        <RackColor label="Columnas" value={a.uprightColor} options={[GALVANIZED, ...PAINT_COLORS]} onChange={(uprightColor) => set({ uprightColor })} />
      </AccGroup>
      <p className="muted small">Los costados y la parte de atrás se eligen en Productos, con las medidas.</p>
    </div>
  )
  return (
    <div className="cot-fields">
      <AccGroup title="Protección" summary={on(a.protectors !== 'none', a.guardrails)} defaultOpen={!closed || a.protectors !== 'none' || a.guardrails}>
        <Field label="Protectores de columna" hint={lane ? `En las bocas de las calles${qty(c.protectors)}.` : `Del lado del pasillo, contra golpes de autoelevador${qty(c.protectors)}.`}>{() => (
          <Segmented label="Protectores" value={a.protectors} onChange={(protectors) => set({ protectors })}
            options={[{ value: 'none', label: 'Sin' }, { value: 'ends', label: 'Extremos' }, { value: 'all', label: 'Todos' }]} />
        )}</Field>
        {a.protectors !== 'none' && (
          <Field label="Tipo de protector" hint={{ angulo: 'Chapa plegada que rodea la columna y su base, con la punta en V adelante: 300 de alto, 4 brocas de 12 × 70.', u: 'U de chapa parada delante de la columna, sobre una placa de 210 × 100: 300 de alto, 4 brocas de 12 × 70.', poste: 'Poste de tubo cuadrado delante de la columna, con su placa al piso.', bajo: 'Protector petiso de seis caras, abulonado al piso.' }[a.protectorType]}>{() => (
            <Segmented label="Tipo de protector" value={a.protectorType} onChange={(protectorType) => set({ protectorType })}
              options={[{ value: 'angulo', label: 'En V' }, { value: 'u', label: 'En U' }, { value: 'poste', label: 'Poste' }, { value: 'bajo', label: 'Bajo' }]} />
          )}</Field>
        )}
        {!lane && <Switch label="Defensas de cabecera" checked={a.guardrails} onChange={(guardrails) => set({ guardrails })}
          hint={`Barrera en los extremos de cada fila${qty(c.guardrails)}.`} />}
        {a.guardrails && (
          <Field label="Tipo de defensa" hint={a.guardrailType === 'arco' ? 'Marco de tubo en arco delante de la cabecera.' : 'Dos postes con una baranda de tres largueros.'}>{() => (
            <Segmented label="Tipo de defensa" value={a.guardrailType} onChange={(guardrailType) => set({ guardrailType })}
              options={[{ value: 'baranda', label: 'Baranda' }, { value: 'arco', label: 'Arco' }]} />
          )}</Field>
        )}
      </AccGroup>

      {!lane && <AccGroup title="Pisos y niveles" summary={a.levels?.length ? 'nivel por nivel' : on(a.decking !== 'none', a.backMesh, a.palletSupports)} defaultOpen={a.decking !== 'none' || a.backMesh || a.palletSupports || !!a.levels?.length}>
        <DeckLevels s={s} hint={`Para mercadería suelta o pallets que no apoyan bien${qty(c.deckPanels)}.`} />
        <Switch label="Malla de fondo" checked={a.backMesh} onChange={(backMesh) => set({ backMesh })}
          hint={`Cierra la cara de atrás para que no se caiga mercadería${qty(c.backMesh)}.`} />
        {/* la cuadrícula de la malla (piso de malla y malla de fondo): 5 × 5 cm salvo que se elija otra */}
        {(a.backMesh || a.decking === 'mesh' || !!a.levels?.some((l) => l?.decking === 'mesh' || l?.backMesh)) && (
          <Field label="Cuadrícula de la malla" hint="El lado de cada cuadradito de alambre. Vale para el piso de malla y la malla de fondo.">{() => (
            <Segmented label="Cuadrícula de la malla" value={String(a.meshCell ?? 50)} onChange={(v) => set({ meshCell: Number(v) === 50 ? undefined : Number(v) })}
              options={[50, 60, 70, 80, 100].map((v) => ({ value: String(v), label: `${v / 10}×${v / 10}` }))} />
          )}</Field>
        )}
        <Switch label="Travesaños de apoyo (refuerzos)" checked={a.palletSupports} onChange={(palletSupports) => set({ palletSupports })}
          hint={`Refuerzo de viga a viga debajo de la carga${qty(c.palletSupports)}.`} />
        {/* cuántos van por nivel (opcional) y dónde: se arrastran con el mouse en el 3D */}
        {(a.palletSupports || a.levels?.some((l) => l?.palletSupports)) && (
          <NumberStepper label="Cantidad de refuerzos por nivel" value={a.supportCount ?? 0} min={0} max={MAX_SUPPORTS} step={1}
            onChange={(v) => set({ supportCount: v >= 1 ? v : undefined, levels: dropSupportPos(a.levels) })}
            hint="En cada módulo. Opcional: con 0, dos por pallet. En el 3D, arrastrá cada refuerzo con el mouse para ubicarlo donde va; cada nivel puede llevar otra cantidad (abajo, nivel por nivel)." />
        )}
        <LevelAccessoriesEditor s={s} />
      </AccGroup>}

      <AccGroup title="Conectores y arriostres" summary={on(a.topTies, !!a.wallTies, a.crossBracing)} defaultOpen={a.topTies || !!a.wallTies || a.crossBracing}>
        {!lane && <Switch label="Conectores superiores" checked={a.topTies} onChange={(topTies) => set({ topTies })}
          hint={(multiRow ?? config.layout.rows > 1) ? `Unen las filas por arriba y les dan rigidez${qty(c.topTies)}.` : 'Unen filas entre sí: sirven con dos filas o más.'} />}
        <Switch label="Conector regulable a pared" checked={!!a.wallTies} onChange={(v) => set({ wallTies: v || undefined })}
          hint={`Ata la fila que queda de espaldas a una pared: uno por pórtico, con ojales para regular. En el depósito va sólo en los pórticos a menos de ${Math.round(wallTieSpec(a, 0).reach / 10)} cm de una pared o tabique${qty(c.wallTies)}. Rack por rack se pone, se saca o se corrige la cantidad desde la barrita del plano (Conectores).`} />
        <ConnectorsEditor a={a} s={s} set={set} />
        {!lane?.through && <Switch label="Cruces de arriostramiento" checked={a.crossBracing} onChange={(crossBracing) => set({ crossBracing })}
          hint={`Cruz en la cara posterior, una cada ${DESIGN_RULES.modulesPerCrossBrace} módulos${qty(c.crossBraces)}.`} />}
      </AccGroup>

      <AccGroup title={lane ? 'Guías en el piso' : 'Señalización'} summary={on(a.capacitySigns, a.rowSigns, a.floorGuide)} defaultOpen={a.capacitySigns || a.rowSigns || a.floorGuide}>
        {!lane && <><Switch label="Carteles de capacidad" checked={a.capacitySigns} onChange={(capacitySigns) => set({ capacitySigns })}
          hint={`Uno por módulo con la carga máxima por nivel${qty(c.capacitySigns)}.`} />
        <Switch label="Carteles de fila" checked={a.rowSigns} onChange={(rowSigns) => set({ rowSigns })}
          hint={`Un cartel en cada cabecera, para la letra o el número de la fila${qty(c.rowSigns)}.`} /></>}
        <Switch label="Guía en el piso" checked={a.floorGuide} onChange={(floorGuide) => set({ floorGuide })}
          hint={lane ? `Dos por calle, de punta a punta: mantienen centradas las ruedas del autoelevador${qty(c.floorGuides)}.` : `Perfil en el piso a lo largo de cada fila, para guiar al autoelevador${qty(c.floorGuides)}.`} />
      </AccGroup>

      <AccGroup title="Colores" summary={`vigas ${colorName(a.beamColor).toLowerCase()} · columnas ${colorName(a.uprightColor).toLowerCase()}`}
        defaultOpen={a.beamColor !== 'rojo' || a.uprightColor !== 'galvanizado' || a.protectorColor !== 'rojo'}>
        <RackColor label={lane ? 'Vigas, ménsulas y guías' : 'Vigas'} value={a.beamColor} options={PAINT_COLORS} onChange={(beamColor) => set({ beamColor })} />
        <RackColor label="Columnas" value={a.uprightColor} options={[GALVANIZED, ...PAINT_COLORS]} onChange={(uprightColor) => set({ uprightColor })} />
        <RackColor label="Protecciones" value={a.protectorColor} options={PAINT_COLORS} onChange={(protectorColor) => set({ protectorColor })} />
      </AccGroup>
      {c.spacers > 0 && <p className="note note--blue">Las filas espalda con espalda llevan {plural(c.spacers, 'distanciador', 'distanciadores')} (se suman solos).</p>}
    </div>
  )
}

/**
 * Medidas y ubicación de los conectores (plano «Conector entre racks y a pared regulable»): el largo y el
 * alto de cada chapa, a qué alturas van y, el de pared, si va también en las puntas de la fila.
 */
function ConnectorsEditor({ a, s, set }: { a: AccessoryConfig; s: RackStructure; set(patch: Partial<AccessoryConfig>): void }) {
  const frames = s.rows.flatMap((r) => r.frames)
  const frameH = frames.length ? Math.max(...frames.map((f) => f.height)) : s.config.height
  const colH = frames.length ? Math.max(...frames.map((f) => f.columns[1])) : s.config.height
  const sp = spacerSpec(a, frameH), wt = wallTieSpec(a, colH)
  const cfg = a.connectors ?? {}
  const put = (next: ConnectorsConfig) => {
    const clean: ConnectorsConfig = {}
    if (next.spacer && Object.keys(next.spacer).length) clean.spacer = next.spacer
    if (next.wall && Object.keys(next.wall).length) clean.wall = next.wall
    set({ connectors: Object.keys(clean).length ? clean : undefined })
  }
  const patch = (k: 'spacer' | 'wall', p: Partial<ConnectorSpec & { ends?: RowEnd[] }>) => {
    const cur = { ...(cfg[k] ?? {}), ...p } as ConnectorSpec & { ends?: RowEnd[] }
    for (const key of Object.keys(cur) as (keyof typeof cur)[]) if (cur[key] === undefined) delete cur[key]
    put({ ...cfg, [k]: cur })
  }
  const endsValue: 'none' | 'left' | 'right' | 'both' = wt.ends.length === 2 ? 'both' : wt.ends[0] ?? 'none'
  const L = CONNECTOR_LIMITS
  const edited = !!a.connectors
  return (
    <details className="plan-more" open={edited}>
      <summary>Medidas y ubicación de los conectores{edited ? ' (cambiadas)' : ''}</summary>
      <div className="cot-section">
        <div className="cot-section__head"><strong>Conector entre racks</strong><span className="muted small">par espalda con espalda</span></div>
        <NumberStepper label="Largo (separación entre las dos filas)" value={sp.length} min={L.length.min} max={L.length.max} step={50} typedStep={10} unit="mm"
          onChange={(v) => patch('spacer', { length: v === CONNECTOR_DEFAULTS.spacer.length ? undefined : v })}
          hint="El conector es del largo de la separación: cambiarlo mueve las dos filas del par. El del plano es de 300." />
        <NumberStepper label="Alto de la C" value={sp.width} min={L.width.min} max={L.width.max} step={10} unit="mm"
          onChange={(v) => patch('spacer', { width: v === CONNECTOR_DEFAULTS.spacer.width ? undefined : v })} />
        <HeightsEditor label="Dónde van (altura desde el piso)" heights={cfg.spacer?.heights} auto={sp.heights} max={Math.max(L.height.min, frameH - sp.width)}
          autoText="Dos por pórtico, a 35 % y 70 % del alto (y uno arriba con conectores superiores)." onChange={(heights) => patch('spacer', { heights })} />
      </div>
      {a.wallTies && (
        <div className="cot-section">
          <div className="cot-section__head"><strong>Conector a pared</strong></div>
          <NumberStepper label="Largo de la chapa" value={wt.length} min={L.length.min} max={L.length.max} step={50} typedStep={10} unit="mm"
            onChange={(v) => patch('wall', { length: v === CONNECTOR_DEFAULTS.wall.length ? undefined : v })}
            hint={`Llega hasta ${Math.round(wt.reach / 10)} cm de la columna, con la regulación de los ojales. La del plano es de 350.`} />
          <NumberStepper label="Alto de la chapa" value={wt.width} min={L.width.min} max={L.width.max} step={10} unit="mm"
            onChange={(v) => patch('wall', { width: v === CONNECTOR_DEFAULTS.wall.width ? undefined : v })} />
          <HeightsEditor label="Dónde van (altura desde el piso)" heights={cfg.wall?.heights} auto={wt.heights} max={Math.max(L.height.min, colH - wt.width + 50)}
            autoText="Uno por columna, a 20 cm del tope." onChange={(heights) => patch('wall', { heights })} />
          <Field label="También en la punta de la fila" hint="La cabecera que queda contra una pared de costado: el conector sale del frente de la columna hacia la pared. En el depósito va sólo si esa punta queda cerca de una pared.">{() => (
            <Segmented<'none' | 'left' | 'right' | 'both'> label="Conector a pared en la punta de la fila" value={endsValue}
              onChange={(v) => patch('wall', { ends: v === 'none' ? undefined : v === 'both' ? ['left', 'right'] : [v] })}
              options={[{ value: 'none', label: 'No' }, { value: 'left', label: 'Izquierda' }, { value: 'right', label: 'Derecha' }, { value: 'both', label: 'Las dos' }]} />
          )}</Field>
        </div>
      )}
    </details>
  )
}

/** Una lista de alturas (mm desde el piso): automáticas, o las que se escriban, de a una. */
function HeightsEditor({ label, heights, auto, max, autoText, onChange }: { label: string; heights: number[] | undefined; auto: number[]; max: number; autoText: string; onChange(h: number[] | undefined): void }) {
  const manual = !!heights?.length
  const list = manual ? heights! : auto
  const min = CONNECTOR_LIMITS.height.min
  const update = (next: number[]) => onChange(next.length ? [...new Set(next.map((h) => Math.min(max, Math.max(min, h))))].sort((x, y) => x - y) : undefined)
  return (
    <Field label={label} hint={manual ? 'Escribí cada altura; con «Automático» vuelven a las del plano.' : autoText}>{() => (
      <div className="heights">
        <Segmented label={label} value={manual ? 'manual' : 'auto'} onChange={(v) => (v === 'auto' ? onChange(undefined) : onChange(auto.length ? auto : [Math.min(max, 1500)]))}
          options={[{ value: 'auto', label: 'Automático' }, { value: 'manual', label: 'A mano' }]} />
        {manual && list.map((h, i) => (
          <div key={i} className="heights__row">
            <NumberStepper label={`Altura ${i + 1}`} meters value={h} min={min} max={max} step={50} typedStep={10} onChange={(v) => update(list.map((x, k) => (k === i ? v : x)))} />
            {list.length > 1 && <button type="button" className="icon-btn" onClick={() => update(list.filter((_, k) => k !== i))} aria-label={`Quitar altura ${i + 1}`} title="Quitar"><Trash2 size={15} /></button>}
          </div>
        ))}
        {manual && list.length < CONNECTOR_LIMITS.maxHeights && <Button icon={Plus} onClick={() => {
          // la nueva, un metro arriba de la última; si no entra, un metro abajo de la primera
          const top = list[list.length - 1] + 1000, bottom = list[0] - 1000
          update([...list, top <= max ? top : bottom >= min ? bottom : Math.round((min + max) / 2)])
        }} block>Agregar otra altura</Button>}
      </div>
    )}</Field>
  )
}

/** Al cambiar la cantidad de refuerzos de todos los niveles, los que estaban ubicados a mano vuelven a repartirse. */
function dropSupportPos(levels: LevelAccessories[] | undefined): LevelAccessories[] | undefined {
  if (!levels) return undefined
  const out = levels.map((l) => { const { supportPos: _p, ...rest } = l ?? {}; return rest })
  return out.some((l) => Object.keys(l).length) ? out : undefined
}

const DECKS: { value: AccessoryConfig['decking']; label: string }[] = [
  { value: 'none', label: 'Sin' }, { value: 'wood', label: 'Madera' }, { value: 'mesh', label: 'Malla' }, { value: 'steel', label: 'Chapa' },
  { value: 'tablilla', label: 'Tablilla' }, { value: 'ranurada', label: 'Ranurada' },
]

/** Guarda lo elegido para un nivel de vigas en accessories.levels (vacío = como todos). */
function useLevelSetter(s: RackStructure) {
  const { updateAccessories } = useDesigner()
  const planes = s.modules[0]?.levels.filter((l) => l.hasBeam) ?? []
  const own = s.accessories.levels ?? []
  const setLevel = (k: number, patch: Partial<LevelAccessories>) => {
    const arr = planes.map((_, i) => ({ ...own[i] }))
    arr[k] = { ...arr[k], ...patch }
    for (const key of Object.keys(arr[k]) as (keyof LevelAccessories)[]) if (arr[k][key] === undefined) delete arr[k][key]
    updateAccessories({ levels: arr.some((l) => Object.keys(l).length) ? arr : undefined })
  }
  return { planes, own, setLevel, updateAccessories }
}

/**
 * Piso de los niveles: un botón para ponerle lo mismo a todos y, debajo, cada nivel con su propio piso
 * (entablillado arriba, malla abajo, sin piso en otro: se puede mezclar).
 */
function DeckLevels({ s, hint }: { s: RackStructure; hint: string }) {
  const a = s.accessories
  const { planes, own, updateAccessories, setLevel } = useLevelSetter(s)
  const kinds = planes.map((_, k) => levelDecking(a, k))
  const mixed = kinds.some((d) => d !== kinds[0])
  const all = (decking: AccessoryConfig['decking']) => {
    const levels = own.map((l) => { const { decking: _d, ...rest } = l ?? {}; return rest })
    updateAccessories({ decking, levels: levels.some((l) => Object.keys(l).length) ? levels : undefined })
  }
  const pick = (k: number, d: AccessoryConfig['decking']) => setLevel(k, { decking: d === a.decking ? undefined : d })
  const withDeck = kinds.filter((d) => d !== 'none').length
  const width = s.modules[0]?.width ?? s.config.width
  /** Cuánto mide cada pieza con esa cantidad (para que se entienda qué se está pidiendo). */
  // las tablillas de chapa tienen su medida: sin cantidad elegida van las que entran a lo ancho
  const slatW = (d: AccessoryConfig['decking']) => slatPieceWidth(a, d)
  const each = (n: number, d: AccessoryConfig['decking'] = kinds.find((k) => k !== 'none') ?? a.decking) => {
    const w = slatW(d)
    if (w) return n >= 1 ? `${n} ${n === 1 ? 'tablilla' : 'tablillas'} de ${w} mm en cada módulo` : `Las que entran a lo ancho: ${Math.max(1, Math.floor(width / w))} de ${w} mm en cada módulo`
    return n >= 1 ? `${n} ${n === 1 ? 'pieza' : 'piezas'} de ${metros(Math.round(width / n))} en cada módulo` : 'Una pieza por pallet'
  }
  return (
    <>
      <Field label="Piso en todos los niveles" hint={mixed ? 'Mixto: cada nivel tiene el suyo (abajo). Tocá uno de arriba para poner el mismo en todos.' : hint}>{() => (
        <div className="deck-seg">
          <Segmented<AccessoryConfig['decking'] | 'mixto'> label="Piso en todos los niveles" value={mixed ? 'mixto' : kinds[0] ?? a.decking}
            onChange={(d) => d !== 'mixto' && all(d)} options={DECKS} />
        </div>
      )}</Field>
      {/* en cuántas piezas va el piso de cada nivel: se escribe a mano (con 0, el programa pone las que entran) */}
      {withDeck > 0 && !kinds.every((k) => k === 'mesh' || k === 'none') && (
        <NumberStepper label="Piezas por nivel" value={a.deckSlats ?? 0} min={0} max={MAX_SLATS} step={1}
          onChange={(v) => updateAccessories({ deckSlats: v >= 1 ? v : undefined })}
          hint={`${each(a.deckSlats ?? 0)}. Escribí cuántas tablas o tablillas forman cada nivel; con 0, ${kinds.some((k) => slatW(k)) ? 'las tablillas que entran a lo ancho' : 'una por pallet'}.`} />
      )}
      {kinds.includes('mesh') && <p className="field__hint">La malla es una malla entera por nivel y módulo.</p>}
      {/* la tablilla de selectivo viene de 150 o de 200 de ancho (30 de alto); la ranurada, de pasarela, es de 205 × 50 */}
      {kinds.includes('tablilla') && (
        <Field label="Ancho de la tablilla" hint="Tablilla de selectivo de chapa, 30 mm de alto, de viga a viga.">{() => (
          <Segmented label="Ancho de la tablilla" value={String(a.slatWidth ?? 200)} onChange={(v) => updateAccessories({ slatWidth: v === '150' ? 150 : undefined })}
            options={[{ value: '150', label: '150 mm' }, { value: '200', label: '200 mm' }]} />
        )}</Field>
      )}
      {kinds.includes('ranurada') && <p className="field__hint">Tablilla ranurada de pasarela: 205 × 50 mm, con ranuras de 25 × 175 cada 50 mm para que no se acumule nada y se pueda caminar.</p>}
      {/* la tablilla va arriba de la viga cajón o sigma (con ángulo, si se quiere); en la Z va metida en el escalón */}
      {withDeck > 0 && (() => {
        const zetas = planes.filter((lv) => (lv.beam ?? s.beam).kind === 'zeta').length
        if (zetas === planes.length) return <p className="field__hint">Con viga Z la tablilla va metida en el escalón, antes de la altura final de la viga (no lleva ángulo).</p>
        return <Switch label="Ángulo en las vigas para la tablilla" checked={!!a.slatAngle} onChange={(v) => updateAccessories({ slatAngle: v || undefined })}
          hint={`En la viga cajón y en la sigma la tablilla va arriba; el ángulo, a lo largo de cada viga, la sujeta.${zetas ? ' Los niveles con viga Z no lo llevan: ahí la tablilla va en el escalón.' : ''}`} />
      })()}
      {planes.length > 1 && (
        <details className="plan-more deck-more">
          <summary>Nivel por nivel (opcional): un piso o una cantidad distinta en algún nivel</summary>
        <div className="deck-levels" role="group" aria-label="Piso de cada nivel">
          <span className="deck-levels__label">Piso de cada nivel <em>{withDeck} de {planes.length} con piso</em></span>
          {[...planes].map((lv, k) => ({ lv, k })).reverse().map(({ lv, k }) => (
            <div key={k} className={`deck-levels__item${kinds[k] !== 'none' ? ' is-on' : ''}`}>
              <div className="deck-levels__head"><span>Nivel {k + 1}{k === planes.length - 1 ? ' (arriba)' : ''}</span><small>{metros(lv.elevation)}</small></div>
              <div className="deck-seg"><Segmented label={`Piso del nivel ${k + 1}`} value={kinds[k]} onChange={(d) => pick(k, d)} options={DECKS} /></div>
              {kinds[k] !== 'none' && (
                <label className="deck-levels__slats">
                  <span>Piezas</span>
                  <input type="number" inputMode="numeric" min={0} max={MAX_SLATS} step={1} value={levelSlats(a, k) || ''} placeholder="auto" aria-label={`Cantidad de tablillas del nivel ${k + 1}`}
                    onChange={(e) => { const v = Math.max(0, Math.min(MAX_SLATS, Math.round(Number(e.target.value) || 0))); setLevel(k, { slats: v === (a.deckSlats ?? 0) ? undefined : v }) }} />
                  <small>{own[k]?.slats !== undefined ? each(levelSlats(a, k), kinds[k]) : `Como el resto · ${each(levelSlats(a, k), kinds[k]).toLowerCase()}`}</small>
                </label>
              )}
            </div>
          ))}
        </div>
        </details>
      )}
    </>
  )
}

/**
 * Nivel por nivel: los travesaños y la malla de fondo de cada nivel de vigas (el piso de cada nivel
 * está en DeckLevels). Lo que no se toca es como "para todos los niveles".
 */
function LevelAccessoriesEditor({ s }: { s: RackStructure }) {
  const a = s.accessories
  const { planes, own, setLevel, updateAccessories } = useLevelSetter(s)
  if (!planes.length) return null
  return (
    <details className="plan-more level-acc">
      <summary>Travesaños y malla de fondo nivel por nivel</summary>
      {[...planes].map((lv, k) => ({ lv, k })).reverse().map(({ lv, k }) => (
        <div key={k} className="level-acc__row">
          <strong>Nivel {k + 1}{k === planes.length - 1 ? ' (el de arriba)' : ''} <span>{metros(lv.elevation)}</span></strong>
          <label className="level-acc__check"><input type="checkbox" checked={levelSupports(a, k)} onChange={(e) => setLevel(k, { palletSupports: e.target.checked })} /> Travesaños de apoyo</label>
          {levelSupports(a, k) && (
            <label className="deck-levels__slats">
              <span>Cantidad</span>
              <input type="number" inputMode="numeric" min={0} max={MAX_SUPPORTS} step={1} value={levelSupportCount(a, k) || ''} placeholder="auto" aria-label={`Cantidad de refuerzos del nivel ${k + 1}`}
                onChange={(e) => { const v = Math.max(0, Math.min(MAX_SUPPORTS, Math.round(Number(e.target.value) || 0))); setLevel(k, { supports: v === (a.supportCount ?? 0) ? undefined : v, supportPos: undefined }) }} />
              <small>{own[k]?.supportPos ? <button type="button" className="link-btn" onClick={() => setLevel(k, { supportPos: undefined })}>Repartirlos parejo</button> : levelSupportCount(a, k) ? 'Repartidos parejo · arrastralos en el 3D' : 'Dos por pallet'}</small>
            </label>
          )}
          <label className="level-acc__check"><input type="checkbox" checked={levelBackMesh(a, k)} onChange={(e) => setLevel(k, { backMesh: e.target.checked })} /> Malla de fondo</label>
        </div>
      ))}
      {own.some((l) => l && (l.palletSupports !== undefined || l.backMesh !== undefined || l.supports !== undefined || l.supportPos !== undefined)) && (
        <Button size="sm" variant="ghost" onClick={() => {
          // queda lo del piso de cada nivel (qué piso y cuántas tablillas)
          const levels = own.map((l) => ({ ...(l?.decking ? { decking: l.decking } : {}), ...(l?.slats !== undefined ? { slats: l.slats } : {}) }))
          updateAccessories({ levels: levels.some((l) => Object.keys(l).length) ? levels : undefined })
        }}>Travesaños y malla iguales en todos otra vez</Button>
      )}
    </details>
  )
}

/** Un grupo de accesorios que se abre y se cierra; cerrado muestra un resumen de lo elegido. */
export function AccGroup({ title, summary, defaultOpen = false, children }: { title: string; summary: string; defaultOpen?: boolean; children: ReactNode }) {
  // se abre solo la primera vez si ya tiene algo elegido; después manda quien lo usa
  const [open, setOpen] = useState(defaultOpen)
  return (
    <details className="plan-more acc-group" name="grupo" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary><span>{title}</span><small>{summary}</small></summary>
      <div className="acc-group__b">{children}</div>
    </details>
  )
}

/** Un color de pintura del rack: los de siempre se guardan por su nombre y uno cualquiera, como #rrggbb. */
function RackColor<T extends UprightColor>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; name: string; hex: string }[]; onChange(v: T): void }) {
  return <Colors named label={label} colors={options} value={options.find((o) => o.id === value)?.hex ?? value} onChange={(hex) => onChange(options.find((o) => o.hex === hex)?.id ?? (hex as T))} />
}

/* ------------------------------ 6. Resumen ------------------------------ */

function SummaryStep({ s, actions }: { s: RackStructure; actions: PanelActions }) {
  const multi = s.sections.length > 1
  return (
    <div className="cot-fields">
      <MaterialsList lines={s.materials} />
      <Button icon={Download} onClick={() => downloadMaterials(s.materials, `materiales-rack-${s.positionsAvailable}-posiciones`)} block>Descargar lista (CSV)</Button>
      <Button variant="primary" icon={Calculator} onClick={actions.onQuote} block>{actions.quoteLabel ?? 'Solicitar presupuesto'}</Button>
      {actions.onWarehouse && (
        <Button icon={Warehouse} onClick={actions.onWarehouse} block disabled={multi}
          title={multi ? 'Por ahora el almacén acepta racks de un solo tramo' : undefined}>Agregar al almacén</Button>
      )}
      {multi && actions.onWarehouse && <p className="muted small">Por ahora sólo los racks de un tramo se pueden agregar al mapa del almacén.</p>}
    </div>
  )
}

const money = (n: number) => n.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 })

export function MaterialsList({ lines, bare }: { lines: MaterialLine[]
  /** Sólo la lista, sin el total ni la nota de precios (para listas parciales). */
  bare?: boolean }) {
  const total = materialsTotal(lines)
  const groups = ['Estructura', 'Fijación', 'Accesorios'] as const
  return (
    <div className="bom">
      {groups.map((g) => {
        const ls = lines.filter((l) => l.group === g)
        if (!ls.length) return null
        return (
          <div key={g} className="bom__group">
            <h3 className="bom__title">{g}</h3>
            <ul>
              {ls.map((l) => (
                <li key={l.code} className="bom__line">
                  <span className="bom__name">{l.name}{l.detail && <small>{l.detail}</small>}</span>
                  <span className="bom__qty">{fmt(l.qty)}{l.unitPrice !== undefined && <small>{money(l.unitPrice * l.qty)}</small>}</span>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
      {bare ? null : total !== null
        ? <p className="bom__total"><span>Total estimado</span><strong>{money(total)}</strong></p>
        : <p className="bom__note">Sin precios cargados: la lista muestra las cantidades de cada pieza.</p>}
    </div>
  )
}

/** Descarga la lista de materiales como CSV (se abre en Excel). */
export function downloadMaterials(lines: MaterialLine[], name: string) {
  const rows = [['Grupo', 'Código', 'Pieza', 'Detalle', 'Cantidad'], ...lines.map((l) => [l.group, l.code, l.name, l.detail ?? '', String(l.qty)])]
  const csv = '﻿' + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${name}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
