import type { VizSpec } from '../../types/viz.ts'
import { SCENARIOS } from './scenarios.ts'

/** One gallery entry per database-lab scenario. */
export const dbGallery: { title: string; spec: VizSpec }[] = SCENARIOS.map((s) => ({
  title: `Database lab: ${s.title}`,
  spec: { kind: 'dblab', props: { scenario: s.id } },
}))
