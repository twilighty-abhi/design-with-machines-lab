import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

const relockCode = `package main

import (
	"fmt"
	"sync"
)

type Counter struct {
	mu sync.Mutex
	n  int
}

func (c *Counter) Inc() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.n++
}

func (c *Counter) IncTwice() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.Inc() // locks c.mu again: blocks forever
	c.Inc()
}

func main() {
	var c Counter
	c.Inc()
	fmt.Println("n =", c.n)
	c.IncTwice()
	fmt.Println("never printed")
}`

const cAddr = '0xc000012080'

export const lesson: Lesson = {
  id: 'l4-mutex-pitfalls',
  moduleId: 'l4-m18-mutex',
  title: 'Mutex pitfalls',
  minutes: 12,
  objectives: [
    'Recognize copied locks and read `go vet` copylocks reports',
    'Avoid self-deadlock from re-locking a non-reentrant mutex, using `...Locked` helpers',
    'Keep slow work (I/O, callbacks, channel operations) out of critical sections with the snapshot pattern',
    'Know when `TryLock` is appropriate (rarely) and why embedding `sync.Mutex` in exported types leaks the lock',
  ],
  skills: ['concurrency'],
  intro: md(
    "`sync.Mutex` has only three methods, yet mutex bugs are among the most common concurrency bugs in Go code. Almost all of them come from four mistakes: the mutex gets **copied**, so two goroutines lock different locks; a goroutine **locks twice** and waits for itself; the lock is **held too long**, around I/O or calls into unknown code; or the lock leaks into a type's **public API**.",
    "None of these is caught by the compiler. One is caught by `go vet`; the others show up as hangs, latency spikes or wrong answers in production. This lesson shows what each looks like and the standard pattern that avoids it.",
  ),
  analogy: md(
    "Photocopying the restroom key gives everyone a key that opens nothing useful: each copy is its own lock. Re-locking is walking out to get the key while you're inside holding it. Holding the lock across I/O is taking a phone call in the restroom while the queue grows outside.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Re-locking a mutex you already hold',
        code: relockCode,
        steps: [
          {
            line: 27,
            note: '`c` is a zero `Counter`. The mutex state is shown symbolically as locked/unlocked (the real struct holds internal state words).',
            frames: [{ func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{mu: unlocked, n: 0}', addr: cAddr, changed: true }] }],
          },
          {
            line: 14,
            note: '`c.Inc()` locks `c.mu`. Nobody else holds it, so `Lock` returns at once.',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{mu: locked, n: 0}', addr: cAddr, changed: true }] },
              { func: '(*Counter).Inc', vars: [{ name: 'c', type: '*Counter', value: cAddr, pointsTo: cAddr }], deferred: ['c.mu.Unlock()'] },
            ],
          },
          {
            line: 16,
            note: '`c.n++` inside the critical section. When `Inc` returns, the deferred `Unlock` runs.',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{mu: locked, n: 1}', addr: cAddr, changed: true }] },
              { func: '(*Counter).Inc', vars: [{ name: 'c', type: '*Counter', value: cAddr, pointsTo: cAddr }], deferred: ['c.mu.Unlock()'] },
            ],
          },
          {
            line: 29,
            note: 'Back in main, the mutex is unlocked again. Prints `n = 1`.',
            frames: [{ func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{mu: unlocked, n: 1}', addr: cAddr, changed: true }] }],
            output: 'n = 1\n',
          },
          {
            line: 20,
            note: '`IncTwice` locks `c.mu` and defers the unlock. The unlock will only run when `IncTwice` returns.',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{mu: locked, n: 1}', addr: cAddr, changed: true }] },
              { func: '(*Counter).IncTwice', vars: [{ name: 'c', type: '*Counter', value: cAddr, pointsTo: cAddr }], deferred: ['c.mu.Unlock()'] },
            ],
            output: 'n = 1\n',
          },
          {
            line: 22,
            note: '`IncTwice` calls `Inc` while still holding the lock.',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{mu: locked, n: 1}', addr: cAddr }] },
              { func: '(*Counter).IncTwice', vars: [{ name: 'c', type: '*Counter', value: cAddr, pointsTo: cAddr }], deferred: ['c.mu.Unlock()'] },
            ],
            output: 'n = 1\n',
          },
          {
            line: 14,
            note: '`Inc` calls `c.mu.Lock()`. The mutex is held, by this very goroutine, and Go mutexes are not reentrant: the goroutine parks, waiting for an `Unlock` that can only run after it returns.',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{mu: locked, n: 1}', addr: cAddr }] },
              { func: '(*Counter).IncTwice', vars: [{ name: 'c', type: '*Counter', value: cAddr, pointsTo: cAddr }], deferred: ['c.mu.Unlock()'] },
              { func: '(*Counter).Inc', vars: [{ name: 'c', type: '*Counter', value: cAddr, pointsTo: cAddr }] },
            ],
            output: 'n = 1\n',
          },
          {
            line: 14,
            note: 'main is the only goroutine and it is blocked, so the runtime aborts with a deadlock error. The goroutine dump shows it in state `[sync.Mutex.Lock]`, in `Inc` called from `IncTwice`.',
            frames: [
              { func: 'main', vars: [{ name: 'c', type: 'Counter', value: '{mu: locked, n: 1}', addr: cAddr }] },
              { func: '(*Counter).IncTwice', vars: [{ name: 'c', type: '*Counter', value: cAddr, pointsTo: cAddr }], deferred: ['c.mu.Unlock()'] },
              { func: '(*Counter).Inc', vars: [{ name: 'c', type: '*Counter', value: cAddr, pointsTo: cAddr }] },
            ],
            output: 'n = 1\nfatal error: all goroutines are asleep - deadlock!\n\ngoroutine 1 [sync.Mutex.Lock]:\n',
          },
        ],
      },
    },
    caption: md(
      "A hand-written trace of a real program (output verified with Go 1.27). Addresses are illustrative. Note the deferred `Unlock` waiting in `IncTwice`'s frame: it can only run after `Inc` returns, and `Inc` can only return after it gets the lock.",
    ),
  },
  internals: md(
    "### Copying a lock",
    "A `sync.Mutex` is a plain struct value. Copying it copies its current state into an **independent** lock. A value receiver, passing a struct by value, assigning it, or ranging over a slice of such structs all make copies. Goroutines then lock different mutexes and nothing is protected; or a copy taken while locked is born locked and blocks forever. The sync docs say a Mutex \"must not be copied after first use\". `go vet`'s **copylocks** analyzer finds these copies; here is its real output for a `Counter` with a value-receiver `Inc` and a `show(c Counter)` function:",
    fence(`main.go:13:9: Inc passes lock by value: play.Counter contains sync.Mutex
main.go:19:13: show passes lock by value: play.Counter contains sync.Mutex
main.go:26:7: call of show copies lock value: play.Counter contains sync.Mutex
main.go:27:7: assignment copies lock value to d: play.Counter contains sync.Mutex
main.go:30:9: range var x copies lock: play.Counter contains sync.Mutex`, 'text'),
    "The same applies to `RWMutex`, `WaitGroup`, `Once`, `Cond` and the `sync/atomic` types. The rule of thumb: a type that contains a lock is used through a **pointer**, and all its methods have pointer receivers.",
    "### Re-locking",
    "Go mutexes are not reentrant by design: the Go team's view is that needing reentrancy means the invariants of your critical sections are unclear. The standard fix is to split each operation into a public method that locks and an unexported helper, named with a `Locked` suffix, that assumes the lock is held. Public methods call helpers; helpers never call public methods.",
    "### Holding a lock too long",
    "Everything inside a critical section is serialized. A network call, a disk write, a channel send, or a callback into user code inside the lock makes every other goroutine wait for it, and a callback that tries to take the same lock deadlocks. The **snapshot pattern** avoids it: lock, copy what you need, unlock, then do the slow work on the copy.",
    "### TryLock",
    "`TryLock` (Go 1.18) locks only if the mutex is free and reports whether it did. Its docs warn that correct uses are rare and that using it \"is often a sign of a deeper problem\". Legitimate uses are things like skipping an optional background refresh if one is already running. Never spin on it in a loop.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
	"sync"
	"time"
)

