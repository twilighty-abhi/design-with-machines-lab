import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

export const lesson: Lesson = {
  id: 'l4-atomics-limits',
  moduleId: 'l4-m22-atomics',
  title: 'When to use atomics (and when not)',
  minutes: 10,
  glossary: ['atomic', 'mutex', 'critical-section', 'compare-and-swap', 'race-condition'],
  objectives: [
    'Recognize when state is a single independent value (atomic) and when it has an invariant across fields (mutex)',
    'Explain why two atomic fields updated one after another can be observed in an inconsistent state',
    'Publish immutable snapshots with atomic.Pointer[T] (copy-on-write) and know its rules',
    'Choose between atomics, a mutex and a channel for a given piece of shared state',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "Atomics are fast and lock-free, which makes them tempting everywhere. But an atomic operation protects exactly **one** word of memory for exactly **one** operation. The moment correctness depends on two values agreeing (a balance and a ledger, a count and a sum, a slice and its length) or on a sequence of steps, atomics stop being enough.",
    "The rule of thumb: if you can describe the shared state as \"one number or flag that is meaningful on its own\", an atomic fits. If you find yourself saying \"these must change together\" or \"check this, then do that\", use a `sync.Mutex`. The one big exception is the snapshot pattern: put *all* the related fields in an immutable struct and swap a single `atomic.Pointer` to it.",
  ),
  analogy: md(
    "Two digital displays at a train station show the departure time and the platform, each updated separately. Each display is always readable (atomic), but if you glance between the two updates you see the new time with the old platform, and you run to the wrong train. A mutex is the station closing the board for a second while both are changed. The snapshot pattern is printing a whole new timetable sheet and swapping it in one move: whoever grabbed the old sheet still has a consistent, if outdated, one.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'mutex', workers: 3 } },
    caption: md(
      "A **conceptual simulation** of a mutex-protected critical section. Only one goroutine is between `Lock` and `Unlock` at a time, so every step inside, however many fields it touches, looks instantaneous to the others. That is what atomics cannot give you for more than one value: two atomic updates in a row are two separate instants, and another goroutine can look in between.",
    ),
  },
  internals: md(
    "### What the guarantees cover",
    "- An atomic operation is indivisible **for one variable**. The memory model makes all atomic operations sequentially consistent, so different goroutines agree on the order of atomic events, but two operations are still two events with a gap between them.\n- A mutex gives you a *critical section*: everything between `Lock` and `Unlock` is ordered as a unit relative to other critical sections on the same mutex. Unlock *synchronizes before* the next Lock.\n- `atomic.Pointer[T]` makes swapping a pointer indivisible. It says nothing about the `T` it points to: if anyone mutates the pointed-to struct after publishing it, that mutation is an ordinary, racy write.",
    "### The two-atomics trap",
    fence(`type Bank struct {
	checking atomic.Int64
	savings  atomic.Int64
}

func (b *Bank) Move(n int64) {
	b.checking.Add(-n) // instant 1
	b.savings.Add(n)   // instant 2: a reader between 1 and 2 sees money missing
}

func (b *Bank) Total() int64 {
	return b.checking.Load() + b.savings.Load() // two separate instants too
}`),
    "No data race exists here, so the race detector stays silent, yet `Total` can return less than the real total. Worse, in short test runs the window is so small that you will usually see the right answer: a correct result proves nothing about concurrent code.",
    "### Costs (gc implementation detail, order of magnitude)",
    "An uncontended `atomic.Int64.Add` is a single locked instruction, a few nanoseconds. An uncontended `Mutex` Lock/Unlock pair is also a couple of atomic operations, so in the uncontended case the difference is small. Under contention both degrade, because cores fight over the same cache line. Pick by **correctness first**; optimize with profiles (`go test -bench`, the mutex profile), not intuition.",
  ),
  deepDive: md(
    "### Copy-on-write snapshots with atomic.Pointer",
    "When reads vastly outnumber writes (configuration, routing tables, feature flags), you can give readers lock-free access to a *consistent* multi-field value:",
    "1. Treat the struct as immutable once published.\n2. Writers copy the current value, modify the copy, and `Store` a pointer to it.\n3. Readers `Load` once and use that snapshot for the whole operation.",
    "If several writers can update concurrently, either serialize them with a mutex (readers still never lock) or use a `CompareAndSwap` loop so one writer's update is not overwritten by another's:",
    fence(`func update(fn func(Config) Config) {
	for {
		old := current.Load()
		next := fn(*old)
		if current.CompareAndSwap(old, &next) {
			return
		}
	}
}`),
    "Copying is O(size of the struct) per write, so this suits small, rarely-written values. Maps and slices inside the struct must be copied too (`maps.Clone`, `slices.Clone`), or the \"immutable\" snapshot shares mutable memory with the next one.",
    "### Where channels fit",
    "Channels are for handing ownership of data from one goroutine to another, or for signaling events. If a value has a single owner goroutine and others send it requests, there is no shared state left to protect. That is often the simplest design of all, at the cost of a goroutine and a round trip per request.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

// Bank has an invariant across two fields:
// checking + savings never changes.
type Bank struct {
	mu       sync.Mutex
	checking int
	savings  int
}

func (b *Bank) Move(n int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.checking -= n
	b.savings += n
}

func (b *Bank) Total() int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.checking + b.savings
}

type Config struct {
	Limit  int
	Region string
}

var current atomic.Pointer[Config]

func main() {
	b := &Bank{checking: 100, savings: 100}
	var wg sync.WaitGroup
	var bad atomic.Int64
	for range 4 {
		wg.Go(func() {
			for range 1000 {
				b.Move(1)
				b.Move(-1)
			}
		})
	}
	wg.Go(func() {
		for range 1000 {
			if b.Total() != 200 {
				bad.Add(1)
			}
		}
	})
	wg.Wait()
	fmt.Println("total:", b.Total(), "inconsistent reads:", bad.Load())

	current.Store(&Config{Limit: 10, Region: "eu"})
	snap := current.Load()

	next := *snap
	next.Limit = 20
	current.Store(&next)

	fmt.Println("old snapshot:", snap.Limit, snap.Region)
	fmt.Println("current:", current.Load().Limit, current.Load().Region)
}`,
    expectedOutput: `total: 200 inconsistent reads: 0
old snapshot: 10 eu
current: 20 eu`,
  },
  walkthrough: [
    { lines: [9, 28], text: "`checking` and `savings` must change together, so both methods hold the same mutex for the whole update or read. Plain `int` fields are fine here: the mutex is what makes access safe." },
    { lines: [38, 57], text: "Four goroutines move money back and forth while a fifth keeps checking the total. Because `Total` holds the lock, it can never run between the two field updates inside `Move`: zero inconsistent reads in **every** run, not just lucky ones." },
    { lines: [30, 35], text: "`Config` has two fields that belong together. Instead of two atomics, we publish whole immutable values through one `atomic.Pointer[Config]`." },
    { lines: [59, 64], text: "Copy-on-write: copy the current value, change the copy, `Store` a pointer to it. The published struct itself is never modified." },
    { lines: [66, 67], text: "A reader that loaded `snap` earlier keeps a consistent (old) view: Limit 10 with Region eu. New readers see the new snapshot. No reader ever sees half an update." },
  ],
  mistakes: [
    {
      title: 'Two atomics that must agree',
      wrong: `type Stats struct {
	count atomic.Int64
	sum   atomic.Int64
}

func (s *Stats) Mean() float64 {
	return float64(s.sum.Load()) / float64(s.count.Load())
}`,
      right: `type Stats struct {
	mu         sync.Mutex
	count, sum int64
}

func (s *Stats) Mean() float64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	return float64(s.sum) / float64(s.count)
}`,
      explanation: "Between the two `Load`s another goroutine can `Add` to both, so `Mean` divides a new sum by an old count. Nothing crashes and the race detector stays quiet; the numbers are just occasionally wrong. Values with an invariant between them belong under one mutex (or in one immutable snapshot).",
    },
    {
      title: 'Mutating a struct after publishing it through atomic.Pointer',
      wrong: `cfg := current.Load()
