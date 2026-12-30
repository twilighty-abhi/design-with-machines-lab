import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

export const lesson: Lesson = {
  id: 'l4-context-cancel',
  moduleId: 'l4-m26-context-cancellation',
  title: 'Cancelling goroutines with context',
  minutes: 14,
  glossary: ['context', 'goroutine-leak', 'select', 'channel'],
  objectives: [
    'Explain why goroutines cannot be killed from outside and why cancellation must be cooperative',
    'Create cancellable contexts with context.WithCancel and always call the cancel function',
    'Stop blocking work by selecting on ctx.Done() and report why with ctx.Err()',
    'Describe how cancellation propagates from a parent context to all its children',
  ],
  skills: ['concurrency', 'backend'],
  intro: md(
    "Go has no way to kill a goroutine from the outside. There is no `goroutine.Stop()`, by design: a goroutine killed mid-operation could leave a mutex locked or a data structure half-updated. Instead, cancellation is **cooperative**: you tell a goroutine you no longer need its work, and the goroutine checks for that signal at points where it is safe to stop.",
    "`context.Context` is the standard way to carry that signal. `ctx, cancel := context.WithCancel(parent)` gives you a context and a function. Calling `cancel()` closes the channel returned by `ctx.Done()`; every goroutine that selects on `<-ctx.Done()` wakes up, and `ctx.Err()` then reports `context.Canceled`.",
    "Contexts form a tree. Cancelling a context cancels all contexts derived from it, so a single `cancel()` at the top of a request stops every goroutine working on that request, however deep the call chain.",
  ),
  analogy: md(
    "A context is the radio every crew member carries on a film set. The director can't physically stop each person, but when they call \"cut\" on the radio, everyone hears it and stops at the next sensible moment: the camera operator finishes the frame, the sound person stops recording. Departments have their own channels that also relay the director's call: cancel a department and only its people stop; cancel the whole shoot and everyone does.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'select' } },
    caption: md(
      "A **conceptual simulation** of `select` waiting on several channels with a timeout branch. `<-ctx.Done()` is exactly such a case: just another channel, which becomes ready (closed) when the context is cancelled. A goroutine that blocks only inside `select` statements that include `<-ctx.Done()` can always be stopped.",
    ),
  },
  internals: md(
    "### The contract (package docs)",
    "- `Done()` returns a channel that is **closed** when the context is cancelled. Closed channels are ready for receive forever, so any number of goroutines can wait on it, before or after cancellation. For `context.Background()` and `context.TODO()`, `Done()` returns `nil`, and a receive from a `nil` channel blocks forever: those contexts are never cancelled.\n- `Err()` returns `nil` while the context is live, then `context.Canceled` after `cancel()` or `context.DeadlineExceeded` after a deadline passes. Once non-nil it never changes.\n- `WithCancel(parent)` returns a child that is cancelled when **either** its own `cancel` is called **or** the parent is cancelled. Cancelling a child never affects the parent.\n- Calling `cancel` more than once is safe; later calls do nothing. Not calling it leaks the child's resources until the parent is cancelled; `go vet`'s `lostcancel` check reports a cancel function that is never used.",
    "### How it works (implementation detail)",
    "A cancellable context is a `*cancelCtx` holding a mutex, a lazily created `done` channel, its error, and a set of children. `WithCancel` registers the new child in its parent's children set (when the parent is a standard-library context; for custom implementations it falls back to a goroutine or an `AfterFunc` that watches the parent). `cancel()` locks, stores the error, closes `done`, cancels every child recursively, and removes itself from its parent. No goroutine is interrupted: they just observe the closed channel the next time they look.",
  ),
  deepDive: md(
    "### Where to check",
    "- **Blocking operations**: put `<-ctx.Done()` in every `select` that might wait a long time (sending results, receiving jobs).\n- **CPU-bound loops**: check without blocking every so often:",
    fence(`for i, item := range items {
	if i%1000 == 0 {
		if err := ctx.Err(); err != nil {
			return err
		}
	}
	process(item)
}`),
    "- **I/O**: pass `ctx` on. `http.NewRequestWithContext`, `db.QueryContext`, `net.Dialer.DialContext` and similar APIs abort the operation when the context is cancelled.",
    "### Conventions",
    "- `ctx context.Context` is the **first parameter**, named `ctx`. Don't store contexts in structs (except for the rare long-lived object whose lifetime truly matches one context).\n- Don't pass a `nil` context; use `context.TODO()` if you don't have one yet.\n- Return `ctx.Err()` (possibly wrapped) when you stop because of cancellation, so callers can test `errors.Is(err, context.Canceled)`.\n- Whoever creates a cancel function owns calling it. The idiom is `ctx, cancel := context.WithCancel(parent); defer cancel()`.",
    "### Detaching from cancellation",
    "`context.WithoutCancel(ctx)` (Go 1.21) returns a context that keeps the parent's values but is never cancelled, for work that must finish even if the request that started it is gone, such as writing an audit log.",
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

// generate sends 1, 2, 3, ... until ctx is cancelled.
func generate(ctx context.Context) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for i := 1; ; i++ {
			select {
			case out <- i:
			case <-ctx.Done():
				return
			}
		}
	}()
	return out
}

