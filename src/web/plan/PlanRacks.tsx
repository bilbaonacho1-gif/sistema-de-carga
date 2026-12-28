/**
 * Racks ubicados en el plano (vista de arriba): cada fila con sus bastidores, como en un plano de AutoCAD.
 *
 * Pensado para depósitos grandes: todos los racks se dibujan en pocos trazos (uno para los normales,
 * otro para los que tienen problemas y otro para los bastidores), así con miles de racks el navegador
 * dibuja un puñado de elementos en vez de miles. Los trazos no cambian de grosor con el zoom
 * (vector-effect), y los bastidores aparecen recién al acercarse. El rack elegido va aparte, encima.
 */
import { moduleColor } from '../../shared/rack/modules'
import { rowBands, typeOf } from '../../shared/plan/racks'
import { loadCenters, loadsDeep } from '../../shared/rack/triple'
import { memo, useMemo } from 'react'
import { placementAngle, placementCenter, placementRect, type RackModuleSize, type RackPlacement } from '../../shared/plan/layout'
import { frameCenters, moduleTypeAt, moduleWidths, rackDims } from '../../shared/plan/racks'

interface Props {
  racks: RackPlacement[]
  size: RackModuleSize
  px: (n: number) => number
  /** Racks seleccionados (uno o varios). */
  selected?: Set<string>
  /** Racks con problemas (se pisan, chocan o quedan afuera): van en rojo. */
  issues?: Record<string, string>
  /** Lo que se ve del plano: los pallets se dibujan sólo de los racks a la vista. */
  view?: { x: number; y: number; w: number; h: number }
  /** Si está, los racks se pueden tocar y arrastrar. */
  onDown?: (e: React.PointerEvent, rack: RackPlacement) => void
}

const ORANGE = '#e07b1f', RED = '#be1e30'
const NONE = new Set<string>()

/** Pallets de cada módulo (con su medida real, centrados en su lugar), como en un plano de racks. */
function palletShapes(r: RackPlacement, size: RackModuleSize): string {
  const b = placementRect(r)
  const horizontal = r.orientation === 'x'
  const d = rackDims(r, size)
  const fc = frameCenters(r, size), ws = moduleWidths(r, size)
  const triple = d.mid ? { first: d.depth * d.mid } : undefined
  let out = ''
  for (const band of rowBands(r, size)) for (let k = 0; k < r.modules; k++) {
    // el pallet del módulo del proyecto con el que está armado este módulo (el de la fila, o el suyo)
    const t = size.types?.[moduleTypeAt(r, k, size) ?? ''] ?? size
    const n = t.pallets ?? 0, pf = t.palletFront ?? 0, pd = t.palletDeep ?? 0
    if (!n || !pf || !pd) continue
    // con pórtico triple, dos al fondo (uno por tramo); en un penetrable, todos los de la calle
    const frame = { depth: d.depth, triple, driveIn: d.lane && { deep: d.lane.deep } }
    for (const z of loadCenters(frame, loadsDeep(frame, { deep: pd }), pd)) for (let i = 0; i < n; i++) {
    const slot = ws[k] / n
    const along = fc[k] + d.upright / 2 + i * slot + (slot - pf) / 2
    const across = band.at(z) - pd / 2
    const x = Math.round(horizontal ? b.x + along : b.x + across), y = Math.round(horizontal ? b.y + across : b.y + along)
    const w = Math.round(horizontal ? pf : pd), h = Math.round(horizontal ? pd : pf)
    out += `M${x} ${y}h${w}v${h}h${-w}Z`
    }
  }
  return out
}

/** Las tablillas del piso de arriba de cada módulo, separadas una por una (como se ven mirando de arriba). */
function slatShapes(r: RackPlacement, size: RackModuleSize): string {
  const b = placementRect(r), horizontal = r.orientation === 'x'
  const d = rackDims(r, size)
  const offsets = r.pair ? [0, d.depth + size.backToBackGap] : [0]
  const fc = frameCenters(r, size), ws = moduleWidths(r, size)
  let out = ''
  for (const off of offsets) for (let k = 0; k < r.modules; k++) {
    const n = (size.types?.[moduleTypeAt(r, k, size) ?? ''] ?? size).slats ?? 0
    if (n < 2) continue
    const pitch = ws[k] / n, gap = Math.max(20, Math.min(60, pitch * 0.22))
    for (let i = 0; i < n; i++) {
      const along = fc[k] + d.upright / 2 + i * pitch + gap / 2, across = off + 30
      const x = Math.round(horizontal ? b.x + along : b.x + across), y = Math.round(horizontal ? b.y + across : b.y + along)
      const w = Math.round(horizontal ? pitch - gap : d.depth - 60), h = Math.round(horizontal ? d.depth - 60 : pitch - gap)
      out += `M${x} ${y}h${w}v${h}h${-w}Z`
    }
  }
  return out
}

