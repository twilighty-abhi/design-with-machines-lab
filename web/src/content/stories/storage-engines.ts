import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const app = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: -10, y: -5, label: 'trackd', sub: 'Go parcel tracker', go: 'http.Server', load: 0.4, ...extra,
})
const pool = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'cache', x: 0, y: -5, label: 'Buffer pool', sub: '8 KB pages in RAM', load: 0.5, ...extra,
})
const data = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 0, y: 5, label: 'Data file', sub: 'pages on disk', ...extra,
})
const wal = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'log', x: -10, y: 5, label: 'Write-ahead log', sub: 'append-only file', ...extra,
})
const btree = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'index', x: 8, y: -1, label: 'B-tree', sub: 'root → leaf: 3 hops', ...extra,
})
const mem = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'kv', x: 0, y: -5, label: 'Memtable', sub: 'sorted, in RAM', load: 0.4, ...extra,
})
const sst = (x: number, label: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'storage', x, y: 4, label, sub: 'sorted, immutable', ...extra,
})

const pageLinks: Record<string, SceneLink> = {
  ap: { from: 'app', to: 'pool', label: 'change page' },
  aw: { from: 'app', to: 'wal', label: 'append' },
  pd: { from: 'pool', to: 'data', style: 'dashed', label: 'flush later' },
}
const pageScene = (p: Partial<SceneEntity> = {}, w: Partial<SceneEntity> = {}, d: Partial<SceneEntity> = {}, flush = 0.4): Scene => ({
  entities: { app: app(), pool: pool(p), wal: wal(w), data: data(d) },
  links: pageLinks,
  flows: [
    { route: ['aw'], kind: 'write', rate: 2.5, back: true },
    { route: ['ap'], kind: 'write', rate: 2.5 },
    { route: ['pd'], kind: 'heavy', rate: flush },
  ],
})

const lsmLinks: Record<string, SceneLink> = {
  aw: { from: 'app', to: 'wal', label: 'append' },
  am: { from: 'app', to: 'mem', label: 'insert' },
  m3: { from: 'mem', to: 't3', label: 'flush' },
  t32: { from: 't3', to: 't2' },
  t21: { from: 't2', to: 't1' },
}
const lsmEntities = (t3: Partial<SceneEntity> = {}, t2: Partial<SceneEntity> = {}, t1: Partial<SceneEntity> = {}) => ({
  app: app({ load: 0.45 }),
  wal: wal(),
  mem: mem(),
  t3: sst(-1, 'SSTable 3 (new)', t3),
  t2: sst(4, 'SSTable 2', t2),
  t1: sst(9, 'SSTable 1 (old)', t1),
})

