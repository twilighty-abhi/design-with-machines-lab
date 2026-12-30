import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l5c.ts'

export const lesson: Lesson = {
  id: 'l5-rate-limiting',
  moduleId: 'l5-m26-rate-limiting',
  title: 'Rate limiting middleware',
  minutes: 14,
  glossary: ['sd-rate-limiting', 'sd-token-bucket', 'middleware', 'sd-sliding-window', 'sd-load-shedding'],
  objectives: [
    'Explain the token bucket: a refill rate for the average and a capacity for bursts',
    'Write per-client rate-limiting middleware that answers 429 with Retry-After',
    'Use golang.org/x/time/rate and clean up limiters for clients that went away',
    'Identify clients correctly behind proxies, and know when you need a shared (Redis) limit',
    'Distinguish rate limiting from load shedding',
  ],
  skills: ['backend', 'concurrency'],
  intro: md(
    "A rate limiter decides, per request, whether a client has used up its allowance. It protects your service from abusive or buggy clients (a retry loop gone wild), keeps one tenant from starving the others, and caps your bill for expensive downstream calls.",
    "The workhorse algorithm is the **token bucket**: each client has a bucket that refills at a steady rate up to a maximum, and each request spends one token. It allows short bursts (a page that loads ten assets at once) while enforcing an average. In Go you wrap it in **middleware**, keep one bucket per client key, and reject over-limit requests with `429 Too Many Requests` and a `Retry-After` header.",
  ),
  analogy: md(
    "A token bucket is an arcade card that gets one free credit per second, up to a maximum of three stored credits. Arrive after a coffee break and you can play three games in a row; after that you play at most one game a second. Nobody gets more than the long-run rate, but short bursts are fine. The arcade keeps one card per customer, and throws away cards of customers who haven't been seen for a while, because a fresh card would be full anyway.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /api/items', 'POST /api/items'],
        middleware: ['logging', 'ratelimit'],
        withDB: true,
      },
    },
    caption: md(
      "A request passes `logging`, then the `ratelimit` middleware, before it reaches the mux. When the client's bucket has a token, the middleware calls `next.ServeHTTP` like any other layer. When it does not, the middleware writes `429` with `Retry-After` and returns **without** calling `next`, so the handler and the database are never touched. Timings and data in the simulation are illustrative.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concept', props: { concept: 'token-bucket' } },
      caption: md(
        "Compare the token bucket with the leaky bucket, fixed window and sliding window algorithms under steady, bursty and spiky traffic. Watch the **window edge** pattern: a fixed window lets a client send twice its limit across a window boundary, which the token bucket does not. Conceptual simulation; assumptions are listed with it.",
      ),
    },
  ],
  internals: md(
    "### The token bucket",
    "State per client: `tokens` (a float) and `last` (when it was updated). On each request, add `elapsed × rate` tokens, cap at `burst`, then spend one if `tokens >= 1`. No background timer is needed; refill is computed lazily from the clock. If the request is denied, the time until the next token is `(1 - tokens) / rate`, which becomes the `Retry-After` value (in whole seconds, rounded up).",
    "### golang.org/x/time/rate",
    "The Go team's extended package implements exactly this, safe for concurrent use:",
    fence(`lim := rate.NewLimiter(rate.Every(100*time.Millisecond), 20) // 10 tokens/s, burst 20

if !lim.Allow() { // non-blocking: take a token now or report false
	http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
	return
}

// Or wait for a token (for outgoing calls you want to pace, not reject):
if err := lim.Wait(ctx); err != nil {
	return err // ctx ended, or the wait would exceed ctx's deadline
}

// Or reserve one and learn the delay (useful for Retry-After):
res := lim.Reserve()
delay := res.Delay()
res.Cancel() // give the token back if you won't proceed`),
    "Use `Allow` in inbound middleware (reject fast) and `Wait` to pace your own calls to a third-party API.",
    "### Per-client limiters and cleanup",
    "One limiter for the whole server limits everyone together. Per-client limits need a `map[key]*limiter` guarded by a mutex. Without cleanup that map grows with every IP address ever seen. Record `lastSeen` per entry and periodically delete entries idle longer than the time needed to refill completely (`burst / rate`); recreating them later is equivalent, because a new bucket starts full.",
    "### Choosing the key",
    "`r.RemoteAddr` is the TCP peer. Behind a load balancer that is the load balancer, so every user shares one bucket. Use the client IP your **trusted** proxy puts in `X-Forwarded-For` (take the entry added by your own proxy, not the left-most value, which the client can forge), or better, key by authenticated user or API key.",
    "### One instance or many",
    "An in-memory limiter allows `N × limit` when you run N instances behind a round-robin balancer. That is often acceptable (set the per-instance limit to `limit / N`). When the limit must be exact across instances (billing, abuse), keep counters in Redis: a fixed-window `INCR` plus `EXPIRE` in a transaction, or a token bucket implemented in a Lua script so the read-modify-write is atomic.",
  ),
  deepDive: md(
    "### Load shedding is different",
    "Rate limiting is about **fairness per client**. Load shedding protects the **server** regardless of who is asking: cap concurrent in-flight requests and fail fast with `503` when full.",
    fence(`func shed(max int, next http.Handler) http.Handler {
	sem := make(chan struct{}, max)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case sem <- struct{}{}:
			defer func() { <-sem }()
			next.ServeHTTP(w, r)
		default:
			http.Error(w, "server busy", http.StatusServiceUnavailable)
		}
	})
}`),
    "### Response headers",
    "`Retry-After` is defined by RFC 9110 (seconds or an HTTP date). Many APIs also send `RateLimit-*` headers describing quota and remaining requests, based on IETF drafts; pick one convention and document it in your API docs.",
    "### Algorithms at a glance",
    "- **Token bucket**: average rate plus bursts; tiny state. The default choice.\n- **Leaky bucket (queue)**: smooths output to a fixed rate by queueing; adds latency.\n- **Fixed window counter**: simplest with Redis `INCR`; allows up to 2× at window edges.\n- **Sliding window**: fixes the edge burst at the cost of more state or approximation.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
	"time"
)