// waitForJob blocks until a job arrives or ctx is cancelled.
func waitForJob(ctx context.Context, jobs <-chan string) (string, error) {
	select {
	case j := <-jobs:
		return j, nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func main() {
	ctx, cancel := context.WithCancel(context.Background())
	nums := generate(ctx)
	for n := range nums {
		fmt.Println(n)
		if n == 3 {
			break
		}
	}
	cancel()
	for range nums {
		// drain: the generator sees ctx.Done() and closes out
	}
	fmt.Println("generator stopped:", ctx.Err())

	parent, cancelParent := context.WithCancel(context.Background())
	jobs := make(chan string) // nobody ever sends
	var wg sync.WaitGroup
	errs := make([]error, 3)
	for i := range 3 {
		child, cancelChild := context.WithCancel(parent)
		wg.Go(func() {
			defer cancelChild()
			_, errs[i] = waitForJob(child, jobs)
		})
	}
	cancelParent() // cancels every child too
	wg.Wait()
	for i, err := range errs {
		fmt.Println("worker", i, err, errors.Is(err, context.Canceled))
	}
}`,
    expectedOutput: `1
2
3
generator stopped: context canceled
worker 0 context canceled true
worker 1 context canceled true
worker 2 context canceled true`,
  },
  walkthrough: [
    { lines: [10, 23], text: "An infinite generator. Each send is inside a `select` with `<-ctx.Done()`, so even when nobody is receiving, the goroutine can notice cancellation and return. `defer close(out)` tells consumers it's finished." },
    { lines: [26, 34], text: "A blocking wait with an escape hatch: whichever is ready first wins. On cancellation it returns `ctx.Err()`, so the caller learns *why* it stopped." },
    { lines: [37, 44], text: "`main` consumes three values and stops reading. Without cancellation, the generator would block forever on its next send: a goroutine leak." },
    { lines: [45, 49], text: "`cancel()` closes `ctx.Done()`. The generator's `select` takes that case, returns, and its deferred `close(out)` ends the drain loop. Now we know the goroutine has exited. `ctx.Err()` is `context canceled`." },
    { lines: [51, 61], text: "Three workers, each with its own child context derived from `parent`. They block in `waitForJob` because nobody sends jobs. Each goroutine calls its own `cancelChild` when done, as required." },
    { lines: [62, 66], text: "One `cancelParent()` cancels all three children. Every worker wakes, returns `context.Canceled`, and `errors.Is` identifies it." },
  ],
  mistakes: [
    {
      title: 'A worker that never looks at ctx',
      wrong: `func worker(ctx context.Context, jobs <-chan Job) {
	for j := range jobs { // blocks forever if jobs is never closed
		process(j)
	}
}`,
      right: `func worker(ctx context.Context, jobs <-chan Job) error {
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case j, ok := <-jobs:
			if !ok {
				return nil
			}
			process(j)
		}
	}
}`,
      explanation: "Accepting a `ctx` parameter does nothing by itself; cancellation only works where code checks it. A `range` over a channel can't be interrupted, so use a `select` with `ctx.Done()` and handle the closed-channel case with the comma-ok receive.",
    },
    {
      title: 'Forgetting to call cancel',
      wrong: `func handle(parent context.Context) {
	ctx, _ := context.WithCancel(parent)
	go work(ctx)
}`,
      right: `func handle(parent context.Context) {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	work(ctx)
}`,
      explanation: md(
        "The child stays registered in its parent until someone cancels it, so discarding `cancel` leaks memory for as long as the parent lives (forever, for `Background`). `go vet` reports it (recorded output from a small program containing this function):",
        fence(`main.go:9:7: the cancel function returned by context.WithCancel should be called, not discarded, to avoid a context leak`, 'text'),
      ),
    },
    {
      title: 'Sending results without a cancellation case',
      wrong: `go func() {
	for _, r := range compute() {
		out <- r // blocks forever once the consumer stops reading
	}
}()`,
      right: `go func() {
	for _, r := range compute() {
		select {
		case out <- r:
		case <-ctx.Done():
			return
		}
	}
}()`,
      explanation: "A consumer that stops early (error, timeout, `break`) leaves producers blocked on their sends. Every potentially blocking send in a goroutine should also select on `ctx.Done()`.",
    },
  ],
  bestPractices: [
    "Make `ctx context.Context` the first parameter of functions that block, do I/O, or start goroutines.",
    "Write `ctx, cancel := context.WithCancel(parent)` followed immediately by `defer cancel()`.",
    "Put `<-ctx.Done()` in every `select` that can block, and check `ctx.Err()` periodically in long CPU-bound loops.",
    "Return `ctx.Err()` (wrapped with context if useful) when stopping because of cancellation.",
    "Pass the context down to I/O APIs that accept one instead of re-implementing cancellation around them.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Parent and child contexts. What does this print?',
      code: `package main

