/** Los controles del cartel de peso que se usan en dos lados: en "Pallet y carga" y en la tarjeta del pallet elegido. */
import { useEffect, useRef, useState } from 'react'
import { cardTitle, DEFAULT_LOAD_CARD, LOAD_CARD_SCALE, sanitizeLoadCard, type LoadCardStyle } from '../../../shared/rack/types'
import { palletKey } from '../../../shared/rack/load'
import { NumberStepper } from '../../components/fields'
import { Field, Segmented } from '../../components/ui'
import { setPalletOwn } from './boxEdit'
import { useDesigner } from './designerStore'

type Pallet = { plane: number; slot: number }

/** Cambia el cartel: el de todos, o el de un pallet solo si ese pallet tiene uno propio. */
export function patchCard(patch: Partial<LoadCardStyle>, pallet?: Pallet) {
  const st = useDesigner.getState()
  const own = pallet && st.config.palletLoads?.[palletKey(pallet.plane, pallet.slot)]?.card
  if (pallet && own) { setPalletOwn(pallet.plane, pallet.slot, { card: sanitizeLoadCard({ ...own, ...patch }, true) }); return }
  st.updateAccessories({ loadCard: sanitizeLoadCard({ ...(st.config.accessories?.loadCard ?? {}), ...patch }) })
}

/** Cómo es el cartel ahora: el de todos, con lo propio de ese pallet encima. */
function useCard(pallet?: Pallet) {
  const config = useDesigner((s) => s.config)
  const own = pallet ? config.palletLoads?.[palletKey(pallet.plane, pallet.slot)]?.card : undefined
  return { own, st: { ...DEFAULT_LOAD_CARD, title: cardTitle(config.shelving), ...(config.accessories?.loadCard ?? {}), ...(own ?? {}) }, base: cardTitle(config.shelving) }
}

/** Qué dice, de qué tamaño y dónde va. */
export function CardBasics({ pallet }: { pallet?: Pallet }) {
  const { st, base } = useCard(pallet)
  // (lo escrito se guarda aparte: al guardarlo se le sacan los espacios de las puntas y no dejaba escribir dos palabras)
  const [text, setText] = useState(st.title)
  useEffect(() => setText((t) => (t.trim() === st.title ? t : st.title)), [st.title])
  // el 3D se redibuja al dejar de escribir, no con cada letra
  const wait = useRef<{ id: number; save(): void } | null>(null)
  const flush = () => { const w = wait.current; if (!w) return; wait.current = null; window.clearTimeout(w.id); w.save() }
  useEffect(() => flush, [])
  const write = (v: string) => {
    setText(v)
    if (wait.current) window.clearTimeout(wait.current.id)
    wait.current = { id: window.setTimeout(flush, 350), save: () => patchCard({ title: v }, pallet) }
  }
  const near = (v: number) => (v <= 0.25 ? 0 : v >= 0.75 ? 1 : 0.5)
  return <>
    <Field label="Qué dice arriba del número" hint="Vacío: sin título.">{(id) => (
      <input id={id} className="input" type="text" value={text} maxLength={40} placeholder={base} onChange={(e) => write(e.target.value)} onBlur={flush} />
    )}</Field>
    <NumberStepper label="Tamaño del cartel" unit="%" value={Math.round(st.scale * 100)} min={LOAD_CARD_SCALE.min * 100} max={LOAD_CARD_SCALE.max * 100} step={10} typedStep={1} onChange={(v) => patchCard({ scale: v / 100 }, pallet)} hint="100 % es el de siempre. No se pasa de la cara de la carga." />
    <Field label="Dónde va" hint="Tocá una punta, un borde o el centro.">{() => (
      <div className="card-spots" role="group" aria-label="Dónde va el cartel">
        {([[1, 'Arriba'], [0.5, 'Al medio'], [0, 'Abajo']] as const).map(([y, row]) => ([[0, 'izquierda'], [0.5, 'centro'], [1, 'derecha']] as const).map(([x, col]) => {
          const on = near(st.x) === x && near(st.y) === y
          return <button key={`${x}-${y}`} type="button" className={`card-spot${on ? ' is-on' : ''}`} aria-pressed={on} aria-label={`${row}, ${col}`} title={`${row}, ${col}`} onClick={() => patchCard({ x, y }, pallet)}><span aria-hidden /></button>
        }))}
      </div>
    )}</Field>
  </>
}

/** El cartel del pallet elegido en el 3D: cuál se cambia (todos o éste solo) y lo principal. */
export function PickedCard({ plane, slot, shelf }: Pallet & { /** Es un estante, no un pallet. */ shelf?: boolean }) {
  const { own, st } = useCard({ plane, slot })
  const choose = (v: 'todos' | 'este') => {
    if (v === 'todos') setPalletOwn(plane, slot, { card: undefined })
    // (arranca igual que el de todos: sólo cambia lo que se toque desde ahora)
    else if (!own) setPalletOwn(plane, slot, { card: { x: st.x, y: st.y, scale: st.scale, title: st.title } })
  }
  return (
    <div className="picked-card">
      <h3 className="section-label">Cartel</h3>
      <p className="muted small"><b>Arrastralo en el 3D</b> para moverlo. Del punto rojo de la esquina se agranda o se achica.</p>
      <Field label="¿Cuál cambiás?">{() => (
        <Segmented label="Qué cartel se cambia" value={own ? 'este' : 'todos'} onChange={choose} options={[{ value: 'todos', label: 'Todos' }, { value: 'este', label: shelf ? 'Sólo el de este estante' : 'Sólo el de este pallet' }]} />
      )}</Field>
      <CardBasics key={own ? 'este' : 'todos'} pallet={{ plane, slot }} />
    </div>
  )
}
