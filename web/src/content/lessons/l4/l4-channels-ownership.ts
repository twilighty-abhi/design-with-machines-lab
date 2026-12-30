import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-channels-ownership',
  moduleId: 'l4-m07-channels',
  title: 'Channel ownership',
  minutes: 10,
  objectives: [
    'Assign each channel an owner that creates it, writes to it and closes it',
    'Use directional channel types (chan<- T and <-chan T) to make ownership checkable by the compiler',
    'Write a function that returns a receive-only channel it owns (a generator)',
    'Explain how clear ownership prevents panics, deadlocks and leaks',
  ],
  skills: ['concurrency'],
  intro: md(
    "Most channel bugs come from confusion about who is responsible for what: two goroutines both closing a channel, a reader closing it while a writer is still sending, nobody closing it so a reader waits forever. The fix is a convention: **every channel has one owner**.",
    "The owner is the goroutine that **creates** the channel, is the **only one that writes** to it, and **closes** it when it has nothing more to send. Everyone else only **reads**. Readers need to know just two things: when a value arrives, and when the channel is closed.",
    "Go lets you write this down in the type system. `chan<- T` is a send-only channel and `<-chan T` is a receive-only channel. An owner returns `<-chan T` to its readers, and the compiler rejects any attempt by a reader to send or close.",
  ),
  analogy: md(
    "A newsletter has one publisher. The publisher creates the mailing list, sends every issue, and sends the final \"this newsletter is ending\" notice. Subscribers only read. If subscribers could also publish or shut the list down, readers would get duplicate goodbye notices or issues after the goodbye. Directional types are the publisher keeping the send button to themselves.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'pipeline' } },
    caption: md(
      "**Conceptual simulation.** Each stage of `gen → sq → print` owns exactly one channel: it creates it, is its only sender, and closes it when its input runs out. Step to the end and watch the closes ripple down the pipeline, each one ending the next stage's `range` loop.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- `chan T` is bidirectional, `chan<- T` can only send (and be closed), `<-chan T` can only receive. `<-` binds to the leftmost `chan` possible: `chan<- chan int` is a send-only channel of `chan int`.\n- A bidirectional channel value is **assignable** to either directional type, implicitly: passing `ch` to a `func(out chan<- int)` parameter just works. The reverse is not allowed.\n- Sending on a receive-only channel, receiving from a send-only one, or closing a receive-only one are **compile-time errors**.\n- Direction is purely static: at run time it is the same channel.",
    "### Compiler errors you'll see",
    "Recorded with Go 1.27.5:",
    fence(`./main.go:4:9: invalid operation: cannot receive from send-only channel chan<- int out (variable of type chan<- int)
./main.go:9:2: invalid operation: cannot send to receive-only channel <-chan int in (variable of type <-chan int)
./main.go:10:8: invalid operation: cannot close receive-only channel in (variable of type <-chan int)
./main.go:15:19: cannot use r (variable of type <-chan int) as chan int value in variable declaration`, 'text'),
    "### Why ownership prevents the classic bugs",
    "- **Send on closed channel** and **close of closed channel** both panic (module 10). With one writer that is also the closer, neither can happen: the owner closes only after its last send, exactly once (`defer close(out)` makes that easy).\n- **Readers waiting forever.** If the owner always closes when done, readers using `for v := range ch` always terminate.\n- **Writers blocked forever.** Readers must keep reading until the channel is closed (or signal the owner to stop, module 10). Ownership makes that contract explicit.",
    "### The generator pattern",
    "A function that creates a channel, starts a goroutine that fills and then closes it, and returns it as `<-chan T` is a *generator*. The caller cannot misuse the channel, and the function's signature documents the whole contract.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// countTo owns the channel it returns: it creates it, is the only
// writer, and closes it. Callers get a receive-only view.
func countTo(n int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out) // the owner closes, exactly once
		for i := 1; i <= n; i++ {
			out <- i
		}
	}()
	return out
}

// square only reads in, and owns the channel it returns.
func square(in <-chan int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for v := range in { // ends when in is closed
			out <- v * v
		}
	}()
	return out
}

// printAll only consumes.
func printAll(in <-chan int) {
	for v := range in {
		fmt.Print(v, " ")
	}
	fmt.Println()
}

func main() {
	printAll(countTo(5))
	printAll(square(countTo(4)))
}`,
    expectedOutput: `1 2 3 4 5
