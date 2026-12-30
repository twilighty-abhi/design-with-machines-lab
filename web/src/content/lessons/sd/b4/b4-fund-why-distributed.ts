import type { Lesson } from '../../../../types/content.ts'
import { md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-fund-why-distributed',
  moduleId: 'b4-m1-fundamentals',
  title: 'Why distribute, and the fallacies',
  minutes: 12,
  objectives: [
    'Name the three legitimate reasons to distribute a system: scale, availability and locality',
    'List the eight fallacies of distributed computing and give a concrete failure caused by each',
    'Compute how availability multiplies across serial dependencies and improves with redundant replicas',
    'Explain why fan-out turns rare slow calls into common slow requests',
  ],
  skills: ['distributed', 'system-design'],
  glossary: ['sd-fallacies', 'sd-partial-failure', 'sd-network-partition', 'sd-latency', 'sd-spof', 'sd-percentile', 'sd-availability-zone'],
  intro: md(
    "A single well-provisioned server is the simplest system you will ever operate: one clock, one memory, one disk, and either it works or it does not. You leave that world for only three reasons:",
    "- **Scale**: the data or the traffic no longer fits on one machine, even a big one.\n- **Availability**: one machine is one failure away from an outage; copies on independent hardware keep serving when one dies.\n- **Locality**: users are far away, and the speed of light puts a floor under every round trip; a copy near them cuts latency.",
    "The price is that machines now talk over a **network** and **fail independently**. Some of the system can be broken while the rest works (**partial failure**), messages can be delayed or lost, and no node can see the whole state at once. In the early 1990s engineers at Sun Microsystems (L. Peter Deutsch and colleagues, with James Gosling adding the eighth) wrote down the assumptions newcomers make that turn out to be false: the **fallacies of distributed computing**. Every later lesson in this level is a way of living without one of them.",
  ),
  analogy: md(
    "One cook in one kitchen never loses an order. A restaurant chain with a central kitchen, delivery drivers and branch counters can serve far more people in far more places, but now an order can be lost in a van, a branch can lose its phone line while still taking orders, and two branches can sell the last cake. The chain is not worse than the cook; it has different problems, and it must design for them on purpose.",
  ),
  visual: {
    spec: { kind: 'net', props: { scenario: 'latency-numbers' } },
    caption: md(
      "Latency is not zero. Compare a main-memory reference, a round trip inside one datacenter and a round trip across a continent: each step is orders of magnitude slower. Cross-region round trips dominate any design that coordinates across regions. Figures are order-of-magnitude illustrations, not measurements of your hardware.",
    ),
  },
  internals: md(
    "### The eight fallacies, and what each one breaks",
    "1. **The network is reliable.** Packets are dropped, connections reset, switches reboot. A call can fail *after* the server did the work. Design: timeouts, retries, idempotency (`b4-fund-failure-models`).\n2. **Latency is zero.** A chatty API that makes 50 sequential calls at 1 ms each costs 50 ms; across regions at ~70 ms each it costs seconds. Design: batch, parallelize, keep coordination inside a region.\n3. **Bandwidth is infinite.** Replicating a 2 TB database or shipping full objects on every change saturates links. Design: deltas, compression, back-pressure.\n4. **The network is secure.** Internal traffic can be sniffed or spoofed. Design: mTLS, authentication between services, least privilege.\n5. **Topology doesn't change.** IPs move, pods reschedule, routes flap. Design: service discovery, health checks, no hard-coded addresses.\n6. **There is one administrator.** Different teams and providers change configs, certificates and firewalls independently. Design: explicit contracts, observability across boundaries.\n7. **Transport cost is zero.** Serialization costs CPU, and cross-zone or internet egress costs money. Design: measure bytes moved, place chatty components together.\n8. **The network is homogeneous.** Mixed hardware, protocols and versions behave differently. Design: standard protocols, versioned schemas, compatibility testing.",
    "### Availability arithmetic (a model, not a guarantee)",
    "If a request needs **all** of k independent dependencies, each up with probability p, the request succeeds with probability p^k: ten services at 99.9% each give about 99.0%: roughly 3.6 days of failure per year, against under 9 hours for any one of them. If a request needs **any one** of n independent replicas, it fails only when all are down: 1 − (1 − p)^n. Two replicas at 99% give 99.99%.",
    "The word doing the work is **independent**. Replicas in the same rack, on the same power feed, running the same buggy release or sharing one configuration push fail together, and the formula overstates the benefit. That is why replicas are spread across failure domains (hosts, racks, availability zones, regions).",
    "### Fan-out and tail latency",
    "If a page fans out to n backends in parallel and waits for all of them, it is as slow as the **slowest**. If each call is slow with probability q (say, its p99 tail: q = 0.01), the page is slow with probability 1 − (1 − q)^n. With 100 backends that is about 63%: the backends' rare tail becomes the page's typical case. Dean and Barroso described this in *The Tail at Scale*; the cures are fewer dependencies on the critical path, hedged requests, and timeouts with partial results.",
  ),
  deepDive: md(
    "### Partial failure is the defining property",
    "On one machine a bug usually crashes the whole process, which is easy to notice. In a distributed system a node can be alive but slow, reachable from some peers but not others, or have done the work and lost the reply. The caller sees only silence. Bailis and Kingsbury collected real incidents of partitions in production networks in *The Network is Reliable* (ACM Queue, 2014): misconfigured switches, NIC bugs, GC pauses that looked like partitions, and partitions inside cloud providers. The lesson is not that networks are terrible; it is that rare events happen daily at scale.",
    "### Distribute last, not first",
    "A single PostgreSQL primary on modern hardware handles far more than most products ever need, and a standby gives availability without distributed writes. Distribute when a measured limit forces you to, and distribute the narrowest piece: read replicas before sharding, a queue before a microservice split.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'One service, three reasons to distribute',
        design: {
          nodes: [
            { id: 'users', kind: 'client', label: 'Users (two continents)', x: 80, y: 300 },
            { id: 'cdn', kind: 'cdn', label: 'CDN (locality)', x: 260, y: 140 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 260, y: 360, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'API (Go, stateless)', x: 480, y: 360, replicas: 3, config: { reason: 'scale + availability' } },
            { id: 'db', kind: 'postgres', label: 'Primary + standby', x: 740, y: 260, replicas: 2, config: { failover: 'standby in another zone' } },
            { id: 'cache', kind: 'redis', label: 'Cache', x: 740, y: 460 },
            { id: 'obj', kind: 'object-storage', label: 'Images', x: 480, y: 120 },
          ],
          edges: [
            { id: 'e1', from: 'users', to: 'cdn', protocol: 'https' },
            { id: 'e2', from: 'cdn', to: 'obj', protocol: 's3', label: 'cache miss' },
            { id: 'e3', from: 'users', to: 'lb', protocol: 'https' },
            { id: 'e4', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e5', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'e6', from: 'api', to: 'cache', protocol: 'redis' },
          ],
          flows: [
            {
              id: 'f1', name: 'Page load',
              steps: [
                { edge: 'e1', note: 'Static assets come from a nearby CDN edge: locality beats the speed of light.' },
                { edge: 'e3' },
                { edge: 'e4', note: 'Any of three API replicas can answer: losing one is not an outage.' },
                { edge: 'e6', note: 'Every extra hop is another place to fail or be slow.' },
                { edge: 'e6', reverse: true },
                { edge: 'e5', note: 'Writes still go to one primary: the hardest part to distribute, so it is distributed least.' },
                { edge: 'e5', reverse: true },
                { edge: 'e4', reverse: true },
                { edge: 'e3', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each reason maps to a different piece: the CDN for locality, API replicas for scale and availability, a standby database for availability. Note how little is truly distributed: stateless replicas are easy, replicated state is the hard part the rest of this level is about.",
    ),
  },
  tradeoffs: md(
    "- **One big machine** is simplest and has no partial failure, but has a hard ceiling and is a single point of failure. Fits most early products, internal tools, and anything whose data fits comfortably on one server.\n- **Stateless replicas behind a load balancer** give scale and availability for compute at low complexity. They do nothing for the data tier.\n- **Replicated data** (standby, read replicas, quorum stores) adds availability and read capacity but introduces replication lag, failover and consistency questions (modules 2–4).\n- **Partitioned (sharded) data** removes the size ceiling but makes cross-partition queries and transactions expensive (module 5).\n- **Multi-region** gives locality and survives a region loss, at the cost of cross-region latency on any coordinated write and real egress bills.\n\nNone of these is \"better\"; each buys one property with complexity you must operate.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
)

// serial: a request needs every dependency to be up.
func serial(ps []float64) float64 {
	a := 1.0
	for _, p := range ps {
		a *= p
	}
	return a
}

// parallel: a request needs any one of n independent replicas.
func parallel(p float64, n int) float64 {
	return 1 - math.Pow(1-p, float64(n))
}

// slowFanout: probability that at least one of n parallel calls is slow,
// when each call is slow with probability q.
func slowFanout(q float64, n int) float64 {
	return 1 - math.Pow(1-q, float64(n))
}

func downtime(a float64) float64 { return (1 - a) * 365 * 24 } // hours per year

func main() {
	deps := []float64{0.999, 0.999, 0.999, 0.999, 0.999, 0.999, 0.999, 0.999, 0.999, 0.999}
	a := serial(deps)
	fmt.Printf("10 dependencies at 99.9%%: %.4f%% (%.1f h down/year)\\n", a*100, downtime(a))

	for _, n := range []int{1, 2, 3} {
		r := parallel(0.99, n)
		fmt.Printf("%d replica(s) at 99%%: %.4f%% (%.2f h down/year)\\n", n, r*100, downtime(r))
	}

	for _, n := range []int{1, 10, 100} {
		fmt.Printf("fan-out to %3d calls, each slow 1%% of the time: page slow %.1f%%\\n", n, slowFanout(0.01, n)*100)
	}
}`,
    expectedOutput: `10 dependencies at 99.9%: 99.0045% (87.2 h down/year)
1 replica(s) at 99%: 99.0000% (87.60 h down/year)
2 replica(s) at 99%: 99.9900% (0.88 h down/year)
3 replica(s) at 99%: 99.9999% (0.01 h down/year)
fan-out to   1 calls, each slow 1% of the time: page slow 1.0%
fan-out to  10 calls, each slow 1% of the time: page slow 9.6%
fan-out to 100 calls, each slow 1% of the time: page slow 63.4%`,
  },
  walkthrough: [
    { lines: [8, 15], text: "`serial` multiplies the probabilities: the request succeeds only if every dependency is up at the same time. Each dependency you add can only lower the result." },
    { lines: [17, 20], text: "`parallel` computes the chance that **not all** n replicas are down. This assumes independence; correlated failures (same rack, same bad deploy) make the real number worse." },
    { lines: [22, 26], text: "`slowFanout` is the same formula applied to latency: the page waits for all calls, so it is slow if any single call is slow." },
    { lines: [28, 28], text: "Converts an availability into hours of failure per year, which is easier to reason about than a row of nines." },
    { lines: [30, 33], text: "Ten 99.9% dependencies in series give about 99.0%: roughly 87 hours a year instead of under 9 for each one alone." },
    { lines: [35, 38], text: "Redundancy works the other way: two independent 99% replicas give 99.99%." },
    { lines: [40, 42], text: "Fan-out: a 1-in-100 slow call becomes a 63% chance of a slow page at 100 backends. This is why tail latency (p99, p999) matters more as systems grow." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'retries' } },
    instructions: md(
      "The first fallacy in action: an unreliable server plus naive clients. This is an aggregate **simulation** in abstract ticks.",
      "1. Keep policy **retry immediately** and play about 30 ticks. **Expect:** goodput roughly equals offered load; the system is healthy.\n2. Press **Server brownout**. **Expect:** timeouts rise, and every timeout becomes a retry, so offered load jumps far above capacity.\n3. Keep playing after the brownout ends. **Expect:** goodput stays low because the server is busy with requests whose clients already gave up. The network \"failure\" is over but the system has not recovered. Why?\n4. Switch to **backoff + jitter + retry budget** (the run replays). **Expect:** a quick recovery. Which fallacy did the naive client assume?",
    ),
  },
  production: md(
    "- **Count your dependencies on the critical path** and multiply their SLOs. If the product needs 99.9% and it calls eight services, each needs to be much better than 99.9%, or the call must survive their failure (cache, default, degrade).\n- **Spread replicas across failure domains** (zones at least) and test that losing one zone actually works; independence is an assumption you must verify.\n- **Measure tail latency, not averages**, for every downstream call, and set timeouts from those percentiles.\n- **Track bytes and egress costs** between zones and regions; the seventh fallacy shows up on the invoice.\n- **Authenticate internal traffic** (mTLS or signed tokens); the fourth fallacy is how lateral movement happens after a breach.",
  ),
  mistakes: [
    {
      title: 'Treating a remote call like a local function call',
      wrong: `user := users.Get(id)        // looks local, is a network call
orders := orders.List(user)  // and so is this
for _, o := range orders {
	o.Items = items.Get(o.ID) // N more round trips, no timeout
}`,
      right: `ctx, cancel := context.WithTimeout(ctx, 300*time.Millisecond)
defer cancel()
user, err := users.Get(ctx, id)
if err != nil {
	return err // or degrade: the call can fail independently
}
orders, err := orders.ListWithItems(ctx, user.ID) // one batched call`,
      explanation: "Hiding the network behind a function call that looks local invites fallacies 1 and 2: no timeout, no error handling, and a loop of sequential round trips. Make remote calls visibly remote: a `context.Context` with a deadline, an error return, and batched APIs.",
    },
    {
      title: 'Adding replicas that share a failure domain',
      explanation: "Three replicas on one host, one rack or one availability zone do not give 1 − (1 − p)³. A power or network failure in that domain takes all three. Independence must be engineered: spread across zones, avoid deploying a bad release everywhere at once, and avoid a shared dependency (one config service, one DNS name) that all replicas need.",
    },
    {
      title: 'Distributing before measuring',
      explanation: "Splitting a monolith or sharding a database \"for scale\" before any limit is measured buys partial failure, network latency and operational cost with no benefit. Scale up first, add read replicas and caches, and distribute the narrow piece that is actually saturated.",
    },
  ],
  bestPractices: [
    "Distribute for a named reason (scale, availability or locality) backed by a measurement.",
    "Make every remote call visibly remote: context deadline, error handling, idempotency where it may be retried.",
    "Keep the number of synchronous dependencies on the critical path small.",
    "Place replicas in independent failure domains and test failover regularly.",
    "Design and monitor for tail latency, not mean latency.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A checkout request synchronously calls five services, each with 99.9% availability (independent failures). Roughly what is the best availability checkout can have?",
      options: ['99.9%', '99.5%', '99.95%', '95%'],
      answer: 1,
      explanation: "0.999⁵ ≈ 0.995. Serial dependencies multiply, so the whole is less available than any part. To do better, remove dependencies from the critical path or make checkout survive some of them being down.",
    },
    {
      kind: 'predict',
      prompt: "What does this print?",
      code: `package main

import (
	"fmt"
	"math"
)

func main() {
	q := 0.01 // each backend call is slow 1% of the time
	for _, n := range []int{1, 50} {
		fmt.Printf("%d: %.0f%%\\n", n, (1-math.Pow(1-q, float64(n)))*100)
	}
}`,
      answer: `1: 1%
50: 39%`,
      explanation: "With one call the request is slow 1% of the time; with 50 parallel calls it is slow whenever any of them is: 1 − 0.99⁵⁰ ≈ 39.5%, printed as 39%. Fan-out turns the backend's p99 into the page's common case.",
    },
    {
      kind: 'mcq',
      prompt: "Two replicas run in the same rack on the same power feed. Why does 1 − (1 − p)² overestimate their availability?",
      options: [
        'Because replicas double the load on the network',
        'Because the formula assumes independent failures, and a shared rack or power feed makes them fail together',
        'Because availability cannot exceed the availability of the load balancer',
        'Because replication lag makes the second replica useless',
      ],
      answer: 1,
      explanation: "Redundancy math assumes independence. Shared failure domains (rack, power, zone, configuration, release) correlate failures, which is why replicas are spread across zones.",
    },
    {
      kind: 'mcq',
      prompt: "A service hard-codes the IP address of its database replica. After the cloud provider replaces the VM, the service fails. Which fallacy was assumed?",
      options: ['Bandwidth is infinite', 'Topology does not change', 'Transport cost is zero', 'The network is homogeneous'],
      answer: 1,
      explanation: "Hosts, IPs and routes change. Use DNS names, service discovery or a managed endpoint, and re-resolve on failure.",
    },
  ],
  exercises: [
    {
      id: 'b4-why-availability',
      title: 'Availability of a request path',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "A request path is a list of **tiers** called one after another. Each tier has `Replicas` independent copies with availability `P`; a tier is up if **any** replica is up, and the request succeeds only if **every** tier is up.",
        "Implement `PathAvailability(tiers []Tier) float64`. An empty path has availability 1. A tier with 0 replicas is never up.",
      ),
      starter: `package main

import "fmt"

// Tier is one hop of a request path: Replicas independent copies, each up
// with probability P.
type Tier struct {
	Name     string
	P        float64
	Replicas int
}

// PathAvailability returns the probability that every tier has at least one
// replica up, assuming all failures are independent.
func PathAvailability(tiers []Tier) float64 {
	// TODO
	return 0
}

func main() {
	path := []Tier{{"lb", 0.999, 2}, {"api", 0.99, 3}, {"db", 0.999, 1}}
	fmt.Printf("%.6f\\n", PathAvailability(path))
}`,
      solution: `package main

import (
	"fmt"
	"math"
)

// Tier is one hop of a request path: Replicas independent copies, each up
// with probability P.
type Tier struct {
	Name     string
	P        float64
	Replicas int
}

// PathAvailability returns the probability that every tier has at least one
// replica up, assuming all failures are independent.
func PathAvailability(tiers []Tier) float64 {
	a := 1.0
	for _, t := range tiers {
		a *= 1 - math.Pow(1-t.P, float64(t.Replicas))
	}
	return a
}

func main() {
	path := []Tier{{"lb", 0.999, 2}, {"api", 0.99, 3}, {"db", 0.999, 1}}
	fmt.Printf("%.6f\\n", PathAvailability(path))
}`,
      hints: [
        "A tier is down only when all its replicas are down: (1 − P)^Replicas.",
        "Multiply the per-tier availabilities together; start from 1.0.",
        "math.Pow(x, 0) is 1, so a tier with 0 replicas naturally gives 1 − 1 = 0.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"math"
	"testing"
)

func near(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func TestPathAvailability(t *testing.T) {
	cases := []struct {
		name  string
		tiers []Tier
		want  float64
	}{
		{"empty", nil, 1},
		{"single", []Tier{{"a", 0.99, 1}}, 0.99},
		{"two replicas", []Tier{{"a", 0.99, 2}}, 0.9999},
		{"serial", []Tier{{"a", 0.9, 1}, {"b", 0.9, 1}}, 0.81},
		{"zero replicas", []Tier{{"a", 0.99, 0}, {"b", 0.9, 1}}, 0},
		{"mixed", []Tier{{"lb", 0.999, 2}, {"api", 0.99, 3}, {"db", 0.999, 1}}, (1 - 0.001*0.001) * (1 - 0.01*0.01*0.01) * 0.999},
	}
	for _, c := range cases {
		if got := PathAvailability(c.tiers); !near(got, c.want) {
			t.Errorf("%s: got %.9f, want %.9f", c.name, got, c.want)
		}
	}
}` },
      expectedOutputDescription: "`TestPathAvailability` passes for empty, serial, redundant and zero-replica paths.",
    },
  ],
  realWorld: md(
    "- **The fallacies** are documented with their history (Deutsch's seven at Sun, Gosling's eighth) on [Wikipedia](https://en.wikipedia.org/wiki/Fallacies_of_distributed_computing).\n- **Amazon's Dynamo paper** explains distribution for availability: Amazon's shopping cart had to accept writes \"even if disks are failing, network routes are flapping, or data centers are being destroyed by tornados\" ([Dynamo, SOSP 2007](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)).\n- **Jeff Hodges' *Notes on Distributed Systems for Young Bloods*** is a practitioner's list of the same lessons: distributed systems fail partially, latency and coordination are expensive, and you should measure before you build ([somethingsimilar.com](https://www.somethingsimilar.com/2013/01/14/notes-on-distributed-systems-for-young-bloods/)).",
  ),
  goConnection: {
    lessons: ['l4-timeouts', 'l3-context-basics', 'l3-http-client-production', 'l7-distributed-failure', 'l7-microservices-when'],
    note: md(
      "In Go the first two fallacies become code review rules: every outbound call takes a `context.Context` with a deadline (`l3-context-basics`, `l4-timeouts`), and the `http.Client` has timeouts set (`l3-http-client-production`). `l7-distributed-failure` shows what partial failure looks like from inside a Go service, and `l7-microservices-when` covers when splitting a Go monolith is worth the fallacies you sign up for.",
    ),
  },
  summary: [
    "Distribute only for scale, availability or locality, and only the piece that needs it.",
    "The price is partial failure: parts of the system fail independently and the network delays and loses messages.",
    "The eight fallacies (reliable network, zero latency, infinite bandwidth, secure network, fixed topology, one administrator, free transport, homogeneous network) each map to a design rule.",
    "Serial dependencies multiply availability down; independent replicas multiply unavailability down. Independence must be engineered.",
    "Fan-out turns a backend's rare slow call into a common slow request; design for the tail.",
  ],
  furtherReading: [
    { title: 'Fallacies of distributed computing (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Fallacies_of_distributed_computing', kind: 'tutorial' },
    { title: 'Notes on Distributed Systems for Young Bloods (Jeff Hodges)', url: 'https://www.somethingsimilar.com/2013/01/14/notes-on-distributed-systems-for-young-bloods/', kind: 'blog' },
    { title: 'Dynamo: Amazon\'s Highly Available Key-value Store (SOSP 2007)', url: 'https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf', kind: 'spec' },
    { title: 'Designing Data-Intensive Applications (Kleppmann), chapter 8', url: 'https://dataintensive.net/', kind: 'book' },
  ],
  thinking: {
    model: 'Splitting a program across machines turns every function call into a letter sent through an unreliable post office. You only pay that price for three things you cannot get on one machine: more capacity, survival when a machine dies, or being near users far away.',
    questions: [
      'Which of scale, availability or locality do we actually need, backed by numbers?',
      'Could a bigger single machine, or a single machine plus a replica, do the job?',
      'For each remote call, what happens if it is slow, lost or answered twice?',
      'Do the "redundant" replicas share a power supply, rack, zone or deploy?',
      'How many backends does one user request fan out to, and what is the slowest one\'s tail?',
    ],
    approach: [
      'State the requirement that forces distribution, with a number (requests per second, allowed downtime, latency from a region).',
      'Distribute only the piece that needs it and keep the rest local.',
      'Walk the eight fallacies against each new network hop and write the handling for each: timeouts, retries, auth, versioning.',
      'Compute availability: multiply serial dependencies, combine independent replicas, and check independence is real.',
      'Estimate tail latency under fan-out and add hedging, timeouts or fewer hops where it dominates.',
    ],
    rulesOfThumb: [
      'A monolith on a big machine with a standby handles far more load than most teams expect.',
      'Every serial dependency lowers availability; two 99.9% services in series give roughly 99.8%.',
      'Replicas only help if they fail independently.',
      'With fan-out to 100 backends, a 1-in-100 slow call affects most requests.',
    ],
    misconceptions: [
      { myth: 'Microservices make a system more available.', reality: 'More services in the request path multiply failure points; availability improves only with redundancy and isolation designed in.' },
    ],
    models: ['first-principles-physics', 'tails-not-averages', 'simplest-thing-then-evolve'],
  },
}
