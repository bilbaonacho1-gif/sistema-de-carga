/**
 * Lo que se ve en la pantalla del celular (o la tablet) para manejar el 3D con el dedo:
 *  - el joystick de la vista a pie: se arrastra la perilla y se camina hacia ahí (adelante, atrás y de costado),
 *    mientras el otro dedo mira;
 *  - la ayuda corta que aparece al abrir el 3D, con los gestos; se va sola y deja de salir después de verla unas veces.
 */
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronsDown, ChevronsUp } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

export type PadKey = 'forward' | 'back' | 'turnLeft' | 'turnRight' | 'up' | 'down'
const PAD: { k: PadKey; label: string; icon: ReactNode }[] = [
  { k: 'forward', label: 'Adelante', icon: <ArrowUp size={24} aria-hidden /> },
  { k: 'turnLeft', label: 'Girar a la izquierda', icon: <ArrowLeft size={24} aria-hidden /> },
  { k: 'back', label: 'Atrás', icon: <ArrowDown size={24} aria-hidden /> },
  { k: 'turnRight', label: 'Girar a la derecha', icon: <ArrowRight size={24} aria-hidden /> },
  { k: 'up', label: 'Subir', icon: <ChevronsUp size={24} aria-hidden /> },
  { k: 'down', label: 'Bajar', icon: <ChevronsDown size={24} aria-hidden /> },
]

/**
 * Flechitas para moverse por el 3D con el dedo (celular o tablet): mientras se mantiene apretada una,
 * la cámara avanza, retrocede, gira o sube; al soltar, para. `hold(k, true/false)` es lo que hace
 * cada botón; va junto a los gestos (un dedo gira, dos acercan), no en lugar de ellos.
 */
export function TouchPad({ hold, label = 'Moverse por el 3D' }: { hold: (k: PadKey, on: boolean) => void; label?: string }) {
  const on = useRef<PadKey | null>(null)
  const stop = () => { if (on.current) hold(on.current, false); on.current = null }
  useEffect(() => stop, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="touch-pad" role="group" aria-label={label}>
      {PAD.map(({ k, label, icon }) => (
        <button key={k} type="button" className={`touch-pad__${k}`} aria-label={label} title={label}
          onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); stop(); on.current = k; hold(k, true) }}
          onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop} onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { hold(k, true); window.setTimeout(() => hold(k, false), 220) } }}>
          {icon}
        </button>
      ))}
    </div>
  )
}

/** Joystick: `onMove(x, y)` con cada eje entre -1 y 1 (x a la derecha, y hacia arriba), muchas veces por segundo mientras se lo tiene agarrado. */
export function Joystick({ onMove, label = 'Caminar', radius = 42 }: { onMove: (x: number, y: number, dt: number) => void; label?: string; radius?: number }) {
  const knob = useRef<HTMLDivElement>(null)
  const vec = useRef({ x: 0, y: 0 })
  const raf = useRef(0)
  const id = useRef<number | null>(null)
  const stop = () => {
    cancelAnimationFrame(raf.current); raf.current = 0; id.current = null
    vec.current = { x: 0, y: 0 }
    if (knob.current) { knob.current.style.transform = 'translate(0px, 0px)'; knob.current.classList.remove('is-on') }
  }
  const aim = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2)
    const l = Math.hypot(dx, dy)
    if (l > radius) { dx *= radius / l; dy *= radius / l }
    vec.current = { x: dx / radius, y: -dy / radius }
    if (knob.current) knob.current.style.transform = `translate(${dx}px, ${dy}px)`
  }
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    if (id.current !== null) return
    id.current = e.pointerId
    e.currentTarget.setPointerCapture(e.pointerId)
    knob.current?.classList.add('is-on')
    aim(e)
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now
      const v = vec.current
      if (v.x || v.y) onMove(v.x, v.y, dt)
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }
  const move = (e: React.PointerEvent<HTMLDivElement>) => { if (e.pointerId === id.current) aim(e) }
  const up = (e: React.PointerEvent<HTMLDivElement>) => { if (e.pointerId === id.current) stop() }
  useEffect(() => stop, [])
  return (
    <div className="stick" role="application" aria-label={label} title={label}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onContextMenu={(e) => e.preventDefault()}>
      <div className="stick__knob" ref={knob} />
    </div>
  )
}

/**
 * Ayuda corta con los gestos, arriba del 3D. Se va sola a los segundos (o tocándola) y, después de
 * verla tres veces, no sale más; `id` distingue cada vista.
 */
export function TouchCoach({ id, children }: { id: string; children: ReactNode }) {
  const key = `sdc-gestos-${id}`
  const [show, setShow] = useState(() => {
    try { const n = Number(localStorage.getItem(key) ?? 0); if (n >= 3) return false; localStorage.setItem(key, String(n + 1)) } catch { /* sin memoria */ }
    return true
  })
  useEffect(() => {
    if (!show) return
    const t = window.setTimeout(() => setShow(false), 7000)
    return () => window.clearTimeout(t)
  }, [show])
  if (!show) return null
  return <button type="button" className="coach" onClick={() => setShow(false)}>{children}</button>
}
