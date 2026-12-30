import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import (
	"fmt"
	"sync"
)

type Counter struct {
	mu sync.Mutex
	n  int
}

func main() {
	a := Counter{}
	a.mu.Lock()
	b := a
	fmt.Println(b.mu.TryLock())
	a.n++
	a.mu.Unlock()
	fmt.Println(a.n, b.n, b.mu.TryLock())
}`

const cv = (name: string, mu: string, n: number, addr: string, changed = false) => ({ name, type: 'Counter', value: `{mu: ${mu}, n: ${n}}`, addr, changed: changed || undefined })
const A = '0xc000012080'
const B = '0xc000012098'

export const lesson: Lesson = {
  id: 'l2-copy-safety',
  moduleId: 'l2-m12-value-pointer-semantics',
  title: 'Types that must not be copied',
  minutes: 10,
  glossary: ['copylocks', 'go-vet', 'mutex', 'waitgroup', 'value-receiver'],
  objectives: [
    'Explain why copying a `sync.Mutex` (or a struct containing one) after first use is a bug',
    'List the standard library types that must not be copied and how each fails',
    'Read `go vet` copylocks reports for assignments, parameters, calls and range variables',
    'Design types that cannot be copied by accident (pointer receivers, `*T` constructors, `noCopy`)',
  ],
  skills: ['concurrency', 'fundamentals'],
  intro: md(
    "Go copies values freely: assignment, function arguments, range variables and returns all copy. For most types that is harmless. For a few, it is a bug. A `sync.Mutex` is a small struct holding the lock's **state**. Copy it and you get a second, independent lock that starts in whatever state the original was in: possibly locked, with nobody ever going to unlock it, and protecting nothing the original protects.",
    "The package docs say it directly: \"A Mutex must not be copied after first use.\" The same applies to `sync.RWMutex`, `sync.WaitGroup`, `sync.Once`, `sync.Cond`, the `sync/atomic` types such as `atomic.Int64`, and to any struct that contains one of them.",
    "The compiler doesn't stop you, because copying is legal. Instead `go vet`'s **copylocks** check finds copies of lock-like values, and a few types (like `strings.Builder`) check at run time.",
  ),
  analogy: md(
    "A mutex is the single key to a meeting room. Photocopying the key doesn't give you a second key to *that* room; it gives you a key-shaped picture. If you copy it while the room is occupied, the picture says \"occupied\" forever. Two people each holding their own \"key\" will both walk into the room, which is exactly what the lock was meant to prevent.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Copying a locked mutex',
        code: traceCode,
        steps: [
          { line: 14, note: '`a` is a zero `Counter`: its mutex is unlocked and ready to use.', frames: [{ func: 'main', vars: [cv('a', 'unlocked', 0, A, true)] }] },
          { line: 15, note: '`a.mu.Lock()` changes the state stored **inside** `a`.', frames: [{ func: 'main', vars: [cv('a', 'locked', 0, A, true)] }] },
          { line: 16, note: '`b := a` copies the struct, mutex state included. `b.mu` is a different mutex, already locked. (`go vet` flags this line.)', frames: [{ func: 'main', vars: [cv('a', 'locked', 0, A), cv('b', 'locked', 0, B, true)] }] },
          { line: 17, note: '`b.mu.TryLock()` fails: `b`\'s copy is locked, and nothing will ever unlock it. A plain `Lock()` here would block forever.', frames: [{ func: 'main', vars: [cv('a', 'locked', 0, A), cv('b', 'locked', 0, B)] }], output: 'false\n' },
          { line: 18, note: 'Updating `a.n` doesn\'t touch `b`: they are separate counters guarded by separate locks.', frames: [{ func: 'main', vars: [cv('a', 'locked', 1, A, true), cv('b', 'locked', 0, B)] }], output: 'false\n' },
          { line: 19, note: 'Unlocking `a.mu` has no effect on `b.mu`.', frames: [{ func: 'main', vars: [cv('a', 'unlocked', 1, A, true), cv('b', 'locked', 0, B)] }], output: 'false\n' },
          { line: 20, note: '`b.mu` is still stuck in the locked state it was copied with.', frames: [{ func: 'main', vars: [cv('a', 'unlocked', 1, A), cv('b', 'locked', 0, B)] }], output: 'false\n1 0 false\n' },
        ],
      },
    },
    caption: md(
      "The mutex state lives in the struct's own memory, so a copy duplicates the state, not the lock. This program compiles and runs (output shown), but `go vet` reports `assignment copies lock value to b`. Mutex state is shown as locked/unlocked; the real `sync.Mutex` holds an internal state word and semaphore. Addresses are illustrative.",
    ),
  },
  internals: md(
    "### Documented rules",
    "- `sync.Mutex`, `RWMutex`, `WaitGroup`, `Once`, `Cond`, `Map`, `Pool`: \"must not be copied after first use\".\n- `sync/atomic` types (`atomic.Int64`, `atomic.Bool`, `atomic.Pointer[T]`...) must not be copied either; they contain a `noCopy` marker.\n- `strings.Builder`: \"Do not copy a non-zero Builder.\" It checks at run time and panics.\n- `bytes.Buffer`: copying is not detected, but the copy shares the underlying byte slice, so the two buffers corrupt each other's view.\n- Copying the **zero value** before first use is allowed, which is why `var mu sync.Mutex` fields in a struct returned by value from a constructor are technically fine, but fragile.",
    "### How go vet finds copies",
    "The `copylocks` analyzer flags any copy of a value whose type has `Lock` and `Unlock` methods on its pointer type (directly or in a field). Recorded with Go 1.27.5:",
    fence(`main.go:14:13: show passes lock by value: play.Stats contains sync.Mutex
