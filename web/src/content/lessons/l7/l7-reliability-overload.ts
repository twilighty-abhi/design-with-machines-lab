import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7d.ts'

export const lesson: Lesson = {
  id: 'l7-reliability-overload',
  moduleId: 'l7-m27-reliability',
  title: 'Surviving overload',
  minutes: 14,
  glossary: ['sd-load-shedding', 'sd-admission-control', 'sd-backpressure', 'sd-goodput', 'sd-graceful-degradation', 'semaphore'],
  objectives: [
    'Explain why an overloaded server with unbounded queues serves nobody (congestive collapse)',
    'Implement load shedding as HTTP middleware with a concurrency limit and 503 + Retry-After',
    'Apply backpressure and deadlines so work that cannot finish in time is not started',
    'Degrade gracefully by shedding low-priority work first and falling back to cheaper answers',
  ],
  skills: ['reliability', 'backend', 'concurrency'],
  intro: md(
    "Every service has a capacity. When offered load exceeds it, something has to give. If nothing is designed to give, the queue does: requests pile up in accept queues, goroutines and connection pools, latency rises until clients time out, clients **retry**, load rises further, and the server ends up spending all its effort on requests whose callers have already given up. Throughput of *useful* work falls toward zero. This is congestive collapse, and it is how a 20% traffic spike becomes a full outage.",
    "The cure is to decide in advance what to drop. **Load shedding** rejects excess requests quickly and cheaply (a fast 503 costs microseconds). **Backpressure** pushes the \"slow down\" signal back to the sender. **Deadlines** stop work nobody is waiting for. **Graceful degradation** serves a cheaper answer or drops optional features instead of failing entirely. Go makes all four straightforward: a buffered channel is a concurrency limit, `context` carries deadlines, and middleware wraps it all around your handlers.",
  ),
  analogy: md(
    "A restaurant with 40 seats that seats everybody who walks in, at tables that don't exist, ends up with 200 people waiting, cold food and nobody served well. A good host says \"we're full, about 20 minutes\" at the door (load shedding with Retry-After), keeps a table for reservations (priority), and offers the short menu when the kitchen is slammed (graceful degradation).",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'queue-backpressure' } },
    caption: md(
      "Simulated overload (a model with documented queueing assumptions): a server that can do 100 req/s receives 120 req/s and clients time out after 1 s. With an unbounded queue every request waits longer and longer, so eventually almost all of them time out: goodput collapses. Bounding the queue (shedding the excess) keeps goodput near capacity and latency low for the requests that are accepted.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'db', props: { scenario: 'pool', maxOpen: 4 } },
      caption: md(
        "Conceptual simulation of a `database/sql` pool under load. When all connections are busy, new queries wait for a free connection. That wait is a hidden, unbounded queue: protect it with context deadlines on every query and watch `sql.DBStats.WaitCount` and `WaitDuration` as saturation signals.",
      ),
    },
  ],
  internals: md(
    "### Where queues hide in a Go service",
    "- The kernel's TCP accept queue, before `net/http` even sees a connection.\n- One goroutine per connection/request in `net/http`: there is **no built-in limit** on concurrent handlers.\n- Connection pools (`database/sql`, `http.Transport`): callers block waiting for a free connection.\n- Channels and worker pools you build yourself.",
    "Each is fine at normal load and a problem at overload, because waiting requests consume memory and still hold their callers' timeouts ticking. The goal is to make the **first** queue bounded and fast-failing, so the later ones never fill.",
    "### Load shedding",
    "The simplest effective shedder is a concurrency limit: allow N requests in flight, reject the rest immediately with `503 Service Unavailable` and a `Retry-After` header. A buffered channel of capacity N with a non-blocking send (`select` with `default`) is exactly that. Why concurrency rather than request rate? By Little's law, in-flight = throughput × latency, so a concurrency limit automatically tightens when requests get slower, which is precisely when the server is struggling. Adaptive limiters go further and adjust N from observed latency.",
    "### Backpressure and deadlines",
    "Backpressure means the slowdown signal reaches the producer: a bounded channel blocks the sender, a 503 or `429 Too Many Requests` tells a client to back off. Deadlines complete the picture: propagate `r.Context()` into every downstream call, and check `ctx.Err()` before starting expensive work. A request whose client gave up 2 seconds ago should not run a 3-second query.",
    fence(`func (s *Server) report(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 800*time.Millisecond)
	defer cancel()
	rows, err := s.db.QueryContext(ctx, reportSQL) // gives up waiting for a pool connection too
	if errors.Is(err, context.DeadlineExceeded) {
		http.Error(w, "report timed out", http.StatusServiceUnavailable)
		return
	}
	// ...
}`),
    "### Rate limiting is different",
    "A rate limiter (token bucket, `golang.org/x/time/rate`) enforces a *policy*: this client may make 100 requests per second. Load shedding protects *capacity*: whatever the clients are entitled to, this server can only do so much right now. Production services usually need both: per-client rate limits for fairness, and a global shedder for survival.",
  ),
  deepDive: md(
    "### Graceful degradation",
    "Plan which parts of a response are optional. A product page without personalized recommendations is still a product page; a search result from a 30-second-old cache is better than a timeout. Under pressure: skip optional downstream calls, serve stale cached data, lower result counts or image quality, disable expensive features via a flag. Make these decisions explicit in code (`if overloaded { ... }`) and visible in metrics, so degraded mode is a known state rather than an accident.",
    "### Prioritization",
    "Not all requests are equal. Health checks, payment confirmations and requests from internal control planes may deserve reserved capacity, while batch exports and prefetches can be shed first. The exercise implements this with reserved slots. Beware of shedding health checks: an orchestrator that sees failing readiness probes removes the instance, moving its load to the others and making things worse.",
    "### Retries amplify overload",
    "Each layer that retries three times multiplies load by up to four at that layer; three layers deep that is up to 64×. Use retry budgets (retry at most, say, 10% extra traffic), exponential backoff with jitter, and honor `Retry-After`. Never retry a 503 that says the server is overloaded without backing off.",
    "### Circuit breakers",
    "On the client side, a circuit breaker stops calling a dependency that is failing, for a cool-down period, then probes it carefully. It sheds load *for* the struggling dependency and fails fast for your own callers. The lesson [Resilient clients](/lesson/l7-communication-resilience) implements one.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
)

