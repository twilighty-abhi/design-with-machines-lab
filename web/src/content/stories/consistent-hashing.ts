import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Ring positions: 0° at the top of the screen, angles grow clockwise. The ring is laid out in
// screen space (sx to the right, sy down; one sy unit is half an sx unit on screen) and turned
// into board coordinates, so it reads as a circle whatever the isometric projection does.
const RX = 14
const RY = 24
const board = (sx: number, sy: number) => ({ x: Math.round(((sx - sy) / 2) * 100) / 100, y: Math.round(((sx + sy) / 2) * 100) / 100 })
const at = (deg: number, r = 1) => {
  const rad = (deg * Math.PI) / 180
  return board(r * RX * Math.sin(rad), -r * RY * Math.cos(rad))
}
const node = (name: string, deg: number, share: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'cache', ...at(deg), label: `cache-${name}`, sub: `at ${deg}° · ${share}% of keys`, load: Math.min(1, share / 55), ...extra,
})
const client = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 0, y: 0, label: 'session-api', sub: 'Go service', go: 'ring.Owner(key)', ...extra,
})
const key = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'kv', ...at(120, 1.45), label: 'cart:9f2', sub: 'hash at 120°', ...extra,
})

// Initial ring: A 30°, B 95°, C 210°, D 300°. A key belongs to the next node clockwise.
const ring4 = (a: Partial<SceneEntity> = {}, b: Partial<SceneEntity> = {}, c: Partial<SceneEntity> = {}, d: Partial<SceneEntity> = {}) => ({
  a: node('a', 30, 25, a),
  b: node('b', 95, 18, b),
  c: node('c', 210, 32, c),
  d: node('d', 300, 25, d),
})
const ringLinks4: Record<string, SceneLink> = {
  ab: { from: 'a', to: 'b', style: 'dashed' },
  bc: { from: 'b', to: 'c', style: 'dashed' },
  cd: { from: 'c', to: 'd', style: 'dashed' },
  da: { from: 'd', to: 'a', style: 'dashed' },
}
const ringLinks5 = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ab: { from: 'a', to: 'b', style: 'dashed', ...extra.ab },
  be: { from: 'b', to: 'e', style: 'dashed', ...extra.be },
  ec: { from: 'e', to: 'c', style: 'dashed', ...extra.ec },
  cd: { from: 'c', to: 'd', style: 'dashed', ...extra.cd },
  da: { from: 'd', to: 'a', style: 'dashed', ...extra.da },
})
const clientLinks = (ids: string[]): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [`k${id}`, { from: 'client', to: id }]))
const traffic = (ids: string[], weights: number[], rate = 3.5) => ({
  route: [ids.map((id) => `k${id}`)], pick: 'weights' as const, weights, rate, back: true,
})

// After D fails: A 30°, B 95°, E 160°, C 210°. A owns 210°→30° = 50%.
const afterFail = (a: Partial<SceneEntity> = {}, extra: Partial<SceneEntity> = {}) => ({
  client: client(),
  a: node('a', 30, 50, { state: 'hot', ...a }),
  b: node('b', 95, 18, extra),
  e: node('e', 160, 18, extra),
  c: node('c', 210, 14, extra),
  d: node('d', 300, 0, { state: 'down', sub: 'failed' }),
})

const evenRing = (tags = true): Scene => ({
  entities: {
    client: client(),
    a: node('a', 30, 25, { state: 'ok', sub: 'at 30° · 200 vnodes', tags: tags ? [{ text: '25%', icon: 'gauge' }] : undefined }),
    b: node('b', 95, 25, { sub: 'at 95° · 200 vnodes', tags: tags ? [{ text: '24%', icon: 'gauge' }] : undefined }),
    e: node('e', 160, 25, { sub: 'at 160° · 200 vnodes', tags: tags ? [{ text: '26%', icon: 'gauge' }] : undefined }),
    c: node('c', 210, 25, { sub: 'at 210° · 200 vnodes', tags: tags ? [{ text: '25%', icon: 'gauge' }] : undefined }),
    d: node('d', 300, 0, { state: 'down', sub: 'failed' }),
  },
  links: { ...ringLinks5({ cd: { style: 'off' }, da: { style: 'off' } }), ...clientLinks(['a', 'b', 'e', 'c']) },
  flows: [traffic(['a', 'b', 'e', 'c'], [0.25, 0.24, 0.26, 0.25])],
})

