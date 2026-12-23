import type { Lesson } from '../../../types/content.ts'
import { lesson as foundQualityAttributes } from './b2/b2-found-quality-attributes.ts'
import { lesson as foundCouplingCohesion } from './b2/b2-found-coupling-cohesion.ts'
import { lesson as foundModularityDependencies } from './b2/b2-found-modularity-dependencies.ts'
import { lesson as archCleanDependencyRule } from './b2/b2-arch-clean-dependency-rule.ts'
import { lesson as dddBoundedContexts } from './b2/b2-ddd-bounded-contexts.ts'
import { lesson as dddAggregates } from './b2/b2-ddd-aggregates.ts'
import { lesson as apiVersioningEvolution } from './b2/b2-api-versioning-evolution.ts'
import { lesson as apiPaginationIdempotency } from './b2/b2-api-pagination-idempotency.ts'
import { lesson as commSyncAsync } from './b2/b2-comm-sync-async.ts'
import { lesson as commEventDriven } from './b2/b2-comm-event-driven.ts'
import { lesson as commOrchestrationChoreography } from './b2/b2-comm-orchestration-choreography.ts'
import { lesson as opsTwelveFactor } from './b2/b2-ops-twelve-factor.ts'
import { lesson as opsStatelessDisposable } from './b2/b2-ops-stateless-disposable.ts'
import { lesson as docAdrs } from './b2/b2-doc-adrs.ts'
import { lesson as docC4Diagrams } from './b2/b2-doc-c4-diagrams.ts'
import { lesson as evoStranglerFig } from './b2/b2-evo-strangler-fig.ts'
import { lesson as evoFitnessFunctions } from './b2/b2-evo-fitness-functions.ts'

// Level B2 remaining lessons (issue #7), in curriculum order.
export const lessons: Lesson[] = [
  foundQualityAttributes,
  foundCouplingCohesion,
  foundModularityDependencies,
  archCleanDependencyRule,
  dddBoundedContexts,
  dddAggregates,
  apiVersioningEvolution,
  apiPaginationIdempotency,
  commSyncAsync,
  commEventDriven,
  commOrchestrationChoreography,
  opsTwelveFactor,
  opsStatelessDisposable,
  docAdrs,
  docC4Diagrams,
  evoStranglerFig,
  evoFitnessFunctions,
]
