import type { Lesson } from '../../../types/content.ts'
import { lesson as lbAffinityGlobal } from './b5/b5-lb-affinity-global.ts'
import { lesson as cacheCdnHttp } from './b5/b5-cache-cdn-http.ts'
import { lesson as cacheInvalidationStampede } from './b5/b5-cache-invalidation-stampede.ts'

// Level b5 all remaining lessons (issue #11), in curriculum order.
export const lessons: Lesson[] = [
  lbAffinityGlobal,
  cacheCdnHttp,
  cacheInvalidationStampede,
]
