import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

export const lesson: Lesson = {
  id: 'l4-select-basics',
  moduleId: 'l4-m12-select',
  title: 'select: waiting on many channels',
  minutes: 14,
  objectives: [
    'Wait on several channel operations at once with `select`',
    'State how select chooses when several cases are ready, and when none are',
    'Write non-blocking sends and receives with `default`',
    'Write a for-select loop that exits correctly and disables finished channels with nil',
  ],
  skills: ['concurrency'],
  intro: md(
    "A receive `<-ch` waits on exactly one channel. Real goroutines usually need more: take the next job **or** notice a shutdown signal; send a result **or** give up after a timeout. `select` is Go's statement for that. It looks like a `switch`, but every case is a channel operation, and it blocks until **one** of them can proceed.",
    "select is what turns channels from simple pipes into a coordination tool. Timeouts, cancellation, non-blocking operations, merging streams and event loops are all written with it. This lesson covers how select picks a case, the `default` case, and the `for { select { ... } }` loop that most long-lived goroutines are built around. Timers and tickers come in the next lesson.",
  ),
  analogy: md(
    "A receptionist watches three phone lines. They pick up whichever line rings; if two ring at once they pick one without favoritism, not always the top one. If they are told \"don't wait\" (`default`) and no line is ringing, they go do something else. A line that is unplugged (a nil channel) never rings, so effectively it isn't there.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'select' } },
    caption: md(
      "**Conceptual simulation** (not real execution). Two goroutines send on `a` and `b`. The first `select` has a `default`, so it never blocks: at that moment nobody is ready to send yet, so it prints \"nothing ready yet\". The `for`-`select` loop then takes whichever channel is ready; when both are ready it picks one at random, so reshuffle the seed and watch the order change. Once both senders are done, only the `time.After` case can fire, and the loop returns.",
    ),
  },
  internals: md(
    "### Spec guarantee",
    "1. On entering a select, every channel expression and every value to be sent is **evaluated once, in source order**, whether or not that case is chosen.\n2. If one or more cases can proceed, **one is chosen by uniform pseudo-random selection**. Source order is not a priority.\n3. If none can proceed and there is a `default`, the default runs. Otherwise the select **blocks** until some case can proceed.\n4. A case on a `nil` channel can never proceed. `select {}` (no cases) blocks forever.",
    "Receive cases may use `v := <-ch` or `v, ok := <-ch`; the comma-ok form tells you whether the value came from a close. A closed channel is **always ready** to receive, which matters a lot in loops.",
    "### gc implementation detail",
    "The compiler special-cases small selects: a select with one case and no default is compiled as a plain send or receive, and one case plus `default` becomes a single non-blocking channel operation. The general case calls `runtime.selectgo`, which:",
    "- shuffles the cases into a random **poll order** (this is where the fairness comes from) and sorts the channels into a fixed **lock order** by address, so two selects on the same channels can never deadlock on the channels' internal locks;\n- polls every case in poll order and takes the first ready one;\n- if none is ready and there is no default, enqueues the goroutine on **every** channel's wait queue and parks it. The first channel to wake it wins, and the goroutine is removed from the other queues.",
  ),
  deepDive: md(
    "### Why random and not first-match?",
    "If select always preferred the first ready case, a busy channel listed first could starve every other case forever. Random choice gives each ready case an equal chance over time. If you genuinely need priority (for example, always handle `quit` before more work), check the high-priority channel in its own non-blocking select first, then fall into the general select.",
    fence(`for {
	select {
	case <-quit:
		return
	default:
	}
	select {
	case <-quit:
		return
	case job := <-jobs:
		handle(job)
	}
}`),
    "### Evaluated once means evaluated always",
    "Because all case expressions are evaluated on entry, `case ch <- expensive():` calls `expensive()` even when a different case wins. Likewise `case <-time.After(d):` creates a new timer on every pass through a loop. Hoist expensive work out of the select.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

func main() {
	msgs := make(chan string, 1)

	// Non-blocking receive: nothing is ready, so default runs.
	select {
	case m := <-msgs:
		fmt.Println("received", m)
	default:
		fmt.Println("no message")
	}

	// Non-blocking send: room for one value, then the buffer is full.
	for i := 1; i <= 2; i++ {
		select {
		case msgs <- fmt.Sprint("hello ", i):
			fmt.Println("sent", i)
		default:
			fmt.Println("full, dropped", i)
		}
	}
	fmt.Println(<-msgs)

	// for-select: read two channels until both are closed.
	a, b := make(chan int), make(chan int)
	go func() {
		defer close(a)
		a <- 1
		a <- 2
	}()
	go func() {
		defer close(b)
		b <- 10
		b <- 20
	}()
	sum := 0
	for a != nil || b != nil {
		select {
		case v, ok := <-a:
			if !ok {
				a = nil // a nil channel is never ready: case disabled
				continue
			}
			sum += v
		case v, ok := <-b:
			if !ok {
				b = nil
				continue
			}
			sum += v
		}
	}
	fmt.Println("sum:", sum)
}`,
    expectedOutput: `no message
sent 1
full, dropped 2
hello 1
sum: 33`,
  },
  walkthrough: [
    { lines: [6, 14], text: "`msgs` is empty, so the receive case cannot proceed. Because there is a `default`, select does not block: it runs default and prints \"no message\". This is a **non-blocking receive**." },
    { lines: [16, 25], text: "A **non-blocking send**. The buffer has room for one value, so the first send succeeds. On the second pass the buffer is full; without `default` this would block forever, with it the value is dropped. Note `fmt.Sprint(...)` is evaluated on entry to select both times, even the time the send case loses." },
    { lines: [27, 38], text: "Two producers, each closing its channel when done. The order in which their values arrive depends on scheduling, so the program only prints something order-independent: the sum." },
    { lines: [39, 56], text: "The **for-select** loop. When `a` is closed, its receive case would be ready on every iteration (returning 0, false) and the loop would spin. Setting `a = nil` disables that case, because a nil channel is never ready. The loop ends when both are nil. 1 + 2 + 10 + 20 = 33, whatever the interleaving." },
  ],
  mistakes: [
    {
      title: '`break` inside select only leaves the select',
      wrong: `for {
	select {
	case v, ok := <-ch:
		if !ok {
			break // exits the select, NOT the for loop
		}
		use(v)
	}
}`,
      right: `loop:
	for {
		select {
		case v, ok := <-ch:
			if !ok {
				break loop // labeled break exits the for
			}
			use(v)
		}
	}`,
      explanation: "In Go, `break` ends the innermost `for`, `switch` or `select`. Inside a select that is the select, so the for loop keeps going: here it spins forever on the closed channel. Use a labeled `break`, or put the loop in a function and `return`.",
    },
    {
      title: 'Spinning on a closed channel',
      wrong: `for {
	select {
	case v := <-a: // a is closed: ready every time, v == 0
		total += v
	case v := <-b:
		total += v
	}
}`,
      right: `case v, ok := <-a:
	if !ok {
		a = nil // never ready again
		continue
	}
	total += v`,
      explanation: "A receive from a closed channel never blocks, so a closed channel's case is ready on every pass: it wins whenever `b` has nothing (and about half the time when `b` is also ready), forever, burning CPU and feeding zero values into your logic. Use the comma-ok form and set the variable to `nil` to switch the case off.",
    },
    {
      title: 'A for-select with default as a busy loop',
      wrong: `for {
	select {
	case job := <-jobs:
		handle(job)
	default:
		// nothing to do, try again immediately
	}
}`,
      right: `for job := range jobs { // or a select without default
	handle(job)
}`,
      explanation: "With `default`, the select never blocks, so an idle loop spins at 100% of a CPU core. Use `default` only when you genuinely have something else to do. To wait, leave `default` out and let the goroutine park.",
    },
    {
      title: 'Treating case order as priority',
      wrong: `select {
case <-quit: // "checked first"
	return
case job := <-jobs:
	handle(job)
}`,
      right: `select { // high-priority check first, non-blocking
case <-quit:
	return
default:
}
// then the general select`,
      explanation: "If both `quit` and `jobs` are ready, the spec picks one uniformly at random, so this goroutine may handle several more jobs after `quit` is closed. If that matters, test `quit` first in its own non-blocking select.",
    },
  ],
  bestPractices: [
    "Use `select` when a goroutine must wait on more than one thing; use a plain send/receive when it waits on one.",
    "Use comma-ok receives in select loops and set finished channels to `nil` to disable their cases.",
    "Exit a for-select with `return` (wrap the loop in a function) or a labeled `break`.",
    "Add `default` only for deliberate non-blocking operations, never as a way to \"poll\".",
    "Keep case expressions cheap: they are all evaluated every time the select runs.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Nobody ever receives from `ch`. What does this program print?',
      code: `package main

import "fmt"

func main() {
	ch := make(chan int)
	for i := 0; i < 3; i++ {
		select {
		case ch <- i:
			fmt.Println("sent", i)
		default:
			fmt.Println("skip", i)
		}
	}
	var nilCh chan int
	select {
	case v := <-nilCh:
		fmt.Println("got", v)
	default:
		fmt.Println("nil channel never ready")
	}
}`,
      answer: `skip 0
skip 1
skip 2
nil channel never ready`,
      explanation: "An unbuffered send can only proceed if a receiver is waiting, and none ever is, so every pass takes `default`. A nil channel is never ready, so the last select also takes `default`.",
    },
    {
      kind: 'mcq',
      prompt: 'Both `a` and `b` have a value ready. Which case does `select { case <-a: ...; case <-b: ... }` run?',
      options: [
        'Always the `a` case, because it is listed first',
        'Always the `b` case, because it is listed last',
        'One of them, chosen uniformly at random',
        'Both, in source order',
      ],
      answer: 2,
      explanation: "The spec requires uniform pseudo-random selection among the cases that can proceed. Exactly one case runs per select.",
    },
    {
      kind: 'findbug',
      prompt: 'This loop is meant to stop when `ch` is closed, but it never terminates. Click the buggy line.',
      code: `func drain(ch chan int) int {
	total := 0
	for {
		select {
		case v, ok := <-ch:
			if !ok {
				break
			}
			total += v
		}
	}
	return total
}`,
      bugLines: [7],
      explanation: "`break` exits the select, not the for loop. Because the closed channel is always ready, the loop spins forever. Use `return total` there (or a labeled break).",
    },
    {
      kind: 'mcq',
      prompt: 'What does `select {}` (no cases) do?',
      options: [
        'Nothing: it is a no-op',
        'It is a compile error',
        'It blocks the goroutine forever',
        'It panics at run time',
      ],
      answer: 2,
      explanation: "A select with no cases can never proceed, so it blocks forever. If every other goroutine is also blocked, the runtime reports a deadlock.",
    },
  ],
  exercises: [
    {
      id: 'l4-select-basics-ex1',
      title: 'TrySend: a non-blocking send',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `TrySend(ch, v)`. It sends `v` on `ch` **only if that can happen right now**, and reports whether it did. It must never block.",
        "The test checks a buffered channel that has room, the same channel once full, and an unbuffered channel that nobody is receiving from.",
      ),
      starter: `package main

import "fmt"

// TrySend sends v on ch if that is possible without blocking.
// It reports whether the value was sent.
func TrySend(ch chan int, v int) bool {
	// TODO: use select with a default case
	return false
}

func main() {
	ch := make(chan int, 1)
	fmt.Println(TrySend(ch, 1), TrySend(ch, 2))
}`,
      solution: `package main

import "fmt"

// TrySend sends v on ch if that is possible without blocking.
// It reports whether the value was sent.
func TrySend(ch chan int, v int) bool {
	select {
	case ch <- v:
		return true
	default:
		return false
	}
}

func main() {
	ch := make(chan int, 1)
	fmt.Println(TrySend(ch, 1), TrySend(ch, 2))
}`,
      hints: [
        "A select with a `default` case never blocks.",
        "Put the send in a case: `case ch <- v:`.",
        "Return true from the send case and false from `default`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
	"time"
)

func trySend(t *testing.T, ch chan int, v int) bool {
	t.Helper()
	res := make(chan bool, 1)
	go func() { res <- TrySend(ch, v) }()
	select {
	case ok := <-res:
		return ok
	case <-time.After(time.Second):
		t.Fatal("TrySend blocked")
		return false
	}
}

func TestTrySend(t *testing.T) {
	ch := make(chan int, 1)
	if !trySend(t, ch, 1) {
		t.Fatal("TrySend on a channel with room = false, want true")
	}
	if got := <-ch; got != 1 {
		t.Fatalf("received %d, want 1", got)
	}
	ch <- 7 // fill the buffer
	if trySend(t, ch, 2) {
		t.Fatal("TrySend on a full channel = true, want false")
	}
	unbuf := make(chan int)
	if trySend(t, unbuf, 3) {
		t.Fatal("TrySend on an unbuffered channel with no receiver = true, want false")
	}
}`,
      },
      expectedOutputDescription: '`TestTrySend` passes.',
    },
    {
      id: 'l4-select-basics-ex2',
      title: 'Sum two streams until both end',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`SumBoth(a, b)` should add up **every** value from both channels and return once both are closed. The current version returns as soon as either channel closes, so it loses values from the slower one.",
        "Fix it so it keeps reading the other channel after one closes. It must not spin on a closed channel, and it must return once both are closed. The test feeds `b` more slowly than `a`.",
      ),
      starter: `package main

import "fmt"

// SumBoth returns the sum of all values received from a and b.
// It returns once both channels are closed.
func SumBoth(a, b chan int) int {
	sum := 0
	for {
		select {
		case v, ok := <-a:
			if !ok {
				return sum
			}
			sum += v
		case v, ok := <-b:
			if !ok {
				return sum
			}
			sum += v
		}
	}
}

func main() {
	a, b := make(chan int), make(chan int)
	go func() {
		defer close(a)
		a <- 1
	}()
	go func() {
		defer close(b)
		b <- 2
	}()
	fmt.Println(SumBoth(a, b))
}`,
      solution: `package main

import "fmt"

// SumBoth returns the sum of all values received from a and b.
// It returns once both channels are closed.
func SumBoth(a, b chan int) int {
	sum := 0
	for a != nil || b != nil {
		select {
		case v, ok := <-a:
			if !ok {
				a = nil
				continue
			}
			sum += v
		case v, ok := <-b:
			if !ok {
				b = nil
				continue
			}
			sum += v
		}
	}
	return sum
}

func main() {
	a, b := make(chan int), make(chan int)
	go func() {
		defer close(a)
		a <- 1
	}()
	go func() {
		defer close(b)
		b <- 2
	}()
	fmt.Println(SumBoth(a, b))
}`,
      hints: [
        "When one channel closes you must keep going, but its case will then be ready forever with zero values.",
        "A nil channel is never ready. Assign `a = nil` when `a` reports `!ok`, and the same for `b`.",
        "Loop `for a != nil || b != nil` and return the sum after the loop.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
	"time"
)

func TestSumBoth(t *testing.T) {
	a, b := make(chan int), make(chan int)
	go func() {
		defer close(a)
		for i := 1; i <= 3; i++ {
			a <- i
		}
	}()
	go func() {
		defer close(b)
		for i := 1; i <= 3; i++ {
			time.Sleep(20 * time.Millisecond)
			b <- i * 100
		}
	}()
	res := make(chan int, 1)
	go func() { res <- SumBoth(a, b) }()
	select {
	case got := <-res:
		if got != 606 {
			t.Fatalf("SumBoth = %d, want 606 (1+2+3 + 100+200+300)", got)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("SumBoth did not return within 2s")
	}
}`,
      },
      expectedOutputDescription: '`TestSumBoth` passes: 606, and it returns promptly.',
    },
  ],
  summary: [
    '`select` waits on several channel operations and runs exactly one case that can proceed.',
    'Among ready cases the choice is uniformly random; source order is not a priority.',
    'With `default`, select never blocks: that gives non-blocking sends and receives.',
    'A nil channel case is never ready; set a finished channel to nil to disable its case.',
    '`break` inside select leaves only the select; use return or a labeled break to leave a for-select loop.',
  ],
  furtherReading: [
    { title: 'Language spec: Select statements', url: 'https://go.dev/ref/spec#Select_statements', kind: 'spec' },
    { title: 'A Tour of Go: Select', url: 'https://go.dev/tour/concurrency/5', kind: 'tutorial' },
    { title: 'Go by Example: Non-Blocking Channel Operations', url: 'https://gobyexample.com/non-blocking-channel-operations', kind: 'tutorial' },
    { title: 'Go Concurrency Patterns (Rob Pike, 2012)', url: 'https://go.dev/talks/2012/concurrency.slide', kind: 'video' },
  ],
  glossary: ['select', 'channel', 'nil-channel', 'close-channel', 'deadlock'],
  thinking: {
    model: '`select` is a switch whose cases are channel operations: it waits until at least one can proceed, then picks among the ready ones at random. It lets one goroutine listen to several things at once, and a nil channel is how you take a case out of the running.',
    questions: [
      'Which events must this goroutine react to: data, cancellation, timers?',
      'If several cases are ready at once, does the result depend on which one wins?',
      'Should this select wait (no default) or try once and move on (default)?',
      'When a channel closes, is its case disabled by setting it to nil, or will it fire forever?',
      'How does the surrounding for loop exit: return or a labeled break?',
    ],
    approach: [
      'List every event the goroutine cares about and give each one a case.',
      "Decide blocking or non-blocking; add default only for a real 'try' operation.",
      'Handle closes with comma-ok and set the channel variable to nil to disable that case.',
      'Write the exit explicitly with return or a labeled break.',
    ],
    rulesOfThumb: [
      'Case order is not priority; ready cases are chosen uniformly at random.',
      'A for-select with default and nothing that blocks is a busy loop.',
      'Need priority? Check the urgent channel in its own non-blocking select first.',
    ],
    misconceptions: [
      {
        myth: '`break` inside a select exits the enclosing for loop.',
        reality: 'It only leaves the select; use a labeled break or return.',
      },
    ],
    models: ['run-it-in-your-head', 'share-by-communicating'],
  },
}
