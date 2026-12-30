import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

const stateCode = `package main

import (
	"fmt"
	"sync"
)

func main() {
	var mu sync.RWMutex

	mu.RLock()
	mu.RLock() // a second reader is fine
	fmt.Println("writer can lock:", mu.TryLock())
	mu.RUnlock()
	mu.RUnlock()

	fmt.Println("writer can lock:", mu.TryLock())
	fmt.Println("reader can lock:", mu.TryRLock())
	mu.Unlock()

	fmt.Println("reader can lock:", mu.TryRLock())
	mu.RUnlock()
}`

const mu = (readers: number, writer: boolean, changed = true) => ({
  name: 'mu',
  type: 'sync.RWMutex',
  value: `{readers: ${readers}, writer: ${writer}}`,
  changed,
})

export const lesson: Lesson = {
  id: 'l4-rwmutex',
  moduleId: 'l4-m19-rwmutex',
  title: 'Readers and writers with RWMutex',
  minutes: 12,
  objectives: [
    'Use `RLock`/`RUnlock` for reads and `Lock`/`Unlock` for writes on a `sync.RWMutex`',
    'Explain writer preference and why it forbids recursive read locking',
    'Explain why upgrading a read lock to a write lock deadlocks, and the re-check pattern that replaces it',
    'Judge when an RWMutex is actually faster than a Mutex',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "Many shared structures are read far more often than they are written: configuration, routing tables, caches, feature flags. With a plain `Mutex`, readers queue up behind each other even though concurrent reads can't conflict. `sync.RWMutex` relaxes that: **any number of readers** may hold the lock together, **or one writer** may hold it alone.",
    "That sounds like a free speed-up, but it isn't always one. An RWMutex costs more per operation than a Mutex, it can't be upgraded from read to write, and its writer preference makes recursive read locking a deadlock. This lesson covers the semantics, the two classic deadlocks, and how to decide whether it is worth it.",
  ),
  analogy: md(
    "A museum gallery: any number of visitors may look at the paintings at the same time, but when a curator needs to rehang a wall, the gallery is cleared and closed until they're done. Once a curator is waiting at the door, new visitors are held outside so the curator isn't kept waiting forever by a steady stream of guests.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'rwmutex', workers: 3 } },
    caption: md(
      "**Conceptual simulation.** Three readers call `Get` (`RLock`, a slow read, `RUnlock`) twice each, and one writer calls `Set` (`Lock`, write, `Unlock`). In the default run all three readers hold the read lock at once. The writer's `Lock` then waits for the last reader, and readers coming back for their second `Get` block in `RLock` even though only a reader holds the lock: that is **writer preference**. When the writer calls `Unlock`, all three queued readers get the read lock together. Tick *plain sync.Mutex* to compare: the reads take turns and the run takes longer.",
    ),
  },
  moreVisuals: [
    {
      spec: {
        kind: 'exec',
        props: {
          title: 'RWMutex states, probed with TryLock and TryRLock',
          code: stateCode,
          steps: [
            { line: 9, note: 'A zero `RWMutex` is unlocked. Its state is shown symbolically (the real struct has a reader count, semaphores and an inner Mutex).', frames: [{ func: 'main', vars: [mu(0, false)] }] },
            { line: 11, note: 'First reader acquires the read lock.', frames: [{ func: 'main', vars: [mu(1, false)] }] },
            { line: 12, note: 'A second reader joins: read locks are shared.', frames: [{ func: 'main', vars: [mu(2, false)] }] },
            { line: 13, note: '`TryLock` asks for the write lock. Readers hold the lock, so it fails immediately (it never blocks).', frames: [{ func: 'main', vars: [mu(2, false, false)] }], output: 'writer can lock: false\n' },
            { line: 15, note: 'Both readers release.', frames: [{ func: 'main', vars: [mu(0, false)] }], output: 'writer can lock: false\n' },
            { line: 17, note: 'With no readers, `TryLock` succeeds: main now holds the write lock.', frames: [{ func: 'main', vars: [mu(0, true)] }], output: 'writer can lock: false\nwriter can lock: true\n' },
            { line: 18, note: 'While a writer holds the lock, readers are excluded too: `TryRLock` fails.', frames: [{ func: 'main', vars: [mu(0, true, false)] }], output: 'writer can lock: false\nwriter can lock: true\nreader can lock: false\n' },
            { line: 19, note: 'The writer releases.', frames: [{ func: 'main', vars: [mu(0, false)] }], output: 'writer can lock: false\nwriter can lock: true\nreader can lock: false\n' },
            { line: 21, note: 'Now a reader can get in again.', frames: [{ func: 'main', vars: [mu(1, false)] }], output: 'writer can lock: false\nwriter can lock: true\nreader can lock: false\nreader can lock: true\n' },
            { line: 22, note: 'Release the read lock; the mutex is back to its zero state.', frames: [{ func: 'main', vars: [mu(0, false)] }], output: 'writer can lock: false\nwriter can lock: true\nreader can lock: false\nreader can lock: true\n' },
          ],
        },
      },
      caption: md(
        "A hand-written trace of a real, single-goroutine program (output verified with Go 1.27). `TryLock` and `TryRLock` are used here only to *probe* the state without blocking; normal code calls `Lock` and `RLock`. Rule shown: readers share, a writer excludes everyone.",
      ),
    },
  ],
  internals: md(
    "### Guarantees (sync package docs and the memory model)",
    "- The lock can be held by **any number of readers or a single writer**. The zero value is unlocked; it must not be copied after first use.\n- **Writer preference:** if a goroutine calls `Lock` while readers hold the lock, *new* `RLock` calls block until that writer has acquired and released it. So a goroutine that already holds a read lock must never call `RLock` again: if a writer arrived in between, the second `RLock` waits for the writer, which waits for the first read lock. The docs state this \"prohibits recursive read-locking\".\n- **No upgrades or downgrades:** an `RLock` cannot be upgraded to a `Lock`, nor a `Lock` downgraded. Calling `Lock` while holding `RLock` waits for all readers to leave, including yourself, so it blocks forever.\n- Happens-before: each `Unlock` synchronizes before later `Lock`s, and before any `RLock` that observes it; each `RUnlock` synchronizes before the next `Lock`.",
    "### How gc implements it (implementation detail)",
    "An RWMutex is an inner `Mutex` that serializes writers, plus an atomic **reader count** and two semaphores. `RLock` is one atomic add when no writer is around. A writer takes the inner mutex, then subtracts a huge constant (`rwmutexMaxReaders`, 2^30) from the reader count, which makes the count negative so new readers see a pending writer and park; the writer then waits for the readers already inside to drain.",
    "### When it's actually faster",
    "Each `RLock` still performs an atomic write to the shared reader counter. On many cores, readers contend on that one cache line, so for tiny critical sections (a single map lookup) an RWMutex is often **no faster, or slower**, than a Mutex. It wins when reads are much more frequent than writes **and** read critical sections are long enough that running them in parallel matters. Benchmark with your real workload (`go test -bench`, with `-cpu` set to several values) before switching. For read-mostly data that changes rarely, also consider `atomic.Pointer[T]` holding an immutable snapshot (module 22).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

// Config is read constantly and written rarely. mu guards values.
type Config struct {
	mu     sync.RWMutex
	values map[string]string
}

func (c *Config) Get(key string) (string, bool) {
	c.mu.RLock() // shared: many readers at once
	defer c.mu.RUnlock()
	v, ok := c.values[key]
	return v, ok
}

func (c *Config) Set(key, value string) {
	c.mu.Lock() // exclusive: waits for readers to leave
	defer c.mu.Unlock()
	c.values[key] = value
}

func main() {
	cfg := &Config{values: map[string]string{"mode": "fast"}}

	// Readers really do share the lock: all three are inside at once.
	// With a plain Mutex, inside.Wait() would deadlock.
	var inside, wg sync.WaitGroup
	inside.Add(3)
	for range 3 {
		wg.Go(func() {
			cfg.mu.RLock()
			inside.Done()
			inside.Wait()
			cfg.mu.RUnlock()
		})
	}
	wg.Wait()
	fmt.Println("3 readers held the read lock together")

	// A read-heavy workload with one writer.
	var reads atomic.Int64
	for range 10 {
		wg.Go(func() {
			for range 100 {
				if _, ok := cfg.Get("mode"); ok {
					reads.Add(1)
				}
			}
		})
	}
	wg.Go(func() { cfg.Set("mode", "safe") })
	wg.Wait()

	mode, _ := cfg.Get("mode")
	fmt.Println("reads:", reads.Load(), "final mode:", mode)
}`,
    expectedOutput: `3 readers held the read lock together
reads: 1000 final mode: safe`,
  },
  walkthrough: [
    { lines: [9, 13], text: "Same layout as with a Mutex: the lock sits above the data it guards." },
    { lines: [15, 20], text: "Reads take the **read** lock. Many goroutines can be inside `Get` at the same time." },
    { lines: [22, 26], text: "Writes take the **write** lock, which waits until every reader has left and keeps new readers out while the write happens." },
    { lines: [31, 44], text: "Proof that read locks are shared: each goroutine takes `RLock` and then waits until all three are inside. That only completes because all three hold the read lock at once. With a `Mutex` the second goroutine would block in `Lock` and `inside.Wait()` would never return." },
    { lines: [46, 58], text: "Ten readers and one writer. The writer may land before, between or after any reads, so individual readers see either value, but every read succeeds and the final value is the written one." },
    { lines: [60, 61], text: "Deterministic totals: 10 × 100 = 1000 reads, and the mode ends as \"safe\"." },
  ],
  mistakes: [
    {
      title: 'Upgrading a read lock',
      wrong: `func (c *Cache) GetOrLoad(k string) string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	if v, ok := c.m[k]; ok {
		return v
	}
	c.mu.Lock() // waits for all readers... including us
	defer c.mu.Unlock()
	c.m[k] = load(k)
	return c.m[k]
}`,
      right: `func (c *Cache) GetOrLoad(k string) string {
	c.mu.RLock()
	v, ok := c.m[k]
	c.mu.RUnlock()
	if ok {
		return v
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if v, ok := c.m[k]; ok { // re-check: someone may have loaded it
		return v
	}
	c.m[k] = load(k)
	return c.m[k]
}`,
      explanation: md(
        "`Lock` waits for every reader to leave, and this goroutine is one of them. In a program where nothing else can run:",
        fence(`fatal error: all goroutines are asleep - deadlock!

goroutine 1 [sync.RWMutex.Lock]:`, 'text'),
        "Release the read lock, take the write lock, and **re-check**, because another goroutine may have done the work in between.",
      ),
    },
    {
      title: 'Recursive read locking',
      wrong: `func (c *Cache) Get(k string) string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.m[k]
}

func (c *Cache) GetBoth(a, b string) (string, string) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.Get(a), c.Get(b) // RLock while holding RLock
}`,
      right: `func (c *Cache) GetBoth(a, b string) (string, string) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.m[a], c.m[b]
}`,
      explanation: "Usually this works, which is what makes it dangerous. If a writer calls `Lock` between the outer and inner `RLock`, writer preference makes the inner `RLock` wait for the writer, and the writer waits for the outer read lock: a deadlock that appears only under load. Use `...Locked` helpers just as with a Mutex.",
    },
    {
      title: 'Writing under a read lock',
      wrong: `func (c *Counter) Hit(page string) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	c.hits[page]++ // a write!
}`,
      right: `func (c *Counter) Hit(page string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.hits[page]++
}`,
      explanation: "Read locks don't exclude each other, so several goroutines write the map at once: a data race, and likely `fatal error: concurrent map writes`. The read lock is only for code that does not modify the guarded state.",
    },
    {
      title: 'Switching to RWMutex without measuring',
      wrong: `// "reads are common, so RWMutex must be faster"
