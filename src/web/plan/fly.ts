/**
 * VUELO SOBRE EL DEPÓSITO (como un dron): así se maneja siempre la vista 3D del depósito. Los botones
 * de afuera del lienzo le piden a la cámara que avance o retroceda hacia donde se mira, o que vuelva
 * a ver todo. Esto es el puente entre los dos.
 */

/**
 * Se vuela siempre, salvo caminando a pie o viendo un rack solo (ahí la vista gira alrededor del
 * rack, para tocar sus piezas).
 */
export const isFlying = (s: { walk: unknown; isolate: string[] | null }) => !s.walk && !s.isolate?.length
/**
 * Dos maneras de volar, a gusto de cada uno: con la MIRA ("Adelante" va derecho hacia donde se mira) o con
 * FLECHAS (adelante y atrás a la misma altura, y dos flechas aparte para subir y bajar).
 */
export type FlyMode = 'mira' | 'flechas'
export type FlyKey = 'forward' | 'back' | 'left' | 'right' | 'up' | 'down' | 'turnLeft' | 'turnRight'

const AIM_KEYS: Record<string, FlyKey> = { arrowup: 'forward', w: 'forward', arrowdown: 'back', s: 'back', arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', q: 'turnLeft', e: 'turnRight', r: 'up', pageup: 'up', f: 'down', pagedown: 'down' }
/** Las teclas de cada manera: con flechas, las del teclado suben, bajan y giran, y W A S D avanzan. */
export const FLY_KEYS: Record<FlyMode, Record<string, FlyKey>> = {
  mira: AIM_KEYS,
  flechas: { ...AIM_KEYS, arrowup: 'up', arrowdown: 'down', arrowleft: 'turnLeft', arrowright: 'turnRight' },
}

export const flyBridge: {
  /** Mantener apretado (true) o soltar (false) un movimiento. Lo conecta el 3D cuando está a la vista. */
  hold: ((key: FlyKey, on: boolean) => void) | null
  /** Volver a la vista general del depósito. */
  home: (() => void) | null
  /** Un empujón hacia donde se mira (1) o para atrás (-1): lo usan los botones + y −. */
  nudge: ((sign: number) => void) | null
  /** Apuntar al rack: ir hasta el rack elegido (o hasta los racks, si no hay ninguno elegido) y quedar mirándolo. */
  aim: (() => void) | null
  /** Se está arrastrando algo del depósito (un rack, una columna): el arrastre no es para mirar. */
  moving: boolean
} = { hold: null, home: null, nudge: null, aim: null, moving: false }
