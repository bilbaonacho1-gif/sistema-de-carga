/**
 * LISTA DE MATERIALES: todas las piezas del rack, agrupadas por medida.
 * Cada línea tiene un código estable; si ese código está en PRICE_LIST
 * (technicalSpecs.ts) la línea lleva precio unitario.
 */
import { colorName, DESIGN_RULES, PRICE_LIST } from './technicalSpecs'
import type { MaterialLine, RackStructure } from './types'
import { clawTope, clawDouble } from './types'
import { metros } from '../units'
import { BRACE, braceLayout, diagonalLength, diagonalLengthFor, horizontalLength } from './bracingPlan'
import { baysOf } from './triple'
import { shelvesFor, SHELVING } from './shelving'
import { backToBackGapOf, spacerSpec, wallTieSpec } from './connectors'

const fmt = (n: number) => n.toLocaleString('es-AR')

export function buildMaterials(s: RackStructure): MaterialLine[] {
  const lines: MaterialLine[] = []
  const add = (line: Omit<MaterialLine, 'unitPrice'>) => {
    if (line.qty > 0) lines.push({ ...line, unitPrice: PRICE_LIST[line.code] })
  }
  const { config, upright, counts, accessories: acc } = s
  if (s.shelving) { addShelving(s, add); return lines }

  // el fondo de cada tramo del pórtico (dos, si es triple): de eso sale el largo de las riendas
  const bays = baysOf(config)
  // pórticos, por sus piezas: columnas (por altura), bases y riendas
  const paint = acc.uprightColor === 'galvanizado' ? 'galvanizada' : `pintada ${colorName(acc.uprightColor).toLowerCase()}`
  const columns = new Map<number, number>()
  const perLine = s.driveIn ? s.driveIn.porticos.length : 1
  for (const f of s.frames) for (const h of [...f.columns, ...(f.mid ? [f.mid.height] : [])]) columns.set(h, (columns.get(h) ?? 0) + perLine)
  for (const [height, qty] of [...columns].sort((a, b) => a[0] - b[0]))
    add({ code: `COL-${upright.id}-${height}`, group: 'Estructura', qty, name: `Columna de pórtico · ${metros(height)}`, detail: `${upright.name}, ${paint} · para pórticos ${config.triple ? `triples de ${metros(config.depth)} de fondo (${bays.map(metros).join(' + ')})` : `de ${metros(bays[0])} de fondo`}` })
  add({ code: `BASE-${upright.id}`, group: 'Estructura', qty: counts.basePlates, name: 'Base de columna', detail: 'Placa base para abulonar al piso' })
  // largos de corte del plano «Riendas de pórticos» (con 1000 de fondo: 1043 + 30 la diagonal y 902 + 30 la horizontal)
  // las diagonales, por su paso (el de 525 del plano, o el que quedó donde se ubicaron a mano las riendas);
  // con pórtico triple, cada tramo tiene las suyas (si los dos miden lo mismo, van juntas)
  const rises = new Map<number, number>()
  for (const f of s.frames) for (const d of braceLayout(f.height, f.diagonals, f.horizontals, f.braceNodes).diagonals) rises.set(d.to - d.from, (rises.get(d.to - d.from) ?? 0) + 1)
  const counted = [...rises.values()].reduce((n, q) => n + q, 0), perBay = counts.diagonals / bays.length
  if (counted !== perBay) rises.set(BRACE.pitch, (rises.get(BRACE.pitch) ?? 0) + perBay - counted)
  for (const depth of new Set(bays)) {
    const times = bays.filter((x) => x === depth).length
    const where = config.triple ? `Para tramo de ${metros(depth)} de un pórtico triple` : `Para pórtico de ${metros(depth)} de fondo`
    for (const [rise, qty] of [...rises].sort((x, y) => x[0] - y[0]))
      add({ code: rise === BRACE.pitch ? `RIENDA-D-${depth}` : `RIENDA-D-${depth}-${rise}`, group: 'Estructura', qty: qty * times, name: `Rienda diagonal de ${rise === BRACE.pitch ? diagonalLength(depth) : diagonalLengthFor(depth, rise)} mm`, detail: `${where} · paso de ${rise}` })
    add({ code: `RIENDA-H-${depth}`, group: 'Estructura', qty: (counts.horizontals / bays.length) * times, name: `Rienda horizontal de ${horizontalLength(depth)} mm`, detail: where })
  }
  // pórtico triple: los micro tramos de columna donde se agarran las riendas del lado cerrado de la columna del medio
  const stubs = new Map<number, number>()
  for (const f of s.frames) for (const x of f.mid?.stubs ?? []) stubs.set(x.to - x.from, (stubs.get(x.to - x.from) ?? 0) + 1)
  for (const [length, qty] of [...stubs].sort((x, y) => x[0] - y[0]))
    add({ code: `MICRO-${upright.id}-${length}`, group: 'Estructura', qty, name: `Micro tramo de columna de ${length} mm`, detail: `${upright.name} · suplemento de pórtico triple: va abulonado frente contra frente a la columna del medio, donde llega cada rienda` })

  // vigas: por perfil y largo
  const beams = new Map<string, { qty: number; name: string; length: number; id: string; tope?: boolean }>()
  // penetrable: las que atan las columnas arriba y, con una sola entrada, atrás en cada nivel de riel
  if (s.driveIn) for (const mod of s.modules) {
    const key = `${mod.beam.id}-${mod.width}`, prev = beams.get(key) ?? { qty: 0, name: mod.beam.name, length: mod.width, id: mod.beam.id }
    prev.qty += s.driveIn.topBeams.length + (s.driveIn.through ? 0 : mod.levels.filter((l) => l.hasBeam).length)
    beams.set(key, prev)
  }
  else for (const mod of s.modules)
    for (const lv of mod.levels) {
      if (!lv.hasBeam) continue
      // cada nivel con su perfil (el propio, o el del módulo)
      const b = lv.beam ?? mod.beam
      // con garra tope es otra pieza
      const tope = clawTope(lv.claw), dbl = clawDouble(lv.claw)
      const sfx = `${tope ? '-T' : ''}${dbl ? '-D' : ''}`
      // el par de los costados y, con pórtico triple, la del medio (que suele ser más grande)
      for (const [p, qty] of [[b, DESIGN_RULES.beamsPerLevel], ...(mod.midBeam ? [[mod.midBeam, 1]] : [])] as [typeof b, number][]) {
        const key = `${p.id}-${mod.width}${sfx}`
        const prev = beams.get(key) ?? { qty: 0, name: `${p.name}${tope ? ' · garra tope' : ''}${dbl ? ' · garra doble' : ''}`, length: mod.width, id: `${p.id}${sfx}`, tope }
        prev.qty += qty
        beams.set(key, prev)
      }
    }
  for (const b of [...beams.values()].sort((a, c) => a.length - c.length))
    add({ code: `VIGA-${b.id}-${b.length}`, group: 'Estructura', qty: b.qty, name: b.tope ? `${b.name.replace(' · garra tope', '')} · ${metros(b.length)} · garra tope` : `${b.name} · ${metros(b.length)}`, detail: `Pintada ${colorName(acc.beamColor).toLowerCase()}, con ${b.tope ? 'garras tope' : 'garras normales'} soldadas en ambos extremos` })

  if (s.driveIn) {
    const depth = metros(config.depth), each = `una por columna y nivel, abulonada a la columna · pintada ${colorName(acc.beamColor).toLowerCase()}`
    add({ code: 'MENSULA-DOBLE', group: 'Estructura', qty: counts.armsDouble, name: 'Ménsula doble de penetrable', detail: `Entre dos calles: ${each}` })
    add({ code: 'MENSULA-SIMPLE', group: 'Estructura', qty: counts.armsSingle, name: 'Ménsula simple de penetrable', detail: `En las puntas: ${each}` })
    add({ code: `RIEL-PEN-${config.depth}`, group: 'Estructura', qty: counts.rails, name: `Riel de penetrable · ${depth}`, detail: `Galvanizado, dos por calle y nivel, de punta a punta de la calle (${metros(counts.rails * config.depth)} en total)` })
  }
  add({ code: 'PAS-SEG', group: 'Fijación', qty: counts.safetyPins, name: 'Pasador de seguridad', detail: '2 por viga' })
  add({ code: 'ANC-M12', group: 'Fijación', qty: counts.anchorBolts, name: 'Anclaje al piso M12', detail: `${DESIGN_RULES.anchorBoltsPerPlate} por placa base` })
  const sp = spacerSpec(acc, Math.max(0, ...s.rows.flatMap((r) => r.frames.map((f) => f.height))))
  add({ code: 'DIST-ESP', group: 'Estructura', qty: counts.spacers, name: `Conector entre racks de ${sp.length} mm`, detail: `Espalda con espalda: C de ${sp.width} con alas de 40 y 2 bulones por columna${sp.manual ? `, a ${sp.heights.map((h) => metros(h)).join(', ')} del piso` : ', dos por pórtico'}` })

  const prot = {
    angulo: ['PROT-ANG', 'Protector de columna en V (300 mm)'], u: ['PROT-U', 'Protector de columna en U (300 mm)'],
    poste: ['PROT-POSTE', 'Protector de columna tipo poste'], bajo: ['PROT-BAJO', 'Protector de columna bajo'],
  }[acc.protectorType]
  add({
    code: prot[0], group: 'Accesorios', qty: counts.protectors, name: prot[1],
    detail: `${acc.protectors === 'ends' ? 'En los extremos de cada fila' : s.driveIn ? `En la boca de cada calle${s.driveIn.through ? ', en las dos entradas' : ''}` : 'En cada columna del lado del pasillo'} · ${colorName(acc.protectorColor).toLowerCase()}`,
  })
  // los protectores en V y en U van al piso con 4 brocas de 12 × 70 cada uno
  if (acc.protectorType === 'angulo' || acc.protectorType === 'u')
    add({ code: 'BROCA-12X70', group: 'Fijación', qty: counts.protectors * 4, name: 'Broca de 12 × 70', detail: '4 por protector, al piso' })
  if (acc.guardrailType === 'arco')
    add({ code: 'DEF-ARCO', group: 'Accesorios', qty: counts.guardrails, name: 'Defensa de cabecera en arco', detail: `Para pórtico de ${metros(config.depth)}` })
  // guardarraíl: el de la fila simple cubre un pórtico (1000 con pórtico de 1 m); el del par, los dos y la separación (2300)
  if (acc.guardrailType !== 'arco' && counts.guardrails) {
    const pairs = config.layout.backToBack ? Math.floor(config.layout.rows / 2) : 0
    const single = counts.guardrails - pairs * 2
    const gap = backToBackGapOf(acc), pairLen = 2 * config.depth + gap
    add({ code: `GUARD-${config.depth}`, group: 'Accesorios', qty: single, name: `Guardarraíl de ${config.depth} mm`, detail: '300 de alto, baranda en C de 150 y postes con base, en cada cabecera de fila simple' })
    add({ code: `GUARD-${pairLen}`, group: 'Accesorios', qty: pairs * 2, name: `Guardarraíl de ${pairLen} mm`, detail: `300 de alto: ${config.depth} + ${gap} + ${config.depth}, con apoyo en el medio, en cada cabecera del par espalda con espalda` })
  }
  add({ code: 'CART-FILA', group: 'Accesorios', qty: counts.rowSigns, name: 'Cartel de fila', detail: 'Uno en cada cabecera' })
  if (s.driveIn) add({ code: `GUIA-PEN-${config.depth}`, group: 'Accesorios', qty: counts.floorGuides, name: `Guía de piso de penetrable · ${metros(config.depth)}`, detail: 'Dos por calle, abulonadas al piso' })
  else add({ code: 'GUIA-PISO', group: 'Accesorios', qty: counts.floorGuides, name: 'Guía de piso para autoelevador', detail: `Una por fila, de ${metros(s.totalWidth)}` })
  const cell = `cuadrícula de ${Math.round((acc.meshCell ?? 50) / 10)} × ${Math.round((acc.meshCell ?? 50) / 10)} cm`
  add({ code: 'MALLA-FONDO-NIVEL', group: 'Accesorios', qty: counts.backMeshLevels, name: 'Malla de fondo anticaída (de un nivel)', detail: `${cell} · ` + 'Una por módulo en cada nivel que la lleva, en la cara de atrás' })
  add({ code: 'MALLA-FONDO', group: 'Accesorios', qty: counts.backMesh, name: 'Malla de fondo anticaída', detail: `Una por módulo, en la cara de atrás · ${cell}` })
  add({ code: 'CONEC-SUP', group: 'Accesorios', qty: counts.topTies, name: 'Conector superior', detail: config.layout.backToBack ? 'Une las filas espalda con espalda por arriba' : `Une las filas por arriba del pasillo (${metros(config.layout.aisleWidth)})` })
  const wt = wallTieSpec(acc, Math.max(0, ...s.rows.flatMap((r) => r.frames.map((f) => f.columns[1]))))
  const ends = wt.ends.length === 2 ? 'las dos puntas' : wt.ends[0] === 'left' ? 'la punta izquierda' : 'la punta derecha'
  add({ code: 'CONEC-PARED', group: 'Accesorios', qty: counts.wallTies, name: 'Conector regulable a pared', detail: `Chapa de ${wt.length} × ${wt.width} con ala de 40 y ojales: uno por pórtico de espaldas a una pared${wt.ends.length ? ` y en ${ends} de cada fila` : ''}, ${wt.manual ? `a ${wt.heights.map((h) => metros(h)).join(', ')} del piso` : 'arriba de la columna'}` })
  add({ code: 'CRUZ-ARR', group: 'Accesorios', qty: counts.crossBraces, name: 'Cruz de arriostramiento posterior', detail: `Una cada ${DESIGN_RULES.modulesPerCrossBrace} módulos` })
  add({ code: 'SEP-CRUZ', group: 'Accesorios', qty: counts.crossBraces * 4, name: 'Separador de cruz', detail: 'Cuatro por cruz: la sacan 10 cm detrás del pórtico para que no toque la carga' })
  add({ code: 'CART-CAP', group: 'Accesorios', qty: counts.capacitySigns, name: 'Cartel de capacidad', detail: `Hasta ${fmt(s.levelLoad)} kg por nivel` })
  // pisos: una línea por tipo (cada nivel puede llevar el suyo)
  const bySlats = !!acc.deckSlats || !!acc.levels?.some((l) => l?.slats)
  const deckDetail = bySlats ? 'Las piezas elegidas para cada nivel, en cada módulo' : 'Uno por posición sobre vigas'
  add({ code: 'PISO-MAD', group: 'Accesorios', qty: counts.deckWood, name: 'Entablillado de madera para nivel', detail: deckDetail })
  add({ code: 'PISO-MALLA', group: 'Accesorios', qty: counts.deckMesh, name: 'Piso de malla para nivel', detail: `Una malla entera por nivel y módulo · ${deckDetail} · ${cell}` })
  add({ code: 'PISO-CHAPA', group: 'Accesorios', qty: counts.deckSteel, name: 'Piso de chapa para nivel', detail: deckDetail })
  // tablillas de chapa (planos «Tablillas picking» y «Tablilla ranurada pasarelas»): de viga a viga, de la profundidad del rack
  const perLevel = (w: number) => Math.max(1, Math.floor(config.width / w))
  const slatDetail = (w: number) => `Largo ${metros(config.depth)} (${config.triple ? 'de punta a punta, sobre las tres vigas' : 'de viga a viga'}) · ${bySlats ? 'las elegidas para cada nivel' : `${perLevel(w)} por nivel en un módulo de ${metros(config.width)}`}`
  add({ code: 'TABLILLA-150', group: 'Accesorios', qty: counts.deckSlat150, name: 'Tablilla de selectivo 150 × 30 (chapa)', detail: slatDetail(150) })
  add({ code: 'TABLILLA-200', group: 'Accesorios', qty: counts.deckSlat200, name: 'Tablilla de selectivo 200 × 30 (chapa)', detail: slatDetail(200) })
  add({ code: 'TABLILLA-RAN', group: 'Accesorios', qty: counts.deckSlatRan, name: 'Tablilla ranurada 205 × 50 (pasarela)', detail: `${slatDetail(205)} · ranuras de 25 × 175 cada 50 mm` })
  add({ code: 'ANG-TABLILLA', group: 'Accesorios', qty: counts.slatAngles, name: 'Ángulo para tablillas', detail: 'Uno a lo largo de cada viga cajón o sigma con piso: sujeta la tablilla (28 × 28 × 2; con madera, 15 × 28 × 2; con tablilla ranurada, 50 × 28 × 2)' })
  add({ code: 'TRAV-APOYO', group: 'Accesorios', qty: counts.palletSupports, name: 'Travesaño de apoyo de pallet', detail: acc.supportCount || acc.levels?.some((l) => l?.supports) ? 'Los elegidos para cada nivel, de viga a viga' : `${DESIGN_RULES.supportsPerPallet} por posición, de viga a viga` })
  return lines
}

