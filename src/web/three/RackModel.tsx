/**
 * Modelo 3D paramétrico. Se arma SOLO a partir de RackStructure:
 * FILA → TRAMO → BASTIDOR | MÓDULO | BASTIDOR … → NIVEL → POSICIÓN → PALLET
 *
 * Cada pieza tiene una key estable: al agregar posiciones o niveles React monta
 * únicamente las piezas nuevas (que entran animadas) y las existentes se reubican.
 * Cada bastidor usa su propia altura y cada módulo su largo de viga, niveles y viga.
 */
import { deckThickness, levelBackMesh, levelDecking, levelPieces, levelSlats, slatPieceWidth, levelSupportCount, levelSupports, meshByLevel, supportPositions } from '../../shared/rack/levelAccessories'
import { pieceDrag } from './pieceDrag'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { DESIGN_RULES, VISUAL } from '../../shared/rack/technicalSpecs'
import type { BeamProfile, DeckKind, FrameLayout, LevelLayout, ModuleLayout, PositionSlot, RackStructure, RowLayout, RowEnd, LoadCardStyle, PalletType } from '../../shared/rack/types'
import { Animated, LightModel, StillModel } from './Animated'
import { lightBoxesGeometry } from './geometry/light'
import { rollsGeometry } from './geometry/rolls'
import {
  basePlateGeometry, beamGeometry, bracingGeometry, connectorGeometry, boxCenter, boxesGeometry, loadGeometry, palletGeometry, protectorGeometry,
} from './geometry/parts'
import { kindBeamGeometry, slatDrop } from './geometry/beams'
import { slatGeometry } from './geometry/slats'
import { riendasBoltsGeometry, riendasGeometry } from './geometry/bracing'
import { endTieGeometry, guardrailGeometry, spacerGeometry, wallTieGeometry } from './geometry/connectors'
import { backToBackGapOf, spacerSpec, wallTieSpec } from '../../shared/rack/connectors'
import { BRACE, braceLayout, braceRow } from '../../shared/rack/bracingPlan'
import { detailedBaseGeometry, detailedUprightGeometry, useDetailedParts } from './geometry/detailed'
import { lightUprightGeometry, slotTexture, stubBoltsGeometry, stubsGeometry, uprightGeometry } from './geometry/upright'
import { middleAt, tramosOf } from '../../shared/rack/triple'
import { DRIVE_IN, railReach } from '../../shared/rack/driveIn'
import { backOf, crossSpans, sheetsFor, SHELF_POST, SHELVING, sideOf } from '../../shared/rack/shelving'
import { backCrossGeometry, bundlesGeometry, postGeometry, sheetsGeometry, shelfBoltsGeometry, shelfGeometry, sideCrossGeometry } from './geometry/shelving'
import { ARM, armsGeometry, laneGuidesGeometry, railsGeometry, type Arm } from './geometry/driveIn'
import { cardFaces, cardTitle, DEFAULT_LOAD_CARD } from '../../shared/rack/types'
import { tubeMaterial, rollMaterial, boxMaterial, braceMaterial, loadCard, looksYellow, MATERIALS, m, paintHex, paintMaterial, perforatedMaterial, PICK_BLUE, STEEL_DECK, wireMeshMaterial } from './materials'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import { metros } from '../../shared/units'
import { useDesigner } from '../pages/designer/designerStore'
import { loadAt, palletKg, palletNote, WHOLE_LOAD, shapeOf, shelfArea, stackOf, unitHeight } from '../../shared/rack/load'

interface PrevCounts { rows: number; modules: number; levels: number }

/** Pieza elegible del rack: los largueros de un nivel o las columnas. */
export type PickedPart = { kind: 'beam'; module: number; plane: number } | { kind: 'upright'; frame: number }
/**
 * Si está, las piezas del rack se tocan para editarlas (en el plano del depósito, con un rack visto
 * solo). Si no, se usa la elección de vigas del cotizador de un rack.
 */
export const RackPickContext = createContext<{ picked: PickedPart | null; onPick(p: PickedPart): void } | null>(null)
/**
 * En el depósito: los pórticos (índice en la fila) que quedan contra una pared y llevan conector a pared, y
 * las puntas de la fila que quedan contra una pared de costado. null = el módulo solo: la fila de atrás entera
 * y las puntas que se eligieron.
 */
/**
 * Conectores de un rack ubicado en el plano: en qué pórticos va el conector a pared y en qué puntas; a
 * cuánto queda la pared detrás de cada pórtico (para que la chapa llegue hasta ella); y si el par lleva
 * conectores entre racks (desde la barrita se pueden sacar).
 */
export const WallTieFramesContext = createContext<{ frames: number[]; ends: RowEnd[]; gaps?: Record<number, number>; spacers?: boolean } | null>(null)
const hover = {
  onPointerOver: (e: { stopPropagation(): void }) => { e.stopPropagation(); document.body.style.cursor = 'pointer' },
  onPointerOut: () => { document.body.style.cursor = '' },
}
type V3 = [number, number, number]

/** Paso de la cascada al crecer: rápido si se agregan muchos módulos de golpe. */
const cascadeStep = (added: number) => Math.min(0.22, 2.4 / Math.max(1, added))

export function RackModel({ structure }: { structure: RackStructure }) {
  // conteos del render anterior → saber qué piezas son nuevas y escalonar su aparición
  const prev = useRef<PrevCounts>({ rows: 0, modules: 0, levels: 0 })
  const before = prev.current
  useEffect(() => {
    prev.current = { rows: structure.rows.length, modules: structure.modulesPerRow, levels: structure.storageLevels }
  })

  return (
    <group>
      {structure.rows.map((row) => (
        <Row key={row.index} row={row} structure={structure} before={before} />
      ))}
    </group>
  )
}

function Row({ row, structure, before }: { row: RowLayout; structure: RackStructure; before: PrevCounts }) {
  const isNewRow = row.index >= before.rows
  const baseModules = isNewRow ? 0 : before.modules
  const added = Math.max(0, structure.modulesPerRow - baseModules)
  const step = cascadeStep(added)
  const rowDelay = isNewRow ? (row.index - before.rows) * 0.3 : 0
  const rowLength = m(structure.totalWidth)
  const pallets = structure.pallets.filter((p) => p.row === row.index)
  const slots = structure.positions.filter((p) => p.row === row.index)

  return (
    <Animated
      position={[row.facing === 1 ? 0 : rowLength, 0, m(row.zFront)]}
      rotationY={row.facing === 1 ? 0 : Math.PI}
    >
      {row.frames.map((f) => {
        const isNew = isNewRow || f.index > baseModules || (baseModules === 0 && f.index === 0)
        const delay = rowDelay + (f.index === 0 ? 0 : Math.max(0, f.index - 1 - baseModules) * step)
        const Line = structure.shelving ? ShelfPosts : Frame
        return <Line key={f.id} frame={f} row={row} structure={structure} isNew={isNew} delay={delay} />
      })}
      {/* guía en el piso para el autoelevador, a lo largo de la fila del lado del pasillo */}
      {structure.accessories.floorGuide && !structure.driveIn && (
        <mesh material={MATERIALS.plate} position={[rowLength / 2, m(VISUAL.floorGuide.height) / 2, m(VISUAL.floorGuide.offset)]}>
          <boxGeometry args={[rowLength, m(VISUAL.floorGuide.height), 0.06]} />
        </mesh>
      )}
      {row.modules.map((mod) => (
        <Module
          key={mod.id}
          mod={mod}
          structure={structure}
          pallets={pallets.filter((p) => p.module === mod.index)}
          slots={slots.filter((p) => p.module === mod.index)}
          isNew={mod.index >= baseModules}
          delay={rowDelay + (mod.index - baseModules) * step + 0.45}
          prevLevels={before.levels}
        />
      ))}
    </Animated>
  )
}

/* ------------------------------ Barra entre dos puntos ------------------------------ */

const AXIS_Z = new THREE.Vector3(0, 0, 1)

/** Cuánto sale la cruz de arriostramiento detrás del pórtico (los separadores): 10 cm. */
const CROSS_GAP = 0.1

