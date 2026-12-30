import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-concurrency-vs-parallelism',
  moduleId: 'l4-m02-concurrency-parallelism',
  title: 'Concurrency is not parallelism',
  minutes: 12,
  objectives: [
    'Define concurrency (structure) and parallelism (simultaneous execution) and tell them apart',
    'Explain why I/O-bound work benefits from concurrency even on a single core',
    'Use Amdahl\'s law to estimate the best-case speedup of CPU-bound work',
    'Explain why Go optimizes for writing concurrent programs and lets parallelism follow',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "**Concurrency** is about *structure*: composing a program out of independently executing tasks that may be in progress at the same time. **Parallelism** is about *execution*: actually running several computations at the same instant on several cores. Rob Pike's summary: concurrency is dealing with lots of things at once; parallelism is doing lots of things at once.",
    "A concurrent program can run on one core, with its tasks interleaved. Given more cores it *may* run in parallel. A parallel program needs no concurrency in its design at all (think of a vectorized loop). The two ideas are related but independent.",
    "Go is designed for concurrency. Goroutines and channels let you describe independent activities (one per connection, one per request, one per pipeline stage) clearly. Whether they then run in parallel is decided by the runtime and the hardware (GOMAXPROCS, module 6), not by how you write the code.",
  ),
  analogy: md(
    "One barista taking an order, starting the espresso machine, steaming milk while the shot pulls, and taking the next order is **concurrent**: several orders are in progress, but only one pair of hands is working at any moment. The machine does the waiting. Two baristas at two machines are **parallel**.",
    "Adding a second barista helps only for the hand work. If most of the time is spent waiting for the machine, one well-organized barista already gets most of the benefit. That is I/O-bound work: concurrency, not extra cores, is what speeds it up.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'scheduler', workers: 1 } },
    caption: md(
      "**Conceptual simulation** of the Go scheduler. Start with GOMAXPROCS = 1: there is a single P, so only one goroutine runs Go code at any moment, yet many goroutines are *in progress* and take turns. That is concurrency without parallelism. Raise GOMAXPROCS to 2 or 4 and the same goroutines now run on several Ps at once: the program's structure did not change, only how much of it executes in parallel.",
    ),
  },
  internals: md(
    "### Definitions you can rely on",
    "- **Concurrency**: several tasks have overlapping lifetimes. Their steps can interleave in any order allowed by synchronization.\n- **Parallelism**: several tasks execute at the same physical instant, which requires multiple cores (or hardware threads).",
    "### I/O-bound vs CPU-bound",
    "An **I/O-bound** task spends most of its time waiting: for the network, a disk, a database, a timer. A waiting goroutine does not need a CPU, so thousands can wait at once even on one core, and total time approaches the *longest* wait instead of the *sum* of waits. A **CPU-bound** task needs the CPU the whole time; it only gets faster with more cores, and only up to the limit below.",
    "### Amdahl's law",
    "If a fraction `p` of a job can be parallelized and the rest `1 - p` is sequential, the best possible speedup on `n` cores is:",
    fence(`speedup(n) = 1 / ((1 - p) + p/n)`, 'text'),
    "With `p = 0.9`, 4 cores give at most 3.08×, and even infinitely many cores cap out at 10×. Coordination costs (starting goroutines, synchronization, moving data between cores) make real speedups lower still. This is a mathematical bound, not a Go rule.",
    "### What Go guarantees",
    "**Spec guarantee:** goroutines are concurrent; the spec never promises that they run in parallel or in any particular order. **gc implementation detail:** the runtime runs up to `GOMAXPROCS` goroutines in parallel, and by default GOMAXPROCS equals the number of CPUs available to the process (module 6).",
  ),
  deepDive: md(
    "### Why design for concurrency first",
    "Pike's talk argues that concurrency is a way to *structure* a solution: break the problem into independent pieces that communicate. A well-structured concurrent design is easy to parallelize later, because the independent pieces are already identified. The reverse (starting from \"how do I use 8 cores\") tends to produce tangled, lock-heavy code.",
    "### Gustafson's view",
    "Amdahl assumes a fixed problem size. In practice, bigger machines are used for bigger problems, and the parallel part often grows while the sequential part stays fixed. That is why servers with many cores still pay off: more requests, each handled independently, is \"embarrassingly parallel\" work.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"sync"
	"time"
)

