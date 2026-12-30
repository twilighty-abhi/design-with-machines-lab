import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type E = Partial<SceneEntity>
const browser = (x: E = {}): SceneEntity => ({ kind: 'browser', x: -15, y: 1, label: 'Browser', sub: 'GET /orders/42', ...x })
const listener = (x: E = {}): SceneEntity => ({ kind: 'server', x: -4, y: -12, label: 'Listener', sub: 'accept loop', go: 'srv.Serve(ln)', ...x })
const conn = (x: E = {}): SceneEntity => ({ kind: 'goroutine', x: -8, y: 1, label: 'conn goroutine', sub: 'one per connection', go: 'go c.serve(ctx)', ...x })
const mw = (x: E = {}): SceneEntity => ({ kind: 'service', x: 0, y: 1, label: 'Middleware', sub: 'log · recover', go: 'logRequests(mux)', ...x })
const mux = (x: E = {}): SceneEntity => ({ kind: 'service', x: 7, y: 1, label: 'ServeMux', sub: 'GET /orders/{id}', go: 'http.ServeMux', ...x })
const handler = (x: E = {}): SceneEntity => ({ kind: 'function', x: 14, y: 1, label: 'getOrder', sub: 'your handler', go: 'http.HandlerFunc', ...x })
const db = (x: E = {}): SceneEntity => ({ kind: 'db', x: 14, y: -8, label: 'orders db', go: '*sql.DB', ...x })

const service = (o: { b?: E; l?: E; c?: E; m?: E; x?: E; h?: E; d?: E } = {}) => ({
  browser: browser(o.b),
  listener: listener(o.l),
  conn: conn(o.c),
  mw: mw(o.m),
  mux: mux(o.x),
  handler: handler(o.h),
  db: db(o.d),
})
const links = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  accept: { from: 'browser', to: 'listener', via: [[-15, -12]], label: 'TCP', ...extra.accept },
  spawn: { from: 'listener', to: 'conn', style: 'dashed', label: 'go', ...extra.spawn },
  wire: { from: 'browser', to: 'conn', ...extra.wire },
  cm: { from: 'conn', to: 'mw', ...extra.cm },
  mm: { from: 'mw', to: 'mux', ...extra.mm },
  mh: { from: 'mux', to: 'handler', ...extra.mh },
  hd: { from: 'handler', to: 'db', ...extra.hd },
})
const fullPath = (rate = 0.8, extra = {}) => ({ route: ['wire', 'cm', 'mm', 'mh'], rate, kind: 'mine' as const, back: true, ...extra })
const steady = (): Scene => ({
  entities: service(),
  links: links(),
  flows: [fullPath(), { route: ['hd'], rate: 0.8, back: true }],
})

