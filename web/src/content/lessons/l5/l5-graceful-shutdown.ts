import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5c.ts'

export const lesson: Lesson = {
  id: 'l5-graceful-shutdown',
  moduleId: 'l5-m30-graceful-shutdown',
  title: 'Graceful shutdown of an HTTP service',
  minutes: 14,
  glossary: ['graceful-shutdown', 'sd-connection-draining', 'sd-probe', 'context', 'waitgroup', 'sd-disposability'],
  objectives: [
    'Turn SIGTERM and Ctrl-C into context cancellation with signal.NotifyContext',
    'Drain in-flight requests with http.Server.Shutdown and a deadline',
    'Order shutdown: readiness off, stop accepting, drain, stop workers, close the database last',
    'Handle connections Shutdown does not track (WebSockets, hijacked) with RegisterOnShutdown',
  ],
  skills: ['backend', 'production', 'concurrency'],
  intro: md(
    "Every deploy, autoscaling event and node drain stops your process. Kubernetes, systemd and Docker send `SIGTERM`, wait a grace period (30 seconds by default in Kubernetes), then send `SIGKILL`. A process that just dies on `SIGTERM` cuts off every in-flight request: users see 502s and half-finished work, on every deploy.",
    "A graceful shutdown uses the grace period: stop taking new work, finish the work in progress, then release resources **in reverse order of dependency**. In Go that is `signal.NotifyContext` to notice the signal, `http.Server.Shutdown` to drain HTTP, context cancellation plus `WaitGroup`s for workers, and `db.Close()` last of all.",
  ),
  analogy: md(
    "Closing a restaurant for the night. First turn the sign to *Closed* (readiness off) so no new guests are seated, and lock the front door (stop accepting). Guests already eating finish their meals (drain in-flight requests). Then the kitchen finishes the orders already on the rail (workers). Only when nobody needs the kitchen do you turn off the gas (close the database). Turning off the gas first would ruin every meal still cooking.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /report', 'GET /healthz'],
        middleware: ['logging', 'recover'],
        withDB: true,
      },
    },
    caption: md(
      "Follow one request through the server: accepted on a connection goroutine, through middleware, into the handler and the database, and back. `Shutdown` closes the **listener** (the entry point) immediately, but it does not interrupt this path: it waits until the connection returns to idle after the response, then closes it. That is why the database must stay open until `Shutdown` returns. Timings and data in the simulation are illustrative.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concurrency', props: { scenario: 'select' } },
      caption: md(
        "Shutdown signalling is a `select` on `ctx.Done()`: every worker loop has a case for it alongside its real work, so cancelling one context reaches all of them. Conceptual simulation of `select`.",
      ),
    },
  ],
  internals: md(
    "### A production main",
    fence(`func main() {
	cfg := mustLoadConfig()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	db := mustOpenDB(cfg.DatabaseURL)
	var ready atomic.Bool
	srv := &http.Server{Addr: cfg.Addr, Handler: routes(db, &ready), ReadHeaderTimeout: 5 * time.Second}

	workerCtx, stopWorkers := context.WithCancel(context.Background())
	var workers sync.WaitGroup
	startWorkers(workerCtx, &workers, db)

	go func() {
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("listen: %v", err)
		}
	}()
	ready.Store(true)
	log.Printf("listening on %s", cfg.Addr)

	<-ctx.Done() // SIGTERM or Ctrl-C
	stop()       // a second Ctrl-C now kills the process immediately
	log.Printf("shutting down: %v", context.Cause(ctx))

	ready.Store(false)          // /readyz returns 503: the load balancer stops routing here
	time.Sleep(cfg.DrainDelay) // give it time to notice (a few seconds)

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("http shutdown: %v", err) // deadline hit: some requests were cut off
	}
	stopWorkers()
	workers.Wait()
	if err := db.Close(); err != nil {
		log.Printf("db close: %v", err)
	}
	log.Print("bye")
}`),
    "### signal.NotifyContext",
    "`signal.NotifyContext(parent, os.Interrupt, syscall.SIGTERM)` returns a context that is cancelled when one of the signals arrives. While it is registered, those signals no longer kill the process. Calling `stop()` unregisters, restoring the default behavior, so a second Ctrl-C exits immediately. If a signal cancelled it, `context.Cause(ctx)` returns an error describing that signal (documented behavior in Go 1.27).",
    "### What Server.Shutdown does",
    "`Shutdown(ctx)` first closes all listeners, so `ListenAndServe`/`Serve` return `http.ErrServerClosed` right away (that return is **not** a failure: check for it). It then closes idle connections and polls until every active connection has finished its current request and gone idle. If `ctx` expires first, it returns `ctx.Err()` and leaves the remaining connections open; call `srv.Close()` if you want them cut. It also disables keep-alives, so clients reconnect elsewhere.",
    "Shutdown does **not** know about hijacked connections (WebSockets) or long-lived streams that never go idle. `srv.RegisterOnShutdown(f)` runs `f` in a goroutine when Shutdown starts; use it to cancel a context that those handlers watch, so they send close frames and return.",
    "### Ordering and readiness",
    "Shut down in reverse dependency order: things that *use* resources stop before the resources go away. Before draining, fail the readiness probe and wait a few seconds: in Kubernetes, endpoint removal and `SIGTERM` happen concurrently, so a process that stops accepting instantly can still receive new connections from load balancers that have not caught up. The total must fit inside the platform's grace period.",
  ),
  deepDive: md(
    "### Request contexts during shutdown",
    "`Shutdown` does not cancel in-flight requests' contexts; they run to completion. If you want long handlers to give up early, set `srv.BaseContext` to return a context you cancel when draining starts (a common pattern is to cancel it only after part of the drain deadline has passed).",
    "### Workers and queues",
    "Background workers should finish or hand back their current job (requeue it in a durable queue) when their context is cancelled, not abandon it. The background jobs lesson's queue closes its channel and waits; with durable jobs, an unfinished job's lease simply expires and another instance picks it up.",
    "### Testing shutdown",
    "Signals are hard to send in tests, so put the ordering in a function that takes interfaces (as in the exercise) and test it with fakes. For the HTTP part, a real `http.Server` can serve on any `net.Listener`, including an in-memory one, as the example does; Go 1.27's `httptest.NewTestServer` provides an in-memory network for use with `testing/synctest`.",
    "### os.Exit skips deferred calls",
    "`log.Fatal` calls `os.Exit(1)`, which runs no deferred functions: nothing is flushed or closed. Keep `log.Fatal` for startup failures; during shutdown, log errors and return from `main`, or `os.Exit` explicitly at the very end.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"sync"
	"time"
)

