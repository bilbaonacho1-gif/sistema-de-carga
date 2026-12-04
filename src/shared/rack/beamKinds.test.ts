import { describe, expect, it } from 'vitest'
import { calculateRackStructure } from './calculateRackStructure'
import { BEAM_PROFILES, DEFAULT_CONFIGURATION } from './technicalSpecs'

const base = { ...DEFAULT_CONFIGURATION, height: 6000, levels: 3, floorStorage: true, sections: [] }

describe('tipos de viga de Sistemas de Carga', () => {
  it('la cajón va de 7 a 22 cm, al milímetro, y siempre de 56 de ancho; además hay sigma y Z', () => {
    const cajon = BEAM_PROFILES.filter((b) => b.kind === 'cajon').map((b) => b.height)
    expect(cajon[0]).toBe(70)
    expect(cajon[cajon.length - 1]).toBe(220)
    expect(cajon).toHaveLength(151)
    expect(BEAM_PROFILES.find((b) => b.id === 'V127')?.depth).toBe(56)
    expect(BEAM_PROFILES.some((b) => b.kind === 'sigma')).toBe(true)
    expect(BEAM_PROFILES.some((b) => b.kind === 'zeta')).toBe(true)
  })
  it('los proyectos guardados siguen eligiendo la misma viga (V100 … V160)', () => {
    for (const id of ['V100', 'V120', 'V140', 'V160']) expect(BEAM_PROFILES.find((b) => b.id === id)?.kind).toBe('cajon')
  })
  it('la elección automática sigue entre las cajón de siempre', () => {
    for (const w of [300, 800, 1500, 2500]) {
      const s = calculateRackStructure({ ...base, palletWeight: w })
      expect(['V100', 'V120', 'V140', 'V160']).toContain(s.beam.id)
    }
  })
  it('una cajón de cualquier alto (por ejemplo 127 mm, la del plano) se puede elegir a mano', () => {
    const s = calculateRackStructure({ ...base, beamId: 'V127' })
    expect(s.beam.height).toBe(127)
    expect(s.materials.some((m) => m.name.includes('cajón 127'))).toBe(true)
  })
  it('las Z son las del plano: 30 de ancho, con ángulo para tablilla (96) o para madera (83)', () => {
    const z = BEAM_PROFILES.filter((b) => b.kind === 'zeta')
    expect(z.map((b) => [b.height, b.depth])).toEqual([[96, 30], [83, 30]])
  })
  it('el ángulo para tablillas va en las cajón y sigma con piso, no en la Z', () => {
    const acc = { ...DEFAULT_CONFIGURATION.accessories, decking: 'wood' as const, slatAngle: true }
    const cajon = calculateRackStructure({ ...base, beamId: 'V120', accessories: acc })
    const planes = cajon.rows[0].modules[0].levels.filter((l) => l.hasBeam).length
    expect(cajon.materials.find((m) => m.code === 'ANG-TABLILLA')?.qty).toBe(cajon.rows.length * cajon.rows[0].modules.length * planes * 2)
    const z = calculateRackStructure({ ...base, beamId: 'Z96', accessories: acc })
    expect(z.materials.find((m) => m.code === 'ANG-TABLILLA')).toBeUndefined()
  })
  it('las sigma son las del plano: 100, 130 y 159 de alto × 55', () => {
    const sig = BEAM_PROFILES.filter((b) => b.kind === 'sigma')
    expect(sig.map((b) => [b.height, b.depth])).toEqual([[100, 55], [130, 55], [159, 55]])
  })
  it('los protectores en V y en U llevan 4 brocas de 12 × 70 cada uno', () => {
    for (const protectorType of ['angulo', 'u'] as const) {
      const s = calculateRackStructure({ ...base, accessories: { ...DEFAULT_CONFIGURATION.accessories, protectors: 'all', protectorType } })
      expect(s.materials.find((m) => m.code === 'BROCA-12X70')?.qty).toBe(s.counts.protectors * 4)
    }
    const poste = calculateRackStructure({ ...base, accessories: { ...DEFAULT_CONFIGURATION.accessories, protectors: 'all', protectorType: 'poste' } })
    expect(poste.materials.find((m) => m.code === 'BROCA-12X70')).toBeUndefined()
  })
})
