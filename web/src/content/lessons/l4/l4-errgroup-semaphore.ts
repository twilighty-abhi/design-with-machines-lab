import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

export const lesson: Lesson = {
  id: 'l4-errgroup-semaphore',
  moduleId: 'l4-m29-concurrency-patterns',
  title: 'errgroup and bounded concurrency',
  minutes: 14,
  glossary: ['errgroup', 'semaphore', 'buffered-channel', 'context', 'worker-pool'],
  objectives: [
    'Run a group of goroutines that return errors, wait for all of them, and keep the first error',
    'Cancel the remaining work when one task fails, using a shared context',
    'Bound concurrency with a buffered-channel semaphore or errgroup\'s SetLimit',
    'Know what golang.org/x/sync/errgroup provides and how it is built from sync primitives',
  ],
  skills: ['concurrency', 'backend'],
  intro: md(
    "A very common job: run N independent tasks concurrently (fetch 50 URLs, resize 200 images, query 5 shards), wait for all of them, and fail if any failed. With raw primitives that's a `WaitGroup`, a mutex or `Once` for the first error, a context to cancel the others, and a semaphore to avoid starting 10,000 goroutines at once. It's easy to get one of those pieces wrong.",
    "`golang.org/x/sync/errgroup` packages the pattern. `g, ctx := errgroup.WithContext(parent)` gives you a group and a context; `g.Go(func() error { ... })` starts a task; `g.Wait()` waits for all of them and returns the first non-nil error. The context is cancelled as soon as any task fails, so well-behaved tasks stop early. `g.SetLimit(n)` caps how many run at once.",
    "`errgroup` lives in the `golang.org/x` repositories maintained by the Go team, not in the standard library. This course's sandbox runs the standard library only, so the runnable example builds a minimal errgroup from `sync` and `context`. That's worth seeing anyway: every piece is something you already know.",
  ),
  analogy: md(
    "A kitchen brigade with a limited number of stations. The head chef hands out dishes (`Go`), but only as many cooks as there are stations can work at once (the semaphore); the next dish waits for a free station. If one cook burns the sauce, the chef shouts \"stop!\" (cancel the context) so nobody keeps plating a meal that will be sent back, and the first mistake is what gets reported (`Wait`'s error).",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'worker-pool', workers: 2, buffer: 2 } },
    caption: md(
      "A **conceptual simulation** of bounded concurrency: a fixed number of workers take jobs from a queue. An errgroup with `SetLimit(2)` (or a semaphore of size 2) gives the same guarantee, never more than 2 tasks running, without long-lived workers: each task gets its own goroutine, but starting one blocks until a slot frees up. Change the worker count to see the throughput trade-off.",
    ),
  },
  internals: md(
    "### errgroup's API (golang.org/x/sync/errgroup)",
    fence(`import "golang.org/x/sync/errgroup"

func fetchAll(ctx context.Context, urls []string) ([]string, error) {
	g, ctx := errgroup.WithContext(ctx)
	g.SetLimit(8) // at most 8 fetches at once
	bodies := make([]string, len(urls))
	for i, u := range urls {
		g.Go(func() error {
			b, err := fetch(ctx, u) // must honor ctx to stop early
			if err != nil {
				return fmt.Errorf("fetch %s: %w", u, err)
			}
			bodies[i] = b // distinct elements: no lock needed
			return nil
		})
	}
	if err := g.Wait(); err != nil {
		return nil, err
	}
	return bodies, nil
}`),
    "- `Wait` blocks until every function passed to `Go` has returned, then returns the first non-nil error (or nil). Errors after the first are dropped.\n- `WithContext` returns a derived context that is cancelled the first time a function returns a non-nil error **or** when `Wait` returns, whichever happens first. Don't use that context after `Wait`.\n- `SetLimit(n)` makes `Go` **block** while n goroutines are active; `TryGo` instead returns false. A negative limit means no limit. Call `SetLimit` before starting tasks.\n- A zero `errgroup.Group` is valid: no context, no limit, just \"wait and keep the first error\".\n- Cancellation is cooperative: tasks must watch `ctx`. A task that ignores it runs to completion, and `Wait` waits for it.",
    "### The semaphore pattern",
    "A buffered channel of capacity n is a counting semaphore: send to acquire a slot (blocks when n are taken), receive to release. It is the standard library way to bound concurrency, and it's exactly what `SetLimit` does internally. For weighted acquisition (a task that needs 3 of 10 slots), `golang.org/x/sync/semaphore.Weighted` offers `Acquire(ctx, n)` and `Release(n)`.",
    "### Where to acquire",
    "Acquire **before** starting the goroutine, as `Go` does in the example. Acquiring inside the goroutine bounds the *work* but still creates one goroutine per item up front, which for a million items is a million parked goroutines.",
  ),
  deepDive: md(
    "### Choosing a limit",
    "Bounding concurrency is about protecting something: a downstream service's rate limit, a database's connection pool, file descriptors, memory per task. Pick the limit from that resource, not from `runtime.NumCPU()`, unless the work is CPU-bound. For CPU-bound work, more goroutines than `GOMAXPROCS` doesn't help.",
    "### errgroup vs worker pool",
    "- **errgroup + SetLimit**: one goroutine per task, created as slots free up. Simple when tasks are independent and you want the first error.\n- **Worker pool**: n long-lived goroutines reading from a jobs channel. Better when workers hold expensive state (a connection, a buffer) or when jobs stream in indefinitely.",
    "### Collecting all errors",
    "errgroup keeps only the first error. If you need every failure (validation of many records), collect errors into a slice with one slot per task and combine them with `errors.Join` after `Wait`.",
    "### Rate limiting is different",
    "A semaphore limits how many run **at once**; a rate limiter limits how many **start per second**. For the latter, a `time.Ticker` gating each start, or `golang.org/x/time/rate`, is the tool.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"fmt"
	"sync"
	"sync/atomic"
	"time"
)

