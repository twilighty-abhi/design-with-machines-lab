import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-done-channels',
  moduleId: 'l4-m10-closing-channels',
  title: 'Broadcast with a closed channel',
  minutes: 10,
  objectives: [
    'Use close(done) to signal any number of goroutines at once',
    'Explain why closing broadcasts while a send only wakes one receiver',
    'Make a goroutine that is blocked on a send also listen for done, so it cannot leak',
    'Recognize the done channel as the mechanism behind context.Context cancellation',
  ],
  skills: ['concurrency'],
  intro: md(
    "A send on a channel is received by **one** goroutine. Closing a channel is observed by **every** goroutine that receives from it, now or later: each receive returns immediately. That makes `close` a **broadcast**, and the idiom built on it is the *done channel*: `done := make(chan struct{})`, handed to every goroutine that must be able to stop, and closed once when it is time to stop.",
    "Workers check it with `select`, which waits on several channel operations and proceeds with whichever is ready first (module 12 covers it in depth). A worker that does `select { case out <- v: case <-done: return }` can never get stuck on a send that nobody will receive anymore, because the closed `done` is always ready.",
    "This is the most important leak-prevention tool in Go. `context.Context`, which you'll meet later in this level, is built on the same idea: its `Done()` method returns a channel that is closed on cancellation.",
  ),
  analogy: md(
    "A send is a phone call: one person picks up. Closing a channel is the fire alarm: everybody in the building hears it at once, and anyone who walks in later still sees the flashing lights. You don't phone every worker to tell them to leave; you pull the alarm once.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'done-broadcast', workers: 3 } },
    caption: md(
      "**Conceptual simulation.** Three workers loop on `select { case <-done: return; case j := <-jobs: ... }`. Each job is received by exactly one worker. Once the jobs are done, every worker is parked in its `select`; then main calls `close(done)` **once**, and the event log shows that single close waking all three in the same step. Change the worker count: one close is still enough.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concurrency', props: { scenario: 'close-range', buffer: 0 } },
      caption: md(
        "**Conceptual simulation.** Focus on the end of the run: once the channel is closed and drained, the comma-ok receive returns `0 false` *immediately*. A done channel uses exactly this property: every receiver, however many and whenever they look, sees the close without blocking.",
      ),
    },
  ],
  internals: md(
    "### Why close broadcasts",
    "**Spec:** after `close` (and after buffered values are drained), receive operations \"return the zero value for the channel's type without blocking\". That is true for every receiver and for every future receive, so one close reaches all of them. **Memory model:** the close is synchronized before each receive that observes it, so data written before `close(done)` is visible to every goroutine that sees `done` closed.",
    "**gc implementation detail:** `close` wakes every goroutine parked on the channel in one operation.",
    "### Why chan struct{}",
    "The done channel carries no data, only the event. `struct{}` has size zero, so `chan struct{}` documents \"signal only\" and costs nothing per element. (`chan bool` works but invites the question of what `false` would mean.)",
    "### The shape of a stoppable worker",
    fence(`func worker(done <-chan struct{}, jobs <-chan Job, out chan<- Result) {
	for {
		select {
		case <-done:
			return // asked to stop
		case j, ok := <-jobs:
			if !ok {
				return // no more jobs
			}
			select {
			case out <- process(j):
			case <-done:
				return // nobody will read the result: don't block forever
			}
		}
	}
}`),
    "Every blocking operation in the worker is paired with `<-done`. That is what guarantees it exits once `done` is closed.",
    "### Finding the goroutines you forgot",
    "Goroutines blocked forever on a channel nobody will touch again are leaks. Go 1.27 made the `goroutineleak` profile generally available (`runtime/pprof`, `/debug/pprof/goroutineleak`): it uses the garbage collector to report goroutines blocked on channels or locks that no running goroutine can reach.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
)

func worker(id int, done <-chan struct{}, out chan<- int) {
	for n := 0; ; n++ {
		select {
		case out <- id*100 + n: // produce...
		case <-done: // ...until told to stop
			return
		}
	}
}

func main() {
	// 1. A closed channel releases every waiting goroutine at once.
	start := make(chan struct{})
	var ready sync.WaitGroup
	released := make([]bool, 4)
	for i := range 4 {
		ready.Go(func() {
			<-start // wait until start is closed
			released[i] = true
		})
	}
	close(start) // one close, four wake-ups
	ready.Wait()
	fmt.Println("released:", released)

	// 2. A done channel stops workers that would otherwise run forever.
	done := make(chan struct{})
	out := make(chan int)
	var wg sync.WaitGroup
	for id := 1; id <= 3; id++ {
		wg.Go(func() { worker(id, done, out) })
	}
	received := 0
	for range 5 {
		<-out
		received++
	}
	close(done) // broadcast: every worker's select sees it
	wg.Wait()   // returns only because all three workers exited
	fmt.Println("received", received, "values; all workers stopped")
}`,
    expectedOutput: `released: [true true true true]
