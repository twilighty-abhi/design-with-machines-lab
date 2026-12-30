import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3b.ts'

export const lesson: Lesson = {
  id: 'l3-context-basics',
  moduleId: 'l3-m14-context',
  title: 'context.Context',
  minutes: 16,
  objectives: [
    'Describe the four methods of context.Context and what each is for',
    'Derive contexts with WithCancel, WithTimeout, WithDeadline and WithCancelCause, and always call cancel',
    'Explain the derivation tree: cancelling a parent cancels all descendants, never the reverse',
    'Make blocking code cancellable by selecting on ctx.Done() and returning ctx.Err()',
  ],
  skills: ['concurrency', 'backend'],
  intro: md(
    "A single request to a server often fans out: a database query, two HTTP calls to other services, a cache lookup, each perhaps on its own goroutine. When the client disconnects or a deadline passes, all of that work should stop. Go has no way to kill a goroutine from outside, so the work has to be told to stop and has to listen.",
    "`context.Context` is that signal, passed explicitly as the first parameter down the call chain. It carries a **cancellation signal**, an optional **deadline**, and a small set of **request-scoped values**. Standard library APIs that wait on networks, databases or other processes (`net/http`, `database/sql`, `net.Dialer`, `os/exec`) accept one. Plain `io.Reader`s and files don't, which is why those need other tricks such as deadlines or closing the source.",
  ),
  analogy: md(
    "A film crew on location. The director (root context) can call \"cut!\" and every department stops. Each department head can create their own sub-schedule (\"lighting has until 3 pm\"), and calling cut on lighting stops lighting's crew but not the director or the sound team. Nobody gets physically pulled off set; each person hears the call (`Done()`) and stops what they're doing.",
  ),
  visual: {
    spec: {
      kind: 'concurrency',
      props: { scenario: 'select' },
    },
    caption: md(
      "A goroutine blocked in `select` waits on several channels and proceeds with whichever is ready first. That's exactly how context-aware code works: one case is the result of the slow operation, the other is `<-ctx.Done()`, which becomes ready when the deadline passes or someone cancels. Run it with the timeout shorter and longer than the work. This is a **conceptual simulation** of the scheduling, not a trace of a real program.",
    ),
  },
  internals: md(
    "### The interface",
    fence(`type Context interface {
	Deadline() (deadline time.Time, ok bool) // when work should be abandoned, if set
	Done() <-chan struct{}                   // closed when cancelled or timed out
	Err() error                              // nil until Done is closed; then Canceled or DeadlineExceeded
	Value(key any) any                       // request-scoped values
}`),
    "### Roots and derived contexts",
    "- `context.Background()` is the empty root: never cancelled, no deadline, no values. Use it in `main`, initialization and tests.\n- `context.TODO()` is the same, but signals \"a real context should be threaded here later\".\n- `WithCancel(parent)` returns a child and a `cancel` function.\n- `WithTimeout(parent, d)` / `WithDeadline(parent, t)` also cancel automatically at the deadline. A child's deadline can't be later than its parent's: the earlier one wins.\n- `WithCancelCause(parent)` (Go 1.20) lets you cancel with an error that `context.Cause(ctx)` returns; `WithTimeoutCause` and `WithDeadlineCause` (Go 1.21) do the same for deadlines. `ctx.Err()` still returns only `Canceled` or `DeadlineExceeded`.\n- `WithValue(parent, key, val)` attaches a value (next lesson).\n- `WithoutCancel(parent)` (Go 1.21) keeps values but drops cancellation, for work that must outlive the request (such as an audit write).",
    "### The tree",
    "Each derived context registers with its parent. Cancelling a context closes its `Done` channel and recursively cancels all its children. Children never cancel their parent. Contexts are immutable and safe for concurrent use by any number of goroutines.",
    "### Always call cancel",
    "The `cancel` function releases the child's resources: its registration in the parent and, for timeouts, its timer. Until it's called (or the parent is cancelled), the child stays referenced by the parent. `go vet`'s **lostcancel** check reports a discarded cancel function: `the cancel function returned by context.WithTimeout should be called, not discarded, to avoid a context leak`. The idiom is `defer cancel()` on the next line.",
    "### Cancellation is cooperative",
    "Cancelling doesn't stop anything by itself. Code must check `ctx.Done()` in a `select` while it waits, or check `ctx.Err()` between steps of a loop, and return `ctx.Err()` (or wrap it). Standard library calls that take a context do this internally.",
  ),
  deepDive: md(
    "### Conventions (from the context package docs)",
    "- Pass `ctx` explicitly as the **first parameter**, named `ctx`: `func Fetch(ctx context.Context, id string) error`.\n- Don't store contexts in structs; pass them per call. (Long-lived objects get a context per operation.)\n- Never pass a nil context; use `context.TODO()` if unsure.\n- A function that receives a context should not outlive it: when `Done` closes, return.",
    "### context.AfterFunc",
    "`context.AfterFunc(ctx, f)` (Go 1.21) runs `f` in its own goroutine once `ctx` is done, which is useful for bridging to APIs that use other cancellation mechanisms (for example, closing a connection to unblock a read). It returns a `stop` function to deregister.",
    "### Tests",
    "`t.Context()` (Go 1.24) returns a context that's cancelled just before the test's cleanup functions run, so tests don't need to build their own `Background` + cancel pair.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// slowSquare pretends to do work that takes d, but gives up when ctx is done.
func slowSquare(ctx context.Context, n int, d time.Duration) (int, error) {
	select {
	case <-time.After(d):
		return n * n, nil
	case <-ctx.Done():
		return 0, ctx.Err()
	}
}

func main() {
	root := context.Background()

	// 1. A timeout that is long enough.
	ctx, cancel := context.WithTimeout(root, time.Second)
	v, err := slowSquare(ctx, 3, 10*time.Millisecond)
	cancel()
	fmt.Println(v, err)

	// 2. A timeout that is too short.
	ctx, cancel = context.WithTimeout(root, 20*time.Millisecond)
	v, err = slowSquare(ctx, 4, time.Second)
	cancel()
	fmt.Println(v, err, errors.Is(err, context.DeadlineExceeded))

	// 3. Cancelling a parent cancels every child.
	parent, cancelParent := context.WithCancel(root)
	child, cancelChild := context.WithTimeout(parent, time.Hour)
	defer cancelChild()
	cancelParent()
	<-child.Done()
	fmt.Println("child:", child.Err())

	// 4. A cancellation cause.
	ctx2, cancel2 := context.WithCancelCause(root)
	cancel2(errors.New("user logged out"))
	fmt.Println(ctx2.Err(), "|", context.Cause(ctx2))

	// 5. Deadlines are visible to callees.
	ctx3, cancel3 := context.WithTimeout(root, 5*time.Second)
	defer cancel3()
	dl, ok := ctx3.Deadline()
	fmt.Println(ok, time.Until(dl) > 4*time.Second)
}`,
    expectedOutput: `9 <nil>
0 context deadline exceeded true
child: context canceled
context canceled | user logged out
true true`,
  },
  walkthrough: [
    { lines: [10, 18], text: "The core pattern: wait in a `select` on both the work and `ctx.Done()`. Whichever is ready first wins. On cancellation, return `ctx.Err()` so callers can tell why." },
    { lines: [23, 27], text: "The work (10 ms) beats the deadline (1 s). `cancel()` is still called to release the timer as soon as we're done." },
    { lines: [29, 33], text: "Now the deadline (20 ms) beats the work (1 s). `slowSquare` returns after about 20 ms with `context.DeadlineExceeded`, instead of blocking for a full second." },
    { lines: [35, 41], text: "The child has its own hour-long timeout, but its parent is cancelled, so the child's `Done` closes immediately and its `Err` is `context.Canceled`. Cancellation flows down the tree." },
    { lines: [43, 46], text: "`WithCancelCause` records why. `Err()` stays the generic `context.Canceled`; `context.Cause` returns the specific error." },
    { lines: [48, 52], text: "`Deadline()` lets callees see how much time remains, e.g. to skip work that can't finish in time or to set a timeout on an outgoing call." },
  ],
  mistakes: [
    {
      title: 'Discarding the cancel function',
      wrong: `ctx, _ := context.WithTimeout(ctx, 2*time.Second)
return fetch(ctx)`,
      right: `ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
defer cancel()
return fetch(ctx)`,
      explanation: md(
        "The child stays registered with its parent (and its timer stays alive) until the deadline fires. `go vet` reports:",
        fence(`the cancel function returned by context.WithTimeout should be called, not discarded, to avoid a context leak`, 'text'),
      ),
    },
    {
      title: 'Accepting ctx but never checking it',
      wrong: `func waitForJob(ctx context.Context, jobs <-chan Job) Job {
	return <-jobs // blocks forever if nothing arrives
}`,
      right: `func waitForJob(ctx context.Context, jobs <-chan Job) (Job, error) {
	select {
	case j := <-jobs:
		return j, nil
	case <-ctx.Done():
		return Job{}, ctx.Err()
	}
}`,
      explanation: "Taking a `ctx` parameter promises callers you'll stop when it's cancelled. Every blocking wait (channel receive, send, sleep) must also select on `ctx.Done()`.",
    },
    {
      title: 'Using time.Sleep in context-aware code',
      wrong: `for attempt := range 5 {
	if err := try(ctx); err == nil {
		return nil
	}
	time.Sleep(time.Second << attempt)
}`,
      right: `t := time.NewTimer(time.Second << attempt)
select {
case <-t.C:
case <-ctx.Done():
	t.Stop()
	return ctx.Err()
}`,
      explanation: "`time.Sleep` can't be interrupted. A request cancelled during a 16-second backoff keeps its goroutine busy for the full 16 seconds.",
    },
    {
      title: 'Storing a context in a struct',
      wrong: `type Client struct {
	ctx context.Context
	hc  *http.Client
}`,
      right: `func (c *Client) Get(ctx context.Context, id string) (*Item, error)`,
      explanation: "A stored context belongs to whichever request created the struct, so later calls inherit its cancellation and deadline by accident. Pass `ctx` to each method call instead.",
    },
  ],
  bestPractices: [
    "Make `ctx context.Context` the first parameter of any function that does I/O or may block.",
    "Write `ctx, cancel := context.WithTimeout(...)` immediately followed by `defer cancel()`.",
    "In loops and waits, `select` on `ctx.Done()` and return `ctx.Err()` (wrapped with context if helpful).",
    "Use `WithCancelCause`/`context.Cause` when callers need to know why work was cancelled.",
    "Create root contexts only at the top (main, request entry, tests); everything else derives from what it was given.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A child with a later deadline than its parent. What is printed?',
      code: `package main

import (
	"context"
	"fmt"
	"time"
)

func main() {
	parent, cancel1 := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel1()
	child, cancel2 := context.WithTimeout(parent, time.Hour)
	defer cancel2()

	pd, _ := parent.Deadline()
	cd, _ := child.Deadline()
	fmt.Println(cd.Equal(pd))

	<-child.Done()
	fmt.Println(child.Err())
	fmt.Println(parent.Err())
}`,
      answer: `true
context deadline exceeded
context deadline exceeded`,
      explanation: "A child can't outlive its parent: `WithTimeout` keeps the parent's earlier deadline, so the deadlines are equal. When it passes, both are done with `DeadlineExceeded`.",
    },
    {
      kind: 'mcq',
      prompt: 'You cancel a child context. What happens to its parent and siblings?',
      options: [
        'The parent and all siblings are cancelled too',
        'Only the parent is cancelled',
        'Nothing: cancellation only propagates downward to the child’s own descendants',
        'The siblings are cancelled but not the parent',
      ],
      answer: 2,
      explanation: "Cancellation flows from a context to its descendants only. That's what lets a handler give one sub-operation a short timeout without affecting the rest of the request.",
    },
    {
      kind: 'findbug',
      prompt: 'Callers pass a 2-second deadline, yet this function sometimes blocks for minutes. Click the line that ignores the context.',
      code: `func firstResult(ctx context.Context, urls []string) (string, error) {
	results := make(chan string, len(urls))
	for _, u := range urls {
		go func() { results <- fetch(ctx, u) }()
	}
	r := <-results
	return r, nil
}`,
      bugLines: [6],
      explanation: "The receive waits only for a result. If every fetch is slow, it blocks until one finishes. Use `select { case r := <-results: return r, nil; case <-ctx.Done(): return \"\", ctx.Err() }`. (The buffered channel correctly lets the other goroutines finish without leaking.)",
    },
    {
      kind: 'mcq',
      prompt: 'After `cancel(errors.New("quota exceeded"))` on a context from WithCancelCause, what do ctx.Err() and context.Cause(ctx) return?',
      options: [
        'Both return "quota exceeded"',
        'ctx.Err() returns context.Canceled; context.Cause(ctx) returns "quota exceeded"',
        'ctx.Err() returns "quota exceeded"; Cause returns context.Canceled',
        'Both return context.Canceled',
      ],
      answer: 1,
      explanation: "`Err` keeps its documented contract (only `Canceled` or `DeadlineExceeded`) so existing code keeps working; the detailed reason is available through `context.Cause`.",
    },
  ],
  exercises: [
    {
      id: 'l3-context-basics-ex1',
      title: 'Cancellable sleep and retry',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement:",
        "1. `Sleep(ctx, d) error`: wait for `d`, returning `nil`, or return `ctx.Err()` as soon as `ctx` is done. Use `time.NewTimer` and stop it on the early return.\n2. `Retry(ctx, attempts, delay, op) error`: call `op(ctx)` up to `attempts` times, returning `nil` on the first success. Between failures, wait with your `Sleep`; if the wait is interrupted, return the context error immediately. If all attempts fail, return the last error from `op`.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
	"time"
)

// Sleep pauses for d, or returns ctx's error early if ctx is done first.
func Sleep(ctx context.Context, d time.Duration) error {
	// TODO: timer + select
	return nil
}

// Retry calls op up to attempts times, waiting delay between failures.
// It stops early, returning ctx.Err(), if ctx is done.
func Retry(ctx context.Context, attempts int, delay time.Duration, op func(context.Context) error) error {
	// TODO: loop
	return op(ctx)
}

func main() { fmt.Println("see the tests") }`,
      solution: `package main

import (
	"context"
	"fmt"
	"time"
)

// Sleep pauses for d, or returns ctx's error early if ctx is done first.
func Sleep(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Retry calls op up to attempts times, waiting delay between failures.
// It stops early, returning ctx.Err(), if ctx is done.
func Retry(ctx context.Context, attempts int, delay time.Duration, op func(context.Context) error) error {
	var err error
	for i := 0; i < attempts; i++ {
		if err = op(ctx); err == nil {
			return nil
		}
		if i == attempts-1 {
			break
		}
		if serr := Sleep(ctx, delay); serr != nil {
			return serr
		}
	}
	return err
}

func main() { fmt.Println("see the tests") }`,
      hints: [
        "`t := time.NewTimer(d); defer t.Stop()`, then `select` on `t.C` and `ctx.Done()`.",
        "In `Retry`, keep the last `op` error in a variable outside the loop. Don't sleep after the final attempt.",
        "If `Sleep` returns an error, return it straight away; that's the context's `Canceled` or `DeadlineExceeded`.",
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

func TestSleepCompletes(t *testing.T) {
	start := time.Now()
	if err := Sleep(context.Background(), 20*time.Millisecond); err != nil {
		t.Fatalf("Sleep = %v, want nil", err)
	}
	if time.Since(start) < 20*time.Millisecond {
		t.Fatal("Sleep returned too early")
	}
}

func TestSleepCancelled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(20*time.Millisecond, cancel)
	start := time.Now()
	err := Sleep(ctx, 10*time.Second)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("Sleep = %v, want context.Canceled", err)
	}
	if time.Since(start) > 2*time.Second {
		t.Fatal("Sleep did not return promptly after cancel")
	}
}

func TestSleepDeadline(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if err := Sleep(ctx, 10*time.Second); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("Sleep = %v, want context.DeadlineExceeded", err)
	}
}

func TestRetrySucceeds(t *testing.T) {
	calls := 0
	err := Retry(context.Background(), 5, time.Millisecond, func(ctx context.Context) error {
		calls++
		if calls < 3 {
			return errors.New("transient")
		}
		return nil
	})
	if err != nil || calls != 3 {
		t.Fatalf("err=%v calls=%d, want nil and 3", err, calls)
	}
}

func TestRetryExhausted(t *testing.T) {
	calls := 0
	boom := errors.New("boom")
	err := Retry(context.Background(), 3, time.Millisecond, func(ctx context.Context) error { calls++; return boom })
	if !errors.Is(err, boom) || calls != 3 {
		t.Fatalf("err=%v calls=%d, want boom and 3", err, calls)
	}
}

func TestRetryStopsOnCancel(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	calls := 0
	start := time.Now()
	err := Retry(ctx, 100, time.Second, func(ctx context.Context) error { calls++; return errors.New("down") })
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v, want context.DeadlineExceeded", err)
	}
	if calls != 1 || time.Since(start) > 2*time.Second {
		t.Fatalf("calls=%d after %v; want 1 call and a prompt return", calls, time.Since(start))
	}
}`,
      },
      expectedOutputDescription: 'All six Sleep and Retry tests pass.',
    },
  ],
  summary: [
    'context.Context carries cancellation, a deadline and request-scoped values down a call chain.',
    'Derive with WithCancel/WithTimeout/WithDeadline (and *Cause variants); always defer cancel().',
    'Cancelling a context cancels all its descendants, never its parent; a child’s deadline is never later than its parent’s.',
    'Cancellation is cooperative: select on ctx.Done() while waiting and return ctx.Err().',
    'Pass ctx as the first parameter; don’t store it in structs or pass nil.',
  ],
  furtherReading: [
    { title: 'Package context', url: 'https://pkg.go.dev/context', kind: 'package' },
    { title: 'Go blog: Go Concurrency Patterns: Context', url: 'https://go.dev/blog/context', kind: 'blog' },
    { title: 'Go blog: Contexts and structs', url: 'https://go.dev/blog/context-and-structs', kind: 'blog' },
    { title: 'Go blog: Go Concurrency Patterns: Pipelines and cancellation', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
  ],
  glossary: ['context', 'goroutine', 'goroutine-leak', 'select', 'channel'],
  thinking: {
    model:
      'Contexts form a tree that mirrors the call tree: every derived context is a branch, and cutting a branch (cancel, or a deadline firing) cuts everything below it, never above. Cancellation is a **request to stop**, not a kill switch: code stops only where it looks at `ctx.Done()`.',
    questions: [
      'Where does this unit of work start and end, and so where should its context be created?',
      'What is the deadline, and is a parent deadline already tighter?',
      'Who calls `cancel`, and is it deferred on every path?',
      'Where does this code block (I/O, channel, sleep), and does each wait also watch `ctx.Done()`?',
      'When the context ends, what does this function return, and does the caller check it?',
    ],
    approach: [
      'Accept `ctx context.Context` as the first parameter of anything that blocks or calls out.',
      'Derive a child with `WithTimeout` or `WithCancel` only where you add a limit, and `defer cancel()` on the next line.',
      'At every blocking point, `select` on the work and `ctx.Done()`; return `ctx.Err()` (or `context.Cause`) when it fires.',
      'Pass the same ctx (or a child) down to every callee; never swap in `context.Background()` midway.',
      'Test by cancelling early and asserting the function returns promptly with `context.Canceled`.',
    ],
    rulesOfThumb: [
      'Every `WithCancel`, `WithTimeout` or `WithDeadline` is followed by `defer cancel()`; `go vet` flags the leak.',
      'A child can shorten its parent\'s deadline but never extend it.',
      'Contexts flow through parameters, not struct fields; the exception is a type whose whole job is a single request.',
      '`context.Background()` belongs in `main`, tests and top-level setup only.',
    ],
    misconceptions: [
      {
        myth: 'Cancelling a context stops the goroutines using it.',
        reality: 'It only closes the `Done` channel. Goroutines that never check it run to completion, so cancellation must be designed into every blocking wait.',
      },
      {
        myth: 'Calling `cancel` is optional once the work finishes.',
        reality: 'Without it the child stays registered with its parent (and a timeout keeps its timer) until the deadline fires or the parent ends, which leaks memory in long-lived servers.',
      },
    ],
    models: ['one-owner-per-resource', 'run-it-in-your-head', 'what-if-it-fails'],
  },
}
