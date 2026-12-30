import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-nosql-search',
  moduleId: 'b3-m7-nosql',
  title: 'Search engines and inverted indexes',
  minutes: 30,
  objectives: [
    'Explain why a B-tree cannot serve "documents containing these words" and how an inverted index does',
    'Describe analysis (tokenizing, lowercasing, stop words, stemming) and why index-time and query-time analysis must match',
    'Compute and interpret BM25 relevance scores: term frequency, inverse document frequency and length normalization',
    'Explain segments, refresh and near-real-time search in Lucene-based engines, and keep a search index in sync with the source of truth',
    'Implement postings intersection and BM25 scoring in Go',
  ],
  skills: ['databases', 'data-structures', 'system-design'],
  glossary: ['sd-inverted-index', 'sd-eventual-consistency', 'sd-cdc', 'sd-outbox', 'sd-dual-write', 'sd-polyglot-persistence', 'sd-lsm-tree', 'sd-sharding', 'sd-b-tree'],
  intro: md(
    "A user types `garbage collector pauses` into a search box. In SQL the honest answer is `WHERE body LIKE '%garbage%' AND body LIKE '%collector%' ...`: a leading wildcard defeats every B-tree, so the database reads every row and scans every string. Then it returns matches in no useful order: it has no idea which article is *most* about garbage collector pauses.",
    "A **search engine** solves both problems. At write time it **analyzes** each document into terms and builds an **inverted index**: for each term, the sorted list of documents that contain it (a **postings list**), with counts and positions. A query becomes a few postings lookups and a merge. Then it **ranks** the matches with a relevance function, today usually **BM25**, that rewards rare terms, repeated terms and short focused documents.",
    "Search engines (Elasticsearch, OpenSearch and Solr, all built on Apache Lucene) are almost never the source of truth. They hold a derived, eventually consistent copy of data that lives in a database, so the second half of the topic is plumbing: keeping the index in sync without losing updates.",
  ),
  analogy: md(
    "The index at the back of a textbook is an inverted index. Instead of reading every page looking for \"mutex\", you look up \"mutex\" alphabetically and get page numbers: 112, 140, 141, 302. For \"mutex AND deadlock\" you compare two page lists and keep the pages in both. The book's index also made choices you rarely notice: it lists \"mutexes\" under \"mutex\" (stemming), it does not index \"the\" (stop words), and a page that is *all about* mutexes is often printed in bold (ranking).",
    "And the index is printed once per edition: corrections to the text appear in the index only in the next printing. That is a search engine's refresh delay, writ large.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'index-btree' } },
    caption: md(
      "This **simulation** shows a B-tree: sorted keys, each pointing to a row. A B-tree finds rows whose *whole* key equals or ranges over a value, which is why `LIKE 'garb%'` can use one and `LIKE '%collector%'` cannot. An inverted index flips the direction: its keys are the *words inside* the text, and each key points to many documents. Lucene keeps its term dictionary sorted too, so prefix and range queries over terms are cheap, but the per-term payload is a postings list rather than a single row pointer.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'eventual-consistency' } },
      caption: md(
        "A search index fed from a database behaves like an asynchronous follower in this **simulation**: writes reach it after a delay, a read right after a write can miss it, and once writes pause it converges. Swap \"follower\" for \"search index\" and \"replication lag\" for \"indexing pipeline plus refresh interval\".",
      ),
    },
  ],
  internals: md(
    "### Analysis",
    "An **analyzer** turns text into terms: a tokenizer splits it (on whitespace and punctuation, or with language rules), then filters lowercase, remove stop words, fold accents, **stem** (`collectors`, `collecting` to `collect`) or add synonyms. The same analysis must run on documents at index time and on the query at search time; if the index stemmed `pauses` to `paus` but the query did not, nothing matches. Choosing analyzers is most of what \"search quality\" means in practice.",
    "### The inverted index",
    "- A **term dictionary** (sorted, so prefix and range queries over terms work) maps each term to its **postings**: document ids in ascending order, with term frequency and often positions (for phrase queries like `\"garbage collector\"`) and offsets (for highlighting).\n- `a AND b` intersects two sorted postings lists in one merge pass, `a OR b` unions them. Engines speed this up with skip lists inside postings and by starting from the rarest term.\n- Per-document **norms** (a compact encoding of field length) and per-term **document frequency** feed scoring. Lucene also keeps column-oriented **doc values** for sorting and aggregations, because an inverted index is the wrong shape for \"sort by price\".",
    "### Relevance: BM25",
    "For each query term in a document, BM25 multiplies an **inverse document frequency** by a **saturating, length-normalized term frequency**:",
    fence(`idf(t)    = ln(1 + (N - df + 0.5) / (df + 0.5))
score(t,d) = idf(t) * tf * (k1 + 1) / (tf + k1 * (1 - b + b * dl / avgdl))

N: documents, df: documents containing t, tf: occurrences of t in d,
dl: length of d, avgdl: average length; defaults k1 = 1.2, b = 0.75`, 'text'),
    "- Rare terms matter more: `go` in every document has an idf near zero, `gogc` in one has a large idf.\n- Repeating a term helps with diminishing returns: the score can never exceed `idf * (k1 + 1)`, which blunts keyword stuffing.\n- Long documents are penalized (`b` controls how much), so a short article about GC beats a long survey that mentions it once.\n- A document's score is the sum over query terms. BM25 is the default similarity in Elasticsearch (with `k1 = 1.2`, `b = 0.75`), OpenSearch and Solr. Lucene itself (since 8.0) drops the constant `(k1 + 1)` factor from the numerator, which changes the scale of scores but not their order. Real systems then add field boosts (title over body), freshness, popularity, or a learned re-ranker.",
    "### Segments and near-real-time search (Lucene)",
    "- Lucene writes new documents into an in-memory buffer, then into **immutable segments**, each a small inverted index. A search runs over all segments and merges results. Background **merges** combine small segments into larger ones, like compaction in an LSM tree.\n- Because segments are immutable, a delete only marks the document deleted, and an **update is a delete plus a re-add**; the space is reclaimed when segments merge.\n- Writing and opening a new segment is a **refresh**; it makes buffered documents searchable without an expensive full commit to disk. Elasticsearch refreshes every second by default, but only on indices that received a search in the last 30 seconds. So a document is searchable about a second after indexing: **near-real-time**, not immediate. Elasticsearch keeps a transaction log so acknowledged writes survive a crash before the next commit.\n- An index is split into **shards** (each a Lucene index) and replicated. A query goes to every shard, each returns its top hits, and a coordinating node merges them. By default each shard scores with its own term statistics, which can skew scores slightly on small or unevenly distributed indices.",
    "### Full-text search inside PostgreSQL",
    "PostgreSQL has built-in full-text search: `to_tsvector('english', body)` analyzes text into lexemes (with stemming and stop words per language configuration), `websearch_to_tsquery('english', 'garbage collector -java')` parses a query, `@@` matches, and a **GIN index** on the `tsvector` is an inverted index. `ts_rank` and `ts_rank_cd` rank results, but they are not BM25 and use no corpus-wide statistics. For many applications (search over your own records, a few million rows, transactional freshness) this is enough, and the index is updated in the same transaction as the row.",
    "### Simplifications in the Go example",
    "The example has one segment-less index, a three-step analyzer without stemming, postings without positions, and exact document lengths (Lucene stores lossy norms). It computes the AND by counting matched terms per document rather than by merging postings; the first exercise implements the merge.",
  ),
  deepDive: md(
    "### Keeping the index in sync",
    "The search index is a derived view. The ways to feed it, from worst to best:",
    "1. **Dual write** from the request handler: write PostgreSQL, then call the search API. If the second call fails or the process dies between them, the index silently diverges, and concurrent updates can arrive out of order.\n2. **Transactional outbox:** in the same database transaction as the change, insert an event row; a relay publishes outbox rows to a queue; an indexer consumes them and updates the index. Nothing is lost, events can be retried, but the indexer must be idempotent and handle reordering.\n3. **Change data capture (CDC):** read the database's log (PostgreSQL logical decoding) and turn row changes into index updates. No application changes, ordered per row, but the events are row-shaped and need enrichment into search documents.",
    "In all three, make updates **idempotent and ordered per document**: index by the database primary key as document id, and carry a version (an `updated_at`, a row version or the log position) so a late, older event cannot overwrite a newer one (Elasticsearch supports external versioning for exactly this). Keep a **full reindex** path: build a new index from the database, then switch an alias to it. You will need it for analyzer changes, mapping changes and recovery.",
    "### Read your own write in search",
    "After a user edits a title, the search results page may still show the old one for a second or more. Options: show the edited record from the database on the next page load and accept stale search lists; use `refresh=wait_for` on that specific write (Elasticsearch waits for the next refresh before acknowledging; do not force refresh on every write, it creates tiny segments); or hydrate search hits by id from the database so the displayed data is fresh even if ranking is not.",
    "### When the search engine is not the answer",
    "Exact lookups by id, email or SKU, filters on structured columns, and anything transactional belong in the database. Search engines are for text relevance, faceting over large result sets, fuzzy matching and log exploration. Running them as a primary store risks data loss and brings eventual consistency where you did not want it.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Search as a derived index fed by an outbox',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Browser', x: 80, y: 280 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 220, y: 280, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Articles API (Go)', x: 400, y: 280, replicas: 3 },
            { id: 'pg', kind: 'postgres', label: 'Postgres: articles + outbox', x: 640, y: 140, replicas: 2, config: { truth: 'articles table', outbox: 'article_events' } },
            { id: 'relay', kind: 'worker', label: 'Outbox relay', x: 860, y: 140, replicas: 2, config: { schedule: 'poll every 200 ms' } },
            { id: 'kafka', kind: 'kafka', label: 'article-changed', x: 860, y: 320, replicas: 3 },
            { id: 'indexer', kind: 'worker', label: 'Search indexer', x: 860, y: 500, replicas: 2, config: { idempotent: 'doc id = article id, external version' } },
            { id: 'search', kind: 'search', label: 'Search cluster (3 shards x 2)', x: 600, y: 470, replicas: 3, config: { refresh: '1s', analyzer: 'english' } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 400, y: 500 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'pg', protocol: 'sql', label: 'UPDATE article + INSERT outbox (one tx)' },
            { id: 'e4', from: 'relay', to: 'pg', protocol: 'sql', label: 'poll outbox' },
            { id: 'e5', from: 'relay', to: 'kafka', protocol: 'kafka', async: true },
            { id: 'e6', from: 'kafka', to: 'indexer', protocol: 'kafka', async: true },
            { id: 'e7', from: 'indexer', to: 'search', protocol: 'https', label: 'index doc (versioned)' },
            { id: 'e8', from: 'api', to: 'search', protocol: 'https', label: 'query' },
            { id: 'e9', from: 'indexer', to: 'mon', protocol: 'otlp', async: true, label: 'indexing lag' },
          ],
          flows: [
            {
              id: 'f1', name: 'Edit an article',
              steps: [
                { edge: 'e1' },
                { edge: 'e2' },
                { edge: 'e3', note: 'The row and an outbox event commit atomically: either both exist or neither.' },
                { edge: 'e3', reverse: true },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true, note: 'The user sees success now; search catches up shortly.' },
              ],
            },
            {
              id: 'f2', name: 'Change reaches the index',
              steps: [
                { edge: 'e4', note: 'The relay reads unpublished outbox rows.' },
                { edge: 'e4', reverse: true },
                { edge: 'e5', note: 'Publishes them, keyed by article id so one article\'s events stay ordered.' },
                { edge: 'e6' },
                { edge: 'e7', note: 'Upsert with the row version as external version: an older event cannot overwrite a newer document. Searchable after the next refresh.' },
              ],
            },
            {
              id: 'f3', name: 'Search',
              steps: [
                { edge: 'e1', note: 'GET /search?q=garbage+collector+pauses' },
                { edge: 'e2' },
                { edge: 'e8', note: 'Every shard scores its matches with BM25 and returns its top hits; the coordinator merges them.' },
                { edge: 'e8', reverse: true, note: 'Top 20 ids, scores and highlights.' },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "PostgreSQL is the source of truth; the search cluster is a projection of it. The outbox makes the change and the event atomic, the queue keeps events ordered per article, and versioned upserts make the indexer idempotent. Monitoring the indexing lag (time from commit to searchable) is the search equivalent of watching replication lag.",
    ),
  },
  tradeoffs: md(
    "- **PostgreSQL full-text vs a search engine.** In-database search is transactional, needs no pipeline and is good enough for many products; a search engine gives better relevance tools (BM25, analyzers per language, synonyms, fuzzy matching, facets, highlighting) and scales search load separately, at the cost of another cluster and eventual consistency.\n- **Freshness vs indexing throughput.** Shorter refresh intervals make documents searchable sooner but create more small segments and more merge work; bulk loads often disable refresh entirely and refresh once at the end.\n- **Recall vs precision.** Aggressive stemming, synonyms and fuzziness find more (higher recall) and also more junk (lower precision). Tune against real queries with judged results, not by feel.\n- **Index size vs features.** Positions enable phrase queries and highlighting; doc values enable sorting and aggregations; each adds disk and memory. Disable what a field does not need.\n- **Sync strategy.** Dual writes are simplest and lose data; outbox and CDC are reliable and add moving parts. Pick by how much divergence you can tolerate, and always keep a full-reindex path.\n- **Shard count.** More shards spread indexing and storage but every query fans out to all of them; too many small shards waste memory and slow queries.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
	"slices"
	"strings"
	"unicode"
)

