import type { Lesson } from '../../../types/content.ts'
import { md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-buffered-channels',
  moduleId: 'l4-m08-buffered-unbuffered',
  title: 'Buffered channels',
  minutes: 14,
  objectives: [
    'Create buffered channels and predict when sends and receives block',
    'Use len and cap on channels, and explain why len is not safe for decisions',
    'Use a buffered channel as a counting semaphore to bound concurrency',
    'Choose a buffer size deliberately, and recognize buffers that only hide bugs',
  ],
  skills: ['concurrency'],
  intro: md(
    "`make(chan T, n)` with `n > 0` creates a **buffered** channel: a FIFO queue with room for `n` values. A send only blocks when the buffer is **full**; a receive only blocks when it is **empty**. The sender can run up to `n` values ahead of the receiver.",
    "Buffers are useful in three situations: to smooth out bursts between a producer and a consumer that run at uneven speeds, to let a known number of senders finish without waiting for a receiver (\"a result channel with room for every result\"), and as a **semaphore** that limits how many goroutines do something at once.",
    "What a buffer does *not* do is fix a design that deadlocks. A buffer large enough to make the deadlock disappear in a test usually just makes it rarer, and moves it to production under load.",
  ),
  analogy: md(
    "A buffered channel is a conveyor belt with `n` slots between two workers. The first worker can keep putting items on until the belt is full; the second can keep taking items until it is empty. The belt absorbs short differences in speed. If one side is permanently faster, the belt is always full (or always empty) and the faster side waits anyway: **backpressure**.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'buffered', buffer: 2 } },
    caption: md(
      "**Conceptual simulation.** The consumer starts slow, so the producer fills the buffer and then blocks on a full channel. Later the producer pauses, the consumer drains the buffer and blocks on an empty one. Change **buffer** from 1 to 5 and watch how far the producer can run ahead.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- \"The capacity, in number of elements, sets the size of the buffer in the channel.\" A send succeeds immediately if there is room; a receive succeeds immediately if there is a value. Values are received in the order they were sent (FIFO).\n- `cap(ch)` is the buffer size, `len(ch)` the number of values currently queued. For an unbuffered channel both are 0.\n- A send on a full buffered channel with no receiver blocks like an unbuffered one; in `main` with no other goroutine that is the familiar `fatal error: all goroutines are asleep - deadlock!` with `goroutine 1 [chan send]`.",
    "### Memory model guarantees",
    "- As for every channel, a send is synchronized before the corresponding receive completes.\n- The **receive-before-send** guarantee of unbuffered channels does *not* hold. Instead: \"The kth receive from a channel with capacity C is synchronized before the completion of the k+Cth send on that channel.\" This is exactly the property that makes a buffered channel a correct **counting semaphore**: at most C sends can be outstanding without matching receives.",
    "### Why len(ch) is only a hint",
    "`len(ch)` is a snapshot. By the time you act on it another goroutine may have sent or received. Code like `if len(ch) < cap(ch) { ch <- v }` can still block. Use it for metrics and debugging, and use `select` with `default` (module 12) when you need a non-blocking attempt.",
    "### gc implementation detail",
    "The buffer is a circular array inside the `hchan` struct, allocated by `make`. When a receiver is already parked, a send still hands the value directly to it instead of going through the buffer.",
    "### Choosing a size",
    "- **0 (unbuffered):** the default; strongest synchronization.\n- **1:** a single result or signal that the receiver might never collect (timeouts), so the sender can always finish.\n- **N = number of senders:** every sender can deposit its value and exit, regardless of the receiver.\n- **N = concurrency limit:** a semaphore.\n- Anything else should come from measurement of burst sizes, not from guessing.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
	"time"
)

func main() {
	// 1. A buffer lets sends complete without a receiver, up to cap.
	q := make(chan string, 3)
	q <- "a"
	q <- "b"
	fmt.Println("len", len(q), "cap", cap(q))
	fmt.Println(<-q, <-q) // FIFO
	fmt.Println("len", len(q))

	// 2. A buffered channel as a semaphore: at most 3 tasks at once.
	sem := make(chan struct{}, 3)
	var mu sync.Mutex
	inFlight, peak := 0, 0

	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() {
			sem <- struct{}{}        // acquire a slot; blocks while 3 are taken
			defer func() { <-sem }() // release it

			mu.Lock()
			inFlight++
			peak = max(peak, inFlight)
			mu.Unlock()

			time.Sleep(5 * time.Millisecond) // simulated work

			mu.Lock()
			inFlight--
			mu.Unlock()
		})
	}
	wg.Wait()
	fmt.Println("never more than 3 at once:", peak <= 3)
}`,
    expectedOutput: `len 2 cap 3
