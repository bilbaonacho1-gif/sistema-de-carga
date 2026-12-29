import { describe, expect, it } from 'vitest'
import { calculateRackStructure } from './calculateRackStructure'
import { DEFAULT_CONFIGURATION } from './technicalSpecs'
import { cardFaces, sanitizeLoadCard } from './types'

describe('en qué caras va el cartel de peso', () => {
  it('sin elegir nada va en el frente y atrás, y no se guarda', () => {
    expect(cardFaces(undefined)).toEqual(['front', 'back'])
    expect(sanitizeLoadCard({ faces: ['back', 'front'] })).toBeUndefined()
  })
  it('los proyectos guardados antes se ven igual', () => {
    expect(cardFaces({ faces: 'both' })).toEqual(['front', 'back'])
    expect(sanitizeLoadCard({ faces: 'front' })).toEqual({ faces: ['front'] })
    expect(sanitizeLoadCard({ faces: 'all' })?.faces).toHaveLength(4)
  })
  it('se puede poner en una sola cara, la que sea', () => {
    expect(sanitizeLoadCard({ faces: ['back'] })).toEqual({ faces: ['back'] })
    expect(sanitizeLoadCard({ faces: ['right', 'left', 'left', 'techo'] })).toEqual({ faces: ['left', 'right'] })
  })
  it('una lista vacía o rota vuelve a la de siempre', () => {
    expect(cardFaces({ faces: [] })).toEqual(['front', 'back'])
    expect(cardFaces({ faces: 7 })).toEqual(['front', 'back'])
  })
})

describe('el cartel de un pallet solo', () => {
  it('guarda también lo que es igual al de siempre, para que no gane el de todos', () => {
    expect(sanitizeLoadCard({ x: 0.5, y: 0.5, scale: 1 })).toBeUndefined()
    expect(sanitizeLoadCard({ x: 0.5, y: 0.5, scale: 1 }, true)).toEqual({ x: 0.5, y: 0.5, scale: 1 })
    expect(sanitizeLoadCard({ title: 'PESO POR PALLET' }, true)).toEqual({ title: 'PESO POR PALLET' })
  })
  it('se guarda con el pallet, dentro de lo razonable', () => {
    const { config } = calculateRackStructure({ ...DEFAULT_CONFIGURATION, palletLoads: { '0:1': { card: { x: 3, y: 0, scale: 9 } }, '1:0': { card: { x: 'a' } as never } } })
    expect(config.palletLoads).toEqual({ '0:1': { card: { x: 1, y: 0, scale: 2.5 } } })
  })
})
