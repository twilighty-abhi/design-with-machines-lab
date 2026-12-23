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
