import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const app = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 0, y: -7, label: 'relay', sub: 'Go chat service', go: 'shardFor(key)', load: 0.4, ...extra,
})
const SX = [-9, -3, 3, 9]
const shard = (i: number, load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'shard', x: SX[i], y: 2, label: `Shard ${i}`, sub: '4.5 TB + 2 replicas', load, ...extra,
})
type ShardOpts = [Partial<SceneEntity>?, Partial<SceneEntity>?, Partial<SceneEntity>?, Partial<SceneEntity>?]
const shards = (loads: number[], opts: ShardOpts = []) => ({
  s0: shard(0, loads[0], opts[0]),
  s1: shard(1, loads[1], opts[1]),
  s2: shard(2, loads[2], opts[2]),
  s3: shard(3, loads[3], opts[3]),
})
const shardLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  a0: { from: 'app', to: 's0', ...extra.a0 },
  a1: { from: 'app', to: 's1', ...extra.a1 },
  a2: { from: 'app', to: 's2', ...extra.a2 },
  a3: { from: 'app', to: 's3', ...extra.a3 },
})
const fork = ['a0', 'a1', 'a2', 'a3']
const even = (rate = 4, extra = {}) => ({ route: [fork], pick: 'rr' as const, rate, back: true, ...extra })
const hashed = (loads = [0.45, 0.47, 0.44, 0.46], opts: ShardOpts = []): Scene => ({
  entities: { app: app(), ...shards(loads, opts) },
  links: shardLinks(),
  flows: [even(4, { pattern: ['write', 'req'] })],
})

