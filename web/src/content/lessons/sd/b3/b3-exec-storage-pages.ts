import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-exec-storage-pages',
  moduleId: 'b3-m2-query-execution',
  title: 'Storage: pages, heaps and the buffer pool',
  minutes: 28,
  objectives: [
    'Explain why databases read and write fixed-size pages, and estimate how many pages a table occupies',
    'Describe PostgreSQL\'s heap and slotted-page layout, TIDs, TOAST, and how it differs from InnoDB\'s clustered primary key',
    'Explain what the buffer pool caches, how pages are evicted (LRU, clock-sweep, InnoDB midpoint insertion), and why large scans use a ring buffer',
    'Read buffer hits and reads in EXPLAIN (ANALYZE, BUFFERS) and size shared_buffers sensibly',
    'Implement a slotted page and a pin-aware LRU buffer pool in Go',
  ],
  skills: ['databases', 'performance', 'data-structures'],
  glossary: ['sd-buffer-pool', 'sd-b-tree', 'sd-explain', 'sd-mvcc', 'sd-wal', 'sd-cache-hit-ratio', 'sd-eviction-policy'],
  intro: md(
    "A database does not read rows; it reads **pages**. Every table and index is a file cut into fixed-size blocks (8 kB in PostgreSQL, 16 kB by default in InnoDB), and every read or write moves whole pages between disk and memory. The cost of a query is, to a first approximation, the number of pages it touches and whether those pages were already in memory.",
    "Memory for pages is the **buffer pool** (PostgreSQL calls it shared buffers). A page found there costs on the order of microseconds to use; a page that must come from storage costs one to several orders of magnitude more, depending on whether the operating system has it cached and on the device. Most database tuning, from index design to query shape, ends up being about touching fewer pages and keeping the hot ones in memory.",
  ),
  analogy: md(
    "A library keeps books in a basement stack (disk) and a few dozen on the reading-room desk (the buffer pool). You never fetch one sentence from the basement: you bring up the whole book (a page). If the book you need is already on the desk, you read it immediately; if not, a runner fetches it, and if the desk is full some other book goes back down.",
    "The librarian's rule for which book to send back matters. If someone reads all 500 volumes of an encyclopedia once, a naive \"return the least recently used\" rule would clear the desk of the books everyone actually uses. Good librarians give the encyclopedia reader a small cart of their own. That is the ring buffer.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'data-growth' } },
    caption: md(
      "Grow the table from 10^3 to 10^6 rows and watch **pages read** rather than rows: a sequential scan reads every page, an index lookup reads one page per tree level plus a heap page. This is a **simulation** with toy sizes (10 rows per heap page; real 8 kB pages often hold around a hundred narrow rows). Above 20,000 rows the lab computes page counts analytically. Pages read is not time: whether each page is a buffer hit or a storage read decides the latency.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'net', props: { scenario: 'latency-numbers' } },
      caption: md(
        "The latency ladder behind the buffer pool: main memory, SSD and spinning-disk reads differ by orders of magnitude. Treat the figures as orders of magnitude, not benchmarks for your hardware.",
      ),
    },
  ],
  internals: md(
    "### General theory: why pages",
    "Storage devices and operating systems transfer data in blocks, and random access is much more expensive than sequential access (dramatically so on spinning disks, less but still significantly on SSDs). So databases group rows into fixed-size pages, keep related data in the same page where they can, and cache pages in memory. A fixed size also makes a page addressable by number: file + block number is enough to find it.",
    "### PostgreSQL (documented behavior)",
    "- **Heap tables.** A table is an unordered **heap**: a row can be stored in any page with room. Every table and index is a file of pages, usually 8 kB (a compile-time choice), split into 1 GB segment files. The **free space map** tracks room per page; the **visibility map** tracks pages whose rows are all visible to everyone (used by index-only scans and VACUUM).\n- **Slotted pages.** Each page has a 24-byte header, then an array of 4-byte **item identifiers** (line pointers, each an offset/length pair) growing forward, free space in the middle, and the tuples themselves growing backward from the end. A row's address is its **TID** (`ctid`): (block number, item number). Indexes store TIDs. Moving a tuple within its page only rewrites the line pointer, so TIDs stay stable.\n- **Tuples** carry a header of about 23 bytes (including the MVCC fields `xmin`/`xmax`) and are aligned. An `UPDATE` writes a **new tuple version**; the old one stays until VACUUM removes it (see the MVCC lesson), which is why update-heavy tables grow.\n- **TOAST.** When a row would exceed about 2 kB (`TOAST_TUPLE_THRESHOLD`), large values are compressed and/or moved out of line to a TOAST table, so a page can still hold several rows. Selecting a large column you do not need costs extra page reads.\n- **Shared buffers.** `shared_buffers` (default typically 128 MB) caches pages for all backends. The docs suggest about 25% of RAM as a starting point on a dedicated server, noting that PostgreSQL also relies on the **operating system page cache**: a miss in shared buffers may still be served from OS memory without touching the device.\n- **Eviction** uses **clock-sweep**: each buffer has a small usage count, bumped when it is pinned; the clock hand skips pinned buffers and decrements counts until it finds a buffer with count zero. A **pinned** buffer (in use by a backend) is never evicted.\n- **Ring buffers.** A sequential scan of a table larger than a quarter of `shared_buffers` reads through a small private ring (at least 256 kB) instead of the main pool, so one big scan cannot flush everyone else's hot pages. VACUUM and bulk writes use rings too.",
    "### MySQL / InnoDB",
    "- Pages are **16 kB** by default (`innodb_page_size`, fixed at instance creation).\n- Tables are **clustered**: rows are stored in the leaf pages of the primary key's B-tree, so rows are physically ordered by primary key and a secondary index stores the primary key value (not a physical address) as its row pointer. A random UUID primary key therefore scatters inserts across the tree; a monotonically increasing key appends to the right edge.\n- The **buffer pool** (`innodb_buffer_pool_size`, default 128 MB, commonly set to most of a dedicated server's memory) uses an LRU list with **midpoint insertion**: by default 3/8 of the pool is an \"old\" sublist where newly read pages land, and a page is promoted to the \"new\" sublist only if accessed again after `innodb_old_blocks_time`. That is InnoDB's answer to scan pollution.",
    "### Writing pages",
    "Changing a row dirties its page in memory; the page is written back later (by a background writer or checkpoint), not on every commit. Durability comes from the write-ahead log, which is flushed at commit. The WAL lesson in module 4 covers that half.",
    "### Simplifications in this lesson",
    "The Go example uses strict LRU and a separate pool to model the ring. Real PostgreSQL uses clock-sweep with usage counts, takes ring buffers from shared buffers, and sits on top of the OS cache, so a \"miss\" in the example may be a cheap OS-cache hit in reality.",
  ),
  deepDive: md(
    "### Seeing pages in PostgreSQL",
    fence(`-- How big is the table, in pages and bytes?
SELECT relpages, pg_size_pretty(pg_relation_size('orders')) FROM pg_class WHERE relname = 'orders';

-- Where does a row live? ctid = (block, item)
SELECT ctid, id FROM orders WHERE id = 42;        -- e.g. (1532,7)
UPDATE orders SET total = total + 1 WHERE id = 42;
SELECT ctid, id FROM orders WHERE id = 42;        -- a new version, e.g. (1532,19) if it fit on the same page

-- Buffer hits vs reads for one query
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE customer_id = 7;
--   Buffers: shared hit=5 read=2

-- Hit ratio per table since stats reset
SELECT relname, heap_blks_hit, heap_blks_read FROM pg_statio_user_tables ORDER BY heap_blks_read DESC LIMIT 5;`, 'sql'),
    "In `Buffers:`, **hit** means found in shared buffers and **read** means requested from the OS (which may still be served from the OS page cache). The `pg_buffercache` extension shows which relations currently occupy shared buffers.",
    "### Sequential flooding",
    "Strict LRU has a pathological case: repeatedly scanning a table one page larger than the cache gets **zero** hits, because each page is evicted just before it is needed again. The Go example reproduces it. Clock-sweep with usage counts, InnoDB's midpoint insertion and ring buffers are all designed to resist it.",
    "### Row width matters",
    "Fewer bytes per row means more rows per page, fewer pages per scan and more rows cached per megabyte. That is a practical argument for appropriate types (`int` vs `bigint` vs `text` for a status), for not storing large blobs inline in hot tables, and for not selecting `*` when a large TOASTed column is not needed.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Where a page can come from',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Clients', x: 90, y: 300 },
            { id: 'api', kind: 'go-service', label: 'Orders API (Go)', x: 300, y: 300, replicas: 3, config: { pool: 'database/sql' } },
            { id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 560, y: 300, config: { shared_buffers: '25% of RAM', 'OS page cache': 'most of the rest', storage: 'SSD volume' } },
            { id: 'backup', kind: 'object-storage', label: 'Base backups + WAL archive', x: 840, y: 300 },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 560, y: 90 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'api', protocol: 'https' },
            { id: 'e2', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'e3', from: 'db', to: 'backup', protocol: 's3', async: true, label: 'archive' },
            { id: 'e4', from: 'db', to: 'mon', protocol: 'otlp', async: true, label: 'blks_hit / blks_read' },
          ],
          flows: [
            {
              id: 'f1', name: 'Hot lookup: every page already cached',
              steps: [
                { edge: 'e1', note: 'GET /orders/42' },
                { edge: 'e2', note: 'Index root and inner pages, the leaf and the heap page are all in shared buffers: Buffers: shared hit=4.' },
                { edge: 'e2', reverse: true, note: 'Sub-millisecond on the server side.' },
                { edge: 'e1', reverse: true },
              ],
            },
            {
              id: 'f2', name: 'Cold report: pages from storage',
              steps: [
                { edge: 'e1', note: 'GET /reports/2019 touches old data nobody has read in months.' },
                { edge: 'e2', note: 'Most pages miss shared buffers and the OS cache and are read from the SSD: Buffers: shared read=48000. A large seq scan goes through a ring buffer, so it does not evict the hot pages of flow 1.' },
                { edge: 'e2', reverse: true, note: 'Orders of magnitude slower per page than flow 1.' },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The same query can be fast or slow depending only on where its pages are: shared buffers, the OS page cache, or the storage device. Monitoring buffer hit and read counters tells you whether the working set fits in memory. Backups and archived WAL live elsewhere entirely and are not part of the read path.",
    ),
  },
  tradeoffs: md(
    "- **Larger vs smaller pages.** Bigger pages make sequential scans and B-tree fan-out better and waste less per-page overhead; smaller pages waste less I/O and cache when you need one row, and reduce contention on hot pages. Both PostgreSQL (8 kB) and InnoDB (16 kB) pick a middle ground; changing it is rare and requires rebuilding.\n- **Heap + secondary indexes (PostgreSQL) vs clustered primary key (InnoDB).** A heap makes all indexes equal and inserts cheap anywhere, but every index lookup must visit the heap (unless index-only). Clustering makes primary-key range scans read adjacent rows and avoids a separate heap, but secondary-index lookups go through the primary key's tree, and the key choice dictates insert locality.\n- **Large `shared_buffers` vs OS cache.** PostgreSQL double-caches between shared buffers and the OS page cache; making shared buffers huge leaves less for the OS and for per-query memory (`work_mem`). The documented starting point (25% of RAM) is a default to measure from, not a rule. InnoDB uses direct I/O options and a much larger buffer pool by convention.\n- **LRU vs scan-resistant policies.** Strict LRU is simple and good for skewed point lookups but collapses under large scans. Clock-sweep, midpoint insertion and rings add complexity and a little bookkeeping to stay robust.\n- **Wide rows vs normalized narrow tables.** Wide rows fetch everything in one page read but cache poorly; splitting rarely used large columns into a side table makes hot scans cheaper and adds a join when you need them.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"container/list"
	"fmt"
)

// Pool is an LRU buffer pool: a fixed number of in-memory frames caching disk pages.
type Pool struct {
	cap          int
	lru          *list.List // front = most recently used page id
	where        map[int]*list.Element
	hits, misses int
}

func NewPool(frames int) *Pool {
	return &Pool{cap: frames, lru: list.New(), where: map[int]*list.Element{}}
}

// Read returns true on a hit. A miss "reads the page from disk" and may evict
// the least recently used page to make room.
func (p *Pool) Read(page int) bool {
	if e, ok := p.where[page]; ok {
		p.lru.MoveToFront(e)
		p.hits++
		return true
	}
	p.misses++
	if p.lru.Len() == p.cap {
		victim := p.lru.Back()
		delete(p.where, victim.Value.(int))
		p.lru.Remove(victim)
	}
	p.where[page] = p.lru.PushFront(page)
	return false
}

const (
	tablePages = 20 // a table of 20 heap pages
	frames     = 8  // but only 8 frames of memory
	hotPages   = 3  // pages 0..2 hold the rows everyone asks for
)

// run simulates: point lookups on hot pages, one full sequential scan, then
// the same hot lookups again. With ring=true the scan uses its own small ring
// of frames instead of the shared pool, as PostgreSQL does for large scans.
func run(ring bool) {
	pool := NewPool(frames)
	scanBuf := NewPool(2)
	for range 3 {
		for pg := range hotPages {
			pool.Read(pg)
		}
	}
	h0, m0 := pool.hits, pool.misses
	for pg := range tablePages { // SELECT count(*) FROM big_table
		if ring {
			scanBuf.Read(pg)
		} else {
			pool.Read(pg)
		}
	}
	h1, m1 := pool.hits, pool.misses
	for pg := range hotPages {
		pool.Read(pg)
	}
	fmt.Printf("ring=%-5v warm-up: %d hits %d misses | scan: %d misses | hot pages after scan: %d hits %d misses\\n",
		ring, h0, m0, m1-m0+scanBuf.misses, pool.hits-h1, pool.misses-m1)
}

func main() {
	run(false)
	run(true)

	// Sequential flooding: scanning a table larger than the pool, twice.
	pool := NewPool(frames)
	for pass := 1; pass <= 2; pass++ {
		h, m := pool.hits, pool.misses
		for pg := range tablePages {
			pool.Read(pg)
		}
		fmt.Printf("full scan pass %d: %d hits %d misses\\n", pass, pool.hits-h, pool.misses-m)
	}
}`,
    expectedOutput: `ring=false warm-up: 6 hits 3 misses | scan: 17 misses | hot pages after scan: 0 hits 3 misses
ring=true  warm-up: 6 hits 3 misses | scan: 20 misses | hot pages after scan: 3 hits 0 misses
full scan pass 1: 0 hits 20 misses
full scan pass 2: 0 hits 20 misses`,
  },
  walkthrough: [
    { lines: [8, 18], text: "The buffer pool: a fixed number of frames, an LRU list (front = most recently used) and a map from page id to list element, which is exactly the structure of an LRU cache." },
    { lines: [20, 36], text: "`Read` is a page request. A hit moves the page to the front. A miss counts as a storage read and, if all frames are full, evicts the page at the back (least recently used). Real pools also track pins and dirty pages; the exercise adds pins." },
    { lines: [38, 42], text: "The scenario: a 20-page table, only 8 frames of memory, and 3 hot pages that every request needs (think: the root and upper levels of a busy index, or the newest rows)." },
    { lines: [44, 69], text: "`run` warms the hot pages (3 misses, then 6 hits), runs one full scan, then asks for the hot pages again. Without a ring, the scan pushes all 20 pages through the 8 frames and the hot pages are gone: 3 misses afterwards. With a ring, the scan uses its own 2 frames and the hot pages survive: 3 hits." },
    { lines: [71, 84], text: "Sequential flooding: scanning a 20-page table twice through an 8-frame LRU pool gets 0 hits on **both** passes. By the time the scan wraps around, every page it needs was just evicted. This is why databases do not use plain LRU for large scans." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'sql-execution' } },
    instructions: md(
      "Watch a table grow in pages without growing in rows. Run the guided steps first so `users` (2,000 rows, 200 pages in the lab) exists.",
      "1. `EXPLAIN ANALYZE SELECT COUNT(*) FROM users`. **Expect:** a Seq Scan reading 200 pages. Compare `EXPLAIN ANALYZE SELECT * FROM users WHERE id = 42`: about 4 pages.\n2. `UPDATE users SET age = age + 1` (every row). Then repeat the count. **Expect:** still 2,000 rows, but **400 pages**: each update wrote a new row version and the old versions still occupy space (MVCC).\n3. `VACUUM users` and count again. **Expect:** VACUUM reports 2,000 dead versions removed, but the scan still reads 400 pages. VACUUM makes the space reusable; it does not shrink the table (PostgreSQL only truncates empty pages at the end of the file; `VACUUM FULL` rewrites the table under an exclusive lock).\n4. `UPDATE users SET age = age + 1 WHERE id < 1001` and count again. **Expect:** still 400 pages: the new versions went into space VACUUM freed.",
      "Takeaway: scan cost follows pages, not rows. In PostgreSQL watch `pg_relation_size` and `n_dead_tup` in `pg_stat_user_tables`, and keep autovacuum healthy on update-heavy tables.",
    ),
  },
  production: md(
    "- **Measure the cache.** Track `blks_hit` and `blks_read` from `pg_stat_database` (and per table from `pg_statio_user_tables`). A falling hit ratio during normal load usually means the working set outgrew memory: add RAM, shrink the working set (indexes, archiving old data, narrower rows) or partition.\n- **Use `EXPLAIN (ANALYZE, BUFFERS)`** on slow queries. Many `read` buffers on a repeated query point at cold or oversized data; the same query run twice shows the effect of caching.\n- **Size memory deliberately.** Start `shared_buffers` around 25% of RAM on a dedicated PostgreSQL server and leave room for the OS cache and `work_mem` × concurrent operations. On InnoDB, `innodb_buffer_pool_size` is typically most of RAM on a dedicated host.\n- **Bloat.** Update- and delete-heavy tables accumulate dead tuples and half-empty pages. Tune autovacuum per table, avoid long-running transactions (they block cleanup), and use `pg_repack` or `VACUUM FULL` (blocking) only when space must actually be returned.\n- **Warm-up after restart or failover.** A freshly started server has an empty buffer pool; the first minutes are slower. PostgreSQL's `pg_prewarm` extension can reload relations; InnoDB can dump and reload the buffer pool's page list at shutdown and startup.\n- **Primary keys in InnoDB.** Random keys (UUIDv4) cause page splits and scattered writes in the clustered index; time-ordered ids (UUIDv7, identity columns) keep inserts at the right edge.",
  ),
  mistakes: [
    {
      title: 'Selecting large columns you do not need',
      wrong: `SELECT * FROM documents WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 50;
-- documents.body is a 200 kB TOASTed text column`,
      right: `SELECT id, title, updated_at FROM documents
WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 50;`,
      explanation: "A listing page needs titles, not bodies. Selecting `body` makes PostgreSQL fetch and decompress TOAST chunks for 50 rows: many extra page reads and megabytes over the network. In Go it also allocates every body. Select the columns the caller uses.",
    },
    {
      title: 'Judging performance from a warm cache',
      explanation: "Running a query twice in `psql` and timing the second run measures shared buffers and the OS cache, not production after a failover, a deploy that restarted the database, or a report that touches cold data. Look at `Buffers: shared read=` as well as time, and test with a realistic working set relative to RAM.",
    },
    {
      title: 'Expecting DELETE or VACUUM to shrink the table',
      wrong: `DELETE FROM events WHERE created_at < now() - interval '90 days';
VACUUM events;  -- file size unchanged`,
      right: `-- keep the retention window in partitions and drop whole partitions
ALTER TABLE events DETACH PARTITION events_2026_01;
DROP TABLE events_2026_01;`,
      explanation: "Deleted rows become dead tuples; VACUUM marks their space reusable but, apart from empty pages at the very end, does not return it to the operating system. For large time-based retention, partition by time and drop old partitions (see the partitioning lesson), which frees space instantly and creates no dead tuples.",
    },
    {
      title: 'Giving the database all the memory as shared_buffers',
      explanation: "Setting `shared_buffers` to 90% of RAM starves the OS page cache (which PostgreSQL relies on) and per-operation memory for sorts and hashes, and can trigger the out-of-memory killer under load. Start from the documented 25% guideline and adjust based on hit ratios and measurements.",
    },
  ],
  bestPractices: [
    "Think in pages: estimate rows per page from row width and keep hot tables narrow.",
    "Use `EXPLAIN (ANALYZE, BUFFERS)` and the `pg_statio_*` views to see hits versus reads, not just milliseconds.",
    "Size `shared_buffers` (or `innodb_buffer_pool_size`) deliberately and leave memory for the OS cache and query work memory.",
    "Keep autovacuum healthy and long transactions short on update-heavy tables, so dead tuples do not bloat pages.",
    "Choose primary keys with insert locality in mind, especially for InnoDB's clustered index.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "In PostgreSQL's `EXPLAIN (ANALYZE, BUFFERS)` output, `Buffers: shared hit=10 read=90` means:",
      options: [
        "10 pages came from shared buffers; 90 were requested from the operating system, which may have served some from its page cache",
        "10 pages came from disk and 90 from memory",
        "The query read 10 rows and wrote 90",
        "90 pages were read from storage devices with certainty",
      ],
      answer: 0,
      explanation: "`hit` is a shared-buffers hit. `read` means PostgreSQL asked the OS for the page; PostgreSQL cannot tell whether the OS page cache or the device served it. That is why `read` is an upper bound on device I/O.",
    },
    {
      kind: 'predict',
      prompt: "Using the slotted-page arithmetic (8,192-byte page, 24-byte header, 4-byte line pointer per row), how many rows fit per page and how many pages does a million-row table need for each row size?",
      code: `package main

import "fmt"

// rowsPerPage: an 8 KB page minus a 24-byte header, where each row costs
// its own bytes plus a 4-byte line pointer.
func rowsPerPage(rowBytes int) int {
	return (8192 - 24) / (rowBytes + 4)
}

func main() {
	rows := 1_000_000
	for _, size := range []int{60, 200, 1000} {
		per := rowsPerPage(size)
		pages := (rows + per - 1) / per
		fmt.Println(size, per, pages)
	}
}`,
      answer: `60 127 7875
200 40 25000
1000 8 125000`,
      explanation: "(8192 - 24) / (row + 4): 127 rows of 60 bytes, 40 of 200, 8 of 1,000. The same million rows cost 7,875, 25,000 or 125,000 pages: a scan reads 16 times more pages for the wide rows. Real tuples also carry a ~23-byte header and alignment padding, so real counts are a bit lower.",
    },
    {
      kind: 'mcq',
      prompt: "Why does PostgreSQL read a large table's sequential scan through a small ring of buffers instead of the main shared buffer pool?",
      options: [
        "Ring buffers are faster to read from than shared buffers",
        "So one scan of a big table, whose pages will not be reused soon, does not evict the frequently used pages of other queries",
        "Because sequential scans bypass the buffer manager entirely",
        "To guarantee the scan sees a consistent snapshot",
      ],
      answer: 1,
      explanation: "Pages from a one-off big scan are unlikely to be needed again soon. Reusing a small ring keeps the scan from flushing the hot working set. Snapshot consistency comes from MVCC, not from buffering.",
    },
    {
      kind: 'findbug',
      prompt: "This buffer pool is supposed to evict the **least** recently used page (the list's front is the most recently used). Hot pages keep getting evicted. Click the buggy line.",
      code: `func (p *Pool) Read(page int) bool {
	if e, ok := p.where[page]; ok {
		p.lru.MoveToFront(e)
		return true
	}
	if p.lru.Len() == p.cap {
		victim := p.lru.Front()
		delete(p.where, victim.Value.(int))
		p.lru.Remove(victim)
	}
	p.where[page] = p.lru.PushFront(page)
	return false
}`,
      bugLines: [7],
      explanation: "New and recently used pages are pushed to the front, so the front is the *most* recently used. Evicting `Front()` throws away the page just used. The victim must be `p.lru.Back()`.",
    },
  ],
  exercises: [
    {
      id: 'b3-exec-slotted-page',
      title: 'A slotted page',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Insert` for a simplified PostgreSQL-style slotted page: an 8,192-byte page with a 24-byte header. Line pointers (4 bytes each) grow forward from `lower`; tuple data grows backward from `upper`. Free space is `upper - lower`.",
        "A tuple needs its own bytes **plus** one line pointer. If that does not fit, return `ok=false` and leave the page unchanged. Otherwise copy the tuple to just below `upper`, move both boundaries, record the slot's offset and length, and return the new slot number (0, 1, 2, ...).",
      ),
      starter: `package main

import "fmt"

const (
	PageSize    = 8192 // PostgreSQL's default block size
	HeaderSize  = 24   // page header
	LinePtrSize = 4    // one item identifier (line pointer) per tuple
)

// Page is a simplified slotted page. Line pointers grow forward from the
// header (lower); tuple data grows backward from the end of the page (upper).
// The free space is the gap between them.
type Page struct {
	data   [PageSize]byte
	lower  int   // end of the line pointer array
	upper  int   // start of the tuple data area
	offset []int // offset[slot] = where that slot's tuple starts
	length []int // length[slot] = tuple length
}

func NewPage() *Page { return &Page{lower: HeaderSize, upper: PageSize} }

// FreeSpace is the number of bytes between the line pointers and the tuples.
func (p *Page) FreeSpace() int { return p.upper - p.lower }

// Insert stores tup and returns its slot number. A tuple needs len(tup)
// bytes of data plus one new line pointer; if that does not fit it returns
// ok=false and leaves the page unchanged.
func (p *Page) Insert(tup []byte) (slot int, ok bool) {
	// TODO: check space for the tuple AND its line pointer, copy the tuple
	// just below upper, move upper down and lower up, record offset/length.
	return 0, false
}

// Get returns the tuple stored in slot.
func (p *Page) Get(slot int) []byte {
	return p.data[p.offset[slot] : p.offset[slot]+p.length[slot]]
}

func main() {
	p := NewPage()
	s, ok := p.Insert([]byte("ann|34"))
	fmt.Println(s, ok, string(p.Get(s)), p.FreeSpace())
	n := 1
	for {
		if _, ok := p.Insert(make([]byte, 100)); !ok {
			break
		}
		n++
	}
	fmt.Println(n, "tuples,", p.FreeSpace(), "bytes free")
}`,
      solution: `package main

import "fmt"

const (
	PageSize    = 8192 // PostgreSQL's default block size
	HeaderSize  = 24   // page header
	LinePtrSize = 4    // one item identifier (line pointer) per tuple
)

// Page is a simplified slotted page. Line pointers grow forward from the
// header (lower); tuple data grows backward from the end of the page (upper).
// The free space is the gap between them.
type Page struct {
	data   [PageSize]byte
	lower  int   // end of the line pointer array
	upper  int   // start of the tuple data area
	offset []int // offset[slot] = where that slot's tuple starts
	length []int // length[slot] = tuple length
}

func NewPage() *Page { return &Page{lower: HeaderSize, upper: PageSize} }

// FreeSpace is the number of bytes between the line pointers and the tuples.
func (p *Page) FreeSpace() int { return p.upper - p.lower }

// Insert stores tup and returns its slot number. A tuple needs len(tup)
// bytes of data plus one new line pointer; if that does not fit it returns
// ok=false and leaves the page unchanged.
func (p *Page) Insert(tup []byte) (slot int, ok bool) {
	if len(tup)+LinePtrSize > p.FreeSpace() {
		return 0, false
	}
	p.upper -= len(tup)
	copy(p.data[p.upper:], tup)
	p.lower += LinePtrSize
	p.offset = append(p.offset, p.upper)
	p.length = append(p.length, len(tup))
	return len(p.offset) - 1, true
}

// Get returns the tuple stored in slot.
func (p *Page) Get(slot int) []byte {
	return p.data[p.offset[slot] : p.offset[slot]+p.length[slot]]
}

func main() {
	p := NewPage()
	s, ok := p.Insert([]byte("ann|34"))
	fmt.Println(s, ok, string(p.Get(s)), p.FreeSpace())
	n := 1
	for {
		if _, ok := p.Insert(make([]byte, 100)); !ok {
			break
		}
		n++
	}
	fmt.Println(n, "tuples,", p.FreeSpace(), "bytes free")
}`,
      hints: [
        "Fits if `len(tup) + LinePtrSize <= p.FreeSpace()`.",
        "`p.upper -= len(tup)` then `copy(p.data[p.upper:], tup)`; `p.lower += LinePtrSize`.",
        "Append `p.upper` to `offset` and `len(tup)` to `length`; the slot number is the index of what you just appended.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"bytes"
	"testing"
)

