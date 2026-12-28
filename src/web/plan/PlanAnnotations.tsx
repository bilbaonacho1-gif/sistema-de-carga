/**
 * ANOTACIONES DEL PLANO: textos sueltos, símbolos (matafuegos, salidas, baños…) y cotas puestas a
 * mano. Se dibujan en el plano (SVG en mm) y se tocan para elegirlas y arrastrarlas.
 */
import { stairSteps } from '../../shared/plan/edit'
import { inkOf } from '../../shared/plan/tints'
import { Ambulance, BatteryCharging, Droplets, FireExtinguisher, Forklift, LogOut, PackageSearch, Toilet, Truck, Zap, type LucideIcon, PersonStanding, createLucideIcon } from 'lucide-react'
import { fontCss, type PlanDim, type PlanObject, type PlanSymbol, type PlanText, type SymbolKind , isFigure } from '../../shared/plan/types'
import { metros } from '../../shared/units'

/** Ícono propio del apilador (mástil alto, timón y horquillas), para no confundirlo con el autoelevador. */
export const StackerIcon = createLucideIcon('Apilador', [
  ['path', { d: 'M10 3v17', key: 'a' }], ['path', { d: 'M13 3v9', key: 'b' }], ['path', { d: 'M10 3h3', key: 'c' }],
  ['path', { d: 'M13 12h4a2 2 0 0 1 2 2v6H2', key: 'd' }], ['path', { d: 'M10 14H2', key: 'e' }], ['path', { d: 'M18 12l3-6h-2', key: 'f' }],
])

export const SYMBOLS: Record<SymbolKind, { label: string; icon: LucideIcon; color: string }> = {
  matafuego: { label: 'Matafuego', icon: FireExtinguisher, color: '#d0202f' },
  hidrante: { label: 'Hidrante', icon: Droplets, color: '#d0202f' },
  salida: { label: 'Salida de emergencia', icon: LogOut, color: '#14823a' },
  botiquin: { label: 'Primeros auxilios', icon: Ambulance, color: '#14823a' },
  banio: { label: 'Baño', icon: Toilet, color: '#2f6fb8' },
  tablero: { label: 'Tablero eléctrico', icon: Zap, color: '#c98a00' },
  cargador: { label: 'Carga de autoelevadores', icon: BatteryCharging, color: '#7a3fb8' },
  autoelevador: { label: 'Autoelevador', icon: Forklift, color: '#e07b1f' },
  apilador: { label: 'Apilador eléctrico', icon: StackerIcon, color: '#c2281a' },
  picking: { label: 'Puesto de picking', icon: PackageSearch, color: '#0f8a8a' },
  anden: { label: 'Dársena / andén', icon: Truck, color: '#7a5230' },
  persona: { label: 'Persona (para ver la escala)', icon: PersonStanding, color: '#2f6fb8' },
}
export const SYMBOL_KINDS = Object.keys(SYMBOLS) as SymbolKind[]

/** Tamaño real de un símbolo en el plano (mm): 1,2 m, pero nunca menos de 26 px en pantalla. */
export const symbolSize = (px: (n: number) => number) => Math.max(1200, px(26))

/** Geometría de una cota: extremos corridos, el texto y su ángulo. */
export function dimGeometry(d: PlanDim) {
  const L = Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) || 1
  const nx = -(d.b.y - d.a.y) / L, ny = (d.b.x - d.a.x) / L
  const A = { x: d.a.x + nx * d.offset, y: d.a.y + ny * d.offset }, B = { x: d.b.x + nx * d.offset, y: d.b.y + ny * d.offset }
  let ang = (Math.atan2(d.b.y - d.a.y, d.b.x - d.a.x) * 180) / Math.PI
  if (ang > 90) ang -= 180
  if (ang < -90) ang += 180
  return { L, nx, ny, A, B, ang, mid: { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 } }
}

const DIM = '#1f5f8b', RED = '#be1e30'

