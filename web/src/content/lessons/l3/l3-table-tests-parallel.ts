import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3d.ts'

const storeCode = `type Store struct {
	mu     sync.Mutex
	data   map[string]string
	closed bool
}

func OpenStore() *Store {
	return &Store{data: map[string]string{"go": "gopher", "rust": "crab"}}
}

func (s *Store) Get(key string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return "", errors.New("store is closed")
	}
	return s.data[key], nil
}

func (s *Store) Close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.closed = true
}`

const exerciseBody = (closeLine: string) => `package main

import (
	"errors"
	"fmt"
	"sync"
	"testing"
)

${storeCode}

func testMascots(t *testing.T, open func() *Store) {
	s := open()
	${closeLine}

	tests := []struct {
		lang string
		want string
	}{
		{"go", "gopher"},
		{"rust", "crab"},
		{"cobol", ""},
	}
	for _, tt := range tests {
		t.Run(tt.lang, func(t *testing.T) {
			t.Parallel()
			got, err := s.Get(tt.lang)
			if err != nil {
				t.Fatalf("Get(%q): %v", tt.lang, err)
			}
			if got != tt.want {
				t.Errorf("Get(%q) = %q, want %q", tt.lang, got, tt.want)
			}
		})
	}
}

func main() {
	s := OpenStore()
	defer s.Close()
	fmt.Println(s.Get("go"))
}`

