import type { Lesson } from '../../../../types/content.ts'
import { md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-repl-multi-leader-leaderless',
  moduleId: 'b4-m3-replication',
  title: 'Multi-leader and leaderless replication',
  minutes: 16,
  objectives: [
    'Explain when multi-leader replication is used and why it creates write conflicts',
    'Compare multi-leader topologies and conflict-avoidance strategies',
    'Describe Dynamo-style leaderless replication: coordinators, N/W/R, read repair and anti-entropy',
    'Explain sloppy quorums and hinted handoff and what they do to the quorum guarantee',
    'Use a hash tree (Merkle tree) to find divergent keys between two replicas cheaply',
  ],
  skills: ['distributed', 'databases'],
  glossary: ['sd-multi-leader-replication', 'sd-leaderless-replication', 'sd-quorum', 'sd-read-repair', 'sd-hinted-handoff', 'sd-last-writer-wins', 'sd-crdt', 'sd-vector-clock', 'sd-gossip', 'sd-sloppy-quorum', 'sd-anti-entropy', 'sd-merkle-tree'],
  intro: md(
    "Single-leader replication (`b4-dist-replication-quorums`) has one weakness: every write goes through one node. If that node is in another region, writes pay the round trip; if it is unreachable, writes stop until failover.",
    "Two families remove the single write path. **Multi-leader** replication lets several nodes (typically one per region, or every offline device) accept writes and replicate to each other asynchronously. **Leaderless** replication, popularised by Amazon's Dynamo, lets the client (or any coordinator node) send each write to several replicas directly and declares success when enough acknowledge. Both buy write availability and locality, and both must deal with the same consequence: **concurrent writes to the same data on different nodes**.",
  ),
  analogy: md(
    "Multi-leader is several regional offices each allowed to approve expenses, faxing their approvals to each other every evening: fast locally, and occasionally two offices approve conflicting things. Leaderless is a committee where you hand a copy of your request to five members and consider it filed once three have stamped it; when you later ask, you ask three members and believe the most recent stamp. Members who missed it are brought up to date when someone notices.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'quorum', nodes: 5 } },
    caption: md(
      "Leaderless replication with tunable N, W and R. Crash replicas until writes fail, then enable **sloppy quorum + hinted handoff** and watch spares accept writes on behalf of the crashed homes, and hand them back on recovery. Turn on **read repair** to see stale replicas fixed by reads. **Simulation.**",
    ),
  },
  internals: md(
    "### Multi-leader",
    "Each leader accepts writes locally and forwards them to the others. Typical uses: **multi-region** deployments (a leader per region, so writes are local), **offline clients** (each device is a leader that syncs later: calendars, notes, CouchDB-style sync), and **collaborative editing**.",
    "- **Topologies**: circular and star topologies forward writes through intermediate leaders, so one failed node can break propagation; **all-to-all** is more robust but messages can overtake each other, so an update may arrive before the insert it modifies. Version vectors let a leader detect and hold such out-of-order writes.\n- **Conflicts** are inevitable when two leaders modify the same record concurrently. Options: **avoid** them by routing all writes for a record to its home leader (a user's home region), **converge** them by LWW (losing data), **merge** them with CRDTs or application logic, or **record** them for later resolution.\n- **Constraints** such as uniqueness cannot be checked locally: two regions can both accept username `ana`.",
    "### Leaderless (Dynamo-style)",
    "- The key's **N** home replicas are found on a hash ring (`b4-repl-consistent-hashing`). A **coordinator** (any node, or a smart client) sends the write to all N and reports success after **W** acknowledgements. Reads ask the replicas and wait for **R** replies, returning the newest version (or all concurrent versions).\n- With **R + W > N**, read and write sets overlap, so a read normally sees the latest acknowledged write. It is not linearizability: concurrent reads and writes, partially failed writes and sloppy quorums all break the simple overlap argument.\n- **Read repair**: when a read sees a replica with an older version, the coordinator writes the newer version back to it. Data that is rarely read stays stale.\n- **Anti-entropy**: a background process compares replicas and copies missing data. Comparing every key is too expensive, so Dynamo and Cassandra compare **Merkle trees**: hashes of key ranges arranged in a tree. Equal roots mean equal data; otherwise descend only into the subtrees whose hashes differ.\n- **Sloppy quorum and hinted handoff**: if some home replicas are unreachable, the coordinator writes to the next healthy nodes on the ring, which store the data with a **hint** (\"this belongs to node C\") and hand it over when C returns. Writes stay available, but the W acknowledgements may come from nodes a later read will not ask, so R + W > N no longer guarantees overlap until handoff completes.",
    "### Concurrent writes in leaderless stores",
    "Two clients writing the same key through different coordinators produce concurrent versions. Dynamo attached **vector clocks** to each version and returned siblings to the client; Riak uses dotted version vectors; Cassandra uses per-cell **LWW timestamps**, which means concurrent writes to the same cell silently keep only one value. Whatever the store does, the application must know which it is.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Two regions, each with a writable leader',
        design: {
          nodes: [
            { id: 'eu', kind: 'client', label: 'EU users', x: 80, y: 170 },
            { id: 'us', kind: 'client', label: 'US users', x: 80, y: 430 },
            { id: 'apiEu', kind: 'go-service', label: 'API eu', x: 320, y: 170, replicas: 3 },
            { id: 'apiUs', kind: 'go-service', label: 'API us', x: 320, y: 430, replicas: 3 },
            { id: 'dbEu', kind: 'postgres', label: 'Leader eu', x: 620, y: 170, replicas: 2, config: { home: 'users with region=eu' } },
            { id: 'dbUs', kind: 'postgres', label: 'Leader us', x: 620, y: 430, replicas: 2, config: { home: 'users with region=us' } },
            { id: 'mon', kind: 'monitoring', label: 'Conflict + lag metrics', x: 880, y: 300 },
          ],
          edges: [
            { id: 'e1', from: 'eu', to: 'apiEu', protocol: 'https' },
            { id: 'e2', from: 'us', to: 'apiUs', protocol: 'https' },
            { id: 'e3', from: 'apiEu', to: 'dbEu', protocol: 'sql' },
            { id: 'e4', from: 'apiUs', to: 'dbUs', protocol: 'sql' },
            { id: 'e5', from: 'dbEu', to: 'dbUs', protocol: 'tcp', async: true, label: 'bidirectional replication' },
            { id: 'e6', from: 'apiUs', to: 'dbEu', protocol: 'sql', label: 'writes for EU-homed users' },
            { id: 'e7', from: 'dbEu', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'f1', name: 'Conflict avoidance by home region',
              steps: [
                { edge: 'e2', note: 'A US-homed user edits their profile.' },
                { edge: 'e4', note: 'Written to the local leader: low latency.' },
                { edge: 'e5', note: 'Replicated asynchronously to the EU leader for local reads there.' },
                { edge: 'e2', note: 'An EU-homed user, travelling in the US, edits their profile.' },
                { edge: 'e6', note: 'Routed to their home leader in the EU, so all writes to one record go through one leader and cannot conflict. It costs a cross-region trip for travellers.' },
                { edge: 'e7', note: 'Conflicts that still happen (e.g. after a home-region change) are counted, not hidden.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Multi-leader with conflict avoidance: every record has one home leader, so concurrent writes to the same record are rare. The design breaks down only when the home changes or a region fails over, which is exactly when conflicts must be detected and resolved.",
    ),
  },
  tradeoffs: md(
    "- **Single leader**: simplest; no write conflicts; write latency and availability depend on one node and its region.\n- **Multi-leader**: local writes in every region and tolerance of inter-region partitions; requires a conflict strategy for every table, and constraints (uniqueness, foreign keys) become hard. Often used only between regions, with single leader inside each.\n- **Leaderless with strict quorums**: no failover step at all, tunable per request; still stale reads at edges and LWW or siblings for concurrent writes; operational work (repair, compaction) is constant.\n- **Sloppy quorums**: higher write availability during node failures, weaker read guarantees until hinted handoff completes.\n- **Read repair vs anti-entropy**: read repair is cheap and immediate for hot keys; anti-entropy covers cold keys at the cost of background I/O. Most stores use both.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"crypto/sha256"
	"fmt"
	"hash/fnv"
	"maps"
	"slices"
)

const buckets = 4

type Replica struct {
	name string
	data map[string]string
}

func bucket(key string) int {
	h := fnv.New32a()
	h.Write([]byte(key))
	return int(h.Sum32() % buckets)
}

// leaves hashes each bucket's sorted key=value pairs; root hashes the leaves.
func (r *Replica) tree() (root [32]byte, leaves [buckets][32]byte) {
	var parts [buckets][]byte
	for _, k := range slices.Sorted(maps.Keys(r.data)) {
		b := bucket(k)
		parts[b] = fmt.Appendf(parts[b], "%s=%s;", k, r.data[k])
	}
	var all []byte
	for i := range leaves {
		leaves[i] = sha256.Sum256(parts[i])
		all = append(all, leaves[i][:]...)
	}
	return sha256.Sum256(all), leaves
}

// sync compares trees top-down and copies only the keys in differing buckets.
// Conflict rule for the demo: the lexicographically larger value wins.
func sync(a, b *Replica) {
	ra, la := a.tree()
	rb, lb := b.tree()
	if ra == rb {
		fmt.Println("roots equal: nothing to do")
		return
	}
	for i := range buckets {
		if la[i] == lb[i] {
			continue
		}
		fmt.Printf("bucket %d differs:", i)
		keys := map[string]bool{}
		for k := range a.data {
			if bucket(k) == i {
				keys[k] = true
			}
		}
		for k := range b.data {
			if bucket(k) == i {
				keys[k] = true
			}
		}
		for _, k := range slices.Sorted(maps.Keys(keys)) {
			va, vb := a.data[k], b.data[k]
			if va != vb {
				w := max(va, vb)
				a.data[k], b.data[k] = w, w
				fmt.Printf(" %s->%s", k, w)
			}
		}
		fmt.Println()
	}
}

func main() {
	a := &Replica{"A", map[string]string{}}
	b := &Replica{"B", map[string]string{}}
	for i := range 12 {
		k := fmt.Sprintf("user:%d", i)
		a.data[k], b.data[k] = "v1", "v1"
	}
	a.data["user:3"] = "v2" // B missed this write
	b.data["user:7"] = "v2" // A missed this one
	b.data["user:12"] = "v1" // a key only B has

	sync(a, b)
	sync(a, b)
	ra, _ := a.tree()
	rb, _ := b.tree()
	fmt.Println("converged:", ra == rb, "keys:", len(a.data), len(b.data))
}`,
    expectedOutput: `bucket 1 differs: user:3->v2 user:7->v2
bucket 3 differs: user:12->v1
roots equal: nothing to do
converged: true keys: 13 13`,
  },
  walkthrough: [
    { lines: [11, 22], text: "Keys are spread over a fixed number of buckets by hashing (FNV-1a here). Real stores use the token ranges each replica owns and trees many levels deep." },
    { lines: [24, 37], text: "`tree` builds a two-level Merkle tree: each leaf is a SHA-256 over its bucket's sorted `key=value` pairs, and the root is a hash over all leaves. Sorting makes the hash independent of map iteration order." },
    { lines: [39, 47], text: "Comparing roots costs one hash exchange. If they match, the replicas hold identical data and nothing else is sent." },
    { lines: [48, 74], text: "Otherwise only buckets whose leaf hashes differ are examined key by key. The demo resolves differences by taking the larger value; a real store would compare versions (timestamps or vector clocks) and would need tombstones to propagate deletes." },
    { lines: [76, 85], text: "Two replicas with 12 shared keys, each missing a different update, plus a key only B has." },
    { lines: [87, 91], text: "The first sync examines only buckets 1 and 3 and repairs three keys; the second finds equal roots immediately. With millions of keys, a few hash comparisons replace a full scan." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'quorum', nodes: 5 } },
    instructions: md(
      "Trade write availability against read freshness. **Simulation**: a single writer assigns versions, so \"newest\" is well defined.",
      "1. N=5, W=3, R=3. Play. **Expect:** no stale reads; the banner says W + R > N.\n2. Crash two replicas. **Expect:** still working (3 acks available). Crash a third. **Expect:** writes fail: fewer than W homes can acknowledge. A strict quorum chooses consistency.\n3. Turn on **sloppy quorum + hinted handoff**. **Expect:** writes succeed again, acknowledged by spare nodes holding hints. Now watch reads: can a read of the home replicas be stale even though W + R > N? Why?\n4. Restart the crashed replicas. **Expect:** spares hand their hinted writes back over the next ticks, and stale reads stop.\n5. Set W=1, R=1, raise jitter, and enable **read repair**. **Expect:** stale reads still occur, but replicas that served stale data get fixed by later reads.",
    ),
  },
  production: md(
    "- **Run anti-entropy repair on a schedule** in leaderless stores (Cassandra's `nodetool repair` is the classic example) and before tombstones expire, or deleted data can resurrect from a replica that missed the delete.\n- **Monitor hinted handoff backlog** and replication lag between leaders; a growing backlog means a node or region is effectively missing writes.\n- **Choose consistency per request**: in Cassandra, `LOCAL_QUORUM` keeps quorums within a datacenter for latency while `QUORUM` spans datacenters.\n- **Make conflicts observable**: count siblings, LWW overwrites with near-equal timestamps, and multi-leader conflict resolutions. Unmeasured conflict policies become silent data loss.\n- **Keep clocks synchronized** if the store uses LWW timestamps (Cassandra, DynamoDB global tables in their default mode); skew decides which concurrent write survives.",
  ),
  mistakes: [
    {
      title: 'Assuming R + W > N gives linearizability',
      explanation: "Quorum overlap guarantees that a read set intersects the latest **completed** write set, under strict quorums. It does not order concurrent reads (one may see the new value and a later one the old), does not handle a write that failed after reaching some replicas, and does not survive sloppy quorums. Linearizable operations need extra rounds (read repair before returning) or consensus.",
    },
    {
      title: 'Writing to any leader without a conflict strategy',
      explanation: "Enabling bidirectional replication between two PostgreSQL or MySQL primaries without deciding how conflicts are handled leads to replication errors, divergence or silent LWW overwrites. Decide per table: avoid (home leader), converge (LWW where loss is acceptable), or merge (CRDT/application).",
    },
    {
      title: 'Deleting by removing the key',
      wrong: `delete(replica.data, key) // gone locally`,
      right: `replica.data[key] = Value{Deleted: true, Version: v} // tombstone, replicated like a write`,
      explanation: "If a delete simply removes the key, anti-entropy sees \"replica B has it, A does not\" and copies it back: the delete is undone. Deletes must be replicated as tombstones with versions, kept until every replica has them.",
    },
  ],
  bestPractices: [
    "Use multi-leader only where local writes or offline operation are required, and pick a conflict strategy per data type.",
    "Prefer conflict avoidance (a home leader per record) before conflict resolution.",
    "In leaderless stores, combine read repair with scheduled anti-entropy.",
    "Treat sloppy quorums as an availability feature that weakens read guarantees.",
    "Replicate deletes as tombstones and repair before tombstones are purged.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "N = 3, W = 2, R = 2 with a **sloppy** quorum. Two home replicas are down, so the write is acknowledged by one home replica and one spare. The down replicas recover before hinted handoff runs, and the read asks the three homes, getting replies from the two that just recovered. What happens?",
      options: [
        'The read is guaranteed to see the write because R + W > N',
        'The read can miss the write: its two replies come from replicas that never received it',
        'The read fails because a spare holds the data',
        'The write is rolled back',
      ],
      answer: 1,
      explanation: "The write set (home 1 + spare) and the read set (the two recovered homes) do not overlap. Sloppy quorums keep writes available at the cost of the overlap guarantee until handoff completes.",
    },
    {
      kind: 'mcq',
      prompt: "Why do Dynamo-style stores compare Merkle trees instead of exchanging all keys during anti-entropy?",
      options: [
        'Merkle trees encrypt the data in transit',
        'Equal hashes let replicas skip whole key ranges, so only differing ranges are transferred',
        'Merkle trees resolve conflicts automatically',
        'They are required for read repair',
      ],
      answer: 1,
      explanation: "If two subtrees have equal hashes their contents are (with overwhelming probability) equal, so the comparison descends only into ranges that differ, transferring data proportional to the difference, not the dataset.",
    },
    {
      kind: 'mcq',
      prompt: "A multi-leader setup routes every write for a user's record to the leader in that user's home region. What does this achieve?",
      options: [
        'Linearizable reads in every region',
        'Conflict avoidance: concurrent writes to one record go through one leader',
        'Zero replication lag',
        'Automatic uniqueness checks across regions',
      ],
      answer: 1,
      explanation: "One record, one writer. Reads elsewhere can still be stale (async replication), and conflicts reappear if the home changes or a region fails over.",
    },
    {
      kind: 'predict',
      prompt: "A replica's anti-entropy compares bucket hashes. Which buckets does it need to inspect key by key?",
      code: `package main

import "fmt"

func main() {
	a := []string{"9f", "11", "c3", "7a"}
	b := []string{"9f", "12", "c3", "7b"}
	for i := range a {
		if a[i] != b[i] {
			fmt.Print(i, " ")
		}
	}
	fmt.Println()
}`,
      answer: `1 3`,
      explanation: "Buckets 0 and 2 have equal hashes and are skipped; only buckets 1 and 3 differ.",
    },
  ],
  exercises: [
    {
      id: 'b4-sloppy-quorum-targets',
      title: 'Sloppy quorum targets with hints',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Targets(ring []string, start, n int, up map[string]bool) []Target`.",
        "The key's **home** replicas are the `n` consecutive nodes on the ring starting at index `start` (wrapping around). Return one `Target` per home, in order:",
        "- if the home is up: `Target{Node: home}`;\n- if it is down: the next **up** node on the ring **after the n homes** (continuing around, wrapping, never one of the homes and never a spare already used), with `HintFor` set to the home it stands in for;\n- if no spare is left, leave that home out.",
      ),
      starter: `package main

import "fmt"

type Target struct {
	Node    string
	HintFor string // "" for a home replica
}

// Targets returns where a write should go under a sloppy quorum.
func Targets(ring []string, start, n int, up map[string]bool) []Target {
	var out []Target
	for i := 0; i < n; i++ {
		out = append(out, Target{Node: ring[(start+i)%len(ring)]})
	}
	return out
}

func main() {
	ring := []string{"A", "B", "C", "D", "E"}
	up := map[string]bool{"A": true, "B": false, "C": true, "D": true, "E": true}
	fmt.Println(Targets(ring, 0, 3, up))
}`,
      solution: `package main

import "fmt"

type Target struct {
	Node    string
	HintFor string // "" for a home replica
}

// Targets returns where a write should go under a sloppy quorum.
func Targets(ring []string, start, n int, up map[string]bool) []Target {
	var out []Target
	next := n // offset of the next candidate spare, counted from start
	for i := 0; i < n; i++ {
		home := ring[(start+i)%len(ring)]
		if up[home] {
			out = append(out, Target{Node: home})
			continue
		}
		for next < len(ring) && !up[ring[(start+next)%len(ring)]] {
			next++
		}
		if next < len(ring) {
			out = append(out, Target{Node: ring[(start+next)%len(ring)], HintFor: home})
			next++
		}
	}
	return out
}

func main() {
	ring := []string{"A", "B", "C", "D", "E"}
	up := map[string]bool{"A": true, "B": false, "C": true, "D": true, "E": true}
	fmt.Println(Targets(ring, 0, 3, up))
}`,
      hints: [
        "Spares are the ring positions start+n, start+n+1, … up to start+len(ring)−1 (mod len(ring)).",
        "Keep one cursor over the spare positions so each spare is used at most once.",
        "Skip spares that are down; stop when the cursor has covered the whole ring.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"reflect"
	"testing"
)

var ring = []string{"A", "B", "C", "D", "E", "F"}

func allUp() map[string]bool {
	m := map[string]bool{}
	for _, n := range ring {
		m[n] = true
	}
	return m
}

func TestAllUp(t *testing.T) {
	got := Targets(ring, 4, 3, allUp())
	want := []Target{{"E", ""}, {"F", ""}, {"A", ""}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestOneDown(t *testing.T) {
	up := allUp()
	up["B"] = false
	got := Targets(ring, 0, 3, up)
	want := []Target{{"A", ""}, {"D", "B"}, {"C", ""}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestSkipDownSpares(t *testing.T) {
	up := allUp()
	up["A"], up["C"], up["D"] = false, false, false
	got := Targets(ring, 0, 3, up)
	want := []Target{{"E", "A"}, {"B", ""}, {"F", "C"}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestWrapAndExhaust(t *testing.T) {
	up := allUp()
	up["E"], up["F"], up["A"], up["B"] = false, false, false, false
	got := Targets(ring, 4, 3, up) // homes E F A, spares B C D
	want := []Target{{"C", "E"}, {"D", "F"}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}` },
      expectedOutputDescription: "All four tests pass: all homes up, one substitution, skipped dead spares, and running out of spares.",
    },
  ],
  realWorld: md(
    "- **Amazon's Dynamo paper** introduced the combination of consistent hashing, sloppy quorums, hinted handoff, vector clocks and Merkle-tree anti-entropy ([Dynamo, SOSP 2007](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)).\n- **Apache Cassandra** documents its Dynamo-derived design: replication on a token ring, tunable consistency levels, hinted handoff and repair ([Cassandra: Dynamo](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html)).\n- **DynamoDB global tables** replicate a table across Regions with every replica accepting writes ([Global tables](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GlobalTables.html)); read the documentation for how concurrent writes to the same item are reconciled in the mode you choose.",
  ),
  goConnection: {
    lessons: ['l2-maps', 'l3-iterators', 'l4-fan-out-fan-in', 'l4-errgroup-semaphore', 'l7-distributed-consistency'],
    note: md(
      "A leaderless coordinator in Go is a fan-out (`l4-fan-out-fan-in`): send the write to N replicas in goroutines, collect acknowledgements from a channel, and return once W arrive or the context deadline passes, leaving the rest to finish in the background. `l7-distributed-consistency` discusses choosing consistency from Go services. The Merkle example uses `crypto/sha256`, `hash/fnv` and sorted map keys (`l3-iterators`) to stay deterministic.",
    ),
  },
  summary: [
    "Multi-leader and leaderless replication remove the single write path, buying latency and availability with concurrent-write conflicts.",
    "Multi-leader needs a conflict strategy per data type: avoid (home leader), converge (LWW), or merge (CRDT/application).",
    "Leaderless stores write to N, wait for W, read R; R + W > N gives overlap under strict quorums, not linearizability.",
    "Read repair fixes hot keys, Merkle-tree anti-entropy fixes the rest, tombstones make deletes stick.",
    "Sloppy quorums keep writes available during failures but break the overlap guarantee until hinted handoff completes.",
  ],
  furtherReading: [
    { title: 'DeCandia et al.: Dynamo (SOSP 2007)', url: 'https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf', kind: 'spec' },
    { title: 'Apache Cassandra: Dynamo architecture', url: 'https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html', kind: 'official' },
    { title: 'Amazon DynamoDB global tables', url: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GlobalTables.html', kind: 'official' },
    { title: 'Designing Data-Intensive Applications (Kleppmann), chapter 5', url: 'https://dataintensive.net/', kind: 'book' },
  ],
  thinking: {
    model: 'With one leader, there is one place that decides the order of writes. Remove it and every replica can say yes, which buys latency and availability, but now two yeses can contradict each other. Every design in this space is a plan for what to do when they do.',
    questions: [
      'Why do we need more than one write path: multi-region latency, offline clients, or availability during failures?',
      'For each data type, how are conflicting concurrent writes resolved?',
      'With N, W and R chosen, what overlap do we get, and what does it not guarantee?',
      'During a failure, are we using sloppy quorums, and what does that do to the overlap?',
      'How do replicas that missed writes catch up: read repair, anti-entropy, hinted handoff?',
    ],
    approach: [
      'Start from the requirement that rules out a single leader; if there is none, keep one leader.',
      'Avoid conflicts where possible by giving each record a home leader or region.',
      'For data that can still conflict, pick a strategy per type: LWW, siblings or a CRDT.',
      'For leaderless stores, choose N, W and R from the read and write latency you need, and remember R + W > N gives overlap, not linearizability.',
      'Plan repair: read repair for hot keys, Merkle-tree anti-entropy for cold ones, tombstones for deletes.',
    ],
    rulesOfThumb: [
      'Multi-leader across regions is common; multi-leader inside one data centre rarely pays off.',
      'A common choice is N = 3, W = 2, R = 2; lower W or R trades consistency for latency.',
      'Deletes need tombstones, or an out-of-date replica will bring the data back.',
      'Sloppy quorums keep writes flowing but readers may miss them until hinted handoff finishes.',
    ],
    misconceptions: [
      { myth: 'R + W > N makes a leaderless store strongly consistent.', reality: 'Concurrent writes, sloppy quorums and partial failures still allow stale or out-of-order reads; it is not linearizable.' },
    ],
    models: ['coordination-is-expensive', 'name-the-tradeoff', 'what-if-it-fails'],
  },
}
