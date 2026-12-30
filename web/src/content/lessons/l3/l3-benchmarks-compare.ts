import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3d.ts'

export const lesson: Lesson = {
  id: 'l3-benchmarks-compare',
  moduleId: 'l3-m25-benchmarks',
  title: 'Comparing benchmark results',
  minutes: 10,
  objectives: [
    'Explain why one benchmark run is not evidence, and where the noise comes from',
    'Collect repeated samples with `-count` and compare them with `benchstat`',
    'Read benchstat output: median, `±` confidence interval, p-value, `~` and geomean',
    'Benchmark several input sizes with `b.Run` sub-benchmarks',
  ],
  skills: ['testing', 'performance'],
  intro: md(
    "A benchmark prints a number like `24938 ns/op` with five significant digits, which makes it look precise. It isn't. The same code on the same machine can measure twice as fast or ten times slower a minute later, depending on what else the machine is doing, CPU frequency scaling, thermal limits and cache state.",
    "So \"is the new version faster?\" is a statistics question. The Go workflow is: run each version several times with `-count`, save the output to a file, and let [`benchstat`](https://pkg.go.dev/golang.org/x/perf/cmd/benchstat) compare the two samples. It reports the median of each, how much the samples vary, and whether the difference is likely to be real or noise.",
  ),
  analogy: md(
    "Weighing yourself once after lunch and once before breakfast doesn't tell you whether the diet works. You weigh yourself every morning for two weeks, before and after the change, and compare the typical values, knowing day-to-day swings exist. `-count=10` is the two weeks of mornings; benchstat is the friend who says \"down 2 kg, and that's well outside your normal wobble\" or \"same as before, it's just water\".",
  ),
  internals: md(
    "### Where benchmark noise comes from",
    "- **Other work on the machine:** browsers, builds, other tests. Everything in this lesson was recorded on a 16-thread laptop shared with dozens of build jobs (load average 30–70), which is close to the worst case.\n- **Frequency scaling and thermal throttling:** a laptop on battery, or one that has been busy for a minute, runs slower.\n- **Memory layout and the garbage collector:** a GC cycle landing in one sample but not another; allocation-heavy code is noisier.\n- **Ordering:** running all `old` samples and then all `new` samples means any drift (the machine heating up) looks like a code change.",
    "`B/op` and `allocs/op` are deterministic for a given binary, so they rarely need statistics. `ns/op` always does.",
    "### What benchstat computes",
    "benchstat (module `golang.org/x/perf`, not part of the standard toolchain) uses non-parametric statistics: the **median** of each set of samples, a **95% confidence interval** for that median (printed as `± x%`), and the **Mann–Whitney U-test** for A/B comparisons. If the p-value is below 0.05 (`-alpha`) it prints the percentage change; otherwise it prints `~`, meaning the difference is consistent with noise. With several benchmarks it also prints a **geomean** row, the geometric mean across benchmarks.",
    "benchstat needs enough samples to say anything. With three samples per side (recorded), even a 4x difference is reported as noise:",
    fence(`Render-16   24.820µ ± ∞ ¹   6.313µ ± ∞ ¹  ~ (p=0.100 n=3) ²
¹ need >= 6 samples for confidence interval at level 0.95
² need >= 4 samples to detect a difference at alpha level 0.05`, 'text'),
    "`-count=10` gives `n=10` per side, comfortably above both limits.",
    "### Sub-benchmarks",
    "`b.Run(name, func(b *testing.B) {...})` inside a benchmark creates a sub-benchmark named `Parent/name`. Each one is measured separately, can be selected with `-bench 'Parent/n=100'`, and gets its own row in benchstat. The parent function runs once and is not measured itself.",
  ),
  deepDive: md(
    "### Reading the noisy run honestly",
    "In the recorded comparison below, the old version shows `± 72%`. That interval is a warning: the median is probably within that range, and the machine was busy. The p-value still says the change is real, and the allocation tables (`± 0%`) explain it. But do **not** quote \"76% faster\": rerun on an idle machine before publishing a number.",
    "### Tips for less noise",
    "- Use an idle machine, plugged in; close browsers.\n- Interleave runs (`old`, `new`, `old`, `new`...) if drift is a concern, then concatenate the files per version.\n- Increase `-count` rather than `-benchtime`: many short samples show the variation; one long sample hides it.\n- Compare the same benchmark names on the same machine and Go version; benchstat matches rows by name.\n- `-cpu=1,4,16` runs every benchmark at several `GOMAXPROCS` values when parallelism is the question.",
    "### Installing benchstat",
    fence(`go install golang.org/x/perf/cmd/benchstat@latest`, 'text'),
  ),
  example: {
    runnable: false,
    notRunnableReason: 'This is a _test.go file run with `go test -bench`, which the playground does not run, and benchstat is a separate tool. All output shown was recorded with Go 1.27.5 and benchstat from golang.org/x/perf on one (busy) machine.',
    filename: 'sizes_test.go',
    code: `package main

import (
	"fmt"
	"testing"
)

func BenchmarkRenderSizes(b *testing.B) {
	for _, n := range []int{10, 100, 1000} {
		b.Run(fmt.Sprintf("n=%d", n), func(b *testing.B) {
			items := makeItems(n)
			b.ReportAllocs()
			for b.Loop() {
				Render(items)
			}
		})
	}
}`,
  },
  walkthrough: [
    { lines: [8, 10], text: "The parent benchmark loops over input sizes and creates one sub-benchmark per size with `b.Run`. Names like `n=100` follow benchstat's `key=value` convention, so the tool can later group or split columns by `n`." },
    { lines: [11, 15], text: md(
      "Each sub-benchmark builds its own input (untimed) and measures `Render` with `b.Loop`, exactly like a top-level benchmark. **Recorded output:**",
      fence(`$ go test -run '^$' -bench RenderSizes
BenchmarkRenderSizes/n=10-16      	  778772	      1524 ns/op	     432 B/op	      15 allocs/op
BenchmarkRenderSizes/n=100-16     	   43153	     23442 ns/op	    4947 B/op	     109 allocs/op
BenchmarkRenderSizes/n=1000-16    	    7090	    327905 ns/op	   85010 B/op	    1761 allocs/op`, 'text'),
      "Allocations grow faster than `n` (`strings.Builder` regrows its buffer). A few minutes earlier, under heavier load, the same command measured `n=10` at **29221** ns/op, 19 times slower. That is why one run proves nothing.",
    ) },
    { lines: [1, 17], text: md(
      "To compare two versions of `Render` (before: `fmt.Fprintf`; after: `WriteString` plus `strconv.Itoa`), run the benchmark ten times on each version:",
      fence(`$ go test -run '^$' -bench '^BenchmarkRender$' -count 10 > old.txt
# ...change Render...
$ go test -run '^$' -bench '^BenchmarkRender$' -count 10 > new.txt
$ benchstat old.txt new.txt
          │    old.txt    │               new.txt                │
          │    sec/op     │    sec/op     vs base                │
Render-16   27.570µ ± 72%   6.626µ ± 36%  -75.97% (p=0.000 n=10)

          │   old.txt    │               new.txt                │
          │     B/op     │     B/op      vs base                │
Render-16   4.831Ki ± 0%   3.242Ki ± 0%  -32.89% (p=0.000 n=10)

          │   old.txt    │              new.txt               │
          │  allocs/op   │ allocs/op   vs base                │
Render-16   109.000 ± 0%   9.000 ± 0%  -91.74% (p=0.000 n=10)`, 'text'),
      "(Recorded; the goos/cpu header lines are omitted.) Each cell is a median with its confidence interval. `p=0.000` means the difference is very unlikely to be chance. Allocations fell from 109 to 9 per call, which explains the speed-up; the `± 72%` says the exact percentage is not trustworthy on this machine.",
    ) },
  ],
  mistakes: [
    {
      title: 'Comparing two single runs',
      wrong: `$ go test -bench Render        # before: 24938 ns/op
$ go test -bench Render        # after:  21005 ns/op  → "16% faster!"`,
      right: `$ go test -run '^$' -bench Render -count 10 > old.txt
$ go test -run '^$' -bench Render -count 10 > new.txt
$ benchstat old.txt new.txt`,
      explanation: "Both numbers above came from the same, **unchanged** code (recorded); across ten runs it ranged from 17603 to 52888 ns/op. A single pair of numbers can't separate the change from the noise; repeated samples and a significance test can.",
    },
    {
      title: 'Treating "~" as "a bit faster"',
      wrong: `Render-16   36.42µ ± 17%   32.00µ ± 69%  ~ (p=0.631 n=10)
// "12% faster"`,
      right: `// "no detectable difference at this noise level"`,
      explanation: "This was benchstat comparing **the same code** against itself (recorded). The medians differ by 12%, but `~` with `p=0.631` means the difference is fully explained by noise. Reduce noise or collect more samples if you need to detect small changes.",
    },
    {
      title: 'Giving every sub-benchmark the same name',
      wrong: `for _, n := range []int{10, 100, 1000} {
	b.Run("render", func(b *testing.B) { /* ... */ })
}`,
      right: `for _, n := range []int{10, 100, 1000} {
	b.Run(fmt.Sprintf("n=%d", n), func(b *testing.B) { /* ... */ })
}`,
      explanation: "Duplicate names are made unique with a counter (`render`, `render#01`, `render#02`), so the output no longer says which size is which, and reordering the sizes silently changes what benchstat compares.",
    },
  ],
  bestPractices: [
    "Never claim a speed-up from one run: use `-count` (10 is a good default) and `benchstat old.txt new.txt`.",
    "Benchmark on an idle, plugged-in machine, and compare only runs from the same machine and Go version.",
    "Read the `±` column before the percentage: a wide interval means rerun, not celebrate.",
    "Use `b.Run` sub-benchmarks with `key=value` names to cover several input sizes or variants.",
    "Look at `allocs/op` first: it is deterministic and is often the reason the time changed.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'benchstat prints `Encode-8   3.066µ ± 0%   3.070µ ± 2%   ~ (p=0.446 n=10)`. What does it mean?',
      options: [
        'The new version is 0.13% slower',
        'The difference is not statistically significant; it is consistent with noise',
        'benchstat needs more than 10 samples to run',
        'The benchmark failed in the new version',
      ],
      answer: 1,
      explanation: "`~` replaces the percentage when the p-value is above the significance level (0.05 by default). It says nothing changed *detectably*, not that the code is slower or faster.",
    },
    {
      kind: 'mcq',
      prompt: 'Why use `-count=10` instead of a single `-benchtime=10s` run?',
      options: [
        'It runs faster',
        'Ten separate samples let benchstat estimate the variation and test significance; one long run gives one number',
        '`-benchtime` is ignored when benchstat is used',
        'The testing package averages the ten runs into one line',
      ],
      answer: 1,
      explanation: "`-count` prints one result line per run. benchstat needs several samples per version to compute a median, a confidence interval and a p-value.",
    },
    {
      kind: 'findbug',
      prompt: 'This benchmark is meant to compare input sizes, but its output is hard to use. Click the line to fix.',
      code: `func BenchmarkSort(b *testing.B) {
	for _, n := range []int{100, 10_000} {
		b.Run("sort", func(b *testing.B) {
			data := randomInts(n)
			for b.Loop() {
				s := slices.Clone(data)
				slices.Sort(s)
			}
		})
	}
}`,
      bugLines: [3],
      explanation: "Both sub-benchmarks are called `sort`, so they appear as `BenchmarkSort/sort` and `BenchmarkSort/sort#01`. Name them by size, e.g. `fmt.Sprintf(\"n=%d\", n)`. (Cloning inside the loop is fine here: sorting in place would otherwise sort already-sorted data after the first iteration.)",
    },
    {
      kind: 'mcq',
      prompt: 'The recorded old.txt shows `27.570µ ± 72%`. What is the most sensible reaction?',
      options: [
        'Report the exact percentage change; p=0.000 makes it precise',
        'The change is probably real, but the magnitude is unreliable: rerun on a quieter machine before quoting a number',
        'Ignore the result entirely; ± over 10% means the benchmark is broken',
        'Switch to the mean instead of the median',
      ],
      answer: 1,
      explanation: "The p-value answers \"is there a difference?\", the interval answers \"how big?\". A 72% interval means the median itself is uncertain. The deterministic allocation drop (109 → 9) supports a real improvement.",
    },
  ],
  exercises: [
    {
      id: 'l3-benchmarks-compare-ex1',
      title: 'Sub-benchmarks per input size',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "`benchSizes` should measure `render` at three input sizes: **10, 100 and 1000** items. For each size, create a sub-benchmark with `b.Run` named `n=<size>` (e.g. `n=100`), build the input with `makeItems(size)` inside the sub-benchmark before its loop, and call `render` once per `b.Loop` iteration.",
        "The grader runs `benchSizes` through `testing.Benchmark` with `-benchtime=20x` and counts the calls per input size: each size must see exactly 20 calls. (The names aren't graded, but they are what benchstat and `-bench` patterns match on.)",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
	"testing"
)

type Item struct {
	Name  string
	Price int
}

func makeItems(n int) []Item {
	items := make([]Item, n)
	for i := range items {
		items[i] = Item{Name: fmt.Sprintf("item-%d", i), Price: i}
	}
	return items
}

func Render(items []Item) string {
	var sb strings.Builder
	for _, it := range items {
		fmt.Fprintf(&sb, "%s: %d\\n", it.Name, it.Price)
	}
	return sb.String()
}

// benchSizes measures render at 10, 100 and 1000 items, one sub-benchmark per size.
func benchSizes(b *testing.B, render func([]Item) string) {
	// TODO: one b.Run per size, named "n=10", "n=100", "n=1000"
	items := makeItems(100)
	for b.Loop() {
		render(items)
	}
}

func main() {
	fmt.Print(Render(makeItems(2)))
}`,
      solution: `package main

import (
	"fmt"
	"strings"
	"testing"
)

type Item struct {
	Name  string
	Price int
}

func makeItems(n int) []Item {
	items := make([]Item, n)
	for i := range items {
		items[i] = Item{Name: fmt.Sprintf("item-%d", i), Price: i}
	}
	return items
}

func Render(items []Item) string {
	var sb strings.Builder
	for _, it := range items {
		fmt.Fprintf(&sb, "%s: %d\\n", it.Name, it.Price)
	}
	return sb.String()
}

// benchSizes measures render at 10, 100 and 1000 items, one sub-benchmark per size.
func benchSizes(b *testing.B, render func([]Item) string) {
	for _, n := range []int{10, 100, 1000} {
		b.Run(fmt.Sprintf("n=%d", n), func(b *testing.B) {
			items := makeItems(n)
			b.ReportAllocs()
			for b.Loop() {
				render(items)
			}
		})
	}
}

func main() {
	fmt.Print(Render(makeItems(2)))
}`,
      hints: [
        "Loop over `[]int{10, 100, 1000}` and call `b.Run(name, func(b *testing.B) { ... })` for each.",
        "Build the name with `fmt.Sprintf(\"n=%d\", n)`. Since Go 1.22 each loop iteration has its own `n`, so the closure is safe.",
        "Inside the sub-benchmark: `items := makeItems(n)`, then `for b.Loop() { render(items) }`. Use the inner `b`, not the parent's.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"flag"
	"testing"
)

func TestBenchSizes(t *testing.T) {
	if err := flag.Set("test.benchtime", "20x"); err != nil {
		t.Fatal(err)
	}
	calls := map[int]int{}
	render := func(items []Item) string {
		calls[len(items)]++
		return Render(items)
	}
	testing.Benchmark(func(b *testing.B) { benchSizes(b, render) })
	for _, n := range []int{10, 100, 1000} {
		if calls[n] != 20 {
			t.Errorf("render called %d times with %d items, want 20 (one sub-benchmark per size, b.Loop inside)", calls[n], n)
		}
	}
	if len(calls) != 3 {
		t.Errorf("render saw input sizes %v, want only 10, 100 and 1000", calls)
	}
}`,
      },
      expectedOutputDescription: '`TestBenchSizes` passes: each of the three sizes is measured with exactly 20 iterations.',
    },
  ],
  summary: [
    'One benchmark run is not evidence: ns/op on a real machine can vary by 2x or more between runs.',
    'Collect samples with `-count 10`, save them, and compare versions with `benchstat old.txt new.txt`.',
    'benchstat shows medians with a 95% confidence interval; a percentage means significant (p < 0.05), `~` means noise.',
    'A wide `±` means the magnitude is unreliable even when p is small; allocation counts are deterministic and explain much.',
    '`b.Run` sub-benchmarks with `key=value` names measure several input sizes in one benchmark.',
  ],
  furtherReading: [
    { title: 'benchstat command documentation', url: 'https://pkg.go.dev/golang.org/x/perf/cmd/benchstat', kind: 'package' },
    { title: 'testing package: Subtests and Sub-benchmarks', url: 'https://pkg.go.dev/testing#hdr-Subtests_and_Sub_benchmarks', kind: 'package' },
    { title: 'go command: Testing flags (-count, -cpu, -benchtime)', url: 'https://pkg.go.dev/cmd/go#hdr-Testing_flags', kind: 'official' },
  ],
  glossary: ['benchmark', 'subtest', 'benchstat', 'go-test', 'allocation'],
  thinking: {
    model:
      'A benchmark result is a **sample**, not a number: run it again and it moves. Comparing versions is a small statistics problem: collect enough samples of each, then ask whether the difference is bigger than the noise. benchstat does that arithmetic so you do not fool yourself.',
    questions: [
      'How many samples do I have for each version, and were they taken under the same conditions?',
      'Is the difference larger than the confidence interval, or does benchstat print `~`?',
      'Does the allocation count explain the time difference?',
      'Does the change hold across input sizes, or only for one?',
      'Is the improvement large enough to justify the extra code complexity?',
    ],
    approach: [
      'Run the old code with `-count 10` (or more) and save the output to a file.',
      'Apply exactly one change and run the same command into a second file.',
      'Compare with `benchstat old.txt new.txt` and read the delta, the `±` and the p-value.',
      'Use `b.Run` sub-benchmarks with `n=` style names to see how the gap scales with input size.',
      'Decide with the whole picture: speed, allocations, readability, and whether the code is hot.',
    ],
    rulesOfThumb: [
      'A `~` means "no detectable difference"; it is not "slightly faster".',
      'A wide `±` (say more than 5%) means the environment is noisy; fix that before trusting any delta.',
      'Interleave or alternate runs of old and new when the machine heats up or other load varies.',
    ],
    misconceptions: [
      {
        myth: 'A 3% drop in ns/op is a 3% speed-up.',
        reality: 'If the confidence interval is ±5%, the change is within noise. Only a significant delta with a tight interval is evidence.',
      },
    ],
    models: ['measure-before-optimizing', 'change-one-thing', 'tails-not-averages'],
  },
}
