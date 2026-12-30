import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

export const lesson: Lesson = {
  id: 'l4-channel-directions',
  moduleId: 'l4-m13-channel-directions',
  title: 'Directional channel types',
  minutes: 10,
  objectives: [
    'Read and write the types `chan<- T` (send-only) and `<-chan T` (receive-only)',
    'Explain the implicit conversion from `chan T` to a directional type, and why there is no way back',
    'Use directions in function signatures to document and enforce channel ownership',
    'Recognize the compile errors directional types produce',
  ],
  skills: ['concurrency'],
  intro: md(
    "Every channel you have made so far was **bidirectional**: anyone holding it could send, receive and close. That is more power than most code needs. A pipeline stage should only read its input and only write its output; a consumer should never be able to close a channel it doesn't own.",
    "Go lets you say that in the type. `chan<- T` is a **send-only** channel, `<-chan T` is a **receive-only** channel. Put them in function signatures and the compiler rejects any operation the function shouldn't do. The ownership rules from earlier lessons (the sender closes, consumers only receive) stop being conventions and become type errors.",
  ),
  analogy: md(
    "A mailbox has a slot on the front and a locked door on the back. The mail carrier gets access to the slot only (send-only); the owner gets the key to the back door (receive-only). It's the same box, but each person's access is limited to their job, so the carrier can't take letters out and the owner can't post into their own box by mistake.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'pipeline' } },
    caption: md(
      "**Conceptual simulation** (not real execution). In the source panel, `gen` and `sq` both **return** `<-chan int`: each stage creates its own output channel, keeps the right to send on and close it, and hands callers a receive-only view. `sq(in <-chan int)` can only read its input. Step through and notice that each channel is closed by exactly one goroutine, the one that sends on it, which is what the directional types guarantee.",
    ),
  },
  internals: md(
    "### Spec guarantee",
    "- A channel type has an optional direction: `chan T` (bidirectional), `chan<- T` (send only), `<-chan T` (receive only).\n- A value of type `chan T` is **assignable** to `chan<- T` or `<-chan T` (when the element types are identical). This happens implicitly when you pass a channel to a function or return it.\n- There is **no** conversion from a directional channel back to `chan T`, or from send-only to receive-only.\n- Sending on a receive-only channel, receiving from (or ranging over) a send-only channel, and closing a receive-only channel are all compile errors.",
    "The `<-` binds to the leftmost `chan` possible, so `chan<- chan int` is a send-only channel of `chan int`, while `chan (<-chan int)` needs parentheses to mean a bidirectional channel of receive-only channels.",
    "### At run time",
    "Direction is purely a **compile-time** restriction. All three types refer to the same runtime channel object (`runtime.hchan` in gc); converting `chan T` to `<-chan T` copies a pointer and costs nothing. `%T` prints the static type you hold, which is why the example shows three different types for one channel.",
    "### Ownership",
    "The usual design: the goroutine that **creates** a channel also sends on it and closes it, and it exposes only `<-chan T` to the outside. Consumers can range over the channel but cannot close it, so \"close from the wrong side\" panics become impossible to write.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// produce may only send on out.
func produce(out chan<- int, n int) {
	defer close(out)
	for i := 1; i <= n; i++ {
		out <- i
	}
}

// square may only receive from in and send on out.
func square(in <-chan int, out chan<- int) {
	defer close(out)
	for v := range in {
		out <- v * v
	}
}

// sum may only receive from in.
func sum(in <-chan int) int {
	total := 0
	for v := range in {
		total += v
	}
	return total
}

func main() {
	nums := make(chan int)    // bidirectional: main owns both ends
	squares := make(chan int) // bidirectional
	go produce(nums, 4)       // implicitly converted to chan<- int
	go square(nums, squares)  // to <-chan int and chan<- int
	fmt.Println("sum of squares:", sum(squares))

	var ro <-chan int = squares
	var so chan<- int = squares
	fmt.Printf("%T %T %T\\n", squares, ro, so)
}`,
    expectedOutput: `sum of squares: 30
chan int <-chan int chan<- int`,
  },
  walkthrough: [
    { lines: [5, 11], text: "`produce` takes `chan<- int`: it can send and close (closing is allowed on send-only channels, because closing is the sender's job), but `<-out` would not compile." },
    { lines: [13, 19], text: "`square` reads `in` and writes `out`. The signature alone tells a reader the data flow: in comes in, out goes out. It closes only the channel it sends on." },
    { lines: [21, 28], text: "`sum` only receives. It cannot close `in` or send on it." },
    { lines: [30, 35], text: "main creates bidirectional channels and passes them to the stages. Each call implicitly converts `chan int` to the parameter's directional type. 1 + 4 + 9 + 16 = 30." },
    { lines: [37, 39], text: "The same channel seen through three static types. Assigning to a directional variable is implicit; there is no way to assign `ro` or `so` back to a `chan int`." },
  ],
  mistakes: [
    {
      title: 'Sending on a receive-only channel',
      wrong: `func produce(out <-chan int) {
	out <- 1
}`,
      right: `func produce(out chan<- int) {
	out <- 1
}`,
      explanation: md(
        "The arrow is on the wrong side. Read the type left to right: `<-chan` means values come **out of** the channel to you; `chan<-` means values go **into** it. The compiler says:",
        fence(`./main.go:4:2: invalid operation: cannot send to receive-only channel <-chan int out (variable of type <-chan int)`, 'text'),
      ),
    },
    {
      title: 'Closing a channel you only receive from',
      wrong: `func consume(in <-chan int) {
	for v := range in {
		fmt.Println(v)
	}
	close(in)
}`,
      right: `func consume(in <-chan int) {
	for v := range in {
		fmt.Println(v)
	}
	// the producer closes in; nothing to do here
}`,
      explanation: md(
        "This is exactly the bug directional types exist to catch. Closing is the sender's job:",
        fence(`./main.go:9:8: invalid operation: cannot close receive-only channel in (variable of type <-chan int)`, 'text'),
      ),
    },
    {
      title: 'Trying to get the bidirectional channel back',
      wrong: `func grab(ch <-chan int) chan int {
	return ch
}`,
      right: `// keep the bidirectional value where it was created,
// and pass the directional view to others`,
      explanation: md(
        "There is no conversion from a directional channel to `chan T`; the restriction is one-way on purpose.",
        fence(`./main.go:4:9: cannot use ch (variable of type <-chan int) as chan int value in return statement`, 'text'),
      ),
    },
    {
      title: 'Taking a bidirectional parameter "just in case"',
      wrong: `func worker(jobs chan Job, results chan Result)`,
      right: `func worker(jobs <-chan Job, results chan<- Result)`,
      explanation: "It compiles, but you lose the documentation and the safety: a later edit can close `jobs` from inside a worker and crash the program at run time with `panic: close of closed channel` or `send on closed channel`. Give every parameter the narrowest direction it needs.",
    },
  ],
  bestPractices: [
    "Give channel parameters a direction whenever the function only sends or only receives.",
    "Return `<-chan T` from functions that create and feed a channel (generators, pipeline stages).",
    "Keep the bidirectional `chan T` value in the one place that creates the channel; hand out directional views.",
    "Read `<-chan` as \"receive from\" and `chan<-` as \"send into\": the arrow shows the direction data flows.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which statement compiles inside `func f(ch chan<- int)`?',
      options: ['`v := <-ch`', '`for v := range ch {}`', '`close(ch)`', '`v, ok := <-ch`'],
      answer: 2,
      explanation: "A send-only channel allows sending and closing. Every form of receive, including range, is a compile error.",
    },
    {
      kind: 'predict',
      prompt: 'Directions only change the static type. What does this print?',
      code: `package main

import "fmt"

func fill(out chan<- string) {
	out <- "a"
	out <- "b"
	close(out)
}

func main() {
	ch := make(chan string, 2)
	fill(ch)
	var in <-chan string = ch
	for s := range in {
		fmt.Print(s)
	}
	fmt.Println(" len:", len(in), "cap:", cap(in))
}`,
      answer: 'ab len: 0 cap: 2',
      explanation: "`fill` sends into the buffer (no goroutine needed, the buffer has room) and closes. `in` is the same channel viewed as receive-only, so ranging over it drains both values. `len` and `cap` work on any direction.",
    },
    {
      kind: 'findbug',
      prompt: 'This does not compile. Click the line with the error.',
      code: `func stage(in <-chan int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(in)
		for v := range in {
			out <- v + 1
		}
	}()
	return out
}`,
      bugLines: [4],
      explanation: "The stage closes its **input**, which it may only receive from: `cannot close receive-only channel in`. It should `defer close(out)`, the channel it created and sends on.",
    },
    {
      kind: 'mcq',
      prompt: 'Is there a run-time cost to passing a `chan int` as a `<-chan int`?',
      options: [
        'Yes: a new channel is allocated that forwards values',
        'Yes: every receive checks the direction at run time',
        'No: it is the same channel; direction is checked only by the compiler',
        'No, but only if the channel is unbuffered',
      ],
      answer: 2,
      explanation: "Directional types are a compile-time restriction on the same underlying channel. Nothing is copied except the reference.",
    },
  ],
  exercises: [
    {
      id: 'l4-channel-directions-ex1',
      title: 'Fix the arrows',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "This program does not compile: the channel parameters have the wrong directions. Fix **only the function signatures** so that each function gets exactly the access it needs, and the program prints:",
        fence(`2
4
6`, 'text'),
      ),
      starter: `package main

import "fmt"

func emit(out <-chan int) {
	defer close(out)
	for i := 1; i <= 3; i++ {
		out <- i
	}
}

func double(in chan<- int, out <-chan int) {
	defer close(out)
	for v := range in {
		out <- v * 2
	}
}

func main() {
	a := make(chan int)
	b := make(chan int)
	go emit(a)
	go double(a, b)
	for v := range b {
		fmt.Println(v)
	}
}`,
      solution: `package main

import "fmt"

func emit(out chan<- int) {
	defer close(out)
	for i := 1; i <= 3; i++ {
		out <- i
	}
}

func double(in <-chan int, out chan<- int) {
	defer close(out)
	for v := range in {
		out <- v * 2
	}
}

func main() {
	a := make(chan int)
	b := make(chan int)
	go emit(a)
	go double(a, b)
	for v := range b {
		fmt.Println(v)
	}
}`,
      hints: [
        "Read the compiler errors: they name each operation the current direction forbids.",
        "A function that sends on and closes a channel needs `chan<- int`.",
        "A function that only ranges over a channel needs `<-chan int`.",
      ],
      check: { type: 'output', expected: `2
4
6` },
      expectedOutputDescription: 'Prints 2, 4 and 6 on separate lines.',
    },
    {
      id: 'l4-channel-directions-ex2',
      title: 'Stages that return receive-only channels',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Write two pipeline stages with these exact signatures:",
        "- `Emit(nums ...int) <-chan int` sends each number, in order, then closes its channel.\n- `AddOne(in <-chan int) <-chan int` sends `v + 1` for every `v` from `in`, then closes its channel.",
        "Each must create its own output channel, start a goroutine to feed it, and return immediately. The test checks the values and that every channel gets closed.",
      ),
      starter: `package main

import "fmt"

// Emit sends each of nums on the returned channel, then closes it.
func Emit(nums ...int) <-chan int {
	// TODO
	return nil
}

// AddOne sends v+1 for every v received from in, then closes the returned channel.
func AddOne(in <-chan int) <-chan int {
	// TODO
	return nil
}

func main() {
	for v := range AddOne(Emit(1, 2, 3)) {
		fmt.Println(v)
	}
}`,
      solution: `package main

import "fmt"

// Emit sends each of nums on the returned channel, then closes it.
func Emit(nums ...int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for _, n := range nums {
			out <- n
		}
	}()
	return out
}

// AddOne sends v+1 for every v received from in, then closes the returned channel.
func AddOne(in <-chan int) <-chan int {
	out := make(chan int)
	go func() {
		defer close(out)
		for v := range in {
			out <- v + 1
		}
	}()
	return out
}

func main() {
	for v := range AddOne(Emit(1, 2, 3)) {
		fmt.Println(v)
	}
}`,
      hints: [
        "Inside each function, `out := make(chan int)` is bidirectional; returning it converts it to `<-chan int` automatically.",
        "Start a goroutine that does the sending, and return `out` right away, otherwise the unbuffered send blocks forever.",
        "Begin each goroutine with `defer close(out)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
	"time"
)

