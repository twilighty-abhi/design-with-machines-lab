import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const api = (n: 1 | 2, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: n === 1 ? -6 : 7, y: n === 1 ? -4 : -6, label: `orders-api ${n}`, sub: 'Go service', go: 'http.Server', load: 0.4, ...extra,
})
const shard = (n: 1 | 2, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'shard', x: n === 1 ? -6 : 6, y: 3, label: `orders shard ${n}`, sub: 'PostgreSQL', load: 0.4, ...extra,
})
const apis = (a: Partial<SceneEntity> = {}, b: Partial<SceneEntity> = {}) => ({ api1: api(1, a), api2: api(2, b) })
const shards = (a: Partial<SceneEntity> = {}, b: Partial<SceneEntity> = {}) => ({ s1: shard(1, a), s2: shard(2, b) })
const shardLinks: Record<string, SceneLink> = {
  w1: { from: 'api1', to: 's1', label: 'INSERT' },
  w2: { from: 'api2', to: 's2', label: 'INSERT' },
}
const inserts = (rate = 1.5) => [
  { route: ['w1'], kind: 'write' as const, rate, back: true },
  { route: ['w2'], kind: 'write' as const, rate, back: true },
]
const local = (tag1?: string, tag2?: string, extra: Partial<SceneEntity> = {}): Scene => ({
  entities: {
    ...apis(
      { tags: tag1 ? [{ text: tag1, icon: 'id' }] : undefined, ...extra },
      { tags: tag2 ? [{ text: tag2, icon: 'id' }] : undefined, ...extra },
    ),
    ...shards(),
  },
  links: shardLinks,
  flows: inserts(),
})

