/**
 * EL DESGLOSE DE LA OBRA PARA IMPRIMIR O GUARDAR: una página aparte, limpia, que se imprime o se
 * guarda como PDF desde el navegador, y el mismo contenido como planilla para Excel (CSV).
 */
import type { Breakdown } from '../shared/plan/breakdown'
import type { MaterialLine } from '../shared/rack/types'
import { CONTACT } from '../shared/rack/technicalSpecs'
import { metros } from '../shared/units'

const n = (v: number) => v.toLocaleString('es-AR')
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
/** "6 m" o, si las dos columnas del pórtico son distintas, "6 m / 4,5 m". */
const cols = (g: { front: number; back: number; mid?: number }) => { const hs = [g.front, ...(g.mid ? [g.mid] : []), g.back]; return new Set(hs).size === 1 ? metros(g.front) : hs.map((h) => metros(h)).join(' / ') }
/** El fondo del pórtico; con triple, también el de cada tramo. */
const deep = (g: { depth: number; bays: number[] }) => (g.bays.length > 1 ? `${metros(g.depth)} (triple: ${g.bays.map((x) => metros(x)).join(' + ')})` : metros(g.depth))

export interface ReportInput {
  project: string
  area: number
  breakdown: Breakdown
  materials: MaterialLine[]
}

/** Las filas del resumen de arriba (las usan la página y la planilla). */
function totals(b: Breakdown): [string, string][] {
  // con estanterías solas no hay pórticos ni vigas para contar
  const rack = !!b.frames || !b.shelves
  return [
    [!b.shelves ? 'Filas de rack' : b.frames ? 'Filas' : 'Filas de estanterías', n(b.rows)],
    ['Módulos', `${n(b.modules)} (${n(b.initial)} iniciales + ${n(b.extra)} adicionales)`],
    ...(rack ? [['Pórticos', n(b.frames)], ['Columnas', n(b.columns)], ['Bases', n(b.bases)], ['Riendas diagonales', n(b.diagonals)], ['Riendas horizontales', n(b.horizontals)]] as [string, string][] : []),
    ...(b.stubs ? [['Micro tramos de columna', n(b.stubs)] as [string, string]] : []),
    ...(b.arms ? [['Ménsulas de penetrable', n(b.arms)], ['Rieles de penetrable', n(b.rails)]] as [string, string][] : []),
    ...(rack ? [['Vigas', n(b.beams)], ['Pasadores de seguridad', n(b.safetyPins)]] as [string, string][] : []),
    ...(b.shelves ? [['Estantes', n(b.shelves)], ['Columnas de estantería', n(b.shelfColumns)], ['Cruces de estantería', n(b.crosses)]] as [string, string][] : []),
    ['Anclajes al piso', n(b.anchorBolts)],
    ...(b.braces?.length ? [['Arriostres sobre el pasillo', `${n(b.braces.length)} (${n(Math.round(b.braces.reduce((a, x) => a + x, 0) / 100) / 10)} m en total)`] as [string, string]] : []),
    ...(rack ? [['Posiciones de pallet', n(b.positions - b.shelves)]] as [string, string][] : []),
    ['Capacidad estimada', `${n(b.capacity)} kg`],
  ]
}