1 4 9 16`,
  },
  walkthrough: [
    { lines: [5, 16], text: "`countTo` is a generator. Its `out` is bidirectional inside the function, but the return type `<-chan int` turns it into a receive-only view for callers (an implicit conversion)." },
    { lines: [10, 13], text: "`defer close(out)` runs after the last send. Closing means \"no more values\" (module 10); `range` on the reader side relies on it to stop." },
    { lines: [18, 28], text: "`square` is both a reader (of `in`) and an owner (of its own `out`). It never closes `in`: that belongs to `countTo`." },
    { lines: [30, 36], text: "`printAll` takes `<-chan int`, so it could not send or close even by mistake: the compiler would reject it." },
    { lines: [38, 41], text: "Composing owners gives a pipeline: `countTo(4)` feeds `square`, which feeds `printAll`. Values arrive in order because each stage is a single goroutine." },
  ],
  mistakes: [
    {
      title: 'The reader closes the channel',
      wrong: `func consume(in chan int) {
	for v := range in {
		if v < 0 {
			close(in) // the writer may still send: panic
			return
		}
	}
}`,
      right: `func consume(in <-chan int) error {
	for v := range in {
		if v < 0 {
			// to stop the producer early, signal it with a done
			// channel or a context (module 10); don't close in
			return errors.New("negative value")
		}
	}
	return nil
}`,
      explanation: "If a reader closes a channel the owner is still writing to, the owner's next send panics with `send on closed channel`. Declaring the parameter as `<-chan int` makes `close(in)` a compile error. To stop the producer early, signal it; don't close its channel.",
    },
    {
      title: 'Several writers, and one of them closes',
      wrong: `for _, url := range urls {
	go func() {
		out <- fetch(url)
		close(out) // the first goroutine to finish closes it for everyone
	}()
}`,
      right: `var wg sync.WaitGroup
for _, url := range urls {
	wg.Go(func() { out <- fetch(url) })
}
go func() {
	wg.Wait()
	close(out) // one closer, after every writer is done
}()`,
      explanation: "With several writers, no single writer knows when the others are done. Give the close to one coordinator that waits for all writers (a WaitGroup), so the channel still has exactly one closer.",
    },
    {
      title: 'Using bidirectional channel types everywhere',
      wrong: `func worker(jobs chan Job, results chan Result) { ... }`,
      right: `func worker(jobs <-chan Job, results chan<- Result) { ... }`,
      explanation: "Bidirectional parameters compile, but they hide intent and let a worker accidentally send on `jobs` or close `results`. Directional types are free documentation that the compiler enforces.",
    },
  ],
  bestPractices: [
    "Give every channel one owner that creates it, is its only writer and closes it.",
    "Return `<-chan T` from functions that produce values; take `<-chan T` or `chan<- T` parameters, not `chan T`.",
    "Close from the writer side, once, typically with `defer close(out)`; never close from a reader.",
    "With multiple writers, let a single coordinator close after a WaitGroup says all writers are done.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which goroutine should close a channel?',
      options: [
        'Any goroutine that receives from it',
        'The owner: the (single) sender, after its last send',
        'The garbage collector closes channels automatically',
        'Whichever goroutine finishes last',
      ],
      answer: 1,
      explanation: "Close means \"no more values will be sent\", which only the sender knows. Closing from a receiver risks a send on a closed channel, which panics.",
    },
    {
      kind: 'findbug',
      prompt: 'This does not compile. Click the line with the error.',
      code: `func fill(out chan<- int) {
	for i := range 3 {
		out <- i
	}
	close(out)
}

func drain(in <-chan int) {
	for v := range in {
		fmt.Println(v)
	}
	close(in)
}`,
      bugLines: [12],
      explanation: "`in` is receive-only, and closing a receive-only channel is a compile error: `invalid operation: cannot close receive-only channel in`. Closing `out` on line 5 is fine: send-only channels may be closed, and `fill` is the writer.",
    },
    {
      kind: 'mcq',
      prompt: '`ch := make(chan int)`. Which assignment does **not** compile?',
      options: [
        'var s chan<- int = ch',
        'var r <-chan int = ch',
        'var r <-chan int = ch; var b chan int = r',
        'passing ch to func f(c <-chan int)',
      ],
      answer: 2,
      explanation: "A bidirectional channel converts implicitly to either direction, but a directional channel can't be turned back into a bidirectional one.",
    },
    {
      kind: 'predict',
      prompt: 'A generator returning a receive-only channel. What does this print?',
      code: `package main

import "fmt"

func letters(s string) <-chan rune {
	out := make(chan rune)
	go func() {
		defer close(out)
		for _, r := range s {
			out <- r
		}
	}()
	return out
}

