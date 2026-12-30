import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

const serverHeader = `package main

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"
)

var ErrShuttingDown = errors.New("server is shutting down")

type Server struct {
	handle func(job int)

	mu      sync.Mutex
	closing bool
	wg      sync.WaitGroup
}

func NewServer(handle func(job int)) *Server {
	return &Server{handle: handle}
}
`

const serverMain = `
func main() {
	s := NewServer(func(job int) {
		time.Sleep(10 * time.Millisecond)
		fmt.Println("handled", job)
	})
	fmt.Println(s.Submit(1))
	fmt.Println(s.Shutdown(context.Background()))
	fmt.Println(s.Submit(2))
}`

const exStarter = serverHeader + `
// Submit starts handling job in its own goroutine,
// or returns ErrShuttingDown once Shutdown has been called.
func (s *Server) Submit(job int) error {
	go s.handle(job)
	return nil
}

// Shutdown stops accepting jobs and waits for in-flight jobs to finish.
// If ctx ends first, it returns ctx.Err() without waiting any longer.
func (s *Server) Shutdown(ctx context.Context) error {
	// TODO
	return nil
}
` + serverMain

const exSolution = serverHeader + `
// Submit starts handling job in its own goroutine,
// or returns ErrShuttingDown once Shutdown has been called.
func (s *Server) Submit(job int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closing {
		return ErrShuttingDown
	}
	s.wg.Go(func() { s.handle(job) })
	return nil
}

// Shutdown stops accepting jobs and waits for in-flight jobs to finish.
// If ctx ends first, it returns ctx.Err() without waiting any longer.
func (s *Server) Shutdown(ctx context.Context) error {
	s.mu.Lock()
	s.closing = true
	s.mu.Unlock()

	done := make(chan struct{})
	go func() {
		s.wg.Wait()
		close(done)
	}()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
` + serverMain

