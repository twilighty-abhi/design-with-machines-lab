/**
 * The Thinking toolkit: reusable mental models and reasoning methods. One entry for every id in
 * ./ids.ts (same group). Lessons and stories point at these from `thinking.models`.
 * Contract: src/types/thinking.ts. Validate with `node scripts/check-extras.ts thinking`.
 *
 * IMPORT RULE: `import type` only, explicit `.ts` extensions (Node loads this file).
 */
import type { MentalModel, ThinkingGroup } from '../../types/thinking.ts'

/** Joins paragraphs (and code blocks) into one Md string. */
const md = (...parts: string[]) => parts.join('\n\n')
/** A fenced Go block for an example. */
const go = (src: string) => '```go\n' + src.trim() + '\n```'

export const thinkingGroups: ThinkingGroup[] = [
  { id: 'systems', title: 'Seeing the system', blurb: 'Ways to look at an unfamiliar system so its shape, its state and its limits become visible.' },
  { id: 'numbers', title: 'Thinking in numbers', blurb: 'Rough numbers settle most design arguments. Estimate first, know the physics, read tails, measure.' },
  { id: 'failure', title: 'Thinking about failure', blurb: 'Everything breaks. Decide in advance what happens when it does, and keep the damage small.' },
  { id: 'decisions', title: 'Making decisions', blurb: 'How to choose between designs: name the cost, protect the invariant, and spend effort where undoing is hard.' },
  { id: 'go', title: 'Thinking in Go', blurb: 'The habits of mind behind idiomatic Go: ownership, communication, errors, small interfaces, useful zero values.' },
  { id: 'learning', title: 'Learning how to learn it', blurb: 'Methods that make new ideas stick and make debugging systematic instead of lucky.' },
]

