/**
 * ESTANTERÍA METÁLICA: lo que se elige del cuerpo. El frente y el fondo del estante, los kilos (con el
 * estante de la tabla publicada que corresponde), qué cierra los costados y la parte de atrás, y el pasillo.
 */
import { SHELF_DEPTHS, SHELVING, pickShelf, shelfAisle, shelvesFor } from '../../../shared/rack/shelving'
import { loadOf, shapeOf } from '../../../shared/rack/load'
import { DESIGN_RULES } from '../../../shared/rack/technicalSpecs'
import type { Shelving } from '../../../shared/rack/types'
import { metros } from '../../../shared/units'
import { NumberStepper } from '../../components/fields'
import { Field, Segmented } from '../../components/ui'
import { fmt } from '../../lib/format'
import { useDesigner } from './designerStore'

const KG = DESIGN_RULES.limits.palletWeight

export function ShelvingFields() {
  const { config, update } = useDesigner()
  const v = config.shelving!, W = SHELVING.width, aisle = shelfAisle(v)
  const set = (patch: Partial<Shelving>) => {
    const next = { ...v, ...patch }
    for (const k of Object.keys(next) as (keyof Shelving)[]) if (next[k] === undefined) delete next[k]
    update({ shelving: next })
  }
  const table = shelvesFor(config.width, config.depth), pick = pickShelf(config.width, config.depth, config.palletWeight)
  // con cajas o rollos, el peso sale de lo que se apila
  const byLoad = shapeOf(loadOf(config), true) !== 'block'
  return (
    <div className="fk">
      <Field label="Fondo del estante" hint={SHELF_DEPTHS.includes(config.depth) ? undefined : <span className="late">No es de los publicados: va a medida.</span>}>{() => (
        <Segmented label="Fondo del estante" value={String(config.depth)} onChange={(d) => update({ depth: Number(d) })}
          options={SHELF_DEPTHS.map((d) => ({ value: String(d), label: metros(d) }))} />
      )}</Field>
      <div className="own-fields">
        <NumberStepper label="Otro fondo" meters value={config.depth} min={SHELVING.depth.min} max={SHELVING.depth.max} step={50} typedStep={10} onChange={(depth) => update({ depth })} />
        <NumberStepper label="Frente del estante" meters value={config.width} min={W.min} max={W.max} step={50} typedStep={10} onChange={(width) => update({ width })}
          hint={config.width === W.std ? 'El publicado' : <button type="button" className="link-btn" onClick={() => update({ width: W.std })}>Poner {metros(W.std)}</button>} />
      </div>
      {table.length > 0 && !byLoad && (
        <Field label="Cuánto aguanta cada estante">{() => (
          <Segmented label="Cuánto aguanta cada estante" value={String(config.palletWeight)} onChange={(k) => update({ palletWeight: Number(k) })}
            options={table.map((t) => ({ value: String(t.kg), label: `${t.kg} kg` }))} />
        )}</Field>
      )}
      {byLoad
        ? <p className="muted small">Cada estante lleva {fmt(config.palletWeight)} kg: sale de lo que apilás en «La carga».</p>
        : <NumberStepper label="Carga por estante" unit="kg" value={config.palletWeight} min={KG.min} max={KG.max} step={10} typedStep={1} onChange={(palletWeight) => update({ palletWeight })} />}
      {pick.model
        ? <p className="muted small">{pick.ok
          ? <>Va el estante <strong>{pick.model.code}</strong> ({pick.model.line === 'Pesada' ? 'línea pesada' : 'línea standard'}): aguanta hasta {fmt(pick.capacity)} kg repartidos.</>
          : <span className="late">De {metros(config.depth)} de fondo, el más fuerte publicado aguanta {fmt(pick.capacity)} kg.</span>}</p>
        : <p className="muted small"><span className="late">Esa medida no está en la tabla publicada:</span> va a medida y la carga la tiene que confirmar Sistemas de Carga.</p>}
      <Field label="Los costados">{() => (
        <Segmented label="Los costados" value={v.sides ?? 'cruz'} onChange={(k) => set({ sides: k === 'cruz' ? undefined : k })}
          options={[{ value: 'cruz', label: 'Cruz' }, { value: 'ends', label: 'Chapa en las puntas' }, { value: 'all', label: 'Chapa en todos' }, { value: 'open', label: 'Nada' }]} />
      )}</Field>
      <Field label="La parte de atrás" hint={v.back === undefined ? `Una cruz cada ${SHELVING.backCrossEvery} cuerpos.` : undefined}>{() => (
        <Segmented label="La parte de atrás" value={v.back ?? 'cruz'} onChange={(k) => set({ back: k === 'cruz' ? undefined : k })}
          options={[{ value: 'cruz', label: 'Cruz' }, { value: 'sheet', label: 'Chapa' }, { value: 'open', label: 'Nada' }]} />
      )}</Field>
      <NumberStepper label="Pasillo entre estanterías" meters value={aisle} min={SHELVING.aisle.min} max={SHELVING.aisle.max} step={100} typedStep={10}
        onChange={(a) => set({ aisle: a === SHELVING.aisle.auto ? undefined : a })} hint={aisle < 800 ? <span className="late">Angosto: una persona pasa justa.</span> : 'Se usa cuando se llena solo. Es para pasar caminando.'} />
    </div>
  )
}