import (
	"context"
	"fmt"
)

func main() {
	parent, cancelParent := context.WithCancel(context.Background())
	child, cancelChild := context.WithCancel(parent)

	cancelChild()
	fmt.Println(parent.Err(), child.Err())

	cancelParent()
	cancelParent()
	fmt.Println(parent.Err(), child.Err())
}`,
      answer: `<nil> context canceled
context canceled context canceled`,
      explanation: "Cancelling a child never affects its parent. Cancelling the parent cancels it (and would cancel any live children); calling a cancel function twice is harmless.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `context.Background().Done()` return?',
      options: [
        'A channel that is closed when the program exits',
        'nil, so receiving from it blocks forever: Background is never cancelled',
        'A closed channel',
        'It panics; Background contexts cannot be waited on',
      ],
      answer: 1,
      explanation: "`Background` and `TODO` are never cancelled and their `Done` returns `nil`. In a `select`, a `nil` channel case is simply never chosen.",
    },
    {
      kind: 'findbug',
      prompt: 'After the caller cancels `ctx`, this function keeps running until the input channel is closed, possibly forever. Click the line that should change.',
      code: `func sum(ctx context.Context, nums <-chan int) (int, error) {
	total := 0
	for n := range nums {
		total += n
	}
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	return total, nil
}`,
      bugLines: [3],
      explanation: "`for n := range nums` can only end when `nums` is closed; checking `ctx.Err()` afterwards is too late. Replace it with a loop over a `select` that has both `<-ctx.Done()` and `n, ok := <-nums` cases.",
    },
    {
      kind: 'mcq',
      prompt: 'Why can\'t one goroutine forcibly stop another in Go?',
      options: [
        'Because goroutines are OS threads and the OS forbids it',
        'Because stopping code at an arbitrary point could leave locks held and data half-updated; cooperative cancellation stops at safe points',
        'It can, with runtime.Goexit(otherGoroutine)',
        'Because goroutines have no IDs, so there is nothing to address',
      ],
      answer: 1,
      explanation: "The design choice is about safety. `runtime.Goexit` only exits the *calling* goroutine. Contexts let the goroutine choose where to stop and clean up with its `defer`s.",
    },
  ],
  exercises: [
    {
      id: 'l4-context-cancel-ex1',
      title: 'Count until closed or cancelled',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Count(ctx context.Context, ticks <-chan struct{}) (int, error)`. It counts values received from `ticks` and returns:",
        "- `(n, nil)` when `ticks` is closed;\n- `(n, ctx.Err())` as soon as `ctx` is cancelled, even if `ticks` is never closed.",
        "Use a `for` loop around a `select` with two cases, and the comma-ok form to detect the closed channel.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
)

