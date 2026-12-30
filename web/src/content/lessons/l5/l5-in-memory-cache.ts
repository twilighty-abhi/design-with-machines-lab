import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5c.ts'

export const lesson: Lesson = {
  id: 'l5-in-memory-cache',
  moduleId: 'l5-m21-caching',
  title: 'An in-process cache',
  minutes: 14,
  glossary: ['rwmutex', 'singleflight', 'sd-ttl', 'sd-eviction-policy', 'sd-cache-stampede', 'mutex'],
  objectives: [
    'Build a generic TTL cache that is safe for concurrent use with sync.RWMutex',
    'Expire entries lazily on read and sweep them with a janitor',
    'Bound memory with an LRU eviction policy using container/list',
    'Coalesce concurrent misses for the same key so the database sees one query (singleflight)',
  ],
  skills: ['backend', 'concurrency', 'performance'],
  intro: md(
    "The fastest cache is a map in your own process: no network hop, no serialization, just a lookup. In a Go server, though, every request runs on its own goroutine, so the map is shared mutable state and must be guarded. It also lives as long as the process, so without expiry and a size bound it becomes a memory leak with a nice name.",
    "This lesson builds the three pieces a real in-process cache needs: **concurrency safety** (a `sync.RWMutex`), **freshness** (TTLs checked on read plus a periodic sweep), and **bounded size** (LRU eviction). Then it solves the problem that bites under load: when a hot key expires, hundreds of goroutines miss at once and all query the database. **Request coalescing** (the singleflight pattern) makes them share one load.",
  ),
  analogy: md(
    "Think of a library's reference desk. Many visitors can read the same encyclopedia at once (read lock), but re-shelving needs the desk to itself (write lock). Each book has a return-by date (TTL), the shelf has fixed space so the least-borrowed book goes to storage (LRU), and when ten people ask for the same missing book at once, one librarian fetches it from the archive while the other nine wait for that copy instead of sending ten librarians (coalescing).",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'cache-patterns' } },
    caption: md(
      "Open the **Thundering herd** tab: with coalescing off, every concurrent miss for an expired key becomes a database query; turn it on and one goroutine loads while the rest wait for its result. Then the **Eviction: LRU vs LFU** tab shows which key a full cache drops. Both tabs include the matching Go code. This is a conceptual simulation; its assumptions are listed under the diagram.",
    ),
  },
  internals: md(
    "### Concurrency: why RWMutex",
    "Go maps are not safe for concurrent use when any goroutine writes; the runtime detects many such cases and crashes with `fatal error: concurrent map read and map write`. A `sync.RWMutex` lets any number of readers hold `RLock` together while `Lock` is exclusive. Caches are read-heavy, which is exactly the RWMutex sweet spot. Keep critical sections tiny: copy what you need out of the map and unlock before calling anything slow.",
    "`sync.Map` is an alternative, optimized for keys that are written once and read many times, or for goroutines touching disjoint keys. Its API is untyped (`any`), and operations that touch more than one entry (an LRU recency update plus eviction, a consistent sweep) still need a lock of their own, so a mutex plus a typed map is usually clearer for TTL and LRU caches.",
    "### Expiry: lazy plus a janitor",
    "Checking `now < expiresAt` on every `Get` guarantees callers never see a stale value. It doesn't free memory for keys nobody reads again, so a janitor goroutine calls `DeleteExpired` on a `time.Ticker` and stops when its context is cancelled. Inject the clock (`now func() time.Time`) so tests can move time without sleeping.",
    "### Size: LRU with container/list",
    "An LRU cache pairs a map (key to list element) with a doubly linked list ordered by recency. `Get` moves the element to the front; `Put` pushes to the front and, when over capacity, removes the back. Every operation is O(1). Note that `Get` *mutates* the list, so an LRU needs a full `Lock` even for reads.",
    "### Coalescing misses",
    "A coalescing group keeps a map of in-flight calls, each with a `done` channel. The first caller for a key registers a call, runs the loader **without holding the mutex**, stores the result, deletes the key and closes `done`. Later callers find the call, unlock, and block on `<-done`. Closing a channel wakes every receiver, which is what makes this a broadcast. The extended package `golang.org/x/sync/singleflight` provides a production version (`Group.Do`, `DoChan`, `Forget`).",
  ),
  deepDive: md(
    "### A janitor that stops",
    fence(`func (c *Cache[K, V]) RunJanitor(ctx context.Context, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			c.DeleteExpired()
		}
	}
}`),
    "Start it with `go cache.RunJanitor(ctx, time.Minute)` and cancel `ctx` during shutdown, otherwise the goroutine (and the cache it references) lives forever.",
    "### Sharding",
    "Under very high write rates a single mutex becomes the bottleneck. Sharded caches hash the key to one of N independently locked maps. Measure with `go test -bench` and the mutex profile before reaching for this.",
    "### Libraries",
    "Popular third-party caches add cost-based admission, sharding and metrics (for example `github.com/hashicorp/golang-lru/v2` and `github.com/dgraph-io/ristretto`). Writing the simple version yourself first makes their options understandable.",
    "### Coalescing and cancellation",
    "With a shared load, one caller's context should not cancel everyone's work. Production code often runs the loader with `context.WithoutCancel(ctx)` plus its own timeout, and uses `singleflight`'s `DoChan` so each waiter can stop waiting when its own context ends.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
	"time"
)

