/**
 * BARRITA SOBRE LO ELEGIDO EN EL PLANO: girar, más y menos, ajustar al depósito y borrar, al lado
 * del objeto (como las barras contextuales de los programas de diseño). Sirve para zonas libres,
 * zonas de racks, pasillos, columnas, tabiques, textos, símbolos, cotas, racks y el depósito entero
 * (tocando una de sus paredes).
 */
import { AlignStartHorizontal, AlignStartVertical, ClipboardCopy, Combine, Copy, Focus, GripVertical, Magnet, Maximize, Minus, Plus, RotateCw, Scissors, SlidersHorizontal, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { addObject, objectFootprint, removeItem, removeVertex, rotateFigure, setTotal, updateObject } from '../../shared/plan/edit'
import { placementRect, type RackModuleSize } from '../../shared/plan/layout'
import { duplicateWithin, fitPlacement, freezeRacks, joinRacks, mapRacks, rackSelection, removeRacks, rotateRack, selectedRackIds, setRackModules, setRackPair, snapRackToWall, splitRack } from '../../shared/plan/racks'
import { cachedStructure } from '../../shared/plan/depot'
import { spacerQty, spacersOn, wallTieQty, wallTieStatus, wallTiesOn } from '../../shared/plan/wallTies'
import type { RackConfiguration } from '../../shared/rack/types'
import { fitToDepot, growRect, growWall, rotatePlan, rotateRect, rotateWall, type Rect } from '../../shared/plan/transform'
import type { Plan, PlanRackArea, RackConnectors, RackPlacement } from '../../shared/plan/types'
import { rotateParts } from '../../shared/plan/zoneParts'
import { isFigure } from '../../shared/plan/types'
import { metros } from '../../shared/units'
import { describeItems, itemsBounds, removeItems, selectionOf } from '../../shared/plan/selection'
import { DASH_DEFAULT, isDashed, PAINT_WIDTH, paintBounds } from '../../shared/plan/paint'
import { useDock } from '../components/dock'
import { usePlan } from './planStore'

/** Abre el panel "Editando" (si estaba achicado) y lo trae a la vista con un destello. */
export function openEditor() {
  useDock.getState().set('editar', { collapsed: false })
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>('[data-dock-id="editar"]') ?? document.querySelector<HTMLElement>('.rack-editor')
    if (!el) return
    el.scrollIntoView({ block: 'start', behavior: 'smooth' })
    el.classList.remove('is-flash'); void el.offsetWidth; el.classList.add('is-flash')
    setTimeout(() => el.classList.remove('is-flash'), 1400)
  }))
}

export type RectKind = 'zone' | 'area' | 'aisle'

/**
 * Dónde dejó el usuario la barrita: un corrimiento (px) respecto de su lugar automático, arriba de
 * lo elegido. Se arrastra de la manija; doble clic en la manija la devuelve. Se recuerda en el navegador.
 */
const useBarOffset = create<{ off: { x: number; y: number } | null; set(off: { x: number; y: number } | null): void }>()(persist((set) => ({
  off: null,
  set: (off) => set({ off }),
}), { name: 'sdc-barra', storage: createJSONStorage(() => ({
  getItem: (k) => { try { return localStorage.getItem(k) } catch { return null } },
  setItem: (k, v) => { try { localStorage.setItem(k, v) } catch { /* sin memoria */ } },
  removeItem: (k) => { try { localStorage.removeItem(k) } catch { /* sin memoria */ } },
})) }))

/** Cambia una zona libre, una zona de racks o un pasillo. */
export function patchRect(pl: Plan, kind: RectKind, id: string, fn: (r: Rect) => Rect): Plan {
  if (kind === 'zone') return { ...pl, zones: pl.zones.map((z) => (z.id === id ? { ...z, ...fn(z) } : z)) }
  if (kind === 'area') return { ...pl, rackAreas: pl.rackAreas?.map((z) => (z.id === id ? { ...z, ...fn(z) } : z)) }
  return { ...pl, aisles: pl.aisles?.map((z) => (z.id === id ? { ...z, ...fn(z) } : z)) }
}