// bucket is a token bucket: it refills at rate tokens/second up to burst.
type bucket struct {
	tokens float64
	last   time.Time
}

type Limiter struct {
	mu      sync.Mutex
	rate    float64 // tokens per second
	burst   float64
	now     func() time.Time
	buckets map[string]*bucket
}

func NewLimiter(rate, burst float64, now func() time.Time) *Limiter {
	return &Limiter{rate: rate, burst: burst, now: now, buckets: map[string]*bucket{}}
}

// Allow takes a token from key's bucket, or reports how long until one is available.
func (l *Limiter) Allow(key string) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	b, ok := l.buckets[key]
	if !ok {
		b = &bucket{tokens: l.burst, last: now} // new clients start full
		l.buckets[key] = b
	}
	b.tokens = math.Min(l.burst, b.tokens+now.Sub(b.last).Seconds()*l.rate)
	b.last = now
	if b.tokens >= 1 {
		b.tokens--
		return true, 0
	}
	return false, time.Duration((1 - b.tokens) / l.rate * float64(time.Second))
}

// Cleanup forgets buckets idle for longer than idle (they would be full anyway).
func (l *Limiter) Cleanup(idle time.Duration) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	n := 0
	for k, b := range l.buckets {
		if l.now().Sub(b.last) > idle {
			delete(l.buckets, k)
			n++
		}
	}
	return n
}

func (l *Limiter) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ip, _, err := net.SplitHostPort(r.RemoteAddr)
		if err != nil {
			ip = r.RemoteAddr
		}
		ok, wait := l.Allow(ip)
		if !ok {
			w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(wait.Seconds()))))
			http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func main() {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	lim := NewLimiter(1, 3, func() time.Time { return now }) // 1 req/s, bursts of 3
	h := lim.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintln(w, "ok")
	}))

	send := func(ip string) string {
		req := httptest.NewRequest("GET", "/api/items", nil)
		req.RemoteAddr = ip + ":51000"
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if ra := rec.Header().Get("Retry-After"); ra != "" {
			return fmt.Sprintf("%d (Retry-After %s)", rec.Code, ra)
		}
		return strconv.Itoa(rec.Code)
	}

	for i := 1; i <= 5; i++ {
		fmt.Println("t=0s   A", i, send("203.0.113.7"))
	}
	fmt.Println("t=0s   B 1", send("198.51.100.2"))

	now = now.Add(1500 * time.Millisecond)
	fmt.Println("t=1.5s A 6", send("203.0.113.7"))
	fmt.Println("t=1.5s A 7", send("203.0.113.7"))

	now = now.Add(10 * time.Minute)
	fmt.Println("idle buckets removed:", lim.Cleanup(5*time.Minute))
}`,
    expectedOutput: `t=0s   A 1 200
