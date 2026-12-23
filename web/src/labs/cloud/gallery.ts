import type { VizSpec } from '../../types/viz.ts'
import { cloudScenarios, netScenarios } from './meta.ts'

/** Every cloud + networking scenario, for galleries and smoke tests. */
export const cloudGallery: { title: string; spec: VizSpec }[] = [
  ...cloudScenarios.map((s) => ({ title: s.title, spec: { kind: 'cloud', props: { scenario: s.id } } as VizSpec })),
  ...netScenarios.map((s) => ({ title: s.title, spec: { kind: 'net', props: { scenario: s.id } } as VizSpec })),
]
