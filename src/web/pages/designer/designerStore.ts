/** Estado del cotizador 3D (se recuerda en este navegador). */
import { useMemo } from 'react'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { calculateRackStructure } from '../../../shared/rack/calculateRackStructure'
import { fitLane, LOAD_KEYS, withOwnLoads } from '../../../shared/rack/modules'
import { DEFAULT_ACCESSORIES, DEFAULT_CONFIGURATION } from '../../../shared/rack/technicalSpecs'
import type { AccessoryConfig, RackConfiguration, RackSection, RackStructure, WarehouseLayout } from '../../../shared/rack/types'
import type { CameraPreset, CameraView } from '../../three/types'

const safeStorage = {
  getItem: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  setItem: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* sin memoria */ } },
  removeItem: (k: string) => { try { localStorage.removeItem(k) } catch { /* sin memoria */ } },
}

export const STEPS = ['producto', 'medidas', 'carga', 'estructura', 'accesorios', 'resumen'] as const
export type StepId = (typeof STEPS)[number]

interface DesignerState {
  config: RackConfiguration
  productId: string
  /** 'guiado' = un paso por vez con ayuda; 'todo' = todas las opciones juntas. */
  mode: 'guiado' | 'todo'
  step: StepId
  showDimensions: boolean
  view: CameraView
  viewRequest: number
  update(patch: Partial<RackConfiguration>): void
  updateLayout(patch: Partial<WarehouseLayout>): void
  updateAccessories(patch: Partial<AccessoryConfig>): void
  /** Pasa a tramos (partiendo del rack actual) o vuelve a un rack uniforme. */
  setSections(sections: RackSection[]): void
  updateSection(index: number, patch: Partial<RackSection>): void
  addSection(): void
  duplicateSection(index: number): void
  removeSection(index: number): void
  /** Abre una configuración guardada (por ejemplo, la de un pedido de presupuesto). */
  load(config: RackConfiguration): void
  reset(): void
  setProduct(id: string): void
  setMode(mode: 'guiado' | 'todo'): void
  goTo(step: StepId): void
  setView(v: CameraPreset): void
  releaseView(): void
  toggleDimensions(): void
  /** Plano de vigas tocado en el 3D (0 = el de más abajo), para editar su altura. */
  pickedBeam: number | null
  pickBeam(i: number | null): void
  /** La caja tocada en el 3D del módulo: en qué plano de vigas está su pallet (-1 = en el piso) y su número. */
  /** La caja elegida (n = su número) o, con n = -1, un pallet entero: el del `slot` de ese plano. */
  pickedBox: { plane: number; n: number; slot?: number } | null
  pickBox(b: { plane: number; n: number; slot?: number } | null): void
  /** Los pórticos (columnas y riendas) tocados en el 3D del módulo: se editan todos juntos. */
  pickedFrame: boolean
  pickFrame(v: boolean): void
  /** De qué nivel se está editando la carga en el panel (null = la de todos). */
  loadLevel: number | null
  setLoadLevel(k: number | null): void
}

const withSections = (c: RackConfiguration, fn: (s: RackSection[]) => RackSection[]): RackConfiguration =>
  ({ ...c, sections: fn([...(c.sections ?? [])]) })

export const useDesigner = create<DesignerState>()(
  persist(
    (set) => ({
      config: DEFAULT_CONFIGURATION,
      productId: 'selectivo',
      mode: 'guiado',
      step: 'producto',
      showDimensions: true,
      view: 'iso',
      viewRequest: 0,
      // (se elige una cosa por vez: una viga, un pallet o caja, o la estructura)
      pickedBeam: null,
      pickBeam: (pickedBeam) => set(pickedBeam === null ? { pickedBeam } : { pickedBeam, pickedFrame: false }),
      pickedBox: null,
      pickBox: (pickedBox) => set(pickedBox === null ? { pickedBox } : { pickedBox, pickedFrame: false }),
      pickedFrame: false,
      pickFrame: (pickedFrame) => set(pickedFrame ? { pickedFrame, pickedBeam: null, pickedBox: null } : { pickedFrame }),
      loadLevel: null,
      setLoadLevel: (loadLevel) => set({ loadLevel, pickedBox: null }),
      update: (patch) => set((s) => ({ config: fitLane(s.config, { ...(LOAD_KEYS.some((k) => k in patch) ? withOwnLoads(s.config) : s.config), ...patch }) })),
      updateLayout: (patch) => set((s) => ({ config: { ...s.config, layout: { ...s.config.layout, ...patch } } })),
      updateAccessories: (patch) => set((s) => ({ config: { ...s.config, accessories: { ...DEFAULT_ACCESSORIES, ...s.config.accessories, ...patch } } })),
      setSections: (sections) => set((s) => ({ config: { ...s.config, sections } })),
      updateSection: (i, patch) => set((s) => ({ config: withSections(s.config, (list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x))) })),
      addSection: () => set((s) => ({
        config: withSections(s.config, (list) => {
          const last = list[list.length - 1] ?? { modules: 1, width: s.config.width, height: s.config.height, levels: s.config.levels }
          return [...list, { ...last, modules: 1 }]
        }),
      })),
      duplicateSection: (i) => set((s) => ({ config: withSections(s.config, (list) => [...list.slice(0, i + 1), { ...list[i] }, ...list.slice(i + 1)]) })),
      removeSection: (i) => set((s) => ({ config: withSections(s.config, (list) => list.filter((_, j) => j !== i)) })),
      load: (config) => set((s) => ({ config: { ...DEFAULT_CONFIGURATION, ...config, customProfiles: config.customProfiles ?? s.config.customProfiles }, productId: 'selectivo', step: 'medidas', view: 'iso', viewRequest: s.viewRequest + 1 })),
      // "mis piezas" (el catálogo propio) no se borra al empezar de nuevo
      reset: () => set((s) => ({ config: { ...DEFAULT_CONFIGURATION, customProfiles: s.config.customProfiles }, step: 'producto', view: 'iso', viewRequest: s.viewRequest + 1 })),
      setProduct: (productId) => set({ productId }),
      setMode: (mode) => set({ mode }),
      goTo: (step) => set({ step }),
      setView: (view) => set((s) => ({ view, viewRequest: s.viewRequest + 1 })),
      releaseView: () => set((s) => (s.view === 'free' ? s : { view: 'free' })),
      toggleDimensions: () => set((s) => ({ showDimensions: !s.showDimensions })),
    }),
    {
      name: 'sdc-designer',
      version: 2,
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => ({ config: s.config, showDimensions: s.showDimensions, mode: s.mode, step: s.step, productId: s.productId }),
      // versiones anteriores no tenían tramos, accesorios ni pallet a medida
      migrate: (persisted) => {
        const p = (persisted ?? {}) as { config?: Partial<RackConfiguration> }
        return { ...p, config: { ...DEFAULT_CONFIGURATION, ...p.config } } as never
      },
    },
  ),
)

export function useDesignedStructure(): RackStructure {
  const config = useDesigner((s) => s.config)
  return useMemo(() => calculateRackStructure(config), [config])
}
