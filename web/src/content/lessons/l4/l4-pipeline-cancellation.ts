import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

export const lesson: Lesson = {
  id: 'l4-pipeline-cancellation',
  moduleId: 'l4-m16-pipelines',
  title: 'Stopping a pipeline early',
  minutes: 12,
  objectives: [
    'Explain why a consumer that stops early leaks every upstream stage',
    'Make every blocking send in a stage also watch a cancellation signal',
    'Cancel a pipeline with a done channel or a `context.Context`',
    'Check for leaks by comparing goroutine counts before and after',
  ],
  skills: ['concurrency'],
  intro: md(
    "The pipelines from the previous lesson have a hidden assumption: the sink reads **everything**. Real consumers stop early. A search returns after the first match, a request is cancelled by the user, an error makes the rest of the work pointless. When the sink stops receiving, the stage before it blocks on its next send forever, the stage before *that* blocks too, and so on up to the source.",
    "Those blocked goroutines are never collected: they leak, along with their stacks and everything they reference. A server that leaks two goroutines per request runs out of memory eventually. The fix is a cancellation signal that every stage watches while it waits to send, so that \"stop\" reaches all of them.",
  ),
  analogy: md(
    "An assembly line where the shipping dock closes early. Each station finishes its current car and then waits, holding it, for the next station to take it. Nobody ever does. Every worker stands there forever holding a car. Cancellation is the PA announcement \"line is closing\": anyone waiting to hand something off hears it, drops it, and goes home.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'pipeline-cancel' } },
    caption: md(
      "**Conceptual simulation.** main takes only the first value from `gen → sq`, then moves on to other work. Without the fix, step to the end: `sq` is stuck on `out <- n * n` and `gen` on `out <- n`, both blocked on a send nobody will receive, and they only stop because the program exits (in a server they would stay forever). Tick **done channel**: every send becomes a `select` that also waits on `<-done`, so main's single `close(done)` lets both stages return and run their deferred `close(out)` while main is still running.",
    ),
  },
  internals: md(
    "### Why the runtime can't save you",
    "A goroutine blocked on a channel send is not garbage: the channel is still referenced by the goroutine itself. The runtime's deadlock detector fires only when **every** goroutine is blocked, so in any program with other live goroutines (a server, a test runner) a leaked stage produces no error at all. (Go 1.27 makes the `goroutineleak` profile generally available; it can find many such leaks after the fact, and module 30 covers it.)",
    "### The rule",
    "Every blocking operation in a stage must have a way out. In practice that means each send becomes a select:",
    fence(`select {
case out <- v:
case <-ctx.Done(): // or <-done
	return // deferred close(out) still runs
}`),
    "Receiving with `for v := range in` is fine as long as the upstream stage also watches the signal: upstream returns, closes its output, and this stage's range loop ends.",
    "### Done channel vs context",
    "The classic signal is a `done chan struct{}` closed by the consumer: closing broadcasts to every receiver at once (module 10). `context.Context` packages the same idea, `ctx.Done()` is a channel that is closed on cancel, and adds deadlines, a reason (`ctx.Err()`, `context.Cause`), and a convention for passing it through every function in a request. New code should take `ctx context.Context` as the first parameter of each stage.",
    "### Who cancels",
    "The consumer, since it's the one that knows it's done. Write `ctx, cancel := context.WithCancel(parent)` and `defer cancel()` where the pipeline is built, so it is cancelled on every return path, including errors and panics.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"fmt"
	"runtime"
	"time"
)

// Leaky stages: they have no way to learn that the consumer left.
func leakyCount() <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for i := 1; ; i++ {
			out <- i // blocks forever once nobody receives
		}
	}()
	return out
}

func leakySquare(in <-chan int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for n := range in {
			out <- n * n
		}
	}()
	return out
}

// Cancellable stages: every send also watches ctx.Done().
func count(ctx context.Context) <-chan int {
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

func square(ctx context.Context, in <-chan int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for n := range in {
			select {
			case out <- n * n:
			case <-ctx.Done():
				return
			}
		}
	}()
	return out
}

