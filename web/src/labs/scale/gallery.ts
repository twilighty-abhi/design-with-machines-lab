import type { VizSpec } from '../../types/viz.ts'
import { SCENARIO_ORDER, SCENARIOS } from './scenarios.ts'
import { CONCEPT_TITLES } from './titles.ts'

/** Every scale scenario and every concept, for the visualization gallery. */
export const scaleGallery: { title: string; spec: VizSpec }[] = [
  ...SCENARIO_ORDER.map((s) => ({ title: `Scalability · ${SCENARIOS[s].title}`, spec: { kind: 'scale', props: { scenario: s } } as VizSpec })),
  ...(Object.keys(CONCEPT_TITLES) as (keyof typeof CONCEPT_TITLES)[]).map((c) => ({ title: `Concept · ${CONCEPT_TITLES[c]}`, spec: { kind: 'concept', props: { concept: c } } as VizSpec })),
]
