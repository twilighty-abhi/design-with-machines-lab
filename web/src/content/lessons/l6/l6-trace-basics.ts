import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

const exStarter = `package main

import (
	"fmt"
	"sync"
	"time"
)

// lookupPrice simulates a remote pricing call.
func lookupPrice(item string) int {
	time.Sleep(20 * time.Millisecond)
	return len(item) * 100
}

type Inventory struct {
	mu    sync.Mutex
	stock map[string]int
}

// Reserve takes one unit of item if it is in stock and has a price.
func (inv *Inventory) Reserve(item string) bool {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	price := lookupPrice(item)
	if price <= 0 || inv.stock[item] == 0 {
		return false
	}
	inv.stock[item]--
	return true
}

func main() {
	inv := &Inventory{stock: map[string]int{"widget": 3}}
	fmt.Println(inv.Reserve("widget"), inv.stock["widget"])
}`

const exSolution = `package main

import (
	"fmt"
	"sync"
	"time"
)

// lookupPrice simulates a remote pricing call.
func lookupPrice(item string) int {
	time.Sleep(20 * time.Millisecond)
	return len(item) * 100
}

type Inventory struct {
	mu    sync.Mutex
	stock map[string]int
}

// Reserve takes one unit of item if it is in stock and has a price.
func (inv *Inventory) Reserve(item string) bool {
	price := lookupPrice(item) // slow call outside the critical section
	if price <= 0 {
		return false
	}
	inv.mu.Lock()
	defer inv.mu.Unlock()
	if inv.stock[item] == 0 {
		return false
	}
	inv.stock[item]--
	return true
}

func main() {
	inv := &Inventory{stock: map[string]int{"widget": 3}}
	fmt.Println(inv.Reserve("widget"), inv.stock["widget"])
}`