export const story: Story = {
  id: 'go-request-lifecycle',
  part: 'go-service',
  title: 'One Request Through net/http',
  summary: 'A connection arrives, a goroutine is born, a handler runs and a response goes home.',
  minutes: 9,
  level: 'beginner',
  metrics: [
    { id: 'conns', label: 'Open connections', unit: 'count' },
    { id: 'connG', label: 'Conn goroutines', unit: 'count' },
    { id: 'elapsed', label: 'Our request so far', unit: 'ms', good: 'low' },
  ],
  legend: [{ kind: 'mine', label: 'the request we follow' }, 'req', 'res', { kind: 'slow', label: 'slow client' }, 'fail'],
  goals: [
    { text: 'What the accept loop does', step: 1 },
    { text: 'Why net/http starts one goroutine per connection', step: 2 },
    { text: 'How routing and middleware fit around your handler', step: 3 },
    { text: 'What happens to a goroutine that waits on the database', step: 5 },
    { text: 'How a client hanging up cancels the work it started', step: 6 },
    { text: 'Why a zero-value http.Server needs timeouts', step: 9 },
    { text: 'How net/http contains a panic', step: 10 },
  ],
  steps: [
    {
      short: 'Meet it',
      chapter: 'setup',
      title: 'A small Go service',
      body: [
        'Our service answers `GET /orders/{id}` with an order as JSON. It is one Go binary: an `http.Server`, a `ServeMux` for routing, one middleware, one handler and a `*sql.DB`.',
        'We will follow a single request, `GET /orders/42`, from the moment its connection arrives to the moment the last byte of the answer leaves. The highlighted packet is our request.',
      ],
      callout: { kind: 'tip', text: 'Everything on this board runs inside one process. The boxes are pieces of code and goroutines, not machines.' },
      metrics: { conns: 0, connG: 0, elapsed: 0 },
      scene: {
        entities: service({ c: { state: 'ghost' } }),
        links: links({ spawn: { style: 'off' }, wire: { style: 'off' }, cm: { style: 'off' } }),
        flows: [{ route: ['mm', 'mh', 'hd'], rate: 0.4, kind: 'req', speed: 0.6 }],
      },
    },
    {
      short: 'Accept',
      chapter: 'technique',
      title: 'Listen, then accept',
      body: [
        '`ListenAndServe` does two things: it opens a TCP listener on the port, then calls `Serve`, which loops on `Accept` forever.',
        'The kernel completes the TCP handshake on its own. `Accept` just hands the finished connection to Go as a `net.Conn`. Our browser is now connected, but nothing has read its request yet.',
      ],
      changes: ['+ Browser connects', '~ Accept returns a net.Conn'],
      metrics: { conns: 1, connG: 0, elapsed: 0.3 },
      scene: {
        entities: service({ c: { state: 'ghost' }, l: { tags: [{ text: 'Accept()', icon: 'hourglass' }] } }),
        links: links({ spawn: { style: 'off' }, wire: { style: 'off' }, cm: { style: 'off' }, mm: { style: 'off' }, mh: { style: 'off' }, hd: { style: 'off' } }),
        flows: [{ route: ['accept'], rate: 0.8, kind: 'mine' }],
      },
    },
    {
      short: 'Goroutine',
      chapter: 'technique',
      title: 'A goroutine per connection',
      predict: {
        question: 'Accept just returned a connection. Should the accept loop read and answer that request itself before it calls Accept again?',
        hint: 'Picture a client that takes ten seconds to send its headers.',
      },
      body: [
        'For every accepted connection, `Serve` starts a new goroutine and goes straight back to `Accept`. That goroutine owns the connection: it reads requests from it, runs your handler and writes the answers.',
        'This is why a Go server handles thousands of clients with plain, blocking-looking code. Each connection gets its own cheap goroutine, so one slow client never stalls the accept loop.',
      ],
      callout: { kind: 'insight', text: 'Your handler is not called from a pool of threads. It runs on the goroutine of the connection that carried the request.' },
      changes: ['+ conn goroutine started', '~ Listener back to Accept'],
      metrics: { conns: 1, connG: 1, elapsed: 0.4 },
      scene: {
        entities: service({ c: { state: 'new' }, l: { tags: [{ text: 'Accept()', icon: 'hourglass' }] } }),
        links: links({ cm: { style: 'off' }, mm: { style: 'off' }, mh: { style: 'off' }, hd: { style: 'off' } }),
        flows: [
          { route: ['spawn'], rate: 0.6, kind: 'req' },
          { route: ['wire'], rate: 0.8, kind: 'mine' },
        ],
      },
      go: {
        code: `// A simplified view of what (*http.Server).Serve does.
for {
	conn, err := ln.Accept()
	if err != nil {
		return err
	}
	go handle(conn) // one goroutine per connection
}`,
        caption: 'The real loop also tracks connection state and backs off on temporary errors, but the shape is this: accept, start a goroutine, repeat.',
        lesson: 'l5-http-architecture',
      },
    },
    {
      short: 'Route',
      chapter: 'technique',
      title: 'Parse, then route',
      body: [
        'The conn goroutine reads the request line and headers through a buffered reader and builds an `*http.Request`. The body is not read yet: it stays on the wire behind `r.Body` until your code asks for it.',
        'The request goes to `srv.Handler`. Here that is a `ServeMux`, which matches the pattern `GET /orders/{id}`. Since Go 1.22, patterns can name a method and wildcards, and `r.PathValue("id")` returns `"42"`.',
        'The body is untrusted and unbounded. Any handler that reads one should first wrap it with `http.MaxBytesReader(w, r.Body, 1<<20)`, so a client cannot stream gigabytes into your memory.',
      ],
      callout: { kind: 'tip', text: 'When two patterns match, the more specific one wins. A path that matches only with another method gets `405 Method Not Allowed`.' },
      changes: ['+ *http.Request built', '~ ServeMux picks getOrder'],
      metrics: { conns: 1, connG: 1, elapsed: 0.6 },
      scene: {
        entities: service({ x: { tags: [{ text: 'id = 42', icon: 'search' }] } }),
        links: links({ hd: { style: 'off' } }),
        flows: [{ route: ['wire', 'cm', 'mm', 'mh'], rate: 0.8, kind: 'mine' }],
      },
    },
    {
      short: 'Middleware',
      chapter: 'technique',
      title: 'Middleware wraps the handler',
      body: [
        'Middleware is just a function that takes an `http.Handler` and returns another. Ours logs the method, path, status and duration, and turns a panic into a clean `500`.',
        'It runs on the same goroutine as the handler, before and after it. No queue, no hand-off: wrapping handlers is ordinary function calls.',
        'Middleware is also where a production service gets its eyes: a request ID put on the context for every log line, and a latency histogram labelled by route pattern (`r.Pattern`, Go 1.23+) and status class. Label by pattern, never by raw path, or `/orders/1` … `/orders/9999` become ten thousand metric series.',
      ],
      callout: { kind: 'tip', text: 'To log the status, wrap the `ResponseWriter` in a small struct that records the code passed to `WriteHeader`.' },
      changes: ['~ Request passes through logRequests', '~ Same goroutine end to end', '+ Request ID and latency by route'],
      metrics: { conns: 1, connG: 1, elapsed: 0.7 },
      scene: {
        entities: service({ m: { tags: [{ text: 'before', icon: 'clock' }, { text: 'after', icon: 'check' }] } }),
        links: links({ hd: { style: 'off' } }),
        flows: [fullPath(0.8)],
      },
    },
    {
      short: 'Park',
      chapter: 'technique',
      title: 'The handler waits on the database',
      body: [
        'The handler queries the database with `r.Context()`. While the query is on the network, the goroutine cannot continue, so the runtime **parks** it and registers the socket with the **netpoller** (epoll on Linux, kqueue on macOS).',
        'The OS thread is now free to run other goroutines. When the database answers, the netpoller marks our goroutine runnable again and the scheduler resumes it.',
      ],
      callout: { kind: 'insight', text: 'Waiting on the network costs a parked goroutine, not a blocked thread. That is why blocking-style code scales in Go.' },
      changes: ['+ Query sent with r.Context()', '~ Goroutine parked on the netpoller', '~ Thread runs other goroutines'],
      metrics: { conns: 1, connG: 1, elapsed: 4.2 },
      scene: {
        entities: {
          ...service({ c: { state: 'slow', tags: [{ text: 'parked', tone: 'amber', icon: 'hourglass' }] } }),
          poll: { kind: 'scheduler', x: 6, y: 9, label: 'netpoller', sub: 'epoll / kqueue', state: 'new' },
        },
        links: { ...links(), park: { from: 'handler', to: 'poll', style: 'dashed', label: 'wake me' } },
        flows: [
          { route: ['hd'], rate: 0.8, kind: 'mine', back: true, speed: 0.5 },
          { route: ['park'], rate: 0.5, kind: 'req', bounce: true },
        ],
      },
      go: {
        code: `func getOrder(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var o Order
	err := db.QueryRowContext(r.Context(),
		"SELECT id, total FROM orders WHERE id = $1", id,
	).Scan(&o.ID, &o.Total)
	if errors.Is(err, sql.ErrNoRows) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(o)
}`,
        caption: 'Passing `r.Context()` ties the query to the request: if the client goes away, `database/sql` stops waiting. The code reads top to bottom even though the goroutine parks in the middle.',
        lesson: 'l4-goroutine-blocking',
      },
    },
    {
      short: 'Hang up',
      chapter: 'case',
      title: 'Case: the client gives up',
      predict: {
        question: 'The browser closes the tab while our query is still running. Does the query keep running to the end?',
        hint: 'Think about what the handler passed to QueryRowContext.',
      },
      body: [
        'The user closes the tab 2 ms into our query. net/http notices the connection is gone and **cancels `r.Context()`**. Because the handler passed that context to `QueryRowContext`, `database/sql` stops waiting, returns `context.Canceled` and gives the connection back to the pool.',
        'Without the context, the goroutine would wait for a result nobody will read, holding a pool connection the whole time. Under load, abandoned requests like this are what drain a pool.',
        'A cancelled request is not a server bug. Check `errors.Is(err, context.Canceled)` and log it at a low level, or your error rate climbs every time users get impatient.',
      ],
      callout: { kind: 'insight', text: 'The context is the request\'s lifetime. Everything the handler starts that can wait should take it, so all of it stops when the request ends.' },
      changes: ['− Browser hangs up', '~ r.Context() cancelled', '~ Query stops, pool conn returned'],
      metrics: { conns: 0, connG: 1, elapsed: 2 },
      scene: {
        entities: service({
          b: { state: 'down', sub: 'tab closed' },
          c: { tags: [{ text: 'ctx cancelled', tone: 'amber', icon: 'ban' }] },
          d: { tags: [{ text: 'conn back to pool', tone: 'green', icon: 'refresh' }] },
        }),
        links: links({ wire: { fail: 1 }, accept: { style: 'off' }, spawn: { style: 'off' } }),
        flows: [
          { route: ['wire'], rate: 0.6, kind: 'fail' },
          { route: ['hd'], rate: 0.6, kind: 'fail' },
        ],
      },
    },
    {
      short: 'Respond',
      chapter: 'technique',
      title: 'Writing the response',
      body: [
        'The handler sets a header and encodes JSON into the `ResponseWriter`. The first `Write` sends `200 OK` if you never called `WriteHeader`. Writes go into a buffer, not straight onto the wire.',
        'When the handler returns, net/http flushes the buffer. If the whole body fit, it also sets `Content-Length` for you. Our request took about 5 ms, almost all of it waiting on the database.',
      ],
      callout: { kind: 'warn', text: 'Headers are frozen at the first `Write` or `WriteHeader`. Setting a header after that silently does nothing.' },
      changes: ['+ Response flushed', '~ Handler returns'],
      metrics: { conns: 1, connG: 1, elapsed: 5 },
      scene: {
        entities: service({ c: { tags: [{ text: '200 OK', tone: 'green', icon: 'check' }] } }),
        links: links({ hd: { style: 'off' } }),
        flows: [{ route: ['mh', 'mm', 'cm', 'wire'], rate: 0.8, kind: 'res' }],
      },
    },
    {
      short: 'Keep-alive',
      chapter: 'insight',
      title: 'One goroutine, many requests',
      predict: {
        question: 'The same browser sends a second request over its open HTTP/1.1 connection. Does net/http start a new goroutine for it?',
      },
      body: [
        'With HTTP/1.1 keep-alive, the connection stays open. The same conn goroutine waits for the next request and handles it, one after another. Concurrency comes from *many connections*, each with its own goroutine.',
        'With HTTP/2, one connection carries many streams at once, and net/http runs each stream\'s handler in its own goroutine. Either way, your handler must be safe to run many times in parallel.',
      ],
      callout: { kind: 'warn', text: 'Shared state touched by handlers (a map, a counter) needs a mutex, an atomic or a channel. Run your tests with `-race`.' },
      changes: ['+ A second browser', '~ 2 connections, 2 conn goroutines', '~ Our connection reused'],
      metrics: { conns: 2, connG: 2, elapsed: 0 },
      scene: {
        entities: {
          ...service(),
          b2: { kind: 'browser', x: -15, y: 9, label: 'Browser 2' },
          g2: { kind: 'goroutine', x: -8, y: 9, label: 'conn goroutine 2', go: 'go c.serve(ctx)' },
        },
        links: {
          ...links({ accept: { style: 'off' }, spawn: { style: 'off' } }),
          w2: { from: 'b2', to: 'g2' },
          g2m: { from: 'g2', to: 'mw', via: [[0, 9]] },
        },
        flows: [
          fullPath(0.8),
          { route: ['w2', 'g2m', 'mm', 'mh'], rate: 1.2, kind: 'req', back: true },
          { route: ['hd'], rate: 1.5, back: true },
        ],
      },
    },
    {
      short: 'Slow clients',
      chapter: 'case',
      title: 'Case: slow clients hold goroutines',
      body: [
        'A zero-value `http.Server` has **no timeouts**. A client that sends one header byte every few seconds keeps its connection, its goroutine and its buffers forever. A few thousand such clients use up file descriptors and memory while sending almost nothing. This is the classic *slowloris* attack.',
        'Goroutines are cheap, but they are not free, and each one here is pinned by a client that will never finish. The fix is a few fields on `http.Server`.',
      ],
      callout: { kind: 'tip', text: '`ReadHeaderTimeout` is the one to never skip. `WriteTimeout` must be longer than your slowest legitimate handler.' },
      changes: ['+ Slow clients', '~ Conn goroutines 2 → 4,000', '+ Server timeouts set'],
      metrics: { conns: 4000, connG: 4000, elapsed: 5 },
      scene: {
        entities: {
          ...service({ c: { tags: [{ text: 'still serving', tone: 'green', icon: 'check' }] }, l: { tags: [{ text: 'timeouts on', tone: 'green', icon: 'timer' }] } }),
          slow: { kind: 'users', x: 0, y: 12, count: 6, label: 'slow clients', tags: [{ text: '1 byte / 10 s', tone: 'amber', icon: 'clock' }] },
          g2: { kind: 'goroutine', x: -8, y: 9, label: 'stuck goroutines', sub: '×4,000', state: 'hot', tags: [{ text: 'cut at 5 s', tone: 'red', icon: 'timer' }] },
        },
        links: {
          ...links({ spawn: { style: 'off' } }),
          sw: { from: 'slow', to: 'g2', fail: 0.6 },
        },
        flows: [fullPath(0.8), { route: ['hd'], rate: 0.8, back: true }, { route: ['sw'], rate: 1.2, kind: 'slow', speed: 0.4 }],
      },
      go: {
        code: `srv := &http.Server{
	Addr:              ":8080",
	Handler:           logRequests(mux),
	ReadHeaderTimeout: 5 * time.Second,
	ReadTimeout:       10 * time.Second,
	WriteTimeout:      15 * time.Second,
	IdleTimeout:       60 * time.Second,
	MaxHeaderBytes:    1 << 20,
}
log.Fatal(srv.ListenAndServe())`,
        caption: 'Each timeout closes the connection, and so frees its goroutine, when a client is too slow at one phase: headers, the whole request, writing the response, or sitting idle between requests.',
        lesson: 'l5-net-http-server-config',
      },
    },
    {
      short: 'Panic',
      chapter: 'insight',
      title: 'A panic stays in its request',
      predict: {
        question: 'One handler panics on a nil map. Do the other requests being served at that moment fail too?',
        hint: 'Which goroutine was the handler running on, and who started it?',
      },
      body: [
        'If a handler panics, net/http recovers it on the conn goroutine, logs the stack trace and closes that one connection. Every other request keeps going. A recovery middleware does better: it sends the client a proper `500` and logs with your request ID.',
        'The safety net covers only the goroutine net/http started. A panic in a goroutine *you* start with `go` inside a handler is not recovered, and it crashes the whole process.',
      ],
      callout: { kind: 'warn', text: 'Every `go` statement in a server needs a plan for panics, errors and stopping.' },
      changes: ['~ Handler panics on one request', '~ That connection closes', '~ Others unaffected'],
      metrics: { conns: 1, connG: 1, elapsed: 0 },
      scene: {
        entities: {
          ...service({ h: { state: 'hot', tags: [{ text: 'panic', tone: 'red', icon: 'bug' }] }, m: { tags: [{ text: 'recovered', tone: 'green', icon: 'shield' }] } }),
          b2: { kind: 'browser', x: -15, y: 9, label: 'Browser 2' },
          g2: { kind: 'goroutine', x: -8, y: 9, label: 'conn goroutine 2', go: 'go c.serve(ctx)' },
        },
        links: {
          ...links({ accept: { style: 'off' }, spawn: { style: 'off' } }),
          w2: { from: 'b2', to: 'g2' },
          g2m: { from: 'g2', to: 'mw', via: [[0, 9]] },
        },
        flows: [
          { route: ['wire', 'cm', 'mm', 'mh'], rate: 0.6, kind: 'fail' },
          { route: ['w2', 'g2m', 'mm', 'mh'], rate: 1.2, kind: 'req', back: true },
          { route: ['hd'], rate: 1, back: true },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'The listener accepts, and each connection gets its own goroutine. That goroutine parses the request, runs middleware and your handler as plain function calls, parks cheaply while it waits on the database, stops when the client hangs up because the context is cancelled, and writes a buffered response. Timeouts stop slow clients from pinning goroutines, and net/http contains a panic to one connection.',
        'One goroutine per connection is cheap, until there are tens of thousands of them all waiting on the same thing. That is the next story: **Goroutines Under Load**.',
      ],
      metrics: { conns: 1, connG: 1, elapsed: 5 },
      scene: steady(),
    },
  ],
  lessons: ['l5-http-architecture', 'l5-net-http-handlers', 'l3-routing-patterns', 'l3-middleware-pattern', 'l5-net-http-server-config', 'l4-goroutine-blocking'],
  goTakeaway:
    'In Go you rarely write the concurrency of a server yourself: `http.Server` starts a goroutine per connection and calls your `Handler` on it, so you write straight-line code that blocks on the database and lets the runtime park it. Your jobs are the parts net/http cannot guess: set `ReadHeaderTimeout` and the other server timeouts, pass `r.Context()` to every call that can wait, keep shared state safe for parallel handlers, and remember that panic recovery covers only the goroutines net/http started.',
  thinking: {
    model: 'Follow one request and ask, at every box, *which goroutine is running this and what is it waiting for?* In net/http the answer is almost always the connection\'s own goroutine, and the wait is either the network, the database or your code.',
    questions: [
      'Which goroutine runs this code, and who started it?',
      'What can this goroutine wait on, and what makes it stop waiting?',
      'What does a slow or malicious client control here: headers, body, read speed?',
      'Is this state shared between requests that run in parallel?',
      'If this line panics or errors, how far does the damage reach?',
      'What will I see in logs and metrics when this goes wrong?',
    ],
    approach: [
      'Draw the path: listener, conn goroutine, middleware, mux, handler, dependencies.',
      'Mark every place the goroutine can block, and check each one takes `r.Context()` or has a timeout.',
      'Bound everything a client controls: header time, body size, total read and write time, idle time.',
      'Check shared state for races and run the tests with `-race`.',
      'Add the eyes last but never skip them: request ID, status, latency by route pattern.',
    ],
    rulesOfThumb: [
      'Never ship a zero-value `http.Server`: set at least `ReadHeaderTimeout`.',
      'Pass `r.Context()` to every call that can wait; a function that can block should accept a context.',
      'Every `go` statement inside a handler needs its own answer to panics, errors and stopping.',
      'Label metrics by route pattern, not raw path. Unbounded labels hurt the metrics system.',
    ],
    misconceptions: [
      { myth: 'net/http runs handlers on a fixed pool of worker threads.', reality: 'Each connection (and each HTTP/2 stream) gets its own goroutine; the runtime multiplexes them onto a few OS threads.' },
      { myth: 'A blocking database call ties up an OS thread.', reality: 'Network waits park the goroutine on the netpoller; the thread moves on to other goroutines.' },
      { myth: 'net/http catches every panic in my server.', reality: 'It recovers only on the goroutines it started. A panic in a goroutine you launched crashes the process.' },
    ],
    models: ['follow-one-request', 'run-it-in-your-head', 'one-owner-per-resource'],
  },
  modelNote: 'A conceptual model: one process is drawn as boxes, timings are illustrative and slowed down so the request can be followed, and the Serve loop shown is simplified from the real net/http code.',
}
