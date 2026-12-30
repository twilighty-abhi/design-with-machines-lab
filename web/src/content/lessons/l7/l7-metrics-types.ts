import type { Lesson } from '../../../types/content.ts'
import { go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-metrics-types',
  moduleId: 'l7-m13-metrics-observability',
  title: 'Metric types and what to measure',
  minutes: 14,
  glossary: ['sd-red-method', 'sd-use-method', 'sd-cardinality', 'sd-percentile', 'sd-sli'],
  objectives: [
    'Place logs, metrics and traces by cost and by the questions each answers',
    'Choose between counters, gauges and histograms, and know why averages hide problems',
    'Apply the RED method to services and the USE method to resources',
    'Estimate label cardinality and avoid series explosions',
  ],
  skills: ['production', 'performance', 'backend'],
  intro: md(
    "Observability rests on three signals. **Logs** record discrete events in detail. **Traces** follow individual requests across services. **Metrics** are numbers aggregated over time: cheap to store, fast to query, and the right basis for dashboards and alerts. A metric that counts a million requests costs the same as one that counts ten.",
    "The cheapness has a condition: each unique combination of metric name and label values is a separate **time series**. Choose labels with few possible values and metrics stay cheap. Put a user ID in a label and you have millions of series, which is the most common way teams take down their own monitoring. This lesson covers the three core metric types, what to measure with them, and how to keep cardinality in check.",
  ),
  analogy: md(
    "A car dashboard. The odometer is a counter: it only goes up, and you learn speed from how fast it changes. The fuel gauge is a gauge: up and down, read its current value. A histogram is a log of every trip's duration sorted into bins (under 10 minutes, under 30, under an hour), from which you can say \"90% of trips were under 30 minutes\", something the average trip time can't tell you.",
  ),
  internals: md(
    "### The three core types",
    list(
      "**Counter**: monotonically increasing (`http_requests_total`, `errors_total`, `bytes_sent_total`). Resets to 0 when the process restarts; query engines handle the reset when computing a rate. You almost always look at its **rate**, not its raw value.",
      "**Gauge**: a current value that goes up and down (`in_flight_requests`, `queue_depth`, `goroutines`, `memory_bytes`). Never use a gauge for something you'd want a rate of.",
      "**Histogram**: counts observations into buckets plus a total sum and count (`http_request_duration_seconds`). Buckets are aggregatable across instances, so you can compute fleet-wide percentiles (p50, p99) after the fact. Choose bucket bounds around your SLO thresholds.",
    ),
    "Prometheus also has a **summary**, which computes quantiles in the client; those quantiles can't be aggregated across instances, so histograms are usually preferred for services.",
    "### Why not averages",
    "Latency distributions are skewed. If 98 requests take 10 ms and two take 5 s, the mean is about 110 ms, a number no user experienced. The p99 (5 s) shows the problem. Alert on percentiles or on the fraction of requests over a threshold, both of which histograms give you.",
    "### What to measure",
    list(
      "**RED** for every request-driven service: **R**ate (requests/s), **E**rrors (failed requests/s), **D**uration (latency histogram). Three metrics, labelled by route and status class, cover most service dashboards.",
      "**USE** for every resource (CPU, memory, disk, connection pools, queues): **U**tilization (busy fraction), **S**aturation (queued work: run queue, pool waiters), **E**rrors.",
      "The Google SRE book's **four golden signals** (latency, traffic, errors, saturation) combine the two.",
    ),
    "### Cardinality",
    "Series per metric = product of the number of values of each label. `method` (5) × `route` (30) × `status` (10) = 1,500 series, which is fine. Add `user_id` (1,000,000) and it is 1.5 billion. Rules: label values must come from a small, bounded set; use the route **template** (`/users/{id}`), not the path; bucket status codes into classes if needed; put per-request identifiers in logs and traces, never in labels.",
    "### Naming conventions (Prometheus)",
    "Use base units in the name (`_seconds`, `_bytes`), `_total` for counters, snake_case, and a prefix for the subsystem (`myapp_http_requests_total`).",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"fmt"
	"maps"
	"slices"
	"strconv"
)

// Counter: only goes up (resets on restart). Rate it: requests per second.
type CounterVec map[string]float64 // key: rendered label set

func (c CounterVec) Inc(method, code string) {
	c[fmt.Sprintf("method=%q,code=%q", method, code)]++
}

// Gauge: a value that goes up and down.
type Gauge float64

// Histogram: counts observations into cumulative buckets (le = "less or equal").
type Histogram struct {
	Bounds []float64
	counts []uint64 // per bound, cumulative at exposition time
	sum    float64
	n      uint64
}

func (h *Histogram) Observe(v float64) {
	if h.counts == nil {
		h.counts = make([]uint64, len(h.Bounds))
	}
	for i, b := range h.Bounds {
		if v <= b {
			h.counts[i]++
			break
		}
	}
	h.sum += v
	h.n++
}

func (h *Histogram) Write(name string) {
	fmt.Printf("# TYPE %s histogram\n", name)
	var cum uint64
	for i, b := range h.Bounds {
		cum += h.counts[i]
		fmt.Printf("%s_bucket{le=%q} %d\n", name, strconv.FormatFloat(b, 'g', -1, 64), cum)
	}
	fmt.Printf("%s_bucket{le=\"+Inf\"} %d\n%s_sum %g\n%s_count %d\n", name, h.n, name, h.sum, name, h.n)
}

func main() {
	reqs := CounterVec{}
	var inFlight Gauge
	lat := &Histogram{Bounds: []float64{0.05, 0.1, 0.25, 0.5, 1}}

	for _, r := range []struct {
		method, code string
		secs         float64
	}{{"GET", "200", 0.03}, {"GET", "200", 0.07}, {"POST", "201", 0.2}, {"GET", "500", 0.9}, {"GET", "200", 2.5}} {
		inFlight++
		reqs.Inc(r.method, r.code)
		lat.Observe(r.secs)
		inFlight--
	}

	fmt.Println("# TYPE http_requests_total counter")
	for _, k := range slices.Sorted(maps.Keys(reqs)) {
		fmt.Printf("http_requests_total{%s} %g\n", k, reqs[k])
	}
	fmt.Printf("# TYPE http_in_flight_requests gauge\nhttp_in_flight_requests %g\n", inFlight)
	lat.Write("http_request_duration_seconds")
}`,
    expectedOutput: `# TYPE http_requests_total counter
http_requests_total{method="GET",code="200"} 3
http_requests_total{method="GET",code="500"} 1
http_requests_total{method="POST",code="201"} 1
# TYPE http_in_flight_requests gauge
http_in_flight_requests 0
# TYPE http_request_duration_seconds histogram
http_request_duration_seconds_bucket{le="0.05"} 1
http_request_duration_seconds_bucket{le="0.1"} 2
http_request_duration_seconds_bucket{le="0.25"} 3
http_request_duration_seconds_bucket{le="0.5"} 3
http_request_duration_seconds_bucket{le="1"} 4
http_request_duration_seconds_bucket{le="+Inf"} 5
http_request_duration_seconds_sum 3.7
http_request_duration_seconds_count 5`,
  },
  walkthrough: [
    { lines: [10, 15], text: "A counter vector: one counter per label combination. Each distinct key is a separate time series, so the label values must be bounded." },
    { lines: [17, 18], text: "A gauge is just a current value. In-flight requests go up when a request starts and down when it ends." },
    { lines: [20, 40], text: "A histogram stores a count per bucket, plus sum and count. The 2.5 s observation exceeds every bound, so it only appears in `+Inf`." },
    { lines: [42, 50], text: "Exposition uses **cumulative** buckets: `le=\"0.25\"` counts everything ≤ 0.25 s. `_sum / _count` gives the mean; bucket ratios give percentiles and \"fraction under the SLO threshold\"." },
    { lines: [52, 65], text: "Five requests: each increments a counter, observes its latency, and moves the in-flight gauge up and down." },
    { lines: [67, 73], text: "The output is the Prometheus text format that a scraper reads from `/metrics`. Keys are sorted because map order is random." },
  ],
  mistakes: [
    {
      title: 'Unbounded label values',
      wrong: go`requests.WithLabelValues(r.URL.Path, userID).Inc() // "/users/91823", "u-77…"`,
      right: go`requests.WithLabelValues(r.Pattern, statusClass(code)).Inc() // "GET /users/{id}", "2xx"`,
      explanation: "Every distinct path and user creates a new series, held in memory by the client and the monitoring system forever. Use the route pattern (`r.Pattern` is set by `http.ServeMux` since Go 1.23) and small enums.",
    },
    {
      title: 'Using a gauge for a running total',
      wrong: go`var processed = expvar.NewInt("jobs_processed") // reset to 0 by Set on every batch`,
      right: go`// counter: only ever Add, never Set; graph its rate
var processedTotal = expvar.NewInt("jobs_processed_total")`,
      explanation: "If a total is ever set or reset by your code, a rate can't be computed and restarts are indistinguishable from real drops. Totals are counters; current levels are gauges.",
    },
    {
      title: 'Alerting on average latency',
      explanation: "A mean of 80 ms can hide 2% of requests taking 4 s. Alert on p99 from a histogram, or on the ratio of requests slower than the SLO threshold (one bucket's count divided by the total).",
    },
  ],
  bestPractices: [
    "Instrument every service with RED metrics and every resource with USE metrics.",
    "Use histograms for latencies and sizes; choose bucket bounds around your SLOs.",
    "Keep labels bounded: route templates, status classes, small enums.",
    "Name metrics with base units and `_total` for counters.",
    "Put high-cardinality detail (user, request ID) in logs and traces, not labels.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which metric type fits "number of messages waiting in the queue"?',
      options: ['Counter', 'Gauge', 'Histogram', 'Summary'],
      answer: 1,
      explanation: "Queue depth goes up and down; you want its current value. Messages *enqueued* in total would be a counter.",
    },
    {
      kind: 'mcq',
      prompt: 'A metric has labels method (4 values), route (25) and status (8). You add a pod label with 20 pods. How many series, at most?',
      options: ['57', '800', '16,000', '20'],
      answer: 2,
      explanation: "4 × 25 × 8 × 20 = 16,000. Cardinality multiplies, which is why one unbounded label can explode a metric.",
    },
    {
      kind: 'mcq',
      prompt: 'Why are histograms preferred over client-side summaries for request latency in a fleet?',
      options: [
        'Histograms are exact; summaries are approximate',
        'Histogram buckets can be summed across instances to compute fleet-wide percentiles',
        'Summaries cannot record durations',
        'Histograms use less memory in every case',
      ],
      answer: 1,
      explanation: "You can't average p99s from 50 instances meaningfully, but you can add their bucket counts and compute a percentile of the combined distribution.",
    },
    {
      kind: 'findbug',
      prompt: 'This middleware will eventually exhaust the metrics backend. Click the line responsible.',
      code: go`func metrics(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, code: 200}
		next.ServeHTTP(sw, r)
		duration.WithLabelValues(r.Method, r.URL.String()).Observe(time.Since(start).Seconds())
		requests.WithLabelValues(r.Method, strconv.Itoa(sw.code)).Inc()
	})
}`,
      bugLines: [6],
      explanation: "`r.URL.String()` includes IDs and query strings, so every request can create a new series. Use the route pattern (`r.Pattern`) instead.",
    },
  ],
  exercises: [
    {
      id: 'l7-metrics-types-ex1',
      title: 'An expvar-compatible histogram',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "The standard library's `expvar` package publishes variables as JSON at `/debug/vars`; anything with a `String() string` method that returns valid JSON is an `expvar.Var`. Complete `Histogram` so it can be published there:",
        list(
          "`Observe(v)` adds `v` to the first bucket whose bound is `>= v`, or to the final `+Inf` bucket; it also updates `sum` and `count`. It must be safe for concurrent use.",
          "`String()` returns **cumulative** buckets in this exact form: `{\"buckets\":[{\"le\":\"0.1\",\"count\":2},...,{\"le\":\"+Inf\",\"count\":6}],\"count\":6,\"sum\":3.6625}`. Format bounds and the sum with `strconv.FormatFloat(x, 'g', -1, 64)`.",
        ),
      ),
      starter: go`package main

import (
	"expvar"
	"fmt"
	"sync"
)

// Histogram counts observations into buckets and renders itself as JSON,
// so it satisfies expvar.Var and can be published at /debug/vars.
type Histogram struct {
	mu     sync.Mutex
	bounds []float64 // upper bounds, ascending
	counts []uint64  // counts[i] = observations in bucket i (not cumulative); last = +Inf
	sum    float64
	count  uint64
}

func NewHistogram(bounds ...float64) *Histogram {
	return &Histogram{bounds: bounds, counts: make([]uint64, len(bounds)+1)}
}

// Observe records v in the first bucket whose bound is >= v (or +Inf).
func (h *Histogram) Observe(v float64) {
	// TODO: find the bucket, update counts, sum and count under the mutex.
}

// String renders cumulative buckets, e.g.
// {"buckets":[{"le":"0.1","count":1},{"le":"+Inf","count":2}],"count":2,"sum":0.55}
func (h *Histogram) String() string {
	// TODO: render cumulative buckets as JSON.
	return "{}"
}

var _ expvar.Var = (*Histogram)(nil)

func main() {
	h := NewHistogram(0.1, 0.5)
	for _, v := range []float64{0.05, 0.25, 0.25, 3} {
		h.Observe(v)
	}
	fmt.Println(h)
}`,
      solution: go`package main

import (
	"expvar"
	"fmt"
	"strconv"
	"strings"
	"sync"
)

// Histogram counts observations into buckets and renders itself as JSON,
// so it satisfies expvar.Var and can be published at /debug/vars.
type Histogram struct {
	mu     sync.Mutex
	bounds []float64 // upper bounds, ascending
	counts []uint64  // counts[i] = observations in bucket i (not cumulative); last = +Inf
	sum    float64
	count  uint64
}

func NewHistogram(bounds ...float64) *Histogram {
	return &Histogram{bounds: bounds, counts: make([]uint64, len(bounds)+1)}
}

// Observe records v in the first bucket whose bound is >= v (or +Inf).
func (h *Histogram) Observe(v float64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	i := 0
	for i < len(h.bounds) && v > h.bounds[i] {
		i++
	}
	h.counts[i]++
	h.sum += v
	h.count++
}

// String renders cumulative buckets, e.g.
// {"buckets":[{"le":"0.1","count":1},{"le":"+Inf","count":2}],"count":2,"sum":0.55}
func (h *Histogram) String() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	var b strings.Builder
	b.WriteString(${'`'}{"buckets":[${'`'})
	var cum uint64
	for i, c := range h.counts {
		cum += c
		le := "+Inf"
		if i < len(h.bounds) {
			le = strconv.FormatFloat(h.bounds[i], 'g', -1, 64)
		}
		if i > 0 {
			b.WriteByte(',')
		}
		fmt.Fprintf(&b, ${'`'}{"le":%q,"count":%d}${'`'}, le, cum)
	}
	fmt.Fprintf(&b, ${'`'}],"count":%d,"sum":%s}${'`'}, h.count, strconv.FormatFloat(h.sum, 'g', -1, 64))
	return b.String()
}

var _ expvar.Var = (*Histogram)(nil)

func main() {
	h := NewHistogram(0.1, 0.5)
	for _, v := range []float64{0.05, 0.25, 0.25, 3} {
		h.Observe(v)
	}
	fmt.Println(h)
}`,
      hints: [
        "Store per-bucket (non-cumulative) counts with one extra slot for `+Inf`; accumulate while rendering.",
        "Find the bucket with a loop: advance `i` while `i < len(bounds) && v > bounds[i]`.",
        "Lock the mutex in both `Observe` and `String`; build the JSON with a `strings.Builder` and `fmt.Fprintf`.",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"encoding/json"
	"expvar"
	"sync"
	"testing"
)

func TestHistogramJSON(t *testing.T) {
	h := NewHistogram(0.1, 0.5, 1)
	var _ expvar.Var = h
	if got, want := h.String(), "{\"buckets\":[{\"le\":\"0.1\",\"count\":0},{\"le\":\"0.5\",\"count\":0},{\"le\":\"1\",\"count\":0},{\"le\":\"+Inf\",\"count\":0}],\"count\":0,\"sum\":0}"; got != want {
		t.Fatalf("empty histogram:\n got %s\nwant %s", got, want)
	}
	for _, v := range []float64{0.0625, 0.1, 0.25, 0.5, 0.75, 2} {
		h.Observe(v)
	}
	want := "{\"buckets\":[{\"le\":\"0.1\",\"count\":2},{\"le\":\"0.5\",\"count\":4},{\"le\":\"1\",\"count\":5},{\"le\":\"+Inf\",\"count\":6}],\"count\":6,\"sum\":3.6625}"
	got := h.String()
	if got != want {
		t.Fatalf("String():\n got %s\nwant %s\n(buckets are cumulative, and a value equal to a bound belongs to that bucket)", got, want)
	}
	if !json.Valid([]byte(got)) {
		t.Fatalf("String() is not valid JSON: %s", got)
	}
}

func TestHistogramConcurrent(t *testing.T) {
	h := NewHistogram(1)
	var wg sync.WaitGroup
	for range 50 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range 100 {
				h.Observe(0.5)
				_ = h.String()
			}
		}()
	}
	wg.Wait()
	var v struct {
		Count uint64 ${'`'}json:"count"${'`'}
	}
	if err := json.Unmarshal([]byte(h.String()), &v); err != nil || v.Count != 5000 {
		t.Fatalf("count = %d (err %v), want 5000: Observe must be safe for concurrent use", v.Count, err)
	}
}` },
      expectedOutputDescription: '`TestHistogramJSON` and `TestHistogramConcurrent` pass.',
    },
  ],
  summary: [
    'Metrics are cheap aggregates; logs and traces carry per-event detail.',
    'Counters only go up (graph the rate), gauges go up and down, histograms capture distributions.',
    'Use percentiles from histograms, not averages, for latency.',
    'RED for services, USE for resources.',
    'Every label value combination is a series: keep labels bounded.',
  ],
  furtherReading: [
    { title: 'Prometheus: Metric types', url: 'https://prometheus.io/docs/concepts/metric_types/', kind: 'official' },
    { title: 'Prometheus: Metric and label naming', url: 'https://prometheus.io/docs/practices/naming/', kind: 'official' },
    { title: 'Prometheus: Histograms and summaries', url: 'https://prometheus.io/docs/practices/histograms/', kind: 'official' },
    { title: 'Google SRE book: Monitoring Distributed Systems (four golden signals)', url: 'https://sre.google/sre-book/monitoring-distributed-systems/', kind: 'book' },
    { title: 'Brendan Gregg: The USE Method', url: 'https://www.brendangregg.com/usemethod.html', kind: 'blog' },
  ],
  thinking: {
    model:
      'A metric is a question you have decided to ask every few seconds, forever. Each distinct label value creates another copy of that question, so the cost is not how many events happen but how many label combinations you ask about.',
    questions: [
      'What decision or alert will this metric drive?',
      'Is the thing a count of events, a current level, or a distribution?',
      'How many distinct values can each label take, and what is the product across all labels?',
      'For a service: rate, errors, duration (RED)? For a resource: utilisation, saturation, errors (USE)?',
      'Will the alert need a percentile, and do the histogram buckets bracket its threshold?',
    ],
    approach: [
      'Write the dashboard question first, for example "are more than 1% of checkouts slower than 300 ms?".',
      'Pick the type: counter for events, gauge for levels, histogram for latencies and sizes.',
      'Choose labels from small fixed sets (route pattern, method, status class) and multiply them out.',
      'Name the metric with its unit and the conventional suffix (`_seconds`, `_bytes`, `_total`).',
      'Push anything per-user or per-request into logs or traces instead.',
    ],
    rulesOfThumb: [
      'If a label value comes from user input, an ID or a raw URL, it does not belong in a label.',
      'Graph counters as rates; their raw value only means "since this process started".',
      'Use a histogram for anything you will want a percentile of; percentiles cannot be recovered from averages.',
      'Keep each metric to hundreds of series, not millions; a few thousand is fine when it is deliberate.',
    ],
    misconceptions: [
      {
        myth: 'A metric that sees more traffic costs more.',
        reality: 'Cost scales with the number of series (unique label combinations), not with the number of events counted.',
      },
      {
        myth: 'Average latency is a fine summary if traffic is steady.',
        reality: 'The mean blends the fast majority with the slow tail; p99 can double while the average barely moves.',
      },
    ],
    models: ['tails-not-averages', 'estimate-first'],
  },
}
