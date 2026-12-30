import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

export const lesson: Lesson = {
  id: 'l4-gomaxprocs',
  moduleId: 'l4-m06-gomaxprocs',
  title: 'GOMAXPROCS and CPU limits',
  minutes: 12,
  objectives: [
    'Explain what GOMAXPROCS limits (Ps, so goroutines running Go code in parallel) and what it does not limit',
    'Describe how the default is chosen, including the container-aware default since Go 1.25',
    'Query and change GOMAXPROCS with runtime.GOMAXPROCS and the GOMAXPROCS environment variable',
    'Decide when overriding the default is justified and what it disables',
  ],
  skills: ['concurrency', 'performance', 'production'],
  intro: md(
    "`GOMAXPROCS` is the number of Ps in the scheduler, which is the maximum number of goroutines that can execute Go code **at the same instant**. It is the knob between concurrency (how many goroutines exist) and parallelism (how many run simultaneously).",
    "It does not limit the number of goroutines, and it does not limit the number of OS threads: threads blocked in system calls or cgo do not count against it. It only caps how many cores your Go code can keep busy at once.",
    "You rarely need to set it. The runtime picks a sensible default from the CPUs available to the process, and **since Go 1.25** that default also respects container CPU limits on Linux and is updated while the program runs.",
  ),
  analogy: md(
    "GOMAXPROCS is the number of open checkout lanes. Customers (goroutines) can fill the store; staff on breaks or on the phone with a supplier (threads in syscalls) don't occupy a lane. Opening more lanes than you have cashiers on payroll (CPU quota) doesn't make anything faster: the manager keeps pausing lanes to stay within budget, and customers wait mid-checkout.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'scheduler', workers: 4 } },
    caption: md(
      "**Conceptual simulation.** The GOMAXPROCS field sets the number of Ps. Try 1, 2 and 8 with the same goroutines: with more Ps more goroutines are *running* at once, but notice that threads (Ms) can outnumber Ps when goroutines are in blocking syscalls. Real timings, GC and the network poller are not modeled.",
    ),
  },
  internals: md(
    "### What the knob controls",
    "`runtime.GOMAXPROCS(n)` sets the number of Ps and returns the **previous** value; `n < 1` leaves it unchanged, so `runtime.GOMAXPROCS(0)` is the idiom for reading it. Changing it stops the world briefly, so do it at startup, not in a hot path.",
    "### The default (from the runtime documentation)",
    "1. If the `GOMAXPROCS` environment variable is a positive integer, that value is used.\n2. Otherwise the runtime takes the number of logical CPUs the process may run on (its CPU affinity mask, which is also what `runtime.NumCPU()` reports at startup).\n3. **Since Go 1.25, on Linux**, it also reads the cgroup CPU bandwidth limit (in Kubernetes, the container's CPU *limit*; CPU *requests* are ignored). If that limit is lower, it becomes the default. Fractional limits round up, and limits below 2 are raised to 2, so a 1.5-CPU limit gives 2 and a 0.5-CPU limit gives 2 (unless fewer CPUs are available at all).\n4. **Since Go 1.25, on all OSes**, the runtime periodically re-checks CPU count, affinity and cgroup limits and updates the default if they change.",
    "Both Go 1.25 behaviors are controlled by GODEBUG settings (`containermaxprocs`, `updatemaxprocs`) whose defaults follow the **language version in go.mod**: a module still at `go 1.24` or older keeps the old behavior. Setting GOMAXPROCS explicitly (environment variable or a call) disables both; `runtime.SetDefaultGOMAXPROCS()` (Go 1.25) restores them.",
    "### Why matching the CPU limit matters",
    "A container limit is enforced as a time quota: for example 200 ms of CPU per 100 ms period for a 2-CPU limit. If a Go program on a 64-core node runs 64 Ps, it can burn its quota in a few milliseconds and then be **throttled** for the rest of the period, which shows up as tail-latency spikes. Before 1.25 people used the `go.uber.org/automaxprocs` package for this; on 1.25+ with an up-to-date go.mod the runtime does it for you.",
    "### Recorded output",
    "On a 16-CPU Linux machine with Go 1.27.5, for a program printing `runtime.NumCPU()` and `runtime.GOMAXPROCS(0)`:",
    fence(`$ ./procs
NumCPU: 16 GOMAXPROCS: 16
$ GOMAXPROCS=3 ./procs
NumCPU: 16 GOMAXPROCS: 3
$ taskset -c 0-3 ./procs      # CPU affinity: only 4 CPUs allowed
NumCPU: 4 GOMAXPROCS: 4`, 'text'),
    "The sandbox that runs this course's examples sets `GOMAXPROCS=2` in the environment, so programs you run here see 2.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"sync"
)

// sumSquares splits CPU-bound work into one chunk per P.
func sumSquares(nums []int) int {
	parts := runtime.GOMAXPROCS(0) // read without changing
	partial := make([]int, parts)
	chunk := (len(nums) + parts - 1) / parts

	var wg sync.WaitGroup
	for p := range parts {
		lo := min(p*chunk, len(nums))
		hi := min(lo+chunk, len(nums))
		wg.Go(func() {
			for _, n := range nums[lo:hi] {
				partial[p] += n * n
			}
		})
	}
	wg.Wait()

	total := 0
	for _, s := range partial {
		total += s
	}
	return total
}

func main() {
	initial := runtime.GOMAXPROCS(0)
	fmt.Println("at least one P:", initial >= 1)

	prev := runtime.GOMAXPROCS(3) // returns the previous setting
	fmt.Println("previous value returned:", prev == initial)
	fmt.Println("now:", runtime.GOMAXPROCS(0))

	nums := make([]int, 1000)
	for i := range nums {
		nums[i] = i + 1
	}
	fmt.Println("sum of squares:", sumSquares(nums))

	runtime.GOMAXPROCS(1)
	fmt.Println("same result with one P:", sumSquares(nums))
}`,
    expectedOutput: `at least one P: true
previous value returned: true
now: 3
sum of squares: 333833500
same result with one P: 333833500`,
  },
  walkthrough: [
    { lines: [35, 36], text: "`GOMAXPROCS(0)` reads the current value without changing it. The value itself depends on the machine (and is 2 in this course's sandbox), so the program only prints a comparison." },
    { lines: [38, 40], text: "`GOMAXPROCS(3)` sets three Ps and returns the old value. Setting it explicitly also turns off the Go 1.25 automatic updates for the rest of the run." },
    { lines: [9, 13], text: "For CPU-bound work, one chunk per P is a good starting point: more goroutines than Ps can't compute in parallel anyway." },
    { lines: [15, 25], text: "Each goroutine writes only its own `partial[p]`, and `lo`/`hi` are computed before the goroutine starts, so there is no shared write." },
    { lines: [42, 50], text: "The answer is the same with 3 Ps or 1: GOMAXPROCS changes how much runs in parallel, never the result of a correctly synchronized program." },
  ],
  mistakes: [
    {
      title: 'Setting GOMAXPROCS to runtime.NumCPU() "to be safe"',
      wrong: `func main() {
	runtime.GOMAXPROCS(runtime.NumCPU()) // copied from old code
	// ...
}`,
      right: `func main() {
	// Nothing: the default already accounts for CPU affinity,
	// cgroup limits (Go 1.25+) and later changes.
}`,
      explanation: "`NumCPU` ignores cgroup CPU quotas, so in a container this can *raise* GOMAXPROCS above the CPU limit and cause throttling. Any explicit setting also disables the Go 1.25 automatic updates. This line was a no-op since Go 1.5 and is harmful since 1.25; delete it.",
    },
    {
      title: 'Using GOMAXPROCS to limit concurrency',
      wrong: `runtime.GOMAXPROCS(10) // "allow at most 10 requests to the database"`,
      right: `sem := make(chan struct{}, 10) // at most 10 in flight
sem <- struct{}{}
defer func() { <-sem }()
queryDB()`,
      explanation: "GOMAXPROCS limits goroutines *running Go code*, not goroutines waiting on the network. Thousands of goroutines can still be waiting on the database at once. Limit concurrency to a resource with a semaphore or worker pool.",
    },
    {
      title: 'Keeping an old go line and expecting container awareness',
      wrong: `// go.mod
module example.com/svc

go 1.24 // built with Go 1.27, but behaves like 1.24 here`,
      right: `// go.mod
module example.com/svc

go 1.27`,
      explanation: "The container-aware default and periodic updates are gated on the module's language version: for `go 1.24` and below, `containermaxprocs=0` and `updatemaxprocs=0` are the defaults. Raise the go line (or set the GODEBUG settings) to get the new behavior; then you can drop `automaxprocs`.",
    },
  ],
  bestPractices: [
    "Leave GOMAXPROCS at its default unless measurements show a better value.",
    "Keep go.mod's go line at 1.25 or newer so containers get a CPU-limit-aware, self-updating default.",
    "Read it with `runtime.GOMAXPROCS(0)` when sizing CPU-bound worker pools; size I/O concurrency by the downstream resource instead.",
    "If you must override it, use the GOMAXPROCS environment variable at deploy time rather than hard-coding a call.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`runtime.GOMAXPROCS` returns the previous setting. What is printed?',
      code: `package main

import (
	"fmt"
	"runtime"
)

func main() {
	runtime.GOMAXPROCS(4)
	a := runtime.GOMAXPROCS(2)
	b := runtime.GOMAXPROCS(0)
	c := runtime.GOMAXPROCS(-1)
	fmt.Println(a, b, c)
}`,
      answer: '4 2 2',
      explanation: "Setting 2 returns the previous 4. `GOMAXPROCS(0)` and `GOMAXPROCS(-1)` don't change anything (n < 1) and return the current value, 2.",
    },
    {
      kind: 'mcq',
      prompt: 'A Go 1.27 service (go.mod says `go 1.27`) runs in a Kubernetes container with a CPU limit of 4 on a 64-core node, without a GOMAXPROCS environment variable. What is its default GOMAXPROCS?',
      options: ['64', '4', '1', 'It depends on the CPU request'],
      answer: 1,
      explanation: "Since Go 1.25 the default is the lower of the available CPUs (64) and the cgroup CPU limit (4). CPU requests are not considered.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about GOMAXPROCS is true?',
      options: [
        'It is the maximum number of goroutines a program can create',
        'It is the maximum number of OS threads',
        'It is the number of Ps: the maximum number of goroutines executing Go code simultaneously',
        'It limits how many goroutines can wait on the network',
      ],
      answer: 2,
      explanation: "Goroutines and threads are not capped by it (threads in syscalls don't hold a P). Only simultaneous execution of Go code is.",
    },
    {
      kind: 'mcq',
      prompt: 'A container has a CPU limit of 1.5 on an 8-CPU node. What default GOMAXPROCS does Go 1.27 (with a go 1.27 module) choose?',
      options: ['1', '2', '8', '1.5 rounded down to 1'],
      answer: 1,
      explanation: "Fractional limits are rounded up, and limits below 2 are raised to 2, then the minimum with the CPU count (8) is taken: 2.",
    },
  ],
  exercises: [
    {
      id: 'l4-gomaxprocs-ex1',
      title: 'One chunk per P',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement two functions:",
        "- `Chunks(n, parts int) [][2]int`: split the index range `[0, n)` into `parts` contiguous half-open ranges `{lo, hi}` whose sizes differ by at most one; the **first** `n % parts` ranges get the extra element. Ranges may be empty when `parts > n`. Assume `parts >= 1`.\n- `CountPrimes(limit int) int`: count primes below `limit` using **one goroutine per P** (`runtime.GOMAXPROCS(0)` of them), each checking the numbers in its `Chunks` range with `isPrime` (provided).",
        "The test runs `CountPrimes` with GOMAXPROCS set to 1, 3 and 8; the answer must not change.",
      ),
      starter: `package main

import (
	"fmt"
	"runtime"
)

func isPrime(n int) bool {
	if n < 2 {
		return false
	}
	for d := 2; d*d <= n; d++ {
		if n%d == 0 {
			return false
		}
	}
	return true
}

// Chunks splits [0, n) into parts ranges whose sizes differ by at most one.
func Chunks(n, parts int) [][2]int {
	// TODO
	return nil
}

// CountPrimes counts primes below limit with one goroutine per P.
func CountPrimes(limit int) int {
	_ = runtime.GOMAXPROCS(0)
	// TODO
	return 0
}

func main() {
	fmt.Println(Chunks(10, 3))
	fmt.Println(CountPrimes(100))
}`,
      solution: `package main

import (
	"fmt"
	"runtime"
	"sync"
)

func isPrime(n int) bool {
	if n < 2 {
		return false
	}
	for d := 2; d*d <= n; d++ {
		if n%d == 0 {
			return false
		}
	}
	return true
}

// Chunks splits [0, n) into parts ranges whose sizes differ by at most one.
func Chunks(n, parts int) [][2]int {
	out := make([][2]int, parts)
	size, extra := n/parts, n%parts
	lo := 0
	for i := range parts {
		hi := lo + size
		if i < extra {
			hi++
		}
		out[i] = [2]int{lo, hi}
		lo = hi
	}
	return out
}

// CountPrimes counts primes below limit with one goroutine per P.
func CountPrimes(limit int) int {
	ranges := Chunks(limit, runtime.GOMAXPROCS(0))
	counts := make([]int, len(ranges))
	var wg sync.WaitGroup
	for i, r := range ranges {
		wg.Go(func() {
			for n := r[0]; n < r[1]; n++ {
				if isPrime(n) {
					counts[i]++
				}
			}
		})
	}
	wg.Wait()
	total := 0
	for _, c := range counts {
		total += c
	}
	return total
}

func main() {
	fmt.Println(Chunks(10, 3))
	fmt.Println(CountPrimes(100))
}`,
      hints: [
        "Base size is `n / parts`; the first `n % parts` ranges are one longer. Keep a running `lo` and set `hi := lo + size (+1)`.",
        "In CountPrimes, `Chunks(limit, runtime.GOMAXPROCS(0))` gives one range per P.",
        "Give each goroutine its own `counts[i]` slot, then add them up after `wg.Wait()`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"fmt"
	"runtime"
	"testing"
)

func TestChunks(t *testing.T) {
	cases := []struct {
		n, parts int
		want     string
	}{
		{10, 3, "[[0 4] [4 7] [7 10]]"},
		{9, 3, "[[0 3] [3 6] [6 9]]"},
		{2, 4, "[[0 1] [1 2] [2 2] [2 2]]"},
		{5, 1, "[[0 5]]"},
	}
	for _, c := range cases {
		if got := fmt.Sprint(Chunks(c.n, c.parts)); got != c.want {
			t.Errorf("Chunks(%d, %d) = %s, want %s", c.n, c.parts, got, c.want)
		}
	}
}

func TestCountPrimes(t *testing.T) {
	defer runtime.GOMAXPROCS(runtime.GOMAXPROCS(0))
	for _, procs := range []int{1, 3, 8} {
		runtime.GOMAXPROCS(procs)
		if got := CountPrimes(10000); got != 1229 {
			t.Errorf("GOMAXPROCS=%d: CountPrimes(10000) = %d, want 1229", procs, got)
		}
		if got := CountPrimes(2); got != 0 {
			t.Errorf("GOMAXPROCS=%d: CountPrimes(2) = %d, want 0", procs, got)
		}
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass; `main` prints `[[0 4] [4 7] [7 10]]` and `25`.',
    },
  ],
  summary: [
    'GOMAXPROCS is the number of Ps: the most goroutines that run Go code at the same instant. It limits neither goroutines nor threads.',
    'Default: the GOMAXPROCS env var if set, else the CPUs in the affinity mask, lowered to the cgroup CPU limit on Linux since Go 1.25 (rounded up, minimum 2).',
    'Since Go 1.25 the default is also updated periodically; both behaviors depend on a go.mod language version of 1.25+.',
    '`runtime.GOMAXPROCS(0)` reads the value; setting it explicitly disables the automatic behavior. Usually, leave it alone.',
  ],
  furtherReading: [
    { title: 'Container-aware GOMAXPROCS (Go blog)', url: 'https://go.dev/blog/container-aware-gomaxprocs', kind: 'blog' },
    { title: 'runtime.GOMAXPROCS', url: 'https://pkg.go.dev/runtime#GOMAXPROCS', kind: 'package' },
    { title: 'Go 1.25 release notes: container-aware GOMAXPROCS', url: 'https://go.dev/doc/go1.25', kind: 'official' },
    { title: 'Go FAQ: Why does using GOMAXPROCS > 1 sometimes make my program slower?', url: 'https://go.dev/doc/faq#parallel_slow', kind: 'official' },
  ],
  glossary: ['gomaxprocs', 'scheduler', 'parallelism', 'godebug', 'sd-cgroup', 'sd-resource-requests-limits'],
  thinking: {
    model: 'GOMAXPROCS is the number of lanes for running Go code at the same instant, not a limit on goroutines, threads or I/O. The right value matches the CPU you are actually allowed to use, which inside a container can be far less than the machine has.',
    questions: [
      "How much CPU does this process really get: the host's cores, a cgroup limit, or a CPU set?",
      'Which Go version and go.mod `go` line apply, so is the container-aware default active?',
      'Is someone using GOMAXPROCS to limit concurrency or memory instead of a semaphore?',
      "What do the container's CPU throttling metrics say?",
    ],
    approach: [
      'Log `runtime.GOMAXPROCS(0)` at startup so the effective value is visible.',
      "Compare it with the container's CPU limit and with throttling metrics.",
      'Keep the runtime default unless a measurement says otherwise; an explicit setting turns off automatic updates when the limit changes.',
      'Limit concurrency of specific work with a semaphore or worker pool, not with GOMAXPROCS.',
    ],
    rulesOfThumb: [
      'More Ps than CPU quota buys throttling and worse tail latency, not throughput.',
      "Setting GOMAXPROCS to `runtime.NumCPU()` undoes container awareness; don't.",
      'Goroutines waiting on the network do not hold a P, so I/O-heavy services do not need more Ps.',
    ],
    misconceptions: [
      {
        myth: 'GOMAXPROCS caps the number of OS threads.',
        reality: 'It caps threads running Go code at once; threads blocked in syscalls or cgo are extra and not counted.',
      },
      {
        myth: 'Go has always respected container CPU limits.',
        reality: "Before the container-aware default in Go 1.25, the runtime used the host's CPU count, so containerized services often needed an explicit setting.",
      },
    ],
    models: ['find-the-bottleneck', 'measure-before-optimizing'],
  },
}
