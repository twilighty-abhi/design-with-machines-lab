import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-scale-caching',
  moduleId: 'b5-m2-caching',
  title: 'Caching strategies',
  minutes: 45,
  glossary: ['sd-cache-aside', 'sd-ttl', 'sd-eviction-policy', 'sd-write-behind', 'sd-cache-stampede', 'sd-hot-key', 'sd-read-through', 'sd-write-through', 'sd-cache-hit-ratio'],
  objectives: [
    'Explain why caches work (skewed access, expensive reads) and what they cost (staleness, invalidation, new failure modes)',
    'Compare cache-aside, read-through, write-through, write-behind and refresh-ahead',
    'Choose eviction (LRU, LFU, TTL) and reason about hit rate',
    'Implement an LRU cache with TTL in Go using container/list and an injected clock, and a cache-aside repository',
    'Prevent the classic failures: stale reads, thundering herds on expiry, and cache stampedes after a flush',
  ],
  skills: ['scalability', 'data-structures', 'system-design'],
  intro: md(
    "A cache keeps a copy of data somewhere faster or closer than its source of truth: a Go map in the process, Redis next to the service, a CDN near the user, the browser itself. Caches work because real access patterns are **skewed**: a small fraction of keys (popular products, the logged-in user's profile) receives most reads. Serving those from memory cuts latency and, just as important, takes load off the database.",
    "Every cache answers three questions: **how data gets in** (on a miss? on every write?), **how it gets out** (eviction when full, expiry by TTL, explicit invalidation on change), and **what happens when it is wrong or missing** (stale data, a cold cache after a restart, many clients missing the same key at once).",
    "\"There are only two hard things in computer science: cache invalidation and naming things\" is a joke because it's true. This lesson gives you the patterns, then builds an LRU with TTL and a cache-aside repository in Go and measures their hit rate.",
  ),
  analogy: md(
    "Your desk versus the library. The library (database) has everything and is authoritative but a walk away. Your desk (cache) holds the dozen books you're using; it's small, so when it's full the one you touched least recently goes back (**LRU eviction**). If someone publishes a new edition, the copy on your desk is now **stale** until you notice (**invalidation**) or a rule says \"re-check books older than a week\" (**TTL**).",
    "A **thundering herd** is the whole study group discovering the same book is missing from the shared shelf at the same moment and all running to the library for it.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'cache-patterns' } },
    caption: md(
      "Step through reads and writes under different patterns. In **cache-aside** the application checks the cache, falls back to the database on a miss and fills the cache; writes go to the database and **delete** the cache entry. Compare with **write-through** (write both synchronously) and **write-behind** (write the cache, flush to the database later), and watch where a stale or lost value can appear. Conceptual simulation.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'scale', props: { scenario: 'add-cache' } },
      caption: md(
        "The capacity effect: put a cache in front of a database that is near saturation and vary the hit rate. Database load is (1 − hit rate) × read rate, so going from 80% to 90% hits **halves** the load that reaches the database. A queueing-model simulation with its assumptions shown.",
      ),
    },
  ],
  internals: md(
    "### Where caches live",
    "- **In-process** (a Go map or LRU): fastest, no network hop, but per-replica (each has its own copy, its own hit rate, and inconsistencies between replicas), lost on restart.\n- **Distributed** (Redis, Memcached): shared by all replicas, survives app deploys, one network round trip per access, a separate system to run and size.\n- **HTTP / CDN / browser**: controlled by `Cache-Control`, `ETag` and friends; best for public, mostly static content.",
    "### Read and write patterns",
    "- **Cache-aside (lazy loading)**: the app reads the cache; on a miss it reads the database and populates the cache. Only requested data is cached. The [system design primer](https://github.com/donnemartin/system-design-primer#cache) notes its costs: a miss is three trips, data can go stale, and a replaced node starts empty.\n- **Read-through**: same, but the cache library/service loads from the database itself on a miss.\n- **Write-through**: every write goes to the cache and the database synchronously. Reads after writes are fresh; writes are slower and you cache data that may never be read.\n- **Write-behind (write-back)**: write to the cache, flush to the database asynchronously. Fast writes; risk of losing acknowledged data if the cache dies before flushing.\n- **Refresh-ahead**: refresh popular entries before they expire, so readers rarely see a miss.",
    "### Invalidation on writes",
    "With cache-aside, update the database **then delete** the cache key (don't write the new value into the cache). Deleting is idempotent and avoids ordering races where two concurrent writers leave the older value cached; Facebook's memcache paper gives exactly this reason for deleting rather than updating ([Scaling Memcache at Facebook, NSDI '13](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)). A TTL is the safety net that bounds how long any missed invalidation can serve stale data.",
    "### Eviction",
    "- **LRU** (least recently used): evict what was touched longest ago; good default for recency-skewed workloads. A hash map plus a doubly linked list gives O(1) get and put.\n- **LFU** (least frequently used): keeps long-term popular items; resists one-off scans that flush an LRU.\n- **TTL**: time-based expiry, independent of memory pressure.",
    "Redis supports several policies via `maxmemory-policy` (for example `allkeys-lru`, `allkeys-lfu`, `volatile-ttl`, and `noeviction`, which rejects writes when memory is full), and its LRU is an **approximation** that samples keys rather than keeping an exact list ([Redis key eviction](https://redis.io/docs/latest/develop/reference/eviction/)).",
    "### Hit rate",
    "Hit rate = hits / (hits + misses). Average latency ≈ hit rate × cache latency + (1 − hit rate) × (cache + database latency). Load on the database is proportional to the **miss** rate, which is why small hit-rate gains near the top matter so much.",
  ),
  deepDive: md(
    "### Thundering herd and stampedes",
    "When a hot key expires, every concurrent request misses at once and they all query the database for the same row. After a full cache flush or a cold start, this happens for **every** hot key. Defenses:",
    "- **Request coalescing**: only one caller per key loads from the database; the others wait for its result. In Go, `golang.org/x/sync/singleflight` does exactly this ([pkg.go.dev](https://pkg.go.dev/golang.org/x/sync/singleflight)).\n- **TTL jitter**: add randomness to TTLs so keys written together don't expire together.\n- **Stale-while-revalidate / soft TTL**: serve the slightly stale value while one request refreshes it in the background.\n- **Leases**: the cache hands out a token to one client to fill a missing key and tells the others to retry shortly. Facebook introduced leases in memcache to address both stale sets and thundering herds.\n- **Warm-up**: pre-load hot keys before routing traffic to a new cache node.",
    "### Consistency limits",
    "A cache is a replica without a consensus protocol. Even with delete-on-write there are windows where a reader fills the cache with a value read just before a concurrent write. Systems that can't tolerate any staleness for some data (balances, inventory at checkout) read those from the source of truth and use the cache only for display paths.",
    fence(`// cache-aside with coalescing (sketch)
var g singleflight.Group

func (u *Users) Get(ctx context.Context, id string) (User, error) {
	if v, ok := u.cache.Get(id); ok {
		return v, nil
	}
	v, err, _ := g.Do(id, func() (any, error) { // one DB query per key at a time
		user, err := u.db.GetUser(ctx, id)
		if err == nil {
			u.cache.Set(id, user, ttlWithJitter())
		}
		return user, err
	})
	if err != nil {
		return User{}, err
	}
	return v.(User), nil
}`),
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Cache-aside: Go service, Redis and Postgres',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 70, y: 300 },
            { id: 'cdn', kind: 'cdn', label: 'CDN (static + public GETs)', x: 230, y: 150 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 290, y: 330 },
            { id: 'app', kind: 'go-service', label: 'users service', x: 500, y: 330, replicas: 3, config: { local: 'small in-process LRU, 5s TTL', pattern: 'cache-aside + singleflight' } },
            { id: 'redis', kind: 'redis', label: 'Redis (shared cache)', x: 750, y: 180, replicas: 2, config: { maxmemoryPolicy: 'allkeys-lru', ttl: '10 min ± jitter' } },
            { id: 'db', kind: 'postgres', label: 'Postgres (source of truth)', x: 750, y: 470 },
            { id: 'mon', kind: 'monitoring', label: 'Hit rate, DB QPS, latency', x: 500, y: 530 },
          ],
          edges: [
            { id: 'c-cdn', from: 'client', to: 'cdn', protocol: 'https' },
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-app', from: 'lb', to: 'app', protocol: 'http' },
            { id: 'app-r', from: 'app', to: 'redis', protocol: 'redis' },
            { id: 'app-db', from: 'app', to: 'db', protocol: 'sql' },
            { id: 'app-m', from: 'app', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'hit', name: 'Read: cache hit', steps: [
                { edge: 'c-lb', note: 'GET /users/42' },
                { edge: 'lb-app' },
                { edge: 'app-r', note: 'GET user:42' },
                { edge: 'app-r', reverse: true, note: 'hit: about one network round trip' },
                { edge: 'lb-app', reverse: true },
                { edge: 'c-lb', reverse: true },
              ],
            },
            {
              id: 'miss', name: 'Read: cache miss', steps: [
                { edge: 'c-lb', note: 'GET /users/7' },
                { edge: 'lb-app' },
                { edge: 'app-r', note: 'GET user:7' },
                { edge: 'app-r', reverse: true, note: 'miss' },
                { edge: 'app-db', note: 'SELECT ... WHERE id = 7 (one caller per key via singleflight)' },
                { edge: 'app-db', reverse: true },
                { edge: 'app-r', note: 'SET user:7 EX 600' },
                { edge: 'lb-app', reverse: true },
                { edge: 'c-lb', reverse: true },
              ],
            },
            {
              id: 'write', name: 'Write: update then invalidate', steps: [
                { edge: 'c-lb', note: 'PATCH /users/42' },
                { edge: 'lb-app' },
                { edge: 'app-db', note: 'UPDATE users ... (commit first)' },
                { edge: 'app-db', reverse: true },
                { edge: 'app-r', note: 'DEL user:42 (not SET)' },
                { edge: 'lb-app', reverse: true },
                { edge: 'c-lb', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Three layers of caching: a CDN for public content, a shared Redis for data every replica needs, and optionally a tiny short-TTL in-process LRU for the very hottest keys. Play the three flows. The application owns the logic (that's what makes it cache-aside): Redis never talks to Postgres. Note the write path deletes rather than sets. The monitoring node is not decoration: hit rate and database QPS are the numbers that tell you whether the cache is doing its job.",
    ),
  },
  tradeoffs: md(
    "- **Cache-aside**: the default for read-heavy data with tolerable staleness. Simple and resilient (if Redis is down you can fall back to the database, if it can take the load). Costs: miss latency, stale windows, cold starts.\n- **Write-through**: when reads right after writes must hit fresh cached data. Costs: slower writes, caching unread data, two systems to keep in sync on every write.\n- **Write-behind**: for write-heavy, loss-tolerant data (counters, metrics, view counts). Costs: possible loss of acknowledged writes, complex recovery.\n- **In-process vs distributed**: in-process wins on latency and needs no infrastructure, but each replica caches separately (N× memory, N× misses, inconsistency between replicas). Distributed adds a hop and an operational dependency but is shared and survives deploys. Many systems use both, with a short TTL locally.\n- **TTL length**: long TTLs raise hit rate and staleness; short TTLs lower both. Decide per data type from how stale the business can tolerate, not from one global setting.\n- **When not to cache**: data that's rarely re-read, data that must always be current (authoritative balances), or a database that isn't actually the bottleneck. A cache adds a consistency problem and a dependency; earn it with measurements.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"container/list"
	"fmt"
	"time"
)

// ---- LRU cache with per-entry TTL and an injected clock ----

type entry struct {
	key     string
	val     string
	expires time.Time
}

type LRU struct {
	cap   int
	ttl   time.Duration
	now   func() time.Time
	ll    *list.List               // front = most recently used
	items map[string]*list.Element // key -> node in ll
}

func NewLRU(capacity int, ttl time.Duration, now func() time.Time) *LRU {
	return &LRU{cap: capacity, ttl: ttl, now: now, ll: list.New(), items: map[string]*list.Element{}}
}

func (c *LRU) Get(key string) (string, bool) {
	el, ok := c.items[key]
	if !ok {
		return "", false
	}
	e := el.Value.(*entry)
	if !c.now().Before(e.expires) { // expired: treat as a miss
		c.ll.Remove(el)
		delete(c.items, key)
		return "", false
	}
	c.ll.MoveToFront(el)
	return e.val, true
}

func (c *LRU) Put(key, val string) (evicted string) {
	if el, ok := c.items[key]; ok {
		el.Value = &entry{key, val, c.now().Add(c.ttl)}
		c.ll.MoveToFront(el)
		return ""
	}
	c.items[key] = c.ll.PushFront(&entry{key, val, c.now().Add(c.ttl)})
	if c.ll.Len() > c.cap {
		last := c.ll.Back()
		c.ll.Remove(last)
		evicted = last.Value.(*entry).key
		delete(c.items, evicted)
	}
	return evicted
}

func (c *LRU) Delete(key string) {
	if el, ok := c.items[key]; ok {
		c.ll.Remove(el)
		delete(c.items, key)
	}
}

func (c *LRU) Keys() []string {
	var ks []string
	for el := c.ll.Front(); el != nil; el = el.Next() {
		ks = append(ks, el.Value.(*entry).key)
	}
	return ks
}

// ---- a fake database that counts queries ----

type DB struct {
	rows    map[string]string
	Queries int
}

func (d *DB) Get(id string) string { d.Queries++; return d.rows[id] }
func (d *DB) Set(id, v string)     { d.Queries++; d.rows[id] = v }

// ---- cache-aside: the application talks to both ----

type Users struct {
	db           *DB
	cache        *LRU
	hits, misses int
}

func (u *Users) Get(id string) string {
	if v, ok := u.cache.Get(id); ok {
		u.hits++
		return v
	}
	u.misses++
	v := u.db.Get(id)  // miss: read from the source of truth...
	u.cache.Put(id, v) // ...and populate the cache
	return v
}

func (u *Users) Rename(id, name string) {
	u.db.Set(id, name) // write the database first,
	u.cache.Delete(id) // then invalidate (not update) the cached copy
}

type Clock struct{ t time.Time }

func (c *Clock) Now() time.Time          { return c.t }
func (c *Clock) Advance(d time.Duration) { c.t = c.t.Add(d) }

func main() {
	clock := &Clock{t: time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)}

	lru := NewLRU(2, time.Hour, clock.Now)
	lru.Put("a", "1")
	lru.Put("b", "2")
	lru.Get("a") // a becomes most recently used
	fmt.Println("evicted:", lru.Put("c", "3"), "order:", lru.Keys())

	db := &DB{rows: map[string]string{"u1": "Ada", "u2": "Linus", "u3": "Grace"}}
	users := &Users{db: db, cache: NewLRU(2, time.Minute, clock.Now)}
	for _, id := range []string{"u1", "u2", "u1", "u1", "u3", "u1", "u2", "u1"} {
		users.Get(id)
	}
	fmt.Printf("hits=%d misses=%d db queries=%d hit rate=%.0f%%\\n",
		users.hits, users.misses, db.Queries, 100*float64(users.hits)/float64(users.hits+users.misses))

	users.Rename("u1", "Ada L.")
	fmt.Println("after rename:", users.Get("u1"))
	clock.Advance(61 * time.Second) // past the 60s TTL
	users.Get("u1")
	fmt.Printf("hits=%d misses=%d db queries=%d\\n", users.hits, users.misses, db.Queries)
}`,
    expectedOutput: `evicted: b order: [c a]
hits=4 misses=4 db queries=4 hit rate=50%
after rename: Ada L.
hits=4 misses=6 db queries=7`,
  },
  walkthrough: [
    { lines: [9, 27], text: "The LRU combines a `map` (key → list element) for O(1) lookup with a `container/list` doubly linked list ordered by recency (front = most recent). Each entry stores its expiry; the clock is an injected `func() time.Time`, so tests and this program control time. This program is single-goroutine; a cache shared by HTTP handlers needs a mutex (see Mistakes)." },
    { lines: [29, 42], text: "`Get`: a miss if absent or **expired** (expired entries are removed lazily on access). A hit moves the element to the front in O(1)." },
    { lines: [44, 58], text: "`Put`: update-in-place moves to front; a new key is pushed to the front, and if that exceeds capacity the **back** element (least recently used) is removed from both the list and the map." },
    { lines: [75, 83], text: "A fake database that counts queries, so the effect of the cache is measurable." },
    { lines: [85, 107], text: "**Cache-aside**: `Get` checks the cache, falls back to the DB on a miss and fills the cache. `Rename` writes the database first, then **deletes** the cache key." },
    { lines: [114, 121], text: "LRU order: after `Get(\"a\")`, `b` is least recently used, so inserting `c` evicts `b` and the order is `[c a]`." },
    { lines: [123, 129], text: "A workload of 8 reads over 3 users with room for 2: `u1` stays hot (it's touched often), `u2`/`u3` evict each other. 4 hits, 4 misses: 50% hit rate, and the DB saw 4 queries instead of 8." },
    { lines: [131, 135], text: "After `Rename`, the next read misses and returns the new name (no stale read). Advancing the fake clock past the 60 s TTL makes `u1` expire: another miss and a DB query, even though it was hot. That is the moment a thundering herd happens in production." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'add-cache' } },
    instructions: md(
      "**Simulation: TTL expiry → thundering herd.**",
      "1. Run a read-heavy workload with a cache at a high hit rate and note database load.\n2. Give all hot keys the **same TTL** and let them expire together (or flush the cache). Watch database load spike to the full read rate and latency climb while the cache refills. If the database saturates, the misses take longer, more requests pile up, and the system may not recover on its own.\n3. Repeat with **TTL jitter** and with **request coalescing** (one loader per key). The spike shrinks to roughly one query per hot key.",
      "**Try it in Go:** in the example, wrap `Users.Get` so that 100 goroutines call `Get(\"u1\")` right after the clock advance. Without coalescing the fake DB counts up to 100 queries for one key (and the unsynchronized maps would race: run with `-race` locally). Add a mutex and a per-key \"in flight\" map, or `singleflight.Group`, and the count drops to 1.",
    ),
  },
  production: md(
    "- **Measure first**: hit rate, miss latency, database QPS with and without the cache, memory used and evictions per second. A falling hit rate with rising evictions means the cache is too small or the key space too wide.\n- **Key design**: namespace and version keys (`user:v2:42`) so a schema change can't read old shapes; never build keys from unbounded user input without limits.\n- **TTL on everything** in a shared cache, with jitter. Entries without a TTL are how stale data survives for months.\n- **Plan for the cache being down**: timeouts on cache calls (a slow cache is worse than none), fall back to the database only if it can handle the load, or shed load. Don't let a cache outage become a database outage.\n- **Cold starts**: warm hot keys before shifting traffic; deploy cache nodes gradually.\n- **Size and eviction policy** set deliberately (`maxmemory`, `maxmemory-policy` in Redis); `noeviction` turns a full cache into write errors.\n- **Security and privacy**: per-user data must be keyed by user; never let a shared or CDN cache store responses with personal data (`Cache-Control: private` / `no-store`).",
  ),
  mistakes: [
    {
      title: 'Updating the cache instead of invalidating it',
      wrong: `db.UpdateUser(u)
cache.Set(u.ID, u) // two concurrent writers can leave the older value cached`,
      right: `db.UpdateUser(u)
cache.Delete(u.ID) // next reader loads the committed value`,
      explanation: "With two concurrent updates, the database applies A then B but the cache sets may arrive B then A, leaving A cached indefinitely. Deleting is idempotent and order-insensitive; the next miss reads whatever the database committed last. Also delete **after** the database commit, not before, or a reader can re-cache the old value in between.",
    },
    {
      title: 'A container/list element holding a different type than you assert',
      wrong: `l.PushFront(entry{"a"})
e := l.Front().Value.(*entry)`,
      right: `l.PushFront(&entry{"a"})
e := l.Front().Value.(*entry)`,
      explanation: md(
        "`list.Element.Value` is `any`, so the compiler can't check it. Pushing a value and asserting a pointer panics at run time:",
        fence(`panic: interface conversion: interface {} is main.entry, not *main.entry`, 'text'),
        "Store pointers consistently (so you can also update entries in place), and keep the assertion in one helper.",
      ),
    },
    {
      title: 'An in-process cache shared by goroutines without locking',
      explanation: "HTTP handlers run concurrently. A plain map or `container/list` mutated from several goroutines is a data race; the runtime may abort with `fatal error: concurrent map writes`. Guard the LRU with a `sync.Mutex` (an LRU's `Get` mutates the list, so `RWMutex` read locks don't help), or shard it by key hash for less contention.",
    },
    {
      title: 'No TTL and no invalidation path',
      explanation: "An entry cached forever is a bug waiting for the first update. Every shared-cache entry needs a TTL that bounds staleness, plus explicit invalidation on the write paths you know about.",
    },
  ],
  bestPractices: [
    "Default to cache-aside with delete-on-write and a TTL on every key.",
    "Add jitter to TTLs and coalesce concurrent misses for the same key (singleflight).",
    "Cache what is read often and tolerates staleness; read authoritative data from the source of truth.",
    "Instrument hit rate, evictions and backend QPS, and alert when the hit rate drops.",
    "Treat the cache as optional: timeouts, fallbacks and load shedding for when it's slow, empty or down.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A cache-aside read path, and an update that forgets to invalidate. What is printed?',
      code: `package main

import "fmt"

func main() {
	db := map[string]string{"u1": "Ada"}
	cache := map[string]string{}
	get := func(id string) string {
		if v, ok := cache[id]; ok {
			return v + " (cache)"
		}
		v := db[id]
		cache[id] = v
		return v + " (db)"
	}

	fmt.Println(get("u1"))
	fmt.Println(get("u1"))
	db["u1"] = "Ada L." // updated without invalidating the cache
	fmt.Println(get("u1"))
	delete(cache, "u1") // invalidate
	fmt.Println(get("u1"))
}`,
      answer: `Ada (db)
Ada (cache)
Ada (cache)
Ada L. (db)`,
      explanation: "The first read misses and fills the cache; the second hits. The database update doesn't touch the cache, so the third read serves the **stale** cached value. Only after the key is deleted does a read go back to the database and see the new name.",
    },
    {
      kind: 'mcq',
      prompt: 'A cache in front of the database has a 90% hit rate at 10,000 reads/s. You raise it to 95%. What happens to the read load on the database?',
      options: ['It drops by about 5%', 'It halves, from about 1,000/s to about 500/s', 'It is unchanged; only latency improves', 'It doubles'],
      answer: 1,
      explanation: "The database serves the misses: 10% of 10,000 = 1,000/s before, 5% = 500/s after. Near the top, small hit-rate gains are large relative cuts in backend load.",
    },
    {
      kind: 'mcq',
      prompt: 'Which pattern risks losing writes that were already acknowledged to the client?',
      options: ['Cache-aside', 'Read-through', 'Write-through', 'Write-behind'],
      answer: 3,
      explanation: "Write-behind acknowledges after writing the cache and persists later. If the cache node dies before flushing, those writes are gone.",
    },
    {
      kind: 'findbug',
      prompt: 'This LRU `Put` is supposed to evict the least recently used key when over capacity. Which line is wrong?',
      code: `func (c *LRU) Put(key string, val int) {
	if el, ok := c.items[key]; ok {
		el.Value.(*entry).val = val
		c.ll.MoveToFront(el)
		return
	}
	c.items[key] = c.ll.PushFront(&entry{key, val})
	if c.ll.Len() > c.cap {
		victim := c.ll.Front()
		c.ll.Remove(victim)
		delete(c.items, victim.Value.(*entry).key)
	}
}`,
      bugLines: [9],
      explanation: "New and recently used entries are at the **front**. Removing `Front()` evicts the entry that was just inserted. The least recently used entry is `c.ll.Back()`.",
    },
  ],
  exercises: [
    {
      id: 'b5-cache-lru',
      title: 'LRU cache with container/list',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Get` and `Put` for a fixed-capacity LRU cache:",
        "- `Get(key)` returns the value and `true` if present, and marks the key most recently used.\n- `Put(key, val)` inserts or updates and marks the key most recently used. If the cache now holds more than `cap` keys, evict the **least** recently used one.\n- Both must be O(1): use the map to find list elements and the list to track recency (front = most recent).",
      ),
      starter: `package main

import (
	"container/list"
	"fmt"
)

type entry struct {
	key string
	val int
}

// LRU is a fixed-capacity least-recently-used cache.
type LRU struct {
	cap   int
	ll    *list.List               // front = most recently used
	items map[string]*list.Element // key -> element holding *entry
}

func NewLRU(capacity int) *LRU {
	return &LRU{cap: capacity, ll: list.New(), items: map[string]*list.Element{}}
}

// Get returns the value and true if present, and marks the key as most recently used.
func (c *LRU) Get(key string) (int, bool) {
	// TODO: look up, move to front, return the value.
	return 0, false
}

// Put inserts or updates key (making it most recently used). If the cache
// grows beyond its capacity, it evicts the least recently used key.
func (c *LRU) Put(key string, val int) {
	// TODO: update or insert at the front; evict from the back when over capacity.
}

// Len reports the number of cached keys.
func (c *LRU) Len() int { return c.ll.Len() }

func main() {
	c := NewLRU(2)
	c.Put("a", 1)
	c.Put("b", 2)
	c.Get("a")
	c.Put("c", 3)
	_, okB := c.Get("b")
	fmt.Println(c.Len(), okB)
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

// LRU is a fixed-capacity least-recently-used cache.
type LRU struct {
	cap   int
	ll    *list.List               // front = most recently used
	items map[string]*list.Element // key -> element holding *entry
}

func NewLRU(capacity int) *LRU {
	return &LRU{cap: capacity, ll: list.New(), items: map[string]*list.Element{}}
}

// Get returns the value and true if present, and marks the key as most recently used.
func (c *LRU) Get(key string) (int, bool) {
	el, ok := c.items[key]
	if !ok {
		return 0, false
	}
	c.ll.MoveToFront(el)
	return el.Value.(*entry).val, true
}

// Put inserts or updates key (making it most recently used). If the cache
// grows beyond its capacity, it evicts the least recently used key.
func (c *LRU) Put(key string, val int) {
	if el, ok := c.items[key]; ok {
		el.Value.(*entry).val = val
		c.ll.MoveToFront(el)
		return
	}
	c.items[key] = c.ll.PushFront(&entry{key, val})
	if c.ll.Len() > c.cap {
		last := c.ll.Back()
		c.ll.Remove(last)
		delete(c.items, last.Value.(*entry).key)
	}
}

// Len reports the number of cached keys.
func (c *LRU) Len() int { return c.ll.Len() }

func main() {
	c := NewLRU(2)
	c.Put("a", 1)
	c.Put("b", 2)
	c.Get("a")
	c.Put("c", 3)
	_, okB := c.Get("b")
	fmt.Println(c.Len(), okB)
}`,
      hints: [
        "`Get`: look up `c.items[key]`, call `c.ll.MoveToFront(el)`, return `el.Value.(*entry).val`.",
        "`Put` on an existing key: update the entry's `val` and move it to the front; no size change.",
        "`Put` on a new key: `c.items[key] = c.ll.PushFront(&entry{key, val})`; if `c.ll.Len() > c.cap`, remove `c.ll.Back()` from the list **and** the map.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func mustGet(t *testing.T, c *LRU, key string, want int) {
	t.Helper()
	got, ok := c.Get(key)
	if !ok || got != want {
		t.Fatalf("Get(%q) = %d, %t; want %d, true", key, got, ok, want)
	}
}

func mustMiss(t *testing.T, c *LRU, key string) {
	t.Helper()
	if v, ok := c.Get(key); ok {
		t.Fatalf("Get(%q) = %d, true; want a miss (it should have been evicted)", key, v)
	}
}

func TestPutGet(t *testing.T) {
	c := NewLRU(2)
	c.Put("a", 1)
	c.Put("b", 2)
	mustGet(t, c, "a", 1)
	mustGet(t, c, "b", 2)
	mustMiss(t, c, "zzz")
}

func TestEvictsLeastRecentlyUsed(t *testing.T) {
	c := NewLRU(2)
	c.Put("a", 1)
	c.Put("b", 2)
	c.Get("a")    // a is now more recent than b
	c.Put("c", 3) // evicts b
	mustMiss(t, c, "b")
	mustGet(t, c, "a", 1)
	mustGet(t, c, "c", 3)
	if c.Len() != 2 {
		t.Fatalf("Len = %d, want 2", c.Len())
	}
}

func TestUpdateRefreshesRecency(t *testing.T) {
	c := NewLRU(2)
	c.Put("a", 1)
	c.Put("b", 2)
	c.Put("a", 10) // update: a becomes most recent, no growth
	if c.Len() != 2 {
		t.Fatalf("Len = %d after update, want 2", c.Len())
	}
	c.Put("c", 3) // evicts b, not a
	mustGet(t, c, "a", 10)
	mustMiss(t, c, "b")
}

func TestEvictionOrderOverManyKeys(t *testing.T) {
	c := NewLRU(3)
	for i, k := range []string{"a", "b", "c", "d", "e"} {
		c.Put(k, i)
	}
	mustMiss(t, c, "a")
	mustMiss(t, c, "b")
	mustGet(t, c, "c", 2)
	mustGet(t, c, "d", 3)
	mustGet(t, c, "e", 4)
}` },
      expectedOutputDescription: 'Tests pass for hits, misses, eviction order and recency refresh on update.',
    },
  ],
  realWorld: md(
    "- **Facebook** described running memcache as a demand-filled look-aside cache in front of MySQL: on writes, web servers update the database and then **delete** the cache key, because deletes are idempotent; they added **leases** to fix stale sets and thundering herds ([Scaling Memcache at Facebook, NSDI '13](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)).\n- **AWS** Builders' Library covers local vs external caches, cold-cache problems after deploys or flushes, and **request coalescing** as a defense ([Caching challenges and strategies](https://aws.amazon.com/builders-library/caching-challenges-and-strategies/)).\n- **Redis** documents its eviction policies and that its LRU is approximated by sampling ([Key eviction](https://redis.io/docs/latest/develop/reference/eviction/)).\n- **Microsoft**'s Azure Architecture Center has a vendor-neutral write-up of the [Cache-Aside pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/cache-aside), including when not to use it.",
  ),
  goConnection: {
    lessons: ['l5-caching-strategies', 'l5-in-memory-cache', 'l5-redis', 'l2-maps', 'l2-pointers', 'l4-mutex', 'l3-time-basics', 'l2-type-assertions'],
    note: md(
      "An LRU in Go is a `map[string]*list.Element` plus `container/list`, with type assertions on `Element.Value`. Expiry uses `time.Time` and `time.Duration`, and an **injected clock** (`func() time.Time`) keeps tests deterministic. Concurrency safety comes from a `sync.Mutex` around the whole structure. A Redis-backed cache-aside layer is the same shape with a Redis client instead of the map; `golang.org/x/sync/singleflight` handles miss coalescing. The Go track's L5 caching lessons build the production version.",
    ),
  },
  summary: [
    'Caches exploit skewed access to cut latency and backend load; database load scales with the miss rate.',
    'Cache-aside is the common default: read cache, on miss read DB and fill; on write update DB then delete the key.',
    'Write-through favors fresh reads, write-behind favors fast writes at the risk of loss.',
    'LRU = map + doubly linked list for O(1) operations; TTLs bound staleness.',
    'Expiry and flushes cause thundering herds: use TTL jitter, request coalescing and warm-up.',
  ],
  furtherReading: [
    { title: 'Caching challenges and strategies (AWS Builders\' Library)', url: 'https://aws.amazon.com/builders-library/caching-challenges-and-strategies/', kind: 'blog' },
    { title: 'Scaling Memcache at Facebook (NSDI \'13)', url: 'https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala', kind: 'official' },
    { title: 'Redis: Key eviction', url: 'https://redis.io/docs/latest/develop/reference/eviction/', kind: 'official' },
    { title: 'System Design Primer: Cache', url: 'https://github.com/donnemartin/system-design-primer#cache', kind: 'repo' },
    { title: 'container/list', url: 'https://pkg.go.dev/container/list', kind: 'package' },
  ],
	thinking: {
		model: 'A cache is a bet that a small set of things will be asked for again soon, paid for with a copy that can be wrong. Every caching decision answers two questions: how often will this copy be used, and how wrong is it allowed to be, for how long?',
		questions: [
			'How skewed is access: will a small, hot set of keys absorb most reads?',
			'How stale may this data be: seconds, minutes, or never?',
			'On a write, how does the cached copy get removed or updated, and what if that step fails?',
			'What happens to the database when the cache is empty: after a flush, a deploy, or a popular key expiring?',
			'How much memory does the working set need for a good hit rate?',
		],
		approach: [
			'Measure the read pattern and the cost of a miss before adding a cache.',
			'Choose a pattern: cache-aside by default, write-through when reads must be fresh, write-behind only if losing writes is acceptable.',
			'On writes, update the database and then delete the key, rather than writing the new value into the cache.',
			'Bound staleness with TTLs plus jitter, coalesce concurrent misses for the same key, and plan for a cold start.',
			'Monitor hit rate, eviction rate and backend load, and alert when the hit rate drops.',
		],
		rulesOfThumb: [
			'Database load scales with the miss rate: going from 99 to 98 percent hits doubles the load behind the cache.',
			'Delete on write, do not set; deleting avoids racing writers leaving an old value in the cache.',
			'Every key gets a TTL, even with explicit invalidation, as a safety net.',
			'Do not cache data whose correctness matters more than its speed (balances, permissions) without a clear invalidation story.',
		],
		misconceptions: [
			{ myth: 'A cache makes the system more reliable.', reality: 'It often hides capacity problems: if the cache goes away, the backend may face many times its normal load and fall over.' },
		],
		models: ['read-write-ratio', 'where-is-the-state', 'what-if-it-fails'],
	},
}
