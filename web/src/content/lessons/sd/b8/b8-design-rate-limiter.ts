import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-design-rate-limiter',
  moduleId: 'b8-m2-foundational-designs',
  title: 'Designing a distributed rate limiter',
  minutes: 20,
  glossary: ['sd-rate-limiting', 'sd-token-bucket', 'sd-sliding-window', 'sd-fail-open-closed', 'sd-redis-persistence'],
  objectives: [
    'Design a rate limiter that enforces one limit across a whole fleet of gateways',
    'Choose an algorithm (token bucket, fixed window, sliding log, sliding-window counter) from accuracy, memory and burst requirements',
    'Decide where to enforce limits and where counters live, within a 1–2 ms latency budget',
    'Decide when to fail open and when to fail closed, and design the fallback',
    'Implement a sliding-window-log limiter in Go and test it with explicit timestamps',
  ],
  skills: ['system-design', 'scalability', 'reliability'],
  intro: md(
    "`b5-scale-rate-limiting` taught the algorithms and how one process enforces a limit. The design problem starts when there are many processes. A public API runs on, say, fifteen gateway instances behind a load balancer. If each instance enforces \"100 requests per minute per key\" on its own, a client whose requests are spread evenly gets up to 1,500. The limit has to be enforced by the **fleet**, without adding more than a millisecond or two to every request, and without the limiter becoming the reason the API is down.",
    "This lesson follows the `ch-rate-limiter` challenge: 100,000 checks per second at peak, about 10M distinct keys per day, per-key and per-IP rules, approximate accuracy acceptable (a few percent over is fine; 15× over is not), and a p99 budget of 2 ms for the check.",
  ),
  analogy: md(
    "A nightclub with a capacity of 200 and four doors. If each bouncer counts only their own door and stops at 200, the club can end up with 800 people inside. The bouncers need a shared count, say a radio to a central counter. If the radio dies, a sensible bouncer does not let everyone in, and does not close the door entirely either: they fall back to letting in about a quarter of capacity through their own door until the radio works again.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'token-bucket' } },
    caption: md(
      "The token bucket, the most common choice for API limits: tokens refill at the sustained rate, the bucket size allows bursts, and each request takes a token. In a distributed limiter the bucket's two numbers (tokens and last refill time) live in a shared store and are updated atomically. Change the refill rate and bucket size, then send a burst.",
    ),
  },
  internals: md(
    "### Choosing the algorithm",
    "- **Token bucket:** two numbers per key (tokens, last refill). Allows bursts up to the bucket size, then the sustained rate. Cheap and common for API limits.\n- **Fixed window counter:** one counter per key per window (`INCR key:12:05`, expire after the window). Cheapest, but allows up to **2×** the limit across a window boundary (a full window's worth at 12:05:59 and again at 12:06:00).\n- **Sliding window log:** store the timestamp of every allowed request and count those in the last window. Exact, but memory grows with the limit (a 10,000/hour limit stores up to 10,000 timestamps per key).\n- **Sliding window counter:** keep the current and previous fixed-window counts and estimate `previous × (1 − fraction of current window elapsed) + current`. Two counters per key, close to exact if traffic is fairly even within a window. A good default when you want window semantics without the boundary burst.",
    "For the challenge (bursts allowed, a few percent of error acceptable, 10M keys), a **token bucket** or a **sliding-window counter** in the shared store both fit. The sliding log fits only small limits or cases that need exactness, such as login attempts per account.",
    "### Where to enforce",
    "- **At the edge or API gateway:** one place protects every backend, and rejects early before work is done. This is where per-key and per-IP limits belong.\n- **In each service:** for limits that only that service understands (expensive report generation, a downstream provider's quota). Usually a local concurrency limit, not a global count.\n- **In the client SDK:** polite clients back off before they are rejected. Never a security boundary.",
    "### Where the counters live",
    "1. **Shared store (Redis or similar), one atomic operation per check.** Each check is one round trip that runs a server-side script: read the counters, decide, update, set a TTL. Doing `GET` then `SET` from the gateway is two round trips and a race: two gateways can both read 99 and both allow. Shard counters by key across nodes; a key's state lives on one shard, so there is no cross-shard coordination.\n2. **Local limiters with limit ÷ N.** Each of N gateways allows a fraction. No shared state and no extra latency, but accurate only if the load balancer spreads each client evenly, and N changes with autoscaling.\n3. **Local counting with periodic sync.** Gateways count locally and push deltas to the store every 100 ms or so, pulling the global totals back. Far fewer store calls; overshoot is bounded by one sync interval's traffic. A good option when 100K store calls/s is too many.\n4. **A dedicated rate-limit service** that gateways call (Envoy's global rate limiting works this way). Centralizes rules and logic, but it is another network hop and another service to keep available.",
    "### Failing open or closed",
    "If the store is unreachable, the gateway must still decide. **Fail open** (allow) for general API limits: a few minutes of imperfect limiting is better than an outage caused by the limiter. Fail open to a **conservative local limit** (for example the limit ÷ N per gateway) rather than to no limit at all. **Fail closed** (reject) where abuse is the bigger risk, such as login attempts or SMS sends. Always put a short timeout on the store call; a slow limiter is as bad as a down one.",
  ),
  deepDive: md(
    "### Numbers (from the challenge)",
    "100,000 requests/s at peak, about 2 rules per request, 10M keys per day, about 200 B of state per bucket (an assumption to measure). One scripted call per request checks both rules: **100,000 store calls/s**. If one shard handles about 50,000 scripted calls/s with headroom (a planning number to load-test), that is 2 shards, or **4 with headroom**, each with a replica. Memory: 10M × 2 × 200 B ≈ **4 GB**, about 1 GB per shard. Buckets expire after they would have refilled, so memory follows active keys.",
    "### API and responses",
    fence(`HTTP/1.1 429 Too Many Requests
Retry-After: 12
RateLimit-Policy: "per-key";q=100;w=60
RateLimit: "per-key";r=0;t=12`, 'text'),
    "`429` is defined in RFC 6585 and `Retry-After` in RFC 9110. The `RateLimit` and `RateLimit-Policy` fields come from an IETF HTTPAPI working group **draft**; the exact syntax has changed between drafts, so check the current version before relying on it. Many APIs use their own `X-RateLimit-*` headers.",
    "### Data model",
    fence(`rules (in a config store, cached in each gateway, refreshed every 30 s):
  { match: "tier=free",  key: "api_key", limit: 100,  window: "1m", burst: 20 }
  { match: "route=/login", key: "ip",    limit: 10,   window: "1m", failMode: "closed" }

counters (in the shared store, TTL ≈ window or time to refill):
  rl:{api_key}:{window_start} -> count       (sliding-window counter)
  rl:{api_key} -> {tokens, updated_ms}        (token bucket)`, 'text'),
    "Putting the key inside braces (`{api_key}`) is how Redis Cluster hash tags keep all of one key's counters on the same shard, so a single script can touch them atomically.",
    "### Deep dive: hot keys",
    "One very large customer can send a large share of all traffic. All of its checks land on one shard. Options: local pre-check (if the local view already shows the client far over the limit, reject without a store call), giving the gateway a small local allowance of tokens to spend between syncs, or splitting that customer's limit across sub-keys.",
    "### Deep dive: multiple regions",
    "Keep counters per region and give each region a share of the global limit. A truly global count needs cross-region round trips (tens of milliseconds or more), which blows the latency budget. If a global limit is required, sync regional counts asynchronously and accept overshoot of about one sync interval.",
    "### Bottlenecks and failures",
    "- **Store latency** is the main risk to the 2 ms budget: one round trip per check, pipelined and with a tight timeout.\n- **Store down or partitioned:** fail open to local limits (or closed, per rule), alert, and recover automatically.\n- **Clock skew between gateways:** window and refill math should use the store's clock (inside the script) or tolerate small skew; never trust the client's clock.\n- **Rule mistakes:** a bad rule can reject all traffic. Roll out rules gradually, and log what *would* be rejected (shadow mode) before enforcing.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Distributed rate limiting at the gateway with shared counters',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'API clients', x: 70, y: 280 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 220, y: 280, replicas: 2 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway + limiter', x: 420, y: 280, replicas: 15, config: { algorithm: 'token bucket per key, sliding counter per IP', storeTimeout: '2ms', onStoreError: 'fail open to limit/N locally (login: fail closed)' } },
            { id: 'counters', kind: 'redis', label: 'Counter shards', x: 420, y: 480, replicas: 4, config: { role: 'rate counters', op: 'one atomic script per check', ttl: 'time to refill' } },
            { id: 'rules', kind: 'postgres', label: 'Rules config', x: 420, y: 90, replicas: 2, config: { refresh: 'gateways poll every 30s' } },
            { id: 'api', kind: 'go-service', label: 'Backend services', x: 680, y: 280, replicas: 6 },
            { id: 'db', kind: 'postgres', label: 'Application DB', x: 900, y: 280, replicas: 2 },
            { id: 'mon', kind: 'monitoring', label: 'Allowed/limited per rule', x: 680, y: 480 },
          ],
          edges: [
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-gw', from: 'lb', to: 'gw', protocol: 'http' },
            { id: 'gw-ct', from: 'gw', to: 'counters', protocol: 'redis', label: 'check + update' },
            { id: 'gw-rules', from: 'gw', to: 'rules', protocol: 'sql', label: 'load rules' },
            { id: 'gw-api', from: 'gw', to: 'api', protocol: 'http' },
            { id: 'api-db', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'gw-mon', from: 'gw', to: 'mon', protocol: 'otlp', async: true },
            { id: 'api-mon', from: 'api', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'allowed', name: 'Request within the limit', steps: [
                { edge: 'c-lb' },
                { edge: 'lb-gw' },
                { edge: 'gw-ct', note: 'one round trip: both rules checked atomically' },
                { edge: 'gw-ct', reverse: true, note: 'allowed, 37 tokens left' },
                { edge: 'gw-api' },
                { edge: 'api-db' },
                { edge: 'api-db', reverse: true },
                { edge: 'gw-api', reverse: true },
                { edge: 'lb-gw', reverse: true },
                { edge: 'c-lb', reverse: true, note: '200 + RateLimit headers' },
              ],
            },
            {
              id: 'limited', name: 'Request over the limit', steps: [
                { edge: 'c-lb' },
                { edge: 'lb-gw' },
                { edge: 'gw-ct', note: 'check' },
                { edge: 'gw-ct', reverse: true, note: 'denied, refill in 12 s' },
                { edge: 'gw-mon', note: 'count limited request' },
                { edge: 'lb-gw', reverse: true },
                { edge: 'c-lb', reverse: true, note: '429 + Retry-After: 12; backend never sees it' },
              ],
            },
            {
              id: 'rules', name: 'Rule refresh', steps: [
                { edge: 'gw-rules', note: 'poll every 30 s; keep last good rules on error' },
                { edge: 'gw-rules', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The gateway fleet shares one view of each key's usage through the counter shards; a rejected request never reaches the backends. Rules are read from a config store and cached locally, so the rules store is not on the per-request path. Use the flow player to compare an allowed and a limited request, then mark the counter shards as failed and ask: what does each gateway do now? (Fall back to local limits, per the `onStoreError` config.)",
    ),
  },
  tradeoffs: md(
    "- **Shared store vs local limits.** Shared: accurate across the fleet, costs a round trip per request and a dependency. Local: free and always available, but accurate only with even load balancing and a known fleet size.\n- **Token bucket vs sliding-window counter.** Token bucket expresses \"sustained rate plus burst\" directly and is what most API users expect. The sliding-window counter matches \"N per minute\" wording more literally. Both need about two numbers per key.\n- **Exact vs approximate.** A sliding log is exact but costs memory per request. Approximate algorithms and periodic sync are fine for abuse protection and fairness; use exact counting only where the limit is a hard contract.\n- **Fail open vs fail closed.** Open protects availability; closed protects against abuse. Decide per rule, and default general API limits to open with a local fallback.\n- **Gateway vs dedicated service.** Inside the gateway: one less hop. A separate service: one place for rules and logic shared by many gateways and languages, at the cost of a network call and its availability.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"time"
)

// Counters stands in for a shared store such as Redis. Each call runs
// atomically, as a server-side script would. down simulates an outage.
type Counters struct {
	windows map[string]int64 // key + window start -> count
	down    bool
}

var ErrUnavailable = errors.New("counter store unavailable")

// Hit adds one request and returns the counts of the current and previous
// fixed windows: one round trip per request.
func (c *Counters) Hit(key string, now time.Time, w time.Duration) (cur, prev int64, err error) {
	if c.down {
		return 0, 0, ErrUnavailable
	}
	start := now.Truncate(w)
	c.windows[fmt.Sprint(key, start.Unix())]++
	return c.windows[fmt.Sprint(key, start.Unix())], c.windows[fmt.Sprint(key, start.Add(-w).Unix())], nil
}

// Gateway enforces limit requests per window per key.
type Gateway struct {
	store    *Counters
	limit    int64
	window   time.Duration
	fallback map[string]int64 // local counts used only while the store is down
	fbLimit  int64            // limit / number of gateways
}

// Allow uses a sliding-window counter: the previous window's count is
// weighted by how much of it still overlaps the sliding window.
func (g *Gateway) Allow(key string, now time.Time) bool {
	cur, prev, err := g.store.Hit(key, now, g.window)
	if err != nil { // fail open, but to a conservative local limit
		g.fallback[key]++
		return g.fallback[key] <= g.fbLimit
	}
	elapsed := float64(now.Sub(now.Truncate(g.window))) / float64(g.window)
	estimate := float64(prev)*(1-elapsed) + float64(cur)
	return estimate <= float64(g.limit)
}

func fleet(store *Counters, n int) []*Gateway {
	gws := make([]*Gateway, n)
	for i := range gws {
		gws[i] = &Gateway{store: store, limit: 100, window: time.Minute,
			fallback: map[string]int64{}, fbLimit: 100 / int64(n)}
	}
	return gws
}

// send spreads requests round-robin over the gateways, one every 100 ms.
func send(gws []*Gateway, start time.Time, n int) (allowed int) {
	for i := 0; i < n; i++ {
		now := start.Add(time.Duration(i) * 100 * time.Millisecond)
		if gws[i%len(gws)].Allow("key-42", now) {
			allowed++
		}
	}
	return allowed
}

func main() {
	t0 := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)

	// 1. Each gateway with its own private store: the limit triples.
	var private []*Gateway
	for range 3 {
		private = append(private, fleet(&Counters{windows: map[string]int64{}}, 1)...)
	}
	fmt.Println("private counters, 3 gateways:", send(private, t0, 500), "of 500 allowed")

	// 2. One shared store: the fleet enforces 100 per minute.
	shared := &Counters{windows: map[string]int64{}}
	fmt.Println("shared counters, 3 gateways: ", send(fleet(shared, 3), t0, 500), "of 500 allowed")

	// 3. Store down: fail open to a local limit of 100/3 per gateway.
	down := &Counters{windows: map[string]int64{}, down: true}
	fmt.Println("store down, local fallback:  ", send(fleet(down, 3), t0, 500), "of 500 allowed")
}`,
    expectedOutput: `private counters, 3 gateways: 300 of 500 allowed
shared counters, 3 gateways:  100 of 500 allowed
store down, local fallback:   99 of 500 allowed`,
  },
  walkthrough: [
    { lines: [9, 27], text: "`Counters` plays the shared store. `Hit` increments the current window and returns the current and previous window counts in **one call**, as an atomic server-side script would. Note that it counts every request, including ones that will be rejected, so a client hammering the API stays limited." },
    { lines: [29, 36], text: "Each gateway knows the rule (100 per minute), the store, and a local fallback limit of limit ÷ N for when the store is unreachable." },
    { lines: [38, 49], text: "`Allow` computes the sliding-window estimate: previous count weighted by how much of the previous window still overlaps, plus the current count. On a store error it **fails open to a local limit** instead of allowing everything. (A real fallback would use a local token bucket that refills, not a counter that never resets.)" },
    { lines: [51, 69], text: "`fleet` builds N gateways; `send` spreads 500 requests round-robin across them, one every 100 ms, as a load balancer would. All 500 fall inside one minute." },
    { lines: [71, 79], text: "Three gateways with **private** counters each allow 100, so the client gets 300. This is the bug the design exists to prevent." },
    { lines: [81, 88], text: "With one shared store, the fleet allows exactly 100. With the store down, each gateway allows 100 ÷ 3 = 33, so 99 in total: degraded but still bounded." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'retries', nodes: 3 } },
    instructions: md(
      "**Simulation: limiting and retries interact.**",
      "1. Run the retries experiment with clients that retry immediately on failure. Watch how retries multiply load on a struggling service.\n2. Imagine a limiter returning 429 without `Retry-After`. Badly written clients retry at once, which counts against their limit and keeps them limited. Turn on backoff with jitter and see the load smooth out.\n3. Now consider the limiter's own store failing: if gateways fail **closed**, every client sees errors and retries. If they fail **open with a local limit**, most traffic continues.",
      "**Try it in Go:** in the example, change `fleet(shared, 3)` to `fleet(shared, 30)` (autoscaling). Does the shared-store result change? (No.) Now change the private-counter scenario to 30 gateways. How many requests get through? Finally set the fallback to `fbLimit: 100` (no division by N) and see how far the fleet overshoots while the store is down.",
    ),
  },
  production: md(
    "- **Monitor** allowed and limited counts per rule and tier, store latency (p99 against the 2 ms budget), store errors and how often the fallback is active, and the top limited keys (often one misconfigured client).\n- **Roll out rules safely:** shadow mode first (log would-be rejections), then enforce for a small percentage, then everyone. Keep the last good rule set if the config store is unreachable.\n- **Security:** limit by an authenticated identity where possible; IP limits penalize users behind shared NAT and are easy to spread across many addresses. Limit login, password reset and signup more strictly, and fail closed there.\n- **Communicate limits:** document them, return `Retry-After`, and expose remaining quota in headers so well-behaved clients slow down before they are rejected.\n- **Cost:** the counter store is small (gigabytes), but it sits on every request path, so it needs replicas and a tight timeout more than it needs size.",
  ),
  mistakes: [
    {
      title: 'Read-then-write from the gateway',
      wrong: `n, _ := rdb.Get(ctx, key).Int()   // two gateways both read 99
if n < limit {
	rdb.Incr(ctx, key)                // both increment: 101 allowed
}`,
      right: `// One atomic operation: increment first, then decide.
n, _ := rdb.Incr(ctx, key).Result()
if n == 1 { rdb.Expire(ctx, key, window) }  // or do both in one script
allowed := n <= limit`,
      explanation: "A read followed by a write from different processes is a race. Use an atomic increment, or a server-side script that reads, decides and writes in one step. A script also lets you set the TTL atomically, so a crash between `INCR` and `EXPIRE` cannot leave a counter that never expires.",
    },
    {
      title: 'Per-instance limits behind a load balancer',
      explanation: "In-memory limiters in each replica multiply the effective limit by the number of replicas, and the multiplier changes every time the fleet autoscales. Use shared state, or divide the limit by N and accept the inaccuracy deliberately.",
    },
    {
      title: 'No timeout on the limiter',
      explanation: "If the counter store slows down, every API request slows down with it. Give the check a timeout of a few milliseconds and treat a timeout like an error: fall back per the rule's fail mode.",
    },
    {
      title: 'Fixed windows for strict limits',
      explanation: "A fixed one-minute window lets a client send the full limit at the end of one minute and again at the start of the next: twice the limit in a few seconds. Use a sliding-window counter or a token bucket when that matters.",
    },
  ],
  bestPractices: [
    "Enforce client-facing limits at the gateway, with shared state, in one atomic round trip.",
    "Pick the algorithm from the requirement: token bucket for rate plus burst, sliding window for \"N per window\", sliding log only when exactness is worth the memory.",
    "Set a tight timeout on the limiter, and choose fail-open or fail-closed per rule.",
    "Return 429 with Retry-After, and document limits.",
    "Roll out rule changes in shadow mode first.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Fixed window vs sliding-window counter with a limit of 10 per minute. What is printed?',
      code: `package main

import "fmt"

func main() {
	limit := 10
	// Fixed one-minute windows: 10 requests at 0:59, 10 more at 1:00.
	window1, window2 := 10, 10
	fmt.Println("fixed window allows:", min(window1, limit)+min(window2, limit), "in 2 seconds")

	// Sliding-window counter at 1:06 (10% into the new window), with the
	// previous window at 10 and the current window at 3.
	prev, cur, elapsed := 10.0, 3.0, 0.1
	estimate := prev*(1-elapsed) + cur
	fmt.Printf("sliding estimate: %.0f -> allowed: %v\\n", estimate, estimate < float64(limit))
}`,
      answer: `fixed window allows: 20 in 2 seconds
sliding estimate: 12 -> allowed: false`,
      explanation: "Fixed windows reset at the boundary, so 10 at 0:59 and 10 at 1:00 are both allowed: twice the limit in two seconds. The sliding-window counter weights the previous window by the 90% that still overlaps: 10 × 0.9 + 3 = 12, which is over 10, so it rejects.",
    },
    {
      kind: 'mcq',
      prompt: 'Fifteen gateway instances each enforce 100 requests per minute per key in memory. A client spreads requests evenly. Roughly how many requests per minute can it make?',
      options: ['100', 'About 107', '1,500', 'It depends only on the algorithm'],
      answer: 2,
      explanation: "Each instance allows 100 independently, so up to 15 × 100. Shared counters, or dividing the limit by N, fix this.",
    },
    {
      kind: 'mcq',
      prompt: 'The counter store becomes unreachable. Which policy fits a general public API limit?',
      options: [
        'Fail closed: reject all requests until the store returns',
        'Fail open to a conservative local limit per gateway, alert, and recover automatically',
        'Retry the store call until it succeeds',
        'Fail open with no limit at all',
      ],
      answer: 1,
      explanation: "Failing closed turns a limiter outage into an API outage. Failing open with no limit removes protection entirely. A local limit keeps traffic bounded while the store is down. For login attempts you might choose fail closed instead.",
    },
    {
      kind: 'mcq',
      prompt: 'Why should the check be a single server-side script rather than GET then SET from the gateway?',
      options: [
        'Scripts are faster to write',
        'It is one round trip instead of two (latency budget), and it is atomic, so concurrent gateways cannot both read the same count and both allow',
        'Redis does not support GET',
        'Scripts persist data to disk',
      ],
      answer: 1,
      explanation: "Both reasons matter: the 2 ms budget allows about one round trip, and atomicity prevents the read-then-write race between gateways.",
    },
  ],
  exercises: [
    {
      id: 'b8-rl-sliding-log',
      title: 'A sliding-window-log limiter',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Allow(key, now)` for a limiter that allows at most `limit` requests per key in **any** window of length `window`.",
        "- Keep, per key, the timestamps of **allowed** requests only.\n- A previous request at time `t` still counts while `t > now - window`; a request exactly one window old no longer counts.\n- Drop expired timestamps on each call, so the log never holds more than `limit` entries.",
        "Time is passed in explicitly, so the tests can place requests on exact milliseconds, including right at a second boundary where a fixed window would reset.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// LogLimiter allows at most limit requests per key in any sliding window
// of length window. It remembers the timestamps of ALLOWED requests.
type LogLimiter struct {
	limit  int
	window time.Duration
	logs   map[string][]time.Time
}

func NewLogLimiter(limit int, window time.Duration) *LogLimiter {
	return &LogLimiter{limit: limit, window: window, logs: map[string][]time.Time{}}
}

// Allow reports whether a request for key at time now is allowed.
// A previous request at time t still counts while t > now - window
// (so a request exactly one window old no longer counts).
// Rejected requests are not recorded.
func (l *LogLimiter) Allow(key string, now time.Time) bool {
	return true // TODO
}

func main() {
	l := NewLogLimiter(2, time.Second)
	t := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	fmt.Println(l.Allow("k", t), l.Allow("k", t), l.Allow("k", t), l.Allow("k", t.Add(time.Second)))
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

// LogLimiter allows at most limit requests per key in any sliding window
// of length window. It remembers the timestamps of ALLOWED requests.
type LogLimiter struct {
	limit  int
	window time.Duration
	logs   map[string][]time.Time
}

func NewLogLimiter(limit int, window time.Duration) *LogLimiter {
	return &LogLimiter{limit: limit, window: window, logs: map[string][]time.Time{}}
}

// Allow reports whether a request for key at time now is allowed.
// A previous request at time t still counts while t > now - window
// (so a request exactly one window old no longer counts).
// Rejected requests are not recorded.
func (l *LogLimiter) Allow(key string, now time.Time) bool {
	cutoff := now.Add(-l.window)
	log := l.logs[key]
	i := 0
	for i < len(log) && !log[i].After(cutoff) {
		i++
	}
	log = log[i:] // drop entries that left the window
	if len(log) >= l.limit {
		l.logs[key] = log
		return false
	}
	l.logs[key] = append(log, now)
	return true
}

func main() {
	l := NewLogLimiter(2, time.Second)
	t := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	fmt.Println(l.Allow("k", t), l.Allow("k", t), l.Allow("k", t), l.Allow("k", t.Add(time.Second)))
}`,
      hints: [
        "`cutoff := now.Add(-l.window)`; entries with `!t.After(cutoff)` have expired.",
        "Timestamps are appended in order, so expired entries are always at the front: advance an index and reslice.",
        "If the remaining log has `limit` entries, reject without appending; otherwise append `now` and allow.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"testing"
	"time"
)

var t0 = time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)

func at(ms int) time.Time { return t0.Add(time.Duration(ms) * time.Millisecond) }

func TestLimitWithinWindow(t *testing.T) {
	l := NewLogLimiter(3, time.Second)
	want := []bool{true, true, true, false, false}
	for i, w := range want {
		if got := l.Allow("a", at(i*10)); got != w {
			t.Fatalf("request %d at %dms: Allow = %v, want %v", i, i*10, got, w)
		}
	}
}

func TestSlidesInsteadOfResetting(t *testing.T) {
	// 3 requests at 900, 950, 990 ms. A fixed one-second window would reset
	// at 1000 ms and allow 3 more immediately; a sliding window must not.
	l := NewLogLimiter(3, time.Second)
	for _, ms := range []int{900, 950, 990} {
		if !l.Allow("a", at(ms)) {
			t.Fatalf("request at %dms rejected", ms)
		}
	}
	if l.Allow("a", at(1001)) {
		t.Fatal("request at 1001ms allowed: the window must slide, not reset at the second boundary")
	}
	if l.Allow("a", at(1899)) {
		t.Fatal("request at 1899ms allowed: the 900ms request is still inside the window")
	}
	if !l.Allow("a", at(1900)) {
		t.Fatal("request at 1900ms rejected: the 900ms request is exactly one window old and no longer counts")
	}
	if l.Allow("a", at(1949)) {
		t.Fatal("request at 1949ms allowed: 950, 990 and 1900 are all inside the window")
	}
	if !l.Allow("a", at(1950)) {
		t.Fatal("request at 1950ms rejected: the 950ms request just expired")
	}
}

func TestRejectedNotRecorded(t *testing.T) {
	l := NewLogLimiter(1, time.Second)
	if !l.Allow("a", at(0)) {
		t.Fatal("first request rejected")
	}
	for ms := 100; ms < 1000; ms += 100 {
		if l.Allow("a", at(ms)) {
			t.Fatalf("request at %dms allowed over the limit", ms)
		}
	}
	// Only the request at 0 was recorded, so 1000ms is allowed.
	if !l.Allow("a", at(1000)) {
		t.Fatal("request at 1000ms rejected: rejected requests must not extend the window")
	}
}

func TestKeysAreIndependent(t *testing.T) {
	l := NewLogLimiter(1, time.Minute)
	if !l.Allow("alice", at(0)) || !l.Allow("bob", at(0)) {
		t.Fatal("first request per key must be allowed")
	}
	if l.Allow("alice", at(1)) || l.Allow("bob", at(1)) {
		t.Fatal("second request per key within the window must be rejected")
	}
}

func TestMemoryBounded(t *testing.T) {
	l := NewLogLimiter(5, time.Second)
	for ms := 0; ms < 100_000; ms += 7 {
		l.Allow("a", at(ms))
	}
	if n := len(l.logs["a"]); n > 5 {
		t.Fatalf("log holds %d timestamps; it should never exceed the limit (5)", n)
	}
}` },
      expectedOutputDescription: 'The limiter slides rather than resets, expires entries exactly one window old, ignores rejected requests, keeps keys independent and bounds memory.',
    },
  ],
  realWorld: md(
    "- Stripe's post [Scaling your API with rate limiters](https://stripe.com/blog/rate-limiters) describes using several kinds of limiters and load shedders together, and implementing their rate limiter with a token bucket in Redis.\n- Cloudflare's post [How we built rate limiting capable of scaling to millions of domains](https://blog.cloudflare.com/counting-things-a-lot-of-different-things/) explains the sliding-window approximation that weights the previous window's count.\n- Envoy's [global rate limiting](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/other_features/global_rate_limiting) calls an external rate-limit service; its [HTTP rate limit filter](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/rate_limit_filter) has a `failure_mode_deny` setting that chooses between failing open and failing closed when that service errors.\n- The Redis [INCR documentation](https://redis.io/docs/latest/commands/incr/) includes rate-limiter patterns and their race conditions, and [Redis scripting](https://redis.io/docs/latest/develop/interact/programmability/eval-intro/) explains why a script runs atomically.",
  ),
  goConnection: {
    lessons: ['l5-rate-limiting', 'l5-redis', 'l3-time-basics', 'l2-maps', 'l3-table-tests', 'l4-timeouts'],
    note: md(
      "The Go track's rate-limiting middleware lesson wraps a limiter in an `http.Handler`; this design moves the limiter's state out of the process. In Go the limiter takes `now time.Time` (or a clock function) as input instead of calling `time.Now()`, which is what makes the tests exact. The store call gets a `context.WithTimeout` of a few milliseconds, and a timeout error takes the same fallback path as any other store error.",
    ),
  },
  summary: [
    'Per-instance limits multiply by the fleet size; client-facing limits need shared state or a deliberate limit ÷ N.',
    'Token bucket and sliding-window counter cost two numbers per key; fixed windows allow 2× at boundaries; sliding logs are exact but memory-hungry.',
    'Check and update in one atomic round trip, with a tight timeout, sharded by key.',
    'Fail open to a local limit for general limits, fail closed for abuse-sensitive ones.',
    'Return 429 with Retry-After, roll out rules in shadow mode, and monitor limited counts per rule.',
  ],
  furtherReading: [
    { title: 'Stripe: Scaling your API with rate limiters', url: 'https://stripe.com/blog/rate-limiters', kind: 'blog' },
    { title: 'Cloudflare: How we built rate limiting capable of scaling to millions of domains', url: 'https://blog.cloudflare.com/counting-things-a-lot-of-different-things/', kind: 'blog' },
    { title: 'Envoy: global rate limiting', url: 'https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/other_features/global_rate_limiting', kind: 'official' },
    { title: 'RFC 6585 section 4: 429 Too Many Requests', url: 'https://www.rfc-editor.org/rfc/rfc6585.html#section-4', kind: 'spec' },
    { title: 'IETF draft: RateLimit header fields for HTTP', url: 'https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/', kind: 'spec' },
  ],
  thinking: {
    model:
      'A distributed rate limiter is a **shared counter that every request must touch in about a millisecond**, and that must never be the reason the API is down. Every choice is a trade between accuracy, latency and what happens when the counter is unreachable.',
    questions: [
      'What is the limit protecting: our capacity, fair share between tenants, or abuse like login guessing?',
      'How accurate does it need to be: a few percent over, or never over?',
      'How many gateways enforce it, and where does the shared state live?',
      'What latency can the check add at p99, and what is its timeout?',
      'If the counter store is down, do we fail open, fail closed, or fall back to a local limit?',
    ],
    approach: [
      'Write each rule as key, limit, window and purpose, and size the key count and checks per second.',
      'Pick the algorithm from burst and accuracy needs: token bucket or sliding-window counter for most, sliding log only when exactness justifies the memory.',
      'Keep counters in a fast shared store sharded by key, and check-and-update in one atomic round trip.',
      'Set a tight timeout and a per-rule failure mode: fall back to limit divided by fleet size for general limits, deny for abuse-sensitive ones.',
      'Return 429 with Retry-After, launch new rules in shadow mode, and graph limited requests per rule.',
    ],
    rulesOfThumb: [
      'Per-instance limits multiply by the number of instances behind the load balancer.',
      'A separate read then write is a race; the check and the increment must be one atomic operation.',
      'Fixed windows let a client burst up to twice the limit across a boundary; fine for quotas, not for strict protection.',
      'If the limiter adds more latency than the work it protects, enforce coarser limits locally and reconcile.',
    ],
    misconceptions: [
      {
        myth: 'A rate limiter must be exact.',
        reality: 'Most limits are protective and tolerate a few percent of error; exactness costs memory and coordination you rarely need.',
      },
    ],
    models: ['coordination-is-expensive', 'what-if-it-fails', 'name-the-tradeoff'],
  },
}
