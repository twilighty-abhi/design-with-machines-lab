import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-perf-load-testing',
  moduleId: 'b5-m7-capacity-performance',
  title: 'Performance and load testing',
  minutes: 16,
  objectives: [
    'Choose between load, stress, soak and spike tests for a question you need answered',
    'Distinguish closed-loop (fixed users) from open-loop (fixed arrival rate) load generation',
    'Explain coordinated omission and why it makes latency look far better than users experience',
    'Report latency as percentiles computed correctly, and design a test whose numbers you can trust',
  ],
  skills: ['performance', 'scalability', 'testing'],
  intro: md(
    "A load test exists to answer a question before production does: *how much can one instance take within our latency objective?*, *what breaks first at twice today's peak?*, *does memory creep up over a day?*. The answer feeds capacity plans, release decisions and autoscaling targets, so it has to be right.",
    "Load tests are easy to run and surprisingly easy to get wrong. The most common errors don't crash anything: a generator that politely waits for a slow server and so never measures the slowness, averages that hide a terrible tail, a test environment that differs from production in exactly the way that matters. This lesson covers the kinds of tests, how load generators model users, and the measurement mistake that hides stalls: **coordinated omission**.",
  ),
  analogy: md(
    "Testing a toll booth. A *closed-loop* tester is one driver who drives through, loops round, and drives through again: if the booth jams for ten minutes, the driver just waits, and the log shows one slow pass. An *open-loop* tester is traffic arriving on the highway at a fixed rate: when the booth jams, a ten-minute queue builds, and hundreds of drivers each record a long wait. Only the second one tells you what commuters actually experienced.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'single-server' } },
    caption: md(
      "Run the load sweep: offered load against latency for one server. A load test is this curve, measured on your real system. Note where the knee is, and that p99 bends long before the median. Queueing-model simulation with documented assumptions, not a benchmark.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'scale', props: { scenario: 'custom' } },
      caption: md(
        "Switch the arrival model between open (a fixed request rate) and closed (a fixed number of users who wait for a reply and think). Overload the system in each mode: open load builds queues and timeouts; closed load slows down by itself because users wait, which is exactly what can hide problems in a test.",
      ),
    },
  ],
  internals: md(
    "### Kinds of test",
    "- **Load test**: expected peak (and a margin) for long enough to reach steady state. Answers: do we meet the latency objective at planned load?\n- **Stress / breakpoint test**: ramp until something breaks. Answers: what is the limit, what fails first, and does it fail gracefully (shedding, 503s) or collapse?\n- **Soak test**: moderate load for hours. Finds leaks (memory, goroutines, file descriptors, connections), slow growth in GC time, log disks filling, certificate or token expiry.\n- **Spike test**: sudden jump in load. Tests autoscaling, warm-up, cold caches and connection storms.\n- **Benchmarks** (`go test -bench`) measure one function in isolation; they are not a substitute for a system load test, and vice versa.",
    "### Closed vs open workload",
    "- **Closed loop**: a fixed number of virtual users, each sending a request, waiting for the response, optionally *thinking*, then sending the next. Throughput = users ÷ (response time + think time), so when the system slows down, the offered load drops.\n- **Open loop**: requests arrive at a target rate regardless of how the system is doing, as independent users on the internet do. When the system slows, the queue grows.",
    "Public-facing services mostly see open arrivals: one user's slow page does not stop another user from arriving. Closed models fit a fixed pool of clients, such as batch workers or a small set of internal callers. Tools support both; k6 calls them closed and open executors ([k6: open and closed models](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/)).",
    "### Coordinated omission",
    "A closed-loop generator that intends to send 100 requests per second, but waits for each response, **coordinates** with the server: when the server stalls for 2 seconds, the generator stalls too and simply does not send the ~200 requests that real users would have sent during that time. Those requests, which would all have seen long waits, are **omitted** from the results. The one request that was in flight records 2 seconds; everything else looks fast. Gil Tene named and popularized this problem ([How NOT to Measure Latency](https://www.youtube.com/watch?v=lJ8ydIuPFeU)), and wrk2 was written to avoid it ([wrk2](https://github.com/giltene/wrk2)).",
    "The fix: generate load on a schedule independent of responses (open loop), and measure each request's latency from its **intended** send time, not from when the generator got around to sending it. HdrHistogram can also correct recorded data for a known expected interval ([HdrHistogram](https://github.com/HdrHistogram/HdrHistogram)).",
    "### Percentiles",
    "Report p50, p90, p99, p99.9 and max, never only the mean: the mean of 99 fast responses and one 5-second one is a value no user experienced. Compute percentiles from all samples (or a proper histogram); **never average percentiles** across instances or time windows, because the average of p99s is not a p99. Make sure the test runs long enough to have meaningful tail samples: p99.9 needs many thousands of requests.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A trustworthy load test setup',
        design: {
          nodes: [
            { id: 'gen', kind: 'worker', label: 'Open-loop load generators (separate machines)', x: 110, y: 300, replicas: 3, config: { model: 'constant arrival rate', latency: 'from intended send time' } },
            { id: 'lb', kind: 'load-balancer', label: 'Same LB config as production', x: 340, y: 300 },
            { id: 'app', kind: 'go-service', label: 'System under test (production build, same instance type)', x: 580, y: 300, replicas: 3 },
            { id: 'pg', kind: 'postgres', label: 'Database with production-sized data', x: 820, y: 200 },
            { id: 'redis', kind: 'redis', label: 'Cache (warm or cold, on purpose)', x: 820, y: 420 },
            { id: 'mon', kind: 'monitoring', label: 'Server metrics, profiles, generator histograms', x: 580, y: 520 },
          ],
          edges: [
            { id: 'g-lb', from: 'gen', to: 'lb', protocol: 'https' },
            { id: 'lb-app', from: 'lb', to: 'app', protocol: 'http' },
            { id: 'app-pg', from: 'app', to: 'pg', protocol: 'sql' },
            { id: 'app-r', from: 'app', to: 'redis', protocol: 'redis' },
            { id: 'app-mon', from: 'app', to: 'mon', protocol: 'otlp', async: true },
            { id: 'gen-mon', from: 'gen', to: 'mon', protocol: 'otlp', async: true, label: 'client-side latency' },
          ],
          flows: [
            {
              id: 'req', name: 'One scheduled request', steps: [
                { edge: 'g-lb', note: 'sent at its scheduled time, even if earlier requests are still waiting' },
                { edge: 'lb-app' },
                { edge: 'app-pg', note: 'realistic data volume: query plans and cache hit rates depend on it' },
                { edge: 'app-pg', reverse: true },
                { edge: 'lb-app', reverse: true },
                { edge: 'g-lb', reverse: true },
                { edge: 'gen-mon', note: 'latency = completion - intended send time, into a histogram' },
                { edge: 'app-mon', note: 'CPU, GC, pool waits, errors: what saturated?' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Generators run on their own machines (a saturated generator measures itself), drive an open-loop schedule, and record latency from the intended send time into histograms. The system under test matches production where it matters: build, instance type, configuration and data volume. Server-side metrics and profiles collected during the run explain *why* the numbers are what they are.",
    ),
  },
  tradeoffs: md(
    "- **Open-loop generation**: measures what independent users would see and exposes stalls and queueing. Under overload it keeps adding work, so tests must have timeouts and a stop condition.\n- **Closed-loop generation**: realistic for a fixed client pool and self-limiting under overload. Under-reports latency during stalls (coordinated omission) unless corrected.\n- **Testing in a staging environment**: safe and repeatable. Differences in data size, instance types, caches or neighbors can make results meaningless; document them.\n- **Testing in production** (shadow traffic, controlled load on off-peak hours, canaries): the only fully realistic environment. Needs strong safety controls (abort thresholds, isolated test tenants, idempotent test data).\n- **Short runs**: fast feedback, but miss GC cycles, cache expiry, leaks and tail events. **Long runs**: realistic, slow and expensive. Use both: short runs in CI for regressions, long runs before major launches.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
	"slices"
	"time"
)

const (
	interval = 10 * time.Millisecond // target: 100 requests/s
	service  = 1 * time.Millisecond  // normal service time
	duration = 60 * time.Second
	stallAt  = 10 * time.Second // the server freezes for 2 s (GC pause, failover...)
	stallEnd = 12 * time.Second
)

// server is a single FIFO worker; free is when it can start the next job.
type server struct{ free time.Duration }

func (s *server) serve(arrive time.Duration) (done time.Duration) {
	start := max(arrive, s.free)
	if start >= stallAt && start < stallEnd {
		start = stallEnd
	}
	s.free = start + service
	return s.free
}

// pct returns the nearest-rank percentile of sorted latencies.
func pct(sorted []time.Duration, p float64) time.Duration {
	rank := int(math.Ceil(p * float64(len(sorted)) / 100))
	return sorted[max(rank, 1)-1]
}

func report(name string, lat []time.Duration) {
	slices.Sort(lat)
	fmt.Printf("%-28s n=%-5d p50=%-6v p99=%-8v p99.9=%-8v max=%v\\n",
		name, len(lat), pct(lat, 50), pct(lat, 99), pct(lat, 99.9), lat[len(lat)-1])
}

func main() {
	// Closed loop: send, wait for the reply, then send the next one when
	// it is due. While the server is stalled the generator is stuck too, so
	// the requests it would have sent are never sent, never measured.
	var closed []time.Duration
	s := &server{}
	for t := time.Duration(0); t < duration; {
		done := s.serve(t)
		closed = append(closed, done-t)
		t = max(t+interval, done)
	}

	// Open loop: requests are sent on schedule whatever happens, and latency
	// is measured from when each request was supposed to be sent.
	var open []time.Duration
	s = &server{}
	for t := time.Duration(0); t < duration; t += interval {
		open = append(open, s.serve(t)-t)
	}

	report("closed loop (omits stall)", closed)
	report("open loop (true latency)", open)
}`,
    expectedOutput: `closed loop (omits stall)    n=5801  p50=1ms    p99=1ms      p99.9=1ms      max=2.001s
open loop (true latency)     n=6000  p50=1ms    p99=1.461s   p99.9=1.947s   max=2.001s`,
  },
  walkthrough: [
    { lines: [10, 16], text: "A simulated test: the target is 100 requests per second for 60 seconds against a server that normally answers in 1 ms, but freezes for 2 seconds at t = 10 s (a long GC pause, a failover, a lock). Simulated time, so the run is instant and deterministic." },
    { lines: [18, 28], text: "The server is a single FIFO worker. A request starts when it arrives or when the previous one finishes, whichever is later; nothing starts during the stall." },
    { lines: [30, 40], text: "Nearest-rank percentiles over sorted latencies (the exercise asks you to implement this properly), and a report line." },
    { lines: [43, 52], text: "**Closed loop**: send a request, wait for it, then send the next one when it is due. During the stall the generator is stuck waiting, so it sends 199 fewer requests in total. The one request in flight records 2 s; every other request looks fast. p99 and even p99.9 are 1 ms." },
    { lines: [54, 64], text: "**Open loop**: requests are sent every 10 ms no matter what, and latency is measured from the scheduled time. The 200 requests due during the stall all queue and wait up to 2 s. p99 is 1.461 s and p99.9 is 1.947 s: the same server, the same stall, a completely different verdict." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'custom' } },
    instructions: md(
      "**Simulation**, then Go.",
      "1. In the simulator, run an open workload near capacity, snapshot it, then switch to a closed workload with a number of users that gives the same throughput. Now push both 30% harder. The open run builds a queue and timeouts; the closed run stays calm because users wait. Which one would you rather trust for an internet-facing API?\n2. In the Go example, change the stall to 200 ms. Does the closed loop's p99.9 notice it at all? Does the open loop's?\n3. Make the stall happen three times (for example at 10 s, 30 s and 50 s). How do the percentiles of each method change?\n4. Change the closed-loop measurement to record `done - intended` (keep a separate intended schedule `i × interval` and measure from it). This is the correction HdrHistogram applies. How close does it get to the open-loop numbers, and what is still missing? (The requests that were never sent are still not in the sample count.)",
    ),
  },
  production: md(
    "- **Decide the question and the pass criteria first**: target rate, duration, latency objective at p99, error budget for the test. A load test without criteria produces graphs, not decisions.\n- **Match production where it matters**: release build, instance type and CPU limits (`GOMAXPROCS` follows container CPU limits since Go 1.25), configuration, TLS, data volume and distribution, cache warmth.\n- **Watch the generator**: if its CPU is saturated or its own GC pauses, it is measuring itself. Spread load over several generator machines and monitor them.\n- **Record histograms, not averages**: keep full latency distributions per run (HdrHistogram or similar) so you can compare any percentile across releases.\n- **Correlate with server metrics and profiles**: CPU, GC, goroutines, pool waits, database time. The point is to find the bottleneck, not just a number.\n- **Automate regressions**: a short, fixed load test in CI or before deploys catches performance regressions while the change is small.",
  ),
  mistakes: [
    {
      title: 'Reporting the mean latency',
      explanation: "A mean mixes the fast majority with a few terrible requests into a number nobody experienced, and can stay flat while the tail explodes. Report percentiles (p50, p99, p99.9) and the max.",
    },
    {
      title: 'Closed-loop generator measuring from actual send time',
      explanation: "When the server stalls, the generator stops sending and never records the waits real users would have had: coordinated omission. Use an open-loop generator, or measure from each request's intended start time.",
    },
    {
      title: 'Averaging percentiles',
      explanation: "The average of four instances' p99 values (or of 60 per-second p99s) is not the p99 of all requests and can be far off. Merge histograms or raw samples, then compute the percentile.",
    },
    {
      title: 'Testing an empty database',
      explanation: "With ten rows every query is an in-memory scan and every index fits in cache. Production plans, cache hit rates and lock contention only show up with production-sized, production-shaped data.",
    },
  ],
  bestPractices: [
    "State the question, the load model and the pass criteria before running.",
    "Use open-loop (constant arrival rate) generation for internet-facing services, and measure from intended send time.",
    "Report latency percentiles from full histograms; never average percentiles.",
    "Run generators on separate, monitored machines; match production build, configuration and data.",
    "Collect server-side metrics and profiles during every run, and keep a short regression test in CI.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '99 requests take 10 ms and one hits a 5 s stall. What are the mean, the nearest-rank p99 and the max?',
      code: `package main

import (
	"fmt"
	"slices"
	"time"
)

func main() {
	var lat []time.Duration
	for range 99 {
		lat = append(lat, 10*time.Millisecond)
	}
	lat = append(lat, 5*time.Second) // one request hit a 5 s stall

	var sum time.Duration
	for _, l := range lat {
		sum += l
	}
	slices.Sort(lat)
	p99 := lat[99*len(lat)/100-1] // nearest rank: the 99th of 100
	fmt.Println("mean:", sum/time.Duration(len(lat)), "p99:", p99, "max:", lat[len(lat)-1])
}`,
      answer: `mean: 59.9ms p99: 10ms max: 5s`,
      explanation: "The mean (990 ms + 5,000 ms) ÷ 100 = 59.9 ms describes no real request. The 99th of 100 sorted values is still a fast one: p99 is 10 ms. Only the max (or p99.9 with enough samples) shows the stall. With 100 samples, p99 cannot see a 1-in-100 event.",
    },
    {
      kind: 'mcq',
      prompt: 'A closed-loop test with 50 virtual users shows p99 = 80 ms, but production users report multi-second waits during GC pauses. The most likely measurement problem?',
      options: [
        'Too many virtual users',
        'Coordinated omission: during a pause the virtual users wait instead of sending, so the slow requests real users would have sent are never measured',
        'The test used HTTP/2',
        'p99 is the wrong percentile; use p50',
      ],
      answer: 1,
      explanation: "Closed-loop generators back off exactly when the system stalls. Switch to an open-loop generator, or measure latency from intended send times.",
    },
    {
      kind: 'mcq',
      prompt: 'Which test is most likely to find a slow goroutine or connection leak?',
      options: ['Spike test', 'Stress test', 'Soak test', 'Micro-benchmark'],
      answer: 2,
      explanation: "Leaks accumulate over time. A soak test at moderate load for hours shows steadily growing memory, goroutines, file descriptors or connections.",
    },
    {
      kind: 'mcq',
      prompt: 'Four instances report p99 latencies of 100, 110, 120 and 900 ms for the same minute. What is the p99 across all requests?',
      options: [
        '307.5 ms, the average',
        '900 ms, the maximum',
        'It cannot be computed from these four numbers; merge the underlying histograms or samples',
        '115 ms, the median',
      ],
      answer: 2,
      explanation: "Percentiles do not average. The combined p99 depends on how many requests each instance served and the full shape of each distribution.",
    },
  ],
  exercises: [
    {
      id: 'b5-loadtest-percentile',
      title: 'Compute nearest-rank percentiles',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "The starter reports the **mean**, which hides the tail. Implement `Percentile(lat, p)` using the **nearest-rank** method:",
        "1. Sort a **copy** of the latencies (the caller's slice must not be reordered).\n2. `rank = ceil(p / 100 × n)`, 1-based, clamped to `[1, n]`.\n3. Return the value at that rank. An empty input returns 0.",
        "For `[30 10 20 50 40]` ms: p50 is 30 ms (rank 3), p61 is 40 ms (rank 4), p99 is 50 ms (rank 5).",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// Percentile returns the nearest-rank p-th percentile (0 < p <= 100) of the
// recorded latencies: sort them, take rank = ceil(p/100 * n) (1-based).
// It must not reorder the caller's slice. An empty input returns 0.
func Percentile(lat []time.Duration, p float64) time.Duration {
	// TODO: this is the mean, which hides the tail completely.
	var sum time.Duration
	for _, l := range lat {
		sum += l
	}
	if len(lat) == 0 {
		return 0
	}
	return sum / time.Duration(len(lat))
}

func main() {
	lat := []time.Duration{30, 10, 20, 50, 40}
	for i := range lat {
		lat[i] *= time.Millisecond
	}
	fmt.Println(Percentile(lat, 50), Percentile(lat, 99), lat)
}`,
      solution: `package main

import (
	"fmt"
	"math"
	"slices"
	"time"
)

// Percentile returns the nearest-rank p-th percentile (0 < p <= 100) of the
// recorded latencies: sort them, take rank = ceil(p/100 * n) (1-based).
// It must not reorder the caller's slice. An empty input returns 0.
func Percentile(lat []time.Duration, p float64) time.Duration {
	if len(lat) == 0 {
		return 0
	}
	sorted := slices.Clone(lat)
	slices.Sort(sorted)
	rank := int(math.Ceil(p * float64(len(sorted)) / 100))
	rank = min(max(rank, 1), len(sorted))
	return sorted[rank-1]
}

func main() {
	lat := []time.Duration{30, 10, 20, 50, 40}
	for i := range lat {
		lat[i] *= time.Millisecond
	}
	fmt.Println(Percentile(lat, 50), Percentile(lat, 99), lat)
}`,
      hints: [
        "`sorted := slices.Clone(lat)` then `slices.Sort(sorted)` leaves the caller's slice alone.",
        "`rank := int(math.Ceil(p * float64(n) / 100))`, then clamp with `min` and `max`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
	"time"
)

func ms(vs ...int) []time.Duration {
	out := make([]time.Duration, len(vs))
	for i, v := range vs {
		out[i] = time.Duration(v) * time.Millisecond
	}
	return out
}

func TestPercentileSmall(t *testing.T) {
	lat := ms(30, 10, 20, 50, 40)
	cases := []struct {
		p    float64
		want int
	}{{20, 10}, {50, 30}, {60, 30}, {61, 40}, {90, 50}, {99, 50}, {100, 50}, {0.1, 10}}
	for _, c := range cases {
		if got := Percentile(lat, c.p); got != time.Duration(c.want)*time.Millisecond {
			t.Errorf("Percentile(p=%v) = %v, want %dms", c.p, got, c.want)
		}
	}
	if !slices.Equal(lat, ms(30, 10, 20, 50, 40)) {
		t.Fatalf("Percentile reordered the caller's slice: %v", lat)
	}
}

func TestPercentileTail(t *testing.T) {
	// 990 fast requests and 10 very slow ones: the mean looks fine, p99 does not.
	var lat []time.Duration
	for range 990 {
		lat = append(lat, 5*time.Millisecond)
	}
	for range 10 {
		lat = append(lat, 2*time.Second)
	}
	if got := Percentile(lat, 50); got != 5*time.Millisecond {
		t.Errorf("p50 = %v, want 5ms", got)
	}
	if got := Percentile(lat, 99); got != 5*time.Millisecond {
		t.Errorf("p99 = %v, want 5ms (rank 990 is the last fast request)", got)
	}
	if got := Percentile(lat, 99.9); got != 2*time.Second {
		t.Errorf("p99.9 = %v, want 2s", got)
	}
}

func TestPercentileEmpty(t *testing.T) {
	if got := Percentile(nil, 99); got != 0 {
		t.Fatalf("empty input: %v, want 0", got)
	}
}` },
      expectedOutputDescription: 'Small and large inputs give nearest-rank percentiles, the tail shows up at p99.9, and the input is not reordered.',
    },
  ],
  realWorld: md(
    "- **Gil Tene**'s talk *How NOT to Measure Latency* introduced coordinated omission to many engineers and shows how common tools under-report latency ([video](https://www.youtube.com/watch?v=lJ8ydIuPFeU)). His **wrk2** generator issues requests at a constant rate and records latency from the intended send time ([wrk2](https://github.com/giltene/wrk2)), and **HdrHistogram** records high-dynamic-range latency distributions with optional correction ([HdrHistogram](https://github.com/HdrHistogram/HdrHistogram)).\n- **Grafana k6** documents open and closed executors and when each applies ([Open and closed models](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/)) and the standard test types: smoke, average-load, stress, soak, spike, breakpoint ([Test types](https://grafana.com/docs/k6/latest/testing-guides/test-types/)).\n- **Google's SRE book** recommends watching latency distributions rather than averages when monitoring ([Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/)).",
  ),
  goConnection: {
    lessons: ['l7-load-testing-method', 'l7-load-generator', 'l6-cpu-profiling', 'l6-pprof-live', 'l4-select-timeouts'],
    note: md(
      "An open-loop generator in Go uses a `time.Ticker` (or computed send times) to launch each request in its own goroutine at its scheduled moment, bounded by a semaphore so a stalled server cannot spawn unlimited goroutines, and records `time.Since(scheduled)` rather than `time.Since(sent)`. The Go track's load-generator lesson builds exactly that against an `httptest.Server`. Run `net/http/pprof` on the system under test during the run so every load test also produces a CPU and mutex profile.",
    ),
  },
  summary: [
    'Pick the test for the question: load (meet the objective?), stress (where does it break?), soak (leaks?), spike (scaling and warm-up).',
    'Closed-loop generators slow down with the system; open-loop generators keep a fixed arrival rate like real internet traffic.',
    'Coordinated omission: a generator that waits during a stall never measures what users would have suffered.',
    'Measure from intended send time, record full histograms, report percentiles, never average them.',
    'Match production where it matters and collect server-side metrics and profiles during every run.',
  ],
  furtherReading: [
    { title: 'Gil Tene: How NOT to Measure Latency (talk)', url: 'https://www.youtube.com/watch?v=lJ8ydIuPFeU', kind: 'video' },
    { title: 'wrk2: a constant-throughput, correct-latency HTTP benchmark', url: 'https://github.com/giltene/wrk2', kind: 'repo' },
    { title: 'HdrHistogram', url: 'https://github.com/HdrHistogram/HdrHistogram', kind: 'repo' },
    { title: 'Grafana k6: Open and closed models', url: 'https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/', kind: 'official' },
    { title: 'Grafana k6: Load test types', url: 'https://grafana.com/docs/k6/latest/testing-guides/test-types/', kind: 'official' },
  ],
  glossary: ['sd-load-test', 'sd-coordinated-omission', 'sd-percentile', 'sd-latency', 'sd-throughput'],
  thinking: {
    model:
      'A load test is an experiment with a question, and the instrument can lie. If the generator politely waits whenever the system stalls, it measures a calmer world than your users live in; always ask what your generator does when the system slows down.',
    questions: [
      'What question is this test answering: meets the SLO, breaking point, leaks over time, or spike behaviour?',
      'Is the generator open-loop (fixed arrival rate) or closed-loop (waits for responses)?',
      'Is latency measured from when the request should have been sent?',
      'How close is the environment to production: data size, caches, dependencies, instance type?',
      'What server-side metrics and profiles are being captured during the run?',
    ],
    approach: [
      'Write the question and the pass/fail criteria (for example p99 under 200 ms at 2,000 RPS) before running anything.',
      'Pick the test type: load, stress, soak or spike, and the matching traffic shape.',
      'Use an open-loop generator for internet-facing services and record full latency histograms from intended send time.',
      'Use production-like data volumes and warm-up periods; collect USE metrics and CPU profiles on the server.',
      'Change one variable per run, compare against a baseline, and keep results with the code version.',
    ],
    rulesOfThumb: [
      'Report percentiles from histograms; never average percentiles across runs or hosts.',
      'An empty database makes everything fast; test with realistic data.',
      "If the generator's CPU is high, you may be testing the generator.",
      'A test without a written question produces numbers, not answers.',
    ],
    misconceptions: [
      {
        myth: 'More virtual users means more load.',
        reality: 'In a closed-loop tool, a slower system receives fewer requests per second; arrival rate is what matters.',
      },
      {
        myth: 'The mean latency describes user experience.',
        reality: 'A small fraction of very slow requests can ruin experience while the mean looks fine.',
      },
    ],
    models: ['tails-not-averages', 'predict-then-check', 'change-one-thing'],
  },
}