function Bar({ a, b, size = 0.04, material }: { a: V3; b: V3; size?: number; material: THREE.Material }) {
  const key = `${a.join()}|${b.join()}`
  const { position, quaternion, length } = useMemo(() => {
    const va = new THREE.Vector3(...a)
    const vb = new THREE.Vector3(...b)
    const dir = vb.clone().sub(va)
    const len = dir.length()
    return { position: va.add(vb).multiplyScalar(0.5), quaternion: new THREE.Quaternion().setFromUnitVectors(AXIS_Z, dir.normalize()), length: len }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps -- a y b se comparan por valor
  return (
    <mesh position={position} quaternion={quaternion} material={material} castShadow>
      <boxGeometry args={[size, size, length]} />
    </mesh>
  )
}

/* ------------------------------ BASTIDOR ------------------------------ */

function Frame({ frame, row, structure, isNew, delay }: {
  frame: FrameLayout; row: RowLayout; structure: RackStructure; isNew: boolean; delay: number
}) {
  const { config, upright, accessories: acc } = structure
  const D = m(config.depth)
  const H = m(frame.height)
  // con muchos racks juntos, la columna va liviano: los agujeros son una imagen, no miles de caras
  const light = useContext(LightModel) && !upright.shape
  // cada columna con su alto (una puede ser más alta que la otra)
  // en el módulo, la columna y la base modeladas con detalle (cuando terminan de bajar)
  const det = useDetailedParts(upright, !light)
  const colGeo = (h: number) => (det ? detailedUprightGeometry(det, upright, h) : uprightGeometry(upright, h))
  // las riendas: en el módulo, con los dobleces redondeados y sus bulones; con muchos racks, livianas
  // (un pórtico triple son dos tramos, uno atrás del otro, cada uno con las suyas)
  // (y un penetrable, varios pórticos sueltos uno detrás del otro)
  const tramos = tramosOf(config)
  const bays = tramos.map(({ at, depth }) => ({
    z: -m(at),
    braces: light ? bracingGeometry(upright, frame.height, depth, frame.diagonals, frame.horizontals, frame.braceNodes) : riendasGeometry(upright, frame.height, depth, frame.diagonals, frame.horizontals, true, frame.braceNodes),
    bolts: light ? null : riendasBoltsGeometry(upright, frame.height, depth, frame.diagonals, frame.horizontals, frame.braceNodes),
  }))
  // la columna del medio: mira al frente (como la de adelante) o para atrás (como la de atrás)
  const mid = frame.mid && { ...frame.mid, z: -m(middleAt(config)), turn: config.triple?.middle === 'back' ? Math.PI : 0 }
  const lane = structure.driveIn
  const columns: [number, number, number][] = lane ? tramos.flatMap((t) => [[frame.columns[0], -m(t.at), 0], [frame.columns[1], -m(t.at + t.depth), Math.PI]] as [number, number, number][]) : [[frame.columns[0], 0, 0], ...(mid ? [[mid.height, mid.z, mid.turn] as [number, number, number]] : []), [frame.columns[1], -D, Math.PI]]
  // penetrable: las ménsulas de esta línea, según los niveles de riel de la calle de cada lado
  const arms = lane ? laneArms(row.modules[frame.index - 1], row.modules[frame.index], structure) : []
  const plateGeo = det ? detailedBaseGeometry(det, upright) : basePlateGeometry(upright)
  const last = row.frames.length - 1
  const isEnd = frame.index === 0 || frame.index === last
  // el guardarraíl de cabecera ya trae el protector en V de cada columna del pórtico de punta
  const hasProtector = !(acc.guardrails && acc.guardrailType !== 'arco' && isEnd) && (acc.protectors === 'all' || (acc.protectors === 'ends' && isEnd))
  const { backToBack, aisleWidth } = config.layout
  const pairedBehind = backToBack && row.facing === 1 && row.index + 1 < structure.rows.length
  // conector entre racks: su largo es la separación del par, y va a las alturas elegidas (o a 35 % y 70 %)
  const spacer = spacerSpec(acc, frame.height)
  const gapMm = backToBackGapOf(acc), gap = m(gapMm)
  // conectores superiores: unen el par espalda con espalda, o cruzan el pasillo hasta la fila siguiente
  const tieAcross = acc.topTies && !backToBack && row.index + 1 < structure.rows.length
  // conector regulable a pared: en la fila que no tiene otra detrás, y en las puntas elegidas
  const wallCtx = useContext(WallTieFramesContext)
  const wall = wallTieSpec(acc, frame.columns[1])
  // en el plano, el rack ya sabe qué pórticos dan a la pared (en un par, la fila de atrás); en el módulo, la última fila
  const wallTie = wallCtx ? wallCtx.frames.includes(frame.index) && row.index === structure.rows.length - 1
    : !!acc.wallTies && (backToBack ? row.facing === 1 && row.index + 1 >= structure.rows.length : row.index === structure.rows.length - 1)
  const endTie: RowEnd | null = !wallCtx && !acc.wallTies ? null : frame.index === 0 && (wallCtx ? wallCtx.ends : wall.ends).includes('left') ? 'left' : frame.index === last && (wallCtx ? wallCtx.ends : wall.ends).includes('right') ? 'right' : null
  // la chapa llega hasta la pared que tiene detrás (si está al alcance): el ala queda apoyada en ella
  const wallGapMm = wallCtx?.gaps?.[frame.index]
  const wallLen = wallGapMm !== undefined && wallGapMm <= wall.reach ? Math.max(100, Math.round(wallGapMm) + 50) : wall.length
  // el conector superior va arriba de la columna de atrás (la que mira a la otra fila)
  const tieY = m(frame.columns[1]) - 0.12
  // guardarraíl de cabecera: uno por bloque (el par espalda con espalda comparte uno)
  const guard = acc.guardrails && isEnd && row.facing === 1
  const guardDepth = D + (pairedBehind ? D + gap : 0)
  const gOff = m(upright.faceWidth / 2 + VISUAL.arch.tube / 2 + VISUAL.arch.gap) * (frame.index === 0 ? -1 : 1)
  // en el plano del depósito, con el rack visto solo, las columnas se tocan para editarlos
  const pc = useContext(RackPickContext)
  // en el módulo (sin plano): tocar una columna o sus riendas elige la estructura, para editarla a la derecha
  const designerFrame = useDesigner((s) => s.pickedFrame)
  const light0 = useContext(LightModel), still0 = useContext(StillModel)
  const inDesigner = !pc && !light0 && !still0
  const upPicked = pc ? pc.picked?.kind === 'upright' && pc.picked.frame === frame.key : inDesigner && designerFrame
  const upMat = upPicked ? MATERIALS.yellow : paintMaterial(acc.uprightColor)
  const brMat = upPicked ? MATERIALS.yellow : braceMaterial(acc.uprightColor)
  const guardMat = paintMaterial(acc.protectorColor)
  // las riendas se ubican arrastrando sus nudos (un rack del depósito visto solo)
  const braceCtx = useContext(BraceDragContext)
  const braceNodes = braceCtx ? braceLayout(frame.height, frame.diagonals, frame.horizontals, frame.braceNodes).nodes : null
  const pickUp = pc ? { onClick: (e: { stopPropagation(): void }) => { e.stopPropagation(); pc.onPick({ kind: 'upright', frame: frame.key }) }, ...hover }
    : inDesigner ? { onClick: (e: { stopPropagation(): void; delta?: number }) => { if ((e.delta ?? 0) > 5) return; e.stopPropagation(); const st = useDesigner.getState(); st.pickFrame(!st.pickedFrame) }, ...hover } : {}

  return (
    <Animated position={[m(frame.x), 0, 0]} appear={isNew ? 'grow-y' : 'none'} delay={delay} duration={0.6}>
      {columns.map(([h, z, turn], i) => {
        if (!light) return <mesh key={i} geometry={colGeo(h)} material={upMat} position={[0, 0, z]} rotation-y={turn} castShadow {...pickUp} />
        const g = lightUprightGeometry(upright, h)
        return (
          <group key={i} position={[0, 0, z]} rotation-y={turn}>
            <mesh geometry={g.body} material={upMat} castShadow {...pickUp} />
            <mesh geometry={g.plates} material={perforatedMaterial(upMat, slotTexture())} castShadow {...pickUp} />
          </group>
        )
      })}
      {bays.map((b, i) => (
        <group key={`t${i}`} position-z={b.z}>
          <mesh geometry={b.braces} material={brMat} castShadow {...pickUp} />
          {b.bolts && <mesh geometry={b.bolts} material={MATERIALS.galvanized} />}
        </group>
      ))}
      {/* pórtico triple: los micro tramos, frente contra frente con la columna del medio (miran para el otro lado) */}
      {mid && mid.stubs.length > 0 && (
        <group position={[0, 0, mid.z]} rotation-y={mid.turn + Math.PI}>
          <mesh geometry={stubsGeometry(upright, mid.stubs, !light)} material={upMat} castShadow {...pickUp} />
          {!light && <mesh geometry={stubBoltsGeometry(upright, mid.stubs)} material={MATERIALS.galvanized} />}
        </group>
      )}
      {braceNodes && <BraceHandles nodes={braceNodes} height={frame.height} faceWidth={upright.faceWidth} frameKey={frame.key} />}
      {/* las bases del pórtico: una por columna (alguna puede faltar) */}
      {(lane ? tramos : [{ at: 0, depth: config.depth }]).map((t) => (
        <group key={`b${t.at}`}>
          {frame.bases[0] && <mesh geometry={plateGeo} material={MATERIALS.painted} position={[0, 0, -m(t.at)]} />}
          {frame.bases[1] && <mesh geometry={plateGeo} material={MATERIALS.painted} position={[0, 0, -m(t.at + t.depth)]} rotation-y={Math.PI} />}
        </group>
      ))}
      {arms.length > 0 && <mesh geometry={armsGeometry(upright, tramos, arms, paintHex(acc.beamColor), !light)} material={MATERIALS.painted} castShadow />}
      {/* con dos entradas, los protectores van en las dos bocas */}
      {hasProtector && lane?.through && <mesh geometry={protectorGeometry(upright, acc.protectorType, paintHex(acc.protectorColor))} material={MATERIALS.painted} position={[0, 0, -D]} rotation-y={Math.PI} castShadow />}
      {mid?.base && <mesh geometry={plateGeo} material={MATERIALS.painted} position={[0, 0, mid.z]} rotation-y={mid.turn} />}
      {hasProtector && <mesh geometry={protectorGeometry(upright, acc.protectorType, paintHex(acc.protectorColor))} material={MATERIALS.painted} castShadow />}
      {/* conectores entre racks (plano «Conector entre racks»): C de 110 abulonada a las dos columnas */}
      {pairedBehind && wallCtx?.spacers !== false && [...spacer.heights.map((h) => m(h)), ...(acc.topTies && !spacer.manual ? [tieY - m(spacer.width) / 2] : [])].map((y) => (
        <mesh key={y} geometry={spacerGeometry(gapMm, paintHex(acc.beamColor), spacer.width)} material={MATERIALS.painted} position={[0, y, -D]} castShadow />
      ))}
      {wallTie && wall.heights.map((h) => <mesh key={h} geometry={wallTieGeometry(upright, paintHex(acc.beamColor), wallLen, wall.width)} material={MATERIALS.painted} position={[0, m(h), -D]} castShadow />)}
      {/* en la punta de la fila: la misma chapa, del frente de la columna de la cabecera hacia la pared de costado */}
      {endTie && wall.heights.map((h) => <mesh key={h} geometry={endTieGeometry(upright, paintHex(acc.beamColor), endTie === 'left' ? -1 : 1, wall.length, wall.width)} material={MATERIALS.painted} position={[0, m(h), 0]} castShadow />)}
      {tieAcross && <Bar a={[0, tieY, -D + 0.03]} b={[0, tieY, -D - m(aisleWidth) - 0.03]} size={0.05} material={paintMaterial(acc.beamColor)} />}
      {/* cartel de fila en cada cabecera: chapa blanca con una franja, mirando hacia afuera */}
      {acc.rowSigns && isEnd && (
        <group position={[(frame.index === 0 ? -1 : 1) * (m(upright.faceWidth) / 2 + 0.012), Math.min(m(VISUAL.rowSign.elevation), H - 0.25), -D / 2]} rotation-y={Math.PI / 2}>
          <mesh material={MATERIALS.plate}><boxGeometry args={[m(VISUAL.rowSign.width), m(VISUAL.rowSign.height), 0.006]} /></mesh>
          {[-1, 1].map((k) => <mesh key={k} material={MATERIALS.brace} position={[0, 0, k * 0.004]}><boxGeometry args={[m(VISUAL.rowSign.width) * 0.5, m(VISUAL.rowSign.height) * 0.5, 0.003]} /></mesh>)}
        </group>
      )}
      {guard && (acc.guardrailType === 'arco' ? <ArchGuard x={gOff} depth={guardDepth} material={guardMat} />
        : <mesh geometry={guardrailGeometry(config.depth, pairedBehind ? gapMm : null, frame.index === 0 ? -1 : 1, paintHex(acc.protectorColor), upright)} material={MATERIALS.painted} castShadow />)}
    </Animated>
  )
}

/** Las ménsulas de una línea de columnas: en cada altura de riel, para qué lados sale y cuánto (hasta la punta del riel). */
function laneArms(left: ModuleLayout | undefined, right: ModuleLayout | undefined, s: RackStructure): Arm[] {
  const by = new Map<number, Arm>()
  for (const [mod, side] of [[left, 'left'], [right, 'right']] as const) {
    if (!mod) continue
    const reach = railReach(mod.width, (mod.own?.pallet ?? s.pallet).front)
    for (const lv of mod.levels) if (lv.hasBeam) by.set(lv.elevation, { ...(by.get(lv.elevation) ?? { y: lv.elevation, left: 0, right: 0 }), [side]: reach })
  }
  return [...by.values()].sort((a, b) => a.y - b.y)
}

/** Estantería: una línea de columnas (la de adelante y la de atrás) con lo que cierra su costado: cruces o chapas. */
function ShelfPosts({ frame, row, structure, isNew, delay }: { frame: FrameLayout; row: RowLayout; structure: RackStructure; isNew: boolean; delay: number }) {
  const { config, accessories: acc } = structure, shelving = structure.shelving!
  const light = useContext(LightModel)
  const D = m(config.depth), half = m(SHELF_POST.faceWidth) / 2, last = row.frames.length - 1
  const isEnd = frame.index === 0 || frame.index === last, out = frame.index === 0 ? -1 : 1
  const mod = row.modules[frame.index] ?? row.modules[frame.index - 1]
  const side = sideOf(shelving, isEnd)
  const post = postGeometry(frame.height, !light), mat = paintMaterial(acc.uprightColor)
  return (
    <Animated position={[m(frame.x), 0, 0]} appear={isNew ? 'grow-y' : 'none'} delay={delay} duration={0.6}>
      <mesh geometry={post} material={mat} castShadow />
      <mesh geometry={post} material={mat} position={[0, 0, -D]} rotation-y={Math.PI} castShadow />
      {/* en las puntas, por afuera; entre dos cuerpos, por el medio de la columna */}
      {side === 'cross' && mod && <mesh geometry={sideCrossGeometry(config.depth, crossSpans(mod.levels, mod.height))} material={MATERIALS.brace} position={[isEnd ? out * (half + 0.004) : 0, 0, 0]} castShadow />}
      {side === 'sheet' && <mesh geometry={sheetsGeometry(config.depth, frame.height, sheetsFor(frame.height))} material={paintMaterial(acc.beamColor)} position={[isEnd ? out * (half + 0.002) : 0, 0, 0]} rotation-y={Math.PI / 2} castShadow />}
      {acc.rowSigns && isEnd && (
        <group position={[out * (half + 0.012), Math.min(m(VISUAL.rowSign.elevation), m(frame.height) - 0.25), -D / 2]} rotation-y={Math.PI / 2}>
          <mesh material={MATERIALS.plate}><boxGeometry args={[Math.min(m(VISUAL.rowSign.width), D * 0.8), m(VISUAL.rowSign.height), 0.006]} /></mesh>
        </group>
      )}
    </Animated>
  )
}

/** Estantería: lo que cierra el fondo de un cuerpo. */
function ShelfBack({ structure, mod }: { structure: RackStructure; mod: ModuleLayout }) {
  const { config, accessories: acc } = structure, kind = backOf(structure.shelving!, mod.key)
  if (kind === 'cross') return <mesh geometry={backCrossGeometry(mod.width, config.depth, crossSpans(mod.levels, mod.height))} material={MATERIALS.brace} castShadow />
  if (kind === 'sheet') return <mesh geometry={sheetsGeometry(mod.width, mod.height, sheetsFor(mod.height))} material={paintMaterial(acc.beamColor)} position={[0, 0, -m(config.depth) - 0.002]} castShadow />
  return null
}

/** Un estante, con sus bulones: se toca y se arrastra como una viga para cambiar su altura. */
function ShelfLevel({ structure, mod, plane }: { structure: RackStructure; mod: ModuleLayout; plane: number }) {
  const light = useContext(LightModel), depth = structure.config.depth
  const { picked, pick, live, handlers, dragging, shift } = useLevel(mod, plane, SHELVING.lip, SHELVING.pitch, mod.height)
  return (
    <group position-y={shift}>
      {live !== null && <LevelTip mod={mod} plane={plane} live={live} drop={SHELVING.lip} />}
      <mesh geometry={shelfGeometry(mod.width, depth, !light)} material={picked ? MATERIALS.yellow : paintMaterial(structure.accessories.beamColor)} castShadow receiveShadow onClick={pick} {...handlers}
        onPointerOver={(e) => { e.stopPropagation(); if (!dragging()) document.body.style.cursor = handlers.onPointerDown ? 'ns-resize' : 'pointer' }} onPointerOut={() => { if (!dragging()) document.body.style.cursor = '' }} />
      {!light && <mesh geometry={shelfBoltsGeometry(mod.width, depth)} material={MATERIALS.galvanized} />}
    </group>
  )
}

/** Los dos rieles de un nivel de la calle: se tocan, como una viga, para cambiar su altura. */
function RailLevel({ structure, mod, plane }: { structure: RackStructure; mod: ModuleLayout; plane: number }) {
  const { picked, pick, live, handlers, dragging, shift } = useLevel(mod, plane, DRIVE_IN.drop)
  return (
    <group position-y={shift}>
      {live !== null && <LevelTip mod={mod} plane={plane} live={live} drop={DRIVE_IN.drop} />}
      <mesh geometry={railsGeometry(mod.width, structure.config.depth, railReach(mod.width, structure.pallet.front))} material={picked ? MATERIALS.yellow : MATERIALS.galvanized} castShadow onClick={pick} {...handlers}
        onPointerOver={(e) => { e.stopPropagation(); if (!dragging()) document.body.style.cursor = handlers.onPointerDown ? 'ns-resize' : 'pointer' }} onPointerOut={() => { if (!dragging()) document.body.style.cursor = '' }} />
    </group>
  )
}

/**
 * Lo que ata las columnas de una calle: arriba, una viga en cada pórtico y otra en la última columna; atrás,
 * si se entra por un solo lado, una más por nivel (abajo de la ménsula). Y las guías del piso.
 */
function LaneTies({ structure, mod }: { structure: RackStructure; mod: ModuleLayout }) {
  const { upright, accessories: acc, config } = structure
  const lane = structure.driveIn!
  const still = useContext(StillModel)
  const beam = mod.beam, own = beam.kind && !beam.shape
  const front = own ? kindBeamGeometry(beam, false, still) : beamGeometry(beam), back = own ? kindBeamGeometry(beam, true, still) : front
  const color = paintHex(acc.beamColor)
  const left = connectorGeometry(-1, upright, beam, color, 'normal'), right = connectorGeometry(1, upright, beam, color, 'normal')
  const W = m(mod.width), bh = m(beam.height), bd = m(beam.depth), D = m(config.depth), H = m(mod.height) - 0.004
  const mat = paintMaterial(acc.beamColor)
  const ties: { y: number; z: number; back: boolean }[] = [
    ...lane.topBeams.map((at) => ({ y: H, z: -m(at), back: at >= config.depth })),
    ...(lane.through ? [] : mod.levels.filter((l) => l.hasBeam).map((l) => ({ y: m(l.elevation - ARM.height - ARM.below - 20), z: -D, back: true }))),
  ]
  return (
    <>
      {ties.map((t, i) => (
        <group key={i} position={[0, t.y, t.z]}>
          <mesh geometry={t.back ? back : front} material={mat} position={[W / 2, -bh / 2, (bd / 2 + 0.003) * (t.back ? 1 : -1)]} scale={[W - 0.01, 1, 1]} castShadow />
          <mesh geometry={t.back ? right : left} material={MATERIALS.painted} rotation-y={t.back ? Math.PI : 0} />
          <mesh geometry={t.back ? left : right} material={MATERIALS.painted} position={[W, 0, 0]} rotation-y={t.back ? Math.PI : 0} />
        </group>
      ))}
      {acc.floorGuide && <mesh geometry={laneGuidesGeometry(mod.width, config.depth)} material={mat} castShadow />}
    </>
  )
}

/** Defensa en arco: un marco de tubo (dos patas y un travesaño arriba) delante de la cabecera, abulonado al piso. */
function ArchGuard({ x, depth, material }: { x: number; depth: number; material: THREE.Material }) {
  const h = m(VISUAL.arch.height), t = m(VISUAL.arch.tube)
  const z0 = 0.06, z1 = -depth - 0.06
  return (
    <group position={[x, 0, 0]}>
      {[z0, z1].map((z) => (
        <group key={z}>
          <mesh material={material} position={[0, h / 2, z]} castShadow><boxGeometry args={[t, h, t]} /></mesh>
          <mesh material={material} position={[0, 0.004, z]}><boxGeometry args={[t + 0.1, 0.008, t + 0.1]} /></mesh>
        </group>
      ))}
      <mesh material={material} position={[0, h - t / 2, (z0 + z1) / 2]} castShadow><boxGeometry args={[t, t, z0 - z1 + t]} /></mesh>
      <mesh material={material} position={[0, h * 0.45, (z0 + z1) / 2]} castShadow><boxGeometry args={[t * 0.7, t * 0.7, z0 - z1]} /></mesh>
    </group>
  )
}

/* ------------------------------ MÓDULO ------------------------------ */

function Module({ mod, structure: whole, pallets, slots, isNew, delay, prevLevels }: {
  mod: ModuleLayout; structure: RackStructure; pallets: PositionSlot[]; slots: PositionSlot[]; isNew: boolean; delay: number; prevLevels: number
}) {
  // un módulo armado con otro módulo del proyecto (B, C…) se dibuja con su pallet, su carga y sus accesorios
  const structure = useMemo(() => (mod.own ? { ...whole, config: mod.own.config, accessories: mod.own.accessories, pallet: mod.own.pallet } : whole), [whole, mod.own])
  // ¿es el primer render del módulo? (sus niveles entran con él, no por separado)
  const firstRender = useRef(true)
  useEffect(() => { firstRender.current = false }, [])
  const mounting = firstRender.current
  const { config, accessories: acc, pallet } = structure
  // con muchos racks juntos, las tablillas van sin ranuras ni dobleces
  const lightDeck = useContext(LightModel)
  const W = m(mod.width)
  const D = m(config.depth)
  const levelDelay = (lv: LevelLayout) => (mounting ? 0 : Math.max(0, lv.index - prevLevels) * 0.15)
  const beamLevels = mod.levels.filter((lv) => lv.hasBeam)
  const cross = acc.crossBracing && mod.index % DESIGN_RULES.modulesPerCrossBrace === 0
  const H = m(mod.height)

  return (
    <Animated position={[m(mod.xStart), 0, 0]}>
      {/* las vigas crecen de izquierda a derecha cuando el módulo es nuevo */}
      <Animated position={[0, 0, 0]} appear={isNew ? 'grow-x' : 'none'} delay={delay} duration={0.5}>
        {beamLevels.map((lv, plane) => (
          <Animated key={lv.index} position={[0, m(lv.elevation), 0]} appear={mounting ? 'none' : 'drop'} delay={levelDelay(lv)}>
            {whole.shelving ? <ShelfLevel structure={structure} mod={mod} plane={plane} /> : whole.driveIn ? <RailLevel structure={structure} mod={mod} plane={plane} /> : <BeamLevel structure={structure} mod={mod} plane={plane} />}
            {/* el piso y los travesaños de este nivel (cada nivel puede llevar lo suyo) */}
            {levelDecking(acc, plane) !== 'none' && (() => {
              const t = m(VISUAL.deck.thickness), n = levelSlats(acc, plane)
              // en la viga Z la tablilla va metida en el escalón, y con ángulo arriba de la cajón o la sigma: en los dos
              // casos el piso termina 2 mm antes del ala parada de cada lado (el ala va 3 adentro del frente y tiene 2 de
              // chapa, así que son 7 por lado; vale para tablillas, madera y cualquier nivel). Sin nada que lo sujete, 10 por lado.
              const pb = lv.beam ?? mod.beam, drop = m(slatDrop(pb)), withAngle = acc.slatAngle && drop === 0 && levelDecking(acc, plane) !== 'mesh', Dz = drop > 0 || withAngle ? D - 0.014 : D - 0.02
              const angle = withAngle ? <SlatAngles W={W} D={D} beam={pb} color={acc.beamColor} deck={levelDecking(acc, plane)} /> : null
              // el piso de malla es la misma malla de alambre que la de fondo: cuadraditos de 5 × 5 cm
              if (levelDecking(acc, plane) === 'mesh') {
                const pieces = Math.max(1, n), pitch = (W - 0.02) / pieces, gap = pieces > 1 ? Math.min(0.03, pitch * 0.12) : 0
                return Array.from({ length: pieces }, (_, i) => (
                  <mesh key={i} material={wireMeshMaterial(pitch - gap, D - 0.02, m(acc.meshCell ?? 50))} position={[0.01 + pitch * (i + 0.5), t / 2, -D / 2]} rotation-x={-Math.PI / 2} renderOrder={2}>
                    <planeGeometry args={[pitch - gap, D - 0.02]} />
                  </mesh>
                ))
              }
              // tablillas de chapa (selectivo o ranurada): de su medida, de viga a viga, las que entran a lo ancho o las elegidas
              const kind = levelDecking(acc, plane)
              if (kind === 'tablilla' || kind === 'ranurada') {
                const wMm = slatPieceWidth(acc, kind), count = levelPieces(acc, plane, mod.width, mod.palletsAcross)
                const geo = slatGeometry(kind, wMm, (Dz * 1000), !lightDeck)
                // pegadas entre sí (encastran una con otra): reparten el ancho de la viga, sin huecos
                const pitch = W / count, sx = Math.max(0.5, (pitch - (lightDeck && kind === 'ranurada' ? 0.002 : 0.0005)) / m(wMm))
                return <>{angle}{Array.from({ length: count }, (_, i) => (
                  <mesh key={i} geometry={geo} material={MATERIALS.galvanized} position={[pitch * (i + 0.5), -drop, -D / 2]} scale={[sx, 1, 1]} receiveShadow castShadow />
                ))}</>
              }
              const mat = levelDecking(acc, plane) === 'wood' ? MATERIALS.wood : STEEL_DECK
              // una sola pieza de punta a punta o, si se eligió la cantidad, esa cantidad de piezas una al lado de la otra
              if (n < 2) return <>{angle}<mesh material={mat} position={[W / 2, t / 2 - drop, -D / 2]} receiveShadow><boxGeometry args={[W - 0.02, t, Dz]} /></mesh></>
              // separadas: cada tablilla se ve por su lado (también mirando de arriba)
              const pitch = (W - 0.02) / n, gap = 0.004
              return <>{angle}{Array.from({ length: n }, (_, i) => (
                <mesh key={i} material={mat} position={[0.01 + pitch * (i + 0.5), t / 2 - drop, -D / 2]} receiveShadow castShadow><boxGeometry args={[pitch - gap, t, Dz]} /></mesh>
              ))}</>
            })()}
            {levelSupports(acc, plane) && (() => {
              // los que se eligieron para el nivel (donde se los ubicó, o repartidos); si no, dos por pallet
              const n = levelSupportCount(acc, plane)
              const xs = n > 0 ? supportPositions(acc, plane, n).map((f) => f * W)
                // (con pórtico triple son los mismos para los dos pallets del fondo: pasan de punta a punta)
                : slots.filter((p) => p.level === lv.index && p.slot < mod.palletsAcross).flatMap((p) => [-1, 1].map((k) => m(p.x - mod.xStart) + k * m(pallet.front) / 3))
              return <Supports xs={xs} W={W} D={D} plane={plane} kind={mod.own?.kind} />
            })()}
          </Animated>
        ))}
        {whole.driveIn && <LaneTies structure={whole} mod={mod} />}
        {whole.shelving && <ShelfBack structure={whole} mod={mod} />}
      </Animated>

      {/* malla de fondo anticaída: en la cara de atrás, desde la primera viga hasta arriba; o nivel por nivel */}
      {!meshByLevel(acc) && acc.backMesh && beamLevels.length > 0 && (() => {
        const y0 = m(beamLevels[0].elevation), h = Math.max(0.3, H - y0 - 0.1)
        return (
          <mesh material={wireMeshMaterial(W - 0.04, h, m(acc.meshCell ?? 50))} position={[W / 2, y0 + h / 2, -D - 0.015]} renderOrder={2}>
            <planeGeometry args={[W - 0.04, h]} />
          </mesh>
        )
      })()}
      {meshByLevel(acc) && beamLevels.map((lv, plane) => {
        if (!levelBackMesh(acc, plane)) return null
        const y0 = m(lv.elevation), y1 = plane + 1 < beamLevels.length ? m(beamLevels[plane + 1].elevation) - 0.02 : Math.max(H - 0.1, y0 + m(lv.loadHeight) + 0.25)
        const h = Math.max(0.2, y1 - y0)
        return (
          <mesh key={`malla${plane}`} material={wireMeshMaterial(W - 0.04, h, m(acc.meshCell ?? 50))} position={[W / 2, y0 + h / 2, -D - 0.015]} renderOrder={2}>
            <planeGeometry args={[W - 0.04, h]} />
          </mesh>
        )
      })}

      {/* la cruz va 10 cm detrás del pórtico, sobre separadores, para no tocar la carga (Gabi) */}
      {cross && <>
        <Bar a={[0.03, 0.25, -D - CROSS_GAP]} b={[W - 0.03, H - 0.2, -D - CROSS_GAP]} size={0.025} material={MATERIALS.brace} />
        <Bar a={[W - 0.03, 0.25, -D - CROSS_GAP]} b={[0.03, H - 0.2, -D - CROSS_GAP]} size={0.025} material={MATERIALS.brace} />
        {([[0.03, 0.25], [W - 0.03, 0.25], [0.03, H - 0.2], [W - 0.03, H - 0.2]] as const).map(([x, y], k) => (
          <Bar key={k} a={[x, y, -D]} b={[x, y, -D - CROSS_GAP]} size={0.035} material={MATERIALS.brace} />
        ))}
      </>}

      {acc.capacitySigns && (
        <group position={[W / 2, m(VISUAL.sign.elevation), 0.03]}>
          <mesh material={MATERIALS.plate}><boxGeometry args={[m(VISUAL.sign.width), m(VISUAL.sign.height), 0.006]} /></mesh>
          <mesh material={MATERIALS.yellow} position={[0, m(VISUAL.sign.height) / 2 - 0.025, 0.004]}><boxGeometry args={[m(VISUAL.sign.width), 0.05, 0.004]} /></mesh>
          <mesh material={MATERIALS.red} position={[0, -0.03, 0.004]}><boxGeometry args={[m(VISUAL.sign.width) * 0.7, 0.03, 0.003]} /></mesh>
        </group>
      )}

      {pallets.map((p) => {
        const lv = mod.levels[p.level]
        const d = mounting
          ? delay + 0.4 + p.level * 0.08 + p.slot * 0.05
          : p.level >= prevLevels ? (p.level - prevLevels) * 0.15 + 0.3 : 0.05 + p.slot * 0.05
        const plane = mod.levels.slice(0, p.level).filter((l) => l.hasBeam).length
        // el pallet apoya arriba del piso (en la viga Z el piso va metido en el escalón: apoya casi al ras)
        const pb = lv.hasBeam ? mod.levels.filter((l) => l.hasBeam)[plane]?.beam ?? mod.beam : mod.beam
        const deckLift = lv.hasBeam && levelDecking(acc, plane) !== 'none' ? Math.max(0, m(deckThickness(levelDecking(acc, plane)) - slatDrop(pb))) : 0
        return (
          <Animated key={p.id} position={[m(p.x - mod.xStart), m(p.elevation) + deckLift, -m(p.depthAt)]} appear="drop" delay={d} duration={0.45}>
            <PalletLoad structure={structure} loadHeight={lv.loadHeight} plane={lv.hasBeam ? plane : -1} slot={p.slot} shelf={lv.manual ? { width: mod.width } : undefined}
              free={lv.clearHeight - pallet.height - deckLift * 1000} />
          </Animated>
        )
      })}
    </Animated>
  )
}

/**
 * Para ubicar los travesaños con el mouse en el 3D (el del módulo, o un rack del depósito visto solo):
 * recibe, para un nivel, dónde quedó cada uno a lo largo de la viga (0 a 1) y de qué módulo del
 * proyecto es (si el módulo está armado con otro que el de la fila). Sin esto, no se arrastran.
 */
export const SupportDragContext = createContext<{ onMove(plane: number, positions: number[], kind?: string): void } | null>(null)
const SUPPORT_PICK = new THREE.MeshStandardMaterial({ color: '#f2c200', metalness: 0.2, roughness: 0.5 })

/** Los travesaños de apoyo de un nivel (de viga a viga). Se arrastran a lo largo de la viga para ubicarlos. */
function Supports({ xs, W, D, plane, kind }: { xs: number[]; W: number; D: number; plane: number; kind?: string }) {
  const ctx = useContext(SupportDragContext)
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null
  const drag = useRef<{ i: number; orbit: boolean } | null>(null)
  const [hot, setHot] = useState<number | null>(null)
  // mientras se arrastra, se mueve sólo acá (liviano); al soltar se guarda
  const [live, setLive] = useState<number[] | null>(null)
  const liveRef = useRef<number[] | null>(null)
  const shown = live ?? xs
  const stop = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current
    if (!d) return
    drag.current = null; pieceDrag.active = false; setHot(null); document.body.style.cursor = ''
    if (controls && d.orbit) controls.enabled = true
    ;(e.target as Element | null)?.releasePointerCapture?.(e.pointerId)
    const moved = liveRef.current
    liveRef.current = null; setLive(null)
    if (moved) ctx!.onMove(plane, moved.map((v) => Math.round((v / W) * 1000) / 1000), kind)
  }
  return (
    <>
      {shown.map((x, i) => (
        <mesh key={i} material={hot === i ? SUPPORT_PICK : MATERIALS.galvanized} position={[x, 0.015, -D / 2]}
          {...(ctx ? {
            onPointerOver: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); if (!drag.current) { setHot(i); document.body.style.cursor = 'ew-resize' } },
            onPointerOut: () => { if (!drag.current) { setHot(null); document.body.style.cursor = '' } },
            onPointerDown: (e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation()
              // la cámara no gira con este arrastre
              const orbit = !!controls?.enabled
              if (controls && orbit) controls.enabled = false
              drag.current = { i, orbit }; pieceDrag.active = true; setHot(i)
              ;(e.target as Element | null)?.setPointerCapture?.(e.pointerId)
            },
            onPointerMove: (e: ThreeEvent<PointerEvent>) => {
              if (drag.current?.i !== i) return
              e.stopPropagation()
              // dónde apunta el mouse sobre el plano del nivel (o, mirando de frente, sobre la cara del rack)
              const parent = e.eventObject.parent!
              const at = e.eventObject.getWorldPosition(new THREE.Vector3())
              const flat = Math.abs(e.ray.direction.y) > 0.35
              const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(flat ? new THREE.Vector3(0, 1, 0) : parent.getWorldDirection(new THREE.Vector3()), at)
              const hit = e.ray.intersectPlane(pl, new THREE.Vector3())
              if (!hit) return
              const nx = Math.max(0.02, Math.min(0.98, parent.worldToLocal(hit).x / W)) * W
              const next = (liveRef.current ?? xs).map((v, k) => (k === i ? nx : v))
              liveRef.current = next; setLive(next)
            },
            onPointerUp: stop, onPointerCancel: stop,
            // (que el clic con el que termina no elija la viga de atrás)
            onClick: (e: ThreeEvent<MouseEvent>) => e.stopPropagation(),
          } : {})}>
          <boxGeometry args={[0.04, 0.03, D]} />
        </mesh>
      ))}
    </>
  )
}

