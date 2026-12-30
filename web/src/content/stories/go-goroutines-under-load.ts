import type { Scene, SceneEntity, SceneLink, SceneFlow, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type E = Partial<SceneEntity>

// The scheduler view: four Ps fed from run queues.
const P = (i: number, x: E = {}): SceneEntity => ({
  kind: 'scheduler', x: -9.5 + i * 5, y: -5.5 + i * 5, label: `P${i}`, sub: `M${i} · OS thread`, load: 0.6, ...x,
})
const runq = (x: E = {}): SceneEntity => ({ kind: 'queue', x: 3.5, y: -8.5, label: 'runnable goroutines', sub: 'run queues', count: 6, capacity: 12, ...x })
const schedLinks = (): Record<string, SceneLink> => ({
  q0: { from: 'runq', to: 'p0' },
  q1: { from: 'runq', to: 'p1' },
  q2: { from: 'runq', to: 'p2' },
  q3: { from: 'runq', to: 'p3' },
})

// The service view: users → server → handler goroutines → sql.DB pool → database.
const users = (x: E = {}): SceneEntity => ({ kind: 'users', x: -7, y: -11, count: 8, label: 'clients', sub: '2,000 req/s', ...x })
const server = (x: E = {}): SceneEntity => ({ kind: 'server', x: -5, y: -5, label: 'orders API', sub: 'GOMAXPROCS=4', go: 'http.Server', load: 0.3, ...x })
const busy = (x: E = {}): SceneEntity => ({ kind: 'goroutine', x: 8.5, y: -3.5, label: 'handler goroutines', sub: 'running or parked', go: 'getOrder', ...x })
const waiting = (x: E = {}): SceneEntity => ({ kind: 'goroutine', x: -5, y: 9, label: 'waiting for a conn', go: 'db.conn()', ...x })
const pool = (x: E = {}): SceneEntity => ({ kind: 'queue', x: 6, y: 7, label: 'conn pool', sub: 'MaxOpenConns 20', go: '*sql.DB', count: 3, capacity: 20, ...x })
const db = (x: E = {}): SceneEntity => ({ kind: 'db', x: 11, y: 10, label: 'postgres', sub: 'query 5 ms', load: 0.2, ...x })
const sem = (x: E = {}): SceneEntity => ({ kind: 'channel', x: -3.5, y: 1.5, label: 'in-flight limit', go: 'chan struct{}', count: 40, capacity: 40, ...x })

const svcLinks = (extra: Record<string, Partial<SceneLink>> = {}, viaSem = false): Record<string, SceneLink> => ({
  us: { from: 'users', to: 'server', ...extra.us },
  ...(viaSem
    ? { ss: { from: 'server', to: 'sem', ...extra.ss }, sb: { from: 'sem', to: 'busy', ...extra.sb }, sw: { from: 'sem', to: 'waiting', ...extra.sw } }
    : { sb: { from: 'server', to: 'busy', ...extra.sb }, sw: { from: 'server', to: 'waiting', ...extra.sw } }),
  bp: { from: 'busy', to: 'pool', ...extra.bp },
  wp: { from: 'waiting', to: 'pool', style: 'dashed', ...extra.wp },
  pd: { from: 'pool', to: 'db', ...extra.pd },
})
const healthyFlows = (rate = 3): SceneFlow[] => [
  { route: ['us', 'sb', 'bp', 'pd'], rate, back: true },
]
const healthy = (x: { s?: E; b?: E; w?: E; p?: E; d?: E } = {}): Scene => ({
  entities: {
    users: users(), server: server(x.s), busy: busy({ tags: [{ text: '≈16 at once' }], ...x.b }),
    waiting: waiting({ state: 'ghost', ...x.w }), pool: pool(x.p), db: db(x.d),
  },
  links: svcLinks({ sw: { style: 'off' }, wp: { style: 'off' } }),
  flows: healthyFlows(),
})

export const story: Story = {
  id: 'go-goroutines-under-load',
  part: 'go-service',
  title: 'Goroutines Under Load',
  summary: 'Why ten thousand goroutines are cheap, what the scheduler does with them, and where they still pile up.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'goroutines', label: 'Goroutines', unit: 'count', good: 'low' },
    { id: 'mem', label: 'Memory', unit: 'bytes', good: 'low' },
    { id: 'p99', label: 'p99 latency', unit: 'ms', good: 'low' },
    { id: 'errors', label: 'Errors', unit: 'pct', good: 'low' },
  ],
  legend: [
    { kind: 'req', label: 'request / runnable G' },
    'res',
    { kind: 'slow', label: 'goroutine waiting' },
    { kind: 'ping', label: 'wake-up' },
    { kind: 'retry', label: 'client retry' },
    'fail',
  ],
  goals: [
    { text: 'Why a goroutine costs kilobytes, not megabytes', step: 1 },
    { text: 'How G, M and P share the CPUs', step: 2 },
    { text: 'Why waiting on I/O costs no thread', step: 3 },
    { text: 'How a slow dependency makes goroutines pile up', step: 4 },
    { text: 'Finding the pile-up with a goroutine profile', step: 6 },
    { text: 'Dropping abandoned work and bounding concurrency', step: 7 },
    { text: 'Spotting lock contention', step: 9 },
    { text: 'Why a goroutine leak never drains, and how to prevent one', step: 10 },
  ],
  steps: [
    {
      short: 'Baseline',
      chapter: 'setup',
      title: 'One goroutine per request',
      body: [
        'Our orders API serves 2,000 requests per second. net/http runs each request on its own goroutine, and a request takes about 8 ms, mostly waiting on Postgres.',
        'By Little\'s law, in-flight work = arrival rate × time in system: 2,000/s × 0.008 s ≈ **16 goroutines** busy at any moment. Nobody has to think about them.',
      ],
      callout: { kind: 'tip', text: 'Little\'s law is the napkin formula for every queue in this story: more time in the system means more things in the system.' },
      metrics: { goroutines: 16, mem: 60e6, p99: 20, errors: 0 },
      scene: healthy(),
    },
    {
      short: 'Cheap',
      chapter: 'insight',
      title: 'Why goroutines are cheap',
      body: [
        'A goroutine is not an OS thread. It starts with a stack of a few kilobytes, and the runtime grows it by copying to a bigger stack only when a call chain needs more. An OS thread gets a fixed stack, often a megabyte or more, reserved up front.',
        'So 10,000 goroutines that mostly wait need tens of megabytes, and starting one is a small runtime operation, far cheaper than creating a thread. That is what makes "one goroutine per request" a sane default.',
      ],
      callout: { kind: 'insight', text: 'Cheap is not free. Each goroutine also keeps alive whatever it references: request bodies, buffers, decoded JSON.' },
      changes: ['+ 10,000 sleeping goroutines (demo)', '~ Memory grows by tens of MB'],
      metrics: { goroutines: 10000, mem: 85e6, p99: 20, errors: 0 },
      scene: healthy({ b: { tags: [{ text: '×10,000 asleep', icon: 'layers' }], sub: 'a few KB each' } }),
      go: {
        code: `var wg sync.WaitGroup
for range 10_000 {
	wg.Go(func() {
		time.Sleep(time.Second)
	})
}
fmt.Println(runtime.NumGoroutine()) // about 10,001
wg.Wait()`,
        caption: '`WaitGroup.Go` (Go 1.25+) starts the goroutine and tracks it. Ten thousand sleepers are ordinary for the Go runtime.',
        lesson: 'l4-goroutine-stacks',
      },
    },
    {
      short: 'G-M-P',
      chapter: 'technique',
      title: 'The scheduler: G, M and P',
      predict: {
        question: 'The process has 10,000 goroutines and GOMAXPROCS=4. How many of them can run Go code at the same instant?',
      },
      body: [
        'The Go scheduler juggles three things. **G** is a goroutine. **M** is an OS thread. **P** is a processor slot that holds a run queue of runnable Gs. An M must hold a P to run Go code.',
        'There are `GOMAXPROCS` Ps, by default one per CPU the process may use. Since Go 1.25 the default on Linux also respects a container\'s CPU limit. Four Ps means at most four goroutines run Go code at the same instant, however many exist.',
      ],
      callout: { kind: 'tip', text: 'An idle P steals half of a busy P\'s queue, and the runtime can preempt a goroutine stuck in a long loop, so one hot goroutine cannot starve the rest.' },
      changes: ['~ Zoom into the runtime', '+ 4 Ps, each running one G'],
      metrics: { goroutines: 16, mem: 60e6, p99: 20, errors: 0 },
      scene: {
        entities: { runq: runq(), p0: P(0), p1: P(1), p2: P(2), p3: P(3) },
        links: schedLinks(),
        flows: [{ route: [['q0', 'q1', 'q2', 'q3']], pick: 'rr', rate: 2.4 }],
      },
    },
    {
      short: 'Park',
      chapter: 'technique',
      title: 'Waiting does not hold a thread',
      body: [
        'When a goroutine reads from a socket that has no data yet, the runtime **parks** it and hands the socket to the **netpoller**. The P picks the next runnable G at once. Thousands of goroutines can wait on the network while four threads stay busy with real work.',
        'When data arrives, the netpoller makes the goroutine runnable again and it rejoins a run queue. A blocking system call, such as some file I/O, is handled differently: the runtime hands the P to another thread so Go code keeps running.',
      ],
      changes: ['+ netpoller', '~ Waiting goroutines park off the Ps', '~ Ps keep running other Gs'],
      metrics: { goroutines: 16, mem: 60e6, p99: 20, errors: 0 },
      scene: {
        entities: {
          runq: runq(),
          p0: P(0), p1: P(1, { tags: [{ text: 'parks G', icon: 'hourglass' }] }), p2: P(2), p3: P(3),
          poll: { kind: 'scheduler', x: 11, y: 0, label: 'netpoller', sub: '200 parked Gs', state: 'new' },
        },
        links: {
          ...schedLinks(),
          park: { from: 'p1', to: 'poll', style: 'dashed', label: 'park' },
          wake: { from: 'poll', to: 'runq', style: 'dashed', label: 'ready' },
        },
        flows: [
          { route: [['q0', 'q1', 'q2', 'q3']], pick: 'rr', rate: 2.4 },
          { route: ['park'], rate: 0.8, kind: 'slow' },
          { route: ['wake'], rate: 0.8, kind: 'ping' },
        ],
      },
    },
    {
      short: 'DB slows',
      chapter: 'problem',
      title: 'The database slows down',
      predict: {
        question: 'The pool has 20 connections and each query now takes 50 ms. How many queries per second can it finish, and where do the rest of the 2,000 requests go?',
        hint: 'Throughput of a pool = connections ÷ time per query.',
      },
      body: [
        'A bad query plan ships and every query now takes 50 ms instead of 5. Our pool allows 20 connections, so the most it can finish is 20 ÷ 0.05 s = **400 queries per second**. We still receive 2,000.',
        'The other 1,600 each second wait inside `database/sql` for a free connection. Each wait is a parked goroutine holding its request. Nothing crashes, nothing logs an error, and the goroutine count climbs by about 1,600 every second.',
      ],
      callout: { kind: 'warn', text: 'With no `SetMaxOpenConns`, the pool is unlimited: goroutines open connections until Postgres refuses them, which hurts every other client of that database.' },
      changes: ['~ Query time 5 ms → 50 ms', '~ Pool full: 20 / 20 in use', '+ 1,600 new waiters per second'],
      metrics: { goroutines: 48000, mem: 900e6, p99: 30000, errors: 4 },
      scene: {
        entities: {
          users: users(),
          server: server({ load: 0.5 }),
          busy: busy({ tags: [{ text: '20 have a conn' }] }),
          waiting: waiting({ state: 'hot', sub: '×48,000 after 30 s', tags: [{ text: 'growing', tone: 'red', icon: 'trend' }] }),
          pool: pool({ count: 20, state: 'hot', tags: [{ text: '20 / 20', tone: 'red' }] }),
          db: db({ state: 'slow', sub: 'query 50 ms', load: 0.9 }),
        },
        links: svcLinks(),
        flows: [
          { route: ['us', 'sb', 'bp', 'pd'], rate: 0.8, back: true, speed: 0.5 },
          { route: ['us', 'sw'], rate: 3.2, kind: 'slow' },
        ],
      },
    },
    {
      short: 'Retry storm',
      chapter: 'problem',
      title: 'Retries finish the job',
      body: [
        'Clients give up after 2 seconds and retry. But our handlers called `db.Query` without a context, so every abandoned request keeps its goroutine and keeps waiting for a connection, to do work nobody will read.',
        'Arrivals double, the backlog doubles, memory reaches the container\'s 2 GB limit and the kernel kills the process. Every in-flight request fails, and the restarted instance walks straight back into the same storm.',
      ],
      callout: { kind: 'warn', text: 'Unbounded goroutines do not fail fast. They fail late, all at once, and take the healthy requests with them.' },
      changes: ['+ Client retries', '~ Abandoned work keeps running', '~ Memory 0.9 GB → 2 GB', '− Process OOM-killed'],
      metrics: { goroutines: 96000, mem: 2e9, p99: 30000, errors: 100 },
      scene: {
        entities: {
          users: users({ tags: [{ text: 'retry after 2 s', tone: 'amber', icon: 'replay' }] }),
          server: server({ state: 'down', load: 1, tags: [{ text: 'OOM-killed', tone: 'red', icon: 'alert' }] }),
          busy: busy({ state: 'hot' }),
          waiting: waiting({ state: 'hot', sub: '×96,000', tags: [{ text: 'nobody waiting', tone: 'red', icon: 'ban' }] }),
          pool: pool({ count: 20, state: 'hot', tags: [{ text: '20 / 20', tone: 'red' }] }),
          db: db({ state: 'slow', sub: 'query 50 ms', load: 0.9 }),
        },
        links: svcLinks({ us: { fail: 0.7 } }),
        flows: [
          { route: ['us'], rate: 3, pattern: ['req', 'retry', 'retry'] },
          { route: ['us', 'sw'], rate: 2, kind: 'slow' },
          { route: ['us'], rate: 1, kind: 'fail' },
        ],
      },
    },
    {
      short: 'Find it',
      chapter: 'case',
      title: 'Case: finding the pile-up',
      body: [
        'Replay the incident with the profiler on. A goroutine profile groups goroutines by stack. It shows 48,000 of them in one place: inside `database/sql`, waiting for a connection, called from `getOrder`.',
        'One number would have warned us early: `runtime.NumGoroutine()` exported as a metric. A healthy service has a flat goroutine graph. A line that climbs and never comes down is a pile-up or a leak.',
      ],
      callout: { kind: 'tip', text: 'A goroutine **leak** looks the same but never recovers: goroutines blocked forever on a channel nobody reads, or a ticker nobody stops.' },
      changes: ['+ pprof on an admin port', '+ Goroutine count on the dashboard'],
      metrics: { goroutines: 48000, mem: 900e6, p99: 30000, errors: 4 },
      scene: {
        entities: {
          users: users(),
          server: server({ load: 0.5 }),
          busy: busy({ tags: [{ text: '20 have a conn' }] }),
          waiting: waiting({ state: 'hot', sub: '×48,000', tags: [{ text: 'same stack', tone: 'red', icon: 'search' }] }),
          pool: pool({ count: 20, state: 'hot', tags: [{ text: '20 / 20', tone: 'red' }] }),
          db: db({ state: 'slow', sub: 'query 50 ms', load: 0.9 }),
          prof: { kind: 'monitor', x: -17, y: -2, label: 'pprof', sub: 'localhost:6060', state: 'new', tags: [{ text: 'goroutine profile', icon: 'eye' }] },
        },
        links: { ...svcLinks(), sp: { from: 'server', to: 'prof', style: 'dashed' } },
        flows: [
          { route: ['us', 'sb', 'bp', 'pd'], rate: 0.8, back: true, speed: 0.5 },
          { route: ['us', 'sw'], rate: 3.2, kind: 'slow' },
          { route: ['sp'], rate: 0.5, kind: 'ping', bounce: true },
        ],
      },
      go: {
        code: `import _ "net/http/pprof"

func main() {
	go func() {
		// Admin port: never exposed to the internet.
		log.Println(http.ListenAndServe("localhost:6060", nil))
	}()
	// ... the public server uses its own mux, not DefaultServeMux.
}`,
        caption: 'The blank import registers `/debug/pprof/` on `http.DefaultServeMux`. `go tool pprof http://localhost:6060/debug/pprof/goroutine` then shows where every goroutine is waiting.',
        lesson: 'l6-pprof-live',
      },
    },
    {
      short: 'Use context',
      chapter: 'solution',
      title: 'Stop work nobody is waiting for',
      predict: {
        question: 'Handlers now pass r.Context() and clients give up after 2 s. At 2,000 requests per second, roughly how many goroutines can be waiting at worst?',
        hint: 'Little\'s law: in flight = arrival rate × time in system.',
      },
      body: [
        'First fix: every query takes the request\'s context, `db.QueryContext(r.Context(), ...)`. When a client gives up, net/http cancels `r.Context()`, and `database/sql` stops waiting for a connection and returns an error.',
        'Abandoned requests now release their goroutines. The backlog is capped by how long clients wait: 2,000/s × 2 s ≈ 4,000 goroutines at worst. The process survives, but requests still sit 2 seconds before failing.',
      ],
      changes: ['~ db.Query → db.QueryContext(r.Context())', '~ Goroutines 96,000 → ≈4,000', '~ Memory 2 GB → 140 MB'],
      metrics: { goroutines: 4000, mem: 140e6, p99: 2000, errors: 80 },
      scene: {
        entities: {
          users: users({ tags: [{ text: 'gives up at 2 s', tone: 'amber', icon: 'timer' }] }),
          server: server({ load: 0.4 }),
          busy: busy({ tags: [{ text: '20 have a conn' }] }),
          waiting: waiting({ state: 'slow', sub: '≤ 4,000', tags: [{ text: 'released on cancel', tone: 'amber', icon: 'undo' }] }),
          pool: pool({ count: 20, tags: [{ text: '20 / 20', tone: 'amber' }] }),
          db: db({ state: 'slow', sub: 'query 50 ms', load: 0.9 }),
        },
        links: svcLinks({ sw: { fail: 0.8 } }),
        flows: [
          { route: ['us', 'sb', 'bp', 'pd'], rate: 0.8, back: true, speed: 0.5 },
          { route: ['us', 'sw'], rate: 2.5, kind: 'slow' },
        ],
      },
    },
    {
      short: 'Cap it',
      chapter: 'solution',
      title: 'Cap concurrency at the door',
      body: [
        'Second fix: a limit in front of the handlers. A buffered channel with 40 slots acts as a semaphore. A request takes a slot to enter and gives it back when it finishes. If no slot frees up within 100 ms, it gets `503` with `Retry-After` straight away.',
        'Postgres can only do 400 queries a second today, so most requests are still refused. But they are refused in 100 ms, not 2 s, goroutines stay in the low hundreds, and the moment the database recovers, so does the service.',
        'Pick the number with a load test, not a guess: raise the request rate in steps against a staging copy and watch where p99 bends upward. Then export the rejection count as a metric and alert on it, because a limit that fires silently hides an outage.',
      ],
      callout: { kind: 'insight', text: 'Size the limit from the bottleneck: a bit above the pool size. Letting in more than the database can serve only builds a queue in memory.' },
      changes: ['+ In-flight limit of 40', '~ Excess rejected in 100 ms', '~ Goroutines ≈4,000 → ≈120'],
      metrics: { goroutines: 120, mem: 70e6, p99: 150, errors: 80 },
      scene: {
        entities: {
          users: users(),
          server: server({ load: 0.3 }),
          sem: sem({ state: 'new', tags: [{ text: 'full → 503', tone: 'amber', icon: 'ban' }] }),
          busy: busy({ tags: [{ text: '40 max' }] }),
          waiting: waiting({ state: 'ghost', sub: 'none' }),
          pool: pool({ count: 20, tags: [{ text: '20 / 20', tone: 'amber' }] }),
          db: db({ state: 'slow', sub: 'query 50 ms', load: 0.9 }),
        },
        links: svcLinks({ sw: { style: 'off' }, wp: { style: 'off' } }, true),
        flows: [
          { route: ['us', 'ss', 'sb', 'bp', 'pd'], rate: 0.8, back: true, speed: 0.5 },
          { route: ['us', 'ss'], rate: 2.4, kind: 'fail' },
        ],
      },
      go: {
        code: `func limit(n int, next http.Handler) http.Handler {
	sem := make(chan struct{}, n)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case sem <- struct{}{}:
			defer func() { <-sem }()
			next.ServeHTTP(w, r)
		case <-time.After(100 * time.Millisecond):
			w.Header().Set("Retry-After", "1")
			http.Error(w, "busy, try again", http.StatusServiceUnavailable)
		case <-r.Context().Done():
		}
	})
}`,
        caption: 'Sending into a full buffered channel blocks, so the channel counts in-flight requests for us. `select` bounds how long a request may wait for a slot.',
        lesson: 'l4-errgroup-semaphore',
      },
    },
    {
      short: 'Contention',
      chapter: 'problem',
      title: 'A lock everyone needs',
      body: [
        'The database is fixed, yet p99 is 60 ms instead of 20. A CPU profile looks quiet. The cause is a `sync.Mutex` around an in-process cache map: every request takes it, so on four Ps the goroutines line up behind each other.',
        'The mutex profile and block profile show where goroutines wait on locks. The usual fixes: hold the lock for less time, use `sync.RWMutex` when reads dominate, or split the map into shards with one lock each.',
      ],
      callout: { kind: 'tip', text: 'Turn on the mutex profile with `runtime.SetMutexProfileFraction`; it is off by default.' },
      changes: ['~ Database back to 5 ms', '+ Global cache lock', '~ p99 20 ms → 60 ms'],
      metrics: { goroutines: 60, mem: 70e6, p99: 60, errors: 0 },
      scene: {
        entities: {
          users: users(),
          server: server({ load: 0.4 }),
          sem: sem({ count: 12 }),
          busy: busy({ state: 'slow', tags: [{ text: 'queued on lock', tone: 'amber', icon: 'lock' }] }),
          waiting: waiting({ state: 'ghost', sub: 'none' }),
          lock: { kind: 'mutex', x: 14.5, y: -1.5, label: 'cache lock', go: 'sync.Mutex', state: 'hot', tags: [{ text: '1 holder', icon: 'lock' }] },
          cache: { kind: 'cache', x: 17, y: 3, label: 'order cache', go: 'map[string]Order' },
          pool: pool(),
          db: db(),
        },
        links: {
          ...svcLinks({ sw: { style: 'off' }, wp: { style: 'off' } }, true),
          bl: { from: 'busy', to: 'lock', via: [[3, -8]] },
          lc: { from: 'lock', to: 'cache' },
        },
        flows: [
          { route: ['us', 'ss', 'sb', 'bl', 'lc'], rate: 3, back: true, speed: 0.6 },
          { route: ['bp', 'pd'], rate: 0.8, back: true },
        ],
      },
    },
    {
      short: 'Leak',
      chapter: 'case',
      title: 'Case: the goroutine that never returns',
      predict: {
        question: 'The handler gives up after 300 ms and returns. Its helper goroutine is still blocked sending the price on an unbuffered channel. When does that goroutine end?',
        hint: 'Who is left to receive from the channel?',
      },
      body: [
        'A new feature asks a pricing service for a discount. The handler starts a goroutine for the call and waits on a channel with a 300 ms timeout. When pricing is slow, the handler returns, and the helper later tries to send its answer on an unbuffered channel that nobody will ever read. It blocks **forever**.',
        'Unlike the pile-up, this never drains when the dependency recovers. The goroutine graph climbs with every slow call and only a restart brings it down. Each leaked goroutine also pins its stack and everything it references.',
        'Prevent it at the `go` statement: give the channel a buffer of one so the send always completes, pass the context so the call itself stops, and add a leak check to tests (compare `runtime.NumGoroutine()` before and after, or use a leak-checking test helper).',
      ],
      callout: { kind: 'insight', text: 'Before you write `go`, answer one question: *how does this goroutine end?* If the answer depends on someone else reading or closing a channel, check that they always will.' },
      changes: ['+ Pricing call in a helper goroutine', '~ Timeout returns, helper blocks forever', '~ Fix: buffered chan + ctx'],
      metrics: { goroutines: 9000, mem: 400e6, p99: 320, errors: 0 },
      scene: {
        entities: {
          users: users(),
          server: server({ load: 0.4 }),
          sem: sem({ count: 14 }),
          busy: busy({ tags: [{ text: 'returns at 300 ms', icon: 'timer' }] }),
          waiting: waiting({ state: 'ghost', sub: 'none' }),
          leak: { kind: 'goroutine', x: 14.5, y: -1.5, label: 'leaked helpers', sub: 'blocked on send', go: 'ch <- p', state: 'hot', tags: [{ text: 'never ends', tone: 'red', icon: 'ban' }] },
          pricing: { kind: 'service', x: 17, y: 3, label: 'pricing svc', sub: 'slow today', state: 'slow' },
          pool: pool(),
          db: db(),
        },
        links: {
          ...svcLinks({ sw: { style: 'off' }, wp: { style: 'off' } }, true),
          bk: { from: 'busy', to: 'leak', style: 'dashed', label: 'go', via: [[3, -8]] },
          kp: { from: 'leak', to: 'pricing' },
        },
        flows: [
          { route: ['us', 'ss', 'sb', 'bp', 'pd'], rate: 2.5, back: true },
          { route: ['bk', 'kp'], rate: 0.8, kind: 'slow', speed: 0.5 },
        ],
      },
      go: {
        code: `func discount(ctx context.Context, id string) (int, error) {
	ch := make(chan int, 1) // buffer of 1: the send never blocks
	go func() {
		ch <- pricing.Discount(ctx, id) // ctx stops the call too
	}()
	select {
	case d := <-ch:
		return d, nil
	case <-ctx.Done():
		return 0, ctx.Err()
	}
}`,
        caption: 'With an unbuffered channel, the helper would block forever once the caller stopped listening. One slot of buffer lets it finish and be collected.',
        lesson: 'l4-goroutine-leaks',
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Goroutines start with small stacks, and the scheduler multiplexes them onto `GOMAXPROCS` Ps, parking the ones that wait on I/O. That is why one goroutine per request works. But goroutines are bounded only by memory, so a slow dependency turns them into a silent queue. Pass the request context so abandoned work stops, cap in-flight work near the bottleneck, know how every goroutine you start will end, watch the goroutine count, and profile locks as well as CPU.',
        'The semaphore was a channel used as a counter. Channels can also be real queues between producers and workers: **Channels as Queues**.',
      ],
      metrics: { goroutines: 16, mem: 60e6, p99: 20, errors: 0 },
      scene: {
        entities: {
          users: users(), server: server(), sem: sem({ count: 4 }),
          busy: busy({ tags: [{ text: '≈16 at once' }] }), waiting: waiting({ state: 'ghost', sub: 'none' }),
          pool: pool(), db: db(),
        },
        links: svcLinks({ sw: { style: 'off' }, wp: { style: 'off' } }, true),
        flows: [{ route: ['us', 'ss', 'sb', 'bp', 'pd'], rate: 3, back: true }],
      },
    },
  ],
  lessons: ['l4-goroutine-stacks', 'l4-scheduler-gmp', 'l5-connection-pooling', 'l4-errgroup-semaphore', 'l4-goroutine-leaks', 'l6-pprof-live'],
  goTakeaway:
    'In Go, starting a goroutine is so cheap that the danger is starting too many without noticing. Every `go` statement and every request needs a bound and a way to stop: pass `ctx` into every call that can wait, set `db.SetMaxOpenConns` and put a semaphore (a buffered `chan struct{}` or `errgroup.SetLimit`) in front of the bottleneck, export `runtime.NumGoroutine()` as a metric, and keep `net/http/pprof` on a private port so a goroutine or mutex profile is one command away when the graph starts climbing.',
  thinking: {
    model: 'Goroutines are a queue you did not draw. Their count is arrival rate × time in system, so anything that slows a request (a dependency, a lock, a client that never leaves) grows the count until memory runs out, unless something bounds it.',
    questions: [
      'What is the slowest thing every request waits on, and what is its throughput?',
      'What bounds the number of goroutines: a limit, a timeout, or only memory?',
      'When the caller gives up, does the work stop?',
      'How does each goroutine I start end, on every path?',
      'Which metric would show this climbing before users notice?',
    ],
    approach: [
      'Estimate in-flight work with Little\'s law at normal and degraded latency.',
      'Find the bottleneck (pool size ÷ query time, a lock, a downstream rate limit) and compute its throughput.',
      'Put a bound just above that bottleneck and reject the excess quickly with a retryable error.',
      'Thread the context through every wait so abandoned work is released.',
      'Watch goroutine count, rejections and p99; when they move, take a goroutine or mutex profile before guessing.',
    ],
    rulesOfThumb: [
      'A flat goroutine graph is healthy; one that climbs with load and falls after is a pile-up; one that never falls is a leak.',
      'Size concurrency limits from the bottleneck, not from CPU count. I/O-bound services can use many more goroutines than cores.',
      'Failing fast in 100 ms beats failing slowly in 2 s: it frees memory and gives clients a clear signal.',
      'A quiet CPU profile with high latency usually means waiting: look at block, mutex and goroutine profiles.',
    ],
    misconceptions: [
      { myth: 'Goroutines are free, so there is no reason to limit them.', reality: 'Each one is cheap, but each holds its stack and its request\'s memory. Unbounded goroutines turn a slow dependency into an out-of-memory crash.' },
      { myth: 'More goroutines means more throughput.', reality: 'Throughput is capped by the bottleneck. Beyond that, extra goroutines only add queueing delay and memory.' },
    ],
    models: ['everything-is-a-queue', 'find-the-bottleneck', 'one-owner-per-resource'],
  },
  modelNote: 'A conceptual model: request rates, memory and latency numbers are illustrative, the scheduler is simplified (per-P run queues are drawn as one queue), and packet speeds are slowed down so you can follow them.',
}