func main() {
	ln := newPipeListener() // an in-memory listener: the sandbox has no network
	shuttingDown := make(chan struct{})
	started := make(chan struct{})

	mux := http.NewServeMux()
	mux.HandleFunc("GET /report", func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-shuttingDown // still working when shutdown begins
		fmt.Fprint(w, "report done")
	})
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	srv.RegisterOnShutdown(func() { close(shuttingDown) })

	serveErr := make(chan error, 1)
	go func() { serveErr <- srv.Serve(ln) }()

	workerCtx, stopWorkers := context.WithCancel(context.Background())
	var workers sync.WaitGroup
	workers.Go(func() {
		<-workerCtx.Done()
		fmt.Println("   worker: finished current job, exiting")
	})

	client := &http.Client{Transport: &http.Transport{DialContext: ln.Dial, DisableKeepAlives: true}}
	inflight := make(chan string, 1)
	go func() {
		resp, err := client.Get("http://api.example.com/report")
		if err != nil {
			inflight <- err.Error()
			return
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		inflight <- fmt.Sprintf("%d %s", resp.StatusCode, body)
	}()
	<-started

	fmt.Println("1. signal received: stop accepting, drain in-flight requests")
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	err := srv.Shutdown(ctx)
	fmt.Println("   Shutdown returned:", err)
	fmt.Println("   Serve returned:", <-serveErr)
	fmt.Println("   in-flight request got:", <-inflight)
	_, err = client.Get("http://api.example.com/report")
	fmt.Println("   new request refused:", err != nil)

	fmt.Println("2. stop background workers")
	stopWorkers()
	workers.Wait()

	fmt.Println("3. close the database pool (last: everything above may use it)")
}

// pipeListener is a net.Listener whose connections are in-memory net.Pipes.
type pipeListener struct {
	conns chan net.Conn
	done  chan struct{}
	once  sync.Once
}

func newPipeListener() *pipeListener {
	return &pipeListener{conns: make(chan net.Conn), done: make(chan struct{})}
}

func (l *pipeListener) Accept() (net.Conn, error) {
	select {
	case c := <-l.conns:
		return c, nil
	case <-l.done:
		return nil, net.ErrClosed
	}
}

