import type { Lesson } from '../../../types/content.ts'
import { lesson as rangeChannels } from './l4-range-channels.ts'
import { lesson as selectBasics } from './l4-select-basics.ts'
import { lesson as selectTimeouts } from './l4-select-timeouts.ts'
import { lesson as channelDirections } from './l4-channel-directions.ts'
import { lesson as workerPool } from './l4-worker-pool.ts'
import { lesson as workerPoolErrors } from './l4-worker-pool-errors.ts'
import { lesson as fanOutFanIn } from './l4-fan-out-fan-in.ts'
import { lesson as pipelines } from './l4-pipelines.ts'
import { lesson as pipelineCancellation } from './l4-pipeline-cancellation.ts'
import { lesson as syncOverview } from './l4-sync-overview.ts'
import { lesson as mutex } from './l4-mutex.ts'
import { lesson as mutexPitfalls } from './l4-mutex-pitfalls.ts'
import { lesson as rwmutex } from './l4-rwmutex.ts'
import { lesson as waitgroup } from './l4-waitgroup.ts'
import { lesson as waitgroupGo } from './l4-waitgroup-go.ts'

// Level 4 modules 11–20 (issue #5).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  rangeChannels,
  selectBasics,
  selectTimeouts,
  channelDirections,
  workerPool,
  workerPoolErrors,
  fanOutFanIn,
  pipelines,
  pipelineCancellation,
  syncOverview,
  mutex,
  mutexPitfalls,
  rwmutex,
  waitgroup,
  waitgroupGo,
]
