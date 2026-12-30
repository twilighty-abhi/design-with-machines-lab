import type { Lesson } from '../../../types/content.ts'
import { md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-closing-channels',
  moduleId: 'l4-m10-closing-channels',
  title: 'Closing channels',
  minutes: 12,
  objectives: [
    'Explain what close means ("no more values will be sent") and what receivers observe',
    'Decide when a channel needs to be closed at all',
    'Close safely with multiple senders by giving the close to one coordinator',
    'Avoid the two close panics without hiding them behind recover',
  ],
  skills: ['concurrency'],
  intro: md(
    "`close(ch)` records that **no more values will be sent** on `ch`. It is a message from the sender side to every receiver: values already sent are still delivered, and after that every receive returns immediately with the zero value and `ok == false`. `for v := range ch` uses exactly this to know when to stop.",
    "Close is not a cleanup duty. A channel that nobody references is garbage-collected whether it was closed or not, like any other value. You close a channel only when **receivers need to know** that the stream has ended.",
    "Close also has two sharp edges: sending on a closed channel panics, and closing a channel twice panics. Both are avoided by one rule from the ownership lesson: **only the sender closes, exactly once**. When there are several senders, a single coordinator closes after all of them are done.",
  ),
  analogy: md(
    "Closing a channel is the shop putting up \"closed\" at the door. Customers already inside are still served (buffered values are delivered). Anyone arriving afterwards sees the sign immediately instead of waiting outside. But a delivery driver who tries to bring in new stock after closing time causes an incident (a panic), and so does a second employee trying to lock a door that is already locked. That is why one person, the manager, locks up after checking every employee has finished.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'close-range', buffer: 0 } },
    caption: md(
      "**Conceptual simulation.** The sender sends 1, 2, 3 and closes. `main`'s `range` loop receives the three values and then ends because the channel is closed and drained. The comma-ok receive afterwards returns `0 false` without blocking. The final send on the closed channel panics.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concurrency', props: { scenario: 'fan-in', workers: 3 } },
      caption: md(
        "**Conceptual simulation** of the multiple-sender case: several producers send into one channel. None of them closes it; a separate goroutine waits for all of them and then closes once, which ends the consumer's loop.",
      ),
    },
  ],
  internals: md(
    "### Spec guarantees",
    "- \"For a channel `ch`, the built-in function `close(ch)` records that no more values will be sent on the channel. It is an error if `ch` is a receive-only channel.\"\n- \"Sending to or closing a closed channel causes a run-time panic. Closing the nil channel also causes a run-time panic.\"\n- \"After calling close, and after any previously sent values have been received, receive operations will return the zero value for the channel's type without blocking.\" The comma-ok form reports `false` in that case.",
    "### Memory model",
    "\"The closing of a channel is synchronized before a receive that returns a zero value because the channel is closed.\" So anything the closer wrote before `close(ch)` is visible to every goroutine whose receive observed the close. That makes close a safe **broadcast** to any number of receivers (next lesson).",
    "### What happens to waiting goroutines (gc implementation detail)",
    "`close` takes the channel lock, marks it closed and wakes **every** parked receiver (they get the zero value and `ok == false`) and every parked sender (which then panics with `send on closed channel`).",
    "### When to close",
    "- The receiver uses `range` or comma-ok to detect the end of the stream: close.\n- The receiver knows how many values to expect, or the channel is only used for a single value: closing is optional.\n- Several goroutines must be told to stop at once: close a dedicated signal channel (next lesson).\n- You want to \"free\" the channel: don't bother; the GC handles it.",
    "### The multiple-senders rule",
    "With several senders, none of them can know it is the last one. Count them with a `sync.WaitGroup` and let one extra goroutine do `wg.Wait(); close(ch)`. That goroutine is now the channel's single closer.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
	"sync"
)

// produce is one of several writers, so it never closes out.
func produce(prefix string, n int, out chan<- string) {
	for i := range n {
		out <- fmt.Sprintf("%s%d", prefix, i)
	}
}

func main() {
	out := make(chan string)

	var wg sync.WaitGroup
	for _, p := range []string{"a", "b", "c"} {
		wg.Go(func() { produce(p, 2, out) })
	}
	go func() {
		wg.Wait()  // every writer has finished...
		close(out) // ...so exactly one goroutine closes, exactly once
	}()

	var got []string
	for s := range out { // ends when out is closed and drained
		got = append(got, s)
	}
	slices.Sort(got) // the three writers interleave unpredictably
	fmt.Println(got)

	v, ok := <-out // a closed channel answers immediately
	fmt.Printf("after close: %q %v\\n", v, ok)
}`,
    expectedOutput: `[a0 a1 b0 b1 c0 c1]
after close: "" false`,
  },
  walkthrough: [
    { lines: [9, 14], text: "`produce` only sends. Its parameter type `chan<- string` would allow `close`, but because it is one of several writers it must not close." },
    { lines: [19, 22], text: "Three writers share one channel, counted by the WaitGroup." },
    { lines: [23, 26], text: "The coordinator goroutine is the channel's single closer: it closes only after `Wait` says every writer is done, so no send can ever follow the close." },
    { lines: [28, 33], text: "`range` receives all six values and stops at the close. Without the close this loop would block forever after the sixth value (and the runtime would report a deadlock)." },
    { lines: [35, 36], text: "Receiving from the closed, empty channel returns the zero value `\"\"` and `false`, without blocking." },
  ],
  mistakes: [
    {
      title: 'Every producer closes the shared channel',
      wrong: `for _, src := range sources {
	go func() {
		for _, v := range src {
			out <- v
		}
		close(out) // the second producer to finish panics
	}()
}`,
      right: `var wg sync.WaitGroup
for _, src := range sources {
	wg.Go(func() {
		for _, v := range src {
			out <- v
		}
	})
}
go func() {
	wg.Wait()
	close(out)
}()`,
      explanation: "The first producer to finish closes the channel; any other producer still sending panics with `send on closed channel`, and the next one to finish panics with `close of closed channel`. Only a coordinator that knows all writers are done may close.",
    },
    {
      title: 'A "safe close" helper with recover',
      wrong: `func safeClose(ch chan int) {
	defer func() { recover() }() // swallow "close of closed channel"
	close(ch)
}`,
      right: `type stream struct {
	ch   chan int
	once sync.Once
}

func (s *stream) Close() {
	s.once.Do(func() { close(s.ch) })
}`,
      explanation: "Recovering from a double close hides a design bug: if two parties think they own the close, one of them may also still be *sending*, and that panic is not caught. Fix the ownership. If closing from several places is genuinely part of the design (a shutdown method callable twice), make it idempotent with `sync.Once`.",
    },
    {
      title: 'Closing channels "to free memory"',
      wrong: `results := make(chan int, 1)
results <- compute()
v := <-results
close(results) // unnecessary`,
      explanation: "Unreferenced channels are garbage-collected like any other value, closed or not. Close only to tell receivers that no more values are coming. Unneeded closes add one more place that can panic when code changes later.",
    },
  ],
  bestPractices: [
    "Close only when receivers need to detect the end of the stream (range, comma-ok) or to broadcast a signal.",
    "Only the sender closes, exactly once; with several senders, a coordinator closes after a WaitGroup.",
    "Prefer `defer close(out)` in single-writer goroutines so every return path closes.",
    "Fix ownership instead of recovering from close panics; use sync.Once only when idempotent close is part of the API.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A function creates a channel, uses it for one value, and returns. Must it close the channel to avoid a memory leak?',
      options: [
        'Yes, unclosed channels are never garbage-collected',
        'No; an unreferenced channel is collected whether or not it was closed',
        'Yes, otherwise a goroutine is leaked',
        'Only buffered channels must be closed',
      ],
      answer: 1,
      explanation: "Closing is a signal to receivers, not resource cleanup. (Goroutines *blocked on* a channel are a different matter: they leak if nobody ever wakes them.)",
    },
    {
      kind: 'predict',
      prompt: 'Close after two buffered sends. What does this print?',
      code: `package main

import "fmt"

func main() {
	ch := make(chan int, 2)
	ch <- 1
	ch <- 2
	close(ch)
	sum := 0
	for v := range ch {
		sum += v
	}
	v, ok := <-ch
	fmt.Println(sum, v, ok)
}`,
      answer: '3 0 false',
      explanation: "Values sent before close are still delivered: the range sums 1 and 2 and stops. The receive afterwards returns 0, false immediately.",
    },
    {
      kind: 'findbug',
      prompt: 'Depending on timing, this program panics with "send on closed channel" or "close of closed channel" (or exits before the other workers run). Click the line that should not be there.',
      code: `func main() {
	out := make(chan int)
	var wg sync.WaitGroup
	for i := range 3 {
		wg.Go(func() {
			out <- i
			close(out)
		})
	}
	go func() {
		wg.Wait()
	}()
	for v := range out {
		fmt.Println(v)
	}
}`,
      bugLines: [7],
      explanation: "Each worker closes the shared channel after its send, so the other workers' sends (or closes) panic. Remove line 7 and close in the coordinator goroutine after `wg.Wait()`.",
    },
    {
      kind: 'mcq',
      prompt: 'What happens to goroutines blocked **sending** on a channel when another goroutine closes it?',
      options: [
        'They keep waiting for a receiver',
        'They are woken and panic with "send on closed channel"',
        'Their values are discarded silently',
        'The close blocks until they finish',
      ],
      answer: 1,
      explanation: "Close wakes every waiting sender, and each of them panics. That is why the closer must be sure no send can still happen.",
    },
  ],
  exercises: [
    {
      id: 'l4-closing-channels-ex1',
      title: 'Merge without double close',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Merge(lists...)` should send every number from every list into one channel from one goroutine per list, and return them all (sorted). It currently panics: every producer closes the shared channel.",
        "Fix it so the channel is closed exactly once, after all producers have finished.",
      ),
      starter: `package main

import (
	"fmt"
	"slices"
)

// Merge collects every number of every list through one channel.
func Merge(lists ...[]int) []int {
	out := make(chan int)
	for _, list := range lists {
		go func() {
			for _, v := range list {
				out <- v
			}
			close(out) // BUG
		}()
	}
	var all []int
	for v := range out {
		all = append(all, v)
	}
	slices.Sort(all)
	return all
}

func main() {
	fmt.Println(Merge([]int{3, 1}, []int{2}, []int{5, 4}))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
	"sync"
)

// Merge collects every number of every list through one channel.
func Merge(lists ...[]int) []int {
	out := make(chan int)
	var wg sync.WaitGroup
	for _, list := range lists {
		wg.Go(func() {
			for _, v := range list {
				out <- v
			}
		})
	}
	go func() {
		wg.Wait()
		close(out)
	}()
	var all []int
	for v := range out {
		all = append(all, v)
	}
	slices.Sort(all)
	return all
}

func main() {
	fmt.Println(Merge([]int{3, 1}, []int{2}, []int{5, 4}))
}`,
      hints: [
        "Producers must not close: none of them knows whether the others are done.",
        "Count the producers with a `sync.WaitGroup` (`wg.Go`).",
        "Start one more goroutine that does `wg.Wait()` and then `close(out)`, before the `range` loop.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestMerge(t *testing.T) {
	got := Merge([]int{5, 1}, []int{}, []int{4, 2, 3}, []int{0})
	if want := []int{0, 1, 2, 3, 4, 5}; !slices.Equal(got, want) {
		t.Fatalf("Merge = %v, want %v", got, want)
	}
	if got := Merge(); len(got) != 0 {
		t.Fatalf("Merge() = %v, want empty", got)
	}
	for range 50 {
		if got := Merge([]int{1}, []int{2}, []int{3}); !slices.Equal(got, []int{1, 2, 3}) {
			t.Fatalf("Merge = %v, want [1 2 3]", got)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestMerge` passes; `main` prints `[1 2 3 4 5]`.',
    },
  ],
  summary: [
    '`close(ch)` means "no more values": buffered values are still delivered, then receives return the zero value with ok == false.',
    'Closing is a signal, not cleanup; unreferenced channels are garbage-collected anyway.',
    'Send on a closed channel and close of a closed (or nil) channel panic; close wakes all waiting receivers and makes waiting senders panic.',
    'Only the sender closes, once; with several senders, a coordinator closes after a WaitGroup.',
  ],
  furtherReading: [
    { title: 'Language spec: Close', url: 'https://go.dev/ref/spec#Close', kind: 'spec' },
    { title: 'A Tour of Go: Range and Close', url: 'https://go.dev/tour/concurrency/4', kind: 'tutorial' },
    { title: 'Go Concurrency Patterns: Pipelines and cancellation', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
    { title: 'Go by Example: Closing Channels', url: 'https://gobyexample.com/closing-channels', kind: 'tutorial' },
  ],
  glossary: ['close-channel', 'channel', 'waitgroup', 'sync-once', 'panic'],
  thinking: {
    model: "`close` is a message from the sending side: 'no more values, ever'. It is not cleanup and frees nothing. Close only when a receiver needs to know the stream ended, and only from the one place that knows no further send can happen.",
    questions: [
      'Does any receiver need to detect the end (a range loop, a comma-ok check)? If not, why close?',
      'Who knows for certain that every send has finished?',
      'With several senders, what waits for all of them before the close?',
      'Could close run twice, or while a send is still pending?',
    ],
    approach: [
      'Decide whether end-of-stream needs signalling at all.',
      "Find the single point after all sends: the lone sender's `defer close`, or a coordinator after `wg.Wait()`.",
      'Put the close there and nowhere else.',
      'Stress it with many senders under `-race` to flush out a stray close.',
    ],
    rulesOfThumb: [
      'An unreachable channel is garbage collected whether or not it was closed; closing is about signalling.',
      'Several producers: `wg.Wait()` then `close`, in one dedicated goroutine.',
      "A 'safe close' helper built on recover hides an ownership bug instead of fixing it.",
    ],
    misconceptions: [
      {
        myth: 'You must always close a channel when you are done with it.',
        reality: 'Close only when receivers need the end-of-stream signal; leaving a channel open is otherwise fine.',
      },
    ],
    models: ['one-owner-per-resource', 'invariants-first'],
  },
}
