import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7d.ts'

export const lesson: Lesson = {
  id: 'l7-perf-monitoring',
  moduleId: 'l7-m25-performance-monitoring',
  title: 'Monitoring performance in production',
  minutes: 14,
  glossary: ['sd-percentile', 'sd-slo', 'pprof', 'gomemlimit', 'gogc', 'sd-use-method'],
  objectives: [
    'Explain why averages hide the latency users feel, and compute nearest-rank percentiles',
    'Read latency histograms and understand the error that bucket boundaries introduce',
    'Pick the saturation signals and Go runtime metrics (runtime/metrics) worth dashboards and alerts',
    'Use continuous profiling and before/after comparisons to catch performance regressions',
  ],
  skills: ['performance', 'production'],
  intro: md(
    "Performance in production is a distribution, not a number. Most requests are fast, a few are very slow, and those few are what users remember and what time out upstream. Monitoring has to show the **tail**: p50 tells you the typical request, p99 tells you about the 1 in 100 that is slow, and with fan-out (one page making 50 backend calls) almost every page view hits some service's p99.",
    "The standard checklist is **latency, traffic, errors, saturation** (Google SRE's four golden signals). For a Go service add the runtime's own health: goroutine count, heap size against its goal, GC CPU, and scheduler latency. Go exposes all of these through `runtime/metrics`, and Prometheus' Go client turns them into `go_*` metrics.",
  ),
  analogy: md(
    "Average latency is like the average depth of a river: \"one metre on average\" does not stop you drowning in the three-metre channel. Percentiles are the depth chart; histograms are the chart printed at a fixed resolution, and the resolution decides how precisely you know where the deep channel is.",
  ),
  visual: {
    spec: { kind: 'latency-histogram', props: { preset: 'long-tail', sloMs: 300 } },
    caption: md(
      "Synthetic latencies (a seeded model, not measurements) arriving in batches. With a long tail the **mean** sits well above the median and still far below the p99, so it describes almost no real request. The table shows what a Prometheus histogram actually stores, cumulative counts per `le` bound, and how far `histogram_quantile()` can be from the true percentile when the rank falls in a wide bucket. Move the SLO threshold off a bucket bound to see why boundaries should sit exactly at your SLO.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'scale', props: { scenario: 'single-server' } },
      caption: md(
        "A simulated single server (queueing model, labeled as a model). Raise the request rate and watch tail latency: it stays flat while utilization is moderate, then climbs steeply as the server approaches saturation. That knee is why you monitor **saturation** (CPU, queue length, pool waits) alongside latency: it warns you before the tail explodes.",
      ),
    },
  ],
  internals: md(
    "### Percentiles from raw samples",
    "The **nearest-rank** p-th percentile of `n` sorted samples is the value at rank `ceil(p/100 × n)` (1-based). Simple and exact, but it needs every sample, and percentiles **cannot be averaged**: the mean of ten instances' p99s is not the fleet p99.",
    "### Percentiles from histograms",
    "Metrics systems store **histograms** instead: counters of how many observations fell at or below each bucket bound (`le`). Histograms from many instances can be summed, then a quantile is estimated by finding the bucket that holds the target rank and interpolating linearly inside it (Prometheus' `histogram_quantile`). The estimate is only as good as the buckets: a quantile that lands in a 1–2.5 s bucket can be off by more than a second. Put bucket boundaries around your SLO threshold (for example 100, 200, **300**, 500 ms for a 300 ms target). Prometheus native histograms and OpenTelemetry exponential histograms use many automatically sized buckets to reduce this error.",
    "### Go runtime metrics",
    "`runtime/metrics` (Go 1.16+) is the stable, documented interface to runtime statistics. Each metric has a name with a unit, and you read many at once into a slice of samples:",
    fence(`samples := []metrics.Sample{
	{Name: "/sched/goroutines:goroutines"},
	{Name: "/gc/heap/live:bytes"},
	{Name: "/gc/heap/goal:bytes"},
	{Name: "/gc/cycles/total:gc-cycles"},
	{Name: "/sched/gomaxprocs:threads"},
	{Name: "/sched/latencies:seconds"},
}
metrics.Read(samples)
for _, s := range samples {
	switch s.Value.Kind() {
	case metrics.KindUint64:
		fmt.Printf("%-32s %d\\n", s.Name, s.Value.Uint64())
	case metrics.KindFloat64Histogram:
		h := s.Value.Float64Histogram()
		fmt.Printf("%-32s histogram with %d buckets\\n", s.Name, len(h.Counts))
	case metrics.KindBad:
		fmt.Printf("%-32s not supported\\n", s.Name)
	}
}`),
    "Recorded output with Go 1.27.5 on a 16-CPU machine, right after start-up (values differ on every run):",
    fence(`/sched/goroutines:goroutines     6
/gc/heap/live:bytes              0
/gc/heap/goal:bytes              4194304
/gc/cycles/total:gc-cycles       0
/sched/gomaxprocs:threads        16
/sched/latencies:seconds         histogram with 162 buckets`, 'text'),
    "Worth a dashboard for every Go service:",
    "- **Goroutines** (`/sched/goroutines:goroutines`, Prometheus `go_goroutines`): steady growth means a leak.\n- **Live heap vs heap goal** (`/gc/heap/live:bytes`, `/gc/heap/goal:bytes`): growing live heap means retained memory; the goal shows when the next GC will run.\n- **GC CPU** (`/cpu/classes/gc/total:cpu-seconds` as a rate): how much CPU the collector takes. Tune with `GOGC` and `GOMEMLIMIT`.\n- **Scheduler latency** (`/sched/latencies:seconds`): time goroutines spend runnable before running. A rising tail means CPU saturation or CPU throttling in a container.\n- **GOMAXPROCS** (`/sched/gomaxprocs:threads`): since Go 1.25 the runtime respects container CPU limits on Linux; confirm the value is what you expect.",
  ),
  deepDive: md(
    "### Continuous profiling",
    "A profile taken during an incident shows that moment. **Continuous profiling** periodically samples CPU and heap profiles from every instance and stores them, so you can ask \"what did this service spend CPU on yesterday at 14:00, and how does that compare with last week?\". Open-source options include Grafana Pyroscope and Parca; cloud vendors offer hosted profilers. The overhead of Go's sampling CPU profiler is small enough that this is routine.",
    "The same profiles feed **profile-guided optimization**: a representative CPU profile saved as `default.pgo` in the main package directory lets the compiler optimize hot paths (Go 1.21+).",
    "### Regression detection",
    "Compare like with like: the same endpoint, the same percentile, before and after a deploy, over a long enough window. In code review, `go test -bench` with `-count=10` and `benchstat` catches regressions before they ship; in production, annotate dashboards with deploy markers so a step change in p99 lines up with its cause.",
    "### Saturation signals",
    "- CPU utilization and, in containers, **CPU throttling** (cgroup `nr_throttled`): throttling inflates tail latency even at modest average CPU.\n- Queue lengths: in-flight requests, worker-pool backlog, `sql.DBStats.WaitCount` and `WaitDuration` for connection-pool waits.\n- Memory against the container limit, not just heap size.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
	"slices"
)

// percentile returns the nearest-rank p-th percentile (0 < p <= 100).
func percentile(sorted []float64, p float64) float64 {
	rank := int(math.Ceil(p / 100 * float64(len(sorted))))
	return sorted[max(rank, 1)-1]
}

// bucketQuantile estimates a quantile from cumulative histogram buckets
// the way Prometheus's histogram_quantile does: find the bucket that
// contains the target rank, then interpolate linearly inside it.
func bucketQuantile(q float64, bounds []float64, cumulative []int) float64 {
	total := cumulative[len(cumulative)-1]
	rank := q * float64(total)
	lower, prev := 0.0, 0
	for i, upper := range bounds {
		if float64(cumulative[i]) >= rank {
			inBucket := cumulative[i] - prev
			return lower + (upper-lower)*(rank-float64(prev))/float64(inBucket)
		}
		lower, prev = upper, cumulative[i]
	}
	return bounds[len(bounds)-1]
}

func main() {
	// 20 request latencies in milliseconds: mostly fast, two very slow.
	lat := []float64{12, 15, 11, 14, 18, 13, 16, 12, 22, 19,
		14, 17, 13, 25, 15, 16, 31, 14, 900, 1200}

	sum := 0.0
	for _, v := range lat {
		sum += v
	}
	sorted := slices.Sorted(slices.Values(lat))
	fmt.Printf("mean %.1fms\\n", sum/float64(len(lat)))
	for _, p := range []float64{50, 90, 95, 99} {
		fmt.Printf("p%-2.0f  %.0fms\\n", p, percentile(sorted, p))
	}

	// The same data as a histogram (what a metrics system stores).
	bounds := []float64{10, 25, 50, 100, 250, 500, 1000, 2500}
	cumulative := make([]int, len(bounds))
	for i, b := range bounds {
		for _, v := range lat {
			if v <= b {
				cumulative[i]++
			}
		}
	}
	fmt.Println("buckets (le):", cumulative)
	fmt.Printf("estimated p50 %.1fms, p99 %.1fms\\n",
		bucketQuantile(0.50, bounds, cumulative), bucketQuantile(0.99, bounds, cumulative))
}`,
    expectedOutput: `mean 119.8ms
p50  15ms
p90  31ms
p95  900ms
p99  1200ms
buckets (le): [0 17 18 18 18 18 19 20]
estimated p50 18.8ms, p99 2200.0ms`,
  },
  walkthrough: [
    { lines: [9, 13], text: "Nearest-rank percentile: rank `ceil(p/100 × n)`, 1-based, on sorted data. With 20 samples, p50 is the 10th value and p99 is the 20th." },
    { lines: [34, 42], text: "Eighteen requests take 11–31 ms, two take 900 ms and 1.2 s. The **mean is 119.8 ms**, a latency that no request actually had: too slow to describe the typical request, far too fast to describe the slow ones." },
    { lines: [43, 45], text: "The percentiles tell the real story: p50 15 ms, p90 31 ms, and then a cliff at p95. With only 20 samples, p95 and p99 are single requests; real dashboards need far more samples for a stable tail." },
    { lines: [47, 57], text: "A metrics library stores cumulative bucket counts, `le` meaning \"less than or equal\". 17 requests were ≤ 25 ms, 19 were ≤ 1000 ms, all 20 ≤ 2500 ms." },
    { lines: [15, 30], text: "`bucketQuantile` is a simplified `histogram_quantile`: find the first bucket whose cumulative count reaches `q × total`, then interpolate between its lower and upper bound." },
    { lines: [58, 59], text: "The estimates are 18.8 ms (true 15 ms) and **2200 ms (true 1200 ms)**. The p99 falls in the wide 1000–2500 ms bucket, and linear interpolation guesses within it. Bucket layout, not the math, limits accuracy." },
  ],
  mistakes: [
    {
      title: 'Alerting on average latency',
      wrong: `# alert when mean latency > 300ms
rate(http_request_duration_seconds_sum[5m])
  / rate(http_request_duration_seconds_count[5m]) > 0.3`,
      right: `# alert when p99 > 300ms (from histogram buckets)
histogram_quantile(0.99,
  sum by (le) (rate(http_request_duration_seconds_bucket[5m]))) > 0.3`,
      explanation: "The mean can stay low while 2% of users wait seconds, and one huge outlier can move it while everyone else is fine. Alert on a percentile (or, better, on SLO burn rate, next module). Note the `sum by (le)` before `histogram_quantile`: aggregate buckets first, then estimate.",
    },
    {
      title: 'Averaging percentiles across instances',
      wrong: `fleetP99 := (p99[0] + p99[1] + p99[2]) / 3`,
      right: `// Merge the underlying data (histogram buckets or raw samples),
// then compute the percentile once over the merged data.`,
      explanation: "Percentiles are not additive. If one instance serves 90% of traffic with p99 = 800 ms and two idle ones have p99 = 50 ms, the average says 300 ms while the fleet p99 is close to 800 ms. Histograms exist precisely because their buckets can be summed.",
    },
    {
      title: 'Buckets that do not bracket the SLO',
      wrong: `// default-ish buckets: 5ms ... 10s, none near the 300ms SLO
Buckets: []float64{0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10}`,
      right: `Buckets: []float64{0.025, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.75, 1, 2.5}`,
      explanation: "With bounds 250 ms and 500 ms, \"what fraction of requests met 300 ms?\" can only be interpolated. Put a boundary exactly at each SLO threshold and use finer buckets where decisions are made.",
    },
  ],
  bestPractices: [
    "Track latency as histograms and look at p50, p90, p99 (and p99.9 for high-volume services), never only the mean.",
    "Put histogram bucket boundaries at your SLO thresholds.",
    "Dashboard Go runtime health: goroutines, live heap vs goal, GC CPU, scheduler latency.",
    "Watch saturation (CPU throttling, queue lengths, pool wait time): it predicts tail-latency trouble.",
    "Run continuous profiling and mark deploys on dashboards so regressions are attributable.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Nearest-rank percentiles of 10 samples. What does it print?',
      code: `package main

import (
	"fmt"
	"math"
	"slices"
)

func pct(s []int, p float64) int {
	s = slices.Sorted(slices.Values(s))
	return s[int(math.Ceil(p/100*float64(len(s))))-1]
}

func main() {
	lat := []int{30, 10, 20, 50, 40, 90, 60, 80, 70, 1000}
	fmt.Println(pct(lat, 50), pct(lat, 90), pct(lat, 95))
}`,
      answer: '50 90 1000',
      explanation: "Sorted: 10 20 30 40 50 60 70 80 90 1000. p50: rank ceil(5) = 5 → 50. p90: rank 9 → 90. p95: rank ceil(9.5) = 10 → 1000.",
    },
    {
      kind: 'mcq',
      prompt: 'A page makes 20 independent backend calls in parallel and waits for all of them. Each backend has p99 = 200 ms. Roughly what share of page loads include at least one call slower than 200 ms?',
      options: ['About 1%', 'About 5%', 'About 18%', 'About 50%'],
      answer: 2,
      explanation: "The chance all 20 calls are under their p99 is 0.99^20 ≈ 0.82, so about 18% of pages see at least one tail-latency call. Fan-out turns a backend's p99 into the user's common case.",
    },
    {
      kind: 'mcq',
      prompt: 'Which Go runtime signal most directly indicates a goroutine leak?',
      options: [
        '/sched/gomaxprocs:threads changing',
        '/sched/goroutines:goroutines growing steadily while traffic is flat',
        '/gc/cycles/total:gc-cycles increasing',
        'A large /gc/heap/goal:bytes',
      ],
      answer: 1,
      explanation: "A healthy server's goroutine count tracks in-flight work. Steady growth with flat traffic means goroutines are created and never exit. GC cycles always increase; heap goal size alone says little.",
    },
    {
      kind: 'findbug',
      prompt: 'This PromQL is meant to compute the fleet-wide p99 latency, but returns no data. Which line is wrong?',
      code: `histogram_quantile(
  0.99,
  sum(
    rate(http_request_duration_seconds_bucket[5m])
  )
)`,
      bugLines: [3],
      explanation: "`sum(...)` without `by (le)` adds all buckets together and drops the `le` label, so `histogram_quantile` has no bucket boundaries to work with and returns nothing. Write `sum by (le) (...)`: sum each bucket across instances, keep the buckets separate.",
    },
  ],
  exercises: [
    {
      id: 'l7-perf-monitoring-ex1',
      title: 'A correct percentile function',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Percentile(samples []time.Duration, p float64) time.Duration` using the nearest-rank method for `0 < p <= 100`.",
        "- Return `0` for an empty slice.\n- Clamp the rank to `[1, n]`.\n- **Do not reorder the caller's slice**: the latencies are still being used elsewhere. The test checks this.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// Percentile returns the nearest-rank p-th percentile of samples,
// for 0 < p <= 100. It returns 0 for no samples and must not
// reorder the caller's slice.
func Percentile(samples []time.Duration, p float64) time.Duration {
	// TODO: sort a copy, compute rank = ceil(p/100 * n), clamp it to [1, n],
	// and return the element at rank-1.
	return 0
}

func main() {
	ms := time.Millisecond
	lat := []time.Duration{40 * ms, 10 * ms, 30 * ms, 20 * ms, 500 * ms}
	fmt.Println(Percentile(lat, 50), Percentile(lat, 99), lat[0])
}`,
      solution: `package main

import (
	"fmt"
	"math"
	"slices"
	"time"
)

// Percentile returns the nearest-rank p-th percentile of samples,
// for 0 < p <= 100. It returns 0 for no samples and must not
// reorder the caller's slice.
func Percentile(samples []time.Duration, p float64) time.Duration {
	if len(samples) == 0 {
		return 0
	}
	sorted := slices.Clone(samples)
	slices.Sort(sorted)
	rank := int(math.Ceil(p / 100 * float64(len(sorted))))
	rank = min(max(rank, 1), len(sorted))
	return sorted[rank-1]
}

func main() {
	ms := time.Millisecond
	lat := []time.Duration{40 * ms, 10 * ms, 30 * ms, 20 * ms, 500 * ms}
	fmt.Println(Percentile(lat, 50), Percentile(lat, 99), lat[0])
}`,
      hints: [
        "`slices.Clone` then `slices.Sort` sorts a copy and leaves the input alone.",
        "`rank := int(math.Ceil(p / 100 * float64(n)))`, then `min(max(rank, 1), n)`.",
        "Return `sorted[rank-1]`: ranks are 1-based, indexes are 0-based.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
	"time"
)

func TestPercentile(t *testing.T) {
	ms := time.Millisecond
	var lat []time.Duration
	for i := 100; i >= 1; i-- { // 100ms, 99ms, ..., 1ms (unsorted: descending)
		lat = append(lat, time.Duration(i)*ms)
	}
	orig := slices.Clone(lat)
	cases := []struct {
		p    float64
		want time.Duration
	}{
		{50, 50 * ms}, {90, 90 * ms}, {99, 99 * ms}, {99.9, 100 * ms}, {100, 100 * ms}, {0.5, 1 * ms},
	}
	for _, c := range cases {
		if got := Percentile(lat, c.p); got != c.want {
			t.Errorf("Percentile(1..100ms, %v) = %v, want %v", c.p, got, c.want)
		}
	}
	if !slices.Equal(lat, orig) {
		t.Error("Percentile must not reorder the caller's slice")
	}
	small := []time.Duration{40 * ms, 10 * ms, 30 * ms, 20 * ms, 500 * ms}
	if got := Percentile(small, 50); got != 30*ms {
		t.Errorf("p50 of 5 samples = %v, want 30ms", got)
	}
	if got := Percentile(small, 99); got != 500*ms {
		t.Errorf("p99 of 5 samples = %v, want 500ms", got)
	}
	if got := Percentile(nil, 50); got != 0 {
		t.Errorf("Percentile(nil) = %v, want 0", got)
	}
}` },
      expectedOutputDescription: '`TestPercentile` passes; the program prints `30ms 500ms 40ms`.',
    },
  ],
  summary: [
    'Latency is a distribution: monitor p50/p90/p99, not the mean; fan-out makes backend tails common for users.',
    'Histograms can be summed across instances; quantile estimates are only as accurate as the bucket layout.',
    'Never average percentiles; merge the data and compute once.',
    'runtime/metrics exposes goroutines, heap live/goal, GC CPU and scheduler latency: the core Go health dashboard.',
    'Saturation signals and continuous profiling explain why latency moved and catch regressions early.',
  ],
  furtherReading: [
    { title: 'runtime/metrics package', url: 'https://pkg.go.dev/runtime/metrics', kind: 'package' },
    { title: 'Google SRE book: Monitoring Distributed Systems (the four golden signals)', url: 'https://sre.google/sre-book/monitoring-distributed-systems/', kind: 'book' },
    { title: 'Prometheus: Histograms and summaries', url: 'https://prometheus.io/docs/practices/histograms/', kind: 'official' },
    { title: 'A Guide to the Go Garbage Collector', url: 'https://go.dev/doc/gc-guide', kind: 'official' },
    { title: 'Profile-guided optimization', url: 'https://go.dev/doc/pgo', kind: 'official' },
  ],
  thinking: {
    model:
      'Performance is a shape, not a number. Watch the whole distribution, the tail above all, next to the saturation signals that explain it: when p99 moves, the questions are which resource got fuller (CPU, GC, goroutines, a pool) and what changed.',
    questions: [
      'What does the latency distribution look like: p50, p90, p99, and how wide is the spread?',
      'How many backend calls does one user action make, and so how often do users meet each backend\'s tail?',
      'Do the histogram buckets bracket the SLO threshold tightly?',
      'Which saturation signal moved at the same time: CPU, GC CPU, heap against its goal, goroutines, scheduler latency, pool waits?',
      'What changed: a deploy, the traffic mix, the data size?',
    ],
    approach: [
      'Dashboard the four golden signals plus the Go runtime metrics for every service.',
      'Compute fleet percentiles from merged histograms, never by averaging per-instance percentiles.',
      'When the tail moves, line it up against saturation signals and deploy markers.',
      'Compare CPU and heap profiles from before and after the change (continuous profiling or `pprof -base`).',
      'Add a benchmark or an alert that guards against the regression you found.',
    ],
    rulesOfThumb: [
      'Fan-out makes tails common: with 100 backend calls per page, about 63% of pages include at least one call slower than that backend\'s p99.',
      'Put a bucket boundary at the SLO threshold, so the estimate is exact where it matters.',
      'GC using more than a few percent of CPU, or the heap constantly at its goal, is a hint to look at allocations.',
    ],
    misconceptions: [
      {
        myth: 'The fleet\'s p99 is the average of each instance\'s p99.',
        reality: 'Percentiles do not average. Sum the histogram buckets across instances, then compute the percentile once.',
      },
      {
        myth: 'If the average is fine, users are fine.',
        reality: 'A small slow fraction hides in the mean, and with fan-out most page views include at least one slow call.',
      },
    ],
    models: ['tails-not-averages', 'measure-before-optimizing', 'find-the-bottleneck'],
  },
}
