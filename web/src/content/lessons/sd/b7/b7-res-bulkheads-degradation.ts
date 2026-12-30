import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"errors"
	"fmt"
)

var ErrBulkheadFull = errors.New("bulkhead full")

// Bulkhead caps concurrent calls to ONE dependency with a buffered channel
// used as a counting semaphore. TryAcquire never waits: when every slot is
// taken it rejects at once, so callers fail fast instead of queueing.
type Bulkhead struct {
	name  string
	slots chan struct{}
}

func NewBulkhead(name string, max int) *Bulkhead {
	return &Bulkhead{name: name, slots: make(chan struct{}, max)}
}

func (b *Bulkhead) TryAcquire() bool {
	select {
	case b.slots <- struct{}{}:
		return true
	default:
		return false
	}
}

func (b *Bulkhead) Release()    { <-b.slots }
func (b *Bulkhead) InUse() int { return len(b.slots) }

// Do runs fn inside the bulkhead, or returns ErrBulkheadFull.
func (b *Bulkhead) Do(fn func() (string, error)) (string, error) {
	if !b.TryAcquire() {
		return "", fmt.Errorf("%s: %w", b.name, ErrBulkheadFull)
	}
	defer b.Release()
	return fn()
}

// Recommendations degrade to a static "popular items" list on any failure.
func Recommendations(b *Bulkhead, call func() (string, error)) string {
	recs, err := b.Do(call)
	if err != nil {
		fmt.Println("  fallback because:", err)
		return "popular items (static)"
	}
	return recs
}

func main() {
	recs := NewBulkhead("recommendations", 3)
	pay := NewBulkhead("payments", 5)

	// The recommendations service hangs: 3 in-flight calls hold every slot.
	for range 3 {
		recs.TryAcquire() // stands in for calls that are stuck waiting
	}
	fmt.Println("recommendations in use:", recs.InUse(), "of", cap(recs.slots))

	// A 4th caller is rejected instantly and gets the degraded response.
	fmt.Println("page shows:", Recommendations(recs, func() (string, error) {
		return "personalised picks", nil
	}))

	// Payments has its own pool, so the hang does not touch it.
	out, err := pay.Do(func() (string, error) { return "charged order 42", nil })
	fmt.Println("payments:", out, err)

	// The hung calls finally time out and release their slots.
	for range 3 {
		recs.Release()
	}
	fmt.Println("page shows:", Recommendations(recs, func() (string, error) {
		return "personalised picks", nil
	}))
}
`

const bulkheadStarter = `package main

import (
	"context"
	"fmt"
)

// Bulkhead limits how many calls to one dependency may run at the same time.
type Bulkhead struct {
	slots chan struct{}
}

func New(max int) *Bulkhead {
	return &Bulkhead{slots: make(chan struct{}, max)}
}

// TryAcquire takes a slot if one is free and reports whether it did. It never waits.
func (b *Bulkhead) TryAcquire() bool {
	// TODO: take a slot without blocking; report whether you got one.
	return true
}

// Acquire waits for a free slot until ctx is done. It returns nil once it holds
// a slot, or ctx.Err() if the context ends first (without taking a slot).
func (b *Bulkhead) Acquire(ctx context.Context) error {
	// TODO: wait for a slot OR for ctx to be done, whichever comes first.
	return nil
}

// Release frees a slot taken by TryAcquire or Acquire.
func (b *Bulkhead) Release() {
	// TODO
}

// InUse reports how many slots are currently taken.
func (b *Bulkhead) InUse() int { return len(b.slots) }

func main() {
	b := New(2)
	fmt.Println(b.TryAcquire(), b.TryAcquire(), b.TryAcquire(), b.InUse())
}
`

const bulkheadSolution = `package main

import (
	"context"
	"fmt"
)

// Bulkhead limits how many calls to one dependency may run at the same time.
type Bulkhead struct {
	slots chan struct{}
}

func New(max int) *Bulkhead {
	return &Bulkhead{slots: make(chan struct{}, max)}
}

// TryAcquire takes a slot if one is free and reports whether it did. It never waits.
func (b *Bulkhead) TryAcquire() bool {
	select {
	case b.slots <- struct{}{}:
		return true
	default:
		return false
	}
}