/**
 * Para ubicar las riendas de un pórtico arrastrando sus nudos con el mouse (un rack del depósito visto
 * solo): recibe el número del pórtico y las alturas nuevas de todos sus nudos (mm, de abajo hacia arriba).
 */
export const BraceDragContext = createContext<{ onMove(frameKey: number, nodes: number[]): void } | null>(null)
const NODE_MAT = new THREE.MeshStandardMaterial({ color: '#f2c200', metalness: 0.2, roughness: 0.45 })
const NODE_HOT = new THREE.MeshStandardMaterial({ color: '#ffd84d', emissive: '#7a5c00', emissiveIntensity: 0.5, metalness: 0.2, roughness: 0.4 })

/**
 * Las manijas de los nudos de las riendas: una bolita por nudo, al costado de la columna de adelante.
 * Se arrastran para arriba o para abajo de fila en fila de agujeros (75 mm), sin pasar al nudo vecino.
 */
function BraceHandles({ nodes, height, faceWidth, frameKey }: { nodes: number[]; height: number; faceWidth: number; frameKey: number }) {
  const ctx = useContext(BraceDragContext)!
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null
  const camera = useThree((s) => s.camera)
  const drag = useRef<{ i: number; y0: number; orbit: boolean; moved: boolean } | null>(null)
  const [hot, setHot] = useState<number | null>(null)
  const [live, setLive] = useState<number[] | null>(null)
  const liveRef = useRef<number[] | null>(null)
  const shown = live ?? nodes
  const pointerY = (e: ThreeEvent<PointerEvent>): number | null => {
    const at = e.eventObject.getWorldPosition(new THREE.Vector3())
    const n = camera.getWorldDirection(new THREE.Vector3()); n.y = 0
    if (n.lengthSq() < 1e-4) return null
    const hit = e.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n.normalize(), at), new THREE.Vector3())
    return hit ? hit.y : null
  }
  const stop = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current
    if (!d) return
    drag.current = null; pieceDrag.active = false; setHot(null); document.body.style.cursor = ''
    if (controls && d.orbit) controls.enabled = true
    ;(e.target as Element | null)?.releasePointerCapture?.(e.pointerId)
    const moved = liveRef.current
    liveRef.current = null; setLive(null)
    if (d.moved && moved && moved.some((v, k) => v !== nodes[k])) ctx.onMove(frameKey, moved)
  }
  const x = m(faceWidth) / 2 + 0.03, z = -m(BRACE.boltFromFace)
  return (
    <>
      {shown.map((y, i) => (
        <mesh key={i} material={hot === i ? NODE_HOT : NODE_MAT} position={[x, m(y), z]}
          onPointerOver={(e) => { e.stopPropagation(); if (!drag.current) { setHot(i); document.body.style.cursor = 'ns-resize' } }}
          onPointerOut={() => { if (!drag.current) { setHot(null); document.body.style.cursor = '' } }}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            const y0 = pointerY(e)
            if (y0 === null) return
            e.stopPropagation()
            const orbit = !!controls?.enabled
            if (controls && orbit) controls.enabled = false
            drag.current = { i, y0, orbit, moved: false }; pieceDrag.active = true; setHot(i)
            ;(e.target as Element | null)?.setPointerCapture?.(e.pointerId)
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d || d.i !== i) return
            e.stopPropagation()
            const py = pointerY(e)
            if (py === null) return
            const dy = (py - d.y0) * 1000
            if (!d.moved && Math.abs(dy) < 20) return
            d.moved = true
            // de fila en fila, entre el nudo de abajo y el de arriba (una fila de aire con cada uno)
            const lo = i > 0 ? nodes[i - 1] + BRACE.row : BRACE.first
            const hi = i + 1 < nodes.length ? nodes[i + 1] - BRACE.row : Infinity
            const next = Math.max(lo, Math.min(hi, braceRow(height, nodes[i] + dy)))
            const arr = nodes.map((v, k) => (k === i ? next : v))
            liveRef.current = arr; setLive(arr)
          }}
          onPointerUp={stop} onPointerCancel={stop}
          onClick={(e) => e.stopPropagation()}>
          <sphereGeometry args={[0.028, 14, 10]} />
        </mesh>
      ))}
    </>
  )
}