func TestInsertAndGet(t *testing.T) {
	p := NewPage()
	if p.FreeSpace() != PageSize-HeaderSize {
		t.Fatalf("empty page FreeSpace = %d, want %d", p.FreeSpace(), PageSize-HeaderSize)
	}
	tups := [][]byte{[]byte("ann|34"), []byte("bob|25"), []byte("a much longer row with a comment")}
	for i, tup := range tups {
		slot, ok := p.Insert(tup)
		if !ok || slot != i {
			t.Fatalf("Insert #%d = (%d, %v), want (%d, true)", i, slot, ok, i)
		}
	}
	for i, tup := range tups {
		if got := p.Get(i); !bytes.Equal(got, tup) {
			t.Errorf("Get(%d) = %q, want %q", i, got, tup)
		}
	}
	used := 6 + 6 + 32 + 3*LinePtrSize
	if p.FreeSpace() != PageSize-HeaderSize-used {
		t.Errorf("FreeSpace = %d, want %d (tuple bytes + 4 bytes per line pointer)", p.FreeSpace(), PageSize-HeaderSize-used)
	}
}

func TestPageFills(t *testing.T) {
	p := NewPage()
	n := 0
	for {
		if _, ok := p.Insert(make([]byte, 100)); !ok {
			break
		}
		n++
	}
	if n != 78 {
		t.Errorf("fit %d tuples of 100 bytes, want 78 = (8192-24)/(100+4)", n)
	}
	free := p.FreeSpace()
	if _, ok := p.Insert(make([]byte, free)); ok {
		t.Errorf("a %d-byte tuple fit into %d free bytes, but it also needs a line pointer", free, free)
	}
	if p.FreeSpace() != free {
		t.Errorf("failed Insert changed FreeSpace from %d to %d", free, p.FreeSpace())
	}
	if _, ok := p.Insert(make([]byte, free-LinePtrSize)); !ok {
		t.Errorf("a tuple of exactly free-4 bytes should fit")
	}
	if p.FreeSpace() != 0 {
		t.Errorf("FreeSpace = %d after filling the page exactly, want 0", p.FreeSpace())
	}
}` },
      expectedOutputDescription: "`TestInsertAndGet` and `TestPageFills` pass: 78 tuples of 100 bytes fit, and the page can be filled to exactly 0 bytes free.",
    },
    {
      id: 'b3-exec-buffer-pool',
      title: 'A pin-aware LRU buffer pool',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Fetch(page)` for a buffer pool with a fixed number of frames. A fetched page is **pinned** (pin count +1) until the caller calls `Unpin`; a pinned page must never be evicted.",
        "- Hit: increase the pin count, record the use, return `hit=true`.\n- Miss with a free frame: `DiskReads++`, store the page with pin count 1.\n- Miss with a full pool: evict the least recently used page whose pin count is 0 (`Evictions++`), then read as above.\n- Miss with every page pinned: return `ErrNoFreeFrame` and change nothing (PostgreSQL raises `no unpinned buffers available` in this situation).",
        "`lastUse` and the logical `clock` are provided to track recency.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

