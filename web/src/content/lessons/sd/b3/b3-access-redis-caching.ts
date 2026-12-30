import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-access-redis-caching',
  moduleId: 'b3-m8-data-access',
  title: 'Caching with Redis',
  minutes: 30,
  objectives: [
    'Implement cache-aside in front of PostgreSQL: read path, fill with a TTL, and invalidate on write',
    'Explain why a cache adds a second copy of the data, and bound how stale that copy can get',
    'Reproduce the stale-set race between a slow reader and a writer, and name the fixes',
    'Prevent cache stampedes with request coalescing, locks and jittered or early expiry',
    'Choose keys, TTLs, eviction policy and failure behavior for a Redis cache in production',
  ],
  skills: ['databases', 'scalability', 'performance', 'concurrency'],
  glossary: ['sd-cache-aside', 'sd-read-through', 'sd-write-through', 'sd-write-behind', 'sd-ttl', 'sd-cache-stampede', 'sd-eviction-policy', 'sd-cache-hit-ratio', 'sd-hot-key', 'singleflight'],
  intro: md(
    "A product page reads the same `products` row thousands of times a minute, and the row changes twice a day. Asking PostgreSQL every time spends a connection, a plan, buffer lookups and a network round trip to recompute an answer you already had. A **cache** keeps recent answers in memory, closer to the application, so most reads never reach the database.",
    "Redis is the usual choice: an in-memory key-value server that answers `GET` in well under a millisecond on a local network, shared by every instance of your service. The most common pattern is **cache-aside**: the application checks Redis first, and on a miss reads PostgreSQL and stores the result with an expiry (TTL).",
    "The catch is that a cache is a **second copy** of the data with no transaction linking it to the first. Every caching design is really an answer to three questions: how stale may a read be, what happens when many requests miss at once, and what happens when the cache is gone.",
  ),
  analogy: md(
    "A barista keeps a jug of the house coffee on the counter instead of brewing each cup to order. Most customers get served from the jug instantly (a **hit**); when it runs out, someone brews a fresh pot (a **miss**) and refills it.",
    "Two things go wrong. If the roaster changes the blend, the jug still holds the old one until it is emptied or poured away (**staleness**, fixed by expiry or by pouring it out on change, **invalidation**). And if the jug runs dry at the morning rush, ten baristas should not all start brewing the same pot at once (**stampede**): one brews, the others wait for it.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'caching' } },
    caption: md(
      "A **simulation** of cache-aside in front of a database, with a seeded Zipf-like workload and LRU eviction. Grow the cache and the TTL and watch the hit ratio rise and database load fall; switch invalidation between TTL-only and delete-on-write to see the stale window shrink; expire a hot key under load to see the thundering herd, then turn on request coalescing. Latencies are illustrative constants, not measurements.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concept', props: { concept: 'cache-patterns' } },
      caption: md(
        "Step through cache-aside, read-through, write-through and write-behind message by message. The cache-aside sequence replays the **stale-set race**: a slow reader caches an old value after a writer has already invalidated. This is a conceptual model of the protocol, not of Redis internals.",
      ),
    },
    {
      spec: { kind: 'scale', props: { scenario: 'add-cache' } },
      caption: md(
        "A capacity **simulation**: eight app servers overload a database that can do about 400 queries/s. Turn the cache on and vary the hit rate. Database load becomes writes + (1 − hit rate) × reads, so the median drops sharply while p99 is still set by misses.",
      ),
    },
  ],
  internals: md(
    "### General theory: what a cache changes",
    "With a hit ratio *h*, the database serves `writes + (1 − h) × reads`. Going from 90% to 99% hits cuts database reads **tenfold**, which is why the last few percent of hit ratio matter more than the first. Latency improves for hits only; misses pay the cache round trip *plus* the database, so tail latency improves less than the median.",
    "Caching only helps data that is **read much more often than it changes** and where a slightly old answer is acceptable. Balances, inventory counts at checkout and permission checks often are not; product descriptions, profile pages and rendered fragments usually are.",
    "### The four patterns",
    "- **Cache-aside (lazy loading):** the application reads the cache, on a miss loads from the database and fills the cache; on write it updates the database and then **deletes** the key. Only requested data is cached, and a cache outage degrades to database reads.\n- **Read-through:** the same, but a cache library or proxy performs the load, so the loading code lives in one place.\n- **Write-through:** writes go to the cache and the database together, so the cache is warm and current for keys you write, at the cost of write latency and caching data nobody reads.\n- **Write-behind (write-back):** writes land in the cache and are flushed to the database later. Fast writes, but a cache failure loses acknowledged writes; rarely appropriate in front of a relational source of truth.",
    "### Redis commands for cache-aside (documented behavior)",
    "- `GET key` returns the value or nil.\n- `SET key value EX 300` stores a value with a 300-second expiry in one atomic command (`PX` for milliseconds). Adding `NX` sets only if the key does not exist, the building block for a short-lived lock.\n- `DEL key` removes a key; `UNLINK key` removes it and frees memory in the background, which helps for large values.\n- `EXPIRE` / `TTL` set and inspect an expiry. Redis expires keys **passively** (an expired key is deleted when accessed) and **actively** (a background task samples keys with an expiry), so expired keys never come back but may use memory for a while.\n- When memory reaches `maxmemory`, the `maxmemory-policy` decides what happens. The default is `noeviction`: writes that need memory **fail with an error**. A cache usually wants `allkeys-lru` or `allkeys-lfu`; `volatile-lru`, `volatile-lfu`, `volatile-random` and `volatile-ttl` evict only keys that have an expiry, and `allkeys-random` evicts any key. Redis's LRU and LFU are **approximations** that sample a few keys (`maxmemory-samples`), not exact orderings.",
    "### Why delete instead of update on write",
    "If two writers update the database in order A then B but set the cache in order B then A, the cache keeps A forever (or until the TTL). Deleting is idempotent and order-insensitive: whatever the interleaving, the next read reloads from the source of truth. Delete **after** the database commit; deleting before lets a concurrent reader refill the old value before your commit lands.",
    "### Simplifications in this lesson",
    "The Go example replaces Redis with a map plus an injected clock and replaces PostgreSQL with a map that counts queries. It replays the races step by step instead of relying on timing, so its output is deterministic.",
  ),
  deepDive: md(
    "### The stale-set race, and fixes",
    "Even delete-on-write has a window. Reader R misses and reads v2 from the database; before R writes v2 to Redis, writer W commits v3 and deletes the key (nothing there yet); R then sets v2. The cache now holds v2 while the database holds v3, until the TTL expires. Mitigations, each narrowing the window rather than closing it for free:",
    "- **A TTL on every key.** The bound on staleness when everything else fails. Never cache without one.\n- **Versioned values.** Store a version (an `updated_at` or a counter column) with the value and refuse to overwrite a newer version, for example in a small Lua script that compares before setting.\n- **Leases.** Facebook's memcache paper describes giving a missing reader a lease token; a delete invalidates outstanding leases, so the slow reader's set is rejected. The same token rate-limits refills of hot keys.\n- **Delayed second delete.** Delete on write and again a short time later; cheap and crude.\n- **Change data capture.** Invalidate from the database's change stream (logical decoding) instead of from application code, so every write path invalidates, including ones that bypass your service.",
    "### Stampede protection",
    "When a hot key expires, every in-flight request misses at the same instant and all of them query the database: a **cache stampede** (thundering herd). Options:",
    "- **In-process coalescing** (`golang.org/x/sync/singleflight`): concurrent misses for a key inside one process share a single load. With N app instances the database sees at most N loads, not thousands.\n- **A distributed lock:** `SET lock:product:42 <token> NX PX 5000`; the winner loads and fills, others wait briefly and retry the cache or serve the stale value. Release only if the token still matches.\n- **Jittered TTLs:** `ttl = base ± random(10%)` so keys written together (after a deploy or a cold start) do not all expire together.\n- **Early refresh:** refresh a hot key shortly *before* it expires, either in the background or probabilistically on reads (the \"XFetch\" approach), so it never actually goes missing under load.",
    "### Keys and values",
    fence(`product:42            -> JSON of one product (cache-aside, TTL 10m)
product:42:v7         -> versioned key: bump the version on write, old keys just expire
user:7:permissions    -> short TTL (30s): staleness here is a security question
neg:product:99999     -> "not found" cached briefly, so bad ids cannot hammer the DB`, 'text'),
    "Namespace keys by entity and id, include a schema version in the prefix when the value format changes (`v2:product:42`), cache **negative** results for a short time, and keep values small: one 5 MB value blocks a single-threaded server while it is copied.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Cache-aside with Redis in front of PostgreSQL',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 90, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 260, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Catalog API (Go)', x: 470, y: 300, replicas: 4, config: { cache: 'cache-aside + singleflight', ttl: '10m ± 10%' } },
            { id: 'redis', kind: 'redis', label: 'Redis cache', x: 730, y: 170, replicas: 2, config: { 'maxmemory-policy': 'allkeys-lru', persistence: 'off (pure cache)' } },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL primary', x: 730, y: 430, replicas: 2, config: { role: 'source of truth' } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 470, y: 100 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'redis', protocol: 'redis', label: 'GET / SET EX / DEL' },
            { id: 'e4', from: 'api', to: 'db', protocol: 'sql', label: 'on miss / on write' },
            { id: 'e5', from: 'api', to: 'mon', protocol: 'otlp', async: true, label: 'hit ratio, load latency' },
          ],
          flows: [
            {
              id: 'hit', name: 'GET /products/42 (hit)',
              steps: [
                { edge: 'e1' },
                { edge: 'e2' },
                { edge: 'e3', note: 'GET product:42 returns the cached JSON.' },
                { edge: 'e3', reverse: true, note: 'Sub-millisecond on a local network; PostgreSQL is not touched.' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
            {
              id: 'miss', name: 'GET /products/42 (miss)',
              steps: [
                { edge: 'e1' },
                { edge: 'e2' },
                { edge: 'e3', note: 'GET product:42 returns nil.' },
                { edge: 'e4', note: 'singleflight: only one goroutine per key per instance runs SELECT ... WHERE id = 42.' },
                { edge: 'e4', reverse: true },
                { edge: 'e3', note: 'SET product:42 <json> EX 600 (with jitter).' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
            {
              id: 'write', name: 'PUT /products/42',
              steps: [
                { edge: 'e1' },
                { edge: 'e2' },
                { edge: 'e4', note: 'UPDATE products ... and COMMIT first.' },
                { edge: 'e3', note: 'Then DEL product:42. The next read reloads the new row.' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The application owns the caching logic: Redis and PostgreSQL never talk to each other. PostgreSQL stays the source of truth; Redis can be flushed or lost at any time and the service still answers correctly, only slower. That property is what makes cache-aside the safe default, and it only holds if the database can survive the extra load of a cold cache.",
    ),
  },
  tradeoffs: md(
    "A cache trades **freshness and complexity** for **latency and database load**. Whether that trade is worth it depends on the data.",
    "- **Hit ratio vs staleness.** Longer TTLs raise the hit ratio and widen the stale window. Pick the TTL per data type from how old an answer may be, then invalidate on write where that bound is too loose.\n- **Cache-aside vs write-through.** Cache-aside caches only what is read and survives a cache outage; write-through keeps written keys warm and current but adds a second write to every update and caches data nobody reads. Many systems combine read-through loading with delete-on-write.\n- **Redis vs in-process cache.** A local map (or LRU) in each Go process costs no network hop and cannot go down separately, but each instance has its own copy, so invalidation must reach every instance and memory is multiplied by the instance count. Redis is shared and consistent across instances but adds a network round trip and another system to operate. Two-tier caches (small local TTL in front of Redis) take both costs to get both benefits.\n- **Caching vs fixing the query.** A missing index or an N+1 query is cheaper to fix than to cache: the cache hides the problem until the first cold start, when the slow query returns at full volume.\n- **Caching vs a read replica.** Replicas serve arbitrary SQL with bounded lag and no invalidation code; caches serve precomputed answers much faster but only for keys you designed.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"sync"
	"time"
)

// Cache is a tiny stand-in for Redis: values with an expiry, read against an injected clock.
type Cache struct {
	mu   sync.Mutex
	now  func() time.Time
	data map[string]entry
}

type entry struct {
	val     string
	expires time.Time
}

func (c *Cache) Get(k string) (string, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.data[k]
	if !ok || !c.now().Before(e.expires) {
		return "", false // missing or expired
	}
	return e.val, true
}

func (c *Cache) Set(k, v string, ttl time.Duration) { // like SET k v EX ttl
	c.mu.Lock()
	defer c.mu.Unlock()
	c.data[k] = entry{v, c.now().Add(ttl)}
}

func (c *Cache) Del(k string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.data, k)
}

// DB is the source of truth; it counts the queries that reach it.
type DB struct {
	mu      sync.Mutex
	rows    map[string]string
	queries int
}

func (d *DB) Select(k string) string {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.queries++
	return d.rows[k]
}

func (d *DB) Update(k, v string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.rows[k] = v
}

const ttl = 60 * time.Second

// getUser is cache-aside: try the cache, on a miss read the DB and fill the cache.
func getUser(c *Cache, d *DB, k string) (string, string) {
	if v, ok := c.Get(k); ok {
		return v, "hit"
	}
	v := d.Select(k)
	c.Set(k, v, ttl)
	return v, "miss"
}

// updateUser writes the DB first, then deletes the cache entry.
func updateUser(c *Cache, d *DB, k, v string) {
	d.Update(k, v)
	c.Del(k)
}

func main() {
	clock := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	c := &Cache{now: func() time.Time { return clock }, data: map[string]entry{}}
	d := &DB{rows: map[string]string{"user:7": "Ann"}}

	show := func(step string) {
		v, how := getUser(c, d, "user:7")
		fmt.Printf("%-22s %-4s %-5s dbQueries=%d\\n", step, how, v, d.queries)
	}
	show("first read")
	show("second read")
	clock = clock.Add(61 * time.Second)
	show("after TTL (61s)")
	updateUser(c, d, "user:7", "Anna")
	show("after update+DEL")

	// The stale-set race, replayed step by step.
	c.Del("user:7")
	old := d.Select("user:7")           // slow reader misses and reads "Anna"...
	updateUser(c, d, "user:7", "Annie") // ...a writer commits and DELs (nothing cached yet)...
	c.Set("user:7", old, ttl)           // ...then the slow reader caches the old value
	v, _ := c.Get("user:7")
	fmt.Printf("race: cache=%s db=%s\\n", v, d.rows["user:7"])

	// Stampede: 50 requests miss the same cold key at the same moment.
	for _, coalesce := range []bool{false, true} {
		c.Del("user:7")
		d.queries = 0
		var g group
		var missed, done sync.WaitGroup
		missed.Add(50)
		for range 50 {
			done.Go(func() {
				_, hit := c.Get("user:7")
				missed.Done()
				missed.Wait() // everyone has checked the cache before anyone loads
				if hit {
					return
				}
				load := func() string {
					if coalesce { // a slow query: the other 49 pile up behind it
						for g.waiting() < 49 {
							runtime.Gosched()
						}
					}
					v := d.Select("user:7")
					c.Set("user:7", v, ttl)
					return v
				}
				if coalesce {
					g.Do("user:7", load)
				} else {
					load()
				}
			})
		}
		done.Wait()
		fmt.Printf("stampede coalesce=%-5v dbQueries=%d\\n", coalesce, d.queries)
	}
}

// group coalesces concurrent loads of the same key (the idea behind x/sync/singleflight).
type group struct {
	mu      sync.Mutex
	calls   map[string]*call
	waiters int // duplicates currently waiting (for the demo only)
}

func (g *group) waiting() int {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.waiters
}

type call struct {
	wg  sync.WaitGroup
	val string
}

func (g *group) Do(key string, fn func() string) string {
	g.mu.Lock()
	if g.calls == nil {
		g.calls = map[string]*call{}
	}
	if c, ok := g.calls[key]; ok {
		g.waiters++
		g.mu.Unlock()
		c.wg.Wait() // someone is already loading: wait for their result
		return c.val
	}
	c := &call{}
	c.wg.Add(1)
	g.calls[key] = c
	g.mu.Unlock()

	c.val = fn()
	c.wg.Done()

	g.mu.Lock()
	delete(g.calls, key)
	g.mu.Unlock()
	return c.val
}`,
    expectedOutput: `first read             miss Ann   dbQueries=1
second read            hit  Ann   dbQueries=1
after TTL (61s)        miss Ann   dbQueries=2
after update+DEL       miss Anna  dbQueries=3
race: cache=Anna db=Annie
stampede coalesce=false dbQueries=50
stampede coalesce=true  dbQueries=1`,
  },
  walkthrough: [
    { lines: [10, 42], text: "`Cache` stands in for Redis: each entry has an expiry, and `Get` treats an entry as missing once the injected clock reaches it, like Redis's expiry. `Set` with a TTL mirrors `SET key value EX seconds`; `Del` mirrors `DEL`." },
    { lines: [44, 62], text: "`DB` is the source of truth. It counts `Select` calls: the number we want caching to reduce." },
    { lines: [64, 80], text: "The two halves of cache-aside. Reads try the cache, and on a miss query the database and fill the cache with a TTL. Writes commit to the database **first**, then delete the key." },
    { lines: [82, 96], text: "A miss, a hit, an expiry after 61 simulated seconds (another miss), and a read after an update: the deletion forces a reload, so the new name appears immediately. The clock is a variable, so the output never depends on real time." },
    { lines: [98, 104], text: "The stale-set race, replayed in order instead of by timing: a slow reader loads `Anna`, a writer commits `Annie` and deletes a key that is not there yet, then the reader caches `Anna`. The cache is wrong until the TTL expires." },
    { lines: [106, 141], text: "A stampede. 50 goroutines all check the cache, and a barrier (`missed.Wait()`) makes them all miss before anyone loads, which is what happens when a hot key expires under load. Without coalescing all 50 query the database; with it, one loads (the loader waits until the other 49 have queued, to model a slow query) and the rest share its result." },
    { lines: [143, 184], text: "`group.Do` is the core of `singleflight`: the first caller for a key registers a `call` and runs the load; later callers find it in the map and wait on its `WaitGroup`. After the load the key is removed, so the next miss loads again. The `waiters` counter exists only so the demo can be deterministic." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'caching' } },
    instructions: md(
      "Break the cache three ways in the lab (a simulation).",
      "1. **Staleness.** Use TTL-only invalidation and update a key that is cached. **Expect:** reads keep returning the old value until the TTL passes. Switch to delete-on-write. **Expect:** the stale window shrinks to almost nothing, but not to zero: look for the slow-reader race.\n2. **Stampede.** Let a hot key expire under load without coalescing. **Expect:** a spike of identical database queries at the same tick. Turn on coalescing. **Expect:** one query, every waiting request served from its result.\n3. **Too small.** Shrink the cache below the hot set. **Expect:** LRU evicts keys that will be needed again soon, the hit ratio collapses and database load approaches the no-cache case.",
      "Then predict the real-world version: if the Redis node restarts at peak (empty cache), what does PostgreSQL see in the first minute, and is it sized for that? If not, you need coalescing, a warm-up, or load shedding before you need a bigger Redis.",
    ),
  },
  production: md(
    "- **Measure.** Track hit ratio per key prefix, load latency on misses, Redis `used_memory`, `evicted_keys` and `expired_keys` (from `INFO`), and database QPS. A falling hit ratio with rising evictions means the cache is too small for the working set.\n- **Set `maxmemory` and a policy.** The default `noeviction` makes writes fail when memory is full, which turns a full cache into errors. A pure cache normally runs `allkeys-lru` or `allkeys-lfu`.\n- **Time out and fail open.** Give Redis calls a short timeout (a few milliseconds over the expected latency, via `context`). If Redis is slow or down, read from the database, but protect it with coalescing, a concurrency limit or a circuit breaker so a cache outage does not become a database outage.\n- **Plan for a cold cache.** Deploys that change key formats, a Redis failover, or a flush all empty the cache at once. Roll out key-format changes gradually and know how much load PostgreSQL can absorb uncached.\n- **Hot keys.** One extremely popular key lands on one Redis node (one hash slot in Redis Cluster). Mitigate with an in-process cache in front for that key, or by replicating it under several keys and picking one at random.\n- **Security.** Redis holds copies of your data: require authentication (ACLs), use TLS across untrusted networks, never expose it to the internet, and do not cache data the reader's permissions would not allow (include the tenant or user in the key, or do not cache it).\n- **Persistence and replication** of a pure cache are optional: losing it costs latency, not correctness. If you rely on cached data surviving restarts, it is no longer only a cache (see the next lesson).",
  ),
  mistakes: [
    {
      title: 'Invalidating before the database commit',
      wrong: `rdb.Del(ctx, key)
_, err := tx.ExecContext(ctx, "UPDATE products SET price = $1 WHERE id = $2", price, id)
// ... tx.Commit()`,
      right: `_, err := tx.ExecContext(ctx, "UPDATE products SET price = $1 WHERE id = $2", price, id)
if err != nil { return err }
if err := tx.Commit(); err != nil { return err }
rdb.Del(ctx, key) // after the commit is durable and visible`,
      explanation: "Between the delete and the commit, any reader misses, reads the **old** committed row from PostgreSQL and puts it back in Redis, where it stays until the TTL. Delete after commit. If the delete itself fails, the TTL is the backstop, which is one more reason every key needs one.",
    },
    {
      title: 'Caching without a TTL',
      wrong: `rdb.Set(ctx, "product:42", data, 0) // 0 = no expiry`,
      right: `ttl := 10*time.Minute + time.Duration(rand.Int64N(int64(time.Minute))) // jitter
rdb.Set(ctx, "product:42", data, ttl)`,
      explanation: "Without an expiry, any missed invalidation (a crash between commit and delete, a script that updates the table directly, the stale-set race) leaves the wrong value in the cache **forever**. With `volatile-*` eviction policies, keys without a TTL are never evicted either, so memory fills up. Always set a TTL, and add jitter so keys written together do not expire together.",
    },
    {
      title: 'Treating a cache miss on error as "not found"',
      wrong: `val, err := rdb.Get(ctx, key).Result()
if err != nil {
	return nil, ErrNotFound
}`,
      right: `val, err := rdb.Get(ctx, key).Result()
switch {
case errors.Is(err, redis.Nil):
	return loadFromDB(ctx, id) // a real miss
case err != nil:
	log.Warn("cache unavailable", "err", err)
	return loadFromDB(ctx, id) // fail open, with a limit on concurrent loads
}`,
      explanation: "With go-redis a missing key is the sentinel error `redis.Nil`; timeouts and connection errors are other errors. Mapping every error to \"not found\" turns a Redis blip into 404s for existing data. Distinguish a miss from a failure, and decide deliberately whether a failure falls back to the database.",
    },
    {
      title: 'Letting every request reload a hot key',
      explanation: "A popular key with a fixed TTL expires at a predictable instant, and every request in flight at that instant queries the database. At high traffic this can be thousands of identical queries in a few milliseconds, enough to exhaust the connection pool and slow everything else. Coalesce loads (singleflight per process, or a short `SET NX PX` lock across processes) and refresh hot keys before they expire.",
    },
  ],
  bestPractices: [
    "Make PostgreSQL the source of truth and treat Redis as disposable: the service must be correct, if slower, with an empty cache.",
    "Write to the database, commit, then `DEL` the key; give every key a TTL with jitter as the bound on staleness.",
    "Coalesce concurrent misses per key, and protect the database when the cache is down instead of failing open without limits.",
    "Run a pure cache with `maxmemory` set and `allkeys-lru` or `allkeys-lfu`, and watch hit ratio, evictions and miss latency.",
    "Do not cache data whose staleness is a correctness or security problem (balances, stock at checkout, permissions) without a very short TTL or explicit invalidation.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "A service handles 2,000 reads/s and 100 writes/s; every write goes to the database. What load reaches PostgreSQL at each cache hit ratio?",
      code: `package main

import "fmt"

func main() {
	reads, writes := 2000.0, 100.0 // requests per second
	for _, hit := range []float64{0.80, 0.95, 0.99} {
		dbQPS := reads*(1-hit) + writes
		fmt.Printf("hit=%.2f db=%.0f qps\\n", hit, dbQPS)
	}
}`,
      answer: `hit=0.80 db=500 qps
hit=0.95 db=200 qps
hit=0.99 db=120 qps`,
      explanation: "Database load is `writes + (1 − h) × reads`. Going from 80% to 99% hits cuts database reads twentyfold (400 to 20/s). At high hit ratios, writes dominate what remains, which a read cache cannot reduce.",
    },
    {
      kind: 'mcq',
      prompt: "A write handler runs `UPDATE` and `COMMIT`, then **sets** the new value in Redis instead of deleting the key. Two requests update the same product almost simultaneously. What can go wrong?",
      options: [
        "Nothing: setting is always safer than deleting",
        "The cache can end up holding the older of the two values if the SETs arrive in the opposite order to the commits",
        "Redis rejects the second SET because the key already exists",
        "PostgreSQL deadlocks on the second UPDATE",
      ],
      answer: 1,
      explanation: "The commits are ordered by the database, but the two cache writes travel separately and can be reordered (scheduling, network). The later SET wins in Redis, even if it carries the older value, and it stays until the TTL. `DEL` is order-insensitive: the next read always reloads the committed row.",
    },
    {
      kind: 'mcq',
      prompt: "Your Redis cache has `maxmemory` set but you never changed `maxmemory-policy`. Memory fills up. What happens?",
      options: [
        "Redis evicts the least recently used keys",
        "Redis evicts keys with the shortest TTL",
        "Commands that need more memory (such as SET) return an error, because the default policy is noeviction",
        "Redis writes the oldest keys to disk",
      ],
      answer: 2,
      explanation: "The default `maxmemory-policy` is `noeviction`: reads still work, but writes that would use more memory fail with an OOM error. For a cache, set `allkeys-lru` or `allkeys-lfu` explicitly.",
    },
    {
      kind: 'findbug',
      prompt: "This cache-aside read stampedes the database whenever a popular product expires. Which line should change to fix that?",
      code: `func (s *Service) Product(ctx context.Context, id int64) (Product, error) {
	key := fmt.Sprintf("product:%d", id)
	if p, ok := s.cache.Get(ctx, key); ok {
		return p, nil
	}
	p, err := s.repo.ProductByID(ctx, id)
	if err != nil {
		return Product{}, err
	}
	s.cache.Set(ctx, key, p, 10*time.Minute)
	return p, nil
}`,
      bugLines: [6],
      explanation: "Every concurrent miss calls the repository directly. Wrap the load in request coalescing, for example `s.group.Do(key, func() (any, error) { ... load and Set ... })` with `singleflight.Group`, so one goroutine per key loads and the others share its result. Adding jitter to the TTL on line 10 also helps keys not expire together, but it does not stop a herd on one hot key.",
    },
  ],
  exercises: [
    {
      id: 'b3-cache-aside-ttl',
      title: 'Cache-aside with TTL and invalidation',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Get` and `Invalidate` on `CacheAside`, the read path and write hook of cache-aside, with time taken from the injected `Now` clock.",
        "- A cached entry is a hit while `Now()` is **before** its expiry; at exactly `load time + TTL` it has expired.\n- On a miss call `Load`. If it returns an error, return the error and **do not cache** anything.\n- On success store the value with expiry `Now() + TTL` and return it.\n- `Invalidate(key)` removes the entry so the next `Get` reloads (it must not panic for unknown keys or a nil map).",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"time"
)

// CacheAside caches the results of Load for TTL, measured with the injected Now clock.
type CacheAside struct {
	Now     func() time.Time
	TTL     time.Duration
	Load    func(key string) (string, error) // the database query
	entries map[string]item
}

type item struct {
	val     string
	expires time.Time
}

// Get returns the cached value if it has not expired (Now() is before its expiry).
// Otherwise it calls Load; on success it caches the value until Now()+TTL and returns it.
// Errors are returned and never cached.
func (c *CacheAside) Get(key string) (string, error) {
	// TODO: return the cached value if present and Now() is before its expiry.
	// On a miss: call Load; if it fails return the error (do not cache it);
	// otherwise store the value with expiry Now()+TTL (create the map if nil).
	return c.Load(key)
}

// Invalidate removes key so the next Get reloads it (call it after a database write).
func (c *CacheAside) Invalidate(key string) {
	// TODO
}

func main() {
	now := time.Unix(0, 0)
	loads := 0
	c := &CacheAside{
		Now: func() time.Time { return now },
		TTL: 30 * time.Second,
		Load: func(key string) (string, error) {
			loads++
			if key == "missing" {
				return "", errors.New("not found")
			}
			return "value-of-" + key, nil
		},
	}
	fmt.Println(c.Get("a"))
	fmt.Println(c.Get("a"))
	now = now.Add(30 * time.Second)
	fmt.Println(c.Get("a"))
	fmt.Println(c.Get("missing"))
	fmt.Println("loads:", loads)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"time"
)

// CacheAside caches the results of Load for TTL, measured with the injected Now clock.
type CacheAside struct {
	Now     func() time.Time
	TTL     time.Duration
	Load    func(key string) (string, error) // the database query
	entries map[string]item
}

type item struct {
	val     string
	expires time.Time
}

// Get returns the cached value if it has not expired (Now() is before its expiry).
// Otherwise it calls Load; on success it caches the value until Now()+TTL and returns it.
// Errors are returned and never cached.
func (c *CacheAside) Get(key string) (string, error) {
	if e, ok := c.entries[key]; ok && c.Now().Before(e.expires) {
		return e.val, nil
	}
	v, err := c.Load(key)
	if err != nil {
		return "", err
	}
	if c.entries == nil {
		c.entries = map[string]item{}
	}
	c.entries[key] = item{v, c.Now().Add(c.TTL)}
	return v, nil
}

// Invalidate removes key so the next Get reloads it (call it after a database write).
func (c *CacheAside) Invalidate(key string) {
	delete(c.entries, key)
}

func main() {
	now := time.Unix(0, 0)
	loads := 0
	c := &CacheAside{
		Now: func() time.Time { return now },
		TTL: 30 * time.Second,
		Load: func(key string) (string, error) {
			loads++
			if key == "missing" {
				return "", errors.New("not found")
			}
			return "value-of-" + key, nil
		},
	}
	fmt.Println(c.Get("a"))
	fmt.Println(c.Get("a"))
	now = now.Add(30 * time.Second)
	fmt.Println(c.Get("a"))
	fmt.Println(c.Get("missing"))
	fmt.Println("loads:", loads)
}`,
      hints: [
        "Look the key up first: `if e, ok := c.entries[key]; ok && c.Now().Before(e.expires) { return e.val, nil }`.",
        "Call `c.Load(key)`; return early on error without touching the map.",
        "Create the map lazily (`if c.entries == nil`), store `item{v, c.Now().Add(c.TTL)}`. `delete` on a nil map is a no-op, so `Invalidate` is one line.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
	"time"
)

func TestCacheAside(t *testing.T) {
	now := time.Unix(1000, 0)
	loads := map[string]int{}
	db := map[string]string{"a": "1", "b": "2"}
	c := &CacheAside{
		Now: func() time.Time { return now },
		TTL: 10 * time.Second,
		Load: func(key string) (string, error) {
			loads[key]++
			v, ok := db[key]
			if !ok {
				return "", errors.New("not found")
			}
			return v, nil
		},
	}
	get := func(key, want string) {
		t.Helper()
		got, err := c.Get(key)
		if err != nil || got != want {
			t.Fatalf("Get(%q) = %q, %v; want %q, nil", key, got, err, want)
		}
	}
	get("a", "1")
	get("a", "1")
	get("b", "2")
	if loads["a"] != 1 || loads["b"] != 1 {
		t.Fatalf("loads = %v; want one load per key (the second Get of a must be a cache hit)", loads)
	}
	now = now.Add(9 * time.Second)
	get("a", "1")
	if loads["a"] != 1 {
		t.Fatalf("a was reloaded after 9s; TTL is 10s")
	}
	now = now.Add(1 * time.Second) // exactly TTL after the load: expired
	db["a"] = "1-new"
	get("a", "1-new")
	if loads["a"] != 2 {
		t.Fatalf("loads[a] = %d after the TTL passed; want 2", loads["a"])
	}
	// write to the database, then invalidate: next read sees the new value
	db["a"] = "1-newer"
	get("a", "1-new") // still cached: stale until invalidated or expired
	c.Invalidate("a")
	get("a", "1-newer")
	if loads["a"] != 3 {
		t.Fatalf("loads[a] = %d after Invalidate; want 3", loads["a"])
	}
	// errors are returned and not cached
	for i := 0; i < 2; i++ {
		if _, err := c.Get("zzz"); err == nil {
			t.Fatalf("Get(zzz) returned nil error; want the Load error")
		}
	}
	if loads["zzz"] != 2 {
		t.Fatalf("loads[zzz] = %d; errors must not be cached (want 2)", loads["zzz"])
	}
	c.Invalidate("never-cached") // must not panic
}` },
      expectedOutputDescription: "`TestCacheAside` passes: hits within the TTL, reload at expiry and after `Invalidate`, and errors never cached.",
    },
    {
      id: 'b3-cache-singleflight',
      title: 'Request coalescing (singleflight)',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Group.Do(key, fn)`: while a call for `key` is in flight, other callers for the same key must **wait** and receive the same `(val, err)` with `shared == true`; only the first caller runs `fn` (and gets `shared == false`). Different keys run independently. When `fn` returns, forget the key, so a later `Do` runs `fn` again (this is coalescing, not caching).",
        "The tests use `testing/synctest` to start 10 callers, wait until all of them are blocked, then release the slow `fn`. So waiters must block on a **channel** (or `sync.WaitGroup`), never by holding the mutex while `fn` runs.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

// Group coalesces concurrent calls for the same key: while one call for a key
// is in flight, other callers for that key wait and receive its result.
type Group struct {
	mu    sync.Mutex
	calls map[string]*call
}

type call struct {
	done chan struct{}
	val  string
	err  error
}

// Do runs fn once per key at a time. Callers that arrive while fn is running
// for the same key wait for it and get the same (val, err) with shared = true.
// Once fn returns, the key is forgotten: a later Do runs fn again.
func (g *Group) Do(key string, fn func() (string, error)) (val string, err error, shared bool) {
	// TODO: if a call for key is in flight, wait for it and return its result with shared = true.
	// Otherwise register a new call, run fn, publish the result, forget the key, wake the waiters.
	val, err = fn()
	return val, err, false
}

func main() {
	var g Group
	v, err, shared := g.Do("user:7", func() (string, error) { return "Ann", nil })
	fmt.Println(v, err, shared)
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

// Group coalesces concurrent calls for the same key: while one call for a key
// is in flight, other callers for that key wait and receive its result.
type Group struct {
	mu    sync.Mutex
	calls map[string]*call
}

type call struct {
	done chan struct{}
	val  string
	err  error
}

// Do runs fn once per key at a time. Callers that arrive while fn is running
// for the same key wait for it and get the same (val, err) with shared = true.
// Once fn returns, the key is forgotten: a later Do runs fn again.
func (g *Group) Do(key string, fn func() (string, error)) (val string, err error, shared bool) {
	g.mu.Lock()
	if g.calls == nil {
		g.calls = map[string]*call{}
	}
	if c, ok := g.calls[key]; ok {
		g.mu.Unlock()
		<-c.done
		return c.val, c.err, true
	}
	c := &call{done: make(chan struct{})}
	g.calls[key] = c
	g.mu.Unlock()

	c.val, c.err = fn()

	g.mu.Lock()
	delete(g.calls, key)
	g.mu.Unlock()
	close(c.done)
	return c.val, c.err, false
}

func main() {
	var g Group
	v, err, shared := g.Do("user:7", func() (string, error) { return "Ann", nil })
	fmt.Println(v, err, shared)
}`,
      hints: [
        "Under `g.mu`, look up `g.calls[key]`. If found, unlock, wait on `<-c.done`, and return `c.val, c.err, true`.",
        "Otherwise create `&call{done: make(chan struct{})}`, store it, unlock, and run `fn` without holding the lock.",
        "After `fn`: store the result in the call, lock, `delete(g.calls, key)`, unlock, then `close(c.done)` to wake every waiter at once.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
)

func TestCoalesces(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var g Group
		var calls atomic.Int32
		release := make(chan struct{})
		fn := func() (string, error) {
			calls.Add(1)
			<-release // a slow database query
			return "Ann", nil
		}
		var wg sync.WaitGroup
		var mu sync.Mutex
		vals, sharedCount := []string{}, 0
		for range 10 {
			wg.Go(func() {
				v, err, shared := g.Do("user:7", fn)
				if err != nil {
					t.Errorf("unexpected error %v", err)
				}
				mu.Lock()
				vals = append(vals, v)
				if shared {
					sharedCount++
				}
				mu.Unlock()
			})
		}
		synctest.Wait() // all 10 callers are blocked: one in fn, nine waiting
		close(release)
		wg.Wait()
		if n := calls.Load(); n != 1 {
			t.Fatalf("fn ran %d times for 10 concurrent callers; want 1", n)
		}
		for _, v := range vals {
			if v != "Ann" {
				t.Fatalf("a caller got %q; want every caller to get \\"Ann\\"", v)
			}
		}
		if sharedCount != 9 {
			t.Fatalf("%d callers reported shared=true; want 9", sharedCount)
		}
	})
}

func TestDifferentKeysAndErrors(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var g Group
		var calls atomic.Int32
		release := make(chan struct{})
		boom := errors.New("db down")
		var wg sync.WaitGroup
		errs := make([]error, 4)
		for i := range 4 {
			key := []string{"a", "b"}[i%2]
			wg.Go(func() {
				_, errs[i], _ = g.Do(key, func() (string, error) {
					calls.Add(1)
					<-release
					return "", boom
				})
			})
		}
		synctest.Wait()
		close(release)
		wg.Wait()
		if n := calls.Load(); n != 2 {
			t.Fatalf("fn ran %d times for keys a, a, b, b; want 2 (one per key)", n)
		}
		for i, err := range errs {
			if !errors.Is(err, boom) {
				t.Fatalf("caller %d got err %v; want the shared error", i, err)
			}
		}
	})
}

func TestForgetsAfterReturn(t *testing.T) {
	var g Group
	n := 0
	for range 3 {
		g.Do("k", func() (string, error) { n++; return "v", nil })
	}
	if n != 3 {
		t.Fatalf("sequential calls ran fn %d times; want 3 (results are not cached after fn returns)", n)
	}
}` },
      expectedOutputDescription: "All three tests pass: one `fn` call for 10 concurrent callers, one per key, shared errors, and no caching after return.",
    },
  ],
  realWorld: md(
    "- **Facebook's memcache** deployment ([Scaling Memcache at Facebook, NSDI 2013](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)) uses demand-filled look-aside caching with delete-on-write, and introduces **leases** to fix both the stale-set race and thundering herds on hot keys; invalidations are broadcast to the cache clusters by daemons (mcsqueal) that tail the database's commit log, so every committed write invalidates even if the code that made it forgot to.\n- **AWS** describes cache-aside (lazy loading), write-through and TTL choices for Redis-compatible caches in its whitepaper [Database Caching Strategies Using Redis](https://docs.aws.amazon.com/whitepapers/latest/database-caching-strategies-using-redis/welcome.html).\n- **Go's `singleflight`** package ([golang.org/x/sync/singleflight](https://pkg.go.dev/golang.org/x/sync/singleflight)) is the standard in-process coalescing primitive in Go: it collapses duplicate concurrent loads for one key into a single call.\n- Redis also offers **client-side caching** ([server-assisted tracking](https://redis.io/docs/latest/develop/reference/client-side-caching/)): clients keep a local copy and Redis sends invalidation messages when tracked keys change, a two-tier cache with server-driven invalidation.",
  ),
  goConnection: {
    lessons: ['l5-caching-strategies', 'l5-redis', 'l5-in-memory-cache', 'l4-mutex', 'l4-waitgroup-go', 'l4-synctest', 'l3-context-basics'],
    note: md(
      "The Go pieces are a map guarded by a mutex (`l4-mutex`), goroutines that wait on a channel or `WaitGroup` (`l4-waitgroup-go`), and an injected clock so expiry is testable (`l4-synctest` shows how `testing/synctest` makes such concurrent code deterministic in tests).",
      "In a service you use go-redis (`l5-redis`): `rdb.Get(ctx, key)` returns `redis.Nil` on a miss, `rdb.Set(ctx, key, val, ttl)` sets with an expiry, and every call takes a `context` so a slow Redis is bounded by a timeout (`l3-context-basics`). Wrap it in a small `Cache` interface owned by your service so handlers do not know whether the cache is Redis, an in-process LRU (`l5-in-memory-cache`) or both.",
    ),
  },
  summary: [
    "Cache-aside: read the cache, on a miss load from the database and set with a TTL; on write commit, then delete the key.",
    "Database load is writes + (1 − hit ratio) × reads, so the last few percent of hit ratio matter most.",
    "Delete instead of update on write, and keep a TTL on every key: it bounds the stale-set race and missed invalidations.",
    "Coalesce concurrent misses (singleflight, a short SET NX PX lock) and jitter TTLs to prevent stampedes.",
    "Redis's default maxmemory-policy is noeviction; a cache wants allkeys-lru or allkeys-lfu, and the service must survive an empty or unavailable cache.",
  ],
  furtherReading: [
    { title: 'Redis: SET command (EX, PX, NX options)', url: 'https://redis.io/docs/latest/commands/set/', kind: 'official' },
    { title: 'Redis: Key eviction (maxmemory-policy)', url: 'https://redis.io/docs/latest/develop/reference/eviction/', kind: 'official' },
    { title: 'Redis: EXPIRE and how keys expire', url: 'https://redis.io/docs/latest/commands/expire/', kind: 'official' },
    { title: 'Redis: Client-side caching', url: 'https://redis.io/docs/latest/develop/reference/client-side-caching/', kind: 'official' },
    { title: 'golang.org/x/sync/singleflight', url: 'https://pkg.go.dev/golang.org/x/sync/singleflight', kind: 'package' },
    { title: 'Scaling Memcache at Facebook (NSDI 2013)', url: 'https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala', kind: 'blog', note: 'Leases, look-aside caching and invalidation at scale' },
    { title: 'AWS whitepaper: Database Caching Strategies Using Redis', url: 'https://docs.aws.amazon.com/whitepapers/latest/database-caching-strategies-using-redis/welcome.html', kind: 'official' },
  ],
  thinking: {
    model: 'A cache is a second copy of the truth that is allowed to be wrong for a while. Every cache design answers three questions: how wrong, for how long, and what happens to the database when the copy disappears.',
    questions: [
      'How stale may this value be, and what bounds the staleness (TTL, invalidation, both)?',
      'What is the hit ratio, and what database load results from the misses?',
      'On a write, do I invalidate after commit, and what if a slow reader writes an old value back?',
      'What happens when a hot key expires and a thousand requests miss at once?',
      'If Redis is empty or unreachable, does the service degrade or fall over?',
    ],
    approach: [
      'Decide what to cache from measured hot reads, and write down the tolerated staleness per key type.',
      'Implement cache-aside: read, on miss load and set with a TTL, on write commit and then delete the key.',
      'Add stampede protection: coalesce misses in-process (singleflight), use a short lock across instances, and jitter TTLs.',
      'Set eviction (`allkeys-lru` or `allkeys-lfu`) and memory limits, and treat cache errors as misses with timeouts.',
      'Load-test with a cold cache to confirm the database survives a full flush.',
    ],
    rulesOfThumb: [
      'Every key gets a TTL; it is the safety net for every missed invalidation and race.',
      'Delete on write rather than update; the next read fills the correct value.',
      'Moving the hit ratio from 95% to 99% cuts database reads by five times; the last few percent matter most.',
      'A cache error is not a "not found"; never cache an absence caused by a failure.',
    ],
    misconceptions: [
      { myth: 'Deleting the key after every write keeps the cache consistent.', reality: 'A reader that loaded the old value before the write can still set it after the delete; the TTL is what bounds that window.' },
    ],
    models: ['where-is-the-state', 'read-write-ratio', 'what-if-it-fails'],
  },
}