type item[V any] struct {
	val       V
	expiresAt time.Time
}

// Cache is a TTL cache that is safe for concurrent use.
type Cache[K comparable, V any] struct {
	mu    sync.RWMutex
	items map[K]item[V]
	ttl   time.Duration
	now   func() time.Time
}

func New[K comparable, V any](ttl time.Duration, now func() time.Time) *Cache[K, V] {
	return &Cache[K, V]{items: make(map[K]item[V]), ttl: ttl, now: now}
}

func (c *Cache[K, V]) Get(key K) (V, bool) {
	c.mu.RLock()
	it, ok := c.items[key]
	c.mu.RUnlock()
	if !ok || !c.now().Before(it.expiresAt) {
		var zero V
		return zero, false
	}
	return it.val, true
}

func (c *Cache[K, V]) Set(key K, val V) {
	c.mu.Lock()
	c.items[key] = item[V]{val: val, expiresAt: c.now().Add(c.ttl)}
	c.mu.Unlock()
}

// DeleteExpired removes stale entries; a janitor goroutine calls it periodically.
func (c *Cache[K, V]) DeleteExpired() int {
	now := c.now()
	c.mu.Lock()
	defer c.mu.Unlock()
	n := 0
	for k, it := range c.items {
		if !now.Before(it.expiresAt) {
			delete(c.items, k)
			n++
		}
	}
	return n
}

func (c *Cache[K, V]) Len() int {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return len(c.items)
}

func main() {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	c := New[string, int](time.Minute, func() time.Time { return now })

	var wg sync.WaitGroup
	for i := range 8 {
		wg.Go(func() {
			c.Set(fmt.Sprintf("k%d", i), i*i)
		})
	}
	wg.Wait()
	fmt.Println("len:", c.Len())
	fmt.Println(c.Get("k3"))

	now = now.Add(30 * time.Second)
	c.Set("k3", 99)
	now = now.Add(45 * time.Second)
	fmt.Println(c.Get("k3"))
	fmt.Println(c.Get("k5"))

	fmt.Println("len before sweep:", c.Len())
	fmt.Println("swept:", c.DeleteExpired())
	fmt.Println("len after sweep:", c.Len())
}`,
    expectedOutput: `len: 8
9 true
99 true
0 false
len before sweep: 8
swept: 7
len after sweep: 1`,
  },
  walkthrough: [
    { lines: [9, 24], text: "A generic cache: `K` must be `comparable` to be a map key. Each item carries an absolute expiry time. The clock is injected so the example can move time by hand." },
    { lines: [26, 35], text: "`Get` takes the **read** lock just long enough to copy the item out, then checks expiry outside the lock. An expired entry is reported as a miss even if the janitor hasn't removed it yet." },
    { lines: [37, 41], text: "`Set` needs the exclusive lock. The new expiry is `now + ttl`, so re-setting a key refreshes it." },
    { lines: [43, 62], text: "`DeleteExpired` is the janitor's job: one exclusive pass that deletes stale items (deleting during `range` over a map is allowed in Go). `Len` counts entries including expired-but-unswept ones." },
    { lines: [64, 76], text: "Eight goroutines write concurrently through `wg.Go` (Go 1.25+). Without the mutex this would be a data race and could crash the runtime. `wg.Wait` makes all writes visible to `main`." },
    { lines: [78, 82], text: "At +30 s `k3` is re-set, so it expires at +90 s. At +75 s it is still valid (99), while `k5`, set at 0 s, expired at +60 s and reads as the zero value and `false`." },
    { lines: [84, 86], text: "`Len` still counts the seven expired entries until the sweep removes them, which is why lazy expiry alone does not bound memory." },
  ],
  mistakes: [
    {
      title: 'Calling the loader while holding the lock',
      wrong: `func (c *Cache) GetOrLoad(key string, load func() (User, error)) (User, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if u, ok := c.items[key]; ok {
		return u, nil
	}
	u, err := load() // a 200 ms query, with every other key blocked
	...
}`,
      right: `c.mu.RLock()
