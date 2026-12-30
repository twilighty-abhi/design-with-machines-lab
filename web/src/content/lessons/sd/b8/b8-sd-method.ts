import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-sd-method',
  moduleId: 'b8-m1-method',
  title: 'A method for system design problems',
  minutes: 50,
  glossary: ['sd-back-of-envelope', 'sd-capacity-planning', 'sd-adr'],
  objectives: [
    'Apply a repeatable sequence: requirements → estimates → API → data model → high-level design → deep dives → bottlenecks and failures → trade-offs',
    'Turn vague prompts into functional and non-functional requirements by asking the right questions',
    'Do back-of-the-envelope estimates for QPS, storage, bandwidth and cache size, and use them to make decisions',
    'Work a complete mini-example (a URL shortener) end to end',
    'Write small Go helpers that make estimates repeatable and testable',
  ],
  skills: ['system-design', 'architecture', 'scalability'],
  intro: md(
    "\"Design a URL shortener\" (or a chat app, or a news feed) is deliberately vague. Whether in an interview or a real design review, the failure mode is the same: jumping to boxes and arrows (\"Kafka, Redis, microservices!\") before knowing what the system must do, how big it is, or what matters most. The result is a design that answers a question nobody asked.",
    "A **method** fixes that. It is a checklist of questions in a sensible order, where each step's output feeds the next: requirements define what to estimate; estimates decide which components are needed; the API and data model make the design concrete; deep dives and failure analysis test it; trade-offs explain the choices. It is not a rigid script: you loop back whenever a later step exposes a wrong assumption.",
    "This lesson presents the eight steps, works through a URL shortener with real numbers, and gives you a Go estimation helper, because estimates done in code are repeatable, reviewable and testable.",
  ),
  analogy: md(
    "An architect designing a house doesn't start by choosing tiles. First: who lives here, how many people, what budget, what climate (**requirements**)? Then: how many square meters, how much load on the floor (**estimates**)? Then the floor plan and how rooms connect (**API, data model, high-level design**), then the plumbing and wiring details (**deep dives**), then \"what if a pipe bursts, what if the power fails\" (**failure analysis**), and finally the explanation of why there's a slab foundation instead of a basement (**trade-offs**).",
  ),
  visual: {
    spec: { kind: 'net', props: { scenario: 'latency-numbers' } },
    caption: md(
      "Estimates need a sense of scale. Compare memory, SSD, same-datacenter and cross-continent latencies; the gaps are orders of magnitude, which is why \"keep it in memory\", \"avoid a round trip\" and \"serve it from a nearby region\" are such common design moves. The numbers are order-of-magnitude reference values, not measurements of any particular hardware.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'scale', props: { scenario: 'db-bottleneck' } },
      caption: md(
        "Step 7 of the method (bottlenecks) as a simulation: as load grows, one component saturates first, usually the database, and its latency dominates everything. Try adding app replicas (doesn't help), then a cache or read replicas (does). A queueing-model simulation with listed assumptions.",
      ),
    },
  ],
  internals: md(
    "### The eight steps",
    "1. **Requirements.** Functional: what the system does (create short link, redirect, optional custom alias, expiry). Non-functional: scale, latency targets, availability, consistency, durability, security, cost. Write down what's **out of scope**. Ask: who uses it, how, how many, read/write ratio, how much data, how long kept? ([system-design-primer, step 1](https://github.com/donnemartin/system-design-primer#how-to-approach-a-system-design-interview-question)).\n2. **Estimates.** Back-of-the-envelope numbers: requests per second (average and peak), storage over the retention period (with replication), bandwidth, cache size, number of servers. Only as precise as the decisions need: the order of magnitude matters, the third digit doesn't.\n3. **API.** The operations and their shapes: `POST /v1/links`, `GET /{code}` → 301/302. Idempotency, pagination, auth and errors where relevant (see the API design lesson).\n4. **Data model.** Entities, keys, access patterns, and the storage engine they imply. Choose the primary key from the hottest query.\n5. **High-level design.** The boxes and arrows: clients, load balancers, services, caches, databases, queues, and the request paths through them. Every box must be justified by a requirement or an estimate.\n6. **Deep dives.** The two or three hardest parts in detail: here, generating unique short codes and serving redirects fast.\n7. **Bottlenecks and failures.** What saturates first as load grows? What happens when each component fails or slows down? Single points of failure, hot keys, retries, data loss.\n8. **Trade-offs.** What you chose, what you rejected, why, and what would change your mind (e.g. \"at 10× writes, shard the table by code\").",
    "Google's SRE workbook describes a similar iterative discipline it calls Non-Abstract Large System Design: first ask whether a design is possible and whether you can do better, then make it concrete with real resource numbers ([Non-Abstract Large System Design](https://sre.google/workbook/non-abstract-design/)).",
    "### Estimation toolkit",
    "- A day is 86,400 s; use **≈ 10^5 s** for mental math (it overestimates the denominator by ~16%, which is fine).\n- QPS = events per day ÷ 86,400. **Peak** = average × a peak factor (2–10× depending on how diurnal the traffic is; state your assumption).\n- Storage = items per day × bytes per item × 365 × years × replication factor.\n- Bandwidth = QPS × bytes per request/response.\n- Servers = peak QPS ÷ (per-server capacity × target utilization), rounded up, plus redundancy (N+1, or N+2 across zones). Per-server capacity should come from load tests, not guesses.\n- Use decimal units (1 KB = 1,000 B) for estimates; be consistent.",
    "### Turning numbers into decisions",
    "Estimates exist to choose between designs. \"35 writes/s at peak\" says one database primary handles writes comfortably and sharding would be premature. \"3,500 reads/s with a 100:1 read/write ratio\" says the read path deserves the design effort: cache and replicas. \"10 GB of hot data\" says one cache node's memory is enough. Say these conclusions out loud.",
  ),
  deepDive: md(
    "### Worked mini-example: URL shortener",
    "**1. Requirements.** Functional: create a short link for a long URL; redirect `GET /{code}` to it; links expire after 5 years; optional custom alias. Non-functional: redirects fast (p99 tens of milliseconds at the server) and highly available; creating links can be a little slower; a redirect must never point to the wrong URL (codes are unique); links are public. Out of scope: user accounts, analytics dashboards.",
    "**2. Estimates** (assumptions stated, computed by this lesson's Go program): 1M new links/day, 100:1 reads → 100M redirects/day; 500 B per record; peak factor 3; 3 replicas.",
    "- Writes: 1M / 86,400 ≈ 11.6/s average, ≈ 35/s peak.\n- Reads: ≈ 1,157/s average, ≈ 3,472/s peak.\n- Storage: 1M × 500 B × 365 × 5 × 3 ≈ 2.7 TB.\n- Egress: 3,472/s × 500 B ≈ 1.7 MB/s.\n- Cache: 20% of a day's reads × 500 B ≈ 10 GB (an upper bound; many reads repeat the same codes).",
    "**3. API.**",
    fence(`POST /v1/links            {"url": "https://...", "alias": "optional"}  → 201 {"code": "aZ3kQ9x", "short_url": "..."}
                          Idempotency-Key supported
GET  /{code}              → 301/302 Location: <long url>   (404 if unknown or expired)`, 'text'),
    "**4. Data model.** `links(code PRIMARY KEY, long_url, created_at, expires_at)`. The hot query is lookup by `code`, so it is the primary key. 2.7 TB over 5 years fits a single relational primary with replicas at first; a key-value store is also a fine fit because access is pure key lookup.",
    "**5. High-level design.** See the architecture diagram: load balancer → stateless Go service → Redis cache (cache-aside) → Postgres primary for writes, read replicas for cache misses.",
    "**6. Deep dives.** *Code generation*: 7 characters of base62 give 62^7 ≈ 3.5 × 10^12 codes, far more than 1.8B links in 5 years. Options: random codes with a uniqueness check (insert, retry on conflict), or a counter/ID service encoded in base62 (no collisions, but codes become guessable and the counter is shared state). *Redirect path*: cache-aside with long TTLs because links are immutable; 301 lets browsers cache but hides repeat visits from analytics, 302 does not.",
    "**7. Bottlenecks and failures.** Reads hit the cache first; at 3.5K/s peak the database sees only misses. A viral link is a hot key: in-process caching for the top keys, or replicate it. Redis down → fall back to replicas, which must be sized for that or the service must shed load. Primary down → writes fail until failover, but redirects keep working from cache and replicas, matching the requirement that reads matter most.",
    "**8. Trade-offs.** A single relational primary instead of sharding (35 writes/s doesn't need it; revisit at ~100× growth). Random codes over a counter (no shared state, not enumerable) at the cost of a rare retry. A 302 redirect if analytics matter, 301 otherwise.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'URL shortener: the high-level design from the worked example',
        design: {
          nodes: [
            { id: 'user', kind: 'client', label: 'Browsers', x: 70, y: 300 },
            { id: 'dns', kind: 'dns', label: 'DNS (short domain)', x: 220, y: 120 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 270, y: 300, replicas: 2 },
            { id: 'svc', kind: 'go-service', label: 'shortener (stateless)', x: 480, y: 300, replicas: 3, config: { peakReads: '3.5K/s', peakWrites: '35/s', codes: '7-char base62, random + unique insert' } },
            { id: 'redis', kind: 'redis', label: 'Redis cache (~10 GB)', x: 720, y: 140, config: { pattern: 'cache-aside', ttl: '24h ± jitter (links are immutable)' } },
            { id: 'pg', kind: 'postgres', label: 'Postgres primary', x: 720, y: 330, config: { table: 'links(code PK, long_url, expires_at)', size: '≈2.7 TB with 3 copies over 5 years' } },
            { id: 'replica', kind: 'postgres', label: 'Read replica', x: 920, y: 420, replicas: 2 },
            { id: 'bus', kind: 'kafka', label: 'Click events (optional)', x: 480, y: 510 },
            { id: 'analytics', kind: 'worker', label: 'Analytics consumer', x: 720, y: 530 },
          ],
          edges: [
            { id: 'u-d', from: 'user', to: 'dns', protocol: 'udp', label: 'resolve' },
            { id: 'u-lb', from: 'user', to: 'lb', protocol: 'https' },
            { id: 'lb-s', from: 'lb', to: 'svc', protocol: 'http' },
            { id: 's-r', from: 'svc', to: 'redis', protocol: 'redis' },
            { id: 's-pg', from: 'svc', to: 'pg', protocol: 'sql', label: 'writes' },
            { id: 'pg-rep', from: 'pg', to: 'replica', protocol: 'tcp', async: true, label: 'replication' },
            { id: 's-rep', from: 'svc', to: 'replica', protocol: 'sql', label: 'cache-miss reads' },
            { id: 's-bus', from: 'svc', to: 'bus', protocol: 'kafka', async: true },
            { id: 'bus-a', from: 'bus', to: 'analytics', protocol: 'kafka', async: true },
          ],
          flows: [
            {
              id: 'redirect', name: 'GET /{code} (hot path)', steps: [
                { edge: 'u-lb', note: 'GET /aZ3kQ9x' },
                { edge: 'lb-s' },
                { edge: 's-r', note: 'cache hit for most requests' },
                { edge: 's-r', reverse: true },
                { edge: 's-bus', note: 'fire-and-forget click event; the redirect never waits for it' },
                { edge: 'lb-s', reverse: true },
                { edge: 'u-lb', reverse: true, note: '302 Location: https://...' },
              ],
            },
            {
              id: 'miss', name: 'Cache miss', steps: [
                { edge: 'u-lb', note: 'GET /rare123' },
                { edge: 'lb-s' },
                { edge: 's-r', note: 'miss' },
                { edge: 's-r', reverse: true },
                { edge: 's-rep', note: 'SELECT long_url FROM links WHERE code = $1' },
                { edge: 's-rep', reverse: true },
                { edge: 's-r', note: 'fill cache' },
                { edge: 'u-lb', reverse: true, note: '302' },
              ],
            },
            {
              id: 'create', name: 'POST /v1/links', steps: [
                { edge: 'u-lb', note: 'create short link' },
                { edge: 'lb-s' },
                { edge: 's-pg', note: 'INSERT random code; on unique violation retry with a new one' },
                { edge: 's-pg', reverse: true },
                { edge: 'pg-rep', note: 'replicated asynchronously' },
                { edge: 'u-lb', reverse: true, note: '201 Created' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Every box traces back to a number from step 2. Reads outnumber writes 100:1, so the read path gets a cache and replicas; 35 writes/s fits one primary, so there is no sharding; ~10 GB of hot data fits one cache node. Play the three flows. Then ask the step-7 questions: what if Redis is down (misses jump to the replicas), what if the primary fails (redirects keep working, creates fail until failover), and what if one link goes viral (a hot key)?",
    ),
  },
  tradeoffs: md(
    "The method itself has trade-offs:",
    "- **Depth vs breadth**: in a 45-minute interview or a one-hour review you can't deep-dive everything. Cover all steps briefly, then go deep where the requirements say the risk is (here: code uniqueness and the redirect path). Skipping straight to one fascinating component is the classic mistake.\n- **Precision of estimates**: spend just enough effort to separate the options. If the answer is \"one database is plenty\" with a 10× margin, more precision changes nothing; if it's borderline, refine the numbers or plan a load test.\n- **Simple first, then scale**: start with the simplest design that meets the requirements and add components only when a number or a failure mode demands one. Each added component (queue, cache, shard) brings consistency and operational costs, as the earlier lessons showed.\n- **Real systems vs interviews**: a real design also needs cost estimates, migration plans, security review, observability and an on-call story; an interview compresses or skips some of these. Mention them even when time is short.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

const secondsPerDay = 24 * 60 * 60 // 86,400 ≈ 10^5 for mental math

// Assumptions for a URL shortener. Every number is an input you state out
// loud in the interview, not a fact.
type Assumptions struct {
	WritesPerDay   float64 // new short links per day
	ReadsPerWrite  float64 // read:write ratio
	RecordBytes    float64 // id + long URL + metadata
	ResponseBytes  float64 // a redirect response
	RetentionYears float64
	PeakFactor     float64 // peak QPS / average QPS
	Replicas       float64 // copies of every byte stored
	HotFraction    float64 // share of a day's reads worth caching
}

type Numbers struct {
	WriteQPS, ReadQPS, PeakReadQPS  float64
	StorageBytes, EgressBytesPerSec float64
	CacheBytes                      float64
}

func Estimate(a Assumptions) Numbers {
	readsPerDay := a.WritesPerDay * a.ReadsPerWrite
	var e Numbers
	e.WriteQPS = a.WritesPerDay / secondsPerDay
	e.ReadQPS = readsPerDay / secondsPerDay
	e.PeakReadQPS = e.ReadQPS * a.PeakFactor
	e.StorageBytes = a.WritesPerDay * 365 * a.RetentionYears * a.RecordBytes * a.Replicas
	e.EgressBytesPerSec = e.PeakReadQPS * a.ResponseBytes
	e.CacheBytes = readsPerDay * a.HotFraction * a.RecordBytes
	return e
}

// si formats with decimal (SI) prefixes, which is what estimates use.
func si(x float64, unit string) string {
	prefixes := []string{"", "K", "M", "G", "T", "P"}
	i := 0
	for x >= 1000 && i < len(prefixes)-1 {
		x /= 1000
		i++
	}
	return fmt.Sprintf("%.1f %s%s", x, prefixes[i], unit)
}

func main() {
	a := Assumptions{
		WritesPerDay:   1_000_000,
		ReadsPerWrite:  100,
		RecordBytes:    500,
		ResponseBytes:  500,
		RetentionYears: 5,
		PeakFactor:     3,
		Replicas:       3,
		HotFraction:    0.2,
	}
	e := Estimate(a)
	fmt.Printf("write QPS (avg):    %.1f req/s\\n", e.WriteQPS)
	fmt.Printf("read QPS (avg):     %.0f req/s\\n", e.ReadQPS)
	fmt.Printf("read QPS (peak):    %.0f req/s\\n", e.PeakReadQPS)
	fmt.Println("storage (5y, x3):  ", si(e.StorageBytes, "B"))
	fmt.Println("egress (peak):     ", si(e.EgressBytesPerSec, "B/s"))
	fmt.Println("cache (20% of day):", si(e.CacheBytes, "B"))

	// Numbers are for decisions, not decoration:
	fmt.Printf("peak writes %.0f/s vs peak reads %.0f/s: design the read path first\\n",
		e.WriteQPS*a.PeakFactor, e.PeakReadQPS)
	fmt.Printf("working set %s fits in one cache node's RAM: no sharded cache yet\\n", si(e.CacheBytes, "B"))
}`,
    expectedOutput: `write QPS (avg):    11.6 req/s
read QPS (avg):     1157 req/s
read QPS (peak):    3472 req/s
storage (5y, x3):   2.7 TB
egress (peak):      1.7 MB/s
cache (20% of day): 10.0 GB
peak writes 35/s vs peak reads 3472/s: design the read path first
working set 10.0 GB fits in one cache node's RAM: no sharded cache yet`,
  },
  walkthrough: [
    { lines: [5, 18], text: "Every input is an explicit, named **assumption**. In a review, these are what people challenge (\"is 100:1 realistic?\"), so make them easy to see and change." },
    { lines: [20, 36], text: "`Estimate` derives everything from the assumptions: average and peak QPS, storage over the retention period including replicas, peak egress, and a cache-size upper bound." },
    { lines: [38, 47], text: "`si` formats with decimal (SI) prefixes. Consistent units avoid the classic 1,000 vs 1,024 confusion." },
    { lines: [49, 66], text: "The URL-shortener numbers from the worked example: ~12 writes/s, ~1.2K reads/s average and ~3.5K/s at peak, 2.7 TB over 5 years with 3 copies, ~1.7 MB/s egress at peak, ~10 GB of cache." },
    { lines: [68, 71], text: "The point of estimating: **conclusions**. Reads dominate by 100×, so design the read path first; the working set fits in one node's memory, so a single Redis (with a replica) is enough for now." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'db-bottleneck' } },
    instructions: md(
      "**Simulation: find the bottleneck (step 7).**",
      "1. Start with app servers and one database at low load. Increase load step by step and note which component's utilization reaches 100% first and what happens to latency.\n2. Add app replicas. Does throughput improve? (Not if the database is the bottleneck: you only add more clients waiting on it.)\n3. Add a cache with a high hit rate, or read replicas. Which component saturates next?\n4. Write down the load at which each design breaks. That is your capacity plan, and the answer to \"what would you change at 10×?\"",
      "**Try it in Go:** change the example's assumptions to 100M writes/day (100×). Peak writes become ~3,500/s. Is one primary still a safe assumption? Change `RetentionYears` to 10 and `Replicas` to 2: which number moved most? Doing this in code makes \"what if\" questions take seconds.",
    ),
  },
  production: md(
    "- **Write it down**: a design doc with requirements, estimates (and their assumptions), API, data model, diagrams, alternatives considered and open questions. Reviewers can then challenge assumptions instead of guessing them.\n- **Validate estimates**: load-test the critical path and replace guessed per-server capacity with measured numbers before committing to hardware or architecture.\n- **Capacity planning is continuous**: compare real traffic against the estimates monthly; the assumptions (peak factor, read ratio, growth) drift.\n- **Failure analysis becomes runbooks**: each \"what if X fails\" from step 7 should map to an alert, a dashboard and a documented response.\n- **Cost** is a non-functional requirement: storage × replication × retention and egress bandwidth often dominate the bill. Estimate it with the same helper.",
  ),
  mistakes: [
    {
      title: 'Starting with technology instead of requirements',
      explanation: "\"We'll use Kafka and Cassandra\" in the first minute, before knowing the scale or consistency needs, leads to designs that are both over-built and wrong where it matters. Every component should be justified by a requirement or a number.",
    },
    {
      title: 'Estimates without decisions',
      explanation: "Producing a page of numbers and then drawing the same diagram you would have drawn anyway wastes the step. After each estimate say what it decides: one primary or shards, cache or not, how many servers, which path to optimize.",
    },
    {
      title: 'Forgetting peak, replication and retention',
      explanation: "Average QPS underestimates what you must survive; raw data size underestimates storage by the replication factor and the retention period; and \"per day\" numbers silently become \"per second\" errors of 86,400×. Write units next to every number.",
    },
    {
      title: 'Unit mistakes in code',
      wrong: `qps := perDay / 24 / 60 // forgot the seconds`,
      right: `const secondsPerDay = 24 * 60 * 60
qps := perDay / secondsPerDay`,
      explanation: "Name constants for unit conversions and keep the unit in the identifier (`StorageBytes`, `EgressBytesPerSec`). A test like `QPS(86400) == 1` catches this class of bug immediately.",
    },
  ],
  bestPractices: [
    "Follow the sequence, but loop back whenever a later step breaks an earlier assumption.",
    "State assumptions explicitly and keep estimates to the precision the decision needs.",
    "Justify every component with a requirement or a number; start simple and scale where the numbers demand it.",
    "Spend deep-dive time where the requirements put the risk, and always analyze failures, not just the happy path.",
    "End with trade-offs: what you chose, what you rejected, and what would change your mind.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Back-of-the-envelope arithmetic in Go. What is printed?',
      code: `package main

import "fmt"

func main() {
	const day = 86400.0
	reqPerDay := 500_000_000.0

	fmt.Printf("%.0f\\n", reqPerDay/day) // exact average QPS
	fmt.Printf("%.0f\\n", reqPerDay/1e5) // mental math: a day ≈ 10^5 s

	photosPerDay := 2_000_000.0
	bytesEach := 200e3 // 200 KB
	total := photosPerDay * 365 * 3 * bytesEach
	fmt.Printf("%.0f TB\\n", total/1e12)
}`,
      answer: `5787
5000
438 TB`,
      explanation: "500M per day ÷ 86,400 s ≈ 5,787 req/s; the 10^5 shortcut gives 5,000, close enough for design decisions. 2M photos/day × 365 × 3 years × 200 KB = 4.38 × 10^14 bytes ≈ 438 TB, before replication.",
    },
    {
      kind: 'mcq',
      prompt: 'You are asked to "design a chat app". What should you do first?',
      options: [
        'Draw the WebSocket gateway and message broker',
        'Pick a database that scales horizontally',
        'Clarify requirements: 1:1 or group chat, scale, delivery guarantees, history retention, latency targets',
        'Estimate the number of servers needed',
      ],
      answer: 2,
      explanation: "Without requirements you can't estimate, and without estimates you can't justify components. Clarifying scope and non-functional requirements comes first.",
    },
    {
      kind: 'mcq',
      prompt: 'Estimates show 40 writes/s at peak and 4,000 reads/s, with a 5 GB hot set. Which conclusion is best supported?',
      options: [
        'Shard the database immediately',
        'Use a single primary for writes; add a cache (and read replicas if needed) for the read path',
        'Use a message queue for all reads',
        'Use eventual consistency everywhere',
      ],
      answer: 1,
      explanation: "Write volume is modest for one primary; reads are 100× writes and the hot set fits in one cache node. Optimize the read path; sharding would add complexity without need.",
    },
    {
      kind: 'findbug',
      prompt: 'This helper is meant to estimate total storage in bytes for 5 years with 3 replicas. Which line is wrong?',
      code: `func StorageBytes(itemsPerDay, bytesPerItem float64) float64 {
	const years = 5
	const replicas = 3
	perDay := itemsPerDay * bytesPerItem
	perYear := perDay * 365
	total := perYear * years
	return total * replicas / 1024
}`,
      bugLines: [7],
      explanation: "The function promises bytes but divides by 1024, returning (binary) kilobytes. Unit conversions belong at the edge (formatting), with the unit in the name; a test such as `StorageBytes(10, 1) == 54750` would catch it.",
    },
  ],
  exercises: [
    {
      id: 'b8-method-estimates',
      title: 'An estimation helper',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement four back-of-the-envelope helpers (all decimal units, 365-day years):",
        "- `QPS(perDay)`: average requests per second.\n- `StorageBytes(itemsPerDay, bytesPerItem, years, replicas)`: total bytes stored, counting every replica.\n- `BandwidthBytesPerSec(qps, bytesPerRequest)`.\n- `Servers(peakQPS, perServerQPS, targetUtil)`: servers needed if each runs at only `targetUtil` (e.g. 0.7) of its capacity; round **up**; never less than 1.",
        "Then use them mentally: at 3,472 peak reads/s and 1,000 req/s per server at 70% target utilization, how many servers? (The tests know.)",
      ),
      starter: `package main

import "fmt"

const secondsPerDay = 86400

// QPS converts a daily count into an average per-second rate.
func QPS(perDay float64) float64 {
	return 0 // TODO
}

// StorageBytes is the total stored after the given years (365-day years),
// counting every replica.
func StorageBytes(itemsPerDay, bytesPerItem, years, replicas float64) float64 {
	return 0 // TODO
}

// BandwidthBytesPerSec is the bytes per second needed to serve qps requests
// of the given size.
func BandwidthBytesPerSec(qps, bytesPerRequest float64) float64 {
	return 0 // TODO
}

// Servers returns how many servers handle peakQPS when each server can do
// perServerQPS but you only plan to run them at targetUtil (e.g. 0.7) of
// that, leaving headroom. Round up; never return less than 1.
func Servers(peakQPS, perServerQPS, targetUtil float64) int {
	return 0 // TODO: math.Ceil helps
}

func main() {
	fmt.Printf("%.1f\\n", QPS(1_000_000))
	fmt.Println(Servers(3472, 1000, 0.7))
}`,
      solution: `package main

import (
	"fmt"
	"math"
)

const secondsPerDay = 86400

// QPS converts a daily count into an average per-second rate.
func QPS(perDay float64) float64 {
	return perDay / secondsPerDay
}

// StorageBytes is the total stored after the given years (365-day years),
// counting every replica.
func StorageBytes(itemsPerDay, bytesPerItem, years, replicas float64) float64 {
	return itemsPerDay * 365 * years * bytesPerItem * replicas
}

// BandwidthBytesPerSec is the bytes per second needed to serve qps requests
// of the given size.
func BandwidthBytesPerSec(qps, bytesPerRequest float64) float64 {
	return qps * bytesPerRequest
}

// Servers returns how many servers handle peakQPS when each server can do
// perServerQPS but you only plan to run them at targetUtil (e.g. 0.7) of
// that, leaving headroom. Round up; never return less than 1.
func Servers(peakQPS, perServerQPS, targetUtil float64) int {
	n := int(math.Ceil(peakQPS / (perServerQPS * targetUtil)))
	return max(n, 1)
}

func main() {
	fmt.Printf("%.1f\\n", QPS(1_000_000))
	fmt.Println(Servers(3472, 1000, 0.7))
}`,
      hints: [
        "There are 86,400 seconds in a day; the constant is already declared.",
        "Storage multiplies five things: items/day × 365 × years × bytes × replicas.",
        "`int(math.Ceil(peak / (perServer * util)))`, then `max(n, 1)`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"math"
	"testing"
)

func near(t *testing.T, name string, got, want float64) {
	t.Helper()
	if math.Abs(got-want) > 1e-6*math.Max(1, math.Abs(want)) {
		t.Fatalf("%s = %v, want %v", name, got, want)
	}
}

func TestQPS(t *testing.T) {
	near(t, "QPS(86400)", QPS(86400), 1)
	near(t, "QPS(100M)", QPS(100_000_000), 100_000_000.0/86400)
}

func TestStorage(t *testing.T) {
	near(t, "StorageBytes(1M, 500, 5, 3)", StorageBytes(1_000_000, 500, 5, 3), 2.7375e12)
	near(t, "StorageBytes(10, 1, 1, 1)", StorageBytes(10, 1, 1, 1), 3650)
}

func TestBandwidth(t *testing.T) {
	near(t, "BandwidthBytesPerSec(3472, 500)", BandwidthBytesPerSec(3472, 500), 1_736_000)
}

func TestServers(t *testing.T) {
	cases := []struct {
		peak, per, util float64
		want            int
	}{
		{3472, 1000, 0.7, 5}, // 3472 / 700 = 4.96 -> 5
		{1400, 1000, 0.7, 2}, // exactly 2
		{1401, 1000, 0.7, 3}, // just over -> round up
		{1, 1000, 0.7, 1},    // at least one
		{0, 1000, 0.7, 1},
	}
	for _, c := range cases {
		if got := Servers(c.peak, c.per, c.util); got != c.want {
			t.Fatalf("Servers(%v, %v, %v) = %d, want %d", c.peak, c.per, c.util, got, c.want)
		}
	}
}` },
      expectedOutputDescription: 'All four helpers match the expected values, including rounding up and the minimum of one server.',
    },
  ],
  realWorld: md(
    "- The [System Design Primer](https://github.com/donnemartin/system-design-primer#how-to-approach-a-system-design-interview-question) structures an answer as: outline use cases, constraints and assumptions; create a high-level design; design core components; scale the design, and it includes a section on [back-of-the-envelope calculations](https://github.com/donnemartin/system-design-primer#back-of-the-envelope-calculations).\n- Google's SRE workbook teaches **Non-Abstract Large System Design**: iterate from \"is it possible?\" and \"can we do better?\" to a concrete design with real machine counts and bandwidth, because a design that works in principle may not be feasible in practice ([NALSD](https://sre.google/workbook/non-abstract-design/)).\n- [roadmap.sh/system-design](https://roadmap.sh/system-design) maps the topics this method draws on: the building blocks you reach for in step 5 and the patterns you defend in step 8.",
  ),
  goConnection: {
    lessons: ['l3-testing-basics', 'l3-table-tests', 'l2-structs', 'l5-http-architecture', 'l5-caching-strategies', 'l7-load-testing-method'],
    note: md(
      "Estimates are just arithmetic, but writing them as a small Go program with a struct of named **assumptions** and **table-driven tests** makes them reviewable and repeatable: change an input, rerun, and every derived number updates. The same discipline (explicit inputs, named units, tests for edge cases like rounding) is what Go's testing lessons teach. When you implement the resulting design, the Go track's L5 lessons cover the service, cache and database pieces one by one.",
    ),
  },
  summary: [
    'Use a fixed sequence: requirements, estimates, API, data model, high-level design, deep dives, bottlenecks and failures, trade-offs.',
    'Requirements include non-functional targets and explicit out-of-scope items.',
    'Estimate QPS (average and peak), storage (with replication and retention), bandwidth and cache size, and turn each into a decision.',
    'Justify every component with a requirement or a number; start simple.',
    'Analyze failures and finish with trade-offs and what would change your mind.',
  ],
  furtherReading: [
    { title: 'System Design Primer: How to approach a system design interview question', url: 'https://github.com/donnemartin/system-design-primer#how-to-approach-a-system-design-interview-question', kind: 'repo' },
    { title: 'Google SRE workbook: Non-Abstract Large System Design', url: 'https://sre.google/workbook/non-abstract-design/', kind: 'book' },
    { title: 'roadmap.sh: System Design', url: 'https://roadmap.sh/system-design', kind: 'tutorial' },
    { title: 'System Design (Karan Pratap Singh)', url: 'https://github.com/karanpratapsingh/system-design', kind: 'repo' },
  ],
	thinking: {
		model: 'A system design is a chain of justified decisions: each component exists because a requirement or a number demanded it. Work from the outside in (what users need, how much, how fast) and only then draw boxes, so every box can answer "why are you here?"',
		questions: [
			'What must the system do, for whom, and what is explicitly out of scope?',
			'What are the scale, latency, availability and consistency targets, as numbers?',
			'What is the read-to-write ratio and the peak load, and what do they rule out?',
			'Which part is hardest or riskiest, and deserves the deep dive?',
			'What fails first under load or when a component dies, and what would change my design?',
		],
		approach: [
			'Pin down functional and non-functional requirements, and write the out-of-scope list.',
			'Estimate QPS (average and peak), storage, bandwidth and cache size, and write the decision each number drives.',
			'Define the API and the data model, then the simplest high-level design that meets them.',
			'Deep-dive the hardest parts, then walk through bottlenecks and failure scenarios.',
			'Close with the trade-offs made and the signals that would make you revisit them.',
		],
		rulesOfThumb: [
			'If a number does not change a decision, you did not need to compute it.',
			'Start with one database and one service; add a cache, queue or shard only when a number or requirement calls for it.',
			'Spend the most time on the part that is unique to this problem, not on the load balancer every design has.',
			'Say your assumptions out loud; a wrong assumption stated is easy to fix, a hidden one is not.',
		],
		misconceptions: [
			{ myth: 'A good design uses the most scalable technology available.', reality: 'A good design is the simplest one that meets stated requirements, with a clear path to grow when the numbers change.' },
		],
		models: ['estimate-first', 'name-the-tradeoff', 'simplest-thing-then-evolve'],
	},
}