// Store is safe for concurrent use. mu guards data.
type Store struct {
	mu   sync.Mutex
	data map[string]int
}

// Set and SetMany lock; setLocked assumes the caller holds mu.
func (s *Store) Set(k string, v int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.setLocked(k, v)
}

func (s *Store) SetMany(kv map[string]int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for k, v := range kv {
		s.setLocked(k, v) // calling s.Set here would deadlock
	}
}

func (s *Store) setLocked(k string, v int) {
	if s.data == nil {
		s.data = map[string]int{}
	}
	s.data[k] = v
}

// Report copies the data under the lock, then does the slow part unlocked.
func (s *Store) Report() string {
	s.mu.Lock()
	snap := maps.Clone(s.data)
	s.mu.Unlock()

	time.Sleep(20 * time.Millisecond) // pretend: write to disk or network
	var parts []string
	for _, k := range slices.Sorted(maps.Keys(snap)) {
		parts = append(parts, fmt.Sprintf("%s=%d", k, snap[k]))
	}
	return strings.Join(parts, " ")
}

func main() {
	s := &Store{} // always share a *Store: copying would copy the mutex
	s.Set("a", 1)
	s.SetMany(map[string]int{"b": 2, "c": 3})

	fmt.Println(s.Report())
	s.Set("d", 4)
	fmt.Println(s.Report())

	s.mu.Lock()
	fmt.Println("TryLock while held:", s.mu.TryLock())
	s.mu.Unlock()
	fmt.Println("TryLock when free:", s.mu.TryLock())
	s.mu.Unlock()
}`,
    expectedOutput: `a=1 b=2 c=3
