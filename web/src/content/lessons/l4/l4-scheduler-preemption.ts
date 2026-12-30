import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-scheduler-preemption',
  moduleId: 'l4-m05-scheduler',
  title: 'Work stealing and preemption',
  minutes: 12,
  objectives: [
    'Explain how an idle P finds work by stealing half of another P\'s run queue',
    'Explain cooperative vs asynchronous preemption and what changed in Go 1.14',
    'Recognize the old "tight loop hangs the program" problem and why it no longer happens',
    'Know what runtime.Gosched does and why you rarely need it',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "A scheduler has two balancing problems. **Work stealing** handles uneven queues: when one P runs out of goroutines while another has a long queue, the idle P takes half of the other's work instead of sitting idle. **Preemption** handles greedy goroutines: a goroutine that computes for a long time without blocking must be interrupted so others get a turn.",
    "Before Go 1.14, preemption was cooperative: a goroutine could only be switched out at certain points, mainly function calls. A tight loop with no calls could hold its P indefinitely, starving other goroutines and even stalling the garbage collector. **Since Go 1.14** the runtime can preempt goroutines asynchronously, almost anywhere, using OS signals.",
  ),
  analogy: md(
    "Work stealing: a cashier with an empty line waves over half of the customers from the longest line. Preemption: a supervisor taps a cashier on the shoulder after 10 minutes with one customer and says \"put them aside for a moment, serve the next person\". Before Go 1.14 the supervisor could only tap at the moment the cashier looked up from the till (a function call); a cashier who never looked up was never interrupted.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'scheduler', workers: 3 } },
    caption: md(
      "**Conceptual simulation.** Step until a P empties its queue: the event log shows it checking the global queue and then stealing half of another P's local queue. Keep stepping to see a goroutine that has used up its time slice get preempted and moved to the global queue. Timings are ticks, not real milliseconds.",
    ),
  },
  internals: md(
    "### Work stealing (gc implementation detail)",
    "When a P has nothing in `runnext`, its local queue or the global queue, and the network poller has nothing ready, its M becomes a *spinning* M and tries to steal: it visits the other Ps in a random order and takes **half** of the first non-empty local queue it finds (the oldest half, rounded up). Stealing another P's `runnext` is a last resort. If nothing is found, the M releases its P and sleeps until new work wakes it.",
    "### Cooperative preemption (always present)",
    "Most function prologues already contain the stack-growth check from the stacks lesson. The runtime asks a goroutine to yield by poisoning that check (setting `stackguard0` to a special value); the next function call then enters the scheduler instead. Blocking on a channel, lock or syscall is also a scheduling point. This is cheap but only works if the goroutine makes calls.",
    "### Asynchronous preemption (Go 1.14+)",
    "The runtime's background monitor thread (`sysmon`) notices a goroutine that has been running for more than about 10 ms (`forcePreemptNS` in `runtime/proc.go`). On most Unix systems it sends the thread a signal (`SIGURG`); the handler checks that the goroutine is at a point where its state can be safely saved and, if so, redirects it into the scheduler. The goroutine resumes later exactly where it was. You can turn it off with `GODEBUG=asyncpreemptoff=1`, which is only useful for debugging.",
    "### What the spec says",
    "Nothing: neither stealing nor preemption is in the language spec. What you can rely on is that the gc runtime does not let one runnable goroutine starve others forever. What you cannot rely on is *when* a goroutine is preempted. Preemption is never a substitute for synchronization.",
    "### A side effect you may see",
    "Because preemption uses signals, a system call can be interrupted by `SIGURG`. The standard library retries on `EINTR`, but code using raw `syscall` or cgo must handle it. The Go 1.14 release notes call this out.",
  ),
  deepDive: md(
    "### Proof that async preemption matters",
    "The example below runs a busy loop on the only P while `main` sleeps. When `main`'s timer fires, it needs that P back. With async preemption the spinner is interrupted after about 10 ms. With it turned off, recorded on Go 1.27.5:",
    fence(`$ GODEBUG=asyncpreemptoff=1 timeout 5 ./spin
$ echo $?
124`, 'text'),
    "Exit code 124 means `timeout` had to kill the program: `main` never got the P back. That is how many Go programs before 1.14 behaved with a tight loop and GOMAXPROCS = 1, and it is also why a tight loop could stall a stop-the-world GC phase on any number of Ps.",
    "### runtime.Gosched",
    "`runtime.Gosched()` puts the current goroutine back on the global run queue and lets others run. Since Go 1.14 it is almost never needed. Calling it to \"give another goroutine a chance\" before reading its result is a timing hack, not synchronization.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"sync/atomic"
	"time"
)