/** En una fila que mezcla módulos del proyecto: el rectángulo de cada módulo que no es el de la fila, con su tipo. */
function mixedShapes(r: RackPlacement, size: RackModuleSize): { type: string; d: string }[] {
  if (!r.mods || !Object.values(r.mods).some((o) => o.type)) return []
  const b = placementRect(r), horizontal = r.orientation === 'x'
  const d = rackDims(r, size), base = typeOf(r, size)
  const offsets = r.pair ? [0, d.depth + size.backToBackGap] : [0]
  const fc = frameCenters(r, size)
  const out: { type: string; d: string }[] = []
  for (let k = 0; k < r.modules; k++) {
    const type = moduleTypeAt(r, k, size)
    if (!type || type === base) continue
    for (const off of offsets) {
      const a0 = Math.round(fc[k]), a1 = Math.round(fc[k + 1])
      const x = Math.round(horizontal ? b.x + a0 : b.x + off), y = Math.round(horizontal ? b.y + off : b.y + a0)
      const w = Math.round(horizontal ? a1 - a0 : d.depth), h = Math.round(horizontal ? d.depth : a1 - a0)
      out.push({ type, d: `M${x} ${y}h${w}v${h}h${-w}Z` })
    }
  }
  return out
}

/**
 * Rectángulos de las filas de un rack y sus bastidores (en coordenadas del plano). Cada bastidor es un
 * rectángulo del ancho real de la columna (90, 110, 130…), no una línea: así una fila con columnas más
 * anchas se ve más larga que la misma fila con columnas finas, como en el 3D (pedido de Mauro).
 */
function rackShapes(r: RackPlacement, size: RackModuleSize, withFrames: boolean): { rows: string; frames: string } {
  const b = placementRect(r)
  const horizontal = r.orientation === 'x'
  const d = rackDims(r, size)
  const offsets = r.pair ? [0, d.depth + size.backToBackGap] : [0]
  const fc = withFrames || d.lane ? frameCenters(r, size) : []
  let rows = '', frames = ''
  // pórtico triple: la línea de la viga del medio, de punta a punta de la fila
  if (d.mid) for (const band of rowBands(r, size)) {
    const at = Math.round(band.at(d.depth * d.mid))
    rows += horizontal ? `M${Math.round(b.x)} ${Math.round(b.y) + at}h${Math.round(r.length)}` : `M${Math.round(b.x) + at} ${Math.round(b.y)}v${Math.round(r.length)}`
  }
  // penetrable: una flecha en la boca de cada calle, por donde entra el autoelevador (y otra donde sale)
  if (d.lane) for (const band of rowBands(r, size)) for (let k = 0; k < r.modules; k++) {
    const mid = (fc[k] + fc[k + 1]) / 2
    for (const tip of [-120, ...(d.lane.through ? [d.depth + 520] : [])]) {
      const [a, c, e] = [[mid - 230, tip - 400], [mid, tip], [mid + 230, tip - 400]].map(([along, z]) => (horizontal ? `${Math.round(b.x + along)} ${Math.round(b.y + band.at(z))}` : `${Math.round(b.x + band.at(z))} ${Math.round(b.y + along)}`))
      rows += `M${a}L${c}L${e}Z`
    }
  }
  for (const off of offsets) {
    const x = Math.round(horizontal ? b.x : b.x + off), y = Math.round(horizontal ? b.y + off : b.y)
    const w = Math.round(horizontal ? r.length : d.depth), h = Math.round(horizontal ? d.depth : r.length)
    rows += `M${x} ${y}h${w}v${h}h${-w}Z`
    if (withFrames) {
      const up = d.upright
      for (let k = 0; k <= r.modules; k++) {
        const f0 = Math.round(fc[k] - up / 2)
        // (en un penetrable, los pórticos sueltos de la línea; si no, uno solo de todo el fondo)
        const lane = d.lane && rowBands(r, size).find((q) => q.off === off)
        const parts = lane ? d.lane!.porticos.map((q) => { const z = lane.at(q.at) - off, e = lane.at(q.at + q.depth) - off; return [Math.round(Math.min(z, e)), Math.round(Math.abs(e - z))] }) : [[0, horizontal ? h : w]]
        for (const [z, len] of parts) frames += horizontal ? `M${x + f0} ${y + z}h${up}v${len}h${-up}Z` : `M${x + z} ${y + f0}v${up}h${len}v${-up}Z`
      }
    }
  }
  return { rows, frames }
}

