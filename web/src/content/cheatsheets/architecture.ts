import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'architecture',
  title: 'Architecture',
  blurb: 'How to cut a system into pieces, how the pieces find each other, how one business action spans several of them, how to crunch data in bulk or as it flows, and how to run processes that last for weeks.',
  sections: [
    {
      title: 'Monolith vs Microservices',
      story: 'monolith-microservices',
      cards: [
        {
          title: 'Which shape',
          blocks: [
            {
              kind: 'table',
              head: ['Shape', 'Choose when', 'Costs'],
              rows: [
                ['Monolith', 'One or two teams; product still changing fast', 'Shared release train as teams grow; one blast radius'],
                ['Modular monolith', 'Several teams; boundaries known but not proven', 'Needs discipline: modules talk only through their interfaces'],
                ['Microservices', 'Parts must deploy, scale or fail independently; teams own them end to end', 'Network calls, partial failure, data copies, ops tooling, on-call per service'],
              ],
            },
            { kind: 'tip', text: 'First question: **what hurts today?** Split for a reason you can name (release coupling, a part that scales differently, a different failure budget), not for fashion.' },
          ],
          see: [{ story: 'monolith-microservices', step: 0 }, { story: 'monolith-microservices', step: 1 }, { story: 'monolith-microservices', step: 10 }],
          lessons: ['b2-arch-monolith-microservices', 'l7-microservices-when'],
        },
        {
          title: 'Draw the lines first',
          blocks: [
            { kind: 'list', items: ['One package per business area (bounded context), with a small exported interface.', 'Each module owns its tables; no reaching into another module\'s schema.', 'Use `internal/` so the compiler blocks imports across boundaries.', 'Later, the same interface can be backed by an HTTP or gRPC client without touching callers.'] },
            {
              kind: 'code',
              code: `// courses/courses.go: the only door into the courses module.
package courses

type Course struct {
	ID, Title, Thumbnail string
}

type Service interface {
	Get(ctx context.Context, id string) (Course, error)
	List(ctx context.Context, ids []string) ([]Course, error)
}`,
              caption: 'Callers depend on the interface. Swapping in a remote client later is a wiring change in `main`.',
            },
          ],
          see: [{ story: 'monolith-microservices', step: 2 }],
          lessons: ['b2-ddd-bounded-contexts', 'l2-internal-packages', 'l7-microservices-boundaries'],
        },
        {
          title: 'Strangle, do not rewrite',
          blocks: [
            { kind: 'steps', items: ['Put a gateway or reverse proxy in front of the monolith.', 'Build the new service for one route; send that route to it.', 'Watch errors and latency; roll back by removing the route.', 'Repeat route by route. Delete dead code in the monolith as you go.'] },
            { kind: 'warn', text: 'Big-bang rewrites stall for months while the old system keeps changing. Move one slice at a time, with traffic proving each step.' },
          ],
          see: [{ story: 'monolith-microservices', step: 3 }],
          lessons: ['b2-evo-strangler-fig'],
        },
        {
          title: 'Data and screens',
          blocks: [
            { kind: 'list', items: ['**Each service owns its data.** Others ask through its API or listen to its events, never read its tables.', 'A page that joined three tables now needs three services: avoid N calls per row.', 'Fixes: batch endpoints (`List(ids)`), a composing gateway, or a **local read copy** kept fresh by events.', 'Make the event consumer an upsert so duplicate delivery is harmless.'] },
            { kind: 'table', head: ['Smell', 'Means'], rows: [['Services that must deploy together', 'A distributed monolith: worst of both'], ['Service reads another\'s tables', 'Hidden coupling; schema changes break neighbours'], ['Chatty call chains per request', 'Wrong boundaries, or missing read models']] },
          ],
          see: [{ story: 'monolith-microservices', step: 4 }, { story: 'monolith-microservices', step: 5 }, { story: 'monolith-microservices', step: 7 }, { story: 'monolith-microservices', step: 8 }, { story: 'monolith-microservices', step: 9 }],
          lessons: ['b2-found-coupling-cohesion', 'b2-comm-event-driven'],
        },
        {
          title: 'What the network adds',
          blocks: [
            { kind: 'list', items: ['A function call (nanoseconds) becomes a network call (around a millisecond) that can fail, time out or arrive twice.', 'Every call needs a timeout, retry policy, auth, tracing and metrics.', 'Conway\'s law: the system mirrors team communication. Shape teams and services together.'] },
          ],
          see: [{ story: 'monolith-microservices', step: 6 }, { story: 'monolith-microservices', step: 10 }],
          lessons: ['b4-fund-why-distributed', 'l7-distributed-failure'],
        },
      ],
    },
    {
      title: 'Service Discovery',
      story: 'service-discovery',
      cards: [
        {
          title: 'The registry',
          blocks: [
            { kind: 'steps', items: ['An instance starts and **registers** its name, address and port.', 'It renews a lease with a heartbeat (say every 5 s; the entry expires after 15 s).', 'Callers look up the name and get the live list.', 'On crash, the lease expires and the entry disappears; on shutdown, it deregisters first.'] },
            { kind: 'tip', text: 'Hard-coded addresses go stale the moment an autoscaler replaces a machine. Names, not IPs.' },
          ],
          see: [{ story: 'service-discovery', step: 0 }, { story: 'service-discovery', step: 1 }, { story: 'service-discovery', step: 2 }],
          lessons: ['b6-traffic-service-discovery', 'b4-coord-failure-detection'],
        },
        {
          title: 'Who picks the instance',
          blocks: [
            {
              kind: 'table',
              head: ['Style', 'How', 'Good', 'Costs'],
              rows: [
                ['Client-side', 'Caller fetches the list and balances', 'No extra hop; smart balancing', 'Logic in every client and language'],
                ['Server-side', 'Caller hits a load balancer that knows the list', 'Simple clients', 'An extra hop; the LB must be redundant'],
                ['DNS (Kubernetes Service)', '`pricing.shop.svc.cluster.local` resolves to a stable virtual IP', 'Every program already speaks DNS', 'Kept-alive connections stick to old pods; TTL caching'],
              ],
            },
          ],
          see: [{ story: 'service-discovery', step: 3 }, { story: 'service-discovery', step: 4 }],
          lessons: ['b6-cloud-kubernetes', 'b6-traffic-service-discovery'],
        },
        {
          title: 'Alive is not ready',
          blocks: [
            {
              kind: 'code',
              code: `var ready atomic.Bool

mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
	if !ready.Load() {
		http.Error(w, "warming up", http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusOK)
})

loadPriceTables(ctx) // slow warm-up
ready.Store(true)`,
              caption: 'On SIGTERM, set `ready` to false first, wait a few seconds for callers to notice, then `Shutdown`.',
            },
            { kind: 'warn', text: 'Keep readiness about **this instance**. A check that pings a shared database can mark every pod unready at once and take the service down.' },
          ],
          see: [{ story: 'service-discovery', step: 5 }, { story: 'service-discovery', step: 7 }],
          lessons: ['l7-k8s-probes-shutdown', 'b6-k8s-config-probes'],
        },
        {
          title: 'Registry, mesh, gateway',
          blocks: [
            { kind: 'list', items: ['**Registry** (etcd, Consul, ZooKeeper): a small consensus cluster, 3 or 5 nodes. Clients cache the last list so a registry outage does not stop traffic.', '**Service mesh**: a sidecar proxy beside each instance does retries, timeouts, mTLS and metrics, the same in every language. Costs latency, memory and operational depth.', '**API gateway**: the single public door. Auth, rate limits, routing, request shaping. Outside callers never see internal services.'] },
          ],
          see: [{ story: 'service-discovery', step: 6 }, { story: 'service-discovery', step: 8 }, { story: 'service-discovery', step: 9 }],
          lessons: ['b4-consensus-coordination', 'b6-traffic-ingress-gateways'],
        },
      ],
    },
    {
      title: 'Sagas & Distributed Transactions',
      story: 'sagas',
      cards: [
        {
          title: 'Two-phase commit or a saga',
          blocks: [
            {
              kind: 'table',
              head: ['', 'Two-phase commit', 'Saga'],
              rows: [
                ['Guarantee', 'Atomic across participants', 'Each step atomic; whole action eventually consistent'],
                ['Isolation', 'Locks held until the decision', 'None: others see half-done state'],
                ['Coordinator dies', 'Participants block, holding locks', 'Resume from saved state'],
                ['Needs', 'Every participant supports prepare/commit', 'A compensating action per step'],
                ['Fits', 'A few databases you control, short transactions', 'Services, third-party APIs, long-running flows'],
              ],
            },
          ],
          see: [{ story: 'sagas', step: 1 }, { story: 'sagas', step: 2 }, { story: 'sagas', step: 3 }],
          lessons: ['b4-dtx-two-phase-commit', 'b4-dist-sagas-idempotency'],
        },
        {
          title: 'Orchestration or choreography',
          blocks: [
            { kind: 'table', head: ['', 'Orchestration', 'Choreography'], rows: [['Who decides', 'One orchestrator calls each step', 'Each service reacts to the previous event'], ['Flow visible in', 'One place (its state table)', 'Spread across services'], ['Good for', 'Many steps, branching, timeouts', 'Few steps, loose teams'], ['Risk', 'A central service to keep healthy', 'Cycles and "who handles failure?" confusion']] },
            { kind: 'tip', text: 'Order the steps so the one hardest to undo (charging a card, sending an email) comes last.' },
          ],
          see: [{ story: 'sagas', step: 4 }, { story: 'sagas', step: 5 }],
          lessons: ['b2-comm-orchestration-choreography'],
        },
        {
          title: 'An orchestrator\'s loop',
          blocks: [
            {
              kind: 'code',
              code: `for i, s := range steps {
	if err := s.Do(ctx, order); err != nil {
		for j := i - 1; j >= 0; j-- {
			// Compensations must succeed eventually: retry, then alert.
			retryForever(ctx, func() error { return steps[j].Compensate(ctx, order) })
		}
		return fmt.Errorf("saga %s failed at %s: %w", order.ID, s.Name, err)
	}
	saveProgress(ctx, order.ID, i) // so a restart resumes here
}`,
              caption: 'Undo completed steps in reverse. Save progress after each step.',
            },
          ],
          see: [{ story: 'sagas', step: 4 }, { story: 'sagas', step: 8 }],
          lessons: ['b4-dist-sagas-idempotency'],
        },
        {
          title: 'Rules for every step',
          blocks: [
            { kind: 'list', items: ['**Idempotent**: the same request twice has one effect. Send an idempotency key on every call, the same one on every retry.', '**Compensatable**: an undo that is a business action (refund, release stock), not a database rollback.', '**Timeout means unknown**: ask the other side, or retry with the same key. Never assume failure.', '**Outbox**: save the state change and the event in one local transaction; a relay publishes it.', '**Semantic lock**: mark records `PENDING` so other features leave half-done work alone.'] },
            { kind: 'warn', text: 'Compensations can fail too. Retry them, and route the ones that keep failing to a human with full context.' },
          ],
          see: [{ story: 'sagas', step: 6 }, { story: 'sagas', step: 7 }, { story: 'sagas', step: 9 }, { story: 'sagas', step: 10 }],
          lessons: ['b4-dtx-outbox-cdc', 'l5-outbox', 'b4-msg-delivery-semantics'],
        },
      ],
    },
    {
      title: 'Batch & Stream Processing',
      story: 'batch-stream',
      cards: [
        {
          title: 'Batch or stream',
          blocks: [
            {
              kind: 'table',
              head: ['', 'Batch', 'Stream'],
              rows: [
                ['Input', 'A bounded set: yesterday\'s files', 'An unbounded log of events'],
                ['Latency', 'Minutes to hours', 'Seconds or less'],
                ['Correctness', 'Easy: rerun the whole job', 'Harder: late, duplicate and out-of-order events'],
                ['Good for', 'Payroll, reports, model training, backfills', 'Fraud checks, surge pricing, live dashboards, alerts'],
              ],
            },
            { kind: 'tip', text: 'Ask: **how stale may the answer be?** If tomorrow is fine, batch is cheaper and simpler. Many systems run both over the same event log.' },
            { kind: 'warn', text: 'Never run heavy analytics on the production primary. Write events to a log or replicate to a warehouse.' },
          ],
          see: [{ story: 'batch-stream', step: 0 }, { story: 'batch-stream', step: 1 }, { story: 'batch-stream', step: 4 }],
          lessons: ['b5-async-stream-processing', 'b5-async-kafka-rabbitmq'],
        },
        {
          title: 'Map, shuffle, reduce',
          blocks: [
            { kind: 'steps', items: ['**Map**: many workers each read one file and emit `(key, value)` pairs.', '**Shuffle**: pairs with the same key go to the same reducer (hash of the key).', '**Reduce**: each reducer combines the values for its keys.', '**Skew**: one hot key (the airport zone) makes one reducer the bottleneck. Pre-aggregate in the mappers, or split the hot key with a salt and merge after.'] },
            {
              kind: 'code',
              code: `partials := make(chan map[string]int64)
var wg sync.WaitGroup
for _, f := range files {
	wg.Go(func() { partials <- sumFares(f) }) // map
}
go func() { wg.Wait(); close(partials) }()

total := map[string]int64{}
for p := range partials { // reduce
	for driver, fare := range p {
		total[driver] += fare
	}
}`,
              caption: 'The same shape in one Go process (`WaitGroup.Go` is Go 1.25+). Engines spread it across machines.',
            },
          ],
          see: [{ story: 'batch-stream', step: 2 }, { story: 'batch-stream', step: 3 }],
          lessons: ['l4-fan-out-fan-in', 'l4-pipelines'],
        },
        {
          title: 'Windows and late events',
          blocks: [
            { kind: 'table', head: ['Window', 'Shape', 'Use'], rows: [['Tumbling', 'Fixed, no overlap: 12:00–12:01', 'Counts per minute'], ['Sliding / hopping', 'Overlapping: last 5 min, every 1 min', 'Moving averages'], ['Session', 'Closes after a gap of inactivity', 'User visits']] },
            { kind: 'list', items: ['Group by **event time** (when it happened), not arrival time.', 'A **watermark** says "events older than this are probably all in". Allow some lateness, then update or drop.', 'Deduplicate by event id; retried phones send twice.'] },
          ],
          see: [{ story: 'batch-stream', step: 5 }, { story: 'batch-stream', step: 6 }],
          lessons: ['b5-async-stream-processing', 'b4-fund-time-clocks'],
        },
        {
          title: 'Exactly-once, honestly',
          blocks: [
            { kind: 'list', items: ['Delivery over a network is at-least-once. A crash between "update counts" and "save checkpoint" replays events.', '"Exactly-once" means **effectively once**: replay is harmless because the sink is idempotent or the output and the checkpoint commit together.', 'Write absolute values (`count = 42` for this window) instead of increments (`count = count + 1`).'] },
            { kind: 'tip', text: 'Watch **consumer lag** (newest event minus last processed). Rising lag: add partitions and consumers, or make each event cheaper.' },
          ],
          see: [{ story: 'batch-stream', step: 7 }, { story: 'batch-stream', step: 8 }, { story: 'batch-stream', step: 9 }],
          lessons: ['b4-msg-delivery-semantics', 'b4-msg-ordering-partitions'],
        },
        {
          title: 'Approximate is often enough',
          blocks: [
            { kind: 'list', items: ['**HyperLogLog**: unique counts in kilobytes, about 1–2% error.', '**Count-min sketch**: top-N and frequencies in fixed memory.', 'Run stream for fast approximate numbers and batch for exact ones that replace them later.'] },
          ],
          see: [{ story: 'batch-stream', step: 10 }],
          lessons: ['b5-async-stream-processing'],
        },
      ],
    },
    {
      title: 'Durable Workflows',
      story: 'durable-workflows',
      cards: [
        {
          title: 'Sweeper or engine',
          blocks: [
            {
              kind: 'table',
              head: ['', 'Goroutine + `time.Sleep`', 'Status column + sweeper', 'Workflow engine'],
              rows: [
                ['Survives a deploy', 'No: state dies with the process', 'Yes: rows persist', 'Yes: event history persists'],
                ['Where the flow lives', 'Code, briefly', 'A `switch` on `state` plus `next_run_at` maths', 'One function that reads like the business flow'],
                ['Timers, cancel, retries', '—', 'Hand-rolled per flow', 'Built in: durable timers, signals, retry policies'],
                ['"Why is #812 stuck?"', 'Nobody knows', 'An hour of SQL and logs', 'Read its history or query it'],
                ['Cost', '—', 'Cheap, familiar', 'A critical cluster to run or pay for; several writes per step'],
              ],
            },
            { kind: 'tip', text: 'Honest rule: a status column and a sweeper (`FOR UPDATE SKIP LOCKED`) is enough for a few short flows. Reach for an engine with many long flows, timers in days, outside signals, and a team rebuilding the same plumbing.' },
          ],
          see: [{ story: 'durable-workflows', step: 0 }, { story: 'durable-workflows', step: 1 }, { story: 'durable-workflows', step: 2 }, { story: 'durable-workflows', step: 10 }],
          lessons: ['b4-dist-sagas-idempotency', 'b2-comm-orchestration-choreography'],
        },
        {
          title: 'Workflow code replays',
          blocks: [
            {
              kind: 'code',
              code: `func TrialWorkflow(ctx workflow.Context, subID string) error {
	ctx = workflow.WithActivityOptions(ctx, workflow.ActivityOptions{
		StartToCloseTimeout: time.Minute,
	})
	if err := workflow.Sleep(ctx, 13*24*time.Hour); err != nil {
		return err
	}
	if err := workflow.ExecuteActivity(ctx, SendReminder, subID).Get(ctx, nil); err != nil {
		return err
	}
	if err := workflow.Sleep(ctx, 24*time.Hour); err != nil {
		return err
	}
	return workflow.ExecuteActivity(ctx, ChargeCard, subID).Get(ctx, nil)
}`,
              caption: 'Temporal Go SDK. After a crash another worker re-runs this function from the top; recorded timers and results return at once, so the code arrives where the old worker stopped.',
            },
            {
              kind: 'table',
              head: ['Banned in workflow code', 'Why', 'Use instead'],
              rows: [
                ['`time.Now`, `math/rand`', 'Different value on replay', '`workflow.Now`, `workflow.SideEffect`'],
                ['Ranging over a map', 'Go randomises the order', 'Sort the keys first'],
                ['`go`, channels, `select`, `time.Sleep`', 'Engine cannot record or order them', '`workflow.Go`, SDK channels and selector, `workflow.Sleep`'],
                ['Network or database calls', 'Side effects must not repeat', 'An activity'],
              ],
            },
          ],
          see: [{ story: 'durable-workflows', step: 3 }, { story: 'durable-workflows', step: 4 }, { story: 'durable-workflows', step: 5 }],
          lessons: ['b4-dist-sagas-idempotency', 'l4-select-timeouts'],
        },
        {
          title: 'Activities run at least once',
          blocks: [
            { kind: 'list', items: ['An activity is a plain Go function that does the real work: HTTP, email, database writes.', 'Give it a **retry policy** (initial interval, backoff, max attempts) and timeouts such as `StartToCloseTimeout`. Long ones **heartbeat** so a dead worker is noticed fast.', 'A worker can succeed and die before reporting, so the attempt runs again. Send an **idempotency key** built from workflow ID and step: `trial-812-charge-1`.', 'Mark errors retrying cannot fix (card declined) **non-retryable** so the workflow reacts instead of burning attempts.', 'Start runs with a business **workflow ID** (`trial-812`) so a double click cannot start two.'] },
            { kind: 'tip', text: 'Workflow code decides; activity code does. Only activities may touch the outside world, and only they need idempotency.' },
          ],
          see: [{ story: 'durable-workflows', step: 3 }, { story: 'durable-workflows', step: 6 }],
          lessons: ['b2-api-pagination-idempotency', 'b7-rel-resilience-patterns'],
        },
        {
          title: 'Timers, signals and changing live code',
          blocks: [
            { kind: 'list', items: ['**Durable timer**: 40,000 sleeping trials are 40,000 rows in the engine, not 40,000 goroutines.', '**Signal**: a cancel is appended to the run\'s history, so "cancel vs charge" becomes an ordinary `if` over one ordered log. A **query** reads state without changing it.', '**Versioning**: code is a contract with runs that may be weeks old. Branch with `workflow.GetVersion`; delete the old branch once old runs finish. Big redesign: a new workflow type.', '**Continue-as-new** for endless loops: close the run and start a fresh one with the carried state, so history stays short. Pass IDs, not documents.'] },
            { kind: 'warn', text: 'Replay real production histories against new code in CI. A non-determinism error found there costs nothing; found in 40,000 live runs it freezes them all.' },
            { kind: 'tip', text: 'Watch workflow task failures (non-determinism shows here first), activity attempts, task-queue wait (too few workers) and runs open far longer than expected. Histories hold customer data: encrypt payloads, set retention.' },
          ],
          see: [{ story: 'durable-workflows', step: 7 }, { story: 'durable-workflows', step: 8 }, { story: 'durable-workflows', step: 9 }, { story: 'durable-workflows', step: 10 }],
          lessons: ['b4-dtx-outbox-cdc', 'b4-dist-sagas-idempotency'],
        },
      ],
    },
    {
      title: 'Numbers to remember',
      cards: [
        {
          title: 'Architecture numbers',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~ns vs ~ms', label: 'In-process call vs a call to another service: about a million times apart (order of magnitude)' },
                { value: '5–8 people', label: 'A team that can own a service end to end (rule of thumb)' },
                { value: '3 or 5', label: 'Nodes in a registry or consensus cluster; tolerates 1 or 2 failures' },
                { value: '5 s / 15 s', label: 'Heartbeat interval / lease expiry in a registry (illustrative)' },
                { value: '2 round trips', label: 'Two-phase commit before anyone may release locks: prepare, then commit' },
                { value: '~1–2%', label: 'HyperLogLog error with a few KB of memory (typical settings)' },
                { value: 'seconds', label: 'Healthy consumer lag for a live stream; minutes means falling behind' },
                { value: '0 goroutines', label: 'Held by a sleeping durable-workflow run: a timer is a row in the engine, not a process' },
                { value: 'weeks', label: 'How old a live workflow run can be when new code replays it: version every change' },
              ],
            },
          ],
          see: [{ story: 'monolith-microservices', step: 6 }, { story: 'service-discovery', step: 2 }, { story: 'batch-stream', step: 10 }, { story: 'durable-workflows', step: 7 }],
          lessons: ['b4-consensus-coordination', 'b5-async-stream-processing'],
        },
      ],
    },
    {
      title: 'If you see this',
      cards: [
        {
          title: 'Symptom, cause, action',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'Every team waits for one weekly release', likely: 'Many teams in one deployable with no boundaries', act: 'Modules with owned data first; split out services that need independent deploys' },
                { see: 'Three services always deploy together', likely: 'Distributed monolith: shared tables or chatty contracts', act: 'Own data per service; redraw boundaries around business areas' },
                { see: 'A list page makes dozens of calls', likely: 'A join turned into N network calls', act: 'Batch endpoint, or a local read copy updated by events' },
                { see: 'Calls fail after instances are replaced', likely: 'Hard-coded addresses', act: 'Registry or DNS-based discovery with health checks' },
                { see: 'Errors spike right after scale-up or deploy', likely: 'Traffic sent before the instance is ready', act: 'Readiness probe that flips after warm-up; drain on SIGTERM' },
                { see: 'All pods unready at once, service down', likely: 'Readiness depends on a shared dependency', act: 'Check only local state in readiness' },
                { see: 'New pods get no traffic', likely: 'Kept-alive connections pinned to old pods', act: 'Cap connection lifetime, or balance per request (L7)' },
                { see: 'Charged, but the order never completed', likely: 'Saga step failed with no compensation, or a lost event', act: 'Compensations with retries; outbox for events' },
                { see: 'Duplicate charges after a timeout', likely: 'Retry without an idempotency key', act: 'Same key on every retry; provider dedupes' },
                { see: 'A batch job is stuck at 99%', likely: 'One hot key on one reducer', act: 'Pre-aggregate, or salt the hot key' },
                { see: 'Live counts drift up after a restart', likely: 'Replay with increments, not absolute writes', act: 'Idempotent sink; commit output with the checkpoint' },
                { see: 'Dashboards minutes behind at peak', likely: 'Consumer lag growing', act: 'More partitions and consumers; cheaper per-event work' },
                { see: 'Reminders and charges silently stop after a deploy', likely: 'Long-running state lived in sleeping goroutines', act: 'Durable state: a sweeper table or a workflow engine' },
                { see: 'Workflow runs freeze with non-determinism errors', likely: 'Workflow code changed under live runs, or used `time.Now` / map order', act: 'Branch with `GetVersion`; engine-aware time and random; replay tests in CI' },
                { see: 'A workflow step charged the card twice', likely: 'Activity retried after the worker died post-charge', act: 'Idempotency key from workflow ID and step' },
                { see: 'Workflows start late, task queue wait rising', likely: 'Too few workers for the task queue', act: 'Scale workers; alert on schedule-to-start time' },
              ],
            },
          ],
          see: [{ story: 'monolith-microservices', step: 8 }, { story: 'service-discovery', step: 5 }, { story: 'sagas', step: 6 }, { story: 'sagas', step: 9 }, { story: 'batch-stream', step: 8 }, { story: 'durable-workflows', step: 8 }],
          lessons: ['b2-arch-monolith-microservices', 'b4-dist-sagas-idempotency'],
        },
      ],
    },
  ],
}
