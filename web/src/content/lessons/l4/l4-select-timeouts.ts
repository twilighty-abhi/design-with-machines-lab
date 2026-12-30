import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

export const lesson: Lesson = {
  id: 'l4-select-timeouts',
  moduleId: 'l4-m12-select',
  title: 'Timeouts and tickers in select',
  minutes: 14,
  objectives: [
    'Bound a wait with `time.After` as a select case',
    'Choose between `time.After`, `time.NewTimer` and `time.NewTicker`',
    'Explain what changed for timer channels in Go 1.23 and Go 1.27, and why Stop/Reset are now simple',
    'Tell a per-iteration idle timeout from an overall deadline in a for-select loop',
    'Test timeout code instantly and deterministically with `testing/synctest`',
  ],
  skills: ['concurrency'],
  intro: md(
    "Any operation that waits on another goroutine, a network peer or a disk can wait too long. A timeout turns \"maybe forever\" into \"at most this long\". In Go, a timeout is not a special language feature: package `time` gives you a **channel that receives a value after a duration**, and you put that channel in a `select` next to the operation you are waiting for. Whichever happens first wins.",
    "The same idea gives you periodic work (a ticker's channel receives every interval) and resettable timers (heartbeats, idle timeouts, debouncing). This lesson shows the three tools, the loop patterns built from them, and how to test them without actually waiting.",
  ),
  analogy: md(
    "You're waiting for a friend at a café and set a kitchen timer for 15 minutes. Whichever happens first, the friend walking in or the timer ringing, decides what you do next. A ticker is a metronome: it keeps clicking at a steady pace until you switch it off.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'select' } },
    caption: md(
      "**Conceptual simulation** (not real execution). Watch the end of the run: once both senders have finished, the only case that can still become ready is `<-time.After(50 * time.Millisecond)`. When it fires, the loop prints the timeout message and returns. Notice that `time.After` sits **inside** the loop, so every iteration starts a fresh 50 ms timer: this is an *idle* timeout (\"nothing for 50 ms\"), not a total deadline.",
    ),
  },
  internals: md(
    "### The three tools",
    "- `time.After(d) <-chan Time`: one value after `d`. Equivalent to `time.NewTimer(d).C`. Best for a single, one-off timeout.\n- `time.NewTimer(d) *Timer`: the same channel (`t.C`) plus `Stop()` and `Reset(d)`. Use it when you need to cancel or re-arm the timer, for example an idle timeout you reset on each event.\n- `time.NewTicker(d) *Ticker`: `t.C` receives every `d` until `Stop()`. If the receiver is slow, ticks are **dropped**, not queued. `time.Tick(d)` returns just the channel.",
    "### Go 1.23 and Go 1.27 (package time behavior)",
    "Before Go 1.23, a timer channel had a buffer of 1, so a value could already be sitting in `t.C` when you called `Stop` or `Reset`. Correct code had to drain it with an extra `<-t.C`, and unstopped timers were not garbage collected until they fired, which is why old code always wrote `defer t.Stop()`.",
    "Go 1.23 changed both: timer and ticker channels became **synchronous (unbuffered)**, so after `Stop` or `Reset` returns, no stale value can be received; and unreferenced timers can be collected even if never stopped. For a while the old behavior could be restored with the `asynctimerchan` GODEBUG setting. **Go 1.27 removed that setting**: channels created by package time are now always unbuffered. In Go 1.27, `cap(t.C)` is 0.",
    "### How a timer reaches your select (gc implementation detail)",
    "Timers live in a per-P heap inside the runtime, not in a goroutine of their own; a sleeping timer costs a small heap entry, not a thread. When a timer expires the runtime performs the send on `t.C`, which readies the goroutine parked in your select. There is no thread per timer and no busy-waiting.",
  ),
  deepDive: md(
    "### Testing timeouts with testing/synctest",
    "Real timeouts make tests slow and flaky. `testing/synctest` (GA in Go 1.25) runs a test function in a **bubble** with a fake clock: time only advances when every goroutine in the bubble is blocked, and then jumps straight to the next timer. A 5-second timeout test finishes in microseconds and always behaves the same way.",
    fence(`func TestTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		slow := make(chan string)
		go func() {
			time.Sleep(5 * time.Second) // virtual time
			slow <- "late"
		}()
		_, err := Fetch(slow, time.Second)
		if err != ErrTimeout {
			t.Fatalf("err = %v, want ErrTimeout", err)
		}
		<-slow // let the sender finish so no goroutine is left blocked
	})
}`),
    "Go 1.27 adds `synctest.Sleep(d)`, which is exactly `time.Sleep(d)` followed by `synctest.Wait()`: advance the clock, then wait until everything else in the bubble has settled. The exercises in this lesson are graded with synctest.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"time"
)

var errTimeout = errors.New("timed out")

// fetch simulates a call that takes work and gives up after limit.
func fetch(work, limit time.Duration) (string, error) {
	result := make(chan string, 1) // buffered: the sender never gets stuck
	go func() {
		time.Sleep(work)
		result <- "data"
	}()
	select {
	case r := <-result:
		return r, nil
	case <-time.After(limit):
		return "", errTimeout
	}
}

func main() {
	r, err := fetch(5*time.Millisecond, time.Second)
	fmt.Printf("%q %v\\n", r, err)
	r, err = fetch(time.Second, 20*time.Millisecond)
	fmt.Printf("%q %v\\n", r, err)

	t := time.NewTimer(time.Hour)
	fmt.Println("stopped:", t.Stop(), "again:", t.Stop())
	fmt.Println("cap(t.C):", cap(t.C))

	tick := time.NewTicker(10 * time.Millisecond)
	defer tick.Stop()
	for i := 1; i <= 3; i++ {
		<-tick.C
		fmt.Println("tick", i)
	}
}`,
    expectedOutput: `"data" <nil>
"" timed out
stopped: true again: false
cap(t.C): 0
tick 1
tick 2
tick 3`,
  },
  walkthrough: [
    { lines: [12, 24], text: "`fetch` runs the work in a goroutine and selects on two channels: the result, or a timer. Whichever is ready first wins. The margins here (5 ms vs 1 s, 1 s vs 20 ms) are large so the real program prints the same thing every run." },
    { lines: [13, 13], text: "The result channel has a buffer of 1. When the timeout wins, nobody will ever receive the result; with an unbuffered channel the worker goroutine would block on its send forever (a leak). The buffer lets it deposit the value and exit." },
    { lines: [27, 30], text: "First call: the work takes 5 ms, well within 1 s, so the result case wins. Second call: the 20 ms timer fires long before the 1 s of work, so `fetch` returns the timeout error immediately. main does not wait for the abandoned work." },
    { lines: [32, 34], text: "`Stop` on a running timer returns true; on an already stopped timer it returns false. Since Go 1.27 the timer channel is always unbuffered, so `cap(t.C)` is 0 and there is never a stale value to drain." },
    { lines: [36, 41], text: "A ticker delivers a value every 10 ms. The loop receives exactly three ticks, so the output is deterministic. `defer tick.Stop()` stops the ticker when main returns; since Go 1.23 it is no longer needed for garbage collection, but stopping a ticker you are done with is still clear and cheap." },
  ],
  mistakes: [
    {
      title: 'Leaking the worker when the timeout wins',
      wrong: `result := make(chan string) // unbuffered
go func() { result <- slowCall() }()
select {
case r := <-result:
	return r, nil
case <-time.After(time.Second):
	return "", errTimeout // the goroutine above blocks forever
}`,
      right: `result := make(chan string, 1) // room for the late answer
go func() { result <- slowCall() }()`,
      explanation: "After a timeout, nobody receives from `result`, so the worker's send on an unbuffered channel never completes. No error is reported; the goroutine and everything it references stay in memory forever. Give the channel a buffer of 1 (or have the worker also select on a cancellation signal).",
    },
    {
      title: 'time.After in a loop is an idle timeout, not a deadline',
      wrong: `for {
	select {
	case v := <-events:
		handle(v)
	case <-time.After(5 * time.Second): // restarts every iteration
		return // never fires while events keep arriving
	}
}`,
      right: `deadline := time.After(5 * time.Second) // created once
for {
	select {
	case v := <-events:
		handle(v)
	case <-deadline:
		return
	}
}`,
      explanation: "Every pass through the select evaluates `time.After` again and starts a new timer. If an event arrives at least every 5 s, the loop runs forever. That is right for an *idle* timeout; for a total time limit, create the timer channel once, before the loop.",
    },
    {
      title: 'Draining t.C after Stop (pre-Go 1.23 habit)',
      wrong: `if !t.Stop() {
	<-t.C // old idiom: may now block forever
}
t.Reset(d)`,
      right: `t.Reset(d) // Go 1.23+: no stale value can be received`,
      explanation: "The drain idiom was needed when timer channels had a 1-element buffer. Since Go 1.23 (and unconditionally since Go 1.27, which removed `asynctimerchan`), `Stop` and `Reset` guarantee no stale value. If the timer had already fired and you already received from it, the extra `<-t.C` would block forever.",
    },
  ],
  bestPractices: [
    "Use `time.After` for a one-off timeout; use `time.NewTimer` when you need `Stop` or `Reset`; use a ticker for periodic work.",
    "Decide whether you want an idle timeout (timer created inside the loop, or `Reset` on each event) or a deadline (timer created once).",
    "Make sure the goroutine you abandon on timeout can still finish: buffer its result channel or give it a cancellation signal.",
    "For request-scoped deadlines that must flow through many calls, use `context.WithTimeout` (module 27) rather than passing timers around.",
    "Test timing logic with `testing/synctest` so tests are instant and deterministic.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Each worker answers after its delay. What does this print?',
      code: `package main

import (
	"fmt"
	"time"
)

func answer(delay time.Duration) <-chan int {
	ch := make(chan int, 1)
	go func() {
		time.Sleep(delay)
		ch <- 42
	}()
	return ch
}

func main() {
	for _, d := range []time.Duration{time.Millisecond, 2 * time.Second} {
		select {
		case v := <-answer(d):
			fmt.Println("answer", v)
		case <-time.After(100 * time.Millisecond):
			fmt.Println("timeout")
		}
	}
}`,
      answer: `answer 42
timeout`,
      explanation: "The 1 ms worker beats the 100 ms timer. The 2 s worker loses to it, so the second select takes the timeout case and main returns without waiting the 2 s.",
    },
    {
      kind: 'mcq',
      prompt: 'In Go 1.27, what is true about the channel `t.C` of a `time.NewTimer`?',
      options: [
        'It has a buffer of 1, so call `<-t.C` after Stop returns false',
        'It is unbuffered; after Stop or Reset returns, no stale value from the old setting can be received',
        'It is buffered or unbuffered depending on the asynctimerchan GODEBUG setting',
        'It is closed when the timer fires',
      ],
      answer: 1,
      explanation: "Go 1.23 made timer channels synchronous, and Go 1.27 removed the `asynctimerchan` setting that could restore the old buffered behavior. Timer channels are never closed.",
    },
    {
      kind: 'findbug',
      prompt: 'This function should stop collecting after 1 second in total. With a steady stream of values it never stops. Click the buggy line.',
      code: `func collect(in <-chan int) []int {
	var out []int
	for {
		select {
		case v := <-in:
			out = append(out, v)
		case <-time.After(time.Second):
			return out
		}
	}
}`,
      bugLines: [7],
      explanation: "`time.After` is evaluated on every pass through the select, so the one-second clock restarts after every value. Create `deadline := time.After(time.Second)` once before the loop and select on `deadline`.",
    },
    {
      kind: 'mcq',
      prompt: 'A ticker fires every 10 ms but your loop takes 35 ms per iteration. What happens to the missed ticks?',
      options: [
        'They queue up and are delivered back to back',
        'The program panics',
        'They are dropped; the ticker adjusts for slow receivers',
        'The ticker slows down permanently to 35 ms',
      ],
      answer: 2,
      explanation: "The time package documents that a ticker \"will adjust the time interval or drop ticks to make up for slow receivers\". It never builds a backlog.",
    },
  ],
  exercises: [
    {
      id: 'l4-select-timeouts-ex1',
      title: 'Receive with a timeout',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Fetch(results, timeout)`. It returns the first value received from `results`, or `\"\", ErrTimeout` if nothing arrives within `timeout`.",
        "The test runs inside a `testing/synctest` bubble with a virtual clock, so a 5-second wait costs no real time and the result is fully deterministic.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"time"
)

var ErrTimeout = errors.New("timeout")

// Fetch returns the first value from results, or ErrTimeout after timeout.
func Fetch(results <-chan string, timeout time.Duration) (string, error) {
	// TODO: give up after timeout
	return <-results, nil
}

func main() {
	ch := make(chan string, 1)
	ch <- "hello"
	fmt.Println(Fetch(ch, time.Second))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"time"
)

var ErrTimeout = errors.New("timeout")

// Fetch returns the first value from results, or ErrTimeout after timeout.
func Fetch(results <-chan string, timeout time.Duration) (string, error) {
	select {
	case r := <-results:
		return r, nil
	case <-time.After(timeout):
		return "", ErrTimeout
	}
}

func main() {
	ch := make(chan string, 1)
	ch <- "hello"
	fmt.Println(Fetch(ch, time.Second))
}`,
      hints: [
        "You are waiting for one of two things: a value, or time running out. That is a `select`.",
        "`time.After(timeout)` returns a channel that receives once the timeout has elapsed.",
        "Return `r, nil` from the results case and `\"\", ErrTimeout` from the timer case.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
	"testing/synctest"
	"time"
)