/** El giro de un rack en ángulo, como transformación SVG (sobre el centro de su rectángulo). */
const turn = (r: RackPlacement) => { const c = placementCenter(r); return `rotate(${placementAngle(r)} ${c.x} ${c.y})` }

/** Un rack girado en ángulo: se dibuja derecho y se gira todo el grupo (filas, bastidores, pallets y su recuadro). */
function TurnedRack({ r, size, px, selected, bad, detail, showSlats, showPallets, typeIndex, onDown }: {
  r: RackPlacement; size: RackModuleSize; px: (n: number) => number; selected: boolean; bad: boolean
  detail: boolean; showSlats: boolean; showPallets: boolean; typeIndex: number; onDown?: Props['onDown']
}) {
  const s = rackShapes(r, size, detail || selected)
  const color = typeIndex >= 0 ? moduleColor(typeIndex) : { fill: '#fdebd3', stroke: ORANGE }
  const fill = selected ? (bad ? '#f8d4d8' : '#ffe2c4') : bad ? '#f8d4d8' : color.fill
  const stroke = selected || bad ? RED : color.stroke
  const frameStroke = bad ? '#a3192a' : typeIndex >= 0 ? color.stroke : '#c2651a'
  const b = placementRect(r)
  return (
    <g transform={turn(r)}>
      <g pointerEvents="none">
        <path d={s.rows} fill={fill} stroke={stroke} strokeWidth={selected ? 2.5 : 1.2} vectorEffect="non-scaling-stroke" />
        {s.frames && <path d={s.frames} fill={frameStroke} stroke={frameStroke} strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        {typeIndex >= 0 && mixedShapes(r, size).map((x, i) => { const k = Object.keys(size.types ?? {}).indexOf(x.type); return k >= 0 && <path key={i} d={x.d} fill={moduleColor(k).fill} stroke={moduleColor(k).stroke} strokeWidth={1.2} vectorEffect="non-scaling-stroke" /> })}
        {showSlats && <path d={slatShapes(r, size)} fill="#e9cf9f" stroke="#a9792f" strokeWidth={0.8} vectorEffect="non-scaling-stroke" />}
        {showPallets && <path d={palletShapes(r, size)} fill="#f3d9b5" fillOpacity={0.55} stroke="#b0702c" strokeWidth={0.8} strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />}
        {selected && <rect x={b.x - px(4)} y={b.y - px(4)} width={b.w + px(8)} height={b.h + px(8)} fill="none" stroke={RED} strokeWidth={px(1.5)} strokeDasharray={`${px(6)} ${px(4)}`} />}
      </g>
      {onDown && <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="transparent" style={{ cursor: 'move' }} onPointerDown={(e) => onDown(e, r)} />}
    </g>
  )
}

export const PlanRacks = memo(function PlanRacks({ racks: all, size, px, selected = NONE, issues = {}, onDown, view }: Props) {
  // los racks derechos van todos juntos en pocos trazos; los girados en ángulo, cada uno en su grupo girado
  const racks = useMemo(() => all.filter((r) => !placementAngle(r)), [all])
  const turned = useMemo(() => all.filter((r) => placementAngle(r)), [all])
  // con más de ~60 mm por pixel los bastidores serían una mancha: se muestran al acercarse
  const detail = px(1) < 60
  // más cerca todavía, cada pallet en su lugar (sólo los racks a la vista)
  const showPallets = px(1) < 28
  // las tablillas se ven un poco antes que los pallets (son el piso del módulo)
  const showSlats = px(1) < 45
  const slats = useMemo(() => {
    if (!showSlats) return ''
    let out = ''
    for (const r of racks) {
      const b = placementRect(r)
      if (view && (b.x > view.x + view.w || b.x + b.w < view.x || b.y > view.y + view.h || b.y + b.h < view.y)) continue
      out += slatShapes(r, size)
    }
    return out
  }, [racks, size, showSlats, view])
  const pallets = useMemo(() => {
    if (!showPallets) return ''
    let out = ''
    for (const r of racks) {
      const b = placementRect(r)
      if (view && (b.x > view.x + view.w || b.x + b.w < view.x || b.y > view.y + view.h || b.y + b.h < view.y)) continue
      out += palletShapes(r, size)
    }
    return out
  }, [racks, size, showPallets, view])
  const paths = useMemo(() => {
    let ok = '', bad = '', okFrames = '', badFrames = '', selRows = '', selFrames = ''
    // con varios módulos en el proyecto, los racks de cada uno van de un color
    const ids = Object.keys(size.types ?? {})
    const byType: { rows: string; frames: string }[] = ids.length > 1 ? ids.map(() => ({ rows: '', frames: '' })) : []
    const mixed: string[] = ids.map(() => '')
    for (const r of racks) {
      const s = rackShapes(r, size, detail || selected.has(r.id))
      if (selected.has(r.id)) { selRows += s.rows; selFrames += s.frames } else if (issues[r.id]) { bad += s.rows; badFrames += s.frames }
      else if (byType.length) { const g = byType[Math.max(0, ids.indexOf(typeOf(r, size) ?? ''))]; g.rows += s.rows; g.frames += s.frames }
      else { ok += s.rows; okFrames += s.frames }
      // los módulos de otro tipo dentro de la fila, con su color encima
      if (byType.length) for (const x of mixedShapes(r, size)) { const i = ids.indexOf(x.type); if (i >= 0) mixed[i] += x.d }
    }
    return { ok, bad, okFrames, badFrames, selRows, selFrames, byType, mixed }
  }, [racks, size, detail, selected, issues])
  // un solo rack elegido: con su recuadro punteado
  const single = selected.size === 1 ? racks.find((r) => selected.has(r.id)) : undefined
  const typeIds = Object.keys(size.types ?? {})
  const selBad = single && !!issues[single.id]
  const selBox = single && placementRect(single)

  return (
    <g>
      <g pointerEvents="none">
        {paths.ok && <path d={paths.ok} fill="#fdebd3" stroke={ORANGE} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />}
        {paths.okFrames && <path d={paths.okFrames} fill="#c2651a" stroke="#c2651a" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        {paths.byType.map((g, i) => g.rows && (
          <g key={i}>
            <path d={g.rows} fill={moduleColor(i).fill} stroke={moduleColor(i).stroke} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
            {g.frames && <path d={g.frames} fill={moduleColor(i).stroke} stroke={moduleColor(i).stroke} strokeWidth={1} vectorEffect="non-scaling-stroke" />}
          </g>
        ))}
        {paths.bad && <path d={paths.bad} fill="#f8d4d8" stroke={RED} strokeWidth={1.4} vectorEffect="non-scaling-stroke" />}
        {paths.selRows && <>
          <path d={paths.selRows} fill={selBad ? '#f8d4d8' : '#ffe2c4'} stroke={RED} strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
          <path d={paths.selFrames} fill={selBad ? '#a3192a' : '#c2651a'} stroke={selBad ? '#a3192a' : '#c2651a'} strokeWidth={1} vectorEffect="non-scaling-stroke" />
        </>}
        {paths.mixed.map((d, i) => d && <path key={`mx${i}`} d={d} fill={moduleColor(i).fill} stroke={moduleColor(i).stroke} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />)}
        {slats && <path d={slats} fill="#e9cf9f" stroke="#a9792f" strokeWidth={0.8} vectorEffect="non-scaling-stroke" />}
        {pallets && <path d={pallets} fill="#f3d9b5" fillOpacity={0.55} stroke="#b0702c" strokeWidth={0.8} strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />}
        {paths.badFrames && <path d={paths.badFrames} fill="#a3192a" stroke="#a3192a" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        {selBox && <>
          <rect x={selBox!.x - px(4)} y={selBox!.y - px(4)} width={selBox!.w + px(8)} height={selBox!.h + px(8)} fill="none" stroke={RED} strokeWidth={px(1.5)} strokeDasharray={`${px(6)} ${px(4)}`} />
        </>}
      </g>
      {/* zonas de toque: un rectángulo transparente por rack (incluye el hueco entre filas del par) */}
      {onDown && racks.map((r) => {
        const b = placementRect(r)
        return <rect key={r.id} x={b.x} y={b.y} width={b.w} height={b.h} fill="transparent" style={{ cursor: 'move' }} onPointerDown={(e) => onDown(e, r)} />
      })}
      {turned.map((r) => (
        <TurnedRack key={r.id} r={r} size={size} px={px} selected={selected.has(r.id)} bad={!!issues[r.id]} detail={detail}
          showSlats={showSlats} showPallets={showPallets} typeIndex={typeIds.length > 1 ? Math.max(0, typeIds.indexOf(typeOf(r, size) ?? '')) : -1} onDown={onDown} />
      ))}
    </g>
  )
})