// fetch stands in for an I/O-bound task: it mostly waits.
func fetch() {
	time.Sleep(100 * time.Millisecond)
}

// amdahl returns the best-case speedup when a fraction p of the work
// can run in parallel on n cores.
func amdahl(p float64, n int) float64 {
	return 1 / ((1 - p) + p/float64(n))
}

func main() {
	runtime.GOMAXPROCS(1) // at most one goroutine runs Go code at a time

	start := time.Now()
	for range 4 {
		fetch()
	}
	sequential := time.Since(start)

	start = time.Now()
	var wg sync.WaitGroup
	for range 4 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			fetch()
		}()
	}
	wg.Wait()
	concurrent := time.Since(start)

	fmt.Println("sequential >= 400ms:", sequential >= 400*time.Millisecond)
	fmt.Println("concurrent < 300ms:", concurrent < 300*time.Millisecond)

	for _, n := range []int{2, 4, 16, 1024} {
		fmt.Printf("p=0.90 n=%-4d speedup %.2fx\\n", n, amdahl(0.90, n))
	}
}`,
    expectedOutput: `sequential >= 400ms: true
concurrent < 300ms: true
p=0.90 n=2    speedup 1.82x
p=0.90 n=4    speedup 3.08x
p=0.90 n=16   speedup 6.40x
p=0.90 n=1024 speedup 9.91x`,
  },
  walkthrough: [
    { lines: [22, 22], text: "`runtime.GOMAXPROCS(1)` allows only one goroutine to execute Go code at any instant. There is **no parallelism** in this program." },
    { lines: [24, 28], text: "Four waits in a row: about 400ms. The waits add up." },
    { lines: [30, 40], text: "Four goroutines wait at the same time. A sleeping goroutine does not occupy the single P, so all four sleeps overlap and the whole batch takes about 100ms. That is **concurrency without parallelism**. The program prints comparisons instead of raw durations so its output is stable." },
    { lines: [16, 19], text: "Amdahl's law for CPU-bound work: the sequential 10% dominates as `n` grows." },
    { lines: [45, 47], text: "Even 1024 cores give under 10× when 10% of the work is sequential. More cores is not a substitute for less sequential work." },
  ],
  mistakes: [
    {
      title: 'Expecting goroutines to speed up CPU-bound work on one core',
      explanation: "With GOMAXPROCS = 1 (or a container limited to one CPU), splitting a pure computation into 8 goroutines makes it no faster and slightly slower, because the same core does the same work plus scheduling. Concurrency shortens *waiting*, cores shorten *computing*.",
    },
    {
      title: 'Parallelizing work that is too small',
      wrong: `// one goroutine per element of a 1,000-element slice
for i := range xs {
	wg.Add(1)
	go func() {
		defer wg.Done()
		xs[i] *= 2
	}()
}`,
      right: `// a plain loop: multiplying 1,000 ints takes microseconds
for i := range xs {
	xs[i] *= 2
}`,
      explanation: "Starting and synchronizing a goroutine costs far more than doubling one integer. Parallelism pays off when each task does substantial work; otherwise coordination overhead dominates. Split into a few large chunks, and measure with a benchmark.",
    },
    {
      title: 'Assuming concurrent means simultaneous, or ordered',
      explanation: "Concurrent goroutines may run one at a time, interleaved in any order, or truly in parallel; your program must be correct in every case. Code that only works because \"goroutine A always starts first\" has a bug that more cores or a busy machine will eventually expose.",
    },
  ],
  bestPractices: [
    "Design with independent tasks first (concurrency); let the runtime decide how much runs in parallel.",
    "Classify work as I/O-bound or CPU-bound before reaching for goroutines: they shorten waits, cores shorten compute.",
    "Estimate the ceiling with Amdahl's law, then measure with benchmarks; never assume linear speedup.",
    "Give each goroutine a meaningful chunk of work so coordination cost stays small.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A program with GOMAXPROCS = 1 runs 100 goroutines that each wait on a network response. Which statement is true?',
      options: [
        'It is neither concurrent nor parallel',
        'It is concurrent but not parallel',
        'It is parallel but not concurrent',
        'It is both concurrent and parallel',
      ],
      answer: 1,
      explanation: "100 tasks are in progress at once (concurrency), but only one goroutine executes Go code at any instant (no parallelism). Because the work is mostly waiting, it is still fast.",
    },
    {
      kind: 'predict',
      prompt: 'Amdahl\'s law with a quarter of the work sequential. What is printed?',
      code: `package main