main.go:18:7: assignment copies lock value to t: play.Stats contains sync.Mutex
main.go:20:9: range var x copies lock: play.Stats contains sync.Mutex
main.go:23:19: call of show copies lock value: play.Stats contains sync.Mutex
main.go:25:8: assignment copies lock value to w2: sync.WaitGroup contains sync.noCopy`, 'text'),
    "`sync.WaitGroup` and the atomic types have no `Lock` method of their own, so they embed `noCopy`, an empty struct with no-op `Lock`/`Unlock` methods that exists only to trigger this check. Note that `go test` runs only a subset of vet checks; copylocks is **not** in it, so run `go vet ./...` explicitly (most editors and CI setups do).",
    "### Runtime detection",
    "`strings.Builder` remembers its own address on first write and panics if a copy is used (recorded):",
    fence(`panic: strings: illegal use of non-zero Builder copied by value`, 'text'),
  ),
  deepDive: md(
    "### Making your own type uncopyable",
    "If your type has the same \"one identity\" property (a connection, a pool, a ring buffer with a lock), add a `noCopy` field. It costs zero bytes and makes vet catch copies:",
    fence(`type noCopy struct{}

func (*noCopy) Lock()   {}
func (*noCopy) Unlock() {}

type Conn struct {
	_  noCopy
	id int
}

// d := *c   →   vet: assignment copies lock value to d: play.Conn contains play.noCopy`),
    "### Design checklist",
    "- Constructor returns `*T`; document \"must not be copied after first use\" or rely on `noCopy`.\n- All methods use pointer receivers.\n- Store such values as `*T` in slices and maps, or index into `[]T` (never range by value).\n- Don't put them in structs with value semantics. If a value type needs synchronization, it probably wants pointer semantics instead.",
    "### Embedding a mutex",
    "Embedding `sync.Mutex` in a struct promotes `Lock` and `Unlock` into the struct's public API. Prefer a named, unexported field (`mu sync.Mutex`) so callers can't lock your internals.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"maps"
	"sync"
	"sync/atomic"
)

type Stats struct {
	mu     sync.Mutex
	counts map[string]int
	total  atomic.Int64
}

func NewStats() *Stats {
	return &Stats{counts: make(map[string]int)}
}

func (s *Stats) Record(key string) {
	s.total.Add(1)
	s.mu.Lock()
	defer s.mu.Unlock()
	s.counts[key]++
}

func (s *Stats) Snapshot() map[string]int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return maps.Clone(s.counts)
}

func report(s *Stats) string {
	return fmt.Sprintf("total=%d a=%d", s.total.Load(), s.Snapshot()["a"])
}

func main() {
	shards := []*Stats{NewStats(), NewStats()}
	var wg sync.WaitGroup
	for i := range 100 {
		wg.Go(func() { shards[i%2].Record("a") })
	}
	wg.Wait()

	for _, s := range shards {
		fmt.Println(report(s))
	}

	snap := shards[0].Snapshot()
	snap["a"] = -1
	fmt.Println(shards[0].Snapshot()["a"])

	shards[1].mu.Lock()
	fmt.Println(shards[1].mu.TryLock())
	shards[1].mu.Unlock()
	fmt.Println(shards[1].mu.TryLock())
	shards[1].mu.Unlock()
}`,
    expectedOutput: `total=50 a=50
