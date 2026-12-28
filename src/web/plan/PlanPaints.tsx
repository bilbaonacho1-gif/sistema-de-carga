/** La pintura de piso en el plano (SVG en mm): las líneas con su color y su ancho real. */
import { isDashed, paintD } from '../../shared/plan/paint'
import type { PaintStyle, PlanPaint, PlanPoint } from '../../shared/plan/types'

const RED = '#be1e30'

const pale = (hex: string) => [1, 3, 5].every((i) => parseInt(hex.slice(i, i + 2), 16) > 190)
/** Una línea: el color, y las muy claras con un borde finito gris (la blanca, sobre el piso blanco, no se vería). */
export function PaintStroke({ line, px, selected }: { line: PaintStyle & { points: PlanPoint[]; closed?: boolean }; px: (n: number) => number; selected?: boolean }) {
  const d = paintD(line), w = Math.max(line.width, px(3))
  const common = { d, fill: 'none', strokeDasharray: isDashed(line) ? `${line.dash} ${line.gap}` : undefined, pointerEvents: 'none' as const }
  return (
    <>
      {selected && <path className="no-export" d={d} fill="none" stroke={RED} strokeOpacity={0.35} strokeWidth={w + px(8)} pointerEvents="none" />}
      {pale(line.color) && <path {...common} stroke="#8b929a" strokeWidth={w + px(1.6)} />}
      <path {...common} stroke={line.color} strokeWidth={w} />
    </>
  )
}

export function PlanPaints({ paints, px, isSelected, onDown }: {
  paints: PlanPaint[]; px: (n: number) => number; isSelected(id: string): boolean
  /** Si está, se pueden tocar y arrastrar. */
  onDown?(e: React.PointerEvent, id: string): void
}) {
  return (
    <g>
      {paints.map((l) => (
        <g key={l.id}>
          <PaintStroke line={l} px={px} selected={isSelected(l.id)} />
          {/* zona de toque más ancha que la línea */}
          {onDown && <path d={paintD(l)} fill="none" stroke="transparent" strokeWidth={Math.max(l.width, px(14))} pointerEvents="stroke" style={{ cursor: 'move' }} onPointerDown={(e) => onDown(e, l.id)} />}
        </g>
      ))}
    </g>
  )
}

/** Los puntos de la línea elegida, para cambiarle la forma (van arriba de los racks). */
export function PaintHandles({ line, px, onPoint }: { line: PlanPaint; px: (n: number) => number; onPoint(e: React.PointerEvent, index: number): void }) {
  return <g className="no-export">{line.points.map((q, i) => <circle key={i} cx={q.x} cy={q.y} r={px(6)} fill="#fff" stroke={RED} strokeWidth={px(2)} style={{ cursor: 'grab' }} onPointerDown={(e) => onPoint(e, i)} />)}</g>
}
