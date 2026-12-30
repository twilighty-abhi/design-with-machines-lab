import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b5-part-partition-keys',
  moduleId: 'b5-m6-data-partitioning',
  title: 'Choosing partition keys',
  minutes: 16,
  objectives: [
    'Evaluate a partition key on two axes: does it spread writes, and does it keep data that is read together on one partition',
    'Compare hash and range partitioning and recognize the monotonic-key hot spot',
    'Measure skew and find hot keys from access counts',
    'Split hot keys with salting (write sharding) and understand the read cost it adds',
    'Handle queries that do not include the partition key (scatter-gather, global secondary indexes)',
  ],
  skills: ['scalability', 'databases', 'system-design'],
  intro: md(
    "Once one machine cannot hold or serve all the data, you split it into **partitions** (shards), and every row goes to exactly one partition based on its **partition key**. Adding partitions adds capacity only if the load actually spreads across them. One bad key choice and you have eight servers, seven of them idle and one on fire.",
    "A good partition key does two things that pull in opposite directions:",
    "1. **Spreads load**: many distinct values, none of them much busier than the rest, and no single value that all new writes share.\n2. **Keeps related data together**: the queries you run most often should touch one partition, not all of them.",
    "This lesson is about choosing a key that balances the two, and what to do when real traffic produces a hot spot anyway.",
  ),
  analogy: md(
    "A library deciding how to split books across eight rooms. By **publication date** (range on time) every new book goes to the same room, which is always crowded. By **genre** (a low-cardinality key) the fiction room is packed and the poetry room empty. By **a hash of the ISBN**, every room is equally busy, but all of one author's books end up scattered across all eight rooms, so a reader looking for *everything by this author* walks through every room. A very famous author whose books everyone wants can still overwhelm whichever room they are in, unless you put copies in several rooms.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'consistent-hashing' } },
    caption: md(
      "Keys hash onto a ring and each node owns an arc. Watch how evenly keys spread, then imagine one key receiving a thousand times more traffic than the others: hashing spreads *keys*, not *load*. A single hot key still lands on one node. Conceptual simulation; assumptions are listed in the panel.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'sharding' } },
      caption: md(
        "The database lab's sharding scenario: route rows to shards by a key and run queries. Try a query that includes the shard key and one that does not, and compare how many shards each must visit.",
      ),
    },
  ],
  internals: md(
    "### Hash vs range partitioning",
    "- **Hash partitioning**: partition = hash(key) mod N (or a position on a consistent-hash ring). Spreads distinct keys evenly and avoids hot spots from sequential keys. Range queries over the key (`id BETWEEN 1000 AND 2000`) must visit every partition.\n- **Range partitioning**: each partition owns a contiguous key range. Range scans are efficient and partitions can be split where load is. But a **monotonic key** (timestamps, auto-increment ids) sends *all new writes* to the last range: a permanent hot spot. Spanner and Bigtable docs both warn against leading row keys with timestamps or sequential ids for this reason ([Spanner schema design](https://cloud.google.com/spanner/docs/schema-design), [Bigtable schema design](https://cloud.google.com/bigtable/docs/schema-design)).",
    "### What makes a key good",
    "- **High cardinality**: far more distinct values than partitions. `country` has ~200 values and a few dominate; `user_id` has millions.\n- **Even access**: no value receives a large share of traffic. Cardinality alone is not enough: one celebrity account among millions can still produce a hot partition.\n- **Matches the access pattern**: if almost every query is *for one tenant*, use `tenant_id` (or a compound key starting with it) so those queries stay on one partition and transactions stay local. Citus calls this choosing the distribution column for co-location ([Citus data modeling](https://docs.citusdata.com/en/stable/sharding/data_modeling.html)).\n- **Stable**: the key of a row should never change, or the row must move between partitions.",
    "### Compound keys",
    "Combine a well-spread prefix with an ordering suffix: `(user_id, created_at)` hashes on the user to spread load, then sorts within the user's partition so *this user's recent posts* is a single-partition range scan. Wide-column stores (Cassandra, Bigtable) and DynamoDB model data this way.",
    "### Hot keys and salting",
    "When one key value is hot, **salting** (write sharding) appends a small suffix (`celebrity#0` … `celebrity#7`) so its writes spread over several partitions. The cost moves to reads: reading *all of that key's data* now means querying every suffix and merging. Apply it only to keys you have measured as hot ([DynamoDB write sharding](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-sharding.html)).",
    "### Queries without the partition key",
    "- **Scatter-gather**: send the query to every partition and merge. Fine for rare admin queries; latency is set by the slowest partition and load multiplies by N.\n- **Local secondary index**: each partition indexes its own rows. Writes stay local; reads by the indexed column still scatter.\n- **Global secondary index**: a separately partitioned index keyed by the other column. Reads go to one index partition; writes must update the index too, usually asynchronously, so index reads can be stale ([DynamoDB GSIs](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html)).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Orders partitioned by customer id, with a global index by order number',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 70, y: 300 },
            { id: 'api', kind: 'go-service', label: 'orders API (routing: hash(customer_id) → shard)', x: 270, y: 300, replicas: 3 },
            { id: 's0', kind: 'postgres', label: 'shard 0', x: 560, y: 110 },
            { id: 's1', kind: 'postgres', label: 'shard 1', x: 560, y: 250 },
            { id: 's2', kind: 'postgres', label: 'shard 2', x: 560, y: 390 },
            { id: 's3', kind: 'postgres', label: 'shard 3', x: 560, y: 530 },
            { id: 'kafka', kind: 'kafka', label: 'order changes (CDC)', x: 800, y: 320 },
            { id: 'gsi', kind: 'redis', label: 'global index: order_no → customer_id', x: 800, y: 130 },
          ],
          edges: [
            { id: 'c-a', from: 'client', to: 'api', protocol: 'https' },
            { id: 'a-s0', from: 'api', to: 's0', protocol: 'sql' },
            { id: 'a-s1', from: 'api', to: 's1', protocol: 'sql' },
            { id: 'a-s2', from: 'api', to: 's2', protocol: 'sql' },
            { id: 'a-s3', from: 'api', to: 's3', protocol: 'sql' },
            { id: 's1-k', from: 's1', to: 'kafka', protocol: 'kafka', async: true },
            { id: 'k-g', from: 'kafka', to: 'gsi', protocol: 'redis', async: true, label: 'index update (async)' },
            { id: 'a-g', from: 'api', to: 'gsi', protocol: 'redis' },
          ],
          flows: [
            {
              id: 'by-customer', name: 'List a customer\'s orders', steps: [
                { edge: 'c-a' },
                { edge: 'a-s1', note: 'hash(customer 42) → shard 1: a single-shard range scan' },
                { edge: 'a-s1', reverse: true },
                { edge: 'c-a', reverse: true },
              ],
            },
            {
              id: 'by-number', name: 'Look up order by number', steps: [
                { edge: 'c-a', note: 'the query has no customer id' },
                { edge: 'a-g', note: 'global index gives customer id (may lag behind writes)' },
                { edge: 'a-g', reverse: true },
                { edge: 'a-s1', note: 'then one shard, instead of asking all four' },
                { edge: 'a-s1', reverse: true },
                { edge: 'c-a', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The partition key follows the dominant access pattern (everything for one customer), so those queries and their transactions stay on one shard. The secondary access path (by order number) uses a global index fed asynchronously from the change stream, trading a little staleness for avoiding scatter-gather across every shard.",
    ),
  },
  tradeoffs: md(
    "- **Hash partitioning**: even spread, no sequential hot spots. Loses efficient range scans on the key; resizing needs consistent hashing or fixed virtual partitions (next lesson).\n- **Range partitioning**: efficient scans, natural splitting of busy ranges. Monotonic keys create a write hot spot at the end; needs active rebalancing.\n- **Key = tenant/user id**: single-partition queries and local transactions for the common path. Large tenants become hot partitions; cross-tenant analytics must scatter.\n- **Salting hot keys**: spreads writes for the hottest values. Reads of those values must fan out over all salts and merge.\n- **Global secondary indexes**: cheap reads by a second attribute. Extra write cost and eventual consistency of the index.\n- **Scatter-gather**: no extra structures. Every such query costs N partition reads and the slowest partition's latency.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"hash/fnv"
	"math/rand/v2"
)

const partitions = 8

func hashTo(key string) int {
	h := fnv.New32a()
	h.Write([]byte(key))
	return int(h.Sum32() % partitions)
}

type Event struct {
	User    string
	Country string
	Minute  int // minute of the day the event was written
}

// skew = busiest partition / average partition. 1.0 is perfectly even.
func report(name string, events []Event, part func(i int, e Event) int) {
	loads := make([]int, partitions)
	for i, e := range events {
		loads[part(i, e)]++
	}
	busiest := 0
	for _, l := range loads {
		busiest = max(busiest, l)
	}
	avg := float64(len(events)) / partitions
	fmt.Printf("%-22s %v skew %.2f\\n", name, loads, float64(busiest)/avg)
}

func main() {
	rng := rand.New(rand.NewPCG(42, 1))
	countries := []string{"US", "IN", "BR", "DE", "JP", "GB", "FR", "NG", "MX", "KE"}
	zipf := rand.NewZipf(rng, 1.2, 1, 9) // a few countries dominate
	var events []Event
	for i := range 40000 {
		user := fmt.Sprintf("u%d", rng.IntN(5000))
		if rng.IntN(100) < 15 {
			user = "celebrity" // one account produces 15% of all writes
		}
		events = append(events, Event{user, countries[zipf.Uint64()], 600 + i/1000})
	}

	// Range partitioning by time: each partition owns 3 hours of the day.
	report("range by time", events, func(_ int, e Event) int { return e.Minute / 180 % partitions })
	report("hash(country)", events, func(_ int, e Event) int { return hashTo(e.Country) })
	report("hash(user)", events, func(_ int, e Event) int { return hashTo(e.User) })
	// Salt the known hot key: spread its writes over 8 sub-keys.
	report("hash(user), salted hot", events, func(i int, e Event) int {
		if e.User == "celebrity" {
			return hashTo(fmt.Sprintf("%s#%d", e.User, i%8))
		}
		return hashTo(e.User)
	})
}`,
    expectedOutput: `range by time          [0 0 0 40000 0 0 0 0] skew 8.00
hash(country)          [1171 17707 4405 0 1932 5368 7092 2325] skew 3.54
hash(user)             [4187 4337 4183 4312 4303 4282 10309 4087] skew 2.06
hash(user), salted hot [4964 5090 4966 5059 5014 5016 5070 4821] skew 1.02`,
  },
  walkthrough: [
    { lines: [9, 15], text: "Eight partitions; `hashTo` maps a key to one with FNV-1a." },
    { lines: [17, 35], text: "`report` counts how many events land on each partition and prints **skew**: busiest partition divided by the average. 1.0 is perfectly even; 8.0 means one partition takes everything." },
    { lines: [37, 48], text: "40,000 synthetic writes from a seeded generator: 5,000 ordinary users plus one **celebrity** account that produces 15% of all writes; countries follow a Zipf distribution so a few dominate. Events are written over about 40 minutes." },
    { lines: [50, 51], text: "**Range by time**: every partition owns three hours of the day, so everything written now goes to one partition. Skew 8.00: seven partitions idle." },
    { lines: [52, 52], text: "**Hash of country**: only ten distinct values and a heavily skewed distribution. One partition gets 17,707 writes, another none. Skew 3.54." },
    { lines: [53, 53], text: "**Hash of user**: thousands of distinct values, so ordinary users spread well, but the celebrity's 15% all lands on one partition. Skew 2.06: high cardinality is not enough." },
    { lines: [54, 60], text: "**Salting** the one known hot key across eight sub-keys spreads its writes too. Skew 1.02. The price: reading the celebrity's data now means querying eight sub-keys." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'sharding' } },
    instructions: md(
      "**Simulation**, then Go.",
      "1. In the sharding lab, insert rows with a skewed key (most rows share one value) and look at rows per shard. Then run a query filtered by the shard key and one filtered by another column: count the shards each one visits.\n2. In the Go example, change the celebrity share from 15% to 40% (`rng.IntN(100) < 40`). Predict the skew for `hash(user)`, then run. Is salting with 8 sub-keys still enough?\n3. Partition by `hash(fmt.Sprint(e.Minute))` instead of the time range. Does hashing a timestamp fix the hot spot? (Within one minute, every write still has the same key: hashing distributes *distinct* keys, and there are only about 40 distinct minutes.)\n4. Design question: the most common query is *last 20 posts by user X*, and a few users post a thousand times more than others. Which key would you choose, and what would you do for those few users?",
    ),
  },
  production: md(
    "- **Model the access patterns first**: list the top queries and writes with their rates, then choose the key that makes the most frequent ones single-partition.\n- **Measure skew continuously**: per-partition request rate, storage and CPU; top keys by request count (sampled). Alert when the busiest partition exceeds the average by a set factor.\n- **Plan for big tenants**: in multi-tenant systems the largest customer can be orders of magnitude bigger than the median one. Decide early whether large tenants get their own partitions.\n- **Avoid monotonic leading keys** in range-partitioned stores: prefix with a hash, reverse the id, or use random identifiers (UUIDv4) instead of sequential ones.\n- **Changing the key later is a migration**: every row moves. The next lesson covers resharding, but the cheapest resharding is the one a good key choice avoids.",
  ),
  mistakes: [
    {
      title: 'Partitioning by a low-cardinality attribute',
      explanation: "`country`, `status` or `plan_type` have few values and very uneven distributions. You get as many useful partitions as there are popular values, and the biggest one dominates. Use a high-cardinality identifier, possibly combined with the attribute.",
    },
    {
      title: 'Leading a range key with a timestamp or sequential id',
      explanation: "All new writes have the largest key and go to the last range. Throughput is capped at one partition no matter how many you have. Prefix with a hash or a well-distributed id, or use hash partitioning.",
    },
    {
      title: 'Choosing a key the main query does not use',
      explanation: "Partitioning orders by `order_id` spreads writes perfectly, but if the main page lists *a customer's* orders, every page view scatters to all partitions. Partition by what the dominant reads filter on.",
    },
    {
      title: 'Salting every key',
      explanation: "Salting multiplies read cost by the number of salts. Apply it only to keys you have measured as hot, and keep the list of salted keys somewhere readers can find it.",
    },
  ],
  bestPractices: [
    "Pick a high-cardinality key that the dominant queries filter on.",
    "Use compound keys: a well-spread prefix for distribution, an ordering suffix for range scans within a partition.",
    "Never lead a range-partitioned key with a monotonically increasing value.",
    "Measure per-partition load and top keys; salt or isolate only the keys that are actually hot.",
    "Serve secondary access paths with global indexes or denormalized copies rather than routine scatter-gather.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'The last 100 orders (ids 3000–3099) are written. How do range and hash partitioning spread them over 4 partitions?',
      code: `package main

import "fmt"

func main() {
	// Orders are partitioned by order id. Ids increase over time.
	// Range partitioning: p0 = ids 0-999, p1 = 1000-1999, p2 = 2000-2999, p3 = 3000+.
	// Hash partitioning: id % 4.
	var rangeLoad, hashLoad [4]int
	for id := 3000; id < 3100; id++ { // the last 100 orders written today
		rangeLoad[min(id/1000, 3)]++
		hashLoad[id%4]++
	}
	fmt.Println("range:", rangeLoad)
	fmt.Println("hash: ", hashLoad)
}`,
      answer: `range: [0 0 0 100]
hash:  [25 25 25 25]`,
      explanation: "With range partitioning all recent ids fall in the last range, so one partition takes every write. `id % 4` sends consecutive ids to different partitions: an even 25 each.",
    },
    {
      kind: 'mcq',
      prompt: 'A social app partitions posts by `hash(user_id)` across 64 partitions. One partition is at 100% while the rest are near 20%. Most likely cause?',
      options: [
        'Too few partitions',
        'A single very active user (a hot key) whose writes all hash to that partition',
        'Hash functions are not uniform',
        'Range partitioning was used by mistake',
      ],
      answer: 1,
      explanation: "Hashing spreads distinct keys, but all traffic for one key goes to one partition. Find the top keys; salt or isolate the hot one.",
    },
    {
      kind: 'mcq',
      prompt: 'What is the main cost of salting a hot key into 8 sub-keys?',
      options: [
        'Writes become slower',
        'Reading all of that key\'s data requires querying all 8 sub-keys and merging the results',
        'The data uses 8 times more storage',
        'It breaks hash partitioning for other keys',
      ],
      answer: 1,
      explanation: "Writes spread out; reads fan out. Each write still stores one copy, but a full read of the key touches every salt.",
    },
    {
      kind: 'mcq',
      prompt: 'A multi-tenant SaaS runs almost every query within one tenant and needs transactions across a tenant\'s tables. Best partition key?',
      options: ['Row id', 'Created-at timestamp', 'Tenant id (leading every table\'s key)', 'Country'],
      answer: 2,
      explanation: "Co-locating each tenant's rows on one partition keeps the common queries and transactions single-partition. Very large tenants may need special handling.",
    },
  ],
  exercises: [
    {
      id: 'b5-part-hot-keys',
      title: 'Find hot keys and salt them',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement two helpers for hot-key handling:",
        "- `HotKeys(counts, factor)`: return every key whose count is **strictly greater** than `factor × mean`, where mean is the average count per key. Order them busiest first; break ties by key name ascending. Return an empty result for no keys.\n- `SaltedKey(key, seq, salts)`: return `key#N` with `N = seq % salts`, spreading a hot key's writes over `salts` sub-keys. With `salts <= 1`, return `key` unchanged.",
      ),
      starter: `package main

import (
	"fmt"
)

// HotKeys returns the keys whose count is more than factor times the mean
// count per key, busiest first (ties broken by key name, ascending).
func HotKeys(counts map[string]int, factor float64) []string {
	// TODO
	return nil
}

// SaltedKey spreads writes for a hot key over \`salts\` sub-keys:
// "key#0" .. "key#<salts-1>", chosen by seq % salts. With salts <= 1 the key
// is returned unchanged.
func SaltedKey(key string, seq, salts int) string {
	// TODO
	return key
}

func main() {
	counts := map[string]int{"a": 10, "b": 12, "star": 400, "c": 9, "big": 90}
	fmt.Println(HotKeys(counts, 2))
	fmt.Println(SaltedKey("star", 13, 4))
}`,
      solution: `package main

import (
	"cmp"
	"fmt"
	"slices"
)

// HotKeys returns the keys whose count is more than factor times the mean
// count per key, busiest first (ties broken by key name, ascending).
func HotKeys(counts map[string]int, factor float64) []string {
	if len(counts) == 0 {
		return nil
	}
	total := 0
	for _, c := range counts {
		total += c
	}
	mean := float64(total) / float64(len(counts))
	var hot []string
	for k, c := range counts {
		if float64(c) > factor*mean {
			hot = append(hot, k)
		}
	}
	slices.SortFunc(hot, func(a, b string) int {
		if c := cmp.Compare(counts[b], counts[a]); c != 0 {
			return c
		}
		return cmp.Compare(a, b)
	})
	return hot
}

// SaltedKey spreads writes for a hot key over \`salts\` sub-keys:
// "key#0" .. "key#<salts-1>", chosen by seq % salts. With salts <= 1 the key
// is returned unchanged.
func SaltedKey(key string, seq, salts int) string {
	if salts <= 1 {
		return key
	}
	return fmt.Sprintf("%s#%d", key, seq%salts)
}

func main() {
	counts := map[string]int{"a": 10, "b": 12, "star": 400, "c": 9, "big": 90}
	fmt.Println(HotKeys(counts, 2))
	fmt.Println(SaltedKey("star", 13, 4))
}`,
      hints: [
        "Sum the counts, divide by `len(counts)` for the mean, then collect keys with `float64(c) > factor*mean`.",
        "Sort with `slices.SortFunc`, comparing counts in descending order first, then names with `cmp.Compare`.",
        "`fmt.Sprintf(\"%s#%d\", key, seq%salts)` builds the salted key.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"reflect"
	"testing"
)

func TestHotKeys(t *testing.T) {
	tests := []struct {
		name   string
		counts map[string]int
		factor float64
		want   []string
	}{
		{"one star", map[string]int{"a": 10, "b": 12, "star": 400, "c": 9}, 2, []string{"star"}},
		// total 521, mean 104.2; > 208.4 → star only; > 52.1 → star, big
		{"two hot, busiest first", map[string]int{"a": 10, "b": 12, "star": 400, "c": 9, "big": 90}, 0.5, []string{"star", "big"}},
		{"ties by name", map[string]int{"y": 50, "x": 50, "a": 1, "b": 1, "c": 1, "d": 1}, 1.5, []string{"x", "y"}},
		{"strictly greater", map[string]int{"a": 2, "b": 1, "c": 0}, 2, nil},
		{"even load", map[string]int{"a": 5, "b": 5, "c": 5}, 1.1, nil},
		{"empty", map[string]int{}, 2, nil},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := HotKeys(tc.counts, tc.factor)
			if len(got) == 0 && len(tc.want) == 0 {
				return
			}
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("HotKeys = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestSaltedKey(t *testing.T) {
	tests := []struct {
		key        string
		seq, salts int
		want       string
	}{
		{"star", 13, 4, "star#1"},
		{"star", 0, 4, "star#0"},
		{"star", 7, 8, "star#7"},
		{"star", 8, 8, "star#0"},
		{"plain", 5, 1, "plain"},
		{"plain", 5, 0, "plain"},
	}
	for _, tc := range tests {
		if got := SaltedKey(tc.key, tc.seq, tc.salts); got != tc.want {
			t.Errorf("SaltedKey(%q, %d, %d) = %q, want %q", tc.key, tc.seq, tc.salts, got, tc.want)
		}
	}
}` },
      expectedOutputDescription: 'Hot keys are found with a strict threshold and sorted busiest first; salted keys cycle through key#0..key#(salts-1).',
    },
  ],
  realWorld: md(
    "- **Amazon DynamoDB** guidance on partition key design explains how uneven key access causes hot partitions and recommends write sharding with random or calculated suffixes ([Partition key design](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html), [Write sharding](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-sharding.html)).\n- **Google Cloud Spanner** and **Bigtable** documentation warn against primary or row keys that start with a timestamp or monotonically increasing value because they concentrate writes ([Spanner schema design](https://cloud.google.com/spanner/docs/schema-design), [Bigtable schema design](https://cloud.google.com/bigtable/docs/schema-design)).\n- **MongoDB** describes shard key cardinality, frequency and monotonicity as the criteria for a good shard key ([Choose a shard key](https://www.mongodb.com/docs/manual/core/sharding-choose-a-shard-key/)).",
  ),
  goConnection: {
    lessons: ['l5-repository', 'l2-interfaces', 'l5-connection-pooling'],
    note: md(
      "In a Go service, shard routing belongs behind the repository layer: a `Router` maps a key to a `*sql.DB` (one pool per shard), and repository methods take the partition key explicitly (`ListOrders(ctx, customerID)`) so callers cannot accidentally issue an unrouted query. Keep `hash/fnv` or another stable hash for routing; never Go's map iteration order or `hash/maphash` with a random seed, which differ between processes.",
    ),
  },
  summary: [
    'A partition key must spread load and keep data that is read together on one partition.',
    'Hash partitioning spreads distinct keys; range partitioning keeps scans cheap but turns monotonic keys into hot spots.',
    'High cardinality is necessary but not sufficient: one hot key still lands on one partition.',
    'Salting spreads a hot key\'s writes at the cost of fan-out reads; apply it only where measured.',
    'Queries without the key need scatter-gather or a (usually asynchronous) global secondary index.',
  ],
  furtherReading: [
    { title: 'DynamoDB: Best practices for designing partition keys', url: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html', kind: 'official' },
    { title: 'DynamoDB: Using write sharding', url: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-sharding.html', kind: 'official' },
    { title: 'Cloud Spanner: Schema design best practices', url: 'https://cloud.google.com/spanner/docs/schema-design', kind: 'official' },
    { title: 'MongoDB: Choose a shard key', url: 'https://www.mongodb.com/docs/manual/core/sharding-choose-a-shard-key/', kind: 'official' },
    { title: 'Citus: Choosing a distribution column', url: 'https://docs.citusdata.com/en/stable/sharding/data_modeling.html', kind: 'official' },
  ],
  glossary: ['sd-partition-key', 'sd-sharding', 'sd-hot-spot', 'sd-hot-key', 'sd-consistent-hashing', 'sd-salting'],
  thinking: {
    model:
      'A partition key is a sorting hat that sends each record to one shelf. A good one spreads the work evenly across shelves and puts things that are read together on the same shelf; you rarely get both for free.',
    questions: [
      'What is the most important query, and which key does it filter by?',
      'How many distinct key values exist, and how skewed is traffic among them?',
      'Is the key monotonic (timestamps, sequential ids), so range partitioning would send all new writes to one place?',
      'Which queries do not use the key, and how will they be served?',
      'Can the key change for a record, forcing a move between partitions?',
    ],
    approach: [
      'List the access patterns and pick the key that the hottest path filters by.',
      'Check cardinality and skew from real or estimated data; look for a top key carrying a large share.',
      'Choose hash partitioning for spread, range partitioning for scans, or a compound key (hash prefix plus range suffix) for both.',
      'Salt only the measured hot keys, and accept fan-out reads for them.',
      'Serve other queries with a secondary index, a separate read model or scatter-gather, and know which one you chose.',
    ],
    rulesOfThumb: [
      'High cardinality is necessary but not enough; one celebrity key still lands on one partition.',
      'Do not lead a range key with a timestamp unless you want one hot partition.',
      'The key you choose is hard to change later; spend time on it.',
      'Global secondary indexes are usually updated asynchronously; expect them to lag.',
    ],
    misconceptions: [
      {
        myth: 'A unique id per record always gives even load.',
        reality: 'Storage spreads evenly, but traffic can still concentrate on a few popular records.',
      },
      {
        myth: 'Salting every key is a safe default.',
        reality: 'It makes every read a fan-out; salt only keys that are measured hot.',
      },
    ],
    models: ['read-write-ratio', 'find-the-bottleneck', 'name-the-tradeoff'],
  },
}