func (l *pipeListener) Close() error {
	l.once.Do(func() { close(l.done) })
	return nil
}

func (l *pipeListener) Addr() net.Addr { return pipeAddr{} }

// Dial connects a client to the listener, or fails once it is closed.
func (l *pipeListener) Dial(ctx context.Context, _, _ string) (net.Conn, error) {
	server, client := net.Pipe()
	select {
	case l.conns <- server:
		return client, nil
	case <-l.done:
		return nil, errors.New("connection refused")
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

type pipeAddr struct{}

func (pipeAddr) Network() string { return "pipe" }
func (pipeAddr) String() string  { return "pipe" }`,
    expectedOutput: `1. signal received: stop accepting, drain in-flight requests
   Shutdown returned: <nil>
   Serve returned: http: Server closed
   in-flight request got: 200 report done
   new request refused: true
2. stop background workers
   worker: finished current job, exiting
3. close the database pool (last: everything above may use it)`,
  },
  walkthrough: [
    { lines: [15, 26], text: "A real `http.Server` and `ServeMux`. The listener is an in-memory `net.Pipe` listener (defined at the bottom) because the sandbox has no network. The `/report` handler is still busy when shutdown begins: it waits for the `RegisterOnShutdown` hook, which `Shutdown` runs in a goroutine as it starts." },
    { lines: [28, 36], text: "`Serve` runs in its own goroutine, its result captured in a channel. A worker goroutine waits for its context, standing in for a background job loop." },
    { lines: [38, 50], text: "A client starts a request and the program waits until the handler is running, so there is guaranteed to be one in-flight request when shutdown begins. In a real service this point is `<-ctx.Done()` from `signal.NotifyContext`." },
    { lines: [52, 56], text: "`Shutdown` closes the listener, then waits for the busy connection to finish its response. It returns nil because the request completed within the 10-second deadline." },
    { lines: [57, 60], text: "`Serve` returned `http.ErrServerClosed` (the normal result, not an error to report). The in-flight request got its full `200` response, and a new connection attempt is refused because the listener is closed." },
    { lines: [62, 66], text: "Then the workers are cancelled and waited for, and only then would the database pool close: the handlers and workers that used it are all gone." },
    { lines: [69, 112], text: "`pipeListener` implements `net.Listener` with in-memory `net.Pipe` connections; `Dial` plugs into `http.Transport.DialContext`. Closing it makes `Accept` return `net.ErrClosed`, like a real socket." },
  ],
  mistakes: [
    {
      title: 'Treating ErrServerClosed as a fatal error',
      wrong: `go func() {
	log.Fatal(srv.ListenAndServe()) // exits as soon as Shutdown starts
}()`,
      right: `go func() {
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatalf("listen: %v", err)
	}
}()`,
      explanation: "`ListenAndServe` returns `http.ErrServerClosed` immediately when `Shutdown` is called. `log.Fatal` then calls `os.Exit(1)` while `Shutdown` is still draining, killing every in-flight request: the opposite of graceful.",
    },
    {
      title: 'Closing the database before draining',
      wrong: `<-ctx.Done()
db.Close()
srv.Shutdown(shutdownCtx) // in-flight handlers now fail with "sql: database is closed"`,
      right: `<-ctx.Done()
srv.Shutdown(shutdownCtx)
stopWorkers()
workers.Wait()
db.Close()`,
      explanation: "Requests still being drained need the database. Close resources only after everything that uses them has stopped: reverse dependency order.",
    },
    {
      title: 'Shutdown without a deadline',
      wrong: `srv.Shutdown(context.Background()) // waits forever for a stuck request`,
      right: `ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
defer cancel()
if err := srv.Shutdown(ctx); err != nil {
	log.Printf("graceful shutdown timed out: %v", err)
	srv.Close() // cut what is left
}`,
      explanation: "One hung request (a slow upstream, a long-polling client) would block shutdown until the platform's `SIGKILL`, which then skips your remaining cleanup. Keep the deadline below the grace period so worker and database cleanup still run.",
    },
    {
      title: 'Not handling signals at all',
      wrong: `func main() {
	http.ListenAndServe(":8080", mux) // SIGTERM kills the process mid-request
}`,
      right: `ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
defer stop()
// ... start the server in a goroutine, then:
<-ctx.Done()`,
      explanation: "By default `SIGTERM` terminates a Go program immediately. Without `NotifyContext` (or `signal.Notify`) there is no chance to drain.",
    },
  ],
  bestPractices: [
    "Use `signal.NotifyContext` for `SIGTERM` and `os.Interrupt`, and call `stop()` once shutdown begins so a second signal force-quits.",
    "Fail readiness first and wait briefly, then call `Shutdown` with a deadline shorter than the platform's grace period.",
    "Treat `http.ErrServerClosed` as success; use `RegisterOnShutdown` for WebSockets and other hijacked connections.",
    "Stop workers via context cancellation and wait for them before closing shared resources.",
    "Close the database (and flush telemetry) last; never use `log.Fatal` on the shutdown path.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What does `srv.ListenAndServe()` return once another goroutine calls `srv.Shutdown(ctx)`?',
      options: [
        'nil, after all requests finish',
        '`http.ErrServerClosed`, immediately',
        '`context.Canceled`',
        'It keeps running until the deadline',
      ],
      answer: 1,
      explanation: "The listener is closed at the start of `Shutdown`, so `ListenAndServe` returns `ErrServerClosed` right away while `Shutdown` itself keeps waiting for in-flight requests. `main` must therefore wait on `Shutdown`, not on `ListenAndServe`.",
    },
    {
      kind: 'mcq',
      prompt: 'What is the right shutdown order for an API with background workers and a database pool?',
      options: [
        'Close the database, stop workers, shut down the server',
        'Readiness off, shut down the server (drain), stop workers, close the database',
        'Stop workers, close the database, then shut down the server',
        'Order does not matter if everything has a timeout',
      ],
      answer: 1,
      explanation: "Stop new traffic first, let in-flight work finish while its dependencies are still available, and close shared resources last.",
    },
    {
      kind: 'predict',
      prompt: 'Cancelling a context stops every goroutine selecting on it. What is printed?',
      code: `package main

import (
	"context"
	"fmt"
	"sync"
	"sync/atomic"
)

func main() {
	ctx, cancel := context.WithCancel(context.Background())
	var stopped atomic.Int32
	var wg sync.WaitGroup
	for range 3 {
		wg.Go(func() {
			<-ctx.Done()
			stopped.Add(1)
		})
	}
	fmt.Println("before cancel:", stopped.Load())
	cancel()
	wg.Wait()
	fmt.Println("after wait:", stopped.Load(), ctx.Err())
}`,
      answer: `before cancel: 0
after wait: 3 context canceled`,
      explanation: "No worker can stop before `cancel()`, because they all block on `ctx.Done()`. Closing the done channel releases all three, and `wg.Wait` returns once they have exited: the shape of \"stop workers\" in a shutdown sequence.",
    },
    {
      kind: 'findbug',
      prompt: 'During every deploy, users get errors although Shutdown is called. Click the line that kills in-flight requests.',
      code: `func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM)
	defer stop()
	srv := &http.Server{Addr: ":8080", Handler: mux}
	go func() {
		log.Fatal(srv.ListenAndServe())
	}()
	<-ctx.Done()
	sctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	srv.Shutdown(sctx)
}`,
      bugLines: [6],
      explanation: "When `Shutdown` starts, `ListenAndServe` returns `http.ErrServerClosed` and `log.Fatal` exits the process at once, without waiting for the drain. Ignore `ErrServerClosed` there.",
    },
  ],
  exercises: [
    {
      id: 'l5-graceful-shutdown-ex1',
      title: 'Fix the shutdown order',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Shutdown` is called after `SIGTERM` with a deadline context. The current version closes the database while requests are still draining, never marks the instance as not ready, ignores the deadline for workers, and stops at the first error, leaking whatever comes after.",
        "Fix it so that it:",
        "1. sets `ready` to false first;\n2. calls `srv.Shutdown(ctx)`, then `stopWorkers(ctx)`, then `db.Close()`, in that order;\n3. runs every step even if an earlier one fails, and returns all errors joined (each should stay detectable with `errors.Is`).",
      ),
      starter: `package main

import (
	"context"
	"fmt"
	"sync/atomic"
	"time"
)

// Server is the part of *http.Server that shutdown needs.
type Server interface {
	Shutdown(ctx context.Context) error
}

// Closer is the part of *sql.DB that shutdown needs.
type Closer interface {
	Close() error
}

// Shutdown stops the service in dependency order:
//  1. mark the instance not ready, so the load balancer stops sending traffic;
//  2. drain the HTTP server (no new requests, wait for in-flight ones);
//  3. stop the background workers;
//  4. close the database, which everything above may still be using.
//
// A failed step does not skip the later ones; all errors are returned joined.
func Shutdown(ctx context.Context, ready *atomic.Bool, srv Server, stopWorkers func(context.Context) error, db Closer) error {
	// BUG: wrong order, readiness never cleared, and an early return skips steps.
	if err := db.Close(); err != nil {
		return err
	}
	if err := srv.Shutdown(ctx); err != nil {
		return err
	}
	return stopWorkers(context.Background())
}

type step string

func (s step) Shutdown(context.Context) error { fmt.Println("shutdown", s); return nil }
func (s step) Close() error                   { fmt.Println("close", s); return nil }

func main() {
	var ready atomic.Bool
	ready.Store(true)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	err := Shutdown(ctx, &ready, step("http"), func(context.Context) error {
		fmt.Println("stop workers")
		return nil
	}, step("db"))
	fmt.Println(ready.Load(), err)
}`,
      solution: `package main

import (
	"context"
	"errors"
	"fmt"
	"sync/atomic"
	"time"
)

// Server is the part of *http.Server that shutdown needs.
type Server interface {
	Shutdown(ctx context.Context) error
}

// Closer is the part of *sql.DB that shutdown needs.
type Closer interface {
	Close() error
}

// Shutdown stops the service in dependency order:
//  1. mark the instance not ready, so the load balancer stops sending traffic;
//  2. drain the HTTP server (no new requests, wait for in-flight ones);
//  3. stop the background workers;
//  4. close the database, which everything above may still be using.
//
// A failed step does not skip the later ones; all errors are returned joined.
func Shutdown(ctx context.Context, ready *atomic.Bool, srv Server, stopWorkers func(context.Context) error, db Closer) error {
	ready.Store(false)
	var errs []error
	if err := srv.Shutdown(ctx); err != nil {
		errs = append(errs, fmt.Errorf("http server: %w", err))
	}
	if err := stopWorkers(ctx); err != nil {
		errs = append(errs, fmt.Errorf("workers: %w", err))
	}
	if err := db.Close(); err != nil {
		errs = append(errs, fmt.Errorf("database: %w", err))
	}
	return errors.Join(errs...)
}

type step string

func (s step) Shutdown(context.Context) error { fmt.Println("shutdown", s); return nil }
func (s step) Close() error                   { fmt.Println("close", s); return nil }

func main() {
	var ready atomic.Bool
	ready.Store(true)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	err := Shutdown(ctx, &ready, step("http"), func(context.Context) error {
		fmt.Println("stop workers")
		return nil
	}, step("db"))
	fmt.Println(ready.Load(), err)
}`,
      hints: [
        "`ready.Store(false)` before anything else: the load balancer must stop sending traffic before the drain.",
        "Collect errors in a slice instead of returning early, wrapping each with `fmt.Errorf(\"workers: %w\", err)` so `errors.Is` still finds it.",
        "Pass the shutdown `ctx` to `stopWorkers`, not `context.Background()`, and finish with `return errors.Join(errs...)` (you will need to import `errors`).",
      ],
      check: { type: 'test', testCode: `package main

import (
	"context"
	"errors"
	"slices"
	"sync/atomic"
	"testing"
)

type recorder struct {
	events []string
	ready  *atomic.Bool
}

type fakeServer struct {
	r   *recorder
	err error
}

func (s fakeServer) Shutdown(context.Context) error {
	if s.r.ready.Load() {
		s.r.events = append(s.r.events, "server (still ready!)")
	} else {
		s.r.events = append(s.r.events, "server")
	}
	return s.err
}

type fakeDB struct {
	r   *recorder
	err error
}

func (d fakeDB) Close() error {
	d.r.events = append(d.r.events, "db")
	return d.err
}

func setup() (*recorder, *atomic.Bool) {
	var ready atomic.Bool
	ready.Store(true)
	return &recorder{ready: &ready}, &ready
}

func TestOrder(t *testing.T) {
	r, ready := setup()
	stop := func(context.Context) error { r.events = append(r.events, "workers"); return nil }
	if err := Shutdown(context.Background(), ready, fakeServer{r: r}, stop, fakeDB{r: r}); err != nil {
		t.Fatalf("Shutdown = %v, want nil", err)
	}
	want := []string{"server", "workers", "db"}
	if !slices.Equal(r.events, want) {
		t.Fatalf("order = %v, want %v (readiness off before the server drains)", r.events, want)
	}
	if ready.Load() {
		t.Fatal("ready must be false after shutdown")
	}
}

func TestFailuresDoNotSkipLaterSteps(t *testing.T) {
	r, ready := setup()
	errDrain := context.DeadlineExceeded
	errWorkers := errors.New("2 jobs still running")
	errDB := errors.New("close: broken pipe")
	stop := func(context.Context) error { r.events = append(r.events, "workers"); return errWorkers }
	err := Shutdown(context.Background(), ready, fakeServer{r: r, err: errDrain}, stop, fakeDB{r: r, err: errDB})
	if !slices.Equal(r.events, []string{"server", "workers", "db"}) {
		t.Fatalf("order = %v: every step must run even after a failure", r.events)
	}
	for _, want := range []error{errDrain, errWorkers, errDB} {
		if !errors.Is(err, want) {
			t.Errorf("returned error %v does not wrap %v", err, want)
		}
	}
}

func TestWorkersGetTheContext(t *testing.T) {
	r, ready := setup()
	type key struct{}
	ctx := context.WithValue(context.Background(), key{}, "deadline-ctx")
	var got any
	stop := func(c context.Context) error { got = c.Value(key{}); return nil }
	Shutdown(ctx, ready, fakeServer{r: r}, stop, fakeDB{r: r})
	if got != "deadline-ctx" {
		t.Fatal("stopWorkers must receive the shutdown context so it can respect the deadline")
	}
}` },
      expectedOutputDescription: 'All three tests pass: correct order with readiness off first, no skipped steps on failure, and the context passed through.',
    },
  ],
  summary: [
    'Platforms stop processes with SIGTERM and a grace period; use it to drain instead of dying mid-request.',
    'signal.NotifyContext turns signals into context cancellation; call stop() to restore default handling.',
    'Server.Shutdown closes listeners, then waits for in-flight requests; Serve returns ErrServerClosed immediately.',
    'Order: readiness off, drain HTTP (with a deadline), stop workers, close the database last.',
    'Hijacked connections need RegisterOnShutdown; never log.Fatal on the shutdown path.',
  ],
  furtherReading: [
    { title: 'net/http: Server.Shutdown', url: 'https://pkg.go.dev/net/http#Server.Shutdown', kind: 'package' },
    { title: 'os/signal: NotifyContext', url: 'https://pkg.go.dev/os/signal#NotifyContext', kind: 'package' },
    { title: 'Kubernetes: Pod termination', url: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/', kind: 'official' },
    { title: 'Go 1.27 release notes (httptest.NewTestServer)', url: 'https://go.dev/doc/go1.27', kind: 'official' },
  ],
  thinking: {
    model: 'Shutdown is start-up run backwards under a deadline. Stop new work from arriving first, let the work already inside finish, then release resources in the reverse order you acquired them.',
    questions: [
      'What tells this process to stop (SIGTERM from the orchestrator, Ctrl-C), and how long until it is killed anyway?',
      'How does the load balancer learn to stop sending traffic, and how long does that take to propagate?',
      'What work is in flight: HTTP requests, background workers, queued jobs, long-lived connections?',
      'Which resources do the handlers still need while draining, and so must close last?',
      'What happens to a request that is still running when the deadline expires?',
    ],
    approach: [
      'Turn signals into a context with signal.NotifyContext and make that context the single stop trigger.',
      'On stop, fail the readiness probe and wait briefly so the load balancer removes the instance.',
      'Call srv.Shutdown with a timeout shorter than the platform\'s kill grace period, and treat http.ErrServerClosed from ListenAndServe as normal.',
      'Cancel background workers and wait for them (WaitGroup or errgroup), then close the database and flush telemetry last.',
      'Test it: send SIGTERM during a slow request and check the request completes and the exit code is clean.',
    ],
    rulesOfThumb: [
      'Close resources in the reverse order you opened them.',
      'Your drain deadline must be shorter than the orchestrator\'s grace period, or the kill arrives first and nothing is graceful.',
      'Shutdown does not wait for hijacked connections such as WebSockets; register a hook to tell them to close.',
      'A second signal during shutdown should usually force an immediate exit, so operators are never stuck.',
    ],
    misconceptions: [
      { myth: 'Calling Shutdown means requests stop failing during a deploy.', reality: 'Requests can still be routed to an instance that has stopped listening unless readiness goes false first and the load balancer has time to notice.' },
    ],
    models: ['what-if-it-fails', 'one-owner-per-resource', 'follow-one-request'],
  },
}
