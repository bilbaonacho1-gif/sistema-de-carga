import { describe, expect, it } from 'vitest'
import { PERSON_COLORS, PERSON_DEFAULTS, PERSON_POSES, personLook } from './person'
import { POSES, REST, rigOf } from '../../web/plan/person/pose'

describe('personas', () => {
  it('sin nada elegido, y con datos raros, queda la de siempre', () => {
    expect(personLook(undefined)).toEqual(PERSON_DEFAULTS)
    expect(personLook({ pose: 'volando' as never, helmet: 'rojo', shirt: '#12', tall: Number.NaN })).toEqual(PERSON_DEFAULTS)
    expect(personLook({ helmet: 'no', vest: 'no', tall: 900 })).toMatchObject({ helmet: 'no', vest: 'no', tall: 1500 })
    for (const [k, list] of Object.entries(PERSON_COLORS)) expect(list.map((c) => c.hex)).toContain(PERSON_DEFAULTS[k as 'shirt'])
  })

  it.each(PERSON_POSES.map((p) => p.id))('%s: los pies en el piso y brazos y piernas de su largo', (id) => {
    const { joints: j } = rigOf(id), len = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    for (const s of ['L', 'R']) {
      expect(j[`shoulder${s}`].distanceTo(j[`elbow${s}`])).toBeCloseTo(len(REST.shoulder, REST.elbow), 4)
      expect(j[`elbow${s}`].distanceTo(j[`wrist${s}`])).toBeCloseTo(len(REST.elbow, REST.wrist), 4)
      expect(j[`hip${s}`].distanceTo(j[`knee${s}`])).toBeCloseTo(len(REST.hip, REST.knee), 4)
      // el tobillo llega a donde dice la pose (la pierna alcanza) y nada queda bajo el piso
      const want = (s === 'L' ? POSES[id].legL : POSES[id].legR).to
      expect(j[`ankle${s}`].distanceTo({ x: want[0], y: want[1], z: want[2] } as never)).toBeLessThan(0.03)
      expect(j[`toe${s}`].y).toBeGreaterThan(-0.01)
      // y las rodillas doblan para adelante
      expect(j[`knee${s}`].z).toBeGreaterThan(Math.min(j[`hip${s}`].z, j[`ankle${s}`].z) - 0.03)
    }
  })
})
