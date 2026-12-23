import type { Lesson } from '../../../types/content.ts'
import { lesson as b2Hexagonal } from './b2/b2-arch-layered-hexagonal.ts'
import { lesson as b2Monolith } from './b2/b2-arch-monolith-microservices.ts'
import { lesson as b2Api } from './b2/b2-arch-api-design.ts'
import { lesson as b5LoadBalancing } from './b5/b5-scale-load-balancing.ts'
import { lesson as b5Caching } from './b5/b5-scale-caching.ts'
import { lesson as b5Queues } from './b5/b5-scale-queues-backpressure.ts'
import { lesson as b5RateLimiting } from './b5/b5-scale-rate-limiting.ts'
import { lesson as b8Method } from './b8/b8-sd-method.ts'

// System design lessons for levels B2, B5 and B8, in curriculum order.
export const lessons: Lesson[] = [
  b2Hexagonal,
  b2Monolith,
  b2Api,
  b5LoadBalancing,
  b5Caching,
  b5Queues,
  b5RateLimiting,
  b8Method,
]
