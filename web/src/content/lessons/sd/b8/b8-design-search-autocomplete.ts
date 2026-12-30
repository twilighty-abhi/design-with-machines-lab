import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-design-search-autocomplete',
  moduleId: 'b8-m4-storage-media-search',
  title: 'Designing search autocomplete',
  minutes: 18,
  glossary: ['sd-trie', 'sd-top-k', 'sd-inverted-index'],
  objectives: [
    'Turn a per-keystroke latency budget into design decisions: in-memory data, precomputation and caching',
    'Explain how a trie answers prefix queries and why caching top-k results per node makes lookups O(prefix length)',
    'Separate the online lookup path from the offline pipeline that rebuilds the index from query logs',
    'Compare an in-memory trie, a precomputed prefix table in a key-value store, and a search engine suggester',
    'Implement a trie with ranked top-k suggestions in Go',
  ],
  skills: ['system-design', 'data-structures', 'scalability'],
  intro: md(
    "Autocomplete (typeahead) is the box that suggests \"golang generics\" when you have typed \"gol\". It feels trivial, but it is one of the most latency-sensitive features in a product: a request on (almost) every keystroke, and suggestions that arrive after the user typed the next letter are useless. The work per request has to be tiny.",
    "The design answer is to do the expensive work **offline**. A pipeline aggregates the query log into counts, builds a prefix index in which every prefix already knows its best *k* completions, and ships that index to stateless servers that hold it in memory. The online path is then just a walk down a few nodes and a cached list. Freshness (trending queries) is handled separately, by a small fast-moving overlay rather than by rebuilding everything.",
    "This lesson works the method from `b8-sd-method` for autocomplete, compares three ways to store the prefix index, and builds a ranked trie in Go.",
  ),
  analogy: md(
    "A good librarian at the information desk does not run to the catalogue each time a visitor starts saying a title. Every evening they look at what people asked for that day and pin, next to each first few letters on a board, the handful of most-requested titles. During the day, \"Har…\" means a glance at the board, not a search. If something suddenly becomes popular at noon, they stick a note on the board rather than rebuilding it.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'cache-patterns' } },
    caption: md(
      "Autocomplete is caching all the way down: the browser caches the response for a prefix it already asked about (backspace is free), a CDN or edge cache can serve the hottest prefixes, and the servers answer from a precomputed index in memory. Try the cache patterns here and think about which ones fit data that only changes when the offline job runs.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'net', props: { scenario: 'latency-numbers' } },
      caption: md(
        "The latency budget: if a suggestion should appear within about 100 ms of a keystroke, network round trips take a big share of it, especially across continents. Main-memory lookups take nanoseconds; a disk seek or a cross-region hop takes far longer. Serve from memory, from a nearby region. Values are order-of-magnitude references.",
      ),
    },
  ],
  internals: md(
    "### The trie",
    "A **trie** (prefix tree) stores strings character by character: each node is a prefix, each edge one character, and the completions of a prefix are exactly the strings in its subtree ([Trie](https://en.wikipedia.org/wiki/Trie)). Finding the node for a prefix takes `len(prefix)` steps regardless of how many strings are stored. The expensive part is ranking: the subtree under `\"a\"` contains a sizable fraction of all queries, and scanning it per keystroke is far too slow.",
    "### Precomputed top-k",
    "Store at every node the **k best completions** of that prefix (by count, possibly weighted by recency). A lookup is then `len(prefix)` steps plus returning a cached list: constant work per request. The cost moves to build time and memory: each node holds k references. Practical systems cap prefix length (nobody needs suggestions for a 60-character prefix), drop queries below a minimum count, and filter unsafe or personal queries before building.",
    "### Online vs offline",
    "- **Offline (minutes to hours)**: the query log is aggregated into counts per query over a window (e.g. 7 or 30 days, often decayed), filtered, and turned into an index snapshot that is versioned and stored (object storage).\n- **Online (milliseconds)**: stateless servers load the snapshot into memory at start-up and swap in a new version atomically when one is published. No database on the request path.\n- **Freshness**: a stream job keeps short-window counts (last hour) for trending queries in a fast store, and the server merges a few trending results into the snapshot's results. That gives minutes-level freshness without rebuilding the trie every minute.",
    "### Client side",
    "Debounce (send a request only after a short pause in typing), cancel in-flight requests that are no longer relevant, cache prefix results in the client, and let the server answer with cache headers. Each of these cuts load and visible latency more cheaply than server tuning.",
  ),
  deepDive: md(
    "### Worked design",
    "**1. Requirements.** Functional: return up to 10 suggestions for a prefix, ranked by popularity; reflect trending queries within minutes; filter offensive and personal queries. Non-functional: p99 server latency of a few ms (the network takes the rest of a ~100 ms budget); very high availability (degrading to no suggestions is acceptable, slow is not); suggestions may be slightly stale. Out of scope: personalization, spelling correction beyond a fallback, the search results page itself.",
    "**2. Estimates** (assumptions): 50M daily users, 10 searches each, ~4 suggestion requests per search after debouncing; peak factor 3; 10M distinct queries worth suggesting, average 20 characters.",
    "- Requests: 50M × 10 × 4 = 2B/day ≈ 23K/s average, ≈ 70K/s peak. Each is a memory lookup, so a modest fleet of servers handles it; client and edge caching cut it further.\n- Index size: at most 10M × 20 = 200M prefix nodes, far fewer because prefixes are shared; assume ~50M nodes. With k = 10 references and per-node overhead of ~200 bytes, ≈ 10 GB. That fits in the memory of one large server, so every replica can hold the whole index: no sharding, no network hop.\n- Query log: 500M searches/day × ~100 bytes ≈ 50 GB/day into the pipeline: an ordinary batch or stream job.",
    "**3. API.**",
    fence(`GET /v1/suggest?q=gol&limit=10&lang=en
→ 200 {"q": "gol", "suggestions": ["golang", "golang generics", "golf"]}
   Cache-Control: public, max-age=300`, 'text'),
    "**4. Data model.** Offline: `query_counts(query, window, count)` in the analytics store. Index snapshot: a serialized trie (or a sorted prefix → top-k table) under `snapshots/{version}` in object storage, plus a `current` pointer. Online: the trie in memory; trending counts in Redis as sorted sets per prefix with a 1-hour TTL.",
    "**5. High-level design.** See the architecture diagram: clients → CDN → load balancer → suggestion service (in-memory trie + Redis trending overlay, rare fallback to the search cluster); the service logs queries to a stream; an aggregator maintains counts; a scheduled builder publishes new snapshots.",
    "**6. Deep dives.** *Snapshot rollout*: the builder writes `snapshots/v123`, validates it (size, sample queries, no blocked terms), then flips `current`; servers poll the pointer and swap with an atomic pointer, so a bad build can be rolled back by flipping the pointer back. *Ranking*: counts decayed by age, so last week's spike fades. *Multiple languages/regions*: one trie per language or market. *Long-tail prefixes*: below a certain depth or when the trie has no node, fall back to the search engine's suggester, which tolerates typos.",
    "**7. Bottlenecks and failures.** Memory per replica is the scaling limit: if the index outgrows one machine, shard by prefix range, which is skewed (far more queries start with `s` than with `x`), so split by measured load rather than by letter. Start-up time grows with index size: load from a compact binary format. If Redis is down, serve snapshot results without trending; if the builder fails, servers keep the last good snapshot.",
    "**8. Trade-offs.** In-memory trie (fastest, simple serving, memory-bound) over a Redis prefix table (shared, network hop per request) or a search-engine suggester (feature-rich, heavier). Offline batch plus trending overlay over fully real-time counting (simpler, cheaper, minutes-fresh instead of seconds-fresh).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Search autocomplete: in-memory index online, rebuilt offline',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Browsers / apps (debounced)', x: 70, y: 260 },
            { id: 'cdn', kind: 'cdn', label: 'CDN / edge cache', x: 220, y: 260, replicas: 2, config: { ttl: '5 min for hot prefixes' } },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 370, y: 260, replicas: 2 },
            { id: 'svc', kind: 'go-service', label: 'Suggestion service (trie in RAM)', x: 540, y: 260, replicas: 6, config: { index: '~10 GB snapshot', p99: 'few ms' } },
            { id: 'redis', kind: 'redis', label: 'Trending overlay', x: 760, y: 120, replicas: 2, config: { role: 'counter: 1h trending per prefix' } },
            { id: 'search', kind: 'search', label: 'Search cluster (fuzzy fallback)', x: 760, y: 260, replicas: 3 },
            { id: 'snap', kind: 'object-storage', label: 'Index snapshots (versioned)', x: 760, y: 410 },
            { id: 'log', kind: 'kafka', label: 'Query log', x: 540, y: 470, replicas: 3 },
            { id: 'agg', kind: 'worker', label: 'Stream aggregator', x: 300, y: 470, replicas: 2 },
            { id: 'build', kind: 'worker', label: 'Index builder', x: 920, y: 520, config: { schedule: 'hourly' } },
            { id: 'mon', kind: 'monitoring', label: 'Latency & quality metrics', x: 920, y: 80 },
          ],
          edges: [
            { id: 'c-cdn', from: 'client', to: 'cdn', protocol: 'https', label: 'GET /suggest?q=gol' },
            { id: 'cdn-lb', from: 'cdn', to: 'lb', protocol: 'https', label: 'miss' },
            { id: 'lb-svc', from: 'lb', to: 'svc', protocol: 'http' },
            { id: 'svc-redis', from: 'svc', to: 'redis', protocol: 'redis', label: 'trending for prefix' },
            { id: 'svc-search', from: 'svc', to: 'search', protocol: 'http', label: 'long tail only' },
            { id: 'svc-snap', from: 'svc', to: 'snap', protocol: 's3', label: 'load current snapshot' },
            { id: 'svc-log', from: 'svc', to: 'log', protocol: 'kafka', async: true, label: 'query events' },
            { id: 'log-agg', from: 'log', to: 'agg', protocol: 'kafka', async: true },
            { id: 'agg-redis', from: 'agg', to: 'redis', protocol: 'redis', label: 'update 1h counts' },
            { id: 'agg-snap', from: 'agg', to: 'snap', protocol: 's3', label: 'hourly count files' },
            { id: 'build-snap', from: 'build', to: 'snap', protocol: 's3', label: 'read counts, write v124, flip pointer' },
            { id: 'svc-mon', from: 'svc', to: 'mon', protocol: 'otlp', async: true },
            { id: 'agg-mon', from: 'agg', to: 'mon', protocol: 'otlp', async: true },
            { id: 'build-mon', from: 'build', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'suggest', name: 'A keystroke', steps: [
                { edge: 'c-cdn', note: 'q=gol (served at the edge if cached)' },
                { edge: 'cdn-lb', note: 'edge miss' },
                { edge: 'lb-svc' },
                { edge: 'svc-redis', note: 'any trending queries under "gol"?' },
                { edge: 'svc-redis', reverse: true },
                { edge: 'svc-log', note: 'log the query (async, sampled)' },
                { edge: 'lb-svc', reverse: true, note: 'trie top-k merged with trending' },
                { edge: 'cdn-lb', reverse: true },
                { edge: 'c-cdn', reverse: true, note: '["golang", "golang generics", "golf"]' },
              ],
            },
            {
              id: 'count', name: 'Count queries', steps: [
                { edge: 'log-agg', note: 'consume query events' },
                { edge: 'agg-redis', note: 'short-window trending counts (TTL 1h)' },
                { edge: 'agg-redis', reverse: true },
                { edge: 'agg-snap', note: 'append hourly count files' },
                { edge: 'agg-snap', reverse: true },
              ],
            },
            {
              id: 'build', name: 'Build and publish a snapshot', steps: [
                { edge: 'build-snap', note: 'hourly: read the counts' },
                { edge: 'build-snap', reverse: true },
                { edge: 'build-snap', note: 'write v124 (trie with top-k), validate, flip the current pointer' },
                { edge: 'build-snap', reverse: true },
              ],
            },
            {
              id: 'reload', name: 'Servers pick up the new index', steps: [
                { edge: 'svc-snap', note: 'poll the pointer: v124 is current' },
                { edge: 'svc-snap', reverse: true, note: 'load v124 in the background, then swap atomically' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The request path never touches a database: CDN, load balancer, then a lookup in memory plus one Redis call for trending (which the service can skip under load). Everything slow lives in the other three flows: the offline loop from query log to counts, to a published snapshot, to servers loading it. Notice the snapshot is pulled by the servers (they read a version pointer), so a bad build is rolled back by moving the pointer, and a failing builder simply leaves the last good index in service.",
    ),
  },
  tradeoffs: md(
    "- **In-memory trie in every replica** (this design): fastest possible lookups and no network hop, trivially scalable by adding replicas; limited by RAM and start-up time, and every replica pays the memory.\n- **Precomputed prefix table in a key-value store** (prefix → top-k list in Redis or a wide-column store): shared, so servers stay small and updates are per key; but each request adds a network round trip, and the table is large (one row per prefix). Redis sorted sets also support lexicographic range queries ([ZRANGEBYLEX](https://redis.io/docs/latest/commands/zrangebylex/)), which find completions alphabetically but do not rank them by popularity on their own.\n- **Search engine suggester**: engines such as Elasticsearch offer completion and term suggesters ([suggesters](https://www.elastic.co/guide/en/elasticsearch/reference/current/search-suggesters.html)) with fuzzy matching and filtering; you get features for free and run a heavier cluster with less control over ranking latency.\n- **Freshness vs cost**: hourly or daily rebuilds plus a trending overlay are cheap; fully streaming top-k per prefix is possible but much harder to run.\n- **k and prefix depth**: larger k and deeper prefixes improve coverage and cost memory linearly.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"cmp"
	"fmt"
	"strings"
)

type Suggestion struct {
	Query string
	Count int
}

// A trie node caches the k best completions of its prefix, so answering a
// request never has to scan the subtree.
type node struct {
	children map[rune]*node
	top      []Suggestion
}

const k = 3

// better orders by count (descending), then alphabetically, so the output is
// deterministic even when counts tie.
func better(a, b Suggestion) int {
	if c := cmp.Compare(b.Count, a.Count); c != 0 {
		return c
	}
	return strings.Compare(a.Query, b.Query)
}

// keep inserts s into a list sorted by better and trims it to k entries.
func keep(top []Suggestion, s Suggestion) []Suggestion {
	i := 0
	for i < len(top) && better(top[i], s) < 0 {
		i++
	}
	top = append(top[:i], append([]Suggestion{s}, top[i:]...)...)
	return top[:min(len(top), k)]
}

// Build is the offline job: count the query log, then walk each distinct
// query down the trie, offering it to the top-k list of every prefix node.
func Build(queryLog []string) *node {
	counts := map[string]int{}
	for _, q := range queryLog {
		counts[strings.ToLower(strings.TrimSpace(q))]++
	}
	root := &node{children: map[rune]*node{}}
	for q, c := range counts {
		n := root
		for _, r := range q {
			if n.children[r] == nil {
				n.children[r] = &node{children: map[rune]*node{}}
			}
			n = n.children[r]
			n.top = keep(n.top, Suggestion{q, c})
		}
	}
	return root
}

// Suggest is the online path: len(prefix) map lookups, then a cached list.
func (root *node) Suggest(prefix string) []Suggestion {
	n := root
	for _, r := range strings.ToLower(prefix) {
		if n = n.children[r]; n == nil {
			return nil
		}
	}
	return n.top
}

func main() {
	queryLog := strings.Split("golang,go,Google,golang,go tutorial,golang,go,gopher,"+
		"google,go,golang generics,gopher,good,go,golang", ",")
	trie := Build(queryLog)
	for _, p := range []string{"g", "go", "gol", "GOO", "x"} {
		fmt.Printf("%-5q ->", p)
		for _, s := range trie.Suggest(p) {
			fmt.Printf(" %s(%d)", s.Query, s.Count)
		}
		fmt.Println()
	}
}`,
    expectedOutput: `"g"   -> go(4) golang(4) google(2)
"go"  -> go(4) golang(4) google(2)
"gol" -> golang(4) golang generics(1)
"GOO" -> google(2) good(1)
"x"   ->`,
  },
  walkthrough: [
    { lines: [9, 21], text: "A `Suggestion` is a query with its count. Each trie node has children keyed by rune and a `top` list: the cached k best completions of the prefix the node represents. k is 3 here to keep the output short." },
    { lines: [23, 30], text: "`better` is a total order: count descending, then alphabetical. A total order matters: without the tie-break, equal counts could come out in a different order on each build (Go randomizes map iteration), and users would see suggestions shuffle." },
    { lines: [32, 40], text: "`keep` inserts a suggestion at its sorted position and trims the list to k. Sorting before trimming is essential; trimming first could throw away a better candidate (this lesson's find-the-bug question)." },
    { lines: [42, 61], text: "`Build` is the offline job in miniature: normalize and count the raw query log, then walk each distinct query down the trie, creating nodes as needed, and offer it to the top-k list of **every** prefix node on its path. Build cost is proportional to the total length of all queries times k." },
    { lines: [63, 72], text: "`Suggest` is the online path: lowercase the prefix (the same normalization as the build), take one map step per rune, and return the cached list. No scanning, no sorting at request time." },
    { lines: [74, 85], text: "The log has mixed case and repeats. \"g\" and \"go\" share the same top 3; \"GOO\" is normalized to \"goo\"; an unknown prefix returns nothing, which the API would turn into an empty list (or a fuzzy fallback)." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'add-cache' } },
    instructions: md(
      "**Simulation: caching the read path.** Autocomplete traffic is extremely skewed: a small set of short prefixes gets most requests. Add a cache in the simulator and raise the hit ratio: watch the backend load and the latency tail fall. Then lower it to model a cold start after a deploy or a cache flush, and see why servers should load the snapshot *before* they report ready.",
      "**Try it in Go:**\n1. Change `k` to 1. What does \"gol\" return? What would change if two queries tied?\n2. Remove the alphabetical tie-break in `better` (return 0 when counts tie) and run the program several times. Do the results for \"g\" stay stable? Why not?\n3. Add `\"Golang\"` ten more times to the log. Which prefixes' lists change? Only the nodes on that query's path are touched, which is why incremental updates are possible in principle.",
    ),
  },
  production: md(
    "- **Safety filtering** is not optional: block offensive, defamatory and personal data (emails, phone numbers) from suggestions with blocklists and classifiers in the build pipeline, plus an emergency \"remove this suggestion now\" path that does not wait for the next build.\n- **Privacy**: aggregate before building; only suggest queries searched by enough distinct users, so a single person's query never appears.\n- **Monitoring**: server p50/p99 per region, snapshot version and age per replica, build duration and size, the share of requests with zero suggestions, and suggestion click-through rate as the quality metric.\n- **Rollout**: validate snapshots automatically, roll out new versions gradually, keep the previous version for instant rollback.\n- **Cost**: memory dominates. Compact encodings (arrays instead of maps per node, shared string storage) can cut the index several times; measure with real data.",
  ),
  mistakes: [
    {
      title: 'Querying the main database with LIKE on every keystroke',
      wrong: `SELECT query FROM searches WHERE query LIKE 'gol%' GROUP BY query ORDER BY count(*) DESC LIMIT 10`,
      right: `-- offline: aggregate counts, build the prefix index
-- online: walk the in-memory trie, return the precomputed top-k`,
      explanation: "Aggregating and sorting at request time is far too slow and puts tens of thousands of queries per second on a database. Precompute rankings offline and serve them from memory.",
    },
    {
      title: 'Scanning the subtree at request time',
      explanation: "A plain trie finds the prefix node quickly, but collecting and ranking everything under a short prefix like \"s\" touches a large fraction of the index. Cache the top-k at each node (or cap the scan) so request cost does not depend on how popular the prefix is.",
    },
    {
      title: 'Different normalization at build time and query time',
      explanation: "If the builder lowercases and trims queries but the server looks up the raw prefix (or the other way round), \"GOL\" finds nothing. Use one normalization function, shared by both paths, and test it.",
    },
    {
      title: 'Rebuilding everything to show a trending query',
      explanation: "Running the full build every minute to catch trends is expensive and fragile. Keep a small short-window overlay for trending queries and merge it at request time; rebuild the big index on a relaxed schedule.",
    },
  ],
  bestPractices: [
    "Set the latency budget first; it rules out request-time aggregation and database round trips.",
    "Precompute top-k per prefix offline; make the online lookup O(prefix length).",
    "Hold the index in memory in stateless replicas; publish versioned snapshots and swap atomically.",
    "Use a deterministic ranking (total order) and one shared normalization function.",
    "Debounce and cache on the client and at the edge; filter unsafe and private queries in the pipeline.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'How many trie nodes (distinct non-empty prefixes) do these four queries need, and how many top-k references if every node stores k = 10?',
      code: `package main

import "fmt"

func main() {
	queries := []string{"go", "golang", "google", "gopher"}
	prefixes := map[string]bool{} // one trie node per distinct prefix
	for _, q := range queries {
		for i := 1; i <= len(q); i++ {
			prefixes[q[:i]] = true
		}
	}
	fmt.Println(len(prefixes))

	// Precomputed top-k: every node stores k references.
	const k = 10
	fmt.Println(len(prefixes) * k)
}`,
      answer: `14
140`,
      explanation: "The prefixes are g, go, gol, gola, golan, golang, goo, goog, googl, google, gop, goph, gophe, gopher: 14 nodes, because the first two characters are shared. With k = 10 references per node that is 140 references. Shared prefixes keep tries compact; per-node top-k lists are what make them large.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does the design cache the top-k completions at every trie node?',
      options: [
        'To make the trie smaller in memory',
        'So that a lookup costs one step per prefix character plus returning a list, no matter how many queries share the prefix',
        'Because a trie cannot otherwise find completions of a prefix',
        'To make the offline build faster',
      ],
      answer: 1,
      explanation: "Finding the node is cheap; ranking its whole subtree is not. Precomputing the answer per node trades memory and build time for constant request-time work, which is the right trade for a per-keystroke endpoint.",
    },
    {
      kind: 'mcq',
      prompt: 'A celebrity name starts trending this hour. The trie is rebuilt every 24 hours. What is the most proportionate way to show it in suggestions within minutes?',
      options: [
        'Rebuild the whole trie every minute',
        'Switch the service to query the database with LIKE',
        'Maintain short-window counts in a fast store from the query stream and merge trending queries into the snapshot results at request time',
        'Increase the CDN cache TTL',
      ],
      answer: 2,
      explanation: "A trending overlay handles the small, fast-changing part of the data cheaply; the big index can stay on its slow, safe build schedule. A longer CDN TTL would make freshness worse, not better.",
    },
    {
      kind: 'findbug',
      prompt: 'This helper should keep the k best suggestions of a trie node. Which lines are wrong?',
      code: `// keep adds s to the top-k list of a trie node.
func keep(top []Suggestion, s Suggestion) []Suggestion {
	top = append(top, s)
	if len(top) > k {
		top = top[:k]
	}
	slices.SortFunc(top, better)
	return top
}`,
      bugLines: [4, 5],
      explanation: "It trims to k **before** sorting. When the list already holds k entries and the new suggestion is better than one of them, the new one is appended at position k and immediately cut off, or a good entry is cut instead of the worst. Sort (or insert in order) first, then trim.",
    },
  ],
  exercises: [
    {
      id: 'b8-autocomplete-trie-topk',
      title: 'A trie with ranked top-k suggestions',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement a trie that stores how often each query was searched:",
        "- `Insert(query, count)` adds `count` searches of `query`; inserting the same query again **adds** to its count.\n- `Top(prefix, k)` returns up to `k` stored queries that start with `prefix`, **most searched first**, equal counts **alphabetically**. An unknown prefix returns no results (`nil` or empty); the empty prefix ranks every query; a query equal to the prefix itself counts as a completion.",
        "This is the plain-trie version (collect the subtree, then sort); the lesson's example shows the precomputed top-k version.",
      ),
      starter: `package main

import (
	"fmt"
	"slices"
	"strings"
)

type Trie struct {
	children map[rune]*Trie
	count    int // > 0 if a query ends here: how often it was searched
}

func NewTrie() *Trie { return &Trie{children: map[rune]*Trie{}} }

// Insert adds count searches of query (counts accumulate across calls).
func (t *Trie) Insert(query string, count int) {
	// TODO: walk/create one child per rune, then add count at the last node.
}

// Top returns up to k queries that start with prefix, most searched first;
// equal counts are ordered alphabetically. Unknown prefix: no results.
func (t *Trie) Top(prefix string, k int) []string {
	// TODO: find the prefix node, collect every completion below it
	// (depth-first), sort with slices.SortFunc, keep the first k.
	_ = slices.SortFunc[[]string, string]
	_ = strings.Compare
	return nil
}

func main() {
	t := NewTrie()
	t.Insert("go", 5)
	t.Insert("golang", 9)
	t.Insert("gopher", 5)
	fmt.Println(t.Top("go", 2))
}`,
      solution: `package main

import (
	"fmt"
	"slices"
	"strings"
)

type Trie struct {
	children map[rune]*Trie
	count    int // > 0 if a query ends here: how often it was searched
}

func NewTrie() *Trie { return &Trie{children: map[rune]*Trie{}} }

// Insert adds count searches of query (counts accumulate across calls).
func (t *Trie) Insert(query string, count int) {
	n := t
	for _, r := range query {
		if n.children[r] == nil {
			n.children[r] = NewTrie()
		}
		n = n.children[r]
	}
	n.count += count
}

// Top returns up to k queries that start with prefix, most searched first;
// equal counts are ordered alphabetically. Unknown prefix: no results.
func (t *Trie) Top(prefix string, k int) []string {
	n := t
	for _, r := range prefix {
		n = n.children[r]
		if n == nil {
			return nil
		}
	}
	type hit struct {
		q string
		c int
	}
	var hits []hit
	var walk func(n *Trie, path []rune)
	walk = func(n *Trie, path []rune) {
		if n.count > 0 {
			hits = append(hits, hit{string(path), n.count})
		}
		for r, child := range n.children {
			walk(child, append(path, r))
		}
	}
	walk(n, []rune(prefix))
	slices.SortFunc(hits, func(a, b hit) int {
		if a.c != b.c {
			return b.c - a.c
		}
		return strings.Compare(a.q, b.q)
	})
	var out []string
	for _, h := range hits[:min(k, len(hits))] {
		out = append(out, h.q)
	}
	return out
}

func main() {
	t := NewTrie()
	t.Insert("go", 5)
	t.Insert("golang", 9)
	t.Insert("gopher", 5)
	fmt.Println(t.Top("go", 2))
}`,
      hints: [
        "Insert: `for _, r := range query`, creating `n.children[r]` when nil, then `n.count += count` at the last node.",
        "Top: walk the prefix first (return nil on a missing child), then a recursive `walk(node, path []rune)` that records `string(path)` wherever `count > 0`.",
        "Sort with `slices.SortFunc`: compare counts descending first, then `strings.Compare` on the queries; return at most `k` entries with `hits[:min(k, len(hits))]`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func sample() *Trie {
	t := NewTrie()
	for q, c := range map[string]int{
		"go": 40, "golang": 90, "gopher": 40, "google": 70, "good": 10, "rust": 50,
	} {
		t.Insert(q, c)
	}
	return t
}

func TestTop(t *testing.T) {
	tr := sample()
	cases := []struct {
		prefix string
		k      int
		want   []string
	}{
		{"go", 3, []string{"golang", "google", "go"}}, // go and gopher tie at 40: alphabetical
		{"go", 4, []string{"golang", "google", "go", "gopher"}},
		{"goo", 5, []string{"google", "good"}}, // fewer than k
		{"g", 1, []string{"golang"}},
		{"", 2, []string{"golang", "google"}}, // empty prefix: global top
		{"golang", 3, []string{"golang"}},     // the prefix itself is a query
		{"java", 3, nil},                      // unknown prefix
	}
	for _, c := range cases {
		if got := tr.Top(c.prefix, c.k); !slices.Equal(got, c.want) {
			t.Errorf("Top(%q, %d) = %q, want %q", c.prefix, c.k, got, c.want)
		}
	}
}

func TestInsertAccumulates(t *testing.T) {
	tr := sample()
	tr.Insert("good", 100) // "good" goes viral: 10 + 100 = 110
	if got := tr.Top("go", 2); !slices.Equal(got, []string{"good", "golang"}) {
		t.Fatalf("after Insert(\\"good\\", 100): Top(\\"go\\", 2) = %q, want [good golang]", got)
	}
}` },
      expectedOutputDescription: 'Top returns completions ranked by count with alphabetical tie-breaks, handles unknown and empty prefixes, and Insert accumulates counts.',
    },
  ],
  realWorld: md(
    "- Search engines ship suggesters as a feature: Elasticsearch's completion suggester is designed for fast as-you-type prefix lookups, alongside term and phrase suggesters for corrections ([Elasticsearch suggesters](https://www.elastic.co/guide/en/elasticsearch/reference/current/search-suggesters.html)). Many products start there instead of building a custom trie.\n- Redis sorted sets with all members at the same score are ordered lexicographically, which [ZRANGEBYLEX](https://redis.io/docs/latest/commands/zrangebylex/) uses for prefix range queries; its documentation describes building autocomplete-style indexes this way. Ranking by popularity still needs precomputed per-prefix lists or extra structure.\n- The general shape (offline aggregation of logs, an in-memory serving index, a fast-moving freshness layer) is a common pattern for many ranking-heavy, latency-critical lookups, not just autocomplete.",
  ),
  goConnection: {
    lessons: ['l2-maps', 'l2-slices-package', 'l1-types-strings', 'l4-atomics', 'l5-in-memory-cache', 'l3-table-tests'],
    note: md(
      "A trie is a tree of structs with `map[rune]*node` children; ranging over a string yields runes, so multi-byte characters work (`l1-types-strings`). Ranking uses `slices.SortFunc` with `cmp.Compare` and `strings.Compare` for a deterministic total order. Swapping a freshly loaded snapshot without locks on the read path is a job for `atomic.Pointer[T]` (`l4-atomics`): readers `Load()` the current index, the loader `Store()`s the new one.",
    ),
  },
  summary: [
    'Autocomplete is a per-keystroke, latency-critical lookup: do the expensive work offline.',
    'A trie finds a prefix in O(prefix length); caching top-k per node makes ranking free at request time.',
    'Stateless replicas hold a versioned index snapshot in memory and swap new versions atomically.',
    'A short-window trending overlay provides freshness without frequent full rebuilds.',
    'Client debounce and caching, edge caching, safety filtering and privacy thresholds are part of the design.',
  ],
  furtherReading: [
    { title: 'Trie (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Trie', kind: 'tutorial' },
    { title: 'Elasticsearch: Suggesters', url: 'https://www.elastic.co/guide/en/elasticsearch/reference/current/search-suggesters.html', kind: 'official' },
    { title: 'Redis: ZRANGEBYLEX', url: 'https://redis.io/docs/latest/commands/zrangebylex/', kind: 'official' },
    { title: 'slices package', url: 'https://pkg.go.dev/slices', kind: 'package' },
  ],
  thinking: {
    model: 'Every keystroke is a request with a budget of a few tens of milliseconds, so the online path may only look things up, never compute. Rank offline, pin each prefix\'s best answers right next to it, and handle freshness with a small overlay.',
    questions: [
      'What is the end-to-end latency budget per keystroke, network included?',
      'What can be precomputed, and how stale may it be?',
      'How large is the prefix index, and does it fit in one server\'s memory?',
      'Is the query normalised by exactly the same rules at build time and query time?',
      'How does a trending query get in, or an offensive one get out, quickly?',
    ],
    approach: [
      'Turn the budget into a rule: online work must be proportional to prefix length and served from memory.',
      'Aggregate query logs offline and store the top k completions at every prefix node.',
      'Ship the built index to stateless replicas and swap versions atomically.',
      'Add a small real-time overlay for trending queries and a blocklist applied at serve time.',
      'Cut load on the client: debounce, reuse results for earlier prefixes, and cancel stale requests.',
    ],
    rulesOfThumb: [
      'If an answer depends only on the prefix, cache it; short prefixes are extremely hot and cache well.',
      'Use one shared normalisation function in both the builder and the server.',
      'Rebuild on a schedule and patch with an overlay rather than mutating a live index.',
      'A search engine\'s built-in suggester is fine until latency or cost per keystroke says otherwise.',
    ],
    misconceptions: [
      {
        myth: 'A trie is fast simply because lookup is O(prefix length).',
        reality: 'Reaching the prefix node is cheap, but ranking by scanning its subtree is not; storing the top k at each node is what makes it fast.',
      },
      {
        myth: 'Fresh suggestions need real-time index updates.',
        reality: 'Most suggestions change slowly; a periodic rebuild plus a small trending overlay covers freshness at a fraction of the cost.',
      },
    ],
    models: ['tails-not-averages', 'read-write-ratio', 'estimate-first'],
  },
}