export const story: Story = {
  id: 'storage-engines',
  part: 'data',
  title: 'Storage Engines',
  summary: 'B-trees update in place, LSM trees append and merge: two ways to put data on a disk.',
  minutes: 12,
  level: 'advanced',
  metrics: [
    { id: 'safe', label: 'Survives a crash', unit: 'none', good: 'high' },
    { id: 'wps', label: 'Writes', unit: 'rps', good: 'high' },
    { id: 'wamp', label: 'Write amplification', unit: 'none', good: 'low' },
    { id: 'reads', label: 'Disk reads per lookup', unit: 'none', good: 'low' },
  ],
  legend: [
    { kind: 'write', label: 'write / log record' },
    { kind: 'req', label: 'lookup' },
    'res',
    { kind: 'heavy', label: 'page or file flush' },
    { kind: 'slow', label: 'disk page read' },
    'fail',
  ],
  goals: [
    { text: 'Why an acknowledged write needs a write-ahead log and fsync', step: 2 },
    { text: 'Group commit, the durability dial and checkpoints', step: 3 },
    { text: 'How a B-tree engine reads and updates pages in place', step: 5 },
    { text: 'LSM trees: memtable, SSTables, Bloom filters and compaction', step: 7 },
    { text: 'Read, write and space amplification as the way to compare engines', step: 10 },
    { text: 'Row stores for the app, column stores for analytics', step: 11 },
  ],
  steps: [
    {
      short: 'RAM and disk',
      chapter: 'setup',
      title: 'Fast memory, slow but safe disk',
      body: [
        'Our Go service `trackd` records every scan of every parcel. Under it sits a database, and inside that database is a **storage engine**: the code that decides which bytes live in memory, which live on disk, and when they move.',
        'Memory is fast and forgets everything when the process stops. Disk keeps data through a crash, but a write is only really safe once the device confirms it with an `fsync`, which is far slower than touching RAM.',
        'The engine keeps tables in fixed-size **pages** (8 KB here). Recently used pages stay in a **buffer pool** in RAM; the rest are read from the data file when needed.',
      ],
      callout: { kind: 'insight', text: 'Every engine design is an answer to one question: how do we get memory speed without losing what we promised to keep?' },
      metrics: { safe: '?', wps: '—', wamp: '—', reads: '—' },
      scene: {
        entities: { app: app(), pool: pool(), data: data() },
        links: { ap: pageLinks.ap, pd: { from: 'pool', to: 'data', label: 'load page' } },
        flows: [
          { route: ['ap'], kind: 'req', rate: 2, back: true },
          { route: ['pd'], kind: 'slow', rate: 0.5 },
        ],
      },
    },
    {
      short: 'Lost writes',
      chapter: 'problem',
      title: 'Acknowledge first, save later',
      predict: {
        question: 'The engine replies "done" as soon as RAM changes and copies pages to disk every few seconds. The power fails. What is left on disk?',
        hint: 'Think about the writes since the last copy, and the page that was being written at that moment.',
      },
      body: [
        'The quickest engine changes the page in RAM, tells `trackd` "done" and copies dirty pages to disk every few seconds. It handles hundreds of thousands of writes a second.',
        'Then the host loses power. Every scan since the last copy is gone, even though customers already saw "Delivered". One page was halfway through being written when the power died, so it is now half old and half new: a **torn page**.',
      ],
      callout: { kind: 'warn', text: 'A database that says "saved" must still have the data after a crash. That promise is the D in ACID: **durability**.' },
      changes: ['~ Reply as soon as RAM is updated', '− Power loss: seconds of acknowledged writes gone', '− One torn page in the data file'],
      metrics: { safe: 'no', wps: 400000, wamp: '—', reads: '—' },
      scene: {
        entities: {
          app: app({ load: 0.7 }),
          pool: pool({ state: 'down', load: 0, tags: [{ text: 'power lost', tone: 'red', icon: 'zap' }] }),
          data: data({ state: 'slow', tags: [{ text: 'torn page', tone: 'red', icon: 'alert' }] }),
        },
        links: { ap: { ...pageLinks.ap, fail: 0.6 }, pd: { from: 'pool', to: 'data', style: 'cut' } },
        flows: [{ route: ['ap'], kind: 'write', rate: 3 }],
      },
    },
    {
      short: 'Log first',
      chapter: 'solution',
      title: 'The write-ahead log',
      body: [
        'Writing the whole 8 KB page to its spot on disk before every reply would be safe, and very slow. Instead the engine writes a small record that describes the change ("parcel 7731: status = delivered") to the end of a **write-ahead log** (WAL), calls `fsync`, and only then replies.',
        'Appending to one file is the cheapest kind of disk write. The page itself changes in RAM and is flushed later. After a crash the engine replays the log from a known point and rebuilds every change it acknowledged.',
        'Two production details matter. If `fsync` returns an error, do not retry and carry on: the operating system may already have dropped the unsaved data, so PostgreSQL, for example, treats it as a crash and recovers from the log. And the device must keep its promise: a drive with a volatile write cache and no power-loss protection can confirm a write it has not stored. Use server-grade disks, or test with a power-pull before trusting them.',
      ],
      callout: { kind: 'insight', text: 'The log is the source of truth. The data file is a summary of the log that is faster to read.' },
      changes: ['+ Write-ahead log', '~ Reply only after the log record is fsynced', '~ Pages flushed in the background'],
      metrics: { safe: 'yes', wps: 5000, wamp: '≈ 2×', reads: '1' },
      scene: pageScene({}, { tags: [{ text: 'fsync per commit', icon: 'lock' }] }),
      go: {
        code: `type WAL struct{ f *os.File }

// Append returns only when rec is on the device.
func (w *WAL) Append(rec []byte) error {
	var hdr [8]byte
	binary.LittleEndian.PutUint32(hdr[0:4], uint32(len(rec)))
	binary.LittleEndian.PutUint32(hdr[4:8], crc32.ChecksumIEEE(rec))
	if _, err := w.f.Write(append(hdr[:], rec...)); err != nil {
		return err
	}
	return w.f.Sync() // not just the OS page cache
}`,
        caption: 'A length and a checksum let recovery stop cleanly at a half-written last record. `Sync` is what turns "written" into "durable".',
        lesson: 'b3-tx-wal-durability',
      },
    },
    {
      short: 'Group commit',
      chapter: 'tradeoff',
      title: 'How sure should "saved" be?',
      body: [
        'One `fsync` per commit caps us at a few thousand commits a second on this disk. **Group commit** lifts the cap without weakening anything: commits that arrive while a sync is running wait and share the next one.',
        'Past that is a dial. Many databases can sync on a timer instead of on every commit, for example PostgreSQL with `synchronous_commit = off`. Throughput jumps, and a crash can lose the last fraction of a second of acknowledged writes. The data stays consistent; it is just slightly older.',
      ],
      callout: { kind: 'tip', text: 'Know where every store you run has its dial set, including caches and queues that write to disk.' },
      changes: ['+ Group commit: one fsync per batch', '~ Writes 5k/s → 60k/s', '~ Still durable on every acknowledged write'],
      metrics: { safe: 'yes', wps: 60000, wamp: '≈ 2×', reads: '1' },
      scene: pageScene({}, { tags: [{ text: '1 fsync per batch', tone: 'green', icon: 'layers' }] }),
      go: {
        code: `type commit struct {
	rec  []byte
	done chan error
}

func (w *WAL) loop(in <-chan commit) {
	for c := range in {
		batch := []commit{c}
	more:
		for len(batch) < 256 {
			select {
			case c := <-in:
				batch = append(batch, c)
			default:
				break more
			}
		}
		err := w.writeAndSync(batch) // one Write, one Sync
		for _, c := range batch {
			c.done <- err
		}
	}
}`,
        caption: 'One goroutine owns the file. Callers send a record and wait on `done`; everyone who queued during the last sync shares the next one.',
        lesson: 'l4-buffered-channels',
      },
    },
    {
      short: 'Checkpoint',
      chapter: 'technique',
      title: 'Checkpoints keep the log short',
      body: [
        'A log that grows for ever means a recovery that replays for ever. So every few minutes the engine runs a **checkpoint**: it writes all dirty pages to the data file, records "everything before this point is in the pages", and recycles older log segments.',
        'Recovery now replays only what came after the last checkpoint. To repair torn pages, engines keep a clean copy somewhere: PostgreSQL logs a full image of a page the first time it changes after a checkpoint, and InnoDB writes pages to a doublewrite area first.',
      ],
      callout: { kind: 'warn', text: 'A checkpoint is a burst of scattered page writes. If it cannot be spread out, you see it as latency spikes every few minutes.' },
      changes: ['+ Checkpoint every few minutes', '~ Dirty pages flushed in bulk', '~ Old log segments recycled'],
      metrics: { safe: 'yes', wps: 60000, wamp: '≈ 2×', reads: '1' },
      scene: pageScene(
        { load: 0.35, tags: [{ text: 'flushing dirty pages', tone: 'amber', icon: 'refresh' }] },
        { tags: [{ text: 'trimmed to checkpoint', icon: 'check' }] },
        { tags: [{ text: 'checkpoint', icon: 'flag' }] },
        1.4,
      ),
    },
    {
      short: 'B-tree',
      chapter: 'technique',
      title: 'B-trees: one home for every row',
      body: [
        'This is the classic design used by PostgreSQL, MySQL InnoDB and SQLite. Pages are organised as a **B-tree**: a root page points to inner pages, which point to leaf pages that hold the rows (or pointers to them). A table of a billion rows is only three or four levels deep.',
        'A lookup walks root → inner → leaf, and the upper levels are almost always in the buffer pool, so it usually costs at most one disk read. Neighbouring keys sit in neighbouring leaves, so range scans are cheap. A write finds the row\'s page and changes it **in place**; a full page splits in two.',
      ],
      callout: { kind: 'insight', text: 'B-trees pay at write time, by finding the right page, so that reads stay short and predictable.' },
      changes: ['+ B-tree index over the pages', '~ Lookups: about one disk read', '~ Updates change pages in place'],
      metrics: { safe: 'yes', wps: 60000, wamp: '≈ 2×', reads: '≤ 1' },
      scene: {
        entities: { app: app(), pool: pool(), wal: wal(), data: data({ sub: 'leaf pages' }), btree: btree() },
        links: {
          ap: { from: 'app', to: 'pool', label: 'lookup' },
          aw: pageLinks.aw,
          pb: { from: 'pool', to: 'btree', label: 'walk the tree' },
          bd: { from: 'btree', to: 'data', label: 'leaf' },
        },
        flows: [
          { route: ['ap', 'pb'], kind: 'req', rate: 2, back: true },
          { route: ['bd'], kind: 'slow', rate: 0.4 },
          { route: ['aw'], kind: 'write', rate: 1.5, back: true },
        ],
      },
    },
    {
      short: 'Write flood',
      chapter: 'problem',
      title: 'Case: a flood of small writes',
      predict: {
        question: '150,000 small writes a second, each to a different parcel. Which falls behind first: the append-only log or the page writes?',
        hint: 'One is a sequential append; the other writes a whole 8 KB page to a random spot.',
      },
      body: [
        'Peak season: 150,000 scans a second, each touching a different parcel, so each lands on a different page. The log keeps up because it only appends. The pages do not: each dirty page must eventually be written back whole, to its own random spot.',
        'This is **write amplification**: the bytes the disk writes divided by the bytes you asked to store. A 120-byte scan that costs a log record plus a full 8 KB page write can be amplified many tens of times.',
      ],
      callout: { kind: 'warn', text: 'With random keys, a B-tree engine\'s write speed is capped by random page writes, not by the log.' },
      changes: ['~ 150k small writes/s on random keys', '~ Buffer pool full of dirty pages', '− Checkpoints fall behind'],
      metrics: { safe: 'yes', wps: 25000, wamp: '≈ 60×', reads: '≤ 1' },
      scene: pageScene(
        { load: 0.98, state: 'hot', tags: [{ text: 'dirty pages', tone: 'red', icon: 'alert' }] },
        { tags: [{ text: 'keeping up', tone: 'green', icon: 'check' }] },
        { state: 'hot', tags: [{ text: 'random writes', tone: 'red', icon: 'activity' }] },
        3,
      ),
    },
    {
      short: 'LSM tree',
      chapter: 'solution',
      title: 'LSM trees: never update in place',
      body: [
        'A **log-structured merge tree** drops the idea that a row has one home. A write goes to the WAL and into the **memtable**, a sorted structure in RAM. Nothing on disk is looked up or changed.',
        'When the memtable reaches its size limit it is written out in one sequential pass as an **SSTable** (sorted string table), an immutable sorted file, and a fresh memtable starts. An update is just a newer entry for the same key; a delete writes a marker called a **tombstone**. RocksDB, LevelDB, Cassandra and ScyllaDB work this way.',
      ],
      callout: { kind: 'insight', text: 'Every disk write is now sequential, so the same disk absorbs far more writes.' },
      changes: ['− In-place page updates', '+ Memtable in RAM', '+ Flushes to immutable SSTables', '~ Writes 25k/s → 150k/s'],
      metrics: { safe: 'yes', wps: 150000, wamp: '≈ 1× so far', reads: '?' },
      scene: {
        entities: lsmEntities({ state: 'new' }),
        links: lsmLinks,
        flows: [
          { route: ['aw'], kind: 'write', rate: 3, back: true },
          { route: ['am'], kind: 'write', rate: 3 },
          { route: ['m3'], kind: 'heavy', rate: 0.4 },
        ],
      },
    },
    {
      short: 'Read path',
      chapter: 'technique',
      title: 'Finding a key in many files',
      predict: {
        question: 'There are a memtable and three SSTables. How many places must a lookup check for a key that was never written?',
        hint: 'Nothing tells the engine the key is absent until it has looked everywhere, unless each file carries a summary.',
      },
      body: [
        'Reads are now the hard part. The newest value might be in the memtable or in any SSTable, so a lookup checks newest to oldest and stops at the first hit. A key that does not exist would cost a search of every file: that is **read amplification**.',
        'Two tricks fix most of it. Each SSTable carries a **Bloom filter** that can say "definitely not here" without a disk read, and a small sparse index that points to the block where a key would be. Most lookups touch one file.',
      ],
      callout: { kind: 'tip', text: 'A Bloom filter can say "maybe" when the answer is no, but never "no" when the answer is yes. A wrong "maybe" costs one wasted read.' },
      changes: ['+ Bloom filter per SSTable', '+ Sparse block index per SSTable', '~ Disk reads per lookup 3 → about 1'],
      metrics: { safe: 'yes', wps: 150000, wamp: '≈ 1× so far', reads: '≈ 1' },
      scene: {
        entities: lsmEntities(
          { label: 'SSTable 3', tags: [{ text: 'bloom: no', tone: 'gray', icon: 'filter' }] },
          { tags: [{ text: 'bloom: maybe', tone: 'amber', icon: 'filter' }] },
        ),
        links: lsmLinks,
        flows: [
          { route: ['am', 'm3', 't32'], kind: 'req', rate: 1.2, back: true, speed: 0.8 },
          { route: ['aw'], kind: 'write', rate: 2, back: true },
        ],
      },
      go: {
        code: `func (db *LSM) Get(key string) ([]byte, bool) {
	if e, ok := db.mem.Get(key); ok {
		return e.value, !e.tombstone
	}
	// Newest table first: a newer entry hides older ones.
	for _, t := range slices.Backward(db.tables) {
		if !t.bloom.MayContain(key) {
			continue // definitely absent: no disk read
		}
		if e, ok := t.Get(key); ok {
			return e.value, !e.tombstone
		}
	}
	return nil, false
}`,
        caption: 'The read path in a few lines: memtable, then tables from newest to oldest, skipping any table whose filter rules the key out. A tombstone counts as "found, and deleted".',
        lesson: 'b3-idx-lsm-trees',
      },
    },
    {
      short: 'Compaction',
      chapter: 'technique',
      title: 'Compaction pays the bill later',
      body: [
        'SSTables pile up, full of overwritten values and tombstones. A background **compaction** merges several sorted files into one, keeping only the newest entry per key, then deletes the inputs. Merging sorted files is a sequential streaming pass, the same idea as merge sort.',
        'Compaction keeps reads fast and frees disk space. It is also where an LSM tree pays its write amplification: each byte is rewritten several times as it moves through levels, and compaction competes with live traffic for disk bandwidth.',
        'Operate it with numbers: pending compaction bytes, the count of newest-level files, and write stalls. RocksDB, for example, deliberately slows and then stops writes when too many unmerged files pile up, so a compaction backlog shows up as sudden write latency. Rate-limit compaction I/O so it cannot starve live reads, and keep disk headroom for the temporary copies a merge needs.',
      ],
      callout: { kind: 'warn', text: 'If writes outrun compaction, files accumulate, reads slow down and the disk fills. Watch the compaction backlog first.' },
      changes: ['+ Background compaction', '~ Three SSTables merged into one', '~ Overwritten values and old tombstones dropped'],
      metrics: { safe: 'yes', wps: 150000, wamp: '≈ 10×', reads: '≈ 1' },
      scene: {
        entities: {
          ...lsmEntities(
            { label: 'SSTable 3', state: 'ghost', tags: [{ text: 'merging', tone: 'amber', icon: 'merge' }] },
            { state: 'ghost', tags: [{ text: 'merging', tone: 'amber', icon: 'merge' }] },
            { state: 'ghost', tags: [{ text: 'merging', tone: 'amber', icon: 'merge' }] },
          ),
          l1: { kind: 'storage', x: 4, y: 10, label: 'Level 1 SSTable', sub: 'newest value per key', state: 'new' },
        },
        links: {
          aw: lsmLinks.aw,
          am: lsmLinks.am,
          m3: lsmLinks.m3,
          c3: { from: 't3', to: 'l1', via: [[-1, 10]] },
          c2: { from: 't2', to: 'l1' },
          c1: { from: 't1', to: 'l1', via: [[9, 10]] },
        },
        flows: [
          { route: ['aw'], kind: 'write', rate: 2, back: true },
          { route: ['am'], kind: 'write', rate: 2 },
          { route: [['c3', 'c2', 'c1']], pick: 'rr', kind: 'heavy', rate: 1.2 },
        ],
      },
    },
    {
      short: 'Choose',
      chapter: 'tradeoff',
      title: 'Three amplifications, two engines',
      body: [
        'Compare engines by what they amplify. **Write**: disk bytes written per byte stored. **Read**: disk reads per lookup. **Space**: disk used per byte of live data. No engine minimises all three.',
        '| | B-tree | LSM tree |\n|---|---|---|\n| Writes | random page writes | sequential flushes + compaction |\n| Point reads | about one page | memtable + filters, usually one file |\n| Range scans | neighbouring leaves | merge across files |\n| Space | half-empty pages after splits | old versions until compacted |',
        'Read-heavy with updates and ranges: a B-tree is a fine default. Write-heavy with mostly appends or new keys: look at an LSM engine. Measure with your own data before deciding.',
      ],
      callout: { kind: 'tip', text: 'Benchmark with your real key pattern and value sizes, and run long enough for compaction or checkpoints to reach a steady state. A ten-minute test flatters every engine.' },
      changes: ['~ Same app, both engine shapes side by side'],
      metrics: { safe: 'yes', wps: '25k vs 150k', wamp: '60× vs 10×', reads: '≤ 1 vs ≈ 1' },
      scene: {
        entities: {
          app: app({ x: 0, y: -6 }),
          data: data({ x: -6, y: 3, label: 'B-tree engine', sub: 'pages, in place' }),
          mem: mem({ x: 6, y: -1, label: 'LSM memtable' }),
          l1: { kind: 'storage', x: 6, y: 5, label: 'SSTables', sub: 'append, then merge' },
        },
        links: {
          ad: { from: 'app', to: 'data', label: 'reads' },
          am: { from: 'app', to: 'mem', label: 'writes' },
          ml: { from: 'mem', to: 'l1', label: 'flush' },
        },
        flows: [
          { route: ['ad'], kind: 'req', rate: 2, back: true },
          { route: ['am'], kind: 'write', rate: 3 },
          { route: ['ml'], kind: 'heavy', rate: 0.5 },
        ],
      },
    },
    {
      short: 'Columns',
      chapter: 'case',
      title: 'Case: one report, two billion scans',
      predict: {
        question: 'A report needs 2 of the 40 fields in every scan record, across two billion rows. How much of the table does a row store have to read?',
      },
      body: [
        'Finance wants "parcels delivered per depot, per day, last year". That touches 2 of the 40 fields in a scan record, across two billion rows. A row store keeps each record together on a page, so it reads every page, all 40 fields, to use 2.',
        'A **column store** keeps each column in its own files. The report reads only the `depot` and `day` columns. Values in one column look alike (the same depot id thousands of times in a row), so run-length and dictionary encoding shrink them many times over, and the engine scans them in tight batches that suit CPU caches.',
        'The price: storing one record touches every column file, so column stores batch their inserts and are poor at "update parcel 7731". Keep `trackd` on a row store, and copy the data on a schedule or as a stream into a column store (ClickHouse, DuckDB or Parquet files, for example) for analytics.',
      ],
      callout: { kind: 'insight', text: 'Rows answer "everything about one thing". Columns answer "one thing about everything".' },
      changes: ['+ Column store for analytics', '+ Nightly copy from the row store', '~ Report reads 2 of 40 columns', '~ trackd keeps its row store'],
      metrics: { safe: 'yes', wps: 150000, wamp: '≈ 10×', reads: '2 of 40 cols' },
      scene: {
        entities: {
          app: app(),
          data: data({ x: -8, y: 4, label: 'Row store', sub: 'whole records per page' }),
          report: { kind: 'server', x: 0, y: -7, label: 'Report job', sub: 'Go, nightly', go: 'database/sql', load: 0.3 },
          c1: { kind: 'storage', x: 7, y: -3, label: 'depot column', sub: 'compressed', tags: [{ text: 'read', tone: 'green', icon: 'check' }] },
          c2: { kind: 'storage', x: 7, y: 3, label: 'day column', sub: 'compressed', tags: [{ text: 'read', tone: 'green', icon: 'check' }] },
          c3: { kind: 'storage', x: 7, y: 9, label: '38 other columns', sub: 'never opened', state: 'ghost', tags: [{ text: 'skipped', tone: 'gray', icon: 'ban' }] },
        },
        links: {
          ad: { from: 'app', to: 'data', label: 'writes' },
          dc: { from: 'data', to: 'c3', style: 'dashed', label: 'copy nightly' },
          rc1: { from: 'report', to: 'c1', label: 'scan' },
          rc2: { from: 'report', to: 'c2', label: 'scan' },
        },
        flows: [
          { route: ['ad'], kind: 'write', rate: 2 },
          { route: ['dc'], kind: 'heavy', rate: 0.4 },
          { route: ['rc1'], kind: 'req', rate: 1, back: true },
          { route: ['rc2'], kind: 'req', rate: 1, back: true },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Durability starts with the write-ahead log: append, `fsync`, then reply, with group commit to share the cost and checkpoints to keep recovery short. A B-tree engine gives every row one page and updates it in place, which makes reads cheap and random writes expensive. An LSM engine buffers writes in a memtable, flushes immutable SSTables and compacts them later, which makes writes cheap and needs Bloom filters to keep reads fast. For analytics over many rows, a column store reads only the columns a query needs.',
        'One machine can only hold so much data. Next, copy it to more machines in **Replication**.',
      ],
      metrics: { safe: 'yes', wps: 150000, wamp: '≈ 10×', reads: '≈ 1' },
      scene: {
        entities: lsmEntities({ label: 'SSTable 3' }),
        links: lsmLinks,
        flows: [
          { route: ['aw'], kind: 'write', rate: 2.5, back: true },
          { route: ['am'], kind: 'write', rate: 2.5 },
          { route: ['m3'], kind: 'heavy', rate: 0.4 },
        ],
      },
    },
  ],
  lessons: ['b3-tx-wal-durability', 'b3-exec-storage-pages', 'b3-db-indexes-btree', 'b3-idx-lsm-trees', 'l3-io-safe-writes'],
  goTakeaway:
    'In Go, durability is an explicit call: `(*os.File).Sync` after the write, and an error from it means the data may not be on disk. A WAL is a length-prefixed, checksummed record format written with `encoding/binary` and `hash/crc32`; group commit is a single goroutine that owns the file and drains a channel of pending records. Embedded engines you can use from Go, such as SQLite drivers or pure-Go LSM stores, make the same trade-offs, so read their sync settings before trusting "saved".',
  modelNote: 'A conceptual model: throughput and amplification numbers are illustrative for one ordinary SSD, page and file counts are tiny, and flushes, checkpoints and compaction are shown far faster than real.',
  thinking: {
    model: 'A storage engine is a promise ("saved means saved") plus a bet about your workload. The write-ahead log keeps the promise; the B-tree or LSM choice is the bet on whether reads or writes dominate.',
    questions: [
      'What exactly has happened when the database says "saved": RAM, OS cache, or the device?',
      'Is the workload mostly reads, mostly writes, or both, and are keys random or in order?',
      'Are queries point lookups, short ranges, or scans over many rows and few columns?',
      'Which amplification hurts most here: write, read or space?',
      'What does recovery replay after a crash, and how long does that take?',
    ],
    approach: [
      'Follow one write from the API call to the disk and mark the moment it becomes durable.',
      'Estimate the write rate and how random the keys are; that decides whether page writes or appends are the bottleneck.',
      'List the main read shapes (point, range, analytic scan) and check each against the engine.',
      'Pick the default (a B-tree database for most apps) and only switch when a measured amplification says so.',
      'Name the background work (checkpoints or compaction) and the metric that shows it falling behind.',
    ],
    rulesOfThumb: [
      'Sequential appends are cheap; random page writes are expensive. Most engine designs follow from that.',
      'A B-tree relational database is the right default for app data until write volume proves otherwise.',
      'Analytics over many rows wants a column store, not a bigger row store.',
      'Every "it is fast" claim should name its durability setting; sync-on-timer can lose the last moments of writes.',
    ],
    misconceptions: [
      { myth: 'A write is saved once `Write` returns.', reality: 'It is in the OS page cache. Only a successful `fsync` (`(*os.File).Sync` in Go) means it is on the device.' },
      { myth: 'LSM trees are simply faster than B-trees.', reality: 'They move cost from write time to compaction and reads. Which is faster depends on the workload.' },
    ],
    models: ['read-write-ratio', 'name-the-tradeoff', 'what-if-it-fails'],
  },
}