interface Props {
  vb: { x: number; y: number; w: number; h: number }
  size: { w: number; h: number }
  layer?: { racks: RackPlacement[]; size: RackModuleSize; /** El proyecto (sus módulos), para saber qué conectores lleva cada rack. */ config?: RackConfiguration }
  onFit(): void
}

/** Un tilde de la barrita. */
const Chk = ({ label, title, checked, onChange }: { label: string; title: string; checked: boolean; onChange(v: boolean): void }) => (
  <label className={`obar__chk${checked ? ' is-on' : ''}`} title={title}><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}</label>
)

/** Los conectores de un rack, con lo que se tocó: lo que queda "como sale solo" no se guarda. */
export function patchConnectors(q: RackPlacement, patch: Partial<RackConnectors>): RackPlacement {
  const c: RackConnectors = { ...q.connectors, ...patch }
  for (const k of Object.keys(c) as (keyof RackConnectors)[]) if (c[k] === undefined) delete c[k]
  return Object.keys(c).length ? { ...q, connectors: c } : (({ connectors: _c, ...rest }) => rest)(q)
}

const Btn = ({ title, onClick, children, disabled }: { title: string; onClick(): void; children: ReactNode; disabled?: boolean }) => (
  <button type="button" className="obar__b" title={title} aria-label={title} onClick={onClick} disabled={disabled}>{children}</button>
)
/** Un grupo "− valor +". */
const Step = ({ label, value, onMinus, onPlus, minusOff, plusOff }: { label: string; value: string; onMinus(): void; onPlus(): void; minusOff?: boolean; plusOff?: boolean }) => (
  <span className="obar__step">
    <Btn title={`${label}: menos`} onClick={onMinus} disabled={minusOff}><Minus size={14} aria-hidden /></Btn>
    <span className="obar__v"><small>{label}</small>{value}</span>
    <Btn title={`${label}: más`} onClick={onPlus} disabled={plusOff}><Plus size={14} aria-hidden /></Btn>
  </span>
)

