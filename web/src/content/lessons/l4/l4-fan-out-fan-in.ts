import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

export const lesson: Lesson = {
  id: 'l4-fan-out-fan-in',
  moduleId: 'l4-m15-fan-in-fan-out',
  title: 'Fan-out and fan-in',
  minutes: 14,
  objectives: [
    'Fan out: let several goroutines receive from one channel to spread work',
    'Fan in: merge several channels into one with a forwarding goroutine per input',
    'Close a merged channel exactly once with a WaitGroup',
    'Account for the loss of ordering, and avoid head-of-line blocking in merges',
  ],
  skills: ['concurrency'],
  intro: md(
    "Two words describe how data moves between goroutines. **Fan-out** is one channel, many receivers: several workers read from the same input so a slow step runs in parallel. **Fan-in** is many channels, one receiver: several producers' outputs are merged into a single stream so the consumer has one thing to range over.",
    "A worker pool is fan-out and fan-in with a shared results channel. This lesson pulls the two halves apart into reusable pieces, in particular a `merge` function that combines any number of channels. Writing `merge` correctly is a small exercise in everything so far: one goroutine per input, a WaitGroup, and a single close at the right moment.",
  ),
  analogy: md(
    "Fan-out is a supermarket with one queue feeding several checkouts: whichever cashier is free calls the next customer. Fan-in is several roads merging into one highway: cars from every road end up in one lane, in whatever order they reach the merge point, and the highway \"ends\" only when every road has stopped sending cars.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'fan-in', workers: 3 } },
    caption: md(
      "**Conceptual simulation** (not real execution). Each producer sends two values at its own speed and closes its own channel. `merge` starts one forwarding goroutine per input; they all send into the single `out` channel, so values appear in the order they happen to arrive, not producer by producer. One extra goroutine waits for every forwarder and only then closes `out`, which ends main's range loop. Change the number of producers and watch the interleaving change.",
    ),
  },
  internals: md(
    "### Fan-out",
    "Several goroutines calling `range in` on the same channel is safe: the **spec** guarantees each value sent is received by exactly one receiver. Nothing guarantees which receiver, or that work is evenly split. When the input is closed, every worker's loop ends.",
    "### Fan-in: the merge function",
    fence(`func merge[T any](inputs ...<-chan T) <-chan T {
	out := make(chan T)
	var wg sync.WaitGroup
	for _, in := range inputs {
		wg.Go(func() { // one forwarder per input
			for v := range in {
				out <- v
			}
		})
	}
	go func() { wg.Wait(); close(out) }() // single close after all forwarders
	return out
}`),
    "- **One goroutine per input** is what makes it a real merge: a slow or idle input never stops values from the others flowing.\n- **The WaitGroup** tracks forwarders, and the closer goroutine is the only place `out` is closed. Closing in a forwarder would panic the others with `send on closed channel`.\n- Since Go 1.22 each loop iteration has its own `in` variable, so capturing it in the closure is correct. In modules declaring an older `go` version, all closures would share one variable and forward the last input several times.",
    "### Ordering",
    "Fan-in **loses ordering** by design. Values from one input keep their relative order (a forwarder sends them one by one), but values from different inputs interleave by timing. If order matters, carry a sequence number and reorder, or sort the final result.",
    "### Cost",
    "Each forwarded value is an extra channel hand-off, typically tens to a few hundred nanoseconds (gc implementation detail; measure on your hardware). That is negligible for I/O work but can dominate if each item is a tiny computation; then batch items or reduce stages.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
	"sync"
)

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

// square is one worker: it reads from a shared input and owns its output.
func square(in <-chan int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for n := range in {
			out <- n * n
		}
	}()
	return out
}

// merge fans in: one forwarding goroutine per input, one shared output.
func merge[T any](inputs ...<-chan T) <-chan T {
	out := make(chan T)
	var wg sync.WaitGroup
	for _, in := range inputs {
		wg.Go(func() {
			for v := range in {
				out <- v
			}
		})
	}
	go func() {
		wg.Wait()  // every forwarder is done...
		close(out) // ...so out can be closed exactly once
	}()
	return out
}

