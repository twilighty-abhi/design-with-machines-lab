import type { Scene, SceneEntity, SceneLink, SceneFlow, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type E = Partial<SceneEntity>
const users = (x: E = {}): SceneEntity => ({ kind: 'users', x: -12, y: 0, count: 8, label: 'shoppers', sub: '500 req/s', ...x })
const api = (x: E = {}): SceneEntity => ({ kind: 'server', x: -9, y: 3, label: 'checkout API', go: 'http.Server', load: 0.3, ...x })
const handler = (x: E = {}): SceneEntity => ({ kind: 'goroutine', x: -3, y: 2, label: 'quote handler', sub: 'GET /quote', go: 'ctx', ...x })
const pricing = (x: E = {}): SceneEntity => ({ kind: 'service', x: 5, y: -4, label: 'pricing service', sub: 'over HTTP', go: 'http.Client', load: 0.3, ...x })
const db = (x: E = {}): SceneEntity => ({ kind: 'db', x: 7, y: 4, label: 'inventory db', go: '*sql.DB', load: 0.3, ...x })

type Parts = { u?: E; a?: E; h?: E; p?: E; d?: E }
const base = (o: Parts = {}) => ({ users: users(o.u), api: api(o.a), handler: handler(o.h), pricing: pricing(o.p), db: db(o.d) })
const baseLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ua: { from: 'users', to: 'api', ...extra.ua },
  ah: { from: 'api', to: 'handler', ...extra.ah },
  hp: { from: 'handler', to: 'pricing', ...extra.hp },
  hd: { from: 'handler', to: 'db', ...extra.hd },
})
const normalFlows = (rate = 2): SceneFlow[] => [
  { route: ['ua', 'ah'], rate, back: true },
  { route: ['hp'], rate, back: true },
  { route: ['hd'], rate, back: true },
]
const normal = (o: Parts = {}): Scene => ({ entities: base(o), links: baseLinks(), flows: normalFlows() })
const budget = (text = 'budget 800 ms'): E => ({ tags: [{ text, icon: 'timer' }] })

