import type { SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Four cache nodes stand in for a fleet of about twenty. Ids stay fixed so they animate.
const base: Record<string, SceneEntity> = {
  apps: { kind: 'service', x: -15, y: 0, label: 'app servers', sub: 'many Go services', go: 'cache.Client', load: 0.4 },
  proxy: { kind: 'gateway', x: -6, y: 0, label: 'cache proxy', sub: 'routes by key' },
  registry: { kind: 'registry', x: -9, y: -9, label: 'membership', sub: 'ring version + nodes' },
  db: { kind: 'db', x: -13, y: 8, label: 'database', sub: '~50k reads/s safe', load: 0.3 },
  n1: { kind: 'cache', x: 1, y: -9, label: 'cache node 1', sub: '64 GB RAM', load: 0.5 },
  n2: { kind: 'cache', x: 4, y: -5, label: 'cache node 2', sub: '64 GB RAM', load: 0.5 },
  n3: { kind: 'cache', x: -2, y: 3, label: 'cache node 3', sub: '64 GB RAM', load: 0.5 },
  n4: { kind: 'cache', x: 2, y: 9, label: 'cache node 4', sub: '64 GB RAM', load: 0.5 },
  n5: { kind: 'cache', x: 9, y: -6, label: 'cache node 5', sub: '64 GB RAM', load: 0.1 },
  monitor: { kind: 'monitor', x: 9, y: 6, label: 'cache metrics', sub: 'hits, evictions, top-K' },
}

const allLinks: Record<string, SceneLink> = {
  ap: { from: 'apps', to: 'proxy' },
  ad: { from: 'apps', to: 'db', label: 'on miss' },
  p1: { from: 'proxy', to: 'n1' },
  p2: { from: 'proxy', to: 'n2' },
  p3: { from: 'proxy', to: 'n3' },
  p4: { from: 'proxy', to: 'n4' },
  p5: { from: 'proxy', to: 'n5', via: [[-2, 0], [-2, -12], [9, -12]] },
  a1: { from: 'apps', to: 'n1' },
  a2: { from: 'apps', to: 'n2' },
  a3: { from: 'apps', to: 'n3' },
  a4: { from: 'apps', to: 'n4' },
  a5: { from: 'apps', to: 'n5', via: [[-2, 0], [-2, -12], [9, -12]] },
  ra: { from: 'registry', to: 'apps', style: 'dashed', label: 'ring v42' },
  rp: { from: 'registry', to: 'proxy', style: 'dashed', label: 'ring v42' },
  h1: { from: 'n1', to: 'registry', style: 'beat' },
  h2: { from: 'n2', to: 'registry', style: 'beat', via: [[-1, -3], [-1, -8]] },
  r12: { from: 'n1', to: 'n2', style: 'dashed', label: 'replica' },
  r23: { from: 'n2', to: 'n3', style: 'dashed', label: 'replica' },
  r34: { from: 'n3', to: 'n4', style: 'dashed', label: 'replica' },
  m4: { from: 'n4', to: 'monitor', style: 'dashed' },
}

type Over = Partial<Record<string, Partial<SceneEntity>>>

/** Entities by id, with per-step overrides. */
const ents = (ids: string[], o: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...o[id] }]))

/** Links by id, with per-step overrides. Only links whose ends are present should be listed. */
const links = (ids: string[], o: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...o[id] }]))

const nodes = ['n1', 'n2', 'n3', 'n4']
const direct = ['a1', 'a2', 'a3', 'a4']
const viaProxy = ['p1', 'p2', 'p3', 'p4']

