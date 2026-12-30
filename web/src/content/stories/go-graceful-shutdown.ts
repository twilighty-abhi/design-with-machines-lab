import type { Scene, SceneEntity, SceneLink, SceneFlow, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type E = Partial<SceneEntity>
const users = (x: E = {}): SceneEntity => ({ kind: 'users', x: -15, y: 3.5, count: 8, label: 'clients', sub: '600 req/s', ...x })
const lb = (x: E = {}): SceneEntity => ({ kind: 'lb', x: -8.5, y: 3.5, label: 'load balancer', sub: 'follows readiness', ...x })
const podA = (x: E = {}): SceneEntity => ({ kind: 'server', x: 0, y: -5, label: 'pod A', sub: 'v1 · old', go: 'http.Server', load: 0.45, ...x })
const podB = (x: E = {}): SceneEntity => ({ kind: 'server', x: 0, y: 4, label: 'pod B', sub: 'v2 · new', go: 'http.Server', load: 0.45, ...x })
const workers = (x: E = {}): SceneEntity => ({ kind: 'goroutine', x: 7, y: -5, label: 'job workers', sub: 'pod A', go: 'range jobs', load: 0.5, ...x })
const db = (x: E = {}): SceneEntity => ({ kind: 'db', x: 15, y: -5, label: 'orders db', go: '*sql.DB', ...x })
const k8s = (x: E = {}): SceneEntity => ({ kind: 'ci', x: -2, y: -13, label: 'Kubernetes', sub: 'rolling update', ...x })

type Parts = { u?: E; l?: E; a?: E; b?: E; w?: E; d?: E; k?: E }
const ents = (o: Parts = {}) => ({
  users: users(o.u), lb: lb(o.l), podA: podA(o.a), podB: podB(o.b), workers: workers(o.w), db: db(o.d), k8s: k8s(o.k),
})
const links = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ul: { from: 'users', to: 'lb', ...extra.ul },
  la: { from: 'lb', to: 'podA', ...extra.la },
  lb2: { from: 'lb', to: 'podB', ...extra.lb2 },
  aw: { from: 'podA', to: 'workers', style: 'dashed', ...extra.aw },
  wd: { from: 'workers', to: 'db', ...extra.wd },
  bd: { from: 'podB', to: 'db', via: [[15, 4]], ...extra.bd },
  sig: { from: 'k8s', to: 'podA', label: 'SIGTERM', style: 'off', ...extra.sig },
})
const both = (rate = 3): SceneFlow[] => [
  { route: ['ul', ['la', 'lb2']], pick: 'rr', rate, back: true },
  { route: ['aw', 'wd'], rate: 0.8, kind: 'msg' },
  { route: ['bd'], rate: 1, back: true },
]
const onlyB = (rate = 3): SceneFlow[] => [
  { route: ['ul', 'lb2'], rate, back: true },
  { route: ['bd'], rate: 1.5, back: true },
]
const steady = (o: Parts = {}): Scene => ({ entities: ents(o), links: links(), flows: both() })
const signal = { route: ['sig'], rate: 0.6, kind: 'ping' as const }

