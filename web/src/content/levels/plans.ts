import type { Md } from '../../types/content.ts'

/**
 * Each level's authoring plan (Level.contentPlan), kept out of the level files so the
 * app's always-loaded catalog does not carry it. The roadmap loads this module only
 * for a level that still has planned lessons; src/content/index.ts re-attaches the
 * plans to `levels` for Node scripts.
 */
export const contentPlans: Record<string, Md> = {
  b2: `Level B2 is about structure, so most visuals are architecture diagrams and most Go work is refactoring toward clear boundaries. Every lesson pairs a diagram with a runnable stdlib-only Go program; services that would need a network use \`net/http/httptest\` on loopback.

### Visuals and labs by module
- **m1 foundations**: \`arch\` diagrams of the same feature drawn with high and low coupling (edges show who calls whom); the validator's findings are used to discuss hidden dependencies.
- **m2 architecture styles**: \`arch\` designs for a monolith, a modular monolith (one \`go-service\` with internal modules) and microservices (several \`microservice\` nodes + \`kafka\`), with request \`flows\` showing how many network hops one checkout takes in each; \`http\` viz (middleware → handler → service → repository) for layered code.
- **m3 domain design**: \`arch\` context map (bounded contexts as services, upstream/downstream edges labeled).
- **m4 API design**: \`http\` viz with versioned routes (\`GET /v1/orders/{id}\`), \`arch\` comparison of REST vs gRPC vs events (\`https\`, \`grpc\`, \`kafka\` edges); \`dist\` experiment \`idempotency\` for retried POSTs; \`dist\` \`retries\` to show why non-idempotent APIs double-charge.
- **m5 communication**: \`concept\` \`message-queue\`, \`dist\` \`backpressure\`, \`arch\` choreography vs orchestration.
- **m6 twelve-factor**: \`cloud\` \`deployment-rollout\` (disposability, config from env), \`cloud\` \`cicd\` (build/release/run).
- **m7–m8 documentation and evolution**: \`arch\` before/after designs for the strangler fig migration with a flow routed through a \`reverse-proxy\`.

### Go implementation exercises (graded by real Go, \`test\` checks)
- m1: break an import cycle by introducing an interface owned by the consumer; a test asserts the domain package compiles without the storage package.
- m2: hexagonal \`OrderService\` with a \`Repository\` port; learners write the in-memory adapter that the given tests drive.
- m3: an \`Order\` aggregate whose methods enforce invariants (no lines after submit, total never negative).
- m4: cursor pagination encode/decode; an \`Idempotency-Key\` middleware that replays the stored response for a repeated key (httptest).
- m5: an in-process event bus with at-least-once delivery and an idempotent subscriber.
- m6: config loader from an injected \`map[string]string\` env with validation errors.
- m8: a strangler router that sends migrated paths to the new handler and the rest to the legacy one.

### Cross-links
Go track: interfaces (l2-m17), package design (l3-m02), REST (l5-m02), clean and hexagonal architecture (l7-m01, l7-m03), DDD (l7-m02), microservices (l7-m07), gRPC/protobuf (l7-m09, l7-m10).`,
  b3: `Level B3 is driven by the database internals lab (\`dblab\`, an in-browser mini SQL engine, labeled as a simulation) and by small Go programs that implement the core data structures. Real PostgreSQL behavior is cited from postgresql.org/docs and kept separate from the simplified model.

### Visuals and labs by module
- **m1 relational model**: \`dblab\` \`sql-execution\` (parse → plan → execute on a small table; joins and GROUP BY).
- **m2 query execution**: \`dblab\` \`sql-execution\` with EXPLAIN output; \`dblab\` \`data-growth\` to watch a sequential scan degrade as rows grow from 10^3 to 10^6.
- **m3 indexes**: \`dblab\` \`index-btree\` (insert keys, watch splits, run range scans); \`dblab\` \`data-growth\` with and without an index.
- **m4 transactions**: \`dblab\` \`transactions-acid\`, \`isolation-levels\` (dirty/non-repeatable/phantom reads, write skew), \`mvcc\` (xmin/xmax visibility), \`row-locking\` and \`deadlock\`; Go \`db\` viz scenario \`transaction\`.
- **m5 schema design**: \`arch\` diagram of an OLTP database feeding a reporting replica; ER-style examples in Markdown tables.
- **m6 scaling databases**: \`dblab\` \`replication\` (lag, read-your-writes) and \`sharding\` (hash vs range, cross-shard query); \`dist\` \`leader-follower\` for failover.
- **m7 NoSQL**: \`concept\` \`consistent-hashing\` (wide-column/key-value partitioning); \`arch\` designs placing \`postgres\`, \`redis\` and \`search\` nodes by access pattern.
- **m8 data access**: \`dblab\` \`connection-pool\` and \`caching\`; Go \`db\` viz scenario \`pool\`; \`concept\` \`cache-patterns\`; \`scale\` \`db-bottleneck\` and \`add-cache\`.

### Go implementation exercises (graded by real Go, stdlib only)
- m2: a tiny iterator-model executor (Scan → Filter → Project) over in-memory rows.
- m3: B-tree search and insert-with-split (order 4) tested against a sorted-slice oracle; an LSM memtable flush + merge of two sorted runs.
- m4: an MVCC key-value store with snapshot reads (\`Begin/Get/Put/Commit\`, first-committer-wins); a deadlock detector that finds a cycle in a wait-for graph; a write-ahead log replayed after a simulated crash.
- m5: a migration runner that applies numbered migrations exactly once against an injected store.
- m6: hash vs range shard routing (\`ShardFor(key)\`) and a read router that sends reads after a write to the leader.
- m8: a bounded connection pool built on a buffered channel with context-aware acquire; a cache-aside wrapper with singleflight-style request coalescing.

### Cross-links
Go track: SQL and PostgreSQL (l5-m13, l5-m14), database/sql (l5-m15), pooling (l5-m17), transactions and isolation (l5-m18), migrations (l5-m19), repositories (l5-m20), caching and Redis (l5-m21, l5-m22).`,
  b4: `Level B4 is taught through the distributed systems simulator (\`dist\`, a deterministic discrete-event simulation, labeled as such, with its assumptions listed: message delays, drop rules, clock model). Each lesson has a failure experiment with a concrete script ("partition node C, write x=2 on A, read on C — what do you see and why?"). Go programs simulate nodes as goroutines or as plain structs stepped by a deterministic scheduler, so outputs are reproducible.

### Visuals and labs by module
- **m1 fundamentals**: \`dist\` \`retries\` (lost request vs lost response — the client cannot tell); \`net\` \`latency-numbers\` for why cross-region round trips dominate.
- **m2 consistency**: \`dist\` \`cap\`, \`eventual-consistency\`, \`strong-consistency\`.
- **m3 replication**: \`dist\` \`leader-follower\` and \`quorum\` (tune N, R, W; partition a replica); \`concept\` \`consistent-hashing\` for partitioning; \`dblab\` \`replication\`.
- **m4 consensus**: \`dist\` \`leader-election\` (kill the leader, partition the minority, watch terms increase).
- **m5 distributed transactions**: \`dist\` \`two-phase-commit\` (coordinator crash after prepare), \`saga\` (compensation), \`idempotency\`; \`arch\` design of the transactional outbox (\`go-service\` → \`postgres\` → relay \`worker\` → \`kafka\`).
- **m6 coordination**: \`dist\` \`distributed-lock\` (GC pause past lease expiry; fencing token rejects the stale writer).
- **m7 messaging**: \`concept\` \`message-queue\`; \`dist\` \`retries\` and \`backpressure\`; \`arch\` consumer-group layout with \`kafka\` and \`worker\` replicas.

### Go implementation exercises (graded by real Go, deterministic)
- m1: classify a timeout as "maybe executed" and make a client retry safe with request ids.
- m1 (time): Lamport clock \`Tick/Send/Recv\`; vector clock \`Compare\` returning before/after/concurrent.
- m2: a last-writer-wins register and a G-Counter CRDT that converge regardless of merge order.
- m3: quorum read/write over N in-memory replicas with versioned values and read repair; \`Owner(key)\` on a consistent-hash ring with virtual nodes.
- m4: a Raft-style election step function (term, votedFor, log up-to-date check) driven by a seeded scheduler.
- m5: a saga orchestrator that runs steps and compensations in reverse on failure; an outbox relay that publishes each row exactly once per id; an idempotent consumer with a processed-ids store.
- m6: a lease-based lock with fencing tokens and a storage that rejects stale tokens.
- m7: an at-least-once consumer with ack/redelivery and per-key ordering using partitioned channels.

### Cross-links
Go track: goroutines, channels, select and context (l4-m03, l4-m07, l4-m12, l4-m26), timeouts (l4-m27), mutexes and atomics (l4-m18, l4-m22), message queues and outbox (l5-m24), distributed systems and consistency in production Go (l7-m08), service communication (l7-m11).`,
  b5: `Level B5 is taught with the scalability simulator (\`scale\`, a queueing model with documented assumptions; numbers are synthetic, never presented as benchmarks) and the focused \`concept\` visuals. Every lesson asks the learner to predict where the bottleneck will move before running the simulation.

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
  b6: `Level B6 is taught with the cloud infrastructure lab (\`cloud\`, animated models of processes, containers, Kubernetes objects and delivery pipelines, labeled as simulations) and the networking visuals from B1. The sandbox cannot run Docker or Kubernetes, so manifests and Dockerfiles are shown as static code with links to kubernetes.io and docs.docker.com, and runnable Go exercises cover the application side (signals, probes, proxies, config).

### Visuals and labs by module
- **m1 Linux**: \`cloud\` \`linux-processes\` (fork/exec, PID 1, signals, zombies); \`net\` \`osi-layers\` and \`tcp-handshake\` for sockets.
- **m2 containers**: \`cloud\` \`containers\` (namespaces + cgroups + overlay layers) and \`container-networking\` (veth pairs, bridge, NAT, port publishing).
- **m3 Kubernetes**: \`cloud\` \`k8s-architecture\` (API server, etcd, scheduler, controllers, kubelet), \`pods\`, \`deployment-rollout\` (maxSurge/maxUnavailable, failing readiness halts a rollout).
- **m4 traffic**: \`cloud\` \`services\`, \`ingress\`, \`service-discovery\`, \`reverse-proxy\`; \`net\` \`dns-resolution\` for cluster DNS.
- **m5 delivery**: \`cloud\` \`cicd\` and \`deployment-rollout\` (canary vs blue-green).
- **m6 IaC**: \`cloud\` \`iac\` (desired state → plan → apply → drift).
- **m7 cloud building blocks**: \`arch\` reference designs with \`cdn\`, \`load-balancer\`, \`go-service\` replicas, managed \`postgres\` and \`object-storage\` across availability zones (zone noted in node config).

### Go implementation exercises (graded by real Go)
- m1: handle SIGTERM via an injected signal channel and drain in-flight work before exit; read limits from an injected cgroup file content.
- m2: parse a minimal image manifest and compute which layers are shared between two images.
- m3: liveness vs readiness handlers where readiness fails during startup and shutdown (httptest); config from mounted-file contents with reload.
- m4: a reverse proxy with \`httputil.ReverseProxy\` that strips a path prefix and adds X-Forwarded headers (httptest backends); a round-robin resolver over a static endpoint list.
- m5: a canary router that sends a deterministic percentage of user ids to the new version.
- m6: a desired-vs-actual reconciler that outputs a plan (create/update/delete) — the core idea behind IaC tools and Kubernetes controllers.

### Cross-links
Go track: processes and threads (l4-m01), graceful shutdown (l4-m28, l5-m30), cross-compilation (l6-m19), Docker and containerized Go (l7-m16, l7-m17), Kubernetes (l7-m18), CI/CD and GitHub Actions (l7-m19, l7-m20), deployment strategies (l7-m28).`,
  b7: `Level B7 combines failure experiments in the simulators with runnable Go implementations of each resilience mechanism. Security lessons use \`arch\` designs annotated with trust boundaries and the \`http\` viz with auth middleware; no lesson ships attack tooling, only defensive code and tests.

### Visuals and labs by module
- **m1 resilience**: \`dist\` \`retries\` (retry storms, backoff with jitter); \`scale\` \`custom\` (a slow dependency exhausts the caller's workers without timeouts; bulkheads contain it); \`arch\` multi-AZ design with replicated nodes.
- **m2 observability**: \`arch\` design with \`monitoring\` node and \`otlp\` edges from each \`go-service\` to a collector; \`http\` viz showing trace context propagation through middleware.
- **m3 operations**: \`scale\` \`custom\` to produce an SLO burn; incident timelines as Markdown tables.
- **m4 chaos**: \`dist\` \`leader-election\`, \`leader-follower\`, \`backpressure\` used as chaos experiments (kill, partition, slow a node) with written hypotheses.
- **m5 identity**: \`http\` viz with \`auth\` middleware; \`arch\` OAuth 2.0 authorization-code flow (client, authorization server as \`external-api\`, resource server).
- **m6 secrets and transport**: \`net\` \`tls-handshake\`; \`cloud\` \`k8s-architecture\` for where Secrets live.
- **m7 secure design**: \`arch\` designs with trust boundaries for STRIDE walk-throughs; \`cloud\` \`cicd\` for supply-chain controls.

### Go implementation exercises (graded by real Go, injected clocks and seeded randomness)
- m1: \`Retry\` with capped exponential backoff and full jitter (sleep func injected); a circuit breaker state machine (closed → open → half-open); a bulkhead with a semaphore.
- m2: a metrics recorder (counter, histogram buckets) and a RED middleware (httptest); W3C \`traceparent\` header parse/propagate.
- m3: error budget and multi-window burn-rate calculation from request counts.
- m5: HMAC-signed session cookie verify with constant-time comparison; a JWT claims validator (exp, nbf, aud, iss) on pre-decoded claims; RBAC policy check.
- m6: secret loading from a mounted file with redaction via slog.LogValuer.
- m7: object-level authorization check (BOLA) in a handler; input size limits with http.MaxBytesReader.

### Cross-links
Go track: context and timeouts (l4-m26, l4-m27), tracing, metrics and OpenTelemetry (l7-m12–l7-m14), structured logging (l7-m15), security and secrets (l7-m21, l7-m23), vulnerability management (l7-m22), reliability and incidents (l7-m27, l7-m29), authn/authz (l5-m09–l5-m11).`,
  b8: `Level B8 teaches a method and then applies it to worked designs. Each worked-design lesson walks the 14 steps of the matching design challenge (content/challenges.ts) at teaching pace: the learner first sketches their own design in the architecture designer, then the lesson shows a reference \`arch\` design with request \`flows\` and the validator's findings, and explicitly discusses at least two alternatives.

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
  l2: `Level 2 is authored in five groups, in this order. Every lesson follows the standard 13-part format and every code sample passes \`verify-content\` on Go 1.27.

### 1. Collections (modules 1–6) — authored first
- **Visuals:** \`slice\` viz for arrays vs slices, backing arrays, len/cap, reslicing, append-triggered reallocation and copy; \`exec\` traces for aliasing bugs (two slices sharing one backing array); \`map\` viz (labeled conceptual model, not the exact Swiss-table layout used since Go 1.24) for hashing, comma-ok, delete and random iteration order.
- **Exercises:** \`predict\` questions on len/cap after append; \`debug\` exercises for aliasing and nil-map writes; \`challenge\` exercises (word frequency, dedupe, grouping) graded with \`test\` checks.

### 2. Structs and pointers (modules 7–12)
- **Visuals:** \`exec\` traces showing struct values copied on assignment and call, pointers as arrows to the same variable, and value vs pointer receivers mutating (or not) the caller's data. Heap placement is shown only where escape analysis would decide it, and labeled as such.
- **Exercises:** \`complete\` exercises (constructors, JSON field tags verified with encoding/json output), \`findbug\` questions on value-receiver mutation, \`predict\` on struct copies.

### 3. Methods, packages and modules (modules 13–16)
- **Visuals:** \`interface\`-style method-set table for T vs *T (reused in group 4); \`toolchain\` viz to show how packages compile and link inside a module.
- **Exercises:** \`mcq\` concept checks on exported identifiers and import paths; \`complete\` exercises on method values. Multi-package layouts are shown as static code (the sandbox runs single-file programs).

### 4. Interfaces (modules 17–22)
- **Visuals:** \`interface\` viz throughout: connecting concrete types to interfaces, value vs pointer receiver method sets, the (type, data) pair, nil interface vs interface holding a nil pointer, assertions and type switches.
- **Exercises:** \`test\`-checked \`challenge\` exercises (Shape/Stringer/io.Writer implementations), \`debug\` exercise on the typed-nil-in-interface trap, \`predict\` on type switches and embedding promotion.

### 5. Errors and panics (modules 23–26)
- **Visuals:** \`exec\` traces of an error propagating up the call stack with wrapping, and of panic unwinding through deferred calls to a recover.
- **Exercises:** \`test\`-checked exercises asserting on \`errors.Is\` / \`errors.As\` results; \`findbug\` on ignored errors and shadowed \`err\`; \`debug\` exercise turning a panic into a returned error.`,
  l3: `Level 3 is authored in six groups, in this order. Network, file-system and server code cannot run in the sandbox (no network, no host files), so those examples are \`runnable: false\` with a reason, and their exercises are graded with \`test\` checks against in-memory fakes (\`strings.Reader\`, \`bytes.Buffer\`, \`testing/fstest.MapFS\`, \`net/http/httptest\`).

### 1. Project and package design (modules 1–4)
- **Visuals:** \`toolchain\` viz for how a multi-package module builds; static directory trees for layouts (cmd/, internal/).
- **Exercises:** \`mcq\` and \`findbug\` questions on package boundaries, import cycles and exported API; one \`complete\` exercise that refactors a single file into well-named functions/types.

### 2. Files and encodings (modules 5–8)
- **Visuals:** \`exec\` traces of an \`io.Reader\` being drained in chunks through \`bufio\`; \`exec\` trace of \`json.Unmarshal\` filling a struct (fields matched by tag).
- **Exercises:** \`test\`-checked \`challenge\` exercises over \`io.Reader\` inputs (line counter, CSV aggregator, JSON round-trip with tags and a custom \`MarshalJSON\`). The encoding/json/v2 package (GA in Go 1.27) is introduced as a deep dive next to the v1 API.

### 3. HTTP and context (modules 9–14)
- **Visuals:** \`http\` viz for the request lifecycle with routes like \`GET /items/{id}\` and \`POST /items\` (Go 1.22 ServeMux patterns) and middleware chains \`["logging", "auth"]\`; \`concurrency\` \`select\` scenario to show a context deadline racing a slow operation (labeled conceptual).
- **Exercises:** \`test\` checks using \`httptest.NewRecorder\` and \`httptest.NewServer\` (loopback-only inside the test process) for handlers, routing with \`Request.PathValue\`, middleware ordering and client timeouts; \`findbug\` on unclosed response bodies and ignored \`ctx\`.

### 4. Standard-library toolbox (modules 15–18)
- **Visuals:** \`utf8\` viz reused for string iteration and \`strings.Builder\`; \`exec\` traces for time arithmetic; \`interface\` viz reused to show how \`reflect\` reads an interface value’s (type, value) pair.
- **Exercises:** \`predict\` questions on time formatting with the reference time and on regexp matches; \`test\`-checked exercises (log-line parser with \`regexp\`, struct-tag validator with \`reflect\`).

### 5. Generics (modules 19–21)
- **Visuals:** \`exec\` trace of instantiation and type inference; \`interface\` viz for constraints as type sets.
- **Exercises:** \`test\`-checked \`challenge\` exercises: generic \`Map/Filter/Reduce\`, a generic \`Set[T comparable]\` with iterator methods (\`iter.Seq\`, range-over-func since Go 1.23), a generic method (Go 1.27), a constraint with \`~\` terms; \`debug\` exercises with real compiler errors (missing constraint, non-comparable type argument).

### 6. Testing and logging (modules 22–29)
- **Visuals:** an \`exec\`-style trace of \`go test\` running subtests and cleanups.
- **Exercises:** the exercises in this group are themselves tests: learners write \`main_test.go\` content (table-driven tests, \`t.Run\` subtests, \`t.Cleanup\`, \`t.TempDir\`, golden files, a fuzz target with a seed corpus, a benchmark using \`b.Loop\` from Go 1.24). Logging exercises use \`log/slog\` (Go 1.21) with a \`TextHandler\`/\`JSONHandler\` writing to a buffer whose content is checked.`,
  l4: `Level 4 is the most visualization-heavy level. Every \`concurrency\` visual is a **conceptual simulation** of goroutines, channels and locks and is labeled as such in its caption; runnable examples are real Go executed in the sandbox and are labeled as real. Because goroutine interleaving is nondeterministic, examples with \`expectedOutput\` must be made deterministic (results sorted, collected through a channel, or ordered by synchronization); otherwise they set \`nondeterministic: true\` and quizzes avoid predicting their output.

### Visualizations by module group
- **Foundations (m01–m06)**: \`concurrency\` scenario \`goroutines\` (main exiting kills goroutines; WaitGroup fix) and \`scheduler\` (G-M-P run queues, adjustable GOMAXPROCS). \`exec\` traces show goroutine stacks starting small and growing. m06 notes container-aware GOMAXPROCS (Go 1.25).
- **Channels (m07–m13)**: \`unbuffered\`, \`buffered\` (adjustable \`buffer\`), \`close-range\` and \`select\` scenarios; \`deadlock\` scenario for the "all goroutines are asleep" failure. m12 notes that channels created by package time are always unbuffered since Go 1.27 (the asynctimerchan GODEBUG was removed).
- **Patterns (m14–m16, m29)**: \`worker-pool\` (adjustable \`workers\`), \`fan-in\` and \`pipeline\` scenarios.
- **Synchronization (m17–m25)**: \`race\` vs \`mutex\` scenarios side by side (lost updates, then the fix); \`deadlock\` for lock ordering; \`exec\` traces for sync.Once and atomic counters.
- **Cancellation and shutdown (m26–m28)**: \`select\` scenario with a timeout branch; \`http\` viz with a middleware chain for request-scoped context in m28.
- **Mistakes (m30)**: replays \`race\`, \`deadlock\` and \`goroutines\` scenarios as find-the-bug drills.

### Exercises
- Foundations: \`predict\` and \`mcq\` quizzes on scheduling and goroutine lifetime; \`complete\` exercises graded by \`output\` with deterministic results.
- Channels and patterns: \`challenge\` exercises graded by \`test\` (a main_test.go checks results and that every goroutine finishes); \`findbug\` questions for missing close, double close and nil-channel blocking.
- Synchronization: \`debug\` exercises that start with a data race or deadlock; \`test\` checks run with \`-race\`. testing/synctest (GA in Go 1.25; synctest.Sleep added in Go 1.27) is used to test timeouts with a virtual clock so tests stay fast and deterministic.
- Context and shutdown: \`test\`-graded exercises that assert cancellation is observed within a deadline.

### Authoring order
1. m03, m07, m08, m09, m20 (the minimum to write any correct concurrent program).
2. m10–m13, m18, m23, m25, m24 (channels in depth, then races and deadlocks while they are fresh).
3. m14–m16 patterns, then m26–m28 context and shutdown.
4. m01, m02, m04–m06 conceptual background, then m17, m19, m21, m22.
5. m29 patterns catalogue and m30 common mistakes last, since they reference every earlier module.`,
  l5: `Level 5 teaches backend work with the standard library first and introduces third-party packages only where the standard library has no equivalent (PostgreSQL drivers, Redis, JWT, bcrypt, rate limiting, WebSockets). The sandbox has no network, database or Redis, so server and database programs are marked \`runnable: false\` with a reason; runnable examples and exercises use \`net/http/httptest\` (recorders and test servers run in-process) and in-memory fakes behind interfaces.

### Visualizations by module group
- **HTTP (m01–m08)**: \`http\` viz with real route patterns (e.g. \`GET /users/{id}\`, \`POST /users\`) and a middleware chain (\`logging\`, \`recover\`, \`auth\`); request/response headers, status codes and JSON bodies are shown per step.
- **Auth (m09–m12)**: \`http\` viz with an \`auth\` middleware step that rejects or annotates the request; \`exec\` traces for token verification and constant-time comparison.
- **Data (m13–m20)**: \`db\` viz, a **conceptual simulation** of database/sql: scenario \`pool\` (adjustable \`maxOpen\`, concurrent queries waiting for connections) for m15–m17 and scenario \`transaction\` (begin, statements, commit/rollback) for m18; \`http\` viz with \`withDB\` for the repository pattern in m20.
- **Async and real time (m21–m26)**: \`concurrency\` scenarios \`worker-pool\` (background jobs) and \`fan-in\` (fan-out of notifications), labeled as conceptual; \`http\` viz with a rate-limit middleware step.
- **Operations (m27–m30)**: \`concurrency\` scenario \`select\` for shutdown signalling; \`http\` viz for in-flight requests draining during Server.Shutdown.

### Exercises
- HTTP modules: \`test\`-graded exercises in which main_test.go drives handlers with httptest.NewRecorder and asserts status, headers and JSON; \`findbug\` questions for missing return after http.Error and unbounded request bodies.
- Auth: \`challenge\` exercises (HMAC-signed session cookies using crypto/hmac, role checks) graded by \`test\`; \`mcq\` on JWT pitfalls.
- Data: \`complete\` exercises against an in-memory repository interface (graded by \`test\`); SQL is taught with \`predict\`-free \`mcq\` and code-reading questions since no database runs in the sandbox.
- Async: \`debug\` exercises with leaking job workers; \`test\` checks that use testing/synctest for retries and backoff.

### Authoring order
1. m03, m04, m05, m06 (net/http core), then m07 and m08.
2. m13, m15, m17, m18, m20 (SQL and database/sql), then m14, m16, m19.
3. m09, m12, m10, m11 (authn before authz; password hashing before login).
4. m28, m29, m30 (config and shutdown, needed by every project).
5. m21–m27 and the architecture overviews m01–m02 last.`,
  l6: `### How Level 6 will be built

Every lesson separates three layers explicitly: **spec guarantee** (go.dev/ref/spec, go.dev/ref/mem), **standard library contract** (pkg.go.dev docs) and **gc toolchain / runtime implementation detail** (may change between releases). Version-specific facts are stated with their release (e.g. Swiss-table maps 1.24, Green Tea GC default 1.26, generic methods 1.27).

### Module groups, visualizations and exercises
1. **Memory model, stack/heap, escape analysis, allocation (m01–m03, m06)** — \`exec\` traces with stack frames and heap objects, marking where escape analysis moves a value to the heap; \`concurrency\` *race* and *mutex* scenarios for happens-before. Exercises: *predict* (does it escape?), *debug* (data race fixed with sync/atomic), *test*-graded *challenge* that removes allocations verified with \`testing.AllocsPerRun\`.
2. **Garbage collection (m04–m05)** — \`gc\` viz with all presets: *basic* (roots, mark, sweep), *cycle* (unreachable cycles are collected), *slice-leak* (a small subslice keeps a large backing array alive; fix with \`slices.Clone\`). Exercises: *mcq* on GOGC/GOMEMLIMIT trade-offs, *debug* a retention leak.
3. **Struct layout and alignment (m07–m08)** — \`exec\` memory frames showing field offsets and padding (programs print \`unsafe.Sizeof/Alignof/Offsetof\`, so output is real). Exercises: *complete* a field reordering, *predict* sizes on amd64.
4. **Profiling, tracing and optimization (m09–m13)** — non-runnable walkthroughs of pprof/trace output (the sandbox can't serve pprof UIs), plus runnable benchmarks with \`b.Loop\`. Exercises: *challenge* optimize a function under a benchmark budget; *mcq* reading flame graphs.
5. **Compiler, interfaces, reflection, runtime (m14–m16, m22, m24)** — \`interface\` viz for itab/data pairs and nil-interface pitfalls, \`map\` viz annotated with the Swiss-table group model (labeled conceptual), \`concurrency\` *scheduler* scenario for G-M-P. Exercises: *predict* on interface equality and nil, *findbug* on reflection settability.
6. **unsafe, build constraints, cross-compilation, cgo, assembly, linker (m17–m21, m23)** — \`toolchain\` viz extended to GOOS/GOARCH and link steps; mostly non-runnable examples (cgo and assembly need a C toolchain / extra files). Exercises: *mcq* and *findbug* (unsafe.Pointer rules), one runnable \`-ldflags -X\` style version-variable exercise graded by output.
7. **Advanced generics and concurrency (m25–m26)** — \`exec\` traces of generic instantiation; \`concurrency\` *worker-pool*, *fan-in* and *mutex* scenarios for sharding and lock-free patterns. Exercises: *test*-graded *challenge* (generic container with a generic method), *debug* a sync.Pool misuse.
8. **Plugins, tooling, CLIs, code generation (m27–m30)** — no viz (text + code); exercises graded by *test* (an analyzer-like AST walk with go/ast over a source string; a flag-based CLI parser).

### Authoring order
m02–m06 (memory and GC — highest leverage) → m09–m13 (profiling) → m01 (memory model) → m15, m24 (interfaces and runtime internals) → m07–m08 → m25–m26 → m14, m16–m23 → m27–m30. Every runnable sample passes \`scripts/verify-content.ts\`; anything needing network, cgo, assembly files or a profiler UI is marked \`runnable: false\` with a reason.`,
  l7: `### How Level 7 will be built

Level 7 is mostly about systems around Go code, so many examples need networks, containers or clusters the sandbox does not have. Those samples are shown as static code / config (\`runnable: false\` with a reason); every concept that *can* be demonstrated in pure Go (interfaces at boundaries, retries with backoff, circuit breaking, context propagation, slog output, metrics counters) gets a runnable, verified example. Third-party tools are named precisely: gRPC-Go (\`google.golang.org/grpc\`), Protobuf (\`google.golang.org/protobuf\`) with \`protoc\` or buf, OpenTelemetry Go (\`go.opentelemetry.io/otel\`), Prometheus \`client_golang\`, govulncheck (\`golang.org/x/vuln/cmd/govulncheck\`), distroless base images.

### Module groups, visualizations and exercises
1. **Architecture (m01–m06)** — \`interface\` viz showing domain ports and adapter implementations (the dependency arrow points inward); \`http\` viz with handler → service → repository layers. Exercises: *test*-graded *challenge* refactors (extract a port, inject a fake), *findbug* on import cycles and leaky abstractions, *mcq* on package boundaries.
2. **Distributed systems and communication (m07–m11)** — \`http\` viz for service-to-service calls with middleware (timeouts, retries, auth); \`concurrency\` *fan-in* and *select* scenarios for hedged requests and timeouts. Exercises: runnable *challenge* implementing retry with exponential backoff + jitter and a circuit breaker (graded by *test*, deterministic via injected clocks); Protobuf/gRPC shown as non-runnable code with *mcq* on schema evolution rules.
3. **Observability (m12–m15)** — \`http\` viz annotated with trace/span ids flowing through middleware; runnable log/slog examples with JSON handler output graded by *output*. Exercises: *complete* a context-propagating logger, *mcq* on metric types and cardinality.
4. **Containers, Kubernetes, CI/CD (m16–m20)** — \`toolchain\` viz extended with multi-stage Docker build; static Dockerfile / manifest / workflow snippets. Exercises: *findbug* in Dockerfiles and workflows, *mcq* on probes, resource limits and GOMAXPROCS/GOMEMLIMIT in containers.
5. **Security and supply chain (m21–m23)** — runnable examples for input validation, crypto/rand tokens, constant-time comparison, html/template escaping. Exercises: *debug* (SQL injection, timing leak), *mcq* on govulncheck reachability results.
6. **Operations (m24–m29)** — \`gc\` and \`concurrency\` *deadlock*/*race* scenarios revisited for production debugging; \`db\` *pool* scenario for saturation under load. Exercises: *mcq* and *predict* on SLO/error-budget math, *challenge* implementing a load-shedding middleware graded by *test*.

### Authoring order
m01–m06 (architecture everything else builds on) → m12–m15 (observability) → m09–m11 (gRPC and communication) → m16–m20 (shipping) → m21–m23 (security) → m24–m29 (operations) → m07–m08 (distributed-systems theory, written last so it can reference concrete earlier examples).`,
}