export const lesson: Lesson = {
  id: 'l6-trace-basics',
  moduleId: 'l6-m12-execution-tracing',
  title: 'Recording and reading an execution trace',
  minutes: 18,
  glossary: ['execution-trace', 'scheduler', 'flight-recorder', 'pprof'],
  objectives: [
    'Explain what an execution trace records and which problems it solves that profiles cannot',
    'Record a trace with go test -trace, runtime/trace.Start or /debug/pprof/trace',
    'Annotate code with tasks, regions and logs so the trace speaks your domain',
    'Read the main views of go tool trace and derive blocking and scheduler-latency profiles from a trace',
  ],
  skills: ['performance', 'concurrency'],
  intro: md(
    "Profiles aggregate: they tell you that 40% of CPU went to JSON encoding over 30 seconds, but nothing about **when** or **in what order**. Many latency problems are about time, not totals: one request waited 40 ms for a lock, goroutines sat runnable but unscheduled, a GC phase slowed everyone down, or a pipeline stage idled while waiting for the previous one.",
    "The **execution tracer** records individual events with nanosecond timestamps: every goroutine creation, block, unblock and schedule, every syscall, every GC phase, heap size changes and processor start/stop. `go tool trace` turns that into a timeline per processor and per goroutine. With user **tasks** and **regions** you can follow a single request through all of it.",
  ),
  analogy: md(
    "A profile is the monthly summary on your phone bill: total minutes per contact. A trace is the itemised call log: each call with start time, duration and who was on hold while you were talking. You need the summary to see what costs most, and the log to explain why one particular Tuesday afternoon went wrong.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'scheduler', workers: 4 } },
    caption: md(
      "A conceptual model of what the trace viewer draws: goroutines (G) queued on processors (P) running on OS threads (M), with `GOMAXPROCS` processors. A real trace shows exactly this, one row per P with each goroutine's running slices, plus the moments goroutines block, become runnable and wait for a P. This simulation is a model, not a recording.",
    ),
  },
  internals: md(
    "### Recording",
    fence(`go test -trace=trace.out -run=TestCheckout .           # from a test
curl -o trace.out 'http://localhost:6060/debug/pprof/trace?seconds=5'   # live service`, 'text'),
    "or in a program with `trace.Start(w)` / `trace.Stop()` from `runtime/trace`. Tracing costs more than profiling (the Go 1.21 redesign brought the overhead down to around 1–2% of CPU for most programs, per the Go blog) and produces megabytes per second on busy services, so you record seconds, not hours.",
    "### Annotating: tasks, regions, logs",
    "- `ctx, task := trace.NewTask(ctx, \"order\")` starts a logical operation that may span goroutines; `task.End()` finishes it. Pass `ctx` along.\n- `trace.WithRegion(ctx, \"charge\", fn)` or `trace.StartRegion(ctx, \"charge\")`/`.End()` marks a time interval **within one goroutine**; regions nest.\n- `trace.Log(ctx, category, message)` drops a timestamped event, e.g. an order ID.",
    "All three are cheap no-ops when tracing is off (check with `trace.IsEnabled()` before building expensive log messages).",
    "### A recorded trace",
    "A program ran 20 concurrent `handle` calls, each a task with three regions: `validate` (hashing), `reserve` (takes a global mutex and holds it for 2 ms) and `charge` (hashing). In the parsed event stream (`go tool trace -d=parsed trace.out`), the annotations appear as events on goroutines (G), processors (P) and threads (M):",
    fence(`M=1091549 P=13 G=21 TaskBegin Time=2236102179025664 ID=1 Parent=18446744073709551615 Type="order"
M=1091547 P=14 G=23 Log Time=2236102179091392 Task=2 Category="orderID" Message="3"
M=1091547 P=14 G=23 RegionBegin Time=2236102179091904 Task=2 Type="validate"
M=1091547 P=14 G=23 RegionEnd Time=2236102179323520 Task=2 Type="validate"
M=1091547 P=14 G=23 RegionBegin Time=2236102179324352 Task=2 Type="reserve"`, 'text'),
    "The web UI's **User-defined regions** page summarizes region durations by type. For this trace (computed from the same events):",
    fence(`region     count   min       mean      max
validate   20      0.23 ms   0.27 ms   0.31 ms
reserve    20      2.80 ms  23.65 ms  44.36 ms
charge     20      0.55 ms   0.64 ms   0.73 ms`, 'text'),
    "`reserve` should take 2 ms but averages 24 ms with a 44 ms tail: requests queue on the mutex. A trace can also be turned into pprof-style profiles of where goroutines **waited**. Recorded:",
    fence(`$ go tool trace -pprof=sync trace.out > sync.pprof
$ go tool pprof -top sync.pprof
Type: delay
      flat  flat%   sum%        cum   cum%
  427.46ms 90.21% 90.21%   427.46ms 90.21%  sync.(*Mutex).Lock
   46.37ms  9.79%   100%    46.37ms  9.79%  sync.(*WaitGroup).Wait
         0     0%   100%   427.46ms 90.21%  main.handle.func2
         0     0%   100%   427.46ms 90.21%  runtime/trace.WithRegion`, 'text'),
    "`-pprof=` accepts `net` (network blocking), `sync` (channels, mutexes), `syscall` and `sched` (time goroutines spent **runnable but waiting for a P**, i.e. scheduler latency).",
    "### The web UI (go tool trace trace.out)",
    "- **View trace by proc**: one row per P, showing which goroutine ran when, plus GC and heap counters. Gaps on busy Ps mean idle CPU; many short slices mean heavy context switching.\n- **Goroutine analysis**: per goroutine function, time split into execution, sync block, syscall, scheduler wait and GC assist.\n- **User-defined tasks / regions**: latency distributions per annotation, linking to the matching timeline slices.\n- **Minimum mutator utilization**: how much of each time window your code (not the GC) got to run.",
    "Since Go 1.27, `go tool trace -http=:6060` listens only on localhost, matching pprof. The trace format and viewer are toolchain features; the runtime/trace API is the stable contract.",
  ),
  deepDive: md(
    "### Profiles or trace?",
    "- High CPU, need to know what code: **CPU profile**.\n- Memory growth or GC pressure: **heap profile**.\n- Requests slow but CPU low: **trace** (or block/mutex profiles for a cheaper aggregate).\n- Tail latency, GC pauses hitting requests, goroutines starved: **trace**.\n- Parallel code not speeding up: **trace**, \"View trace by proc\" shows whether Ps are actually busy.",
    "### CPU samples in traces",
    "If a CPU profile is running at the same time, the tracer includes its samples, so you can see what code a goroutine was running within a slow region.",
    "### Programmatic analysis",
    "The trace parser lives in the module `golang.org/x/exp/trace` (not the standard library). It lets you write your own analyses, such as the region-duration table above, over a trace file.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"context"
	"fmt"
	"log"
	"runtime/trace"
	"sync"
)

func checksum(n int) int {
	s := 0
	for i := range n {
		s = (s*31 + i) % 1000003
	}
	return s
}

func handle(ctx context.Context, id int) int {
	ctx, task := trace.NewTask(ctx, "order")
	defer task.End()
	trace.Logf(ctx, "orderID", "%d", id)

	var sum int
	trace.WithRegion(ctx, "validate", func() { sum = checksum(1000 * id) })
	region := trace.StartRegion(ctx, "charge")
	sum += checksum(500)
	region.End()
	return sum
}

func main() {
	fmt.Println("tracing before Start:", trace.IsEnabled())

	var buf bytes.Buffer
	if err := trace.Start(&buf); err != nil {
		log.Fatal(err)
	}
	fmt.Println("tracing after Start:", trace.IsEnabled())

	results := make([]int, 4)
	var wg sync.WaitGroup
	for id := range 4 {
		wg.Go(func() { results[id] = handle(context.Background(), id+1) })
	}
	wg.Wait()
	trace.Stop()

	fmt.Println("results:", results)
	fmt.Println("trace bytes > 0:", buf.Len() > 0)
}`,
    expectedOutput: `tracing before Start: false
tracing after Start: true
results: [1222435 1182092 713087 1161051]
trace bytes > 0: true`,
  },
  walkthrough: [
    { lines: [20, 23], text: "Each call is a **task** named `order`. `trace.Logf` attaches the order ID to the task so you can find a specific request in the viewer." },
    { lines: [25, 30], text: "Two regions: `WithRegion` wraps a function; `StartRegion`/`End` brackets statements. Both must start and end on the same goroutine." },
    { lines: [33, 40], text: "`trace.Start` streams the binary trace to any `io.Writer`. `trace.IsEnabled` reports whether tracing is active, useful to skip expensive annotation work otherwise." },
    { lines: [42, 47], text: "Four goroutines (via `WaitGroup.Go`, Go 1.25+) each handle one order. In the trace viewer they would appear as four goroutines, each with a task and two regions." },
    { lines: [50, 51], text: "The results are deterministic; the trace bytes are not (timestamps), so the program only checks that data was written. In real code you write to a file and open it with `go tool trace`." },
  ],
  mistakes: [
    {
      title: 'Ending a region on a different goroutine',
      wrong: `r := trace.StartRegion(ctx, "fetch")
go func() {
	fetch()
	r.End() // another goroutine
}()`,
      right: `go func() {
	defer trace.StartRegion(ctx, "fetch").End()
	fetch()
}()`,
      explanation: "Regions describe an interval of one goroutine and must start and end on it. To follow work across goroutines, use a **task**: create it once, pass its `ctx` to each goroutine, and open regions inside each.",
    },
    {
      title: 'Tracing for minutes',
      wrong: `curl -o trace.out 'http://localhost:6060/debug/pprof/trace?seconds=300'`,
      right: `curl -o trace.out 'http://localhost:6060/debug/pprof/trace?seconds=5'`,
      explanation: "A busy service produces a lot of trace data per second, and the viewer becomes slow with very large traces. Record a few seconds around the problem, or use the flight recorder (next lesson) to capture the moments just before it.",
    },
    {
      title: 'Using a CPU profile to explain low-CPU latency',
      explanation: "If requests are slow while CPU is mostly idle, the time is spent waiting: on locks, channels, I/O or the scheduler. A CPU profile won't show it. The trace (or `go tool trace -pprof=sync`/`sched`) shows exactly where goroutines waited and for how long.",
    },
  ],
  bestPractices: [
    "Add tasks and regions around request handling and pipeline stages; they cost nothing when tracing is off.",
    "Record short traces (seconds) and correlate them with logs via `trace.Log` IDs.",
    "Start with user-defined regions to find the slow phase, then jump to the timeline around a slow instance.",
    "Use `go tool trace -pprof=sync|sched|net|syscall` for an aggregate view of waiting.",
    "Reach for traces when latency is bad but CPU profiles look innocent.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Requests take 300 ms at p99 but CPU is at 15%. The CPU profile shows nothing unusual. What should you collect next?',
      options: [
        'A longer CPU profile',
        'An execution trace (or block/mutex profiles)',
        'A heap profile with -inuse_space',
        'The output of go vet',
      ],
      answer: 1,
      explanation: "Low CPU with high latency means goroutines are waiting. A trace shows what they waited for and when; block and mutex profiles give an aggregate.",
    },
    {
      kind: 'mcq',
      prompt: 'Which annotation follows one logical request across several goroutines?',
      options: ['trace.Log', 'trace.StartRegion', 'trace.NewTask', 'pprof.Labels'],
      answer: 2,
      explanation: "A task is tracked via its `context.Context`, so any goroutine given that context can attach regions and logs to it. Regions are per goroutine.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `go tool trace -pprof=sched` measure?',
      options: [
        'Time goroutines spent running on CPU',
        'Time goroutines were runnable but waiting to be scheduled on a P',
        'Time spent in system calls',
        'Number of goroutines created per function',
      ],
      answer: 1,
      explanation: "Scheduler latency is the delay between a goroutine becoming runnable and actually running. High values mean too few Ps for the work, or long-running goroutines hogging them.",
    },
    {
      kind: 'findbug',
      prompt: 'In the trace, the `reserve` region averages 24 ms while the work inside takes 2 ms. Click the line that makes requests queue up.',
      code: `func reserve(ctx context.Context, item string) {
	defer trace.StartRegion(ctx, "reserve").End()
	mu.Lock()
	defer mu.Unlock()
	price := pricing.Lookup(item) // ~2 ms network call
	stock[item]--
	total += price
}`,
      bugLines: [5],
      explanation: "The network call runs while holding the global lock, so every concurrent request waits for every other request's call. Do the lookup before `mu.Lock()` and keep only the shared-state updates in the critical section.",
    },
  ],
  exercises: [
    {
      id: 'l6-trace-basics-ex1',
      title: 'Shrink the critical section the trace exposed',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "A trace of the checkout service shows the `reserve` region's latency growing with load, and `go tool trace -pprof=sync` puts 90% of waiting on `sync.(*Mutex).Lock` in `Reserve`. Each `lookupPrice` call takes about 20 ms.",
        "Fix `Reserve` so concurrent reservations don't queue behind each other's price lookups, while still updating `stock` safely. The test runs 20 concurrent reservations and requires correct results in under 200 ms (the current code takes about 400 ms).",
      ),
      starter: exStarter,
      solution: exSolution,
      hints: [
        "Which part of `Reserve` touches shared state, and which part is slow?",
        "`lookupPrice` doesn't read or write `inv.stock`, so it doesn't need the lock.",
        "Call `lookupPrice` first, then lock only around the stock check and decrement.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestReserveConcurrent(t *testing.T) {
	inv := &Inventory{stock: map[string]int{"widget": 25}}
	var ok atomic.Int32
	var wg sync.WaitGroup
	start := time.Now()
	for range 20 {
		wg.Go(func() {
			if inv.Reserve("widget") {
				ok.Add(1)
			}
		})
	}
	wg.Wait()
	elapsed := time.Since(start)
	if ok.Load() != 20 || inv.stock["widget"] != 5 {
		t.Fatalf("got %d successes and stock %d, want 20 and 5", ok.Load(), inv.stock["widget"])
	}
	if elapsed > 200*time.Millisecond {
		t.Fatalf("20 concurrent reservations took %v; they are serialized on the lock", elapsed)
	}
}

func TestReserveOutOfStock(t *testing.T) {
	inv := &Inventory{stock: map[string]int{"widget": 1}}
	if !inv.Reserve("widget") || inv.Reserve("widget") {
		t.Fatal("want first reservation to succeed and second to fail")
	}
	if inv.Reserve("") {
		t.Fatal("an item without a price must not be reserved")
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: correct stock, and 20 concurrent reservations finish in well under 200 ms.',
    },
  ],
  summary: [
    'An execution trace records timestamped scheduler, GC, syscall and blocking events per goroutine.',
    'Use it when latency is bad but CPU profiles look fine.',
    'Record with go test -trace, runtime/trace.Start, or /debug/pprof/trace?seconds=N.',
    'Tasks span goroutines via context; regions mark intervals within one goroutine; Log adds events.',
    'go tool trace shows timelines, region latencies, and -pprof=sync|sched|net|syscall waiting profiles.',
  ],
  furtherReading: [
    { title: 'Package runtime/trace', url: 'https://pkg.go.dev/runtime/trace', kind: 'package' },
    { title: 'Go blog: More powerful Go execution traces', url: 'https://go.dev/blog/execution-traces-2024', kind: 'blog' },
    { title: 'Go Diagnostics: Execution tracer', url: 'https://go.dev/doc/diagnostics#execution-tracer', kind: 'official' },
    { title: 'cmd/trace', url: 'https://pkg.go.dev/cmd/trace', kind: 'package' },
  ],
  thinking: {
    model: 'A profile tells you where time is spent in aggregate; an execution trace tells you what happened, in order, to each goroutine. When the question is "why was this request slow while the CPU sat idle?", you need the timeline, not the totals.',
    questions: [
      'Is the latency explained by CPU work, or by waiting: on locks, channels, syscalls, the network or the scheduler?',
      'Which goroutines were runnable but not running, and for how long?',
      'Can I find one slow request in the trace, and what blocked it?',
      'Are tasks and regions in place so the trace speaks in terms of requests and steps?',
    ],
    approach: [
      'Add trace tasks around requests and regions around the main steps, so slow ones are easy to locate.',
      'Record a short trace (seconds) while the problem happens, from a test, trace.Start or the live endpoint.',
      'Open go tool trace, find a slow task, and read its goroutine\'s timeline for gaps and blocking events.',
      'Use the blocking and scheduler-latency profiles derived from the trace to see which waits dominate overall.',
    ],
    rulesOfThumb: [
      'Low CPU plus high latency points to a trace, not a CPU profile.',
      'Keep traces short; a few seconds of a busy service is a lot of data.',
      'Start and end a region on the same goroutine; tasks are the tool for work that crosses goroutines.',
    ],
    misconceptions: [
      { myth: 'Tracing is too expensive to use outside a lab.', reality: 'Recent Go releases made tracing cheap enough for short production captures, and the flight recorder keeps a rolling window ready.' },
    ],
    models: ['follow-one-request', 'everything-is-a-queue', 'find-the-bottleneck'],
  },
}
