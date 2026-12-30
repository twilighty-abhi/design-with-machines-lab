import type { Lesson } from '../../../../types/content.ts'

export const lesson: Lesson = {
	id: 'b1-est-back-of-envelope',
	moduleId: 'b1-m4-estimation',
	title: 'Back-of-the-envelope estimation',
	minutes: 16,
	glossary: ['sd-back-of-envelope', 'sd-headroom', 'sd-capacity-planning', 'sd-throughput'],
	objectives: [
		'Turn product assumptions (users, actions, sizes) into requests per second, storage and bandwidth',
		'Use rounding shortcuts (a day ≈ 10⁵ s, powers of ten, decimal vs binary units) without losing the order of magnitude',
		'Estimate CPU capacity and server counts from per-request cost, utilization targets and redundancy',
		'Present estimates with explicit assumptions and identify which assumption dominates',
	],
	skills: ['system-design', 'performance'],
	intro: `Before choosing a database or drawing boxes, a designer asks: **how big is this?** Ten requests per second and a few gigabytes fit on one small server; a hundred thousand requests per second and petabytes do not. Back-of-the-envelope estimation gets the **order of magnitude** right in minutes, so later decisions rest on numbers instead of vibes.

The method is always the same: write down **assumptions** (daily active users, actions per user, read/write ratio, object sizes, retention, peak-to-average ratio), convert to **per-second rates** (a day is 86,400 s, about 10⁵), then derive **storage** (rate × size × time × replicas), **bandwidth** (rate × response size, in bits for network links), and **compute** (rate × CPU per request ÷ usable cores per server).

The goal is not precision. A factor of 2 rarely changes the design; a factor of 100 always does. What matters is that each number is traceable to a stated assumption, so anyone can challenge it — and that you notice which assumption dominates the result.`,
	analogy: `Planning a **wedding dinner**. You don't know exactly who will come, but 150 invited × ~80% attendance ≈ 120 guests; ~1.5 plates each ≈ 180 plates; one cook handles ~30 plates an hour, dinner lasts 2 hours, so ~3 cooks plus one spare in case someone is sick. You might be off by 10%, but you'll never mistakenly book a kitchen for 12 or for 1,200. That's the whole skill: rough, explicit, and in the right order of magnitude.`,
	visual: {
		spec: { kind: 'scale', props: { scenario: 'horizontal-scaling' } },
		caption: `A **simulation** of adding servers behind a load balancer as traffic grows. Use your estimate (peak requests/s, CPU per request) to predict how many servers keep utilization under your target, then check the prediction against the simulator. Assumptions are listed in the panel.`,
	},
	moreVisuals: [
		{
			spec: { kind: 'net', props: { scenario: 'latency-numbers' } },
			caption: `The latency ladder is the other half of estimation: rates and sizes tell you **how much**, latencies tell you **how fast** each operation can be. A model with order-of-magnitude figures (see the memory hierarchy lesson for sources).`,
		},
	],
	internals: `### Numbers to keep in your head
- A day is 86,400 s ≈ **10⁵ s** (dividing by 10⁵ instead of 86,400 understates the rate by ~14%); a month ≈ 2.6 × 10⁶ s; a year ≈ 3.2 × 10⁷ s.
- **1 million per day ≈ 12 per second.** 1 billion per day ≈ 12,000 per second.
- Powers of ten for sizes: KB 10³, MB 10⁶, GB 10⁹, TB 10¹², PB 10¹⁵ bytes. Binary units (KiB = 2¹⁰, MiB = 2²⁰ …) differ by 2.4% at KiB and ~10% at TiB — irrelevant for estimates, but say which you mean.
- **Bits vs bytes**: network links are quoted in bits per second. 1 Gbit/s ≈ 125 MB/s. Forgetting the factor 8 is the most common estimation bug.
- Typical object sizes: a database row or short JSON document: hundreds of bytes to a few KB; a compressed photo: hundreds of KB to a few MB; a minute of HD video: tens of MB. Measure your own when you can.

### The pipeline
1. **Traffic**: DAU × actions per user per day ÷ 86,400 = average QPS, split into reads and writes. Multiply by a **peak factor** (2–10× is common; measure your own traffic shape) for the busiest period.
2. **Storage**: writes per day × bytes per record × retention days × replicas (+ indexes, + overhead). Compare against one machine's disk and your database's comfortable size.
3. **Bandwidth**: peak QPS × response size (egress) and × request size (ingress); ×8 for bits per second.
4. **Compute**: peak QPS × CPU seconds per request = busy cores. Divide by (cores per server × target utilization), round up, then add **redundancy** (N+1, or a spare per zone).
5. **Memory/cache**: the hot set — e.g. 20% of items get 80% of reads — × item size. Does it fit in one cache node?

### Sanity checks
- Compare with known capacities (one Postgres instance, one NIC, one Redis node) — order of magnitude only.
- Cross-check two ways (from users and from business metrics like orders per day).
- Ask which assumption, if 10× wrong, would change the design. That's what to measure or clarify first.`,
	architecture: {
		spec: {
			kind: 'arch',
			props: {
				title: 'The estimate, attached to the design',
				design: {
					nodes: [
						{ id: 'u', kind: 'client', label: 'Users (10M DAU)', x: 90, y: 300 },
						{ id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 300, y: 300, config: { peakRPS: 3507 } },
						{ id: 'api', kind: 'go-service', label: 'Go shortener API', x: 520, y: 300, replicas: 2, config: { busyCoresAtPeak: 3.5, coresPerServer: 8, rule: 'N+1' } },
						{ id: 'cache', kind: 'redis', label: 'Redis (hot links)', x: 760, y: 160, config: { readsShare: '~99% of traffic' } },
						{ id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 760, y: 440, replicas: 3, config: { newDataPerYear: '182.5 GB', after10y: '5.5 TB with 3 replicas', writeRPS: 11.6 } },
					],
					edges: [
						{ id: 'e1', from: 'u', to: 'lb', protocol: 'https', label: '~28 Mbit/s peak egress' },
						{ id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
						{ id: 'e3', from: 'api', to: 'cache', protocol: 'redis' },
						{ id: 'e4', from: 'api', to: 'db', protocol: 'sql' },
					],
					flows: [
						{
							id: 'f1',
							name: 'Redirect (read path)',
							steps: [
								{ edge: 'e1' },
								{ edge: 'e2' },
								{ edge: 'e3', note: 'Most reads hit the cache.' },
								{ edge: 'e3', reverse: true },
								{ edge: 'e2', reverse: true },
								{ edge: 'e1', reverse: true, note: 'A ~1 KB 301/302 response.' },
							],
						},
						{
							id: 'f2',
							name: 'Create link (write path)',
							steps: [
								{ edge: 'e1' },
								{ edge: 'e2' },
								{ edge: 'e4', note: '~12 writes/s: trivial for one primary.' },
								{ edge: 'e4', reverse: true },
								{ edge: 'e2', reverse: true },
								{ edge: 'e1', reverse: true },
							],
						},
					],
				},
			},
		},
		caption: `Numbers from this lesson's example annotated on the design. They justify the shape: a small stateless API tier (sized by redundancy, not CPU), a cache for the read-heavy path, and a single primary database whose storage — not write rate — is the long-term concern.`,
	},
	tradeoffs: `- **Precision vs speed**: an estimate within 2–3× in five minutes beats a precise model next week for early design decisions. Refine only the assumptions that drive the design.
- **Peak vs average sizing**: sizing for average is cheap and fails at peak; sizing for the absolute peak wastes money most of the day. Autoscaling, queues (to smooth writes) and caches change which peak you must absorb synchronously.
- **Conservative vs optimistic assumptions**: rounding everything up compounds into a design that is 10× too big. Round to convenient numbers, state them, and apply one explicit safety margin at the end.
- **Redundancy often dominates small systems**: when CPU says "one server", availability still says "at least two, in different zones".`,
	example: {
		code: `package main

import (
	"fmt"
	"math"
	"time"
)

const secondsPerDay = 86_400 // ≈ 10^5 for mental math

// human formats a quantity with decimal (SI) prefixes, as capacity plans usually do.
func human(v float64, unit string) string {
	prefixes := []string{"", "K", "M", "G", "T", "P"}
	i := 0
	for v >= 1000 && i < len(prefixes)-1 {
		v /= 1000
		i++
	}
	return fmt.Sprintf("%.1f %s%s", v, prefixes[i], unit)
}

// Assumptions for a link-shortener. Every estimate is only as good as these:
// write them down and say where each comes from.
const (
	dailyActiveUsers = 10_000_000
	linksPerUserDay  = 0.1   // 1 in 10 users creates a link per day
	readsPerWrite    = 100   // each link is opened ~100 times
	bytesPerLink     = 500   // URL + short code + metadata + index overhead
	bytesPerRedirect = 1_000 // response headers on the wire
	retentionYears   = 10
	replicas         = 3
	peakFactor       = 3 // busiest hour vs daily average
	cpuPerRequest    = time.Millisecond
	coresPerServer   = 8
	targetUtil       = 0.6 // leave headroom for spikes and failover
)

func main() {
	writesPerDay := dailyActiveUsers * linksPerUserDay
	readsPerDay := writesPerDay * readsPerWrite
	writeQPS := writesPerDay / secondsPerDay
	readQPS := readsPerDay / secondsPerDay
	peakQPS := (writeQPS + readQPS) * peakFactor
	fmt.Printf("writes: %s/day = %.1f/s\\n", human(writesPerDay, ""), writeQPS)
	fmt.Printf("reads:  %s/day = %.0f/s\\n", human(readsPerDay, ""), readQPS)
	fmt.Printf("peak:   %.0f requests/s\\n", peakQPS)

	perYear := writesPerDay * bytesPerLink * 365
	total := perYear * retentionYears * replicas
	fmt.Println("new data per year:", human(perYear, "B"))
	fmt.Println("stored after 10y x3 replicas:", human(total, "B"))

	egress := readQPS * peakFactor * bytesPerRedirect
	fmt.Printf("peak egress: %s/s = %s\\n", human(egress, "B"), human(egress*8, "bit/s"))

	busyCores := peakQPS * cpuPerRequest.Seconds()
	servers := int(math.Ceil(busyCores / (coresPerServer * targetUtil)))
	fmt.Printf("busy cores at peak: %.1f -> servers for CPU: %d, with N+1: %d\\n", busyCores, servers, servers+1)
}
`,
		runnable: true,
		expectedOutput: `writes: 1.0 M/day = 11.6/s
reads:  100.0 M/day = 1157/s
peak:   3507 requests/s
new data per year: 182.5 GB
stored after 10y x3 replicas: 5.5 TB
peak egress: 3.5 MB/s = 27.8 Mbit/s
busy cores at peak: 3.5 -> servers for CPU: 1, with N+1: 2`,
	},
	walkthrough: [
		{ lines: [9, 20], text: 'A day is 86,400 s (≈ 10⁵ for mental math). `human` prints decimal prefixes, which is how disks, network links and capacity plans are quoted.' },
		{ lines: [22, 36], text: 'The assumptions, as named constants with comments. This block **is** the estimate — everything below is arithmetic. In an interview or design doc, say each of these out loud and invite correction.' },
		{ lines: [39, 46], text: 'Traffic: 10M users × 0.1 = 1M new links/day ≈ 11.6 writes/s; 100 reads per write ≈ 1,157 reads/s; ×3 for the peak hour ≈ 3,500 requests/s. A read-heavy system: cache the read path.' },
		{ lines: [48, 51], text: 'Storage: 1M × 500 B = 500 MB/day ≈ 182.5 GB/year; 10 years × 3 replicas ≈ 5.5 TB. Comfortable for a single database cluster; no sharding needed on day one.' },
		{ lines: [53, 54], text: 'Bandwidth: peak reads × 1 KB ≈ 3.5 MB/s ≈ 28 Mbit/s. Note the ×8 for bits. Tiny compared with a 10 Gbit/s NIC.' },
		{ lines: [56, 58], text: 'Compute: 3,507 req/s × 1 ms CPU = 3.5 busy cores; a server offers 8 × 0.6 = 4.8 usable cores, so 1 server for CPU — and 2 for redundancy. The binding constraint is availability, not capacity.' },
	],
	failureExperiment: {
		spec: { kind: 'scale', props: { scenario: 'horizontal-scaling' } },
		instructions: `Stress the **assumptions**, not the servers:

1. In the example, the product goes viral: set \`peakFactor = 20\`. Peak load rises to ~23,000 req/s and CPU needs ~5 servers + 1. Which number did **not** change? (Storage — it depends on writes per day, not peaks.)
2. Someone assumed redirects are tiny, but the service now returns a 50 KB preview page: set \`bytesPerRedirect = 50_000\` with \`peakFactor = 20\`. Peak egress becomes ~1.2 GB/s ≈ 9 Gbit/s — now the **network** (and CDN bill) is the constraint, not CPU.
3. Set \`cpuPerRequest = 20 * time.Millisecond\` (an unindexed query in the handler). Busy cores jump 20× (3.5 → 70) and servers for CPU go from 1 to 15. One bad assumption about per-request cost dominates every other choice.
4. In the simulator, set the arrival rate to your step-1 peak and add servers until utilization is under 60%. Did the simulator agree with your arithmetic? If not, which of its stated assumptions differs from yours?`,
	},
	production: `- **Replace assumptions with measurements** as soon as the system exists: real peak factors, object sizes, CPU per request (from profiles), cache hit ratios.
- **Track growth**: storage and traffic growth rates turn today's estimate into "we run out of disk in 7 months" — schedule the work before the cliff.
- **Cost is an estimate too**: multiply servers, storage and egress by your provider's prices; egress and storage often dominate a quiet system's bill.
- **Keep headroom for failure**: losing one of N servers (or a zone) must not push the rest past their target utilization.
- **Load test to confirm**: estimates choose the design; load tests validate the capacity before launch.`,
	mistakes: [
		{
			title: 'Mixing bits and bytes',
			wrong: `needMbps := qps * responseBytes / 1_000_000 // this is MB/s, not Mbit/s`,
			right: `needMbps := qps * responseBytes * 8 / 1_000_000 // bits per second`,
			explanation: 'Links are quoted in bits per second; payloads in bytes. Forgetting ×8 under-estimates bandwidth by 8×, enough to turn "plenty of headroom" into "saturated NIC".',
		},
		{
			title: 'Sizing for the daily average',
			explanation: 'Traffic is not flat: evenings, Mondays, launches and retries all spike it. Estimate the peak (peak factor × average) and size synchronous paths for it — or deliberately smooth it with queues.',
		},
		{
			title: 'Unstated or compounding assumptions',
			explanation: 'An estimate without its assumptions can\'t be checked or updated. And rounding every input up "to be safe" multiplies: five 2× margins make a 32× over-built system. State assumptions plainly and add one margin at the end.',
		},
		{
			title: 'Forgetting replication, indexes and overhead',
			explanation: 'Raw data × retention is only the start: replicas (often 3×), indexes, write-ahead logs, backups and free-space headroom can easily triple the disk you actually need.',
		},
	],
	bestPractices: [
		'Write assumptions first, as named values, with where each came from.',
		'Convert everything to per-second rates and SI units; keep bits and bytes explicit.',
		'Estimate peak, not just average; add redundancy (N+1, per-zone) after the capacity math.',
		'Find the dominant assumption and validate it first.',
		'Round to convenient numbers and keep the order of magnitude; precision comes later from measurement.',
	],
	quiz: [
		{
			kind: 'mcq',
			prompt: 'A service receives 1 billion requests per day, evenly spread. Roughly how many requests per second is that?',
			options: ['About 1,200', 'About 12,000', 'About 120,000', 'About 1,000,000'],
			answer: 1,
			explanation: '10⁹ / 86,400 ≈ 11,600, or with the shortcut 10⁹ / 10⁵ = 10,000. Either way, ~10⁴ per second — before applying a peak factor.',
		},
		{
			kind: 'mcq',
			prompt: 'You store 5 million new 2 KB records per day for 3 years with 3 replicas. What order of magnitude is the total?',
			options: ['About 30 GB', 'About 300 GB', 'About 30 TB', 'About 3 PB'],
			answer: 2,
			explanation: '5×10⁶ × 2×10³ B = 10¹⁰ B = 10 GB/day; × ~1,100 days ≈ 11 TB; × 3 replicas ≈ 33 TB.',
		},
		{
			kind: 'predict',
			prompt: '50 million events per day. What does this print?',
			code: `package main

import "fmt"

func main() {
	const perDay = 50_000_000
	exact := perDay / 86_400
	mental := perDay / 100_000 // "a day is about 10^5 seconds"
	fmt.Println(exact, mental, exact*3)
}
`,
			answer: '578 500 1734',
			explanation: 'Exact: 50,000,000 / 86,400 = 578 per second (integer division). The 10⁵ shortcut gives 500 — 14% low, harmless for estimation. With a 3× peak factor, plan for ~1,700/s.',
		},
		{
			kind: 'findbug',
			prompt: 'This capacity check concludes one NIC is enough. Click the line with the bug.',
			code: `package main

import "fmt"

func main() {
	const peakQPS = 20_000
	const responseBytes = 100_000 // 100 KB product images
	const nicMbps = 10_000        // one 10 Gbit/s network card

	needMbps := peakQPS * responseBytes / 1_000_000
	fmt.Println("need", needMbps, "Mbit/s of", nicMbps)
	if needMbps < nicMbps {
		fmt.Println("one server's NIC is enough")
	}
}
`,
			bugLines: [10],
			explanation: '20,000 × 100 KB = 2,000 **MB/s** — that is bytes. In bits it is 16,000 Mbit/s, which exceeds a 10 Gbit/s NIC. Multiply by 8 before comparing with link speeds (and then use a CDN for images).',
		},
	],
	exercises: [
		{
			id: 'b1-est-storage',
			title: 'EstimateStorage',
			kind: 'complete',
			difficulty: 'easy',
			prompt: 'Implement `EstimateStorage(recordsPerDay, bytesPerRecord int64, days, replicas int) int64`: total bytes after keeping every record for `days` days, stored `replicas` times. Return 0 if any input is zero or negative. Use `int64` arithmetic throughout — petabyte-scale results overflow 32-bit integers.',
			starter: `package main

import "fmt"

// EstimateStorage returns the total bytes stored after keeping recordsPerDay
// records of bytesPerRecord for days, with each byte stored replicas times.
func EstimateStorage(recordsPerDay, bytesPerRecord int64, days, replicas int) int64 {
	// TODO
	return recordsPerDay * bytesPerRecord
}

func main() {
	// 1M records/day x 500 B x 365 days x 3 replicas
	fmt.Println(EstimateStorage(1_000_000, 500, 365, 3))
}
`,
			solution: `package main

import "fmt"

// EstimateStorage returns the total bytes stored after keeping recordsPerDay
// records of bytesPerRecord for days, with each byte stored replicas times.
func EstimateStorage(recordsPerDay, bytesPerRecord int64, days, replicas int) int64 {
	if recordsPerDay <= 0 || bytesPerRecord <= 0 || days <= 0 || replicas <= 0 {
		return 0
	}
	return recordsPerDay * bytesPerRecord * int64(days) * int64(replicas)
}

func main() {
	// 1M records/day x 500 B x 365 days x 3 replicas
	fmt.Println(EstimateStorage(1_000_000, 500, 365, 3))
}
`,
			hints: [
				'Total = recordsPerDay × bytesPerRecord × days × replicas.',
				'Convert `days` and `replicas` with `int64(...)` before multiplying.',
				'Check for non-positive inputs first and return 0.',
			],
			check: {
				type: 'test',
				testCode: `package main

import "testing"

func TestEstimateStorage(t *testing.T) {
	cases := []struct {
		perDay, size int64
		days, reps   int
		want         int64
	}{
		{1_000_000, 500, 365, 3, 547_500_000_000},               // 547.5 GB
		{1_000_000, 500, 3650, 1, 1_825_000_000_000},            // 1.825 TB
		{100_000_000, 2_000, 365 * 5, 3, 1_095_000_000_000_000}, // ~1.1 PB: needs int64
		{1, 1, 1, 1, 1},
		{0, 500, 10, 3, 0},
		{10, 500, 0, 3, 0},
		{10, 500, 10, 0, 0},
		{-5, 500, 10, 3, 0},
	}
	for _, c := range cases {
		if got := EstimateStorage(c.perDay, c.size, c.days, c.reps); got != c.want {
			t.Errorf("EstimateStorage(%d, %d, %d, %d) = %d, want %d", c.perDay, c.size, c.days, c.reps, got, c.want)
		}
	}
}
`,
			},
			expectedOutputDescription: '1M records/day × 500 B × 365 days × 3 replicas = 547,500,000,000 bytes (≈ 547.5 GB).',
		},
		{
			id: 'b1-est-servers',
			title: 'ServersNeeded',
			kind: 'challenge',
			difficulty: 'medium',
			prompt: `Implement \`ServersNeeded(peakQPS float64, cpuPerReq time.Duration, cores int, targetUtil float64, spare int) int\`:

1. Busy cores at peak = \`peakQPS × cpuPerReq\` (in seconds).
2. Usable cores per server = \`cores × targetUtil\`.
3. Servers for capacity = busy ÷ usable, **rounded up**, and at least 1 (even an idle service needs somewhere to run).
4. Add \`spare\` servers for redundancy.

Exact results must not round up by accident: 40 busy cores on servers with 4 usable cores is 10 servers, not 11.`,
			starter: `package main

import (
	"fmt"
	"time"
)

// ServersNeeded returns how many servers handle peakQPS when each request
// costs cpuPerReq of CPU time, each server has cores cores, and servers should
// run at most targetUtil busy (0 < targetUtil <= 1). It adds spare servers for
// redundancy and never returns less than 1 + spare.
func ServersNeeded(peakQPS float64, cpuPerReq time.Duration, cores int, targetUtil float64, spare int) int {
	// TODO: busy cores = QPS x CPU seconds per request; divide by usable cores per server.
	return 1
}

func main() {
	fmt.Println(ServersNeeded(3507, time.Millisecond, 8, 0.6, 1))
	fmt.Println(ServersNeeded(50_000, 4*time.Millisecond, 16, 0.5, 2))
}
`,
			solution: `package main

import (
	"fmt"
	"math"
	"time"
)

// ServersNeeded returns how many servers handle peakQPS when each request
// costs cpuPerReq of CPU time, each server has cores cores, and servers should
// run at most targetUtil busy (0 < targetUtil <= 1). It adds spare servers for
// redundancy and never returns less than 1 + spare.
func ServersNeeded(peakQPS float64, cpuPerReq time.Duration, cores int, targetUtil float64, spare int) int {
	busyCores := peakQPS * cpuPerReq.Seconds()
	n := int(math.Ceil(busyCores/(float64(cores)*targetUtil) - 1e-9))
	return max(n, 1) + spare
}

func main() {
	fmt.Println(ServersNeeded(3507, time.Millisecond, 8, 0.6, 1))
	fmt.Println(ServersNeeded(50_000, 4*time.Millisecond, 16, 0.5, 2))
}
`,
			hints: [
				'`cpuPerReq.Seconds()` gives the CPU cost as float64 seconds.',
				'`math.Ceil(busy / usable)` rounds up; subtract a tiny epsilon (1e-9) first so 10.000000000000002 doesn\'t become 11.',
				'`max(n, 1) + spare` — the built-in `max` works on ints since Go 1.21.',
			],
			check: {
				type: 'test',
				testCode: `package main

import (
	"testing"
	"time"
)

func TestServersNeeded(t *testing.T) {
	cases := []struct {
		qps   float64
		cpu   time.Duration
		cores int
		util  float64
		spare int
		want  int
	}{
		{3507, time.Millisecond, 8, 0.6, 1, 2},         // 3.5 busy cores fit in one server, +1 spare
		{50_000, 4 * time.Millisecond, 16, 0.5, 2, 27}, // 200 cores / 8 usable = 25, +2
		{10_000, 2 * time.Millisecond, 8, 1.0, 0, 3},   // 20 cores / 8 = 2.5 -> 3
		{8_000, 5 * time.Millisecond, 8, 0.5, 0, 10},   // exactly 40 / 4 = 10, not 11
		{0, time.Millisecond, 8, 0.6, 0, 1},            // idle still needs a server
		{0, time.Millisecond, 8, 0.6, 2, 3},
		{1_000, 100 * time.Microsecond, 4, 0.7, 1, 2},
	}
	for _, c := range cases {
		if got := ServersNeeded(c.qps, c.cpu, c.cores, c.util, c.spare); got != c.want {
			t.Errorf("ServersNeeded(%v qps, %v, %d cores, util %v, spare %d) = %d, want %d", c.qps, c.cpu, c.cores, c.util, c.spare, got, c.want)
		}
	}
}
`,
			},
			expectedOutputDescription: '3,507 req/s at 1 ms CPU on 8-core servers at 60% target needs 1 server for capacity, 2 with one spare.',
		},
	],
	realWorld: `- The [System Design Primer](https://github.com/donnemartin/system-design-primer) includes a powers-of-two table and the latency numbers list as appendix material for exactly this kind of estimation, and works through sizing for its example designs.
- The Google SRE book's [Handling Overload](https://sre.google/sre-book/handling-overload/) chapter argues for modeling capacity in terms of the resources requests actually consume (such as CPU time) rather than raw request counts — the same "QPS × CPU per request" approach used here.
- Generic pattern: early-stage services are almost always sized by **redundancy** (two or three instances across zones), not by CPU; storage growth is usually the first capacity problem that forces a design change.`,
	goConnection: {
		lessons: ['l1-types-numbers', 'l1-vars-constants', 'l1-ops-arith', 'l3-time-basics', 'l3-table-tests'],
		note: `Estimation code is ordinary Go arithmetic with sharp edges: typed and untyped constants (assumptions as \`const\`), integer overflow and division truncation (use \`int64\`, convert deliberately), floating-point rounding before \`math.Ceil\`, and \`time.Duration\` for per-request costs. Table-driven tests are the natural way to pin down an estimator's behavior.`,
	},
	summary: [
		'Estimate from explicit assumptions: users, actions, sizes, retention, peak factor, CPU per request.',
		'A day ≈ 10⁵ s; 1M/day ≈ 12/s; links are in bits (×8), storage in bytes.',
		'Storage = rate × size × time × replicas (+ overhead); compute = peak QPS × CPU time ÷ usable cores, rounded up, plus redundancy.',
		'Aim for the right order of magnitude and find the dominant assumption.',
		'Replace assumptions with measurements once the system runs.',
	],
	furtherReading: [
		{ title: 'System Design Primer: back-of-the-envelope and appendix tables', url: 'https://github.com/donnemartin/system-design-primer', kind: 'repo' },
		{ title: 'Google SRE book: Handling Overload', url: 'https://sre.google/sre-book/handling-overload/', kind: 'book' },
		{ title: 'Latency numbers every programmer should know (gist)', url: 'https://gist.github.com/jboner/2841832', kind: 'repo' },
		{ title: 'roadmap.sh: System Design', url: 'https://roadmap.sh/system-design', kind: 'tutorial' },
	],
	thinking: {
		model: 'An estimate is a chain of multiplications from a few stated guesses (users, actions, size, time, copies). Its value is not the final number but seeing which guess dominates and which order of magnitude you are in: 10 servers or 1,000, gigabytes or petabytes.',
		questions: [
			'What are the inputs, written down: users, actions per user, bytes per action, retention, peak factor?',
			'Which single assumption, if it doubled, would change the design?',
			'Am I sizing for the peak or for the daily average?',
			'Bits or bytes, decimal or binary units?',
			'Did I include replication, indexes, headroom and redundancy, not only raw data?',
		],
		approach: [
			'State each assumption with a round number and a one-line reason.',
			'Convert to per-second rates (a day is about 10⁵ seconds) and multiply by a peak factor.',
			'Compute storage, bandwidth and compute separately, each with its overheads (replicas, indexes, utilisation target).',
			'Round to one significant figure and name the order of magnitude.',
			'Find the dominant term and say what design choice it forces; revisit the estimate with real measurements once the system runs.',
		],
		rulesOfThumb: [
			'1 million per day is about 12 per second; multiply by 2 to 10 for the peak depending on how bursty the traffic is.',
			'Network links are quoted in bits per second, storage in bytes; divide by 8.',
			'If two estimates differ by less than a factor of two, the design is the same; argue about the factors of 10.',
			'Plan servers for peak load at a target utilisation, plus at least one spare (N+1) so a failure does not overload the rest.',
		],
		misconceptions: [
			{ myth: 'An estimate is useless unless it is accurate.', reality: 'Its job is to rule designs in or out. Being within a factor of a few is enough to know whether one database will do or you need sharding.' },
		],
		models: ['estimate-first', 'first-principles-physics', 'read-write-ratio'],
	},
}
