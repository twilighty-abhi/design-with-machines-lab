import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"sync"
	"time"
)

var errUnavailable = errors.New("503 unavailable")

// Backoff returns a "full jitter" delay: uniform in [0, min(maxDelay, base*2^attempt)).
func Backoff(attempt int, base, maxDelay time.Duration, rnd *rand.Rand) time.Duration {
	ceiling := base
	for i := 0; i < attempt && ceiling < maxDelay; i++ {
		ceiling *= 2
	}
	ceiling = min(ceiling, maxDelay)
	return time.Duration(rnd.Int64N(int64(ceiling)))
}

func Retry(ctx context.Context, attempts int, sleep func(time.Duration), rnd *rand.Rand, op func(context.Context) error) error {
	var err error
	for a := range attempts {
		if err = op(ctx); err == nil || !errors.Is(err, errUnavailable) {
			return err // success, or an error that retrying cannot fix
		}
		if a == attempts-1 || ctx.Err() != nil {
			break
		}
		d := Backoff(a, 100*time.Millisecond, time.Second, rnd)
		fmt.Printf("  attempt %d: %v, backing off %v\\n", a+1, err, d)
		sleep(d)
	}
	return fmt.Errorf("gave up: %w", err)
}

type State int

const (
	Closed State = iota
	Open
	HalfOpen
)

func (s State) String() string { return [...]string{"closed", "open", "half-open"}[s] }

type Breaker struct {
	mu        sync.Mutex
	state     State
	failures  int
	threshold int
	cooldown  time.Duration
	openedAt  time.Time
	now       func() time.Time
}

func (b *Breaker) Allow() bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	switch b.state {
	case Closed:
		return true
	case Open:
		if b.now().Sub(b.openedAt) < b.cooldown {
			return false
		}
		b.state = HalfOpen // this caller becomes the single trial request
		return true
	default: // HalfOpen: a trial is already in flight
		return false
	}
}

func (b *Breaker) Record(err error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if err == nil {
		b.state, b.failures = Closed, 0
		return
	}
	b.failures++
	if b.state == HalfOpen || b.failures >= b.threshold {
		b.state, b.openedAt = Open, b.now()
	}
}

func main() {
	// 1. Timeout: the dependency never answers; the deadline bounds our wait.
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	hang := func(ctx context.Context) error {
		<-ctx.Done() // a well-behaved client call returns when ctx ends
		return ctx.Err()
	}
	fmt.Println("timeout:", hang(ctx))

	// 2. Retry with capped exponential backoff + full jitter (seeded, no real sleeping).
	rnd := rand.New(rand.NewPCG(1, 2))
	var slept time.Duration
	calls := 0
	flaky := func(context.Context) error {
		calls++
		if calls < 3 {
			return errUnavailable
		}
		return nil
	}
	err := Retry(context.Background(), 4, func(d time.Duration) { slept += d }, rnd, flaky)
	fmt.Println("retry:", err, "calls:", calls, "slept:", slept)

	// 3. Circuit breaker driven by a fake clock.
	clock := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	b := &Breaker{threshold: 3, cooldown: 5 * time.Second, now: func() time.Time { return clock }}
	for i := 1; i <= 4; i++ {
		if !b.Allow() {
			fmt.Printf("call %d: rejected fast (%v)\\n", i, b.state)
			continue
		}
		b.Record(errUnavailable)
		fmt.Printf("call %d: failed -> %v\\n", i, b.state)
	}
	clock = clock.Add(5 * time.Second)
	fmt.Println("after cooldown: allow =", b.Allow(), "->", b.state)
	fmt.Println("second caller during trial: allow =", b.Allow())
	b.Record(nil)
	fmt.Println("trial succeeded ->", b.state)
}`

const backoffStarter = `package main

import (
	"fmt"
	"time"
)

// Backoff returns how long to wait before retry number attempt (0-based):
// jitter(min(maxDelay, base * 2^attempt)). It must never overflow, even for
// very large attempt values.
func Backoff(attempt int, base, maxDelay time.Duration, jitter func(time.Duration) time.Duration) time.Duration {
	// TODO
	return 0
}

func main() {
	identity := func(d time.Duration) time.Duration { return d }
	for a := range 6 {
		fmt.Println(Backoff(a, 100*time.Millisecond, time.Second, identity))
	}
}
`

const backoffSolution = `package main

import (
	"fmt"
	"time"
)

// Backoff returns how long to wait before retry number attempt (0-based):
// jitter(min(maxDelay, base * 2^attempt)). It must never overflow, even for
// very large attempt values.
func Backoff(attempt int, base, maxDelay time.Duration, jitter func(time.Duration) time.Duration) time.Duration {
	ceiling := base
	for i := 0; i < attempt && ceiling < maxDelay; i++ {
		ceiling *= 2
	}
	return jitter(min(ceiling, maxDelay))
}

func main() {
	identity := func(d time.Duration) time.Duration { return d }
	for a := range 6 {
		fmt.Println(Backoff(a, 100*time.Millisecond, time.Second, identity))
	}
}
`

const backoffTest = `package main

import (
	"math/rand/v2"
	"testing"
	"time"
)

const ms = time.Millisecond

func identity(d time.Duration) time.Duration { return d }

func TestCeilingDoublesThenCaps(t *testing.T) {
	want := []time.Duration{100 * ms, 200 * ms, 400 * ms, 800 * ms, 1000 * ms, 1000 * ms}
	for a, w := range want {
		if got := Backoff(a, 100*ms, time.Second, identity); got != w {
			t.Errorf("Backoff(%d) = %v, want %v", a, got, w)
		}
	}
}