export const story: Story = {
  id: 'go-context-deadlines',
  part: 'go-service',
  title: 'Deadlines with context',
  summary: 'One deadline that travels through every call, so a slow dependency cannot hold a request hostage.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'p99', label: 'p99 latency', unit: 'ms', good: 'low' },
    { id: 'inflight', label: 'Requests in flight', unit: 'count', good: 'low' },
    { id: 'errors', label: 'Errors', unit: 'pct', good: 'low' },
    { id: 'conns', label: 'DB conns busy', unit: 'none', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'slow', label: 'waiting call' },
    { kind: 'heavy', label: 'CPU work' },
    { kind: 'write', label: 'audit write' },
    { kind: 'fail', label: 'cancelled / 504' },
  ],
  goals: [
    { text: 'How one hung dependency eats a whole service', step: 1 },
    { text: 'What cancels r.Context()', step: 2 },
    { text: 'Giving a request a time budget', step: 3 },
    { text: 'How a deadline flows into HTTP and SQL calls', step: 4 },
    { text: 'Layering timeouts and fitting retries in the budget', step: 8 },
    { text: 'Why cancellation is cooperative', step: 9 },
    { text: 'Detaching work that must outlive the request', step: 10 },
    { text: 'Telling "client left" from "we ran out of time" in metrics', step: 11 },
  ],
  steps: [
    {
      short: 'Two calls',
      chapter: 'setup',
      title: 'A request with two dependencies',
      body: [
        'Our checkout API answers `GET /quote`: it reads stock from the inventory database and asks the pricing service for prices over HTTP, then adds it all up. A quote normally takes about 80 ms.',
        'Each request runs on its own goroutine. At 500 requests a second, about 40 are in flight at any moment.',
      ],
      metrics: { p99: 120, inflight: 40, errors: 0, conns: '6 / 20' },
      scene: normal(),
    },
    {
      short: 'Hang',
      chapter: 'problem',
      title: 'A dependency stops answering',
      predict: {
        question: 'Pricing stops replying and our http.Client has no timeout. What happens to endpoints that never call pricing at all?',
        hint: 'Look at what each waiting quote handler is still holding while it waits.',
      },
      body: [
        'The pricing service accepts connections but stops replying. Our `http.Client` was the zero value, and a zero `Timeout` means **no timeout**. Every quote handler waits, forever.',
        'Goroutines pile up by the thousand. Worse, the handler holds a database transaction while it waits for prices, so the connection pool runs dry and even endpoints that never call pricing start failing. One sick dependency has taken down the whole API.',
      ],
      callout: { kind: 'warn', text: 'Every call that leaves the process can hang. If nothing bounds the wait, the caller inherits the outage.' },
      changes: ['~ Pricing hangs', '~ In flight 40 → 15,000', '~ DB pool 6 / 20 → 20 / 20'],
      metrics: { p99: 30000, inflight: 15000, errors: 30, conns: '20 / 20' },
      scene: {
        entities: base({
          a: { load: 0.9, state: 'hot' },
          h: { state: 'hot', sub: '×15,000 waiting', tags: [{ text: 'no deadline', tone: 'red', icon: 'alert' }] },
          p: { state: 'slow', load: 1, tags: [{ text: 'not replying', tone: 'amber', icon: 'hourglass' }] },
          d: { state: 'hot', tags: [{ text: 'pool empty', tone: 'red' }] },
        }),
        links: baseLinks({ ua: { fail: 0.3 } }),
        flows: [
          { route: ['ua', 'ah'], rate: 2.5 },
          { route: ['hp'], rate: 1.5, kind: 'slow', speed: 0.3 },
          { route: ['hd'], rate: 0.5, kind: 'slow', speed: 0.3 },
        ],
      },
    },
    {
      short: 'r.Context',
      chapter: 'technique',
      title: 'The request already has a context',
      body: [
        'Every `*http.Request` carries a `context.Context`. net/http cancels it when the client\'s connection closes, when an HTTP/2 stream is reset, or when your handler returns.',
        'Pass `r.Context()` into every call and work stops when the shopper gives up. That helps, but the shopper\'s app may wait 10 seconds before it gives up. The server still needs a limit of its own.',
      ],
      callout: { kind: 'tip', text: 'A context is the first parameter, named `ctx`, by convention. Do not store it in a struct; pass it down the call chain.' },
      changes: ['~ Calls take r.Context()', '~ Work stops when clients leave', '~ In flight 15,000 → 5,000'],
      metrics: { p99: 10000, inflight: 5000, errors: 30, conns: '20 / 20' },
      scene: {
        entities: base({
          u: { tags: [{ text: 'give up at 10 s', tone: 'amber', icon: 'timer' }] },
          a: { load: 0.7 },
          h: { state: 'slow', sub: '×5,000 waiting', tags: [{ text: 'r.Context()', icon: 'go' }] },
          p: { state: 'slow', load: 1, tags: [{ text: 'not replying', tone: 'amber', icon: 'hourglass' }] },
          d: { state: 'hot', tags: [{ text: 'pool empty', tone: 'red' }] },
        }),
        links: baseLinks(),
        flows: [
          { route: ['ua', 'ah'], rate: 2 },
          { route: ['hp'], rate: 1.2, kind: 'slow', speed: 0.3 },
          { route: ['ah'], rate: 0.8, kind: 'fail' },
        ],
      },
    },
    {
      short: 'Budget',
      chapter: 'solution',
      title: 'Give every request a budget',
      body: [
        'Pricing is fixed, and now we add a guard. The handler wraps the request context: `context.WithTimeout(r.Context(), 800*time.Millisecond)`. The new context ends at whichever comes first, the client leaving or 800 ms passing.',
        'Always `defer cancel()`. It releases the timer as soon as the handler is done instead of when the deadline would have fired.',
      ],
      callout: { kind: 'insight', text: 'Pick the budget from what the caller can use. A quote that arrives after the page has given up is wasted work.' },
      changes: ['+ 800 ms deadline per request', '+ 504 when it expires'],
      metrics: { p99: 120, inflight: 40, errors: 0, conns: '6 / 20' },
      scene: normal({ h: budget() }),
      go: {
        code: `func (s *Server) quote(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 800*time.Millisecond)
	defer cancel()

	q, err := s.buildQuote(ctx, r.PathValue("cart"))
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		http.Error(w, "pricing too slow", http.StatusGatewayTimeout)
		return
	case err != nil:
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, q)
}`,
        caption: 'The deadline is created once, at the edge, and handed down. `errors.Is` finds `context.DeadlineExceeded` even when lower layers wrapped it.',
        lesson: 'l4-timeouts',
      },
    },
    {
      short: 'Propagate',
      chapter: 'technique',
      title: 'The deadline travels with ctx',
      predict: {
        question: 'Only 300 ms of the request budget is left, and the pricing client wraps ctx in its own 2-second timeout. When does the pricing call give up?',
      },
      body: [
        'The same `ctx` goes into `http.NewRequestWithContext` for the pricing call and into `db.QueryRowContext` for stock. Each one returns an error when the deadline passes: the HTTP client abandons the request, and `database/sql` stops waiting and tells the driver to give up.',
        'Contexts form a tree, and a child can only *shorten* the deadline. If pricing wraps `ctx` in a 2-second timeout but only 300 ms are left, it still ends in 300 ms.',
      ],
      changes: ['~ ctx passed to the HTTP call', '~ ctx passed to the SQL query'],
      metrics: { p99: 120, inflight: 40, errors: 0, conns: '6 / 20' },
      scene: normal({
        h: budget(),
        p: { tags: [{ text: 'same deadline', icon: 'timer' }] },
        d: { tags: [{ text: 'same deadline', icon: 'timer' }] },
      }),
      go: {
        code: `func (c *Pricing) Price(ctx context.Context, sku string) (Price, error) {
	url := c.base + "/prices/" + sku
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return Price{}, err
	}
	resp, err := c.client.Do(req)
	if err != nil {
		return Price{}, err // wraps context.DeadlineExceeded on timeout
	}
	defer resp.Body.Close()
	var p Price
	err = json.NewDecoder(resp.Body).Decode(&p)
	return p, err
}

func (s *Stock) Count(ctx context.Context, sku string) (n int, err error) {
	err = s.db.QueryRowContext(ctx,
		"SELECT qty FROM stock WHERE sku = $1", sku).Scan(&n)
	return n, err
}`,
        caption: 'Neither function decides how long it may take. They accept a `ctx` and honour whatever deadline the caller set.',
        lesson: 'l3-context-http',
      },
    },
    {
      short: 'Replay',
      chapter: 'case',
      title: 'Case: the hang, replayed',
      body: [
        'Pricing hangs again. This time every quote fails at 800 ms with a `504`, and its goroutine returns. In flight stays near 500/s × 0.8 s = 400. The transaction is rolled back when its context ends, so the pool stays healthy.',
        'Quotes are broken, and that is visible and honest. Everything else, browsing, carts, order history, keeps working, because nothing waits on pricing for longer than its budget.',
      ],
      callout: { kind: 'tip', text: 'Pair deadlines with a circuit breaker: after many timeouts in a row, fail quotes instantly for a while instead of spending 800 ms each to learn the same thing.' },
      changes: ['~ Pricing hangs again', '~ Quotes fail at 800 ms', '~ Other endpoints unaffected'],
      metrics: { p99: 800, inflight: 400, errors: 35, conns: '6 / 20' },
      scene: {
        entities: base({
          h: { state: 'slow', sub: '≤ 400 at once', tags: [{ text: 'cut at 800 ms', tone: 'amber', icon: 'timer' }] },
          p: { state: 'slow', load: 1, tags: [{ text: 'not replying', tone: 'amber', icon: 'hourglass' }] },
        }),
        links: baseLinks({ hp: { fail: 1 } }),
        flows: [
          { route: ['ua', 'ah'], rate: 2, back: true },
          { route: ['hp'], rate: 1.2, kind: 'slow', speed: 0.6 },
          { route: ['hd'], rate: 1.2, back: true },
        ],
      },
    },
    {
      short: 'Spend it',
      chapter: 'technique',
      title: 'Spend the budget wisely',
      body: [
        'Calling stock and pricing one after the other spends the budget twice. Run them in parallel with `errgroup.WithContext`: the quote takes as long as the slower call, and if one fails the group cancels the other.',
        '`ctx.Deadline()` tells you how much is left. If only 40 ms remain, skip the optional recommendations call and return the quote without it, rather than start work that cannot finish.',
      ],
      changes: ['~ Stock and pricing in parallel', '~ p99 120 ms → 90 ms', '+ Skip optional calls when time is short'],
      metrics: { p99: 90, inflight: 30, errors: 0, conns: '6 / 20' },
      scene: {
        entities: {
          ...base({ h: budget('40 ms left → skip recs') }),
          recs: { kind: 'service', x: 5, y: -10, label: 'recommendations', sub: 'optional', state: 'ghost' },
        },
        links: { ...baseLinks(), hr: { from: 'handler', to: 'recs', via: [[-3, -10]], style: 'off' } },
        flows: [
          { route: ['ua', 'ah'], rate: 2, back: true },
          { route: ['hp'], rate: 2, back: true, speed: 1.4 },
          { route: ['hd'], rate: 2, back: true, speed: 1.4 },
        ],
      },
    },
    {
      short: 'Network',
      chapter: 'technique',
      title: 'Deadlines stop at the process edge',
      body: [
        'A context lives inside one process. When our deadline fires, the pricing service is not told. It keeps working on a request nobody is waiting for, and calls the tax service on its behalf too.',
        'gRPC sends the remaining time along with each call, so the server\'s context gets the same deadline. Plain HTTP has no standard for it: you can send the remaining budget in a header of your own and have the callee build its context from it, capped by its own limit.',
      ],
      callout: { kind: 'insight', text: 'Each service should still set its own server-side limits. A propagated deadline is a hint to stop early, not a substitute for protecting yourself.' },
      changes: ['+ Tax service behind pricing', '~ Pricing keeps working after we gave up'],
      metrics: { p99: 800, inflight: 400, errors: 20, conns: '6 / 20' },
      scene: {
        entities: {
          ...base({
            h: { tags: [{ text: 'gave up at 800 ms', tone: 'amber', icon: 'timer' }] },
            p: { state: 'slow', load: 0.9, tags: [{ text: 'still working', tone: 'amber', icon: 'hourglass' }] },
          }),
          tax: { kind: 'service', x: 11, y: -4, label: 'tax rates', state: 'slow', load: 0.8 },
        },
        links: { ...baseLinks({ hp: { fail: 0.5 } }), pt: { from: 'pricing', to: 'tax' } },
        flows: [
          { route: ['ua', 'ah'], rate: 2, back: true },
          { route: ['hp'], rate: 1.5, kind: 'slow', speed: 0.6 },
          { route: ['pt'], rate: 1.5, kind: 'slow', speed: 0.4, back: true },
          { route: ['hd'], rate: 1.5, back: true },
        ],
      },
    },
    {
      short: 'Layers',
      chapter: 'technique',
      title: 'Timeouts nest from the outside in',
      body: [
        'A request crosses several clocks: the shopper\'s app gives up at 10 s, our server has its own limits, the handler has 800 ms, and each call inside gets a slice of that. Outer limits must be longer than inner ones, or the outer one fires first and the inner error never reaches anyone.',
        'Some protection must exist before any handler runs. A client that sends its headers one byte a minute never reaches your code, so `r.Context()` cannot help. `http.Server`\'s `ReadHeaderTimeout`, `ReadTimeout`, `WriteTimeout` and `IdleTimeout` bound the connection itself.',
        'Retries spend the same budget. Give each attempt a shorter timeout, and only try again if enough time is left for the attempt to finish. A retry that starts with 20 ms remaining just adds load to a dependency that is already struggling.',
      ],
      callout: { kind: 'warn', text: '`WriteTimeout` is a deadline on writing the response, not a cancel signal: it does not cancel the handler\'s context. Keep the handler budget in `context.WithTimeout`, and set `WriteTimeout` comfortably above it.' },
      changes: ['+ http.Server connection timeouts', '+ 300 ms per attempt', '+ Retry only if time is left'],
      metrics: { p99: 120, inflight: 40, errors: 0, conns: '6 / 20' },
      scene: normal({
        u: { tags: [{ text: 'app: 10 s', icon: 'timer' }] },
        a: { tags: [{ text: 'header read 2 s', icon: 'shield' }] },
        h: budget('budget 800 ms'),
        p: { tags: [{ text: 'per try 300 ms', icon: 'refresh' }] },
      }),
      go: {
        code: `var srv = &http.Server{
	Addr:              ":8080",
	Handler:           mux,
	ReadHeaderTimeout: 2 * time.Second, // slow clients cannot pin goroutines
	ReadTimeout:       5 * time.Second,
	WriteTimeout:      5 * time.Second, // well above the 800 ms handler budget
	IdleTimeout:       60 * time.Second,
}

func attempt(ctx context.Context, call func(context.Context) error) error {
	if d, ok := ctx.Deadline(); ok && time.Until(d) < 150*time.Millisecond {
		return context.DeadlineExceeded // too little left to try again
	}
	ctx, cancel := context.WithTimeout(ctx, 300*time.Millisecond)
	defer cancel()
	return call(ctx)
}`,
        caption: 'Connection limits guard the server from slow clients; the per-attempt timeout and the remaining-budget check keep retries inside the request\'s deadline.',
        lesson: 'l4-timeouts',
      },
    },
    {
      short: 'Cooperative',
      chapter: 'insight',
      title: 'Cancellation is cooperative',
      predict: {
        question: 'The deadline fires while a loop that never looks at ctx is summing 200,000 cart lines. Does the loop stop?',
        hint: 'Ask what a context actually does when it ends: what does it close, and who is listening?',
      },
      body: [
        'A context does not stop anything by itself. It closes a channel, `ctx.Done()`, and sets `ctx.Err()`. Code that never looks at either keeps running, deadline or not. A loop over 200,000 cart lines will happily burn CPU after the client is gone.',
        'Library calls that take a `ctx` check it for you. Your own long loops and goroutines must check it themselves. With `database/sql`, a cancelled query returns at once on the Go side; whether the database stops too depends on the driver, and pgx, for example, sends Postgres a cancel request.',
      ],
      changes: ['+ Long loop checks ctx.Err()', '~ Stops within one batch of the deadline'],
      metrics: { p99: 120, inflight: 40, errors: 0, conns: '6 / 20' },
      scene: {
        entities: base({ h: { state: 'slow', load: 0.9, tags: [{ text: 'checks ctx.Err()', icon: 'check' }] } }),
        links: baseLinks(),
        flows: [
          { route: ['ua', 'ah'], rate: 1.5, pattern: ['req', 'heavy'], back: true },
          { route: ['hd'], rate: 1.5, back: true },
          { route: ['hp'], rate: 1.5, back: true },
        ],
      },
      go: {
        code: `func total(ctx context.Context, lines []Line) (int64, error) {
	var sum int64
	for i, l := range lines {
		if i%1000 == 0 {
			if err := ctx.Err(); err != nil {
				return 0, err
			}
		}
		sum += l.Price * int64(l.Qty)
	}
	return sum, nil
}`,
        caption: 'Checking `ctx.Err()` every thousand items keeps the check cheap and the reaction quick. In a goroutine that waits on channels, add `case <-ctx.Done():` to its `select` instead.',
        lesson: 'l4-context-cancel',
      },
    },
    {
      short: 'Detach',
      chapter: 'tradeoff',
      title: 'Work that must outlive the request',
      body: [
        'After replying, we write an audit record. If that write uses `r.Context()`, it is cancelled the moment the handler returns, and audit records go missing at random.',
        '`context.WithoutCancel(r.Context())` keeps the request\'s values, such as a trace ID, but drops its cancellation and deadline. Give the detached work its own timeout, and remember it is now untracked: on shutdown, nothing waits for it unless you make it.',
      ],
      callout: { kind: 'tip', text: '`context.WithTimeoutCause` and `context.Cause` record *why* a context ended, which makes "context deadline exceeded" in logs far easier to trace.' },
      changes: ['+ Audit write after the reply', '~ Detached with WithoutCancel', '+ Its own 2 s timeout'],
      metrics: { p99: 120, inflight: 40, errors: 0, conns: '6 / 20' },
      scene: {
        entities: {
          ...base({ h: budget() }),
          audit: { kind: 'log', x: -1, y: 7, label: 'audit log', sub: 'own 2 s timeout', state: 'new', tags: [{ text: 'WithoutCancel', icon: 'unlock' }] },
        },
        links: { ...baseLinks(), hl: { from: 'handler', to: 'audit', style: 'dashed' } },
        flows: [...normalFlows(), { route: ['hl'], rate: 1, kind: 'write' }],
      },
    },
    {
      short: 'Watch it',
      chapter: 'technique',
      title: 'Count what was cut, and why',
      body: [
        'Two different things end a request context. `context.Canceled` usually means the client left: nobody is waiting, so log it (nginx, for example, records it as status `499`) but do not page anyone. `context.DeadlineExceeded` means *we* ran out of time: return `504` and count it, because it is often the first sign of a slow dependency.',
        'Record both as a counter labelled by route and cause, plus a latency histogram for each dependency. A rising deadline rate on one dependency tells you where to look before users complain. Choose budgets from data too: start from the dependency\'s measured p99 plus headroom, then confirm under a load test that the timeout fires where you expect.',
      ],
      callout: { kind: 'tip', text: 'Wrap errors with the dependency name (`fmt.Errorf("pricing: %w", err)`). `errors.Is` still finds the context error, and the log line says which call ran out of time.' },
      changes: ['+ Counter by route and cause', '+ Histogram per dependency', '~ 499 logged, 504 alerted on'],
      metrics: { p99: 90, inflight: 30, errors: 0, conns: '6 / 20' },
      scene: {
        entities: {
          ...base({ h: budget() }),
          mon: { kind: 'monitor', x: -4, y: 8, label: 'metrics', sub: 'canceled vs deadline', state: 'new', tags: [{ text: 'pricing p99 70 ms', icon: 'activity' }] },
        },
        links: { ...baseLinks(), am: { from: 'api', to: 'mon', style: 'dashed' } },
        flows: [...normalFlows(), { route: ['am'], rate: 0.6 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Set one deadline at the edge with `context.WithTimeout(r.Context(), ...)`, pass `ctx` into every HTTP and SQL call, and map `context.DeadlineExceeded` to a clear error. Children can only shorten the deadline, cancellation is cooperative, deadlines stop at the process edge unless you carry them, work that must outlive the request is detached on purpose, outer timeouts stay longer than inner ones, and metrics separate a client that left from a deadline that fired.',
        'The same machinery stops a whole server cleanly on deploy. That is the next story: **Graceful Shutdown**.',
      ],
      metrics: { p99: 90, inflight: 30, errors: 0, conns: '6 / 20' },
      scene: normal({ h: budget() }),
    },
  ],
  lessons: ['l3-context-basics', 'l3-context-http', 'l4-timeouts', 'l4-context-cancel', 'l4-context-cause', 'b7-rel-resilience-patterns'],
  goTakeaway:
    'In Go a deadline is not a setting on a client, it is a value you pass: `ctx` is the first parameter of every function that might wait, and `http.NewRequestWithContext`, `db.QueryContext` and friends honour it. Create the deadline once at the edge with `context.WithTimeout(r.Context(), d)` and `defer cancel()`, check `ctx.Err()` in your own long loops, use `errgroup.WithContext` to fail sibling calls together, and reach for `context.WithoutCancel` only for work you deliberately want to outlive the request.',
  modelNote: 'A conceptual model: rates, budgets and latencies are illustrative, packets are slowed down, and a hung dependency is shown as one that never replies.',
  thinking: {
    model:
      'A deadline is a budget the request carries. It is set once at the edge, spent on the way down, and can only shrink. Every wait in the request must be bounded by it.',
    questions: [
      'What is the longest the caller will actually wait for this answer?',
      'Which calls leave the process, and could any of them hang?',
      'What does each wait hold while it waits: a goroutine, a pool connection, a transaction, a lock?',
      'How much budget is left here, and is it enough for this call, or for a retry?',
      'When the deadline fires, who notices: my loop, the library, the remote service?',
      'Is there work that should outlive the request on purpose?',
    ],
    approach: [
      'Set the budget at the edge from what the caller can use, and `defer cancel()`.',
      'Pass `ctx` to every call that can wait; treat `context.Background()` in a request path as a bug.',
      'Run independent calls in parallel and drop optional ones when little time is left.',
      'Check `ctx` in your own long loops and in every `select` that can block.',
      'Map `Canceled` and `DeadlineExceeded` to different status codes and metrics, then tune budgets from measured p99s.',
      'Add server-side connection limits and a circuit breaker, so you never rely on callers or callees to be well behaved.',
    ],
    rulesOfThumb: [
      'Every call that leaves the process needs a bound; a zero-value `http.Client` has none.',
      'Inner timeouts are shorter than outer ones, and a retry happens only if the remaining budget covers it.',
      'Never hold a transaction or a lock while waiting on the network.',
      'In-flight work is roughly arrival rate × time spent waiting, so an unbounded wait means unbounded goroutines.',
    ],
    misconceptions: [
      { myth: 'Cancelling a context stops the goroutine.', reality: 'It only closes `ctx.Done()`. Code that never checks keeps running until it finishes on its own.' },
      { myth: 'When my deadline fires, the downstream service stops too.', reality: 'A context lives in one process. gRPC carries the deadline across; plain HTTP needs you to send it yourself.' },
    ],
    models: ['what-if-it-fails', 'everything-is-a-queue', 'run-it-in-your-head'],
  },
}