/**
 * Para subir o bajar una viga arrastrándola con el mouse (el 3D del módulo, o un rack del depósito
 * visto solo): recibe el plano de vigas, la altura nueva (mm, desde el piso) y de qué módulo es.
 */
export const BeamDragContext = createContext<{ onMove(plane: number, elevation: number, module: number): void } | null>(null)

/**
 * Tocar y arrastrar un nivel (una viga, un riel o un estante). `drop`: cuánto baja la pieza desde donde
 * apoya la carga. Arrastrándolo sube o baja de a `pitch`, hasta `top`; al soltar queda a esa altura.
 */
function useLevel(mod: ModuleLayout, plane: number, drop: number, pitch: number = DESIGN_RULES.holePitch, top: number = mod.height - DESIGN_RULES.topMargin) {
  // arrastrar la viga: sube o baja de ranura en ranura (75 mm); al soltar queda a esa altura
  const dragCtx = useContext(BeamDragContext)
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null
  const camera = useThree((s) => s.camera)
  const elevation = mod.levels.filter((l) => l.hasBeam)[plane]?.elevation ?? 0
  const drag = useRef<{ y0: number; orbit: boolean; moved: boolean } | null>(null)
  const justDragged = useRef(false)
  const [live, setLive] = useState<number | null>(null)
  const liveRef = useRef<number | null>(null)
  const pointerY = (e: ThreeEvent<PointerEvent>): number | null => {
    // un plano vertical que pasa por la viga y mira a la cámara: ahí se lee cuánto subió o bajó el mouse
    const at = e.eventObject.getWorldPosition(new THREE.Vector3())
    const n = camera.getWorldDirection(new THREE.Vector3()); n.y = 0
    if (n.lengthSq() < 1e-4) return null
    const hit = e.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n.normalize(), at), new THREE.Vector3())
    return hit ? hit.y : null
  }
  const dragHandlers = dragCtx ? {
    onPointerDown: (e: ThreeEvent<PointerEvent>) => {
      if (e.button !== 0) return
      const y = pointerY(e)
      if (y === null) return
      e.stopPropagation()
      const orbit = !!controls?.enabled
      if (controls && orbit) controls.enabled = false
      drag.current = { y0: y, orbit, moved: false }; pieceDrag.active = true
      ;(e.target as Element | null)?.setPointerCapture?.(e.pointerId)
    },
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      const d = drag.current
      if (!d) return
      e.stopPropagation()
      const y = pointerY(e)
      if (y === null) return
      const dy = (y - d.y0) * 1000
      if (!d.moved && Math.abs(dy) < 25) return
      d.moved = true
      const next = Math.min(top, Math.max(Math.ceil(drop / pitch) * pitch, Math.round((elevation + dy) / pitch) * pitch))
      liveRef.current = next; setLive(next); document.body.style.cursor = 'ns-resize'
    },
    onPointerUp: (e: ThreeEvent<PointerEvent>) => {
      const d = drag.current
      if (!d) return
      drag.current = null; pieceDrag.active = false; document.body.style.cursor = ''
      if (controls && d.orbit) controls.enabled = true
      ;(e.target as Element | null)?.releasePointerCapture?.(e.pointerId)
      const to = liveRef.current
      liveRef.current = null; setLive(null)
      if (d.moved && to !== null && to !== elevation) { justDragged.current = true; window.setTimeout(() => { justDragged.current = false }, 60); dragCtx.onMove(plane, to, mod.key) }
    },
  } : {}
  // tocar una viga la elige para editar su altura (se marca en amarillo)
  const pc = useContext(RackPickContext)
  const designerPicked = useDesigner((s) => s.pickedBeam === plane)
  const picked = pc ? pc.picked?.kind === 'beam' && pc.picked.plane === plane && pc.picked.module === mod.key : designerPicked
  const pick = (e: { stopPropagation(): void }) => {
    e.stopPropagation()
    // (el clic con el que termina un arrastre no es para elegirla)
    if (justDragged.current) return
    if (pc) { pc.onPick({ kind: 'beam', module: mod.key, plane }); return }
    const st = useDesigner.getState(); st.pickBeam(st.pickedBeam === plane ? null : plane)
  }
  return { picked, pick, live, handlers: dragHandlers as Partial<Required<typeof dragHandlers>>, dragging: () => !!drag.current, shift: live !== null ? m(live - elevation) : 0 }
}

