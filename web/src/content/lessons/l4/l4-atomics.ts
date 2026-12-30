import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4c.ts'

const casCode = `package main

import (
	"fmt"
	"sync/atomic"
)

func storeMax(m *atomic.Int64, v int64) {
	for {
		cur := m.Load()
		if v <= cur {
			return
		}
		if m.CompareAndSwap(cur, v) {
			return
		}
	}
}

func main() {
	var peak atomic.Int64
	storeMax(&peak, 7)
	storeMax(&peak, 3)
	fmt.Println(peak.Load())
}`

const mainF = (peak: string, changed = false) => ({
  func: 'main',
  vars: [{ name: 'peak', type: 'atomic.Int64', value: peak, addr: '0xc000012080', changed }],
})
const sm = (v: string, cur?: string, changed = false) => ({
  func: `storeMax(v=${v})`,
  vars: [
    { name: 'm', type: '*atomic.Int64', value: '0xc000012080', pointsTo: '0xc000012080' },
    { name: 'v', type: 'int64', value: v },
    ...(cur === undefined ? [] : [{ name: 'cur', type: 'int64', value: cur, changed }]),
  ],
})

export const lesson: Lesson = {
  id: 'l4-atomics',
  moduleId: 'l4-m22-atomics',
  title: 'sync/atomic typed values',
  minutes: 14,
  glossary: ['atomic', 'compare-and-swap', 'data-race', 'memory-model', 'copylocks', 'race-condition'],
  objectives: [
    'Explain why counter++ on a shared variable loses updates and how an atomic add prevents it',
    'Use the typed atomics from Go 1.19: atomic.Int64, atomic.Uint64, atomic.Bool and atomic.Pointer[T]',
    'Use Load, Store, Add, Swap and CompareAndSwap, and write a compare-and-swap retry loop',
    'Know that every access to an atomic value must be atomic, and that atomic values must not be copied',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "A mutex makes a whole block of code run by one goroutine at a time. Sometimes the shared state is a single number or flag: a request counter, a \"shutting down\" bool, a pointer to the current config. For that, the `sync/atomic` package offers operations the hardware performs **indivisibly**: no other goroutine can observe the value half-updated or slip a write in between the read and the write of an increment.",
    "Since Go 1.19 the package has typed values: `atomic.Int32`, `atomic.Int64`, `atomic.Uint32`, `atomic.Uint64`, `atomic.Uintptr`, `atomic.Bool`, `atomic.Pointer[T]` and the older `atomic.Value`. Their zero value is ready to use, and the only way to touch the number inside is through methods, so you cannot accidentally do a plain racy read.",
    "The core operations are `Load`, `Store`, `Add` (integers), `Swap` and `CompareAndSwap` (CAS). CAS is the building block of lock-free code: \"set it to `new`, but only if it is still `old`\", returning whether it happened.",
  ),
  analogy: md(
    "Picture a shared tally sheet. With `counter++`, each person reads the number, walks back to their desk, adds one, and comes back to write it down; two people doing that at once both write the same number and one tick is lost. An atomic add is a mechanical click counter on the wall: each press is one indivisible action, so presses can never collide.",
    "Compare-and-swap is writing on the sheet with a rule: \"I'll write 9 here only if it still says 7.\" If someone changed it meanwhile, your write is refused and you look again.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'race', workers: 3 } },
    caption: md(
      "A **conceptual simulation** of the problem atomics solve: `counter++` split into a load and a store, interleaved across goroutines, losing updates. `counter.Add(1)` on an `atomic.Int64` performs the load, add and store as one indivisible hardware instruction, so the interleaving you see here cannot happen. Reshuffle the seed to see how often updates are lost.",
    ),
  },
  moreVisuals: [
    {
      spec: {
        kind: 'exec',
        props: {
          title: 'A compare-and-swap retry loop',
          code: casCode,
          steps: [
            { line: 21, note: '`var peak atomic.Int64` is ready at its zero value, 0. It must be used through its methods.', frames: [mainF('0', true)] },
            { line: 10, note: '`storeMax(&peak, 7)`: take a snapshot with `Load`. `cur` is 0.', frames: [mainF('0'), sm('7', '0', true)] },
            { line: 14, note: '7 > 0, so try `CompareAndSwap(0, 7)`: "set to 7 if it is still 0". Nobody changed it, so the swap succeeds and returns true.', frames: [mainF('7', true), sm('7', '0')] },
            { line: 15, note: 'Success: return. Had another goroutine stored a value between the `Load` and the `CompareAndSwap`, the CAS would have returned false and the `for` loop would retry with a fresh snapshot.', frames: [mainF('7'), sm('7', '0')] },
            { line: 10, note: '`storeMax(&peak, 3)`: `Load` returns 7.', frames: [mainF('7'), sm('3', '7', true)] },
            { line: 12, note: '3 ≤ 7: the current maximum already wins. Return without writing.', frames: [mainF('7'), sm('3', '7')] },
            { line: 24, note: 'Prints 7.', frames: [mainF('7')], output: '7\n' },
          ],
        },
      },
      caption: md(
        "A single-goroutine trace of the classic CAS loop: snapshot, compute, `CompareAndSwap`, retry if someone else won. With one goroutine the CAS never fails; under contention, the loop is what keeps the update correct without a lock. The address is illustrative.",
      ),
    },
  ],
  internals: md(
    "### Guarantees (package docs and the memory model)",
    "- Each operation on an atomic value is indivisible: a `Load` sees either the old or the new value, never a mix, and concurrent `Add`s never lose increments.\n- The Go memory model makes atomics **sequentially consistent**: if the effect of atomic operation A is observed by atomic operation B, then A *synchronizes before* B. So a goroutine that sees `ready.Load() == true` also sees every ordinary write the storer made before `ready.Store(true)`. (In C++ terms, all Go atomics are `seq_cst`; there are no relaxed variants.)\n- `Add` returns the **new** value; `Swap` returns the **old** value; `CompareAndSwap` reports whether it swapped. Since Go 1.23 the integer types also have `And` and `Or`, which return the old value.\n- `atomic.Int64` and `atomic.Uint64` are automatically 64-bit aligned, even on 32-bit platforms. The older function API (`atomic.AddInt64(&x, 1)`) required you to guarantee alignment yourself, which was a common crash on 32-bit ARM and x86.\n- Typed atomic values must not be copied after first use.",
    "### gc implementation detail",
    "The methods compile to single instructions or short sequences: on amd64, `Add` is `LOCK XADD`, `CompareAndSwap` is `LOCK CMPXCHG`, and `Load` is a plain `MOV` (x86 loads are already ordered enough). On arm64 they use the LSE atomic instructions where available. That is why an uncontended atomic add costs a few nanoseconds, cheaper than a mutex lock/unlock pair. Under heavy contention, though, every core fights over the same cache line, and atomics stop being cheap too.",
    "Each typed value embeds a zero-size `noCopy` marker, which is how `go vet`'s `copylocks` check knows to complain when you copy one.",
  ),
  deepDive: md(
    "### Typed API vs function API",
    "The functions (`atomic.LoadInt64(&n)`, `atomic.AddInt64(&n, 1)`, `atomic.CompareAndSwapPointer`...) still exist and work on plain variables. Their danger is that nothing stops other code from writing `n++` on the same variable, which is a data race. The typed values make the plain access impossible. Go 1.27's `go fix` includes a new `atomictypes` modernizer that rewrites uses of the function API to the typed API.",
    "### atomic.Pointer[T] and atomic.Value",
    "`atomic.Pointer[T]` (Go 1.19) stores a `*T` atomically. Its typical use is publishing an immutable snapshot: build a new value, then `Store` the pointer; readers `Load` and use it without locks.",
    fence(`var current atomic.Pointer[Config]

func reload(c *Config) { current.Store(c) }       // writer replaces the whole value
func timeout() time.Duration { return current.Load().Timeout } // readers never lock`),
    "`atomic.Value` is the pre-generics version holding an `any`; it panics if you store values of different concrete types or `nil`. Prefer `atomic.Pointer[T]` in new code.",
    "### Lock-free is not wait-free",
    "A CAS loop can retry many times under contention, and every retry repeats the work in the loop. Keep the work between `Load` and `CompareAndSwap` tiny and side-effect free; it may run more than once.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

type Stats struct {
	requests atomic.Int64
	errors   atomic.Int64
	ready    atomic.Bool
}

func storeMax(m *atomic.Int64, v int64) {
	for {
		cur := m.Load()
		if v <= cur {
			return
		}
		if m.CompareAndSwap(cur, v) {
			return
		}
	}
}

func main() {
	var s Stats
	var wg sync.WaitGroup
	for i := range 50 {
		wg.Go(func() {
			for range 100 {
				s.requests.Add(1)
			}
			if i%10 == 0 {
				s.errors.Add(1)
			}
		})
	}
	wg.Wait()
	s.ready.Store(true)
	fmt.Println(s.requests.Load(), s.errors.Load(), s.ready.Load())

	var started atomic.Bool
	var winners atomic.Int32
	for range 10 {
		wg.Go(func() {
			if started.CompareAndSwap(false, true) {
				winners.Add(1)
			}
		})
	}
	wg.Wait()
	fmt.Println("winners:", winners.Load())

	var peak atomic.Int64
	for _, v := range []int64{4, 9, 2, 7} {
		wg.Go(func() { storeMax(&peak, v) })
	}
	wg.Wait()
	fmt.Println("peak:", peak.Load())

	old := s.requests.Swap(0)
	fmt.Println(old, s.requests.Load())
}`,
    expectedOutput: `5000 5 true
winners: 1
peak: 9
5000 0`,
  },
  walkthrough: [
    { lines: [9, 13], text: "Atomic fields in a struct. Their zero values are ready to use; there is nothing to initialize. Because they must not be copied, `Stats` is used in place (and would be passed around as `*Stats`)." },
    { lines: [15, 25], text: "A CAS retry loop: snapshot with `Load`, decide, then `CompareAndSwap(cur, v)`. If another goroutine changed the value in between, the CAS fails and the loop takes a new snapshot." },
    { lines: [28, 42], text: "50 goroutines each do 100 `Add(1)` calls. No update is lost, so the total is exactly 5000; with a plain `int64` and `++` it would usually be less (and be a data race). The output is deterministic because we read only after `wg.Wait()`." },
    { lines: [44, 54], text: "`CompareAndSwap(false, true)` on a `Bool` is a one-shot latch: exactly one of the ten goroutines flips it and wins, whatever the scheduling. This is how you elect a single goroutine to do something without a mutex." },
    { lines: [56, 61], text: "Four goroutines race to record a maximum. In any interleaving the CAS loop ends with 9, because a smaller value never overwrites a larger one and a lost CAS just retries." },
    { lines: [63, 64], text: "`Swap` stores a new value and returns the old one in one step: read-and-reset, useful for periodic metric flushing." },
  ],
  mistakes: [
    {
      title: 'Mixing atomic and plain access to the same variable',
      wrong: `var hits int64

func handle() { atomic.AddInt64(&hits, 1) }
func report() { fmt.Println(hits) } // plain read: data race`,
      right: `var hits atomic.Int64

func handle() { hits.Add(1) }
func report() { fmt.Println(hits.Load()) }`,
      explanation: "Atomicity is a property of *every* access, not of the variable. One plain read or write next to atomic ones is a data race and the memory model gives you no guarantees. The typed `atomic.Int64` makes this mistake impossible to write.",
    },
    {
      title: 'Load, modify, Store instead of Add or CAS',
      wrong: `n := counter.Load()
counter.Store(n + 1) // another goroutine can Store between these lines`,
      right: `counter.Add(1)
// or, for logic Add can't express, a CompareAndSwap loop`,
      explanation: "Each call is atomic, but the pair is not. Two goroutines can both `Load` 5 and both `Store` 6: the same lost update as `counter++`, just without the race detector noticing (there is no data race, only a race condition). Use `Add`, `Swap`, or a CAS loop.",
    },
    {
      title: 'Copying a value that contains an atomic',
      wrong: `type Counter struct{ n atomic.Int64 }

func show(c Counter) { fmt.Println(c.n.Load()) }`,
      right: `func show(c *Counter) { fmt.Println(c.n.Load()) }`,
      explanation: md(
        "A copy is a different variable: updates to the original are not seen by the copy and vice versa, and copying while another goroutine writes is itself a race. `go vet` reports it (recorded output; `play` is the module name):",
        fence(`main.go:12:13: show passes lock by value: play.Counter contains sync/atomic.Int64 contains sync/atomic.noCopy
main.go:19:7: call of show copies lock value: play.Counter contains sync/atomic.Int64 contains sync/atomic.noCopy`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Use the typed values (`atomic.Int64`, `atomic.Bool`, `atomic.Pointer[T]`) rather than the function API on plain variables.",
    "Use atomics for one independent value: counters, flags, a pointer to an immutable snapshot. For anything bigger, use a mutex (next lesson).",
    "Prefer `Add` and `Swap` over `Load` + `Store`; reach for a `CompareAndSwap` loop only when the update depends on the current value in a way `Add` can't express.",
    "Keep CAS loops short and free of side effects, because the body may run several times.",
    "Pass structs containing atomics by pointer and let `go vet` catch copies.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What do `Add`, `Swap` and `CompareAndSwap` return here?',
      code: `package main

import (
	"fmt"
	"sync/atomic"
)

func main() {
	var n atomic.Int64
	fmt.Println(n.Add(5))
	fmt.Println(n.Swap(2))
	fmt.Println(n.CompareAndSwap(5, 10), n.Load())
	fmt.Println(n.CompareAndSwap(2, 10), n.Load())
}`,
      answer: `5
5
false 2
true 10`,
      explanation: "`Add` returns the new value (5). `Swap` stores 2 and returns the old value (5). The first CAS expects 5 but finds 2, so it fails and leaves 2. The second expects 2, succeeds and stores 10.",
    },
    {
      kind: 'mcq',
      prompt: 'Goroutine A writes `cfg.Name = "x"` (a plain field) and then `ready.Store(true)` on an `atomic.Bool`. Goroutine B sees `ready.Load() == true`. Can B safely read `cfg.Name`?',
      options: [
        'Yes: the Store synchronizes with the Load that observes it, so writes before the Store are visible after the Load',
        'No: atomics only protect the atomic value itself; cfg.Name needs its own atomic',
        'Only on amd64, because of its strong memory ordering',
        'Only if B also calls runtime.Gosched() first',
      ],
      answer: 0,
      explanation: "Go's atomics are sequentially consistent: the Store synchronizes before the Load that observes it, which orders everything A did before the Store. This is a spec-level guarantee of the memory model, on every architecture (as long as A doesn't write `cfg` again afterwards).",
    },
    {
      kind: 'findbug',
      prompt: 'This rate counter sometimes reports fewer events than happened. Click the buggy line.',
      code: `type Meter struct {
	events atomic.Int64
}

func (m *Meter) Mark() {
	m.events.Store(m.events.Load() + 1)
}

func (m *Meter) Count() int64 {
	return m.events.Load()
}`,
      bugLines: [6],
      explanation: "`Load` then `Store` is two atomic operations, not one; another goroutine can `Store` in between and an event is lost. Use `m.events.Add(1)`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why is `atomic.Int64` safer than calling `atomic.AddInt64` on a plain `int64` field?',
      options: [
        'It is faster on every platform',
        'It hides the value behind methods so no plain access is possible, and it is always 64-bit aligned, even on 32-bit platforms',
        'It uses a mutex internally, so it can protect other fields too',
        'It cannot overflow',
      ],
      answer: 1,
      explanation: "The performance is the same. The typed value prevents racy plain reads or writes and fixes the 64-bit alignment trap of the function API on 32-bit systems. It does not lock, and it wraps around on overflow like any integer.",
    },
  ],
  exercises: [
    {
      id: 'l4-atomics-ex1',
      title: 'A concurrent ID generator',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `(*IDGen).Next() uint64`. The first call returns 1, then 2, 3, and so on. It is called from many goroutines at once, and two calls must never return the same ID. Don't use a mutex: use an atomic in the `IDGen` struct (add a field).",
        "The test calls `Next` 5000 times from 50 goroutines and checks the IDs are exactly 1..5000.",
      ),
      starter: `package main

import (
	"fmt"
	"sync/atomic"
)

type IDGen struct {
	// TODO: add an atomic counter
}

// Next returns the next unique ID, starting at 1.
func (g *IDGen) Next() uint64 {
	// TODO
	return 0
}

var _ atomic.Uint64

func main() {
	var g IDGen
	fmt.Println(g.Next(), g.Next(), g.Next())
}`,
      solution: `package main

import (
	"fmt"
	"sync/atomic"
)

type IDGen struct {
	last atomic.Uint64
}

// Next returns the next unique ID, starting at 1.
func (g *IDGen) Next() uint64 {
	return g.last.Add(1)
}

var _ atomic.Uint64

func main() {
	var g IDGen
	fmt.Println(g.Next(), g.Next(), g.Next())
}`,
      hints: [
        "Add a field `last atomic.Uint64` to the struct; its zero value is 0.",
        "`Add` returns the **new** value, so the increment and the read are one indivisible step.",
        "`return g.last.Add(1)`. Note that `g.last.Add(1); return g.last.Load()` would be wrong: another goroutine can add in between.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"testing"
)

func TestNextUnique(t *testing.T) {
	var g IDGen
	var wg sync.WaitGroup
	ids := make([][]uint64, 50)
	for w := range 50 {
		wg.Go(func() {
			for range 100 {
				ids[w] = append(ids[w], g.Next())
			}
		})
	}
	wg.Wait()
	seen := make([]bool, 5001)
	for _, list := range ids {
		for _, id := range list {
			if id < 1 || id > 5000 {
				t.Fatalf("ID %d outside 1..5000", id)
			}
			if seen[id] {
				t.Fatalf("ID %d returned twice", id)
			}
			seen[id] = true
		}
	}
	if next := g.Next(); next != 5001 {
		t.Fatalf("after 5000 calls Next() = %d, want 5001", next)
	}
}`,
      },
      expectedOutputDescription: '`TestNextUnique` passes.',
    },
    {
      id: 'l4-atomics-ex2',
      title: 'A lock-free slot limiter with CompareAndSwap',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "`Limiter` allows at most `max` holders at once. Implement:",
        "- `TryAcquire() bool`: if fewer than `max` slots are in use, take one and return true; otherwise return false. The count must **never** exceed `max`, even when many goroutines call it at once.\n- `Release()`: give a slot back.",
        "`inUse.Add(1)` followed by a check is not enough: for a moment the count would be above `max`, and a concurrent caller could be wrongly refused. Write a `CompareAndSwap` loop.",
      ),
      starter: `package main

import (
	"fmt"
	"sync/atomic"
)

type Limiter struct {
	max   int64
	inUse atomic.Int64
}

func (l *Limiter) TryAcquire() bool {
	// TODO: Load, check against max, CompareAndSwap(cur, cur+1), retry on failure.
	return false
}

func (l *Limiter) Release() {
	// TODO
}

func main() {
	l := &Limiter{max: 2}
	fmt.Println(l.TryAcquire(), l.TryAcquire(), l.TryAcquire())
	l.Release()
	fmt.Println(l.TryAcquire())
}`,
      solution: `package main

import (
	"fmt"
	"sync/atomic"
)

type Limiter struct {
	max   int64
	inUse atomic.Int64
}

func (l *Limiter) TryAcquire() bool {
	for {
		cur := l.inUse.Load()
		if cur >= l.max {
			return false
		}
		if l.inUse.CompareAndSwap(cur, cur+1) {
			return true
		}
	}
}

func (l *Limiter) Release() {
	l.inUse.Add(-1)
}

func main() {
	l := &Limiter{max: 2}
	fmt.Println(l.TryAcquire(), l.TryAcquire(), l.TryAcquire())
	l.Release()
	fmt.Println(l.TryAcquire())
}`,
      hints: [
        "Loop forever: `cur := l.inUse.Load()`; if `cur >= l.max` return false.",
        "Otherwise `if l.inUse.CompareAndSwap(cur, cur+1) { return true }`; if the CAS fails, someone else changed the count, so loop and look again.",
        "`Release` can simply `l.inUse.Add(-1)`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"sync/atomic"
	"testing"
)

func TestLimiterSequential(t *testing.T) {
	l := &Limiter{max: 2}
	if !l.TryAcquire() || !l.TryAcquire() {
		t.Fatal("first two TryAcquire calls should succeed")
	}
	if l.TryAcquire() {
		t.Fatal("third TryAcquire should fail with max 2")
	}
	l.Release()
	if !l.TryAcquire() {
		t.Fatal("TryAcquire after Release should succeed")
	}
}

func TestLimiterConcurrent(t *testing.T) {
	l := &Limiter{max: 10}
	var granted atomic.Int64
	var wg sync.WaitGroup
	for range 200 {
		wg.Go(func() {
			if l.TryAcquire() {
				granted.Add(1)
			}
		})
	}
	wg.Wait()
	if g := granted.Load(); g != 10 {
		t.Fatalf("granted %d slots, want exactly 10", g)
	}
	if n := l.inUse.Load(); n != 10 {
		t.Fatalf("inUse = %d, want 10", n)
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
  ],
  summary: [
    'sync/atomic performs single-value operations indivisibly; concurrent Adds never lose updates.',
    'Use the typed values from Go 1.19 (Int64, Uint64, Bool, Pointer[T]); they forbid plain access and fix 64-bit alignment.',
    'Add returns the new value, Swap the old one, CompareAndSwap whether it swapped.',
    'A CAS loop (Load, decide, CompareAndSwap, retry) handles updates that depend on the current value.',
    "Go's atomics are sequentially consistent: observing a Store also makes the writes before it visible.",
    'Never mix atomic and plain access, never Load+Store where Add or CAS is needed, never copy an atomic.',
  ],
  furtherReading: [
    { title: 'Package sync/atomic', url: 'https://pkg.go.dev/sync/atomic', kind: 'package' },
    { title: 'The Go Memory Model: Atomic Values', url: 'https://go.dev/ref/mem#atomic', kind: 'spec' },
    { title: 'Go 1.19 release notes: atomic types', url: 'https://go.dev/doc/go1.19#atomic_types', kind: 'official' },
  ],
  thinking: {
    model: 'An atomic operation is one read-modify-write that no other goroutine can split. It is ideal for a single independent number, flag or pointer, and every access to that value, reads included, must go through the atomic API.',
    questions: [
      'Is this a single value with no invariant tying it to other fields?',
      'Does every read and write of it use atomic methods?',
      'Is the update a plain Add or Swap, or a computed change that needs a CompareAndSwap loop?',
      'Could the value be copied (passed by value, a struct copied)?',
    ],
    approach: [
      'Use the typed atomics (`atomic.Int64`, `atomic.Bool`, `atomic.Pointer[T]`) so plain access does not compile.',
      'Use Add for counters, Load and Store for flags, Swap to take-and-reset.',
      'For conditional updates, write a CAS loop: Load, compute, CompareAndSwap, retry on failure.',
      'Run `go vet` and `-race` to catch copies and mixed access.',
    ],
    rulesOfThumb: [
      'Load then Store is a lost update waiting to happen; use Add or CAS.',
      'If two atomics must agree with each other, you need a mutex instead.',
      'Prefer the typed atomics over the old `atomic.AddInt64(&x, 1)` functions: they forbid plain access and handle alignment.',
    ],
    misconceptions: [
      {
        myth: 'Atomics are always faster than a mutex.',
        reality: 'Under heavy contention a CAS loop keeps retrying; atomics shine for simple, lightly contended single values, so measure the real workload.',
      },
    ],
    models: ['invariants-first', 'measure-before-optimizing'],
  },
}