// Group is a minimal errgroup: bounded goroutines, first error wins
// and cancels the shared context.
type Group struct {
	wg      sync.WaitGroup
	sem     chan struct{}
	errOnce sync.Once
	err     error
	cancel  context.CancelCauseFunc
}

func WithContext(ctx context.Context, limit int) (*Group, context.Context) {
	ctx, cancel := context.WithCancelCause(ctx)
	return &Group{sem: make(chan struct{}, limit), cancel: cancel}, ctx
}

func (g *Group) Go(f func() error) {
	g.sem <- struct{}{} // blocks while limit tasks are running
	g.wg.Go(func() {
		defer func() { <-g.sem }()
		if err := f(); err != nil {
			g.errOnce.Do(func() {
				g.err = err
				g.cancel(err)
			})
		}
	})
}

func (g *Group) Wait() error {
	g.wg.Wait()
	g.cancel(g.err)
	return g.err
}

func main() {
	ids := []int{1, 2, 3, 4, 5, 6}

	results := make([]string, len(ids))
	var inFlight, peak atomic.Int32
	g, ctx := WithContext(context.Background(), 2)
	for i, id := range ids {
		g.Go(func() error {
			n := inFlight.Add(1)
			defer inFlight.Add(-1)
			for p := peak.Load(); n > p && !peak.CompareAndSwap(p, n); p = peak.Load() {
			}
			select {
			case <-time.After(10 * time.Millisecond):
				results[i] = fmt.Sprint("user", id)
				return nil
			case <-ctx.Done():
				return ctx.Err()
			}
		})
	}
	err := g.Wait()
	fmt.Println(results, err, "peak:", peak.Load())

	g2, ctx2 := WithContext(context.Background(), 2)
	for _, id := range ids {
		g2.Go(func() error {
			if id == 3 {
				return fmt.Errorf("user %d: not found", id)
			}
			select {
			case <-time.After(50 * time.Millisecond):
				return nil
			case <-ctx2.Done():
				return ctx2.Err()
			}
		})
	}
	fmt.Println("err:", g2.Wait())
	fmt.Println("cause:", context.Cause(ctx2))
}`,
    expectedOutput: `[user1 user2 user3 user4 user5 user6] <nil> peak: 2