func TestNoOverflow(t *testing.T) {
	for _, a := range []int{40, 63, 64, 100, 1 << 20} {
		if got := Backoff(a, 100*ms, 30*time.Second, identity); got != 30*time.Second {
			t.Errorf("Backoff(%d) = %v, want the 30s cap", a, got)
		}
	}
}

func TestJitterGetsCeiling(t *testing.T) {
	var seen []time.Duration
	spy := func(d time.Duration) time.Duration { seen = append(seen, d); return d / 2 }
	if got := Backoff(2, 50*ms, time.Second, spy); got != 100*ms {
		t.Errorf("Backoff with half-jitter = %v, want 100ms", got)
	}
	if len(seen) != 1 || seen[0] != 200*ms {
		t.Errorf("jitter called with %v, want exactly [200ms]", seen)
	}
}

func TestFullJitterInRange(t *testing.T) {
	r := rand.New(rand.NewPCG(7, 7))
	full := func(d time.Duration) time.Duration { return time.Duration(r.Int64N(int64(d))) }
	for a := range 20 {
		got := Backoff(a, 10*ms, 2*time.Second, full)
		ceiling := min(10*ms<<min(a, 30), 2*time.Second)
		if got < 0 || got >= ceiling {
			t.Errorf("attempt %d: %v outside [0, %v)", a, got, ceiling)
		}
	}
}
`

const breakerStarter = `package main

import (
	"fmt"
	"time"
)

type State int

const (
	Closed State = iota
	Open
	HalfOpen
)

func (s State) String() string { return [...]string{"closed", "open", "half-open"}[s] }

// Breaker is a consecutive-failure circuit breaker.
//   - Closed: requests flow; threshold consecutive failures open it.
//   - Open: Allow returns false until cooldown has passed since it opened;
//     then the next Allow moves it to HalfOpen and returns true (one trial).
//   - HalfOpen: further Allow calls return false while the trial is in flight.
//     A successful trial closes it (and resets the count); a failed one
//     re-opens it with a fresh cooldown.
type Breaker struct {
	Threshold int
	Cooldown  time.Duration
	Now       func() time.Time
	// TODO: add the fields you need
}

func (b *Breaker) State() State {
	// TODO
	return Closed
}

func (b *Breaker) Allow() bool {
	// TODO
	return true
}

// Record reports the outcome of a request that Allow permitted.
func (b *Breaker) Record(success bool) {
	// TODO
}

func main() {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	b := &Breaker{Threshold: 2, Cooldown: time.Second, Now: func() time.Time { return now }}
	b.Record(false)
	b.Record(false)
	fmt.Println(b.State(), b.Allow())
}
`

const breakerSolution = `package main

import (
	"fmt"
	"time"
)

type State int

const (
	Closed State = iota
	Open
	HalfOpen
)

func (s State) String() string { return [...]string{"closed", "open", "half-open"}[s] }

// Breaker is a consecutive-failure circuit breaker.
//   - Closed: requests flow; threshold consecutive failures open it.
//   - Open: Allow returns false until cooldown has passed since it opened;
//     then the next Allow moves it to HalfOpen and returns true (one trial).
//   - HalfOpen: further Allow calls return false while the trial is in flight.
//     A successful trial closes it (and resets the count); a failed one
//     re-opens it with a fresh cooldown.
type Breaker struct {
	Threshold int
	Cooldown  time.Duration
	Now       func() time.Time

	state    State
	failures int
	openedAt time.Time
}

func (b *Breaker) State() State { return b.state }

func (b *Breaker) Allow() bool {
	switch b.state {
	case Closed:
		return true
	case Open:
		if b.Now().Sub(b.openedAt) < b.Cooldown {
			return false
		}
		b.state = HalfOpen
		return true
	default:
		return false
	}
}

// Record reports the outcome of a request that Allow permitted.
func (b *Breaker) Record(success bool) {
	if success {
		b.state, b.failures = Closed, 0
		return
	}
	b.failures++
	if b.state == HalfOpen || b.failures >= b.Threshold {
		b.state, b.openedAt = Open, b.Now()
	}
}

func main() {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	b := &Breaker{Threshold: 2, Cooldown: time.Second, Now: func() time.Time { return now }}
	b.Record(false)
	b.Record(false)
	fmt.Println(b.State(), b.Allow())
}
`

const breakerTest = `package main

import (
	"testing"
	"time"
)

type fakeClock struct{ t time.Time }

func (c *fakeClock) Now() time.Time        { return c.t }
func (c *fakeClock) Add(d time.Duration)   { c.t = c.t.Add(d) }

func newBreaker() (*Breaker, *fakeClock) {
	c := &fakeClock{t: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)}
	return &Breaker{Threshold: 3, Cooldown: 10 * time.Second, Now: c.Now}, c
}

func TestOpensAfterConsecutiveFailures(t *testing.T) {
	b, _ := newBreaker()
	for i := range 2 {
		if !b.Allow() {
			t.Fatalf("call %d rejected while closed", i+1)
		}
		b.Record(false)
	}
	if b.State() != Closed {
		t.Fatalf("state after 2 failures = %v, want closed", b.State())
	}
	b.Record(true) // a success resets the count
	b.Record(false)
	b.Record(false)
	if b.State() != Closed {
		t.Fatalf("success did not reset the failure count: state = %v", b.State())
	}
	b.Record(false)
	if b.State() != Open {
		t.Fatalf("state after 3 consecutive failures = %v, want open", b.State())
	}
	if b.Allow() {
		t.Fatal("Allow() = true while open, want false")
	}
}

