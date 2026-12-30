import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type Over = Record<string, Partial<SceneEntity>>

const base: Record<string, SceneEntity> = {
  users: { kind: 'users', x: -11, y: 0, count: 8, label: 'Shoppers', sub: '1.5k searches/s' },
  api: { kind: 'server', x: -4, y: 0, label: 'catalog-api', sub: 'Go service', go: 'http.Server', load: 0.4 },
  db: { kind: 'db', x: 3, y: -6, label: 'listings db', sub: '20M rows, the truth', load: 0.3 },
  search: { kind: 'search', x: 4, y: 4, label: 'Search index', sub: 'products (alias)' },
  batch: { kind: 'job', x: 10, y: -1, label: 'Nightly rebuild', sub: 'full export' },
  queue: { kind: 'queue', x: 10, y: -6, label: 'Change stream', sub: 'outbox / CDC', count: 3, capacity: 8 },
  indexer: { kind: 'worker', x: 12, y: 1, label: 'Indexer', sub: 'goroutines', go: 'go index(ev)' },
  next: { kind: 'search', x: 11, y: 8, label: 'products_v8', sub: 'new analyzer' },
  cdn: { kind: 'cdn', x: -10, y: 7, label: 'Edge cache', sub: 'popular prefixes' },
  ta: { kind: 'kv', x: -3, y: 8, label: 'Typeahead', sub: 'prefix trie in memory' },
  mon: { kind: 'monitor', x: -4, y: -7, label: 'Search analytics', sub: 'clicks, zero results' },
  s1: { kind: 'shard', x: -1, y: 11, label: 'Shard 1', sub: 'IDs hash 0' },
  s2: { kind: 'shard', x: 5, y: 11, label: 'Shard 2', sub: 'IDs hash 1' },
  s3: { kind: 'shard', x: 11, y: 11, label: 'Shard 3', sub: 'IDs hash 2' },
}

const allLinks: Record<string, SceneLink> = {
  ua: { from: 'users', to: 'api' },
  ad: { from: 'api', to: 'db' },
  as: { from: 'api', to: 'search' },
  db2b: { from: 'db', to: 'batch', style: 'dashed' },
  b2s: { from: 'batch', to: 'search', style: 'dashed' },
  dq: { from: 'db', to: 'queue' },
  qi: { from: 'queue', to: 'indexer' },
  is: { from: 'indexer', to: 'search' },
  in: { from: 'indexer', to: 'next', style: 'dashed' },
  uc: { from: 'users', to: 'cdn' },
  ct: { from: 'cdn', to: 'ta' },
  am: { from: 'api', to: 'mon', style: 'dashed' },
  ss1: { from: 'search', to: 's1' },
  ss2: { from: 'search', to: 's2' },
  ss3: { from: 'search', to: 's3' },
}

const ents = (ids: string[], over: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...over[id] }]))
const links = (ids: string[], over: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...over[id] }]))

// The synced design used from step 5 on: writes go to the db, changes stream to the index.
const synced = ['users', 'api', 'db', 'search', 'queue', 'indexer']
const syncedLinks = ['ua', 'ad', 'as', 'dq', 'qi', 'is']
const syncedFlows = [
  { route: ['ua', 'as'], rate: 2.4, back: true },
  { route: ['ad'], kind: 'write' as const, rate: 0.6 },
  { route: ['dq', 'qi', 'is'], kind: 'msg' as const, rate: 0.6 },
]
const syncedScene = (over: Over = {}): Scene => ({ entities: ents(synced, over), links: links(syncedLinks), flows: syncedFlows })