export const lesson: Lesson = {
  id: 'l3-table-tests-parallel',
  moduleId: 'l3-m23-table-driven-tests',
  title: 'Parallel subtests',
  minutes: 10,
  objectives: [
    'Run table rows concurrently with t.Parallel and read the PAUSE/CONT output',
    'Explain when a parallel subtest actually starts relative to its parent function',
    'Release shared fixtures with t.Cleanup instead of defer when subtests are parallel',
    'Explain why Go 1.22 per-iteration loop variables made parallel table tests safe by default',
  ],
  skills: ['testing', 'concurrency'],
  intro: md(
    "By default, tests and subtests run one at a time. Calling `t.Parallel()` at the top of a test says \"this test may run at the same time as other parallel tests\". For table tests whose rows are independent and slow (network fakes, temp files, CPU-heavy work), this can cut the run time sharply, and it doubles as a check that the code under test is safe to call concurrently.",
    "Parallelism changes **when** a subtest runs, and that has two classic consequences. Code after the loop, including `defer` statements, runs *before* the parallel subtests do. And before Go 1.22, every closure in the loop shared one loop variable. This lesson covers both.",
  ),
  analogy: md(
    "A head chef (the parent test) reads out the orders and hands each to a cook. Cooks who say \"parallel\" put their order on the pass and wait; they all start cooking only after the head chef has finished reading the list. If the head chef cleans the kitchen as the last step of reading the list (a `defer`), every cook finds the stove already off. `t.Cleanup` is a note saying \"clean up after the last cook is done\".",
  ),
  internals: md(
    "### Documented behaviour (package testing)",
    "- `t.Parallel()` signals that the test is to be run in parallel with (and only with) other parallel tests.\n- When a subtest calls `t.Parallel()`, it **pauses**. `t.Run` returns immediately, and the paused subtests resume only after the parent test function has returned. In `-v` output you see `=== PAUSE` and later `=== CONT`.\n- The parent is not complete until all its subtests are, so the parent's `t.Cleanup` functions run after every subtest, parallel ones included. A `defer` in the parent function runs when the *function* returns, which is before the paused subtests resume.\n- At most `-parallel n` parallel tests run at once; the default is `GOMAXPROCS`.\n- Top-level tests that call `t.Parallel()` wait until all sequential top-level tests have finished.",
    "### The loop variable change (Go 1.22)",
    "Before Go 1.22, a `for` loop declared its variables once, and every iteration overwrote them. A parallel subtest's closure ran after the loop had finished, so every row saw the **last** row. The fix was the `tt := tt` line you still see in older code. Since Go 1.22, each iteration has its own variables, for modules whose `go.mod` says `go 1.22` or later. Recorded with Go 1.27.5, the same test under `go 1.21` and `go 1.27`:",
    fence(`# go.mod: go 1.21                         # go.mod: go 1.27
old_test.go:10: checking "b"                old_test.go:10: checking "a"
old_test.go:10: checking "b"                old_test.go:10: checking "b"`, 'text'),
    "Under `go 1.21`, `go vet` also warns `loop variable tt captured by func literal`. With a newer `go` line, the `tt := tt` copy is unnecessary.",
  ),
  deepDive: md(
    "### Grouping parallel subtests",
    "Another way to run code after all parallel subtests: wrap them in a sequential group subtest. `t.Run` on the group only returns once the group and its children are done.",
    fence(`func TestMascots(t *testing.T) {
	s := OpenStore()
	defer s.Close() // fine now: t.Run("group") waits for its parallel children

	t.Run("group", func(t *testing.T) {
		for _, tt := range tests {
			t.Run(tt.lang, func(t *testing.T) {
				t.Parallel()
				// ...
			})
		}
	})
}`),
    "`t.Cleanup` is usually simpler, and it also works from helpers that create the fixture.",
    "### What parallel tests demand",
    "Rows must not share mutable state without synchronisation: no shared counters, no shared `bytes.Buffer`, no package-level variables the code under test modifies. `t.Setenv` and `t.Chdir` change process-wide state, so they panic in a parallel test. Running `go test -race` adds the race detector, which is the best way to find sharing you didn't intend (it needs cgo; [The race detector](/lesson/l4-race-detector) covers it in Level 4).",
  ),
  example: {
    runnable: false,
    filename: 'store_test.go',
    notRunnableReason: 'This is a _test.go file run by `go test`, not `go run`. The `go test -v` output in the walkthrough was recorded with Go 1.27.5; the order of the CONT lines varies between runs.',
    code: `package store

import "testing"

func TestMascots(t *testing.T) {
	s := OpenStore()
	t.Cleanup(s.Close) // runs after all subtests, even parallel ones

	tests := []struct {
		lang string
		want string
	}{
		{"go", "gopher"},
		{"rust", "crab"},
		{"cobol", ""},
	}
	for _, tt := range tests {
		t.Run(tt.lang, func(t *testing.T) {
			t.Parallel() // pause here; resume after TestMascots returns
			got, err := s.Get(tt.lang)
			if err != nil {
				t.Fatalf("Get(%q): %v", tt.lang, err)
			}
			if got != tt.want {
				t.Errorf("Get(%q) = %q, want %q", tt.lang, got, tt.want)
			}
		})
	}
}`,
  },
  walkthrough: [
    { lines: [6, 7], text: "One shared, read-only fixture for all rows (`Store` is guarded by a mutex, so concurrent `Get` calls are safe). `t.Cleanup` registers `Close` to run when `TestMascots` **and all its subtests** have finished." },
    { lines: [17, 19], text: "Each subtest calls `t.Parallel()` first. It pauses, and `t.Run` returns at once, so the loop quickly starts and pauses all three rows. Each closure has its own `tt` (Go 1.22+)." },
    { lines: [20, 27], text: "After `TestMascots` returns, the paused subtests continue, concurrently. Recorded `-v` output:\n\n```text\n=== RUN   TestMascots/go\n=== PAUSE TestMascots/go\n=== RUN   TestMascots/rust\n=== PAUSE TestMascots/rust\n=== RUN   TestMascots/cobol\n=== PAUSE TestMascots/cobol\n=== CONT  TestMascots/go\n=== CONT  TestMascots/cobol\n=== CONT  TestMascots/rust\n--- PASS: TestMascots (0.00s)\n```" },
    { lines: [7, 7], text: "Replace this line with `defer s.Close()` and the store closes when the function returns, before any row runs. Recorded:\n\n```text\n--- FAIL: TestMascots (0.00s)\n    --- FAIL: TestMascots/go (0.00s)\n        store_test.go:22: Get(\"go\"): store is closed\n    ...\n```" },
  ],
  mistakes: [
    {
      title: 'Tearing down with defer while subtests are parallel',
      wrong: `s := OpenStore()
defer s.Close()
for _, tt := range tests {
	t.Run(tt.lang, func(t *testing.T) {
		t.Parallel()
		s.Get(tt.lang) // store already closed
	})
}`,
      right: `s := OpenStore()
t.Cleanup(s.Close)
for _, tt := range tests {
	t.Run(tt.lang, func(t *testing.T) {
		t.Parallel()
		s.Get(tt.lang)
	})
}`,
      explanation: "Parallel subtests resume after the parent function returns, and the `defer` runs at that return. Use `t.Cleanup`, which waits for all subtests, or wrap the loop in a group `t.Run`.",
    },
    {
      title: 'Relying on old loop-variable semantics (or keeping the workaround forever)',
      wrong: `// go.mod: go 1.21
for _, tt := range tests {
	t.Run(tt.name, func(t *testing.T) {
		t.Parallel()
		check(t, tt) // every row sees the last tt
	})
}`,
      right: `// go.mod: go 1.22 or later
for _, tt := range tests {
	t.Run(tt.name, func(t *testing.T) {
		t.Parallel()
		check(t, tt) // each iteration has its own tt
	})
}`,
      explanation: "The semantics follow the `go` line of the module, not the toolchain version. In modules at `go 1.22`+ the `tt := tt` copy does nothing and can be deleted; in older modules it is still required, and `go vet` reports the capture.",
    },
    {
      title: 'Sharing mutable state between parallel rows',
      wrong: `var buf bytes.Buffer
for _, tt := range tests {
	t.Run(tt.name, func(t *testing.T) {
		t.Parallel()
		render(&buf, tt.in) // concurrent writes: data race
	})
}`,
      right: `for _, tt := range tests {
	t.Run(tt.name, func(t *testing.T) {
		t.Parallel()
		var buf bytes.Buffer
		render(&buf, tt.in)
	})
}`,
      explanation: "`bytes.Buffer` is not safe for concurrent use. Give each row its own state, or keep the rows sequential.",
    },
  ],
  bestPractices: [
    "Call `t.Parallel()` as the first statement of the subtest, and only when rows are truly independent.",
    "Release fixtures shared by parallel subtests with `t.Cleanup`, not `defer`.",
    "Delete `tt := tt` copies in modules at `go 1.22` or later.",
    "Don't combine `t.Parallel` with process-wide changes such as `t.Setenv` or `t.Chdir` (they panic).",
    "Run `go test -race` in CI (where cgo is available) to catch sharing between parallel tests.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A parent test starts three subtests that each call `t.Parallel()`. When do their bodies (after the `t.Parallel()` call) run?',
      options: [
        'Immediately, one after another, inside each t.Run call',
        'After the parent test function returns',
        'After all other top-level tests in the package have finished',
        'Only when go test is run with -parallel',
      ],
      answer: 1,
      explanation: "A parallel subtest pauses and `t.Run` returns; paused subtests resume once the parent's function has returned, then run concurrently (up to `-parallel`, default GOMAXPROCS).",
    },
    {
      kind: 'findbug',
      prompt: 'All three parallel rows fail with "connection closed". Click the line responsible.',
      code: `func TestQueries(t *testing.T) {
	db := openTestDB(t)
	defer db.Close()
	for _, tt := range queries {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			if _, err := db.Query(tt.sql); err != nil {
				t.Fatal(err)
			}
		})
	}
}`,
      bugLines: [3],
      explanation: "The deferred `Close` runs when `TestQueries` returns, which is before the paused subtests resume. Use `t.Cleanup(func() { db.Close() })`.",
    },
    {
      kind: 'mcq',
      prompt: 'Your module\'s go.mod says `go 1.27`. Is `tt := tt` needed before `t.Run` in a parallel table test?',
      options: [
        'Yes, always',
        'No: since Go 1.22 each loop iteration has its own tt',
        'Only when -race is used',
        'Only for maps of test cases',
      ],
      answer: 1,
      explanation: "Per-iteration loop variables apply to modules whose `go` line is 1.22 or later. The copy is harmless but redundant.",
    },
  ],
  exercises: [
    {
      id: 'l3-table-tests-parallel-ex1',
      title: 'Close the store after the parallel rows',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`testMascots` opens a `Store`, runs three parallel subtests against it, and closes it. Every row fails with `store is closed`. Fix the test so the rows run in parallel against an open store **and** the store is still closed at the end (the grader checks that too).",
      ),
      starter: exerciseBody('defer s.Close()'),
      solution: exerciseBody('t.Cleanup(s.Close)'),
      hints: [
        "Read the failure: the store is already closed when the rows run. When does a `defer` in `testMascots` run, and when do paused parallel subtests resume?",
        "You need a teardown that waits for all subtests of `t`, not just for the function to return.",
        "`t.Cleanup(s.Close)` registers the close to run after the test and all its subtests have finished.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestMascotsFixed(t *testing.T) {
	var opened []*Store
	// Registered first, so it runs after your cleanups (they run last-in, first-out).
	t.Cleanup(func() {
		if len(opened) == 0 {
			t.Error("testMascots never opened a store")
		}
		for _, s := range opened {
			if !s.closed {
				t.Error("the store was never closed")
			}
		}
	})
	testMascots(t, func() *Store {
		s := OpenStore()
		opened = append(opened, s)
		return s
	})
}`,
      },
      expectedOutputDescription: '`TestMascotsFixed` and its three parallel subtests pass, and the store is closed afterwards.',
    },
  ],
  summary: [
    't.Parallel() lets tests run concurrently with other parallel tests; subtests pause until the parent function returns.',
    'A defer in the parent runs before paused parallel subtests; t.Cleanup runs after all of them.',
    'Go 1.22 gave each loop iteration its own variables (for go 1.22+ modules), so tt := tt is no longer needed.',
    'Parallel rows must not share unsynchronised mutable state; t.Setenv and t.Chdir panic in parallel tests.',
  ],
  furtherReading: [
    { title: 'Package testing: T.Parallel', url: 'https://pkg.go.dev/testing#T.Parallel', kind: 'package' },
    { title: 'Fixing For Loops in Go 1.22', url: 'https://go.dev/blog/loopvar-preview', kind: 'blog' },
    { title: 'Using Subtests and Sub-benchmarks', url: 'https://go.dev/blog/subtests', kind: 'blog' },
    { title: 'Go 1.22 release notes: language changes', url: 'https://go.dev/doc/go1.22#language', kind: 'official' },
  ],
  glossary: ['subtest', 'table-driven-test', 'test-helper', 'loop-variable', 'data-race', 'race-detector'],
  thinking: {
    model:
      'Calling `t.Parallel()` in a subtest says "pause me, and run me later alongside the others". The parent function finishes first, then the paused subtests run together. Anything the parent tears down with `defer` is already gone by then; `t.Cleanup` waits for them.',
    questions: [
      'Are the rows independent, or do they share mutable state (a map, a file, an env var)?',
      'When does each parallel subtest actually run relative to the parent\'s `defer` statements?',
      'Which fixtures must outlive all subtests, and are they released with `t.Cleanup`?',
      'Does the module\'s `go` line give per-iteration loop variables (1.22+)?',
      'Is the test slow enough for parallelism to matter at all?',
    ],
    approach: [
      'Make each row self-contained: its own inputs, its own temporary directory via `t.TempDir()`.',
      'Call `t.Parallel()` as the first line of the subtest.',
      'Register shared teardown with `t.Cleanup` on the parent, not `defer`.',
      'Run with `-race` and `-count=10` to shake out hidden sharing.',
    ],
    rulesOfThumb: [
      'Parallelize when rows are slow (I/O, sleeps) and independent; tiny CPU-bound rows gain nothing.',
      'Tests that call `t.Setenv` or `t.Chdir` cannot be parallel; they change process-wide state.',
      'In go 1.22+ modules, drop the old `tt := tt` line; it is noise now.',
    ],
    misconceptions: [
      {
        myth: 'Parallel subtests start running at the `t.Run` call.',
        reality: 'They pause at `t.Parallel()` and resume only after the parent test function returns, which is why a parent `defer` runs too early.',
      },
    ],
    models: ['run-it-in-your-head', 'one-owner-per-resource'],
  },
}