received 5 values; all workers stopped`,
  },
  walkthrough: [
    { lines: [19, 28], text: "Four goroutines wait on `<-start`. Nothing has been sent on `start`, and nothing ever will be. (Any goroutine that reaches the receive before the close parks there; one scheduled after the close passes straight through. Either way none can get past it before `close`.)" },
    { lines: [29, 31], text: "`close(start)` wakes all four at once; each receive returns immediately. Sending one value would have woken only one of them." },
    { lines: [8, 16], text: "Each worker loops forever, producing numbers. Its send is paired with `<-done` in a `select`, so it can always stop, even while nobody is receiving from `out`." },
    { lines: [33, 44], text: "`main` takes five values, then stops listening. Without a done channel the workers would block on `out <- ...` forever: three leaked goroutines." },
    { lines: [45, 47], text: "`close(done)` is seen by all three workers' `select`s. They return, so `wg.Wait()` completes. The fact that this line prints at all proves every worker stopped." },
  ],
  mistakes: [
    {
      title: 'Sending a value to signal "stop" to many goroutines',
      wrong: `for range workers {
	go worker(quit)
}
quit <- struct{}{} // only ONE worker receives this`,
      right: `for range workers {
	go worker(done)
}
close(done) // every worker sees it, now and later`,
      explanation: "A send is consumed by exactly one receiver; the other workers keep running (and with an unbuffered channel the send may even block). Closing reaches all of them, including workers that check `done` later.",
    },
    {
      title: 'Checking done only between items, not while blocked',
      wrong: `for {
	select {
	case <-done:
		return
	default:
	}
	out <- produce() // may block forever after the reader is gone
}`,
      right: `for {
	select {
	case out <- produce():
	case <-done:
		return
	}
}`,
      explanation: "The worker only notices `done` when it gets back to the top of the loop, but it is stuck in the send first. Put `<-done` in the same `select` as every operation that can block.",
    },
    {
      title: 'Closing done from more than one place',
      wrong: `func (s *Server) Stop() {
	close(s.done) // second call: panic: close of closed channel
}`,
      right: `func (s *Server) Stop() {
	s.stopOnce.Do(func() { close(s.done) })
}`,
      explanation: "A stop method is often called from several places (a signal handler, a test cleanup, an error path). Closing twice panics, so guard the close with a `sync.Once`. This is the case where idempotent close is part of the API.",
    },
  ],
  bestPractices: [
    "Use `done := make(chan struct{})` and `close(done)` to signal any number of goroutines at once.",
    "Pair every blocking send or receive in a long-lived goroutine with `case <-done:` in a `select`.",
    "Have one owner close done, once; if stopping can be requested repeatedly, wrap the close in sync.Once.",
    "Prefer context.Context for cancellation across API boundaries; it is a done channel with deadlines and reasons attached.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Five goroutines block on `<-quit`. What wakes all five?',
      options: [
        '`quit <- struct{}{}` once',
        '`close(quit)`',
        'Setting `quit = nil`',
        'Calling runtime.Gosched()',
      ],
      answer: 1,
      explanation: "A close is observed by every receiver. A single send wakes exactly one; assigning nil to the variable changes nothing for goroutines already blocked on the channel.",
    },
    {
      kind: 'predict',
      prompt: 'Late receivers still see the close. What does this print?',
      code: `package main

import "fmt"

func main() {
	done := make(chan struct{})
	close(done)
	count := 0
	for range 3 {
		select {
		case <-done:
			count++
		default:
		}
	}
	_, ok := <-done
	fmt.Println(count, ok)
}`,
      answer: '3 false',
      explanation: "Every receive from the closed channel is ready immediately, so all three selects take the `done` case. The final comma-ok receive reports `false` because the channel is closed.",
    },
    {
      kind: 'findbug',
      prompt: 'After `stop()`, two of the three workers keep running. Click the line that is wrong.',
      code: `var quit = make(chan struct{})

func stop() {
	quit <- struct{}{}
}

func worker() {
	for {
		select {
		case <-quit:
			return
		default:
			doWork()
		}
	}
}`,
      bugLines: [4],
      explanation: "A send is received by only one worker. Use `close(quit)` to broadcast to all of them (guarded by `sync.Once` if `stop` can be called more than once).",
    },
    {
      kind: 'mcq',
      prompt: 'Why is `chan struct{}` the conventional type for a done channel?',
      options: [
        'It is the only type that can be closed',
        'Its element type has size zero and makes clear the channel carries a signal, not data',
        'It is faster to close than other channel types',
        'It cannot be nil',
      ],
      answer: 1,
      explanation: "Any channel can be closed; `struct{}` just documents intent and costs nothing per element.",
    },
  ],
  exercises: [
    {
      id: 'l4-done-channels-ex1',
      title: 'A generator you can stop',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Naturals(done)`: return a channel that yields 0, 1, 2, ... for as long as the caller wants. When `done` is closed, the generator goroutine must **stop and close its output channel**, even if it is blocked trying to send.",
        "The test takes five values, closes `done`, then checks that the output channel gets closed and no goroutine is left behind.",
      ),
      starter: `package main

import "fmt"

// Naturals yields 0, 1, 2, ... until done is closed, then closes its channel.
func Naturals(done <-chan struct{}) <-chan int {
	out := make(chan int)
	go func() {
		// TODO: stop when done is closed, and close out on the way out.
		_ = done
		for n := 0; ; n++ {
			out <- n
		}
	}()
	return out
}

func main() {
	done := make(chan struct{})
	nums := Naturals(done)
	for range 3 {
		fmt.Println(<-nums)
	}
	close(done)
}`,
      solution: `package main

import "fmt"

// Naturals yields 0, 1, 2, ... until done is closed, then closes its channel.
func Naturals(done <-chan struct{}) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for n := 0; ; n++ {
			select {
			case out <- n:
			case <-done:
				return
			}
		}
	}()
	return out
}