t=0s   A 2 200
t=0s   A 3 200
t=0s   A 4 429 (Retry-After 1)
t=0s   A 5 429 (Retry-After 1)
t=0s   B 1 200
t=1.5s A 6 200
t=1.5s A 7 429 (Retry-After 1)
idle buckets removed: 2`,
  },
  walkthrough: [
    { lines: [14, 30], text: "One bucket per client key, in a map guarded by a mutex because middleware runs on many request goroutines at once. The clock is injected so the example can move time deterministically." },
    { lines: [32, 49], text: "Lazy refill: add `elapsed × rate` tokens, cap at `burst`, spend one if available. When denied, compute how long until one whole token exists. New clients start with a full bucket." },
    { lines: [51, 63], text: "`Cleanup` deletes buckets idle longer than `idle`. A long-idle bucket is full, which is exactly what a new bucket would be, so forgetting it changes nothing for the client but bounds memory." },
    { lines: [65, 79], text: "The middleware keys by IP (from `RemoteAddr`, without the port). Over the limit it sets `Retry-After` (rounded up to whole seconds), writes `429` and **returns** without calling `next`." },
    { lines: [99, 102], text: "Client A bursts 5 requests at t=0: the burst of 3 passes, the next two get 429. Client B has its own bucket and is unaffected." },
    { lines: [104, 109], text: "1.5 s later A has regained 1.5 tokens: one request passes, the next is denied (0.5 tokens left, so 0.5 s to wait, rounded up to 1). After 10 idle minutes both buckets are cleaned up." },
  ],
  mistakes: [
    {
      title: 'Keying by RemoteAddr behind a load balancer',
      wrong: `ip, _, _ := net.SplitHostPort(r.RemoteAddr) // always the load balancer's IP
ok, _ := lim.Allow(ip)`,
      right: `// Behind a trusted proxy: use the address it appended to X-Forwarded-For,
