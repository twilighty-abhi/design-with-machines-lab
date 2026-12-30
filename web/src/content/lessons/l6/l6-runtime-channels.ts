import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

export const lesson: Lesson = {
  id: 'l6-runtime-channels',
  moduleId: 'l6-m24-runtime-internals',
  title: 'Inside channels',
  minutes: 16,
  glossary: ['hchan', 'channel', 'buffered-channel', 'unbuffered-channel', 'scheduler'],
  objectives: [
    'Describe runtime.hchan: the ring buffer, send/receive indexes, wait queues and lock',
    'Follow the decision order of a send and a receive in runtime/chan.go',
    'Explain direct handoff, including the copy straight onto a waiting goroutine\'s stack',
    'Explain how close wakes every waiter and why sends on a closed channel panic',
    'Use non-blocking operations (select with default) and reason about their cost',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "A channel value is a pointer to a runtime structure, `runtime.hchan` (an 8-byte value on 64-bit platforms, whatever the element type). Everything you know about channel behavior (unbuffered sends wait for a receiver, buffered sends wait only when the buffer is full, receives from a closed channel drain then return zero values, a nil channel blocks forever) comes from a few hundred lines in `src/runtime/chan.go`.",
    "Reading that code once demystifies channels. There's no magic scheduler trickery: a mutex, a circular buffer, and two queues of parked goroutines. And it explains the performance profile: a channel operation always takes a lock, and the fast path for a waiting partner is a direct copy, not a trip through the buffer.",
  ),
  analogy: md(
    "A buffered channel is a post office counter with a few pigeonholes and two queues. If someone is already waiting to receive, a sender hands the parcel straight to them. Otherwise it goes in a pigeonhole if one is free. If the pigeonholes are full, the sender joins the senders' queue and waits. When the office closes, everyone waiting to collect is sent home empty-handed, and anyone still trying to post is told off loudly (a panic).",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'buffered', buffer: 2 } },
    caption: md(
      "A **conceptual** simulation of a buffered channel: the sender fills the buffer and then blocks; receives free a slot. In the runtime the \"blocked\" sender is a `sudog` on the channel's `sendq`, and the goroutine is parked (not spinning) until a receiver dequeues it.",
    ),
  },
  internals: md(
    "### The structure (gc runtime, src/runtime/chan.go)",
    fence(`type hchan struct {
	qcount   uint           // total data in the queue
	dataqsiz uint           // size of the circular queue
	buf      unsafe.Pointer // points to an array of dataqsiz elements
	elemsize uint16
	closed   uint32
	timer    *timer // timer feeding this chan
	elemtype *_type // element type
	sendx    uint   // send index
	recvx    uint   // receive index
	recvq    waitq  // list of recv waiters
	sendq    waitq  // list of send waiters
	bubble   *synctestBubble
	lock     mutex
}`),
    "`make(chan T, n)` allocates the `hchan` and, for `n > 0`, a buffer of `n` elements (in one allocation when `T` has no pointers). `recvq` and `sendq` are linked lists of **`sudog`** records, one per parked goroutine, each holding a pointer to the goroutine and to the memory being sent from or received into. `len(ch)` is `qcount`; `cap(ch)` is `dataqsiz`.",
    "### A send, in order (`chansend`)",
    "1. Nil channel: block forever (or fail immediately in a `select` with `default`).\n2. A quick lock-free check: a non-blocking send on an open, full channel fails without taking the lock.\n3. Lock. If the channel is **closed**: unlock and `panic(\"send on closed channel\")`.\n4. If a receiver is parked on `recvq`: **direct handoff**. Dequeue it, copy the value straight to the receiver's destination, mark it runnable. The buffer isn't touched.\n5. Else if `qcount < dataqsiz`: copy into `buf[sendx]`, advance `sendx` (wrapping), increment `qcount`.\n6. Else, for a non-blocking send, fail. For a blocking one, enqueue a `sudog` on `sendq` and **park** the goroutine (`gopark`) until a receiver takes the value.",
    "A receive (`chanrecv`) mirrors this. If a sender is parked, then either the channel is unbuffered and the value is copied directly from the sender, or the buffer is **full**: the receiver takes the oldest value from `buf[recvx]` and the parked sender's value goes into the slot just freed, so FIFO order is preserved. Otherwise it takes from the buffer if `qcount > 0`; else if closed it returns the zero value with `ok == false`; else it parks on `recvq`.",
    "### Writing to another goroutine's stack",
    "In a direct handoff the value is copied from the sender's stack straight onto the **receiver's stack**, where `v := <-ch` will find it (`sendDirect` in chan.go: \"src is on our stack, dst is a slot on another stack\"). It's one of the very few places the runtime writes into another goroutine's stack, and it's why an unbuffered handoff can be a single copy.",
    "### close",
    "`closechan` panics on a nil or already-closed channel, sets `closed`, then wakes **every** goroutine on `recvq` (they return zero values with `ok == false`) and every goroutine on `sendq` (they wake up and panic with \"send on closed channel\"). Values still in the buffer remain readable; receivers drain them before seeing `ok == false`.",
  ),
  deepDive: md(
    "### Spec vs implementation",
    "The spec defines the semantics (FIFO delivery for buffered channels, blocking rules, close behavior) and the memory model defines the ordering guarantees: a send happens before the corresponding receive completes, and the k-th receive on a channel with capacity C happens before the (k+C)-th send completes. The `hchan` layout, `sudog`s and direct handoff are gc implementation details.",
    "### Recorded runtime errors (Go 1.27.5)",
    fence(`fatal error: all goroutines are asleep - deadlock!

goroutine 1 [chan send]:
main.main()`, 'text'),
    "That's an unbuffered send with no receiver. The runtime notices that no goroutine can make progress. It only detects a **global** deadlock; a goroutine stuck forever while others run is a leak, which Go 1.27's new `goroutineleak` profile can report when the blocking channel is unreachable.",
    fence(`panic: close of closed channel`, 'text'),
    "### select",
    "`selectgo` (runtime/select.go) locks all the channels involved in a consistent order (by address, to avoid lock-ordering deadlocks), checks the cases in a **random** order for one that can proceed, and if none can and there's no `default`, enqueues a `sudog` on **every** channel's queue. When one fires, it dequeues itself from the others. A `select` with `default` and one channel compiles to a direct non-blocking `chansend`/`chanrecv` call, not the general `selectgo`.",
    "### Costs",
    "Every operation takes the channel's lock, so a single channel shared by many busy goroutines is a contention point. Parking and waking involve the scheduler. For a counter or a cache, `sync/atomic` or a mutex is usually cheaper; channels shine when they *transfer ownership* of work or signal events.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// A single-threaded model of runtime.hchan: a ring buffer plus two
// FIFO wait queues. Goroutines are just names; "parking" one means
// putting it in a queue. The decision order follows chansend/chanrecv
// in runtime/chan.go.
type waiter struct {
	g   string
	val int // value a parked sender wants to send
}

type hchan struct {
	buf          []int // len(buf) == dataqsiz
	qcount       int
	sendx, recvx int
	recvq, sendq []waiter
	closed       bool
}

func makechan(size int) *hchan { return &hchan{buf: make([]int, size)} }

func (c *hchan) send(g string, v int) {
	if c.closed {
		panic("send on closed channel")
	}
	if len(c.recvq) > 0 { // 1. a receiver is waiting: hand off directly
		r := c.recvq[0]
		c.recvq = c.recvq[1:]
		fmt.Printf("%s: send %d directly to parked %s (buffer untouched)\\n", g, v, r.g)
		return
	}
	if c.qcount < len(c.buf) { // 2. room in the buffer
		c.buf[c.sendx] = v
		c.sendx = (c.sendx + 1) % len(c.buf)
		c.qcount++
		fmt.Printf("%s: send %d into buffer (qcount=%d)\\n", g, v, c.qcount)
		return
	}
	c.sendq = append(c.sendq, waiter{g, v}) // 3. park on sendq
	fmt.Printf("%s: send %d blocks, parked on sendq\\n", g, v)
}

func (c *hchan) recv(g string) {
	if len(c.sendq) > 0 { // a sender is parked, so the buffer is full (or unbuffered)
		s := c.sendq[0]
		c.sendq = c.sendq[1:]
		if len(c.buf) == 0 {
			fmt.Printf("%s: recv %d directly from parked %s\\n", g, s.val, s.g)
			return
		}
		v := c.buf[c.recvx]    // take the oldest buffered value...
		c.buf[c.recvx] = s.val // ...and put the sender's value in its slot
		c.recvx = (c.recvx + 1) % len(c.buf)
		c.sendx = c.recvx
		fmt.Printf("%s: recv %d from buffer; parked %s's %d moves into the buffer\\n", g, v, s.g, s.val)
		return
	}
	if c.qcount > 0 {
		v := c.buf[c.recvx]
		c.recvx = (c.recvx + 1) % len(c.buf)
		c.qcount--
		fmt.Printf("%s: recv %d from buffer (qcount=%d)\\n", g, v, c.qcount)
		return
	}
	if c.closed {
		fmt.Printf("%s: recv zero value, ok=false (closed and empty)\\n", g)
		return
	}
	c.recvq = append(c.recvq, waiter{g: g})
	fmt.Printf("%s: recv blocks, parked on recvq\\n", g)
}

func main() {
	fmt.Println("-- make(chan int, 2)")
	c := makechan(2)
	c.send("G1", 1)
	c.send("G1", 2)
	c.send("G2", 3)
	c.recv("main")
	c.recv("main")
	c.recv("main")
	c.recv("main")
	c.send("G3", 4)
	c.closed = true
	c.recv("main")

	fmt.Println("-- make(chan int)")
	u := makechan(0)
	u.recv("R")
	u.send("S", 7)
}`,
    expectedOutput: `-- make(chan int, 2)
G1: send 1 into buffer (qcount=1)
G1: send 2 into buffer (qcount=2)
G2: send 3 blocks, parked on sendq
main: recv 1 from buffer; parked G2's 3 moves into the buffer
main: recv 2 from buffer (qcount=1)
main: recv 3 from buffer (qcount=0)
main: recv blocks, parked on recvq
G3: send 4 directly to parked main (buffer untouched)
main: recv zero value, ok=false (closed and empty)
-- make(chan int)
R: recv blocks, parked on recvq
S: send 7 directly to parked R (buffer untouched)`,
  },
  walkthrough: [
    { lines: [5, 22], text: "A single-threaded **model** of `hchan` (real channels can't be inspected): a ring buffer with `sendx`/`recvx`/`qcount`, and FIFO queues standing in for the `sudog` lists. \"Parking\" just means joining a queue." },
    { lines: [24, 43], text: "`send` follows `chansend`'s order: closed → panic; waiting receiver → direct handoff; space → buffer; otherwise park on `sendq`." },
    { lines: [45, 59], text: "A receive that finds a parked sender. For a buffered channel this only happens when the buffer is full, so the receiver takes the **oldest** buffered value and the sender's value fills the freed slot. That keeps FIFO order: 1, 2, 3." },
    { lines: [60, 73], text: "Otherwise: take from the buffer, or return the zero value with ok=false if the channel is closed and empty, or park on `recvq`." },
    { lines: [75, 87], text: "The buffered scenario: two sends fill the buffer, the third parks; receives drain 1, 2, 3 in order; an empty receive parks and is satisfied by a direct handoff; after close, a receive gets the zero value." },
    { lines: [89, 92], text: "An unbuffered channel has no buffer at all: every transfer is a direct handoff between a parked goroutine and its partner." },
  ],
  mistakes: [
    {
      title: 'Closing a channel from the receiving side',
      wrong: `// consumer
for v := range jobs {
	if v.last {
		close(jobs) // producers may still send
	}
}`,
      right: `// producer (the only sender) closes when done
for _, j := range work {
	jobs <- j
}
close(jobs)`,
      explanation: "`close` wakes every parked sender, and each one panics with `send on closed channel`; later sends panic too. Only the sender side should close, and with several senders, close after they all finish (for example after a `sync.WaitGroup`).",
    },
    {
      title: 'Using a channel as a high-contention counter or lock',
      wrong: `hits := make(chan struct{}, 1_000_000)
// every request: hits <- struct{}{}`,
      right: `var hits atomic.Int64
// every request: hits.Add(1)`,
      explanation: "Each channel operation takes the channel's mutex, and blocked operations go through the scheduler. An atomic counter is a single instruction. Use channels to pass ownership or signal events, not as a general-purpose shared variable.",
    },
    {
      title: 'Assuming a big buffer fixes a slow consumer',
      wrong: `results := make(chan Result, 100_000) // "so producers never block"`,
      right: `results := make(chan Result, runtime.GOMAXPROCS(0)) // small, and fix the consumer`,
      explanation: "The buffer is allocated up front (`dataqsiz` elements) and only delays blocking. If the consumer is slower on average, the buffer fills and producers block anyway, now with lots of memory and latency queued. Size buffers for burst absorption, and apply backpressure deliberately.",
    },
  ],
  bestPractices: [
    "Let the single owner of the sending side close a channel; never close from receivers.",
    "Prefer unbuffered or small buffers; a buffer is a queue, and queues need a reason.",
    "Use `select` with `default` for non-blocking attempts; it compiles to a cheap direct call for one channel.",
    "Reach for `sync.Mutex` or `sync/atomic` for shared state, channels for handing off work and signals.",
    "Look for goroutines stuck in `chan send` / `chan receive` in goroutine dumps and the `goroutineleak` profile.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Buffered values survive close. What does this print?',
      code: `package main

import "fmt"

func main() {
	ch := make(chan int, 3)
	ch <- 1
	ch <- 2
	fmt.Println(len(ch), cap(ch))
	close(ch)
	v, ok := <-ch
	fmt.Println(v, ok)
	v, ok = <-ch
	fmt.Println(v, ok)
	v, ok = <-ch
	fmt.Println(v, ok)
}`,
      answer: `2 3
1 true
2 true
0 false`,
      explanation: "`len` is `qcount`, `cap` is `dataqsiz`. After close, receivers drain the buffer in FIFO order; only when `qcount` reaches 0 do they get the zero value and `ok == false`.",
    },
    {
      kind: 'mcq',
      prompt: 'A goroutine is parked in `<-ch` on an empty buffered channel. Another goroutine sends. What does the runtime do?',
      options: [
        'Puts the value in the buffer, then wakes the receiver, which reads it from the buffer',
        'Copies the value directly to the parked receiver and makes it runnable, without touching the buffer',
        'Spins until the receiver polls the buffer',
        'Panics, because the buffer is empty',
      ],
      answer: 1,
      explanation: "`chansend` checks `recvq` before the buffer. A waiting receiver gets the value directly (copied onto its stack), which saves a buffer write and read.",
    },
    {
      kind: 'mcq',
      prompt: 'Three goroutines are blocked sending on a full channel when another goroutine calls `close(ch)`. What happens to them?',
      options: [
        'They stay blocked forever',
        'Their values are discarded and they continue silently',
        'They are woken and each panics with "send on closed channel"',
        'close blocks until they finish',
      ],
      answer: 2,
      explanation: "`closechan` releases all readers and all writers. The writers then find the channel closed and panic. That's why only the sending side should close.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `unsafe.Sizeof(ch)` return on amd64 for `var ch chan [1024]byte`?',
      options: ['1024', '8', '96', 'It depends on the buffer size'],
      answer: 1,
      explanation: "A channel value is a pointer to the runtime's `hchan`. Recorded: the program printed `8`. The buffer and element size live behind the pointer.",
    },
  ],
  exercises: [
    {
      id: 'l6-runtime-channels-ex1',
      title: 'The hchan ring buffer',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the buffer part of `hchan` as a generic `Ring[T]` with fixed capacity, using `buf`, `sendx`, `recvx` and `qcount` exactly as the runtime does (no slicing tricks, no `append`).",
        "- `NewRing[T](n int) *Ring[T]`\n- `Push(v T) bool`: false if full.\n- `Pop() (T, bool)`: oldest value; zero value and false if empty.\n- `Len() int`, `Cap() int`.",
        "Pop should also clear the slot it read (the runtime does this with `typedmemclr`, so the buffer doesn't keep old values alive for the GC). The test checks that.",
      ),
      starter: `package main

import "fmt"

type Ring[T any] struct {
	buf          []T
	sendx, recvx int
	qcount       int
}

func NewRing[T any](n int) *Ring[T] { return &Ring[T]{buf: make([]T, n)} }

func (r *Ring[T]) Push(v T) bool {
	// TODO
	return false
}

func (r *Ring[T]) Pop() (T, bool) {
	// TODO
	var zero T
	return zero, false
}

func (r *Ring[T]) Len() int { return r.qcount }
func (r *Ring[T]) Cap() int { return len(r.buf) }

func main() {
	r := NewRing[int](2)
	fmt.Println(r.Push(1), r.Push(2), r.Push(3))
	fmt.Println(r.Pop())
}`,
      solution: `package main

import "fmt"

type Ring[T any] struct {
	buf          []T
	sendx, recvx int
	qcount       int
}

func NewRing[T any](n int) *Ring[T] { return &Ring[T]{buf: make([]T, n)} }

func (r *Ring[T]) Push(v T) bool {
	if r.qcount == len(r.buf) {
		return false
	}
	r.buf[r.sendx] = v
	r.sendx++
	if r.sendx == len(r.buf) {
		r.sendx = 0
	}
	r.qcount++
	return true
}

func (r *Ring[T]) Pop() (T, bool) {
	var zero T
	if r.qcount == 0 {
		return zero, false
	}
	v := r.buf[r.recvx]
	r.buf[r.recvx] = zero // don't keep a reference alive
	r.recvx++
	if r.recvx == len(r.buf) {
		r.recvx = 0
	}
	r.qcount--
	return v, true
}

func (r *Ring[T]) Len() int { return r.qcount }
func (r *Ring[T]) Cap() int { return len(r.buf) }

func main() {
	r := NewRing[int](2)
	fmt.Println(r.Push(1), r.Push(2), r.Push(3))
	fmt.Println(r.Pop())
}`,
      hints: [
        "Full means `qcount == len(buf)`; empty means `qcount == 0`. The indexes alone can't tell full from empty, which is why `qcount` exists.",
        "Write at `sendx`, read at `recvx`, and wrap each to 0 when it reaches `len(buf)` (the runtime does exactly this rather than using `%`).",
        "In `Pop`, assign the zero value to the slot after reading it.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestFIFOAndWrap(t *testing.T) {
	r := NewRing[int](3)
	for i := 1; i <= 3; i++ {
		if !r.Push(i) {
			t.Fatalf("Push(%d) failed", i)
		}
	}
	if r.Push(4) {
		t.Fatal("Push on a full ring should fail")
	}
	next := 1
	for round := 0; round < 5; round++ { // wrap around several times
		v, ok := r.Pop()
		if !ok || v != next {
			t.Fatalf("Pop = %d, %v; want %d", v, ok, next)
		}
		if !r.Push(next + 3) {
			t.Fatal("Push after Pop should succeed")
		}
		next++
	}
	if r.Len() != 3 || r.Cap() != 3 {
		t.Fatalf("Len/Cap = %d/%d", r.Len(), r.Cap())
	}
	for r.Len() > 0 {
		v, _ := r.Pop()
		if v != next {
			t.Fatalf("got %d want %d", v, next)
		}
		next++
	}
	if _, ok := r.Pop(); ok {
		t.Fatal("Pop on empty ring should fail")
	}
}

func TestClearsSlot(t *testing.T) {
	r := NewRing[*int](2)
	x := 42
	r.Push(&x)
	r.Pop()
	for i, p := range r.buf {
		if p != nil {
			t.Fatalf("slot %d still holds a pointer after Pop", i)
		}
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
    {
      id: 'l6-runtime-channels-ex2',
      title: 'Non-blocking send and receive',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement generic `TrySend[T any](ch chan<- T, v T) bool` and `TryRecv[T any](ch <-chan T) (v T, ok bool)` that never block. They correspond to the runtime's `chansend(..., block=false)` and `chanrecv(..., block=false)`, which a `select` with one case plus `default` compiles to.",
        "`TryRecv` returns ok=false if nothing is ready **or** the channel is closed and drained.",
      ),
      starter: `package main

import "fmt"

func TrySend[T any](ch chan<- T, v T) bool {
	ch <- v // TODO: must not block
	return true
}

func TryRecv[T any](ch <-chan T) (T, bool) {
	v := <-ch // TODO: must not block
	return v, true
}

func main() {
	ch := make(chan int, 1)
	fmt.Println(TrySend(ch, 1), TrySend(ch, 2))
}`,
      solution: `package main

import "fmt"

func TrySend[T any](ch chan<- T, v T) bool {
	select {
	case ch <- v:
		return true
	default:
		return false
	}
}

func TryRecv[T any](ch <-chan T) (T, bool) {
	select {
	case v, ok := <-ch:
		return v, ok
	default:
		var zero T
		return zero, false
	}
}

func main() {
	ch := make(chan int, 1)
	fmt.Println(TrySend(ch, 1), TrySend(ch, 2))
}`,
      hints: [
        "A `select` with a `default` case never blocks.",
        "In `TryRecv`, use the two-value form `v, ok := <-ch` inside the case, so a closed channel reports `ok == false`.",
        "Return the zero value from the `default` branch.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"testing"
	"time"
)

func TestTry(t *testing.T) {
	done := make(chan struct{})
	go func() {
		defer close(done)
		ch := make(chan int, 1)
		if !TrySend(ch, 1) {
			t.Error("first TrySend should succeed")
		}
		if TrySend(ch, 2) {
			t.Error("TrySend on a full channel should fail")
		}
		if v, ok := TryRecv(ch); !ok || v != 1 {
			t.Errorf("TryRecv = %d, %v", v, ok)
		}
		if _, ok := TryRecv(ch); ok {
			t.Error("TryRecv on an empty channel should fail")
		}
		unbuf := make(chan string)
		if TrySend(unbuf, "x") {
			t.Error("TrySend with no receiver should fail")
		}
		close(ch)
		if _, ok := TryRecv(ch); ok {
			t.Error("TryRecv on a closed, drained channel should report !ok")
		}
	}()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("TrySend/TryRecv blocked")
	}
}`,
      },
      expectedOutputDescription: '`TestTry` passes.',
    },
  ],
  summary: [
    'A channel is a pointer to runtime.hchan: a lock, a ring buffer (buf, sendx, recvx, qcount) and two queues of parked goroutines (sudogs).',
    'Send order: closed → panic; waiting receiver → direct handoff; space → buffer; else park on sendq. Receive mirrors it.',
    'With a parked sender and a full buffer, the receiver takes the oldest value and the sender\'s value refills the slot, preserving FIFO.',
    'close wakes all receivers (zero, ok=false after draining) and all senders (they panic).',
    'Every operation takes a lock; use channels for handoff and signaling, atomics or mutexes for shared counters.',
  ],
  furtherReading: [
    { title: 'runtime/chan.go (Go 1.27.5)', url: 'https://cs.opensource.google/go/go/+/refs/tags/go1.27.5:src/runtime/chan.go', kind: 'repo' },
    { title: 'Language spec: Channel types', url: 'https://go.dev/ref/spec#Channel_types', kind: 'spec' },
    { title: 'The Go Memory Model: Channel communication', url: 'https://go.dev/ref/mem#chan', kind: 'spec' },
    { title: 'Share Memory By Communicating (Go blog)', url: 'https://go.dev/blog/codelab-share', kind: 'blog' },
  ],
  thinking: {
    model:
      'A channel is a lock, a ring buffer and two lines of parked goroutines. Every send asks the same questions in order (is it closed? is a receiver already waiting? is there room in the buffer?), and the first yes decides whether it panics, hands off directly, buffers or blocks.',
    questions: [
      'Who closes this channel, and is it certain nobody sends after that?',
      'If the receiver is slow, where do senders wait, and what limits that wait?',
      'Is the channel handing off ownership of work, or am I using it as a lock or a counter?',
      'What does the buffer size stand for: a burst I can name, or a hope that the consumer catches up?',
      'Does every blocked goroutine have a way out: a close, a cancelled context, a timeout?',
    ],
    approach: [
      'Run the send and receive decision order in your head for each channel operation in the code.',
      'Name the single owner that closes each channel, usually the sending side or a coordinator.',
      'For each blocking operation, find the event that unblocks it; add a `ctx.Done()` case if none is guaranteed.',
      'Size buffers from an estimated burst, and treat a buffer that is always full as a slow-consumer signal.',
      'If profiles show time in channel sends, receives or their lock, consider a mutex, an atomic or batching.',
    ],
    rulesOfThumb: [
      'The sender closes; a receiver never closes a channel it does not own.',
      'Start unbuffered or with a buffer of 1; any larger number needs a reason you can state.',
      'A buffer absorbs bursts but cannot fix a consumer that is slower on average; it only delays the backpressure.',
      'Each channel operation takes a lock, so batch items when throughput matters.',
    ],
    misconceptions: [
      {
        myth: 'Channels are lock-free.',
        reality:
          'Any send or receive that makes progress takes the channel lock; only some failing non-blocking operations return without it.',
      },
      {
        myth: 'Values always pass through the buffer.',
        reality: 'When a receiver is already waiting, the runtime copies the value straight to it and the buffer is skipped.',
      },
    ],
    models: ['share-by-communicating', 'one-owner-per-resource', 'everything-is-a-queue'],
  },
}
