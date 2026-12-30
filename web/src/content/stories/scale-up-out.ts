import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A Go ticketing API for concerts. Capacities and prices are illustrative.
const users = (count: number, label: string): SceneEntity => ({ kind: 'users', x: 0, y: -12, count, label })
const box = (label: string, sub: string, load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 0, y: 0, label, sub, go: 'http.Server', load, ...extra,
})
const node = (x: number, name: string, load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x, y: 3, label: name, sub: '16 vCPU', go: 'http.Server', load, ...extra,
})
const lb = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'lb', x: 0, y: -5, label: 'Load balancer', ...extra })
const db = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'db', x: 0, y: 10, label: 'Postgres', sub: 'seats and orders', load: 0.3, ...extra })
const scaler = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'monitor', x: 14, y: -8, label: 'Autoscaler', sub: 'target CPU 60%', ...extra,
})

/** Four nodes; pass per-node overrides. */
const fleet = (load: number, o: Record<string, Partial<SceneEntity>> = {}) => ({
  a: node(-9, 'API 1', load, o.a),
  b: node(-3, 'API 2', load, o.b),
  c: node(3, 'API 3', load, o.c),
  d: node(9, 'API 4', load, o.d),
})
const outLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ul: { from: 'users', to: 'lb' },
  la: { from: 'lb', to: 'a', via: [[-9, -5]], ...extra.la },
  lb2: { from: 'lb', to: 'b', via: [[-3, -5]], ...extra.lb2 },
  lc: { from: 'lb', to: 'c', via: [[3, -5]], ...extra.lc },
  ld: { from: 'lb', to: 'd', via: [[9, -5]], ...extra.ld },
})
const spread = (rate: number, links = ['la', 'lb2', 'lc', 'ld']) => [{ route: ['ul', links], pick: 'rr' as const, rate, back: true }]
const single = (u: SceneEntity, server: SceneEntity, rate: number, fail?: number): Scene => ({
  entities: { users: u, a: server },
  links: { ua: { from: 'users', to: 'a', fail } },
  flows: [{ route: ['ua'], rate, back: true }],
})

