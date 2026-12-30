import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-cache-invalidation-stampede',
  moduleId: 'b5-m2-caching',
  title: 'Invalidation, stampedes and hot keys',
  minutes: 16,
  objectives: [
    'Explain the delete-on-write race in cache-aside and the ways to narrow it (short TTLs, versioned values, leases, CDC-driven invalidation)',
    'Recognize a cache stampede and prevent it with request coalescing, jittered TTLs and early refresh',
    'Implement request coalescing (a singleflight-style group) in Go and test it deterministically',
    'Detect hot keys and spread them with local caches or key replication',
  ],
  skills: ['scalability', 'databases', 'concurrency'],
  intro: md(
    "The previous lessons put caches in front of databases and origins. This one is about the ways they fail. There are three classic problems, and all three show up only under real concurrency and real load:",
    "1. **Invalidation.** When the data changes, the cached copy must be removed or replaced, and the ordering of concurrent reads and writes can quietly put an old value back.\n2. **Stampedes** (thundering herd, dogpile). A popular key expires, or the cache restarts empty, and hundreds of concurrent requests all miss at once and all query the database for the same thing.\n3. **Hot keys.** One key gets so much traffic that the single cache node holding it saturates, even though the cluster as a whole is mostly idle.",
    "None of these has a perfect fix. Each has a set of techniques that shrink the window or the blast radius, and the lesson shows how much each one buys.",
  ),
  analogy: md(
    "A busy office kitchen with a coffee pot. When the pot runs out (the key expires), if everyone who wants coffee starts brewing their own pot at once, the kitchen floods: a stampede. Coalescing is a sign on the machine reading *fresh pot brewing, wait 2 minutes*: one person brews, everyone else waits for that pot. Jitter is having pots run out at different times instead of all at 9:00. A hot key is the one machine everyone queues at while three others sit unused, and the fix is to put a second pot of the same coffee on another machine.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'cache-patterns' } },
    caption: md(
      "Step through cache-aside reads and writes. Pay attention to the order of the *read DB* and *set cache* steps relative to a concurrent write: that interleaving is where stale values sneak back in. Conceptual simulation; assumptions are listed in the panel.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'caching' } },
      caption: md(
        "The database lab's caching scenario: run queries with and without a cache and watch which ones reach the database. Try an update, then read through the cache before and after invalidation.",
      ),
    },
  ],
  internals: md(
    "### Invalidation and the delete-on-write race",
    "With cache-aside the usual write path is *update the database, then delete the cache key*, so the next read reloads it. Deleting rather than setting avoids two writers racing to set different values. But a slow reader can still undo the delete:",
    "1. Reader misses, reads `v1` from the database.\n2. Writer updates the database to `v2`, deletes the cache key.\n3. Reader, which was slow, now sets the cache to `v1`.",
    "The cache now holds `v1` until its TTL expires. Ways to narrow or close the window:",
    "- **Always set a TTL.** It bounds how long any stale value can survive. This is the backstop for every other technique.\n- **Versioned values.** Store the row version (or `updated_at`) with the cached value and refuse to overwrite a newer version with an older one. Redis can do the compare-and-set atomically in a Lua script.\n- **Leases.** The cache hands the first misser a token; a set is accepted only with a still-valid token, and a delete invalidates outstanding tokens. Facebook's memcache paper describes leases solving both stale sets and thundering herds ([Scaling Memcache at Facebook](https://www.usenix.org/system/files/conference/nsdi13/nsdi13-final170_update.pdf)).\n- **Invalidate from the change log.** Instead of application code deleting keys, a consumer of the database's change stream (CDC) deletes or updates them, so no write path can forget, and deletes happen in commit order.\n- **Delayed double delete.** Delete, then delete again a little later to catch a slow reader's set. Cheap, but a heuristic: it narrows the window rather than closing it.",
    "### Stampedes",
    "A key that serves 5,000 requests per second and takes 50 ms to recompute will see about 250 concurrent misses when it expires, every one of which goes to the database. Cold starts (an empty cache after a restart or deploy) do the same for every key at once. Defences:",
    "- **Request coalescing** (singleflight): concurrent misses for the same key share one load; the rest wait for its result. This turns N database queries into one per key per process.\n- **Jittered TTLs**: add randomness (for example ±10%) so keys written together do not all expire in the same second.\n- **Early refresh**: refresh a key shortly *before* it expires, either in the background or probabilistically. With the XFetch algorithm, each reader decides to refresh with a probability that rises as expiry approaches, so typically only one or a few readers refresh early instead of a herd at expiry ([Vattani et al., VLDB 2015](https://www.vldb.org/pvldb/vol8/p886-vattani.pdf)).\n- **Serve stale while refreshing**: keep the expired value and return it while one caller reloads it (`stale-while-revalidate` for HTTP caches).\n- **Warm caches before taking traffic**, and bring capacity back gradually after an outage.",
    "### Hot keys",
    "In a sharded cache each key lives on one node, so one celebrity profile or one flash-sale product can saturate that node's CPU or network. Options:",
    "- **Local (in-process) cache** for the hottest keys with a short TTL: each app replica absorbs most reads itself.\n- **Key replication**: store copies under `key#0` … `key#7` on different nodes and have readers pick one at random; writes must update or delete all copies.\n- **Detect first**: sample key access counts (many cache servers and clients can report top keys) rather than guessing.",
  ),
  deepDive: md(
    "### How much does coalescing save?",
    "Coalescing in one process collapses that process's concurrent misses into one. With 20 app replicas, a stampede becomes at most 20 queries instead of hundreds, one per replica. To get down to one query cluster-wide you need a distributed lock or lease in the cache itself (set-if-not-exists with a short expiry), at the cost of another round trip and a lock that can expire mid-load.",
    "### Why jitter works",
    "Expiries spread uniformly over a window of width W reduce the peak expiry rate by roughly W divided by the original spread. Keys all set at t=0 with TTL 300 s expire in the same second; with ±30 s jitter they spread over 61 seconds, so the worst second sees about 1/61 of them, a bit more because random spreading is lumpy. The example below measures it.",
  ),
  tradeoffs: md(
    "- **Delete-on-write**: simple and usually right. Has the slow-reader race; bound it with TTLs.\n- **Update-on-write (write-through)**: no miss after a write. Concurrent writers can leave the older value in the cache unless updates are versioned.\n- **CDC-driven invalidation**: no forgotten invalidations, commit order preserved. Costs a pipeline to run and invalidation lag of the stream.\n- **Coalescing**: removes the stampede per process with almost no cost; waiters share the leader's latency and its error, so one slow load slows everyone waiting.\n- **Distributed lock or lease**: one load cluster-wide. Extra round trips, lock expiry edge cases, and a dependency on the cache being up.\n- **Early refresh / serve-stale**: hides reload latency entirely. Serves slightly stale data and does extra background work for keys that may not be read again.\n- **Local hot-key cache**: removes hot-key load from the cluster. Staleness across replicas, memory per replica.\n- **Key replication**: spreads one key across nodes. Writes and invalidations multiply by the replica count.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math/rand/v2"
	"sync"
	"sync/atomic"
)

