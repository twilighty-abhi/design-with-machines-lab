import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3d.ts'

export const lesson: Lesson = {
  id: 'l3-benchmarks',
  moduleId: 'l3-m25-benchmarks',
  title: 'Writing benchmarks with b.Loop',
  minutes: 14,
  objectives: [
    'Write a benchmark function with `testing.B` and the `b.Loop` loop (Go 1.24)',
    'Keep setup out of the measurement and explain why `b.Loop` runs the function only once',
    'Run benchmarks with `go test -bench`, `-benchmem`, `-benchtime` and `-run \'^$\'`',
    'Read `ns/op`, `B/op` and `allocs/op` and know which of them you can trust',
    'Recognise the older `b.N` style and its pitfalls: timed setup and dead-code elimination',
  ],
  skills: ['testing', 'performance'],
  intro: md(
    "A **benchmark** is a function in a `_test.go` file named `BenchmarkXxx` that takes a `*testing.B`. `go test` skips benchmarks unless you pass `-bench <regexp>`. When it runs one, the `testing` package repeats your code enough times to measure it reliably (about one second by default) and reports the average cost of one iteration.",
    "Since Go 1.24 the idiomatic shape is a `for b.Loop() { ... }` loop. Everything before the loop is setup and is not timed; everything inside the loop is the code being measured. Before Go 1.24 benchmarks looped `for i := 0; i < b.N; i++`, and you will still see that style in most existing code.",
    "Benchmarks answer one question: *how much does this cost?* Time per operation, bytes allocated and number of allocations. They are how you check that an \"optimisation\" actually helps before you make the code harder to read.",
  ),
  analogy: md(
    "Timing a single sprint with a hand stopwatch is mostly measuring your thumb. Coaches time many laps and divide. A benchmark does the same: it runs the code for many laps and divides the total time by the lap count. Setup is the warm-up: it happens before the stopwatch starts. `b.Loop` is a coach who starts the stopwatch when the first lap begins and stops it after the last one, so you can't forget.",
  ),
  internals: md(
    "### What the testing package documents (the API contract)",
    "Benchmarks are not part of the language spec; their behaviour is defined by the [`testing` package documentation](https://pkg.go.dev/testing#hdr-Benchmarks).",
    "- `go test -bench=.` runs every benchmark whose name matches the regexp, **after** the ordinary tests. Add `-run '^$'` to skip the tests.\n- The default target is `-benchtime=1s`. `-benchtime=100x` runs exactly 100 iterations instead.\n- `b.Loop()` resets the timer the first time it is called and stops it when it returns false, so setup before the loop and cleanup after it are not measured.\n- With `b.Loop`, the benchmark **function** runs once per measurement; the loop itself ramps the iteration count up. After the loop ends, `b.N` holds the number of iterations that ran.\n- In a `b.N`-style benchmark the testing package calls your function several times with growing `b.N` (1, then a prediction, and so on), and the setup runs every time.\n- `b.ReportAllocs()` (or the `-benchmem` flag for all benchmarks) adds `B/op` and `allocs/op` columns.\n- The `-16` suffix on a benchmark name is the `GOMAXPROCS` value it ran with (`-cpu=1,4` runs it at several values; the suffix is omitted when it is 1).",
    "### gc implementation details",
    "- **Ramp-up:** for a time target, the package runs a few iterations, then predicts how many fit into the target, overshooting by 20% and growing at most 100x per round (`predictN` in `testing/benchmark.go`). The reported iteration count is the last round's.\n- **Keeping results alive:** inside a loop written exactly as `for b.Loop() { ... }`, the compiler keeps the arguments and results of calls alive (it wraps them with a `runtime.KeepAlive` intrinsic), so it can't delete the work you are measuring. A `b.N` loop gets no such protection.\n- **Allocation columns** come from `runtime.ReadMemStats` before and after the timed region: the change in `Mallocs` and `TotalAlloc`, divided by the iteration count. They are averages, so `0.5 allocs/op` is possible.\n- Inside a `b.Loop` loop, `b.N` is 0 until the loop ends. Code that mixes the two styles silently measures nothing.",
  ),
  deepDive: md(
    "### The b.N style you will meet in older code",
    fence(`func BenchmarkRenderOld(b *testing.B) {
	items := makeItems(100)
	b.ResetTimer() // don't count the setup above
	for i := 0; i < b.N; i++ {
		sink = Render(items) // store the result so the compiler can't drop the call
	}
}`),
    "This needs two manual steps that `b.Loop` does for you: `b.ResetTimer()` after setup, and a package-level `sink` variable so the compiler can't prove the result is unused. It also runs `makeItems` once per ramp-up round. Don't mix the styles: use `b.Loop` for new code.",
    "### Benchmarks without go test",
    "`testing.Benchmark(func(b *testing.B) { ... })` runs a benchmark from ordinary code and returns a `testing.BenchmarkResult` (`N`, `T`, `NsPerOp()`, `AllocsPerOp()`...). `testing.AllocsPerRun(runs, f)` returns the average number of allocations per call of `f` and is handy in plain tests that assert \"this does not allocate\".",
    "### Where to go next",
    "A benchmark tells you *how much*, not *why*. `go test -bench=Render -cpuprofile=cpu.out` and `go tool pprof cpu.out` show where the time goes; Level 6 covers profiling. The next lesson covers comparing runs with `benchstat`.",
  ),
  example: {
    runnable: false,
    notRunnableReason: 'This is a _test.go file: benchmarks run under `go test -bench`, which the playground does not run, and timings depend on the machine. The output below was recorded with Go 1.27.5 on one machine.',
    filename: 'render_test.go',
    code: `package main

import "testing"

func BenchmarkRender(b *testing.B) {
	items := makeItems(100) // setup: runs once, not timed
	b.ReportAllocs()
	for b.Loop() {
		Render(items)
	}
}

func BenchmarkRenderConcat(b *testing.B) {
	items := makeItems(100)
	b.ReportAllocs()
	for b.Loop() {
		RenderConcat(items)
	}
}`,
  },
  walkthrough: [
    { lines: [1, 3], text: md(
      "The benchmarks live in `render_test.go` next to the code they measure. In `main.go`, `makeItems(n)` builds `n` items and two functions render them as lines of `name: price`:",
      fence(`func Render(items []Item) string {
	var sb strings.Builder
	for _, it := range items {
		fmt.Fprintf(&sb, "%s: %d\\n", it.Name, it.Price)
	}
	return sb.String()
}

func RenderConcat(items []Item) string {
	s := ""
	for _, it := range items {
		s += fmt.Sprintf("%s: %d\\n", it.Name, it.Price)
	}
	return s
}`),
    ) },
    { lines: [5, 7], text: "The name starts with `Benchmark` and the only parameter is `*testing.B`. Building 100 items happens before the loop, so it is not timed. `b.ReportAllocs()` asks for the memory columns for this benchmark even without `-benchmem`." },
    { lines: [8, 10], text: "`for b.Loop()` is the measured region. The package decides how many iterations to run; you never touch the count. The call's result is unused, but `b.Loop` keeps it alive, so the compiler can't optimise the call away." },
    { lines: [13, 19], text: md(
      "The same benchmark for the `+=` version. Running both (`-run '^$'` skips the ordinary tests) produced this **recorded output**:",
      fence(`$ go test -run '^$' -bench .
goos: linux
goarch: amd64
pkg: bench
cpu: AMD Ryzen 7 7735HS with Radeon Graphics
BenchmarkRender-16          	   50420	     24938 ns/op	    4947 B/op	     109 allocs/op
BenchmarkRenderConcat-16    	   13688	     87967 ns/op	   65328 B/op	     299 allocs/op
PASS
ok  	bench	2.471s`, 'text'),
      "Columns: name and `GOMAXPROCS` suffix, iterations run, average time per iteration, bytes allocated per iteration, allocations per iteration. `+=` allocates 13 times more bytes, because each append copies the whole string so far. The allocation counts are stable from run to run; the times are not (an earlier run on the same machine under load measured `Render` at 468852 ns/op). The next lesson deals with that noise.",
    ) },
  ],
  mistakes: [
    {
      title: 'Timing the setup',
      wrong: `func BenchmarkRender(b *testing.B) {
	for i := 0; i < b.N; i++ {
		items := makeItems(100)
		Render(items)
	}
}`,
      right: `func BenchmarkRender(b *testing.B) {
	items := makeItems(100)
	for b.Loop() {
		Render(items)
	}
}`,
      explanation: "The wrong version measures `makeItems` plus `Render`, so the number says nothing about `Render` alone. Build inputs before the loop. With `b.Loop` that is enough: the timer starts at the first `b.Loop()` call and the function body runs only once.",
    },
    {
      title: 'Mixing b.Loop and b.N',
      wrong: `for b.Loop() {
	for i := 0; i < b.N; i++ {
		Render(items)
	}
}`,
      right: `for b.Loop() {
	Render(items)
}`,
      explanation: "The `testing` docs say to use one style or the other, never both. Inside a `b.Loop` loop `b.N` is 0 until the loop finishes, so the inner loop runs zero times and the benchmark reports the cost of an empty loop (a fraction of a nanosecond) while looking healthy.",
    },
    {
      title: 'Letting the compiler delete the work (b.N style)',
      wrong: `for i := 0; i < b.N; i++ {
	strconv.Itoa(12345) // result unused
}`,
      right: `for b.Loop() {
	strconv.Itoa(12345)
}`,
      explanation: "In a `b.N` loop, a call whose result is unused may be inlined and then removed as dead code, and the benchmark reports an impossibly low time. Older code stored the result in a package-level `sink` variable to prevent this. `b.Loop` keeps arguments and results inside its loop alive for you.",
    },
    {
      title: 'Running go test and expecting benchmark output',
      wrong: `$ go test ./...
ok  	example.com/render	0.012s`,
      right: `$ go test -run '^$' -bench . ./...`,
      explanation: "Benchmarks only run with `-bench`; plain `go test` compiles them but does not run them. `-bench .` matches every benchmark, and `-run '^$'` matches no test, so you don't wait for the test suite first.",
    },
  ],
  bestPractices: [
    "Write new benchmarks with `for b.Loop() { ... }`; build inputs before the loop.",
    "Report allocations (`b.ReportAllocs()` or `-benchmem`): they are deterministic and often explain the time.",
    "Benchmark realistic input sizes, and several of them with sub-benchmarks (next lesson), because costs rarely scale linearly.",
    "Run with `-run '^$'` and treat a single run's `ns/op` as noisy: repeat with `-count` and compare with `benchstat` before claiming a speed-up.",
    "Keep benchmarks next to the tests in `_test.go` files so they are compiled, and broken ones are caught, by every `go test` run.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'With `-benchtime=50x`, how many times does the testing package call a benchmark **function** written with `for b.Loop()`, and how many times one written with `for i := 0; i < b.N; i++`?',
      options: [
        'Once and once',
        'Once for b.Loop; twice for b.N (N=1 first, then N=50)',
        '50 times for both',
        'Twice for both',
      ],
      answer: 1,
      explanation: "A `b.N` benchmark is first run with `b.N = 1`, then again with the real count, so setup in the function body runs twice (more rounds for a time target). A `b.Loop` benchmark function runs once; the loop does the ramp-up. This was checked with counters in Go 1.27.5.",
    },
    {
      kind: 'predict',
      prompt: '`testing.AllocsPerRun` works in ordinary programs too. What does this print?',
      code: `package main

import (
	"fmt"
	"strconv"
	"strings"
	"testing"
)

var sink string

func main() {
	parts := []string{"a", "b", "c"}
	join := testing.AllocsPerRun(100, func() {
		sink = strings.Join(parts, ",")
	})
	small := testing.AllocsPerRun(100, func() {
		sink = strconv.Itoa(7)
	})
	big := testing.AllocsPerRun(100, func() {
		sink = strconv.Itoa(123456)
	})
	fmt.Println(join, small, big)
}`,
      answer: '1 0 1',
      explanation: "`strings.Join` computes the final length and allocates once. `strconv.Itoa` returns small numbers (below 100) from a precomputed table without allocating, while `123456` needs a new string. Allocation counts like these are deterministic for a given Go version, which makes them good test assertions; they may change between versions.",
    },
    {
      kind: 'findbug',
      prompt: 'This benchmark reports about 0.3 ns/op, far too fast for parsing. Click the line that causes it.',
      code: `func BenchmarkParse(b *testing.B) {
	data := loadFixture()
	for b.Loop() {
		for i := 0; i < b.N; i++ {
			parse(data)
		}
	}
}`,
      bugLines: [4],
      explanation: "Inside a `b.Loop` loop `b.N` is 0, so `parse` never runs. Use one style: delete the inner loop and call `parse(data)` directly inside `for b.Loop()`.",
    },
    {
      kind: 'mcq',
      prompt: 'In `BenchmarkRender-16   50420   24938 ns/op   4947 B/op   109 allocs/op`, what are `-16` and `50420`?',
      options: [
        'The run number and the total nanoseconds',
        'GOMAXPROCS for the run, and the number of iterations measured',
        'The Go version and the bytes allocated',
        'The number of CPUs used by the test binary and the number of goroutines',
      ],
      answer: 1,
      explanation: "The suffix is the `GOMAXPROCS` setting (change it with `-cpu`). The second column is the iteration count the package settled on to fill the benchtime; the per-op columns are averages over those iterations.",
    },
  ],
  exercises: [
    {
      id: 'l3-benchmarks-ex1',
      title: 'Fix a benchmark that times its setup',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`benchRender` is a reusable benchmark body: `setup` builds the input and `render` is the function being measured. (Taking them as parameters lets the grader count calls; a real `BenchmarkRender` would just call `benchRender(b, func() []Item { return makeItems(100) }, Render)`.)",
        "The current version rebuilds the input on every iteration, so the setup is timed, and it uses the old `b.N` loop. Rewrite it so that:",
        "- `setup` runs **exactly once** per benchmark run, before the measured loop;\n- `render` is called once per iteration, on the items from `setup`;\n- it reports allocations;\n- it uses `for b.Loop()`.",
        "The grader runs your function with `testing.Benchmark` and `-benchtime=50x`, and counts the calls. A `b.N` loop with setup moved out still fails, because the testing package calls `b.N` benchmarks more than once.",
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

// benchRender measures render on the items built by setup.
func benchRender(b *testing.B, setup func() []Item, render func([]Item) string) {
	for i := 0; i < b.N; i++ {
		items := setup()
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

// benchRender measures render on the items built by setup.
func benchRender(b *testing.B, setup func() []Item, render func([]Item) string) {
	items := setup()
	b.ReportAllocs()
	for b.Loop() {
		render(items)
	}
}

func main() {
	fmt.Print(Render(makeItems(2)))
}`,
      hints: [
        "Move `items := setup()` above the loop.",
        "Replace the `b.N` loop with `for b.Loop() { ... }`: it starts the timer at the first call and runs your function only once.",
        "`b.ReportAllocs()` can go anywhere before the loop.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"flag"
	"testing"
)

func TestBenchRender(t *testing.T) {
	if err := flag.Set("test.benchtime", "50x"); err != nil {
		t.Fatal(err)
	}
	setups, renders, wrongInput := 0, 0, 0
	setup := func() []Item {
		setups++
		return makeItems(10)
	}
	render := func(items []Item) string {
		renders++
		if len(items) != 10 {
			wrongInput++
		}
		return Render(items)
	}
	r := testing.Benchmark(func(b *testing.B) { benchRender(b, setup, render) })
	if setups != 1 {
		t.Errorf("setup ran %d times, want exactly 1: build the input once, before a b.Loop loop", setups)
	}
	if r.N != 50 || renders != 50 {
		t.Errorf("render ran %d times for b.N = %d, want 50 and 50: call render once per loop iteration", renders, r.N)
	}
	if wrongInput > 0 {
		t.Errorf("render got %d calls without the items built by setup", wrongInput)
	}
}`,
      },
      expectedOutputDescription: '`TestBenchRender` passes: setup runs once and render runs 50 times.',
    },
  ],
  summary: [
    'A benchmark is `func BenchmarkXxx(b *testing.B)` in a _test.go file, run only with `go test -bench <regexp>`.',
    'Since Go 1.24, write `for b.Loop() { ... }`: setup before it is untimed, the function runs once, and results in the loop are kept alive.',
    'Older `b.N` benchmarks are called several times and need `b.ResetTimer` and sinks; never mix the two styles.',
    '`-benchmem` or `b.ReportAllocs()` add B/op and allocs/op, which are stable; ns/op is noisy and needs repeated runs.',
    'Use `-run \'^$\'` to skip tests and `-benchtime` (`2s` or `100x`) to control how long each benchmark runs.',
  ],
  furtherReading: [
    { title: 'testing package: Benchmarks', url: 'https://pkg.go.dev/testing#hdr-Benchmarks', kind: 'package' },
    { title: 'More predictable benchmarking with testing.B.Loop', url: 'https://go.dev/blog/testing-b-loop', kind: 'blog' },
    { title: 'go command: Testing flags (-bench, -benchtime, -benchmem, -count)', url: 'https://pkg.go.dev/cmd/go#hdr-Testing_flags', kind: 'official' },
    { title: 'Go 1.24 release notes (testing.B.Loop)', url: 'https://go.dev/doc/go1.24', kind: 'official' },
  ],
  glossary: ['benchmark', 'go-test', 'benchstat', 'allocation', 'pprof'],
  thinking: {
    model:
      'A benchmark is a lab experiment: you isolate one operation, repeat it until the timing is stable, and keep everything else (setup, I/O, the compiler\'s cleverness) out of the measurement. `b.Loop` draws the line for you: setup above the loop is not timed, the work inside is.',
    questions: [
      'Exactly which operation am I measuring, and on what realistic input size?',
      'Is any setup accidentally inside the timed region?',
      'Could the compiler optimise away the work because its result is unused?',
      'Which number answers my question: `ns/op`, `B/op` or `allocs/op`?',
      'Is this code actually hot in a profile, or am I benchmarking a guess?',
    ],
    approach: [
      'Confirm with a profile that the code matters before writing a benchmark.',
      'Build inputs once before `for b.Loop() { ... }`, with sizes that match production.',
      'Run with `go test -run \'^$\' -bench BenchmarkName -benchmem`.',
      'Read allocations first (they are stable and explain a lot), then `ns/op` with repeated runs.',
      'Change one thing, rerun, and compare properly before concluding anything.',
    ],
    rulesOfThumb: [
      'Use `b.Loop` in new benchmarks; never mix it with `b.N` in the same function.',
      'Benchmark several input sizes; behaviour at 10 elements says little about 10,000.',
      'Close other heavy programs and avoid laptops on battery when measuring time.',
    ],
    misconceptions: [
      {
        myth: 'A single `go test -bench` run tells me which version is faster.',
        reality: 'Run-to-run noise is often larger than the change you are testing. Repeat with `-count` and compare with benchstat.',
      },
    ],
    models: ['measure-before-optimizing', 'change-one-thing', 'find-the-bottleneck'],
  },
}
