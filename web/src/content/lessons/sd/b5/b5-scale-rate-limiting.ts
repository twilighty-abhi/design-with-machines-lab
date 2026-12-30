import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-scale-rate-limiting',
  moduleId: 'b5-m4-traffic-control',
  title: 'Rate limiting',
  minutes: 40,
  glossary: ['sd-rate-limiting', 'sd-token-bucket', 'sd-leaky-bucket', 'sd-sliding-window', 'sd-fail-open-closed'],
  objectives: [
    'Explain why systems rate-limit: fairness, abuse prevention, cost control and protection from overload',
    'Compare token bucket, leaky bucket, fixed window, sliding window log and sliding window counter',
    'Implement a token bucket with an injected clock and per-client HTTP middleware that returns 429 with Retry-After',
    'Choose where limits live (gateway, service, client) and how to share state across replicas',
    'Avoid retry storms with Retry-After, backoff and jitter',
  ],
  skills: ['scalability', 'reliability', 'backend'],
  intro: md(
    "A rate limiter caps how many requests a client may make in a period: 100 requests per minute per API key, 5 login attempts per minute per account, 1,000 writes per second for the whole tenant. Requests over the limit are rejected (usually with `429 Too Many Requests`) or delayed.",
    "Limits serve several goals at once. **Fairness**: one noisy client can't consume the capacity everyone shares. **Abuse prevention**: credential stuffing and scraping become slow and expensive. **Cost control**: calls to paid downstream APIs stay within budget. **Protection**: a well-behaved limit keeps a burst from becoming an overload. Rate limiting is per-client policy; it complements, and does not replace, the system-wide load shedding from the queues lesson.",
    "The workhorse algorithm is the **token bucket**: it allows short bursts while enforcing a long-run average. You'll build one in Go with an injected clock (so it is testable to the millisecond), then wrap it in middleware that tells clients exactly when to come back.",
  ),
  analogy: md(
    "A token bucket is a **ticket dispenser** at an amusement-park ride. The machine prints one ticket every few seconds into a tray that holds at most five. Each rider needs a ticket. A group of five arriving together can all ride immediately (burst), but after that riders get through only as fast as tickets print (rate). If the tray is full, new tickets are wasted, so an hour of quiet doesn't let 500 people rush in later.",
    "A **fixed window** is a bouncer who lets in 100 people per hour and resets his clicker on the hour: 100 people at 12:59 and 100 more at 13:00 all get in within two minutes.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'token-bucket' } },
    caption: md(
      "Tokens drip into a bucket at a fixed rate up to its capacity; each request takes one. Fire a burst and watch it drain the bucket, then see requests rejected until tokens refill. Change rate and capacity to separate the two knobs: **rate** sets the sustained throughput, **capacity** sets the largest burst. Conceptual simulation.",
    ),
  },
  internals: md(
    "### Algorithms",
    "- **Token bucket**: capacity *b*, refill rate *r* tokens/s. A request needs a token; tokens accumulate while idle up to *b*. Allows bursts of *b*, long-run average *r*. Needs only two numbers per key (tokens, last refill time) and refills lazily on each request. Go's `golang.org/x/time/rate.Limiter` is a token bucket ([pkg.go.dev](https://pkg.go.dev/golang.org/x/time/rate)).\n- **Leaky bucket**: requests enter a FIFO that drains at a constant rate; output is perfectly smooth, bursts are queued (or dropped when the queue is full). Good for shaping traffic to a downstream that hates bursts.\n- **Fixed window counter**: count requests per key per calendar window (`key:12:05`). Cheap (one counter with expiry), but allows up to 2× the limit around a window boundary.\n- **Sliding window log**: store each request timestamp and count those in the last *T* seconds. Exact, but memory grows with the limit.\n- **Sliding window counter**: weight the previous window's count by how much of it still overlaps the sliding window, plus the current count. Close to exact with two counters per key.",
    "### Refilling lazily",
    "A token bucket needs no timer. On each request: `tokens = min(burst, tokens + elapsed × rate)`, set `last = now`, then spend one token if `tokens ≥ 1`. If not, the time until the next token is `(1 − tokens) / rate`; that becomes the `Retry-After` value.",
    "### Telling clients what happened",
    "[RFC 6585 §4](https://www.rfc-editor.org/rfc/rfc6585.html#section-4) defines **429 Too Many Requests**; the response MAY include **Retry-After** and MUST NOT be stored by a cache. [Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#name-retry-after) (RFC 9110) is either delay-seconds or an HTTP date. Many APIs also return quota headers; GitHub, for example, sends `x-ratelimit-limit`, `x-ratelimit-remaining` and `x-ratelimit-reset` ([GitHub REST rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)). An IETF draft standardizes `RateLimit-Policy` and `RateLimit` fields ([draft-ietf-httpapi-ratelimit-headers](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/)); it is still an Internet-Draft.",
    "### Keys",
    "Limit by the most meaningful identity available: API key or authenticated user/tenant first, IP address only for anonymous traffic (many users can share one IP behind NAT, and attackers rotate IPs). Sensitive endpoints get their own, stricter keys: login attempts per **account** as well as per IP.",
  ),
  deepDive: md(
    "### Distributed rate limiting",
    "With N replicas, an in-memory limiter per replica allows N× the intended rate (and depends on how the load balancer spreads a client). Options:",
    "- **Central store**: keep counters/buckets in Redis and update them atomically (a Lua script or `INCR` + `EXPIRE` for windows). Accurate, adds a network hop per request and a dependency; decide what happens when Redis is unreachable (fail open or closed).\n- **Local with a share**: give each of N replicas limit/N. No coordination; inaccurate when traffic is uneven.\n- **Local plus periodic sync**: approximate global counts with occasional aggregation. Good for very high volume where small overshoot is fine.",
    "### Limit, shed, or queue?",
    "Rate limits are **per-client policy** with fixed numbers. **Load shedding** reacts to the server's actual state (CPU, queue depth, concurrency) and protects the whole service when total demand is too high even if each client is within its limit. **Concurrency limits** (max in-flight requests per client) protect against a few very slow, expensive requests that a requests-per-second limit wouldn't catch. Production systems typically layer all three.",
    "### The standard library route",
    fence(`lim := rate.NewLimiter(rate.Limit(10), 20) // 10/s, burst 20

if !lim.Allow() { // or lim.AllowN(now, 1) with an explicit time in tests
	w.Header().Set("Retry-After", "1")
	http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
	return
}

// In a client, wait instead of failing:
if err := lim.Wait(ctx); err != nil { // returns early if ctx is done
	return err
}`),
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Rate limiting at the API gateway with shared state',
        design: {
          nodes: [
            { id: 'app', kind: 'client', label: 'Partner app (API key k1)', x: 70, y: 200 },
            { id: 'bot', kind: 'client', label: 'Misbehaving script', x: 70, y: 420 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway + rate limiter', x: 300, y: 300, replicas: 3, config: { algorithm: 'token bucket per API key', limit: '100/min, burst 20', onReject: '429 + Retry-After' } },
            { id: 'redis', kind: 'redis', label: 'Redis: bucket state', x: 300, y: 520, config: { ops: 'atomic script per key', failure: 'fail open to local limits' } },
            { id: 'api', kind: 'go-service', label: 'orders API', x: 560, y: 300, replicas: 4, config: { secondLine: 'per-tenant concurrency limit + load shedding' } },
            { id: 'db', kind: 'postgres', label: 'Postgres', x: 800, y: 220 },
            { id: 'psp', kind: 'external-api', label: 'Payment provider (quota)', x: 800, y: 420 },
            { id: 'mon', kind: 'monitoring', label: '429s by key, limit headroom', x: 560, y: 520 },
          ],
          edges: [
            { id: 'a-g', from: 'app', to: 'gw', protocol: 'https' },
            { id: 'b-g', from: 'bot', to: 'gw', protocol: 'https' },
            { id: 'g-r', from: 'gw', to: 'redis', protocol: 'redis' },
            { id: 'g-api', from: 'gw', to: 'api', protocol: 'http' },
            { id: 'api-db', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'api-psp', from: 'api', to: 'psp', protocol: 'https', label: 'outbound limiter' },
            { id: 'g-m', from: 'gw', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'ok', name: 'Within limit', steps: [
                { edge: 'a-g', note: 'GET /v1/orders, X-API-Key: k1' },
                { edge: 'g-r', note: 'take one token from bucket k1 (atomic)' },
                { edge: 'g-r', reverse: true, note: 'allowed, 37 tokens left' },
                { edge: 'g-api' },
                { edge: 'api-db' },
                { edge: 'api-db', reverse: true },
                { edge: 'g-api', reverse: true },
                { edge: 'a-g', reverse: true, note: '200 + quota headers' },
              ],
            },
            {
              id: 'limited', name: 'Over limit', steps: [
                { edge: 'b-g', note: 'request #121 this minute' },
                { edge: 'g-r', note: 'bucket empty' },
                { edge: 'g-r', reverse: true, note: 'denied, next token in 0.6 s' },
                { edge: 'b-g', reverse: true, note: '429 Too Many Requests, Retry-After: 1 (backend never touched)' },
                { edge: 'g-m', note: 'count rejections per key; alert on spikes' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The gateway enforces per-key limits before traffic reaches the services, so rejected requests cost almost nothing. Bucket state lives in Redis so all three gateway replicas share one view of each key. Play both flows: the over-limit request is answered by the gateway alone. Note the second line of defense inside the API (concurrency limits and load shedding) and the **outbound** limiter that keeps calls to the payment provider within its quota.",
    ),
  },
  tradeoffs: md(
    "- **Token bucket**: the default for APIs: tolerates natural burstiness, simple state, easy `Retry-After`. Cost: bursts up to capacity hit the backend at once; choose capacity with the backend in mind.\n- **Leaky bucket / queue-based shaping**: when the downstream needs a smooth rate (a partner API with a strict per-second quota). Cost: added latency while requests wait.\n- **Fixed window**: when simplicity and cheap storage matter more than precision (coarse daily quotas). Cost: up to 2× bursts at boundaries.\n- **Sliding window log / counter**: when limits must be accurate (billing, security-sensitive endpoints). Cost: more memory (log) or a small approximation (counter).\n- **Where to enforce**: at the gateway for uniform, cheap rejection and one place to configure; in the service for limits that need domain knowledge (per-tenant plan, per-endpoint cost); in clients to stay inside third-party quotas. Most systems do more than one.\n- **Local vs shared state**: local buckets are fast and dependency-free but inaccurate across replicas; a shared store is accurate but adds latency and a failure mode. Fail open (allow) when the store is down if availability matters more than strictness; fail closed for abuse-sensitive endpoints like login.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
	"time"
)

// TokenBucket: holds up to burst tokens, refilled at rate tokens/second.
// Each request spends one token. The clock is injected for determinism.
type TokenBucket struct {
	rate, burst, tokens float64
	last                time.Time
	now                 func() time.Time
}

func NewTokenBucket(rate, burst float64, now func() time.Time) *TokenBucket {
	return &TokenBucket{rate: rate, burst: burst, tokens: burst, last: now(), now: now}
}

func (b *TokenBucket) refill() {
	t := b.now()
	b.tokens = min(b.burst, b.tokens+t.Sub(b.last).Seconds()*b.rate)
	b.last = t
}

// Allow reports whether a request may proceed and, if not, how long until
// one token will be available.
func (b *TokenBucket) Allow() (bool, time.Duration) {
	b.refill()
	if b.tokens >= 1 {
		b.tokens--
		return true, 0
	}
	wait := (1 - b.tokens) / b.rate
	return false, time.Duration(wait * float64(time.Second))
}

// Limiter keeps one bucket per client key.
type Limiter struct {
	mu      sync.Mutex
	buckets map[string]*TokenBucket
	rate    float64
	burst   float64
	now     func() time.Time
}

func (l *Limiter) Allow(key string) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	b, ok := l.buckets[key]
	if !ok {
		b = NewTokenBucket(l.rate, l.burst, l.now)
		l.buckets[key] = b
	}
	return b.Allow()
}

func RateLimit(l *Limiter, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := r.Header.Get("X-API-Key") // in production: an authenticated identity
		ok, wait := l.Allow(key)
		if !ok {
			secs := int(math.Ceil(wait.Seconds())) // Retry-After takes whole seconds
			w.Header().Set("Retry-After", strconv.Itoa(secs))
			http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// Clock is a fake clock; the mutex makes it safe to read from handlers.
type Clock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *Clock) Now() time.Time          { c.mu.Lock(); defer c.mu.Unlock(); return c.t }
func (c *Clock) Advance(d time.Duration) { c.mu.Lock(); c.t = c.t.Add(d); c.mu.Unlock() }

func main() {
	clock := &Clock{t: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)}

	b := NewTokenBucket(1, 3, clock.Now) // 1 req/s, bursts of 3
	for i := range 5 {
		ok, wait := b.Allow()
		fmt.Printf("t=0.0s req %d: %-5t wait %v\\n", i+1, ok, wait)
	}
	clock.Advance(1500 * time.Millisecond)
	for i := range 2 {
		ok, wait := b.Allow()
		fmt.Printf("t=1.5s req %d: %-5t wait %v\\n", i+6, ok, wait)
	}

	lim := &Limiter{buckets: map[string]*TokenBucket{}, rate: 0.5, burst: 2, now: clock.Now}
	api := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "ok") })
	srv := httptest.NewServer(RateLimit(lim, api))
	defer srv.Close()

	get := func(key string) {
		req, _ := http.NewRequest("GET", srv.URL+"/search", nil)
		req.Header.Set("X-API-Key", key)
		resp, err := srv.Client().Do(req)
		if err != nil {
			fmt.Println(err)
			return
		}
		resp.Body.Close()
		fmt.Printf("%s -> %d Retry-After=%q\\n", key, resp.StatusCode, resp.Header.Get("Retry-After"))
	}
	get("alice")
	get("alice")
	get("alice") // bucket empty: 429
	get("bob")   // separate bucket
	clock.Advance(2 * time.Second)
	get("alice") // one token refilled
}`,
    expectedOutput: `t=0.0s req 1: true  wait 0s
t=0.0s req 2: true  wait 0s
t=0.0s req 3: true  wait 0s
t=0.0s req 4: false wait 1s
t=0.0s req 5: false wait 1s
t=1.5s req 6: true  wait 0s
t=1.5s req 7: false wait 500ms
alice -> 200 Retry-After=""
alice -> 200 Retry-After=""
alice -> 429 Retry-After="2"
bob -> 200 Retry-After=""
alice -> 200 Retry-After=""`,
  },
  walkthrough: [
    { lines: [13, 23], text: "The bucket's whole state is four numbers and a clock function. It starts **full**, so a new client can burst immediately." },
    { lines: [25, 29], text: "Lazy refill: tokens earned since the last call are `elapsed seconds × rate`, capped at `burst`. No background goroutine or ticker is needed." },
    { lines: [31, 41], text: "`Allow` spends a token if one is available. Otherwise it computes how long until the bucket will hold one full token, `(1 − tokens) / rate`, which the HTTP layer turns into `Retry-After`." },
    { lines: [43, 61], text: "`Limiter` keeps one bucket per client key, created on first use, behind a mutex because handlers run concurrently. (Production code also evicts idle buckets so the map doesn't grow forever.)" },
    { lines: [63, 75], text: "The middleware: identify the client, ask the limiter, and on rejection send **429** with `Retry-After` in whole seconds, rounded **up** so a client that obeys it is never early." },
    { lines: [77, 84], text: "A fake clock that tests (and this program) advance explicitly. The mutex makes it safe to read from handler goroutines." },
    { lines: [86, 98], text: "Rate 1/s, burst 3: three immediate requests pass, the 4th and 5th are told to wait 1 s. After 1.5 s, 1.5 tokens have accumulated: one request passes and the next must wait the remaining 0.5 s." },
    { lines: [100, 121], text: "Over real HTTP on loopback with rate 0.5/s and burst 2: alice's third request gets **429** with `Retry-After: 2` (a token takes 2 s at 0.5/s); bob has his own bucket; after the fake clock advances 2 s, alice is allowed again." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'retries', nodes: 3 } },
    instructions: md(
      "**Simulation: a retry storm against a limit.**",
      "1. Send traffic slightly above a service's limit with clients that **retry immediately** on 429 or 503. Watch the total request rate: every rejection produces another request at once, so the rejected load multiplies and even in-limit clients start getting rejected.\n2. Make clients honor **Retry-After** and use **exponential backoff with jitter**. The request rate settles near the limit and successful throughput goes up.\n3. Synchronize the clients (all start at the same instant, no jitter). Observe waves: everyone retries together after the same delay. Jitter spreads them.",
      "**Try it in Go:** in the example, add a loop that calls `get(\"alice\")` 10 times without advancing the clock. Every call after the burst is rejected and costs a request. Then implement the client side: read `Retry-After`, `clock.Advance` by that many seconds, retry once, and count how many requests reached the server. AWS's article on [timeouts, retries and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) explains why jitter matters.",
    ),
  },
  production: md(
    "- **Publish the limits** in documentation and response headers so well-behaved clients can pace themselves; a surprise 429 is a support ticket.\n- **Choose keys carefully**: authenticated identity first; per-IP only for anonymous traffic, behind a trusted proxy chain (don't trust a client-supplied `X-Forwarded-For` blindly).\n- **Separate limits by cost**: an expensive search endpoint and a cheap health read shouldn't share one budget.\n- **Shared state**: Redis-backed buckets with atomic updates, per-key TTLs so idle keys expire, and a clear fail-open/fail-closed decision.\n- **Monitor**: 429 rate by key and endpoint, top limited clients, and how close big customers run to their limits. A sudden spike of 429s for everyone usually means a misconfiguration, not abuse.\n- **Client side**: your own outbound calls to third-party APIs need limiters too, plus retries that respect `Retry-After` with capped exponential backoff and jitter.\n- **Defense in depth**: rate limits per client, concurrency limits per client, and load shedding for the service as a whole.",
  ),
  mistakes: [
    {
      title: 'Multiplying a float by a Duration',
      wrong: `wait := (1 - b.tokens) / b.rate // float64 seconds
return false, wait * time.Second`,
      right: `wait := (1 - b.tokens) / b.rate
return false, time.Duration(wait * float64(time.Second))`,
      explanation: md(
        "`time.Duration` is an `int64` type; Go won't mix it with `float64` implicitly:",
        fence(`./main.go:10:7: invalid operation: wait * time.Second (mismatched types float64 and time.Duration)`, 'text'),
        "Convert `time.Second` to `float64`, multiply, then convert the result back. (Converting `wait` to `Duration` first would truncate 0.5 to 0.)",
      ),
    },
    {
      title: 'Setting Retry-After after writing the response',
      wrong: `http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
w.Header().Set("Retry-After", "2") // too late: headers already sent`,
      right: `w.Header().Set("Retry-After", "2")
http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)`,
      explanation: "Headers are sent with the status line. Once `WriteHeader` (called inside `http.Error`) has run, later header changes are silently ignored, and clients never learn when to retry.",
    },
    {
      title: 'Per-replica in-memory limits behind a load balancer',
      explanation: "With 5 replicas each allowing 100/min, a client can get up to 500/min, and the effective limit changes whenever you scale. Either share state (Redis), divide the limit by replica count and accept imprecision, or enforce at a single gateway layer.",
    },
    {
      title: 'Using time.Now() inside the limiter',
      explanation: "A limiter that calls `time.Now()` directly can only be tested with `time.Sleep`, which makes tests slow and flaky. Inject the clock (`now func() time.Time`, or `rate.Limiter.AllowN(t, n)` with an explicit time) so tests can move time precisely.",
    },
  ],
  bestPractices: [
    "Default to a token bucket per client identity; tune burst to what the backend can absorb at once.",
    "Reject early (at the gateway) with 429 and an honest, rounded-up Retry-After.",
    "Share limiter state across replicas when accuracy matters, and decide fail-open vs fail-closed explicitly.",
    "Inject the clock so limiters are tested deterministically.",
    "Pair client-side retries with Retry-After, capped exponential backoff and jitter.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'The same six request times through a fixed window (3 per 10 s window) and a token bucket (burst 3, refilling 0.3 tokens/s, full at t=0). What is printed?',
      code: `package main

import "fmt"

func main() {
	times := []float64{8, 9, 9.5, 10, 10.5, 11} // request times in seconds

	// Fixed window: at most 3 requests per 10-second window.
	counts := map[int]int{}
	fixed := 0
	for _, t := range times {
		w := int(t) / 10
		if counts[w] < 3 {
			counts[w]++
			fixed++
		}
	}

	// Token bucket: burst 3, refill 0.3 tokens/s (the same 3 per 10 s on average).
	tokens, last, bucket := 3.0, 0.0, 0
	for _, t := range times {
		tokens = min(3, tokens+(t-last)*0.3)
		last = t
		if tokens >= 1 {
			tokens--
			bucket++
		}
	}
	fmt.Println("fixed window allowed:", fixed)
	fmt.Println("token bucket allowed:", bucket)
}`,
      answer: `fixed window allowed: 6
token bucket allowed: 3`,
      explanation: "The fixed window resets at t=10, so three requests in window 0 (t=8, 9, 9.5) and three in window 1 (t=10, 10.5, 11) all pass: 6 requests in 3 seconds against a \"3 per 10 s\" limit. The token bucket spends its 3 tokens by t=9.5 and has only refilled to 0.9 by t=11, so it allows 3.",
    },
    {
      kind: 'mcq',
      prompt: 'A token bucket has rate 10 tokens/s and capacity 50. A client has been idle for an hour, then sends 80 requests at once. How many are allowed immediately?',
      options: ['10', '50', '80', '36,000'],
      answer: 1,
      explanation: "Tokens accumulate only up to the capacity, 50. The remaining 30 must wait for refills at 10/s.",
    },
    {
      kind: 'mcq',
      prompt: 'Which identity is the best rate-limit key for a public REST API used by business customers with API keys?',
      options: ['Client IP address', 'The API key (or the tenant it belongs to)', 'The User-Agent header', 'The request path'],
      answer: 1,
      explanation: "The API key identifies who is consuming the quota and is stable across IPs. IPs are shared behind NAT and easy to rotate; User-Agent is client-controlled.",
    },
    {
      kind: 'findbug',
      prompt: 'This token bucket lets a client that was idle for a long time send a huge burst. Which line is the bug?',
      code: `func (b *TokenBucket) Allow() bool {
	now := b.now()
	elapsed := now.Sub(b.last).Seconds()
	b.tokens = b.tokens + elapsed*b.rate
	b.last = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}`,
      bugLines: [4],
      explanation: "The refill is not capped. After an hour at 10 tokens/s the bucket holds 36,000 tokens. It must be `min(b.burst, b.tokens+elapsed*b.rate)`.",
    },
  ],
  exercises: [
    {
      id: 'b5-rate-token-bucket',
      title: 'TokenBucket.Allow with a fake clock',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Allow()` for a token bucket. The bucket starts full; `now` is injected.",
        "1. Add the tokens earned since `b.last` (`elapsed seconds × rate`), never exceeding `burst`, and set `b.last`.\n2. If at least one token is available, spend it and return `true`; otherwise return `false`.",
        "The tests use a fake clock: bursts, fractional refills that add up, and the cap after a long idle period.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// TokenBucket allows bursts of up to burst requests and a sustained rate of
// rate requests per second. now is injected so tests control time.
type TokenBucket struct {
	rate   float64 // tokens added per second
	burst  float64 // bucket capacity
	tokens float64
	last   time.Time
	now    func() time.Time
}

// NewTokenBucket starts with a full bucket.
func NewTokenBucket(rate, burst float64, now func() time.Time) *TokenBucket {
	return &TokenBucket{rate: rate, burst: burst, tokens: burst, last: now(), now: now}
}

// Allow adds the tokens earned since the last call (never exceeding burst),
// then spends one token if available.
func (b *TokenBucket) Allow() bool {
	// TODO: refill from elapsed time (capped at burst), then spend a token.
	return true
}

func main() {
	t := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	b := NewTokenBucket(1, 2, func() time.Time { return t })
	fmt.Println(b.Allow(), b.Allow(), b.Allow())
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

// TokenBucket allows bursts of up to burst requests and a sustained rate of
// rate requests per second. now is injected so tests control time.
type TokenBucket struct {
	rate   float64 // tokens added per second
	burst  float64 // bucket capacity
	tokens float64
	last   time.Time
	now    func() time.Time
}

// NewTokenBucket starts with a full bucket.
func NewTokenBucket(rate, burst float64, now func() time.Time) *TokenBucket {
	return &TokenBucket{rate: rate, burst: burst, tokens: burst, last: now(), now: now}
}

// Allow adds the tokens earned since the last call (never exceeding burst),
// then spends one token if available.
func (b *TokenBucket) Allow() bool {
	t := b.now()
	b.tokens = min(b.burst, b.tokens+t.Sub(b.last).Seconds()*b.rate)
	b.last = t
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

func main() {
	t := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	b := NewTokenBucket(1, 2, func() time.Time { return t })
	fmt.Println(b.Allow(), b.Allow(), b.Allow())
}`,
      hints: [
        "`t.Sub(b.last).Seconds()` gives the elapsed time as a `float64`.",
        "Use the built-in `min` (Go 1.21+) to cap at `b.burst`.",
        "Update `b.last` on every call, even when you return `false`, or the same elapsed time will be counted twice.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"testing"
	"time"
)

type fakeClock struct{ t time.Time }

func (c *fakeClock) now() time.Time          { return c.t }
func (c *fakeClock) advance(d time.Duration) { c.t = c.t.Add(d) }

func newClock() *fakeClock { return &fakeClock{t: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)} }

func allowN(b *TokenBucket, n int) (allowed int) {
	for range n {
		if b.Allow() {
			allowed++
		}
	}
	return allowed
}

func TestBurstThenDeny(t *testing.T) {
	c := newClock()
	b := NewTokenBucket(2, 5, c.now)
	if got := allowN(b, 8); got != 5 {
		t.Fatalf("allowed %d of 8 instant requests, want burst of 5", got)
	}
}

func TestRefillsAtRate(t *testing.T) {
	c := newClock()
	b := NewTokenBucket(2, 5, c.now) // 2 tokens per second
	allowN(b, 5)
	c.advance(500 * time.Millisecond) // +1 token
	if got := allowN(b, 3); got != 1 {
		t.Fatalf("after 500ms allowed %d, want 1", got)
	}
	c.advance(250 * time.Millisecond) // +0.5 token: not enough
	if b.Allow() {
		t.Fatal("allowed with only half a token")
	}
	c.advance(250 * time.Millisecond) // the half tokens add up to 1
	if !b.Allow() {
		t.Fatal("denied although fractional refills add up to one token")
	}
}

func TestNeverExceedsBurst(t *testing.T) {
	c := newClock()
	b := NewTokenBucket(10, 3, c.now)
	allowN(b, 3)
	c.advance(time.Hour) // a long idle period must not bank 36000 tokens
	if got := allowN(b, 10); got != 3 {
		t.Fatalf("after idling allowed %d, want 3 (capped at burst)", got)
	}
}` },
      expectedOutputDescription: 'Burst, refill-at-rate and cap tests all pass.',
    },
    {
      id: 'b5-rate-429-middleware',
      title: '429 middleware with Retry-After',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Write `RateLimit(allow, next)` middleware:",
        "- No `X-API-Key` header → `401 Unauthorized`; don't call `allow` or `next`.\n- `allow(key)` says no → `429 Too Many Requests` with a `Retry-After` header holding the wait in whole seconds **rounded up** (1.2 s → `2`, 10 ms → `1`); don't call `next`.\n- Otherwise call `next`.",
        "The tests drive the middleware through `httptest.NewRecorder` with stub `allow` functions.",
      ),
      starter: `package main

import (
	"fmt"
	"net/http"
	"time"
)

// AllowFunc decides whether the client identified by key may proceed; when
// it may not, wait says how long until it may retry.
type AllowFunc func(key string) (ok bool, wait time.Duration)

// RateLimit protects next:
//   - no X-API-Key header -> 401 Unauthorized (allow is not called)
//   - allow says no        -> 429 Too Many Requests with a Retry-After header
//     holding the wait in whole seconds, rounded UP (1.2s -> "2"), next not called
//   - otherwise            -> next handles the request
func RateLimit(allow AllowFunc, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// TODO: 401 without a key; 429 + Retry-After when allow says no.
		next.ServeHTTP(w, r)
	})
}