u, ok := c.items[key]
c.mu.RUnlock()
if ok {
	return u, nil
}
u, err := group.Do(key, load) // coalesce, no cache lock held
if err == nil {
	c.mu.Lock()
	c.items[key] = u
	c.mu.Unlock()
}`,
      explanation: "Holding the cache lock across I/O serializes the whole server behind the slowest query: a miss on one key blocks hits on every other key. Copy out under the lock, unlock, do the slow work, then lock again briefly to store.",
    },
    {
      title: 'Reading the map without any lock',
      wrong: `func (c *Cache) Get(k string) (string, bool) {
	v, ok := c.items[k] // "reads are safe, right?"
	return v, ok
}`,
      right: `func (c *Cache) Get(k string) (string, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	v, ok := c.items[k]
	return v, ok
}`,
      explanation: "Concurrent reads are only safe if **no** goroutine writes at the same time. One `Set` running alongside is a data race; the runtime may abort with `fatal error: concurrent map read and map write`, which cannot be recovered. `go test -race` reports these, but needs cgo, which this sandbox lacks, so run it locally.",
    },
    {
      title: 'Using RLock for an LRU Get',
      wrong: `func (c *LRU) Get(k string) (int, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	el, ok := c.items[k]
	if ok {
		c.order.MoveToFront(el) // writes the list under a read lock
	}
	...`,
      right: `func (c *LRU) Get(k string) (int, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	...`,
      explanation: "An LRU read updates recency, which mutates the linked list. Two readers holding `RLock` would then write the list concurrently and corrupt its pointers. LRU caches need the exclusive lock (or sharding) for `Get` too.",
    },
  ],
  bestPractices: [
    "Guard the map with a `sync.RWMutex`, keep critical sections to a copy in or out, and never do I/O while holding the lock.",
    "Check expiry on every read and run a cancellable janitor so memory is reclaimed.",
    "Bound the cache by entry count (LRU) or bytes; an unbounded cache is a slow memory leak.",
    "Coalesce concurrent misses with a singleflight group so a hot key's expiry costs one query, not hundreds.",
    "Export hit, miss and eviction counters; a cache with an unknown hit rate is a guess.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why does an LRU cache usually take the exclusive `Lock` even in `Get`?',
      options: [
        'Because `RLock` is slower than `Lock`',
        'Because `Get` moves the entry to the front of the recency list, which is a write',
        'Because maps cannot be read under `RLock`',
        'It doesn\'t; `RLock` is always correct for reads',
      ],
      answer: 1,
      explanation: "Recency tracking makes every read a write to the linked list. Concurrent writers under a shared read lock would corrupt it.",
    },
    {
      kind: 'mcq',
      prompt: '200 goroutines miss on the same expired key at the same moment. With a singleflight-style group around the loader, how many database queries run?',
      options: ['200', 'One per CPU (GOMAXPROCS)', 'One; the other 199 wait for its result', 'Zero; they all get the stale value'],
      answer: 2,
      explanation: "The first caller registers an in-flight call and runs the loader; the others find the call and block on its `done` channel, then all receive the same result.",
    },
    {
      kind: 'findbug',
      prompt: 'This coalescing group works once, then every later call for the same key returns the first result forever, even after the data changed. Click the missing-step line.',
      code: `func (g *Group) Do(key string, fn func() (string, error)) (string, error) {
	g.mu.Lock()
	if c, ok := g.calls[key]; ok {
		g.mu.Unlock()
		<-c.done
		return c.val, c.err
	}
	c := &call{done: make(chan struct{})}
	g.calls[key] = c
	g.mu.Unlock()
	c.val, c.err = fn()
	close(c.done)
	return c.val, c.err
}`,
      bugLines: [11, 12],
      explanation: "After `fn` returns, the call must be removed from `g.calls` (under the mutex) before closing `done`. Without the delete, later callers find a finished call, `<-c.done` returns immediately, and they get the old value: the group has become an accidental permanent cache.",
    },
    {
      kind: 'predict',
      prompt: 'Closing a channel wakes every waiting receiver. What does this print?',
      code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	done := make(chan struct{})
	var mu sync.Mutex
	woken := 0
	var wg sync.WaitGroup
	for range 3 {
		wg.Go(func() {
			<-done
			mu.Lock()
			woken++
			mu.Unlock()
		})
	}
	close(done)
	wg.Wait()
	fmt.Println("woken:", woken)
	_, ok := <-done
	fmt.Println("open:", ok)
}`,
      answer: `woken: 3
open: false`,
      explanation: "A receive from a closed channel never blocks, so all three waiters proceed; that broadcast is how waiters in a coalescing group learn the result is ready. Receiving again still succeeds immediately, with `ok == false`.",
    },
  ],
  exercises: [
    {
      id: 'l5-in-memory-cache-ex1',
      title: 'An LRU cache with container/list',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement a fixed-capacity LRU cache from `string` to `int`:",
        "- `NewLRU(capacity)` creates it.\n- `Get(key)` returns the value and `true` and marks the key as most recently used; a missing key returns `0, false`.\n- `Put(key, val)` inserts or updates and marks the key most recent. If the cache then holds more than `capacity` keys, evict the **least** recently used one.\n- `Len()` returns the number of keys.",
        "All operations should be O(1): use a `map[string]*list.Element` together with a `container/list` ordered by recency. Concurrency is not required here.",
      ),
      starter: `package main

import "fmt"

// LRU is a fixed-capacity cache that evicts the least recently used key.
type LRU struct {
	cap   int
	items map[string]int
	// TODO: track recency, for example with container/list.
}

func NewLRU(capacity int) *LRU {
	return &LRU{cap: capacity, items: make(map[string]int)}
}

func (c *LRU) Get(key string) (int, bool) {
	v, ok := c.items[key]
	// TODO: mark key as most recently used.
	return v, ok
}

func (c *LRU) Put(key string, val int) {
	c.items[key] = val
	// TODO: evict the least recently used key when over capacity.
}

func (c *LRU) Len() int { return len(c.items) }

func main() {
	c := NewLRU(2)
	c.Put("a", 1)
	c.Put("b", 2)
	c.Get("a")
	c.Put("c", 3)
	_, ok := c.Get("b")
	fmt.Println(c.Len(), ok)
}`,
      solution: `package main

import (
	"container/list"
	"fmt"
)

type entry struct {
	key string
	val int
}

// LRU is a fixed-capacity cache that evicts the least recently used key.
// It is not safe for concurrent use; wrap it in a mutex if you share it.
type LRU struct {
	cap   int
	order *list.List               // front = most recently used
	items map[string]*list.Element // key -> element holding *entry
}

func NewLRU(capacity int) *LRU {
	return &LRU{cap: capacity, order: list.New(), items: make(map[string]*list.Element)}
}

func (c *LRU) Get(key string) (int, bool) {
	el, ok := c.items[key]
	if !ok {
		return 0, false
	}
	c.order.MoveToFront(el)
	return el.Value.(*entry).val, true
}

func (c *LRU) Put(key string, val int) {
	if el, ok := c.items[key]; ok {
		el.Value.(*entry).val = val
		c.order.MoveToFront(el)
		return
	}
	c.items[key] = c.order.PushFront(&entry{key: key, val: val})
	if c.order.Len() > c.cap {
		oldest := c.order.Back()
		c.order.Remove(oldest)
		delete(c.items, oldest.Value.(*entry).key)
	}
}

func (c *LRU) Len() int { return c.order.Len() }

func main() {
	c := NewLRU(2)
	c.Put("a", 1)
	c.Put("b", 2)
	c.Get("a")
	c.Put("c", 3)
	_, ok := c.Get("b")
	fmt.Println(c.Len(), ok)
}`,
      hints: [
        "Store a small `*entry{key, val}` in each list element. You need the key when you evict from the back, to delete it from the map too.",
        "`list.PushFront` returns the `*list.Element` to keep in the map; `MoveToFront(el)` marks use; `Back()` is the least recently used element.",
        "Updating an existing key must not evict anything: change the value, move it to the front and return.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestLRU(t *testing.T) {
	c := NewLRU(2)
	c.Put("a", 1)
	c.Put("b", 2)
	if v, ok := c.Get("a"); !ok || v != 1 {
		t.Fatalf("Get(a) = %d, %v; want 1, true", v, ok)
	}
	c.Put("c", 3) // evicts b: a was used more recently
	if _, ok := c.Get("b"); ok {
		t.Fatal("b should have been evicted as least recently used")
	}
	if c.Len() != 2 {
		t.Fatalf("Len = %d, want 2", c.Len())
	}
	c.Put("a", 10) // update, no eviction; a becomes most recent
	if v, _ := c.Get("a"); v != 10 {
		t.Fatalf("Get(a) after update = %d, want 10", v)
	}
	if c.Len() != 2 {
		t.Fatalf("Len after update = %d, want 2", c.Len())
	}
	c.Put("d", 4) // evicts c
	if _, ok := c.Get("c"); ok {
		t.Fatal("c should have been evicted")
	}
	for k, want := range map[string]int{"a": 10, "d": 4} {
		if v, ok := c.Get(k); !ok || v != want {
			t.Fatalf("Get(%s) = %d, %v; want %d, true", k, v, ok, want)
		}
	}
}` },
      expectedOutputDescription: '`TestLRU` passes: the least recently used key is evicted and updates do not evict.',
    },
    {
      id: 'l5-in-memory-cache-ex2',
      title: 'Coalesce concurrent misses',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "Implement `Group.Do(key, fn)` so that concurrent calls for the same key run `fn` **once** and all receive its result (value and error). Calls for different keys must not wait for each other, and once a call finishes, the next `Do` for that key must run `fn` again.",
        "The tests use `testing/synctest`: `synctest.Wait()` returns once every goroutine in the test's bubble is blocked, so the test can count loads deterministically while the first call is still in flight.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

type call struct {
	done chan struct{}
	val  string
	err  error
}

// Group coalesces concurrent calls for the same key into one execution.
type Group struct {
	mu    sync.Mutex
	calls map[string]*call
}

// Do runs fn once per key at a time. Callers that arrive while a call for
// the same key is in flight wait for it and receive its result.
func (g *Group) Do(key string, fn func() (string, error)) (string, error) {
	// TODO: if a call for key is in flight, wait for it and return its result.
	// Otherwise register a new call, run fn, publish the result and forget the key.
	return fn()
}

func main() {
	var g Group
	v, err := g.Do("user:1", func() (string, error) { return "ada", nil })
	fmt.Println(v, err)
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

type call struct {
	done chan struct{}
	val  string
	err  error
}

// Group coalesces concurrent calls for the same key into one execution.
type Group struct {
	mu    sync.Mutex
	calls map[string]*call
}

// Do runs fn once per key at a time. Callers that arrive while a call for
// the same key is in flight wait for it and receive its result.
func (g *Group) Do(key string, fn func() (string, error)) (string, error) {
	g.mu.Lock()
	if g.calls == nil {
		g.calls = make(map[string]*call)
	}
	if c, ok := g.calls[key]; ok {
		g.mu.Unlock()
		<-c.done
		return c.val, c.err
	}
	c := &call{done: make(chan struct{})}
	g.calls[key] = c
	g.mu.Unlock()

	c.val, c.err = fn()

	g.mu.Lock()
	delete(g.calls, key)
	g.mu.Unlock()
	close(c.done)
	return c.val, c.err
}

func main() {
	var g Group
	v, err := g.Do("user:1", func() (string, error) { return "ada", nil })
	fmt.Println(v, err)
}`,
      hints: [
        "Under `g.mu`, look up `g.calls[key]`. If a call exists, unlock and wait on `<-c.done`, then return `c.val, c.err`.",
        "Otherwise create a `call` with a fresh `done` channel, store it, and **unlock before** running `fn`. Holding the mutex during `fn` blocks every key (and never lets the waiters register).",
        "After `fn` returns, delete the key under the mutex, then `close(c.done)` to wake all waiters at once.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
)

func TestCoalescesConcurrentCalls(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var g Group
		var loads atomic.Int32
		release := make(chan struct{})
		load := func() (string, error) {
			loads.Add(1)
			<-release
			return "ada", nil
		}

		results := make([]string, 10)
		var wg sync.WaitGroup
		for i := range results {
			wg.Go(func() {
				v, _ := g.Do("user:1", load)
				results[i] = v
			})
		}
		synctest.Wait() // every goroutine is now blocked
		if n := loads.Load(); n != 1 {
			t.Errorf("fn ran %d times while one call was in flight, want 1", n)
		}
		close(release)
		wg.Wait()
		for i, v := range results {
			if v != "ada" {
				t.Errorf("caller %d got %q, want %q", i, v, "ada")
			}
		}
	})
}

