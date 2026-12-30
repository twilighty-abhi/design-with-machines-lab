import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

const exampleCode = `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

type Inventory struct {
	mu    sync.Mutex
	stock int
}

func (inv *Inventory) Stock() int {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	return inv.stock
}

func (inv *Inventory) Take(n int) {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	inv.stock -= n
}

// TryTake checks and takes under one lock.
func (inv *Inventory) TryTake(n int) bool {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	if inv.stock < n {
		return false
	}
	inv.stock -= n
	return true
}

func main() {
	// Replay one unlucky interleaving of two buyers, step by step.
	inv := &Inventory{stock: 1}
	okA := inv.Stock() >= 1 // buyer A checks: 1 left
	okB := inv.Stock() >= 1 // buyer B checks before A acts
	if okA {
		inv.Take(1) // A takes the last item
	}
	if okB {
		inv.Take(1) // B takes an item that no longer exists
	}
	fmt.Println("check-then-act: stock =", inv.Stock())

	// The fix: check and act inside one critical section.
	inv2 := &Inventory{stock: 1}
	var sold atomic.Int32
	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() {
			if inv2.TryTake(1) {
				sold.Add(1)
			}
		})
	}
	wg.Wait()
	fmt.Println("TryTake: sold =", sold.Load(), "stock =", inv2.Stock())
}`

const INV = 'inv'
const heapInv = (stock: string, changed = false) => [{ id: INV, label: 'Inventory', fields: [{ name: 'mu', type: 'sync.Mutex', value: 'unlocked' }, { name: 'stock', type: 'int', value: stock, changed }] }]
const mainVars = (okA?: string, okB?: string, ch?: 'a' | 'b') => ({
  func: 'main',
  vars: [
    { name: 'inv', type: '*Inventory', value: '0xc000012080', pointsTo: INV },
    ...(okA === undefined ? [] : [{ name: 'okA', type: 'bool', value: okA, changed: ch === 'a' }]),
    ...(okB === undefined ? [] : [{ name: 'okB', type: 'bool', value: okB, changed: ch === 'b' }]),
  ],
})