export const mentalModels: MentalModel[] = [
  // ---- Seeing the system -------------------------------------------------------
  {
    id: 'follow-one-request',
    name: 'Follow one request',
    oneLine: 'Pick one concrete request and walk every hop it takes, there and back.',
    group: 'systems',
    idea: md(
      'A diagram of boxes tells you what exists. It does not tell you what happens. The fastest way to understand a system is to pick **one specific request** and follow it through every hop: DNS, the connection, the load balancer, the handler goroutine, the middleware, the connection pool, the query, the response bytes going home.',
      'At each hop ask four questions: what does it **wait** on, what **work** does it do, what **state** does it read or change, and how can it **fail**. Most bugs, most latency and most design flaws sit at one of those hops, usually one you did not know was there.',
      'Distributed tracing is this model turned into a tool: a trace is one request followed through every service, with a timed span per hop.',
    ),
    whenToUse: [
      'Joining a new codebase or reading an architecture diagram.',
      'A request is slow or failing and you do not yet know where.',
      'Starting a system design: trace the main user action before adding boxes.',
      'Reviewing a change that adds a new hop (a cache, a sidecar, a new service).',
    ],
    howTo: [
      'Choose a real, specific request: `POST /orders` with a body, not "a request".',
      'List every hop in order, including the hidden ones: DNS, TLS, pool checkout, serialisation, retries.',
      'For each hop note what it waits on, what it does, what state it touches and how it fails.',
      'Put a rough time on each hop and add them up against the latency budget.',
      'Mark the hop you are least sure about. That is where you read the code or add a trace span.',
    ],
    example: md(
      'Follow `GET /orders/42` through a Go service. `http.Server` accepts the connection and runs the handler in its own goroutine. The `ServeMux` pattern `GET /orders/{id}` matches; auth middleware checks a token (microseconds of CPU). The handler calls `db.QueryRowContext`, which first needs a connection from the `database/sql` pool, then Postgres does an index lookup, then the row is scanned and `json.NewEncoder(w).Encode` writes the body.',
      'Written out, the hop list shows something the diagram hid: the pool checkout. A trace of a slow request then confirms it: 2 ms of handler work, 38 ms waiting for a free connection. You found the problem by walking, not by guessing.',
    ),
    pitfalls: [
      'Following only the happy path. Walk the error path and the timeout path too.',
      'One request is not load: at 1,000 requests per second the same hops become queues (see "Everything is a queue").',
      'Mixing request types. A cached read and a checkout have different paths; follow each one separately.',
    ],
    see: [{ story: 'request-journey', step: 0 }, { story: 'go-request-lifecycle', step: 0 }, { story: 'observability', step: 3 }],
    lessons: ['b1-web-url-to-page', 'l5-http-architecture', 'l7-tracing-concepts'],
  },
  {
    id: 'where-is-the-state',
    name: 'Where does the state live?',
    oneLine: 'Code is easy to copy; state is not. Find every place data lives before anything else.',
    group: 'systems',
    idea: md(
      'Most of a system is code that could run anywhere. The hard part is the **state**: databases, caches, queues, files, sessions held in memory, counters, in-flight work. Scaling, failover, deploys and consistency are all questions about state.',
      'So the first question about any design is: where does each piece of data live, how many copies exist, who is allowed to change it, and what happens to it when this process dies? A service with no state of its own can be copied freely behind a load balancer. A service with hidden state in memory cannot, and it will surprise you the day you start a second instance.',
    ),
    whenToUse: [
      'Deciding whether a service can scale out or autoscale.',
      'Planning deploys, restarts and failover.',
      'Debugging behaviour that differs between instances ("works on one server").',
      'Reviewing a design: circle every store and ask who owns it.',
    ],
    howTo: [
      'List every place data is written: databases and caches, but also maps in memory, local files, timers and in-flight goroutines.',
      'For each, ask: who owns it, how many copies are there, and how are copies kept in step?',
      'Ask what is lost if this process is killed right now, and whether that is acceptable.',
      'Move state that must survive or be shared into a store built for it (a database, Redis, object storage).',
      'Write down which stores are the source of truth and which are derived (caches, indexes, read models).',
    ],
    example: md(
      'A Go API keeps logins in a `map[string]Session` behind a `sync.Mutex`. On one instance it works perfectly. Put three instances behind a round-robin load balancer and users are logged out at random: two out of three requests land where their session does not exist.',
      'The same hidden state shows up elsewhere: an in-memory rate limiter allows N times the limit with N instances, and a local upload folder vanishes when the container is replaced. Moving sessions to Redis (or into signed cookies), counters to a shared store and files to object storage makes the service stateless, so any instance can serve any request.',
    ),
    pitfalls: [
      'Forgetting implicit state: in-process caches, scheduled jobs, open WebSocket connections, files in /tmp.',
      'Treating a cache as the source of truth; caches are allowed to forget.',
      'Calling a service stateless while it holds in-flight requests: it still needs a graceful shutdown.',
    ],
    see: [{ story: 'stateless-services', step: 0 }, { story: 'stateless-services', step: 9 }, { story: 'replication', step: 0 }],
    lessons: ['b2-ops-stateless-disposable', 'b5-strat-stateless-autoscaling', 'l5-sessions'],
  },
  {
    id: 'find-the-bottleneck',
    name: 'Find the bottleneck',
    oneLine: 'A system is as fast as its narrowest point. Find it by measuring, fix it, then look again.',
    group: 'systems',
    idea: md(
      'At any moment, throughput is limited by **one** constraint: the resource that is out of room. Speeding up anything else does not help, because work just queues in front of the constraint. This is the core of Eliyahu Goldratt\'s *theory of constraints*.',
      'Find it by measurement, not intuition. Brendan Gregg\'s **USE method** gives a checklist: for every resource (CPU, memory, disks, network, locks, connection pools, downstream services) check **U**tilisation (how busy), **S**aturation (how much work is waiting) and **E**rrors. Saturation is the strongest clue: a resource with a queue in front of it is the one holding everyone up.',
      'Relieving the bottleneck moves it somewhere else. That is expected. Repeat until the system meets its target, then stop.',
    ),
    whenToUse: [
      'Latency rises or throughput stops growing under load.',
      'Before buying more servers: check that servers are the constraint.',
      'Capacity planning: which resource runs out first as traffic grows?',
      'Cutting cost: the non-constraints are where you can safely shrink.',
    ],
    howTo: [
      'State the symptom as a number: "checkout p99 is 2 s at 800 requests per second; target 300 ms".',
      'List the resources on the request path: CPU, memory and GC, locks, goroutines, connection pools, database CPU and IO, network, downstream limits.',
      'For each one, check utilisation, saturation (queue length or wait time) and errors.',
      'Confirm the suspect: change only that resource and watch the symptom move.',
      'Relieve it, measure again, and find the next constraint. Stop when the target is met.',
    ],
    example: md(
      'Checkout is slow at peak. CPU on the Go instances is at 30%, GC pauses are small, so adding instances would not help. The pool tells the story:',
      go(`s := db.Stats()
slog.Info("db pool",
	"open", s.OpenConnections,
	"in_use", s.InUse,
	"wait_count", s.WaitCount,
	"wait", s.WaitDuration,
)`),
      '`InUse` sits at the `SetMaxOpenConns` limit of 20 and `WaitCount` climbs every second: requests are queuing for a connection. Each connection is held for 120 ms by a query without an index. Adding the index drops the query to 4 ms, the pool wait disappears, and the next constraint shows up: the payment provider\'s rate limit.',
    ),
    pitfalls: [
      'High utilisation alone is not proof. A resource at 90% with no queue is busy, not blocking.',
      'Raising a limit (pool size, worker count) can move the queue into the database and make everything slower.',
      'Optimising what is easy to optimise instead of what is constrained.',
    ],
    see: [{ story: 'think-bottleneck', step: 2 }, { story: 'think-bottleneck', step: 9 }, { story: 'observability', step: 2 }, { story: 'latency-throughput', step: 2 }],
    lessons: ['b5-perf-bottlenecks', 'l6-optimization-workflow', 'b3-access-connection-pooling'],
  },
  {
    id: 'everything-is-a-queue',
    name: 'Everything is a queue',
    oneLine: 'Wherever work waits, there is a queue; queues near full make waits explode.',
    group: 'systems',
    idea: md(
      'Every place where work can wait is a queue: the kernel\'s listen backlog, goroutines blocked on a mutex, a buffered channel, the `database/sql` pool, a row lock, a Kafka topic. Seeing them as queues gives you two powerful tools.',
      '**Little\'s law**: in a stable system, the average number of items inside equals the arrival rate times the average time each spends inside, *L = λ × W*. It holds for any queue, whatever the distribution. **Utilisation**: as a resource approaches 100% busy, waiting time grows sharply, not linearly. In the simplest queueing model the wait scales with 1 / (1 − utilisation), so going from 50% to 90% busy multiplies the wait by five.',
      'The practical rules follow: keep headroom, bound every queue, and decide what happens when a queue is full.',
    ),
    whenToUse: [
      'Sizing a connection pool, worker pool or channel buffer.',
      'Explaining why latency jumps at high load while averages look fine.',
      'Designing backpressure and load shedding.',
    ],
    howTo: [
      'Find the queues: at each hop, where can a request wait?',
      'Measure the arrival rate and the time each item spends being served.',
      'Use Little\'s law to get the concurrency you need: in flight = rate × time.',
      'Check utilisation. Past roughly 70–80% busy, expect waits to climb steeply (the exact point depends on how bursty the traffic is).',
      'Bound every queue and choose what happens when it is full: block, reject with 429 or 503, or drop low-priority work.',
    ],
    example: md(
      'A Go service makes 400 database calls per second, each holding a connection for 50 ms. Little\'s law: 400 × 0.05 = **20 connections in use on average**. A pool of 20 is therefore 100% utilised on an average second; any burst queues. Raising the limit to 30–40 (if the database can take it) gives headroom, and a context deadline makes waiters give up instead of piling up.',
      'The same arithmetic exposes a classic mistake: `jobs := make(chan Job, 10000)` does not add capacity, it only hides overload until 10,000 jobs are waiting, and each new job then waits behind all of them. A small buffer plus a non-blocking send that returns 503 when full keeps latency honest:',
      go(`select {
case jobs <- job:
	w.WriteHeader(http.StatusAccepted)
default:
	http.Error(w, "busy, try again", http.StatusServiceUnavailable)
}`),
    ),
    pitfalls: [
      'Unbounded queues (a goroutine per request with no limit, huge buffers) turn overload into memory exhaustion and minutes of latency.',
      'Little\'s law speaks about averages; tails need percentiles.',
      'Queues in series compound: a small wait at each of five hops adds up.',
    ],
    see: [{ story: 'think-bottleneck', step: 5 }, { story: 'latency-throughput', step: 2 }, { story: 'latency-throughput', step: 6 }, { story: 'go-channels-backpressure', step: 4 }, { story: 'napkin-math', step: 7 }],
    lessons: ['b5-scale-queues-backpressure', 'l4-worker-pool', 'b1-est-latency-throughput'],
  },
  {
    id: 'read-write-ratio',
    name: 'Reads and writes shape the design',
    oneLine: 'How often data is read versus written, and how fresh reads must be, decides most of the architecture.',
    group: 'systems',
    idea: md(
      'Ask early: for this data, how many reads per write, and how stale may a read be? The answers point at different toolkits.',
      '**Read-heavy** data (product pages, short links, profiles) wants caches, read replicas, CDNs and precomputed or denormalised views. **Write-heavy** data (metrics, logs, clicks, chat messages) wants append-only storage, batching, partitioning and storage engines built for writes. Freshness decides how far you can go: data that may be 30 seconds old can be cached aggressively; a bank balance cannot.',
    ),
    whenToUse: [
      'Choosing a database, indexes or a caching strategy.',
      'Designing feeds, counters, link shorteners, analytics.',
      'Deciding how strict consistency must be for each read path.',
    ],
    howTo: [
      'Estimate peak reads per second and writes per second for each kind of data.',
      'For each read path, ask how fresh it must be: latest, a few seconds old, minutes old?',
      'Look for skew: hot keys, celebrity accounts, a few products that get most views.',
      'Pick techniques per path: reads → cache, replica, CDN; writes → queue, batch, partition.',
      'Write the result down in one line, e.g. "100 reads per write, 5 s staleness acceptable, hot keys exist".',
    ],
    example: md(
      'A link shortener sees roughly 100 redirects for every link created. The Go redirect handler checks a small in-process LRU, then Redis, then Postgres, and almost never reaches the database. Creating a link writes straight to the primary.',
      'A metrics ingest service is the mirror image: 50,000 writes per second, a few dashboard reads. There the Go code buffers points and inserts them in batches of a few thousand, and the storage is append-only. Same language, same team, opposite designs, because the ratio differs.',
    ),
    pitfalls: [
      'A system-wide ratio hides one endpoint that is write-heavy.',
      'Caching data that changes constantly gives a low hit rate and painful invalidation.',
      'Forgetting write amplification: every index, replica and fan-out turns one write into many.',
    ],
    see: [{ story: 'think-tradeoffs', step: 1 }, { story: 'design-news-feed', step: 3 }, { story: 'caching', step: 2 }, { story: 'design-url-shortener', step: 1 }],
    lessons: ['b5-scale-caching', 'b3-scale-read-replicas', 'b8-sd-method'],
  },
  {
    id: 'boundaries-and-contracts',
    name: 'Boundaries and contracts',
    oneLine: 'Systems are pieces joined by contracts. Draw boundaries around decisions that change; keep contracts small.',
    group: 'systems',
    idea: md(
      'Every system is pieces (packages, services, teams) and the contracts between them: function signatures, interfaces, HTTP APIs, message schemas. David Parnas argued in the 1970s that a good boundary *hides a decision likely to change*, so changing it touches one module.',
      'Contracts are the expensive part. Once others depend on one, changing it is slow and risky. *Hyrum\'s law* adds a warning: with enough users, every observable behaviour of your API, even an accidental one like field order or an error message, will be depended on by someone. So design the contract deliberately, keep it small, and change it only in compatible ways.',
    ),
    whenToUse: [
      'Splitting code into packages or services.',
      'Designing an API, an event or a database table that others will read.',
      'Reviewing a change to an exported type or a public endpoint.',
    ],
    howTo: [
      'Name what each side knows and what it must not need to know.',
      'Write the contract: inputs, outputs, errors, timeouts, idempotency, ordering guarantees.',
      'Decide the compatibility rules: add optional fields freely, never change a field\'s meaning, remove only with a new version.',
      'Test the contract itself (contract tests, golden files), not just each side.',
      'Hide everything else: unexported identifiers, `internal/` packages, private tables.',
    ],
    example: md(
      'An `orders` package exposes a small surface and keeps storage details inside:',
      go(`var ErrNotFound = errors.New("order not found")

type Store interface {
	Get(ctx context.Context, id int64) (Order, error)
}`),
      'The HTTP layer maps `ErrNotFound` to 404 without knowing whether orders live in Postgres or a file. On the public JSON API, adding an optional `currency` field is safe because old clients ignore it. Renaming `total` to `amount` is not: a mobile app released last year still reads `total`.',
    ),
    pitfalls: [
      'Drawing boundaries around technical layers instead of business capabilities, so every feature touches every service.',
      'Chatty contracts: one screen needs twenty calls across the network.',
      'Leaking internal types (database rows, ORM structs) straight into the API.',
    ],
    see: [{ story: 'rest-rpc-graphql', step: 0 }, { story: 'rest-rpc-graphql', step: 7 }, { story: 'hld-lld', step: 4 }, { story: 'monolith-microservices', step: 4 }],
    lessons: ['b2-arch-api-design', 'b2-api-versioning-evolution', 'l7-packages-api-design'],
  },
  {
    id: 'data-outlives-code',
    name: 'Data outlives code',
    oneLine: 'Code is rewritten every few years; data and its shape live for decades. Change data in compatible steps.',
    group: 'systems',
    idea: md(
      'You will rewrite the service. You will not rewrite ten years of orders. Data and its schema outlive every version of the code that touches them, and during a deploy, old and new code read the same data **at the same time**.',
      'So design data around lasting business facts rather than the current screen, and change it the way you would change a public API: in small, backwards-compatible steps. The standard recipe is *expand and contract*: add the new shape, migrate readers and writers, backfill, and only then remove the old shape.',
    ),
    whenToUse: [
      'Designing a schema, an event format or an ID scheme.',
      'Writing any migration that runs while the service is live.',
      'Deleting data or changing what a field means.',
    ],
    howTo: [
      'Model the facts of the business, not the layout of today\'s UI.',
      'For every change, ask: can the old code and the new code both run against this at once?',
      'Use expand → dual-write → backfill → switch reads → contract, one deploy per step.',
      'Version messages and keep readers tolerant of fields they do not know.',
      'Plan retention, backups and restores, and test a restore before you need it.',
    ],
    example: md(
      'You want to rename the `name` column to `full_name`. A rolling deploy means version 1 pods keep querying `name` while version 2 pods start. A single `ALTER TABLE ... RENAME COLUMN` breaks every old pod instantly.',
      'The safe sequence: (1) add `full_name`; (2) deploy code that writes both columns; (3) backfill old rows in small batches; (4) deploy code that reads `full_name`; (5) once no running code reads `name`, drop it. Five boring steps, zero errors.',
    ),
    pitfalls: [
      'Migrations that lock a large table for minutes, such as building an index without `CONCURRENTLY` in Postgres.',
      'Storing JSON blobs with no version, so no one knows which shape a row has.',
      'Assuming backups work without ever restoring one.',
    ],
    see: [{ story: 'cicd-deployments', step: 7 }, { story: 'unique-ids', step: 9 }, { story: 'replication', step: 9 }],
    lessons: ['b3-schema-migrations', 'l7-deployment-migrations', 'b3-schema-modeling'],
  },

  // ---- Numbers ------------------------------------------------------------------
  {
    id: 'estimate-first',
    name: 'Estimate before you build',
    oneLine: 'Napkin math turns "it should scale" into numbers that pick the architecture.',
    group: 'numbers',
    idea: md(
      'Ten requests per second, ten thousand and a million are three different systems. Before designing anything, turn the vague goal into rough numbers: requests per second at peak, data stored per year, bandwidth, memory for the hot set. This is *Fermi estimation*: round aggressively, keep the units, and aim for the right order of magnitude.',
      'The point is not precision. The point is to rule things out ("one Postgres holds this for five years") and to find which resource will run out first.',
    ),
    whenToUse: [
      'The start of any system design.',
      'Someone proposes sharding, Kafka or a cache: is it needed at this scale?',
      'A metric looks odd: does it match what the traffic should produce?',
      'Capacity planning for growth or a launch.',
    ],
    howTo: [
      'Write the assumptions down: daily users, actions per user, bytes per item, growth.',
      'Convert to per second: a day is 86,400 s, call it 10⁵ to keep the math easy.',
      'Multiply by a peak factor (2–10× the average is common; use your own traffic shape if you have it).',
      'Compare with what one instance can do, measured by your own load test, not a blog post.',
      'Say what the number implies, and which assumption would change the answer.',
    ],
    example: md(
      '2 million daily users each read 20 pages: 40 million reads a day ÷ 10⁵ s ≈ **400 per second**, maybe 2,000 at peak. If a load test shows one Go instance serves this endpoint at 1,500 per second with good latency, two instances cover the peak and a third covers a failure. No sharding, no queue.',
      'Storage: 1 million new rows a day at about 1 KB is 1 GB a day, roughly 365 GB a year. One well-run Postgres holds that for years. The estimate just saved a quarter of work.',
    ),
    pitfalls: [
      'False precision: "1,847 rps" from guesses. Round, and say it is rough.',
      'Forgetting peaks, growth and replication (three copies triple storage).',
      'Using someone else\'s benchmark as your capacity.',
    ],
    see: [{ story: 'napkin-math', step: 1 }, { story: 'napkin-math', step: 3 }, { story: 'design-url-shortener', step: 1 }, { story: 'design-chat', step: 1 }],
    lessons: ['b1-est-back-of-envelope', 'b8-method-estimation-drills', 'b5-perf-capacity-planning'],
  },
  {
    id: 'first-principles-physics',
    name: 'Start from the physics',
    oneLine: 'Know the rough cost of memory, disk and network, and reason from those before trusting intuition.',
    group: 'numbers',
    idea: md(
      'A handful of order-of-magnitude numbers, popularised as "latency numbers every programmer should know" (associated with Jeff Dean), let you check a design before building it. Exact values change with hardware; the **ratios** are what matter:',
      '| Operation | Rough cost |\n|---|---|\n| Main memory reference | ~100 ns |\n| SSD random read | ~10–100 µs |\n| Round trip within a datacenter | ~0.5 ms |\n| Round trip across a continent | ~30–80 ms |\n| Round trip between continents | ~100–250 ms |',
      'Some limits are physics: light in fibre covers roughly 200 km per millisecond, so no code change makes a Sydney-to-Virginia round trip fast. Memory is about a thousand times faster than a network hop, and a network hop is about a thousand times faster than a cross-ocean one.',
    ),
    whenToUse: [
      'Checking whether a latency target is even possible for a design.',
      'Choosing between many small calls and one batched call.',
      'Deciding where a cache or a replica should sit, or whether you need another region.',
    ],
    howTo: [
      'List the operations on the request path: memory work, disk reads, network round trips.',
      'Give each an order-of-magnitude cost.',
      'Add up the sequential ones; take the slowest of the parallel ones.',
      'Compare the total with the budget. The biggest term dominates: attack that one first.',
    ],
    example: md(
      'A Go handler makes 30 sequential Redis `GET`s in the same region: 30 × ~0.5 ms = **15 ms** of pure waiting, before Redis does any work. Sending them as one `MGET` or a pipeline costs about one round trip, around 1 ms.',
      'A user in Sydney calls an API in Virginia: about 16,000 km each way. Light in fibre needs at least 80 ms one way, and real routes add more, so expect around 200 ms per round trip. A TLS handshake on a new connection adds round trips on top. Optimising the Go code cannot fix that; a CDN, connection reuse or a regional deployment can.',
    ),
    pitfalls: [
      'Treating the table as exact. Re-measure on your hardware.',
      'Forgetting the hidden round trips: DNS, TCP and TLS handshakes, redirects.',
      'Memorising numbers without the ratios; the ratios are what guide design.',
    ],
    see: [{ story: 'request-journey', step: 4 }, { story: 'request-journey', step: 8 }, { story: 'latency-throughput', step: 5 }, { story: 'content-delivery', step: 0 }],
    lessons: ['b1-cs-memory-latency', 'b1-est-latency-throughput', 'b1-net-tcp-udp'],
  },
  {
    id: 'tails-not-averages',
    name: 'Percentiles, not averages',
    oneLine: 'Users feel the slow requests. Measure p95 and p99 from histograms, and watch fan-out.',
    group: 'numbers',
    idea: md(
      'An average hides the pain. If 99 requests take 20 ms and one takes 3 s, the average is about 50 ms and looks fine, but one user in a hundred waited three seconds, and busy users make many requests per page. Use **percentiles**: p50 is typical, p99 is the slowest 1%, max shows outliers.',
      'Fan-out makes the tail matter more. Jeff Dean and Luiz Barroso\'s paper *The Tail at Scale* makes the point: if one request waits on 100 servers and each is slow 1% of the time, the chance at least one is slow is 1 − 0.99¹⁰⁰ ≈ **63%**. The rare slow case becomes the common case.',
    ),
    whenToUse: [
      'Setting SLOs and alert thresholds.',
      'Judging whether a change made things faster.',
      'Designs where one request fans out to many backends.',
      'Reading a load-test report.',
    ],
    howTo: [
      'Record latency as a histogram per endpoint, not as an average.',
      'Look at p50, p99 and max together, at the same load.',
      'For fan-out, compute the chance of hitting at least one slow backend.',
      'Compare before and after at the same traffic level.',
      'Set SLOs on a percentile over a window, e.g. "99% of checkouts under 400 ms over 30 days".',
    ],
    example: md(
      'A middleware that records each request into a Prometheus histogram (from `github.com/prometheus/client_golang`) gives you percentiles per route:',
      go(`var latency = prometheus.NewHistogramVec(prometheus.HistogramOpts{
	Name:    "http_request_duration_seconds",
	Buckets: prometheus.DefBuckets,
}, []string{"route"})

func timed(route string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		latency.WithLabelValues(route).Observe(time.Since(start).Seconds())
	})
}`),
      'The dashboard shows `/search` with a 35 ms average and a 1.4 s p99. The slow 1% all miss the cache and hit a cold shard. That is the work item, and the average would never have shown it.',
    ),
    pitfalls: [
      'Averaging p99s across instances is mathematically wrong; merge the histograms instead.',
      'Load generators that wait for each response before sending the next hide queueing (Gil Tene calls this *coordinated omission*).',
      'Too few samples: p99.9 from 500 requests is noise.',
    ],
    see: [{ story: 'think-bottleneck', step: 0 }, { story: 'latency-throughput', step: 3 }, { story: 'latency-throughput', step: 7 }, { story: 'observability', step: 1 }],
    lessons: ['b7-rel-observability-slos', 'l7-metrics-types', 'b5-perf-load-testing'],
  },
  {
    id: 'measure-before-optimizing',
    name: 'Measure before you optimise',
    oneLine: 'Intuition about where time goes is usually wrong. Profile, change one thing, measure again.',
    group: 'numbers',
    idea: md(
      'Programmers are famously bad at guessing where a program spends its time. Donald Knuth\'s line about premature optimisation is often quoted half: the full thought is that we should forget about small efficiencies most of the time, yet not pass up the critical few percent. **Measurement tells you which few percent.**',
      'Go ships the tools: `pprof` for CPU, heap, goroutine, mutex and block profiles, the execution tracer for scheduling and latency, and `testing` benchmarks plus `benchstat` to compare runs.',
    ),
    whenToUse: [
      'Something is slow or uses too much memory.',
      'Before a rewrite "for performance".',
      'A pull request claims a speed-up.',
    ],
    howTo: [
      'Reproduce the problem with a number: a benchmark or a load test.',
      'Profile under realistic conditions (`net/http/pprof` on a staging instance, or `go test -cpuprofile`).',
      'Read the top cumulative costs and form one hypothesis.',
      'Change one thing, then compare runs with `benchstat`.',
      'Keep the change only if the gain matters for the user-facing goal.',
    ],
    example: md(
      'A team is sure JSON encoding makes their Go API slow. The CPU profile says otherwise: 45% of CPU is in `regexp.MustCompile`, called inside the handler on every request. Compiling once at package level halves CPU use:',
      go(`var skuPattern = regexp.MustCompile(\`^[A-Z]{2}-\\d{4}$\`)

func validSKU(s string) bool { return skuPattern.MatchString(s) }

func BenchmarkValidSKU(b *testing.B) {
	for b.Loop() {
		validSKU("AB-1234")
	}
}`),
      'The benchmark (using `b.Loop`, available since Go 1.24) guards the fix so a later change cannot quietly undo it.',
    ),
    pitfalls: [
      'Micro-benchmarks with toy inputs, or results the compiler optimises away.',
      'A CPU profile shows CPU, not waiting. A request stuck on I/O needs a trace or tracing spans.',
      'Optimising code that is not on the critical path of any slow request.',
    ],
    see: [{ story: 'think-bottleneck', step: 3 }, { story: 'go-goroutines-under-load', step: 6 }, { story: 'observability', step: 0 }],
    lessons: ['l6-optimization-workflow', 'l6-cpu-profiling', 'l3-benchmarks-compare'],
  },

  // ---- Failure ------------------------------------------------------------------
  {
    id: 'what-if-it-fails',
    name: 'Ask what happens when it fails',
    oneLine: 'Walk every box and arrow, break each one on purpose, and decide the behaviour before it happens.',
    group: 'failure',
    idea: md(
      'Every component will fail, and every network call between components will fail too. The question is not *whether* but *how*, and whether you decided the answer in advance or at 3 a.m.',
      'Components fail in more ways than "down": they can be **slow**, return **errors**, return **wrong** data, do work **partially**, or do it **twice**. Slow is often worse than down, because a dead dependency fails fast while a slow one holds goroutines, connections and memory until everything piles up. This walk is a lightweight form of *failure mode and effects analysis*; doing it before launch as "imagine it already failed, why?" is Gary Klein\'s *pre-mortem*.',
    ),
    whenToUse: [
      'Design reviews and launch checklists.',
      'Adding any new dependency or network call.',
      'Writing runbooks and alerts.',
    ],
    howTo: [
      'Draw the components and every call between them.',
      'For each box and arrow, list failure modes: down, slow, errors, wrong data, partial, duplicated.',
      'For each mode, write how you would detect it, what the user sees and how big the impact is.',
      'Decide the behaviour: timeout, retry with backoff, fallback, degrade, fail fast, alert.',
      'Test it: inject the failure in staging or a game day and check the behaviour matches the plan.',
    ],
    example: md(
      'A checkout handler calls a fraud-scoring service. Down: fail fast and accept small orders, hold large ones for review. Slow: the same, after a 300 ms deadline, so a sluggish scorer cannot stall checkout:',
      go(`ctx, cancel := context.WithTimeout(r.Context(), 300*time.Millisecond)
defer cancel()
score, err := fraud.Score(ctx, order)
if err != nil {
	slog.Warn("fraud score unavailable", "order", order.ID, "err", err)
	score = fraud.Unknown // the policy decides what Unknown means
}`),
      'Writing the table also exposed a gap no one had noticed: nothing alerted when the scorer was down, so orders would silently pile up in review.',
    ),
    pitfalls: [
      'Considering only crashes, not slowness, wrong answers or duplicates.',
      'Fallback paths that are never exercised and fail the one day they are needed.',
      'Retries without a budget, which turn a blip into an outage.',
    ],
    see: [{ story: 'think-failure-modes', step: 1 }, { story: 'think-failure-modes', step: 9 }, { story: 'timeouts-retries', step: 0 }, { story: 'redundancy-failover', step: 0 }],
    lessons: ['b4-fund-failure-models', 'b7-rel-resilience-patterns', 'l7-distributed-failure'],
  },
  {
    id: 'blast-radius',
    name: 'Limit the blast radius',
    oneLine: 'Assume something will break; design so it breaks one small thing, not everything.',
    group: 'failure',
    idea: md(
      'You cannot prevent every failure, but you can choose how far it spreads. The **blast radius** is who is affected when something goes wrong: every user, one region, one tenant, one feature.',
      'Shrink it by removing shared fate: separate pools and queues per dependency (*bulkheads*, named after a ship\'s watertight compartments), independent cells or shards, multiple zones, gradual rollouts (canaries) and kill switches. The same idea applies to security: least privilege limits what a stolen credential can do.',
    ),
    whenToUse: [
      'Architecture reviews of shared resources.',
      'Planning a rollout or a risky migration.',
      'Multi-tenant systems where one customer can hurt others.',
      'Granting permissions and credentials.',
    ],
    howTo: [
      'For a given failure, ask who is affected: all users, a region, a tenant, a feature?',
      'Find shared resources that couple unrelated work: one pool, one queue, one database, one deploy.',
      'Split or cap them so one consumer cannot starve the rest.',
      'Roll changes out gradually so a bad one hits 1% of traffic first, with automatic rollback.',
      'Add kill switches for non-essential features.',
    ],
    example: md(
      'A Go service uses one worker pool for both checkout and product recommendations. The recommendations vendor slows down, every worker ends up waiting on it, and checkout stops. Giving each dependency its own small limit keeps the damage local:',
      go(`var recSlots = make(chan struct{}, 20)

func recommendations(ctx context.Context, userID int64) []Item {
	select {
	case recSlots <- struct{}{}:
		defer func() { <-recSlots }()
		return fetchRecs(ctx, userID)
	default:
		return nil // full: show the page without recommendations
	}
}`),
      'Now a slow vendor costs at most 20 goroutines and an empty sidebar. Checkout never notices.',
    ),
    pitfalls: [
      'Hidden shared dependencies: DNS, the auth service, a config store, one database everyone uses.',
      'Isolation has a cost; split where failures really couple, not everywhere.',
      'A canary that is too small or too short to see the problem.',
    ],
    see: [{ story: 'think-failure-modes', step: 4 }, { story: 'timeouts-retries', step: 9 }, { story: 'cicd-deployments', step: 6 }, { story: 'redundancy-failover', step: 6 }, { story: 'authorization', step: 7 }],
    lessons: ['b7-res-bulkheads-degradation', 'b6-delivery-strategies', 'b7-res-redundancy-failover'],
  },
  {
    id: 'assume-it-happens-twice',
    name: 'Assume it happens twice',
    oneLine: 'Requests and messages get retried, duplicated and reordered. Make doing it twice safe.',
    group: 'failure',
    idea: md(
      'A client sends a payment request. The server charges the card, then the response is lost on the way back. The client times out and retries. Did the charge happen? The client cannot know, so it **must** be safe to send again.',
      'In distributed systems, duplicates are normal: retries after timeouts, at-least-once message delivery, webhook redelivery, a user double-clicking. Networks do not give you exactly-once delivery; you get *effectively once* by combining at-least-once delivery with **idempotent** processing, where repeating an operation has the same effect as doing it once.',
    ),
    whenToUse: [
      'Any API that moves money, creates orders or sends messages.',
      'Queue consumers and webhook handlers.',
      'Adding retries anywhere.',
    ],
    howTo: [
      'For each operation, ask what happens if it runs twice, or the second copy arrives first.',
      'Give it an idempotency key: a natural one (order id) or one the client supplies.',
      'Record the key atomically with the effect: same transaction, enforced by a unique constraint.',
      'On a repeat, return the stored result instead of doing the work again.',
      'Prefer absolute updates ("set status to paid") over relative ones ("add 10 to balance").',
    ],
    example: md(
      'The client sends an `Idempotency-Key` header. The handler lets the database decide who is first:',
      go(`res, err := tx.ExecContext(ctx,
	\`INSERT INTO payments (idem_key, order_id, amount)
	 VALUES ($1, $2, $3) ON CONFLICT (idem_key) DO NOTHING\`,
	key, orderID, amount)
if err != nil {
	return err
}
if n, _ := res.RowsAffected(); n == 0 {
	return replayStoredResult(ctx, tx, key) // a retry: same answer, no new charge
}`),
      'Two identical requests racing each other cannot both insert: the unique index on `idem_key` lets exactly one through.',
    ),
    pitfalls: [
      'Check-then-act: `SELECT` to see if it exists, then `INSERT`. Two requests both see "not there".',
      'Side effects outside the transaction (sending an email) still happen twice; use an outbox.',
      'Keys that expire before the client stops retrying.',
    ],
    see: [{ story: 'think-failure-modes', step: 7 }, { story: 'timeouts-retries', step: 7 }, { story: 'sagas', step: 8 }, { story: 'message-queues', step: 5 }, { story: 'design-chat', step: 8 }],
    lessons: ['b4-dist-sagas-idempotency', 'b2-api-pagination-idempotency', 'b4-msg-inbox-dedup'],
  },
  {
    id: 'clocks-lie',
    name: 'Clocks lie',
    oneLine: 'Machines disagree about the time and clocks jump. Never let correctness depend on comparing them.',
    group: 'failure',
    idea: md(
      'Every machine\'s wall clock drifts, and time synchronisation corrects it in steps, sometimes backwards. Virtual machines pause; garbage collectors pause. Two servers can disagree by milliseconds or seconds, so "the event with the later timestamp happened later" is not safe across machines.',
      'Use the right tool for each job: a **monotonic clock** for measuring durations (Go\'s `time.Now` carries a monotonic reading that `time.Since` and `Sub` use), **version numbers or sequence numbers** from one authority for ordering, and **fencing tokens** for leases and locks. Keep wall-clock time for display and logs, stored in UTC.',
    ),
    whenToUse: [
      'Ordering events or resolving conflicts between writers.',
      'Leases, locks, TTLs and token expiry.',
      'Measuring durations and timeouts.',
      'Generating IDs that embed time.',
    ],
    howTo: [
      'Ask: does correctness depend on comparing timestamps from two machines?',
      'If yes, replace the timestamp with a version, a sequence from one authority, or a margin for clock uncertainty.',
      'Measure durations with `time.Since`, never by subtracting parsed wall-clock times.',
      'Store and transmit times in UTC with an explicit format.',
      'Test time-dependent code with a fake clock or Go\'s `testing/synctest` instead of real sleeps.',
    ],
    example: md(
      'Two instances resolve profile edits with "last write wins" using their own `updated_at`. One instance runs 3 s behind, so a newer edit loses to an older one. A version column makes the database the single authority:',
      go(`res, err := db.ExecContext(ctx,
	\`UPDATE profiles SET bio = $1, version = version + 1
	 WHERE id = $2 AND version = $3\`,
	bio, id, expectedVersion)
if err != nil {
	return err
}
if n, _ := res.RowsAffected(); n == 0 {
	return ErrConflict // someone else changed it first: reload and retry
}`),
    ),
    pitfalls: [
      'Comparing `time.Time` values with `==`, which also compares location and monotonic reading; use `Equal`.',
      'A process pause longer than a lease: it wakes up believing it still holds the lock (use fencing tokens).',
      'Serialising a time drops the monotonic reading; durations across processes use wall time again.',
    ],
    see: [{ story: 'unique-ids', step: 8 }, { story: 'consensus-leaders', step: 7 }, { story: 'consensus-leaders', step: 8 }],
    lessons: ['b4-fund-time-clocks', 'l3-time-basics', 'b4-coord-distributed-locks'],
  },
  {
    id: 'think-like-an-attacker',
    name: 'Think like an attacker',
    oneLine: 'Every input, boundary and credential is a way in. Ask how you would abuse it.',
    group: 'failure',
    idea: md(
      'Builders ask "how should this work?". Attackers ask "what happens if I send something you did not expect?". Threat modeling makes the second question routine. Adam Shostack frames it as four questions: *what are we working on, what can go wrong, what are we going to do about it, and did we do a good job?*',
      'Microsoft\'s **STRIDE** list is a handy checklist for "what can go wrong": **S**poofing identity, **T**ampering with data, **R**epudiation (denying an action), **I**nformation disclosure, **D**enial of service, **E**levation of privilege. Walk it at every trust boundary: where data crosses from the internet, from another team, or from a user.',
    ),
    whenToUse: [
      'Adding an endpoint, a file upload or a webhook.',
      'Changing authentication or authorisation.',
      'Integrating a third-party service or library.',
    ],
    howTo: [
      'Draw the data flow and mark the trust boundaries.',
      'At each boundary, walk STRIDE and write down plausible attacks.',
      'Treat every client as hostile: validate input, and authorise every object, not just the login.',
      'Put limits everywhere: body size, rate, timeouts, page size.',
      'Log security-relevant events and give each credential the least privilege it needs.',
    ],
    example: md(
      '`GET /invoices/{id}` checks the caller is logged in, but not that the invoice is theirs. Change the number in the URL and you read someone else\'s invoice. This *broken object level authorisation* tops the OWASP API Security Top 10. The fix lives in the query:',
      go(`row := db.QueryRowContext(ctx,
	\`SELECT id, total FROM invoices WHERE id = $1 AND account_id = $2\`,
	invoiceID, accountFrom(ctx))`),
      'The same review adds `http.MaxBytesReader` to cap request bodies and sets `ReadHeaderTimeout` on the `http.Server` so slow clients cannot hold connections open forever.',
    ),
    pitfalls: [
      'Leaving security to a final review step instead of design time.',
      'Trusting the internal network: "it is behind the firewall" is not authorisation.',
      'Inventing your own cryptography or token format.',
    ],
    see: [{ story: 'authorization', step: 0 }, { story: 'authentication', step: 2 }, { story: 'encryption-secrets', step: 7 }],
    lessons: ['b7-sec-threat-modeling', 'b7-sec-owasp-api', 'l7-security-web'],
  },

  // ---- Decisions ----------------------------------------------------------------
  {
    id: 'name-the-tradeoff',
    name: 'Name what you give up',
    oneLine: 'Every option buys something and pays with something else. Say both before you choose.',
    group: 'decisions',
    idea: md(
      'There are no free design choices. A cache buys latency and pays with staleness and a new failure mode. Microservices buy independent deploys and pay with network calls and operational load. Strong consistency buys simplicity for readers and pays with latency and availability during partitions.',
      'A useful sentence to force clarity: *"We choose X. It gives us A. It costs us B. That is acceptable because C."* If you cannot fill in B, you do not understand the option yet. If you cannot fill in C, you have not tied the choice to a requirement.',
    ),
    whenToUse: [
      'Any design decision with more than one reasonable option.',
      'Reviewing a proposal that lists only benefits.',
      'Settling a "best practice" argument.',
    ],
    howTo: [
      'State the requirement and constraints with numbers.',
      'List two to four real options, including "do nothing".',
      'For each, write what it buys and what it costs: latency, consistency, money, operations, team skill, failure modes.',
      'Choose against the requirement, not in the abstract.',
      'Write the decision down with the trigger that would make you revisit it.',
    ],
    example: md(
      'A signup handler sends a welcome email. **Synchronous**: simple, and the user knows if it failed, but signup latency now depends on the email provider and signup fails when the provider is down. **Asynchronous** through a jobs table and a worker goroutine: signup stays fast and available, but you now run a worker, handle retries and accept the email arriving a few seconds later.',
      'Filled in: "We send asynchronously. It keeps signup working when the provider is down. It costs a worker and delayed emails. Acceptable because signup availability matters more than email speed."',
    ),
    pitfalls: [
      'Listing only the pros of the option you already like.',
      'False dichotomies: there are often more than two options.',
      'Deciding by popularity ("big company X does it") instead of by your requirements.',
    ],
    see: [{ story: 'think-tradeoffs', step: 3 }, { story: 'think-tradeoffs', step: 9 }, { story: 'sql-vs-nosql', step: 5 }, { story: 'hld-lld', step: 3 }, { story: 'cap-consistency', step: 5 }],
    lessons: ['b2-found-quality-attributes', 'b2-doc-adrs', 'b8-critique-design-review'],
  },
  {
    id: 'invariants-first',
    name: 'Name the invariant',
    oneLine: 'Write down what must always be true, then decide exactly where each rule is enforced.',
    group: 'decisions',
    idea: md(
      'An **invariant** is a statement that must hold at every moment: a seat is sold at most once; a balance never goes below zero; an order\'s total equals the sum of its lines. Invariants are the part of a design you cannot trade away.',
      'Name them first, then for each ask: what data does it span, and what is the narrowest place that sees all of that data atomically? A type, a struct\'s methods, a database constraint, a transaction, a single owner goroutine. Anything that is *not* an invariant can be relaxed: cached, eventually consistent, retried later.',
    ),
    whenToUse: [
      'Modelling data and business rules.',
      'Writing concurrent code that updates shared state.',
      'Splitting a system across services or databases.',
    ],
    howTo: [
      'Write each invariant as one plain sentence.',
      'Find which data it spans: one row, one aggregate, several services.',
      'Enforce it at the narrowest atomic place: type, methods, constraint, transaction, single owner.',
      'Test it under concurrency (`-race`, parallel tests, fuzzing).',
      'Relax everything that is not an invariant.',
    ],
    example: md(
      '"A seat is sold at most once." Checking in Go first (`SELECT` then `INSERT`) races: two buyers both see the seat as free. A unique index on `(event_id, seat)` makes the database enforce it:',
      go(`_, err := db.ExecContext(ctx,
	\`INSERT INTO tickets (event_id, seat, buyer) VALUES ($1, $2, $3)\`,
	eventID, seat, buyerID)
var pgErr *pgconn.PgError
if errors.As(err, &pgErr) && pgErr.Code == "23505" { // unique_violation
	return ErrSeatTaken
}`),
      'The example uses the pgx driver\'s `pgconn.PgError`; `23505` is the standard SQLSTATE code for a unique violation. Whatever the driver, the point is the same: the rule lives where all competing writers meet.',
    ),
    pitfalls: [
      'Enforcing a rule in application code across several instances, where requests race.',
      'An invariant spanning services cannot be atomic; it needs a saga with compensations, or a redesign.',
      'Calling everything an invariant. Separate "must" from "nice".',
    ],
    see: [{ story: 'think-tradeoffs', step: 2 }, { story: 'transactions-isolation', step: 1 }, { story: 'transactions-isolation', step: 7 }, { story: 'hld-lld', step: 8 }, { story: 'sagas', step: 0 }],
    lessons: ['b3-db-transactions-isolation', 'b2-ddd-aggregates', 'l5-transactions'],
  },
  {
    id: 'coordination-is-expensive',
    name: 'Coordination is expensive',
    oneLine: 'Every time two parts must agree or wait for each other, you pay in latency, throughput and availability.',
    group: 'decisions',
    idea: md(
      'Locks, consensus, distributed transactions, synchronous calls, a hot row everyone updates: all are coordination, and coordination does not scale. *Amdahl\'s law* says the serial part of a job limits speed-up no matter how many workers you add. Neil Gunther\'s *Universal Scalability Law* adds a sharper point: the cost of keeping parts in agreement can make throughput **fall** as you add nodes.',
      'The way out is to need less agreement: partition data so each key has one owner, use operations that commute or are idempotent, prefer asynchronous messages, and keep the remaining critical sections tiny.',
    ),
    whenToUse: [
      'Scaling writes or adding workers that seem not to help.',
      'Choosing between a mutex, atomics, channels or sharding.',
      'Designing cross-service workflows and choosing consistency levels.',
    ],
    howTo: [
      'Find every point where two things must agree or wait for each other.',
      'Ask whether it protects a real invariant. If not, remove it.',
      'If it does, shrink it: partition by key, single writer, shorter critical section.',
      'Measure contention: Go\'s mutex and block profiles, database lock waits.',
    ],
    example: md(
      'Sixty-four goroutines bump one page-view counter behind a `sync.Mutex`; the mutex profile shows them queuing. Page views do not need a single agreed value at every instant, so split the counter and sum when read:',
      go(`type Counter struct {
	shards [64]struct {
		n atomic.Int64
		_ [56]byte // keep shards on separate cache lines
	}
}

func (c *Counter) Add(worker int) { c.shards[worker%64].n.Add(1) }

func (c *Counter) Total() (sum int64) {
	for i := range c.shards {
		sum += c.shards[i].n.Load()
	}
	return sum
}`),
      'The same move at system scale: instead of one Redis lock around every order, partition orders by customer so each worker owns its customers and never waits for another.',
    ),
    pitfalls: [
      'Removing coordination that was protecting an invariant.',
      'Pushing eventual consistency onto users without designing what they see.',
      'Hidden coordination: one counter row, one global sequence, one leader everyone calls.',
    ],
    see: [{ story: 'consensus-leaders', step: 2 }, { story: 'cap-consistency', step: 6 }, { story: 'go-goroutines-under-load', step: 9 }, { story: 'sagas', step: 2 }],
    lessons: ['l6-concurrency-contention', 'b4-consensus-coordination', 'b4-dtx-two-phase-commit'],
  },
  {
    id: 'simplest-thing-then-evolve',
    name: 'Simplest thing, then evolve on signals',
    oneLine: 'Build the simplest design that meets today\'s needs with headroom, and name the signal for the next step.',
    group: 'decisions',
    idea: md(
      'John Gall observed that complex systems that work evolved from simple systems that worked; complex systems designed from scratch tend not to. Most products start well with one Go binary and one Postgres. Microservices, queues and sharding solve real problems, but problems you may not have yet, at a cost you pay every day.',
      'The discipline is not "never add complexity". It is: add it **when a measured signal says so**, and decide the signal in advance. "We add read replicas when primary CPU stays above 70% at peak" is a plan. "We might need to scale" is not.',
    ),
    whenToUse: [
      'Starting a new service or product.',
      'Tempted by a new technology "for scale".',
      'Reviewing a design that looks heavier than the problem.',
    ],
    howTo: [
      'Write the requirement and the expected scale for the next 12–18 months.',
      'Pick the simplest design that fits with 2–5× headroom.',
      'List the pains you expect later and the metric that shows each one arriving.',
      'Keep seams (packages, interfaces, clear data ownership) so each later step is cheap.',
      'Review the signals regularly; evolve one step at a time.',
    ],
    example: md(
      'Start: one Go binary with packages `internal/orders` and `internal/billing`, one Postgres, background jobs in a table polled by a worker goroutine using `SELECT ... FOR UPDATE SKIP LOCKED`. One deploy, one database to back up.',
      'Signals written in the README: "split billing into its own service when its deploys block orders more than twice a month"; "move jobs to a queue when job latency p99 exceeds 30 s or more than one consumer needs the same events". Each step happens only when its signal fires.',
    ),
    pitfalls: [
      '"Simple" mistaken for "no design": you still need clear boundaries.',
      'Ignoring one-way doors: a public API or data model deserves care on day one.',
      'Signals nobody watches: give each one an owner and a dashboard.',
    ],
    see: [{ story: 'think-tradeoffs', step: 8 }, { story: 'monolith-microservices', step: 2 }, { story: 'scale-up-out', step: 2 }, { story: 'hld-lld', step: 2 }],
    lessons: ['b2-arch-monolith-microservices', 'l7-microservices-when', 'b2-evo-fitness-functions'],
  },
  {
    id: 'reversible-decisions',
    name: 'One-way and two-way doors',
    oneLine: 'Spend analysis on decisions that are hard to undo; make the easy-to-undo ones quickly.',
    group: 'decisions',
    idea: md(
      'Jeff Bezos, in Amazon\'s 2015 shareholder letter, split decisions into two types. **One-way doors** are hard or impossible to reverse: they deserve slow, careful thought. **Two-way doors** can be walked back through cheaply: make them fast, watch what happens, and reverse if needed.',
      'Most engineering decisions are two-way doors treated like one-way doors, which wastes time. A few are one-way doors treated casually, which is how teams end up stuck. A good engineer also asks how to **turn a one-way door into a two-way one**: feature flags, an adapter behind an interface, dual writes, a canary.',
    ),
    whenToUse: [
      'Deciding how much analysis a decision deserves.',
      'Choosing vendors, data formats, public APIs and IDs.',
      'Planning a migration or a launch.',
    ],
    howTo: [
      'Ask: what would undoing this cost in six months? Think data migrations, public contracts, lock-in, leaked data.',
      'If cheap, decide quickly, note a review date, and move on.',
      'If expensive, prototype, get a review, and write an ADR.',
      'Look for a way to make it reversible: a flag, an abstraction boundary, dual writes, a gradual rollout.',
    ],
    example: md(
      '**Two-way door**: which HTTP router a Go service uses. Handlers are plain `http.Handler`s, so switching is a day of work. Decide in ten minutes.',
      '**One-way door**: the ID format in public URLs, the primary key type of a billion-row table, deleting customer data. Spend the week. And make deletes reversible for a while: soft-delete first, purge after 30 days.',
    ),
    pitfalls: [
      'Treating everything as one-way: analysis paralysis.',
      'Treating a one-way door as two-way: "we will just migrate later".',
      'Reversibility decays: a flag left in place for a year is no longer cheap to remove.',
    ],
    see: [{ story: 'think-tradeoffs', step: 8 }, { story: 'cicd-deployments', step: 8 }, { story: 'unique-ids', step: 9 }],
    lessons: ['b2-doc-adrs', 'b6-delivery-strategies', 'b3-schema-migrations'],
  },
  {
    id: 'short-feedback-loops',
    name: 'Shorten the feedback loop',
    oneLine: 'How fast you learn whether something works sets how fast you improve. Make every loop shorter.',
    group: 'decisions',
    idea: md(
      'Every piece of work has a feedback loop: the compiler answers in seconds, unit tests in seconds to minutes, CI in minutes, a canary in an hour, users in days. You learn at the speed of your slowest **necessary** loop, and you take bigger risks when feedback is slow.',
      'So move checks earlier ("shift left") and make each loop faster. The DORA research on software delivery tracks this as lead time for changes, deployment frequency, change failure rate and time to restore service; teams that release small changes often tend to do well on all four.',
    ),
    whenToUse: [
      'Setting up a new project or CI pipeline.',
      'Debugging takes too long per attempt.',
      'Releases feel risky and are therefore rare.',
    ],
    howTo: [
      'List the loops you use and time each one.',
      'Shorten the most frequent loop first: fast tests, `go test -run`, a quick local environment.',
      'Move checks left: types, `go vet`, linters, the race detector, contract tests in CI.',
      'Release small and often behind canaries with automatic rollback.',
      'Make production observable so the last loop takes minutes, not days.',
    ],
    example: md(
      'A Go service\'s CI takes 25 minutes because each package starts its own Postgres container. One container per run, `t.Parallel()` in table tests and caching the module download bring it to 6 minutes, so developers stop batching changes. Adding `go test -race` to CI catches a data race before release.',
      'In production, a new version goes to 5% of traffic for 15 minutes and rolls back automatically if the error rate crosses the SLO threshold. A bad deploy now costs minutes for a few users instead of an evening for everyone.',
    ),
    pitfalls: [
      'Fast but meaningless feedback: tests with mocks that can never fail.',
      'Flaky tests teach people to ignore red; fix or delete them.',
      'Big-batch releases undo all the benefit: one deploy, fifty changes, which one broke it?',
    ],
    see: [{ story: 'testing', step: 1 }, { story: 'testing', step: 8 }, { story: 'cicd-deployments', step: 1 }, { story: 'cicd-deployments', step: 9 }],
    lessons: ['l3-testing-basics', 'b6-delivery-cicd', 'l7-cicd-pipeline'],
  },

  // ---- Go -----------------------------------------------------------------------
  {
    id: 'run-it-in-your-head',
    name: 'Run the code in your head',
    oneLine: 'Execute the code mentally: track each goroutine, each value and each exit path.',
    group: 'go',
    idea: md(
      'Before you run a program, run it in your head with concrete inputs. Keep a small table of variable values. At every `go` statement, start a new column for that goroutine. At every channel operation or lock, ask: **who is blocked right now, and who will wake them?** At every return, panic or cancellation, ask whether every resource is released and every goroutine can finish.',
      'This is slow at first and fast with practice. It is the skill behind good code review and behind spotting leaks and deadlocks before they reach production. Then run it, with `-race`, and compare the result with your prediction.',
    ),
    whenToUse: [
      'Reviewing concurrent code.',
      'A program hangs, leaks goroutines or prints something unexpected.',
      'Learning a new API or language feature.',
    ],
    howTo: [
      'Pick concrete inputs, including an error case.',
      'Step line by line, writing down variable values.',
      'At each `go`, add a column for the new goroutine.',
      'At each channel operation or lock, note who blocks and who can unblock them.',
      'Check every exit path, then run with `-race` and compare with your prediction.',
    ],
    example: md(
      'Run this with five URLs where the second one fails:',
      go(`func firstError(urls []string) error {
	errs := make(chan error)
	for _, u := range urls {
		go func() { errs <- fetch(u) }()
	}
	for range urls {
		if err := <-errs; err != nil {
			return err
		}
	}
	return nil
}`),
      'Columns: main plus five goroutines. Main receives one or two values, sees the error, returns. The remaining goroutines try to send on an unbuffered channel that nobody will ever read again: they block **forever**, a goroutine leak on every call. Fix: `make(chan error, len(urls))`, or `errgroup.WithContext` so the others are cancelled. (Since Go 1.22 each loop iteration gets its own `u`, so capturing it is fine.)',
    ),
    pitfalls: [
      'Assuming an order between goroutines that the memory model does not promise.',
      'Forgetting that copying a slice or map header still shares the underlying data.',
      'Carrying old mental models, such as the pre-Go 1.22 loop variable behaviour.',
    ],
    see: [{ story: 'go-request-lifecycle', step: 2 }, { story: 'go-channels-backpressure', step: 8 }],
    lessons: ['l1-first-execution', 'l4-goroutine-leaks', 'l6-memory-model-happens-before'],
  },
  {
    id: 'one-owner-per-resource',
    name: 'Every resource has one owner',
    oneLine: 'Whoever starts a goroutine, opens a file or creates a channel is responsible for ending it.',
    group: 'go',
    idea: md(
      'Goroutines, channels, connections, files, rows, timers and locks all have lifecycles. Each should have **exactly one owner**, the code responsible for ending it. When ownership is clear, cleanup is obvious: whoever starts a goroutine knows how it stops; only the sender closes a channel; whoever opens something closes it, usually with `defer` on the next line.',
      'When ownership is unclear you get the classic Go bugs: goroutine leaks, "send on closed channel" panics, double closes, connections that never return to the pool.',
    ),
    whenToUse: [
      'Starting any goroutine.',
      'Designing a function that returns something the caller must close.',
      'Reviewing code with channels, rows, files or timers.',
    ],
    howTo: [
      'For each resource, ask who creates it, who ends it and how the end is signalled.',
      'Put cleanup right after creation: `defer rows.Close()`, `defer cancel()`, `defer f.Close()`.',
      'Give every goroutine a way to stop (a context) and make its starter wait for it (`WaitGroup`, `errgroup`).',
      'Let only the sender close a channel, exactly once.',
      'Document transfers of ownership: "the caller must call Close".',
    ],
    example: md(
      'Forgetting to close rows keeps the connection checked out of the pool. Under load the pool empties and every request waits:',
      go(`rows, err := db.QueryContext(ctx, \`SELECT id, total FROM orders WHERE user_id = $1\`, userID)
if err != nil {
	return nil, err
}
defer rows.Close() // this function owns rows; the connection goes back on return

var out []Order
for rows.Next() {
	var o Order
	if err := rows.Scan(&o.ID, &o.Total); err != nil {
		return nil, err
	}
	out = append(out, o)
}
return out, rows.Err()`),
    ),
    pitfalls: [
      'Closing a channel from the receiving side, so a sender panics.',
      'Fire-and-forget goroutines in handlers that outlive the request and its context.',
      'Sharing one `*sql.Tx` across goroutines; a transaction belongs to one flow of control.',
    ],
    see: [{ story: 'go-graceful-shutdown', step: 7 }, { story: 'go-channels-backpressure', step: 8 }],
    lessons: ['l4-channels-ownership', 'l4-goroutine-leaks', 'l5-database-sql-pitfalls'],
  },
  {
    id: 'share-by-communicating',
    name: 'Share memory by communicating',
    oneLine: 'Hand data from goroutine to goroutine instead of letting many touch it; use a mutex when that is simpler.',
    group: 'go',
    idea: md(
      'A Go proverb: *"Do not communicate by sharing memory; instead, share memory by communicating."* Send a value over a channel and you hand over the right to touch it. Only one goroutine works on it at a time, so there is nothing to lock.',
      'It is a guideline, not a law. The Go team\'s own advice is to use whichever is simpler: **channels** for passing ownership and coordinating work (pipelines, worker pools, signals), a **mutex** or atomics for guarding a piece of shared state (a cache, a counter). The bug to avoid is the same either way: two goroutines touching the same memory with no synchronisation.',
    ),
    whenToUse: [
      'Designing a pipeline or worker pool.',
      'Choosing between a channel and a mutex.',
      'Fixing a data race.',
    ],
    howTo: [
      'Name the shared data.',
      'If it is handed from producer to consumer, pass it through a channel.',
      'If many goroutines read and update it in place, guard it with a mutex or use atomics.',
      'Keep critical sections tiny; never hold a lock during I/O or a channel send.',
      'Verify with the race detector.',
    ],
    example: md(
      'Both tools in one program: a pipeline stage owns each order while it holds it, and a cache is guarded by a lock:',
      go(`func enrich(in <-chan Order, out chan<- Order) {
	for o := range in {
		o.Tax = taxFor(o) // only this goroutine touches o now
		out <- o
	}
	close(out)
}

type PriceCache struct {
	mu sync.RWMutex
	m  map[string]int64
}

func (c *PriceCache) Get(sku string) (int64, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	p, ok := c.m[sku]
	return p, ok
}`),
    ),
    pitfalls: [
      'Sending a pointer and then still modifying what it points to: the memory is shared again.',
      'Building a lock out of channels when a `sync.Mutex` would be clearer.',
      'One "owner goroutine" for hot state can itself become the bottleneck.',
    ],
    see: [{ story: 'go-channels-backpressure', step: 2 }, { story: 'go-goroutines-under-load', step: 9 }],
    lessons: ['l4-csp-philosophy', 'l4-mutex', 'l4-pipelines'],
  },
  {
    id: 'errors-are-values',
    name: 'Errors are values',
    oneLine: 'An error is ordinary data: add context, classify it, and decide what to do at the right layer.',
    group: 'go',
    idea: md(
      'In Go an error is just a value returned like any other, the theme of Rob Pike\'s post *Errors are values*. That means you can program with errors: wrap them with context using `%w`, inspect them with `errors.Is` and `errors.As`, classify them (not found? retryable? the caller\'s fault?) and translate them at boundaries.',
      'Each `if err != nil` is a small decision: **handle** it here, **annotate and return** it, or **translate** it at a boundary (database error → domain error → HTTP status). Handle each error once: log it or return it, not both.',
    ),
    whenToUse: [
      'Writing any function that can fail.',
      'Designing a package\'s error API.',
      'Mapping failures to HTTP status codes or retry decisions.',
    ],
    howTo: [
      'At each error, ask: can I handle this meaningfully here?',
      'If not, add what you were doing and return: `fmt.Errorf("load order %d: %w", id, err)`.',
      'Export sentinel errors or error types only for conditions callers must tell apart.',
      'Translate at boundaries: storage → domain → transport.',
      'Log once, at the top, with request context; never drop an error silently.',
    ],
    example: md(
      'The repository wraps; the handler classifies:',
      go(`order, err := store.Get(ctx, id)
switch {
case err == nil:
	writeJSON(w, http.StatusOK, order)
case errors.Is(err, orders.ErrNotFound):
	http.Error(w, "no such order", http.StatusNotFound)
case errors.Is(err, context.DeadlineExceeded):
	http.Error(w, "timed out", http.StatusGatewayTimeout)
default:
	slog.ErrorContext(ctx, "get order", "id", id, "err", err)
	http.Error(w, "internal error", http.StatusInternalServerError)
}`),
      'Each layer adds one piece of context, so the final log line reads like a stack of reasons: `get order: load order 42: query orders: connection refused`.',
    ),
    pitfalls: [
      'Matching on error message strings, which breaks when wording changes.',
      'Wrapping with `%w` makes the inner error part of your API; wrap a driver error only if callers may depend on it.',
      'Logging and returning the same error, so one failure produces five log lines.',
    ],
    see: [{ story: 'timeouts-retries', step: 2 }, { story: 'go-context-deadlines', step: 1 }],
    lessons: ['l2-errors', 'l2-errors-wrapping', 'l2-errors-is-as'],
  },
  {
    id: 'small-interfaces',
    name: 'Small interfaces, concrete types',
    oneLine: 'Accept small interfaces defined where they are used; return concrete types.',
    group: 'go',
    idea: md(
      'Another Go proverb: *"The bigger the interface, the weaker the abstraction."* `io.Reader` has one method and works with files, sockets, buffers, gzip streams and HTTP bodies. In Go, a type satisfies an interface just by having the methods, so the **consumer** can define exactly the interface it needs, after the fact.',
      'The resulting habit: write concrete types first; return concrete types from constructors; when a consumer needs to vary an implementation (for tests, or to swap a backend), declare a small interface **in the consumer\'s package** with only the methods it calls.',
    ),
    whenToUse: [
      'Designing a package\'s API.',
      'Making code testable without a mocking framework.',
      'Decoupling business logic from infrastructure.',
    ],
    howTo: [
      'Start with concrete types and functions.',
      'When a consumer needs substitution, define an interface next to the consumer.',
      'Include only the methods that consumer actually calls.',
      'Return concrete structs from constructors so callers keep the full API.',
      'Compose small interfaces (`io.ReadWriter`) instead of growing big ones.',
    ],
    example: md(
      'The signup package needs one method from a large email client, so it says exactly that:',
      go(`package signup

type sender interface {
	Send(ctx context.Context, to, body string) error
}

type Service struct {
	mail sender
}

func New(mail sender) *Service { return &Service{mail: mail} }`),
      'Production passes the real email client; tests pass a ten-line fake that records messages. The email client never had to know `signup` exists.',
    ),
    pitfalls: [
      'Declaring a big interface next to its only implementation "for testability".',
      'Returning interfaces from constructors, which hides capabilities and makes adding methods a breaking change.',
      'An interface holding a nil pointer is not itself nil; return a literal `nil` for "no error".',
    ],
    see: [{ story: 'hld-lld', step: 9 }, { story: 'testing', step: 2 }],
    lessons: ['l2-interface-design', 'l7-dependency-inversion', 'l3-fakes-mocks'],
  },
  {
    id: 'zero-value-useful',
    name: 'Make the zero value useful',
    oneLine: 'Design types so `var x T` is ready to use, and know the zero values that are traps.',
    group: 'go',
    idea: md(
      'Every Go variable starts at its type\'s zero value. The proverb *"Make the zero value useful"* asks you to design types so that zero is a working default: `sync.Mutex`, `sync.WaitGroup`, `bytes.Buffer` and `strings.Builder` all work with no constructor. Fewer constructors mean fewer forgotten initialisations and simpler embedding.',
      'The flip side is knowing the zero values that are **not** safe: writing to a nil map panics, a nil channel blocks forever, and a zero `http.Client` has no timeout at all.',
    ),
    whenToUse: [
      'Designing a struct others will declare or embed.',
      'Reading an unfamiliar type: what does its zero value do?',
      'Reviewing configuration defaults.',
    ],
    howTo: [
      'Ask what `var x T` does, and whether it is safe.',
      'Let zero fields mean "use the default" (0 → default timeout, "" → default name).',
      'Initialise internal maps lazily inside methods.',
      'If zero cannot be made safe, unexport the fields and provide a `New` function.',
      'Document the zero value\'s behaviour in the type\'s comment.',
    ],
    example: md(
      'A counter that works as `var c Counter`, and a zero value that looks fine but is a production trap:',
      go(`type Counter struct {
	mu sync.Mutex
	m  map[string]int
}

func (c *Counter) Inc(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.m == nil {
		c.m = make(map[string]int) // lazy: the zero Counter is ready
	}
	c.m[key]++
}

// http.Client{} has Timeout 0, which means no timeout. Set one.
var client = &http.Client{Timeout: 5 * time.Second}`),
    ),
    pitfalls: [
      'Copying a struct that contains a `sync.Mutex` after first use; `go vet` reports this.',
      'Zero meaning both "not set" and "explicitly zero"; use a pointer or an option when the difference matters.',
      'Zero timeouts that mean "wait forever".',
    ],
    see: [{ story: 'go-context-deadlines', step: 1 }, { story: 'think-failure-modes', step: 2 }],
    lessons: ['l1-vars-zero-values', 'l2-structs-constructors', 'l4-mutex'],
  },

  // ---- Learning -----------------------------------------------------------------
  {
    id: 'predict-then-check',
    name: 'Predict, then check',
    oneLine: 'Commit to a prediction before you look. The surprise is where the learning is.',
    group: 'learning',
    idea: md(
      'Before running code, opening a dashboard or reading the next step, say what you expect, as concretely as you can. Then check. When you are right, your model is confirmed. When you are wrong, you have found exactly the belief that needs fixing. Learning research consistently finds that actively retrieving and testing what you know beats re-reading it.',
      'It is also the scientific method applied to debugging and performance work: a hypothesis, an experiment that could prove it wrong, a result.',
    ),
    whenToUse: [
      'Every "Predict first" prompt in the stories.',
      'Before running a program or a test.',
      'Before a load test or a deploy: what will p99 do?',
      'Debugging: what should this variable be at this line?',
    ],
    howTo: [
      'State a concrete prediction: a number, an output, a behaviour.',
      'Say why: which part of your model produces it?',
      'Run it or look.',
      'If you were wrong, find the belief that was wrong and fix it, not just the answer.',
      'Keep a short list of surprises; they are your best study notes.',
    ],
    example: md(
      'Before adding the missing index from "Find the bottleneck", you write: "Pool wait drops to near zero and checkout p99 falls below 200 ms." Result: pool wait vanishes, but p99 only falls to 400 ms. The surprise sends you to the trace, which shows a second, smaller constraint: the payment provider.',
      'For Go itself: before running a program with `defer` inside a loop, write the output you expect. If the order surprises you, you just learned that defers run when the function returns, last in, first out.',
    ),
    pitfalls: [
      'Vague predictions ("it will be faster") that cannot be wrong.',
      'Peeking first and then feeling you knew it all along (hindsight bias).',
      'Predicting without a reason, which teaches nothing when you are wrong.',
    ],
    see: [{ story: 'think-bottleneck', step: 1 }, { story: 'think-bottleneck', step: 7 }, { story: 'latency-throughput', step: 2 }],
    lessons: ['l1-first-execution', 'l7-load-testing-method', 'l6-optimization-workflow'],
  },
  {
    id: 'change-one-thing',
    name: 'Change one thing',
    oneLine: 'Experiment with one variable at a time, measured the same way, or you cannot tell what worked.',
    group: 'learning',
    idea: md(
      'If you change the pool size, the GC setting and a query at once and latency improves, which one helped? Maybe one helped and another hurt. **Change one thing, measure, record, repeat.**',
      'When the search space is large, halve it instead of walking it: `git bisect` finds the commit that broke something in a handful of steps, and cutting a failing input in half repeatedly finds a minimal reproduction.',
    ),
    whenToUse: [
      'Debugging a regression or a flaky test.',
      'Performance and configuration tuning.',
      'Any experiment whose result you will act on.',
    ],
    howTo: [
      'Get a reliable reproduction and a baseline number.',
      'Write the hypothesis down.',
      'Change exactly one thing.',
      'Measure the same way, several runs, and compare with `benchstat` or percentiles.',
      'Keep or revert, write down what happened, and bisect when the space is large.',
    ],
    example: md(
      'p99 regressed after a release with 40 commits. A script runs a benchmark and exits non-zero if it is too slow; `git bisect run ./bench.sh` checks about six commits and lands on the one that switched a hot path to `json.MarshalIndent`.',
      'Later, tuning memory: first set `GOMEMLIMIT` alone and watch GC frequency and p99; only then try a different `GOGC`. Changing both at once would have hidden that the memory limit alone fixed it.',
    ),
    pitfalls: [
      'Mistaking noise for an effect: one run proves nothing.',
      'Some variables interact; once you know which ones matter, test them together deliberately.',
      'Changing the environment without noticing: a warm cache, a different machine, a quieter time of day.',
    ],
    see: [{ story: 'think-bottleneck', step: 7 }, { story: 'testing', step: 8 }],
    lessons: ['l3-benchmarks-compare', 'l7-debugging-live', 'l6-gc-tuning'],
  },
  {
    id: 'explain-it-simply',
    name: 'Explain it simply',
    oneLine: 'Explain the idea in plain words to a newcomer; where you stumble is what you do not understand yet.',
    group: 'learning',
    idea: md(
      'Often called the *Feynman technique*, after the physicist\'s habit of explaining ideas plainly: write an explanation of the concept as if for someone new to it, with no unexplained jargon and one concrete example. Wherever you stumble, hand-wave or reach for a term you cannot define, you have found a gap. Go back to the source, fill it, and explain again, shorter.',
      'Rubber-duck debugging and writing a design doc are the same tool: putting the reasoning into words forces every step into the open, and the broken step usually jumps out.',
    ),
    whenToUse: [
      'After finishing a lesson or story.',
      'Before a design review or an interview.',
      'Stuck on a bug: explain the code line by line, out loud.',
    ],
    howTo: [
      'Write five sentences that explain the idea without jargon, or define every term you use.',
      'Add one concrete example and one "what goes wrong if...".',
      'Mark the sentence you are least sure of.',
      'Check that sentence against the docs or the code, and fix it.',
      'Explain it again in fewer words, or to a colleague.',
    ],
    example: md(
      'Explaining `context.Context`: "A context carries a cancellation signal and an optional deadline down a chain of calls. When a client disconnects, `net/http` cancels that request\'s context. Every function that received it and passes it on, to `database/sql` or an outgoing HTTP request, stops early instead of finishing work nobody wants. It can also carry request-scoped values, used sparingly."',
      'The gap test: "who cancels it?" (whoever created it, via the `cancel` function, or the deadline); "what if a function ignores it?" (that function keeps running; cancellation is cooperative). If you could not answer those, that is the part to re-read.',
    ),
    pitfalls: [
      'Simple is not the same as wrong: analogies break at the edges, so say where.',
      'Explaining the vocabulary without the mechanism.',
      'Skipping the example; the example is what exposes the gaps.',
    ],
    see: [{ story: 'go-context-deadlines', step: 10 }, { story: 'think-tradeoffs', step: 9 }],
    lessons: ['b8-method-communicating', 'l3-context-basics', 'b2-doc-c4-diagrams'],
  },
]
