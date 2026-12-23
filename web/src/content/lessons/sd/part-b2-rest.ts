import type { Lesson } from '../../../types/content.ts'
import { lesson as foundQualityAttributes } from './b2/b2-found-quality-attributes.ts'
import { lesson as foundCouplingCohesion } from './b2/b2-found-coupling-cohesion.ts'
import { lesson as foundModularityDependencies } from './b2/b2-found-modularity-dependencies.ts'
import { lesson as archCleanDependencyRule } from './b2/b2-arch-clean-dependency-rule.ts'

// Level B2 remaining lessons (issue #7), in curriculum order.
export const lessons: Lesson[] = [
  foundQualityAttributes,
  foundCouplingCohesion,
  foundModularityDependencies,
  archCleanDependencyRule,
]
