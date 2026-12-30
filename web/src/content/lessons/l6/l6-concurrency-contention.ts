import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6d.ts'

export const lesson: Lesson = {
  id: 'l6-concurrency-contention',
  moduleId: 'l6-m26-advanced-concurrency',
  title: 'Reducing contention',
  minutes: 16,
  glossary: ['lock-sharding', 'false-sharing', 'critical-section', 'rwmutex', 'copy-on-write'],
  objectives: [
    'Recognize lock contention as a scalability limit, separate from correctness',
    'Split one hot lock into independently locked shards keyed by a hash',
    'Collect and read a mutex profile, and know which stack it blames',
    'Apply the other contention tools: shorter critical sections, per-worker state, RWMutex, and bounded concurrency',
  ],
  skills: ['concurrency', 'performance'],
  intro: md(
    "A `sync.Mutex` makes shared state correct, but only one goroutine can hold it at a time. When many goroutines need the same lock, they queue. Adding CPU cores then adds waiting, not throughput. That is **contention**: the program is correct but doesn't scale.",
    "The main fix is to **stop sharing one lock**. If the data splits by key, give each slice of keys (a *shard*) its own lock, so goroutines touching different keys never wait for each other. Related ideas follow the same principle: hold locks for less time, give each worker its own state and merge at the end, and limit how many goroutines compete at all. This lesson covers each and shows how the **mutex profile** tells you whether contention is your problem in the first place.",
  ),
  analogy: md(
    "One checkout lane in a busy supermarket: every cashier action is fast, but the queue still grows. Opening 16 lanes and sending each customer to a lane by the first letter of their surname (a hash) lets 16 people pay at once. Customers with the same initial still queue together, which is why a good hash spreads people evenly.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'mutex', workers: 4 } },
    caption: md(
      "A **conceptual simulation** of goroutines sharing one mutex. Watch how the timeline fills with waiting as you add goroutines: each increment is correct, but they run one at a time. A sharded design runs one of these per shard, so goroutines that hash to different shards proceed in parallel.",
    ),
  },
  internals: md(
    "### Spec and library guarantees",
    "- The memory model guarantees that an `Unlock` *happens before* the next `Lock` of the same mutex returns, so data guarded by one mutex is seen consistently. Sharding keeps that guarantee **per shard**: each key must always be guarded by the same shard's lock.\n- `sync.Mutex` must not be copied after first use. `go vet`'s copylocks check catches most copies.\n- `hash/maphash` produces hashes that are stable for one `Seed` within one process, and random across processes. That suits shard selection and makes it hard for an attacker to pile all keys into one shard.",
    "### gc runtime detail: what a contended Mutex does",
    "An uncontended `Lock` is one atomic compare-and-swap. Under contention a goroutine spins briefly, then parks on a runtime semaphore and is woken by `Unlock`. After a waiter has been waiting more than 1 ms the mutex switches to *starvation mode* and hands ownership directly to the oldest waiter. That protects fairness but makes contended handoffs slower. Parking and waking cost far more than the few nanoseconds of the critical section itself.",
    "### Reading the mutex profile",
    "The mutex profile records how long goroutines waited for locks, attributed to the **stack that released the lock** (the end of the critical section others were waiting on). It is off by default: enable it with `runtime.SetMutexProfileFraction(n)` (1/n of events sampled), or with `go test -mutexprofile`. Below is real output from a benchmark that hammers a single-mutex map (recorded with Go 1.27.5, linux/amd64):",
    fence(`$ go test -bench=Global -benchtime=200000x -mutexprofile=mutex.out .
BenchmarkGlobal-16    	  200000	       135.2 ns/op
$ go tool pprof -top -nodecount=8 mutex.out
Type: delay
Showing nodes accounting for 136.62ms, 100% of 136.62ms total
      flat  flat%   sum%        cum   cum%
  125.44ms 91.81% 91.81%   130.32ms 95.39%  sync.(*Mutex).Unlock (inline)
   11.18ms  8.19%   100%    11.18ms  8.19%  runtime.unlock (inline)
         0     0%   100%   133.71ms 97.86%  example.com/hits.(*GlobalCounter).Inc
         0     0%   100%   133.71ms 97.86%  example.com/hits.BenchmarkGlobal.func1
         0     0%   100%     3.38ms  2.48%  internal/sync.(*Mutex).Lock (inline)
         0     0%   100%     4.88ms  3.57%  internal/sync.(*Mutex).Unlock (inline)
         0     0%   100%     3.38ms  2.48%  internal/sync.(*Mutex).lockSlow
         0     0%   100%     4.88ms  3.57%  internal/sync.(*Mutex).unlockSlow`, 'text'),
    "Read it by the `cum` column: nearly all delay is under `(*GlobalCounter).Inc`, so that one lock is the hot spot. The `Type: delay` header means the numbers are wait time, not CPU time. The block profile (`-blockprofile`) is the sibling that also covers channel and `select` waits.",
  ),
  deepDive: md(
    "### Measuring the fix",
    "The same benchmark against the 16-shard counter, `-count=3` (recorded on a shared machine under heavy load from other processes, so treat it as an illustration of variance, not a result):",
    fence(`BenchmarkGlobal-16     	10276507	       114.7 ns/op
BenchmarkGlobal-16     	14203261	       103.0 ns/op
BenchmarkGlobal-16     	15572371	        84.21 ns/op
BenchmarkSharded-16    	19379370	        65.63 ns/op
BenchmarkSharded-16    	19507050	        67.10 ns/op
BenchmarkSharded-16    	17134201	       115.4 ns/op`, 'text'),
    "Use `b.RunParallel` to create contention, run with `-count=10` on a quiet machine, and compare with `benchstat`. Sharding pays off only when many goroutines really hit the structure at once; single-goroutine code just pays for the hashing.",
    "### Other ways to reduce contention",
    "- **Shrink the critical section.** Compute, allocate, format and do I/O *before* taking the lock; hold it only to read or write the shared fields.\n- **Per-worker state, merged later.** Give each worker its own counter map and combine them after `wg.Wait()`. No locks at all on the hot path. This is the \"per-P\" idea the runtime itself uses (each P has its own memory cache and run queue, and `sync.Pool` keeps per-P lists).\n- **`sync.RWMutex`** lets many readers proceed together. It helps when reads vastly outnumber writes and critical sections aren't tiny; its bookkeeping makes it *slower* than `Mutex` for short or write-heavy sections.\n- **Atomics** for single words (counters, flags, a pointer to an immutable snapshot). See the next lesson.\n- **Bound concurrency.** 10,000 goroutines fighting over 16 shards still queue. A semaphore channel (`sem := make(chan struct{}, 32)`) or a fixed worker pool caps how many compete, which also gives natural backpressure.",
    "### False sharing",
    "Shards that sit next to each other in memory can share a CPU cache line (64 bytes on most amd64 CPUs). Two cores writing *different* shards on the same line still bounce the line between them. For very hot, very small per-shard data (a single counter), padding each shard to a cache line can help. Measure before adding padding; for map-backed shards like the one here it rarely matters.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"hash/maphash"
	"sync"
)

const shardCount = 16

type shard struct {
	mu sync.Mutex
	m  map[string]int
}

// Counter is a map of counters split into independently locked shards.
type Counter struct {
	seed   maphash.Seed
	shards [shardCount]shard
}

func NewCounter() *Counter {
	c := &Counter{seed: maphash.MakeSeed()}
	for i := range c.shards {
		c.shards[i].m = make(map[string]int)
	}
	return c
}

func (c *Counter) shardFor(key string) *shard {
	h := maphash.String(c.seed, key)
	return &c.shards[h%shardCount]
}

func (c *Counter) Inc(key string) {
	s := c.shardFor(key)
	s.mu.Lock()
	s.m[key]++
	s.mu.Unlock()
}

func (c *Counter) Get(key string) int {
	s := c.shardFor(key)
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.m[key]
}

func main() {
	c := NewCounter()
	keys := []string{"GET /", "GET /login", "POST /login", "GET /static"}

	var wg sync.WaitGroup
	for w := range 8 {
		wg.Go(func() {
			for i := range 1000 {
				c.Inc(keys[(w+i)%len(keys)])
			}
		})
	}
	wg.Wait()

	total := 0
	for _, k := range keys {
		fmt.Printf("%-12s %d\\n", k, c.Get(k))
		total += c.Get(k)
	}
	fmt.Println("total", total)
}`,
    expectedOutput: `GET /        2000
GET /login   2000
POST /login  2000
GET /static  2000
total 8000`,
  },
  walkthrough: [
    { lines: [9, 20], text: "Each `shard` pairs a mutex with the map it guards. `Counter` holds 16 shards inline in an array, and a `maphash.Seed` chosen once per process." },
    { lines: [22, 28], text: "`NewCounter` initializes each shard's map in place with `c.shards[i]`, never with a range value copy (that would copy the mutex)." },
    { lines: [30, 33], text: "`shardFor` hashes the key and takes it modulo the shard count. The same key always maps to the same shard within this process, which is what makes per-shard locking correct." },
    { lines: [35, 47], text: "`Inc` and `Get` lock **only** the key's shard. Goroutines working on keys in different shards never wait for each other." },
    { lines: [53, 61], text: "Eight goroutines started with `sync.WaitGroup.Go` (Go 1.25) each do 1000 increments, rotating through the four keys." },
    { lines: [63, 68], text: "After `wg.Wait()` every increment is visible. 8 × 1000 increments spread evenly over 4 keys gives 2000 each, so the output is deterministic even though the goroutines interleave differently on every run." },
  ],
  mistakes: [
    {
      title: 'Copying shards (and their mutexes) in a range loop',
      wrong: `for _, s := range c.shards { // s is a COPY of each shard
	s.mu.Lock()
	for _, n := range s.m {
		total += n
	}
	s.mu.Unlock()
}`,
      right: `for i := range c.shards {
	s := &c.shards[i] // pointer to the real shard
	s.mu.Lock()
	for _, n := range s.m {
		total += n
	}
	s.mu.Unlock()
}`,
      explanation: md(
        "Locking a copy of a mutex protects nothing: other goroutines lock the original. The program compiles and usually seems to work, but `go vet` flags it:",
        fence(`main.go:19:9: range var s copies lock: play.shard contains sync.Mutex`, 'text'),
      ),
    },
    {
      title: 'Doing slow work while holding the lock',
      wrong: `s.mu.Lock()
line := fmt.Sprintf("%s %d", key, time.Now().Unix())
s.log = append(s.log, line)
db.Save(line) // network I/O under the lock
s.mu.Unlock()`,
      right: `line := fmt.Sprintf("%s %d", key, time.Now().Unix())
s.mu.Lock()
s.log = append(s.log, line)
s.mu.Unlock()
db.Save(line)`,
      explanation: "Every waiter pays for everything inside the critical section. Formatting, allocation and especially I/O belong outside it. This is often a bigger win than sharding, and it is free.",
    },
    {
      title: 'Locking two shards in an arbitrary order',
      wrong: `func (c *Counter) Move(from, to string) {
	a, b := c.shardFor(from), c.shardFor(to)
	a.mu.Lock()
	b.mu.Lock() // another goroutine may hold b and want a
	…
}`,
      right: `// Lock in a fixed global order (e.g. by shard index),
// and handle a == b (same shard) by locking once.`,
      explanation: "Two goroutines moving in opposite directions each hold one shard and wait for the other: a deadlock. Operations that span shards must take locks in one fixed order, and must not lock the same mutex twice (Go mutexes are not reentrant).",
    },
    {
      title: 'Reaching for RWMutex to fix write contention',
      wrong: `type Counter struct {
	mu sync.RWMutex // every Inc still needs the write lock
	m  map[string]int
}`,
      right: `// Write-heavy: shard the data, or keep per-worker counts and merge.
// Read-mostly with longer reads: RWMutex can help.`,
      explanation: "`RWMutex` only helps readers run together. A counter map is written on every operation, so it gets the extra `RWMutex` bookkeeping and the same serialization. Profile first; pick the tool that matches the read/write mix.",
    },
  ],
  bestPractices: [
    "Confirm contention with the mutex or block profile before changing the design.",
    "Keep critical sections tiny: prepare data before `Lock`, do I/O after `Unlock`.",
    "Shard by a hash of the key (`hash/maphash`) with a fixed shard count; always map a key to the same shard.",
    "Prefer per-worker state merged at the end when results only need combining.",
    "Bound the number of goroutines competing for a resource with a worker pool or semaphore.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'The mutex profile shows most delay under `sync.(*Mutex).Unlock` called from `(*Cache).Put`. What does that mean?',
      options: [
        '`Put` is slow to unlock because Unlock is expensive',
        'Other goroutines spent that long waiting for the lock that `Put` held, so `Put`\'s critical section is the one to shorten or split',
        '`Put` forgot to unlock the mutex',
        'The profile is broken; delay should be attributed to Lock',
      ],
      answer: 1,
      explanation: "The mutex profile attributes waiting time to the stack that **released** the contended lock, i.e. the critical section that others were queued behind.",
    },
    {
      kind: 'mcq',
      prompt: 'Why use `maphash.String(seed, key)` with a per-process random seed for shard selection, rather than a fixed hash?',
      options: [
        'It is the only hash function in the standard library',
        'A random seed spreads keys differently each process, which makes it hard for an attacker to choose keys that all land in one shard',
        'It guarantees that every shard receives exactly the same number of keys',
        'It makes shard selection lock-free',
      ],
      answer: 1,
      explanation: "With a predictable hash, crafted keys can all map to one shard, recreating the single-lock bottleneck. `maphash` is seeded randomly per process but stays consistent within it, which is all sharding needs.",
    },
    {
      kind: 'findbug',
      prompt: 'This sharded `Len` compiles, but `go vet` complains and the locking doesn\'t protect anything. Click the faulty line.',
      code: `func (s *Set) Len() int {
	n := 0
	for _, sh := range s.shards {
		sh.mu.Lock()
		n += len(sh.seen)
		sh.mu.Unlock()
	}
	return n
}`,
      bugLines: [3],
      explanation: "`for _, sh := range s.shards` copies each shard (mutex included) into `sh`. Locking the copy doesn't exclude goroutines that lock the real shard. Iterate by index and take `&s.shards[i]`.",
    },
    {
      kind: 'mcq',
      prompt: 'A request handler increments one of 5 counters per request, and 2,000 goroutines handle requests at once. Which change is likely to help most?',
      options: [
        'Replace sync.Mutex with sync.RWMutex',
        'Shard into 1024 shards',
        'Give each worker its own counters and merge them periodically (or use one atomic counter per key)',
        'Call runtime.Gosched() before Lock',
      ],
      answer: 2,
      explanation: "With only 5 keys, at most 5 shards are ever used, so more shards don't help. Every operation is a write, so `RWMutex` doesn't help. Per-worker counts (or atomics for single integers) remove sharing on the hot path.",
    },
  ],
  exercises: [
    {
      id: 'l6-concurrency-contention-ex1',
      title: 'A sharded concurrent set',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`Set` splits its keys over 8 independently locked shards. `Add` is written already, but two pieces are missing:",
        "- `shardFor(key)` must pick a shard by hashing the key with `maphash.String(s.seed, key)`. Right now every key goes to shard 0, so there's no sharding at all.\n- `Len()` must return the total number of keys, locking each shard while reading it.",
        "The tests add keys from 8 goroutines at once and check that 100 keys spread over at least 2 shards.",
      ),
      starter: `package main

import (
	"fmt"
	"hash/maphash"
	"sync"
)

const shardCount = 8

type shard struct {
	mu   sync.Mutex
	seen map[string]bool
}

// Set is a concurrency-safe set of strings split into shards.
type Set struct {
	seed   maphash.Seed
	shards [shardCount]shard
}

func NewSet() *Set {
	s := &Set{seed: maphash.MakeSeed()}
	for i := range s.shards {
		s.shards[i].seen = make(map[string]bool)
	}
	return s
}

// shardFor picks the shard that owns key.
func (s *Set) shardFor(key string) *shard {
	// TODO: hash key with maphash.String(s.seed, key) and pick a shard.
	return &s.shards[0]
}

// Add inserts key and reports whether it was newly added.
func (s *Set) Add(key string) bool {
	sh := s.shardFor(key)
	sh.mu.Lock()
	defer sh.mu.Unlock()
	if sh.seen[key] {
		return false
	}
	sh.seen[key] = true
	return true
}

// Len returns the number of keys, locking one shard at a time.
func (s *Set) Len() int {
	// TODO: sum len(seen) over all shards, locking each one while you read it.
	return 0
}

func main() {
	s := NewSet()
	fmt.Println(s.Add("a"), s.Add("b"), s.Add("a"), s.Len())
}`,
      solution: `package main

import (
	"fmt"
	"hash/maphash"
	"sync"
)

const shardCount = 8

type shard struct {
	mu   sync.Mutex
	seen map[string]bool
}

// Set is a concurrency-safe set of strings split into shards.
type Set struct {
	seed   maphash.Seed
	shards [shardCount]shard
}

func NewSet() *Set {
	s := &Set{seed: maphash.MakeSeed()}
	for i := range s.shards {
		s.shards[i].seen = make(map[string]bool)
	}
	return s
}

// shardFor picks the shard that owns key.
func (s *Set) shardFor(key string) *shard {
	return &s.shards[maphash.String(s.seed, key)%shardCount]
}

// Add inserts key and reports whether it was newly added.
func (s *Set) Add(key string) bool {
	sh := s.shardFor(key)
	sh.mu.Lock()
	defer sh.mu.Unlock()
	if sh.seen[key] {
		return false
	}
	sh.seen[key] = true
	return true
}

// Len returns the number of keys, locking one shard at a time.
func (s *Set) Len() int {
	n := 0
	for i := range s.shards {
		sh := &s.shards[i]
		sh.mu.Lock()
		n += len(sh.seen)
		sh.mu.Unlock()
	}
	return n
}

func main() {
	s := NewSet()
	fmt.Println(s.Add("a"), s.Add("b"), s.Add("a"), s.Len())
}`,
      hints: [
        "`maphash.String(s.seed, key)` returns a `uint64`; `% shardCount` turns it into an index.",
        "Return a pointer, `&s.shards[i]`, so callers lock the real shard and not a copy.",
        "In `Len`, loop `for i := range s.shards`, take `sh := &s.shards[i]`, lock it, add `len(sh.seen)`, unlock.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"strconv"
	"sync"
	"testing"
)

func TestConcurrentAdd(t *testing.T) {
	s := NewSet()
	var wg sync.WaitGroup
	var mu sync.Mutex
	added := 0
	for w := range 8 {
		wg.Go(func() {
			for i := range 500 {
				// Every key is added by two different workers.
				if s.Add("k" + strconv.Itoa((w/2)*500+i)) {
					mu.Lock()
					added++
					mu.Unlock()
				}
			}
		})
	}
	wg.Wait()
	if added != 2000 {
		t.Fatalf("Add reported %d new keys, want 2000 (each key is new exactly once)", added)
	}
	if n := s.Len(); n != 2000 {
		t.Fatalf("Len() = %d, want 2000", n)
	}
}

func TestKeysAreSpread(t *testing.T) {
	s := NewSet()
	for i := range 100 {
		s.Add("key-" + strconv.Itoa(i))
	}
	used := 0
	for i := range s.shards {
		if len(s.shards[i].seen) > 0 {
			used++
		}
	}
	if used < 2 {
		t.Fatalf("100 keys landed in %d shard(s); shardFor must spread keys across shards", used)
	}
}` },
      expectedOutputDescription: '`TestConcurrentAdd` and `TestKeysAreSpread` pass.',
    },
  ],
  summary: [
    'Contention is a scalability problem: correct code that waits on a shared lock instead of using more cores.',
    'Shard data by a hash of the key so goroutines touching different keys use different locks.',
    'The mutex profile (off by default) measures wait time and blames the stack that released the lock.',
    'Shorter critical sections, per-worker state and bounded concurrency are often simpler wins than sharding.',
    'Never copy a mutex; iterate shards by index and take pointers.',
  ],
  furtherReading: [
    { title: 'Diagnostics (profiling, including mutex and block profiles)', url: 'https://go.dev/doc/diagnostics', kind: 'official' },
    { title: 'Package sync: Mutex', url: 'https://pkg.go.dev/sync#Mutex', kind: 'package' },
    { title: 'Package hash/maphash', url: 'https://pkg.go.dev/hash/maphash', kind: 'package' },
    { title: 'Package runtime: SetMutexProfileFraction', url: 'https://pkg.go.dev/runtime#SetMutexProfileFraction', kind: 'package' },
    { title: 'The Go Memory Model', url: 'https://go.dev/ref/mem', kind: 'spec' },
  ],
  thinking: {
    model:
      'A hot lock is a single checkout lane. A faster cashier (a shorter critical section) helps a little, more lanes keyed by customer (shards) help a lot, and sometimes the fix is fewer customers arriving at once. Contention is a queue, so measure the wait before touching the code.',
    questions: [
      'Does the mutex profile show real wait time on this lock under realistic load?',
      'What work happens while the lock is held, and could any of it move outside?',
      'Does the data split by key, so that different keys never need the same lock?',
      'Could each worker keep its own state and merge at the end instead of sharing?',
      'Which operations touch many keys at once, and how will sharding affect them?',
    ],
    approach: [
      'Enable the mutex profile with runtime.SetMutexProfileFraction under load and find the hottest lock.',
      'Shrink the critical section first: compute, allocate, log and do I/O outside the lock.',
      'If it is still hot, shard by a hash of the key with a fixed shard count, or move to per-worker state.',
      'Define a lock order for any operation that needs more than one shard.',
      'Re-run the load test and compare throughput and p99 latency as you add cores.',
    ],
    rulesOfThumb: [
      'Shorten the critical section before sharding; it is simpler and often enough.',
      'A power-of-two shard count somewhat above the core count is usually plenty; a few dozen covers most cases.',
      'RWMutex helps only when reads dominate and hold the lock for a while; it does nothing for write contention.',
      'Never copy a struct that holds a mutex; work with pointers to shards.',
    ],
    misconceptions: [
      {
        myth: 'If the service slows under load, the mutex must be the problem.',
        reality: 'Only the mutex profile shows lock wait; CPU saturation, GC and I/O are just as common.',
      },
      {
        myth: 'Sharding always helps.',
        reality: 'It helps only when work spreads across keys; one hot key still serialises on its shard.',
      },
    ],
    models: ['find-the-bottleneck', 'everything-is-a-queue', 'measure-before-optimizing'],
  },
}