// call is one in-flight load that other callers can wait for.
type call struct {
	done chan struct{}
	val  string
	err  error
}

// Group coalesces concurrent loads of the same key (like x/sync/singleflight).
type Group struct {
	mu     sync.Mutex
	calls  map[string]*call
	onJoin func() // demo hook: called when a caller waits for another's load
}

func (g *Group) Do(key string, fn func() (string, error)) (string, error) {
	g.mu.Lock()
	if c, ok := g.calls[key]; ok { // someone is already loading it: wait
		g.mu.Unlock()
		g.onJoin()
		<-c.done
		return c.val, c.err
	}
	c := &call{done: make(chan struct{})}
	g.calls[key] = c
	g.mu.Unlock()

	c.val, c.err = fn() // only the first caller runs the load
	g.mu.Lock()
	delete(g.calls, key)
	g.mu.Unlock()
	close(c.done)
	return c.val, c.err
}

// Cache is a read-through cache; coalesce chooses whether misses share a load.
type Cache struct {
	mu       sync.Mutex
	data     map[string]string
	group    Group
	coalesce bool
}

func (c *Cache) Get(key string, load func() (string, error)) (string, error) {
	c.mu.Lock()
	v, ok := c.data[key]
	c.mu.Unlock()
	if ok {
		return v, nil
	}
	fill := func() (string, error) {
		v, err := load()
		if err == nil {
			c.mu.Lock()
			c.data[key] = v
			c.mu.Unlock()
		}
		return v, err
	}
	if c.coalesce {
		return c.group.Do(key, fill)
	}
	return fill()
}

