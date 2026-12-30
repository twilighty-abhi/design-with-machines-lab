import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

export const lesson: Lesson = {
  id: 'l4-pipelines',
  moduleId: 'l4-m16-pipelines',
  title: 'Pipelines of stages',
  minutes: 16,
  objectives: [
    'Write pipeline stages as functions that take an input channel and return an output channel',
    'Compose source, middle and sink stages into a pipeline',
    'Explain why a one-goroutine-per-stage pipeline preserves order and when fanning out a stage breaks it',
    'Reason about pipeline throughput: the slowest stage sets the pace',
  ],
  skills: ['concurrency'],
  intro: md(
    "A **pipeline** is a series of stages connected by channels. Each stage is a goroutine that receives values from upstream, does one thing to them, and sends the results downstream. The first stage (the **source**) only sends; the last (the **sink**) only receives.",
    "Go makes pipelines unusually cheap to write: a stage is just a function with the shape `func(in <-chan A) <-chan B`, so stages compose like ordinary function calls. The stages run concurrently: while the sink handles item 1, the middle stage works on item 2 and the source reads item 3. That overlap is the point: it lets I/O-heavy steps (read, decode, fetch, write) proceed in parallel without any explicit threading code.",
  ),
  analogy: md(
    "A car assembly line. Each station does one job (frame, engine, paint) and passes the car to the next on a conveyor. Every station works on a different car at the same time. The line can't move faster than its slowest station; adding a second paint booth (fanning out one stage) speeds it up but means cars may leave in a different order.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'pipeline' } },
    caption: md(
      "**Conceptual simulation** (not real execution). `gen` sends 1 to 4, `sq` squares them, and main prints. Watch the goroutine lanes: all three stages are active at once, each blocked on its neighbor at different moments. Because the channels are unbuffered, the stages move in lock-step. When `gen` runs out it closes its channel; `sq`'s range loop then ends and it closes **its** output, which ends main's loop. Shutdown ripples down the pipeline, one close per stage.",
    ),
  },
  internals: md(
    "### The stage contract",
    "Every stage follows the same rules, and the pipeline is correct if every stage does:",
    "1. It **creates** its output channel and returns it as `<-chan T`.\n2. It runs in its **own goroutine** and returns immediately.\n3. It **closes its output** when it has sent everything (`defer close(out)`), and never closes its input.\n4. It **ranges over its input** until upstream closes it.",
    "With these rules, closing the source causes an orderly cascade of closes all the way to the sink.",
    "### Ordering",
    "Channels are FIFO queues: the **spec** says that if one goroutine sends values on a channel and a second receives them, the values are received in the order sent. A stage with one goroutine handles values in the order received. So a linear pipeline with one goroutine per stage **preserves order** end to end. If you fan out a stage (several goroutines on one input, merged afterwards) for parallelism, you lose ordering unless you reorder downstream.",
    "### Throughput and buffers",
    "In steady state a pipeline completes one item per *slowest-stage time*; latency for one item is the sum of all stages. Small buffers between stages absorb **bursts** (one item that's slow to process doesn't immediately stall upstream), but they don't raise steady-state throughput: if a stage is consistently slower than its producer, any buffer eventually fills. To speed up a bottleneck stage, fan it out.",
    "### When not to pipeline",
    "Each hop is a channel operation and possibly a goroutine switch. For cheap CPU work on in-memory data (adding numbers, upper-casing strings), a plain `for` loop is far faster than a pipeline. Pipelines pay off when stages block on I/O or are expensive enough to run on different cores.",
  ),
  deepDive: md(
    "### Bounded parallelism inside a stage",
    "To parallelize one slow stage, fan it out with N copies reading the same input, then merge:",
    fence(`func parallel[In, Out any](n int, in <-chan In, f func(In) Out) <-chan Out {
	outs := make([]<-chan Out, n)
	for i := range n {
		outs[i] = mapStage(in, f) // n workers share in
	}
	return merge(outs...) // order across workers is lost
}`),
    "The Go blog's \"Pipelines and cancellation\" article builds an MD5-of-a-directory tool exactly this way: walk files (source), hash with a bounded number of digesters (fanned-out stage), collect (sink).",
    "### Iterators vs channel pipelines",
    "Since Go 1.23, `iter.Seq` lets you chain lazy transformations in a single goroutine. Iterator chains have no concurrency and no channel overhead; channel pipelines have concurrency and need closing discipline. If you don't need stages to run at the same time, prefer iterators.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strings"
)

// Source stage: emits values, then closes.
func gen[T any](values ...T) <-chan T {
	out := make(chan T)
	go func() {
		defer close(out)
		for _, v := range values {
			out <- v
		}
	}()
	return out
}

// Middle stage: transforms each value.
func mapStage[In, Out any](in <-chan In, f func(In) Out) <-chan Out {
	out := make(chan Out)
	go func() {
		defer close(out)
		for v := range in {
			out <- f(v)
		}
	}()
	return out
}

// Middle stage: drops values that fail keep.
func filter[T any](in <-chan T, keep func(T) bool) <-chan T {
	out := make(chan T)
	go func() {
		defer close(out)
		for v := range in {
			if keep(v) {
				out <- v
			}
		}
	}()
	return out
}

// Sink: consumes everything, runs in the caller's goroutine.
func sum(in <-chan int) int {
	total := 0
	for v := range in {
		total += v
	}
	return total
}

func main() {
	even := func(n int) bool { return n%2 == 0 }
	square := func(n int) int { return n * n }
	fmt.Println(sum(mapStage(filter(gen(1, 2, 3, 4, 5, 6, 7, 8, 9, 10), even), square)))

	words := gen("go", "", "chan", "select", "")
	nonEmpty := filter(words, func(s string) bool { return s != "" })
	upper := mapStage(nonEmpty, strings.ToUpper)
	for w := range upper { // one goroutine per stage: order is preserved
		fmt.Println(w)
	}
}`,
    expectedOutput: `220
GO
CHAN
SELECT`,
  },
  walkthrough: [
    { lines: [8, 18], text: "The **source**. It's generic, so it can emit any type. It follows the stage contract: create the output, start a goroutine, `defer close(out)`, return at once." },
    { lines: [20, 30], text: "A generic **map** stage. Input type `In`, output type `Out`, and a function between them. One goroutine, so values leave in the order they arrived." },
    { lines: [32, 44], text: "A **filter** stage only forwards values for which `keep` returns true. It never closes `in`; it closes only its own `out`." },
    { lines: [46, 53], text: "The **sink** runs in the caller's goroutine and drives the whole pipeline: nothing moves until it receives." },
    { lines: [56, 58], text: "Stages compose like function calls, read inside-out: numbers 1 to 10, keep evens, square, sum. 4 + 16 + 36 + 64 + 100 = 220. Four goroutines ran concurrently; when `gen` closed, each stage closed its output in turn." },
    { lines: [60, 65], text: "The same stages with strings. Naming the intermediate channels reads top to bottom. Because each stage has one goroutine, the output keeps the input order: GO, CHAN, SELECT." },
  ],
  mistakes: [
    {
      title: 'Doing the work before returning the channel',
      wrong: `func double(in <-chan int) <-chan int {
	out := make(chan int)
	for v := range in {
		out <- v * 2 // no receiver yet: blocks forever
	}
	close(out)
	return out
}`,
      right: `func double(in <-chan int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for v := range in {
			out <- v * 2
		}
	}()
	return out
}`,
      explanation: md(
        "The caller can't receive from `out` until `double` returns it, and `double` can't return until its first send completes. If nothing else is runnable:",
        fence(`fatal error: all goroutines are asleep - deadlock!`, 'text'),
        "A stage must start a goroutine and return its channel immediately.",
      ),
    },
    {
      title: 'A stage that forgets to close its output',
      wrong: `go func() {
	for v := range in {
		out <- v * 2
	}
	// missing close(out)
}()`,
      right: `go func() {
	defer close(out)
	for v := range in {
		out <- v * 2
	}
}()`,
      explanation: "Upstream finishes and closes, but this stage's consumer never learns that the stream ended. Every stage downstream waits forever: a deadlock if they're all that's left, a leak of every downstream goroutine otherwise.",
    },
    {
      title: 'Pipelining trivial work',
      wrong: `// four goroutines and three channel hops per number