var stop = map[string]bool{"the": true, "a": true, "and": true, "of": true, "in": true, "to": true}

// analyze is a tiny analyzer: split on non-letters/digits, lowercase, drop stop words.
// The same analyzer must run at index time and at query time.
func analyze(text string) []string {
	var out []string
	for _, w := range strings.FieldsFunc(text, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) }) {
		w = strings.ToLower(w)
		if !stop[w] {
			out = append(out, w)
		}
	}
	return out
}

// Posting records that a term occurs tf times in document Doc.
type Posting struct{ Doc, TF int }

type Index struct {
	postings map[string][]Posting // term -> postings sorted by doc id
	docLen   map[int]int
	totalLen int
	buffer   map[int]string // indexed but not yet refreshed: invisible to search
}

func NewIndex() *Index {
	return &Index{postings: map[string][]Posting{}, docLen: map[int]int{}, buffer: map[int]string{}}
}

func (ix *Index) Add(id int, text string) { ix.buffer[id] = text }

// Refresh makes buffered documents searchable (like a Lucene/Elasticsearch refresh).
func (ix *Index) Refresh() {
	ids := make([]int, 0, len(ix.buffer))
	for id := range ix.buffer {
		ids = append(ids, id)
	}
	slices.Sort(ids) // doc ids ascend, so postings stay sorted
	for _, id := range ids {
		terms := analyze(ix.buffer[id])
		tf := map[string]int{}
		for _, t := range terms {
			tf[t]++
		}
		for t, n := range tf {
			ix.postings[t] = append(ix.postings[t], Posting{id, n})
		}
		ix.docLen[id] = len(terms)
		ix.totalLen += len(terms)
	}
	clear(ix.buffer)
}

