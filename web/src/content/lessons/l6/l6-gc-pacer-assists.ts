import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

const gctrace = `gc 1 @0.003s 7%: 0.014+2.6+0.008 ms clock, 0.058+1.6/0.10/0.16+0.032 ms cpu, 3->4->4 MB, 4 MB goal, 0 MB stacks, 0 MB globals, 4 P
gc 2 @0.009s 8%: 0.011+6.0+0.019 ms clock, 0.045+2.9/0.55/0.12+0.076 ms cpu, 7->9->9 MB, 8 MB goal, 0 MB stacks, 0 MB globals, 4 P
gc 3 @0.019s 6%: 0.013+4.8+0.004 ms clock, 0.053+0.58/0.049/4.7+0.017 ms cpu, 15->18->11 MB, 18 MB goal, 0 MB stacks, 0 MB globals, 4 P
gc 4 @0.029s 4%: 0.017+4.3+0.004 ms clock, 0.068+0.32/0.046/4.3+0.017 ms cpu, 19->22->11 MB, 22 MB goal, 0 MB stacks, 0 MB globals, 4 P
...
gc 13 @0.102s 9%: 0.016+4.9+0.004 ms clock, 0.065+0.51/3.4/1.5+0.017 ms cpu, 19->23->11 MB, 23 MB goal, 0 MB stacks, 0 MB globals, 4 P
gc 14 @0.108s 9%: 0.013+5.3+0.004 ms clock, 0.055+0/5.3/0.071+0.018 ms cpu, 11->11->8 MB, 23 MB goal, 0 MB stacks, 0 MB globals, 4 P (forced)
gc 15 @0.114s 9%: 0.031+4.2+0.003 ms clock, 0.12+0/0.053/4.3+0.013 ms cpu, 8->8->8 MB, 16 MB goal, 0 MB stacks, 0 MB globals, 4 P (forced)`

const exampleCode = `package main

import (
	"fmt"
	"runtime"
	"runtime/metrics"
	"strings"
)

type node struct {
	next *node
	val  [48]byte
}

var (
	live *node
	sink *node
)

func main() {
	// ~8 MiB of live linked nodes for the GC to mark.
	for range 128 << 10 {
		live = &node{next: live}
	}
	// Churn: short-lived garbage drives automatic GC cycles.
	for range 2_000_000 {
		sink = &node{}
	}
	runtime.GC()
	runtime.GC()

	// Where does GC CPU time go? List the metric names.
	var names []string
	for _, d := range metrics.All() {
		if strings.HasPrefix(d.Name, "/cpu/classes/gc/") {
			names = append(names, d.Name)
		}
	}
	fmt.Println(strings.Join(names, "\\n"))

	s := []metrics.Sample{
		{Name: "/gc/cycles/forced:gc-cycles"},
		{Name: "/gc/cycles/automatic:gc-cycles"},
	}
	metrics.Read(s)
	fmt.Println("forced cycles:", s[0].Value.Uint64())
	fmt.Println("automatic cycles > 0:", s[1].Value.Uint64() > 0)
}`

