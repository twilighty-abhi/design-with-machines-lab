import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

export const lesson: Lesson = {
  id: 'l6-gc-tuning',
  moduleId: 'l6-m04-garbage-collection',
  title: 'Tuning the GC: GOGC and GOMEMLIMIT',
  minutes: 16,
  objectives: [
    'Compute the heap goal from the live heap, the GC roots and GOGC',
    'Explain the CPU vs memory trade-off GOGC controls',
    'Use GOMEMLIMIT (Go 1.19+) as a soft memory limit, alone or with GOGC=off, and know its failure mode',
    'Set and read both knobs from code with runtime/debug and runtime/metrics',
  ],
  skills: ['performance', 'production'],
  intro: md(
    "The Go GC has exactly two user-facing knobs. **`GOGC`** says how much the heap may grow, relative to what is live, before the next cycle starts. **`GOMEMLIMIT`** (Go 1.19) sets a soft ceiling on the total memory the Go runtime uses; as the program approaches it, the GC runs more often to stay under it.",
    "They exist because GC is a trade-off between **CPU** and **memory**. Collect often and you use little memory but spend CPU marking the same live data again and again. Collect rarely and you save CPU but the heap balloons with garbage waiting to be freed. There is no universally right setting, so Go picks a reasonable default (`GOGC=100`, no limit) and lets you move along the curve.",
  ),
  analogy: md(
    "Emptying a waste bin. `GOGC` is the rule \"empty it when it holds as much trash as there is stuff you are keeping on the desk\" (100%) or \"four times as much\" (400%): emptying less often means fewer trips but a fuller office. `GOMEMLIMIT` is the fire inspector's rule \"the office may never hold more than X\": as you approach X you empty the bin more often, whatever the percentage rule says. Set X below what you're *keeping* and you spend all day walking to the bin: the death spiral.",
  ),
  internals: md(
    "### The heap goal (gc implementation detail, documented in the GC guide)",
    "After each cycle the runtime computes the size the heap may reach before the next cycle should finish:",
    fence(`heap goal = live heap + (live heap + GC roots) × GOGC / 100`, 'text'),
    "*Live heap* is what the last mark phase found reachable; *GC roots* are goroutine stacks and global variables (counted since Go 1.18). With `GOGC=100` and 32 MiB live, the goal is about 64 MiB. Halving GOGC to 50 brings it to about 48 MiB: roughly twice as many cycles for the same allocation volume, each marking the same 32 MiB. The minimum heap goal is 4 MiB × GOGC/100, so tiny programs don't collect constantly.",
    "### GOGC",
    "- Environment: `GOGC=200 ./server`; from code: `debug.SetGCPercent(200)`, which returns the previous value.\n- `GOGC=off` (or `SetGCPercent(-1)`) disables the proportional goal entirely.\n- Doubling GOGC roughly halves GC CPU cost and roughly doubles the memory overhead above the live heap.",
    "### GOMEMLIMIT (Go 1.19+)",
    "- Environment: `GOMEMLIMIT=1GiB` (suffixes B, KiB, MiB, GiB, TiB); from code: `debug.SetMemoryLimit(1 << 30)`; `debug.SetMemoryLimit(-1)` reads the current value without changing it.\n- It limits *all* memory the Go runtime manages: heap, goroutine stacks, runtime metadata. Not memory allocated by C code via cgo, and not the binary's mapped code.\n- It is **soft**: the runtime collects harder as total memory approaches the limit, but if the live data itself exceeds the limit the program keeps running (and may then be killed by the OS or container).\n- To prevent a **death spiral** (GC running back to back because live data sits at the limit), the runtime caps GC CPU at roughly 50% of available CPU time over a short window. Past that, memory grows beyond the limit rather than the program stalling.\n- The default is effectively unlimited (`math.MaxInt64`).",
    "### Common configurations",
    "- **Default** (`GOGC=100`, no limit): good for most programs.\n- **Container with a known memory budget**: keep `GOGC=100` and set `GOMEMLIMIT` to ~90% of the container limit, leaving headroom for non-Go memory. The limit only matters near the edge.\n- **`GOGC=off` + `GOMEMLIMIT`**: GC runs only when memory approaches the limit. Maximum throughput for batch jobs with a stable, known working set; risky if the live heap can grow near the limit.\n- **Lower GOGC**: memory-constrained environments without a reliable limit.",
    "### Observing it",
    "`runtime/metrics` exposes `/gc/gogc:percent`, `/gc/gomemlimit:bytes`, `/gc/heap/goal:bytes`, `/gc/heap/live:bytes` and `/gc/cycles/total:gc-cycles`, among others. `GODEBUG=gctrace=1` prints one line per cycle (next module).",
  ),
  deepDive: md(
    "### Why roots count",
    "Before Go 1.18 the goal only considered the heap, so a program with a tiny heap but thousands of goroutines (large total stack) was collected far too often relative to the real scanning work. Including stacks and globals makes GOGC's CPU/memory trade-off closer to linear in all the work the GC does.",
    "### A note on measuring",
    "Number of GC cycles is not deterministic: it depends on when background workers get scheduled, on allocation timing and on `GOMAXPROCS`. When we ran a churn loop allocating 256 MiB with `GOGC=50` several times on a loaded machine, cycle counts ranged from 3 to 20. That is why the example below prints the *heap goal*, which follows directly from the formula, rather than cycle counts. For decisions, measure your real service with `gctrace` and CPU profiles under real load.",
    "### Interaction with container CPU limits",
    "Since Go 1.25 the default `GOMAXPROCS` respects cgroup CPU limits on Linux. That affects GC too: the 25% background mark budget and the 50% limiter are fractions of `GOMAXPROCS`. Memory limits are never detected automatically; `GOMEMLIMIT` is always explicit.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"runtime/debug"
	"runtime/metrics"
)

var live [][]byte // 32 MiB kept live

func readUint(name string) uint64 {
	s := []metrics.Sample{{Name: name}}
	metrics.Read(s)
	return s[0].Value.Uint64()
}

func heapGoal() float64 {
	return float64(readUint("/gc/heap/goal:bytes"))
}

func main() {
	for range 32 {
		live = append(live, make([]byte, 1<<20))
	}
	runtime.GC() // measure the live heap

	oldPercent := debug.SetGCPercent(100)
	oldLimit := debug.SetMemoryLimit(-1) // -1: read without changing
	g100 := heapGoal()

	debug.SetGCPercent(50)
	g50 := heapGoal()
	debug.SetGCPercent(400)
	g400 := heapGoal()
	fmt.Printf("goal(100) / goal(50):  %.1f\\n", g100/g50)
	fmt.Printf("goal(400) / goal(100): %.1f\\n", g400/g100)

	// GOGC=off plus a memory limit: only the limit triggers GC.
	prev := debug.SetGCPercent(-1)
	debug.SetMemoryLimit(48 << 20)
	fmt.Println("previous GOGC:", prev)
	fmt.Println("limit MiB:", readUint("/gc/gomemlimit:bytes")>>20)
	fmt.Println("goal below limit:", heapGoal() < 48<<20)

	debug.SetGCPercent(oldPercent)
	debug.SetMemoryLimit(oldLimit)
	runtime.KeepAlive(live)
}`,
    expectedOutput: `goal(100) / goal(50):  1.3
goal(400) / goal(100): 2.5
previous GOGC: 400
limit MiB: 48
goal below limit: true`,
  },
  walkthrough: [
    { lines: [23, 26], text: "32 MiB stays reachable from a global, then `runtime.GC()` runs a cycle so the runtime knows the live heap. Exact byte values vary slightly by run (stacks, runtime data), so the program prints ratios and comparisons." },
    { lines: [28, 30], text: "Both setters return the previous value, so the program can restore them at the end. `SetMemoryLimit(-1)` is the documented way to *read* the limit." },
    { lines: [32, 37], text: "Changing GOGC recomputes the goal immediately. With L ≈ 32 MiB: goal(50) ≈ 1.5·L, goal(100) ≈ 2·L, goal(400) ≈ 5·L, giving ratios 1.3 and 2.5." },
    { lines: [39, 44], text: "With GOGC off, only the 48 MiB memory limit determines the goal, which is set below the limit to leave room for stacks and runtime metadata." },
    { lines: [46, 48], text: "Restore the original settings. `KeepAlive` makes sure `live` really is live during every measurement." },
  ],
  mistakes: [
    {
      title: 'Setting GOMEMLIMIT below the live heap',
      wrong: `# live data is ~900 MiB
GOMEMLIMIT=512MiB ./service`,
      right: `# limit = container limit minus headroom, above the peak live heap
GOMEMLIMIT=1800MiB ./service   # container limit 2GiB`,
      explanation: "The GC can't free live data. It will collect continuously until the ~50% CPU limiter kicks in, the service slows dramatically, and memory still exceeds the limit. Size the limit from the container limit, not from a wish.",
    },
    {
      title: 'GOGC=off without a memory limit',
      wrong: `GOGC=off ./worker   # "GC is slow, turn it off"`,
      right: `GOGC=off GOMEMLIMIT=3GiB ./worker
# or simply a higher GOGC: GOGC=400 ./worker`,
      explanation: "With GOGC off and no limit, the heap is never collected and grows until the process is killed. `GOGC=off` is only safe paired with `GOMEMLIMIT`.",
    },
    {
      title: 'Tuning before reducing allocations',
      wrong: `// GC takes 30% CPU, so:
debug.SetGCPercent(1000)`,
      right: `// 1. Profile allocations (go test -memprofile, pprof)
// 2. Remove avoidable allocations in hot paths
// 3. Then tune GOGC / GOMEMLIMIT for what remains`,
      explanation: "A higher GOGC trades memory for CPU; cutting allocations reduces both. Tuning first can hide a problem that will come back as soon as traffic grows.",
    },
  ],
  bestPractices: [
    "Leave the defaults unless measurements show GC cost or memory is a problem.",
    "In containers, set `GOMEMLIMIT` to about 90% of the memory limit, leaving room for non-Go memory.",
    "Use `GOGC=off` only together with `GOMEMLIMIT`, and only when the live heap is well below the limit.",
    "Watch `/gc/heap/goal:bytes`, `/gc/heap/live:bytes` and GC CPU in production metrics.",
    "Reduce allocation first; tune second.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Live heap is 200 MiB, GC roots are negligible, and GOGC=100. Roughly when will the next cycle aim to finish?',
      options: ['At 200 MiB', 'At 300 MiB', 'At 400 MiB', 'After 100 allocations'],
      answer: 2,
      explanation: "goal = live + live × 100/100 = 2 × 200 MiB = 400 MiB. With GOGC=50 it would be 300 MiB.",
    },
    {
      kind: 'mcq',
      prompt: 'A batch job has a stable 1 GiB working set and runs in a 4 GiB container. GC takes 25% CPU. Which setting most directly trades unused memory for less GC CPU, safely?',
      options: [
        'GOGC=off with no memory limit',
        'GOGC=off with GOMEMLIMIT=3600MiB',
        'GOGC=10',
        'Calling runtime.GC() after every batch',
      ],
      answer: 1,
      explanation: "With the limit, the GC only runs when total memory approaches 3.6 GiB: few cycles, each marking the same 1 GiB. GOGC=off alone risks running out of memory; GOGC=10 makes GC much more frequent; forced GCs add work.",
    },
    {
      kind: 'mcq',
      prompt: 'What happens if the live heap is larger than GOMEMLIMIT?',
      options: [
        'The runtime panics with "memory limit exceeded"',
        'Allocation blocks until memory is freed',
        'The GC works harder, but GC CPU is capped at about 50%; memory then grows past the soft limit',
        'The limit is ignored entirely from the start',
      ],
      answer: 2,
      explanation: "GOMEMLIMIT is soft. The runtime collects more aggressively, but a CPU limiter prevents a total death spiral, so the program keeps running (slowly) above the limit until the OS or container may kill it.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"fmt"
	"runtime/debug"
)

