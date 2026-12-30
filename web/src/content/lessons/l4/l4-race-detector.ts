import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

const report = `==================
WARNING: DATA RACE
Read at 0x00c000094028 by goroutine 9:
  main.(*Stats).Record()
      /work/main.go:13 +0x31
  main.main.func1()
      /work/main.go:21 +0x2c

Previous write at 0x00c000094028 by goroutine 8:
  main.(*Stats).Record()
      /work/main.go:13 +0x44
  main.main.func1()
      /work/main.go:21 +0x2c

Goroutine 9 (running) created at:
  sync.(*WaitGroup).Go()
      /go/src/sync/waitgroup.go:238 +0x72

Goroutine 8 (finished) created at:
  sync.(*WaitGroup).Go()
      /go/src/sync/waitgroup.go:238 +0x72
==================
Found 1 data race(s)`

export const lesson: Lesson = {
  id: 'l4-race-detector',
  moduleId: 'l4-m25-race-detector',
  title: 'Using the race detector',
  minutes: 12,
  glossary: ['race-detector', 'data-race', 'cgo', 'go-test', 'happens-before'],
  objectives: [
    'Run programs and tests with -race and know its requirements (cgo, supported platforms)',
    'Decode a race report: the two conflicting accesses and where each goroutine was created',
    'Explain why the detector only finds races that actually execute, and what that means for tests',
    'Know the costs (memory, CPU) and the knobs (GORACE, exit code 66, the race build tag)',
  ],
  skills: ['concurrency', 'testing'],
  intro: md(
    "Data races are timing-dependent, so you can't reliably find them by running a program and looking at the output. Go ships a **race detector** that watches memory accesses while the program runs and reports any two accesses to the same location from different goroutines that are not ordered by synchronization. You turn it on with one flag: `-race`.",
    fence(`go test -race ./...     # the most common use
go run -race .
go build -race -o app . # an instrumented binary for staging or load tests`, 'text'),
    "It has no false positives: every report is a real data race in your program (or in a library you call). It does have false negatives: it only sees code paths that actually run during that execution. A clean `-race` run means \"no race happened this time\", not \"no race exists\".",
  ),
  analogy: md(
    "The race detector is a security camera with a perfect memory, not a building inspector. It records who touched what and in which order, and when two people touch the same thing without a handover, it shows you both clips. But it can only report what happened in front of it: rooms nobody walked into during the recording stay unchecked.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'race', workers: 2 } },
    caption: md(
      "A **conceptual simulation** of the kind of bug `-race` finds: two goroutines doing `counter++` with no synchronization. Notice that some seeds produce the right total. The detector doesn't care about the result: it flags the unsynchronized write/read pair even in runs where no update was lost, which is exactly why it catches bugs that output checks miss.",
    ),
  },
  internals: md(
    "### Requirements (from the official docs)",
    "- `-race` requires **cgo** and, on non-Darwin systems, an installed C compiler. Supported platforms include linux/amd64, linux/arm64, linux/ppc64le, linux/s390x, linux/loong64, freebsd/amd64, netbsd/amd64, darwin/amd64, darwin/arm64 and windows/amd64.\n- Without cgo the go command refuses (real output, Go 1.27.5):",
    fence(`go: -race requires cgo; enable cgo by setting CGO_ENABLED=1`, 'text'),
    "This course's runner has a C compiler, so it can build with the detector: the example on this page runs with the **Race detector** switch on (it builds with `CGO_ENABLED=1 -race`, like `go run -race .`). Switch it off and run again to see the same program without instrumentation: same output, no report, exit status 0.",
    "### How it works (implementation)",
    "The compiler instruments every memory read and write (and every synchronization operation) with calls into a runtime library based on LLVM's ThreadSanitizer. It keeps vector clocks per goroutine and *shadow memory* recording recent accesses to each 8-byte word. When an access conflicts with an earlier one from another goroutine and the clocks show no happens-before edge between them, it prints a report. Go 1.19 moved to ThreadSanitizer v3 on most platforms: 1.5 to 2 times faster, half the memory, and no limit on the number of goroutines.",
    "### Reading a report",
    "This is the report the example on this page produced on stderr (**recorded output** from this course's runner, Go 1.27.5; the sandbox builds in `/work` with the toolchain at `/go`). Run the example to get your own: addresses, offsets and goroutine numbers change from run to run.",
    fence(report, 'text'),
    "1. **`Read at ... by goroutine 9`**: the access that completed the race, with its stack. Here `Record` at line 13, `s.hits++`, called from the closure on line 21.\n2. **`Previous write at ... by goroutine 8`**: the earlier conflicting access. Same address, same line: two goroutines both doing `s.hits++` (a read and a write each).\n3. **`Goroutine N created at`**: where each goroutine was started. Here the stack ends at `sync.(*WaitGroup).Go`, the method that runs the `go` statement for you; often the caller's frames follow (in the exercise's report below, `TestCheckAll` appears under it). Essential when the racing code is a shared helper called from many places.\n4. The program keeps running after a report: stdout still shows `hits: 2`. At exit it prints `Found 1 data race(s)` and exits with status **66** (configurable with `GORACE=exitcode=N`) instead of 0. Under `go test -race`, the affected test fails with `race detected during execution of test`.",
  ),
  deepDive: md(
    "### Making it find more",
    "- Run your **whole test suite** with `-race` in CI. Make tests actually concurrent: call the API from several goroutines, use `t.Parallel()`.\n- Coverage matters: a race in an error path or a rarely used handler is invisible unless a test drives it.\n- Run a `-race` build under realistic load (staging, integration tests) to exercise paths your unit tests miss.\n- Use `-count=N` to repeat tests; different interleavings exercise different orderings, although the detector usually finds a race the first time both accesses execute, even if they don't overlap in time, as long as no synchronization orders them.",
    "### Costs and options",
    "The docs put typical overhead at **5–10x memory and 2–20x execution time**. That's why `-race` is for tests and staging, not usually for production. The `GORACE` environment variable tunes it, e.g. `GORACE=\"halt_on_error=1 exitcode=66 log_path=/tmp/race\"`. Building with `-race` also sets the `race` build tag, so `//go:build !race` can exclude a test that is too slow under the detector.",
    "### What it cannot find",
    "- Races in code that didn't run.\n- Race conditions that are not data races (check-then-act with every access locked).\n- Deadlocks and goroutine leaks (see those lessons).\n- Races inside C code called through cgo, or through memory shared with other processes.",
  ),
  example: {
    runnable: true,
    nondeterministic: true,
    race: true,
    expectRace: true,
    code: `package main

import (
	"fmt"
	"sync"
)

type Stats struct {
	hits int
}

func (s *Stats) Record() {
	s.hits++
}

func main() {
	s := &Stats{}
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() {
			s.Record()
		})
	}
	wg.Wait()
	fmt.Println("hits:", s.hits)
}`,
  },
  walkthrough: [
    { lines: [8, 14], text: "`Record` increments a plain `int` with no lock. Correct for one goroutine, a data race for two." },
    { lines: [19, 23], text: "Two goroutines call `Record`. With only two increments they rarely overlap, so the program almost always prints `hits: 2`. Switch the race detector off and run it a few times: it looks fine." },
    { lines: [24, 25], text: "Reading `s.hits` after `wg.Wait()` is not itself a race (Wait orders it after both goroutines). The race is between the two `s.hits++` on line 13, which nothing orders. With the detector on, it is reported on the first run, whatever the output, and the exit status is 66. Fix it with a `sync.Mutex` in `Stats` or an `atomic.Int64`, then run again: no report, exit status 0." },
  ],
  mistakes: [
    {
      title: 'Treating a clean -race run as proof',
      explanation: "The detector reports races in code that executed during that run. If your tests never call two methods concurrently, a race between them stays invisible. Write tests that exercise the concurrent paths on purpose, and run `-race` builds under realistic load too.",
    },
    {
      title: 'Running -race only locally, or never in CI',
      wrong: `# CI
go test ./...`,
      right: `# CI (on a runner with cgo and a C compiler)
go test -race ./...`,
      explanation: "Races introduced by other people's changes are only caught if the detector runs on every change. Its slowdown is usually acceptable for unit tests. On platforms without cgo the command fails with `-race requires cgo`, so pick a CI image that has a C compiler.",
    },
    {
      title: 'Fixing the line in the report instead of the design',
      wrong: `func (s *Stats) Record() {
	s.mu.Lock()
	s.hits++
	s.mu.Unlock()
}

func (s *Stats) Hits() int {
	return s.hits // still unlocked: the next report
}`,
      right: `func (s *Stats) Hits() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.hits
}`,
      explanation: "A report shows one pair of conflicting accesses. Fix the ownership rule for the whole variable (\"`hits` is guarded by `mu`\") and apply it to every access, not just the two lines in this report.",
    },
  ],
  bestPractices: [
    "Run `go test -race ./...` in CI on every change.",
    "Write tests that actually exercise concurrency (multiple goroutines, `t.Parallel()`), otherwise `-race` has nothing to observe.",
    "Treat every report as a real bug; don't silence it with sleeps or by excluding the test.",
    "Use a `-race` build in staging or load tests to cover paths unit tests miss; mind the 5–10x memory cost.",
    "When fixing, document which lock guards which fields and apply it to every access.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: '`go test -race ./...` passes on your package. What do you know?',
      options: [
        'The package has no data races',
        'No data race occurred in the code paths the tests executed in this run',
        'The package has no race conditions or deadlocks',
        'The package is safe to use from multiple goroutines',
      ],
      answer: 1,
      explanation: "The detector is dynamic: it only observes what runs. It has no false positives, but it can miss races in unexecuted code and it doesn't look for race conditions or deadlocks.",
    },
    {
      kind: 'mcq',
      prompt: 'In a race report, what does the "Goroutine 7 (finished) created at:" section tell you?',
      options: [
        'Where goroutine 7 performed the racy access',
        'Where goroutine 7 was started with a go statement (or wg.Go), even though it has already exited',
        'That goroutine 7 caused a deadlock',
        'That the race was fixed by goroutine 7 finishing',
      ],
      answer: 1,
      explanation: "The access stacks show *what* raced; the creation stacks show *which* goroutines those were, by where they were started. A finished goroutine can still be one side of the race, since the conflicting access happened before it exited.",
    },
    {
      kind: 'findbug',
      prompt: 'Under `go run -race` this reports a data race between a write inside the goroutine and a write in the main goroutine. Click the racing line inside the goroutine.',
      code: `func ParallelWrite(a, b []byte) []error {
	res := make(chan error, 2)
	var err error
	go func() {
		_, err = write("file1", a)
		res <- err
	}()
	_, err = write("file2", b)
	res <- err
	return []error{<-res, <-res}
}`,
      bugLines: [5],
      explanation: "`err` is one variable captured by the closure and also assigned by `main` on line 8: two unsynchronized writes. Declare a new variable in each goroutine with `:=` (`_, err := write(...)`). This is the \"accidentally shared variable\" example from the official race detector docs.",
    },
    {
      kind: 'mcq',
      prompt: 'You run `CGO_ENABLED=0 go test -race ./...`. What happens?',
      options: [
        'Tests run without race detection and print a warning',
        'The go command refuses: "-race requires cgo; enable cgo by setting CGO_ENABLED=1"',
        'Tests run with a slower pure-Go race detector',
        'Only packages without cgo imports are checked',
      ],
      answer: 1,
      explanation: "The detector's runtime is C++ (ThreadSanitizer) linked through cgo, so `-race` needs cgo enabled and, outside macOS, a C compiler.",
    },
  ],
  exercises: [
    {
      id: 'l4-race-detector-ex1',
      title: 'Fix the race from the report',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`CheckAll` checks URLs concurrently and should return, for each URL, its own error (`ErrInsecure` for `http://` URLs, nil otherwise). Instead, results get mixed up between URLs. The tests run with `go test -race`, and on the starter code the detector reports (excerpt, recorded from this course's runner; in a test binary, package `main` is named after the module, `play`):",
        fence(`WARNING: DATA RACE
Write at 0x00c0000a22c0 by goroutine 10:
  play.CheckAll.func1()
      /work/main.go:31 +0x78

Previous write at 0x00c0000a22c0 by goroutine 13:
  play.CheckAll.func1()
      /work/main.go:31 +0x78

Goroutine 10 (running) created at:
  sync.(*WaitGroup).Go()
      /go/src/sync/waitgroup.go:238 +0x72
  play.TestCheckAll()
      /work/main_test.go:11 +0x148`, 'text'),
        "Line 31 is `err = check(u)`. Every goroutine writes the same `err` variable, and by the time a goroutine copies it into `errs[i]` another one may have overwritten it. Fix the race so each goroutine uses its own error value. Keep `recordMetric`. The check passes only when the results are right **and** the race detector reports nothing.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
)

var ErrInsecure = errors.New("insecure scheme")

func check(url string) error {
	if strings.HasPrefix(url, "http://") {
		return fmt.Errorf("%s: %w", url, ErrInsecure)
	}
	return nil
}

func recordMetric(url string) {
	time.Sleep(time.Millisecond) // a slow metrics call
}

// CheckAll checks every URL concurrently; errs[i] is the result for urls[i].
func CheckAll(urls []string) []error {
	errs := make([]error, len(urls))
	var err error
	var wg sync.WaitGroup
	for i, u := range urls {
		wg.Go(func() {
			err = check(u)
			recordMetric(u)
			errs[i] = err
		})
	}
	wg.Wait()
	return errs
}

func main() {
	for _, err := range CheckAll([]string{"https://go.dev", "http://example.com", "https://pkg.go.dev"}) {
		fmt.Println(err)
	}
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
)

var ErrInsecure = errors.New("insecure scheme")

func check(url string) error {
	if strings.HasPrefix(url, "http://") {
		return fmt.Errorf("%s: %w", url, ErrInsecure)
	}
	return nil
}

func recordMetric(url string) {
	time.Sleep(time.Millisecond) // a slow metrics call
}

// CheckAll checks every URL concurrently; errs[i] is the result for urls[i].
func CheckAll(urls []string) []error {
	errs := make([]error, len(urls))
	var wg sync.WaitGroup
	for i, u := range urls {
		wg.Go(func() {
			err := check(u)
			recordMetric(u)
			errs[i] = err
		})
	}
	wg.Wait()
	return errs
}

func main() {
	for _, err := range CheckAll([]string{"https://go.dev", "http://example.com", "https://pkg.go.dev"}) {
		fmt.Println(err)
	}
}`,
      hints: [
        "The report shows two goroutines writing the same address at the same line. Which variable is shared by all the closures?",
        "`err` is declared once, outside the loop, so every goroutine captures the same variable.",
        "Delete `var err error` and declare a goroutine-local variable with `err := check(u)`. Writing to distinct `errs[i]` elements is already safe.",
      ],
      check: {
        type: 'test',
        race: true,
        testCode: `package main

import (
	"errors"
	"testing"
)

func TestCheckAll(t *testing.T) {
	urls := []string{"https://a.test", "http://b.test", "https://c.test", "http://d.test", "https://e.test"}
	for range 3 {
		errs := CheckAll(urls)
		if len(errs) != len(urls) {
			t.Fatalf("got %d results, want %d", len(errs), len(urls))
		}
		for i, u := range urls {
			insecure := u[:5] == "http:"
			if got := errors.Is(errs[i], ErrInsecure); got != insecure {
				t.Fatalf("errs[%d] for %s = %v, want insecure=%v", i, u, errs[i], insecure)
			}
		}
	}
}`,
      },
      expectedOutputDescription: '`TestCheckAll` passes under `go test -race`, with no data race reported.',
    },
  ],
  summary: [
    'go test -race / go run -race / go build -race instrument memory accesses and report unsynchronized conflicting ones.',
    'Reports show both conflicting accesses and where each goroutine was created; the program exits with status 66.',
    'No false positives, but only races in executed code are found: coverage and real concurrency in tests matter.',
    'It needs cgo and a C compiler on supported platforms, and costs roughly 5–10x memory and 2–20x time.',
    'Any report fails the run: exit status 66 for a program, a failed test under go test -race.',
    'It does not find race conditions, deadlocks or leaks.',
  ],
  furtherReading: [
    { title: 'Data Race Detector', url: 'https://go.dev/doc/articles/race_detector', kind: 'official' },
    { title: 'Introducing the Go Race Detector', url: 'https://go.dev/blog/race-detector', kind: 'blog' },
    { title: 'Go 1.19 release notes: race detector', url: 'https://go.dev/doc/go1.19#runtimeracepkgruntimerace', kind: 'official' },
    { title: 'The Go Memory Model', url: 'https://go.dev/ref/mem', kind: 'spec' },
  ],
  thinking: {
    model: 'The race detector is a witness, not a prover: it watches the memory accesses that actually happen in one run and reports conflicting pairs with nothing ordering them. Its reports are real bugs, but it can only see races on paths your tests run concurrently.',
    questions: [
      'Does a test actually run this code from several goroutines at once?',
      'In the report, which two accesses conflict and where was each goroutine created?',
      'What design change orders those accesses, rather than patching the reported line?',
      'Does CI run `-race` on the packages that matter?',
    ],
    approach: [
      'Run `go test -race ./...` and read each report: the two conflicting accesses, then where each goroutine was created.',
      'Name the shared variable and explain why nothing orders the two accesses.',
      'Fix the ownership or synchronization design, not just the line.',
      'Add a concurrent test that would have caught it, and keep `-race` in CI.',
    ],
    rulesOfThumb: [
      "A clean `-race` run means 'no races were seen', not 'no races exist'.",
      'Expect a large multiple of normal memory and CPU under `-race`; run it in tests and staging, not in normal production builds.',
      'Treat every report as a real bug; the detector does not raise false alarms.',
    ],
    misconceptions: [
      {
        myth: 'If `-race` passes, the code is race-free.',
        reality: 'It checks only the executions that happened; untested or rarely interleaved paths can still race.',
      },
    ],
    models: ['short-feedback-loops', 'predict-then-check'],
  },
}