total := sum(mapStage(filter(gen(nums...), even), square))`,
      right: `total := 0
for _, n := range nums {
	if n%2 == 0 {
		total += n * n
	}
}`,
      explanation: "For cheap in-memory work, channel hand-offs cost far more than the work itself, so the pipeline is many times slower than a loop. (The example uses tiny stages only to teach the shape.) Use pipelines when stages block on I/O or do substantial work.",
    },
  ],
  bestPractices: [
    "Give every stage the shape `func(in <-chan A, ...) <-chan B`: create, start a goroutine, `defer close(out)`, return.",
    "A stage closes only its own output, never its input.",
    "Keep stages single-purpose; write generic stages (`mapStage`, `filter`) once and reuse them.",
    "Find the slowest stage before tuning: fan that one out, and use small buffers only to absorb bursts.",
    "Plan for early exit from the start; the next lesson shows why an abandoned pipeline leaks every stage.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Each stage is one goroutine. What does this print?',
      code: `package main

import "fmt"

func gen(nums ...int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for _, n := range nums {
			out <- n
		}
	}()
	return out
}

func addTen(in <-chan int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for n := range in {
			out <- n + 10
		}
	}()
	return out
}

func main() {
	for v := range addTen(addTen(gen(3, 1, 2))) {
		fmt.Print(v, " ")
	}
	fmt.Println()
}`,
      answer: '23 21 22',
      explanation: "Each value passes through two `addTen` stages (+20). A linear pipeline with one goroutine per stage keeps FIFO order, so the output follows the input order 3, 1, 2.",
    },
    {
      kind: 'mcq',
      prompt: 'Stage A takes 1 ms per item, stage B 5 ms, stage C 2 ms. Roughly how many items per second does the pipeline A → B → C finish in steady state?',
      options: ['About 1000', 'About 200', 'About 125 (1 / 8 ms)', 'It depends only on the channel buffer sizes'],
      answer: 1,
      explanation: "Stages overlap, so throughput is set by the slowest stage: one item per 5 ms = 200/s. Latency for a single item is the sum (8 ms). Buffers absorb bursts but don't change steady-state throughput.",
    },
    {
      kind: 'findbug',
      prompt: 'This stage deadlocks as soon as it is used. Click the line that causes it.',
      code: `func trim(in <-chan string) <-chan string {
	out := make(chan string)
	defer close(out)
	for s := range in {
		out <- strings.TrimSpace(s)
	}
	return out
}`,
      bugLines: [4, 5],
      explanation: "The loop runs in the caller's goroutine before `out` is returned, so the first send on the unbuffered `out` has no receiver and blocks forever. Move the loop (and the close) into `go func() { ... }()`.",
    },
    {
      kind: 'mcq',
      prompt: 'You fan out the slowest stage to 4 goroutines and merge their outputs. What changes?',
      options: [
        'Nothing; channels keep global order',
        'Throughput of that stage can rise up to about 4x, but output order across items is no longer guaranteed',
        'The pipeline deadlocks unless all channels are buffered',
        'Every item is processed 4 times',
      ],
      answer: 1,
      explanation: "Four workers share the input, so items are processed in parallel and finish in timing order. Each item still goes to exactly one worker.",
    },
  ],
  exercises: [
    {
      id: 'l4-pipelines-ex1',
      title: 'Generic Map and Filter stages',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Write two reusable pipeline stages:",
        "- `Map[In, Out any](in <-chan In, f func(In) Out) <-chan Out`\n- `Filter[T any](in <-chan T, keep func(T) bool) <-chan T`",
        "Both must follow the stage contract: return immediately, process in their own goroutine, preserve order, and close their output when the input is closed. The test composes them and checks the values, the order and the close.",
      ),
      starter: `package main

