import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const callers = (count = 6, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: -11, y: 0, count, label: 'Callers', sub: 'travel sites', ...extra,
})
const runq = (count: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'queue', x: -4, y: 0, label: 'Runnable goroutines', sub: 'waiting for a core', count, capacity: 12, ...extra,
})
const api = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 3, y: 0, label: 'Fares API', sub: '8 cores · 10 ms each', go: 'http.Server', load, ...extra,
})
const baseLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  uq: { from: 'users', to: 'q', ...extra.uq },
  qs: { from: 'q', to: 'api', ...extra.qs },
})
const traffic = (rate: number, extra = {}) => [{ route: ['uq', 'qs'], rate, back: true, ...extra }]
const loaded = (opts: { users: number; queue: number; load: number; rate: number; apiExtra?: Partial<SceneEntity> }): Scene => ({
  entities: { users: callers(opts.users), q: runq(opts.queue), api: api(opts.load, opts.apiExtra) },
  links: baseLinks(),
  flows: traffic(opts.rate),
})

export const story: Story = {
  id: 'latency-throughput',
  part: 'foundations',
  title: 'Latency & Throughput',
  summary: 'How long one request takes versus how many you can finish, and why averages hide the pain.',
  minutes: 12,
  level: 'beginner',
  metrics: [
    { id: 'rps', label: 'Throughput', unit: 'rps', good: 'high' },
    { id: 'util', label: 'CPU busy', unit: 'pct' },
    { id: 'p50', label: 'p50 latency', unit: 'ms', good: 'low' },
    { id: 'p99', label: 'p99 latency', unit: 'ms', good: 'low' },
  ],
  legend: ['req', 'res', { kind: 'slow', label: 'slow request' }, { kind: 'heavy', label: 'batch of rows' }, 'msg', 'retry'],
  goals: [
    { text: 'Latency and throughput are different questions', step: 0 },
    { text: 'Why latency shoots up near 100% busy', step: 2 },
    { text: 'Reading p50 and p99 instead of the average', step: 3 },
    { text: 'Finding the knee with an open-loop load test', step: 5 },
    { text: 'Distance puts a floor under latency', step: 6 },
    { text: 'Little’s Law: in flight = throughput × latency', step: 7 },
    { text: 'Fan-out tails, hedging and batching', step: 8 },
  ],
  steps: [
    {
      short: 'Two questions',
      chapter: 'setup',
      title: 'How fast, and how many?',
      body: [
        'Our Fares API prices a trip for travel sites. Each request needs about 10 ms of CPU, and the server has 8 cores, so it can finish roughly **800 requests per second**.',
        '**Latency** asks how long *one* request takes, from arrival to answer. **Throughput** asks how many requests finish *per second*. Right now 80 arrive each second, the CPU is 10% busy, and a typical request takes 11 ms.',
      ],
      callout: { kind: 'insight', text: 'Adding capacity raises the throughput ceiling. On a quiet server it does not make a single request any faster.' },
      metrics: { rps: 80, util: 10, p50: 11, p99: 24 },
      scene: loaded({ users: 2, queue: 0, load: 0.1, rate: 0.8 }),
    },
    {
      short: 'Busier',
      chapter: 'technique',
      title: 'More traffic, a short wait',
      body: [
        'A big partner goes live and traffic rises to 600 requests per second. Throughput follows it up: the server still keeps pace, now 75% busy.',
        'But arrivals are random, not evenly spaced. Sometimes several land together and all 8 cores are taken, so a request **waits** in Go’s run queue for a free core. That waiting is latency too.',
      ],
      callout: { kind: 'tip', text: '**Utilisation** is the share of time the CPU is busy. At 75%, a new request often finds every core occupied.' },
      changes: ['~ Arrivals 80 → 600 req/s', '~ CPU 10% → 75%', '+ A short queue forms', '~ p99 24 → 85 ms'],
      metrics: { rps: 600, util: 75, p50: 16, p99: 85 },
      scene: loaded({ users: 6, queue: 3, load: 0.75, rate: 3 }),
    },
    {
      short: 'Hockey stick',
      chapter: 'problem',
      title: 'The last 20% is the expensive part',
      predict: {
        question: 'Traffic grows about 29%, from 600 to 776 requests per second. Roughly how much do you expect p99 latency to grow?',
        hint: 'At 97% busy, how often does the queue get a chance to empty?',
      },
      body: [
        'Traffic climbs to 776 requests per second: 97% busy. Throughput rose by only 29% (600 → 776), but p50 grew almost nine times and p99 almost twenty. With so little spare time, each burst piles up behind the last one and the line rarely empties.',
        'Past 100% it gets worse: more arrives than can finish, the queue grows without limit and requests time out. Throughput stays stuck at 800 while latency keeps climbing. Worse, callers retry the timeouts, so the server spends its last cores on work nobody is still waiting for. A server that caps how many requests it runs at once and rejects the rest fast (a `503` with `Retry-After`) keeps serving the ones it accepts.',
      ],
      callout: { kind: 'warn', text: 'Latency grows slowly, then suddenly. Plan to run around 60–70% busy at peak and keep the rest as headroom.' },
      changes: ['~ Arrivals 600 → 776 req/s', '~ CPU 75% → 97%', '~ Queue 3 → 11 waiting', '~ p99 85 ms → 1.6 s'],
      metrics: { rps: 776, util: 97, p50: 140, p99: 1600 },
      scene: loaded({
        users: 9, queue: 11, load: 0.97, rate: 4,
        apiExtra: { state: 'hot', tags: [{ text: '97% busy', tone: 'red', icon: 'gauge' }] },
      }),
    },
    {
      short: 'Percentiles',
      chapter: 'technique',
      title: 'The average hides the slow ones',
      body: [
        'Back at 600 requests per second. The **average** latency is 24 ms, which looks fine, but it blends a few very slow requests in with many fast ones.',
        'So we sort all latencies and read **percentiles**. p50 (16 ms) is the time half the requests beat. p99 (85 ms) is the time only 1 in 100 exceeds. Those slow ones are real people.',
      ],
      callout: { kind: 'insight', text: 'A page that makes 20 backend calls hits at least one p99 on 1 − 0.99²⁰ ≈ **18%** of loads. The tail is what users feel.' },
      changes: ['~ Back to 600 req/s', '+ Occasional slow requests', '~ Mean 24 ms, p50 16 ms, p99 85 ms'],
      metrics: { rps: 600, util: 75, p50: 16, p99: 85 },
      scene: {
        ...loaded({ users: 6, queue: 3, load: 0.75, rate: 3 }),
        flows: traffic(3, { pattern: ['req', 'req', 'req', 'req', 'slow'] }),
      },
    },
    {
      short: 'Headroom',
      chapter: 'solution',
      title: 'Buy back latency with headroom',
      predict: {
        question: 'We double the cores while demand stays at 600 requests per second. Does throughput go up?',
        hint: 'Throughput can only count requests that actually arrive.',
      },
      body: [
        'We move to 16 cores. The same 600 requests per second now use only 38% of the capacity, the queue empties, and both p50 and p99 drop.',
        'Throughput did not change, because demand did not change. What changed is the spare capacity that soaks up bursts before they turn into waiting.',
      ],
      callout: { kind: 'tip', text: 'To lower latency under load, lower utilisation: add capacity, or make each request do less work.' },
      changes: ['~ 8 → 16 cores', '~ CPU 75% → 38%', '− Queue gone', '~ p99 85 → 30 ms'],
      metrics: { rps: 600, util: 38, p50: 11, p99: 30 },
      scene: loaded({ users: 6, queue: 0, load: 0.38, rate: 3, apiExtra: { sub: '16 cores · 10 ms each' } }),
    },
    {
      short: 'Load test',
      chapter: 'technique',
      title: 'Find the knee before your users do',
      body: [
        'How do we know the knee sits near 70% busy for *this* service? We measure it. A **load test** replays realistic traffic (the same mix of routes, payload sizes and cache hit rate as production) against a production-sized copy, then raises the rate in steps: 200, 400, 600, 800 requests per second, a few minutes each. At every step we record throughput, CPU and the p99.',
        'The generator must be **open loop**: it sends at a fixed rate whether or not answers come back, the way real users do. A closed-loop tool that waits for each reply before sending the next quietly slows down when the server does, so it never sees the queue and reports a p99 that is far too kind. This mistake is called *coordinated omission*.',
        'The result is a curve. Throughput rises in a straight line, then flattens; p99 stays flat, then turns up. Our safe capacity is the highest rate whose p99 still meets the target, minus a margin, and that number goes into the capacity plan and the autoscaler.',
      ],
      callout: { kind: 'tip', text: 'Record latency in a histogram (HDR or Prometheus buckets), never as an average of averages. Percentiles cannot be averaged across servers or time windows; merge the histograms, then read the percentile.' },
      changes: ['+ Open-loop load generator', '+ Step ramp: 200 → 800 req/s', '+ p99 target: 50 ms', '~ Safe capacity ≈ 650 req/s on 8 cores'],
      metrics: { rps: 650, util: 81, p50: 18, p99: 50 },
      scene: {
        entities: {
          lg: { kind: 'job', x: -12, y: -1, label: 'Load generator', sub: 'open loop · step ramp', tags: [{ text: '+200 req/s per step', tone: 'blue', icon: 'trend' }] },
          q: runq(4),
          api: api(0.81, { sub: 'prod-sized copy', tags: [{ text: 'knee ≈ 650 req/s', tone: 'amber', icon: 'gauge' }] }),
          mon: { kind: 'monitor', x: 3, y: 8, label: 'Latency histogram', sub: 'p50 · p99 per step', tags: [{ text: 'p99 target 50 ms', tone: 'green', icon: 'activity' }] },
        },
        links: { lq: { from: 'lg', to: 'q' }, qs: { from: 'q', to: 'api' }, am: { from: 'api', to: 'mon', style: 'dashed' } },
        flows: [
          { route: ['lq', 'qs'], rate: 3.5, back: true },
          { route: ['am'], kind: 'msg', rate: 0.8 },
        ],
      },
    },
    {
      short: 'Distance',
      chapter: 'insight',
      title: 'Some latency no server can remove',
      body: [
        'A partner in Frankfurt calls our API in Mumbai, about 6,500 km away. Light in optical fibre covers roughly 200 km per millisecond, so a round trip (13,000 km) can never take less than about **65 ms**. Real routes are longer: here it is about 110 ms.',
        'Our server is just as fast as before. These callers still see 11 + 110 ms at p50, and no amount of cores changes that.',
      ],
      callout: { kind: 'tip', text: 'To beat distance, move the answer closer: a cache or CDN near the caller, or a second region.' },
      changes: ['~ Callers in Frankfurt', '+ ≈ 110 ms per round trip', '~ p50 for them 11 → 121 ms'],
      metrics: { rps: 600, util: 38, p50: 121, p99: 160 },
      scene: {
        entities: {
          users: callers(6, { x: -17, label: 'Callers', sub: 'Frankfurt' }),
          q: runq(0),
          api: api(0.38, { sub: '16 cores · Mumbai' }),
        },
        links: baseLinks({ uq: { label: '≈ 110 ms round trip' } }),
        flows: traffic(2.5, { speed: 0.45 }),
      },
    },
    {
      short: 'In flight',
      chapter: 'technique',
      title: 'Little’s Law: how much is in flight',
      predict: {
        question: 'The pool has 50 connections and every query now takes 0.5 s. What is the most requests per second the API can serve?',
        hint: 'In flight = throughput × latency. Solve for throughput.',
      },
      body: [
        'One rule ties the numbers together: **in flight = throughput × latency**. At 600 requests per second and 15 ms each, about 9 requests are in progress at any moment, each holding a goroutine and maybe a database connection.',
        'Now Postgres slows down and each query takes 0.5 s. Turn the rule around: 50 connections ÷ 0.5 s = **100 requests per second**, at most. 600 arrive, 100 finish, the rest wait for a connection. The CPU is nearly idle and the service is drowning.',
      ],
      callout: { kind: 'insight', text: 'A slow dependency does not just add latency. Through Little’s Law it eats your pools and caps your throughput.' },
      changes: ['+ Postgres pool: 50 connections', '~ Query 2 ms → 500 ms', '~ Throughput 600 → 100 req/s', '~ CPU 38% → 6%'],
      metrics: { rps: 100, util: 6, p50: 2400, p99: 5000 },
      scene: {
        entities: {
          users: callers(8),
          q: runq(12, { label: 'Waiting for a conn', sub: 'goroutines blocked', state: 'hot' }),
          api: api(0.06, { sub: '16 cores' }),
          db: { kind: 'db', x: 10, y: 0, label: 'Postgres', state: 'slow', load: 0.6, tags: [{ text: 'pool 50 / 50', tone: 'red', icon: 'lock' }, { text: '500 ms', tone: 'amber', icon: 'hourglass' }] },
        },
        links: { ...baseLinks(), sd: { from: 'api', to: 'db' } },
        flows: [...traffic(1), { route: ['uq'], rate: 2.5, kind: 'retry' }, { route: ['sd'], kind: 'slow', rate: 1, back: true, speed: 0.5 }],
      },
      go: {
        code: `db.SetMaxOpenConns(50) // at most 50 queries in flight
db.SetMaxIdleConns(50) // keep them open between bursts
db.SetConnMaxIdleTime(5 * time.Minute)

// Little's Law: 50 connections ÷ 0.5 s per query = 100 queries/s at most.
// A deadline stops callers from waiting forever for a free connection.
ctx, cancel := context.WithTimeout(r.Context(), 300*time.Millisecond)
defer cancel()
var price int64
err := db.QueryRowContext(ctx,
	"SELECT price FROM fares WHERE route = $1", route,
).Scan(&price)`,
        caption: 'The pool size is a concurrency limit. Multiply your expected query time by your request rate to see how many connections you really need.',
        lesson: 'l5-connection-pooling',
      },
    },
    {
      short: 'Fan-out',
      chapter: 'problem',
      title: 'One page, fifty servers, one slow',
      predict: {
        question: 'Each shard is slow 1% of the time and the page waits for all 50. Roughly what share of searches wait on a slow shard?',
        hint: 'First work out the chance that all 50 are fast: 0.99 multiplied by itself 50 times.',
      },
      body: [
        'The database is healthy again. Our search page asks **50** index shards in parallel and must wait for the slowest. Each shard answers in 8 ms 99% of the time, and in 200 ms the other 1%.',
        'With 50 of them, 1 − 0.99⁵⁰ ≈ **39%** of searches wait on somebody’s slow moment. A rare tail on one server becomes the normal case for the page.',
      ],
      callout: { kind: 'tip', text: '**Hedged requests**: if a shard has not answered by its p95, ask a replica too and take whichever answers first. Cancel the loser.' },
      changes: ['+ 50 index shards (4 shown)', '~ Page waits for the slowest', '~ Page p99 ≈ one shard’s tail'],
      metrics: { rps: 600, util: 38, p50: 25, p99: 210 },
      scene: {
        entities: {
          users: callers(6),
          api: api(0.38, { x: -3, label: 'Search API', sub: 'fans out to 50' }),
          s1: { kind: 'search', x: 7, y: -7, label: 'Shard 1', sub: '8 ms' },
          s2: { kind: 'search', x: 7, y: -2, label: 'Shard 2', sub: '8 ms' },
          s3: { kind: 'search', x: 7, y: 3, label: 'Shard 3', state: 'slow', sub: '200 ms this time', tags: [{ text: 'slow', tone: 'amber', icon: 'clock' }] },
          s4: { kind: 'search', x: 7, y: 8, label: 'Shard 50', sub: '8 ms' },
        },
        links: {
          ua: { from: 'users', to: 'api' },
          a1: { from: 'api', to: 's1' }, a2: { from: 'api', to: 's2' }, a3: { from: 'api', to: 's3' }, a4: { from: 'api', to: 's4' },
        },
        flows: [
          { route: ['ua'], rate: 1.2, back: true },
          { route: [['a1', 'a2', 'a4']], pick: 'rr', rate: 3, back: true },
          { route: ['a3'], kind: 'slow', rate: 1, back: true, speed: 0.4 },
        ],
      },
      go: {
        code: `func hedged(ctx context.Context, after time.Duration,
	call func(ctx context.Context, replica int) (Result, error)) (Result, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel() // stops whichever call is still running
	type out struct {
		r   Result
		err error
	}
	ch := make(chan out, 2) // buffered: the loser never blocks
	try := func(replica int) {
		r, err := call(ctx, replica)
		ch <- out{r, err}
	}
	go try(0)
	select {
	case o := <-ch:
		return o.r, o.err
	case <-time.After(after):
		go try(1) // first replica is slow: ask another
	}
	o := <-ch
	return o.r, o.err
}`,
        caption: 'Wait up to `after` (say the p95), then race a second replica. Cancelling the context stops the slower call; the buffered channel means no goroutine leaks.',
        lesson: 'l4-select-timeouts',
      },
    },
    {
      short: 'Batching',
      chapter: 'tradeoff',
      title: 'Batching: more throughput, a little more latency',
      body: [
        'Every priced fare is also logged for analytics. Inserting one row per statement, Postgres manages about **3,000 rows per second**: most of the cost is the round trip and per-statement overhead, not the data.',
        'So a goroutine collects events from a channel and writes up to 200 rows in one statement, at least every 20 ms. Throughput jumps to about **40,000 rows per second**, and each event waits up to 20 ms longer before it is stored.',
      ],
      callout: { kind: 'warn', text: 'Batching trades latency for throughput. Good for logs, metrics and imports; wrong when a person is waiting for that exact write.' },
      changes: ['+ chan Event and a batcher goroutine', '~ 1 row → up to 200 rows per insert', '~ 3,000 → 40,000 rows/s', '~ Each event waits ≤ 20 ms'],
      metrics: { rps: 40000, util: 38, p50: 12, p99: 24 },
      scene: {
        entities: {
          api: api(0.38, { x: -10, label: 'Fares API', sub: 'emits events' }),
          ch: { kind: 'channel', x: -3, y: 0, label: 'events', go: 'chan Event', count: 7, capacity: 10 },
          batcher: { kind: 'goroutine', x: 3, y: 0, label: 'batcher', sub: '200 rows or 20 ms', tags: [{ text: 'batching', tone: 'violet', icon: 'layers' }] },
          db: { kind: 'db', x: 10, y: 0, label: 'Postgres', sub: 'events table', load: 0.3 },
        },
        links: { ac: { from: 'api', to: 'ch' }, cb: { from: 'ch', to: 'batcher' }, bd: { from: 'batcher', to: 'db' } },
        flows: [
          { route: ['ac', 'cb'], kind: 'msg', rate: 5 },
          { route: ['bd'], kind: 'heavy', rate: 0.6 },
        ],
      },
      go: {
        code: `func batcher(ctx context.Context, events <-chan Event, flush func([]Event)) {
	const size = 200
	tick := time.NewTicker(20 * time.Millisecond)
	defer tick.Stop()
	batch := make([]Event, 0, size)
	send := func() {
		if len(batch) > 0 {
			flush(batch)
			batch = make([]Event, 0, size)
		}
	}
	for {
		select {
		case e := <-events:
			if batch = append(batch, e); len(batch) == size {
				send()
			}
		case <-tick.C:
			send()
		case <-ctx.Done():
			send()
			return
		}
	}
}`,
        caption: 'Flush when the batch is full or when the ticker fires, whichever comes first. The ticker bounds the extra latency; the size bounds memory.',
        lesson: 'l4-select-timeouts',
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Latency is time per request; throughput is requests per second. Latency shoots up as utilisation nears 100%, so keep headroom. Watch p99, not the average. Distance adds latency no server can remove. In flight = throughput × latency, which sizes your pools and shows how a slow dependency caps throughput. Fan-out turns rare tails into common ones; batching buys throughput with latency.',
        'Next, we use these numbers before anything exists: **Napkin Math**.',
      ],
      metrics: { rps: 600, util: 38, p50: 11, p99: 30 },
      scene: loaded({ users: 6, queue: 0, load: 0.38, rate: 3, apiExtra: { sub: '16 cores · 10 ms each' } }),
    },
  ],
  lessons: ['b1-est-latency-throughput', 'b5-scale-queues-backpressure', 'l5-connection-pooling', 'l4-select-timeouts', 'b1-cs-memory-latency'],
  goTakeaway:
    'In Go, every in-flight request is a goroutine, so Little’s Law tells you how many you will have and how many database connections they will want: size `db.SetMaxOpenConns` from rate × query time, and give every call a `context.WithTimeout` so a slow dependency cannot hold goroutines forever. Measure latency as a histogram and report percentiles rather than an average. When throughput matters more than per-item latency, a goroutine with a `select` over a channel and a `time.Ticker` makes a simple, bounded batcher.',
  thinking: {
    model: 'Every service is a queue. Latency is work time plus waiting time, and waiting grows slowly, then explodes as the busy share nears 100%. Throughput is how fast work leaves; Little’s Law (in flight = throughput × latency) ties the two together.',
    questions: [
      'Which question am I answering: how long one request takes, or how many finish per second?',
      'How busy is the bottleneck resource at peak, and how close is that to the knee?',
      'What does the p99 look like, and how many tail-prone calls does one user action make?',
      'How much of the latency is distance or a dependency that no extra core can fix?',
      'What is in flight right now, and which pool or limit will run out first?',
    ],
    approach: [
      'Split latency into parts: network round trips, waiting in queues, and actual work.',
      'Find the bottleneck resource and its utilisation at peak, not on average.',
      'Use Little’s Law to size pools and concurrency limits from rate × time.',
      'Load test with an open-loop generator to find the knee, and set capacity below it.',
      'Watch percentiles from merged histograms, and alert on the p99 against a target.',
    ],
    rulesOfThumb: [
      'Plan to run the bottleneck at 60–70% busy at peak; less if traffic is very bursty.',
      'A page making N parallel calls sees roughly N times the per-call tail rate, until N gets large.',
      'If latency rises while CPU falls, look for a full pool or a slow dependency, not a slow server.',
      'Batch when nobody waits on the individual item; never batch the write a user is staring at.',
    ],
    misconceptions: [
      { myth: 'A faster average means users are happier.', reality: 'Users feel the tail. A good mean can hide a p99 that ruins one page load in five.' },
      { myth: 'More servers make each request faster.', reality: 'Capacity only removes waiting. On an idle server, or against distance, it changes nothing.' },
    ],
    models: ['everything-is-a-queue', 'tails-not-averages', 'find-the-bottleneck'],
  },
  modelNote: 'A conceptual model: all numbers are illustrative and rounded, real queueing depends on how bursty arrivals are, and packets are slowed down so you can follow them.',
}