a=1 b=2 c=3 d=4
TryLock while held: false
TryLock when free: true`,
  },
  walkthrough: [
    { lines: [12, 16], text: "The mutex is a named field next to the data, not embedded, so `Lock` and `Unlock` don't become part of `Store`'s exported method set." },
    { lines: [18, 38], text: "Public methods lock and delegate to `setLocked`, which assumes the lock is held. `SetMany` calls the helper in a loop under one lock; calling `s.Set` instead would re-lock and deadlock, exactly like the trace above." },
    { lines: [40, 52], text: "**Snapshot pattern.** The lock is held only long enough to clone the map. The 20 ms of \"I/O\" and the formatting run on the private copy with the lock free, so writers are never stuck behind a report." },
    { lines: [54, 57], text: "`s` is a `*Store`. Every method has a pointer receiver, so the one mutex is shared by every caller and `go vet` has nothing to report." },
    { lines: [59, 61], text: "Each report reflects the state at the moment of its snapshot." },
    { lines: [63, 67], text: "`TryLock` returns false while the mutex is held (it does **not** block) and true when it is free, in which case you now hold the lock and must unlock it." },
  ],
  mistakes: [
    {
      title: 'Value receivers on a type with a mutex',
      wrong: `type Counter struct {
	mu sync.Mutex
	n  int
}

func (c Counter) Inc() { // c is a copy, including mu
	c.mu.Lock()
	defer c.mu.Unlock()
	c.n++ // increments the copy
}`,
      right: `func (c *Counter) Inc() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.n++
}`,
      explanation: md(
        "Each call locks a private copy of the mutex and increments a private copy of `n`, so the counter never changes and nothing is synchronized. It compiles; `go vet` reports:",
        fence(`main.go:13:9: Inc passes lock by value: play.Counter contains sync.Mutex`, 'text'),
      ),
    },
    {
      title: 'Calling a locking method while holding the lock',
      wrong: `func (b *Bank) Transfer(from, to string, n int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.Withdraw(from, n) // Withdraw also locks b.mu
	b.Deposit(to, n)
}`,
      right: `func (b *Bank) Transfer(from, to string, n int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.withdrawLocked(from, n)
	b.depositLocked(to, n)
}`,
      explanation: "The second `Lock` waits for the first to be released, which never happens. With other goroutines alive there is no error message, just a goroutine stuck forever in `sync.Mutex.Lock`, and every later caller stuck behind it.",
    },
    {
      title: 'Doing I/O while holding the lock',
      wrong: `func (c *Cache) Get(key string) ([]byte, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if v, ok := c.items[key]; ok {
		return v, nil
	}
	v, err := fetchFromNetwork(key) // 200 ms with the lock held
	if err != nil {
		return nil, err
	}
	c.items[key] = v
	return v, nil
}`,
      right: `func (c *Cache) Get(key string) ([]byte, error) {
	c.mu.Lock()
	v, ok := c.items[key]
	c.mu.Unlock()
	if ok {
		return v, nil
	}
	v, err := fetchFromNetwork(key) // lock not held
	if err != nil {
		return nil, err
	}
	c.mu.Lock()
	c.items[key] = v
	c.mu.Unlock()
	return v, nil
}`,
      explanation: "Every `Get`, even for keys already cached, now waits behind each network call: throughput collapses to one fetch at a time. Release the lock around slow work. (Two goroutines may now fetch the same key at once; if that matters, see request coalescing in module 29.)",
    },
    {
      title: 'Embedding sync.Mutex in an exported type',
      wrong: `type Registry struct {
	sync.Mutex // Lock and Unlock are now public methods of Registry
	items map[string]int
}`,
      right: `type Registry struct {
	mu    sync.Mutex // unexported: locking is an implementation detail
	items map[string]int
}`,
      explanation: "Embedding promotes `Lock` and `Unlock` into `Registry`'s method set, so any package can lock your registry and forget to unlock it, and you can never change the locking strategy without breaking callers. Use a named, unexported field.",
    },
  ],
  bestPractices: [
    "Use types that contain a lock through pointers; give them pointer receivers only; run `go vet` (copylocks) in CI.",
    "Split operations into locking public methods and `...Locked` helpers; helpers never call public methods.",
    "Never hold a lock across I/O, channel operations, or calls to code you don't control: snapshot, unlock, then work.",
    "Keep the mutex an unexported named field rather than embedding it in exported types.",
    "Treat `TryLock` as a code smell unless the operation is genuinely optional.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`Add` has a value receiver. What does this print? (It compiles and runs; `go vet` would complain.)',
      code: `package main