func TestHalfOpenSingleTrialThenClose(t *testing.T) {
	b, c := newBreaker()
	for range 3 {
		b.Allow()
		b.Record(false)
	}
	c.Add(9 * time.Second)
	if b.Allow() {
		t.Fatal("Allow() = true before the cooldown elapsed")
	}
	c.Add(1 * time.Second)
	if !b.Allow() {
		t.Fatal("Allow() = false after the cooldown, want one trial")
	}
	if b.State() != HalfOpen {
		t.Fatalf("state = %v, want half-open", b.State())
	}
	if b.Allow() {
		t.Fatal("second Allow() during the trial = true, want false")
	}
	b.Record(true)
	if b.State() != Closed || !b.Allow() {
		t.Fatalf("after a successful trial: state = %v, want closed and allowing", b.State())
	}
}

func TestFailedTrialReopensWithFreshCooldown(t *testing.T) {
	b, c := newBreaker()
	for range 3 {
		b.Allow()
		b.Record(false)
	}
	c.Add(10 * time.Second)
	b.Allow()
	b.Record(false)
	if b.State() != Open {
		t.Fatalf("after a failed trial: state = %v, want open", b.State())
	}
	c.Add(5 * time.Second)
	if b.Allow() {
		t.Fatal("cooldown was not restarted when the trial failed")
	}
	c.Add(5 * time.Second)
	if !b.Allow() {
		t.Fatal("no trial allowed after the fresh cooldown")
	}
}
`

export const lesson: Lesson = {
  id: 'b7-rel-resilience-patterns',
  moduleId: 'b7-m1-resilience',
  title: 'Timeouts, retries and circuit breakers',
  minutes: 55,
  glossary: ['sd-timeout', 'sd-retry', 'sd-exponential-backoff', 'sd-jitter', 'sd-circuit-breaker', 'sd-retry-storm', 'sd-retry-budget', 'sd-cascading-failure'],
  objectives: [
    'Explain why every remote call needs a deadline and how context deadlines propagate in Go',
    'Implement retries with capped exponential backoff and full jitter, and decide what is safe to retry',
    'Recognize retry amplification and contain it with retry budgets and a single retry layer',
    'Implement a circuit breaker state machine (closed, open, half-open) and know when it helps',
    'Combine these with load shedding and backpressure so overload does not cascade',
  ],
  skills: ['reliability', 'distributed'],
  intro: md(
    "In a distributed system, a dependency does not just succeed or fail. It can be slow, fail for one request in a hundred, or accept your request and never answer. Without defences, a single slow dependency ties up goroutines, connections and memory in every caller, and the slowness spreads upward until the whole system stops answering. That is a **cascading failure**.",
    "Three patterns form the first line of defence. A **timeout** bounds how long you wait. A **retry** turns a transient failure into a success, if done carefully. A **circuit breaker** stops calling a dependency that is clearly failing, so you fail fast and give it room to recover. Each is simple to write and easy to get subtly wrong; the wrong version often makes outages worse, which is why this lesson is precise about semantics.",
  ),
  analogy: md(
    "Calling a busy restaurant to book a table. A **timeout** is hanging up after a minute of ringing instead of holding all evening. A **retry with backoff and jitter** is trying again later, waiting longer each time, at a slightly random moment, so that you and the hundred other people who got a busy tone don't all redial at 19:00:00 exactly. A **circuit breaker** is noticing that the line has been dead five times in a row, not calling at all for ten minutes, and then making one test call before telling your friends it works again.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'retries' } },
    caption: md(
      "Simulation (model). Clients call a service that starts failing. Toggle retries, backoff, jitter and a retry cap and watch the load the struggling service receives. Immediate retries multiply load at exactly the wrong moment; synchronized backoff produces waves; full jitter spreads retries out.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'circuit-breaker', props: { scenario: 'flapping', threshold: 3, cooldown: 4 } },
      caption: md(
        "Simulation (model, one call per tick). A consecutive-failure breaker, like the one in this lesson's example, in front of a dependency that fails, recovers briefly and fails again. Step through and watch the failure count reach the threshold, the breaker reject calls instantly while open, and the half-open probe either close it or re-open it with a fresh cooldown. Tick **No breaker** to compare how many calls hit the failing dependency and how long callers wait; try **Slow calls** to see timeouts counted as failures.",
      ),
    },
    {
      spec: { kind: 'scale', props: { scenario: 'queue-backpressure' } },
      caption: md(
        "Simulation (model, documented queueing assumptions). When arrivals exceed capacity, an unbounded queue grows and every request's latency grows with it, until callers time out and retry, adding even more load. A bounded queue that rejects early (backpressure / load shedding) keeps latency for accepted work stable.",
      ),
    },
    {
      spec: { kind: 'dist', props: { experiment: 'backpressure' } },
      caption: md("Simulation (model). Backpressure propagates \"slow down\" upstream: a full buffer blocks or rejects the producer instead of letting work pile up invisibly in memory."),
    },
  ],
  internals: md(
    "### Timeouts and deadlines",
    "A timeout must cover the **whole** call: connecting, TLS, sending, waiting for the first byte, reading the body. In Go, the idiom is a **deadline on a `context.Context`**: `context.WithTimeout(parent, d)` returns a context whose `Done()` channel closes at the deadline and whose `Err()` then returns `context.DeadlineExceeded`. Library calls that accept a context (`http.NewRequestWithContext`, `db.QueryContext`, gRPC) abort when it is done.",
    "- **Propagation (guaranteed by `context`)**: a child context's deadline is the **earlier** of its own and its parent's. A handler that has 2 s left cannot give a downstream call 5 s; deadlines shrink as a request fans out, so no work continues after the user has stopped waiting.\n- **Choosing the value**: the AWS Builders' Library describes picking an acceptable false-timeout rate (e.g. 0.1%) and setting the timeout at the downstream's matching latency percentile (p99.9), then checking it fits the caller's own budget.\n- **Server-side timeouts** protect the server from slow clients: `http.Server{ReadHeaderTimeout, ReadTimeout, WriteTimeout, IdleTimeout}`. The client's timeout protects the client. You need both; they answer different questions.",
    "### Retries: what, when, how often",
    "- **Only retry what can succeed next time**: connection errors, timeouts, `503`, `429` (respecting `Retry-After`), gRPC `UNAVAILABLE`. Never `400`, `401`, `404`, validation errors.\n- **Only retry what is safe**: reads and idempotent writes. A timeout does not mean the operation failed; the server may have charged the card. Make writes idempotent with an idempotency key, or do not retry them.\n- **Capped exponential backoff with full jitter** (AWS Architecture Blog): `sleep = random(0, min(cap, base × 2^attempt))`. Exponential growth gives the dependency time to recover; the cap bounds the wait; full jitter de-synchronizes clients that failed at the same instant.\n- **Bound the total**: a maximum number of attempts **and** the request's deadline. Stop when `ctx.Err() != nil`.",
    "### Retry amplification",
    "If each of 5 layers in a call stack makes 3 attempts, a failing database at the bottom sees 3⁵ = **243** times the load (AWS Builders' Library). Defences: retry at **one** layer (usually the one closest to the failing call or the edge), cap retries with a **retry budget** (e.g. a token bucket where retries may add at most 10% extra load; when it is empty, fail instead of retrying), and stop retrying entirely when the breaker is open.",
    "### Circuit breaker state machine",
    "- **Closed**: calls go through; failures are counted (consecutive failures, or an error rate over a window).\n- **Open**: once the threshold is crossed, calls fail immediately with an error such as `ErrCircuitOpen`, without touching the network, for a cooldown period.\n- **Half-open**: after the cooldown, a limited number of trial calls (one, in this lesson) are allowed. Success closes the breaker; failure re-opens it with a fresh cooldown.",
    "A breaker saves the **caller** (no goroutines stuck waiting on a dead dependency, an immediate fallback) and the **callee** (no traffic while it recovers). Keep one breaker per dependency (per host or per endpoint), never one global breaker.",
  ),
  deepDive: md(
    "### Load shedding and backpressure",
    "Timeouts and retries handle a failing dependency; **overload** of your own service needs its own defence. When requests arrive faster than you can serve them, queues grow, latency grows, callers time out (so all the work done for them is wasted) and retry. Bound concurrency (a semaphore or a fixed worker pool), bound queues, and **reject early** with `503`/`429` when they are full. A rejected request costs microseconds; a request that times out after 30 s in a queue cost everything. The SRE book's chapters \"Handling Overload\" and \"Addressing Cascading Failures\" describe these patterns at Google scale, including criticality-based shedding.",
    "### Hedged requests",
    "For tail latency on idempotent reads, send a second copy of a request to another replica if the first has not answered after (say) the p95 latency, and take whichever answers first. It cuts tail latency at the cost of a few percent extra load; it is the opposite of a retry (sent while the first is still in flight), so it needs its own budget.",
    "### Breaker variants",
    "Production breakers (e.g. `sony/gobreaker`, resilience4j) usually trip on an error **ratio** over a rolling window with a minimum request count, so a single failure at 3 a.m. does not open it, and count timeouts as failures. Some treat `4xx` as success (the dependency is healthy; the request was bad).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Where each defence lives',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Mobile app', x: 60, y: 280 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 250, y: 280, replicas: 2, config: { 'request timeout': '10s', 'rate limit': '100 req/s per user', retries: 'none (single retry layer below)' } },
            { id: 'checkout', kind: 'go-service', label: 'checkout', x: 470, y: 280, replicas: 3, config: { 'server ReadHeaderTimeout': '5s', 'max in-flight': 200, 'shed when full': '503' } },
            { id: 'pay', kind: 'microservice', label: 'payments', x: 700, y: 180, replicas: 2, config: { 'client timeout': '2s', retries: '2, full jitter, only idempotent', breaker: 'open at 50% errors / 20 calls', lb: 'gRPC client-side via DNS' } },
            { id: 'paydb', kind: 'postgres', label: 'payments DB', x: 900, y: 320, replicas: 2 },
            { id: 'card', kind: 'external-api', label: 'Card network', x: 900, y: 180, config: { timeout: '3s', 'idempotency key': 'per payment' } },
            { id: 'db', kind: 'postgres', label: 'orders DB', x: 700, y: 400, replicas: 2, config: { 'statement_timeout': '1s', 'pool size': 20 } },
            { id: 'mon', kind: 'monitoring', label: 'Metrics & alerts', x: 470, y: 500 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'gw', protocol: 'https' },
            { id: 'e2', from: 'gw', to: 'checkout', protocol: 'http' },
            { id: 'e3', from: 'checkout', to: 'pay', protocol: 'grpc', label: 'deadline propagated' },
            { id: 'e4', from: 'pay', to: 'card', protocol: 'https' },
            { id: 'e5', from: 'checkout', to: 'db', protocol: 'sql' },
            { id: 'e7', from: 'pay', to: 'paydb', protocol: 'sql', label: 'idempotency keys' },
            { id: 'e6', from: 'checkout', to: 'mon', protocol: 'otlp', async: true, label: 'retries, breaker state, sheds' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Checkout while the card network is slow',
              steps: [
                { edge: 'e1' },
                { edge: 'e2', note: 'The gateway starts a 10 s overall budget.' },
                { edge: 'e3', note: 'checkout calls payments with what is left of the deadline (gRPC carries it).' },
                { edge: 'e4', note: 'The card call times out at 3 s; payments retries once with jitter using the same idempotency key. After repeated failures its breaker opens and calls fail fast.' },
                { edge: 'e4', reverse: true },
                { edge: 'e3', reverse: true, note: 'payments returns UNAVAILABLE quickly instead of hanging; checkout shows "try again" and keeps serving other routes.' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each hop has a timeout smaller than its caller's; retries happen at **one** layer (payments → card network), only for idempotent operations; the breaker sits next to the dependency it protects; checkout bounds its in-flight requests and sheds load beyond that. Telemetry on retries and breaker state is what lets you see these defences working.",
    ),
  },
  tradeoffs: md(
    "### Retry vs fail fast",
    "Retries raise success rates for **transient, independent** failures (a dropped connection, one bad replica). They make things worse for **correlated, overload** failures, which is exactly when they fire most. Retry only at one layer, with a budget, and let an open breaker turn retries off. For user-facing calls with a tight latency budget, one retry (or a hedge) is usually the most you can afford.",
    "### Client-side vs server-side timeouts",
    "Client timeouts bound how long the **caller** waits, but the server may keep working on an abandoned request. Server-side deadlines (reading the propagated deadline from the context, `statement_timeout` in PostgreSQL, `http.Server` timeouts) stop the wasted work. Use both, and make the server's budget come from the client's deadline when the protocol carries it (gRPC does; for HTTP, pass a header such as a request deadline, or rely on cancellation when the client disconnects, which `net/http` signals through `r.Context()`).",
    "### Short vs long timeouts",
    "Too long: resources pile up during an incident and the caller's caller times out first, so your response is wasted anyway. Too short: false timeouts on normal slow requests, wasted work, and extra load from retries. Derive them from measured latency percentiles, and nest them: each timeout shorter than the one above it.",
    "### Breaker sensitivity",
    "A twitchy breaker (low threshold, long cooldown) turns blips into outages of its own; a sluggish one (high threshold) lets the caller drown. Error-ratio breakers with a minimum volume and a cooldown of a few seconds are a sensible default; always have a fallback (cached data, degraded response, clear error).",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `timeout: context deadline exceeded
  attempt 1: 503 unavailable, backing off 76.937326ms
  attempt 2: 503 unavailable, backing off 123.287244ms
