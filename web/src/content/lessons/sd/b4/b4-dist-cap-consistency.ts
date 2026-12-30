import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-dist-cap-consistency',
  moduleId: 'b4-m2-consistency',
  title: 'CAP, PACELC and consistency models',
  minutes: 40,
  objectives: [
    'State the CAP theorem precisely (Gilbert and Lynch) and explain why the choice only arises during a partition',
    'Use PACELC to describe the latency vs consistency trade-off when there is no partition',
    'Order the common consistency models: linearizable, sequential, causal, session guarantees, eventual',
    'Choose consistency per operation rather than per system, with concrete examples',
    'Simulate CP and AP behaviour under a partition in Go and implement a convergent last-writer-wins merge',
  ],
  skills: ['distributed', 'system-design'],
  glossary: ['sd-cap-theorem', 'sd-pacelc', 'sd-linearizability', 'sd-eventual-consistency', 'sd-causal-consistency', 'sd-read-your-writes', 'sd-monotonic-reads', 'sd-last-writer-wins', 'sd-network-partition', 'sd-lamport-clock', 'sd-clock-skew'],
  intro: md(
    "As soon as data lives on more than one machine, the machines can disagree. A network link fails, a node is slow, a message is lost: replicas stop hearing from each other, and each must decide what to do when a client asks it to read or write.",
    "The **CAP theorem** says that when replicas cannot communicate (a **partition**), a system cannot both answer every request (**availability**) and make every answer look like it came from a single up-to-date copy (**consistency**, meaning linearizability). It must give up one of the two *for as long as the partition lasts*.",
    "That is a narrow statement, and it is often stretched into slogans like \"pick two of three\". This lesson states it precisely, adds **PACELC** for the much more common case where nothing is broken but consistency still costs latency, and maps out the **consistency models** in between \"always perfectly up to date\" and \"eventually, maybe\".",
  ),
  analogy: md(
    "Two bank branches share one account ledger by phone. The phone line goes dead. A customer at branch C asks to withdraw. Branch C can **refuse** until the line is back (consistent, not available) or **pay out** and reconcile later (available, possibly inconsistent: the customer may also be withdrawing at branch A). There is no third option that is both always open and never double-pays.",
    "Even with the phone line working, calling the other branch before every withdrawal makes every customer wait (PACELC's latency vs consistency). Many banks pay small amounts immediately and only phone for large ones: consistency chosen per operation.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'cap', nodes: 3 } },
    caption: md(
      "Partition one node away from the other two, then write and read on both sides. In **CP** mode the minority side refuses requests; in **AP** mode it answers and the sides diverge until the partition heals and they reconcile. This is a **simulation** with a configurable network: messages can be delayed or dropped; it is not a real cluster.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'eventual-consistency', nodes: 3 } },
      caption: md(
        "Writes are accepted by any replica and propagated asynchronously. Read from different replicas right after a write and watch values converge as propagation completes. Add delay to one link and see stale reads last longer. Simulation.",
      ),
    },
    {
      spec: { kind: 'dist', props: { experiment: 'strong-consistency', nodes: 3 } },
      caption: md(
        "The same cluster with every write acknowledged only after a majority stores it, and reads served through the majority. Note the extra round trips per operation (the *else latency* in PACELC) and what happens to a node cut off from the majority. Simulation.",
      ),
    },
  ],
  internals: md(
    "### CAP, precisely (theory)",
    "Brewer stated CAP as a conjecture in 2000; Gilbert and Lynch proved it in 2002. Their definitions:",
    "- **Consistency** = *atomic* (linearizable) read/write register: every operation appears to take effect at a single instant between its request and its response, as if there were one copy.\n- **Availability** = every request received by a non-failing node eventually gets a (non-error) response.\n- **Partition tolerance** = the network may lose arbitrarily many messages between nodes.",
    "**Theorem:** in an asynchronous network that can lose messages, no algorithm implements a read/write register that is both available and atomic. The proof is short: cut the network between two nodes, write on one side, read on the other; the reader either waits (not available) or answers without having heard of the write (not atomic).",
    "What CAP does **not** say:\n- It does not say you \"choose two\". Partitions are not optional in a real network, so the real choice is *what to do during one*: refuse some requests (CP) or answer possibly stale/divergent (AP).\n- It says nothing about normal operation, latency, or most real consistency models (it is about linearizability only).\n- \"CA\" only describes a system that never partitions, such as a single node.\n- A \"CP\" system is not unavailable all the time; it is unavailable *to the minority side* of a partition. An \"AP\" system is not inconsistent all the time; it *may* be during one.",
    "### PACELC (Abadi, 2012)",
    "**If there is a Partition**, trade **A**vailability vs **C**onsistency; **Else**, trade **L**atency vs **C**onsistency. The *else* half matters daily: a linearizable write must reach a quorum (often across zones or regions) before it is acknowledged; a weaker one can be acknowledged locally. Dynamo-style stores defaulting to fast, eventually consistent operations are PA/EL; systems that always coordinate are PC/EC.",
    "### Consistency models (strongest to weakest, simplified)",
    "- **Linearizable**: behaves like one copy, respecting real time. If write W finished before read R started, R sees W (or later).\n- **Sequential**: one total order that respects each client's own order, but not real time across clients.\n- **Causal**: operations that are causally related (I read your post, then reply) are seen in that order by everyone; concurrent ones may be seen in different orders.\n- **Session guarantees** (per client): **read-your-writes**, **monotonic reads** (never see time go backwards), monotonic writes, writes-follow-reads.\n- **Eventual**: if writes stop, replicas eventually converge. No promise about what you read meanwhile.",
    "Jepsen's consistency pages (see further reading) map the full hierarchy and note availability for each model: linearizability and sequential consistency cannot be totally or sticky available during a partition, while causal consistency is *sticky available* (clients that keep talking to the same replica can keep going).",
    "### Simplifications in the Go example",
    "Three replicas, one register, a partition modelled as \"which side are you on\", and a majority rule for CP. CP reads on the majority side return the local value without a quorum read, which is not truly linearizable in general (a real system reads through a quorum or a leader with a lease). Timestamps are Lamport-style counters, not wall clocks.",
  ),
  deepDive: md(
    "### Last-writer-wins and clocks",
    "AP systems must merge divergent replicas. **Last-writer-wins** (LWW) keeps the write with the highest timestamp and silently drops the others. With **wall-clock** timestamps, a node whose clock runs behind loses writes that really happened later (see the quiz). **Lamport clocks** fix ordering for causally related events but still pick an arbitrary winner for concurrent ones. If dropped writes are unacceptable, keep all concurrent versions (version vectors, *siblings*) and merge them in the application, or use **CRDTs**, data types whose merges are commutative, associative and idempotent so replicas converge without losing updates (counters, sets).",
    "### Linearizability in one picture",
    fence(`client 1:  |--- write x=1 ---|
client 2:                        |-- read x --|   must return 1 (write finished before read began)
client 3:           |------- read x -------|      may return 0 or 1 (overlaps the write)`, 'text'),
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Two regions: choosing consistency per operation',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Users (EU + US)', x: 80, y: 300 },
            { id: 'dns', kind: 'dns', label: 'Geo DNS', x: 80, y: 110 },
            { id: 'lbEu', kind: 'load-balancer', label: 'LB eu', x: 280, y: 180, replicas: 2 },
            { id: 'lbUs', kind: 'load-balancer', label: 'LB us', x: 280, y: 430, replicas: 2 },
            { id: 'apiEu', kind: 'go-service', label: 'API eu (Go)', x: 480, y: 180, replicas: 3 },
            { id: 'apiUs', kind: 'go-service', label: 'API us (Go)', x: 480, y: 430, replicas: 3 },
            { id: 'ledger', kind: 'postgres', label: 'Ledger (single primary, eu)', x: 760, y: 180, replicas: 3, config: { consistency: 'linearizable writes (CP)', standby: 'sync in-region, async to us' } },
            { id: 'cart', kind: 'redis', label: 'Carts / sessions (per region)', x: 760, y: 430, replicas: 2, config: { consistency: 'eventual across regions (AP)' } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 480, y: 560 },
          ],
          edges: [
            { id: 'e0', from: 'client', to: 'dns', protocol: 'udp' },
            { id: 'e1', from: 'client', to: 'lbEu', protocol: 'https' },
            { id: 'e2', from: 'client', to: 'lbUs', protocol: 'https' },
            { id: 'e3', from: 'lbEu', to: 'apiEu', protocol: 'http' },
            { id: 'e4', from: 'lbUs', to: 'apiUs', protocol: 'http' },
            { id: 'e5', from: 'apiEu', to: 'ledger', protocol: 'sql', label: 'payments' },
            { id: 'e6', from: 'apiUs', to: 'ledger', protocol: 'sql', label: 'payments (cross-region)' },
            { id: 'e7', from: 'apiEu', to: 'cart', protocol: 'redis' },
            { id: 'e8', from: 'apiUs', to: 'cart', protocol: 'redis', label: 'local, fast' },
            { id: 'e9', from: 'apiUs', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'f1', name: 'US user: add to cart, then pay',
              steps: [
                { edge: 'e0', note: 'Geo DNS sends the user to the nearest region.' },
                { edge: 'e2' }, { edge: 'e4' },
                { edge: 'e8', note: 'Cart write is local: low latency, replicated to EU asynchronously (PA/EL). A lost cart item during a partition is an acceptable risk.' },
                { edge: 'e8', reverse: true },
                { edge: 'e6', note: 'Payment goes to the single ledger primary: an extra cross-region round trip (EC). During a transatlantic partition, US payments fail rather than risk double spending (PC).' },
                { edge: 'e6', reverse: true },
                { edge: 'e4', reverse: true }, { edge: 'e2', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Real systems are not \"CP\" or \"AP\" as a whole. Here the ledger is consistent-first (payments may fail during a partition, and cost a cross-region round trip always), while carts are availability- and latency-first. The design decision is per data type and per operation.",
    ),
  },
  tradeoffs: md(
    "- **CP for an operation** when a wrong answer costs more than no answer: money movement, inventory you cannot oversell, uniqueness (usernames), locks and leader election. Cost: errors or timeouts on the minority side during partitions, and coordination latency always.\n- **AP for an operation** when an answer is worth more than a perfect one: shopping carts, likes and view counts, feeds, presence, DNS, caches. Cost: stale reads, conflicts to merge, anomalies users might notice (a like disappearing after a merge).\n- **Session guarantees as the middle ground.** Read-your-writes and monotonic reads, delivered by sticky routing or version tokens, fix most user-visible weirdness without global coordination.\n- **Latency vs consistency in normal operation (PACELC).** Cross-region linearizable writes pay at least one inter-region round trip (tens to hundreds of milliseconds, depending on distance). Many products keep strong consistency within a region and replicate asynchronously across regions.\n- **Merging strategy.** LWW is simple but loses data; version vectors and application merges keep data but push complexity to the client; CRDTs converge automatically for the data types they support.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
)

// Value is a register value stamped with a Lamport timestamp and the node
// that wrote it (the tie-breaker for last-writer-wins).
type Value struct {
	V    string
	TS   int
	Node string
}

func newer(a, b Value) bool { return a.TS > b.TS || (a.TS == b.TS && a.Node > b.Node) }

type Replica struct {
	name  string
	clock int
	x     Value
}

type Cluster struct {
	nodes []*Replica
	side  map[string]int // partition side of each node; same side = can talk
	ap    bool           // true: accept writes locally during a partition (AP)
}

var ErrUnavailable = errors.New("unavailable: cannot reach a majority")

func (c *Cluster) reachable(from *Replica) []*Replica {
	var out []*Replica
	for _, n := range c.nodes {
		if c.side[n.name] == c.side[from.name] {
			out = append(out, n)
		}
	}
	return out
}

func (c *Cluster) Write(via *Replica, v string) error {
	peers := c.reachable(via)
	if !c.ap && len(peers) <= len(c.nodes)/2 {
		return ErrUnavailable // CP: refuse rather than risk divergence
	}
	via.clock++
	val := Value{v, via.clock, via.name}
	for _, p := range peers {
		p.clock = max(p.clock, via.clock)
		if newer(val, p.x) {
			p.x = val
		}
	}
	return nil
}

func (c *Cluster) Read(via *Replica) (string, error) {
	if !c.ap && len(c.reachable(via)) <= len(c.nodes)/2 {
		return "", ErrUnavailable
	}
	return via.x.V, nil
}

// Heal reconnects everyone and merges with last-writer-wins.
func (c *Cluster) Heal() {
	var win Value
	for _, n := range c.nodes {
		if newer(n.x, win) {
			win = n.x
		}
	}
	for _, n := range c.nodes {
		n.x = win
		c.side[n.name] = 0
	}
}

func run(ap bool) {
	a, b, cc := &Replica{name: "A"}, &Replica{name: "B"}, &Replica{name: "C"}
	c := &Cluster{nodes: []*Replica{a, b, cc}, side: map[string]int{"A": 0, "B": 0, "C": 1}, ap: ap}
	mode := map[bool]string{false: "CP", true: "AP"}[ap]
	show := func(op string, err error) {
		if err != nil {
			fmt.Printf("%s %-16s -> %v\\n", mode, op, err)
		} else {
			fmt.Printf("%s %-16s -> ok\\n", mode, op)
		}
	}
	show("write x=1 via A", c.Write(a, "1"))
	show("write x=2 via C", c.Write(cc, "2"))
	ra, _ := c.Read(a)
	rc, err := c.Read(cc)
	fmt.Printf("%s read via A = %q, via C = %q, err = %v\\n", mode, ra, rc, err)
	c.Heal()
	ra, _ = c.Read(a)
	fmt.Printf("%s after heal x = %q (written by %s at ts %d)\\n", mode, ra, a.x.Node, a.x.TS)
}

func main() {
	fmt.Println("partition: {A, B} | {C}")
	run(false)
	run(true)
}`,
    expectedOutput: `partition: {A, B} | {C}
CP write x=1 via A  -> ok
CP write x=2 via C  -> unavailable: cannot reach a majority
CP read via A = "1", via C = "", err = unavailable: cannot reach a majority
CP after heal x = "1" (written by A at ts 1)
AP write x=1 via A  -> ok
AP write x=2 via C  -> ok
AP read via A = "1", via C = "2", err = <nil>
AP after heal x = "2" (written by C at ts 1)`,
  },
  walkthrough: [
    { lines: [8, 16], text: "Each value carries a timestamp and the writing node. `newer` orders values by timestamp, breaking ties by node name, so every replica picks the same winner: the basis for convergence." },
    { lines: [18, 40], text: "Three replicas. A partition is modelled by giving each node a side; `reachable` lists the replicas on the same side (including itself). `ap` switches between the two behaviours." },
    { lines: [42, 56], text: "`Write` in CP mode first checks for a **majority** (more than half of all replicas reachable) and refuses otherwise. In AP mode it always accepts, writing to whoever is reachable. The node's Lamport clock ticks, and peers advance theirs to at least the same value." },
    { lines: [58, 63], text: "`Read` applies the same majority rule in CP mode. In AP mode any node answers with whatever it has." },
    { lines: [65, 77], text: "`Heal` reconnects everyone and resolves divergence with last-writer-wins: the greatest `(TS, Node)` wins everywhere." },
    { lines: [79, 98], text: "The scenario: partition `{A, B} | {C}`, write x=1 via A, write x=2 via C, read from both sides, heal." },
    { lines: [100, 104], text: "CP output: the write via C fails and C cannot be read, but no acknowledged write is ever lost. AP output: both writes are acknowledged, A and C disagree during the partition, and after healing the tie (both at timestamp 1) is broken by node name, so **x=1, an acknowledged write, silently disappears**." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'cap', nodes: 3 } },
    instructions: md(
      "See CAP's choice happen, then see it disappear when the network heals.",
      "1. With all nodes connected, write `x = 1` and read it from every node. **Expect:** everyone agrees (no partition, no dilemma).\n2. **Partition node C** away from A and B. In **CP mode**, write `x = 2` to A. **Expect:** success (A and B are a majority). Read from C. **Expect:** an error or timeout: C cannot confirm it has the latest value, so it refuses.\n3. Switch to **AP mode**, still partitioned. Write `x = 3` to C. **Expect:** C accepts. Read from A: **expect** 2; from C: **expect** 3. Both sides are available; they disagree.\n4. **Heal** the partition. **Expect:** the replicas converge on one value; with last-writer-wins one of the acknowledged writes (2 or 3) is discarded. Which one, and why?\n5. Bonus: add 200 ms latency to every link without partitioning. Compare write latency in CP and AP mode. That gap is PACELC's *else* trade-off.",
    ),
  },
  production: md(
    "- **Write down the consistency each operation needs** (in API docs or ADRs): \"balance reads are linearizable\", \"feed reads may be up to 30 s stale\", \"profile reads are read-your-writes\". Then choose stores and settings that deliver exactly that.\n- **Use the knobs your store gives you per request:** DynamoDB's `ConsistentRead`, Cassandra consistency levels (`ONE`, `QUORUM`, `LOCAL_QUORUM`), PostgreSQL primary vs replica reads, `synchronous_commit` per transaction.\n- **Make partitions observable.** Alert on replication lag, quorum loss and the rate of rejected (CP) or conflicting (AP) operations. Test with fault injection: drop traffic between zones in staging and watch what clients see.\n- **Never rely on wall clocks for ordering** across machines. Clock skew of milliseconds to seconds is normal, and NTP can step clocks. Use logical clocks, database-generated versions, or a single sequencer.\n- **Timeouts are your partition detector.** A Go client cannot tell a slow node from a partitioned one; it only sees `context.DeadlineExceeded`. Decide per call what to do on timeout: fail (CP), serve stale or default data (AP), or retry idempotently.",
  ),
  mistakes: [
    {
      title: 'Saying a system \"chooses CA\"',
      explanation: "A distributed system cannot opt out of partitions: networks lose messages whether you plan for it or not. A system that claims CA is either a single node or has simply not decided what it does during a partition, which usually means it does something accidental (hangs, serves stale data, or both sides accept writes). Describe behaviour *during* a partition and latency/consistency *otherwise* (PACELC).",
    },
    {
      title: 'Ordering writes with time.Now() from different machines',
      wrong: `v := Value{Data: data, TS: time.Now().UnixNano()} // per-node wall clock
if v.TS > current.TS {
	current = v
}`,
      right: `// use a logical clock or a version assigned by one authority:
v := Value{Data: data, Version: current.Version + 1} // conditional write on Version
// or a Lamport clock: ts = max(local, received) + 1`,
      explanation: "Wall clocks on different machines drift and can jump. A node with a slow clock will have its later writes lose to earlier writes from other nodes under last-writer-wins, with no error anywhere. `time.Now()` is fine for measuring durations on one machine (Go's monotonic clock reading), not for ordering events across machines.",
    },
    {
      title: 'Using a non-commutative merge',
      wrong: `func Merge(a, b Register) Register {
	if a.TS >= b.TS {
		return a // on a tie, whoever calls first wins
	}
	return b
}`,
      right: `func Merge(a, b Register) Register {
	if a.TS > b.TS || (a.TS == b.TS && a.Node > b.Node) {
		return a
	}
	return b
}`,
      explanation: "On equal timestamps the wrong version returns its first argument, so replica 1 computing `Merge(mine, yours)` and replica 2 computing `Merge(mine, yours)` pick different winners and never converge. A merge must be commutative, associative and idempotent; a deterministic tie-breaker (node id) gives you that.",
    },
  ],
  bestPractices: [
    "Talk about behaviour during a partition and latency otherwise (PACELC), not \"pick two of three\".",
    "Choose consistency per operation and document it next to the API.",
    "Provide session guarantees (read-your-writes, monotonic reads) wherever users read their own data from replicas.",
    "Order events with logical clocks or a single authority, never with cross-machine wall clocks.",
    "Make merges commutative, associative and idempotent, and know which writes your merge can discard.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Which statement matches Gilbert and Lynch's formal CAP theorem?",
      options: [
        'Every distributed database must choose two of consistency, availability and partition tolerance at design time',
        'In a network that can lose messages, no read/write register can be both linearizable and always available',
        'A system that is consistent can never be available',
        'Partition tolerance means the system has no single point of failure',
      ],
      answer: 1,
      explanation: "The theorem is about an atomic (linearizable) register in an asynchronous network that may drop messages: you cannot guarantee both a response from every non-failing node and linearizability. Without a partition, a system can be both.",
    },
    {
      kind: 'predict',
      prompt: "Two nodes write the same key and merge with last-writer-wins using their **wall clocks**. What does it print?",
      code: `package main

import "fmt"

type write struct {
	node  string
	value string
	clock int // the node's wall clock in seconds when it wrote
}

func main() {
	// Real order: A writes first, B writes 3 seconds later.
	// B's clock runs 5 seconds behind A's.
	a := write{"A", "x=1", 1000}
	b := write{"B", "x=2", 1000 + 3 - 5}

	winner := a
	if b.clock > a.clock {
		winner = b
	}
	fmt.Println("last-writer-wins keeps", winner.value, "from", winner.node)
}`,
      answer: `last-writer-wins keeps x=1 from A`,
      explanation: "B's write really happened 3 seconds after A's, but B's clock is 5 seconds behind, so its timestamp (998) is smaller than A's (1000). LWW keeps A's older value and silently drops B's newer one. This is why ordering across machines must not depend on wall clocks.",
    },
    {
      kind: 'mcq',
      prompt: "Under PACELC, a store that replicates asynchronously across regions and acknowledges writes after the local region stores them is best described as:",
      options: ['PC/EC', 'PA/EL', 'PC/EL', 'CA'],
      answer: 1,
      explanation: "During a partition it keeps accepting writes in each region (PA), and in normal operation it favours low latency over cross-region consistency (EL).",
    },
    {
      kind: 'mcq',
      prompt: "A user updates their display name and the next page load shows the old name, served by a lagging replica. Which guarantee was violated?",
      options: ['Linearizability only', 'Read-your-writes', 'Partition tolerance', 'Atomicity (ACID)'],
      answer: 1,
      explanation: "Read-your-writes: a session should always see its own completed writes. It is much cheaper than linearizability: route the session to the primary or a replica that has caught up past the write.",
    },
  ],
  exercises: [
    {
      id: 'b4-cap-lww-merge',
      title: 'A convergent last-writer-wins merge',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Merge(a, b Register) Register`: the higher `TS` wins; on equal `TS` the lexicographically larger `Node` wins.",
        "The tests check that your merge is **commutative**, **associative** and **idempotent** over a set of registers, the three properties that make replicas converge regardless of the order in which they exchange state.",
      ),
      starter: `package main

import "fmt"

// Register is a last-writer-wins register: a value, the logical timestamp of
// the write, and the id of the node that performed it.
type Register struct {
	Val  string
	TS   uint64
	Node string
}

// Merge returns the winning register: the higher TS wins; on equal TS the
// lexicographically larger Node wins. Merge must be commutative, associative
// and idempotent so replicas converge no matter the order they exchange state.
func Merge(a, b Register) Register {
	// TODO: higher TS wins; tie-break on Node
	return a
}

func main() {
	x := Register{"blue", 7, "n1"}
	y := Register{"green", 7, "n2"}
	fmt.Println(Merge(x, y).Val, Merge(y, x).Val)
}`,
      solution: `package main

import "fmt"

// Register is a last-writer-wins register: a value, the logical timestamp of
// the write, and the id of the node that performed it.
type Register struct {
	Val  string
	TS   uint64
	Node string
}

// Merge returns the winning register: the higher TS wins; on equal TS the
// lexicographically larger Node wins. Merge must be commutative, associative
// and idempotent so replicas converge no matter the order they exchange state.
func Merge(a, b Register) Register {
	if a.TS > b.TS || (a.TS == b.TS && a.Node > b.Node) {
		return a
	}
	return b
}

func main() {
	x := Register{"blue", 7, "n1"}
	y := Register{"green", 7, "n2"}
	fmt.Println(Merge(x, y).Val, Merge(y, x).Val)
}`,
      hints: [
        "Compare TS first; only look at Node when the timestamps are equal.",
        "Return one of the two inputs unchanged; never build a new mix of fields.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

var regs = []Register{
	{"a", 1, "n1"}, {"b", 2, "n1"}, {"c", 2, "n2"}, {"d", 3, "n0"}, {"e", 0, ""}, {"f", 2, "n10"},
}

func TestHigherTimestampWins(t *testing.T) {
	if got := Merge(Register{"old", 1, "z"}, Register{"new", 2, "a"}); got.Val != "new" {
		t.Fatalf("got %+v, want the TS=2 write", got)
	}
}

func TestTieBreak(t *testing.T) {
	if got := Merge(Register{"x", 5, "n2"}, Register{"y", 5, "n1"}); got.Val != "x" {
		t.Fatalf("equal TS: got %+v, want node n2 (larger id) to win", got)
	}
}

func TestLaws(t *testing.T) {
	for _, a := range regs {
		if Merge(a, a) != a {
			t.Errorf("not idempotent for %+v", a)
		}
		for _, b := range regs {
			if Merge(a, b) != Merge(b, a) {
				t.Errorf("not commutative: Merge(%+v, %+v)", a, b)
			}
			for _, c := range regs {
				if Merge(Merge(a, b), c) != Merge(a, Merge(b, c)) {
					t.Errorf("not associative for %+v %+v %+v", a, b, c)
				}
			}
		}
	}
}` },
      expectedOutputDescription: "All three tests pass: timestamp order, tie-break, and the merge laws.",
    },
    {
      id: 'b4-cap-monotonic',
      title: 'Detect a monotonic-reads violation',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "A session reads a key several times, possibly from different replicas, and records the version it saw each time. Implement `MonotonicViolation(reads)`: return the index of the first read that saw an **older** version than some earlier read in the session, or -1 if versions never went backwards.",
        "Equal versions are fine (re-reading the same state is not a violation).",
      ),
      starter: `package main

import "fmt"

// Read is one read by a single client session: the version it observed.
type Read struct {
	Replica string
	Version int
}

// MonotonicViolation returns the index of the first read that observed an
// older version than some earlier read in the same session (time going
// backwards), or -1 if the session saw monotonic reads.
func MonotonicViolation(reads []Read) int {
	// TODO
	return -1
}

func main() {
	fmt.Println(MonotonicViolation([]Read{{"r1", 3}, {"r2", 3}, {"r1", 4}}))
	fmt.Println(MonotonicViolation([]Read{{"r1", 5}, {"r2", 6}, {"r3", 4}}))
}`,
      solution: `package main

import "fmt"

// Read is one read by a single client session: the version it observed.
type Read struct {
	Replica string
	Version int
}

// MonotonicViolation returns the index of the first read that observed an
// older version than some earlier read in the same session (time going
// backwards), or -1 if the session saw monotonic reads.
func MonotonicViolation(reads []Read) int {
	highest := -1
	for i, r := range reads {
		if r.Version < highest {
			return i
		}
		highest = max(highest, r.Version)
	}
	return -1
}

func main() {
	fmt.Println(MonotonicViolation([]Read{{"r1", 3}, {"r2", 3}, {"r1", 4}}))
	fmt.Println(MonotonicViolation([]Read{{"r1", 5}, {"r2", 6}, {"r3", 4}}))
}`,
      hints: [
        "Track the highest version seen so far, starting below any real version.",
        "Compare each read with the highest so far before updating it.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestMonotonicViolation(t *testing.T) {
	cases := []struct {
		reads []Read
		want  int
	}{
		{nil, -1},
		{[]Read{{"r1", 1}}, -1},
		{[]Read{{"r1", 3}, {"r2", 3}, {"r1", 4}}, -1},
		{[]Read{{"r1", 5}, {"r2", 6}, {"r3", 4}}, 2},
		{[]Read{{"r1", 5}, {"r2", 2}, {"r3", 1}}, 1},
		{[]Read{{"r1", 2}, {"r2", 9}, {"r1", 3}, {"r2", 9}}, 2},
		{[]Read{{"r1", 0}, {"r1", 0}}, -1},
	}
	for _, c := range cases {
		if got := MonotonicViolation(c.reads); got != c.want {
			t.Errorf("MonotonicViolation(%v) = %d, want %d", c.reads, got, c.want)
		}
	}
}` },
      expectedOutputDescription: "`TestMonotonicViolation` passes, including the empty session and equal versions.",
    },
  ],
  realWorld: md(
    "- **Amazon DynamoDB** makes the choice per request: reads are eventually consistent by default, a `ConsistentRead` parameter requests strongly consistent reads on tables and local secondary indexes, and eventually consistent reads cost half as much ([DynamoDB read consistency](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html)).\n- **Apache Cassandra** exposes *tunable consistency*: each query picks a level such as `ONE`, `QUORUM` or `LOCAL_QUORUM`, a version of Dynamo's R + W > N rule ([Cassandra: Dynamo architecture](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#tunable-consistency)).\n- **Eric Brewer's own retrospective**, *CAP Twelve Years Later* ([InfoQ](https://www.infoq.com/articles/cap-twelve-years-later-how-the-rules-have-changed/)), argues that \"2 of 3\" is misleading, that partitions are rare, and that designers should explicitly manage partition mode and recovery.\n- **Abadi's PACELC paper** classifies Dynamo, Cassandra and Riak as PA/EL in their default configurations, and fully consistent systems such as VoltDB/H-Store as PC/EC.",
  ),
  goConnection: {
    lessons: ['l4-timeouts', 'l3-context-basics', 'l3-time-basics', 'l2-structs', 'l2-errors', 'l3-http-client-production'],
    note: md(
      "In Go, a partition is just a call that does not come back. Every remote call should carry a `context.Context` deadline (`l3-context-basics`, `l4-timeouts`); on `context.DeadlineExceeded` your code must take the CP or AP branch explicitly: return an error, or serve a stale/default value. Production HTTP clients with timeouts and retries are in `l3-http-client-production`.",
      "Go's `time.Now()` carries a monotonic reading for measuring durations on one machine, but wall-clock time across machines is not an ordering (`l3-time-basics`). Represent versions as small comparable structs (`l2-structs`) and make your merge a pure function you can test exhaustively, as the exercise does.",
    ),
  },
  summary: [
    "CAP (Gilbert and Lynch): with message loss, no register is both linearizable and always available. The choice exists only during a partition.",
    "\"CA\" is not a distributed design; describe what happens during a partition (refuse = CP, diverge = AP).",
    "PACELC adds the everyday trade-off: without partitions, consistency costs latency.",
    "Consistency models range from linearizable through sequential, causal and session guarantees to eventual; linearizable and sequential consistency cannot stay available under partitions, while causal and session guarantees can for clients that stick to one replica.",
    "Choose per operation, provide session guarantees cheaply, and never order cross-machine events with wall clocks.",
  ],
  furtherReading: [
    { title: 'Gilbert & Lynch: Perspectives on the CAP Theorem (2012)', url: 'https://groups.csail.mit.edu/tds/papers/Gilbert/Brewer2.pdf', kind: 'spec' },
    { title: 'Abadi: Consistency Tradeoffs in Modern Distributed Database System Design (PACELC)', url: 'https://www.cs.umd.edu/~abadi/papers/abadi-pacelc.pdf', kind: 'spec' },
    { title: 'Jepsen: Consistency models', url: 'https://jepsen.io/consistency', kind: 'official' },
    { title: 'Brewer: CAP Twelve Years Later', url: 'https://www.infoq.com/articles/cap-twelve-years-later-how-the-rules-have-changed/', kind: 'blog' },
    { title: 'System Design Primer: CAP theorem and consistency patterns', url: 'https://github.com/donnemartin/system-design-primer#cap-theorem', kind: 'repo' },
  ],
	thinking: {
		model: 'When the network splits, a replica that cannot reach the others has only two choices: answer anyway and risk being wrong, or refuse and be unavailable. CAP is just that fork in the road. The rest of the time the trade is speed versus agreement (PACELC), and you can make it per operation, not per system.',
		questions: [
			'For this specific operation, which is worse for the user: a stale or conflicting answer, or an error?',
			'What does each replica do when it cannot reach the others: refuse, or accept and reconcile later?',
			'Which guarantee does the user actually need: read-your-writes, monotonic reads, causal order, or full linearizability?',
			'If two sides accept conflicting writes, how will they merge, and is that merge commutative?',
			'How much latency are we paying for coordination when there is no partition at all?',
		],
		approach: [
			'List the operations and classify each: must never be wrong (balance, unique username) or can be briefly stale (feeds, counters).',
			'For the strict ones, use a single leader or consensus and accept errors during partitions.',
			'For the relaxed ones, accept writes everywhere and design the merge (CRDTs or rules that converge in any order).',
			'Add cheap session guarantees, such as reading from the primary after your own write, where users would notice.',
			'Describe the system by what it does during a partition, not by letters.',
		],
		rulesOfThumb: [
			'Partitions are not optional, so "CA" is not a real choice for a distributed system.',
			'Most products need strong consistency for a few operations and eventual consistency for the rest.',
			'Never order events from different machines by wall-clock time; use versions, logical clocks or a single sequencer.',
			'A merge that depends on arrival order will diverge; merges must give the same result in any order.',
		],
		misconceptions: [
			{ myth: 'CAP means you pick two of three properties for the whole system.', reality: 'The choice only arises during a partition, and it can differ per operation. Without a partition you can have both consistency and availability, paying in latency.' },
			{ myth: 'Eventual consistency means the data might never be right.', reality: 'It guarantees replicas converge once writes stop; the open question is how long it takes and what users see meanwhile.' },
		],
		models: ['name-the-tradeoff', 'coordination-is-expensive', 'clocks-lie'],
	},
}
