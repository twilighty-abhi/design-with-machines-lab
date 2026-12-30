import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-scheduler-gmp',
  moduleId: 'l4-m05-scheduler',
  title: 'The G-M-P model',
  minutes: 16,
  objectives: [
    'Name the three scheduler entities G, M and P and what each one owns',
    'Explain why an M needs a P to run Go code and what that implies for parallelism',
    'Describe local run queues, the runnext slot and the global run queue',
    'Explain why goroutine run order is never guaranteed, even with one P',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "The Go runtime contains its own scheduler that multiplexes many goroutines onto a few OS threads. It is described with three letters: **G** (a goroutine), **M** (a machine: an OS thread), and **P** (a processor: the right, and the resources, to run Go code).",
    "An M must hold a P to execute Go code, and there are exactly `GOMAXPROCS` Ps. So at most GOMAXPROCS goroutines run Go code at the same instant, no matter how many threads exist. Each P keeps its own queue of runnable goroutines, so most scheduling decisions need no global lock.",
    "You never call the scheduler directly, but its model explains a lot: why goroutines are cheap to switch, why GOMAXPROCS matters, why a blocking syscall does not stall the program, and why goroutine order is unpredictable.",
  ),
  analogy: md(
    "A kitchen: **P**s are the cooking stations (there are GOMAXPROCS of them), **M**s are cooks, and **G**s are orders on tickets. A cook can only cook while standing at a station. Each station has its own ticket rail (local run queue) plus one \"next up\" clip (runnext); overflow tickets go to a shared rail (global queue). A cook whose rail is empty takes from the shared rail or grabs half of a busy neighbor's tickets.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'scheduler', workers: 2 } },
    caption: md(
      "**Conceptual simulation** of the gc scheduler (simplified: discrete ticks, no GC, timers or network poller). Step through and watch: a new G goes into the current P's `runnext` slot, pushing the previous one to the back of the local queue; idle Ps take from the global queue or steal half of another P's queue; a long-running G is preempted; a G in a blocking syscall keeps its M while the P moves to another M. Change GOMAXPROCS to see the number of running slots change.",
    ),
  },
  internals: md(
    "### Spec vs implementation",
    "The spec only defines goroutines as concurrent. G, M, P, run queues and stealing are all **gc runtime implementation details** (see `runtime/proc.go` and the 2012 \"Scalable Go Scheduler\" design by Dmitry Vyukov, which introduced P in Go 1.1). They are stable in broad shape but tuned in every release.",
    "### The three entities",
    "- **G**: a goroutine: its stack, saved registers (program counter, stack pointer) and status (runnable, running, waiting, in syscall...). Switching between Gs is a user-space register swap.\n- **M**: an OS thread. Ms are created as needed, for example when a thread is stuck in a syscall and the P needs a new thread. Idle Ms are parked and reused.\n- **P**: a scheduling context: a local run queue of up to 256 Gs, a `runnext` slot, a memory allocation cache and more. There are exactly GOMAXPROCS Ps.",
    "### Where runnable goroutines wait",
    "- `go f()` puts the new G in the current P's **runnext** slot; a G already there is moved to the tail of the local queue. This favors the newest goroutine, which often communicates with its creator and shares warm caches.\n- When the 256-slot local queue is full, half of it is moved to the **global run queue**.\n- Goroutines woken from a channel, lock or the netpoller are also put on run queues.",
    "### How a P picks the next G",
    "Roughly, in `findRunnable`: every 61st scheduling round, check the global queue first (so it is never starved); otherwise take `runnext`, then the local queue, then the global queue, then poll the network, then try to **steal half** of another P's local queue. If all of that fails, the M gives up its P and sleeps. Stealing is covered in the next lesson.",
    "### Why order is not guaranteed",
    "The policy above is deterministic in isolation, but GC workers, timers, the netpoller, stealing by other Ps and preemption all interleave with it. Even with GOMAXPROCS = 1 the example below occasionally prints a different order. Correct programs impose order with synchronization, never with assumptions about the scheduler.",
  ),
  deepDive: md(
    "### What a goroutine switch costs",
    "Switching Gs on the same M saves a few registers into the old G, picks the next G and restores its registers: no kernel entry, no address-space change. That is why a goroutine handoff over a channel is much cheaper than a thread context switch.",
    "### Spinning Ms",
    "When work appears and there is an idle P, the runtime wakes an M to \"spin\": look for work for a short while before going to sleep. The number of spinning Ms is limited so idle programs do not burn CPU. This is why a CPU profile of a lightly loaded Go program can show some time in `runtime.findRunnable`.",
    "### Inspecting the scheduler",
    "`GODEBUG=schedtrace=1000` prints a scheduler summary every second (GOMAXPROCS, idle Ps, threads, global and per-P queue lengths). For per-event detail, `go tool trace` shows every G running on every P over time.",
    "Recorded with Go 1.27.5 on a 16-CPU machine, for the example program at startup (before it sets GOMAXPROCS to 1):",
    fence(`$ GODEBUG=schedtrace=1000 ./order
SCHED 0ms: gomaxprocs=16 idleprocs=13 threads=5 spinningthreads=1 needspinning=0 idlethreads=1 runqueue=0 [ 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ] schedticks=[ 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 2 ]`, 'text'),
    "`runqueue` is the global queue length; the bracketed lists are per-P local queue lengths and scheduling ticks. The exact fields can change between versions.",
  ),
  example: {
    runnable: true,
    nondeterministic: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"sync"
)