total=50 a=50
50
false
true`,
  },
  walkthrough: [
    { lines: [10, 18], text: "`Stats` holds a mutex and an atomic counter, so it must not be copied. The constructor returns `*Stats`, steering every user toward sharing one instance." },
    { lines: [20, 31], text: "Pointer receivers only. `Snapshot` copies the **data** (`maps.Clone`) while holding the lock, never the lock itself." },
    { lines: [33, 35], text: "Helpers take `*Stats`. A `Stats` parameter would copy the mutex (vet: \"passes lock by value\")." },
    { lines: [38, 43], text: "The slice holds pointers, so the goroutines update the shared instances, 50 records each." },
    { lines: [45, 47], text: "Ranging over `[]*Stats` copies pointers, not structs: safe. Ranging over a `[]Stats` by value would be flagged." },
    { lines: [49, 51], text: "Callers get an independent copy of the counts; modifying it doesn't affect the original." },
    { lines: [53, 57], text: "`TryLock` (Go 1.18) shows the state: it fails while locked and succeeds after `Unlock`. The state lives inside the one shared mutex." },
  ],
  mistakes: [
    {
      title: 'Passing a struct with a mutex by value',
      wrong: `func show(s Stats) int { return s.n }

fmt.Println(show(stats))`,
      right: `func show(s *Stats) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.n
}`,
      explanation: md(
        "The call copies the mutex (and races with goroutines writing `stats`). vet reports both the declaration and the call:",
        fence(`main.go:14:13: show passes lock by value: play.Stats contains sync.Mutex
main.go:23:19: call of show copies lock value: play.Stats contains sync.Mutex`, 'text'),
      ),
    },
    {
      title: 'Ranging by value over a slice of lockable structs',
      wrong: `for _, s := range allStats { // copies each Stats
	s.Record("x")              // records into a copy
}`,
      right: `for i := range allStats {
	allStats[i].Record("x")
}
// or store []*Stats`,
      explanation: md(
        "Each iteration copies the struct, lock included, and updates are lost. vet:",
        fence(`main.go:20:9: range var x copies lock: play.Stats contains sync.Mutex`, 'text'),
      ),
    },
    {
      title: 'Copying a strings.Builder after writing',
      wrong: `var b strings.Builder
b.WriteString("x")
c := b
c.WriteString("y")`,
      right: `var b strings.Builder
b.WriteString("x")
s := b.String() // copy the result, not the builder`,
      explanation: md(
        "vet does **not** catch this one (Builder has no Lock method), but the Builder checks at run time:",
        fence(`panic: strings: illegal use of non-zero Builder copied by value`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Treat any struct containing a `sync` or `sync/atomic` type as an entity: `*T` constructors, pointer receivers, `*T` parameters.",
    "Keep mutexes as unexported named fields, next to the data they guard; don't embed them in exported types.",
    "Copy data out (clone maps and slices) rather than copying the guarded struct.",
    "Run `go vet ./...` in CI; `go test` alone does not run copylocks.",
    "Add a `noCopy` field to your own types that must keep a single identity.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which statement does `go vet` copylocks flag, given `type Job struct{ wg sync.WaitGroup }`?',
      options: [
        '`j := &Job{}`',
        '`func run(j *Job) {}`',
        '`k := *j` where `j` is a `*Job`',
        '`jobs := []*Job{j}`',
      ],
      answer: 2,
      explanation: "Dereferencing and assigning copies the struct, including the `WaitGroup` (which contains `noCopy`). The other forms only copy pointers.",
    },
    {
      kind: 'predict',
      prompt: 'One goroutine, three mutexes, and no copies. What does this print?',
      code: `package main

import (
	"fmt"
	"sync"
)

type Box struct {
	mu sync.Mutex
	v  int
}

func main() {
	var a Box
	b := &a
	b.mu.Lock()
	fmt.Println(a.mu.TryLock())
	b.mu.Unlock()
	var c Box
	c.mu.Lock()
	d := &Box{}
	fmt.Println(d.mu.TryLock(), c.mu.TryLock())
}`,
      answer: `false
true false`,
      explanation: "`b` points at `a`, so locking `b.mu` locks `a.mu`: `TryLock` fails. `d` is a fresh, unlocked box, so its `TryLock` succeeds; `c.mu` is locked, so its `TryLock` fails. Only pointers are copied here, so `go vet` has nothing to report.",
    },
    {
      kind: 'findbug',
      prompt: 'Requests are counted on a copy and the totals stay at zero. Click the line that copies the lock.',
      code: `type Server struct {
	mu   sync.Mutex
	hits int
}

func (s *Server) Hit() {
	s.mu.Lock()
	s.hits++
	s.mu.Unlock()
}

func handleAll(servers []Server) {
	for _, s := range servers {
		s.Hit()
	}
}`,
      bugLines: [13],
      explanation: "`s` is a copy of each `Server` (mutex included); `Hit` updates the copy. Use `for i := range servers { servers[i].Hit() }` or a `[]*Server`. vet reports `range var s copies lock`.",
    },
  ],
  exercises: [
    {
      id: 'l2-copy-safety-ex1',
      title: 'Fix the fleet meters',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "A `Fleet` holds several `Meter`s; `AddAll` adds to every meter and is called from many goroutines. The test runs 40 concurrent `AddAll(1)` calls on a fleet of 3 meters and expects every meter to read 40. The starter has **two** copy bugs. Find and fix them (keep `meters []Meter` as the storage).",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

type Meter struct {
	mu    sync.Mutex
	total int
}

func (m Meter) Add(n int) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.total += n
}

func (m *Meter) Total() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.total
}

type Fleet struct {
	meters []Meter
}

func (f *Fleet) AddAll(n int) {
	for _, m := range f.meters {
		m.Add(n)
	}
}

func main() {
	f := &Fleet{meters: make([]Meter, 3)}
	f.AddAll(5)
	fmt.Println(f.meters[0].Total())
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

type Meter struct {
	mu    sync.Mutex
	total int
}

func (m *Meter) Add(n int) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.total += n
}

func (m *Meter) Total() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.total
}