/** Mientras se arrastra un nivel: a qué altura está quedando y cuánto queda libre arriba y abajo. */
function LevelTip({ mod, plane, live, drop }: { mod: ModuleLayout; plane: number; live: number; drop: number }) {
  const planes = mod.levels.filter((l) => l.hasBeam)
  const below = plane > 0 ? planes[plane - 1].elevation : 0, up = planes[plane + 1]
  const freeBelow = Math.max(0, Math.round(live - drop - below))
  // (en un riel o un estante, la pieza de arriba baja lo mismo que ésta)
  const freeAbove = Math.max(0, Math.round(up ? up.elevation - (up.beam?.height ?? drop) - live : mod.height - live))
  return (
    <Html center position={[m(mod.width) / 2, 0.02, 0.05]} zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}>
      <div className="beam-tip">
        <strong>{metros(live)}<small>del piso</small></strong>
        <span>↑ libre {metros(freeAbove)}{up ? '' : ' (hasta arriba de la columna)'}</span>
        <span>↓ libre {metros(freeBelow)}{plane === 0 ? ' (hasta el piso)' : ''}</span>
      </div>
    </Html>
  )
}

/** Un plano de carga: viga frontal + viga trasera con sus 4 conectores. */
function BeamLevel({ structure, mod, plane }: { structure: RackStructure; mod: ModuleLayout; plane: number }) {
  const { config, upright } = structure
  // el perfil propio de este plano de vigas, o el del módulo
  const beam = mod.levels.filter((l) => l.hasBeam)[plane]?.beam ?? mod.beam
  const { picked, pick, live, handlers: dragHandlers, dragging, shift } = useLevel(mod, plane, beam.height)
  const W = m(mod.width)
  const D = m(config.depth)
  const bh = m(beam.height)
  const bd = m(beam.depth)
  const still = useContext(StillModel)
  // las vigas de Sistemas de Carga (cajón, sigma, Z) con su corte; la de atrás, espejada (lo de adentro mira al frente)
  const geo = beam.kind && !beam.shape ? kindBeamGeometry(beam, false, still) : beamGeometry(beam)
  const geoBack = beam.kind && !beam.shape ? kindBeamGeometry(beam, true, still) : geo
  const acc = structure.accessories
  const claw = mod.levels.filter((l) => l.hasBeam)[plane]?.claw ?? 'normal'
  const left = connectorGeometry(-1, upright, beam, paintHex(acc.beamColor), claw)
  const right = connectorGeometry(1, upright, beam, paintHex(acc.beamColor), claw)
  // la viga tocada se marca en amarillo (o en celeste si las vigas ya son amarillas)
  const beamMat = picked ? (looksYellow(acc.beamColor) ? PICK_BLUE : MATERIALS.yellow) : paintMaterial(acc.beamColor)
  // la viga va metida en el fondo de la columna, con la cara del pasillo al ras del frente de la columna
  // (detrás de la chapa de la garra, de 3): plano «Vigas sigma y garras», corte A-A
  const zFront = -bd / 2 - 0.003
  const zBack = -D + bd / 2 + 0.003
  // pórtico triple: la viga del medio, enganchada a la columna del medio (del lado para donde mira esa columna).
  // Si las de los costados son Z, va más abajo: el piso pasa por arriba de ella y termina metido en las Z
  const midBeam = mod.midBeam
  const mid = midBeam && (() => {
    const back = config.triple?.middle === 'back'
    const own = midBeam.kind && !midBeam.shape
    return {
      z: -m(middleAt(config)), back, turn: back ? Math.PI : 0,
      y: -m(slatDrop(beam)), bh: m(midBeam.height), bd: m(midBeam.depth),
      geo: own ? kindBeamGeometry(midBeam, back, still) : beamGeometry(midBeam),
      left: connectorGeometry(-1, upright, midBeam, paintHex(acc.beamColor), claw), right: connectorGeometry(1, upright, midBeam, paintHex(acc.beamColor), claw),
    }
  })()
  return (
    <group position-y={shift}>
      {live !== null && <LevelTip mod={mod} plane={plane} live={live} drop={beam.height} />}
      <mesh geometry={geo} material={beamMat} position={[W / 2, -bh / 2, zFront]} scale={[W - 0.01, 1, 1]} castShadow onClick={pick} {...dragHandlers}
        onPointerOver={(e) => { e.stopPropagation(); if (!dragging()) document.body.style.cursor = dragHandlers.onPointerDown ? 'ns-resize' : 'pointer' }} onPointerOut={() => { if (!dragging()) document.body.style.cursor = '' }} />
      <mesh geometry={geoBack} material={beamMat} position={[W / 2, -bh / 2, zBack]} scale={[W - 0.01, 1, 1]} castShadow onClick={pick} {...dragHandlers} />
      <mesh geometry={left} material={MATERIALS.painted} />
      <mesh geometry={right} material={MATERIALS.painted} position={[W, 0, 0]} />
      {/* atrás: la pieza del lado opuesto girada 180° */}
      <mesh geometry={right} material={MATERIALS.painted} position={[0, 0, -D]} rotation-y={Math.PI} />
      <mesh geometry={left} material={MATERIALS.painted} position={[W, 0, -D]} rotation-y={Math.PI} />
      {mid && (
        <group position={[0, mid.y, mid.z]}>
          <mesh geometry={mid.geo} material={beamMat} position={[W / 2, -mid.bh / 2, (mid.bd / 2 + 0.003) * (mid.back ? 1 : -1)]} scale={[W - 0.01, 1, 1]} castShadow onClick={pick} {...dragHandlers} />
          <mesh geometry={mid.back ? mid.right : mid.left} material={MATERIALS.painted} rotation-y={mid.turn} />
          <mesh geometry={mid.back ? mid.left : mid.right} material={MATERIALS.painted} position={[W, 0, 0]} rotation-y={mid.turn} />
        </group>
      )}
    </group>
  )
}

