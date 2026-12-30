import type { Lesson } from '../../../types/content.ts'
import { fence, go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-communication-resilience',
  moduleId: 'l7-m11-service-communication',
  title: 'Resilient clients',
  minutes: 16,
  glossary: ['sd-circuit-breaker', 'sd-bulkhead', 'sd-retry-budget', 'sd-fallback', 'sd-timeout', 'sd-cascading-failure'],
  objectives: [
    'Configure Go HTTP and gRPC clients with explicit timeouts and connection reuse',
    'Limit retries with a retry budget so they cannot amplify an outage',
    'Isolate dependencies with bulkheads (bounded concurrency) and fail fast when full',
    'Implement a circuit breaker with closed, open and half-open states and an injected clock',
  ],
  skills: ['reliability', 'distributed', 'concurrency'],
  intro: md(
    "A service is only as reliable as the way it calls its dependencies. A dependency that becomes **slow** is often more dangerous than one that is down: callers pile up goroutines, connections and memory waiting on it, until the caller fails too. That is a **cascading failure**.",
    "Resilient clients prevent it with a small set of tools, applied together: **timeouts** bound how long one call can hold resources; **retry budgets** stop retries from multiplying load; **bulkheads** cap how much of the caller a single dependency can occupy; and **circuit breakers** stop calling a dependency that is clearly failing, giving it room to recover and answering callers immediately.",
  ),
  analogy: md(
    "A ship's hull is divided into watertight compartments (bulkheads), so one breach floods one compartment, not the ship. A house's electrical circuit breaker cuts power when something is shorting, instead of letting the wires overheat, and you reset it once the fault is fixed, carefully, one appliance at a time (half-open).",
  ),
  visual: {
    spec: { kind: 'circuit-breaker', props: { scenario: 'outage', threshold: 3, cooldown: 4 } },
    caption: md(
      "The breaker you build in the exercise, as a state machine (simulation, one call per tick). Step through an outage: three consecutive failures open the breaker, calls are then rejected at once while the dependency gets no traffic, and after the cooldown a single probe decides between closing and re-opening. Switch to **Slow calls** to see why timeouts must count as failures, and tick **No breaker** to compare how much load the failing dependency receives.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'http', props: { routes: ['GET /orders/{id}'], middleware: ['timeout', 'circuit-breaker', 'bulkhead', 'retry-budget'] } },
      caption: md(
        "A request passing a chain of wrappers. In a resilient *client*, the same layering wraps each outbound call: a deadline from the caller's ctx, a breaker that may reject immediately, a bulkhead slot, then the call with budgeted retries. The panel models an HTTP request lifecycle; it is a conceptual view.",
      ),
    },
  ],
  internals: md(
    "### Timeouts on Go clients",
    "`http.DefaultClient` has **no timeout**. Set `http.Client.Timeout` (covers the whole exchange including reading the body) or, better, pass a ctx deadline per request with `http.NewRequestWithContext`. Tune the `Transport` too:",
    fence(go`var client = &http.Client{
	Timeout: 2 * time.Second,
	Transport: &http.Transport{
		MaxIdleConnsPerHost:   100, // default is 2: too low for service-to-service traffic
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   5 * time.Second,
		ResponseHeaderTimeout: 2 * time.Second,
	},
}`),
    "Always read the body to EOF and `Close` it, or the connection can't be reused. For gRPC, the deadline comes from the call's ctx; there is no client-wide default.",
    "### Retry budgets",
    "Per-request retry limits still let a fleet triple its load on a struggling dependency. A **budget** caps retries to a fraction of normal requests (for example 10%) over a sliding window. When the dependency is healthy, retries are rare and always allowed; when it's down, the budget runs out and callers fail fast. gRPC's built-in retry policy has a similar `retryThrottling` setting in its service config.",
    "### Bulkheads",
    "Give each dependency its own bounded concurrency: a buffered channel used as a semaphore, or `golang.org/x/sync/semaphore`. When it's full, reject immediately rather than queueing. Separate connection pools per dependency are bulkheads too.",
    "### Circuit breakers",
    list(
      "**Closed**: calls pass; count consecutive failures (or the failure rate over a window).",
      "**Open**: after a threshold, reject every call immediately with an error for a cooldown period. Callers can serve a fallback (cached data, a degraded response).",
      "**Half-open**: after the cooldown, allow a limited number of trial calls. Success closes the breaker; failure opens it again.",
    ),
    "Count only failures that indicate the dependency is unhealthy (timeouts, `Unavailable`, 5xx), not `NotFound` or validation errors. Libraries such as `github.com/sony/gobreaker` implement this; the logic is small enough to own if you need custom policies.",
    "### Beyond the client",
    "Service discovery (DNS, Kubernetes Services, or gRPC's resolver and load-balancing policies) decides *which* instance you call, and outlier detection in a service mesh can eject bad instances. mTLS authenticates both sides of each connection (`tls.Config` with client certificates, or the mesh's sidecars). These complement, rather than replace, the client-side tools above.",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"errors"
	"fmt"
)

var ErrBulkheadFull = errors.New("bulkhead full")

// Bulkhead caps concurrent calls to one dependency, so a slow dependency
// can tie up at most size goroutines instead of all of them.
type Bulkhead struct{ slots chan struct{} }

func NewBulkhead(size int) *Bulkhead { return &Bulkhead{slots: make(chan struct{}, size)} }

func (b *Bulkhead) TryAcquire() error {
	select {
	case b.slots <- struct{}{}:
		return nil
	default:
		return ErrBulkheadFull // fail fast instead of queueing
	}
}

func (b *Bulkhead) Release() { <-b.slots }

// RetryBudget allows retries only up to a percentage of requests.
// (Production versions count over a sliding window.)
type RetryBudget struct {
	Percent           int
	requests, retries int
}

func (r *RetryBudget) OnRequest() { r.requests++ }

func (r *RetryBudget) CanRetry() bool {
	if (r.retries+1)*100 <= r.Percent*r.requests {
		r.retries++
		return true
	}
	return false
}

func main() {
	bh := NewBulkhead(2)
	for i := 1; i <= 3; i++ {
		fmt.Printf("call %d: %v\n", i, bh.TryAcquire())
	}
	bh.Release()
	fmt.Println("after release:", bh.TryAcquire())

	// The dependency is down: every first attempt fails.
	budget := &RetryBudget{Percent: 10}
	retries := 0
	for range 50 {
		budget.OnRequest()
		if budget.CanRetry() {
			retries++
		}
	}
	fmt.Println("50 failed requests ->", retries, "retries (not 50 or 150)")
}`,
    expectedOutput: `call 1: <nil>
call 2: <nil>
call 3: bulkhead full
after release: <nil>
50 failed requests -> 5 retries (not 50 or 150)`,
  },
  walkthrough: [
    { lines: [10, 14], text: "A bulkhead is a buffered channel used as a counting semaphore: its capacity is the maximum number of in-flight calls to one dependency." },
    { lines: [16, 25], text: "`TryAcquire` uses `select` with `default` so a full bulkhead fails fast instead of making the caller wait. `Release` frees a slot (call it in a `defer`)." },
    { lines: [27, 42], text: "The retry budget allows a retry only while retries stay within `Percent` of requests. Integer arithmetic keeps it exact." },
    { lines: [44, 50], text: "Two calls get slots, the third is rejected immediately; after one release a slot is free again." },
    { lines: [52, 60], text: "With the dependency down, 50 requests produce only 5 retries. Without a budget, 3 retries per request would have sent 150 extra calls to a service that is already failing." },
  ],
  mistakes: [
    {
      title: 'Using http.DefaultClient (or http.Get) for service calls',
      wrong: go`resp, err := http.Get("http://inventory.example.com/items/42")`,
      right: go`req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://inventory.example.com/items/42", nil)
if err != nil {
	return err
}
resp, err := client.Do(req) // client has Timeout and a tuned Transport`,
      explanation: "The default client never times out, so a hung dependency holds the goroutine and connection forever. It also ignores the caller's ctx.",
    },
    {
      title: 'Counting client errors as breaker failures',
      wrong: go`err := call(ctx)
breaker.Record(err == nil)`,
      right: go`err := call(ctx)
breaker.Record(err == nil || !isDependencyFailure(err)) // NotFound, InvalidArgument are not outages`,
      explanation: "A burst of requests for missing IDs would open the breaker and reject healthy traffic. Only failures that reflect the dependency's health should trip it.",
    },
    {
      title: 'Not closing response bodies',
      wrong: go`resp, err := client.Do(req)
if err != nil {
	return err
}
if resp.StatusCode != http.StatusOK {
	return fmt.Errorf("status %d", resp.StatusCode)
}`,
      right: go`resp, err := client.Do(req)
if err != nil {
	return err
}
defer resp.Body.Close()
if resp.StatusCode != http.StatusOK {
	io.Copy(io.Discard, resp.Body)
	return fmt.Errorf("status %d", resp.StatusCode)
}`,
      explanation: "An unclosed body leaks the connection: the pool can't reuse it, and under load the client opens new connections until it hits file-descriptor or port limits.",
    },
  ],
  bestPractices: [
    "Never use a client without timeouts; propagate the caller's ctx deadline.",
    "Raise `MaxIdleConnsPerHost` for service-to-service traffic and always close bodies.",
    "Retry within a budget, at one layer only.",
    "Give each dependency its own bulkhead and fail fast when it's full.",
    "Trip breakers only on health-related failures, and provide a fallback when open.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why can a slow dependency be worse than one that is down?',
      options: [
        'Slow responses are more likely to be incorrect',
        'Callers hold goroutines, connections and memory while waiting, so they exhaust their own resources',
        'Slow dependencies cannot be retried',
        'Timeouts do not work on slow responses',
      ],
      answer: 1,
      explanation: "A down service fails fast (connection refused). A slow one ties up caller resources for the full wait, which is how failures cascade upstream.",
    },
    {
      kind: 'mcq',
      prompt: 'A circuit breaker is open. What should happen to a new call?',
      options: [
        'It waits until the breaker closes',
        'It is sent anyway but with a shorter timeout',
        'It fails immediately (or uses a fallback) without contacting the dependency',
        'It is queued and replayed later',
      ],
      answer: 2,
      explanation: "Failing fast protects both sides: the caller doesn't wait, and the struggling dependency gets no load until the half-open trial.",
    },
    {
      kind: 'findbug',
      prompt: 'This bulkhead is supposed to cap concurrent calls at 10, but it eventually blocks every caller forever. Click the bug.',
      code: go`func (c *Client) Get(ctx context.Context, id string) (*Item, error) {
	select {
	case c.slots <- struct{}{}:
	default:
		return nil, ErrBusy
	}
	item, err := c.fetch(ctx, id)
	if err != nil {
		return nil, err
	}
	<-c.slots
	return item, nil
}`,
      bugLines: [9, 11],
      explanation: "The slot is released only on success. Each failed call leaks a slot until the bulkhead is permanently full. Release with `defer func() { <-c.slots }()` right after acquiring.",
    },
  ],
  exercises: [
    {
      id: 'l7-communication-resilience-ex1',
      title: 'A circuit breaker with an injected clock',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "Implement `State`, `Allow` and `Record` for `Breaker`:",
        list(
          "**Closed**: `Allow` returns nil. `Record(false)` counts **consecutive** failures; at `Threshold` the breaker opens (remember when, via `Now()`). `Record(true)` resets the count.",
          "**Open**: `Allow` returns `ErrOpen`. Once `Cooldown` has elapsed since opening, `State()` reports `HalfOpen`.",
          "**Half-open**: the first `Allow` returns nil (the trial); further calls get `ErrOpen` until the trial is recorded. A successful trial closes the breaker with a zero failure count; a failed one re-opens it with a fresh cooldown.",
        ),
        "Use only `b.Now()` for time so the tests can drive the clock.",
      ),
      starter: go`package main

import (
	"errors"
	"fmt"
	"time"
)

var ErrOpen = errors.New("circuit open")

type State int

const (
	Closed State = iota
	Open
	HalfOpen
)

func (s State) String() string { return [...]string{"closed", "open", "half-open"}[s] }

// Breaker opens after Threshold consecutive failures, rejects calls for
// Cooldown, then lets a single trial call through (half-open).
type Breaker struct {
	Threshold int
	Cooldown  time.Duration
	Now       func() time.Time // injected clock

	state    State
	failures int
	openedAt time.Time
	trial    bool // a half-open trial call is in flight
}

func (b *Breaker) State() State {
	// TODO: move from open to half-open once Cooldown has passed.
	return b.state
}

// Allow reports whether a call may proceed. Call Record with its outcome.
func (b *Breaker) Allow() error {
	// TODO: reject when open; allow a single trial when half-open.
	return nil
}

func (b *Breaker) Record(success bool) {
	// TODO: count consecutive failures, open at Threshold, handle the trial result.
}

func main() {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	b := &Breaker{Threshold: 3, Cooldown: 5 * time.Second, Now: func() time.Time { return now }}
	for range 3 {
		if b.Allow() == nil {
			b.Record(false)
		}
	}
	fmt.Println(b.State(), b.Allow())
	now = now.Add(5 * time.Second)
	fmt.Println(b.State(), b.Allow(), b.Allow())
	b.Record(true)
	fmt.Println(b.State(), b.Allow())
}`,
      solution: go`package main

import (
	"errors"
	"fmt"
	"time"
)

var ErrOpen = errors.New("circuit open")

type State int

const (
	Closed State = iota
	Open
	HalfOpen
)

func (s State) String() string { return [...]string{"closed", "open", "half-open"}[s] }

// Breaker opens after Threshold consecutive failures, rejects calls for
// Cooldown, then lets a single trial call through (half-open).
type Breaker struct {
	Threshold int
	Cooldown  time.Duration
	Now       func() time.Time // injected clock

	state    State
	failures int
	openedAt time.Time
	trial    bool // a half-open trial call is in flight
}

func (b *Breaker) State() State {
	if b.state == Open && b.Now().Sub(b.openedAt) >= b.Cooldown {
		b.state, b.trial = HalfOpen, false
	}
	return b.state
}

// Allow reports whether a call may proceed. Call Record with its outcome.
func (b *Breaker) Allow() error {
	switch b.State() {
	case Open:
		return ErrOpen
	case HalfOpen:
		if b.trial {
			return ErrOpen // only one trial at a time
		}
		b.trial = true
	}
	return nil
}

func (b *Breaker) Record(success bool) {
	switch {
	case success:
		b.state, b.failures, b.trial = Closed, 0, false
	case b.state == HalfOpen:
		b.state, b.openedAt, b.trial = Open, b.Now(), false
	default:
		b.failures++
		if b.failures >= b.Threshold {
			b.state, b.openedAt, b.failures = Open, b.Now(), 0
		}
	}
}

func main() {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	b := &Breaker{Threshold: 3, Cooldown: 5 * time.Second, Now: func() time.Time { return now }}
	for range 3 {
		if b.Allow() == nil {
			b.Record(false)
		}
	}
	fmt.Println(b.State(), b.Allow())
	now = now.Add(5 * time.Second)
	fmt.Println(b.State(), b.Allow(), b.Allow())
	b.Record(true)
	fmt.Println(b.State(), b.Allow())
}`,
      hints: [
        "Let `State()` do the open → half-open transition lazily by comparing `b.Now().Sub(b.openedAt)` with `Cooldown`; call it at the start of `Allow`.",
        "Track the in-flight trial with a bool that `Allow` sets in half-open and `Record` clears.",
        "In `Record`, handle three cases: success (close and reset), failure while half-open (re-open now), failure while closed (count, maybe open).",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"errors"
	"testing"
	"time"
)

type clock struct{ t time.Time }

func (c *clock) now() time.Time      { return c.t }
func (c *clock) add(d time.Duration) { c.t = c.t.Add(d) }
func newBreaker(c *clock) *Breaker {
	return &Breaker{Threshold: 3, Cooldown: 10 * time.Second, Now: c.now}
}
func fail(t *testing.T, b *Breaker) { t.Helper(); mustAllow(t, b); b.Record(false) }
func mustAllow(t *testing.T, b *Breaker) {
	t.Helper()
	if err := b.Allow(); err != nil {
		t.Fatalf("Allow() = %v in state %v, want nil", err, b.State())
	}
}

func TestOpensAfterThreshold(t *testing.T) {
	c := &clock{time.Unix(0, 0)}
	b := newBreaker(c)
	fail(t, b)
	fail(t, b)
	if b.State() != Closed {
		t.Fatalf("after 2 failures state = %v, want closed", b.State())
	}
	fail(t, b)
	if b.State() != Open {
		t.Fatalf("after 3 failures state = %v, want open", b.State())
	}
	if err := b.Allow(); !errors.Is(err, ErrOpen) {
		t.Fatalf("open breaker Allow() = %v, want ErrOpen", err)
	}
}

func TestSuccessResetsCount(t *testing.T) {
	c := &clock{time.Unix(0, 0)}
	b := newBreaker(c)
	fail(t, b)
	fail(t, b)
	mustAllow(t, b)
	b.Record(true)
	fail(t, b)
	fail(t, b)
	if b.State() != Closed {
		t.Fatalf("failures must be consecutive: state = %v, want closed", b.State())
	}
}

func TestHalfOpen(t *testing.T) {
	c := &clock{time.Unix(0, 0)}
	b := newBreaker(c)
	for range 3 {
		fail(t, b)
	}
	c.add(9 * time.Second)
	if b.State() != Open {
		t.Fatalf("before cooldown state = %v, want open", b.State())
	}
	c.add(time.Second)
	if b.State() != HalfOpen {
		t.Fatalf("after cooldown state = %v, want half-open", b.State())
	}
	mustAllow(t, b)
	if err := b.Allow(); !errors.Is(err, ErrOpen) {
		t.Fatalf("second concurrent trial Allow() = %v, want ErrOpen", err)
	}
	b.Record(false)
	if b.State() != Open {
		t.Fatalf("failed trial: state = %v, want open again", b.State())
	}
	c.add(10 * time.Second)
	mustAllow(t, b)
	b.Record(true)
	if b.State() != Closed {
		t.Fatalf("successful trial: state = %v, want closed", b.State())
	}
	fail(t, b)
	fail(t, b)
	if b.State() != Closed {
		t.Fatalf("closing must reset the failure count; state = %v", b.State())
	}
}` },
      expectedOutputDescription: '`TestOpensAfterThreshold`, `TestSuccessResetsCount` and `TestHalfOpen` pass.',
    },
  ],
  summary: [
    'Slow dependencies cause cascading failures by tying up callers\' resources.',
    'Every client call needs a timeout; Go\'s default HTTP client has none.',
    'Retry budgets cap retries to a fraction of traffic so they cannot amplify outages.',
    'Bulkheads bound concurrency per dependency and fail fast when full.',
    'Circuit breakers move closed → open → half-open → closed and need an injectable clock to test.',
  ],
  furtherReading: [
    { title: 'Martin Fowler: CircuitBreaker', url: 'https://martinfowler.com/bliki/CircuitBreaker.html', kind: 'blog' },
    { title: 'Azure Architecture Center: Bulkhead pattern', url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/bulkhead', kind: 'official' },
    { title: 'Azure Architecture Center: Circuit Breaker pattern', url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker', kind: 'official' },
    { title: 'Google SRE book: Handling Overload (retry budgets)', url: 'https://sre.google/sre-book/handling-overload/', kind: 'book' },
    { title: 'gRPC: Retry', url: 'https://grpc.io/docs/guides/retry/', kind: 'official' },
  ],
  thinking: {
    model:
      'A dependency call borrows your resources (a goroutine, a connection, memory) for as long as the dependency holds on to it. Resilience means putting a limit on every loan: how long (timeout), how many at once (bulkhead), how many second tries (retry budget), and when to stop lending at all (circuit breaker).',
    questions: [
      'What is the longest this call may take, and does that fit inside the caller\'s own deadline?',
      'How many of these calls can be in flight at once before they starve everything else?',
      'If the dependency starts failing, how much extra load do our retries add to it?',
      'Which errors mean the dependency is unhealthy, and which mean our request was bad?',
      'What does the caller get when we refuse to call: a cached value, a default, or a fast error?',
    ],
    approach: [
      'Start from the end-user deadline and split it into per-call timeouts, leaving room for one retry.',
      'Give each dependency its own client, connection pool and concurrency cap.',
      'Allow retries only for idempotent calls, only within a budget, and with jittered backoff.',
      'Feed only server-side failures and timeouts into the breaker, and test its transitions with a fake clock.',
      'Simulate a dependency that becomes slow, not just down, and watch goroutines and memory.',
    ],
    rulesOfThumb: [
      'No client without a timeout; `http.DefaultClient` has none.',
      'Keep retries to roughly a tenth of normal traffic; more than that can turn a blip into an outage.',
      'Slow is worse than down: a dependency that hangs consumes far more of you than one that refuses quickly.',
      'Retry at one layer only; retries at every layer of a deep call stack multiply.',
    ],
    misconceptions: [
      {
        myth: 'Retries make a client more reliable.',
        reality: 'They help with brief, independent failures. During an overload they multiply traffic on the very service that is struggling, unless they are budgeted.',
      },
      {
        myth: 'A circuit breaker fixes the failing dependency.',
        reality: 'It protects the caller and gives the dependency room to recover. Callers still need a fallback while it is open.',
      },
    ],
    models: ['what-if-it-fails', 'blast-radius', 'everything-is-a-queue'],
  },
}