func main() {
	in := gen(1, 2, 3, 4, 5, 6)

	// Fan out: three workers compete for values from the same channel.
	w1, w2, w3 := square(in), square(in), square(in)

	// Fan in: merge their outputs into one stream.
	var got []int
	for v := range merge(w1, w2, w3) {
		got = append(got, v)
	}

	fmt.Println("received", len(got), "values")
	slices.Sort(got) // arrival order varies from run to run
	fmt.Println(got)
}`,
    expectedOutput: `received 6 values
[1 4 9 16 25 36]`,
  },
  walkthrough: [
    { lines: [9, 18], text: "`gen` is a generator stage: it sends the numbers and closes its output." },
    { lines: [20, 30], text: "`square` is a worker that owns its output channel and closes it when its input is exhausted. Calling it three times on the same `in` creates three competing workers." },
    { lines: [32, 48], text: "`merge` starts one forwarder per input; each copies values into `out`. The closer goroutine waits for all forwarders, then closes `out` once. It is generic, so it merges channels of any element type." },
    { lines: [51, 54], text: "**Fan-out.** All three workers range over `in`. Each number is received by exactly one of them; which one depends on scheduling." },
    { lines: [56, 60], text: "**Fan-in.** main sees a single channel and ranges until it is closed, which happens only after all three workers, and therefore all three forwarders, are done." },
    { lines: [62, 64], text: "All six squares always arrive, but in an order that changes between runs. Sorting before printing makes the output deterministic; in a real program you'd reorder by an index or not care about order." },
  ],
  mistakes: [
    {
      title: 'Closing the output in every forwarder',
      wrong: `for _, in := range inputs {
	go func() {
		for v := range in {
			out <- v
		}
		close(out) // first forwarder to finish closes it
	}()
}`,
      right: `for _, in := range inputs {
	wg.Go(func() {
		for v := range in {
			out <- v
		}
	})
}
go func() {
	wg.Wait()
	close(out)
}()`,
      explanation: md(
        "The first input to finish closes `out` while the other forwarders are still sending, and they crash:",
        fence(`panic: send on closed channel`, 'text'),
        "A channel with several senders is closed once, by a goroutine that waits for all of them.",
      ),
    },
    {
      title: 'Merging sequentially',
      wrong: `func merge(inputs ...<-chan int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for _, in := range inputs {
			for v := range in { // stuck here until this input closes
				out <- v
			}
		}
	}()
	return out
}`,
      right: `// one forwarding goroutine per input, plus a WaitGroup closer
