import type { Lesson } from '../../../types/content.ts'
import { lesson as cachingStrategies } from './l5-caching-strategies.ts'
import { lesson as inMemoryCache } from './l5-in-memory-cache.ts'
import { lesson as redis } from './l5-redis.ts'
import { lesson as backgroundJobs } from './l5-background-jobs.ts'
import { lesson as messageQueues } from './l5-message-queues.ts'
import { lesson as outbox } from './l5-outbox.ts'
import { lesson as websockets } from './l5-websockets.ts'
import { lesson as websocketHub } from './l5-websocket-hub.ts'
import { lesson as rateLimiting } from './l5-rate-limiting.ts'
import { lesson as apiDocs } from './l5-api-docs.ts'
import { lesson as configuration } from './l5-configuration.ts'
import { lesson as envVars } from './l5-env-vars.ts'
import { lesson as gracefulShutdown } from './l5-graceful-shutdown.ts'

// Level l5 modules 21–30 (issue #21).
// Import each lesson file (with the .ts extension) and list it here in curriculum order.
export const lessons: Lesson[] = [
  cachingStrategies,
  inMemoryCache,
  redis,
  backgroundJobs,
  messageQueues,
  outbox,
  websockets,
  websocketHub,
  rateLimiting,
  apiDocs,
  configuration,
  envVars,
  gracefulShutdown,
]