type Fleet struct {
	meters []Meter
}

func (f *Fleet) AddAll(n int) {
	for i := range f.meters {
		f.meters[i].Add(n)
	}
}

func main() {
	f := &Fleet{meters: make([]Meter, 3)}
	f.AddAll(5)
	fmt.Println(f.meters[0].Total())
}`,
      hints: [
        "Run `go vet` on the starter in your head: which lines copy a `Meter`?",
        "`Add` has a value receiver, so it locks and updates a copy.",
        "`range f.meters` with a value variable copies each meter; loop by index and call `f.meters[i].Add(n)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"testing"
)

func TestFleet(t *testing.T) {
	f := &Fleet{meters: make([]Meter, 3)}
	var wg sync.WaitGroup
	for range 40 {
		wg.Go(func() { f.AddAll(1) })
	}
	wg.Wait()
	for i := range f.meters {
		if got := f.meters[i].Total(); got != 40 {
			t.Fatalf("meter %d = %d, want 40", i, got)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestFleet` passes.',
    },
  ],
  summary: [
    'Copying a mutex copies its state, not the lock: the copy protects nothing and may be stuck locked.',
    'sync types, sync/atomic types and strings.Builder must not be copied after first use; bytes.Buffer copies share data.',
    'go vet copylocks flags copies via assignment, parameters, calls, returns and range variables; go test does not run it.',
    'Give such types pointer semantics: *T constructors, pointer receivers, []*T or indexed access.',
    'Use a zero-size noCopy field to make your own types vet-protected.',
  ],
  furtherReading: [
    { title: 'Package sync: Mutex', url: 'https://pkg.go.dev/sync#Mutex', kind: 'package' },
    { title: 'copylock analyzer', url: 'https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/copylock', kind: 'package' },
    { title: 'strings.Builder', url: 'https://pkg.go.dev/strings#Builder', kind: 'package' },
    { title: 'cmd/vet documentation', url: 'https://pkg.go.dev/cmd/vet', kind: 'official' },
  ],
  thinking: {
    model:
      'Some structs are not data but a live mechanism (a lock, a wait counter, a one-shot flag), and copying one clones a snapshot of its gears instead of the machine. Once a type contains such a field, every hidden copy in the language (assignment, argument, return, range variable) becomes a potential bug.',
    questions: [
      'Does this struct contain, at any depth, a `sync` type, a `sync/atomic` type or a `strings.Builder`?',
      'Where could it be copied without me noticing: parameters, returns, range variables, interface conversions?',
      'Does every method use a pointer receiver?',
      'Is it stored in collections as `[]*T` or accessed by index?',
      'Does `go vet` run in CI, since `go test` does not run copylocks?',
    ],
    approach: [
      'Mark every type that embeds or contains a no-copy field, directly or through another struct.',
      'Give those types pointer semantics: a `*T` constructor, pointer receivers, `*T` parameters.',
      'Replace `for _, v := range items` with indexed access or a `[]*T` slice.',
      'Run `go vet ./...` and fix every copylocks report.',
      'For your own no-copy types without a lock inside, add a zero-size `noCopy` field so vet can protect them.',
    ],
    rulesOfThumb: [
      'A mutex goes next to the data it guards, and the struct holding both is always used through a pointer.',
      'If a value receiver method touches `mu`, it locked a copy; that lock protects nothing.',
      'Copying before first use is technically allowed, but a rule of "never copy" is easier to keep than "never copy after first use".',
      'Make `go vet` a required CI step; copylocks bugs rarely show up in tests.',
    ],
    misconceptions: [
      {
        myth: 'Copying a struct with a mutex gives both copies the same lock.',
        reality: 'Each copy gets its own independent lock state, so the two guard nothing together, and a copy taken while locked may stay locked forever.',
      },
      {
        myth: 'If it compiles and tests pass, copying is fine.',
        reality: 'The compiler allows the copy, and `go test` does not run the copylocks check; only `go vet` reports it.',
      },
    ],
    models: ['one-owner-per-resource', 'invariants-first'],
  },
}
