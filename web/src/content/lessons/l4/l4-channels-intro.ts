import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-channels-intro',
  moduleId: 'l4-m07-channels',
  title: 'Channels: communicating between goroutines',
  minutes: 16,
  objectives: [
    'Create channels with make and send and receive values with the <- operator',
    'Explain that a channel both transfers a value and synchronizes two goroutines',
    'State the happens-before guarantee a channel gives and why it makes sharing safe',
    'Recognize the deadlock that happens when a send or receive can never be matched',
  ],
  skills: ['concurrency'],
  intro: md(
    "A **channel** is a typed conduit between goroutines. One goroutine sends a value with `ch <- v`; another receives it with `v := <-ch`. The type `chan T` says what flows through it, and `make(chan T)` creates one.",
    "A channel does two jobs at once. It **transfers** a value from one goroutine to another, and it **synchronizes** them: a receive waits until there is something to receive, and on an unbuffered channel a send waits until someone takes the value. That waiting is how goroutines coordinate without locks.",
    "Channels are Go's main tool for \"share memory by communicating\". The next lessons cover ownership, buffering, the exact blocking rules, closing and broadcasting; this one covers the basics and the guarantee everything else builds on.",
  ),
  analogy: md(
    "An unbuffered channel is a hand-to-hand delivery: the courier waits at the door until someone signs for the package, and the recipient waits by the door until a courier shows up. When the handoff happens, both know it happened, and the package is now on the recipient's side of the door.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'unbuffered' } },
    caption: md(
      "**Conceptual simulation.** G2 sends 42 while `main` is still busy, so G2 waits at the send until `main` reaches `<-ch`. Then the value moves and both goroutines continue. Step through and watch the channel box and the two lanes.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- `chan T` is a channel type; its **zero value is `nil`**. `make(chan T)` creates an unbuffered channel, `make(chan T, n)` one with a buffer of `n` (lesson after next).\n- `ch <- v` is a send statement; `<-ch` is a receive expression, usable as `v := <-ch`, `v, ok := <-ch` (module 9) or as a statement that discards the value.\n- A channel value is like a pointer to the channel: assigning or passing it copies the reference, so all copies refer to the same channel. Channels are comparable with `==`.\n- Channels may be used by any number of goroutines concurrently without extra locking.\n- `len(ch)` and `cap(ch)` report buffered elements and buffer size (both 0 for an unbuffered channel).",
    "### The memory model guarantee",
    "The Go memory model says: **a send on a channel is synchronized before the completion of the corresponding receive**. Everything the sender wrote before `ch <- v` is visible to the receiver after `<-ch` returns. For unbuffered channels the reverse also holds: the receive is synchronized before the send completes. This is why passing data through a channel needs no mutex.",
    "### gc implementation detail",
    "`make(chan T)` allocates an `hchan` struct: a lock, an optional circular buffer, and two queues of waiting goroutines (senders and receivers). A send first checks for a parked receiver; if there is one, the value is copied **directly** to the receiver and it is made runnable. Otherwise the value goes into the buffer if there is room, or the sender parks on the send queue. Receives mirror this.",
    "### When nothing can ever match",
    "If every goroutine is blocked on a channel (or lock) and nothing can wake them, the runtime detects it and stops the program. Recorded with Go 1.27.5 for `ch := make(chan int); ch <- 1` in `main`:",
    fence(`fatal error: all goroutines are asleep - deadlock!

goroutine 1 [chan send]:
main.main()
	/tmp/play/main.go:7 +0x36
exit status 2`, 'text'),
    "The detector only fires when **all** goroutines are stuck. If some other goroutine is still running (or a timer is pending), a stuck goroutine just waits forever: a leak, not a crash.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
)

func main() {
	ch := make(chan string)

	go func() {
		ch <- "ping" // send: waits until main receives
	}()
	msg := <-ch // receive: waits until a value arrives
	fmt.Println(msg)

	// Results from several goroutines, collected through one channel.
	results := make(chan int)
	nums := []int{3, 1, 4, 1, 5}
	for _, n := range nums {
		go func() {
			results <- n * n
		}()
	}
	var squares []int
	for range nums { // exactly one receive per send
		squares = append(squares, <-results)
	}
	slices.Sort(squares) // arrival order is not deterministic
	fmt.Println(squares)

	// A channel value is a reference: copies refer to the same channel.
	alias := results
	fmt.Println(alias == results, len(results), cap(results))

	var nilCh chan int // declared but never made
	fmt.Println(nilCh == nil)
}`,
    expectedOutput: `ping
[1 1 9 16 25]
true 0 0
true`,
  },
  walkthrough: [
    { lines: [9, 9], text: "`make(chan string)` creates an unbuffered channel of strings." },
    { lines: [11, 15], text: "The goroutine's send and `main`'s receive meet: `\"ping\"` moves across and `main` prints it. No WaitGroup is needed because the receive itself waits for the goroutine." },
    { lines: [18, 24], text: "Five goroutines each send one square on the same channel. Any number of goroutines can send on one channel." },
    { lines: [25, 28], text: "`main` receives exactly as many values as were sent, so every sender completes and no goroutine is left blocked." },
    { lines: [29, 30], text: "Values arrive in whatever order the goroutines ran; sorting makes the output deterministic: `[1 1 9 16 25]`." },
    { lines: [32, 37], text: "Copying a channel copies a reference (`alias == results`). An unbuffered channel has `len` and `cap` 0. A declared-but-unmade channel is `nil`, and operations on it block forever (module 9)." },
  ],
  mistakes: [
    {
      title: 'Sending on an unbuffered channel with no other goroutine to receive',
      wrong: `func main() {
	ch := make(chan int)
	ch <- 1 // blocks forever: nobody else can receive
	fmt.Println(<-ch)
}`,
      right: `func main() {
	ch := make(chan int)
	go func() { ch <- 1 }()
	fmt.Println(<-ch)
}`,
      explanation: md(
        "An unbuffered send waits for a receiver. `main` can't be both, so the program stops with `fatal error: all goroutines are asleep - deadlock!` and `goroutine 1 [chan send]`. Send and receive must happen in different goroutines (or use a buffer, two lessons from now).",
      ),
    },
    {
      title: 'Using a channel that was declared but never made',
      wrong: `var ch chan int // nil
go func() { ch <- 1 }()
fmt.Println(<-ch)`,
      right: `ch := make(chan int)
go func() { ch <- 1 }()
fmt.Println(<-ch)`,
      explanation: md(
        "Sending to or receiving from a nil channel blocks forever. Recorded with Go 1.27.5:",
        fence(`fatal error: all goroutines are asleep - deadlock!

goroutine 1 [chan receive (nil chan)]:
...
goroutine 19 [chan send (nil chan)]:`, 'text'),
        "Always create channels with `make` (a nil channel is useful in `select`, covered in module 12).",
      ),
    },
    {
      title: 'Receiving fewer values than were sent',
      wrong: `for _, u := range urls {
	go func() { results <- fetch(u) }()
}
first := <-results // take one, ignore the rest
return first`,
      right: `results := make(chan Result, len(urls)) // room for every send
for _, u := range urls {
	go func() { results <- fetch(u) }()
}
return <-results`,
      explanation: "With an unbuffered channel the other senders block forever once nobody receives: a **goroutine leak**. The program doesn't crash (main is still running), it just accumulates stuck goroutines. Receive every value, or give the channel enough buffer that every send can complete.",
    },
  ],
  bestPractices: [
    "Create channels with `make`; know who sends, who receives and how many values flow.",
    "Match every send with a receive (or buffer space), or senders leak.",
    "Don't depend on the arrival order of values from several goroutines; sort or tag them.",
    "Rely on the happens-before edge: data sent over a channel needs no extra lock, as long as the sender stops using it.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Two channels used for ping-pong. What does this print?',
      code: `package main

import "fmt"

func main() {
	ping := make(chan int)
	pong := make(chan int)
	go func() {
		for range 3 {
			v := <-ping
			pong <- v * 2
		}
	}()
	v := 1
	for range 3 {
		ping <- v
		v = <-pong
	}
	fmt.Println(v)
}`,
      answer: '8',
      explanation: "Each round sends `v` and gets back `2*v`: 1 → 2 → 4 → 8. The unbuffered channels force strict alternation, so the result is deterministic.",
    },
    {
      kind: 'mcq',
      prompt: 'What is the zero value of a variable declared as `var ch chan int`?',
      options: ['An unbuffered channel ready to use', '`nil`, on which sends and receives block forever', 'A channel with capacity 0 that panics on send', 'A closed channel'],
      answer: 1,
      explanation: "Channel types are reference-like with zero value nil. You must `make` a channel before using it; operations on nil channels block forever.",
    },
    {
      kind: 'findbug',
      prompt: 'This program crashes with "all goroutines are asleep - deadlock!". Click the line that blocks forever.',
      code: `func main() {
	done := make(chan bool)
	result := 0
	done <- true
	go func() {
		result = 42
		<-done
	}()
	fmt.Println(result)
}`,
      bugLines: [4],
      explanation: "`done <- true` runs in `main` before the goroutine is even started, and an unbuffered send waits for a receiver that will never come. The goroutine should send and `main` should receive, after starting it: `go func() { result = 42; done <- true }()` then `<-done`.",
    },
    {
      kind: 'mcq',
      prompt: 'Goroutine A writes `cfg.Port = 8080` and then does `ch <- cfg`. Goroutine B does `c := <-ch` and reads `c.Port`, with `cfg` a pointer. Is B guaranteed to see 8080?',
      options: [
        'No, it needs a mutex',
        'Yes: the send is synchronized before the receive completes, so writes before the send are visible after the receive',
        'Only with a buffered channel',
        'Only if GOMAXPROCS is 1',
      ],
      answer: 1,
      explanation: "That's the channel happens-before rule from the memory model. It holds as long as A doesn't keep modifying `cfg` after the send.",
    },
  ],
  exercises: [
    {
      id: 'l4-channels-intro-ex1',
      title: 'Collect results through a channel',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `WordLengths(words)`: start **one goroutine per word** that sends a `result{word, len(word)}` on a channel, then receive exactly one result per word and build the map.",
        "The test also checks that no goroutine is left blocked afterwards, so you must receive every value.",
      ),
      starter: `package main

import "fmt"

type result struct {
	word string
	n    int
}

// WordLengths maps each word to its length, computed in one goroutine per word.
func WordLengths(words []string) map[string]int {
	out := make(map[string]int)
	ch := make(chan result)
	// TODO: start one goroutine per word that sends a result on ch,
	// then receive len(words) results into out.
	_ = ch
	return out
}

func main() {
	m := WordLengths([]string{"go", "chan", "select"})
	fmt.Println(m["go"], m["chan"], m["select"])
}`,
      solution: `package main

import "fmt"

type result struct {
	word string
	n    int
}

// WordLengths maps each word to its length, computed in one goroutine per word.
func WordLengths(words []string) map[string]int {
	out := make(map[string]int)
	ch := make(chan result)
	for _, w := range words {
		go func() {
			ch <- result{w, len(w)}
		}()
	}
	for range words {
		r := <-ch
		out[r.word] = r.n
	}
	return out
}

func main() {
	m := WordLengths([]string{"go", "chan", "select"})
	fmt.Println(m["go"], m["chan"], m["select"])
}`,
      hints: [
        "In a loop over `words`, start `go func() { ch <- result{w, len(w)} }()`.",
        "Then loop `for range words` and receive with `r := <-ch`.",
        "Only `WordLengths` writes the map, after receiving, so no lock is needed.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"maps"
	"runtime"
	"testing"
	"time"
)

func TestWordLengths(t *testing.T) {
	base := runtime.NumGoroutine()
	words := []string{"a", "bb", "ccc", "dddd", "channel", "goroutine"}
	got := WordLengths(words)
	want := map[string]int{"a": 1, "bb": 2, "ccc": 3, "dddd": 4, "channel": 7, "goroutine": 9}
	if !maps.Equal(got, want) {
		t.Fatalf("WordLengths = %v, want %v", got, want)
	}
	deadline := time.Now().Add(2 * time.Second)
	for runtime.NumGoroutine() > base {
		if time.Now().After(deadline) {
			t.Fatalf("%d goroutines still blocked: receive every result", runtime.NumGoroutine()-base)
		}
		time.Sleep(time.Millisecond)
	}
	if got := WordLengths(nil); len(got) != 0 {
		t.Fatalf("WordLengths(nil) = %v, want empty", got)
	}
}`,
      },
      expectedOutputDescription: '`TestWordLengths` passes; `main` prints `2 4 6`.',
    },
  ],
  summary: [
    '`make(chan T)` creates a channel; `ch <- v` sends, `<-ch` receives. The zero value of a channel is nil.',
    'A channel transfers a value and synchronizes: a send happens before the matching receive completes.',
    'Any number of goroutines may send and receive on one channel; copies of a channel value refer to the same channel.',
    'If every goroutine is blocked, the runtime reports "all goroutines are asleep - deadlock!"; partial blocking is a silent leak.',
  ],
  furtherReading: [
    { title: 'Language spec: Channel types', url: 'https://go.dev/ref/spec#Channel_types', kind: 'spec' },
    { title: 'The Go Memory Model: Channel communication', url: 'https://go.dev/ref/mem#chan', kind: 'spec' },
    { title: 'A Tour of Go: Channels', url: 'https://go.dev/tour/concurrency/2', kind: 'tutorial' },
    { title: 'Effective Go: Channels', url: 'https://go.dev/doc/effective_go#channels', kind: 'official' },
    { title: 'Go by Example: Channels', url: 'https://gobyexample.com/channels', kind: 'tutorial' },
  ],
  glossary: ['channel', 'happens-before', 'deadlock', 'goroutine-leak', 'unbuffered-channel', 'hchan'],
  thinking: {
    model: 'A channel is a hand-off point: a value goes in on one side and comes out on the other, and the hand-off itself is a synchronization event. Know who stands on each side of every channel and you know both where data goes and what order things happen in.',
    questions: [
      'Who sends on this channel and who receives, and are they different goroutines?',
      'For every send, is there a receive that will definitely happen, and the other way round?',
      'Besides the value, what does the receiver learn? (Everything the sender wrote before the send is now visible.)',
      'Was the channel made with `make`, or is it a nil zero value?',
    ],
    approach: [
      'Draw each goroutine as a box and each channel as an arrow between boxes.',
      'Count sends and receives along each arrow; a mismatch is a deadlock or a leak.',
      'Treat the hand-off as the moment data changes owner; the sender stops touching it afterwards.',
      'Run the program in your head with the slowest possible receiver and see where it blocks.',
    ],
    rulesOfThumb: [
      "main sending on an unbuffered channel with nobody receiving is the classic 'all goroutines are asleep' deadlock.",
      'If N values are sent, someone must receive N, or the senders need a way out.',
      'Use a channel when data or ownership moves; use a mutex when goroutines only share a field.',
    ],
    misconceptions: [
      {
        myth: 'A channel is just a thread-safe queue.',
        reality: 'It is also an ordering guarantee: a send happens before the matching receive completes, which is what makes data written before the send safe to read after it.',
      },
    ],
    models: ['share-by-communicating', 'run-it-in-your-head'],
  },
}