func TestForgetsFinishedCalls(t *testing.T) {
	var g Group
	g.Do("k", func() (string, error) { return "v1", nil })
	v, _ := g.Do("k", func() (string, error) { return "v2", nil })
	if v != "v2" {
		t.Fatalf("second Do returned %q; a finished call must not be reused", v)
	}
}

func TestSharesErrors(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var g Group
		boom := errors.New("db down")
		release := make(chan struct{})
		var wg sync.WaitGroup
		errs := make([]error, 3)
		for i := range errs {
			wg.Go(func() {
				_, errs[i] = g.Do("k", func() (string, error) {
					<-release
					return "", boom
				})
			})
		}
		synctest.Wait()
		close(release)
		wg.Wait()
		for i, err := range errs {
			if !errors.Is(err, boom) {
				t.Errorf("caller %d got %v, want %v", i, err, boom)
			}
		}
	})
}

func TestDifferentKeysRunIndependently(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var g Group
		var loads atomic.Int32
		release := make(chan struct{})
		var wg sync.WaitGroup
		for _, k := range []string{"a", "b", "c"} {
			wg.Go(func() {
				g.Do(k, func() (string, error) {
					loads.Add(1)
					<-release
					return k, nil
				})
			})
		}
		synctest.Wait()
		if n := loads.Load(); n != 3 {
			t.Errorf("%d loads for 3 different keys, want 3", n)
		}
		close(release)
		wg.Wait()
	})
}` },
      expectedOutputDescription: 'All four tests pass: one load per in-flight key, shared errors, independent keys, and no reuse of finished calls.',
    },
  ],
  summary: [
    'An in-process cache is a map shared by request goroutines: guard it with sync.RWMutex and keep critical sections tiny.',
    'Check TTLs on read and sweep with a cancellable janitor to reclaim memory.',
    'Bound size with LRU (map plus container/list); its Get is a write and needs the exclusive lock.',
    'Coalesce concurrent misses so one goroutine loads and the rest wait on a closed channel.',
    'Never call the loader while holding the cache lock.',
  ],
  furtherReading: [
    { title: 'Package sync (RWMutex, Map)', url: 'https://pkg.go.dev/sync', kind: 'package' },
    { title: 'Package container/list', url: 'https://pkg.go.dev/container/list', kind: 'package' },
    { title: 'golang.org/x/sync/singleflight', url: 'https://pkg.go.dev/golang.org/x/sync/singleflight', kind: 'package' },
    { title: 'Package testing/synctest', url: 'https://pkg.go.dev/testing/synctest', kind: 'package' },
    { title: 'Go blog: Testing concurrent code with testing/synctest', url: 'https://go.dev/blog/synctest', kind: 'blog' },
  ],
  thinking: {
    model:
      'An in-process cache is a map that every request goroutine touches at once. The design rules come from that: hold the lock for nanoseconds, never do slow work under it, bound its size, and make sure that a thousand goroutines missing the same key trigger one load, not a thousand.',
    questions: [
      'Which goroutines read and write this map, and what protects it?',
      'Is anything slow (a database call) happening while the lock is held?',
      'What stops the cache from growing until the process runs out of memory?',
      'What happens when many requests miss the same key at the same moment?',
      'Is the data consistent enough across replicas, given each has its own copy?',
    ],
    approach: [
      'Wrap a map with a mutex and keep critical sections to map reads and writes only.',
      'Check expiry on read and run a janitor goroutine that stops with a context.',
      'Bound size with LRU, remembering that a Get that reorders the list needs the write lock.',
      'Coalesce concurrent misses per key so one goroutine loads and the others wait for its result.',
      'Run the tests with -race and a benchmark with many goroutines.',
    ],
    rulesOfThumb: [
      'Never call the loader while holding the cache lock.',
      'An in-process cache per replica means replicas can disagree; keep TTLs short for data that changes.',
      'Reach for a shared cache (Redis) when hit rates suffer from many replicas or when data must agree across them.',
    ],
    misconceptions: [
      {
        myth: 'An RWMutex makes every Get cheap and parallel.',
        reality: 'Only if Get does not modify anything; an LRU Get moves the entry and needs the exclusive lock.',
      },
    ],
    models: ['one-owner-per-resource', 'run-it-in-your-head', 'everything-is-a-queue'],
  },
}
