import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4b.ts'

export const lesson: Lesson = {
  id: 'l4-sync-overview',
  moduleId: 'l4-m17-synchronization',
  title: 'Synchronizing shared state',
  minutes: 12,
  objectives: [
    'Explain why `n++` from several goroutines loses updates, and why that is undefined behavior, not just a wrong count',
    'Define a data race and the happens-before relation in plain words',
    'Name the three ways to make shared state safe: confinement, locks, atomics',
    'Choose between channels and the `sync` package for a given problem',
  ],
  skills: ['concurrency'],
  intro: md(
    "So far goroutines have cooperated by passing values over channels, so no two of them touched the same variable. Real programs also have **shared state**: a cache, a counter of requests, a map of open sessions. The moment two goroutines access the same variable and at least one of them writes, you need synchronization, or the program is broken in ways that tests often fail to show.",
    "This lesson is the map for the next several modules. It shows what goes wrong without synchronization, introduces the one idea that defines \"correctly synchronized\" (happens-before), and lays out your options: keep the data in one goroutine, guard it with a lock, or use atomic operations. Mutex, RWMutex, WaitGroup, Once and atomics each get their own module next.",
  ),
  analogy: md(
    "Two clerks update the same paper ledger. Each reads the balance (100), adds a deposit in their head, and writes the result. If both read 100 before either writes, one deposit vanishes. Fixes: give the ledger to one clerk and have everyone else send them slips (confinement, channels); keep the ledger in a room with one key (a mutex); or use a machine that adds in one indivisible step (atomics).",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'race', workers: 3 } },
    caption: md(
      "**Conceptual simulation** (not real execution). Each goroutine increments `counter` as two steps, a load (`tmp := counter`) and a store (`counter = tmp + 1`). When two goroutines load the same value before either stores, one increment is lost and the final count is below the expected total. Reshuffle the seed: sometimes the total is right by luck, which is exactly why races slip through testing. The `mutex` scenario in the next lesson shows the fix.",
    ),
  },
  internals: md(
    "### Why `n++` is not safe",
    "`n++` compiles to a load, an add and a store. Between the load and the store another goroutine (on another core, or after a preemption) can do its own load. Both store the same value, and an update is lost. Worse, compilers and CPUs may reorder or cache memory accesses that aren't synchronized, so one goroutine may never see another's write at all.",
    "### The Go memory model (spec-level guarantee)",
    "A **data race** is two accesses to the same memory location from different goroutines, at least one a write, that are not ordered by **happens-before**. Happens-before edges come only from synchronization: a channel send happens before the corresponding receive completes; closing a channel happens before a receive that observes the close; `Unlock` happens before the next `Lock`; `wg.Done` before the `wg.Wait` it releases; the `go` statement before the new goroutine starts. If every pair of conflicting accesses is ordered by such edges, the program is **data-race-free** and behaves as if goroutines took turns.",
    "A racy program has no such guarantee. The memory model warns that races on multiword values (strings, slices, interfaces, maps) \"can lead to inconsistent values not corresponding to a single write\" and in turn to \"arbitrary memory corruption\". A wrong count is the *mild* outcome.",
    "### Detection (gc implementation details)",
    "- Maps have a cheap built-in check: concurrent writes usually crash the program with `fatal error: concurrent map writes` (or `concurrent map read and map write`). It is best-effort, not guaranteed, and it is a fatal error, so it cannot be recovered.\n- The **race detector** (`go test -race`, `go run -race`) instruments memory accesses and reports races that actually happen during a run. It needs cgo (a C compiler) and is covered in module 25. A report looks like this (excerpt from the official race detector article):",
    fence(`WARNING: DATA RACE
Read by goroutine 185:
  net.(*pollServer).AddFD()
      src/net/fd_unix.go:89 +0x398
  ...

Previous write by goroutine 184:
  net.setWriteDeadline()
      src/net/sockopt_posix.go:135 +0xdf
  ...`, 'text'),
    "### Your options",
    "1. **Confinement**: only one goroutine ever touches the data; others send it requests over channels. No locks, and the owner can enforce invariants freely.\n2. **Locks**: `sync.Mutex` / `sync.RWMutex` let any goroutine access the data, one at a time (or many readers at a time).\n3. **Atomics**: `sync/atomic` types (`atomic.Int64`, `atomic.Bool`, `atomic.Pointer[T]`) make single-word operations indivisible.",
    "And the coordination helpers: `sync.WaitGroup` (wait for goroutines to finish), `sync.Once` / `OnceFunc` / `OnceValue` (one-time initialization), `sync.Cond` (wait for a condition, rarely needed), `sync.Map` (a concurrent map for specific workloads) and `sync.Pool` (reusing temporary objects).",
  ),
  deepDive: md(
    "### Channels or locks?",
    "\"Share memory by communicating\" is a guideline, not a law. The Go wiki page *Use a sync.Mutex or a channel?* sums it up: use whichever is most expressive and simplest. A rough guide:",
    "- **Channels** when you are passing **ownership** of data (a job to a worker, a result back), distributing work, or signalling events (done, timeouts).\n- **Mutexes** when several goroutines need to read and update **state that stays put**: caches, counters, registries, a struct's fields.\n- **Atomics** for a single independent word: a counter, a flag, a pointer swapped wholesale.",
    "A struct with a mutex next to its fields and short methods that lock and unlock is often clearer than an owner goroutine with a request/response protocol. Conversely, a pipeline built from mutexes and condition variables is much harder to read than the same thing with channels.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
	"sync/atomic"
)