export const story: Story = {
  id: 'unique-ids',
  part: 'data',
  title: 'Unique IDs at Scale',
  summary: 'Auto-increment breaks across machines: UUIDs, ranges and time-ordered IDs that sort.',
  minutes: 9,
  level: 'intermediate',
  metrics: [
    { id: 'dupes', label: 'Duplicate IDs', unit: 'count', good: 'low' },
    { id: 'calls', label: 'Network calls per ID', unit: 'none', good: 'low' },
    { id: 'size', label: 'ID size', unit: 'none', good: 'low' },
    { id: 'sorted', label: 'Sorts by creation', unit: 'none', good: 'high' },
  ],
  legend: [{ kind: 'write', label: 'insert' }, 'res', { kind: 'req', label: 'request' }, { kind: 'mine', label: 'the ID we follow' }, { kind: 'heavy', label: 'cold page read' }, 'fail'],
  goals: [
    { text: 'Why per-database counters collide after sharding', step: 1 },
    { text: 'Central allocators and leased ranges', step: 2 },
    { text: 'UUIDv4 and what random keys do to a B-tree', step: 4 },
    { text: 'Time-ordered IDs: UUIDv7 and Snowflake-style layouts', step: 6 },
    { text: 'Clocks that step back, and what IDs reveal', step: 8 },
    { text: 'Choosing an ID by its job, and the traps of changing it later', step: 10 },
  ],
  steps: [
    {
      short: 'One counter',
      chapter: 'setup',
      title: 'A counter in one database',
      body: [
        'Every order needs an ID that is unique for ever: other tables reference it, it appears in URLs and emails, support reads it aloud. With one PostgreSQL database this is free. A `bigserial` column hands out 5001, 5002, 5003…',
        'A counter gives us three gifts: uniqueness, a small 8-byte key, and IDs that sort in creation order. Watch which gifts each alternative keeps.',
      ],
      callout: { kind: 'insight', text: 'Counters are only unique *inside* the database that owns them.' },
      metrics: { dupes: 0, calls: 'none', size: '8 bytes', sorted: 'yes' },
      scene: {
        entities: { ...apis(), db: { kind: 'db', x: 0, y: 3, label: 'orders', sub: 'bigserial id', load: 0.5, tags: [{ text: 'next: 5004', icon: 'id' }] } },
        links: { w1: { from: 'api1', to: 'db' }, w2: { from: 'api2', to: 'db' } },
        flows: inserts(),
      },
    },
    {
      short: 'Collision',
      chapter: 'problem',
      predict: { question: 'The orders table is split across two shards, each with its own bigserial counter. What happens to the next order on each shard?', hint: 'Each counter only knows about its own database.' },
      title: 'Two shards, two order 5001s',
      body: [
        'The orders table is sharded. Each shard is its own database with its own counter, and both just issued 5001. Two different orders now share one ID.',
        'A link to `/orders/5001`, a refund, a cache entry: each could mean either order. And the day shards are merged or rebalanced, rows collide outright.',
      ],
      callout: { kind: 'tip', text: 'A quick patch is to give each shard a different start and step (odd and even). It works until you add a third shard and every step must change.' },
      changes: ['+ Two shards, two counters', '− Same ID issued twice'],
      metrics: { dupes: 1200, calls: 'none', size: '8 bytes', sorted: 'per shard' },
      scene: {
        entities: {
          ...apis(),
          ...shards(
            { tags: [{ text: 'issued 5001', tone: 'red', icon: 'alert' }] },
            { tags: [{ text: 'issued 5001', tone: 'red', icon: 'alert' }] },
          ),
        },
        links: shardLinks,
        flows: [
          { route: ['w1'], kind: 'fail', rate: 0.6 },
          { route: ['w2'], kind: 'fail', rate: 0.6 },
          ...inserts(1),
        ],
      },
    },
    {
      short: 'Allocator',
      chapter: 'solution',
      title: 'One service hands out numbers',
      body: [
        'Move the counter into a small **ID service** that does one thing: return the next number. Before each insert, `orders-api` asks it for an ID.',
        'Uniqueness and time order are back. But every insert now waits for an extra network call, the service caps how fast the whole company can create rows, and if it goes down nobody can create anything.',
      ],
      callout: { kind: 'warn', text: 'A central allocator is a single point of failure and a shared bottleneck. Run at least two, with ranges that cannot overlap.' },
      changes: ['+ ID service', '~ One extra call per insert', '− New single point of failure'],
      metrics: { dupes: 0, calls: '1', size: '8 bytes', sorted: 'yes' },
      scene: {
        entities: {
          ...apis(),
          ...shards(),
          ids: { kind: 'service', x: 0, y: -15, label: 'ID service', sub: 'next: 9002', go: 'NextID()', load: 0.75 },
        },
        links: {
          ...shardLinks,
          i1: { from: 'api1', to: 'ids', via: [[-6, -15]] },
          i2: { from: 'api2', to: 'ids', via: [[7, -15]] },
        },
        flows: [
          { route: [['i1', 'i2']], pick: 'rr', kind: 'req', rate: 2.4, back: true },
          ...inserts(1.2),
        ],
      },
    },
    {
      short: 'Ranges',
      chapter: 'technique',
      title: 'Lease a block, not a number',
      body: [
        'Ask less often. Each API server leases a block of 10,000 IDs in one call and hands them out from memory. One network call per ten thousand inserts, and a server keeps working for a while if the ID service is down.',
        'The costs: across servers, IDs no longer follow creation time (server 2\'s 20,050 may be older than server 1\'s 10,900), and a server that restarts abandons the rest of its block, leaving gaps.',
      ],
      callout: { kind: 'tip', text: 'Gaps are harmless; never promise gap-free IDs. Numbers that legally must have no gaps, like some invoice series, need their own carefully managed counter.' },
      changes: ['~ Lease 10,000 IDs per call', '~ Calls per ID 1 → 0.0001', '− Global time order lost'],
      metrics: { dupes: 0, calls: '1 per 10k', size: '8 bytes', sorted: 'roughly' },
      scene: {
        entities: {
          ...apis({ tags: [{ text: 'block 10001–20000', icon: 'layers' }] }, { tags: [{ text: 'block 20001–30000', icon: 'layers' }] }),
          ...shards(),
          ids: { kind: 'service', x: 0, y: -15, label: 'ID service', sub: 'next block: 30001', go: 'NextBlock()', load: 0.08 },
        },
        links: {
          ...shardLinks,
          i1: { from: 'api1', to: 'ids', via: [[-6, -15]], style: 'dashed' },
          i2: { from: 'api2', to: 'ids', via: [[7, -15]], style: 'dashed' },
        },
        flows: [
          { route: [['i1', 'i2']], pick: 'rr', kind: 'req', rate: 0.4, back: true },
          ...inserts(2),
        ],
      },
    },
    {
      short: 'UUIDv4',
      chapter: 'solution',
      title: 'Random IDs: nobody to ask',
      body: [
        'Or skip coordination entirely. A **UUID version 4** is 128 bits, 122 of them random. Any server, phone or batch job can make one alone.',
        'Collisions are possible in theory only: you would need around 2.7 × 10¹⁸ of them before a single repeat became more likely than not. The price is size: 16 bytes instead of 8, copied into every index and every foreign key, and 36 characters if stored as text.',
      ],
      callout: { kind: 'tip', text: 'Store UUIDs in a native `uuid` or 16-byte column, not as text: less than half the space, and faster comparisons.' },
      changes: ['− ID service', '+ UUIDv4 made on each server', '~ ID size 8 → 16 bytes'],
      metrics: { dupes: 0, calls: 'none', size: '16 bytes', sorted: 'no' },
      scene: local('uuid v4', 'uuid v4', { go: 'crypto/rand' }),
      go: {
        code: `// NewV4 returns a random (version 4) UUID.
func NewV4() [16]byte {
	var u [16]byte
	rand.Read(u[:])         // crypto/rand
	u[6] = u[6]&0x0f | 0x40 // version 4
	u[8] = u[8]&0x3f | 0x80 // RFC 9562 variant
	return u
}

func Format(u [16]byte) string {
	return fmt.Sprintf("%x-%x-%x-%x-%x", u[0:4], u[4:6], u[6:8], u[8:10], u[10:])
}`,
        caption: 'Sixteen bytes from `crypto/rand` with six bits overwritten to mark the version and variant. Since Go 1.24 `rand.Read` never returns an error.',
        lesson: 'l5-sql-schema',
      },
    },
    {
      short: 'Index churn',
      chapter: 'problem',
      predict: { question: 'The primary key B-tree is sorted by ID. Where in the tree does each new random UUID land, and why does that hurt once the index is bigger than RAM?', hint: 'Compare it with a counter, which always lands on the rightmost leaf.' },
      title: 'Case: random keys scatter the index',
      body: [
        'The primary key lives in a B-tree, sorted by ID. Counter IDs always land on the rightmost leaf, which stays hot in memory. Random UUIDs land on a random leaf every time.',
        'Once the index outgrows memory, many inserts first read a cold page from disk, and full pages split all over the tree, leaving them half empty. Insert throughput falls and the index bloats. Tables stored in primary-key order, such as MySQL InnoDB, feel it most.',
      ],
      callout: { kind: 'warn', text: 'The problem is not uniqueness. It is that random keys have no locality.' },
      changes: ['~ Index bigger than RAM', '− Inserts hit random cold pages', '− Pages split everywhere'],
      metrics: { dupes: 0, calls: 'none', size: '16 bytes', sorted: 'no' },
      scene: {
        entities: {
          ...apis({ tags: [{ text: 'uuid v4', icon: 'id' }] }, { tags: [{ text: 'uuid v4', icon: 'id' }] }),
          ...shards({ state: 'slow', load: 0.85, tags: [{ text: 'page splits', tone: 'amber', icon: 'split' }] }, { state: 'slow', load: 0.85, tags: [{ text: 'page splits', tone: 'amber', icon: 'split' }] }),
          idx: { kind: 'index', x: 0, y: 9, label: 'Primary key B-tree', sub: 'random leaf per insert', state: 'hot', tags: [{ text: 'cold pages', tone: 'red', icon: 'alert' }] },
        },
        links: { ...shardLinks, x1: { from: 's1', to: 'idx' }, x2: { from: 's2', to: 'idx' } },
        flows: [...inserts(1.5), { route: [['x1', 'x2']], pick: 'random', kind: 'heavy', rate: 1.6 }],
      },
    },
    {
      short: 'UUIDv7',
      chapter: 'solution',
      title: 'Put the time first: UUIDv7',
      body: [
        '**UUID version 7** (RFC 9562) starts with a 48-bit Unix timestamp in milliseconds, then version and variant bits, then random bits. New IDs are larger than older ones, so inserts go back to the right-hand edge of the index.',
        'It needs no coordination, fits the same 16-byte `uuid` column, and "order by id" again means roughly "order by creation time". ULID is a similar earlier design with a different text encoding.',
      ],
      callout: { kind: 'tip', text: 'For UUID primary keys, prefer v7. Keep v4 where the ID must reveal nothing, such as tokens.' },
      changes: ['~ UUIDv4 → UUIDv7', '+ 48-bit millisecond timestamp first', '~ Inserts append to the index again'],
      metrics: { dupes: 0, calls: 'none', size: '16 bytes', sorted: 'yes (to the ms)' },
      scene: {
        entities: {
          ...apis({ tags: [{ text: 'uuid v7', icon: 'clock' }] }, { tags: [{ text: 'uuid v7', icon: 'clock' }] }),
          ...shards(),
          idx: { kind: 'index', x: 0, y: 9, label: 'Primary key B-tree', sub: 'rightmost leaf', tags: [{ text: 'hot page in RAM', tone: 'green', icon: 'check' }] },
        },
        links: { ...shardLinks, x1: { from: 's1', to: 'idx' }, x2: { from: 's2', to: 'idx' } },
        flows: [...inserts(2), { route: [['x1', 'x2']], pick: 'rr', kind: 'write', rate: 1.2 }],
      },
      go: {
        code: `// NewV7: 48-bit Unix milliseconds, then version,
// variant and random bits (RFC 9562).
func NewV7(now time.Time) [16]byte {
	var u [16]byte
	rand.Read(u[6:]) // crypto/rand
	ms := uint64(now.UnixMilli())
	for i := range 6 {
		u[i] = byte(ms >> (40 - 8*i))
	}
	u[6] = u[6]&0x0f | 0x70 // version 7
	u[8] = u[8]&0x3f | 0x80 // variant
	return u
}`,
        caption: 'The timestamp is written big-endian into the first six bytes, so byte order equals time order. Two IDs in the same millisecond are ordered randomly unless you add a counter, which the RFC allows.',
        lesson: 'b4-fund-time-clocks',
      },
    },
    {
      short: 'Snowflake',
      chapter: 'solution',
      title: 'Snowflake-style: time, machine, sequence',
      body: [
        'Need IDs that fit a 64-bit integer? Pack three fields into one. An example layout, the one Twitter\'s Snowflake popularised: **1** unused sign bit, **41** bits of milliseconds since a custom epoch (about 69 years), **10** bits of machine ID (1,024 generators) and **12** bits of sequence (4,096 IDs per millisecond per machine).',
        'Two machines never collide because their machine IDs differ; one machine never repeats because the sequence counts up within each millisecond. The bit split is a design choice: more machine bits means fewer IDs per millisecond, and the other way round.',
      ],
      callout: { kind: 'insight', text: 'Sorted, 8 bytes, no network call per ID. The price: machine IDs must be assigned uniquely, and the clock must behave.' },
      changes: ['~ 64-bit time + machine + sequence', '~ ID size 16 → 8 bytes', '+ Machine IDs 1 and 2'],
      metrics: { dupes: 0, calls: 'none', size: '8 bytes', sorted: 'yes (to the ms)' },
      scene: local('machine 1', 'machine 2', { go: 'Gen.Next()' }),
      go: {
        code: `type Gen struct {
	mu                 sync.Mutex
	machine, last, seq int64
}

func (g *Gen) Next() (int64, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	ms := time.Now().UnixMilli() - epoch
	if ms < g.last {
		return 0, errors.New("clock moved backwards")
	}
	if ms == g.last {
		g.seq = (g.seq + 1) & 0xfff      // 12-bit sequence
		for g.seq == 0 && ms <= g.last { // 4,096 used: wait
			ms = time.Now().UnixMilli() - epoch
		}
	} else {
		g.seq = 0
	}
	g.last = ms
	// 41 bits time | 10 bits machine | 12 bits sequence
	return ms<<22 | g.machine<<12 | g.seq, nil
}`,
        caption: 'A mutex makes `Next` safe for many goroutines. It refuses to issue IDs when the clock goes backwards, and spins to the next millisecond when the sequence is used up.',
        lesson: 'l4-mutex',
      },
    },
    {
      short: 'Clock skew',
      chapter: 'problem',
      predict: { question: 'A Snowflake-style generator\'s clock is stepped back 1.5 seconds. If the code trusts the clock blindly, what does it issue next?', hint: 'The sequence restarts at 0 whenever the millisecond changes.' },
      title: 'Case: the clock steps back',
      body: [
        'Time sync notices that orders-api 1 is running 1.5 seconds fast and steps its clock back. For the next 1.5 seconds it would stamp IDs with milliseconds it has already used, and the sequence starts again at 0: duplicates.',
        'The guard is in the generator above: remember the last millisecond issued, and if the clock reads earlier, refuse (or wait) until time catches up. The other way to break it is two generators with the same machine ID, so lease machine IDs from one coordinated place, never set them by hand.',
      ],
      callout: { kind: 'tip', text: 'Prefer time sync that slews the clock gradually over one that steps it, and alert on large corrections.' },
      changes: ['~ Clock stepped back 1.5 s', '+ Generator refuses old timestamps', '+ Machine IDs leased centrally'],
      metrics: { dupes: 0, calls: 'none', size: '8 bytes', sorted: 'yes (to the ms)' },
      scene: {
        entities: {
          ...apis({ state: 'slow', go: 'Gen.Next()', tags: [{ text: 'clock −1.5 s', tone: 'amber', icon: 'clock' }, { text: 'waiting', icon: 'hourglass' }] }, { go: 'Gen.Next()', tags: [{ text: 'machine 2', icon: 'id' }] }),
          ...shards(),
          ntp: { kind: 'service', x: -13, y: -6, label: 'Time sync', sub: 'NTP' },
        },
        links: { ...shardLinks, t1: { from: 'ntp', to: 'api1', label: 'step back' } },
        flows: [
          { route: ['t1'], kind: 'req', rate: 0.5 },
          { route: ['w1'], kind: 'fail', rate: 0.4 },
          { route: ['w2'], kind: 'write', rate: 1.5, back: true },
        ],
      },
    },
    {
      short: 'What IDs leak',
      chapter: 'tradeoff',
      title: 'What an ID tells strangers',
      body: [
        'IDs end up in URLs, and people read them. A competitor orders on Monday and gets #48,120, orders again on Friday and gets #51,320, and now knows your weekly volume. Sequential IDs also invite guessing: change `/invoices/48120` to `48121` and see what comes back. Time-ordered IDs reveal exactly when something was created.',
        'So ask of every ID that leaves your system: what could a stranger learn from it, and what could they reach by changing it? The usual answer is two IDs per row: a compact, sorted internal key for joins and indexes, and a random public ID for URLs, emails and APIs. The public ID gets its own unique index.',
      ],
      callout: { kind: 'warn', text: 'An unguessable ID is not access control. Check authorization on every request, and expose a separate random public ID where internal ones would leak too much.' },
      changes: ['+ Someone reading your URLs', '+ Separate random public ID'],
      metrics: { dupes: 0, calls: 'none', size: '8 bytes', sorted: 'yes (to the ms)' },
      scene: {
        entities: {
          visitor: { kind: 'browser', x: 0, y: -13, label: 'Curious visitor', sub: '/orders/51320', tags: [{ text: 'tries 51321', tone: 'amber', icon: 'eye' }] },
          ...apis(),
          ...shards(),
        },
        links: { ...shardLinks, v1: { from: 'visitor', to: 'api1', via: [[-6, -13]] } },
        flows: [{ route: ['v1'], kind: 'mine', rate: 0.8, back: true }, ...inserts(1)],
      },
    },
    {
      short: 'Pick one',
      chapter: 'tradeoff',
      title: 'Which ID for which job',
      body: [
        'There is no single best ID. Start from the job the ID does, then pick the cheapest scheme that does it:\n\n| Job | Good fit | Why |\n|---|---|---|\n| Primary key, one database | `bigint` counter | 8 B, sorted, free |\n| Primary key, many writers | UUIDv7 or Snowflake-style | no call per ID, sorted |\n| Public ID in URLs | UUIDv4 or random token | reveals nothing |\n| Idempotency key from a client | UUIDv4 made on the phone | exists before the request |\n| Legal invoice number | one dedicated counter | gap-free by law |',
        '| Scheme | Size | Coordination | Sorted | Reveals |\n|---|---|---|---|---|\n| Counter / ranges | 8 B | database or allocator | yes / roughly | volume |\n| UUIDv4 | 16 B | none | no | nothing |\n| UUIDv7 | 16 B | none | to the ms | creation time |\n| Snowflake-style | 8 B | unique machine IDs | to the ms | time, machine |',
        'Two operational traps. A 32-bit `serial` column runs out at about 2.1 billion and inserts then fail outright, so use 64-bit from day one and alert when any sequence passes half its range. And changing an ID type on a live table is a long migration (add a column, backfill, dual-write, switch reads, drop the old one), so the choice is close to a one-way door.',
      ],
      callout: { kind: 'tip', text: 'Never sort by an ID to mean "newest first" across generators unless the scheme promises time order, and even then only to the millisecond. Keep a `created_at` column for anything a person will read.' },
      changes: ['+ Idempotency key made by the app', '~ Internal key: UUIDv7', '+ Alert on sequence usage'],
      metrics: { dupes: 0, calls: 'none', size: '16 bytes', sorted: 'yes (to the ms)' },
      scene: {
        entities: {
          app: { kind: 'phone', x: 0, y: -13, label: 'Mobile app', sub: 'retries on timeout', tags: [{ text: 'Idempotency-Key: v4', icon: 'key' }] },
          ...apis({ tags: [{ text: 'pk: uuid v7', icon: 'clock' }] }, { tags: [{ text: 'public id: random', icon: 'shield' }] }),
          ...shards(),
        },
        links: { ...shardLinks, k1: { from: 'app', to: 'api1', via: [[-6, -13]] } },
        flows: [{ route: ['k1'], kind: 'req', rate: 0.8, back: true }, ...inserts(1.2)],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'A database counter stops being unique the moment data spans machines. A central allocator restores it at the cost of a call and a single point of failure; leasing blocks makes the call rare. UUIDv4 needs no coordination but scatters B-tree inserts; UUIDv7 keeps independence and puts time first. Snowflake-style IDs fit 64 bits and sort by time, as long as machine IDs are unique and the generator refuses to go back in time.',
        'Choose by job: compact sorted keys inside, random IDs outside, client-made keys for retries, and 64-bit everywhere. Handing every generator a unique machine ID is itself an agreement problem. See how machines agree in **Consensus & Leaders**.',
      ],
      metrics: { dupes: 0, calls: 'none', size: '8 bytes', sorted: 'yes (to the ms)' },
      scene: local('machine 1', 'machine 2', { go: 'Gen.Next()' }),
    },
  ],
  lessons: ['b4-fund-time-clocks', 'b3-db-indexes-btree', 'b3-db-replication-sharding', 'l4-mutex', 'l5-sql-schema'],
  goTakeaway:
    'In Go an ID generator is a small, concurrency-safe value: a `sync.Mutex` (or an atomic) around the last timestamp and sequence, `time.Now().UnixMilli()` for the clock, and bit shifts to pack an `int64`. Random IDs come from `crypto/rand`, never `math/rand`. Make the clock an injected function so tests can step it backwards and check that the generator refuses, and pass IDs around as a named type (`type OrderID int64` or `[16]byte`) so they cannot be mixed up with other numbers.',
  thinking: {
    model: 'An ID is a promise of uniqueness, and every promise needs someone to keep it: one counter, one allocator, a unique machine number, or enough randomness that nobody has to. Pick who keeps the promise, then pay for what else you want (small, sorted, unguessable).',
    questions: [
      'How many places create these IDs, and can they talk to each other at insert time?',
      'Must IDs sort by creation time, and how precisely?',
      'Does the ID leave the system (URLs, emails, APIs), and what would it reveal?',
      'What must the ID fit into: a 64-bit integer, a 16-byte uuid column, a short URL?',
      'What happens if the clock, the allocator or the machine number is wrong?',
    ],
    approach: [
      'List every writer that needs IDs and whether it can reach a coordinator.',
      'Write down the properties you need: unique, small, sorted, unguessable, offline-capable.',
      'Pick the cheapest scheme that gives those properties, using the table by job.',
      'Name its failure mode (allocator down, clock steps back, duplicate machine ID) and add the guard.',
      'Decide the public ID separately from the internal key.',
    ],
    rulesOfThumb: [
      'Use 64-bit keys from day one; 32-bit sequences do run out.',
      'For distributed primary keys prefer time-ordered IDs (UUIDv7, Snowflake-style) over random ones.',
      'Random IDs for anything a stranger sees; never treat them as authorization.',
      'Gaps are fine; promise uniqueness and rough order, never gap-free or exact order.',
    ],
    misconceptions: [
      { myth: 'UUIDs can collide, so they need a uniqueness check.', reality: 'With a good random source, a v4 collision is far less likely than a hardware fault. Keep the unique index anyway, because bugs (a bad seed, a copied ID) are the real risk.' },
      { myth: 'Time-ordered IDs give an exact global order of events.', reality: 'They sort to the millisecond at best, and only as far as the clocks agree. Within a millisecond, or across skewed machines, order is not guaranteed.' },
    ],
    models: ['coordination-is-expensive', 'clocks-lie', 'reversible-decisions'],
  },
  modelNote: 'A conceptual model: counts, block sizes and clock offsets are illustrative, the Snowflake bit layout is one example among many, and two servers and two shards stand in for a fleet.',
}