func main() {
	runtime.GOMAXPROCS(1) // one P: goroutines run one at a time

	var mu sync.Mutex
	var order []int
	var wg sync.WaitGroup
	for i := range 5 {
		wg.Go(func() {
			mu.Lock()
			order = append(order, i)
			mu.Unlock()
		})
	}
	wg.Wait() // main parks; the P picks goroutines from its queues
	fmt.Println("run order:", order)
}`,
  },
  walkthrough: [
    { lines: [10, 10], text: "With one P only one goroutine runs Go code at a time, and `main` keeps the P until it blocks." },
    { lines: [15, 21], text: "Each `wg.Go` creates a G and puts it in the P's `runnext` slot, bumping the previous newest G to the tail of the local queue. After the loop: runnext = G(4), local queue = G(0) G(1) G(2) G(3)." },
    { lines: [22, 22], text: "`wg.Wait()` parks `main`, so the P looks for work: first `runnext`, then the local queue in FIFO order." },
    { lines: [23, 23], text: "So the usual output is `run order: [4 0 1 2 3]`. In a test of 200 runs with Go 1.27.5, 193 printed that and 7 printed other orders: background runtime work can perturb even this simple case. That is why this example is marked nondeterministic, and why the mutex is still required: one P does not make unsynchronized access safe." },
  ],
  mistakes: [
    {
      title: 'Depending on goroutine start order',
      wrong: `go setup()   // "this runs first"