export const story: Story = {
  id: 'design-distributed-cache',
  part: 'whole-systems',
  title: 'Design a Distributed Cache',
  summary: 'A memcached-style fleet: partitioning, eviction, replication, hot keys, cluster membership and client routing.',
  minutes: 13,
  level: 'advanced',
  metrics: [
    { id: 'hit', label: 'Hit rate', unit: 'pct', good: 'high' },
    { id: 'p99', label: 'Cache p99', unit: 'ms', good: 'low' },
    { id: 'db', label: 'DB reads', unit: 'rps', good: 'low' },
  ],
  legend: [
    { kind: 'req', label: 'get' },
    { kind: 'res', label: 'value' },
    { kind: 'write', label: 'set / replicate' },
    { kind: 'heavy', label: 'DB load on miss' },
    { kind: 'ping', label: 'heartbeat' },
    { kind: 'mine', label: 'hot key' },
    'fail',
  ],
  goals: [
    { text: 'Size a cache fleet from reads, value sizes and RAM', step: 1 },
    { text: 'Why hash(key) mod N falls apart when the fleet changes', step: 3 },
    { text: 'Consistent hashing with virtual nodes', step: 4 },
    { text: 'Client-side routing versus a proxy', step: 5 },
    { text: 'Eviction inside one node: LRU, LFU and TTLs', step: 6 },
    { text: 'Replication and failover, and why the database must survive a lost node', step: 7 },
    { text: 'Hot keys and stampedes: L1 caches, key splitting, single-flight', step: 8 },
    { text: 'Adding nodes without a miss storm, and what to monitor', step: 10 },
  ],
  steps: [
    {
      short: 'The brief',
      chapter: 'setup',
      title: 'The brief: a shared cache for the whole company',
      body: [
        'Dozens of Go services read user profiles, product pages and session data from databases that cannot keep up. The platform team will run one shared, memcached-style cache fleet they all use.',
        '**Must do:** `get`, `set` with a TTL, and `delete`, on opaque byte values keyed by string. **Must be:** about a millisecond at p99, scale by adding machines, and keep working when a machine dies. **Is not:** a database. Data may vanish at any time; the source of truth stays in the databases.',
      ],
      callout: { kind: 'tip', text: '"It is only a cache" is true for data and false for capacity. If the database cannot survive the cache disappearing, the cache is part of your availability story.' },
      scene: {
        entities: ents(['apps', 'db', 'n2'], { n2: { label: 'cache fleet', sub: 'not designed yet', state: 'ghost', load: undefined } }),
        links: links(['ad', 'a2']),
        flows: [{ route: ['a2'], rate: 3, back: true }, { route: ['ad'], rate: 0.6, back: true }],
      },
    },
    {
      short: 'Numbers',
      chapter: 'setup',
      title: 'Put numbers on it',
      body: [
        'Peak load is about **2 million reads a second** and 200,000 writes, values average 1 KB, and the hot working set is about **1 TB**. With 64 GB of usable RAM per node that is 16 nodes for the data; add headroom for growth and for losing a node and plan on **about 20**.',
        'Per node: around 100,000 operations a second, well within what memcached or Redis do on one machine. The fleet moves about 2 GB/s, so each node pushes roughly 100 MB/s. At this size the **network card** often fills before the CPU does.',
        'The databases can safely serve about 50,000 reads a second. So the cache must hit at least **97.5%** of the time, and every point of hit rate lost is 20,000 extra database reads a second.',
      ],
      callout: { kind: 'insight', text: 'Hit rate is the number that protects the database. Write down the minimum you need before designing anything else.' },
      changes: ['+ 2M reads/s, 200k writes/s at peak', '+ ~1 TB working set → ~20 nodes', '+ Database safe limit ~50k reads/s', '+ Need ≥ 97.5% hits'],
      scene: {
        entities: ents(['apps', 'db', 'n2'], {
          apps: { tags: [{ text: '2M reads/s', icon: 'trend' }] },
          n2: { label: 'cache fleet', sub: 'not designed yet', state: 'ghost', load: undefined, tags: [{ text: '1 TB hot data', icon: 'database' }] },
          db: { tags: [{ text: 'max ~50k reads/s', tone: 'amber', icon: 'gauge' }] },
        }),
        links: links(['ad', 'a2']),
        flows: [{ route: ['a2'], rate: 5, back: true }, { route: ['ad'], rate: 0.4, back: true }],
      },
    },
    {
      short: 'One box',
      chapter: 'problem',
      title: 'First draft: one very big cache box',
      body: [
        'The simplest cache is one large server with a lot of RAM. Cache-aside logic lives in the apps: read the cache, on a miss read the database and set the value.',
        'It fails on every axis we just measured. A 256 GB box holds a quarter of the working set, so hit rate stalls around 85% and the database gets 300,000 reads a second. Two million requests a second and 2 GB/s exceed one network card. And when it reboots, every read goes to the database at once.',
      ],
      changes: ['+ One 256 GB cache server', '+ Cache-aside in the apps', '~ Hit rate ~85%: DB overloaded'],
      metrics: { hit: 85, p99: 3, db: 300000 },
      scene: {
        entities: ents(['apps', 'db', 'n2'], {
          n2: { label: 'one big cache', sub: '256 GB RAM', state: 'hot', load: 0.95, tags: [{ text: 'NIC full', tone: 'red', icon: 'alert' }] },
          db: { state: 'hot', load: 0.95, tags: [{ text: '300k reads/s', tone: 'red', icon: 'alert' }] },
        }),
        links: links(['ad', 'a2']),
        flows: [{ route: ['a2'], rate: 4, back: true }, { route: ['ad'], kind: 'heavy', rate: 2, back: true }],
      },
    },
    {
      short: 'mod N',
      chapter: 'problem',
      title: 'Spread keys with hash mod N, then add a node',
      predict: {
        question: 'Keys go to node hash(key) mod N. We grow from 4 nodes to 5. Roughly what share of keys now map to a different node?',
        hint: 'A key stays put only if hash mod 4 equals hash mod 5.',
      },
      body: [
        'Use many nodes and pick one per key with `hash(key) % N`. Load spreads evenly and every client computes the same answer with no coordination. Hit rate climbs to 98%.',
        'Then traffic grows and we add a fifth node. A key stays where it was only when `hash % 4 == hash % 5`, which holds for about **1 key in 5**. The other 80% now look for their value on the wrong node, miss, and fall through to the database. Hit rate drops to about 20%, and the database receives over a million reads a second. Removing a dead node does the same.',
      ],
      callout: { kind: 'warn', text: 'With mod N, every membership change is a near-total cache flush. That is the opposite of what you want while scaling up under load.' },
      changes: ['+ 4 nodes, node = hash(key) % N', '+ Fifth node added', '~ ~80% of keys remap', '~ Hit rate 98% → ~20%'],
      metrics: { hit: 20, p99: 1, db: 1600000 },
      scene: {
        entities: ents(['apps', 'db', ...nodes, 'n5'], {
          apps: { tags: [{ text: 'hash(key) % 5', icon: 'hash' }] },
          n1: { load: 0.2, tags: [{ text: 'keys moved', tone: 'amber', icon: 'refresh' }] },
          n3: { load: 0.2, tags: [{ text: 'keys moved', tone: 'amber', icon: 'refresh' }] },
          n5: { state: 'new', load: 0.1 },
          db: { state: 'down', load: 1, tags: [{ text: '1.6M reads/s', tone: 'red', icon: 'alert' }] },
        }),
        links: links(['ad', ...direct, 'a5'], { ad: { fail: 0.5 } }),
        flows: [{ route: [[...direct, 'a5']], pick: 'rr', rate: 3, back: true }, { route: ['ad'], kind: 'heavy', rate: 3 }],
      },
    },
    {
      short: 'Ring',
      chapter: 'technique',
      title: 'Consistent hashing with virtual nodes',
      body: [
        'Hash both nodes and keys onto the same circle of numbers. A key belongs to the first node clockwise from its hash. Add a node and it takes over only the arcs just before its own points, roughly **1/N of the keys**; every other key stays where it was. Remove one and only its keys move, to its neighbours.',
        'With one point per node the arcs are uneven, and a dead node dumps all its keys on a single neighbour. So each physical node gets **many virtual nodes**, say 100 to 200 points on the ring. Arcs average out, a lost node\'s keys spread across all the others, and a bigger machine can simply take more points. Rendezvous hashing and jump hash solve the same problem with different trade-offs.',
      ],
      callout: { kind: 'tip', text: '**Consistent Hashing** animates the ring step by step.' },
      changes: ['~ hash % N → hash ring', '+ ~150 virtual nodes per node', '~ Adding a node moves ~1/N of keys', '~ Hit rate dips briefly, then back to 98%'],
      metrics: { hit: 98, p99: 0.6, db: 40000 },
      scene: {
        entities: ents(['apps', 'db', ...nodes, 'n5'], {
          apps: { tags: [{ text: 'ring: 750 points', icon: 'network' }] },
          n5: { state: 'new', load: 0.4, tags: [{ text: 'took ~20% of keys', tone: 'green', icon: 'check' }] },
          n1: { load: 0.4 },
          n2: { load: 0.4 },
          n3: { load: 0.4 },
          n4: { load: 0.4 },
        }),
        links: links(['ad', ...direct, 'a5']),
        flows: [{ route: [[...direct, 'a5']], pick: 'rr', rate: 3, back: true }, { route: ['ad'], rate: 0.3, back: true }],
      },
      go: {
        code: `type Ring struct {
	points []uint32          // sorted virtual-node hashes
	owner  map[uint32]string // point → node address
}

func NewRing(nodes []string, vnodes int) *Ring {
	r := &Ring{owner: make(map[uint32]string)}
	for _, n := range nodes {
		for i := range vnodes {
			p := hash32(n + "#" + strconv.Itoa(i))
			r.points, r.owner[p] = append(r.points, p), n
		}
	}
	slices.Sort(r.points)
	return r
}

// Node returns the first point clockwise from the key's hash.
func (r *Ring) Node(key string) string {
	i, _ := slices.BinarySearch(r.points, hash32(key))
	if i == len(r.points) {
		i = 0 // wrap around
	}
	return r.owner[r.points[i]]
}`,
        caption: '`hash32` can be FNV-1a from `hash/fnv`. Lookups are a binary search over a few thousand points: well under a microsecond. Build a new `Ring` on each membership change and swap it in with an `atomic.Pointer[Ring]`.',
        lesson: 'b4-repl-consistent-hashing',
      },
    },
    {
      short: 'Routing',
      chapter: 'tradeoff',
      title: 'Who holds the ring: client or proxy?',
      body: [
        '**Client-side routing:** a library in every app holds the ring and talks to nodes directly. One network hop, no extra servers. But every language needs the library, every app must get ring updates quickly, and 2,000 app processes each open connections to all 20 nodes.',
        '**A proxy tier** (mcrouter and twemproxy are well-known examples) holds the ring instead. Apps speak the plain protocol to a local or nearby proxy, which pools connections, routes, retries and can mirror traffic. It costs a hop, around a tenth of a millisecond in one zone, plus servers to run. A third style puts routing in the nodes: Redis Cluster splits keys into 16,384 hash slots and replies `MOVED` to a client that asked the wrong node.',
      ],
      callout: { kind: 'insight', text: 'The ring is configuration that must be identical everywhere. Fewer holders (a proxy tier) means fewer places for it to drift.' },
      changes: ['+ Proxy tier holds the ring', '+ Connection pooling to nodes', '~ +~0.1 ms per request', '~ Apps need only a plain client'],
      metrics: { hit: 98, p99: 0.8, db: 40000 },
      scene: {
        entities: ents(['apps', 'proxy', 'db', ...nodes], {
          proxy: { state: 'new', tags: [{ text: 'pools connections', icon: 'merge' }] },
          apps: { go: 'net.Conn', tags: [{ text: 'plain protocol', icon: 'file' }] },
        }),
        links: links(['ap', 'ad', ...viaProxy]),
        flows: [{ route: ['ap', viaProxy], pick: 'rr', rate: 3, back: true }, { route: ['ad'], rate: 0.3, back: true }],
      },
    },
    {
      short: 'Eviction',
      chapter: 'technique',
      title: 'Inside one node: what to throw away',
      body: [
        'Each node fills up, so a `set` must evict something. **LRU** (least recently used) drops the key untouched the longest: a hash map plus a doubly linked list, O(1) for every operation. It is a good default, but one batch job scanning a million cold keys can push out the whole hot set. **LFU** (least frequently used) keeps keys that are popular over time and resists scans, at the cost of slowly forgetting old favourites unless counts decay.',
        'Real servers approximate: memcached keeps separate LRUs per slab class of item size, and Redis samples a few keys and evicts the best candidate instead of keeping a perfect list. TTLs expire lazily (checked on read) plus a background sweep. Inside the node, shard the map across many locks so cores do not queue on one mutex.',
      ],
      callout: { kind: 'tip', text: 'Watch evictions per second. Evictions of keys with time left on their TTL mean the node is too small for its working set.' },
      changes: ['+ LRU eviction per node', '+ Lazy TTL expiry + sweep', '+ Map sharded across locks', '~ Hit rate 98% → 98.5%'],
      metrics: { hit: 98.5, p99: 0.8, db: 30000 },
      scene: {
        entities: ents(['apps', 'proxy', 'db', ...nodes], {
          n2: { load: 0.9, tags: [{ text: 'evict LRU tail', icon: 'undo' }, { text: '64 lock shards', icon: 'lock' }] },
        }),
        links: links(['ap', 'ad', ...viaProxy]),
        flows: [{ route: ['ap', viaProxy], pick: 'rr', rate: 3, back: true }, { route: ['p2'], kind: 'write', rate: 1 }, { route: ['ad'], rate: 0.25, back: true }],
      },
      go: {
        code: `// LRU is one shard of a node's memory; ll's front is the most recent.
type LRU struct {
	mu    sync.Mutex
	max   int
	ll    *list.List               // of *entry{key, val}
	items map[string]*list.Element // key → its element in ll
}

func (c *LRU) Set(key string, val []byte) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if el, ok := c.items[key]; ok {
		el.Value.(*entry).val = val
		c.ll.MoveToFront(el)
		return
	}
	c.items[key] = c.ll.PushFront(&entry{key: key, val: val})
	if c.ll.Len() > c.max { // full: drop the least recently used
		oldest := c.ll.Back()
		c.ll.Remove(oldest)
		delete(c.items, oldest.Value.(*entry).key)
	}
}`,
        caption: '`container/list` gives the O(1) move-to-front. `Get` does the same map lookup plus `MoveToFront`. A node runs many of these shards, one per lock, picked by key hash.',
        lesson: 'l5-in-memory-cache',
      },
    },
    {
      short: 'Failover',
      chapter: 'technique',
      title: 'A node dies: replicate, or survive the misses',
      predict: {
        question: 'One of 20 nodes dies and its keys are simply gone. The fleet serves 2M reads a second. How many extra reads per second hit the database?',
        hint: 'One node owns about 1/20 of the keys.',
      },
      body: [
        'Losing one of 20 nodes loses about 5% of the keys: **100,000 extra database reads a second**, double what the database can take. "It is only a cache" just took the site down. Two answers, often combined: keep enough database headroom for one lost node, or **replicate** so each key also lives on the next node clockwise on the ring.',
        'With replicas, reads go to the primary and fail over to the replica; writes and deletes go to both. Replicas can drift (a delete that reaches one copy but not the other), so keep TTLs as a safety net. Detect failure with heartbeats or gossip, and require several misses before declaring a node dead: a node marked dead and alive again every few seconds churns keys more than a real outage.',
      ],
      callout: { kind: 'warn', text: 'A slow node is worse than a dead one: clients keep waiting on it. Use short timeouts and treat a node that keeps timing out as down.' },
      changes: ['+ Each key on its ring successor too', '+ Reads fail over to the replica', '+ Heartbeats to membership', '~ Node loss: +~5k DB reads/s, not +100k'],
      metrics: { hit: 98, p99: 0.9, db: 35000 },
      scene: {
        entities: ents(['apps', 'proxy', 'registry', 'db', ...nodes], {
          n2: { state: 'down', load: 0, tags: [{ text: 'node lost', tone: 'red', icon: 'alert' }] },
          n3: { load: 0.7, tags: [{ text: 'serving as replica', tone: 'green', icon: 'layers' }] },
          registry: { state: 'new' },
        }),
        links: links(['ap', 'ad', ...viaProxy, 'r12', 'r34', 'rp', 'h1'], { p2: { style: 'cut' } }),
        flows: [
          { route: ['ap', ['p1', 'p3', 'p4']], pick: 'rr', rate: 3, back: true },
          { route: ['p2'], kind: 'fail', rate: 0.5 },
          { route: ['r34'], kind: 'write', rate: 0.6 },
          { route: ['h1'], kind: 'ping', bounce: true, rate: 0.4 },
          { route: ['ad'], rate: 0.3, back: true },
        ],
      },
    },
    {
      short: 'Hot keys',
      chapter: 'case',
      title: 'Case: one key gets 300,000 reads a second',
      body: [
        'A celebrity posts and their profile key gets 300,000 reads a second. Consistent hashing sends every one to the same node, which can do about 100,000. That node\'s p99 goes from under a millisecond to 40 ms, and everything else that lives on it slows down too.',
        'First, find it: sample keys in the proxy or client and keep a top-K of the busiest. Then spread it. An **L1 cache** inside each app process holds the hottest keys for 1–5 seconds, so most reads never leave the process. **Key splitting** stores N copies (`profile:42#0` … `#9`) on different nodes; readers pick one at random and writers update all N. Both trade a few seconds of staleness for spread load.',
      ],
      callout: { kind: 'insight', text: 'Even hashing spreads keys, not traffic. A single key can always outgrow a single node.' },
      changes: ['+ Top-K hot key sampling', '+ In-process L1 cache, 2 s TTL', '+ Hot keys split into 10 copies', '~ Hot node p99 40 ms → 0.9 ms'],
      metrics: { hit: 99, p99: 0.9, db: 30000 },
      scene: {
        entities: ents(['apps', 'proxy', 'db', ...nodes], {
          apps: { tags: [{ text: 'L1: 2 s TTL', icon: 'zap' }] },
          proxy: { tags: [{ text: 'top-K sampling', icon: 'eye' }] },
          n1: { load: 0.6, tags: [{ text: 'profile:42#3', tone: 'violet' }] },
          n3: { load: 0.6, tags: [{ text: 'profile:42#7', tone: 'violet' }] },
        }),
        links: links(['ap', 'ad', ...viaProxy]),
        flows: [{ route: ['ap', viaProxy], pick: 'rr', rate: 3, back: true }, { route: ['ap', ['p1', 'p3']], pick: 'rr', kind: 'mine', rate: 1.5 }, { route: ['ad'], rate: 0.25, back: true }],
      },
    },
    {
      short: 'Stampede',
      chapter: 'technique',
      title: 'When a hot key expires: the stampede',
      predict: {
        question: 'A key read 20,000 times a second expires. Loading it from the database takes 50 ms. How many requests miss and go to the database before it is back in the cache?',
        hint: 'Every read in that 50 ms window finds nothing.',
      },
      body: [
        'In the 50 ms it takes to reload a popular key, about 1,000 requests miss and all ask the database for the same row. That is a **cache stampede** (or thundering herd), and with an expensive query it can take the database down.',
        'Layer the defences. In each app, **single-flight** the load so only one goroutine per key calls the database and the rest wait for its result. At the cache, give the first misser a short **lease** and tell the others to retry in a few milliseconds or accept a slightly stale value; Facebook\'s memcache paper describes this. Add **jitter** to TTLs so keys set together do not expire together, and refresh very hot keys early, before they expire.',
      ],
      callout: { kind: 'tip', text: 'Serving a value a few seconds stale while one request refreshes it is almost always better than serving nothing while a thousand requests refresh it.' },
      changes: ['+ singleflight per key in each app', '+ Leases: one filler per key', '+ Jittered TTLs', '~ DB spike 1,000 queries → ~1 per app'],
      metrics: { hit: 99, p99: 0.9, db: 30000 },
      scene: {
        entities: ents(['apps', 'proxy', 'db', ...nodes], {
          apps: { tags: [{ text: 'singleflight', icon: 'merge' }] },
          n2: { tags: [{ text: 'lease: 1 filler', icon: 'key' }] },
          db: { load: 0.4, tags: [{ text: '1 query, not 1,000', tone: 'green', icon: 'check' }] },
        }),
        links: links(['ap', 'ad', ...viaProxy]),
        flows: [{ route: ['ap', viaProxy], pick: 'rr', rate: 3, back: true }, { route: ['ad'], kind: 'heavy', rate: 0.4, back: true }],
      },
      go: {
        code: `var loads singleflight.Group

func (s *Store) Get(ctx context.Context, key string) ([]byte, error) {
	if v, ok := s.l1.Get(key); ok { // in-process, seconds-long TTL
		return v, nil
	}
	if v, err := s.cache.Get(ctx, key); err == nil {
		s.l1.Set(key, v)
		return v, nil
	}
	// Miss: one goroutine per key loads, the others share its result.
	v, err, _ := loads.Do(key, func() (any, error) {
		b, err := s.db.Load(ctx, key)
		if err == nil {
			s.cache.Set(ctx, key, b, jitter(5*time.Minute))
		}
		return b, err
	})
	if err != nil {
		return nil, err
	}
	return v.([]byte), nil
}`,
        caption: '`golang.org/x/sync/singleflight` collapses concurrent loads of one key inside a process. The shared call uses the first caller\'s `ctx`; if that matters, load with a detached context and its own timeout.',
        lesson: 'b5-cache-invalidation-stampede',
      },
    },
    {
      short: 'Add a node',
      chapter: 'case',
      title: 'Case: growing the fleet on a busy afternoon',
      body: [
        'Memory is at 85%, so we add a node. Its arcs of the ring start **empty**: about 1/21 of keys suddenly miss. Consistent hashing kept it to 5% instead of 80%, but 5% of 2M is still 100,000 extra database reads a second.',
        'So warm it in. Give the new node a few virtual points at first and raise its weight over an hour. Or, for a while, let a miss on the new node read through to the key\'s previous owner before the database (a cold node warmed from a warm one, another idea from Facebook\'s paper). Publish every ring change as a **numbered version** from one source of truth such as etcd or ZooKeeper, so all proxies switch together; clients on different ring versions read and write different nodes and serve stale data.',
      ],
      callout: { kind: 'warn', text: 'Never change the hash function or vnode naming in place. That remaps every key at once: the mod N disaster again, by configuration.' },
      changes: ['+ Node 5 joins with low weight', '~ Weight raised over an hour', '+ Miss reads through to old owner', '+ Ring changes versioned in one place'],
      metrics: { hit: 98.5, p99: 0.9, db: 38000 },
      scene: {
        entities: ents(['apps', 'proxy', 'registry', 'db', ...nodes, 'n5'], {
          n5: { state: 'new', load: 0.2, tags: [{ text: 'weight 20% → 100%', icon: 'trend' }] },
          registry: { tags: [{ text: 'ring v42 → v43', icon: 'refresh' }] },
        }),
        links: links(['ap', 'ad', ...viaProxy, 'p5', 'rp']),
        flows: [{ route: ['ap', [...viaProxy, 'p5']], pick: 'weights', weights: [0.24, 0.24, 0.24, 0.24, 0.04], rate: 3, back: true }, { route: ['rp'], kind: 'write', rate: 0.3 }, { route: ['ad'], rate: 0.35, back: true }],
      },
    },
    {
      short: 'Run it',
      chapter: 'insight',
      title: 'Day two: consistency, monitoring, security, cost',
      body: [
        '**Consistency.** After a database write, *delete* the key rather than setting it, so two racing writers cannot leave an old value behind. A reader can still put back a stale value it read just before the delete; leases close that gap, and TTLs bound how long any mistake lives.',
        '**Watch:** hit rate per key prefix (one service\'s bad keys hide in a fleet-wide average), evictions, memory, p99 per node, connections, NIC throughput and the hot-key top-K. Alert on hit rate falling below the level the database can survive, since that predicts the outage before it happens.',
        '**Security and cost.** Keep nodes on a private network with authentication and TLS where supported, and prefix keys per service or tenant so one cannot read or flush another\'s data. RAM is the bill: size by working set, not total data, and check what a few extra points of hit rate are worth in database load.',
      ],
      callout: { kind: 'tip', text: 'Plan capacity for N−1: with any one node gone, can the remaining nodes and the database carry peak traffic?' },
      changes: ['+ Delete on write, TTL as backstop', '+ Hit rate alerts per key prefix', '+ Private network, auth, key prefixes', '+ Capacity planned for N−1'],
      metrics: { hit: 98.5, p99: 0.9, db: 30000 },
      scene: {
        entities: ents(['apps', 'proxy', 'registry', 'db', ...nodes, 'n5', 'monitor'], {
          monitor: { state: 'new', tags: [{ text: 'alert: hit < 97.5%', tone: 'amber', icon: 'activity' }] },
          apps: { tags: [{ text: 'delete on write', icon: 'undo' }] },
        }),
        links: links(['ap', 'ad', ...viaProxy, 'p5', 'rp', 'r12', 'm4']),
        flows: [{ route: ['ap', [...viaProxy, 'p5']], pick: 'rr', rate: 3, back: true }, { route: ['r12'], kind: 'write', rate: 0.5 }, { route: ['ad'], rate: 0.3, back: true }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'The finished cache fleet',
      body: [
        'Numbers first: 2M reads a second and a database that can take 50,000 set a hit-rate floor of 97.5%. Keys spread over about 20 nodes on a consistent-hash ring with virtual nodes, routed by a proxy tier or a smart client. Each node evicts with LRU and expires by TTL. Successor replicas and N−1 capacity keep a lost node from becoming a database outage; L1 caches and key splitting tame hot keys; single-flight, leases and jitter stop stampedes; new nodes warm in gradually under a versioned ring.',
        'To see the ring itself in slow motion, read **Consistent Hashing**.',
      ],
      metrics: { hit: 98.5, p99: 0.9, db: 30000 },
      scene: {
        entities: ents(['apps', 'proxy', 'registry', 'db', ...nodes, 'n5']),
        links: links(['ap', 'ad', ...viaProxy, 'p5', 'rp', 'r12', 'r34']),
        flows: [{ route: ['ap', [...viaProxy, 'p5']], pick: 'rr', rate: 3, back: true }, { route: ['r12'], kind: 'write', rate: 0.4 }, { route: ['ad'], rate: 0.3, back: true }],
      },
    },
  ],
  lessons: ['b4-repl-consistent-hashing', 'b5-cache-invalidation-stampede', 'l5-in-memory-cache', 'b4-coord-failure-detection', 'b5-part-rebalancing', 'b8-design-key-value-store'],
  goTakeaway:
    'In Go, the ring is an immutable value: a sorted `[]uint32` of virtual-node hashes searched with `slices.BinarySearch`, rebuilt on each membership change and published through an `atomic.Pointer[Ring]` so request goroutines never lock to route. A node\'s memory is many `container/list` LRUs, each behind its own `sync.Mutex`, chosen by key hash. On the client side, `golang.org/x/sync/singleflight` collapses concurrent misses, a small in-process map with short TTLs acts as the L1 for hot keys, and every cache call carries a tight `context.WithTimeout` so a slow node degrades to a miss instead of a stall.',
  thinking: {
    model: 'A distributed cache is a hash table spread over machines, with the database standing behind it. Every design choice is judged by one question: what does the database see when something changes or fails?',
    questions: [
      'What hit rate does the database need to survive, and what working set does that imply?',
      'When a node joins or leaves, what fraction of keys moves?',
      'Where does the key-to-node map live, and how do all holders agree on its version?',
      'If one node dies or slows down, how much extra load reaches the database?',
      'Which single keys could outgrow a single node, and how would we spot them?',
      'How stale may a value be, and what removes a wrong value if a delete is missed?',
    ],
    approach: [
      'Turn reads per second and database capacity into a minimum hit rate.',
      'Size nodes from working set, RAM and network, then add N−1 headroom.',
      'Partition with consistent hashing and virtual nodes; choose client, proxy or server-side routing.',
      'Pick eviction per node and TTL rules, then decide on replication versus database headroom.',
      'Plan for skew: hot-key detection, L1 caches, key splitting, stampede protection.',
      'Write the runbook for adding and removing nodes, and alert on the hit-rate floor.',
    ],
    rulesOfThumb: [
      'Delete cache keys on write instead of setting them; let the next read fill the cache.',
      'Every cache entry gets a TTL, even when you also invalidate on write.',
      'Treat a slow cache node as down after a short timeout; a miss is cheaper than a stall.',
      'Never change the hash function in place; plan a migration as for a database.',
    ],
    misconceptions: [
      { myth: 'Losing a cache node is harmless because the data is in the database.', reality: 'The data is safe, but the database suddenly gets that node\'s share of reads. If it cannot carry them, a cache failure becomes a site outage.' },
      { myth: 'Consistent hashing spreads load evenly.', reality: 'It spreads keys roughly evenly. Traffic per key is wildly skewed, so a single hot key can still overload one node.' },
    ],
    models: ['estimate-first', 'what-if-it-fails', 'blast-radius'],
  },
  modelNote: 'A conceptual model: four cache boxes stand for a fleet of about twenty, request rates, sizes, hit rates and latencies are illustrative round numbers, and packet rates are slowed down so they can be followed.',
}
