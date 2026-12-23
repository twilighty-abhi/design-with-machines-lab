import type { Lesson } from '../../../types/content.ts'
import { lesson as secrets } from './l7-secrets.ts'
import { lesson as debuggingLive } from './l7-debugging-live.ts'
import { lesson as debuggingDelve } from './l7-debugging-delve.ts'
import { lesson as perfMonitoring } from './l7-perf-monitoring.ts'
import { lesson as loadTestingMethod } from './l7-load-testing-method.ts'
import { lesson as loadGenerator } from './l7-load-generator.ts'
import { lesson as reliabilitySlos } from './l7-reliability-slos.ts'
import { lesson as reliabilityOverload } from './l7-reliability-overload.ts'
import { lesson as deploymentStrategies } from './l7-deployment-strategies.ts'
import { lesson as deploymentMigrations } from './l7-deployment-migrations.ts'
import { lesson as incidentResponse } from './l7-incident-response.ts'
import { lesson as postmortems } from './l7-postmortems.ts'

// Level l7 modules 23–29 (issue #29).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  secrets,
  debuggingLive,
  debuggingDelve,
  perfMonitoring,
  loadTestingMethod,
  loadGenerator,
  reliabilitySlos,
  reliabilityOverload,
  deploymentStrategies,
  deploymentMigrations,
  incidentResponse,
  postmortems,
]