// bm25 scores one term in one document (Lucene's defaults: k1=1.2, b=0.75).
func (ix *Index) bm25(tf, df, dl int) float64 {
	n := float64(len(ix.docLen))
	avgdl := float64(ix.totalLen) / n
	idf := math.Log(1 + (n-float64(df)+0.5)/(float64(df)+0.5))
	k1, b := 1.2, 0.75
	return idf * float64(tf) * (k1 + 1) / (float64(tf) + k1*(1-b+b*float64(dl)/avgdl))
}

type Hit struct {
	Doc   int
	Score float64
}

// Search returns documents containing ALL query terms, best score first.
func (ix *Index) Search(q string) []Hit {
	terms := analyze(q)
	if len(terms) == 0 {
		return nil
	}
	scores := map[int]float64{}
	matched := map[int]int{}
	for _, t := range terms {
		ps := ix.postings[t]
		for _, p := range ps {
			scores[p.Doc] += ix.bm25(p.TF, len(ps), ix.docLen[p.Doc])
			matched[p.Doc]++
		}
	}
	var hits []Hit
	for doc, s := range scores {
		if matched[doc] == len(terms) { // AND semantics
			hits = append(hits, Hit{doc, s})
		}
	}
	slices.SortFunc(hits, func(a, b Hit) int {
		if a.Score != b.Score {
			if a.Score > b.Score {
				return -1
			}
			return 1
		}
		return a.Doc - b.Doc
	})
	return hits
}