// shed rejects requests immediately with 503 when \`limit\` requests are
// already in flight, instead of letting them queue without bound.
func shed(limit int, next http.Handler) http.Handler {
	sem := make(chan struct{}, limit)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case sem <- struct{}{}:
			defer func() { <-sem }()
			next.ServeHTTP(w, r)
		default:
			w.Header().Set("Retry-After", "1")
			http.Error(w, "overloaded, retry later", http.StatusServiceUnavailable)
		}
	})
}

func main() {
	entered := make(chan struct{}, 10)
	release := make(chan struct{})
	slow := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		entered <- struct{}{}
		<-release // simulate slow work until released
		fmt.Fprintln(w, "ok")
	})
	h := shed(2, slow)

	call := func() *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("GET", "/report", nil))
		return rec
	}

	// Two requests occupy both slots.
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() { call() })
	}
	<-entered
	<-entered

	// Further requests are shed instantly instead of piling up.
	for i := range 3 {
		rec := call()
		fmt.Println("extra", i, rec.Code, rec.Header().Get("Retry-After"))
	}

	close(release) // the slow work finishes
	wg.Wait()
	rec := call()
	fmt.Println("after recovery:", rec.Code, strings.TrimSpace(rec.Body.String()))
}`,
    expectedOutput: `extra 0 503 1
extra 1 503 1
extra 2 503 1
after recovery: 200 ok`,
  },
  walkthrough: [
    { lines: [13, 14], text: "The shedder is middleware: it wraps any `http.Handler`. A buffered channel with capacity `limit` is a counting semaphore of in-flight requests." },
    { lines: [16, 19], text: "`select` tries to put a token in the channel. If there is room, the request is admitted, and the deferred receive frees the slot when the handler returns (even if it panics and the server recovers)." },
    { lines: [20, 23], text: "The `default` case runs when the channel is full: no waiting at all. The client gets a cheap 503 with `Retry-After: 1`, a hint to back off for one second." },
    { lines: [28, 35], text: "The test handler signals `entered` and then blocks until `release` is closed, standing in for slow work like a heavy database query. The limit is 2." },
    { lines: [43, 49], text: "Two concurrent requests take both slots. Waiting on `entered` twice guarantees both are inside the handler, which keeps the demo deterministic." },
    { lines: [51, 55], text: "Three more requests arrive and are shed instantly with 503. Without the shedder they would be three more goroutines stuck in the slow path, and at real scale thousands." },
    { lines: [57, 60], text: "When the slow work finishes, slots are released and new requests succeed: the server recovers by itself as soon as load drops, because it never accumulated a backlog." },
  ],
  mistakes: [
    {
      title: 'An unbounded queue in front of the workers',
      wrong: `jobs := make(chan Job, 1_000_000) // "big enough"

