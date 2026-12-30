import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-scale-load-balancing',
  moduleId: 'b5-m1-load-balancing',
  title: 'Load balancing',
  minutes: 40,
  glossary: ['sd-load-balancer', 'sd-l4-vs-l7', 'sd-round-robin', 'sd-least-connections', 'sd-power-of-two-choices', 'sd-health-check', 'sd-connection-draining'],
  objectives: [
    'Explain what a load balancer does and the difference between L4 and L7 balancing',
    'Compare round robin, random, least connections and power-of-two-choices, and predict how each behaves with a slow backend',
    'Describe health checks, connection draining and why stateless backends make balancing easy',
    'Implement and compare balancing strategies in Go with a deterministic simulation',
    'Choose where to balance: DNS, a dedicated load balancer, or client-side',
  ],
  skills: ['scalability', 'networking', 'system-design'],
  intro: md(
    "One server has a ceiling: CPU, memory, connections, and it is a single point of failure. **Horizontal scaling** runs several identical replicas instead. A **load balancer** is what makes several replicas look like one service: it accepts each request (or connection), chooses a healthy replica, and forwards it.",
    "The choice of replica matters more than it first appears. Real backends are never identical: one has a cold cache, one shares a host with a noisy neighbour, one is in the middle of garbage collection. A strategy that ignores load, like plain round robin, keeps feeding the slow one its full share, and its queue grows until those users see huge latencies. Strategies that look at load (least connections, power of two choices) route around it.",
    "This lesson covers the strategies, health checking, L4 vs L7, and then simulates four strategies in Go against three backends where one is slower.",
  ),
  analogy: md(
    "A supermarket with several checkouts. **Round robin** is a greeter sending shoppers to lanes 1, 2, 3, 1, 2, 3 regardless of queues: fine until one cashier is a trainee. **Least connections** is the greeter looking at every lane and picking the shortest. **Power of two choices** is the greeter glancing at just two random lanes and picking the shorter one: almost as good, and it works even when there are 200 lanes and many greeters who can't all watch every lane.",
    "**Health checks** are the manager closing a lane whose register broke. **Draining** is putting up a \"lane closing\" sign: finish the shoppers already in line, accept no new ones.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'load-balancing' } },
    caption: md(
      "Send requests through a load balancer to a pool of backends and switch strategies. Make one backend slower and watch its queue: with round robin it keeps receiving an equal share and its queue grows; with least connections or power of two choices, new requests shift to the faster backends. This is a conceptual simulation; its assumptions are listed in the panel.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'scale', props: { scenario: 'horizontal-scaling' } },
      caption: md(
        "Capacity view of the same idea: add replicas behind the balancer and watch throughput and latency change as offered load grows. Notice the knee: latency stays flat until utilization gets high, then climbs steeply because queues form (a queueing-model simulation, not a benchmark).",
      ),
    },
  ],
  internals: md(
    "### What a load balancer does",
    "1. **Accepts** traffic on one address (a virtual IP or DNS name).\n2. **Chooses** a backend from the healthy pool using a strategy.\n3. **Forwards** the request and relays the response; at L7 it can also retry, terminate TLS, add headers and route by path.\n4. **Watches health**: active checks (probe `GET /healthz` every few seconds) and passive checks (count errors and timeouts on real traffic). Failed backends leave the pool until they recover.",
    "### L4 vs L7",
    "- **Layer 4 (transport)** balances TCP/UDP connections by address and port without parsing HTTP. Very fast, protocol-agnostic, but it sees connections, not requests: one long-lived HTTP/2 or gRPC connection carrying thousands of requests all lands on one backend.\n- **Layer 7 (application)** parses HTTP: routes by host/path/header, balances **per request** (essential for HTTP/2 and gRPC), terminates TLS, adds `X-Forwarded-For`, retries idempotent requests. More CPU per request and more features to configure.",
    "### Strategies",
    "- **Round robin**: next backend in order. Stateless and fair when backends and requests are uniform. Weighted round robin gives bigger machines more turns.\n- **Random**: similar on average, but variance means short-term imbalance.\n- **Least connections / least outstanding requests**: pick the backend with the fewest in-flight requests. Adapts to slow backends automatically, but needs an accurate global view; with many independent balancer instances each sees only its own counts.\n- **Power of two choices (P2C)**: sample two backends at random, pick the less loaded. Envoy's documentation notes that Mitzenmacher et al. showed this is nearly as good as a full scan ([Envoy load balancers](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/load_balancing/load_balancers)). O(1) per decision and avoids the \"herd\" effect where every balancer picks the same least-loaded backend at once.\n- **Hash-based** (IP hash, consistent hashing on a key): the same client or key always reaches the same backend, for cache locality or session affinity. Loses balance when a few keys are hot. Consistent hashing is covered in the next lessons' sharding material.",
    "### Stateless backends",
    "Balancing is easy when any replica can serve any request: keep session state in a shared store (Redis, the database, or a signed token) instead of process memory ([12-factor: processes](https://12factor.net/processes)). Sticky sessions work around in-memory state but make balancing uneven and lose sessions when a replica dies.",
  ),
  deepDive: md(
    "### Why least-connections beats round robin with a slow backend",
    "With arrival rate λ split evenly across n backends, each receives λ/n. If one backend can only serve μ_slow < λ/n requests per second, its queue grows without bound no matter how idle the others are: utilization above 100% on one node. Load-aware strategies reduce the share sent to the slow node until its arrival rate matches what it can serve. The simulation below shows exactly that.",
    "### Where to balance",
    "- **DNS** (several A records, or geo-DNS): spreads clients across regions or balancer IPs. Coarse, cached by resolvers for the TTL, no health awareness inside the TTL.\n- **Dedicated balancer** (cloud LB, NGINX, HAProxy, Envoy): the usual choice in front of a service. Must itself be redundant.\n- **Client-side** (gRPC clients, service meshes): each client holds the backend list from service discovery and balances itself. No extra hop; every client must implement health and strategy logic. Google's SRE book describes client-side balancing with subsetting, where each client talks only to a subset of backends to bound connection counts ([Load Balancing in the Datacenter](https://sre.google/sre-book/load-balancing-datacenter/)).",
    "### Draining and slow start",
    "Before removing a backend (deploy, scale-in), stop sending it new requests and let in-flight ones finish; Go's `http.Server.Shutdown` does the server side of this. New backends with cold caches can be ramped up gradually (slow start) so they are not flooded immediately.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Redundant L7 load balancer in front of stateless Go replicas',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 70, y: 300 },
            { id: 'dns', kind: 'dns', label: 'DNS: api.example.com', x: 220, y: 120 },
            { id: 'lb', kind: 'load-balancer', label: 'L7 load balancer', x: 330, y: 300, replicas: 2, config: { strategy: 'least outstanding requests', healthCheck: 'GET /healthz every 5s', tls: 'terminated here' } },
            { id: 'app', kind: 'go-service', label: 'api (stateless)', x: 580, y: 300, replicas: 4, config: { shutdown: 'drain on SIGTERM', sessions: 'none in memory' } },
            { id: 'redis', kind: 'redis', label: 'Redis: sessions / cache', x: 830, y: 170 },
            { id: 'db', kind: 'postgres', label: 'Postgres primary', x: 830, y: 430 },
            { id: 'mon', kind: 'monitoring', label: 'Metrics: per-backend latency, errors', x: 580, y: 520 },
          ],
          edges: [
            { id: 'c-d', from: 'client', to: 'dns', protocol: 'udp', label: 'resolve' },
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-app', from: 'lb', to: 'app', protocol: 'http' },
            { id: 'app-r', from: 'app', to: 'redis', protocol: 'redis' },
            { id: 'app-db', from: 'app', to: 'db', protocol: 'sql' },
            { id: 'lb-mon', from: 'lb', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'req', name: 'A request', steps: [
                { edge: 'c-d', note: 'DNS returns the balancer addresses' },
                { edge: 'c-d', reverse: true },
                { edge: 'c-lb', note: 'TLS terminates at the balancer' },
                { edge: 'lb-app', note: 'pick the healthy replica with the fewest in-flight requests' },
                { edge: 'app-r', note: 'session lives here, so any replica can serve the user' },
                { edge: 'app-r', reverse: true },
                { edge: 'app-db' },
                { edge: 'app-db', reverse: true },
                { edge: 'lb-app', reverse: true },
                { edge: 'c-lb', reverse: true },
                { edge: 'lb-mon', note: 'latency and status per backend feed alerts and outlier detection' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Two balancer instances (so the balancer is not itself a single point of failure) in front of four stateless Go replicas. Sessions live in Redis, so the balancer is free to pick any replica for every request. Note what still is a single point of failure here: the Postgres primary. Load balancing the stateless tier is easy; scaling the data tier is the subject of the database levels.",
    ),
  },
  tradeoffs: md(
    "- **Round robin**: choose when backends are homogeneous and requests cost about the same; trivial and stateless. Fails badly with a slow or overloaded backend, and with very uneven request costs.\n- **Least connections**: choose when request durations vary (APIs mixing cheap and expensive calls, long-polling) and there is a single balancer or shared state. Cost: per-backend counters, and with many balancer instances each one's view is partial.\n- **Power of two choices**: choose for many balancer instances or client-side balancing at scale; near-least-connections quality with O(1) work and less herding. Cost: randomness (seed it in tests), slightly worse than a perfect global view.\n- **Hash / sticky**: choose when locality matters more than evenness (per-user caches, WebSocket sessions, sharded data). Cost: hot keys create hot backends; adding/removing backends remaps keys (consistent hashing minimizes this).\n- **L4 vs L7**: L4 for raw throughput, non-HTTP protocols or TLS passthrough; L7 for per-request balancing of HTTP/2 and gRPC, path routing, retries and observability.\n- **Dedicated vs client-side**: a dedicated balancer is simpler for clients and centralizes policy, at the cost of an extra hop and another fleet to run; client-side removes the hop but pushes complexity into every client library.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math/rand/v2"
)

// Backend is a fake server: one worker, a FIFO queue, a fixed service time.
type Backend struct {
	Name         string
	ServiceTicks int
	queue        []int // arrival tick of each request (head is in service)
	doneAt       int
	served       int
	maxConns     int
	latencySum   int
	latencyMax   int
}

func (b *Backend) Conns() int { return len(b.queue) }

type Strategy interface {
	Name() string
	Pick(bs []*Backend) int
}

type RoundRobin struct{ next int }

func (r *RoundRobin) Name() string { return "round-robin" }
func (r *RoundRobin) Pick(bs []*Backend) int {
	i := r.next % len(bs)
	r.next++
	return i
}

type Random struct{ rng *rand.Rand }

func (r *Random) Name() string           { return "random" }
func (r *Random) Pick(bs []*Backend) int { return r.rng.IntN(len(bs)) }

type LeastConn struct{}

func (LeastConn) Name() string { return "least-conn" }
func (LeastConn) Pick(bs []*Backend) int {
	best := 0
	for i, b := range bs {
		if b.Conns() < bs[best].Conns() {
			best = i
		}
	}
	return best
}

// P2C: sample two distinct backends at random, send to the less loaded one.
type P2C struct{ rng *rand.Rand }

func (p *P2C) Name() string { return "power-of-two" }
func (p *P2C) Pick(bs []*Backend) int {
	a := p.rng.IntN(len(bs))
	b := p.rng.IntN(len(bs) - 1)
	if b >= a {
		b++
	}
	if bs[b].Conns() < bs[a].Conns() {
		return b
	}
	return a
}

// simulate sends n requests in a bursty but fixed pattern (2, 1, 0 per tick:
// one request per tick on average), then drains the queues.
func simulate(s Strategy, n int) []*Backend {
	bs := []*Backend{
		{Name: "a", ServiceTicks: 2},
		{Name: "b", ServiceTicks: 2},
		{Name: "slow", ServiceTicks: 4}, // e.g. noisy neighbour or cold cache
	}
	pattern := []int{2, 1, 0}
	sent := 0
	for t := 0; ; t++ {
		pending := false
		for _, b := range bs {
			if len(b.queue) > 0 && t == b.doneAt { // request finished
				lat := t - b.queue[0]
				b.latencySum += lat
				b.latencyMax = max(b.latencyMax, lat)
				b.served++
				b.queue = b.queue[1:]
				if len(b.queue) > 0 {
					b.doneAt = t + b.ServiceTicks
				}
			}
			pending = pending || len(b.queue) > 0
		}
		for range pattern[t%len(pattern)] {
			if sent == n {
				break
			}
			sent++
			b := bs[s.Pick(bs)]
			b.queue = append(b.queue, t)
			if len(b.queue) == 1 {
				b.doneAt = t + b.ServiceTicks
			}
			b.maxConns = max(b.maxConns, b.Conns())
			pending = true
		}
		if sent == n && !pending {
			return bs
		}
	}
}

func main() {
	const requests = 60
	strategies := []Strategy{
		&RoundRobin{},
		&Random{rng: rand.New(rand.NewPCG(1, 2))},
		LeastConn{},
		&P2C{rng: rand.New(rand.NewPCG(1, 2))},
	}
	fmt.Printf("%-13s %-12s %-12s %s\\n", "strategy", "served", "max conns", "latency mean/max (ticks)")
	for _, s := range strategies {
		bs := simulate(s, requests)
		var served, conns []int
		sum, worst := 0, 0
		for _, b := range bs {
			served = append(served, b.served)
			conns = append(conns, b.maxConns)
			sum += b.latencySum
			worst = max(worst, b.latencyMax)
		}
		fmt.Printf("%-13s %-12s %-12s %.1f/%d\\n", s.Name(), fmt.Sprint(served), fmt.Sprint(conns), float64(sum)/requests, worst)
	}
}`,
    expectedOutput: `strategy      served       max conns    latency mean/max (ticks)
round-robin   [20 20 20]   [1 1 6]      5.8/23
random        [15 21 24]   [3 2 10]     8.6/39
least-conn    [27 20 13]   [2 1 1]      2.5/4
power-of-two  [23 23 14]   [2 3 2]      3.2/8`,
  },
  walkthrough: [
    { lines: [8, 20], text: "A fake backend: one worker, a FIFO queue of arrival times, and a fixed service time. `Conns()` is the number of in-flight requests (queued + in service), the signal load-aware strategies use." },
    { lines: [22, 39], text: "The `Strategy` interface and the two load-blind strategies. `Random` uses a `*rand.Rand` created from a fixed `PCG` seed, so the run is reproducible." },
    { lines: [41, 52], text: "**Least connections**: a full scan for the smallest `Conns()`, ties to the lowest index." },
    { lines: [54, 68], text: "**Power of two choices**: two distinct random indexes (the second is drawn from n-1 values and shifted past the first), then the less loaded of the two." },
    { lines: [70, 112], text: "A discrete-time simulation. Each tick, finished requests leave (recording latency), then new requests arrive in a fixed bursty pattern (2, 1, 0 per tick: one per tick on average) and are routed by the strategy. Backends `a` and `b` take 2 ticks per request, `slow` takes 4. Total capacity is 1.25 requests/tick, so the system as a whole is not overloaded." },
    { lines: [114, 135], text: "Runs 60 requests through each strategy. **Round robin** gives `slow` a third of the traffic (0.33/tick) although it can only serve 0.25/tick: its queue reaches 6 and the worst request waits 23 ticks. **Random** is worse (variance). **Least-conn** sends `slow` only what it can absorb: max latency 4 ticks. **P2C** gets close with only two samples per decision." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'horizontal-scaling' } },
    instructions: md(
      "**Simulation.** Run three replicas at moderate load.",
      "1. Kill one replica abruptly. With health checks every few seconds, requests routed to it fail until it is ejected: how many errors does a check interval cost at your request rate? Shorter intervals and **passive** checks (eject after N consecutive errors) shrink that window.\n2. Instead of killing it, make one replica slow (double its service time). Watch p99 latency under a load-blind strategy versus a load-aware one.\n3. Raise offered load until total utilization is near 100%. Now even a perfect strategy can't help: every queue grows. Load balancing spreads load; it does not create capacity.",
      "**Try it in Go:** in the example, change `slow` to `ServiceTicks: 8` and rerun. Round robin's worst latency explodes while least-conn barely changes. Then set the arrival pattern to `[]int{2, 2, 0}` (1.33 per tick, above the 1.25 capacity) and observe that every strategy's latency now grows with the number of requests.",
    ),
  },
  production: md(
    "- **Health endpoints**: separate **liveness** (process is alive) from **readiness** (can serve: dependencies reachable, warm-up done). The balancer should route on readiness. Keep checks cheap and don't make them depend on every downstream, or one shared dependency outage ejects every replica at once.\n- **Graceful shutdown**: on SIGTERM, fail readiness, keep serving in-flight requests, then `http.Server.Shutdown(ctx)`. Deploys without draining show up as 502s.\n- **Timeouts and retries at the balancer**: bound upstream timeouts; retry only idempotent requests, and limit retries so a struggling pool isn't hit with amplified load.\n- **Metrics per backend**: request rate, latency percentiles and error rate per replica expose the \"one bad host\" problem that pool-wide averages hide. Outlier detection can eject such hosts automatically.\n- **Long-lived connections**: HTTP/2, gRPC and WebSockets need L7 or client-side balancing, and connection max-age so clients rebalance after scale-out.\n- **The balancer is infrastructure too**: run it redundantly, watch its own CPU and connection limits, and know its idle timeouts (mismatched keep-alive timeouts between balancer and Go server cause sporadic 502s).",
  ),
  mistakes: [
    {
      title: 'Round robin over backends with different speeds',
      explanation: "Equal shares only make sense for equal capacity. A replica on a smaller instance, a host with a noisy neighbour, or one with a cold cache gets the same traffic and becomes the p99. Use weights for known differences and a load-aware strategy for unknown ones.",
    },
    {
      title: 'Picking from an empty pool',
      wrong: `healthy := filterHealthy(backends)
b := healthy[rng.IntN(len(healthy))]`,
      right: `healthy := filterHealthy(backends)
if len(healthy) == 0 {
	return nil, ErrNoHealthyBackend // → 503 to the client
}
b := healthy[rng.IntN(len(healthy))]`,
      explanation: md(
        "When every backend fails its health check, `IntN(0)` panics:",
        fence(`panic: invalid argument to IntN`, 'text'),
        "Decide explicitly what happens with zero healthy backends: return 503 quickly, or (as some balancers do) \"fail open\" and try all backends anyway on the theory that the health checks are what's broken.",
      ),
    },
    {
      title: 'Keeping user sessions in process memory',
      explanation: "If login state lives in a Go map inside one replica, the balancer must pin users to it (sticky sessions), load becomes uneven, and a deploy or crash logs everyone on that replica out. Put sessions in a shared store or a signed cookie so any replica can serve any request.",
    },
    {
      title: 'L4 balancing for gRPC',
      explanation: "gRPC multiplexes many requests over one long-lived HTTP/2 connection. An L4 balancer assigns the connection once, so every request from that client hits the same backend while new replicas sit idle. Use an L7 proxy that balances per request, or client-side balancing.",
    },
  ],
  bestPractices: [
    "Keep the balanced tier stateless; move sessions and caches to shared stores.",
    "Prefer load-aware strategies (least outstanding requests, power of two choices) when request costs or backend speeds vary.",
    "Route on readiness, drain before removing a backend, and implement graceful shutdown in every Go server.",
    "Run the balancer redundantly and monitor latency and errors per backend, not just per pool.",
    "Retry at the balancer only for idempotent requests, with a small bounded budget.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Round robin that skips unhealthy backends. Backend `b` recovers after four picks. What is printed?',
      code: `package main

import (
	"fmt"
	"strings"
)

func main() {
	backends := []string{"a", "b", "c"}
	healthy := map[string]bool{"a": true, "b": false, "c": true}
	next := 0
	pick := func() string {
		for range backends {
			b := backends[next%len(backends)]
			next++
			if healthy[b] {
				return b
			}
		}
		return "none"
	}

	var got []string
	for range 4 {
		got = append(got, pick())
	}
	healthy["b"] = true // health check passes again
	for range 3 {
		got = append(got, pick())
	}
	fmt.Println(strings.Join(got, " "))
}`,
      answer: `a c a c a b c`,
      explanation: "The counter keeps advancing past `b` while it is unhealthy, so picks alternate `a c a c`. After `b` recovers, `next` is 6, so the order resumes at `a`, then `b`, then `c`.",
    },
    {
      kind: 'mcq',
      prompt: 'One of four identical-looking replicas suddenly becomes 3x slower. Which strategy keeps p99 latency lowest without any configuration change?',
      options: ['Round robin', 'Random', 'Least outstanding requests', 'IP hash'],
      answer: 2,
      explanation: "Requests pile up on the slow replica, so its in-flight count rises and least-outstanding-requests stops sending it new work. Round robin, random and IP hash all keep sending it a fixed share.",
    },
    {
      kind: 'mcq',
      prompt: 'Why might a fleet of 50 independent load balancer instances prefer power of two choices over "always pick the least loaded"?',
      options: [
        'P2C is deterministic',
        'With partial, slightly stale views, many balancers choosing the same "least loaded" backend at once overload it; random sampling of two spreads decisions',
        'Least connections cannot work over HTTP',
        'P2C needs no health checks',
      ],
      answer: 1,
      explanation: "Herding: if all balancers see the same backend as least loaded, they all send to it simultaneously. Sampling two at random keeps most of the benefit while decorrelating decisions, at O(1) cost.",
    },
    {
      kind: 'mcq',
      prompt: 'A gRPC service scaled from 2 to 6 replicas, but CPU on the 4 new replicas stays near zero. The most likely cause?',
      options: [
        'gRPC does not support more than 2 replicas',
        'Clients hold long-lived HTTP/2 connections that an L4 balancer assigned to the original 2 replicas',
        'The new replicas failed to compile',
        'Round robin always prefers older replicas',
      ],
      answer: 1,
      explanation: "L4 balancing assigns connections, not requests. Existing HTTP/2 connections stay where they are. Use L7 or client-side per-request balancing, and limit connection age so clients reconnect and spread out.",
    },
  ],
  exercises: [
    {
      id: 'b5-lb-least-conn',
      title: 'PickLeastConn with health checks',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `PickLeastConn(bs []Backend) int`:",
        "- Consider only backends with `Healthy == true`.\n- Return the index of the one with the fewest `Conns`; on a tie, the lowest index.\n- Return `-1` if no backend is healthy (including an empty slice).",
        "An unhealthy backend with zero connections must never win: it's idle precisely because it is broken.",
      ),
      starter: `package main

import "fmt"

type Backend struct {
	Name    string
	Conns   int  // requests currently in flight
	Healthy bool // result of the last health check
}

// PickLeastConn returns the index of the healthy backend with the fewest
// in-flight connections. Ties go to the lowest index. If no backend is
// healthy it returns -1.
func PickLeastConn(bs []Backend) int {
	// TODO
	return 0
}

func main() {
	bs := []Backend{{"a", 3, true}, {"b", 1, false}, {"c", 2, true}}
	fmt.Println(PickLeastConn(bs))
}`,
      solution: `package main

import "fmt"

type Backend struct {
	Name    string
	Conns   int  // requests currently in flight
	Healthy bool // result of the last health check
}

// PickLeastConn returns the index of the healthy backend with the fewest
// in-flight connections. Ties go to the lowest index. If no backend is
// healthy it returns -1.
func PickLeastConn(bs []Backend) int {
	best := -1
	for i, b := range bs {
		if !b.Healthy {
			continue
		}
		if best == -1 || b.Conns < bs[best].Conns {
			best = i
		}
	}
	return best
}

func main() {
	bs := []Backend{{"a", 3, true}, {"b", 1, false}, {"c", 2, true}}
	fmt.Println(PickLeastConn(bs))
}`,
      hints: [
        "Start with `best := -1` and `continue` past unhealthy backends.",
        "Replace `best` when it is still -1 or when `b.Conns < bs[best].Conns` (strictly less keeps the lowest index on ties).",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestPickLeastConn(t *testing.T) {
	tests := []struct {
		name string
		bs   []Backend
		want int
	}{
		{"fewest wins", []Backend{{"a", 3, true}, {"b", 1, true}, {"c", 2, true}}, 1},
		{"tie goes to lowest index", []Backend{{"a", 2, true}, {"b", 1, true}, {"c", 1, true}}, 1},
		{"skip unhealthy even if idle", []Backend{{"a", 3, true}, {"b", 0, false}, {"c", 2, true}}, 2},
		{"first is unhealthy", []Backend{{"a", 0, false}, {"b", 5, true}}, 1},
		{"none healthy", []Backend{{"a", 0, false}, {"b", 0, false}}, -1},
		{"empty pool", nil, -1},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := PickLeastConn(tc.bs); got != tc.want {
				t.Fatalf("PickLeastConn = %d, want %d", got, tc.want)
			}
		})
	}
}` },
      expectedOutputDescription: 'All table cases pass: fewest connections, ties, unhealthy skipping and the empty pool.',
    },
  ],
  realWorld: md(
    "- **NGINX** documents round-robin (default), least-connected and IP-hash balancing, weights, and passive health checks via `max_fails` / `fail_timeout` ([HTTP load balancing](https://nginx.org/en/docs/http/load_balancing.html)).\n- **Envoy**'s least-request balancer uses power of two choices by default, citing Mitzenmacher's result that it is nearly as good as a full scan ([Envoy load balancers](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/load_balancing/load_balancers)). The underlying analysis is Mitzenmacher's thesis *The Power of Two Choices in Randomized Load Balancing* ([PDF](https://www.eecs.harvard.edu/~michaelm/postscripts/mythesis.pdf)).\n- **Google**'s SRE book describes client-side balancing inside datacenters, subsetting, and moving from simple to weighted round robin based on backend-reported load ([Load Balancing in the Datacenter](https://sre.google/sre-book/load-balancing-datacenter/)).",
  ),
  goConnection: {
    lessons: ['l2-interfaces', 'l2-methods-receivers', 'l4-mutex', 'l4-atomics', 'l5-graceful-shutdown', 'l5-net-http-server-config', 'l7-k8s-probes-shutdown'],
    note: md(
      "Strategies are a natural **interface** (`Pick([]*Backend) int`) with value and pointer receivers depending on whether they hold state (round robin's counter needs a pointer receiver). A real Go balancer built on `httputil.ReverseProxy` would track in-flight counts with `sync/atomic` (`atomic.Int64` incremented before proxying and decremented in a `defer`), guard the backend list with a `sync.RWMutex` updated by a health-check goroutine, and use a seeded `*rand.Rand` per goroutine or a locked one. On the backend side, `http.Server.Shutdown` implements draining, and server timeouts must be aligned with the balancer's idle timeout.",
    ),
  },
  summary: [
    'A load balancer makes replicas look like one service: accept, choose a healthy backend, forward, watch health.',
    'L4 balances connections; L7 balances requests and is required for good HTTP/2 and gRPC distribution.',
    'Round robin is fine for uniform backends; least connections and power of two choices adapt to slow ones.',
    'Health checks, readiness and draining matter as much as the strategy.',
    'Balancing spreads load but cannot create capacity; stateless backends make it simple.',
  ],
  furtherReading: [
    { title: 'NGINX: Using nginx as HTTP load balancer', url: 'https://nginx.org/en/docs/http/load_balancing.html', kind: 'official' },
    { title: 'Envoy: Supported load balancers', url: 'https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/load_balancing/load_balancers', kind: 'official' },
    { title: 'Google SRE book: Load Balancing in the Datacenter', url: 'https://sre.google/sre-book/load-balancing-datacenter/', kind: 'book' },
    { title: 'System Design Primer: Load balancer', url: 'https://github.com/donnemartin/system-design-primer#load-balancer', kind: 'repo' },
    { title: 'The Twelve-Factor App: Processes (stateless)', url: 'https://12factor.net/processes', kind: 'official' },
  ],
	thinking: {
		model: 'A load balancer is a host seating guests at tables: it can only spread guests over the tables that exist, it must notice when a table is closed, and the seating rule matters most when some tables eat much slower than others. Balancing adds no capacity; it decides who waits where.',
		questions: [
			'Are the backends stateless, so any of them can serve any request?',
			'Does the balancer see connections (L4) or individual requests (L7), and does that match the protocol (HTTP/2 and gRPC multiplex)?',
			'What happens when one backend becomes slow but not dead?',
			'How does the balancer learn a backend is unhealthy or shutting down, and how long does that take?',
			'Where should balancing live: DNS, a dedicated balancer, or the client?',
		],
		approach: [
			'Make backends stateless by moving sessions to a shared store or a signed token.',
			'Choose the layer: L7 for HTTP routing, retries and multiplexed protocols, L4 for raw TCP and very high throughput.',
			'Start with round robin; switch to least-requests or power-of-two-choices when backend speed varies.',
			'Add health checks, readiness that fails during shutdown, and connection draining on deploy.',
			'Simulate or load test with one slow backend and watch tail latency, not only the average.',
		],
		rulesOfThumb: [
			'Power of two random choices (pick two, send to the less busy) gets most of the benefit of least-connections with little coordination.',
			'With gRPC or HTTP/2 behind an L4 balancer, one long-lived connection pins all requests to one backend.',
			'Sticky sessions are a workaround for state in memory; prefer removing the state.',
			'Health checks should test what the backend needs to serve (dependencies within reason), but not fail everything when one shared dependency blips.',
		],
		misconceptions: [
			{ myth: 'Round robin spreads load evenly.', reality: 'It spreads requests evenly. If requests or backends differ in cost, the slow backend builds a queue while the others idle.' },
		],
		models: ['everything-is-a-queue', 'tails-not-averages', 'where-is-the-state'],
	},
}