export const lesson: Lesson = {
  id: 'l6-gc-pacer-assists',
  moduleId: 'l6-m05-gc-internals',
  title: 'The pacer, assists and GC phases',
  minutes: 18,
  objectives: [
    'Name the phases of a GC cycle and which ones stop the world',
    'Explain how the pacer chooses when to start a cycle so marking finishes near the heap goal',
    'Explain mark assists and why allocation-heavy goroutines slow down during marking',
    'Read a GODEBUG=gctrace=1 line and the GC CPU metrics in runtime/metrics',
  ],
  skills: ['performance', 'production'],
  intro: md(
    "A concurrent collector has a scheduling problem. Marking takes time, and while it runs your program keeps allocating. Start too late and the heap overshoots its goal before marking finishes; start too early and you waste CPU on cycles that weren't needed yet. The component that solves this in the gc runtime is the **pacer**.",
    "The pacer predicts how much marking work the next cycle will need and how fast the program allocates, and starts the cycle (the *trigger*) early enough that marking finishes right around the heap goal from the previous lesson. When the prediction is wrong because a goroutine allocates faster than background marking can keep up, the runtime makes that goroutine pay: it must do some marking itself before its allocation succeeds. That is a **mark assist**.",
    "This lesson is entirely about **gc implementation details**. They explain what you see in traces and metrics, and they change between releases.",
  ),
  analogy: md(
    "A cleaning crew in an office that stays open. The manager (pacer) schedules the crew to start early enough to finish before the bins overflow, based on how fast people have been producing trash. If someone starts producing trash much faster than the crew can handle, the manager hands them a broom: *you* clean a bit before you can throw away more. Those people (allocating goroutines) slow down, but the office never overflows.",
  ),
  visual: {
    spec: { kind: 'gc', props: { preset: 'basic' } },
    caption: md(
      "The **conceptual** mark and sweep you stepped through earlier, now placed in a real cycle: a short stop-the-world to turn on the write barrier, concurrent marking (where background workers and assists do the grey→black work you see here), a short stop-the-world to finish marking, then concurrent, lazy sweeping.",
    ),
  },
  internals: md(
    "### The phases of one cycle",
    "1. **Sweep termination (STW)**: finish sweeping the previous cycle, enable the write barrier, prepare mark state. Usually tens of microseconds.\n2. **Concurrent mark**: background mark workers scan roots and heap objects while goroutines keep running; the write barrier is on; allocating goroutines may assist. New objects allocated during marking are allocated black (they survive this cycle).\n3. **Mark termination (STW)**: drain remaining work, disable the write barrier, compute the next heap goal.\n4. **Concurrent sweep**: spans are swept lazily as they're needed for allocation and by a background sweeper goroutine.",
    "### Background workers",
    "The pacer targets about **25% of GOMAXPROCS** for marking: with 8 Ps, two dedicated mark workers run for the whole mark phase; with numbers that don't divide evenly, a fractional worker makes up the rest. Ps that would otherwise be idle also run *idle* mark workers, which is free CPU.",
    "### The trigger",
    "Since the pacer redesign in Go 1.18, the trigger is computed from the expected scan work (live heap, stacks, globals) and the observed allocation rate, so that, at 25% utilization, marking completes as the heap reaches the goal. In a steady state you see heap-at-start a bit below the goal and heap-at-end close to it.",
    "### Mark assists",
    "During marking every allocation is charged against a credit. A goroutine without credit must perform an amount of scan work proportional to the bytes it wants to allocate (the *assist ratio*) before the allocation proceeds. This guarantees the mark phase can finish before the heap grows unboundedly, at the price of latency for the allocating goroutine. Assists are visible as the first number in the mark CPU triple of `gctrace` and as `/cpu/classes/gc/mark/assist:cpu-seconds`.",
    "### Reading gctrace",
    "`GODEBUG=gctrace=1` prints one line to stderr per cycle. Recorded with Go 1.27.5 running the example program with `GOMAXPROCS=4` (lines 5–12 elided):",
    fence(gctrace, 'text'),
    "The format, documented in package `runtime`:",
    fence(`gc # @#s #%: #+#+# ms clock, #+#/#/#+# ms cpu, #->#-># MB, # MB goal, # MB stacks, #MB globals, # P`, 'text'),
    "- `gc 4 @0.029s 4%`: cycle number, time since start, share of CPU spent in GC so far.\n- `0.017+4.3+0.004 ms clock`: wall time of STW sweep termination + concurrent mark + STW mark termination. The two STW numbers are the pauses: 17 µs and 4 µs here.\n- `0.068+0.32/0.046/4.3+0.017 ms cpu`: CPU time for sweep termination + mark split as **assist / background / idle** + mark termination.\n- `19->22->11 MB`: heap at cycle start, at cycle end, and live (marked) heap.\n- `22 MB goal`: the heap goal. With 11 MB live and GOGC=100, the next goal is about 22–23 MB, as predicted by the formula.\n- `4 P`: GOMAXPROCS. `(forced)` marks cycles started by `runtime.GC()`.",
    "Notice cycles 1 and 2: heap at end (4 and 9 MB) reaches or overshoots the goal (4 and 8 MB) and assist time is high (1.6, 2.9 ms) while the program builds its live heap faster than the pacer predicted. From cycle 3 the pacer has learned the allocation rate, and idle workers do most of the marking.",
  ),
  deepDive: md(
    "### Why the pacer was redesigned in Go 1.18",
    "The original pacer (Go 1.5) only modeled heap scanning and could over-assist badly under some workloads, causing latency spikes. The redesign treats stack and global scanning as part of the work, which also motivated counting them in the heap goal, and models the problem as a feedback controller with more stable behavior.",
    "### Latency and assists",
    "If p99 latency spikes line up with GC cycles, check assist time first. Remedies, in order: allocate less in the hot path; raise GOGC (fewer cycles, so less time spent in mark phases) or set a GOMEMLIMIT with headroom; make sure GOMAXPROCS reflects real CPU so dedicated workers get CPU. Execution traces (profiling module) show assists directly on each goroutine's timeline.",
    "### runtime/metrics vs MemStats",
    "`runtime.ReadMemStats` stops the world briefly to produce a consistent snapshot. `runtime/metrics.Read` is designed to be cheap and doesn't require stopping the world for most metrics, so prefer it for production monitoring. Its metric set is discoverable at run time via `metrics.All()`.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `/cpu/classes/gc/mark/assist:cpu-seconds
/cpu/classes/gc/mark/dedicated:cpu-seconds
/cpu/classes/gc/mark/idle:cpu-seconds
/cpu/classes/gc/pause:cpu-seconds
/cpu/classes/gc/total:cpu-seconds
forced cycles: 2
automatic cycles > 0: true`,
  },
  walkthrough: [
    { lines: [20, 24], text: "131,072 linked 64-byte nodes stay reachable from `live`: about 8 MiB of pointer-rich data that every cycle must mark." },
    { lines: [25, 28], text: "Two million short-lived nodes (about 128 MiB of allocation) push the heap to its goal again and again, so the pacer starts automatic cycles. Run it locally with `GODEBUG=gctrace=1` to see lines like the ones above." },
    { lines: [29, 30], text: "Two forced cycles; `runtime.GC()` blocks until each one, including its sweep, is complete." },
    { lines: [32, 39], text: "`metrics.All()` describes every supported metric; the GC CPU breakdown has the same classes as gctrace's mark triple (assist, dedicated background, idle) plus pause time and the total." },
    { lines: [41, 47], text: "Counts that are deterministic here (exactly 2 forced cycles) are printed exactly; how many automatic cycles run depends on timing and GOMAXPROCS, so only `> 0` is printed." },
  ],
  mistakes: [
    {
      title: 'Reading the gctrace MB numbers as total process memory',
      wrong: `// "19->22->11 MB, so the process uses 22 MB"`,
      right: `// Heap only. Total Go runtime memory is in
// /memory/classes/total:bytes; RSS also includes non-Go memory.`,
      explanation: "gctrace reports the GC-managed heap. Goroutine stacks, runtime metadata, freed-but-not-returned pages and cgo memory are not included. Use `runtime/metrics` memory classes for a full breakdown.",
    },
    {
      title: 'Treating mark assist time as a bug to eliminate entirely',
      wrong: `// "Any assist is bad; set GOGC=off"`,
      right: `// Some assist is normal (startup, bursts).
// Act when assists are a large share of GC CPU AND latency suffers:
// reduce allocation in the hot path, then consider GOGC/GOMEMLIMIT.`,
      explanation: "Assists are the mechanism that keeps the heap bounded when allocation outpaces marking. Turning GC off just trades them for unbounded growth.",
    },
    {
      title: 'Polling runtime.ReadMemStats in a tight monitoring loop',
      wrong: `for range time.Tick(10 * time.Millisecond) {
	var m runtime.MemStats
	runtime.ReadMemStats(&m) // stops the world each time
	report(m.HeapAlloc)
}`,
      right: `s := []metrics.Sample{{Name: "/gc/heap/live:bytes"}}
for range time.Tick(time.Second) {
	metrics.Read(s)
	report(s[0].Value.Uint64())
}`,
      explanation: "`ReadMemStats` needs a brief stop-the-world. `runtime/metrics` is the cheap, extensible interface designed for continuous monitoring.",
    },
  ],
  bestPractices: [
    "Turn on `GODEBUG=gctrace=1` when investigating GC behavior; it's cheap enough for staging and short production windows.",
    "Monitor GC CPU (`/cpu/classes/gc/total:cpu-seconds`), assist share and heap goal vs live heap with `runtime/metrics`.",
    "When latency correlates with GC, look at assists before pauses; STW pauses are usually tiny.",
    "Treat all of this as implementation detail: re-check after upgrading Go.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which phases of a gc runtime GC cycle stop the world?',
      options: [
        'The whole mark phase',
        'Sweep termination and mark termination; marking and sweeping are concurrent',
        'Only sweeping',
        'None: the collector never stops the world',
      ],
      answer: 1,
      explanation: "Two short STW phases bracket the concurrent mark: one to enable the write barrier, one to finish marking. Sweeping is lazy and concurrent.",
    },
    {
      kind: 'mcq',
      prompt: 'What is a **mark assist**?',
      options: [
        'A helper goroutine started by runtime.GC()',
        'Marking work a goroutine must perform before its allocation proceeds, when it allocates during the mark phase without enough credit',
        'The write barrier\'s extra instructions',
        'A hint the programmer gives the GC about which objects are live',
      ],
      answer: 1,
      explanation: "Assists make allocation pay for marking in proportion to bytes allocated, so marking can always finish before the heap grows too far past its goal.",
    },
    {
      kind: 'mcq',
      prompt: 'In `gc 7 @0.050s 5%: 0.015+4.9+0.005 ms clock, ..., 19->23->11 MB, 23 MB goal, ...`, what is the live heap after the cycle?',
      options: ['19 MB', '23 MB', '11 MB', '4.9 MB'],
      answer: 2,
      explanation: "`19->23->11` is heap at start, heap at end, and live (marked) heap. With 11 MB live and GOGC=100 the next goal is about 22–23 MB.",
    },
  ],
  exercises: [
    {
      id: 'l6-gc-pacer-assists-ex1',
      title: 'Parse a gctrace line',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Write `Parse(line string) (Cycle, error)` that extracts from a `GODEBUG=gctrace=1` line: the cycle number, heap at start, heap at end, live heap, goal (all in MB as `int`) and whether the cycle was forced.",
        fence(`gc 4 @0.029s 4%: 0.017+4.3+0.004 ms clock, 0.068+0.32/0.046/4.3+0.017 ms cpu, 19->22->11 MB, 22 MB goal, 0 MB stacks, 0 MB globals, 4 P`, 'text'),
        "Return an error for lines that don't start with `gc `. Tip: `fmt.Sscanf` can read the first number; for the rest, split on `\", \"` and scan the right fields.",
      ),
      starter: `package main

import (
	"fmt"
)

type Cycle struct {
	N                      int
	Start, End, Live, Goal int
	Forced                 bool
}

// Parse extracts the fields of one gctrace line.
func Parse(line string) (Cycle, error) {
	// TODO
	return Cycle{}, fmt.Errorf("not implemented")
}

func main() {
	c, err := Parse("gc 4 @0.029s 4%: 0.017+4.3+0.004 ms clock, 0.068+0.32/0.046/4.3+0.017 ms cpu, 19->22->11 MB, 22 MB goal, 0 MB stacks, 0 MB globals, 4 P")
	fmt.Printf("%+v %v\\n", c, err)
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

type Cycle struct {
	N                      int
	Start, End, Live, Goal int
	Forced                 bool
}

// Parse extracts the fields of one gctrace line.
func Parse(line string) (Cycle, error) {
	var c Cycle
	if !strings.HasPrefix(line, "gc ") {
		return c, fmt.Errorf("not a gctrace line: %q", line)
	}
	if _, err := fmt.Sscanf(line, "gc %d ", &c.N); err != nil {
		return c, err
	}
	parts := strings.Split(line, ", ")
	if len(parts) < 4 {
		return c, fmt.Errorf("too few fields: %q", line)
	}
	if _, err := fmt.Sscanf(parts[2], "%d->%d->%d MB", &c.Start, &c.End, &c.Live); err != nil {
		return c, err
	}
	if _, err := fmt.Sscanf(parts[3], "%d MB goal", &c.Goal); err != nil {
		return c, err
	}
	c.Forced = strings.HasSuffix(line, "(forced)")
	return c, nil
}

func main() {
	c, err := Parse("gc 4 @0.029s 4%: 0.017+4.3+0.004 ms clock, 0.068+0.32/0.046/4.3+0.017 ms cpu, 19->22->11 MB, 22 MB goal, 0 MB stacks, 0 MB globals, 4 P")
	fmt.Printf("%+v %v\\n", c, err)
}`,
      hints: [
        "`fmt.Sscanf(line, \"gc %d \", &c.N)` reads the cycle number.",
        "After `strings.Split(line, \", \")`, index 2 holds `19->22->11 MB` and index 3 holds `22 MB goal`.",
        "`fmt.Sscanf(parts[2], \"%d->%d->%d MB\", ...)` parses the heap triple; `strings.HasSuffix(line, \"(forced)\")` detects forced cycles.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestParse(t *testing.T) {
	cases := []struct {
		line string
		want Cycle
	}{
		{
			"gc 4 @0.029s 4%: 0.017+4.3+0.004 ms clock, 0.068+0.32/0.046/4.3+0.017 ms cpu, 19->22->11 MB, 22 MB goal, 0 MB stacks, 0 MB globals, 4 P",
			Cycle{N: 4, Start: 19, End: 22, Live: 11, Goal: 22},
		},
		{
			"gc 14 @0.108s 9%: 0.013+5.3+0.004 ms clock, 0.055+0/5.3/0.071+0.018 ms cpu, 11->11->8 MB, 23 MB goal, 0 MB stacks, 0 MB globals, 4 P (forced)",
			Cycle{N: 14, Start: 11, End: 11, Live: 8, Goal: 23, Forced: true},
		},
		{
			"gc 1207 @93.112s 3%: 0.081+12+0.025 ms clock, 0.65+1.2/23/40+0.20 ms cpu, 412->430->201 MB, 418 MB goal, 2 MB stacks, 1 MB globals, 8 P",
			Cycle{N: 1207, Start: 412, End: 430, Live: 201, Goal: 418},
		},
	}
	for _, c := range cases {
		got, err := Parse(c.line)
		if err != nil {
			t.Fatalf("Parse(%q) error: %v", c.line, err)
		}
		if got != c.want {
			t.Errorf("Parse(...) = %+v, want %+v", got, c.want)
		}
	}
	if _, err := Parse("scvg: 0 MB released"); err == nil {
		t.Error("Parse should reject lines that are not gc lines")
	}
}`,
      },
      expectedOutputDescription: '`TestParse` passes.',
    },
  ],
  summary: [
    'A cycle: STW sweep termination → concurrent mark (write barrier on) → STW mark termination → concurrent lazy sweep.',
    'The pacer (redesigned in Go 1.18) triggers cycles so marking finishes near the heap goal, targeting 25% of GOMAXPROCS for background marking.',
    'Mark assists make fast-allocating goroutines do marking work, keeping the heap bounded at the cost of their latency.',
    'gctrace shows pauses, assist/background/idle CPU, heap start→end→live and the goal; runtime/metrics exposes the same data cheaply.',
    'All of this is gc implementation detail and evolves between releases.',
  ],
  furtherReading: [
    { title: 'A Guide to the Go Garbage Collector', url: 'https://go.dev/doc/gc-guide', kind: 'official' },
    { title: 'Package runtime: Environment Variables (GODEBUG gctrace)', url: 'https://pkg.go.dev/runtime#hdr-Environment_Variables', kind: 'package' },
    { title: 'Package runtime/metrics', url: 'https://pkg.go.dev/runtime/metrics', kind: 'package' },
  ],
  glossary: ['garbage-collector', 'godebug', 'gogc', 'gc-pacer', 'mark-assist', 'write-barrier', 'gomemlimit'],
  thinking: {
    model: 'The pacer is a controller that tries to finish marking just as the heap reaches its goal. If your goroutines allocate faster than background marking keeps up, the runtime makes them pay for it by doing mark work themselves before they get more memory.',
    questions: [
      'How often do cycles run, and how long does each take (gctrace)?',
      'What share of CPU goes to background marking versus assists?',
      'Are latency spikes lining up with GC cycles, and do allocation-heavy request paths see them most?',
      'Are the stop-the-world pauses actually long, or is the cost the concurrent work spread across goroutines?',
    ],
    approach: [
      'Turn on GODEBUG=gctrace=1 in a test environment or read the GC CPU metrics from runtime/metrics.',
      'Compare GC frequency and the heap goal with the live heap to see whether GOGC or the limit is driving cycles.',
      'If assists are high, find who allocates most (alloc_space profile) and reduce that first.',
      'Only then consider giving the GC more headroom with GOGC or GOMEMLIMIT, and measure tail latency after.',
    ],
    rulesOfThumb: [
      'The pacer aims for background marking to use about a quarter of GOMAXPROCS; assists cover the gap when allocation outruns it.',
      'Stop-the-world phases are usually short; latency cost more often comes from assists and lost CPU during marking.',
      'Some assist time is the system working as designed; chase it only when it shows in tail latency.',
      'Read runtime/metrics on a timer of seconds, not per request; it is cheaper than ReadMemStats but not free.',
    ],
    misconceptions: [
      { myth: 'The MB figures in gctrace are the process\'s memory use.', reality: 'They are heap sizes (start, end, live); RSS also includes stacks, runtime metadata and memory not yet returned to the OS.' },
    ],
    models: ['everything-is-a-queue', 'tails-not-averages', 'measure-before-optimizing'],
  },
}