func main() {
	debug.SetGCPercent(150)
	prev := debug.SetGCPercent(75)
	debug.SetMemoryLimit(64 << 20)
	limit := debug.SetMemoryLimit(-1)
	fmt.Println(prev, limit>>20)
}`,
      answer: '150 64',
      explanation: "`SetGCPercent` returns the previous setting (150). `SetMemoryLimit(-1)` returns the current limit without changing it: 64 MiB.",
    },
  ],
  exercises: [
    {
      id: 'l6-gc-tuning-ex1',
      title: 'Compute the heap goal',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement a simplified version of the runtime's heap goal:",
        "- If `gogc >= 0`: `gogcGoal = live + (live + roots) * gogc / 100`, but never less than `4 MiB * gogc / 100` (the minimum heap).\n- If `gogc < 0` (GOGC=off), there is no proportional goal.\n- The result is the smaller of the proportional goal and `limitGoal` (the goal derived from GOMEMLIMIT). With GOGC off, the result is `limitGoal`.",
        "Use integer arithmetic on `uint64` and multiply before dividing.",
      ),
      starter: `package main

import "fmt"

const MiB = 1 << 20

// HeapGoal returns the heap size at which the next GC cycle should finish.
func HeapGoal(live, roots uint64, gogc int, limitGoal uint64) uint64 {
	// TODO
	return 0
}