export const lesson: Lesson = {
  id: 'l4-graceful-shutdown',
  moduleId: 'l4-m28-graceful-shutdown',
  title: 'Graceful shutdown of concurrent programs',
  minutes: 16,
  glossary: ['graceful-shutdown', 'context', 'waitgroup', 'worker-pool', 'sd-connection-draining'],
  objectives: [
    'Explain what SIGINT and SIGTERM mean for a Go service and why exiting immediately loses work',
    'Turn signals into context cancellation with signal.NotifyContext',
    'Implement the shutdown sequence: stop intake, drain in-flight work, bound it with a deadline, exit',
    'Shut down an HTTP server with http.Server.Shutdown and avoid the common ordering mistakes',
  ],
  skills: ['concurrency', 'backend', 'production'],
  intro: md(
    "Services are stopped all the time: deploys, autoscaling, node maintenance. The orchestrator (systemd, Kubernetes, Docker) asks politely first by sending **SIGTERM**; you press Ctrl-C and the terminal sends **SIGINT**. If the program doesn't handle them, Go's default is to exit immediately, abandoning half-processed jobs, in-flight HTTP requests and unflushed buffers.",
    "A **graceful shutdown** turns that signal into an orderly sequence: (1) notice the signal, (2) stop accepting new work, (3) let in-flight work finish, (4) give up after a deadline so shutdown can't hang forever, (5) release resources and exit. If the program takes too long, the orchestrator follows up with SIGKILL, which can't be caught.",
    "Go makes the first step a one-liner: `signal.NotifyContext` returns a context that is cancelled when a listed signal arrives. From there, everything you know about contexts, WaitGroups and timeouts applies.",
  ),
  analogy: md(
    "Closing a restaurant at night. You lock the front door so no new guests come in (stop intake), but you don't throw out people who are mid-meal: the kitchen finishes the orders it has (drain). Still, at 1 a.m. the lights go off regardless (shutdown deadline). Then you clean up and lock the back door (release resources). The fire alarm is SIGKILL: everyone leaves at once.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'worker-pool', workers: 3, buffer: 2 } },
    caption: md(
      "A **conceptual simulation** of a worker pool. Shutting it down gracefully is exactly its `close(jobs)` step: workers finish the jobs they hold, their `range` loops end when the channel is drained, and `wg.Wait()` returns. Closing the jobs channel *is* \"stop intake\"; waiting on the WaitGroup *is* \"drain\".",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'http', props: { routes: ['GET /orders/{id}', 'POST /orders'], middleware: ['logging', 'timeout'], withDB: true } },
      caption: md(
        "A request's path through an HTTP server, with middleware. Each request carries its own `r.Context()`, which `net/http` cancels when the client disconnects. During `Server.Shutdown`, the server stops accepting connections and waits for requests like this one to complete. Middleware such as a timeout wrapper sets a per-request deadline on that context.",
      ),
    },
  ],
  internals: md(
    "### Signals in Go (documented behavior)",
    "- By default, SIGINT and SIGTERM terminate a Go program immediately: no deferred functions run. `signal.Notify` or `signal.NotifyContext` diverts them to your code instead.\n- `signal.NotifyContext(parent, sigs...)` returns `(ctx, stop)`. `ctx` is cancelled when one of the signals arrives, when `stop` is called, or when `parent` ends. Since Go 1.26, `context.Cause(ctx)` describes the signal (e.g. `terminated signal received`).\n- `stop()` unregisters the handler and restores default behavior: after calling it, a **second** Ctrl-C kills the process immediately, which is what an impatient operator expects.\n- SIGKILL and SIGSTOP cannot be caught. Kubernetes sends SIGTERM, waits for the pod's termination grace period (30 seconds by default), then sends SIGKILL. Your shutdown deadline must be shorter than that.",
    "### Implementation detail",
    "The runtime installs OS signal handlers at startup. When `Notify` is registered for a signal, the handler queues it and a runtime goroutine delivers it to your channel without blocking (a full channel drops the signal, which is why `Notify` wants a buffered channel). `NotifyContext` is a small wrapper: a buffered channel, `Notify`, and a goroutine that cancels the context when a signal arrives.",
    "### The ordering rules",
    "1. **Stop intake before draining.** If new work can still arrive while you wait, the wait may never end.\n2. **Close a channel only after its last sender is done**, or guard intake with a flag under a mutex (as in the exercise). Sending on a closed channel panics.\n3. **Never call `wg.Add` after `wg.Wait` may have started with a zero counter**; reject new work instead.\n4. **Bound the drain** with a context deadline; log what was abandoned.",
  ),
  deepDive: md(
    "### HTTP servers",
    "`http.Server.Shutdown(ctx)` closes the listeners (no new connections), closes idle connections, and waits for active requests to finish, or returns `ctx.Err()` when `ctx` ends first. `ListenAndServe` returns `http.ErrServerClosed` immediately when `Shutdown` starts, so the program must wait for `Shutdown` itself to return before exiting.",
    fence(`func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	srv := &http.Server{
		Addr:        ":8080",
		Handler:     routes(),
		BaseContext: func(net.Listener) context.Context { return ctx },
	}

	serveErr := make(chan error, 1)
	go func() { serveErr <- srv.ListenAndServe() }()

	select {
	case err := <-serveErr: // failed to start (port in use...)
		log.Fatal(err)
	case <-ctx.Done():
		log.Println("shutting down:", context.Cause(ctx))
	}
	stop() // a second Ctrl-C now exits immediately

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Println("forced shutdown:", err)
		srv.Close()
	}
	// close DB pools, flush logs and metrics here
}`),
    "Notes on this pattern: the shutdown context is derived from `Background`, **not** from the signal context, which is already cancelled. `BaseContext` makes every request's context a child of the signal context, so handlers that watch `r.Context()` also see the shutdown. `Shutdown` doesn't wait for hijacked connections such as WebSockets; use `RegisterOnShutdown` to notify them.",
    "### Readiness",
    "Behind a load balancer, start by failing the readiness check (so no new traffic is routed to you), wait briefly for the balancer to notice, then stop the server. Otherwise requests arrive at a server that has just closed its listener.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"fmt"
	"os"
	"os/signal"
	"slices"
	"sync"
	"syscall"
	"time"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	jobs := make(chan int)
	var mu sync.Mutex
	var finished []string
	var wg sync.WaitGroup
	for w := 1; w <= 2; w++ {
		wg.Go(func() {
			for j := range jobs {
				time.Sleep(20 * time.Millisecond) // in-flight work
				mu.Lock()
				finished = append(finished, fmt.Sprint("job ", j))
				mu.Unlock()
			}
		})
	}

	// Accept three jobs, then simulate an operator's SIGTERM.
	for j := 1; j <= 3; j++ {
		jobs <- j
	}
	if err := syscall.Kill(os.Getpid(), syscall.SIGTERM); err != nil {
		fmt.Println("cannot signal:", err)
		return
	}

	<-ctx.Done() // 1. the signal arrives
	fmt.Println("shutdown:", context.Cause(ctx))
	stop()      // 2. a second Ctrl-C would now kill the process
	close(jobs) // 3. stop intake; workers finish what they hold

	drained := make(chan struct{})
	go func() {
		wg.Wait()
		close(drained)
	}()
	timeout, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	select { // 4. drain, but not forever
	case <-drained:
		slices.Sort(finished)
		fmt.Println("drained:", finished)
	case <-timeout.Done():
		fmt.Println("shutdown timed out; exiting with work in flight")
	}
}`,
    expectedOutput: `shutdown: terminated signal received
