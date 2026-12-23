import type { SdConcept } from '../../types/viz.ts'

export const CONCEPT_TITLES: Record<SdConcept, string> = {
  'load-balancing': 'Load balancing strategies',
  'consistent-hashing': 'Consistent hashing with virtual nodes',
  'token-bucket': 'Rate limiting: token bucket and friends',
  'cache-patterns': 'Caching patterns, eviction and stampedes',
  cdn: 'CDN: edges, cache keys, TTL and purge',
  'message-queue': 'Message queue: partitions, consumer groups, delivery',
}