cfg.Limit = 20 // modifies the shared, published value`,
      right: `next := *current.Load()
next.Limit = 20
current.Store(&next)`,
      explanation: "`atomic.Pointer` only makes the pointer swap atomic. Writing through the loaded pointer is a plain write to memory every reader is using: a data race. Published snapshots must be treated as read-only; change a copy and publish that.",
    },
    {
      title: 'Check-then-act with atomics',
      wrong: `if stock.Load() >= n {
	stock.Add(-n) // two goroutines can both pass the check
}`,
      right: `for {
	cur := stock.Load()
	if cur < n {
		return false
	}
	if stock.CompareAndSwap(cur, cur-n) {
		return true
	}
}`,
      explanation: "The check and the update are separate atomic steps, so two buyers can both see 1 in stock and both take it. Either fold the check into a `CompareAndSwap` loop, or, if the decision involves more than this one value, use a mutex.",
    },
  ],
  bestPractices: [
    "Start with a `sync.Mutex`; switch a hot, single, independent value to an atomic when a profile shows lock contention.",
    "Use atomics for counters, gauges, flags and \"current snapshot\" pointers; use a mutex whenever two values must change or be read together.",
    "Treat anything published through `atomic.Pointer` as immutable; clone maps and slices inside it before modifying.",
    "Don't trust a passing run as evidence of correctness for concurrent code; reason about every interleaving.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which shared state is a good fit for a single atomic value?',
      options: [
        'A map from user ID to session',
        'The number of requests served so far, read by a metrics endpoint',
        'A queue\'s head index and tail index',
        'A user\'s balance that must not go below the sum of their pending orders',
      ],
      answer: 1,
      explanation: "A request counter is one independent number: `Add(1)` and `Load()` are all you need. A map cannot be updated atomically at all; head/tail and balance/pending orders are pairs with an invariant, which need a mutex (or a single immutable snapshot).",
    },
    {
      kind: 'findbug',
      prompt: '`Transfer` keeps `a + b` constant, yet `Sum` sometimes returns the wrong value. Click the line where the inconsistent read happens.',
      code: `type Pair struct {
	a, b atomic.Int64
}

func (p *Pair) Transfer(n int64) {
	p.a.Add(-n)
	p.b.Add(n)
}

func (p *Pair) Sum() int64 {
	return p.a.Load() + p.b.Load()
}`,
      bugLines: [11, 6, 7],
      explanation: "Each `Load` and each `Add` is atomic, but `Sum` reads `a` and `b` at two different instants, and `Transfer` updates them at two different instants. A `Sum` between lines 6 and 7 is off by `n`. Guard both with one mutex.",
    },
    {
      kind: 'mcq',
      prompt: 'A reader calls `c := current.Load()` on an `atomic.Pointer[Config]` and then reads `c.Limit` and `c.Region`. Writers only ever `Store` freshly built configs. What can the reader see?',
      options: [
        'A Limit from one config and a Region from another',
        'A consistent pair from a single config, possibly not the newest one',
        'Garbage, because the struct is not atomic',
        'Always the newest config, because Load waits for writers',
      ],
      answer: 1,
      explanation: "`c` points to one immutable struct, so both fields come from the same snapshot. It may already be outdated when the reader uses it; that is the trade-off of copy-on-write.",
    },
  ],
  exercises: [
    {
      id: 'l4-atomics-limits-ex1',
      title: 'Transfers that never overdraw',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `(*Bank).Transfer(n int) bool`: move `n` from `checking` to `savings`, but only if `checking >= n`; return whether the transfer happened. Also implement `Balances() (checking, savings int)` returning a consistent pair.",
        "Many goroutines call these at once. The check and both updates must happen as one unit, so use the mutex already in the struct. The test starts with checking = 100 and runs 200 concurrent transfers of 1: exactly 100 must succeed, checking must end at 0, and every `Balances` call must sum to 100.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

type Bank struct {
	mu       sync.Mutex
	checking int
	savings  int
}

// Transfer moves n from checking to savings if checking has enough.
func (b *Bank) Transfer(n int) bool {
	// TODO
	return false
}

// Balances returns a consistent snapshot of both balances.
func (b *Bank) Balances() (checking, savings int) {
	// TODO
	return 0, 0
}

func main() {
	b := &Bank{checking: 3}
	fmt.Println(b.Transfer(2), b.Transfer(2))
	fmt.Println(b.Balances())
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

type Bank struct {
	mu       sync.Mutex
	checking int
	savings  int
}

// Transfer moves n from checking to savings if checking has enough.
func (b *Bank) Transfer(n int) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.checking < n {
		return false
	}
	b.checking -= n
	b.savings += n
	return true
}

// Balances returns a consistent snapshot of both balances.
func (b *Bank) Balances() (checking, savings int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.checking, b.savings
}

func main() {
	b := &Bank{checking: 3}
	fmt.Println(b.Transfer(2), b.Transfer(2))
	fmt.Println(b.Balances())
}`,
      hints: [
        "Lock `b.mu` at the top of both methods and `defer b.mu.Unlock()`.",
        "Inside the lock: if `b.checking < n` return false; otherwise update both fields and return true.",
        "`Balances` must read both fields under the same lock, or it can see one updated and the other not.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"sync/atomic"
	"testing"
)

func TestTransfer(t *testing.T) {
	b := &Bank{checking: 100}
	var ok atomic.Int64
	var wg sync.WaitGroup
	for range 200 {
		wg.Go(func() {
			if b.Transfer(1) {
				ok.Add(1)
			}
			c, s := b.Balances()
			if c+s != 100 || c < 0 {
				t.Errorf("inconsistent balances: checking=%d savings=%d", c, s)
			}
		})
	}
	wg.Wait()
	if ok.Load() != 100 {
		t.Fatalf("%d transfers succeeded, want 100", ok.Load())
	}
	if c, s := b.Balances(); c != 0 || s != 100 {
		t.Fatalf("Balances() = %d, %d; want 0, 100", c, s)
	}
}`,
      },
      expectedOutputDescription: '`TestTransfer` passes.',
    },
    {
      id: 'l4-atomics-limits-ex2',
      title: 'Copy-on-write config updates',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "`Store` publishes an immutable `Config` through an `atomic.Pointer`. Implement `Update(fn func(Config) Config)`: apply `fn` to a **copy** of the current config and publish the result, so that concurrent `Update` calls never lose each other's changes.",
        "Use a `CompareAndSwap` loop on the pointer (no mutex). The test runs 100 concurrent `Update`s that each increment `Version` and checks the final version is 100.",
      ),
      starter: `package main

import (
	"fmt"
	"sync/atomic"
)

type Config struct {
	Version int
	Region  string
}

type Store struct {
	p atomic.Pointer[Config]
}

func NewStore(c Config) *Store {
	s := &Store{}
	s.p.Store(&c)
	return s
}

func (s *Store) Get() Config { return *s.p.Load() }

// Update applies fn to a copy of the current config and publishes it.
func (s *Store) Update(fn func(Config) Config) {
	// TODO: Load, apply fn, CompareAndSwap(old, &next); retry if it fails.
}

func main() {
	s := NewStore(Config{Region: "eu"})
	s.Update(func(c Config) Config { c.Version++; return c })
	fmt.Println(s.Get())
}`,
      solution: `package main

import (
	"fmt"
	"sync/atomic"
)

type Config struct {
	Version int
	Region  string
}

type Store struct {
	p atomic.Pointer[Config]
}

func NewStore(c Config) *Store {
	s := &Store{}
	s.p.Store(&c)
	return s
}

func (s *Store) Get() Config { return *s.p.Load() }

// Update applies fn to a copy of the current config and publishes it.
func (s *Store) Update(fn func(Config) Config) {
	for {
		old := s.p.Load()
		next := fn(*old)
		if s.p.CompareAndSwap(old, &next) {
			return
		}
	}
}

func main() {
	s := NewStore(Config{Region: "eu"})
	s.Update(func(c Config) Config { c.Version++; return c })
	fmt.Println(s.Get())
}`,
      hints: [
        "`old := s.p.Load()` gives the current pointer; `fn(*old)` works on a copy because `Config` is passed by value.",
        "`s.p.CompareAndSwap(old, &next)` publishes only if nobody else published since your `Load`.",
        "Wrap it in `for { ... }` and return when the CAS succeeds; on failure, start again from a fresh `Load`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"testing"
)

