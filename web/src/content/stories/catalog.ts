/**
 * The Stories catalog: parts and the slim entry for every story (no steps).
 * Story bodies live in ./<id>.ts and load on demand (./load.ts).
 * Keep this list and the files in step: `node scripts/check-stories.ts` fails when they differ.
 */
import type { StoryEntry, StoryPart } from '../../types/story.ts'

export const storyParts: StoryPart[] = [
  { id: 'thinking', title: 'How to think', blurb: 'Methods engineers use on any system: find the bottleneck, ask what fails, name the trade-off.' },
  { id: 'go-service', title: 'Inside a Go service', blurb: 'What one Go process does with a request: goroutines, the scheduler, channels, deadlines and a clean shutdown.' },
  { id: 'foundations', title: 'Foundations', blurb: 'How a request travels, what latency and throughput really measure, and the napkin math behind every design.' },
  { id: 'scaling', title: 'Scaling', blurb: 'From one server to many: scaling up and out, load balancing, stateless services, caching and CDNs.' },
  { id: 'data', title: 'Data & storage', blurb: 'Where the data lives and how it grows: models, indexes, engines, replication, sharding, IDs, consistency, consensus and transactions.' },
  { id: 'communication', title: 'Communication', blurb: 'How services talk: request/response APIs, queues, pub/sub and real-time updates.' },
  { id: 'reliability', title: 'Reliability', blurb: 'Staying up when parts fail: redundancy, rate limits, timeouts and retries, and seeing what is going on.' },
  { id: 'architecture', title: 'Architecture', blurb: 'How a system is cut into pieces and how the pieces find and coordinate with each other.' },
  { id: 'security', title: 'Security', blurb: 'Who you are, what you may do, and keeping data and secrets safe.' },
  { id: 'shipping', title: 'Shipping', blurb: 'Getting changes to production safely: tests and delivery pipelines.' },
  { id: 'whole-systems', title: 'Whole systems', blurb: 'Putting it all together: from high-level to low-level design, then three complete designs.' },
  { id: 'engineering', title: 'Engineering practice', blurb: 'The everyday craft that keeps real systems healthy, beyond the architecture diagram.' },
]

