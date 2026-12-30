import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-perf-bottlenecks',
  moduleId: 'b5-m7-capacity-performance',
  title: 'Finding bottlenecks: USE and RED',
  minutes: 14,
  objectives: [
    'Apply the USE method (utilization, saturation, errors) to every resource in a system',
    'Apply the RED method (rate, errors, duration) to every service',
    'Compute utilization from request rate and per-request demand, and find the constraint',
    'Predict where the bottleneck moves after a fix, and follow the queue to the constraint',
  ],
  skills: ['performance', 'scalability', 'reliability'],
  intro: md(
    "Every system has exactly one resource that limits its throughput at any moment: the **bottleneck**. Speeding up anything else does not help; it only moves the waiting around. The skill is finding it quickly and with evidence instead of guesses, and knowing that once you relieve it, the bottleneck moves somewhere else.",
    "Two short checklists make this systematic. Brendan Gregg's **USE method** looks at *resources*: for every resource, check utilization, saturation and errors ([The USE Method](https://www.brendangregg.com/usemethod.html)). Tom Wilkie's **RED method** looks at *services*: for every service, track request rate, errors and duration ([The RED Method](https://grafana.com/blog/2018/08/02/the-red-method-how-to-instrument-your-services/)). RED tells you *which service* is unhappy; USE tells you *which resource* inside it is the cause.",
  ),
  analogy: md(
    "A traffic jam. RED is the view from the commuter: how many cars get through, how many crash, how long the trip takes. USE is the view from the traffic engineer walking the road: how busy is each lane (utilization), where are cars queuing (saturation), where are the accidents (errors). The jam always starts just *before* the narrowest point; follow the queue upstream until it stops, and that is the constraint. Widen it, and the next narrowest point becomes the jam.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'db-bottleneck' } },
    caption: md(
      "App servers are mostly idle, yet requests time out: the database connection pool is full and the pool-wait line climbs. Look at which tier's utilization is at 100% and where the queue forms; that tier is the bottleneck. Then try each fix (replicas, more connections, async writes) and see where the constraint moves. Queueing-model simulation, not a benchmark.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'scale', props: { scenario: 'add-cache' } },
      caption: md(
        "A cache removes work from the database. Raise the hit rate and watch the database utilization fall, until another tier becomes the most utilized one. That is the bottleneck moving.",
      ),
    },
  ],
  internals: md(
    "### USE: for every resource",
    "- **Utilization**: the fraction of time (or capacity) the resource is busy. CPU %, connection pool in use ÷ size, disk busy %, network bandwidth used ÷ available.\n- **Saturation**: work that has to *wait* because the resource is busy: run-queue length, threads waiting for a pool connection, disk queue depth, TCP retransmits, goroutines blocked on a mutex. Saturation is the queue in front of the resource.\n- **Errors**: failed operations: connection refused, out-of-memory kills, disk errors, dropped packets, pool timeouts.",
    "Resources include hardware (CPU, memory, disk, network) and **software** resources that are just as finite: connection pools, worker pools, file descriptors, locks, thread pools, rate limits of a dependency.",
    "### RED: for every service",
    "- **Rate**: requests per second.\n- **Errors**: failed requests per second (or the error ratio).\n- **Duration**: the latency *distribution* (p50, p99), not the mean.",
    "RED maps directly onto what users feel and onto SLOs. Google's four golden signals add **saturation** to the same picture ([Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/#xref_monitoring_golden-signals)).",
    "### Utilization from first principles",
    "> utilization = request rate × demand per request ÷ capacity",
    "If each request needs 9 ms of database CPU and the database has 16 cores, the database can supply 16 core-seconds per second, so it saturates at 16 ÷ 0.009 ≈ 1,778 requests per second. The system's maximum throughput is the minimum of capacity ÷ demand over all resources. Queueing delay rises steeply as any resource approaches 100%: for a simple M/M/1 queue the mean wait is ρ/(1 − ρ) service times, which is 4 service times at 80% and 24 at 96%.",
    "### Follow the queue",
    "Queues form *in front of* the bottleneck. Starting from a slow endpoint (RED), look for where time is spent waiting: in the server's accept queue, in the goroutine scheduler, in `database/sql` waiting for a connection (`WaitCount`, `WaitDuration` in `DB.Stats()`), in the database's own lock waits. Distributed traces show which span holds the time; profiles (CPU, block, mutex) show what the process was doing ([Go diagnostics](https://go.dev/doc/diagnostics)). The first resource where work waits but is not itself waiting on something else is the constraint.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Where to look: RED per service, USE per resource',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Users (RED from the edge: rate, errors, p99)', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'LB: request rate, 5xx, latency per backend', x: 270, y: 300 },
            { id: 'api', kind: 'go-service', label: 'api: CPU, goroutines, pool waits (USE)', x: 500, y: 300, replicas: 4, config: { pool: '10 conns per instance', profile: 'net/http/pprof' } },
            { id: 'redis', kind: 'redis', label: 'cache: CPU, memory, evictions', x: 760, y: 150 },
            { id: 'pg', kind: 'postgres', label: 'Postgres: CPU, IOPS, lock waits, connections', x: 760, y: 380 },
            { id: 'mon', kind: 'monitoring', label: 'dashboards: RED per service, USE per resource, traces', x: 500, y: 520 },
          ],
          edges: [
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-api', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'api-r', from: 'api', to: 'redis', protocol: 'redis' },
            { id: 'api-pg', from: 'api', to: 'pg', protocol: 'sql' },
            { id: 'api-mon', from: 'api', to: 'mon', protocol: 'otlp', async: true },
            { id: 'pg-mon', from: 'pg', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'slow', name: 'Investigating a slow endpoint', steps: [
                { edge: 'c-lb', note: 'RED: p99 of /orders went from 80 ms to 900 ms' },
                { edge: 'lb-api', note: 'every backend equally slow: not one bad host' },
                { edge: 'api-mon', note: 'USE on api: CPU 40%, but pool wait time is high: saturation' },
                { edge: 'api-pg', note: 'follow the queue: requests wait for DB connections' },
                { edge: 'pg-mon', note: 'USE on Postgres: CPU 100%, run queue long: the constraint' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "An investigation in five hops. RED at the edge says *what* users feel; RED per backend rules out a single bad host; USE on the API shows low CPU but high pool waits (saturation of a software resource); following that queue leads to the database, whose CPU is the actual constraint.",
    ),
  },
  tradeoffs: md(
    "- **USE**: complete and systematic; catches software resources and errors people forget. Needs a resource list per system and metrics for each, and can be tedious without dashboards.\n- **RED**: cheap to instrument uniformly (one middleware per service) and aligned with SLOs. Says where users hurt, not why.\n- **Profiling**: pinpoints code-level cost inside one process. Says little about queues between services.\n- **Tracing**: shows where time goes across services for one request. Sampling can miss rare slow paths; adds instrumentation work.\n- **Fixing the bottleneck**: add capacity (scale it), reduce demand (cache, batch, better query), or move work off the critical path (async). Each fix moves the bottleneck; stop when the system meets its target, not when nothing is above 50%.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

// A resource with a capacity, and how much of it one request needs.
// Utilization = request rate x demand per request / capacity.
type Resource struct {
	Name     string
	Capacity float64 // units per second the resource can supply
	Demand   float64 // units one request uses on average
}

// use prints a USE-style table (utilization, and whether work must queue)
// and names the most utilized resource: the bottleneck.
func use(rps float64, rs []Resource) {
	worst, worstU := "", 0.0
	for _, r := range rs {
		u := rps * r.Demand / r.Capacity
		state := "ok"
		switch {
		case u >= 1:
			state = "SATURATED: queue grows without bound"
		case u >= 0.8:
			state = "high: queueing delay climbing"
		}
		fmt.Printf("  %-22s %5.0f%%  %s\\n", r.Name, 100*u, state)
		if u > worstU {
			worst, worstU = r.Name, u
		}
	}
	fmt.Printf("  bottleneck: %s, max throughput %.0f req/s\\n", worst, rps/worstU)
}

func main() {
	const rps = 2000.0
	// 4 app servers x 8 cores = 32 core-seconds per second; 12 ms CPU each.
	// The DB has 16 cores; each request needs 0.9 queries x 10 ms of DB CPU.
	// The DB pool: 4 servers x 10 connections, each query holds one for 15 ms.
	app := Resource{"app CPU", 4 * 8, 0.012}
	dbCPU := Resource{"db CPU", 16, 0.9 * 0.010}
	pool := Resource{"db connections", 4 * 10, 0.9 * 0.015}
	disk := Resource{"db disk IOPS", 20000, 0.9 * 3}

	fmt.Println("before:")
	use(rps, []Resource{app, dbCPU, pool, disk})

	// Fix the bottleneck with a cache (70% of queries now hit Redis).
	fmt.Println("after a cache with 70% hit rate:")
	q := 0.9 * 0.3 // queries per request that still reach the DB
	dbCPU.Demand, pool.Demand, disk.Demand = q*0.010, q*0.015, q*3
	app.Demand = 0.013 // a little extra CPU per request for the cache client
	use(rps, []Resource{app, dbCPU, pool, disk})

	fmt.Println("after doubling app servers:")
	app.Capacity = 8 * 8
	pool.Capacity = 8 * 10 // each server brings its own pool
	use(rps, []Resource{app, dbCPU, pool, disk})
}`,
    expectedOutput: `before:
  app CPU                   75%  ok
  db CPU                   112%  SATURATED: queue grows without bound
  db connections            68%  ok
  db disk IOPS              27%  ok
  bottleneck: db CPU, max throughput 1778 req/s
after a cache with 70% hit rate:
  app CPU                   81%  high: queueing delay climbing
  db CPU                    34%  ok
  db connections            20%  ok
  db disk IOPS               8%  ok
  bottleneck: app CPU, max throughput 2462 req/s
after doubling app servers:
  app CPU                   41%  ok
  db CPU                    34%  ok
  db connections            10%  ok
  db disk IOPS               8%  ok
  bottleneck: app CPU, max throughput 4923 req/s`,
  },
  walkthrough: [
    { lines: [5, 11], text: "Each resource has a **capacity** (units per second it can supply) and a **demand** per request. For CPU the units are core-seconds: 8 cores supply 8 core-seconds per second." },
    { lines: [13, 32], text: "The USE table: utilization = rate × demand ÷ capacity for each resource, flagged when it is high (≥ 80%) or saturated (≥ 100%, the queue grows without bound). The most utilized resource is the bottleneck, and rate ÷ its utilization is the throughput where it hits 100%." },
    { lines: [34, 45], text: "At 2,000 req/s: app CPU is at 75% and the pool at 68%, but database CPU is at 112%. It caps the system at about 1,778 req/s, so at this load the database queue grows without limit." },
    { lines: [47, 52], text: "Fix: a cache absorbs 70% of queries. Database CPU falls to 34%. But each request now uses slightly more app CPU (the cache client), and app CPU at 81% is the new bottleneck: the constraint moved." },
    { lines: [54, 58], text: "Doubling the app servers (each with its own pool) brings app CPU to 41%. Every resource now has headroom; the system's ceiling moved from 1,778 to about 4,923 req/s, still set by app CPU." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'db-bottleneck' } },
    instructions: md(
      "**Simulation**, then Go.",
      "1. In the database-bottleneck scenario, write down U, S and E for each tier before changing anything: app CPU (low), DB connections (100% in use), pool waits (saturation), timeouts (errors). Which tier is the constraint?\n2. Add two read replicas. Predict which resource is the new bottleneck, then check the analytic table. Writes still go to the primary.\n3. In the Go example, raise `rps` to 5,000 after the final step. Which resources saturate, and in what order would you fix them?\n4. Set the cache hit rate to 0.3 instead of 0.7 (`q := 0.9 * 0.7`). Is the cache enough on its own, or is the database still the constraint at 2,000 req/s?",
    ),
  },
  production: md(
    "- **Instrument RED in one place**: an HTTP or gRPC middleware that records rate, errors and a latency histogram per route gives every service the same three graphs.\n- **Keep a USE checklist per service**: CPU, memory, GC, goroutines, connection pools (`DB.Stats()`), worker pools, file descriptors, downstream rate limits, plus the database's CPU, IOPS, locks and replication lag.\n- **Export saturation, not just utilization**: pool wait counts and durations, queue lengths, run-queue length, goroutines blocked. Utilization near 100% says *busy*; saturation says *users are waiting*.\n- **Profile in production** safely: `net/http/pprof` on an internal port, or continuous profiling, so you can capture a CPU or mutex profile during the incident.\n- **After every fix, re-measure**: the bottleneck moved. Write down the new constraint and its ceiling in the capacity plan.",
  ),
  mistakes: [
    {
      title: 'Optimizing what is easy instead of what is constrained',
      explanation: "Shaving 30% off app CPU when the database is saturated changes nothing users can see. Find the most utilized (or most saturated) resource first; only work on it reduces latency.",
    },
    {
      title: 'Looking only at CPU',
      explanation: "Many bottlenecks are software resources: a connection pool of 10, a mutex, a worker pool, a downstream rate limit. CPU can be low while requests queue. Include them in the USE checklist and export their wait metrics.",
    },
    {
      title: 'Reading utilization averaged over minutes',
      explanation: "A CPU at 60% averaged over a minute may be at 100% for ten seconds of every minute, with queues during those seconds. Look at fine-grained data and at saturation metrics, which show the queues directly.",
    },
    {
      title: 'Stopping after the first fix',
      explanation: "Relieving the bottleneck moves it. If the new constraint is only slightly above the old one, the gain is small. Recompute utilization for every resource after a change and check the new ceiling against the target.",
    },
  ],
  bestPractices: [
    "Start from RED to find the unhappy service, then use USE on its resources to find the cause.",
    "Include software resources (pools, locks, queues, downstream limits) in every USE checklist.",
    "Prefer saturation metrics (waits, queue lengths) to utilization alone.",
    "Compute capacity ÷ demand per resource to predict the ceiling before load tests confirm it.",
    "After each fix, re-measure everything: the bottleneck has moved.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'One core, 4 ms of CPU per request. Using the M/M/1 approximation, what are utilization and mean queueing delay at 100, 200 and 240 req/s?',
      code: `package main

import "fmt"

func main() {
	service := 4.0 // ms of CPU per request, one core
	for _, rps := range []float64{100, 200, 240} {
		u := rps * service / 1000     // utilization
		wait := u / (1 - u) * service // M/M/1 mean queueing delay
		fmt.Printf("%.0f req/s: util %.0f%%, wait %.0f ms\\n", rps, 100*u, wait)
	}
}`,
      answer: `100 req/s: util 40%, wait 3 ms
200 req/s: util 80%, wait 16 ms
240 req/s: util 96%, wait 96 ms`,
      explanation: "Utilization = rate × 4 ms. The wait is ρ/(1 − ρ) × 4 ms: 0.4/0.6 × 4 ≈ 3 ms, 0.8/0.2 × 4 = 16 ms, 0.96/0.04 × 4 = 96 ms. Going from 80% to 96% busy multiplies the wait by six.",
    },
    {
      kind: 'mcq',
      prompt: 'An API\'s p99 has tripled. App CPU is 35%, but `DB.Stats().WaitDuration` is growing quickly. In USE terms, what are you seeing?',
      options: [
        'High utilization of app CPU',
        'Saturation of the connection pool: requests wait for a database connection',
        'Errors on the network',
        'Nothing; CPU is fine so the service is fine',
      ],
      answer: 1,
      explanation: "Wait time for a connection is a queue in front of a resource: saturation. Follow it to the database to see why connections are held so long.",
    },
    {
      kind: 'mcq',
      prompt: 'Which three signals make up the RED method?',
      options: [
        'Reads, Errors, Disk',
        'Rate, Errors, Duration',
        'Requests, Evictions, Delay',
        'Resources, Events, Dependencies',
      ],
      answer: 1,
      explanation: "RED is rate (requests per second), errors (failed requests) and duration (the latency distribution), tracked for every service.",
    },
    {
      kind: 'mcq',
      prompt: 'Each request needs 2 ms of app CPU (40 cores total) and 1.5 ms of database CPU (8 cores). What is the maximum throughput?',
      options: ['About 20,000 req/s', 'About 5,333 req/s', 'About 25,333 req/s', 'About 26,667 req/s'],
      answer: 1,
      explanation: "App CPU supplies 40 ÷ 0.002 = 20,000 req/s; database CPU 8 ÷ 0.0015 ≈ 5,333 req/s. The minimum wins: the database is the bottleneck.",
    },
  ],
  exercises: [
    {
      id: 'b5-perf-bottleneck',
      title: 'Find the bottleneck from capacity and demand',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "The starter picks the resource with the **smallest capacity**, which ignores how much of it each request uses. Fix `Bottleneck(rs)`:",
        "- For each resource, the request rate it can sustain is `Capacity / Demand`.\n- Return the name and rate of the resource with the **smallest** sustainable rate.\n- Resources with zero (or negative) demand never limit; skip them. Ties go to the earlier resource.\n- If no resource limits, return `(\"\", 0)`.",
      ),
      starter: `package main

import "fmt"

type Resource struct {
	Name     string
	Capacity float64 // units per second the resource can supply
	Demand   float64 // units one request uses on average
}

// Bottleneck returns the resource that limits throughput and the maximum
// request rate the system can sustain: min over resources of
// Capacity / Demand. Resources with zero demand never limit. Ties go to the
// earlier resource. With no limiting resource it returns ("", 0).
func Bottleneck(rs []Resource) (string, float64) {
	// TODO: this picks the resource with the smallest capacity, which
	// ignores how much of it each request needs.
	name, best := "", 0.0
	for _, r := range rs {
		if name == "" || r.Capacity < best {
			name, best = r.Name, r.Capacity
		}
	}
	return name, best
}

func main() {
	rs := []Resource{{"app CPU", 32, 0.012}, {"db CPU", 16, 0.009}, {"db connections", 40, 0.0135}}
	name, limit := Bottleneck(rs)
	fmt.Printf("%s limits throughput to %.0f req/s\\n", name, limit)
}`,
      solution: `package main

import "fmt"

type Resource struct {
	Name     string
	Capacity float64 // units per second the resource can supply
	Demand   float64 // units one request uses on average
}

// Bottleneck returns the resource that limits throughput and the maximum
// request rate the system can sustain: min over resources of
// Capacity / Demand. Resources with zero demand never limit. Ties go to the
// earlier resource. With no limiting resource it returns ("", 0).
func Bottleneck(rs []Resource) (string, float64) {
	name, best := "", 0.0
	for _, r := range rs {
		if r.Demand <= 0 {
			continue
		}
		if m := r.Capacity / r.Demand; name == "" || m < best {
			name, best = r.Name, m
		}
	}
	return name, best
}

func main() {
	rs := []Resource{{"app CPU", 32, 0.012}, {"db CPU", 16, 0.009}, {"db connections", 40, 0.0135}}
	name, limit := Bottleneck(rs)
	fmt.Printf("%s limits throughput to %.0f req/s\\n", name, limit)
}`,
      hints: [
        "Skip resources with `Demand <= 0`.",
        "Compute `m := r.Capacity / r.Demand` and keep the smallest, replacing only on strictly smaller values.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"math"
	"testing"
)

func TestBottleneck(t *testing.T) {
	tests := []struct {
		name     string
		rs       []Resource
		wantName string
		wantMax  float64
	}{
		{"db cpu limits", []Resource{{"app", 32, 0.012}, {"db", 16, 0.009}, {"pool", 40, 0.0135}}, "db", 1777.78},
		{"small capacity but tiny demand", []Resource{{"disk", 20000, 2.7}, {"lock", 1, 0.0001}}, "disk", 7407.41},
		{"zero demand is ignored", []Resource{{"gpu", 1, 0}, {"cpu", 10, 0.01}}, "cpu", 1000},
		{"tie goes to the first", []Resource{{"a", 10, 0.01}, {"b", 20, 0.02}}, "a", 1000},
		{"nothing limits", []Resource{{"idle", 5, 0}}, "", 0},
		{"empty", nil, "", 0},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			n, m := Bottleneck(tc.rs)
			if n != tc.wantName || math.Abs(m-tc.wantMax) > 0.01 {
				t.Fatalf("Bottleneck = (%q, %.2f), want (%q, %.2f)", n, m, tc.wantName, tc.wantMax)
			}
		})
	}
}` },
      expectedOutputDescription: 'The limiting resource and its maximum rate, ignoring resources with no demand.',
    },
  ],
  realWorld: md(
    "- **Brendan Gregg** describes the USE method with checklists of resources and the metrics to read for each on Linux and other systems ([The USE Method](https://www.brendangregg.com/usemethod.html)).\n- **Tom Wilkie** introduced the RED method for instrumenting microservices, as a request-centric complement to USE ([The RED Method](https://grafana.com/blog/2018/08/02/the-red-method-how-to-instrument-your-services/)).\n- **Google's SRE book** defines the four golden signals: latency, traffic, errors and saturation ([Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/#xref_monitoring_golden-signals)).\n- **Go** documents its diagnostics toolbox: profiling, tracing, debugging and runtime statistics ([Diagnostics](https://go.dev/doc/diagnostics)).",
  ),
  goConnection: {
    lessons: ['l6-cpu-profiling', 'l6-pprof-live', 'l6-concurrency-contention', 'l5-connection-pooling', 'l7-metrics-prometheus', 'l7-perf-monitoring'],
    note: md(
      "In Go, RED is one middleware: count requests and errors and observe a latency histogram per route. USE inside a Go process means CPU and memory from the runtime metrics (`runtime/metrics`), goroutine count, `sql.DB.Stats()` for pool utilization (`InUse`/`MaxOpenConnections`) and saturation (`WaitCount`, `WaitDuration`), and the **block** and **mutex** profiles from `net/http/pprof` for locks and channels where goroutines wait.",
    ),
  },
  summary: [
    'At any moment one resource limits throughput; improving anything else only moves the waiting.',
    'USE: for every resource, check utilization, saturation and errors, including software resources like pools and locks.',
    'RED: for every service, track rate, errors and the duration distribution.',
    'Maximum throughput = min over resources of capacity ÷ demand per request; delay climbs steeply near 100%.',
    'Follow the queue to the constraint, fix it, and re-measure: the bottleneck moves.',
  ],
  furtherReading: [
    { title: 'Brendan Gregg: The USE Method', url: 'https://www.brendangregg.com/usemethod.html', kind: 'blog' },
    { title: 'Tom Wilkie: The RED Method', url: 'https://grafana.com/blog/2018/08/02/the-red-method-how-to-instrument-your-services/', kind: 'blog' },
    { title: 'Google SRE book: Monitoring Distributed Systems', url: 'https://sre.google/sre-book/monitoring-distributed-systems/', kind: 'book' },
    { title: 'Go: Diagnostics', url: 'https://go.dev/doc/diagnostics', kind: 'official' },
    { title: 'net/http/pprof', url: 'https://pkg.go.dev/net/http/pprof', kind: 'package' },
  ],
  glossary: ['sd-use-method', 'sd-red-method', 'sd-littles-law', 'sd-connection-pool', 'sd-percentile', 'sd-headroom'],
  thinking: {
    model:
      'A system is a chain of resources, and throughput is set by the one with the least capacity for the work each request asks of it. Work piles up in front of that resource, so follow the queue to find it, fix it, and expect the bottleneck to move.',
    questions: [
      'Where is work waiting: which queue, pool, lock or socket is backed up?',
      'For each resource, what are its utilization, saturation and errors?',
      'Is utilization measured over a window short enough to show bursts?',
      'Which resource gives the lowest capacity divided by demand per request?',
      'After the fix, which resource is the next limit?',
    ],
    approach: [
      'Start from symptoms with RED: which service has rising duration or errors at what rate.',
      'Walk every resource on the request path with USE, including software resources like connection pools and mutexes.',
      'Compute capacity divided by demand per request for each resource; the minimum is your predicted ceiling.',
      'Confirm with a profile or trace, then change only that resource.',
      'Re-measure under the same load and repeat until the target is met.',
    ],
    rulesOfThumb: [
      'Optimizing anything other than the bottleneck changes where requests wait, not how many finish.',
      'Saturation (queue length, wait time) is a stronger signal than utilization.',
      'Minute-averaged utilization hides second-long saturation; look at fine-grained data.',
      'Do not stop after one fix; the next bottleneck is often close behind.',
    ],
    misconceptions: [
      {
        myth: 'Low CPU means the service has spare capacity.',
        reality: 'It can be limited by a pool, lock, disk, network or downstream service while CPU sits idle.',
      },
      {
        myth: 'Making a fast component faster helps.',
        reality: 'Only the constrained resource sets throughput; elsewhere the gain disappears into waiting.',
      },
    ],
    models: ['find-the-bottleneck', 'measure-before-optimizing', 'everything-is-a-queue'],
  },
}
