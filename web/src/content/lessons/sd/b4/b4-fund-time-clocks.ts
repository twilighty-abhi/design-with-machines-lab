import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-fund-time-clocks',
  moduleId: 'b4-m1-fundamentals',
  title: 'Time, clocks and ordering',
  minutes: 18,
  objectives: [
    'Explain why wall clocks on different machines cannot order events, and what NTP does and does not fix',
    'Use monotonic clocks for durations and wall clocks only for display and coarse expiry',
    'Define happens-before and implement Lamport clocks and vector clocks',
    'Use a vector clock comparison to tell causally ordered events from concurrent ones',
    'Describe hybrid logical clocks and Spanner\'s TrueTime and what each guarantees',
  ],
  skills: ['distributed', 'cs-foundations'],
  glossary: ['sd-clock-skew', 'sd-lamport-clock', 'sd-vector-clock', 'sd-last-writer-wins', 'sd-causal-consistency', 'sd-lease', 'sd-happens-before', 'sd-hybrid-logical-clock'],
  intro: md(
    "On one machine, \"what happened first?\" has an easy answer: the CPU executed one instruction before another. Across machines it does not. Each server has its own quartz oscillator that drifts, synchronization over a network is only as good as the network's delay, and clocks can jump forwards or backwards when they are corrected.",
    "Yet distributed systems constantly need order: which write is newer, whether a lease has expired, whether this reply answers that request. This lesson separates three ideas: **physical time** (what the wall clock says, useful but untrustworthy for ordering), **logical time** (counters that capture cause and effect without any clock), and **hybrid** approaches that combine both.",
  ),
  analogy: md(
    "Letters between friends in different time zones, with no postmarks. You cannot tell from the dates each writer scribbled which letter was really written first: their watches disagree. But if Bea's letter says \"thanks for your letter about the move\", you know Ana's letter came before it. That \"I had read yours\" relation is **happens-before**, and logical clocks are a way of writing it into every letter.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'cap', nodes: 3 } },
    caption: md(
      "Switch to **AP** mode, partition one replica, and write on both sides. Then turn on **clock skew** for one replica: last-writer-wins uses each replica's local clock, so a replica whose clock runs behind can lose a write that really happened later. Heal and watch which acknowledged writes are discarded. **Simulation**; the clock model is a per-node offset.",
    ),
  },
  internals: md(
    "### Physical clocks",
    "- **Drift**: quartz oscillators run fast or slow by tens of parts per million depending on the hardware and temperature: 10 ppm is under a second per day. Without correction, clocks wander apart.\n- **NTP** (RFC 5905) estimates the offset to a reference server from round-trip timestamps, assuming the delay is symmetric. Asymmetric or congested paths produce errors that NTP cannot see. Typical accuracy is milliseconds on a LAN and worse over the internet; a misconfigured or unreachable time source can leave a node off by seconds or more.\n- **Steps and slews**: a large error may be corrected by **stepping** the clock, which can make wall-clock time jump **backwards**. Leap seconds are handled by stepping or by **smearing** the extra second over hours, and different providers smear differently.\n- **Monotonic clocks** count elapsed time since some arbitrary point, never go backwards, and are meaningless across machines (and across reboots). Use them for durations and timeouts.",
    "In Go, `time.Now()` returns a value carrying **both** a wall-clock reading and a monotonic reading. `time.Since`, `t.Sub(u)` and comparisons use the monotonic reading when both values have one, so measuring a duration is safe even if NTP steps the wall clock in between. The monotonic part is stripped when you serialize a `time.Time` or call `t.Round(0)`; a timestamp sent to another machine is wall-clock only.",
    "### Happens-before (Lamport, 1978)",
    "Event a **happens before** b (a → b) if: a and b are on the same process and a comes first; or a is the sending of a message and b its receipt; or there is a chain of such steps (transitivity). If neither a → b nor b → a, they are **concurrent** (a ∥ b): no information could have flowed between them, so neither could have influenced the other.",
    "### Lamport clocks",
    "Each process keeps a counter L. Before each local event or send, L = L + 1; a message carries L; on receipt, L = max(L, msg) + 1. Guarantee: **if a → b then L(a) < L(b)**. The converse does not hold: L(a) < L(b) may also mean the events are concurrent. Lamport timestamps plus a process id as tie-breaker give a **total order consistent with causality**, which is enough for mutual exclusion, LWW tie-breaking and many replication protocols.",
    "### Vector clocks",
    "With n processes, each keeps a vector V of n counters. Before a local event or send, V[i]++; a message carries V; on receipt, V = elementwise max(V, msg), then V[i]++. Compare two vectors: a ≤ b if every entry of a ≤ the matching entry of b. Then **a → b iff V(a) ≤ V(b) and V(a) ≠ V(b)**, and if neither is ≤ the other, the events are **concurrent**. Vector clocks (Fidge and Mattern, 1988) detect concurrency exactly, at the cost of one entry per participant. Dynamo-style stores use the closely related **version vectors** (one entry per replica, attached to data rather than events) to detect conflicting writes.",
    fence(`P1:  a(1,0,0) ---send--->                          d(2,1,0)
P2:                 b(1,1,0) --send--> ... receive at P1 makes d
P3:  c(0,0,1)
a → b → d      (each vector is ≤ the next)
c ∥ a, c ∥ b   (neither vector ≤ the other)`, 'text'),
    "### Hybrid logical clocks and TrueTime",
    "- **Hybrid logical clocks** (Kulkarni et al., 2014) keep a timestamp (l, c): l tracks the largest physical time seen, c is a counter that breaks ties. HLC timestamps respect happens-before like Lamport clocks, stay within the clock-skew bound of real time, and fit in 64 bits. CockroachDB orders transactions with HLC plus a configured maximum clock offset.\n- **TrueTime** (Google Spanner, 2012) exposes uncertainty: `TT.now()` returns an interval [earliest, latest] guaranteed to contain real time, kept small by GPS and atomic clocks in each datacenter. Spanner's **commit wait** delays acknowledging a commit until its timestamp is certainly in the past, which gives externally consistent (linearizable) transactions. The guarantee rests on the bound being correct.",
  ),
  deepDive: md(
    "### Why not just synchronize better?",
    "Better synchronization shrinks the error but never removes it, and correctness arguments need a **bound**, not a typical value. Systems that rely on physical time for correctness (leases, Spanner's commit wait, CockroachDB's max offset) state the bound explicitly and take action when it is exceeded: CockroachDB nodes shut themselves down if their clock offset from too many peers exceeds the configured limit. Systems that cannot state a bound should use logical time.",
    "### Vector clock size",
    "A vector clock has one entry per participant, so it grows with the number of clients or nodes. Practical systems bound it: version vectors per replica (not per client), dotted version vectors (Riak), pruning old entries, or giving up on exact concurrency detection and using HLC/LWW for data where occasional lost updates are acceptable.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Where clocks show up in a typical system',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Client', x: 80, y: 300 },
            { id: 'api', kind: 'go-service', label: 'API (Go)', x: 300, y: 300, replicas: 3, config: { durations: 'monotonic (time.Since)' } },
            { id: 'db', kind: 'postgres', label: 'Database', x: 560, y: 180, config: { ordering: 'transaction ids / LSN, not wall clock' } },
            { id: 'kv', kind: 'redis', label: 'Lease store', x: 560, y: 420, config: { ttl: 'server-side clock' } },
            { id: 'log', kind: 'kafka', label: 'Event log', x: 800, y: 300, config: { ordering: 'offset within a partition' } },
            { id: 'ntp', kind: 'external-api', label: 'Time source (NTP)', x: 300, y: 80 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'api', protocol: 'https' },
            { id: 'e2', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'e3', from: 'api', to: 'kv', protocol: 'redis' },
            { id: 'e4', from: 'api', to: 'log', protocol: 'kafka', async: true },
            { id: 'e5', from: 'api', to: 'ntp', protocol: 'udp', label: 'clock sync' },
          ],
          flows: [
            {
              id: 'f1', name: 'Order an update without trusting wall clocks',
              steps: [
                { edge: 'e1', note: 'The client sends the version it last read (a logical clock), not a timestamp.' },
                { edge: 'e2', note: 'UPDATE ... WHERE version = $read: the database is the single authority for order.' },
                { edge: 'e2', reverse: true },
                { edge: 'e4', note: 'The event goes to a partition; its offset orders it relative to other events for the same key.' },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Order comes from a single authority (the database's versions, a log's offsets) or from logical clocks, never from comparing `time.Now()` across API replicas. Wall-clock time is still useful for display, logs and coarse TTLs.",
    ),
  },
  tradeoffs: md(
    "- **Wall-clock timestamps**: free, human-readable, roughly right. Wrong for ordering whenever skew exceeds the gap between events. Fine for logs, display, coarse TTLs and analytics.\n- **A single sequencer** (database sequence, log offset, leader-assigned version): exact total order and simple, but every ordered operation goes through one place.\n- **Lamport clocks**: tiny (one integer), total order consistent with causality, but cannot tell you whether two events were concurrent.\n- **Vector / version vectors**: detect concurrency exactly, so conflicts can be surfaced instead of silently resolved; size grows with participants.\n- **HLC**: Lamport guarantees plus closeness to real time in 64 bits; still needs a skew bound for real-time claims.\n- **TrueTime-style bounded uncertainty**: real-time ordering (external consistency), at the price of special time infrastructure and a commit wait proportional to the uncertainty.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type VC []int

// leq reports whether every entry of a is <= the matching entry of b.
func leq(a, b VC) bool {
	for i := range a {
		if a[i] > b[i] {
			return false
		}
	}
	return true
}

func relation(a, b VC) string {
	switch {
	case leq(a, b) && !leq(b, a):
		return "happens before"
	case leq(b, a) && !leq(a, b):
		return "happens after"
	case leq(a, b):
		return "is the same event as"
	default:
		return "is concurrent with"
	}
}

type Proc struct {
	id      int
	lamport int
	vc      VC
}

func (p *Proc) event(name string) (int, VC) {
	p.lamport++
	p.vc[p.id]++
	v := append(VC(nil), p.vc...)
	fmt.Printf("P%d %-10s L=%d V=%v\\n", p.id+1, name, p.lamport, v)
	return p.lamport, v
}

func (p *Proc) recv(name string, l int, v VC) (int, VC) {
	p.lamport = max(p.lamport, l)
	for i := range p.vc {
		p.vc[i] = max(p.vc[i], v[i])
	}
	return p.event(name)
}

func main() {
	p1 := &Proc{id: 0, vc: make(VC, 3)}
	p2 := &Proc{id: 1, vc: make(VC, 3)}
	p3 := &Proc{id: 2, vc: make(VC, 3)}

	la, a := p1.event("a: send")
	_, c := p3.event("c: local")
	_, c2 := p3.event("c2: local")
	lb, b := p2.recv("b: recv a", la, a)
	ld, d := p1.recv("d: recv b", lb, b)

	fmt.Println("a", relation(a, d), "d")
	fmt.Println("c", relation(c, b), "b")
	fmt.Printf("c2 has L=2 < d's L=%d, but c2 %s d\\n", ld, relation(c2, d))
}`,
    expectedOutput: `P1 a: send    L=1 V=[1 0 0]
P3 c: local   L=1 V=[0 0 1]
P3 c2: local  L=2 V=[0 0 2]
P2 b: recv a  L=2 V=[1 1 0]
P1 d: recv b  L=3 V=[2 1 0]
a happens before d
c is concurrent with b
c2 has L=2 < d's L=3, but c2 is concurrent with d`,
  },
  walkthrough: [
    { lines: [5, 15], text: "A vector clock is a slice with one counter per process. `leq` is the partial order: a ≤ b when no entry of a is larger." },
    { lines: [17, 28], text: "`relation` turns the partial order into an answer. Strictly ≤ one way means happens-before; ≤ both ways means equal; neither means concurrent." },
    { lines: [30, 34], text: "Each process keeps both a Lamport counter and a vector clock, so the two can be compared side by side." },
    { lines: [36, 42], text: "Every local event or send increments the Lamport counter and the process's own vector entry. A copy of the vector is returned so later events do not alias it." },
    { lines: [44, 50], text: "On receive: Lamport takes the max with the message's counter; the vector takes the elementwise max; then the receive itself is an event, so both increment." },
    { lines: [57, 61], text: "P1 sends a to P2; P3 does two unrelated local events; P2 receives a (b); P1 receives b (d)." },
    { lines: [63, 65], text: "a → d is detected. c and b are concurrent. The last line shows why Lamport clocks are not enough: L(c2) = 2 < L(d) = 3, yet c2 did not happen before d. A smaller Lamport value is consistent with both happens-before and concurrency (only *equal* values on different processes rule out causality). Only the vectors tell the two cases apart." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'cap', nodes: 3 } },
    instructions: md(
      "Make last-writer-wins pick the wrong winner. **Simulation**: each node's clock is its simulated time plus a configurable offset.",
      "1. Set mode **AP**, resolution **last-writer-wins**, and turn on **clock skew** so the isolated replica's clock runs **behind** the others.\n2. **Partition** that replica (and its client) away and play. **Expect:** both sides accept writes; the isolated side's writes carry smaller timestamps even when they happen later.\n3. **Heal.** **Expect:** anti-entropy converges every replica to the write with the largest timestamp, and the log lists acknowledged writes that were discarded. Were the discarded writes really the older ones?\n4. Switch resolution to **keep siblings** and repeat. **Expect:** the concurrent writes are kept and shown as a conflict instead of being dropped. This is what version vectors buy you.",
    ),
  },
  production: md(
    "- **Run time sync everywhere** (chrony or the cloud provider's time service) and **monitor clock offset** as a metric with an alert. A node with a broken clock should be taken out of service, not trusted.\n- **Never compare `time.Now()` from different machines** to decide which write wins, whether a lock is still held, or how events are ordered. Use database versions, log offsets, Lamport/HLC timestamps or fencing tokens.\n- **Measure durations with the monotonic clock**: in Go, keep the `time.Time` from `time.Now()` in memory and use `time.Since`; do not round-trip it through a string or database first.\n- **Leases need a margin**: if a lease is valid for 10 s by the server's clock, the client should stop using it well before 10 s by its own monotonic clock, because the two clocks drift and messages take time (`b4-coord-distributed-locks`).\n- **Store timestamps in UTC** and treat them as approximate in cross-service logs; use trace ids and causal links (spans) to establish order when debugging.",
  ),
  mistakes: [
    {
      title: 'Using wall-clock time to measure a timeout',
      wrong: `start := time.Now().Unix() // seconds, wall clock only
for time.Now().Unix()-start < 5 {
	// poll...
}`,
      right: `deadline := time.Now().Add(5 * time.Second) // carries a monotonic reading
for time.Now().Before(deadline) {
	// poll...
}
// or better: ctx, cancel := context.WithTimeout(ctx, 5*time.Second)`,
      explanation: "`Unix()` drops the monotonic reading. If NTP steps the clock back by a minute during the loop, it polls for a minute; stepped forward, it stops early. Comparing `time.Time` values that both carry monotonic readings is immune to steps.",
    },
    {
      title: 'Assuming a larger Lamport timestamp means "caused by"',
      explanation: "Lamport clocks guarantee only one direction: a → b implies L(a) < L(b). Two concurrent events can have any Lamport values. If you need to know whether two updates conflict (neither saw the other), use vector or version vectors.",
    },
    {
      title: 'Forgetting to merge before incrementing on receive',
      wrong: `func (p *Proc) Recv(msg VC) {
	p.vc[p.id]++
	// forgot: take the elementwise max with msg
}`,
      right: `func (p *Proc) Recv(msg VC) {
	for i := range p.vc {
		p.vc[i] = max(p.vc[i], msg[i])
	}
	p.vc[p.id]++
}`,
      explanation: "Without the merge, the receiver's clock does not reflect what it has learned, so later events on it appear concurrent with events they actually depend on.",
    },
  ],
  bestPractices: [
    "Use the monotonic clock for durations and timeouts; wall clocks for display and logs.",
    "Order events with a single authority or a logical clock, not with cross-machine timestamps.",
    "Use vector or version vectors when you must detect concurrent updates rather than silently pick a winner.",
    "If correctness depends on physical time, state the clock-error bound and monitor it.",
    "Tie-break Lamport timestamps with a node id so every node derives the same total order.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Events a and b have Lamport timestamps L(a) = 3 and L(b) = 7. What can you conclude?",
      options: ['a happened before b', 'b did not happen before a', 'a and b are concurrent', 'a and b are on the same process'],
      answer: 1,
      explanation: "If b → a then L(b) < L(a), which is false; so b did not happen before a. But a → b and a ∥ b are both still possible.",
    },
    {
      kind: 'mcq',
      prompt: "Vector clocks V(x) = [2, 1, 0] and V(y) = [1, 2, 0]. How are x and y related?",
      options: ['x happens before y', 'y happens before x', 'x and y are concurrent', 'They are the same event'],
      answer: 2,
      explanation: "x has a larger first entry, y a larger second entry; neither vector is ≤ the other, so neither event could have seen the other.",
    },
    {
      kind: 'predict',
      prompt: "A process with Lamport clock 4 receives a message stamped 9, then sends a message. What timestamps do the receive and the send get?",
      code: `package main

import "fmt"

func main() {
	l := 4
	l = max(l, 9) + 1 // receive
	fmt.Println("recv", l)
	l++ // send
	fmt.Println("send", l)
}`,
      answer: `recv 10
send 11`,
      explanation: "On receive, take the max of the local clock and the message's, then increment: max(4, 9) + 1 = 10. The send is another event: 11.",
    },
    {
      kind: 'mcq',
      prompt: "Why does Spanner wait before acknowledging a commit (commit wait)?",
      options: [
        'To batch commits for throughput',
        'To let replicas copy the data before the client reads it',
        'So that the commit timestamp is guaranteed to be in the past at every node before anyone can observe the commit, given the TrueTime uncertainty bound',
        'Because Paxos needs an extra round trip',
      ],
      answer: 2,
      explanation: "TrueTime gives an interval containing real time. Waiting until `TT.now().earliest` exceeds the commit timestamp ensures any transaction that starts after the acknowledgement gets a larger timestamp: external consistency.",
    },
  ],
  exercises: [
    {
      id: 'b4-clocks-lamport',
      title: 'A Lamport clock',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement the three Lamport clock operations on `Clock`:",
        "- `Tick() int`: a local event; increment and return the new time.\n- `Send() int`: a send is an event; increment and return the timestamp to put on the message.\n- `Recv(ts int) int`: set the clock to max(local, ts) + 1 and return it.",
      ),
      starter: `package main

import "fmt"

type Clock struct{ t int }

func (c *Clock) Tick() int { return c.t }

func (c *Clock) Send() int { return c.t }

func (c *Clock) Recv(ts int) int { return c.t }

func main() {
	var a, b Clock
	a.Tick()
	m := a.Send()
	fmt.Println(m, b.Recv(m), b.Tick())
}`,
      solution: `package main

import "fmt"

type Clock struct{ t int }

func (c *Clock) Tick() int {
	c.t++
	return c.t
}

func (c *Clock) Send() int { return c.Tick() }

func (c *Clock) Recv(ts int) int {
	c.t = max(c.t, ts) + 1
	return c.t
}

func main() {
	var a, b Clock
	a.Tick()
	m := a.Send()
	fmt.Println(m, b.Recv(m), b.Tick())
}`,
      hints: [
        "Send is just a Tick whose value goes on the message.",
        "Recv: take the larger of the two clocks first, then add one.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestLamport(t *testing.T) {
	var a, b, c Clock
	if got := a.Tick(); got != 1 {
		t.Fatalf("first Tick = %d, want 1", got)
	}
	m := a.Send()
	if m != 2 {
		t.Fatalf("Send = %d, want 2", m)
	}
	if got := b.Recv(m); got != 3 {
		t.Fatalf("Recv(2) on fresh clock = %d, want 3", got)
	}
	for i := 0; i < 10; i++ {
		c.Tick()
	}
	if got := c.Recv(m); got != 11 {
		t.Fatalf("Recv(2) on clock at 10 = %d, want 11 (local clock is larger)", got)
	}
	// causality: anything after a receive is larger than the send
	if b.Tick() <= m {
		t.Fatal("event after receive must have a larger timestamp than the send")
	}
}` },
      expectedOutputDescription: "`TestLamport` passes: ticks, sends and receives (including when the local clock is ahead).",
    },
    {
      id: 'b4-clocks-vector-compare',
      title: 'Compare vector clocks',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Compare(a, b VC) Order` for vector clocks represented as maps from node id to counter (a missing entry means 0). Return `Before` if a happens before b, `After` if b happens before a, `Equal` if they are identical, and `Concurrent` otherwise.",
        "Careful: the two maps may have different keys.",
      ),
      starter: `package main

import "fmt"

type VC map[string]int

type Order int

const (
	Equal Order = iota
	Before
	After
	Concurrent
)

func (o Order) String() string { return [...]string{"equal", "before", "after", "concurrent"}[o] }

// Compare reports how the events stamped a and b are causally related.
func Compare(a, b VC) Order {
	// TODO
	return Equal
}

func main() {
	fmt.Println(Compare(VC{"n1": 1}, VC{"n1": 2}))
	fmt.Println(Compare(VC{"n1": 2}, VC{"n2": 1}))
}`,
      solution: `package main

import "fmt"

type VC map[string]int

type Order int

const (
	Equal Order = iota
	Before
	After
	Concurrent
)

func (o Order) String() string { return [...]string{"equal", "before", "after", "concurrent"}[o] }

// Compare reports how the events stamped a and b are causally related.
func Compare(a, b VC) Order {
	aLess, bLess := false, false // some entry of a < b / some entry of b < a
	keys := map[string]bool{}
	for k := range a {
		keys[k] = true
	}
	for k := range b {
		keys[k] = true
	}
	for k := range keys {
		switch {
		case a[k] < b[k]:
			aLess = true
		case a[k] > b[k]:
			bLess = true
		}
	}
	switch {
	case aLess && bLess:
		return Concurrent
	case aLess:
		return Before
	case bLess:
		return After
	default:
		return Equal
	}
}

func main() {
	fmt.Println(Compare(VC{"n1": 1}, VC{"n1": 2}))
	fmt.Println(Compare(VC{"n1": 2}, VC{"n2": 1}))
}`,
      hints: [
        "Walk the union of both key sets; a missing key reads as 0 from a Go map.",
        "Track two flags: whether some entry of a is smaller, and whether some entry of b is smaller.",
        "Both flags set means concurrent; neither means equal.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestCompare(t *testing.T) {
	cases := []struct {
		a, b VC
		want Order
	}{
		{VC{}, VC{}, Equal},
		{VC{"n1": 1, "n2": 0}, VC{"n1": 1}, Equal},
		{VC{"n1": 1}, VC{"n1": 2}, Before},
		{VC{"n1": 1}, VC{"n1": 1, "n2": 1}, Before},
		{VC{"n1": 3, "n2": 1}, VC{"n1": 2, "n2": 1}, After},
		{VC{"n1": 2}, VC{"n2": 1}, Concurrent},
		{VC{"n1": 2, "n2": 1}, VC{"n1": 1, "n2": 2}, Concurrent},
		{VC{"n3": 1}, VC{}, After},
	}
	for _, c := range cases {
		if got := Compare(c.a, c.b); got != c.want {
			t.Errorf("Compare(%v, %v) = %v, want %v", c.a, c.b, got, c.want)
		}
	}
}` },
      expectedOutputDescription: "`TestCompare` passes, including vectors with different key sets.",
    },
  ],
  realWorld: md(
    "- **Lamport's 1978 paper** *Time, Clocks, and the Ordering of Events in a Distributed System* defines happens-before and logical clocks ([PDF](https://lamport.azurewebsites.net/pubs/time-clocks.pdf)).\n- **Spanner** uses TrueTime and commit wait for externally consistent transactions ([Spanner, OSDI 2012](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf)).\n- **CockroachDB** explains how it gets consistency without atomic clocks using hybrid logical clocks and a maximum clock offset ([Living without atomic clocks](https://www.cockroachlabs.com/blog/living-without-atomic-clocks/)).\n- **Amazon EC2** documents its time synchronization service and how instances should use it ([Set the time for your EC2 instance](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/set-time.html)).",
  ),
  goConnection: {
    lessons: ['l3-time-basics', 'l4-timeouts', 'l6-memory-model-happens-before', 'l2-maps'],
    note: md(
      "Go's `time` package documents the wall/monotonic split precisely (`l3-time-basics`, and the [Monotonic Clocks section of package time](https://pkg.go.dev/time)). Deadlines in `context` use it, which is why `l4-timeouts` code is safe across NTP steps.",
      "The Go memory model is itself defined by a **happens-before** relation between goroutines (`l6-memory-model-happens-before`): a channel send happens before the matching receive completes, exactly like a message in Lamport's model. Vector clocks are a natural fit for Go maps (`l2-maps`), as in the exercise.",
    ),
  },
  summary: [
    "Physical clocks drift and are corrected by steps and slews; they cannot order events across machines.",
    "Monotonic clocks measure durations on one machine; Go's time.Now carries one automatically.",
    "Happens-before captures causality; Lamport clocks respect it in one direction only.",
    "Vector clocks detect concurrency exactly, at the cost of one entry per participant.",
    "HLC and TrueTime combine logical and physical time; any real-time guarantee depends on a stated clock-error bound.",
  ],
  furtherReading: [
    { title: 'Lamport: Time, Clocks, and the Ordering of Events in a Distributed System (1978)', url: 'https://lamport.azurewebsites.net/pubs/time-clocks.pdf', kind: 'spec' },
    { title: 'Kulkarni et al.: Logical Physical Clocks (hybrid logical clocks, 2014)', url: 'https://cse.buffalo.edu/tech-reports/2014-04.pdf', kind: 'spec' },
    { title: 'Spanner: Google\'s Globally-Distributed Database (OSDI 2012)', url: 'https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf', kind: 'spec' },
    { title: 'RFC 5905: Network Time Protocol Version 4', url: 'https://www.rfc-editor.org/rfc/rfc5905', kind: 'spec' },
    { title: 'Patterns of Distributed Systems: Lamport Clock', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/lamport-clock.html', kind: 'blog' },
    { title: 'Patterns of Distributed Systems: Hybrid Clock', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/hybrid-clock.html', kind: 'blog' },
  ],
  thinking: {
    model: 'Every machine has its own watch, and no two agree; a watch can even jump backwards. Use watches to measure durations on one machine and to show times to humans, and use counters that travel with messages (logical clocks) to say what happened before what.',
    questions: [
      'Am I measuring a duration (use a monotonic clock) or labelling a moment (wall clock)?',
      'Am I ordering events from different machines by their timestamps? Why is that safe?',
      'Do I need "A could have caused B", or just some total order everyone agrees on?',
      'Do I need to detect concurrent updates, and how many participants would a vector clock need?',
      'If I rely on real time, what clock error bound am I assuming, and who guarantees it?',
    ],
    approach: [
      'Separate the uses: durations and timeouts use the monotonic clock (Go\'s `time.Since` does this), display uses wall time.',
      'For ordering across machines, attach a logical clock to every message: a Lamport clock for a causal total order, a vector clock to detect concurrency.',
      'On receive, merge the incoming clock before incrementing.',
      'If you need timestamps close to real time with causal order, use hybrid logical clocks, and state the error bound.',
    ],
    rulesOfThumb: [
      'Never compare wall-clock timestamps from two machines to decide which write wins unless you accept losing some writes.',
      'In Go, keep the monotonic reading: compare `time.Time` values from `time.Now` with `Sub` or `Before`, not after round-tripping through a string or database.',
      'A larger Lamport timestamp does not mean "caused by"; only a smaller one rules causality out.',
      'Vector clocks grow with participants; they suit a few replicas, not millions of clients.',
    ],
    misconceptions: [
      { myth: 'NTP keeps server clocks in sync, so timestamps can order events.', reality: 'NTP narrows the error to milliseconds or worse and can step the clock; events closer together than that error cannot be ordered by wall time.' },
    ],
    models: ['clocks-lie', 'run-it-in-your-head'],
  },
}
