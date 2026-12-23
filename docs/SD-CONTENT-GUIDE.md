# System design content guide (Track B)

Read `docs/CONTENT-GUIDE.md` first; everything there applies (schema, verification, real Go, verified links).
Spec: `docs/specs/02-system-design-extension.md`.

## Teaching progression (spec 02 §10) → Lesson fields
| Step | Field |
|---|---|
| Intuition | `intro` (+ `analogy`) |
| Visual explanation | `visual` (+ `moreVisuals`) — a Track B kind: `net`, `concept`, `arch`, `dist`, `dblab`, `scale`, `cloud` (or Go kinds like `http`, `db`, `concurrency`) |
| Technical fundamentals | `internals` (+ `deepDive`) |
| Architecture diagram | `architecture` — `{ kind: 'arch', props: { design } }` with nodes/edges/flows (see `ArchDesign` in viz.ts; canvas 1000×600) |
| Trade-offs | `tradeoffs` — when each option fits, what it costs. **Never a universal answer** (e.g. not "microservices are better") |
| Practical implementation | `example` + `walkthrough` — a **Go** program implementing the core idea (token bucket, LRU cache, consistent hashing, quorum read/write, saga orchestrator, B-tree search, MVCC store, retry with backoff…). Runnable stdlib-only where possible |
| Failure experiments | `failureExperiment` — a simulator spec + concrete instructions: "partition node C, write x=2 to A, read from C — what do you see and why?" |
| Production considerations | `production` |
| Real-world examples | `realWorld` — cite sources for specific claims (official engineering blogs/docs); otherwise describe generic patterns |
| Go connection | `goConnection` — Go track lesson ids (e.g. `l2-interfaces`, `l1-func-values-closures`) and how the concept maps to Go |

Also required as usual: `mistakes`, `bestPractices`, `quiz` (3–5), `exercises` (1–2, graded by real Go —
`test` checks are ideal: implement `Allow()` for a token bucket, `Get/Put` for an LRU, `Owner(key)` for a
hash ring, `Retry` with capped exponential backoff and jitter injected via a func for determinism…),
`summary`, `furtherReading`.

## Accuracy
- Prefer official docs: postgresql.org/docs, redis.io/docs, kubernetes.io/docs, opentelemetry.io/docs,
  12factor.net, martinfowler.com, AWS/Azure architecture centers, RFCs (rfc-editor.org), Raft paper
  (raft.github.io). Verify every URL (curl) and anchor.
- Label simulations as simulations; state assumptions. No invented benchmark numbers. When quoting typical
  latencies, say they are order-of-magnitude and cite the source.
- Distinguish guarantees (e.g. PostgreSQL's documented isolation behavior) from implementation details and
  from general theory.
- Programs must be deterministic for `expectedOutput` (seeded rand, injected clocks — never `time.Now()` in
  graded output).
- The sandbox has no network beyond loopback; `net/http/httptest` servers on loopback are fine — verify such
  programs against the real runner: `curl -s -X POST localhost:8790/api/run -H 'Content-Type: application/json' -d @req.json`.

## Fixed ids (contract between the curriculum author and lesson authors)
Level B1 is fully defined in `web/src/content/levels/b1.ts`. For B2–B8 these lessons are being written in full
and MUST appear with exactly these ids, titles and module ids (the curriculum author adds the other modules
and lesson outlines around them):

| Lesson id | Title | Module id |
|---|---|---|
| b2-arch-monolith-microservices | Monoliths, modular monoliths and microservices | b2-m2-architecture-styles |
| b2-arch-layered-hexagonal | Layered and hexagonal architecture | b2-m2-architecture-styles |
| b2-arch-api-design | API design: REST, gRPC and events | b2-m4-api-design |
| b3-db-indexes-btree | Indexes and B-trees | b3-m3-indexes |
| b3-db-transactions-isolation | Transactions, ACID and isolation levels | b3-m4-transactions |
| b3-db-mvcc-locking | MVCC, row locks and deadlocks | b3-m4-transactions |
| b3-db-replication-sharding | Replication and sharding | b3-m6-scaling-databases |
| b4-dist-cap-consistency | CAP, PACELC and consistency models | b4-m2-consistency |
| b4-dist-replication-quorums | Leader-follower replication and quorums | b4-m3-replication |
| b4-dist-consensus-election | Consensus and leader election | b4-m4-consensus |
| b4-dist-sagas-idempotency | Distributed transactions, sagas and idempotency | b4-m5-distributed-transactions |
| b5-scale-load-balancing | Load balancing | b5-m1-load-balancing |
| b5-scale-caching | Caching strategies | b5-m2-caching |
| b5-scale-queues-backpressure | Queues and backpressure | b5-m3-async-processing |
| b5-scale-rate-limiting | Rate limiting | b5-m4-traffic-control |
| b6-cloud-containers | Containers from first principles | b6-m2-containers |
| b6-cloud-kubernetes | Kubernetes: pods, deployments and services | b6-m3-kubernetes |
| b7-rel-resilience-patterns | Timeouts, retries and circuit breakers | b7-m1-resilience |
| b7-rel-observability-slos | Observability and SLOs | b7-m2-observability |
| b8-sd-method | A method for system design problems | b8-m1-method |

> Markdown tables are supported in any Md field: a `| a | b |` header row, a `|---|---|` separator row, then `| ... |` rows. Escape a literal pipe inside a cell as `\|`.
