import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3d.ts'

const testFile = `package notes

import "testing"

func newTestStore(t *testing.T) *Store {
	t.Helper()
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() {
		s.Close()
		t.Log("cleanup: store closed")
	})
	return s
}

func TestStore(t *testing.T) {
	s := newTestStore(t)
	t.Run("save", func(t *testing.T) {
		t.Cleanup(func() { t.Log("cleanup: save") })
		if err := s.Save("todo", "buy milk"); err != nil {
			t.Fatal(err)
		}
	})
	t.Run("load", func(t *testing.T) {
		got, err := s.Load("todo")
		if err != nil || got != "buy milk" {
			t.Errorf("Load = %q, %v; want %q, nil", got, err, "buy milk")
		}
	})
	t.Log("TestStore body done")
}`

const o1 = '=== RUN   TestStore\n'
const o2 = o1 + '=== RUN   TestStore/save\n'
const o3 = o2 + '    notes_test.go:21: cleanup: save\n'
const o4 = o3 + '=== RUN   TestStore/load\n'
const o5 = o4 + '=== NAME  TestStore\n    notes_test.go:32: TestStore body done\n'
const o6 = o5 + '    notes_test.go:13: cleanup: store closed\n'
const o7 = o6 + `--- PASS: TestStore (0.00s)
    --- PASS: TestStore/save (0.00s)
    --- PASS: TestStore/load (0.00s)
PASS`

const dir = { name: 'dir', type: 'string', value: '"/tmp/TestStore123/001"' }
const sVar = (changed = false) => ({ name: 's', type: '*Store', value: '&{dir:/tmp/TestStore123/001}', changed })
const tTop = (cleanups: string[]) => ({ func: 'TestStore', vars: [{ name: 't', type: '*testing.T', value: 'TestStore' }, sVar()], deferred: cleanups })
const parentCleanups = ['remove TempDir', 'close store']

const storeCode = `// Store keeps notes as files in a directory.
type Store struct {
	dir    string
	closed bool
}

func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	return &Store{dir: dir}, nil
}

// Mode is read from the environment, like many real configuration settings.
func (s *Store) Mode() string { return os.Getenv("NOTES_MODE") }

func (s *Store) Save(name, text string) error {
	return os.WriteFile(filepath.Join(s.dir, name), []byte(text), 0o644)
}

func (s *Store) Close() error {
	s.closed = true
	return nil
}`

const exercise = (helper: string) => `package main

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

${storeCode}

${helper}

func main() {
	fmt.Println("run the tests")
}`