export const story: Story = {
  id: 'sharding',
  part: 'data',
  title: 'Sharding',
  summary: 'Split one database too big for any machine, pick a shard key, and survive hot keys.',
  minutes: 12,
  level: 'intermediate',
  metrics: [
    { id: 'hottest', label: 'Busiest shard', unit: 'pct', good: 'low' },
    { id: 'writes', label: 'Writes', unit: 'rps', good: 'high' },
    { id: 'size', label: 'Data per machine', unit: 'bytes', good: 'low' },
    { id: 'moved', label: 'Data to move', unit: 'pct', good: 'low' },
  ],
  legend: ['req', 'res', 'write', { kind: 'mine', label: 'the query we follow' }, { kind: 'heavy', label: 'data being moved' }, 'fail'],
  goals: [
    { text: 'Why replicas cannot scale writes or storage', step: 0 },
    { text: 'Range keys versus hashed keys', step: 2 },
    { text: 'Choosing a shard key from your main queries', step: 4 },
    { text: 'Hot keys and how to split them', step: 5 },
    { text: 'Scatter-gather queries and resharding with buckets', step: 7 },
  ],
  steps: [
    {
      short: 'Too big',
      chapter: 'problem',
      title: 'One primary, too much data',
      body: [
        'Our Go chat service `relay` stores every message in one PostgreSQL primary: 18 TB and 40,000 inserts a second at peak. The primary is pinned at 95% and its disks are nearly full.',
        'Replicas do not help here. Each replica holds a full copy of all 18 TB, and every insert still goes through the one primary. Building a new replica now takes most of a day.',
        'Sharding is hard to undo, so a senior engineer tries the cheaper moves first: a bigger machine, moving old messages to cold storage, partitioning the table inside one database, batching inserts. We have done all of those, and the growth curve still crosses the biggest machine within a year.',
      ],
      callout: { kind: 'insight', text: 'Replication copies everything everywhere. To scale writes and storage, each machine must hold only part of the data.' },
      metrics: { hottest: 95, writes: 40000, size: 18e12, moved: 0 },
      scene: {
        entities: {
          app: app({ load: 0.6 }),
          db: { kind: 'db', x: 0, y: 2, label: 'messages', sub: '18 TB · one primary', load: 0.95, state: 'hot', tags: [{ text: 'disk 91%', tone: 'red', icon: 'alert' }] },
          r1: { kind: 'replica', x: -7, y: 7, label: 'Replica', sub: 'full 18 TB copy', load: 0.4 },
          r2: { kind: 'replica', x: 7, y: 7, label: 'Replica', sub: 'full 18 TB copy', load: 0.4 },
        },
        links: {
          ad: { from: 'app', to: 'db', label: 'every insert', fail: 0.1 },
          d1: { from: 'db', to: 'r1', style: 'dashed' },
          d2: { from: 'db', to: 'r2', style: 'dashed' },
        },
        flows: [
          { route: ['ad'], kind: 'write', rate: 4, back: true },
          { route: [['d1', 'd2']], pick: 'rr', kind: 'write', rate: 2 },
        ],
      },
    },
    {
      short: 'Split',
      chapter: 'solution',
      title: 'Split the data into shards',
      body: [
        '**Sharding** (also called horizontal partitioning) splits one table across several databases. Each **shard** holds some of the rows and takes their writes. Four shards each hold about 4.5 TB.',
        'A **shard key** decides which shard owns a row, and a router (here, a function inside `relay`) sends every query to the right shard. Our first attempt: split by message id range, 0 to 250 million on shard 0, and so on.',
        'Four shards also means four of everything: backups, schema migrations rolled out shard by shard, and ids that must be unique across shards (see **Unique IDs at Scale**). Put per-shard numbers on the dashboard, because a fleet average hides the one shard that is on fire.',
      ],
      callout: { kind: 'tip', text: 'Each shard still has its own replicas. Shards scale writes and storage; replicas inside a shard scale reads and survive failures.' },
      changes: ['+ Four shards', '+ Router in the Go service', '~ Data per machine 18 TB → 4.5 TB'],
      metrics: { hottest: 40, writes: 40000, size: 4.5e12, moved: 0 },
      scene: {
        entities: { app: app(), ...shards([0.4, 0.4, 0.4, 0.4], [{ state: 'new' }, { state: 'new' }, { state: 'new' }, { state: 'new' }]) },
        links: shardLinks(),
        flows: [even(3)],
      },
    },
    {
      short: 'Hot range',
      chapter: 'problem',
      title: 'Every new message lands on one shard',
      predict: {
        question: 'The shards are split by message id range, and ids only grow. Which shard takes the new messages?',
      },
      body: [
        'Message ids only grow, so every new message belongs to the newest range, on shard 3. All 40,000 inserts a second hit one machine while shards 0 to 2 hold old messages that almost nobody reads.',
        'Any key that follows time does this: timestamps, auto-increment ids, dates. Range-sharded stores can split a busy range automatically, but writes that always go to the end just follow the newest split.',
      ],
      callout: { kind: 'warn', text: 'A good shard key spreads the traffic, not just the data.' },
      changes: ['~ Shard key: message id range', '− Shard 3 takes every insert', '~ Busiest shard 40% → 98%'],
      metrics: { hottest: 98, writes: 22000, size: 4.5e12, moved: 0 },
      scene: {
        entities: {
          app: app({ load: 0.6 }),
          ...shards([0.08, 0.1, 0.12, 0.98], [
            { sub: 'ids 0–250M' }, { sub: 'ids 250M–500M' }, { sub: 'ids 500M–750M' },
            { sub: 'ids 750M+', state: 'hot', tags: [{ text: 'all new writes', tone: 'red', icon: 'alert' }] },
          ]),
        },
        links: shardLinks({ a3: { fail: 0.25 } }),
        flows: [{ route: ['a3'], kind: 'write', rate: 4.5, back: true }, { route: [['a0', 'a1', 'a2']], pick: 'rr', rate: 0.6, back: true }],
      },
    },
    {
      short: 'Hash it',
      chapter: 'solution',
      title: 'Hash the key',
      body: [
        'Run the key through a hash function and take the remainder: `shard = hash(key) % 4`. Neighbouring keys land on unrelated shards, so new rows, and their traffic, spread evenly.',
        'The price: a range query over the key, such as "messages with ids from 1,000 to 2,000", now has to ask every shard.',
      ],
      callout: { kind: 'tip', text: 'Use a fast, stable, non-cryptographic hash such as FNV or xxHash. Never Go\'s map hashing or anything seeded per process: every router must compute the same answer for ever.' },
      changes: ['~ Shard key hashed', '~ Writes spread over four shards', '~ Busiest shard 98% → 47%'],
      metrics: { hottest: 47, writes: 40000, size: 4.5e12, moved: 0 },
      scene: hashed(),
      go: {
        code: `const numShards = 4

func shardFor(key string) int {
	h := fnv.New32a()
	h.Write([]byte(key))
	return int(h.Sum32() % numShards)
}

func (r *Router) Save(ctx context.Context, m Message) error {
	db := r.shards[shardFor(m.ConversationID)]
	_, err := db.ExecContext(ctx,
		"INSERT INTO messages (conversation_id, id, body) VALUES ($1, $2, $3)",
		m.ConversationID, m.ID, m.Body)
	return err
}`,
        caption: '`hash/fnv` gives the same 32-bit hash on every machine and every run. `r.shards` is one `*sql.DB` per shard.',
        lesson: 'b5-part-partition-keys',
      },
    },
    {
      short: 'Pick the key',
      chapter: 'tradeoff',
      title: 'Shard by what you query',
      body: [
        'Which key do we hash? The screen people open most is "show this conversation". Shard by `message_id` and one conversation is scattered over all four shards. Shard by `conversation_id` and the whole conversation lives on one shard: one query, one machine.',
        'A good shard key has many distinct values, spreads writes evenly, matches the most important query and never changes for a row. Moving a row because its key changed is a cross-shard delete plus insert.',
      ],
      callout: { kind: 'insight', text: 'The shard key is the hardest decision to undo in the whole design. Choose it from your access patterns, not your schema.' },
      changes: ['~ Shard key: conversation_id', '+ "Open conversation" hits one shard'],
      metrics: { hottest: 46, writes: 40000, size: 4.5e12, moved: 0 },
      scene: {
        ...hashed([0.45, 0.47, 0.44, 0.46], [{}, {}, { tags: [{ text: 'conv 81f2', icon: 'key' }] }, {}]),
        flows: [even(3, { pattern: ['write', 'req'] }), { route: ['a2'], kind: 'mine', rate: 0.6, back: true }],
      },
    },
    {
      short: 'Hot key',
      chapter: 'case',
      title: 'Case: two million people in one room',
      predict: {
        question: 'One conversation with 2 million active members hashes to shard 2. Does hashing spread its traffic over the four shards?',
        hint: 'The hash decides where a key lives, and one key lives in one place.',
      },
      body: [
        'Launch day. The company\'s public #announcements channel has 2 million members, and they all react at once. That one `conversation_id` hashes to shard 2 like any other, so every read and every reaction lands there.',
        'Shard 2 is melting while the others idle. Hashing spreads **keys** evenly, not **traffic**. One key that is more popular than one machine can serve is a **hot key**, and no choice of shard key fixes it.',
      ],
      callout: { kind: 'warn', text: 'Hot keys are normal in real data: a celebrity, a flash sale item, a default tenant. Plan for them.' },
      changes: ['+ One very hot conversation', '− Shard 2 overloaded', '~ Busiest shard 46% → 99%'],
      metrics: { hottest: 99, writes: 31000, size: 4.5e12, moved: 0 },
      scene: {
        entities: {
          app: app({ load: 0.7 }),
          ...shards([0.3, 0.32, 0.99, 0.31], [{}, {}, { state: 'hot', tags: [{ text: '#announcements', tone: 'red', icon: 'zap' }] }, {}]),
        },
        links: shardLinks({ a2: { fail: 0.3 } }),
        flows: [{ route: ['a2'], pattern: ['req', 'write', 'req'], rate: 5, back: true }, even(1.2)],
      },
    },
    {
      short: 'Split it',
      chapter: 'solution',
      title: 'Cache the reads, salt the writes',
      body: [
        'Reads first: the channel\'s recent messages go into a cache in front of the shards, so most of the 2 million readers never touch shard 2.',
        'Writes next: for known hot conversations, append a small suffix to the key, `81f2#0` to `81f2#7`, chosen at random per write. The eight sub-keys hash to different shards. A read asks all eight and merges them by message id, so reads get a little more expensive to make writes possible at all.',
      ],
      callout: { kind: 'tip', text: 'Only salt keys you know are hot, and detect them from metrics. Salting every key turns every read into a scatter-gather.' },
      changes: ['+ Cache for the hot channel', '+ Hot key split into 8 sub-keys', '~ Busiest shard 99% → 58%'],
      metrics: { hottest: 58, writes: 40000, size: 4.5e12, moved: 0 },
      scene: {
        entities: {
          app: app(),
          cache: { kind: 'cache', x: 9, y: -7, label: 'Hot channel cache', sub: 'recent messages', load: 0.6, tags: [{ text: 'hit 96%', tone: 'green', icon: 'check' }] },
          ...shards([0.55, 0.57, 0.58, 0.56], [{ tags: [{ text: '81f2#3', icon: 'key' }] }, { tags: [{ text: '81f2#0', icon: 'key' }] }, { tags: [{ text: '81f2#5', icon: 'key' }] }, { tags: [{ text: '81f2#6', icon: 'key' }] }]),
        },
        links: { ...shardLinks(), ac: { from: 'app', to: 'cache', label: 'reads' } },
        flows: [{ route: ['ac'], rate: 3, back: true }, even(3, { kind: 'write' })],
      },
      go: {
        code: `const hotSplits = 8

// writeKey spreads a hot conversation's writes over sub-keys.
func writeKey(conv string, hot bool) string {
	if !hot {
		return conv
	}
	return fmt.Sprintf("%s#%d", conv, rand.IntN(hotSplits))
}

// readKeys lists every sub-key a reader must gather.
func readKeys(conv string, hot bool) []string {
	if !hot {
		return []string{conv}
	}
	keys := make([]string, hotSplits)
	for i := range keys {
		keys[i] = fmt.Sprintf("%s#%d", conv, i)
	}
	return keys
}`,
        caption: '`rand.IntN` from `math/rand/v2` picks a sub-key per write. The reader queries each sub-key\'s shard concurrently and merges by message id.',
        lesson: 'b5-cache-invalidation-stampede',
      },
    },
    {
      short: 'Scatter',
      chapter: 'tradeoff',
      title: 'Queries that cross every shard',
      body: [
        'Some queries do not contain the shard key. "Search everything Priya wrote this month" is keyed by user, so `relay` must ask all four shards and merge: a **scatter-gather**. It is only as fast as the slowest shard, and gets worse with every shard added.',
        'The usual fixes: a separate index sharded by `user_id` that maps users to their messages (updated asynchronously, so slightly behind), or a search system fed from the shards. Joins and transactions across shards are hard too: they need two-phase commit or a saga.',
      ],
      callout: { kind: 'insight', text: 'Shard so that your top queries hit one shard, and accept that the rare ones cost more.' },
      changes: ['+ Query without the shard key', '~ Fans out to all four shards', '− Shard 1 slow: whole query slow'],
      metrics: { hottest: 52, writes: 40000, size: 4.5e12, moved: 0 },
      scene: {
        entities: {
          app: app({ tags: [{ text: 'merge 4 answers', icon: 'merge' }] }),
          ...shards([0.5, 0.7, 0.5, 0.5], [{}, { state: 'slow', tags: [{ text: 'slowest: 340 ms', tone: 'amber', icon: 'clock' }] }, {}, {}]),
        },
        links: shardLinks(),
        flows: [{ route: [fork], pick: 'rr', kind: 'mine', rate: 3, back: true }],
      },
    },
    {
      short: 'Add a shard',
      chapter: 'problem',
      title: 'Adding a fifth shard moves almost everything',
      predict: {
        question: 'Going from hash % 4 to hash % 5, roughly what share of keys stays on the same shard?',
        hint: 'A key stays only if both remainders agree.',
      },
      body: [
        'A year later the shards are full again, so we add a fifth. But `hash % 4` becomes `hash % 5`, and a key stays put only if both remainders agree. For a uniform hash that is 1 key in 5: **80% of all rows** must move to a different shard.',
        'That is about 14 TB copied between live databases while the app keeps serving, with every router switching at exactly the same moment.',
      ],
      callout: { kind: 'warn', text: 'With `hash % N`, changing N reshuffles nearly every key. Never tie placement directly to the number of machines.' },
      changes: ['+ Shard 4', '~ hash % 4 → hash % 5', '− 80% of rows change shard'],
      metrics: { hottest: 85, writes: 40000, size: 4.5e12, moved: 80 },
      scene: {
        entities: {
          app: app(),
          ...shards([0.85, 0.84, 0.86, 0.85], [{ state: 'hot' }, { state: 'hot' }, { state: 'hot' }, { state: 'hot' }]),
          s4: { kind: 'shard', x: 0, y: 8, label: 'Shard 4', sub: 'empty', state: 'new', load: 0.3 },
        },
        links: {
          ...shardLinks(),
          m0: { from: 's0', to: 's4', via: [[-9, 8]] },
          m1: { from: 's1', to: 's4', via: [[-3, 8]] },
          m2: { from: 's2', to: 's4', via: [[3, 8]] },
          m3: { from: 's3', to: 's4', via: [[9, 8]] },
        },
        flows: [
          { route: [['m0', 'm1', 'm2', 'm3']], pick: 'rr', kind: 'heavy', rate: 3 },
          even(2),
        ],
      },
    },
    {
      short: 'Buckets',
      chapter: 'solution',
      title: 'Many small buckets, a map of owners',
      body: [
        'Hash keys into a large, fixed number of **buckets** (logical shards), say 1,024, and keep a small map from bucket to physical shard. The bucket of a key never changes; only the map does.',
        'To add shard 4, move about a fifth of the buckets to it, one at a time: copy the bucket, stream its new changes until caught up, pause its writes briefly, flip its entry in the map, then delete the old copy. Only 20% of the data moves, and only the bucket in flight is ever affected.',
        'Run it like any risky migration: throttle the copy so live queries keep their latency, compare row counts or checksums before the flip, keep the old copy until the new owner has served traffic for a while, and make every step resumable so a crashed mover can pick up where it stopped.',
      ],
      callout: { kind: 'tip', text: 'Another way to avoid the reshuffle is to put keys and servers on a hash ring. That is the next story.' },
      changes: ['+ 1,024 fixed buckets', '+ Bucket → shard map', '~ Data to move 80% → 20%'],
      metrics: { hottest: 68, writes: 40000, size: 3.6e12, moved: 20 },
      scene: {
        entities: {
          app: app(),
          map: { kind: 'kv', x: -9, y: -7, label: 'Bucket map', sub: '1,024 → 5 shards', tags: [{ text: 'bucket 412 → 4', icon: 'list' }] },
          ...shards([0.68, 0.67, 0.68, 0.66], [{ sub: '3.6 TB' }, { sub: '3.6 TB' }, { sub: '3.6 TB' }, { sub: '3.6 TB' }]),
          s4: { kind: 'shard', x: 0, y: 8, label: 'Shard 4', sub: 'filling: 3.6 TB', load: 0.5 },
        },
        links: {
          ...shardLinks(),
          a4: { from: 'app', to: 's4' },
          am: { from: 'app', to: 'map', label: 'lookup' },
          m2: { from: 's2', to: 's4', via: [[3, 8]], label: 'one bucket' },
        },
        flows: [
          { route: [['a0', 'a1', 'a2', 'a3', 'a4']], pick: 'rr', rate: 4, back: true },
          { route: ['m2'], kind: 'heavy', rate: 0.8 },
          { route: ['am'], rate: 0.5, back: true },
        ],
      },
      go: {
        code: `const numBuckets = 1024

type ShardMap struct {
	owner atomic.Pointer[[numBuckets]int] // bucket → shard
}

func bucketOf(key string) int {
	h := fnv.New32a()
	h.Write([]byte(key))
	return int(h.Sum32() % numBuckets)
}

func (m *ShardMap) ShardFor(key string) int {
	return m.owner.Load()[bucketOf(key)]
}

// Move publishes a new map after the bucket is copied.
// Moves are made one at a time by a single mover.
func (m *ShardMap) Move(bucket, to int) {
	next := *m.owner.Load()
	next[bucket] = to
	m.owner.Store(&next)
}`,
        caption: 'Readers never lock: they load the current map through an `atomic.Pointer`. A move copies the array, edits one entry and swaps it in.',
        lesson: 'b5-part-rebalancing',
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Sharding splits data and writes across machines that each hold part of the table. Range keys keep ranges together and create hot spots for keys that follow time; hashed keys spread load but lose range scans. Pick the shard key from your main query, handle hot keys on purpose with caching and salting, expect scatter-gather for the rest, and reshard with fixed buckets instead of `hash % N`.',
        'There is a second way to add machines without reshuffling everything: **Consistent Hashing**.',
      ],
      metrics: { hottest: 55, writes: 40000, size: 3.6e12, moved: 0 },
      scene: hashed([0.55, 0.54, 0.55, 0.53]),
    },
  ],
  lessons: ['b3-db-replication-sharding', 'b5-part-partition-keys', 'b5-part-rebalancing', 'b3-scale-partitioning', 'b4-repl-consistent-hashing'],
  goTakeaway:
    'In a Go service, sharding usually lives in a small router type: a slice of `*sql.DB`, a `shardFor(key)` built on a stable hash like `hash/fnv`, and a shard map published through `atomic.Pointer` so lookups never block while a rebalance updates it. Scatter-gather queries are a natural fit for `errgroup` with a `context` deadline, so one slow shard cannot hold the request for ever. Keep the shard key visible in function signatures so a query without it stands out in review.',
  modelNote: 'A conceptual model: sizes, loads and rates are illustrative, four shards stand in for many, and moving terabytes is shown as a few packets.',
  thinking: {
    model: 'Sharding gives each machine part of the data, so the shard key decides which machine does the work for every request. A good key spreads traffic, not just rows, and keeps your most common query on one shard.',
    questions: [
      'Have cheaper options run out: a bigger machine, archiving, replicas, partitioning in one database?',
      'What is the most frequent query, and which key does it always contain?',
      'Does that key spread writes evenly, or does it follow time or popularity?',
      'Which queries do not contain the key, and how slow may they be?',
      'How will we add a shard next year without moving most of the data?',
    ],
    approach: [
      'Estimate data size and write rate a year or two out; shard only if one machine cannot keep up.',
      'List the top queries and pick the key most of them share.',
      'Check the key for hot spots: time-ordered values, tiny cardinality, a few celebrity values.',
      'Decide placement through fixed buckets or a ring, never `hash % N` of machines.',
      'Plan the leftovers: scatter-gather, secondary indexes, cross-shard transactions and hot-key handling.',
    ],
    rulesOfThumb: [
      'Shard as late as you can and as early as you must; it is a one-way door.',
      'A shard key should have many values, never change, and appear in the hottest query.',
      'Hashing spreads keys, not traffic; one hot key still lands on one machine.',
      'Many small logical buckets mapped to few machines make rebalancing a routine job.',
    ],
    misconceptions: [
      { myth: 'More shards always means more capacity.', reality: 'Only for queries that hit one shard. Scatter-gather queries get slower with every shard you add.' },
      { myth: 'Hashing the key solves hot spots.', reality: 'It solves hot ranges. A single very popular key still needs caching or splitting.' },
    ],
    models: ['find-the-bottleneck', 'reversible-decisions', 'estimate-first'],
  },
}