func enqueue(w http.ResponseWriter, r *http.Request) {
	jobs <- parse(r) // accepted, but will it run before the client times out?
	w.WriteHeader(http.StatusAccepted)
}`,
      right: `jobs := make(chan Job, 100) // sized to what workers clear within the latency budget

func enqueue(w http.ResponseWriter, r *http.Request) {
	select {
	case jobs <- parse(r):
		w.WriteHeader(http.StatusAccepted)
	default:
		w.Header().Set("Retry-After", "5")
		http.Error(w, "queue full", http.StatusServiceUnavailable)
	}
}`,
      explanation: "A huge buffer only converts overload into latency and memory use. Work accepted into a queue that takes ten minutes to drain is work whose callers gave up long ago. Size queues by time (\"how many jobs can we finish within the deadline?\") and reject beyond that.",
    },
    {
      title: 'Ignoring the request context in slow paths',
      wrong: `rows, err := db.Query(reportSQL) // no context: runs to completion even if the client left`,
      right: `rows, err := db.QueryContext(r.Context(), reportSQL)`,
      explanation: "When a client disconnects or times out, `net/http` cancels `r.Context()`. Without passing it down, the query (and its pool connection) stays busy for nothing. Under overload this is the difference between recovering and collapsing.",
    },
    {
      title: 'Shedding with an error that clients retry immediately',
      explanation: "Returning `500` (or 503 without `Retry-After`) to clients that retry instantly turns load shedding into a retry storm. Use `503` or `429` with `Retry-After`, and make sure your own clients use backoff with jitter and a retry budget.",
    },
  ],
  bestPractices: [
    "Put a concurrency limit in front of expensive handlers and reject excess immediately with 503 + Retry-After.",
    "Bound every queue by time, not by \"big enough\"; propagate `r.Context()` into every downstream call.",
    "Reserve capacity for critical traffic and shed optional work first; never starve health checks.",
    "Design explicit degraded modes (stale cache, fewer features) and expose them as metrics.",
    "Limit retries with budgets and backoff so clients don't amplify overload.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A service handles 1,000 req/s at 50 ms average latency. By Little\'s law, about how many requests are in flight? And what happens to that number if latency rises to 500 ms at the same arrival rate?',
      options: ['50; stays 50', '50; rises to 500', '1,000; stays 1,000', '20; falls to 2'],
      answer: 1,
      explanation: "In-flight = throughput × latency = 1000 × 0.05 = 50. At 500 ms it would be 500, which is why a concurrency limit reacts to slowdowns: a limit of, say, 100 starts shedding as soon as latency doubles.",
    },
    {
      kind: 'predict',
      prompt: 'A non-blocking semaphore. What does it print?',
      code: `package main

import "fmt"

func main() {
	sem := make(chan struct{}, 2)
	admitted, shed := 0, 0
	for i := range 5 {
		select {
		case sem <- struct{}{}:
			admitted++
			if i == 1 {
				<-sem // request 1 finishes quickly
			}
		default:
			shed++
		}
	}
	fmt.Println(admitted, shed, len(sem))
}`,
      answer: '3 2 2',
      explanation: "Request 0 takes a slot (1 used). Request 1 takes a slot and releases it (1 used). Request 2 takes the second slot (2 used). Requests 3 and 4 find it full and are shed. 3 admitted, 2 shed, 2 slots still occupied.",
    },
    {
      kind: 'findbug',
      prompt: 'This shedder eventually rejects **every** request, even at low traffic, once a few handlers have panicked (and been recovered by an outer middleware). Which line is the bug?',
      code: `func shed(limit int, next http.Handler) http.Handler {
	sem := make(chan struct{}, limit)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case sem <- struct{}{}:
			next.ServeHTTP(w, r)
			<-sem
		default:
			http.Error(w, "busy", http.StatusServiceUnavailable)
		}
	})
}`,
      bugLines: [7],
      explanation: "If `next` panics, `<-sem` never runs and the slot leaks. After `limit` panics, the semaphore is permanently full. Release with `defer func() { <-sem }()` right after acquiring.",
    },
  ],
  exercises: [
    {
      id: 'l7-reliability-overload-ex1',
      title: 'Load shedding with reserved capacity',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "Implement `Shed(limit, reserved int, next http.Handler) http.Handler`:",
        "- At most `limit` requests run `next` concurrently.\n- Requests with the header `X-Priority: critical` may use all `limit` slots; other requests may only use `limit - reserved` slots.\n- A rejected request gets status **503** and the header **`Retry-After: 1`** and must not call `next`.\n- Slots are released when `next` returns.",
        "The test holds requests inside a blocking handler to fill the slots, so a request that is wrongly admitted will block and fail the test after 2 seconds.",
      ),
      starter: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

// Shed admits at most \`limit\` concurrent requests. The last \`reserved\`
// slots are kept for requests with the header "X-Priority: critical",
// so that when the server is busy, normal traffic is shed first.
// Rejected requests get 503 Service Unavailable with "Retry-After: 1".
func Shed(limit, reserved int, next http.Handler) http.Handler {
	// TODO: track in-flight requests; normal requests may use limit-reserved
	// slots, critical ones all limit slots. Reject the rest with 503 and
	// "Retry-After: 1", and release the slot when the handler returns.
	return next
}

func main() {
	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "ok") })
	h := Shed(3, 1, ok)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	fmt.Println(rec.Code, rec.Body.String())
}`,
      solution: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
)

// Shed admits at most \`limit\` concurrent requests. The last \`reserved\`
// slots are kept for requests with the header "X-Priority: critical",
// so that when the server is busy, normal traffic is shed first.
// Rejected requests get 503 Service Unavailable with "Retry-After: 1".
func Shed(limit, reserved int, next http.Handler) http.Handler {
	var mu sync.Mutex
	inFlight := 0
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		capacity := limit - reserved
		if r.Header.Get("X-Priority") == "critical" {
			capacity = limit
		}
		mu.Lock()
		if inFlight >= capacity {
			mu.Unlock()
			w.Header().Set("Retry-After", "1")
			http.Error(w, "overloaded", http.StatusServiceUnavailable)
			return
		}
		inFlight++
		mu.Unlock()
		defer func() {
			mu.Lock()
			inFlight--
			mu.Unlock()
		}()
		next.ServeHTTP(w, r)
	})
}

func main() {
	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "ok") })
	h := Shed(3, 1, ok)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	fmt.Println(rec.Code, rec.Body.String())
}`,
      hints: [
        "A channel semaphore can't easily express \"normal requests may use only some slots\"; a counter protected by a `sync.Mutex` can.",
        "Compute the capacity for this request (`limit - reserved`, or `limit` if critical), then under the lock: reject if `inFlight >= capacity`, otherwise increment.",
        "Decrement in a `defer` so the slot is released even if the handler panics. Set the `Retry-After` header before calling `http.Error`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"
)