func main() {
	ix := NewIndex()
	ix.Add(1, "Go garbage collector: a concurrent mark and sweep collector")
	ix.Add(2, "Tuning the garbage collector in Go with GOGC")
	ix.Add(3, "Concurrency in Go: goroutines and channels")
	ix.Add(4, "Garbage collection in Java, Go and Rust compared in depth across many workloads")
	ix.Refresh()

	fmt.Println("analyze:", analyze("The Go GC, in depth!"))
	fmt.Println("postings[garbage]:", ix.postings["garbage"])
	for _, q := range []string{"go garbage collector", "go garbage"} {
		for _, h := range ix.Search(q) {
			fmt.Printf("%-21q doc %d score %.3f\\n", q, h.Doc, h.Score)
		}
	}

	ix.Add(5, "Garbage collector pauses in Go 1.26")
	fmt.Println("before refresh:", len(ix.Search("pauses")), "hits")
	ix.Refresh()
	fmt.Println("after refresh: ", len(ix.Search("pauses")), "hits")
}`,
    expectedOutput: `analyze: [go gc depth]
postings[garbage]: [{1 1} {2 1} {4 1}]
"go garbage collector" doc 1 score 1.398
"go garbage collector" doc 2 score 1.210
"go garbage"          doc 2 score 0.484
"go garbage"          doc 1 score 0.455
"go garbage"          doc 4 score 0.386
before refresh: 0 hits
after refresh:  1 hits`,
  },
  walkthrough: [
    { lines: [11, 24], text: "The analyzer splits on anything that is not a letter or digit, lowercases, and drops stop words. Index time and query time both call it, which is the one rule you must never break." },
    { lines: [26, 38], text: "The index maps each term to postings (doc id and term frequency) and records each document's length. Newly added documents wait in `buffer`, invisible to search." },
    { lines: [40, 62], text: "`Refresh` analyzes buffered documents in id order and appends to postings, so lists stay sorted. This mirrors a Lucene refresh: indexing work happens, then a batch of documents becomes searchable at once." },
    { lines: [64, 71], text: "BM25 with Lucene's defaults. `idf` falls toward zero for terms in most documents; the tf part saturates and is normalized by document length relative to the average." },
    { lines: [73, 109], text: "`Search` sums per-term scores per document, keeps only documents that matched every term (AND), and sorts by score, breaking ties by id so output is deterministic." },
    { lines: [111, 117], text: "Four documents are indexed and refreshed. Note doc 4 says `collection`, not `collector`: without stemming those are different terms." },
    { lines: [119, 125], text: "`go` appears in every document, so it contributes almost nothing; `collector` is rarer and appears twice in doc 1, which therefore wins. For `go garbage`, short doc 2 edges out doc 1, and long doc 4 comes last despite matching." },
    { lines: [127, 130], text: "Doc 5 is added but not refreshed: a search misses it. After `Refresh` it appears. This is near-real-time search, and why a test that indexes and immediately searches is flaky." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'eventual-consistency' } },
    instructions: md(
      "Treat the followers in this simulation as your search index fed asynchronously from the database (the leader).",
      "1. Keep the read policy on \"any replica\" and play. Find a stale read in the history. **Expect:** a client writes, then reads an older version: the search page still shows the old title.\n2. Raise the replication lag. **Expect:** more stale reads; in search terms, a slow indexer or a long refresh interval.\n3. Pause the client workload. **Expect:** the followers converge. A healthy pipeline always catches up; a broken one (a failed dual write) never does, which this simulation cannot show: that is why the outbox matters.\n4. Switch to \"read from leader\". **Expect:** no read-your-writes violations. In search: hydrate hits by id from the database, or use `refresh=wait_for` for the few writes where the user must see their own change in results.",
      "Takeaway: measure indexing lag end to end (commit time to searchable) and decide per screen whether search results may be stale.",
    ),
  },
  production: md(
    "- **Monitor indexing lag**, outbox backlog and consumer lag, and alert when they grow. Periodically compare counts (or checksums per id range) between the database and the index to detect drift.\n- **Reindex via aliases.** Queries use an alias; build a new index with the new mapping or analyzer, backfill it from the database while the pipeline also writes to it, then atomically move the alias. Never change an analyzer in place: existing terms would not match the new query analysis.\n- **Bulk indexing:** use the bulk API, raise or disable refresh during large backfills, and restore it afterwards.\n- **Relevance is a product feature:** keep a set of real queries with expected top results and re-run it on every analyzer or scoring change.\n- **Capacity:** shard size, number of shards and replicas, and heap or memory for the term dictionary and doc values. Too many tiny shards is a common and costly mistake.\n- **Security:** search clusters often index sensitive text. Apply authentication, per-tenant filtering in every query (or per-tenant indices), and do not expose the cluster to browsers directly.\n- **From Go:** call the engine through its official client with a context timeout; treat search as a degradable dependency (fall back to a simpler database query or an error state, not a hung page).",
  ),
  mistakes: [
    {
      title: 'Using LIKE with a leading wildcard as "search"',
      wrong: `SELECT id, title FROM articles
