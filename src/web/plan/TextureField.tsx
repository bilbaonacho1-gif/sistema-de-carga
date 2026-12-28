/** Elegir la textura de las paredes o del piso: las que vienen hechas, las que subieron todos, o subir una. */
import { ImagePlus, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { isBuiltIn, surfaceTexture, TEXTURES, TEXTURE_SIZE, type SurfaceKind, type SurfaceTexture } from '../../shared/plan/surfaces'
import { NumberStepper, Switch } from '../components/fields'
import { Button } from '../components/ui'
import { builtInThumb, readUpload, textureBridge, type SharedTexture } from './textures'

/** La lista es una sola para las paredes y el piso (lo que se sube en uno aparece en el otro). */
let shared: SharedTexture[] = []
const listeners = new Set<() => void>()
const setShared = (l: SharedTexture[]) => { shared = l; listeners.forEach((f) => f()) }
let loading: Promise<void> | null = null
const load = () => (loading ??= (textureBridge.source?.list() ?? Promise.resolve([])).then(setShared).catch(() => { /* quedan las que ya estaban */ }).finally(() => { loading = null }))

export function TextureField({ on, label, value, onChange }: { on: SurfaceKind; label: string; value?: SurfaceTexture; onChange(t: SurfaceTexture | undefined): void }) {
  const [, tick] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState(''), [asking, setAsking] = useState(false)
  const file = useRef<HTMLInputElement>(null), apply = useRef(onChange)
  useEffect(() => { apply.current = onChange })
  useEffect(() => {
    const f = () => tick((n) => n + 1)
    listeners.add(f); void load()
    return () => { listeners.delete(f) }
  }, [])
  const t = surfaceTexture(value), source = textureBridge.source, editable = !!source?.canEdit()
  const mine = t && !isBuiltIn(t.id) ? shared.find((x) => x.id === t.id) : undefined
  const pick = (id: string, size: number) => { setAsking(false); if (t?.id !== id) onChange({ id, size }) }
  const run = async (job: () => Promise<void>) => {
    setBusy(true); setError('')
    try { await job() } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo hacer.') } finally { setBusy(false) }
  }
  const upload = (f: File) => run(async () => {
    const up = await readUpload(f), id = await source!.save(up.name, up.image, up.thumb)
    setShared([{ id, name: up.name, thumb: up.thumb, owner: null }, ...shared])
    apply.current({ id, size: TEXTURE_SIZE.upload })
  })
  const tile = (id: string, name: string, src: string, size: number) => (
    <button key={id} type="button" role="radio" aria-checked={t?.id === id} className={`tex-pick__b${t?.id === id ? ' is-on' : ''}`} title={name} onClick={() => pick(id, size)}>
      <img src={src} alt="" /><span>{name}</span>
    </button>
  )
  return (
    <div className="field">
      <span className="field__label">{label}</span>
      <div className="tex-pick" role="radiogroup" aria-label={label}>
        <button type="button" role="radio" aria-checked={!t} className={`tex-pick__b${!t ? ' is-on' : ''}`} onClick={() => { setAsking(false); if (t) onChange(undefined) }}><i aria-hidden /><span>Lisa</span></button>
        {TEXTURES.filter((x) => x.on === on).map((x) => tile(x.id, x.name, builtInThumb(x.id), x.size))}
        {shared.map((x) => tile(x.id, x.name, x.thumb, TEXTURE_SIZE.upload))}
        {editable && (
          <button type="button" className="tex-pick__b tex-pick__b--add" disabled={busy} onClick={() => file.current?.click()}>
            {busy ? <Loader2 size={20} className="tex-spin" aria-hidden /> : <ImagePlus size={20} aria-hidden />}<span>{busy ? 'Un momento…' : 'Subir imagen'}</span>
          </button>
        )}
      </div>
      <input ref={file} type="file" accept="image/*" hidden aria-label={`${label}: subir imagen`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f) }} />
      {error && <p className="note note--amber" role="alert">{error}</p>}
      {t && (
        <div className="tex-more">
          <NumberStepper label="Ancho real del dibujo" meters value={t.size} min={TEXTURE_SIZE.min} max={TEXTURE_SIZE.max} step={100} typedStep={10} onChange={(size) => onChange({ ...t, size })}
            hint="Cuánto mide la imagen en la realidad. Más chico, se repite más veces." />
          <Switch label="Girar 90°" checked={!!t.turn} onChange={(turn) => onChange({ ...t, turn })} />
          {!isBuiltIn(t.id) && <Switch label="Disimular las uniones (para fotos, no para logos)" checked={!!t.mirror} onChange={(mirror) => onChange({ ...t, mirror })} />}
          {mine && editable && (asking
            ? <div className="tex-ask"><span>«{mine.name}» deja de aparecer para todos. Los proyectos que ya la usan la siguen mostrando.</span>
                <Button size="sm" disabled={busy} onClick={() => void run(async () => { await source!.hide(mine.id); setShared(shared.filter((x) => x.id !== mine.id)); setAsking(false) })}>Sacarla</Button>
                <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Dejarla</Button></div>
            : <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>Sacar de la lista de todos</Button>)}
        </div>
      )}
    </div>
  )
}