export const story: Story = {
  id: 'scale-up-out',
  part: 'scaling',
  title: 'Vertical vs Horizontal',
  summary: 'Buy a bigger machine or add more machines, and why autoscaling follows the demand curve.',
  minutes: 10,
  level: 'beginner',
  metrics: [
    { id: 'rps', label: 'Arriving', unit: 'rps' },
    { id: 'cpu', label: 'CPU busy', unit: 'pct' },
    { id: 'p99', label: 'p99 latency', unit: 'ms', good: 'low' },
    { id: 'errors', label: 'Errors', unit: 'pct', good: 'low' },
    { id: 'cost', label: 'Cost / month', unit: 'usd', good: 'low' },
  ],
  legend: ['req', 'res', 'fail', { kind: 'ping', label: 'metrics / probe' }],
  goals: [
    { text: 'What an overloaded server looks like', step: 1 },
    { text: 'Scaling up, and why it stops paying off', step: 2 },
    { text: 'Scaling out removes the ceiling and the single point of failure', step: 5 },
    { text: 'Autoscaling, its delay, and scheduled scaling', step: 6 },
    { text: 'Scaling in safely: drain first, scale in slowly', step: 8 },
    { text: 'Why the database scales differently, and how scale-out moves the bottleneck', step: 10 },
  ],
  steps: [
    {
      short: 'One box',
      chapter: 'setup',
      title: 'A ticketing API on one machine',
      body: [
        'Our concert ticketing API is one Go binary on a 4 vCPU machine. Load tests say it can serve about **500 requests per second** before something runs out: CPU, memory, disk or network.',
        'Today 40 requests per second arrive. The CPU idles at 8% and p99 is 45 ms.',
      ],
      callout: { kind: 'insight', text: 'A server’s **capacity** is the request rate it can sustain before its scarcest resource runs out.' },
      metrics: { rps: 40, cpu: 8, p99: 45, errors: 0, cost: 120 },
      scene: single(users(2, 'fans'), box('Ticket API', '4 vCPU · 500 req/s max', 0.08), 0.6),
    },
    {
      short: 'Overload',
      chapter: 'problem',
      title: 'A big tour is announced',
      body: [
        'A famous band announces a tour and links to us. 900 requests per second arrive at a machine that can finish 500. The CPU pins at 100%, requests queue for a core, p99 climbs to 4 seconds and many requests time out.',
        'We need more capacity. There are two very different ways to get it.',
      ],
      callout: { kind: 'warn', text: 'Overload looks like: CPU near 100%, growing queues, rising latency, then timeouts and errors.' },
      changes: ['~ Arrivals 40 → 900 req/s', '~ CPU 8% → 100%', '~ p99 45 ms → 4 s', '+ Timeouts'],
      metrics: { rps: 900, cpu: 100, p99: 4000, errors: 40, cost: 120 },
      scene: single(users(8, 'fans'), box('Ticket API', '4 vCPU · 500 req/s max', 1, { state: 'hot', tags: [{ text: '100% CPU', tone: 'red', icon: 'alert' }] }), 4, 0.4),
    },
    {
      short: 'Scale up',
      chapter: 'solution',
      title: 'Way 1: a bigger machine',
      body: [
        'We move to a 16 vCPU machine. That is **vertical scaling**, or *scaling up*. No code changes, nothing new to operate. Capacity grows to about 2,000 requests per second and the CPU sits at 45%.',
        'Go helps: it runs goroutines on as many OS threads as `GOMAXPROCS` allows, and that defaults to the CPUs the process may use. A bigger box is used automatically.',
      ],
      callout: { kind: 'tip', text: 'Scale up first while it is cheap and simple. Many services never need more than one well-sized machine and a spare.' },
      changes: ['~ 4 vCPU → 16 vCPU', '~ CPU 100% → 45%', '~ Errors 40% → 0%', '~ Cost $120 → $480 / month'],
      metrics: { rps: 900, cpu: 45, p99: 60, errors: 0, cost: 480 },
      scene: single(users(8, 'fans'), box('Ticket API', '16 vCPU · 2k req/s max', 0.45, { tags: [{ text: 'scaled up', tone: 'green', icon: 'trend' }] }), 3),
      go: {
        code: `func main() {
	// GOMAXPROCS defaults to the CPUs this process may use. On Linux,
	// since Go 1.25, that also respects a container's CPU limit.
	slog.Info("starting",
		"cpus", runtime.NumCPU(),
		"gomaxprocs", runtime.GOMAXPROCS(0), // 0 reads it without changing it
	)
	srv := &http.Server{Addr: ":8080", Handler: routes()}
	log.Fatal(srv.ListenAndServe())
}`,
        caption: 'Log the CPU count at startup. If `gomaxprocs` is lower than you expected, your bigger machine or container limit is not doing what you think.',
        lesson: 'l4-gomaxprocs',
      },
    },
    {
      short: 'The ceiling',
      chapter: 'tradeoff',
      title: 'Bigger stops paying off',
      predict: {
        question: 'We move from 16 to 64 vCPU, four times the cores. Does capacity grow four times, from 2,000 to 8,000 requests per second?',
        hint: 'Every request updates stats behind the same mutex.',
      },
      body: [
        'The tour sells well and traffic reaches 5,000 requests per second. We move to 64 vCPU, four times the cores, but capacity only rises to about 5,500, not 8,000. Every request updates stats behind **one mutex**, so cores wait for each other, and they share one disk and one network card.',
        'This is **Amdahl’s law** in action: the part of the work that must run one at a time limits the speed-up, however many cores you add. The top sizes also cost more per core, there is a largest machine you can buy, and each move is a migration with a restart.',
      ],
      callout: { kind: 'warn', text: 'Vertical scaling has a hard ceiling, and the work that cannot run in parallel sets a lower one.' },
      changes: ['~ Arrivals 900 → 5,000 req/s', '~ 16 → 64 vCPU', '~ Capacity only ≈ 5,500 req/s', '~ Cost $480 → $2,300 / month'],
      metrics: { rps: 5000, cpu: 91, p99: 400, errors: 0, cost: 2300 },
      scene: single(users(10, 'fans'), box('Ticket API', '64 vCPU · 5.5k req/s max', 0.91, { state: 'hot', tags: [{ text: 'one hot lock', tone: 'amber', icon: 'lock' }] }), 4),
      go: {
        code: `// Before: every request on every core queues for one lock.
type Stats struct {
	mu   sync.Mutex
	hits map[string]int
}

// After: one atomic counter per route. The map is built at startup
// and only read afterwards, so the hot path takes no lock.
type RouteStats struct {
	hits atomic.Int64
}

var stats = map[string]*RouteStats{
	"/events":  {},
	"/tickets": {},
}

func record(route string) {
	if s, ok := stats[route]; ok {
		s.hits.Add(1)
	}
}`,
        caption: 'Removing shared locks from the hot path is what lets a bigger machine help. Profile first: the mutex profile in `pprof` shows where goroutines wait.',
        lesson: 'l6-concurrency-contention',
      },
    },
    {
      short: 'One failure',
      chapter: 'problem',
      title: 'And it is all on one machine',
      body: [
        'Then a bad kernel update reboots the machine in a loop. However big it is, it is still one machine, and everything stops: 100% errors.',
        'A part whose failure takes the whole system down is a **single point of failure**.',
      ],
      callout: { kind: 'warn', text: 'One box, however large, is always one failure away from a full outage.' },
      changes: ['− Ticket API down', '~ Errors 0% → 100%'],
      metrics: { rps: 5000, cpu: 0, p99: 0, errors: 100, cost: 2300 },
      scene: {
        entities: { users: users(10, 'fans'), a: box('Ticket API', '64 vCPU', 0, { state: 'down', tags: [{ text: 'down', tone: 'red', icon: 'alert' }] }) },
        links: { ua: { from: 'users', to: 'a', style: 'cut' } },
        flows: [{ route: ['ua'], kind: 'fail', rate: 3 }],
      },
    },
    {
      short: 'Scale out',
      chapter: 'solution',
      title: 'Way 2: more machines',
      predict: {
        question: 'Four servers share 5,000 requests per second and each can handle 2,000. If one fails, how busy are the other three?',
      },
      body: [
        'Instead, we run **four** 16 vCPU machines with the same Go binary, behind a load balancer that spreads the requests. That is **horizontal scaling**, or *scaling out*. Capacity is 4 × 2,000 = 8,000 requests per second, at $1,920 a month: cheaper than the one 64 vCPU box.',
        'If one fails, three carry the load at 83% busy. Need more? Add a fifth. There is no ceiling in sight, but the servers must be interchangeable: nothing about a user may live on just one of them. Sizing for one failure has a name, **N+1**: enough servers that losing any one still leaves capacity for the peak.',
      ],
      callout: { kind: 'insight', text: 'Scaling out turns "the server is down" into "one of four servers is down".' },
      changes: ['~ 1 large → 4 medium servers', '+ Load balancer', '~ CPU ≈ 63% each', '~ Cost $2,300 → $1,920 / month'],
      metrics: { rps: 5000, cpu: 63, p99: 70, errors: 0, cost: 1920 },
      scene: {
        entities: { users: users(10, 'fans'), lb: lb({ state: 'new' }), ...fleet(0.63) },
        links: outLinks(),
        flows: spread(4.5),
      },
    },
    {
      short: 'Autoscale',
      chapter: 'technique',
      title: 'Autoscaling follows the day',
      body: [
        'Traffic follows the clock: about 6,000 requests per second in the evening, 800 at night. Four servers at night sit nearly idle, and we pay for them anyway.',
        'An **autoscaler** watches a metric, here average CPU, and adds or removes servers to keep it near 60%. At night it scales *in* to 2 (never 1, so one can still fail); in the evening it scales back *out*. Averaged over the day we pay about $1,250 a month instead of $1,920.',
      ],
      callout: { kind: 'tip', text: 'Common signals: CPU, request rate per server, or queue depth. Always set a minimum and a maximum.' },
      changes: ['+ Autoscaler (min 2, max 12)', '~ Night: 800 req/s on 2 servers', '− API 3 and API 4 removed', '~ Cost ≈ $1,250 / month'],
      metrics: { rps: 800, cpu: 20, p99: 50, errors: 0, cost: 1250 },
      scene: {
        entities: {
          users: users(3, 'fans at night'),
          lb: lb(),
          ...fleet(0.2, { c: { state: 'ghost', load: 0 }, d: { state: 'ghost', load: 0 } }),
          scaler: scaler({ tags: [{ text: '2 of 2–12', icon: 'gauge' }] }),
        },
        links: { ...outLinks({ lc: { style: 'off' }, ld: { style: 'off' } }), sm: { from: 'scaler', to: 'lb', style: 'dashed' } },
        flows: [...spread(1.4, ['la', 'lb2']), { route: ['sm'], kind: 'ping', rate: 0.4, bounce: true }],
      },
    },
    {
      short: 'Lag',
      chapter: 'tradeoff',
      title: 'Autoscaling reacts, it does not predict',
      predict: {
        question: 'Traffic climbs from 800 to 6,000 requests per second in about three minutes. Will the autoscaler have new servers ready in time?',
        hint: 'Add up how long it waits to be sure, plus how long a server takes to boot and warm up.',
      },
      body: [
        'The evening ramp arrives faster than usual. The autoscaler needs a minute or two of high CPU before it acts, and a new server then takes a few minutes to boot, connect and warm up.',
        'Meanwhile three servers face 6,000 requests per second, exactly their capacity. p99 jumps and a few requests fail. The new server must not get traffic until it is really ready, which is what a **readiness check** is for.',
      ],
      callout: { kind: 'warn', text: 'Keep some headroom even with autoscaling: it covers the minutes before new servers are ready.' },
      changes: ['~ Arrivals 800 → 6,000 req/s', '+ API 4 booting, not ready yet', '~ 3 servers ≈ 100% busy', '~ p99 50 → 900 ms'],
      metrics: { rps: 6000, cpu: 97, p99: 900, errors: 2, cost: 1250 },
      scene: {
        entities: {
          users: users(9, 'fans'),
          lb: lb(),
          ...fleet(0.97, {
            a: { state: 'hot' }, b: { state: 'hot' }, c: { state: 'hot' },
            d: { state: 'new', load: 0.05, tags: [{ text: 'warming up', tone: 'amber', icon: 'hourglass' }] },
          }),
          scaler: scaler({ tags: [{ text: 'scaling 3 → 4', tone: 'amber', icon: 'trend' }] }),
        },
        links: { ...outLinks({ ld: { style: 'dashed' } }), sm: { from: 'scaler', to: 'lb', style: 'dashed' } },
        flows: [...spread(4.5, ['la', 'lb2', 'lc']), { route: ['ld'], kind: 'ping', rate: 0.6, bounce: true }],
      },
      go: {
        code: `var ready atomic.Bool

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if !ready.Load() {
			http.Error(w, "warming up", http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusOK)
	})
	go func() {
		warmUp() // open DB connections, load seat maps into memory
		ready.Store(true)
	}()
	log.Fatal(http.ListenAndServe(":8080", mux))
}`,
        caption: 'The load balancer or Kubernetes polls `/readyz` and sends traffic only after it returns 200, so a half-started instance never sees users.',
        lesson: 'l7-k8s-probes-shutdown',
      },
    },
    {
      short: 'Scale in',
      chapter: 'technique',
      title: 'Scaling in without dropping anyone',
      body: [
        'Late at night traffic falls to 1,500 requests per second and the autoscaler removes API 4. Killing it outright would cut off the requests it is still serving. So removal is a sequence: the load balancer stops sending it **new** requests, the Go process gets SIGTERM, `http.Server.Shutdown` waits for in-flight requests to finish (with a deadline, say 30 s), and only then does the machine go away.',
        'The autoscaler also needs brakes. If it removes a server the moment CPU dips and adds one the moment it rises, it **flaps**: servers churn, caches stay cold and every boot costs money. So scale out fast, scale in slowly: a cooldown after each change and a stabilisation window (say 10 minutes of low load) before removing anything.',
      ],
      callout: { kind: 'tip', text: 'Test scale-in under load before you trust it: ramp traffic down in a load test and check that the error rate stays at zero while servers leave.' },
      changes: ['~ Arrivals 6,000 → 1,500 req/s', '~ API 4 draining: no new requests', '+ Scale-in cooldown: 10 min', '~ Errors 2% → 0%'],
      metrics: { rps: 1500, cpu: 25, p99: 50, errors: 0, cost: 1250 },
      scene: {
        entities: {
          users: users(4, 'fans, late night'),
          lb: lb(),
          ...fleet(0.25, { d: { state: 'ghost', load: 0.05, tags: [{ text: 'draining · 7 in flight', tone: 'amber', icon: 'hourglass' }] } }),
          scaler: scaler({ tags: [{ text: 'scaling 4 → 3', icon: 'trend' }, { text: 'cooldown 10 min', icon: 'timer' }] }),
        },
        links: { ...outLinks({ ld: { style: 'off' } }), sm: { from: 'scaler', to: 'lb', style: 'dashed' } },
        flows: [...spread(2, ['la', 'lb2', 'lc']), { route: ['sm'], kind: 'ping', rate: 0.4, bounce: true }],
      },
    },
    {
      short: 'Ticket drop',
      chapter: 'case',
      title: 'Case: tickets go on sale at 10:00',
      body: [
        'The tour’s tickets go on sale at 10:00 sharp, and we expect about 15,000 requests per second within seconds. Waiting for CPU to rise would be minutes too late.',
        'Because the time is known, we use **scheduled scaling**: at 09:45 the minimum goes to 10 servers, 20,000 requests per second of capacity. At 10:00 they run at 75% and nobody notices. For spikes nobody predicted, keep headroom, and rate-limit beyond what you can serve.',
      ],
      callout: { kind: 'tip', text: 'Pre-scale for launches, sales and broadcasts. The autoscaler handles the drift; you handle the cliffs.' },
      changes: ['+ Scheduled scale-out at 09:45', '~ 2 → 10 servers (4 shown)', '~ 15,000 req/s at 75% busy'],
      metrics: { rps: 15000, cpu: 75, p99: 120, errors: 0, cost: 1300 },
      scene: {
        entities: {
          users: users(12, 'fans at 10:00'),
          lb: lb({ tags: [{ text: '10 servers', icon: 'layers' }] }),
          ...fleet(0.75),
          scaler: scaler({ sub: 'scheduled 09:45 → 10', tags: [{ text: 'pre-scaled', tone: 'green', icon: 'clock' }] }),
        },
        links: { ...outLinks(), sm: { from: 'scaler', to: 'lb', style: 'dashed' } },
        flows: spread(6),
      },
    },
    {
      short: 'Data tier',
      chapter: 'insight',
      title: 'The database does not copy so easily',
      predict: {
        question: 'The API scaled out by starting more copies. Why not start nine more Postgres servers the same way?',
        hint: 'Where does each order and seat actually live?',
      },
      body: [
        'Ten API servers, one Postgres. The API scaled out easily because it keeps no data of its own. The database *is* the data: you cannot just start nine more and spread writes across them.',
        'Scaling out also moved the bottleneck. Each API server keeps a pool of up to 50 connections, so ten servers can open 500, more than this Postgres is configured to accept. Every new API copy adds load *and* connections to the one thing we cannot copy. Cap the pool per server so the fleet total fits, or put a connection pooler in between.',
        'So databases are usually scaled **up** first, on a larger instance, then helped with caching and read replicas, and only split into shards when one primary truly cannot keep up.',
      ],
      callout: { kind: 'insight', text: 'Stateless tiers scale out; stateful tiers scale up first. Most real systems do both.' },
      changes: ['~ Postgres CPU 30% → 82%', '+ 10 servers × 50 conns = 500', '~ API tier still healthy'],
      metrics: { rps: 15000, cpu: 75, p99: 260, errors: 0, cost: 1300 },
      scene: {
        entities: {
          users: users(12, 'fans at 10:00'),
          lb: lb({ tags: [{ text: '10 servers', icon: 'layers' }] }),
          ...fleet(0.75),
          db: db({ load: 0.82, state: 'hot', tags: [{ text: 'one primary', tone: 'amber', icon: 'database' }] }),
        },
        links: { ...outLinks(), ad: { from: 'a', to: 'db' }, bd: { from: 'b', to: 'db' }, cd: { from: 'c', to: 'db' }, dd: { from: 'd', to: 'db' } },
        flows: [...spread(4), { route: [['ad', 'bd', 'cd', 'dd']], pick: 'rr', rate: 3, back: true }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap: up, then out',
      body: [
        'Scaling up means a bigger machine: no code changes, but a ceiling, rising prices at the top, contention, and one point of failure. Scaling out means more machines: no ceiling, a failure costs a fraction, and you can autoscale, but servers must be interchangeable and something must spread the traffic. Scale out fast and in slowly, drain before removing, pre-scale for known spikes, and watch what the extra copies do to the database.',
        'That "something" is the next story: **Load Balancing**.',
      ],
      metrics: { rps: 5000, cpu: 63, p99: 70, errors: 0, cost: 1920 },
      scene: { entities: { users: users(10, 'fans'), lb: lb(), ...fleet(0.63) }, links: outLinks(), flows: spread(4.5) },
    },
  ],
  lessons: ['b5-strat-vertical-horizontal', 'b5-strat-stateless-autoscaling', 'l4-gomaxprocs', 'l6-concurrency-contention', 'b6-cloud-compute', 'l7-k8s-probes-shutdown'],
  goTakeaway:
    'A Go service scales up almost for free: the scheduler spreads goroutines over `GOMAXPROCS` threads, which defaults to the CPUs available (container limits included on Linux since Go 1.25), as long as you keep shared locks off the hot path. To scale out, the same binary must be disposable: no user state in memory or on local disk, a `/readyz` handler that reports when warm-up is done, and `http.Server.Shutdown` on SIGTERM so scale-in drains instead of dropping requests.',
  thinking: {
    model: 'Capacity comes from a bigger box or more boxes. A bigger box is simple until it hits a ceiling or fails; more boxes remove both limits but only work for parts that hold no state, and they push the load down to whatever you cannot copy.',
    questions: [
      'Which resource runs out first on one machine, and was that measured with a load test?',
      'Is the work parallel, or does a lock, a disk or one write path serialise it?',
      'What happens to users if this one machine dies right now?',
      'Does any server hold state that ties a user to it?',
      'How fast does demand change compared with how fast new capacity becomes ready?',
      'What does each extra copy add downstream: connections, writes, cost?',
    ],
    approach: [
      'Load test one instance to find its real capacity and its scarcest resource.',
      'Scale up while it is cheap and simple, and remove contention so the extra cores help.',
      'Before scaling out, make instances interchangeable: state out of memory and local disk, readiness and graceful shutdown in.',
      'Size for N+1 at peak, autoscale between a minimum and maximum, and pre-scale for known events.',
      'Follow the extra load downstream and fix the next bottleneck, usually the database.',
    ],
    rulesOfThumb: [
      'Scale up first; scale out when you hit the ceiling, need to survive one failure, or demand swings a lot.',
      'Never run fewer than two instances of anything users depend on.',
      'Scale out fast, scale in slowly, and always drain before removing.',
      'Autoscaling handles drift over minutes; cliffs you know about need scheduled scaling.',
    ],
    misconceptions: [
      { myth: 'Twice the cores means twice the throughput.', reality: 'Only for work that runs in parallel. Shared locks, disks and networks cap the gain (Amdahl’s law).' },
      { myth: 'With autoscaling you never need spare capacity.', reality: 'New servers take minutes to become ready. Headroom covers the gap, and scheduled scaling covers known spikes.' },
    ],
    models: ['simplest-thing-then-evolve', 'where-is-the-state', 'find-the-bottleneck'],
  },
  modelNote: 'A conceptual model: capacities, prices and timings are illustrative, real autoscalers have more settings, and packets are slowed down so you can follow them.',
}