import "fmt"

func amdahl(p float64, n int) float64 {
	return 1 / ((1 - p) + p/float64(n))
}

func main() {
	fmt.Printf("%.2f %.2f %.2f\\n", amdahl(0.75, 1), amdahl(0.75, 3), amdahl(0.75, 1_000_000))
}`,
      answer: '1.00 2.00 4.00',
      explanation: "With one core the speedup is 1. With 3 cores: 1 / (0.25 + 0.25) = 2. With a huge number of cores the parallel term vanishes: 1 / 0.25 = 4. The sequential quarter caps the speedup at 4×.",
    },
    {
      kind: 'mcq',
      prompt: 'Which workload benefits **least** from adding goroutines on a machine with one CPU?',
      options: [
        'Fetching 50 URLs',
        'Querying 10 databases and combining the results',
        'Computing SHA-256 hashes of large in-memory buffers',
        'Waiting on several timers',
      ],
      answer: 2,
      explanation: "Hashing in-memory data is CPU-bound: it needs the core the whole time. The other three are dominated by waiting, which goroutines overlap even on one core.",
    },
    {
      kind: 'mcq',
      prompt: 'What does the Go **specification** promise about goroutines running in parallel?',
      options: [
        'They always run in parallel on separate cores',
        'They run in the order they were started',
        'Nothing: it guarantees concurrency only; parallelism is up to the runtime and hardware',
        'They run in parallel only if you use channels',
      ],
      answer: 2,
      explanation: "The spec defines goroutines as concurrent threads of control. How many execute simultaneously is a runtime decision (GOMAXPROCS), which is why correct programs never depend on it.",
    },
  ],
  exercises: [
    {
      id: 'l4-concurrency-vs-parallelism-ex1',
      title: 'How many cores are worth it?',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement two helpers for capacity planning:",
        "- `Speedup(p float64, n int) float64`: Amdahl's best-case speedup for parallel fraction `p` on `n` cores.\n- `CoresFor(p, target float64) int`: the **smallest** core count `n >= 1` whose speedup is at least `target`, or `-1` if no core count up to 1,000,000 reaches it. (As `n` grows the speedup approaches `1 / (1 - p)` but never passes it, so an unbounded search could loop forever.)",
        "`main` prints `Speedup(0.9, 4)` and `CoresFor(0.9, 5)`; the expected output is `3.08` and `9`.",
      ),
      starter: `package main

import "fmt"

// Speedup returns Amdahl's best-case speedup for parallel fraction p on n cores.
func Speedup(p float64, n int) float64 {
	// TODO
	return 0
}

// CoresFor returns the smallest n >= 1 with Speedup(p, n) >= target,
// or -1 if the target is unreachable.
func CoresFor(p, target float64) int {
	// TODO
	return 0
}

func main() {
	fmt.Printf("%.2f\\n", Speedup(0.9, 4))
	fmt.Println(CoresFor(0.9, 5))
}`,
      solution: `package main

import "fmt"

// Speedup returns Amdahl's best-case speedup for parallel fraction p on n cores.
func Speedup(p float64, n int) float64 {
	return 1 / ((1 - p) + p/float64(n))
}

// CoresFor returns the smallest n >= 1 with Speedup(p, n) >= target,
// or -1 if the target is unreachable.
func CoresFor(p, target float64) int {
	for n := 1; n <= 1_000_000; n++ {
		if Speedup(p, n) >= target {
			return n
		}
	}
	return -1 // the target is at or beyond the limit 1/(1-p)
}