/**
 * El ángulo que sujeta la tablilla arriba de una viga cajón o sigma: un ángulo de 28 de base a lo largo
 * de cada viga, apoyado arriba y con el ala parada del lado de afuera (pasillo adelante, fondo atrás).
 */
function SlatAngles({ W, D, color, deck }: { W: number; D: number; beam: BeamProfile; color: string; deck: DeckKind }) {
  // plano «Vigas sigma y garras»: ángulo 15 × 28 × 2 para madera y 28 × 28 × 2 para tablilla (28 apoyado, el otro parado);
  // con la tablilla ranurada (50 de alto) el ala parada sube a 50, así no queda más alta que el ángulo
  // (el ala parada va 2 mm más alta que la tablilla, así se la ve y no se confunden los bordes)
  const a = 0.028, up = deck === 'wood' ? 0.015 : m(deckThickness(deck) + 2), e = 0.002, L = W - 0.02
  const mat = paintMaterial(color)
  // borde de afuera de cada viga (al ras del frente de la columna, detrás de la chapa de la garra)
  const zOut = [-0.003, -D + 0.003]
  return <>{zOut.map((z, i) => {
    const s = i === 0 ? -1 : 1   // hacia adentro del rack
    return (
      <group key={i}>
        <mesh material={mat} position={[W / 2, e / 2, z + s * a / 2]} castShadow><boxGeometry args={[L, e, a]} /></mesh>
        <mesh material={mat} position={[W / 2, up / 2, z + s * e / 2]} castShadow><boxGeometry args={[L, up, e]} /></mesh>
      </group>
    )
  })}</>
}

