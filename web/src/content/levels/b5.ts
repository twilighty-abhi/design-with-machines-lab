import type { Level } from '../../types/content.ts'

/**
 * TRACK B · LEVEL 5 structure (planned). Lesson ids are the contract for lesson files in
 * lessons/sd/b5/<id>.ts; status is derived at runtime from the lesson registry.
 */
export const levelB5: Level = {
  id: 'b5',
  track: 'sd',
  number: 5,
  title: 'Scalability & Performance',
  goal: 'Make a system handle ten or a hundred times the load by finding the bottleneck, then applying the right lever: more machines, caches, queues, partitioning or saying no.',
  objectives: [
    'Distinguish vertical from horizontal scaling and make services stateless enough to scale out',
    'Compare load-balancing algorithms and L4 vs L7 balancing, with health checks and connection draining',
    'Place caches (client, CDN, application, database) and handle invalidation, stampedes and hot keys',
    'Use queues and streams to absorb bursts, and choose between Kafka-style logs and RabbitMQ-style brokers',
    'Apply backpressure, rate limiting and load shedding so overload degrades gracefully',
    'Choose partition keys that spread load and plan resharding',
    'Plan capacity from measurements and run load tests that produce trustworthy percentiles',
  ],
  prerequisites: ['b1', 'b3', 'b4', 'l4'],
  estimatedHours: 26,
  completionCriteria: [
    'All Level B5 lessons completed',
    'Average quiz score of 70% or better',
    'Token bucket, LRU cache and bounded-queue exercises passed',
    'Each scale simulator scenario run with a written note on where the bottleneck moved',
    'Track C projects "Concurrent job processing system" and "Token-bucket rate limiter" finished',
  ],
  projectIds: ['pc-job-processing', 'pc-redis-cache-layer', 'pc-rate-limiter'],
  status: 'planned',
  contentPlan: `Level B5 is taught with the scalability simulator (\`scale\`, a queueing model with documented assumptions; numbers are synthetic, never presented as benchmarks) and the focused \`concept\` visuals. Every lesson asks the learner to predict where the bottleneck will move before running the simulation.

### Visuals and labs by module
- **m1 load balancing**: \`concept\` \`load-balancing\` (round robin, least connections, power of two choices); \`scale\` \`horizontal-scaling\`; \`arch\` design with replicated \`load-balancer\` and \`go-service\` nodes.
- **m2 caching**: \`concept\` \`cache-patterns\` and \`cdn\`; \`scale\` \`add-cache\` (raise hit rate, watch DB utilization fall); \`dblab\` \`caching\`.
- **m3 async processing**: \`concept\` \`message-queue\`; \`scale\` \`queue-backpressure\`; \`dist\` \`backpressure\`; \`concurrency\` \`worker-pool\` for the Go consumer side.
- **m4 traffic control**: \`concept\` \`token-bucket\`; \`scale\` \`custom\` with a rate limiter in front of a saturated service.
- **m5 scaling strategies**: \`scale\` \`single-server\` → \`horizontal-scaling\`; \`scale\` \`db-bottleneck\` to show scaling the app tier stops helping.
- **m6 data partitioning**: \`concept\` \`consistent-hashing\`; \`dblab\` \`sharding\` with a skewed key.
- **m7 capacity and performance**: \`scale\` \`custom\` (users, RPS, servers, CPU, cache hit rate, latency); \`net\` \`latency-numbers\` for budgets.

### Go implementation exercises (graded by real Go, deterministic clocks injected)
- m1: round-robin, least-connections and power-of-two-choices pickers behind one \`Picker\` interface (seeded rand).
- m2: an LRU cache (\`Get/Put\` with eviction) using container/list; a TTL cache with an injected clock; request coalescing for concurrent misses.
- m3: a bounded queue with \`TryEnqueue\` that rejects when full; a worker pool with a semaphore and context cancellation.
- m4: token bucket \`Allow()\` with an injected clock; sliding-window counter; an HTTP middleware returning 429 with \`Retry-After\` (httptest).
- m5: a stateless handler refactor that moves session state behind an interface.
- m6: hash-mod-N vs consistent hashing — count how many keys move when a node is added.
- m7: compute p50/p95/p99 from recorded latencies; a closed-loop vs open-loop load generator against an httptest server.

### Cross-links
Go track: worker pools and pipelines (l4-m14, l4-m16), semaphores and errgroup (l4-m29), caching and Redis (l5-m21, l5-m22), background jobs and queues (l5-m23, l5-m24), rate limiting (l5-m26), profiling (l6-m09–l6-m11), load testing (l7-m26), overload (l7-m27).`,
  modules: [
    {
      id: 'b5-m1-load-balancing',
      number: 1,
      title: 'Load balancing',
      summary: 'Spreading requests across instances, and noticing when one is sick.',
      concepts: ['L4 vs L7', 'Round robin', 'Least connections', 'Power of two choices', 'Health checks', 'Connection draining', 'Session affinity', 'Global load balancing'],
      dependsOn: ['b1-m3-web', 'b2-m6-twelve-factor'],
      lessons: [
        { id: 'b5-scale-load-balancing', title: 'Load balancing', summary: 'Algorithms, L4 vs L7 balancers, health checks and draining, and how balancers themselves avoid being a single point of failure.', minutes: 20, status: 'planned' },
        { id: 'b5-lb-affinity-global', title: 'Session affinity and global load balancing', summary: 'Sticky sessions and their cost; DNS and anycast-based routing across regions.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b5-m2-caching',
      number: 2,
      title: 'Caching',
      summary: 'Caching at every layer, and the two hard problems: invalidation and stampedes.',
      concepts: ['Cache-aside', 'Read-through', 'Write-through', 'Write-behind', 'TTL', 'Eviction (LRU/LFU)', 'Hit ratio', 'CDN', 'HTTP caching headers', 'Cache stampede', 'Hot key'],
      dependsOn: ['b5-m1-load-balancing', 'b3-m8-data-access', 'l5-m21-caching'],
      lessons: [
        { id: 'b5-scale-caching', title: 'Caching strategies', summary: 'Where to cache, which pattern to use, eviction and TTLs, and how hit ratio translates into load removed.', minutes: 20, status: 'planned' },
        { id: 'b5-cache-cdn-http', title: 'CDNs and HTTP caching', summary: 'Cache-Control, ETags, edge caching of static and dynamic content, and purging.', minutes: 14, status: 'planned' },
        { id: 'b5-cache-invalidation-stampede', title: 'Invalidation, stampedes and hot keys', summary: 'Delete-on-write races, request coalescing, jittered TTLs, early refresh and key replication.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'b5-m3-async-processing',
      number: 3,
      title: 'Asynchronous processing',
      summary: 'Queues and streams to absorb bursts and decouple work, with backpressure so they do not hide overload.',
      concepts: ['Work queue', 'Log-based stream', 'Consumer lag', 'Backpressure', 'Bounded queue', 'Competing consumers', 'Kafka partitions', 'RabbitMQ exchanges', 'Stream processing', 'Windowing'],
      dependsOn: ['b5-m1-load-balancing', 'b4-m7-messaging', 'l4-m14-worker-pools', 'l5-m23-background-jobs'],
      lessons: [
        { id: 'b5-scale-queues-backpressure', title: 'Queues and backpressure', summary: 'Why unbounded queues turn overload into latency, and how bounded queues, credits and rejection push back.', minutes: 20, status: 'planned' },
        { id: 'b5-async-kafka-rabbitmq', title: 'Logs vs brokers: Kafka and RabbitMQ', summary: 'Retained partitioned logs versus routed, acknowledged queues: replay, ordering, routing and operations.', minutes: 18, status: 'planned' },
        { id: 'b5-async-stream-processing', title: 'Stream processing basics', summary: 'Event time vs processing time, windows, state and exactly-once-effect pipelines.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b5-m4-traffic-control',
      number: 4,
      title: 'Traffic control',
      summary: 'Deciding what not to serve: rate limiting, quotas and load shedding.',
      concepts: ['Token bucket', 'Leaky bucket', 'Fixed window', 'Sliding window', 'Distributed rate limiting', '429 and Retry-After', 'Load shedding', 'Admission control', 'Priority'],
      dependsOn: ['b5-m3-async-processing', 'l5-m26-rate-limiting'],
      lessons: [
        { id: 'b5-scale-rate-limiting', title: 'Rate limiting', summary: 'Token bucket, leaky bucket and window algorithms; local vs distributed limits; communicating limits to clients.', minutes: 20, status: 'planned' },
        { id: 'b5-traffic-load-shedding', title: 'Load shedding and admission control', summary: 'Rejecting early and cheaply, by priority, using concurrency limits and queue time as signals.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b5-m5-scaling-strategies',
      number: 5,
      title: 'Scaling strategies',
      summary: 'Bigger machines or more machines, and what has to be true for "more" to work.',
      concepts: ['Vertical scaling', 'Horizontal scaling', 'Statelessness', 'Shared-nothing', 'Autoscaling', 'Amdahl\'s law', 'Universal scalability law', 'Read/write splitting'],
      dependsOn: ['b5-m1-load-balancing', 'b2-m6-twelve-factor'],
      lessons: [
        { id: 'b5-strat-vertical-horizontal', title: 'Vertical vs horizontal scaling', summary: 'Cost curves, limits, and why contention and coherence cap the speed-up from adding nodes.', minutes: 14, status: 'planned' },
        { id: 'b5-strat-stateless-autoscaling', title: 'Stateless services and autoscaling', summary: 'Externalizing state, scaling on the right metric, warm-up and scale-down safety.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b5-m6-data-partitioning',
      number: 6,
      title: 'Data partitioning',
      summary: 'Splitting data and load so that no partition becomes the bottleneck.',
      concepts: ['Partition key', 'Hot spot', 'Skew', 'Hash vs range partitioning', 'Secondary indexes on partitioned data', 'Rebalancing', 'Resharding', 'Directory-based partitioning'],
      dependsOn: ['b5-m5-scaling-strategies', 'b4-m3-replication', 'b3-m6-scaling-databases'],
      lessons: [
        { id: 'b5-part-partition-keys', title: 'Choosing partition keys', summary: 'Spreading writes and keeping related reads together; detecting and splitting hot keys.', minutes: 16, status: 'planned' },
        { id: 'b5-part-rebalancing', title: 'Rebalancing and resharding', summary: 'Fixed partitions, dynamic splitting and online resharding with double writes and backfill.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b5-m7-capacity-performance',
      number: 7,
      title: 'Capacity and performance engineering',
      summary: 'Measure, model, test: capacity plans and load tests you can trust.',
      concepts: ['Capacity planning', 'Headroom', 'Utilization vs latency', 'USE method', 'RED method', 'Load testing', 'Closed vs open workload', 'Coordinated omission', 'Profiling'],
      dependsOn: ['b5-m5-scaling-strategies', 'b1-m4-estimation', 'l7-m26-load-testing', 'l6-m11-pprof'],
      lessons: [
        { id: 'b5-perf-capacity-planning', title: 'Capacity planning', summary: 'From growth forecast and per-instance throughput to fleet size, with headroom for failure and peaks.', minutes: 16, status: 'planned' },
        { id: 'b5-perf-load-testing', title: 'Performance and load testing', summary: 'Load, stress, soak and spike tests; open-loop generators and avoiding coordinated omission.', minutes: 16, status: 'planned' },
        { id: 'b5-perf-bottlenecks', title: 'Finding bottlenecks: USE and RED', summary: 'Utilization, saturation, errors; rate, errors, duration — and following the queue to the constraint.', minutes: 14, status: 'planned' },
      ],
    },
  ],
}