func Count(ctx context.Context, ticks <-chan struct{}) (int, error) {
	// TODO
	return 0, nil
}

func main() {
	ticks := make(chan struct{})
	go func() {
		ticks <- struct{}{}
		ticks <- struct{}{}
		close(ticks)
	}()
	fmt.Println(Count(context.Background(), ticks))
}`,
      solution: `package main

import (
	"context"
	"fmt"
)

func Count(ctx context.Context, ticks <-chan struct{}) (int, error) {
	n := 0
	for {
		select {
		case <-ctx.Done():
			return n, ctx.Err()
		case _, ok := <-ticks:
			if !ok {
				return n, nil
			}
			n++
		}
	}
}

func main() {
	ticks := make(chan struct{})
	go func() {
		ticks <- struct{}{}
		ticks <- struct{}{}
		close(ticks)
	}()
	fmt.Println(Count(context.Background(), ticks))
}`,
      hints: [
        "Keep a counter `n` and loop forever with `for { select { ... } }`.",
        "`case <-ctx.Done(): return n, ctx.Err()`.",
        "`case _, ok := <-ticks:` if `!ok` the channel is closed, so return `n, nil`; otherwise `n++`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"context"
	"errors"
	"testing"
	"time"
)

type result struct {
	n   int
	err error
}

func run(ctx context.Context, ticks chan struct{}) chan result {
	out := make(chan result, 1)
	go func() {
		n, err := Count(ctx, ticks)
		out <- result{n, err}
	}()
	return out
}

// send fails the test instead of hanging when Count is not receiving.
func send(t *testing.T, ticks chan struct{}) {
	t.Helper()
	select {
	case ticks <- struct{}{}:
	case <-time.After(2 * time.Second):
		t.Fatal("Count is not receiving from ticks")
	}
}

func TestCountClosed(t *testing.T) {
	ticks := make(chan struct{})
	out := run(context.Background(), ticks)
	send(t, ticks)
	send(t, ticks)
	close(ticks)
	select {
	case r := <-out:
		if r.n != 2 || r.err != nil {
			t.Fatalf("Count = %d, %v; want 2, nil", r.n, r.err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Count did not return after ticks was closed")
	}
}

func TestCountCancelled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ticks := make(chan struct{})
	out := run(ctx, ticks)
	for range 3 {
		send(t, ticks)
	}
	cancel()
	select {
	case r := <-out:
		if r.n != 3 || !errors.Is(r.err, context.Canceled) {
			t.Fatalf("Count = %d, %v; want 3, context.Canceled", r.n, r.err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Count did not return after ctx was cancelled")
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
    {
      id: 'l4-context-cancel-ex2',
      title: 'Make the worker stoppable',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Worker` processes jobs until the `jobs` channel is closed. It takes a `ctx`, but never looks at it, so when the caller cancels and the job producer simply stops sending without closing the channel, the worker hangs forever.",
        "Fix `Worker` so it returns `ctx.Err()` promptly after cancellation, returns `nil` when `jobs` is closed, and still appends every job it receives to `done`.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
	"strings"
)

func Worker(ctx context.Context, jobs <-chan string, done *[]string) error {
	for j := range jobs {
		*done = append(*done, strings.ToUpper(j))
	}
	return nil
}

func main() {
	jobs := make(chan string, 2)
	jobs <- "a"
	jobs <- "b"
	close(jobs)
	var done []string
	err := Worker(context.Background(), jobs, &done)
	fmt.Println(done, err)
}`,
      solution: `package main

