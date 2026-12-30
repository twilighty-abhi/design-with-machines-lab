import type { Lesson } from '../../../../types/content.ts'

export const lesson: Lesson = {
	id: 'b1-cs-processes-threads',
	moduleId: 'b1-m1-machines',
	title: 'Processes, threads and scheduling',
	minutes: 16,
	glossary: ['sd-cgroup', 'sd-container', 'scheduler', 'gomaxprocs'],
	objectives: [
		'Explain what the OS gives a process (address space, file descriptors, PID) and what threads share',
		'Describe how a preemptive OS scheduler time-slices threads across CPU cores, and what a context switch costs',
		'Explain how Go multiplexes many goroutines onto a few OS threads (M:N, the G-M-P model)',
		'Choose between process isolation, threads and goroutines for a given design',
	],
	skills: ['cs-foundations', 'concurrency'],
	intro: `Every server you will ever design is, at the bottom, **a process on a machine**. The operating system gives each process an isolated **virtual address space** (its own view of memory), a table of open **file descriptors** (files, sockets), a PID, credentials and resource limits. One process cannot read another's memory; a crash in one does not corrupt another.

Inside a process run one or more **threads**: independent streams of execution that **share** the address space and file descriptors but each have their own stack, registers and program counter. Sharing makes threads cheap to communicate (just read the same memory) and dangerous (two threads writing the same memory without synchronization is a data race).

The OS **scheduler** decides which thread runs on which CPU core and for how long. With more runnable threads than cores, it time-slices: it interrupts a thread, saves its registers, loads another's — a **context switch**. Switching costs CPU time and, more importantly, cold caches.

Go adds a third level. **Goroutines** are scheduled by the Go runtime, not the kernel: many goroutines (thousands to millions) run on a small number of OS threads — an **M:N** model. That is why "one goroutine per request" is a sensible server design in Go while "one OS thread per request" often is not.`,
	analogy: `A **process** is a restaurant: its own kitchen, pantry and front door; a fire in one restaurant does not burn the one next door. **Threads** are the cooks inside one kitchen — they share the pantry (memory), so they can hand ingredients over instantly, but two cooks grabbing the same pan at once causes chaos. The **OS scheduler** is the city deciding how many cooks may stand at the stoves (cores) at any moment. **Goroutines** are the *orders*: a few cooks (threads) work through thousands of tickets, and the head chef (Go scheduler) moves tickets between cooks without asking the city for permission.`,
	visual: {
		spec: { kind: 'concurrency', props: { scenario: 'scheduler', workers: 4 } },
		caption: `The G-M-P model as a **conceptual simulation**: goroutines (G) wait in per-P run queues; each P (processor, one per GOMAXPROCS) is attached to an OS thread (M) that actually runs on a core. Change the goroutine count and GOMAXPROCS and watch work spread and get stolen between P's. Real scheduling is nondeterministic; the simulation is deterministic for teaching.`,
	},
	moreVisuals: [
		{
			spec: { kind: 'cloud', props: { scenario: 'linux-processes' } },
			caption: `Processes from the OS point of view (a **model**): PIDs, parent/child relationships, each with its own address space and file descriptor table. Compare with the scheduler view above: isolation lives here, cheap concurrency lives there.`,
		},
		{
			spec: { kind: 'concurrency', props: { scenario: 'goroutines', workers: 3 } },
			caption: `Goroutines live and die with their process: when \`main\` returns, the process exits and every goroutine stops mid-flight. A \`WaitGroup\` is the fix. Conceptual simulation.`,
		},
	],
	internals: `### What a process owns (OS, general theory)
- **Virtual address space**: page tables map the process's addresses to physical memory. Two processes can both use address \`0xc000010000\` and see different bytes. This isolation is enforced by the CPU's MMU, not by convention.
- **File descriptor table**: sockets, files, pipes. A listening socket is just a descriptor.
- **At least one thread**, a PID, user/group credentials, limits (\`ulimit\`), and on Linux its cgroup (CPU and memory limits in containers).

Creating a process (\`fork\`/\`exec\` on Unix) means new page tables and kernel bookkeeping; communicating between processes needs the kernel (pipes, sockets, shared-memory segments).

### What threads share and don't
Threads of one process share the address space (heap, globals, code) and descriptors. Each has its own **stack**, **registers** and **thread-local** state. On Linux a thread is created with \`clone\` sharing the parent's memory; the kernel schedules threads, not processes. Thread stacks are fixed-size reservations — commonly 8 MiB of *virtual* memory with glibc defaults on Linux.

### The OS scheduler
A preemptive scheduler runs one thread per core at a time and interrupts it after a time slice or when a higher-priority thread wakes. A thread that blocks (disk read, \`recv\` on an empty socket, a lock) leaves the core voluntarily. A **context switch** saves and restores registers and, if the switch crosses processes, changes the address space — the direct cost is small, but the indirect cost (evicted CPU caches and TLB entries) can dominate.

### The Go scheduler (gc runtime — implementation detail, documented in the runtime source)
- **G** = goroutine (its own small, growable stack — it starts at a few KiB and grows by copying), **M** = OS thread ("machine"), **P** = processor: a token required to run Go code, with a local run queue. There are **GOMAXPROCS** P's.
- An M must hold a P to execute goroutines. When a goroutine blocks on a channel or mutex, the runtime parks it and the M picks another G — **no kernel context switch**.
- When a goroutine enters a blocking **syscall**, the runtime hands its P to another M so other goroutines keep running; that is why a Go process can have more threads than GOMAXPROCS.
- Network I/O does not block threads: sockets are non-blocking and a **netpoller** (epoll on Linux, kqueue on BSD/macOS) wakes goroutines when data arrives.
- Idle P's **steal** work from other P's run queues; since Go 1.14 long-running goroutines are **asynchronously preempted**.
- **GOMAXPROCS** defaults to the number of logical CPUs; since **Go 1.25**, on Linux it also respects the cgroup CPU limit (e.g. a Kubernetes CPU limit) and is updated if that limit changes.

**Spec guarantee vs implementation:** the Go spec only says a \`go\` statement starts a function "as an independent concurrent thread of control, or goroutine, within the same address space". G-M-P, stack sizes and the netpoller are implementation details of the gc toolchain.`,
	deepDive: `**Why not one OS thread per request?** Each thread reserves a large stack, costs a kernel object, and the kernel scheduler's cost grows with the number of runnable threads. Servers built that way (classic Apache prefork/worker) cap concurrency at hundreds to low thousands of threads. Event-loop servers (nginx, Node.js) avoid this with non-blocking I/O and callbacks, at the cost of a harder programming model. Go's runtime gives you the event-loop efficiency (netpoller, few threads) with the blocking-style code of thread-per-request: you write \`conn.Read\`, the runtime parks the goroutine.

**Why processes still matter.** Isolation is a feature: Chromium runs each site's renderer in a separate sandboxed process so a compromised or crashing tab can't take down the browser. PostgreSQL forks one backend process per connection — robust, but each connection is expensive, which is why connection pools (and PgBouncer) exist. A Go service usually runs as **one process per container**, scaling out with more containers rather than more processes per machine.`,
	architecture: {
		spec: {
			kind: 'arch',
			props: {
				title: 'Goroutine-per-request service in front of a process-per-connection database',
				design: {
					nodes: [
						{ id: 'c', kind: 'client', label: 'Clients', x: 90, y: 300 },
						{ id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 300, y: 300 },
						{ id: 'api', kind: 'go-service', label: 'Go API (1 process / container)', x: 560, y: 300, replicas: 3, config: { model: 'goroutine per request', GOMAXPROCS: '= container CPU limit (Go 1.25+)', dbPool: 20 } },
						{ id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 850, y: 300, config: { model: 'process per connection', max_connections: 100 } },
					],
					edges: [
						{ id: 'e1', from: 'c', to: 'lb', protocol: 'https' },
						{ id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
						{ id: 'e3', from: 'api', to: 'db', protocol: 'sql', label: 'pooled connections' },
					],
					flows: [
						{
							id: 'f1',
							name: 'One request',
							steps: [
								{ edge: 'e1', note: 'Thousands of client connections arrive.' },
								{ edge: 'e2', note: 'net/http starts one goroutine per connection — cheap.' },
								{ edge: 'e3', note: 'The goroutine borrows one of 20 pooled DB connections; each is a whole Postgres process.' },
								{ edge: 'e3', reverse: true },
								{ edge: 'e2', reverse: true },
								{ edge: 'e1', reverse: true },
							],
						},
					],
				},
			},
		},
		caption: `Concurrency models meet at boundaries: 3 replicas × 20 pooled connections = 60 Postgres backend processes, safely under \`max_connections\`. Unbounded goroutines are fine; unbounded *processes* on the database are not.`,
	},
	tradeoffs: `| | Processes | OS threads | Goroutines |
|---|---|---|---|
| Isolation | Strong (separate memory) | None within a process | None within a process |
| Creation cost | Highest (page tables, kernel) | Medium (kernel object, big stack reservation) | Lowest (runtime object, small stack) |
| Communication | Kernel IPC: pipes, sockets | Shared memory + locks | Channels or shared memory + locks |
| Scheduling | Kernel | Kernel | Go runtime on top of kernel threads |
| Crash blast radius | One process | Whole process | Whole process (an unrecovered panic kills all) |

- Choose **separate processes** (or containers) when you need fault or security isolation, independent deploys, or different languages — and accept IPC/network costs.
- Choose **goroutines** for concurrency *within* one service: one per request, per connection, per background task.
- Raw **OS threads** are rarely chosen directly in Go; you get them implicitly (\`runtime.LockOSThread\` exists for thread-affine C libraries and OS APIs).
- Neither is universally better: Chromium picks processes for safety; nginx picks a few processes with event loops; a Go API picks one process with many goroutines.`,
	example: {
		code: `package main

import (
	"fmt"
	"os"
	"runtime"
	"sync"
)

func main() {
	// One process: one PID and one address space for everything below.
	pid := os.Getpid()

	const n = 10_000
	squares := make([]int, n) // shared memory: every goroutine can see this slice
	samePID := make([]bool, n)

	var wg sync.WaitGroup
	for i := range n {
		wg.Go(func() { // Go 1.25+: Add(1), go and Done in one call
			squares[i] = i * i // each goroutine writes only its own slot: no data race
			samePID[i] = os.Getpid() == pid
		})
	}
	wg.Wait() // all writes above happen-before Wait returns

	total, allSame := 0, true
	for i := range n {
		total += squares[i]
		allSame = allSame && samePID[i]
	}
	fmt.Println("goroutines started:", n)
	fmt.Println("sum of squares:", total)
	fmt.Println("all ran in the same process:", allSame)

	// The scheduler runs them on at most GOMAXPROCS threads at a time.
	// The exact value depends on the machine (and, since Go 1.25, on the
	// container CPU limit), so print only facts that hold everywhere.
	procs := runtime.GOMAXPROCS(0) // 0 = query without changing
	fmt.Println("GOMAXPROCS >= 1:", procs >= 1)
	fmt.Println("more goroutines than Ps:", n > procs)
}
`,
		runnable: true,
		expectedOutput: `goroutines started: 10000
sum of squares: 333283335000
all ran in the same process: true
GOMAXPROCS >= 1: true
more goroutines than Ps: true`,
	},
	walkthrough: [
		{ lines: [11, 12], text: '`os.Getpid` returns the process ID. Every goroutine in this program will report the same PID: goroutines are not processes.' },
		{ lines: [14, 16], text: 'Two slices on the heap, visible to every goroutine because they share one address space — the thread model, not the process model.' },
		{ lines: [18, 24], text: 'Start 10,000 goroutines. Each costs a small runtime object and a few KiB of stack; 10,000 OS threads would reserve gigabytes of virtual stack. `wg.Go` (Go 1.25) wraps the `Add`/`go`/`Done` pattern. Each goroutine writes **only its own index**, so there is no data race.' },
		{ lines: [25, 25], text: '`Wait` blocks until all goroutines finish and establishes happens-before: their writes are now safely visible to `main`.' },
		{ lines: [27, 34], text: 'Aggregate sequentially. The sum of i² for i in 0..9999 is 333,283,335,000 regardless of which goroutine ran first or on which thread.' },
		{ lines: [36, 41], text: '`runtime.GOMAXPROCS(0)` reads the number of P\'s. In this sandbox it is small; on your laptop it equals your logical CPUs. Either way, 10,000 goroutines were multiplexed onto those few P\'s and threads — M:N scheduling.' },
	],
	failureExperiment: {
		spec: { kind: 'concurrency', props: { scenario: 'race', workers: 4 } },
		instructions: `Threads and goroutines **share memory**, which is exactly what makes them dangerous.

1. In the simulation, run the unsynchronized counter with 4 goroutines. Watch two goroutines read the same old value and both write value+1 — a **lost update**. Then switch to the \`mutex\` scenario and compare.
2. In the example program, change line 21 to write a shared variable: declare \`racy := 0\` before the loop, do \`racy += i * i\` inside the goroutine, and print \`racy\` after \`wg.Wait()\`. Run it several times. The sum is now usually wrong and different each run (in this sandbox, with few P's, it may occasionally look right — that is worse, not better).
3. Locally, run it with \`go run -race .\`: the race detector reports \`WARNING: DATA RACE\` with both stack traces.

Why: \`racy += x\` is read-modify-write. Two threads on two cores can interleave those steps. Separate **processes** could never race on \`racy\` — they don't share it — which is the isolation you trade away for cheap communication.`,
	},
	production: `- **Size GOMAXPROCS to the CPU you actually get.** Before Go 1.25, a Go process in a container limited to 2 CPUs on a 64-core node defaulted to 64 P's and suffered CFS throttling; teams used \`go.uber.org/automaxprocs\`. Go 1.25+ reads the cgroup CPU limit on Linux. CPU *requests* (without limits) are not considered.
- **Thread count is bounded.** Blocking syscalls and cgo calls each hold an OS thread; the runtime crashes the program if it exceeds \`debug.SetMaxThreads\` (10,000 by default). Unbounded blocking file I/O or cgo can hit this.
- **Goroutines are cheap, not free.** Each holds a stack and whatever it references. A leaked goroutine (blocked forever on a channel) is a memory leak; Go 1.27 makes the goroutine-leak profile generally available (\`/debug/pprof/goroutineleak\`). Watch \`runtime.NumGoroutine()\` in metrics.
- **Bound concurrency at expensive boundaries**: DB connection pools (\`db.SetMaxOpenConns\`), semaphores around CPU-heavy work, worker pools.
- **One process per container** keeps signals, logs, health checks and resource limits simple; scale horizontally.`,
	mistakes: [
		{
			title: 'Assuming goroutines are isolated like processes',
			wrong: `count := 0
for range 100 {
	go func() { count++ }() // shared variable, no synchronization
}`,
			right: `var count atomic.Int64
var wg sync.WaitGroup
for range 100 {
	wg.Go(func() { count.Add(1) })
}
wg.Wait()`,
			explanation: 'Goroutines share the address space, so concurrent writes are a **data race** (undefined behavior under the Go memory model, lost updates in practice). Use atomics, a mutex, or give each goroutine its own data and combine afterwards.',
		},
		{
			title: 'Hard-coding a thread pool size to "number of cores" for I/O-bound work',
			wrong: `// Only NumCPU requests can be in flight at once
sem := make(chan struct{}, runtime.NumCPU())`,
			right: `// I/O-bound: bound by the downstream's capacity, not by cores
sem := make(chan struct{}, 64) // e.g. matches the DB pool / remote rate limit`,
			explanation: 'Goroutines waiting on the network do not occupy a thread or a P — the netpoller parks them. Limit concurrency by the **downstream resource** (pool size, rate limit), not by CPU count. CPU-bound work is different: there GOMAXPROCS is the right ceiling.',
		},
		{
			title: 'Forking a process per request',
			explanation: 'Spawning a process (CGI-style, or `os/exec` per request) pays process creation, a fresh runtime start-up and IPC on every request. Keep long-lived processes and handle requests with goroutines; reserve separate processes for isolation (untrusted code, plugins, crash containment).',
		},
	],
	bestPractices: [
		'Use one goroutine per independent unit of work (request, connection, job); bound concurrency only where a real resource is limited.',
		'Prefer giving each goroutine its own data and merging results, or communicating over channels, over sharing mutable state.',
		'Always know how each goroutine ends: `WaitGroup`, `context` cancellation, or a closed channel.',
		'Run tests with `-race` in CI; data races are the price of shared memory.',
		'Use processes/containers as the unit of isolation and deployment; use goroutines as the unit of concurrency inside them.',
	],
	quiz: [
		{
			kind: 'mcq',
			prompt: 'Which of these is shared by two threads of the same process but **not** by two separate processes?',
			options: ['CPU registers', 'The heap / address space', 'The call stack', 'The program counter'],
			answer: 1,
			explanation: 'Threads share the address space (heap, globals, code) and file descriptors. Each thread has its own stack, registers and program counter. Separate processes have separate address spaces.',
		},
		{
			kind: 'mcq',
			prompt: 'A Go server has 50,000 goroutines, mostly waiting on network reads, with GOMAXPROCS=4. Roughly how many OS threads does it use?',
			options: ['50,000', 'About 4, plus a few for the runtime and any blocking syscalls', 'Exactly 1', 'Exactly 4, never more'],
			answer: 1,
			explanation: 'Goroutines waiting on the network are parked by the netpoller and hold no thread. Only GOMAXPROCS threads run Go code at once; extra threads appear for blocking syscalls, cgo and runtime work — so "never more than 4" is wrong too.',
		},
		{
			kind: 'predict',
			prompt: 'Each goroutine increments only its own element. What does this print?',
			code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	counts := make([]int, 3)
	var wg sync.WaitGroup
	for w := range 3 {
		wg.Go(func() {
			for range 1000 {
				counts[w]++
			}
		})
	}
	wg.Wait()
	fmt.Println(counts, counts[0]+counts[1]+counts[2])
}
`,
			answer: '[1000 1000 1000] 3000',
			explanation: 'Distinct slice elements are distinct variables, so there is no race. `wg.Wait()` makes all writes visible to `main`. (Adjacent elements can share a CPU cache line — "false sharing" — which hurts speed, not correctness.)',
		},
		{
			kind: 'findbug',
			prompt: 'This program prints a different number almost every run on a multi-core machine. Click the line with the bug.',
			code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	hits := 0
	var wg sync.WaitGroup
	for range 1000 {
		wg.Go(func() {
			hits++
		})
	}
	wg.Wait()
	fmt.Println(hits)
}
`,
			bugLines: [13],
			explanation: '`hits++` is an unsynchronized read-modify-write of a variable shared by 1000 goroutines — a data race. Use `sync/atomic` (`atomic.Int64.Add`) or a mutex.',
		},
	],
	exercises: [
		{
			id: 'b1-procs-parallel-sum',
			title: 'Split work across goroutines',
			kind: 'complete',
			difficulty: 'easy',
			prompt: 'Implement `ParallelSum(xs []int, workers int) int`. Split `xs` into `workers` contiguous chunks, sum each chunk in its own goroutine, and combine the partial sums. Treat `workers < 1` as 1, and never start more workers than there are elements (an empty slice sums to 0). Avoid data races: give each goroutine its own slot to write.',
			starter: `package main

import (
	"fmt"
	"sync"
)

func ParallelSum(xs []int, workers int) int {
	// TODO: split xs into chunks, sum each in a goroutine, combine.
	var wg sync.WaitGroup
	wg.Wait()
	return 0
}

func main() {
	xs := make([]int, 100)
	for i := range xs {
		xs[i] = i + 1
	}
	fmt.Println(ParallelSum(xs, 4))
}
`,
			solution: `package main

import (
	"fmt"
	"sync"
)

func ParallelSum(xs []int, workers int) int {
	if workers < 1 {
		workers = 1
	}
	if workers > len(xs) {
		workers = len(xs)
	}
	if workers == 0 {
		return 0
	}
	partial := make([]int, workers)
	chunk := (len(xs) + workers - 1) / workers
	var wg sync.WaitGroup
	for w := range workers {
		lo := w * chunk
		hi := min(lo+chunk, len(xs))
		wg.Go(func() {
			for _, x := range xs[lo:hi] {
				partial[w] += x
			}
		})
	}
	wg.Wait()
	total := 0
	for _, p := range partial {
		total += p
	}
	return total
}

func main() {
	xs := make([]int, 100)
	for i := range xs {
		xs[i] = i + 1
	}
	fmt.Println(ParallelSum(xs, 4))
}
`,
			hints: [
				'Clamp `workers` first: at least 1, at most `len(xs)`. Return 0 for an empty slice.',
				'Chunk size `(len(xs) + workers - 1) / workers` (ceiling division); chunk w is `xs[w*chunk : min((w+1)*chunk, len(xs))]`. With ceiling division a trailing chunk can be empty — that is fine.',
				'Allocate `partial := make([]int, workers)`; goroutine w writes only `partial[w]`. Sum `partial` after `wg.Wait()`.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestParallelSum(t *testing.T) {
	seq := func(n int) []int {
		xs := make([]int, n)
		for i := range xs {
			xs[i] = i + 1
		}
		return xs
	}
	cases := []struct {
		n, workers, want int
	}{
		{100, 4, 5050},
		{100, 1, 5050},
		{100, 7, 5050},
		{10, 3, 55},
		{3, 8, 6},
		{5, 0, 15},
		{5, -2, 15},
		{0, 4, 0},
		{1000, 16, 500500},
	}
	for _, c := range cases {
		if got := ParallelSum(seq(c.n), c.workers); got != c.want {
			t.Errorf("ParallelSum(1..%d, %d) = %d, want %d", c.n, c.workers, got, c.want)
		}
	}
	if got := ParallelSum([]int{-5, 5, 10}, 2); got != 10 {
		t.Errorf("ParallelSum([-5 5 10], 2) = %d, want 10", got)
	}
}
`,
			},
			expectedOutputDescription: '`ParallelSum(1..100, 4)` returns 5050, for any worker count, including edge cases.',
		},
	],
	realWorld: `- **Chromium** runs browser, GPU and per-site renderer work in separate processes so one crashing or compromised page can't take down the others, and sandboxes the renderer ([Chromium: Multi-process Architecture](https://www.chromium.org/developers/design-documents/multi-process-architecture/)).
- **PostgreSQL** uses a "process per user" model: the postmaster forks one backend process per client connection ([PostgreSQL docs: How Connections Are Established](https://www.postgresql.org/docs/current/connect-estab.html)). That is why connection counts are a scarce resource and pools sit in front.
- **nginx** runs one master process and a few worker processes, each using an event-based model to handle many connections ([nginx Beginner's Guide](https://nginx.org/en/docs/beginners_guide.html)).
- **Go services** typically run as one process per container with goroutine-per-request \`net/http\`; Go 1.25 made GOMAXPROCS respect container CPU limits ([Go 1.25 release notes](https://go.dev/doc/go1.25)).`,
	goConnection: {
		lessons: ['l4-processes-threads', 'l4-goroutines-intro', 'l4-scheduler-gmp', 'l4-gomaxprocs', 'l4-waitgroup-go', 'l4-data-races'],
		note: `The Go track's concurrency level goes deep on everything this lesson touches: how \`go f()\` creates a G, how the G-M-P scheduler and preemption work, how GOMAXPROCS is chosen, and how \`WaitGroup.Go\` and the race detector keep shared memory safe. Read this lesson as the "why"; those lessons are the "how" in Go code.`,
	},
	summary: [
		'A process owns an isolated virtual address space, file descriptors and a PID; threads inside it share memory but have their own stacks and registers.',
		'The OS scheduler time-slices threads over cores; context switches cost CPU time and cache warmth.',
		'Go multiplexes many goroutines onto GOMAXPROCS running threads (M:N); blocked goroutines are parked, not holding threads.',
		'Since Go 1.25, GOMAXPROCS respects the Linux cgroup CPU limit.',
		'Use processes/containers for isolation, goroutines for concurrency — and synchronize any shared mutable state.',
	],
	furtherReading: [
		{ title: 'Scalable Go Scheduler Design Doc (Dmitry Vyukov)', url: 'https://go.dev/s/go11sched', kind: 'official', note: 'The original G-M-P design.' },
		{ title: 'runtime package (GOMAXPROCS, NumGoroutine)', url: 'https://pkg.go.dev/runtime', kind: 'package' },
		{ title: 'Go 1.25 release notes: container-aware GOMAXPROCS', url: 'https://go.dev/doc/go1.25', kind: 'official' },
		{ title: 'sched(7) — Linux scheduling overview', url: 'https://man7.org/linux/man-pages/man7/sched.7.html', kind: 'official' },
		{ title: 'roadmap.sh: System Design', url: 'https://roadmap.sh/system-design', kind: 'tutorial' },
	],
	thinking: {
		model: 'A process is a walled house the OS protects; threads are people inside it sharing every room; goroutines are tasks on a to-do list that a few of those people work through. Pick the wall (process) when you need isolation, and the to-do list (goroutines) when you need many things in flight cheaply.',
		questions: [
			'Is the work CPU-bound or waiting on I/O? That decides whether more concurrency helps at all.',
			'What state is shared, and what protects it from concurrent writes?',
			'How many CPU cores can this process actually use (cgroup limit, GOMAXPROCS), not how many the host has?',
			'If one unit of work crashes or corrupts memory, what else goes down with it?',
			'Where are threads being blocked in the kernel (syscalls, cgo) instead of parked by the Go scheduler?',
		],
		approach: [
			'Classify the workload: CPU-bound work scales up to the number of usable cores; I/O-bound work scales with how much can wait at once.',
			'Pick the isolation boundary: separate processes or containers when failures or trust must not cross, goroutines inside one process otherwise.',
			'Identify shared mutable state and choose its guard (mutex, channel owner, or no sharing).',
			'Check the numbers: usable cores, goroutines in flight, and any downstream limit (database connections) that caps real parallelism.',
			'Measure with the scheduler trace or CPU profile before tuning GOMAXPROCS or pool sizes.',
		],
		rulesOfThumb: [
			'For CPU-bound work, more goroutines than usable cores adds switching cost, not speed.',
			'For I/O-bound work in Go, one goroutine per request is fine; the real limit is usually a downstream pool, so bound that instead.',
			'Context switches are microseconds; they matter only when there are very many per request.',
			'Leave GOMAXPROCS alone unless a measurement says otherwise; recent Go already follows the container CPU limit.',
		],
		misconceptions: [
			{ myth: 'Goroutines are isolated like processes, so one cannot break another.', reality: 'Goroutines share one address space. A data race corrupts shared memory and an unrecovered panic in any goroutine kills the whole process.' },
			{ myth: 'A goroutine blocked on a network read holds an OS thread.', reality: 'The runtime parks it and uses the netpoller; the thread moves on to other goroutines. Blocking syscalls and cgo calls are the cases that do hold a thread.' },
		],
		models: ['where-is-the-state', 'find-the-bottleneck', 'blast-radius'],
	},
}
