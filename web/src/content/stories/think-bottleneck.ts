import type { Scene, SceneEntity, SceneFlow, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// One Go checkout API, its database/sql pool and the orders database, plus a dashboard.
const shoppers = (count = 10, label = 'sale shoppers'): SceneEntity => ({ kind: 'users', x: -2, y: -13, count, label })
const api = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 0, y: -5, label: 'checkout API', sub: 'Go · 4 vCPU', go: 'http.Server', load: 0.31, ...extra,
})
const pool = (inUse: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'channel', x: 0, y: 3, label: 'conn pool', sub: 'MaxOpenConns 10', go: 'sql.DB', count: inUse, capacity: 10, ...extra,
})
const ordersDb = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 1, y: 12, label: 'orders db', sub: 'PostgreSQL', load, ...extra,
})
const dash = (tags?: SceneTag[]): SceneEntity => ({ kind: 'monitor', x: 10, y: -4, label: 'dashboards', sub: 'metrics + profiles', tags })
const line = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'queue', x: -11, y: 1, label: 'waiting for a conn', sub: 'parked goroutines', count: 12,
  tags: [{ text: '~160 waiting', tone: 'red', icon: 'hourglass' }], ...extra,
})
const inventory = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 13, y: 3, label: 'inventory svc', sub: 'shares orders db', ...extra,
})

const baseLinks = (extra: Record<string, SceneLink> = {}): Record<string, SceneLink> => ({
  ua: { from: 'users', to: 'api' },
  ap: { from: 'api', to: 'pool' },
  pd: { from: 'pool', to: 'db' },
  am: { from: 'api', to: 'mon', style: 'dashed' },
  ...extra,
})
const lineLinks = (extra: Record<string, SceneLink> = {}) =>
  baseLinks({ al: { from: 'api', to: 'line' }, lp: { from: 'line', to: 'pool' }, ...extra })

const scrape: SceneFlow = { route: ['am'], kind: 'ping', bounce: true, rate: 0.4 }
// Healthy: every request gets a connection straight away.
const flowing = (rate = 3): SceneFlow[] => [{ route: ['ua', 'ap', 'pd'], rate, back: true }, scrape]
// Saturated: some requests get a connection, many park in the line, a few time out.
const queued = (): SceneFlow[] => [
  { route: ['ua', 'ap', 'pd'], rate: 1.2, back: true, pattern: ['req', 'slow'] },
  { route: ['ua', 'al', 'lp', 'pd'], kind: 'slow', rate: 1.6, speed: 0.5 },
  { route: ['ua', 'al'], kind: 'fail', rate: 0.3 },
  scrape,
]
// The sale as it looks before anyone has found the line.
const saleScene = (tags: { api?: SceneTag[]; pool?: SceneTag[]; db?: SceneTag[]; mon?: SceneTag[] } = {}): Scene => ({
  entities: {
    users: shoppers(),
    api: api({ tags: tags.api }),
    pool: pool(10, { tags: tags.pool }),
    db: ordersDb(0.55, { tags: tags.db }),
    mon: dash(tags.mon),
  },
  links: baseLinks(),
  flows: [
    { route: ['ua', 'ap', 'pd'], rate: 2.6, back: true, pattern: ['req', 'slow', 'slow'] },
    { route: ['ua'], kind: 'fail', rate: 0.3 },
    scrape,
  ],
})
// The line made visible: pool full, goroutines parked in front of it.
const foundScene = (poolTags: SceneTag[], dbTags?: SceneTag[], extra: Record<string, SceneEntity> = {}): Scene => ({
  entities: {
    users: shoppers(),
    api: api({ tags: [{ text: 'CPU 31%', tone: 'green', icon: 'check' }] }),
    pool: pool(10, { state: 'hot', tags: poolTags }),
    line: line(),
    db: ordersDb(0.55, { tags: dbTags }),
    mon: dash([{ text: 'p99 1.4 s', tone: 'red', icon: 'alert' }]),
    ...extra,
  },
  links: lineLinks(extra.inv ? { di: { from: 'db', to: 'inv' } } : {}),
  flows: queued(),
})