drained: [job 1 job 2 job 3]`,
  },
  walkthrough: [
    { lines: [15, 16], text: "`signal.NotifyContext` diverts SIGINT and SIGTERM: instead of exiting, the program gets a cancelled context. `defer stop()` unregisters on every path." },
    { lines: [18, 31], text: "A two-worker pool. Each worker loops over `jobs` until the channel is closed, simulating 20 ms of work per job and recording what it finished." },
    { lines: [33, 40], text: "Three jobs are accepted. Then the program sends **itself** a real SIGTERM with `syscall.Kill`, standing in for `kill <pid>` or Kubernetes. This is a genuine signal, delivered by the OS." },
    { lines: [42, 43], text: "Step 1: `ctx.Done()` closes when the signal arrives. `context.Cause` (Go 1.26 and later) names the signal." },
    { lines: [44, 45], text: "Step 2: `stop()` restores default signal handling so a second Ctrl-C exits at once. Step 3: `close(jobs)` stops intake; main is the only sender, so closing is safe. Workers still finish jobs they already received." },
    { lines: [47, 60], text: "Step 4: wait for the workers in a goroutine so the wait can race against a 2-second shutdown deadline. Here all three jobs finish in time; sorting makes the output independent of which worker ran which job." },
  ],
  mistakes: [
    {
      title: 'Exiting as soon as Shutdown starts',
      wrong: `go func() {
	<-ctx.Done()
	srv.Shutdown(context.Background())
}()
if err := srv.ListenAndServe(); err != http.ErrServerClosed {
	log.Fatal(err)
}
// main returns here: in-flight requests are cut off`,
      right: `go func() {
	if err := srv.ListenAndServe(); err != http.ErrServerClosed {
		log.Fatal(err)
	}
}()
<-ctx.Done()
shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
defer cancel()
srv.Shutdown(shutdownCtx) // main waits here until requests finish`,
      explanation: "`ListenAndServe` returns `ErrServerClosed` the moment `Shutdown` **begins**, not when it ends. If `main` returns right after, the process exits and the draining requests die with it. `main` must block on `Shutdown` itself.",
    },
    {
      title: 'Using the already-cancelled signal context as the shutdown deadline',
      wrong: `<-ctx.Done()
srv.Shutdown(ctx) // ctx is already done: returns immediately`,
      right: `<-ctx.Done()
shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
defer cancel()
srv.Shutdown(shutdownCtx)`,
      explanation: "The signal context is cancelled by definition at this point, so `Shutdown` gives up instantly with `context canceled` and nothing drains. Create a fresh context with its own timeout for the shutdown phase.",
    },
    {
      title: 'Draining without stopping intake',
      wrong: `<-ctx.Done()
wg.Wait() // producers keep calling wg.Add and sending jobs`,
      right: `<-ctx.Done()
close(jobs) // or set a closing flag under a mutex so Submit rejects new work
wg.Wait()`,
      explanation: "If new work can still be admitted, `Wait` may never return, and calling `wg.Add` concurrently with a `Wait` that started at zero is a misuse the `sync` docs forbid. Close the door first, then wait for the room to empty.",
    },
    {
      title: 'A shutdown with no upper bound',
      wrong: `<-ctx.Done()
close(jobs)
wg.Wait() // a stuck job blocks shutdown until SIGKILL`,
      right: `<-ctx.Done()
close(jobs)
done := make(chan struct{})
go func() { wg.Wait(); close(done) }()
select {
case <-done:
case <-time.After(20 * time.Second):
	log.Println("abandoning in-flight work")
}`,
      explanation: "One hung job (a dead downstream, a deadlock) would hold the process until the orchestrator SIGKILLs it, skipping your cleanup and logs entirely. Bound the drain below the grace period and log what you abandoned.",
    },
  ],
  bestPractices: [
    "Handle both `os.Interrupt` (SIGINT) and `syscall.SIGTERM` with `signal.NotifyContext`, and call `stop()` once shutdown begins.",
    "Order: stop intake, drain in-flight work, enforce a deadline shorter than the orchestrator's grace period, then release resources.",
    "Derive the shutdown deadline from `context.Background()`, not from the cancelled signal context.",
    "Make `main` wait for `http.Server.Shutdown` (and any worker drain) to return before exiting.",
    "Log the cause and what was abandoned, so shutdowns are debuggable.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A program calls `srv.ListenAndServe()` in `main`; a goroutine calls `srv.Shutdown(ctx)` on SIGTERM. When does `ListenAndServe` return?',
      options: [
        'After all in-flight requests have finished',
        'Immediately when Shutdown starts, with http.ErrServerClosed',
        'Only when ctx passed to Shutdown expires',
        'Never; the process must be killed',
      ],
      answer: 1,
      explanation: "It returns `ErrServerClosed` as soon as the listeners close. Waiting for active requests is `Shutdown`'s job, so the program must wait for `Shutdown` to return before exiting.",
    },
    {
      kind: 'mcq',
      prompt: 'Kubernetes is stopping your pod. Which sequence of signals can your process expect by default?',
      options: [
        'SIGKILL immediately',
        'SIGTERM, then SIGKILL after the termination grace period (30 s by default) if still running',
        'SIGINT, then SIGTERM, then SIGKILL',
        'SIGHUP, then SIGTERM',
      ],
      answer: 1,
      explanation: "SIGTERM is the polite request; SIGKILL, which can't be caught, follows after the grace period. Keep your shutdown deadline comfortably below it.",
    },
    {
      kind: 'findbug',
      prompt: 'This shutdown never drains anything: `Shutdown` returns at once with "context canceled". Click the buggy line.',
      code: `func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	srv := &http.Server{Addr: ":8080", Handler: routes()}
	go srv.ListenAndServe()
	<-ctx.Done()
	if err := srv.Shutdown(ctx); err != nil {
		log.Println("shutdown:", err)
	}
}`,
      bugLines: [7],
      explanation: "`ctx` is already cancelled when line 7 runs, so `Shutdown` doesn't wait at all. Use `shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)` for the drain.",
    },
    {
      kind: 'mcq',
      prompt: 'Why call `stop()` from `signal.NotifyContext` as soon as shutdown begins?',
      options: [
        'It is required before calling close on any channel',
        'It restores default signal handling, so a second Ctrl-C terminates the program immediately instead of being ignored',
        'It sends SIGKILL to child processes',
        'It cancels the shutdown deadline',
      ],
      answer: 1,
      explanation: "While registered, further SIGINTs only re-cancel an already-cancelled context. Restoring the default lets an operator force-quit a shutdown that is taking too long.",
    },
  ],
  exercises: [
    {
      id: 'l4-graceful-shutdown-ex1',
      title: 'Shut down a job server gracefully',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "Complete the job `Server`:",
        "- `Submit(job)` runs `s.handle(job)` in a new goroutine tracked by `s.wg`, unless shutdown has begun, in which case it returns `ErrShuttingDown` and runs nothing.\n- `Shutdown(ctx)` stops intake (so every later `Submit` fails), then waits for all in-flight jobs. It returns `nil` once they have finished, or `ctx.Err()` as soon as `ctx` ends, whichever comes first. It may be called more than once.",
        "Check the `closing` flag and start the goroutine **under the same lock**, so a job can never be added after `Shutdown` has started waiting. The tests use `testing/synctest`: jobs take 1 s or 10 s of virtual time, and the checks are exact.",
      ),
      starter: exStarter,
      solution: exSolution,
      hints: [
        "In `Submit`: lock `s.mu`, return `ErrShuttingDown` if `s.closing`, otherwise `s.wg.Go(func() { s.handle(job) })`.",
        "In `Shutdown`: set `s.closing = true` under the lock, then start a goroutine that does `s.wg.Wait()` and closes a `done` channel.",
        "Finish with `select { case <-done: return nil; case <-ctx.Done(): return ctx.Err() }`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

func TestShutdownDrains(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var handled atomic.Int32
		s := NewServer(func(int) {
			time.Sleep(time.Second)
			handled.Add(1)
		})
		for j := range 3 {
			if err := s.Submit(j); err != nil {
				t.Fatalf("Submit(%d) = %v before shutdown", j, err)
			}
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		start := time.Now()
		if err := s.Shutdown(ctx); err != nil {
			t.Fatalf("Shutdown = %v, want nil", err)
		}
		if el := time.Since(start); el != time.Second {
			t.Errorf("Shutdown returned after %v, want 1s (when the jobs finished)", el)
		}
		if n := handled.Load(); n != 3 {
			t.Errorf("%d jobs handled, want 3", n)
		}
		if err := s.Submit(99); !errors.Is(err, ErrShuttingDown) {
			t.Errorf("Submit after Shutdown = %v, want ErrShuttingDown", err)
		}
	})
}

func TestShutdownTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := NewServer(func(int) { time.Sleep(10 * time.Second) })
		if err := s.Submit(1); err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		start := time.Now()
		err := s.Shutdown(ctx)
		if !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("Shutdown = %v, want context.DeadlineExceeded", err)
		}
		if el := time.Since(start); el != 2*time.Second {
			t.Errorf("Shutdown gave up after %v, want 2s", el)
		}
		// Let the slow job finish so the test leaves no goroutines behind.
		if err := s.Shutdown(context.Background()); err != nil {
			t.Fatal(err)
		}
	})
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'SIGTERM (orchestrators) and SIGINT (Ctrl-C) ask a process to stop; by default Go exits immediately.',
    'signal.NotifyContext turns those signals into context cancellation; call stop() to restore default handling.',
    'Graceful shutdown: stop intake, drain in-flight work, bound it with a deadline, release resources, exit.',
    'Use a fresh context.WithTimeout(context.Background(), ...) for the drain, shorter than the orchestrator\'s grace period.',
    'http.Server.Shutdown drains requests; main must wait for it, because ListenAndServe returns as soon as it starts.',
  ],
  furtherReading: [
    { title: 'signal.NotifyContext', url: 'https://pkg.go.dev/os/signal#NotifyContext', kind: 'package' },
    { title: 'http.Server.Shutdown', url: 'https://pkg.go.dev/net/http#Server.Shutdown', kind: 'package' },
    { title: 'Go 1.26 release notes (os/signal)', url: 'https://go.dev/doc/go1.26#ossignalpkgossignal', kind: 'official' },
  ],
  thinking: {
    model: 'Shutdown is a short, ordered drain: close the front door, let the people inside finish, and lock up when they are done or the time limit runs out. The order matters more than any single API call.',
    questions: [
      'What signal starts shutdown here (SIGTERM from the orchestrator, SIGINT locally)?',
      'How does new work stop first: listeners closed, readiness failing, consumers paused?',
      'What in-flight work must finish, and how is it tracked?',
      "What is the hard deadline, and is it shorter than the platform's kill timeout?",
      'Which shared resources (database pools, log flushers) close last, after the work is done?',
    ],
    approach: [
      'Turn signals into a context with `signal.NotifyContext`.',
      'On cancellation, stop intake: `srv.Shutdown` closes listeners and idle connections; stop job consumers too.',
      'Drain in-flight work under a fresh `context.WithTimeout`, not the already-cancelled signal context.',
      'Wait for your own background goroutines, then flush and close shared resources.',
      'Exit non-zero if the deadline was hit, so the failure is visible.',
    ],
    rulesOfThumb: [
      '`ListenAndServe` returns `http.ErrServerClosed` as soon as Shutdown starts; main must still wait for Shutdown to return.',
      "Keep the drain deadline below the platform's grace period (in Kubernetes, `terminationGracePeriodSeconds`).",
      'Shutdown does not wait for hijacked connections or goroutines you started; track those yourself.',
    ],
    misconceptions: [
      {
        myth: 'Graceful shutdown means waiting until all work finishes.',
        reality: 'It means finishing what you can within a fixed deadline; an unbounded wait just gets the process killed mid-work.',
      },
    ],
    models: ['what-if-it-fails', 'blast-radius'],
  },
}