export function ObjectBar({ vb, size, layer, onFit, reserveRight = 0 }: Props & { reserveRight?: number }) {
  const { plan, selection, commit, select, layout, isolate, setIsolate, setClipRacks, setTool } = usePlan()
  const off = useBarOffset((s) => s.off)
  /** Arrastrar la manija: la barra se corre y queda ahí (también para las próximas cosas que se elijan). */
  const grab = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    const start = useBarOffset.getState().off ?? { x: 0, y: 0 }
    const ox = e.clientX, oy = e.clientY
    const move = (ev: PointerEvent) => useBarOffset.getState().set({ x: Math.round(start.x + ev.clientX - ox), y: Math.round(start.y + ev.clientY - oy) })
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); document.body.classList.remove('dock-dragging') }
    document.body.classList.add('dock-dragging')
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  /** Copiar: lo elegido queda pegado al mouse y se pega con un clic donde se quiera (como Ctrl+C y Ctrl+V). */
  const copyBtn = (rs: RackPlacement[]) => <button type="button" className="obar__t" title="Copiar y pegar donde toques (Ctrl+C, Ctrl+V)" onClick={() => { setClipRacks(rs); setTool('rackpaste') }}><ClipboardCopy size={14} aria-hidden /> Copiar</button>
  if (!selection) return null
  /** "Ver solo este / estos" (o volver a ver todos si ya se están viendo solos). */
  const isoBtn = (ids: string[]) => {
    const on = !!isolate && isolate.length === ids.length && ids.every((id) => isolate.includes(id))
    const label = on ? 'Ver todos los racks' : ids.length === 1 ? 'Ver solo este rack' : `Ver solo estos ${ids.length}`
    return <button type="button" className={`obar__t${on ? ' is-on' : ''}`} title={label} onClick={() => (on ? (setIsolate(null), onFit()) : setIsolate(ids))}>
      <Focus size={14} aria-hidden /> {on ? 'Ver todos' : 'Ver solo'}
    </button>
  }
  const editBtn = <button type="button" className="obar__t" title="Abrir todas sus medidas en el panel" onClick={openEditor}><SlidersHorizontal size={14} aria-hidden /> Editar</button>
  const del = (fn: (p: Plan) => Plan) => { commit(fn); select(null) }
  let box: { x: number; y: number; w: number; h: number } | null = null
  let body: ReactNode = null
  const rectBar = (kind: RectKind, r: Rect, wLabel: string, dLabel: string, wStep: number, dStep: number) => {
    const ch = (fn: (r: Rect) => Rect) => commit((pl) => patchRect(pl, kind, r && (selection as { id: string }).id, fn))
    const fitted = fitToDepot(plan, r)
    const out = fitted.x !== r.x || fitted.y !== r.y || fitted.w !== r.w || fitted.d !== r.d
    return <>
      <Btn title="Girar 90°" onClick={() => ch((x) => ({ ...fitToDepot(plan, rotateRect(x)), ...(kind === 'area' ? rotateParts(x as PlanRackArea) : {}) }))}><RotateCw size={15} aria-hidden /></Btn>
      <Step label={wLabel} value={metros(r.w)} onMinus={() => ch((x) => growRect(x, 'w', -wStep))} onPlus={() => ch((x) => growRect(x, 'w', wStep))} minusOff={r.w <= 500} />
      <Step label={dLabel} value={metros(r.d)} onMinus={() => ch((x) => growRect(x, 'd', -dStep))} onPlus={() => ch((x) => growRect(x, 'd', dStep))} minusOff={r.d <= 500} />
      {out && <Btn title="Ajustar al depósito (recortar lo que se sale)" onClick={() => ch((x) => fitToDepot(plan, x))}><Maximize size={15} aria-hidden /></Btn>}
      <Btn title="Borrar" onClick={() => del((pl) => removeItem(pl, kind, (selection as { id: string }).id))}><Trash2 size={15} aria-hidden /></Btn>
    </>
  }

  switch (selection.kind) {
    case 'zone': case 'area': {
      const r = selection.kind === 'zone' ? plan.zones.find((z) => z.id === selection.id) : plan.rackAreas?.find((z) => z.id === selection.id)
      if (!r) return null
      box = { x: r.x, y: r.y, w: r.w, h: r.d }
      body = rectBar(selection.kind, r, 'Ancho', 'Fondo', 1000, 1000)
      break
    }
    case 'aisle': {
      const a = plan.aisles?.find((z) => z.id === selection.id)
      if (!a) return null
      box = { x: a.x, y: a.y, w: a.w, h: a.d }
      // en un pasillo, "ancho" es el lado corto y "largo" el largo (de a 0,5 m y de a 1 m)
      const vertical = a.d > a.w
      body = rectBar('aisle', a, vertical ? 'Ancho' : 'Largo', vertical ? 'Largo' : 'Ancho', vertical ? 500 : 1000, vertical ? 1000 : 500)
      break
    }
    case 'column': {
      const c = plan.columns.find((x) => x.id === selection.id)
      if (!c) return null
      box = { x: c.x - c.w / 2, y: c.y - c.d / 2, w: c.w, h: c.d }
      const ch = (k: number) => commit((pl) => ({ ...pl, columns: pl.columns.map((x) => (x.id === c.id ? { ...x, w: Math.max(100, x.w + k), d: Math.max(100, x.d + k) } : x)) }))
      body = <>
        <Step label="Medida" value={metros(c.w)} onMinus={() => ch(-50)} onPlus={() => ch(50)} minusOff={c.w <= 100} />
        <Btn title="Borrar" onClick={() => del((pl) => removeItem(pl, 'column', c.id))}><Trash2 size={15} aria-hidden /></Btn>
      </>
      break
    }
    case 'wall': {
      const w = plan.walls.find((x) => x.id === selection.id)
      if (!w) return null
      box = { x: Math.min(w.a.x, w.b.x), y: Math.min(w.a.y, w.b.y), w: Math.abs(w.b.x - w.a.x), h: Math.abs(w.b.y - w.a.y) }
      const wid = w.id
      const ch = (fn: (x: { a: { x: number; y: number }; b: { x: number; y: number } }) => { a: { x: number; y: number }; b: { x: number; y: number } }) =>
        commit((pl) => ({ ...pl, walls: pl.walls.map((x) => (x.id === wid ? { ...x, ...fn(x) } : x)) }))
      body = <>
        <Btn title="Girar 90°" onClick={() => ch(rotateWall)}><RotateCw size={15} aria-hidden /></Btn>
        <Step label="Largo" value={metros(Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y))} onMinus={() => ch((x) => growWall(x, -1000))} onPlus={() => ch((x) => growWall(x, 1000))} />
        <Btn title="Borrar" onClick={() => del((pl) => removeItem(pl, 'wall', w.id))}><Trash2 size={15} aria-hidden /></Btn>
      </>
      break
    }
    case 'text': {
      const t = plan.texts?.find((x) => x.id === selection.id)
      if (!t) return null
      box = { x: t.x - t.size, y: t.y - t.size / 2, w: t.size * 2, h: t.size }
      const ch = (k: number) => commit((pl) => ({ ...pl, texts: pl.texts?.map((x) => (x.id === t.id ? { ...x, size: Math.max(100, x.size + k) } : x)) }))
      body = <>
        <Step label="Letra" value={metros(t.size)} onMinus={() => ch(-100)} onPlus={() => ch(100)} minusOff={t.size <= 100} />
        <Btn title="Borrar" onClick={() => del((pl) => removeItem(pl, 'text', t.id))}><Trash2 size={15} aria-hidden /></Btn>
      </>
      break
    }
    case 'object': {
      const o = plan.objects?.find((x) => x.id === selection.id)
      if (!o) return null
      const f = objectFootprint(o)
      box = { x: f.x, y: f.y, w: f.w, h: f.h }
      body = <>
        <span className="obar__v obar__v--info">{o.name} · {metros(o.w)}{o.shape !== 'cilindro' ? ` × ${metros(o.d)}` : ''} × {metros(o.h)}</span>
        <Btn title="Girar 90°" onClick={() => commit((pl) => updateObject(pl, o.id, { rot: o.rot + 90 }))}><RotateCw size={15} aria-hidden /></Btn>
        <Btn title="Duplicar al lado" onClick={() => { let id = ''; commit((pl) => { const r = addObject(pl, o, { x: o.x + f.w + 500, y: o.y }, o.typeId); id = r.id; return updateObject(r.plan, r.id, { rot: o.rot, z: o.z }) }); select({ kind: 'object', id }) }}><Copy size={15} aria-hidden /></Btn>
        <Btn title="Borrar" onClick={() => del((pl) => removeItem(pl, 'object', o.id))}><Trash2 size={15} aria-hidden /></Btn>
      </>
      break
    }
    case 'paint': {
      const l = plan.paints?.find((x) => x.id === selection.id)
      if (!l) return null
      box = paintBounds(l)
      const ch = (patch: Partial<typeof l>) => commit((pl) => ({ ...pl, paints: pl.paints?.map((x) => (x.id === l.id ? { ...x, ...patch } : x)) }))
      body = <>
        <Step label="Ancho" value={metros(l.width)} onMinus={() => ch({ width: Math.max(PAINT_WIDTH.min, l.width - 50) })} onPlus={() => ch({ width: Math.min(PAINT_WIDTH.max, l.width + 50) })} minusOff={l.width <= PAINT_WIDTH.min} />
        <button type="button" className={`obar__t${isDashed(l) ? ' is-on' : ''}`} title="Llena o punteada" onClick={() => ch(isDashed(l) ? { dash: undefined, gap: undefined } : DASH_DEFAULT)}>Punteada</button>
        {editBtn}
        <Btn title="Borrar" onClick={() => del((pl) => removeItem(pl, 'paint', l.id))}><Trash2 size={15} aria-hidden /></Btn>
      </>
      break
    }
    case 'symbol': case 'dim': {
      const sy = selection.kind === 'symbol' ? plan.symbols?.find((x) => x.id === selection.id) : null
      const dm = selection.kind === 'dim' ? plan.dims?.find((x) => x.id === selection.id) : null
      if (sy) box = { x: sy.x - 600, y: sy.y - 600, w: 1200, h: 1200 }
      else if (dm) box = { x: Math.min(dm.a.x, dm.b.x), y: Math.min(dm.a.y, dm.b.y), w: Math.abs(dm.b.x - dm.a.x), h: Math.abs(dm.b.y - dm.a.y) }
      else return null
      const kind = selection.kind, id = selection.id
      const figure = sy && isFigure(sy.kind)
      body = <>
        {figure && <Btn title="Girar 90°" onClick={() => commit((pl) => rotateFigure(pl, id))}><RotateCw size={15} aria-hidden /></Btn>}
        <Btn title="Borrar" onClick={() => del((pl) => removeItem(pl, kind, id))}><Trash2 size={15} aria-hidden /></Btn>
      </>
      break
    }
    case 'rack': {
      const r = layer?.racks.find((x) => x.id === selection.id)
      if (!r || !layer) return null
      const b = placementRect(r)
      box = { x: b.x, y: b.y, w: b.w, h: b.h }
      const base = freezeRacks(plan, layer.racks)
      // el cambio se aplica siempre: si el rack queda pisando algo o afuera, se ve en rojo con el motivo
      const tryEdit = (fn: (p: Plan) => Plan): Plan | null => fn(base)
      const more = tryEdit((p) => setRackModules(p, r.id, r.modules + 1)), less = r.modules > 1 ? tryEdit((p) => setRackModules(p, r.id, r.modules - 1)) : null
      const rot = tryEdit((p) => rotateRack(p, r.id)), pair = tryEdit((p) => setRackPair(p, r.id, !r.pair))
      const dup = duplicateWithin(base, r.id, layout.aisle, layer.size)
      // partir al medio: quedan dos racks que se editan por separado
      const cut = r.modules > 1 ? splitRack(base, r.id, Math.ceil(r.modules / 2), layer.size) : null
      // conectores: a pared (se ponen solos en los pórticos que dan a la pared) y entre racks (las dos filas del par), con la cantidad
      const s = layer.config ? cachedStructure(layer.config, r) : null
      let conn: ReactNode = null
      if (s && !s.shelving) {
        const wst = wallTieStatus(plan, r, s), wq = wallTieQty(plan, r, s), sq = spacerQty(r, s)
        const cm = (mm: number) => `${Math.round(mm / 10)} cm`
        const setConn = (patch: Partial<RackConnectors>) => commit(() => mapRacks(base, [r.id], (q) => patchConnectors(q, patch)))
        const behind = Number.isFinite(wst.gap) ? `la espalda queda a ${cm(Math.max(0, wst.gap))} de la pared y el conector llega hasta ${cm(wst.reach)}` : 'no hay pared detrás de este rack'
        const wallTitle = wst.on
          ? (wst.frames.length === wst.total && wst.total ? `Conector regulable a pared en los ${wst.total} pórticos: ${behind}. Destildá para sacarlos`
            : wst.frames.length ? `Conector regulable a pared en ${wst.frames.length} de ${wst.total} pórticos: los demás quedan a más de ${cm(wst.reach)} de la pared`
              : `Con conector a pared, pero ningún pórtico la tiene al alcance: ${behind}. Acercalo o usá "Pegar a la pared"`)
          : `Tildá y se le ponen solos los conectores a pared (uno por pórtico que da a la pared${r.pair ? ', en la fila de atrás' : ''}): ${behind}`
        const betweenTitle = r.pair
          ? (spacersOn(r) ? `Conectores entre las dos filas del par (${sq.auto} salen solos: dos por pórtico). Destildá para sacarlos` : 'Tildá para ponerle conectores entre las dos filas del par')
          : 'Es un rack simple: al tildar se hace doble (espalda con espalda) y lleva conectores entre sus dos filas'
        const qtyLabel = (what: string, q: { auto: number; qty: number }) => (q.qty === q.auto ? what : `${what} · solos ${q.auto}`)
        conn = <div className="obar__row obar__row--conn">
          <span className="obar__lbl">Conectores</span>
          <Chk label="a pared" title={wallTitle} checked={wst.on} onChange={(v) => setConn({ wall: v === !!s.accessories.wallTies ? undefined : v, wallQty: undefined })} />
          {wst.on && <Step label={qtyLabel('a pared', wq)} value={String(wq.qty)} minusOff={wq.qty <= 0}
            onMinus={() => setConn({ wallQty: wq.qty - 1 === wq.auto ? undefined : wq.qty - 1 })} onPlus={() => setConn({ wallQty: wq.qty + 1 === wq.auto ? undefined : wq.qty + 1 })} />}
          <Chk label="entre racks" title={betweenTitle} checked={spacersOn(r)}
            onChange={(v) => (r.pair ? setConn({ between: v ? undefined : false, betweenQty: undefined }) : pair && commit(() => mapRacks(pair, [r.id], (q) => patchConnectors(q, { between: undefined, betweenQty: undefined }))))} />
          {spacersOn(r) && <Step label={qtyLabel('entre racks', sq)} value={String(sq.qty)} minusOff={sq.qty <= 0}
            onMinus={() => setConn({ betweenQty: sq.qty - 1 === sq.auto ? undefined : sq.qty - 1 })} onPlus={() => setConn({ betweenQty: sq.qty + 1 === sq.auto ? undefined : sq.qty + 1 })} />}
          <span className="obar__sep" aria-hidden />
          <button type="button" className="obar__t" title={plan.outline.points.length >= 3 ? `Lo gira paralelo a la pared más cercana y lo deja con la espalda contra ella, a ${metros(layout.wallGap ?? 200)} (así los conectores a pared llegan)` : 'El plano no tiene paredes'} disabled={plan.outline.points.length < 3}
            onClick={() => commit(() => snapRackToWall(base, r.id, layout.wallGap ?? 200, layer.size))}><Magnet size={14} aria-hidden /> Pegar a la pared</button>
        </div>
      }
      body = <div className="obar__rows">
        <div className="obar__row">
          <Btn title="Girar 90°" onClick={() => rot && commit(() => rot)} disabled={!rot}><RotateCw size={15} aria-hidden /></Btn>
          <Step label="Módulos" value={String(r.modules)} onMinus={() => less && commit(() => less)} onPlus={() => more && commit(() => more)} minusOff={!less} plusOff={!more} />
          <button type="button" className="obar__t" onClick={() => pair && commit(() => pair)} disabled={!pair}>{r.pair ? 'Hacer simple' : 'Hacer doble'}</button>
          <Btn title="Duplicar al lado" onClick={() => { if (dup) { commit(() => dup.plan); select({ kind: 'rack', id: dup.id }) } }} disabled={!dup}><Copy size={15} aria-hidden /></Btn>
          <Btn title={r.modules > 1 ? 'Partir en dos (al medio)' : 'Tiene un solo módulo: no se puede partir'} onClick={() => { if (cut) { commit(() => cut.plan); select(rackSelection(cut.ids)) } }} disabled={!cut}><Scissors size={15} aria-hidden /></Btn>
          <Btn title="Borrar" onClick={() => del(() => removeRacks(base, [r.id]))}><Trash2 size={15} aria-hidden /></Btn>
          <span className="obar__v obar__v--info">{metros(fitPlacement(r, layer.size).length)}</span>
          <span className="obar__sep" aria-hidden />
          {copyBtn([r])}
          {isoBtn([r.id])}
          {editBtn}
        </div>
        {conn}
      </div>
      break
    }
    case 'racks': {
      const ids = new Set(selectedRackIds(selection))
      const rs = layer?.racks.filter((x) => ids.has(x.id)) ?? []
      if (!rs.length || !layer) return null
      const bs = rs.map(placementRect)
      const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y))
      box = { x: x0, y: y0, w: Math.max(...bs.map((b) => b.x + b.w)) - x0, h: Math.max(...bs.map((b) => b.y + b.h)) - y0 }
      // a todos los elegidos, cada uno sólo si entra donde queda
      const base = freezeRacks(plan, layer.racks)
      const each = (fn: (p: Plan, id: string) => Plan) => {
        let p = base
        for (const id of ids) p = fn(p, id)
        commit(() => p)
      }
      const allPair = rs.every((r) => r.pair)
      // unir: sólo si están en la misma fila, uno a continuación del otro
      const joined = joinRacks(base, [...ids], layer.size)
      // alinear: todos con el borde izquierdo (o de arriba) del primero
      const align = (axis: 'x' | 'y') => {
        const v = Math.min(...bs.map((b) => b[axis]))
        commit(() => mapRacks(base, [...ids], (r) => ({ ...r, [axis]: v })))
      }
      // conectores de todos los elegidos: a pared y entre racks (los simples se hacen dobles)
      const allWall = layer.config ? rs.every((r) => wallTiesOn(r, cachedStructure(layer.config!, r))) : false
      const allBetween = rs.every(spacersOn)
      const connAll = layer.config && <div className="obar__row obar__row--conn">
        <span className="obar__lbl">Conectores</span>
        <Chk label="a pared" title={allWall ? 'Todos con conector a pared (en los pórticos que dan a la pared). Destildá para sacárselos a todos' : 'Tildá y a todos se les ponen solos los conectores a pared, en los pórticos que dan a la pared'} checked={allWall}
          onChange={(v) => commit(() => mapRacks(base, [...ids], (q) => patchConnectors(q, { wall: v === !!cachedStructure(layer.config!, q).accessories.wallTies ? undefined : v, wallQty: undefined })))} />
        <Chk label="entre racks" title={allBetween ? 'Todos con conectores entre las dos filas del par. Destildá para sacárselos' : 'Tildá: los dobles llevan conectores entre sus dos filas (los simples se hacen dobles)'} checked={allBetween}
          onChange={(v) => each((p, id) => { const r = p.racks?.find((x) => x.id === id); if (!r) return p; const p2 = v && !r.pair ? setRackPair(p, id, true) : p; return mapRacks(p2, [id], (q) => patchConnectors(q, { between: v ? undefined : false, betweenQty: undefined })) })} />
        <span className="obar__sep" aria-hidden />
        <button type="button" className="obar__t" title={`Cada uno se gira paralelo a su pared más cercana y queda con la espalda contra ella, a ${metros(layout.wallGap ?? 200)}`} disabled={plan.outline.points.length < 3}
          onClick={() => each((p, id) => snapRackToWall(p, id, layout.wallGap ?? 200, layer.size))}><Magnet size={14} aria-hidden /> Pegar a la pared</button>
      </div>
      body = <div className="obar__rows"><div className="obar__row">
        <span className="obar__v obar__v--info">{rs.length} racks</span>
        <Btn title="Girar cada uno" onClick={() => each((p, id) => rotateRack(p, id))}><RotateCw size={15} aria-hidden /></Btn>
        <Step label="Módulos" value="±1" onMinus={() => each((p, id) => { const r = p.racks?.find((x) => x.id === id); return r && r.modules > 1 ? setRackModules(p, id, r.modules - 1) : p })}
          onPlus={() => each((p, id) => { const r = p.racks?.find((x) => x.id === id); return r ? setRackModules(p, id, r.modules + 1) : p })} />
        <button type="button" className="obar__t" onClick={() => each((p, id) => setRackPair(p, id, !allPair))}>{allPair ? 'Todos simples' : 'Todos dobles'}</button>
        <Btn title="Alinear a la izquierda" onClick={() => align('x')}><AlignStartVertical size={15} aria-hidden /></Btn>
        <Btn title="Alinear arriba" onClick={() => align('y')}><AlignStartHorizontal size={15} aria-hidden /></Btn>
        <Btn title={joined ? 'Unir en un solo rack' : 'Para unirlos tienen que estar en la misma fila, uno al lado del otro, y ser iguales'} onClick={() => { if (joined) { commit(() => joined.plan); select({ kind: 'rack', id: joined.id }) } }} disabled={!joined}><Combine size={15} aria-hidden /></Btn>
        <Btn title={`Borrar los ${rs.length}`} onClick={() => del(() => removeRacks(base, [...ids]))}><Trash2 size={15} aria-hidden /></Btn>
        <span className="obar__sep" aria-hidden />
        {copyBtn(rs)}
        {isoBtn([...ids])}
        {editBtn}
      </div>{connAll}</div>
      break
    }
    case 'many': {
      // varias cosas de distinto tipo (elegidas con Ctrl o Shift): borrarlas, o quedarse con los racks
      const racks = layer?.racks ?? []
      box = itemsBounds(plan, selection.items, racks)
      const rackItems = selection.items.filter((i) => i.kind === 'rack')
      body = <>
        <span className="obar__v obar__v--info">{describeItems(selection.items)}</span>
        {rackItems.length > 0 && rackItems.length < selection.items.length && (
          <button type="button" className="obar__t" title="Dejar elegidos sólo los racks" onClick={() => select(selectionOf(rackItems))}>Sólo los racks</button>
        )}
        <Btn title="Borrar todo lo elegido" onClick={() => del((p) => removeItems(p, selection.items, racks))}><Trash2 size={15} aria-hidden /></Btn>
        <span className="obar__sep" aria-hidden />
        {editBtn}
      </>
      break
    }
    case 'edge': case 'vertex': {
      // tocando una pared o una esquina: el depósito entero
      const pts = plan.outline.points
      if (pts.length < 3) return null
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
      box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
      const vertex = selection.kind === 'vertex' ? selection.index : -1
      body = <>
        <span className="obar__v obar__v--info">Depósito</span>
        <Btn title="Girar el depósito 90° (con todo lo de adentro)" onClick={() => { commit(rotatePlan); select(null); setTimeout(onFit, 30) }}><RotateCw size={15} aria-hidden /></Btn>
        <Step label="Largo" value={metros(box.w)} onMinus={() => commit((p) => setTotal(p, 'x', box!.w - 1000))} onPlus={() => commit((p) => setTotal(p, 'x', box!.w + 1000))} />
        <Step label="Ancho" value={metros(box.h)} onMinus={() => commit((p) => setTotal(p, 'y', box!.h - 1000))} onPlus={() => commit((p) => setTotal(p, 'y', box!.h + 1000))} />
        {vertex >= 0 && pts.length > 3 && <Btn title="Quitar esta esquina" onClick={() => del((p) => removeVertex(p, vertex))}><Trash2 size={15} aria-hidden /></Btn>}
      </>
      break
    }
    default: return null
  }
  if (!box) return null
  // arriba del objeto (o abajo si no hay lugar), sin salirse del plano
  const sx = ((box.x + box.w / 2 - vb.x) / vb.w) * size.w
  const top = ((box.y - vb.y) / vb.h) * size.h, bottom = ((box.y + box.h - vb.y) / vb.h) * size.h
  const y = top > 70 ? top - 14 : Math.min(size.h - 60, bottom + 14)
  // media barra (las de racks son más largas), para que no se salga por los costados
  // (sin meterse abajo de un panel suelto a la derecha)
  const free = size.w >= 820 ? Math.max(size.w / 2, size.w - reserveRight) : size.w
  const half = Math.min(free / 2, selection.kind === 'rack' || selection.kind === 'racks' ? 380 : selection.kind === 'many' ? 260 : 170)
  // y si el usuario la corrió, corrida (sin que se vaya del plano)
  const left = Math.max(half, Math.min(free - half, sx)) + (off?.x ?? 0), topPx = Math.max(8, y) + (off?.y ?? 0)
  const below = top <= 70
  return (
    <div className={`obar${below ? ' obar--below' : ''}${off ? ' obar--moved' : ''}`} role="toolbar" aria-label="Acciones sobre lo elegido"
      style={{ left: Math.max(60, Math.min(size.w - 60, left)), top: Math.max(below ? 8 : 48, Math.min(size.h - (below ? 48 : 8), topPx)) }}
      onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" className="obar__grip" onPointerDown={grab} onDoubleClick={() => useBarOffset.getState().set(null)}
        title={off ? 'Arrastrá para mover la barra · doble clic la devuelve arriba de lo elegido' : 'Arrastrá para mover la barra a donde quieras'} aria-label="Mover la barra">
        <GripVertical size={14} aria-hidden />
      </button>
      {body}
    </div>
  )
}
