import type { Level } from '../../types/content.ts'

/**
 * TRACK B · LEVEL 8 structure (planned). Lesson ids are the contract for lesson files in
 * lessons/sd/b8/<id>.ts; status is derived at runtime from the lesson registry.
 * Worked designs here are the teaching companions of the challenges in content/challenges.ts.
 */
export const levelB8: Level = {
  id: 'b8',
  track: 'sd',
  number: 8,
  title: 'Real-World System Design',
  goal: 'Design complete systems end to end — from vague requirements to a defended architecture — using everything from B1–B7, and build their cores in Go.',
  objectives: [
    'Apply a repeatable method: clarify, estimate, define APIs and data, sketch, deep-dive, stress-test, and summarize trade-offs',
    'Produce defensible traffic, storage and bandwidth estimates with stated assumptions',
    'Design read-heavy, write-heavy, real-time, media and transactional systems and explain why each choice fits',
    'Identify bottlenecks, single points of failure and consistency risks in any design, including your own',
    'Implement the core algorithm of each worked design in Go (ID generation, fan-out, rate limiting, matching, ledgers)',
  ],
  prerequisites: ['b2', 'b3', 'b4', 'b5', 'b6', 'b7'],
  estimatedHours: 32,
  completionCriteria: [
    'All Level B8 lessons completed',
    'At least two beginner, two intermediate and one advanced design challenge completed with your own answers before reading the references',
    'One design critique written for a classmate design or a published architecture',
    'Track C capstone "Production platform" finished',
  ],
  projectIds: ['pc-capstone-platform'],
  status: 'planned',
  contentPlan: `Level B8 teaches a method and then applies it to worked designs. Each worked-design lesson walks the 14 steps of the matching design challenge (content/challenges.ts) at teaching pace: the learner first sketches their own design in the architecture designer, then the lesson shows a reference \`arch\` design with request \`flows\` and the validator's findings, and explicitly discusses at least two alternatives.

### Visuals and labs by module
- **m1 method**: \`arch\` designs evolved step by step (v1 single server → v2 replicated → v3 cached/partitioned); \`scale\` \`custom\` to sanity-check estimates; \`net\` \`latency-numbers\` for latency budgets.
- **m2 foundational designs**: URL shortener (\`concept\` \`consistent-hashing\`, \`scale\` \`add-cache\`), rate limiter (\`concept\` \`token-bucket\`), key-value store (\`dist\` \`quorum\`, \`dist\` \`leader-follower\`).
- **m3 real-time and social**: chat (\`arch\` with \`websocket\` edges and \`kafka\`), news feed (\`scale\` \`queue-backpressure\` for fan-out on write), notifications (\`dist\` \`idempotency\`, \`dist\` \`retries\`).
- **m4 storage, media and search**: file storage (\`arch\` with \`object-storage\` and presigned uploads), video streaming (\`concept\` \`cdn\`), autocomplete (\`arch\` with \`search\` and \`redis\`).
- **m5 transactions and coordination**: payments (\`dist\` \`saga\`, \`dist\` \`idempotency\`, \`dblab\` \`transactions-acid\`), ride sharing (\`concept\` \`consistent-hashing\` for geo partitions), job scheduler (\`dist\` \`leader-election\`, \`dist\` \`distributed-lock\`).
- **m6 critique**: \`arch\` designs with planted flaws; the learner lists issues before revealing the validator findings and the reference critique.

### Go implementation exercises (graded by real Go)
- m1: an estimation helper that converts DAU, actions/user and payload size into QPS, peak QPS and storage/year (table-driven tests on stated assumptions).
- m2: base62 encode/decode of 64-bit ids; a Snowflake-style id generator with an injected clock; a sliding-window-log limiter.
- m3: an in-memory chat hub delivering per-conversation ordered messages; feed merge of k sorted timelines with a heap; notification dedup by idempotency key.
- m4: chunking a file into content-addressed blocks (SHA-256) and computing the delta to upload; a trie with top-k suggestions per prefix.
- m5: a double-entry ledger that rejects unbalanced transactions and duplicate idempotency keys; geohash encode and neighbor lookup for nearby drivers; a min-heap scheduler with leases that re-queues expired jobs.

### Cross-links
Every worked design links to its challenge and to the B2–B7 lessons it uses. Go track: projects p-url-shortener, p-url-shortener-analytics, p-notification-service, p-realtime-collab, p-distributed-jobs and p-task-scheduler implement related systems.`,
  modules: [
    {
      id: 'b8-m1-method',
      number: 1,
      title: 'The design method',
      summary: 'A repeatable way to go from an ambiguous prompt to a defended design.',
      concepts: ['Requirements clarification', 'Functional vs non-functional', 'Back-of-the-envelope estimation', 'API-first', 'Data model', 'High-level design', 'Deep dives', 'Bottleneck analysis', 'Trade-off summary'],
      dependsOn: ['b1-m4-estimation', 'b2-m4-api-design', 'b5-m7-capacity-performance'],
      lessons: [
        { id: 'b8-sd-method', title: 'A method for system design problems', summary: 'Clarify, estimate, API, data, high-level, deep-dive, scale, fail, secure, cost — and how to spend the time.', minutes: 20, status: 'planned' },
        { id: 'b8-method-estimation-drills', title: 'Estimation drills', summary: 'Fast, defensible numbers for QPS, storage, bandwidth, memory and fleet size, with assumptions stated.', minutes: 16, status: 'planned' },
        { id: 'b8-method-communicating', title: 'Presenting and defending a design', summary: 'Driving the conversation, naming trade-offs, and changing your mind when the numbers say so.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'b8-m2-foundational-designs',
      number: 2,
      title: 'Foundational designs',
      summary: 'Small systems with deep lessons: ids, caching, limits and replicated storage.',
      concepts: ['ID generation', 'Base62', 'Read-heavy caching', 'Distributed rate limiting', 'Consistent hashing', 'Quorum replication', 'Hinted handoff'],
      dependsOn: ['b8-m1-method', 'b5-m2-caching', 'b5-m4-traffic-control', 'b4-m3-replication'],
      lessons: [
        { id: 'b8-design-url-shortener', title: 'Designing a URL shortener', summary: 'Id generation strategies, a read path dominated by cache hits, analytics off the hot path.', minutes: 22, status: 'planned' },
        { id: 'b8-design-rate-limiter', title: 'Designing a distributed rate limiter', summary: 'Algorithms, where to enforce, shared counters in Redis, and failing open vs closed.', minutes: 20, status: 'planned' },
        { id: 'b8-design-key-value-store', title: 'Designing a distributed key-value store', summary: 'Partitioning, replication, tunable consistency, conflict resolution and membership.', minutes: 24, status: 'planned' },
      ],
    },
    {
      id: 'b8-m3-realtime-social',
      number: 3,
      title: 'Real-time and social systems',
      summary: 'Fan-out, ordering and delivery to many users at once.',
      concepts: ['WebSockets', 'Presence', 'Message ordering', 'Fan-out on write', 'Fan-out on read', 'Celebrity problem', 'Push providers', 'Delivery guarantees', 'User preferences'],
      dependsOn: ['b8-m2-foundational-designs', 'b5-m3-async-processing', 'b4-m7-messaging', 'l5-m25-websockets'],
      lessons: [
        { id: 'b8-design-chat', title: 'Designing a chat system', summary: 'Persistent connections, per-conversation ordering, offline delivery, presence and group fan-out.', minutes: 24, status: 'planned' },
        { id: 'b8-design-news-feed', title: 'Designing a news feed', summary: 'Push vs pull timelines, the hybrid for high-follower accounts, ranking and caching.', minutes: 22, status: 'planned' },
        { id: 'b8-design-notifications', title: 'Designing a notification system', summary: 'Multi-channel delivery through third-party providers with retries, dedup, preferences and rate limits.', minutes: 20, status: 'planned' },
      ],
    },
    {
      id: 'b8-m4-storage-media-search',
      number: 4,
      title: 'Storage, media and search',
      summary: 'Big blobs, big bandwidth and fast prefix lookups.',
      concepts: ['Object storage', 'Presigned URLs', 'Chunking and deduplication', 'Sync and conflicts', 'Transcoding pipeline', 'Adaptive bitrate streaming', 'CDN offload', 'Trie', 'Top-k', 'Offline index builds'],
      dependsOn: ['b8-m2-foundational-designs', 'b6-m7-cloud-building-blocks', 'b5-m2-caching'],
      lessons: [
        { id: 'b8-design-file-storage', title: 'Designing file storage and sync', summary: 'Metadata vs blocks, chunked resumable uploads, dedup, sync notifications and conflicts.', minutes: 22, status: 'planned' },
        { id: 'b8-design-video-streaming', title: 'Designing video streaming', summary: 'Upload, transcode to a bitrate ladder, segment, and serve through CDNs with adaptive bitrate.', minutes: 22, status: 'planned' },
        { id: 'b8-design-search-autocomplete', title: 'Designing search autocomplete', summary: 'Prefix lookups under tight latency budgets: tries, precomputed top-k, and refreshing from query logs.', minutes: 18, status: 'planned' },
      ],
    },
    {
      id: 'b8-m5-transactions-coordination',
      number: 5,
      title: 'Money, location and time',
      summary: 'Correctness-critical designs: payments, real-time matching and scheduled work.',
      concepts: ['Double-entry ledger', 'Idempotency keys', 'Exactly-once effect', 'Reconciliation', 'Geospatial indexing', 'Geohash', 'Matching', 'Leases', 'Delayed queues', 'At-least-once execution'],
      dependsOn: ['b8-m3-realtime-social', 'b4-m5-distributed-transactions', 'b4-m6-coordination', 'b7-m1-resilience'],
      lessons: [
        { id: 'b8-design-payments', title: 'Designing a payment system', summary: 'Ledgers, idempotent payment intents, PSP integration, webhooks, and daily reconciliation.', minutes: 26, status: 'planned' },
        { id: 'b8-design-ride-sharing', title: 'Designing ride sharing', summary: 'High-rate location updates, geospatial lookup, matching, and trip state machines.', minutes: 24, status: 'planned' },
        { id: 'b8-design-job-scheduler', title: 'Designing a distributed job scheduler', summary: 'Durable schedules, leased execution, retries, and making at-least-once execution safe.', minutes: 22, status: 'planned' },
      ],
    },
    {
      id: 'b8-m6-critique',
      number: 6,
      title: 'Critique and case studies',
      summary: 'Reviewing designs — your own and published ones — for bottlenecks, failure modes and cost.',
      concepts: ['Design review', 'Failure mode analysis', 'Bottleneck hunting', 'Cost review', 'Reading engineering case studies'],
      dependsOn: ['b8-m5-transactions-coordination', 'b7-m7-secure-design'],
      lessons: [
        { id: 'b8-critique-design-review', title: 'Reviewing a design', summary: 'A checklist-driven review: SPOFs, hot spots, consistency gaps, retries, security and cost.', minutes: 16, status: 'planned' },
        { id: 'b8-critique-case-studies', title: 'Reading architecture case studies', summary: 'Extracting the constraints, decisions and trade-offs from published engineering write-ups.', minutes: 14, status: 'planned' },
      ],
    },
  ],
}