WHERE body ILIKE '%' || $1 || '%'
ORDER BY created_at DESC LIMIT 20;`,
      right: `-- PostgreSQL full-text search with a GIN index
ALTER TABLE articles ADD COLUMN tsv tsvector
  GENERATED ALWAYS AS (to_tsvector('english', title || ' ' || body)) STORED;
CREATE INDEX articles_tsv ON articles USING GIN (tsv);

SELECT id, title FROM articles
WHERE tsv @@ websearch_to_tsquery('english', $1)
ORDER BY ts_rank(tsv, websearch_to_tsquery('english', $1)) DESC LIMIT 20;`,
      explanation: "A B-tree cannot help a pattern that starts with `%`, so every query scans the table, and the results are ordered by date, not relevance; `collectors` does not match `collector`. Full-text search analyzes both sides, uses an inverted (GIN) index and ranks matches. (A trigram index from `pg_trgm` can also speed up `ILIKE '%...%'`, for substring rather than word search.)",
    },
    {
      title: 'Different analysis at index time and query time',
      explanation: "Indexing with an English stemming analyzer and querying a field with a plain keyword analyzer (or lowercasing documents but not queries) makes perfectly good documents unfindable: the index contains `paus`, the query asks for `Pauses`. In Elasticsearch and OpenSearch, check both with the `_analyze` API; in PostgreSQL, build the `tsvector` and `tsquery` with the same text search configuration.",
    },
    {
      title: 'Dual writes from the request handler',
      wrong: `if _, err := db.ExecContext(ctx, updateSQL, a.Title, a.Body, a.ID); err != nil {
	return err
}
return search.Index(ctx, a) // fails or the process dies: index silently stale`,
      explanation: "There is no transaction spanning PostgreSQL and the search cluster. If indexing fails after the commit, the document stays stale until someone notices; if two updates race, the older one can land last. Write an outbox row in the same transaction (or use CDC), index asynchronously with retries, and version documents so older events cannot win.",
    },
    {
      title: 'Expecting a document to be searchable immediately after indexing',
      explanation: "Integration tests that index a document and search for it on the next line pass locally (small, idle index) and fail in CI. Indexing returns before the next refresh makes the document visible. In tests, refresh explicitly or index with `refresh=wait_for`; in production, design screens to tolerate the delay instead of forcing a refresh per write.",
    },
  ],
  bestPractices: [
    "Keep the database as the source of truth and treat the search index as a rebuildable projection.",
    "Feed the index through an outbox or CDC, with idempotent, versioned upserts keyed by the database id.",
    "Use the same analyzer for indexing and querying, and test analyzers with real text in each language you support.",
    "Reindex behind an alias so mapping and analyzer changes are zero-downtime and reversible.",
    "Start with PostgreSQL full-text search when relevance needs are modest; add a search engine when you need its relevance tools or separate scaling.",
    "Monitor indexing lag and drift between the database and the index.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Why can a B-tree index on `body` not speed up `WHERE body LIKE '%collector%'`?",
      options: [
        "B-trees only work on integers",
        "The B-tree is sorted by the whole string from its first character; a pattern with a leading wildcard gives no starting point in that order",
        "LIKE queries are always executed by the search engine",
        "Because the column is too long to be indexed at all",
      ],
      answer: 1,
      explanation: "A B-tree can serve `LIKE 'coll%'` (a prefix is a range in sorted order, given a suitable collation or operator class), but `%collector%` could match anywhere in the string. An inverted index sidesteps the problem by indexing the words inside the text.",
    },
    {
      kind: 'predict',
      prompt: "A naive tokenizer splits on anything that is not a letter. What does it print?",
      code: `package main

import (
	"fmt"
	"strings"
	"unicode"
)

func main() {
	text := "Don't PANIC: Go's GC is low-latency."
	words := strings.FieldsFunc(strings.ToLower(text), func(r rune) bool {
		return !unicode.IsLetter(r)
	})
	fmt.Println(len(words), words)
}`,
      answer: `9 [don t panic go s gc is low latency]`,
      explanation: "Apostrophes and hyphens are separators here, so `don't` becomes `don` and `t`, and `low-latency` becomes two terms. Real analyzers handle such cases deliberately (keep or drop possessives, split or keep hyphenated words), and whatever they do must be the same at index and query time.",
    },
    {
      kind: 'mcq',
      prompt: "In BM25, the query is `go gogc`. `go` appears in 9,900 of 10,000 documents; `gogc` in 12. Which statement is right?",
      options: [
        "Both terms contribute equally because each appears in the query once",
        "`go` dominates the score because it appears in more documents",
        "`gogc` dominates: its inverse document frequency is high, while `go`'s is close to zero",
        "BM25 ignores document frequency; only term frequency matters",
      ],
      answer: 2,
      explanation: "idf = ln(1 + (N - df + 0.5) / (df + 0.5)). For `go` that is ln(1 + 100.5/9900.5), about 0.01; for `gogc` it is ln(1 + 9988.5/12.5), about 6.7. Rare terms carry the meaning of a query.",
    },
    {
      kind: 'mcq',
      prompt: "A user renames an article and immediately searches for the new title; the article is missing from results for about a second. What is the most likely cause in an Elasticsearch-backed design?",
      options: [
        "The write was lost and must be retried",
        "BM25 needs time to compute scores",
        "Near-real-time search: new and updated documents become searchable at the next refresh (every second by default), plus any delay in the indexing pipeline",
        "The database transaction has not committed",
      ],
      answer: 2,
      explanation: "Lucene makes documents searchable when a refresh opens a new segment. Add the outbox, queue and indexer delay and the result is a short, expected staleness window, not data loss. Measure it, and design the page for it.",
    },
  ],
  exercises: [
    {
      id: 'b3-search-intersect',
      title: 'AND query: intersect postings lists',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "A query `garbage AND collector` intersects two postings lists: sorted, duplicate-free document ids. Implement `Intersect(a, b)` returning the ids in both lists, ascending.",
        "It must run in time proportional to `len(a) + len(b)`: one pass with two cursors, as search engines do. The tests include two 200,000-entry lists; a nested loop will be far too slow.",
      ),
      starter: `package main

import "fmt"

// Intersect returns the doc ids present in both sorted, duplicate-free
// postings lists a and b, in ascending order. It must run in O(len(a)+len(b)):
// walk both lists once with two cursors, the way a search engine evaluates
// "term1 AND term2".
func Intersect(a, b []int) []int {
	// TODO: two cursors i and j; advance the one pointing at the smaller id,
	// and emit the id when both point at the same one.
	return nil
}

func main() {
	garbage := []int{1, 2, 4, 9, 12}
	collector := []int{1, 2, 5, 9, 13}
	fmt.Println(Intersect(garbage, collector))
}`,
      solution: `package main

import "fmt"

// Intersect returns the doc ids present in both sorted, duplicate-free
// postings lists a and b, in ascending order. It must run in O(len(a)+len(b)):
// walk both lists once with two cursors, the way a search engine evaluates
// "term1 AND term2".
func Intersect(a, b []int) []int {
	var out []int
	i, j := 0, 0
	for i < len(a) && j < len(b) {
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
}

func main() {
	garbage := []int{1, 2, 4, 9, 12}
	collector := []int{1, 2, 5, 9, 13}
	fmt.Println(Intersect(garbage, collector))
}`,
      hints: [
        "Keep two cursors i and j starting at 0, and loop while both are in range.",
        "If a[i] == b[j], append it and advance both; otherwise advance the cursor pointing at the smaller id.",
        "Return nil (not an empty slice) when nothing matches: slices.Equal treats them the same, so either is fine for the tests.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
	"time"
)

func TestIntersect(t *testing.T) {
	cases := []struct{ a, b, want []int }{
		{[]int{1, 2, 4, 9, 12}, []int{1, 2, 5, 9, 13}, []int{1, 2, 9}},
		{[]int{1, 3, 5}, []int{2, 4, 6}, nil},
		{nil, []int{1, 2}, nil},
		{[]int{7}, []int{7}, []int{7}},
		{[]int{1, 2, 3, 100}, []int{100}, []int{100}},
		{[]int{5, 6, 7}, []int{1, 2, 3, 4, 5, 6, 7, 8}, []int{5, 6, 7}},
	}
	for _, c := range cases {
		if got := Intersect(c.a, c.b); !slices.Equal(got, c.want) {
			t.Errorf("Intersect(%v, %v) = %v, want %v", c.a, c.b, got, c.want)
		}
	}
}

func TestIntersectLinear(t *testing.T) {
	// Two 200,000-entry lists: a quadratic nested loop would take minutes.
	a := make([]int, 200_000)
	b := make([]int, 200_000)
	for i := range a {
		a[i] = 2 * i // even ids
		b[i] = 3 * i // multiples of three
	}
	start := time.Now()
	got := Intersect(a, b)
	if len(got) != 66_667 || got[1] != 6 || got[len(got)-1] != 399_996 {
		t.Fatalf("got %d ids (first %v...), want the 66667 multiples of 6 below 400000", len(got), got[:min(3, len(got))])
	}
	if d := time.Since(start); d > 2*time.Second {
		t.Errorf("took %v; walk both lists once instead of nesting loops", d)
	}
}` },
      expectedOutputDescription: "`TestIntersect` and `TestIntersectLinear` pass.",
    },
    {
      id: 'b3-search-bm25',
      title: 'Score a term with BM25',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `BM25(tf, df, n, dl, avgdl)` for one term in one document, with Lucene's default parameters `k1 = 1.2` and `b = 0.75`:",
        fence(`idf   = ln(1 + (n - df + 0.5) / (df + 0.5))
score = idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b*dl/avgdl))`, 'text'),
        "The tests check exact values (to 1e-9) and the shape of the function: rarer terms score higher, extra occurrences help less and less, and long documents are penalized.",
      ),
      starter: `package main