export const story: Story = {
  id: 'go-graceful-shutdown',
  part: 'go-service',
  title: 'Graceful Shutdown',
  summary: 'Stop taking new work, finish what is in flight, then exit: deploys without dropped requests.',
  minutes: 9,
  level: 'intermediate',
  metrics: [
    { id: 'inflight', label: 'In flight on pod A', unit: 'count' },
    { id: 'dropped', label: 'Requests cut off', unit: 'count', good: 'low' },
    { id: 'errors', label: 'Errors', unit: 'pct', good: 'low' },
    { id: 'since', label: 'Since SIGTERM', unit: 'ms' },
  ],
  legend: ['req', 'res', { kind: 'msg', label: 'background job' }, { kind: 'ping', label: 'signal / probe' }, { kind: 'fail', label: 'cut off / refused' }],
  goals: [
    { text: 'What SIGTERM does to a Go program by default', step: 1 },
    { text: 'Catching signals with signal.NotifyContext', step: 2 },
    { text: 'Making sure SIGTERM reaches the Go process in a container', step: 3 },
    { text: 'What http.Server.Shutdown does, step by step', step: 4 },
    { text: 'Why readiness must flip before draining', step: 6 },
    { text: 'Stopping workers and closing resources in order', step: 8 },
    { text: 'Fitting it all inside the grace period', step: 9 },
    { text: 'Proving zero dropped requests on every deploy', step: 11 },
  ],
  steps: [
    {
      short: 'Deploy day',
      chapter: 'setup',
      title: 'Deploy day',
      body: [
        'We are rolling out v2 of our orders API on Kubernetes. Pod B (v2) is up and ready, so Kubernetes now retires pod A (v1). Pod A is serving about 50 requests right now and its background workers are halfway through three jobs.',
        'Kubernetes does two things at about the same time: it starts removing pod A from the load balancer\'s endpoints, and it sends the process **SIGTERM**. If the process has not exited after the grace period, 30 seconds by default, it sends **SIGKILL**.',
      ],
      callout: { kind: 'tip', text: 'Other platforms differ in names and timings, but the shape is the same: a polite signal, a deadline, then a forced kill.' },
      metrics: { inflight: 50, dropped: 0, errors: 0, since: 0 },
      scene: steady({ b: { state: 'new' } }),
    },
    {
      short: 'Exit now',
      chapter: 'problem',
      title: 'SIGTERM ends the process on the spot',
      body: [
        'Our `main` never asked about signals, so Go uses the default: SIGTERM terminates the program immediately. Deferred functions do not run, and neither does anything else.',
        'The 50 in-flight requests are cut mid-response; the load balancer turns them into `502`s. One background job wrote half its rows. This happens on *every* deploy, so a team that deploys ten times a day drops requests ten times a day.',
      ],
      callout: { kind: 'warn', text: 'A crash and a deploy look the same to your users if the process does not handle SIGTERM.' },
      changes: ['+ SIGTERM', '− Pod A exits instantly', '~ 50 requests cut off', '~ A job left half-done'],
      metrics: { inflight: 0, dropped: 50, errors: 3, since: 0 },
      scene: {
        entities: ents({
          a: { state: 'down', load: 0, tags: [{ text: 'killed mid-request', tone: 'red', icon: 'alert' }] },
          w: { state: 'down', load: 0, tags: [{ text: 'job half-done', tone: 'red', icon: 'bug' }] },
          k: { tags: [{ text: 'SIGTERM', icon: 'zap' }] },
        }),
        links: links({ la: { fail: 1 }, sig: { style: 'solid' }, aw: { style: 'cut' } }),
        flows: [{ route: ['ul', ['la', 'lb2']], pick: 'rr', rate: 3, back: true }, { route: ['la'], rate: 1.2, kind: 'fail' }, signal],
      },
    },
    {
      short: 'Catch it',
      chapter: 'technique',
      title: 'Catch the signal',
      body: [
        '`signal.NotifyContext` returns a context that is cancelled when SIGTERM (or Ctrl-C) arrives. The server runs in its own goroutine, and `main` blocks on `<-ctx.Done()` until it is time to stop.',
        'Catching the signal does not stop anything by itself. It gives us the moment to start shutting down in an order we choose.',
      ],
      changes: ['+ signal.NotifyContext', '~ Server runs in a goroutine', '~ main waits for the signal'],
      metrics: { inflight: 50, dropped: 0, errors: 0, since: 0 },
      scene: {
        entities: ents({ a: { tags: [{ text: 'signal caught', tone: 'green', icon: 'check' }] }, k: { tags: [{ text: 'SIGTERM', icon: 'zap' }] } }),
        links: links({ sig: { style: 'solid' } }),
        flows: [...both(), signal],
      },
      go: {
        code: `func main() {
	ctx, stop := signal.NotifyContext(context.Background(),
		os.Interrupt, syscall.SIGTERM)
	defer stop()

	srv := &http.Server{Addr: ":8080", Handler: routes()}
	go func() {
		err := srv.ListenAndServe()
		if !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("listen: %v", err)
		}
	}()

	<-ctx.Done() // SIGTERM or Ctrl-C
	stop()       // a second signal now kills at once
	shutdown(srv)
}`,
        caption: '`ListenAndServe` returns `http.ErrServerClosed` once shutdown starts, which is expected, not a failure. Calling `stop()` early restores the default, so a second Ctrl-C still works.',
        lesson: 'b6-linux-processes',
      },
    },
    {
      short: 'PID 1',
      chapter: 'case',
      title: 'Case: works on a laptop, hangs in the pod',
      predict: {
        question: 'Ctrl-C stops the server cleanly on a laptop. In the pod, SIGTERM arrives, nothing happens, and 30 seconds later the pod is killed. What could be swallowing the signal?',
        hint: 'Kubernetes signals the first process in the container. Which process is that?',
      },
      body: [
        'Kubernetes sends SIGTERM to the container\'s main process, PID 1. Our Dockerfile used the shell form, `CMD ./orders`, which runs `/bin/sh -c ./orders`. Depending on the shell and the command line, the shell can stay as PID 1 with our binary as its child, and a shell does not forward SIGTERM to its children. Go never hears it, waits out the grace period, and dies by SIGKILL with exit code 137.',
        'Use the exec form, `ENTRYPOINT ["/orders"]`, so the Go binary is PID 1 itself, or a tiny init such as tini that forwards signals. If a wrapper script is unavoidable, end it with `exec ./orders`.',
      ],
      callout: { kind: 'tip', text: 'Test it the way production does it: run the image, send `docker kill --signal=TERM`, and check that the logs show your shutdown steps and the exit status is 0.' },
      changes: ['~ Shell form → exec form', '+ Go binary is PID 1', '~ Exit 137 → exit 0'],
      metrics: { inflight: 50, dropped: 50, errors: 3, since: 30000 },
      scene: {
        entities: ents({
          a: { state: 'slow', tags: [{ text: 'PID 1: /bin/sh', tone: 'red', icon: 'ban' }, { text: 'signal lost', tone: 'amber', icon: 'alert' }] },
          k: { tags: [{ text: 'SIGKILL at 30 s', tone: 'red', icon: 'timer' }] },
        }),
        links: links({ sig: { style: 'cut' } }),
        flows: [...both(), signal],
      },
    },
    {
      short: 'Shutdown',
      chapter: 'technique',
      title: 'Shutdown: close the door, finish the room',
      predict: {
        question: '`ListenAndServe` returns the moment shutdown begins. If `main` returned right then, what would happen to the requests still running?',
      },
      body: [
        '`srv.Shutdown(ctx)` closes the listeners so no new connections are accepted, closes connections that are idle, turns off keep-alive, then waits for active requests to finish. It returns when they are all done, or with the context\'s error if the context expires first.',
        'Watch out: `ListenAndServe` returns *immediately* when shutdown begins. If `main` returned at that point, the process would exit with requests still running. `main` must wait for `Shutdown` itself to return.',
      ],
      callout: { kind: 'insight', text: 'Our requests take under a second, so a 20-second drain is generous. The context is a ceiling, not a delay.' },
      changes: ['+ srv.Shutdown with 20 s limit', '~ Listener closed', '~ In flight 50 → 12, draining'],
      metrics: { inflight: 12, dropped: 0, errors: 0, since: 400 },
      scene: {
        entities: ents({ a: { state: 'off', load: 0.15, tags: [{ text: 'draining', tone: 'amber', icon: 'hourglass' }] } }),
        links: links({ la: { style: 'dashed' } }),
        flows: [...onlyB(2.5), { route: ['aw', 'wd'], rate: 0.8, kind: 'msg' }],
      },
      go: {
        code: `func shutdown(srv *http.Server) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	// Closes listeners and idle connections, then waits for
	// active requests to finish or for ctx to expire.
	if err := srv.Shutdown(ctx); err != nil {
		log.Printf("drain incomplete: %v", err)
		srv.Close() // force-close whatever is left
	}
}`,
        caption: 'The drain gets its own fresh context: the signal context is already cancelled, so using it would make `Shutdown` give up at once.',
        lesson: 'l5-graceful-shutdown',
      },
    },
    {
      short: 'Still coming',
      chapter: 'problem',
      title: 'Traffic still arrives after SIGTERM',
      predict: {
        question: 'Kubernetes removes pod A from the endpoints and sends SIGTERM at about the same moment, and pod A closes its listener at once. Can new requests still reach pod A?',
        hint: 'Every load balancer and node proxy has to hear about the change first.',
      },
      body: [
        'Removing a pod from the endpoints is not instant. Load balancers and every node\'s proxy learn about it a little later, often a few seconds. Until then, they keep sending new connections to pod A.',
        'But pod A closed its listener the moment SIGTERM arrived. Those new connections are refused, and a small burst of errors shows up on every deploy, even with `Shutdown` in place.',
      ],
      callout: { kind: 'warn', text: 'SIGTERM and "stop sending me traffic" race each other. Shutting the door first means people walk into it.' },
      changes: ['~ LB still routes to pod A', '+ Connections refused', '~ Errors 0% → 2%'],
      metrics: { inflight: 12, dropped: 0, errors: 2, since: 1500 },
      scene: {
        entities: ents({
          l: { tags: [{ text: 'not updated yet', tone: 'amber', icon: 'clock' }] },
          a: { state: 'off', load: 0.15, tags: [{ text: 'listener closed', tone: 'red', icon: 'ban' }] },
        }),
        links: links({ la: { fail: 0.6 } }),
        flows: [...both(3), { route: ['la'], rate: 1, kind: 'fail' }],
      },
    },
    {
      short: 'Readiness',
      chapter: 'solution',
      title: 'Fail readiness, wait, then drain',
      body: [
        'Reverse the order. On SIGTERM, first make the readiness check fail, so `/readyz` returns `503`. Keep serving normally while load balancers notice and stop sending traffic. After a few seconds, call `Shutdown`.',
        'Liveness must keep passing during this time. A failing *liveness* check tells Kubernetes to restart the container, which is the opposite of a graceful exit.',
      ],
      callout: { kind: 'tip', text: 'A `preStop` hook that sleeps a few seconds does the same wait outside your code. Either way, the wait counts against the grace period.' },
      changes: ['+ Readiness flips to 503 first', '+ 5 s wait before Shutdown', '~ Errors 2% → 0%'],
      metrics: { inflight: 30, dropped: 0, errors: 0, since: 3000 },
      scene: {
        entities: ents({
          a: { load: 0.25, tags: [{ text: 'not ready', tone: 'amber', icon: 'flag' }, { text: 'still serving', tone: 'green', icon: 'check' }] },
          l: { tags: [{ text: 'probe: 503', icon: 'heart' }] },
        }),
        links: links({ la: { style: 'dashed' } }),
        flows: [
          { route: ['ul', ['la', 'lb2']], pick: 'weights', weights: [0.15, 0.85], rate: 3, back: true },
          { route: ['la'], rate: 0.5, kind: 'ping', bounce: true },
          { route: ['aw', 'wd'], rate: 0.8, kind: 'msg' },
          { route: ['bd'], rate: 1.2, back: true },
        ],
      },
      go: {
        code: `var ready atomic.Bool
ready.Store(true)

mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
	if !ready.Load() {
		http.Error(w, "draining", http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusOK)
})

<-ctx.Done()
ready.Store(false)          // 1. stop receiving new traffic
time.Sleep(5 * time.Second) // 2. let load balancers notice
shutdown(srv)               // 3. drain what is in flight`,
        caption: 'An `atomic.Bool` is enough: the probe handler reads it from many goroutines while `main` flips it once.',
        lesson: 'b6-k8s-config-probes',
      },
    },
    {
      short: 'Long lived',
      chapter: 'technique',
      title: 'Long requests and WebSockets',
      body: [
        '`Shutdown` waits for *requests*, but it does not track hijacked connections such as WebSockets. Register a function with `srv.RegisterOnShutdown` that tells those connections to close politely.',
        'Long streaming handlers will hold the drain until its deadline. Give the server a `BaseContext` you can cancel, and cancel it when the drain is nearly out of time, so those handlers see `r.Context()` end and can finish early.',
      ],
      changes: ['+ RegisterOnShutdown for WebSockets', '+ Cancellable BaseContext', '~ In flight 30 → 2'],
      metrics: { inflight: 2, dropped: 0, errors: 0, since: 9000 },
      scene: {
        entities: ents({
          a: { state: 'off', load: 0.05, tags: [{ text: '2 streams left', tone: 'amber', icon: 'hourglass' }] },
        }),
        links: links({ la: { style: 'dashed' } }),
        flows: [...onlyB(3), { route: ['aw', 'wd'], rate: 0.6, kind: 'msg' }],
      },
    },
    {
      short: 'In order',
      chapter: 'technique',
      title: 'Stop the rest in the right order',
      body: [
        'HTTP is drained, but pod A also runs job workers. Stop them next: cancel their context or close their job channel, then `wg.Wait()` for the jobs in progress to finish. Only then flush logs and metrics and call `db.Close()`.',
        'The order matters because each step depends on the next one still working. Close the database first and the draining requests and jobs fail on their last query.',
        'If the workers pull from a queue, stop fetching first and let the jobs in hand finish. A message that was never acknowledged goes back to the queue and another pod picks it up, so the handler must be safe to run twice.',
      ],
      callout: { kind: 'insight', text: 'A useful rule: shut down in the reverse order of startup. What started last, the HTTP server, stops first.' },
      changes: ['~ Workers finish current jobs', '+ wg.Wait()', '~ Then flush, then db.Close()'],
      metrics: { inflight: 0, dropped: 0, errors: 0, since: 10500 },
      scene: {
        entities: ents({
          a: { state: 'off', load: 0, tags: [{ text: 'HTTP drained', tone: 'green', icon: 'check' }] },
          w: { state: 'slow', load: 0.3, tags: [{ text: 'finishing 3 jobs', tone: 'amber', icon: 'hourglass' }] },
          d: { tags: [{ text: 'closes last', icon: 'lock' }] },
        }),
        links: links({ la: { style: 'off' }, aw: { style: 'off' } }),
        flows: [...onlyB(3), { route: ['wd'], rate: 0.6, kind: 'msg', speed: 0.6 }],
      },
    },
    {
      short: 'Budget',
      chapter: 'tradeoff',
      title: 'Everything must fit the grace period',
      body: [
        'All of it has to finish before SIGKILL: a 5 s readiness wait, up to 20 s of HTTP drain and a few seconds for workers and cleanup make about 28 s, inside the default 30. If your jobs take minutes, raise the grace period or make the jobs stoppable.',
        'And plan for the day it does not fit, or the node simply dies. Graceful shutdown is best effort. Jobs should be safe to retry, and anything that must not be lost should be recorded durably before it is acknowledged.',
      ],
      changes: ['~ 5 s wait + 20 s drain + 3 s cleanup', '~ Under the 30 s grace period'],
      metrics: { inflight: 0, dropped: 0, errors: 0, since: 28000 },
      scene: {
        entities: ents({
          a: { state: 'off', load: 0 },
          w: { state: 'off', load: 0 },
          k: { tags: [{ text: 'SIGKILL at 30 s', tone: 'red', icon: 'timer' }] },
        }),
        links: links({ la: { style: 'off' }, aw: { style: 'off' }, wd: { style: 'off' }, sig: { style: 'dashed' } }),
        flows: [...onlyB(3), signal],
      },
    },
    {
      short: 'Zero errors',
      chapter: 'case',
      title: 'Case: a deploy nobody noticed',
      body: [
        'Run the deploy again with everything in place. SIGTERM arrives; readiness fails; within a few seconds the load balancer sends everything to pod B. Pod A finishes its last requests and jobs, closes the database and exits with status 0 after about 11 seconds.',
        'Zero requests cut off, zero errors. Repeat that for every pod, and a rolling deploy becomes a non-event.',
      ],
      changes: ['− Pod A exited cleanly', '~ Pod B serves all traffic', '~ Cut off 0, errors 0%'],
      metrics: { inflight: 0, dropped: 0, errors: 0, since: 11000 },
      scene: {
        entities: ents({
          a: { state: 'ghost', load: 0, tags: [{ text: 'exit 0', tone: 'green', icon: 'check' }] },
          w: { state: 'ghost', load: 0 },
          b: { load: 0.7 },
        }),
        links: links({ la: { style: 'off' }, aw: { style: 'off' }, wd: { style: 'off' } }),
        flows: onlyB(3.5),
      },
    },
    {
      short: 'Prove it',
      chapter: 'technique',
      title: 'Prove it on every deploy',
      body: [
        'Graceful shutdown breaks quietly: someone adds a worker that ignores its context, or a new image goes back to the shell form. So test it. Point a load generator at a staging service, trigger a rolling update, and fail the check if a single request gets a non-2xx answer.',
        'In production, log each phase with its duration (signal received, readiness off, HTTP drained, workers done, exit) and watch three numbers per deploy: load balancer `502`/`503` counts, shutdown duration, and how many pods ended with exit code 137. A drain that creeps toward the grace period is a warning before it becomes an outage.',
      ],
      callout: { kind: 'insight', text: 'Rolling updates also need spare capacity. While pod A drains, the others carry its share, so plan the surge or headroom for that.' },
      changes: ['+ Rollout under load in CI', '+ Phase durations in logs', '+ Alert on exit 137 and 5xx per deploy'],
      metrics: { inflight: 0, dropped: 0, errors: 0, since: 11000 },
      scene: {
        entities: {
          ...ents({ a: { state: 'ghost', load: 0 }, w: { state: 'ghost', load: 0 }, b: { load: 0.7 } }),
          mon: { kind: 'monitor', x: -2, y: 14, label: 'deploy dashboard', sub: '5xx · drain · exit 137', state: 'new', tags: [{ text: 'drain 11 s / 30 s', tone: 'green', icon: 'gauge' }] },
        },
        links: { ...links({ la: { style: 'off' }, aw: { style: 'off' }, wd: { style: 'off' } }), lm: { from: 'lb', to: 'mon', style: 'dashed' } },
        flows: [...onlyB(3.5), { route: ['lm'], rate: 0.6 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Make sure SIGTERM reaches the Go binary, then catch it with `signal.NotifyContext`. Fail readiness and wait so traffic moves away. Call `srv.Shutdown` with a fresh, bounded context and wait for it to return. Then stop workers, flush, and close the database, all inside the grace period, while designing jobs to survive the day a SIGKILL wins anyway. Then prove it with a rollout under load on every change.',
        'Draining only works because a load balancer can move traffic to the other pods. See how it picks them in **Load Balancing**.',
      ],
      metrics: { inflight: 0, dropped: 0, errors: 0, since: 11000 },
      scene: steady({ a: { sub: 'v2 · replacement' } }),
    },
  ],
  lessons: ['l5-graceful-shutdown', 'l4-graceful-shutdown', 'b6-linux-processes', 'b6-k8s-config-probes', 'l4-waitgroup', 'b6-delivery-strategies'],
  goTakeaway:
    'In Go graceful shutdown is a short, ordered block at the end of `main`: wait on the context from `signal.NotifyContext`, flip an `atomic.Bool` that your readiness handler reads, sleep a few seconds, call `srv.Shutdown` with a fresh `context.WithTimeout`, then cancel your workers\' context and `wg.Wait()` for them before closing the `*sql.DB`. Remember that `ListenAndServe` returns `http.ErrServerClosed` as soon as shutdown starts, so `main` must wait for `Shutdown` to return, and that hijacked connections such as WebSockets need `RegisterOnShutdown`.',
  modelNote: 'A conceptual model: request counts and timings are illustrative, Kubernetes behaviour is simplified to the steps that matter, and packets are slowed down so the drain can be followed.',
  thinking: {
    model:
      'Shutdown is startup in reverse, against a clock: first stop new work from arriving, then finish what is in flight, then release what everything else depended on, all before the forced kill.',
    questions: [
      'What sends the stop signal, and does it actually reach my process?',
      'How long until the forced kill?',
      'How does traffic learn to stop coming here, and how long does that take?',
      'What is in flight right now: requests, streams, background jobs, buffered logs and metrics?',
      'Which parts depend on which, so what must stop first and what must close last?',
      'What happens to half-done work if the kill wins anyway?',
    ],
    approach: [
      'List everything the process runs and what each part depends on.',
      'Order the stop: readiness off, wait, drain HTTP, stop workers, flush, close pools.',
      'Give each phase a bound and check that the sum fits inside the grace period with margin.',
      'Make unfinished work safe to repeat: idempotent handlers, acknowledge only after the work is done.',
      'Test it with a load generator during a real rollout, and watch 5xx counts and exit codes on every deploy.',
    ],
    rulesOfThumb: [
      'Stop in the reverse order of startup.',
      'Fail readiness on shutdown, never liveness.',
      'Readiness wait + drain limit + cleanup must stay under the grace period.',
      'Any job can be killed half-way, so design it to be retried.',
    ],
    misconceptions: [
      { myth: '`srv.Shutdown` waits for everything my program is doing.', reality: 'It waits only for HTTP requests. Hijacked connections, your own goroutines and workers need their own stop and wait.' },
      { myth: 'Handling SIGTERM in code is enough for zero-error deploys.', reality: 'The signal may never reach you (a shell as PID 1), and load balancers keep sending traffic for a few seconds after it arrives.' },
    ],
    models: ['one-owner-per-resource', 'what-if-it-fails', 'assume-it-happens-twice'],
  },
}