// (see the merge function in this lesson)`,
      explanation: "This compiles and passes simple tests, but it reads one input at a time. A slow first input delays everything; an input that never closes (a long-lived event stream) starves all later inputs forever; and if a later producer is waiting for the consumer to make progress first, the program deadlocks. That is **head-of-line blocking**.",
    },
    {
      title: 'Expecting fan-in to preserve order',
      wrong: `for v := range merge(a, b) {
	fmt.Println(v) // assumes all of a, then all of b
}`,
      right: `var got []int
for v := range merge(a, b) {
	got = append(got, v)
}
slices.Sort(got) // or carry an index and reorder`,
      explanation: "Values from different inputs interleave by timing, and the interleaving differs between runs, machines and load. Tests that pass locally fail in CI. Make ordering explicit.",
    },
  ],
  bestPractices: [
    "Write `merge` once (generic over `T`) with a forwarder per input and a WaitGroup-driven close, and reuse it.",
    "Fan out only stages that are slow enough to benefit; each extra goroutine and channel hop has a cost.",
    "Give each fanned-out worker its own output channel and let `merge` combine them, or share one output with a WaitGroup closer: never let workers close a shared channel.",
    "Treat the merged stream as unordered. Carry ids or sequence numbers if order matters.",
    "Remember that abandoning a merged channel leaks every forwarder; the next lessons add cancellation.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Three goroutines all run `for v := range in` on the same channel. A producer sends 9 values and closes `in`. What is guaranteed?',
      options: [
        'Each goroutine receives exactly 3 values',
        'Each value is received by all three goroutines',
        'Each value is received by exactly one goroutine, and all three loops end after the close',
        'Values are distributed round-robin: 1st, 2nd, 3rd goroutine, then repeat',
      ],
      answer: 2,
      explanation: "A channel delivers each value to exactly one receiver. How many each worker gets depends on timing. Closing ends every range loop on the channel.",
    },
    {
      kind: 'predict',
      prompt: 'Two inputs, merged and then summed. What does this print?',
      code: `package main

import (
	"fmt"
	"sync"
)

func merge(inputs ...<-chan int) <-chan int {
	out := make(chan int)
	var wg sync.WaitGroup
	for _, in := range inputs {
		wg.Go(func() {
			for v := range in {
				out <- v
			}
		})
	}
	go func() {
		wg.Wait()
		close(out)
	}()
	return out
}

func main() {
	a := make(chan int, 3)
	b := make(chan int, 2)
	a <- 1
	a <- 2
	a <- 3
	b <- 10
	b <- 20
	close(a)
	close(b)
	n, sum := 0, 0
	for v := range merge(a, b) {
		n++
		sum += v
	}
	fmt.Println(n, sum)
}`,
      answer: '5 36',
      explanation: "Both inputs are buffered and closed, so the forwarders drain all five values, then the closer closes `out`. The arrival order varies, but count and sum do not: 1+2+3+10+20 = 36.",
    },
    {
      kind: 'findbug',
      prompt: 'This merge occasionally panics with `send on closed channel`. Click the buggy line.',
      code: `func merge(a, b <-chan int) <-chan int {
	out := make(chan int)
	forward := func(in <-chan int) {
		for v := range in {
			out <- v
		}
		close(out)
	}
	go forward(a)
	go forward(b)
	return out
}`,
      bugLines: [7],
      explanation: "Whichever forwarder finishes first closes `out` while the other may still send. Use a WaitGroup for the two forwarders and close `out` once after `wg.Wait()`.",
    },
  ],
  exercises: [
    {
      id: 'l4-fan-out-fan-in-ex1',
      title: 'A merge that never waits in line',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "The starter's `Merge` reads its inputs one after another. It returns the right values when every input finishes quickly, but a slow or long-lived first input blocks everything behind it.",
        "Rewrite `Merge` so values from **any** input are forwarded as soon as they are sent, and the output is closed exactly once after every input is closed. The test includes an input that only sends after the consumer has already seen a value from a later input; the sequential version deadlocks on it.",
      ),
      starter: `package main

import "fmt"

// Merge forwards every value from every input to the returned channel,
// and closes it after all inputs are closed.
func Merge[T any](inputs ...<-chan T) <-chan T {
	out := make(chan T)
	go func() {
		defer close(out)
		for _, in := range inputs {
			for v := range in {
				out <- v
			}
		}
	}()
	return out
}

func main() {
	a := make(chan string, 1)
	b := make(chan string, 1)
	a <- "a"
	b <- "b"
	close(a)
	close(b)
	for v := range Merge(a, b) {
		fmt.Println(v)
	}
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

// Merge forwards every value from every input to the returned channel,
// and closes it after all inputs are closed.
func Merge[T any](inputs ...<-chan T) <-chan T {
	out := make(chan T)
	var wg sync.WaitGroup
	for _, in := range inputs {
		wg.Go(func() {
			for v := range in {
				out <- v
			}
		})
	}
	go func() {
		wg.Wait()
		close(out)
	}()
	return out
}

func main() {
	a := make(chan string, 1)
	b := make(chan string, 1)
	a <- "a"
	b <- "b"
	close(a)
	close(b)
	for v := range Merge(a, b) {
		fmt.Println(v)
	}
}`,
      hints: [
        "Each input needs its own goroutine so that one blocked input can't hold up the others.",
        "Count the forwarders with a `sync.WaitGroup` (`wg.Go` or `Add`/`Done`).",
        "Close `out` in one extra goroutine, after `wg.Wait()`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"runtime"
	"slices"
	"testing"
	"time"
)

func TestMergeNoHeadOfLineBlocking(t *testing.T) {
	first := make(chan int)  // sends only after the consumer saw 2
	second := make(chan int) // sends right away
	sawTwo := make(chan struct{})
	go func() {
		defer close(first)
		<-sawTwo
		first <- 1
	}()
	go func() {
		defer close(second)
		second <- 2
	}()

	out := Merge(first, second)
	var got []int
	timeout := time.After(2 * time.Second)
	for {
		select {
		case v, ok := <-out:
			if !ok {
				slices.Sort(got)
				if !slices.Equal(got, []int{1, 2}) {
					t.Fatalf("Merge yielded %v, want 1 and 2", got)
				}
				return
			}
			got = append(got, v)
			if v == 2 {
				close(sawTwo)
			}
		case <-timeout:
			t.Fatalf("Merge blocked: got %v after 2s; a waiting input must not hold up the others", got)
		}
	}
}

func TestMergeManyAndNoLeak(t *testing.T) {
	before := runtime.NumGoroutine()
	var inputs []<-chan string
	for _, word := range []string{"x", "y", "z"} {
		ch := make(chan string, 3)
		for range 3 {
			ch <- word
		}
		close(ch)
		inputs = append(inputs, ch)
	}
	var got []string
	for v := range Merge(inputs...) {
		got = append(got, v)
	}
	slices.Sort(got)
	want := []string{"x", "x", "x", "y", "y", "y", "z", "z", "z"}
	if !slices.Equal(got, want) {
		t.Fatalf("Merge yielded %v, want %v", got, want)
	}
	deadline := time.Now().Add(2 * time.Second)
	for runtime.NumGoroutine() > before && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if n := runtime.NumGoroutine(); n > before {
		t.Fatalf("%d goroutines still running (started with %d)", n, before)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: no head-of-line blocking, every value delivered once, no leaked goroutines.',
    },
  ],
  summary: [
    'Fan-out: several goroutines receive from one channel; each value goes to exactly one of them.',
    'Fan-in: `merge` starts one forwarder per input so no input can block another.',
    'A merged channel has many senders, so a WaitGroup closer closes it once, after all forwarders finish.',
    'Fan-in loses cross-input ordering; carry ids or sort if order matters.',
    'Since Go 1.22 the loop variable captured by each forwarder is per-iteration, so the closure is correct.',
  ],
  furtherReading: [
    { title: 'Go Concurrency Patterns: Pipelines and cancellation (fan-out, fan-in)', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
    { title: 'Go Concurrency Patterns (Rob Pike, 2012)', url: 'https://go.dev/talks/2012/concurrency.slide', kind: 'video' },
    { title: 'Fixing For Loops in Go 1.22', url: 'https://go.dev/blog/loopvar-preview', kind: 'blog' },
  ],
  glossary: ['fan-out-fan-in', 'waitgroup', 'channel', 'close-channel', 'worker-pool', 'sd-head-of-line-blocking'],
  thinking: {
    model: 'Fan-out is many readers on one channel, so the runtime spreads values among them; fan-in is one forwarding goroutine per input, all writing to one shared output. That shared output needs exactly one close, after the last forwarder finishes.',
    questions: [
      'Is the work independent per item, so it can be spread across goroutines?',
      'Does anything downstream depend on order?',
      'Who closes the merged output, and does it wait for every forwarder?',
      'Could one slow input hold up the others in the merge?',
    ],
    approach: [
      'Fan out by starting several goroutines that read the same input channel.',
      'Fan in with one forwarder per input, all sending to one output.',
      'Track forwarders with a WaitGroup and close the output once, in a goroutine after `wg.Wait()`.',
      'If order matters, tag items with a sequence number and reorder at the end.',
    ],
    rulesOfThumb: [
      "Ranging over input A and then input B is sequential, not fan-in, and waits on A's slowest item first.",
      'Fan-in yields completion order; restore input order yourself if you need it.',
      'Each forwarder should also watch cancellation, or a consumer that stops leaks every one of them.',
    ],
    misconceptions: [
      {
        myth: 'Values from a fan-out come back in the order they went in.',
        reality: 'Workers finish at different speeds; the merged stream is in completion order.',
      },
    ],
    models: ['everything-is-a-queue', 'one-owner-per-resource'],
  },
}
