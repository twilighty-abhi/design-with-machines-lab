/**
 * Cheatsheet for the Scaling part: scaling up and out, load balancing, stateless services,
 * caching, content delivery and edge compute. One section per story, then numbers and symptoms.
 */
import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'scaling',
  title: 'Scaling',
  blurb: 'From one machine to many: when to buy bigger and when to add more, how traffic is spread, why servers must forget, and how caches and CDNs keep the hot answers close.',
  sections: [
    {
      title: 'Vertical vs Horizontal',
      story: 'scale-up-out',
      cards: [
        {
          title: 'Up or out: which one, when',
          blocks: [
            {
              kind: 'table',
              head: ['Question', 'Scale up (bigger box)', 'Scale out (more boxes)'],
              rows: [
                ['Code changes needed?', 'None', 'The service must be stateless'],
                ['Ceiling', 'The largest machine you can rent', 'Far higher; limited by shared parts (DB, locks)'],
                ['Failure', 'One box down = everything down', 'One box down = a slice of capacity lost'],
                ['Cost curve', 'Price climbs faster than size near the top', 'Roughly linear, plus a load balancer'],
                ['Deploys', 'Restart = downtime', 'Roll one instance at a time'],
                ['Best for', 'Databases, early products, quick relief', 'Stateless app tiers, unpredictable traffic'],
              ],
            },
            { kind: 'tip', text: 'Ask first: **what is actually full?** CPU, memory, connections, disk or a lock. Scaling the wrong resource buys nothing.' },
          ],
          see: [{ story: 'scale-up-out', step: 2 }, { story: 'scale-up-out', step: 5 }, { story: 'scale-up-out', step: 10 }],
          lessons: ['b5-strat-vertical-horizontal', 'b5-perf-bottlenecks'],
        },
        {
          title: 'Why bigger stops paying off',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Serial parts:** a single-threaded loop, one hot mutex or one database connection does not get faster with more cores.',
                '**Contention:** more goroutines fighting for the same lock means more waiting, not more work. Profile with the mutex and block profiles.',
                '**Price:** the top machine sizes cost more per core than the middle ones.',
                '**Blast radius:** a bigger single box is a bigger single point of failure.',
              ],
            },
            { kind: 'warn', text: 'Before Go 1.25, a Go process in a container saw every host CPU and set `GOMAXPROCS` too high, which caused CPU throttling. Newer runtimes read the cgroup limit on Linux; check `runtime.GOMAXPROCS(0)` in your logs either way.' },
          ],
          see: [{ story: 'scale-up-out', step: 3 }, { story: 'scale-up-out', step: 4 }],
          lessons: ['l4-gomaxprocs', 'l6-concurrency-contention'],
        },
        {
          title: 'Autoscaling that keeps up',
          blocks: [
            {
              kind: 'table',
              head: ['Signal to scale on', 'Good when', 'Watch out'],
              rows: [
                ['CPU %', 'CPU-bound handlers', 'Misses I/O-bound overload; lags behind spikes'],
                ['Requests per second per instance', 'You know one instance’s safe rate', 'Needs a load test to set the target'],
                ['Queue depth / lag', 'Workers that drain a queue', 'Scale on backlog ÷ drain rate, not raw depth'],
                ['Latency (p95)', 'Last resort signal', 'Rises late; also rises when a dependency is slow (more servers won’t help)'],
                ['Schedule', 'Known peaks: 9 a.m., a ticket drop, a TV ad', 'Must be kept up to date'],
              ],
            },
            {
              kind: 'list',
              items: [
                'Autoscaling **reacts**: metric window + decision + boot + warm-up. Minutes, not seconds.',
                'For known spikes, **pre-scale** on a schedule and keep a **warm pool** of booted instances.',
                'Scale **out fast, in slowly** (a cooldown), or capacity flaps up and down.',
                'Set a **max** so a bug or an attack cannot scale your bill without limit, and a **min** of at least two for redundancy.',
              ],
            },
          ],
          see: [{ story: 'scale-up-out', step: 6 }, { story: 'scale-up-out', step: 7 }, { story: 'scale-up-out', step: 8 }],
          lessons: ['b5-strat-stateless-autoscaling', 'b5-perf-capacity-planning'],
        },
        {
          title: 'The usual order of moves',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Measure** the bottleneck (profile, metrics, slow-query log).',
                '**Fix the cheap thing:** a missing index, an N+1 query, a pool that is too small.',
                '**Scale up** the box that is full; it buys time with no code change.',
                '**Make the app stateless**, then **scale out** behind a load balancer.',
                '**Cache** hot reads and put static bytes on a **CDN**.',
                'Only then work on the **data tier**: replicas, then partitioning.',
              ],
            },
            { kind: 'warn', text: 'Adding app servers moves the pressure to the database. Ten instances × a pool of 20 = 200 connections the database must hold.' },
          ],
          see: [{ story: 'scale-up-out', step: 9 }, { story: 'scale-up-out', step: 10 }],
          lessons: ['b5-perf-bottlenecks', 'b3-scale-read-replicas', 'b3-access-connection-pooling'],
        },
      ],
    },
    {
      title: 'Load Balancing',
      story: 'load-balancing',
      cards: [
        {
          title: 'How it picks a server',
          blocks: [
            {
              kind: 'table',
              head: ['Algorithm', 'How', 'Use when'],
              rows: [
                ['Round robin', 'Take turns', 'Equal servers, short and similar requests'],
                ['Weighted round robin', 'Turns in proportion to weight', 'Mixed machine sizes; canary at 5%'],
                ['Least connections', 'Fewest open requests wins', 'Request cost varies a lot; long requests'],
                ['Least response time / EWMA', 'Fastest recent responder wins', 'Some backends degrade without failing'],
                ['Power of two choices', 'Pick two at random, send to the less busy', 'Many balancers with stale views; cheap and robust'],
                ['Hash (IP, user, key)', 'Same key → same server', 'Local caches, sticky needs; use consistent hashing so adding a server moves few keys'],
              ],
            },
            { kind: 'tip', text: 'Ask: **are requests equal?** If one request can cost 100× another, counting turns is not balancing load.' },
          ],
          see: [{ story: 'load-balancing', step: 2 }, { story: 'load-balancing', step: 3 }, { story: 'load-balancing', step: 4 }],
          lessons: ['b5-scale-load-balancing', 'b4-repl-consistent-hashing'],
        },
        {
          title: 'Round robin in Go',
          blocks: [
            {
              kind: 'code',
              code: `type RoundRobin struct {
	backends []string
	next     atomic.Uint64
}

func (rr *RoundRobin) Pick() string {
	n := rr.next.Add(1) - 1
	return rr.backends[n%uint64(len(rr.backends))]
}`,
              caption: 'An atomic counter is safe across goroutines without a mutex. Real balancers also skip backends marked unhealthy.',
            },
          ],
          see: [{ story: 'load-balancing', step: 2 }],
          lessons: ['b5-scale-load-balancing', 'l4-atomics'],
        },
        {
          title: 'Layer 4, layer 7, and global',
          blocks: [
            {
              kind: 'table',
              head: ['', 'Layer 4 (TCP/UDP)', 'Layer 7 (HTTP)'],
              rows: [
                ['Sees', 'IPs and ports', 'Paths, headers, cookies, methods'],
                ['Can do', 'Forward connections, very fast', 'Route by path, retry, rewrite, terminate TLS, rate limit'],
                ['Balances', 'Whole connections', 'Individual requests (good for HTTP/2 and gRPC)'],
                ['Cost', 'Lowest overhead', 'Parses every request; more CPU'],
              ],
            },
            {
              kind: 'list',
              items: [
                '**gRPC and HTTP/2** multiplex many requests on one connection: an L4 balancer pins them all to one backend. Use L7 or client-side balancing.',
                '**Across regions:** GeoDNS answers with the nearest region’s address; **anycast** announces one IP from many places and the network routes to the closest; a global L7 balancer does both plus failover.',
              ],
            },
          ],
          see: [{ story: 'load-balancing', step: 1 }, { story: 'load-balancing', step: 8 }],
          lessons: ['b6-traffic-reverse-proxies', 'b5-lb-affinity-global', 'b6-traffic-ingress-gateways'],
        },
        {
          title: 'Keeping it up: health, failover, draining',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Health checks** every few seconds; mark down after 2–3 failures, up after 2–3 passes.',
                '**Liveness** = the process is not stuck (restart it). **Readiness** = it can take traffic now (route to it).',
                '**The balancer itself** runs as a pair or a managed service: a floating IP or DNS moves to the standby.',
                '**Draining:** on deploy, stop sending new requests, let in-flight ones finish, then stop the instance.',
              ],
            },
            {
              kind: 'code',
              code: `var ready atomic.Bool

func readyz(w http.ResponseWriter, r *http.Request) {
	if !ready.Load() {
		http.Error(w, "draining", http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusOK)
}`,
              caption: 'Set `ready` to false on SIGTERM, wait for the balancer to notice, then call `Shutdown`.',
            },
            { kind: 'warn', text: 'A readiness check that pings every dependency can take the whole fleet out when one shared dependency blips. Check what this instance needs to serve, and keep it cheap.' },
          ],
          see: [{ story: 'load-balancing', step: 5 }, { story: 'load-balancing', step: 7 }, { story: 'load-balancing', step: 9 }],
          lessons: ['b6-k8s-config-probes', 'l7-k8s-probes-shutdown', 'b7-res-redundancy-failover'],
        },
      ],
    },
    {
      title: 'Stateless Services',
      story: 'stateless-services',
      cards: [
        {
          title: 'Where the state goes',
          blocks: [
            {
              kind: 'table',
              head: ['State hiding in the server', 'Breaks when', 'Move it to'],
              rows: [
                ['Sessions in a map', 'Next request hits another instance', 'Redis / database, or a signed token'],
                ['Uploaded files on local disk', 'Instance is replaced', 'Object storage (S3-style bucket)'],
                ['In-memory counters (rate limits, quotas)', 'Each instance counts alone', 'Shared store with atomic increments'],
                ['Cron inside every instance', 'Job runs N times', 'One scheduler, or a lock/lease'],
                ['WebSocket connections', 'Sender and receiver on different instances', 'A pub/sub backplane between instances'],
                ['Log files on disk', 'Disk fills; instance dies with them', 'Write to stdout; ship to a log system'],
                ['Local cache', 'Fine, if it can be rebuilt and may be stale', 'Keep it, with a TTL'],
              ],
            },
            { kind: 'tip', text: 'Ask: **if this instance vanished right now, what would be lost?** Anything on that list must live somewhere else.' },
          ],
          see: [{ story: 'stateless-services', step: 4 }, { story: 'stateless-services', step: 8 }, { story: 'stateless-services', step: 9 }],
          lessons: ['b2-ops-stateless-disposable', 'b2-ops-twelve-factor', 'b6-cloud-storage'],
        },
        {
          title: 'Session store, token or sticky?',
          blocks: [
            {
              kind: 'table',
              head: ['', 'Shared session store', 'Signed token (JWT, signed cookie)', 'Sticky sessions'],
              rows: [
                ['Per-request cost', 'One fast lookup', 'Verify a signature, no lookup', 'None'],
                ['Log out / revoke now', 'Delete the key', 'Hard: wait for expiry or keep a denylist', 'Easy, until the server dies'],
                ['Instance dies', 'Nothing lost', 'Nothing lost', 'Those users are signed out'],
                ['Size on the wire', 'Small id', 'Grows with claims', 'Small id'],
                ['Pick when', 'Default for web apps', 'Many services verify identity; short expiry', 'Only as a stopgap'],
              ],
            },
            {
              kind: 'code',
              code: `func (s *Server) user(r *http.Request) (User, error) {
	c, err := r.Cookie("sid")
	if err != nil {
		return User{}, ErrNoSession
	}
	// The session lives in the shared store, so any instance can answer.
	return s.sessions.Get(r.Context(), c.Value)
}`,
            },
          ],
          see: [{ story: 'stateless-services', step: 2 }, { story: 'stateless-services', step: 4 }, { story: 'stateless-services', step: 6 }],
          lessons: ['l5-sessions', 'l5-jwt', 'b7-sec-sessions-jwt'],
        },
        {
          title: 'Sticky sessions: the hidden cost',
          blocks: [
            {
              kind: 'list',
              items: [
                'Load is uneven: one heavy user pins one server.',
                'A restart or deploy signs out everyone pinned to that instance.',
                'Scaling in has to wait for pinned users to leave.',
                'Fine for a cache-warmth bonus; never for correctness.',
              ],
            },
            { kind: 'tip', text: 'Test it: kill a random instance during a load test. If users notice, the service is not stateless yet.' },
          ],
          see: [{ story: 'stateless-services', step: 2 }, { story: 'stateless-services', step: 3 }, { story: 'stateless-services', step: 5 }],
          lessons: ['b5-lb-affinity-global', 'b2-ops-stateless-disposable'],
        },
      ],
    },
    {
      title: 'Caching',
      story: 'caching',
      cards: [
        {
          title: 'Cache-aside with a jittered TTL',
          blocks: [
            {
              kind: 'code',
              code: `func (s *Store) Trail(ctx context.Context, id string) (Trail, error) {
	if t, ok := s.cache.Get(ctx, id); ok {
		return t, nil
	}
	t, err := s.db.Trail(ctx, id)
	if err != nil {
		return Trail{}, err
	}
	ttl := 5*time.Minute + rand.N(time.Minute) // spread expiries apart
	s.cache.Set(ctx, id, t, ttl)
	return t, nil
}`,
              caption: '`rand.N` is from `math/rand/v2`. A cache error should fall through to the database, not fail the request.',
            },
            { kind: 'tip', text: 'Ask: **how stale may this answer be?** That number is your TTL. If the answer is "never", do not cache it, or invalidate on every write.' },
          ],
          see: [{ story: 'caching', step: 1 }, { story: 'caching', step: 4 }],
          lessons: ['l5-caching-strategies', 'b3-access-redis-caching', 'l5-redis'],
        },
        {
          title: 'Patterns: which one, when',
          blocks: [
            {
              kind: 'table',
              head: ['Pattern', 'How', 'Good for', 'Risk'],
              rows: [
                ['Cache-aside', 'App reads cache, on miss reads DB and fills', 'Default for reads', 'First reads are slow; stale until TTL or delete'],
                ['Read-through', 'Cache library loads from DB itself', 'Same, less app code', 'Ties you to the cache layer'],
                ['Write-through', 'Write DB and cache together', 'Read-after-write freshness', 'Slower writes; caches data nobody reads'],
                ['Write-behind', 'Write cache now, DB later in batches', 'Very high write rates (counters)', 'Cache dies = writes lost'],
                ['Refresh-ahead', 'Reload hot keys before they expire', 'Predictable hot keys', 'Wasted loads on keys that went cold'],
              ],
            },
            {
              kind: 'steps',
              items: [
                'On write: **update the database first**.',
                'Then **delete** the cache key (do not set it: two racing writers can leave the older value).',
                'Keep a **TTL** anyway, as a safety net for missed deletes.',
              ],
            },
          ],
          see: [{ story: 'caching', step: 3 }, { story: 'caching', step: 4 }, { story: 'caching', step: 5 }],
          lessons: ['b5-scale-caching', 'b5-cache-invalidation-stampede'],
        },
        {
          title: 'Hit rate and eviction',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '90% hits', label: 'database sees 10% of reads' },
                { value: '99% hits', label: 'database sees 1% of reads: 10× less than at 90%' },
                { value: '99.9% hits', label: '0.1%: each extra nine cuts misses by 10×' },
              ],
            },
            {
              kind: 'table',
              head: ['Eviction', 'Throws out', 'Fits'],
              rows: [
                ['LRU', 'Least recently used', 'Most web workloads; recency predicts reuse'],
                ['LFU', 'Least frequently used', 'Stable popularity; resists one-off scans'],
                ['TTL only', 'Whatever expired', 'Data with a known freshness limit'],
                ['FIFO / random', 'Oldest / any', 'Simple and cheap; fine when keys are similar'],
              ],
            },
            { kind: 'warn', text: 'Redis defaults to `noeviction`: when full, writes fail. For a pure cache set `maxmemory` and a policy such as `allkeys-lru` or `allkeys-lfu`.' },
          ],
          see: [{ story: 'caching', step: 2 }, { story: 'caching', step: 6 }],
          lessons: ['l5-in-memory-cache', 'b3-access-redis-structures', 'l5-redis'],
        },
        {
          title: 'When a cache goes wrong',
          blocks: [
            {
              kind: 'table',
              head: ['Problem', 'What happens', 'Fix'],
              rows: [
                ['Stampede', 'A hot key expires; thousands of misses hit the DB at once', 'Single flight per key; early refresh with jitter; serve stale while one caller reloads'],
                ['Synchronized expiry', 'Keys filled together expire together', 'Random jitter on every TTL'],
                ['Ghost keys', 'Requests for ids that do not exist always miss', 'Cache "not found" for a short TTL; a Bloom filter of real ids; validate input'],
                ['Cold start', 'Cache restarts empty; DB takes full load', 'Warm the hot keys first; ramp traffic; keep replicas of the cache'],
                ['Hot key', 'One key overloads one cache node', 'A small in-process cache in front; copy the key to several nodes'],
              ],
            },
            {
              kind: 'code',
              code: `var group singleflight.Group

func (s *Store) Load(ctx context.Context, key string) (Trail, error) {
	v, err, _ := group.Do(key, func() (any, error) {
		return s.db.Trail(ctx, key)
	})
	if err != nil {
		return Trail{}, err
	}
	return v.(Trail), nil
}`,
              caption: '`golang.org/x/sync/singleflight`: concurrent callers for one key share one database query. The first caller’s ctx governs it, so a cancelled first caller fails the others too.',
            },
          ],
          see: [{ story: 'caching', step: 7 }, { story: 'caching', step: 8 }, { story: 'caching', step: 9 }],
          lessons: ['b5-cache-invalidation-stampede', 'l5-caching-strategies'],
        },
      ],
    },
    {
      title: 'Content Delivery',
      story: 'content-delivery',
      cards: [
        {
          title: 'What goes on a CDN',
          blocks: [
            {
              kind: 'table',
              head: ['Content', 'Cache at the edge?', 'Typical Cache-Control'],
              rows: [
                ['Fingerprinted JS/CSS (`app.3f9a1c.js`)', 'Yes, for a long time', '`public, max-age=31536000, immutable`'],
                ['Images, video segments, downloads', 'Yes', 'Long `max-age`; versioned URLs'],
                ['Public HTML pages', 'Briefly', 'Short `s-maxage` plus `stale-while-revalidate`'],
                ['Public API GETs (a catalogue, scores)', 'Seconds', '`s-maxage` of a few seconds absorbs spikes'],
                ['Per-user pages and APIs', 'No', '`private, no-store` (or bypass the CDN)'],
              ],
            },
            { kind: 'tip', text: 'Ask: **is this response the same for everyone who sends this URL?** Yes → cacheable at the edge. No → private.' },
          ],
          see: [{ story: 'content-delivery', step: 1 }, { story: 'content-delivery', step: 2 }, { story: 'content-delivery', step: 8 }],
          lessons: ['b5-cache-cdn-http', 'b6-cloud-networking'],
        },
        {
          title: 'Cache-Control, decoded',
          blocks: [
            {
              kind: 'table',
              head: ['Directive', 'Means'],
              rows: [
                ['`max-age=N`', 'Fresh for N seconds in any cache'],
                ['`s-maxage=N`', 'Overrides max-age in shared caches (CDN, proxy) only'],
                ['`public` / `private`', 'Shared caches may store it / only the user’s browser may'],
                ['`no-cache`', 'May store, but must revalidate (ETag / Last-Modified) before each use'],
                ['`no-store`', 'Never store anywhere'],
                ['`immutable`', 'Will never change; skip revalidation on reload'],
                ['`stale-while-revalidate=N`', 'Serve stale for up to N s while fetching a fresh copy'],
                ['`stale-if-error=N`', 'Serve stale for up to N s if the origin is failing'],
              ],
            },
            {
              kind: 'code',
              code: `func assets(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// The file name changes whenever the bytes do.
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		next.ServeHTTP(w, r)
	})
}

func orders(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	// ... render this user’s orders
}`,
            },
          ],
          see: [{ story: 'content-delivery', step: 6 }, { story: 'content-delivery', step: 8 }],
          lessons: ['b5-cache-cdn-http', 'l3-http-protocol'],
        },
        {
          title: 'Cache keys and updates',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Cache key** = URL (with query string) plus any header named in `Vary`.',
                'Strip tracking parameters (`utm_*`) from the key, or one file becomes thousands of entries.',
                '`Vary: Accept-Encoding` is fine. `Vary: User-Agent` or `Cookie` shatters the cache.',
              ],
            },
            {
              kind: 'table',
              head: ['Way to update', 'Speed', 'Use for'],
              rows: [
                ['New file name (fingerprint)', 'Instant; old and new coexist', 'Static assets: the default'],
                ['Purge / invalidate', 'Seconds to minutes across all edges', 'Emergencies, HTML, removed content'],
                ['Short TTL', 'As fast as the TTL', 'Content that changes often'],
              ],
            },
            { kind: 'warn', text: 'Never cache a response that was built from a cookie or auth header under a URL-only key: the next visitor gets someone else’s page.' },
          ],
          see: [{ story: 'content-delivery', step: 4 }, { story: 'content-delivery', step: 5 }, { story: 'content-delivery', step: 6 }],
          lessons: ['b5-cache-cdn-http', 'b5-cache-invalidation-stampede'],
        },
        {
          title: 'At scale: spikes, shields and private files',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Cold edges:** each city starts empty; the first visitor there pays the origin trip.',
                '**Origin shield:** one mid-tier cache between edges and origin, so a miss in 200 cities becomes one origin request.',
                '**Request collapsing:** the edge sends one origin fetch for many simultaneous misses on one URL.',
                '**Private files:** keep the bucket private; hand out **signed URLs or signed cookies** that expire.',
                '**Spikes:** a high hit ratio is what saves you; check it before the launch, not during.',
              ],
            },
          ],
          see: [{ story: 'content-delivery', step: 3 }, { story: 'content-delivery', step: 7 }, { story: 'content-delivery', step: 9 }],
          lessons: ['b5-cache-cdn-http', 'b8-design-video-streaming'],
        },
      ],
    },
    {
      title: 'Edge Compute',
      story: 'edge-compute',
      cards: [
        {
          title: 'What belongs at the edge',
          blocks: [
            {
              kind: 'table',
              head: ['Job', 'Where', 'Why'],
              rows: [
                ['Old-URL redirects from a table of a few thousand rows', 'Edge', 'Static data shipped with the function; the `301` never crosses the ocean'],
                ['Check a signed session cookie: signature and expiry', 'Edge', 'Needs only a public key; junk is rejected in the PoP'],
                ['A/B bucket from a stable visitor id', 'Edge', 'Deterministic hash: same answer in every city, no shared state'],
                ['Currency, language, country banner', 'Edge', 'Bounded inputs already in the request; a few hundred cache variants'],
                ['Authorisation, bans, revoked sessions', 'Origin', 'State that lives in the database; the edge cannot know it'],
                ['Cart, order history, final stock check', 'Origin', 'Per-user and must be exact: one request, next to Postgres'],
                ['Heavy rendering, image work, ML inference', 'A region', 'Edge CPU, memory and bundle limits are tight'],
              ],
            },
            { kind: 'tip', text: 'Ask: **is this middleware-shaped?** Small, fast, decided from the request plus static or read-mostly data. If it needs the primary database, it is fastest next to the primary database.' },
          ],
          see: [{ story: 'edge-compute', step: 1 }, { story: 'edge-compute', step: 3 }, { story: 'edge-compute', step: 5 }],
          lessons: ['b5-cache-cdn-http', 'b6-cloud-compute', 'b7-sec-sessions-jwt'],
        },
        {
          title: 'Code moves easily; data does not',
          blocks: [
            {
              kind: 'table',
              head: ['Data', 'Lives', 'Freshness'],
              rows: [
                ['Facts in the request (country, `Accept-Language`, cookies)', 'In the request itself', 'Always current; IP country is a guess, let a cookie override it'],
                ['Flags, redirect table, "low stock" hints', 'Edge key-value store, pushed from the origin', 'Eventually consistent: seconds or more to reach every PoP'],
                ['Cart contents, stock, money', 'Origin database', 'Exact; never read-your-writes from an edge store'],
              ],
            },
            { kind: 'list', items: ['Three sequential queries cost ~3 ms next to the database and ~600 ms from the far side of an ocean.', 'Edge runtimes usually cannot keep a database connection pool, so each request may also pay a fresh TLS handshake.', 'Count **round trips to the data**, not lines of code: one trip beats three, zero beats one.'] },
          ],
          see: [{ story: 'edge-compute', step: 6 }, { story: 'edge-compute', step: 7 }],
          lessons: ['b5-cache-cdn-http', 'b4-dist-cap-consistency'],
        },
        {
          title: 'Same bucket everywhere, headers you can trust',
          blocks: [
            {
              kind: 'code',
              code: `func bucket(visitor, experiment string) int {
	h := fnv.New32a()
	h.Write([]byte(experiment + ":" + visitor))
	return int(h.Sum32() % 100)
}

func checkoutPath(r *http.Request) string {
	c, err := r.Cookie("visitor")
	if err != nil || bucket(c.Value, "checkout-v2") >= 10 {
		return "/a/checkout" // control, and the fail-open answer
	}
	return "/b/checkout" // 10% of visitors, cached like any page
}`,
              caption: 'The logic in Go for clarity; edge runtimes usually run JavaScript or WebAssembly. Same input, same bucket, in every city.',
            },
            { kind: 'warn', text: 'A header the edge adds (`X-Edge-User`) is text anyone can send straight to the origin. The edge **strips** incoming copies; the origin accepts it only with proof (an HMAC over value and timestamp, or mutual TLS) and takes traffic only from the CDN.' },
          ],
          see: [{ story: 'edge-compute', step: 4 }, { story: 'edge-compute', step: 10 }],
          lessons: ['b7-sec-tls-mtls', 'l7-security-crypto'],
        },
        {
          title: 'Shipping edge code safely',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Route narrowly.** Attach functions only to the paths that need them: a function on every request is billed on every request, including cache hits that used to be nearly free.',
                '**Stage the rollout.** Edge deploys reach every PoP in seconds; start with a few percent of traffic or a few PoPs.',
                '**Watch the edge, not the origin.** Requests that fail in the PoP never reach origin dashboards. Alert on error rate per PoP and per function version; keep one-click rollback.',
                '**Decide failure per function.** A/B bucketing fails **open** (show the control); an auth check fails **closed**.',
              ],
            },
            { kind: 'tip', text: 'Edge APIs differ between vendors, so this code is a lock-in decision. Keep it thin and keep the real rules at the origin.' },
          ],
          see: [{ story: 'edge-compute', step: 8 }, { story: 'edge-compute', step: 9 }],
          lessons: ['b6-delivery-strategies', 'b7-obs-alerting'],
        },
      ],
    },
    {
      title: 'Numbers to remember',
      cards: [
        {
          title: 'Scaling and balancing (order of magnitude)',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '2', label: 'minimum instances for anything that must stay up' },
                { value: '50–70%', label: 'typical CPU target for autoscaling: room to absorb a spike while new instances boot' },
                { value: 'seconds', label: 'start a container on a node that already exists' },
                { value: '1–5 min', label: 'boot a new VM and warm it up: why autoscaling lags a spike' },
                { value: '5–10 s', label: 'common health-check interval; 2–3 failures → removed in roughly 10–30 s' },
                { value: 'slowest request + a little', label: 'how long to drain an instance before stopping it' },
                { value: 'hundreds of cores, TBs of RAM', label: 'roughly the ceiling of the biggest rentable single machine' },
              ],
            },
          ],
          see: [{ story: 'scale-up-out', step: 7 }, { story: 'load-balancing', step: 5 }],
          lessons: ['b5-perf-capacity-planning', 'b5-strat-stateless-autoscaling'],
        },
        {
          title: 'Caching and CDN (illustrative)',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~0.1–1 ms', label: 'Redis GET in the same zone (order of magnitude)' },
                { value: '~1–50 ms', label: 'a typical indexed database query, more under load' },
                { value: '~100 ns', label: 'a read from an in-process map' },
                { value: 'misses = 1 − hit rate', label: 'DB load scales with misses: 95% → 99% hits cuts DB reads 5×' },
                { value: '31,536,000 s', label: 'one year: the max-age for fingerprinted assets' },
                { value: 'seconds to minutes', label: 'TTL range for most hot application data' },
                { value: '~5–30 ms', label: 'round trip to a nearby edge, versus ~100–250 ms across an ocean' },
                { value: '80–99%', label: 'share of static bytes a well-tuned CDN serves without asking the origin' },
                { value: '~200 ms', label: 'one origin round trip for a user on the far side of an ocean: the cost of each small decision an edge function could make locally' },
                { value: 'milliseconds', label: 'start-up of an isolate or WebAssembly edge runtime, versus seconds for a container (order of magnitude)' },
              ],
            },
          ],
          see: [{ story: 'caching', step: 2 }, { story: 'content-delivery', step: 0 }, { story: 'content-delivery', step: 2 }, { story: 'edge-compute', step: 1 }],
          lessons: ['b5-scale-caching', 'b1-cs-memory-latency'],
        },
      ],
    },
    {
      title: 'If you see this',
      cards: [
        {
          title: 'Symptoms across the scaling part',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'Users are signed out at random after a deploy or scale-in', likely: 'Sessions live in instance memory', act: 'Move sessions to a shared store or a signed token' },
                { see: 'One instance runs hot while the others idle', likely: 'Sticky sessions, long-lived connections pinned by an L4 balancer, or a hot hash key', act: 'Use least-connections or L7 balancing; cap connection age; rebalance the key' },
                { see: '502/503 spikes during every deploy', likely: 'Instances stop before the balancer stops sending; no draining', act: 'Fail readiness on SIGTERM, wait, drain, then `Shutdown`' },
                { see: 'More app servers, no more throughput', likely: 'The bottleneck moved to the database or a shared lock', act: 'Measure the DB: pool waits, slow queries; add cache or replicas' },
                { see: 'A bigger VM barely helps', likely: 'Serial code path, lock contention, or GOMAXPROCS not matching the CPU limit', act: 'CPU and mutex profiles; check `runtime.GOMAXPROCS(0)`' },
                { see: 'Autoscaler adds capacity after the spike has passed', likely: 'Reactive scaling on a slow signal', act: 'Scale on a schedule for known peaks; keep a warm pool; scale on RPS or queue depth' },
                { see: 'A scheduled job runs once per instance', likely: 'Cron runs inside every replica', act: 'One scheduler, or take a lease/lock before running' },
                { see: 'Database CPU jumps when one popular key expires', likely: 'Cache stampede', act: 'Single flight per key; jittered TTLs; serve stale while refreshing' },
                { see: 'High DB load from lookups of ids that do not exist', likely: 'Ghost keys always miss the cache', act: 'Cache "not found" briefly; Bloom filter; validate and rate-limit' },
                { see: 'Users see old data after an edit', likely: 'Cache set on write raced, or the TTL is long', act: 'Write DB, then delete the key; shorten TTL; version keys' },
                { see: 'After a release, some users get the new HTML with the old CSS', likely: 'Same asset name cached at edges and browsers', act: 'Fingerprint file names; short TTL on HTML' },
                { see: 'A user sees another user’s account page', likely: 'A personalised response cached at the CDN', act: 'Purge now; `private, no-store`; never key on URL alone for per-user content' },
                { see: 'CDN hit ratio is low on static files', likely: 'Query strings, cookies or `Vary: User-Agent` fragment the cache key', act: 'Normalise the key; strip tracking params; narrow `Vary`' },
                { see: 'A page moved to the edge got slower', likely: 'The code moved but the data did not: sequential queries now cross an ocean', act: 'Send data-heavy work to the origin in one request; push only read-mostly data to an edge store' },
                { see: 'Edge errors spike while origin dashboards stay green', likely: 'A bad edge function deploy: failing requests never reach the origin', act: 'Roll back the version; alert on edge errors per PoP and version; stage edge rollouts' },
                { see: 'Requests with a forged `X-Edge-*` header reach the origin', likely: 'The origin is reachable directly and trusts unsigned edge headers', act: 'Strip incoming copies at the edge; sign the header or use mTLS; accept only CDN traffic' },
                { see: 'CDN bill jumps after adding an edge function', likely: 'The function runs on every request, cache hits included', act: 'Attach it only to the paths that need it' },
              ],
            },
          ],
          see: [{ story: 'stateless-services', step: 1 }, { story: 'caching', step: 7 }, { story: 'content-delivery', step: 5 }, { story: 'edge-compute', step: 6 }],
          lessons: ['b5-perf-bottlenecks', 'b5-cache-invalidation-stampede', 'b5-cache-cdn-http'],
        },
      ],
    },
  ],
}
