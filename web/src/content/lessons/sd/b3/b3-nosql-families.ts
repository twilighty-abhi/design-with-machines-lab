import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-nosql-families',
  moduleId: 'b3-m7-nosql',
  title: 'Key-value, document, wide-column and graph stores',
  minutes: 35,
  objectives: [
    'Describe the data model of key-value, document, wide-column and graph stores, and the query each makes cheap',
    'Explain how each family partitions data, and why queries that do not name the partition key are expensive',
    'Design partition and sort keys from access patterns, including secondary indexes and their consistency',
    'State what DynamoDB, Cassandra, MongoDB and graph databases guarantee about transactions and consistency',
    'Implement a partition-key/sort-key store and a two-hop graph traversal in Go',
  ],
  skills: ['databases', 'distributed', 'system-design'],
  glossary: ['sd-key-value-store', 'sd-document-store', 'sd-wide-column-store', 'sd-graph-database', 'sd-partition-key', 'sd-consistent-hashing', 'sd-eventual-consistency', 'sd-denormalization', 'sd-polyglot-persistence', 'sd-hot-key', 'sd-lsm-tree'],
  intro: md(
    "\"NoSQL\" is not one thing. It is a label for several data models that gave up parts of the relational model (joins, a fixed schema, multi-row transactions, ad hoc queries) to get something else: horizontal scaling by default, predictable latency at any size, flexible documents, or fast traversal of relationships.",
    "There are four big families. **Key-value** stores map an opaque key to a value. **Document** stores keep self-describing records (JSON-like) and can index fields inside them. **Wide-column** stores (a confusing name) keep rows grouped into partitions, sorted inside each partition. **Graph** databases store nodes and the relationships between them as first-class data.",
    "The common thread: in the scale-out families, you design the keys **from the queries**. A relational schema is designed from the data and then serves almost any query; a DynamoDB or Cassandra table is designed for a short list of access patterns and serves those very well and anything else badly. Knowing that difference is most of choosing well.",
  ),
  analogy: md(
    "A **key-value** store is a coat check: hand over a ticket, get exactly one coat back, fast. You cannot ask \"all the red coats\". A **document** store is a folder per customer: everything about them in one place, easy to read together, awkward to compare across folders. A **wide-column** store is a set of ledgers, one per customer, each sorted by date: \"customer 7's entries in March\" is a quick flip, \"every entry over 100 euros\" means reading every ledger. A **graph** database is a map of who knows whom: \"friends of friends\" is following strings, where in a filing cabinet it would be a cross-referencing marathon.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'consistent-hashing' } },
    caption: md(
      "Most scale-out key-value and wide-column stores hash the partition key onto a ring of nodes, as in this **model**: Dynamo-style systems such as Cassandra place partitions by token, with virtual nodes for balance. Add a node and only the keys in the ranges it takes over move. The lesson's main point follows from the picture: a request that names a key goes to one place; a request that does not must ask every node.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'sharding' } },
      caption: md(
        "The same idea as a **simulation** of shards: queries that filter on the shard key hit one shard, and others fan out to all of them and wait for the slowest. In a NoSQL store the partition key plays the role of the shard key, and the store usually makes the fan-out explicit and expensive (DynamoDB `Scan`, Cassandra `ALLOW FILTERING`).",
      ),
    },
  ],
  internals: md(
    "### Key-value stores",
    "The interface is `GET key`, `PUT key value`, `DELETE key`, sometimes with a TTL or a compare-and-set. The store does not look inside the value, so it can partition by hashing the key and needs no query planner. Examples: Redis (in memory, with rich value types; covered in its own lessons), etcd (strongly consistent, for small configuration data), and DynamoDB used with only a partition key. Fit: sessions, feature flags, caches, idempotency keys, counters.",
    "### Document stores (MongoDB as the example)",
    "- Records are documents (MongoDB stores BSON, a binary JSON-like format) grouped in collections; documents in one collection need not share a shape, though you can enforce a JSON Schema validator.\n- You model to **embed** what is read together (an order with its line items) and **reference** what is shared or unbounded (the product catalog).\n- Secondary indexes on any field, including fields in nested documents and arrays, so ad hoc queries work better than in key-value stores.\n- A write to **one document is atomic**. Multi-document ACID transactions exist (MongoDB documents them for replica sets from 4.0 and sharded clusters from 4.2) but cost more, and the documentation still recommends modeling so most operations touch one document.\n- Scaling out: a collection is sharded by a **shard key** (ranged or hashed); queries without it are broadcast to all shards.",
    "### Wide-column / partitioned row stores",
    "- **Cassandra:** a table's primary key is a **partition key** plus optional **clustering columns**. The partition key is hashed to a token that decides which nodes store the partition; clustering columns sort rows inside it. Efficient queries name the partition key and constrain clustering columns in order; anything else is rejected unless you add `ALLOW FILTERING`. Storage is an LSM tree. Consistency is **tunable per request** (`ONE`, `QUORUM`, `LOCAL_QUORUM`, `ALL`); with replication factor 3, writing and reading at `QUORUM` makes the read overlap the write. Lightweight transactions (`IF NOT EXISTS`) give compare-and-set on one partition at the cost of a Paxos round.\n- **DynamoDB:** a table has a partition key and optional sort key. Items with the same partition key are stored together, ordered by sort key. `Query` takes one partition key value and a condition on the sort key; `Scan` reads the whole table. Reads are eventually consistent by default; strongly consistent reads are available on tables and local secondary indexes, but **global secondary indexes (GSIs) support only eventually consistent reads**, because they are updated asynchronously. Transactions (`TransactWriteItems`) group a limited number of items.\n- **Bigtable / HBase** sort the whole table by row key and split it into contiguous ranges (tablets, regions), so prefix scans over row keys are cheap and row-key design (avoiding monotonic prefixes) is the main skill.",
    "### Graph databases",
    "A **property graph** (Neo4j, among others) stores nodes and relationships, both with properties, and queries them with patterns: `MATCH (a:Person {name:'ann'})-[:KNOWS]->()-[:KNOWS]->(fof) RETURN DISTINCT fof`. Relationships are stored with direct references from each node, so expanding a neighborhood costs time proportional to the neighbors visited, not to the size of the whole graph. That makes deep or variable-length traversals (fraud rings, recommendations, dependency graphs) natural. The cost is partitioning: a graph cut across machines turns traversals into network hops, so many graph databases scale reads with replicas rather than by sharding the graph.",
    "### What \"NoSQL\" does not mean",
    "It does not mean no schema (the schema moves into the application and the key design), no transactions (most now offer some), or always eventual consistency (etcd is linearizable; DynamoDB and MongoDB offer strong reads). And SQL databases borrowed back: PostgreSQL's `jsonb` with GIN indexes is a capable document store, and recursive CTEs answer graph queries of modest depth.",
    "### Simplifications in the Go example",
    "The example keeps one process-local map of partitions, counts items read as a stand-in for capacity units, and models the GSI's asynchronous update as an explicit queue. Real stores also replicate each partition, split partitions as they grow, and charge by size as well as count.",
  ),
  deepDive: md(
    "### Single-table design (DynamoDB)",
    "Because there are no joins, DynamoDB practitioners often put several entity types in **one table** with generic key names, so that one `Query` returns everything a screen needs:",
    fence(`PK               SK                                 attributes
CUSTOMER#00000007  PROFILE                            name, email
CUSTOMER#00000007  ORDER#2026-03-17T10:02:00Z#00000073  status, total
CUSTOMER#00000007  ORDER#2026-06-17T08:40:00Z#00000076  status, total
GSI1PK=STATUS#FAILED  GSI1SK=ORDER#2026-06-17...          (projected into a GSI)`, 'text'),
    "`Query PK = CUSTOMER#00000007` returns the profile and all orders in one round trip, sorted. `begins_with(SK, 'ORDER#2026-03')` narrows it to March. A GSI keyed on status serves the \"failed orders\" screen. The price: every new screen may need a new index or a migration of keys, and the data model is unreadable without the list of access patterns that shaped it.",
    "### The same model in Cassandra",
    fence(`CREATE TABLE orders_by_customer (
  customer_id bigint,
  placed_at   timestamp,
  order_id    bigint,
  status      text,
  PRIMARY KEY ((customer_id), placed_at, order_id)
) WITH CLUSTERING ORDER BY (placed_at DESC, order_id ASC);

-- efficient: one partition, a clustering range
SELECT * FROM orders_by_customer WHERE customer_id = 7 AND placed_at >= '2026-03-01';
-- rejected unless you add ALLOW FILTERING (which reads every partition)
SELECT * FROM orders_by_customer WHERE status = 'FAILED';`, 'sql'),
    "Cassandra's answer to the second query is usually **another table** (`orders_by_status`), written alongside the first: denormalization by design. Keeping the two in sync is the application's job (a logged batch helps with atomicity across the two tables, not with isolation).",
    "### Hot partitions",
    "All of a partition's traffic lands on the nodes that own it. A celebrity's timeline, a global counter, or `PK = DATE#today` for every write concentrates load on one partition no matter how big the cluster is. Fixes: add a high-cardinality component to the key, spread a hot key over N suffixes (`COUNTER#3`) and sum on read, or cache hot reads.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Polyglot persistence: each store for the access pattern it is good at',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Web and mobile', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 230, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Shop API (Go)', x: 420, y: 300, replicas: 3 },
            { id: 'pg', kind: 'postgres', label: 'Postgres: orders, payments (source of truth)', x: 700, y: 160, replicas: 2, config: { model: 'relational + jsonb', why: 'transactions, constraints, ad hoc queries' } },
            { id: 'kv', kind: 'redis', label: 'Redis: sessions, carts', x: 700, y: 300, replicas: 2, config: { role: 'session store', model: 'key-value with TTL' } },
            { id: 'feed', kind: 'external-api', label: 'Managed wide-column store: activity feed', x: 700, y: 440, config: { model: 'PK=user, SK=time', timeout: '200ms' } },
            { id: 'kafka', kind: 'kafka', label: 'Change events', x: 420, y: 520, replicas: 3 },
            { id: 'indexer', kind: 'worker', label: 'Search indexer', x: 640, y: 560, replicas: 2 },
            { id: 'search', kind: 'search', label: 'Product search', x: 900, y: 520, replicas: 2 },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 420, y: 90 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'pg', protocol: 'sql', label: 'orders (ACID)' },
            { id: 'e4', from: 'api', to: 'kv', protocol: 'redis', label: 'GET/SET session' },
            { id: 'e5', from: 'api', to: 'feed', protocol: 'https', label: 'Query PK=user' },
            { id: 'e6', from: 'api', to: 'kafka', protocol: 'kafka', async: true, label: 'product changed' },
            { id: 'e7', from: 'kafka', to: 'indexer', protocol: 'kafka', async: true },
            { id: 'e8', from: 'indexer', to: 'search', protocol: 'https', label: 'index document' },
            { id: 'e9', from: 'api', to: 'search', protocol: 'https', label: 'text query' },
            { id: 'e10', from: 'api', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'f1', name: 'Open the home screen',
              steps: [
                { edge: 'e1' },
                { edge: 'e2' },
                { edge: 'e4', note: 'Session by key: one hash lookup in memory.' },
                { edge: 'e4', reverse: true },
                { edge: 'e5', note: 'Activity feed: one partition (the user), newest items first by sort key, LIMIT 20. Latency stays flat as the table grows to billions of items.' },
                { edge: 'e5', reverse: true },
                { edge: 'e3', note: 'Recent orders with totals and status: a relational query with an index on (customer_id, created_at).' },
                { edge: 'e3', reverse: true },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
            {
              id: 'f2', name: 'Product update reaches search',
              steps: [
                { edge: 'e6', note: 'Published after the database commit (ideally via an outbox).' },
                { edge: 'e7' },
                { edge: 'e8', note: 'The search index is a derived, eventually consistent copy.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each store owns the access pattern it is built for: PostgreSQL holds the data that needs transactions and constraints, Redis holds short-lived key-value state, a partitioned wide-column table holds a huge append-mostly feed read by one key, and a search engine holds a derived index. Every extra store is another system to operate, back up, secure and keep consistent, so each one must earn its place; many products run happily on PostgreSQL alone.",
    ),
  },
  tradeoffs: md(
    "- **Flexibility of queries vs predictability at scale.** A relational database answers questions you did not anticipate; a partitioned key-value or wide-column store answers the anticipated ones in constant time at any size, and the rest with full scans.\n- **Joins vs denormalization.** Without joins you duplicate data into the shape each read needs (another table, another GSI, an embedded copy). Reads get cheap; writes multiply and consistency between copies becomes your problem.\n- **Document embedding vs referencing.** Embed what is read together and bounded in size; reference what is shared, updated independently, or grows without limit (comments on a viral post).\n- **Consistency.** Many stores default to eventually consistent reads (DynamoDB, Cassandra at `ONE`) because it is cheaper and more available; strong reads exist but cost latency or availability. Secondary indexes are often eventually consistent even when the base table is not.\n- **Graph vs relational for relationships.** A graph database shines for deep, variable-length traversals; for one or two hops with good indexes, SQL joins or a recursive CTE are usually enough and keep one system.\n- **Operational cost.** Managed services (DynamoDB, Atlas, Bigtable) remove most operations but lock you into their API and pricing model; self-run Cassandra clusters need real expertise (repair, compaction, tombstones).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
	"strings"
)

// Item is one row in a partition-key + sort-key store (the model behind
// DynamoDB tables and Cassandra partitions with clustering columns).
type Item struct {
	PK, SK string
	Attrs  map[string]string
}

// Table keeps each partition's items sorted by SK, like rows inside a partition.
type Table struct {
	parts map[string][]Item
	reads int // items read, a stand-in for the capacity a query consumes
}

func NewTable() *Table { return &Table{parts: map[string][]Item{}} }

func (t *Table) Put(it Item) {
	p := t.parts[it.PK]
	i, found := slices.BinarySearchFunc(p, it.SK, func(x Item, sk string) int { return strings.Compare(x.SK, sk) })
	if found {
		p[i] = it // same primary key: overwrite
	} else {
		p = slices.Insert(p, i, it)
	}
	t.parts[it.PK] = p
}

// Query is the efficient path: one partition, a contiguous SK range.
func (t *Table) Query(pk, skPrefix string) []Item {
	p := t.parts[pk]
	i, _ := slices.BinarySearchFunc(p, skPrefix, func(x Item, sk string) int { return strings.Compare(x.SK, sk) })
	var out []Item
	for ; i < len(p) && strings.HasPrefix(p[i].SK, skPrefix); i++ {
		t.reads++
		out = append(out, p[i])
	}
	return out
}

// Scan is the fallback for an access pattern the keys were not designed for.
func (t *Table) Scan(match func(Item) bool) []Item {
	var out []Item
	pks := make([]string, 0, len(t.parts))
	for pk := range t.parts {
		pks = append(pks, pk)
	}
	slices.Sort(pks) // deterministic order for the demo
	for _, pk := range pks {
		for _, it := range t.parts[pk] {
			t.reads++
			if match(it) {
				out = append(out, it)
			}
		}
	}
	return out
}

func sks(items []Item) []string {
	var out []string
	for _, it := range items {
		out = append(out, it.SK)
	}
	return out
}

func main() {
	t := NewTable()
	statuses := []string{"PLACED", "SHIPPED", "DELIVERED"}
	for c := 1; c <= 50; c++ {
		pk := fmt.Sprintf("CUSTOMER#%03d", c)
		t.Put(Item{PK: pk, SK: "PROFILE", Attrs: map[string]string{"name": fmt.Sprintf("c%d", c)}})
		for o := 1; o <= 6; o++ {
			sk := fmt.Sprintf("ORDER#2026-%02d-%02d#%04d", o, 10+c%15, c*10+o)
			st := statuses[(c+o)%3]
			if c == 7 && o == 6 {
				st = "FAILED"
			}
			t.Put(Item{PK: pk, SK: sk, Attrs: map[string]string{"status": st}})
		}
	}

	// Access pattern 1: a customer's orders in March. ISO dates in the SK sort chronologically.
	got := t.Query("CUSTOMER#007", "ORDER#2026-03")
	fmt.Println("Q1 orders of 007 in March:", sks(got), "items read:", t.reads)

	// Access pattern 2: everything about one customer (profile + orders): one partition.
	t.reads = 0
	got = t.Query("CUSTOMER#007", "")
	fmt.Println("Q2 customer 007 items:", len(got), "items read:", t.reads)

	// Access pattern 3 was not designed for: find FAILED orders. Full scan.
	t.reads = 0
	got = t.Scan(func(it Item) bool { return it.Attrs["status"] == "FAILED" })
	fmt.Println("Q3 failed orders:", sks(got), "items read:", t.reads)

	// Fix: a secondary index keyed by status (like a DynamoDB GSI), maintained
	// asynchronously, so it can briefly miss recent writes.
	gsi := NewTable()
	var pending []Item
	t.Put(Item{PK: "CUSTOMER#012", SK: "ORDER#2026-07-01#9999", Attrs: map[string]string{"status": "FAILED"}})
	pending = append(pending, Item{PK: "STATUS#FAILED", SK: "ORDER#2026-07-01#9999"})
	gsi.Put(Item{PK: "STATUS#FAILED", SK: "ORDER#2026-06-17#0076"}) // already propagated
	gsi.reads = 0
	fmt.Println("GSI before propagation:", sks(gsi.Query("STATUS#FAILED", "")), "items read:", gsi.reads)
	for _, it := range pending {
		gsi.Put(it)
	}
	gsi.reads = 0
	fmt.Println("GSI after propagation: ", sks(gsi.Query("STATUS#FAILED", "")), "items read:", gsi.reads)
}`,
    expectedOutput: `Q1 orders of 007 in March: [ORDER#2026-03-17#0073] items read: 1
Q2 customer 007 items: 7 items read: 7
Q3 failed orders: [ORDER#2026-06-17#0076] items read: 350
GSI before propagation: [ORDER#2026-06-17#0076] items read: 1
GSI after propagation:  [ORDER#2026-06-17#0076 ORDER#2026-07-01#9999] items read: 2`,
  },
  walkthrough: [
    { lines: [9, 22], text: "An `Item` has a partition key, a sort key and free-form attributes: no fixed schema. The table maps each partition key to a slice kept sorted by sort key, the way DynamoDB and Cassandra store a partition's rows together in clustering order." },
    { lines: [24, 33], text: "`Put` binary-searches the partition for the sort key and either overwrites (same primary key) or inserts in order, so the partition stays sorted." },
    { lines: [35, 45], text: "`Query` is the cheap path: go straight to one partition, binary-search to the first sort key with the prefix (like `begins_with(SK, :p)`), and read forward while the prefix matches. `reads` counts items touched." },
    { lines: [47, 64], text: "`Scan` is what you get for any other question: read every item in every partition and filter. Sorting partition keys only makes the demo deterministic." },
    { lines: [74, 88], text: "Fifty customers, each with a profile item and six orders. Order sort keys embed an ISO date and a zero-padded id, so string order equals time order." },
    { lines: [90, 97], text: "Q1 reads exactly the one matching item; Q2 fetches a customer's profile and all orders in one query, with no join, because they share a partition." },
    { lines: [99, 102], text: "Q3 asks a question the keys were not designed for: failed orders across customers. It reads all 350 items to find one. At a billion items this is a bill, not a query." },
    { lines: [104, 118], text: "The fix is a secondary index keyed by status. Like a DynamoDB GSI it is updated asynchronously, so a query right after a write can miss it: the new failed order appears only after propagation." },
  ],
  failureExperiment: {
    spec: { kind: 'concept', props: { concept: 'consistent-hashing' } },
    instructions: md(
      "Break a partitioned store with a bad key, in the model.",
      "1. Place a handful of keys on the ring and note which node owns each. **Expect:** roughly even spread with virtual nodes.\n2. Now imagine every write uses the same key (say `PK = DATE#2026-12-23` for all of today's events). **Expect:** however many nodes you add, all of today's writes go to the one node (and its replicas) owning that token: a hot partition.\n3. Add a node. **Expect:** only keys in the ranges it takes over move; the hot key either stays where it was or moves whole. Adding capacity did not help.\n4. Change the key to `DATE#2026-12-23#<shard 0..9>` (write sharding). **Expect:** ten tokens spread over the ring; reads must now query ten partitions and merge.",
      "Takeaway: in partitioned stores the key design, not the cluster size, decides the throughput of a single access pattern. In DynamoDB, CloudWatch shows throttled requests; in Cassandra, `nodetool tablehistograms` and per-partition size warnings point to the same problem.",
    ),
  },
  production: md(
    "- **Write down the access patterns first**, with expected rates and item sizes, then design keys and indexes for them. Revisit the list before every new feature.\n- **Watch partition heat and size.** Throttling on one partition, very large partitions (Cassandra logs warnings for large partitions) and growing tombstone counts are the classic incidents.\n- **Know your consistency per read.** In DynamoDB pass `ConsistentRead` where read-after-write matters (not available on GSIs). In Cassandra pick consistency levels so that reads and writes overlap (`QUORUM`/`QUORUM`, or `LOCAL_QUORUM` per datacenter).\n- **Backups and restores** behave differently from PostgreSQL: point-in-time restore exists in managed services but restores into a new table; plan how the application switches.\n- **Schema evolution is in code.** Old items keep old shapes; readers must handle missing attributes, and backfills are scans you pay for.\n- **From Go:** use the vendor SDKs (AWS SDK for Go v2, the gocql driver, the MongoDB Go driver), set context timeouts per call, and retry only idempotent operations, using conditional writes to make writes idempotent.",
  ),
  mistakes: [
    {
      title: 'Modeling a NoSQL table like a relational schema',
      explanation: "Creating one DynamoDB table per entity (`customers`, `orders`, `items`) and then joining them in Go turns one page load into dozens of round trips and makes every new question a scan. Start from the screens and their queries, put data that is read together under one partition key, and add secondary indexes for the other patterns.",
    },
    {
      title: 'Sort keys that do not sort the way you think',
      wrong: `sk := fmt.Sprintf("ORDER#%d", orderID)          // ORDER#10 < ORDER#9
sk := "ORDER#" + placed.Format(time.RFC1123)    // "Mon, 02 Jan ..." sorts by weekday`,
      right: `sk := fmt.Sprintf("ORDER#%s#%08d", placed.UTC().Format("2006-01-02T15:04:05Z"), orderID)`,
      explanation: "Sort keys compare as strings (or bytes). Numbers must be zero-padded to a fixed width, and times must be in a fixed zone and a big-endian format (year first) so that lexical order equals chronological order. Mixing time zones also breaks month prefixes: 00:30 on 1 March in Paris is still February in UTC.",
    },
    {
      title: 'Reading your own write from a global secondary index',
      wrong: `put(order{ID: 9999, Status: "FAILED"})
failed := queryGSI("STATUS#FAILED") // may not include 9999 yet`,
      explanation: "GSIs are maintained asynchronously and support only eventually consistent reads. A workflow that writes and immediately queries the index (\"show the user their new item in the filtered list\") will intermittently miss it. Read the item by its primary key with a strongly consistent read, or merge the just-written item into the response in the application.",
    },
    {
      title: 'Unbounded documents and partitions',
      explanation: "Embedding every comment in a post document, or using `PK = post_id` for all of a viral post's events, works in testing and fails in production: MongoDB documents have a size limit (16 MB), and very large or very hot partitions in Cassandra and DynamoDB cause latency spikes and throttling. Bound what one key holds: bucket by time (`POST#1#2026-12`) or move unbounded children to their own collection or table.",
    },
  ],
  bestPractices: [
    "List access patterns, rates and consistency needs before choosing a store or designing keys.",
    "Choose partition keys with high cardinality and even traffic; bucket or suffix keys that would be hot or unbounded.",
    "Design sort keys for lexical order: fixed-width numbers, UTC timestamps year-first, and prefixes for each entity type.",
    "Treat secondary indexes and duplicated tables as eventually consistent copies, and make writes idempotent with conditional writes.",
    "Use PostgreSQL's jsonb or recursive CTEs before adding a document or graph database for a small part of the workload.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A Cassandra table has `PRIMARY KEY ((user_id), created_at)`. Which query is efficient without `ALLOW FILTERING`?",
      options: [
        "`SELECT * FROM events WHERE created_at > '2026-12-01'`",
        "`SELECT * FROM events WHERE user_id = 42 AND created_at > '2026-12-01'`",
        "`SELECT * FROM events WHERE kind = 'login'`",
        "`SELECT count(*) FROM events`",
      ],
      answer: 1,
      explanation: "Naming the partition key sends the query to the replicas of one partition, and the range on the clustering column reads a contiguous, sorted slice of it. The others must touch every partition on every node.",
    },
    {
      kind: 'predict',
      prompt: "Sort keys are compared as strings. What does this print?",
      code: `package main

import (
	"fmt"
	"slices"
)

func main() {
	sks := []string{"ORDER#9", "ORDER#10", "ORDER#100", "ORDER#011"}
	slices.Sort(sks)
	fmt.Println(sks)
}`,
      answer: `[ORDER#011 ORDER#10 ORDER#100 ORDER#9]`,
      explanation: "String comparison is character by character: `0` < `1` < `9`, and a shorter string that is a prefix sorts first. Without fixed-width zero padding, `ORDER#9` sorts after `ORDER#100`, and a \"latest orders\" query returns the wrong items.",
    },
    {
      kind: 'mcq',
      prompt: "Which statement about DynamoDB read consistency is correct?",
      options: [
        "All reads are strongly consistent",
        "Global secondary indexes support strongly consistent reads if you pass ConsistentRead",
        "Tables and local secondary indexes offer strongly consistent reads; global secondary indexes are eventually consistent only",
        "DynamoDB offers no strongly consistent reads at all",
      ],
      answer: 2,
      explanation: "AWS documents eventually consistent reads as the default, with strongly consistent reads available on tables and LSIs. GSIs are updated asynchronously and support only eventually consistent reads.",
    },
    {
      kind: 'mcq',
      prompt: "Your app needs: orders with payments (must not lose or double-charge), a 3-hop \"customers who bought what your friends bought\" recommendation computed nightly, and user sessions. What is a sensible starting design?",
      options: [
        "Everything in a graph database, since recommendations are a graph problem",
        "PostgreSQL for orders and payments, Redis for sessions, and the nightly recommendation as SQL (joins or a recursive CTE) until it proves too slow",
        "Everything in a key-value store for scale",
        "A document store for orders, a graph database, a wide-column store and Redis from day one",
      ],
      answer: 1,
      explanation: "Money needs transactions and constraints. Sessions are key-value with TTL. A nightly batch traversal of modest depth is fine in SQL; add a graph database when traversals become interactive or deep enough to justify another system. Choosing stores is about the dominant access patterns, not one fashionable feature.",
    },
  ],
  exercises: [
    {
      id: 'b3-nosql-sort-keys',
      title: 'Fix the order sort keys',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`OrderKeys` builds the partition key and sort key for orders in a partition-key/sort-key store. The keys look fine in a demo, but in production \"latest orders\" comes back in the wrong order and \"orders in March\" includes February orders.",
        "Fix it to match the documented format exactly: `CUSTOMER#` plus the customer id zero-padded to 8 digits; `ORDER#` plus the placed time **in UTC** formatted as `2006-01-02T15:04:05Z`, then `#` and the order id zero-padded to 8 digits.",
      ),
      starter: `package main

import (
	"fmt"
	"time"
)

// OrderKeys returns the partition key and sort key for an order item.
//
//	pk: "CUSTOMER#" + customer id zero-padded to 8 digits
//	sk: "ORDER#" + placed time in UTC as 2006-01-02T15:04:05Z + "#" + order id zero-padded to 8 digits
//
// Sort keys of one customer must sort (as strings) in the order the orders
// were placed, and the prefix "ORDER#2026-03" must select exactly March 2026 (UTC).
func OrderKeys(customerID int, placed time.Time, orderID int) (pk, sk string) {
	pk = fmt.Sprintf("CUSTOMER#%d", customerID)
	sk = fmt.Sprintf("ORDER#%s#%d", placed.Format("2006-01-02T15:04:05Z07:00"), orderID)
	return pk, sk
}

func main() {
	paris := time.FixedZone("CET", 3600)
	fmt.Println(OrderKeys(42, time.Date(2026, 3, 1, 0, 30, 0, 0, paris), 9))
	fmt.Println(OrderKeys(42, time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC), 10))
}`,
      solution: `package main

import (
	"fmt"
	"time"
)

// OrderKeys returns the partition key and sort key for an order item.
//
//	pk: "CUSTOMER#" + customer id zero-padded to 8 digits
//	sk: "ORDER#" + placed time in UTC as 2006-01-02T15:04:05Z + "#" + order id zero-padded to 8 digits
//
// Sort keys of one customer must sort (as strings) in the order the orders
// were placed, and the prefix "ORDER#2026-03" must select exactly March 2026 (UTC).
func OrderKeys(customerID int, placed time.Time, orderID int) (pk, sk string) {
	pk = fmt.Sprintf("CUSTOMER#%08d", customerID)
	sk = fmt.Sprintf("ORDER#%s#%08d", placed.UTC().Format("2006-01-02T15:04:05Z"), orderID)
	return pk, sk
}

func main() {
	paris := time.FixedZone("CET", 3600)
	fmt.Println(OrderKeys(42, time.Date(2026, 3, 1, 0, 30, 0, 0, paris), 9))
	fmt.Println(OrderKeys(42, time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC), 10))
}`,
      hints: [
        "Zero-pad with a width in the verb: %08d.",
        "Convert to UTC before formatting: placed.UTC().",
        "Use a literal Z in the layout (\"2006-01-02T15:04:05Z\"), not the Z07:00 zone verb, so every key has the same shape.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"strings"
	"testing"
	"time"
)

func TestOrderKeysFormat(t *testing.T) {
	pk, sk := OrderKeys(42, time.Date(2026, 3, 5, 14, 7, 0, 0, time.UTC), 123)
	if pk != "CUSTOMER#00000042" {
		t.Errorf("pk = %q, want %q", pk, "CUSTOMER#00000042")
	}
	if sk != "ORDER#2026-03-05T14:07:00Z#00000123" {
		t.Errorf("sk = %q, want %q", sk, "ORDER#2026-03-05T14:07:00Z#00000123")
	}
}

func TestOrderKeysUTC(t *testing.T) {
	// 00:30 on 1 March in UTC+1 is still 28 February in UTC.
	cet := time.FixedZone("CET", 3600)
	_, sk := OrderKeys(1, time.Date(2026, 3, 1, 0, 30, 0, 0, cet), 7)
	if sk != "ORDER#2026-02-28T23:30:00Z#00000007" {
		t.Errorf("sk = %q, want the UTC instant ORDER#2026-02-28T23:30:00Z#00000007", sk)
	}
	if strings.HasPrefix(sk, "ORDER#2026-03") {
		t.Errorf("an order placed in February (UTC) matched the March prefix: %q", sk)
	}
}

func TestOrderKeysSortChronologically(t *testing.T) {
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	type order struct {
		at time.Time
		id int
	}
	orders := []order{
		{base.Add(9 * time.Hour), 9}, {base.Add(10 * time.Hour), 10}, {base.Add(10 * time.Hour), 100},
		{base.AddDate(0, 0, 9), 2}, {base.AddDate(0, 0, 10), 1}, {base.AddDate(0, 11, 0), 5},
	}
	var sks []string
	for _, o := range orders {
		pk, sk := OrderKeys(7, o.at, o.id)
		if pk != "CUSTOMER#00000007" {
			t.Fatalf("pk = %q", pk)
		}
		sks = append(sks, sk)
	}
	want := slices.Clone(sks) // orders are listed in chronological (then id) order
	slices.Sort(sks)
	if !slices.Equal(sks, want) {
		t.Errorf("string order of sort keys:\\n%v\\nwant chronological order:\\n%v", sks, want)
	}
}` },
      expectedOutputDescription: "All three tests pass: exact format, UTC normalization, and lexical order equal to chronological order.",
    },
    {
      id: 'b3-nosql-friends-of-friends',
      title: 'Two-hop graph traversal',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Graph databases make traversals cheap because each node points straight at its neighbors. Implement `FriendsOfFriends(g, start)` over an adjacency list: return, sorted, the people exactly two hops away, that is friends of `start`'s friends who are neither `start` nor a direct friend. Report each person once even if reachable through several friends.",
        "This is what `MATCH (a {name:$start})-[:KNOWS]-()-[:KNOWS]-(f) WHERE f <> a AND NOT (a)-[:KNOWS]-(f) RETURN DISTINCT f` asks in Cypher, and what a self-join of a `friendships` table does in SQL.",
      ),
      starter: `package main

import "fmt"

// FriendsOfFriends returns, sorted, the people exactly two hops from start:
// friends of start's friends who are neither start nor a direct friend.
// g is an adjacency list; edges are listed in both directions.
func FriendsOfFriends(g map[string][]string, start string) []string {
	// TODO: collect friends of each friend, skipping start, direct
	// friends and duplicates; return them sorted.
	return nil
}

func main() {
	g := map[string][]string{
		"ann": {"bob", "cy"},
		"bob": {"ann", "cy", "dee"},
		"cy":  {"ann", "bob", "eve"},
		"dee": {"bob"},
		"eve": {"cy"},
	}
	fmt.Println(FriendsOfFriends(g, "ann"))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
)

// FriendsOfFriends returns, sorted, the people exactly two hops from start:
// friends of start's friends who are neither start nor a direct friend.
// g is an adjacency list; edges are listed in both directions.
func FriendsOfFriends(g map[string][]string, start string) []string {
	direct := map[string]bool{start: true}
	for _, f := range g[start] {
		direct[f] = true
	}
	seen := map[string]bool{}
	var out []string
	for _, f := range g[start] {
		for _, ff := range g[f] {
			if !direct[ff] && !seen[ff] {
				seen[ff] = true
				out = append(out, ff)
			}
		}
	}
	slices.Sort(out)
	return out
}

func main() {
	g := map[string][]string{
		"ann": {"bob", "cy"},
		"bob": {"ann", "cy", "dee"},
		"cy":  {"ann", "bob", "eve"},
		"dee": {"bob"},
		"eve": {"cy"},
	}
	fmt.Println(FriendsOfFriends(g, "ann"))
}`,
      hints: [
        "First build a set of people to exclude: start and every direct friend.",
        "Loop over each friend's friends; add those not excluded and not already seen.",
        "Sort the result with slices.Sort (add the \"slices\" import). A missing start key simply has no friends.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func TestFriendsOfFriends(t *testing.T) {
	g := map[string][]string{
		"ann": {"bob", "cy"},
		"bob": {"ann", "cy", "dee"},
		"cy":  {"ann", "bob", "eve", "dee"},
		"dee": {"bob", "cy", "fay"},
		"eve": {"cy"},
		"fay": {"dee"},
		"gus": {},
	}
	cases := []struct {
		start string
		want  []string
	}{
		{"ann", []string{"dee", "eve"}}, // dee is reachable twice: report once
		{"eve", []string{"ann", "bob", "dee"}},
		{"fay", []string{"bob", "cy"}},
		{"gus", nil},
		{"nobody", nil},
	}
	for _, c := range cases {
		got := FriendsOfFriends(g, c.start)
		if !slices.Equal(got, c.want) {
			t.Errorf("FriendsOfFriends(%q) = %v, want %v", c.start, got, c.want)
		}
	}
}` },
      expectedOutputDescription: "`TestFriendsOfFriends` passes, including duplicates reached via two friends and people with no friends.",
    },
  ],
  realWorld: md(
    "- **Amazon's Dynamo paper** ([SOSP 2007](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)) describes a key-value store for the shopping cart built on consistent hashing, replication with sloppy quorums and application-level conflict resolution, chosen for \"always writeable\" availability. Cassandra adopted its partitioning and replication design ([Cassandra: Dynamo](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html)). Today's DynamoDB service is a different system that shares the name and the key-value model.\n- **Google's [Bigtable paper](https://research.google/pubs/bigtable-a-distributed-storage-system-for-structured-data/)** defined the sorted, range-partitioned wide-column model that HBase reimplemented.\n- **DynamoDB documentation** describes partition and sort keys, and states that GSIs support eventually consistent reads only ([read consistency](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html)).\n- **MongoDB documentation** describes multi-document transactions and recommends data modeling that keeps related data in one document where possible ([transactions](https://www.mongodb.com/docs/manual/core/transactions/)).\n- A common trajectory: a product starts on PostgreSQL, moves one extreme workload (a feed, an event log, a session store) to a specialized store when it outgrows a single server, and keeps the transactional core relational.",
  ),
  goConnection: {
    lessons: ['l2-maps', 'l2-slices-package', 'l2-structs', 'l3-strings-building', 'l3-time-format-zones', 'l5-redis', 'l5-repository'],
    note: md(
      "A key-value store *is* a Go `map` with persistence and replication; a partition with a sort key is a map from partition key to a sorted slice, searched with `slices.BinarySearchFunc`. Key design is string building (`fmt.Sprintf` with fixed-width verbs) plus time formatting in UTC (`l3-time-format-zones`).",
      "In a service, hide the store behind a repository interface (`l5-repository`) whose methods are the access patterns (`OrdersForCustomerInMonth`), not generic CRUD: that keeps key design in one place and lets you swap PostgreSQL for a key-value store for one pattern without touching handlers.",
    ),
  },
  summary: [
    "Key-value, document, wide-column and graph stores each make a different access pattern cheap and give up something else (joins, ad hoc queries, multi-item transactions, easy partitioning).",
    "Scale-out stores partition by key: queries that name the partition key hit one place; others scan everything.",
    "Design keys from access patterns: high-cardinality partition keys, lexically sortable sort keys, and secondary indexes or duplicate tables for other patterns.",
    "Secondary indexes and denormalized copies are often eventually consistent; DynamoDB GSIs are eventually consistent only.",
    "Most products need PostgreSQL plus at most one or two specialized stores; every added store is operational cost.",
  ],
  furtherReading: [
    { title: 'Amazon DynamoDB: core components (tables, items, primary keys)', url: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.CoreComponents.html', kind: 'official' },
    { title: 'Amazon DynamoDB: global secondary indexes', url: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html', kind: 'official' },
    { title: 'Apache Cassandra: data modeling', url: 'https://cassandra.apache.org/doc/latest/cassandra/developing/data-modeling/index.html', kind: 'official' },
    { title: 'MongoDB: data modeling', url: 'https://www.mongodb.com/docs/manual/core/data-modeling-introduction/', kind: 'official' },
    { title: 'Neo4j: what is a graph database', url: 'https://neo4j.com/docs/getting-started/graph-database/', kind: 'official' },
    { title: 'PostgreSQL: JSON types (jsonb)', url: 'https://www.postgresql.org/docs/current/datatype-json.html', kind: 'official' },
    { title: 'PostgreSQL: WITH queries (recursive CTEs)', url: 'https://www.postgresql.org/docs/current/queries-with.html', kind: 'official' },
    { title: 'Dynamo: Amazon\'s highly available key-value store (paper)', url: 'https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf', kind: 'spec' },
  ],
  thinking: {
    model: 'Each store family is a building with one fast lift: key-value goes straight to a key, documents fetch a whole aggregate, wide-column reads a sorted slice within a partition, and graphs walk relationships. You design the data around the lifts you will ride, because every other route takes the stairs through every floor.',
    questions: [
      'What are the exact access patterns, with rates, before any schema?',
      'Does every hot query name the partition key, and does that key have enough distinct values to spread load?',
      'Which queries need a second access path, and is that index or copy eventually consistent?',
      'Do any invariants span several items or partitions, and does this store support transactions across them?',
      'What grows without bound: a document, a partition or a list inside an item?',
    ],
    approach: [
      'Write down every access pattern as a query shape ("orders for a customer, newest first, 20 at a time").',
      'Pick the family whose cheap query matches most of them.',
      'Design keys: a high-cardinality partition key, and a sort key whose string order is the order you want.',
      'Add secondary indexes or duplicate tables for the remaining patterns, and note each one\'s consistency.',
      'Check every item and partition for unbounded growth and split or bucket them.',
    ],
    rulesOfThumb: [
      'In a key-designed store, model the queries first and the entities second.',
      'Pad numbers and use ISO 8601 timestamps in sort keys so string order matches real order.',
      'If you need ad hoc queries or many joins, you want a relational database.',
      'Each extra store is another thing to back up, monitor, secure and keep consistent.',
    ],
    misconceptions: [
      { myth: 'NoSQL means schema-less, so there is nothing to design.', reality: 'The schema moves into key design and access patterns, and it is harder to change later than a relational schema.' },
    ],
    models: ['read-write-ratio', 'name-the-tradeoff', 'where-is-the-state'],
  },
}
