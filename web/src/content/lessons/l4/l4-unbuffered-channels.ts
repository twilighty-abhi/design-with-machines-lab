import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-unbuffered-channels',
  moduleId: 'l4-m08-buffered-unbuffered',
  title: 'Unbuffered channels',
  minutes: 12,
  objectives: [
    'Explain the rendezvous semantics of an unbuffered channel: a send completes only when a receiver takes the value',
    'Use the two-way happens-before guarantee of unbuffered channels',
    'Use unbuffered channels to pass a "turn" between goroutines',
    'Spot the deadlocks and leaks that come from an unmatched unbuffered send',
  ],
  skills: ['concurrency'],
  intro: md(
    "An unbuffered channel, `make(chan T)`, has no storage at all. A send cannot complete until a receiver takes the value, and a receive cannot complete until a sender provides one. The two goroutines meet, the value passes from hand to hand, and both move on. This meeting is called a **rendezvous**.",
    "So an unbuffered channel is not a queue; it is a **synchronization point** that happens to carry a value. When `ch <- v` returns, you know for certain that another goroutine has received `v`. That certainty is the reason to choose unbuffered channels: they keep sender and receiver in lockstep.",
  ),
  analogy: md(
    "A relay baton handoff. The runner with the baton cannot let go until the next runner's hand is on it, and the next runner cannot start until they hold it. There is no table to leave the baton on. That's an unbuffered channel; a buffered channel would be a table with a few slots.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'unbuffered' } },
    caption: md(
      "**Conceptual simulation.** G2 reaches `ch <- 42` first and is blocked until `main` arrives at `<-ch`. Notice that the channel never *holds* the value: it goes straight from one goroutine to the other at the moment both are ready.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concurrency', props: { scenario: 'deadlock', workers: 2 } },
      caption: md(
        "**Conceptual simulation** of the classic unbuffered deadlock: workers send results on an unbuffered channel, but `main` waits for the WaitGroup before it starts receiving. Every sender is stuck waiting for a receiver that is waiting for them. Toggle **apply fix** to move the wait-and-close into its own goroutine.",
      ),
    },
  ],
  internals: md(
    "### Spec and memory model guarantees",
    "- \"If the capacity is zero or absent, the channel is unbuffered and communication succeeds only when both a sender and receiver are ready.\"\n- Memory model, for any channel: a send is synchronized before the completion of the corresponding receive.\n- Memory model, **unbuffered only**: *a receive is synchronized before the completion of the corresponding send*. So writes the receiver made **before** its receive are visible to the sender **after** its send returns. A buffered channel does not give this second guarantee.",
    "The memory model's own example, which is guaranteed to print `hello, world`:",
    fence(`var c = make(chan int)
var a string

func f() {
	a = "hello, world"
	<-c
}

func main() {
	go f()
	c <- 0
	print(a)
}`),
    "### What \"send completed\" does and does not mean",
    "When `ch <- v` returns, the receiver has *received* `v`. It does not mean the receiver has finished *processing* it; the two goroutines continue concurrently from that point. If you need to know processing is done, have the receiver send back an acknowledgement.",
    "### gc implementation detail",
    "Because there is no buffer, the runtime copies the value directly from the sender's stack to the waiting receiver (or vice versa) and makes the parked goroutine runnable. An unbuffered handoff is therefore one copy and one wake-up.",
    "### Detecting the unmatched send",
    "Recorded with Go 1.27.5 for the deadlock shown in the second visual (paths trimmed):",
    fence(`fatal error: all goroutines are asleep - deadlock!

goroutine 1 [sync.WaitGroup.Wait]:
...
main.main()
	/tmp/play/main.go:16 +0xc5

goroutine 7 [chan send]:
main.main.func1()
...`, 'text'),
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

func main() {
	// 1. Rendezvous in both directions: the receive happens before
	//    the send completes, so main sees what the worker wrote.
	c := make(chan int)
	var a string
	go func() {
		a = "written before the receive"
		<-c
	}()
	c <- 0
	fmt.Println(a)

	// 2. Passing the turn: each side prints only while it holds it.
	ping, pong := make(chan int), make(chan int)
	go func() {
		for v := range ping {
			fmt.Println("  pong", v)
			pong <- v + 1
		}
	}()
	v := 0
	for range 3 {
		fmt.Println("ping", v)
		ping <- v
		v = <-pong
	}
	close(ping)
	fmt.Println("final", v)
}`,
    expectedOutput: `written before the receive
ping 0
  pong 0
ping 1
  pong 1
ping 2
  pong 2
final 3`,
  },
  walkthrough: [
    { lines: [8, 13], text: "The goroutine writes `a` and then receives. Because `c` is unbuffered, `main`'s send cannot complete until that receive happens." },
    { lines: [14, 15], text: "When `c <- 0` returns, the receive has happened, and so has the write before it. Reading `a` is safe and always prints the message. With `make(chan int, 1)` the send could complete immediately and this would be a data race." },
    { lines: [18, 24], text: "The responder receives a value, prints, and sends back `v+1`. It only ever prints between a receive and a send." },
    { lines: [25, 30], text: "`main` prints, sends, then waits for the reply. Since each side prints only while the other is blocked, the lines strictly alternate: the channels impose the order." },
    { lines: [31, 32], text: "`close(ping)` ends the responder's `range` loop; `main` owns `ping`, so it closes it. Final value: 3." },
  ],
  mistakes: [
    {
      title: 'Waiting for senders before receiving from them',
      wrong: `results := make(chan int)
var wg sync.WaitGroup
for i := range 3 {
	wg.Go(func() { results <- i * i })
}
wg.Wait() // senders can't finish: nobody is receiving yet
close(results)
for r := range results {
	fmt.Println(r)
}`,
      right: `results := make(chan int)
var wg sync.WaitGroup
for i := range 3 {
	wg.Go(func() { results <- i * i })
}
go func() {
	wg.Wait()
	close(results)
}()
for r := range results { // receive while they send
	fmt.Println(r)
}`,
      explanation: "Each unbuffered send needs a receiver *at the same time*. `main` blocks in `Wait`, the workers block in their sends: `fatal error: all goroutines are asleep - deadlock!`. Receive concurrently and let a separate goroutine close the channel after `Wait`.",
    },
    {
      title: 'An unbuffered result channel the caller may abandon',
      wrong: `func fetchWithTimeout() (string, error) {
	ch := make(chan string)
	go func() { ch <- slowFetch() }() // blocks forever if nobody receives
	select {
	case v := <-ch:
		return v, nil
	case <-time.After(time.Second):
		return "", errors.New("timeout")
	}
}`,
      right: `ch := make(chan string, 1) // the send always completes, even after a timeout`,
      explanation: "After a timeout nobody will ever receive, so the goroutine is stuck on its send forever: a goroutine leak per timed-out call. A buffer of 1 lets the single send complete and the goroutine exit. (select and timeouts are covered in module 12.)",
    },
    {
      title: 'Assuming the receiver has finished its work when the send returns',
      wrong: `jobs <- job
fmt.Println("job done") // only received, not necessarily done`,
      right: `jobs <- job
<-done // the worker sends on done after processing`,
      explanation: "A completed unbuffered send guarantees the value was received, not processed. Use an explicit acknowledgement (or a WaitGroup) to learn when work is finished.",
    },
  ],
  bestPractices: [
    "Default to unbuffered channels; they keep goroutines in lockstep and surface design mistakes as deadlocks early.",
    "Use an unbuffered send when the sender must know the value was received.",
    "Make sure a receiver is (or will be) active concurrently with every unbuffered send; never wait for senders before receiving.",
    "For a single result that may be abandoned (timeouts, cancellation), use a buffer of 1 so the sender can't leak.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'The unbuffered handoff orders these prints. What is printed?',
      code: `package main

import "fmt"

func main() {
	ch := make(chan string)
	done := make(chan bool)
	go func() {
		fmt.Println("worker: waiting")
		msg := <-ch
		fmt.Println("worker: got", msg)
		done <- true
	}()
	ch <- "task"
	<-done
	fmt.Println("main: done")
}`,
      answer: `worker: waiting
worker: got task
main: done`,
      explanation: "The worker prints before receiving; `main`'s send can only complete after that receive, and `main` then waits on `done`, which the worker sends after its second print. Every line is ordered by a channel operation.",
    },
    {
      kind: 'mcq',
      prompt: 'When `ch <- v` returns on an **unbuffered** channel, what is guaranteed?',
      options: [
        'Nothing; the value is queued',
        'Some goroutine has received v, and its writes before the receive are visible to the sender',
        'The receiver has finished processing v',
        'v has been copied into the channel buffer',
      ],
      answer: 1,
      explanation: "Unbuffered sends complete only at the rendezvous. The memory model adds that the receive is synchronized before the send completes. Processing is not covered.",
    },
    {
      kind: 'findbug',
      prompt: 'This program deadlocks. Click the line that makes it impossible for the workers to finish.',
      code: `func main() {
	out := make(chan string)
	var wg sync.WaitGroup
	for _, name := range []string{"a", "b"} {
		wg.Go(func() { out <- "hello " + name })
	}
	wg.Wait()
	close(out)
	for s := range out {
		fmt.Println(s)
	}
}`,
      bugLines: [7],
      explanation: "`wg.Wait()` blocks `main` until both sends complete, but an unbuffered send needs a receiver, and `main` only receives after `Wait`. Move `wg.Wait(); close(out)` into a separate goroutine.",
    },
    {
      kind: 'mcq',
      prompt: 'Which guarantee does an unbuffered channel give that a buffered channel (with free space) does not?',
      options: [
        'The send is synchronized before the receive completes',
        'The receive is synchronized before the send completes',
        'Values arrive in FIFO order',
        'Concurrent use without a mutex',
      ],
      answer: 1,
      explanation: "Only unbuffered channels make the receiver's earlier writes visible to the sender after the send. The other three hold for both kinds.",
    },
  ],
  exercises: [
    {
      id: 'l4-unbuffered-channels-ex1',
      title: 'Take turns',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Alternate(n)`. Two goroutines, A and B, append to a **shared** slice: A appends `A0`, then B appends `B0`, then `A1`, `B1`, ... up to index `n-1`. Use two unbuffered channels (`aTurn`, `bTurn`) as a baton so only the goroutine holding the turn touches the slice, and return the slice when B has finished. `Alternate(0)` returns an empty result.",
        "No mutex is needed: each handoff is a happens-before edge, so the slice is only ever touched by one goroutine at a time.",
      ),
      starter: `package main

import "fmt"

// Alternate returns [A0 B0 A1 B1 ...] built by two goroutines taking turns.
func Alternate(n int) []string {
	var out []string
	aTurn := make(chan struct{})
	bTurn := make(chan struct{})
	done := make(chan struct{})
	// TODO: start goroutine A and goroutine B, give A the first turn,
	// wait for done, return out.
	_, _, _ = aTurn, bTurn, done
	return out
}

func main() {
	fmt.Println(Alternate(3))
}`,
      solution: `package main

import "fmt"

// Alternate returns [A0 B0 A1 B1 ...] built by two goroutines taking turns.
func Alternate(n int) []string {
	var out []string
	aTurn := make(chan struct{})
	bTurn := make(chan struct{})
	done := make(chan struct{})

	go func() { // A
		for i := range n {
			<-aTurn
			out = append(out, fmt.Sprint("A", i))
			bTurn <- struct{}{}
		}
	}()
	go func() { // B
		defer close(done)
		for i := range n {
			<-bTurn
			out = append(out, fmt.Sprint("B", i))
			if i < n-1 {
				aTurn <- struct{}{}
			}
		}
	}()

	if n > 0 {
		aTurn <- struct{}{} // A goes first
	}
	<-done
	return out
}

func main() {
	fmt.Println(Alternate(3))
}`,
      hints: [
        "A loops n times: wait for `<-aTurn`, append, then hand over with `bTurn <- struct{}{}`.",
        "B does the mirror image, but must not send on `aTurn` after its last turn (nobody would receive). It closes `done` when finished.",
        "Main starts the game with `aTurn <- struct{}{}` (only if n > 0) and then waits on `<-done`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"fmt"
	"testing"
)

func TestAlternate(t *testing.T) {
	for _, n := range []int{1, 4, 50} {
		got := Alternate(n)
		if len(got) != 2*n {
			t.Fatalf("Alternate(%d) has %d entries, want %d", n, len(got), 2*n)
		}
		for i := range n {
			if got[2*i] != fmt.Sprint("A", i) || got[2*i+1] != fmt.Sprint("B", i) {
				t.Fatalf("Alternate(%d) = %v: wrong order at turn %d", n, got, i)
			}
		}
	}
	if got := Alternate(0); len(got) != 0 {
		t.Fatalf("Alternate(0) = %v, want empty", got)
	}
}`,
      },
      expectedOutputDescription: '`TestAlternate` passes; `main` prints `[A0 B0 A1 B1 A2 B2]`.',
    },
  ],
  summary: [
    'An unbuffered channel has no storage: a send completes only when a receiver takes the value (a rendezvous).',
    'It synchronizes both ways: the send happens before the receive completes, and the receive happens before the send completes.',
    'A completed send means "received", not "processed"; use an acknowledgement for that.',
    'Every unbuffered send needs a concurrent receiver; waiting for senders before receiving deadlocks, abandoned receivers leak senders.',
  ],
  furtherReading: [
    { title: 'The Go Memory Model: Channel communication', url: 'https://go.dev/ref/mem#chan', kind: 'spec' },
    { title: 'Language spec: Channel types', url: 'https://go.dev/ref/spec#Channel_types', kind: 'spec' },
    { title: 'Go by Example: Channel Synchronization', url: 'https://gobyexample.com/channel-synchronization', kind: 'tutorial' },
  ],
  glossary: ['unbuffered-channel', 'happens-before', 'deadlock', 'goroutine-leak', 'channel'],
  thinking: {
    model: "An unbuffered channel is a handshake: sender and receiver must meet, and neither moves on until the value has changed hands. Every send asks 'is anybody there?' and waits for an answer.",
    questions: [
      'At the moment of this send, is a receiver guaranteed to show up eventually?',
      'Could the receiver give up (timeout, early return) and leave the sender stuck forever?',
      'Am I using the handshake to know the receiver has the value, or wrongly assuming it finished with it?',
      'Is lockstep the point here, or is it throttling throughput?',
    ],
    approach: [
      'For each send, name the matching receive and the goroutine that runs it.',
      'Walk the failure path: if the receiver returns early, what happens to the blocked sender?',
      'If the sender must never block on an abandoned receiver, give a single-result channel a buffer of 1 or a cancellation case.',
      "If you need to know the receiver's work is done, add an explicit reply (another channel or a WaitGroup).",
    ],
    rulesOfThumb: [
      'Reach for unbuffered when you want synchronization; reach for a buffer when you want decoupling.',
      'A goroutine that sends one result on an unbuffered channel leaks if the caller stops listening.',
      'Ping-pong over unbuffered channels gives strict turns but costs a goroutine switch per step.',
    ],
    misconceptions: [
      {
        myth: 'When an unbuffered send returns, the receiver has processed the value.',
        reality: 'It only means the receiver took it; the guarantee covers the receive, not the work that follows.',
      },
    ],
    models: ['run-it-in-your-head', 'what-if-it-fails'],
  },
}