func main() {
	runtime.GOMAXPROCS(1) // a single P

	var stop atomic.Bool
	done := make(chan int)
	go func() {
		n := 0
		for !stop.Load() { // tight loop: no calls, never blocks
			n++
		}
		done <- n
	}()

	start := time.Now()
	time.Sleep(20 * time.Millisecond) // main gives up the only P...
	stop.Store(true)                  // ...and can only run this if the spinner is preempted
	spins := <-done

	fmt.Println("main got the P back:", time.Since(start) < 2*time.Second)
	fmt.Println("spinner made progress:", spins > 0)
}`,
    expectedOutput: `main got the P back: true
spinner made progress: true`,
  },
  walkthrough: [
    { lines: [11, 11], text: "One P, so only one goroutine can run Go code at a time." },
    { lines: [15, 21], text: "The spinner loops without any function call or blocking operation (`stop.Load()` is compiled to a plain atomic load). Cooperative preemption has no point at which to stop it." },
    { lines: [24, 24], text: "`main` sleeps and releases the P; the spinner takes it. After 20 ms `main`'s timer fires and `main` is runnable again, but the P is busy." },
    { lines: [25, 26], text: "`sysmon` sees the spinner has run for more than ~10 ms and preempts it with a signal. `main` gets the P, sets `stop`, and blocks on `<-done`; the spinner resumes, sees `stop` and sends its count." },
    { lines: [28, 29], text: "Both lines print `true`. (The program prints comparisons, not timings, so the output is stable.) With `GODEBUG=asyncpreemptoff=1` it would hang forever." },
  ],
  mistakes: [
    {
      title: 'Using runtime.Gosched as synchronization',
      wrong: `go func() { result = compute() }()
runtime.Gosched() // "let the goroutine finish first"
fmt.Println(result)`,
      right: `var wg sync.WaitGroup
wg.Go(func() { result = compute() })
wg.Wait()
fmt.Println(result)`,
      explanation: "`Gosched` only yields the processor once; it does not wait for anything. On multiple Ps the goroutine may not have started, on a busy machine it may not have finished. It is also a data race. Wait for a real event.",
    },
    {
      title: 'Assuming a goroutine runs uninterrupted between two statements',
      wrong: `// "this loop is short, nobody can run in between"