import "fmt"

// BM25 scores one query term in one document, with Lucene's defaults
// k1 = 1.2 and b = 0.75:
//
//	idf   = ln(1 + (n - df + 0.5) / (df + 0.5))
//	score = idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b*dl/avgdl))
//
// tf: occurrences of the term in the document; df: documents containing the
// term; n: documents in the index; dl: this document's length in terms;
// avgdl: average document length.
func BM25(tf, df, n int, dl, avgdl float64) float64 {
	// TODO: compute idf, then the saturated, length-normalized tf part.
	return 0
}

func main() {
	fmt.Printf("%.4f\\n", BM25(1, 10, 1000, 100, 100))
	fmt.Printf("%.4f\\n", BM25(3, 10, 1000, 100, 100))
	fmt.Printf("%.4f\\n", BM25(1, 900, 1000, 100, 100))
}`,
      solution: `package main

import (
	"fmt"
	"math"
)

// BM25 scores one query term in one document, with Lucene's defaults
// k1 = 1.2 and b = 0.75:
//
//	idf   = ln(1 + (n - df + 0.5) / (df + 0.5))
//	score = idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b*dl/avgdl))
//
// tf: occurrences of the term in the document; df: documents containing the
// term; n: documents in the index; dl: this document's length in terms;
// avgdl: average document length.
func BM25(tf, df, n int, dl, avgdl float64) float64 {
	const k1, b = 1.2, 0.75
	idf := math.Log(1 + (float64(n)-float64(df)+0.5)/(float64(df)+0.5))
	t := float64(tf)
	return idf * t * (k1 + 1) / (t + k1*(1-b+b*dl/avgdl))
}

