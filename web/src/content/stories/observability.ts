import type { Scene, SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A food-delivery app. "Place order" goes gateway → orders → restaurants + courier dispatch.
type Tags = SceneEntity['tags']
const svc = (x: number, y: number, label: string, sub: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x, y, label, sub, load: 0.4, ...extra,
})
const system = (o: { gw?: Tags; orders?: Tags; rest?: Tags; dispatch?: Tags; db?: Partial<SceneEntity>; dispatchState?: SceneEntity['state']; mon?: Partial<SceneEntity> | null } = {}): Scene['entities'] => {
  const e: Scene['entities'] = {
    shoppers: { kind: 'users', x: -1, y: -12, count: 8, label: 'Hungry customers' },
    gw: { kind: 'gateway', x: 0, y: -6, label: 'API gateway', tags: o.gw },
    orders: svc(2, -2, 'orders', 'Go service', { go: 'http.Server', tags: o.orders }),
    rest: svc(-9, 0, 'restaurants', 'menus, opening hours', { tags: o.rest }),
    dispatch: svc(11, -4, 'dispatch', 'finds a courier', { tags: o.dispatch, state: o.dispatchState }),
    db: { kind: 'db', x: 7, y: 6, label: 'couriers db', sub: 'Postgres', load: 0.5, ...o.db },
  }
  if (o.mon !== null) e.mon = { kind: 'monitor', x: -7, y: 6, label: 'Telemetry', sub: 'metrics, logs, traces', ...o.mon }
  return e
}
const links = (withMon: boolean, extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ug: { from: 'shoppers', to: 'gw' },
  gwo: { from: 'gw', to: 'orders' },
  or: { from: 'orders', to: 'rest' },
  od: { from: 'orders', to: 'dispatch', ...extra.od },
  dd: { from: 'dispatch', to: 'db', ...extra.dd },
  ...(withMon ? {
    t1: { from: 'orders', to: 'mon', via: [[0, 6]], style: 'dashed' as const },
    t2: { from: 'rest', to: 'mon', style: 'dashed' as const },
  } : {}),
})
const traffic = (slowDb: boolean): SceneFlow[] => [
  { route: ['ug', 'gwo'], rate: 2.4, back: true },
  { route: ['or'], rate: 1.2, back: true },
  { route: ['od', 'dd'], rate: 1.2, back: true, kind: slowDb ? 'slow' : 'req', speed: slowDb ? 0.5 : 1 },
]
const telemetry: SceneFlow[] = [
  { route: ['t1'], rate: 0.8, kind: 'msg' },
  { route: ['t2'], rate: 0.6, kind: 'msg' },
]
const slowScene = (o: Parameters<typeof system>[0] = {}, extra: SceneFlow[] = []): Scene => ({
  entities: system(o),
  links: links(o.mon !== null),
  flows: [...traffic(true), ...(o.mon !== null ? telemetry : []), ...extra],
})