// extra reports how many goroutines are running beyond base,
// after giving finished goroutines a moment to exit.
func extra(base int) int {
	for range 50 {
		if runtime.NumGoroutine() == base {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	return runtime.NumGoroutine() - base
}

func main() {
	base := runtime.NumGoroutine()

	leaky := leakySquare(leakyCount())
	for range 3 {
		fmt.Print(<-leaky, " ")
	}
	fmt.Println("| leaked goroutines:", extra(base))

	base = runtime.NumGoroutine()
	ctx, cancel := context.WithCancel(context.Background())
	squares := square(ctx, count(ctx))
	for range 3 {
		fmt.Print(<-squares, " ")
	}
	cancel() // tell every stage to stop
	fmt.Println("| leaked goroutines:", extra(base))
}`,
    expectedOutput: `1 4 9 | leaked goroutines: 2
1 4 9 | leaked goroutines: 0`,
  },
  walkthrough: [
    { lines: [10, 31], text: "The leaky stages from the previous lesson. `leakyCount` is infinite, which makes the problem obvious, but a finite source leaks the same way if the consumer stops before the end." },
    { lines: [33, 47], text: "`count` wraps its send in a select. If the consumer is receiving, the send proceeds; if the context is cancelled, the goroutine returns and its deferred `close(out)` runs." },
    { lines: [49, 62], text: "`square` does the same for its send. Its `range in` needs no select: when `count` returns and closes its output, the loop ends on its own." },
    { lines: [64, 74], text: "`extra` polls `runtime.NumGoroutine()` for up to half a second, so goroutines that are exiting get a moment to finish before we count." },
    { lines: [79, 83], text: "Take three squares and walk away. `leakySquare` is now stuck sending 16, and `leakyCount` is stuck sending 5 to it. Neither can ever exit: 2 leaked goroutines, on every run." },
    { lines: [85, 92], text: "The same consumption with cancellable stages. `cancel()` closes `ctx.Done()`; both stages are blocked in a select that includes it, so both return. Back to the baseline: 0 leaked." },
  ],
  mistakes: [
    {
      title: 'Watching the signal only between items',
      wrong: `for n := range in {
	if ctx.Err() != nil {
		return
	}
	out <- n * n // can still block forever here
}`,
      right: `for n := range in {
	select {
	case out <- n * n:
	case <-ctx.Done():
		return
	}
}`,
      explanation: "The check runs before the send, but the goroutine spends its time *inside* the send. If cancellation happens while it is blocked there, nothing wakes it. The signal must be a case in the same select as the blocking operation.",
    },
    {
      title: 'Cancelling without defer',
      wrong: `ctx, cancel := context.WithCancel(parent)
results := square(ctx, count(ctx))
v, err := firstMatch(results)
if err != nil {
	return err // cancel never called: stages leak
}
cancel()`,
      right: `ctx, cancel := context.WithCancel(parent)
defer cancel()
results := square(ctx, count(ctx))`,
      explanation: "Every early return skips the cancel. `go vet`'s lostcancel check flags this exact code (`the cancel function is not used on all paths (possible context leak)`), but it is a static heuristic that only sees paths inside one function. `defer cancel()` right after creating the context covers every path, and calling cancel twice is harmless.",
    },
    {
      title: 'Draining instead of cancelling',
      wrong: `for v := range results {
	if v > 100 {
		found = v
		break
	}
}
for range results {
	// drain so upstream can finish
}`,
      right: `ctx, cancel := context.WithCancel(parent)
defer cancel()
for v := range square(ctx, count(ctx)) {
	if v > 100 {
		return v // deferred cancel stops the stages
	}
}`,
      explanation: "Draining does free the stages, but only after they've done all the remaining work, which may be huge or (for an infinite source) never end. Cancellation stops the work itself.",
    },
  ],
  bestPractices: [
    "Give every stage a `ctx context.Context` first parameter and select on `ctx.Done()` at every blocking send.",
    "Create the context where the pipeline is built and `defer cancel()` immediately.",
    "Let stages return on cancellation and rely on `defer close(out)` for the cascade.",
    "In tests, compare `runtime.NumGoroutine()` before and after (with a short settle time) to catch leaks.",
    "Pass `ctx` into blocking work inside a stage (HTTP, database) so in-flight operations stop too, not just the hand-offs.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A server leaks two blocked pipeline goroutines per request. What does the Go runtime report?',
      options: [
        '`fatal error: all goroutines are asleep - deadlock!` on the first request',
        'A panic in the leaked goroutine',
        'Nothing: other goroutines are alive, so memory just grows',
        'A `go vet` warning at build time',
      ],
      answer: 2,
      explanation: "The deadlock detector only fires when every goroutine is blocked. In a server, plenty are running, so leaked goroutines are silent until memory or goroutine counts become a problem.",
    },
    {
      kind: 'findbug',
      prompt: 'After `cancel()`, this stage can still leak. Click the line where it gets stuck.',
      code: `func double(ctx context.Context, in <-chan int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for v := range in {
			if ctx.Err() != nil {
				return
			}
			out <- v * 2
		}
	}()
	return out
}`,
      bugLines: [9],
      explanation: "The goroutine can be blocked inside `out <- v * 2` when the consumer leaves; the `ctx.Err()` check never runs again. Make the send a select with `case <-ctx.Done(): return`.",
    },
    {
      kind: 'predict',
      prompt: 'The consumer stops after the first value and cancels. What does this print?',
      code: `package main

import (
	"context"
	"fmt"
)

func numbers(ctx context.Context) <-chan int {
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

func main() {
	ctx, cancel := context.WithCancel(context.Background())
	ch := numbers(ctx)
	fmt.Println(<-ch)
	cancel()
	for range ch {
		// discard anything that slips through
	}
	fmt.Println("closed:", ctx.Err())
}`,
      answer: `1
closed: context canceled`,
      explanation: "After `cancel()`, the generator's select has two ready cases whenever main is receiving: the send and `ctx.Done()`. Select picks randomly, so a few more values may slip through, but each pass has an even chance of taking Done, so it soon returns and closes the channel, which ends the range. `ctx.Err()` reports `context canceled`. The lesson: cancellation is prompt, not instantaneous; consumers must not assume that no more values arrive after cancel.",
    },
  ],
  exercises: [
    {
      id: 'l4-pipeline-cancellation-ex1',
      title: 'Make the stages cancellable',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Naturals(ctx)` emits 1, 2, 3, ... forever, and `Multiply(ctx, in, k)` multiplies each value by `k`. Both take a context but ignore it, so a consumer that takes a few values and cancels leaves both goroutines blocked forever.",
        "Fix both stages so that after `cancel()` they return and close their outputs. The test takes five values, cancels, and checks that the goroutine count returns to where it started.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
)

// Naturals emits 1, 2, 3, ... until ctx is cancelled.
func Naturals(ctx context.Context) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for i := 1; ; i++ {
			out <- i
		}
	}()
	return out
}