interface Props {
  texts: PlanText[]
  symbols: PlanSymbol[]
  dims: PlanDim[]
  /** Objetos propios puestos en el depósito. */
  objects?: PlanObject[]
  px: (n: number) => number
  selectedId?: string
  /** Con varias cosas elegidas a la vez: los ids de todas. */
  pickedIds?: Set<string>
  showTexts: boolean
  showSymbols: boolean
  showDims: boolean
  /** Si está, se pueden tocar y arrastrar. */
  onDown?: (e: React.PointerEvent, kind: 'text' | 'symbol' | 'dim' | 'object', id: string) => void
}

export function PlanAnnotations({ texts, symbols, dims, objects = [], px, selectedId, pickedIds, showTexts, showSymbols, showDims, onDown }: Props) {
  const on = (id: string) => id === selectedId || !!pickedIds?.has(id)
  const S = symbolSize(px)
  const grab = (kind: 'text' | 'symbol' | 'dim' | 'object', id: string) => (onDown ? (e: React.PointerEvent) => onDown(e, kind, id) : undefined)
  const cursor = onDown ? 'move' : undefined
  return (
    <g>
      {showDims && dims.map((d) => {
        const g = dimGeometry(d)
        const sel = on(d.id), color = sel ? RED : DIM
        const tick = (p: { x: number; y: number }) => {
          const tx = (d.b.x - d.a.x) / g.L, ty = (d.b.y - d.a.y) / g.L
          const k = px(5)
          return <line x1={p.x - (tx + g.nx) * k} y1={p.y - (ty + g.ny) * k} x2={p.x + (tx + g.nx) * k} y2={p.y + (ty + g.ny) * k} stroke={color} strokeWidth={px(1.6)} />
        }
        const t = { x: g.mid.x + g.nx * px(10), y: g.mid.y + g.ny * px(10) }
        return (
          <g key={d.id} style={{ cursor }} onPointerDown={grab('dim', d.id)}>
            <line x1={d.a.x} y1={d.a.y} x2={g.A.x} y2={g.A.y} stroke={color} strokeWidth={px(0.8)} />
            <line x1={d.b.x} y1={d.b.y} x2={g.B.x} y2={g.B.y} stroke={color} strokeWidth={px(0.8)} />
            <line x1={g.A.x} y1={g.A.y} x2={g.B.x} y2={g.B.y} stroke={color} strokeWidth={px(sel ? 2 : 1.2)} />
            {/* zona de toque más ancha que la línea */}
            {onDown && <line x1={g.A.x} y1={g.A.y} x2={g.B.x} y2={g.B.y} stroke="transparent" strokeWidth={px(12)} />}
            {tick(g.A)}{tick(g.B)}
            <text x={t.x} y={t.y} fontSize={px(12)} textAnchor="middle" dominantBaseline="middle" fill={color} stroke="#fff" strokeWidth={px(4)}
              transform={`rotate(${g.ang} ${t.x} ${t.y})`} style={{ paintOrder: 'stroke', fontFamily: 'var(--f-mono)', fontWeight: 700 }}>{metros(g.L)}</text>
          </g>
        )
      })}
      {/* objetos propios: su forma vista de arriba, con el nombre */}
      {objects.map((o) => {
        const sel = on(o.id)
        const stroke = sel ? RED : '#3d434a', sw = px(sel ? 2.5 : 1.3)
        return (
          <g key={o.id} style={{ cursor }} onPointerDown={grab('object', o.id)}>
            <g transform={`rotate(${o.rot} ${o.x} ${o.y})`}>
              {o.shape === 'cilindro'
                ? <circle cx={o.x} cy={o.y} r={o.w / 2} fill={o.color} fillOpacity={0.6} stroke={stroke} strokeWidth={sw} />
                : <rect x={o.x - o.w / 2} y={o.y - o.d / 2} width={o.w} height={o.d} fill={o.color} fillOpacity={0.6} stroke={stroke} strokeWidth={sw} />}
              {/* escalera: las líneas de los peldaños y la flecha de subida */}
              {o.shape === 'escalera' && (() => {
                const n = stairSteps(o), t = o.w / n
                return <g stroke={stroke} strokeWidth={px(0.8)} fill="none">
                  {Array.from({ length: n - 1 }, (_, i) => <line key={i} x1={o.x - o.w / 2 + (i + 1) * t} y1={o.y - o.d / 2} x2={o.x - o.w / 2 + (i + 1) * t} y2={o.y + o.d / 2} />)}
                  <line x1={o.x - o.w / 2 + t / 2} y1={o.y} x2={o.x + o.w / 2 - t / 2} y2={o.y} strokeWidth={px(1.4)} />
                  <path d={`M${o.x + o.w / 2 - t / 2 - px(5)} ${o.y - px(4)} L${o.x + o.w / 2 - t / 2} ${o.y} L${o.x + o.w / 2 - t / 2 - px(5)} ${o.y + px(4)}`} strokeWidth={px(1.4)} />
                </g>
              })()}
            </g>
            <text x={o.x} y={o.y} fontSize={px(11)} textAnchor="middle" dominantBaseline="middle" fill="#1f2328" stroke="#fff" strokeWidth={px(3.5)}
              style={{ paintOrder: 'stroke', fontFamily: 'var(--f-body)', fontWeight: 700, pointerEvents: 'none' }}>{o.name}</text>
          </g>
        )
      })}
      {showTexts && texts.map((t) => {
        const sel = on(t.id)
        // tipografía, negrita, cursiva, subrayado, color y alineación elegidos (elegido: en rojo)
        return (
          <text key={t.id} x={t.x} y={t.y} fontSize={Math.max(t.size, px(11))} textAnchor={t.align === 'left' ? 'start' : t.align === 'right' ? 'end' : 'middle'} dominantBaseline="middle"
            fill={sel ? RED : t.color ?? '#1f2328'} stroke="#fff" strokeWidth={Math.max(t.size, px(11)) * 0.16} strokeLinejoin="round" onPointerDown={grab('text', t.id)}
            style={{ paintOrder: 'stroke', fontFamily: fontCss(t.font), fontWeight: t.bold === false ? 400 : 700, fontStyle: t.italic ? 'italic' : undefined,
              letterSpacing: '0.02em', wordSpacing: '0.08em', cursor, textDecoration: t.underline ? 'underline' : undefined }}>{t.text}</text>
        )
      })}
      {showSymbols && symbols.map((s) => {
        const base = SYMBOLS[s.kind] ?? SYMBOLS.matafuego
        // el autoelevador y el apilador llevan en el plano el color que les eligieron
        const def = s.color && (s.kind === 'autoelevador' || s.kind === 'apilador') ? { ...base, color: inkOf(s.color) } : base
        const sel = on(s.id)
        const Icon = def.icon
        return (
          <g key={s.id} style={{ cursor }} onPointerDown={grab('symbol', s.id)}>
            <rect x={s.x - S / 2} y={s.y - S / 2} width={S} height={S} rx={S * 0.18} fill="#fff" stroke={sel ? RED : def.color} strokeWidth={S * (sel ? 0.1 : 0.07)} />
            <Icon x={s.x - S * 0.34} y={s.y - S * 0.34} width={S * 0.68} height={S * 0.68} color={def.color} strokeWidth={2.2} />
            {/* personas y autoelevadores: una flechita marca hacia dónde miran */}
            {isFigure(s.kind) && (
              <path transform={`rotate(${s.rot ?? 0} ${s.x} ${s.y})`} fill={sel ? RED : def.color}
                d={`M ${s.x} ${s.y - S * 0.86} L ${s.x - S * 0.2} ${s.y - S * 0.58} L ${s.x + S * 0.2} ${s.y - S * 0.58} Z`} />
            )}
            {px(1) < 45 && <text x={s.x} y={s.y + S / 2 + px(9)} fontSize={px(10)} textAnchor="middle" dominantBaseline="middle" fill={def.color}
              stroke="#fff" strokeWidth={px(3)} style={{ paintOrder: 'stroke', fontFamily: 'var(--f-body)', fontWeight: 700, pointerEvents: 'none' }}>{def.label}</text>}
          </g>
        )
      })}
    </g>
  )
}
