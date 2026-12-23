import type { Lesson } from '../../../types/content.ts'
import { lesson as lbAffinityGlobal } from './b5/b5-lb-affinity-global.ts'
import { lesson as cacheCdnHttp } from './b5/b5-cache-cdn-http.ts'
import { lesson as cacheInvalidationStampede } from './b5/b5-cache-invalidation-stampede.ts'
import { lesson as asyncKafkaRabbitmq } from './b5/b5-async-kafka-rabbitmq.ts'
import { lesson as asyncStreamProcessing } from './b5/b5-async-stream-processing.ts'
import { lesson as trafficLoadShedding } from './b5/b5-traffic-load-shedding.ts'
import { lesson as stratVerticalHorizontal } from './b5/b5-strat-vertical-horizontal.ts'
import { lesson as stratStatelessAutoscaling } from './b5/b5-strat-stateless-autoscaling.ts'
import { lesson as partPartitionKeys } from './b5/b5-part-partition-keys.ts'
import { lesson as partRebalancing } from './b5/b5-part-rebalancing.ts'
import { lesson as perfCapacityPlanning } from './b5/b5-perf-capacity-planning.ts'
import { lesson as perfLoadTesting } from './b5/b5-perf-load-testing.ts'
import { lesson as perfBottlenecks } from './b5/b5-perf-bottlenecks.ts'

// Level b5 all remaining lessons (issue #11), in curriculum order.
export const lessons: Lesson[] = [
  lbAffinityGlobal,
  cacheCdnHttp,
  cacheInvalidationStampede,
  asyncKafkaRabbitmq,
  asyncStreamProcessing,
  trafficLoadShedding,
  stratVerticalHorizontal,
  stratStatelessAutoscaling,
  partPartitionKeys,
  partRebalancing,
  perfCapacityPlanning,
  perfLoadTesting,
  perfBottlenecks,
]
