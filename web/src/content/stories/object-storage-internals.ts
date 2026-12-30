import type { Scene, SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Six data nodes in three racks: column x = −6 is rack A, 0 is rack B, 6 is rack C.
const NODES = {
  n1: { x: -6, y: 1, label: 'Node A1', rack: 'rack A' },
  n2: { x: 0, y: 1, label: 'Node B1', rack: 'rack B' },
  n3: { x: 6, y: 1, label: 'Node C1', rack: 'rack C' },
  n4: { x: -6, y: 8, label: 'Node A2', rack: 'rack A' },
  n5: { x: 0, y: 8, label: 'Node B2', rack: 'rack B' },
  n6: { x: 6, y: 8, label: 'Node C2', rack: 'rack C' },
} as const
type NodeId = keyof typeof NODES
const ALL: NodeId[] = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6']

const node = (id: NodeId, load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'storage', x: NODES[id].x, y: NODES[id].y, label: NODES[id].label, sub: NODES[id].rack, load, ...extra,
})
const frag = (text: string, tone: SceneTag['tone'] = 'blue'): SceneTag => ({ text, tone, icon: 'box' })

const app = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'service', x: 0, y: -15, label: 'Client apps', sub: 'PUT / GET over HTTP', ...extra })
const gw = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'server', x: 0, y: -9, label: 'Front end', sub: 'Go blob API', go: 'http.Server', load: 0.4, ...extra })
const meta = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'kv', x: -12, y: -4, label: 'Metadata service', sub: 'key → version, chunks', load: 0.3, ...extra })

// Front end → node wires: row 1 drops from a lane at y = −2, row 2 runs down the gaps between columns.
const GW_VIA: Record<NodeId, [number, number][] | undefined> = {
  n1: [[-6, -2]], n2: undefined, n3: [[6, -2]],
  n4: [[-3, -2], [-3, 8]], n5: [[3, -2], [3, 8]], n6: [[3, -2], [3, 8]],
}
// Repair wires: every node drops into the lane between the rows (y = 4) that leads to the worker.
const REPAIR_VIA: Record<NodeId, [number, number][]> = {
  n1: [[-6, 4], [16, 4]], n2: [[0, 4], [16, 4]], n3: [[6, 4], [16, 4]], n4: [[-6, 4], [16, 4]], n5: [[0, 4], [16, 4]], n6: [[6, 4], [16, 4]],
}
const WORKER = { x: 16, y: 2 }

