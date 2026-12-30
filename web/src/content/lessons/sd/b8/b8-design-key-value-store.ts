import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-design-key-value-store',
  moduleId: 'b8-m2-foundational-designs',
  title: 'Designing a distributed key-value store',
  minutes: 24,
  glossary: ['sd-key-value-store', 'sd-consistent-hashing', 'sd-quorum', 'sd-sloppy-quorum', 'sd-hinted-handoff', 'sd-read-repair', 'sd-anti-entropy', 'sd-merkle-tree'],
  objectives: [
    'Turn "design a key-value store" into explicit requirements, including the consistency and availability targets that drive everything else',
    'Partition keys with consistent hashing and virtual nodes, and place N replicas on a preference list',
    'Reason about tunable consistency with N, R and W, and what R + W > N does and does not guarantee',
    'Handle temporary and permanent failures with hinted handoff, read repair and anti-entropy',
    'Implement a hash ring, quorum writes and read repair in Go',
  ],
  skills: ['system-design', 'distributed', 'databases'],
  intro: md(
    "A key-value store has the smallest possible API: `put(key, value)` and `get(key)`. That is exactly why it is a classic design problem. With no joins, no query planner and no schema to hide behind, all the difficulty is in the distributed part: where does a key live, how many copies are there, what happens when a machine is slow or gone, and what does a reader see while copies disagree?",
    "This lesson designs a **leaderless, Dynamo-style** store, the family described in Amazon's 2007 Dynamo paper and used, with variations, by Cassandra and Riak. It is a good teaching design because every mechanism (consistent hashing, quorums, hinted handoff, read repair, Merkle-tree anti-entropy, gossip) exists to answer one specific failure. We will also compare it with the main alternative: **leader-based** replication per partition (the approach of most relational databases, and of stores built on Raft).",
    "It applies the method from `b8-sd-method` and builds on the B4 lessons on replication, quorums and consistent hashing. You will finish by implementing the ring and quorum logic in Go.",
  ),
  analogy: md(
    "Think of a library that keeps three copies of every book in three different branches, chosen by the first letters of the title. To lend a book (a read), you phone enough branches to be sure at least one has the latest edition; to receive a new edition (a write), enough branches must confirm they shelved it. If one branch is closed for the day, a neighbouring branch holds its copy with a sticky note saying \"give this to branch C when it reopens\" (**hinted handoff**). Once a week the branches compare inventories and fix differences (**anti-entropy**). Nobody is in charge, so no single closure stops the library, but on any given day two branches may briefly disagree.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'quorum', nodes: 3 } },
    caption: md(
      "Quorum reads and writes in the distributed-systems simulator. Set N = 3 and try R = W = 2: every read quorum shares at least one replica with every write quorum, so a read sees the latest acknowledged write. Then try R = W = 1: faster and more available, but a read can land on a replica the write never reached. A simulation of the general model, not of any particular database.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concept', props: { concept: 'consistent-hashing' } },
      caption: md(
        "Partitioning with consistent hashing. Add and remove nodes and watch how few keys move compared with `hash(key) % n`. Virtual nodes give each physical machine many small arcs of the ring, which evens out load and lets a new machine take a little from everyone.",
      ),
    },
    {
      spec: { kind: 'dist', props: { experiment: 'leader-follower', nodes: 3 } },
      caption: md(
        "The main alternative: one leader per partition orders all writes and followers copy its log. Kill the leader and watch writes stop until a new one is elected. Compare this with the leaderless quorum above: simpler reasoning about order, less availability during failover.",
      ),
    },
  ],
  internals: md(
    "### The mechanisms, each answering one problem",
    "- **Where does a key live? Consistent hashing.** Hash the key onto a ring of 2^32 (or 2^64, 2^128) positions; the key belongs to the first node clockwise. Adding or removing a node only moves the keys on its arcs, about 1/n of the data, instead of nearly all of it as `hash % n` would. Each physical node owns many **virtual nodes** (tokens), so load is even and a failed node's work spreads across many survivors.\n- **How many copies? The preference list.** Keep walking clockwise past the owner and take the first **N distinct physical nodes** (N = 3 is typical). Skipping duplicates matters: with virtual nodes, the next few positions may belong to the same machine, and three copies on one machine is one copy. Production systems also skip nodes in the same rack or availability zone.\n- **When is a write done? W of N acknowledgements.** The coordinator (any node, or a partition-aware client) sends the write to all N replicas and replies once W have acknowledged. A read asks replicas and returns once R have answered. With **R + W > N**, every read quorum overlaps every write quorum in at least one replica.\n- **Which value wins? Versions.** Each write carries a version. The simplest is a timestamp with **last-write-wins** (Cassandra's default per cell); it silently drops one of two concurrent writes and trusts clocks. Dynamo used **vector clocks** to detect concurrent writes and return both siblings to the application to merge (the shopping-cart example in the paper). CRDTs are a third option that merge automatically for specific data types.\n- **A replica is down for a minute: hinted handoff.** In a *sloppy quorum*, the write goes to the next healthy node on the ring with a hint naming the intended owner; it is forwarded when the owner returns. This keeps writes available, at the cost that W acks may not all be on the key's real replicas.\n- **A replica missed writes: read repair and anti-entropy.** On read, the coordinator compares versions and writes the newest back to stale replicas. For data that is never read, a background process compares replicas using **Merkle trees** (hash trees over key ranges) so only differing ranges are transferred.\n- **Who is in the cluster? Gossip.** Nodes exchange membership and heartbeat state with a few random peers every second, so ring changes and failure suspicions spread in O(log n) rounds without a central registry.",
    "### What R + W > N does not give you",
    "Overlap is necessary for reading your latest write, not sufficient for linearizability. Sloppy quorums break the overlap (the W acks may be on stand-in nodes), last-write-wins with skewed clocks can order writes wrongly, and a write that reached fewer than W replicas is reported as failed but is **not rolled back**, so later reads may or may not see it. If you need linearizable compare-and-set, you need consensus (Raft/Paxos) for that key; Cassandra, for example, offers Paxos-based lightweight transactions separately from its quorum reads and writes.",
  ),
  deepDive: md(
    "### Worked design (the method, step by step)",
    "**1. Requirements.** Functional: `put(key, value)`, `get(key)`, `delete(key)`; values up to ~100 KB; keys are opaque strings. Non-functional: always writable (a shopping cart or session store must accept writes during failures); p99 under ~10 ms inside one region; scales horizontally by adding machines; survives the loss of a whole node (and ideally a whole availability zone); tunable consistency per request. Out of scope: range scans, secondary indexes, multi-key transactions.",
    "**2. Estimates** (assumptions stated): 1 billion keys × 10 KB average ≈ 10 TB of logical data; × 3 replicas = 30 TB. With ~2 TB of usable SSD per node and 50% headroom for compaction and growth, that is about 30 nodes. Traffic 100K reads/s and 20K writes/s at peak; spread over 30 nodes and multiplied by N = 3 replicas per operation, each node handles about 10K replica reads/s (with R = 2, ~6.7K) and 2K replica writes/s, comfortably within one SSD-backed node's range for small values. Conclusion: the design is driven by **data size and availability**, not by any single hot code path.",
    "**3. API.**",
    fence(`PUT    /kv/{key}   body: value        header: Consistency: ONE | QUORUM | ALL
                    → 204, header: Version: <opaque context>
GET    /kv/{key}   header: Consistency     → 200 value, Version   (or 300 with siblings
                                                                   if concurrent versions exist)
DELETE /kv/{key}   → 204   (writes a tombstone, removed later by compaction)`, 'text'),
    "In practice this is a binary protocol (gRPC or a custom one) used through a client library, not public HTTP, but the shape is the same: a per-request consistency level and an opaque version context the client passes back on its next write so the store can detect concurrent updates.",
    "**4. Data model.** Per node: a log-structured merge tree (LSM) on local SSD. Writes go to a commit log and an in-memory table, are flushed to immutable sorted files, and compacted in the background (`b3-idx-lsm-trees`). Each stored entry is `key → (value | tombstone, version)`. Tombstones are kept for a grace period longer than the longest expected outage, otherwise a replica that missed the delete would resurrect the value during repair.",
    "**5. High-level design.** See the architecture diagram: applications reach a coordinator (any node can coordinate; drawn separately for clarity), which hashes the key, finds the preference list and fans out to N storage nodes in parallel. Gossip keeps membership; an anti-entropy job reconciles replicas in the background.",
    "**6. Deep dives.** *Partitioning*: random tokens per node vs a fixed number of equal partitions (Dynamo's later strategy, also used by Riak) that are reassigned whole when nodes join; fixed partitions make rebalancing and Merkle trees simpler. *Consistency levels*: ONE for session caches, QUORUM for most data, ALL almost never (one slow replica stalls every request). *Conflicts*: last-write-wins is simple and loses data under concurrency; siblings push merging to the application. *Membership*: adding a node streams the ranges it takes over from existing replicas before it serves reads.",
    "**7. Bottlenecks and failures.** A **hot key** lives on only N nodes, so consistent hashing does not spread it: cache it in the client, or split it (`key#0..key#7`) if writes are the problem. A **slow** replica is worse than a dead one: coordinators should send to all N and reply on the first R/W (tail latency hedging), and use a timeout per replica. **Large values** block compaction and network: cap them, put blobs in object storage and store a pointer. Losing a node permanently triggers re-replication of its ranges from survivors, which competes with live traffic; throttle it.",
    "**8. Trade-offs and the alternative.** A **leader-per-partition** design (each partition is a Raft group; reads and writes go through its leader) gives linearizable reads and compare-and-set and avoids conflicts entirely, but a partition is unavailable for writes during leader election, and cross-zone write latency is paid on every write. The leaderless design stays writable during failures and partitions and has no failover step, but it pushes conflict handling and \"maybe stale\" reads onto applications. Choose by asking whether lost or reordered concurrent writes are acceptable for your data.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Leaderless key-value store: coordinator, N = 3 replicas, gossip and anti-entropy',
        design: {
          nodes: [
            { id: 'app', kind: 'client', label: 'Application services', x: 70, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'L4 load balancer', x: 230, y: 300, replicas: 2 },
            { id: 'coord', kind: 'go-service', label: 'Coordinators (any node)', x: 420, y: 300, replicas: 3, config: { routing: 'hash ring, 256 vnodes/node', N: 3, defaultR: 2, defaultW: 2, replicaTimeout: '50ms' } },
            { id: 'na', kind: 'microservice', label: 'Storage node A', x: 680, y: 130, config: { storage: 'LSM on local SSD', zone: 'az-1' } },
            { id: 'nb', kind: 'microservice', label: 'Storage node B', x: 680, y: 300, config: { storage: 'LSM on local SSD', zone: 'az-2' } },
            { id: 'nc', kind: 'microservice', label: 'Storage node C', x: 680, y: 470, config: { storage: 'LSM on local SSD', zone: 'az-3' } },
            { id: 'ae', kind: 'worker', label: 'Anti-entropy repair', x: 900, y: 300, config: { schedule: 'continuous, one range at a time', method: 'Merkle tree per token range' } },
            { id: 'mon', kind: 'monitoring', label: 'Metrics & traces', x: 420, y: 520 },
          ],
          edges: [
            { id: 'a-lb', from: 'app', to: 'lb', protocol: 'tcp', label: 'TLS' },
            { id: 'lb-c', from: 'lb', to: 'coord', protocol: 'tcp' },
            { id: 'c-a', from: 'coord', to: 'na', protocol: 'grpc', label: 'replica write/read' },
            { id: 'c-b', from: 'coord', to: 'nb', protocol: 'grpc' },
            { id: 'c-c', from: 'coord', to: 'nc', protocol: 'grpc' },
            { id: 'a-b', from: 'na', to: 'nb', protocol: 'grpc', async: true, label: 'gossip / hinted handoff' },
            { id: 'b-c', from: 'nb', to: 'nc', protocol: 'grpc', async: true, label: 'gossip / hinted handoff' },
            { id: 'ae-a', from: 'ae', to: 'na', protocol: 'grpc', label: 'compare Merkle trees' },
            { id: 'ae-b', from: 'ae', to: 'nb', protocol: 'grpc' },
            { id: 'ae-c', from: 'ae', to: 'nc', protocol: 'grpc' },
            { id: 'c-m', from: 'coord', to: 'mon', protocol: 'otlp', async: true },
            { id: 'ae-m', from: 'ae', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'put', name: 'put(key) with W = 2', steps: [
                { edge: 'a-lb', note: 'PUT user:42' },
                { edge: 'lb-c' },
                { edge: 'c-a', note: 'hash(user:42) → preference list [A, B, C]; send to all three in parallel' },
                { edge: 'c-a', reverse: true, note: 'ack 1' },
                { edge: 'c-b' },
                { edge: 'c-b', reverse: true, note: 'ack 2: W reached, the reply can go now' },
                { edge: 'c-c', note: 'C was sent the write at the same time' },
                { edge: 'c-c', reverse: true, note: 'late ack: not waited for (a missed write is fixed by hinted handoff or repair)' },
                { edge: 'lb-c', reverse: true },
                { edge: 'a-lb', reverse: true, note: '204, version context' },
              ],
            },
            {
              id: 'get', name: 'get(key) with R = 2 and read repair', steps: [
                { edge: 'a-lb', note: 'GET user:42' },
                { edge: 'lb-c' },
                { edge: 'c-a', note: 'ask replicas' },
                { edge: 'c-a', reverse: true, note: 'v1 (stale)' },
                { edge: 'c-b' },
                { edge: 'c-b', reverse: true, note: 'v2: newest wins' },
                { edge: 'c-a', note: 'read repair: write v2 back to A (many stores do this after replying)' },
                { edge: 'c-a', reverse: true },
                { edge: 'lb-c', reverse: true },
                { edge: 'a-lb', reverse: true, note: '200 v2' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Applications reach any coordinator; the coordinator hashes the key and fans out to its N = 3 replicas, which sit in different zones. There is no leader and no single node whose failure stops writes. Play both flows: the write returns after W = 2 acks, the read after R = 2 answers, and the read repairs the stale replica it noticed. Gossip and hinted handoff are asynchronous peer traffic; anti-entropy fixes what reads never touch. In a real cluster every node runs both the coordinator and storage roles.",
    ),
  },
  tradeoffs: md(
    "- **Leaderless quorums vs leader per partition.** Leaderless: writable during node failures and partitions (with sloppy quorums), no failover pause, but concurrent writes conflict and must be resolved (LWW loses data; siblings push work to apps). Leader-based (Raft per range): linearizable reads/writes and compare-and-set, simple mental model, but writes pause during elections and every write pays a round trip to a majority.\n- **R and W.** `R = W = QUORUM`: read-your-latest-acknowledged-write in the common case, tolerates one slow node of three. `W = 1, R = 1`: lowest latency and highest availability, stale reads expected. `W = N`: reads can use R = 1, but any single slow replica stalls every write.\n- **Last-write-wins vs vector clocks/siblings vs CRDTs.** LWW is trivial for apps and wrong under concurrent updates or clock skew. Vector clocks detect concurrency exactly but return siblings the app must merge, and the clocks grow with the number of writers. CRDTs merge automatically but only for data types that have a merge (counters, sets, registers).\n- **Random tokens vs fixed partitions.** Random vnode tokens are easy to add; fixed equal partitions make ownership, streaming and Merkle-tree comparison simpler and more predictable.\n- **Build vs buy.** Almost nobody should build this from scratch: managed stores (DynamoDB, Bigtable, Cosmos DB) or open-source ones (Cassandra, ScyllaDB, Riak, FoundationDB, etcd for small metadata) exist. The design exercise teaches you to read their consistency settings correctly.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"hash/fnv"
	"slices"
)

// Ring is a consistent-hash ring with virtual nodes.
type Ring struct {
	points []uint32          // sorted vnode positions
	owner  map[uint32]string // position -> physical node
}

func hash(s string) uint32 {
	h := fnv.New32a()
	h.Write([]byte(s))
	return h.Sum32()
}

func NewRing(nodes []string, vnodes int) *Ring {
	r := &Ring{owner: map[uint32]string{}}
	for _, n := range nodes {
		for v := range vnodes {
			p := hash(fmt.Sprintf("%s#%d", n, v))
			r.points = append(r.points, p)
			r.owner[p] = n
		}
	}
	slices.Sort(r.points)
	return r
}

// PreferenceList walks clockwise from the key and returns the first n
// distinct physical nodes: the replicas responsible for the key.
func (r *Ring) PreferenceList(key string, n int) []string {
	i, _ := slices.BinarySearch(r.points, hash(key))
	var out []string
	for j := 0; len(out) < n && j < len(r.points); j++ {
		node := r.owner[r.points[(i+j)%len(r.points)]]
		if !slices.Contains(out, node) {
			out = append(out, node)
		}
	}
	return out
}

type Versioned struct {
	Value   string
	Version int
}

// Cluster stores each node's data and whether the node is reachable.
type Cluster struct {
	ring *Ring
	data map[string]map[string]Versioned
	down map[string]bool
	N    int
}

// Put writes to every reachable replica; it succeeds with at least w acks.
func (c *Cluster) Put(key, val string, version, w int) bool {
	acks := 0
	for _, node := range c.ring.PreferenceList(key, c.N) {
		if c.down[node] {
			continue
		}
		c.data[node][key] = Versioned{val, version}
		acks++
	}
	return acks >= w
}

// Get asks replicas until it has r answers, returns the newest version and
// repairs any replica that answered with an older one (read repair).
func (c *Cluster) Get(key string, r int) (Versioned, bool) {
	var answered []string
	var best Versioned
	for _, node := range c.ring.PreferenceList(key, c.N) {
		if c.down[node] || len(answered) == r {
			continue
		}
		answered = append(answered, node)
		if v := c.data[node][key]; v.Version > best.Version {
			best = v
		}
	}
	if len(answered) < r {
		return Versioned{}, false
	}
	for _, node := range answered {
		if c.data[node][key].Version < best.Version {
			fmt.Printf("  read repair: %s had v%d, now v%d\\n", node, c.data[node][key].Version, best.Version)
			c.data[node][key] = best
		}
	}
	return best, true
}

func main() {
	nodes := []string{"A", "B", "C", "D", "E"}
	ring := NewRing(nodes, 64)
	for _, k := range []string{"user:42", "cart:7", "session:x"} {
		fmt.Println(k, "->", ring.PreferenceList(k, 3))
	}

	c := &Cluster{ring: ring, data: map[string]map[string]Versioned{}, down: map[string]bool{}, N: 3}
	for _, n := range nodes {
		c.data[n] = map[string]Versioned{}
	}
	const W, R = 2, 2 // R + W > N: every read quorum overlaps every write quorum

	key := "user:42"
	pref := ring.PreferenceList(key, 3)
	fmt.Println("put v1:", c.Put(key, "alice", 1, W))

	c.down[pref[0]] = true // first replica misses the next write
	fmt.Println("put v2 with", pref[0], "down:", c.Put(key, "alice@new", 2, W))
	c.down[pref[0]] = false

	v, ok := c.Get(key, R)
	fmt.Printf("get R=%d: %q v%d ok=%v\\n", R, v.Value, v.Version, ok)

	c.down[pref[1]], c.down[pref[2]] = true, true
	fmt.Println("put v3 with two replicas down:", c.Put(key, "x", 3, W))
}`,
    expectedOutput: `user:42 -> [A C E]
cart:7 -> [D B C]
session:x -> [A E C]
put v1: true
put v2 with A down: true
  read repair: A had v1, now v2
get R=2: "alice@new" v2 ok=true
put v3 with two replicas down: false`,
  },
  walkthrough: [
    { lines: [9, 32], text: "The ring: every physical node is hashed onto the ring 64 times (`A#0`, `A#1`, ...) with FNV-1a, and the positions are sorted. Virtual nodes give each machine many small arcs instead of one big one." },
    { lines: [34, 46], text: "`PreferenceList` binary-searches for the first position at or after the key's hash, then walks clockwise (wrapping with `%`) collecting **distinct** physical nodes until it has N. Skipping duplicates is what stops two virtual nodes of the same machine from counting as two replicas." },
    { lines: [48, 72], text: "`Put` is the coordinator's write: send to every reachable replica in the preference list and report success if at least W acknowledged. A real coordinator does this in parallel with a timeout per replica." },
    { lines: [74, 98], text: "`Get` collects R answers, picks the highest version and writes it back to any replica that answered with an older one: **read repair**. If fewer than R replicas are reachable, the read fails rather than return something it cannot vouch for." },
    { lines: [100, 110], text: "Five nodes, 64 virtual nodes each, N = 3. Each key gets three distinct nodes; different keys get different sets, which is how load spreads." },
    { lines: [111, 122], text: "R = W = 2 with N = 3. The first replica is down during the v2 write, which still succeeds with two acks. When it is back, the read happens to ask it (stale v1) and one up-to-date replica; the overlap guarantees at least one has v2, so the read returns v2 and repairs A." },
    { lines: [124, 125], text: "With two of three replicas down, the write gets one ack and **reports failure**, but it was still applied on the one reachable replica and is not rolled back. A later quorum read may or may not return it. This is the reason quorums alone do not give linearizability." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'quorum', nodes: 5 } },
    instructions: md(
      "**Simulation: quorums under failure.**",
      "1. With N = 5, set W = 3 and R = 3. Write x = 1. Partition two nodes away and write x = 2. Does the write succeed? Read from the majority side, then from a node in the minority: what does each see and why?\n2. Now set W = 1, R = 1 and repeat. Which reads return the old value? How often would that happen with random replica choice?\n3. Heal the partition. Which mechanism in a real store (read repair, hinted handoff, anti-entropy) would bring the minority up to date, and which one fixes a key that is never read again?",
      "**Try it in Go:** in the example, set `W, R = 1, 1` and take the *second* replica down instead of the first during the v2 write. Does the read still return v2? Then change the read to ask the replicas in a different order. The result now depends on which replica answers first, which is exactly the stale read R + W > N prevents.",
    ),
  },
  production: md(
    "- **Monitor per-replica latency and pending hints**: a growing hint backlog means a node has been down longer than handoff was designed for; run a full repair when it returns.\n- **Run repair regularly** (anti-entropy) within the tombstone grace period, or deleted data comes back.\n- **Place replicas across failure domains** (racks, zones). The ring must know topology, not just node ids.\n- **Capacity**: keep disk usage well below full; LSM compaction needs temporary space, and re-replicating a lost node's data needs headroom on the survivors.\n- **Clock sync** (NTP/PTP) matters if you use last-write-wins; alert on skew.\n- **Client libraries** should be token-aware (send to a replica directly, saving a hop), use per-request timeouts, and retry only idempotent operations.\n- **Security**: TLS between clients and nodes and between nodes, authentication per keyspace, and encryption at rest for the SSDs.",
  ),
  mistakes: [
    {
      title: 'Using hash(key) % n for placement',
      wrong: `node := nodes[hash(key)%uint32(len(nodes))]`,
      right: `node := ring.PreferenceList(key, 1)[0] // consistent hashing`,
      explanation: "With modulo placement, changing n from 5 to 6 moves about 5/6 of all keys, which means a full reshuffle of terabytes every time the cluster grows or a node dies. Consistent hashing moves only the keys on the arcs that changed hands.",
    },
    {
      title: 'Counting virtual nodes as replicas',
      explanation: "Taking the next N *positions* on the ring instead of the next N *distinct physical nodes* (and distinct zones) can put two or three copies on the same machine. The data looks replicated in tests and is lost when that machine dies.",
    },
    {
      title: 'Believing R + W > N means strong consistency',
      explanation: "Overlap only helps when the W acks really are on the key's home replicas and versions are ordered correctly. Sloppy quorums, last-write-wins with clock skew, and failed-but-partially-applied writes all produce reads that are not linearizable. Use consensus for operations like compare-and-set or uniqueness.",
    },
    {
      title: 'Deleting by removing the key',
      explanation: "If a replica that missed the delete later takes part in repair, the value it still holds looks like a write the others are missing, and the deleted data comes back. Deletes must write a tombstone that outlives the longest outage and repair cycle.",
    },
  ],
  bestPractices: [
    "Start from requirements: if you need multi-key transactions or linearizable updates, a leaderless store is the wrong base.",
    "Use virtual nodes (or fixed partitions) and zone-aware replica placement.",
    "Default to QUORUM reads and writes; justify ONE or ALL per use case.",
    "Pick a conflict strategy deliberately and document what is lost under concurrent writes.",
    "Combine read repair (cheap, for hot data) with scheduled anti-entropy (for everything else).",
    "Keep values small and put blobs in object storage.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'With N = 3 replicas, which (R, W) combinations guarantee that every read quorum overlaps every write quorum?',
      code: `package main

import "fmt"

func main() {
	n := 3
	for _, c := range [][2]int{{1, 1}, {2, 2}, {1, 3}, {2, 1}} {
		r, w := c[0], c[1]
		fmt.Printf("R=%d W=%d overlap=%v\\n", r, w, r+w > n)
	}
}`,
      answer: `R=1 W=1 overlap=false
R=2 W=2 overlap=true
R=1 W=3 overlap=true
R=2 W=1 overlap=false`,
      explanation: "The quorums must intersect: R + W > N. R = W = 2 is the usual balance; R = 1, W = 3 makes reads cheap but a single slow replica stalls writes; R = 2, W = 1 leaves a read able to miss the only replica that took the write.",
    },
    {
      kind: 'mcq',
      prompt: 'One of a key\'s three home replicas is down for two minutes. Writes must not fail. Which mechanism keeps them flowing?',
      options: ['Read repair', 'Hinted handoff to the next healthy node (a sloppy quorum)', 'Merkle-tree anti-entropy', 'Electing a new leader'],
      answer: 1,
      explanation: "Hinted handoff stores the write on a stand-in node with a hint and forwards it when the owner returns. Read repair and anti-entropy fix replicas after the fact; there is no leader in this design.",
    },
    {
      kind: 'mcq',
      prompt: 'Why do Dynamo-style stores give each physical node many virtual nodes on the ring?',
      options: [
        'To store more copies of each key',
        'To spread load evenly and let a failed or new node share work with many peers',
        'To make lookups O(1)',
        'To avoid the need for replication',
      ],
      answer: 1,
      explanation: "With one position per node, arcs are uneven and a failed node's whole range lands on one neighbour. Many small arcs per node even out ownership and spread recovery across the cluster.",
    },
    {
      kind: 'findbug',
      prompt: 'This preference list is meant to return N distinct physical nodes. Which line is the bug?',
      code: `func (r *Ring) PreferenceList(key string, n int) []string {
	i, _ := slices.BinarySearch(r.points, hash(key))
	var out []string
	for j := 0; len(out) < n && j < len(r.points); j++ {
		node := r.owner[r.points[(i+j)%len(r.points)]]
		out = append(out, node)
	}
	return out
}`,
      bugLines: [6],
      explanation: "It appends every virtual node, so two consecutive positions owned by the same machine count as two replicas. It must skip nodes already in `out` (`if !slices.Contains(out, node)`).",
    },
  ],
  exercises: [
    {
      id: 'b8-kv-ring-quorum',
      title: 'Replica placement and quorum reads',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement two pieces of a leaderless store. The ring is given with explicit positions so you can reason about it by hand.",
        "- `Ring.Replicas(h, n)`: starting at the first point `>= h` (wrapping past the end to the start), walk clockwise and return the first `n` **distinct** physical nodes. If the ring has fewer than `n` physical nodes, return all of them.\n- `Resolve(replies, r)`: if fewer than `r` replies arrived, return `ok = false`. Otherwise return the reply with the highest `Version` and the nodes (in reply order) whose replies are older, which need read repair.",
      ),
      starter: `package main

import (
	"fmt"
)

// Ring holds sorted virtual-node positions and the physical node that owns each.
type Ring struct {
	Points []uint32
	Owner  map[uint32]string
}

// Replicas returns the first n distinct physical nodes found walking
// clockwise from position h (the first point >= h, wrapping around).
// If there are fewer than n physical nodes, it returns all of them.
func (r Ring) Replicas(h uint32, n int) []string {
	// TODO: find the first point >= h (slices.BinarySearch helps), then walk
	// clockwise, wrapping with %, skipping nodes you already have.
	return nil
}

// Reply is one replica's answer to a read.
type Reply struct {
	Node    string
	Value   string
	Version int
}

// Resolve picks the reply with the highest version and lists the nodes whose
// replies are older (they need read repair), in the order they appear.
// It returns ok=false if fewer than r replies arrived.
func Resolve(replies []Reply, r int) (newest Reply, stale []string, ok bool) {
	// TODO
	return Reply{}, nil, false
}

func main() {
	r := Ring{
		Points: []uint32{10, 20, 30, 40, 50, 60},
		Owner:  map[uint32]string{10: "A", 20: "B", 30: "A", 40: "C", 50: "B", 60: "C"},
	}
	fmt.Println(r.Replicas(25, 2))
	fmt.Println(Resolve([]Reply{{"A", "x", 1}, {"B", "y", 2}}, 2))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

// Ring holds sorted virtual-node positions and the physical node that owns each.
type Ring struct {
	Points []uint32
	Owner  map[uint32]string
}

// Replicas returns the first n distinct physical nodes found walking
// clockwise from position h (the first point >= h, wrapping around).
// If there are fewer than n physical nodes, it returns all of them.
func (r Ring) Replicas(h uint32, n int) []string {
	if len(r.Points) == 0 {
		return nil
	}
	i, _ := slices.BinarySearch(r.Points, h)
	var out []string
	for j := 0; len(out) < n && j < len(r.Points); j++ {
		node := r.Owner[r.Points[(i+j)%len(r.Points)]]
		if !slices.Contains(out, node) {
			out = append(out, node)
		}
	}
	return out
}

// Reply is one replica's answer to a read.
type Reply struct {
	Node    string
	Value   string
	Version int
}

// Resolve picks the reply with the highest version and lists the nodes whose
// replies are older (they need read repair), in the order they appear.
// It returns ok=false if fewer than r replies arrived.
func Resolve(replies []Reply, r int) (newest Reply, stale []string, ok bool) {
	if len(replies) < r || len(replies) == 0 {
		return Reply{}, nil, false
	}
	newest = replies[0]
	for _, rep := range replies[1:] {
		if rep.Version > newest.Version {
			newest = rep
		}
	}
	for _, rep := range replies {
		if rep.Version < newest.Version {
			stale = append(stale, rep.Node)
		}
	}
	return newest, stale, true
}

func main() {
	r := Ring{
		Points: []uint32{10, 20, 30, 40, 50, 60},
		Owner:  map[uint32]string{10: "A", 20: "B", 30: "A", 40: "C", 50: "B", 60: "C"},
	}
	fmt.Println(r.Replicas(25, 2))
	fmt.Println(Resolve([]Reply{{"A", "x", 1}, {"B", "y", 2}}, 2))
}`,
      hints: [
        "`i, _ := slices.BinarySearch(r.Points, h)` gives the index of the first point >= h; it can equal len(r.Points), which `% len` wraps to 0.",
        "Loop at most len(r.Points) times so a ring with fewer than n physical nodes terminates.",
        "In Resolve, find the newest first, then make a second pass to collect replies with a lower version.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func ring() Ring {
	return Ring{
		Points: []uint32{10, 20, 30, 40, 50, 60},
		Owner:  map[uint32]string{10: "A", 20: "B", 30: "A", 40: "C", 50: "B", 60: "C"},
	}
}

func TestReplicas(t *testing.T) {
	cases := []struct {
		h    uint32
		n    int
		want []string
	}{
		{25, 2, []string{"A", "C"}},      // 30(A), 40(C)
		{10, 2, []string{"A", "B"}},      // exactly on a point
		{55, 3, []string{"C", "A", "B"}}, // 60(C), wraps to 10(A), 20(B)
		{65, 2, []string{"A", "B"}},      // past the last point: wrap
		{0, 5, []string{"A", "B", "C"}},  // only 3 physical nodes exist
		{31, 1, []string{"C"}},
	}
	for _, c := range cases {
		if got := ring().Replicas(c.h, c.n); !slices.Equal(got, c.want) {
			t.Errorf("Replicas(%d, %d) = %v, want %v", c.h, c.n, got, c.want)
		}
	}
}

func TestResolve(t *testing.T) {
	reps := []Reply{{"A", "old", 1}, {"B", "new", 3}, {"C", "mid", 2}}
	got, stale, ok := Resolve(reps, 2)
	if !ok || got.Value != "new" || got.Version != 3 || got.Node != "B" {
		t.Fatalf("Resolve newest = %+v ok=%v, want B/new/3", got, ok)
	}
	if !slices.Equal(stale, []string{"A", "C"}) {
		t.Fatalf("stale = %v, want [A C]", stale)
	}
	_, stale, ok = Resolve([]Reply{{"A", "v", 2}, {"B", "v", 2}}, 2)
	if !ok || len(stale) != 0 {
		t.Fatalf("equal versions: stale = %v ok=%v, want none, true", stale, ok)
	}
	if _, _, ok := Resolve([]Reply{{"A", "v", 2}}, 2); ok {
		t.Fatal("one reply with R=2 must not be ok")
	}
}` },
      expectedOutputDescription: 'Replicas handles exact hits, wrap-around and small clusters; Resolve picks the newest reply, lists stale nodes and refuses to answer without R replies.',
    },
  ],
  realWorld: md(
    "- The **Dynamo paper** (DeCandia et al., SOSP 2007) is the primary source for this design: consistent hashing with virtual nodes, preference lists, sloppy quorums with hinted handoff, vector clocks with application-level reconciliation, Merkle-tree anti-entropy and gossip membership ([paper](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf), [Werner Vogels' introduction](https://www.allthingsdistributed.com/2007/10/amazons_dynamo.html)). Note that the paper describes Amazon's internal Dynamo of that era; the DynamoDB service that came later is a different system.\n- **Apache Cassandra** documents how it adopted Dynamo's ideas (token ring, replication strategies, tunable consistency levels, hinted handoff, read repair and anti-entropy repair), and where it differs, such as last-write-wins per cell ([Cassandra: Dynamo](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html)).\n- **Riak KV** documents eventual consistency with N, R and W, sibling values and read repair ([Riak: eventual consistency](https://docs.riak.com/riak/kv/latest/learn/concepts/eventual-consistency/index.html)).\n- **Bigtable** is the contrasting leader-based design: each tablet is served by exactly one server at a time, with coordination through Chubby ([Bigtable paper](https://research.google/pubs/bigtable-a-distributed-storage-system-for-structured-data/)).",
  ),
  goConnection: {
    lessons: ['l2-maps', 'l2-slices-package', 'l2-structs', 'l4-select-timeouts', 'l4-errgroup-semaphore', 'l3-table-tests'],
    note: md(
      "The ring is a sorted `[]uint32` plus a map, searched with `slices.BinarySearch`, and `hash/fnv` gives a fast non-cryptographic hash. A real coordinator fans out to N replicas concurrently and returns after W answers: goroutines writing results to a buffered channel, a `context.WithTimeout` per request, and a loop that stops reading once it has W acks (the remaining replies are drained or abandoned, which is why the channel must be buffered). Table-driven tests with hand-built rings, like the exercise's, are how you test placement logic without hashing surprises.",
    ),
  },
  summary: [
    'A key-value store is all distribution: placement, replication, failure handling and conflict resolution.',
    'Consistent hashing with virtual nodes places keys; the preference list is the next N distinct nodes (and zones).',
    'R + W > N makes read and write quorums overlap; it does not by itself make the store linearizable.',
    'Hinted handoff, read repair and Merkle-tree anti-entropy handle short outages, stale reads and cold data respectively.',
    'Leaderless trades conflict handling for availability; a leader per partition trades availability during failover for simple, strong ordering.',
  ],
  furtherReading: [
    { title: 'Dynamo: Amazon\'s Highly Available Key-value Store (SOSP 2007)', url: 'https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf', kind: 'spec', note: 'The paper this design follows.' },
    { title: 'Apache Cassandra: Dynamo architecture', url: 'https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html', kind: 'official' },
    { title: 'Riak KV: eventual consistency', url: 'https://docs.riak.com/riak/kv/latest/learn/concepts/eventual-consistency/index.html', kind: 'official' },
    { title: 'Bigtable: A Distributed Storage System for Structured Data', url: 'https://research.google/pubs/bigtable-a-distributed-storage-system-for-structured-data/', kind: 'spec' },
  ],
  thinking: {
    model:
      'With only `get` and `put`, a key-value store is **pure distribution**: every mechanism exists to answer one failure. Think of each key as a small committee of N replicas that never all agree at once; R and W decide how many members you ask, and the repair machinery is how disagreements eventually heal.',
    questions: [
      'Which matters more when the network splits: accepting writes (availability) or never returning stale data (consistency)?',
      'How are keys placed, and how much data moves when a node joins or leaves?',
      'For each read and write, how many replicas must answer (R, W out of N)?',
      'When two replicas hold different values, how do we decide which wins, and can a write be lost?',
      'How do temporary outages, stale replicas and cold data each get repaired?',
    ],
    approach: [
      'State the consistency and availability targets first; they choose leaderless versus a leader per partition.',
      'Place keys with consistent hashing and virtual nodes; replicate to the next N distinct nodes, spread across zones.',
      'Pick N, R and W per use case, and say exactly what R + W > N buys (overlapping quorums) and what it does not.',
      'Choose a conflict rule (last write wins with its loss risk, or versions with merges) and use tombstones for deletes.',
      'Map each failure to its fix: hinted handoff for short outages, read repair for hot stale keys, Merkle-tree anti-entropy for cold data.',
    ],
    rulesOfThumb: [
      '`hash(key) % n` reshuffles almost every key when n changes; consistent hashing moves only about 1/n of them.',
      'Last write wins with wall clocks silently drops writes under clock skew; fine for caches, risky for money.',
      'A delete without a tombstone can be resurrected by a replica that missed it.',
      'If you need linearizable updates on a key, a leader per partition (Raft) is usually simpler than layering it on quorums.',
    ],
    misconceptions: [
      {
        myth: 'R + W > N gives strong consistency.',
        reality: 'It makes quorums overlap, but sloppy quorums, concurrent writes and failed partial writes can still expose stale or conflicting values.',
      },
    ],
    models: ['coordination-is-expensive', 'what-if-it-fails', 'clocks-lie'],
  },
}