// Acquire waits for a free slot until ctx is done. It returns nil once it holds
// a slot, or ctx.Err() if the context ends first (without taking a slot).
func (b *Bulkhead) Acquire(ctx context.Context) error {
	select {
	case b.slots <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Release frees a slot taken by TryAcquire or Acquire.
func (b *Bulkhead) Release() { <-b.slots }

// InUse reports how many slots are currently taken.
func (b *Bulkhead) InUse() int { return len(b.slots) }

func main() {
	b := New(2)
	fmt.Println(b.TryAcquire(), b.TryAcquire(), b.TryAcquire(), b.InUse())
}
`

const bulkheadTest = `package main

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestTryAcquireRejectsWhenFull(t *testing.T) {
	b := New(2)
	if !b.TryAcquire() || !b.TryAcquire() {
		t.Fatal("TryAcquire should succeed while slots are free")
	}
	if b.TryAcquire() {
		t.Fatal("TryAcquire succeeded with all 2 slots taken")
	}
	if b.InUse() != 2 {
		t.Fatalf("InUse() = %d, want 2", b.InUse())
	}
	b.Release()
	if b.InUse() != 1 || !b.TryAcquire() {
		t.Fatal("a released slot should be reusable")
	}
}

func TestAcquireGivesUpWhenContextEnds(t *testing.T) {
	b := New(1)
	if err := b.Acquire(context.Background()); err != nil {
		t.Fatalf("first Acquire: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	err := b.Acquire(ctx)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("Acquire on a full bulkhead = %v, want context.DeadlineExceeded", err)
	}
	if b.InUse() != 1 {
		t.Fatalf("a failed Acquire must not take a slot: InUse() = %d, want 1", b.InUse())
	}
}

func TestAcquireWaitsForRelease(t *testing.T) {
	b := New(1)
	b.TryAcquire()
	got := make(chan error, 1)
	go func() { got <- b.Acquire(context.Background()) }()
	select {
	case <-got:
		t.Fatal("Acquire returned while the only slot was taken")
	case <-time.After(20 * time.Millisecond):
	}
	b.Release()
	select {
	case err := <-got:
		if err != nil {
			t.Fatalf("Acquire after Release = %v, want nil", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Acquire did not return after a slot was released")
	}
}

func TestNeverMoreThanMaxConcurrent(t *testing.T) {
	const max = 3
	b := New(max)
	var cur, peak atomic.Int64
	var wg sync.WaitGroup
	for range 50 {
		wg.Go(func() {
			if err := b.Acquire(context.Background()); err != nil {
				t.Error(err)
				return
			}
			n := cur.Add(1)
			for {
				p := peak.Load()
				if n <= p || peak.CompareAndSwap(p, n) {
					break
				}
			}
			time.Sleep(time.Millisecond)
			cur.Add(-1)
			b.Release()
		})
	}
	wg.Wait()
	if p := peak.Load(); p > max {
		t.Fatalf("peak concurrency %d exceeded the limit %d", p, max)
	}
	if b.InUse() != 0 {
		t.Fatalf("InUse() = %d after all calls finished, want 0", b.InUse())
	}
}
`

const staleStarter = `package main

import (
	"errors"
	"fmt"
	"time"
)

// StaleFallback serves the last good value when the dependency fails,
// but only while that value is at most MaxStale old.
type StaleFallback struct {
	MaxStale time.Duration
	Now      func() time.Time

	value string
	at    time.Time
	has   bool
}

// Get calls fetch.
//   - On success: remember the value and when it was fetched; return (value, false, nil).
//   - On failure: if a remembered value exists and its age is <= MaxStale,
//     return (remembered, true, nil): a degraded but useful answer.
//   - Otherwise return ("", false, err) with the fetch error.
func (s *StaleFallback) Get(fetch func() (string, error)) (string, bool, error) {
	// TODO: remember successful values and fall back to a recent one on error.
	v, err := fetch()
	return v, false, err
}

func main() {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	s := &StaleFallback{MaxStale: time.Minute, Now: func() time.Time { return now }}
	fmt.Println(s.Get(func() (string, error) { return "EUR/USD 1.08", nil }))
	now = now.Add(30 * time.Second)
	fmt.Println(s.Get(func() (string, error) { return "", errors.New("rates API down") }))
}
`

const staleSolution = `package main

import (
	"errors"
	"fmt"
	"time"
)

// StaleFallback serves the last good value when the dependency fails,
// but only while that value is at most MaxStale old.
type StaleFallback struct {
	MaxStale time.Duration
	Now      func() time.Time

	value string
	at    time.Time
	has   bool
}

// Get calls fetch.
//   - On success: remember the value and when it was fetched; return (value, false, nil).
//   - On failure: if a remembered value exists and its age is <= MaxStale,
//     return (remembered, true, nil): a degraded but useful answer.
//   - Otherwise return ("", false, err) with the fetch error.
func (s *StaleFallback) Get(fetch func() (string, error)) (string, bool, error) {
	v, err := fetch()
	if err == nil {
		s.value, s.at, s.has = v, s.Now(), true
		return v, false, nil
	}
	if s.has && s.Now().Sub(s.at) <= s.MaxStale {
		return s.value, true, nil
	}
	return "", false, err
}

func main() {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	s := &StaleFallback{MaxStale: time.Minute, Now: func() time.Time { return now }}
	fmt.Println(s.Get(func() (string, error) { return "EUR/USD 1.08", nil }))
	now = now.Add(30 * time.Second)
	fmt.Println(s.Get(func() (string, error) { return "", errors.New("rates API down") }))
}
`

const staleTest = `package main

import (
	"errors"
	"testing"
	"time"
)

var errDown = errors.New("down")

func ok(v string) func() (string, error) { return func() (string, error) { return v, nil } }
func fail() (string, error)               { return "", errDown }

func setup() (*StaleFallback, *time.Time) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	s := &StaleFallback{MaxStale: time.Minute}
	s.Now = func() time.Time { return now }
	return s, &now
}

func TestFreshValue(t *testing.T) {
	s, _ := setup()
	v, stale, err := s.Get(ok("a"))
	if v != "a" || stale || err != nil {
		t.Fatalf("Get(ok) = (%q, %v, %v), want (a, false, nil)", v, stale, err)
	}
}

func TestNoPreviousValueReturnsError(t *testing.T) {
	s, _ := setup()
	v, stale, err := s.Get(fail)
	if !errors.Is(err, errDown) || v != "" || stale {
		t.Fatalf("first Get(fail) = (%q, %v, %v), want (empty, false, errDown)", v, stale, err)
	}
}

func TestServesStaleWithinWindow(t *testing.T) {
	s, now := setup()
	s.Get(ok("a"))
	*now = now.Add(time.Minute) // exactly MaxStale old: still allowed
	v, stale, err := s.Get(fail)
	if v != "a" || !stale || err != nil {
		t.Fatalf("Get(fail) at age 1m = (%q, %v, %v), want (a, true, nil)", v, stale, err)
	}
}

func TestTooStaleReturnsError(t *testing.T) {
	s, now := setup()
	s.Get(ok("a"))
	*now = now.Add(time.Minute + time.Second)
	v, stale, err := s.Get(fail)
	if !errors.Is(err, errDown) || v != "" || stale {
		t.Fatalf("Get(fail) at age 61s = (%q, %v, %v), want (empty, false, errDown)", v, stale, err)
	}
}

func TestSuccessRefreshesTimestamp(t *testing.T) {
	s, now := setup()
	s.Get(ok("a"))
	*now = now.Add(50 * time.Second)
	s.Get(ok("b"))
	*now = now.Add(50 * time.Second) // 100s after "a", 50s after "b"
	v, stale, err := s.Get(fail)
	if v != "b" || !stale || err != nil {
		t.Fatalf("Get(fail) = (%q, %v, %v), want (b, true, nil)", v, stale, err)
	}
}
`

export const lesson: Lesson = {
  id: 'b7-res-bulkheads-degradation',
  moduleId: 'b7-m1-resilience',
  title: 'Bulkheads, fallbacks and graceful degradation',
  minutes: 14,
  glossary: ['sd-bulkhead', 'sd-graceful-degradation', 'sd-fallback', 'sd-fail-open-closed', 'sd-load-shedding', 'sd-cascading-failure'],
  objectives: [
    'Explain how one slow dependency exhausts a shared pool of workers, connections or goroutines',
    'Isolate dependencies with per-dependency bulkheads (bounded concurrency) built from a semaphore',
    'Choose a fallback (cached, static, default, or a clear error) and know when a fallback is more dangerous than failing',
    'Design graceful degradation: which features to switch off first so the core of the product keeps working',
  ],
  skills: ['reliability', 'distributed'],
  intro: md(
    "The previous lesson (**Timeouts, retries and circuit breakers**) bounded how long one call can take. This lesson bounds **how much of your service** one dependency can take. A product page calls payments, inventory, reviews and recommendations. If recommendations hangs and every request waits on it, every worker goroutine, every pooled connection and every slot in the load balancer ends up stuck behind the hung calls, and checkout stops working too, although nothing is wrong with payments.",
    "Three related ideas fix this. A **bulkhead** gives each dependency its own bounded share of resources, so a failure fills only its own compartment. A **fallback** is what a request returns when a dependency is unavailable: cached data, a sensible default, or an honest error. **Graceful degradation** is the product-level decision about which features may disappear under stress so the important ones keep working.",
  ),
  analogy: md(
    "A ship's hull is divided by **bulkheads** into watertight compartments: a hole floods one compartment, not the whole ship. A restaurant does the same when the dessert station breaks: it stops offering desserts (degradation), offers fruit instead (fallback), and keeps serving main courses, rather than letting every waiter queue at the broken station until no tables are served at all.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'bulkhead' } },
    caption: md(
      "Simulation (queueing model, synthetic numbers). 30% of requests also call a recommendations API that has become slow (2 s), and every request in flight holds a server slot while it waits. Run it without a bulkhead: the slow calls take most of the slots, and about half of the requests that never touch recommendations time out behind them. Turn on the **bulkhead** (10 concurrent calls per server): extra calls fail fast to a fallback, and the other 70% of requests are served normally. Then try a bulkhead as large as the server's capacity and watch the protection disappear.",
    ),
  },
  internals: md(
    "### Why shared pools fail together",
    "By Little's law, the number of requests in flight is arrival rate × time in system. If recommendations normally answers in 20 ms and you serve 500 req/s, about 10 calls are in flight. If it starts taking 10 s (until your timeout), the same traffic needs **5,000** in-flight calls. With one shared pool of, say, 200 worker goroutines or 100 HTTP connections, those slots are all held by recommendations calls and nothing else gets one. Timeouts bound the damage per call; they do not stop the pool from filling during the timeout window.",
    "### Bulkheads: one bounded pool per dependency",
    "- **Concurrency bulkhead (semaphore)**: at most N calls to a dependency in flight. In Go this is a buffered channel of capacity N (or `golang.org/x/sync/semaphore`, which is not in the standard library). A non-blocking acquire (`select` with `default`) rejects instantly; a blocking acquire waits but should be bounded by the request's context.\n- **Pool bulkhead**: separate connection pools or `http.Transport`s per dependency (`MaxConnsPerHost` limits connections per host on one transport), separate `database/sql` pools for OLTP and reporting, separate worker pools for different queues.\n- **Deployment bulkhead**: separate instances or clusters for different customers or traffic classes (a batch API on its own pods, a noisy tenant on its own shard), so even CPU and memory are not shared. **Cell-based architecture** and shuffle sharding are large-scale forms of this.",
    "Sizing: the limit should be roughly the dependency's healthy concurrency (Little's law: target throughput × normal latency) plus headroom, not the caller's total capacity. Too large and it no longer protects anything; too small and normal bursts are rejected.",
    "### Fallbacks",
    "When a call is rejected by a bulkhead, short-circuited by a breaker or times out, decide per call site:\n- **Cached or stale data** (last good exchange rates, last known stock level) with an explicit staleness limit.\n- **Static default** (a \"popular items\" list instead of personalised recommendations; a default avatar).\n- **Omit the feature** (render the page without the reviews widget).\n- **Fail clearly** (`503` with `Retry-After`) when there is no safe substitute. For money, permissions and correctness-critical data, a wrong answer is worse than no answer: never fall back to \"allow\" in an authorization check or to \"in stock\" for inventory you cannot verify.",
    "### Graceful degradation",
    "Rank features by importance **before** the incident: checkout and login are critical; recommendations, reviews, personalisation and analytics are optional. Optional features get small bulkheads, short timeouts and fallbacks; under load you can switch them off with feature flags (a \"degraded mode\"), or the service sheds lower-priority traffic first. Critical-path features get the remaining capacity.",
  ),
  deepDive: md(
    "### The case against fallbacks",
    "The Amazon Builders' Library article \"Avoiding fallback in distributed systems\" argues that many fallbacks make outages worse: the fallback path runs rarely, so it is poorly tested and can fail itself, and it can put **new** load on another system exactly when things are already failing (for example, every server switching from a cache to the database at once). Their guidance favours making the primary path more reliable, and, when a fallback is needed, using one that is exercised continuously (for example, always pushing data to a local copy and always reading from it), rather than a code path that only runs during failure.",
    "Practical consequence: prefer fallbacks that are **cheaper** than the primary (static data, a local copy) over fallbacks that call a different remote system, and test them regularly (fault injection, chaos experiments in Module 4).",
    "### Load shedding by priority",
    "The SRE book's \"Handling Overload\" chapter describes tagging requests with a **criticality** and shedding the least critical first when a backend is overloaded. It is graceful degradation applied to traffic rather than features: background batch jobs and prefetches are rejected before user-facing requests.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A product page with one bulkhead per dependency',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Browser', x: 70, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 230, y: 300, replicas: 2 },
            { id: 'page', kind: 'go-service', label: 'product-page', x: 430, y: 300, replicas: 3, config: { 'workers': 200 } },
            { id: 'pay', kind: 'microservice', label: 'payments (critical)', x: 720, y: 110, replicas: 3, config: { bulkhead: 'max 80 in flight', timeout: '2s', fallback: 'none: 503' } },
            { id: 'inv', kind: 'microservice', label: 'inventory (critical)', x: 760, y: 240, replicas: 3, config: { bulkhead: 'max 60', timeout: '300ms', fallback: 'none: hide Buy button' } },
            { id: 'rec', kind: 'microservice', label: 'recommendations (optional)', x: 760, y: 370, replicas: 2, config: { bulkhead: 'max 20', timeout: '150ms', fallback: 'static popular list' } },
            { id: 'cache', kind: 'redis', label: 'Popular-items cache', x: 520, y: 500 },
            { id: 'rev', kind: 'microservice', label: 'reviews (optional)', x: 760, y: 500, replicas: 2, config: { bulkhead: 'max 20', timeout: '200ms', fallback: 'omit widget' } },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'page', protocol: 'http' },
            { id: 'e3', from: 'page', to: 'pay', protocol: 'grpc' },
            { id: 'e4', from: 'page', to: 'inv', protocol: 'grpc' },
            { id: 'e5', from: 'page', to: 'rec', protocol: 'grpc', label: 'bulkhead 20' },
            { id: 'e6', from: 'page', to: 'rev', protocol: 'grpc', label: 'bulkhead 20' },
            { id: 'e7', from: 'page', to: 'cache', protocol: 'redis', label: 'fallback data' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Recommendations hangs',
              steps: [
                { edge: 'e1' },
                { edge: 'e2' },
                { edge: 'e5', note: 'The 20 recommendation slots are all held by hung calls; this call is rejected instantly by the bulkhead.' },
                { edge: 'e7', note: 'Fallback: read the precomputed popular-items list (a cheap local path, refreshed continuously).' },
                { edge: 'e7', reverse: true },
                { edge: 'e4', note: 'Inventory has its own slots, untouched by the hang.' },
                { edge: 'e4', reverse: true },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true, note: 'The page renders with generic recommendations; checkout keeps working.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each dependency gets a concurrency limit sized for its healthy load, a timeout and a decided fallback. Optional features get small limits and cheap fallbacks; critical ones get no fallback that could produce a wrong answer. The sum of the bulkheads can exceed the worker count; what matters is that no single dependency can take all of it.",
    ),
  },
  tradeoffs: md(
    "### Bulkhead size",
    "Small bulkheads isolate well but reject legitimate bursts and waste capacity that sits idle in other compartments; large ones share capacity well but protect less. Size from measured concurrency (throughput × p99 latency) with headroom, and alert on rejection counts so you notice when a limit is too tight.",
    "### Reject vs wait",
    "A non-blocking bulkhead fails instantly and keeps latency predictable; a blocking one with a short wait absorbs small bursts but adds queueing delay. Waiting is only acceptable when bounded by the request's deadline.",
    "### Fallback vs error",
    "Fallbacks keep the experience usable but can hide outages, serve stale or wrong data, and add load elsewhere. For optional, read-only features a static or cached fallback is usually right; for writes, money, inventory and authorization, a clear error is usually right. Whatever you choose, record that a fallback was served (metric and log) so it is visible.",
    "### Isolation granularity",
    "Per-dependency bulkheads inside a process are cheap. Separate deployments per traffic class or tenant isolate CPU and memory too but cost more infrastructure and operational effort.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `recommendations in use: 3 of 3
  fallback because: recommendations: bulkhead full
page shows: popular items (static)
payments: charged order 42 <nil>
page shows: personalised picks`,
  },
  walkthrough: [
    { lines: [10, 20], text: "A **bulkhead** is a buffered channel used as a counting semaphore: its capacity is the maximum number of concurrent calls to one dependency, and `len` is the number in flight." },
    { lines: [22, 32], text: "`TryAcquire` sends into the channel inside a `select` with a `default`, so it **never blocks**: if every slot is taken it returns false at once. `Release` receives one value to free a slot." },
    { lines: [34, 41], text: "`Do` wraps a call: reject with a wrapped `ErrBulkheadFull` sentinel (so callers can test it with `errors.Is`), or run the call and release the slot with `defer`, even if the call panics or returns an error." },
    { lines: [43, 51], text: "The **fallback** lives at the call site, where the business decision is made: for recommendations any failure (rejection, timeout, error) degrades to a static list. A payments call site would not do this." },
    { lines: [53, 61], text: "Two independent bulkheads. To keep the output deterministic, three `TryAcquire` calls stand in for three requests stuck on a hung recommendations service; every slot is now taken." },
    { lines: [63, 70], text: "The fourth recommendations call is rejected instantly and the page gets the fallback. The payments call goes through its **own** bulkhead and succeeds: the failure is contained to one compartment." },
    { lines: [72, 78], text: "When the hung calls end (their timeouts fire) the slots are released and the next request gets personalised results again. No restart or manual reset is needed." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'custom' } },
    instructions: md(
      "**In the simulation (model):**",
      "1. Enable the database, set **Query time** to its maximum and run. Watch database connections saturate, **waiting** grow, and response time and timeouts rise for all requests.\n2. Turn on **Bound each server's queue** with a small capacity and set a **Client timeout**. Rejections now appear early, and the latency of the requests that are accepted stops growing without limit. This is the containment idea behind a bulkhead.\n3. Turn on the **Cache** with a high hit rate: requests served from the cache no longer depend on the slow tier, a form of degradation where most reads still work.",
      "**In the Go example (real execution):**",
      "1. On line 55 change the payments bulkhead to use `recs` instead of creating `pay`: `pay := recs`. Now payments fails with `recommendations: bulkhead full`: one shared pool means one failure takes both features down.\n2. Change the recommendations bulkhead size on line 54 to `4`. The fourth call now succeeds even while three are stuck; a bulkhead that is too large stops protecting anything.",
    ),
  },
  production: md(
    "### Go building blocks",
    fence(`// One transport per dependency gives each its own connection pool.
recsClient := &http.Client{
	Timeout: 150 * time.Millisecond,
	Transport: &http.Transport{MaxConnsPerHost: 20, MaxIdleConnsPerHost: 20},
}

// A semaphore with a context-bounded wait.
select {
case sem <- struct{}{}:
	defer func() { <-sem }()
case <-ctx.Done():
	return fallback(), nil
}`),
    "- `database/sql`: `SetMaxOpenConns` bounds one pool; use separate `*sql.DB` handles (or separate replicas) for reporting queries so they cannot starve request-path queries.\n- `golang.org/x/sync/semaphore` (weighted semaphore) and `golang.org/x/sync/errgroup` (`SetLimit`) are common outside the standard library; a buffered channel is enough for most bulkheads.\n- Export per-bulkhead metrics: in-flight, rejections, and fallbacks served. A spike in fallbacks is a user-visible degradation even when the error rate looks fine.\n- Keep fallback data fresh **continuously** (e.g. a popular-items list rebuilt every few minutes), so the fallback path is exercised in normal operation, not only during incidents.\n- Document degraded mode in the runbook: which flags turn off which features, in what order, and who decides.",
  ),
  mistakes: [
    {
      title: 'One shared pool for every dependency',
      wrong: `var client = &http.Client{Timeout: 5 * time.Second} // used for every backend`,
      right: `var (
	paymentsClient = &http.Client{Timeout: 2 * time.Second, Transport: &http.Transport{MaxConnsPerHost: 80}}
	recsClient     = &http.Client{Timeout: 150 * time.Millisecond, Transport: &http.Transport{MaxConnsPerHost: 20}}
)`,
      explanation: "With one transport (and no `MaxConnsPerHost`), a hung dependency can take every connection and every waiting goroutine, so healthy dependencies queue behind it. Separate pools and limits per dependency keep the failure in its own compartment.",
    },
    {
      title: 'A fallback that gives a wrong answer',
      wrong: `allowed, err := authz.Check(ctx, user, doc)
if err != nil {
	allowed = true // keep the page working
}`,
      right: `allowed, err := authz.Check(ctx, user, doc)
if err != nil {
	return http.StatusServiceUnavailable // fail closed
}`,
      explanation: "Failing **open** on an authorization, payment or fraud check turns an outage into a security or financial incident. Fallbacks are for optional features; correctness-critical checks fail closed with a clear error.",
    },
    {
      title: 'A fallback that moves the load somewhere weaker',
      explanation: "\"If the cache is down, read from the database\" sounds safe, but every server does it at the same moment and the database receives the full uncached load it was never sized for, so the database goes down too. Prefer fallbacks that are cheaper than the primary, or shed load instead.",
    },
    {
      title: 'Silent degradation',
      explanation: "If fallbacks are not counted, a dependency can be broken for days while dashboards show 100% success. Emit a metric and a log attribute whenever a fallback or a bulkhead rejection happens, and include them in the SLO discussion.",
    },
  ],
  bestPractices: [
    "Give every remote dependency its own concurrency limit (semaphore or pool), sized from its healthy throughput × latency plus headroom.",
    "Decide the fallback per call site in advance: cached, static, omit, or a clear error; never fail open on authorization, payments or correctness-critical data.",
    "Prefer fallbacks that are cheaper than the primary and are exercised continuously, not code that only runs during an outage.",
    "Classify features as critical or optional and give optional ones small bulkheads, short timeouts and a feature flag for degraded mode.",
    "Measure rejections and fallbacks served, and test them with fault injection.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A service handles 400 req/s; each request calls dependency D, which normally answers in 25 ms. D starts timing out after 2 s. Roughly how many calls to D are in flight during the incident, compared to normal?",
      options: ['10 normally, 800 during the incident', '400 normally, 400 during the incident', '25 normally, 2,000 during the incident', 'It does not change; the timeout bounds it'],
      answer: 0,
      explanation: "Little's law: in-flight = arrival rate × time in system. 400 × 0.025 s = 10; 400 × 2 s = 800. The timeout bounds each call but the pool still needs 80× more slots, which is why a bulkhead caps D's share.",
    },
    {
      kind: 'predict',
      prompt: "What does this bulkhead print?",
      code: `package main

import "fmt"

func main() {
	sem := make(chan struct{}, 2)
	try := func() bool {
		select {
		case sem <- struct{}{}:
			return true
		default:
			return false
		}
	}
	fmt.Println(try(), try(), try())
	<-sem
	fmt.Println(try(), len(sem))
}`,
      answer: `true true false
true 2`,
      explanation: "Capacity 2: the first two sends succeed, the third hits `default` and is rejected without blocking. Releasing one slot (`<-sem`) lets the next try succeed, leaving 2 in flight.",
    },
    {
      kind: 'mcq',
      prompt: "Which fallback is the most appropriate?",
      options: [
        'Authorization service unavailable → allow the request so users are not blocked',
        'Inventory service unavailable → show every item as in stock',
        'Recommendations unavailable → show a precomputed popular-items list',
        'Cache unavailable → send every read to the primary database',
      ],
      answer: 2,
      explanation: "Recommendations are optional and a static list is cheap and harmless. Failing open on authorization is a security hole, fake stock causes oversold orders, and redirecting all cache traffic to the database can overload it.",
    },
    {
      kind: 'mcq',
      prompt: "Why does the Amazon Builders' Library advise caution with fallbacks?",
      options: [
        'Fallbacks are always slower than the primary path',
        'Fallback paths run rarely, are hard to test, and can add load or fail exactly when the system is already in trouble',
        'Fallbacks violate the CAP theorem',
        'Clients cannot tell a fallback response from a normal one',
      ],
      answer: 1,
      explanation: "Rarely-used code paths tend to be broken when you need them, and switching many servers to a fallback at once can overload whatever the fallback depends on. Prefer fallbacks exercised in normal operation.",
    },
  ],
  exercises: [
    {
      id: 'b7-bulkhead-ex1',
      title: 'A bulkhead with a semaphore',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Complete the `Bulkhead` built on a buffered channel:",
        "- `TryAcquire()` takes a slot if one is free and returns true, otherwise returns false **immediately**.\n- `Acquire(ctx)` waits for a slot, but returns `ctx.Err()` (without taking a slot) if the context ends first.\n- `Release()` frees a slot.",
        "The tests check rejection when full, a context-bounded wait, wake-up after a release, and that 50 concurrent callers never exceed the limit.",
      ),
      starter: bulkheadStarter,
      solution: bulkheadSolution,
      hints: [
        "Sending into the channel takes a slot; receiving from it frees one.",
        "`select { case b.slots <- struct{}{}: ...; default: ... }` never blocks.",
        "For `Acquire`, put the send and `<-ctx.Done()` in the same `select`.",
      ],
      check: { type: 'test', testCode: bulkheadTest },
      expectedOutputDescription: "`go test` passes all four tests.",
    },
    {
      id: 'b7-bulkhead-ex2',
      title: 'Serve stale data, but not too stale',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Exchange rates come from a remote API. When the API fails, showing the last good rate is acceptable for up to `MaxStale`; after that, an error is better than a misleading price.",
        "Implement `Get(fetch)`: on success remember the value and the time (`s.Now()`) and return `(value, false, nil)`; on failure return `(lastValue, true, nil)` if a value exists and its age is **at most** `MaxStale`, otherwise `(\"\", false, err)`.",
      ),
      starter: staleStarter,
      solution: staleSolution,
      hints: [
        "You need three fields: the last value, when it was fetched, and whether there is one at all.",
        "Age is `s.Now().Sub(s.at)`; compare it with `<=`.",
        "Never call `time.Now()` directly: the tests control time through `s.Now`.",
      ],
      check: { type: 'test', testCode: staleTest },
      expectedOutputDescription: "`go test` passes: fresh values, stale within the window, error past it, and refresh on success.",
    },
  ],
  realWorld: md(
    "- **Bulkhead pattern**: named and popularized by Michael Nygard's *Release It!*; documented as a cloud design pattern in the Azure Architecture Center, and implemented in libraries such as resilience4j (semaphore and thread-pool bulkheads) and, historically, Netflix Hystrix, which isolated each dependency in its own thread pool.\n- **Amazon**: the Builders' Library articles \"Using load shedding to avoid overload\" and \"Avoiding fallback in distributed systems\" describe shedding excess work early and preferring fallbacks that are exercised continuously.\n- **Google SRE**: \"Handling Overload\" describes per-request criticality and shedding the least critical traffic first; \"Addressing Cascading Failures\" describes how resource exhaustion in one place spreads.\n- **Generic pattern**: e-commerce and media sites commonly render pages with optional widgets (recommendations, reviews, \"recently viewed\") that disappear or show generic content when their backend is slow, while the core flow keeps working.",
  ),
  goConnection: {
    lessons: ['l4-worker-pool', 'l4-errgroup-semaphore', 'l4-select-timeouts', 'l4-context-cancel', 'l7-reliability-overload', 'b7-rel-resilience-patterns'],
    note: md(
      "A bulkhead in Go is the buffered-channel semaphore from the concurrency lessons, combined with `select` (non-blocking with `default`, or bounded by `ctx.Done()`). Worker pools are bulkheads for background work. Per-dependency `http.Transport` and `sql.DB` pools are bulkheads for connections. Fallbacks are ordinary error handling with sentinel errors (`errors.Is(err, ErrBulkheadFull)`), decided at the call site.",
    ),
  },
  summary: [
    'A slow dependency fills shared pools (goroutines, connections) and takes healthy features down with it; timeouts alone do not prevent this.',
    'A bulkhead caps each dependency\'s concurrent calls; in Go, a buffered channel used as a semaphore.',
    'Fallbacks (cached, static, omit, or a clear error) are decided per call site; never fail open on security or correctness-critical checks.',
    'Graceful degradation ranks features so optional ones are switched off or simplified first under stress.',
    'Prefer fallbacks that are cheap and continuously exercised, and measure every rejection and fallback served.',
  ],
  furtherReading: [
    { title: 'Azure Architecture Center: Bulkhead pattern', url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/bulkhead', kind: 'official' },
    { title: "Avoiding fallback in distributed systems (Amazon Builders' Library)", url: 'https://aws.amazon.com/builders-library/avoiding-fallback-in-distributed-systems/', kind: 'blog' },
    { title: "Using load shedding to avoid overload (Amazon Builders' Library)", url: 'https://aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/', kind: 'blog' },
    { title: 'Google SRE book: Handling Overload', url: 'https://sre.google/sre-book/handling-overload/', kind: 'book' },
    { title: 'golang.org/x/sync/semaphore', url: 'https://pkg.go.dev/golang.org/x/sync/semaphore', kind: 'package' },
  ],
  thinking: {
    model:
      'A ship has watertight compartments so one hole does not sink it. In a service, the water is waiting goroutines and borrowed connections; give each dependency its own compartment, and decide in advance which rooms you will close first when water comes in.',
    questions: [
      'If this dependency became slow (not down), which shared pools would fill up?',
      'How many concurrent calls to this dependency can we afford before others suffer?',
      'When the bulkhead is full, what does this call site return: cached data, a default, nothing, or an error?',
      'Is a fallback ever unsafe here, such as an authorization or payment check?',
      'Which features are optional, and in what order would we switch them off?',
    ],
    approach: [
      'List every dependency on the request path and the pools they share.',
      'Give each one a concurrency cap (a buffered channel as a semaphore) sized from its latency and the traffic you need.',
      'Decide the fallback per call site, and fail closed for security and correctness checks.',
      'Rank features by importance and wire switches to turn optional ones off under stress.',
      'Emit metrics for every rejection and every fallback served, and exercise fallbacks regularly.',
    ],
    rulesOfThumb: [
      'Timeouts limit how long one call waits; bulkheads limit how many wait at once. You need both.',
      'A fallback that is never exercised will fail when you need it.',
      'Make sure the fallback does not move the load onto something weaker.',
      'Degradation should be visible to operators, and often to users too.',
    ],
    misconceptions: [
      {
        myth: 'Good timeouts are enough to contain a slow dependency.',
        reality: 'With enough traffic, calls pile up within the timeout and exhaust shared pools anyway.',
      },
      {
        myth: 'Any answer is better than an error.',
        reality: 'A wrong answer, such as allowing access when the auth check fails, is worse than a clear error.',
      },
    ],
    models: ['blast-radius', 'what-if-it-fails', 'everything-is-a-queue'],
  },
}