import "fmt"

// Map sends f(v) for every v from in, in order, then closes its output.
func Map[In, Out any](in <-chan In, f func(In) Out) <-chan Out {
	// TODO
	return nil
}

// Filter forwards the values from in for which keep returns true, then closes its output.
func Filter[T any](in <-chan T, keep func(T) bool) <-chan T {
	// TODO
	return nil
}

func main() {
	nums := make(chan int, 5)
	for i := 1; i <= 5; i++ {
		nums <- i
	}
	close(nums)
	odd := func(n int) bool { return n%2 == 1 }
	label := func(n int) string { return fmt.Sprint("#", n) }
	for s := range Map(Filter(nums, odd), label) {
		fmt.Println(s)
	}
}`,
      solution: `package main

import "fmt"

// Map sends f(v) for every v from in, in order, then closes its output.
func Map[In, Out any](in <-chan In, f func(In) Out) <-chan Out {
	out := make(chan Out)
	go func() {
		defer close(out)
		for v := range in {
			out <- f(v)
		}
	}()
	return out
}

// Filter forwards the values from in for which keep returns true, then closes its output.
func Filter[T any](in <-chan T, keep func(T) bool) <-chan T {
	out := make(chan T)
	go func() {
		defer close(out)
		for v := range in {
			if keep(v) {
				out <- v
			}
		}
	}()
	return out
}