const links = (ids: NodeId[], extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => {
  const out: Record<string, SceneLink> = {
    ag: { from: 'app', to: 'gw', ...extra.ag },
    gm: { from: 'gw', to: 'meta', ...extra.gm },
  }
  for (const id of ids) out[`g-${id}`] = { from: 'gw', to: id, via: GW_VIA[id], ...extra[`g-${id}`] }
  return out
}

// The 4+2 erasure-coded layout: two fragments per rack.
const ecTags: Record<NodeId, SceneTag> = {
  n1: frag('d1'), n2: frag('d2'), n3: frag('d3'), n4: frag('d4'), n5: frag('p1', 'violet'), n6: frag('p2', 'violet'),
}
const ecNodes = (load = 0.45, over: Partial<Record<NodeId, Partial<SceneEntity>>> = {}) =>
  Object.fromEntries(ALL.map((id) => [id, node(id, load, { tags: [ecTags[id]], ...over[id] })])) as Record<NodeId, SceneEntity>

const ecWrite = (rate = 0.9) => [
  { route: ['ag'], kind: 'write' as const, rate: 1.2 },
  ...ALL.map((id) => ({ route: [`g-${id}`], kind: 'write' as const, rate })),
  { route: ['gm'], kind: 'write' as const, rate: 0.6 },
]

const ecScene = (extra: Partial<Scene> = {}): Scene => ({
  entities: { app: app(), gw: gw(), meta: meta(), ...ecNodes() },
  links: links(ALL),
  flows: ecWrite(),
  ...extra,
})

export const story: Story = {
  id: 'object-storage-internals',
  part: 'data',
  title: 'Inside Object Storage',
  summary: 'How blob stores stay cheap and durable: erasure coding versus replication, durability maths, metadata, multipart uploads.',
  minutes: 10,
  level: 'advanced',
  metrics: [
    { id: 'overhead', label: 'Raw bytes per byte', unit: 'none', good: 'low' },
    { id: 'survives', label: 'Losses survived', unit: 'count', good: 'high' },
    { id: 'cost', label: 'Disk bill per PB', unit: 'usd', good: 'low' },
    { id: 'p99', label: 'p99 GET', unit: 'ms', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'write', label: 'chunk or metadata write' },
    { kind: 'heavy', label: 'repair traffic' },
    { kind: 'ping', label: 'scrub check' },
    { kind: 'slow', label: 'degraded read' },
    'fail',
  ],
  goals: [
    { text: 'Why metadata and data live in different systems', step: 1 },
    { text: 'Replication versus erasure coding (k + m)', step: 4 },
    { text: 'What erasure coding costs: small objects, repair, tail latency', step: 5 },
    { text: 'Durability maths: failures tolerated and repair time', step: 6 },
    { text: 'The commit point that makes reads consistent', step: 7 },
    { text: 'How multipart uploads become one object', step: 8 },
    { text: 'Scrubbing and repair, and surviving a dead rack', step: 10 },
  ],
  steps: [
    {
      short: 'One disk',
      chapter: 'problem',
      title: 'A blob service on one disk',
      body: [
        'Our photo app stores uploads through a small Go service that writes each file to a big local disk, `/data/{key}`. It is simple, fast and cheap: one raw byte on disk for every byte a user uploads.',
        'Then the disk dies. Every photo on it is gone, and there is no second copy anywhere. Disks fail all the time at scale: with thousands of them, several die every week.',
      ],
      callout: { kind: 'warn', text: 'One copy means the durability of your data is the durability of one disk.' },
      metrics: { overhead: '1.0×', survives: 0, cost: 10000, p99: 35 },
      scene: {
        entities: {
          app: app(),
          gw: gw({ sub: 'writes to /data' }),
          n2: node('n2', 0, { label: 'blob-1', sub: 'one 20 TB disk', state: 'down', tags: [{ text: 'disk failed', tone: 'red', icon: 'alert' }] }),
        },
        links: { ag: { from: 'app', to: 'gw' }, 'g-n2': { from: 'gw', to: 'n2', fail: 1 } },
        flows: [{ route: ['ag', 'g-n2'], rate: 2, kind: 'fail' }],
      },
    },
    {
      short: 'Split metadata',
      chapter: 'solution',
      title: 'Facts in one place, bytes in another',
      body: [
        'Every serious blob store splits into two systems. A **metadata service** maps `bucket/key` to the current version, its size, checksum and where its chunks live. **Data nodes** store the chunks and know nothing about names.',
        'The two have opposite shapes. Metadata is tiny, hot and needs transactions: listing a prefix, swapping a version atomically. Data is huge, written once and read many times. So metadata goes in a replicated, strongly consistent database, and data goes on cheap disks spread across many machines.',
        'Objects are **immutable**. Overwriting a key writes new chunks and moves the pointer; it never edits bytes in place. That makes caching, replication and repair far simpler.',
      ],
      callout: { kind: 'insight', text: 'The front end is stateless Go: it streams bytes to data nodes and asks the metadata service what a key means.' },
      changes: ['+ Metadata service', '+ Six data nodes in three racks', '~ Objects become immutable chunks plus a pointer'],
      metrics: { overhead: '1.0×', survives: 0, cost: 10000, p99: 35 },
      scene: {
        entities: { app: app(), gw: gw(), meta: meta({ state: 'new' }), ...Object.fromEntries(ALL.map((id) => [id, node(id, 0.3, { state: 'new' })])) },
        links: links(ALL),
        flows: [
          { route: ['ag', 'gm'], rate: 1.2, back: true },
          { route: [['g-n1', 'g-n2', 'g-n3', 'g-n4', 'g-n5', 'g-n6']], pick: 'rr', kind: 'write', rate: 1.6 },
        ],
      },
    },
    {
      short: 'Replicate 3×',
      chapter: 'technique',
      title: 'Three copies in three racks',
      body: [
        'The classic fix is **replication**: write each chunk to three nodes, and acknowledge the upload only after all three have it on disk. Any one copy can serve a read.',
        'Where the copies go matters as much as how many. Three copies in one rack die together when its switch or power fails. So the placement rule is one copy per **failure domain**: per rack inside a data centre, per availability zone across them.',
      ],
      callout: { kind: 'tip', text: 'Replication is easy to reason about, and a read needs only one healthy node. That is why small and hot data is often kept replicated even in stores that erasure-code everything else.' },
      changes: ['+ Three copies per chunk', '+ One copy per rack', '~ Raw bytes 1.0× → 3.0×', '~ Survives 2 lost copies'],
      metrics: { overhead: '3.0×', survives: 2, cost: 30000, p99: 30 },
      scene: {
        entities: {
          app: app(),
          gw: gw(),
          meta: meta(),
          n1: node('n1', 0.4, { tags: [frag('copy 1')] }),
          n2: node('n2', 0.4, { tags: [frag('copy 2')] }),
          n3: node('n3', 0.4, { tags: [frag('copy 3')] }),
        },
        links: links(['n1', 'n2', 'n3']),
        flows: [
          { route: ['ag', 'g-n1'], kind: 'write', rate: 1 },
          { route: ['g-n2'], kind: 'write', rate: 1 },
          { route: ['g-n3'], kind: 'write', rate: 1 },
          { route: ['gm'], kind: 'write', rate: 0.6 },
        ],
      },
    },
    {
      short: 'The 3× bill',
      chapter: 'problem',
      title: 'Paying for every byte three times',
      body: [
        'The store grows to tens of petabytes. With three copies, every petabyte users upload needs three petabytes of disks, plus the servers, racks, power and network around them. Disks are the biggest line on the bill.',
        'Most of those bytes are cold: photos from 2019 that nobody opens. We pay triple for data that is almost never read.',
      ],
      callout: { kind: 'warn', text: 'At petabyte scale, storage overhead is the business model. Going from 3× to 1.5× halves the hardware for the same data.' },
      changes: ['~ 40 PB stored → 120 PB of raw disk', '~ Most objects untouched for a year'],
      metrics: { overhead: '3.0×', survives: 2, cost: 30000, p99: 30 },
      scene: {
        entities: {
          app: app(),
          gw: gw(),
          meta: meta(),
          n1: node('n1', 0.92, { state: 'hot', tags: [frag('copy 1'), { text: '92% full', tone: 'red', icon: 'gauge' }] }),
          n2: node('n2', 0.92, { state: 'hot', tags: [frag('copy 2'), { text: '92% full', tone: 'red', icon: 'gauge' }] }),
          n3: node('n3', 0.92, { state: 'hot', tags: [frag('copy 3'), { text: '92% full', tone: 'red', icon: 'gauge' }] }),
        },
        links: links(['n1', 'n2', 'n3']),
        flows: [
          { route: ['ag', 'g-n1'], kind: 'write', rate: 0.8 },
          { route: ['g-n2'], kind: 'write', rate: 0.8 },
          { route: ['g-n3'], kind: 'write', rate: 0.8 },
        ],
      },
    },
    {
      short: 'Erasure coding',
      chapter: 'technique',
      title: 'Erasure coding: any k of k + m',
      predict: { question: 'An object is cut into 4 data fragments plus 2 parity fragments on six nodes. Two nodes die. Can you still read it?', hint: 'The code is built so that any 4 of the 6 are enough.' },
      body: [
        '**Erasure coding** cuts an object into *k* data fragments and computes *m* parity fragments from them. The maths (usually a Reed–Solomon code) guarantees that **any k of the k + m fragments rebuild the object**.',
        'Here k = 4 and m = 2: six fragments, two per rack. Raw overhead is 6 ÷ 4 = **1.5×**, and we survive any two losses, including a whole rack. Wider stripes push this further: 10 + 4 costs 1.4× and survives four losses, which three-way replication cannot do at any price under 5×.',
        'The data fragments hold the original bytes unchanged (a *systematic* code), so a normal read just fetches d1 to d4 and joins them. Parity is only decoded when something is missing.',
      ],
      callout: { kind: 'insight', text: 'Replication is erasure coding with k = 1: one data fragment and m identical "parity" copies. That is why it is so expensive.' },
      changes: ['− Three full copies', '+ 4 data + 2 parity fragments', '~ Raw bytes 3.0× → 1.5×', '~ Disk bill halves'],
      metrics: { overhead: '1.5×', survives: 2, cost: 15000, p99: 45 },
      scene: ecScene(),
      go: {
        code: `// parity XORs k equal-sized data fragments into one parity fragment.
// Lose any one fragment and the XOR of the others rebuilds it.
func parity(frags [][]byte) []byte {
	p := make([]byte, len(frags[0]))
	for _, f := range frags {
		for i, b := range f {
			p[i] ^= b
		}
	}
	return p
}`,
        caption: 'XOR parity is the m = 1 case (RAID 5 works this way). Reed–Solomon extends it to any m with Galois-field arithmetic; in Go use a well-tested library such as `github.com/klauspost/reedsolomon` rather than writing your own.',
        lesson: 'b6-cloud-storage',
      },
    },
    {
      short: 'EC costs',
      chapter: 'tradeoff',
      title: 'What erasure coding costs you',
      body: [
        '**Repair is expensive.** Rebuilding one lost fragment means reading *k* surviving fragments over the network. With 10 + 4, one dead 20 TB disk turns into roughly 200 TB of repair reads. Replication only copies the 20 TB.',
        '**Small objects waste space and work.** A 2 KB thumbnail cut into six 340-byte fragments is six disk writes and six index entries. Stores pack small objects into large append-only *volumes* and erasure-code the volume, not each object.',
        '**Reads wait for the slowest of k.** A GET now depends on four nodes instead of one, so its tail latency is the slowest of four. A common fix is a *hedged read*: ask for k + 1 fragments and decode from the first k that arrive. Many stores keep new or hot data replicated and erasure-code it in the background once it cools.',
      ],
      callout: { kind: 'tip', text: 'Cold archive tiers use wider stripes and slower disks: cheaper per byte, more expensive to repair and to read. Price tiers often follow exactly this trade.' },
      changes: ['+ Small objects packed into volumes', '+ Hedged reads: ask k + 1, use first k', '~ Hot data replicated, cold data coded'],
      metrics: { overhead: '1.5×', survives: 2, cost: 15000, p99: 40 },
      scene: {
        ...ecScene(),
        entities: {
          app: app(),
          gw: gw({ tags: [{ text: 'hedged reads', icon: 'split' }] }),
          meta: meta(),
          ...ecNodes(0.45, { n3: { state: 'slow', tags: [ecTags.n3, { text: 'slow disk', tone: 'amber', icon: 'clock' }] } }),
        },
        flows: [
          { route: ['ag'], rate: 1.2, back: true },
          { route: [['g-n1', 'g-n2', 'g-n4', 'g-n5']], pick: 'rr', rate: 2.4, back: true },
          { route: ['g-n3'], kind: 'slow', rate: 0.5, speed: 0.4 },
        ],
      },
    },
    {
      short: 'Durability maths',
      chapter: 'insight',
      title: 'Where the nines come from',
      predict: { question: 'You can either add one more parity fragment or make repair twice as fast. Which helps durability more?', hint: 'Losing data needs m + 1 failures inside one repair window.' },
      body: [
        'Data is lost only when **more than m fragments of the same stripe fail before repair finishes**. So durability depends on three things: how often disks fail (the annual failure rate, AFR), how many failures you tolerate (m), and how long you are exposed (the repair window).',
        'The chance of m + 1 overlapping failures shrinks roughly like *p* to the power m + 1, where *p* is the chance one disk dies within a window. Each extra parity fragment multiplies durability by a large factor; faster repair shrinks *p* and helps at every level. With made-up inputs (2% AFR, 12-hour repair), this crude model gives about 10⁻¹¹ loss per year for 3× replication, 10⁻¹⁰ for 4 + 2 and 10⁻¹⁷ for 10 + 4.',
        'These models assume failures are independent, and real ones are not: a bad batch of disks, a firmware bug, a power event or a buggy delete hits many fragments at once. Providers publish *design* targets (Amazon S3 says it is designed for 99.999999999%, "eleven nines") but the risks that actually lose data are correlated failures, software bugs and humans.',
      ],
      callout: { kind: 'warn', text: 'Durability is not availability. A store can be perfectly durable and still return errors for an hour. And no number of parity fragments protects you from your own `DELETE`: that is what versioning, object lock and backups are for.' },
      changes: ['+ Loss needs m + 1 failures in one window', '~ Faster repair → more nines', '~ Correlated failures dominate real risk'],
      metrics: { overhead: '1.5×', survives: 2, cost: 15000, p99: 40 },
      scene: ecScene({ flows: ALL.map((id) => ({ route: [`g-${id}`], kind: 'ping' as const, bounce: true, rate: 0.5 })) }),
      go: {
        code: `// lossPerYear is a crude estimate of the chance that one stripe of n
// fragments loses more than m of them inside one repair window.
// It assumes independent failures, which real fleets violate.
func lossPerYear(n, m int, afr, repairHours float64) float64 {
	p := afr * repairHours / 8760 // one disk dies within a window
	var perWindow float64
	for k := m + 1; k <= n; k++ {
		perWindow += binom(n, k) * math.Pow(p, float64(k)) *
			math.Pow(1-p, float64(n-k))
	}
	return perWindow * 8760 / repairHours
}

func binom(n, k int) float64 {
	r := 1.0
	for i := 1; i <= k; i++ {
		r = r * float64(n-k+i) / float64(i)
	}
	return r
}`,
        caption: 'Try `lossPerYear(3, 2, 0.02, 12)` against `lossPerYear(14, 4, 0.02, 12)`, then halve the repair time. Multiply by the number of stripes to get expected losses per year.',
        lesson: 'b7-res-redundancy-failover',
      },
    },
    {
      short: 'Commit point',
      chapter: 'technique',
      title: 'Bytes first, pointer last',
      body: [
        'A `PUT` writes all fragments to data nodes first. They are invisible: no key points at them yet. Only when every fragment is safely on disk does the front end write one metadata record that says "`photos/42.jpg` is now version 7, at these chunks". That single write is the **commit point**.',
        'Because every read goes through the metadata service, a strongly consistent metadata store gives **read-after-write consistency**: once the `PUT` returns, every `GET` and `LIST` sees the new version. Amazon S3 has worked this way for object `PUT`, `DELETE` and `LIST` since December 2020. Caches you put in front, like a CDN, can still serve the old bytes.',
        'If the front end crashes between the two steps, the fragments are orphans that nothing points at. A background **garbage collector** deletes chunks that no version references and that are older than some grace period; it frees overwritten and deleted versions the same way.',
      ],
      callout: { kind: 'tip', text: 'Two writers on one key: the last commit wins. For compare-and-swap, many stores support conditional requests such as `If-None-Match: *` (create only if absent) or `If-Match` on an ETag. Check your provider’s docs for which ones.' },
      changes: ['+ Fragments written, then one metadata commit', '+ Read-after-write through metadata', '+ GC for orphaned and old chunks'],
      metrics: { overhead: '1.5×', survives: 2, cost: 15000, p99: 40 },
      scene: ecScene({
        entities: {
          app: app(),
          gw: gw(),
          meta: meta({ tags: [{ text: 'commit point', tone: 'green', icon: 'check' }, { text: 'v7 → chunk 9f', icon: 'key' }] }),
          ...ecNodes(0.45, { n4: { tags: [ecTags.n4, { text: 'orphan → GC', tone: 'gray', icon: 'refresh' }] } }),
        },
      }),
      go: {
        code: `func (s *Store) Put(ctx context.Context, key string, body io.Reader) error {
	id := newChunkID()
	sum := sha256.New()
	// Encode and write k+m fragments; nothing points at them yet.
	n, err := s.data.Write(ctx, id, io.TeeReader(body, sum))
	if err != nil {
		return err // the fragments are orphans; GC removes them later
	}
	// The commit point: one atomic metadata write makes the object visible.
	return s.meta.Commit(ctx, Version{
		Key:    key,
		Chunk:  id,
		Size:   n,
		SHA256: sum.Sum(nil),
	})
}`,
        caption: 'Write the bytes, then the pointer. The checksum is computed while streaming, stored with the version and checked again on every read and every scrub.',
        lesson: 'b3-tx-wal-durability',
      },
    },
    {
      short: 'Multipart',
      chapter: 'technique',
      title: 'Multipart uploads are a manifest',
      body: [
        'A 5 GB video does not arrive as one request. The client starts a **multipart upload** and gets an upload id, sends parts in parallel (and retries only the parts that fail), then calls *complete* with the list of parts.',
        'Inside the store, each part is stored like a small object: its own fragments, its own checksum. Nothing is visible yet. *Complete* is again a single metadata commit: a **manifest** that lists the parts in order. A `GET` reads the manifest and streams the parts one after another, so no bytes are copied when the upload completes.',
        'Abandoned uploads leave parts that nothing references but that still use disk. Stores track them under the upload id and offer lifecycle rules to abort incomplete uploads after a few days. A side effect: on S3 the ETag of a multipart object is not simply the MD5 of the whole file, so do not use it as one.',
      ],
      callout: { kind: 'insight', text: 'Upload, multipart complete, overwrite and delete are all the same move: write immutable bytes, then commit one pointer.' },
      changes: ['+ Upload id tracked in metadata', '+ Parts written in parallel', '+ Complete commits an ordered manifest'],
      metrics: { overhead: '1.5×', survives: 2, cost: 15000, p99: 40 },
      scene: {
        entities: {
          app: app({ label: 'Video uploader', tags: [{ text: 'parts 1–5', icon: 'layers' }] }),
          gw: gw(),
          meta: meta({ tags: [{ text: 'upload 7f: 3/5 parts', icon: 'list' }, { text: 'not visible yet', tone: 'gray', icon: 'eye' }] }),
          ...ecNodes(0.5),
        },
        links: links(ALL),
        flows: [
          { route: ['ag', ['g-n1', 'g-n2', 'g-n3', 'g-n4', 'g-n5', 'g-n6']], pick: 'rr', kind: 'write', rate: 3 },
          { route: ['gm'], kind: 'write', rate: 0.5 },
        ],
      },
    },
    {
      short: 'Scrub & repair',
      chapter: 'technique',
      title: 'Scrubbing and repair keep the nines',
      body: [
        'Durability is not a property you set once; it is a process that runs all day. A **scrubber** reads every fragment in the background and compares it with its checksum. Bits do rot, and a fragment that fails its checksum is treated as lost.',
        'Node B2 just lost a disk. The **repair worker** asks the metadata service which stripes had a fragment there, reads four surviving fragments of each, recomputes the missing one and writes it to a spare node. Stripes that have lost the most fragments go first: one with zero margin left is an emergency, one with a single loss can wait in line.',
      ],
      callout: { kind: 'tip', text: 'Watch these: degraded stripes by how many fragments they lost, repair backlog and its rate, scrub coverage (time since each fragment was last verified) and checksum failures. Page on "any stripe at m losses", not on single disk deaths.' },
      changes: ['− Node B2 disk failed', '+ Scrubber verifying checksums', '+ Repair worker rebuilding p1', '+ Spare node receives rebuilt fragments'],
      metrics: { overhead: '1.5×', survives: 1, cost: 15000, p99: 42 },
      scene: {
        entities: {
          gw: gw(),
          meta: meta({ tags: [{ text: '1,840 stripes degraded', tone: 'amber', icon: 'alert' }] }),
          ...ecNodes(0.45, { n5: { state: 'down', load: 0, tags: [{ text: 'disk failed', tone: 'red', icon: 'alert' }] } }),
          worker: { kind: 'worker', ...WORKER, label: 'Repair worker', sub: 'goroutine per stripe', go: 'errgroup', load: 0.6, state: 'new', tags: [{ text: 'worst stripes first', icon: 'list' }] },
          spare: { kind: 'storage', x: 12, y: -6, label: 'Spare node', sub: 'rack D', load: 0.2, state: 'new', tags: [frag('p1 rebuilt', 'violet')] },
        },
        links: {
          gm: { from: 'gw', to: 'meta' },
          ...Object.fromEntries(ALL.map((id) => [`g-${id}`, { from: 'gw', to: id, via: GW_VIA[id], style: id === 'n5' ? ('off' as const) : undefined }])),
          wm: { from: 'worker', to: 'meta', style: 'dashed', via: [[16, 4], [-12, 4]] },
          r1: { from: 'n1', to: 'worker', style: 'dashed', via: REPAIR_VIA.n1 },
          r2: { from: 'n2', to: 'worker', style: 'dashed', via: REPAIR_VIA.n2 },
          r3: { from: 'n3', to: 'worker', style: 'dashed', via: REPAIR_VIA.n3 },
          r4: { from: 'n4', to: 'worker', style: 'dashed', via: REPAIR_VIA.n4 },
          ws: { from: 'worker', to: 'spare' },
        },
        flows: [
          { route: [['r1', 'r2', 'r3', 'r4'], 'ws'], pick: 'rr', kind: 'heavy', rate: 1.6 },
          { route: ['wm'], kind: 'req', rate: 0.4, back: true },
          ...(['n1', 'n2', 'n3', 'n4', 'n6'] as NodeId[]).map((id) => ({ route: [`g-${id}`], kind: 'ping' as const, bounce: true, rate: 0.3 })),
        ],
      },
    },
    {
      short: 'Rack dark',
      chapter: 'case',
      title: 'Case: rack C loses power',
      predict: { question: 'Rack C held d3 and p2 of every stripe. While it is dark, what happens to reads, and what happens if one more node fails?', hint: 'Count the fragments left against k = 4.' },
      body: [
        'Rack C goes dark: two fragments of every stripe, at once. Placement did its job. Four fragments are left, exactly *k*, so every object is still readable. But reads that needed d3 must fetch p1 and decode, and p99 triples. And every stripe now has **zero margin**: one more failure anywhere loses data.',
        'The repair workers wake up all at once, and their reads compete with users for disks and network. Uncapped, that *repair storm* makes user traffic slow enough to trip timeouts. Operators cap repair bandwidth but raise the cap for zero-margin stripes, and first ask the obvious question: is the rack coming back in ten minutes? Rebuilding a whole rack that returns shortly afterwards wastes days of network.',
        'Afterwards the review asks a placement question too: with only three racks, a 4 + 2 code survives a rack loss with nothing to spare. More failure domains (six racks, one fragment each) would have left one fragment of margin.',
      ],
      callout: { kind: 'warn', text: 'Stripe width should match failure domains. If one domain holds m fragments, losing it uses up all your redundancy in one event.' },
      changes: ['− Rack C: Node C1 and C2 dark', '~ Reads decode from parity', '~ p99 GET 40 → 130 ms', '~ Zero margin on every stripe'],
      metrics: { overhead: '1.5×', survives: 0, cost: 15000, p99: 130 },
      scene: {
        entities: {
          app: app(),
          gw: gw({ load: 0.75, tags: [{ text: 'decoding', tone: 'amber', icon: 'merge' }] }),
          meta: meta({ tags: [{ text: 'all stripes: 0 margin', tone: 'red', icon: 'alert' }] }),
          ...ecNodes(0.8, {
            n3: { state: 'down', load: 0, tags: [{ text: 'rack C dark', tone: 'red', icon: 'ban' }] },
            n6: { state: 'down', load: 0, tags: [{ text: 'rack C dark', tone: 'red', icon: 'ban' }] },
          }),
          worker: { kind: 'worker', ...WORKER, label: 'Repair worker', sub: 'capped at 30% of NIC', go: 'errgroup', load: 0.9, state: 'hot', tags: [{ text: 'repair storm', tone: 'red', icon: 'zap' }] },
        },
        links: {
          ...links(ALL, { 'g-n3': { style: 'cut' }, 'g-n6': { style: 'cut' } }),
          r1: { from: 'n1', to: 'worker', style: 'dashed', via: REPAIR_VIA.n1 },
          r2: { from: 'n2', to: 'worker', style: 'dashed', via: REPAIR_VIA.n2 },
        },
        flows: [
          { route: ['ag'], kind: 'slow', rate: 1.2, speed: 0.6 },
          { route: [['g-n1', 'g-n2', 'g-n4', 'g-n5']], pick: 'rr', kind: 'slow', rate: 2.4, speed: 0.6 },
          { route: [['g-n3', 'g-n6']], pick: 'rr', kind: 'fail', rate: 0.8 },
          { route: [['r1', 'r2']], pick: 'rr', kind: 'heavy', rate: 1.2 },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'A blob store is a small, strongly consistent metadata service plus a large pool of dumb data nodes holding immutable chunks. Replication is simple and fast to repair; erasure coding gives more failure tolerance at half the disks, but pays in repair traffic, small-object handling and tail latency. Durability comes from tolerating m failures, repairing faster than they pile up, and spreading fragments across real failure domains.',
        'Every change, from a `PUT` to a multipart complete, is "write bytes, then commit one pointer", which is what makes reads consistent and orphans collectable. What erasure coding cannot do is undo a bad delete or a bug that corrupts data on purpose, and that is the job of **Backups & Disaster Recovery**.',
      ],
      metrics: { overhead: '1.5×', survives: 2, cost: 15000, p99: 40 },
      scene: ecScene({
        flows: [
          { route: ['ag', 'gm'], rate: 0.8, back: true },
          { route: [['g-n1', 'g-n2', 'g-n3', 'g-n4']], pick: 'rr', rate: 2, back: true },
        ],
      }),
    },
  ],
  lessons: ['b6-cloud-storage', 'b8-design-file-storage', 'b3-tx-wal-durability', 'b7-res-redundancy-failover', 'b4-dist-replication-quorums'],
  goTakeaway:
    'A Go front end for a blob store streams, it never buffers: `io.Copy` and `io.TeeReader` push bytes from the request body through a `sha256` hash and into the fragment writers, with `context` deadlines on every node call. Fan-out writes and repair reads are goroutines bounded by an `errgroup` with `SetLimit` (or a buffered channel used as a semaphore), so a repair storm cannot spawn a million goroutines. Checksums are verified on every read, and the commit is one call to the metadata store that happens only after every fragment write has returned without error.',
  thinking: {
    model: 'A blob store is a pointer table on top of a pile of immutable fragments. Durability is a race between failures arriving and repair finishing; you win it by tolerating more failures, repairing faster and making sure one event cannot take out many fragments of the same stripe.',
    questions: [
      'What is the object size distribution? Small objects change the design (packing, metadata load) more than big ones.',
      'How hot is the data, and how long is it kept? Hot and fresh suggests replication, cold and long-lived suggests erasure coding.',
      'What are the real failure domains (disk, node, rack, zone), and how many fragments of one stripe can one domain hold?',
      'How long does repair take, and what bandwidth does it compete for?',
      'Where is the commit point, and what does a reader see if a writer crashes halfway?',
      'What protects against the failures redundancy cannot fix: deletes, bugs, a compromised account?',
    ],
    approach: [
      'Estimate total bytes, object count and read/write rates; the object count sizes the metadata service, the bytes size the data fleet.',
      'Split metadata from data and make objects immutable, with one metadata write as the commit point.',
      'Pick the redundancy per tier: replication for small or hot data, k + m for the bulk, with k + m matched to failure domains.',
      'Run the durability estimate with your AFR and repair time, then ask which correlated failures break its assumptions.',
      'Build scrubbing, prioritised repair with bandwidth caps, orphan GC and lifecycle cleanup of abandoned uploads.',
      'Add versioning or object lock and an off-account copy for the risks redundancy does not cover.',
    ],
    rulesOfThumb: [
      'Raw overhead is (k + m) ÷ k; tolerated failures are m. Repair of one fragment reads k fragments.',
      'Spread the k + m fragments over at least k + m failure domains if you can, and never put more than m in one.',
      'Faster repair is often the cheapest durability you can buy, until repair traffic starts hurting users.',
      'Below a few hundred kilobytes, per-object erasure coding rarely pays; pack small objects first.',
    ],
    misconceptions: [
      { myth: 'Eleven nines means my data cannot be lost.', reality: 'It is a design target against hardware failure. Deletes, bugs, account compromise and correlated events are separate risks that need versioning and backups.' },
      { myth: 'Erasure coding is strictly better than replication.', reality: 'It saves disks but costs repair bandwidth, CPU, small-object efficiency and tail latency. Many stores use both.' },
      { myth: 'Object storage is eventually consistent.', reality: 'It depends on the store. With a strongly consistent metadata commit, reads see a completed write at once; Amazon S3 has given read-after-write consistency since December 2020.' },
    ],
    models: ['where-is-the-state', 'estimate-first', 'what-if-it-fails'],
  },
  modelNote: 'A conceptual model: the disk bill assumes an illustrative $10 per raw TB-month for 1 PB of user data, latencies and failure rates are made up, the durability figures come from a crude independent-failure model, and real stores add many details (volumes, compaction, cross-region copies) not drawn here.',
}
