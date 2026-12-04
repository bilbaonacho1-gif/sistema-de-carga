/**
 * Lo que se ve en la pantalla del celular (o la tablet) para manejar el 3D con el dedo:
 *  - el joystick de la vista a pie: se arrastra la perilla y se camina hacia ahí (adelante, atrás y de costado),
 *    mientras el otro dedo mira;
 *  - la ayuda corta que aparece al abrir el 3D, con los gestos; se va sola y deja de salir después de verla unas veces.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'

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
