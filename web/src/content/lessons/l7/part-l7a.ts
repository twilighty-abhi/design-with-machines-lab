import type { Lesson } from '../../../types/content.ts'
import { lesson as cleanPrinciples } from './l7-clean-architecture-principles.ts'
import { lesson as cleanGo } from './l7-clean-architecture-go.ts'
import { lesson as dddStrategic } from './l7-ddd-strategic.ts'
import { lesson as dddTactical } from './l7-ddd-tactical-go.ts'
import { lesson as hexPorts } from './l7-hexagonal-ports-adapters.ts'
import { lesson as hexWiring } from './l7-hexagonal-wiring.ts'
import { lesson as solid } from './l7-solid-in-go.ts'
import { lesson as depInv } from './l7-dependency-inversion.ts'
import { lesson as funcOpts } from './l7-functional-options.ts'
import { lesson as pkgApi } from './l7-packages-api-design.ts'
import { lesson as pkgEvolution } from './l7-packages-evolution.ts'
import { lesson as msWhen } from './l7-microservices-when.ts'
import { lesson as msBoundaries } from './l7-microservices-boundaries.ts'

// Level l7 modules 1–7 (issue #26).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  cleanPrinciples,
  cleanGo,
  dddStrategic,
  dddTactical,
  hexPorts,
  hexWiring,
  solid,
  depInv,
  funcOpts,
  pkgApi,
  pkgEvolution,
  msWhen,
  msBoundaries,
]
