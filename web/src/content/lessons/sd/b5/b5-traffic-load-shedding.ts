import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-traffic-load-shedding',
  moduleId: 'b5-m4-traffic-control',
  title: 'Load shedding and admission control',
  minutes: 14,
  objectives: [
    'Explain why an overloaded server with an unbounded queue serves almost nobody in time (goodput collapse)',
    'Shed load early and cheaply using concurrency limits, bounded queues and queue time as signals',
    'Prioritize critical traffic so overload degrades the least important work first',
    'Distinguish load shedding from rate limiting and know where each belongs',
  ],
  skills: ['scalability', 'reliability', 'backend'],
  intro: md(
    "Rate limiting, from the previous lesson, enforces a *policy*: this client may make 100 requests a minute. **Load shedding** protects *capacity*: whoever is asking, this server can only do so much right now, and anything beyond that must be refused before it does damage.",
    "Without shedding, an overloaded server keeps accepting work. Queues grow, every request waits longer, clients time out and retry, and the server spends its CPU finishing requests whose clients have already given up. Throughput stays high but **goodput**, the work that is useful to someone, collapses. **Admission control** is the decision at the door: admit this request, or reject it now, quickly and cheaply, so the requests you do admit finish in time.",
  ),
  analogy: md(
    "A restaurant kitchen on a Saturday night. If the host seats everyone who walks in, every table waits two hours, half the guests leave before their food arrives, and the kitchen keeps cooking for empty tables. A good host stops seating when the kitchen is full and tells new arrivals *45 minutes, or try next door*. Tables with a reservation (critical traffic) still get seated; walk-ins are turned away first.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'queue-backpressure' } },
    caption: md(
      "One server that can do 100 requests/s receives 120. Run it with an unbounded queue and watch waits climb to the client timeout while goodput falls; then bound the queue and watch roughly a sixth of requests fail fast while the rest are served quickly. Queueing-model simulation with documented assumptions, not a benchmark.",
    ),
  },
  internals: md(
    "### Why overload collapses goodput",
    "If arrivals exceed capacity by 50 requests per second, an unbounded queue grows by 50 every second. By Little's law the wait for a new arrival is queue length ÷ service rate, so after 10 seconds at 100 req/s capacity it waits 5 seconds. With a 1-second client timeout, every response from then on arrives too late. The server is 100% busy producing nothing useful. Retries from those timeouts add even more load. This is how one slow dependency turns into a cascading failure ([Google SRE: Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/)).",
    "### Signals for admission",
    "- **Concurrency (in-flight requests)**: the simplest and most robust signal. Little's law ties it to throughput and latency (in-flight = throughput × latency), so capping it caps latency. Adaptive limiters adjust the cap from observed latency, similar to TCP congestion control ([Netflix concurrency-limits](https://github.com/Netflix/concurrency-limits)).\n- **Queue length**: a bounded queue rejects when full. Easy, but the right bound depends on service time.\n- **Queue time**: how long the oldest request has waited. If it already exceeds what the client will tolerate, drop it at dequeue instead of doing the work. CoDel applies the same idea to network packets ([RFC 8289](https://www.rfc-editor.org/rfc/rfc8289)).\n- **Deadlines**: propagate the client's deadline (in Go, the `context.Context` deadline) and skip work that cannot finish in time.\n- **Resource utilization** (CPU, memory): useful as a coarse brake, but it lags and doesn't tell you which requests to drop.",
    "### What to shed first",
    "Classify requests by **criticality**: checkout and login before recommendations and prefetches; user-facing before batch; retries (which are already redundant) before first attempts. Give critical traffic a reserved share of capacity so best-effort traffic is refused first. Google's SRE book describes per-request criticality propagated across services for exactly this ([Handling Overload](https://sre.google/sre-book/handling-overload/)).",
    "### Shed cheaply",
    "Rejection must cost far less than serving, or shedding itself becomes the overload. Reject before parsing large bodies, before touching the database, ideally before acquiring any resource: a fixed `503 Service Unavailable` (optionally with `Retry-After`) from the first middleware. Clients should treat it as a signal to back off with jitter, not to retry immediately.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Shedding at every layer: edge, balancer and inside the service',
        design: {
          nodes: [
            { id: 'clients', kind: 'client', label: 'Clients (retry with backoff + jitter)', x: 80, y: 300 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway: per-client rate limits', x: 280, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'LB: max conns per backend', x: 470, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'api: concurrency limit 64, reserve 16 for critical, drop if queued > 200 ms', x: 700, y: 300, replicas: 4 },
            { id: 'db', kind: 'postgres', label: 'Postgres (pool of 20)', x: 900, y: 200 },
            { id: 'rec', kind: 'microservice', label: 'recommendations (best-effort, timeout 100 ms)', x: 900, y: 430 },
            { id: 'mon', kind: 'monitoring', label: 'shed rate by priority, in-flight, queue time', x: 700, y: 520 },
          ],
          edges: [
            { id: 'c-g', from: 'clients', to: 'gw', protocol: 'https' },
            { id: 'g-lb', from: 'gw', to: 'lb', protocol: 'http' },
            { id: 'lb-a', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'a-db', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'a-rec', from: 'api', to: 'rec', protocol: 'grpc' },
            { id: 'a-mon', from: 'api', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'shed', name: 'Best-effort request during overload', steps: [
                { edge: 'c-g', note: 'within this client\'s rate limit: passes' },
                { edge: 'g-lb' },
                { edge: 'lb-a', note: 'in-flight 50 ≥ 64 - 16: best-effort rejected before any work' },
                { edge: 'lb-a', reverse: true, note: '503 + Retry-After, in microseconds' },
                { edge: 'g-lb', reverse: true },
                { edge: 'c-g', reverse: true, note: 'client backs off with jitter' },
                { edge: 'a-mon', note: 'shed counter by priority' },
              ],
            },
            {
              id: 'critical', name: 'Checkout during overload', steps: [
                { edge: 'c-g' },
                { edge: 'g-lb' },
                { edge: 'lb-a', note: 'critical: may use the reserved 16 slots' },
                { edge: 'a-db' },
                { edge: 'a-db', reverse: true },
                { edge: 'a-rec', note: 'optional call skipped or given a tiny timeout under load' },
                { edge: 'lb-a', reverse: true },
                { edge: 'g-lb', reverse: true },
                { edge: 'c-g', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Rate limits at the gateway enforce per-client policy; the service protects its own capacity with a concurrency limit that reserves slots for critical work and drops requests that have queued too long. Optional dependencies (recommendations) are degraded first. Each layer rejects early and cheaply, and clients cooperate by backing off.",
    ),
  },
  tradeoffs: md(
    "- **No shedding (unbounded queue)**: nothing is rejected, but under sustained overload nearly everything is late. Acceptable only for offline work with no deadline.\n- **Bounded queue / static concurrency limit**: simple and effective. The bound must be tuned: too small rejects during harmless bursts, too large behaves like no bound.\n- **Queue-time or deadline-based dropping**: adapts to service time automatically and never wastes CPU on answers nobody will read. Needs timestamps and deadline propagation.\n- **Adaptive concurrency limits**: track the right limit as the service and its dependencies change. More moving parts; can oscillate if badly tuned.\n- **Priority shedding**: protects what matters most. Requires classifying traffic and propagating criticality across services, and can starve best-effort traffic entirely during long overloads.\n- **Load shedding vs autoscaling**: autoscaling adds capacity in minutes; shedding protects you in milliseconds while it does. You need both.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type req struct {
	arrived  int
	critical bool
}

type stats struct {
	good, late, rejected, critGood, critTotal int
}

// Policy decides at arrival whether to admit a request, given the queue.
type Policy struct {
	Name  string
	Admit func(q []req, r req) bool
	// MaxWait: drop at dequeue if a request already waited this long
	// (its client has likely given up). 0 = never drop.
	MaxWait int
}

// run: 15 requests arrive per tick for 100 ticks, the server completes 10
// per tick (50% overload). A response is useful only if it completes within
// \`deadline\` ticks of arrival; otherwise the client already timed out and
// the work was wasted. Every 3rd request is critical (e.g. checkout).
func run(p Policy, deadline int) stats {
	var q []req
	var s stats
	id := 0
	for t := 0; t < 100 || len(q) > 0; t++ {
		if t < 100 {
			for range 15 {
				r := req{arrived: t, critical: id%3 == 0}
				id++
				if r.critical {
					s.critTotal++
				}
				if p.Admit(q, r) {
					q = append(q, r)
				} else {
					s.rejected++ // fast 503: cheap, client can retry elsewhere
				}
			}
		}
		for served := 0; served < 10 && len(q) > 0; {
			r := q[0]
			q = q[1:]
			if p.MaxWait > 0 && t-r.arrived > p.MaxWait {
				s.rejected++ // shed at dequeue: no CPU spent on it
				continue
			}
			served++
			if t+1-r.arrived <= deadline {
				s.good++
				if r.critical {
					s.critGood++
				}
			} else {
				s.late++ // CPU spent, answer arrives after the client gave up
			}
		}
	}
	return s
}

func main() {
	countCrit := func(q []req) (n int) {
		for _, r := range q {
			if r.critical {
				n++
			}
		}
		return n
	}
	policies := []Policy{
		{Name: "no shedding", Admit: func(q []req, r req) bool { return true }},
		{Name: "bounded queue 50", Admit: func(q []req, r req) bool { return len(q) < 50 }},
		{Name: "drop if waited > 5", Admit: func(q []req, r req) bool { return true }, MaxWait: 5},
		{Name: "priority", Admit: func(q []req, r req) bool {
			if r.critical {
				return countCrit(q) < 30 // critical has its own budget
			}
			return len(q)-countCrit(q) < 20 // best-effort is shed first
		}},
	}
	fmt.Printf("%-20s %6s %6s %8s %s\\n", "policy", "good", "late", "rejected", "critical good")
	for _, p := range policies {
		s := run(p, 10)
		fmt.Printf("%-20s %6d %6d %8d %d/%d\\n", p.Name, s.good, s.late, s.rejected, s.critGood, s.critTotal)
	}
}`,
    expectedOutput: `policy                 good   late rejected critical good
no shedding             285   1215        0 96/500
bounded queue 50       1040      0      460 408/500
drop if waited > 5     1050      0      450 410/500
priority               1029      0      471 500/500`,
  },
  walkthrough: [
    { lines: [1, 21], text: "A request remembers when it arrived and whether it is critical. A `Policy` has an admission function, consulted on arrival, and an optional `MaxWait` for dropping requests at dequeue that have already waited too long." },
    { lines: [23, 65], text: "A discrete-time model: 15 arrivals and 10 completions per tick, so 50% overload for 100 ticks, then the queue drains. A completion counts as **good** only if it finishes within the deadline (10 ticks); otherwise it is **late**: CPU spent on an answer the client no longer wants. Rejections are counted separately: they are fast failures the client can retry elsewhere or later." },
    { lines: [76, 86], text: "Four policies. **No shedding** admits everything. **Bounded queue** rejects when 50 are waiting. **Queue-time** admits everything but drops at dequeue anything that waited more than 5 ticks. **Priority** gives critical and best-effort requests separate budgets in the queue, so best-effort is refused first." },
    { lines: [87, 92], text: "Results: with no shedding only 285 of 1500 requests are useful and 1215 were served late, wasted work. Every shedding policy serves over 1000 requests in time with zero waste. Only the priority policy serves **all 500** critical requests in time; the others shed critical and best-effort traffic alike." },
  ],
  failureExperiment: {
    // Preset: one server (100 req/s of CPU), 130 req/s offered, bounded queue of 20, 1 s client timeout.
    spec: { kind: 'scale', props: { scenario: 'custom', initial: { lb: false, servers: 1, rps: 130, db: false, cache: false, queueBounded: true, queueCap: 20, timeoutMs: 1000 } } },
    instructions: md(
      "**Simulation**, then Go.",
      "1. In the custom simulator, set one server with a bounded queue and offered load 30% above its capacity, with a client timeout. Note goodput and p99. Switch to an unbounded queue and compare: same CPU busy, far fewer useful responses.\n2. Switch to closed-loop users. Load now drops by itself as responses slow, because each user waits before sending again. Real clients that *retry* on timeout behave worse than either model: they add load exactly when the system is slowest.\n3. In the Go example, raise the deadline from 10 to 100 ticks. Predict which policy changes most. The overload lasts only 100 ticks, so the longest wait is 50 ticks: the unbounded queue now serves all 1500 in time, while the shedding policies still reject 450 or more requests that could have been served. Shedding thresholds must match what clients actually tolerate; shedding pays off when overload lasts longer than clients are willing to wait.\n4. Change the bounded queue from 50 to 500 and rerun. A very large bound behaves like no bound: requests wait until they are useless.",
    ),
  },
  production: md(
    "- **Shed in the first middleware**: check the concurrency limit before reading bodies, authenticating with remote services or opening transactions. A rejection should cost microseconds.\n- **Return 503 with `Retry-After`** for overload (429 is for a client exceeding *its* limit). Make clients back off with exponential delay and jitter, and cap retries with a retry budget.\n- **Propagate deadlines and criticality** across service calls (gRPC carries deadlines; criticality can travel in a header). A downstream service should not start work whose caller will time out first.\n- **Degrade before failing**: skip optional calls (recommendations, personalization) under load and serve a simpler page.\n- **Metrics**: in-flight requests, queue time, shed count by priority and reason, and goodput (successful, in-deadline responses). Alert on sustained shedding; it means you are short of capacity.\n- **Test it**: load-test past capacity and verify that latency for admitted requests stays flat while rejections rise, instead of everything slowing down together.",
  ),
  mistakes: [
    {
      title: 'Rejecting expensively',
      explanation: "A server that decides to reject only after parsing the JSON body, loading the user from the database and logging a stack trace spends almost as much on a rejection as on success, so shedding does not relieve the overload. Put admission control first and keep the rejection path allocation-free.",
    },
    {
      title: 'Clients that retry immediately on 503',
      explanation: "Every rejected request comes straight back, multiplying offered load. Clients must back off exponentially with jitter and respect `Retry-After`; servers can also count retries (a header) and shed them first.",
    },
    {
      title: 'Shedding on CPU utilization alone',
      explanation: "CPU lags, varies with request mix, and says nothing about which requests to drop. When the bottleneck is a database pool or a downstream service, CPU can be low while latency explodes. Prefer in-flight requests and queue time, which measure the waiting directly.",
    },
    {
      title: 'Same priority for everything',
      explanation: "When the server sheds uniformly, checkout fails as often as background prefetches. Classify traffic and reserve capacity for what the business cannot lose.",
    },
  ],
  bestPractices: [
    "Bound every queue and every in-flight count; unbounded means \"fail later and more expensively\".",
    "Admit or reject in the first middleware, and make rejection cheap.",
    "Drop work whose deadline has passed or cannot be met; propagate deadlines downstream.",
    "Reserve capacity for critical traffic and shed best-effort and retried requests first.",
    "Pair shedding with client backoff and jitter, and with autoscaling for sustained load.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A server completes 100 requests/s; 150 requests/s arrive for 10 seconds into an unbounded queue. Clients give up after 1 s. What is printed?',
      code: `package main

import "fmt"

func main() {
	// A server completes 100 requests/s. Clients give up after 1 s.
	// 150 requests/s arrive for 10 s into an unbounded FIFO queue.
	capacity, arrivals, timeout := 100, 150, 1.0
	queue := 0
	for s := 1; s <= 10; s++ {
		queue += arrivals - capacity
	}
	wait := float64(queue) / float64(capacity) // seconds a new arrival waits
	fmt.Printf("queue=%d wait=%.1fs useful=%v\\n", queue, wait, wait < timeout)
}`,
      answer: `queue=500 wait=5.0s useful=false`,
      explanation: "The backlog grows by 50 per second, to 500 after 10 s. A new arrival waits 500 / 100 = 5 s, five times longer than the client is willing to wait. Every response from that point on is wasted work.",
    },
    {
      kind: 'mcq',
      prompt: 'What is the main difference between rate limiting and load shedding?',
      options: [
        'Rate limiting uses HTTP 503, load shedding uses 429',
        'Rate limiting enforces a per-client policy regardless of server load; load shedding rejects work because the server lacks capacity right now',
        'Load shedding only applies to batch jobs',
        'There is no difference',
      ],
      answer: 1,
      explanation: "A rate limit applies even when the server is idle; shedding applies to everyone when the server is saturated. 429 is the conventional status for a client over its limit, 503 for overload.",
    },
    {
      kind: 'mcq',
      prompt: 'Which signal lets a server avoid doing work whose client has already timed out?',
      options: ['CPU utilization', 'Request body size', 'How long the request has waited in the queue (or its propagated deadline)', 'Number of replicas'],
      answer: 2,
      explanation: "If a request has already waited longer than the client's timeout, or its deadline has passed, any work spent on it is wasted. Drop it at dequeue.",
    },
    {
      kind: 'mcq',
      prompt: 'During overload, which requests should a shopping site shed first?',
      options: [
        'Checkout and payment',
        'Login',
        'Product recommendations and prefetches, then retried requests',
        'Requests from the newest clients',
      ],
      answer: 2,
      explanation: "Shed the least valuable work first. Recommendations can be skipped and prefetches are speculative; retries are duplicates of work already attempted. Checkout and login are what the business depends on.",
    },
  ],
  exercises: [
    {
      id: 'b5-shed-priority-limiter',
      title: 'A concurrency limiter with a critical reserve',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement a non-blocking admission controller:",
        "- `TryAcquire(critical bool) bool`: a **critical** request is admitted while fewer than `Limit` requests are in flight; a **best-effort** request only while fewer than `Limit - Reserve` are in flight. Admitted requests are counted as in flight. Never block.\n- `Release()`: one admitted request finished. Extra calls must never push the count below zero.",
        "It must be safe for concurrent use: the test admits from 100 goroutines at once and expects exactly `Limit` admissions.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

// Limiter is a concurrency limit with a reserve for critical work: at most
// Limit requests in flight in total, and best-effort requests may only use
// the first Limit-Reserve slots.
type Limiter struct {
	Limit, Reserve int

	mu       sync.Mutex
	inFlight int
}

// TryAcquire admits the request (and counts it in flight) or rejects it
// immediately. It never blocks.
func (l *Limiter) TryAcquire(critical bool) bool {
	// TODO
	return true
}

// Release marks one admitted request as finished.
func (l *Limiter) Release() {
	// TODO
}

func main() {
	l := &Limiter{Limit: 3, Reserve: 1}
	fmt.Println(l.TryAcquire(false), l.TryAcquire(false), l.TryAcquire(false), l.TryAcquire(true), l.TryAcquire(true))
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

// Limiter is a concurrency limit with a reserve for critical work: at most
// Limit requests in flight in total, and best-effort requests may only use
// the first Limit-Reserve slots.
type Limiter struct {
	Limit, Reserve int

	mu       sync.Mutex
	inFlight int
}

// TryAcquire admits the request (and counts it in flight) or rejects it
// immediately. It never blocks.
func (l *Limiter) TryAcquire(critical bool) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	allowed := l.Limit
	if !critical {
		allowed -= l.Reserve
	}
	if l.inFlight >= allowed {
		return false
	}
	l.inFlight++
	return true
}

// Release marks one admitted request as finished.
func (l *Limiter) Release() {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inFlight > 0 {
		l.inFlight--
	}
}

func main() {
	l := &Limiter{Limit: 3, Reserve: 1}
	fmt.Println(l.TryAcquire(false), l.TryAcquire(false), l.TryAcquire(false), l.TryAcquire(true), l.TryAcquire(true))
}`,
      hints: [
        "Guard `inFlight` with the mutex in both methods.",
        "Compute the allowed maximum: `l.Limit` for critical, `l.Limit - l.Reserve` for best-effort. Admit only if `inFlight` is below it.",
        "In `Release`, only decrement when `inFlight > 0`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"sync"
	"testing"
)

func TestBestEffortLeavesReserve(t *testing.T) {
	l := &Limiter{Limit: 4, Reserve: 2}
	got := []bool{l.TryAcquire(false), l.TryAcquire(false), l.TryAcquire(false)}
	want := []bool{true, true, false}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("best-effort acquires = %v, want %v", got, want)
		}
	}
	if !l.TryAcquire(true) || !l.TryAcquire(true) {
		t.Fatal("critical requests must be able to use the reserve")
	}
	if l.TryAcquire(true) {
		t.Fatal("critical requests must still respect Limit")
	}
}

func TestReleaseFreesSlots(t *testing.T) {
	l := &Limiter{Limit: 2, Reserve: 0}
	if !l.TryAcquire(false) || !l.TryAcquire(false) {
		t.Fatal("first two should be admitted")
	}
	if l.TryAcquire(false) {
		t.Fatal("third should be rejected")
	}
	l.Release()
	if !l.TryAcquire(false) {
		t.Fatal("after Release a slot should be free")
	}
}

func TestReleaseNeverGoesNegative(t *testing.T) {
	l := &Limiter{Limit: 1, Reserve: 0}
	l.Release()
	l.Release()
	if !l.TryAcquire(false) {
		t.Fatal("should admit one")
	}
	if l.TryAcquire(false) {
		t.Fatal("extra Releases must not create extra capacity")
	}
}

func TestConcurrentAdmissionsRespectLimit(t *testing.T) {
	l := &Limiter{Limit: 10, Reserve: 0}
	var wg sync.WaitGroup
	var mu sync.Mutex
	admitted := 0
	for range 100 {
		wg.Go(func() {
			if l.TryAcquire(false) {
				mu.Lock()
				admitted++
				mu.Unlock()
			}
		})
	}
	wg.Wait()
	if admitted != 10 {
		t.Fatalf("admitted %d of 100 concurrent requests, want exactly 10", admitted)
	}
}` },
      expectedOutputDescription: 'Best-effort leaves the reserve free, critical can use it, Release frees slots safely, and 100 concurrent acquires admit exactly Limit.',
    },
  ],
  realWorld: md(
    "- **Google's SRE book** describes client-side throttling, per-request criticality and shedding inside servers ([Handling Overload](https://sre.google/sre-book/handling-overload/)) and how overload cascades through retries and queues ([Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/)).\n- **Amazon's Builders' Library** explains why goodput collapses under overload and how to shed early and cheaply ([Using load shedding to avoid overload](https://aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/)).\n- **Netflix** open-sourced adaptive concurrency limiters that set the in-flight limit from observed latency ([concurrency-limits](https://github.com/Netflix/concurrency-limits)).\n- **CoDel** controls queueing delay by watching how long packets sit in the queue rather than how long the queue is ([RFC 8289](https://www.rfc-editor.org/rfc/rfc8289)).",
  ),
  goConnection: {
    lessons: ['l7-reliability-overload', 'l5-middleware-essentials', 'l4-errgroup-semaphore', 'l4-context-cancel', 'l4-timeouts'],
    note: md(
      "In Go, a concurrency limit is a buffered channel or a counter under a mutex checked in the first HTTP middleware: try to acquire without blocking (`select` with a `default` case on a channel semaphore), and if that fails write `503` and return before reading the body. `golang.org/x/sync/semaphore` offers `TryAcquire` with weights. Deadlines travel in `context.Context`: check `ctx.Err()` before expensive steps and pass the context to every downstream call so work stops when the caller gives up.",
    ),
  },
  summary: [
    'Overload with unbounded queues turns into latency, timeouts and wasted work: goodput collapses even at 100% CPU.',
    'Admission control rejects excess work early and cheaply so admitted requests finish in time.',
    'In-flight count and queue time are better shedding signals than CPU; deadlines let servers skip doomed work.',
    'Reserve capacity for critical traffic and shed best-effort and retries first.',
    'Shedding protects you in milliseconds; client backoff and autoscaling handle the rest.',
  ],
  furtherReading: [
    { title: 'Google SRE book: Handling Overload', url: 'https://sre.google/sre-book/handling-overload/', kind: 'book' },
    { title: 'Google SRE book: Addressing Cascading Failures', url: 'https://sre.google/sre-book/addressing-cascading-failures/', kind: 'book' },
    { title: "Amazon Builders' Library: Using load shedding to avoid overload", url: 'https://aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/', kind: 'blog' },
    { title: 'Netflix concurrency-limits', url: 'https://github.com/Netflix/concurrency-limits', kind: 'repo' },
    { title: 'RFC 8289: Controlled Delay Active Queue Management', url: 'https://www.rfc-editor.org/rfc/rfc8289', kind: 'spec' },
  ],
  glossary: ['sd-load-shedding', 'sd-backpressure', 'sd-littles-law', 'sd-cascading-failure', 'sd-retry-storm', 'sd-graceful-degradation', 'sd-admission-control', 'sd-goodput', 'sd-retry-budget'],
  thinking: {
    model:
      "An overloaded server is a restaurant with a queue out the door: if it seats everyone, every meal is late and many customers leave before eating. Shedding is the host at the door saying 'not now' quickly, so the people already seated get served in time.",
    questions: [
      'What is the real capacity limit: in-flight requests, queue wait, a pool, or CPU?',
      'How much work does a rejected request cost us, and is it cheaper than serving it?',
      'Which traffic matters most, and which can be dropped first?',
      'Will the client retry immediately and make things worse?',
      "Is the request's deadline already too close to finish, so the work is wasted anyway?",
    ],
    approach: [
      'Measure goodput (successful requests within deadline) as load rises, and find where it starts to fall.',
      'Pick a shedding signal that tracks overload directly: in-flight count or time spent queued.',
      'Reject at the front door, before parsing bodies or touching dependencies, with a cheap 503 or 429 and a Retry-After.',
      'Classify traffic by priority, reserve capacity for critical requests, and shed retries and best-effort first.',
      'Pair it with client backoff and jitter, deadline propagation, and autoscaling for the sustained part.',
    ],
    rulesOfThumb: [
      'A bounded queue with fast rejection beats an unbounded queue with slow timeouts.',
      'CPU lags and saturates at 100%; in-flight work and queue time react faster.',
      'Drop work whose deadline has passed before doing it.',
      'Shedding handles seconds; capacity changes handle minutes and hours.',
    ],
    misconceptions: [
      {
        myth: 'Rejecting requests is always worse than queueing them.',
        reality: 'Past capacity, queueing makes every request slow and many time out; rejecting some keeps the rest within deadline.',
      },
      {
        myth: 'High CPU is the best signal of overload.',
        reality: 'A server can be overloaded on a pool or lock with modest CPU, and CPU cannot show how much demand is waiting.',
      },
    ],
    models: ['everything-is-a-queue', 'blast-radius', 'tails-not-averages'],
  },
}