retry: <nil> calls: 3 slept: 200.22457ms
call 1: failed -> closed
call 2: failed -> closed
call 3: failed -> open
call 4: rejected fast (open)
after cooldown: allow = true -> half-open
second caller during trial: allow = false
trial succeeded -> closed`,
  },
  walkthrough: [
    { lines: [14, 22], text: "**Full jitter**: compute the exponential ceiling `base × 2^attempt` by doubling in a loop that stops at `maxDelay` (no shift, so no overflow for huge attempt numbers), cap it, then pick a uniform random delay in `[0, ceiling)`." },
    { lines: [24, 38], text: "`Retry` makes at most `attempts` calls. It returns immediately on success or on an error that retrying cannot fix (anything not `errUnavailable` here). It stops early if the context is done, and never sleeps after the last attempt. The wrapped final error keeps the cause visible to `errors.Is`." },
    { lines: [40, 58], text: "The breaker's three states and its fields: consecutive failures, a threshold, a cooldown, when it opened, and an **injected clock** `now` so tests (and this program) control time instead of calling `time.Now()`." },
    { lines: [60, 75], text: "`Allow` decides before each call. Closed: yes. Open: no, until the cooldown has elapsed; then the state becomes half-open and **this** caller is the single trial. Half-open: no, a trial is already running. The mutex makes the state machine safe for concurrent callers." },
    { lines: [77, 88], text: "`Record` reports the result. Success closes the breaker and resets the count. A failure either counts toward the threshold or, during a half-open trial, re-opens immediately with a fresh `openedAt`." },
    { lines: [91, 98], text: "**Timeout**: the simulated dependency never answers. Because it respects `ctx.Done()`, the 20 ms deadline ends the wait and the error is `context.DeadlineExceeded`, printed as `context deadline exceeded`." },
    { lines: [100, 112], text: "**Retry**: a seeded PCG generator and an injected `sleep` that only adds up the delays make the output deterministic and instant. The operation fails twice, so we see two backoffs (each within its ceiling: < 100 ms, then < 200 ms) and success on the third call." },
    { lines: [114, 130], text: "**Breaker**: three failures open it; the fourth call is rejected without being made. Advancing the fake clock by the cooldown lets one trial through (half-open), a concurrent second caller is still rejected, and the successful trial closes the breaker." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'retries' } },
    instructions: md(
      "**In the simulation:**",
      "1. Make the service fail (or slow down) for all requests, with clients retrying immediately up to 3 times. Note the request rate the service receives: up to 4× the original load, arriving exactly while it is failing.\n2. Switch to exponential backoff **without** jitter. Retries now arrive in synchronized waves (all clients that failed together retry together).\n3. Enable full jitter, then a retry budget or a breaker. The extra load flattens and, once the fault is removed, the service recovers instead of being held down by retries.",
      "**In the Go example (real execution):**",
      "1. On line 106 change `calls < 3` to `calls < 10`. Now all 4 attempts fail: three backoffs are printed and the result is `retry: gave up: 503 unavailable calls: 4 ...`. The retry did not help a persistent failure; it only added 3 extra calls.\n2. On line 107 return `errors.New(\"400 bad request\")` instead of `errUnavailable` (restore `calls < 3`). Now `Retry` returns after **one** call: `retry: 400 bad request calls: 1 slept: 0s`. Non-retryable errors must not be retried.\n3. On line 116 set `threshold: 5`. The four failing calls now all reach the dependency (`call 4: failed -> closed`): a higher threshold means more traffic to a failing service before the breaker protects it. (The breaker never opened, so the cooldown lines now show it simply staying closed.)",
    ),
  },
  production: md(
    "### Go client checklist",
    fence(`client := &http.Client{
	Timeout: 5 * time.Second, // hard upper bound per attempt, including body read
	Transport: &http.Transport{
		MaxIdleConnsPerHost:   100,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   3 * time.Second,
		ResponseHeaderTimeout: 2 * time.Second,
	},
}

ctx, cancel := context.WithTimeout(r.Context(), 800*time.Millisecond) // per-call budget
defer cancel()
req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)`),
    "- Never use `http.DefaultClient` for service calls: it has **no timeout**. Always pass the incoming request's context (`r.Context()`) so a cancelled user request cancels downstream work.\n- Always close response bodies (`defer resp.Body.Close()`), including on non-2xx responses you are about to retry, or connections leak.\n- Server side: set `ReadHeaderTimeout` (and usually `ReadTimeout`, `WriteTimeout`, `IdleTimeout`) on `http.Server`, and `statement_timeout` in PostgreSQL for queries.",
    "### Operating these patterns",
    "- **Metrics**: count attempts vs requests (retry ratio), timeouts per dependency, breaker state changes and rejections, and load-shed responses. A rising retry ratio is an early warning.\n- **Alert on symptoms** (error rate, latency against the SLO), not on a breaker opening: the breaker is doing its job; the user impact is what matters.\n- **Runbooks** should say which breakers and timeouts exist, how to see their state, how to change thresholds via config, and what the fallback behaviour is.\n- **Test them**: inject latency and errors (fault injection in staging, chaos experiments) and verify that timeouts fire, retries stay bounded and breakers open. Untested resilience code tends to be broken resilience code.",
  ),
  mistakes: [
    {
      title: 'Using a client without a timeout',
      wrong: `resp, err := http.Get(url) // http.DefaultClient: no timeout at all`,
      right: `ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
defer cancel()
req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
if err != nil {
	return err
}
resp, err := client.Do(req)`,
      explanation: "If the server accepts the connection and never answers, `http.Get` waits forever and the goroutine, its memory and the connection are stuck. Under load every request piles up the same way and the service runs out of resources. With a deadline the call fails with an error that matches `errors.Is(err, context.DeadlineExceeded)` (its text ends in `context deadline exceeded`).",
    },
    {
      title: 'Retrying without jitter, cap or context check',
      wrong: `for attempt := 0; ; attempt++ {
	if err = call(ctx); err == nil {
		return nil
	}
	time.Sleep(time.Second << attempt)
}`,
      right: `for attempt := range maxAttempts {
	if err = call(ctx); err == nil || !retryable(err) {
		return err
	}
	if attempt == maxAttempts-1 {
		break
	}
	select {
	case <-time.After(Backoff(attempt, 100*time.Millisecond, 5*time.Second, fullJitter)):
	case <-ctx.Done():
		return ctx.Err()
	}
}
return err`,
      explanation: "The wrong loop retries forever, every error including permanent ones, sleeps even after the caller gave up, grows without a cap (`time.Second << 30` is already 34 years, and from a shift of 34 the `Duration` overflows), and every client that failed together retries in lock-step. Bound attempts, retry only retryable errors, cap with jitter and wait with `select` on `ctx.Done()`.",
    },
    {
      title: 'Retrying a non-idempotent write',
      wrong: `// POST /charges: retried on timeout
err := retry(ctx, func(ctx context.Context) error {
	return payments.Charge(ctx, orderID, amount)
})`,
      right: `key := "charge-" + orderID // same key on every attempt
err := retry(ctx, func(ctx context.Context) error {
	return payments.Charge(ctx, orderID, amount, WithIdempotencyKey(key))
})`,
      explanation: "A timeout means \"I don't know\", not \"it failed\". The first attempt may have succeeded after your deadline, so the retry charges the customer twice. Retry writes only when the server deduplicates them (idempotency key) or the operation is naturally idempotent (`PUT` of a full resource, `DELETE`).",
    },
    {
      title: 'Ignoring the context in a long operation',
      wrong: `func work(ctx context.Context, items []Item) error {
	for _, it := range items {
		process(it) // keeps going after the caller timed out
	}
	return nil
}`,
      right: `func work(ctx context.Context, items []Item) error {
	for _, it := range items {
		if err := ctx.Err(); err != nil {
			return err
		}
		process(it)
	}
	return nil
}`,
      explanation: "A deadline only helps if the code under it checks it. Without the check, the caller gets `context deadline exceeded` while your server keeps burning CPU on an answer nobody will read. During overload this wasted work is what turns slowness into a cascading failure.",
    },
  ],
  bestPractices: [
    "Put a deadline on every remote call with `context.WithTimeout` derived from the incoming request's context; nest timeouts so each is shorter than its caller's.",
    "Retry only transient errors and only idempotent operations (use idempotency keys for writes), with capped exponential backoff and full jitter and a small maximum number of attempts.",
    "Retry at one layer of the stack, and cap retries with a budget so they cannot multiply load during an outage.",
    "Use a circuit breaker per dependency with a fallback; tune it on error ratio over a window, and export its state as a metric.",
    "Bound concurrency and queues in your own service and shed excess load early with `503`/`429` instead of letting latency grow without limit.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "A child context asks for a one-hour timeout under a parent with 50 ms. What does this print?",
      code: `package main

import (
	"context"
	"errors"
	"fmt"
	"time"
)

func main() {
	parent, cancel1 := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel1()
	child, cancel2 := context.WithTimeout(parent, time.Hour)
	defer cancel2()

	pd, _ := parent.Deadline()
	cd, _ := child.Deadline()
	fmt.Println(pd.Equal(cd))

	<-child.Done()
	fmt.Println(child.Err())
	fmt.Println(errors.Is(child.Err(), context.DeadlineExceeded))
}`,
      answer: `true
context deadline exceeded
true`,
      explanation: "`WithTimeout` never extends a deadline: if the parent's is earlier, the child simply keeps the parent's deadline, so both are equal. The child is done after ~50 ms with `context.DeadlineExceeded`. This is how a request's remaining budget propagates to every downstream call.",
    },
    {
      kind: 'mcq',
      prompt: "A call stack is 4 services deep, and **each** layer makes up to 3 attempts. The bottom dependency fails every request. How many requests can it receive for one user request?",
      options: ['3', '12', '81', '64'],
      answer: 2,
      explanation: "Each layer multiplies: 3 × 3 × 3 × 3 = 3⁴ = 81. (With 5 layers it is 3⁵ = 243, the example in the AWS Builders' Library.) Retry at one layer and use retry budgets.",
    },
    {
      kind: 'findbug',
      prompt: "Thousands of mobile clients use this helper. After a 2-second backend blip, the backend receives synchronized waves of traffic, and requests continue after users have cancelled. Which line is the main problem?",
      code: `func fetch(ctx context.Context, c *http.Client, url string) (*http.Response, error) {
	var lastErr error
	for attempt := 0; attempt < 3; attempt++ {
		req, _ := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
		resp, err := c.Do(req)
		if err == nil && resp.StatusCode < 500 {
			return resp, nil
		}
		if err == nil {
			resp.Body.Close()
			lastErr = fmt.Errorf("status %d", resp.StatusCode)
		} else {
			lastErr = err
		}
		time.Sleep(100 * time.Millisecond << attempt)
	}
	return nil, lastErr
}`,
      bugLines: [15],
      explanation: "The sleep has **no jitter**, so every client that failed at the same moment retries at the same moments (100 ms, 200 ms later): synchronized waves. And `time.Sleep` ignores `ctx`, so a cancelled request keeps sleeping and retrying. Use a full-jitter delay and `select` on `time.After(d)` and `ctx.Done()`. (It also sleeps after the last attempt.)",
    },
    {
      kind: 'mcq',
      prompt: "A circuit breaker is **half-open**. What happens next?",
      options: [
        'All traffic flows again; the breaker closes after the cooldown automatically',
        'A limited number of trial requests are allowed; success closes the breaker, failure re-opens it',
        'Requests are queued until the dependency reports healthy',
        'Only retries are allowed through',
      ],
      answer: 1,
      explanation: "Half-open is a probe state: let a little traffic through to test recovery. Letting all traffic through at once would hit a recovering service with the full load (a thundering herd).",
    },
  ],
  exercises: [
    {
      id: 'b7-resilience-ex1',
      title: 'Capped exponential backoff with injected jitter',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Backoff(attempt, base, maxDelay, jitter)` returning `jitter(min(maxDelay, base × 2^attempt))`, where `attempt` starts at 0.",
        "Jitter is injected as a function so tests are deterministic: the identity function gives the ceiling itself; full jitter is `func(d) Duration { return Duration(r.Int64N(int64(d))) }` with a seeded `*rand.Rand`. It must not overflow for huge `attempt` values (`base << attempt` does).",
      ),
      starter: backoffStarter,
      solution: backoffSolution,
      hints: [
        "Start with `ceiling := base` and double it at most `attempt` times.",
        "Stop doubling as soon as `ceiling >= maxDelay`; that also prevents overflow.",
        "Call `jitter` exactly once, with `min(ceiling, maxDelay)`.",
      ],
      check: { type: 'test', testCode: backoffTest },
      expectedOutputDescription: "`go test` passes: doubling then capping, no overflow, jitter receives the ceiling, full jitter stays in range.",
    },
    {
      id: 'b7-resilience-ex2',
      title: 'Circuit breaker with a fake clock',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement the `Breaker` state machine described in the doc comment: `Allow()` before a call, `Record(success)` after it, and `State()`.",
        "- Closed → Open after `Threshold` **consecutive** failures (a success resets the count).\n- Open: reject until `Cooldown` has elapsed since opening (use `b.Now()`, never `time.Now()`); then the next `Allow` moves to HalfOpen and returns true.\n- HalfOpen: reject other callers; a successful trial closes the breaker, a failed one re-opens it with a fresh cooldown.",
        "The tests drive time with a fake clock. (A real breaker also needs a mutex; the tests here are single-goroutine.)",
      ),
      starter: breakerStarter,
      solution: breakerSolution,
      hints: [
        "You need three private fields: the current state, the consecutive failure count, and when the breaker opened.",
        "In `Allow`, a `switch b.state` with three cases keeps the transitions readable.",
        "In `Record(false)`, a failure while half-open re-opens immediately regardless of the count; set `openedAt = b.Now()` whenever you open.",
      ],
      check: { type: 'test', testCode: breakerTest },
      expectedOutputDescription: "`go test` passes the open, half-open trial and re-open-with-fresh-cooldown tests.",
    },
  ],
  realWorld: md(
    "- **AWS**: the Builders' Library article \"Timeouts, retries, and backoff with jitter\" (Marc Brooker) explains choosing timeouts from downstream latency percentiles, the 243× amplification of retries in a five-deep stack, retrying at a single point, and local retry limits with a token bucket. The AWS Architecture Blog post \"Exponential Backoff And Jitter\" compares no jitter, full jitter, equal jitter and decorrelated jitter in simulation; AWS SDKs implement backoff with jitter and client-side retry throttling.\n- **Google SRE**: the SRE book chapters \"Handling Overload\" and \"Addressing Cascading Failures\" describe per-client retry budgets, deadline propagation, load shedding and the danger of retries during overload.\n- **Circuit breaker**: popularized by Michael Nygard's *Release It!* and described by Martin Fowler (\"CircuitBreaker\" bliki). Netflix Hystrix made it mainstream in the JVM world (now in maintenance mode; resilience4j succeeded it); in Go, `sony/gobreaker` is a widely used implementation.\n- **gRPC** carries deadlines across services on the wire (`grpc-timeout`), so a Go gRPC server's `ctx` already contains the caller's remaining budget.",
  ),
  goConnection: {
    lessons: ['l2-errors', 'l3-context-basics', 'l3-context-http', 'l3-http-client-production', 'l4-context-cancel', 'l4-timeouts', 'l4-select-timeouts', 'l7-distributed-failure', 'l7-communication-resilience', 'l7-reliability-overload'],
    note: md(
      "Go's `context` package is the language-level home of timeouts: deadlines propagate through function arguments and across gRPC calls, and `select` on `ctx.Done()` makes any wait cancellable. Retry decisions rely on error values (`errors.Is(err, context.DeadlineExceeded)`, sentinel and typed errors from Level 2). A breaker is a small state machine guarded by a `sync.Mutex`, tested with an injected clock (the same dependency-injection technique as the Go track's testing lessons). Level 7's resilience and overload lessons apply all three to real gRPC/HTTP services.",
    ),
  },
  summary: [
    'Every remote call needs a deadline; in Go use context.WithTimeout from the incoming request context, and remember deadlines only shrink as they propagate.',
    'Retry only transient failures of idempotent operations, with capped exponential backoff, full jitter and a small attempt limit, stopping when the context is done.',
    'Retries multiply across layers (3 attempts × 5 layers = 243×); retry at one layer and cap retries with a budget.',
    'A circuit breaker (closed → open → half-open) fails fast for a failing dependency and probes recovery with limited trial traffic.',
    'Client and server timeouts protect different sides; use both, plus bounded concurrency and load shedding against overload.',
  ],
  furtherReading: [
    { title: "Timeouts, retries, and backoff with jitter (Amazon Builders' Library)", url: 'https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/', kind: 'blog' },
    { title: 'Exponential Backoff And Jitter (AWS Architecture Blog)', url: 'https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/', kind: 'blog' },
    { title: 'Google SRE book: Addressing Cascading Failures', url: 'https://sre.google/sre-book/addressing-cascading-failures/', kind: 'book' },
    { title: 'Martin Fowler: CircuitBreaker', url: 'https://martinfowler.com/bliki/CircuitBreaker.html', kind: 'blog' },
    { title: 'Go: package context', url: 'https://pkg.go.dev/context', kind: 'package' },
  ],
	thinking: {
		model: 'Every remote call is a bet that the other side will answer soon. Timeouts cap what you lose on the bet, retries place it again, and circuit breakers stop betting on a side that keeps losing. The danger is that each layer makes these bets independently, so well-meant retries multiply into a flood that keeps a struggling service down.',
		questions: [
			'What is the deadline for this call, and is it derived from the caller\'s remaining time?',
			'Is this failure transient, and is the operation idempotent, so a retry is safe?',
			'How many layers above and below also retry, and what is the worst-case multiplication?',
			'When the dependency is down, do we fail fast or pile up waiting goroutines?',
			'What do we return when the dependency fails: an error, a cached value, a degraded response?',
		],
		approach: [
			'Put a deadline on every outbound call using `context.WithTimeout` from the request context.',
			'Choose one layer to retry, usually the one closest to the failure, and retry only transient errors on idempotent operations.',
			'Use capped exponential backoff with full jitter, a small attempt limit, and a retry budget across all requests.',
			'Add a circuit breaker for dependencies that fail hard, and bounded concurrency or load shedding to protect yourself.',
			'Test with fault injection (latency, errors, dead dependency) and watch the retry rate and the downstream load.',
		],
		rulesOfThumb: [
			'The default `http.Client` has no timeout; always set one, or use a context deadline per request.',
			'Two or three attempts is usually enough; beyond that you mostly add load to something already failing.',
			'Retrying at every layer multiplies: 3 attempts at each of 4 layers is 81 calls for one user request.',
			'A fallback that is never exercised will fail when you need it; test it like a feature.',
		],
		misconceptions: [
			{ myth: 'More retries make a system more reliable.', reality: 'During an outage, retries multiply load on the failing service and can turn a short blip into a long cascading failure.' },
			{ myth: 'A circuit breaker fixes a failing dependency.', reality: 'It only stops you waiting on it and gives it room to recover; you still need a fallback or a clear error.' },
		],
		models: ['what-if-it-fails', 'blast-radius', 'assume-it-happens-twice'],
	},
}
