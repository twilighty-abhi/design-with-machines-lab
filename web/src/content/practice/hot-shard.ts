import type { Incident } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneLink } from '../../types/story.ts'

// Live comments and likes for a video site, sharded by hash(video_id) over four Postgres shards.
// A celebrity premiere puts most of the traffic on one video, so on one shard.
type E = Partial<SceneEntity>

const viewers = (x: E = {}): SceneEntity => ({ kind: 'users', x: -2, y: -13, count: 10, label: 'Viewers', sub: 'one premiere, 1.8M live', ...x })
const api = (x: E = {}): SceneEntity => ({ kind: 'server', x: 0, y: -6, label: 'comments API', sub: 'Go service', go: 'http.Server', load: 0.4, ...x })
const shard = (n: number, sx: number, sy: number, load: number, x: E = {}): SceneEntity => ({
  kind: 'shard', x: sx, y: sy, label: `shard ${n}`, sub: 'hash(video_id)', load, ...x,
})

// Shards sit in screen rows (y − x constant), 8 units apart, so a hot shard's tags clear its neighbour.
// The second row (8-shard option) is offset half a step so its wires pass between the first row's shards.
const POS: [number, number][] = [
  [-10, -2], [-6, 2], [-2, 6], [2, 10],
  [-14, 6], [-10, 10], [-6, 14], [-2, 18],
]
const VIA: ([number, number][] | undefined)[] = [undefined, undefined, undefined, undefined, undefined, [[-8, -6], [-8, 10]], undefined, [[-4, -6], [-4, 18]]]

/** n shards; shard 3 (index 2) gets `hotShare` of the traffic, the rest share what is left. */
const sharded = (n: number, loads: number[], hotShare: number, opts: { s3?: E; fail?: number; others?: E; extra?: Record<string, SceneEntity>; extraLinks?: Record<string, SceneLink> } = {}): Scene => {
  const entities: Record<string, SceneEntity> = { viewers: viewers(), api: api(), ...opts.extra }
  const links: Record<string, SceneLink> = { va: { from: 'viewers', to: 'api' }, ...opts.extraLinks }
  const fork: string[] = []
  const weights: number[] = []
  for (let i = 0; i < n; i++) {
    const id = `s${i + 1}`
    const [x, y] = POS[i]
    entities[id] = shard(i + 1, x, y, loads[i], i === 2 ? opts.s3 : opts.others)
    links[`a${i + 1}`] = { from: 'api', to: id, via: VIA[i], fail: i === 2 ? opts.fail ?? 0 : 0 }
    fork.push(`a${i + 1}`)
    weights.push(i === 2 ? hotShare : (1 - hotShare) / (n - 1))
  }
  return {
    entities,
    links,
    flows: [
      { route: ['va'], rate: 3, back: true },
      { route: [fork], pick: 'weights', weights, rate: 4, kind: 'write' },
    ],
  }
}

const hotTags = (cpu: string): E => ({
  state: 'hot',
  tags: [
    { text: 'video 7731: 61% of traffic', tone: 'red', icon: 'zap' },
    { text: cpu, tone: 'red', icon: 'gauge' },
  ],
})

