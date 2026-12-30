import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-send-receive-rules',
  moduleId: 'l4-m09-send-receive',
  title: 'Send and receive rules',
  minutes: 12,
  objectives: [
    'Predict whether a send, receive or close blocks, proceeds or panics for nil, open and closed channels',
    'Use the comma-ok receive to tell a real value from "channel closed"',
    'Explain that a send copies the value, and what that means for pointers and slices',
    'Recognize the exact panic messages for channel misuse',
  ],
  skills: ['concurrency'],
  intro: md(
    "Channels have a small number of rules, and nearly every channel bug is one of them being forgotten. Whether an operation blocks, proceeds or panics depends on just two facts: the channel's **state** (nil, open, or closed) and, for open channels, its **buffer** (empty, has room, full).",
    "This lesson puts all the cases in one table and shows each of them happening in a real program. Two more tools come with it: the **comma-ok receive** `v, ok := <-ch`, which tells you whether `v` is a real value or the zero value of a closed channel, and the fact that every send **copies** the value into the channel.",
  ),
  analogy: md(
    "Think of a mail slot. A nil channel is a wall with a slot painted on it: you can stand there forever, nothing goes through. An open channel is a working slot (with or without a mailbox behind it). A closed channel is a slot with a \"no more mail\" sign: the remaining letters can still be collected, after which you get empty envelopes marked \"closed\", and trying to push a new letter in is a serious error (a panic).",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'close-range', buffer: 2 } },
    caption: md(
      "**Conceptual simulation** touching most of the table: sends into a buffer, `range` draining it, a comma-ok receive on the closed, empty channel returning `0 false` without blocking, and finally a send on the closed channel, which panics. Try buffer 0 and 3.",
    ),
  },
  internals: md(
    "### The whole table (spec rules)",
    fence(`operation      | nil channel     | open channel                          | closed channel
---------------+-----------------+---------------------------------------+-------------------------------
ch <- v        | blocks forever  | proceeds if a receiver is waiting or  | PANIC: send on closed channel
               |                 | the buffer has room; else blocks      |
v := <-ch      | blocks forever  | proceeds if a value is buffered or a  | buffered values first; then
v, ok := <-ch  |                 | sender is waiting; else blocks        | zero value, ok == false, at once
close(ch)      | PANIC: close of | closes it; waiting receivers wake up, | PANIC: close of closed channel
               | nil channel     | waiting senders panic                 |
len(ch)        | 0               | values in the buffer                  | values still in the buffer
cap(ch)        | 0               | buffer size                           | buffer size`, 'text'),
    "Closing deserves its own lesson (next module); the closed column is here so the table is complete.",
    "### Comma-ok",
    "`v, ok := <-ch` sets `ok` to `true` if `v` was delivered by a send, and `false` if it is the zero value returned because the channel is **closed and empty**. Values sent before `close` are still delivered with `ok == true`.",
    "### Sends copy",
    "\"Both the channel and the value expression are evaluated before communication begins\", and the value is copied into the channel (or straight to a receiver). Sending a struct sends a copy: later changes by the sender are not seen. Sending a pointer, slice or map copies only the reference, so both sides share the underlying data (see the ownership lesson).",
    "### Who gets woken",
    "When several goroutines are blocked on the same channel, the gc runtime wakes them in FIFO order of arrival, but the spec does not promise any fairness; don't build logic on it.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// trySend attempts a send without blocking and reports what happened.
func trySend(ch chan int, v int) (result string) {
	defer func() {
		if r := recover(); r != nil {
			result = fmt.Sprint("panic: ", r)
		}
	}()
	select { // a select with default never blocks (module 12)
	case ch <- v:
		return "sent"
	default:
		return "would block"
	}
}

// tryRecv attempts a receive without blocking.
func tryRecv(ch chan int) string {
	select {
	case v, ok := <-ch:
		return fmt.Sprint("got ", v, " ok=", ok)
	default:
		return "would block"
	}
}

// tryClose closes ch and reports a panic if there is one.
func tryClose(ch chan int) (result string) {
	defer func() {
		if r := recover(); r != nil {
			result = fmt.Sprint("panic: ", r)
		}
	}()
	close(ch)
	return "closed"
}

func main() {
	var nilCh chan int
	unbuf := make(chan int)
	buf := make(chan int, 1)
	done := make(chan int, 1)
	done <- 7
	close(done) // closed, with one value still buffered

	fmt.Println("nil        send:", trySend(nilCh, 1), "| recv:", tryRecv(nilCh))
	fmt.Println("unbuffered send:", trySend(unbuf, 1), "| recv:", tryRecv(unbuf))
	fmt.Println("buffered   send:", trySend(buf, 1), "| send:", trySend(buf, 2))
	fmt.Println("buffered   recv:", tryRecv(buf), "| recv:", tryRecv(buf))
	fmt.Println("closed     recv:", tryRecv(done), "| recv:", tryRecv(done))
	fmt.Println("closed     send:", trySend(done, 1))
	fmt.Println("close nil:     ", tryClose(nilCh))
	fmt.Println("close closed:  ", tryClose(done))
	fmt.Println("close open:    ", tryClose(buf))
}`,
    expectedOutput: `nil        send: would block | recv: would block
unbuffered send: would block | recv: would block
buffered   send: sent | send: would block
buffered   recv: got 1 ok=true | recv: would block
closed     recv: got 7 ok=true | recv: got 0 ok=false
closed     send: panic: send on closed channel
close nil:      panic: close of nil channel
close closed:   panic: close of closed channel
close open:     closed`,
  },
  walkthrough: [
    { lines: [5, 39], text: "Three probes. `select` with `default` tries an operation and reports \"would block\" instead of blocking (you'll meet `select` properly in module 12). `recover` in a deferred function turns a panic into a message so the program can keep going." },
    { lines: [49, 50], text: "A nil channel never proceeds. An unbuffered channel with nobody on the other side doesn't either: a send needs a receiver and a receive needs a sender." },
    { lines: [51, 52], text: "Capacity 1: the first send fits, the second would block. The first receive gets 1 (`ok=true`), the second would block on the empty buffer." },
    { lines: [53, 53], text: "A closed channel first delivers what is still buffered (`7 true`), then returns the zero value with `ok=false` immediately, forever." },
    { lines: [54, 57], text: "The three panics: sending on a closed channel, closing a nil channel and closing a closed channel. Closing an open channel is fine." },
  ],
  mistakes: [
    {
      title: 'Treating the zero value from a closed channel as data',
      wrong: `for {
	n := <-counts // after close: 0, 0, 0, ... forever
	total += n
}`,
      right: `for {
	n, ok := <-counts
	if !ok {
		break // closed and drained
	}
	total += n
}
// or simply: for n := range counts { total += n }`,
      explanation: "A receive from a closed channel never blocks, so a plain loop spins forever adding zeros. Use comma-ok or `range` (module 11), which stops at close.",
    },
    {
      title: 'A channel field that was never made',
      wrong: `type Server struct {
	quit chan struct{}
}

s := &Server{}  // quit is nil
go s.run()      // run's <-s.quit blocks forever`,
      right: `func NewServer() *Server {
	return &Server{quit: make(chan struct{})}
}`,
      explanation: "The zero value of a channel field is nil, and operations on nil channels block forever without any error. Initialize channels in a constructor. (Deliberately nil channels are a `select` technique, module 12.)",
    },
    {
      title: 'Expecting the receiver to see later changes to a sent struct',
      wrong: `cfg := Config{Port: 80}
ch <- cfg
cfg.Port = 8080 // receiver still has Port 80`,
      right: `cfg := Config{Port: 8080}
ch <- cfg // finish building the value, then send it`,
      explanation: "Sending copies the value at the moment of the send. That is usually what you want: the receiver gets a stable snapshot. Sending `&cfg` instead would share the struct, and later writes would be a data race.",
    },
  ],
  bestPractices: [
    "Know, for every channel, whether it can be nil or closed at the point where you use it.",
    "Use `v, ok := <-ch` (or `range`) whenever the channel may be closed.",
    "Send values (copies) when the receiver should get a snapshot; send pointers only with clear ownership transfer.",
    "Initialize channel fields in constructors; leave them nil only on purpose.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Comma-ok on a closed, buffered channel. What does this print?',
      code: `package main

import "fmt"

func main() {
	ch := make(chan string, 2)
	ch <- "x"
	close(ch)
	a, ok1 := <-ch
	b, ok2 := <-ch
	fmt.Printf("%q %v %q %v %d\\n", a, ok1, b, ok2, len(ch))
}`,
      answer: '"x" true "" false 0',
      explanation: "The buffered value is still delivered after `close` (ok true). The next receive returns the zero value \"\" with ok false, immediately. The buffer is empty, so len is 0.",
    },
    {
      kind: 'mcq',
      prompt: 'Which operation panics?',
      options: ['Receiving from a nil channel', 'Receiving from a closed channel', 'Sending on a closed channel', 'Sending on a full buffered channel'],
      answer: 2,
      explanation: "Sending on a closed channel panics with `send on closed channel`. Receiving from nil blocks forever, receiving from closed returns the zero value, and sending on a full channel blocks.",
    },
    {
      kind: 'predict',
      prompt: 'A send copies the value. What does the receiver print?',
      code: `package main

import "fmt"

type point struct{ x, y int }

func main() {
	ch := make(chan point, 1)
	p := point{1, 2}
	ch <- p
	p.x = 100
	q := <-ch
	fmt.Println(q.x, p.x)
}`,
      answer: '1 100',
      explanation: "`ch <- p` copied `{1 2}` into the buffer. Changing `p` afterwards does not affect the copy.",
    },
    {
      kind: 'findbug',
      prompt: 'This program panics. Click the line that causes the panic.',
      code: `func main() {
	ch := make(chan int, 3)
	ch <- 1
	close(ch)
	for v := range ch {
		fmt.Println(v)
	}
	ch <- 2
}`,
      bugLines: [8],
      explanation: "After `close`, receives still work (the range prints 1 and ends), but any send panics: `send on closed channel`.",
    },
  ],
  exercises: [
    {
      id: 'l4-send-receive-rules-ex1',
      title: 'Receive until closed or enough',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `ReceiveUpTo(ch, max)`. It receives from `ch` until either it has `max` values or the channel is **closed and drained**, and returns the values plus `true` if it stopped because the channel was closed.",
        "Use the comma-ok form so a zero value sent on purpose is not mistaken for \"closed\".",
      ),
      starter: `package main

import "fmt"

// ReceiveUpTo receives at most max values; closed reports whether it
// stopped because ch was closed and drained.
func ReceiveUpTo(ch <-chan int, max int) (vals []int, closed bool) {
	// TODO
	return nil, false
}

func main() {
	ch := make(chan int, 3)
	ch <- 5
	ch <- 0
	close(ch)
	fmt.Println(ReceiveUpTo(ch, 10))
}`,
      solution: `package main

import "fmt"

// ReceiveUpTo receives at most max values; closed reports whether it
// stopped because ch was closed and drained.
func ReceiveUpTo(ch <-chan int, max int) (vals []int, closed bool) {
	for len(vals) < max {
		v, ok := <-ch
		if !ok {
			return vals, true
		}
		vals = append(vals, v)
	}
	return vals, false
}

func main() {
	ch := make(chan int, 3)
	ch <- 5
	ch <- 0
	close(ch)
	fmt.Println(ReceiveUpTo(ch, 10))
}`,
      hints: [
        "Loop while `len(vals) < max`.",
        "Inside, `v, ok := <-ch`; if `!ok` the channel is closed and drained, so return `vals, true`.",
        "If the loop ends because you have `max` values, return `vals, false` without receiving again.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
	"time"
)

func TestReceiveUpTo(t *testing.T) {
	ch := make(chan int, 4)
	ch <- 0
	ch <- 3
	ch <- 0
	close(ch)
	vals, closed := ReceiveUpTo(ch, 10)
	if !slices.Equal(vals, []int{0, 3, 0}) || !closed {
		t.Fatalf("got %v, %v; want [0 3 0], true", vals, closed)
	}

	ch2 := make(chan int, 4)
	for i := range 4 {
		ch2 <- i + 1
	}
	vals, closed = ReceiveUpTo(ch2, 2)
	if !slices.Equal(vals, []int{1, 2}) || closed {
		t.Fatalf("got %v, %v; want [1 2], false", vals, closed)
	}
	if len(ch2) != 2 {
		t.Fatalf("ReceiveUpTo(ch, 2) consumed %d values, want exactly 2", 4-len(ch2))
	}

	ch3 := make(chan int)
	go func() {
		for i := range 3 {
			ch3 <- i * 10
			time.Sleep(time.Millisecond)
		}
		close(ch3)
	}()
	vals, closed = ReceiveUpTo(ch3, 100)
	if !slices.Equal(vals, []int{0, 10, 20}) || !closed {
		t.Fatalf("got %v, %v; want [0 10 20], true", vals, closed)
	}
}`,
      },
      expectedOutputDescription: '`TestReceiveUpTo` passes; `main` prints `[5 0] true`.',
    },
  ],
  summary: [
    'nil channel: send and receive block forever, close panics.',
    'Open channel: operations proceed when a partner or buffer space/values exist, otherwise block.',
    'Closed channel: buffered values are still received, then the zero value with ok == false, immediately; send and close panic.',
    'A send copies the value; pointers and slices still share their underlying data.',
  ],
  furtherReading: [
    { title: 'Language spec: Send statements', url: 'https://go.dev/ref/spec#Send_statements', kind: 'spec' },
    { title: 'Language spec: Receive operator', url: 'https://go.dev/ref/spec#Receive_operator', kind: 'spec' },
    { title: 'Language spec: Close', url: 'https://go.dev/ref/spec#Close', kind: 'spec' },
  ],
  glossary: ['channel', 'nil-channel', 'comma-ok', 'close-channel', 'buffered-channel', 'unbuffered-channel', 'panic'],
  thinking: {
    model: "Every channel operation's outcome depends on two facts: is the channel nil, open or closed, and is the other side ready? Keep the small table in your head (nil blocks forever, a closed receive returns the zero value at once, a closed send panics) and you can predict any line.",
    questions: [
      'Can this channel be nil here (an unmade field, or a select case disabled on purpose)?',
      'Can it already be closed at this point, so a send would panic?',
      "Does the receiver need comma-ok to tell 'closed' from a real zero value?",
      'What does the send copy: a plain value, or a pointer or slice both sides will share?',
    ],
    approach: [
      "For each operation, settle the channel's state: nil, open, or closed.",
      'Look up the outcome: block, proceed, zero value, or panic.',
      'Wherever the zero value is valid data, switch to `v, ok := <-ch`.',
      'If the value holds pointers, decide who may touch the pointed-to data after the send.',
    ],
    rulesOfThumb: [
      'A nil channel blocks forever: a bug in a struct field, a tool in a select.',
      'Sending a pointer passes access, not a copy of the data; stop using it on the sending side.',
      "Never recover from 'send on closed channel'; fix who closes.",
    ],
    misconceptions: [
      {
        myth: 'Receiving from a closed channel panics.',
        reality: 'It returns the zero value immediately, every time. Only sending on or closing a closed channel panics.',
      },
    ],
    models: ['run-it-in-your-head', 'zero-value-useful'],
  },
}