balance -= amount
log = append(log, amount)`,
      explanation: "Since Go 1.14 a goroutine can be preempted at almost any instruction, and with several Ps other goroutines run in parallel anyway. Invariants that span several statements need a mutex (or a single owner goroutine), regardless of how short the code is.",
    },
    {
      title: 'Reading old advice about tight loops',
      explanation: "Pre-1.14 articles recommend inserting `runtime.Gosched()` into long loops or keeping GOMAXPROCS above 1 to avoid hangs. With asynchronous preemption that advice is obsolete; remove such calls unless a profile shows they help.",
    },
  ],
  bestPractices: [
    "Let the runtime balance work; idle Ps steal from busy ones automatically.",
    "Don't sprinkle `runtime.Gosched()`; since Go 1.14 long loops are preempted asynchronously.",
    "Never rely on when a goroutine is or isn't preempted; protect multi-statement invariants with synchronization.",
    "If you use raw syscalls or cgo, handle `EINTR`: preemption signals can interrupt them.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A P has no runnable goroutines anywhere it normally looks. What does the gc scheduler try before letting its M sleep?',
      options: [
        'It creates new goroutines',
        'It steals half of the local run queue of another P',
        'It preempts the main goroutine',
        'It increases GOMAXPROCS',
      ],
      answer: 1,
      explanation: "Work stealing: the spinning M visits other Ps in random order and takes half of the first non-empty local queue.",
    },
    {
      kind: 'mcq',
      prompt: 'What did Go 1.14 add to the scheduler?',
      options: [
        'Goroutine IDs',
        'Asynchronous preemption: long-running goroutines can be interrupted even in loops without function calls',
        'Work stealing',
        'The P entity',
      ],
      answer: 1,
      explanation: "Before 1.14 preemption only happened at function calls and blocking operations. Since 1.14 the runtime uses signals to preempt goroutines that run for more than ~10 ms.",
    },
    {
      kind: 'findbug',
      prompt: 'This sometimes prints 0. Click the line that wrongly assumes the goroutine has finished.',
      code: `func main() {
	var total int
	go func() {
		for i := range 1000 {
			total += i
		}
	}()
	runtime.Gosched()
	fmt.Println(total)
}`,
      bugLines: [8],
      explanation: "`runtime.Gosched()` yields once; it does not wait for the goroutine to complete, and it creates no happens-before edge, so this is also a data race. Use a WaitGroup or a channel.",
    },
    {
      kind: 'mcq',
      prompt: 'With `GODEBUG=asyncpreemptoff=1` and GOMAXPROCS = 1, a goroutine spins in `for !flag.Load() {}` while `main` sleeps, then wants to set the flag. What happens?',
      options: [
        'main is woken by the timer and sets the flag after the sleep',
        'The program hangs: the spinner never reaches a preemption point, so main never gets the P back',
        'The runtime panics',
        'The spinner is preempted at the next garbage collection',
      ],
      answer: 1,
      explanation: "Without async preemption only cooperative points can stop a goroutine, and this loop has none. That was the pre-1.14 behavior; a GC needing to stop the world would also wait forever.",
    },
  ],
  exercises: [
    {
      id: 'l4-scheduler-preemption-ex1',
      title: 'Steal half the work',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Model work stealing with goroutine IDs in slices (oldest first):",
        "- `StealHalf(victim []int) (keep, stolen []int)`: `stolen` is the **oldest half, rounded up** (`n - n/2` elements from the front), `keep` is the rest. Return new slices that don't share memory with `victim`.\n- `FindWork(ps [][]int, self int) [][]int`: if `ps[self]` is non-empty, return `ps` unchanged. Otherwise visit the other Ps in the order `self+1, self+2, ...` wrapping around (the real runtime uses a random order), steal half from the **first non-empty** one into `ps[self]`, and return `ps`.",
      ),
      starter: `package main

import "fmt"

// StealHalf splits victim: the oldest n-n/2 Gs are stolen, the rest kept.
func StealHalf(victim []int) (keep, stolen []int) {
	// TODO
	return victim, nil
}

// FindWork lets P number self steal from the first non-empty P after it.
func FindWork(ps [][]int, self int) [][]int {
	// TODO
	return ps
}

func main() {
	ps := [][]int{{1, 2, 3, 4, 5}, {}, {6}}
	ps = FindWork(ps, 1)
	fmt.Println(ps)
}`,
      solution: `package main

import "fmt"

// StealHalf splits victim: the oldest n-n/2 Gs are stolen, the rest kept.
func StealHalf(victim []int) (keep, stolen []int) {
	n := len(victim) - len(victim)/2
	stolen = append([]int(nil), victim[:n]...)
	keep = append([]int(nil), victim[n:]...)
	return keep, stolen
}

// FindWork lets P number self steal from the first non-empty P after it.
func FindWork(ps [][]int, self int) [][]int {
	if len(ps[self]) > 0 {
		return ps
	}
	for k := 1; k < len(ps); k++ {
		v := (self + k) % len(ps)
		if len(ps[v]) > 0 {
			ps[v], ps[self] = StealHalf(ps[v])
			return ps
		}
	}
	return ps
}

