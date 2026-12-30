import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

const exStarter = `package main

import (
	"fmt"
	"slices"
)

// Unique returns the distinct values of xs in first-seen order.
func Unique(xs []string) []string {
	var out []string
	for _, x := range xs {
		if !slices.Contains(out, x) {
			out = append(out, x)
		}
	}
	return out
}

func main() {
	fmt.Println(Unique([]string{"b", "a", "b", "c", "a"}))
}`

const exSolution = `package main

import "fmt"

// Unique returns the distinct values of xs in first-seen order.
func Unique(xs []string) []string {
	seen := make(map[string]struct{}, len(xs))
	out := make([]string, 0, len(xs))
	for _, x := range xs {
		if _, ok := seen[x]; ok {
			continue
		}
		seen[x] = struct{}{}
		out = append(out, x)
	}
	return out
}

func main() {
	fmt.Println(Unique([]string{"b", "a", "b", "c", "a"}))
}`

export const lesson: Lesson = {
  id: 'l6-optimization-workflow',
  moduleId: 'l6-m13-optimization',
  title: 'Measure, change, compare',
  minutes: 16,
  glossary: ['benchmark', 'benchstat', 'pprof', 'pgo'],
  objectives: [
    'Follow a measurement-first loop: benchmark, profile, change one thing, compare',
    'Write correct benchmarks with testing.B.Loop and avoid dead-code and setup pitfalls',
    'Run benchmarks repeatedly and compare them statistically with benchstat',
    'Recognize noise, and prefer algorithmic and allocation wins before micro-tuning',
  ],
  skills: ['performance', 'testing'],
  intro: md(
    "Optimization without measurement is guesswork, and guesses about performance are wrong surprisingly often. The workflow that works is boring and strict: **benchmark** the real operation, **profile** to find where the time goes, **change one thing**, **re-run** the benchmark many times, and **compare statistically**. Stop when the target is met.",
    "This lesson follows that loop on the word-frequency function from the profiling lessons, with real numbers recorded on the course machine. Those numbers also include an uncomfortable lesson: on a busy machine, comparing a program with **itself** reported a \"79% speedup\". Knowing how to spot that is as important as knowing how to write the benchmark.",
  ),
  analogy: md(
    "Tuning code is like testing whether a new diet works. You weigh yourself many times, at the same time of day, on the same scale, before and after, and look at the trend, not a single lucky reading. Change diet and exercise and sleep at once, and you'll never know which one helped.",
  ),
  internals: md(
    "### Writing the benchmark",
    fence(`func BenchmarkTop(b *testing.B) {
	text := loadSample() // setup: not timed
	for b.Loop() {
		Top(text, 3)
	}
}`),
    "`b.Loop` (Go 1.24+) is the modern form. Per the `testing` docs it resets the timer on its first call, so setup before the loop isn't measured, and it keeps the arguments and results of calls inside the loop alive, so the compiler can't delete the work as dead code. The older `for i := 0; i < b.N; i++` form needs `b.ResetTimer()` after setup and a sink variable for results; don't mix the two forms.",
    "### Running it many times",
    fence(`go test -bench=Top -benchmem -count=10 -run='^$' > old.txt
# make one change
go test -bench=Top -benchmem -count=10 -run='^$' > new.txt
benchstat old.txt new.txt`, 'text'),
    "`-count=10` gives ten independent measurements; `-benchmem` adds B/op and allocs/op. `benchstat` lives in `golang.org/x/perf` (`go install golang.org/x/perf/cmd/benchstat@latest`). The raw lines are noisy (recorded, old version):",
    fence(`BenchmarkTop-16    199   5299275 ns/op   152718 B/op   9407 allocs/op
BenchmarkTop-16    248   4329066 ns/op   153059 B/op   9407 allocs/op
BenchmarkTop-16    400   2689904 ns/op   151926 B/op   9407 allocs/op
BenchmarkTop-16    850   2030623 ns/op   150571 B/op   9407 allocs/op`, 'text'),
    "### Reading benchstat",
    "Replacing the regexp in `clean` with a byte loop and `sort.Slice` with `slices.SortFunc`, recorded:",
    fence(`       │     old      │                 new                  │
       │    sec/op    │    sec/op     vs base                │
Top-16   4.318m ± 38%   1.984m ± 23%  -54.05% (p=0.000 n=10)

       │      old      │                 new                  │
       │     B/op      │     B/op      vs base                │
Top-16   149.16Ki ± 1%   72.04Ki ± 0%  -51.70% (p=0.000 n=10)

       │     old     │                 new                 │
       │  allocs/op  │  allocs/op   vs base                │
Top-16   9.407k ± 0%   3.005k ± 0%  -68.06% (p=0.000 n=10)`, 'text'),
    "- The centre value is the **median** of the runs; `± 38%` is a confidence interval, the spread you should expect.\n- `p=0.000` is from a Mann-Whitney U test: the chance of seeing a difference this large if nothing changed. benchstat prints `~` instead of a percentage when p is above 0.05.\n- Allocations are deterministic (`± 0%`), which makes `allocs/op` the most trustworthy number on a noisy machine.",
    "### The A/A test",
    "Then the **same** new code was benchmarked again, ten more runs, while other jobs on the machine changed their load. Recorded:",
    fence(`       │       a       │                  b                   │
       │    sec/op     │    sec/op     vs base                │
Top-16   1984.2µ ± 23%   421.8µ ± 78%  -78.74% (p=0.000 n=10)

       │      a      │                b                │
       │  allocs/op  │  allocs/op   vs base            │
Top-16   3.005k ± 0%   3.005k ± 0%  ~ (p=1.000 n=10) ¹
¹ all samples are equal`, 'text'),
    "A \"statistically significant\" 79% speedup from changing nothing. The test assumes the two sets of runs come from a stable environment; here the load average was over 100 on 16 cores. The statistics were fine; the experiment was not. `± 23%` and `± 78%` were the warning: intervals that wide mean the machine is too noisy for time measurements.",
    "### Reducing noise",
    "- Benchmark on an idle machine: no browser builds, no other benchmarks, laptop on power.\n- Interleave old and new runs (old, new, old, new) so drifting load affects both equally; benchstat accepts files built up with `>>`.\n- Use enough `-count` (10+) and `-benchtime` that each run lasts long enough.\n- Trust allocation counts when wall time is noisy, and re-run when intervals exceed a few percent.",
  ),
  deepDive: md(
    "### What to change first",
    "1. **Algorithm and data structure**: O(n²) to O(n) beats every micro-optimization; the exercise below shows a 30× win from a map.\n2. **Avoid repeated work**: compile once, cache, hoist out of loops (the regexp fix).\n3. **Allocations**: preallocate, reuse buffers, avoid `fmt` in hot paths, use `strings.Builder` (memory-profiling lesson).\n4. **Contention**: shrink critical sections, shard locks (trace lesson).\n5. Only then: bounds-check elimination, inlining hints, PGO (next lesson).",
    "### When to stop",
    "Set a target before starting (\"p99 under 50 ms\", \"handles 10k req/s per core\"). When you meet it, stop: further gains cost readability and maintenance. Keep the benchmark in the repo so a later change that regresses it is noticed.",
    "### Benchmarking pitfalls",
    "- Measuring a different input size than production sees (caches, branch predictors and algorithmic crossovers all change with size).\n- Allocating fresh inputs inside the loop and measuring the setup instead of the function.\n- Comparing results across machines or Go versions without saying so.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"
	"testing"
)

var text = strings.Repeat("The quick brown fox jumps over the lazy dog. A dog, a fox; THE END! ", 20)

var nonLetters = regexp.MustCompile(\`[^a-z]+\`)

func cleanRegexp(w string) string {
	return nonLetters.ReplaceAllString(strings.ToLower(w), "")
}

func cleanBytes(w string) string {
	var b strings.Builder
	b.Grow(len(w))
	for i := 0; i < len(w); i++ {
		switch c := w[i]; {
		case c >= 'a' && c <= 'z':
			b.WriteByte(c)
		case c >= 'A' && c <= 'Z':
			b.WriteByte(c + 'a' - 'A')
		}
	}
	return b.String()
}

func count(text string, clean func(string) string) map[string]int {
	counts := map[string]int{}
	for _, w := range strings.Fields(text) {
		if c := clean(w); c != "" {
			counts[c]++
		}
	}
	return counts
}

func main() {
	// 1. Same behavior first: an optimization that changes results is a bug.
	a, b := count(text, cleanRegexp), count(text, cleanBytes)
	fmt.Println("words:", slices.Sorted(maps.Keys(a)))
	fmt.Println("equal:", fmt.Sprint(a) == fmt.Sprint(b))

	// 2. Then measure. Allocations are deterministic; ns/op is not.
	for _, c := range []struct {
		name  string
		clean func(string) string
	}{{"regexp", cleanRegexp}, {"bytes", cleanBytes}} {
		r := testing.Benchmark(func(b *testing.B) {
			for b.Loop() {
				count(text, c.clean)
			}
		})
		fmt.Printf("%-6s %d allocs/op\\n", c.name, r.AllocsPerOp())
	}
}`,
    expectedOutput: `words: [a brown dog end fox jumps lazy over quick the]
equal: true
regexp 946 allocs/op
bytes  306 allocs/op`,
  },
  walkthrough: [
    { lines: [14, 18], text: "The baseline: a precompiled regexp. Correct, but each call allocates a lowercased copy and regexp bookkeeping." },
    { lines: [20, 32], text: "The candidate: one pass over the bytes, writing lowercase letters into a pre-sized `strings.Builder`. It handles ASCII only, the same as the `[^a-z]+` pattern after `ToLower` for this input." },
    { lines: [45, 48], text: "Step one of any optimization: prove the new version gives the same results. `fmt.Sprint` prints maps with sorted keys, so comparing the strings compares the maps." },
    { lines: [50, 61], text: "`testing.Benchmark` runs a benchmark function from ordinary code. The program prints `AllocsPerOp` (deterministic) and not `NsPerOp` (different on every run and machine). The candidate cuts allocations by about two thirds." },
  ],
  mistakes: [
    {
      title: 'Letting the compiler delete the benchmarked work',
      wrong: `func BenchmarkHash(b *testing.B) {
	for i := 0; i < b.N; i++ {
		hash(data) // result unused, may be optimized away if inlined
	}
}`,
      right: `func BenchmarkHash(b *testing.B) {
	for b.Loop() {
		hash(data) // b.Loop keeps the call's results alive
	}
}`,
      explanation: "If `hash` is inlined and its result unused, the compiler may remove the computation and the benchmark measures an empty loop (suspiciously fast results like 0.3 ns/op). `b.Loop` prevents this for calls written inside the loop body.",
    },
    {
      title: 'Timing the setup',
      wrong: `func BenchmarkParse(b *testing.B) {
	for i := 0; i < b.N; i++ {
		input := generateInput(10_000) // timed!
		Parse(input)
	}
}`,
      right: `func BenchmarkParse(b *testing.B) {
	input := generateInput(10_000)
	for b.Loop() {
		Parse(input)
	}
}`,
      explanation: "Building the input inside the loop measures `generateInput` too. Do setup before the loop; `b.Loop` resets the timer on its first call.",
    },
    {
      title: 'One run each, eyeballed',
      wrong: `go test -bench=. > old.txt   # 4.1 ms/op
# change
go test -bench=. > new.txt   # 3.6 ms/op: "12% faster!"`,
      right: `go test -bench=. -count=10 > old.txt
go test -bench=. -count=10 > new.txt
benchstat old.txt new.txt`,
      explanation: "Single runs vary by far more than 12% on a typical machine, as the recorded A/A test shows. Use repeated runs, benchstat's intervals and p-values, and a quiet machine.",
    },
  ],
  bestPractices: [
    "Write a benchmark for the real operation and input size before changing anything.",
    "Change one thing at a time and verify results stay identical.",
    "Compare with `-count=10` and benchstat; distrust wide ± intervals and run an A/A test when in doubt.",
    "Fix algorithms and repeated work first, allocations second, micro-details last.",
    "Set a target, stop when you reach it, and keep the benchmark to catch regressions.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'benchstat prints `Top-16   4.32m ± 2%   4.29m ± 3%   ~ (p=0.481 n=10)`. What should you conclude?',
      options: [
        'The change made it 0.7% faster',
        'No statistically detectable difference; the change didn\'t measurably help',
        'The benchmark is broken',
        'You need to run with -count=1',
      ],
      answer: 1,
      explanation: "`~` means p > 0.05: the difference is within what noise alone produces. Don't claim an improvement.",
    },
    {
      kind: 'mcq',
      prompt: 'Your old/new comparison shows `-35% ± 60%`. What is the best next step?',
      options: [
        'Ship it: 35% is a big win',
        'Reduce noise (quiet machine, interleaved runs, more -count) and measure again',
        'Switch to -count=1 to get a single clean number',
        'Report the allocs/op change as a time improvement',
      ],
      answer: 1,
      explanation: "Intervals that wide mean the environment dominates. A same-code A/A comparison on that machine could show a similar \"win\".",
    },
    {
      kind: 'findbug',
      prompt: 'This benchmark reports 0.25 ns/op for a function that does real work. Click the line responsible.',
      code: `func BenchmarkChecksum(b *testing.B) {
	data := make([]byte, 4096)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		checksum(data)
	}
}`,
      bugLines: [5],
      explanation: "The result of `checksum` is discarded. If the compiler inlines it and finds no side effects, it can remove the call entirely. Use `for b.Loop()` (which keeps results alive) or assign the result to a package-level sink.",
    },
    {
      kind: 'mcq',
      prompt: 'Which change usually gives the largest win?',
      options: [
        'Replacing a range loop with an index loop',
        'Replacing an O(n²) lookup with a map lookup',
        'Adding //go:noinline to small functions',
        'Using int32 instead of int',
      ],
      answer: 1,
      explanation: "Algorithmic improvements change how cost grows with input size and dwarf constant-factor tweaks.",
    },
  ],
  exercises: [
    {
      id: 'l6-optimization-workflow-ex1',
      title: 'Algorithm first: deduplicate in linear time',
      kind: 'challenge',
      difficulty: 'easy',
      prompt: md(
        "`Unique` returns the distinct strings of `xs` in first-seen order. A CPU profile of the import job shows 95% of time in `slices.Contains` inside it: for each element it scans everything seen so far, which is O(n²).",
        "Rewrite it so the result is identical but the time is linear. The test checks order and duplicates, and requires 60,000 strings (30,000 distinct) to finish in under 500 ms; the current version takes seconds.",
      ),
      starter: exStarter,
      solution: exSolution,
      hints: [
        "What data structure answers \"have I seen x?\" in constant time?",
        "Keep a `map[string]struct{}` of seen values next to the output slice, which preserves order.",
        "Preallocating both (`make(map[string]struct{}, len(xs))`, `make([]string, 0, len(xs))`) avoids rehashing and regrowth.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"strconv"
	"testing"
	"time"
)

func TestUnique(t *testing.T) {
	got := Unique([]string{"b", "a", "b", "c", "a"})
	if want := []string{"b", "a", "c"}; !slices.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	if got := Unique(nil); len(got) != 0 {
		t.Fatalf("Unique(nil) = %v, want empty", got)
	}
}

func TestUniqueLarge(t *testing.T) {
	xs := make([]string, 0, 60000)
	for i := range 30000 {
		xs = append(xs, "user-"+strconv.Itoa(i*7919%30000))
	}
	xs = append(xs, xs...) // every value twice
	start := time.Now()
	got := Unique(xs)
	elapsed := time.Since(start)
	if len(got) != 30000 || !slices.Equal(got, xs[:30000]) {
		t.Fatalf("wrong result: len %d, want the first 30000 values in order", len(got))
	}
	if elapsed > 500*time.Millisecond {
		t.Fatalf("Unique of 60000 strings took %v, budget 500ms", elapsed)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: same results, and the large input finishes well under 500 ms.',
    },
  ],
  summary: [
    'Loop: benchmark, profile, change one thing, verify results, re-measure, compare.',
    'Use for b.Loop() (Go 1.24+): setup outside is untimed and results stay alive.',
    'Run -count=10 and compare with benchstat; read the ± interval and p-value, not single numbers.',
    'Noise can fake significance; an A/A test and allocs/op keep you honest.',
    'Algorithmic and repeated-work fixes come first; set a target and stop when you hit it.',
  ],
  furtherReading: [
    { title: 'Package testing: Benchmarks and B.Loop', url: 'https://pkg.go.dev/testing#hdr-Benchmarks', kind: 'package' },
    { title: 'Go blog: More predictable benchmarking with testing.B.Loop', url: 'https://go.dev/blog/testing-b-loop', kind: 'blog' },
    { title: 'benchstat', url: 'https://pkg.go.dev/golang.org/x/perf/cmd/benchstat', kind: 'package' },
    { title: 'Go Diagnostics', url: 'https://go.dev/doc/diagnostics', kind: 'official' },
  ],
  thinking: {
    model: 'Optimization is an experiment, not a hunch. State what you expect, change one thing, measure enough times to beat the noise, and keep the change only if the numbers say so.',
    questions: [
      'What is the goal, in a number (latency percentile, throughput, allocations), and how far am I from it?',
      'Does the benchmark measure the real work, or could the compiler have removed it, or is setup inside the timed loop?',
      'Is the difference I see bigger than the run-to-run noise?',
      'Is there an algorithmic or allocation win before any micro-tuning?',
    ],
    approach: [
      'Write a benchmark that uses b.Loop and realistic inputs, and record a baseline with -count=10 or more.',
      'Profile the benchmark to find the hot spot.',
      'Make one change, run the benchmark the same number of times, and compare with benchstat.',
      'Keep the change if the difference is significant and worthwhile; otherwise revert it and try the next idea.',
    ],
    rulesOfThumb: [
      'Algorithm first, allocations second, micro-tuning last.',
      'If benchstat cannot tell the runs apart, the change did nothing you can claim.',
      'Run benchmarks on a quiet machine with the same settings; laptops on battery and noisy CI runners lie.',
      'A faster benchmark that makes the code much harder to read needs a production reason.',
    ],
    misconceptions: [
      { myth: 'One run before and one after is enough to see the difference.', reality: 'Single runs vary by several percent from noise alone; repeat runs and a statistical comparison are needed.' },
    ],
    models: ['measure-before-optimizing', 'change-one-thing', 'predict-then-check'],
  },
}