func main() {
	fmt.Printf("%.2f\\n", Speedup(0.9, 4))
	fmt.Println(CoresFor(0.9, 5))
}`,
      hints: [
        "Speedup is a one-liner: `1 / ((1 - p) + p/float64(n))`.",
        "Try `n = 1, 2, 3, ...` and return the first `n` whose speedup is at least the target.",
        "Bound the loop (`n <= 1_000_000`) and return -1 after it: floating-point rounding means a target equal to the limit `1/(1-p)` may never be reached exactly.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"math"
	"testing"
)

func TestSpeedup(t *testing.T) {
	cases := []struct {
		p    float64
		n    int
		want float64
	}{
		{0.9, 1, 1}, {0.9, 4, 3.0769}, {0.5, 2, 1.3333}, {1, 8, 8}, {0, 8, 1},
	}
	for _, c := range cases {
		if got := Speedup(c.p, c.n); math.Abs(got-c.want) > 1e-3 {
			t.Errorf("Speedup(%v, %d) = %.4f, want %.4f", c.p, c.n, got, c.want)
		}
	}
}

func TestCoresFor(t *testing.T) {
	cases := []struct {
		p, target float64
		want      int
	}{
		{0.9, 1, 1}, {0.9, 3, 4}, {0.9, 5, 9}, {0.9, 10, -1}, {0.9, 12, -1}, {0.5, 1.4, 3}, {0.5, 2, -1},
	}
	for _, c := range cases {
		if got := CoresFor(c.p, c.target); got != c.want {
			t.Errorf("CoresFor(%v, %v) = %d, want %d", c.p, c.target, got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass; `main` prints `3.08` and `9`.',
    },
  ],
  summary: [
    'Concurrency is structure (many tasks in progress); parallelism is execution (many tasks running at the same instant).',
    'I/O-bound work gets faster with concurrency even on one core, because waiting goroutines do not need a CPU.',
    'CPU-bound work needs cores, and Amdahl\'s law caps its speedup by the sequential fraction.',
    'Go guarantees concurrency; how much runs in parallel is a runtime decision controlled by GOMAXPROCS.',
  ],
  furtherReading: [
    { title: 'Concurrency is not parallelism (Go blog, Rob Pike talk)', url: 'https://go.dev/blog/waza-talk', kind: 'blog' },
    { title: 'Go FAQ: Why does using GOMAXPROCS > 1 sometimes make my program slower?', url: 'https://go.dev/doc/faq#parallel_slow', kind: 'official' },
    { title: 'Effective Go: Parallelization', url: 'https://go.dev/doc/effective_go#parallel', kind: 'official' },
  ],
  glossary: ['concurrency', 'parallelism', 'gomaxprocs', 'sd-amdahls-law'],
  thinking: {
    model:
      'Concurrency is how you organize the work; parallelism is how many hands are working at the same instant. First ask "where does the time go?": waiting benefits from concurrency on a single core, and computing needs cores, capped by whatever part must stay sequential.',
    questions: [
      'Is this work mostly waiting (network, disk, locks) or mostly computing?',
      'If computing, what fraction must stay sequential?',
      'Is each piece of work large enough to be worth handing to another goroutine?',
      'How many cores will this actually run on (GOMAXPROCS, container CPU limits)?',
      'Does the result depend on the order tasks finish in?',
    ],
    approach: [
      'Profile or time the work to split it into waiting time and CPU time.',
      'For waiting-heavy work, make the waits overlap with goroutines; one core is often enough.',
      "For CPU-heavy work, estimate the best speedup with Amdahl's law: 1 / (s + (1 - s) / n) for sequential fraction s on n cores.",
      'Split into chunks large enough that coordination cost is small, about one worker per core.',
      'Benchmark at several core counts and compare with the estimate.',
    ],
    rulesOfThumb: [
      'If 10% of the work is sequential, no number of cores gets you past 10x.',
      'Thousands of goroutines for I/O is normal; thousands of goroutines for tiny CPU tasks is overhead.',
      'Concurrent code must be correct with any interleaving, including running on a single core.',
    ],
    misconceptions: [
      {
        myth: 'Adding goroutines makes any program faster.',
        reality: 'It helps when work waits or when there are idle cores for CPU work. Otherwise it adds scheduling and synchronization cost.',
      },
      {
        myth: 'Concurrent means the tasks run at the same time.',
        reality: 'Concurrent means they are in progress at the same time. Whether they run simultaneously depends on cores and the scheduler.',
      },
    ],
    models: ['find-the-bottleneck', 'estimate-first', 'measure-before-optimizing'],
  },
}
