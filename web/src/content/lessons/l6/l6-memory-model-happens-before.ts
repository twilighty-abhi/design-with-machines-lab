import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6a.ts'

export const lesson: Lesson = {
  id: 'l6-memory-model-happens-before',
  moduleId: 'l6-m01-memory-model',
  title: 'Happens-before and synchronization',
  minutes: 18,
  objectives: [
    'Define sequenced-before, synchronized-before and happens-before as the Go memory model uses them',
    'List the synchronizing operations: go statements, channels, sync.Mutex, sync.Once, sync/atomic and package init',
    'Prove that a read observes a write by building a happens-before chain',
    'Explain why goroutine exit and time.Sleep give no ordering guarantee',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "When one goroutine writes a variable and another reads it, which value does the reader see? On a single goroutine the answer is obvious: program order. Across goroutines it is not, because compilers reorder independent memory operations and CPUs buffer writes. The **Go memory model** ([go.dev/ref/mem](https://go.dev/ref/mem)) is the part of the language definition that answers this question.",
    "Its answer is a partial order called **happens-before**. If write *w* happens before read *r*, and no other write to the same variable sneaks in between, *r* is guaranteed to see *w*. If there is no happens-before chain in either direction, the two accesses are concurrent, and when at least one is a write that is a **data race**. The whole model reduces to one practical rule: every shared variable needs a chain of synchronizing operations between the goroutine that writes it and the goroutine that reads it.",
    "You already use those operations: channels, `sync.Mutex`, `sync.WaitGroup`, `sync.Once` and `sync/atomic`. This lesson shows exactly which edge each one creates, so you can reason about *why* your code is correct rather than hoping it is.",
  ),
  analogy: md(
    "Think of two cooks in a kitchen with no clock. Cook A puts a cake in the oven, then rings a bell. Cook B, after hearing the bell, takes the cake out. B never asks *when* A did something; B only knows that everything A did **before ringing** is visible **after hearing**. The bell is the synchronizing operation. Without a bell, B peeking at the oven might see an empty oven, a raw cake or half a cake, and \"waiting a bit\" (`time.Sleep`) doesn't change that: it is not a bell.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'mutex', workers: 3 } },
    caption: md(
      "A **conceptual simulation** of goroutines sharing a counter behind a `sync.Mutex`. Step through it and watch the lock handoff: each `Unlock` is *synchronized before* the next `Lock` returns, so every goroutine's increment is visible to the next holder. That edge, not the mutual exclusion alone, is what makes the final value correct.",
    ),
  },
  internals: md(
    "### Spec guarantee: the three relations",
    "- **Sequenced before**: inside one goroutine, the order the language specifies for statements and expression evaluation.\n- **Synchronized before**: an edge between two *synchronizing operations* in different goroutines, listed below.\n- **Happens before**: the transitive closure of the two. If *a* is sequenced before *b*, *b* is synchronized before *c*, and *c* is sequenced before *d*, then *a* happens before *d*.",
    "A read *r* of variable `x` is allowed to observe write *w* if *w* doesn't happen after *r* and no other write to `x` happens between them. To *guarantee* that *r* sees *w*, you need *w* happens-before *r*.",
    "### Spec guarantee: the synchronizing operations",
    "- **Initialization**: if package p imports q, q's `init` functions complete before any of p's start. All `init` functions complete before `main.main` starts.\n- **go statement**: the `go` statement is synchronized before the new goroutine starts. Writes made before `go f()` are visible inside `f`.\n- **Goroutine exit**: *not* synchronized before anything. A goroutine finishing tells nobody anything; you need a channel, `WaitGroup` or similar.\n- **Channels**: a send is synchronized before the corresponding receive completes. Closing a channel is synchronized before a receive that returns because the channel is closed. For an **unbuffered** channel, the receive is also synchronized before the send completes. For capacity C, the k-th receive is synchronized before the (k+C)-th send completes, which is why a buffered channel works as a semaphore.\n- **Locks**: for `sync.Mutex` or `sync.RWMutex` `l` and n < m, call n of `l.Unlock()` is synchronized before call m of `l.Lock()` returns. (`RLock` calls are ordered after the preceding `Unlock`, and `RUnlock` before the next `Lock`.)\n- **Once**: the completion of the single `f()` run by `once.Do(f)` is synchronized before *any* `once.Do(f)` returns.\n- **Atomics**: if atomic operation B observes the effect of atomic operation A, A is synchronized before B. All atomic operations behave as if executed in one sequentially consistent order (like C++ `seq_cst`, Java `volatile`).",
    "The `sync` and `sync/atomic` packages document further edges in their own docs: `WaitGroup.Done` is synchronized before the `Wait` it unblocks returns, `sync.Map`, `sync.Pool` and `sync.Cond` each state theirs too.",
    "### Building a chain",
    fence(`var msg string
done := make(chan struct{})

go func() {
	msg = "hello"      // (1) write
	done <- struct{}{} // (2) send
}()
<-done           // (3) receive completes
fmt.Println(msg) // (4) read`),
    "(1) is sequenced before (2); (2) is synchronized before (3); (3) is sequenced before (4). So (1) happens before (4), and the read must print `hello`. Remove the channel and nothing orders (1) and (4): the read may see `\"\"`, `\"hello\"`, or (because a string is two words) in principle a torn mix.",
    "### gc implementation detail",
    "The compiler and runtime implement these edges with ordinary instructions on x86 (whose hardware model is already strong) plus fences or acquire/release instructions on weaker CPUs such as arm64. Channel and mutex operations go through the runtime, which uses atomic instructions internally. None of this is a contract: only the relations above are. Code that \"works on my amd64 laptop\" without a happens-before edge can fail on arm64 or after a compiler upgrade.",
  ),
  deepDive: md(
    "### Why not just say \"memory is shared, use locks\"?",
    "Because the precise edges let you use *cheaper* synchronization correctly. A `chan struct{}` closed once publishes everything written before `close` to every receiver, which is how `context.Done()` works. An `atomic.Pointer[T]` lets readers fetch an immutable snapshot without any lock: the writer builds the new value fully, then `Store`s the pointer; a reader that `Load`s that pointer sees the fully built value because the Store is synchronized before the Load that observes it.",
    "### Things that are *not* synchronization",
    "- `time.Sleep(d)`: timing is not ordering. Under load, or with the race detector, the \"later\" goroutine may run first.\n- `runtime.Gosched()`: yields the processor but creates no edge.\n- Checking `len(ch)` or `cap(ch)`: these are not receives.\n- A plain `bool` flag polled in a loop: the compiler may hoist the load out of the loop and spin forever (see the next lesson).",
    "### Further reading",
    "Russ Cox's three-part series on [hardware](https://research.swtch.com/hwmm), [programming-language](https://research.swtch.com/plmm) and [Go](https://research.swtch.com/gomm) memory models explains the design choices behind the 2022 revision of the Go memory model.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"sync"
	"sync/atomic"
)

type Config struct {
	Name    string
	Workers int
}

var (
	once sync.Once
	cfg  *Config
)

func loadConfig() *Config {
	once.Do(func() {
		cfg = &Config{Name: "prod", Workers: 4}
	})
	return cfg
}

func main() {
	// 1. Channel: the send is synchronized before the receive completes.
	var msg string
	done := make(chan struct{})
	go func() {
		msg = "hello"
		done <- struct{}{}
	}()
	<-done
	fmt.Println("channel:", msg)

	// 2. Mutex: Unlock n is synchronized before Lock n+1 returns.
	var mu sync.Mutex
	total := 0
	var wg sync.WaitGroup
	for i := 1; i <= 4; i++ {
		wg.Go(func() {
			mu.Lock()
			total += i
			mu.Unlock()
		})
	}
	wg.Wait()
	fmt.Println("mutex:", total)

	// 3. Once: f's completion is synchronized before every Do returns.
	var names [3]string
	for i := range names {
		wg.Go(func() {
			names[i] = loadConfig().Name
		})
	}
	wg.Wait()
	fmt.Println("once:", names)

	// 4. Atomics: a Store observed by a Load publishes earlier writes.
	var data int
	var ready atomic.Bool
	go func() {
		data = 42
		ready.Store(true)
	}()
	for !ready.Load() {
		runtime.Gosched()
	}
	fmt.Println("atomic:", data)
}`,
    expectedOutput: `channel: hello
mutex: 10
once: [prod prod prod]
atomic: 42`,
  },
  walkthrough: [
    { lines: [29, 36], text: "The write to `msg` is sequenced before the send; the send is synchronized before `<-done` completes; the receive is sequenced before the `Println`. That chain is why `hello` is guaranteed, not merely likely." },
    { lines: [38, 50], text: "Each goroutine's `total += i` sits between `Lock` and `Unlock`. Every `Unlock` is synchronized before the next `Lock` returns, so increments form a chain. `wg.Go` (Go 1.25+) wraps `Add`/`Done`; `Done` is synchronized before `Wait` returns, so `main` sees `10`." },
    { lines: [20, 25], text: "`once.Do` runs the function exactly once. Its completion is synchronized before every `Do` call returns, including callers that raced and had to wait, so no caller can see a nil or half-built `cfg`." },
    { lines: [52, 59], text: "Three goroutines call `loadConfig` concurrently; all print `prod`. Each writes a *different* array element, which is not a race: distinct elements are distinct memory locations." },
    { lines: [61, 71], text: "`data = 42` is sequenced before `ready.Store(true)`. When `Load` observes `true`, the Store is synchronized before that Load, so `data` is visible. The `Gosched` only keeps the spin polite; it adds no ordering." },
  ],
  mistakes: [
    {
      title: 'Using time.Sleep as synchronization',
      wrong: `var result int
go func() { result = compute() }()
time.Sleep(100 * time.Millisecond)
fmt.Println(result) // data race`,
      right: `var result int
done := make(chan struct{})
go func() { result = compute(); close(done) }()
<-done
fmt.Println(result)`,
      explanation: "Sleep only makes the race *less likely to show*. There is no happens-before edge, so the read may still see 0, and `go run -race` reports the race. Closing a channel (or `WaitGroup`, or a mutex) creates the edge.",
    },
    {
      title: 'Assuming goroutine exit publishes its writes',
      wrong: `var a string
go func() { a = "hi" }()
// goroutine has surely finished by now...
for a == "" {
}
fmt.Println(a)`,
      right: `var a string
var wg sync.WaitGroup
wg.Go(func() { a = "hi" })
wg.Wait()
fmt.Println(a)`,
      explanation: "The memory model says explicitly that the exit of a goroutine is not synchronized before any event. The loop is a racy read: the compiler is allowed to load `a` once and spin forever. The memory model uses this exact pattern (a goroutine assigns `a`, another reads it with no synchronization) as its example of an incorrect program.",
    },
    {
      title: 'Double-checked locking with a plain pointer',
      wrong: `var inst *DB
var mu sync.Mutex

func get() *DB {
	if inst == nil { // racy read
		mu.Lock()
		if inst == nil {
			inst = open()
		}
		mu.Unlock()
	}
	return inst
}`,
      right: `var getDB = sync.OnceValue(open)

func get() *DB { return getDB() }`,
      explanation: "The first `inst == nil` check is outside the lock, so a reader can see a non-nil `inst` with no happens-before edge to the writes inside `open()`, and use a partly initialized `DB`. Use `sync.Once`, `sync.OnceValue` (Go 1.21+) or an `atomic.Pointer`.",
    },
  ],
  bestPractices: [
    "For every shared variable, be able to name the synchronizing operation that orders its write before its read.",
    "Prefer communicating with channels or guarding with one mutex per piece of state; reach for atomics only for simple flags, counters and pointer swaps.",
    "Publish lazily initialized values with `sync.Once`, `sync.OnceValue` or `sync.OnceFunc` instead of hand-rolled checks.",
    "Never use `time.Sleep`, `Gosched` or goroutine exit as an ordering mechanism.",
    "Run tests with `-race` in CI on a platform that supports it; it finds exactly the accesses that lack happens-before edges.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which statement is a **spec guarantee** of the Go memory model?',
      options: [
        'A goroutine that has returned has made all its writes visible to every other goroutine',
        'A send on a channel is synchronized before the corresponding receive from that channel completes',
        'After time.Sleep(time.Second), writes by other goroutines are visible',
        'On amd64, plain reads always see the latest write, so races are harmless there',
      ],
      answer: 1,
      explanation: "Only the channel rule is in the memory model. Goroutine exit is explicitly *not* synchronized before anything, sleep is timing not ordering, and a race is a bug on every architecture (the compiler reorders too).",
    },
    {
      kind: 'predict',
      prompt: 'A buffered channel of capacity 1 is used as a lock. What is printed?',
      code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	sem := make(chan struct{}, 1)
	n := 0
	var wg sync.WaitGroup
	for range 100 {
		wg.Go(func() {
			sem <- struct{}{}
			n++
			<-sem
		})
	}
	wg.Wait()
	fmt.Println(n)
}`,
      answer: '100',
      explanation: "With capacity C = 1, the k-th receive is synchronized before the (k+1)-th send completes. So each goroutine's `<-sem` (after its `n++`) is ordered before the next goroutine's send returns: the increments form a chain and none is lost. `wg.Wait` then orders them all before the print.",
    },
    {
      kind: 'findbug',
      prompt: 'This program can print an empty string (and `go run -race` reports a race). Click the line whose operation provides no synchronization.',
      code: `package main