export const item: Incident = {
  id: 'hot-shard',
  kind: 'incident',
  title: 'One shard is on fire',
  blurb: 'Four shards, evenly balanced for a year. Tonight one is at 99% and the other three are bored.',
  part: 'data',
  level: 'intermediate',
  minutes: 4,
  legend: ['req', 'res', { kind: 'write', label: 'comment or like' }],
  gauges: [
    { key: 'hot', label: 'Busiest shard CPU' },
    { key: 'rest', label: 'Other shards CPU' },
    { key: 'err', label: 'Errors on shard 3' },
    { key: 'p95', label: 'Comment delay p95' },
  ],
  brief: [
    'Live comments and likes are stored in four Postgres shards, keyed by `hash(video_id)`. For a year the shards have stayed within a few percent of each other.',
    'Tonight a famous singer premiered a video live. That one video now gets **61% of all comment and like traffic**, and every row for it lives on shard 3: CPU **99%**, while shards 1, 2 and 4 sit near **24%**. Comments on that video arrive seconds late or fail, and so do comments on the thousands of other videos that happen to live on shard 3. Every like runs `UPDATE videos SET likes = likes + 1` on the video\'s single row.',
  ],
  ask: 'What do you do?',
  start: {
    scene: sharded(4, [0.24, 0.24, 0.99, 0.24], 0.61, { s3: hotTags('CPU 99%'), fail: 0.18 }),
    values: { hot: ['99%', 'bad'], rest: ['24%', 'good'], err: ['18%', 'bad'], p95: ['4.2 s', 'bad'] },
  },
  options: [
    {
      text: 'Add four more shards and rebalance (4 → 8)',
      verdict: 'bad',
      title: 'Eight shards, and the video still lives on one',
      why: [
        'Sharding spreads *keys*, and this is one key. However many shards there are, `hash("7731")` picks exactly one of them, so all 61% still lands in one place. The other shards just get quieter.',
        'Rebalancing in the middle of the peak made it worse: half the data is being copied between shards, and the busy shard has to read and ship its share on top of the live traffic.',
      ],
      scene: sharded(8, [0.12, 0.12, 0.99, 0.12, 0.12, 0.12, 0.12, 0.12], 0.61, {
        s3: { state: 'hot', tags: [{ text: 'still 61% of traffic', tone: 'red', icon: 'zap' }, { text: 'rebalancing', tone: 'amber', icon: 'refresh' }] },
        others: { state: 'new' },
        fail: 0.22,
      }),
      values: { hot: ['99%', 'bad'], rest: ['12%', 'good'], err: ['22%', 'bad'], p95: ['5.1 s', 'bad'] },
      see: { story: 'sharding', step: 8 },
    },
    {
      text: 'Move shard 3 to the biggest machine available (4× the CPU)',
      verdict: 'bad',
      title: 'CPU is fine now. The likes are still stuck',
      why: [
        'CPU drops to 62%, but comments on the video are still late. Every like updates the *same row*, and Postgres lets only one transaction change a row at a time. Thousands of likes a second queue on that row lock, and a bigger machine does not make a lock faster.',
        'The migration also took a failover window in the middle of the event, and the next celebrity will land on a different shard that is still the old size.',
      ],
      scene: sharded(4, [0.24, 0.24, 0.62, 0.24], 0.61, {
        s3: { state: 'slow', sub: '4× CPU', tags: [{ text: 'row lock queue', tone: 'red', icon: 'lock' }, { text: 'CPU 62%', tone: 'amber', icon: 'gauge' }] },
        fail: 0.09,
      }),
      values: { hot: ['62%', 'warn'], rest: ['24%', 'good'], err: ['9%', 'bad'], p95: ['2.8 s', 'bad'] },
      see: { story: 'sharding', step: 5 },
    },
    {
      text: 'Add two read replicas to shard 3 and send its reads there',
      verdict: 'ok',
      title: 'Reads are better. Writes still have one home',
      why: [
        'Viewers loading the comment list now hit replicas, so shard 3\'s CPU falls to about 85%. That helps, and replicas are a reasonable thing to have.',
        'But every new comment and every like is a write, and writes still go to shard 3\'s primary and its one hot row. Replicas also lag, so new comments show up late for the people reading them. It buys time at the cost of two more machines.',
      ],
      scene: sharded(4, [0.24, 0.24, 0.85, 0.24], 0.61, {
        s3: { state: 'hot', tags: [{ text: 'writes only', tone: 'amber', icon: 'alert' }, { text: 'CPU 85%', tone: 'amber', icon: 'gauge' }] },
        fail: 0.07,
        extra: { rep: { kind: 'replica', x: 6, y: -2, label: 'shard 3 replicas', sub: '×2, async', load: 0.6, state: 'new', tags: [{ text: 'lag 1.5 s', tone: 'amber', icon: 'clock' }] } },
        extraLinks: { srep: { from: 's3', to: 'rep', style: 'dashed' } },
      }),
      values: { hot: ['85%', 'warn'], rest: ['24%', 'good'], err: ['7%', 'warn'], p95: ['1.6 s', 'warn'] },
      see: { story: 'replication', step: 2 },
    },
    {
      text: 'Treat the video as a hot key: serve its comments from a cache, split its writes over 16 salted keys, and count likes in memory, flushing once a second',
      verdict: 'best',
      title: 'That is the fix: break the key up',
      why: [
        'The problem was one key, so the fix works on that key. Comments for video 7731 are written to `7731#0` … `7731#15`, which hash to different shards. The comment list is built from all 16 buckets once a second and served from Redis, so a million viewers cause one fan-out read per second, not a million.',
        'Likes are added up in each API instance and flushed as one `likes = likes + n` per second, so the row lock is taken a few times a second instead of thousands. Shard 3 drops to 41%, and the rest pick up a fair share.',
        'Keep it targeted: only keys flagged hot pay for the fan-out read. Detect them automatically from per-key request counts, so the next premiere is handled before it melts anything.',
      ],
      scene: sharded(4, [0.38, 0.38, 0.41, 0.36], 0.28, {
        s3: { tags: [{ text: 'CPU 41%', tone: 'green', icon: 'check' }] },
        others: { tags: [{ text: '7731#… buckets', tone: 'violet', icon: 'split' }] },
        extra: {
          api: api({ tags: [{ text: 'likes summed, 1 s', tone: 'green', icon: 'timer' }] }),
          cache: { kind: 'cache', x: 6, y: -6, label: 'Redis', sub: 'hot video comments', state: 'new', load: 0.4, tags: [{ text: 'rebuilt every 1 s', tone: 'green', icon: 'refresh' }] },
        },
        extraLinks: { ac: { from: 'api', to: 'cache' } },
      }),
      values: { hot: ['41%', 'good'], rest: ['38%', 'good'], err: ['0.1%', 'good'], p95: ['300 ms', 'good'] },
      see: { story: 'sharding', step: 6 },
      go: {
        code: `const buckets = 16

// writeKey spreads a hot video's comments over 16 keys, which
// hash to different shards. Normal videos keep a single key.
func writeKey(videoID string, hot bool) string {
	if !hot {
		return videoID
	}
	return fmt.Sprintf("%s#%d", videoID, rand.IntN(buckets))
}

// rebuild runs once a second per hot video, not once per viewer.
func (s *Store) rebuild(ctx context.Context, videoID string) error {
	var all []Comment
	for b := range buckets {
		cs, err := s.recent(ctx, fmt.Sprintf("%s#%d", videoID, b), 50)
		if err != nil {
			return err
		}
		all = append(all, cs...)
	}
	slices.SortFunc(all, func(a, b Comment) int { return b.At.Compare(a.At) })
	return s.cache.Put(ctx, "comments:"+videoID, all[:min(50, len(all))])
}`,
        caption: 'Salting the key moves one video\'s writes onto every shard; the read side pays a 16-way fan-out, once a second, behind a cache.',
        lesson: 'b5-cache-invalidation-stampede',
      },
    },
  ],
  thinking: [
    'Is the load skewed toward one key, or spread evenly and simply too big?',
    'Would any number of shards move this one key off one machine?',
    'What is the hot resource: CPU, a single row lock, or connections?',
    'Which side is hot: reads, writes, or both? They need different fixes.',
    'How will we notice the next hot key before it takes a shard down?',
  ],
  takeaway: 'Adding shards or bigger machines spreads keys, not a single hot key. Find the hot key and break it up: cache its reads, salt its writes across sub-keys, and batch updates to one row.',
  lessons: ['b5-cache-invalidation-stampede', 'b5-part-partition-keys', 'b4-repl-consistent-hashing', 'b5-part-rebalancing'],
}
