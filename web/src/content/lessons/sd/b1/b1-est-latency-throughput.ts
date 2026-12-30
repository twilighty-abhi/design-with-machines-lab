import type { Lesson } from '../../../../types/content.ts'

export const lesson: Lesson = {
	id: 'b1-est-latency-throughput',
	moduleId: 'b1-m4-estimation',
	title: 'Latency, throughput and percentiles',
	minutes: 14,
	glossary: ['sd-latency', 'sd-throughput', 'sd-percentile', 'sd-littles-law', 'sd-coordinated-omission'],
	objectives: [
		'Distinguish latency, throughput, bandwidth and utilization',
		'Compute and interpret percentiles (p50, p95, p99) and explain why averages mislead',
		'Apply Little\'s law to relate concurrency, throughput and latency',
		'Explain why latency explodes near saturation and how fan-out amplifies tail latency',
	],
	skills: ['performance', 'system-design'],
	intro: `**Latency** is how long one request takes. **Throughput** is how many requests complete per second. They are related but not the same: a highway can move thousands of cars per hour (throughput) while each car still takes 30 minutes (latency).

Latency is a **distribution**, not a number. Most requests are fast; some are slow because of a GC pause, a cache miss, a lost packet, a lock, or a queue. The **average** hides this: one 950 ms request among nineteen 12 ms ones makes the mean about 59 ms — a value no request actually had. **Percentiles** describe the distribution: p50 (median) is the typical experience, p99 is what one request in a hundred is at least as slow as. Users and SLOs care about the tail, because heavy users hit it constantly and pages that make many calls almost always hit it somewhere.

**Little's law** ties it together: average concurrency = throughput × latency. It tells you how many connections, goroutines or workers a system holds, and the maximum throughput a fixed concurrency limit allows.`,
	analogy: `A **supermarket checkout**. Latency is how long you personally spend from joining the queue to walking out. Throughput is customers per hour leaving the store. The average wait might be 3 minutes, but the person stuck behind a price check waits 15 — that's your p99. Little's law: if 60 customers per hour leave and each spends 5 minutes at the checkout area, on average 5 people are standing there. And when the cashiers are busy 95% of the time, queues grow dramatically even though "there is still 5% spare capacity".`,
	visual: {
		spec: { kind: 'scale', props: { scenario: 'single-server' } },
		caption: `A **simulation** of one server with a fixed service time. Raise the arrival rate and watch utilization, queue length, throughput and latency percentiles. Throughput grows linearly until the server saturates; latency stays flat at first, then the tail shoots up as utilization approaches 100%. Assumptions (arrival pattern, service times) are listed in the simulator.`,
	},
	internals: `### Definitions
- **Latency** (response time): time from sending a request to receiving the full response. Measure it where the user is (client side) as well as in the server.
- **Throughput**: completed requests (or bytes) per unit time. **Bandwidth** is the capacity of a link; throughput is what you actually achieve.
- **Utilization**: fraction of time a resource is busy. **Saturation**: work is queuing because the resource is fully used.

### Percentiles
Sort the samples; the p-th percentile is the value below which p% of samples fall. The **nearest-rank** method takes the value at rank ⌈p/100 × n⌉ (1-based). Consequences:
- You need enough samples: with 20 samples, p99 *is* the maximum.
- Percentiles **cannot be averaged**: the mean of ten servers' p99s is not the fleet's p99. Aggregate the raw data or **histograms** (what Prometheus-style metrics do) and compute percentiles from the merged distribution.
- Report several: p50 for typical, p95/p99 for tail, max for outliers.

### Little's law
For a stable system in steady state: **L = λ × W** — average number in the system equals arrival rate times average time in the system. It holds regardless of the arrival distribution. Uses:
- 1,000 req/s at 50 ms average latency → about 50 requests in flight (goroutines, connections).
- A DB pool of 20 connections with 10 ms queries caps throughput at 20 / 0.01 s = 2,000 queries/s; beyond that, requests queue for a connection and latency grows.

### Why latency explodes near saturation
Requests don't arrive evenly. When a burst arrives, the excess waits in a queue. In standard queueing models the expected wait grows roughly in proportion to **utilization / (1 − utilization)**: at 50% busy, waits are about one service time; at 90%, about nine; at 99%, about ninety-nine. That is why capacity plans target utilization well below 100% and why p99 is the first metric to move as load rises (the Google SRE book notes that rising p99 is an early signal of saturation).

### Tail at scale
If a request fans out to *n* backends in parallel and waits for all, it is as slow as the slowest. If each backend is slow 1% of the time, the chance that at least one of 100 is slow is 1 − 0.99¹⁰⁰ ≈ 63%. Dean and Barroso's "The Tail at Scale" describes techniques to tolerate this: hedged requests, tied requests, and reducing variability at the source.`,
	architecture: {
		spec: {
			kind: 'arch',
			props: {
				title: 'Fan-out: the page is as slow as its slowest dependency',
				design: {
					nodes: [
						{ id: 'c', kind: 'client', label: 'Client', x: 90, y: 300 },
						{ id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 300, y: 300 },
						{ id: 'page', kind: 'go-service', label: 'Page service (Go)', x: 520, y: 300, config: { concurrency: 'errgroup over 3 calls', timeout: '200ms' } },
						{ id: 'a', kind: 'microservice', label: 'Profile (p99 40ms)', x: 800, y: 130 },
						{ id: 'b', kind: 'microservice', label: 'Recommendations (p99 180ms)', x: 800, y: 300 },
						{ id: 'd', kind: 'microservice', label: 'Inventory (p99 60ms)', x: 800, y: 470 },
					],
					edges: [
						{ id: 'e1', from: 'c', to: 'gw', protocol: 'https' },
						{ id: 'e2', from: 'gw', to: 'page', protocol: 'http' },
						{ id: 'e3', from: 'page', to: 'a', protocol: 'grpc' },
						{ id: 'e4', from: 'page', to: 'b', protocol: 'grpc' },
						{ id: 'e5', from: 'page', to: 'd', protocol: 'grpc' },
					],
					flows: [
						{
							id: 'f1',
							name: 'Render a page',
							steps: [
								{ edge: 'e1' },
								{ edge: 'e2' },
								{ edge: 'e3', note: 'All three calls run concurrently…' },
								{ edge: 'e4' },
								{ edge: 'e5' },
								{ edge: 'e3', reverse: true },
								{ edge: 'e5', reverse: true },
								{ edge: 'e4', reverse: true, note: '…and the page waits for the slowest: the page p99 is at least the worst dependency tail.' },
								{ edge: 'e2', reverse: true },
								{ edge: 'e1', reverse: true },
							],
						},
					],
				},
			},
		},
		caption: `Concurrent fan-out makes latency ≈ max of the calls, not the sum — good for averages, but tails compound. Timeouts, fallbacks (render without recommendations) and hedged requests contain them.`,
	},
	tradeoffs: `- **Throughput vs latency**: batching, larger queues and higher utilization raise throughput but add waiting time. Interactive paths favor low utilization and small queues; batch pipelines favor throughput.
- **Mean vs percentiles**: means are cheap and additive (good for capacity math and Little's law); percentiles reflect user experience (good for SLOs and alerting). Use each for what it is good at.
- **Hedged requests** (send a second copy after the p95 elapses) cut tail latency for a few percent more load — only for idempotent reads.
- **Over-provisioning vs cost**: keeping utilization at 50–70% buys predictable latency with idle capacity; running hot saves money and spends it on tail latency and fragility during spikes.`,
	example: {
		code: `package main

import (
	"fmt"
	"math"
	"slices"
	"time"
)

// percentile returns the nearest-rank percentile of ascending samples.
func percentile(sorted []time.Duration, p float64) time.Duration {
	if p <= 0 {
		return sorted[0]
	}
	rank := int(math.Ceil(p*float64(len(sorted))/100 - 1e-9)) // epsilon: 99.9% of 1000 must be 999, not 1000
	return sorted[rank-1]
}

func main() {
	const ms = time.Millisecond
	// 20 measured request latencies: a fixed sample, so the output is deterministic.
	samples := []time.Duration{
		12 * ms, 9 * ms, 11 * ms, 14 * ms, 10 * ms, 13 * ms, 12 * ms, 11 * ms, 950 * ms, 10 * ms,
		12 * ms, 15 * ms, 11 * ms, 13 * ms, 240 * ms, 12 * ms, 10 * ms, 14 * ms, 11 * ms, 12 * ms,
	}
	sorted := slices.Clone(samples) // never sort the caller's data in place
	slices.Sort(sorted)

	var sum time.Duration
	for _, s := range samples {
		sum += s
	}
	mean := sum / time.Duration(len(samples))
	fmt.Println("mean:", mean)
	for _, p := range []float64{50, 90, 95, 99} {
		fmt.Printf("p%v: %v\\n", p, percentile(sorted, p))
	}
	fmt.Println("max:", sorted[len(sorted)-1])

	// Little's law: average requests in the system L = arrival rate λ × average time W.
	const rps = 400.0
	fmt.Printf("in flight at %.0f rps: %.1f\\n", rps, rps*mean.Seconds())
	// Rearranged: a concurrency limit L caps throughput at L / W.
	const workers = 32.0
	fmt.Printf("max throughput with %.0f workers: %.0f rps\\n", workers, workers/mean.Seconds())

	// Tail at scale: a request that fans out to n backends waits for the slowest.
	for _, n := range []int{1, 10, 100} {
		p := 1 - math.Pow(0.99, float64(n))
		fmt.Printf("fan-out %3d: P(some call slower than its p99) = %4.1f%%\\n", n, 100*p)
	}
}
`,
		runnable: true,
		expectedOutput: `mean: 70.1ms
p50: 12ms
p90: 15ms
p95: 240ms
p99: 950ms
max: 950ms
in flight at 400 rps: 28.0
max throughput with 32 workers: 456 rps
fan-out   1: P(some call slower than its p99) =  1.0%
fan-out  10: P(some call slower than its p99) =  9.6%
fan-out 100: P(some call slower than its p99) = 63.4%`,
	},
	walkthrough: [
		{ lines: [10, 17], text: 'Nearest-rank percentile on a sorted slice: rank ⌈p/100 × n⌉, 1-based. The small epsilon guards against floating-point error (99.9 × 1000 / 100 must give rank 999, not 1000).' },
		{ lines: [20, 27], text: 'A fixed sample of 20 latencies (deterministic output): eighteen between 9 and 15 ms and two outliers. Sort a **copy** so the caller\'s data keeps its order.' },
		{ lines: [29, 38], text: 'The mean is 70.1 ms — slower than 18 of the 20 requests and faster than the other 2: it describes nobody. p50 = 12 ms and p90 = 15 ms describe the typical user; p95 and p99 expose the outliers. With only 20 samples p99 equals the max: collect more data before trusting tails.' },
		{ lines: [40, 42], text: 'Little\'s law: at 400 req/s and a 70.1 ms mean, about 28 requests are in flight on average — that many goroutines, connections, and buffers.' },
		{ lines: [43, 45], text: 'Rearranged: if only 32 requests can be in flight (a worker pool or connection pool), throughput cannot exceed 32 / 0.0701 s ≈ 456 req/s. Push more and requests queue.' },
		{ lines: [47, 51], text: 'Tail amplification: with 100 parallel backend calls each slow 1% of the time, 63% of user requests hit at least one slow call. Fan-out turns a backend\'s p99 into the user\'s median.' },
	],
	failureExperiment: {
		spec: { kind: 'scale', props: { scenario: 'single-server' } },
		instructions: `**In the simulator** (a model with stated assumptions):
1. Set the arrival rate to about 50% of capacity and note p50 and p99.
2. Raise it to 80%, 90%, 95%. Throughput keeps rising almost linearly — but p99 grows much faster than p50. Where does it "hockey-stick"?
3. Push past 100%. Throughput flattens at capacity and the queue (and latency) grows without bound: the system is no longer stable, and Little's law's steady-state assumption no longer holds.

**In the example** (real arithmetic):
4. Replace the 950 ms outlier with 13 ms. The mean drops from 70.1 ms to ~23 ms, p99 to 240 ms, and p50 doesn't move at all. Which metric would your dashboard have alerted on?
5. Change \`workers\` to 16 and \`rps\` to 300. Is the pool big enough? Compare \`rps\` with the computed max throughput.`,
	},
	production: `- **Record histograms, not averages**: Prometheus histograms or OpenTelemetry histograms let you compute fleet-wide percentiles correctly.
- **Alert on tail latency and error rate** (SLO burn), not on CPU alone. Latency, traffic, errors and saturation are the SRE book's "four golden signals".
- **Measure from the client's perspective** too: server-side latency excludes queues in front of the server and the network.
- **Set concurrency limits deliberately** using Little's law: pool sizes, worker counts and \`MaxConnsPerHost\` derive from target throughput × latency, plus headroom.
- **Keep utilization headroom** on latency-sensitive paths; autoscale on a signal that moves before saturation (queue depth, concurrency) rather than on averages.
- **Timeouts and fallbacks** on every fan-out call; consider hedged requests for idempotent reads.`,
	mistakes: [
		{
			title: 'Averaging percentiles across servers',
			wrong: `fleetP99 := (p99Server1 + p99Server2 + p99Server3) / 3`,
			right: `// Merge raw samples or histogram buckets from all servers,
// then compute the percentile of the merged distribution.`,
			explanation: 'Percentiles are not linear. A server handling 90% of traffic with a bad tail can be hidden by two idle servers with good tails. Aggregate distributions, then take percentiles.',
		},
		{
			title: 'Reporting only the mean',
			explanation: 'The mean is pulled by outliers and hides bimodal behavior (fast cache hits vs slow misses). Report p50, p95, p99 (and max) — and the sample count, since a p99 from 50 samples is noise.',
		},
		{
			title: 'Load testing with a closed loop and calling it throughput',
			explanation: 'A load generator with N workers that each wait for a response before sending the next slows down when the server slows down — so it never observes the queueing a real open-arrival workload causes ("coordinated omission"). Use a fixed arrival rate and measure latency from the intended send time.',
		},
	],
	bestPractices: [
		'Describe latency with percentiles from enough samples; keep the mean for capacity math.',
		'Compute percentiles from merged distributions (histograms), never by averaging percentiles.',
		'Use Little\'s law to size pools, worker counts and concurrency limits.',
		'Plan for headroom: latency-sensitive services should not run near 100% utilization.',
		'Bound fan-out tails with timeouts, fallbacks and (for idempotent reads) hedging.',
	],
	quiz: [
		{
			kind: 'mcq',
			prompt: 'A service handles 2,000 requests/s with an average latency of 25 ms. On average, how many requests are in flight?',
			options: ['8', '50', '80', '2,000'],
			answer: 1,
			explanation: 'Little\'s law: L = λ × W = 2,000/s × 0.025 s = 50.',
		},
		{
			kind: 'mcq',
			prompt: 'Each of 50 backends is slower than 100 ms 1% of the time, independently. A page calls all 50 in parallel and waits for all. Roughly how often is the page slower than 100 ms?',
			options: ['About 1%', 'About 5%', 'About 40%', 'About 99%'],
			answer: 2,
			explanation: '1 − 0.99⁵⁰ ≈ 0.395. Fan-out multiplies exposure to each backend\'s tail.',
		},
		{
			kind: 'predict',
			prompt: 'One slow request among ten. What does this print? (Integer milliseconds; p50 by nearest rank is the 5th sorted value.)',
			code: `package main

import (
	"fmt"
	"slices"
)

func main() {
	ms := []int{10, 11, 12, 12, 13, 14, 15, 16, 18, 900}
	sum := 0
	for _, v := range ms {
		sum += v
	}
	slices.Sort(ms)
	fmt.Println("mean:", sum/len(ms), "p50:", ms[len(ms)/2-1], "max:", ms[len(ms)-1])
}
`,
			answer: 'mean: 102 p50: 13 max: 900',
			explanation: 'The sum is 1021 ms, so the mean is 102 ms — about eight times the median. Nine users saw 10–18 ms; one saw 900 ms; nobody saw anything near 102.',
		},
		{
			kind: 'findbug',
			prompt: 'After calling `p99`, the "recent requests" page shows requests out of order. Click the line responsible.',
			code: `package main

import (
	"fmt"
	"sort"
	"time"
)

// p99 reports the 99th percentile of the latencies recorded by the handler.
func p99(latencies []time.Duration) time.Duration {
	sort.Slice(latencies, func(i, j int) bool { return latencies[i] < latencies[j] })
	return latencies[len(latencies)*99/100]
}

func main() {
	recent := []time.Duration{40, 10, 30, 20}
	fmt.Println(p99(recent))
	fmt.Println(recent) // used later for the "recent requests" page, in arrival order
}
`,
			bugLines: [11],
			explanation: '`sort.Slice` sorts the caller\'s slice **in place**, destroying arrival order for everyone else sharing it. Sort a copy (`slices.Clone`, then `slices.Sort`). (Also, `len*99/100` is not nearest-rank: for 4 samples it picks index 3 = the max, which happens to match here but is off for other sizes.)',
		},
	],
	exercises: [
		{
			id: 'b1-latency-percentile',
			title: 'Implement Percentile',
			kind: 'complete',
			difficulty: 'easy',
			prompt: `Implement \`Percentile(samples []time.Duration, p float64) (time.Duration, error)\` using the **nearest-rank** method: sort a copy, take the value at 1-based rank \`ceil(p/100 × n)\`, with rank at least 1 (so p = 0 gives the minimum).

- Return \`ErrBadInput\` for an empty sample or \`p\` outside \`[0, 100]\`.
- Do **not** modify \`samples\`.
- Be careful with floating point: 99.9% of 1000 samples is rank 999.`,
			starter: `package main

import (
	"errors"
	"fmt"
	"time"
)

var ErrBadInput = errors.New("percentile: empty sample or p out of [0, 100]")

// Percentile returns the nearest-rank p-th percentile of samples.
// It must not modify samples.
func Percentile(samples []time.Duration, p float64) (time.Duration, error) {
	// TODO: validate, sort a copy, pick rank ceil(p/100*n) (at least 1).
	if len(samples) == 0 {
		return 0, ErrBadInput
	}
	return samples[len(samples)/2], nil
}

func main() {
	const ms = time.Millisecond
	s := []time.Duration{30 * ms, 10 * ms, 20 * ms, 500 * ms, 40 * ms}
	for _, p := range []float64{0, 50, 80, 99} {
		v, err := Percentile(s, p)
		fmt.Println(p, v, err)
	}
	fmt.Println(s) // unchanged
}
`,
			solution: `package main

import (
	"errors"
	"fmt"
	"math"
	"slices"
	"time"
)

var ErrBadInput = errors.New("percentile: empty sample or p out of [0, 100]")

// Percentile returns the nearest-rank p-th percentile of samples.
// It must not modify samples.
func Percentile(samples []time.Duration, p float64) (time.Duration, error) {
	if len(samples) == 0 || p < 0 || p > 100 || math.IsNaN(p) {
		return 0, ErrBadInput
	}
	sorted := slices.Clone(samples)
	slices.Sort(sorted)
	rank := int(math.Ceil(p*float64(len(sorted))/100 - 1e-9)) // epsilon: 99.9% of 1000 must be 999, not 1000
	if rank < 1 {
		rank = 1
	}
	return sorted[rank-1], nil
}

func main() {
	const ms = time.Millisecond
	s := []time.Duration{30 * ms, 10 * ms, 20 * ms, 500 * ms, 40 * ms}
	for _, p := range []float64{0, 50, 80, 99} {
		v, err := Percentile(s, p)
		fmt.Println(p, v, err)
	}
	fmt.Println(s) // unchanged
}
`,
			hints: [
				'`sorted := slices.Clone(samples)` then `slices.Sort(sorted)` leaves the input untouched.',
				'`rank := int(math.Ceil(p*float64(n)/100 - 1e-9))`; then clamp `rank` to at least 1 and use `sorted[rank-1]`.',
				'Validate first: `len(samples) == 0 || p < 0 || p > 100` → `ErrBadInput`.',
			],
			check: {
				type: 'test',
				testCode: `package main

import (
	"errors"
	"slices"
	"testing"
	"time"
)

func TestPercentile(t *testing.T) {
	const ms = time.Millisecond
	s := []time.Duration{30 * ms, 10 * ms, 20 * ms, 500 * ms, 40 * ms}
	orig := slices.Clone(s)
	cases := []struct {
		p    float64
		want time.Duration
	}{
		{0, 10 * ms}, {20, 10 * ms}, {21, 20 * ms}, {50, 30 * ms},
		{80, 40 * ms}, {81, 500 * ms}, {99, 500 * ms}, {100, 500 * ms},
	}
	for _, c := range cases {
		got, err := Percentile(s, c.p)
		if err != nil || got != c.want {
			t.Errorf("Percentile(p=%v) = %v, %v; want %v", c.p, got, err, c.want)
		}
	}
	if !slices.Equal(s, orig) {
		t.Fatalf("Percentile modified its input: %v (was %v)", s, orig)
	}

	// 1..1000 ms: p99 is the 990th value, p99.9 the 999th.
	big := make([]time.Duration, 1000)
	for i := range big {
		big[len(big)-1-i] = time.Duration(i+1) * ms // descending, to require sorting
	}
	for p, want := range map[float64]time.Duration{50: 500 * ms, 99: 990 * ms, 99.9: 999 * ms} {
		if got, _ := Percentile(big, p); got != want {
			t.Errorf("Percentile(1..1000ms, %v) = %v, want %v", p, got, want)
		}
	}

	if got, err := Percentile([]time.Duration{7 * ms}, 99); err != nil || got != 7*ms {
		t.Errorf("single sample: got %v, %v", got, err)
	}
	for _, bad := range []struct {
		s []time.Duration
		p float64
	}{{nil, 50}, {s, -1}, {s, 100.5}} {
		if _, err := Percentile(bad.s, bad.p); !errors.Is(err, ErrBadInput) {
			t.Errorf("Percentile(%v, %v): err = %v, want ErrBadInput", bad.s, bad.p, err)
		}
	}
}
`,
			},
			expectedOutputDescription: 'Nearest-rank percentiles for small and large samples, input left unchanged, invalid input rejected.',
		},
		{
			id: 'b1-latency-littles-law',
			title: 'Little\'s law calculator',
			kind: 'complete',
			difficulty: 'easy',
			prompt: `Implement three helpers based on Little's law (L = λ × W):

- \`InFlight(rps, latency)\`: average concurrent requests.
- \`MaxRPS(limit, latency)\`: the throughput ceiling when at most \`limit\` requests can be in flight.
- \`PoolSize(rps, latency, target)\`: the smallest integer pool size that sustains \`rps\` while keeping utilization at or below \`target\` (e.g. 0.8 = 80% busy). Round **up**, but don't let floating-point noise turn an exact 50.0 into 51.`,
			starter: `package main

import (
	"fmt"
	"time"
)

// InFlight applies Little's law: average concurrent requests L = λ × W.
func InFlight(rps float64, latency time.Duration) float64 {
	// TODO
	return 0
}

// MaxRPS is the throughput ceiling of a system that can hold at most
// limit requests at once, each taking latency: λ = L / W.
func MaxRPS(limit int, latency time.Duration) float64 {
	// TODO
	return 0
}

// PoolSize returns the smallest integer concurrency limit that sustains rps
// at the given latency while keeping utilization at or below target (0 < target <= 1).
func PoolSize(rps float64, latency time.Duration, target float64) int {
	// TODO
	return 0
}

func main() {
	fmt.Println(InFlight(1000, 50*time.Millisecond))
	fmt.Println(MaxRPS(20, 100*time.Millisecond))
	fmt.Println(PoolSize(1000, 50*time.Millisecond, 0.8))
}
`,
			solution: `package main

import (
	"fmt"
	"math"
	"time"
)

// InFlight applies Little's law: average concurrent requests L = λ × W.
func InFlight(rps float64, latency time.Duration) float64 {
	return rps * latency.Seconds()
}

// MaxRPS is the throughput ceiling of a system that can hold at most
// limit requests at once, each taking latency: λ = L / W.
func MaxRPS(limit int, latency time.Duration) float64 {
	if latency <= 0 {
		return math.Inf(1)
	}
	return float64(limit) / latency.Seconds()
}

// PoolSize returns the smallest integer concurrency limit that sustains rps
// at the given latency while keeping utilization at or below target (0 < target <= 1).
func PoolSize(rps float64, latency time.Duration, target float64) int {
	return int(math.Ceil(InFlight(rps, latency)/target - 1e-9))
}

func main() {
	fmt.Println(InFlight(1000, 50*time.Millisecond))
	fmt.Println(MaxRPS(20, 100*time.Millisecond))
	fmt.Println(PoolSize(1000, 50*time.Millisecond, 0.8))
}
`,
			hints: [
				'`latency.Seconds()` converts a `time.Duration` to float64 seconds.',
				'`InFlight = rps × seconds`; `MaxRPS = limit / seconds`.',
				'`PoolSize = ceil(InFlight / target)`; subtract a tiny epsilon (1e-9) before `math.Ceil` to absorb floating-point error.',
			],
			check: {
				type: 'test',
				testCode: `package main

import (
	"math"
	"testing"
	"time"
)

func near(a, b float64) bool { return math.Abs(a-b) < 1e-6 }

func TestLittlesLaw(t *testing.T) {
	if got := InFlight(1000, 50*time.Millisecond); !near(got, 50) {
		t.Errorf("InFlight(1000 rps, 50ms) = %v, want 50", got)
	}
	if got := InFlight(250, 2*time.Second); !near(got, 500) {
		t.Errorf("InFlight(250 rps, 2s) = %v, want 500", got)
	}
	if got := MaxRPS(20, 100*time.Millisecond); !near(got, 200) {
		t.Errorf("MaxRPS(20, 100ms) = %v, want 200", got)
	}
	if got := MaxRPS(8, 250*time.Microsecond); !near(got, 32000) {
		t.Errorf("MaxRPS(8, 250µs) = %v, want 32000", got)
	}
	cases := []struct {
		rps    float64
		lat    time.Duration
		target float64
		want   int
	}{
		{1000, 50 * time.Millisecond, 0.8, 63}, // 50 / 0.8 = 62.5 -> 63
		{1000, 50 * time.Millisecond, 1.0, 50}, // exactly 50
		{400, 25 * time.Millisecond, 0.5, 20},  // 10 / 0.5 = 20
		{30, 10 * time.Millisecond, 0.7, 1},    // 0.3 / 0.7 -> 1
	}
	for _, c := range cases {
		if got := PoolSize(c.rps, c.lat, c.target); got != c.want {
			t.Errorf("PoolSize(%v rps, %v, %v) = %d, want %d", c.rps, c.lat, c.target, got, c.want)
		}
	}
}
`,
			},
			expectedOutputDescription: '1000 rps × 50 ms = 50 in flight; 20 connections × 100 ms = 200 rps max; at 80% target utilization you need 63.',
		},
	],
	realWorld: `- Jeffrey Dean and Luiz André Barroso, ["The Tail at Scale"](https://research.google/pubs/the-tail-at-scale/) (CACM 2013), explains how fan-out amplifies tail latency in large services and introduces hedged and tied requests.
- The Google SRE book's [Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/) chapter defines the four golden signals (latency, traffic, errors, saturation) and recommends watching high percentiles — rising p99 as an early saturation signal.
- The SRE book's [Service Level Objectives](https://sre.google/sre-book/service-level-objectives/) chapter shows why SLOs are written against percentiles rather than means.
- Generic pattern: databases expose a fixed-size connection pool; Little's law (pool size ÷ query time) is the quickest way to know whether the pool, not the database, is the bottleneck.`,
	goConnection: {
		lessons: ['l4-worker-pool', 'l4-errgroup-semaphore', 'l4-timeouts', 'l3-benchmarks', 'l2-slices-package'],
		note: `Little's law sizes the Go constructs that bound concurrency — worker pools, semaphores, \`db.SetMaxOpenConns\`. \`errgroup\` runs fan-out calls concurrently (latency ≈ max, not sum) and \`context\` timeouts cap the tail. \`slices.Clone\`/\`slices.Sort\` compute percentiles without mutating shared data; Go benchmarks report means, so look at distributions when the tail matters.`,
	},
	summary: [
		'Latency is a distribution; describe it with percentiles (p50, p95, p99), not the mean.',
		'Percentiles need enough samples and can\'t be averaged — merge histograms instead.',
		'Little\'s law L = λ × W relates in-flight requests, throughput and latency; it sizes pools and caps throughput.',
		'Waiting time grows sharply as utilization approaches 100%; keep headroom on latency-sensitive paths.',
		'Fan-out amplifies tails: 1% slow per backend becomes 63% slow pages at 100-way fan-out.',
	],
	furtherReading: [
		{ title: 'The Tail at Scale (Dean & Barroso)', url: 'https://research.google/pubs/the-tail-at-scale/', kind: 'official' },
		{ title: 'Google SRE book: Monitoring Distributed Systems', url: 'https://sre.google/sre-book/monitoring-distributed-systems/', kind: 'book' },
		{ title: 'Google SRE book: Service Level Objectives', url: 'https://sre.google/sre-book/service-level-objectives/', kind: 'book' },
		{ title: 'Little\'s law (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Little%27s_law', kind: 'tutorial' },
		{ title: 'roadmap.sh: System Design', url: 'https://roadmap.sh/system-design', kind: 'tutorial' },
	],
	thinking: {
		model: 'Latency is a crowd, not a number: describe it by how slow the slowest 1 in 100 people are, not by the average. And every system is a queue: as you push utilisation toward 100 percent, the line in front of the server grows without bound even though the server itself is no slower.',
		questions: [
			'What do p50, p99 and the max look like, and how many samples are behind each number?',
			'How busy is the bottleneck resource, and how close to saturation are we running?',
			'How many requests are in flight on average (Little\'s law: in flight = rate × time)?',
			'How many backends does one user request fan out to, and which one sets its speed?',
			'Was this measured with an open-loop load (fixed arrival rate) or a closed loop that slows down when the server does?',
		],
		approach: [
			'Measure the distribution with histograms, and report percentiles over a stated window.',
			'Apply Little\'s law to check the numbers agree, and to size pools and concurrency limits.',
			'Find the resource with the highest utilisation and keep it below the knee of the latency curve on user-facing paths.',
			'For fan-out, compute the chance that at least one backend is slow, and decide whether hedging or fewer calls is the fix.',
			'Load test open-loop at realistic arrival rates and watch p99, not only throughput.',
		],
		rulesOfThumb: [
			'Never average percentiles from several servers; merge their histograms and compute the percentile again.',
			'Latency-sensitive services usually run with clear headroom (well below full utilisation); batch systems can run hot.',
			'At 100-way fan-out, a 1 percent slow rate per backend makes most pages slow.',
			'If throughput is flat while latency rises, you have hit saturation; adding load only adds queueing.',
		],
		misconceptions: [
			{ myth: 'The average latency tells you what users experience.', reality: 'A few very slow requests barely move the mean but are exactly what users notice, and heavy users hit the tail most often.' },
			{ myth: 'A load test that reports high throughput proves the system can take that load.', reality: 'A closed-loop tester slows its own sending when the server slows, hiding queueing (coordinated omission). Real users keep arriving.' },
		],
		models: ['tails-not-averages', 'everything-is-a-queue', 'find-the-bottleneck'],
	},
}
