import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

export const lesson: Lesson = {
  id: 'l6-runtime-scheduler',
  moduleId: 'l6-m24-runtime-internals',
  title: 'Scheduler deep dive',
  minutes: 18,
  glossary: ['scheduler', 'work-stealing', 'preemption', 'gomaxprocs', 'network-poller'],
  objectives: [
    'Revisit G, M and P and the per-P run queues, runnext and the global queue',
    'Follow findRunnable\'s search order, including the 1-in-61 fairness check and work stealing',
    'Explain how syscalls, cgo and the netpoller keep Ps busy while goroutines block',
    'Explain cooperative and asynchronous preemption and what sysmon does',
    'Set GOMAXPROCS sensibly, including the container-aware default since Go 1.25',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "The Go scheduler multiplexes many goroutines onto a few OS threads. You met the G-M-P model in the concurrency level: **G** is a goroutine, **M** an OS thread, **P** a processor slot, a token required to run Go code, with `GOMAXPROCS` of them. This lesson goes one level down, into `src/runtime/proc.go`, to answer the questions that come up in production: where does a new goroutine wait? How does an idle thread find work? What happens when a goroutine blocks in a syscall, on the network, or never blocks at all?",
    "None of this is in the language spec. The spec only says goroutines run concurrently. Everything here is the gc runtime's implementation, current as of Go 1.27, and you should design programs that are correct under **any** schedule. Knowing the scheduler helps you read traces and profiles and pick sane settings.",
  ),
  analogy: md(
    "Think of a kitchen. Ps are cooking stations (GOMAXPROCS of them), Ms are cooks, Gs are order tickets. Each station has its own ticket rail (local run queue) plus a priority clip for the ticket just written (runnext); there's also a shared rail by the door (global queue). An idle cook first checks their own rail, occasionally the shared one, then takes half the tickets from a busy colleague's rail. A cook who has to wait for a delivery (a syscall) leaves the station so another cook can use it. And a head chef (sysmon) walks around, telling anyone who has hogged a station for 10 ms to step aside.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'scheduler', workers: 4 } },
    caption: md(
      "A **conceptual model** of the G-M-P scheduler after `runtime/proc.go`: per-P local queues with a `runnext` slot, a global queue checked every 61st schedule for fairness, work stealing of half a victim's queue, preemption of long-running Gs, and P handoff when a G blocks in a syscall. Time is in discrete ticks and the network poller, GC and timers are left out; the model's own notes list its simplifications.",
    ),
  },
  internals: md(
    "### Run queues",
    "Each P has a **local run queue** of 256 slots (`runq [256]guintptr` in `runtime2.go`) plus a single **`runnext`** slot. `go f()` puts the new G in the creating P's `runnext`; the G previously in `runnext` moves to the tail of the local queue. That favors the newest goroutine, which is often the one its creator is about to wait for (a producer/consumer pair stays on one P, warm in cache). When a local queue is full, half of it moves to the **global run queue**, which is shared and protected by a lock.",
    "Recorded with Go 1.27.5 and `GOMAXPROCS(1)`: three goroutines started in order 1, 2, 3 and joined with a WaitGroup ran as `[3 1 2]` in 79 of 80 runs, and `[2 1 3]` once. Goroutine 3 came from `runnext`, then the queue in FIFO order, and occasionally a background event reshuffles things. It's a good demonstration of the mechanism and of why **you must never depend on it**.",
    "### findRunnable: where an M looks for work",
    "When a G blocks or finishes, its M calls `schedule`, which calls `findRunnable`. The order, simplified from proc.go:",
    "1. Every **61st** schedule on this P, take from the **global** queue first. The comment explains why: otherwise two goroutines that keep respawning each other could monopolize the local queue forever.\n2. The local queue (`runnext` first).\n3. The global queue (taking a batch, up to half a local queue's worth).\n4. A **non-blocking network poll**: goroutines whose sockets became ready.\n5. **Work stealing**: visit the other Ps in random order and steal **half** of one's local queue (`runqgrab` takes `n - n/2`), possibly including its `runnext`, and timers that are due.\n6. Give up the P, then block in the network poller or sleep until woken.",
    "The number of **spinning** Ms (looking for work without finding it yet) is limited to half the number of busy Ps, so idle threads don't burn CPU.",
    "### Blocking: syscalls, cgo and the netpoller",
    "A goroutine blocked on a channel or mutex simply **parks**: its M immediately runs something else. A goroutine in a **blocking system call** or a **cgo call** can't be parked, because the OS thread is stuck in the kernel or in C. It keeps its M, and **sysmon** retakes the P if the call lasts more than a sysmon tick (at least 20 µs) and there's other work, handing it to another M (`handoffp`). When the syscall returns, the G tries to get a P back, or goes to the global queue.",
    "Network I/O avoids that entirely. Sockets are non-blocking, and a goroutine whose read would block registers with the **netpoller** (epoll on Linux, kqueue on BSD/macOS, IOCP on Windows) and parks like a channel wait. Ready goroutines are collected by `netpoll` calls in `findRunnable` and by sysmon. That's how one Go process serves 100,000 idle connections with a handful of threads.",
    "### Preemption",
    "**Synchronous (cooperative)**: every non-leaf function prologue compares the stack pointer with `g.stackguard0` (the `CMPQ SP, 16(R14)` you saw in the assembly lesson). To request preemption, the runtime poisons `stackguard0` so the next check fails; the morestack path notices the request and yields.",
    "**Asynchronous (since Go 1.14)**: a loop without function calls never reaches a prologue. So **sysmon** marks any G that has run for more than **10 ms** (`forcePreemptNS`) for preemption, and the runtime sends its thread a signal (**SIGURG** on Unix). If the G is at an async safe point, the signal handler rewrites its context to call `asyncPreempt`, which saves all registers and enters the scheduler. The example shows a busy loop being preempted; `GODEBUG=asyncpreemptoff=1` disables this.",
  ),
  deepDive: md(
    "### Recorded: what happens without async preemption",
    "The example program run normally prints its lines and exits. With `GODEBUG=asyncpreemptoff=1` (Go 1.27.5), it printed `GOMAXPROCS: 1` and then hung until `timeout 5` killed it (exit 124): the busy loop held the only P, and nothing could take it away. That's how Go behaved before 1.14 for loops without calls.",
    "### sysmon",
    "`sysmon` runs on its own M **without a P**, waking every 20 µs up to every 10 ms depending on activity. It retakes Ps from long syscalls, preempts long-running Gs, polls the network if nobody has for 10 ms, and kicks off forced GCs and scavenging. Because it needs no P, it keeps working even when every P is busy.",
    "### GOMAXPROCS",
    "The default is the number of CPUs available to the process. Since **Go 1.25**, on Linux it also respects the **cgroup CPU bandwidth limit** (a container with a 2-CPU quota gets `GOMAXPROCS=2` even on a 64-core host), and the runtime updates it periodically if the limit or CPU affinity changes. Explicitly setting `GOMAXPROCS` (environment variable or `runtime.GOMAXPROCS`) disables the automatic behavior. Setting it higher than the CPUs you get mainly adds context switches; lower can help latency-sensitive services that share a machine.",
    "### Observing the scheduler",
    "- `GODEBUG=schedtrace=1000` prints a line per second with idle Ps, threads, spinning Ms and run queue lengths; add `scheddetail=1` for per-P/M/G detail.\n- The execution tracer (`go test -trace`, `runtime/trace`, then `go tool trace`) shows exactly when each G ran on which P, and why it blocked.\n- `runtime.NumGoroutine()` and the goroutine profile for counts and stacks.",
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

var spins atomic.Int64

// spin is a tight loop with no function calls, so it never reaches a
// synchronous preemption check (those live in function prologues).
func spin(stop *atomic.Bool) {
	n := int64(0)
	for !stop.Load() {
		n++
	}
	spins.Store(n)
}

func main() {
	runtime.GOMAXPROCS(1) // one P: only one goroutine runs Go code at a time
	fmt.Println("GOMAXPROCS:", runtime.GOMAXPROCS(0))

	var stop atomic.Bool
	go spin(&stop)
	time.Sleep(20 * time.Millisecond) // main parks; spin gets the only P

	// To get here, main had to be scheduled again while spin was still
	// looping. Only asynchronous preemption can take the P away from it.
	stop.Store(true)
	for spins.Load() == 0 {
		runtime.Gosched()
	}
	fmt.Println("main resumed while spin was busy")
}`,
    expectedOutput: `GOMAXPROCS: 1
main resumed while spin was busy`,
  },
  walkthrough: [
    { lines: [11, 20], text: "`spin` loops on an atomic load. `atomic.Bool.Load` is a compiler intrinsic, not a call, so the loop body contains no function prologue and never hits a cooperative preemption check." },
    { lines: [22, 24], text: "With one P, only one goroutine executes Go code at any instant." },
    { lines: [26, 28], text: "`go spin(...)` puts spin in `runnext`. `time.Sleep` parks main, so the P runs spin, which never yields voluntarily." },
    { lines: [30, 35], text: "For main to run this line, the P must be taken away from spin. About 10 ms in, sysmon flags spin and the runtime signals the thread (async preemption); spin goes to the global queue and main's timer has fired, so main runs and sets `stop`. `Gosched` then lets spin observe it and finish." },
    { lines: [36, 36], text: "Deterministic output on any Go since 1.14 with async preemption enabled. With `GODEBUG=asyncpreemptoff=1` the program hangs, as recorded in the deep dive." },
  ],
  mistakes: [
    {
      title: 'Relying on goroutine start order',
      wrong: `for i := range 3 {
	go func() { results = append(results, i) }() // "runs in order with GOMAXPROCS(1)"
}`,
      right: `results := make([]int, 3)
var wg sync.WaitGroup
for i := range 3 {
	wg.Go(func() { results[i] = i }) // each writes its own slot
}
wg.Wait()`,
      explanation: "The `runnext` slot makes the last goroutine run first, and the recorded experiment still produced a different order once in 80 runs. The order is an implementation detail that changes with GOMAXPROCS, load and Go versions. Coordinate explicitly.",
    },
    {
      title: 'Using runtime.Gosched as synchronization',
      wrong: `go worker()
runtime.Gosched() // "now worker has started"`,
      right: `ready := make(chan struct{})
go func() { close(ready); worker() }()
<-ready`,
      explanation: "`Gosched` only yields the P; it guarantees nothing about what runs next or for how long. With several Ps the other goroutine may not even be in this P's queue. Use channels, WaitGroups or mutexes for happens-before relationships.",
    },
    {
      title: 'GOMAXPROCS far above the CPU quota (before Go 1.25)',
      wrong: `# Go 1.24 service in a container limited to 2 CPUs on a 64-core node
# GOMAXPROCS defaults to 64: 64 Ps fight for 2 CPUs of quota -> throttling`,
      right: `# Go 1.25+: default respects the cgroup limit (2)
# older Go: set GOMAXPROCS explicitly or use go.uber.org/automaxprocs`,
      explanation: "Before Go 1.25 the default ignored cgroup CPU limits, so a containerized service ran many more Ps than CPUs it was allowed, causing CFS throttling and latency spikes. Upgrade, or set GOMAXPROCS to match the quota.",
    },
  ],
  bestPractices: [
    "Write code that is correct under any interleaving; treat scheduling order as random.",
    "Use network I/O freely: the netpoller makes blocked connections cheap. Bound concurrent blocking syscalls and cgo calls, which each hold a thread.",
    "Leave async preemption on; use `GODEBUG=asyncpreemptoff=1` only to diagnose suspected signal problems.",
    "On Go 1.25+, let the runtime pick GOMAXPROCS in containers unless you have measurements saying otherwise.",
    "Diagnose scheduling latency with the execution tracer, not with guesses; `schedtrace` gives a quick overview.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why does findRunnable check the **global** run queue first on every 61st schedule of a P?',
      options: [
        'The global queue is faster to access',
        'Fairness: otherwise goroutines that keep respawning each other on the local queue could starve the global queue forever',
        'To balance memory usage between Ps',
        'Because 61 is the size of the global queue',
      ],
      answer: 1,
      explanation: "The proc.go comment says exactly this. Without the periodic check, a P with a never-empty local queue would never look at the global queue, starving everything in it.",
    },
    {
      kind: 'mcq',
      prompt: 'A goroutine calls a blocking `read` syscall on a regular file that takes 50 ms. What happens to its P?',
      options: [
        'The P is blocked for 50 ms along with the thread',
        'The goroutine is parked on the netpoller like a socket read',
        'The goroutine keeps its M in the syscall; sysmon retakes the P and hands it to another M so other goroutines keep running',
        'The runtime kills the syscall after 10 ms',
      ],
      answer: 2,
      explanation: "Regular files aren't pollable on most systems, so the read really blocks the thread. The P is handed off after a sysmon tick when there is other work. Sockets, by contrast, use the netpoller and don't hold a thread.",
    },
    {
      kind: 'mcq',
      prompt: 'How does the runtime preempt `for { x++ }`, a loop with no function calls?',
      options: [
        'It can\'t; the loop runs until the program exits',
        'The compiler inserts a check at every loop back-edge',
        'sysmon notices the G has run for over 10 ms and the runtime sends its thread a signal (SIGURG on Unix); the handler redirects it into asyncPreempt',
        'The GC stops the goroutine during marking and never resumes it',
      ],
      answer: 2,
      explanation: "That's asynchronous preemption, added in Go 1.14. Cooperative checks only happen in function prologues, which this loop never reaches.",
    },
    {
      kind: 'mcq',
      prompt: 'An idle P finds its local queue and the global queue empty and the network poller has nothing. What does it try next?',
      options: [
        'Stop the program',
        'Steal half of another P\'s local run queue, visiting Ps in random order',
        'Create a new goroutine',
        'Wait exactly 10 ms',
      ],
      answer: 1,
      explanation: "Work stealing takes `n - n/2` Gs from a victim (possibly its runnext too). Only if nothing can be stolen does the M release the P and block in the netpoller or sleep.",
    },
  ],
  exercises: [
    {
      id: 'l6-runtime-scheduler-ex1',
      title: 'Steal half',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Model `runqgrab`: implement `Steal(victim []int) (stolen, remaining []int)`. The thief takes the **first** `n - n/2` goroutines from the victim's queue (the oldest ones, from the head), where `n = len(victim)`, and the victim keeps the rest. With 5 queued Gs the thief takes 3; with 1 it takes 1; with 0 it takes none.",
        "Return new slices; don't share the victim's backing array between `stolen` and `remaining`.",
      ),
      starter: `package main

import "fmt"

// Steal splits a victim's run queue the way runqgrab does.
func Steal(victim []int) (stolen, remaining []int) {
	// TODO
	return nil, victim
}

func main() {
	fmt.Println(Steal([]int{1, 2, 3, 4, 5}))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

// Steal splits a victim's run queue the way runqgrab does.
func Steal(victim []int) (stolen, remaining []int) {
	n := len(victim)
	k := n - n/2
	return slices.Clone(victim[:k]), slices.Clone(victim[k:])
}

func main() {
	fmt.Println(Steal([]int{1, 2, 3, 4, 5}))
}`,
      hints: [
        "`n - n/2` rounds up: 5 → 3, 4 → 2, 1 → 1, 0 → 0.",
        "The thief takes from the head: `victim[:k]`.",
        "`slices.Clone` gives each result its own backing array.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestSteal(t *testing.T) {
	cases := []struct{ in, stolen, remaining []int }{
		{[]int{1, 2, 3, 4, 5}, []int{1, 2, 3}, []int{4, 5}},
		{[]int{1, 2, 3, 4}, []int{1, 2}, []int{3, 4}},
		{[]int{7}, []int{7}, []int{}},
		{[]int{}, []int{}, []int{}},
	}
	for _, c := range cases {
		s, r := Steal(c.in)
		if len(s) != len(c.stolen) || len(r) != len(c.remaining) || !slices.Equal(s, c.stolen) || !slices.Equal(r, c.remaining) {
			t.Errorf("Steal(%v) = %v, %v; want %v, %v", c.in, s, r, c.stolen, c.remaining)
		}
	}
}

func TestNoAliasing(t *testing.T) {
	v := []int{1, 2, 3, 4}
	s, r := Steal(v)
	s = append(s, 99)
	if r[0] != 3 {
		t.Fatal("stolen and remaining must not share memory")
	}
	v[0] = 100
	if s[0] != 1 {
		t.Fatal("results must not alias the victim's queue")
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
    {
      id: 'l6-runtime-scheduler-ex2',
      title: 'Model findRunnable',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement a simplified `findRunnable` for one P:",
        fence(`type P struct {
	schedtick int
	runnext   int   // 0 means empty
	local     []int // FIFO, head at index 0
}

func Next(p *P, global *[]int) int`),
        "Rules, in order: (1) if `p.schedtick%61 == 0` and the global queue is non-empty, take the global head; (2) else take `runnext` if set (and clear it); (3) else the local head; (4) else the global head; (5) else return 0. Every call that returns a goroutine increments `schedtick` **after** choosing. Queues lose the element that was taken.",
      ),
      starter: `package main

import "fmt"

type P struct {
	schedtick int
	runnext   int
	local     []int
}

// Next returns the next goroutine to run, or 0 if there is none.
func Next(p *P, global *[]int) int {
	// TODO
	return 0
}

func main() {
	p := &P{schedtick: 1, runnext: 9, local: []int{1, 2}}
	global := []int{100}
	for range 5 {
		fmt.Print(Next(p, &global), " ")
	}
	fmt.Println()
}`,
      solution: `package main

import "fmt"

type P struct {
	schedtick int
	runnext   int
	local     []int
}

// Next returns the next goroutine to run, or 0 if there is none.
func Next(p *P, global *[]int) int {
	g := 0
	switch {
	case p.schedtick%61 == 0 && len(*global) > 0:
		g, *global = (*global)[0], (*global)[1:]
	case p.runnext != 0:
		g, p.runnext = p.runnext, 0
	case len(p.local) > 0:
		g, p.local = p.local[0], p.local[1:]
	case len(*global) > 0:
		g, *global = (*global)[0], (*global)[1:]
	}
	if g != 0 {
		p.schedtick++
	}
	return g
}

func main() {
	p := &P{schedtick: 1, runnext: 9, local: []int{1, 2}}
	global := []int{100}
	for range 5 {
		fmt.Print(Next(p, &global), " ")
	}
	fmt.Println()
}`,
      hints: [
        "A `switch` with boolean cases mirrors the priority order nicely.",
        "Pop the head of a slice with `g, q = q[0], q[1:]`; for the global queue, go through the pointer: `(*global)[0]`.",
        "Only increment `schedtick` when a goroutine was found.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func run(p *P, global *[]int, n int) []int {
	var out []int
	for range n {
		out = append(out, Next(p, global))
	}
	return out
}

func TestOrder(t *testing.T) {
	p := &P{schedtick: 1, runnext: 9, local: []int{1, 2}}
	global := []int{100, 101}
	if got := run(p, &global, 6); !slices.Equal(got, []int{9, 1, 2, 100, 101, 0}) {
		t.Fatalf("got %v", got)
	}
	if p.schedtick != 6 {
		t.Fatalf("schedtick = %d, want 6", p.schedtick)
	}
}

func TestFairness(t *testing.T) {
	local := make([]int, 100)
	for i := range local {
		local[i] = i + 1
	}
	p := &P{schedtick: 59, local: local}
	global := []int{500}
	got := run(p, &global, 3)
	if !slices.Equal(got, []int{1, 2, 500}) {
		t.Fatalf("on tick 61 the global queue must go first; got %v", got)
	}
}

func TestTickZero(t *testing.T) {
	p := &P{schedtick: 0, runnext: 5}
	global := []int{7}
	if g := Next(p, &global); g != 7 {
		t.Fatalf("schedtick 0 is a multiple of 61: want global 7, got %d", g)
	}
}`,
      },
      expectedOutputDescription: 'All three tests pass.',
    },
  ],
  summary: [
    'Each P has a 256-slot local queue plus a runnext slot; new goroutines go to runnext; overflow goes to a locked global queue.',
    'findRunnable: global every 61st tick, then runnext/local, global, netpoll, then steal half of a random victim\'s queue.',
    'Channel and mutex waits park the G; network waits park on the netpoller; blocking syscalls and cgo hold the M while sysmon hands off the P.',
    'Preemption is cooperative at function prologues and asynchronous (signals, Go 1.14+) after 10 ms for loops without calls.',
    'GOMAXPROCS defaults to available CPUs and, since Go 1.25, respects cgroup CPU limits on Linux.',
  ],
  furtherReading: [
    { title: 'runtime/proc.go (Go 1.27.5)', url: 'https://cs.opensource.google/go/go/+/refs/tags/go1.27.5:src/runtime/proc.go', kind: 'repo' },
    { title: 'Scalable Go Scheduler Design Doc', url: 'https://golang.org/s/go11sched', kind: 'official' },
    { title: 'Proposal: Non-cooperative goroutine preemption', url: 'https://go.googlesource.com/proposal/+/master/design/24543-non-cooperative-preemption.md', kind: 'official' },
    { title: 'Container-aware GOMAXPROCS (Go blog)', url: 'https://go.dev/blog/container-aware-gomaxprocs', kind: 'blog' },
  ],
  thinking: {
    model:
      'Ps are a fixed set of tokens for running Go code, and the scheduler exists to keep every token busy: own queue first, then the global queue, the network poller, then stealing from a neighbour. When a goroutine blocks, the question that matters is whether it hands its token back.',
    questions: [
      'Is the program correct under any interleaving, or does it lean on start order, sleeps or Gosched?',
      'When a goroutine blocks here, does it park (channel, mutex, network) or hold an OS thread (syscall, cgo)?',
      'Does GOMAXPROCS match the CPU the process can really use, including container limits?',
      'Is the latency I see runnable goroutines waiting for a P, rather than slow code?',
      'Is there a long cgo call or tight loop that could delay preemption or a GC phase?',
    ],
    approach: [
      'Make correctness independent of scheduling first, with real synchronization instead of sleeps.',
      'Classify each kind of blocking on the hot path: parked, waiting on the netpoller, or holding a thread.',
      'Check GOMAXPROCS against the CPU quota and log it at startup.',
      'Capture a runtime/trace and look for goroutines waiting to run and for idle Ps.',
      'Fix the specific cause: bound the number of runnable goroutines, batch tiny work items, or move thread-holding calls off the hot path.',
    ],
    rulesOfThumb: [
      'Thousands of parked goroutines are cheap; thousands of runnable ones competing for CPU are a queue, not parallelism.',
      'On Go 1.25 and later, leave GOMAXPROCS at its default unless a measurement says otherwise.',
      'If a trace shows idle Ps while work waits, suspect thread-holding syscalls or cgo, not too few goroutines.',
      'Never use runtime.Gosched or time.Sleep to order goroutines.',
    ],
    misconceptions: [
      {
        myth: 'More goroutines means more parallelism.',
        reality: 'At most GOMAXPROCS goroutines run Go code at once; the rest wait in run queues or are parked.',
      },
      {
        myth: 'A goroutine spinning in a tight loop cannot be interrupted.',
        reality: 'Since Go 1.14 the runtime preempts long-running goroutines asynchronously on supported platforms.',
      },
    ],
    models: ['everything-is-a-queue', 'find-the-bottleneck', 'run-it-in-your-head'],
  },
}
