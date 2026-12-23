import type { ProdStage, Track } from '../types/content.ts'

/**
 * The three learning tracks (spec 02 §1) and the Track C stage path.
 * Track A and B are level-based; Track C is an ordered path of combined projects
 * (projects-prod.ts) whose prerequisites point into both tracks.
 */
export const tracks: Track[] = [
  {
    id: 'go',
    title: 'Go Engineering',
    short: 'Go',
    description:
      'From your first Go program to production Go: fundamentals, core language, the standard library, concurrency, backend services, runtime internals and the practices that keep Go services healthy in production. Every example runs on real Go.',
    levelIds: ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7'],
  },
  {
    id: 'sd',
    title: 'System Design & Software Architecture',
    short: 'System design',
    description:
      'How systems are built and why: computer science and networking foundations, software architecture, database internals, distributed systems, scalability, cloud infrastructure, reliability and security, and real-world designs. Concepts are taught intuition-first with interactive simulations, explicit trade-offs and a Go implementation of each core idea.',
    levelIds: ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'],
  },
  {
    id: 'prod',
    title: 'Production System Engineering',
    short: 'Production',
    description:
      'Where the two tracks meet: progressively harder projects that build real systems in Go — an HTTP service, a database-backed API, job processing, caching, rate limiting, messaging, multiple communicating services, observability and deployment — ending in a capstone platform you design, build, break and operate.',
    levelIds: [],
  },
]

/** Track C: ordered stages. Prerequisites are recommended lessons from both tracks. */
export const prodStages: ProdStage[] = [
  {
    id: 'prod-s1-single-service',
    title: 'Stage 1 · A solid single service',
    summary:
      'Build one Go service the way production teams do: explicit layers, timeouts, graceful shutdown, configuration from the environment, consistent errors, and PostgreSQL behind a repository with migrations, pooling and transactions. Everything later stands on this.',
    projectIds: ['pc-http-server-architecture', 'pc-postgres-service'],
    prerequisites: [
      'l3-http-handlers',
      'l3-middleware-pattern',
      'l3-context-http',
      'l5-database-sql-basics',
      'l5-transactions',
      'b1-web-http',
      'b2-arch-layered-hexagonal',
      'b2-arch-api-design',
      'b3-db-indexes-btree',
      'b3-db-transactions-isolation',
    ],
  },
  {
    id: 'prod-s2-concurrency-async',
    title: 'Stage 2 · Concurrency and asynchronous work',
    summary:
      'Move slow work off the request path. Build a concurrent job system with bounded queues, worker pools, retries and cancellation, then put a real broker between producers and consumers and make consumers idempotent so at-least-once delivery is safe.',
    projectIds: ['pc-job-processing', 'pc-message-queue'],
    prerequisites: [
      'l4-worker-pool',
      'l4-pipeline-cancellation',
      'l4-context-cancel',
      'l4-graceful-shutdown',
      'l5-background-jobs',
      'l5-message-queues',
      'l5-outbox',
      'b5-scale-queues-backpressure',
      'b4-msg-delivery-semantics',
      'b4-dist-sagas-idempotency',
    ],
  },
  {
    id: 'prod-s3-performance',
    title: 'Stage 3 · Performance under load',
    summary:
      'Protect the database and the service from load. Add a Redis cache with stampede protection and a measured hit ratio, then a token-bucket rate limiter that works on one instance and across many. Load-test before and after so every claim is measured.',
    projectIds: ['pc-redis-cache-layer', 'pc-rate-limiter'],
    prerequisites: [
      'l5-caching-strategies',
      'l5-redis',
      'l5-rate-limiting',
      'l7-load-testing-method',
      'b5-scale-caching',
      'b5-cache-invalidation-stampede',
      'b5-scale-rate-limiting',
      'b3-access-redis-caching',
      'b5-perf-load-testing',
    ],
  },
  {
    id: 'prod-s4-distributed',
    title: 'Stage 4 · Distributed services',
    summary:
      'Split work across services only where it pays off. Connect Go services over gRPC and HTTP with deadlines, retries and circuit breakers, then build an order flow across several services held together by a saga, an outbox and idempotent consumers — and break it on purpose.',
    projectIds: ['pc-service-communication', 'pc-microservices-system'],
    prerequisites: [
      'l7-grpc-basics',
      'l7-protobuf-schemas',
      'l7-communication-resilience',
      'l7-microservices-boundaries',
      'b2-arch-monolith-microservices',
      'b4-dist-cap-consistency',
      'b4-dist-sagas-idempotency',
      'b4-dtx-outbox-cdc',
      'b7-rel-resilience-patterns',
    ],
  },
  {
    id: 'prod-s5-operate',
    title: 'Stage 5 · Observe and deploy',
    summary:
      'Make the system visible and shippable. Instrument services with OpenTelemetry, define SLOs and burn-rate alerts, then containerize, deploy to Kubernetes with probes and rolling or canary releases, and automate it all in a CI/CD pipeline.',
    projectIds: ['pc-otel-instrumentation', 'pc-k8s-deployment'],
    prerequisites: [
      'l7-otel-setup',
      'l7-otel-instrumentation',
      'l7-docker-multistage',
      'l7-k8s-deploying',
      'l7-k8s-probes-shutdown',
      'l7-github-actions-ci',
      'b7-rel-observability-slos',
      'b7-obs-opentelemetry',
      'b6-cloud-containers',
      'b6-cloud-kubernetes',
      'b6-delivery-strategies',
    ],
  },
  {
    id: 'prod-s6-capstone',
    title: 'Stage 6 · Capstone platform',
    summary:
      'Design, build, secure and operate a complete platform: write the design doc and ADRs first, implement it from the earlier stages\' parts, threat-model it, load-test it against SLOs, and run a chaos game day with a blameless postmortem.',
    projectIds: ['pc-capstone-platform'],
    prerequisites: [
      'b8-sd-method',
      'b2-doc-adrs',
      'b7-sec-threat-modeling',
      'b7-sec-owasp-api',
      'b7-chaos-engineering',
      'b7-ops-incident-response',
      'b5-perf-capacity-planning',
      'l7-reliability-slos',
      'l7-incident-response',
    ],
  },
]
