import type { Lesson } from '../../../../types/content.ts'
import { md } from './md.ts'

export const lesson: Lesson = {
  id: 'b4-repl-consistent-hashing',
  moduleId: 'b4-m3-replication',
  title: 'Partitioning and consistent hashing',
  minutes: 16,
  objectives: [
    'Compare range partitioning and hash partitioning and the queries each supports',
    'Explain why hash mod N moves almost every key when N changes',
    'Implement a consistent-hash ring with virtual nodes and measure key movement and balance',
    'Describe rendezvous hashing, jump hash and fixed-partition schemes as alternatives',
    'Handle hot keys, which no hashing scheme fixes',
  ],
  skills: ['distributed', 'data-structures', 'scalability'],
  glossary: ['sd-consistent-hashing', 'sd-virtual-node', 'sd-sharding', 'sd-partition-key', 'sd-rebalancing', 'sd-hot-key', 'sd-hot-spot', 'sd-rendezvous-hashing'],
  intro: md(
    "Replication copies the same data to several nodes; **partitioning** (sharding) splits data so each node holds only part of it. Every request then needs to find the node that owns its key, and every time a node is added or removed, some keys must move.",
    "The obvious mapping, `hash(key) % N`, is perfectly balanced and terrible to change: going from 3 to 4 nodes moves about three quarters of all keys. **Consistent hashing** (Karger et al., 1997) maps both keys and nodes onto a circle so that adding a node moves only the keys it takes over, about 1/N of them. With **virtual nodes**, the load also stays balanced. It is how Dynamo, Cassandra and many caches and load balancers place data.",
  ),
  analogy: md(
    "A round table with seats numbered 0 to 359 and a few waiters standing at fixed seats. Each guest is served by the first waiter clockwise from their seat. A new waiter who steps in at seat 200 takes over only the guests between the previous waiter and seat 200; everyone else keeps their waiter. If each waiter instead stands at many scattered seats (virtual nodes), every waiter ends up with a fair share of guests.",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'hash-ring' } },
    caption: md(
      "A cache cluster addressed by a consistent-hash ring. Press **Add a node** and count the keys that change owner, then switch the scheme to hash mod N and add a node again; watch the hit rate dip by the share of moved keys. Raise the virtual nodes to even out the shares. **Simulation (model)** of the algorithm: membership changes take effect instantly, and assumptions are listed in the panel.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'concept', props: { concept: 'consistent-hashing' } },
      caption: md(
        "The ring itself: keys and nodes hashed onto a circle, each key owned by the next node clockwise. Add or remove a node and see which arcs change hands. A **model** of the algorithm.",
      ),
    },
    {
      spec: { kind: 'dblab', props: { scenario: 'sharding' } },
      caption: md(
        "The same idea applied to a database: rows routed to shards by a partition key, and what happens to a query that does not include it. **Simulation.**",
      ),
    },
  ],
  internals: md(
    "### Range vs hash partitioning",
    "- **Range partitioning** assigns contiguous key ranges to partitions (A–F, G–M, …), as HBase, Bigtable and CockroachDB do. Range scans are efficient; sequential keys (timestamps, auto-increment ids) all land on the last partition, a hot spot. Ranges are split and moved as they grow.\n- **Hash partitioning** assigns by hash of the key. Load spreads evenly, but range queries must ask every partition. Cassandra uses a hash of the partition key, then keeps rows sorted by clustering key **within** a partition: a compound design that gets both for queries scoped to one partition key.",
    "### Why mod N fails",
    "With `hash(k) % N`, a key stays put only if `hash(k) % N == hash(k) % (N+1)`, which holds for about 1/(N+1) of keys. Going from 3 to 4 nodes moves about 75% of keys: a cache loses three quarters of its hits, a database copies three quarters of its data.",
    "### The ring",
    "Hash each node (or each node's identifier plus a suffix) to a point on a circle of, say, 2^32 positions. Hash each key to the same circle. A key is owned by the **first node clockwise** from its point (a binary search over the sorted node points, wrapping to the start). Adding a node at point p moves only the keys between p's predecessor and p, which all belonged to one node. Removing a node hands its keys to its successor.",
    "### Virtual nodes",
    "With one point per node the arcs have wildly different lengths, so load is uneven (the example shows one node owning 98% of keys). Giving each physical node **many** points (tens to hundreds) makes each node's share the sum of many small arcs, which averages out. Virtual nodes also let a bigger machine take more points, and spread a failed node's load across many successors instead of one. For **replication**, the N replicas of a key are the next N **distinct physical** nodes clockwise (Dynamo's *preference list*).",
    "### Alternatives",
    "- **Rendezvous (highest random weight) hashing** (Thaler and Ravishankar): for each key, compute `hash(key, node)` for every node and pick the highest. Minimal movement and good balance with no ring, at O(nodes) per lookup.\n- **Jump consistent hash** (Lamping and Veach, Google, 2014): maps a key to one of N **numbered** buckets in a few lines of code with no memory and near-perfect balance; when N grows to N+1, only 1/(N+1) of keys move. Buckets can only be added or removed at the end, so it suits numbered shards rather than arbitrary node sets.\n- **Fixed partitions**: create many more partitions than nodes up front (e.g. 1,024) with `hash % partitions`, and assign partitions to nodes with a table. Adding a node moves whole partitions; the key→partition mapping never changes. Kafka topics, Elasticsearch shards and Redis Cluster's 16,384 hash slots work this way.",
    "### Hot keys",
    "Hashing spreads **keys**, not **load**. If one key (a celebrity's profile, a viral post) gets most of the traffic, its owner is overloaded whatever the scheme. Mitigations are application-level: cache it in front, replicate reads to more nodes, or split the key (append a small random suffix for writes and fan in on reads).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Cache cluster addressed by a consistent-hash client',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Users', x: 80, y: 300 },
            { id: 'api', kind: 'go-service', label: 'API (Go, ring in process)', x: 320, y: 300, replicas: 3, config: { vnodes: 160, hash: 'crc32 / xxhash' } },
            { id: 'c1', kind: 'redis', label: 'cache-1', x: 620, y: 120 },
            { id: 'c2', kind: 'redis', label: 'cache-2', x: 620, y: 300 },
            { id: 'c3', kind: 'redis', label: 'cache-3', x: 620, y: 480 },
            { id: 'db', kind: 'postgres', label: 'Database', x: 880, y: 300 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'api', protocol: 'https' },
            { id: 'e2', from: 'api', to: 'c1', protocol: 'redis' },
            { id: 'e3', from: 'api', to: 'c2', protocol: 'redis' },
            { id: 'e4', from: 'api', to: 'c3', protocol: 'redis' },
            { id: 'e5', from: 'api', to: 'db', protocol: 'sql', label: 'on miss' },
          ],
          flows: [
            {
              id: 'f1', name: 'Lookup user:42',
              steps: [
                { edge: 'e1' },
                { edge: 'e3', note: 'Every API replica computes Owner("user:42") on the same ring and picks cache-2: no lookup service on the request path.' },
                { edge: 'e3', reverse: true, note: 'Miss (e.g. cache-2 was just added and only took over this arc).' },
                { edge: 'e5', note: 'Only keys on the moved arcs miss; with mod N almost every key would.' },
                { edge: 'e5', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each API instance holds the same ring (same node list, same hash, same virtual-node count), so they agree on owners without talking to each other. Membership changes must reach all of them; a disagreement briefly sends a key to two different caches.",
    ),
  },
  tradeoffs: md(
    "- **mod N**: trivial, perfectly balanced, but nearly every key moves on resize. Fine when N never changes.\n- **Ring + virtual nodes**: arbitrary node sets, ~1/N movement, balance improves with more points; memory and lookup cost grow with points (binary search).\n- **Rendezvous hashing**: simplest correct minimal-movement scheme, no ring state; O(N) per lookup, fine for tens of nodes.\n- **Jump hash**: no memory, excellent balance; only numbered buckets added or removed at the end.\n- **Fixed partitions + assignment table**: stable key mapping, explicit control over placement, easy to move one partition; the partition count is chosen up front and the table must be stored and distributed (usually in a coordination service).\n- **Range partitioning**: efficient range scans and locality; hot spots on sequential keys and the need to split ranges dynamically.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"hash/crc32"
	"slices"
	"strconv"
)

func h(s string) uint32 { return crc32.ChecksumIEEE([]byte(s)) }

// Ring is a consistent-hash ring with vnodes points per node.
type Ring struct {
	points []uint32          // sorted hashes of virtual nodes
	owner  map[uint32]string // point -> physical node
}

func NewRing(nodes []string, vnodes int) *Ring {
	r := &Ring{owner: map[uint32]string{}}
	for _, n := range nodes {
		for v := range vnodes {
			p := h(n + "#" + strconv.Itoa(v))
			r.points = append(r.points, p)
			r.owner[p] = n
		}
	}
	slices.Sort(r.points)
	return r
}

// Owner walks clockwise from the key's hash to the first virtual node.
func (r *Ring) Owner(key string) string {
	k := h(key)
	i, _ := slices.BinarySearch(r.points, k)
	if i == len(r.points) {
		i = 0 // wrap around
	}
	return r.owner[r.points[i]]
}

func modN(key string, nodes []string) string { return nodes[h(key)%uint32(len(nodes))] }

func main() {
	three := []string{"n1", "n2", "n3"}
	four := []string{"n1", "n2", "n3", "n4"}
	keys := make([]string, 10000)
	for i := range keys {
		keys[i] = "user:" + strconv.Itoa(i)
	}

	movedMod, movedRing := 0, 0
	r3, r4 := NewRing(three, 100), NewRing(four, 100)
	load := map[string]int{}
	for _, k := range keys {
		if modN(k, three) != modN(k, four) {
			movedMod++
		}
		if r3.Owner(k) != r4.Owner(k) {
			movedRing++
		}
		load[r4.Owner(k)]++
	}
	fmt.Printf("add n4: hash mod N moved %.1f%% of keys\\n", float64(movedMod)/100)
	fmt.Printf("add n4: consistent hashing moved %.1f%% of keys (ideal 25%%)\\n", float64(movedRing)/100)
	for _, n := range four {
		fmt.Printf("  %s owns %d keys\\n", n, load[n])
	}

	r1 := NewRing(four, 1)
	one := map[string]int{}
	for _, k := range keys {
		one[r1.Owner(k)]++
	}
	fmt.Println("with 1 point per node:", one["n1"], one["n2"], one["n3"], one["n4"])
}`,
    expectedOutput: `add n4: hash mod N moved 74.9% of keys
add n4: consistent hashing moved 24.8% of keys (ideal 25%)
  n1 owns 2668 keys
  n2 owns 2202 keys
  n3 owns 2646 keys
  n4 owns 2484 keys
with 1 point per node: 93 11 120 9776`,
  },
  walkthrough: [
    { lines: [10, 10], text: "One hash function for both keys and node points. CRC-32 keeps the example in the standard library and deterministic; production rings often use a faster non-cryptographic hash." },
    { lines: [12, 29], text: "`NewRing` hashes each node `vnodes` times (`n1#0`, `n1#1`, …), remembers which physical node owns each point, and sorts the points." },
    { lines: [31, 39], text: "`Owner` hashes the key and binary-searches for the first point at or after it, wrapping to index 0 past the end: \"first node clockwise\"." },
    { lines: [41, 41], text: "The naive mapping for comparison." },
    { lines: [43, 67], text: "10,000 keys, 3 nodes then 4. Count how many keys change owner under each scheme, and how many keys each node owns on the 4-node ring." },
    { lines: [69, 75], text: "The same ring with only one point per node: one node owns almost everything. Virtual nodes are what make consistent hashing balanced." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'hash-ring' } },
    instructions: md(
      "Measure movement and balance as the cluster changes. This is a **simulation (model)** of the algorithm with 600 keys and uniform lookups.",
      "1. Start with 3 nodes and 1 virtual node each. Read the ownership table. **Expect:** very uneven shares; one node may own most keys.\n2. Raise virtual nodes to 50. **Expect:** shares converge towards one third each.\n3. Play a few ticks, then **Add a node**. **Expect:** roughly a quarter of the keys move, all to the new node, taken from all three existing nodes. The hit rate dips by about that much and recovers as misses refill. With 1 virtual node, the same join takes keys from a single neighbour.\n4. **Remove the last node**, or crash any node. **Expect:** only that node's keys move, spread over the survivors.\n5. Switch the scheme to hash mod N and add a node again. **Expect:** about three quarters of the keys move and the hit rate collapses.\n6. Think about one key getting 50% of requests. Does adding nodes help? (No: that key still has one owner.)",
    ),
  },
  production: md(
    "- **Agree on membership**: every client must use the same node list, hash function and virtual-node count. Store membership in a coordination service (`b4-consensus-coordination`) or gossip it (`b4-coord-failure-detection`), and version it.\n- **Move data before switching ownership** for stores (not caches): stream the moving arcs to the new node, then flip the ring, so reads never hit an empty owner.\n- **Choose the partition key from the access pattern**: queries that include it hit one partition; queries that do not fan out to all of them.\n- **Watch per-node load, not just per-node key counts**: hot keys and uneven request rates show up only in request metrics.\n- **Plan the partition count** for fixed-partition schemes generously; changing it later means rehashing everything.",
  ),
  mistakes: [
    {
      title: 'Sharding caches with hash mod N',
      wrong: `node := nodes[crc32.ChecksumIEEE([]byte(key))%uint32(len(nodes))]`,
      right: `node := ring.Owner(key) // consistent hashing: adding a node moves ~1/N of keys`,
      explanation: "When a cache node is added or removed, mod N remaps most keys, so most lookups miss at once and the database behind the cache takes the full load: a self-inflicted cache stampede.",
    },
    {
      title: 'One point per node',
      explanation: "Without virtual nodes, arc lengths are random and a node can own several times its fair share, and a failed node's whole load lands on a single successor. Use tens to hundreds of points per node and check the resulting distribution.",
    },
    {
      title: 'Picking replicas as the next N points instead of the next N physical nodes',
      explanation: "With virtual nodes, consecutive points on the ring often belong to the same physical node. A preference list that takes the next three **points** may put all three replicas on one machine. Skip points whose physical node is already in the list.",
    },
  ],
  bestPractices: [
    "Never shard a changing cluster with mod N.",
    "Use virtual nodes (or rendezvous or jump hashing) and verify balance with real key samples.",
    "Pick replicas as distinct physical nodes, ideally in distinct zones.",
    "Version and distribute membership so every client computes the same owner.",
    "Handle hot keys explicitly; hashing does not spread load for a single key.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A cache cluster grows from 9 to 10 nodes. Roughly what fraction of keys move with `hash % N` and with a consistent-hash ring?",
      options: ['10% and 10%', 'About 90% and about 10%', 'About 50% and about 50%', '100% and 0%'],
      answer: 1,
      explanation: "With mod N a key stays only if hash % 9 == hash % 10: about 1 in 10. A ring moves only the keys the new node takes over: about 1/10.",
    },
    {
      kind: 'mcq',
      prompt: "What problem do virtual nodes primarily solve?",
      options: [
        'Hot keys',
        'Uneven load from randomly sized arcs, and a failed node\'s load landing on a single successor',
        'Hash collisions between keys',
        'Replication lag',
      ],
      answer: 1,
      explanation: "Many points per node average out arc sizes and spread a node's keys (and its failure) across many successors. They do nothing for one very hot key.",
    },
    {
      kind: 'predict',
      prompt: "Node points on a 0–99 ring are 10 (A), 40 (B) and 75 (C). A key's owner is the first point at or after its hash, wrapping around. What are the owners of keys hashing to 5, 40, 41 and 90?",
      code: `package main

import (
	"fmt"
	"slices"
)

func main() {
	points := []int{10, 40, 75}
	names := map[int]string{10: "A", 40: "B", 75: "C"}
	for _, k := range []int{5, 40, 41, 90} {
		i, _ := slices.BinarySearch(points, k)
		if i == len(points) {
			i = 0
		}
		fmt.Print(names[points[i]], " ")
	}
	fmt.Println()
}`,
      answer: `A B C A`,
      explanation: "5 → first point ≥ 5 is 10 (A). 40 → exactly B. 41 → 75 (C). 90 → past the last point, wrap to 10 (A).",
    },
    {
      kind: 'mcq',
      prompt: "Redis Cluster maps every key to one of 16,384 hash slots and assigns slots to nodes. Which scheme is that?",
      options: ['Consistent hashing with a ring', 'Fixed partitions with an assignment table', 'Range partitioning', 'Rendezvous hashing'],
      answer: 1,
      explanation: "The key→slot mapping never changes (CRC16 of the key mod 16,384); rebalancing moves whole slots between nodes.",
    },
  ],
  exercises: [
    {
      id: 'b4-hash-ring-owner',
      title: 'Owner(key) on a ring with virtual nodes',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Complete the ring. `Add(node)` must place `r.Vnodes` points for the node, hashing `node + \"#\" + i` for i = 0…Vnodes−1 with the provided `hash`, and keep `points` sorted. `Owner(key)` returns the node owning the first point **at or after** `hash(key)`, wrapping around; it returns \"\" for an empty ring.",
        "Tests check correctness against a brute-force search, minimal movement when a node is added, and balance with 100 virtual nodes.",
      ),
      starter: `package main

import (
	"fmt"
	"hash/crc32"
)

func hash(s string) uint32 { return crc32.ChecksumIEEE([]byte(s)) }

type Ring struct {
	Vnodes int
	points []uint32
	owner  map[uint32]string
}

func NewRing(vnodes int) *Ring { return &Ring{Vnodes: vnodes, owner: map[uint32]string{}} }

func (r *Ring) Add(node string) {
	// TODO: add r.Vnodes points and keep r.points sorted
}

func (r *Ring) Owner(key string) string {
	// TODO
	return ""
}

func main() {
	r := NewRing(50)
	for _, n := range []string{"a", "b", "c"} {
		r.Add(n)
	}
	fmt.Println(r.Owner("user:1"), r.Owner("user:2"))
}`,
      solution: `package main

import (
	"fmt"
	"hash/crc32"
	"slices"
	"strconv"
)

func hash(s string) uint32 { return crc32.ChecksumIEEE([]byte(s)) }

type Ring struct {
	Vnodes int
	points []uint32
	owner  map[uint32]string
}

func NewRing(vnodes int) *Ring { return &Ring{Vnodes: vnodes, owner: map[uint32]string{}} }

func (r *Ring) Add(node string) {
	for i := range r.Vnodes {
		p := hash(node + "#" + strconv.Itoa(i))
		r.points = append(r.points, p)
		r.owner[p] = node
	}
	slices.Sort(r.points)
}

func (r *Ring) Owner(key string) string {
	if len(r.points) == 0 {
		return ""
	}
	i, _ := slices.BinarySearch(r.points, hash(key))
	if i == len(r.points) {
		i = 0
	}
	return r.owner[r.points[i]]
}

func main() {
	r := NewRing(50)
	for _, n := range []string{"a", "b", "c"} {
		r.Add(n)
	}
	fmt.Println(r.Owner("user:1"), r.Owner("user:2"))
}`,
      hints: [
        "strconv.Itoa(i) builds the suffix; record owner[p] = node for every point.",
        "slices.BinarySearch returns the index of the first element >= the target.",
        "An index equal to len(points) means wrap around to 0.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"strconv"
	"testing"
)

// brute force: smallest point >= h, else smallest point overall
func bruteOwner(r *Ring, key string) string {
	h := hash(key)
	best, bestOK := uint32(0), false
	min := uint32(0)
	for i, p := range r.points {
		if i == 0 || p < min {
			min = p
		}
		if p >= h && (!bestOK || p < best) {
			best, bestOK = p, true
		}
	}
	if !bestOK {
		best = min
	}
	return r.owner[best]
}

func TestEmpty(t *testing.T) {
	if got := NewRing(10).Owner("x"); got != "" {
		t.Fatalf("empty ring returned %q", got)
	}
}

func TestMatchesBruteForce(t *testing.T) {
	r := NewRing(20)
	for _, n := range []string{"a", "b", "c", "d"} {
		r.Add(n)
	}
	if len(r.points) != 80 {
		t.Fatalf("%d points, want 80", len(r.points))
	}
	for i := 0; i < 2000; i++ {
		k := "k" + strconv.Itoa(i)
		if got, want := r.Owner(k), bruteOwner(r, k); got != want {
			t.Fatalf("Owner(%s) = %s, want %s", k, got, want)
		}
	}
}

func TestMinimalMovementAndBalance(t *testing.T) {
	r3, r4 := NewRing(100), NewRing(100)
	for _, n := range []string{"a", "b", "c"} {
		r3.Add(n)
		r4.Add(n)
	}
	r4.Add("d")
	moved, load := 0, map[string]int{}
	for i := 0; i < 20000; i++ {
		k := "user:" + strconv.Itoa(i)
		o3, o4 := r3.Owner(k), r4.Owner(k)
		if o3 != o4 {
			moved++
			if o4 != "d" {
				t.Fatalf("key %s moved from %s to %s; keys may only move to the new node", k, o3, o4)
			}
		}
		load[o4]++
	}
	if moved < 3000 || moved > 7000 {
		t.Fatalf("%d of 20000 keys moved, want roughly a quarter", moved)
	}
	for n, c := range load {
		if c < 3000 || c > 7000 {
			t.Fatalf("node %s owns %d of 20000 keys; expected roughly 5000", n, c)
		}
	}
}` },
      expectedOutputDescription: "All three tests pass: empty ring, agreement with brute force, and minimal movement with balanced load.",
    },
  ],
  realWorld: md(
    "- **Dynamo** places keys on a consistent-hash ring with virtual nodes and uses the next N distinct nodes as the preference list ([Dynamo, SOSP 2007](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)).\n- **Apache Cassandra** documents its token ring and virtual nodes (`num_tokens`) ([Cassandra: Dynamo architecture](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html)).\n- **Jump consistent hash** is described, with its complete implementation, by Lamping and Veach ([A Fast, Minimal Memory, Consistent Hash Algorithm](https://arxiv.org/abs/1406.2294)).\n- **Fixed partitions** are described as a pattern, with Kafka and others as examples ([Patterns of Distributed Systems: Fixed Partitions](https://martinfowler.com/articles/patterns-of-distributed-systems/fixed-partitions.html)).",
  ),
  goConnection: {
    lessons: ['l2-slices-package', 'l2-maps', 'l3-benchmarks', 'l5-caching-strategies'],
    note: md(
      "A ring is a sorted `[]uint32` plus a map, searched with `slices.BinarySearch` (`l2-slices-package`). Benchmark `Owner` with `testing.B` (`l3-benchmarks`) when choosing the number of virtual nodes. `l5-caching-strategies` shows the cache tier this most often sits in front of. Guard the ring with a `sync.RWMutex`, or swap an immutable ring through an `atomic.Pointer`, when membership changes at runtime.",
    ),
  },
  summary: [
    "Partitioning splits data across nodes; the mapping from key to node must survive membership changes.",
    "hash mod N balances well but moves almost every key when N changes.",
    "Consistent hashing moves only the keys on the arcs a node gains or loses, about 1/N.",
    "Virtual nodes give balance and spread a failed node's load; replicas must be distinct physical nodes.",
    "Rendezvous, jump hash and fixed partitions are alternatives; no scheme fixes a single hot key.",
  ],
  furtherReading: [
    { title: 'Lamping & Veach: A Fast, Minimal Memory, Consistent Hash Algorithm (jump hash)', url: 'https://arxiv.org/abs/1406.2294', kind: 'spec' },
    { title: 'DeCandia et al.: Dynamo (SOSP 2007), section 4.2 Partitioning', url: 'https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf', kind: 'spec' },
    { title: 'Patterns of Distributed Systems: Fixed Partitions', url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/fixed-partitions.html', kind: 'blog' },
    { title: 'Apache Cassandra: Dynamo architecture (ring and vnodes)', url: 'https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html', kind: 'official' },
  ],
  thinking: {
    model: 'Picture keys and nodes as points on a clock face; each key belongs to the next node clockwise. Adding or removing a node only changes ownership of the arc next to it, so roughly 1/N of keys move instead of nearly all of them.',
    questions: [
      'Do queries need ranges of keys (range partitioning) or only single keys (hash partitioning)?',
      'When a node joins or leaves, how many keys move, and what does moving cost (cache misses, data transfer)?',
      'How even is the load, and how many virtual nodes per physical node does it take?',
      'Are replicas placed on distinct physical nodes, ideally in different zones?',
      'Is any single key hot enough to overload one node whatever the hashing?',
    ],
    approach: [
      'Choose range or hash partitioning from the query shapes.',
      'If membership changes often, avoid `hash mod N`; use a ring with virtual nodes, rendezvous hashing, or a fixed number of partitions assigned to nodes.',
      'Measure balance and key movement with a simulation before relying on it.',
      'Walk the ring to the next N distinct physical nodes, or failure domains, for replicas.',
      'Find hot keys from metrics and handle them separately: split them, replicate reads, or cache them close to clients.',
    ],
    rulesOfThumb: [
      'A fixed number of partitions, many more than nodes, is simple and makes rebalancing a matter of moving whole partitions.',
      'Around 100 or more virtual nodes per physical node usually gives reasonable balance; measure for your sizes.',
      'Jump hash is compact and fast but suits numbered buckets that only grow or shrink at the end.',
      'No hash function can spread a single hot key; that is an application problem.',
    ],
    misconceptions: [
      { myth: 'Consistent hashing guarantees even load.', reality: 'It limits how many keys move; balance needs virtual nodes, and skewed key popularity still creates hot spots.' },
    ],
    models: ['find-the-bottleneck', 'estimate-first', 'blast-radius'],
  },
}