export function reportHtml({ project, area, breakdown: b, materials }: ReportInput): string {
  const date = new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })
  const table = (head: string[], rows: (string | number)[][], foot?: (string | number)[]) => `
    <table><thead><tr>${head.map((h, i) => `<th${i ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="num"' : ''}>${esc(String(c))}</td>`).join('')}</tr>`).join('')}</tbody>
    ${foot ? `<tfoot><tr>${foot.map((c, i) => `<td${i ? ' class="num"' : ''}>${esc(String(c))}</td>`).join('')}</tr></tfoot>` : ''}</table>`
  const groups = ['Estructura', 'Fijación', 'Accesorios'] as const
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Desglose de la obra · ${esc(project)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 28px 32px; font: 13px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #1f2328; }
  header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; padding-bottom: 12px; border-bottom: 3px solid #be1e30; margin-bottom: 18px; }
  header .co { font: 800 12px system-ui, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: #be1e30; }
  h1 { margin: 2px 0 0; font-size: 22px; }
  header .meta { text-align: right; color: #555; font-size: 12px; }
  h2 { margin: 22px 0 8px; font-size: 14px; text-transform: uppercase; letter-spacing: .06em; color: #be1e30; }
  .tot { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 6px 18px; }
  .tot div { display: flex; justify-content: space-between; gap: 10px; padding: 5px 0; border-bottom: 1px solid #e3e5e8; }
  .tot b { font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 6px 8px; border-bottom: 1px solid #e3e5e8; text-align: left; vertical-align: top; }
  th { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #555; border-bottom: 2px solid #c9cdd2; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tfoot td { font-weight: 700; border-top: 2px solid #c9cdd2; }
  td small { display: block; color: #666; }
  .note { margin-top: 18px; color: #666; font-size: 11.5px; }
  .bar { position: sticky; top: 0; display: flex; gap: 8px; justify-content: flex-end; margin: -28px -32px 18px; padding: 10px 32px; background: #f2f3f5; border-bottom: 1px solid #e3e5e8; }
  .bar button { padding: 8px 16px; border: 0; border-radius: 8px; background: #be1e30; color: #fff; font: 700 13px system-ui, sans-serif; cursor: pointer; }
  .bar button.alt { background: #fff; color: #1f2328; border: 1px solid #c9cdd2; }
  @media print { .bar { display: none; } body { padding: 0; } h2 { break-after: avoid; } tr { break-inside: avoid; } }
</style></head><body>
<div class="bar"><button type="button" class="alt" onclick="window.close()">Cerrar</button><button type="button" onclick="window.print()">Imprimir / Guardar PDF</button></div>
<header><div><div class="co">${esc(CONTACT.company)}</div><h1>Desglose de la obra · ${esc(project)}</h1></div>
<div class="meta">${date}<br>Superficie ${n(Math.round(area))} m²</div></header>

<h2>Resumen</h2>
<div class="tot">${totals(b).map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>

${b.byModule.length > 1 ? `<h2>Por módulo</h2>${table(['Módulo', 'Filas', 'Módulos', 'Pórticos', b.shelfGroups.length ? (b.positions ? 'Posiciones o estantes' : 'Estantes') : 'Posiciones'],
    b.byModule.map((m) => [`Módulo ${m.name}`, n(m.rows), n(m.modules), m.frames ? n(m.frames) : '—', n(m.positions)]))}` : ''}

${b.frames || !b.shelves ? `<h2>Pórticos por medida</h2>
${table(['Pórtico (alto de columnas × fondo, perfil)', 'Pórticos', 'Columnas', 'Bases', 'Riendas diag.', 'Riendas horiz.'],
    b.frameGroups.map((g) => [`${cols(g)} × ${deep(g)} · ${g.upright}`, n(g.frames), n(g.columns), n(g.bases), n(g.diagonals), n(g.horizontals)]),
    ['Total', n(b.frames), n(b.columns), n(b.bases), n(b.diagonals), n(b.horizontals)])}

<h2>Vigas por largo</h2>
${table(['Viga', 'Cantidad'], b.beamGroups.map((g) => [`${g.beam} · ${metros(g.length)}`, n(g.beams)]), ['Total', n(b.beams)])}` : ''}
${b.shelves ? `<h2>Estantes por medida</h2>${table(['Estante', 'Cantidad'], b.shelfGroups.map((g) => [g.name, n(g.shelves)]), ['Total', n(b.shelves)])}` : ''}

<h2>Lista de materiales completa</h2>
${groups.map((grp) => {
    const ls = materials.filter((l) => l.group === grp)
    if (!ls.length) return ''
    return `<h3 style="margin:14px 0 4px;font-size:13px">${grp}</h3><table><thead><tr><th>Pieza</th><th>Código</th><th class="num">Cantidad</th></tr></thead><tbody>${
      ls.map((l) => `<tr><td>${esc(l.name)}${l.detail ? `<small>${esc(l.detail)}</small>` : ''}</td><td>${esc(l.code)}</td><td class="num">${n(l.qty)}</td></tr>`).join('')
    }</tbody></table>`
  }).join('')}

<p class="note">Simulación de referencia: no reemplaza el cálculo estructural. Toda configuración la valida el departamento técnico de ${esc(CONTACT.company)} · ${esc(CONTACT.phone)} · ${esc(CONTACT.email)}</p>
</body></html>`
}

/** Abre el desglose en una pestaña nueva, listo para imprimir o guardar como PDF. */
export function openReport(input: ReportInput): boolean {
  const w = window.open('', '_blank')
  if (!w) return false
  w.document.open()
  w.document.write(reportHtml(input))
  w.document.close()
  return true
}

/** El mismo desglose como planilla (CSV con ; que abre Excel). */
export function reportCsv({ project, breakdown: b, materials }: ReportInput): string {
  const rows: string[][] = [
    [`Desglose de la obra · ${project}`], [],
    ['RESUMEN'], ...totals(b).map(([k, v]) => [k, v]), [],
    ...(b.byModule.length > 1 ? [['POR MÓDULO'], ['Módulo', 'Filas', 'Módulos', 'Pórticos', b.shelfGroups.length ? (b.positions ? 'Posiciones o estantes' : 'Estantes') : 'Posiciones'], ...b.byModule.map((m) => [`Módulo ${m.name}`, String(m.rows), String(m.modules), m.frames ? String(m.frames) : '—', String(m.positions)]), []] : []),
    ['PÓRTICOS POR MEDIDA'], ['Alto de columnas', 'Fondo', 'Perfil', 'Pórticos', 'Columnas', 'Bases', 'Riendas diagonales', 'Riendas horizontales'],
    ...b.frameGroups.map((g) => [cols(g), deep(g), g.upright, String(g.frames), String(g.columns), String(g.bases), String(g.diagonals), String(g.horizontals)]),
    ['Total', '', '', String(b.frames), String(b.columns), String(b.bases), String(b.diagonals), String(b.horizontals)], [],
    ['VIGAS POR LARGO'], ['Viga', 'Largo', 'Cantidad'], ...b.beamGroups.map((g) => [g.beam, metros(g.length), String(g.beams)]), ['Total', '', String(b.beams)], [],
    ...(b.shelves ? [['ESTANTES POR MEDIDA'], ['Estante', 'Cantidad'], ...b.shelfGroups.map((g) => [g.name, String(g.shelves)]), ['Total', String(b.shelves)], []] : []),
    ['LISTA DE MATERIALES'], ['Grupo', 'Código', 'Pieza', 'Detalle', 'Cantidad'], ...materials.map((l) => [l.group, l.code, l.name, l.detail ?? '', String(l.qty)]),
  ]
  return '﻿' + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(';')).join('\r\n')
}

export function downloadReportCsv(input: ReportInput, file: string) {
  const url = URL.createObjectURL(new Blob([reportCsv(input)], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${file}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