export const story: Story = {
  id: 'think-bottleneck',
  part: 'thinking',
  title: 'Finding the Bottleneck',
  summary: 'A slow system has one part out of room: measure each resource, find the constraint, relieve it, look again.',
  minutes: 10,
  level: 'beginner',
  metrics: [
    { id: 'rps', label: 'Traffic', unit: 'rps' },
    { id: 'p99', label: 'p99 latency', unit: 'ms', good: 'low' },
    { id: 'errors', label: 'Timeouts', unit: 'pct', good: 'low' },
    { id: 'suspect', label: 'Bottleneck', unit: 'none' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'slow', label: 'waiting / slow query' },
    { kind: 'fail', label: 'timed out' },
    { kind: 'ping', label: 'metrics scrape' },
  ],
  goals: [
    { text: 'Describe a slowdown with RED: rate, errors, duration', step: 0 },
    { text: 'Why more servers can make a shared bottleneck worse', step: 1 },
    { text: 'Walk every resource with USE: utilization, saturation, errors', step: 2 },
    { text: 'Spot a saturated connection pool while the CPU sits idle', step: 4 },
    { text: "Explain the line with Little's law", step: 5 },
    { text: 'Make the work cheaper before raising a limit', step: 8 },
    { text: 'Look again: the bottleneck moves', step: 9 },
  ],
  steps: [
    {
      short: 'Symptom',
      chapter: 'problem',
      title: 'Checkout slows down in a flash sale',
      body: [
        'Our Go checkout API normally serves 300 requests a second with a p99 of 80 ms. A flash sale triples the traffic to 900 a second, and the p99 jumps to 1.4 seconds. About 2% of checkouts hit the 2-second deadline and fail.',
        'That sentence is the **RED** view of the service: **R**ate (requests per second), **E**rrors (how many fail) and **D**uration (how long they take, as a percentile). RED tells you *that* users are hurting and *how much*. It does not yet tell you *why*.',
      ],
      callout: { kind: 'tip', text: 'Watch the p99, not the average. The average here only rose from 40 to 210 ms and hides the people waiting over a second.' },
      changes: ['~ Traffic 300/s → 900/s', '~ p99 80 ms → 1.4 s', '+ 2% of checkouts time out'],
      metrics: { rps: 900, p99: 1400, errors: 2, suspect: 'unknown' },
      scene: saleScene({
        mon: [
          { text: 'rate ×3', tone: 'amber', icon: 'trend' },
          { text: 'p99 1.4 s', tone: 'red', icon: 'alert' },
          { text: 'errors 2%', tone: 'red' },
        ],
      }),
    },
    {
      short: 'The guess',
      chapter: 'problem',
      title: 'The guess: add another server',
      body: [
        'The quick reaction is "it is slow, add a server". We start a second copy of the API behind the balancer. Each copy now does half the work: CPU drops from 31% to 16%.',
        'And the p99 gets *worse*, 1.4 s → 1.6 s. Each copy brought its own pool of 10 connections, so the database now runs 20 queries at once instead of 10, and every one of them takes longer. Both pools are still full.',
      ],
      callout: { kind: 'warn', text: 'A fix chosen before measuring is a guess. When the constraint is shared, more copies of the front end only push more work onto it.' },
      changes: ['+ Second API server', '~ CPU 31% → 16% per server', '~ Queries at once on the db 10 → 20', '~ p99 1.4 s → 1.6 s'],
      metrics: { rps: 900, p99: 1600, errors: 3, suspect: 'guessed: servers' },
      predict: { question: 'Will a second API server bring the p99 back down?', hint: 'Ask what both servers share.' },
      scene: {
        entities: {
          users: { ...shoppers(), x: 3, y: -15 },
          api: api({ x: -4, y: -5, load: 0.16, tags: [{ text: 'CPU 16%', tone: 'green' }] }),
          api2: { kind: 'server', x: 4, y: -6, label: 'checkout API 2', sub: 'Go · 4 vCPU', go: 'http.Server', load: 0.16, state: 'new', tags: [{ text: 'CPU 16%', tone: 'green' }] },
          pool: pool(10, { x: -4, y: 3, tags: [{ text: '10 / 10', tone: 'red' }] }),
          pool2: pool(10, { x: 4, y: 3, tags: [{ text: '10 / 10', tone: 'red' }] }),
          db: ordersDb(0.95, { x: -4, y: 15, state: 'hot', tags: [{ text: '20 queries at once', tone: 'red', icon: 'alert' }] }),
          mon: { ...dash([{ text: 'p99 1.6 s', tone: 'red', icon: 'alert' }]), x: 12, y: -5 },
        },
        links: {
          ua: { from: 'users', to: 'api' },
          ua2: { from: 'users', to: 'api2' },
          ap: { from: 'api', to: 'pool' },
          ap2: { from: 'api2', to: 'pool2' },
          pd: { from: 'pool', to: 'db' },
          p2d: { from: 'pool2', to: 'db' },
          am: { from: 'api', to: 'mon', style: 'dashed', via: [[-4, -1.5], [12, -1.5]] },
        },
        flows: [
          { route: ['ua', 'ap', 'pd'], rate: 1.3, back: true, pattern: ['slow', 'slow', 'req'] },
          { route: ['ua2', 'ap2', 'p2d'], rate: 1.3, back: true, pattern: ['slow', 'req', 'slow'] },
          { route: ['ua2'], kind: 'fail', rate: 0.3 },
        ],
      },
    },
    {
      short: 'USE method',
      chapter: 'technique',
      title: 'A checklist instead of a hunch',
      body: [
        'We roll the second server back and use a method. Brendan Gregg\'s **USE method** says: for *every* resource, check three things. **Utilization**: how busy is it? **Saturation**: is work waiting for it? **Errors**: is it failing?',
        'First list the resources one checkout touches, in order: the API\'s CPU, its memory and garbage collector, the `database/sql` connection pool, and the database itself (network and downstream APIs belong on the list too). Then walk the list. No skipping the ones that "cannot be it".',
      ],
      callout: { kind: 'insight', text: 'RED looks at requests and tells you where users feel pain. USE looks at resources and tells you which one is out of room. Use RED to notice, USE to locate.' },
      changes: ['− Second API server (rolled back)', '+ A resource list to walk', '~ Each resource: U ? S ? E ?'],
      metrics: { rps: 900, p99: 1400, errors: 2, suspect: 'checking' },
      scene: saleScene({
        api: [{ text: 'CPU: U? S? E?', icon: 'search' }, { text: 'memory: U? S? E?', icon: 'search' }],
        pool: [{ text: 'U? S? E?', icon: 'search' }],
        db: [{ text: 'U? S? E?', icon: 'search' }],
        mon: [{ text: 'USE checklist', icon: 'list' }],
      }),
    },
    {
      short: 'CPU, memory',
      chapter: 'technique',
      title: 'CPU and memory: crossed off',
      body: [
        '**CPU.** Utilization 31% of 4 cores. Saturation: no goroutines waiting long to run, no throttling from the container\'s CPU limit. Errors: none. A 30-second CPU profile is flat, with no function standing out.',
        '**Memory and GC.** The heap sits at 210 MB of a 1 GB limit, the garbage collector uses about 3% of the CPU and nothing has been killed for running out of memory. Both resources have room to spare.',
      ],
      callout: { kind: 'tip', text: 'Crossing a resource off is progress. Write it down: "CPU: U 31%, S none, E none". Your notes stop the next person from checking it again.' },
      changes: ['~ CPU: U 31%, S none, E none', '~ Memory: heap 210 MB / 1 GB, GC 3%', '~ Two resources crossed off'],
      metrics: { rps: 900, p99: 1400, errors: 2, suspect: 'not CPU or memory' },
      scene: saleScene({
        api: [
          { text: 'CPU 31%', tone: 'green', icon: 'check' },
          { text: 'GC 3% of CPU', tone: 'green', icon: 'check' },
          { text: 'heap 210 MB', tone: 'green' },
        ],
        pool: [{ text: 'U? S? E?', icon: 'search' }],
        db: [{ text: 'U? S? E?', icon: 'search' }],
        mon: [{ text: 'CPU profile: flat', tone: 'green', icon: 'activity' }],
      }),
      go: {
        code: `package main

import (
	"log"
	"net/http"
	_ "net/http/pprof" // registers /debug/pprof/* on http.DefaultServeMux
)

func main() {
	// A debug listener on localhost only. Never expose pprof publicly.
	go func() {
		log.Println(http.ListenAndServe("localhost:6060", nil))
	}()
	// ... the real API runs on its own mux and port ...
}`,
        caption: 'One blank import gives a running service profiling endpoints. `go tool pprof http://localhost:6060/debug/pprof/profile?seconds=30` records a CPU profile; `/debug/pprof/heap` and `/debug/pprof/goroutine` show memory and what every goroutine is doing.',
        lesson: 'l6-pprof-live',
      },
    },
    {
      short: 'The pool',
      chapter: 'technique',
      title: 'The pool: full, with a line in front',
      body: [
        'Next on the list is the connection pool, and here the numbers jump out. Utilization: 10 of 10 connections in use, all the time. Saturation: `WaitCount` climbs by hundreds every second and the average wait for a connection is 180 ms. Errors: the 2% timeouts are `context deadline exceeded` while still waiting for a connection.',
        'The goroutine profile agrees: about 160 goroutines are parked inside `database/sql`, waiting their turn. The API is idle *and* slow at the same time, because its requests are standing in a line.',
      ],
      callout: { kind: 'insight', text: 'Saturation is the strongest clue in USE. A busy resource may be fine; a resource with a line in front of it is where the time goes.' },
      changes: ['+ Pool: U 100%, S 160 waiting, E timeouts', '+ Line of parked goroutines', '~ Suspect: the connection pool'],
      metrics: { rps: 900, p99: 1400, errors: 2, suspect: 'conn pool' },
      predict: {
        question: 'CPU and memory are fine, yet checkouts are slow. Where are the requests spending their time?',
        hint: 'Look for a line, not a busy box.',
      },
      scene: foundScene([
        { text: '10 / 10 in use', tone: 'red', icon: 'alert' },
        { text: 'wait 180 ms', tone: 'red', icon: 'hourglass' },
      ]),
      go: {
        code: `func watchPool(ctx context.Context, db *sql.DB, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	var last sql.DBStats
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s := db.Stats()
			slog.Info("db pool",
				"in_use", s.InUse,
				"max_open", s.MaxOpenConnections,
				"waits", s.WaitCount-last.WaitCount,
				"wait_time", s.WaitDuration-last.WaitDuration,
			)
			last = s
		}
	}
}`,
        caption: '`db.Stats()` is the pool\'s USE report: `InUse` against `MaxOpenConnections` is utilization, `WaitCount` and `WaitDuration` are saturation. Both wait counters only grow, so log the change per tick.',
        lesson: 'b3-access-connection-pooling',
      },
    },
    {
      short: "Little's law",
      chapter: 'insight',
      title: 'Why the wait explodes',
      body: [
        "**Little's law**: items in a system = arrival rate × time each one spends there, or `L = λ × W`. A checkout holds a connection for about 11 ms. At 300 checkouts a second that is 300 × 0.011 ≈ 3.3 busy connections: 33% of the pool. At 900 a second it is 9.9 of 10: **99%**.",
        'Near 100%, waits stop growing gently and shoot up. In the simplest queue model, the wait in line is the service time × ρ / (1 − ρ), where ρ is utilization: about 1× at 50% busy, 9× at 90%, 99× at 99%. A pool with several connections holds out a little longer, then climbs just as steeply. The law works on the line too: 900 a second × 0.18 s of waiting ≈ 160 goroutines in it.',
      ],
      callout: { kind: 'tip', text: 'Little\'s law gives three levers: fewer arrivals (cache, shed load), less time per item (cheaper work) or more servers (a bigger pool). Pick the lever before you touch the code.' },
      changes: ['~ L = λ × W: 900/s × 11 ms ≈ 9.9 busy', '~ Pool utilization 33% → 99%', '~ Line ≈ 900/s × 0.18 s ≈ 160'],
      metrics: { rps: 900, p99: 1400, errors: 2, suspect: 'conn pool (99%)' },
      scene: foundScene([
        { text: 'L = λ × W', icon: 'hash' },
        { text: '900/s × 11 ms', icon: 'clock' },
        { text: 'ρ ≈ 99%', tone: 'red', icon: 'gauge' },
      ]),
    },
    {
      short: 'The database',
      chapter: 'technique',
      title: 'Why is each connection held so long?',
      body: [
        'The pool is where requests wait, but 11 ms per checkout is what fills it. So we finish the walk with the database. Utilization: CPU 55%. Saturation: 10 active queries, never more, because the pool caps them. Errors: none, no lock waits. The database has room.',
        'Its query statistics (Postgres `pg_stat_statements`) point at one query: "recent orders for this customer" averages 9 ms and uses most of the database\'s time. `EXPLAIN` shows a `Seq Scan on orders`: to return 5 rows it reads every order ever placed.',
      ],
      callout: { kind: 'insight', text: 'Two causes look the same from outside: too little capacity, or each job costing too much. Here it is the second.' },
      changes: ['~ DB: U 55%, S capped at 10, E none', '+ Slow query: 9 ms sequential scan', '~ Suspect: what fills the pool'],
      metrics: { rps: 900, p99: 1400, errors: 2, suspect: 'slow query' },
      scene: foundScene(
        [{ text: 'held 11 ms each', tone: 'amber', icon: 'clock' }],
        [
          { text: 'CPU 55%', tone: 'green' },
          { text: 'seq scan 9 ms', tone: 'amber', icon: 'search' },
        ],
        { inv: inventory() },
      ),
    },
    {
      short: 'Bigger pool?',
      chapter: 'tradeoff',
      title: 'The tempting fix: a bigger pool',
      body: [
        'The pool is full, so make it bigger: `SetMaxOpenConns(50)`. The line in Go disappears. But now about 27 sequential scans run at once, the database CPU goes from 55% to 97%, and each query slows from 9 ms to 28 ms. The p99 only improves to 1.2 s, and the inventory service, which shares this database, starts timing out too.',
        'We did not remove the line; we moved it into Postgres, where it is harder to see and hurts every client. It is the same thing the second server did. Each Postgres connection also costs the database memory, and `max_connections` caps how many it accepts at all.',
      ],
      callout: { kind: 'warn', text: 'A limit you keep hitting is often protecting something behind it. Find out what before you raise it.' },
      changes: ['~ MaxOpenConns 10 → 50', '− Line in the Go process', '~ DB CPU 55% → 97%, query 9 → 28 ms', '+ Inventory service slows down'],
      metrics: { rps: 900, p99: 1200, errors: 1.5, suspect: 'moved to the db' },
      predict: {
        question: 'What happens to the database if we raise the pool from 10 to 50 connections?',
        hint: 'The pool was capping how many slow queries run at once.',
      },
      scene: {
        entities: {
          users: shoppers(),
          api: api({ tags: [{ text: 'CPU 33%', tone: 'green' }] }),
          pool: pool(27, { sub: 'MaxOpenConns 50', capacity: 50, tags: [{ text: '27 / 50 in use', tone: 'amber' }] }),
          db: ordersDb(0.97, {
            state: 'hot',
            tags: [
              { text: 'CPU 97%', tone: 'red', icon: 'alert' },
              { text: '27 scans at once', tone: 'red' },
              { text: 'query 28 ms', tone: 'amber', icon: 'clock' },
            ],
          }),
          mon: dash([{ text: 'p99 1.2 s', tone: 'red', icon: 'alert' }]),
          inv: inventory({ state: 'slow', tags: [{ text: 'timeouts', tone: 'amber', icon: 'clock' }] }),
        },
        links: baseLinks({ di: { from: 'db', to: 'inv', fail: 0.15 } }),
        flows: [
          { route: ['ua', 'ap', 'pd'], rate: 2.6, back: true, kind: 'slow', speed: 0.6 },
          { route: ['di'], kind: 'slow', rate: 0.8, speed: 0.6, back: true },
          scrape,
        ],
      },
      go: {
        code: `db.SetMaxOpenConns(10) // a deliberate limit: protects the database
db.SetMaxIdleConns(10) // keep warm connections for the next burst
db.SetConnMaxLifetime(30 * time.Minute)

// The deadline also covers the wait for a free connection.
ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
defer cancel()
rows, err := db.QueryContext(ctx, recentOrdersSQL, customerID)
if err != nil {
	return fmt.Errorf("recent orders: %w", err)
}
defer rows.Close()`,
        caption: 'Pool size is a decision, not a default: the default for `SetMaxOpenConns` is 0, meaning unlimited. The context deadline counts the time spent waiting for a connection, which is where the 2% timeouts came from.',
        lesson: 'l5-database-sql-pitfalls',
      },
    },
    {
      short: 'Fix the cost',
      chapter: 'solution',
      title: 'Make the work cheaper',
      body: [
        'Put the pool back to 10 and attack the 11 ms instead. An index on `orders (customer_id, created_at DESC)`, built with `CREATE INDEX CONCURRENTLY` so writes keep flowing, turns the scan into an index lookup: 9 ms → 0.2 ms. A checkout now holds its connection for about 2 ms.',
        "Little's law again: 900 × 0.002 = 1.8 busy connections, 18% of the pool. The line empties, the timeouts stop and the p99 falls from 1.4 s to 95 ms. Database CPU drops from 55% to 12%, so the inventory service got faster too.",
      ],
      callout: { kind: 'tip', text: 'Relieve a bottleneck by making work cheaper first (an index, a cache, fewer round trips), then by adding capacity. Check the result with the same numbers you used to find it.' },
      changes: ['~ MaxOpenConns back to 10', '+ Index on (customer_id, created_at)', '~ Connection held 11 ms → 2 ms', '− Line of waiting goroutines', '~ p99 1.4 s → 95 ms'],
      metrics: { rps: 900, p99: 95, errors: 0, suspect: 'none at 900/s' },
      scene: {
        entities: {
          users: shoppers(),
          api: api({ tags: [{ text: 'CPU 30%', tone: 'green' }] }),
          pool: pool(2, { tags: [{ text: '2 / 10 in use', tone: 'green', icon: 'check' }, { text: 'wait 0 ms', tone: 'green' }] }),
          db: ordersDb(0.12, { tags: [{ text: 'CPU 12%', tone: 'green' }, { text: 'index scan 0.2 ms', tone: 'green', icon: 'check' }] }),
          mon: dash([{ text: 'p99 95 ms', tone: 'green', icon: 'check' }]),
          inv: inventory(),
        },
        links: baseLinks({ di: { from: 'db', to: 'inv' } }),
        flows: [...flowing(3), { route: ['di'], rate: 0.8, back: true }],
      },
    },
    {
      short: 'Look again',
      chapter: 'case',
      title: 'Look again: the bottleneck moves',
      body: [
        'Fixed means fixed *at this load*. Before the next sale we load test at 2,700 requests a second and walk the same list. The pool is at 54%, the database at 30%. The API\'s CPU is at 93%, goroutines now wait to be scheduled, and the CPU profile shows most of the time spent encoding JSON responses.',
        'A system is only as fast as its narrowest point. Widen that point and another one becomes the narrowest: this is the **theory of constraints**, and it is the method working, not failing. This time a second API server *is* the right fix, because the constraint is each server\'s own CPU, not something they share.',
      ],
      callout: { kind: 'insight', text: 'Stop when the next bottleneck sits beyond the load you need, with headroom to spare, not when nothing is left. Something is always the narrowest point.' },
      changes: ['~ Load test 900/s → 2,700/s', '~ Pool 18% → 54%, DB 12% → 30%', '+ API CPU 93%: the new constraint', '~ Profile: time in JSON encoding'],
      metrics: { rps: 2700, p99: 600, errors: 0.4, suspect: 'API CPU' },
      predict: {
        question: 'The query is fast now. Where will the next bottleneck show up as traffic keeps growing?',
        hint: 'Which resource does every request use that the servers do not share?',
      },
      scene: {
        entities: {
          users: shoppers(12, 'load test'),
          api: api({ load: 0.93, state: 'hot', tags: [{ text: 'CPU 93%', tone: 'red', icon: 'alert' }, { text: 'waiting to run', tone: 'amber', icon: 'hourglass' }] }),
          pool: pool(5, { tags: [{ text: '5 / 10 in use', tone: 'green' }] }),
          db: ordersDb(0.3, { tags: [{ text: 'CPU 30%', tone: 'green' }] }),
          mon: dash([{ text: 'profile: JSON', tone: 'amber', icon: 'activity' }, { text: 'p99 600 ms', tone: 'amber' }]),
          inv: inventory(),
        },
        links: baseLinks({ di: { from: 'db', to: 'inv' } }),
        flows: [
          { route: ['ua', 'ap', 'pd'], rate: 5, back: true, pattern: ['req', 'req', 'slow'] },
          { route: ['di'], rate: 0.8, back: true },
          scrape,
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Pin the symptom with RED. List every resource a request touches. Walk them with USE and look hardest for saturation, a line forming. Explain the line with Little\'s law. Relieve it by making work cheaper before raising limits, measure again, and expect the bottleneck to move.',
        'Here two API servers now carry 2,700 requests a second at a p99 of 110 ms, and every number on the dashboard says why. To find the next bottleneck before your users do, read **Load Testing & Capacity Planning**.',
      ],
      changes: ['+ Second API server, justified by data', '~ p99 600 ms → 110 ms at 2,700/s'],
      metrics: { rps: 2700, p99: 110, errors: 0, suspect: 'none at 2,700/s' },
      scene: {
        entities: {
          users: { ...shoppers(12, 'load test'), x: 3, y: -15 },
          api: api({ x: -4, y: -5, load: 0.47, tags: [{ text: 'CPU 47%', tone: 'green' }] }),
          api2: { kind: 'server', x: 4, y: -6, label: 'checkout API 2', sub: 'Go · 4 vCPU', go: 'http.Server', load: 0.47, tags: [{ text: 'CPU 47%', tone: 'green' }] },
          pool: pool(3, { x: -4, y: 3 }),
          pool2: pool(3, { x: 4, y: 3 }),
          db: ordersDb(0.3, { x: -4, y: 15, tags: [{ text: 'CPU 30%', tone: 'green' }] }),
          mon: { ...dash([{ text: 'p99 110 ms', tone: 'green', icon: 'check' }]), x: 12, y: -5 },
        },
        links: {
          ua: { from: 'users', to: 'api' },
          ua2: { from: 'users', to: 'api2' },
          ap: { from: 'api', to: 'pool' },
          ap2: { from: 'api2', to: 'pool2' },
          pd: { from: 'pool', to: 'db' },
          p2d: { from: 'pool2', to: 'db' },
          am: { from: 'api', to: 'mon', style: 'dashed', via: [[-4, -1.5], [12, -1.5]] },
        },
        flows: [
          { route: ['ua', 'ap', 'pd'], rate: 2.5, back: true },
          { route: ['ua2', 'ap2', 'p2d'], rate: 2.5, back: true },
          scrape,
        ],
      },
    },
  ],
  lessons: ['b5-perf-bottlenecks', 'b3-access-connection-pooling', 'l6-pprof-live', 'b3-exec-explain', 'b1-est-latency-throughput', 'l7-perf-monitoring'],
  goTakeaway:
    'In Go the resources on your USE list are concrete things you can read from inside the process. `net/http/pprof` and `runtime/metrics` cover CPU, scheduling and the garbage collector; `db.Stats()` reports the pool\'s `InUse`, `WaitCount` and `WaitDuration`; and every bounded thing you build yourself (a worker pool, a semaphore, a buffered channel where `len(ch)` approaches `cap(ch)`) is a place where a line can form. Give each one a metric, log it with `slog`, and put a `context` deadline on every wait so a full line turns into a fast, visible error instead of a silent pile-up.',
  modelNote:
    'A conceptual model: numbers are illustrative and rounded, Little\'s law is applied to averages, the queue formula is the simplest single-server model, the line of goroutines is drawn with fewer items than it holds, and packets are slowed down so you can follow them.',
  thinking: {
    model:
      'A slow system has one narrowest point: one resource out of room, with work queuing in front of it. Find that queue by measuring each resource in turn, relieve it, then look again, because the narrowest point moves.',
    questions: [
      'What exactly got worse, for whom and since when: rate, errors or duration?',
      'Which resources does one request touch, in order?',
      'For each one: how busy is it, is work waiting for it, is it failing?',
      'Where is the line, and who is waiting for what?',
      'Is the resource short of capacity, or is each piece of work too expensive?',
      'If I relieve this, what becomes the narrowest point next?',
    ],
    approach: [
      'Pin the symptom with RED on the request path, using a high percentile such as p99 rather than the average.',
      'List every resource in the path: CPU, memory and GC, pools, locks, the database, the network, downstream services.',
      'Walk the list with USE (utilization, saturation, errors) and write each result down; saturation is the strongest signal.',
      "Explain the numbers with Little's law before changing anything: does arrival rate × hold time come close to capacity?",
      'Change one thing, preferring cheaper work over bigger limits, and re-measure with the same numbers.',
      'Load test past today\'s peak to see where the bottleneck moves next.',
    ],
    rulesOfThumb: [
      'Saturation beats utilization: a resource at 70% with a line in front is a better clue than one at 95% with none.',
      'Past roughly 80% utilization, waits grow fast; keep headroom (resources with many parallel slots hold out a bit longer, then climb just as steeply).',
      'A limit you keep hitting (pool size, worker count) usually protects something behind it; ask what before raising it.',
      'If adding instances does not help, the constraint is shared: a database, a lock, a downstream API.',
    ],
    misconceptions: [
      { myth: 'Slow means we need more servers.', reality: 'More servers help only when the servers are the constraint. When a shared resource is, extra servers add load to it and can make things worse.' },
      { myth: 'Low CPU means the service is healthy.', reality: 'A service can be idle and slow at once: its goroutines are parked in a line, waiting for something else.' },
      { myth: 'Once the bottleneck is fixed, the system is fast.', reality: 'Some part is always the narrowest. Fixing one reveals the next; you stop when it sits beyond the load you need.' },
    ],
    models: ['find-the-bottleneck', 'everything-is-a-queue', 'measure-before-optimizing'],
  },
}
