import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7d.ts'

export const lesson: Lesson = {
  id: 'l7-load-testing-method',
  moduleId: 'l7-m26-load-testing',
  title: 'Load testing methodology',
  minutes: 14,
  glossary: ['sd-load-test', 'sd-coordinated-omission', 'sd-percentile', 'sd-throughput', 'sd-headroom', 'sd-capacity-planning'],
  objectives: [
    'Distinguish open (arrival-rate) from closed (fixed-users) workload models and pick the right one',
    'Explain coordinated omission and correct for it by measuring from the intended start time',
    'Plan ramp, step, spike and soak tests and read a throughput-vs-latency curve',
    'Turn a stepped ramp into a capacity number with explicit SLO criteria',
  ],
  skills: ['performance', 'production'],
  intro: md(
    "A load test answers one question: **how much traffic can this service handle while still meeting its latency and error objectives?** The number is only useful if the test resembles reality, and the most common ways it doesn't are subtle: a load generator that slows down when the server slows down, a test against an empty database, or a five-minute run that never sees the memory leak that appears after six hours.",
    "This lesson is about method: which workload model to use, the measurement bug called **coordinated omission** that makes many tools report beautiful latencies for a struggling server, and how to turn a series of test runs into a capacity number you can plan with. The next lesson builds a small load generator in Go that avoids these traps.",
  ),
  analogy: md(
    "A closed-model test is a shop with ten customers who each come back the moment they leave: if the till slows down, customers simply arrive less often, and the queue never grows. Real shops are open: people walk in at their own pace whether or not the till is slow, so a slow till means a growing queue out of the door.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'single-server' } },
    caption: md(
      "Simulated single server (a model; its assumptions are listed in the lab). Use the sweep to generate a **throughput vs latency curve**: as offered load approaches capacity (100 req/s here), latency rises slowly and then sharply. A stepped ramp test measures exactly this curve on the real service; capacity is the last step before the knee that still meets the SLO, not the peak throughput.",
    ),
  },
  internals: md(
    "### Open vs closed workload models",
    "- **Closed model:** a fixed number of virtual users (VUs), each sending a request, waiting for the response, maybe sleeping, then sending the next. Throughput is an *output*: when the server slows down, users send less. Good for modeling a fixed pool of clients (batch workers, a mobile app with one request in flight per user).\n- **Open model:** requests arrive at a target *rate* regardless of how fast earlier ones complete. Throughput is an *input*. This is how independent users on the internet behave, and the only model that shows queues building up under overload.",
    "Most public-facing services should be tested with an open model. In k6 that means an **arrival-rate executor**; vegeta attacks at a constant `-rate` (only `-rate=0` with `-max-workers` turns it into a closed, as-fast-as-possible test):",
    fence(`// k6 script (JavaScript): open model, 200 requests/s for 5 minutes
export const options = {
  scenarios: {
    orders: {
      executor: 'constant-arrival-rate',
      rate: 200,
      timeUnit: '1s',
      duration: '5m',
      preAllocatedVUs: 100, // enough VUs to keep the rate when responses slow down
    },
  },
};`, 'js'),
    fence(`echo "GET http://orders.staging.example.com:8080/orders/42" | \\
  vegeta attack -rate=200/s -duration=5m | vegeta report`, 'text'),
    "Illustrative output in vegeta's report format (the numbers are made up for this lesson, not from a real run):",
    fence(`Requests      [total, rate, throughput]         60000, 200.00, 199.96
Duration      [total, attack, wait]             5m0s, 5m0s, 12.1ms
Latencies     [min, mean, 50, 90, 95, 99, max]  3.2ms, 14.8ms, 9.9ms, 21.4ms, 33.0ms, 118.6ms, 1.204s
Bytes In      [total, mean]                     25200000, 420.00
Bytes Out     [total, mean]                     0, 0.00
Success       [ratio]                           99.95%
Status Codes  [code:count]                      200:59970  503:30
Error Set:
503 Service Unavailable`, 'text'),
    "Read it top to bottom: did the tool achieve the requested **rate**, is **throughput** equal to the rate (if lower, requests are failing or piling up), and how do the tail percentiles and errors compare with the SLO.",
    "### Coordinated omission",
    "If the load generator waits for a slow response before sending the next request, it stops sending during exactly the periods the server is struggling. The requests that *would* have arrived during a stall are never sent, so their latency is never recorded, and the tool's percentiles describe a much healthier server. Gil Tene named this **coordinated omission**: the tool coordinates with the server to omit the bad data.",
    "The fix is to measure each request from its **intended** start time (when the schedule said it should be sent), not from when it was actually sent. Open-model tools do this by construction, as long as they have enough concurrency to keep up with the schedule.",
  ),
  deepDive: md(
    "### Kinds of test",
    "- **Stepped ramp** (capacity): hold each rate for a few minutes (100, 200, 300... req/s) so the system reaches steady state at each step.\n- **Spike**: jump from normal to several times normal; checks autoscaling, load shedding and recovery.\n- **Soak**: normal-to-high load for hours; finds leaks (goroutines, memory, file descriptors), connection churn and log-volume problems.\n- **Stress / breakpoint**: push past capacity on purpose; checks that the service degrades (sheds load, returns 503) instead of collapsing.",
    "### Making results trustworthy",
    "- Test a production-like environment: same instance sizes, same CPU limits, a realistically sized database with realistic data distribution, caches in a realistic state (both warm and cold runs).\n- Use realistic request mixes and parameters. Hitting the same ID 60,000 times tests the cache, not the service.\n- Check the load generator is not the bottleneck: watch its CPU and confirm it achieved the target rate.\n- Watch the server's saturation signals during the test (CPU, throttling, pool waits, GC CPU); the test tells you *where* the limit is, not just *what* it is.\n- Never load test third-party APIs or shared production dependencies without agreement.",
    "### From test results to capacity planning",
    "Capacity is the highest rate at which every SLO still holds, with headroom. If one instance sustains 400 req/s and peak traffic is 3,000 req/s, you need at least 8 instances, and more to survive losing a zone or a deploy taking instances out. Re-run the test after significant changes; capacity drifts with every release.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
	"slices"
)

// server is a simulated single-threaded server: 5ms per request, but it
// freezes (think: a long GC pause or a lock) from t=1000ms to t=2000ms.
type server struct{ freeAt int }

func (s *server) handle(start int) (end int) {
	begin := max(start, s.freeAt)
	if begin >= 1000 && begin < 2000 {
		begin = 2000
	}
	s.freeAt = begin + 5
	return s.freeAt
}

func pct(lat []int, p float64) int {
	s := slices.Sorted(slices.Values(lat))
	return s[int(math.Ceil(p/100*float64(len(s))))-1]
}

func main() {
	const interval, total = 10, 3000 // intended rate: one request every 10ms for 3s
	srv := &server{}
	var measured, corrected []int
	clientFree := 0 // a closed-loop client waits for each response before sending
	for intended := 0; intended < total; intended += interval {
		sent := max(intended, clientFree) // late if the previous response was late
		end := srv.handle(sent)
		clientFree = end
		measured = append(measured, end-sent)       // what a naive tool records
		corrected = append(corrected, end-intended) // what a user arriving on schedule sees
	}
	report := func(name string, lat []int) {
		fmt.Printf("%-10s n=%d p50=%dms p90=%dms p99=%dms max=%dms\\n",
			name, len(lat), pct(lat, 50), pct(lat, 90), pct(lat, 99), slices.Max(lat))
	}
	report("measured", measured)
	report("corrected", corrected)
}`,
    expectedOutput: `measured   n=300 p50=5ms p90=5ms p99=5ms max=1005ms
corrected  n=300 p50=255ms p90=855ms p99=990ms max=1005ms`,
  },
  walkthrough: [
    { lines: [9, 20], text: "A deterministic simulated server. It needs 5 ms per request, so at the intended 100 req/s it is only 50% busy, but from t=1000 ms to t=2000 ms it freezes completely: a long stop, a lock, a stuck dependency." },
    { lines: [28, 31], text: "The schedule is one request every 10 ms for 3 s, 300 requests. The client is closed-loop: it cannot send the next request until the previous response arrives." },
    { lines: [32, 35], text: "`sent` is the later of the scheduled time and the moment the client became free. During the freeze the client sends one request and waits a full second; afterwards it sends the backlog back to back." },
    { lines: [36, 37], text: "Two latencies per request: from **actual send** (what a naive tool records) and from **intended start** (what a user who arrived on schedule experienced)." },
    { lines: [39, 44], text: "The naive numbers: p99 = 5 ms. Only one request out of 300 looks slow, so the one-second freeze disappears from every percentile below p99.7. The corrected numbers: p50 = 255 ms and p99 = 990 ms. The freeze affected about two thirds of the requests, because the backlog it created took another second to drain." },
  ],
  mistakes: [
    {
      title: 'Using a closed model with few users to test a public API',
      wrong: `// k6: 10 VUs looping as fast as they can
export const options = { vus: 10, duration: '5m' };`,
      right: `// k6: open model at the rate you need to prove
export const options = {
  scenarios: { api: { executor: 'constant-arrival-rate',
    rate: 500, timeUnit: '1s', duration: '5m', preAllocatedVUs: 200 } },
};`,
      explanation: "With 10 looping VUs the request rate is `10 / latency`: if the server slows from 10 ms to 100 ms, load drops from 1000 req/s to 100 req/s and the server recovers. The test can never show overload, and it under-reports latency (coordinated omission). Use an arrival-rate executor with enough pre-allocated VUs.",
    },
    {
      title: 'Measuring latency from the actual send time',
      wrong: `start := time.Now() // when we finally got around to sending
resp, err := client.Do(req)
record(time.Since(start))`,
      right: `intended := testStart.Add(time.Duration(i) * interval)
// ... wait until intended, then send ...
resp, err := client.Do(req)
record(time.Since(intended)) // includes any time spent waiting to send`,
      explanation: "If anything delays the send (no free worker, the previous request still running), the delay is part of what a real user would have experienced. Recording from the intended time is the standard correction for coordinated omission.",
    },
    {
      title: 'Reporting peak throughput as capacity',
      explanation: "\"We reached 650 req/s\" is not capacity if p99 was 4 s and 5% of requests failed at that rate. Capacity is the highest load that meets the SLO (latency **and** errors), measured at steady state, minus headroom. The exercise below makes this precise.",
    },
  ],
  bestPractices: [
    "Default to an open (arrival-rate) model for services with independent users; use closed models only for genuinely closed systems.",
    "Measure latency from the intended start time, and confirm the generator achieved the target rate.",
    "Run stepped ramps to find capacity, soak tests to find leaks, spike tests to check recovery.",
    "Test against production-like data volumes, instance sizes and CPU limits, and watch server saturation during the run.",
    "Define pass/fail criteria (p99 and error-rate thresholds) before the test, not after looking at the graphs.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A closed-model test with 50 VUs reports p99 = 80 ms. During the test the server had a 2-second GC-like stall. What is the most likely truth?',
      options: [
        'p99 really was 80 ms; the stall was too short to matter',
        'The real p99 for users arriving at a steady rate was much higher; the VUs stopped sending during the stall, so the slow period is under-represented',
        'The real p99 was lower, because the VUs were waiting',
        'Closed models are immune to stalls',
      ],
      answer: 1,
      explanation: "This is coordinated omission. Each VU records one slow request and then nothing until the stall ends, while real users would have kept arriving and queued up.",
    },
    {
      kind: 'predict',
      prompt: 'A closed-loop client with a fixed schedule: what does it print?',
      code: `package main

import "fmt"

func main() {
	service := []int{10, 50, 10, 10} // ms each request takes
	free, sumSent, sumIntended := 0, 0, 0
	for i, d := range service {
		intended := i * 20
		sent := max(intended, free)
		end := sent + d
		free = end
		sumSent += end - sent
		sumIntended += end - intended
	}
	fmt.Println(sumSent, sumIntended)
}`,
      answer: '80 130',
      explanation: "Intended starts are 0, 20, 40, 60 ms. Request 0: sent 0, ends 10 (10 / 10). Request 1: sent 20, ends 70 (50 / 50). Request 2 is intended at 40 but the client is busy until 70: ends 80, measured 10 but 40 from intended. Request 3: intended 60, sent 80, ends 90: 10 vs 30. Sums: 80 measured, 130 from intended. The one slow request also delayed the two after it, and only the intended-start numbers show that.",
    },
    {
      kind: 'mcq',
      prompt: 'Which test is most likely to reveal a slow goroutine leak?',
      options: ['A 2-minute spike test', 'A stepped ramp to find capacity', 'A multi-hour soak test at normal load', 'A single-request smoke test'],
      answer: 2,
      explanation: "Leaks of goroutines, memory or file descriptors grow with time and request count; only a long run at realistic load makes them visible in the goroutine and heap metrics.",
    },
  ],
  exercises: [
    {
      id: 'l7-load-testing-method-ex1',
      title: 'Capacity from a stepped ramp',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "A stepped ramp ran at increasing rates and recorded p99 latency and error rate at each step. Implement `Capacity(steps []Step, maxP99 time.Duration, maxErr float64) (rps int, ok bool)`: the highest RPS the service sustained **before the first step that broke the SLO** (`P99 > maxP99` or `ErrRate > maxErr`).",
        "Careful: past the knee, a service that fails fast can show a *better* p99 (errors return quickly). A later step that happens to pass must not count. Return `ok == false` if no step passed.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// Step is one stage of a stepped ramp test: a fixed arrival rate held
// for a few minutes, with the results measured at that rate.
type Step struct {
	RPS     int
	P99     time.Duration
	ErrRate float64 // fraction of failed requests, 0..1
}

// Capacity returns the highest rate the service sustained before the
// first step that broke the SLO (P99 > maxP99 or ErrRate > maxErr).
// Steps are in the order they were run, with increasing RPS.
// ok is false if even the first step failed.
func Capacity(steps []Step, maxP99 time.Duration, maxErr float64) (rps int, ok bool) {
	// TODO: walk the steps in order; stop at the first one that breaks the SLO.
	return rps, ok
}

func main() {
	ms := time.Millisecond
	steps := []Step{
		{100, 40 * ms, 0}, {200, 45 * ms, 0}, {300, 60 * ms, 0.0005},
		{400, 180 * ms, 0.002}, {500, 900 * ms, 0.03}, {600, 250 * ms, 0.2},
	}
	fmt.Println(Capacity(steps, 200*ms, 0.001))
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

// Step is one stage of a stepped ramp test: a fixed arrival rate held
// for a few minutes, with the results measured at that rate.
type Step struct {
	RPS     int
	P99     time.Duration
	ErrRate float64 // fraction of failed requests, 0..1
}

// Capacity returns the highest rate the service sustained before the
// first step that broke the SLO (P99 > maxP99 or ErrRate > maxErr).
// Steps are in the order they were run, with increasing RPS.
// ok is false if even the first step failed.
func Capacity(steps []Step, maxP99 time.Duration, maxErr float64) (rps int, ok bool) {
	for _, s := range steps {
		if s.P99 > maxP99 || s.ErrRate > maxErr {
			break
		}
		rps, ok = s.RPS, true
	}
	return rps, ok
}

func main() {
	ms := time.Millisecond
	steps := []Step{
		{100, 40 * ms, 0}, {200, 45 * ms, 0}, {300, 60 * ms, 0.0005},
		{400, 180 * ms, 0.002}, {500, 900 * ms, 0.03}, {600, 250 * ms, 0.2},
	}
	fmt.Println(Capacity(steps, 200*ms, 0.001))
}`,
      hints: [
        "Loop over the steps in order; it is a linear scan, no sorting.",
        "`break` at the first failing step instead of `continue`.",
        "Update `rps, ok = s.RPS, true` only for steps that pass.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"testing"
	"time"
)

func TestCapacity(t *testing.T) {
	ms := time.Millisecond
	steps := []Step{
		{100, 40 * ms, 0}, {200, 45 * ms, 0}, {300, 60 * ms, 0.0005},
		{400, 180 * ms, 0.002}, {500, 900 * ms, 0.03}, {600, 250 * ms, 0.2},
	}
	cases := []struct {
		name   string
		maxP99 time.Duration
		maxErr float64
		want   int
		wantOK bool
	}{
		{"error rate limits at 300", 200 * ms, 0.001, 300, true},
		{"latency limits at 400", 200 * ms, 0.01, 400, true},
		{"strict latency", 50 * ms, 0.01, 200, true},
		{"nothing passes", 10 * ms, 0.01, 0, false},
		{"everything passes", time.Second, 0.5, 600, true},
		// 600 rps has p99 under 300ms only because 20% of requests fail fast;
		// a later "passing" step must not count after an earlier failure.
		{"no recovery after the knee", 300 * ms, 1, 400, true},
	}
	for _, c := range cases {
		got, ok := Capacity(steps, c.maxP99, c.maxErr)
		if got != c.want || ok != c.wantOK {
			t.Errorf("%s: Capacity = (%d, %v), want (%d, %v)", c.name, got, ok, c.want, c.wantOK)
		}
	}
	if got, ok := Capacity(nil, time.Second, 1); got != 0 || ok {
		t.Errorf("no steps: got (%d, %v), want (0, false)", got, ok)
	}
}` },
      expectedOutputDescription: '`TestCapacity` passes; the program prints `300 true`.',
    },
  ],
  summary: [
    'Closed models (fixed VUs) reduce load when the server slows; open models (arrival rate) keep it coming, like real users.',
    'Coordinated omission hides stalls from naive tools; measure from the intended start time.',
    'Stepped ramps find capacity, soaks find leaks, spikes test recovery, stress tests check graceful degradation.',
    'Capacity is the highest steady-state load that meets latency and error SLOs, with headroom; not peak throughput.',
    'Results are only as good as the environment: production-like data, sizes, limits and request mix.',
  ],
  furtherReading: [
    { title: 'k6 docs: Open and closed models', url: 'https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/', kind: 'official' },
    { title: 'k6 docs: constant-arrival-rate executor', url: 'https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/constant-arrival-rate/', kind: 'official' },
    { title: 'Vegeta (HTTP load testing tool, written in Go)', url: 'https://github.com/tsenart/vegeta', kind: 'repo' },
    { title: 'HdrHistogram: coordinated omission notes', url: 'https://github.com/HdrHistogram/HdrHistogram', kind: 'repo' },
  ],
  thinking: {
    model:
      'A load test is an experiment that predicts production, so it is only as good as its resemblance to real traffic. Real users do not wait for the server before arriving, so the generator must not either; otherwise the server\'s slowness quietly slows the test down and the stall disappears from the results.',
    questions: [
      'Do real clients arrive independently (open model) or wait for each response (closed model)?',
      'Is latency measured from when each request should have been sent?',
      'Is the environment production-like: data volume, request mix, payload sizes, limits, dependencies?',
      'Which pass criteria (p99, error rate) define capacity, decided before the test starts?',
      'Which test answers my question: stepped ramp, soak, spike or stress?',
    ],
    approach: [
      'Write down the question and the SLO-based pass criteria first.',
      'Choose the workload model and a request mix taken from production data.',
      'Run a stepped ramp, holding each step long enough to reach a steady state.',
      'Find the highest step that meets the criteria, and subtract headroom from it.',
      'Watch the server\'s saturation signals during the run to learn what actually limits it.',
      'After a change, rerun the same test and compare like with like.',
    ],
    rulesOfThumb: [
      'Public APIs get open-model tests; closed models suit fixed worker pools and batch clients.',
      'Capacity is where the SLO breaks, not where throughput peaks; latency explodes well before throughput tops out.',
      'Soak for hours to find leaks and slow growth; five-minute runs will not show them.',
      'If the generator\'s own CPU is high, the generator may be the bottleneck, not the server.',
    ],
    misconceptions: [
      {
        myth: 'The tool\'s latency numbers are what users would see.',
        reality: 'Closed-loop tools that time from the actual send hide queueing during stalls (coordinated omission), so the reported tail can be far better than reality.',
      },
      {
        myth: 'Peak throughput is the capacity number.',
        reality: 'At peak throughput, latency is usually far beyond any SLO. Capacity is the highest load that still meets it, with headroom.',
      },
    ],
    models: ['everything-is-a-queue', 'tails-not-averages', 'estimate-first'],
  },
}
