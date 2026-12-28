/**
 * EL COLOR DE CADA COSA DEL DEPÓSITO: zonas, pasillos, columnas y autoelevador. Cada uno puede llevar
 * el que se quiera; sin elegir, el de siempre. Acá están los de siempre y las cuentas para que, con
 * cualquier color, el borde y el nombre se sigan leyendo sobre el papel o el piso (sin pantalla).
 */
export const TINTS = { zone: '#be1e30', area: '#2f6fb8', aisle: '#f2c230', column: '#7d838a', autoelevador: '#ea8a17' } as const

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const toHex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** Contraste con el blanco: 1 = no se ve, 21 = negro. */
export const contrast = (hex: string) => 1.05 / (luminance(hex) + 0.05)

/** El mismo color, oscurecido lo justo para que contraste con el blanco. */
function darken(hex: string, min: number): string {
  let c = rgb(hex)
  while (contrast(toHex(c)) < min) c = c.map((v) => v * 0.94)
  return toHex(c)
}
/** Para escribir con ese color sobre blanco. */
export const inkOf = (hex: string) => darken(hex, 4.5)
/** Para un borde con ese color: uno muy claro se oscurece un poco para que se vea. */
export const lineOf = (hex: string) => darken(hex, 1.6)
/** Aclarado, para el fondo de un rayado. */
export const paleOf = (hex: string) => toHex(rgb(hex).map((v) => v + (255 - v) * 0.78))
/** La letra que se lee encima de ese color. */
export const inkOn = (hex: string) => (contrast(hex) > 3.2 ? '#ffffff' : '#1f2328')

/** Los colores distintos que hay puestos (`undefined` = el de siempre): es lo que va en las referencias. */
export const tintsIn = (list: { color?: string }[] | undefined): (string | undefined)[] => [...new Set((list ?? []).map((x) => x.color))]