const (
	workers   = 10
	perWorker = 1000
)

// 1. A mutex guards the variable: one goroutine at a time.
func withMutex() int {
	var mu sync.Mutex
	n := 0
	var wg sync.WaitGroup
	for range workers {
		wg.Go(func() {
			for range perWorker {
				mu.Lock()
				n++
				mu.Unlock()
			}
		})
	}
	wg.Wait()
	return n
}

// 2. An atomic counter: the increment is one indivisible operation.
func withAtomic() int64 {
	var n atomic.Int64
	var wg sync.WaitGroup
	for range workers {
		wg.Go(func() {
			for range perWorker {
				n.Add(1)
			}
		})
	}
	wg.Wait()
	return n.Load()
}

// 3. Confinement: only the owner goroutine touches n; others send messages.
func withOwner() int {
	incs := make(chan int)
	total := make(chan int)
	go func() {
		n := 0
		for d := range incs {
			n += d
		}
		total <- n
	}()
	var wg sync.WaitGroup
	for range workers {
		wg.Go(func() {
			for range perWorker {
				incs <- 1
			}
		})
	}
	wg.Wait()
	close(incs)
	return <-total
}

func main() {
	fmt.Println("mutex: ", withMutex())
	fmt.Println("atomic:", withAtomic())
	fmt.Println("owner: ", withOwner())
}`,
    expectedOutput: `mutex:  10000
atomic: 10000
owner:  10000`,
  },
  walkthrough: [
    { lines: [14, 30], text: "**Lock.** Every access to `n` happens between `mu.Lock()` and `mu.Unlock()`. Each Unlock happens before the next Lock, so the increments are totally ordered. `wg.Wait()` orders all of them before the `return n`." },
    { lines: [32, 45], text: "**Atomic.** `n.Add(1)` is a single indivisible read-modify-write, so no update can be lost. `n.Load()` reads it safely. This only works because the state is one number." },
    { lines: [47, 69], text: "**Confinement.** Only the owner goroutine reads or writes `n`; it is a local variable no one else can reach. Workers send `1` over a channel. After all workers finish, `close(incs)` ends the owner's loop and it reports the total." },
    { lines: [71, 75], text: "All three are correct on every run: 10 goroutines × 1000 increments = 10000. Remove the Lock/Unlock pair and the first function becomes a data race: usually a lower number, sometimes 10000 by luck, always undefined behavior." },
  ],
  mistakes: [
    {
      title: 'Believing a passing test proves there is no race',
      wrong: `func TestCounter(t *testing.T) {
	n := 0
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() { n++ }) // racy
	}
	wg.Wait()
	if n != 2 {
		t.Fatal(n)
	}
}`,
      right: `func TestCounter(t *testing.T) {
	var n atomic.Int64
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() { n.Add(1) })
	}
	wg.Wait()
	if n.Load() != 2 {
		t.Fatal(n.Load())
	}
}`,
      explanation: "With two tiny goroutines the increments rarely overlap, so the racy test passes almost every time. It is still a data race, and the race detector (`go test -race`) would report it. Correctness comes from synchronization, never from observed results.",
    },
    {
      title: 'Synchronizing the writes but not the reads',
      wrong: `func (c *Counter) Inc() {
	c.mu.Lock()
	c.n++
	c.mu.Unlock()
}