import (
	"context"
	"fmt"
	"strings"
)

func Worker(ctx context.Context, jobs <-chan string, done *[]string) error {
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case j, ok := <-jobs:
			if !ok {
				return nil
			}
			*done = append(*done, strings.ToUpper(j))
		}
	}
}

func main() {
	jobs := make(chan string, 2)
	jobs <- "a"
	jobs <- "b"
	close(jobs)
	var done []string
	err := Worker(context.Background(), jobs, &done)
	fmt.Println(done, err)
}`,
      hints: [
        "`for j := range jobs` can only stop when `jobs` is closed. You need to wait on two things at once.",
        "Use `for { select { ... } }` with a `<-ctx.Done()` case that returns `ctx.Err()`.",
        "Receive with `j, ok := <-jobs`; when `ok` is false, the channel was closed: return nil.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"
)

func TestWorkerStopsOnCancel(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	jobs := make(chan string)
	var done []string
	errc := make(chan error, 1)
	go func() { errc <- Worker(ctx, jobs, &done) }()
	jobs <- "x"
	jobs <- "y"
	cancel()
	select {
	case err := <-errc:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("Worker returned %v, want context.Canceled", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Worker did not return within 2s of cancel")
	}
	if !slices.Equal(done, []string{"X", "Y"}) {
		t.Fatalf("done = %v, want [X Y]", done)
	}
}

func TestWorkerStopsOnClose(t *testing.T) {
	jobs := make(chan string, 1)
	jobs <- "z"
	close(jobs)
	var done []string
	if err := Worker(context.Background(), jobs, &done); err != nil {
		t.Fatalf("Worker returned %v, want nil", err)
	}
	if !slices.Equal(done, []string{"Z"}) {
		t.Fatalf("done = %v, want [Z]", done)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'Goroutines cannot be killed; cancellation is cooperative and happens where code checks for it.',
    'context.WithCancel returns a child context and a cancel function; always defer cancel().',
    'cancel() closes ctx.Done(); ctx.Err() then returns context.Canceled.',
    'Cancelling a parent cancels all descendants; cancelling a child never affects the parent.',
    'Select on ctx.Done() in every blocking send/receive, check ctx.Err() in long loops, and pass ctx to I/O APIs.',
  ],
  furtherReading: [
    { title: 'Package context', url: 'https://pkg.go.dev/context', kind: 'package' },
    { title: 'Go Concurrency Patterns: Context', url: 'https://go.dev/blog/context', kind: 'blog' },
    { title: 'Go Concurrency Patterns: Pipelines and cancellation', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
  ],
  thinking: {
    model: 'Go cannot kill a goroutine from outside, so cancellation is a polite request: the context closes its Done channel, and the work must notice and stop itself. A context is only as good as the places that actually check it.',
    questions: [
      'Where does this work block, and does each blocking point watch `ctx.Done()`?',
      'Who calls cancel, and is it deferred so it always runs?',
      'Is ctx passed to every child call that accepts one, so cancellation flows down?',
      'What does the caller do with `ctx.Err()` when the work stops early?',
    ],
    approach: [
      'Take ctx as the first parameter and pass it to every call that accepts one.',
      'Add a `case <-ctx.Done(): return ctx.Err()` to every select that might block, result sends included.',
      'In long CPU loops, check `ctx.Err()` every so often.',
      'Call `defer cancel()` right after every `WithCancel`.',
    ],
    rulesOfThumb: [
      "Not calling cancel keeps the context's resources alive until the parent ends; vet's lostcancel check catches many cases.",
      'Cancellation flows downward only: cancelling a child never touches its parent.',
      'Pass contexts per call; do not store them in structs for later.',
    ],
    misconceptions: [
      {
        myth: 'Calling cancel stops the goroutine.',
        reality: 'It only closes Done; the goroutine stops when its own code next checks and returns.',
      },
    ],
    models: ['what-if-it-fails', 'one-owner-per-resource'],
  },
}