import (
	"fmt"
	"time"
)

func main() {
	var greeting string
	go func() {
		greeting = "hello"
	}()
	time.Sleep(10 * time.Millisecond)
	fmt.Println(greeting)
}`,
      bugLines: [13],
      explanation: "Sleeping does not create a happens-before edge between the goroutine's write and `main`'s read. Replace it with a channel receive (have the goroutine close or send on it) or a `WaitGroup`.",
    },
    {
      kind: 'mcq',
      prompt: 'A writer builds a `*Snapshot`, then calls `p.Store(s)` on an `atomic.Pointer[Snapshot]`. A reader calls `p.Load()` and gets `s`. What does the memory model guarantee?',
      options: [
        'Nothing; atomics only protect the pointer itself',
        'The reader sees all writes the writer made to *s before the Store',
        'The reader sees writes made to *s after the Store too',
        'Only that the pointer is not torn; field values may be stale',
      ],
      answer: 1,
      explanation: "The Store is observed by the Load, so it is synchronized before it. The writer's field writes are sequenced before the Store, so they happen before everything after the Load. Writes made *after* the Store are not covered, which is why snapshots must be treated as immutable once published.",
    },
  ],
  exercises: [
    {
      id: 'l6-memory-model-happens-before-ex1',
      title: 'Build the value exactly once',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`Lazy` hands out a shared `*Config`, built by calling `l.build` the first time anyone asks. Many goroutines call `Get` at once.",
        "Implement `Get` so that `build` runs **exactly once**, every caller gets the same pointer, and every caller is guaranteed to see the fully built value (a happens-before edge from the build to each return). The test calls `Get` from 50 goroutines.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

type Config struct{ Name string }

type Lazy struct {
	build func() *Config
	once  sync.Once
	val   *Config
}

// Get returns the shared Config, calling l.build exactly once.
func (l *Lazy) Get() *Config {
	// TODO
	return nil
}

func main() {
	l := &Lazy{build: func() *Config { return &Config{Name: "prod"} }}
	fmt.Println(l.Get() != nil && l.Get() == l.Get())
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

type Config struct{ Name string }

type Lazy struct {
	build func() *Config
	once  sync.Once
	val   *Config
}

// Get returns the shared Config, calling l.build exactly once.
func (l *Lazy) Get() *Config {
	l.once.Do(func() {
		l.val = l.build()
	})
	return l.val
}

func main() {
	l := &Lazy{build: func() *Config { return &Config{Name: "prod"} }}
	fmt.Println(l.Get() != nil && l.Get() == l.Get())
}`,
      hints: [
        "The struct already has a `sync.Once` field.",
        "`once.Do(f)` guarantees `f` ran to completion before *any* `Do` call returns, so reading `l.val` after `Do` is safe.",
        "Inside the function passed to `Do`, assign `l.val = l.build()`; then return `l.val`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"sync/atomic"
	"testing"
)

