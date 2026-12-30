import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

const slowClean = `package main

import (
	"fmt"
	"regexp"
	"strings"
)

// clean lowercases a word and strips everything except a-z.
func clean(w string) string {
	re := regexp.MustCompile(\`[^a-z]+\`)
	return re.ReplaceAllString(strings.ToLower(w), "")
}

func main() {
	for _, w := range []string{"Fox;", "THE", "dog,", "42"} {
		fmt.Printf("%q\\n", clean(w))
	}
}`

const fastClean = `package main

import (
	"fmt"
	"regexp"
	"strings"
)

var nonLetters = regexp.MustCompile(\`[^a-z]+\`)

// clean lowercases a word and strips everything except a-z.
func clean(w string) string {
	return nonLetters.ReplaceAllString(strings.ToLower(w), "")
}

func main() {
	for _, w := range []string{"Fox;", "THE", "dog,", "42"} {
		fmt.Printf("%q\\n", clean(w))
	}
}`

export const lesson: Lesson = {
  id: 'l6-cpu-profiling',
  moduleId: 'l6-m09-cpu-profiling',
  title: 'Collecting and reading a CPU profile',
  minutes: 18,
  glossary: ['pprof', 'pprof-flat-cum', 'benchmark'],
  objectives: [
    'Explain how Go\'s sampling CPU profiler works and what a sample represents',
    'Collect a CPU profile from a benchmark with go test -cpuprofile and from a program with runtime/pprof',
    'Read go tool pprof -top output and tell flat from cumulative time',
    'Use -list to find the hot line, fix it, and confirm the fix with a benchmark',
  ],
  skills: ['performance', 'testing'],
  intro: md(
    "A benchmark tells you **how long** something takes. A CPU profile tells you **where** the time goes. Without one, optimization is guessing, and engineers are notoriously bad at guessing: the slow part is usually a call you didn't think about, deep in a library.",
    "Go ships a production-grade profiler in the standard library (`runtime/pprof`) and the analysis tool in the toolchain (`go tool pprof`). Profiling a benchmark is one flag: `go test -bench=. -cpuprofile=cpu.out`. This lesson walks through a real profile, recorded on the course machine, of a word-frequency function, from the benchmark to the single line that costs 53% of the time.",
  ),
  analogy: md(
    "Imagine taking a photo of a busy kitchen 100 times a second and noting which cook is working on what. After a minute you have 6,000 photos; if 3,000 show someone chopping onions, about half the kitchen's effort goes into onions. You never timed anything, yet the photos add up to an accurate picture. Each photo also shows *who asked for* the onions (the call stack), so you can tell whether the soup or the salad is really to blame.",
  ),
  internals: md(
    "### How sampling works (gc runtime)",
    "`pprof.StartCPUProfile` asks the OS to deliver a profiling signal (`SIGPROF`) to the process for every 10 ms of CPU it consumes: the rate is **100 Hz**, a constant in `runtime/pprof`. On each signal the runtime records the stack of the goroutine running on that thread. A sample means \"10 ms of CPU was spent here\". Time spent **blocked** (sleeping, waiting on a channel, a lock or the network) is not CPU time and does not appear; use the block, mutex and trace tools for that.",
    "The output is a gzip-compressed protocol buffer in the [pprof format](https://github.com/google/pprof/blob/main/doc/README.md), which `go tool pprof` (a vendored copy of Google's pprof) reads. The format and tool are toolchain features, not part of the language spec.",
    "### Collecting from a benchmark",
    "This benchmark exercises a function `Top(text, n)` that counts words and returns the most frequent. Recorded on the course machine:",
    fence(`$ go test -bench=Top -benchmem -benchtime=3s -cpuprofile cpu.out -run='^$'
BenchmarkTop-16    100   63232411 ns/op   2888912 B/op   42420 allocs/op
$ ls
cpu.out  go.mod  wordfreq.go  wordfreq.test  wordfreq_test.go`, 'text'),
    "`-run='^$'` skips the unit tests so they don't pollute the profile. `go test` keeps the compiled test binary (`wordfreq.test`) next to the profile so pprof can symbolize it.",
    "### Reading -top",
    fence(`$ go tool pprof -top -cum -nodecount=14 cpu.out
Duration: 6.35s, Total samples = 2210ms (34.78%)
Showing nodes accounting for 0.21s, 9.50% of 2.21s total
      flat  flat%   sum%        cum   cum%
         0     0%     0%      1.64s 74.21%  example.com/wordfreq.BenchmarkTop
     0.02s   0.9%   0.9%      1.64s 74.21%  example.com/wordfreq.Top
         0     0%   0.9%      1.64s 74.21%  testing.(*B).run1.func1
         0     0%   0.9%      1.64s 74.21%  testing.(*B).runN
     0.01s  0.45%  1.36%      1.55s 70.14%  example.com/wordfreq.clean
         0     0%  1.36%      1.17s 52.94%  regexp.Compile (inline)
         0     0%  1.36%      1.17s 52.94%  regexp.MustCompile
     0.02s   0.9%  2.26%      1.17s 52.94%  regexp.compile
         0     0%  2.26%      0.61s 27.60%  regexp/syntax.Parse (inline)
     0.06s  2.71%  4.98%      0.61s 27.60%  regexp/syntax.parse
     0.03s  1.36%  6.33%      0.51s 23.08%  runtime.mallocgc
         0     0%  6.33%      0.40s 18.10%  regexp/syntax.Compile
         0     0%  6.33%      0.38s 17.19%  runtime.bgsweep
     0.07s  3.17%  9.50%      0.35s 15.84%  runtime.growslice`, 'text'),
    "- **flat**: samples where the function itself was executing (the top of the stack).\n- **cum** (cumulative): samples where the function was anywhere on the stack, so it includes everything it called.\n- **sum%**: running total of flat%, useful with the default flat sort.\n- **Total samples = 2210ms (34.78%)**: CPU seconds sampled relative to wall-clock duration. Below 100% means the process was often off-CPU; here the machine was heavily loaded by other jobs, which is also why the ns/op numbers are noisy.",
    "Sorting by `cum` reads like a call tree from the top: the benchmark spends 1.64 s in `Top`, 1.55 s of which is `clean`, and **1.17 s (53%) is `regexp.MustCompile`**. Compiling a regular expression on every call is the bug. The default sort (by `flat`) shows a scatter of runtime and regexp internals with 2–4% each, which is why `-cum` is usually the better first view.",
    "### Finding the line with -list",
    fence(`$ go tool pprof -list 'wordfreq.clean' cpu.out
ROUTINE ======================== example.com/wordfreq.clean in .../wordfreq.go
      10ms      1.55s (flat, cum) 70.14% of Total
         .          .     10:func clean(w string) string {
         .      1.17s     11:	re := regexp.MustCompile(\`[^a-z]+\`)
      10ms      380ms     12:	return re.ReplaceAllString(strings.ToLower(w), "")
         .          .     13:}`, 'text'),
    "Hoisting the regexp to a package-level variable removed that line's 1.17 s. Re-running the benchmark (6 runs each, compared with `benchstat`, covered in the optimization module) showed **−89% time and −78% allocations per op**.",
  ),
  deepDive: md(
    "### Profiling a whole program",
    "For a program instead of a benchmark, start the profiler early in `main` and stop it before exit:",
    fence(`f, err := os.Create("cpu.out")
if err != nil {
	log.Fatal(err)
}
defer f.Close()
if err := pprof.StartCPUProfile(f); err != nil {
	log.Fatal(err)
}
defer pprof.StopCPUProfile()`),
    "Deferred calls don't run on `os.Exit` or `log.Fatal`, so a program that exits that way writes an empty or truncated profile. For servers, `net/http/pprof` exposes `/debug/pprof/profile?seconds=30`, covered in the pprof lessons.",
    "### Flame graphs",
    "`go tool pprof -http=localhost:8080 cpu.out` opens a web UI with a flame graph view: each box is a function, its width is cumulative time, and callees sit on top of callers. Wide boxes near the top are where the CPU burns; wide boxes with only narrow children have high flat time. It is the same data as `-top`, laid out as a tree.",
    "### Sample counts and confidence",
    "At 100 Hz, a 1-second profile has at most ~100 samples per busy thread. A function with 3 samples might really be 1% or 5%. Profile for long enough (`-benchtime=3s` or longer) that the functions you care about have hundreds of samples.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"fmt"
	"log"
	"runtime/pprof"
)

func fib(n int) int {
	if n < 2 {
		return n
	}
	return fib(n-1) + fib(n-2)
}

func main() {
	var buf bytes.Buffer
	if err := pprof.StartCPUProfile(&buf); err != nil {
		log.Fatal(err)
	}
	result := fib(32)
	pprof.StopCPUProfile()

	fmt.Println("fib(32) =", result)
	b := buf.Bytes()
	fmt.Println("profile written:", len(b) > 0)
	fmt.Println("gzip header:", len(b) > 1 && b[0] == 0x1f && b[1] == 0x8b)

	if err := pprof.StartCPUProfile(&buf); err == nil {
		if err := pprof.StartCPUProfile(&buf); err != nil {
			fmt.Println("nested start:", err)
		}
		pprof.StopCPUProfile()
	}
}`,
    expectedOutput: `fib(32) = 2178309
profile written: true
gzip header: true
nested start: cpu profiling already in use`,
  },
  walkthrough: [
    { lines: [10, 15], text: "`fib` is deliberately CPU-bound: about 7 million calls, a few tens of milliseconds, so the profiler collects a handful of samples." },
    { lines: [18, 21], text: "`StartCPUProfile` accepts any `io.Writer`. Here it streams into a `bytes.Buffer`; in real code you pass an `*os.File`. It starts the 100 Hz sampling." },
    { lines: [22, 23], text: "Run the work, then `StopCPUProfile`, which flushes the remaining samples and finishes the file. Forgetting to stop leaves a truncated profile." },
    { lines: [25, 28], text: "The profile is a gzip-compressed protobuf (bytes `1f 8b`). The program prints facts about it rather than its contents, because the sample counts differ on every run." },
    { lines: [30, 35], text: "Only one CPU profile can be active per process. A second `StartCPUProfile` returns an error, which matters if both your code and a `net/http/pprof` request try to profile at once." },
  ],
  mistakes: [
    {
      title: 'Reading flat time as "where to optimize"',
      explanation: "In the recorded profile, the top flat entries were `runtime.unlock2`, `runtime.lock2` and `runtime.growslice` at 3–4% each, none of which you can edit. The cause was one line in your own code, visible only in the `cum` column. Start with `-top -cum` or the flame graph and walk down from your functions.",
    },
    {
      title: 'Profiling blocked time with the CPU profiler',
      wrong: `// "The handler takes 2 s but the CPU profile shows nothing!"
resp, err := http.Get(slowURL)`,
      explanation: "The CPU profiler only samples running code. Waiting on the network, a channel, a mutex or `time.Sleep` uses no CPU, so it is invisible. Use the block or mutex profile, or an execution trace, to see where goroutines wait.",
    },
    {
      title: 'Exiting without stopping the profiler',
      wrong: `pprof.StartCPUProfile(f)
defer pprof.StopCPUProfile()
...
log.Fatal(err) // os.Exit: deferred calls never run`,
      right: `if err := run(); err != nil {
	pprof.StopCPUProfile()
	log.Fatal(err)
}`,
      explanation: "`os.Exit` (and `log.Fatal`, which calls it) skips deferred functions, so the profile is never finalized. Return errors to `main`, or stop the profiler explicitly before exiting.",
    },
    {
      title: 'Profiling with the tests still running',
      wrong: `go test -bench=. -cpuprofile cpu.out`,
      right: `go test -bench=. -run='^$' -cpuprofile cpu.out`,
      explanation: "Without `-run='^$'`, every unit test runs first and its CPU time lands in the same profile, diluting the benchmark you care about.",
    },
  ],
  bestPractices: [
    "Profile a benchmark that reflects real input sizes; a profile of a toy input optimizes the wrong thing.",
    "Start with `go tool pprof -top -cum`, then `-list <func>` on your own hot functions.",
    "Collect enough samples (seconds, not milliseconds) before trusting small percentages.",
    "Fix one thing, re-run the benchmark, and confirm the improvement before the next change.",
    "Keep the test binary with the profile (go test does this for you) so pprof can show source lines.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'In `go tool pprof -top`, function `parse` shows `flat 0.06s` and `cum 0.61s`. What does that mean?',
      options: [
        '`parse` was called 6 times and returned 61 values',
        '`parse` itself executed for 0.06 s of samples; it or its callees were on the stack for 0.61 s',
        '`parse` ran for 0.61 s, 0.06 s of which was garbage collection',
        'The profile was truncated; flat and cum should be equal',
      ],
      answer: 1,
      explanation: "Flat counts samples where the function is at the top of the stack. Cum counts samples where it is anywhere on the stack, so it includes its callees.",
    },
    {
      kind: 'mcq',
      prompt: 'A handler spends 900 ms waiting for a database query and 5 ms formatting JSON. What will a 30-second CPU profile of the server mostly show for this handler?',
      options: [
        'The database driver\'s network wait, since that is where the time goes',
        'Mostly JSON encoding and other code that actually ran; the wait is invisible to the CPU profiler',
        'An error, because CPU profiles cannot include network calls',
        'Nothing at all from this handler',
      ],
      answer: 1,
      explanation: "CPU samples are taken only while a thread executes Go code. Blocking does not consume CPU, so it doesn't appear. Latency dominated by waiting needs the block profile or an execution trace.",
    },
    {
      kind: 'findbug',
      prompt: 'A CPU profile of a log parser shows 60% cumulative time under `regexp.MustCompile`. Click the line responsible.',
      code: `func parseLine(line string) (string, bool) {
	re := regexp.MustCompile(\`level=(\\w+)\`)
	m := re.FindStringSubmatch(line)
	if m == nil {
		return "", false
	}
	return m[1], true
}`,
      bugLines: [2],
      explanation: "The pattern is compiled on every call. Compile it once into a package-level `var` (a `*regexp.Regexp` is safe for concurrent use) and reuse it.",
    },
    {
      kind: 'mcq',
      prompt: 'How often does the Go CPU profiler take a sample by default?',
      options: ['Every function call', '1000 times per second', '100 times per second of CPU time', 'Once per garbage collection'],
      answer: 2,
      explanation: "`runtime/pprof` samples at 100 Hz, so each sample stands for about 10 ms of CPU time.",
    },
  ],
  exercises: [
    {
      id: 'l6-cpu-profiling-ex1',
      title: 'Fix the hot spot the profile found',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "A CPU profile of the word counter pointed at this function:",
        fence(`         .      1.17s     11:	re := regexp.MustCompile(\`[^a-z]+\`)
      10ms      380ms     12:	return re.ReplaceAllString(strings.ToLower(w), "")`, 'text'),
        "Fix `clean` so it no longer recompiles the pattern on every call, without changing its results. The test checks the outputs and uses `testing.AllocsPerRun` as a stand-in for the profile: the fixed version allocates **at most 4** objects per call (the original allocates about 15).",
      ),
      starter: slowClean,
      solution: fastClean,
      hints: [
        "Which work in `clean` is identical on every call?",
        "`*regexp.Regexp` is safe for concurrent use, so one shared instance is fine.",
        "Move the `regexp.MustCompile` call to a package-level `var` and use it inside `clean`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestClean(t *testing.T) {
	cases := map[string]string{"Fox;": "fox", "THE": "the", "dog,": "dog", "42": "", "a-b": "ab"}
	for in, want := range cases {
		if got := clean(in); got != want {
			t.Errorf("clean(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestCleanAllocs(t *testing.T) {
	allocs := testing.AllocsPerRun(200, func() { clean("Fox;") })
	if allocs > 4 {
		t.Fatalf("clean allocates %.0f objects per call, want <= 4 (is the regexp compiled every time?)", allocs)
	}
}`,
      },
      expectedOutputDescription: '`TestClean` and `TestCleanAllocs` pass.',
    },
  ],
  summary: [
    'The CPU profiler samples running stacks at 100 Hz; each sample is about 10 ms of CPU.',
    'Blocked time does not appear in a CPU profile.',
    'go test -bench -cpuprofile (with -run=\'^$\') profiles a benchmark; runtime/pprof profiles a program.',
    'flat = time in the function itself; cum = time with the function anywhere on the stack.',
    'Start from -top -cum, drill in with -list, fix, and re-measure.',
  ],
  furtherReading: [
    { title: 'Go Diagnostics: Profiling', url: 'https://go.dev/doc/diagnostics#profiling', kind: 'official' },
    { title: 'Go blog: Profiling Go Programs', url: 'https://go.dev/blog/pprof', kind: 'blog', note: '2011 classic; the workflow is unchanged.' },
    { title: 'Package runtime/pprof', url: 'https://pkg.go.dev/runtime/pprof', kind: 'package' },
    { title: 'pprof documentation (flat, cum, the profile format)', url: 'https://github.com/google/pprof/blob/main/doc/README.md', kind: 'repo' },
  ],
  thinking: {
    model: 'A CPU profile is a pile of snapshots: about a hundred times a second, the runtime records which stack each running thread was in. Lines with many samples are where CPU time goes; time spent waiting never shows up, because a waiting goroutine is not running.',
    questions: [
      'Is the problem CPU-bound at all, or is the program waiting on locks, I/O or the scheduler?',
      'Was the profile taken under a workload that resembles production, for long enough to have plenty of samples?',
      'Which functions have high cumulative time (whole subtrees) versus high flat time (their own code)?',
      'Which line inside the hot function is responsible?',
    ],
    approach: [
      'Profile a representative benchmark (go test -bench -cpuprofile) or a running program for long enough, say 30 seconds.',
      'Start with top -cum to find the expensive subtree, then top for the functions doing the work themselves.',
      'Use list on the hot function to find the line, and ask whether the work is needed at all before making it faster.',
      'Change one thing, re-run the benchmark several times, and compare with benchstat.',
    ],
    rulesOfThumb: [
      'High cumulative time tells you where to look; high flat time tells you what is burning cycles.',
      'A profile with only a few hundred samples is noise; run longer or under more load.',
      'If CPU use is low but latency is high, switch to block, mutex or trace data.',
      'Runtime functions near the top (mallocgc, GC marking) usually mean the real fix is fewer allocations.',
    ],
    misconceptions: [
      { myth: 'The function with the most flat time is the one to optimize.', reality: 'Often it is a cheap helper called far too often; the fix is in the caller that calls it, visible in cumulative time.' },
    ],
    models: ['find-the-bottleneck', 'measure-before-optimizing'],
  },
}
