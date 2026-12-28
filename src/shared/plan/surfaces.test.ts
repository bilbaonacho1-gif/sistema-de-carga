import { describe, expect, it } from 'vitest'
import { surfaceTexture, TEXTURES } from './surfaces'
import { boxInMeters } from '../../web/plan/textures'

describe('texturas de pared y piso', () => {
  it('sólo valen las que vienen hechas o una subida, con una medida posible', () => {
    expect(surfaceTexture(undefined)).toBeNull()
    expect(surfaceTexture({ id: 'cualquiera', size: 1000 })).toBeNull()
    expect(surfaceTexture({ id: 'ladrillo', size: Number.NaN })).toEqual({ id: 'ladrillo', size: TEXTURES[0].size })
    expect(surfaceTexture({ id: 'ladrillo', size: 5, turn: true })).toEqual({ id: 'ladrillo', size: 200, turn: true })
    expect(surfaceTexture({ id: '4d3874da-60a3-47b3-a4d2-464c54aca565', size: 2000, mirror: true })).toMatchObject({ size: 2000, mirror: true })
  })
  it('en un tabique el dibujo va en metros: a lo largo y para arriba', () => {
    const uv = boxInMeters(6, 3, 0.1, 2).attributes.uv
    const front = [16, 17, 18, 19].map((i) => [uv.getX(i), uv.getY(i)])
    expect(Math.max(...front.map((p) => p[0])) - Math.min(...front.map((p) => p[0]))).toBeCloseTo(6)
    expect(Math.min(...front.map((p) => p[1]))).toBeCloseTo(2)
    expect(Math.max(...front.map((p) => p[1]))).toBeCloseTo(5)
  })
})