export const story: Story = {
  id: 'search-at-scale',
  part: 'engineering',
  title: 'Search at Scale',
  summary: 'Why LIKE stops working: inverted indexes, ranking, keeping the index in sync with the database, and typeahead.',
  minutes: 12,
  level: 'advanced',
  metrics: [
    { id: 'p95', label: 'Search p95', unit: 'ms', good: 'low' },
    { id: 'dbcpu', label: 'DB CPU', unit: 'pct', good: 'low' },
    { id: 'lag', label: 'Index lag', unit: 'none', good: 'low' },
    { id: 'zero', label: 'Zero-result searches', unit: 'pct', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'heavy', label: 'full table scan' },
    { kind: 'write', label: 'listing write' },
    { kind: 'msg', label: 'change event' },
    { kind: 'fail', label: 'lost update' },
  ],
  goals: [
    { text: 'Why `LIKE \'%term%\'` scans every row', step: 0 },
    { text: 'How an inverted index answers a query', step: 1 },
    { text: 'Tokenising, stemming and ranking with BM25', step: 2 },
    { text: 'Keeping the index in sync with outbox or CDC', step: 5 },
    { text: 'Reindexing behind an alias and building typeahead', step: 6 },
    { text: 'Sharding the index and scatter-gather', step: 8 },
  ],
  steps: [
    {
      short: 'LIKE scan',
      chapter: 'problem',
      title: 'Search with LIKE melts the database',
      body: [
        'Our marketplace has 20 million listings in Postgres, and search is `WHERE title ILIKE \'%red boot%\'`. A B-tree index sorts titles from their first character, so a pattern that starts with `%` cannot use it. Every search reads every row.',
        'At 1,500 searches a second the database spends most of its CPU scanning, and checkout writes slow down with it. The results are bad too: "boots" does not match "boot", word order matters, there is no ranking, and one typo returns nothing.',
      ],
      callout: { kind: 'warn', text: 'Search load on the primary database hurts the writes that make you money.' },
      metrics: { p95: 4200, dbcpu: 92, lag: 'none', zero: 14 },
      predict: {
        question: 'There is a B-tree index on `title`. Why does `ILIKE \'%red boot%\'` not use it?',
        hint: 'Think about how a phone book is sorted.',
      },
      scene: {
        entities: ents(['users', 'api', 'db'], { db: { load: 0.92, state: 'hot', tags: [{ text: 'seq scan 20M rows', tone: 'red', icon: 'alert' }] } }),
        links: links(['ua', 'ad']),
        flows: [{ route: ['ua', 'ad'], rate: 2, pattern: ['heavy'], back: true, speed: 0.6 }],
      },
    },
    {
      short: 'Inverted index',
      chapter: 'solution',
      title: 'Turn it inside out: terms to documents',
      body: [
        'An **inverted index** is the index at the back of a book. For every term it stores a **postings list**: the sorted IDs of the documents that contain it, often with counts and positions. `red` → [3, 9, 41, ...], `boot` → [9, 12, 41, ...].',
        'A query looks up each term and intersects the lists, starting with the rarest. That touches thousands of entries, not 20 million rows. We load a separate search index with a nightly export and send queries there; the database keeps doing writes.',
      ],
      callout: { kind: 'tip', text: 'Try Postgres full-text search first (`tsvector` with a GIN index). It is an inverted index inside your database and is enough for many products. Move to a dedicated engine for typo tolerance, heavy relevance tuning or very large scale.' },
      changes: ['+ Search index, loaded nightly', '~ Queries go to the index, not the db', '~ p95 4.2 s → 45 ms', '~ DB CPU 92% → 30%'],
      metrics: { p95: 45, dbcpu: 30, lag: '24 h', zero: 14 },
      scene: {
        entities: ents(['users', 'api', 'db', 'search', 'batch'], {
          search: { state: 'new', tags: [{ text: 'boot → 9, 12, 41', icon: 'list' }] },
          batch: { tags: [{ text: 'every night', icon: 'clock' }] },
        }),
        links: links(['ua', 'ad', 'as', 'db2b', 'b2s']),
        flows: [
          { route: ['ua', 'as'], rate: 2.4, back: true },
          { route: ['ad'], kind: 'write', rate: 0.6 },
          { route: ['db2b', 'b2s'], kind: 'msg', rate: 0.4 },
        ],
      },
      go: {
        code: `type Index map[string][]int // term -> sorted doc IDs: a postings list

// intersect walks two sorted postings lists in step: O(len(a)+len(b)).
func intersect(a, b []int) []int {
	var out []int
	for i, j := 0, 0; i < len(a) && j < len(b); {
		switch {
		case a[i] == b[j]:
			out = append(out, a[i])
			i++
			j++
		case a[i] < b[j]:
			i++
		default:
			j++
		}
	}
	return out
}`,
        caption: 'Because postings are sorted, an AND query is a merge-style walk. Real engines add skip lists and compression, but the idea is the same.',
        lesson: 'b3-nosql-search',
      },
    },
    {
      short: 'Analysis',
      chapter: 'technique',
      title: 'Text becomes terms',
      body: [
        'Before indexing, an **analyzer** turns text into terms: split on spaces and punctuation (*tokenise*), lowercase, fold accents (é → e), drop very common words, and *stem* so "boots", "booted" and "booting" all become `boot`. Synonyms can map "sneaker" to "trainer".',
        'The same analyzer must run on the query. If documents are stemmed and queries are not, "boots" finds nothing. Analyzers are language-specific, and a change to one means re-analysing every document.',
      ],
      callout: { kind: 'insight', text: 'Most "search is broken" bugs are analysis bugs: the document and the query were turned into different terms.' },
      changes: ['+ Analyzer: tokenise, lowercase, stem', '~ Same analyzer at index and query time', '~ Zero-result searches 14% → 6%'],
      metrics: { p95: 45, dbcpu: 30, lag: '24 h', zero: 6 },
      scene: {
        entities: ents(['users', 'api', 'db', 'search', 'batch'], {
          batch: { tags: [{ text: 'analyze then index', icon: 'filter' }] },
          api: { tags: [{ text: 'same analyzer', icon: 'filter' }] },
          search: { tags: [{ text: '"Boots!" → boot', icon: 'hash' }] },
        }),
        links: links(['ua', 'ad', 'as', 'db2b', 'b2s']),
        flows: [
          { route: ['ua', 'as'], rate: 2.4, back: true },
          { route: ['ad'], kind: 'write', rate: 0.6 },
          { route: ['db2b', 'b2s'], kind: 'msg', rate: 0.4 },
        ],
      },
      go: {
        code: `func tokenize(s string) []string {
	words := strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsNumber(r)
	})
	var terms []string
	for _, w := range words {
		if !stopWords[w] {
			terms = append(terms, stem(w)) // "boots" -> "boot"
		}
	}
	return terms
}

// Add indexes a document. Add docs in increasing ID order and every list stays sorted.
func (ix Index) Add(id int, text string) {
	seen := map[string]bool{}
	for _, t := range tokenize(text) {
		if !seen[t] {
			seen[t] = true
			ix[t] = append(ix[t], id)
		}
	}
}`,
        caption: 'A toy analyzer and indexer. `stem` stands in for a real stemmer; the query path must call the same `tokenize`.',
        lesson: 'b3-nosql-search',
      },
    },
    {
      short: 'Ranking',
      chapter: 'technique',
      title: 'Matching is easy; ordering is the product',
      body: [
        '"red leather boots" matches 40,000 listings and the user reads ten. Classic scoring: a term counts more when it appears often in *this* document (term frequency) and rarely across *all* documents (inverse document frequency). That is **TF-IDF**. **BM25** refines it: the tenth mention of "boot" adds far less than the first, and long descriptions do not win just by being long.',
        'Text score is only one signal. Production ranking blends it with popularity, recency, stock, price and sometimes personalisation, often in two phases: a cheap BM25 pass picks the top 1,000, then a richer model re-ranks those.',
      ],
      callout: { kind: 'tip', text: 'Boost fields differently: a match in the title usually matters more than one deep in the description.' },
      changes: ['+ BM25 text score', '+ Popularity and stock signals', '~ Two-phase: retrieve, then re-rank'],
      metrics: { p95: 60, dbcpu: 30, lag: '24 h', zero: 6 },
      predict: {
        question: 'In the query "red leather boots", which word should count most toward a listing\'s score, and why?',
        hint: 'Which word appears in the fewest listings?',
      },
      scene: {
        entities: ents(['users', 'api', 'db', 'search', 'batch'], {
          search: { tags: [{ text: 'BM25 + popularity', icon: 'trend' }, { text: 'top 1,000 → re-rank', icon: 'filter' }] },
        }),
        links: links(['ua', 'ad', 'as', 'db2b', 'b2s']),
        flows: [
          { route: ['ua', 'as'], rate: 2.4, back: true },
          { route: ['ad'], kind: 'write', rate: 0.6 },
          { route: ['db2b', 'b2s'], kind: 'msg', rate: 0.4 },
        ],
      },
    },
    {
      short: 'Drift',
      chapter: 'problem',
      title: 'Dual writes drift apart',
      body: [
        'Sellers hate the 24-hour delay, so the team makes `catalog-api` write the database and then the index on every change. It works in testing. In production the index write sometimes times out after the database commit, and two quick edits sometimes reach the index in the wrong order.',
        'Nothing errors loudly. A sold-out boot keeps appearing, a price shows yesterday\'s value, a deleted listing comes back. The index has silently diverged from the source of truth.',
      ],
      callout: { kind: 'warn', text: 'Writing two systems from application code without a transaction means some failure will update one and not the other.' },
      changes: ['− Nightly rebuild', '+ API writes db, then index', '~ Some index writes fail or reorder'],
      metrics: { p95: 60, dbcpu: 31, lag: 'drifting', zero: 6 },
      scene: {
        entities: ents(['users', 'api', 'db', 'search'], {
          api: { tags: [{ text: 'dual write', tone: 'amber', icon: 'split' }] },
          search: { state: 'slow', tags: [{ text: 'stale prices', tone: 'red', icon: 'alert' }] },
        }),
        links: links(['ua', 'ad', 'as'], { as: { fail: 0.2 } }),
        flows: [
          { route: ['ua', 'as'], rate: 2, back: true },
          { route: ['ad'], kind: 'write', rate: 0.6 },
          { route: ['as'], kind: 'fail', rate: 0.4 },
        ],
      },
    },
    {
      short: 'CDC',
      chapter: 'solution',
      title: 'One source of truth, one stream of changes',
      body: [
        'Write only the database. Capture changes reliably: either an **outbox** row written in the same transaction as the listing, or **change data capture** that reads the database\'s replication log. An **indexer** consumes the stream and upserts documents into the index.',
        'Delivery is at least once and may reorder, so each document carries a version (a row version or sequence number) and the indexer ignores an event older than what the index already has. The index is now **eventually consistent**: typically under a second behind, and it catches up after any outage by replaying the stream.',
      ],
      callout: { kind: 'tip', text: 'Read-your-writes for sellers: after an edit, show the seller\'s own listing page from the database, not from search.' },
      changes: ['− Dual write from the API', '+ Outbox or CDC change stream', '+ Idempotent, versioned upserts', '~ Index lag about 0.8 s'],
      metrics: { p95: 60, dbcpu: 33, lag: '0.8 s', zero: 6 },
      scene: syncedScene({
        queue: { state: 'new' },
        indexer: { state: 'new', tags: [{ text: 'skip older versions', icon: 'filter' }] },
      }),
    },
    {
      short: 'Reindex',
      chapter: 'technique',
      title: 'Rebuild behind an alias',
      body: [
        'A new analyzer (better stemming, new synonyms) means every document must be re-analysed. Never rebuild in place. Create `products_v8` beside `products_v7`, bulk-load it from a database snapshot, then replay the change stream from the snapshot\'s position so it catches up.',
        'Compare document counts and run a set of golden queries against both. Then switch the alias `products` from v7 to v8 in one atomic step. Queries never notice, and rolling back is one more alias switch while v7 is still around.',
      ],
      callout: { kind: 'insight', text: 'Because the index is derived data, you can always throw it away and rebuild it. Design so that rebuilding is routine, not an emergency.' },
      changes: ['+ products_v8 built in the background', '+ Stream replayed into both', '~ Alias switched after checks'],
      metrics: { p95: 60, dbcpu: 38, lag: '0.8 s', zero: 5 },
      scene: {
        entities: ents([...synced, 'next'], {
          search: { sub: 'products_v7', tags: [{ text: 'alias: products', icon: 'flag' }] },
          next: { state: 'new', tags: [{ text: 'catching up', tone: 'amber', icon: 'refresh' }] },
        }),
        links: links([...syncedLinks, 'in']),
        flows: [...syncedFlows, { route: ['in'], kind: 'msg', rate: 1.2 }],
      },
    },
    {
      short: 'Typeahead',
      chapter: 'technique',
      title: 'Typeahead: answers per keystroke',
      body: [
        'Suggestions must appear while the user types, so the whole round trip gets a budget of tens of milliseconds. Two common designs: a **prefix trie** of popular past queries, where each node stores its top few completions precomputed, held in memory; or **edge n-grams** in the search index ("bo", "boo", "boot") so prefixes match like ordinary terms.',
        'Build the suggestion list offline from query logs, filter out offensive and personal data, and refresh it every few minutes or hours. Cache popular prefixes at the edge, and debounce in the client so you send a request after a short pause, not on every key.',
      ],
      callout: { kind: 'tip', text: 'Short prefixes are few and hot: "b" and "bo" are asked constantly, so cache them aggressively.' },
      changes: ['+ Typeahead service (trie in memory)', '+ Edge cache for hot prefixes', '+ Client debounce'],
      metrics: { p95: 60, dbcpu: 33, lag: '0.8 s', zero: 5 },
      scene: {
        entities: ents([...synced, 'cdn', 'ta'], {
          ta: { state: 'new', tags: [{ text: 'bo → boots, bowl', icon: 'search' }] },
          cdn: { tags: [{ text: 'hit 85%', tone: 'green', icon: 'zap' }] },
        }),
        links: links([...syncedLinks, 'uc', 'ct']),
        flows: [...syncedFlows, { route: ['uc'], rate: 3, back: true }, { route: ['ct'], rate: 0.6, back: true }],
      },
    },
    {
      short: 'Scatter-gather',
      chapter: 'technique',
      title: 'Shard the index, scatter the query',
      body: [
        'At 500 million listings one machine cannot hold the index. Split documents into **shards** by a hash of the listing ID. A query goes to *every* shard (scatter); each returns its own top results and a coordinator merges them (gather). **Replicas** of each shard add read throughput and survive a lost node.',
        'Fan-out has a tail-latency tax: the query is as slow as the slowest shard. Set a per-shard deadline, return partial results with a flag when one shard is late, and consider hedging a slow request to another replica.',
      ],
      callout: { kind: 'warn', text: 'Each shard returns its top k, not the global top k, so the coordinator must ask each for at least k results to merge correctly.' },
      changes: ['+ 3 shards, hashed by listing ID', '+ Coordinator scatters and merges', '+ Per-shard deadline, partial results'],
      metrics: { p95: 75, dbcpu: 33, lag: '0.9 s', zero: 5 },
      predict: {
        question: 'Each shard is slow on 1% of requests. With 20 shards, roughly how often does a query wait on at least one slow shard?',
        hint: '1 − 0.99²⁰',
      },
      scene: {
        entities: ents(['users', 'api', 'search', 's1', 's2', 's3'], {
          search: { label: 'Coordinator', sub: 'scatter, merge top k' },
          s2: { state: 'slow', tags: [{ text: 'p99 straggler', tone: 'amber', icon: 'clock' }] },
        }),
        links: links(['ua', 'as', 'ss1', 'ss2', 'ss3']),
        flows: [
          { route: ['ua', 'as'], rate: 1.5, back: true },
          { route: ['ss1'], rate: 1.5, back: true },
          { route: ['ss2'], rate: 1.5, back: true, speed: 0.6 },
          { route: ['ss3'], rate: 1.5, back: true },
        ],
      },
      go: {
        code: `func (c *Coordinator) Search(ctx context.Context, q Query, k int) []Hit {
	ctx, cancel := context.WithTimeout(ctx, 150*time.Millisecond)
	defer cancel()
	results := make(chan []Hit, len(c.shards)) // buffered: no goroutine leaks
	for _, s := range c.shards {
		go func() {
			hits, err := s.TopK(ctx, q, k)
			if err != nil {
				hits = nil // a missing shard degrades results, not the page
			}
			results <- hits
		}()
	}
	var all []Hit
	for range c.shards {
		all = append(all, <-results...)
	}
	slices.SortFunc(all, func(a, b Hit) int { return cmp.Compare(b.Score, a.Score) })
	return all[:min(k, len(all))]
}`,
        caption: 'Fan-out and fan-in with one shared deadline. Each shard returns its own top k; the coordinator merges and keeps the best k overall.',
        lesson: 'l4-fan-out-fan-in',
      },
    },
    {
      short: 'Relevance',
      chapter: 'case',
      title: 'Case: "phone case" returns phones',
      body: [
        'Complaints arrive: searching "phone case" shows phones first. An engineer could tweak a boost until that one query looks right, and quietly break a hundred others. Instead the team measures. A **golden set** of 300 real queries with graded results gives an offline score (for example NDCG) for every ranking change. Online, an A/B test watches click-through, add-to-cart and the **zero-result rate**.',
        'The fix: treat "phone case" as a phrase and boost the category field for accessory queries. The golden set improves, the A/B test confirms it, and a dashboard of the top zero-result queries feeds new synonyms and typo tolerance every week.',
      ],
      callout: { kind: 'insight', text: 'Relevance is tuned with data, not anecdotes. Every change is a trade between queries; measure the whole set.' },
      changes: ['+ Golden query set with graded results', '+ A/B test on ranking changes', '+ Weekly zero-result review', '~ Zero results 5% → 3%'],
      metrics: { p95: 70, dbcpu: 33, lag: '0.8 s', zero: 3 },
      scene: {
        entities: ents([...synced, 'mon'], {
          mon: { state: 'new', tags: [{ text: 'zero results 3%', tone: 'green', icon: 'trend' }, { text: 'A/B: +4% clicks', icon: 'activity' }] },
        }),
        links: links([...syncedLinks, 'am']),
        flows: [...syncedFlows, { route: ['am'], kind: 'msg', rate: 0.8 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        '`LIKE \'%x%\'` scans every row. An inverted index maps analysed terms to sorted postings, and BM25 plus business signals ranks the matches. Keep the database as the source of truth and stream changes into the index with an outbox or CDC, using versions so retries and reordering are harmless. Rebuild behind an alias, serve typeahead from a precomputed prefix structure, shard with scatter-gather and deadlines, and tune relevance against measured queries.',
        'Search indexes are one kind of index; the B-trees underneath your database are the subject of **Indexes**.',
      ],
      metrics: { p95: 60, dbcpu: 33, lag: '0.8 s', zero: 3 },
      scene: {
        entities: ents([...synced, 'cdn', 'ta'], { search: { tags: [{ text: 'alias: products', icon: 'flag' }] } }),
        links: links([...syncedLinks, 'uc', 'ct']),
        flows: [...syncedFlows, { route: ['uc'], rate: 2, back: true }],
      },
    },
  ],
  lessons: ['b3-nosql-search', 'b4-dtx-outbox-cdc', 'b8-design-search-autocomplete', 'b3-idx-index-design', 'b3-db-replication-sharding', 'l4-fan-out-fan-in'],
  goTakeaway:
    'In Go a search feature is mostly plumbing around an engine: a `catalog-api` that sends analysed queries to the index with a `context` deadline, an indexer that reads an outbox table or CDC stream, upserts documents idempotently with a version check and commits its position only after success, and a coordinator that fans a query out to shards in goroutines and merges top results with `slices.SortFunc`. A toy inverted index (a `map[string][]int` plus a sorted-list intersection) is a great way to understand what the engine does for you.',
  modelNote: 'A conceptual model: document counts, latencies, lag and percentages are illustrative orders of magnitude, and real engines add compression, skip lists, caching and segment merging that the scene leaves out.',
  thinking: {
    model: 'A search index is a derived, rebuildable view of your data, organised by term instead of by row. The database stays the source of truth; the hard parts are relevance and keeping the view in sync.',
    questions: [
      'What do users type, and what counts as a good first result for them?',
      'How many documents, how many queries per second, and how fresh must results be?',
      'Where does the truth live, and how does every change reliably reach the index?',
      'What happens when the index is stale, missing a shard or being rebuilt?',
      'How will we measure whether a ranking change made search better overall?',
    ],
    approach: [
      'Estimate corpus size, query rate and freshness needs; try database full-text search before adding a new system.',
      'Define the analyzer and fields, and use the same analysis at index and query time.',
      'Feed the index from one change stream (outbox or CDC) with versioned, idempotent upserts.',
      'Make rebuilds routine: new index, backfill, replay, verify, switch the alias.',
      'Shard when one node cannot hold the index or keep up, with per-shard deadlines and partial results.',
      'Tune ranking against a golden query set and online experiments, never by single anecdotes.',
    ],
    rulesOfThumb: [
      'A leading wildcard cannot use a B-tree; if you need substring or word search, you need a different index.',
      'Never dual-write the database and the index from request code; stream changes instead.',
      'Expect seconds of lag and design screens that need fresh data to read the database.',
      'Fan-out latency is set by the slowest shard, so keep shard count only as high as you need.',
    ],
    misconceptions: [
      { myth: 'A search engine is just a faster LIKE.', reality: 'It changes the question: terms are analysed, matched through postings lists and ranked, so "boots" finds "boot" and results come back ordered by relevance.' },
      { myth: 'The search index can be the source of truth for listings.', reality: 'It is eventually consistent and often rebuilt; keep the truth in the database and treat the index as disposable.' },
    ],
    models: ['read-write-ratio', 'where-is-the-state', 'tails-not-averages'],
  },
}