func main() {
	done := make(chan struct{})
	nums := Naturals(done)
	for range 3 {
		fmt.Println(<-nums)
	}
	close(done)
}`,
      hints: [
        "Wrap the send in a `select` with two cases: `case out <- n:` and `case <-done:`.",
        "In the `done` case, `return` from the goroutine.",
        "Add `defer close(out)` at the top of the goroutine so the channel is closed on every exit.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"runtime"
	"testing"
	"time"
)

func TestNaturals(t *testing.T) {
	base := runtime.NumGoroutine()
	done := make(chan struct{})
	nums := Naturals(done)
	for want := range 5 {
		if got := <-nums; got != want {
			t.Fatalf("value %d = %d", want, got)
		}
	}
	close(done)
	timeout := time.After(2 * time.Second)
drain:
	for {
		select {
		case _, ok := <-nums:
			if !ok {
				break drain
			}
		case <-timeout:
			t.Fatal("output channel was not closed after done was closed")
		}
	}
	deadline := time.Now().Add(2 * time.Second)
	for runtime.NumGoroutine() > base {
		if time.Now().After(deadline) {
			t.Fatal("generator goroutine is still running")
		}
		time.Sleep(time.Millisecond)
	}
}`,
      },
      expectedOutputDescription: '`TestNaturals` passes; `main` prints `0`, `1`, `2`.',
    },
  ],
  summary: [
    'A send wakes one receiver; a close is seen by every current and future receiver, so close(done) is a broadcast.',
    'Use `chan struct{}` for signals, and close it exactly once (sync.Once if stop can be called repeatedly).',
    'Pair every blocking operation in a long-lived goroutine with `case <-done:` so it can always exit.',
    'context.Context cancellation is built on the same closed-channel broadcast; Go 1.27\'s goroutineleak profile helps find goroutines that never got the signal.',
  ],
  furtherReading: [
    { title: 'Go Concurrency Patterns: Pipelines and cancellation (explicit cancellation)', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
    { title: 'The Go Memory Model: Channel communication', url: 'https://go.dev/ref/mem#chan', kind: 'spec' },
    { title: 'Go Concurrency Patterns: Context', url: 'https://go.dev/blog/context', kind: 'blog' },
    { title: 'Go 1.27 release notes (goroutine leak profile)', url: 'https://go.dev/doc/go1.27', kind: 'official' },
  ],
  glossary: ['close-channel', 'goroutine-leak', 'select', 'context', 'sync-once'],
  thinking: {
    model: 'A send wakes one receiver; a close wakes every receiver, now and later. That makes `close(done)` a one-shot broadcast any number of goroutines can watch, and it is the idea underneath `ctx.Done()`.',
    questions: [
      "How many goroutines need to hear 'stop'? More than one means close, not send.",
      'Does every operation that can block in those goroutines also select on done?',
      'Who closes done, and could that happen twice?',
      'Should this be a `context.Context` rather than a hand-rolled channel?',
    ],
    approach: [
      'Make done a `chan struct{}` owned by whoever decides to stop.',
      'In each worker, add a `<-done` case to every select that might block, sends included.',
      "Close it exactly once: guard with `sync.Once` if several paths can stop, or use context's cancel, which is safe to call repeatedly.",
      'Prove the goroutines exited by checking goroutine counts after stopping.',
    ],
    rulesOfThumb: [
      'Signals use `chan struct{}`: nobody sends on it and it carries no data.',
      'In application code prefer `context.Context`: the same mechanism plus deadlines, causes and propagation.',
      'A worker that checks done only between items can still hang on a blocked send.',
    ],
    misconceptions: [
      {
        myth: 'To stop N goroutines, send N values on a quit channel.',
        reality: 'That needs an exact N and the sends can block; one close reaches everyone, including goroutines started later.',
      },
    ],
    models: ['share-by-communicating', 'what-if-it-fails'],
  },
}