func (c *Counter) Value() int {
	return c.n // unsynchronized read
}`,
      right: `func (c *Counter) Value() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.n
}`,
      explanation: "A read concurrent with a write is also a data race. Without the lock there is no happens-before edge, so `Value` may see a stale value forever, or (for multiword values) a torn one. Every access to shared state needs the same synchronization.",
    },
    {
      title: 'Writing a map from several goroutines',
      wrong: `counts := map[string]int{}
for _, w := range words {
	go func() { counts[w]++ }()
}`,
      right: `var mu sync.Mutex
counts := map[string]int{}
var wg sync.WaitGroup
for _, w := range words {
	wg.Go(func() {
		mu.Lock()
		counts[w]++
		mu.Unlock()
	})
}
wg.Wait()`,
      explanation: md(
        "Go maps are not safe for concurrent writes. The runtime usually detects it and kills the program, and this crash cannot be recovered:",
        fence(`fatal error: concurrent map writes`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Every piece of shared mutable state needs one clear synchronization story: confined to a goroutine, guarded by a named lock, or atomic.",
    "Prefer confinement (no sharing) when it is natural; then nothing needs locking.",
    "Use channels to transfer ownership and signal events; use a mutex to protect state that stays in place.",
    "Synchronize reads as well as writes.",
    "Run tests with `-race` on your machine and in CI (it needs cgo, i.e. a C compiler); module 25 shows how to read its reports.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which of these is a data race?',
      options: [
        'Two goroutines read the same global config variable that never changes after start-up',
        'One goroutine writes `x`, sends on a channel; another receives from that channel, then reads `x`',
        'One goroutine writes `x` while another reads `x`, with no synchronization between them',
        'Two goroutines each increment their own local variable',
      ],
      answer: 2,
      explanation: "A race needs a write plus a concurrent access not ordered by happens-before. Concurrent reads are fine. In the second option the channel send/receive orders the write before the read.",
    },
    {
      kind: 'findbug',
      prompt: 'This program usually prints a number below 2000. Click the line with the data race.',
      code: `func main() {
	total := 0
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() {
			for range 1000 {
				total++
			}
		})
	}
	wg.Wait()
	fmt.Println(total)
}`,
      bugLines: [7],
      explanation: "`total++` is a load, an add and a store, run by two goroutines with no lock. Loads that overlap lose updates. Guard it with a mutex or use `atomic.Int64`.",
    },
    {
      kind: 'mcq',
      prompt: 'What does the Go memory model promise for a program that contains a data race?',
      options: [
        'Each racy read returns either the old or the new value, so only counts can be wrong',
        'The program panics with a recoverable error',
        'Very little: races on multiword values can produce values no write produced and even corrupt memory',
        'The compiler refuses to build it',
      ],
      answer: 2,
      explanation: "Only data-race-free programs get the simple \"goroutines take turns\" semantics. The memory model explicitly warns that races on strings, slices, interfaces and maps can lead to arbitrary memory corruption.",
    },
    {
      kind: 'mcq',
      prompt: 'Many goroutines update a cache (map of key to value) that lives for the whole program. Which tool fits best?',
      options: [
        'An unbuffered channel per key',
        'A struct holding the map with a sync.Mutex (or RWMutex) next to it',
        'atomic.Int64',
        'Nothing; maps are safe for concurrent use',
      ],
      answer: 1,
      explanation: "This is state that stays in place and is updated from many goroutines: the classic mutex case. Atomics handle single words, not maps; a channel-owner design works but is more machinery.",
    },
  ],
  exercises: [
    {
      id: 'l4-sync-overview-ex1',
      title: 'Count words without sharing a map',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`CountWords(docs)` must count every word across all documents. Each document must be processed **in its own goroutine**, and no two goroutines may write the same map.",
        "Use **confinement**: give each goroutine its own local map (or have one owner goroutine do all the writing), and combine the results only after the goroutines are done. The test checks the totals for many documents.",
      ),
      starter: `package main

import "fmt"

// CountWords counts every word across all docs, one goroutine per doc,
// without two goroutines ever writing the same map.
func CountWords(docs [][]string) map[string]int {
	// TODO
	return map[string]int{}
}

func main() {
	docs := [][]string{{"go", "is", "fun"}, {"go", "go"}}
	fmt.Println(CountWords(docs))
}`,
      solution: `package main

import "fmt"

