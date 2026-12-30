import type { Lesson } from '../../../../types/content.ts'

export const lesson: Lesson = {
	id: 'b1-cs-memory-latency',
	moduleId: 'b1-m1-machines',
	title: 'The memory hierarchy and latency numbers',
	minutes: 14,
	glossary: ['sd-latency', 'sd-throughput', 'false-sharing'],
	objectives: [
		'Name the levels of the memory/storage hierarchy and their approximate latencies',
		'Reason in orders of magnitude: what is 100× or 1,000,000× slower than what',
		'Explain locality and why caches (CPU, in-memory, CDN) work',
		'Estimate a request\'s latency budget from the operations it performs',
	],
	skills: ['cs-foundations', 'performance'],
	intro: `A CPU can do a simple operation in well under a nanosecond. Fetching a value from main memory takes on the order of **100 ns**; a round trip to another machine in the same datacenter, about **half a millisecond**; a packet across an ocean and back, about **150 ms**. Those gaps — factors of thousands and millions — shape almost every system design decision.

The machine is a **hierarchy**: tiny, fast storage close to the CPU (registers, L1/L2/L3 caches), then larger and slower main memory (DRAM), then SSDs and disks, then other machines across the network. Each level is bigger, cheaper per byte, and slower than the one above.

Designs are mostly about **keeping hot data high in the hierarchy** and **avoiding round trips**: caching in memory instead of re-reading disk, batching ten queries into one, putting a CDN near users, co-locating a service with its database. You don't need exact numbers — you need the **orders of magnitude** in your head.`,
	analogy: `Scale time so that **1 ns becomes 1 second**. Reading L1 cache is half a second — reaching for a pen on your desk. Main memory is under two minutes — walking to the filing cabinet down the hall. A round trip to another server in the same datacenter is **almost six days** — mailing a letter across the country. A packet from California to the Netherlands and back is **nearly five years**. Nobody would mail a letter to fetch something that is in the filing cabinet; that is what an unnecessary network call is.`,
	visual: {
		spec: { kind: 'net', props: { scenario: 'latency-numbers' } },
		caption: `The latency ladder on a log scale (a **model** using published approximate figures). Compare neighbors: each rung is often 10–1000× the previous one. Numbers are order-of-magnitude from the widely cited "latency numbers every programmer should know" list (Jeff Dean / Peter Norvig, ~2012); modern hardware moves individual rungs, not the shape.`,
	},
	moreVisuals: [
		{
			spec: { kind: 'scale', props: { scenario: 'add-cache' } },
			caption: `A **simulation** of putting an in-memory cache in front of a database: each hit replaces a network-plus-disk path with a memory lookup. Vary the hit ratio and watch average and tail latency move.`,
		},
	],
	internals: `### The hierarchy (approximate, ~2012 figures; order of magnitude only)
| Operation | Latency |
|---|---|
| L1 cache reference | 0.5 ns |
| L2 cache reference | 7 ns |
| Mutex lock/unlock (uncontended) | 25 ns |
| Main memory reference | 100 ns |
| Send 1 KB over a 1 Gbps network | 10 µs |
| Random 4 KB read from SSD | 150 µs |
| Read 1 MB sequentially from memory | 250 µs |
| Round trip within the same datacenter | 500 µs |
| Read 1 MB sequentially from SSD | 1 ms |
| Disk seek (spinning disk) | 10 ms |
| Read 1 MB sequentially from disk | 20 ms |
| Packet California → Netherlands → California | 150 ms |

Source: the list attributed to Jeff Dean and Peter Norvig ([gist](https://gist.github.com/jboner/2841832), [Norvig](https://norvig.com/21-days.html#answers)). Modern NVMe SSDs are considerably faster than the 2012 SSD row, and caches vary by CPU; the **ratios between tiers** are what stay useful. Intercontinental latency is bounded by physics: light in fiber travels about 200,000 km/s, so no hardware upgrade removes it.

### Why caches work: locality
- **Temporal locality**: data used now is likely to be used again soon (a hot user record, a popular page).
- **Spatial locality**: data near what you just used is likely next. CPUs fetch memory in **cache lines** (commonly 64 bytes), so iterating a contiguous slice is far faster than chasing pointers across the heap. Disks and SSDs prefer large sequential reads for the same reason.

The same idea repeats at every scale: CPU caches in front of DRAM, the OS **page cache** in front of disk, Redis in front of PostgreSQL, a CDN in front of your origin.

### Latency vs bandwidth
Latency is how long one operation takes; bandwidth is how many bytes per second flow once it's going. Reading 1 MB from memory is ~250 µs mostly because of size, while one datacenter round trip is ~500 µs no matter how small the message. That is why **batching** helps: one round trip carrying 100 items beats 100 round trips.`,
	deepDive: `**Go-specific consequences.** Go slices of values (\`[]Point\`) are contiguous and cache-friendly; slices of pointers (\`[]*Point\`) scatter objects across the heap and each element may be a cache miss. Struct field order affects size via padding. Allocation pressure costs twice: allocation itself and GC work that touches memory. For a specific hot path, measure with \`go test -bench\` and \`pprof\` instead of guessing — the latency table tells you *where to look*, profiling tells you *what is true*.

**Queueing turns latency into more latency.** A disk with 10 ms seeks serves about 100 random reads per second; at 90 requests per second, waiting time in the queue dominates. That connection between service time and throughput is the subject of the latency and throughput lesson.`,
	architecture: {
		spec: {
			kind: 'arch',
			props: {
				title: 'Where the time goes in one request',
				design: {
					nodes: [
						{ id: 'u', kind: 'client', label: 'User (other continent)', x: 80, y: 300 },
						{ id: 'cdn', kind: 'cdn', label: 'CDN edge (near user)', x: 280, y: 160, config: { latency: 'tens of ms RTT from user' } },
						{ id: 'api', kind: 'go-service', label: 'Go API', x: 520, y: 300, config: { inProcessCache: '~100 ns per memory reference' } },
						{ id: 'r', kind: 'redis', label: 'Redis (same DC)', x: 800, y: 160, config: { rtt: '~0.5 ms' } },
						{ id: 'db', kind: 'postgres', label: 'PostgreSQL (same DC)', x: 800, y: 440, config: { rtt: '~0.5 ms + disk/SSD on cache miss' } },
					],
					edges: [
						{ id: 'e1', from: 'u', to: 'cdn', protocol: 'https', label: 'static assets' },
						{ id: 'e2', from: 'u', to: 'api', protocol: 'https', label: '~150 ms RTT' },
						{ id: 'e3', from: 'api', to: 'r', protocol: 'redis' },
						{ id: 'e4', from: 'api', to: 'db', protocol: 'sql' },
					],
					flows: [
						{
							id: 'f1',
							name: 'Dynamic page',
							steps: [
								{ edge: 'e2', note: 'Crossing an ocean: ~150 ms round trip, dominates everything inside the DC.' },
								{ edge: 'e3', note: 'Cache lookup: ~0.5 ms round trip.' },
								{ edge: 'e3', reverse: true },
								{ edge: 'e4', note: 'Cache miss: another round trip plus storage.' },
								{ edge: 'e4', reverse: true },
								{ edge: 'e2', reverse: true },
							],
						},
						{ id: 'f2', name: 'Static asset from CDN', steps: [{ edge: 'e1', note: 'Served from an edge near the user.' }, { edge: 'e1', reverse: true }] },
					],
				},
			},
		},
		caption: `The latency table drawn as an architecture: geography first (CDN near users), then round trips inside the datacenter, then storage. Optimize the biggest term first.`,
	},
	tradeoffs: `- **Memory vs network vs disk**: keeping data in-process is fastest but per-instance, limited by RAM, and lost on restart; a shared cache (Redis) costs a network round trip but is shared and larger; the database is the durable source of truth but slowest on a miss.
- **Caching costs correctness work**: every cache adds staleness and invalidation decisions. Don't cache what is already fast enough.
- **Batching trades latency for throughput**: waiting to fill a batch adds delay to the first item but saves round trips overall.
- **Going global** (edge/CDN, multi-region) removes the speed-of-light term for reads, but writes that need agreement across regions pay it again.`,
	example: {
		code: `package main

import (
	"fmt"
	"time"
)

// Approximate latencies (~2012 list attributed to Jeff Dean / Peter Norvig).
// Orders of magnitude for reasoning, not benchmarks of your hardware.
type op struct {
	name string
	ns   float64
}

var ladder = []op{
	{"L1 cache reference", 0.5},
	{"L2 cache reference", 7},
	{"Main memory reference", 100},
	{"Send 1 KB over 1 Gbps network", 10_000},
	{"Random 4 KB read from SSD", 150_000},
	{"Round trip within same datacenter", 500_000},
	{"Disk seek", 10_000_000},
	{"Packet CA -> Netherlands -> CA", 150_000_000},
}

// human rescales so that 1 ns becomes 1 second.
func human(ns float64) string {
	s := ns
	switch {
	case s < 60:
		return fmt.Sprintf("%.1f seconds", s)
	case s < 3600:
		return fmt.Sprintf("%.1f minutes", s/60)
	case s < 86400:
		return fmt.Sprintf("%.1f hours", s/3600)
	case s < 365*86400:
		return fmt.Sprintf("%.1f days", s/86400)
	default:
		return fmt.Sprintf("%.1f years", s/(365*86400))
	}
}

func main() {
	for _, o := range ladder {
		d := time.Duration(o.ns) // sub-nanosecond values truncate to 0s
		fmt.Printf("%-34s %-8v ~ %s\\n", o.name, d, human(o.ns))
	}

	// A request budget: 3 DB queries, each one same-DC round trip
	// plus one random SSD read on a cache miss.
	rtt := 500 * time.Microsecond
	ssd := 150 * time.Microsecond
	query := rtt + ssd
	fmt.Println("one query:          ", query)
	fmt.Println("3 queries in series:", 3*query)
	fmt.Println("3 queries at once:  ", query)
	fmt.Println("plus one ocean RTT: ", 3*query+150*time.Millisecond)
}
`,
		runnable: true,
		expectedOutput: `L1 cache reference                 0s       ~ 0.5 seconds
L2 cache reference                 7ns      ~ 7.0 seconds
Main memory reference              100ns    ~ 1.7 minutes
Send 1 KB over 1 Gbps network      10µs     ~ 2.8 hours
Random 4 KB read from SSD          150µs    ~ 1.7 days
Round trip within same datacenter  500µs    ~ 5.8 days
Disk seek                          10ms     ~ 115.7 days
Packet CA -> Netherlands -> CA     150ms    ~ 4.8 years
one query:           650µs
3 queries in series: 1.95ms
3 queries at once:   650µs
plus one ocean RTT:  151.95ms`,
	},
	walkthrough: [
		{ lines: [8, 24], text: 'The ladder as data. Each entry is an approximate figure from the cited list; `float64` nanoseconds so 0.5 ns can be expressed.' },
		{ lines: [26, 41], text: '`human` applies the "1 ns = 1 second" rescaling and picks a readable unit. This is the trick for building intuition: a datacenter round trip is days, an ocean round trip is years.' },
		{ lines: [43, 47], text: 'Print each rung. `time.Duration` is an integer count of nanoseconds, so 0.5 ns truncates to `0s` — a small reminder that `Duration` cannot represent sub-nanosecond times.' },
		{ lines: [49, 53], text: 'A request budget: each query is one round trip plus one SSD read on a miss — about 650 µs.' },
		{ lines: [54, 56], text: 'Three **sequential** queries cost 3×; three **independent** queries issued concurrently (e.g. with goroutines) cost about 1×. Removing round trips from the critical path is the cheapest latency win.' },
		{ lines: [57, 57], text: 'But if the user is across an ocean, the 150 ms network term dwarfs everything inside the datacenter. Fix the biggest term first (CDN, regional deployment).' },
	],
	failureExperiment: {
		instructions: `Turn the example into an experiment about **where latency hides**. These are model calculations, run them in the playground:

1. Change the request to make **10 sequential queries** (an N+1 query pattern: one query per item in a list). How does it compare with the single ocean RTT? Now make it 100.
2. Make each query a **cache miss on a spinning disk**: replace \`ssd\` with \`10 * time.Millisecond\` (disk seek). Three sequential queries now cost ~31.5 ms. What does a 90%-hit in-memory cache in front of it buy? (Expected time ≈ 0.9 × hit cost + 0.1 × miss cost.)
3. Put the database in **another region** (RTT 70 ms) and keep 3 sequential queries. What is the only fix that really helps: faster disks, more CPU, or fewer round trips / moving the service next to its data?

What you should see: round trips multiply, storage misses add, and geography beats hardware.`,
	},
	production: `- **Measure, then trust the ladder.** Use tracing (spans per DB/cache call) to see how many round trips a request makes; the count of sequential network calls is often the whole story.
- **Co-locate** services with their databases (same region, ideally same availability zone); cross-AZ round trips are usually still sub-millisecond but cost money per GB on many clouds, cross-region round trips cost tens of ms.
- **Kill N+1 queries**: batch (\`WHERE id = ANY($1)\`), join, or prefetch.
- **Cache deliberately**: in-process for tiny hot data, shared cache for larger hot sets, CDN for static and cacheable content. Monitor hit ratio — a cache with a 20% hit ratio is mostly latency overhead.
- **Mind memory locality in hot paths**: contiguous data, fewer pointers, fewer allocations. Profile with \`pprof\` before optimizing.`,
	mistakes: [
		{
			title: 'Sequential calls that could be concurrent',
			wrong: `user := fetchUser(ctx, id)     // 1 RTT
orders := fetchOrders(ctx, id) // 1 RTT, independent of user
recs := fetchRecs(ctx, id)     // 1 RTT, independent of both`,
			right: `var g errgroup.Group
g.Go(func() (err error) { user, err = fetchUser(ctx, id); return })
g.Go(func() (err error) { orders, err = fetchOrders(ctx, id); return })
g.Go(func() (err error) { recs, err = fetchRecs(ctx, id); return })
err := g.Wait() // ~1 RTT total`,
			explanation: 'Independent calls in series add their latencies. Issued concurrently, the request costs roughly the slowest call. (Each closure returns its own named `err`, so the goroutines never share an error variable; each result variable is written by exactly one goroutine and read only after `Wait`. `errgroup` lives in `golang.org/x/sync`.)',
		},
		{
			title: 'One query per item (N+1)',
			wrong: `for _, id := range ids {
	err := db.QueryRow("SELECT ... WHERE id = $1", id).Scan(&p) // N round trips
	// ...
}`,
			right: `rows, _ := db.Query("SELECT ... WHERE id = ANY($1)", ids) // 1 round trip`,
			explanation: 'At ~0.5 ms per same-DC round trip, 200 items cost ~100 ms before the database does any work. Batch into one query.',
		},
		{
			title: 'Optimizing CPU when the time is in the network',
			explanation: 'Shaving microseconds off JSON encoding does nothing for a request that makes four sequential cross-region calls. Profile and trace first; fix the largest term (round trips, geography, disk misses) before micro-optimizing.',
		},
	],
	bestPractices: [
		'Memorize orders of magnitude, not digits: ~100 ns memory, ~100 µs SSD, ~0.5 ms datacenter RTT, ~10 ms disk seek, ~100+ ms intercontinental.',
		'Count round trips on the critical path; make independent calls concurrent and batch dependent ones.',
		'Keep hot data as high in the hierarchy as correctness allows, and monitor cache hit ratios.',
		'Put data close to users (CDN, regions) when geography dominates.',
		'Cite sources for latency figures and label them approximate; verify with your own measurements.',
	],
	quiz: [
		{
			kind: 'mcq',
			prompt: 'Roughly how many times slower is a round trip within the same datacenter than a main memory reference?',
			options: ['About 5×', 'About 50×', 'About 5,000×', 'About 5,000,000×'],
			answer: 2,
			explanation: '~500 µs / ~100 ns = 5,000. That is why in-process caching of hot data is so effective — and why chatty service-to-service calls hurt.',
		},
		{
			kind: 'mcq',
			prompt: 'A page handler makes 20 **sequential** calls to a service in the same datacenter. Ignoring server work, what is a rough lower bound on latency from round trips alone?',
			options: ['About 0.01 ms', 'About 10 ms', 'About 150 ms', 'About 3 s'],
			answer: 1,
			explanation: '20 × ~0.5 ms ≈ 10 ms. Making independent calls concurrent, or batching them, cuts this to roughly one round trip.',
		},
		{
			kind: 'predict',
			prompt: 'What does this print?',
			code: `package main

import (
	"fmt"
	"time"
)

func main() {
	rtt := 500 * time.Microsecond
	calls := 4
	serial := time.Duration(calls) * rtt
	concurrent := rtt
	fmt.Println(serial, concurrent, int64(serial/concurrent))
}
`,
			answer: '2ms 500µs 4',
			explanation: '`time.Duration` prints with a readable unit (`2ms`, `500µs`). Dividing two Durations yields another `Duration` (it would print as `4ns`), so convert to a plain number for a ratio: four sequential calls cost 4× one concurrent batch.',
		},
		{
			kind: 'findbug',
			prompt: 'This handler is slow under load even though each query is fast. Click the line that causes the most latency.',
			code: `func orderSummary(db *sql.DB, orderID int) ([]Item, error) {
	ids, err := itemIDs(db, orderID)
	if err != nil {
		return nil, err
	}
	items := make([]Item, 0, len(ids))
	for _, id := range ids {
		it, err := loadItem(db, id)
		if err != nil {
			return nil, err
		}
		items = append(items, it)
	}
	return items, nil
}`,
			bugLines: [8],
			explanation: 'One database round trip **per item** (N+1). With 100 items that is ~100 round trips. Load all items in one query (`WHERE id = ANY($1)`) or with a join.',
		},
	],
	exercises: [
		{
			id: 'b1-latency-budget',
			title: 'Compute a request latency budget',
			kind: 'complete',
			difficulty: 'easy',
			prompt: `A request is described as a list of steps, each an operation name and how many times it runs **sequentially**. Implement:

- \`Total(steps []Step, cost map[string]time.Duration) (time.Duration, error)\` — the sum of \`Count × cost\`. Return an error (any non-nil error) if an operation has no cost entry.
- \`Dominant(steps []Step, cost map[string]time.Duration) string\` — the name of the step contributing the most total time (assume all ops are known; on a tie, return the earliest step).`,
			starter: `package main

import (
	"fmt"
	"time"
)

type Step struct {
	Op    string
	Count int
}

func Total(steps []Step, cost map[string]time.Duration) (time.Duration, error) {
	// TODO
	return 0, nil
}

func Dominant(steps []Step, cost map[string]time.Duration) string {
	// TODO
	return ""
}

func main() {
	cost := map[string]time.Duration{
		"memory": 100 * time.Nanosecond,
		"dc-rtt": 500 * time.Microsecond,
		"ssd":    150 * time.Microsecond,
	}
	steps := []Step{{"memory", 1000}, {"dc-rtt", 3}, {"ssd", 2}}
	t, err := Total(steps, cost)
	fmt.Println(t, err, Dominant(steps, cost))
}
`,
			solution: `package main

import (
	"fmt"
	"time"
)

type Step struct {
	Op    string
	Count int
}

func Total(steps []Step, cost map[string]time.Duration) (time.Duration, error) {
	var total time.Duration
	for _, s := range steps {
		c, ok := cost[s.Op]
		if !ok {
			return 0, fmt.Errorf("unknown operation %q", s.Op)
		}
		total += time.Duration(s.Count) * c
	}
	return total, nil
}

func Dominant(steps []Step, cost map[string]time.Duration) string {
	best, bestCost := "", time.Duration(-1)
	for _, s := range steps {
		c := time.Duration(s.Count) * cost[s.Op]
		if c > bestCost {
			best, bestCost = s.Op, c
		}
	}
	return best
}

func main() {
	cost := map[string]time.Duration{
		"memory": 100 * time.Nanosecond,
		"dc-rtt": 500 * time.Microsecond,
		"ssd":    150 * time.Microsecond,
	}
	steps := []Step{{"memory", 1000}, {"dc-rtt", 3}, {"ssd", 2}}
	t, err := Total(steps, cost)
	fmt.Println(t, err, Dominant(steps, cost))
}
`,
			hints: [
				'Multiply with `time.Duration(s.Count) * c` — a Duration times an int needs the conversion.',
				'Use the comma-ok form `c, ok := cost[s.Op]` to detect unknown operations.',
				'For `Dominant`, keep the best name and best cost so far; use `>` (not `>=`) so earlier steps win ties.',
			],
			check: {
				type: 'test',
				testCode: `package main

import (
	"testing"
	"time"
)

func TestBudget(t *testing.T) {
	cost := map[string]time.Duration{
		"memory": 100 * time.Nanosecond,
		"dc-rtt": 500 * time.Microsecond,
		"ssd":    150 * time.Microsecond,
		"ocean":  150 * time.Millisecond,
	}
	steps := []Step{{"memory", 1000}, {"dc-rtt", 3}, {"ssd", 2}}
	got, err := Total(steps, cost)
	if err != nil || got != 1900*time.Microsecond {
		t.Fatalf("Total = %v, %v; want 1.9ms, nil", got, err)
	}
	if d := Dominant(steps, cost); d != "dc-rtt" {
		t.Errorf("Dominant = %q, want dc-rtt", d)
	}
	steps2 := []Step{{"dc-rtt", 100}, {"ocean", 1}}
	if d := Dominant(steps2, cost); d != "ocean" {
		t.Errorf("Dominant = %q, want ocean (150ms > 50ms)", d)
	}
	tie := []Step{{"ssd", 10}, {"memory", 15000}}
	if d := Dominant(tie, cost); d != "ssd" {
		t.Errorf("Dominant on a tie = %q, want the earliest step (ssd)", d)
	}
	if _, err := Total([]Step{{"tape", 1}}, cost); err == nil {
		t.Errorf("Total with unknown op: want an error")
	}
	if got, err := Total(nil, cost); got != 0 || err != nil {
		t.Errorf("Total(nil) = %v, %v; want 0, nil", got, err)
	}
}
`,
			},
			expectedOutputDescription: 'The sample request totals `1.9ms` and is dominated by `dc-rtt`.',
		},
	],
	realWorld: `- The latency table in this lesson comes from Peter Norvig's "Teach Yourself Programming in Ten Years" ([answers section](https://norvig.com/21-days.html#answers)) and the extended list attributed to Jeff Dean ([gist](https://gist.github.com/jboner/2841832)). Colin Scott's [interactive version](https://colin-scott.github.io/personal_website/research/interactive_latency.html) shows how individual rows have changed over the years — the ratios between tiers remain the useful part.
- CDNs exist because of the bottom row: serving content from an edge near the user removes most of the intercontinental round trip for cacheable responses.
- Generic pattern: high-traffic read paths put an in-memory cache (Redis, Memcached) in front of a relational database because a cache hit avoids both the query work and, on a miss in the database's own buffer cache, storage I/O.`,
	goConnection: {
		lessons: ['l2-slices-internals', 'l2-pointers-new-escape', 'l2-value-vs-pointer', 'l3-benchmarks', 'l4-errgroup-semaphore'],
		note: `Memory layout is a Go topic: slices of values are contiguous (cache-friendly), pointers and escapes create scattered heap objects and GC work. Benchmarks are how you check a hypothesis from the latency table on real hardware, and \`errgroup\` is the idiomatic way to issue independent calls concurrently so round trips overlap.`,
	},
	summary: [
		'The hierarchy spans ~9 orders of magnitude: L1 ~0.5 ns, memory ~100 ns, SSD ~100 µs, datacenter RTT ~0.5 ms, disk seek ~10 ms, intercontinental ~150 ms.',
		'Figures are approximate (Dean/Norvig list); the ratios matter more than the digits.',
		'Locality (temporal and spatial) is why caches work at every level, from CPU to CDN.',
		'Count sequential round trips: make independent calls concurrent, batch the rest.',
		'Fix the biggest term first — usually geography or round trips, not CPU.',
	],
	furtherReading: [
		{ title: 'Latency numbers every programmer should know (gist)', url: 'https://gist.github.com/jboner/2841832', kind: 'repo' },
		{ title: 'Peter Norvig: Teach Yourself Programming in Ten Years (timing table)', url: 'https://norvig.com/21-days.html#answers', kind: 'blog' },
		{ title: 'Interactive latency numbers by year (Colin Scott)', url: 'https://colin-scott.github.io/personal_website/research/interactive_latency.html', kind: 'tutorial' },
		{ title: 'MDN: Latency', url: 'https://developer.mozilla.org/en-US/docs/Glossary/Latency', kind: 'official' },
		{ title: 'System Design Primer', url: 'https://github.com/donnemartin/system-design-primer', kind: 'repo' },
	],
	thinking: {
		model: 'Picture latency as distance: if an L1 read is a step across the room, main memory is a walk down the street, an SSD read is a day-long trip, and a cross-ocean round trip is years. Design is mostly about not making long trips you do not need, and not making them one after another.',
		questions: [
			'Which operations on this path leave the CPU: memory, disk, network within the datacenter, or across regions?',
			'How many of those trips happen one after another rather than at the same time?',
			'Which single term is largest, by an order of magnitude?',
			'Is the data reused soon (temporal locality) or laid out together (spatial locality), so a cache can help?',
			'What is the latency budget for the whole request, and how much of it does each step use?',
		],
		approach: [
			'List the operations a request performs, in order, and tag each with its order of magnitude (ns, µs, ms, 100 ms).',
			'Add up the sequential ones; independent ones that run in parallel count once, at their slowest.',
			'Circle the biggest term and ask how to remove it: move closer, cache, batch, or run concurrently.',
			'Only then look at smaller terms such as CPU work and allocation.',
			'Check the estimate against a trace of the real request.',
		],
		rulesOfThumb: [
			'Remember ratios, not exact numbers: memory is about 100 times slower than L1, a datacenter round trip about 1,000 times slower than memory.',
			'A loop that makes a network call per item is the first thing to look for in a slow endpoint.',
			'Optimising CPU code rarely helps a request that spends its time waiting on the network; it does help batch and compute-heavy jobs.',
			'Geography sets a floor no code can beat: light in fibre needs tens of milliseconds to cross a continent.',
		],
		misconceptions: [
			{ myth: 'Faster code means a faster endpoint.', reality: 'For most web requests the time is in round trips and waiting; a 2x faster function inside a 50 ms request often saves well under 1 ms.' },
		],
		models: ['first-principles-physics', 'find-the-bottleneck', 'estimate-first'],
	},
}