// ErrNoFreeFrame is returned when every frame holds a pinned page.
var ErrNoFreeFrame = errors.New("no unpinned buffers available")

// Pool caches up to cap pages. A page is pinned while someone uses it
// and must never be evicted while pinned.
type Pool struct {
	cap       int
	pins      map[int]int // page id -> pin count (present = resident)
	lastUse   map[int]int // page id -> logical time of last Fetch
	clock     int
	DiskReads int
	Evictions int
}

func NewPool(frames int) *Pool {
	return &Pool{cap: frames, pins: map[int]int{}, lastUse: map[int]int{}}
}

// Fetch pins page and reports whether it was already resident (a hit).
// On a miss it reads the page (DiskReads++), evicting the least recently
// used UNPINNED page if the pool is full (Evictions++). If every resident
// page is pinned it returns ErrNoFreeFrame and changes nothing.
func (p *Pool) Fetch(page int) (hit bool, err error) {
	// TODO: hit -> pin and record use; miss -> evict the LRU unpinned page
	// if full (or return ErrNoFreeFrame), then "read" the page and pin it.
	return false, nil
}

// Unpin releases one pin on a resident page.
func (p *Pool) Unpin(page int) {
	if p.pins[page] > 0 {
		p.pins[page]--
	}
}

func main() {
	p := NewPool(2)
	fmt.Println(p.Fetch(1))
	fmt.Println(p.Fetch(2))
	fmt.Println(p.Fetch(3)) // both pinned
	p.Unpin(1)
	fmt.Println(p.Fetch(3)) // evicts 1
	fmt.Println(p.DiskReads, p.Evictions)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
)