export const lesson: Lesson = {
  id: 'l3-fixtures-setup',
  moduleId: 'l3-m24-test-fixtures',
  title: 'Setup, cleanup and temporary state',
  minutes: 12,
  objectives: [
    'Create isolated per-test state with t.TempDir and helper constructors',
    'Register teardown with t.Cleanup and predict the order cleanups run in',
    'Change environment variables and the working directory safely with t.Setenv and t.Chdir',
    'Use t.Context for work that must stop when the test ends',
    'Know when TestMain is the right tool for package-wide setup',
  ],
  skills: ['testing'],
  intro: md(
    "Many tests need something set up first: a directory with files, a configured store, an environment variable, a server. That setup is the test's **fixture**. Done badly, fixtures leak between tests: a file from one test changes the result of the next, a forgotten environment variable makes tests pass only in a certain order.",
    "The `testing` package gives each test a set of tools that undo themselves: `t.TempDir()` creates a directory that is deleted afterwards, `t.Setenv` and `t.Chdir` restore what they changed, and `t.Cleanup(f)` lets your own helpers register teardown. The idiom is a helper like `newTestStore(t)` that builds the fixture, registers its cleanup, and returns it, so each test is one line of setup.",
  ),
  analogy: md(
    "A hotel room. Check-in gives you a clean room (`t.TempDir`) and the card says when it will be cleaned (`t.Cleanup`): after you **and everyone in your party** have checked out. You can rearrange the furniture (`t.Setenv`), and housekeeping puts it back. Nobody has to remember to tidy up, and the next guest never sees your mess.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Fixtures, subtests and cleanups in a real go test -v run',
        code: testFile,
        steps: [
          { line: 19, note: '`go test` calls `TestStore`. It immediately calls the helper.', frames: [{ func: 'TestStore', vars: [{ name: 't', type: '*testing.T', value: 'TestStore' }] }], output: o1 },
          { line: 7, note: '`t.TempDir()` creates a fresh, empty directory and registers a cleanup that removes it. The path is illustrative.', frames: [{ func: 'TestStore', vars: [{ name: 't', type: '*testing.T', value: 'TestStore' }], deferred: ['remove TempDir'] }, { func: 'newTestStore', vars: [{ name: 't', type: '*testing.T', value: 'TestStore' }, dir, { name: 's', type: '*Store', value: '&{dir:/tmp/TestStore123/001}', changed: true }] }], output: o1 },
          { line: 11, note: 'The helper registers its own cleanup **on the parent test\'s `t`**. Cleanups are shown under the test that owns them, in registration order.', frames: [{ func: 'TestStore', vars: [{ name: 't', type: '*testing.T', value: 'TestStore' }], deferred: parentCleanups }, { func: 'newTestStore', vars: [{ name: 't', type: '*testing.T', value: 'TestStore' }, dir, sVar()] }], output: o1 },
          { line: 15, note: 'The helper returns the ready store. Nothing has been torn down yet.', frames: [{ func: 'TestStore', vars: [{ name: 't', type: '*testing.T', value: 'TestStore' }, sVar(true)], deferred: parentCleanups }], output: o1 },
          { line: 21, note: 'Subtest `save` registers a cleanup on **its own** `t`.', frames: [tTop(parentCleanups), { func: 'TestStore/save', vars: [{ name: 't', type: '*testing.T', value: 'TestStore/save' }], deferred: ['log "cleanup: save"'] }], output: o2 },
          { line: 25, note: '`save` finishes, so its cleanup runs now: the log line appears before the next subtest starts.', frames: [tTop(parentCleanups)], output: o3 },
          { line: 27, note: 'Subtest `load` reads the file written by `save`: both use the parent\'s store and temp directory.', frames: [tTop(parentCleanups), { func: 'TestStore/load', vars: [{ name: 't', type: '*testing.T', value: 'TestStore/load' }, { name: 'got', type: 'string', value: '"buy milk"', changed: true }, { name: 'err', type: 'error', value: '<nil>' }] }], output: o4 },
          { line: 32, note: 'Back in the parent body. `-v` prints `=== NAME` because output switches back to `TestStore` after a subtest.', frames: [tTop(parentCleanups)], output: o5 },
          { line: 33, note: 'The parent function returns and all its subtests are complete, so its cleanups run **last-in, first-out**: first "close store" (registered second)...', frames: [{ func: 'TestStore', vars: [{ name: 't', type: '*testing.T', value: 'TestStore' }, sVar()], deferred: ['remove TempDir'] }], output: o6 },
          { line: 33, note: '...then the temp directory is removed. The test passes.', frames: [], output: o7 },
        ],
      },
    },
    caption: md(
      "A trace of the example below, with the output recorded from `go test -v` (Go 1.27.5). The temp directory path is illustrative. Watch when each cleanup runs: a subtest's cleanups run when that subtest ends; the parent's run after the parent and all its subtests, in reverse order of registration.",
    ),
  },
  internals: md(
    "### Documented behaviour (package testing)",
    "- `t.Cleanup(f)` registers `f` to run when the test (or subtest) **and all its subtests** complete. Cleanups run last added, first called. They run even if the test fails or calls `t.Fatal`.\n- `t.TempDir()` returns a new unique directory on every call and removes it when the test and its subtests complete. If creation fails, it calls `t.Fatal`.\n- `t.Setenv(k, v)` calls `os.Setenv` and restores the old value with `Cleanup`. `t.Chdir(dir)` (Go 1.24) does the same for the working directory. Both affect the whole process, so they **panic** in parallel tests or tests with parallel ancestors.\n- `t.Context()` (Go 1.24) returns a context that is canceled just before the cleanup functions are called, so goroutines started by the test can watch it and stop.",
    "### Why Cleanup beats defer in helpers",
    "A `defer` belongs to the function it is written in. A helper that defers `s.Close()` closes the store when the *helper* returns, before the test uses it. `t.Cleanup` attaches teardown to the *test*, so a helper can create a fixture and its teardown in one place.",
    "### TestMain",
    "If a test file defines `func TestMain(m *testing.M)`, the generated test binary calls it instead of running tests directly. It runs on the main goroutine and is the place for expensive, package-wide setup such as starting one database container for all tests. Call `m.Run()` and return (since Go 1.15 the wrapper passes `m.Run`'s result to `os.Exit` when `TestMain` returns). `flag.Parse` has not run yet when `TestMain` starts; call it yourself if your setup reads flags.",
  ),
  deepDive: md(
    "### A TestMain for shared setup",
    fence(`func TestMain(m *testing.M) {
	db, err := startTestDB() // expensive: once per package, not per test
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	testDB = db
	code := m.Run()
	db.Stop() // explicit, because os.Exit would skip deferred calls
	os.Exit(code)
}`),
    "Prefer per-test fixtures with `t.Cleanup` when they are cheap: they keep tests independent and parallel-friendly. Reach for `TestMain` only when setup is too slow to repeat, and keep the shared thing read-only or reset it between tests.",
    "### t.Context for background work",
    fence(`func TestWatcher(t *testing.T) {
	w := StartWatcher(t.Context(), t.TempDir()) // stops when the context is canceled
	t.Cleanup(w.Wait)                          // wait for its goroutine to exit
	// ...
}`),
    "The context is canceled before cleanups run, so `w.Wait` sees the cancellation and returns.",
  ),
  example: {
    runnable: false,
    filename: 'notes_test.go',
    notRunnableReason: 'This is a _test.go file run by `go test`. Its `-v` output, recorded with Go 1.27.5, is shown in the visual above.',
    code: testFile,
  },
  walkthrough: [
    { lines: [5, 6], text: "A fixture helper takes `t` and marks itself with `t.Helper()`, so a failure inside it is reported at the caller's line." },
    { lines: [7, 10], text: "`t.TempDir()` gives every call a new empty directory, so tests never see each other's files and nothing is left behind. Setup failures use `t.Fatalf`: the test cannot run without its fixture." },
    { lines: [11, 15], text: "The helper registers teardown with `t.Cleanup` and returns the store. Callers can't forget to close it, and it is closed only after the whole test, subtests included." },
    { lines: [18, 31], text: "One line of setup in the test. The subtests share the fixture; `save` has its own cleanup that runs as soon as `save` ends." },
    { lines: [32, 33], text: "When `TestStore` and its subtests are done, cleanups run in reverse order: the store closes, then `TempDir` deletes the directory." },
  ],
  mistakes: [
    {
      title: 'defer inside a fixture helper',
      wrong: `func newTestStore(t *testing.T) *Store {
	s, _ := Open(t.TempDir())
	defer s.Close() // runs when the helper returns
	return s
}`,
      right: `func newTestStore(t *testing.T) *Store {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}`,
      explanation: "The deferred `Close` runs before the caller ever uses the store. `t.Cleanup` ties teardown to the test's lifetime instead of the helper's.",
    },
    {
      title: 'Writing to fixed paths or leaking environment changes',
      wrong: `os.WriteFile("/tmp/notes-test/todo", data, 0o644)
os.Setenv("NOTES_MODE", "test")`,
      right: `dir := t.TempDir()
os.WriteFile(filepath.Join(dir, "todo"), data, 0o644)
t.Setenv("NOTES_MODE", "test")`,
      explanation: "A fixed path collides when tests (or two `go test` runs) execute at the same time, and leftover files change later results. `os.Setenv` leaks into every later test in the binary. `t.TempDir` and `t.Setenv` are isolated and undone automatically.",
    },
    {
      title: 't.Setenv in a parallel test',
      wrong: `func TestMode(t *testing.T) {
	t.Parallel()
	t.Setenv("NOTES_MODE", "test")
}`,
      right: `func TestMode(t *testing.T) {
	t.Setenv("NOTES_MODE", "test") // keep this test sequential
}`,
      explanation: "Environment variables are process-wide, so another parallel test would see the change. `t.Setenv` panics with `testing: test using t.Setenv, t.Chdir, or cryptotest.SetGlobalRandom can not use t.Parallel` (Go 1.27.5 wording). Better still, pass configuration in explicitly instead of reading the environment deep inside the code.",
    },
  ],
  bestPractices: [
    "Write `newTestX(t)` helpers that build a fixture, register `t.Cleanup`, and call `t.Helper()`.",
    "Use `t.TempDir()` for every file a test writes; never hard-code paths.",
    "Use `t.Setenv` and `t.Chdir` instead of their `os` versions, and keep those tests sequential.",
    "Give background goroutines `t.Context()` so they stop when the test ends.",
    "Use `TestMain` only for expensive package-wide setup, and remember `os.Exit` skips defers.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Cleanups and defers follow the same last-in, first-out rule. This program models a test that registers three cleanups with `defer` (cleanups behave the same way). What does it print?',
      code: `package main

import "fmt"

func test() {
	fmt.Println("start")
	defer fmt.Println("remove temp dir")
	defer fmt.Println("close store")
	defer fmt.Println("stop server")
	fmt.Println("body done")
}

func main() {
	test()
}`,
      answer: `start
body done
stop server
close store
remove temp dir`,
      explanation: "Last registered, first run. With `t.Cleanup` the same order applies, but the calls wait until the test and all its subtests are complete.",
    },
    {
      kind: 'mcq',
      prompt: 'A parent test registers a cleanup, then runs two subtests. When does the parent\'s cleanup run?',
      options: [
        'Immediately when t.Cleanup is called',
        'After the first subtest finishes',
        'After the parent function returns and both subtests are complete',
        'When the test binary exits',
      ],
      answer: 2,
      explanation: "Cleanups run when the test and all its subtests complete, including parallel subtests that resume after the parent function returns.",
    },
    {
      kind: 'findbug',
      prompt: 'Tests using this helper fail with "file already closed". Click the line with the bug.',
      code: `func openFixture(t *testing.T, name string) *os.File {
	t.Helper()
	f, err := os.Open(filepath.Join("testdata", name))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	return f
}`,
      bugLines: [7],
      explanation: "The `defer` closes the file when `openFixture` returns, so callers get a closed file. Use `t.Cleanup(func() { f.Close() })`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about `t.Context()` (Go 1.24) is correct?',
      options: [
        'It is canceled when the test calls t.Fatal and never otherwise',
        'It is canceled just before the test\'s Cleanup functions are called',
        'It is the same as context.Background()',
        'It has a deadline equal to -timeout',
      ],
      answer: 1,
      explanation: "The documentation says the context is canceled just before Cleanup-registered functions are called, so cleanups can wait for work that shuts down on `ctx.Done()`.",
    },
  ],
  exercises: [
    {
      id: 'l3-fixtures-setup-ex1',
      title: 'A self-cleaning store fixture',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Write the test helper `newTestStore(t)`. It must:",
        "1. open a `Store` in a fresh temporary directory (fail the test with `t.Fatalf` if `Open` fails);\n2. set the environment variable `NOTES_MODE` to `test` for the duration of the test only;\n3. close the store when the test is over, **not before**;\n4. call `t.Helper()`.",
        "The grader uses your helper inside a subtest, saves a file through the store, and then checks that afterwards the store is closed, the directory is gone and `NOTES_MODE` is unset again.",
      ),
      starter: exercise(`// newTestStore returns a Store for one test and tears it down afterwards.
func newTestStore(t *testing.T) *Store {
	// TODO: temp dir, NOTES_MODE=test, close after the test.
	return nil
}`),
      solution: exercise(`// newTestStore returns a Store for one test and tears it down afterwards.
func newTestStore(t *testing.T) *Store {
	t.Helper()
	t.Setenv("NOTES_MODE", "test")
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}`),
      hints: [
        "`t.TempDir()` gives you a directory that is deleted after the test; pass it to `Open`.",
        "`t.Setenv(\"NOTES_MODE\", \"test\")` restores the old value automatically.",
        "Close with `t.Cleanup(func() { s.Close() })`, not `defer`: a defer would run when the helper returns.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
)

func TestNewTestStore(t *testing.T) {
	os.Unsetenv("NOTES_MODE")
	var s *Store
	t.Run("use", func(t *testing.T) {
		s = newTestStore(t)
		if s == nil {
			t.Fatal("newTestStore returned nil")
		}
		if s.closed {
			t.Fatal("the store is already closed while the test is still running")
		}
		if got := s.Mode(); got != "test" {
			t.Errorf("NOTES_MODE = %q during the test, want %q", got, "test")
		}
		if err := s.Save("todo", "buy milk"); err != nil {
			t.Fatalf("Save: %v", err)
		}
		if _, err := os.Stat(filepath.Join(s.dir, "todo")); err != nil {
			t.Fatalf("saved file not found: %v", err)
		}
	})
	if s == nil {
		return
	}
	if !s.closed {
		t.Error("the store was not closed after the test")
	}
	if _, err := os.Stat(s.dir); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("directory %s still exists after the test (use t.TempDir)", s.dir)
	}
	if v, ok := os.LookupEnv("NOTES_MODE"); ok {
		t.Errorf("NOTES_MODE = %q after the test, want it unset (use t.Setenv)", v)
	}
}`,
      },
      expectedOutputDescription: '`TestNewTestStore` and its `use` subtest pass.',
    },
  ],
  summary: [
    'A fixture helper newTestX(t) builds state, registers t.Cleanup and returns it.',
    't.Cleanup runs after the test and all its subtests, last registered first; defer runs when the enclosing function returns.',
    't.TempDir, t.Setenv and t.Chdir (Go 1.24) undo themselves; the last two cannot be used in parallel tests.',
    't.Context (Go 1.24) is canceled just before cleanups run.',
    'TestMain(m *testing.M) is for expensive package-wide setup around m.Run().',
  ],
  furtherReading: [
    { title: 'Package testing: T.Cleanup', url: 'https://pkg.go.dev/testing#T.Cleanup', kind: 'package' },
    { title: 'Package testing: Main (TestMain)', url: 'https://pkg.go.dev/testing#hdr-Main', kind: 'package' },
    { title: 'Go 1.24 release notes: testing', url: 'https://go.dev/doc/go1.24#testingpkgtesting', kind: 'official' },
    { title: 'Go 1.14 release notes: testing (Cleanup)', url: 'https://go.dev/doc/go1.14#testingpkgtesting', kind: 'official' },
  ],
  glossary: ['go-test', 'test-helper', 'defer', 'context', 'testdata'],
  thinking: {
    model:
      'Every test should leave the world exactly as it found it. Think of each test as renting a clean room: it gets its own temporary directory, environment and context, and `t.Cleanup` hands the keys back when the test **and all its subtests** are done, last borrowed first returned.',
    questions: [
      'What state does this test create or change: files, env vars, working directory, goroutines, servers?',
      'Who undoes each change, and when does that run relative to subtests?',
      'Could two tests running at once collide on this state?',
      'Is this setup cheap enough to repeat per test, or truly package-wide?',
      'What stops background work started by the test when it ends?',
    ],
    approach: [
      'Wrap setup in a helper `newTestX(t)` that calls `t.Helper()`, builds the state and registers `t.Cleanup` for it.',
      'Use `t.TempDir()` for files, `t.Setenv` and `t.Chdir` for process state, and `t.Context()` for goroutines.',
      'Return the ready-to-use value so each test reads as one line of setup.',
      'Reach for `TestMain` only for expensive shared resources such as a database container, and still isolate data per test.',
    ],
    rulesOfThumb: [
      'Use `t.Cleanup`, not `defer`, inside fixture helpers; a `defer` fires when the helper returns, before the test uses the value.',
      'Never write to fixed paths like `/tmp/test.db`; parallel runs and leftovers will collide.',
      'Tests that change process-wide state (`Setenv`, `Chdir`) cannot be parallel.',
    ],
    misconceptions: [
      {
        myth: '`defer` in a helper keeps the resource alive for the test.',
        reality: 'It runs as soon as the helper returns, so the test receives an already-closed resource. `t.Cleanup` ties the lifetime to the test instead.',
      },
    ],
    models: ['one-owner-per-resource', 'blast-radius', 'run-it-in-your-head'],
  },
}
