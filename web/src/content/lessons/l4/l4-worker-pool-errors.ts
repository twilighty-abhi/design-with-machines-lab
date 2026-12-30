import type { Lesson } from '../../../types/content.ts'
import { md } from './md-l4b.ts'

export const lesson: Lesson = {
  id: 'l4-worker-pool-errors',
  moduleId: 'l4-m14-worker-pools',
  title: 'Errors and results in worker pools',
  minutes: 12,
  objectives: [
    'Return errors from workers alongside results instead of losing or logging them',
    'Collect every failure with `errors.Join`, in a deterministic order',
    'Stop a pool early on the first failure with a cancellable context',
    'Size an error channel so that reporting an error can never block a worker',
  ],
  skills: ['concurrency', 'errors'],
  intro: md(
    "A worker can't `return err` to main: it runs in its own goroutine, and `go f()` throws away return values. Real jobs fail (timeouts, bad input, a 500 from an API), so a pool needs a deliberate plan for errors. There are two common policies:",
    "- **Collect all**: process every job and report every failure at the end (a batch import that lists all bad rows).\n- **Fail fast**: on the first failure, stop handing out new work and return that error (no point uploading 999 more files if the credentials are wrong).",
    "Both are built from pieces you know: a result type with an `err` field, a channel, and, for fail fast, a cancellation signal that the producer and the workers watch.",
  ),
  analogy: md(
    "A team of graders marks exam papers. Collect-all: every grader marks every paper they get and flags problems on a sheet; the head grader reads all the flags at the end. Fail-fast: the moment one grader finds the answer key was wrong, they ring a bell; no one picks up another paper, and the head grader reports the problem.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'deadlock', workers: 2 } },
    caption: md(
      "**Conceptual simulation** (not real execution). Workers send on an unbuffered `results` channel, but main only starts receiving after `wg.Wait()`. Each worker waits for a receiver; main waits for the workers: nobody moves, and the runtime reports a deadlock. Toggle **apply fix** to wait-and-close in a separate goroutine.",
      "The same trap catches error channels: if a worker blocks while *reporting* an error, it never calls `Done`. In this lesson's fail-fast pool the error channel has one slot per worker, so a send on it can never block.",
    ),
  },
  internals: md(
    "### Errors travel as values",
    "Put the error in the result: `type result struct { id int; value V; err error }`. Workers never decide policy; they report. The consumer decides what a failure means. Do not `log.Fatal` or `panic` in a worker: a panic in any goroutine that is not recovered crashes the whole program, not just that worker.",
    "### Collect all",
    "Gather results, then build the error with `errors.Join(errs...)` (Go 1.20+). Join returns `nil` when given no non-nil errors, and the joined error works with `errors.Is` / `errors.As` on each part. Because results arrive in any order, sort or index them first so the message is the same on every run.",
    "### Fail fast",
    "Three changes turn a pool into a fail-fast pool:",
    "1. A `ctx, cancel := context.WithCancel(...)`. The first failing worker reports its error and calls `cancel()`. Calling `cancel` more than once is safe.\n2. The producer sends with `select { case jobs <- id: case <-ctx.Done(): return }`, so it stops handing out work. It still closes `jobs` (via `defer`), so workers' loops end.\n3. Workers check `ctx.Err()` before starting a job, so jobs already queued are skipped.",
    "The error channel is buffered with capacity `workers`. Each worker sends at most one error and then returns, so a send can never block, and main can safely call `wg.Wait()` before reading. Reading `<-errc` after `close(errc)` yields the first error, or `nil` if the channel is empty.",
    "### What \"stop\" means",
    "Cancellation is cooperative. Jobs already running keep running until they check `ctx` themselves; pass `ctx` into the job function when the job can block (HTTP calls, queries) so it can abort too. Module 26 covers context cancellation in depth; `golang.org/x/sync/errgroup` packages this whole fail-fast pattern (module 29).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"errors"
	"fmt"
	"sync"
)

func process(id int) (int, error) {
	if id%4 == 0 {
		return 0, fmt.Errorf("job %d: divisible by 4", id)
	}
	return id * 10, nil
}

type result struct {
	id    int
	value int
	err   error
}

// runAll processes every job and reports every failure.
func runAll(n, workers int) ([]int, error) {
	jobs := make(chan int)
	results := make(chan result)
	var wg sync.WaitGroup
	for range workers {
		wg.Go(func() {
			for id := range jobs {
				v, err := process(id)
				results <- result{id, v, err}
			}
		})
	}
	go func() {
		for id := 1; id <= n; id++ {
			jobs <- id
		}
		close(jobs)
	}()
	go func() {
		wg.Wait()
		close(results)
	}()

	byID := make([]result, n+1)
	for r := range results {
		byID[r.id] = r
	}
	var values []int
	var errs []error
	for _, r := range byID[1:] { // input order, not arrival order
		if r.err != nil {
			errs = append(errs, r.err)
		} else {
			values = append(values, r.value)
		}
	}
	return values, errors.Join(errs...)
}

// runFailFast stops handing out jobs after the first failure.
func runFailFast(n, workers int) error {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	jobs := make(chan int)
	errc := make(chan error, workers) // at most one error per worker: never blocks
	var wg sync.WaitGroup
	for range workers {
		wg.Go(func() {
			for id := range jobs {
				if ctx.Err() != nil {
					return // someone already failed
				}
				if _, err := process(id); err != nil {
					errc <- err
					cancel() // tell the producer and the other workers
					return
				}
			}
		})
	}
	go func() {
		defer close(jobs)
		for id := 1; id <= n; id++ {
			select {
			case jobs <- id:
			case <-ctx.Done():
				return
			}
		}
	}()

	wg.Wait()
	close(errc)
	return <-errc // first error, or nil from the closed empty channel
}

func main() {
	values, err := runAll(9, 3)
	fmt.Println("values:", values)
	fmt.Println("errors:", err)

	fmt.Println("fail fast:", runFailFast(6, 3))
	fmt.Println("all good:", runFailFast(3, 3))
}`,
    expectedOutput: `values: [10 20 30 50 60 70 90]
errors: job 4: divisible by 4
job 8: divisible by 4
fail fast: job 4: divisible by 4
all good: <nil>`,
  },
  walkthrough: [
    { lines: [10, 21], text: "`process` fails for multiples of 4. The `result` type carries the job id, the value and the error together, so nothing is lost crossing the channel." },
    { lines: [23, 45], text: "`runAll` is the pool from the previous lesson. Workers don't judge errors; they forward every outcome." },
    { lines: [47, 60], text: "Results are stored by id, then walked in input order. That makes both the values and the joined error deterministic. `errors.Join` puts each error on its own line when printed, and returns nil if `errs` is empty." },
    { lines: [63, 66], text: "Fail fast starts with a cancellable context. `defer cancel()` releases it on every return path." },
    { lines: [68, 84], text: "Each worker skips work once the context is cancelled. On failure it reports into `errc` (capacity = number of workers, so this send never blocks), cancels, and returns." },
    { lines: [85, 94], text: "The producer selects between handing out the next job and noticing cancellation. Either way, `defer close(jobs)` ends the remaining workers' loops." },
    { lines: [96, 98], text: "No worker can block, so waiting here is safe. After `close(errc)`, a receive yields the first error, or `nil` if no worker failed." },
    { lines: [101, 107], text: "With six jobs only job 4 fails, so fail fast reports exactly that error on every run. With three jobs nothing fails and the result is `<nil>`." },
  ],
  mistakes: [
    {
      title: 'Dropping errors inside the worker',
      wrong: `for id := range jobs {
	v, err := process(id)
	if err != nil {
		log.Println(err) // logged, then forgotten
		continue
	}
	results <- v
}`,
      right: `for id := range jobs {
	v, err := process(id)
	results <- result{id: id, value: v, err: err}
}`,
      explanation: "The caller gets fewer results than jobs and no way to know which failed or why. Send the error back and let the consumer decide the policy.",
    },
    {
      title: 'An error channel that can block',
      wrong: `errc := make(chan error) // unbuffered
// worker: errc <- err; return
wg.Wait()           // main isn't reading errc yet
return <-errc`,
      right: `errc := make(chan error, workers) // one slot per worker
// worker: errc <- err; return
wg.Wait()
close(errc)
return <-errc`,
      explanation: "The failing worker blocks on its send because nobody is receiving, so it never returns, so `wg.Wait()` never returns. The program deadlocks precisely when something has gone wrong, which is the worst time. Size the channel so every possible error fits, or use a non-blocking send to keep only the first.",
    },
    {
      title: 'Cancelling but not stopping the producer',
      wrong: `go func() {
	for id := 1; id <= n; id++ {
		jobs <- id // blocks forever once all workers have returned
	}
	close(jobs)
}()`,
      right: `go func() {
	defer close(jobs)
	for id := 1; id <= n; id++ {
		select {
		case jobs <- id:
		case <-ctx.Done():
			return
		}
	}
}()`,
      explanation: "After a failure the workers return, so nobody receives from `jobs` any more. A producer doing a plain send is now stuck forever: a goroutine leak that grows with every failed batch. Every blocking operation in a cancellable pool needs a `ctx.Done()` escape.",
    },
    {
      title: 'Panicking in a worker',
      wrong: `for id := range jobs {
	v, err := process(id)
	if err != nil {
		panic(err) // crashes the entire program
	}
	results <- v
}`,
      right: `for id := range jobs {
	v, err := process(id)
	results <- result{id: id, value: v, err: err}
}`,
      explanation: "An unrecovered panic in any goroutine terminates the whole process, including every other worker and main. Use errors for expected failures. (If a job might panic from a bug, a worker can `recover` and convert it into an error, but that is a last line of defense.)",
    },
  ],
  bestPractices: [
    "Carry `err` in the result type; keep failure policy in the consumer, not the worker.",
    "For collect-all, index or sort results and combine failures with `errors.Join`.",
    "For fail-fast, use a cancellable context: the first failure cancels, the producer and workers select on `ctx.Done()`.",
    "Make reporting an error non-blocking: buffer the error channel to the number of possible senders.",
    "Pass `ctx` into job functions that can block so cancellation reaches in-flight work, not just queued work.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"errors"
	"fmt"
)

func main() {
	var errs []error
	fmt.Println(errors.Join(errs...) == nil)
	errs = append(errs, nil, errors.New("a"), nil, errors.New("b"))
	err := errors.Join(errs...)
	fmt.Println(err)
}`,
      answer: `true
a
b`,
      explanation: "`errors.Join` discards nil errors and returns nil when nothing is left, so collect-all code can return it unconditionally. A joined error prints each message on its own line.",
    },
    {
      kind: 'mcq',
      prompt: 'In a fail-fast pool, why is the error channel created with capacity equal to the number of workers?',
      options: [
        'So errors are delivered in the order they happened',
        'So every worker can report its one error without blocking, even if nobody is reading yet',
        'Because unbuffered channels cannot carry error values',
        'So the producer can also send errors',
      ],
      answer: 1,
      explanation: "Each worker reports at most one error and then returns. With room for all of them, a send never blocks, so workers always reach `Done` and `wg.Wait()` cannot deadlock.",
    },
    {
      kind: 'findbug',
      prompt: 'After the first failure, this pool leaks a goroutine. Click the line that blocks forever.',
      code: `go func() {
	defer close(jobs)
	for _, j := range work {
		jobs <- j
	}
}()
for range workers {
	wg.Go(func() {
		for j := range jobs {
			if err := do(j); err != nil {
				errc <- err
				cancel()
				return
			}
		}
	})
}`,
      bugLines: [4],
      explanation: "Once every worker has returned, nothing receives from `jobs`, and the plain send blocks forever. Wrap it in a `select` with a `case <-ctx.Done(): return`.",
    },
  ],
  exercises: [
    {
      id: 'l4-worker-pool-errors-ex1',
      title: 'Report every failure, in order',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `CheckAll(items, workers, check)`. Run `check` on every item using a pool of `workers` goroutines, and return `errors.Join` of every failure **in the order of `items`**, or `nil` if all succeed.",
        "Every item must be checked even when some fail. The test uses checks that finish in a scrambled order, so ordering by arrival will fail.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

// CheckAll runs check on every item using workers goroutines and returns
// all failures joined in item order, or nil.
func CheckAll(items []string, workers int, check func(string) error) error {
	// TODO
	return nil
}

func main() {
	notEmpty := func(s string) error {
		if s == "" {
			return errors.New("empty item")
		}
		return nil
	}
	fmt.Println(CheckAll([]string{"a", "", "c"}, 2, notEmpty))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"sync"
)

// CheckAll runs check on every item using workers goroutines and returns
// all failures joined in item order, or nil.
func CheckAll(items []string, workers int, check func(string) error) error {
	jobs := make(chan int)
	errs := make([]error, len(items)) // each index written by exactly one worker
	var wg sync.WaitGroup
	for range workers {
		wg.Go(func() {
			for i := range jobs {
				errs[i] = check(items[i])
			}
		})
	}
	for i := range items {
		jobs <- i
	}
	close(jobs)
	wg.Wait()
	return errors.Join(errs...)
}

func main() {
	notEmpty := func(s string) error {
		if s == "" {
			return errors.New("empty item")
		}
		return nil
	}
	fmt.Println(CheckAll([]string{"a", "", "c"}, 2, notEmpty))
}`,
      hints: [
        "Send item **indexes** on a jobs channel so each worker knows where its answer belongs.",
        "A results channel works, but so does a pre-sized `[]error`: each index is written by exactly one worker, and `wg.Wait()` makes those writes visible to the caller.",
        "`errors.Join` skips nil entries and returns nil if every entry is nil, so you can pass the whole slice.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"fmt"
	"sync/atomic"
	"testing"
	"time"
)

func TestCheckAll(t *testing.T) {
	items := []string{"ok-1", "bad-2", "ok-3", "bad-4", "bad-5", "ok-6"}
	delays := map[string]time.Duration{"bad-2": 60 * time.Millisecond, "bad-4": 30 * time.Millisecond}
	var calls atomic.Int64
	check := func(s string) error {
		calls.Add(1)
		time.Sleep(delays[s])
		if s[:3] == "bad" {
			return fmt.Errorf("%s failed", s)
		}
		return nil
	}
	err := CheckAll(items, 3, check)
	if err == nil {
		t.Fatal("CheckAll returned nil, want three failures")
	}
	want := "bad-2 failed\\nbad-4 failed\\nbad-5 failed"
	if err.Error() != want {
		t.Fatalf("CheckAll error =\\n%s\\nwant (in item order)\\n%s", err, want)
	}
	if n := calls.Load(); n != int64(len(items)) {
		t.Fatalf("check called %d times, want %d (every item)", n, len(items))
	}
}

func TestCheckAllOK(t *testing.T) {
	err := CheckAll([]string{"a", "b"}, 2, func(string) error { return nil })
	if err != nil {
		t.Fatalf("CheckAll = %v, want nil", err)
	}
	sentinel := errors.New("boom")
	err = CheckAll([]string{"x"}, 1, func(string) error { return sentinel })
	if !errors.Is(err, sentinel) {
		t.Fatalf("errors.Is(err, sentinel) = false for %v", err)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: three failures in item order, and nil when everything succeeds.',
    },
    {
      id: 'l4-worker-pool-errors-ex2',
      title: 'Stop on the first failure',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "`FirstFailure(n, workers, f)` runs `f(1)`, `f(2)`, ..., `f(n)` on a pool and returns the first error. The current version is correct but wasteful: after a failure it keeps running every remaining job.",
        "Make it **fail fast**: after the first failure, no new jobs may start (a few already in flight may finish). It must still return `nil` when nothing fails, and must not leak goroutines. The test runs 1,000 jobs where job 2 fails, and requires far fewer than 1,000 calls.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

// FirstFailure runs f(1..n) on a pool of workers and returns the first error.
// After a failure it should stop starting new jobs.
func FirstFailure(n, workers int, f func(int) error) error {
	jobs := make(chan int)
	errc := make(chan error, workers)
	var wg sync.WaitGroup
	for range workers {
		wg.Go(func() {
			for id := range jobs {
				if err := f(id); err != nil {
					errc <- err
					return
				}
			}
		})
	}
	go func() {
		defer close(jobs)
		for id := 1; id <= n; id++ {
			jobs <- id
		}
	}()
	wg.Wait()
	close(errc)
	return <-errc
}

func main() {
	err := FirstFailure(5, 2, func(id int) error {
		if id == 3 {
			return fmt.Errorf("job %d failed", id)
		}
		return nil
	})
	fmt.Println(err)
}`,
      solution: `package main

import (
	"context"
	"fmt"
	"sync"
)

// FirstFailure runs f(1..n) on a pool of workers and returns the first error.
// After a failure it should stop starting new jobs.
func FirstFailure(n, workers int, f func(int) error) error {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	jobs := make(chan int)
	errc := make(chan error, workers)
	var wg sync.WaitGroup
	for range workers {
		wg.Go(func() {
			for id := range jobs {
				if ctx.Err() != nil {
					return
				}
				if err := f(id); err != nil {
					errc <- err
					cancel()
					return
				}
			}
		})
	}
	go func() {
		defer close(jobs)
		for id := 1; id <= n; id++ {
			select {
			case jobs <- id:
			case <-ctx.Done():
				return
			}
		}
	}()
	wg.Wait()
	close(errc)
	return <-errc
}

func main() {
	err := FirstFailure(5, 2, func(id int) error {
		if id == 3 {
			return fmt.Errorf("job %d failed", id)
		}
		return nil
	})
	fmt.Println(err)
}`,
      hints: [
        "You need a signal that \"someone failed\" which the producer and every worker can see. `context.WithCancel` gives you one.",
        "The failing worker calls `cancel()` after reporting its error. The producer's send becomes `select { case jobs <- id: case <-ctx.Done(): return }`.",
        "Workers should check `ctx.Err() != nil` before starting each job. `defer close(jobs)` in the producer still ends their loops.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"runtime"
	"sync/atomic"
	"testing"
	"time"
)

func TestFirstFailureStopsEarly(t *testing.T) {
	before := runtime.NumGoroutine()
	boom := errors.New("job 2 failed")
	var calls atomic.Int64
	err := FirstFailure(1000, 4, func(id int) error {
		calls.Add(1)
		if id == 2 {
			return boom
		}
		time.Sleep(time.Millisecond)
		return nil
	})
	if err != boom {
		t.Fatalf("FirstFailure = %v, want %v", err, boom)
	}
	if n := calls.Load(); n >= 500 {
		t.Fatalf("f was called %d times out of 1000: the pool did not stop after the failure", n)
	}
	deadline := time.Now().Add(2 * time.Second)
	for runtime.NumGoroutine() > before && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if n := runtime.NumGoroutine(); n > before {
		t.Fatalf("%d goroutines still running (started with %d): something leaked", n, before)
	}
}

func TestFirstFailureNone(t *testing.T) {
	var calls atomic.Int64
	err := FirstFailure(50, 4, func(int) error {
		calls.Add(1)
		return nil
	})
	if err != nil {
		t.Fatalf("FirstFailure = %v, want nil", err)
	}
	if n := calls.Load(); n != 50 {
		t.Fatalf("f called %d times, want 50", n)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: the pool stops soon after job 2 fails, and runs all 50 jobs when nothing fails.',
    },
  ],
  summary: [
    'Goroutines cannot return errors; send them back as part of the result.',
    'Collect-all: index results, then `errors.Join` the failures in input order (Join returns nil for no errors).',
    'Fail-fast: the first failure cancels a context; the producer and the workers select on or check `ctx`.',
    'Reporting an error must never block: buffer the error channel for every possible sender.',
    'Cancellation is cooperative: pass `ctx` into jobs that can block so in-flight work stops too.',
  ],
  furtherReading: [
    { title: 'Package errors: Join', url: 'https://pkg.go.dev/errors#Join', kind: 'package' },
    { title: 'Go Concurrency Patterns: Context', url: 'https://go.dev/blog/context', kind: 'blog' },
    { title: 'Go Concurrency Patterns: Pipelines and cancellation', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
    { title: 'golang.org/x/sync/errgroup', url: 'https://pkg.go.dev/golang.org/x/sync/errgroup', kind: 'package' },
  ],
  glossary: ['worker-pool', 'waitgroup', 'deadlock', 'goroutine-leak', 'errgroup', 'context'],
  thinking: {
    model: 'An error is a result that went wrong, so it travels the same road as results. Then pick one policy up front: collect every failure, or stop at the first and cancel the rest.',
    questions: [
      'Does the caller need every error or just the first?',
      'Can reporting an error ever block a worker (who reads it, how big is the buffer)?',
      'On the first failure, does cancellation reach the producer and every blocking point in the workers?',
      'What happens if a worker panics?',
    ],
    approach: [
      'Make each result carry its error, or give each job a slot for value and error.',
      'Choose collect-all (`errors.Join` in input order) or fail-fast (cancel a context on the first error).',
      'Make sure reporting cannot block: buffer for every job, or one slot per job.',
      'For fail-fast, select on `ctx.Done()` in the producer and in the workers.',
      'Decide whether a worker recovers panics into errors or lets them crash the process.',
    ],
    rulesOfThumb: [
      'Logging an error inside the worker and carrying on is losing it.',
      'Errors stored by job index give a deterministic `errors.Join` order.',
      'If you are hand-writing fail-fast plus a concurrency limit, errgroup with SetLimit already does it.',
    ],
    misconceptions: [
      {
        myth: 'Cancelling the context stops the pool.',
        reality: 'It only signals; the producer and workers stop only where their blocking operations watch `ctx.Done()`.',
      },
    ],
    models: ['errors-are-values', 'what-if-it-fails'],
  },
}
