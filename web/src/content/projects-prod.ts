import type { Project } from '../types/content.ts'

/**
 * TRACK C — Production System Engineering projects. Each project applies system design lessons
 * (`sdConcepts`, Track B lesson ids) with Go skills (`requiredConcepts`, Track A module/lesson ids).
 * Every project includes deliberate failure experiments inside its milestones.
 */
export const prodProjects: Project[] = [
  {
    id: 'pc-http-server-architecture',
    track: 'prod',
    sdConcepts: ['b1-web-http', 'b2-arch-layered-hexagonal', 'b2-found-modularity-dependencies', 'b2-ops-twelve-factor', 'b2-ops-stateless-disposable', 'b2-arch-api-design', 'b2-api-pagination-idempotency', 'b2-doc-adrs'],
    title: 'Production HTTP server architecture',
    tier: 'beginner',
    levelId: 'b2',
    summary: 'A small "notes" HTTP service structured with ports and adapters, configured from the environment, with timeouts, health checks, consistent errors and graceful shutdown.',
    description: `The first Track C project turns architecture vocabulary into a codebase you can point at. You build a deliberately small domain (notes with tags) so that all of the attention goes to structure: where HTTP ends and the domain begins, which way dependencies point, how configuration enters, and how the process behaves when it starts, is overloaded, and is told to stop.

Storage is an in-memory adapter behind a port; the PostgreSQL project (pc-postgres-service) later swaps in a real adapter without touching the domain. Write an ADR for each non-obvious decision you make (router choice, error format, pagination style).`,
    learn: [
      'Ports and adapters in Go: the domain owns its interfaces, adapters implement them',
      'net/http server configuration: Read/ReadHeader/Write/Idle timeouts and MaxHeaderBytes',
      'Twelve-factor configuration from the environment with validation at startup',
      'A single error model (RFC 9457 problem details) mapped from domain errors in one place',
      'Liveness vs readiness and graceful shutdown on SIGTERM',
      'Recording decisions as ADRs',
    ],
    requiredConcepts: ['l2-m17-interfaces', 'l3-m01-project-structure', 'l3-m11-http-servers', 'l3-m13-middleware', 'l3-m14-context', 'l3-m29-structured-logging', 'l5-m03-net-http', 'l5-m04-routing', 'l5-m06-responses', 'l5-m28-configuration', 'l5-m30-graceful-shutdown', 'l7-m03-hexagonal'],
    features: [
      'CRUD for notes with Go 1.22+ ServeMux patterns ("GET /v1/notes/{id}", "POST /v1/notes")',
      'Cursor pagination on GET /v1/notes with a capped limit',
      'Problem-details JSON errors with stable "type" URIs',
      'Middleware chain: recover, request ID, slog access log, body size limit',
      'GET /healthz (liveness) and GET /readyz (readiness that flips to 503 during shutdown)',
      'Config from env (PORT, LOG_LEVEL, SHUTDOWN_TIMEOUT) with fail-fast validation',
      'Graceful shutdown draining in-flight requests',
    ],
    architecture: `\`\`\`
client ──HTTP──▶ http.Server (timeouts)
                   └─ middleware: recover → requestID → accessLog → maxBytes
                        └─ httpapi handlers  (decode / validate / encode, error mapping)
                             └─ notes.Service  (domain rules; depends on notes.Repository port)
                                  └─ memstore adapter (implements notes.Repository)
\`\`\`
Dependencies point inward: \`httpapi\` imports \`notes\`; \`memstore\` imports \`notes\`; \`notes\` imports neither. \`cmd/notesd/main.go\` is the only place that knows every package — it reads config, builds adapters, wires the service and runs the server. The process is stateless apart from the in-memory adapter, which is explicitly marked as a development-only backing service.`,
    folderStructure: `notesd/
├── go.mod
├── cmd/notesd/main.go          # config → wiring → run → shutdown
├── internal/
│   ├── config/config.go        # env parsing + validation
│   ├── notes/
│   │   ├── note.go             # Note, Validate(), domain errors
│   │   ├── service.go          # use cases
│   │   └── repository.go       # port (interface)
│   ├── memstore/
│   │   ├── memstore.go         # adapter: map + sync.RWMutex
│   │   └── memstore_test.go
│   └── httpapi/
│       ├── server.go           # routes + middleware wiring
│       ├── handlers.go
│       ├── problem.go          # domain error → problem details
│       ├── middleware.go
│       └── handlers_test.go
└── docs/adr/
    ├── 0001-record-architecture-decisions.md
    └── 0002-problem-details-errors.md`,
    milestones: [
      {
        id: 'pc-http-server-architecture-m1',
        title: 'Domain first',
        description: 'Model notes and their rules with no HTTP and no storage in sight.',
        tasks: [
          'Define Note (ID, Title, Body, Tags, CreatedAt) and Validate() returning field-level errors',
          'Define the Repository port in package notes (Create, Get, List(cursor, limit), Update, Delete)',
          'Define sentinel domain errors: ErrNotFound, ErrConflict, ErrInvalid',
          'Implement Service with an injected clock (func() time.Time) and ID generator',
          'Unit-test the service against a tiny fake repository',
        ],
        hint: 'If package notes imports net/http or database/sql, the arrow points the wrong way. The interface belongs to the consumer.',
      },
      {
        id: 'pc-http-server-architecture-m2',
        title: 'In-memory adapter',
        description: 'A concurrency-safe adapter that satisfies the port.',
        tasks: [
          'Implement memstore with map[string]Note guarded by sync.RWMutex',
          'Return copies, never pointers into the map (tags slice included)',
          'Implement List ordered by (CreatedAt, ID) so a cursor is stable',
          'Run the shared repository contract tests with -race',
        ],
        hint: 'Write the repository tests as a function that takes a notes.Repository; the PostgreSQL adapter in the next project will reuse them unchanged.',
      },
      {
        id: 'pc-http-server-architecture-m3',
        title: 'HTTP adapter',
        description: 'Handlers that translate HTTP to use cases and back.',
        tasks: [
          'Register routes with method+path patterns and read ids with r.PathValue',
          'readJSON helper: http.MaxBytesReader, DisallowUnknownFields, reject trailing data',
          'Map domain errors to problem details (404, 409, 422) in one function',
          'Return 201 with a Location header on create, 204 on delete',
          'Cursor pagination: opaque base64 cursor, limit default 20, max 100',
        ],
        hint: 'Handlers should be boring: decode, call one service method, encode. Any if-statement about business rules belongs in the service.',
      },
      {
        id: 'pc-http-server-architecture-m4',
        title: 'Configuration and middleware',
        description: 'Twelve-factor config and cross-cutting concerns.',
        tasks: [
          'Parse env into a Config struct once at startup; exit non-zero with a clear message on invalid values',
          'Recover middleware that logs the stack with slog and returns a 500 problem',
          'Request ID middleware (accept X-Request-ID or generate one) stored in context and logged',
          'Access log with method, route pattern, status, bytes, duration',
          'Write ADR 0002 explaining the error format and its alternatives',
        ],
        hint: 'Capture status with a ResponseWriter wrapper that implements Unwrap() so http.ResponseController keeps working.',
      },
      {
        id: 'pc-http-server-architecture-m5',
        title: 'Lifecycle and failure experiments',
        description: 'Start, stop and misbehave on purpose.',
        tasks: [
          'Set ReadHeaderTimeout, ReadTimeout, WriteTimeout and IdleTimeout explicitly',
          'Use signal.NotifyContext for SIGINT/SIGTERM; flip /readyz to 503, then call Server.Shutdown with a deadline',
          'Experiment: add a debug endpoint that sleeps 10 s, start a request, send SIGTERM — confirm the request completes and new connections are refused',
          'Experiment: open a connection with nc and send headers one byte per second (slowloris) — confirm ReadHeaderTimeout closes it',
          'Experiment: POST a 50 MB body — confirm 413 from MaxBytesReader and flat memory',
          'Record what you observed for each experiment in the README',
        ],
        hint: 'Readiness should fail before Shutdown begins so a load balancer stops sending new traffic while in-flight requests drain.',
      },
      {
        id: 'pc-http-server-architecture-m6',
        title: 'Tests',
        description: 'Confidence at each layer.',
        tasks: [
          'Table-driven handler tests with httptest.NewRecorder for every status path',
          'An end-to-end test with httptest.NewServer and a real http.Client',
          'A shutdown test: an in-flight request finishes after Shutdown is called',
          'go vet ./... and go test -race ./... in a Makefile target',
        ],
        hint: 'Inject the clock and ID generator so JSON responses are byte-for-byte comparable in tests.',
      },
    ],
    testing: [
      'Service unit tests with a fake repository and injected clock',
      'Repository contract tests run against memstore with -race',
      'Handler tests for 200/201/204/400/404/409/413/422',
      'End-to-end test via httptest.NewServer',
      'Graceful shutdown test',
    ],
    stretchGoals: [
      'OpenAPI 3.1 document checked in CI against the routes',
      'ETag and If-None-Match on GET /v1/notes/{id}',
      'Idempotency-Key support on POST /v1/notes',
      'An architecture fitness test that fails if internal/notes imports net/http',
    ],
    evaluation: [
      'Domain package has no HTTP or storage imports',
      'All server timeouts set; shutdown drains in-flight requests',
      'Errors are consistent problem-details documents',
      'Config validated at startup; nothing read from env later',
      'Failure experiments performed and written up',
      'At least two ADRs present',
    ],
    estimatedHours: 12,
  },
  {
    id: 'pc-postgres-service',
    track: 'prod',
    sdConcepts: ['b3-rel-model-sql', 'b3-exec-explain', 'b3-db-indexes-btree', 'b3-idx-index-design', 'b3-db-transactions-isolation', 'b3-db-mvcc-locking', 'b3-schema-modeling', 'b3-schema-migrations', 'b3-access-connection-pooling', 'b3-scale-read-replicas'],
    title: 'PostgreSQL-backed service',
    tier: 'intermediate',
    levelId: 'b3',
    summary: 'An inventory and reservation service on PostgreSQL with pgx: migrations, indexes justified by EXPLAIN, correct transactions under concurrency, and a tuned connection pool.',
    description: `Build "stock": products, warehouses, stock levels and reservations. The interesting part is concurrency — two customers reserving the last unit at the same instant must not both succeed — plus making reads fast with indexes you can justify from query plans.

You will implement the same reservation three ways (SELECT ... FOR UPDATE, a conditional UPDATE, and SERIALIZABLE with retry), measure them, and write down which you would ship and why. Then you will break the database on purpose and watch how your service reacts.`,
    learn: [
      'pgx/v5 and pgxpool: context-aware queries, pool configuration and metrics',
      'Versioned migrations including an online (expand/contract) change',
      'Choosing indexes from EXPLAIN (ANALYZE, BUFFERS) output',
      'Isolation levels and lost updates in practice; row locks; serialization failures and retries',
      'Deadlocks: how to cause one, how PostgreSQL reports it, how lock ordering prevents it',
      'Pool sizing and what happens when the pool is exhausted',
    ],
    requiredConcepts: ['l5-m13-sql', 'l5-m14-postgresql', 'l5-m15-database-sql', 'l5-m16-drivers', 'l5-m17-connection-pooling', 'l5-m18-transactions', 'l5-m19-migrations', 'l5-m20-repository-pattern', 'l4-m26-context-cancellation', 'l3-m22-testing'],
    features: [
      'Products, warehouses and per-warehouse stock levels',
      'POST /v1/reservations reserves N units atomically; expires after a TTL unless confirmed',
      'Confirm and cancel reservations; a background sweeper releases expired ones',
      'Search products by SKU prefix and category with keyset pagination',
      'Migrations applied by a "migrate" subcommand (goose or golang-migrate)',
      'Pool and query metrics exposed at /debug/vars (expvar) or /metrics',
    ],
    architecture: `\`\`\`
HTTP handlers ─▶ stock.Service ─▶ stock.Repository (port)
                                     └─ postgres adapter ─▶ pgxpool.Pool ─▶ PostgreSQL
background: expiry sweeper (ticker) ─▶ stock.Service.ReleaseExpired
\`\`\`
Tables: products(id, sku UNIQUE, name, category), warehouses(id, name), stock(product_id, warehouse_id, on_hand, reserved, PRIMARY KEY(product_id, warehouse_id), CHECK (reserved <= on_hand)), reservations(id, product_id, warehouse_id, qty, status, expires_at). The CHECK constraint is the last line of defense: even buggy code cannot oversell. Every repository method takes a context and the service decides transaction boundaries through a \`WithTx(ctx, func(tx Repo) error)\` helper.`,
    folderStructure: `stock/
├── go.mod
├── cmd/stock/main.go            # serve | migrate subcommands
├── internal/
│   ├── stock/                   # domain + service + ports
│   ├── postgres/
│   │   ├── repo.go
│   │   ├── tx.go                # WithTx, retry on 40001/40P01
│   │   └── repo_test.go         # testcontainers or TEST_DATABASE_URL
│   ├── httpapi/
│   └── sweeper/sweeper.go
├── migrations/
│   ├── 00001_init.sql
│   ├── 00002_indexes.sql
│   └── 00003_add_reservation_source.sql
├── bench/reserve_test.go         # concurrent reservation benchmark
└── compose.yaml                  # postgres:17 + optional replica`,
    milestones: [
      {
        id: 'pc-postgres-service-m1',
        title: 'Schema and migrations',
        description: 'A schema that enforces its own invariants.',
        tasks: [
          'Run PostgreSQL with Docker Compose; connect with pgxpool from DATABASE_URL',
          'Write the initial migration with primary keys, foreign keys, NOT NULL and the CHECK (reserved <= on_hand) constraint',
          'Add a migrate subcommand using github.com/pressly/goose/v3 or github.com/golang-migrate/migrate/v4',
          'Seed 1,000,000 products with generate_series for realistic plans',
        ],
        hint: 'Let the database reject impossible states. Application checks are for good error messages; constraints are for correctness.',
      },
      {
        id: 'pc-postgres-service-m2',
        title: 'Repository and indexes',
        description: 'Reads that stay fast as data grows.',
        tasks: [
          'Implement the repository with pgx, $1 placeholders and context on every call',
          'Run EXPLAIN (ANALYZE, BUFFERS) on SKU-prefix search and category listing before adding indexes; save the plans',
          'Add a B-tree index suited to prefix search (text_pattern_ops or a COLLATE "C" column) and a composite (category, id) index for keyset pagination',
          'Re-run the plans and record the difference in rows read and buffers hit',
        ],
        hint: 'Keyset pagination: WHERE (category, id) > ($1, $2) ORDER BY category, id LIMIT $3 can walk the composite index; OFFSET cannot skip work.',
      },
      {
        id: 'pc-postgres-service-m3',
        title: 'Concurrent reservations, three ways',
        description: 'Correctness under contention.',
        tasks: [
          'Version A: BEGIN; SELECT ... FOR UPDATE on the stock row; check; UPDATE; COMMIT',
          'Version B: a single conditional UPDATE stock SET reserved = reserved + $qty WHERE ... AND on_hand - reserved >= $qty, checking RowsAffected',
          'Version C: SERIALIZABLE transaction with a retry loop on SQLSTATE 40001',
          'A test that fires 100 concurrent reservations of 1 unit at stock of 10 and asserts exactly 10 succeed for each version',
          'Benchmark the three and write a short ADR choosing one',
        ],
        hint: 'Detect retryable errors with errors.As into *pgconn.PgError and compare Code; always cap retries and add jittered backoff.',
      },
      {
        id: 'pc-postgres-service-m4',
        title: 'Deadlocks and the expiry sweeper',
        description: 'Locks in more than one row.',
        tasks: [
          'Add a "transfer stock between warehouses" operation that locks two stock rows',
          'Experiment: run two transfers A→B and B→A concurrently in a loop until PostgreSQL reports deadlock_detected (40P01); capture the server log entry',
          'Fix it by locking rows in a deterministic order (by warehouse_id) and show the deadlocks stop',
          'Implement the sweeper releasing expired reservations in small batches using FOR UPDATE SKIP LOCKED so several instances can run it',
        ],
        hint: 'SKIP LOCKED lets multiple sweepers share work without blocking each other; keep each batch transaction short.',
      },
      {
        id: 'pc-postgres-service-m5',
        title: 'Pool tuning and failure experiments',
        description: 'Watch the pool, then starve it and break the database.',
        tasks: [
          'Expose pool.Stat() (acquired, idle, total, empty-acquire count, acquire duration) as metrics',
          'Experiment: set MaxConns=4, hold a connection 2 s in a debug endpoint, load-test reservations — observe acquire wait and p99 latency climb; confirm request contexts with deadlines fail fast instead of queueing forever',
          'Experiment: docker compose stop postgres under load — verify /readyz goes 503, requests fail quickly with a 503 problem, and the service recovers on restart without a process restart',
          'Experiment: run a long ALTER TABLE ... ADD COLUMN ... DEFAULT volatile_expr in one session and observe blocked queries in pg_stat_activity; then redo it as an expand/contract migration',
        ],
        hint: 'pg_stat_activity and pg_locks show who waits for whom. Set statement_timeout and lock_timeout for migrations so they fail instead of blocking the site.',
      },
      {
        id: 'pc-postgres-service-m6',
        title: 'Read replica (optional but recommended)',
        description: 'Scale reads and meet replication lag.',
        tasks: [
          'Add a streaming replica in Compose and a second pool for read-only queries',
          'Route product search to the replica and reservations to the primary',
          'Experiment: reserve then immediately GET the reservation through the replica path — reproduce a stale read, then fix with read-your-writes routing for that user for a short window',
        ],
        hint: 'pg_last_xact_replay_timestamp() on the replica gives an approximate lag you can export as a metric.',
      },
    ],
    testing: [
      'Repository contract tests (reused from pc-http-server-architecture where shapes overlap) against real PostgreSQL via testcontainers-go or TEST_DATABASE_URL',
      'Concurrency tests asserting no oversell for each reservation strategy',
      'Migration up/down round trip in CI',
      'Retry helper unit tests with injected errors (40001, 40P01, non-retryable)',
    ],
    stretchGoals: [
      'Generate queries with sqlc',
      'Partition reservations by month with declarative partitioning and drop old partitions',
      'Put PgBouncer in transaction mode in front and document what breaks (session state, prepared statements)',
      'Outbox table for "stock changed" events, consumed in pc-message-queue',
    ],
    evaluation: [
      'No oversell under concurrent load, proven by tests',
      'Every index justified by a before/after plan',
      'Deadlock reproduced, explained and fixed',
      'Pool settings chosen from measurements, with fast failure when exhausted',
      'Service degrades and recovers cleanly when PostgreSQL disappears',
    ],
    estimatedHours: 20,
  },
  {
    id: 'pc-job-processing',
    track: 'prod',
    sdConcepts: ['b5-scale-queues-backpressure', 'b5-traffic-load-shedding', 'b4-fund-failure-models', 'b4-msg-delivery-semantics', 'b4-dist-sagas-idempotency', 'b7-rel-resilience-patterns', 'b5-perf-bottlenecks', 'b6-linux-processes'],
    title: 'Concurrent job processing system',
    tier: 'intermediate',
    levelId: 'b5',
    summary: 'A durable job queue on PostgreSQL with a Go worker pool: bounded concurrency, leases, retries with backoff, dead-lettering, backpressure and graceful drain.',
    description: `Many systems need "do this later, reliably": send an email, resize an image, call a slow partner API. Build a job system where producers enqueue jobs over HTTP, jobs are stored durably in PostgreSQL, and a pool of Go workers claims them with leases, runs them with deadlines, retries failures with exponential backoff and jitter, and moves poison jobs to a dead-letter state.

The system design lessons are delivery semantics (jobs run at least once, so handlers must be idempotent), backpressure (what happens when producers outpace workers) and failure (what happens when a worker dies mid-job).`,
    learn: [
      'Worker pools with bounded concurrency, context cancellation and errgroup',
      'Claiming work safely with SELECT ... FOR UPDATE SKIP LOCKED and leases',
      'At-least-once execution and idempotent job handlers',
      'Retries with capped exponential backoff and full jitter; dead-letter handling',
      'Backpressure: bounded queues, 429/503 with Retry-After, admission by queue depth',
      'Graceful drain on SIGTERM and lease recovery after a crash',
    ],
    requiredConcepts: ['l4-m14-worker-pools', 'l4-m12-select', 'l4-m20-waitgroup', 'l4-m26-context-cancellation', 'l4-m27-timeouts-deadlines', 'l4-m28-graceful-shutdown', 'l4-m29-concurrency-patterns', 'l4-m30-common-mistakes', 'l5-m23-background-jobs', 'l5-m18-transactions'],
    features: [
      'POST /v1/jobs {type, payload, idempotency_key, run_at?} returning 202 with a job id',
      'Job states: queued → running → succeeded | failed(retrying) | dead',
      'Worker pool with configurable concurrency per job type',
      'Leases with heartbeat extension; expired leases are reclaimed',
      'Retry policy per type: max attempts, base delay, cap, full jitter',
      'Admission control: reject new jobs with 503 + Retry-After when queued depth exceeds a limit',
      'GET /v1/jobs/{id}; requeue endpoint for dead jobs',
    ],
    architecture: `\`\`\`
producers ──HTTP──▶ api (enqueue, admission control) ──SQL──▶ jobs table (PostgreSQL)
                                                                 ▲
worker process ×N: poller ──claim (FOR UPDATE SKIP LOCKED, set lease)┘
     └─ bounded pool (semaphore) ─▶ handler(ctx with deadline) ─▶ complete / fail+schedule retry / dead
     └─ heartbeat goroutine extends leases of running jobs
reaper: jobs WHERE status='running' AND lease_until < now() → queued (attempt kept)
\`\`\`
The poller only claims as many jobs as it has free worker slots, so the database is the queue and the worker semaphore is the backpressure. Idempotency keys are a UNIQUE column so duplicate submits return the existing job.`,
    folderStructure: `jobs/
├── go.mod
├── cmd/
│   ├── jobs-api/main.go
│   └── jobs-worker/main.go
├── internal/
│   ├── queue/
│   │   ├── store.go          # Enqueue, Claim, Complete, Fail, Reap (PostgreSQL)
│   │   └── store_test.go
│   ├── worker/
│   │   ├── pool.go           # semaphore, poller, heartbeat, drain
│   │   ├── retry.go          # backoff with injected rand + clock
│   │   └── pool_test.go
│   ├── handlers/             # example job types: email (fake), thumbnail, webhook
│   └── httpapi/
└── migrations/`,
    milestones: [
      {
        id: 'pc-job-processing-m1',
        title: 'In-memory pool first',
        description: 'Get the concurrency right before adding durability.',
        tasks: [
          'Define Job and a Handler interface: Handle(ctx, Job) error',
          'Worker pool with a fixed number of goroutines reading from a channel; results reported on another channel',
          'Per-job deadline via context.WithTimeout; handlers must honor ctx',
          'Shutdown: stop accepting, wait for running jobs up to a deadline, then cancel',
          'Test with -race and testing/synctest for timeouts',
        ],
        hint: 'Make sure every goroutine has an exit path; a leak test that counts runtime.NumGoroutine before and after is cheap insurance.',
      },
      {
        id: 'pc-job-processing-m2',
        title: 'Durable queue in PostgreSQL',
        description: 'Jobs survive restarts.',
        tasks: [
          'jobs table: id, type, payload jsonb, status, attempts, max_attempts, run_at, lease_until, last_error, idempotency_key UNIQUE',
          'Partial index on (run_at) WHERE status = \'queued\'',
          'Claim(n): UPDATE ... WHERE id IN (SELECT id ... WHERE status=\'queued\' AND run_at <= now() ORDER BY run_at LIMIT n FOR UPDATE SKIP LOCKED) RETURNING *',
          'Enqueue with ON CONFLICT (idempotency_key) DO NOTHING and return the existing job',
        ],
        hint: 'Claiming and marking as running must be one statement or one transaction; otherwise two workers can grab the same job.',
      },
      {
        id: 'pc-job-processing-m3',
        title: 'Retries, leases and dead letters',
        description: 'Failure is the normal case.',
        tasks: [
          'On error: attempts+1, run_at = now + backoff(attempt), status queued — or dead when attempts reach max',
          'Backoff = random(0, min(cap, base·2^attempt)) with rand and clock injected for tests',
          'Heartbeat goroutine extends lease_until for running jobs every lease/3',
          'Reaper requeues jobs whose lease expired',
          'Distinguish permanent errors (bad payload) from transient ones and dead-letter permanent ones immediately',
        ],
        hint: 'Define a wrapper type like Permanent{err} and check with errors.As; do not retry what can never succeed.',
      },
      {
        id: 'pc-job-processing-m4',
        title: 'Idempotent handlers',
        description: 'At-least-once means some jobs run twice.',
        tasks: [
          'Write a "charge" demo handler that calls a fake payments API with the job id as its idempotency key',
          'Write a "send email" handler that records sent message ids in a table in the same transaction as marking the job done',
          'Prove it: force a crash after the side effect and before Complete, restart, and assert the effect happened once',
        ],
        hint: 'Ask of every handler: if this runs twice, what breaks? Then make the second run a no-op.',
      },
      {
        id: 'pc-job-processing-m5',
        title: 'Backpressure and failure experiments',
        description: 'Overload and crash it on purpose.',
        tasks: [
          'Admission control: if queued depth > limit, return 503 with Retry-After; measure depth with a cheap cached count',
          'Experiment: produce 500 jobs/s against workers that can do 100 jobs/s — chart queue depth and end-to-end latency with and without admission control',
          'Experiment: kill -9 a worker while jobs run — confirm the reaper requeues them after the lease and they complete once (thanks to idempotency)',
          'Experiment: make a handler fail 100% — confirm retries back off, spread out (jitter), and end in dead without hammering the dependency',
          'Experiment: send SIGTERM during load — confirm in-flight jobs finish or are released, none are lost',
        ],
        hint: 'Without a bound, a queue converts overload into ever-growing latency; with a bound, it converts overload into fast, honest rejections.',
      },
      {
        id: 'pc-job-processing-m6',
        title: 'Observability',
        description: 'See the queue.',
        tasks: [
          'Metrics: jobs enqueued/succeeded/failed/dead by type, queue depth, oldest job age, handler duration histogram',
          'Structured logs with job id, type, attempt',
          'Alert idea written in README: oldest queued job age above N minutes',
        ],
        hint: 'Oldest-job age is a better user-facing signal than queue depth: it tells you how late work is.',
      },
    ],
    testing: [
      'Pool unit tests with fake handlers, -race and goroutine-leak checks',
      'Backoff tests with injected rand and clock (bounds and cap)',
      'Store integration tests: concurrent Claim never returns the same job twice',
      'Crash-recovery test: lease expiry requeues a job',
      'Idempotency test: duplicate enqueue returns the same job id',
    ],
    stretchGoals: [
      'Scheduled and cron-like recurring jobs',
      'Per-type rate limits for jobs that call external APIs',
      'Priorities with separate pools so low-priority floods cannot starve urgent work',
      'Swap the PostgreSQL queue for the broker from pc-message-queue and compare',
    ],
    evaluation: [
      'No job lost on worker crash or shutdown; duplicates harmless',
      'Bounded concurrency and bounded queue; overload produces 503 not timeouts',
      'Retries use capped exponential backoff with jitter; permanent errors dead-letter immediately',
      'Failure experiments run and written up with charts or numbers',
    ],
    estimatedHours: 18,
  },
  {
    id: 'pc-redis-cache-layer',
    track: 'prod',
    sdConcepts: ['b5-scale-caching', 'b5-cache-invalidation-stampede', 'b5-cache-cdn-http', 'b3-access-redis-caching', 'b3-access-redis-structures', 'b7-res-bulkheads-degradation', 'b1-est-latency-throughput'],
    title: 'Caching layer with Redis',
    tier: 'intermediate',
    levelId: 'b5',
    summary: 'Put a two-tier cache (in-process LRU + Redis) in front of the PostgreSQL service, with invalidation on write, stampede protection, hot-key handling and graceful degradation when Redis fails.',
    description: `Take the read path of pc-postgres-service (or any slow read endpoint) and make it fast without serving wrong data. You will implement cache-aside with go-redis, invalidate on writes, coalesce concurrent misses with singleflight, add a small in-process LRU for hot keys, and set HTTP caching headers so clients and CDNs can help.

Then you will measure: hit ratio, database queries per second, and p99 latency, before and after — and kill Redis to prove the service survives.`,
    learn: [
      'Cache-aside with TTLs, negative caching and versioned keys',
      'Invalidation on write and the delete-then-read race',
      'Stampede protection: singleflight, jittered TTLs, early refresh',
      'Two-tier caching (local LRU + Redis) and its consistency cost',
      'Treating the cache as optional: timeouts, circuit breaking and fallback to the database',
      'HTTP caching with Cache-Control and ETag',
    ],
    requiredConcepts: ['l5-m21-caching', 'l5-m22-redis', 'l4-m18-mutex', 'l4-m27-timeouts-deadlines', 'l3-m19-generics', 'l3-m25-benchmarks', 'l7-m26-load-testing'],
    features: [
      'Generic Cache[K, V] interface with LRU (in-process) and Redis implementations',
      'Read-through helper GetOrLoad(ctx, key, ttl, loader) with singleflight',
      'Invalidation on product update and stock change (DEL after commit)',
      'Negative caching for not-found ids with a short TTL',
      'Per-call Redis timeouts and a breaker that bypasses the cache when Redis is unhealthy',
      'ETag + Cache-Control: max-age on product reads',
      'Metrics: hits, misses, loads, load errors, Redis latency',
    ],
    architecture: `\`\`\`
GET /v1/products/{id}
  └─ local LRU (≈1,000 hot entries, TTL 5 s)
       └─ miss → Redis GET product:v1:{id} (timeout 20 ms, breaker)
            └─ miss → singleflight(key) → PostgreSQL → SET with TTL 5 min ± jitter
PUT /v1/products/{id}
  └─ UPDATE in transaction → COMMIT → DEL product:v1:{id} (+ publish invalidation for local LRUs)
\`\`\`
The database stays the source of truth. The local tier trades a few seconds of possible staleness across instances for protection against hot keys; a Redis pub/sub channel tells other instances to drop local entries. If Redis is down the breaker opens and reads go straight to the database through singleflight, which bounds the extra load.`,
    folderStructure: `cachelayer/
├── go.mod
├── internal/
│   ├── cache/
│   │   ├── cache.go          # Cache[K,V] interface
│   │   ├── lru.go            # container/list + map, injected clock
│   │   ├── redis.go          # go-redis/v9 adapter, JSON codec, timeouts
│   │   ├── loader.go         # GetOrLoad with singleflight + jitter
│   │   ├── breaker.go
│   │   └── *_test.go         # miniredis for unit tests
│   └── products/             # service wired with the cache
├── loadtest/main.go          # zipf-distributed key load generator
└── compose.yaml              # postgres + redis`,
    milestones: [
      {
        id: 'pc-redis-cache-layer-m1',
        title: 'Baseline and LRU',
        description: 'Measure first, then build the simplest cache.',
        tasks: [
          'Write a load generator that requests product ids with a Zipf distribution (math/rand/v2 has Zipf) at a fixed rate',
          'Record baseline p50/p99 latency and database QPS without a cache',
          'Implement a generic LRU with TTL and an injected clock; tests for eviction order and expiry',
        ],
        hint: 'Real traffic is skewed; uniform random keys make caches look worse than they are.',
      },
      {
        id: 'pc-redis-cache-layer-m2',
        title: 'Redis cache-aside',
        description: 'A shared cache all instances can use.',
        tasks: [
          'Connect with github.com/redis/go-redis/v9; set Dial/Read/Write timeouts and pool size',
          'Implement GetOrLoad: GET → on redis.Nil call loader → SET with TTL',
          'Versioned keys (product:v1:{id}) so a schema change is a key change',
          'Negative caching with a short TTL for not-found',
          'Unit-test with github.com/alicebob/miniredis/v2; integration-test against real Redis',
        ],
        hint: 'Distinguish redis.Nil (a miss) from real errors; a real error should not be treated as "not found".',
      },
      {
        id: 'pc-redis-cache-layer-m3',
        title: 'Invalidation and stampedes',
        description: 'Correctness and thundering herds.',
        tasks: [
          'Delete the key after the write transaction commits, never before',
          'Reproduce the stale-set race: reader loads old value, writer commits and deletes, reader sets old value — write a test that forces this interleaving',
          'Mitigate with a short TTL bound and/or a version check; document the remaining window',
          'Add golang.org/x/sync/singleflight around the loader and jitter TTLs ±10%',
          'Experiment: expire a hot key under load — compare DB queries for that key with and without singleflight',
        ],
        hint: 'Cache invalidation can only bound staleness, not remove it, unless the cache participates in the write path. State your bound.',
      },
      {
        id: 'pc-redis-cache-layer-m4',
        title: 'Two tiers and hot keys',
        description: 'Local memory for the hottest entries.',
        tasks: [
          'Put the LRU in front of Redis with a TTL of a few seconds',
          'Publish invalidations on a Redis channel; each instance subscribes and drops local entries',
          'Measure Redis ops/s for the top key with and without the local tier',
        ],
        hint: 'Pub/sub delivery is at-most-once; the short local TTL is what bounds staleness if a message is missed.',
      },
      {
        id: 'pc-redis-cache-layer-m5',
        title: 'Cache failure experiments',
        description: 'The cache is an optimization, not a dependency.',
        tasks: [
          'Wrap Redis calls in a circuit breaker; on open, skip the cache',
          'Experiment: docker compose stop redis mid-load — observe latency spike, breaker opening, DB QPS rising and staying bounded by singleflight; restart and watch recovery',
          'Experiment: add 200 ms latency to Redis (tc netem or toxiproxy) — confirm the 20 ms timeout keeps request latency bounded',
          'Experiment: flush Redis (cold cache) under load — measure how long until hit ratio recovers and whether the DB survives',
        ],
        hint: 'A cache that is slower than the database when it is sick is worse than no cache. Tight timeouts make it fail fast.',
      },
      {
        id: 'pc-redis-cache-layer-m6',
        title: 'HTTP caching and results',
        description: 'Let clients cache too, then write up.',
        tasks: [
          'Compute an ETag from the product version; honor If-None-Match with 304',
          'Set Cache-Control: public, max-age=… only on data that tolerates it',
          'README table: hit ratio, DB QPS, p50/p99 before and after each tier',
        ],
        hint: 'A 304 still costs a round trip but no body; max-age avoids the round trip entirely.',
      },
    ],
    testing: [
      'LRU tests with injected clock (eviction, TTL)',
      'GetOrLoad tests with miniredis: hit, miss, negative cache, loader error',
      'Concurrency test: 100 concurrent misses call the loader once',
      'Race test for invalidation ordering',
      'Breaker tests: opens on consecutive failures, half-opens after cool-down',
    ],
    stretchGoals: [
      'Probabilistic early refresh (refresh before expiry with rising probability)',
      'Write-through for a counter using Redis INCR and periodic flush to PostgreSQL',
      'Compare JSON vs encoding/gob vs protobuf payload sizes and CPU',
      'Redis Cluster and key hash tags',
    ],
    evaluation: [
      'Measured improvement with numbers, not claims',
      'Bounded, documented staleness; invalidation after commit',
      'No stampede on hot-key expiry',
      'Service stays up (slower) with Redis down or slow',
    ],
    estimatedHours: 16,
  },
  {
    id: 'pc-rate-limiter',
    track: 'prod',
    sdConcepts: ['b5-scale-rate-limiting', 'b5-traffic-load-shedding', 'b8-design-rate-limiter', 'b3-access-redis-structures', 'b4-fund-time-clocks', 'b7-res-bulkheads-degradation', 'b7-sec-owasp-api'],
    title: 'Token-bucket rate limiter service',
    tier: 'intermediate',
    levelId: 'b5',
    summary: 'Implement a token bucket from scratch, use it as HTTP middleware, then make it distributed with an atomic Redis script, and decide what happens when Redis is unavailable.',
    description: `Rate limiting protects services from abuse and from well-meaning clients that retry too hard. You will implement the token bucket algorithm yourself (and compare it with golang.org/x/time/rate), wire it into middleware with correct 429 responses and RateLimit headers, and then scale it out: several instances behind a load balancer must share one limit per API key, which requires an atomic check-and-decrement in Redis.

The hardest questions are not algorithmic: who is the "client" (IP, API key, user), what to do when the shared store fails (fail open or closed), and how to keep the limiter from becoming the bottleneck.`,
    learn: [
      'Token bucket math: rate, burst, refill on read, with an injected clock',
      'Fixed window, sliding window log and sliding window counter trade-offs',
      'Middleware design: keying, 429 with Retry-After, and limit headers',
      'Atomic distributed counters with Redis Lua scripts (EVALSHA) and key expiry',
      'Fail-open vs fail-closed, local fallback limits and clock considerations',
      'Load testing a limiter for accuracy and overhead',
    ],
    requiredConcepts: ['l5-m26-rate-limiting', 'l5-m07-middleware', 'l5-m22-redis', 'l4-m18-mutex', 'l4-m22-atomics', 'l3-m15-time', 'l3-m22-testing', 'l3-m25-benchmarks'],
    features: [
      'Package ratelimit with a Limiter interface: Allow(ctx, key, cost) (Decision, error)',
      'In-memory token bucket per key with idle-key eviction',
      'Redis-backed token bucket using one Lua script per decision',
      'HTTP middleware keyed by API key (fallback to client IP), with per-route policies',
      '429 responses with Retry-After and RateLimit-Limit/Remaining/Reset style headers',
      'Configurable failure mode per policy: fail open with a conservative local limit, or fail closed',
      'Standalone "limiterd" gRPC or HTTP service variant for non-Go callers (stretch)',
    ],
    architecture: `\`\`\`
client ─▶ load balancer ─▶ api instance ×3
                              └─ middleware: key = apiKey | clientIP
                                    └─ Limiter.Allow(key, cost)
                                          ├─ local bucket (single instance / fallback)
                                          └─ redis bucket: EVALSHA tokenbucket.lua {key} [rate, burst, now, cost]
                                                  → {allowed, remaining, retry_after_ms}
\`\`\`
The Lua script reads tokens and last-refill time from a hash, refills, decides, writes back and sets an expiry — atomically, because Redis runs a script without interleaving other commands. Time comes from one source (the Redis server's TIME, or the caller's clock passed in) — pick one and document why. The local fallback gives each instance limit/N so the aggregate stays near the target when Redis is down.`,
    folderStructure: `ratelimit/
├── go.mod
├── ratelimit.go              # Limiter interface, Decision, Policy
├── bucket.go                 # in-memory token bucket (injected clock)
├── bucket_test.go
├── window.go                 # sliding window counter for comparison
├── redis.go                  # go-redis/v9 + embedded Lua script
├── redis_test.go             # miniredis + real Redis integration
├── middleware.go             # net/http middleware + headers
├── middleware_test.go
├── cmd/demo/main.go          # API with three instances via compose
└── loadtest/main.go`,
    milestones: [
      {
        id: 'pc-rate-limiter-m1',
        title: 'Token bucket from scratch',
        description: 'The algorithm, deterministic and tested.',
        tasks: [
          'Bucket{rate float64 tokens/s, burst float64, tokens float64, last time.Time}',
          'Allow(now, cost): refill = elapsed·rate capped at burst; allow if tokens ≥ cost',
          'Return the time until enough tokens will be available, for Retry-After',
          'Table-driven tests with a fake clock: burst then steady rate, long idle refills to burst, cost > burst always denied',
          'Compare behavior with golang.org/x/time/rate.Limiter.AllowN in a test',
        ],
        hint: 'Refill lazily when a request arrives — no ticker goroutine per key.',
      },
      {
        id: 'pc-rate-limiter-m2',
        title: 'Many keys, one process',
        description: 'Keyed limiters that do not leak memory.',
        tasks: [
          'map[string]*bucket guarded by a mutex (or sharded maps to reduce contention)',
          'Evict buckets idle longer than burst/rate (they would be full anyway)',
          'Benchmark Allow with 1 and with 10,000 keys under b.RunParallel',
          'Implement a sliding window counter limiter behind the same interface and compare burst behavior',
        ],
        hint: 'A full bucket and a missing bucket behave identically — that is why idle eviction is safe.',
      },
      {
        id: 'pc-rate-limiter-m3',
        title: 'Middleware and HTTP semantics',
        description: 'Tell clients what happened and when to come back.',
        tasks: [
          'Middleware keyed by API key header, falling back to client IP (trust X-Forwarded-For only from your own proxy)',
          'Per-route policies (e.g. POST /login much stricter than GET)',
          'On deny: 429, Retry-After in seconds, a problem-details body',
          'Add limit/remaining/reset headers on every response',
          'httptest tests for allowed, denied and header values',
        ],
        hint: 'Trusting X-Forwarded-For from the internet lets any client pick its own key. Only use it when the immediate peer is your proxy.',
      },
      {
        id: 'pc-rate-limiter-m4',
        title: 'Distributed with Redis',
        description: 'One limit across all instances.',
        tasks: [
          'Write the token bucket as a Lua script operating on a hash {tokens, ts}; set PEXPIRE so idle keys disappear',
          'Load it with redis.NewScript and call Run (EVALSHA with EVAL fallback)',
          'Decide where "now" comes from and document clock-skew implications',
          'Run three instances behind a proxy (compose) and verify the aggregate admitted rate matches the limit within a tolerance',
        ],
        hint: 'A GET followed by a SET from Go is a race between instances; the script makes read-modify-write atomic.',
      },
      {
        id: 'pc-rate-limiter-m5',
        title: 'Failure experiments',
        description: 'Decide, then verify, what happens when the limiter breaks.',
        tasks: [
          'Add a per-policy FailureMode: open (use local limit/N) or closed (deny)',
          'Experiment: stop Redis during a load test — verify fail-open policies keep serving at roughly the fallback limit, fail-closed policies return 503/429, and latency stays bounded by a tight Redis timeout',
          'Experiment: add 100 ms latency to Redis with toxiproxy (github.com/Shopify/toxiproxy/v2) — observe what the limiter adds to every request and tune the timeout',
          'Experiment: one abusive key at 50× the limit alongside normal keys — confirm normal keys are unaffected (no shared hot spot)',
          'Write an ADR: which endpoints fail open, which fail closed, and why',
        ],
        hint: 'Login and payment endpoints usually fail closed (abuse is costly); read endpoints usually fail open (availability matters more).',
      },
    ],
    testing: [
      'Deterministic bucket tests with an injected clock',
      'Property-style test: over a long simulated period, admitted ≤ burst + rate·duration',
      'Middleware tests via httptest for headers and status codes',
      'Lua script tests against miniredis and real Redis',
      'Multi-instance accuracy test in compose',
    ],
    stretchGoals: [
      'Expose the limiter as a gRPC service and compare latency with the embedded library',
      'Hierarchical limits (per key and global) checked in one script',
      'Concurrency limiter (max in-flight) alongside the rate limiter',
      'Adaptive limits driven by downstream latency',
    ],
    evaluation: [
      'Algorithm correct and deterministic in tests',
      'Correct 429 semantics and headers',
      'Distributed limit accurate across instances; operations atomic',
      'Failure mode chosen per endpoint and verified by experiment',
      'Overhead measured (ns/op locally, added ms with Redis)',
    ],
    estimatedHours: 14,
  },
  {
    id: 'pc-message-queue',
    track: 'prod',
    sdConcepts: ['b4-msg-delivery-semantics', 'b4-msg-ordering-partitions', 'b4-msg-inbox-dedup', 'b4-dtx-outbox-cdc', 'b4-dist-sagas-idempotency', 'b5-async-kafka-rabbitmq', 'b5-scale-queues-backpressure', 'b2-comm-event-driven'],
    title: 'Message queue producer and consumer',
    tier: 'advanced',
    levelId: 'b4',
    summary: 'Publish domain events reliably with a transactional outbox, consume them at-least-once with an idempotent inbox, preserve per-key ordering, and dead-letter poison messages — on Kafka or RabbitMQ.',
    description: `An "orders" service must tell "shipping" and "email" that an order was placed. Writing to the database and then publishing to a broker is a dual write: a crash between the two loses or invents events. You will fix that with a transactional outbox and a relay, then build consumers that tolerate redelivery and reordering.

Pick one broker and do it properly: Kafka (github.com/twmb/franz-go or github.com/segmentio/kafka-go) for a retained, partitioned log with consumer groups, or RabbitMQ (github.com/rabbitmq/amqp091-go) for routed queues with acknowledgements. The stretch goal is to build the other one and write the comparison.`,
    learn: [
      'The dual-write problem and the transactional outbox pattern',
      'At-least-once delivery: when to ack or commit offsets, and why exactly-once delivery is the wrong goal',
      'Idempotent consumers with an inbox (processed message ids) in the same transaction as the effect',
      'Ordering: partition keys (Kafka) or single-active-consumer queues (RabbitMQ)',
      'Retries, retry topics/queues with delay, and dead-letter handling',
      'Consumer lag, backpressure via prefetch/fetch limits, and rebalancing',
    ],
    requiredConcepts: ['l5-m24-message-queues', 'l5-m18-transactions', 'l5-m23-background-jobs', 'l4-m14-worker-pools', 'l4-m26-context-cancellation', 'l4-m28-graceful-shutdown', 'l3-m07-json', 'l7-m10-protobuf'],
    features: [
      'orders service: POST /v1/orders writes order + outbox row in one transaction',
      'Outbox relay: polls unpublished rows (FOR UPDATE SKIP LOCKED), publishes, marks published',
      'Versioned event envelope: id, type, version, occurred_at, key, payload',
      'shipping consumer: idempotent via inbox table, per-order ordering preserved',
      'email consumer: independent consumer group/queue, own retry policy',
      'Retry with delay and a dead-letter topic/queue after N attempts; DLQ replay tool',
      'Metrics: outbox backlog age, publish errors, consumer lag, DLQ size',
    ],
    architecture: `\`\`\`
orders (Go) ──tx──▶ PostgreSQL: orders + outbox
outbox relay ──poll──▶ outbox ──publish──▶ broker
   Kafka:    topic orders.events (key = order_id, 6 partitions)
   RabbitMQ: topic exchange orders.events → queues shipping.q, email.q (+ .retry, .dlq)
shipping consumer ×2 ──▶ tx: inbox insert (msg id) + shipment upsert ──▶ ack/commit
email consumer ──▶ fake SMTP (idempotent by message id)
\`\`\`
The relay may publish a row twice (crash after publish, before marking), so consumers must be idempotent — this is effectively-once processing built from at-least-once delivery plus deduplication. Ordering matters only per order, so the order id is the partition key (Kafka) or messages for an order are processed by one consumer at a time.`,
    folderStructure: `events/
├── go.mod
├── cmd/
│   ├── orders/main.go
│   ├── relay/main.go
│   ├── shipping/main.go
│   ├── email/main.go
│   └── dlq-replay/main.go
├── internal/
│   ├── envelope/envelope.go     # event envelope + versioning
│   ├── outbox/                  # write helper + relay loop
│   ├── inbox/                   # Seen(ctx, tx, msgID) (bool, error)
│   ├── broker/
│   │   ├── broker.go            # Publisher / Consumer interfaces
│   │   ├── kafka.go             # franz-go or kafka-go
│   │   └── rabbit.go            # amqp091-go
│   └── retry/
├── migrations/
└── compose.yaml                 # postgres + kafka (KRaft) or rabbitmq`,
    milestones: [
      {
        id: 'pc-message-queue-m1',
        title: 'Envelope and broker adapters',
        description: 'A stable contract and a thin broker abstraction.',
        tasks: [
          'Define the event envelope with a unique id (UUID or ULID), type, schema version and key',
          'Publisher and Consumer interfaces; implement one adapter for your chosen broker',
          'Kafka: producer with acks=all and idempotent producer enabled; consumer group with manual offset commits',
          'RabbitMQ: publisher confirms, durable exchange/queues, persistent messages, manual acks, prefetch (Qos)',
          'Smoke test: publish 1,000 events, consume all, count matches',
        ],
        hint: 'Keep the interface small (Publish(ctx, Envelope), Consume(ctx, handler)) so the rest of the code does not know which broker it uses.',
      },
      {
        id: 'pc-message-queue-m2',
        title: 'Transactional outbox',
        description: 'No lost events, no phantom events.',
        tasks: [
          'outbox table: id, aggregate_id, type, payload, created_at, published_at NULL',
          'Insert the order and its outbox row in one transaction',
          'Relay: claim a batch with FOR UPDATE SKIP LOCKED, publish in order per aggregate, set published_at',
          'Experiment: kill the relay between publish and marking — observe the duplicate after restart and confirm consumers ignore it',
        ],
        hint: 'Publishing inside the database transaction does not solve dual writes; it just moves the crash window. The outbox makes the database the single source of truth.',
      },
      {
        id: 'pc-message-queue-m3',
        title: 'Idempotent consumers',
        description: 'Redelivery is normal.',
        tasks: [
          'inbox table (consumer, message_id) PRIMARY KEY',
          'Handle a message in one transaction: insert inbox row (ON CONFLICT DO NOTHING → already processed, ack and skip) + apply effect',
          'Ack/commit only after the transaction commits',
          'Experiment: kill the shipping consumer after commit but before ack/offset commit — verify redelivery is skipped by the inbox',
        ],
        hint: 'Ack before processing = at-most-once (loss on crash). Ack after processing = at-least-once (duplicates on crash). Choose the latter and dedupe.',
      },
      {
        id: 'pc-message-queue-m4',
        title: 'Ordering and scaling consumers',
        description: 'Parallelism without reordering what matters.',
        tasks: [
          'Kafka: key by order_id; run 2 then 3 consumers and watch partitions rebalance. RabbitMQ: use consistent routing or single-active-consumer for per-order order',
          'Within one consumer, process different keys concurrently but the same key sequentially (worker per key-hash)',
          'Emit OrderPlaced then OrderCancelled quickly; assert shipping never ships a cancelled order',
          'Experiment: scale consumers during load — observe the rebalance pause and any redeliveries',
        ],
        hint: 'Use a version or sequence number per aggregate in the envelope so a consumer can detect and ignore stale events.',
      },
      {
        id: 'pc-message-queue-m5',
        title: 'Retries, poison messages and DLQ',
        description: 'One bad message must not block the stream.',
        tasks: [
          'Classify errors: transient (retry with delay) vs permanent (dead-letter now)',
          'Kafka: retry topic(s) with a delay and a DLQ topic; RabbitMQ: dead-letter exchange with per-queue TTL for delayed retry',
          'Experiment: publish a malformed payload — confirm it reaches the DLQ after N attempts and the partition/queue keeps flowing',
          'DLQ replay tool that republishes selected messages after a fix',
        ],
        hint: 'Retrying a poison message in place on Kafka blocks the whole partition; moving it to a retry topic unblocks it.',
      },
      {
        id: 'pc-message-queue-m6',
        title: 'Backpressure and failure experiments',
        description: 'Lag, outages and slow consumers.',
        tasks: [
          'Expose consumer lag (Kafka) or queue depth (RabbitMQ), outbox backlog age and DLQ size',
          'Experiment: pause the email consumer for 10 minutes under load — watch lag grow and then drain; confirm the orders API is unaffected',
          'Experiment: stop the broker — confirm orders still succeed (outbox grows), the relay retries with backoff, and everything is delivered after recovery',
          'Experiment: make shipping slow (500 ms per message) — tune prefetch/fetch size and consumer concurrency and record throughput',
        ],
        hint: 'The outbox turns a broker outage into delayed events instead of failed orders — that is the decoupling queues are for.',
      },
    ],
    testing: [
      'Envelope encode/decode and version compatibility tests',
      'Outbox relay tests against PostgreSQL: crash windows produce duplicates, never losses',
      'Inbox tests: same message id processed once',
      'Integration tests with the broker via testcontainers-go',
      'Ordering test for OrderPlaced → OrderCancelled',
    ],
    stretchGoals: [
      'Implement the other broker adapter and write a Kafka vs RabbitMQ comparison from your measurements',
      'Change data capture with Debezium instead of a polling relay',
      'Protobuf payloads with a schema compatibility check in CI',
      'Kafka transactions for consume-transform-produce and a write-up of what they do and do not guarantee',
    ],
    evaluation: [
      'No lost events across relay, broker and consumer crashes',
      'Duplicates have no visible effect',
      'Per-order ordering preserved while scaling consumers',
      'Poison messages isolated to the DLQ with a replay path',
      'Broker outage does not fail the orders API',
    ],
    estimatedHours: 24,
  },
  // ---------------------------------------------------------------------------
  {
    id: 'pc-service-communication',
    track: 'prod',
    title: 'Inter-service communication',
    tier: 'advanced',
    levelId: 'b4',
    summary: 'Two Go services talking over gRPC and REST with propagated deadlines, retries with backoff and jitter, a circuit breaker and DNS-based discovery — then broken on purpose.',
    description: `Build a small "catalog" service (gRPC) and a public "storefront" service (REST/JSON) that calls it. The point is not the business logic but everything that happens on the wire between them: deadlines that shrink as they propagate, retries that do not amplify an outage, a breaker that fails fast, and discovery that survives instances coming and going.

You will run both services locally with Docker Compose and put a fault-injecting proxy (Toxiproxy) between them, so every resilience mechanism is proven by an experiment rather than assumed.`,
    learn: [
      'Defining a protobuf contract and evolving it without breaking callers',
      'gRPC unary calls, status codes, metadata and health checking in Go (google.golang.org/grpc)',
      'Propagating a request deadline from the HTTP edge through context into gRPC',
      'Which failures are safe to retry, and capped exponential backoff with full jitter',
      'Circuit breaker states (closed, open, half-open) and what they protect',
      'DNS-based service discovery and client-side load balancing in gRPC',
      'Designing failure experiments with a hypothesis and observing the result',
    ],
    sdConcepts: [
      'b2-arch-api-design',
      'b2-api-versioning-evolution',
      'b2-comm-sync-async',
      'b4-fund-failure-models',
      'b7-rel-resilience-patterns',
      'b7-res-bulkheads-degradation',
      'b6-traffic-service-discovery',
      'b5-scale-load-balancing',
    ],
    requiredConcepts: [
      'l7-m09-grpc',
      'l7-m10-protobuf',
      'l7-m11-service-communication',
      'l4-m26-context-cancellation',
      'l4-m27-timeouts-deadlines',
      'l5-m03-net-http',
      'l5-m07-middleware',
      'l3-m29-structured-logging',
      'l3-m27-mocking-di',
    ],
    features: [
      'catalog service: gRPC GetProduct / ListProducts with the standard gRPC health service',
      'storefront service: REST GET /v1/products/{id} that calls catalog over gRPC',
      'Per-request deadline set at the edge (e.g. 800 ms) and propagated; downstream sees the remaining budget',
      'Client interceptor: retries only UNAVAILABLE / DEADLINE_EXCEEDED for idempotent methods, capped backoff + jitter, retry budget',
      'Circuit breaker around the catalog client with a cached or degraded fallback response',
      'DNS discovery (dns:/// resolver) with round_robin across catalog replicas',
      'Structured logs carrying a request id propagated through gRPC metadata',
      'Toxiproxy between the services for latency, timeouts and connection resets',
    ],
    architecture: `\`\`\`
client ──HTTP──▶ storefront (REST, 2 replicas)
                   │  ctx deadline 800ms, request-id in metadata
                   ▼  gRPC (retry interceptor → breaker → round_robin over DNS)
               toxiproxy (fault injection, local only)
                   ▼
               catalog (gRPC, 3 replicas) ──▶ in-memory or SQLite product data
\`\`\`
storefront owns the HTTP contract and maps gRPC status codes to HTTP status codes in one place (NotFound → 404, Unavailable / open breaker → 503 with Retry-After, DeadlineExceeded → 504). The resilience stack is ordered deliberately: deadline outermost, then retries, then the breaker per attempt, so an open breaker fails an attempt immediately and the retry budget is not wasted on a dependency known to be down.`,
    folderStructure: `svc-comm/
├── go.mod
├── proto/catalog/v1/catalog.proto
├── gen/catalog/v1/            # generated by protoc / buf
├── cmd/
│   ├── catalog/main.go
│   └── storefront/main.go
├── internal/
│   ├── catalog/server.go
│   ├── storefront/
│   │   ├── handlers.go
│   │   └── errors.go          # gRPC status → HTTP status
│   └── resilience/
│       ├── retry.go           # unary client interceptor
│       ├── retry_test.go
│       ├── breaker.go         # or a wrapper over sony/gobreaker
│       └── breaker_test.go
├── compose.yaml               # catalog x3, storefront x2, toxiproxy
└── experiments/README.md      # hypothesis + result per experiment`,
    milestones: [
      {
        id: 'pc-service-communication-m1',
        title: 'Contract first',
        description: 'Define the API between the services before writing either one.',
        tasks: [
          'Write catalog.proto in package catalog.v1 with GetProduct and ListProducts (page_size, page_token)',
          'Generate Go code with protoc-gen-go and protoc-gen-go-grpc (or buf)',
          'Implement the catalog server with an in-memory store and return codes.NotFound for missing ids',
          'Register the gRPC health service and reflection',
          'Write an ADR: why gRPC inside, REST at the edge',
        ],
        hint: 'Reserve field numbers you delete and never reuse them; adding fields is safe, renumbering is not. Return errors with status.Error(codes.X, msg), never a plain error, or callers will see codes.Unknown.',
      },
      {
        id: 'pc-service-communication-m2',
        title: 'Storefront and deadlines',
        description: 'A REST edge that calls catalog with a bounded time budget.',
        tasks: [
          'storefront GET /v1/products/{id} with ServeMux patterns and JSON responses',
          'Middleware that sets context.WithTimeout at the edge and a request id',
          'Pass the context into every gRPC call; forward the request id in outgoing metadata',
          'In catalog, log the remaining deadline (ctx.Deadline()) on each request',
          'Map gRPC status codes to HTTP status codes in one function with a table test',
        ],
        hint: 'gRPC sends the deadline to the server automatically when the client context has one. Verify it: add a 1 s sleep in catalog and watch the server-side context cancel at about 800 ms.',
      },
      {
        id: 'pc-service-communication-m3',
        title: 'Retries done safely',
        description: 'A unary client interceptor that retries the right failures, the right number of times.',
        tasks: [
          'Interceptor retrying only codes.Unavailable (and DeadlineExceeded for a per-attempt timeout) on methods marked idempotent',
          'Capped exponential backoff with full jitter; inject the sleep function and random source so tests are deterministic',
          'Stop retrying when the parent context has less time left than one more attempt needs',
          'A retry budget (e.g. retries ≤ 10% of requests over a window) to prevent retry storms',
          'Experiment: Toxiproxy "reset_peer" on 30% of connections — record success rate with and without retries',
        ],
        hint: 'Retries multiply load: with 3 attempts at every layer of a 3-deep call chain, one user request can become 27. Retry at one layer only, usually the one closest to the failure.',
      },
      {
        id: 'pc-service-communication-m4',
        title: 'Circuit breaker and fallback',
        description: 'Fail fast when catalog is down, and degrade instead of erroring where you can.',
        tasks: [
          'Implement a breaker (closed → open after N consecutive failures or a failure ratio; half-open after a cool-down) or wrap github.com/sony/gobreaker/v2',
          'Count only dependency failures (Unavailable, DeadlineExceeded), never NotFound or InvalidArgument',
          'Fallback: serve the last known product from a small in-process cache marked "stale": true, else 503 with Retry-After',
          'Expose breaker state as a log line and a /debug/vars or metrics field',
          'Experiment: stop all catalog containers; observe storefront latency before and after the breaker opens',
        ],
        hint: 'Without a breaker every request waits for the full timeout before failing; with one, requests fail in microseconds while open. Write down the p99 you expect in both cases before you measure.',
      },
      {
        id: 'pc-service-communication-m5',
        title: 'Discovery and load balancing',
        description: 'Many catalog replicas behind a DNS name.',
        tasks: [
          'Scale catalog to 3 replicas in Compose; dial "dns:///catalog:9090"',
          'Enable the round_robin load-balancing policy through the default service config',
          'Use gRPC health checks so unhealthy backends are skipped',
          'Experiment: kill one replica mid-load; then add one back. Does traffic rebalance? How long does it take, and why (DNS re-resolution, connection lifetimes)?',
          'Experiment: Toxiproxy latency toxic of 300 ms ± 100 ms on one replica only — what happens to p99 with round_robin?',
        ],
        hint: 'gRPC keeps long-lived HTTP/2 connections, so a load balancer in front of it balances connections, not requests. Client-side balancing over all resolved addresses is why the dns resolver matters here.',
      },
      {
        id: 'pc-service-communication-m6',
        title: 'Partition experiments and write-up',
        description: 'Break the network between the services and document what each mechanism did.',
        tasks: [
          'Experiment: Toxiproxy "timeout" toxic (connection hangs) — confirm the deadline, not TCP, ends the request',
          'Experiment: docker network disconnect catalog from the shared network for 30 s, then reconnect',
          'For each experiment write hypothesis, observation, explanation and fix in experiments/README.md',
          'Load test storefront with a small Go open-loop generator and record p50/p95/p99 under each fault',
        ],
        hint: 'A hanging connection is the dangerous case: nothing errors, everything waits. If any request outlives your edge deadline, find the call that ignores ctx.',
      },
    ],
    testing: [
      'Retry interceptor unit tests with a fake invoker returning scripted codes and an injected sleep',
      'Breaker state-machine tests driven by an injected clock',
      'bufconn-based in-memory gRPC tests for catalog (google.golang.org/grpc/test/bufconn)',
      'Status-code mapping table test in storefront',
      'Deadline propagation test: server observes a deadline no later than the client set',
    ],
    stretchGoals: [
      'gRPC server streaming for ListProducts with flow control',
      'Hedged requests for the read path with a cap on extra load',
      'mTLS between services with certificates from a local CA',
      'Add Connect or grpc-gateway to expose the same proto as REST',
      'xDS-based discovery instead of DNS',
    ],
    evaluation: [
      'Every outbound call takes a context with a deadline; no request outlives the edge budget',
      'Only idempotent methods and retryable codes are retried, with jitter and a budget',
      'Breaker opens and recovers as designed and is observable',
      'Each failure experiment has a written hypothesis and explained result',
      'Errors map to sensible HTTP status codes in exactly one place',
    ],
    estimatedHours: 20,
  },

  // ---------------------------------------------------------------------------
  {
    id: 'pc-microservices-system',
    track: 'prod',
    title: 'Multiple communicating Go services',
    tier: 'professional',
    levelId: 'b4',
    summary: 'Orders, payments and inventory as separate Go services coordinated by an orchestrated saga, with a transactional outbox, idempotent consumers and an API gateway.',
    description: `Placing an order touches three services that each own their data: orders (PostgreSQL), inventory (PostgreSQL) and payments (PostgreSQL plus a fake payment provider). There is no distributed transaction. Instead an orchestrator in the orders service drives a saga — reserve stock, charge payment, confirm — and runs compensations when a step fails.

Messages flow through a broker (Kafka via github.com/twmb/franz-go, or RabbitMQ). Every event is written through a transactional outbox, every consumer is idempotent, and you will crash things at the worst possible moments to prove that no order ends up charged-but-unreserved forever.

Before starting, write an ADR explaining why this domain might or might not justify microservices for a real team — a modular monolith is a legitimate answer, and this project exists to learn the distributed version's costs first-hand.`,
    learn: [
      'Service boundaries along bounded contexts, each with its own database',
      'Orchestrated sagas with explicit state machines and compensating actions',
      'The dual-write problem and the transactional outbox with a relay',
      'Idempotent consumers with an inbox (processed message ids) table',
      'At-least-once delivery, redelivery and poison messages',
      'An API gateway for authentication, routing and rate limiting at the edge',
      'Testing a distributed flow end to end and under crashes',
    ],
    sdConcepts: [
      'b2-arch-monolith-microservices',
      'b2-ddd-bounded-contexts',
      'b2-ddd-aggregates',
      'b2-comm-orchestration-choreography',
      'b4-dist-sagas-idempotency',
      'b4-dtx-two-phase-commit',
      'b4-dtx-outbox-cdc',
      'b4-msg-delivery-semantics',
      'b4-msg-inbox-dedup',
      'b6-traffic-ingress-gateways',
    ],
    requiredConcepts: [
      'l7-m07-microservices',
      'l7-m02-ddd',
      'l7-m11-service-communication',
      'l5-m24-message-queues',
      'l5-m18-transactions',
      'l5-m15-database-sql',
      'l5-m19-migrations',
      'l4-m28-graceful-shutdown',
      'l4-m14-worker-pools',
      'l7-m03-hexagonal',
    ],
    features: [
      'gateway: single public entry, JWT verification, per-client rate limit, routes to services',
      'orders: POST /v1/orders with Idempotency-Key; saga orchestrator persisted in an order_sagas table',
      'inventory: ReserveStock / ReleaseStock commands, reservations with expiry',
      'payments: Charge / Refund commands against a fake provider that can be told to fail or time out',
      'Transactional outbox in every service, relayed to the broker by a background worker',
      'Inbox table per consumer for deduplication; dead-letter topic for poison messages',
      'GET /v1/orders/{id} shows saga state and history for debugging',
      'Docker Compose environment with all services, three PostgreSQL databases and the broker',
    ],
    architecture: `\`\`\`
client ─HTTPS─▶ gateway ─HTTP─▶ orders ──┐ (saga orchestrator + outbox)
                                    │      ▼
                                    │   broker (Kafka topics / RabbitMQ queues)
                                    │      ▲            ▲
                       inventory ◀──┴──────┘            │
                       (own Postgres, outbox, inbox)    │
                       payments ◀──────────────────────┘
                       (own Postgres, outbox, inbox) ──HTTP──▶ fake PSP
\`\`\`
Saga (orchestrated): PENDING → STOCK_RESERVED → PAYMENT_CHARGED → CONFIRMED. On payment failure: RELEASE_STOCK → CANCELLED. Each transition is a database transaction in orders that updates the saga row **and** inserts the next command into the outbox. Commands and replies carry the saga id and a step id, which consumers use as the idempotency key. Orchestration was chosen over choreography so the flow lives in one readable state machine; the ADR records the trade-off (central coordinator vs coupling through events).`,
    folderStructure: `shop/
├── go.work
├── gateway/        (cmd/, internal/proxy, internal/auth, internal/ratelimit)
├── orders/
│   ├── cmd/orders/main.go
│   ├── internal/saga/          # state machine, pure functions, heavily tested
│   ├── internal/outbox/        # writer + relay worker
│   ├── internal/inbox/
│   ├── internal/httpapi/
│   └── migrations/
├── inventory/      (same shape)
├── payments/       (same shape + internal/psp fake client)
├── pkg/messages/   # shared message envelope + schemas (versioned)
├── compose.yaml
├── docs/adr/0001-microservices-or-modular-monolith.md
└── experiments/README.md`,
    milestones: [
      {
        id: 'pc-microservices-system-m1',
        title: 'Boundaries and contracts',
        description: 'Decide what each service owns before any code.',
        tasks: [
          'Write a context map: orders, inventory, payments and what each owns',
          'Define message envelopes (id, type, version, saga_id, occurred_at, payload) and the command/reply types',
          'Write ADR 0001: microservices vs modular monolith for this domain, with consequences',
          'Skeleton services with health endpoints, migrations and Compose wiring',
        ],
        hint: 'A service owns its tables exclusively: no other service reads them, ever. If you find yourself wanting a join across services, the boundary is probably wrong.',
      },
      {
        id: 'pc-microservices-system-m2',
        title: 'Transactional outbox',
        description: 'Publish events without the dual-write problem.',
        tasks: [
          'outbox table (id, topic, key, payload, created_at, published_at) in each service',
          'Write domain changes and outbox rows in the same database transaction',
          'Relay worker: poll unpublished rows with FOR UPDATE SKIP LOCKED, publish, mark published',
          'Experiment: kill the relay between publish and mark-published — prove duplicates appear and are harmless downstream',
        ],
        hint: 'The relay guarantees at-least-once, not exactly-once. That is fine as long as every consumer deduplicates by message id.',
      },
      {
        id: 'pc-microservices-system-m3',
        title: 'Idempotent consumers',
        description: 'Process each message effectively once.',
        tasks: [
          'inbox table keyed by message id; insert it in the same transaction as the effect',
          'On a duplicate key, skip the effect but still acknowledge the message',
          'Bounded retries with backoff, then route to a dead-letter topic with the error attached',
          'Inventory reservation keyed by (order_id) so a replayed ReserveStock does not double-reserve',
        ],
        hint: 'Acknowledge only after the database transaction commits. Ack before commit = possible loss; commit before ack = possible duplicate, which the inbox absorbs.',
      },
      {
        id: 'pc-microservices-system-m4',
        title: 'Saga orchestrator',
        description: 'Drive the order flow as a persisted state machine.',
        tasks: [
          'Model saga states and transitions as a pure function next(state, event) → (state, commands)',
          'Persist saga state and emit commands through the outbox atomically',
          'Compensations: payment failed → ReleaseStock → CANCELLED; stock unavailable → CANCELLED without charging',
          'Timeouts: a saga stuck in a step past its deadline triggers compensation',
          'POST /v1/orders honors Idempotency-Key and returns 202 with the order id',
        ],
        hint: 'Keep the state machine free of I/O so you can table-test every transition, including "reply arrives twice" and "reply arrives after timeout compensation started".',
      },
      {
        id: 'pc-microservices-system-m5',
        title: 'Crash experiments',
        description: 'Fail at every step and prove the system converges.',
        tasks: [
          'Experiment: crash the orders service (docker kill) right after STOCK_RESERVED is persisted; restart; the saga must resume',
          'Experiment: fake PSP times out but actually charged — reconcile by querying the PSP with the idempotency key before refunding or retrying',
          'Experiment: stop the broker for 60 s during load; outboxes back up and drain afterwards',
          'Experiment: deliver every message twice (consumer config or a test hook) — totals must not change',
          'Write an invariant checker script: every order is CONFIRMED with exactly one charge and one reservation, or CANCELLED with none outstanding',
        ],
        hint: 'A timeout from a payment provider means "unknown", not "failed". Never compensate an unknown outcome blindly; ask the provider what happened using the same idempotency key.',
      },
      {
        id: 'pc-microservices-system-m6',
        title: 'Gateway',
        description: 'One front door with cross-cutting concerns.',
        tasks: [
          'Reverse proxy with httputil.ReverseProxy routing /v1/orders/* to orders, etc.',
          'JWT verification at the gateway; forward the subject as a header the services trust only from the gateway network',
          'Per-client token-bucket rate limit returning 429 with Retry-After',
          'Experiment: kill payments entirely — what does the user see on POST /v1/orders and GET /v1/orders/{id}?',
        ],
        hint: 'Keep business logic out of the gateway. If the gateway starts aggregating responses from several services, write an ADR on whether that is a backend-for-frontend and who owns it.',
      },
    ],
    testing: [
      'Table tests of every saga transition including duplicates and late replies',
      'Repository and outbox tests against PostgreSQL (skip when the DSN is unset)',
      'Consumer idempotency test: deliver the same message N times, assert one effect',
      'End-to-end test in Compose: place 100 orders with a failing PSP ratio, run the invariant checker',
      'Contract tests for message schemas (old consumer can read new producer messages)',
    ],
    stretchGoals: [
      'Switch to choreography for one flow and compare readability and coupling in an ADR',
      'Change data capture (Debezium) instead of a polling relay',
      'Reservation expiry with a scheduled sweeper',
      'Per-service OpenTelemetry tracing across the broker (inject trace context in message headers)',
      'Replace the gateway with an off-the-shelf one and compare',
    ],
    evaluation: [
      'Invariant checker passes after every crash experiment',
      'No service reads another service’s database',
      'Every event goes through an outbox; every consumer is idempotent',
      'Saga state machine is pure and fully table-tested',
      'ADR honestly weighs a modular monolith alternative',
    ],
    estimatedHours: 40,
  },

  // ---------------------------------------------------------------------------
  {
    id: 'pc-otel-instrumentation',
    track: 'prod',
    title: 'Observable service with OpenTelemetry',
    tier: 'advanced',
    levelId: 'b7',
    summary: 'Instrument a Go HTTP service and its dependencies with OpenTelemetry traces, metrics and logs, export over OTLP to a Collector, and alert on an SLO burn rate.',
    description: `Take a service you already built (the PostgreSQL-backed service or the job system work well) and make it observable. You will add OpenTelemetry tracing and metrics with the Go SDK, correlate slog logs with trace ids, send everything over OTLP to an OpenTelemetry Collector, and view it in Jaeger, Prometheus and Grafana running locally.

Then define an availability and a latency SLO, compute error budgets from real metrics, and write multi-window burn-rate alerts. Finally inject faults and check that the alerts fire for real user pain and stay silent for noise.`,
    learn: [
      'OpenTelemetry API vs SDK, resources, tracer and meter providers',
      'HTTP and database instrumentation (otelhttp, otelgrpc, otelsql-style wrappers) plus manual spans',
      'W3C trace context propagation across services and through message headers',
      'Metric instruments (counter, histogram, up-down counter) and cardinality control',
      'Log/trace correlation with slog and the otelslog bridge',
      'The Collector pipeline: receivers, processors (batch, tail sampling), exporters',
      'SLIs, SLOs, error budgets and burn-rate alerting',
    ],
    sdConcepts: [
      'b7-rel-observability-slos',
      'b7-obs-opentelemetry',
      'b7-obs-alerting',
      'b7-ops-error-budgets',
      'b7-chaos-engineering',
      'b5-perf-bottlenecks',
      'b1-est-latency-throughput',
    ],
    requiredConcepts: [
      'l7-m12-distributed-tracing',
      'l7-m13-metrics-observability',
      'l7-m14-opentelemetry',
      'l7-m15-structured-logging',
      'l7-m27-reliability',
      'l3-m29-structured-logging',
      'l5-m07-middleware',
      'l4-m26-context-cancellation',
    ],
    features: [
      'TracerProvider and MeterProvider configured from OTEL_* environment variables, flushed on shutdown',
      'otelhttp server and client instrumentation; spans for DB queries and cache calls',
      'RED metrics: request rate, errors and a latency histogram with explicit bucket boundaries',
      'slog logs carrying trace_id and span_id',
      'OTLP export to an OpenTelemetry Collector; Collector fans out to Jaeger (traces) and Prometheus (metrics)',
      'Grafana dashboard: RED per route, error budget remaining, burn rate',
      'Prometheus alert rules for fast and slow burn of a 99.5% availability SLO',
    ],
    architecture: `\`\`\`
load generator ─HTTP─▶ service (otelhttp) ─SQL─▶ PostgreSQL
                          │  (spans, metrics, logs with trace ids)
                          └─OTLP/gRPC─▶ otel-collector ─▶ Jaeger (traces)
                                              └────────▶ Prometheus ─▶ Grafana, alert rules
\`\`\`
The application only depends on the OpenTelemetry API and SDK and speaks OTLP; vendor choice lives in Collector config. Sampling: parent-based with a head sampling ratio in the SDK, plus optional tail sampling in the Collector that keeps all error and slow traces.`,
    folderStructure: `observable-svc/
├── go.mod
├── cmd/server/main.go
├── internal/
│   ├── telemetry/
│   │   ├── setup.go        # resource, providers, exporters, shutdown
│   │   └── setup_test.go   # uses in-memory exporters
│   ├── httpapi/            # handlers wrapped with otelhttp
│   └── store/              # DB calls with spans
├── deploy/
│   ├── compose.yaml        # service, postgres, collector, jaeger, prometheus, grafana
│   ├── otel-collector.yaml
│   ├── prometheus.yml
│   ├── alerts.yml          # burn-rate rules
│   └── grafana/dashboards/service.json
├── docs/slo.md             # SLIs, SLOs, budget policy
└── experiments/README.md`,
    milestones: [
      {
        id: 'pc-otel-instrumentation-m1',
        title: 'SDK setup and first traces',
        description: 'Wire OpenTelemetry into main and see a trace.',
        tasks: [
          'Create a resource with service.name and service.version',
          'TracerProvider with an OTLP gRPC exporter (go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracegrpc) and a batch span processor',
          'Set the global propagator to TraceContext + Baggage',
          'Wrap the mux with otelhttp.NewHandler and outbound clients with otelhttp.NewTransport',
          'Shut down providers on SIGTERM so the last spans are flushed',
        ],
        hint: 'Use the stdout exporter first to see spans without any backend. Route names as span names (e.g. "GET /v1/items/{id}"), never raw URLs, or you create unbounded cardinality.',
      },
      {
        id: 'pc-otel-instrumentation-m2',
        title: 'Manual spans and log correlation',
        description: 'Show where time actually goes inside a request.',
        tasks: [
          'Child spans around DB queries and cache calls with db.system / operation attributes',
          'Record errors on spans (RecordError + SetStatus) only for real failures',
          'slog handler that adds trace_id and span_id from the context, or the go.opentelemetry.io/contrib/bridges/otelslog bridge',
          'Propagate trace context into a background job or message header and continue the trace there',
        ],
        hint: 'Never put user ids, emails or tokens in span attributes or metric labels; treat telemetry as data that leaves your trust boundary.',
      },
      {
        id: 'pc-otel-instrumentation-m3',
        title: 'Metrics',
        description: 'RED metrics with controlled cardinality.',
        tasks: [
          'MeterProvider with a periodic OTLP metric exporter',
          'Request counter and duration histogram with attributes: route, method, status class',
          'Explicit histogram buckets chosen around your latency SLO threshold',
          'A gauge or up-down counter for in-flight requests and DB pool usage',
        ],
        hint: 'Count the time series you create: routes × methods × status classes. If any attribute can take unbounded values, it does not belong on a metric.',
      },
      {
        id: 'pc-otel-instrumentation-m4',
        title: 'Collector and backends',
        description: 'Run the observability stack locally.',
        tasks: [
          'Collector config: otlp receiver, batch processor, exporters to Jaeger and a Prometheus endpoint',
          'Prometheus scrapes the Collector; Grafana uses Prometheus and Jaeger as data sources',
          'Dashboard with RED per route and links from a latency spike to exemplar traces',
          'Experiment: stop the Collector for 2 minutes — does the service slow down or drop telemetry? Explain from the exporter and batch processor settings',
        ],
        hint: 'Telemetry must never take down the app: bounded queues in the batch processor drop data under pressure instead of blocking requests. Verify it rather than trust it.',
      },
      {
        id: 'pc-otel-instrumentation-m5',
        title: 'SLOs and burn-rate alerts',
        description: 'Alert on user pain, not on CPU.',
        tasks: [
          'Write docs/slo.md: availability SLI (non-5xx / total) and latency SLI (fraction under a threshold), 28-day targets',
          'Recording rules for error ratios over 5m, 30m, 1h, 6h windows',
          'Multi-window burn-rate alerts (fast burn pages, slow burn tickets) following the SRE workbook approach',
          'Error budget remaining panel and a written budget policy',
        ],
        hint: 'A burn rate of 1 consumes the budget exactly over the SLO window. Fast-burn alerts use a high burn rate on a short window AND a longer window, so they fire quickly but reset quickly too.',
      },
      {
        id: 'pc-otel-instrumentation-m6',
        title: 'Fault injection and alert validation',
        description: 'Prove the alerts and traces lead you to the cause.',
        tasks: [
          'Experiment: inject 300 ms latency into DB calls for 10% of requests (feature flag) — find it from the dashboard to a trace in under 5 minutes',
          'Experiment: make 5% of requests return 500 — which alert fires and when?',
          'Experiment: a 30-second blip of errors — confirm no page fires',
          'Write a mini postmortem for one experiment using only the telemetry you collected',
        ],
        hint: 'If you could not find the cause from telemetry alone, that gap is the most valuable finding of the project — add the missing span or attribute and repeat.',
      },
    ],
    testing: [
      'Telemetry setup tests with tracetest.NewInMemoryExporter / an in-memory metric reader',
      'Handler test asserting a span with the route name and status is produced',
      'Test that trace context is injected into outbound requests and message headers',
      'Alert rules unit-tested with promtool test rules',
    ],
    stretchGoals: [
      'Tail sampling in the Collector keeping all errors and slow traces',
      'Exemplars linking histogram buckets to traces',
      'Continuous profiling alongside traces',
      'OTel Kubernetes attributes processor once deployed to a cluster',
    ],
    evaluation: [
      'Every request produces a trace with meaningful child spans and correlated logs',
      'No unbounded-cardinality attributes on metrics',
      'SLOs documented with a budget policy; burn-rate alerts tested',
      'Telemetry backend outages do not affect request latency',
      'Experiments show the path from alert to root cause',
    ],
    estimatedHours: 18,
  },

  // ---------------------------------------------------------------------------
  {
    id: 'pc-k8s-deployment',
    track: 'prod',
    title: 'Ship it: containers, Kubernetes and CI/CD',
    tier: 'advanced',
    levelId: 'b6',
    summary: 'Package a Go service as a minimal image, run it on a local kind cluster with probes, config and secrets, and deliver it through a GitHub Actions pipeline with canary and rollback.',
    description: `Everything you built so far ran on your laptop. Here you make one service deployable the way production teams do: a small, reproducible container image; Kubernetes manifests for a Deployment, Service, Ingress, ConfigMap and Secret; probes that tell the truth; and a pipeline that builds once, tests, scans and promotes the same image digest.

You will run Kubernetes locally with kind (sigs.k8s.io/kind), so nothing costs money. Then you will break rollouts on purpose — a crashing version, a version that never becomes ready, a pod killed mid-request — and confirm Kubernetes and your shutdown code handle it.`,
    learn: [
      'Multi-stage Docker builds for Go: static binaries, distroless or scratch, non-root',
      'Image tags vs digests and why you deploy digests',
      'Deployments, ReplicaSets and rolling update parameters',
      'Liveness, readiness and startup probes and graceful termination',
      'ConfigMaps, Secrets, resource requests and limits',
      'Services, cluster DNS and Ingress',
      'CI/CD with GitHub Actions: test, vet, govulncheck, build, push, deploy',
      'Canary releases and rollback',
    ],
    sdConcepts: [
      'b6-cloud-containers',
      'b6-cont-images',
      'b6-k8s-architecture',
      'b6-cloud-kubernetes',
      'b6-k8s-config-probes',
      'b6-traffic-ingress-gateways',
      'b6-delivery-cicd',
      'b6-delivery-strategies',
      'b6-iac-gitops',
      'b2-ops-twelve-factor',
    ],
    requiredConcepts: [
      'l7-m16-docker',
      'l7-m17-containerized-go',
      'l7-m18-kubernetes',
      'l7-m19-ci-cd',
      'l7-m20-github-actions',
      'l7-m28-deployment-strategies',
      'l7-m22-vulnerability-management',
      'l5-m30-graceful-shutdown',
      'l5-m28-configuration',
      'l6-m19-cross-compilation',
    ],
    features: [
      'Multi-stage Dockerfile producing a non-root image with a static Go binary and build metadata',
      'kind cluster with an ingress controller, created by a script',
      'Deployment (3 replicas), Service, Ingress, ConfigMap, Secret, PodDisruptionBudget',
      '/livez, /readyz and startup handling; readiness fails during shutdown drain',
      'Resource requests/limits and GOMAXPROCS/GOMEMLIMIT set appropriately',
      'GitHub Actions: go vet, tests with -race, govulncheck, build and push image by digest',
      'Canary: a second Deployment with a small replica share behind the same Service, promoted or rolled back',
    ],
    architecture: `\`\`\`
git push ─▶ GitHub Actions: vet → test -race → govulncheck → docker build → push (digest)
                                                            │
                                         deploy step / GitOps ─▶ kind cluster
Ingress ─▶ Service (selector app=api) ─▶ Pods: api-stable x3, api-canary x1
                                           │ ConfigMap env, Secret file mount
                                           └─▶ PostgreSQL (in-cluster for local only)
\`\`\`
The same image digest moves from CI to the cluster; configuration differs by environment only through ConfigMaps and Secrets (twelve-factor). The canary shares the stable Service selector, so traffic split is proportional to replica counts — coarse but dependency-free; a weighted split needs an ingress or Gateway API implementation that supports it.`,
    folderStructure: `ship-it/
├── go.mod
├── cmd/api/main.go
├── internal/...
├── Dockerfile
├── .dockerignore
├── deploy/
│   ├── kind-config.yaml
│   ├── base/                # deployment.yaml, service.yaml, ingress.yaml, configmap.yaml, pdb.yaml
│   ├── overlays/canary/     # kustomize patch for the canary deployment
│   └── secret.example.yaml  # never commit real secrets
├── scripts/
│   ├── cluster-up.sh
│   └── rollout-check.sh
└── .github/workflows/ci.yaml`,
    milestones: [
      {
        id: 'pc-k8s-deployment-m1',
        title: 'A minimal, reproducible image',
        description: 'Containerize the service properly.',
        tasks: [
          'Multi-stage Dockerfile: build with CGO_ENABLED=0 and -trimpath, copy into a distroless static or scratch image',
          'Run as a non-root user; no shell needed in the final image',
          'Inject version and commit with -ldflags -X and expose them on /version',
          'Compare image sizes and layer caching with and without copying go.mod/go.sum first',
        ],
        hint: 'Copy go.mod and go.sum and run go mod download before copying the source, so dependency layers are cached between builds.',
      },
      {
        id: 'pc-k8s-deployment-m2',
        title: 'Run it on kind',
        description: 'A local cluster and the core objects.',
        tasks: [
          'Create a kind cluster with port mappings and install an ingress controller',
          'Load the image into kind (kind load docker-image) and apply the Deployment and Service',
          'Expose it through an Ingress host rule and curl it',
          'Inspect with kubectl get/describe/logs; find the pod IPs behind the Service EndpointSlices',
        ],
        hint: 'If pods are stuck in ImagePullBackOff with a local image, check imagePullPolicy: with the :latest tag Kubernetes defaults to Always. Use a versioned tag.',
      },
      {
        id: 'pc-k8s-deployment-m3',
        title: 'Probes, config and shutdown',
        description: 'Make the platform and the process cooperate.',
        tasks: [
          'Readiness checks dependencies cheaply; liveness checks only the process itself',
          'Config via ConfigMap env vars; DB password via a Secret mounted as a file',
          'On SIGTERM: fail readiness, wait for endpoints to update, then Server.Shutdown with a deadline below terminationGracePeriodSeconds',
          'Requests/limits set; GOMEMLIMIT derived from the memory limit',
          'Experiment: delete a pod while a load generator runs — count failed requests before and after fixing shutdown',
        ],
        hint: 'A liveness probe that checks the database restarts every pod when the database blips, turning a dependency outage into your outage. Keep liveness dumb.',
      },
      {
        id: 'pc-k8s-deployment-m4',
        title: 'Rollouts that fail safely',
        description: 'Break deployments on purpose.',
        tasks: [
          'Tune maxSurge/maxUnavailable and minReadySeconds; add a PodDisruptionBudget',
          'Experiment: deploy a version that crashes on start — observe CrashLoopBackOff and that the rollout stalls with old pods serving',
          'Experiment: deploy a version whose readiness never passes — confirm zero user-facing errors',
          'Experiment: kill a pod mid-rollout; kubectl rollout undo; record time to recover',
        ],
        hint: 'kubectl rollout status --timeout makes a stalled rollout fail your pipeline instead of hanging forever. progressDeadlineSeconds marks it failed in the Deployment status.',
      },
      {
        id: 'pc-k8s-deployment-m5',
        title: 'CI/CD pipeline',
        description: 'Build once, verify, promote.',
        tasks: [
          'GitHub Actions workflow: go vet, go test -race, govulncheck',
          'Build and push the image to GHCR; record the digest as an output',
          'Deploy step that updates manifests to the digest (or opens a PR for a GitOps repo)',
          'Branch protection: main requires the CI checks',
        ],
        hint: 'Deploy by digest (image@sha256:...), not by tag. Tags are mutable; a digest guarantees the cluster runs exactly what CI tested.',
      },
      {
        id: 'pc-k8s-deployment-m6',
        title: 'Canary and rollback',
        description: 'Limit the blast radius of a bad release.',
        tasks: [
          'Canary Deployment with 1 replica sharing the Service selector next to 3 stable replicas',
          'A rollout-check script comparing canary vs stable error rate and p95 from logs or metrics',
          'Experiment: ship a canary that returns 500 for 20% of requests — the check must fail and scale the canary to zero',
          'Document the release runbook (promote, abort, rollback) as part of the README',
        ],
        hint: 'With one canary pod among four, roughly a quarter of requests hit it — make sure your comparison has enough samples before deciding.',
      },
    ],
    testing: [
      'Unit and handler tests run in CI with -race',
      'Container smoke test in CI: run the image, curl /readyz and /version',
      'kubeconform or kubectl --dry-run=server validation of manifests',
      'Shutdown test: in-flight request completes during SIGTERM',
      'Scripted rollout experiments with recorded results',
    ],
    stretchGoals: [
      'Horizontal Pod Autoscaler on CPU or a custom metric',
      'Argo CD or Flux GitOps with automated sync',
      'Sign images with cosign and generate an SBOM',
      'NetworkPolicies limiting who can reach the database',
      'Terraform/OpenTofu for a real managed cluster (then tear it down)',
    ],
    evaluation: [
      'Image is small, non-root, reproducible and deployed by digest',
      'Probes are correct: dependency blips do not restart pods; bad versions never receive traffic',
      'Zero failed requests during a normal rollout and pod deletion',
      'Pipeline blocks on tests, vet and vulnerabilities',
      'Canary abort path demonstrated',
    ],
    estimatedHours: 20,
  },

  // ---------------------------------------------------------------------------
  {
    id: 'pc-capstone-platform',
    track: 'prod',
    title: 'Capstone: production platform',
    tier: 'professional',
    levelId: 'b8',
    summary: 'Design, build, operate and defend a complete multi-service Go platform — gateway, services, PostgreSQL, Redis, Kafka, workers, OpenTelemetry, Kubernetes — with SLOs, a threat model, a load test and a chaos game day.',
    description: `Pick a product with real constraints — an event-ticketing platform (inventory contention and payments), a link-in-bio/URL platform with analytics (read-heavy with a write firehose), or a team task tracker with real-time updates. Then take it through the full lifecycle the Track B and Track C material taught: design with the B8 method, record decisions as ADRs, build it in Go, deploy it on Kubernetes, observe it, attack it, overload it and break it.

This is graded on reasoning, not size. A modular monolith plus workers can be the right answer; what matters is that every component is justified by a requirement or a number and every trade-off is written down.`,
    learn: [
      'Running the full design method on your own product and defending it',
      'Choosing data stores, caches and messaging from access patterns and estimates',
      'Integrating API gateway, services, workers, PostgreSQL, Redis and Kafka coherently',
      'Operating with SLOs, dashboards, alerts and runbooks',
      'Threat modeling with STRIDE and fixing what you find',
      'Load testing to find the real bottleneck and capacity planning from the result',
      'Chaos engineering as a structured game day',
    ],
    sdConcepts: [
      'b8-sd-method',
      'b8-method-estimation-drills',
      'b8-critique-design-review',
      'b2-arch-monolith-microservices',
      'b2-doc-adrs',
      'b3-db-transactions-isolation',
      'b5-scale-caching',
      'b5-scale-queues-backpressure',
      'b5-scale-rate-limiting',
      'b5-perf-capacity-planning',
      'b5-perf-load-testing',
      'b4-dist-sagas-idempotency',
      'b7-rel-resilience-patterns',
      'b7-rel-observability-slos',
      'b7-sec-threat-modeling',
      'b7-sec-owasp-api',
      'b7-chaos-engineering',
      'b6-cloud-kubernetes',
    ],
    requiredConcepts: [
      'l7-m01-clean-architecture',
      'l7-m07-microservices',
      'l7-m14-opentelemetry',
      'l7-m18-kubernetes',
      'l7-m19-ci-cd',
      'l7-m21-security',
      'l7-m26-load-testing',
      'l7-m27-reliability',
      'l7-m29-incident-handling',
      'l5-m14-postgresql',
      'l5-m22-redis',
      'l5-m24-message-queues',
      'l5-m26-rate-limiting',
      'l4-m14-worker-pools',
    ],
    features: [
      'Design document following the B8 method: requirements, estimates, API, schema, diagrams, deep dives',
      'At least 5 ADRs, including the service-granularity decision',
      'API gateway (or ingress + middleware) with authentication and rate limiting',
      'Two or more Go services or modules with clear ownership; PostgreSQL as the system of record',
      'Redis cache on the hottest read path with a stampede guard',
      'Kafka (or RabbitMQ) for asynchronous work, consumed by Go workers with idempotency and DLQ',
      'OpenTelemetry traces, metrics and logs; SLOs with burn-rate alerts; runbooks',
      'Kubernetes deployment via CI/CD with canary and rollback',
      'Threat model, load-test report, game-day report and a final design review',
    ],
    architecture: `Your architecture is yours to design and defend. A typical shape for the ticketing option:
\`\`\`
clients ─▶ CDN (static) ─▶ ingress/gateway (auth, rate limit)
              ─▶ catalog svc ──▶ Redis (event pages cache) ──▶ PostgreSQL (read replica)
              ─▶ booking svc ──▶ PostgreSQL (seat holds, SELECT ... FOR UPDATE SKIP LOCKED)
                      │ outbox ─▶ Kafka ─▶ workers (payments saga, emails, analytics)
all services ─OTLP─▶ collector ─▶ traces / metrics / logs ─▶ dashboards + alerts
\`\`\`
The reference is not an answer: justify each box with a requirement or an estimate, and remove any box you cannot justify. The final review must list single points of failure, hot spots and the most likely incident.`,
    folderStructure: `capstone/
├── docs/
│   ├── design.md               # B8 method, all 14 challenge steps
│   ├── adr/0001-...md … 0005-...md
│   ├── slo.md
│   ├── threat-model.md         # DFD + STRIDE table + mitigations
│   ├── load-test-report.md
│   ├── game-day-report.md
│   └── runbooks/
├── services/
│   ├── gateway/
│   ├── <service-a>/
│   └── <service-b>/
├── workers/
├── pkg/                        # shared: messages, telemetry setup, resilience
├── deploy/                     # compose.yaml for dev, k8s/ for the cluster, collector config
├── loadtest/                   # Go open-loop generator or k6 scripts
└── .github/workflows/`,
    milestones: [
      {
        id: 'pc-capstone-platform-m1',
        title: 'Design and decisions',
        description: 'Run the method before writing code.',
        tasks: [
          'Pick the product; write functional and non-functional requirements with numbers',
          'Estimate traffic, storage and bandwidth with explicit assumptions',
          'API definitions, schema with indexes, high-level diagram in the architecture designer',
          'ADRs: service granularity, primary datastore, messaging choice, cache strategy, consistency model for the critical flow',
          'Peer or self design review using the B8 review checklist',
        ],
        hint: 'Write the numbers first. If your estimate says 50 writes/second, a single PostgreSQL primary is plenty and sharding would be an unjustified box.',
      },
      {
        id: 'pc-capstone-platform-m2',
        title: 'Walking skeleton',
        description: 'Thin end-to-end slice deployed from day one.',
        tasks: [
          'One request path from gateway to database implemented end to end',
          'CI pipeline building and testing every service; images deployed to kind',
          'OpenTelemetry tracing across the whole path from the first commit',
          'Migrations, config from environment, graceful shutdown in every binary',
        ],
        hint: 'Deploy something trivial first and grow it. Integration problems found in week one are cheap; found in the last week they sink the project.',
      },
      {
        id: 'pc-capstone-platform-m3',
        title: 'Core features and correctness',
        description: 'The critical flow, correct under concurrency and failure.',
        tasks: [
          'Implement the critical write flow (e.g. booking a seat) with the isolation level or locking you chose in an ADR',
          'Idempotency keys on every unsafe public endpoint',
          'Asynchronous side effects through an outbox and idempotent workers with a DLQ',
          'Concurrency test: N parallel clients contend for the same resource; invariant holds (no double booking)',
        ],
        hint: 'Write the invariant as an SQL query you can run at any time ("no seat has two confirmed bookings"). Run it after every test and experiment.',
      },
      {
        id: 'pc-capstone-platform-m4',
        title: 'Performance and capacity',
        description: 'Find the bottleneck with data.',
        tasks: [
          'Cache the hottest read path in Redis with TTL jitter and request coalescing',
          'Rate limit per client at the edge; bounded queues with backpressure for workers',
          'Open-loop load test ramping to 2× your estimated peak; record p50/p95/p99 and errors',
          'Profile the slowest service with pprof; fix one real bottleneck and re-measure',
          'Capacity plan: replicas needed at peak with N+1 headroom, and what breaks first beyond that',
        ],
        hint: 'Before each load test write down which component you expect to saturate. Being wrong is useful; not predicting means you learn nothing.',
      },
      {
        id: 'pc-capstone-platform-m5',
        title: 'Security',
        description: 'Threat model and fix.',
        tasks: [
          'Data-flow diagram with trust boundaries; STRIDE table with at least one threat per category',
          'Check every endpoint against the OWASP API Security Top 10, especially object-level authorization',
          'Secrets from Kubernetes Secrets or a secret manager; none in images, env dumps or logs',
          'govulncheck in CI; dependency updates; non-root containers; NetworkPolicies',
        ],
        hint: 'Write an automated test for each authorization rule: user A requests user B’s resource by id and must get 404 or 403.',
      },
      {
        id: 'pc-capstone-platform-m6',
        title: 'SLOs and game day',
        description: 'Operate it, then break it with a plan.',
        tasks: [
          'SLOs for the critical flow, burn-rate alerts and runbooks for each alert',
          'Game day plan: hypotheses, blast radius, abort conditions',
          'Experiments: kill Redis; partition a service from Kafka; kill the primary DB pod; inject 500 ms latency on one dependency; roll out a bad version',
          'For each: what users saw, what alerted, time to detect, time to mitigate',
          'Postmortem for the worst one with action items, then implement at least two',
        ],
        hint: 'The best outcome of a game day is a surprise. If everything behaved exactly as predicted, your experiments were too gentle.',
      },
      {
        id: 'pc-capstone-platform-m7',
        title: 'Final review',
        description: 'Defend the design with evidence.',
        tasks: [
          'Update design.md with what changed and why (link ADRs)',
          'List remaining single points of failure, hot spots and accepted risks',
          'Estimate monthly cloud cost at the target load and the biggest cost driver',
          'Present the design in 15 minutes to a peer or record it; answer "what would you change at 10× load?"',
        ],
        hint: 'Evaluators look for honest trade-offs. "We accept X because Y; we would revisit when Z" beats a design that claims to have no weaknesses.',
      },
    ],
    testing: [
      'Unit tests for domain logic and state machines in every service',
      'Integration tests against PostgreSQL, Redis and the broker in CI (containers)',
      'End-to-end tests through the gateway on the kind cluster',
      'Concurrency/invariant tests for the critical flow',
      'Load-test and game-day results recorded and reproducible from scripts',
    ],
    stretchGoals: [
      'Multi-region read path with a documented consistency story',
      'Search with an inverted index fed from the outbox',
      'Blue-green database migration with expand/contract',
      'Cost dashboard and autoscaling on a custom metric',
      'Run the design through a second, very different architecture and compare in an ADR',
    ],
    evaluation: [
      'Every component is justified by a requirement or estimate; trade-offs documented in ADRs',
      'Critical invariant holds under concurrency, retries and crashes',
      'SLOs, alerts and runbooks exist and were exercised in the game day',
      'Threat model complete with mitigations implemented and tested',
      'Load test identifies a real bottleneck and the capacity plan follows from it',
      'Deployed through CI/CD with canary and rollback',
    ],
    estimatedHours: 80,
  },
]
