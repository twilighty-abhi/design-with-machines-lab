import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-nosql-choosing',
  moduleId: 'b3-m7-nosql',
  title: 'Choosing a data store',
  minutes: 28,
  objectives: [
    'Apply a repeatable method: list access patterns, then hard requirements, then the scale envelope, then operations, before naming any product',
    'Estimate request rates and data growth with back-of-the-envelope arithmetic and decide whether one relational node can carry them',
    'Explain why PostgreSQL is often enough (JSON, full-text search, queues, replicas, partitioning) and name the signals that it is not',
    'Add a specialized store without creating a second source of truth: outbox or CDC, not dual writes',
    'Implement a must-have-then-weighted decision function in Go',
  ],
  skills: ['databases', 'architecture', 'system-design'],
  glossary: ['sd-polyglot-persistence', 'sd-key-value-store', 'sd-document-store', 'sd-wide-column-store', 'sd-graph-database', 'sd-inverted-index', 'sd-back-of-envelope', 'sd-acid', 'sd-outbox', 'sd-cdc', 'sd-dual-write', 'sd-eventual-consistency'],
  intro: md(
    "\"Which database should we use?\" is usually asked too early and answered by fashion. The question that actually decides it is: **what will the application ask the data, how often, how fast, and what must never be wrong?** A store is a set of trade-offs baked into a data model, a partitioning scheme and a consistency story (the previous two lessons, `b3-nosql-families` and `b3-nosql-search`, covered those). Choosing is matching those trade-offs to your access patterns.",
    "This lesson gives you a method you can run on any problem, from a weekend project to a system design interview: write down the access patterns, mark the hard requirements (transactions across entities, ad-hoc queries, global writes, relevance search), estimate the scale, and only then pick the **smallest set of stores** that serves every pattern well.",
    "A recurring outcome is that a single relational database, usually PostgreSQL, covers most of the patterns, and one or two specialized stores cover the rest. That is not a universal answer; it is what the method tends to produce for typical business applications, and the method also tells you when it is wrong.",
  ),
  analogy: md(
    "Choosing a vehicle. You do not start from \"trucks are web scale\". You list the trips: a daily commute, a weekly grocery run, moving house once a year. A car covers the first two well; for the move you rent a truck for a day rather than drive one every day.",
    "Most teams need the car (a general-purpose relational database) and occasionally rent the truck (a search engine, a cache, a wide-column store) for one specific job. Buying a fleet of specialized vehicles means insurance, parking and maintenance for each: that is the operational cost of every extra store.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Placing stores by access pattern (editable)',
        editable: true,
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Web and mobile', x: 80, y: 300 },
            { id: 'api', kind: 'go-service', label: 'Shop API (Go)', x: 300, y: 300, replicas: 3 },
            { id: 'pg', kind: 'postgres', label: 'PostgreSQL (source of truth)', x: 560, y: 300, replicas: 2, config: { serves: 'orders, stock, users, reports' } },
            { id: 'redis', kind: 'redis', label: 'Redis', x: 560, y: 110, replicas: 2, config: { serves: 'sessions, hot product cache' } },
            { id: 'search', kind: 'search', label: 'Search engine', x: 860, y: 470, replicas: 3, config: { serves: 'ranked product search, facets' } },
            { id: 'blobs', kind: 'object-storage', label: 'Object storage', x: 300, y: 500, config: { serves: 'product images' } },
            { id: 'kafka', kind: 'kafka', label: 'Change events', x: 560, y: 500, replicas: 3 },
            { id: 'relay', kind: 'worker', label: 'Outbox relay + indexer', x: 860, y: 300, replicas: 2 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'api', protocol: 'https' },
            { id: 'e2', from: 'api', to: 'pg', protocol: 'sql', label: 'transactions, joins' },
            { id: 'e3', from: 'api', to: 'redis', protocol: 'redis', label: 'GET session' },
            { id: 'e4', from: 'api', to: 'search', protocol: 'http', label: 'search query' },
            { id: 'e5', from: 'api', to: 'blobs', protocol: 's3', label: 'presigned upload' },
            { id: 'e6', from: 'relay', to: 'pg', protocol: 'sql', label: 'read outbox' },
            { id: 'e7', from: 'relay', to: 'kafka', protocol: 'kafka', async: true, label: 'publish' },
            { id: 'e8', from: 'kafka', to: 'relay', protocol: 'kafka', async: true, label: 'consume' },
            { id: 'e9', from: 'relay', to: 'search', protocol: 'http', label: 'index document' },
          ],
          flows: [
            {
              id: 'f1', name: 'Checkout (must be correct)',
              steps: [
                { edge: 'e1', note: 'POST /checkout.' },
                { edge: 'e2', note: 'One PostgreSQL transaction: decrement stock, insert the order and an outbox row. Either all happen or none do.' },
                { edge: 'e2', reverse: true, note: 'COMMIT. The source of truth is updated.' },
                { edge: 'e1', reverse: true },
              ],
            },
            {
              id: 'f2', name: 'Product search (may lag slightly)',
              steps: [
                { edge: 'e6', note: 'The relay reads committed outbox rows: a product changed.' },
                { edge: 'e7', note: 'It publishes a change event.' },
                { edge: 'e8', note: 'The indexer consumes it.' },
                { edge: 'e9', note: 'The search engine updates its inverted index. Search results are eventually consistent with PostgreSQL.' },
                { edge: 'e4', note: 'A user searches: ranked, fuzzy, faceted results come from the search engine, not from PostgreSQL.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each store is there because an access pattern needs it: PostgreSQL for transactions and ad-hoc queries, Redis for sub-millisecond session reads, a search engine for relevance-ranked search, object storage for large blobs. PostgreSQL stays the **single source of truth**; the search index is derived from it through an outbox, so it can be rebuilt. Try deleting the search engine and moving product search onto PostgreSQL full-text search: what do you lose (fuzzy ranking, facets at scale) and what do you gain (one fewer system, no lag)? This is a diagram you edit, not a running system; edits are not saved.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'sharding' } },
      caption: md(
        "When one node is truly not enough, the shard key becomes the most important modeling decision, whichever product you pick. Compare hash and range sharding, and see that a query without the shard key fans out to every shard. A **simulation** with a synthetic, seeded workload.",
      ),
    },
  ],
  internals: md(
    "### Step 1: list the access patterns",
    "Write each one as a sentence with numbers: *\"get an order by id, 2,000/s, p99 < 20 ms\"*, *\"list a customer's orders newest first, 300/s\"*, *\"checkout: reserve stock and create an order atomically, 50/s\"*, *\"finance: ad-hoc revenue queries, a few per hour\"*, *\"search products by text with typo tolerance and facets, 500/s\"*. For each, note read or write, the key you look up by, the sort order, the latency target, and how stale the answer may be.",
    "Key-value and wide-column stores make you do this anyway: Amazon's DynamoDB guidance says to [identify your access patterns before designing the schema](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-general-nosql-design.html), because a query the key design did not anticipate is either impossible or a full scan. Relational databases forgive a missing pattern (add an index later); that flexibility is itself a requirement worth naming.",
    "### Step 2: mark the hard requirements",
    "Some needs eliminate candidates outright, so check them before comparing anything else:",
    "- **Invariants across entities** (stock never negative across orders, double-entry balances, unique usernames): you need multi-row ACID transactions and constraints. Relational databases provide them natively. Some document stores now offer multi-document transactions (MongoDB documents [its transactions](https://www.mongodb.com/docs/manual/core/transactions/)), typically with more caveats and cost than the single-document path; in wide-column stores such as Cassandra the long-standing primitive is a per-partition conditional update (a lightweight transaction), not a multi-partition ACID transaction.\n- **Ad-hoc queries and joins** (analysts, admin screens, unknown future features): relational SQL.\n- **Relevance-ranked text search** with typo tolerance, synonyms, facets: a search engine (`b3-nosql-search`). PostgreSQL's [full-text search](https://www.postgresql.org/docs/current/textsearch.html) covers stemming, ranking and GIN indexes and is enough for many products, but not for typo-tolerant, heavily tuned relevance.\n- **Writes accepted in several regions at once**, or write volume beyond one primary: a store built for partitioned, multi-leader or leaderless writes (wide-column, some key-value stores), with the conflict-resolution rules that come with it.\n- **Deep, variable-length relationship traversal** (\"friends of friends who bought X\", fraud rings): a graph database. Shallow, fixed-depth relationships are just joins; `WITH RECURSIVE` handles moderate depths in SQL.",
    "### Step 3: estimate the scale envelope",
    "Turn daily numbers into per-second rates and yearly sizes (back-of-the-envelope). 50 million new rows a day is about 580 writes/s on average; with 5× peaks, about 2,900/s. At 500 bytes per row including indexes that is about 9 TB per year. The *write rate* is often less scary than it sounds; the *data size and retention* are what push you toward partitioning, archiving or a different store. Always ask: can one primary plus replicas plus partitioning carry this for the next two to three years? If yes, the distributed option is cost without benefit for now.",
    "### Step 4: operations and people",
    "Each additional store needs backups and restore drills, monitoring, upgrades, security patching, capacity planning, on-call expertise and a way to keep it in sync with the rest. A managed service reduces some of this but not the data-modeling and consistency work. Team familiarity is a legitimate input: a well-run PostgreSQL beats a badly run anything.",
    "### Step 5: choose the smallest covering set, with one source of truth",
    "Pick the store that covers the most patterns (especially the hard ones) as the **system of record**, then add specialized stores only for patterns it serves poorly. Feed derived stores (search index, cache, analytics copy) from the system of record through an **outbox** or **change data capture**, never by having the application write to both (a *dual write* that leaves them inconsistent when one write fails). Martin Fowler calls the resulting mix [polyglot persistence](https://martinfowler.com/bliki/PolyglotPersistence.html): use several stores, each where it fits.",
  ),
  deepDive: md(
    "### Why PostgreSQL is often enough",
    "PostgreSQL covers more patterns than its \"relational\" label suggests. Each of these is a real feature, with limits worth knowing:",
    "- **Documents**: [`jsonb`](https://www.postgresql.org/docs/current/datatype-json.html) columns with GIN indexes give schemaless attributes next to relational columns, inside transactions.\n- **Text search**: `tsvector`/`tsquery` with ranking and GIN indexes. Good for site search over moderate corpora; not a replacement for a dedicated engine's typo tolerance, relevance tuning and facet aggregations at scale.\n- **Queues**: `SELECT ... FOR UPDATE SKIP LOCKED` lets many workers pull jobs without blocking each other, transactionally with the business change. Throughput is bounded by the primary and by vacuum on a high-churn table.\n- **Pub/sub**: [`LISTEN`/`NOTIFY`](https://www.postgresql.org/docs/current/sql-listen.html) for lightweight notifications (not durable: a disconnected listener misses them).\n- **Time series and retention**: declarative partitioning by time, dropping old partitions (`b3-scale-partitioning`).\n- **Hierarchies and small graphs**: `WITH RECURSIVE`.\n- **Extensions** add geospatial (PostGIS), vector similarity search and more, but each extension is something to upgrade and operate too.",
    "### Signals that you have outgrown it",
    "- Sustained write volume or data size that one primary cannot hold even after indexing, partitioning and moving cold data out, measured, not imagined.\n- A requirement for active-active writes across regions with low local latency.\n- Read patterns that are fundamentally not relational: relevance search, deep traversals, massive key-value lookups at very low latency with simple access.\n- Analytical scans over billions of rows competing with OLTP traffic: move them to a columnar analytics store fed by CDC, rather than replacing the OLTP database.",
    "### A worked example: a URL shortener",
    fence(`Patterns
  resolve code -> long URL      50,000/s reads, p99 < 10 ms, may be cached forever
  create short URL              200/s writes, code must be unique
  per-link click counts         50,000/s increments, can be approximate and delayed
  owner's dashboard             ad-hoc filters over their links, a few per second

Hard requirements: uniqueness on create (a unique constraint or conditional put).
Scale: reads dominate and are immutable -> a cache absorbs most of them.

Choice: PostgreSQL as the system of record (unique code, dashboard queries),
        Redis or a CDN in front for resolves, clicks aggregated in memory or a
        stream and flushed in batches. A key-value store would also work for the
        resolve path; it would not help the dashboard.`, 'text'),
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Start here: one PostgreSQL doing several jobs',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 90, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 260, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'API (Go)', x: 460, y: 220, replicas: 3 },
            { id: 'worker', kind: 'worker', label: 'Job workers (Go)', x: 460, y: 450, replicas: 2, config: { queue: 'jobs table, FOR UPDATE SKIP LOCKED' } },
            { id: 'pg', kind: 'postgres', label: 'PostgreSQL primary', x: 740, y: 300, replicas: 2, config: { tables: 'orders, users, jobs', jsonb: 'product attributes', fts: 'tsvector + GIN', partitions: 'events by month' } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 740, y: 90 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'pg', protocol: 'sql', label: 'OLTP, jsonb, full-text' },
            { id: 'e4', from: 'worker', to: 'pg', protocol: 'sql', label: 'claim jobs (SKIP LOCKED)' },
            { id: 'e5', from: 'pg', to: 'mon', protocol: 'otlp', async: true, label: 'pg_stat_* metrics' },
          ],
          flows: [
            {
              id: 'f1', name: 'Place an order and enqueue its email',
              steps: [
                { edge: 'e1' },
                { edge: 'e2' },
                { edge: 'e3', note: 'One transaction inserts the order and a row in the jobs table: the job exists if and only if the order does.' },
                { edge: 'e3', reverse: true },
                { edge: 'e4', note: 'A worker claims the job with FOR UPDATE SKIP LOCKED, sends the email, deletes the job.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "For many products this is the right first architecture: one PostgreSQL primary with a standby serves transactions, document-like attributes (`jsonb`), basic text search and a job queue, all transactionally consistent with each other. The method in this lesson tells you which pattern to move out first when one starts to hurt; the editable diagram above shows the typical end state.",
    ),
  },
  tradeoffs: md(
    "Every option buys something with something else. The same requirement list can justify different answers at different scales or with different teams.",
    "- **One general-purpose store vs several specialized ones.** One store means one consistency model, one backup story, transactions across everything and one skill set; it serves some patterns less well. Several stores serve each pattern well, at the cost of synchronization (outbox/CDC, eventual consistency between them), more operations, and more ways to fail.\n- **Relational vs key-value/wide-column as system of record.** Relational gives flexible queries and multi-row invariants on a primary that scales up and out for reads. Key-value/wide-column gives near-linear horizontal write scaling and predictable latency, but only for the queries the key design anticipated, and invariants across partitions become application code.\n- **Document store vs `jsonb` columns.** A document store makes the aggregate the unit of storage, scaling and (by default) atomicity, which is natural when you always read and write whole aggregates. `jsonb` gives the same flexibility for attributes while keeping relational joins and constraints for everything else.\n- **Dedicated search engine vs database full-text search.** The engine gives relevance tuning, typo tolerance and fast facets; the database avoids an eventually consistent copy and a cluster to run.\n- **Managed vs self-hosted.** Managed services cut operational toil and add cost and some loss of control (versions, extensions, tuning knobs). Neither removes the need to model data for the access patterns.\n- **Choosing for today vs for imagined scale.** Building for 100× growth you may never reach slows every feature now; building with no escape route makes a later migration painful. A clean data access layer (repositories) and an outbox for change events keep the later move possible.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"slices"
	"strings"
)

// A capability a store offers natively (not "possible with enough app code").
type Cap string

const (
	KeyLookup  Cap = "key lookup"
	RangeScan  Cap = "range by secondary key"
	MultiRowTx Cap = "multi-row transaction"
	AdHoc      Cap = "ad-hoc query and join"
	Relevance  Cap = "ranked fuzzy text search"
	InMemory   Cap = "sub-ms in-memory reads"
)

type Store struct {
	Name string
	Caps []Cap
}

type Pattern struct {
	Name string
	Need Cap
}

func (s Store) has(c Cap) bool { return slices.Contains(s.Caps, c) }

// cover picks stores greedily: first the one serving the most uncovered
// patterns (earlier stores win ties), then repeat until all are covered.
func cover(stores []Store, patterns []Pattern) []string {
	left := append([]Pattern(nil), patterns...)
	var plan []string
	for len(left) > 0 {
		best, bestN := -1, 0
		for i, s := range stores {
			n := 0
			for _, p := range left {
				if s.has(p.Need) {
					n++
				}
			}
			if n > bestN {
				best, bestN = i, n
			}
		}
		if best < 0 {
			plan = append(plan, "UNSERVED: "+left[0].Name)
			break
		}
		var served []string
		var keep []Pattern
		for _, p := range left {
			if stores[best].has(p.Need) {
				served = append(served, p.Name)
			} else {
				keep = append(keep, p)
			}
		}
		plan = append(plan, fmt.Sprintf("%s <- %s", stores[best].Name, strings.Join(served, ", ")))
		left = keep
	}
	return plan
}

func main() {
	stores := []Store{
		{"PostgreSQL", []Cap{KeyLookup, RangeScan, MultiRowTx, AdHoc}},
		{"Redis", []Cap{KeyLookup, InMemory}},
		{"Wide-column", []Cap{KeyLookup, RangeScan}},
		{"Search engine", []Cap{Relevance, KeyLookup}},
	}
	shop := []Pattern{
		{"order by id", KeyLookup},
		{"customer's orders by date", RangeScan},
		{"checkout", MultiRowTx},
		{"finance reports", AdHoc},
		{"product search", Relevance},
	}
	for _, step := range cover(stores, shop) {
		fmt.Println(step)
	}
	fmt.Println("--- after adding a hot session lookup")
	shop = append(shop, Pattern{"session token", InMemory})
	for _, step := range cover(stores, shop) {
		fmt.Println(step)
	}
}`,
    expectedOutput: `PostgreSQL <- order by id, customer's orders by date, checkout, finance reports
Search engine <- product search
--- after adding a hot session lookup
PostgreSQL <- order by id, customer's orders by date, checkout, finance reports
Redis <- session token
Search engine <- product search`,
  },
  walkthrough: [
    { lines: [9, 19], text: "Capabilities are things a store does **natively** and well. \"PostgreSQL can do key lookups\" is true; \"a key-value store can do ad-hoc joins\" is only true if you write them in the application, so it is not listed." },
    { lines: [21, 31], text: "A `Store` is a name plus capabilities; a `Pattern` is one access pattern from step 1 and the capability it needs. Real decisions attach rates, latency targets and consistency needs to each pattern; this model keeps only the capability so the algorithm stays visible." },
    { lines: [33, 50], text: "`cover` is a greedy set cover: count, for each store, how many still-uncovered patterns it serves, and pick the best. Ties go to the store listed first, so list stores in order of preference (the one you already run first)." },
    { lines: [51, 54], text: "If no store serves a remaining pattern, say so instead of silently dropping it: an unserved pattern is a requirement to revisit, not a detail." },
    { lines: [55, 67], text: "Record which patterns the chosen store takes over, remove them, and repeat. The result is the smallest-looking set of stores, each annotated with the reason it exists." },
    { lines: [70, 86], text: "The shop: PostgreSQL covers four of five patterns (including the two hard ones, checkout and ad-hoc reports), so it is picked first and becomes the system of record. Only ranked product search remains, and only the search engine offers it." },
    { lines: [87, 91], text: "Add a sub-millisecond session lookup and Redis joins the plan. The wide-column store is never chosen: everything it offers is already covered. That is the method's main output: each extra store must earn its place with a pattern nothing else serves." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'sharding' } },
    instructions: md(
      "See what happens when the store's partitioning does not match an access pattern you forgot to list.",
      "1. Shard by user id with **hash** partitioning and run the per-user workload. **Expect:** load spread evenly, each query touching one shard.\n2. Now run a query that filters on something else (a date range across all users, the \"finance reports\" pattern). **Expect:** it fans out to every shard and its latency is the slowest shard's.\n3. Switch to **range** sharding on an increasing key. **Expect:** new writes all land on the last shard: a hot shard.",
      "Takeaway: a key-value or wide-column store is chosen *together with* its key design, and the key design encodes the access patterns. A pattern missing from step 1 becomes a scatter-gather query, a second copy of the data, or a migration. In a relational database the same omission usually costs only a new index.",
    ),
  },
  production: md(
    "- **Write the decision down.** An architecture decision record listing the access patterns, hard requirements, estimates, the options considered and why they lost makes the choice reviewable and revisitable when the numbers change.\n- **Measure before migrating.** \"PostgreSQL will not scale\" should come with `pg_stat_statements`, CPU, I/O and replication-lag data from production, and with the cheaper fixes (indexes, partitioning, replicas, caching, archiving) already tried.\n- **One system of record per piece of data.** Every derived copy (search index, cache, warehouse) must be rebuildable from it. Feed copies with an outbox or CDC, and monitor the lag between source and copy.\n- **Budget operations per store:** backups *and restore tests*, upgrades, monitoring, alerting, security patching, access control, cost. If no one on the team can be on call for it, it is not ready for production.\n- **Keep an exit.** Access data through a narrow interface (repositories) and publish domain changes as events, so moving one pattern to another store later is a contained project, not a rewrite.\n- **Revisit periodically.** Access patterns drift; a store chosen for last year's traffic may now be the wrong fit in either direction (over- or under-built).",
  ),
  mistakes: [
    {
      title: 'Choosing the product before listing the access patterns',
      explanation: "\"We need MongoDB because our data is JSON\" or \"Cassandra because we will be big\" skips the questions that matter. JSON fits `jsonb` too; \"big\" needs numbers. Start from the patterns, rates, latency and consistency needs, then pick. Teams that skip this often discover a must-have (a multi-entity invariant, an ad-hoc report) the chosen store cannot serve.",
    },
    {
      title: 'Dual writes to keep two stores in sync',
      wrong: `if _, err := db.ExecContext(ctx, insertProduct, p.ID, p.Name); err != nil {
	return err
}
if err := search.Index(ctx, p); err != nil { // fails after the DB commit
	return err // the database has the product, the search index never will
}`,
      right: `tx, _ := db.BeginTx(ctx, nil)
tx.ExecContext(ctx, insertProduct, p.ID, p.Name)
tx.ExecContext(ctx, insertOutbox, "product.created", p.ID) // same transaction
tx.Commit()
// a relay publishes outbox rows; an indexer updates the search engine (retryable)`,
      explanation: "Two independent writes cannot be atomic: a crash or error between them leaves the stores disagreeing forever, and retries can reorder updates. Write once to the system of record and derive the other store from its change stream (outbox or CDC), so a failed indexing step can simply be retried or replayed.",
    },
    {
      title: 'Treating a cache or search index as the source of truth',
      explanation: "Redis with default settings and a search cluster are typically configured for speed, not as the durable record (see `b3-access-redis-structures` for what Redis persistence does and does not guarantee). If losing the copy loses data, it is not a copy. Keep the authoritative data in a store with the durability you need, and make every derived store rebuildable from it.",
    },
    {
      title: 'Adopting a distributed store for a scale you do not have',
      explanation: "Hundreds of writes per second and a few hundred gigabytes is not, by itself, a reason to leave a single relational primary; measure on your own hardware. Choosing a partitioned store early forces you to model every query around a partition key and give up joins and multi-row transactions on day one, in exchange for headroom you may never use.",
    },
  ],
  bestPractices: [
    "Write the access patterns down with numbers (rate, latency, staleness, size) before naming any product.",
    "Eliminate candidates on hard requirements first (multi-entity invariants, ad-hoc queries, global writes, relevance search), then compare the survivors.",
    "Default to the store your team already runs well, usually a relational database, and add specialized stores only for patterns it serves poorly.",
    "Keep exactly one system of record per piece of data; feed derived stores with an outbox or CDC, never dual writes.",
    "Record the decision and its assumptions (an ADR) and revisit it when the numbers change.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "An inventory service must never sell more units than are in stock, across concurrent orders for the same product, and finance needs ad-hoc reports. Which requirement should you check **first** when choosing the store?",
      options: [
        "Which store has the highest benchmark write throughput",
        "Whether the store supports multi-row ACID transactions or conditional updates that can enforce the stock invariant",
        "Whether the store stores data as JSON",
        "Which store is newest",
      ],
      answer: 1,
      explanation: "The invariant is a hard requirement: a store that cannot enforce it atomically pushes the problem into application code, where races cause overselling. Check must-haves before comparing performance or data formats. Ad-hoc reports then favor SQL as well.",
    },
    {
      kind: 'predict',
      prompt: "A back-of-the-envelope estimate in integer arithmetic. What does it print?",
      code: `package main

import "fmt"

func main() {
	const perDay = 50_000_000 // new rows per day
	const rowBytes = 500      // row + index overhead, bytes

	avg := perDay / 86_400 // writes per second, on average
	peak := avg * 5        // assume peaks of 5x the average
	tbPerYear := perDay * 365 * rowBytes / 1_000_000_000_000

	fmt.Println(avg, peak, tbPerYear)
}`,
      answer: `578 2890 9`,
      explanation: "50,000,000 / 86,400 is about 578 writes/s on average (integer division), 2,890 at 5× peaks, and 50 M × 365 × 500 bytes is 9.1 × 10^12 bytes, about 9 TB per year. The rate alone rarely forces a distributed store; the size and retention tell you to plan partitioning and archiving.",
    },
    {
      kind: 'mcq',
      prompt: "You keep products in PostgreSQL and need typo-tolerant, relevance-ranked search with facets over millions of products. What is the usual design?",
      options: [
        "Move all product data into the search engine and drop it from PostgreSQL",
        "Write each product to PostgreSQL and to the search engine from the request handler",
        "Keep PostgreSQL as the source of truth and update a search engine asynchronously from an outbox or CDC",
        "Use `LIKE '%term%'` with a B-tree index",
      ],
      answer: 2,
      explanation: "The search engine is a derived, rebuildable view, fed from committed changes; search results lag by a little but never disagree permanently. Dual writes (B) drift on partial failure. A search engine as the only store (A) gives up transactions and constraints. A B-tree cannot serve a leading-wildcard `LIKE`.",
    },
    {
      kind: 'mcq',
      prompt: "Which situation most clearly justifies a wide-column or partitioned key-value store as the system of record?",
      options: [
        "A CRUD admin app with 50 tables and complex reports",
        "A device-telemetry ingest of sustained writes far beyond one primary, always read by device id and time range, needing writes in several regions",
        "A blog whose posts are stored as JSON",
        "A team that wants to avoid writing SQL",
      ],
      answer: 1,
      explanation: "Telemetry by device and time has a natural partition key and clustering order, the write volume and multi-region requirement exceed one primary, and nobody needs ad-hoc joins on the hot path. The other options are served well by a relational database (JSON included).",
    },
  ],
  exercises: [
    {
      id: 'b3-choose-store',
      title: 'Must-haves first, then weights',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Choose(reqs, cands)`, a small but honest decision procedure:",
        "1. Drop every candidate that lacks any requirement with `Must: true`.\n2. Score each survivor: the sum of `Weight` over the **non-must** requirements whose `Cap` it has.\n3. The highest score wins. Ties go to the lower `OpsCost` (less to run), then to the alphabetically smaller `Name` (so the result is deterministic).\n4. If no candidate survives step 1, return `\"\"` and `ErrNoCandidate`.",
        "Note that a must-have is not a big weight: a candidate missing one is out no matter how well it scores elsewhere.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

// Requirement is one need derived from an access pattern.
// Must requirements are hard constraints; the rest add Weight when met.
type Requirement struct {
	Cap    string
	Must   bool
	Weight int
}

// Candidate is a data store and the capabilities it offers natively.
// OpsCost is a rough operational burden (higher = more to run and learn).
type Candidate struct {
	Name    string
	Caps    []string
	OpsCost int
}

var ErrNoCandidate = errors.New("no candidate meets every must-have")

// Choose returns the best candidate:
//  1. drop candidates missing any Must requirement;
//  2. score = sum of Weight of the non-Must requirements they meet;
//  3. highest score wins; ties go to lower OpsCost, then to the
//     alphabetically smaller Name.
//
// If no candidate survives step 1, return "" and ErrNoCandidate.
func Choose(reqs []Requirement, cands []Candidate) (string, error) {
	// TODO: filter on Must, score the rest, break ties by OpsCost then Name.
	if len(cands) == 0 {
		return "", ErrNoCandidate
	}
	return cands[0].Name, nil
}

func main() {
	cands := []Candidate{
		{"postgres", []string{"tx", "joins", "secondary-index", "json"}, 1},
		{"key-value", []string{"key-lookup", "auto-sharding"}, 2},
	}
	fmt.Println(Choose([]Requirement{{Cap: "tx", Must: true}}, cands))
	fmt.Println(Choose([]Requirement{{Cap: "auto-sharding", Must: true}}, cands))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"slices"
)

// Requirement is one need derived from an access pattern.
// Must requirements are hard constraints; the rest add Weight when met.
type Requirement struct {
	Cap    string
	Must   bool
	Weight int
}

// Candidate is a data store and the capabilities it offers natively.
// OpsCost is a rough operational burden (higher = more to run and learn).
type Candidate struct {
	Name    string
	Caps    []string
	OpsCost int
}

var ErrNoCandidate = errors.New("no candidate meets every must-have")

// Choose returns the best candidate:
//  1. drop candidates missing any Must requirement;
//  2. score = sum of Weight of the non-Must requirements they meet;
//  3. highest score wins; ties go to lower OpsCost, then to the
//     alphabetically smaller Name.
//
// If no candidate survives step 1, return "" and ErrNoCandidate.
func Choose(reqs []Requirement, cands []Candidate) (string, error) {
	best, bestScore, bestOps := "", -1, 0
	for _, c := range cands {
		ok, score := true, 0
		for _, r := range reqs {
			has := slices.Contains(c.Caps, r.Cap)
			if r.Must && !has {
				ok = false
				break
			}
			if !r.Must && has {
				score += r.Weight
			}
		}
		if !ok {
			continue
		}
		better := score > bestScore ||
			(score == bestScore && c.OpsCost < bestOps) ||
			(score == bestScore && c.OpsCost == bestOps && c.Name < best)
		if better {
			best, bestScore, bestOps = c.Name, score, c.OpsCost
		}
	}
	if bestScore < 0 {
		return "", ErrNoCandidate
	}
	return best, nil
}

func main() {
	cands := []Candidate{
		{"postgres", []string{"tx", "joins", "secondary-index", "json"}, 1},
		{"key-value", []string{"key-lookup", "auto-sharding"}, 2},
	}
	fmt.Println(Choose([]Requirement{{Cap: "tx", Must: true}}, cands))
	fmt.Println(Choose([]Requirement{{Cap: "auto-sharding", Must: true}}, cands))
}`,
      hints: [
        "Loop over candidates; inside, loop over requirements and use `slices.Contains(c.Caps, r.Cap)`.",
        "If a Must requirement is missing, `continue` to the next candidate; otherwise add Weight for each met non-must requirement.",
        "Track the best name, score and OpsCost. Start bestScore at -1 so a survivor with score 0 still wins, and return ErrNoCandidate if it is still -1 at the end.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

var stores = []Candidate{
	{"postgres", []string{"tx", "joins", "secondary-index", "json", "full-text-basic", "key-lookup"}, 1},
	{"document", []string{"json", "secondary-index", "key-lookup", "auto-sharding", "flexible-schema"}, 2},
	{"wide-column", []string{"key-lookup", "auto-sharding", "high-write-throughput", "multi-region-writes"}, 3},
	{"search", []string{"relevance-ranking", "full-text-basic", "facets", "key-lookup"}, 3},
	{"graph", []string{"deep-traversal", "tx", "key-lookup"}, 3},
	{"redis", []string{"key-lookup", "sub-ms", "ttl"}, 1},
}

func TestChoose(t *testing.T) {
	cases := []struct {
		name string
		reqs []Requirement
		want string
	}{
		{"orders with invariants", []Requirement{
			{Cap: "tx", Must: true}, {Cap: "joins", Weight: 3}, {Cap: "json", Weight: 1},
		}, "postgres"},
		{"must-have beats a higher score", []Requirement{
			{Cap: "multi-region-writes", Must: true}, {Cap: "joins", Weight: 10}, {Cap: "high-write-throughput", Weight: 2},
		}, "wide-column"},
		{"weights decide among survivors", []Requirement{
			{Cap: "key-lookup", Must: true}, {Cap: "relevance-ranking", Weight: 5}, {Cap: "facets", Weight: 3}, {Cap: "tx", Weight: 4},
		}, "search"},
		{"tie broken by lower ops cost", []Requirement{
			{Cap: "key-lookup", Must: true}, {Cap: "json", Weight: 2}, {Cap: "secondary-index", Weight: 2},
		}, "postgres"},
		{"tie on score and ops broken by name", []Requirement{
			{Cap: "key-lookup", Must: true},
		}, "postgres"},
		{"zero score still qualifies", []Requirement{
			{Cap: "sub-ms", Must: true}, {Cap: "joins", Weight: 5},
		}, "redis"},
		{"traversal", []Requirement{
			{Cap: "deep-traversal", Must: true}, {Cap: "tx", Weight: 1},
		}, "graph"},
	}
	for _, c := range cases {
		got, err := Choose(c.reqs, stores)
		if err != nil || got != c.want {
			t.Errorf("%s: Choose = %q, %v; want %q, nil", c.name, got, err, c.want)
		}
	}
}

func TestChooseTieOnName(t *testing.T) {
	cands := []Candidate{{"zeta", []string{"a"}, 1}, {"alpha", []string{"a"}, 1}}
	if got, _ := Choose([]Requirement{{Cap: "a", Must: true}}, cands); got != "alpha" {
		t.Errorf("Choose = %q, want %q (alphabetical tie-break)", got, "alpha")
	}
}

func TestChooseNoCandidate(t *testing.T) {
	got, err := Choose([]Requirement{{Cap: "time-travel", Must: true}}, stores)
	if got != "" || !errors.Is(err, ErrNoCandidate) {
		t.Errorf("Choose = %q, %v; want \\"\\", ErrNoCandidate", got, err)
	}
	if _, err := Choose(nil, nil); !errors.Is(err, ErrNoCandidate) {
		t.Errorf("Choose(nil, nil) error = %v, want ErrNoCandidate", err)
	}
}` },
      expectedOutputDescription: "`TestChoose`, `TestChooseTieOnName` and `TestChooseNoCandidate` pass.",
    },
  ],
  realWorld: md(
    "- **Access-pattern-first modeling** is the documented approach for DynamoDB: AWS's [NoSQL design guidance](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-general-nosql-design.html) says to understand the application's queries before designing the schema, the opposite of normalizing first and querying later.\n- **Polyglot persistence** is described by Martin Fowler ([bliki](https://martinfowler.com/bliki/PolyglotPersistence.html)): different data in one system stored in different technologies chosen per need, with the warning that it adds complexity.\n- **PostgreSQL's breadth** is documented: [`jsonb`](https://www.postgresql.org/docs/current/datatype-json.html), [full-text search](https://www.postgresql.org/docs/current/textsearch.html) and [`LISTEN`/`NOTIFY`](https://www.postgresql.org/docs/current/sql-listen.html) are core features, which is why many products run on it alone for a long time before adding specialized stores.\n- **Document stores and transactions:** MongoDB documents [multi-document transactions](https://www.mongodb.com/docs/manual/core/transactions/) and recommends modeling so most operations touch a single document, a reminder that the data model, not only the feature list, determines how often you pay for coordination.",
  ),
  goConnection: {
    lessons: ['l5-repository', 'l5-postgresql', 'l5-redis', 'l5-outbox', 'l5-caching-strategies', 'l2-interfaces'],
    note: md(
      "In Go, the choice shows up as the implementations behind small interfaces: an `OrderRepository` backed by PostgreSQL (`l5-repository`, `l5-postgresql`), a session store backed by Redis (`l5-redis`), a `ProductSearcher` backed by a search engine. Interfaces (`l2-interfaces`) let you move one access pattern to another store without touching handlers, but they do not make stores interchangeable: transactions and consistency differ, so keep the interface shaped by the access pattern, not by a generic `Get/Put`.",
      "Keeping derived stores in sync is the transactional outbox (`l5-outbox`): write the change and an event in one PostgreSQL transaction, then publish and apply it elsewhere. Caches in front of the system of record are covered in `l5-caching-strategies` and the next module.",
    ),
  },
  summary: [
    "Choose a data store from access patterns with numbers (rate, latency, staleness, size), not from product reputation.",
    "Apply hard requirements first: multi-entity invariants, ad-hoc queries, global writes, relevance search and deep traversals eliminate candidates.",
    "Back-of-the-envelope estimates often show one relational primary with replicas and partitioning is enough for years; size and retention matter as much as rate.",
    "Pick the smallest set of stores that covers every pattern, with one system of record; feed derived stores via outbox or CDC, never dual writes.",
    "Every extra store costs operations and consistency work; record the decision and revisit it when the numbers change.",
  ],
  furtherReading: [
    { title: 'Amazon DynamoDB: NoSQL design (access patterns first)', url: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-general-nosql-design.html', kind: 'official' },
    { title: 'Martin Fowler: Polyglot Persistence', url: 'https://martinfowler.com/bliki/PolyglotPersistence.html', kind: 'blog' },
    { title: 'PostgreSQL: JSON types', url: 'https://www.postgresql.org/docs/current/datatype-json.html', kind: 'official' },
    { title: 'PostgreSQL: Full text search', url: 'https://www.postgresql.org/docs/current/textsearch.html', kind: 'official' },
    { title: 'PostgreSQL: LISTEN', url: 'https://www.postgresql.org/docs/current/sql-listen.html', kind: 'official' },
    { title: 'MongoDB: Transactions', url: 'https://www.mongodb.com/docs/manual/core/transactions/', kind: 'official' },
  ],
  thinking: {
    model: 'Choosing a store is elimination, not shopping: write down the queries and the numbers, strike out every option that fails a hard requirement, and keep the smallest set left with one clear system of record. Product reputation enters last, if at all.',
    questions: [
      'What are the access patterns, with rates, latency targets, tolerated staleness and data size?',
      'Which requirements are hard (multi-row invariants, ad hoc queries, global writes, relevance search)?',
      'What do back-of-the-envelope numbers say: can one relational primary with replicas carry this for years?',
      'Who will run this store at 3 a.m., and do we have that skill?',
      'If we add a second store, which one is the source of truth and how does the other get fed?',
    ],
    approach: [
      'List access patterns as concrete queries with numbers.',
      'Mark the hard requirements and eliminate stores that cannot meet them.',
      'Estimate peak request rate, write rate and data size in a year, and compare with what one well-tuned node handles.',
      'Pick the smallest covering set, name the system of record, and feed derived stores via outbox or CDC.',
      'Record the decision with the numbers and the signal that would make you revisit it.',
    ],
    rulesOfThumb: [
      'Default to PostgreSQL; it covers JSON, full-text search, queues and partitioning for most products.',
      'Add a specialised store when a measured pattern needs it, not when the roadmap might.',
      'Retention and data size often decide more than request rate.',
      'A cache or search index that cannot be rebuilt from the system of record has become a system of record.',
    ],
    misconceptions: [
      { myth: 'Picking a distributed database early saves a painful migration later.', reality: 'It costs you transactions, query flexibility and operational simplicity now, for a scale you may never reach.' },
    ],
    models: ['estimate-first', 'simplest-thing-then-evolve', 'name-the-tradeoff'],
  },
}