func main() {
	nums := make(chan int, 5)
	for i := 1; i <= 5; i++ {
		nums <- i
	}
	close(nums)
	odd := func(n int) bool { return n%2 == 1 }
	label := func(n int) string { return fmt.Sprint("#", n) }
	for s := range Map(Filter(nums, odd), label) {
		fmt.Println(s)
	}
}`,
      hints: [
        "Each stage: `out := make(chan T)`, `go func() { ... }()`, `return out`.",
        "Inside the goroutine: `defer close(out)` then `for v := range in { ... }`.",
        "`Map` sends `f(v)`; `Filter` sends `v` only when `keep(v)` is true.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"strconv"
	"testing"
	"time"
)

func source(vals ...int) <-chan int {
	ch := make(chan int)
	go func() {
		defer close(ch)
		for _, v := range vals {
			ch <- v
		}
	}()
	return ch
}

func drain[T any](t *testing.T, ch <-chan T) []T {
	t.Helper()
	if ch == nil {
		t.Fatal("stage returned a nil channel")
	}
	var got []T
	timeout := time.After(2 * time.Second)
	for {
		select {
		case v, ok := <-ch:
			if !ok {
				return got
			}
			got = append(got, v)
		case <-timeout:
			t.Fatalf("output not closed within 2s (got %v)", got)
		}
	}
}

func TestPipeline(t *testing.T) {
	big := func(n int) bool { return n >= 10 }
	got := drain(t, Map(Filter(source(4, 12, 7, 30, 10, 1), big), strconv.Itoa))
	if want := []string{"12", "30", "10"}; !slices.Equal(got, want) {
		t.Fatalf("pipeline yielded %v, want %v (in input order)", got, want)
	}
}

func TestEmptyInput(t *testing.T) {
	if got := drain(t, Map(source(), func(n int) int { return n })); len(got) != 0 {
		t.Fatalf("Map on empty input yielded %v", got)
	}
	if got := drain(t, Filter(source(), func(int) bool { return true })); len(got) != 0 {
		t.Fatalf("Filter on empty input yielded %v", got)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: 12, 30, 10 in input order, and empty inputs produce closed, empty outputs.',
    },
  ],
  summary: [
    'A pipeline is stages connected by channels; each stage is a goroutine that receives, transforms and sends.',
    'Stage contract: create the output, run in a goroutine, `defer close(out)`, never close the input, return immediately.',
    'Closing the source cascades: each stage closes its output when its input ends.',
    'One goroutine per stage preserves order; fanning out a stage trades order for throughput.',
    'Throughput is set by the slowest stage; pipelines pay off for I/O-bound or heavy stages, not trivial ones.',
  ],
  furtherReading: [
    { title: 'Go Concurrency Patterns: Pipelines and cancellation', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
    { title: 'Go by Example: Channel Directions', url: 'https://gobyexample.com/channel-directions', kind: 'tutorial' },
    { title: 'Language spec: Channel types (FIFO queue semantics)', url: 'https://go.dev/ref/spec#Channel_types', kind: 'spec' },
  ],
  glossary: ['pipeline-pattern', 'channel', 'channel-direction', 'fan-out-fan-in', 'sd-backpressure'],
  thinking: {
    model: 'A pipeline is an assembly line: each stage is a goroutine that takes from the conveyor before it, puts on the conveyor after it, and closes its own output when its input runs dry. The line moves only as fast as its slowest station.',
    questions: [
      'What does each stage take in and hand out, and does it own and close its output?',
      'Which stage is slowest, since that sets the throughput?',
      'Is the per-item work big enough to pay for a channel hand-off per stage?',
      'Would fanning out a stage break an order the later stages rely on?',
    ],
    approach: [
      'Write each stage as `func(in <-chan A) <-chan B` that starts a goroutine and returns at once.',
      'Inside the goroutine: `defer close(out)`, range over in, send results.',
      'Compose source, middle stages and sink, then measure time per stage.',
      'Speed up only the slowest stage (fan it out or batch it) and recheck any order requirement.',
    ],
    rulesOfThumb: [
      'A stage must return its channel immediately; doing the work before returning serializes the whole line.',
      'For tiny per-item work a plain loop beats a pipeline; the hand-offs cost more than the work.',
      'Unbuffered or small-buffered links give natural backpressure, which is usually what you want.',
    ],
    misconceptions: [
      {
        myth: 'More stages or bigger buffers make the whole pipeline faster.',
        reality: 'Throughput is capped by the slowest stage; buffers smooth jitter but do not raise that cap.',
      },
    ],
    models: ['find-the-bottleneck', 'everything-is-a-queue'],
  },
}