a b
len 0
never more than 3 at once: true`,
  },
  walkthrough: [
    { lines: [10, 13], text: "Two sends on a channel with capacity 3 complete immediately in a single goroutine: no receiver is needed while there is room." },
    { lines: [14, 16], text: "`len` is the number of queued values, `cap` the buffer size. Values come out in the order they went in." },
    { lines: [18, 21], text: "A channel of `struct{}` (a zero-size type) with capacity 3 is a semaphore with 3 permits. The mutex-protected counters only exist to measure concurrency." },
    { lines: [26, 27], text: "Sending takes a permit; the fourth goroutine blocks because the buffer is full. Receiving (deferred) gives the permit back and unblocks one waiter." },
    { lines: [29, 38], text: "Each task records how many tasks are running; `peak` never exceeds 3. The memory model's \"kth receive before k+Cth send\" rule is what guarantees this." },
  ],
  mistakes: [
    {
      title: 'Adding a buffer to make a deadlock go away',
      wrong: `results := make(chan int, 3) // "fixed" the deadlock for 3 workers
for i := range workers {          // ...until workers becomes 4
	wg.Go(func() { results <- work(i) })
}
wg.Wait()
close(results)`,
      right: `results := make(chan int)
for i := range workers {
	wg.Go(func() { results <- work(i) })
}
go func() {
	wg.Wait()
	close(results)
}()
for r := range results { /* ... */ }`,
      explanation: "The buffer only works while it is at least as large as the number of senders. If the size is a coincidence rather than a documented invariant (\"one slot per worker\": `make(chan int, workers)`), fix the structure instead: receive concurrently.",
    },
    {
      title: 'Using len(ch) to decide whether a send will block',
      wrong: `if len(ch) < cap(ch) {
	ch <- v // another goroutine may have filled the last slot
}`,
      right: `select {
case ch <- v:
	// sent
default:
	// buffer full: drop, count, or retry later
}`,
      explanation: "Check-then-act on `len` is a race: the value can change between the check and the send. A `select` with `default` (module 12) attempts the send atomically and never blocks.",
    },
    {
      title: 'Very large buffers as a queue',
      wrong: `events := make(chan Event, 1_000_000) // "so producers never block"`,
      explanation: "A huge buffer hides a consumer that cannot keep up, holds up to a million events in memory, and loses all of them if the process stops. Keep buffers small so backpressure reaches the producer, and use a real queue (disk, broker) when you need durability.",
    },
  ],
  bestPractices: [
    "Start unbuffered; add a buffer for a specific, documented reason (one slot per sender, a semaphore, a measured burst).",
    "Use `make(chan struct{}, N)` as a semaphore to bound concurrency: send to acquire, receive to release.",
    "Use a buffer of 1 for a single result the receiver might abandon.",
    "Treat `len(ch)` as a metric, never as a condition for sending or receiving.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'One goroutine, a buffered channel. What does this print?',
      code: `package main

import "fmt"

func main() {
	ch := make(chan int, 3)
	ch <- 10
	ch <- 20
	fmt.Println(len(ch), cap(ch))
	fmt.Println(<-ch)
	ch <- 30
	ch <- 40
	fmt.Println(len(ch))
	fmt.Println(<-ch, <-ch, <-ch)
}`,
      answer: `2 3
10
3
20 30 40`,
      explanation: "Two values queued: len 2, cap 3. Receiving takes the oldest (10). Two more sends fill the buffer to 3 (20, 30, 40). The receives return them in FIFO order.",
    },
    {
      kind: 'mcq',
      prompt: 'When does a send on `make(chan int, 2)` block?',
      options: [
        'Always, until a receiver is ready',
        'Only when the buffer already holds 2 values and no receiver is waiting',
        'Never',
        'Only when the channel is nil',
      ],
      answer: 1,
      explanation: "A buffered send blocks only when the buffer is full (and no receiver is parked to take the value directly).",
    },
    {
      kind: 'findbug',
      prompt: 'A rate-limited logger occasionally blocks the caller even though it "checks" the buffer. Click the line that is the root problem.',
      code: `var logs = make(chan string, 100)

func logNonBlocking(msg string) {
	if len(logs) == cap(logs) {
		return // drop when full
	}
	logs <- msg
}`,
      bugLines: [4],
      explanation: "Between the `len` check and the send, other goroutines can fill the buffer, so the send blocks. Use `select { case logs <- msg: default: }` to try the send atomically.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does `sem := make(chan struct{}, 5)` correctly limit a section to 5 goroutines when each one does `sem <- struct{}{}` before and `<-sem` after?',
      options: [
        'Because struct{} values are special',
        'Because the memory model guarantees the kth receive happens before the (k+5)th send completes, so at most 5 sends are outstanding',
        'Because channels are locked by the first sender',
        'It does not; a mutex is required',
      ],
      answer: 1,
      explanation: "That rule from the memory model is the formal basis of the channel semaphore. `struct{}` is just a zero-size element type.",
    },
  ],
  exercises: [
    {
      id: 'l4-buffered-channels-ex1',
      title: 'Bound the concurrency',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`LimitedMap(nums, limit, f)` runs `f` on every element in its own goroutine and returns the results in order. Right now nothing stops all of them running at once. Add a **buffered-channel semaphore** so that at most `limit` calls of `f` run at the same time.",
        "The test's `f` sleeps briefly and tracks how many calls overlap: more than `limit` fails, and so does running them one at a time.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

// LimitedMap applies f to every element with at most limit calls in flight.
func LimitedMap(nums []int, limit int, f func(int) int) []int {
	out := make([]int, len(nums))
	var wg sync.WaitGroup
	for i, n := range nums {
		wg.Go(func() {
			// TODO: acquire a slot before calling f, release it after
			out[i] = f(n)
		})
	}
	wg.Wait()
	return out
}

func main() {
	sq := func(n int) int { return n * n }
	fmt.Println(LimitedMap([]int{1, 2, 3, 4}, 2, sq))
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

// LimitedMap applies f to every element with at most limit calls in flight.
func LimitedMap(nums []int, limit int, f func(int) int) []int {
	out := make([]int, len(nums))
	sem := make(chan struct{}, limit)
	var wg sync.WaitGroup
	for i, n := range nums {
		wg.Go(func() {
			sem <- struct{}{}
			defer func() { <-sem }()
			out[i] = f(n)
		})
	}
	wg.Wait()
	return out
}

func main() {
	sq := func(n int) int { return n * n }
	fmt.Println(LimitedMap([]int{1, 2, 3, 4}, 2, sq))
}`,
      hints: [
        "Create `sem := make(chan struct{}, limit)` before the loop.",
        "In each goroutine: `sem <- struct{}{}` blocks once `limit` slots are taken.",
        "Release with `defer func() { <-sem }()` so the slot is returned even if `f` panics.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"sync"
	"testing"
	"time"
)

func TestLimitedMap(t *testing.T) {
	for _, limit := range []int{1, 3} {
		var mu sync.Mutex
		inFlight, peak := 0, 0
		f := func(n int) int {
			mu.Lock()
			inFlight++
			peak = max(peak, inFlight)
			mu.Unlock()
			time.Sleep(20 * time.Millisecond)
			mu.Lock()
			inFlight--
			mu.Unlock()
			return n * 10
		}
		in := []int{1, 2, 3, 4, 5, 6, 7, 8, 9}
		got := LimitedMap(in, limit, f)
		if want := []int{10, 20, 30, 40, 50, 60, 70, 80, 90}; !slices.Equal(got, want) {
			t.Fatalf("limit %d: LimitedMap = %v, want %v", limit, got, want)
		}
		if peak > limit {
			t.Fatalf("limit %d: %d calls of f overlapped", limit, peak)
		}
		if limit > 1 && peak < 2 {
			t.Fatalf("limit %d: calls never overlapped; run them concurrently", limit)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestLimitedMap` passes; `main` prints `[1 4 9 16]`.',
    },
  ],
  summary: [
    '`make(chan T, n)` is a FIFO buffer of n values: sends block only when full, receives only when empty.',
    '`len(ch)` and `cap(ch)` report queued values and capacity; len is a snapshot, never a decision rule.',
    'The memory model\'s "kth receive before k+Cth send" rule makes `chan struct{}` with capacity C a counting semaphore.',
    'Choose sizes for a reason (one per sender, 1 for abandonable results, a semaphore limit); buffers that hide deadlocks move them to production.',
  ],
  furtherReading: [
    { title: 'The Go Memory Model: Channel communication (semaphore rule)', url: 'https://go.dev/ref/mem#chan', kind: 'spec' },
    { title: 'A Tour of Go: Buffered Channels', url: 'https://go.dev/tour/concurrency/3', kind: 'tutorial' },
    { title: 'Go by Example: Channel Buffering', url: 'https://gobyexample.com/channel-buffering', kind: 'tutorial' },
    { title: 'Language spec: Length and capacity', url: 'https://go.dev/ref/spec#Length_and_capacity', kind: 'spec' },
  ],
  glossary: ['buffered-channel', 'semaphore', 'channel', 'deadlock', 'hchan', 'sd-backpressure'],
  thinking: {
    model: 'A buffered channel is a small queue with a fixed number of slots. It smooths bursts between a producer and consumer that keep up on average; it cannot make a slow consumer fast, and once full you are back to blocking.',
    questions: [
      'What are the average rates in and out, and is the buffer absorbing bursts or hiding a mismatch?',
      'Why this capacity? Can I justify the number?',
      'What should happen when the buffer is full: block, drop, or reject?',
      'Is this channel really a semaphore (counting slots) rather than a data queue?',
    ],
    approach: [
      'Start unbuffered and prove the design correct without any buffer.',
      'Add a buffer only for a named reason: a burst size, a one-result-no-leak slot, or a concurrency cap.',
      'Derive the size from that reason (burst length, number of senders, concurrency limit).',
      'Decide and test the full-buffer behavior on purpose.',
    ],
    rulesOfThumb: [
      'If adding a buffer fixes a deadlock, the deadlock is still there for a larger input.',
      '`len(ch)` is a snapshot that can change before you act; use `select` with `default` to try without blocking.',
      'A huge buffer is a memory spike and a hidden delay; keep it small and let backpressure reach the producer.',
    ],
    misconceptions: [
      {
        myth: 'A bigger buffer means more throughput.',
        reality: 'Throughput is set by the slower side; a buffer absorbs short bursts and then only adds queueing delay.',
      },
    ],
    models: ['everything-is-a-queue', 'find-the-bottleneck'],
  },
}
