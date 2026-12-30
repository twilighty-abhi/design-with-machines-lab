import type { Incident } from '../../types/practice.ts'
import type { Scene, SceneEntity } from '../../types/story.ts'

// A hotel search API in Go. Each search asks a pricing service for live prices,
// waits up to 300 ms, and shows results without prices if pricing is late.
type E = Partial<SceneEntity>

const travellers = (x: E = {}): SceneEntity => ({ kind: 'users', x: 0, y: -12, count: 8, label: 'Travellers', sub: 'searching hotels', ...x })
const api = (load: number, x: E = {}): SceneEntity => ({ kind: 'server', x: 0, y: -5, label: 'search API', sub: 'Go, 4 GB limit', go: 'http.Server', load, ...x })
const pricing = (x: E = {}): SceneEntity => ({ kind: 'service', x: 9, y: 3, label: 'pricing', sub: '400 ms+ at peak', state: 'slow', load: 0.6, ...x })
const senders = (x: E = {}): SceneEntity => ({ kind: 'goroutine', x: -7, y: 4, label: 'pricing goroutines', go: 'ch <- res', ...x })
const metrics = (x: E = {}): SceneEntity => ({ kind: 'monitor', x: -10, y: -6, label: 'metrics', sub: 'runtime.NumGoroutine', ...x })

interface Opts { api?: E; apiLoad?: number; senders?: E; metrics?: E; pricing?: E; late?: number }

const scene = (o: Opts): Scene => ({
  entities: {
    travellers: travellers(),
    api: api(o.apiLoad ?? 0.5, o.api),
    pricing: pricing(o.pricing),
    senders: senders(o.senders),
    metrics: metrics(o.metrics),
  },
  links: {
    ua: { from: 'travellers', to: 'api' },
    as: { from: 'api', to: 'senders', style: 'dashed', label: 'go quote()' },
    sp: { from: 'senders', to: 'pricing', via: [[-7, 9], [9, 9]], fail: o.late ?? 0 },
    ma: { from: 'metrics', to: 'api', style: 'beat' },
  },
  flows: [
    { route: ['ua'], rate: 2.5, back: true },
    { route: ['as', 'sp'], rate: 1.6, kind: 'slow', back: true },
    { route: ['ma'], rate: 0.5, kind: 'ping', bounce: true },
  ],
})

const leaking: Opts = {
  apiLoad: 0.8,
  api: { state: 'hot', tags: [{ text: 'memory 3.1 / 4 GB', tone: 'red', icon: 'alert' }] },
  senders: { state: 'hot', tags: [{ text: '1.4M blocked', tone: 'red', icon: 'lock' }, { text: 'chan send, forever', tone: 'red', icon: 'hourglass' }] },
  metrics: { tags: [{ text: 'goroutines climbing', tone: 'red', icon: 'trend' }] },
  late: 0.35,
}

