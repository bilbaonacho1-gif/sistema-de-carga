/** ELEGIR UN COLOR: las muestras de cada cosa y, al final, "Otro", que abre la paleta para poner cualquiera. */
import { useEffect, useRef } from 'react'

export interface ColorOption { id: string; name: string; hex: string }

/**
 * `value` es el color puesto (#rrggbb); vacío, ninguno. Uno cualquiera se aplica al cerrar la paleta (el
 * `change` del navegador, no el `input` de React): así queda un solo paso para deshacer.
 */
export function Colors({ label, colors, value, onChange, named = false }: { label: string; colors: ColorOption[]; value?: string; onChange(hex: string): void; /** Con el nombre al lado de cada muestra. */ named?: boolean }) {
  const v = value?.toLowerCase() ?? '', input = useRef<HTMLInputElement>(null), apply = useRef(onChange)
  const own = !!v && !colors.some((c) => c.hex === v), shown = v || colors[0].hex
  useEffect(() => { apply.current = onChange })
  useEffect(() => {
    const el = input.current
    if (!el) return
    const done = () => apply.current(el.value)
    el.addEventListener('change', done)
    return () => el.removeEventListener('change', done)
  }, [])
  // (el color puesto se pasa a mano: con `key` la paleta se volvería a crear y perdería el `change`)
  useEffect(() => { if (input.current) input.current.value = shown }, [shown])
  return (
    <div className="field">
      <span className="field__label">{label}</span>
      <div className="swatches" role="radiogroup" aria-label={label}>
        {colors.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={v === c.hex} className={`swatch${named ? '' : ' swatch--dot'}${v === c.hex ? ' is-on' : ''}`} title={c.name} aria-label={c.name} onClick={() => onChange(c.hex)}>
            <i style={{ background: c.hex }} aria-hidden />{named && <span>{c.name}</span>}
          </button>
        ))}
        <label className={`swatch swatch--any${own ? ' is-on' : ''}`} title="Otro color: el que quieras">
          <input ref={input} type="color" aria-label={`${label}: otro color`} />Otro
        </label>
      </div>
    </div>
  )
}

/** Lo mismo, cuando el primer color es "como viene": ese no se guarda. */
export function SurfaceColor({ colors, value, onChange, ...rest }: { label: string; colors: ColorOption[]; value?: string; onChange(hex: string | undefined): void }) {
  return <Colors {...rest} colors={colors} value={value ?? colors[0].hex} onChange={(hex) => onChange(hex === colors[0].hex ? undefined : hex)} />
}