err: user 3: not found
cause: user 3: not found`,
  },
  walkthrough: [
    { lines: [11, 19], text: "Our mini errgroup: a WaitGroup to wait for tasks, a buffered channel as the semaphore, a `sync.Once` to keep only the first error, and the cancel function of the group's context." },
    { lines: [21, 24], text: "`WithContext` derives a cancellable context (with a cause, Go 1.20) and sizes the semaphore. The real errgroup's `WithContext` plus `SetLimit` do the same." },
    { lines: [26, 37], text: "`Go` acquires a slot **before** starting the goroutine, so it blocks while `limit` tasks run. The goroutine releases its slot when it ends; on the first error it records it and cancels the context." },
    { lines: [39, 43], text: "`Wait` waits for every task, then cancels the context (as errgroup does) and returns the first error." },
    { lines: [48, 67], text: "Six 10 ms tasks with a limit of 2. Each writes its own `results[i]`, so no lock is needed. A CAS loop records the peak number in flight: exactly 2, never more." },
    { lines: [69, 84], text: "The second group fails on user 3. Tasks 1 and 2 finish, task 3 fails immediately and cancels `ctx2`, and the remaining tasks see `ctx2.Done()` and return at once. `Wait` reports the first error, which is also the context's cause." },
  ],
  mistakes: [
    {
      title: 'Ignoring the group context inside tasks',
      wrong: `g, ctx := errgroup.WithContext(ctx)
for _, u := range urls {
	g.Go(func() error {
		return fetch(context.Background(), u) // never cancelled
	})
}`,
      right: `g, ctx := errgroup.WithContext(ctx)
for _, u := range urls {
	g.Go(func() error {
		return fetch(ctx, u)
	})
}`,
      explanation: "errgroup cancels its context on the first error, but tasks only stop if they use it. Passing `Background` (or the outer `ctx`, shadowed confusingly) means a failure in one fetch still waits for all the others to finish.",
    },
    {
      title: 'Appending to a shared slice from tasks',
      wrong: `var results []Result
for _, id := range ids {
	g.Go(func() error {
		r, err := load(ctx, id)
		results = append(results, r) // data race
		return err
	})
}`,
      right: `results := make([]Result, len(ids))
for i, id := range ids {
	g.Go(func() error {
		r, err := load(ctx, id)
		results[i] = r // each task owns one element
		return err
	})
}`,
      explanation: "`append` reads and writes the shared slice header: a data race that loses results. Preallocate and give each task its own index (which also keeps results in input order), or guard the slice with a mutex.",
    },
    {
      title: 'Unbounded goroutines for unbounded input',
      wrong: `for _, row := range rows { // a million rows
	g.Go(func() error { return process(ctx, row) })
}`,
      right: `g.SetLimit(32)