// ErrNoFreeFrame is returned when every frame holds a pinned page.
var ErrNoFreeFrame = errors.New("no unpinned buffers available")

// Pool caches up to cap pages. A page is pinned while someone uses it
// and must never be evicted while pinned.
type Pool struct {
	cap       int
	pins      map[int]int // page id -> pin count (present = resident)
	lastUse   map[int]int // page id -> logical time of last Fetch
	clock     int
	DiskReads int
	Evictions int
}

func NewPool(frames int) *Pool {
	return &Pool{cap: frames, pins: map[int]int{}, lastUse: map[int]int{}}
}

// Fetch pins page and reports whether it was already resident (a hit).
// On a miss it reads the page (DiskReads++), evicting the least recently
// used UNPINNED page if the pool is full (Evictions++). If every resident
// page is pinned it returns ErrNoFreeFrame and changes nothing.
func (p *Pool) Fetch(page int) (hit bool, err error) {
	p.clock++
	if _, ok := p.pins[page]; ok {
		p.pins[page]++
		p.lastUse[page] = p.clock
		return true, nil
	}
	if len(p.pins) == p.cap {
		victim, best := -1, 0
		for id, n := range p.pins {
			if n == 0 && (victim == -1 || p.lastUse[id] < best) {
				victim, best = id, p.lastUse[id]
			}
		}
		if victim == -1 {
			return false, ErrNoFreeFrame
		}
		delete(p.pins, victim)
		delete(p.lastUse, victim)
		p.Evictions++
	}
	p.DiskReads++
	p.pins[page] = 1
	p.lastUse[page] = p.clock
	return false, nil
}

