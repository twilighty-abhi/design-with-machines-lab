import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6d.ts'

export const lesson: Lesson = {
  id: 'l6-concurrency-lock-free',
  moduleId: 'l6-m26-advanced-concurrency',
  title: 'Lock-free with sync/atomic',
  minutes: 16,
  glossary: ['compare-and-swap', 'atomic', 'copy-on-write', 'memory-model'],
  objectives: [
    'Write compare-and-swap (CAS) retry loops with the typed atomics in sync/atomic',
    'Publish immutable snapshots with atomic.Pointer (copy-on-write)',
    'Build and reason about a lock-free stack, and explain why the classic ABA problem is rarer in Go but not impossible',
    'Decide when atomics beat a mutex and when they just make code harder to verify',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "A mutex makes other goroutines **wait**. A lock-free algorithm never waits for a lock: each goroutine reads the current state, computes a new one, and installs it with a single atomic **compare-and-swap** (CAS). CAS stores the new value only if the variable still holds the value you read. If another goroutine got there first, the CAS fails and you retry with fresh data. Some goroutine always makes progress, and no goroutine can block others by being descheduled while holding a lock.",
    "Go's `sync/atomic` provides the building blocks: typed values `atomic.Int64`, `atomic.Uint32`, `atomic.Bool`, `atomic.Value` and the generic `atomic.Pointer[T]` (Go 1.19), each with `Load`, `Store`, `Swap` and `CompareAndSwap` (and `Add` for integers). Two patterns cover most real uses: **CAS loops** for small read-modify-write updates, and **copy-on-write snapshots** published through `atomic.Pointer`.",
  ),
  analogy: md(
    "A shared whiteboard with one number on it. To update it, you read the number, work out the new value at your desk, then walk up and say: \"if it still says 41, change it to 42\". If someone changed it while you were at your desk, you don't overwrite their work; you read the new number and redo your calculation. Nobody ever holds the marker while thinking.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'race', workers: 3 } },
    caption: md(
      "A **conceptual simulation** of lost updates: several goroutines do `counter++` (load, add, store) without synchronization, and increments disappear when their load/store pairs interleave. A CAS loop fixes this without a lock: a store based on a stale load fails and retries instead of overwriting someone else's increment.",
    ),
  },
  internals: md(
    "### Spec and library guarantees",
    "- The Go memory model (since its 2022 revision) defines atomics as **sequentially consistent**: if the effect of atomic operation A is observed by atomic operation B, then A *happens before* B. So a goroutine that `Load`s a pointer published with `Store` also sees every write made before the `Store`.\n- `CompareAndSwap(old, new)` atomically compares and, only if equal, stores; it reports whether it swapped. For `atomic.Pointer[T]` the comparison is pointer identity.\n- Every access to a variable used atomically must be atomic. Mixing `x.Add(1)` with a plain read of the same memory is a data race. The typed atomics (Go 1.19) make that hard to get wrong because the value is only reachable through methods.\n- Atomic types must not be copied after first use. They contain a `noCopy` marker that `go vet` checks.",
    "### gc implementation detail",
    "On amd64, `Load` and `Store` compile to ordinary moves (a store uses `XCHG` to get a full fence), `Add` is `LOCK XADD`, and `CompareAndSwap` is `LOCK CMPXCHG`; arm64 uses its atomic instructions similarly. The compiler treats these as intrinsics, so there's no function call. An uncontended atomic costs a few nanoseconds, but a hot atomic still bounces its cache line between cores, so heavily shared atomics are contended too, just with less overhead than a mutex.",
    "### Why `atomic.Pointer` instead of a mutex for config",
    "Readers of a read-mostly value (configuration, routing tables, feature flags) do a single `Load`: no lock, no waiting, no contention between readers. Writers build a whole new value and publish it. The rule that makes this safe: **never modify a value after publishing it**. Readers may still be using the old one, and the GC keeps it alive until they finish.",
  ),
  deepDive: md(
    "### The ABA problem, and why Go mostly avoids it",
    "In C, a lock-free stack can fail like this: thread 1 reads `head = A` (next `B`) and is paused. Thread 2 pops A, pops B, frees both, then pushes a newly allocated node that happens to reuse A's address. Thread 1 wakes, its CAS(head, A, B) **succeeds** because the address matches, and the stack now points at freed memory B.",
    "In Go, memory isn't reused while any goroutine still holds a pointer to it, because the garbage collector only reclaims unreachable objects. Thread 1's `old` keeps A alive, so no new node can get A's address. Plain heap-allocated nodes (as in the example) are therefore safe from this form of ABA.",
    "ABA comes back when **you** recycle things: nodes kept in a free list or a `sync.Pool`, slots in a preallocated array addressed by index, or a version counter that wraps. The usual fix is to pair the value with a counter that increments on every change and CAS both together (for example, pack a 32-bit index and a 32-bit generation into one `atomic.Uint64`).",
    "### When to stop",
    "Lock-free code is hard to review and easy to get subtly wrong. Use it for single-word state (counters, flags, max/min, a snapshot pointer) and well-known structures. For anything that updates two related fields, a mutex is clearer and usually fast enough; measure before choosing.",
    fence(`// Fine: one word, one CAS.
hits.Add(1)

// Prefer a mutex: two fields must change together.
mu.Lock()
balance -= amount
history = append(history, amount)
mu.Unlock()`),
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

// Config is never modified after it is published.
type Config struct {
	Version int
	Limits  map[string]int
}

var current atomic.Pointer[Config]

// update applies f in a compare-and-swap loop until no one else
// has published a newer Config in the meantime.
func update(f func(old *Config) *Config) {
	for {
		old := current.Load()
		next := f(old)
		if current.CompareAndSwap(old, next) {
			return
		}
	}
}

type node struct {
	v    int
	next *node
}

// Stack is a lock-free LIFO (a Treiber stack).
type Stack struct {
	head atomic.Pointer[node]
}

func (s *Stack) Push(v int) {
	n := &node{v: v}
	for {
		old := s.head.Load()
		n.next = old
		if s.head.CompareAndSwap(old, n) {
			return
		}
	}
}

func (s *Stack) Pop() (int, bool) {
	for {
		old := s.head.Load()
		if old == nil {
			return 0, false
		}
		if s.head.CompareAndSwap(old, old.next) {
			return old.v, true
		}
	}
}

func main() {
	current.Store(&Config{Version: 1, Limits: map[string]int{"rps": 100}})

	var wg sync.WaitGroup
	for range 50 {
		wg.Go(func() {
			update(func(old *Config) *Config {
				limits := maps.Clone(old.Limits)
				limits["rps"]++
				return &Config{Version: old.Version + 1, Limits: limits}
			})
		})
	}
	wg.Wait()
	c := current.Load()
	fmt.Println("version", c.Version, "rps", c.Limits["rps"])

	var s Stack
	for i := range 100 {
		wg.Go(func() { s.Push(i) })
	}
	wg.Wait()
	sum, n := 0, 0
	for v, ok := s.Pop(); ok; v, ok = s.Pop() {
		sum += v
		n++
	}
	fmt.Println("popped", n, "sum", sum)
}`,
    expectedOutput: `version 51 rps 150
popped 100 sum 4950`,
  },
  walkthrough: [
    { lines: [10, 16], text: "`Config` is treated as immutable once published. `current` is an `atomic.Pointer[Config]`: readers call `current.Load()` and never take a lock." },
    { lines: [18, 28], text: "The CAS loop: load the current pointer, build a replacement from it, and install it only if `current` still points at `old`. If another goroutine published first, `CompareAndSwap` returns false and we rebuild from the newer config, so no update is lost." },
    { lines: [30, 49], text: "A Treiber stack. `Push` links the new node to the current head, then CASes the head from `old` to `n`. If the head moved meanwhile, it relinks and retries." },
    { lines: [51, 61], text: "`Pop` CASes the head from `old` to `old.next`. Reading `old.next` is safe because nodes are never modified after they are pushed." },
    { lines: [64, 78], text: "50 goroutines each bump `rps` with copy-on-write: clone the map, change the copy, publish a new `Config`. The original map is never written after publication. All 50 updates survive: version 51, rps 150." },
    { lines: [80, 90], text: "100 goroutines push 0..99 concurrently. The pop order depends on scheduling, but the count (100) and sum (4950) don't, so the output is deterministic." },
  ],
  mistakes: [
    {
      title: 'Load, then Store: a lost update in disguise',
      wrong: `func UpdateMax(m *atomic.Int64, v int64) {
	if v > m.Load() {
		m.Store(v) // another goroutine may have stored a bigger value in between
	}
}`,
      right: `func UpdateMax(m *atomic.Int64, v int64) {
	for {
		cur := m.Load()
		if v <= cur || m.CompareAndSwap(cur, v) {
			return
		}
	}
}`,
      explanation: "Each operation is atomic, but the pair isn't. Two goroutines can both load 5, and then the one storing 7 can overwrite the one that stored 9. Any read-modify-write based on a previous `Load` needs a CAS (or `Add`/`Swap` if they express it).",
    },
    {
      title: 'Mutating a value after publishing it',
      wrong: `cfg := current.Load()
cfg.Limits["rps"] = 500 // readers are using this map right now`,
      right: `old := current.Load()
limits := maps.Clone(old.Limits)
limits["rps"] = 500
current.Store(&Config{Version: old.Version + 1, Limits: limits})`,
      explanation: "The atomic pointer only protects the *pointer*. Writing through it races with every reader, and concurrent map writes can crash the program (`fatal error: concurrent map read and map write`). Copy, modify the copy, publish the copy (and use a CAS loop if writers can race).",
    },
    {
      title: 'Copying a struct that contains atomics',
      wrong: `type Stats struct {
	Hits atomic.Int64
}

func snapshot(s Stats) int64 { return s.Hits.Load() }`,
      right: `func snapshot(s *Stats) int64 { return s.Hits.Load() }`,
      explanation: md(
        "A copy of an atomic is a different variable, so the copy doesn't see later updates, and the copy itself races with writers. `go vet` reports it:",
        fence(`main.go:12:17: snapshot passes lock by value: play.Stats contains sync/atomic.Int64 contains sync/atomic.noCopy`, 'text'),
      ),
    },
    {
      title: 'Side effects inside the CAS loop body',
      wrong: `update(func(old *Config) *Config {
	log.Printf("bumping version %d", old.Version) // may run many times
	metrics.Inc("config_updates")
	return &Config{Version: old.Version + 1}
})`,
      right: `update(func(old *Config) *Config {
	return &Config{Version: old.Version + 1} // pure: safe to retry
})
log.Print("config updated")`,
      explanation: "A CAS loop may call the function several times under contention. Keep it a pure computation from `old` to `next`, and do logging, metrics or I/O once, after the loop succeeds.",
    },
  ],
  bestPractices: [
    "Use the typed atomics (`atomic.Int64`, `atomic.Bool`, `atomic.Pointer[T]`) instead of the old `atomic.AddInt64(&x, 1)` functions.",
    "Express read-modify-write as `Add`/`Swap` when possible, otherwise as a CAS loop around a pure function.",
    "Publish read-mostly data as an immutable snapshot through `atomic.Pointer`; never mutate it afterwards.",
    "Use atomics for single words; use a mutex when several fields must change together.",
    "Run tests with `-race` on a machine with cgo enabled. The race detector understands atomics and reports mixed atomic and plain access. On Linux, `-race` needs cgo (`CGO_ENABLED=1` and a C compiler); see [Using the race detector](/lesson/l4-race-detector).",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Single-goroutine atomics. What is printed?',
      code: `package main

import (
	"fmt"
	"sync/atomic"
)

func main() {
	var x atomic.Int64
	x.Store(5)
	fmt.Println(x.CompareAndSwap(4, 10), x.Load())
	fmt.Println(x.CompareAndSwap(5, 10), x.Load())
	fmt.Println(x.Swap(1), x.Add(2))
}`,
      answer: `false 5
true 10
10 3`,
      explanation: "The first CAS expects 4, but the value is 5, so nothing changes. The second expects 5 and succeeds, storing 10. `Swap(1)` returns the old value 10 and `Add(2)` returns the new value 3. Arguments are evaluated left to right, so the Swap happens first.",
    },
    {
      kind: 'findbug',
      prompt: 'Concurrent calls to `Record` sometimes lose the true minimum latency. Click the line that makes the update non-atomic.',
      code: `type Latency struct {
	min atomic.Int64
}

func (l *Latency) Record(d int64) {
	cur := l.min.Load()
	if cur == 0 || d < cur {
		l.min.Store(d)
	}
}`,
      bugLines: [8],
      explanation: "Between the `Load` on line 6 and the `Store` on line 8 another goroutine may store a smaller value, which this `Store` then overwrites. Replace it with `CompareAndSwap(cur, d)` in a loop that reloads `cur` when the CAS fails.",
    },
    {
      kind: 'mcq',
      prompt: 'Why is the classic ABA failure of a lock-free stack unlikely with plain heap-allocated nodes in Go?',
      options: [
        'Because Go\'s CompareAndSwap compares contents, not addresses',
        'Because the garbage collector does not reuse a node\'s memory while any goroutine still holds a pointer to it',
        'Because Go only runs one goroutine at a time',
        'Because atomic.Pointer locks the node while it is referenced',
      ],
      answer: 1,
      explanation: "ABA needs a node's address to be reused while a stale pointer is still held. The GC never frees reachable memory, so that can't happen with plain allocation. It can still happen if you recycle nodes yourself (free lists, `sync.Pool`, index-based slots).",
    },
    {
      kind: 'mcq',
      prompt: 'A bank account has `balance` and `lastTxID`, which must always change together. What should guard them?',
      options: [
        'Two atomic.Int64 values, updated one after the other',
        'A sync.Mutex (or an atomic.Pointer to an immutable struct holding both)',
        'atomic.Bool as a flag around plain fields',
        'Nothing: 64-bit writes are atomic on amd64',
      ],
      answer: 1,
      explanation: "Two separate atomics can be observed half-updated. Either lock both fields together, or put both in an immutable struct and swap a pointer to it with CAS. Hand-rolled flags around plain fields are just a buggy mutex, and \"atomic on amd64\" is not a Go memory model guarantee.",
    },
  ],
  exercises: [
    {
      id: 'l6-concurrency-lock-free-ex1',
      title: 'A lock-free running maximum',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `UpdateMax(m *atomic.Int64, v int64) bool`. It stores `v` in `*m` if `v` is larger than the current value, and reports whether **this call** changed the value. It must be correct when many goroutines call it at once, without a mutex.",
        "The tests check sequential behavior, then call it 40,000 times from 8 goroutines and require the final maximum to be exact.",
      ),
      starter: `package main

import (
	"fmt"
	"sync/atomic"
)

// UpdateMax raises *m to v if v is larger, and reports whether
// this call changed the stored value. It is safe for concurrent use.
func UpdateMax(m *atomic.Int64, v int64) bool {
	// TODO: load the current value; if v is larger, try CompareAndSwap,
	// and retry if another goroutine changed the value first.
	return false
}

func main() {
	var m atomic.Int64
	fmt.Println(UpdateMax(&m, 7), UpdateMax(&m, 3), UpdateMax(&m, 9), m.Load())
}`,
      solution: `package main

import (
	"fmt"
	"sync/atomic"
)

// UpdateMax raises *m to v if v is larger, and reports whether
// this call changed the stored value. It is safe for concurrent use.
func UpdateMax(m *atomic.Int64, v int64) bool {
	for {
		cur := m.Load()
		if v <= cur {
			return false
		}
		if m.CompareAndSwap(cur, v) {
			return true
		}
	}
}

func main() {
	var m atomic.Int64
	fmt.Println(UpdateMax(&m, 7), UpdateMax(&m, 3), UpdateMax(&m, 9), m.Load())
}`,
      hints: [
        "Start with `cur := m.Load()`. If `v <= cur`, there's nothing to do: return false.",
        "Otherwise try `m.CompareAndSwap(cur, v)`. If it succeeds, return true.",
        "If the CAS fails, someone else changed the value: loop and load again. A plain `Store` would overwrite a larger value.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"sync"
	"sync/atomic"
	"testing"
)

func TestUpdateMaxSequential(t *testing.T) {
	var m atomic.Int64
	m.Store(-100)
	steps := []struct {
		v    int64
		want bool
		max  int64
	}{{-5, true, -5}, {-50, false, -5}, {-5, false, -5}, {12, true, 12}}
	for _, s := range steps {
		if got := UpdateMax(&m, s.v); got != s.want || m.Load() != s.max {
			t.Fatalf("UpdateMax(%d) = %v with max %d; want %v with max %d", s.v, got, m.Load(), s.want, s.max)
		}
	}
}

func TestUpdateMaxConcurrent(t *testing.T) {
	var m atomic.Int64
	var wg sync.WaitGroup
	var updates atomic.Int64
	for w := range 8 {
		wg.Go(func() {
			for i := range 5000 {
				if UpdateMax(&m, int64(i*8+w)) {
					updates.Add(1)
				}
			}
		})
	}
	wg.Wait()
	if got := m.Load(); got != 39999 {
		t.Fatalf("max = %d, want 39999", got)
	}
	if updates.Load() < 1 {
		t.Fatal("UpdateMax never reported an update")
	}
}` },
      expectedOutputDescription: '`TestUpdateMaxSequential` and `TestUpdateMaxConcurrent` pass.',
    },
  ],
  summary: [
    'Lock-free updates read, compute and install with CompareAndSwap, retrying when another goroutine won.',
    'atomic.Pointer[T] plus immutable values gives lock-free readers for read-mostly data (copy-on-write).',
    'Atomics are sequentially consistent in the Go memory model; every access to an atomic variable must be atomic.',
    'Go\'s GC prevents classic ABA for plain heap nodes; recycling nodes or indexes brings it back.',
    'Use atomics for single words and well-known structures; use a mutex when several fields change together.',
  ],
  furtherReading: [
    { title: 'Package sync/atomic', url: 'https://pkg.go.dev/sync/atomic', kind: 'package' },
    { title: 'The Go Memory Model: Atomic Values', url: 'https://go.dev/ref/mem#atomic', kind: 'spec' },
    { title: 'Russ Cox: Updating the Go Memory Model', url: 'https://research.swtch.com/gomm', kind: 'blog' },
    { title: 'Data Race Detector', url: 'https://go.dev/doc/articles/race_detector', kind: 'official' },
  ],
  thinking: {
    model:
      'Lock-free code is optimistic: take a snapshot, compute privately, and install the result only if nothing changed meanwhile, otherwise try again. It works when the whole shared state fits in one atomic word or one pointer to an immutable value; the moment two fields must change together, you want a lock.',
    questions: [
      'Does the shared state fit in one word, or can it become one pointer to an immutable value?',
      'Between my Load and my Store, can another goroutine change the value? If so, I need CompareAndSwap.',
      'After a value is published through an atomic pointer, does anything still mutate it?',
      'Is the retry loop body free of side effects, so it is safe to run many times?',
      'Has a profile shown that the mutex version is actually too slow?',
    ],
    approach: [
      'Write the mutex version first and keep it as the baseline.',
      'Reduce the shared state to a single word or a pointer to an immutable snapshot.',
      'Write the loop: Load, compute the new value from the old one, CompareAndSwap, retry on failure; keep the body pure.',
      'For read-mostly data, build a new value and Store its pointer; never edit a published value.',
      'Run the tests with `-race` plus a stress test, then benchmark against the mutex baseline.',
    ],
    rulesOfThumb: [
      'Atomics suit counters, flags and snapshot pointers; use a mutex when several fields change together.',
      'A Load followed by a Store is a lost update waiting to happen; use Add or CompareAndSwap.',
      'Treat anything published through atomic.Pointer as frozen.',
      'If the lock-free version is not clearly faster under contention, keep the mutex; it is far easier to verify.',
    ],
    misconceptions: [
      {
        myth: 'Lock-free means faster.',
        reality: 'Under heavy write contention CAS loops retry repeatedly; a mutex can win and is much easier to prove correct.',
      },
      {
        myth: "Go's garbage collector makes the ABA problem impossible.",
        reality: 'It prevents ABA for freshly allocated nodes, but recycling nodes through a pool or using indexes brings it back.',
      },
    ],
    models: ['invariants-first', 'measure-before-optimizing', 'run-it-in-your-head'],
  },
}