// stampede: n requests for one hot key arrive while it is missing. The
// "database" query is slow: it returns only after every request has either
// started its own query or joined someone else's.
func stampede(coalesce bool, n int) int64 {
	var dbQueries atomic.Int64
	var arrived, finished sync.WaitGroup
	arrived.Add(n)
	c := &Cache{data: map[string]string{}, coalesce: coalesce,
		group: Group{calls: map[string]*call{}, onJoin: arrived.Done}}
	load := func() (string, error) {
		dbQueries.Add(1)
		arrived.Done()
		arrived.Wait() // slow query
		return "homepage-v2", nil
	}
	for range n {
		finished.Go(func() { c.Get("homepage", load) })
	}
	finished.Wait()
	return dbQueries.Load()
}

// worstSecond returns the largest number of keys expiring in the same second.
func worstSecond(expiries []int) int {
	perSecond := map[int]int{}
	worst := 0
	for _, t := range expiries {
		perSecond[t]++
		worst = max(worst, perSecond[t])
	}
	return worst
}

func main() {
	fmt.Println("1000 concurrent misses on one key:")
	fmt.Println("  without coalescing, DB queries:", stampede(false, 1000))
	fmt.Println("  with coalescing,    DB queries:", stampede(true, 1000))

	// 10,000 keys all written by a deploy-time warm-up at t=0, TTL 300 s.
	rng := rand.New(rand.NewPCG(7, 7))
	var fixed, jittered []int
	for range 10000 {
		fixed = append(fixed, 300)
		jittered = append(jittered, 300+rng.IntN(61)-30) // 300 s ± 10%
	}
	fmt.Println("10,000 keys cached at t=0, worst second of expiries:")
	fmt.Println("  TTL 300 s:       ", worstSecond(fixed))
	fmt.Println("  TTL 300 s ± 10%: ", worstSecond(jittered))
}`,
    expectedOutput: `1000 concurrent misses on one key:
  without coalescing, DB queries: 1000
  with coalescing,    DB queries: 1