// Unpin releases one pin on a resident page.
func (p *Pool) Unpin(page int) {
	if p.pins[page] > 0 {
		p.pins[page]--
	}
}

func main() {
	p := NewPool(2)
	fmt.Println(p.Fetch(1))
	fmt.Println(p.Fetch(2))
	fmt.Println(p.Fetch(3)) // both pinned
	p.Unpin(1)
	fmt.Println(p.Fetch(3)) // evicts 1
	fmt.Println(p.DiskReads, p.Evictions)
}`,
      hints: [
        "Increment `p.clock` on every Fetch and store it in `p.lastUse[page]` whenever the page is used.",
        "To pick a victim, loop over `p.pins` and keep the page with pin count 0 and the smallest lastUse. If none is found, return ErrNoFreeFrame before touching anything.",
        "Delete the victim from both maps, then insert the new page with pin count 1.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
)

func fetch(t *testing.T, p *Pool, page int, wantHit bool) {
	t.Helper()
	hit, err := p.Fetch(page)
	if err != nil {
		t.Fatalf("Fetch(%d): unexpected error %v", page, err)
	}
	if hit != wantHit {
		t.Fatalf("Fetch(%d) hit = %v, want %v", page, hit, wantHit)
	}
}

func TestLRUEviction(t *testing.T) {
	p := NewPool(3)
	for _, pg := range []int{1, 2, 3} {
		fetch(t, p, pg, false)
		p.Unpin(pg)
	}
	fetch(t, p, 1, true) // 1 is now most recent; 2 is least recent
	p.Unpin(1)
	fetch(t, p, 4, false) // evicts 2
	p.Unpin(4)
	fetch(t, p, 1, true)
	p.Unpin(1)
	fetch(t, p, 3, true)
	p.Unpin(3)
	fetch(t, p, 2, false) // 2 was evicted
	p.Unpin(2)
	if p.DiskReads != 5 || p.Evictions != 2 {
		t.Errorf("DiskReads=%d Evictions=%d, want 5 and 2", p.DiskReads, p.Evictions)
	}
}

func TestPinnedPagesStay(t *testing.T) {
	p := NewPool(2)
	fetch(t, p, 1, false) // stays pinned
	fetch(t, p, 2, false)
	p.Unpin(2)
	fetch(t, p, 3, false) // must evict 2, not pinned 1, although 1 is older
	p.Unpin(3)
	fetch(t, p, 1, true)
	p.Unpin(1)
	p.Unpin(1)
	if _, err := p.Fetch(9); err != nil {
		t.Fatalf("Fetch(9) after unpinning: %v", err)
	}
}

func TestAllPinned(t *testing.T) {
	p := NewPool(2)
	fetch(t, p, 1, false)
	fetch(t, p, 2, false)
	if _, err := p.Fetch(3); !errors.Is(err, ErrNoFreeFrame) {
		t.Fatalf("Fetch with all frames pinned: err = %v, want ErrNoFreeFrame", err)
	}
	if p.DiskReads != 2 || p.Evictions != 0 {
		t.Errorf("a failed Fetch must not read or evict: DiskReads=%d Evictions=%d", p.DiskReads, p.Evictions)
	}
	fetch(t, p, 2, true) // pin count 2
	p.Unpin(2)
	if _, err := p.Fetch(3); !errors.Is(err, ErrNoFreeFrame) {
		t.Fatalf("page 2 still has one pin; Fetch(3) err = %v, want ErrNoFreeFrame", err)
	}
	p.Unpin(2)
	fetch(t, p, 3, false)
}` },
      expectedOutputDescription: "`TestLRUEviction`, `TestPinnedPagesStay` and `TestAllPinned` pass.",
    },
  ],
  realWorld: md(
    "- **PostgreSQL** documents the [page layout](https://www.postgresql.org/docs/current/storage-page-layout.html) (24-byte header, 4-byte item identifiers, tuples from the end), [file layout](https://www.postgresql.org/docs/current/storage-file-layout.html) (1 GB segments), [TOAST](https://www.postgresql.org/docs/current/storage-toast.html) and [`shared_buffers`](https://www.postgresql.org/docs/current/runtime-config-resource.html). The clock-sweep and ring-buffer strategies are described in the buffer manager's [README](https://github.com/postgres/postgres/blob/master/src/backend/storage/buffer/README) in the source tree.\n- **MySQL InnoDB** documents its [buffer pool](https://dev.mysql.com/doc/refman/8.4/en/innodb-buffer-pool.html) LRU with midpoint insertion (3/8 old sublist by default) and its [clustered and secondary indexes](https://dev.mysql.com/doc/refman/8.4/en/innodb-index-types.html).\n- **SQLite** uses the same page idea in a single file: every table and index is a B-tree of pages, described in its [file format](https://www.sqlite.org/fileformat2.html) documentation.",
  ),
  goConnection: {
    lessons: ['l2-arrays', 'l2-slices-internals', 'l2-maps', 'l3-io-readers-writers', 'l5-postgresql'],
    note: md(
      "A page is a fixed-size byte array (`[8192]byte`, `l2-arrays`) with offsets into it, the same way a slice is a view onto a backing array (`l2-slices-internals`). Reading pages from a file is `io.ReaderAt`/`os.File.ReadAt` at `blockNumber * pageSize` (`l3-io-readers-writers`). A buffer pool is an LRU cache: `container/list` plus a `map`, the structure you will reuse for application caches.",
      "From a Go service you influence page traffic through the queries you send: select only needed columns, paginate with indexed keys, and check `EXPLAIN (ANALYZE, BUFFERS)` (`l5-postgresql`) when an endpoint is slow.",
    ),
  },
  summary: [
    "Databases move fixed-size pages (8 kB in PostgreSQL, 16 kB in InnoDB); query cost is roughly pages touched and where they came from.",
    "PostgreSQL stores tables as heaps of slotted pages; a TID (block, item) addresses a row version, and large values go to TOAST.",
    "InnoDB clusters rows in the primary key's B-tree, so key choice decides physical order and insert locality.",
    "The buffer pool caches pages; eviction must resist scan pollution (clock-sweep, midpoint insertion, ring buffers).",
    "Use EXPLAIN (ANALYZE, BUFFERS) and hit/read statistics to see whether your working set fits in memory.",
  ],
  furtherReading: [
    { title: 'PostgreSQL: Database page layout', url: 'https://www.postgresql.org/docs/current/storage-page-layout.html', kind: 'official' },
    { title: 'PostgreSQL: TOAST', url: 'https://www.postgresql.org/docs/current/storage-toast.html', kind: 'official' },
    { title: 'PostgreSQL: Resource consumption (shared_buffers)', url: 'https://www.postgresql.org/docs/current/runtime-config-resource.html', kind: 'official' },
    { title: 'PostgreSQL: Using EXPLAIN (BUFFERS)', url: 'https://www.postgresql.org/docs/current/using-explain.html', kind: 'official' },
    { title: 'PostgreSQL source: buffer manager README (clock-sweep, rings)', url: 'https://github.com/postgres/postgres/blob/master/src/backend/storage/buffer/README', kind: 'repo' },
    { title: 'MySQL: InnoDB buffer pool', url: 'https://dev.mysql.com/doc/refman/8.4/en/innodb-buffer-pool.html', kind: 'official' },
  ],
  thinking: {
    model: 'The database never reads a row; it reads a page. Query cost is roughly how many pages you touch and whether each one came from memory or from disk, so ask how many pages, and how hot.',
    questions: [
      'How many pages does this query touch, and how many of them were already in the buffer pool?',
      'How wide are the rows, and am I pulling large columns I do not use?',
      'Does the working set fit in memory, or are we evicting pages we will need again soon?',
      'Is physical order (heap insert order, or the InnoDB primary key) helping or hurting locality?',
      'Is my measurement from a warm cache or a cold one?',
    ],
    approach: [
      'Estimate pages: rows times average row width divided by page size, plus index pages.',
      'Run `EXPLAIN (ANALYZE, BUFFERS)` and compare shared hits to reads.',
      'Repeat the query cold and warm to see how much of the cost is I/O.',
      'Shrink the page count first: select fewer columns, add a better index, or reduce bloat; only then add memory.',
    ],
    rulesOfThumb: [
      'A random page read from disk costs far more than a read from memory; a query that fits in cache is a different query.',
      'In PostgreSQL, set `shared_buffers` to a fraction of RAM and leave the rest to the OS page cache; giving it everything usually hurts.',
      'DELETE and plain VACUUM free space for reuse but rarely shrink the file.',
      'In InnoDB, a random primary key (such as UUIDv4) scatters inserts across pages; sequential keys keep inserts local.',
    ],
    misconceptions: [
      { myth: 'Fetching one row costs one row\'s worth of I/O.', reality: 'It costs at least one whole page, plus the index pages on the way down.' },
    ],
    models: ['first-principles-physics', 'estimate-first', 'measure-before-optimizing'],
  },
}
