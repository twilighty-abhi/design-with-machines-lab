import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-perf-capacity-planning',
  moduleId: 'b5-m7-capacity-performance',
  title: 'Capacity planning',
  minutes: 16,
  objectives: [
    'Turn a demand forecast (users, requests per user, peak factor, growth) into a peak request rate',
    'Turn a measured per-instance throughput into a fleet size with utilization headroom',
    'Add redundancy for failure domains (N+1, surviving the loss of a zone) and check utilization in the degraded state',
    'Estimate storage growth and per-tier limits (connections, in-flight requests) with Little\'s law',
  ],
  skills: ['scalability', 'performance', 'system-design'],
  intro: md(
    "Capacity planning answers one question ahead of time: *will we have enough when it matters?* Enough at the busiest minute of the busiest day, a year from now, with one zone down. Too little and you find out during an outage; too much and you pay for idle machines every hour of every day.",
    "The method is mostly careful arithmetic with honest inputs:",
    "1. **Demand**: forecast the peak load: users × activity → average rate → peak → growth.\n2. **Supply**: measure what one instance can do *within your latency objective*, from a load test, not a guess.\n3. **Headroom**: plan to run each instance well below its maximum, because latency climbs steeply near saturation, and new instances take time to arrive.\n4. **Redundancy**: size so that losing a failure domain (an instance, a zone) still leaves enough.\n5. **Every tier**: repeat for the database, caches, queues and anything with a hard limit (connections, storage, quotas).",
    "Google's SRE book lists demand forecasting and capacity planning as a core SRE responsibility, including organic and inorganic growth and regular load testing to correlate raw capacity with service capacity ([SRE book: Introduction](https://sre.google/sre-book/introduction/)).",
  ),
  analogy: md(
    "Planning a wedding venue. Guests invited (users) × the share who come (activity) gives attendance; everyone arrives for the ceremony at once (the peak), and the guest list always grows (growth). Each table seats ten, but you plan for eight per table so people can move (headroom), and you book a second caterer in case one cancels (redundancy). Then you check the parking lot and the bathrooms too: the venue is only as big as its tightest constraint.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'custom' } },
    caption: md(
      "Every knob in one simulator: users or requests per second, servers, cores, CPU per request, cache hit rate, database connections, network latency. Set a target (for example 500 req/s with p99 under 300 ms), and use the analytic table to predict each tier's utilization before you run it. Queueing-model simulation with documented assumptions; numbers are synthetic, not benchmarks.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'net', props: { scenario: 'latency-numbers' } },
      caption: md(
        "Order-of-magnitude latencies for memory, disk, datacenter and cross-continent round trips. Use them to sanity-check a latency budget before you plan capacity around it.",
      ),
    },
  ],
  internals: md(
    "### Demand: from users to peak requests per second",
    "> average RPS = daily active users × requests per user per day ÷ 86,400",
    "Traffic is not flat: the busiest minute is usually several times the daily average. Measure your **peak-to-average** ratio from existing metrics (or a similar product), then multiply by **expected growth** over the planning horizon. Add known **inorganic** events separately: a launch, a marketing campaign, a sale, a new large customer.",
    "### Supply: what one instance can actually do",
    "Load-test one instance and find the highest throughput at which latency still meets the objective (say p99 < 200 ms). That is far below the throughput at which it falls over. Re-measure whenever the code, instance type or dependencies change.",
    "### Headroom",
    "Queueing delay grows like ρ/(1 − ρ) as utilization ρ approaches 1, so running at 90% means long queues from any burst. Common targets are 50–70% at forecast peak. Headroom also covers forecast error and the minutes autoscaling needs to add instances.",
    "### Redundancy",
    "- **N+1 / N+2**: enough instances that losing one (or two, during a planned upgrade plus an unplanned failure) still carries the peak. The Google SRE book describes running services at N+2 ([SRE book: Production environment](https://sre.google/sre-book/production-environment/)).\n- **Zones**: spread instances across Z availability zones. To survive losing one, the other Z − 1 zones must carry the peak: per-zone count = ceil(needed ÷ (Z − 1)), total = per-zone × Z. With 3 zones that is 1.5× the bare need; with 2 zones it is 2×.\n- **Check the degraded state**: utilization with a zone down should still be at or under your target.",
    "### Little's law for concurrency limits",
    "For any stable system, average number in the system L = arrival rate λ × average time in system W ([Little's law](https://en.wikipedia.org/wiki/Little%27s_law)). At 3,000 req/s and 200 ms average latency there are 600 requests in flight. That tells you how many worker goroutines, database connections or file descriptors the tier needs, and whether a dependency's connection limit will be hit before CPU runs out.",
    "### Storage and other slow-growing limits",
    "Rows per day × bytes per row (including indexes) × replication factor × retention gives storage. Also plan for backups, WAL or log volume, and the time a full restore takes at that size.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Capacity plan by tier: each tier has its own limit and its own headroom',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Users: 10M DAU, 20 req/day', x: 70, y: 300 },
            { id: 'cdn', kind: 'cdn', label: 'CDN: static and cacheable', x: 230, y: 150 },
            { id: 'lb', kind: 'load-balancer', label: 'LB: connection and bandwidth quotas', x: 260, y: 360, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'api: 66 instances in 3 zones (22 per zone)', x: 500, y: 360, replicas: 66, config: { measured: '400 req/s within SLO', target: '60% at peak, zone down' } },
            { id: 'redis', kind: 'redis', label: 'cache: memory = working set + headroom', x: 760, y: 200 },
            { id: 'pg', kind: 'postgres', label: 'Postgres: connections, IOPS, 22 TB/year with replicas', x: 760, y: 420, replicas: 3 },
            { id: 'mon', kind: 'monitoring', label: 'utilization vs plan, forecast vs actual', x: 500, y: 540 },
          ],
          edges: [
            { id: 'c-cdn', from: 'client', to: 'cdn', protocol: 'https' },
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-api', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'api-r', from: 'api', to: 'redis', protocol: 'redis' },
            { id: 'api-pg', from: 'api', to: 'pg', protocol: 'sql' },
            { id: 'api-mon', from: 'api', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'peak', name: 'Peak request', steps: [
                { edge: 'c-lb', note: '10,417 req/s planned peak (12 months out)' },
                { edge: 'lb-api', note: '~158 req/s per instance with all zones up, ~237 with one zone down' },
                { edge: 'api-r', note: 'hit rate decides what reaches the database' },
                { edge: 'api-r', reverse: true },
                { edge: 'api-pg', note: 'misses + writes: check connections (Little\'s law) and IOPS' },
                { edge: 'api-pg', reverse: true },
                { edge: 'lb-api', reverse: true },
                { edge: 'c-lb', reverse: true },
                { edge: 'api-mon', note: 'compare actual utilization with the plan every month' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The plan from the example below, drawn as a system. Each tier is planned against its own limit: instances for the API, memory for the cache, connections, IOPS and storage for the database, quotas for the balancer. The plan is checked against real utilization regularly; a forecast that is never compared with reality is a guess.",
    ),
  },
  tradeoffs: md(
    "- **More headroom** (lower utilization target): absorbs bursts, forecast errors and slow autoscaling. Costs money every hour.\n- **Less headroom**: cheaper, but leaves no margin for a bad forecast or a failure during peak. Pair it with fast autoscaling and load shedding.\n- **More zones**: survives a zone loss with less spare capacity (3 zones need 1.5× the bare need, 2 zones need 2×), but adds cross-zone traffic and its cost.\n- **Reserved or committed capacity**: cheaper per hour, but commits you to a forecast. **On-demand or autoscaled**: follows real demand, costs more per hour and depends on capacity being available when you ask.\n- **Planning from models vs load tests**: models (like this lesson's arithmetic) are quick and show which input matters most; load tests capture what models miss (garbage collection, lock contention, dependencies). Use both.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
)

func main() {
	// Inputs: forecasts from product data, and a measurement from a load test.
	const (
		dau            = 10_000_000 // daily active users
		reqPerUserDay  = 20         // API requests per user per day
		peakToAvg      = 3.0        // busiest minute vs daily average (from metrics)
		growth         = 1.5        // expected traffic in 12 months vs today
		perInstanceRPS = 400.0      // load test: max RPS per instance within the latency SLO
		targetUtil     = 0.6        // plan to run at 60% of that at peak
		zones          = 3          // spread over 3 availability zones; survive losing 1
		writesPerUser  = 2          // rows written per user per day
		rowBytes       = 1_000      // average row size incl. indexes
		replicas       = 3          // copies of every row (primary + 2)
	)

	avg := float64(dau*reqPerUserDay) / 86_400
	peak := avg * peakToAvg
	planned := peak * growth
	fmt.Printf("average load:          %8.0f req/s  (%d users x %d req / 86,400 s)\\n", avg, dau, reqPerUserDay)
	fmt.Printf("peak load:             %8.0f req/s  (x%.0f peak-to-average)\\n", peak, peakToAvg)
	fmt.Printf("peak in 12 months:     %8.0f req/s  (x%.1f growth)\\n", planned, growth)

	usable := perInstanceRPS * targetUtil
	needed := planned / usable
	fmt.Printf("usable per instance:   %8.0f req/s  (%.0f measured x %.0f%% target)\\n", usable, perInstanceRPS, targetUtil*100)
	fmt.Printf("instances for peak:    %8.1f        -> %.0f\\n", needed, math.Ceil(needed))

	// Survive the loss of one zone: the remaining zones must carry the peak.
	perZone := math.Ceil(needed / (zones - 1))
	fmt.Printf("per zone (N-1 zones):  %8.0f        -> %.0f instances in %d zones\\n", perZone, perZone*zones, zones)
	fmt.Printf("utilization at peak:   %7.0f%%  all zones up, %.0f%% with one zone down\\n",
		100*planned/(perZone*zones*perInstanceRPS), 100*planned/(perZone*(zones-1)*perInstanceRPS))

	perDay := float64(dau*writesPerUser*rowBytes) / 1e9
	fmt.Printf("storage growth:        %8.0f GB/day, %.1f TB/year, %.1f TB/year with %d replicas\\n",
		perDay, perDay*365/1000, perDay*365*replicas/1000, replicas)
}`,
    expectedOutput: `average load:              2315 req/s  (10000000 users x 20 req / 86,400 s)
peak load:                 6944 req/s  (x3 peak-to-average)
peak in 12 months:        10417 req/s  (x1.5 growth)
usable per instance:        240 req/s  (400 measured x 60% target)
instances for peak:        43.4        -> 44
per zone (N-1 zones):        22        -> 66 instances in 3 zones
utilization at peak:        39%  all zones up, 59% with one zone down
storage growth:              20 GB/day, 7.3 TB/year, 21.9 TB/year with 3 replicas`,
  },
  walkthrough: [
    { lines: [8, 21], text: "The inputs, each with its source: product forecasts (users, requests per user, growth), production metrics (peak-to-average ratio), a load test (400 req/s per instance within the latency objective), and decisions (60% target utilization, three zones, three data replicas)." },
    { lines: [23, 28], text: "Demand: 10M × 20 requests ÷ 86,400 s ≈ 2,315 req/s on average, ×3 for the busiest minute ≈ 6,944, ×1.5 for a year of growth ≈ 10,417 req/s." },
    { lines: [30, 34], text: "Supply with headroom: each instance is planned at 60% of 400 = 240 req/s, so the peak needs 43.4 instances, rounded up to 44." },
    { lines: [35, 39], text: "Redundancy: with one of three zones lost, two zones must carry the peak: 43.4 ÷ 2 = 21.7, rounded up to 22 per zone, 66 in total. Check the degraded state: with all zones up the fleet runs at 39%; with one zone down, at 59%, just under the 60% target." },
    { lines: [41, 44], text: "Storage: 10M users × 2 rows × 1 KB = 20 GB/day, 7.3 TB a year, 21.9 TB with three replicas. Backups and logs come on top." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'custom' } },
    instructions: md(
      "**Simulation**, then Go.",
      "1. In the custom simulator, configure a fleet that meets a target (for example p99 < 300 ms at 500 req/s) at about 60% utilization. Snapshot it. Now remove a third of the servers (a zone loss). Does it still meet the target? If not, how many servers do you need so that it does with a third removed?\n2. Keep the fleet and raise the load by 30% (a forecast miss). Watch p99: the step from 60% to 78% utilization costs much more latency than the step from 30% to 39% would.\n3. In the Go example, change `zones` to 2. Predict the total fleet (44 per zone, 88 total) and the utilization with all zones up (about 30%). That is the price of surviving a zone loss with only two zones.\n4. Change `peakToAvg` to 5. Which result changes, and by how much? Peak-to-average is often the least certain input; a capacity plan should show how sensitive the answer is to each input.",
    ),
  },
  production: md(
    "- **Plan per tier and per limit**: CPU and memory per instance, database connections and IOPS, cache memory, queue throughput, load balancer and NAT limits, cloud quotas (vCPUs, IPs) that can block scale-out at the worst moment.\n- **Revisit regularly**: compare forecast with actual monthly; re-run load tests after major releases; keep the plan as a document or spreadsheet with its inputs and sources.\n- **Plan for events**: launches, sales and marketing pushes are inorganic growth. Pre-scale before them rather than relying on autoscaling to catch up.\n- **Watch leading indicators**: utilization trend at daily peak, p99 at peak, connection pool saturation, storage growth rate. Alert well before thresholds, with time to act.\n- **Include lead time**: how long it takes to get more capacity (minutes for cloud instances, days or weeks for database migrations, quota increases or hardware).",
  ),
  mistakes: [
    {
      title: 'Planning on average load',
      explanation: "Daily averages hide peaks that are often several times higher. A fleet sized for the average is overloaded every day at the busiest hour. Use the peak minute from metrics, and plan the peak of the horizon, not of today.",
    },
    {
      title: 'Using the instance\'s maximum throughput as its capacity',
      explanation: "The throughput at which an instance falls over is not usable capacity: latency is unacceptable long before that. Use the highest throughput that still meets the latency objective, then apply a utilization target below it.",
    },
    {
      title: 'Forgetting the degraded state',
      explanation: "A fleet that runs at 60% across three zones runs at 90% when one zone fails, right when everything else is also going wrong. Size so the post-failure utilization meets the target.",
    },
    {
      title: 'Planning one tier only',
      explanation: "Doubling app servers doubles their database connections and query load. Every tier must be checked against the new demand, especially shared ones with hard limits.",
    },
  ],
  bestPractices: [
    "Write down every input and its source; capacity plans are only as good as their assumptions.",
    "Measure per-instance capacity with load tests at the latency objective, not at the breaking point.",
    "Plan for peak × growth at a target utilization with headroom, and verify the degraded (zone-down) state.",
    "Use Little's law to size concurrency limits: connections, workers, file descriptors.",
    "Compare forecasts with actuals regularly and account for lead time to add capacity.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A service handles 3,000 req/s with 200 ms average latency, spread over 12 instances. Using Little\'s law, how many requests are in flight?',
      code: `package main

import "fmt"

func main() {
	// Little's law: in-flight = arrival rate x time in system.
	rps := 3000.0
	latency := 0.200 // seconds, including waiting for the database
	instances := 12.0
	inFlight := rps * latency
	fmt.Printf("in flight: %.0f total, %.0f per instance\\n", inFlight, inFlight/instances)
}`,
      answer: `in flight: 600 total, 50 per instance`,
      explanation: "L = λW = 3,000 × 0.2 = 600 in flight, 50 per instance. If each in-flight request holds a database connection, each instance needs about 50 connections at this load, and 12 instances need 600 in total: check that against the database's connection limit.",
    },
    {
      kind: 'mcq',
      prompt: 'A product has 2M daily active users making 50 requests each per day, with a peak-to-average ratio of 4. What is the peak request rate, roughly?',
      options: ['About 1,160 req/s', 'About 4,630 req/s', 'About 400,000 req/s', 'About 100 req/s'],
      answer: 1,
      explanation: "2M × 50 = 100M requests/day ÷ 86,400 ≈ 1,157 req/s average; × 4 ≈ 4,630 req/s at peak.",
    },
    {
      kind: 'mcq',
      prompt: 'You need 40 instances at peak and spread them over 2 zones. How many must you run to survive losing one zone?',
      options: ['40', '60', '80', '42'],
      answer: 2,
      explanation: "With one of two zones gone, the remaining zone must carry the whole peak: 40 per zone, 80 in total. With three zones it would be 20 per zone, 60 in total.",
    },
    {
      kind: 'mcq',
      prompt: 'Why plan for 60% utilization at peak rather than 95%?',
      options: [
        'Cloud providers forbid higher utilization',
        'Queueing delay rises steeply near saturation, and headroom covers bursts, forecast error, failures and autoscaling lag',
        'CPUs run faster at lower utilization',
        'It makes the bill smaller',
      ],
      answer: 1,
      explanation: "Waiting time grows roughly like ρ/(1 − ρ): at 95% busy, small bursts create long queues. Headroom is what keeps latency stable when reality differs from the plan.",
    },
  ],
  exercises: [
    {
      id: 'b5-capacity-fleet-size',
      title: 'Size a fleet that survives a zone loss',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `FleetSize(peakRPS, perInstance, utilPct, zones int) int`:",
        "- One instance serves `perInstance` req/s at 100%; plan to use only `utilPct` percent of it.\n- Instances are spread evenly, the same number in every zone.\n- With `zones > 1`, the other `zones − 1` zones must carry the whole peak if one zone is lost: per zone = ceil(peak ÷ (usable per instance × (zones − 1))), total = per zone × zones.\n- With `zones == 1`, just cover the peak: ceil(peak ÷ usable per instance).",
        "Use **integer arithmetic** with rounding up (`(a + b - 1) / b`) so exact fits are not pushed up by floating-point error: multiply the peak by 100 instead of dividing the utilization by 100.",
      ),
      starter: `package main

import "fmt"

// FleetSize returns how many instances to run so that peak load fits at
// the target utilization even with one availability zone lost.
//
//   - one instance serves perInstance req/s at 100%; plan for utilPct% of it
//   - instances are spread evenly: the same number in every zone
//   - with zones > 1, the remaining zones-1 zones must carry the whole peak
//   - with zones == 1 there is nothing to fail over to: just cover the peak
//
// All arithmetic is in integers, rounding up.
func FleetSize(peakRPS, perInstance, utilPct, zones int) int {
	// TODO: this ignores utilization headroom and zone failure.
	return peakRPS / perInstance
}

func main() {
	fmt.Println(FleetSize(10417, 400, 60, 3))
}`,
      solution: `package main

import "fmt"

// FleetSize returns how many instances to run so that peak load fits at
// the target utilization even with one availability zone lost.
//
//   - one instance serves perInstance req/s at 100%; plan for utilPct% of it
//   - instances are spread evenly: the same number in every zone
//   - with zones > 1, the remaining zones-1 zones must carry the whole peak
//   - with zones == 1 there is nothing to fail over to: just cover the peak
//
// All arithmetic is in integers, rounding up.
func FleetSize(peakRPS, perInstance, utilPct, zones int) int {
	usable := perInstance * utilPct // per instance, in hundredths of req/s
	if zones <= 1 {
		return ceilDiv(peakRPS*100, usable)
	}
	perZone := ceilDiv(peakRPS*100, usable*(zones-1))
	return perZone * zones
}

func ceilDiv(a, b int) int { return (a + b - 1) / b }

func main() {
	fmt.Println(FleetSize(10417, 400, 60, 3))
}`,
      hints: [
        "`usable := perInstance * utilPct` is the per-instance capacity in hundredths of a request per second; compare it with `peakRPS * 100`.",
        "Write a `ceilDiv(a, b int) int` helper.",
        "Per zone: `ceilDiv(peakRPS*100, usable*(zones-1))`; total: per zone × zones.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestFleetSize(t *testing.T) {
	tests := []struct {
		name                                    string
		peak, perInstance, utilPct, zones, want int
	}{
		{"lesson example", 10417, 400, 60, 3, 66},
		{"exact fit, one zone", 1200, 100, 60, 1, 20},
		{"round up, one zone", 1201, 100, 60, 1, 21},
		{"two zones: one must carry everything", 1200, 100, 60, 2, 40},
		{"three zones, exact", 1200, 100, 60, 3, 30},
		{"three zones, round up per zone", 1260, 100, 60, 3, 33},
		{"four zones", 1000, 100, 50, 4, 28},
		{"100% target", 950, 100, 100, 1, 10},
		{"tiny load still needs one per zone", 1, 1000, 60, 3, 3},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := FleetSize(tc.peak, tc.perInstance, tc.utilPct, tc.zones); got != tc.want {
				t.Fatalf("FleetSize(%d, %d, %d, %d) = %d, want %d", tc.peak, tc.perInstance, tc.utilPct, tc.zones, got, tc.want)
			}
		})
	}
}` },
      expectedOutputDescription: 'Exact fits, rounding up, one to four zones, and tiny loads that still need one instance per zone.',
    },
  ],
  realWorld: md(
    "- **Google's SRE book** treats demand forecasting and capacity planning as an SRE responsibility, accounting for organic and inorganic growth and validating with load tests ([Introduction](https://sre.google/sre-book/introduction/)), describes running at N+2 ([The Production Environment at Google](https://sre.google/sre-book/production-environment/)), and describes Auxon, an intent-based capacity planning tool ([Software Engineering in SRE](https://sre.google/sre-book/software-engineering-in-sre/)).\n- **AWS Well-Architected** recommends deploying across multiple availability zones and using fault isolation boundaries, which is where zone-loss sizing comes from ([Use fault isolation to protect your workload](https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/use-fault-isolation-to-protect-your-workload.html)).\n- **Little's law** (L = λW) holds for any stable queueing system regardless of arrival or service distributions, which makes it the workhorse of concurrency sizing ([Little's law](https://en.wikipedia.org/wiki/Little%27s_law)).",
  ),
  goConnection: {
    lessons: ['l5-connection-pooling', 'l4-worker-pool', 'l7-load-testing-method', 'l6-cpu-profiling'],
    note: md(
      "Capacity numbers become Go configuration: `db.SetMaxOpenConns` per instance times instance count must fit the database's limit (Little's law gives the need); worker pool sizes and semaphore limits come from the same arithmetic; `http.Server` timeouts bound W, the time in system. The per-instance throughput input comes from a load test against a Go server; the profiling lessons show how to raise it when the plan says the fleet is too expensive.",
    ),
  },
  summary: [
    'Average RPS = users × requests per user ÷ 86,400; multiply by peak-to-average and growth for the planned peak.',
    'Per-instance capacity is the throughput that still meets the latency objective, measured by load test.',
    'Plan at a target utilization with headroom, and check that utilization still meets the target with a zone down.',
    'To survive losing one of Z zones, each zone needs ceil(need ÷ (Z − 1)) instances.',
    'Little\'s law (L = λW) sizes connections and workers; plan every tier, including storage and quotas.',
  ],
  furtherReading: [
    { title: 'Google SRE book: Introduction (demand forecasting and capacity planning)', url: 'https://sre.google/sre-book/introduction/', kind: 'book' },
    { title: 'Google SRE book: Software Engineering in SRE (Auxon)', url: 'https://sre.google/sre-book/software-engineering-in-sre/', kind: 'book' },
    { title: 'AWS Well-Architected: Use fault isolation to protect your workload', url: 'https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/use-fault-isolation-to-protect-your-workload.html', kind: 'official' },
    { title: "Little's law", url: 'https://en.wikipedia.org/wiki/Little%27s_law', kind: 'tutorial' },
  ],
  glossary: ['sd-capacity-planning', 'sd-headroom', 'sd-littles-law', 'sd-back-of-envelope', 'sd-availability-zone', 'sd-throughput'],
  thinking: {
    model:
      "Capacity planning is arithmetic with a pessimist's inputs: plan for the peak, not the average, with one failure domain gone, at a utilization that still meets the latency target. Every tier is a pipe, and the narrowest one sets the flow.",
    questions: [
      'What is the planned peak, including growth and the peak-to-average ratio?',
      'What throughput can one instance handle while still meeting the latency objective?',
      'What happens if a whole zone, or the largest instance, is lost at peak?',
      'Which tier runs out first: app, database, connections, storage, or provider quotas?',
      'How long does it take to add capacity, and what headroom covers that lead time?',
    ],
    approach: [
      'Estimate average load from users and actions, then multiply by peak factor and growth over the planning horizon.',
      'Load-test one instance to find the throughput at which latency still meets the objective; that is its capacity.',
      'Divide peak by capacity at a target utilization, then add instances so the fleet survives losing one zone.',
      "Use Little's law to size concurrency limits, pools and connections for each tier.",
      'Repeat for every dependency and quota, then re-check the plan against real traffic each quarter.',
    ],
    rulesOfThumb: [
      'Plan on peaks; averages hide the hour that hurts.',
      "An instance's capacity is the throughput that meets the SLO, not the maximum it can push.",
      'With three zones, each zone needs half the total need to survive losing one.',
      'The tier you forgot (connection limits, quotas, disk) is the one that fails first.',
    ],
    misconceptions: [
      {
        myth: 'Running at 90% utilization is efficient.',
        reality: 'Latency rises steeply near saturation and nothing is left for failures or spikes.',
      },
      {
        myth: 'Capacity planning is only about servers.',
        reality: 'Databases, connection pools, storage IOPS and provider quotas need plans too.',
      },
    ],
    models: ['estimate-first', 'what-if-it-fails', 'find-the-bottleneck'],
  },
}