func TestFetchInTime(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ch := make(chan string)
		go func() {
			time.Sleep(time.Second)
			ch <- "fast"
		}()
		got, err := Fetch(ch, 5*time.Second)
		if got != "fast" || err != nil {
			t.Fatalf("Fetch = %q, %v; want \\"fast\\", nil", got, err)
		}
	})
}

func TestFetchTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ch := make(chan string, 1)
		go func() {
			time.Sleep(5 * time.Second)
			ch <- "slow"
		}()
		start := time.Now()
		got, err := Fetch(ch, time.Second)
		if err != ErrTimeout {
			t.Fatalf("Fetch = %q, %v; want ErrTimeout", got, err)
		}
		if waited := time.Since(start); waited != time.Second {
			t.Fatalf("Fetch waited %v (virtual time), want exactly 1s", waited)
		}
		synctest.Sleep(5 * time.Second) // let the sender finish
	})
}`,
      },
      expectedOutputDescription: 'Both tests pass: the fast value is returned, and the slow one times out after exactly 1s of virtual time.',
    },
    {
      id: 'l4-select-timeouts-ex2',
      title: 'A deadline, not an idle timeout',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`CollectFor(in, d)` should collect values from `in` for **at most `d` in total**, then return what it has. It must also return early if `in` is closed.",
        "The current version restarts its timer on every value, so a producer that sends every 300 ms keeps it collecting forever. With values arriving at 300, 600, 900, 1200 ms... and `d = 1s`, the correct result is the first three values.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// CollectFor collects values from in for at most d in total.
// It returns early if in is closed.
func CollectFor(in <-chan int, d time.Duration) []int {
	var out []int
	for {
		select {
		case v, ok := <-in:
			if !ok {
				return out
			}
			out = append(out, v)
		case <-time.After(d):
			return out
		}
	}
}

func main() {
	in := make(chan int, 3)
	in <- 1
	in <- 2
	close(in)
	fmt.Println(CollectFor(in, time.Second))
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

// CollectFor collects values from in for at most d in total.
// It returns early if in is closed.
func CollectFor(in <-chan int, d time.Duration) []int {
	var out []int
	deadline := time.After(d)
	for {
		select {
		case v, ok := <-in:
			if !ok {
				return out
			}
			out = append(out, v)
		case <-deadline:
			return out
		}
	}
}

func main() {
	in := make(chan int, 3)
	in <- 1
	in <- 2
	close(in)
	fmt.Println(CollectFor(in, time.Second))
}`,
      hints: [
        "Case expressions are evaluated every time the select runs. How many timers does the starter create?",
        "You want one clock for the whole call, started when `CollectFor` begins.",
        "Create `deadline := time.After(d)` before the loop and use `case <-deadline:`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
	"testing/synctest"
	"time"
)