export const story: Story = {
  id: 'observability',
  part: 'reliability',
  title: 'Observability',
  summary: 'Metrics tell you something is wrong, traces show where, logs say why.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'avg', label: 'Average latency', unit: 'ms', good: 'low' },
    { id: 'p99', label: 'p99 latency', unit: 'ms', good: 'low' },
    { id: 'errors', label: 'Errors', unit: 'pct', good: 'low' },
    { id: 'budget', label: 'Error budget left', unit: 'pct', good: 'high' },
  ],
  legend: ['req', 'res', { kind: 'slow', label: 'slow query' }, { kind: 'mine', label: 'the traced order' }, { kind: 'msg', label: 'telemetry' }, { kind: 'ping', label: 'synthetic probe' }, 'fail'],
  goals: [
    { text: 'Why averages hide slow requests, and how percentiles help', step: 1 },
    { text: 'RED metrics for services, USE metrics for resources', step: 2 },
    { text: 'Distributed traces and trace context propagation', step: 3 },
    { text: 'Structured logs that join up with traces', step: 4 },
    { text: 'SLIs, SLOs, error budgets and burn-rate alerts', step: 6 },
    { text: 'Actionable alerts, runbooks and black-box probes', step: 7 },
    { text: 'Mitigate first, then a blameless post-mortem', step: 8 },
  ],
  steps: [
    {
      short: 'Slow where?',
      chapter: 'problem',
      title: '"Placing an order is slow"',
      body: [
        'Reviews say the app hangs on "Place order". An order touches the gateway, the orders service, restaurants, courier dispatch and a Postgres database.',
        'You can see the slow packets in this diagram. The team cannot. Every machine\'s CPU graph looks fine, the average latency looks fine, and nobody knows which of five places to start.',
      ],
      callout: { kind: 'warn', text: 'If customers find a problem before your dashboards do, you are flying blind.' },
      metrics: { avg: 240, p99: 3800, errors: 0.3, budget: '—' },
      scene: slowScene({ mon: null, gw: [{ text: 'CPU 20%', tone: 'gray' }], orders: [{ text: 'CPU 30%', tone: 'gray' }], dispatch: [{ text: 'CPU 25%', tone: 'gray' }] }),
    },
    {
      short: 'Percentiles',
      chapter: 'technique',
      title: 'Averages hide the pain',
      predict: { question: 'The average order takes 240 ms. Can any customer be waiting more than 3 seconds?', hint: 'An average mixes thousands of fast requests with a few very slow ones.' },
      body: [
        'The average is 240 ms, which sounds fine. But sort every request by duration: the middle one (**p50**) takes 180 ms, and the one at the 99th percentile (**p99**) takes 3.8 seconds. One customer in a hundred waits almost four seconds, and the average barely notices.',
        'It is worse than one in a hundred. A screen that makes 20 backend calls hits at least one p99-slow call with probability 1 − 0.99²⁰ ≈ **18%**. Tail latency is what users actually feel.',
      ],
      callout: { kind: 'insight', text: 'You cannot average percentiles across servers. Record latency into **histograms** and compute percentiles from the merged buckets.' },
      changes: ['~ Looking at p50 / p99, not the average'],
      metrics: { avg: 240, p99: 3800, errors: 0.3, budget: '—' },
      scene: slowScene({ mon: null, orders: [{ text: 'p50 180 ms', tone: 'green' }, { text: 'p99 3.8 s', tone: 'red', icon: 'clock' }] }),
    },
    {
      short: 'RED + USE',
      chapter: 'technique',
      title: 'Metrics: RED for services, USE for resources',
      body: [
        'Every service records three numbers per route, the **RED** method: **R**ate (requests per second), **E**rrors (share that failed) and **D**uration (a latency histogram). A dashboard shows them side by side, and the slow path jumps out: restaurants is fast, dispatch has a p99 of 3.4 s.',
        'For resources such as machines, disks and connection pools, use **USE**: **U**tilisation, **S**aturation (work waiting) and **E**rrors. The couriers database is at 94% CPU with 35 queries waiting for a connection.',
      ],
      callout: { kind: 'warn', text: 'Keep metric labels low-cardinality: route, status code, region. A label like user id creates millions of time series. Per-user detail belongs in logs and traces.' },
      changes: ['+ RED metrics on every service', '+ USE metrics on the database', '~ Suspect: dispatch → couriers db'],
      metrics: { avg: 240, p99: 3800, errors: 0.3, budget: '—' },
      scene: slowScene({
        mon: { state: 'new', tags: [{ text: 'dashboards', icon: 'activity' }] },
        rest: [{ text: 'p99 90 ms', tone: 'green' }],
        dispatch: [{ text: 'p99 3.4 s', tone: 'red', icon: 'clock' }],
        db: { load: 0.94, state: 'hot', tags: [{ text: 'CPU 94%', tone: 'red' }, { text: '35 waiting', tone: 'amber', icon: 'hourglass' }] },
        dispatchState: 'slow',
      }),
      go: {
        code: `type recorder struct {
	http.ResponseWriter
	code int
}

func (r *recorder) WriteHeader(code int) {
	r.code = code
	r.ResponseWriter.WriteHeader(code)
}

func red(route string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &recorder{ResponseWriter: w, code: http.StatusOK}
		next.ServeHTTP(rec, r)
		reqDur.WithLabelValues(route, strconv.Itoa(rec.code)).
			Observe(time.Since(start).Seconds())
	})
}`,
        caption: 'One middleware gives all three RED numbers: `reqDur` is a Prometheus `HistogramVec` labelled by route and status, so its count is the rate, the 5xx share is the error rate and its buckets give the percentiles.',
        lesson: 'l7-metrics-prometheus',
      },
    },
    {
      short: 'Trace',
      chapter: 'technique',
      title: 'Traces: follow one order everywhere',
      body: [
        'A **distributed trace** records each step of one request as a **span**: a name, a start time and a duration. All spans share one trace id and point at their parent, so they draw as a waterfall.',
        'Follow the highlighted order: `POST /orders` 3.4 s, of which `dispatch.nearby` is 3.0 s, of which one SQL query, `SELECT … FROM couriers`, is 2.9 s. Not the network, not restaurants: one query.',
        'The id travels between services in the W3C `traceparent` header. Each service reads it from the incoming request and adds it to every outgoing one.',
      ],
      callout: { kind: 'tip', text: 'Tracing every request is expensive at scale, so systems **sample**: keep, say, 1 in 100 normal traces but every slow or failed one.' },
      changes: ['+ Trace context propagated across services', '~ 2.9 s of 3.4 s is one courier query'],
      metrics: { avg: 240, p99: 3800, errors: 0.3, budget: '—' },
      scene: slowScene(
        {
          orders: [{ text: 'POST /orders 3.4 s', icon: 'search' }],
          dispatch: [{ text: 'nearby 3.0 s', tone: 'red', icon: 'clock' }],
          db: { tags: [{ text: 'SELECT 2.9 s', tone: 'red', icon: 'database' }] },
          dispatchState: 'slow',
          mon: { tags: [{ text: 'trace waterfall', icon: 'list' }] },
        },
        [{ route: ['ug', 'gwo', 'od', 'dd'], rate: 0.4, kind: 'mine', back: true, speed: 0.6 }],
      ),
      go: {
        code: `// Server: read the incoming traceparent and start a span per request.
handler := otelhttp.NewHandler(mux, "orders")

// Client: inject traceparent into every outgoing request.
client := &http.Client{
	Transport: otelhttp.NewTransport(http.DefaultTransport),
	Timeout:   2 * time.Second,
}

// Inside a handler: a child span around the part you care about.
ctx, span := tracer.Start(r.Context(), "dispatch.nearby")
defer span.End()
couriers, err := dispatch.Nearby(ctx, pickup)`,
        caption: 'With OpenTelemetry\'s `otelhttp` wrappers, propagation is two lines. Passing `ctx` down is what links child spans to their parent, the same `ctx` that carries deadlines.',
        lesson: 'l7-otel-instrumentation',
      },
    },
    {
      short: 'Logs',
      chapter: 'technique',
      title: 'Logs: the reason, line by line',
      body: [
        'Metrics said where, the trace said which query. Logs say **why**. Because every log line carries the trace id, you can pull exactly the lines for this order out of millions.',
        'Postgres\'s slow-query log shows the courier query scanning the whole table. The deploy log shows yesterday\'s migration rebuilt the `couriers` table and did not recreate its location index.',
        'Logs are also the most expensive signal to keep. Use levels on purpose, never log passwords, tokens or card numbers, and choose retention up front: for example a week searchable, then cheaper storage for longer.',
      ],
      callout: { kind: 'tip', text: 'Log structured key-value pairs (JSON), not sentences. Then "all errors for trace 4bf9… in dispatch" is a filter, not a regex hunt.' },
      changes: ['+ trace_id on every log line', '~ Cause: index missing after migration'],
      metrics: { avg: 240, p99: 3800, errors: 0.3, budget: '—' },
      scene: slowScene({
        dispatch: [{ text: 'trace_id in logs', icon: 'file' }],
        dispatchState: 'slow',
        db: { state: 'hot', load: 0.94, tags: [{ text: 'seq scan', tone: 'red', icon: 'search' }, { text: 'index missing', tone: 'red', icon: 'alert' }] },
        mon: { tags: [{ text: 'logs by trace', icon: 'filter' }] },
      }),
      go: {
        code: `func (h *Handler) placeOrder(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	log := h.log.With(
		"trace_id", trace.SpanContextFromContext(ctx).TraceID().String(),
		"route", "POST /orders",
	)
	start := time.Now()
	couriers, err := h.dispatch.Nearby(ctx, h.pickup(r))
	if err != nil {
		log.ErrorContext(ctx, "nearby couriers failed", "err", err)
		http.Error(w, "please try again", http.StatusServiceUnavailable)
		return
	}
	log.InfoContext(ctx, "nearby couriers",
		slog.Int("count", len(couriers)),
		slog.Duration("took", time.Since(start)))
}`,
        caption: '`h.log` is a `*slog.Logger` built on `slog.NewJSONHandler`. `With` attaches the trace id once, so every line from this request can be joined with its trace.',
        lesson: 'l7-logging-production',
      },
    },
    {
      short: 'Fix it',
      chapter: 'solution',
      title: 'Fix it, and prove it',
      body: [
        'With the cause known, the fix is small: recreate the location index (concurrently, so the table is not locked) and add a check to the migration review.',
        'The same telemetry proves it worked. Dispatch\'s p99 falls, database CPU drops to 35%, and order p99 goes from 3.8 s to 420 ms. Time from "where do we start?" to cause: about twenty minutes.',
      ],
      callout: { kind: 'insight', text: 'Metrics tell you something is wrong, traces show where, logs explain why. Each one alone leaves you guessing.' },
      changes: ['+ Location index recreated', '~ couriers db CPU 94% → 35%', '~ Order p99 3.8 s → 420 ms'],
      metrics: { avg: 150, p99: 420, errors: 0.1, budget: '—' },
      scene: {
        entities: system({ dispatch: [{ text: 'p99 180 ms', tone: 'green' }], db: { load: 0.35, tags: [{ text: 'index scan', tone: 'green', icon: 'check' }] } }),
        links: links(true),
        flows: [...traffic(false), ...telemetry],
      },
    },
    {
      short: 'SLOs',
      chapter: 'technique',
      title: 'Page on what users feel',
      predict: { question: 'The SLO allows 0.5% of orders to fail. In the last hour, 7% failed. How many times faster than allowed is the budget burning?', hint: 'Divide the failure rate you see by the failure rate you are allowed.' },
      body: [
        'Paging someone for "CPU above 80%" fires all the time and often means nothing. Alert on **symptoms** instead. Pick an **SLI**, a number users feel: the share of order requests that succeed in under 1 s. Set an **SLO**, a target: 99.5% over 28 days. The remaining 0.5% is the **error budget**.',
        'Then alert on the **burn rate**. If 7% of orders failed the SLI in the last hour, you are burning budget 14 times faster than allowed, and a 28-day budget would be gone in 2 days: page someone. A slow burn opens a ticket instead.',
      ],
      callout: { kind: 'tip', text: 'An error budget is a shared deal: while budget remains, ship features; when it runs out, reliability work comes first. The slow-index days used 42% of this month\'s budget.' },
      changes: ['+ SLI: orders OK in under 1 s', '+ SLO 99.5% over 28 days', '+ Fast-burn page, slow-burn ticket'],
      metrics: { avg: 150, p99: 420, errors: 0.1, budget: 58 },
      scene: {
        entities: system({ gw: [{ text: 'SLO 99.5% < 1 s', icon: 'flag' }], mon: { tags: [{ text: 'burn rate 0.3×', tone: 'green', icon: 'gauge' }] } }),
        links: links(true),
        flows: [...traffic(false), ...telemetry],
      },
    },
    {
      short: 'Runbooks',
      chapter: 'technique',
      title: 'Alerts a human can act on',
      body: [
        'A page wakes someone at 3 a.m., so every alert must be urgent, actionable and owned. Each one links to a **runbook**: what the alert means, which dashboard to open, the first checks to run and how to mitigate. If nobody needs to act right now, it is a ticket, not a page.',
        'Internal metrics only see requests that reach your servers. Add a **black-box probe**: a synthetic customer that places a test order from outside every minute. It catches what the servers cannot see, such as an expired TLS certificate, a DNS mistake or a misrouted load balancer.',
      ],
      callout: { kind: 'warn', text: 'Alert fatigue is a reliability bug: people learn to ignore pages. Review every page each month, and fix or delete any that fired without needing action.' },
      changes: ['+ Runbook link on every page', '+ Synthetic order probe every minute', '~ CPU and disk alerts: pages → tickets'],
      metrics: { avg: 150, p99: 420, errors: 0.1, budget: 58 },
      scene: {
        entities: {
          ...system({ mon: { tags: [{ text: 'runbook linked', icon: 'file' }, { text: 'probe OK', tone: 'green', icon: 'check' }] } }),
          probe: { kind: 'user', x: -8, y: -9, label: 'synthetic probe', sub: 'test order every 60 s', state: 'new' },
        },
        links: { ...links(true), pg: { from: 'probe', to: 'gw', style: 'dashed' } },
        flows: [...traffic(false), ...telemetry, { route: ['pg'], rate: 0.4, kind: 'ping', bounce: true }],
      },
    },
    {
      short: 'Incident',
      chapter: 'case',
      title: 'Case: dinner rush, errors spike',
      predict: { question: 'Errors jumped at 19:42, and a feature flag on dispatch was switched on at 19:40. Do you dig into the batching code, or turn the flag off first?', hint: 'Which action stops customers failing sooner?' },
      body: [
        'Friday, 19:42. The burn-rate alert pages: order errors jumped from 0.2% to 5%, a 10× burn. The RED dashboard points at dispatch. A marker on the same graph shows a feature flag, *smart batching*, was switched on for dispatch at 19:40.',
        'The on-call engineer **mitigates first**: flag off at 19:46, errors back to normal. Why batching broke can wait until Monday; customers\' dinners cannot. Because it was fixed in 4 minutes, the incident cost only about 0.1% of the month\'s budget.',
        'In a bigger incident, split the roles: an **incident commander** coordinates and decides, others investigate, and one person posts regular status updates for support and customers. When everyone stares at graphs, updates stop.',
      ],
      callout: { kind: 'tip', text: 'Put deploys, config changes and flag flips on your dashboards as markers. "What changed?" is the first question in most incidents.' },
      changes: ['− Flag "smart batching" on at 19:40', '~ Errors 0.2% → 5% for 4 minutes', '~ Flag off: mitigated before root cause'],
      metrics: { avg: 300, p99: 900, errors: 5, budget: 57.9 },
      scene: {
        entities: system({
          dispatch: [{ text: 'flag flipped 19:40', tone: 'amber', icon: 'flag' }, { text: 'errors 5%', tone: 'red', icon: 'alert' }],
          dispatchState: 'hot',
          mon: { tags: [{ text: 'PAGE: burn 10×', tone: 'red', icon: 'alert' }] },
        }),
        links: links(true, { od: { fail: 0.3 } }),
        flows: [
          { route: ['ug', 'gwo'], rate: 2.4, back: true },
          { route: ['or'], rate: 1.2, back: true },
          { route: ['od', 'dd'], rate: 1.2, back: true },
          ...telemetry,
        ],
      },
    },
    {
      short: 'Post-mortem',
      chapter: 'case',
      title: 'Learn from it: the post-mortem',
      body: [
        'On Monday the team writes a **post-mortem**: a timeline, the impact (5% of orders failed for 4 minutes), the root cause (batching held a database connection per batch and exhausted the pool), and actions so it cannot happen the same way again.',
        'It is **blameless**: the question is how the system let one flag flip break dispatch, not who flipped it. Actions: flags roll out to 5% of traffic first, and a connection-pool saturation alert joins the dashboard.',
      ],
      callout: { kind: 'insight', text: 'Instrument before you need it. The middle of an outage is the worst time to add logging.' },
      changes: ['+ Flags roll out gradually', '+ Alert on pool saturation', '~ Post-mortem shared with every team'],
      metrics: { avg: 150, p99: 410, errors: 0.1, budget: 57.9 },
      scene: {
        entities: system({ dispatch: [{ text: 'flag: 5% rollout', icon: 'flag' }], db: { tags: [{ text: 'pool alert', icon: 'activity' }] } }),
        links: links(true),
        flows: [...traffic(false), ...telemetry],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Measure percentiles from histograms, not averages. Use RED metrics for services and USE for resources to find *where*; traces with propagated context to find *which step*; structured logs joined by trace id to learn *why*. Alert on SLO burn rate with a runbook behind every page, probe from outside like a customer, mitigate before you debug, and write blameless post-mortems.',
        'Five services made this hunt necessary. The next story, **Monolith vs Microservices**, asks when splitting a system is worth that cost.',
      ],
      metrics: { avg: 150, p99: 410, errors: 0.1, budget: 57.9 },
      scene: {
        entities: system(),
        links: links(true),
        flows: [...traffic(false), ...telemetry],
      },
    },
  ],
  lessons: ['b7-rel-observability-slos', 'l7-metrics-types', 'l7-tracing-concepts', 'l3-slog-basics', 'b7-obs-alerting', 'b7-ops-incident-response'],
  goTakeaway:
    'Observability in Go hangs off two things you already use: middleware and `context.Context`. A middleware wraps the `ResponseWriter` to record status and duration into a histogram; `otelhttp` handlers and transports start spans and propagate `traceparent`; and because spans live in `ctx`, passing `ctx` down every call links them for free. `log/slog` with a JSON handler gives structured logs, and `logger.With` attaches request-scoped fields such as the trace id once. Expose `/metrics` on a separate port, and keep labels low-cardinality.',
  thinking: {
    model: 'Debugging a distributed system is narrowing a search: metrics tell you *that* something is wrong and roughly where, a trace tells you *which step*, logs tell you *why*. Each signal answers one question cheaply, so go from wide to narrow.',
    questions: [
      'What do users feel right now, and since when?',
      'What changed just before it started: a deploy, a config change, a flag, traffic?',
      'Which service and route has the bad rate, errors or duration, and is it the tail or everyone?',
      'Inside one slow request, which span holds most of the time?',
      'What do the logs for that trace id say about why?',
      'What is the fastest safe mitigation, and how will we prove it worked?',
    ],
    approach: [
      'Start from the symptom users feel (SLI), not from machine graphs.',
      'Check the change markers on the dashboard; roll back or switch off a recent change if it lines up.',
      'Use RED per service to find where, then USE on the resources behind it.',
      'Open a slow or failed trace and follow the longest span down to its leaf.',
      'Filter logs by that trace id to read the cause, fix it, then watch the same SLI recover.',
    ],
    rulesOfThumb: [
      'Look at p99 and p99.9 from histograms; averages hide the customers who suffer.',
      'Keep metric labels low-cardinality; per-request detail belongs in traces and logs.',
      'Page only on symptoms that need action now, and give every page a runbook.',
      'Mitigate first, find the root cause after; a rollback is usually the fastest mitigation.',
    ],
    misconceptions: [
      { myth: 'Green CPU and memory graphs mean the system is healthy.', reality: 'Machines can look idle while users wait on a lock, a slow query or a full connection pool. Health is measured from the user\'s side: success rate and latency.' },
      { myth: 'More logs make debugging easier.', reality: 'Unstructured, unjoined logs bury the signal and cost money. Structured logs with a trace id, plus metrics and traces to point you at the right ones, beat volume.' },
    ],
    models: ['tails-not-averages', 'follow-one-request', 'measure-before-optimizing'],
  },
  modelNote: 'A conceptual model: latencies, percentages and budget figures are illustrative, telemetry is drawn as a trickle of packets, and the fix and incident are simplified to their key moments.',
}