func TestShed(t *testing.T) {
	entered := make(chan struct{}, 16)
	release := make(chan struct{})
	var once sync.Once
	releaseAll := func() { once.Do(func() { close(release) }) }
	t.Cleanup(releaseAll)
	slow := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		entered <- struct{}{}
		<-release
		w.WriteHeader(http.StatusOK)
	})
	h := Shed(3, 1, slow)

	req := func(critical bool) *http.Request {
		r := httptest.NewRequest("GET", "/", nil)
		if critical {
			r.Header.Set("X-Priority", "critical")
		}
		return r
	}
	var wg sync.WaitGroup
	start := func(critical bool) { // a request that will block inside the handler
		wg.Go(func() { h.ServeHTTP(httptest.NewRecorder(), req(critical)) })
		<-entered
	}
	expectShed := func(name string, critical bool) {
		t.Helper()
		rec := httptest.NewRecorder()
		done := make(chan struct{})
		go func() { h.ServeHTTP(rec, req(critical)); close(done) }()
		select {
		case <-done:
		case <-time.After(2 * time.Second):
			t.Fatalf("%s: was admitted and blocked in the handler; it should have been shed", name)
		}
		if rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("%s: status %d, want 503", name, rec.Code)
		}
		if got := rec.Header().Get("Retry-After"); got != "1" {
			t.Fatalf("%s: Retry-After = %q, want \\"1\\"", name, got)
		}
	}

	start(false)
	start(false) // 2 normal requests in flight: normal capacity (3-1) is full
	expectShed("third normal request", false)
	start(true) // a critical request may use the reserved slot
	expectShed("critical request beyond the limit", true)
	expectShed("normal request while full", false)

	releaseAll()
	wg.Wait()

	// All slots are free again: nothing may leak.
	for i := range 3 {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req(false))
		if rec.Code != http.StatusOK {
			t.Fatalf("request %d after recovery: status %d, want 200 (are slots released?)", i, rec.Code)
		}
	}
}` },
      expectedOutputDescription: '`TestShed` passes.',
    },
  ],
  summary: [
    'Unbounded queues turn overload into timeouts, retries and collapse; decide in advance what to drop.',
    'A concurrency limit with an immediate 503 + Retry-After is a simple, effective load shedder; Little\'s law makes it adapt to slowdowns.',
    'Propagate deadlines (r.Context()) so abandoned work stops; bound queues by time.',
    'Prioritize: reserve capacity for critical traffic, shed optional work first, degrade gracefully.',
    'Rate limiting enforces client policy; load shedding protects server capacity. Use both, and keep retries in check.',
  ],
  furtherReading: [
    { title: 'Google SRE book: Handling Overload', url: 'https://sre.google/sre-book/handling-overload/', kind: 'book' },
    { title: 'Google SRE book: Addressing Cascading Failures', url: 'https://sre.google/sre-book/addressing-cascading-failures/', kind: 'book' },
    { title: 'Amazon Builders\' Library: Using load shedding to avoid overload', url: 'https://aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/', kind: 'blog' },
    { title: 'golang.org/x/time/rate', url: 'https://pkg.go.dev/golang.org/x/time/rate', kind: 'package' },
  ],
  thinking: {
    model:
      'Overload is a queue that fills faster than it drains. Every request you accept but cannot finish in time costs work and helps nobody, because its caller has already given up. Decide in advance what to refuse, refuse it early and cheaply, and spend capacity only on work that can still finish.',
    questions: [
      'Where do requests wait in this service (accept queue, goroutines, pools, channels), and is each wait bounded?',
      'When load exceeds capacity, what gets refused first, and how quickly?',
      'Does slow work stop when the caller\'s deadline passes?',
      'Which traffic is critical, and which can be shed or given a cheaper answer?',
      'What do clients do with a refusal: back off, or retry at once?',
    ],
    approach: [
      'Map every queue on the request path and bound each one, by count or by time.',
      'Add a concurrency limiter that answers 503 with `Retry-After` when it is full.',
      'Thread `r.Context()` through every slow call so abandoned work stops.',
      'Classify traffic by priority, reserve capacity for the critical class, and degrade optional features first.',
      'Test with load above capacity and check that goodput stays flat instead of collapsing.',
    ],
    rulesOfThumb: [
      'A fast rejection costs microseconds; a request that times out costs all its processing plus a retry.',
      'Size concurrency limits with Little\'s law: requests in flight ≈ throughput × latency.',
      'Bound queues by waiting time, not only by length; a request older than its deadline is garbage.',
      'Rate limiting protects you from one client; load shedding protects you from everyone at once.',
    ],
    misconceptions: [
      {
        myth: 'A bigger queue absorbs spikes, so more buffering is safer.',
        reality: 'Beyond a short burst, a big queue only adds latency until every request times out. Short queues with fast rejection keep goodput up.',
      },
      {
        myth: 'Autoscaling makes load shedding unnecessary.',
        reality: 'Scaling takes minutes and has limits; shedding protects the service in the meantime.',
      },
    ],
    models: ['everything-is-a-queue', 'what-if-it-fails', 'find-the-bottleneck'],
  },
}