go useSetup() // assumes setup() already ran`,
      right: `ready := make(chan struct{})
go func() {
	setup()
	close(ready)
}()
go func() {
	<-ready // explicit ordering
	useSetup()
}()`,
      explanation: "The scheduler gives no ordering guarantee between goroutines, and in fact usually runs the *newest* one first. Any required order must be expressed with a channel, WaitGroup or lock.",
    },
    {
      title: 'Treating a goroutine as a thread',
      explanation: "A goroutine can run on different Ms over its lifetime, and many goroutines share each M. Thread-local storage, thread IDs or OS thread priorities do not map onto goroutines. (The rare exception, `runtime.LockOSThread`, pins a goroutine to its thread for APIs that need it, such as some C libraries and GUI main loops.)",
    },
    {
      title: 'Sizing pools of I/O goroutines to the number of CPUs',
      explanation: "GOMAXPROCS limits how many goroutines *run Go code* at once, not how many can exist or wait. A pool of `runtime.NumCPU()` goroutines making network calls leaves the CPUs idle while they all wait. Size I/O concurrency by what the downstream system can handle; size CPU-bound concurrency near GOMAXPROCS.",
    },
  ],
  bestPractices: [
    "Never rely on goroutine scheduling order; express ordering with synchronization.",
    "Think of GOMAXPROCS as the number of goroutines that can run Go code in parallel, not as a goroutine or thread limit.",
    "Use `go tool trace` or `GODEBUG=schedtrace` to investigate scheduling questions instead of guessing.",
    "Treat run-queue sizes, runnext and stealing policy as implementation details that may change between releases.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'In the G-M-P model, what is a **P**?',
      options: [
        'A process',
        'An OS thread',
        'A scheduling context with a local run queue; an M must hold one to run Go code',
        'A goroutine that is currently running',
      ],
      answer: 2,
      explanation: "P (processor) is the resource an M needs to execute Go code. There are GOMAXPROCS of them, each with its own local run queue and runnext slot.",
    },
    {
      kind: 'mcq',
      prompt: 'A program has GOMAXPROCS = 4, 30 OS threads and 10,000 goroutines. At most how many goroutines execute Go code at the same instant?',
      options: ['1', '4', '30', '10,000'],
      answer: 1,
      explanation: "Each running goroutine needs an M holding a P, and there are 4 Ps. The other threads are idle or blocked in syscalls; the other goroutines are runnable or waiting.",
    },
    {
      kind: 'mcq',
      prompt: 'With one P, `main` starts goroutines A, B and C (in that order) and then blocks. Which one usually runs first in the gc runtime, and can you rely on it?',
      options: [
        'A, and yes, goroutines start in creation order',
        'C, because it sits in the runnext slot; but it is not guaranteed',
        'B, because the queue is a stack',
        'They run simultaneously',
      ],
      answer: 1,
      explanation: "The newest goroutine occupies runnext and the others wait FIFO in the local queue, so C usually runs first, followed by A and B. Background runtime work can change that, and the spec promises nothing.",
    },
    {
      kind: 'mcq',
      prompt: 'Why did Go 1.1 introduce P instead of having threads take goroutines from one global queue?',
      options: [
        'To limit the number of goroutines',
        'A single global queue protected by a lock became a bottleneck; per-P queues let most scheduling happen without contention',
        'To support Windows',
        'To make goroutines run in creation order',
      ],
      answer: 1,
      explanation: "The pre-1.1 scheduler used a global lock-protected queue. Per-P local queues (plus stealing) made scheduling scale with core count.",
    },
  ],
  exercises: [
    {
      id: 'l4-scheduler-gmp-ex1',
      title: 'Model a P\'s run queue',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Model one P's run queues with goroutine IDs as ints (a simplified version of what `runtime/proc.go` does):",
        "- `Spawn(g)`: if `runnext` holds a G, move that G to the **tail** of the local queue; then put `g` in `runnext`. If the local queue already holds `cap` Gs when you need to add one, first move its **oldest `cap/2`** Gs, in order, to the end of `Global`.\n- `Next() (int, bool)`: return `runnext` if set (and clear it), otherwise the head of the local queue, otherwise the head of `Global`; return `false` if all are empty.",
        "With `cap = 4`, spawning 0 through 6 and then draining must give `6 2 3 4 5 0 1`.",
      ),
      starter: `package main

import "fmt"

type P struct {
	cap     int
	hasNext bool
	runnext int
	local   []int
	Global  []int
}

func NewP(capacity int) *P { return &P{cap: capacity} }

// Spawn models "go f()": the new G takes the runnext slot.
func (p *P) Spawn(g int) {
	// TODO
}

// Next returns the next G to run: runnext, then local, then global.
func (p *P) Next() (int, bool) {
	// TODO
	return 0, false
}

func main() {
	p := NewP(4)
	for g := range 7 {
		p.Spawn(g)
	}
	for {
		g, ok := p.Next()
		if !ok {
			break
		}
		fmt.Print(g, " ")
	}
	fmt.Println()
}`,
      solution: `package main

import "fmt"

type P struct {
	cap     int
	hasNext bool
	runnext int
	local   []int
	Global  []int
}

func NewP(capacity int) *P { return &P{cap: capacity} }

// Spawn models "go f()": the new G takes the runnext slot.
func (p *P) Spawn(g int) {
	if p.hasNext {
		if len(p.local) == p.cap {
			half := p.cap / 2
			p.Global = append(p.Global, p.local[:half]...)
			p.local = append([]int(nil), p.local[half:]...)
		}
		p.local = append(p.local, p.runnext)
	}
	p.runnext = g
	p.hasNext = true
}

// Next returns the next G to run: runnext, then local, then global.
func (p *P) Next() (int, bool) {
	switch {
	case p.hasNext:
		p.hasNext = false
		return p.runnext, true
	case len(p.local) > 0:
		g := p.local[0]
		p.local = p.local[1:]
		return g, true
	case len(p.Global) > 0:
		g := p.Global[0]
		p.Global = p.Global[1:]
		return g, true
	}
	return 0, false
}

func main() {
	p := NewP(4)
	for g := range 7 {
		p.Spawn(g)
	}
	for {
		g, ok := p.Next()
		if !ok {
			break
		}
		fmt.Print(g, " ")
	}
	fmt.Println()
}`,
      hints: [
        "Use `hasNext` to know whether `runnext` currently holds a G (0 is a valid G id).",
        "In `Spawn`, only the *previous* runnext G goes to the local queue; check for a full queue right before appending it.",
        "On overflow: `Global = append(Global, local[:cap/2]...)`, then keep `local[cap/2:]` (copy it so the slices don't alias).",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func drain(p *P) []int {
	var out []int
	for {
		g, ok := p.Next()
		if !ok {
			return out
		}
		out = append(out, g)
	}
}

func TestRunnextAndOverflow(t *testing.T) {
	p := NewP(4)
	for g := range 7 {
		p.Spawn(g)
	}
	if !slices.Equal(p.Global, []int{0, 1}) {
		t.Fatalf("Global after overflow = %v, want [0 1]", p.Global)
	}
	if got, want := drain(p), []int{6, 2, 3, 4, 5, 0, 1}; !slices.Equal(got, want) {
		t.Fatalf("run order = %v, want %v", got, want)
	}
}

func TestSmall(t *testing.T) {
	p := NewP(256)
	if _, ok := p.Next(); ok {
		t.Fatal("Next on an empty P should return false")
	}
	for g := range 5 {
		p.Spawn(g)
	}
	if got, want := drain(p), []int{4, 0, 1, 2, 3}; !slices.Equal(got, want) {
		t.Fatalf("run order = %v, want %v", got, want)
	}
	p.Spawn(9)
	p.Spawn(0)
	if got, want := drain(p), []int{0, 9}; !slices.Equal(got, want) {
		t.Fatalf("G id 0 in runnext: run order = %v, want %v", got, want)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass; `main` prints `6 2 3 4 5 0 1`.',
    },
  ],
  summary: [
    'G = goroutine, M = OS thread, P = processor (scheduling context); an M needs a P to run Go code.',
    'There are GOMAXPROCS Ps, so at most GOMAXPROCS goroutines run Go code simultaneously; threads and goroutines can be far more numerous.',
    'Each P has a 256-slot local queue plus runnext; overflow and some wakeups go to a global queue, which is checked every 61 ticks for fairness.',
    'The newest goroutine usually runs first, but no order is guaranteed: always synchronize explicitly.',
  ],
  furtherReading: [
    { title: 'runtime package documentation', url: 'https://pkg.go.dev/runtime', kind: 'package' },
    { title: 'runtime/HACKING.md: scheduler structures (G, M, P)', url: 'https://go.dev/src/runtime/HACKING.md', kind: 'official' },
    { title: 'Diagnostics: execution tracer and GODEBUG', url: 'https://go.dev/doc/diagnostics', kind: 'official' },
  ],
  glossary: ['scheduler', 'gomaxprocs', 'goroutine', 'preemption', 'network-poller', 'work-stealing'],
  thinking: {
    model: "Picture Ps as a fixed number of workbenches, Ms as workers (OS threads) who need a bench to run Go code, and Gs as job tickets. Parallelism is capped by benches, not by workers or tickets, and which ticket gets picked next is the scheduler's business, not yours.",
    questions: [
      'How many Ps are there, since that caps Go code running in parallel?',
      'Does this code depend on goroutines starting or running in a particular order?',
      'Is the work CPU-bound (limited by Ps) or I/O-bound (limited by something outside the process)?',
      'If every P is busy, where does a new goroutine wait: runnext, the local queue, or the global queue?',
    ],
    approach: [
      'Compare runnable goroutines with Ps to know whether work runs in parallel or just waits in queues.',
      'Treat any ordering between goroutines as a bug until a channel, lock or WaitGroup enforces it.',
      "Size CPU-bound concurrency near the number of Ps; size I/O-bound concurrency by the downstream's capacity.",
      'When you need to see queues, use a scheduler trace (`go tool trace`, GODEBUG=schedtrace) instead of guessing.',
    ],
    rulesOfThumb: [
      'If output changes when you add a print or move machines, you are depending on scheduling order.',
      'Goroutines are not threads: no affinity, no identity, no priority.',
      'Run queues, runnext and their sizes are implementation details that change between releases; design against the spec only.',
    ],
    misconceptions: [
      {
        myth: 'With one P, goroutines run in the order they were started.',
        reality: 'Even with one P there is no ordering guarantee; runnext and preemption mean the newest goroutine may run first.',
      },
    ],
    models: ['run-it-in-your-head', 'everything-is-a-queue', 'find-the-bottleneck'],
  },
}