import (
	"fmt"
	"sync"
)

type Hits struct {
	mu sync.Mutex
	n  int
}

func (h Hits) Add() {
	h.mu.Lock()
	h.n++
	h.mu.Unlock()
}

func (h *Hits) Get() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.n
}

func main() {
	var h Hits
	h.Add()
	h.Add()
	fmt.Println(h.Get())
	p := &h
	p.Add()
	fmt.Println(p.Get())
}`,
      answer: `0
0`,
      explanation: "A value receiver gets a copy of the whole struct, mutex and counter included. Each `Add` locks its own copy of the mutex and increments its own copy of `n`, then throws both away. Calling through a pointer doesn't help: `p.Add()` still copies `*p` into the receiver. Only `Get`, with a pointer receiver, sees the real `h`.",
    },
    {
      kind: 'findbug',
      prompt: '`Refresh` hangs forever the first time it is called. Click the line that causes it.',
      code: `func (c *Config) Get(key string) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.values[key]
}

func (c *Config) Refresh() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.Get("mode") == "" {
		c.values["mode"] = "default"
	}
}`,
      bugLines: [10],
      explanation: "`Refresh` holds `c.mu` and calls `Get`, which locks `c.mu` again. Go mutexes are not reentrant, so it waits for itself. Read `c.values[\"mode\"]` directly inside `Refresh`, or add a `getLocked` helper.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `go vet`\'s copylocks analyzer report?',
      options: [
        'Mutexes that are locked but never unlocked',
        'Values containing a lock (Mutex, RWMutex, WaitGroup, Once, atomics, ...) being copied: by value receivers, parameters, assignments, range variables',
        'Lock ordering violations between two mutexes',
        'Data races at run time',
      ],
      answer: 1,
      explanation: "copylocks is a static check for copies of lock-containing values. Unbalanced locks, lock ordering and data races need other tools (code review, tests, the race detector).",
    },
    {
      kind: 'mcq',
      prompt: 'Which is a reasonable use of `TryLock`?',
      options: [
        'Spinning `for !mu.TryLock() {}` to avoid blocking',
        'Checking whether the lock is held before reading shared data without it',
        'Skipping an optional background cache refresh if another refresh already holds the lock',
        'Replacing every Lock call for better performance',
      ],
      answer: 2,
      explanation: "When the work is optional and \"someone is already doing it\" is a fine answer, TryLock fits. Spinning wastes CPU, and reading without the lock is a data race whatever TryLock said a moment ago.",
    },
  ],
  exercises: [
    {
      id: 'l4-mutex-pitfalls-ex1',
      title: 'The counter that never counts',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Tally` counts yes/no votes from many goroutines. Every method locks the mutex, yet `Counts` always returns 0, 0. Find the copy and fix it.",
        "The test casts 400 votes from 8 goroutines and checks the totals.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

// Tally is safe for concurrent use.
type Tally struct {
	mu  sync.Mutex // guards yes and no
	yes int
	no  int
}

func NewTally() Tally {
	return Tally{}
}

func (t Tally) Vote(yes bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if yes {
		t.yes++
	} else {
		t.no++
	}
}

func (t Tally) Counts() (yes, no int) {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.yes, t.no
}

func main() {
	t := NewTally()
	t.Vote(true)
	fmt.Println(t.Counts())
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

// Tally is safe for concurrent use.
type Tally struct {
	mu  sync.Mutex // guards yes and no
	yes int
	no  int
}

func NewTally() *Tally {
	return &Tally{}
}

func (t *Tally) Vote(yes bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if yes {
		t.yes++
	} else {
		t.no++
	}
}

func (t *Tally) Counts() (yes, no int) {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.yes, t.no
}

func main() {
	t := NewTally()
	t.Vote(true)
	fmt.Println(t.Counts())
}`,
      hints: [
        "Run `go vet` in your head: which methods receive a copy of a struct containing a `sync.Mutex`?",
        "With a value receiver, each call locks its own copy of the mutex and increments its own copy of the counters, then discards them.",
        "Use pointer receivers for both methods and have `NewTally` return `*Tally`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"testing"
)

func TestTally(t *testing.T) {
	tally := NewTally()
	var wg sync.WaitGroup
	for g := range 8 {
		wg.Go(func() {
			for i := range 50 {
				tally.Vote((g+i)%2 == 0)
			}
		})
	}
	wg.Wait()
	if y, n := tally.Counts(); y != 200 || n != 200 {
		t.Fatalf("yes=%d no=%d, want 200 each", y, n)
	}
}

func TestTallyKeepsState(t *testing.T) {
	tally := NewTally()
	tally.Vote(true)
	tally.Vote(true)
	tally.Vote(false)
	if y, n := tally.Counts(); y != 2 || n != 1 {
		t.Fatalf("Counts() = %d, %d after 2 yes and 1 no, want 2, 1", y, n)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass with pointer receivers.',
    },
    {
      id: 'l4-mutex-pitfalls-ex2',
      title: 'A transfer that deadlocks',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Bank.Transfer` must move money between accounts atomically: no other goroutine may observe the money withdrawn but not yet deposited. The current version hangs on its first call because it calls `Balance` and `Deposit`, which lock the same mutex.",
        "Fix it with `...Locked` helpers so `Transfer` holds the lock once for the whole operation. Keep the overdraft check: a transfer larger than the balance returns `false` and changes nothing. The test calls `Transfer` concurrently and checks that money is conserved.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

type Bank struct {
	mu       sync.Mutex // guards balances
	balances map[string]int
}

func NewBank() *Bank {
	return &Bank{balances: map[string]int{}}
}

func (b *Bank) Deposit(acct string, n int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.balances[acct] += n
}

func (b *Bank) Balance(acct string) int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.balances[acct]
}

// Transfer moves n from one account to another if from has enough.
func (b *Bank) Transfer(from, to string, n int) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.Balance(from) < n {
		return false
	}
	b.Deposit(from, -n)
	b.Deposit(to, n)
	return true
}

func main() {
	b := NewBank()
	b.Deposit("alice", 100)
	fmt.Println(b.Transfer("alice", "bob", 30), b.Balance("alice"), b.Balance("bob"))
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

type Bank struct {
	mu       sync.Mutex // guards balances
	balances map[string]int
}

func NewBank() *Bank {
	return &Bank{balances: map[string]int{}}
}

func (b *Bank) Deposit(acct string, n int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.depositLocked(acct, n)
}

func (b *Bank) Balance(acct string) int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.balanceLocked(acct)
}

// Transfer moves n from one account to another if from has enough.
func (b *Bank) Transfer(from, to string, n int) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.balanceLocked(from) < n {
		return false
	}
	b.depositLocked(from, -n)
	b.depositLocked(to, n)
	return true
}

// depositLocked and balanceLocked require b.mu to be held.
func (b *Bank) depositLocked(acct string, n int) {
	b.balances[acct] += n
}

func (b *Bank) balanceLocked(acct string) int {
	return b.balances[acct]
}

func main() {
	b := NewBank()
	b.Deposit("alice", 100)
	fmt.Println(b.Transfer("alice", "bob", 30), b.Balance("alice"), b.Balance("bob"))
}`,
      hints: [
        "`Transfer` holds `b.mu`, then `Balance` tries to lock it again. Go mutexes are not reentrant.",
        "Don't just drop the lock in `Transfer`: then another transfer could run between the check and the withdrawal.",
        "Add `depositLocked` and `balanceLocked` that touch the map without locking; public methods lock and call them, and `Transfer` calls only the helpers.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestTransferConcurrent(t *testing.T) {
	done := make(chan struct{})
	var ok atomic.Int64
	b := NewBank()
	b.Deposit("alice", 1000)
	go func() {
		defer close(done)
		var wg sync.WaitGroup
		for range 10 {
			wg.Go(func() {
				for range 20 {
					if b.Transfer("alice", "bob", 7) {
						ok.Add(1)
					}
				}
			})
		}
		wg.Wait()
	}()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("Transfer did not return within 2s: deadlock")
	}
	a, bob := b.Balance("alice"), b.Balance("bob")
	if a+bob != 1000 {
		t.Fatalf("alice=%d bob=%d: money not conserved", a, bob)
	}
	if want := int64(1000 / 7); ok.Load() != want || a != 1000%7 {
		t.Fatalf("%d successful transfers and alice=%d, want %d transfers and alice=%d", ok.Load(), a, want, 1000%7)
	}
}

func TestTransferOverdraft(t *testing.T) {
	done := make(chan bool, 1)
	b := NewBank()
	b.Deposit("alice", 10)
	go func() { done <- b.Transfer("alice", "bob", 50) }()
	select {
	case got := <-done:
		if got || b.Balance("alice") != 10 || b.Balance("bob") != 0 {
			t.Fatalf("overdraft transfer: ok=%v alice=%d bob=%d, want false 10 0", got, b.Balance("alice"), b.Balance("bob"))
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Transfer did not return within 2s: deadlock")
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass: no deadlock, exactly 142 transfers succeed, and money is conserved.',
    },
  ],
  summary: [
    'A copied mutex is a different mutex: use lock-containing types through pointers with pointer receivers; `go vet` copylocks catches copies.',
    'Go mutexes are not reentrant: re-locking deadlocks. Use public locking methods plus `...Locked` helpers.',
    'Never hold a lock across I/O, channel operations or callbacks: snapshot under the lock, work outside it.',
    'Keep the mutex an unexported named field; embedding exports Lock and Unlock.',
    '`TryLock` exists for rare optional-work cases; it is not a substitute for proper locking.',
  ],
  furtherReading: [
    { title: 'Package sync: Mutex and TryLock', url: 'https://pkg.go.dev/sync#Mutex.TryLock', kind: 'package' },
    { title: 'copylocks analyzer', url: 'https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/copylock', kind: 'package' },
    { title: 'Command vet', url: 'https://pkg.go.dev/cmd/vet', kind: 'official' },
    { title: 'Uber Go Style Guide: Zero-value Mutexes are Valid', url: 'https://github.com/uber-go/guide/blob/master/style.md#zero-value-mutexes-are-valid', kind: 'repo' },
  ],
  glossary: ['mutex', 'deadlock', 'copylocks', 'critical-section', 'go-vet'],
  thinking: {
    model: 'A mutex is state with an identity: copy it and you have two unrelated locks, take it twice and you wait on yourself, hold it while waiting on something else and everyone waits with you. Most mutex bugs are one of those three.',
    questions: [
      'Is the struct holding this mutex ever copied (value receivers, pass by value, range copies)?',
      'Can a method that holds the lock call another method that also locks?',
      'What slow or blocking work runs while the lock is held (I/O, channel operations, callbacks)?',
      'Is the lock exposed by embedding `sync.Mutex` in an exported type?',
    ],
    approach: [
      'Run `go vet` and read every copylocks report.',
      'Use pointer receivers on any type that contains a mutex.',
      'Split methods into a public method that locks and an unexported `...Locked` helper that assumes the lock is held.',
      'Snapshot what you need under the lock, unlock, then do I/O or call callbacks.',
      'Keep the mutex as an unexported named field, not embedded.',
    ],
    rulesOfThumb: [
      'Go mutexes are not reentrant; locking twice from the same goroutine deadlocks.',
      'Never call code you do not control (callbacks, interface methods) while holding a lock.',
      'Reaching for TryLock usually means the design needs rethinking.',
    ],
    misconceptions: [
      {
        myth: 'A value receiver is fine as long as the method only reads.',
        reality: 'The receiver is a copy of the whole struct, mutex included, so locking it synchronizes with nobody, and making the copy is itself a racy read.',
      },
    ],
    models: ['run-it-in-your-head', 'one-owner-per-resource'],
  },
}