func TestLazyOnce(t *testing.T) {
	var calls atomic.Int32
	l := &Lazy{build: func() *Config {
		calls.Add(1)
		return &Config{Name: "prod"}
	}}
	var got [50]*Config
	var wg sync.WaitGroup
	for i := range got {
		wg.Go(func() { got[i] = l.Get() })
	}
	wg.Wait()
	if n := calls.Load(); n != 1 {
		t.Fatalf("build called %d times, want exactly 1", n)
	}
	for i, c := range got {
		if c == nil || c != got[0] || c.Name != "prod" {
			t.Fatalf("caller %d got %v, want the same fully built *Config", i, c)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestLazyOnce` passes.',
    },
  ],
  summary: [
    'happens-before = sequenced-before (within a goroutine) + synchronized-before (between goroutines), closed under transitivity.',
    'A read is guaranteed to see a write only if the write happens before it; otherwise concurrent conflicting accesses are a data race.',
    'Synchronizing operations: init order, go statements, channel send/receive/close, Mutex Unlock→Lock, Once, WaitGroup, and atomics.',
    'Goroutine exit, time.Sleep and Gosched create no ordering.',
    'How the edges are implemented (fences, atomic instructions) is a gc/hardware detail; only the relations are the contract.',
  ],
  furtherReading: [
    { title: 'The Go Memory Model', url: 'https://go.dev/ref/mem', kind: 'spec' },
    { title: 'Package sync', url: 'https://pkg.go.dev/sync', kind: 'package' },
    { title: 'Package sync/atomic', url: 'https://pkg.go.dev/sync/atomic', kind: 'package' },
    { title: 'Russ Cox: Updating the Go Memory Model', url: 'https://research.swtch.com/gomm', kind: 'blog' },
  ],
  glossary: ['happens-before', 'data-race', 'memory-model', 'sync-once', 'channel', 'waitgroup', 'atomic'],
  thinking: {
    model: 'Goroutines do not share a single timeline. A read is only guaranteed to see a write if you can draw an unbroken chain of happens-before arrows from the write to the read, and only synchronizing operations draw arrows between goroutines.',
    questions: [
      'Which goroutine writes this variable, and which goroutine reads it?',
      'What synchronizing operation (channel, mutex, Once, atomic, go statement) connects the write to the read?',
      'Is the chain unbroken, or does it rely on timing, sleep or "this goroutine has surely finished by now"?',
      'For a channel, which side is synchronized before which (send before receive completes, close before the zero-value receive)?',
    ],
    approach: [
      'Mark each write and each read of the shared variable, and note which goroutine performs it.',
      'Within one goroutine, program order gives you arrows for free; between goroutines, find the specific synchronizing pair.',
      'Follow the arrows from the write to the read; if you cannot reach it, the read may see the old value, the new one, or (for multiword values) garbage.',
      'Fix a missing link by adding the smallest real synchronization: a channel handoff, a mutex around both sides, sync.Once, or an atomic.',
      'Confirm with the race detector, remembering it only reports races that actually ran.',
    ],
    rulesOfThumb: [
      'If the argument for correctness contains the word "probably" or a duration, there is no happens-before edge.',
      'Handing a value through a channel also hands over everything written before the send.',
      'Lock and unlock the same mutex on both the writing and the reading side; a lock on one side only orders nothing.',
      'Prefer sync.Once or a channel to hand-written double-checked locking; the clever version is where the arrows go missing.',
    ],
    misconceptions: [
      { myth: 'If the writing goroutine has exited, its writes are visible to everyone.', reality: 'Goroutine exit is not a synchronizing event; you need a WaitGroup, channel or similar to observe that it finished.' },
      { myth: 'time.Sleep long enough makes the order safe.', reality: 'Sleep creates no happens-before edge; the program is still racy, and the race detector will say so.' },
    ],
    models: ['run-it-in-your-head', 'share-by-communicating', 'invariants-first'],
  },
}