/** Las piezas de una estantería: columnas, estantes (con el código de la tabla publicada), cruces, chapas y fijación. */
function addShelving(s: RackStructure, add: (l: Omit<MaterialLine, 'unitPrice'>) => void) {
  const { config, counts, accessories: acc } = s
  const paint = (c: string) => (c === 'galvanizado' ? 'galvanizada' : `pintada ${colorName(c).toLowerCase()}`)
  const columns = new Map<number, number>()
  for (const f of s.frames) for (const h of f.columns) columns.set(h, (columns.get(h) ?? 0) + 1)
  for (const [h, qty] of [...columns].sort((a, b) => a[0] - b[0]))
    add({ code: `EST-COL-${h}`, group: 'Estructura', qty, name: `Columna de estantería · ${metros(h)}`, detail: `Perfil ranurado, ${paint(acc.uprightColor)} · los estantes se corren cada ${SHELVING.pitch} mm` })
  const shelves = new Map<string, { qty: number; name: string; detail: string }>()
  for (const mod of s.modules) {
    const id = mod.beam.id, model = shelvesFor(mod.width, config.depth).find((x) => x.code === id)
    const g = shelves.get(id) ?? { qty: 0, name: model ? `Estante ${id} · ${config.depth} × ${mod.width}` : mod.beam.name, detail: `${model ? `Línea ${model.line}, hasta ${model.kg} kg` : `Fuera de la tabla publicada: para ${fmt(config.palletWeight)} kg, a validar`} · ${paint(acc.beamColor)}` }
    g.qty += mod.levels.length
    shelves.set(id, g)
  }
  for (const [id, g] of shelves) add({ code: `EST-${id}`, group: 'Estructura', ...g })
  const sheet = `Pintadas ${colorName(acc.beamColor).toLowerCase()}, una arriba de la otra`
  add({ code: `EST-CRUZ-L-${config.depth}`, group: 'Estructura', qty: counts.sideCrosses, name: `Cruz de costado para ${config.depth} de fondo`, detail: 'Dos planchuelas con un bulón al medio, entre dos estantes' })
  add({ code: `EST-CRUZ-F-${config.width}`, group: 'Estructura', qty: counts.backCrosses, name: `Cruz de fondo para ${config.width} de frente`, detail: `Una fila cada ${SHELVING.backCrossEvery} cuerpos` })
  add({ code: `EST-CHAPA-L-${config.depth}`, group: 'Estructura', qty: counts.sideSheets, name: `Chapa de costado para ${config.depth} de fondo`, detail: sheet })
  add({ code: `EST-CHAPA-F-${config.width}`, group: 'Estructura', qty: counts.backSheets, name: `Chapa de fondo para ${config.width} de frente`, detail: sheet })
  add({ code: 'EST-BULON', group: 'Fijación', qty: counts.shelfBolts, name: 'Bulón con tuerca para estante', detail: `${SHELVING.boltsPerShelf} por estante` })
  add({ code: 'EST-PATIN', group: 'Fijación', qty: counts.uprights, name: 'Patín de columna', detail: 'Uno por columna, apoya en el piso' })
  add({ code: 'CART-FILA', group: 'Accesorios', qty: counts.rowSigns, name: 'Cartel de fila', detail: 'Uno en cada cabecera' })
}

/** Total de la lista si TODAS las líneas tienen precio; si falta alguno, null. */
export function materialsTotal(lines: MaterialLine[]): number | null {
  if (!lines.length || lines.some((l) => l.unitPrice === undefined)) return null
  return lines.reduce((n, l) => n + l.qty * (l.unitPrice ?? 0), 0)
}
