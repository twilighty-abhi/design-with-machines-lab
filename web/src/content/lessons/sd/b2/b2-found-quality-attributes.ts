import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-found-quality-attributes',
  moduleId: 'b2-m1-foundations',
  title: 'Quality attributes and trade-offs',
  minutes: 14,
  glossary: ['sd-quality-attribute', 'sd-quality-attribute-scenario', 'sd-tradeoff-point', 'sd-adr', 'sd-slo'],
  objectives: [
    'Explain architecture as the set of decisions that are expensive to change',
    'Name the main quality attributes (latency, availability, modifiability, security, cost) and state them as measurable scenarios',
    'Compute the availability of serial and redundant components and state the independence assumption',
    'Show with a small Go model that the "best" architecture depends on which attributes the business weights',
  ],
  skills: ['architecture', 'system-design'],
  intro: md(
    "Two systems can have exactly the same features and still be very different: one answers in 40 ms and survives a server failure, the other answers in 400 ms and is down for an hour when one disk dies. The features are the **functional requirements**. How well the system delivers them (fast, available, secure, cheap, easy to change) are its **quality attributes**, also called non-functional requirements or \"-ilities\".",
    "Ralph Johnson's definition, quoted in Martin Fowler's [Who Needs an Architect?](https://martinfowler.com/ieeeSoftware/whoNeedsArchitect.pdf), is a practical one: architecture is about **the important stuff**, and the decisions you wish you could get right early because they are hard to change later. The choice of database, the split into services, the synchronous call chain on the checkout path: these decide the quality attributes far more than any single function does.",
    "Quality attributes pull against each other. Replicas raise availability and cost. A cache lowers latency and adds a consistency problem. More layers raise modifiability and add indirection. Architecture is the work of making those trade-offs **on purpose**, for a stated reason, rather than by accident.",
  ),
  analogy: md(
    "Buying a vehicle. Every vehicle \"gets you from A to B\" (the functional requirement). A delivery company cares about load capacity and running cost; an ambulance service cares about reliability and speed; a city commuter cares about parking size and price. Nobody asks for \"the best vehicle\". They rank what matters to them, and the same truck that is perfect for one is wrong for the other.",
    "The ranking also has to be **measurable** to be useful: \"fast\" means nothing to a dealer, \"0 to 100 km/h in under 8 seconds with a full load\" does.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'custom' } },
    caption: md(
      "A simulation of a request path with every knob exposed. Build one design with a single server and no cache, take an A snapshot, then add servers and a cache and take a B snapshot. Watch latency, error rate and the cost indicator move in different directions: each change buys one attribute with another. The numbers come from a queueing model with the assumptions listed in the lab, not from real hardware.",
    ),
  },
  internals: md(
    "### The attributes you will meet most",
    "The ISO/IEC 25010 product quality model ([overview](https://iso25000.com/index.php/en/iso-25000-standards/iso-25010)) lists characteristics such as performance efficiency, reliability, security, maintainability and compatibility. In day-to-day design discussions these usually show up as:",
    "- **Latency and throughput** (performance): how long one request takes, typically as a percentile such as p99, and how many requests per second the system sustains.\n- **Availability and durability** (reliability): the fraction of time the system serves correctly, and the probability that accepted data is never lost.\n- **Scalability**: how cost and latency change when load grows 10x.\n- **Modifiability** (maintainability): how long and how risky a typical change is. Lead time for changes is a practical proxy.\n- **Security**: confidentiality, integrity, and who can do what.\n- **Operability and observability**: how quickly people can see, understand and fix problems.\n- **Cost**: money per month, and the people needed to run it.",
    "### Make them measurable: quality attribute scenarios",
    "\"The API must be fast\" cannot be tested. The SEI's quality attribute scenario format (from Bass, Clements and Kazman, *Software Architecture in Practice*) forces a measurable statement with six parts: **source**, **stimulus**, **environment**, **artifact**, **response** and **response measure**. For example:",
    "> Under normal load (environment), when a signed-in user (source) submits checkout (stimulus) to the order API (artifact), the order is confirmed (response) within 300 ms at the 99th percentile (response measure).",
    "> When one application server crashes (stimulus) during peak traffic (environment), the order API (artifact) keeps serving (response) with no more than 0.1% failed requests for at most 30 s (response measure).",
    "A scenario turns an attribute into a test you can run against a design (estimate it) or against production (measure it).",
    "### Availability arithmetic",
    "If a request must pass through components A and B, and each is up independently with probability `a` and `b`, the path is up with probability `a × b` (**serial**: availability only goes down as you add hops). If any one of `n` identical replicas is enough, the group is down only when all are down: `1 − (1 − a)^n` (**parallel**: redundancy raises availability).",
    fence(`three hops at 99.9% each   →  0.999³        ≈ 99.70%   (~2.2 h down per 30 days)
two replicas at 99% each   →  1 − 0.01²     = 99.99%   (~4.3 min down per 30 days)`, 'text'),
    "The parallel formula assumes **independent** failures. Replicas in the same rack, region, deploy or configuration fail together, so real gains are smaller than the formula promises. Google's SRE book chapter [Embracing Risk](https://sre.google/sre-book/embracing-risk/) explains why each extra nine costs disproportionately more and why 100% is the wrong target.",
    "### Trade-off analysis",
    "Architecture evaluation methods such as the SEI's [ATAM](https://www.sei.cmu.edu/library/architecture-tradeoff-analysis-method-collection/) look for **sensitivity points** (a decision that strongly affects one attribute, e.g. cache TTL on latency) and **trade-off points** (a decision that affects several attributes in opposite directions, e.g. synchronous replication: better durability, worse write latency). You do not need the full method to use the idea: for each big decision, write down which attributes it helps, which it hurts, and which scenario made you choose.",
  ),
  deepDive: md(
    "### Why weights, not a single winner",
    "The example below scores three designs on four attributes and ranks them twice with different weights. The arithmetic is deliberately simple (min-max normalization and a weighted sum). Real decisions are rarely this numeric, but the exercise exposes two useful facts: the ranking flips when priorities change, and an option that is best on every attribute almost never exists. If one seems to, you are probably missing an attribute (often cost or operability).",
    "### Fowler's design stamina hypothesis",
    "Modifiability is the attribute teams most often trade away under deadline pressure. Fowler's [Design Stamina Hypothesis](https://martinfowler.com/bliki/DesignStaminaHypothesis.html) argues that good internal design pays back once a codebase passes a fairly low \"design payoff line\", measured in weeks, not years. It is a hypothesis, as he says, not a measured law; treat it as a prompt to make the trade-off explicitly.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Option C: replicas, a standby database and a read cache',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Shoppers', x: 90, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 280, y: 300, replicas: 2, config: { buys: 'availability (no single entry point)' } },
            { id: 'api', kind: 'go-service', label: 'Order API', x: 500, y: 300, replicas: 3, config: { buys: 'availability, throughput', costs: '3x compute' } },
            { id: 'cache', kind: 'redis', label: 'Read cache', x: 740, y: 150, replicas: 2, config: { buys: 'p99 latency', costs: 'staleness, invalidation code' } },
            { id: 'db', kind: 'postgres', label: 'Postgres primary + standby', x: 740, y: 450, replicas: 2, config: { buys: 'durability, failover', costs: 'replication lag, 2x storage' } },
            { id: 'mon', kind: 'monitoring', label: 'Metrics + SLO alerts', x: 500, y: 520, config: { buys: 'operability' } },
          ],
          edges: [
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-api', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'api-cache', from: 'api', to: 'cache', protocol: 'redis' },
            { id: 'api-db', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'api-mon', from: 'api', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'hit', name: 'Product page, cache hit (the fast path)', steps: [
                { edge: 'c-lb', note: 'GET /products/42' },
                { edge: 'lb-api', note: 'any healthy replica' },
                { edge: 'api-cache', note: 'GET product:42' },
                { edge: 'api-cache', reverse: true, note: 'hit: sub-millisecond on a LAN' },
                { edge: 'lb-api', reverse: true },
                { edge: 'c-lb', reverse: true },
              ],
            },
            {
              id: 'miss', name: 'Cache miss: slower, and adds a second dependency', steps: [
                { edge: 'c-lb' },
                { edge: 'lb-api' },
                { edge: 'api-cache', note: 'miss' },
                { edge: 'api-cache', reverse: true },
                { edge: 'api-db', note: 'SELECT ... WHERE id = 42' },
                { edge: 'api-db', reverse: true, note: 'then fill the cache' },
                { edge: 'lb-api', reverse: true },
                { edge: 'c-lb', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each component's inspector lists what it **buys** and what it **costs**. Compare the two flows: the cache makes the common path fast, but a miss is slower than having no cache at all (two round trips), and the cache is one more thing that can be stale or down. Whether that trade is right depends on the scenario you are optimizing: a read-heavy catalog says yes; a write-heavy ledger probably says no.",
    ),
  },
  tradeoffs: md(
    "- **Availability vs cost**: each extra nine needs more replicas, more zones and more operational practice; the cost curve is steep. Many internal tools are fine at 99.5%.\n- **Latency vs consistency**: caches and asynchronous replicas make reads fast but possibly stale. Synchronous replication and cache bypass make them correct but slower.\n- **Modifiability vs performance**: indirection (interfaces, layers, services) makes change cheaper and adds a little overhead; inside one process it is negligible, across a network it is not.\n- **Security vs usability**: shorter sessions and step-up authentication protect accounts and annoy users.\n- **Time to market vs everything**: the first version of a product often rightly optimizes for learning speed. The mistake is not choosing it, but forgetting that you did.",
    "There is no universally best architecture. Write the top three quality attribute scenarios for **your** system, rank them, and judge options against that list.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
	"sort"
	"strings"
)

// serial: every component must be up (a request passes through all of them).
func serial(as ...float64) float64 {
	p := 1.0
	for _, a := range as {
		p *= a
	}
	return p
}

// parallel: n replicas, any one is enough. Assumes failures are independent.
func parallel(a float64, n int) float64 {
	return 1 - math.Pow(1-a, float64(n))
}

func downtimePerMonth(a float64) float64 { return (1 - a) * 30 * 24 * 60 } // minutes

type Option struct {
	Name       string
	P99ms      float64 // lower is better
	Avail      float64 // higher is better
	CostUSD    float64 // per month, lower is better
	ChangeDays float64 // lead time for a typical change, lower is better
}

type Weights struct{ Latency, Availability, Cost, Modifiability float64 }

// norm maps v onto 0..1 where 1 is the best value among the options.
func norm(v, best, worst float64) float64 {
	if best == worst {
		return 1
	}
	return (v - worst) / (best - worst)
}

func rank(opts []Option, w Weights) string {
	minMax := func(f func(Option) float64) (lo, hi float64) {
		lo, hi = math.Inf(1), math.Inf(-1)
		for _, o := range opts {
			lo, hi = math.Min(lo, f(o)), math.Max(hi, f(o))
		}
		return
	}
	latLo, latHi := minMax(func(o Option) float64 { return o.P99ms })
	// compare availability as "nines" so 99.9 -> 99.99 counts as much as 99 -> 99.9
	nines := func(o Option) float64 { return -math.Log10(1 - o.Avail) }
	avLo, avHi := minMax(nines)
	cLo, cHi := minMax(func(o Option) float64 { return o.CostUSD })
	chLo, chHi := minMax(func(o Option) float64 { return o.ChangeDays })

	type scored struct {
		name  string
		score float64
	}
	var s []scored
	for _, o := range opts {
		v := w.Latency*norm(o.P99ms, latLo, latHi) +
			w.Availability*norm(nines(o), avHi, avLo) +
			w.Cost*norm(o.CostUSD, cLo, cHi) +
			w.Modifiability*norm(o.ChangeDays, chLo, chHi)
		s = append(s, scored{o.Name, v})
	}
	sort.Slice(s, func(i, j int) bool { return s[i].score > s[j].score })
	out := make([]string, len(s))
	for i, x := range s {
		out[i] = fmt.Sprintf("%s (%.2f)", x.name, x.score)
	}
	return strings.Join(out, " > ")
}

func main() {
	// Illustrative component availabilities (assumptions, not vendor figures).
	vm, db, lb := 0.995, 0.995, 0.9999
	opts := []Option{
		{"A: one VM + one DB", 120, serial(vm, db), 200, 1},
		{"B: 3 replicas + LB + DB standby", 110, serial(lb, parallel(vm, 3), parallel(db, 2)), 900, 1.5},
		{"C: B + read cache", 40, serial(lb, parallel(vm, 3), parallel(db, 2)), 1200, 3},
	}
	for _, o := range opts {
		fmt.Printf("%-32s p99=%3.0fms avail=%.4f%% (~%.0f min down/month) cost=$%.0f\\n",
			o.Name, o.P99ms, o.Avail*100, downtimePerMonth(o.Avail), o.CostUSD)
	}
	fmt.Println()
	fmt.Println("internal tool:", rank(opts, Weights{Latency: 1, Availability: 1, Cost: 4, Modifiability: 3}))
	fmt.Println("checkout API: ", rank(opts, Weights{Latency: 3, Availability: 4, Cost: 1, Modifiability: 1}))
}`,
    expectedOutput: `A: one VM + one DB               p99=120ms avail=99.0025% (~431 min down/month) cost=$200
B: 3 replicas + LB + DB standby  p99=110ms avail=99.9875% (~5 min down/month) cost=$900
C: B + read cache                p99= 40ms avail=99.9875% (~5 min down/month) cost=$1200

internal tool: A: one VM + one DB (7.00) > B: 3 replicas + LB + DB standby (4.58) > C: B + read cache (2.00)
checkout API:  C: B + read cache (7.00) > B: 3 replicas + LB + DB standby (5.42) > A: one VM + one DB (2.00)`,
  },
  walkthrough: [
    { lines: [10, 22], text: "The two availability rules. `serial` multiplies: every hop on the path must be up. `parallel` says a replica group is down only if **all** replicas are down, which is only true if their failures are independent." },
    { lines: [24, 24], text: "Turning a fraction into minutes per 30-day month makes it concrete: 99% is about 7 hours a month, 99.99% about 4 minutes." },
    { lines: [26, 34], text: "Each option is described by four attributes. The numbers are illustrative inputs you would normally get from estimates (Level B1) or load tests." },
    { lines: [36, 57], text: "Normalization puts every attribute on a 0..1 scale where 1 is the best option. Availability is compared in **nines** (`-log10(1 - a)`), because going from 99% to 99.9% is as hard as going from 99.9% to 99.99%." },
    { lines: [59, 77], text: "A weighted sum per option, sorted best first. The weights are the business priorities; this is the part a design review should argue about." },
    { lines: [79, 90], text: "Option A has two serial components at 99.5% (≈ 99.0%). B and C add a redundant load balancer path, three app replicas and a database standby (≈ 99.99%), at higher cost." },
    { lines: [91, 93], text: "Same options, two different weightings, two opposite rankings. An internal tool that values cost and simplicity should pick A; a checkout API that values latency and availability should pick C." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'horizontal-scaling' } },
    instructions: md(
      "**Experiment 1 (simulation).** In the scaling lab, start with two servers at 300 req/s and note the latency and error rate. Add servers until errors stop. Then lower the load to 100 req/s: you are now paying for capacity you do not use. Which quality attribute scenario would justify keeping it (hint: surviving the loss of a server at peak)?",
      "**Experiment 2 (Go, real execution).** The parallel formula assumes independent failures. Model a **correlated** failure: all three app replicas run the same release, and a bad deploy (probability 0.002 per month in this made-up model) takes all of them down at once. Change option B's availability to `serial(lb, parallel(vm, 3), parallel(db, 2), 1-0.002)` and re-run. Observe how one shared cause wipes out most of the gain from three replicas. This is why staged rollouts and multiple zones matter as much as replica count.",
    ),
  },
  production: md(
    "- **Write the scenarios down** in the design doc or ADR, with their response measures, before comparing options. Revisit them when the business changes.\n- **Turn the important ones into SLOs** (Level B7): p99 latency and availability scenarios become service level objectives with alerts on error budget burn.\n- **Measure, don't assume**: component availability numbers from vendors are for their component, not your path through it. Use real incident history and load tests where you have them.\n- **Count people as cost**: a design that needs an on-call rotation of experts to operate is more expensive than its cloud bill shows.\n- Frameworks such as the [AWS Well-Architected Framework](https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html) and [Azure Well-Architected](https://learn.microsoft.com/en-us/azure/well-architected/) organize review questions by pillar (reliability, security, cost, performance, operations); they are useful checklists, not answers.",
  ),
  mistakes: [
    {
      title: 'Requirements that cannot be tested',
      wrong: `The system must be fast, scalable and highly available.`,
      right: `At 500 req/s, GET /products/{id} answers in under 150 ms at p99.
If one app server fails at peak, error rate stays below 0.1% and
recovers within 30 s.`,
      explanation: "Vague adjectives cannot settle a design argument or fail a test. A scenario with a response measure can be estimated on paper, load-tested before launch and monitored afterwards.",
    },
    {
      title: 'Adding replicas and assuming the nines multiply',
      explanation: "Three replicas at 99.5% only give 99.99999% if they fail independently. They share a deploy pipeline, a config, a zone, a database and often a bug. Model the shared causes (as in the failure experiment) and spread replicas across failure domains.",
    },
    {
      title: 'Optimizing an attribute nobody asked for',
      explanation: "Building multi-region active-active for an internal reporting tool, or shaving 5 ms off an endpoint whose users wait for a 2 s batch job, spends cost and modifiability on an attribute with no scenario behind it. Start from ranked scenarios, not from the most impressive architecture.",
    },
    {
      title: 'Averages instead of percentiles',
      explanation: "A mean latency of 50 ms can hide 1% of requests taking 3 s, and with fan-out many users hit that 1%. State latency scenarios as percentiles (p95, p99) over a time window.",
    },
  ],
  bestPractices: [
    "State each important quality attribute as a scenario with a measurable response measure.",
    "Rank the scenarios with the people who own the business outcome, then compare options against that ranking.",
    "For every big decision, record which attributes it helps and which it hurts (sensitivity and trade-off points).",
    "Remember serial availability multiplies down; add redundancy across independent failure domains.",
    "Include cost and operability in every comparison; they are quality attributes too.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Three components in series at 99.9% each, and a pair of redundant replicas at 99% each. What does this print?',
      code: `package main

import (
	"fmt"
	"math"
)

func main() {
	chain := 0.999 * 0.999 * 0.999
	pair := 1 - math.Pow(1-0.99, 2)
	fmt.Printf("chain %.2f%%\\n", chain*100)
	fmt.Printf("pair %.2f%%\\n", pair*100)
}`,
      answer: `chain 99.70%
pair 99.99%`,
      explanation: "Serial availability is the product: 0.999³ ≈ 0.9970. Redundant replicas are down only when both are down: 1 − 0.01² = 0.9999 (assuming independent failures).",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement is a usable quality attribute scenario?',
      options: [
        'The search service should be highly performant.',
        'Under normal load, a search request returns results within 200 ms at p99.',
        'The search service uses Elasticsearch for speed.',
        'Search must scale infinitely.',
      ],
      answer: 1,
      explanation: "It names the stimulus (a search request), the environment (normal load), the response and a measurable response measure (200 ms at p99). The others are adjectives or solutions.",
    },
    {
      kind: 'mcq',
      prompt: 'Synchronous replication to a second database makes every write wait for both copies. In trade-off terms this decision is:',
      options: [
        'A sensitivity point for latency only',
        'A trade-off point: better durability, worse write latency (and availability if the replica is unreachable)',
        'Irrelevant to quality attributes',
        'Strictly better than asynchronous replication',
      ],
      answer: 1,
      explanation: "It moves several attributes in opposite directions. Whether it is worth it depends on the durability scenario (\"no acknowledged write is lost\") versus the latency scenario.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does Fowler (quoting Ralph Johnson) describe architecture as "the important stuff"?',
      options: [
        'Because only senior engineers should touch it',
        'Because it is the set of diagrams produced before coding starts',
        'Because it is the decisions that are hard to change later, whatever level of the system they are at',
        'Because it covers only infrastructure choices',
      ],
      answer: 2,
      explanation: "Architecture is defined by cost of change, not by layer or by role. A data format shared by ten services can be more architectural than the choice of web framework.",
    },
  ],
  exercises: [
    {
      id: 'b2-qa-scenario-check',
      title: 'Check a latency scenario and an availability target',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Turn two quality attribute scenarios into code.",
        "1. `Percentile(samples, p)` returns the **nearest-rank** percentile: sort a copy of the samples, take rank `ceil(p/100 × n)` (1-based) and return that element. Do not reorder the caller's slice. An empty slice returns 0.\n2. `(Scenario).Check(samples)` returns the observed percentile and whether it is `<= MaxMillis`. No samples means the scenario is **not** met.\n3. `Serial(as...)` and `Parallel(a, n)` compute path and replica-group availability as in the lesson.",
      ),
      starter: `package main

import (
	"fmt"
	"math"
	"sort"
)

// Scenario: "the Percentile-th latency is at most MaxMillis".
type Scenario struct {
	Name       string
	Percentile float64 // e.g. 99
	MaxMillis  float64
}

// Percentile returns the nearest-rank percentile of samples without modifying them.
func Percentile(samples []float64, p float64) float64 {
	// TODO: copy, sort, rank = ceil(p/100*n), return element rank-1
	_ = sort.Float64s
	_ = math.Ceil
	return 0
}

// Check reports the observed percentile and whether the scenario is met.
func (s Scenario) Check(samples []float64) (observed float64, ok bool) {
	// TODO
	return 0, true
}

// Serial is the availability of components that must all be up.
func Serial(as ...float64) float64 {
	// TODO
	return 0
}

// Parallel is the availability of n independent replicas where any one is enough.
func Parallel(a float64, n int) float64 {
	// TODO
	return 0
}

func main() {
	s := Scenario{"checkout p99", 99, 300}
	fmt.Println(s.Check([]float64{120, 80, 310, 95}))
	fmt.Printf("%.4f %.4f\\n", Serial(0.999, 0.999), Parallel(0.99, 2))
}`,
      solution: `package main

import (
	"fmt"
	"math"
	"sort"
)

// Scenario: "the Percentile-th latency is at most MaxMillis".
type Scenario struct {
	Name       string
	Percentile float64 // e.g. 99
	MaxMillis  float64
}

// Percentile returns the nearest-rank percentile of samples without modifying them.
func Percentile(samples []float64, p float64) float64 {
	n := len(samples)
	if n == 0 {
		return 0
	}
	s := append([]float64(nil), samples...)
	sort.Float64s(s)
	rank := int(math.Ceil(p / 100 * float64(n)))
	if rank < 1 {
		rank = 1
	}
	if rank > n {
		rank = n
	}
	return s[rank-1]
}

// Check reports the observed percentile and whether the scenario is met.
func (s Scenario) Check(samples []float64) (observed float64, ok bool) {
	if len(samples) == 0 {
		return 0, false
	}
	observed = Percentile(samples, s.Percentile)
	return observed, observed <= s.MaxMillis
}

// Serial is the availability of components that must all be up.
func Serial(as ...float64) float64 {
	p := 1.0
	for _, a := range as {
		p *= a
	}
	return p
}

// Parallel is the availability of n independent replicas where any one is enough.
func Parallel(a float64, n int) float64 {
	return 1 - math.Pow(1-a, float64(n))
}

func main() {
	s := Scenario{"checkout p99", 99, 300}
	fmt.Println(s.Check([]float64{120, 80, 310, 95}))
	fmt.Printf("%.4f %.4f\\n", Serial(0.999, 0.999), Parallel(0.99, 2))
}`,
      hints: [
        "`s := append([]float64(nil), samples...)` copies before `sort.Float64s(s)`.",
        "Nearest rank: `rank := int(math.Ceil(p / 100 * float64(n)))`, then clamp to 1..n and return `s[rank-1]`.",
        "`Parallel(a, n)` is `1 - math.Pow(1-a, float64(n))`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"math"
	"testing"
)

func near(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func TestPercentileNearestRank(t *testing.T) {
	samples := []float64{50, 10, 40, 20, 30, 60, 70, 80, 90, 100}
	cases := []struct{ p, want float64 }{{50, 50}, {90, 90}, {99, 100}, {10, 10}, {100, 100}}
	for _, c := range cases {
		if got := Percentile(samples, c.p); got != c.want {
			t.Errorf("Percentile(p%v) = %v, want %v", c.p, got, c.want)
		}
	}
	if samples[0] != 50 || samples[1] != 10 {
		t.Fatalf("Percentile reordered the caller's slice: %v", samples)
	}
	if Percentile(nil, 99) != 0 {
		t.Fatal("empty samples should give 0")
	}
}

func TestScenarioCheck(t *testing.T) {
	s := Scenario{"p99 under 300ms", 99, 300}
	if obs, ok := s.Check([]float64{120, 80, 310, 95}); ok || obs != 310 {
		t.Fatalf("Check = %v, %v; want 310, false", obs, ok)
	}
	if obs, ok := s.Check([]float64{120, 80, 300, 95}); !ok || obs != 300 {
		t.Fatalf("Check = %v, %v; want 300, true (the bound is inclusive)", obs, ok)
	}
	if _, ok := s.Check(nil); ok {
		t.Fatal("no samples must not count as meeting the scenario")
	}
}

func TestAvailability(t *testing.T) {
	if got := Serial(0.999, 0.999, 0.999); !near(got, 0.997002999) {
		t.Errorf("Serial = %v", got)
	}
	if got := Serial(); got != 1 {
		t.Errorf("Serial() = %v, want 1 (an empty path never fails)", got)
	}
	if got := Parallel(0.99, 2); !near(got, 0.9999) {
		t.Errorf("Parallel(0.99, 2) = %v", got)
	}
	if got := Parallel(0.9, 1); !near(got, 0.9) {
		t.Errorf("Parallel(0.9, 1) = %v", got)
	}
}` },
      expectedOutputDescription: 'All tests pass: nearest-rank percentiles, inclusive scenario bound, and serial/parallel availability.',
    },
  ],
  realWorld: md(
    "- Google's SRE book publishes an [availability table](https://sre.google/sre-book/availability-table/) translating nines into allowed downtime per year, quarter, month, week and day, and the [Embracing Risk](https://sre.google/sre-book/embracing-risk/) chapter explains how teams pick a target instead of maximizing availability.\n- The SEI's [ATAM collection](https://www.sei.cmu.edu/library/architecture-tradeoff-analysis-method-collection/) documents a structured review in which stakeholders build a utility tree of prioritized scenarios and the team finds sensitivity and trade-off points in the architecture.\n- Cloud vendors' Well-Architected frameworks ([AWS](https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html), [Azure](https://learn.microsoft.com/en-us/azure/well-architected/)) are organized by quality attribute (they call them pillars) and are commonly used as review checklists.",
  ),
  goConnection: {
    lessons: ['l1-types-numbers', 'l1-func-named-variadic', 'l2-slices-basics', 'l3-table-tests', 'l3-benchmarks', 'l7-reliability-slos'],
    note: md(
      "The arithmetic here is plain `float64` and `math`; the interesting Go part is turning scenarios into **tests**. A latency scenario becomes a benchmark or load test whose percentile is checked against a bound; a table-driven test lists scenarios as cases. Copying a slice before sorting (`append([]float64(nil), s...)`) avoids surprising callers, because slices share their backing array. In production, Go services export latency histograms (e.g. with Prometheus or OpenTelemetry) and the scenario's response measure becomes an SLO.",
    ),
  },
  summary: [
    'Quality attributes (latency, availability, modifiability, security, cost...) describe how well a system works, not what it does.',
    'Architecture is the set of decisions that are expensive to change; they largely determine the quality attributes.',
    'Write attributes as measurable scenarios: stimulus, environment, response and response measure.',
    'Serial availability multiplies down; redundancy multiplies up only for independent failures.',
    'Attributes trade against each other, so the right design depends on ranked priorities; there is no universal best.',
  ],
  furtherReading: [
    { title: 'Who Needs an Architect? (Martin Fowler, IEEE Software)', url: 'https://martinfowler.com/ieeeSoftware/whoNeedsArchitect.pdf', kind: 'blog' },
    { title: 'Software Architecture Guide (Martin Fowler)', url: 'https://martinfowler.com/architecture/', kind: 'blog' },
    { title: 'ISO/IEC 25010 product quality model (overview)', url: 'https://iso25000.com/index.php/en/iso-25000-standards/iso-25010', kind: 'spec' },
    { title: 'Embracing Risk (Google SRE book)', url: 'https://sre.google/sre-book/embracing-risk/', kind: 'book' },
    { title: 'Architecture Tradeoff Analysis Method collection (SEI)', url: 'https://www.sei.cmu.edu/library/architecture-tradeoff-analysis-method-collection/', kind: 'official' },
  ],
	thinking: {
		model: 'Requirements say what a system does; quality attributes say how well, and they pull against each other like the corners of a tablecloth: tighten one (latency, security, availability) and another (cost, simplicity, modifiability) loosens. Architecture is choosing which corners to pull, and writing each one as a number you can test.',
		questions: [
			'Which two or three qualities matter most to this business, ranked?',
			'Can each be stated as a scenario with a number: under this load, this event, the system responds within that measure?',
			'Which decisions here would be expensive to change later?',
			'For availability: which components are in series, which are redundant, and are their failures really independent?',
			'Which quality are we improving that nobody has asked for?',
		],
		approach: [
			'Collect the qualities stakeholders care about and force a ranking.',
			'Rewrite each as a testable scenario: stimulus, environment, response, response measure.',
			'For each candidate design, estimate how it scores on the top qualities, including cost.',
			'Pick the design that wins on the ranked priorities, and record what it gives up.',
			'Turn the scenarios into checks: load tests, chaos drills, SLOs, cost reports.',
		],
		rulesOfThumb: [
			'Components in series multiply availability down: three 99.9 percent services in a chain give about 99.7 percent.',
			'Redundancy multiplies up only if failures are independent; two replicas in one rack or one region share fate.',
			'"Fast", "scalable" and "secure" are not requirements until they have numbers and conditions.',
			'Spend effort where the business ranks it highest; a perfect score on an unranked quality is waste.',
		],
		misconceptions: [
			{ myth: 'There is a best architecture, and good engineers know it.', reality: 'The best design depends on which qualities the business weights; change the weights and a different design wins.' },
		],
		models: ['name-the-tradeoff', 'reversible-decisions', 'tails-not-averages'],
	},
}