func main() {
	fmt.Println(HeapGoal(32*MiB, 0, 100, 1<<62) / MiB)
}`,
      solution: `package main

import "fmt"

const MiB = 1 << 20

// HeapGoal returns the heap size at which the next GC cycle should finish.
func HeapGoal(live, roots uint64, gogc int, limitGoal uint64) uint64 {
	if gogc < 0 {
		return limitGoal
	}
	g := uint64(gogc)
	goal := live + (live+roots)*g/100
	goal = max(goal, 4*MiB*g/100)
	return min(goal, limitGoal)
}

func main() {
	fmt.Println(HeapGoal(32*MiB, 0, 100, 1<<62) / MiB)
}`,
      hints: [
        "Handle `gogc < 0` first: return `limitGoal`.",
        "Convert `gogc` to `uint64` once, then compute `live + (live+roots)*g/100`.",
        "The built-in `min` and `max` (Go 1.21+) work on `uint64`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestHeapGoal(t *testing.T) {
	const noLimit = 1 << 62
	cases := []struct {
		name        string
		live, roots uint64
		gogc        int
		limit, want uint64
	}{
		{"default", 32 * MiB, 0, 100, noLimit, 64 * MiB},
		{"roots count", 100 * MiB, 20 * MiB, 100, noLimit, 220 * MiB},
		{"gogc 50", 200 * MiB, 0, 50, noLimit, 300 * MiB},
		{"gogc 400", 10 * MiB, 0, 400, noLimit, 50 * MiB},
		{"minimum heap", 1 * MiB, 0, 100, noLimit, 4 * MiB},
		{"minimum scales", 0, 0, 200, noLimit, 8 * MiB},
		{"limit wins", 500 * MiB, 0, 100, 700 * MiB, 700 * MiB},
		{"gogc off", 500 * MiB, 0, -1, 900 * MiB, 900 * MiB},
		{"gogc zero", 64 * MiB, 0, 0, noLimit, 64 * MiB},
	}
	for _, c := range cases {
		if got := HeapGoal(c.live, c.roots, c.gogc, c.limit); got != c.want {
			t.Errorf("%s: HeapGoal = %d MiB, want %d MiB", c.name, got/MiB, c.want/MiB)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestHeapGoal` passes.',
    },
  ],
  summary: [
    'heap goal = live + (live + roots) × GOGC/100; roots (stacks, globals) count since Go 1.18.',
    'Higher GOGC: fewer cycles, less GC CPU, more memory. Lower GOGC: the reverse.',
    'GOMEMLIMIT (Go 1.19) is a soft limit on Go runtime memory; GC CPU is capped near 50% to avoid death spirals.',
    'GOGC=off is only safe with GOMEMLIMIT; set the limit with headroom below the container limit.',
    'Set/read from code with debug.SetGCPercent / debug.SetMemoryLimit; observe with runtime/metrics and gctrace.',
  ],
  furtherReading: [
    { title: 'A Guide to the Go Garbage Collector: GOGC', url: 'https://go.dev/doc/gc-guide#GOGC', kind: 'official' },
    { title: 'A Guide to the Go Garbage Collector: Memory limit', url: 'https://go.dev/doc/gc-guide#Memory_limit', kind: 'official' },
    { title: 'runtime/debug.SetMemoryLimit', url: 'https://pkg.go.dev/runtime/debug#SetMemoryLimit', kind: 'package' },
    { title: 'Package runtime/metrics', url: 'https://pkg.go.dev/runtime/metrics', kind: 'package' },
  ],
  glossary: ['gogc', 'gomemlimit', 'garbage-collector', 'sd-resource-requests-limits', 'sd-cgroup'],
  thinking: {
    model: 'GOGC trades memory for CPU: a higher value lets the heap grow further past the live data before collecting, so the GC runs less often. GOMEMLIMIT is a ceiling that makes the GC work harder as total memory nears it. Neither knob changes how much your program allocates.',
    questions: [
      'What is the live heap at steady state, and what heap goal does the current GOGC give?',
      'What memory does the container actually have, and how close does the process get to it?',
      'What fraction of CPU does the GC use today (gctrace or runtime/metrics)?',
      'If the live heap grows past GOMEMLIMIT, what will the process do?',
      'Have the allocation hot spots been reduced first?',
    ],
    approach: [
      'Measure live heap, peak RSS and GC CPU fraction under realistic load.',
      'Reduce allocations in the top profile entries before touching knobs.',
      'If memory is plentiful and GC CPU is high, raise GOGC; if memory is tight, set GOMEMLIMIT a margin below the container limit.',
      'Consider GOGC=off with GOMEMLIMIT only when the live heap is well below the limit and stable.',
      'Roll out one change at a time and compare GC CPU, latency percentiles and memory.',
    ],
    rulesOfThumb: [
      'Heap goal is roughly live heap plus (live heap plus GC roots) times GOGC/100; doubling GOGC roughly halves GC frequency for the same live heap.',
      'Leave headroom (often 5 to 10 percent or more) between GOMEMLIMIT and the container limit for non-heap memory.',
      'GOGC=off without a memory limit means the heap grows until the process is killed.',
      'If the live heap itself is near the limit, tuning cannot help; you need less live data or more memory.',
    ],
    misconceptions: [
      { myth: 'GOMEMLIMIT is a hard cap that prevents out-of-memory kills.', reality: 'It is a soft target; if live data exceeds it, the GC runs constantly (bounded to protect progress) and the process can still be killed.' },
    ],
    models: ['name-the-tradeoff', 'measure-before-optimizing', 'estimate-first'],
  },
}