func main() {
	fmt.Println("run the tests")
}`,
      solution: `package main

import (
	"fmt"
	"math"
	"net/http"
	"strconv"
	"time"
)

// AllowFunc decides whether the client identified by key may proceed; when
// it may not, wait says how long until it may retry.
type AllowFunc func(key string) (ok bool, wait time.Duration)

// RateLimit protects next:
//   - no X-API-Key header -> 401 Unauthorized (allow is not called)
//   - allow says no        -> 429 Too Many Requests with a Retry-After header
//     holding the wait in whole seconds, rounded UP (1.2s -> "2"), next not called
//   - otherwise            -> next handles the request
func RateLimit(allow AllowFunc, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := r.Header.Get("X-API-Key")
		if key == "" {
			http.Error(w, "missing API key", http.StatusUnauthorized)
			return
		}
		ok, wait := allow(key)
		if !ok {
			w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(wait.Seconds()))))
			http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func main() {
	fmt.Println("run the tests")
}`,
      hints: [
        "`math.Ceil(wait.Seconds())` rounds up; `strconv.Itoa(int(...))` formats it.",
        "Set the header **before** calling `http.Error`, which writes the status line.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func serve(allow AllowFunc, key string) (*httptest.ResponseRecorder, int) {
	calls := 0
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		w.Write([]byte("ok"))
	})
	req := httptest.NewRequest("GET", "/search", nil)
	if key != "" {
		req.Header.Set("X-API-Key", key)
	}
	rec := httptest.NewRecorder()
	RateLimit(allow, next).ServeHTTP(rec, req)
	return rec, calls
}

func TestAllowed(t *testing.T) {
	rec, calls := serve(func(string) (bool, time.Duration) { return true, 0 }, "alice")
	if rec.Code != http.StatusOK || calls != 1 || rec.Body.String() != "ok" {
		t.Fatalf("status %d calls %d body %q; want 200, 1, ok", rec.Code, calls, rec.Body.String())
	}
}

func TestLimitedSets429AndRetryAfter(t *testing.T) {
	for _, tc := range []struct {
		wait time.Duration
		want string
	}{
		{1200 * time.Millisecond, "2"},
		{3 * time.Second, "3"},
		{10 * time.Millisecond, "1"},
	} {
		rec, calls := serve(func(string) (bool, time.Duration) { return false, tc.wait }, "alice")
		if rec.Code != http.StatusTooManyRequests {
			t.Fatalf("status = %d, want 429", rec.Code)
		}
		if got := rec.Header().Get("Retry-After"); got != tc.want {
			t.Fatalf("wait %v: Retry-After = %q, want %q", tc.wait, got, tc.want)
		}
		if calls != 0 {
			t.Fatal("next handler ran for a limited request")
		}
	}
}

func TestPassesKeyAndRequiresIt(t *testing.T) {
	var seen string
	allow := func(k string) (bool, time.Duration) { seen = k; return true, 0 }
	serve(allow, "bob")
	if seen != "bob" {
		t.Fatalf("allow got key %q, want bob", seen)
	}
	seen = "untouched"
	rec, calls := serve(allow, "")
	if rec.Code != http.StatusUnauthorized || calls != 0 || seen != "untouched" {
		t.Fatalf("no key: status %d calls %d allow-called=%t; want 401, 0, false", rec.Code, calls, seen != "untouched")
	}
}` },
      expectedOutputDescription: '401 without a key, 429 with a correct Retry-After when limited, pass-through otherwise.',
    },
  ],
  realWorld: md(
    "- **Stripe** describes the four kinds of limiters and load shedders it runs (including a per-user request rate limiter and a concurrent-requests limiter), that it uses the token bucket algorithm, and Redis for the shared state ([Scaling your API with rate limiters](https://stripe.com/blog/rate-limiters)).\n- **GitHub**'s REST API documents primary limits per hour with `x-ratelimit-*` headers, and secondary limits that return 403 or 429 with `retry-after` that clients must honor ([Rate limits for the REST API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)).\n- **Go**'s extended standard library ships a token bucket, `golang.org/x/time/rate`, with `Allow`, `Reserve` and `Wait` ([pkg.go.dev](https://pkg.go.dev/golang.org/x/time/rate)).\n- **Microsoft**'s architecture center describes using rate limiting on the client side to stay within a downstream service's throttling limits ([Rate Limiting pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/rate-limiting-pattern)).",
  ),
  goConnection: {
    lessons: ['l5-rate-limiting', 'l5-middleware-essentials', 'l3-middleware-pattern', 'l3-http-testing-handlers', 'l3-time-basics', 'l4-mutex', 'l2-methods-receivers', 'l7-reliability-overload'],
    note: md(
      "A limiter is a small stateful type with **pointer-receiver** methods guarded by a `sync.Mutex`; per-client state is a `map[string]*TokenBucket`. Time is `time.Time`/`time.Duration` with an **injected clock** for tests. Enforcement is **middleware**: `func(http.Handler) http.Handler` that sets `Retry-After` before writing `429`, tested with `httptest.NewRecorder`. In production Go you'd usually reach for `golang.org/x/time/rate` per key, or a Redis-backed limiter when replicas must share state.",
    ),
  },
  summary: [
    'Rate limits enforce per-client fairness, stop abuse, cap costs and protect backends; they complement load shedding.',
    'Token bucket = burst capacity + sustained refill rate, refilled lazily from elapsed time.',
    'Fixed windows allow 2× bursts at boundaries; sliding windows fix that at some cost.',
    'Reject with 429 and an accurate Retry-After; set headers before writing the status.',
    'Across replicas, share state or accept approximation; clients must back off with jitter.',
  ],
  furtherReading: [
    { title: 'RFC 6585 §4: 429 Too Many Requests', url: 'https://www.rfc-editor.org/rfc/rfc6585.html#section-4', kind: 'spec' },
    { title: 'Scaling your API with rate limiters (Stripe)', url: 'https://stripe.com/blog/rate-limiters', kind: 'blog' },
    { title: 'golang.org/x/time/rate', url: 'https://pkg.go.dev/golang.org/x/time/rate', kind: 'package' },
    { title: 'RateLimit header fields for HTTP (IETF draft)', url: 'https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/', kind: 'spec', note: 'Internet-Draft, work in progress' },
    { title: 'Timeouts, retries, and backoff with jitter (AWS)', url: 'https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/', kind: 'blog' },
  ],
	thinking: {
		model: 'A rate limiter is a bucket of tokens per client that refills at a steady rate: each request spends a token, the bucket size sets how big a burst is allowed, and the refill rate sets the long-run average. The design questions are who gets a bucket, where the bucket lives, and what you tell a client whose bucket is empty.',
		questions: [
			'What is being protected: fairness between clients, cost, a fragile backend, or abuse prevention?',
			'What identifies a client: API key, user, IP, tenant, and can it be spoofed?',
			'What burst size and sustained rate fit real usage?',
			'With many replicas, is the limit per replica or global, and how accurate must it be?',
			'What does a rejected client see, and will its retries make things worse?',
		],
		approach: [
			'Decide the goal and the key, then pick limits from observed traffic, with headroom.',
			'Use a token bucket (burst plus rate) unless you need a strict per-window count.',
			'Choose placement: at the gateway for coarse per-client limits, in the service for expensive operations.',
			'Share state across replicas (for example in Redis) when accuracy matters, or divide the limit by replica count when approximate is fine.',
			'Return 429 with an accurate `Retry-After`, and make clients back off with jitter.',
		],
		rulesOfThumb: [
			'Refill lazily from elapsed time when a request arrives; no background ticker needed.',
			'Fixed windows let a client send double the limit across a window boundary; sliding windows or token buckets do not.',
			'Inject the clock into the limiter so tests are fast and deterministic.',
			'Rate limits protect against one noisy client; load shedding protects against everyone at once. You usually need both.',
		],
		misconceptions: [
			{ myth: 'A per-instance in-memory limiter enforces the limit for the whole service.', reality: 'Behind a load balancer with N replicas, a client can get up to N times the limit unless state is shared or the limit is divided.' },
		],
		models: ['blast-radius', 'think-like-an-attacker', 'where-is-the-state'],
	},
}