export const lesson: Lesson = {
  id: 'l4-race-conditions',
  moduleId: 'l4-m23-race-conditions',
  title: 'Race conditions beyond data races',
  minutes: 12,
  glossary: ['race-condition', 'data-race', 'critical-section', 'compare-and-swap', 'race-detector'],
  objectives: [
    'Distinguish a race condition (wrong result depending on timing) from a data race (unsynchronized memory access)',
    'Spot check-then-act and read-modify-write sequences that break even when every access is locked',
    'Fix them by making the whole decision one critical section, or with compare-and-swap style APIs',
    'Know that the race detector cannot find race conditions that are not data races',
  ],
  skills: ['concurrency'],
  intro: md(
    "Removing every data race does not make a program correct. A **race condition** is any bug where the result depends on the timing or interleaving of goroutines. Data races are one kind; the other kind happens in code where every single access is properly locked, but the *sequence* of accesses isn't.",
    "The classic shape is **check-then-act**: \"if there is stock, take one\", \"if the key is missing, insert it\", \"if the file doesn't exist, create it\". Each step can be thread-safe, yet another goroutine can change the world between the check and the act. The decision is based on stale information.",
    "The fix is always the same idea: make the check and the act **one indivisible operation**. Put both inside one critical section, or use an API that does both at once (`TryTake`, `LoadOrStore`, `CompareAndSwap`, `O_EXCL` when creating files, a conditional `UPDATE ... WHERE` in SQL).",
  ),
  analogy: md(
    "Two shoppers look at the last pair of shoes on display; each sees \"1 in stock\" on the screen, each walks to the checkout. The screen was correct both times, and each checkout transaction was handled properly, yet the shop sold two pairs it didn't have. The fix isn't a more accurate screen; it's reserving the item at the moment you decide.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Check-then-act, replayed step by step',
        code: exampleCode,
        steps: [
          { line: 39, note: 'One item in stock. Every method of `Inventory` takes the mutex, so there is **no data race** anywhere in this program.', frames: [mainVars()], heap: heapInv('1', true) },
          { line: 40, note: 'Buyer A asks `Stock()` (locked read): 1. A decides to buy.', frames: [mainVars('true', undefined, 'a')], heap: heapInv('1') },
          { line: 41, note: 'Before A acts, buyer B asks `Stock()`: still 1. B decides to buy too. Both decisions are now based on the same snapshot.', frames: [mainVars('true', 'true', 'b')], heap: heapInv('1') },
          { line: 43, note: 'A calls `Take(1)` (locked write). Stock 0. Correct so far.', frames: [mainVars('true', 'true')], heap: heapInv('0', true) },
          { line: 46, note: 'B calls `Take(1)` based on its stale check. Stock −1: an oversell. Each call was safe; the **sequence** was not.', frames: [mainVars('true', 'true')], heap: heapInv('-1', true) },
          { line: 48, note: 'Prints `check-then-act: stock = -1`.', frames: [mainVars('true', 'true')], heap: heapInv('-1'), output: 'check-then-act: stock = -1\n' },
          { line: 30, note: 'The fix, `TryTake`: lock once, check and update **inside the same critical section**. No other goroutine can run `Stock`, `Take` or `TryTake` between the check and the act, so ten concurrent buyers produce exactly one sale.', frames: [mainVars('true', 'true')], heap: heapInv('-1'), output: 'check-then-act: stock = -1\n' },
        ],
      },
    },
    caption: md(
      "The two buyers are replayed one step at a time in a single goroutine, which is exactly an interleaving the scheduler is allowed to produce when they run concurrently. Replaying a bad interleaving deterministically like this is also a good way to write a regression test for a race condition. The address is illustrative.",
    ),
  },
  internals: md(
    "### Data race vs race condition",
    "- **Data race** (defined by the memory model): unsynchronized concurrent access to one memory location with at least one write. Undefined behavior. Detectable by the race detector when it happens during a run.\n- **Race condition** (a logic bug): the outcome depends on interleaving. It may involve no data race at all, as above. The race detector cannot see it, because every access is properly synchronized.",
    "Many bugs are both. Fixing the data race with finer-grained locks (lock inside `Stock`, lock inside `Take`) often just converts it into a race condition.",
    "### Common shapes",
    "- **Check-then-act**: `if !m.Has(k) { m.Set(k, v) }`; `if len(q) > 0 { q.Pop() }`; `os.Stat` then `os.Create`.\n- **Read-modify-write** across calls: `v := c.Get(); c.Set(v + 1)`.\n- **Lazy initialization**: `if x == nil { x = build() }` (use `sync.Once`).\n- **Ordering assumptions**: assuming goroutines start, run or finish in the order they were created; the spec gives no such order.\n- **Lost wakeups**: checking a condition, then starting to wait for a signal that was already sent.",
    "### Atomic APIs that exist for this",
    "- `sync.Map.LoadOrStore`, `LoadAndDelete`, `CompareAndSwap` / `CompareAndDelete` (Go 1.20).\n- `atomic.Int64.CompareAndSwap` and friends.\n- `os.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)`: create only if it doesn't exist, as one system call.\n- In SQL, `UPDATE items SET stock = stock - 1 WHERE id = $1 AND stock > 0` and check the rows affected.",
  ),
  deepDive: md(
    "### Designing APIs that can't be misused",
    "A type whose methods are each locked is often called \"thread-safe\", but if callers must combine methods to do anything useful, the type is only safe for trivial use. Expose the **operations callers actually need** as single methods: `TryTake(n)`, `GetOrCreate(key, fn)`, `Transfer(from, to, amount)`, rather than `Stock()` plus `Take()`.",
    "When callers truly need custom compound operations, let them pass a function that runs under the lock:",
    fence(`func (inv *Inventory) Update(fn func(stock int) int) {
	inv.mu.Lock()
	defer inv.mu.Unlock()
	inv.stock = fn(inv.stock)
}`),
    "Keep such callbacks short and never call back into the same type from inside them (that would deadlock on a non-reentrant `sync.Mutex`).",
    "### Testing race conditions",
    "Because they don't involve data races, `-race` won't help. Two techniques work: replay the specific bad interleaving deterministically (as in the example), or hammer the operation from many goroutines and check invariants (stock never negative, exactly one winner). `testing/synctest` (Go 1.25) helps make timing-dependent tests deterministic.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `check-then-act: stock = -1
TryTake: sold = 1 stock = 0`,
  },
  walkthrough: [
    { lines: [9, 24], text: "`Inventory` looks thread-safe: every method locks `mu`. There are no data races in this program." },
    { lines: [26, 35], text: "`TryTake` does the check and the update while holding the lock once: the check can't go stale before the act." },
    { lines: [38, 48], text: "We replay one legal interleaving of two buyers by hand: both check, then both take. Stock ends at −1. With real goroutines this happens only occasionally, which is what makes it dangerous." },
    { lines: [50, 62], text: "Ten goroutines race to buy the single item with `TryTake`. Whatever the scheduling, exactly one wins and stock ends at 0. The output is deterministic because it depends only on the invariant, not on which goroutine won." },
  ],
  mistakes: [
    {
      title: 'Insert-if-absent with separate Load and Store',
      wrong: `if _, ok := cache.Load(key); !ok {
	cache.Store(key, newSession()) // two goroutines can both get here
}
s, _ := cache.Load(key)`,
      right: `s, loaded := cache.LoadOrStore(key, newSession())
_ = loaded // true if another goroutine stored first`,
      explanation: "`sync.Map` methods are individually safe, but the pair isn't: two goroutines both miss and both store, and one overwrites the other's session. `LoadOrStore` does both under the hood. (It still calls `newSession()` before knowing whether it's needed; if construction is expensive, use a mutex-guarded map with the check and the creation under one lock.)",
    },
    {
      title: 'Splitting a critical section into two',
      wrong: `mu.Lock()
n := balance
mu.Unlock()

// ...decide...

mu.Lock()
balance = n - amount
mu.Unlock()`,
      right: `mu.Lock()
defer mu.Unlock()
if balance < amount {
	return ErrInsufficientFunds
}
balance -= amount`,
      explanation: "Releasing the lock between reading and writing lets another goroutine change `balance` in the gap, so the write is based on a stale value. Hold one lock for the whole read-decide-write sequence.",
    },
    {
      title: 'Checking for a file, then creating it',
      wrong: `if _, err := os.Stat(path); errors.Is(err, fs.ErrNotExist) {
	f, err := os.Create(path) // another process may have created it
}`,
      right: `f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
if errors.Is(err, fs.ErrExist) {
	// someone else won
}`,
      explanation: "Race conditions are not limited to goroutines: other processes share the file system too. A time-of-check to time-of-use (TOCTOU) gap like this is also a classic security bug. `O_EXCL` makes the operating system do the check and the creation atomically.",
    },
  ],
  bestPractices: [
    "Make each operation callers need a single method that holds the lock for its whole duration (`TryTake`, `GetOrCreate`, `Transfer`).",
    "Prefer atomic compound APIs: `LoadOrStore`, `CompareAndSwap`, `O_EXCL`, conditional SQL updates.",
    "Never release a lock between reading a value and writing a value derived from it.",
    "Test invariants under heavy concurrency and replay known-bad interleavings deterministically; `-race` alone is not enough.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Every method of a type locks the same mutex. `go test -race` reports nothing. Can the type still have concurrency bugs?',
      options: [
        'No: no data races means the code is correct',
        'Yes: callers that combine methods (check-then-act) can still hit race conditions the detector cannot see',
        'Only if the mutex is an RWMutex',
        'Only on machines with more than one CPU',
      ],
      answer: 1,
      explanation: "The race detector finds unsynchronized memory accesses. A race condition built from correctly synchronized steps is invisible to it.",
    },
    {
      kind: 'findbug',
      prompt: 'Usernames must be unique, but two concurrent sign-ups with the same name sometimes both succeed. `Exists` and `Add` each lock the store. Click the line where the decision goes stale.',
      code: `func (s *Server) SignUp(name string) error {
	if s.users.Exists(name) {
		return ErrNameTaken
	}
	hash := hashPassword(name)
	s.users.Add(name, hash)
	return nil
}`,
      bugLines: [2, 6],
      explanation: "Between the `Exists` check and the `Add`, another sign-up can add the same name. Provide one method, e.g. `AddIfAbsent(name, hash) bool`, that checks and inserts under one lock (or rely on a unique constraint in the database).",
    },
    {
      kind: 'mcq',
      prompt: 'Which change actually fixes `if c.Get() < limit { c.Inc() }` when `Get` and `Inc` are each atomic?',
      options: [
        'Mark the variable as volatile',
        'Call runtime.Gosched() between the check and the increment',
        'Replace it with one method that checks and increments in a single critical section or CAS loop',
        'Run the check twice',
      ],
      answer: 2,
      explanation: "Go has no `volatile`; yielding or re-checking only changes the odds. The check and the act must be one atomic step: a method that holds a lock for both, or a `CompareAndSwap` loop.",
    },
  ],
  exercises: [
    {
      id: 'l4-race-conditions-ex1',
      title: 'Unique registrations',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Registry.Register` must succeed for the first caller with a given name and return `ErrTaken` for everyone else. Each helper method locks the mutex, so there is no data race, but when many goroutines register the same name at once, several succeed.",
        "Fix `Register` so the check and the insert are one critical section. Keep the `validate` call (it simulates work done before inserting). The test registers `alice` from 50 goroutines and expects exactly one success. It runs under `go test -race`: on the starter the detector stays **silent** (every access is locked) while the test still fails with something like `19 successes and 31 ErrTaken, want 1 and 49`. That is the difference between a data race and a race condition, live.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"sync"
	"time"
)

var ErrTaken = errors.New("name taken")

type Registry struct {
	mu    sync.Mutex
	names map[string]bool
}

func NewRegistry() *Registry {
	return &Registry{names: map[string]bool{}}
}

func (r *Registry) has(name string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.names[name]
}

func (r *Registry) add(name string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.names[name] = true
}

func validate(name string) {
	time.Sleep(time.Millisecond) // pretend this checks a blocklist
}

func (r *Registry) Register(name string) error {
	if r.has(name) {
		return ErrTaken
	}
	validate(name)
	r.add(name)
	return nil
}

func main() {
	r := NewRegistry()
	fmt.Println(r.Register("alice"), r.Register("alice"))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"sync"
	"time"
)

var ErrTaken = errors.New("name taken")

type Registry struct {
	mu    sync.Mutex
	names map[string]bool
}

func NewRegistry() *Registry {
	return &Registry{names: map[string]bool{}}
}

func validate(name string) {
	time.Sleep(time.Millisecond) // pretend this checks a blocklist
}

func (r *Registry) Register(name string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.names[name] {
		return ErrTaken
	}
	validate(name)
	r.names[name] = true
	return nil
}

func main() {
	r := NewRegistry()
	fmt.Println(r.Register("alice"), r.Register("alice"))
}`,
      hints: [
        "The bug is the gap between `r.has(name)` and `r.add(name)`: another goroutine can register the same name in between.",
        "Lock `r.mu` once at the top of `Register` and `defer r.mu.Unlock()`.",
        "Inside the lock, read and write `r.names` directly. Don't call `has` or `add` from there: `sync.Mutex` is not reentrant, so they would deadlock.",
      ],
      check: {
        type: 'test',
        race: true,
        testCode: `package main

import (
	"errors"
	"sync"
	"sync/atomic"
	"testing"
)

func TestRegisterOnce(t *testing.T) {
	r := NewRegistry()
	var ok, taken atomic.Int32
	var wg sync.WaitGroup
	for range 50 {
		wg.Go(func() {
			err := r.Register("alice")
			switch {
			case err == nil:
				ok.Add(1)
			case errors.Is(err, ErrTaken):
				taken.Add(1)
			default:
				t.Errorf("unexpected error %v", err)
			}
		})
	}
	wg.Wait()
	if ok.Load() != 1 || taken.Load() != 49 {
		t.Fatalf("%d successes and %d ErrTaken, want 1 and 49", ok.Load(), taken.Load())
	}
	if err := r.Register("bob"); err != nil {
		t.Fatalf("Register(bob) = %v, want nil", err)
	}
}`,
      },
      expectedOutputDescription: '`TestRegisterOnce` passes.',
    },
    {
      id: 'l4-race-conditions-ex2',
      title: 'GetOrCreate with one constructor call per key',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `(*Sessions).GetOrCreate(user string) *Session`. If a session for `user` exists, return it. Otherwise call `newSession(user)` exactly **once** for that user, store it and return it.",
        "Concurrent callers asking for the same user must all get the **same pointer**, and `newSession` must never run twice for one user. The test hammers 3 users from 60 goroutines, under `go test -race`.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

type Session struct{ User string }

var created atomic.Int32

func newSession(user string) *Session {
	created.Add(1)
	return &Session{User: user}
}

type Sessions struct {
	mu sync.Mutex
	m  map[string]*Session
}

func (s *Sessions) GetOrCreate(user string) *Session {
	// TODO
	return nil
}

func main() {
	s := &Sessions{m: map[string]*Session{}}
	a, b := s.GetOrCreate("ann"), s.GetOrCreate("ann")
	fmt.Println(a == b, created.Load())
}`,
      solution: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

type Session struct{ User string }

var created atomic.Int32

func newSession(user string) *Session {
	created.Add(1)
	return &Session{User: user}
}

type Sessions struct {
	mu sync.Mutex
	m  map[string]*Session
}

func (s *Sessions) GetOrCreate(user string) *Session {
	s.mu.Lock()
	defer s.mu.Unlock()
	if sess, ok := s.m[user]; ok {
		return sess
	}
	sess := newSession(user)
	s.m[user] = sess
	return sess
}

func main() {
	s := &Sessions{m: map[string]*Session{}}
	a, b := s.GetOrCreate("ann"), s.GetOrCreate("ann")
	fmt.Println(a == b, created.Load())
}`,
      hints: [
        "The lookup, the creation and the insert must all happen under one `s.mu.Lock()`.",
        "Use the comma-ok form `sess, ok := s.m[user]` and return early when found.",
        "Otherwise create with `newSession(user)`, store it in `s.m[user]` and return it, still inside the lock.",
      ],
      check: {
        type: 'test',
        race: true,
        testCode: `package main

import (
	"sync"
	"testing"
)

func TestGetOrCreate(t *testing.T) {
	created.Store(0)
	s := &Sessions{m: map[string]*Session{}}
	users := []string{"ann", "bob", "cy"}
	got := make([]*Session, 60)
	var wg sync.WaitGroup
	for i := range 60 {
		wg.Go(func() {
			got[i] = s.GetOrCreate(users[i%3])
		})
	}
	wg.Wait()
	for i, sess := range got {
		if sess == nil || sess.User != users[i%3] {
			t.Fatalf("call %d returned %+v, want session for %s", i, sess, users[i%3])
		}
		if sess != got[i%3] {
			t.Fatalf("call %d got a different *Session for %s", i, users[i%3])
		}
	}
	if n := created.Load(); n != 3 {
		t.Fatalf("newSession ran %d times, want 3", n)
	}
}`,
      },
      expectedOutputDescription: '`TestGetOrCreate` passes.',
    },
  ],
  summary: [
    'A race condition is any timing-dependent bug; a data race is the specific case of unsynchronized memory access.',
    'Check-then-act and read-modify-write across separately locked calls are race conditions even with zero data races.',
    'Fix them by doing the check and the act in one critical section, or with atomic compound APIs (LoadOrStore, CompareAndSwap, O_EXCL).',
    'Design types around the operations callers need, not around getters and setters.',
    'The race detector cannot find race conditions; test invariants and replay bad interleavings.',
  ],
  furtherReading: [
    { title: 'sync.Map', url: 'https://pkg.go.dev/sync#Map', kind: 'package' },
    { title: 'The Go Memory Model', url: 'https://go.dev/ref/mem', kind: 'spec' },
    { title: 'Go blog: Share Memory By Communicating', url: 'https://go.dev/blog/codelab-share', kind: 'blog' },
  ],
  thinking: {
    model: 'A race condition is a decision made on information that is stale by the time you act on it. Locking each access is not enough: the check and the act must be one indivisible step, whether a single critical section, a CompareAndSwap, or an API like `LoadOrStore` or `O_EXCL`.',
    questions: [
      'Where does code read something, decide, then write based on what it read?',
      'Can another goroutine or process change the world in the gap between read and write?',
      'Is the decision inside one critical section or one atomic API call?',
      'Does the shared thing live outside the process (a file, a database row), where an in-process lock cannot help?',
    ],
    approach: [
      'Find every check-then-act and read-modify-write sequence.',
      'For each, ask what goes wrong if another actor runs in the gap.',
      'Collapse the sequence into one critical section, a CompareAndSwap, or an atomic API (`sync.Map.LoadOrStore`, `os.O_EXCL`, a unique constraint).',
      'Write a stress test with many goroutines hitting the same key so the window shows up.',
    ],
    rulesOfThumb: [
      '`-race` finds data races, not logic races; perfectly locked code can still race.',
      'State outside memory needs atomicity from the system that owns it: exclusive create, transactions, unique indexes.',
      "When code says 'if it doesn't exist, create it', look for the gap.",
    ],
    misconceptions: [
      {
        myth: 'If every access is under a lock, there are no races.',
        reality: 'There are no data races, but two separately locked steps can still interleave and produce a wrong result.',
      },
    ],
    models: ['invariants-first', 'assume-it-happens-twice'],
  },
}
