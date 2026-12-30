import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b3-idx-lsm-trees',
  moduleId: 'b3-m3-indexes',
  title: 'LSM trees and write-optimized storage',
  minutes: 30,
  objectives: [
    'Trace a write and a read through a log-structured merge tree: WAL, memtable, flush, SSTables, compaction',
    'Explain how tombstones implement deletes and why they cannot be dropped until compaction reaches the oldest data',
    'Explain what Bloom filters save on reads and what they cannot save',
    'Compare leveled and size-tiered compaction, and LSM trees with B-trees, by read, write and space amplification',
    'Implement a memtable flush and the merge of two sorted runs in Go',
  ],
  skills: ['databases', 'data-structures', 'performance'],
  glossary: ['sd-lsm-tree', 'sd-bloom-filter', 'sd-b-tree', 'sd-wal', 'sd-wide-column-store', 'sd-key-value-store'],
  intro: md(
    "A B-tree updates data **in place**: to change one row it finds the page that holds it, modifies the page and eventually writes the whole page back. Random small writes become random page writes. That is fine for many workloads, but some workloads are mostly writes: metrics, event logs, chat messages, IoT readings, ledgers of every click.",
    "A **log-structured merge tree (LSM tree)** never updates in place. Every write (insert, update or delete) goes into an in-memory sorted table, the **memtable**, after being appended to a log for durability. When the memtable is full it is written out once, sequentially, as an immutable sorted file: an **SSTable** (sorted string table). Background **compaction** merges SSTables, keeping only the newest version of each key.",
    "The bargain: writes become cheap sequential appends, but a read may have to look in several places, and the same data is rewritten several times by compaction. RocksDB, LevelDB, Cassandra, ScyllaDB, HBase and CockroachDB's Pebble all make this bargain; PostgreSQL and InnoDB do not.",
  ),
  analogy: md(
    "A busy office files paperwork. The B-tree clerk walks every new sheet to the right drawer and slots it in, immediately. The LSM clerk drops new sheets in an in-tray (memtable). When the tray is full, she sorts it and binds it as a dated folder (SSTable) on the shelf. Finding a document means checking the tray, then the newest folder, then older ones. Every night someone merges folders into one big sorted binder (compaction), throwing away superseded versions and documents marked \"shredded\" (tombstones).",
    "Filing is fast because nobody walks to the drawers during the day. Searching is slower because there are several folders, so each folder gets a cover sheet listing what is definitely *not* inside (a Bloom filter).",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'data-growth' } },
    caption: md(
      "This lab models the **B-tree** side of the comparison. Switch between 2, 3 and 4 indexes and watch **writes per INSERT**: every index is another in-place leaf page write, and inserts sometimes split pages. That per-index, per-write random I/O is exactly the cost an LSM tree turns into sequential appends and batched background merges. The lab has no LSM engine: the Go program below is this lesson's LSM model. Costs are **modelled**, not measured.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'index-btree' } },
      caption: md(
        "For contrast, insert keys into a B+tree and watch a page split. A B-tree read is one root-to-leaf path; an LSM read may check the memtable plus one candidate file per level. The **simulation** uses tiny pages so splits are visible.",
      ),
    },
  ],
  internals: md(
    "### General theory: the write path",
    "1. Append the write to a **write-ahead log** (so a crash does not lose the memtable).\n2. Insert it into the **memtable**, an in-memory sorted structure (RocksDB and LevelDB use a skiplist by default).\n3. When the memtable reaches its size limit it becomes immutable and a new one takes writes. A background thread writes the immutable memtable to disk as an **SSTable**: a sorted, immutable file of key/value blocks, a block index and usually a **Bloom filter**. The log segment it covered can then be deleted.",
    "Updates are just newer versions of a key. Deletes write a **tombstone**, a marker meaning \"this key is deleted as of now\". Nothing on disk is modified in place.",
    "### The read path",
    "A point read checks the memtable, then immutable memtables, then SSTables from **newest to oldest**, and stops at the first version it finds. If that version is a tombstone, the key is absent, even if older files still contain a value. Range scans must merge iterators over the memtable and every overlapping SSTable.",
    "Each SSTable lookup costs at least one block read (unless cached). The **Bloom filter** answers \"definitely not here\" or \"maybe here\" from a small bit array kept in memory, so most files that do not contain the key are skipped without I/O. RocksDB's docs note that about 10 bits per key gives roughly a 1% false-positive rate. Bloom filters help **point lookups**, not range scans, and they do nothing for a key that really is in an old file.",
    "### Compaction",
    "Compaction merge-sorts several SSTables into new ones, dropping overwritten versions. It bounds how many files a read must check and reclaims space, at the cost of rewriting data. The two families:",
    "- **Leveled** (LevelDB, RocksDB's default): files in level L0 may overlap (they are recent flushes); from L1 down each level is one sorted run split into non-overlapping files, and each level is about 10 times larger than the one above. A point read checks at most one file per level below L0. Data is rewritten roughly once per level it moves through, so **write amplification is higher** and **space amplification is low**.\n- **Size-tiered** (Cassandra's STCS, RocksDB's *universal* compaction): merge several similar-sized files into one bigger file. **Less rewriting**, but several overlapping files per tier, so **more read and space amplification** (a full merge temporarily needs room for both input and output).\n- Cassandra also offers leveled (LCS), time-window (TWCS, for time-series with TTLs) and, in recent versions, unified (UCS) compaction. The choice is per table and workload-specific.",
    "### Tombstones are not free",
    "A tombstone can only be discarded when compaction is merging into the **oldest** data that could contain that key; otherwise an older value would reappear. Until then it costs space and read time: a range scan over a region full of deletions reads every tombstone. Queue-like access patterns (insert, read once, delete) are a classic LSM anti-pattern for this reason. In a replicated store such as Cassandra there is one more constraint: tombstones must be kept long enough (`gc_grace_seconds`) for repair to propagate the delete to every replica, or a replica that missed the delete can resurrect the data.",
    "### Simplifications in the Go example",
    "The memtable is a Go map sorted at flush time (real engines keep it sorted), SSTables live in memory, there is no log, and compaction merges everything into one file (a single level). It counts SSTable searches and entries written, not milliseconds.",
  ),
  deepDive: md(
    "### Three amplifications",
    "- **Write amplification**: bytes written to storage per byte written by the application. LSM: the WAL plus one rewrite per compaction step. B-tree: a whole page (8 kB in PostgreSQL, 16 kB in InnoDB by default) per dirty page, plus WAL, plus full-page images after checkpoints in PostgreSQL.\n- **Read amplification**: pages or files read per query. B-tree: tree height (a few pages, upper levels cached). LSM: memtable + L0 files + one file per level, reduced by Bloom filters and block caches.\n- **Space amplification**: bytes on disk per byte of live data. LSM: obsolete versions and tombstones until compaction. B-tree: page free space and, in PostgreSQL, dead tuples until VACUUM.",
    "You cannot minimise all three at once; each engine and each compaction strategy picks a point in that triangle.",
    "### Key-value separation",
    "Large values make compaction expensive because every rewrite copies them. The WiscKey design (used by Go's Badger, and as RocksDB's optional *BlobDB*) keeps only keys and pointers in the LSM tree and stores values in a separate log, trading extra garbage collection of the value log for much lower write amplification.",
    "### A sketch of an SSTable",
    fence(`+-----------------------------------------------+
| data block 0: a=1 | b=2 | c=<tombstone> ...   |
| data block 1: k=7 | m=9 | ...                 |
| ...                                           |
| index block: first key of each data block     |
| filter block: Bloom filter over all keys      |
| footer: offsets of index and filter blocks    |
+-----------------------------------------------+`, 'text'),
    "A lookup binary-searches the index block (usually cached) to find one data block, so a hit costs about one block read per SSTable checked.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'B-tree and log-structured storage in one system',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Devices & apps', x: 90, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 250, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Ingest API (Go)', x: 430, y: 300, replicas: 3 },
            { id: 'log', kind: 'kafka', label: 'Event log', x: 610, y: 420, replicas: 3, config: { storage: 'append-only segments' } },
            { id: 'worker', kind: 'worker', label: 'Aggregator', x: 790, y: 420, replicas: 2 },
            { id: 'pg', kind: 'postgres', label: 'Accounts DB (B-tree)', x: 640, y: 170, replicas: 2, config: { engine: 'heap + B-tree indexes, in-place pages' } },
            { id: 'search', kind: 'search', label: 'Search (Lucene segments)', x: 900, y: 250, replicas: 3, config: { engine: 'immutable segments + background merges' } },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'pg', protocol: 'sql', label: 'read-modify-write' },
            { id: 'e4', from: 'api', to: 'log', protocol: 'kafka', async: true, label: 'append events' },
            { id: 'e5', from: 'log', to: 'worker', protocol: 'kafka', async: true },
            { id: 'e6', from: 'worker', to: 'search', protocol: 'http', label: 'bulk index' },
          ],
          flows: [
            {
              id: 'f1', name: 'High-volume event write',
              steps: [
                { edge: 'e1', note: 'A device sends a batch of readings.' },
                { edge: 'e2' },
                { edge: 'e3', note: 'Check the device\'s account: a point lookup in a B-tree, where reads are cheap and predictable.' },
                { edge: 'e4', note: 'The readings are appended to a log: sequential writes, no in-place updates.' },
                { edge: 'e5', note: 'An aggregator consumes the log in order.' },
                { edge: 'e6', note: 'The search engine buffers documents in memory, writes immutable segments and merges them in the background: the same idea as an LSM tree.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Write-heavy, append-mostly data goes to log-structured storage (an event log, a search engine's segments, or an LSM key-value store such as Cassandra or RocksDB). Data that needs in-place updates, constraints and predictable point reads stays in a B-tree database. Many real systems run both.",
    ),
  },
  tradeoffs: md(
    "Neither structure wins everywhere. Measure with your workload.",
    "- **Write-heavy, append-mostly, large volume** (metrics, events, messages): LSM trees turn random writes into sequential ones and compress well because SSTables are immutable and sorted. Cost: compaction uses background I/O and CPU, and can fall behind under sustained load, which raises read latency and disk use.\n- **Read-heavy point lookups and short ranges with strict latency**: B-trees give one predictable root-to-leaf path. LSM point reads are usually fine thanks to Bloom filters and caches, but tail latency is more sensitive to compaction debt.\n- **Leveled vs size-tiered compaction**: leveled for read-heavy or update-heavy tables and tight disk budgets; size-tiered for write-heavy tables where extra disk headroom is acceptable; time-window for time-series that expire by TTL.\n- **Delete-heavy or queue-like patterns** hurt LSM stores (tombstones pile up and slow scans); a B-tree database, or a real queue, may fit better.\n- **Transactions and secondary indexes**: PostgreSQL gives you multi-row ACID transactions and many index types today. Several LSM stores offer only single-partition atomicity, or build transactions on top (CockroachDB on Pebble, MyRocks on RocksDB).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"hash/fnv"
	"sort"
)

// entry is one version of a key. A tombstone records a delete.
type entry struct {
	key, val string
	tomb     bool
}

// bloom is a tiny Bloom filter: 64 bits, 2 hash probes per key.
type bloom [64]bool

func probes(key string) [2]uint32 {
	h := fnv.New32a()
	h.Write([]byte(key))
	x := h.Sum32()
	return [2]uint32{x % 64, (x >> 16) % 64}
}
func (b *bloom) add(k string) {
	for _, p := range probes(k) {
		b[p] = true
	}
}
func (b *bloom) mayContain(k string) bool {
	for _, p := range probes(k) {
		if !b[p] {
			return false // definitely absent
		}
	}
	return true // maybe present
}

// sstable is an immutable, sorted run written once to "disk".
type sstable struct {
	entries []entry
	filter  bloom
}

type LSM struct {
	mem       map[string]entry // memtable (real engines use a skiplist)
	limit     int              // flush when the memtable holds this many keys
	tables    []*sstable       // newest first
	diskReads int              // SSTable searches (each costs at least one page read)
	written   int              // entries written to SSTables (flush + compaction)
}

func (l *LSM) Put(k, v string) { l.write(entry{key: k, val: v}) }
func (l *LSM) Delete(k string) { l.write(entry{key: k, tomb: true}) }

func (l *LSM) write(e entry) {
	// A real engine appends e to its write-ahead log first.
	l.mem[e.key] = e
	if len(l.mem) >= l.limit {
		l.flush()
	}
}

// flush sorts the memtable into a new SSTable and empties the memtable.
func (l *LSM) flush() {
	t := &sstable{}
	for _, e := range l.mem {
		t.entries = append(t.entries, e)
	}
	sort.Slice(t.entries, func(i, j int) bool { return t.entries[i].key < t.entries[j].key })
	for _, e := range t.entries {
		t.filter.add(e.key)
	}
	l.written += len(t.entries)
	l.tables = append([]*sstable{t}, l.tables...)
	l.mem = map[string]entry{}
}

// Get checks the memtable, then SSTables from newest to oldest.
// The first version found wins, even if it is a tombstone.
func (l *LSM) Get(k string) (string, bool) {
	if e, ok := l.mem[k]; ok {
		return e.val, !e.tomb
	}
	for _, t := range l.tables {
		if !t.filter.mayContain(k) {
			continue // Bloom filter: skip this file without reading it
		}
		l.diskReads++
		i := sort.Search(len(t.entries), func(i int) bool { return t.entries[i].key >= k })
		if i < len(t.entries) && t.entries[i].key == k {
			return t.entries[i].val, !t.entries[i].tomb
		}
	}
	return "", false
}

// Compact rewrites all SSTables into one, keeping only the newest version of
// each key. Tombstones can be dropped because no older file remains below.
func (l *LSM) Compact() {
	newest := map[string]entry{}
	for i := len(l.tables) - 1; i >= 0; i-- { // oldest first, newer overwrite
		for _, e := range l.tables[i].entries {
			newest[e.key] = e
		}
	}
	t := &sstable{}
	for _, e := range newest {
		if !e.tomb {
			t.entries = append(t.entries, e)
		}
	}
	sort.Slice(t.entries, func(i, j int) bool { return t.entries[i].key < t.entries[j].key })
	for _, e := range t.entries {
		t.filter.add(e.key)
	}
	l.written += len(t.entries)
	l.tables = []*sstable{t}
}

func (l *LSM) lookup(keys ...string) {
	l.diskReads = 0
	for _, k := range keys {
		v, ok := l.Get(k)
		fmt.Printf("  %s=%q found=%v\\n", k, v, ok)
	}
	fmt.Printf("  SSTables: %d, SSTable searches: %d\\n", len(l.tables), l.diskReads)
}

func main() {
	db := &LSM{mem: map[string]entry{}, limit: 4}
	for i := 1; i <= 8; i++ {
		db.Put(fmt.Sprintf("user%d", i), "v1")
	}
	db.Put("user2", "v2") // update: a newer version, nothing overwritten in place
	db.Delete("user3")    // delete: a tombstone
	db.Put("user9", "v1")
	db.Put("user10", "v1") // 4th key in the memtable: flush

	fmt.Println("before compaction:")
	db.lookup("user1", "user2", "user3", "user42")
	fmt.Println("entries written to disk so far:", db.written)

	db.Compact()
	fmt.Println("after compaction:")
	db.lookup("user1", "user2", "user3", "user42")
	fmt.Println("entries written to disk so far:", db.written)
}`,
    expectedOutput: `before compaction:
  user1="v1" found=true
  user2="v2" found=true
  user3="" found=false
  user42="" found=false
  SSTables: 3, SSTable searches: 3
entries written to disk so far: 12
after compaction:
  user1="v1" found=true
  user2="v2" found=true
  user3="" found=false
  user42="" found=false
  SSTables: 1, SSTable searches: 2
entries written to disk so far: 21`,
  },
  walkthrough: [
    { lines: [10, 36], text: "An `entry` is one version of a key; `tomb` marks a delete. The `bloom` type is a 64-bit Bloom filter with two hash probes from FNV-1a. `mayContain` returns false only if a probed bit is unset: no false negatives, occasional false positives." },
    { lines: [39, 50], text: "An `sstable` is an immutable sorted slice plus its filter. The `LSM` holds the memtable, the flush threshold, SSTables newest-first, and two counters: SSTable searches (read cost) and entries written to SSTables (write amplification)." },
    { lines: [52, 61], text: "`Put` and `Delete` are the same operation: write a version. A delete is a tombstone. When the memtable holds `limit` keys, it is flushed. A real engine would append to its WAL before touching the memtable." },
    { lines: [63, 76], text: "`flush` sorts the memtable once and writes it as a new SSTable at the front of the list. Writing a sorted run sequentially is the whole point: no page is ever updated in place." },
    { lines: [78, 95], text: "`Get` checks the memtable, then SSTables newest to oldest. The Bloom filter skips files that definitely lack the key. Otherwise it binary-searches the file. The first version found wins; a tombstone means \"deleted\" even though an older file still holds `user3=v1`." },
    { lines: [97, 118], text: "`Compact` merges all files, newest version wins, and drops tombstones because the output is the only (bottom) level: no older data remains for the tombstone to hide." },
    { lines: [120, 147], text: "Ten puts and a delete with `limit: 4` produce three SSTables (12 entries written). Before compaction the four lookups do 3 SSTable searches: the filters skipped the rest. After compaction there is one file and 2 searches, but compaction rewrote 9 more entries: 21 entries written to keep 9 live keys. That is write amplification, bought to reduce read amplification." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'data-growth' } },
    instructions: md(
      "Make each structure pay. This lab models the B-tree side; do the LSM side in the Go playground.",
      "1. In the lab, set **Number of indexes** to 2, then 4, and compare **writes per INSERT**. **Expect:** at least one extra leaf page write per index for every insert, plus occasional splits. That is in-place, random write cost.\n2. In the Go example, set `limit: 2` and run. **Expect:** more SSTables and more SSTable searches before compaction: small memtables mean many small files and high read amplification.\n3. Comment out `db.Compact()`, add 20 more `Put`s and then 20 `Delete`s of the same keys. **Expect:** the number of SSTables keeps growing even though no live data was added: tombstones take space and lookups still walk the files until compaction removes them.\n4. Make the Bloom filter useless: change `mayContain` to `return true`. **Expect:** SSTable searches rise to one per file for every missing key (`user42`). That is the read cost Bloom filters exist to avoid.",
      "Takeaway: LSM trees move cost from the write path into background compaction and into reads. When compaction cannot keep up (write stalls in RocksDB, pending compactions in Cassandra), both latency and disk usage climb.",
    ),
  },
  production: md(
    "- **Watch compaction debt.** In RocksDB, watch pending compaction bytes and write stalls (the engine deliberately slows writes when L0 has too many files or compaction falls behind). In Cassandra, `nodetool compactionstats` shows pending tasks. Growing debt means growing read latency and disk usage.\n- **Leave disk headroom.** Compaction writes new files before deleting old ones. Size-tiered compaction in particular can temporarily need space comparable to the data it merges.\n- **Model deletes.** Avoid queue-like insert-then-delete patterns and wide range deletes over hot partitions; prefer TTLs with time-window compaction for expiring time-series.\n- **Tune Bloom filters and caches.** Filter memory is roughly bits-per-key times key count; the block cache holds index and data blocks. Range-heavy workloads benefit from prefix Bloom filters (RocksDB) or a different key design, not bigger filters.\n- **Mind SSD endurance and I/O budget.** Write amplification multiplies the bytes your disks absorb; compaction competes with foreground reads for I/O.\n- **From Go:** if you embed an LSM engine (Pebble, Badger), you own its operations: background compaction goroutines, close on shutdown so the WAL is synced, and backups via the engine's checkpoint or snapshot API, not by copying files while it runs.",
  ),
  mistakes: [
    {
      title: 'Treating a tombstone as "not found here, keep looking"',
      wrong: `for _, t := range tables { // newest first
	if e, ok := t.find(k); ok && !e.tomb {
		return e.val, true
	}
}
return "", false`,
      right: `for _, t := range tables { // newest first
	if e, ok := t.find(k); ok {
		return e.val, !e.tomb // the newest version decides, tombstone or not
	}
}
return "", false`,
      explanation: "If a tombstone is skipped, the search continues into older files and finds the value the delete was supposed to hide: deleted data comes back. The newest version of a key is authoritative, whether it is a value or a tombstone.",
    },
    {
      title: 'Dropping tombstones during a partial compaction',
      explanation: "Merging two recent SSTables and discarding a tombstone is only safe if no *older* file can contain the key. Otherwise the older value resurfaces on the next read. Engines drop tombstones only when compacting into the bottommost level (or when they can prove no older data overlaps), and Cassandra additionally waits `gc_grace_seconds` so replicas that missed the delete can be repaired.",
    },
    {
      title: 'Using an LSM store as a work queue',
      wrong: `INSERT job -> read oldest job -> DELETE job   (thousands per second, same partition)`,
      explanation: "Each delete leaves a tombstone; reading \"the oldest job\" scans over all the tombstones not yet compacted away, so reads slow down as the queue churns. Use a message broker, or a B-tree database with `SELECT ... FOR UPDATE SKIP LOCKED`, for queues.",
    },
    {
      title: 'Expecting a Bloom filter to speed up range scans',
      explanation: "A Bloom filter answers membership for exact keys. A range scan (`WHERE ts BETWEEN ...`) must merge every SSTable whose key range overlaps, regardless of filters. Range-heavy workloads need leveled compaction (fewer overlapping files) or keys designed so that ranges stay within one partition.",
    },
  ],
  bestPractices: [
    "Pick the storage engine from the workload's read/write/delete mix and latency targets, then confirm with a load test on realistic data volumes.",
    "Choose compaction per table: leveled for read- or update-heavy, size-tiered for write-heavy with disk headroom, time-window for expiring time-series.",
    "Design keys so common reads are point lookups or short ranges within one partition; avoid delete-heavy and queue-like patterns.",
    "Monitor compaction backlog, write stalls and disk headroom as first-class health signals.",
    "Remember that the newest version wins: updates and deletes are writes, and storage is reclaimed only by compaction.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: "Three sorted runs, newest first. `get` returns the first version it finds. What does this print?",
      code: `package main

import "fmt"

// tomb marks a deleted key.
const tomb = "<tombstone>"

// get searches runs from newest (index 0) to oldest; the first hit wins.
func get(runs []map[string]string, key string) (string, bool) {
	for _, r := range runs {
		if v, ok := r[key]; ok {
			if v == tomb {
				return "", false
			}
			return v, true
		}
	}
	return "", false
}

func main() {
	runs := []map[string]string{
		{"a": "3", "b": tomb}, // newest
		{"a": "2", "c": "1"},
		{"a": "1", "b": "7"}, // oldest
	}
	for _, k := range []string{"a", "b", "c", "d"} {
		v, ok := get(runs, k)
		fmt.Printf("%s=%q %v\\n", k, v, ok)
	}
}`,
      answer: `a="3" true
b="" false
c="1" true
d="" false`,
      explanation: "`a` is found in the newest run (3), shadowing 2 and 1. `b`'s newest version is a tombstone, so it is deleted even though the oldest run still says 7. `c` exists only in the middle run. `d` is nowhere.",
    },
    {
      kind: 'mcq',
      prompt: "Which statement about Bloom filters in an LSM tree is correct?",
      options: [
        "They can say a key is present when it is not, but never that it is absent when it is present",
        "They can say a key is absent when it is present, so reads must double-check",
        "They make range scans touch only one SSTable",
        "They replace compaction",
      ],
      answer: 0,
      explanation: "A Bloom filter has false positives (an extra, wasted file read) but no false negatives. That is what makes \"definitely not here\" safe to act on. It does not help range scans and does not reduce the number of files; compaction does that.",
    },
    {
      kind: 'mcq',
      prompt: "A team switches a large table from leveled to size-tiered compaction. What should they expect?",
      options: [
        "Lower write amplification, but more overlapping files per read and more temporary disk space",
        "Lower read latency and less disk usage",
        "No change: compaction strategy only affects backups",
        "Tombstones are dropped immediately",
      ],
      answer: 0,
      explanation: "Size-tiered merges similar-sized files less often, so data is rewritten fewer times, but more SSTables overlap a given key and large merges need room for input and output at once. Leveled makes the opposite trade.",
    },
    {
      kind: 'mcq',
      prompt: "Why do LSM engines write to a write-ahead log before inserting into the memtable?",
      options: [
        "The memtable lives in memory; without the log a crash would lose every write since the last flush",
        "The log is how reads find keys",
        "The log makes compaction unnecessary",
        "Bloom filters are built from the log",
      ],
      answer: 0,
      explanation: "The memtable is volatile. The log is replayed on restart to rebuild it, and the log segment is deleted once its memtable has been flushed to an SSTable. Same principle as a database WAL (next module).",
    },
  ],
  exercises: [
    {
      id: 'b3-lsm-flush',
      title: 'Flush a memtable to a sorted run',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "The memtable receives writes in arrival order, several per key. Implement `Flush(writes)` to produce the SSTable contents: **sorted by key**, **one entry per key**, holding the **last** write to that key.",
        "Keep tombstones (`Tomb: true`): an older SSTable may still hold the key, and the tombstone must keep hiding it.",
      ),
      starter: `package main

import "fmt"

// Entry is one key version in a sorted run. Tomb marks a delete (a tombstone).
type Entry struct {
	Key  string
	Val  string
	Tomb bool
}

// Flush turns the memtable's writes (in the order they happened, possibly
// several per key) into a sorted run with exactly one entry per key: the
// LAST write to that key. Tombstones are kept: older runs may still hold
// the key, and the tombstone must hide it.
func Flush(writes []Entry) []Entry {
	// TODO: keep the last write per key, then sort by Key.
	return nil
}

func main() {
	run := Flush([]Entry{{Key: "b", Val: "1"}, {Key: "a", Val: "1"}, {Key: "b", Val: "2"}, {Key: "c", Tomb: true}})
	fmt.Println(run)
}`,
      solution: `package main

import (
	"fmt"
	"slices"
	"strings"
)

// Entry is one key version in a sorted run. Tomb marks a delete (a tombstone).
type Entry struct {
	Key  string
	Val  string
	Tomb bool
}

// Flush turns the memtable's writes (in the order they happened, possibly
// several per key) into a sorted run with exactly one entry per key: the
// LAST write to that key. Tombstones are kept: older runs may still hold
// the key, and the tombstone must hide it.
func Flush(writes []Entry) []Entry {
	latest := map[string]Entry{}
	for _, w := range writes {
		latest[w.Key] = w
	}
	run := make([]Entry, 0, len(latest))
	for _, e := range latest {
		run = append(run, e)
	}
	slices.SortFunc(run, func(a, b Entry) int { return strings.Compare(a.Key, b.Key) })
	return run
}

func main() {
	run := Flush([]Entry{{Key: "b", Val: "1"}, {Key: "a", Val: "1"}, {Key: "b", Val: "2"}, {Key: "c", Tomb: true}})
	fmt.Println(run)
}`,
      hints: [
        "Loop over writes and store each in a map[string]Entry: later writes overwrite earlier ones.",
        "Copy the map's values into a slice; map iteration order is random, so sort afterwards.",
        "slices.SortFunc(run, func(a, b Entry) int { return strings.Compare(a.Key, b.Key) }) sorts by key (add the imports).",
      ],
      check: { type: 'test', testCode: `package main

import (
	"fmt"
	"slices"
	"testing"
)

func TestFlush(t *testing.T) {
	writes := []Entry{
		{Key: "m", Val: "1"}, {Key: "c", Val: "1"}, {Key: "x", Val: "1"},
		{Key: "c", Val: "2"}, {Key: "m", Tomb: true}, {Key: "a", Val: "1"}, {Key: "c", Val: "3"},
	}
	want := []Entry{{Key: "a", Val: "1"}, {Key: "c", Val: "3"}, {Key: "m", Tomb: true}, {Key: "x", Val: "1"}}
	if got := Flush(writes); !slices.Equal(got, want) {
		t.Fatalf("Flush = %v, want %v (sorted, last write per key, tombstones kept)", got, want)
	}
	if got := Flush(nil); len(got) != 0 {
		t.Errorf("Flush(nil) = %v, want empty", got)
	}
	// Many writes: still one entry per key, sorted.
	var many []Entry
	for i := 0; i < 1000; i++ {
		many = append(many, Entry{Key: fmt.Sprintf("k%03d", (i*37)%200), Val: fmt.Sprint(i)})
	}
	got := Flush(many)
	if len(got) != 200 {
		t.Fatalf("Flush(1000 writes over 200 keys) returned %d entries, want 200", len(got))
	}
	for i := 1; i < len(got); i++ {
		if got[i-1].Key >= got[i].Key {
			t.Fatalf("run not strictly sorted at %d: %q then %q", i, got[i-1].Key, got[i].Key)
		}
	}
	if got[0].Key != "k000" || got[0].Val != "800" {
		t.Errorf("k000 = %v, want the last write (Val 800)", got[0])
	}
}` },
      expectedOutputDescription: "`TestFlush` passes: sorted, last write per key, tombstones kept.",
    },
    {
      id: 'b3-lsm-merge',
      title: 'Merge two sorted runs (compaction)',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Compaction is the merge step of merge sort with one twist. Implement `Merge(newer, older, bottom)`: both inputs are sorted with unique keys; return one sorted run.",
        "- When both runs hold a key, keep **only** the version from `newer`.\n- If `bottom` is true the output is the oldest level, so drop tombstones (and, by the rule above, the values they shadow).\n- Do it in one linear pass with two indexes; do not use a map.",
      ),
      starter: `package main

import "fmt"

// Entry is one key version in a sorted run. Tomb marks a delete (a tombstone).
type Entry struct {
	Key  string
	Val  string
	Tomb bool
}

// Merge merges two sorted runs (each with unique keys) into one sorted run.
// When both contain a key, the version from newer wins. If bottom is true the
// result is the oldest data in the store, so tombstones are dropped.
func Merge(newer, older []Entry, bottom bool) []Entry {
	// TODO: walk both runs with two indexes, like the merge step of merge sort.
	return nil
}

func main() {
	newer := []Entry{{Key: "a", Val: "1"}, {Key: "b", Val: "2"}, {Key: "c", Tomb: true}}
	older := []Entry{{Key: "a", Val: "0"}, {Key: "c", Val: "0"}, {Key: "d", Val: "0"}}
	fmt.Println(Merge(newer, older, false))
	fmt.Println(Merge(newer, older, true))
}`,
      solution: `package main

import "fmt"

// Entry is one key version in a sorted run. Tomb marks a delete (a tombstone).
type Entry struct {
	Key  string
	Val  string
	Tomb bool
}

// Merge merges two sorted runs (each with unique keys) into one sorted run.
// When both contain a key, the version from newer wins. If bottom is true the
// result is the oldest data in the store, so tombstones are dropped.
func Merge(newer, older []Entry, bottom bool) []Entry {
	out := make([]Entry, 0, len(newer)+len(older))
	emit := func(e Entry) {
		if bottom && e.Tomb {
			return
		}
		out = append(out, e)
	}
	i, j := 0, 0
	for i < len(newer) && j < len(older) {
		switch {
		case newer[i].Key < older[j].Key:
			emit(newer[i])
			i++
		case newer[i].Key > older[j].Key:
			emit(older[j])
			j++
		default: // same key: the newer version shadows the older one
			emit(newer[i])
			i++
			j++
		}
	}
	for ; i < len(newer); i++ {
		emit(newer[i])
	}
	for ; j < len(older); j++ {
		emit(older[j])
	}
	return out
}

func main() {
	newer := []Entry{{Key: "a", Val: "1"}, {Key: "b", Val: "2"}, {Key: "c", Tomb: true}}
	older := []Entry{{Key: "a", Val: "0"}, {Key: "c", Val: "0"}, {Key: "d", Val: "0"}}
	fmt.Println(Merge(newer, older, false))
	fmt.Println(Merge(newer, older, true))
}`,
      hints: [
        "Keep i into newer and j into older. While both have entries, compare newer[i].Key and older[j].Key.",
        "Smaller key: emit it and advance that index. Equal keys: emit newer[i] and advance both.",
        "After the loop, append what is left of either run. Put the tombstone check in one small emit helper so every path applies it.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"fmt"
	"slices"
	"testing"
)

func TestMerge(t *testing.T) {
	newer := []Entry{{Key: "b", Val: "new"}, {Key: "d", Tomb: true}, {Key: "f", Val: "new"}}
	older := []Entry{{Key: "a", Val: "old"}, {Key: "b", Val: "old"}, {Key: "d", Val: "old"}, {Key: "e", Val: "old"}}
	want := []Entry{{Key: "a", Val: "old"}, {Key: "b", Val: "new"}, {Key: "d", Tomb: true}, {Key: "e", Val: "old"}, {Key: "f", Val: "new"}}
	if got := Merge(newer, older, false); !slices.Equal(got, want) {
		t.Errorf("Merge(bottom=false) = %v\\nwant %v", got, want)
	}
	wantBottom := []Entry{{Key: "a", Val: "old"}, {Key: "b", Val: "new"}, {Key: "e", Val: "old"}, {Key: "f", Val: "new"}}
	if got := Merge(newer, older, true); !slices.Equal(got, wantBottom) {
		t.Errorf("Merge(bottom=true) = %v\\nwant %v (tombstone and the value it hides both gone)", got, wantBottom)
	}
	if got := Merge(nil, older, false); !slices.Equal(got, older) {
		t.Errorf("Merge(nil, older) = %v, want older unchanged", got)
	}
	if got := Merge(newer, nil, false); !slices.Equal(got, newer) {
		t.Errorf("Merge(newer, nil) = %v, want newer unchanged", got)
	}
	// Interleaved larger runs.
	var n, o []Entry
	for i := 0; i < 500; i++ {
		if i%2 == 0 {
			n = append(n, Entry{Key: fmt.Sprintf("k%04d", i), Val: "n"})
		}
		if i%3 == 0 {
			o = append(o, Entry{Key: fmt.Sprintf("k%04d", i), Val: "o"})
		}
	}
	got := Merge(n, o, false)
	if len(got) != 333 { // multiples of 2 or 3 below 500
		t.Fatalf("merged %d entries, want 333", len(got))
	}
	for i := 1; i < len(got); i++ {
		if got[i-1].Key >= got[i].Key {
			t.Fatalf("output not strictly sorted at %d", i)
		}
	}
	for _, e := range got {
		if e.Key == "k0006" && e.Val != "n" {
			t.Errorf("k0006 = %v, the newer run must win", e)
		}
	}
}` },
      expectedOutputDescription: "`TestMerge` passes, including the bottom-level case where the tombstone and the value it hides both disappear.",
    },
  ],
  realWorld: md(
    "- **The LSM tree** was described by O'Neil, Cheng, Gawlick and O'Neil in 1996 ([paper](https://www.cs.umb.edu/~poneil/lsmtree.pdf)). Google's Bigtable popularised memtables and SSTables, and **LevelDB** ([implementation notes](https://github.com/google/leveldb/blob/main/doc/impl.md)) introduced the leveled layout most engines now use.\n- **RocksDB**, Meta's fork of LevelDB, defaults to [leveled compaction](https://github.com/facebook/rocksdb/wiki/Leveled-Compaction) and offers [universal (tiered) compaction](https://github.com/facebook/rocksdb/wiki/Universal-Compaction); its [Bloom filter page](https://github.com/facebook/rocksdb/wiki/RocksDB-Bloom-Filter) documents about 10 bits per key for a 1% false-positive rate. It is embedded in many systems, including MySQL's MyRocks engine.\n- **Apache Cassandra** writes to a commit log and memtable and flushes to SSTables ([storage engine](https://cassandra.apache.org/doc/latest/cassandra/architecture/storage-engine.html)); its [compaction docs](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/compaction/index.html) cover size-tiered, leveled, time-window and unified strategies.\n- **In Go:** CockroachDB replaced RocksDB with [Pebble](https://github.com/cockroachdb/pebble), an LSM engine written in Go; [Badger](https://github.com/dgraph-io/badger) is a Go LSM store that separates keys from values (the WiscKey design).",
  ),
  goConnection: {
    lessons: ['l2-maps', 'l2-slices-package', 'l2-structs', 'l4-goroutines-intro', 'l4-atomics'],
    note: md(
      "The memtable in the example is a Go map sorted at flush time with `sort.Slice` or `slices.SortFunc` (`l2-slices-package`); real engines use an ordered structure so flushes need no sort. SSTables are sorted slices searched with `sort.Search`, the same in-page binary search as the B-tree lesson.",
      "Compaction in a real engine runs in background goroutines (`l4-goroutines-intro`) while the foreground keeps serving reads from an immutable list of files, swapped atomically when a compaction finishes. Pebble and Badger are both readable Go codebases if you want to see production versions.",
    ),
  },
  summary: [
    "An LSM tree buffers writes in a memtable (backed by a WAL), flushes them as immutable sorted SSTables, and merges files in the background.",
    "Reads check the memtable, then SSTables newest to oldest; the first version found wins, and a tombstone means deleted.",
    "Bloom filters skip files that definitely lack a key; they help point reads, not range scans.",
    "Leveled compaction favours reads and space; size-tiered favours writes; both trade write, read and space amplification.",
    "Tombstones linger until compaction reaches the oldest data; delete-heavy and queue-like workloads are a poor fit.",
  ],
  furtherReading: [
    { title: 'The Log-Structured Merge-Tree (O\'Neil et al., 1996)', url: 'https://www.cs.umb.edu/~poneil/lsmtree.pdf', kind: 'spec' },
    { title: 'RocksDB Overview', url: 'https://github.com/facebook/rocksdb/wiki/RocksDB-Overview', kind: 'official' },
    { title: 'RocksDB: Leveled Compaction', url: 'https://github.com/facebook/rocksdb/wiki/Leveled-Compaction', kind: 'official' },
    { title: 'RocksDB: Bloom filters', url: 'https://github.com/facebook/rocksdb/wiki/RocksDB-Bloom-Filter', kind: 'official' },
    { title: 'LevelDB implementation notes', url: 'https://github.com/google/leveldb/blob/main/doc/impl.md', kind: 'repo' },
    { title: 'Apache Cassandra: Compaction', url: 'https://cassandra.apache.org/doc/latest/cassandra/managing/operating/compaction/index.html', kind: 'official' },
  ],
  thinking: {
    model: 'An LSM tree never edits in place: it writes new versions to the end and cleans up later. Writes are cheap appends; the bill is paid by reads that may check several files and by background compaction that rewrites data again and again.',
    questions: [
      'What is the workload mix: write-heavy, point reads, range scans or delete-heavy?',
      'How many files might a read have to consult, and do Bloom filters help for this kind of read?',
      'Which compaction strategy fits: leveled for reads and space, size-tiered for writes?',
      'How long do tombstones survive, and how many will a range scan step over?',
      'Is compaction keeping up with ingest, or is debt building up?',
    ],
    approach: [
      'Trace one write (WAL, memtable, flush, SSTable) and one read (memtable, then newest to oldest files) for your key pattern.',
      'Estimate the three amplifications: bytes written per byte ingested, files read per lookup, space used per live byte.',
      'Choose compaction by which amplification hurts most for this workload.',
      'Watch pending compaction bytes, file counts per level and tombstone counts in production; rising numbers mean reads will slow down.',
    ],
    rulesOfThumb: [
      'High write throughput and point reads: LSM is a strong fit. Read-mostly with many range scans: a B-tree is often simpler.',
      'Bloom filters help point lookups for missing keys; they do nothing for range scans.',
      'Queue-like insert-then-delete workloads leave piles of tombstones; use a real queue instead.',
      'A tombstone can only be dropped when compaction has reached every older file that might hold the key.',
    ],
    misconceptions: [
      { myth: 'A delete in an LSM store frees space immediately.', reality: 'It writes a tombstone that takes space and slows scans until compaction removes both it and the older values.' },
    ],
    models: ['read-write-ratio', 'name-the-tradeoff', 'first-principles-physics'],
  },
}