// Multiply emits v*k for every v from in until in is closed or ctx is cancelled.
func Multiply(ctx context.Context, in <-chan int, k int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for v := range in {
			out <- v * k
		}
	}()
	return out
}

func main() {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ch := Multiply(ctx, Naturals(ctx), 3)
	for range 4 {
		fmt.Println(<-ch)
	}
}`,
      solution: `package main

import (
	"context"
	"fmt"
)

// Naturals emits 1, 2, 3, ... until ctx is cancelled.
func Naturals(ctx context.Context) <-chan int {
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

// Multiply emits v*k for every v from in until in is closed or ctx is cancelled.
func Multiply(ctx context.Context, in <-chan int, k int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for v := range in {
			select {
			case out <- v * k:
			case <-ctx.Done():
				return
			}
		}
	}()
	return out
}

func main() {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ch := Multiply(ctx, Naturals(ctx), 3)
	for range 4 {
		fmt.Println(<-ch)
	}
}`,
      hints: [
        "Where does each stage spend its time once the consumer has stopped? On its send.",
        "Turn each send into a `select` with a second case, `<-ctx.Done()`.",
        "In the Done case just `return`; the deferred `close(out)` finishes the job.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"context"
	"runtime"
	"slices"
	"testing"
	"time"
)

func TestCancelStopsStages(t *testing.T) {
	before := runtime.NumGoroutine()
	ctx, cancel := context.WithCancel(context.Background())
	ch := Multiply(ctx, Naturals(ctx), 3)
	var got []int
	for range 5 {
		got = append(got, <-ch)
	}
	cancel()
	if want := []int{3, 6, 9, 12, 15}; !slices.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	deadline := time.Now().Add(2 * time.Second)
	for runtime.NumGoroutine() > before && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if n := runtime.NumGoroutine(); n > before {
		t.Fatalf("%d goroutines still running after cancel (started with %d): the stages leaked", n, before)
	}
}

func TestMultiplyClosesWithInput(t *testing.T) {
	in := make(chan int, 2)
	in <- 1
	in <- 2
	close(in)
	var got []int
	for v := range Multiply(context.Background(), in, 10) {
		got = append(got, v)
	}
	if !slices.Equal(got, []int{10, 20}) {
		t.Fatalf("Multiply on a closed input yielded %v, want [10 20]", got)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: correct values, and no goroutines left after cancel.',
    },
  ],
  summary: [
    'If the consumer stops early, every upstream stage blocks on its next send and leaks.',
    'The runtime reports nothing while other goroutines are alive; leaks are silent.',
    'Every blocking send in a stage needs a `case <-ctx.Done(): return` (or a done channel) in the same select.',
    'The consumer cancels; `defer cancel()` right after creating the context covers every return path.',
    'Check with `runtime.NumGoroutine()` before and after, and see module 30 for the Go 1.27 goroutineleak profile.',
  ],
  furtherReading: [
    { title: 'Go Concurrency Patterns: Pipelines and cancellation', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
    { title: 'Go Concurrency Patterns: Context', url: 'https://go.dev/blog/context', kind: 'blog' },
    { title: 'Package context', url: 'https://pkg.go.dev/context', kind: 'package' },
  ],
  glossary: ['pipeline-pattern', 'goroutine-leak', 'close-channel', 'select', 'context', 'goroutineleak-profile'],
  thinking: {
    model: "Every upstream stage sits on a send until someone downstream receives. If the consumer walks away, the whole chain behind it freezes for good unless every send also listens for 'stop'.",
    questions: [
      'Can the consumer stop before the source runs out (an error, a limit, a timeout)?',
      'Does every blocking send in every stage also select on done or `ctx.Done()`?',
      'Who triggers cancellation, and is it deferred so it runs on every exit path?',
      'How will I prove the goroutines actually exited?',
    ],
    approach: [
      'Thread a ctx (or done channel) into every stage.',
      'Replace each bare `out <- v` with a select on `out <- v` and `<-ctx.Done()`.',
      'In the consumer, `defer cancel()` right after creating the context.',
      'Test by stopping early and comparing goroutine counts before and after.',
    ],
    rulesOfThumb: [
      'Checking for cancellation only between items is not enough; the goroutine is stuck on the send.',
      'Draining the remaining input to unblock producers wastes work; cancel instead.',
      'One stage without a way out leaks everything upstream of it.',
    ],
    misconceptions: [
      {
        myth: 'A goroutine stuck on a send is cleaned up once nothing references its channel.',
        reality: 'The runtime never kills blocked goroutines; they stay, with everything they reference, until the process exits.',
      },
    ],
    models: ['what-if-it-fails', 'one-owner-per-resource'],
  },
}