/** false = los pallets se dibujan vacíos (sin las cajas ni la carga encima). */
export const ShowLoadContext = createContext(true)
/** true = cada carga lleva su cartel con el peso y el comentario (el módulo y el 3D del depósito). */
export const LoadCardsContext = createContext(false)
/** false = sin los carteles de peso aunque se pueda tocar la carga (se apagan con «Pesos»). */
export const ShowWeightsContext = createContext(true)
/** false = sin el nombre (el comentario) de cada pallet: se apaga aparte del peso. */
export const ShowNotesContext = createContext(true)

/** Para tocar las cajas en el 3D del módulo: cuál está elegida y qué hacer al tocar una. Sin esto (el depósito), no se tocan. */
export const BoxPickContext = createContext<{ picked: { plane: number; n: number; slot?: number } | null; onPick(b: { plane: number; n: number; slot?: number }, at?: THREE.Vector3): void } | null>(null)
/** La mercadería que no entra en su nivel (choca con la viga de arriba): roja. */
const LOAD_OVER = new THREE.MeshStandardMaterial({ color: '#d7263d', roughness: 0.8, emissive: '#7a0d1a', emissiveIntensity: 0.35 })
const BOX_PICK = new THREE.MeshBasicMaterial({ color: '#f2c200', transparent: true, opacity: 0.45, depthTest: false })

const fmtKg = (kg: number) => Math.round(kg).toLocaleString('es-AR')

/**
 * La tarjeta de una carga: el peso y, si tiene, el comentario. Va pegada en las dos caras, la del
 * frente y la de atrás, así se lee también desde el otro lado de la fila (una fila simple vista
 * desde la espalda, o desde el pasillo de atrás). Medidas en mm; `z` es la mitad del fondo y `x`, la
 * del ancho (si la carga sobresale del ancho `w` que tiene el cartel).
 */
