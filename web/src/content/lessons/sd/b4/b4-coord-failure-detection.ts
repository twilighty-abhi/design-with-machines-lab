import type { Lesson } from '../../../../types/content.ts'
import { md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-coord-failure-detection',
  moduleId: 'b4-m6-coordination',
  title: 'Heartbeats, failure detection and gossip',
  minutes: 14,
  objectives: [
    'Explain why every failure detector trades detection speed against false suspicions',
    'Describe heartbeat and timeout detectors and how to choose the timeout',
    'Compute a phi-accrual suspicion level from heartbeat inter-arrival times',
    'Explain gossip dissemination, why it spreads in about log N rounds, and how SWIM detects failures',
  ],
  skills: ['distributed', 'reliability'],
  glossary: ['sd-heartbeat', 'sd-gossip', 'sd-partial-failure', 'sd-timeout', 'sd-health-check', 'sd-failover', 'sd-split-brain', 'sd-swim', 'sd-phi-accrual'],
  intro: md(
    "Almost every mechanism in this level starts with \"when a node fails...\": failover promotes a follower, Raft elects a new leader, a lease expires, a load balancer stops sending traffic, a consistent-hash ring hands a node's keys to its successor. Something has to decide that a node has failed, and over an asynchronous network nothing can decide that for certain. A slow node and a dead node look the same.",
    "**Failure detectors** therefore produce **suspicion**, not truth. This lesson covers the classic heartbeat-and-timeout detector, the adaptive **phi-accrual** detector, and **gossip** protocols that spread membership and liveness information through large clusters without a central monitor.",
  ),
  analogy: md(
    "A team chat where everyone posts \"still here\" every few minutes. If someone is quiet for an hour you assume they left, but they might be in a long meeting. A colleague who normally posts every two minutes going quiet for ten is suspicious; one who posts every forty minutes going quiet for ten is not. And news like \"Sam has left\" spreads by people mentioning it to whoever they talk to next: within a few rounds of conversations, everyone knows.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'gossip', nodes: 7 } },
    caption: md(
      "Seven members gossip their heartbeat tables to two random peers every round; each member suspects a peer whose counter has not risen for *T* ticks. Crash a member and read off when the first and the last live member noticed; pause one for 30 ticks and watch a healthy member get suspected, then refuted. Switch the detector to phi accrual to compare. **Simulation (model)** with seeded randomness; assumptions are listed in the panel.",
    ),
  },
  internals: md(
    "### Properties of a failure detector",
    "Chandra and Toueg (1996) characterised detectors by **completeness** (every crashed process is eventually suspected by every correct process) and **accuracy** (how often correct processes are wrongly suspected). In an asynchronous system you cannot have perfect accuracy and completeness at once; in practice you tune a timeout that trades **detection time** against the **false-positive rate**.",
    "### Heartbeats and timeouts",
    "Each node sends a heartbeat every interval *h* (push), or a monitor pings it (pull). If nothing arrives for timeout *T*, the node is suspected. Choosing *T*:",
    "- *T* must exceed normal heartbeat jitter, GC pauses and network hiccups, or healthy nodes are declared dead, causing needless failovers that themselves add load.\n- Detection time is roughly *T* plus the time to spread the verdict.\n- Typical setups use *T* of a few heartbeat intervals and require several consecutive misses, and verify a suspicion from a second vantage point before acting.",
    "### Phi accrual",
    "Hayashibara et al. (2004) replaced the binary verdict with a continuous **suspicion level φ**. The detector records recent heartbeat **inter-arrival times**, models their distribution, and computes φ = −log₁₀(P(a heartbeat arrives later than now)). φ = 1 means about a 10% chance the node is merely late, φ = 2 means 1%, φ = 3 means 0.1%. The application picks a threshold (e.g. 8). Because the model learns from observed intervals, the detector adapts automatically to slow networks or busy nodes.",
    "The original paper models intervals with a normal distribution (Akka does too); Cassandra uses an exponential approximation, for which φ = t / (mean × ln 10), where *t* is the time since the last heartbeat. The exercise uses that simpler form.",
    "### Gossip",
    "Centralised monitoring (everyone heartbeats to one monitor) does not scale to thousands of nodes and makes the monitor critical. **Gossip** (epidemic) protocols instead have each node, every round, exchange state with a few random peers. Information spreads like an epidemic: the number of informed nodes roughly doubles each round, so news reaches all N nodes in **O(log N)** rounds, with load per node constant and no single point of failure.",
    "- **Gossip-style heartbeats** (van Renesse et al., 1998): each node increments its own heartbeat counter and gossips its whole table; receivers keep the maximum counter per member (an idempotent, CRDT-like merge). A member whose counter has not increased for *T* is suspected.\n- **SWIM** (Das, Gupta and Motivala, 2002): each round a node pings one random member; if no ack, it asks *k* other members to ping it (**indirect probing**), which filters out problems on a single link; unanswered members are marked **suspect**, then **dead** after a timeout unless they refute it. Membership changes are **piggybacked** on the ping messages. HashiCorp's memberlist (used by Consul and Serf) implements SWIM with extensions.\n- Cassandra uses gossip to share cluster state and endpoint liveness, with a phi-accrual detector per peer.",
    "### Acting on suspicion",
    "A suspicion is input to a decision, not the decision itself. Systems that act on it must make wrong suspicions safe: a suspected leader is replaced only through consensus with a higher term, a suspected lock holder is fenced (`b4-coord-distributed-locks`), and a suspected node that is actually alive must notice and step down or rejoin.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Gossip membership for a cache cluster',
        design: {
          nodes: [
            { id: 'api', kind: 'go-service', label: 'API (reads membership)', x: 120, y: 300, replicas: 3 },
            { id: 'c1', kind: 'redis', label: 'cache-1 + gossip agent', x: 460, y: 110 },
            { id: 'c2', kind: 'redis', label: 'cache-2 + gossip agent', x: 760, y: 210 },
            { id: 'c3', kind: 'redis', label: 'cache-3 + gossip agent', x: 760, y: 430 },
            { id: 'c4', kind: 'redis', label: 'cache-4 + gossip agent', x: 460, y: 500 },
            { id: 'mon', kind: 'monitoring', label: 'Metrics: suspicions, flaps', x: 460, y: 300 },
          ],
          edges: [
            { id: 'g1', from: 'c1', to: 'c2', protocol: 'udp', label: 'ping / gossip' },
            { id: 'g2', from: 'c2', to: 'c3', protocol: 'udp' },
            { id: 'g3', from: 'c3', to: 'c4', protocol: 'udp' },
            { id: 'g4', from: 'c4', to: 'c1', protocol: 'udp' },
            { id: 'g5', from: 'c1', to: 'c3', protocol: 'udp', label: 'indirect ping-req' },
            { id: 'a1', from: 'api', to: 'c1', protocol: 'tcp', label: 'membership query' },
            { id: 'm1', from: 'c2', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'f1', name: 'cache-3 stops responding',
              steps: [
                { edge: 'g2', note: 'cache-2 pings cache-3: no ack within the round.' },
                { edge: 'g1', reverse: true, note: 'cache-2 asks other members to probe cache-3 (indirect ping).' },
                { edge: 'g5', note: 'cache-1 pings cache-3 on its behalf: also no ack. cache-3 is marked suspect.' },
                { edge: 'g4', note: 'The suspicion spreads by gossip, piggybacked on regular pings; within a few rounds every member knows.' },
                { edge: 'a1', note: 'APIs read membership and stop routing keys to cache-3 once it is confirmed dead.' },
                { edge: 'm1', note: 'Suspicions that are later refuted are counted: a high rate means the timeout is too aggressive.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "No central monitor: every member probes a random peer each round and spreads what it learns. Indirect probes keep one bad link from evicting a healthy node.",
    ),
  },
  tradeoffs: md(
    "- **Short timeout**: fast failover, more false suspicions (GC pauses, network blips) and flapping. **Long timeout**: fewer false alarms, longer outages when a node really dies.\n- **Fixed timeout vs phi accrual**: fixed is simple and predictable; phi adapts to observed behaviour but needs history and a sensible threshold.\n- **Central monitor vs gossip**: a monitor (or a coordination service with leases) gives one authoritative view but is a bottleneck and dependency; gossip scales and has no single point of failure, but views are eventually consistent and can briefly disagree.\n- **Direct vs indirect probing**: indirect probes cost extra messages but avoid declaring a node dead because of one bad link.\n- **Detection vs action**: detecting quickly is cheap; acting on a false positive (failover, rebalancing) is expensive. Many systems detect fast and act slowly.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math/rand/v2"
)

const n = 8

// Node keeps a heartbeat table: for each member, the highest heartbeat
// counter heard and the local round when it last increased.
type Node struct {
	id        int
	alive     bool
	heartbeat [n]int
	updated   [n]int
}

// merge takes the larger counter per member (gossip is idempotent).
func (a *Node) merge(b *Node, round int) {
	for m := range n {
		if b.heartbeat[m] > a.heartbeat[m] {
			a.heartbeat[m] = b.heartbeat[m]
			a.updated[m] = round
		}
	}
}

func main() {
	rng := rand.New(rand.NewPCG(1, 2)) // seeded: same run every time
	nodes := make([]*Node, n)
	for i := range nodes {
		nodes[i] = &Node{id: i, alive: true}
	}
	const suspectAfter = 6 // rounds without a heartbeat increase
	reported := map[int]bool{}

	for round := 1; round <= 20; round++ {
		if round == 5 {
			nodes[3].alive = false
			fmt.Println("round 5: node 3 crashes")
		}
		for _, nd := range nodes {
			if !nd.alive {
				continue
			}
			nd.heartbeat[nd.id]++ // bump own counter
			nd.updated[nd.id] = round
			peer := nodes[rng.IntN(n)] // gossip to one random peer
			if peer.alive && peer != nd {
				peer.merge(nd, round)
				nd.merge(peer, round)
			}
		}
		// Each live node suspects members whose counter has not moved recently.
		count := 0
		for _, nd := range nodes {
			if nd.alive && round-nd.updated[3] > suspectAfter {
				count++
			}
		}
		if count > 0 && !reported[count] {
			reported[count] = true
			fmt.Printf("round %2d: %d of 7 live nodes suspect node 3\\n", round, count)
		}
	}
	falsePos := 0
	for _, nd := range nodes {
		for m := range n {
			if nd.alive && m != 3 && 20-nd.updated[m] > suspectAfter {
				falsePos++
			}
		}
	}
	fmt.Println("false suspicions of live nodes at round 20:", falsePos)
}`,
    expectedOutput: `round 5: node 3 crashes
round 11: 3 of 7 live nodes suspect node 3
round 12: 7 of 7 live nodes suspect node 3
false suspicions of live nodes at round 20: 0`,
  },
  walkthrough: [
    { lines: [10, 17], text: "Each node keeps, per member, the highest heartbeat counter it has heard and the local round in which that counter last increased." },
    { lines: [19, 27], text: "Merging two tables takes the larger counter per member. Like a G-Counter merge it is idempotent and order-independent, so gossiping the same table twice or in any order is harmless." },
    { lines: [29, 37], text: "Eight nodes and a seeded random generator (`math/rand/v2` with a PCG source), so the gossip pattern is the same on every run." },
    { lines: [38, 54], text: "Each round every live node increments its own counter and does a push-pull exchange with one random peer. At round 5 node 3 crashes: its counter stops increasing." },
    { lines: [55, 66], text: "A node suspects node 3 when it has not seen node 3's counter increase for more than 6 rounds. Nodes that learned of node 3's last heartbeat later also suspect it later: detection time is the timeout **plus** dissemination delay." },
    { lines: [67, 76], text: "Every live member is still being heard from at round 20: no false suspicions with this timeout. Lower `suspectAfter` to 2 and run again to watch false suspicions appear." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'gossip', nodes: 7 } },
    instructions: md(
      "Tune a gossip failure detector. **Simulation (model)**: every member gossips its heartbeat table every 5 ticks; latency 3 ± 1 ticks; the suspicion timeout *T* is in ticks.",
      "1. Defaults (T = 30, fan-out 2). Play to about t = 60, then crash N3. **Expect:** the first suspicion about *T* ticks after N3's last counter increase, and all six live members within a few more gossip rounds. The detection table shows both times.\n2. Set T = 15 and add 20% message loss. **Expect:** false suspicions of live members with no fault injected, each refuted when a newer counter arrives. Now set T = 60: no false alarms, but the crash takes about twice as long to detect.\n3. Back to T = 30. Pause N2 for 30 ticks (a GC pause or VM freeze). **Expect:** members suspect N2 although it never crashed; the suspicion clears when N2 resumes gossiping. A detector cannot tell slow from dead.\n4. Set fan-out to 1, then 3. **Expect:** fewer rounds to spread news means faster, more uniform detection, at the cost of more messages.\n5. Switch the detector to phi accrual (threshold 3) and repeat step 1. **Expect:** no fixed *T*: the threshold is reached after about 3 × ln 10 ≈ 7 mean gossip gaps. Lower the threshold to 1 and false suspicions return.",
    ),
  },
  production: md(
    "- **Derive timeouts from data**: measure heartbeat inter-arrival times and pause durations (GC, deploys) and set the timeout well above the tail, or use phi accrual.\n- **Track false suspicions**: count suspicions later refuted and failovers that were not needed; tune if they are frequent.\n- **Separate liveness from readiness**: a node can be alive but not ready (warming caches, overloaded). Kubernetes models this with separate liveness, readiness and startup probes.\n- **Probe the real path**: a heartbeat thread that runs while the request path is deadlocked hides gray failures.\n- **Dampen flapping**: require several consecutive failures before acting, and hysteresis before re-admitting a node.",
  ),
  mistakes: [
    {
      title: 'Timeout shorter than a GC or deploy pause',
      explanation: "If a healthy node can stall for 2 s during a GC or a slow disk flush and the timeout is 1 s, it will be declared dead regularly. Each false positive triggers failover or rebalancing, adding load, which causes more pauses: a feedback loop. Measure the worst normal pause and stay above it.",
    },
    {
      title: 'Treating a suspicion as a fact',
      wrong: `if time.Since(lastHeartbeat[leader]) > timeout {
	becomeLeader() // the old leader may be alive and still writing
}`,
      right: `if time.Since(lastHeartbeat[leader]) > timeout {
	startElection() // win a majority in a higher term; fence the old leader's writes
}`,
      explanation: "A missed heartbeat means suspected, not dead. Taking over unilaterally creates two leaders (split brain). Act through a mechanism that makes a wrong suspicion safe: consensus with terms, leases with fencing tokens.",
    },
    {
      title: 'Merging gossip by adding or overwriting',
      explanation: "Gossip delivers the same information many times and out of order. Heartbeat tables must merge with max per member (idempotent and commutative). Overwriting with whatever arrived last can move a counter backwards and make a live node look dead.",
    },
  ],
  bestPractices: [
    "Treat failure detection as suspicion; make wrong suspicions safe before acting on them.",
    "Choose timeouts from measured inter-arrival times and pauses, or use an adaptive detector.",
    "Confirm suspicions from more than one vantage point (indirect probes).",
    "Use gossip for membership in large clusters; merge state idempotently.",
    "Monitor false suspicions and flapping as first-class metrics.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Why can no failure detector in an asynchronous network be both complete and perfectly accurate?",
      options: [
        'Because heartbeats are too expensive',
        'Because a very slow node is indistinguishable from a crashed one, so any finite timeout can misclassify it',
        'Because gossip is probabilistic',
        'Because clocks are not synchronized',
      ],
      answer: 1,
      explanation: "Without a bound on delays, waiting longer never proves the node is dead, and giving up after any finite time can be wrong.",
    },
    {
      kind: 'predict',
      prompt: "With the exponential model, φ = t / (mean × ln 10). The mean heartbeat interval is 1 s. Roughly what is φ after 3 s of silence (rounded to one decimal)?",
      code: `package main

import (
	"fmt"
	"math"
)

func main() {
	mean, t := 1.0, 3.0
	fmt.Printf("%.1f\\n", t/(mean*math.Ln10))
}`,
      answer: `1.3`,
      explanation: "3 / 2.3026 ≈ 1.30. A φ of about 1.3 means roughly a 5% chance the heartbeat is merely late: not yet worth acting on with a typical threshold of 8.",
    },
    {
      kind: 'mcq',
      prompt: "In SWIM, why does a node that gets no ack from member M ask k other members to ping M?",
      options: [
        'To spread the load of pinging',
        'To avoid declaring M dead because of a problem on one network path or at the prober',
        'To elect a new leader',
        'To synchronize clocks',
      ],
      answer: 1,
      explanation: "Indirect probing checks M through different paths. If any of them gets an ack, M is alive and the local link or prober was the problem.",
    },
    {
      kind: 'mcq',
      prompt: "Gossip with one random peer per round informs the whole cluster in roughly how many rounds?",
      options: ['N rounds', 'N/2 rounds', 'O(log N) rounds', 'One round'],
      answer: 2,
      explanation: "The number of informed nodes roughly doubles each round (epidemic spread), so news reaches N nodes in about log N rounds, with constant work per node per round.",
    },
  ],
  exercises: [
    {
      id: 'b4-phi-accrual',
      title: 'A phi-accrual failure detector',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement a phi-accrual detector with the exponential model used by Cassandra.",
        "- `Heartbeat(at float64)`: record a heartbeat at time `at`. Except for the first heartbeat, append the interval since the previous one to `intervals`, keeping only the most recent `Window` intervals.\n- `Phi(now float64) float64`: return 0 if fewer than one interval has been recorded. Otherwise return `(now − last) / (mean × ln 10)`, where `mean` is the average of the stored intervals and `last` the time of the last heartbeat.\n- `Suspect(now, threshold float64) bool`: report whether `Phi(now) >= threshold`.",
      ),
      starter: `package main

import "fmt"

type Detector struct {
	Window    int
	intervals []float64
	last      float64
	started   bool
}

func (d *Detector) Heartbeat(at float64) {
	d.last = at
}

func (d *Detector) Phi(now float64) float64 {
	return 0
}

func (d *Detector) Suspect(now, threshold float64) bool {
	return d.Phi(now) >= threshold
}

func main() {
	d := &Detector{Window: 4}
	for _, t := range []float64{0, 1, 2, 3, 4} {
		d.Heartbeat(t)
	}
	fmt.Printf("%.2f %v\\n", d.Phi(7), d.Suspect(20, 8))
}`,
      solution: `package main

import (
	"fmt"
	"math"
)

type Detector struct {
	Window    int
	intervals []float64
	last      float64
	started   bool
}

func (d *Detector) Heartbeat(at float64) {
	if d.started {
		d.intervals = append(d.intervals, at-d.last)
		if len(d.intervals) > d.Window {
			d.intervals = d.intervals[len(d.intervals)-d.Window:]
		}
	}
	d.started = true
	d.last = at
}

func (d *Detector) Phi(now float64) float64 {
	if len(d.intervals) == 0 {
		return 0
	}
	sum := 0.0
	for _, iv := range d.intervals {
		sum += iv
	}
	mean := sum / float64(len(d.intervals))
	return (now - d.last) / (mean * math.Ln10)
}

func (d *Detector) Suspect(now, threshold float64) bool {
	return d.Phi(now) >= threshold
}

func main() {
	d := &Detector{Window: 4}
	for _, t := range []float64{0, 1, 2, 3, 4} {
		d.Heartbeat(t)
	}
	fmt.Printf("%.2f %v\\n", d.Phi(7), d.Suspect(20, 8))
}`,
      hints: [
        "The first heartbeat has no previous one, so it records no interval; use the started flag.",
        "Trim the slice to its last Window elements after appending.",
        "math.Ln10 is the natural logarithm of 10.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"math"
	"testing"
)

func near(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func TestNoHistory(t *testing.T) {
	d := &Detector{Window: 3}
	if d.Phi(10) != 0 {
		t.Fatal("phi without history must be 0")
	}
	d.Heartbeat(5)
	if d.Phi(100) != 0 {
		t.Fatal("phi after a single heartbeat must be 0 (no interval yet)")
	}
}

func TestPhiValue(t *testing.T) {
	d := &Detector{Window: 10}
	for _, at := range []float64{0, 2, 4, 6} {
		d.Heartbeat(at)
	}
	// mean interval 2, last at 6, now 10: phi = 4 / (2 ln 10)
	if got, want := d.Phi(10), 4/(2*math.Ln10); !near(got, want) {
		t.Fatalf("phi = %v, want %v", got, want)
	}
}

func TestWindowAdapts(t *testing.T) {
	d := &Detector{Window: 2}
	for _, at := range []float64{0, 10, 20, 21, 22} { // intervals 10 10 1 1
		d.Heartbeat(at)
	}
	// only the last two intervals (1, 1) count: mean 1
	if got, want := d.Phi(23), 1/math.Ln10; !near(got, want) {
		t.Fatalf("phi = %v, want %v (window of 2 intervals)", got, want)
	}
}

func TestSuspect(t *testing.T) {
	d := &Detector{Window: 5}
	for _, at := range []float64{0, 1, 2, 3} {
		d.Heartbeat(at)
	}
	if d.Suspect(4, 1) {
		t.Fatal("1 s of silence with 1 s mean should not reach phi 1")
	}
	if !d.Suspect(3+8*math.Ln10, 8) {
		t.Fatal("silence of 8 ln 10 mean intervals should reach phi 8")
	}
}` },
      expectedOutputDescription: "All four tests pass: no history, the phi formula, the sliding window and the threshold check.",
    },
  ],
  realWorld: md(
    "- **SWIM** (Das, Gupta and Motivala, DSN 2002) introduced indirect probing and piggybacked dissemination ([paper PDF](https://www.cs.cornell.edu/projects/Quicksilver/public_pdfs/SWIM.pdf)). HashiCorp's [memberlist](https://github.com/hashicorp/memberlist) is a Go implementation used by Consul and [Serf](https://github.com/hashicorp/serf).\n- **The phi accrual failure detector** (Hayashibara, Défago, Yared and Katayama, SRDS 2004) defines φ and its use ([DOI](https://doi.org/10.1109/RELDIS.2004.1353004)).\n- **Kubernetes** node heartbeats are Lease objects renewed by each kubelet; the control plane marks nodes unhealthy when leases are not renewed ([Leases](https://kubernetes.io/docs/concepts/architecture/leases/)).\n- **Patterns of Distributed Systems** describes [Heartbeat](https://martinfowler.com/articles/patterns-of-distributed-systems/heartbeat.html) and [Gossip Dissemination](https://martinfowler.com/articles/patterns-of-distributed-systems/gossip-dissemination.html) with implementation detail.",
  ),
  goConnection: {
    lessons: ['l4-select-timeouts', 'l4-goroutines-intro', 'l3-time-basics', 'l7-k8s-probes-shutdown'],
    note: md(
      "A heartbeat sender in Go is a goroutine with a `time.Ticker`; a receiver resets a `time.Timer` on each heartbeat and treats its firing as a suspicion (`l4-select-timeouts`). Measure intervals with the monotonic clock (`l3-time-basics`). The example uses `math/rand/v2` with an explicit PCG seed for reproducible gossip. `l7-k8s-probes-shutdown` covers liveness vs readiness probes for Go services on Kubernetes.",
    ),
  },
  summary: [
    "Failure detectors output suspicion; speed of detection trades against false positives.",
    "Heartbeat timeouts must exceed normal pauses and jitter; phi accrual adapts the threshold to observed intervals.",
    "Gossip spreads membership in about log N rounds with constant per-node load and no central monitor.",
    "SWIM adds indirect probes and a suspect state so one bad link does not evict a healthy node.",
    "Act on suspicion only through mechanisms that make mistakes safe: consensus, terms, leases with fencing.",
  ],
  furtherReading: [
    { title: 'Das, Gupta, Motivala: SWIM (DSN 2002)', url: 'https://www.cs.cornell.edu/projects/Quicksilver/public_pdfs/SWIM.pdf', kind: 'spec' },
    { title: 'Hayashibara et al.: The φ Accrual Failure Detector (SRDS 2004)', url: 'https://doi.org/10.1109/RELDIS.2004.1353004', kind: 'spec' },
    { title: 'hashicorp/memberlist (Go SWIM implementation)', url: 'https://github.com/hashicorp/memberlist', kind: 'repo' },
    { title: 'Patterns of Distributed Systems: Heartbeat', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/heartbeat.html', kind: 'blog' },
    { title: 'Patterns of Distributed Systems: Gossip Dissemination', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/gossip-dissemination.html', kind: 'blog' },
  ],
  thinking: {
    model: 'A failure detector never knows a node is dead; it only grows more suspicious the longer it hears nothing. Tune how fast you become suspicious against how often you are wrong, and make sure acting on a wrong suspicion is safe.',
    questions: [
      'How quickly must we notice a dead node, and what does a false alarm cost?',
      'What normal pauses (GC, deploys, network jitter) must the timeout tolerate?',
      'Is the silence the node\'s fault or a bad link between two nodes?',
      'How does membership news reach every node, and how fast?',
      'What happens to the suspected node: is it fenced, or might it keep acting?',
    ],
    approach: [
      'Measure real heartbeat inter-arrival times, including during deploys and GC.',
      'Set the timeout above the observed tail, or use phi accrual so the threshold adapts to the distribution.',
      'Confirm suspicion through other nodes (indirect probes, a suspect state) before declaring death.',
      'Spread membership with gossip, merging versioned entries by the highest version.',
      'Connect suspicion to safe actions only: elections with terms, leases with fencing.',
    ],
    rulesOfThumb: [
      'Faster detection always means more false positives; there is no free setting.',
      'A timeout shorter than a GC pause turns one slow node into a cluster-wide incident.',
      'Gossip reaches all nodes in about log N rounds; doubling the cluster adds at most about one round.',
      'A node that is wrongly declared dead must find out and stop acting, or rejoin with a new identity.',
    ],
    misconceptions: [
      { myth: 'A good enough detector can tell crashed from slow.', reality: 'In an asynchronous network no detector can; it can only make mistakes rarer and their effects safe.' },
    ],
    models: ['what-if-it-fails', 'tails-not-averages', 'clocks-lie'],
  },
}
