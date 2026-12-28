import { describe, expect, it } from 'vitest'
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
