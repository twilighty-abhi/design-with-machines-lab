import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

export const lesson: Lesson = {
  id: 'l4-range-channels',
  moduleId: 'l4-m11-range-channels',
  title: 'Ranging over a channel',
  minutes: 12,
  objectives: [
    'Consume every value from a channel with `for v := range ch`',
    'Explain exactly when a range loop over a channel ends',
    'Write a generator: a function that returns a channel and closes it when done',
    'Recognize the deadlock (or leak) caused by a producer that never closes',
  ],
  skills: ['concurrency'],
  intro: md(
    "Most channels carry a *stream*: a producer sends values until it runs out, and a consumer handles each one. Writing that consumer by hand means a loop with a comma-ok receive and a `break`. Go gives the pattern its own syntax: `for v := range ch` receives values one at a time until the channel is **closed and drained**.",
    "The loop is only as good as its termination signal. A range loop over a channel has no idea how many values are coming; it ends only when the producer calls `close`. Forget the `close` and the consumer waits forever: either the runtime kills the program with a deadlock error, or (in a bigger program) a goroutine silently leaks. This lesson is about getting that contract right.",
  ),
  analogy: md(
    "Picture a conveyor belt from a kitchen to a dining room. The waiter (the range loop) takes each plate as it arrives. The waiter does not know how many dishes the order has; they stop only when the chef puts a \"kitchen closed\" sign on the belt. Plates already on the belt still get served. If the chef goes home without putting up the sign, the waiter stands at the belt forever.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'close-range', buffer: 0 } },
    caption: md(
      "**Conceptual simulation** (not real execution). A sender goroutine sends 1, 2, 3 and then calls `close(ch)`. main's `for v := range ch` receives each value, then ends once the channel is closed and empty. The receive after the loop returns the zero value with `ok == false`, and the final send panics because the channel is closed.",
      "Set the buffer to 2 or 3: the sender can now run ahead and even close the channel while values are still queued. The range loop still receives every queued value before it stops, because close never discards buffered values.",
    ),
  },
  internals: md(
    "### Spec guarantee",
    "- For a channel, range produces \"the successive values sent on the channel until the channel is closed\". Buffered values sent before `close` are all delivered.\n- Range over a channel allows **at most one** iteration variable (the value). There is no index.\n- If the channel is `nil`, the range blocks forever.\n- Range is allowed on any channel you can receive from: `chan T` and `<-chan T`, but not a send-only `chan<- T`.",
    "### What the compiler does (gc implementation detail)",
    "A range over a channel is lowered to the comma-ok receive loop you would otherwise write yourself:",
    fence(`for {
	v, ok := <-ch // runtime.chanrecv2 in the gc runtime
	if !ok {
		break // closed and drained
	}
	// loop body uses v
}`),
    "There is no extra machinery: each iteration is one ordinary receive, so everything you learned about blocking receives applies. While the channel is empty and open, the goroutine running the loop is parked on the channel's wait queue and costs no CPU.",
    "### Who closes",
    "Since only the sender knows when the stream ends, **the sender closes**. A generator function usually starts a goroutine with `defer close(ch)` as its first line, so the channel is closed on every return path, even if the producer returns early.",
  ),
  deepDive: md(
    "### Range over a channel vs range over a function",
    "Since Go 1.23 you can also range over iterator functions (`iter.Seq[T]`). A generator that only exists to feed a loop in the same goroutine is often simpler as an iterator: no goroutine, no channel, no close, and stopping early (`break`) is handled for you. Use a channel when the producer genuinely runs concurrently: it does I/O, it is slow, or several consumers share the stream.",
    "### Why breaking out of a range loop can leak",
    "If the consumer `break`s or returns early, the range loop stops receiving, but the producer does not know. Its next send on an unbuffered channel blocks forever and the producer goroutine leaks (it is never collected). The fix is a cancellation signal the producer selects on, covered in the select and pipeline-cancellation lessons.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// countdown returns a channel that yields from, from-1, ..., 1 and is then closed.
func countdown(from int) <-chan int {
	ch := make(chan int)
	go func() {
		defer close(ch) // the producer owns the channel, so it closes it
		for i := from; i > 0; i-- {
			ch <- i
		}
	}()
	return ch
}

func main() {
	for n := range countdown(3) {
		fmt.Println(n)
	}
	fmt.Println("liftoff")

	words := make(chan string, 3)
	words <- "go"
	words <- "is"
	words <- "fun"
	close(words) // buffered values survive close

	total := 0
	for w := range words {
		total += len(w)
	}
	fmt.Println("letters:", total, "left in buffer:", len(words))
}`,
    expectedOutput: `3
2
1
liftoff
letters: 7 left in buffer: 0`,
  },
  walkthrough: [
    { lines: [5, 15], text: "`countdown` is a **generator**: it makes a channel, starts a goroutine that sends into it, and returns immediately. The return type `<-chan int` is receive-only, so callers can range over it but not send or close (directional types get their own lesson in module 13)." },
    { lines: [9, 9], text: "`defer close(ch)` runs when the goroutine's function returns, after the last send. This is what will end the consumer's loop." },
    { lines: [18, 20], text: "The range loop receives 3, 2, 1. Each receive blocks until the producer sends (the channel is unbuffered), so producer and consumer move in lock-step. After 1, the producer returns, the deferred close runs, and the next receive reports \"closed\": the loop ends." },
    { lines: [23, 27], text: "A buffered channel with capacity 3 can hold all three words without any receiver, so main can send them itself and then close. Closing does not throw the queued values away." },
    { lines: [29, 33], text: "The range loop drains all three buffered values (2 + 2 + 3 = 7 letters) and only then stops. `len(words)` is 0: the buffer is empty." },
  ],
  mistakes: [
    {
      title: 'The producer never closes the channel',
      wrong: `ch := make(chan int)
go func() {
	for i := 1; i <= 3; i++ {
		ch <- i
	}
	// no close(ch)
}()
for v := range ch {
	fmt.Println(v)
}`,
      right: `ch := make(chan int)
go func() {
	defer close(ch)
	for i := 1; i <= 3; i++ {
		ch <- i
	}
}()
for v := range ch {
	fmt.Println(v)
}`,
      explanation: md(
        "The loop prints 1, 2, 3, then waits for a fourth value that never comes. Here main is the only goroutine left, so the runtime notices and crashes:",
        fence(`fatal error: all goroutines are asleep - deadlock!

goroutine 1 [chan receive]:
main.main()`, 'text'),
        "In a server, other goroutines are alive, so there is **no** crash: the consumer goroutine just blocks forever and leaks. Make `defer close(ch)` the first line of the producer goroutine.",
      ),
    },
    {
      title: 'Expecting an index from range over a channel',
      wrong: `for i, v := range ch {
	fmt.Println(i, v)
}`,
      right: `i := 0
for v := range ch {
	fmt.Println(i, v)
	i++
}`,
      explanation: md(
        "Channels have no positions, so range yields only the value. The compiler rejects the two-variable form:",
        fence(`./main.go:7:9: range over ch (variable of type chan int) permits only one iteration variable`, 'text'),
      ),
    },
    {
      title: 'Closing from the consumer side',
      wrong: `for v := range ch {
	if v == 0 {
		close(ch) // consumer "stops" the producer
		break
	}
}`,
      right: `done := make(chan struct{})
// consumer: close(done) to ask the producer to stop;
// producer: select on done, then close(ch) itself.`,
      explanation: "If the producer sends again after the consumer closed the channel, the program crashes with `panic: send on closed channel`. Closing is the sender's job. To ask a producer to stop early, give it a separate `done` channel (or a `context.Context`) that it watches.",
    },
    {
      title: 'Breaking out early and abandoning the producer',
      wrong: `for v := range countdown(1_000) {
	if v == 990 {
		break // producer is still blocked on its next send
	}
}`,
      right: `// either consume everything, or give the producer a way to stop:
// see the select and pipeline-cancellation lessons.`,
      explanation: "No error is reported. The producer goroutine is stuck forever on `ch <- i` because nobody will receive again: a goroutine leak. In a long-running program each early break leaks another goroutine and its stack.",
    },
  ],
  bestPractices: [
    "Use `for v := range ch` whenever you consume a stream until it ends; it is the idiomatic form of the comma-ok loop.",
    "The goroutine that sends is the one that closes. Put `defer close(ch)` at the top of the producer goroutine.",
    "Return `<-chan T` from generator functions so callers cannot send on or close the channel.",
    "If consumers may stop early, design in a cancellation signal from the start; a bare generator leaks when abandoned.",
    "For a producer that runs in the same goroutine as its consumer, prefer an iterator function (Go 1.23+) over a goroutine and channel.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Values are buffered before the channel is closed. What does this print?',
      code: `package main

import "fmt"

func main() {
	ch := make(chan int, 4)
	ch <- 10
	ch <- 20
	close(ch)
	sum := 0
	for v := range ch {
		sum += v
	}
	v, ok := <-ch
	fmt.Println(sum, v, ok)
}`,
      answer: '30 0 false',
      explanation: "close does not discard buffered values, so the loop receives 10 and 20 and then ends. A receive from a closed, empty channel returns immediately with the zero value and `ok == false`.",
    },
    {
      kind: 'mcq',
      prompt: 'When does `for v := range ch` stop?',
      options: [
        'When the channel buffer becomes empty',
        'When the channel has been closed and every value sent before the close has been received',
        'Immediately when another goroutine calls close(ch), dropping any buffered values',
        'After cap(ch) iterations',
      ],
      answer: 1,
      explanation: "The loop ends only once the channel is closed **and** drained. An empty but open channel makes the loop block, waiting for more values.",
    },
    {
      kind: 'findbug',
      prompt: 'This program prints 1 2 3 and then crashes with `all goroutines are asleep - deadlock!`. Click the line where the fix belongs.',
      code: `func main() {
	ch := make(chan int)
	go func() {
		for i := 1; i <= 3; i++ {
			ch <- i
		}
	}()
	for v := range ch {
		fmt.Println(v)
	}
}`,
      bugLines: [3, 7],
      explanation: "The producer goroutine returns without calling `close(ch)`, so the range loop waits for a fourth value forever. Add `defer close(ch)` at the start of the goroutine (or `close(ch)` after the for loop).",
    },
    {
      kind: 'mcq',
      prompt: 'What happens when you range over a `nil` channel (`var ch chan int`)?',
      options: [
        'The loop runs zero times',
        'It panics: range over nil channel',
        'It blocks forever',
        'It is a compile error',
      ],
      answer: 2,
      explanation: "Receiving from a nil channel blocks forever, and range is just repeated receives. If nothing else can run, the runtime reports a deadlock; otherwise the goroutine leaks.",
    },
  ],
  exercises: [
    {
      id: 'l4-range-channels-ex1',
      title: 'A squares generator',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Finish `Squares(n)`. It must return a channel that yields `1*1, 2*2, ..., n*n` in order and is then **closed**, so a caller can simply write `for v := range Squares(n)`.",
        "The starter already sends the right values, but a range loop over it never ends. The test fails if the channel is not closed within 2 seconds. `Squares(0)` must return a channel that is closed without sending anything.",
      ),
      starter: `package main

import "fmt"

// Squares returns a channel that yields 1, 4, 9, ..., n*n and is then closed.
func Squares(n int) <-chan int {
	ch := make(chan int)
	go func() {
		// TODO: make sure ch is closed when the goroutine is done
		for i := 1; i <= n; i++ {
			ch <- i * i
		}
	}()
	return ch
}

func main() {
	for v := range Squares(4) {
		fmt.Println(v)
	}
}`,
      solution: `package main

import "fmt"

// Squares returns a channel that yields 1, 4, 9, ..., n*n and is then closed.
func Squares(n int) <-chan int {
	ch := make(chan int)
	go func() {
		defer close(ch)
		for i := 1; i <= n; i++ {
			ch <- i * i
		}
	}()
	return ch
}

func main() {
	for v := range Squares(4) {
		fmt.Println(v)
	}
}`,
      hints: [
        "Who knows when there are no more values? Only the goroutine doing the sending.",
        "Call `close(ch)` after the for loop inside the goroutine.",
        "Idiomatic form: `defer close(ch)` as the first statement of the goroutine.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
	"time"
)

func collect(t *testing.T, ch <-chan int) []int {
	t.Helper()
	var got []int
	timeout := time.After(2 * time.Second)
	for {
		select {
		case v, ok := <-ch:
			if !ok {
				return got
			}
			got = append(got, v)
		case <-timeout:
			t.Fatalf("channel was not closed: received %v and then nothing for 2s", got)
		}
	}
}

func TestSquares(t *testing.T) {
	if got := collect(t, Squares(4)); !slices.Equal(got, []int{1, 4, 9, 16}) {
		t.Fatalf("Squares(4) yielded %v, want [1 4 9 16]", got)
	}
	if got := collect(t, Squares(0)); len(got) != 0 {
		t.Fatalf("Squares(0) yielded %v, want nothing", got)
	}
}`,
      },
      expectedOutputDescription: '`TestSquares` passes: the right values, and the channel is closed afterwards.',
    },
  ],
  summary: [
    '`for v := range ch` receives until the channel is closed and drained; it is shorthand for a comma-ok receive loop.',
    'Range over a channel takes exactly one iteration variable; ranging over a nil channel blocks forever.',
    'close does not discard buffered values: the loop still receives them before ending.',
    'The sender closes, ideally with `defer close(ch)` at the top of the producer goroutine.',
    'A missing close is a deadlock (if nothing else runs) or a silent goroutine leak (if something does).',
  ],
  furtherReading: [
    { title: 'Language spec: For statements with range clause', url: 'https://go.dev/ref/spec#For_range', kind: 'spec' },
    { title: 'A Tour of Go: Range and Close', url: 'https://go.dev/tour/concurrency/4', kind: 'tutorial' },
    { title: 'Go by Example: Range over Channels', url: 'https://gobyexample.com/range-over-channels', kind: 'tutorial' },
    { title: 'Go Concurrency Patterns: Pipelines and cancellation', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
  ],
  glossary: ['channel', 'close-channel', 'nil-channel', 'deadlock', 'goroutine-leak', 'range'],
  thinking: {
    model: '`for v := range ch` ends on one condition only: the channel is closed and drained. So every range loop over a channel is a promise someone else must keep: the producer has to close.',
    questions: [
      'Who closes this channel, and does that happen on every path, including errors?',
      'If the consumer breaks out early, what happens to a producer still trying to send?',
      'Is range the right shape, or must the loop also watch cancellation or a timer (a for-select)?',
    ],
    approach: [
      'Find the close that ends the loop; if you cannot find it, the loop never ends.',
      'Check the producer defers the close so error paths close too.',
      'If the consumer can stop early, give the producer a done or context case on its sends.',
      'If the loop must react to anything besides values, switch to a for-select.',
    ],
    rulesOfThumb: [
      "A generator's goroutine starts with `defer close(out)`.",
      'Ranging over a nil channel blocks forever.',
      'Breaking out of a range loop is only safe if the producer can also stop.',
    ],
    misconceptions: [
      {
        myth: 'A range loop stops when the channel is empty.',
        reality: 'An empty open channel just blocks; range ends only after close, once buffered values are drained.',
      },
    ],
    models: ['one-owner-per-resource', 'run-it-in-your-head'],
  },
}