// CountWords counts every word across all docs, one goroutine per doc,
// without two goroutines ever writing the same map.
func CountWords(docs [][]string) map[string]int {
	partials := make(chan map[string]int)
	for _, doc := range docs {
		go func() {
			local := map[string]int{} // owned by this goroutine only
			for _, w := range doc {
				local[w]++
			}
			partials <- local // hand over ownership
		}()
	}
	total := map[string]int{}
	for range docs {
		for w, n := range <-partials {
			total[w] += n
		}
	}
	return total
}

func main() {
	docs := [][]string{{"go", "is", "fun"}, {"go", "go"}}
	fmt.Println(CountWords(docs))
}`,
      hints: [
        "Inside each goroutine, count into a map that only that goroutine can see.",
        "Send the finished local map over a channel: sending transfers ownership, and the receive happens after every write the sender made.",
        "In `CountWords`, receive exactly `len(docs)` maps and add them into the total.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"maps"
	"testing"
)

func TestCountWords(t *testing.T) {
	var docs [][]string
	want := map[string]int{}
	for i := range 40 {
		var doc []string
		for j := range 200 {
			w := []string{"alpha", "beta", "gamma", "delta"}[(i+j)%4]
			doc = append(doc, w)
			want[w]++
		}
		docs = append(docs, doc)
	}
	got := CountWords(docs)
	if !maps.Equal(got, want) {
		t.Fatalf("CountWords = %v, want %v", got, want)
	}
	if got := CountWords(nil); len(got) != 0 {
		t.Fatalf("CountWords(nil) = %v, want empty", got)
	}
}`,
      },
      expectedOutputDescription: '`TestCountWords` passes: 8000 words counted across 40 documents.',
    },
  ],
  summary: [
    'Two goroutines touching the same variable, one writing, without synchronization, is a data race.',
    'Racy programs have no guarantees: lost updates are the mild case; multiword races can corrupt memory.',
    'Happens-before edges come from channels, locks, WaitGroup, Once, atomics and the go statement; only they make writes visible.',
    'Three strategies: confinement (one owner), locks (sync.Mutex/RWMutex), atomics (single words).',
    'Channels for ownership transfer and signalling; mutexes for state that stays put; tests passing never proves the absence of races.',
  ],
  furtherReading: [
    { title: 'The Go Memory Model', url: 'https://go.dev/ref/mem', kind: 'spec' },
    { title: 'Go wiki: Use a sync.Mutex or a channel?', url: 'https://go.dev/wiki/MutexOrChannel', kind: 'official' },
    { title: 'Data Race Detector', url: 'https://go.dev/doc/articles/race_detector', kind: 'official' },
    { title: 'Share Memory By Communicating', url: 'https://go.dev/blog/codelab-share', kind: 'blog' },
    { title: 'Package sync', url: 'https://pkg.go.dev/sync', kind: 'package' },
  ],
  glossary: ['data-race', 'happens-before', 'mutex', 'race-detector', 'confinement', 'critical-section', 'rwmutex'],
  thinking: {
    model: "Shared memory is safe only if, for every pair of accesses where at least one is a write, something orders them. You get that order in one of three ways: don't share (confinement), take turns (a lock), or make the operation indivisible (an atomic).",
    questions: [
      'Which variables are touched by more than one goroutine?',
      'Is any of those accesses a write?',
      'What orders them: a channel hand-off, a lock, an atomic, a `Wait`?',
      'Could this state live in one goroutine instead?',
    ],
    approach: [
      'List the shared state and every goroutine that reads or writes it.',
      'Try confinement first: give the state to one goroutine and send it messages, or give each goroutine its own part.',
      'If it must be shared, guard it with a mutex kept next to the data, covering reads too.',
      'Use atomics only for a single independent value such as a counter or flag.',
      'Run the tests with `-race` to catch what you missed.',
    ],
    rulesOfThumb: [
      'Channels for moving ownership and coordinating; mutexes for guarding state in place.',
      'Reads need synchronization too whenever anyone writes concurrently.',
      'A test that passes without `-race` says nothing about races.',
    ],
    misconceptions: [
      {
        myth: 'A data race just gives a slightly wrong number.',
        reality: 'Go only limits what racy reads of single machine words can see; races on multi-word values (strings, slices, interfaces, maps) can tear values or crash, and the compiler may reorder or hoist racy accesses.',
      },
    ],
    models: ['where-is-the-state', 'share-by-communicating'],
  },
}