func main() {
	fmt.Printf("%.4f\\n", BM25(1, 10, 1000, 100, 100))
	fmt.Printf("%.4f\\n", BM25(3, 10, 1000, 100, 100))
	fmt.Printf("%.4f\\n", BM25(1, 900, 1000, 100, 100))
}`,
      hints: [
        "Import \"math\" and use math.Log for the natural logarithm.",
        "Convert ints to float64 before dividing: (float64(n) - float64(df) + 0.5) / (float64(df) + 0.5).",
        "Compute the length-normalization factor k1*(1-b+b*dl/avgdl) first, then tf*(k1+1)/(tf+factor), and multiply by idf.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"math"
	"testing"
)

func TestBM25Values(t *testing.T) {
	cases := []struct {
		tf, df, n int
		dl, avgdl float64
		want      float64
		why       string
	}{
		{1, 10, 1000, 100, 100, 4.557379522151743, "rare term, average-length doc"},
		{3, 10, 1000, 100, 100, 7.16159639195274, "three occurrences score more, but not 3x"},
		{1, 900, 1000, 100, 100, 0.10580461469920972, "a term in 90% of docs is worth little"},
		{1, 10, 1000, 400, 100, 2.0461703977007826, "a long doc is penalized"},
		{1, 10, 1000, 25, 100, 6.574580294251696, "a short doc is boosted"},
		{2, 1, 4, 7, 6.5, 1.6204057507633776, "tiny index"},
	}
	for _, c := range cases {
		got := BM25(c.tf, c.df, c.n, c.dl, c.avgdl)
		if math.Abs(got-c.want) > 1e-9 {
			t.Errorf("BM25(tf=%d, df=%d, n=%d, dl=%v, avgdl=%v) = %v, want %v (%s)", c.tf, c.df, c.n, c.dl, c.avgdl, got, c.want, c.why)
		}
	}
}

func TestBM25Saturates(t *testing.T) {
	// With k1 = 1.2, tf can never push the score past idf * (k1 + 1).
	one := BM25(1, 10, 1000, 100, 100)
	many := BM25(50, 10, 1000, 100, 100)
	if many <= one || many > one*2.2 {
		t.Errorf("tf=50 scored %v vs tf=1 %v; BM25 should grow with tf but saturate below 2.2x", many, one)
	}
}` },
      expectedOutputDescription: "`TestBM25Values` and `TestBM25Saturates` pass.",
    },
  ],
  realWorld: md(
    "- **Apache Lucene** is the library under Elasticsearch, OpenSearch and Solr. Elasticsearch's documentation describes per-segment search, refresh making new segments searchable without a full commit, and the default one-second refresh on indices that received a search in the last 30 seconds ([near-real-time search](https://www.elastic.co/docs/manage-data/data-store/near-real-time-search)).\n- Elasticsearch documents **BM25 as its default similarity** with `k1 = 1.2` and `b = 0.75` ([similarity settings](https://www.elastic.co/docs/reference/elasticsearch/index-settings/similarity)).\n- **PostgreSQL** documents full-text search with `tsvector`, `tsquery`, text search configurations and GIN indexes ([chapter 12](https://www.postgresql.org/docs/current/textsearch.html)); many applications run their product search there before adopting a separate engine.\n- A widespread pattern in e-commerce and content sites is exactly this lesson's architecture: the catalog in a relational database, changes streamed (outbox or CDC) into a search cluster, search results hydrated from the database or a cache, and periodic full reindexes behind an alias.",
  ),
  goConnection: {
    lessons: ['l2-maps', 'l2-slices-package', 'l3-strings-toolkit', 'l3-table-tests', 'l5-outbox', 'l5-message-queues', 'l5-background-jobs'],
    note: md(
      "An inverted index in Go is `map[string][]Posting` built with `strings.FieldsFunc`, `strings.ToLower` and `unicode` predicates (`l3-strings-toolkit`); AND queries are a merge of sorted slices. That is enough for search inside a small service or a CLI tool.",
      "In a production service, the Go code you write is mostly the pipeline: the transactional outbox (`l5-outbox`), a consumer that indexes documents idempotently (`l5-message-queues`, `l5-background-jobs`), and a search handler with a context timeout that degrades gracefully when the cluster is slow.",
    ),
  },
  summary: [
    "An inverted index maps each analyzed term to a sorted postings list; AND and OR become merges of sorted lists.",
    "Analysis (tokenizing, lowercasing, stop words, stemming) decides what matches, and must be identical at index and query time.",
    "BM25 ranks by rare terms (idf), saturating term frequency and length normalization; it is the default in Lucene-based engines.",
    "Lucene writes immutable segments; documents become searchable at refresh (near-real-time), updates are delete plus add, merges reclaim space.",
    "A search index is a derived, eventually consistent copy: feed it via outbox or CDC with versioned, idempotent upserts, and keep a full reindex path.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Full text search (chapter 12)', url: 'https://www.postgresql.org/docs/current/textsearch.html', kind: 'official' },
    { title: 'PostgreSQL: GIN and GiST indexes for text search', url: 'https://www.postgresql.org/docs/current/textsearch-indexes.html', kind: 'official' },
    { title: 'PostgreSQL: Controlling text search (parsing, ranking)', url: 'https://www.postgresql.org/docs/current/textsearch-controls.html', kind: 'official' },
    { title: 'Elasticsearch: Near real-time search', url: 'https://www.elastic.co/docs/manage-data/data-store/near-real-time-search', kind: 'official' },
    { title: 'Elasticsearch: Similarity settings (BM25 defaults)', url: 'https://www.elastic.co/docs/reference/elasticsearch/index-settings/similarity', kind: 'official' },
    { title: 'Apache Lucene', url: 'https://lucene.apache.org/core/', kind: 'official' },
    { title: 'OpenSearch documentation', url: 'https://docs.opensearch.org/latest/', kind: 'official' },
  ],
  thinking: {
    model: 'A search index is the index at the back of a book: for each word, a sorted list of pages. Finding documents is merging those lists; ranking is deciding which pages the rarest words point to most. It is a derived copy of your data, never the source of truth.',
    questions: [
      'What counts as a match: exact tokens, stems, prefixes, typos, synonyms?',
      'Is the same analysis applied at index time and at query time?',
      'Which documents should rank first, and does BM25 on these fields express that?',
      'How quickly must a change become searchable, and what tells users when it is not yet?',
      'How does data get into the index, and how do I rebuild it from scratch?',
    ],
    approach: [
      'Decide the analyzer per field (tokenizer, lowercasing, stemming, stop words) from real queries users type.',
      'Test it: run sample text and queries through the analyzer and check the tokens match.',
      'Feed the index from the database through an outbox or CDC with versioned, idempotent upserts.',
      'Keep a full reindex path into a new index plus an alias switch, and test it.',
      'Measure relevance with a small set of real queries and expected top results before tuning boosts.',
    ],
    rulesOfThumb: [
      'For modest needs, PostgreSQL full-text search may be enough before you run a search cluster.',
      '`LIKE \'%word%\'` is not search: it cannot use a normal B-tree index and knows nothing of relevance.',
      'Rare terms carry the most signal; common terms barely move scores.',
      'Never dual-write the database and the index from a request handler; one of them will miss updates.',
    ],
    misconceptions: [
      { myth: 'A document is searchable as soon as the index call returns.', reality: 'In Lucene-based engines it becomes visible after the next refresh, usually about a second later by default.' },
    ],
    models: ['data-outlives-code', 'where-is-the-state', 'predict-then-check'],
  },
}
