import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7d.ts'

export const lesson: Lesson = {
  id: 'l7-load-generator',
  moduleId: 'l7-m26-load-testing',
  title: 'A load generator in Go',
  minutes: 14,
  glossary: ['sd-coordinated-omission', 'worker-pool', 'semaphore', 'monotonic-clock', 'sd-percentile'],
  objectives: [
    'Schedule requests at a constant rate (open model) with an intended start time per request',
    'Bound in-flight requests with a semaphore channel without introducing coordinated omission',
    'Record latencies into a fixed-bucket histogram and estimate quantiles from it',
    'Know what a homemade generator lacks compared with vegeta or k6',
  ],
  skills: ['performance', 'concurrency', 'production'],
  intro: md(
    "Off-the-shelf tools (vegeta, k6, wrk2) cover most load testing, but writing a small generator is the best way to understand what they do, and sometimes you need one: to drive a gRPC or custom TCP protocol, to replay production traffic with its real timing, or to embed a load test in `go test`.",
    "Go is a natural fit. A goroutine per in-flight request is cheap, `time.Sleep(time.Until(t))` gives you a scheduler, a buffered channel is a semaphore, and `sync.WaitGroup.Go` (Go 1.25+) starts and tracks workers in one call. The design decisions that matter are the ones from the previous lesson: an **open model** and latency measured from the **intended start time**.",
  ),
  analogy: md(
    "A metronome, not a queue of runners. The generator ticks at a fixed tempo and starts a request on each tick, whether or not the previous one finished. A stopwatch for each request starts on its tick, not when a runner happened to be free to carry it.",
  ),
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'worker-pool', workers: 8 } },
    caption: md(
      "Conceptual simulation of a worker pool. In the generator the \"jobs\" are scheduled ticks and the pool size is the in-flight limit. When every worker is busy, new ticks wait, and in a correct generator that waiting time is **included** in the recorded latency, because a real user arriving on that tick would have waited too.",
    ),
  },
  internals: md(
    "### Scheduling",
    "Compute request `i`'s intended time as `start + i × interval` rather than sleeping `interval` after each send. Sleeping a fixed interval accumulates drift (every iteration's own overhead is added), while an absolute schedule self-corrects: if the loop falls behind, `time.Until(intended)` is negative, `time.Sleep` returns immediately, and the generator catches up.",
    "`time.Ticker` is another option, but by design it **drops ticks** when the receiver falls behind (the `time.NewTicker` docs: it \"adjusts the intervals or drops ticks to make up for slow receivers\"). For a load generator, silently dropping ticks means silently lowering the rate, which is coordinated omission again.",
    "### Bounding concurrency",
    "An unbounded generator facing a stalled server would start goroutines without limit and could exhaust the generator's memory or file descriptors. A buffered channel of capacity `workers` is a counting semaphore: send to acquire, receive to release. When it is full, the scheduling loop waits, and because each request's latency is measured from its intended time, the wait is recorded instead of hidden. Real tools size the pool generously (k6's `preAllocatedVUs`, vegeta's `-max-workers`) and report when they could not keep the rate.",
    "### Measuring",
    "Use the monotonic clock: `time.Now()` includes a monotonic reading, and `time.Since` / `Sub` use it, so wall-clock adjustments (NTP) can't produce negative or inflated latencies. Store latencies in a histogram with fixed buckets (constant memory regardless of request count) or keep raw samples for short runs. HdrHistogram-style histograms keep precision across many orders of magnitude with bounded memory.",
    "### Generating real HTTP load",
    "Against a real server, `do` would use an `http.Client` with an explicit `Timeout` and a `Transport` tuned for load: `MaxIdleConnsPerHost` raised from its default of 2 so connections are reused rather than re-dialed, and every response body read to EOF and closed so the connection returns to the pool:",
    fence(`client := &http.Client{
	Timeout: 5 * time.Second,
	Transport: &http.Transport{
		MaxIdleConns:        1000,
		MaxIdleConnsPerHost: 1000, // default is 2: would force new TCP connections
	},
}
do := func(ctx context.Context) int {
	req, _ := http.NewRequestWithContext(ctx, "GET", target, nil)
	resp, err := client.Do(req)
	if err != nil {
		return 0 // count as an error: timeouts and refused connections matter
	}
	io.Copy(io.Discard, resp.Body) // drain so the connection can be reused
	resp.Body.Close()
	return resp.StatusCode
}`),
  ),
  deepDive: md(
    "### What real tools add",
    "- Distributed generation: one machine cannot always produce enough load, and its own CPU becomes the bottleneck.\n- Ramps and stages, think time, data parameterization, and realistic request mixes.\n- Accurate reporting of whether the target rate was achieved, and of errors by kind (timeouts, connection refused, status codes).\n- Exportable results and comparison between runs.",
    "### Load tests in `go test`",
    "A small generator plus `httptest.NewServer` makes a useful regression test for concurrency bugs and pool sizing (run with `-race` where cgo is available). Keep such tests short and their assertions loose (\"no errors, p99 below 10× the median\") so they don't flake on busy CI machines; real capacity numbers come from dedicated environments.",
    "### Closed-loop when you need it",
    "For closed-model tests (N clients, each with one request in flight), start N goroutines that loop `send → wait → think`. The same histogram code applies; just remember the result describes N concurrent clients, not an arrival rate.",
  ),
  example: {
    runnable: true,
    nondeterministic: true,
    code: `package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"time"
)

type result struct {
	latency time.Duration // measured from the intended start time
	status  int
}

// attack sends n requests at a constant rate (open model). Each request
// is scheduled at start + i*interval; latency is measured from that
// intended time, so waiting for a free worker counts as latency.
func attack(ctx context.Context, rate, n, workers int, do func(context.Context) int) []result {
	interval := time.Second / time.Duration(rate)
	results := make([]result, n)
	sem := make(chan struct{}, workers) // caps in-flight requests
	var wg sync.WaitGroup
	start := time.Now()
	for i := range n {
		intended := start.Add(time.Duration(i) * interval)
		time.Sleep(time.Until(intended)) // returns at once if we are behind
		select {
		case sem <- struct{}{}:
		case <-ctx.Done():
			wg.Wait()
			return results[:i]
		}
		wg.Go(func() {
			defer func() { <-sem }()
			status := do(ctx)
			results[i] = result{latency: time.Since(intended), status: status}
		})
	}
	wg.Wait()
	return results
}

func main() {
	// The system under test: an in-process handler, so no network is needed.
	var hits atomic.Int64
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := hits.Add(1)
		if n%10 == 0 {
			time.Sleep(30 * time.Millisecond) // every 10th request is slow
		} else {
			time.Sleep(time.Millisecond)
		}
		if n%25 == 0 {
			http.Error(w, "overloaded", http.StatusServiceUnavailable)
		}
	})
	do := func(ctx context.Context) int {
		req := httptest.NewRequestWithContext(ctx, "GET", "/orders/42", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec.Code
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	t0 := time.Now()
	res := attack(ctx, 200, 100, 8, do)
	elapsed := time.Since(t0)

	bounds := []time.Duration{5 * time.Millisecond, 50 * time.Millisecond}
	counts := make([]int, len(bounds)+1) // last bucket: above the highest bound
	codes := map[int]int{}
	for _, r := range res {
		codes[r.status]++
		b := len(bounds)
		for j, ub := range bounds {
			if r.latency <= ub {
				b = j
				break
			}
		}
		counts[b]++
	}
	fmt.Printf("requests=%d 200=%d 503=%d\\n", len(res), codes[200], codes[503])
	fmt.Printf("achieved rate: %.0f/s\\n", float64(len(res))/elapsed.Seconds())
	fmt.Printf("latency <=5ms: %d, <=50ms: %d, >50ms: %d\\n", counts[0], counts[1], counts[2])
}`,
  },
  walkthrough: [
    { lines: [21, 26], text: "`attack` takes a rate, a request count, an in-flight limit and a `do` function, so the same scheduler can drive HTTP, gRPC or anything else. At 200 req/s the interval is 5 ms." },
    { lines: [27, 29], text: "Each request has an **intended** time on an absolute schedule. `time.Sleep(time.Until(intended))` waits until then, or returns immediately if the loop is behind." },
    { lines: [30, 35], text: "Acquire a slot in the semaphore. If all 8 are busy, the loop blocks here, and that delay will be part of the latency. Context cancellation stops the attack cleanly." },
    { lines: [36, 40], text: "`wg.Go` (Go 1.25+) runs the request in a new goroutine and tracks it. Each goroutine writes only its own `results[i]`, and `wg.Wait` makes the writes visible to the caller, so no mutex is needed. Latency is `time.Since(intended)`." },
    { lines: [47, 65], text: "The target is an in-process handler called through `httptest.NewRecorder`, so the example runs without a network. Every 10th request takes 30 ms instead of 1 ms; every 25th returns 503." },
    { lines: [67, 90], text: "Bucket and report. Status counts are deterministic (`requests=100 200=96 503=4`); the achieved rate (about 190/s, because the last request starts at 495 ms) and the exact bucket split depend on timing, so this example is marked nondeterministic. A typical run prints `latency <=5ms: 85, <=50ms: 15, >50ms: 0`." },
  ],
  mistakes: [
    {
      title: 'Sleeping a fixed interval after each request',
      wrong: `for i := range n {
	go send(i)
	time.Sleep(interval) // drift: loop overhead adds up every iteration
}`,
      right: `start := time.Now()
for i := range n {
	intended := start.Add(time.Duration(i) * interval)
	time.Sleep(time.Until(intended)) // absolute schedule, self-correcting
	go send(i, intended)
}`,
      explanation: "Relative sleeps add each iteration's overhead (and the scheduler's wake-up delay) to the schedule, so the real rate is lower than requested and gets worse under load, exactly when it matters. An absolute schedule catches up after delays.",
    },
    {
      title: 'Sending synchronously from one loop',
      wrong: `for i := range n {
	start := time.Now()
	do(ctx)                      // waits for the response
	record(time.Since(start))
	time.Sleep(interval)
}`,
      right: `// send each request in its own goroutine (bounded by a semaphore)
// and measure from the intended start time, as in attack()`,
      explanation: "This is a closed model with one user: if a response takes 1 s, no requests are sent for that second, and the slow period is represented by a single sample (coordinated omission). The achieved rate collapses without any warning.",
    },
    {
      title: 'Not draining response bodies',
      wrong: `resp, err := client.Do(req)
if err != nil { return 0 }
resp.Body.Close() // body not read`,
      right: `resp, err := client.Do(req)
if err != nil { return 0 }
io.Copy(io.Discard, resp.Body)
resp.Body.Close()`,
      explanation: "If the body isn't read to EOF, the transport may not reuse the connection, so the generator opens a new TCP (and TLS) connection per request. You end up load testing connection setup, and may run out of ephemeral ports.",
    },
  ],
  bestPractices: [
    "Schedule on absolute intended times and measure latency from them.",
    "Bound in-flight requests with a semaphore, size it generously, and report when the target rate was not achieved.",
    "Count errors (timeouts, connection failures, 5xx) separately from latency; a fast error is not a success.",
    "Reuse connections: raise `MaxIdleConnsPerHost`, set a client timeout, and drain bodies.",
    "For serious capacity tests, use a proven tool (vegeta, k6) and keep homemade generators for custom protocols and tests.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why does the generator measure `time.Since(intended)` rather than `time.Since(sentAt)`?',
      options: [
        'It is cheaper to compute',
        'So that time a request spent waiting for a free worker or a lagging loop is counted, avoiding coordinated omission',
        'Because time.Since only works with scheduled times',
        'To make latencies smaller',
      ],
      answer: 1,
      explanation: "A real user arriving at the intended time would have experienced that waiting. Measuring from the actual send hides exactly the delays caused by a struggling server.",
    },
    {
      kind: 'predict',
      prompt: 'An absolute schedule: what does this print?',
      code: `package main

import (
	"fmt"
	"time"
)

func main() {
	rate := 250 // requests per second
	interval := time.Second / time.Duration(rate)
	start := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	for _, i := range []int{0, 1, 10, 249} {
		fmt.Println(i, start.Add(time.Duration(i)*interval).Format("05.000"))
	}
}`,
      answer: '0 00.000\n1 00.004\n10 00.040\n249 00.996',
      explanation: "At 250 req/s the interval is 4 ms. Request i is scheduled at i × 4 ms after start: 0, 4, 40 and 996 ms. The format `05.000` prints seconds and milliseconds.",
    },
    {
      kind: 'findbug',
      prompt: 'This generator should hold 500 req/s but reports far lower latencies than users see when the server stalls. Which line causes it?',
      code: `func run(n int, interval time.Duration, do func()) []time.Duration {
	var lat []time.Duration
	start := time.Now()
	for i := range n {
		time.Sleep(time.Until(start.Add(time.Duration(i) * interval)))
		t := time.Now()
		do()
		lat = append(lat, time.Since(t))
	}
	return lat
}`,
      bugLines: [7],
      explanation: "`do()` is called synchronously, so the loop cannot send the next request until the current one returns: a closed model with a single user. During a stall it sends nothing, and line 6 starts the clock at the actual send. Send in goroutines and measure from the intended time.",
    },
  ],
  exercises: [
    {
      id: 'l7-load-generator-ex1',
      title: 'A fixed-bucket latency histogram',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Observe` and `Quantile` for the `Histogram` type.",
        "- `Observe(d)` adds `d` to the first bucket whose bound is `>= d` (so a 10 ms value goes in the `<= 10ms` bucket), or to the overflow bucket at the end if `d` exceeds every bound. It also updates `Total` and `Max`.\n- `Quantile(q)` returns the **upper bound** of the bucket containing the observation at rank `ceil(q × Total)` (a conservative estimate), or `Max` if that observation is in the overflow bucket, and `0` if the histogram is empty.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// Histogram counts latencies into fixed buckets. Bucket i counts values
// <= Bounds[i] (and > Bounds[i-1]); the extra last bucket counts values
// above the highest bound. Bounds must be sorted ascending.
type Histogram struct {
	Bounds []time.Duration
	Counts []int
	Total  int
	Max    time.Duration
}

func NewHistogram(bounds ...time.Duration) *Histogram {
	return &Histogram{Bounds: bounds, Counts: make([]int, len(bounds)+1)}
}

// Observe records one latency.
func (h *Histogram) Observe(d time.Duration) {
	// TODO: find the bucket, then update Counts, Total and Max.
}

// Quantile returns a conservative estimate of the q-quantile (0 < q <= 1):
// the upper bound of the bucket holding the observation at rank
// ceil(q*Total), or Max if that observation is in the overflow bucket.
// It returns 0 for an empty histogram.
func (h *Histogram) Quantile(q float64) time.Duration {
	// TODO: walk the buckets accumulating counts until you reach rank ceil(q*Total).
	return 0
}

func main() {
	ms := time.Millisecond
	h := NewHistogram(10*ms, 50*ms, 100*ms)
	for _, d := range []time.Duration{3 * ms, 8 * ms, 10 * ms, 12 * ms, 70 * ms, 400 * ms} {
		h.Observe(d)
	}
	fmt.Println(h.Counts, h.Quantile(0.5), h.Quantile(0.99))
}`,
      solution: `package main

import (
	"fmt"
	"math"
	"time"
)

// Histogram counts latencies into fixed buckets. Bucket i counts values
// <= Bounds[i] (and > Bounds[i-1]); the extra last bucket counts values
// above the highest bound. Bounds must be sorted ascending.
type Histogram struct {
	Bounds []time.Duration
	Counts []int
	Total  int
	Max    time.Duration
}

func NewHistogram(bounds ...time.Duration) *Histogram {
	return &Histogram{Bounds: bounds, Counts: make([]int, len(bounds)+1)}
}

// Observe records one latency.
func (h *Histogram) Observe(d time.Duration) {
	i := len(h.Bounds)
	for j, ub := range h.Bounds {
		if d <= ub {
			i = j
			break
		}
	}
	h.Counts[i]++
	h.Total++
	h.Max = max(h.Max, d)
}

// Quantile returns a conservative estimate of the q-quantile (0 < q <= 1):
// the upper bound of the bucket holding the observation at rank
// ceil(q*Total), or Max if that observation is in the overflow bucket.
// It returns 0 for an empty histogram.
func (h *Histogram) Quantile(q float64) time.Duration {
	if h.Total == 0 {
		return 0
	}
	rank := max(int(math.Ceil(q*float64(h.Total))), 1)
	seen := 0
	for i, c := range h.Counts {
		seen += c
		if seen >= rank {
			if i == len(h.Bounds) {
				return h.Max
			}
			return h.Bounds[i]
		}
	}
	return h.Max
}

func main() {
	ms := time.Millisecond
	h := NewHistogram(10*ms, 50*ms, 100*ms)
	for _, d := range []time.Duration{3 * ms, 8 * ms, 10 * ms, 12 * ms, 70 * ms, 400 * ms} {
		h.Observe(d)
	}
	fmt.Println(h.Counts, h.Quantile(0.5), h.Quantile(0.99))
}`,
      hints: [
        "In `Observe`, start with `i := len(h.Bounds)` (overflow) and overwrite it with the first `j` where `d <= h.Bounds[j]`.",
        "In `Quantile`, compute `rank := max(int(math.Ceil(q*float64(h.Total))), 1)` and accumulate `Counts` until the running sum reaches it.",
        "If the bucket you stop in is the overflow bucket (`i == len(h.Bounds)`), return `h.Max`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
	"time"
)

func TestHistogram(t *testing.T) {
	ms := time.Millisecond
	h := NewHistogram(10*ms, 50*ms, 100*ms)
	if got := h.Quantile(0.5); got != 0 {
		t.Fatalf("empty histogram: Quantile = %v, want 0", got)
	}
	for _, d := range []time.Duration{3 * ms, 8 * ms, 10 * ms, 12 * ms, 70 * ms, 400 * ms} {
		h.Observe(d)
	}
	if want := []int{3, 1, 1, 1}; !slices.Equal(h.Counts, want) {
		t.Fatalf("Counts = %v, want %v (10ms belongs in the <=10ms bucket)", h.Counts, want)
	}
	if h.Total != 6 || h.Max != 400*ms {
		t.Fatalf("Total, Max = %d, %v; want 6, 400ms", h.Total, h.Max)
	}
	cases := []struct {
		q    float64
		want time.Duration
	}{
		{0.5, 10 * ms},   // rank 3 -> first bucket
		{0.6, 50 * ms},   // rank 4 -> second bucket
		{0.8, 100 * ms},  // rank 5 -> third bucket
		{0.99, 400 * ms}, // rank 6 -> overflow -> Max
		{0.01, 10 * ms},  // rank 1
	}
	for _, c := range cases {
		if got := h.Quantile(c.q); got != c.want {
			t.Errorf("Quantile(%v) = %v, want %v", c.q, got, c.want)
		}
	}
}` },
      expectedOutputDescription: '`TestHistogram` passes; the program prints `[3 1 1 1] 10ms 400ms`.',
    },
  ],
  summary: [
    'Schedule each request at start + i × interval and sleep until then; the schedule self-corrects after delays.',
    'Send each request in its own goroutine, bounded by a buffered-channel semaphore.',
    'Measure latency from the intended start time so waiting is recorded, not omitted.',
    'Fixed-bucket histograms give constant memory and conservative quantile estimates.',
    'Against real servers, reuse connections, set timeouts, drain bodies and count errors separately.',
  ],
  furtherReading: [
    { title: 'sync.WaitGroup.Go', url: 'https://pkg.go.dev/sync#WaitGroup.Go', kind: 'package' },
    { title: 'time package: monotonic clocks', url: 'https://pkg.go.dev/time#hdr-Monotonic_Clocks', kind: 'package' },
    { title: 'net/http/httptest', url: 'https://pkg.go.dev/net/http/httptest', kind: 'package' },
    { title: 'Vegeta source (a production Go load generator)', url: 'https://github.com/tsenart/vegeta', kind: 'repo' },
  ],
  thinking: {
    model:
      'A correct generator is a timetable, not a loop: request i is due at start + i × interval no matter what happened to request i−1. Each request runs in its own goroutine and is timed from when it was due, so a slow server shows up as latency rather than as fewer requests.',
    questions: [
      'Is each send scheduled from a fixed timetable, or from when the previous one finished?',
      'Where does the timer start: at the intended time or at the actual send?',
      'What limits in-flight requests, and what happens to the timing when that limit is reached?',
      'Is the histogram fixed-size, with buckets covering the range I care about?',
      'Does the client reuse connections, drain bodies and count errors separately?',
    ],
    approach: [
      'Compute each request\'s intended start time from the rate and its index.',
      'Sleep until that time, then launch the request in a goroutine guarded by a semaphore.',
      'Record latency as completion time minus intended start time.',
      'Put the latencies into fixed buckets and estimate quantiles from them.',
      'Check the generator against a test server with a known delay before trusting its numbers.',
    ],
    rulesOfThumb: [
      'Never sleep a fixed interval after each request; that turns an open model into a closed one.',
      'Time spent waiting for a semaphore slot is latency, not idle time; it must be in the measurement.',
      'Tune the `http.Transport` (`MaxIdleConnsPerHost`) or you end up measuring connection setup.',
      'Use vegeta or k6 for real tests; write your own for unusual protocols, replay, or to learn.',
    ],
    misconceptions: [
      {
        myth: 'N goroutines that each loop as fast as they can produce a fixed rate.',
        reality: 'That is a closed model: the rate falls as the server slows. A fixed rate needs a schedule that does not depend on responses.',
      },
      {
        myth: 'Timing from just before `client.Do` is accurate.',
        reality: 'It misses the time spent waiting for the schedule slot or the semaphore, which is exactly the coordinated-omission error.',
      },
    ],
    models: ['run-it-in-your-head', 'everything-is-a-queue', 'predict-then-check'],
  },
}
