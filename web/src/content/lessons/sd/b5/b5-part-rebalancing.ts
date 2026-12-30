import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-part-rebalancing',
  moduleId: 'b5-m6-data-partitioning',
  title: 'Rebalancing and resharding',
  minutes: 14,
  objectives: [
    'Explain why hash mod N is a poor way to assign keys to nodes that come and go',
    'Compare consistent hashing (with virtual nodes), fixed partition counts and dynamic range splitting',
    'Implement a consistent-hash ring in Go and measure how many keys move when a node is added',
    'Plan an online resharding: double writes, backfill, verification and cutover',
  ],
  skills: ['scalability', 'databases', 'distributed'],
  intro: md(
    "A partitioned system rarely keeps the same shape. Data grows, nodes are added for capacity or removed to save money, a node fails and its data must go somewhere, and a hot partition needs splitting. **Rebalancing** moves partitions between nodes; **resharding** changes the partitioning itself (more partitions, or a different key).",
    "Moving data is expensive: it uses network and disk on the nodes that are already busy, and while it happens the system must keep answering reads and writes correctly. So the scheme that assigns keys to nodes should move **as little data as possible** when membership changes, and the process should be **online**: no downtime, no lost writes.",
  ),
  analogy: md(
    "A coat check with numbered hooks. If coats were assigned by *ticket number mod number of attendants*, hiring a fifth attendant would mean reshuffling almost every coat in the room. Instead, give each attendant a few sections of hooks (fixed partitions): a new attendant simply takes over a few whole sections from the others, and every other coat stays put. Rebuilding the room with a new numbering scheme (resharding) is done by hanging every new coat in both old and new spots for a while, moving the old coats across in the background, checking nothing is missing, and only then taking down the old numbering.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'consistent-hashing' } },
    caption: md(
      "Add and remove nodes on the ring and watch which keys change owner: only the keys on the arc the new node takes over. Turn virtual nodes on and see each node's share become more even. Conceptual simulation; assumptions are listed in the panel.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'sharding' } },
      caption: md(
        "Shard a table and grow it. Watch how rows map to shards, and think about which rows would have to move if the shard count changed.",
      ),
    },
  ],
  internals: md(
    "### Why not hash mod N",
    "With `hash(key) % N`, a key stays put when N changes only if its hash gives the same remainder for both N and N + 1. Going from 4 to 5 nodes keeps only about 1 in 5 keys in place, so about 80% of the data moves, even though the new node should only take 20%.",
    "### Consistent hashing",
    "Place nodes at positions on a ring of hash values; a key belongs to the first node at or after its own hash, wrapping around ([Karger et al., 1997](https://www.cs.princeton.edu/courses/archive/fall09/cos518/papers/chash.pdf)). Adding a node only takes over the arc just before its position, so only about 1/(N + 1) of keys move, and all of them move **to the new node**. With one point per node the arcs are very uneven; **virtual nodes** (many points per physical node) even out the shares and let a bigger machine own more points. Amazon's Dynamo paper describes this design ([Dynamo, SOSP 2007](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)).",
    "### Fixed number of partitions",
    "Create many more partitions than nodes up front (say 256 or 16,384) and hash keys to partitions with a function that **never changes**. A separate table maps partitions to nodes. Adding a node moves whole partitions to it; keys never rehash. Redis Cluster works this way with 16,384 hash slots ([Redis Cluster specification](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/)). The partition count caps how far you can scale out and should be chosen generously.",
    "### Dynamic splitting",
    "Range-partitioned stores split a partition when it grows too big or too busy and move one half elsewhere, so the number of partitions follows the data (CockroachDB ranges, Bigtable tablets, MongoDB chunks). Good for skewed and growing data; needs a coordinator that tracks the range map.",
    "### Online resharding (changing the key or the scheme)",
    "1. **Create the new layout** alongside the old one.\n2. **Double-write**: every write goes to both old and new locations (in application code, or via CDC from the old store).\n3. **Backfill**: copy existing rows from old to new in batches, without overwriting newer double-written values (compare versions or timestamps).\n4. **Verify**: compare counts and checksums, or shadow-read from the new layout and compare results.\n5. **Cut over reads** to the new layout gradually (per tenant or percentage), with the old one still written as a fallback.\n6. **Stop writing the old layout** and clean up once you are sure.",
    "Stripe describes this four-phase dual-writing pattern for large online data migrations ([Online migrations at scale](https://stripe.com/blog/online-migrations)); Vitess automates resharding with the same copy-then-catch-up-then-switch approach ([Vitess Reshard](https://vitess.io/docs/reference/vreplication/reshard/)).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Online resharding: double writes plus backfill, then cutover',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 70, y: 300 },
            { id: 'api', kind: 'go-service', label: 'API (router: phase = double-write)', x: 260, y: 300, replicas: 3 },
            { id: 'old', kind: 'postgres', label: 'Old layout: 4 shards by hash mod 4', x: 560, y: 150, replicas: 4 },
            { id: 'new', kind: 'postgres', label: 'New layout: 256 partitions on 8 shards', x: 560, y: 450, replicas: 8 },
            { id: 'backfill', kind: 'worker', label: 'Backfill + verifier', x: 820, y: 300 },
            { id: 'mon', kind: 'monitoring', label: 'mismatch rate, backfill progress', x: 820, y: 500 },
          ],
          edges: [
            { id: 'c-a', from: 'client', to: 'api', protocol: 'https' },
            { id: 'a-old', from: 'api', to: 'old', protocol: 'sql', label: 'reads + writes' },
            { id: 'a-new', from: 'api', to: 'new', protocol: 'sql', label: 'writes (double)' },
            { id: 'b-old', from: 'backfill', to: 'old', protocol: 'sql', label: 'scan in batches' },
            { id: 'b-new', from: 'backfill', to: 'new', protocol: 'sql', label: 'insert if not newer' },
            { id: 'b-mon', from: 'backfill', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'write', name: 'A write during migration', steps: [
                { edge: 'c-a' },
                { edge: 'a-old', note: 'old layout stays the source of truth' },
                { edge: 'a-old', reverse: true },
                { edge: 'a-new', note: 'same write to the new layout (failure logged, repaired by backfill)' },
                { edge: 'a-new', reverse: true },
                { edge: 'c-a', reverse: true },
              ],
            },
            {
              id: 'backfill', name: 'Backfill and verify', steps: [
                { edge: 'b-old', note: 'read the next batch of old rows' },
                { edge: 'b-old', reverse: true },
                { edge: 'b-new', note: 'copy unless the new layout already has a newer version' },
                { edge: 'b-mon', note: 'progress and mismatches decide when to cut over reads' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "During the migration the old layout remains the source of truth for reads, while every write also goes to the new layout and a background job copies history across. Once verification shows the layouts agree, reads move to the new layout gradually, and finally writes to the old one stop.",
    ),
  },
  tradeoffs: md(
    "- **Hash mod N**: trivial and perfectly even, but nearly all data moves on any membership change. Acceptable only when N never changes or data is disposable (a cache you can refill).\n- **Consistent hashing with virtual nodes**: minimal movement and no central table; each client can compute owners. Balance depends on the number of virtual nodes; range scans over keys are not possible.\n- **Fixed partitions + assignment table**: simple, explicit movement of whole partitions, easy to reason about. The partition count is fixed (choose it large), and the table must be stored and distributed consistently.\n- **Dynamic range splitting**: adapts to growth and hot ranges automatically. Needs a coordinator and metadata service; splits and moves add operational complexity.\n- **Online resharding with double writes**: no downtime and reversible until the end. Weeks of engineering and careful verification; doubled write load during the migration.\n- **Offline resharding** (maintenance window, dump and reload): far simpler, if you can afford the downtime.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"hash/fnv"
	"slices"
	"strconv"
)

func h64(s string) uint64 {
	h := fnv.New64a()
	h.Write([]byte(s))
	x := h.Sum64() // finish with a mixer: FNV alone clusters similar strings
	x ^= x >> 33
	x *= 0xff51afd7ed558ccd
	x ^= x >> 33
	return x
}

// Scheme 1: hash mod N.
func modN(key string, nodes []string) string {
	return nodes[h64(key)%uint64(len(nodes))]
}

// Scheme 2: consistent hashing with virtual nodes.
type Ring struct {
	points []uint64
	owner  map[uint64]string
}

func NewRing(nodes []string, vnodes int) *Ring {
	r := &Ring{owner: map[uint64]string{}}
	for _, n := range nodes {
		for v := range vnodes {
			p := h64(n + "#" + strconv.Itoa(v))
			r.points = append(r.points, p)
			r.owner[p] = n
		}
	}
	slices.Sort(r.points)
	return r
}

func (r *Ring) Owner(key string) string {
	h := h64(key)
	i, _ := slices.BinarySearch(r.points, h) // first point >= h
	if i == len(r.points) {
		i = 0 // wrap around the ring
	}
	return r.owner[r.points[i]]
}

// Scheme 3: a fixed number of partitions; keys hash to a partition forever,
// and a table assigns partitions to nodes. Adding a node moves whole
// partitions: it takes partitions from nodes that own more than their share.
func assignFixed(partitions int, nodes []string, prev []string) []string {
	table := make([]string, partitions)
	if prev == nil {
		for p := range table {
			table[p] = nodes[p%len(nodes)]
		}
		return table
	}
	copy(table, prev)
	newNode := nodes[len(nodes)-1]
	share := partitions / len(nodes)
	owned := map[string]int{}
	for _, n := range table {
		owned[n]++
	}
	for p := range table {
		if owned[newNode] == share {
			break
		}
		if old := table[p]; owned[old] > share {
			owned[old]--
			owned[newNode]++
			table[p] = newNode
		}
	}
	return table
}

func main() {
	before := []string{"n1", "n2", "n3", "n4"}
	after := []string{"n1", "n2", "n3", "n4", "n5"}
	const keys = 100000

	r4, r5 := NewRing(before, 100), NewRing(after, 100)
	t4 := assignFixed(256, before, nil)
	t5 := assignFixed(256, after, t4)
	part := func(k string) int { return int(h64(k) % 256) }

	movedMod, movedRing, movedFixed := 0, 0, 0
	load := map[string]int{}
	for i := range keys {
		k := "user:" + strconv.Itoa(i)
		if modN(k, before) != modN(k, after) {
			movedMod++
		}
		if r4.Owner(k) != r5.Owner(k) {
			movedRing++
		}
		load[r5.Owner(k)]++
		if t4[part(k)] != t5[part(k)] {
			movedFixed++
		}
	}
	pct := func(n int) string { return fmt.Sprintf("%.1f%%", 100*float64(n)/keys) }
	fmt.Println("adding a 5th node; keys that must move:")
	fmt.Println("  hash mod N:          ", pct(movedMod))
	fmt.Println("  consistent hashing:  ", pct(movedRing))
	fmt.Println("  256 fixed partitions:", pct(movedFixed))
	fmt.Println("ideal is 1/5 =         ", pct(keys/5))
	fmt.Println("ring load with 100 vnodes per node:", load["n1"], load["n2"], load["n3"], load["n4"], load["n5"])
	one := NewRing(after, 1)
	load = map[string]int{}
	for i := range keys {
		load[one.Owner("user:"+strconv.Itoa(i))]++
	}
	fmt.Println("ring load with 1 point per node:   ", load["n1"], load["n2"], load["n3"], load["n4"], load["n5"])
}`,
    expectedOutput: `adding a 5th node; keys that must move:
  hash mod N:           80.0%
  consistent hashing:   18.6%
  256 fixed partitions: 20.0%
ideal is 1/5 =          20.0%
ring load with 100 vnodes per node: 19574 19827 19766 22235 18598
ring load with 1 point per node:    29699 31351 8430 12243 18277`,
  },
  walkthrough: [
    { lines: [10, 23], text: "A 64-bit hash (FNV-1a plus a mixing step so similar strings spread out) and the naive `hash mod N` assignment." },
    { lines: [25, 51], text: "A consistent-hash ring. Each node is placed at `vnodes` positions; `Owner` binary-searches the sorted positions for the first one at or after the key's hash, wrapping to the start." },
    { lines: [53, 82], text: "Fixed partitions: keys always hash to one of 256 partitions. Initially partitions are dealt round-robin to the nodes; when a node is added it takes partitions from nodes holding more than their new share, until it owns its share." },
    { lines: [84, 114], text: "100,000 keys, growing from 4 to 5 nodes. Hash mod N moves **80%** of keys. The ring moves 18.6%, and the fixed-partition table exactly 20%: both close to the ideal 1/5, the share the new node should own." },
    { lines: [115, 121], text: "Balance: with 100 virtual nodes each node owns roughly 18.5–22% of keys. With a single point per node, arcs are random lengths: one node owns 31% and another 8%." },
  ],
  failureExperiment: {
    spec: { kind: 'concept', props: { concept: 'consistent-hashing' } },
    instructions: md(
      "**Simulation**, then Go.",
      "1. On the ring, remove a node. Which node inherits its keys? With one point per node, all of them go to the single next node, which might double its load. With virtual nodes the departed node's arcs are spread over many successors.\n2. In the Go example, change the ring to 10 virtual nodes and rerun. Predict whether the moved fraction or the balance changes more. (Movement stays near 20%; balance gets noticeably worse.)\n3. Change the fixed-partition count from 256 to 8, then grow to 9 nodes in your head: with 8 partitions a ninth node can never get any data. That is the cap a fixed partition count sets.\n4. Thought experiment on online resharding: during the double-write phase the write to the new layout fails for 0.1% of requests, and the backfill skips rows that already exist in the new layout. Which rows end up wrong, and what step catches them?",
    ),
  },
  production: md(
    "- **Throttle data movement**: rebalancing competes with live traffic for disk and network. Limit concurrent moves and bandwidth, and pause when latency rises.\n- **Move before it hurts**: add capacity when nodes reach a planned utilization, not when they are full; rebalancing an overloaded cluster makes it worse first.\n- **Keep routing metadata consistent**: clients must learn new partition owners. Use redirects (Redis Cluster's `MOVED`), a metadata service, or versioned routing tables.\n- **Make backfills idempotent and resumable**: checkpoint progress, never overwrite a newer value with an older copy, and be able to restart from any batch.\n- **Verify before cutover**: counts, checksums per range, and shadow reads comparing old and new responses on real traffic.\n- **Keep a rollback path** until the old layout is retired: reads can switch back as long as it is still being written.",
  ),
  mistakes: [
    {
      title: 'Using hash mod N for a cache cluster that autoscales',
      explanation: "Every scale event remaps most keys (about N/(N+1) of them when growing from N to N+1 nodes), so most of the cache misses at once: a self-inflicted stampede on the database. Use consistent hashing or fixed slots for distributed caches.",
    },
    {
      title: 'Too few fixed partitions',
      explanation: "Choosing one partition per node at launch means you can never add nodes without resharding. Start with many more partitions than nodes (hundreds or thousands) so growth is just moving partitions.",
    },
    {
      title: 'Backfill overwriting newer writes',
      explanation: "If the backfill copies an old row after a double-write already stored a newer version, it silently reverts the newer write. Compare versions or timestamps and write only if the target is missing or older.",
    },
    {
      title: 'Cutting over without verification',
      explanation: "Double writes can fail and backfills can skip rows. Switching reads without comparing the layouts exposes users to missing or stale data. Verify with checksums and shadow reads, and cut over gradually.",
    },
  ],
  bestPractices: [
    "Assign keys with consistent hashing or a fixed, generous number of partitions, never with hash mod N on a changing node set.",
    "Use virtual nodes (or many partitions per node) for even balance and weighted capacity.",
    "Throttle rebalancing and schedule it before nodes run hot.",
    "For resharding: double-write, backfill idempotently, verify, cut over gradually, keep a rollback path.",
    "Treat routing metadata as critical infrastructure: versioned, consistent and observable.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Twelve keys (0–11) are assigned with `key % N`. The cluster grows from 3 to 4 nodes. How many keys move?',
      code: `package main

import "fmt"

func main() {
	moved := 0
	for key := range 12 {
		if key%3 != key%4 { // 3 nodes -> 4 nodes with hash mod N
			moved++
		}
	}
	fmt.Println("moved", moved, "of 12")
}`,
      answer: `moved 9 of 12`,
      explanation: "Only keys 0, 1 and 2 have the same remainder mod 3 and mod 4. Nine of twelve (75%) move, although the new node should only take a quarter of the keys.",
    },
    {
      kind: 'mcq',
      prompt: 'With consistent hashing, a new node is added. Where do the keys that move come from and go to?',
      options: [
        'Evenly from all nodes to all nodes',
        'From the nodes that previously owned the arcs the new node now covers, and all of them go to the new node',
        'From the node with the most keys to the node with the fewest',
        'Every key is reassigned',
      ],
      answer: 1,
      explanation: "Only keys whose hash falls on the new node's arcs change owner, and their new owner is the new node. No key moves between two existing nodes.",
    },
    {
      kind: 'mcq',
      prompt: 'Why do consistent-hash rings use many virtual nodes per physical node?',
      options: [
        'To reduce memory use',
        'To make each node\'s share of the ring (and keys) more even, and to spread a departed node\'s keys over many successors',
        'To make lookups O(1)',
        'To support range scans',
      ],
      answer: 1,
      explanation: "One random point per node gives very uneven arcs. Many points average out, and when a node leaves its arcs fall to many different successors instead of one.",
    },
    {
      kind: 'mcq',
      prompt: 'During an online resharding with double writes, what does the backfill job need to avoid?',
      options: [
        'Reading from the old layout',
        'Overwriting a row in the new layout that a double-write has already updated more recently',
        'Running in batches',
        'Writing to the new layout at all',
      ],
      answer: 1,
      explanation: "Live double-writes can be newer than the backfill's snapshot. The backfill must insert only if the row is missing or older, or it reverts recent writes.",
    },
  ],
  exercises: [
    {
      id: 'b5-part-hash-ring',
      title: 'Build a consistent-hash ring',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "The starter assigns keys with hash mod N, so adding a node moves most keys. Replace it with a consistent-hash ring:",
        "- `Add(node)` places `vnodes` points at `h64(node + \"#\" + i)` for `i` from 0 to `vnodes-1` and keeps `points` sorted.\n- `Owner(key)` returns the owner of the first point **at or after** `h64(key)`, wrapping to the first point past the end. An empty ring returns `\"\"`.",
        "The tests check the exact clockwise rule with one point per node, that adding a fifth node moves roughly 20% of keys and only to the new node, and that 100 virtual nodes give every node a share close to 20%.",
      ),
      starter: `package main

import (
	"fmt"
	"hash/fnv"
	"slices"
	"strconv"
)

func h64(s string) uint64 {
	h := fnv.New64a()
	h.Write([]byte(s))
	x := h.Sum64()
	x ^= x >> 33
	x *= 0xff51afd7ed558ccd
	x ^= x >> 33
	return x
}

// Ring is a consistent-hash ring with virtual nodes.
type Ring struct {
	vnodes int
	points []uint64          // sorted positions on the ring
	owner  map[uint64]string // position -> node
	nodes  []string          // used by the naive starter; remove it
}

func NewRing(vnodes int) *Ring {
	return &Ring{vnodes: vnodes, owner: map[uint64]string{}}
}

// Add places vnodes points for node at h64(node + "#" + i), i = 0..vnodes-1.
func (r *Ring) Add(node string) {
	// TODO: add the virtual points and keep r.points sorted.
	_ = strconv.Itoa
	_ = slices.Sort[[]uint64]
	r.nodes = append(r.nodes, node)
}

// Owner returns the node owning key: the first point at or after h64(key),
// wrapping to the first point. An empty ring returns "".
func (r *Ring) Owner(key string) string {
	// Naive hash mod N: correct owners, but almost every key moves when a
	// node is added. Replace with a ring lookup.
	if len(r.nodes) == 0 {
		return ""
	}
	return r.nodes[h64(key)%uint64(len(r.nodes))]
}

func main() {
	r := NewRing(50)
	for _, n := range []string{"a", "b", "c"} {
		r.Add(n)
	}
	fmt.Println(r.Owner("user:1"), r.Owner("user:2"), r.Owner("user:3"))
}`,
      solution: `package main

import (
	"fmt"
	"hash/fnv"
	"slices"
	"strconv"
)

func h64(s string) uint64 {
	h := fnv.New64a()
	h.Write([]byte(s))
	x := h.Sum64()
	x ^= x >> 33
	x *= 0xff51afd7ed558ccd
	x ^= x >> 33
	return x
}

// Ring is a consistent-hash ring with virtual nodes.
type Ring struct {
	vnodes int
	points []uint64          // sorted positions on the ring
	owner  map[uint64]string // position -> node
}

func NewRing(vnodes int) *Ring {
	return &Ring{vnodes: vnodes, owner: map[uint64]string{}}
}

// Add places vnodes points for node at h64(node + "#" + i), i = 0..vnodes-1.
func (r *Ring) Add(node string) {
	for i := range r.vnodes {
		p := h64(node + "#" + strconv.Itoa(i))
		r.points = append(r.points, p)
		r.owner[p] = node
	}
	slices.Sort(r.points)
}

// Owner returns the node owning key: the first point at or after h64(key),
// wrapping to the first point. An empty ring returns "".
func (r *Ring) Owner(key string) string {
	if len(r.points) == 0 {
		return ""
	}
	i, _ := slices.BinarySearch(r.points, h64(key))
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
	fmt.Println(r.Owner("user:1"), r.Owner("user:2"), r.Owner("user:3"))
}`,
      hints: [
        "In `Add`, append each point and record `r.owner[p] = node`, then `slices.Sort(r.points)`.",
        "`i, _ := slices.BinarySearch(r.points, h64(key))` returns the first index whose point is >= the hash.",
        "If `i == len(r.points)`, wrap to index 0. Remove the `nodes` slice once you no longer use it.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"strconv"
	"testing"
)

func keys(n int) []string {
	ks := make([]string, n)
	for i := range ks {
		ks[i] = "key:" + strconv.Itoa(i)
	}
	return ks
}

func TestEmptyRing(t *testing.T) {
	if got := NewRing(10).Owner("x"); got != "" {
		t.Fatalf("empty ring Owner = %q, want \\"\\"", got)
	}
}

func TestOwnerIsTheNextPoint(t *testing.T) {
	r := NewRing(1)
	r.Add("only")
	for _, k := range keys(100) {
		if got := r.Owner(k); got != "only" {
			t.Fatalf("Owner(%q) = %q with a single node", k, got)
		}
	}
	// With one point per node the owner must be the node whose point is the
	// first at or after the key's hash (wrapping).
	r = NewRing(1)
	r.Add("a")
	r.Add("b")
	pa, pb := h64("a#0"), h64("b#0")
	for _, k := range keys(200) {
		h := h64(k)
		lo, hi, loName, hiName := pa, pb, "a", "b"
		if pb < pa {
			lo, hi, loName, hiName = pb, pa, "b", "a"
		}
		want := loName
		if h > lo && h <= hi {
			want = hiName
		}
		if got := r.Owner(k); got != want {
			t.Fatalf("Owner(%q) = %q, want %q (not a clockwise ring lookup)", k, got, want)
		}
	}
}

func TestAddingANodeMovesFewKeys(t *testing.T) {
	r := NewRing(100)
	for _, n := range []string{"n1", "n2", "n3", "n4"} {
		r.Add(n)
	}
	ks := keys(20000)
	before := make([]string, len(ks))
	for i, k := range ks {
		before[i] = r.Owner(k)
	}
	r.Add("n5")
	moved := 0
	for i, k := range ks {
		now := r.Owner(k)
		if now != before[i] {
			moved++
			if now != "n5" {
				t.Fatalf("key %q moved from %s to %s; keys may only move to the new node", k, before[i], now)
			}
		}
	}
	if frac := float64(moved) / float64(len(ks)); frac < 0.10 || frac > 0.30 {
		t.Fatalf("%.1f%% of keys moved, want roughly 20%%", 100*frac)
	}
}

func TestVirtualNodesBalanceLoad(t *testing.T) {
	r := NewRing(100)
	nodes := []string{"n1", "n2", "n3", "n4", "n5"}
	for _, n := range nodes {
		r.Add(n)
	}
	load := map[string]int{}
	ks := keys(20000)
	for _, k := range ks {
		load[r.Owner(k)]++
	}
	for _, n := range nodes {
		if share := float64(load[n]) / float64(len(ks)); share < 0.12 || share > 0.28 {
			t.Fatalf("node %s owns %.1f%% of keys, want close to 20%%", n, 100*share)
		}
	}
}` },
      expectedOutputDescription: 'Exact clockwise ownership, about 20% of keys moving only to the new node, and balanced shares with virtual nodes.',
    },
  ],
  realWorld: md(
    "- **Amazon Dynamo** used consistent hashing with virtual nodes for incremental scalability and to spread load when nodes join or leave ([Dynamo: Amazon's Highly Available Key-value Store](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)).\n- **Redis Cluster** maps keys to 16,384 hash slots and moves slots between nodes, redirecting clients with `MOVED` and `ASK` during migration ([Cluster specification](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/)).\n- **Stripe** describes migrating live data with dual writes, backfill, read switching and cleanup ([Online migrations at scale](https://stripe.com/blog/online-migrations)).\n- **Vitess** reshards MySQL online by copying data, catching up from the binlog, verifying and switching traffic ([Reshard](https://vitess.io/docs/reference/vreplication/reshard/)).",
  ),
  goConnection: {
    lessons: ['l2-interfaces', 'l4-rwmutex', 'l4-atomics', 'l5-migrations'],
    note: md(
      "The ring in this lesson is plain Go: a sorted `[]uint64`, `slices.BinarySearch` and a map. In a live service the ring changes while requests read it, so build a new ring on each membership change and publish it with `atomic.Pointer[Ring]` (readers never lock), or guard it with a `sync.RWMutex`. A resharding router is a natural interface with phase-specific implementations: `OldOnly`, `DoubleWrite`, `ReadNew`, `NewOnly`, switched by configuration so each step can be rolled back.",
    ),
  },
  summary: [
    'Hash mod N moves almost every key when N changes; avoid it for any node set that changes.',
    'Consistent hashing moves about 1/(N+1) of keys, all to the new node; virtual nodes even out the shares.',
    'Fixed partitions with an assignment table move whole partitions and never rehash keys; choose the count generously.',
    'Dynamic splitting adapts partitions to data growth and hot ranges, at the cost of a metadata coordinator.',
    'Online resharding: double-write, idempotent backfill, verify, gradual cutover, then retire the old layout.',
  ],
  furtherReading: [
    { title: 'Karger et al.: Consistent Hashing and Random Trees (1997)', url: 'https://www.cs.princeton.edu/courses/archive/fall09/cos518/papers/chash.pdf', kind: 'blog', note: 'The original consistent hashing paper' },
    { title: "Dynamo: Amazon's Highly Available Key-value Store (SOSP 2007)", url: 'https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf', kind: 'blog', note: 'Research paper' },
    { title: 'Redis Cluster specification', url: 'https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/', kind: 'official' },
    { title: 'Stripe: Online migrations at scale', url: 'https://stripe.com/blog/online-migrations', kind: 'blog' },
    { title: 'Vitess: Reshard', url: 'https://vitess.io/docs/reference/vreplication/reshard/', kind: 'official' },
  ],
  glossary: ['sd-rebalancing', 'sd-consistent-hashing', 'sd-virtual-node', 'sd-sharding', 'sd-dual-write', 'sd-cdc'],
  thinking: {
    model:
      'Rebalancing is moving furniture while people still live in the house. The scheme you chose decides how much furniture moves when a room is added, and the migration plan decides whether anyone notices the move.',
    questions: [
      'When a node is added or removed, what fraction of keys move?',
      'Are keys assigned to nodes directly, or to fixed partitions that are then assigned to nodes?',
      'During a move, where do reads and writes go, and can a write be lost or overwritten by a backfill?',
      'How will we verify that the new layout has the same data as the old one?',
      'Can we roll back halfway through?',
    ],
    approach: [
      'Pick the scheme by how often the node set changes: consistent hashing or fixed partitions for changing sets; never hash mod N.',
      'If using fixed partitions, choose a count with room to grow many times over.',
      'For a live reshard: double-write to old and new, backfill idempotently without overwriting newer values, then verify.',
      'Shift reads gradually behind a flag, watching error and mismatch rates.',
      'Retire the old layout only after a soak period, keeping a rollback path until then.',
    ],
    rulesOfThumb: [
      'Hash mod N moves almost every key when N changes; avoid it for anything that scales.',
      'Use virtual nodes to even out shares on a consistent-hash ring.',
      'Backfills must not overwrite newer writes; compare versions or timestamps you control.',
      'Never cut over without a verification step, even a sampled one.',
    ],
    misconceptions: [
      {
        myth: 'Consistent hashing gives perfectly even load.',
        reality: 'Without virtual nodes, shares vary a lot; even with them, hot keys still concentrate load.',
      },
      {
        myth: 'Resharding is a one-time batch job.',
        reality: 'Online resharding is a multi-phase migration with dual writes, verification and gradual cutover.',
      },
    ],
    models: ['data-outlives-code', 'reversible-decisions', 'invariants-first'],
  },
}