export const storyEntries: StoryEntry[] = [
  // How to think (entries added by the Thinking toolkit author)
  { id: 'think-bottleneck', part: 'thinking', title: 'Finding the Bottleneck', summary: 'A slow system has one part out of room: measure each resource, find the constraint, relieve it, look again.', level: 'beginner', minutes: 10 },
  { id: 'think-failure-modes', part: 'thinking', title: 'What Happens When It Fails?', summary: 'Walk every box and arrow, break each one on purpose, and decide in advance what should happen.', level: 'beginner', minutes: 10 },
  { id: 'think-tradeoffs', part: 'thinking', title: 'Naming the Trade-off', summary: 'Every design choice buys something and pays with something else: say both out loud, then decide and write it down.', level: 'beginner', minutes: 10 },
  // --- end How to think
  // Inside a Go service
  { id: 'go-request-lifecycle', part: 'go-service', title: 'One Request Through net/http', summary: 'A connection arrives, a goroutine is born, a handler runs and a response goes home.', level: 'beginner', minutes: 9 },
  { id: 'go-goroutines-under-load', part: 'go-service', title: 'Goroutines Under Load', summary: 'Why ten thousand goroutines are cheap, what the scheduler does with them, and where they still pile up.', level: 'intermediate', minutes: 11 },
  { id: 'go-channels-backpressure', part: 'go-service', title: 'Channels as Queues', summary: 'Buffered channels, worker pools and what to do when work arrives faster than you can finish it.', level: 'intermediate', minutes: 11 },
  { id: 'go-context-deadlines', part: 'go-service', title: 'Deadlines with context', summary: 'One deadline that travels through every call, so a slow dependency cannot hold a request hostage.', level: 'intermediate', minutes: 10 },
  { id: 'go-graceful-shutdown', part: 'go-service', title: 'Graceful Shutdown', summary: 'Stop taking new work, finish what is in flight, then exit: deploys without dropped requests.', level: 'intermediate', minutes: 9 },
  // Foundations
  { id: 'request-journey', part: 'foundations', title: 'How a Request Travels', summary: 'DNS, a connection, the request, the database and the way back: where every millisecond goes.', level: 'beginner', minutes: 11 },
  { id: 'latency-throughput', part: 'foundations', title: 'Latency & Throughput', summary: 'How long one request takes versus how many you can finish, and why averages hide the pain.', level: 'beginner', minutes: 12 },
  { id: 'napkin-math', part: 'foundations', title: 'Napkin Math', summary: 'Turn daily users into requests per second, servers, storage and bandwidth before writing any code.', level: 'beginner', minutes: 10 },
  // Scaling
  { id: 'scale-up-out', part: 'scaling', title: 'Vertical vs Horizontal', summary: 'Buy a bigger machine or add more machines, and why autoscaling follows the demand curve.', level: 'beginner', minutes: 10 },
  { id: 'load-balancing', part: 'scaling', title: 'Load Balancing', summary: 'One front door for many servers, and the rules that decide who gets which request.', level: 'beginner', minutes: 12 },
  { id: 'stateless-services', part: 'scaling', title: 'Stateless Services', summary: 'Move sessions and files out of the server, so any instance can serve anyone and losing one is a non-event.', level: 'beginner', minutes: 9 },
  { id: 'caching', part: 'scaling', title: 'Caching', summary: 'Keep hot answers close: hit rates, invalidation, expiry and the thundering herd.', level: 'intermediate', minutes: 13 },
  { id: 'content-delivery', part: 'scaling', title: 'Content Delivery', summary: 'Serve bytes from a city near the user: edge caches, cache keys and purges.', level: 'beginner', minutes: 9 },
  { id: 'edge-compute', part: 'scaling', title: 'Edge Compute', summary: 'Run small pieces of logic in the CDN, near users: what fits at the edge, what must stay at the origin, and why data locality decides.', level: 'intermediate', minutes: 9 },
  // Data & storage
  { id: 'sql-vs-nosql', part: 'data', title: 'SQL vs NoSQL', summary: 'Tables with joins and transactions, or documents and keys built to spread out: choose by access pattern.', level: 'beginner', minutes: 11 },
  { id: 'indexes', part: 'data', title: 'Indexes', summary: 'From scanning every row to jumping straight to it, and what each index costs on every write.', level: 'beginner', minutes: 10 },
  { id: 'storage-engines', part: 'data', title: 'Storage Engines', summary: 'B-trees update in place, LSM trees append and merge: two ways to put data on a disk.', level: 'advanced', minutes: 12 },
  { id: 'replication', part: 'data', title: 'Replication', summary: 'Copies of the data on more machines: read replicas, lag, failover and reading your own writes.', level: 'intermediate', minutes: 12 },
  { id: 'sharding', part: 'data', title: 'Sharding', summary: 'Split one database too big for any machine, pick a shard key, and survive hot keys.', level: 'intermediate', minutes: 12 },
  { id: 'consistent-hashing', part: 'data', title: 'Consistent Hashing', summary: 'Add or remove a node and move only a small slice of keys, with virtual nodes to keep it even.', level: 'intermediate', minutes: 10 },
  { id: 'unique-ids', part: 'data', title: 'Unique IDs at Scale', summary: 'Auto-increment breaks across machines: UUIDs, ranges and time-ordered IDs that sort.', level: 'intermediate', minutes: 9 },
  { id: 'cap-consistency', part: 'data', title: 'CAP & Consistency', summary: 'When the network splits, choose between answering and being right, and the shades in between.', level: 'intermediate', minutes: 12 },
  { id: 'consensus-leaders', part: 'data', title: 'Consensus & Leaders', summary: 'How a group of machines agrees on one leader and one log, even when some of them fail.', level: 'advanced', minutes: 13 },
  { id: 'transactions-isolation', part: 'data', title: 'Transactions & Isolation', summary: 'All-or-nothing changes, the anomalies between concurrent ones, and locks that stop double booking.', level: 'intermediate', minutes: 13 },
  { id: 'files-media', part: 'data', title: 'Files & Media', summary: 'Keep blobs out of the database: object storage, direct uploads, thumbnails in the background, a CDN in front.', level: 'beginner', minutes: 9 },
  { id: 'analytics-olap', part: 'data', title: 'Analytics & Columnar Stores', summary: 'Keep reports off the production database: columnar storage, warehouses and lakes, ETL versus ELT, fed by change data capture.', level: 'intermediate', minutes: 11 },
  { id: 'time-series', part: 'data', title: 'Time-series & Metrics Storage', summary: 'Billions of points with timestamps: compression, downsampling, retention tiers and the label cardinality that blows it all up.', level: 'intermediate', minutes: 10 },
  { id: 'probabilistic-structures', part: 'data', title: 'Probabilistic Data Structures', summary: 'Bloom filters, HyperLogLog, count-min and mergeable histograms: tiny memory, bounded error, and why you cannot average p99s.', level: 'advanced', minutes: 10 },
  { id: 'object-storage-internals', part: 'data', title: 'Inside Object Storage', summary: 'How blob stores stay cheap and durable: erasure coding versus replication, durability maths, metadata, multipart uploads.', level: 'advanced', minutes: 10 },
  // Communication
  { id: 'rest-rpc-graphql', part: 'communication', title: 'REST, RPC & GraphQL', summary: 'Three styles of asking a server for something, and what each costs a mobile screen.', level: 'beginner', minutes: 11 },
  { id: 'message-queues', part: 'communication', title: 'Message Queues', summary: 'Answer now, work later: queues absorb spikes, workers scale, and poison messages go to a dead-letter queue.', level: 'intermediate', minutes: 12 },
  { id: 'pubsub-events', part: 'communication', title: 'Pub/Sub & Events', summary: 'Announce that something happened and let any service react, without the publisher knowing who listens.', level: 'intermediate', minutes: 11 },
  { id: 'realtime-updates', part: 'communication', title: 'Real-time Updates', summary: 'Polling, long polling, server-sent events and WebSockets: keeping a screen live at scale.', level: 'intermediate', minutes: 11 },
  { id: 'offline-sync', part: 'communication', title: 'Offline-first Sync & Old Clients', summary: 'Phones go offline and never upgrade: sync cursors, conflict handling, delta sync, and supporting app versions from last year.', level: 'advanced', minutes: 11 },
  { id: 'webhooks', part: 'communication', title: 'Running a Webhook Platform', summary: 'Calling customers back reliably: per-endpoint queues, signatures, retries with backoff, disabling dead endpoints and replay.', level: 'intermediate', minutes: 10 },
  { id: 'event-schemas', part: 'communication', title: 'Event Schemas & Data Contracts', summary: 'Events outlive the code that wrote them: schema registries, compatibility rules, versioned events and upcasting.', level: 'intermediate', minutes: 9 },
  // Reliability
  { id: 'redundancy-failover', part: 'reliability', title: 'Redundancy & Failover', summary: 'Find every single point of failure, add a spare, and switch to it before users notice.', level: 'intermediate', minutes: 11 },
  { id: 'rate-limiting', part: 'reliability', title: 'Rate Limiting', summary: 'Token buckets and windows that keep one noisy client from taking everyone down.', level: 'intermediate', minutes: 11 },
  { id: 'timeouts-retries', part: 'reliability', title: 'Timeouts & Retries', summary: 'Give up in time, retry with backoff and jitter, and break the circuit before failures cascade.', level: 'intermediate', minutes: 12 },
  { id: 'observability', part: 'reliability', title: 'Observability', summary: 'Metrics tell you something is wrong, traces show where, logs say why.', level: 'intermediate', minutes: 11 },
  { id: 'metastable-failures', part: 'reliability', title: 'Metastable Failures & Cells', summary: 'Outages that outlive their trigger: retry feedback loops, and the cells and shuffle sharding that keep one failure small.', level: 'advanced', minutes: 11 },
  { id: 'multi-region', part: 'reliability', title: 'Going Multi-region', summary: 'Home regions, data residency, routing writes, failing over a region, and what a second region really costs.', level: 'advanced', minutes: 12 },
  // Architecture
  { id: 'monolith-microservices', part: 'architecture', title: 'Monolith vs Microservices', summary: 'One deployable or many: what splitting buys, what it costs, and the modular monolith in between.', level: 'intermediate', minutes: 12 },
  { id: 'service-discovery', part: 'architecture', title: 'Service Discovery', summary: 'Instances come and go: a registry and health checks tell callers where to send requests.', level: 'intermediate', minutes: 9 },
  { id: 'sagas', part: 'architecture', title: 'Sagas & Distributed Transactions', summary: 'One business action across services: steps with compensations, and an outbox so events are never lost.', level: 'advanced', minutes: 12 },
  { id: 'batch-stream', part: 'architecture', title: 'Batch & Stream Processing', summary: 'Crunch yesterday overnight or every event as it arrives: windows, late data and exactly-once claims.', level: 'advanced', minutes: 12 },
  { id: 'durable-workflows', part: 'architecture', title: 'Durable Workflows', summary: 'Long-running business processes that survive crashes: workflow engines, deterministic replay, timers, signals and versioning.', level: 'advanced', minutes: 11 },
  // Security
  { id: 'authentication', part: 'security', title: 'Authentication', summary: 'Proving who you are: password hashing, sessions versus tokens, and a second factor.', level: 'intermediate', minutes: 11 },
  { id: 'authorization', part: 'security', title: 'Authorization', summary: 'Deciding what you may do: check every request, roles and ownership, least privilege.', level: 'intermediate', minutes: 10 },
  { id: 'encryption-secrets', part: 'security', title: 'Encryption & Secrets', summary: 'TLS on the wire, encryption at rest, and keys that never live in the code.', level: 'intermediate', minutes: 10 },
  { id: 'privacy-engineering', part: 'security', title: 'Privacy Engineering & Data Deletion', summary: 'Delete a user everywhere: databases, backups, logs, events and caches; PII classification, retention and crypto-shredding.', level: 'advanced', minutes: 11 },
  { id: 'abuse-defence', part: 'security', title: 'DDoS, Bots & Abuse', summary: 'Volumetric floods, layer-7 attacks, credential stuffing and scraping: edge scrubbing, WAFs, bot signals and per-identity limits.', level: 'intermediate', minutes: 11 },
  { id: 'audit-logging', part: 'security', title: 'Audit Logging', summary: 'Who did what, when: audit events versus app logs, tamper evidence, retention and protecting the log itself.', level: 'intermediate', minutes: 9 },
  { id: 'enterprise-identity', part: 'security', title: 'Enterprise Identity: SSO & Provisioning', summary: 'B2B sign-in with SAML and OIDC, SCIM provisioning, passkeys, and API keys with a lifecycle.', level: 'intermediate', minutes: 10 },
  // Shipping
  { id: 'testing', part: 'shipping', title: 'Testing', summary: 'Many fast unit tests, fewer integration tests, a handful of end-to-end tests: where each bug gets caught.', level: 'beginner', minutes: 10 },
  { id: 'cicd-deployments', part: 'shipping', title: 'CI/CD & Deployments', summary: 'Every commit built and tested, then rolled out gradually with a way back: rolling, blue-green and canary.', level: 'intermediate', minutes: 12 },
  { id: 'feature-flags-experiments', part: 'shipping', title: 'Feature Flags & Experiments', summary: 'Deploy is not release: a flag service, local evaluation, sticky assignment, exposure logging and A/B test pitfalls.', level: 'intermediate', minutes: 11 },
  { id: 'kubernetes-production', part: 'shipping', title: 'Kubernetes in Production', summary: 'Surviving node drains and zone loss: disruption budgets, topology spread, autoscalers, network policies and stateful sets.', level: 'advanced', minutes: 12 },
  // Whole systems
  { id: 'hld-lld', part: 'whole-systems', title: 'HLD & LLD', summary: 'Zoom from boxes and arrows down to types, interfaces and functions: two levels of the same design.', level: 'intermediate', minutes: 10 },
  { id: 'design-url-shortener', part: 'whole-systems', title: 'Design a URL Shortener', summary: 'Short codes, a read-heavy redirect path, caching and analytics without slowing the redirect.', level: 'intermediate', minutes: 14 },
  { id: 'design-news-feed', part: 'whole-systems', title: 'Design a News Feed', summary: 'Fan-out on write or on read, and the hybrid that handles accounts with millions of followers.', level: 'advanced', minutes: 14 },
  { id: 'design-chat', part: 'whole-systems', title: 'Design a Chat System', summary: 'Persistent connections, delivery across servers, ordering, offline users and receipts.', level: 'advanced', minutes: 14 },
  { id: 'design-ticket-booking', part: 'whole-systems', title: 'Design a Ticket Booking System', summary: 'A flash sale for 50,000 seats: holds that expire, a waiting room, no double booking, and payments that may fail.', level: 'advanced', minutes: 14 },
  { id: 'design-ad-click-aggregation', part: 'whole-systems', title: 'Design Ad Click Aggregation', summary: 'Count billions of clicks per minute exactly enough to bill on: streaming, windows, dedupe, top-K and reconciliation.', level: 'advanced', minutes: 14 },
  { id: 'design-web-crawler', part: 'whole-systems', title: 'Design a Web Crawler', summary: 'Fetch a billion pages politely: the frontier, per-host politeness, dedupe of URLs and content, and recrawl scheduling.', level: 'advanced', minutes: 13 },
  { id: 'design-distributed-cache', part: 'whole-systems', title: 'Design a Distributed Cache', summary: 'A memcached-style fleet: partitioning, eviction, replication, hot keys, cluster membership and client routing.', level: 'advanced', minutes: 13 },
  { id: 'design-proximity-service', part: 'whole-systems', title: 'Design a Proximity Service', summary: 'Find nearby places fast: geohashes and quadtrees, read-heavy caching, moving drivers versus static businesses.', level: 'advanced', minutes: 13 },
  { id: 'design-collaborative-editor', part: 'whole-systems', title: 'Design a Collaborative Editor', summary: 'Many people typing in one document: operational transforms versus CRDTs, presence, cursors and offline edits.', level: 'advanced', minutes: 13 },
  // Engineering practice (entries added by the engineering-practice author)
  { id: 'load-testing', part: 'engineering', title: 'Load Testing & Capacity Planning', summary: 'Find the breaking point before your users do: realistic load, the knee of the curve, headroom and a capacity plan.', level: 'intermediate', minutes: 12 },
  { id: 'profiling-go', part: 'engineering', title: 'Profiling a Slow Go Service', summary: 'CPU, heap, goroutine and mutex profiles: measure where the time and memory go, fix the hot spot, prove it with a benchmark.', level: 'intermediate', minutes: 12 },
  { id: 'zero-downtime-migrations', part: 'engineering', title: 'Zero-downtime Schema Changes', summary: 'Change a busy table without locking it: expand, migrate, backfill in batches, contract, with old and new code running together.', level: 'intermediate', minutes: 11 },
  { id: 'backups-recovery', part: 'engineering', title: 'Backups & Disaster Recovery', summary: 'RPO and RTO, point-in-time recovery, offsite copies, and the restore drill that proves the backups work.', level: 'intermediate', minutes: 11 },
  { id: 'incidents-oncall', part: 'engineering', title: 'Incidents & On-call', summary: 'Alerts that page a human, roles in an incident, mitigate before you fix, runbooks, and a blameless review.', level: 'intermediate', minutes: 11 },
  { id: 'design-docs-reviews', part: 'engineering', title: 'Design Docs & Code Review', summary: 'Decide on paper before code: a design doc, a review that finds the hard questions, ADRs, and pull requests that stay small.', level: 'beginner', minutes: 10 },
  { id: 'cost-aware-design', part: 'engineering', title: 'Cost-aware Design', summary: 'Where the cloud bill comes from, the unit cost of one request, and designs that scale without the bill scaling faster.', level: 'intermediate', minutes: 10 },
  { id: 'multi-tenancy', part: 'engineering', title: 'Multi-tenant Systems', summary: 'Many customers on one system: isolating data, noisy neighbours, per-tenant limits and when a big customer gets its own cell.', level: 'advanced', minutes: 12 },
  { id: 'api-evolution', part: 'engineering', title: 'Evolving an API', summary: 'Change an API that other teams and old app versions depend on: compatible changes, versions, deprecation and contract tests.', level: 'intermediate', minutes: 10 },
  { id: 'supply-chain', part: 'engineering', title: 'Dependencies & Supply Chain', summary: 'Every import is code you run: pinning, go.sum, vulnerability scanning, minimal images, signed builds and provenance.', level: 'intermediate', minutes: 10 },
  { id: 'search-at-scale', part: 'engineering', title: 'Search at Scale', summary: 'Why LIKE stops working: inverted indexes, ranking, keeping the index in sync with the database, and typeahead.', level: 'advanced', minutes: 12 },
  { id: 'chaos-engineering', part: 'engineering', title: 'Chaos Engineering & Game Days', summary: 'Break things on purpose, in small controlled steps, to find weaknesses before an outage does.', level: 'advanced', minutes: 10 },
  { id: 'dynamic-config', part: 'engineering', title: 'Dynamic Config & Kill Switches', summary: 'Config changes are deploys too: validation, staged pushes, last-known-good fallback and kill switches that work at 3 a.m.', level: 'intermediate', minutes: 10 },
  { id: 'production-readiness', part: 'engineering', title: 'Production Readiness Reviews', summary: 'From it works to it can be operated: the launch checklist for monitoring, capacity, failure, security, rollback and ownership.', level: 'intermediate', minutes: 10 },
  { id: 'testing-go-deeply', part: 'engineering', title: 'Testing Go Beyond Examples', summary: 'Property-based tests, fuzzing, goroutine-leak checks, race-enabled CI and mutation testing: tests that find the bugs you did not imagine.', level: 'intermediate', minutes: 10 },
  { id: 'team-delivery', part: 'engineering', title: 'Trunk-based Delivery & Tech Debt', summary: 'Small changes merged daily, monorepo or many repos, and paying down tech debt on purpose instead of by outage.', level: 'beginner', minutes: 9 },
  { id: 'ml-serving', part: 'engineering', title: 'Serving ML & LLM Features', summary: 'A model behind an API: batching, GPU capacity, caching, token-based rate limits, streaming responses and vector search.', level: 'advanced', minutes: 11 },
  // --- end Engineering practice
]