for _, row := range rows {
	g.Go(func() error { return process(ctx, row) }) // blocks while 32 are running
}`,
      explanation: "Goroutines are cheap, not free: each has a stack (starting at a few KiB) and whatever the task holds. A million concurrent database calls will also overwhelm the database. Bound concurrency by what the downstream resource can handle.",
    },
  ],
  bestPractices: [
    "Use errgroup (or the pattern behind it) whenever goroutines can fail: it replaces a WaitGroup plus hand-rolled error collection.",
    "Always pass the group's context into tasks and make them return promptly when it is cancelled.",
    "Bound concurrency for anything driven by input size, with `SetLimit` or a channel semaphore acquired before starting the goroutine.",
    "Write results to preallocated, per-task slots instead of appending to a shared slice.",
    "Wrap task errors with context (`fmt.Errorf(\"fetch %s: %w\", u, err)`) so the one error you get back says which task failed.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Three tasks in an errgroup created with `WithContext` return, in this order: nil, errA, errB. What does `g.Wait()` return?',
      options: ['nil', 'errA', 'errB', 'errors.Join(errA, errB)'],
      answer: 1,
      explanation: "`Wait` returns the first non-nil error. errB is discarded; use per-task error slots and `errors.Join` if you need all of them.",
    },
    {
      kind: 'mcq',
      prompt: 'With `g.SetLimit(4)` and 4 tasks already running, what does the next `g.Go(f)` do?',
      options: [
        'Starts f anyway; the limit is advisory',
        'Blocks until one of the running tasks returns, then starts f',
        'Returns an error',
        'Queues f and returns immediately',
      ],
      answer: 1,
      explanation: "`Go` blocks the caller until a slot frees up. `TryGo` is the non-blocking variant that returns false when the group is full.",
    },
    {
      kind: 'findbug',
      prompt: 'This loop is meant to limit concurrency to 10 database calls, yet it still creates one goroutine per row immediately. Click the line that should move.',
      code: `sem := make(chan struct{}, 10)
var wg sync.WaitGroup
for _, row := range rows {
	wg.Go(func() {
		sem <- struct{}{}
		defer func() { <-sem }()
		save(row)
	})
}
wg.Wait()`,
      bugLines: [5],
      explanation: "Acquiring inside the goroutine limits concurrent `save` calls but still starts `len(rows)` goroutines, mostly parked on the semaphore. Acquire in the loop before `wg.Go`, and release inside the goroutine.",
    },
    {
      kind: 'mcq',
      prompt: 'When is the context returned by `errgroup.WithContext` cancelled?',
      options: [
        'Only when the parent context is cancelled',
        'The first time a task returns a non-nil error, or when Wait returns, whichever comes first (or when the parent is cancelled)',
        'After every task returns, whether or not there were errors, but never earlier',
        'Never; it is only used for values',
      ],
      answer: 1,
      explanation: "That's why tasks must use it and why it must not be used after `Wait`: by then it is always cancelled.",
    },
  ],
  exercises: [
    {
      id: 'l4-errgroup-semaphore-ex1',
      title: 'A channel semaphore with cancellation',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement the `Semaphore` methods using the buffered channel `slots`:",
        "- `Acquire(ctx)` takes a slot and returns nil, waiting while all slots are taken. If `ctx` ends first it returns `ctx.Err()` without taking a slot.\n- `Release()` frees a slot.",
        "The test runs on `testing/synctest`'s virtual clock and checks exact waiting times.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
)

// Semaphore limits how many goroutines may hold it at once.
type Semaphore struct {
	slots chan struct{}
}

func NewSemaphore(n int) *Semaphore {
	return &Semaphore{slots: make(chan struct{}, n)}
}

// Acquire takes a slot, waiting until one is free or ctx ends.
func (s *Semaphore) Acquire(ctx context.Context) error {
	// TODO
	return nil
}

// Release gives a slot back.
func (s *Semaphore) Release() {
	// TODO
}

func main() {
	s := NewSemaphore(1)
	fmt.Println(s.Acquire(context.Background()))
	s.Release()
	fmt.Println(s.Acquire(context.Background()))
}`,
      solution: `package main

import (
	"context"
	"fmt"
)

// Semaphore limits how many goroutines may hold it at once.
type Semaphore struct {
	slots chan struct{}
}

func NewSemaphore(n int) *Semaphore {
	return &Semaphore{slots: make(chan struct{}, n)}
}

// Acquire takes a slot, waiting until one is free or ctx ends.
func (s *Semaphore) Acquire(ctx context.Context) error {
	select {
	case s.slots <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Release gives a slot back.
func (s *Semaphore) Release() {
	<-s.slots
}

func main() {
	s := NewSemaphore(1)
	fmt.Println(s.Acquire(context.Background()))
	s.Release()
	fmt.Println(s.Acquire(context.Background()))
}`,
      hints: [
        "A send on a full buffered channel blocks, so \"send = acquire\" and \"receive = release\".",
        "`Acquire` waits on two things: `select { case s.slots <- struct{}{}: return nil; case <-ctx.Done(): return ctx.Err() }`.",
        "`Release` is a single receive: `<-s.slots`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"context"
	"errors"
	"testing"
	"testing/synctest"
	"time"
)

func TestSemaphore(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := NewSemaphore(2)
		bg := context.Background()
		if err := s.Acquire(bg); err != nil {
			t.Fatal(err)
		}
		if err := s.Acquire(bg); err != nil {
			t.Fatal(err)
		}

		ctx, cancel := context.WithTimeout(bg, time.Second)
		defer cancel()
		start := time.Now()
		if err := s.Acquire(ctx); !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("third Acquire = %v, want context.DeadlineExceeded", err)
		}
		if el := time.Since(start); el != time.Second {
			t.Fatalf("third Acquire gave up after %v, want 1s", el)
		}

		go func() {
			time.Sleep(2 * time.Second)
			s.Release()
		}()
		start = time.Now()
		if err := s.Acquire(bg); err != nil {
			t.Fatal(err)
		}
		if el := time.Since(start); el != 2*time.Second {
			t.Fatalf("Acquire waited %v, want 2s (until Release)", el)
		}
	})
}`,
      },
      expectedOutputDescription: '`TestSemaphore` passes.',
    },
    {
      id: 'l4-errgroup-semaphore-ex2',
      title: 'MapLimit: bounded, fail-fast parallel map',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "`MapLimit` currently calls `f` sequentially. Make it concurrent, errgroup-style, using only the standard library:",
        "- at most `limit` calls of `f` run at the same time (acquire a semaphore slot **before** starting each goroutine);\n- results are returned in input order;\n- on the first error, cancel the context passed to the other calls, wait for all started calls to return, and return `nil` plus that first error.",
        "The tests use `testing/synctest`: six 1-second calls with `limit` 2 must take exactly 3 s of virtual time with a peak of exactly 2 in flight, and a failure must cut the run short.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
	"strings"
)

// MapLimit applies f to every item, with at most limit calls running at
// once. It returns the results in input order, or the first error. After
// an error, the context passed to the other calls is cancelled.
func MapLimit[T, R any](ctx context.Context, items []T, limit int, f func(context.Context, T) (R, error)) ([]R, error) {
	// TODO: run the calls concurrently, at most limit at a time,
	// and stop early on the first error. This version is sequential.
	out := make([]R, len(items))
	for i, item := range items {
		r, err := f(ctx, item)
		if err != nil {
			return nil, err
		}
		out[i] = r
	}
	return out, nil
}

func main() {
	upper := func(_ context.Context, s string) (string, error) {
		return strings.ToUpper(s), nil
	}
	fmt.Println(MapLimit(context.Background(), []string{"a", "b", "c"}, 2, upper))
}`,
      solution: `package main

import (
	"context"
	"fmt"
	"strings"
	"sync"
)

// MapLimit applies f to every item, with at most limit calls running at
// once. It returns the results in input order, or the first error. After
// an error, the context passed to the other calls is cancelled.
func MapLimit[T, R any](ctx context.Context, items []T, limit int, f func(context.Context, T) (R, error)) ([]R, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	out := make([]R, len(items))
	sem := make(chan struct{}, limit)
	var wg sync.WaitGroup
	var once sync.Once
	var firstErr error
	for i, item := range items {
		sem <- struct{}{}
		wg.Go(func() {
			defer func() { <-sem }()
			r, err := f(ctx, item)
			if err != nil {
				once.Do(func() {
					firstErr = err
					cancel()
				})
				return
			}
			out[i] = r
		})
	}
	wg.Wait()
	if firstErr != nil {
		return nil, firstErr
	}
	return out, nil
}

func main() {
	upper := func(_ context.Context, s string) (string, error) {
		return strings.ToUpper(s), nil
	}
	fmt.Println(MapLimit(context.Background(), []string{"a", "b", "c"}, 2, upper))
}`,
      hints: [
        "Derive `ctx, cancel := context.WithCancel(ctx)` and `defer cancel()`; pass this `ctx` to every call of `f`.",
        "Semaphore: `sem := make(chan struct{}, limit)`; in the loop `sem <- struct{}{}` then `wg.Go(func() { defer func() { <-sem }(); ... })`.",
        "Keep the first error with a `sync.Once` that stores it and calls `cancel()`; write successful results to `out[i]`; after `wg.Wait()` return `nil, firstErr` if set.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"context"
	"errors"
	"slices"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

var errBad = errors.New("bad item")

func TestMapLimitBounded(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var inFlight, peak atomic.Int32
		slow := func(ctx context.Context, x int) (int, error) {
			n := inFlight.Add(1)
			defer inFlight.Add(-1)
			for p := peak.Load(); n > p && !peak.CompareAndSwap(p, n); p = peak.Load() {
			}
			time.Sleep(time.Second)
			return x * 10, nil
		}
		start := time.Now()
		got, err := MapLimit(context.Background(), []int{1, 2, 3, 4, 5, 6}, 2, slow)
		if err != nil {
			t.Fatalf("err = %v", err)
		}
		if want := []int{10, 20, 30, 40, 50, 60}; !slices.Equal(got, want) {
			t.Fatalf("got %v, want %v", got, want)
		}
		if p := peak.Load(); p != 2 {
			t.Errorf("peak concurrency = %d, want exactly 2", p)
		}
		if el := time.Since(start); el != 3*time.Second {
			t.Errorf("took %v of virtual time, want 3s (6 items, 2 at a time, 1s each)", el)
		}
	})
}

func TestMapLimitFirstError(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var cancelled atomic.Int32
		f := func(ctx context.Context, x int) (int, error) {
			if x == 3 {
				return 0, errBad
			}
			select {
			case <-time.After(time.Second):
				return x, nil
			case <-ctx.Done():
				cancelled.Add(1)
				return 0, ctx.Err()
			}
		}
		start := time.Now()
		got, err := MapLimit(context.Background(), []int{1, 2, 3, 4, 5, 6}, 2, f)
		if !errors.Is(err, errBad) || got != nil {
			t.Fatalf("got %v, %v; want nil, errBad", got, err)
		}
		if el := time.Since(start); el != time.Second {
			t.Errorf("took %v, want 1s: the error should cancel the remaining calls", el)
		}
		if cancelled.Load() == 0 {
			t.Errorf("no call observed cancellation")
		}
	})
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'errgroup (golang.org/x/sync) runs tasks that return errors, waits for all, and returns the first error.',
    'errgroup.WithContext cancels its context on the first error or when Wait returns; tasks must honor it.',
    'SetLimit(n) makes Go block while n tasks run; a buffered channel of size n is the stdlib semaphore.',
    'Acquire the slot before starting the goroutine, and write results to per-task slots.',
    'Choose the limit from the resource you are protecting, not from the input size.',
  ],
  furtherReading: [
    { title: 'Package errgroup', url: 'https://pkg.go.dev/golang.org/x/sync/errgroup', kind: 'package' },
    { title: 'Package semaphore', url: 'https://pkg.go.dev/golang.org/x/sync/semaphore', kind: 'package' },
    { title: 'Go Concurrency Patterns: Pipelines and cancellation', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
  ],
  thinking: {
    model: "errgroup is a WaitGroup that also carries errors and cancellation: tasks return errors, Wait returns the first one, and the group's context is cancelled so the other tasks can stop early. A semaphore (a buffered channel or `SetLimit`) adds a cap on how many run at once.",
    questions: [
      'Do these tasks return errors, and should one failure stop the rest?',
      "Does every task use the group's ctx, so the cancel actually reaches it?",
      'How many tasks should run at once, given what the downstream can take?',
      'Where do results go: a separate slot per task, or behind a lock?',
    ],
    approach: [
      'Create the group with `errgroup.WithContext(ctx)` and use the returned ctx inside tasks.',
      'Call `g.SetLimit(n)`, or acquire a channel semaphore in a select with a ctx case, to bound concurrency.',
      "Write each task's result to its own index, and return errors rather than logging them.",
      'Call `g.Wait()` and handle the first error.',
    ],
    rulesOfThumb: [
      "Using the outer ctx inside tasks defeats fail-fast; use the group's ctx.",
      'Wait returns only the first error; if you need them all, collect them yourself and join them.',
      'Input of unknown size still needs a limit; one goroutine per item is unbounded fan-out.',
    ],
    misconceptions: [
      {
        myth: 'errgroup kills the other goroutines when one fails.',
        reality: 'It cancels the group context and waits; tasks stop only if they watch that context.',
      },
    ],
    models: ['errors-are-values', 'find-the-bottleneck'],
  },
}
