/**
 * Cheatsheet: Inside a Go service. A practical production page for one Go process:
 * net/http and its timeouts, the scheduler, channels and pools, context deadlines,
 * graceful shutdown, and the runtime knobs and tools you reach for on call.
 */
import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'go-service',
  title: 'Inside a Go service',
  blurb: 'What one Go process does with a request, and the settings, idioms and tools that keep it fast and safe in production.',
  sections: [
    // ---------------------------------------------------------------------------
    {
      title: 'One Request Through net/http',
      story: 'go-request-lifecycle',
      cards: [
        {
          title: 'What net/http does for you',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Listen:** `net.Listen` binds the port once at start-up.',
                '**Accept loop:** `Serve` accepts each new TCP connection.',
                '**A goroutine per connection:** it reads and parses requests on that connection.',
                '**Route:** your `Handler` (usually an `http.ServeMux` wrapped in middleware) picks the code to run.',
                '**Handler:** plain blocking code. When it waits on the database, the goroutine parks and frees the thread.',
                '**Respond:** headers, status, body. Then the same goroutine waits for the next request (keep-alive).',
              ],
            },
            { kind: 'tip', text: 'You write straight-line code; the runtime supplies the concurrency. Your jobs are the parts net/http cannot guess: timeouts, `r.Context()`, limits and safe shared state.' },
          ],
          see: [{ story: 'go-request-lifecycle', step: 1 }, { story: 'go-request-lifecycle', step: 2 }, { story: 'go-request-lifecycle', step: 7 }],
          lessons: ['l5-http-architecture', 'l3-http-handlers', 'l3-http-protocol'],
        },
        {
          title: 'Server timeouts',
          blocks: [
            {
              kind: 'table',
              head: ['Field', 'Covers', 'Starting point (illustrative)', 'If you leave it at zero'],
              rows: [
                ['`ReadHeaderTimeout`', 'Reading the request line and headers', '5 s', 'Falls back to `ReadTimeout`; if both are zero, a slow client can hold a goroutine and a socket forever'],
                ['`ReadTimeout`', 'Reading the whole request, body included', '10–30 s; extend per route for uploads', 'Slow bodies are never cut off'],
                ['`WriteTimeout`', 'From the end of the request headers to the end of the response (reset per request)', 'Longer than your slowest legitimate handler', 'A stalled reader can hold the response forever'],
                ['`IdleTimeout`', 'Waiting for the next request on a keep-alive connection', '60–120 s', 'Falls back to `ReadTimeout`; if that is zero too, idle connections never close'],
                ['`MaxHeaderBytes`', 'Size of the request headers', 'Default 1 MB is fine for most', 'Uses the 1 MB default'],
              ],
            },
            {
              kind: 'code',
              code: `srv := &http.Server{
	Addr:              ":8080",
	Handler:           mux,
	ReadHeaderTimeout: 5 * time.Second,
	ReadTimeout:       15 * time.Second,
	WriteTimeout:      30 * time.Second,
	IdleTimeout:       90 * time.Second,
}`,
              caption: 'Never ship `http.ListenAndServe(addr, h)` to the internet: it sets no timeouts at all.',
            },
            { kind: 'tip', text: 'One slow route (an upload, a stream)? Keep the server strict and loosen just that request with `http.NewResponseController(w).SetReadDeadline` / `SetWriteDeadline`.' },
          ],
          see: [{ story: 'go-request-lifecycle', step: 8 }, { story: 'go-request-lifecycle', step: 9 }],
          lessons: ['l3-http-server-config', 'l5-net-http-server-config'],
        },
        {
          title: 'Routing with ServeMux (Go 1.22+)',
          blocks: [
            {
              kind: 'table',
              head: ['Pattern', 'Matches', 'Note'],
              rows: [
                ['`GET /orders/{id}`', 'GET and HEAD on `/orders/42`', 'Read it with `r.PathValue("id")`'],
                ['`POST /orders`', 'POST on exactly `/orders`', 'Other methods on that path get `405` with an `Allow` header'],
                ['`/static/`', 'Everything under `/static/`', 'A trailing slash means the whole subtree'],
                ['`/files/{path...}`', 'The rest of the path, slashes included', 'The `...` wildcard must come last'],
                ['`/{$}`', 'Only `/`', 'Without `{$}`, `/` matches every path'],
              ],
            },
            { kind: 'list', items: ['The most specific pattern wins, whatever the registration order.', 'Two patterns that overlap with neither more specific **panic at registration**, so you find out at start-up, not in production.'] },
          ],
          see: [{ story: 'go-request-lifecycle', step: 3 }],
          lessons: ['l5-routing-servemux', 'l3-routing-patterns', 'l3-routing-precedence'],
        },
        {
          title: 'Middleware and handler hygiene',
          blocks: [
            {
              kind: 'code',
              code: `func logging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		slog.InfoContext(r.Context(), "request",
			"method", r.Method,
			"path", r.URL.Path,
			"dur", time.Since(start))
	})
}`,
              caption: 'A middleware is `func(http.Handler) http.Handler`. Chain outermost first: recover, request ID, logging, limits, auth, then the mux.',
            },
            {
              kind: 'list',
              items: [
                'Cap bodies: `r.Body = http.MaxBytesReader(w, r.Body, 1<<20)`.',
                'Order of a response: set headers, then `WriteHeader` once, then the body. The first `Write` sends the headers.',
                '`return` right after `http.Error`, or you get *superfluous WriteHeader* and a mangled body.',
                'Wrapping `ResponseWriter` to record the status? Add an `Unwrap() http.ResponseWriter` method so `ResponseController` still reaches the real writer.',
              ],
            },
            { kind: 'warn', text: 'net/http recovers a panic in its own goroutine, logs it and drops that connection. A panic in a goroutine **you** started from the handler kills the whole process.' },
          ],
          see: [{ story: 'go-request-lifecycle', step: 4 }, { story: 'go-request-lifecycle', step: 6 }, { story: 'go-request-lifecycle', step: 9 }],
          lessons: ['l3-middleware-pattern', 'l5-middleware-essentials', 'l5-middleware-response-wrapping'],
        },
      ],
    },
    // ---------------------------------------------------------------------------
    {
      title: 'Goroutines Under Load',
      story: 'go-goroutines-under-load',
      cards: [
        {
          title: 'G, M and P',
          blocks: [
            {
              kind: 'table',
              head: ['Letter', 'Is', 'Remember'],
              rows: [
                ['G', 'A goroutine: a function plus a small, growable stack', 'Starts at a few KB, so 100k of them are fine'],
                ['M', 'An OS thread', 'Blocking syscalls and cgo hold one; the runtime adds more as needed'],
                ['P', 'A run permit with a local queue of Gs', '`GOMAXPROCS` of them: at most that many Gs run Go code at once'],
              ],
            },
            {
              kind: 'list',
              items: [
                'Waiting on the network parks the G on the netpoller; the M picks up another G. No thread is held.',
                'A blocking syscall hands its P to another M, so the other goroutines keep running.',
                'Long loops are preempted asynchronously (since Go 1.14), so one busy G cannot starve the rest.',
              ],
            },
          ],
          see: [{ story: 'go-goroutines-under-load', step: 1 }, { story: 'go-goroutines-under-load', step: 2 }, { story: 'go-goroutines-under-load', step: 3 }],
          lessons: ['l4-scheduler-gmp', 'l4-goroutine-stacks', 'l6-runtime-scheduler'],
        },
        {
          title: 'Runtime knobs in a container',
          blocks: [
            {
              kind: 'table',
              head: ['Knob', 'Default', 'Production advice'],
              rows: [
                ['`GOMAXPROCS`', 'Logical CPUs; since Go 1.25 on Linux, capped by the cgroup CPU limit and updated if it changes', 'Leave it alone on 1.25+. On older Go, set it to the CPU limit, or you get throttling stalls. Setting the env var turns off the automatic updates'],
                ['`GOMEMLIMIT`', 'No limit', 'Set about 90% of the container memory limit, e.g. `GOMEMLIMIT=900MiB` for 1 GiB. A soft limit: the GC works harder near it'],
                ['`GOGC`', '100 (heap may grow to about 2× the live heap)', 'Usually leave it. Raise it to trade memory for less GC CPU. `GOGC=off` only together with `GOMEMLIMIT`, and with care'],
                ['`GODEBUG=gctrace=1`', 'Off', 'One line per GC cycle on stderr: heap sizes, pause and CPU share. Turn on briefly while diagnosing'],
              ],
            },
            { kind: 'warn', text: '`GOMEMLIMIT` cannot save a heap that is truly too big: if live data sits near the limit, the GC runs almost constantly and latency suffers. Find the retention with a heap profile.' },
          ],
          see: [{ story: 'go-goroutines-under-load', step: 2 }],
          lessons: ['l4-gomaxprocs', 'l6-gc-tuning', 'l7-container-runtime-tuning'],
        },
        {
          title: 'Where goroutines pile up',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'Goroutine count rises with latency', likely: 'A slow dependency and no deadline: every request waits as a goroutine', act: 'Pass `ctx` with a timeout to the call; cap concurrency; shed early' },
                { see: '`db.Stats().WaitCount` climbing', likely: 'Pool exhausted: unclosed rows or long transactions', act: '`defer rows.Close()`, shorten transactions, size `SetMaxOpenConns`' },
                { see: 'Goroutine dump full of `sync.(*Mutex).Lock`', likely: 'One lock everyone needs', act: 'Shorten the critical section, shard the data, or use atomics; check the mutex profile' },
                { see: 'Load doubles right after a slowdown', likely: 'Clients or your own code retrying at once', act: 'Backoff with jitter, a retry budget, and stop work whose caller left' },
              ],
            },
            { kind: 'tip', text: 'First question: is the count climbing because work arrives faster, or because each piece takes longer? A goroutine profile (`/debug/pprof/goroutine?debug=2`) grouped by stack answers it in one look.' },
          ],
          see: [{ story: 'go-goroutines-under-load', step: 4 }, { story: 'go-goroutines-under-load', step: 6 }, { story: 'go-goroutines-under-load', step: 9 }],
          lessons: ['l4-goroutine-leaks', 'l6-concurrency-contention', 'l5-connection-pooling'],
        },
        {
          title: 'Cap concurrency at the door',
          blocks: [
            {
              kind: 'code',
              code: `func limit(n int, next http.Handler) http.Handler {
	sem := make(chan struct{}, n)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case sem <- struct{}{}:
			defer func() { <-sem }()
			next.ServeHTTP(w, r)
		case <-time.After(100 * time.Millisecond):
			w.Header().Set("Retry-After", "1")
			http.Error(w, "busy", http.StatusServiceUnavailable)
		}
	})
}`,
              caption: 'A buffered channel as a semaphore: wait briefly for a slot, then say no fast.',
            },
            {
              kind: 'list',
              items: [
                'Size `n` with Little’s Law: in-flight ≈ throughput × time per request at the bottleneck, plus a little room.',
                'Inside one request, bound fan-out with `errgroup.Group.SetLimit` (golang.org/x/sync) instead of bare `go` statements.',
                'Stop work nobody waits for: check `ctx.Done()` before expensive steps.',
              ],
            },
          ],
          see: [{ story: 'go-goroutines-under-load', step: 7 }, { story: 'go-goroutines-under-load', step: 8 }],
          lessons: ['l4-errgroup-semaphore', 'l7-reliability-overload'],
        },
      ],
    },
    // ---------------------------------------------------------------------------
    {
      title: 'Channels as Queues',
      story: 'go-channels-backpressure',
      cards: [
        {
          title: 'Channel rules',
          blocks: [
            {
              kind: 'table',
              head: ['Operation', 'nil channel', 'Open channel', 'Closed channel'],
              rows: [
                ['Send `ch <- v`', 'Blocks forever', 'Blocks until a receiver or buffer space', '**Panics**'],
                ['Receive `<-ch`', 'Blocks forever', 'Blocks until a value arrives', 'Drains the buffer, then returns the zero value with `ok == false`'],
                ['`close(ch)`', '**Panics**', 'Wakes every receiver', '**Panics**'],
              ],
            },
            {
              kind: 'list',
              items: [
                'Only the sender closes, and only once. With many senders, close after a `WaitGroup` says all are done.',
                'A nil channel in a `select` disables that case: handy for turning inputs off.',
                'Closing is a broadcast: every receiver sees it. That is how `ctx.Done()` works.',
              ],
            },
          ],
          see: [{ story: 'go-channels-backpressure', step: 9 }],
          lessons: ['l4-send-receive-rules', 'l4-closing-channels', 'l4-channels-ownership'],
        },
        {
          title: 'Which tool for which job',
          blocks: [
            {
              kind: 'table',
              head: ['You need', 'Use', 'Why'],
              rows: [
                ['A hand-off where the sender knows the work was taken', 'Unbuffered channel', 'Send completes only when a receiver takes it'],
                ['To absorb a short burst', 'Buffered channel, sized for the burst', 'Producers keep going while workers catch up'],
                ['One result from a goroutine the caller may abandon', 'Buffered channel of size 1', 'The sender never blocks, so it never leaks'],
                ['At most N things at once', '`chan struct{}` with cap N, or `semaphore.Weighted`', 'A counter that blocks at N'],
                ['Shared state read and written by many goroutines', '`sync.Mutex` or `sync/atomic`', 'A channel here is slower and harder to read'],
                ['Work that must survive a crash or deploy', 'A database table or a message broker', 'A channel lives in memory and dies with the process'],
              ],
            },
          ],
          see: [{ story: 'go-channels-backpressure', step: 3 }, { story: 'go-channels-backpressure', step: 9 }],
          lessons: ['l4-unbuffered-channels', 'l4-buffered-channels', 'l5-background-jobs'],
        },
        {
          title: 'A worker pool',
          blocks: [
            {
              kind: 'code',
              code: `jobs := make(chan Job)
var wg sync.WaitGroup
for range workers {
	wg.Go(func() {
		for j := range jobs {
			process(ctx, j)
		}
	})
}
for _, j := range batch {
	jobs <- j
}
close(jobs)
wg.Wait()`,
              caption: 'The producer owns and closes `jobs`; workers `range` until it is closed. `WaitGroup.Go` needs Go 1.25+.',
            },
            { kind: 'tip', text: 'CPU-bound work: start near `runtime.GOMAXPROCS(0)` workers. I/O-bound work: size the pool from what the downstream can take, not from your CPU count.' },
            { kind: 'tip', text: 'Need the first error to cancel the rest? Use `errgroup.WithContext` and return the error from the worker.' },
          ],
          see: [{ story: 'go-channels-backpressure', step: 2 }, { story: 'go-channels-backpressure', step: 7 }],
          lessons: ['l4-worker-pool', 'l4-waitgroup-go', 'l4-worker-pool-errors'],
        },
        {
          title: 'When work arrives faster than you finish',
          blocks: [
            {
              kind: 'table',
              head: ['Strategy', 'Shape in Go', 'Use when'],
              rows: [
                ['Block (backpressure)', '`jobs <- j`', 'The caller can wait, and slowing it down is the point'],
                ['Shed', '`select` with `default:` → `503` + `Retry-After`', 'Interactive traffic: a fast no beats a slow yes'],
                ['Bounded wait', '`select` on the send, `ctx.Done()` and a timer', 'Bursts are short and a little waiting is fine'],
                ['Drop or sample', '`select` with `default:` and a dropped counter', 'Telemetry and other loss-tolerant data'],
                ['Spill to a durable queue', 'Write to a table or broker, answer `202`', 'Every job must happen, even across restarts'],
              ],
            },
            {
              kind: 'code',
              code: `select {
case jobs <- j:
	w.WriteHeader(http.StatusAccepted)
default:
	w.Header().Set("Retry-After", "2")
	http.Error(w, "queue full", http.StatusServiceUnavailable)
}`,
            },
            { kind: 'warn', text: 'A bigger buffer only delays the problem: it turns into hidden latency, more memory, and more work lost on a crash. Size it from burst length × drain rate.' },
          ],
          see: [{ story: 'go-channels-backpressure', step: 4 }, { story: 'go-channels-backpressure', step: 5 }, { story: 'go-channels-backpressure', step: 6 }],
          lessons: ['l4-select-basics', 'b5-scale-queues-backpressure', 'b5-traffic-load-shedding'],
        },
      ],
    },
    // ---------------------------------------------------------------------------
    {
      title: 'Deadlines with context',
      story: 'go-context-deadlines',
      cards: [
        {
          title: 'The context API at a glance',
          blocks: [
            {
              kind: 'table',
              head: ['Function', 'Use it for'],
              rows: [
                ['`WithTimeout` / `WithDeadline`', 'A time budget for a request or one call'],
                ['`WithCancel`', 'Stopping goroutines you started when you are done with them'],
                ['`WithCancelCause` (1.20), `WithTimeoutCause` (1.21)', 'Saying *why* it stopped; read it with `context.Cause(ctx)`'],
                ['`WithoutCancel` (1.21)', 'Keeping the values but not the cancellation, for work that must outlive the request'],
                ['`AfterFunc` (1.21)', 'Running a cleanup function when the context ends'],
                ['`WithValue`', 'Request-scoped data only (trace ID, caller identity), with an unexported key type. Never optional parameters'],
              ],
            },
          ],
          see: [{ story: 'go-context-deadlines', step: 8 }, { story: 'go-context-deadlines', step: 10 }],
          lessons: ['l3-context-basics', 'l4-context-cancel', 'l4-context-cause'],
        },
        {
          title: 'Rules that prevent most bugs',
          blocks: [
            {
              kind: 'list',
              items: [
                '`ctx context.Context` is the first parameter. Do not store it in a struct.',
                'Always `defer cancel()`. `go vet` flags a lost cancel.',
                'In handlers start from `r.Context()`: it ends when the client disconnects, the HTTP/2 stream is reset, or the handler returns.',
                'A child can only shorten the parent’s deadline, never extend it.',
                'Test with `errors.Is(err, context.DeadlineExceeded)` or `context.Canceled`, not string matching.',
                'No context yet? `context.TODO()`, never `nil`.',
              ],
            },
          ],
          see: [{ story: 'go-context-deadlines', step: 2 }, { story: 'go-context-deadlines', step: 4 }],
          lessons: ['l3-context-http', 'l4-timeouts'],
        },
        {
          title: 'Give every request a budget',
          blocks: [
            {
              kind: 'code',
              code: `func (s *Server) quote(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 800*time.Millisecond)
	defer cancel()
	p, err := s.pricing.Price(ctx, r.PathValue("sku"))
	if errors.Is(err, context.DeadlineExceeded) {
		http.Error(w, "pricing timed out", http.StatusGatewayTimeout)
		return
	}
	if err != nil {
		http.Error(w, "pricing failed", http.StatusBadGateway)
		return
	}
	json.NewEncoder(w).Encode(p)
}`,
              caption: 'One deadline, set at the edge, passed to every call that can wait.',
            },
            { kind: 'tip', text: 'Spend the budget on purpose: leave time to write the response, and give each downstream call a slice smaller than what is left (`time.Until(deadline)`).' },
          ],
          see: [{ story: 'go-context-deadlines', step: 3 }, { story: 'go-context-deadlines', step: 5 }, { story: 'go-context-deadlines', step: 6 }],
          lessons: ['l4-timeouts', 'l3-http-client-production'],
        },
        {
          title: 'Where the deadline stops',
          blocks: [
            {
              kind: 'table',
              head: ['Edge', 'Does ctx reach it?', 'What to do'],
              rows: [
                ['Outbound HTTP', 'Only if you pass it', '`http.NewRequestWithContext(ctx, ...)`; keep `Client.Timeout` as a backstop'],
                ['gRPC', 'Yes: the deadline travels as a header', 'Still check the remaining budget before slow work'],
                ['database/sql', 'Yes, with `QueryContext` / `ExecContext`', 'The driver cancels the query; the plain `Query` methods ignore deadlines'],
                ['Your own protocol or queue', 'No', 'Send the remaining time or an absolute deadline in a header or field'],
                ['A CPU loop or a library that ignores ctx', 'No: cancellation is cooperative', 'Check `ctx.Err()` every N iterations'],
              ],
            },
          ],
          see: [{ story: 'go-context-deadlines', step: 7 }, { story: 'go-context-deadlines', step: 8 }],
          lessons: ['l3-http-client-production', 'l7-communication-resilience'],
        },
        {
          title: 'Work that must outlive the request',
          blocks: [
            {
              kind: 'code',
              code: `bg := context.WithoutCancel(r.Context())
go func() {
	ctx, cancel := context.WithTimeout(bg, 10*time.Second)
	defer cancel()
	if err := s.audit.Record(ctx, ev); err != nil {
		slog.ErrorContext(ctx, "audit failed", "err", err)
	}
}()`,
              caption: 'Keeps trace IDs and other values, drops the request’s cancellation, adds its own timeout.',
            },
            { kind: 'warn', text: 'A goroutine like this still dies on deploy. Track it in shutdown with a `WaitGroup`, or, if it must never be lost, write it to an outbox table or queue instead.' },
          ],
          see: [{ story: 'go-context-deadlines', step: 10 }],
          lessons: ['l4-context-cancel', 'l5-outbox'],
        },
      ],
    },
    // ---------------------------------------------------------------------------
    {
      title: 'Graceful Shutdown',
      story: 'go-graceful-shutdown',
      cards: [
        {
          title: 'The shutdown sequence',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**SIGTERM arrives.** In Kubernetes it is sent while the pod is being removed from Service endpoints, not after.',
                '**Fail readiness** (`/readyz` returns `503`) so no new traffic is routed here.',
                '**Wait a few seconds** for load balancers and endpoints to notice (or use a `preStop` sleep).',
                '**`srv.Shutdown(ctx)`:** closes listeners and idle connections, waits for in-flight requests.',
                '**Stop background work:** cancel worker contexts, close job channels, wait for workers.',
                '**Release the rest:** flush telemetry and logs, close the DB pool, exit 0 before the grace period ends (Kubernetes default: 30 s, then SIGKILL).',
              ],
            },
          ],
          see: [{ story: 'go-graceful-shutdown', step: 4 }, { story: 'go-graceful-shutdown', step: 6 }, { story: 'go-graceful-shutdown', step: 8 }],
          lessons: ['l4-graceful-shutdown', 'l5-graceful-shutdown', 'l7-k8s-probes-shutdown'],
        },
        {
          title: 'main, with a clean exit',
          blocks: [
            {
              kind: 'code',
              code: `ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
defer stop()
go func() {
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}()
<-ctx.Done()
ready.Store(false)          // readiness now fails
time.Sleep(5 * time.Second) // let load balancers notice
shutCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
defer cancel()
if err := srv.Shutdown(shutCtx); err != nil {
	log.Printf("shutdown: %v", err)
}`,
              caption: '`ready` is an `atomic.Bool` read by the readiness handler. Use a fresh context for `Shutdown`: `ctx` is already done.',
            },
          ],
          see: [{ story: 'go-graceful-shutdown', step: 2 }, { story: 'go-graceful-shutdown', step: 4 }, { story: 'go-graceful-shutdown', step: 6 }],
          lessons: ['l4-graceful-shutdown', 'l5-graceful-shutdown'],
        },
        {
          title: 'What Shutdown does and does not do',
          blocks: [
            {
              kind: 'table',
              head: ['Thing', 'Handled by `Shutdown`?', 'What you do'],
              rows: [
                ['Listeners', 'Yes, closed first', 'Nothing'],
                ['Idle keep-alive connections', 'Yes, closed', 'Nothing'],
                ['In-flight requests', 'Waits for them until `ctx` expires, then returns the context error', 'Call `srv.Close()` to force the rest'],
                ['`ListenAndServe`', 'Returns `http.ErrServerClosed` at once', 'Do not treat it as a failure; keep `main` alive until `Shutdown` returns'],
                ['Hijacked connections (WebSockets)', 'No', 'Notify them from `srv.RegisterOnShutdown` and close them yourself'],
                ['Goroutines and consumers you started', 'No', 'Own them: a `context` to stop them, a `WaitGroup` to wait'],
              ],
            },
          ],
          see: [{ story: 'go-graceful-shutdown', step: 4 }, { story: 'go-graceful-shutdown', step: 7 }],
          lessons: ['l4-graceful-shutdown', 'l5-websockets'],
        },
        {
          title: 'Probes and the grace budget',
          blocks: [
            {
              kind: 'table',
              head: ['Probe', 'Asks', 'On failure', 'Do not'],
              rows: [
                ['Liveness', 'Is the process stuck?', 'Container restarts', 'Check the database here: one DB blip would restart every pod'],
                ['Readiness', 'Should I get traffic right now?', 'Removed from endpoints, not restarted', 'Leave it passing during shutdown'],
                ['Startup', 'Am I still booting?', 'Other probes wait', 'Skip it for slow starters, or liveness kills them mid-boot'],
              ],
            },
            {
              kind: 'numbers',
              items: [
                { value: '30 s', label: 'Kubernetes default grace period before SIGKILL' },
                { value: '5–10 s', label: 'readiness wait before Shutdown (illustrative; at least probe period × failure threshold)' },
                { value: '15–20 s', label: 'drain budget for in-flight requests (illustrative)' },
                { value: '2–3 s', label: 'left for flushing and closing (illustrative)' },
              ],
            },
            { kind: 'tip', text: 'All the waits must add up to less than the grace period, and your slowest normal request must fit in the drain budget. Long streams need clients that reconnect.' },
          ],
          see: [{ story: 'go-graceful-shutdown', step: 5 }, { story: 'go-graceful-shutdown', step: 6 }, { story: 'go-graceful-shutdown', step: 9 }],
          lessons: ['l7-k8s-probes-shutdown', 'b6-k8s-config-probes'],
        },
      ],
    },
    // ---------------------------------------------------------------------------
    {
      title: 'Production toolbox',
      cards: [
        {
          title: 'pprof on a private port',
          blocks: [
            {
              kind: 'code',
              code: `import (
	"net/http"
	_ "net/http/pprof"
)

func startDebug() {
	go func() {
		// The blank import registered /debug/pprof/ on DefaultServeMux.
		_ = http.ListenAndServe("localhost:6060", nil)
	}()
}`,
              caption: 'Serve your app on its own mux; keep `/debug/pprof/` on localhost or an internal port only.',
            },
            {
              kind: 'table',
              head: ['Profile', 'How to get it', 'Answers'],
              rows: [
                ['CPU', '`go tool pprof http://localhost:6060/debug/pprof/profile?seconds=30`', 'Where CPU time goes'],
                ['Heap', '`.../debug/pprof/heap` (in-use by default; `-sample_index=alloc_space` for churn)', 'What holds memory, what allocates'],
                ['Goroutine', '`curl .../debug/pprof/goroutine?debug=2`', 'Where every goroutine is blocked'],
                ['Mutex', 'Enable with `runtime.SetMutexProfileFraction`', 'Which locks are contended'],
                ['Block', 'Enable with `runtime.SetBlockProfileRate`', 'Where goroutines wait on channels and locks'],
                ['Execution trace', '`curl -o t.out .../debug/pprof/trace?seconds=5`, then `go tool trace t.out`', 'Scheduler delays, GC pauses, what ran when'],
              ],
            },
            { kind: 'tip', text: '`go tool pprof -http=:8081 <profile>` opens a flame graph. Change one thing, then compare before and after with `-diff_base`.' },
          ],
          see: [{ story: 'go-goroutines-under-load', step: 6 }],
          lessons: ['l6-pprof-live', 'l6-cpu-profiling', 'l6-memory-profiling'],
        },
        {
          title: 'Outbound HTTP client',
          blocks: [
            {
              kind: 'code',
              code: `t := http.DefaultTransport.(*http.Transport).Clone()
t.MaxIdleConns = 200
t.MaxIdleConnsPerHost = 32
client := &http.Client{Timeout: 5 * time.Second, Transport: t}`,
              caption: 'Clone the default transport to keep its proxy, dial and HTTP/2 settings, then raise the limits.',
            },
            {
              kind: 'list',
              items: [
                '`http.Client` has **no timeout** by default, and `http.DefaultClient` is shared by every library: build your own.',
                '`MaxIdleConnsPerHost` defaults to **2**. A busy upstream then churns connections and fills `TIME_WAIT`.',
                'Read the body to the end and `Close` it, or the connection is not reused: `io.Copy(io.Discard, resp.Body)`.',
                'Create one client and share it; it is safe for concurrent use.',
              ],
            },
          ],
          see: [{ story: 'go-context-deadlines', step: 7 }],
          lessons: ['l3-http-client-production', 'l3-http-client-basics'],
        },
        {
          title: 'database/sql pool',
          blocks: [
            {
              kind: 'table',
              head: ['Setting', 'Default', 'Advice'],
              rows: [
                ['`SetMaxOpenConns`', '0 = unlimited', 'Set it. Instances × this must stay under the database’s connection limit'],
                ['`SetMaxIdleConns`', '2', 'Close to max open for steady traffic, or every burst pays for new connections'],
                ['`SetConnMaxLifetime`', '0 = forever', 'A few minutes, shorter than any proxy or server idle kill; lets failover and rebalancing take effect'],
                ['`SetConnMaxIdleTime`', '0 = forever', 'A minute or more, to drop connections a quiet period left unused'],
              ],
            },
            {
              kind: 'list',
              items: [
                'Always `defer rows.Close()` and check `rows.Err()` after the loop.',
                'Transactions: `defer tx.Rollback()` right after `BeginTx`; it is a no-op after `Commit`.',
                'Watch `db.Stats()`: `InUse`, `WaitCount` and `WaitDuration` show pool pressure before users do.',
              ],
            },
          ],
          see: [{ story: 'go-goroutines-under-load', step: 4 }],
          lessons: ['l5-connection-pooling', 'l5-database-sql-pitfalls', 'l5-transactions'],
        },
        {
          title: 'Logs, metrics and correctness tools',
          blocks: [
            {
              kind: 'code',
              code: `h := slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})
slog.SetDefault(slog.New(h))
slog.InfoContext(ctx, "order placed", "order_id", id, "items", n)`,
              caption: 'Structured JSON logs with key-value pairs; pass `ctx` so a handler can add trace IDs.',
            },
            {
              kind: 'table',
              head: ['Tool', 'Run it', 'Catches'],
              rows: [
                ['`go test -race`', 'In CI, on every change', 'Data races (costs roughly 5–10× memory and 2–20× time, so not usually in production)'],
                ['`go vet`', 'In CI', 'Lost cancels, printf mistakes, copied locks'],
                ['`govulncheck ./...`', 'In CI and on a schedule', 'Known vulnerabilities in code paths you actually call'],
                ['`testing/synctest` (Go 1.25+)', 'In tests of timeouts and retries', 'Time-dependent concurrent bugs, without real sleeps'],
              ],
            },
            { kind: 'tip', text: 'Export `runtime.NumGoroutine()`, heap size, GC pause and pool stats as metrics. A climbing goroutine line is the earliest warning of a leak or a slow dependency.' },
          ],
          see: [{ story: 'go-goroutines-under-load', step: 6 }],
          lessons: ['l3-slog-basics', 'l4-race-detector', 'l7-govulncheck'],
        },
      ],
    },
    // ---------------------------------------------------------------------------
    {
      title: 'Numbers to remember',
      cards: [
        {
          title: 'Runtime and library facts',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~2 KB', label: 'smallest goroutine stack; it grows and shrinks as needed' },
                { value: '~1 µs', label: 'to start a goroutine (order of magnitude)' },
                { value: '~10–100 ns', label: 'an uncontended mutex lock or channel operation (order of magnitude)' },
                { value: '2×', label: 'heap growth over live data before the next GC cycle at GOGC=100' },
                { value: '1 MB', label: 'default MaxHeaderBytes for http.Server' },
                { value: '2', label: 'default idle connections per host in http.Transport, and default idle conns in database/sql' },
                { value: '90 s / 10 s', label: 'DefaultTransport idle-connection and TLS-handshake timeouts' },
                { value: '0', label: 'default timeout of http.Client and http.Server fields: none at all' },
              ],
            },
          ],
          see: [{ story: 'go-goroutines-under-load', step: 1 }, { story: 'go-request-lifecycle', step: 8 }],
          lessons: ['l4-goroutine-stacks', 'l6-gc-tuning'],
        },
        {
          title: 'Starting points (illustrative, tune to your SLO)',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '5 s', label: 'ReadHeaderTimeout' },
                { value: '60–120 s', label: 'IdleTimeout for keep-alive connections' },
                { value: '100 ms–2 s', label: 'a per-request budget for an interactive API' },
                { value: '< caller’s budget', label: 'every outbound call timeout' },
                { value: '~90%', label: 'GOMEMLIMIT as a share of the container memory limit' },
                { value: 'GOMAXPROCS(0)', label: 'workers for CPU-bound pools' },
                { value: '30 s', label: 'Kubernetes grace period: readiness wait + drain + cleanup must fit inside' },
              ],
            },
          ],
          see: [{ story: 'go-context-deadlines', step: 3 }, { story: 'go-graceful-shutdown', step: 9 }],
          lessons: ['l3-http-server-config', 'l7-container-runtime-tuning'],
        },
      ],
    },
    // ---------------------------------------------------------------------------
    {
      title: 'If you see this',
      cards: [
        {
          title: 'Symptom → likely cause → what to do',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'Goroutine count climbs and never comes back down', likely: 'A leak: blocked sends or receives, a missing cancel, unclosed response bodies', act: 'Goroutine profile with `debug=2`, group by stack, fix the owner of that goroutine' },
                { see: 'p99 explodes when one dependency slows, CPU stays low', likely: 'No deadlines; requests queue up as goroutines', act: 'Timeout every call via `ctx`, cap concurrency, shed with `503`' },
                { see: '502s or connection resets on every deploy', likely: 'The process exits on SIGTERM, or traffic still arrives after it stops', act: 'Catch the signal, fail readiness, wait, then `Shutdown`' },
                { see: 'Container OOMKilled although the heap looked fine locally', likely: 'No `GOMEMLIMIT`: the GC lets the heap reach about 2× live data', act: 'Set `GOMEMLIMIT` near 90% of the limit; check a heap profile for retention' },
                { see: 'Latency spikes and CPU throttling in containers', likely: 'Old Go with `GOMAXPROCS` equal to host CPUs, above the cgroup limit', act: 'Go 1.25+ default, or set `GOMAXPROCS` to the CPU limit' },
                { see: 'Many sockets in `TIME_WAIT`, slow outbound calls', likely: 'Bodies not drained and closed, or only 2 idle conns per host', act: 'Drain and close every body; raise `MaxIdleConnsPerHost`' },
                { see: 'Requests stuck waiting for a DB connection', likely: 'Rows left open or long transactions holding connections', act: '`defer rows.Close()`, short transactions, watch `WaitCount`' },
                { see: '`context deadline exceeded` across many services at once', likely: 'One slow hop eats the shared budget', act: 'Trace it; log `time.Until(deadline)` at each hop; give each hop a slice' },
                { see: '`http: superfluous response.WriteHeader call` in logs', likely: 'The handler keeps going after writing an error', act: '`return` right after `http.Error`' },
                { see: 'The whole process dies from a panic in a handler', likely: 'The panic was in a goroutine the handler started', act: 'Recover inside goroutines you start, or do not start them there' },
                { see: '`panic: send on closed channel`', likely: 'A receiver, or one of many senders, closed the channel', act: 'One owner closes, after a `WaitGroup` says all senders finished' },
                { see: '`fatal error: concurrent map writes`', likely: 'A plain map shared between handlers', act: 'Guard it with a mutex; run tests with `-race`' },
                { see: 'High CPU in `runtime.mallocgc` and GC workers', likely: 'Allocation churn on a hot path', act: 'Heap profile with `alloc_space`; preallocate, reuse buffers, avoid needless conversions' },
              ],
            },
          ],
          see: [{ story: 'go-goroutines-under-load', step: 6 }, { story: 'go-graceful-shutdown', step: 9 }, { story: 'go-context-deadlines', step: 5 }],
          lessons: ['l4-goroutine-leaks', 'l4-mistakes-catalogue', 'l6-allocation-reducing'],
        },
      ],
    },
  ],
}