function LoadCard({ weight, note, y, z, w, x = w / 2, h, style }: { weight: string; note: string; y: number; z: number; w: number; x?: number; h: number; style?: LoadCardStyle }) {
  // sin peso ni nombre a la vista, no hay cartel
  if (!weight && !note) return null
  const card = loadCard(weight, note, style)
  if (!card) return null
  const st = { ...DEFAULT_LOAD_CARD, ...(style ?? {}) }
  // que entre en la cara: hasta el 70 % del ancho y el 60 % del alto (y el tamaño elegido, sin pasarse de la cara)
  const width = Math.min(Math.min(m(w) * 0.82, m(h) * 0.7 * card.aspect, 1.2) * st.scale, m(w) * 0.96, m(h) * 0.96 * card.aspect)
  const height = width / card.aspect
  // dónde queda en la cara: 0,5 = al medio; corrido hasta el borde sin salirse
  const dx = (st.x - 0.5) * Math.max(0, m(w) - width), dy = (st.y - 0.5) * Math.max(0, m(h) - height)
  const Y = m(y) + dy, Z = m(z) + 0.006, X = m(x) + 0.006
  const geo = <planeGeometry args={[width, height]} />
  // en los costados el cartel tampoco se pasa del fondo de la carga
  const side = Math.min(1, (m(z) * 2 * 0.96) / width), sideX = (st.x - 0.5) * Math.max(0, m(z) * 2 - width * side)
  const faces = cardFaces(style)
  return (
    <>
      {faces.includes('front') && <mesh material={card.mat} position={[dx, Y, Z]} raycast={() => null}>{geo}</mesh>}
      {faces.includes('back') && <mesh material={card.mat} position={[-dx, Y, -Z]} rotation-y={Math.PI} raycast={() => null}>{geo}</mesh>}
      {faces.includes('right') && <mesh material={card.mat} position={[X, Y, -sideX]} rotation-y={Math.PI / 2} scale={side} raycast={() => null}>{geo}</mesh>}
      {faces.includes('left') && <mesh material={card.mat} position={[-X, Y, sideX]} rotation-y={-Math.PI / 2} scale={side} raycast={() => null}>{geo}</mesh>}
    </>
  )
}

/**
 * Lo que va en un lugar del rack: la tarima con su carga (un bloque, o cajas apiladas, cada una con
 * su peso escrito), o los bultos de un estante de carga manual (sin tarima). `plane`: en qué plano de
 * vigas está (-1 = en el piso), porque cada nivel puede llevar su propia carga.
 */
function PalletLoad({ structure, loadHeight: fullHeight, plane, slot = 0, shelf, free = Infinity }: {
  structure: RackStructure; loadHeight: number; plane: number; shelf?: { width: number }
  /** Qué lugar ocupa en su nivel (0 = el primero): cada pallet puede tener su peso y su comentario. */
  slot?: number
  /** Cuánto hay libre arriba de la tarima hasta la viga de arriba: lo que pasa de ahí no entra y va en rojo. */
  free?: number
}) {
  const c = structure.config
  const show = useContext(ShowLoadContext)
  // en el depósito (el modelo que se funde en pocas mallas), la carga liviana: se ve igual, sin lo que queda tapado
  const still = useContext(StillModel)
  const pick = useContext(BoxPickContext)
  // los carteles de peso: en el módulo (donde además se tocan) y en el depósito
  const cards = useContext(LoadCardsContext) || !!pick
  const showW = useContext(ShowWeightsContext), showN = useContext(ShowNotesContext)
  const cardStyle = c.shelving ? { title: cardTitle(true), ...structure.accessories.loadCard } : structure.accessories.loadCard
  const loadHeight = show ? fullHeight : 0
  // estante de carga manual: los bultos van directo sobre el piso del estante, sin tarima
  const manual = !!shelf || c.loadKind === 'manual'
  const area = manual ? shelfArea(c.depth, structure.pallet.front, shelf?.width, !!c.shelving) : null
  const pallet: PalletType = area ? { id: `manual-${area.front}-${area.deep}`, name: 'Carga manual', front: area.front, deep: area.deep, height: 0 } : structure.pallet
  const load = loadAt(c, plane)
  const shape = shapeOf(load, manual)
  const unitH = unitHeight(load, shape)
  // el pallet elegido: sólo ese (cada uno tiene su peso y su comentario)
  const wholePicked = !!pick?.picked && pick.picked.n === WHOLE_LOAD && pick.picked.plane === plane && (pick.picked.slot ?? 0) === slot
  // con cajas o rollos: los que entran en el nivel (sin pasarse del alto libre), agrupados por peso (cada peso, su etiqueta)
  const stack = shape === 'block' ? null : stackOf(pallet, load, shape)
  // (los que no entran no se sacan: van en rojo, atravesando la viga de arriba)
  const drawn = stack && show ? stack.boxes : []
  const fits = (b: { slot: number }) => (b.slot + 1) * unitH <= free
  const groups = new Map<number, typeof drawn>()
  for (const b of drawn) { const k = fits(b) ? (shape === 'rolls' ? 0 : b.kg) : -1; (groups.get(k) ?? groups.set(k, []).get(k)!).push(b) }
  // la caja elegida se marca en todos los pallets que llevan la misma carga
  const sameLoad = !!pick?.picked && (c.levelLoads?.[plane] && plane >= 0 ? plane : -9) === (pick.picked.plane >= 0 && c.levelLoads?.[pick.picked.plane] ? pick.picked.plane : -9)
  const marked = sameLoad ? drawn.find((b) => b.n === pick!.picked!.n) : undefined
  const unitMat = (kg: number) => (kg < 0 ? LOAD_OVER : shape === 'rolls' ? rollMaterial(load.rollColor) : boxMaterial(kg))
  if (manual && loadHeight <= 0 && !stack) return null
  return (
    <group>
      {!manual && <mesh geometry={palletGeometry(pallet)} material={MATERIALS.wood} castShadow />}
      {stack && [...groups].map(([kg, list]) => {
        const rolls = shape === 'rolls'
        const geos = rolls ? [rollsGeometry('tela', stack, unitH, list, drawn, still), rollsGeometry('tubo', stack, unitH, list, drawn, still)]
          : [still ? lightBoxesGeometry(stack, unitH, list, drawn) : boxesGeometry(pallet, stack, unitH, list)]
        // (los rollos son dos mallas: la tela, del color elegido, y el tubo de adentro)
        return geos.map((geo, part) => (
          <mesh key={`${kg}-${part}`} geometry={geo} material={part && kg >= 0 ? tubeMaterial() : unitMat(kg)} position={[0, m(pallet.height), 0]} castShadow={!part}
            onClick={pick ? (e) => {
              if (e.delta > 5 || e.faceIndex == null) return
              e.stopPropagation()
              const n = (geo.userData.numbers as number[])[Math.floor(e.faceIndex / (geo.userData.tris as number))]
              if (n !== undefined) pick.onPick({ plane, n }, e.point.clone())
            } : undefined} />
        ))
      })}
      {stack && marked && (
        <mesh material={BOX_PICK} renderOrder={5} position={boxCenter(stack, unitH, marked).map((v, i) => (i === 1 ? v + m(pallet.height) : v)) as [number, number, number]} raycast={() => null}>
          <boxGeometry args={[m(stack.w) + 0.012, m(unitH) + 0.012, m(stack.d) + 0.012]} />
        </mesh>
      )}
      {!stack && loadHeight > 0 && (
        <mesh geometry={c.shelving ? bundlesGeometry(pallet.front, pallet.deep, loadHeight) : loadGeometry(pallet, loadHeight, still)} material={!manual && loadHeight > free ? LOAD_OVER : MATERIALS.cardboard} position={[0, m(pallet.height), 0]} castShadow
          onClick={pick ? (e) => { if (e.delta > 5) return; e.stopPropagation(); pick.onPick({ plane, n: WHOLE_LOAD, slot }, new THREE.Box3().setFromObject(e.object).getCenter(new THREE.Vector3())) } : undefined} />
      )}
      {/* (con rollos el cartel va pegado a los rollos, no al pallet: si son más largos sobresalen y lo atravesaban) */}
      {/* el bloque dice cuánto pesa y lleva su comentario; con cajas, sólo el comentario (cada caja ya dice su peso) */}
      {cards && show && (!stack || shape === 'rolls') && (stack ? stack.height : loadHeight) > 0 && <LoadCard weight={showW ? `${fmtKg(palletKg(c, plane, slot))} kg` : ''} note={showN ? palletNote(c, plane, slot) : ''} y={pallet.height + (stack ? stack.height : loadHeight) / 2} z={(stack ? stack.rows * stack.d : pallet.deep) / 2} w={stack ? Math.min(pallet.front, stack.cols * stack.w) : pallet.front} x={(stack ? stack.cols * stack.w : pallet.front) / 2} h={stack ? stack.height : loadHeight} style={cardStyle} />}
      {cards && show && stack && shape === 'boxes' && showN && !!palletNote(c, plane, slot) && <LoadCard weight="" note={palletNote(c, plane, slot)} y={pallet.height + stack.height + 140} z={pallet.deep / 2} w={pallet.front} h={400} style={cardStyle} />}
      {!stack && wholePicked && loadHeight > 0 && (
        <mesh material={BOX_PICK} renderOrder={5} position={[0, m(pallet.height) + m(loadHeight) / 2, 0]} raycast={() => null}>
          <boxGeometry args={[m(pallet.front) + 0.02, m(loadHeight) + 0.02, m(pallet.deep) + 0.02]} />
        </mesh>
      )}
    </group>
  )
}