func main() {
	n := 0
	for r := range letters("héllo") {
		if r != 'l' {
			n++
		}
	}
	fmt.Println(n)
}`,
      answer: '3',
      explanation: "The generator sends the five runes h, é, l, l, o and closes the channel, which ends the `range`. Three of them are not 'l'.",
    },
  ],
  exercises: [
    {
      id: 'l4-channels-ownership-ex1',
      title: 'A generator that owns its channel',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Evens(nums []int) <-chan int`. It must create a channel, start a goroutine that sends every even number from `nums` in order, **close** the channel when done, and return it as receive-only.",
        "The test ranges over the result with a timeout; if the channel is never closed, it fails instead of hanging.",
      ),
      starter: `package main

import "fmt"

// Evens returns a channel that yields the even numbers of nums in order,
// then is closed.
func Evens(nums []int) <-chan int {
	// TODO
	return nil
}

func main() {
	for v := range Evens([]int{1, 2, 3, 4, 5, 6}) {
		fmt.Print(v, " ")
	}
	fmt.Println()
}`,
      solution: `package main

import "fmt"

// Evens returns a channel that yields the even numbers of nums in order,
// then is closed.
func Evens(nums []int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for _, n := range nums {
			if n%2 == 0 {
				out <- n
			}
		}
	}()
	return out
}

func main() {
	for v := range Evens([]int{1, 2, 3, 4, 5, 6}) {
		fmt.Print(v, " ")
	}
	fmt.Println()
}`,
      hints: [
        "Create `out := make(chan int)` and return it at the end; the return type converts it to receive-only.",
        "Start a goroutine that loops over `nums` and sends even values with `out <- n`.",
        "Put `defer close(out)` at the top of that goroutine so the reader's `range` ends.",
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
			t.Fatalf("channel not closed after %v values (or nil channel)", got)
		}
	}
}

func TestEvens(t *testing.T) {
	if got := collect(t, Evens([]int{7, 2, -4, 9, 10, 0})); !slices.Equal(got, []int{2, -4, 10, 0}) {
		t.Fatalf("Evens = %v, want [2 -4 10 0]", got)
	}
	if got := collect(t, Evens(nil)); len(got) != 0 {
		t.Fatalf("Evens(nil) = %v, want no values", got)
	}
}`,
      },
      expectedOutputDescription: '`TestEvens` passes; `main` prints `2 4 6`.',
    },
  ],
  summary: [
    'Every channel should have one owner: it creates the channel, is the only writer, and closes it.',
    'Readers only receive; they never close a channel they did not create.',
    '`chan<- T` (send-only) and `<-chan T` (receive-only) make the roles compiler-checked; bidirectional channels convert to them implicitly.',
    'Generators return `<-chan T` and close it when done, so callers can simply `range` over the result.',
  ],
  furtherReading: [
    { title: 'Language spec: Channel types (direction)', url: 'https://go.dev/ref/spec#Channel_types', kind: 'spec' },
    { title: 'Go Concurrency Patterns: Pipelines and cancellation', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
    { title: 'Go by Example: Channel Directions', url: 'https://gobyexample.com/channel-directions', kind: 'tutorial' },
  ],
  glossary: ['channel', 'channel-direction', 'close-channel', 'confinement', 'goroutine-leak'],
  thinking: {
    model: 'Every channel should have exactly one owner: the goroutine that makes it, writes to it and closes it. Everyone else only reads, through a `<-chan T`. Most channel bugs are two goroutines that each think they own it, or none that does.',
    questions: [
      'Which single goroutine creates, sends on and closes this channel?',
      'Can the compiler see that, through `chan<-` and `<-chan` types in signatures?',
      'With several writers, who coordinates the close?',
      'When the owner stops, does every reader find out?',
    ],
    approach: [
      "Write the owner's lifetime first: make the channel, start the writer, `defer close` in it.",
      'Return the channel as `<-chan T` so callers cannot send or close.',
      'For several writers, hand the close to a coordinator that waits for all of them.',
      'Check that every reader stops on close or on cancellation.',
    ],
    rulesOfThumb: [
      'The goroutine that writes is the one that closes; readers never close.',
      'A function that starts a goroutine and returns `<-chan T` owns that channel; that is the generator shape.',
      "If you cannot name a channel's owner, the design is not finished.",
    ],
    misconceptions: [
      {
        myth: 'Channel ownership is a style preference.',
        reality: 'It prevents real failures: sending on a closed channel panics, closing twice panics, and a channel nobody closes strands its readers.',
      },
    ],
    models: ['one-owner-per-resource', 'boundaries-and-contracts'],
  },
}