10,000 keys cached at t=0, worst second of expiries:
  TTL 300 s:        10000
  TTL 300 s ± 10%:  198`,
  },
  walkthrough: [
    { lines: [10, 42], text: "A minimal singleflight. The first caller for a key registers a `call` and runs the load; later callers for the same key find it in the map and block on its `done` channel. When the load finishes, the leader removes the entry (so future misses load fresh data) and closes `done`, which wakes every waiter at once. `onJoin` is only a hook for the demo." },
    { lines: [44, 72], text: "A read-through cache. On a miss it either loads directly (every concurrent misser queries the database) or routes the load through the `Group`." },
    { lines: [74, 94], text: "The stampede. 1000 goroutines request the same missing key. The fake query is slow: it does not return until every request has either started its own query or joined someone else's, so the whole herd arrives while the key is missing. `sync.WaitGroup.Go` starts each goroutine and tracks it." },
    { lines: [107, 110], text: "Without coalescing every request queries the database: 1000 queries. With coalescing, one query and 999 waiters. Both counts are deterministic because of the gate in the fake query." },
    { lines: [96, 121], text: "Jitter, measured by `worstSecond`. 10,000 keys written at the same moment with TTL 300 s all expire in the same second. Adding a seeded random ±30 s spreads them over 61 seconds, and the worst second drops to 198 expiries: a reload burst roughly 50 times smaller." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'add-cache' } },
    instructions: md(
      "**Simulation**, then Go.",
      "1. In the simulator, turn the cache on at an 80% hit rate and let it settle. Then drop the hit rate to 0% for a moment (a cache restart or mass expiry) and raise it back. Watch the database utilization spike and the queue it leaves behind: the database must absorb every miss at once, and its backlog takes time to clear even after the hit rate recovers.\n2. In the Go example, set `coalesce: true` but give each request its own key (`fmt.Sprint(\"homepage-\", i)` style). Predict the query count. Coalescing only helps when requests share a key: it would be 1000 again.\n3. Change the jitter to ±1% (`rng.IntN(7)-3`). Predict roughly how large the worst second becomes (10,000 spread over 7 seconds, so well over 1,400), then run it.\n4. Thought experiment: with 30 app replicas, each coalescing locally, how many database queries does one hot-key expiry cause at most? What would you add to get it to one?",
    ),
  },
  production: md(
    "- **Every cached value gets a TTL**, even ones you invalidate explicitly. It is the safety net for missed or reordered invalidations.\n- **Coalesce in every cache client** that sits in front of an expensive load. In Go, `golang.org/x/sync/singleflight` is the standard choice; use `DoChan` with a context if callers need their own deadlines.\n- **Plan for cold starts**: after a cache flush or failover, the database sees close to the full read rate. Rate-limit reloads, warm the hottest keys first, or bring traffic back gradually.\n- **Monitor**: hit ratio, miss rate and load latency per key prefix; database QPS correlated with cache restarts; per-node cache CPU and network for hot-key detection.\n- **Hot keys are often predictable** (home page, trending item, big tenant's config). Put them in a small in-process cache with a short TTL.\n- **Invalidation through events**: if several services cache the same data, publish change events (or consume CDC) rather than having every writer know every cache.",
  ),
  mistakes: [
    {
      title: 'Setting the cache before (or instead of) updating the database',
      wrong: `cache.Set(ctx, key, newValue)
if err := db.Update(ctx, newValue); err != nil {
	return err // cache now holds a value the DB never accepted
}`,
      right: `if err := db.Update(ctx, newValue); err != nil {
	return err
}
cache.Delete(ctx, key) // next read reloads from the source of truth`,
      explanation: "If the database write fails, the cache serves a value that never existed. Update the source of truth first, then invalidate. Deleting rather than setting also avoids two concurrent writers leaving the older value in the cache.",
    },
    {
      title: 'No TTL because "we invalidate on write"',
      explanation: "Invalidation code paths get missed (a batch job, a manual SQL fix, a new service), and the slow-reader race can put old values back. Without a TTL those values live forever. Always set one.",
    },
    {
      title: 'Same TTL for everything written at deploy time',
      explanation: md(
        "A warm-up job or a traffic spike right after a deploy writes thousands of keys within seconds. With a fixed TTL they all expire together and the database takes a synchronized burst every TTL. Add jitter:",
        fence(`ttl := base + time.Duration(rand.Int64N(int64(base/5))) - base/10 // ±10%`),
      ),
    },
    {
      title: 'Caching errors and empty results the wrong way',
      explanation: "If a load fails and the error isn't handled, either every request retries the failing load (a stampede against a struggling database) or, worse, an empty value is cached as if it were real. Cache *negative* results (\"not found\") deliberately with a short TTL, and don't cache transient errors; let coalescing share the error among concurrent callers instead.",
    },
  ],
  bestPractices: [
    "Write to the source of truth first, then delete the cache key; give every key a TTL.",
    "Coalesce concurrent misses for the same key in every process (singleflight).",
    "Jitter TTLs and refresh hot keys before they expire, or serve stale while one caller reloads.",
    "Version cached values or invalidate from the change stream where stale reads are costly.",
    "Measure per-key traffic to find hot keys; absorb them with short-lived local caches or replicated keys.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'This replays one interleaving of a cache-aside reader and a delete-on-write writer. What is printed?',
      code: `package main

import "fmt"

func main() {
	// The DB holds v1. Cache-aside with delete-on-write. Events in order:
	db, cache := "v1", map[string]string{}

	readerSaw := db        // 1. reader misses the cache and reads v1 from the DB
	db = "v2"              // 2. writer updates the DB...
	delete(cache, "k")     // 3. ...and deletes the cache entry
	cache["k"] = readerSaw // 4. reader (slow) now fills the cache with what it read

	fmt.Println("db:", db, "cache:", cache["k"])
}`,
      answer: `db: v2 cache: v1`,
      explanation: "The reader read `v1` before the write, but set the cache after the writer's delete. The database holds `v2` and the cache holds `v1`, and it will keep serving `v1` until the TTL expires. This is the delete-on-write race; TTLs bound it, versioned sets or leases close it.",
    },
    {
      kind: 'mcq',
      prompt: 'A key read 2,000 times per second expires, and recomputing it takes 100 ms. Roughly how many database queries does that expiry trigger in one process with no coalescing?',
      options: ['1', 'About 20', 'About 200', '2,000'],
      answer: 2,
      explanation: "Every request that arrives during the 100 ms reload also misses: 2,000/s × 0.1 s ≈ 200 queries. With coalescing it is 1 per process.",
    },
    {
      kind: 'mcq',
      prompt: 'Which technique specifically prevents many keys from expiring at the same moment?',
      options: ['Request coalescing', 'Jittered TTLs', 'Key replication', 'Write-through'],
      answer: 1,
      explanation: "Coalescing helps with many requests for **one** key. Jitter spreads expiries of **many** keys written together, so their reloads do not arrive as one burst.",
    },
    {
      kind: 'mcq',
      prompt: 'One Redis node in a 12-node cluster runs at 100% CPU while the others are under 20%. Its traffic is dominated by a single key. Best first fix?',
      options: [
        'Add more Redis nodes',
        'Cache that key in-process in the app replicas with a short TTL (or replicate it under several keys)',
        'Raise the key\'s TTL',
        'Switch the cluster to a different hash function',
      ],
      answer: 1,
      explanation: "More nodes or a new hash function still put one key on one node. Spread the reads of that key: a local cache absorbs them in the app tier, or copies under several keys spread them across nodes.",
    },
  ],
  exercises: [
    {
      id: 'b5-cache-singleflight',
      title: 'Request coalescing: implement Group.Do',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `(*Group).Do(key, fn)` so that concurrent calls for the **same key** share one execution of `fn`:",
        "- The first caller for a key runs `fn`.\n- Callers that arrive while it is running wait and receive the **same value and error**.\n- Different keys do not block each other.\n- After a call finishes, the next call for that key runs `fn` again (this is coalescing, not caching).",
        "The tests use `testing/synctest` to start many callers, wait until they are all blocked, and then release `fn`, so they are deterministic.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

// Group coalesces concurrent calls for the same key: while one call for a
// key is running, other callers for that key wait and receive its result.
type Group struct {
	mu sync.Mutex
	// TODO: track the in-flight call per key.
}

func NewGroup() *Group { return &Group{} }

func (g *Group) Do(key string, fn func() (string, error)) (string, error) {
	// TODO: if a call for key is in flight, wait for it and return its result.
	// Otherwise register a call, run fn, publish the result, wake waiters,
	// and remove the call so later callers start a fresh load.
	return fn()
}

func main() {
	g := NewGroup()
	v, err := g.Do("user:42", func() (string, error) { return "Ada", nil })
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

// Group coalesces concurrent calls for the same key: while one call for a
// key is running, other callers for that key wait and receive its result.
type Group struct {
	mu    sync.Mutex
	calls map[string]*call
}

func NewGroup() *Group { return &Group{calls: map[string]*call{}} }

func (g *Group) Do(key string, fn func() (string, error)) (string, error) {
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

	g.mu.Lock()
	delete(g.calls, key) // later callers start a fresh load
	g.mu.Unlock()
	close(c.done) // wake every waiter
	return c.val, c.err
}

func main() {
	g := NewGroup()
	v, err := g.Do("user:42", func() (string, error) { return "Ada", nil })
	fmt.Println(v, err)
}`,
      hints: [
        "Keep `map[string]*call` where `call` holds `done chan struct{}`, `val` and `err`. Guard the map with the mutex.",
        "Waiters: find the call under the lock, unlock, then `<-c.done` and return `c.val, c.err`. Never hold the mutex while waiting or while running `fn`.",
        "Leader: run `fn`, store the result in the call, delete the map entry under the lock, then `close(c.done)` to wake everyone.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
)

// start runs n concurrent Do calls for key and returns their results.
func start(t *testing.T, g *Group, key string, n int, fn func() (string, error)) []string {
	t.Helper()
	var wg sync.WaitGroup
	out := make([]string, n)
	for i := range n {
		wg.Go(func() {
			v, err := g.Do(key, fn)
			if err != nil {
				v = "err:" + err.Error()
			}
			out[i] = v
		})
	}
	wg.Wait()
	return out
}

func TestConcurrentCallsShareOneLoad(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := NewGroup()
		var calls atomic.Int32
		release := make(chan struct{})
		done := make(chan []string)
		go func() {
			done <- start(t, g, "k", 50, func() (string, error) {
				calls.Add(1)
				<-release
				return "v1", nil
			})
		}()
		synctest.Wait() // every caller is now blocked: one in fn, the rest waiting
		close(release)
		for i, v := range <-done {
			if v != "v1" {
				t.Fatalf("caller %d got %q, want v1", i, v)
			}
		}
		if n := calls.Load(); n != 1 {
			t.Fatalf("fn ran %d times for 50 concurrent callers, want 1", n)
		}
	})
}

func TestErrorIsShared(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := NewGroup()
		var calls atomic.Int32
		release := make(chan struct{})
		done := make(chan []string)
		go func() {
			done <- start(t, g, "k", 5, func() (string, error) {
				calls.Add(1)
				<-release
				return "", errors.New("db down")
			})
		}()
		synctest.Wait()
		close(release)
		for _, v := range <-done {
			if v != "err:db down" {
				t.Fatalf("got %q, want the shared error", v)
			}
		}
		if n := calls.Load(); n != 1 {
			t.Fatalf("fn ran %d times, want 1", n)
		}
	})
}

func TestDifferentKeysDoNotShare(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		g := NewGroup()
		var calls atomic.Int32
		release := make(chan struct{})
		var wg sync.WaitGroup
		for _, k := range []string{"a", "b", "a", "b"} {
			wg.Go(func() {
				v, _ := g.Do(k, func() (string, error) { calls.Add(1); <-release; return k, nil })
				if v != k {
					t.Errorf("Do(%q) = %q", k, v)
				}
			})
		}
		synctest.Wait()
		close(release)
		wg.Wait()
		if n := calls.Load(); n != 2 {
			t.Fatalf("fn ran %d times for 2 keys, want 2", n)
		}
	})
}

func TestSequentialCallsReload(t *testing.T) {
	g := NewGroup()
	n := 0
	for i := range 3 {
		v, _ := g.Do("k", func() (string, error) { n++; return "v", nil })
		if v != "v" {
			t.Fatalf("call %d got %q", i, v)
		}
	}
	if n != 3 {
		t.Fatalf("fn ran %d times for 3 sequential calls, want 3 (results must not be cached forever)", n)
	}
}` },
      expectedOutputDescription: 'Fifty concurrent callers share one load, errors are shared, different keys load independently, and sequential calls reload.',
    },
  ],
  realWorld: md(
    "- **Facebook's memcache** deployment introduced *leases* to fix both stale sets (the delete-on-write race) and thundering herds, and describes regional invalidation driven by the database's commit log ([Scaling Memcache at Facebook, NSDI 2013](https://www.usenix.org/system/files/conference/nsdi13/nsdi13-final170_update.pdf)).\n- **Go's `singleflight`** package in `golang.org/x/sync` is the standard request-coalescing primitive in Go services ([pkg.go.dev](https://pkg.go.dev/golang.org/x/sync/singleflight)).\n- **Probabilistic early expiration** (XFetch) is analyzed in *Optimal Probabilistic Cache Stampede Prevention* ([Vattani, Chierichetti, Lowenstein, VLDB 2015](https://www.vldb.org/pvldb/vol8/p886-vattani.pdf)).",
  ),
  goConnection: {
    lessons: ['l4-mutex', 'l4-closing-channels', 'l4-waitgroup-go', 'l4-synctest', 'l5-in-memory-cache', 'l5-redis'],
    note: md(
      "The coalescing group is a small exercise in Go synchronization: a mutex protects the map, and **closing a channel** is the broadcast that wakes every waiter at once (a send would wake only one). The tests use `testing/synctest`, whose `Wait` blocks until every goroutine in the bubble is durably blocked, so you can assert \"exactly one load\" without sleeps. In production code reach for `golang.org/x/sync/singleflight`, which also offers `DoChan` (so a caller can stop waiting when its context is cancelled) and `Forget`.",
    ),
  },
  summary: [
    'Delete-on-write is the right default, but a slow reader can put an old value back; TTLs bound the damage, versions and leases prevent it.',
    'A stampede is many concurrent misses for one key; request coalescing turns them into one load per process.',
    'Jittered TTLs stop keys written together from expiring together; early refresh and serve-stale hide reload latency.',
    'Hot keys overload one cache node; spread them with short-lived local caches or replicated keys.',
    'Cold caches after restarts are stampedes for every key at once; warm up and restore traffic gradually.',
  ],
  furtherReading: [
    { title: 'Scaling Memcache at Facebook (NSDI 2013)', url: 'https://www.usenix.org/system/files/conference/nsdi13/nsdi13-final170_update.pdf', kind: 'blog', note: 'Research paper: leases, invalidation via commit log, regional pools' },
    { title: 'golang.org/x/sync/singleflight', url: 'https://pkg.go.dev/golang.org/x/sync/singleflight', kind: 'package' },
    { title: 'Optimal Probabilistic Cache Stampede Prevention (VLDB 2015)', url: 'https://www.vldb.org/pvldb/vol8/p886-vattani.pdf', kind: 'blog', note: 'Research paper on XFetch early recomputation' },
    { title: 'testing/synctest', url: 'https://pkg.go.dev/testing/synctest', kind: 'package' },
  ],
  glossary: ['sd-cache-stampede', 'sd-hot-key', 'sd-cache-aside', 'sd-ttl', 'sd-cdc', 'singleflight', 'sd-negative-caching'],
  thinking: {
    model:
      'A cache is a copy that drifts, and the drift has two shapes: a value that is wrong (invalidation) and a value that is missing at the worst moment (stampede, hot key, cold start). Always ask what the slowest possible reader can put back into the cache, and what happens when a thousand readers miss at once.',
    questions: [
      'What is the order of the database write and the cache delete, and can a slow reader race in between?',
      'If invalidation fails silently, what bounds how long the stale value lives?',
      'How many requests would miss at once if this key expired right now, and what does each miss cost the database?',
      'Were many keys written at the same moment, so they will expire together?',
      'Is one key so popular that a single cache node cannot serve it?',
    ],
    approach: [
      'Write the database first, then delete the cache key; never set the cache before or instead of the write.',
      'Add a TTL to every key as a safety net, with jitter so keys written together do not expire together.',
      'Put request coalescing (singleflight) in front of the loader so concurrent misses for one key trigger one load per process.',
      'For expensive keys, refresh early or serve stale while one caller reloads in the background.',
      'For hot keys, add a short-lived in-process cache or replicate the key; after restarts, warm up and ramp traffic gradually.',
    ],
    rulesOfThumb: [
      'Delete on write is the default; update-in-cache on write invites races between writers.',
      'Every key gets a TTL, even when you invalidate on write; the TTL is your bound on bugs.',
      'Cache negative results briefly, but never cache errors as if they were answers.',
      'If one key carries a large share of traffic, treat it as a design problem, not a tuning problem.',
    ],
    misconceptions: [
      {
        myth: 'Invalidating on write makes the cache always correct.',
        reality: 'A reader that loaded the old value before the write can store it after the delete; only TTLs, versions or leases bound that.',
      },
      {
        myth: 'A high hit ratio means the database is safe.',
        reality: 'One popular key expiring can still send a burst of misses that overloads the database.',
      },
    ],
    models: ['what-if-it-fails', 'everything-is-a-queue', 'clocks-lie'],
  },
}
