import type { Lesson } from '../../../types/content.ts'
import { lesson as once } from './l4-once.ts'
import { lesson as atomics } from './l4-atomics.ts'
import { lesson as atomicsLimits } from './l4-atomics-limits.ts'
import { lesson as dataRaces } from './l4-data-races.ts'
import { lesson as raceConditions } from './l4-race-conditions.ts'
import { lesson as deadlocks } from './l4-deadlocks.ts'
import { lesson as raceDetector } from './l4-race-detector.ts'
import { lesson as contextCancel } from './l4-context-cancel.ts'
import { lesson as contextCause } from './l4-context-cause.ts'
import { lesson as timeouts } from './l4-timeouts.ts'
import { lesson as gracefulShutdown } from './l4-graceful-shutdown.ts'
import { lesson as errgroupSemaphore } from './l4-errgroup-semaphore.ts'
import { lesson as synctest } from './l4-synctest.ts'
import { lesson as goroutineLeaks } from './l4-goroutine-leaks.ts'
import { lesson as mistakesCatalogue } from './l4-mistakes-catalogue.ts'

// Level 4 modules 21–30 (issue #6).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  once,
  atomics,
  atomicsLimits,
  dataRaces,
  raceConditions,
  deadlocks,
  raceDetector,
  contextCancel,
  contextCause,
  timeouts,
  gracefulShutdown,
  errgroupSemaphore,
  synctest,
  goroutineLeaks,
  mistakesCatalogue,
]