// or better, the authenticated user or API key.
key := userIDFromContext(r.Context())
ok, _ := lim.Allow(key)`,
      explanation: "Every request arrives from the proxy, so all users share one bucket and the whole service is throttled together. Conversely, trusting the client-supplied left-most `X-Forwarded-For` lets attackers pick a new \"IP\" per request and bypass the limit.",
    },
    {
      title: 'A per-client map that is never cleaned up',
      wrong: `var limiters = map[string]*rate.Limiter{} // one per IP, forever`,
      right: `type entry struct {
	lim      *rate.Limiter
	lastSeen time.Time
}
// ...and a janitor goroutine that deletes entries idle for > burst/rate.`,
      explanation: "Every distinct IP adds an entry. Over weeks, or during a scan from many addresses, memory grows without bound. Track last use and delete idle entries.",
    },
    {
      title: 'Forgetting to return after writing 429',
      wrong: `if !lim.Allow() {
	http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
}
next.ServeHTTP(w, r)`,
      right: `if !lim.Allow() {
	http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
	return
}
next.ServeHTTP(w, r)`,
      explanation: "`http.Error` writes a response but does not stop the function. The handler still runs and does all its work (its output is appended after the 429 body, and if it sets a status the server logs `http: superfluous response.WriteHeader call`), so the limiter protects nothing.",
    },
  ],
  bestPractices: [
    "Use a token bucket (`golang.org/x/time/rate` or your own) with an explicit rate and burst per client class.",
    "Reject with `429 Too Many Requests` and `Retry-After`, and return without calling the next handler.",
    "Key by authenticated identity where possible; when keying by IP, only trust forwarding headers set by your own proxy.",
    "Clean up idle per-client limiters, and remember in-memory limits multiply by instance count.",
    "Add load shedding (a concurrency cap returning 503) as a separate, server-wide guard.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A token bucket has rate 5 tokens/s and burst 10. A client idle for a minute sends 30 requests instantly. How many are allowed immediately?',
      options: ['5', '10', '30', '300'],
      answer: 1,
      explanation: "The bucket refills to at most its capacity (10), however long it was idle. The remaining 20 are denied until tokens accumulate at 5 per second.",
    },
    {
      kind: 'predict',
      prompt: 'Using the lazy refill formula with rate 2/s and burst 2. What is printed?',
      code: `package main

import "fmt"

func main() {
	const rate, burst = 2.0, 2.0
	tokens := burst
	last := 0.0
	for _, at := range []float64{0, 0, 0, 0.25, 0.5, 5} {
		tokens = min(burst, tokens+(at-last)*rate)
		last = at
		if tokens >= 1 {
			tokens--
			fmt.Print("Y")
		} else {
			fmt.Print("n")
		}
	}
	fmt.Println()
}`,
      answer: 'YYnnYY',
      explanation: "Two tokens allow the first two requests at t=0; the third finds 0. At 0.25 s there is 0.5 (deny); at 0.5 s there is 1.0 (allow). By 5 s the bucket is full again (capped at 2).",
    },
    {
      kind: 'findbug',
      prompt: 'Over-limit clients still reach the handler. Click the line that needs fixing (or after which something is missing).',
      code: `func (l *Limiter) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if ok, wait := l.Allow(clientKey(r)); !ok {
			w.Header().Set("Retry-After", retryAfter(wait))
			http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
		}
		next.ServeHTTP(w, r)
	})
}`,
      bugLines: [5],
      explanation: "After writing the 429 the middleware falls through to `next.ServeHTTP`. Add `return` right after `http.Error`.",
    },
    {
      kind: 'mcq',
      prompt: 'You run 4 instances behind a round-robin load balancer, each with an in-memory limit of 100 requests/minute per user. Roughly what limit does a user actually get?',
      options: ['25/min', '100/min', 'About 400/min', 'Unlimited'],
      answer: 2,
      explanation: "Each instance only sees its share of the traffic, so the effective limit is about the sum. Divide the per-instance limit, or use a shared counter in Redis for an exact global limit.",
    },
  ],
  exercises: [
    {
      id: 'l5-rate-limiting-ex1',
      title: 'Implement a token bucket',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Complete `Bucket.Allow(now)`. The bucket starts **full** (`Burst` tokens) on the first call. On every call:",
        "1. Add `seconds since last call × Rate` tokens, but never exceed `Burst`.\n2. Remember `now` as the last update time.\n3. If at least one token is available, spend it and return `true`; otherwise return `false`.",
        "The time is passed in, so the tests use exact timestamps instead of sleeping. The starter spends tokens but never refills.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// Bucket is a token bucket. It holds at most Burst tokens and gains Rate
// tokens per second. Each allowed request spends one token.
type Bucket struct {
	Rate  float64
	Burst float64

	tokens  float64
	last    time.Time
	started bool
}

// Allow reports whether a request arriving at now may proceed.
func (b *Bucket) Allow(now time.Time) bool {
	// TODO: refill tokens for the time since b.last (capped at Burst),
	// then spend one token if available. This version never refills.
	if !b.started {
		b.tokens, b.started = b.Burst, true
	}
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

func main() {
	t0 := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	b := &Bucket{Rate: 1, Burst: 2}
	fmt.Println(b.Allow(t0), b.Allow(t0), b.Allow(t0))
	fmt.Println(b.Allow(t0.Add(time.Second)))
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

// Bucket is a token bucket. It holds at most Burst tokens and gains Rate
// tokens per second. Each allowed request spends one token.
type Bucket struct {
	Rate  float64
	Burst float64

	tokens  float64
	last    time.Time
	started bool
}

// Allow reports whether a request arriving at now may proceed.
func (b *Bucket) Allow(now time.Time) bool {
	if !b.started {
		b.tokens, b.last, b.started = b.Burst, now, true // start full
	}
	b.tokens += now.Sub(b.last).Seconds() * b.Rate
	if b.tokens > b.Burst {
		b.tokens = b.Burst
	}
	b.last = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

func main() {
	t0 := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	b := &Bucket{Rate: 1, Burst: 2}
	fmt.Println(b.Allow(t0), b.Allow(t0), b.Allow(t0))
	fmt.Println(b.Allow(t0.Add(time.Second)))
}`,
      hints: [
        "`now.Sub(b.last).Seconds()` gives the elapsed seconds as a float64.",
        "Cap after adding: `if b.tokens > b.Burst { b.tokens = b.Burst }` (or use the `min` builtin).",
        "Update `b.last = now` on every call, allowed or not, or you will add the same elapsed time twice.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"testing"
	"time"
)

var t0 = time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)

func allowN(b *Bucket, at time.Time, n int) int {
	ok := 0
	for range n {
		if b.Allow(at) {
			ok++
		}
	}
	return ok
}

func TestBurstThenDeny(t *testing.T) {
	b := &Bucket{Rate: 2, Burst: 4}
	if got := allowN(b, t0, 6); got != 4 {
		t.Fatalf("at t0, %d of 6 requests allowed, want 4 (the burst)", got)
	}
}

func TestRefillsAtRate(t *testing.T) {
	b := &Bucket{Rate: 2, Burst: 4}
	allowN(b, t0, 4) // empty the bucket
	if b.Allow(t0.Add(250 * time.Millisecond)) {
		t.Fatal("after 250ms at 2 tokens/s only half a token has accumulated: want deny")
	}
	if !b.Allow(t0.Add(500 * time.Millisecond)) {
		t.Fatal("after 500ms at 2 tokens/s one token is available: want allow")
	}
	if b.Allow(t0.Add(500 * time.Millisecond)) {
		t.Fatal("that token was just spent: want deny")
	}
}

func TestCapacityIsCapped(t *testing.T) {
	b := &Bucket{Rate: 2, Burst: 4}
	allowN(b, t0, 4)
	later := t0.Add(time.Hour) // would be 7200 tokens without the cap
	if got := allowN(b, later, 10); got != 4 {
		t.Fatalf("after an idle hour, %d of 10 allowed, want 4 (Burst caps the bucket)", got)
	}
}

func TestSteadyRate(t *testing.T) {
	b := &Bucket{Rate: 10, Burst: 1}
	ok := 0
	for i := range 100 { // one request every 50ms for 5s: 20 per second offered
		if b.Allow(t0.Add(time.Duration(i) * 50 * time.Millisecond)) {
			ok++
		}
	}
	if ok != 50 {
		t.Fatalf("%d of 100 allowed, want 50 (10/s for 5s)", ok)
	}
}` },
      expectedOutputDescription: 'All four tests pass: burst, refill rate, capacity cap and a steady 10/s rate.',
    },
  ],
  summary: [
    'A token bucket refills at a fixed rate up to a burst capacity; each request spends a token.',
    'Refill lazily from elapsed time; no timers needed. Denied requests get 429 with Retry-After.',
    'golang.org/x/time/rate provides Allow, Wait and Reserve on a concurrency-safe limiter.',
    'Keep one limiter per client key, clean up idle ones, and choose the key carefully behind proxies.',
    'In-memory limits are per instance; use Redis for exact global limits. Load shedding (503) is a separate guard.',
  ],
  furtherReading: [
    { title: 'golang.org/x/time/rate', url: 'https://pkg.go.dev/golang.org/x/time/rate', kind: 'package' },
    { title: 'RFC 6585: 429 Too Many Requests', url: 'https://www.rfc-editor.org/rfc/rfc6585#section-4', kind: 'spec' },
    { title: 'RFC 9110: Retry-After', url: 'https://www.rfc-editor.org/rfc/rfc9110#field.retry-after', kind: 'spec' },
    { title: 'Go wiki: Rate Limiting', url: 'https://go.dev/wiki/RateLimiting', kind: 'official' },
  ],
  thinking: {
    model:
      'A rate limiter is a bucket of tokens per client: it refills at a steady rate (the allowed average) and holds a fixed number (the allowed burst). Rate limiting answers "is this client using more than its share?", which is a different question from "is the server overloaded?".',
    questions: [
      'What am I protecting: the server, a downstream dependency, or fairness between clients?',
      'Who is "a client" here, and can that key be spoofed or shared (proxies, NAT)?',
      'What average rate and burst does a legitimate client need?',
      'Does the limit need to hold across all replicas, or per instance is fine?',
      'What does a limited client see, and does it know when to retry?',
    ],
    approach: [
      'Pick the key: authenticated user or API key first, IP only for anonymous traffic, read from a trusted proxy header.',
      'Set rate and burst from real traffic, with headroom for legitimate spikes.',
      'Answer 429 with Retry-After, and return immediately.',
      'Keep one limiter per key, evicting idle ones, so memory stays bounded.',
      'Use a shared store when exact global limits matter, and add load shedding separately for overload.',
    ],
    rulesOfThumb: [
      'Behind a load balancer, RemoteAddr is the balancer; trust forwarded headers only from your own proxies.',
      'Per-instance limits multiply by the number of replicas; account for that or share state.',
      'Rate limits protect fairness; load shedding (503) protects survival. You usually need both.',
    ],
    misconceptions: [
      {
        myth: 'A rate limiter keeps the server from being overloaded.',
        reality: 'It caps each client, but many clients each under their limit can still overload you; that is load shedding\'s job.',
      },
    ],
    models: ['think-like-an-attacker', 'everything-is-a-queue', 'name-the-tradeoff'],
  },
}
