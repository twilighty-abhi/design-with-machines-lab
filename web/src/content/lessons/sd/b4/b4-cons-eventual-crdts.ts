import type { Lesson } from '../../../../types/content.ts'
import { md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-cons-eventual-crdts',
  moduleId: 'b4-m2-consistency',
  title: 'Eventual consistency, conflicts and CRDTs',
  minutes: 16,
  objectives: [
    'Explain how concurrent writes to replicas create conflicts and the three ways to resolve them',
    'Show how last-writer-wins silently loses acknowledged updates',
    'State the properties a merge needs (commutative, associative, idempotent) for replicas to converge',
    'Implement a G-Counter and PN-Counter, and explain an add-wins OR-Set',
    'Recognise what CRDTs cannot do: invariants that need coordination',
  ],
  skills: ['distributed', 'data-structures'],
  glossary: ['sd-crdt', 'sd-eventual-consistency', 'sd-last-writer-wins', 'sd-vector-clock', 'sd-multi-leader-replication', 'sd-leaderless-replication', 'sd-gossip', 'sd-or-set', 'sd-anti-entropy'],
  intro: md(
    "When replicas accept writes without coordinating (multi-leader and leaderless replication, offline-first apps, AP mode during a partition), two replicas can change the same data at the same time. Neither saw the other's update, so neither is \"newer\". When they exchange state they must **merge**, and how they merge decides whether data is lost.",
    "There are three broad strategies: pick a winner (**last-writer-wins**), keep both and let someone decide (**siblings**), or use data types whose merge is designed so that every concurrent update survives (**CRDTs**, conflict-free replicated data types). This lesson builds the third, and shows exactly where it stops working.",
  ),
  analogy: md(
    "Three volunteers count visitors at three gates of a festival, each with a clicker. To get the total they do not overwrite each other's numbers (that is LWW, and it loses visitors); they keep a little table \"gate A: 140, gate B: 95, gate C: 210\". When two tables meet, each gate's number becomes the larger of the two, because a clicker only goes up. No matter who talks to whom in what order, every table ends up the same, and the total is right. That table is a G-Counter.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'cap', nodes: 3 } },
    caption: md(
      "Set mode **AP**, partition one replica and write on both sides. With **last-writer-wins** one side's acknowledged writes vanish after healing; with **keep siblings** both survive and the conflict is shown. Version vectors decide whether two writes were concurrent. **Simulation.**",
    ),
  },
  internals: md(
    "### Detecting conflicts",
    "Two writes conflict when neither **happened before** the other (`b4-fund-time-clocks`). Stores detect this with **version vectors**: each value carries a vector of per-replica counters; if neither vector dominates the other, the writes are concurrent. Wall-clock timestamps cannot detect concurrency at all, they can only pick a winner.",
    "### Three ways to resolve them",
    "- **Last-writer-wins (LWW)**: keep the write with the highest timestamp (tie-broken by node id). Simple, convergent, and **loses data**: every concurrent write except one is discarded even though it was acknowledged. Acceptable for caches and \"latest value\" fields where losing a concurrent update is fine. Cassandra resolves conflicts per cell this way.\n- **Siblings**: keep all concurrent versions and return them to the reader, who merges and writes back the result (Dynamo's shopping cart; Riak with `allow_mult`). No silent loss, but every client must implement a correct merge.\n- **CRDTs**: make the merge part of the data type, so it is correct by construction.",
    "### CRDTs",
    "Shapiro, Preguiça, Baquero and Zawirski (2011) defined two equivalent families:",
    "- **State-based (CvRDT)**: replicas send their whole state; `merge` computes the **least upper bound** of two states. If merge is **commutative, associative and idempotent** and every update only moves the state upwards, replicas that have received the same updates (in any order, any number of times, via any gossip path) are in the same state. This is **strong eventual consistency**.\n- **Operation-based (CmRDT)**: replicas send operations; concurrent operations must **commute**, and the delivery layer must deliver each operation exactly once, in causal order. Messages are smaller, the network requirements stricter. **Delta-state** CRDTs send only the part of the state that changed, getting most of both.",
    "### A small catalogue",
    "- **G-Counter**: a map replica → count. Increment your own entry; merge = per-entry max; value = sum.\n- **PN-Counter**: two G-Counters, P for increments and N for decrements; value = P − N.\n- **G-Set**: add-only set; merge = union.\n- **2P-Set**: an add set and a remove (tombstone) set; once removed, an element can never be re-added.\n- **LWW-Register / LWW-Element-Set**: LWW, but packaged as a CRDT (convergent, still loses concurrent writes).\n- **OR-Set (observed-remove, add-wins)**: each add creates a unique tag; remove deletes only the tags it has **observed**. An add concurrent with a remove has a tag the remove never saw, so the element survives: **add wins**.\n- **Sequence CRDTs** (RGA, and the algorithms in Automerge and Yjs) give every character a unique position id so concurrent text edits merge, which powers collaborative editors.",
    "### What CRDTs cannot do",
    "A CRDT converges, but it cannot enforce an invariant that depends on **global** state: \"balance never below zero\", \"at most 100 tickets sold\", \"usernames are unique\". Two replicas can each check the invariant locally, both accept, and the merged state violates it. Those operations need coordination (a leader, consensus, or escrow: pre-splitting the 100 tickets between replicas). CRDTs also carry **metadata**: per-replica entries, tags and tombstones that grow and need garbage collection.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Like counters with a CRDT across two regions',
        design: {
          nodes: [
            { id: 'eu', kind: 'client', label: 'EU users', x: 80, y: 170 },
            { id: 'us', kind: 'client', label: 'US users', x: 80, y: 430 },
            { id: 'apiEu', kind: 'go-service', label: 'API eu', x: 320, y: 170, replicas: 3 },
            { id: 'apiUs', kind: 'go-service', label: 'API us', x: 320, y: 430, replicas: 3 },
            { id: 'kvEu', kind: 'redis', label: 'Counter store eu', x: 600, y: 170, config: { type: 'PN-Counter per post' } },
            { id: 'kvUs', kind: 'redis', label: 'Counter store us', x: 600, y: 430, config: { type: 'PN-Counter per post' } },
            { id: 'db', kind: 'postgres', label: 'Posts (single primary)', x: 860, y: 300 },
          ],
          edges: [
            { id: 'e1', from: 'eu', to: 'apiEu', protocol: 'https' },
            { id: 'e2', from: 'us', to: 'apiUs', protocol: 'https' },
            { id: 'e3', from: 'apiEu', to: 'kvEu', protocol: 'redis' },
            { id: 'e4', from: 'apiUs', to: 'kvUs', protocol: 'redis' },
            { id: 'e5', from: 'kvEu', to: 'kvUs', protocol: 'tcp', async: true, label: 'state sync (merge)' },
            { id: 'e6', from: 'apiEu', to: 'db', protocol: 'sql' },
            { id: 'e7', from: 'apiUs', to: 'db', protocol: 'sql' },
          ],
          flows: [
            {
              id: 'f1', name: 'Concurrent likes in both regions',
              steps: [
                { edge: 'e1', note: 'An EU user likes post 9.' },
                { edge: 'e3', note: 'Increment the EU entry locally: fast, always available.' },
                { edge: 'e2', note: 'At the same moment a US user likes post 9.' },
                { edge: 'e4', note: 'Increment the US entry locally.' },
                { edge: 'e5', note: 'Regions exchange state; per-entry max means both likes survive in any order. During a transatlantic partition both sides keep counting.' },
                { edge: 'e6', note: 'Creating or deleting the post itself still goes to one primary: that needs a single decision, not a merge.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Counters, sets of tags and presence fit CRDTs well. The post itself (with uniqueness and deletion rules) stays on a coordinated store. Mixing both per data type is the normal design.",
    ),
  },
  tradeoffs: md(
    "- **LWW**: zero application work and tiny metadata; loses concurrent writes. Good for caches, last-seen timestamps, settings where \"one of them\" is acceptable.\n- **Siblings + application merge**: nothing lost, but every reader must merge correctly, and bugs there are silent.\n- **CRDTs**: automatic, provably convergent, available under partition; limited to data types with a sensible merge, carry metadata and tombstones, and cannot enforce global invariants.\n- **Coordination (single leader or consensus)**: enforces any invariant, at the cost of availability under partition and cross-replica latency.\n- **Escrow / reservations**: split a bounded resource between replicas so each can decide locally up to its share; rebalance occasionally. A middle ground for counters with limits.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"maps"
	"slices"
)

// GCounter is a grow-only counter CRDT: one entry per replica.
type GCounter map[string]int

func (g GCounter) Inc(replica string) { g[replica]++ }

func (g GCounter) Value() int {
	sum := 0
	for _, n := range g {
		sum += n
	}
	return sum
}

// Merge takes the per-entry max: commutative, associative, idempotent.
func (g GCounter) Merge(o GCounter) {
	for r, n := range o {
		g[r] = max(g[r], n)
	}
}

// LWW register holding a count, for comparison.
type LWW struct {
	N    int
	TS   int
	Node string
}

func mergeLWW(a, b LWW) LWW {
	if b.TS > a.TS || (b.TS == a.TS && b.Node > a.Node) {
		return b
	}
	return a
}

func main() {
	// Three replicas each receive likes while partitioned: 2, 3 and 1.
	a, b, c := GCounter{}, GCounter{}, GCounter{}
	for range 2 {
		a.Inc("A")
	}
	for range 3 {
		b.Inc("B")
	}
	c.Inc("C")

	// They sync in different orders, some twice.
	a.Merge(b)
	a.Merge(c)
	c.Merge(b)
	c.Merge(a)
	b.Merge(c)
	b.Merge(c)
	for _, r := range []GCounter{a, b, c} {
		keys := slices.Sorted(maps.Keys(r))
		fmt.Println("G-Counter value", r.Value(), "entries", keys)
	}

	// The same likes with an LWW "count" register: each replica read 0 and wrote its local count.
	la, lb, lc := LWW{2, 1, "A"}, LWW{3, 1, "B"}, LWW{1, 1, "C"}
	w := mergeLWW(mergeLWW(la, lb), lc)
	fmt.Println("LWW value", w.N, "from", w.Node, "(6 likes happened)")
}`,
    expectedOutput: `G-Counter value 6 entries [A B C]
G-Counter value 6 entries [A B C]
G-Counter value 6 entries [A B C]
LWW value 1 from C (6 likes happened)`,
  },
  walkthrough: [
    { lines: [9, 20], text: "A G-Counter is a map from replica id to that replica's local count. A replica only ever increments its **own** entry; the value is the sum of all entries." },
    { lines: [22, 27], text: "Merge takes the max per entry. Each entry only grows and is written by one replica, so the max is always that replica's latest count. Max is commutative, associative and idempotent, which is exactly what convergence needs." },
    { lines: [29, 41], text: "For comparison, an LWW register: highest timestamp wins, tie broken by node name." },
    { lines: [44, 52], text: "While partitioned, A sees 2 likes, B sees 3, C sees 1. Each increments only its own entry." },
    { lines: [54, 60], text: "Replicas exchange state in an arbitrary order, and B merges the same state twice. Idempotence makes the duplicate harmless." },
    { lines: [61, 64], text: "All three replicas report 6 with entries for A, B and C. (`slices.Sorted(maps.Keys(...))` prints map keys in a deterministic order.)" },
    { lines: [66, 69], text: "With a plain register, each replica wrote its local total at the same logical time. LWW keeps one of them (C wins the tie on node name) and reports 1: five acknowledged likes are gone, and no error was raised." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'cap', nodes: 3 } },
    instructions: md(
      "See conflicts created, lost and surfaced. **Simulation**: AP replicas exchange full state every 15 ticks.",
      "1. Mode **AP**, resolution **last-writer-wins**. Partition the last replica away and let both clients write for 40 ticks.\n2. **Heal.** **Expect:** after anti-entropy every replica holds the same value, and the chart's *acked writes lost to LWW* counter has jumped. Those writes were confirmed to clients.\n3. Reset, choose **keep siblings**, and repeat. **Expect:** after healing the replicas show two concurrent values instead of one. Nothing was lost, but someone (the application) now has to merge them.\n4. Think about it: if the register held a counter of likes, what merge would be correct? (A G-Counter keeps one entry per replica instead of a single number.)",
    ),
  },
  production: md(
    "- **Choose the conflict policy per field**: LWW for \"last seen at\", a set CRDT for tags, a counter CRDT for likes, a coordinated write for balance and inventory.\n- **Make LWW losses visible** in testing: count writes accepted vs writes surviving under a partition test (Jepsen-style). Teams are often surprised by the number.\n- **Garbage-collect CRDT metadata**: replica ids that left the cluster, OR-Set tags and tombstones. Collecting safely needs to know every replica has seen the removal, which is a coordination step done in the background.\n- **Bound replica ids**: use server replicas, not clients, as G-Counter entries, or the state grows with every device.\n- **Prefer a library or a store's built-in types** (Riak data types, Redis Enterprise Active-Active, Automerge/Yjs for documents) over hand-rolled merges for anything beyond counters and sets.",
  ),
  mistakes: [
    {
      title: 'Merging counters by adding them',
      wrong: `func (g GCounter) Merge(o GCounter) {
	for r, n := range o {
		g[r] += n // not idempotent: merging twice double-counts
	}
}`,
      right: `func (g GCounter) Merge(o GCounter) {
	for r, n := range o {
		g[r] = max(g[r], n)
	}
}`,
      explanation: "State-based replication re-sends the same state many times. Addition is commutative and associative but **not idempotent**, so every repeated gossip round inflates the count. Max is idempotent.",
    },
    {
      title: 'Incrementing another replica\'s entry',
      explanation: "A G-Counter is correct only if each entry is written by exactly one replica (its owner). If two replicas both increment entry \"A\", the max merge keeps only one of their increments. Each replica must use its own stable id.",
    },
    {
      title: 'Expecting a CRDT to enforce "never below zero"',
      wrong: `// each replica checks locally, then decrements its N entry
if pn.Value() >= amount {
	pn.Dec(self, amount)
}`,
      explanation: "Two replicas with value 10 can each approve a withdrawal of 10 while partitioned; after merging, the PN-Counter reads −10. Convergence is guaranteed; invariants over global state are not. Use coordination, or escrow (give each replica a share it may spend alone).",
    },
  ],
  bestPractices: [
    "Know which writes your conflict policy can discard, and say so in the design.",
    "Detect concurrency with version vectors; do not infer it from timestamps.",
    "Make every merge commutative, associative and idempotent, and test those laws.",
    "Use CRDTs for data with natural merges (counters, sets, presence, collaborative text), coordination for invariants.",
    "Plan metadata and tombstone garbage collection from the start.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Why must a state-based CRDT's merge be idempotent?",
      options: [
        'So that it runs in constant time',
        'Because the same state may be delivered and merged more than once',
        'Because merges must happen in causal order',
        'So that values never decrease',
      ],
      answer: 1,
      explanation: "Gossip and anti-entropy resend state freely. merge(x, x) = x ensures duplicates change nothing. Commutativity and associativity handle different orders and groupings.",
    },
    {
      kind: 'predict',
      prompt: "Two G-Counter replicas merge. What is printed?",
      code: `package main

import "fmt"

func main() {
	a := map[string]int{"A": 4, "B": 1}
	b := map[string]int{"B": 3, "C": 2}
	for r, n := range b {
		a[r] = max(a[r], n)
	}
	sum := 0
	for _, n := range a {
		sum += n
	}
	fmt.Println(sum)
}`,
      answer: `9`,
      explanation: "Per-entry max: A=4, B=max(1,3)=3, C=2. The sum is 9. (Map iteration order does not matter here: max and sum are order-independent.)",
    },
    {
      kind: 'mcq',
      prompt: "In an add-wins OR-Set, replica 1 removes \"x\" while replica 2 concurrently adds \"x\". After merging, is \"x\" in the set?",
      options: [
        'No: removes always win',
        'Yes: the remove only deleted the add-tags it had observed, and the concurrent add has a new tag',
        'It depends on which replica has the higher timestamp',
        'The merge fails and must be resolved manually',
      ],
      answer: 1,
      explanation: "Each add creates a unique tag. A remove records only the tags it saw. The concurrent add's tag was unseen, so it survives the merge.",
    },
    {
      kind: 'mcq',
      prompt: "Which requirement can a CRDT alone **not** satisfy?",
      options: [
        'Counting page views across regions',
        'Tracking which users are online',
        'Guaranteeing that no more than 100 tickets are sold across replicas',
        'Merging concurrent edits to a shared text document',
      ],
      answer: 2,
      explanation: "Each replica can only check its local view; concurrent sales on two replicas can together exceed 100. A global bound needs coordination or escrow.",
    },
  ],
  exercises: [
    {
      id: 'b4-crdt-gcounter',
      title: 'A G-Counter that converges',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement the G-Counter: `Inc(replica)` increments that replica's entry, `Value()` returns the sum, and `Merge(other)` returns a **new** counter with the per-replica maximum (it must not modify either input).",
        "Tests check that merge is commutative, associative and idempotent, and that replicas converge regardless of merge order.",
      ),
      starter: `package main

import "fmt"

type GCounter map[string]int

func (g GCounter) Inc(replica string) {}

func (g GCounter) Value() int { return 0 }

// Merge returns a new counter; g and o are not modified.
func (g GCounter) Merge(o GCounter) GCounter { return g }

func main() {
	a, b := GCounter{}, GCounter{}
	a.Inc("A")
	b.Inc("B")
	b.Inc("B")
	fmt.Println(a.Merge(b).Value(), b.Merge(a).Value())
}`,
      solution: `package main

import "fmt"

type GCounter map[string]int

func (g GCounter) Inc(replica string) { g[replica]++ }

func (g GCounter) Value() int {
	sum := 0
	for _, n := range g {
		sum += n
	}
	return sum
}

// Merge returns a new counter; g and o are not modified.
func (g GCounter) Merge(o GCounter) GCounter {
	out := GCounter{}
	for r, n := range g {
		out[r] = n
	}
	for r, n := range o {
		out[r] = max(out[r], n)
	}
	return out
}

func main() {
	a, b := GCounter{}, GCounter{}
	a.Inc("A")
	b.Inc("B")
	b.Inc("B")
	fmt.Println(a.Merge(b).Value(), b.Merge(a).Value())
}`,
      hints: [
        "Copy g into a fresh map first, then fold o in with max.",
        "Value is the sum over all entries.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"maps"
	"testing"
)

func states() []GCounter {
	return []GCounter{{}, {"A": 1}, {"A": 3, "B": 1}, {"B": 2, "C": 5}, {"A": 2, "C": 1}}
}

func TestIncValue(t *testing.T) {
	g := GCounter{}
	g.Inc("A")
	g.Inc("A")
	g.Inc("B")
	if g.Value() != 3 || g["A"] != 2 {
		t.Fatalf("got %v (value %d), want A:2 B:1 value 3", g, g.Value())
	}
}

func TestMergeDoesNotMutate(t *testing.T) {
	a, b := GCounter{"A": 1}, GCounter{"B": 2}
	m := a.Merge(b)
	if len(a) != 1 || len(b) != 1 {
		t.Fatalf("inputs modified: a=%v b=%v", a, b)
	}
	if m.Value() != 3 {
		t.Fatalf("merged value %d, want 3", m.Value())
	}
}

func TestLaws(t *testing.T) {
	for _, x := range states() {
		if !maps.Equal(x.Merge(x), x) {
			t.Errorf("not idempotent: %v", x)
		}
		for _, y := range states() {
			if !maps.Equal(x.Merge(y), y.Merge(x)) {
				t.Errorf("not commutative: %v %v", x, y)
			}
			for _, z := range states() {
				if !maps.Equal(x.Merge(y).Merge(z), x.Merge(y.Merge(z))) {
					t.Errorf("not associative: %v %v %v", x, y, z)
				}
			}
		}
	}
}

func TestMaxNotSum(t *testing.T) {
	a := GCounter{"A": 5}
	if v := a.Merge(GCounter{"A": 5}).Value(); v != 5 {
		t.Fatalf("merging identical state gave %d, want 5 (use max, not +)", v)
	}
}` },
      expectedOutputDescription: "All four tests pass, including the merge laws.",
    },
    {
      id: 'b4-crdt-pncounter',
      title: 'A PN-Counter from two G-Counters',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "A PN-Counter supports increments and decrements: it holds two grow-only maps, `P` (increments) and `N` (decrements). Implement `Inc(replica, n)`, `Dec(replica, n)`, `Value()` (sum of P minus sum of N) and `Merge(other)` (per-entry max on **both** maps, modifying the receiver).",
        "Why not a single map with negative entries? Because per-entry max would then discard decrements. The tests include that case.",
      ),
      starter: `package main

import "fmt"

type PNCounter struct {
	P, N map[string]int
}

func NewPN() *PNCounter { return &PNCounter{P: map[string]int{}, N: map[string]int{}} }

func (c *PNCounter) Inc(replica string, n int) {}
func (c *PNCounter) Dec(replica string, n int) {}
func (c *PNCounter) Value() int                { return 0 }
func (c *PNCounter) Merge(o *PNCounter)        {}

func main() {
	a, b := NewPN(), NewPN()
	a.Inc("A", 5)
	b.Dec("B", 2)
	a.Merge(b)
	fmt.Println(a.Value())
}`,
      solution: `package main

import "fmt"

type PNCounter struct {
	P, N map[string]int
}

func NewPN() *PNCounter { return &PNCounter{P: map[string]int{}, N: map[string]int{}} }

func (c *PNCounter) Inc(replica string, n int) { c.P[replica] += n }
func (c *PNCounter) Dec(replica string, n int) { c.N[replica] += n }

func (c *PNCounter) Value() int {
	v := 0
	for _, n := range c.P {
		v += n
	}
	for _, n := range c.N {
		v -= n
	}
	return v
}

func (c *PNCounter) Merge(o *PNCounter) {
	for r, n := range o.P {
		c.P[r] = max(c.P[r], n)
	}
	for r, n := range o.N {
		c.N[r] = max(c.N[r], n)
	}
}

func main() {
	a, b := NewPN(), NewPN()
	a.Inc("A", 5)
	b.Dec("B", 2)
	a.Merge(b)
	fmt.Println(a.Value())
}`,
      hints: [
        "Inc adds to P[replica], Dec adds to N[replica]; both maps only grow.",
        "Merge is the G-Counter merge applied to P and to N separately.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

func TestPN(t *testing.T) {
	a, b := NewPN(), NewPN()
	a.Inc("A", 5)
	a.Dec("A", 1)
	b.Inc("B", 2)
	b.Dec("B", 4)
	a.Merge(b)
	b.Merge(a)
	if a.Value() != 2 || b.Value() != 2 {
		t.Fatalf("values %d and %d, want 2 and 2", a.Value(), b.Value())
	}
}

func TestIdempotentMerge(t *testing.T) {
	a, b := NewPN(), NewPN()
	b.Dec("B", 3)
	a.Merge(b)
	a.Merge(b)
	if a.Value() != -3 {
		t.Fatalf("value %d after merging twice, want -3", a.Value())
	}
}

func TestDecrementSurvivesMerge(t *testing.T) {
	a, b := NewPN(), NewPN()
	a.Inc("A", 10)
	b.Merge(a)     // b has seen A's +10
	a.Dec("A", 4)  // later, replica A decrements
	b.Merge(a)
	if b.Value() != 6 {
		t.Fatalf("value %d, want 6: the decrement must survive the merge", b.Value())
	}
}

func TestConvergence(t *testing.T) {
	x, y, z := NewPN(), NewPN(), NewPN()
	x.Inc("X", 3)
	y.Dec("Y", 1)
	z.Inc("Z", 2)
	z.Dec("Z", 2)
	x.Merge(y)
	x.Merge(z)
	z.Merge(y)
	z.Merge(x)
	y.Merge(z)
	for _, c := range []*PNCounter{x, y, z} {
		if c.Value() != 2 {
			t.Fatalf("replica value %d, want 2", c.Value())
		}
	}
}` },
      expectedOutputDescription: "All four tests pass: values, idempotent merge, decrements that survive, and convergence.",
    },
  ],
  realWorld: md(
    "- **Amazon's Dynamo** returned conflicting cart versions (siblings) to the application, which merged them by union, so an \"add to cart\" was never lost, though deleted items could reappear ([Dynamo, SOSP 2007](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)).\n- **Riak** exposes CRDTs (counters, sets, maps, registers, flags) as built-in data types ([Riak KV data types](https://docs.riak.com/riak/kv/latest/developing/data-types/index.html)).\n- **Redis Enterprise Active-Active** databases replicate across regions and resolve conflicts with CRDT semantics per Redis data type ([Active-Active geo-distributed Redis](https://redis.io/docs/latest/operate/rs/databases/active-active/)).\n- **Automerge** is a CRDT library for collaborative JSON-like documents and text, used for local-first applications ([automerge.org](https://automerge.org/)). The community site [crdt.tech](https://crdt.tech/) lists papers and implementations.",
  ),
  goConnection: {
    lessons: ['l2-maps', 'l2-maps-idioms', 'l3-iterators', 'l3-table-tests', 'l3-fuzzing'],
    note: md(
      "A G-Counter is a Go `map[string]int` with a disciplined merge (`l2-maps`). `maps.Keys` and `slices.Sorted` (`l3-iterators`) give deterministic output from maps. The merge laws are ideal targets for table-driven tests (`l3-table-tests`) and for fuzzing (`l3-fuzzing`): generate random states and assert merge(a, b) == merge(b, a), as the exercise tests do exhaustively over a small set.",
    ),
  },
  summary: [
    "Concurrent writes (neither saw the other) conflict; version vectors detect them, timestamps cannot.",
    "LWW converges by discarding all but one concurrent write; siblings keep them for the application to merge.",
    "CRDT merges are commutative, associative and idempotent, so replicas converge in any order: strong eventual consistency.",
    "G-Counter: per-replica entries, max merge, sum value. PN-Counter: two G-Counters. OR-Set: add wins over concurrent remove.",
    "CRDTs cannot enforce global invariants; those need coordination or escrow.",
  ],
  furtherReading: [
    { title: 'Shapiro et al.: Conflict-free Replicated Data Types (SSS 2011)', url: 'https://inria.hal.science/inria-00609399', kind: 'spec' },
    { title: 'Shapiro et al.: A comprehensive study of Convergent and Commutative Replicated Data Types', url: 'https://inria.hal.science/inria-00555588', kind: 'spec' },
    { title: 'crdt.tech: resources on CRDTs', url: 'https://crdt.tech/', kind: 'tutorial' },
    { title: 'Vogels: Eventually Consistent', url: 'https://www.allthingsdistributed.com/2008/12/eventually_consistent.html', kind: 'blog' },
    { title: 'Patterns of Distributed Systems: Version Vector', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/version-vector.html', kind: 'blog' },
  ],
  thinking: {
    model: 'Replicas that accept writes independently are like several people editing their own copy of a shopping list offline. When they meet, they must merge without asking anyone; a CRDT is a data type whose merge gives the same answer whatever the order or how many times you do it.',
    questions: [
      'Can two replicas accept writes to the same item without seeing each other\'s?',
      'When they conflict, do we pick one (LWW), keep both (siblings), or merge (CRDT)?',
      'Which write would last-writer-wins silently throw away, and would anyone notice?',
      'Is my merge commutative, associative and idempotent?',
      'Is there an invariant (no overselling, balance never below zero) that a merge cannot protect?',
    ],
    approach: [
      'Identify the data that can be written concurrently and how conflicts will be detected (version vectors, not timestamps).',
      'For each data type, choose a resolution and write down what it loses.',
      'Where merging fits, pick a CRDT that matches the semantics: counters, sets with add-wins or remove-wins, registers.',
      'Test convergence: apply the same operations in different orders and with duplicates, and check every replica ends equal.',
      'Route operations that guard a global invariant through coordination, such as a single owner, a consensus group or escrowed quotas.',
    ],
    rulesOfThumb: [
      'LWW is fine when losing a concurrent update is harmless (a profile photo); it is wrong for counters and carts.',
      'A replica only ever increments its own entry in a counter; merge takes the maximum per entry.',
      'Each CRDT has metadata that grows, such as tombstones or per-replica entries; plan for garbage collection.',
      'If the rule is "never below zero", you need coordination, not a cleverer merge.',
    ],
    misconceptions: [
      { myth: 'Eventual consistency means replicas will agree on the right value.', reality: 'It only promises they converge; with LWW they may converge on a value that lost acknowledged writes.' },
    ],
    models: ['coordination-is-expensive', 'invariants-first', 'clocks-lie'],
  },
}
