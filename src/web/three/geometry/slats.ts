/**
 * TABLILLAS de chapa, según los planos de Sistemas de Carga:
 *  - «Tablillas picking» (tablilla de selectivo): 150 o 200 de ancho × 30 de alto; un costado baja y
 *    dobla 10 mm hacia adentro, el otro termina en un dobladillo (gancho) para encastrar con la de al lado;
 *  - «Tablilla ranurada pasarelas»: 205 × 50, con ranuras de 25 × 175 cada 50 mm a lo largo, con el
 *    borde plegado hacia adentro (abajo) y, en los costados, agujeros oblongos de 23 × 8 cada 50.
 * El largo es «a definir»: va de viga a viga (la profundidad del rack).
 * Ejes: x = a lo ancho (centrada), y = arriba (y = 0 apoya en la viga), z = a lo largo (centrada).
 */
import * as THREE from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { DeckKind } from '../../../shared/rack/types'
import { m } from '../materials'
import { sheetOutline, type P } from './beams'
import { cached } from './utils'

/** Extruye un contorno (u = x, v = y, en mm) a lo largo de z, `len` mm, centrado. */
function alongZ(outline: P[], len: number) {
  const shape = new THREE.Shape(outline.map(([u, v]) => new THREE.Vector2(m(u), m(v))))
  return new THREE.ExtrudeGeometry(shape, { depth: m(len), bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -m(len) / 2)
}

/** Un óvalo (ranura con las puntas redondas) de largo `l` y ancho `w`, centrado en (cx, cy), acostado sobre x. */
function stadium(path: THREE.Path, cx: number, cy: number, l: number, w: number, reverse = false) {
  const r = w / 2, a = l / 2 - r
  if (!reverse) {
    path.moveTo(m(cx - a), m(cy - r)); path.lineTo(m(cx + a), m(cy - r))
    path.absarc(m(cx + a), m(cy), m(r), -Math.PI / 2, Math.PI / 2, false)
    path.lineTo(m(cx - a), m(cy + r))
    path.absarc(m(cx - a), m(cy), m(r), Math.PI / 2, (3 * Math.PI) / 2, false)
  } else {
    path.moveTo(m(cx - a), m(cy - r))
    path.absarc(m(cx - a), m(cy), m(r), (3 * Math.PI) / 2, Math.PI / 2, true)
    path.lineTo(m(cx + a), m(cy + r))
    path.absarc(m(cx + a), m(cy), m(r), Math.PI / 2, -Math.PI / 2, true)
    path.lineTo(m(cx - a), m(cy - r))
  }
  return path
}

/** El corte de la tablilla de selectivo (cara de afuera; el espesor va para adentro). */
function selectivoSection(width: number, detailed: boolean): P[] {
  const a = width / 2, h = 30, t = 1.25
  // costado izquierdo: baja y dobla 10 hacia adentro; derecho: baja y vuelve hacia arriba (dobladillo)
  const chain: P[] = [[-a + 10, 0], [-a, 0], [-a, h], [a, h], [a, 2], [a - 4, 2], [a - 4, 9]]
  if (detailed) return sheetOutline(chain.reverse(), t)
  // liviana: sin dobleces, pero con un chaflán arriba de cada lado: así se nota cada tablilla desde lejos (si no, se ve una plancha lisa)
  const c = LIGHT_CHAMFER
  return [[-a + 10, 0], [-a + 10, t], [-a + t, t], [-a + t, h - t], [a - t, h - t], [a - t, 0], [a, 0], [a, h - c], [a - c, h], [-a + c, h], [-a, h - c], [-a, 0]]
}
/** Chaflán de las tablillas livianas (mm): un quiebre de luz que marca el borde de cada una. */
const LIGHT_CHAMFER = 6

function finish(parts: THREE.BufferGeometry[]) {
  for (const g of parts) g.deleteAttribute('uv')
  let g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!
  g = toCreasedNormals(g, (35 * Math.PI) / 180)
  g.computeBoundingSphere()
  return g
}

/** La ranurada con todo el detalle: tapa con ranuras y su borde plegado, esquinas dobladas y costados con agujeros. */
function ranuradaDetailed(len: number) {
  const a = 205 / 2, h = 50, t = 1.6, c = 8, pitch = 50
  const parts: THREE.BufferGeometry[] = []
  // las dos esquinas dobladas (con su radio), 8 mm para cada lado
  parts.push(alongZ(sheetOutline(([[-a, h - c], [-a, h], [-a + c, h]] as P[]).reverse(), t), len))
  parts.push(alongZ(sheetOutline(([[a - c, h], [a, h], [a, h - c]] as P[]).reverse(), t), len))
  // las ranuras: cada 50, repartidas a lo largo
  const n = Math.max(1, Math.floor((len - 30) / pitch))
  const zs = Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * pitch)
  // la tapa (en el plano x-z) con las ranuras de 25 × 175 cruzadas
  const top = new THREE.Shape()
  top.moveTo(m(-a + c), m(-len / 2)); top.lineTo(m(a - c), m(-len / 2)); top.lineTo(m(a - c), m(len / 2)); top.lineTo(m(-a + c), m(len / 2)); top.lineTo(m(-a + c), m(-len / 2))
  for (const z of zs) top.holes.push(stadium(new THREE.Path(), 0, z, 175, 25, true))
  // la forma va en (x, z): se acuesta y se baja el espesor desde arriba
  const lay = (g: THREE.BufferGeometry, y: number) => g.rotateX(Math.PI / 2).translate(0, m(y), 0)
  parts.push(lay(new THREE.ExtrudeGeometry(top, { depth: m(t), bevelEnabled: false, curveSegments: 8 }), h))
  // el borde de cada ranura plegado hacia abajo («plegado interno», 10 mm)
  for (const z of zs) {
    const ring = stadium(new THREE.Shape(), 0, z, 175 + 2 * t, 25 + 2 * t) as THREE.Shape
    ring.holes.push(stadium(new THREE.Path(), 0, z, 175, 25, true))
    parts.push(lay(new THREE.ExtrudeGeometry(ring, { depth: m(10), bevelEnabled: false, curveSegments: 8 }), h - t))
  }
  // los costados (en el plano z-y) con los agujeros oblongos de 23 × 8 a 14 mm del borde de abajo
  for (const side of [-1, 1]) {
    const wall = new THREE.Shape()
    wall.moveTo(m(-len / 2), 0); wall.lineTo(m(len / 2), 0); wall.lineTo(m(len / 2), m(h - c)); wall.lineTo(m(-len / 2), m(h - c)); wall.lineTo(m(-len / 2), 0)
    for (const z of zs) wall.holes.push(stadium(new THREE.Path(), z, 14, 23, 8, true))
    const g = new THREE.ExtrudeGeometry(wall, { depth: m(t), bevelEnabled: false, curveSegments: 6 })
    // forma en (z, y), espesor hacia -x
    g.rotateY(-Math.PI / 2)
    g.translate(side > 0 ? m(a) : m(-a + t), 0, 0)
    parts.push(g)
  }
  return finish(parts)
}

const store = new Map<string, THREE.BufferGeometry>()

/**
 * Una tablilla de chapa de `widthMm` de ancho (150/200 la de selectivo, 205 la ranurada) y `lengthMm`
 * de largo. detailed = con dobleces redondeados, ranuras y agujeros (en el módulo).
 */
export function slatGeometry(kind: Extract<DeckKind, 'tablilla' | 'ranurada'>, widthMm: number, lengthMm: number, detailed: boolean) {
  const len = Math.max(50, Math.round(lengthMm))
  return cached(store, `slat-${kind}-${widthMm}-${len}-${detailed ? 'd' : 'l'}`, () => {
    if (kind === 'ranurada') {
      if (detailed) return ranuradaDetailed(len)
      const a = 205 / 2, t = 1.6, c = LIGHT_CHAMFER
      return finish([alongZ([[-a, 0], [-a, 50 - c], [-a + c, 50], [a - c, 50], [a, 50 - c], [a, 0], [a - t, 0], [a - t, 50 - t], [-a + t, 50 - t], [-a + t, 0]], len)])
    }
    return finish([alongZ(selectivoSection(widthMm, detailed), len)])
  })
}