func main() {
	ps := [][]int{{1, 2, 3, 4, 5}, {}, {6}}
	ps = FindWork(ps, 1)
	fmt.Println(ps)
}`,
      hints: [
        "Rounded-up half: `n := len(victim) - len(victim)/2`. For 5 Gs that is 3, for 1 G it is 1.",
        "Copy with `append([]int(nil), victim[:n]...)` so the result doesn't alias the victim's array.",
        "In FindWork, the candidate index for step `k` is `(self + k) % len(ps)` for `k = 1 .. len(ps)-1`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"fmt"
	"slices"
	"testing"
)

func TestStealHalf(t *testing.T) {
	cases := []struct{ in, keep, stolen []int }{
		{[]int{1, 2, 3, 4, 5}, []int{4, 5}, []int{1, 2, 3}},
		{[]int{1, 2, 3, 4}, []int{3, 4}, []int{1, 2}},
		{[]int{7}, []int{}, []int{7}},
	}
	for _, c := range cases {
		in := slices.Clone(c.in)
		keep, stolen := StealHalf(in)
		if !slices.Equal(keep, c.keep) || !slices.Equal(stolen, c.stolen) {
			t.Errorf("StealHalf(%v) = %v, %v; want %v, %v", c.in, keep, stolen, c.keep, c.stolen)
		}
		if len(stolen) > 0 {
			stolen[0] = -1
			if in[0] == -1 {
				t.Errorf("StealHalf must return copies, not slices of victim")
			}
		}
	}
}

func TestFindWork(t *testing.T) {
	ps := [][]int{{1, 2, 3, 4, 5}, {}, {6}}
	got := fmt.Sprint(FindWork(ps, 1))
	if want := "[[1 2 3 4 5] [6] []]"; got != want {
		t.Errorf("FindWork(.., 1) = %s, want %s (P2 is visited first)", got, want)
	}
	ps = [][]int{{1, 2, 3, 4, 5}, {}, {}}
	got = fmt.Sprint(FindWork(ps, 2))
	if want := "[[4 5] [] [1 2 3]]"; got != want {
		t.Errorf("FindWork(.., 2) = %s, want %s (wraps around to P0)", got, want)
	}
	ps = [][]int{{9}, {8}}
	got = fmt.Sprint(FindWork(ps, 0))
	if want := "[[9] [8]]"; got != want {
		t.Errorf("FindWork with own work = %s, want %s", got, want)
	}
	ps = [][]int{{}, {}}
	got = fmt.Sprint(FindWork(ps, 0))
	if want := "[[] []]"; got != want {
		t.Errorf("FindWork with no work anywhere = %s, want %s", got, want)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass; `main` prints `[[1 2 3 4 5] [6] []]`.',
    },
  ],
  summary: [
    'Idle Ps steal half of another P\'s local run queue, so work spreads across cores without a central lock.',
    'Cooperative preemption happens at function calls and blocking operations; Go 1.14 added asynchronous, signal-based preemption after ~10 ms.',
    'Tight loops can no longer hang a program or stall the GC (unless asyncpreemptoff=1).',
    'runtime.Gosched is rarely needed and is never a substitute for synchronization.',
  ],
  furtherReading: [
    { title: 'Go 1.14 release notes (asynchronous preemption)', url: 'https://go.dev/doc/go1.14', kind: 'official' },
    { title: 'runtime.Gosched', url: 'https://pkg.go.dev/runtime#Gosched', kind: 'package' },
    { title: 'runtime/HACKING.md: scheduler structures', url: 'https://go.dev/src/runtime/HACKING.md', kind: 'official' },
  ],
  glossary: ['preemption', 'scheduler', 'gomaxprocs', 'work-stealing', 'goroutine', 'godebug'],
  thinking: {
    model: 'The runtime may pause your goroutine between almost any two instructions and move work between Ps. Correctness must come from synchronization, never from the hope that a stretch of code runs without interruption.',
    questions: [
      'Does this code assume two statements run back to back with nothing interleaving?',
      'Is `runtime.Gosched` or a short sleep being used to make something happen first?',
      'Is uneven CPU use caused by too few runnable goroutines rather than by the scheduler?',
      'Is this advice from before asynchronous preemption arrived in Go 1.14?',
    ],
    approach: [
      'Assume a preemption at every line, then check that shared state is still protected.',
      'Replace any Gosched or sleep used for ordering with a channel, WaitGroup or lock.',
      'If one goroutine does all the work, split the work; stealing moves goroutines, not work inside one.',
      'Look at preemption and stealing in `go tool trace` rather than reasoning from intuition.',
    ],
    rulesOfThumb: [
      'If a program needs Gosched to be correct, it has a synchronization bug.',
      'On modern Go a tight loop no longer starves other goroutines; drop old tricks that add calls to loops for that reason.',
      'Work stealing balances runnable goroutines across Ps; one huge goroutine still uses one CPU.',
    ],
    misconceptions: [
      {
        myth: 'A goroutine runs until it blocks or calls a function.',
        reality: 'Since Go 1.14 the runtime can preempt a goroutine asynchronously, even inside a loop with no calls.',
      },
      {
        myth: 'Gosched hands control to a particular goroutine.',
        reality: 'It only puts the caller back in a run queue; what runs next is unspecified and may be the caller again.',
      },
    ],
    models: ['run-it-in-your-head', 'invariants-first'],
  },
}