mu sync.RWMutex // guards a tiny map lookup`,
      right: `// benchmark both under realistic parallelism first:
// go test -bench=. -cpu=1,4,16`,
      explanation: "For very short read sections, every `RLock` still writes a shared atomic counter, so readers contend anyway and the RWMutex's extra bookkeeping can make it slower than a Mutex. Choose it because a benchmark says so.",
    },
  ],
  bestPractices: [
    "Use `RLock`/`RUnlock` only for code that does not modify the guarded state; everything else takes `Lock`.",
    "Never take a second read lock while holding one, and never try to upgrade: release, `Lock`, and re-check.",
    "Pair each lock with a deferred unlock of the *same kind* (`RLock` with `RUnlock`).",
    "Prefer a plain Mutex until a benchmark shows read contention; consider `atomic.Pointer` snapshots for rarely changing data.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'This single goroutine probes the lock state without blocking. What does it print?',
      code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	var mu sync.RWMutex
	mu.RLock()
	fmt.Println(mu.TryRLock(), mu.TryLock())
	mu.RUnlock()
	mu.RUnlock()
	mu.Lock()
	fmt.Println(mu.TryRLock(), mu.TryLock())
	mu.Unlock()
}`,
      answer: `true false
false false`,
      explanation: "While a read lock is held, another read lock succeeds (now two readers) but a write lock does not. After both are released, main takes the write lock, and then neither a read nor another write lock is available.",
    },
    {
      kind: 'mcq',
      prompt: 'Goroutine A holds a read lock. Goroutine B calls `Lock` and blocks. Now goroutine C calls `RLock`. What happens to C?',
      options: [
        'C gets the read lock immediately, since only readers hold it',
        'C blocks until B has acquired and released the write lock',
        'C panics',
        'B is cancelled so C can proceed',
      ],
      answer: 1,
      explanation: "Writer preference: once a writer is waiting, new readers queue behind it so writers can't be starved by a continuous stream of readers.",
    },
    {
      kind: 'findbug',
      prompt: 'This method deadlocks the first time a key is missing. Click the line responsible.',
      code: `func (s *Sessions) Touch(id string) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if _, ok := s.m[id]; !ok {
		s.mu.Lock()
		s.m[id] = time.Now()
		s.mu.Unlock()
	}
}`,
      bugLines: [5],
      explanation: "`Lock` while holding `RLock` waits for all readers, including this goroutine: an upgrade, which RWMutex does not support. Release the read lock first (no defer), then `Lock` and re-check.",
    },
    {
      kind: 'mcq',
      prompt: 'When is an RWMutex most likely to outperform a Mutex?',
      options: [
        'Writes are frequent and critical sections are tiny',
        'Reads vastly outnumber writes and read critical sections do meaningful work',
        'There is only one goroutine',
        'Always; it is a strict upgrade',
      ],
      answer: 1,
      explanation: "Parallel readers only pay off if reading takes long enough to overlap usefully. With tiny sections the shared reader counter becomes the bottleneck.",
    },
  ],
  exercises: [
    {
      id: 'l4-rwmutex-ex1',
      title: 'Get-or-compute without upgrading',
      kind: 'debug',
      difficulty: 'medium',
      prompt: md(
        "`Memo.Get(key, compute)` returns the cached value for `key`, computing and storing it on a miss. The current version tries to upgrade its read lock on a miss and hangs.",
        "Fix it: check under the read lock, release it, take the write lock, **re-check**, and only then compute. The test calls `Get` for the same key from 20 goroutines at once and requires `compute` to run **exactly once**.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

// Memo caches computed values. mu guards vals.
type Memo struct {
	mu   sync.RWMutex
	vals map[string]int
}

func NewMemo() *Memo {
	return &Memo{vals: map[string]int{}}
}

// Get returns the value for key, calling compute at most once per key.
func (m *Memo) Get(key string, compute func() int) int {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if v, ok := m.vals[key]; ok {
		return v
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	v := compute()
	m.vals[key] = v
	return v
}

func main() {
	m := NewMemo()
	fmt.Println(m.Get("answer", func() int { return 42 }))
	fmt.Println(m.Get("answer", func() int { return 0 }))
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

// Memo caches computed values. mu guards vals.
type Memo struct {
	mu   sync.RWMutex
	vals map[string]int
}

func NewMemo() *Memo {
	return &Memo{vals: map[string]int{}}
}

// Get returns the value for key, calling compute at most once per key.
func (m *Memo) Get(key string, compute func() int) int {
	m.mu.RLock()
	v, ok := m.vals[key]
	m.mu.RUnlock()
	if ok {
		return v
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	if v, ok := m.vals[key]; ok { // someone else computed it meanwhile
		return v
	}
	v = compute()
	m.vals[key] = v
	return v
}

func main() {
	m := NewMemo()
	fmt.Println(m.Get("answer", func() int { return 42 }))
	fmt.Println(m.Get("answer", func() int { return 0 }))
}`,
      hints: [
        "`Lock` while holding `RLock` waits for every reader, including yourself.",
        "Drop the `defer RUnlock()`: read the map, then call `RUnlock()` explicitly before deciding what to do.",
        "After taking the write lock, look the key up again: another goroutine may have stored it between your `RUnlock` and your `Lock`.",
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

func TestMemoOnce(t *testing.T) {
	m := NewMemo()
	var calls atomic.Int64
	compute := func() int {
		calls.Add(1)
		time.Sleep(5 * time.Millisecond)
		return 7
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		var wg sync.WaitGroup
		for range 20 {
			wg.Go(func() {
				if v := m.Get("k", compute); v != 7 {
					t.Errorf("Get = %d, want 7", v)
				}
			})
		}
		wg.Wait()
	}()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("Get did not return within 2s: deadlock")
	}
	if n := calls.Load(); n != 1 {
		t.Fatalf("compute ran %d times, want exactly 1", n)
	}
	if v := m.Get("k", func() int { return -1 }); v != 7 {
		t.Fatalf("cached Get = %d, want 7", v)
	}
}`,
      },
      expectedOutputDescription: '`TestMemoOnce` passes: no deadlock, and compute runs exactly once.',
    },
  ],
  summary: [
    '`sync.RWMutex`: many readers (`RLock`) or one writer (`Lock`), never both.',
    'Writer preference: once a writer waits, new readers block; so recursive read locking can deadlock.',
    'No upgrades: release the read lock, take the write lock, and re-check.',
    'Only take the read lock for code that does not modify state.',
    'RLock still writes a shared counter; RWMutex beats Mutex only for read-heavy, non-trivial read sections. Measure.',
  ],
  furtherReading: [
    { title: 'Package sync: RWMutex', url: 'https://pkg.go.dev/sync#RWMutex', kind: 'package' },
    { title: 'The Go Memory Model: Locks', url: 'https://go.dev/ref/mem#locks', kind: 'spec' },
    { title: 'Package testing: Benchmarks', url: 'https://pkg.go.dev/testing#hdr-Benchmarks', kind: 'package' },
  ],
  glossary: ['rwmutex', 'mutex', 'deadlock', 'writer-preference', 'critical-section'],
  thinking: {
    model: 'An RWMutex is a room many readers can share but a writer must have alone. It wins only when reads vastly outnumber writes and each read holds the lock long enough for sharing to matter; otherwise its extra bookkeeping makes it slower than a plain Mutex.',
    questions: [
      'What is the read/write ratio, and how long is each critical section?',
      'Is there a path where a goroutine holding RLock calls RLock again, or Lock?',
      "Does any 'read' path actually modify state (lazy init, caching, counters)?",
      'Has a benchmark under realistic parallelism shown it beats `sync.Mutex`?',
    ],
    approach: [
      'Start with a Mutex.',
      'Profile contention; switch only if reads dominate and contention is real.',
      'For get-or-compute: RLock and check, RUnlock, then Lock and check again before writing.',
      'Benchmark both versions under realistic parallelism before keeping the change.',
    ],
    rulesOfThumb: [
      'Never upgrade: RLock followed by Lock in the same goroutine deadlocks.',
      'Recursive RLock can deadlock once a writer is waiting, because a waiting writer blocks new readers.',
      'For data that changes rarely, an `atomic.Pointer` to an immutable snapshot can beat both locks.',
    ],
    misconceptions: [
      {
        myth: 'RWMutex is always faster for read-heavy code.',
        reality: 'For short critical sections the reader bookkeeping can cost more than the parallel reads save; measure.',
      },
    ],
    models: ['read-write-ratio', 'measure-before-optimizing'],
  },
}
