import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-strat-vertical-horizontal',
  moduleId: 'b5-m5-scaling-strategies',
  title: 'Vertical vs horizontal scaling',
  minutes: 14,
  objectives: [
    'Compare scaling up (bigger machines) with scaling out (more machines) on cost, limits, failure and complexity',
    'Use Amdahl\'s law to explain why a serial fraction caps speed-up',
    'Use the Universal Scalability Law to explain why contention and coherence can make throughput fall as nodes are added',
    'Decide which tier to scale and how, given where the bottleneck is',
  ],
  skills: ['scalability', 'system-design', 'performance'],
  intro: md(
    "When a system runs out of capacity there are two basic moves. **Vertical scaling** (scaling up) replaces a machine with a bigger one: more cores, more memory, faster disks. **Horizontal scaling** (scaling out) adds more machines and spreads the work across them.",
    "Scaling up needs no code changes and keeps everything on one machine, where communication is cheap and consistency is easy. But machines only get so big, the biggest ones are disproportionately expensive, and one machine is one failure domain. Scaling out can in principle grow without limit and survives individual failures, but only if the work can actually be split, and every bit of shared state or coordination between nodes eats into the gain. This lesson puts numbers on that \"only if\".",
  ),
  analogy: md(
    "Moving house. A bigger truck (vertical) is simple: one driver, one trip, everything stays together, but the biggest truck on the market sets your limit, and if it breaks down nothing moves. More trucks (horizontal) can carry anything, but the boxes must be split between them, someone has to coordinate who takes what, and if every truck has to wait at the same narrow loading dock (contention), or the drivers must keep phoning each other (coherence), adding trucks stops helping and eventually makes things slower.",
  ),
  visual: {
    spec: { kind: 'scale', props: { scenario: 'single-server' } },
    caption: md(
      "Start with one server and find its knee: latency stays flat until utilization gets high, then climbs steeply. Scaling up raises this ceiling (more cores per server); scaling out adds servers behind a balancer. Queueing-model simulation with documented assumptions, not a benchmark.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'scale', props: { scenario: 'horizontal-scaling' } },
      caption: md(
        "Scale out the app tier: 2 → 3 → 4 servers restores latency. Then raise the load and keep adding servers: past a point the shared database is the bottleneck and more app servers do nothing. That shared database is the σ (contention) term in the Universal Scalability Law below.",
      ),
    },
  ],
  internals: md(
    "### Scaling up",
    "- **Pros**: no distribution logic; transactions, joins and caches stay local; latency between components is memory or loopback speed. The default first move for databases.\n- **Cons**: a hard ceiling (the largest instance available), prices that rise faster than capacity near the top end, downtime or a failover to resize on many platforms, and a single failure domain. Software must also use the extra cores: a single-threaded process, or one serialized on a global lock, gains nothing from 64 cores.",
    "### Scaling out",
    "- **Pros**: grows in small steps, uses commodity machines, tolerates node failures, can follow load up and down (autoscaling).\n- **Cons**: needs a load balancer and **stateless** nodes (next lesson), or partitioned data (module 6). Brings network latency, partial failure and consistency problems with it. Each node adds some coordination cost.",
    "### Amdahl's law: the serial fraction",
    "If a fraction *p* of the work can be spread over *n* workers and the rest (1 − p) cannot, the speed-up is",
    "> S(n) = 1 / ((1 − p) + p / n)",
    "As n grows, S approaches 1 / (1 − p). With 95% parallel work the ceiling is 20×, no matter how many nodes you add ([Amdahl's law](https://en.wikipedia.org/wiki/Amdahl%27s_law)).",
    "### The Universal Scalability Law: contention and coherence",
    "Neil Gunther's USL adds a second penalty ([Gunther, 2008](https://arxiv.org/abs/0808.1431)):",
    "> C(n) = n / (1 + σ(n − 1) + κ·n(n − 1))",
    "- **σ (contention)**: work that queues on something shared: a primary database, a global lock, a single leader. This is Amdahl's serial fraction in another form.\n- **κ (coherence)**: work nodes do to stay consistent with *each other*: cache invalidations, cluster membership, distributed locks, cross-shard queries. It grows with the number of node *pairs*, so throughput peaks at n* = √((1 − σ) / κ) and then **falls** as nodes are added (retrograde scaling).",
    "You can fit σ and κ to load-test measurements at a few cluster sizes, then predict where scaling out stops paying off. Reducing σ means removing shared bottlenecks (partitioning, replicas, caches). Reducing κ means reducing cross-node chatter (shared-nothing designs, partitioned ownership, fewer broadcast operations).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Typical mix: scale out the stateless tier, scale up (then split) the data tier',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 260, y: 300, replicas: 2 },
            { id: 'app', kind: 'go-service', label: 'api: scaled out (8 small instances)', x: 480, y: 300, replicas: 8, config: { scaling: 'horizontal', state: 'none' } },
            { id: 'redis', kind: 'redis', label: 'Redis cache (reduces σ on the DB)', x: 720, y: 160 },
            { id: 'pg', kind: 'postgres', label: 'Postgres primary: scaled up (large instance)', x: 760, y: 340, config: { scaling: 'vertical first', writes: 'all here' } },
            { id: 'replica', kind: 'postgres', label: 'Read replicas', x: 760, y: 500, replicas: 2 },
          ],
          edges: [
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-app', from: 'lb', to: 'app', protocol: 'http' },
            { id: 'app-r', from: 'app', to: 'redis', protocol: 'redis' },
            { id: 'app-pg', from: 'app', to: 'pg', protocol: 'sql', label: 'writes' },
            { id: 'app-rep', from: 'app', to: 'replica', protocol: 'sql', label: 'reads' },
            { id: 'pg-rep', from: 'pg', to: 'replica', protocol: 'tcp', async: true, label: 'replication' },
          ],
          flows: [
            {
              id: 'write', name: 'A write request', steps: [
                { edge: 'c-lb' },
                { edge: 'lb-app', note: 'any of the 8 replicas' },
                { edge: 'app-pg', note: 'every replica\'s writes meet here: the contention term' },
                { edge: 'app-pg', reverse: true },
                { edge: 'pg-rep', note: 'asynchronous copy to read replicas' },
                { edge: 'lb-app', reverse: true },
                { edge: 'c-lb', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The common shape: stateless app servers scale out cheaply behind a balancer, while the database, which is shared, is scaled up first and then relieved with caches and read replicas. All writes still meet at one primary, so it remains the σ of this system; going beyond its limit means partitioning the data (module 6).",
    ),
  },
  tradeoffs: md(
    "- **Scale up when**: the component is stateful and hard to distribute (a relational primary), the load fits comfortably in the largest affordable machine, or you need a quick fix with no code change. Cost: a ceiling, steep prices at the top, a single failure domain, resize downtime.\n- **Scale out when**: the tier is stateless or partitionable, load varies (autoscaling saves money), or you need to survive node failures. Cost: balancers, service discovery, distributed-systems failure modes, and coordination overhead that caps the gain.\n- **Many small vs few large nodes**: small nodes give finer scaling steps and smaller blast radius per failure; large nodes waste less on per-node overhead (agents, sidecars, runtime memory) and reduce coordination (κ grows with node pairs).\n- **Fix the software first**: a global lock, a single-threaded hot loop or a chatty protocol can cap scaling more than hardware. Profiling may beat buying.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
)

// amdahl: speed-up on n workers when a fraction p of the work parallelizes
// perfectly and the rest (1-p) is serial.
func amdahl(n, p float64) float64 { return 1 / ((1 - p) + p/n) }

// usl: Gunther's Universal Scalability Law, relative capacity C(n).
// sigma = contention (waiting for a shared resource: a lock, a primary DB),
// kappa = coherence (nodes keeping each other in sync: every node talks to
// every other node, so cost grows with n*(n-1)).
func usl(n, sigma, kappa float64) float64 {
	return n / (1 + sigma*(n-1) + kappa*n*(n-1))
}

func main() {
	const p, sigma, kappa = 0.95, 0.05, 0.001
	const perNode = 1000.0 // req/s one node handles alone

	fmt.Printf("%5s %10s %10s %10s %10s\\n", "nodes", "linear", "amdahl", "usl", "per node")
	for _, n := range []float64{1, 2, 4, 8, 16, 32, 64, 128} {
		u := usl(n, sigma, kappa)
		fmt.Printf("%5.0f %10.0f %10.0f %10.0f %10.0f\\n",
			n, perNode*n, perNode*amdahl(n, p), perNode*u, perNode*u/n)
	}
	peak := math.Sqrt((1 - sigma) / kappa)
	fmt.Printf("USL peak at n = sqrt((1-sigma)/kappa) = %.1f nodes\\n", peak)
	fmt.Printf("Amdahl ceiling as n -> infinity: %.0f req/s\\n", perNode/(1-p))
}`,
    expectedOutput: `nodes     linear     amdahl        usl   per node
    1       1000       1000       1000       1000
    2       2000       1905       1901        951
    4       4000       3478       3442        861
    8       8000       5926       5690        711
   16      16000       9143       8040        503
   32      32000      12549       9034        282
   64      64000      15422       7822        122
  128     128000      17415       5422         42
USL peak at n = sqrt((1-sigma)/kappa) = 30.8 nodes
Amdahl ceiling as n -> infinity: 20000 req/s`,
  },
  walkthrough: [
    { lines: [8, 10], text: "**Amdahl's law** as a one-line function: serial time (1 − p) plus parallel time divided over n workers." },
    { lines: [12, 18], text: "**USL**: relative capacity with a contention penalty linear in n and a coherence penalty that grows with n(n − 1), the number of node pairs." },
    { lines: [20, 29], text: "A node alone handles 1000 req/s. The model parameters are illustrative: 95% parallel work for Amdahl; σ = 0.05 and κ = 0.001 for USL. Each row prints ideal linear scaling, Amdahl, USL and the USL throughput per node." },
    { lines: [30, 33], text: "Amdahl approaches its 20,000 req/s ceiling slowly. USL **peaks** near 31 nodes at about 9,000 req/s, and adding more makes it worse: 64 nodes deliver less than 32, and 128 deliver about what 7 nodes did. Per-node throughput falls from 1000 to 42: most of each node's work is coordination." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'db-bottleneck' } },
    instructions: md(
      "**Simulation**, then Go.",
      "1. In the database-bottleneck scenario the app tier has spare CPU while the database pool is exhausted. Predict what adding app servers does (nothing useful: more servers just wait for the same connections), then try it. This is σ in action: a shared resource every node needs.\n2. Now add read replicas (or raise DB connections). Which part of the load moves, and what stays on the primary? Writes do not spread: the remaining contention.\n3. In the Go example, set `kappa = 0` and rerun. Without coherence costs USL never turns down; it approaches the Amdahl-style ceiling 1/σ = 20× instead. Then set `sigma = 0` too: perfectly linear. Which of your own system's components contribute σ, and which contribute κ?\n4. Fit by hand: a load test measures 1000 req/s on 1 node and 3442 on 4. Assuming κ = 0, which σ explains it? (Solve 4 / (1 + 3σ) = 3.442: σ ≈ 0.054.)",
    ),
  },
  production: md(
    "- **Measure before choosing**: find the saturated resource (CPU, memory, connections, locks, disk, network) with the USE method (lesson in module 7). Scaling out a tier that is not the bottleneck only moves money.\n- **Load-test at several sizes** (1, 2, 4, 8 nodes) and plot throughput against node count. A curve that bends early means contention; one that turns down means coherence costs. Fit USL to predict the next step.\n- **Know your ceilings**: the largest instance type you can buy, the database's maximum connections, the balancer's limits, and per-account cloud quotas.\n- **Failure domains**: one big node is one failure. Several smaller nodes across availability zones survive the loss of one, but each zone needs enough headroom to absorb the others' share.\n- **Cost**: compare cost per unit of *useful* throughput at your actual load, including per-node overheads and the engineering cost of distribution.",
  ),
  mistakes: [
    {
      title: 'Adding app servers when the database is the bottleneck',
      explanation: "More app replicas open more connections and send more queries to the same saturated database. Latency gets worse, not better. Identify the bottleneck tier first; fix the database with caching, replicas, query tuning or partitioning.",
    },
    {
      title: 'Assuming linear scaling in capacity plans',
      explanation: "\"One node does 1000 req/s, so 20 nodes do 20,000\" ignores contention and coherence. Measure at several cluster sizes and model the curve, or at least plan with a significant scaling-efficiency discount.",
    },
    {
      title: 'Scaling up software that cannot use the cores',
      explanation: "A process bound by one goroutine, a global mutex or a single-threaded dependency gets no faster on a 64-core machine. Check per-core utilization and lock contention profiles before buying a bigger instance.",
    },
    {
      title: 'Coordination that grows with cluster size',
      explanation: "Every node broadcasting cache invalidations to every other node, or a cluster-wide lock taken per request, adds a cost proportional to node pairs. This is the κ term, and it makes large clusters slower than small ones. Partition ownership so nodes rarely need to talk to each other.",
    },
  ],
  bestPractices: [
    "Scale the bottleneck tier, and confirm it is the bottleneck with measurements.",
    "Scale stateless tiers out; scale stateful tiers up first, then add replicas, caches and finally partitioning.",
    "Measure throughput at several cluster sizes and fit a model (USL) before betting on a larger cluster.",
    "Reduce contention (shared locks, single primaries) and coherence (cross-node chatter) in the design.",
    "Spread nodes across failure domains and keep enough headroom to lose one.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '90% of the work parallelizes perfectly. What speed-ups does Amdahl\'s law give for 1, 10 and 100 workers?',
      code: `package main

import "fmt"

func main() {
	p := 0.9 // 90% of each request's work parallelizes; 10% is serial
	for _, n := range []float64{1, 10, 100} {
		fmt.Printf("n=%-3.0f speed-up %.1f\\n", n, 1/((1-p)+p/n))
	}
}`,
      answer: `n=1   speed-up 1.0
n=10  speed-up 5.3
n=100 speed-up 9.2`,
      explanation: "S(n) = 1 / (0.1 + 0.9/n). With 10 workers, 1 / 0.19 ≈ 5.3. With 100, 1 / 0.109 ≈ 9.2, already close to the ceiling of 1 / 0.1 = 10. Ten times the workers bought less than twice the speed-up.",
    },
    {
      kind: 'mcq',
      prompt: 'In the USL, which term can make throughput **decrease** as nodes are added?',
      options: ['σ (contention)', 'κ (coherence)', 'Both equally', 'Neither; throughput never decreases'],
      answer: 1,
      explanation: "Contention alone produces a ceiling (Amdahl-like). The coherence term grows with n(n − 1), so beyond n* = √((1 − σ)/κ) it outweighs the added capacity and throughput falls.",
    },
    {
      kind: 'mcq',
      prompt: 'A Postgres primary at 90% CPU handles all writes for a product. Which is usually the first, simplest scaling move?',
      options: [
        'Shard the database across 16 nodes',
        'Scale the primary up to a larger instance, and move reads to replicas and caches',
        'Add more application servers',
        'Switch to a different database',
      ],
      answer: 1,
      explanation: "Scaling up a stateful primary needs no application changes and buys time; offloading reads reduces its load. Sharding is powerful but a large design change. More app servers only add load to the primary.",
    },
    {
      kind: 'mcq',
      prompt: 'Load tests show 1 node: 1000 req/s, 8 nodes: 6000 req/s, 16 nodes: 6500 req/s, 32 nodes: 5800 req/s. What does this indicate?',
      options: [
        'Perfect linear scaling',
        'Only network bandwidth limits',
        'Significant coherence cost: throughput peaked somewhere between 8 and 32 nodes (around 16) and is now retrograde',
        'The load balancer is round robin',
      ],
      answer: 2,
      explanation: "Throughput falling as nodes are added is the signature of the coherence (κ) term: cross-node coordination grows faster than capacity.",
    },
  ],
  exercises: [
    {
      id: 'b5-usl-nodes-for',
      title: 'How many nodes does the USL say you need?',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement two functions for capacity planning with the Universal Scalability Law:",
        "- `Throughput(n, x1, sigma, kappa)` = `x1 · n / (1 + σ(n − 1) + κ·n(n − 1))`, where `x1` is what one node does alone.\n- `NodesFor(target, x1, sigma, kappa, maxN)`: the smallest `n` from 1 to `maxN` whose throughput reaches `target`, or `-1` if none does. Because USL throughput can peak and then fall, \"more nodes\" is not always an answer.",
      ),
      starter: `package main

import "fmt"

// Throughput is the USL model: what n nodes deliver when one node alone
// delivers x1 requests/s, with contention sigma and coherence kappa.
func Throughput(n int, x1, sigma, kappa float64) float64 {
	// TODO: x1 * n / (1 + sigma*(n-1) + kappa*n*(n-1))
	return x1 * float64(n)
}

// NodesFor returns the smallest n in 1..maxN whose Throughput reaches
// target, or -1 if no n up to maxN does (adding nodes cannot get there).
func NodesFor(target, x1, sigma, kappa float64, maxN int) int {
	// TODO
	return 0
}

func main() {
	fmt.Printf("%.0f\\n", Throughput(8, 1000, 0.05, 0.001))
	fmt.Println(NodesFor(8000, 1000, 0.05, 0.001, 200))
	fmt.Println(NodesFor(10000, 1000, 0.05, 0.001, 200))
}`,
      solution: `package main

import "fmt"

// Throughput is the USL model: what n nodes deliver when one node alone
// delivers x1 requests/s, with contention sigma and coherence kappa.
func Throughput(n int, x1, sigma, kappa float64) float64 {
	N := float64(n)
	return x1 * N / (1 + sigma*(N-1) + kappa*N*(N-1))
}

// NodesFor returns the smallest n in 1..maxN whose Throughput reaches
// target, or -1 if no n up to maxN does (adding nodes cannot get there).
func NodesFor(target, x1, sigma, kappa float64, maxN int) int {
	for n := 1; n <= maxN; n++ {
		if Throughput(n, x1, sigma, kappa) >= target {
			return n
		}
	}
	return -1
}

func main() {
	fmt.Printf("%.0f\\n", Throughput(8, 1000, 0.05, 0.001))
	fmt.Println(NodesFor(8000, 1000, 0.05, 0.001, 200))
	fmt.Println(NodesFor(10000, 1000, 0.05, 0.001, 200))
}`,
      hints: [
        "Convert `n` to `float64` once and write the formula directly.",
        "`NodesFor` can simply try n = 1, 2, …, maxN and return the first that reaches the target.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"math"
	"testing"
)

func near(a, b float64) bool { return math.Abs(a-b) < 0.5 }

func TestThroughput(t *testing.T) {
	cases := []struct {
		n            int
		sigma, kappa float64
		want         float64
	}{
		{1, 0.05, 0.001, 1000},
		{8, 0.05, 0.001, 5690},
		{32, 0.05, 0.001, 9034},
		{10, 0, 0, 10000},       // perfectly linear
		{10, 0.1, 0, 5263},      // contention only: Amdahl-like
		{64, 0.05, 0.001, 7822}, // past the peak: retrograde
	}
	for _, c := range cases {
		if got := Throughput(c.n, 1000, c.sigma, c.kappa); !near(got, c.want) {
			t.Errorf("Throughput(%d, 1000, %v, %v) = %.1f, want about %.0f", c.n, c.sigma, c.kappa, got, c.want)
		}
	}
}

func TestNodesFor(t *testing.T) {
	cases := []struct {
		target       float64
		sigma, kappa float64
		maxN, want   int
	}{
		{1000, 0.05, 0.001, 100, 1},
		{5000, 0.05, 0.001, 100, 7},
		{8000, 0.05, 0.001, 100, 16},
		{9100, 0.05, 0.001, 200, -1}, // the USL peak is about 9035
		{50000, 0, 0, 100, 50},
		{50000, 0, 0, 10, -1},
	}
	for _, c := range cases {
		if got := NodesFor(c.target, 1000, c.sigma, c.kappa, c.maxN); got != c.want {
			t.Errorf("NodesFor(%v, 1000, %v, %v, %d) = %d, want %d", c.target, c.sigma, c.kappa, c.maxN, got, c.want)
		}
	}
}` },
      expectedOutputDescription: 'Throughput matches the USL formula (including the retrograde region) and NodesFor finds the smallest sufficient cluster or reports -1.',
    },
  ],
  realWorld: md(
    "- **Amdahl's law** dates from Gene Amdahl's 1967 argument about the limits of parallel speed-up and is the standard first model of scaling limits ([Amdahl's law](https://en.wikipedia.org/wiki/Amdahl%27s_law)).\n- **Neil Gunther's Universal Scalability Law** adds the coherence term and is used to fit and extrapolate load-test results ([A General Theory of Computational Scalability Based on Rational Functions](https://arxiv.org/abs/0808.1431)).\n- **The Twelve-Factor App** recommends scaling out through the process model, which only works because processes are stateless and share nothing ([Concurrency](https://12factor.net/concurrency)).",
  ),
  goConnection: {
    lessons: ['l4-gomaxprocs', 'l4-concurrency-vs-parallelism', 'l6-concurrency-contention', 'l6-cpu-profiling', 'l7-container-runtime-tuning'],
    note: md(
      "Go makes scaling **up** within one machine natural: goroutines spread across all cores up to `GOMAXPROCS`, which by default follows the CPU count and, since Go 1.25, a container's CPU limit. The same USL terms appear inside one process: a single `sync.Mutex` on a hot path is σ, and cache-line ping-pong between cores (false sharing) is a κ-like coherence cost. `go test -bench` with `-cpu=1,2,4,8` measures your own scaling curve, and the mutex and block profiles show where contention lives.",
    ),
  },
  summary: [
    'Scaling up is simple and keeps everything local, but has a ceiling, steep costs and one failure domain.',
    'Scaling out grows in small steps and survives failures, but needs stateless or partitioned design.',
    'Amdahl: a serial fraction (1 − p) caps speed-up at 1/(1 − p).',
    'USL: contention (σ) caps throughput; coherence (κ) makes it peak and then fall.',
    'Scale the actual bottleneck; stateless tiers scale out easily, shared data tiers need more work.',
  ],
  furtherReading: [
    { title: "Amdahl's law", url: 'https://en.wikipedia.org/wiki/Amdahl%27s_law', kind: 'tutorial' },
    { title: 'Gunther: A General Theory of Computational Scalability Based on Rational Functions', url: 'https://arxiv.org/abs/0808.1431', kind: 'blog', note: 'Paper deriving the Universal Scalability Law' },
    { title: 'The Twelve-Factor App: Concurrency', url: 'https://12factor.net/concurrency', kind: 'official' },
  ],
  glossary: ['sd-vertical-scaling', 'sd-horizontal-scaling', 'sd-amdahls-law', 'sd-stateless-service', 'sd-read-replica', 'sd-universal-scalability-law'],
  thinking: {
    model:
      'Scaling up buys a bigger machine; scaling out buys more machines plus the cost of making them agree. The serial and coordinating parts of the work set the ceiling either way, so first find what cannot be split.',
    questions: [
      'Which tier is actually the bottleneck right now?',
      'Is that tier stateless, partitionable, or one shared copy of data?',
      'What fraction of the work is serial or needs coordination across nodes?',
      'Can the software use more cores, or is it limited by a lock or a single thread?',
      'What happens to availability if the one big machine fails?',
    ],
    approach: [
      'Find the bottleneck with measurements before choosing a scaling direction.',
      'If the tier is stateless, scale out behind a load balancer; it is usually the cheapest path.',
      'If it holds shared state, try scaling up, read replicas or caching first, and partition only when those run out.',
      "Fit measured throughput at 1, 2, 4 and 8 nodes to Amdahl's law or the USL, and read off the realistic ceiling.",
      'Plan for failure: one big node is one failure domain; N small nodes need headroom for one to fail.',
    ],
    rulesOfThumb: [
      'Scale up first for databases and other stateful tiers; it buys time without redesign.',
      'Scale out stateless tiers early; it also gives redundancy.',
      'Never assume linear scaling in a capacity plan; measure the curve.',
      'If throughput falls when you add nodes, coordination (coherence) is the problem, not capacity.',
    ],
    misconceptions: [
      {
        myth: 'Adding servers always adds throughput.',
        reality: 'If the bottleneck is a shared database or lock, more app servers only add contention.',
      },
      {
        myth: 'Horizontal scaling is always better.',
        reality: 'It costs design complexity and coordination; for many stateful systems a bigger box is the simpler, cheaper step.',
      },
    ],
    models: ['find-the-bottleneck', 'coordination-is-expensive', 'name-the-tradeoff'],
  },
}