func TestUpdate(t *testing.T) {
	s := NewStore(Config{Region: "eu"})
	var wg sync.WaitGroup
	for range 100 {
		wg.Go(func() {
			s.Update(func(c Config) Config {
				c.Version++
				return c
			})
		})
	}
	wg.Wait()
	got := s.Get()
	if got.Version != 100 || got.Region != "eu" {
		t.Fatalf("Get() = %+v, want {Version:100 Region:eu}", got)
	}
}`,
      },
      expectedOutputDescription: '`TestUpdate` passes.',
    },
  ],
  summary: [
    'An atomic protects one value for one operation; two atomic steps are two separate instants.',
    'Values with an invariant between them (balances, count and sum, head and tail) need a mutex.',
    'Check-then-act on an atomic needs a CompareAndSwap loop, or a mutex if more state is involved.',
    'atomic.Pointer[T] plus immutable, copied structs gives readers consistent lock-free snapshots.',
    'Choose by correctness first, then measure; a passing run does not prove concurrent code correct.',
  ],
  furtherReading: [
    { title: 'The Go Memory Model', url: 'https://go.dev/ref/mem', kind: 'spec' },
    { title: 'sync/atomic.Pointer', url: 'https://pkg.go.dev/sync/atomic#Pointer', kind: 'package' },
    { title: 'Go Wiki: Use a sync.Mutex or a channel?', url: 'https://go.dev/wiki/MutexOrChannel', kind: 'official' },
  ],
  thinking: {
    model: 'Atomics keep one value consistent, never a relationship between values. The moment correctness depends on two fields agreeing, or on a check staying true until you act, you need a lock, or a single atomic pointer to an immutable bundle of those fields.',
    questions: [
      'What invariant spans more than one field?',
      'Can another goroutine look in between two atomic updates?',
      'Is there a check-then-act that must be a single step?',
      'Is the data read constantly and changed rarely, so copy-on-write snapshots fit?',
    ],
    approach: [
      'Write the invariant down in one sentence.',
      'If it involves one value, an atomic may do; if it involves several, use a mutex.',
      'For read-mostly config, build a new immutable struct and publish it with `atomic.Pointer[T].Store`.',
      'Never mutate a struct after publishing it; build a fresh one for every change.',
    ],
    rulesOfThumb: [
      'Two atomics updated one after the other can be seen half-updated.',
      'Copy-on-write through `atomic.Pointer` suits rare writes and frequent reads; frequent writes churn memory.',
      'When unsure, use a mutex: correct first, and usually fast enough.',
    ],
    misconceptions: [
      {
        myth: 'If every field is atomic, the struct is safe for concurrent use.',
        reality: 'Each field is safe alone, but readers can see combinations that never existed together; consistency across fields needs a lock or one snapshot pointer.',
      },
    ],
    models: ['invariants-first', 'name-the-tradeoff'],
  },
}