export const story: Story = {
  id: 'consistent-hashing',
  part: 'data',
  title: 'Consistent Hashing',
  summary: 'Add or remove a node and move only a small slice of keys, with virtual nodes to keep it even.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'moved', label: 'Keys moved', unit: 'pct', good: 'low' },
    { id: 'hit', label: 'Cache hit rate', unit: 'pct', good: 'high' },
    { id: 'maxShare', label: 'Biggest node share', unit: 'pct', good: 'low' },
    { id: 'db', label: 'Database load', unit: 'pct', good: 'low' },
  ],
  legend: ['req', 'res', { kind: 'mine', label: 'the key we follow' }, { kind: 'write', label: 'replica copy' }, { kind: 'heavy', label: 'cache miss to the DB' }, 'fail'],
  goals: [
    { text: 'Why hash % N reshuffles almost every key', step: 0 },
    { text: 'Placing nodes and keys on a hash ring', step: 1 },
    { text: 'Adding or removing a node moves one arc', step: 3 },
    { text: 'Virtual nodes even out the load', step: 6 },
    { text: 'Replicas on the next distinct nodes clockwise', step: 7 },
    { text: 'Rolling out membership changes safely', step: 8 },
  ],
  steps: [
    {
      short: 'Modulo churn',
      chapter: 'problem',
      predict: { question: 'Four cache nodes picked by hash(key) % 4. We switch to % 5. Roughly what share of keys still land on the same node?', hint: 'A key stays put only when its remainder mod 4 and mod 5 happen to agree.' },
      title: 'One more cache, almost every key misses',
      body: [
        'Our Go `session-api` keeps carts in four cache nodes and picks one with `hash(key) % 4`. Black Friday is coming, so we add a fifth. Now it is `% 5`, and a key stays on the same node only when both remainders agree: about 1 key in 5.',
        'So 80% of lookups suddenly ask a node that has never seen that key. They all miss at once, fall through to the database, and the database falls over. Adding capacity caused an outage.',
      ],
      callout: { kind: 'warn', text: 'The ideal when going from 4 to 5 nodes is to move 1/5 of the keys, the share the new node should own, and nothing else.' },
      metrics: { moved: 80, hit: 20, maxShare: 20, db: 98 },
      scene: {
        entities: {
          client: client({ ...board(0, -17), go: 'hash(key) % 5' }),
          a: { kind: 'cache', ...board(-22, 0), label: 'cache-a', sub: 'mostly misses', load: 0.3 },
          b: { kind: 'cache', ...board(-11, 0), label: 'cache-b', sub: 'mostly misses', load: 0.3 },
          c: { kind: 'cache', ...board(0, 0), label: 'cache-c', sub: 'mostly misses', load: 0.3 },
          d: { kind: 'cache', ...board(11, 0), label: 'cache-d', sub: 'mostly misses', load: 0.3 },
          e: { kind: 'cache', ...board(22, 0), label: 'cache-e', sub: 'empty', load: 0.3, state: 'new' },
          db: { kind: 'db', ...board(0, 17), label: 'carts db', load: 0.98, state: 'hot', tags: [{ text: 'stampede', tone: 'red', icon: 'alert' }] },
        },
        links: {
          ...clientLinks(['a', 'b', 'c', 'd', 'e']),
          kdb: { from: 'client', to: 'db', via: [[-5.5, -2.5]], label: 'misses', fail: 0.3 },
        },
        flows: [
          { route: [['ka', 'kb', 'kc', 'kd', 'ke']], pick: 'rr', rate: 2.5, kind: 'fail' },
          { route: ['kdb'], kind: 'heavy', rate: 3, back: true },
        ],
      },
    },
    {
      short: 'The ring',
      chapter: 'technique',
      title: 'Bend the hash space into a ring',
      body: [
        'Back to four nodes. Take every possible 32-bit hash value, 0 to 2³² − 1, and join the ends into a circle. Then hash each node\'s *name* and place the node at that point. The positions are wherever the hash lands, not evenly spaced.',
        'Nothing about this layout depends on how many nodes there are. That is the whole trick.',
      ],
      callout: { kind: 'insight', text: 'Placement now depends on positions on the ring, not on N. Adding a node adds one point; every other point stays put.' },
      changes: ['− hash % N', '+ Hash ring', '~ Nodes placed at hash(name)'],
      metrics: { moved: 0, hit: 95, maxShare: 32, db: 25 },
      scene: {
        entities: { client: client(), ...ring4() },
        links: { ...ringLinks4, ...clientLinks(['a', 'b', 'c', 'd']) },
        flows: [traffic(['a', 'b', 'c', 'd'], [0.25, 0.18, 0.32, 0.25], 2.5)],
      },
    },
    {
      short: 'Clockwise',
      chapter: 'technique',
      title: 'A key belongs to the next node clockwise',
      body: [
        'Hash the key with the same function. `cart:9f2` lands at 120°. Walk clockwise from there and stop at the first node: cache-c at 210°. That node owns the key.',
        'In code the ring is a sorted slice of node positions, and "walk clockwise" is a binary search for the first position at or after the key\'s hash, wrapping to the start past the top.',
      ],
      callout: { kind: 'tip', text: 'Every client must use the same hash function and the same node list, or they will disagree about owners.' },
      changes: ['+ Key cart:9f2 at 120°', '~ Owner: first node clockwise (cache-c)'],
      metrics: { moved: 0, hit: 95, maxShare: 32, db: 25 },
      scene: {
        entities: { client: client(), ...ring4({}, {}, { tags: [{ text: 'owns cart:9f2', tone: 'violet', icon: 'key' }] }), key: key() },
        links: { ...ringLinks4, kk: { from: 'client', to: 'key' }, kc: { from: 'key', to: 'c', label: 'clockwise' } },
        flows: [{ route: ['kk', 'kc'], kind: 'mine', rate: 0.8, back: true, speed: 0.7 }],
      },
      go: {
        code: `type Ring struct {
	points []uint32          // sorted positions
	owner  map[uint32]string // position → node
}

func hashOf(s string) uint32 {
	h := fnv.New32a()
	h.Write([]byte(s))
	return h.Sum32()
}

// Owner returns the first node clockwise from key.
func (r *Ring) Owner(key string) string {
	k := hashOf(key)
	i := sort.Search(len(r.points), func(i int) bool { return r.points[i] >= k })
	if i == len(r.points) {
		i = 0 // past the top: wrap around
	}
	return r.owner[r.points[i]]
}`,
        caption: '`sort.Search` finds the first position at or after the key\'s hash in O(log n). Wrapping to index 0 is what makes the line a ring.',
        lesson: 'b4-repl-consistent-hashing',
      },
    },
    {
      short: 'Add a node',
      chapter: 'solution',
      predict: { question: 'cache-e hashes to 160°, between cache-b at 95° and cache-c at 210°. Which keys change owner, and which node loses them?', hint: 'Keys walk clockwise to the first node they meet.' },
      title: 'A new node takes one arc',
      body: [
        'Now add cache-e. Its name hashes to 160°, between cache-b (95°) and cache-c (210°). It takes over exactly the keys from 95° to 160°, the ones that used to walk past that spot to reach cache-c. `cart:9f2` is one of them.',
        'Every other key keeps its owner. Here 18% of keys move, close to the ideal 20%, and only cache-c gives anything up. The cache stays mostly warm and the database barely notices.',
      ],
      callout: { kind: 'insight', text: 'Adding the k-th node moves about 1/k of the keys, all of them into the new node.' },
      changes: ['+ cache-e at 160°', '~ Keys 95°–160° move from c to e', '~ Keys moved 80% → 18%'],
      metrics: { moved: 18, hit: 78, maxShare: 25, db: 40 },
      scene: {
        entities: {
          client: client(),
          ...ring4({}, {}, { sub: 'at 210° · 14% of keys', load: 0.25 }),
          e: node('e', 160, 18, { state: 'new' }),
          key: key({ tags: [{ text: 'moved to e', tone: 'violet', icon: 'refresh' }] }),
        },
        links: { ...ringLinks5(), kk: { from: 'client', to: 'key' }, ke: { from: 'key', to: 'e', label: 'clockwise' } },
        flows: [{ route: ['kk', 'ke'], kind: 'mine', rate: 0.8, back: true, speed: 0.7 }],
      },
    },
    {
      short: 'Node fails',
      chapter: 'technique',
      title: 'A failed node hands over one arc too',
      body: [
        'Now cache-d dies. Its keys, from 210° to 300°, simply continue clockwise to the next node, cache-a. Nodes b, c and e are untouched.',
        'Compare that with `% N`, where losing one node would also move about 80% of keys.',
      ],
      callout: { kind: 'tip', text: 'Amazon\'s Dynamo paper, Cassandra and many client-side cache libraries place data with a ring like this.' },
      changes: ['− cache-d failed', '~ Keys 210°–300° move to cache-a', '~ Other nodes unchanged'],
      metrics: { moved: 25, hit: 72, maxShare: 50, db: 45 },
      scene: {
        entities: afterFail({ tags: [{ text: 'took d\'s arc', tone: 'amber', icon: 'merge' }] }),
        links: { ...ringLinks5({ cd: { style: 'cut' }, da: { style: 'cut' } }), ...clientLinks(['a', 'b', 'e', 'c', 'd']) },
        flows: [
          traffic(['a', 'b', 'e', 'c'], [0.5, 0.18, 0.18, 0.14]),
          { route: ['kd'], kind: 'fail', rate: 0.5 },
        ],
      },
    },
    {
      short: 'Uneven',
      chapter: 'problem',
      title: 'Random points make uneven arcs',
      body: [
        'Look at the shares now. cache-a owns everything from 210° round to 30°: half the ring and half the traffic. cache-c owns 14%. Nodes land wherever their hash puts them, and with only a few points luck decides who works hardest.',
        'A failure made it worse: cache-d\'s whole share fell on a single neighbour instead of being spread out.',
      ],
      callout: { kind: 'warn', text: 'Uneven arcs mean uneven load, the very hot spot we were trying to avoid.' },
      changes: ['~ cache-a: 50% of keys', '~ cache-c: 14% of keys', '− One node does 3× the work of another'],
      metrics: { moved: 0, hit: 95, maxShare: 50, db: 25 },
      scene: {
        entities: afterFail({ tags: [{ text: '50% of keys', tone: 'red', icon: 'alert' }] }),
        links: { ...ringLinks5({ cd: { style: 'off' }, da: { style: 'off' } }), ...clientLinks(['a', 'b', 'e', 'c']) },
        flows: [traffic(['a', 'b', 'e', 'c'], [0.5, 0.18, 0.18, 0.14])],
      },
    },
    {
      short: 'Virtual nodes',
      chapter: 'solution',
      predict: { question: 'If each cache owns 200 small arcs scattered round the ring instead of one big arc, what happens to its keys when it fails?' },
      title: 'Virtual nodes: many points per node',
      body: [
        'Give each node many positions by hashing `cache-a#0`, `cache-a#1` … `cache-a#199`. These are **virtual nodes**. Each physical node now owns hundreds of small arcs scattered around the ring, and the sum of many small random arcs is close to even.',
        'When a node leaves, its small arcs fall to many different neighbours, so its load spreads over everyone instead of landing on one node. A bigger machine can simply get more virtual nodes.',
      ],
      callout: { kind: 'tip', text: 'More virtual nodes give a smoother split but a bigger ring to search and store. Somewhere from tens to a few hundred per node is common.' },
      changes: ['+ 200 virtual nodes per cache', '~ Biggest share 50% → 26%', '~ A failed node\'s keys spread over all'],
      metrics: { moved: 0, hit: 95, maxShare: 26, db: 25 },
      scene: {
        ...evenRing(),
        entities: {
          ...evenRing().entities,
          v1: { kind: 'cache', ...at(60, 1.4), label: 'c#41', sub: 'virtual node', state: 'ghost' },
          v2: { kind: 'cache', ...at(250, 1.4), label: 'b#12', sub: 'virtual node', state: 'ghost' },
          v3: { kind: 'cache', ...at(340, 1.4), label: 'e#3', sub: 'virtual node', state: 'ghost' },
        },
      },
      go: {
        code: `func New(nodes []string, vnodes int) *Ring {
	r := &Ring{owner: make(map[uint32]string)}
	for _, n := range nodes {
		for v := range vnodes {
			p := hashOf(n + "#" + strconv.Itoa(v))
			if _, taken := r.owner[p]; taken {
				continue // rare collision: first one wins
			}
			r.owner[p] = n
			r.points = append(r.points, p)
		}
	}
	slices.Sort(r.points)
	return r
}`,
        caption: 'Each node is hashed `vnodes` times under different names. `Owner` does not change at all: it still finds the next point and looks up which node it belongs to.',
        lesson: 'b4-repl-consistent-hashing',
      },
    },
    {
      short: 'Replicas',
      chapter: 'technique',
      title: 'Copies on the next nodes clockwise',
      body: [
        'For a data store (not just a cache) one copy is not enough. Keep each key on its owner plus the next two **distinct** physical nodes clockwise. `cart:9f2` at 120° lives on e, then c, then a.',
        'With virtual nodes, the next point clockwise may belong to a node already chosen, so skip it. Careful systems also skip nodes in the same rack or zone, so one failure cannot take all three copies.',
      ],
      callout: { kind: 'insight', text: 'If cache-e fails, c and a still hold the key, and the ring already says who should take e\'s place.' },
      changes: ['+ Three copies per key', '~ Skip points of nodes already chosen'],
      metrics: { moved: 0, hit: 95, maxShare: 26, db: 25 },
      scene: {
        entities: {
          ...evenRing(false).entities,
          e: node('e', 160, 25, { sub: 'copy 1 (owner)', tags: [{ text: 'cart:9f2', tone: 'violet', icon: 'key' }] }),
          c: node('c', 210, 25, { sub: 'copy 2', tags: [{ text: 'cart:9f2', tone: 'violet', icon: 'key' }] }),
          a: node('a', 30, 25, { sub: 'copy 3', tags: [{ text: 'cart:9f2', tone: 'violet', icon: 'key' }] }),
          key: key(),
        },
        links: {
          ...ringLinks5({ cd: { style: 'off' }, da: { style: 'off' } }),
          ca: { from: 'c', to: 'a', style: 'dashed', via: [[-13.9, -6.6]] },
          kk: { from: 'client', to: 'key' },
          ke: { from: 'key', to: 'e' },
        },
        flows: [
          { route: ['kk', 'ke'], kind: 'mine', rate: 0.8, speed: 0.8 },
          { route: ['ec', 'ca'], kind: 'write', rate: 0.8, speed: 0.8 },
        ],
      },
      go: {
        code: `// Replicas walks clockwise and returns n distinct nodes.
func (r *Ring) Replicas(key string, n int) []string {
	k := hashOf(key)
	start := sort.Search(len(r.points), func(i int) bool { return r.points[i] >= k })
	var out []string
	for j := 0; j < len(r.points) && len(out) < n; j++ {
		node := r.owner[r.points[(start+j)%len(r.points)]]
		if !slices.Contains(out, node) {
			out = append(out, node)
		}
	}
	return out
}`,
        caption: 'The modulo on the index wraps the walk around the ring; `slices.Contains` skips virtual nodes of a machine already chosen.',
        lesson: 'b8-design-key-value-store',
      },
    },
    {
      short: 'Membership',
      chapter: 'technique',
      title: 'Changing the ring without a stampede',
      body: [
        'The ring is only as good as everyone\'s agreement on who is in it. If one `session-api` pod still has the old node list, it sends `cart:9f2` to cache-c while the others use cache-e, and both nodes fill with stale copies. So keep membership in one place (a config service, a coordination store or a gossip protocol), give each version a number, and have every client swap in the new ring at once with an atomic pointer.',
        'Change it gently. Add one node at a time and watch the miss rate and database load before the next. Do not eject a node on one missed health check: a node that flaps in and out moves its arcs back and forth and empties the cache each time. For a data store, the new node must first copy its arc from the old owner, and only then take ownership; until then reads fall back to the old owner.',
      ],
      callout: { kind: 'tip', text: 'Alert on ring version mismatch between clients and on a sudden jump in keys moved. Both mean membership is unstable, not that the cache is cold.' },
      changes: ['+ Membership service, ring v42', '~ Clients swap rings atomically', '~ One node added at a time'],
      metrics: { moved: 0, hit: 95, maxShare: 26, db: 25 },
      scene: {
        ...evenRing(false),
        entities: {
          ...evenRing(false).entities,
          client: client({ tags: [{ text: 'ring v42', icon: 'layers' }] }),
          members: { kind: 'registry', ...board(-27, 6), label: 'membership', sub: 'ring v42: a b c e', state: 'new' },
        },
        links: {
          ...evenRing(false).links,
          mc: { from: 'members', to: 'client', label: 'watch' },
        },
        flows: [
          traffic(['a', 'b', 'e', 'c'], [0.25, 0.24, 0.26, 0.25], 2.5),
          { route: ['mc'], kind: 'req', rate: 0.5 },
        ],
      },
    },
    {
      short: 'Limits',
      chapter: 'insight',
      title: 'What the ring does not fix',
      body: [
        'Consistent hashing balances **keys**, not **traffic**. One very hot key still lands on one node, and needs the tricks from Sharding: caching, splitting the key, or extra replicas for reads. A variant called *consistent hashing with bounded loads* caps each node at a little above the average and sends overflow keys on to the next node clockwise.',
        'It is also not the only way. **Rendezvous hashing** scores every node for each key and picks the highest score, with no ring at all. **Jump consistent hash** needs no stored ring and moves the minimum number of keys, but only works when nodes are numbered and you add or remove them at the end. Many systems instead use a fixed set of partitions with a stored assignment map.',
      ],
      callout: { kind: 'tip', text: 'Pick the simplest scheme that fits how your nodes come and go.' },
      changes: ['~ Same ring, a hot key on cache-b'],
      metrics: { moved: 0, hit: 95, maxShare: 26, db: 25 },
      scene: {
        ...evenRing(false),
        entities: { ...evenRing(false).entities, b: node('b', 95, 25, { sub: 'at 95° · 200 vnodes', load: 0.9, state: 'hot', tags: [{ text: 'one hot key', tone: 'red', icon: 'zap' }] }) },
        flows: [traffic(['a', 'b', 'e', 'c'], [0.2, 0.4, 0.2, 0.2])],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Hash nodes and keys onto the same ring and give each key to the next node clockwise. Adding or removing a node moves only the arc next to it, about 1/N of the keys, instead of nearly all of them with `% N`. Virtual nodes turn a few lumpy arcs into many small ones so load is even, and walking on to the next distinct nodes gives each key its replicas.',
        'Replicas on a ring raise a new question: when copies disagree, which answer is right? That is **CAP & Consistency**.',
      ],
      metrics: { moved: 0, hit: 95, maxShare: 26, db: 25 },
      scene: evenRing(),
    },
  ],
  lessons: ['b4-repl-consistent-hashing', 'b8-design-key-value-store', 'b5-part-rebalancing', 'l2-slices-package', 'b4-repl-multi-leader-leaderless'],
  goTakeaway:
    'A hash ring in Go is a small, satisfying type: a sorted `[]uint32` of points, a map from point to node, `hash/fnv` or `hash/crc32` for positions, and `sort.Search` (or `slices.BinarySearch`) for lookups. Build a new ring when membership changes and publish it with `atomic.Pointer` so lookups never take a lock. Keep the hash function fixed for the life of the data: switching it, or using anything seeded per process such as Go\'s map hashing, moves every key.',
  thinking: {
    model: 'Placement should depend on positions, not on a count. When a key\'s owner is decided by where it falls among fixed points, a change in membership disturbs only the neighbourhood of the point that changed.',
    questions: [
      'When a node joins or leaves, what fraction of keys moves, and where does the miss traffic go?',
      'How do all clients agree on the same node list, and what happens while they disagree?',
      'Is the load even across nodes, or does luck give one node a much larger share?',
      'Is this a cache (a moved key just misses) or a store (a moved key must be copied first)?',
      'Is the imbalance about keys, or about one hot key?',
    ],
    approach: [
      'Estimate how many keys move for a one-node change under your current scheme.',
      'Work out where the misses land and whether the backend can take that extra load.',
      'Add virtual nodes until the largest share is close to the average; measure it, do not assume it.',
      'Decide where membership lives and how clients learn of a change.',
      'Roll the change out one node at a time while watching miss rate and backend load.',
    ],
    rulesOfThumb: [
      'hash % N is fine when N never changes; the moment nodes come and go, use a ring or a partition map.',
      'Tens to a few hundred virtual nodes per machine is usually enough to keep shares within a few percent.',
      'Never use a per-process seeded hash (such as Go map hashing) for placement; it must be stable for the life of the data.',
      'A hot key is a traffic problem, not a placement problem; the ring will not fix it.',
    ],
    misconceptions: [
      { myth: 'Consistent hashing spreads load evenly.', reality: 'It spreads keys, and only roughly unless you use many virtual nodes. Traffic per key can still be very uneven.' },
      { myth: 'With consistent hashing nothing moves when a node is added.', reality: 'About 1/N of the keys move, which is the minimum possible. For a store, that data still has to be copied before the switch.' },
    ],
    models: ['coordination-is-expensive', 'blast-radius', 'find-the-bottleneck'],
  },
  modelNote: 'A conceptual model: four or five nodes stand in for many, positions and shares are illustrative, virtual nodes are shown as a few markers rather than hundreds of points, and cache warm-up happens instantly.',
}