func drain(t *testing.T, name string, ch <-chan int) []int {
	t.Helper()
	if ch == nil {
		t.Fatalf("%s returned a nil channel", name)
	}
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
			t.Fatalf("%s: channel not closed within 2s (got %v)", name, got)
		}
	}
}

func TestEmit(t *testing.T) {
	if got := drain(t, "Emit", Emit(4, 5, 6)); !slices.Equal(got, []int{4, 5, 6}) {
		t.Fatalf("Emit(4, 5, 6) yielded %v", got)
	}
	if got := drain(t, "Emit", Emit()); len(got) != 0 {
		t.Fatalf("Emit() yielded %v, want nothing", got)
	}
}

func TestAddOne(t *testing.T) {
	if got := drain(t, "AddOne", AddOne(Emit(1, 2, 3))); !slices.Equal(got, []int{2, 3, 4}) {
		t.Fatalf("AddOne(Emit(1, 2, 3)) yielded %v, want [2 3 4]", got)
	}
}`,
      },
      expectedOutputDescription: '`TestEmit` and `TestAddOne` pass.',
    },
  ],
  summary: [
    '`chan<- T` is send-only, `<-chan T` is receive-only; the arrow shows which way data flows.',
    '`chan T` converts implicitly to either direction; nothing converts back.',
    'Send-only channels can be sent on and closed, but not received from; receive-only channels can be received from (and ranged over), but not sent on or closed.',
    'Directions are compile-time only: same channel, zero run-time cost.',
    'Return `<-chan T` from producers and take directional parameters to make ownership a type error, not a convention.',
  ],
  furtherReading: [
    { title: 'Language spec: Channel types', url: 'https://go.dev/ref/spec#Channel_types', kind: 'spec' },
    { title: 'Go by Example: Channel Directions', url: 'https://gobyexample.com/channel-directions', kind: 'tutorial' },
    { title: 'Go Concurrency Patterns: Pipelines and cancellation', url: 'https://go.dev/blog/pipelines', kind: 'blog' },
  ],
  glossary: ['channel-direction', 'channel', 'close-channel', 'pipeline-pattern'],
  thinking: {
    model: 'Channel direction types are permissions written into a signature: `chan<- T` may only send, `<-chan T` may only receive. Narrowing is automatic and widening is impossible, so the compiler enforces who owns which end.',
    questions: [
      'Does this function send, receive, or both?',
      'Can its signature say so with a directional type?',
      'Which function holds the bidirectional `chan T` (the owner), and is it the only one?',
      'Does a function that only receives try to close?',
    ],
    approach: [
      'Create the channel as `chan T` in the owner only.',
      'Give every parameter the narrowest direction the function needs.',
      'Return `<-chan T` from producers.',
      'Treat the resulting compile errors as ownership bugs, not as a reason to widen the type.',
    ],
    rulesOfThumb: [
      'Read the arrow against `chan`: pointing into chan means send-only, pointing out means receive-only.',
      'Closing needs send permission; a receive-only channel cannot be closed.',
      "A bidirectional parameter 'just in case' throws away a free compile-time check.",
    ],
    misconceptions: [
      {
        myth: 'You can convert a `<-chan T` back to `chan T` when you need to.',
        reality: 'There is no way back; the narrowing is one-way, which is exactly what makes it a guarantee.',
      },
    ],
    models: ['boundaries-and-contracts', 'one-owner-per-resource'],
  },
}