export const item: Incident = {
  id: 'goroutine-leak',
  kind: 'incident',
  title: 'The service that eats its own memory',
  blurb: 'Memory and goroutine count climb all day until the kernel kills the pod. Then it starts again.',
  part: 'go-service',
  level: 'intermediate',
  minutes: 4,
  legend: ['req', 'res', { kind: 'slow', label: 'pricing call' }, { kind: 'ping', label: 'metrics scrape' }, { kind: 'fail', label: 'answer too late' }],
  gauges: [
    { key: 'gr', label: 'Goroutines' },
    { key: 'mem', label: 'Memory in use' },
    { key: 'oom', label: 'OOM kills per week' },
    { key: 'p99', label: 'Search p99' },
  ],
  brief: [
    'The Go search API starts a goroutine per search to fetch prices: `go func() { ch <- quote(ids) }()` on an **unbuffered** `ch`, then `select`s on `ch` or `time.After(300 * time.Millisecond)`. If pricing is late, the handler returns results without prices. The pricing call uses `context.Background()`.',
    'After each restart, memory climbs from 400 MB to the 4 GB limit in about a day and the pod is OOM-killed, about six times a week. The goroutine graph never comes down. A goroutine profile (`/debug/pprof/goroutine?debug=1`) shows **1.4 million goroutines** parked in `chan send` at `search.go:57`. At peak, about a third of pricing calls take longer than 300 ms.',
  ],
  ask: 'What do you do?',
  start: {
    scene: scene(leaking),
    values: { gr: ['1.4M, climbing', 'bad'], mem: ['3.1 of 4 GB', 'bad'], oom: ['6', 'bad'], p99: ['950 ms', 'warn'] },
  },
  options: [
    {
      text: 'Raise the pod\'s memory limit from 4 GB to 16 GB',
      verdict: 'bad',
      title: 'A bigger bucket under the same leak',
      why: [
        'Each stuck goroutine keeps its stack and everything it references (the request, the price slice) reachable, so none of it is garbage. With four times the room, the pod now dies every three or four days instead of every day, at four times the cost.',
        'It also gets slower as it fills: the garbage collector scans every live goroutine\'s stack on each cycle, so millions of parked goroutines make every GC cycle more expensive and p99 creeps up.',
      ],
      scene: scene({
        ...leaking,
        api: { sub: 'Go, 16 GB limit', state: 'hot', tags: [{ text: 'memory 12 / 16 GB', tone: 'red', icon: 'alert' }, { text: 'cost ×4', tone: 'amber', icon: 'trend' }] },
        senders: { state: 'hot', tags: [{ text: '5.6M blocked', tone: 'red', icon: 'lock' }] },
      }),
      values: { gr: ['5.6M, climbing', 'bad'], mem: ['12 of 16 GB', 'bad'], oom: ['2', 'warn'], p99: ['1.8 s', 'bad'] },
      see: { story: 'go-goroutines-under-load', step: 6 },
    },
    {
      text: 'Tune the GC: GOGC=50 and GOMEMLIMIT=3.5GiB',
      verdict: 'bad',
      title: 'The GC works harder and frees nothing',
      why: [
        'GC tuning trades CPU for memory, but only for memory that is *garbage*. Everything the stuck goroutines hold is still reachable, so the collector cannot free it no matter how often it runs.',
        'As the live heap approaches the soft limit, the GC runs almost nonstop; the runtime caps it at roughly half the CPU so the program can still make progress. Requests slow to a crawl, and the pod is OOM-killed anyway when the live heap passes 4 GB.',
      ],
      scene: scene({
        ...leaking,
        apiLoad: 0.98,
        api: { state: 'hot', tags: [{ text: 'GC ~50% of CPU', tone: 'red', icon: 'refresh' }, { text: 'memory 3.4 / 4 GB', tone: 'red', icon: 'alert' }] },
      }),
      values: { gr: ['1.4M, climbing', 'bad'], mem: ['3.4 of 4 GB', 'bad'], oom: ['6', 'bad'], p99: ['2.4 s', 'bad'] },
      see: { story: 'go-goroutines-under-load', step: 6 },
    },
    {
      text: 'Restart the pods every night with a scheduled rollout',
      verdict: 'ok',
      title: 'A bandage: fine for a week, not a fix',
      why: [
        'A rolling restart at 03:00 clears the stuck goroutines before memory runs out, so OOM kills stop on a normal day. As a stopgap while the real fix ships, that is reasonable, as long as the rollout drains connections gracefully.',
        'But the leak rate follows pricing\'s slowness. On a slow day, such as a sale or a pricing incident, it leaks five times faster and the pods die before 03:00. Memory still swings every day, and the bug is still in the code.',
      ],
      scene: scene({
        ...leaking,
        apiLoad: 0.6,
        api: { state: 'ok', tags: [{ text: 'restarts 03:00', tone: 'amber', icon: 'refresh' }, { text: 'up to 2.2 GB', tone: 'amber', icon: 'alert' }] },
        senders: { state: 'slow', tags: [{ text: 'up to 900k blocked', tone: 'amber', icon: 'lock' }] },
        metrics: { tags: [{ text: 'sawtooth graph', tone: 'amber', icon: 'activity' }] },
      }),
      values: { gr: ['0 → 900k daily', 'warn'], mem: ['up to 2.2 GB', 'warn'], oom: ['0, until a slow day', 'warn'], p99: ['700 ms by evening', 'warn'] },
      see: { story: 'go-graceful-shutdown', step: 6 },
    },
    {
      text: 'Give the result channel a buffer of 1, pass a context with the 300 ms deadline to the pricing call, and select on ctx.Done()',
      verdict: 'best',
      title: 'That is the fix: every goroutine can always finish',
      why: [
        'The leak was a send nobody would ever receive. With a buffer of one, the goroutine\'s single send always succeeds, even after the handler has given up, so it exits and its memory becomes garbage. Passing the request\'s context with the 300 ms deadline also tells the pricing client to stop waiting, so late calls end at the deadline instead of minutes later.',
        'Goroutines go flat at about 2,300, memory sits near 380 MB, and p99 drops because the GC has far less to scan. Add an alert on `runtime.NumGoroutine()` climbing for an hour, and a leak check in tests (for example the goleak package) so the next one fails CI.',
      ],
      scene: scene({
        apiLoad: 0.35,
        api: { tags: [{ text: 'memory 380 MB', tone: 'green', icon: 'check' }] },
        senders: { tags: [{ text: 'buffer 1: always exits', tone: 'green', icon: 'check' }], go: 'chan result (cap 1)' },
        metrics: { tags: [{ text: 'goroutines flat', tone: 'green', icon: 'activity' }] },
        pricing: { tags: [{ text: 'cancelled at 300 ms', tone: 'blue', icon: 'timer' }] },
        late: 0.3,
      }),
      values: { gr: ['2.3k, flat', 'good'], mem: ['380 MB, flat', 'good'], oom: ['0', 'good'], p99: ['320 ms', 'good'] },
      see: { story: 'go-goroutines-under-load', step: 7 },
      go: {
        code: `func (h *Handler) prices(ctx context.Context, ids []string) ([]Price, bool) {
	ctx, cancel := context.WithTimeout(ctx, 300*time.Millisecond)
	defer cancel() // tells the pricing call to stop when we stop waiting

	type result struct {
		p   []Price
		err error
	}
	ch := make(chan result, 1) // room for the one send: it never blocks
	go func() {
		p, err := h.pricing.Quote(ctx, ids)
		ch <- result{p, err}
	}()

	select {
	case r := <-ch:
		return r.p, r.err == nil
	case <-ctx.Done():
		return nil, false // show results without prices
	}
}`,
        caption: 'Before, `ch` was unbuffered and the call used `context.Background()`, so a late answer blocked its goroutine forever. Now the send always has room and the call is cancelled with the request.',
        lesson: 'l4-goroutine-leaks',
      },
    },
  ],
  thinking: [
    'Does memory come back after a traffic peak, or only after a restart? A line that only climbs is a leak.',
    'What is each stuck goroutine waiting on, and who was supposed to unblock it?',
    'Is this memory garbage the GC could free, or still reachable?',
    'Does this change remove the cause, or only push the crash further away?',
    'What metric or test would have caught this before production?',
  ],
  takeaway: 'Every goroutine needs a guaranteed way to finish. A send on an unbuffered channel after the receiver has gone blocks forever, and no amount of memory or GC tuning frees what is still reachable: give the send room or select on `ctx.Done()`, and pass the context down.',
  lessons: ['l4-goroutine-leaks', 'l6-pprof-live', 'l4-context-cancel', 'l6-gc-retention'],
}