func TestCollectForDeadline(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		in := make(chan int, 10)
		go func() {
			defer close(in)
			for i := 1; i <= 10; i++ {
				time.Sleep(300 * time.Millisecond)
				in <- i
			}
		}()
		got := CollectFor(in, time.Second)
		if !slices.Equal(got, []int{1, 2, 3}) {
			t.Fatalf("CollectFor = %v, want [1 2 3] (values at 300, 600, 900 ms)", got)
		}
		synctest.Sleep(3 * time.Second) // let the producer finish
	})
}

func TestCollectForClosed(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		in := make(chan int, 2)
		in <- 7
		in <- 8
		close(in)
		if got := CollectFor(in, time.Hour); !slices.Equal(got, []int{7, 8}) {
			t.Fatalf("CollectFor on a closed channel = %v, want [7 8]", got)
		}
	})
}`,
      },
      expectedOutputDescription: 'Both tests pass: three values before the 1s deadline, and an early return on close.',
    },
  ],
  summary: [
    'A timeout is a select between the operation and a timer channel; whichever is ready first wins.',
    '`time.After` for one-offs, `NewTimer` when you need Stop/Reset, `NewTicker` for periodic work (slow receivers drop ticks).',
    'Timer channels are unbuffered since Go 1.23, unconditionally since Go 1.27: no stale values after Stop or Reset, no drain idiom.',
    '`time.After` inside a loop is an idle timeout; create the timer once before the loop for a total deadline.',
    'Abandoned workers must still be able to finish: buffer their result channel or cancel them.',
    '`testing/synctest` runs timing code on a virtual clock, so timeout tests are instant and deterministic.',
  ],
  furtherReading: [
    { title: 'Package time: NewTimer, Timer.Stop and Timer.Reset', url: 'https://pkg.go.dev/time#NewTimer', kind: 'package' },
    { title: 'Package testing/synctest', url: 'https://pkg.go.dev/testing/synctest', kind: 'package' },
    { title: 'Go by Example: Timeouts', url: 'https://gobyexample.com/timeouts', kind: 'tutorial' },
    { title: 'Go by Example: Tickers', url: 'https://gobyexample.com/tickers', kind: 'tutorial' },
    { title: 'Go 1.23 release notes: Timer changes', url: 'https://go.dev/doc/go1.23#timer-changes', kind: 'official' },
  ],
  glossary: ['select', 'channel', 'synctest', 'goroutine-leak', 'synctest-bubble', 'sd-timeout'],
  thinking: {
    model: "A timeout in a select is one more channel that becomes ready when time runs out. The real design question is what that clock measures: 'no activity for X' (re-armed every iteration) or 'the whole job within X' (set once).",
    questions: [
      'Is this an idle timeout or an overall deadline?',
      'When the timeout wins, what happens to the goroutine still doing the work?',
      'Is a new timer created on every loop iteration when one would do?',
      'Should this be a context deadline so the functions it calls can see it too?',
      'How will I test it without waiting real seconds?',
    ],
    approach: [
      'Decide idle or total; for a total deadline create the timer once, outside the loop.',
      'Make sure the worker can deliver its result without blocking (a buffer of 1) or sees cancellation.',
      'Use `time.NewTimer` or `NewTicker` when you need Stop or Reset; `time.After` for a simple one-shot wait.',
      'Prefer a context deadline when the work calls functions that accept ctx.',
      'Test in a `testing/synctest` bubble so the fake clock makes timeouts instant and exact.',
    ],
    rulesOfThumb: [
      '`time.After` inside a for-select restarts every iteration: an idle timeout, not a deadline.',
      'A timeout that abandons a worker without cancelling it is a leak with extra steps.',
      'With a recent go.mod `go` line, Stop and Reset need no channel draining; delete old drain code.',
    ],
    misconceptions: [
      {
        myth: 'When the timeout fires, the slow operation stops.',
        reality: 'The select stops waiting; the operation keeps running unless you cancel it through a context or close its resource.',
      },
    ],
    models: ['what-if-it-fails', 'short-feedback-loops'],
  },
}
