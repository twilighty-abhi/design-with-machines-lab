import type { Incident } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneFlow, SceneLink } from '../../types/story.ts'

// A ticketing site caches its "events this week" list under one Redis key for exactly an hour.
// Every hour, on the hour, the key expires and every pod runs the same heavy query at once.
type E = Partial<SceneEntity>

const fans = (x: E = {}): SceneEntity => ({ kind: 'users', x: -14, y: 0, count: 10, label: 'Visitors', sub: '3,000 home page views/s', ...x })
const api = (load: number, x: E = {}): SceneEntity => ({ kind: 'service', x: -6, y: 0, label: 'events API', sub: '12 Go pods', go: 'http.Server', load, ...x })
const cache = (x: E = {}): SceneEntity => ({ kind: 'cache', x: 3, y: -10, label: 'Redis', sub: '4 GB, 31% used', load: 0.3, ...x })
const db = (load: number, x: E = {}): SceneEntity => ({ kind: 'db', x: 3, y: 4, label: 'Postgres', sub: 'week query ~800 ms', load, ...x })

interface Opts {
  apiLoad: number
  dbLoad: number
  /** rate of heavy queries reaching Postgres */
  heavy: number
  /** share of visitor requests failing (timeouts) */
  fail?: number
  a?: E
  c?: E
  d?: E
  extra?: { entities?: Record<string, SceneEntity>; links?: Record<string, SceneLink>; flows?: SceneFlow[] }
}

const scene = (o: Opts): Scene => ({
  entities: { fans: fans(), api: api(o.apiLoad, o.a), cache: cache(o.c), db: db(o.dbLoad, o.d), ...o.extra?.entities },
  links: {
    ua: { from: 'fans', to: 'api', fail: o.fail ?? 0 },
    ac: { from: 'api', to: 'cache', label: 'GET home:events' },
    ad: { from: 'api', to: 'db' },
    ...o.extra?.links,
  },
  flows: [
    { route: ['ua'], rate: 3, back: true },
    { route: ['ac'], rate: 2, back: true },
    { route: ['ad'], rate: o.heavy, kind: 'heavy', back: o.heavy < 1 },
    ...(o.extra?.flows ?? []),
  ],
})

const stampede: Opts = {
  apiLoad: 0.95,
  dbLoad: 1,
  heavy: 6,
  fail: 0.3,
  a: { state: 'hot', tags: [{ text: 'DB pool 240/240 busy', tone: 'red', icon: 'hourglass' }] },
  c: { tags: [{ text: 'home:events expired 10:00', tone: 'amber', icon: 'clock' }] },
  d: { state: 'hot', tags: [{ text: '~2,400 identical queries', tone: 'red', icon: 'layers' }, { text: 'CPU 100%', tone: 'red', icon: 'gauge' }] },
}

export const item: Incident = {
  id: 'cache-stampede',
  kind: 'incident',
  title: 'The top of every hour',
  blurb: 'Fifty-eight minutes of calm, then two minutes of timeouts. Every hour, on the hour.',
  part: 'scaling',
  level: 'intermediate',
  minutes: 4,
  legend: [
    { kind: 'req', label: 'request' },
    'res',
    { kind: 'heavy', label: 'week query (~800 ms)' },
    { kind: 'write', label: 'cache refresh' },
  ],
  gauges: [
    { key: 'cpu', label: 'Postgres CPU on the hour' },
    { key: 'p99', label: 'Home page p99 on the hour' },
    { key: 'copies', label: 'Copies of the query per refresh' },
    { key: 'fresh', label: 'Oldest list shown' },
  ],
  brief: [
    'A ticketing site\'s home page shows "events this week". Twelve Go pods build it from one Redis key, `home:events`. On a miss, a pod runs an aggregate query over every venue (about **800 ms** when Postgres is calm) and stores the result with a TTL of **exactly one hour**. The home page gets about **3,000 views a second**; the hit rate is 99.9%.',
    'At 10:00:00, 11:00:00 and so on, p99 jumps from 90 ms to **9 seconds** for about two minutes and some visitors see timeouts. Postgres CPU hits 100% at the same moments. Redis memory is at 31% and its eviction count is zero.',
  ],
  ask: 'What do you change?',
  start: {
    scene: scene(stampede),
    values: { cpu: ['100% for ~2 min', 'bad'], p99: ['9 s', 'bad'], copies: ['~2,400', 'bad'], fresh: ['1 h', 'good'] },
  },
  options: [
    {
      text: 'Raise the TTL from one hour to 24 hours',
      verdict: 'bad',
      title: 'Same stampede, once a day',
      why: [
        'The key now expires once a day, at 10:00, which is close to peak traffic. When it does, the same thousands of requests miss in the same second and run the same query: the spike is exactly as big, just rarer.',
        'And the list is now up to a day old, so an event announced this morning does not appear until tomorrow. Organisers notice before engineers do.',
      ],
      scene: scene({ ...stampede, c: { tags: [{ text: 'TTL 24 h · expired 10:00', tone: 'amber', icon: 'clock' }, { text: 'list up to a day old', tone: 'red', icon: 'alert' }] } }),
      values: { cpu: ['100%, once a day', 'bad'], p99: ['9 s, once a day', 'bad'], copies: ['~2,400', 'bad'], fresh: ['up to 24 h', 'bad'] },
      see: { story: 'caching', step: 7 },
    },
    {
      text: 'Move Postgres to an instance with twice the CPUs',
      verdict: 'bad',
      title: 'A bigger target for the same herd',
      why: [
        'The bigger box finishes each copy of the query faster, so the spike is shorter: CPU tops out near 85% and p99 at about 5 seconds. But thousands of identical queries still arrive in the same second and still wait behind the 240 pooled connections.',
        'You now pay roughly double for a database that is idle 58 minutes an hour, and the spike grows back as traffic does.',
      ],
      scene: scene({
        ...stampede,
        dbLoad: 0.85,
        heavy: 5,
        fail: 0.15,
        d: { sub: '2× vCPU · 2× the bill', tags: [{ text: '~2,400 identical queries', tone: 'red', icon: 'layers' }, { text: 'CPU 85%', tone: 'amber', icon: 'gauge' }] },
      }),
      values: { cpu: ['85% for ~1 min', 'warn'], p99: ['5 s', 'bad'], copies: ['~2,400', 'bad'], fresh: ['1 h', 'good'] },
      see: { story: 'caching', step: 7 },
    },
    {
      text: 'Give Redis four times the memory so the key stays cached',
      verdict: 'bad',
      title: 'Nothing changes',
      why: [
        'The key was never pushed out for lack of space: evictions were already zero. It leaves because its TTL says so. With 16 GB, Redis is 8% full and the key still expires at 10:00:00 on the dot.',
        'Check *why* a key is missing before you fix it: evicted (memory), expired (TTL) or never set (a cold or ghost key) need different cures.',
      ],
      scene: scene({ ...stampede, c: { sub: '16 GB, 8% used', tags: [{ text: 'evictions: 0', tone: 'gray', icon: 'hash' }, { text: 'expired 10:00 anyway', tone: 'amber', icon: 'clock' }] } }),
      values: { cpu: ['100% for ~2 min', 'bad'], p99: ['9 s', 'bad'], copies: ['~2,400', 'bad'], fresh: ['1 h', 'good'] },
      see: { story: 'caching', step: 6 },
    },
    {
      text: 'Coalesce misses so one request per key does the load (single flight), refresh the key a little before it expires, and add jitter to TTLs',
      verdict: 'best',
      title: 'That\'s the fix',
      why: [
        'Inside each pod, concurrent misses for `home:events` now share one in-flight query instead of each running their own, so at most 12 copies reach Postgres. Better still, a request that sees the key in its last few minutes triggers one background refresh (guarded by a short Redis lock) while everyone keeps getting the current list. Most hours, exactly **one** query runs and nobody waits for it.',
        'Jitter on the TTL (55–65 minutes instead of exactly 60) stops keys written together from expiring together. Postgres CPU peaks around 35%, p99 stays near 140 ms, and the list is as fresh as before.',
      ],
      scene: scene({
        apiLoad: 0.45,
        dbLoad: 0.35,
        heavy: 0.4,
        a: { tags: [{ text: 'single flight per key', tone: 'blue', icon: 'merge' }] },
        c: { tags: [{ text: 'refresh 5 min early', tone: 'green', icon: 'refresh' }, { text: 'TTL 55–65 min', tone: 'blue', icon: 'timer' }] },
        d: { tags: [{ text: '1 query per refresh', tone: 'green', icon: 'check' }] },
        extra: { flows: [{ route: ['ac'], rate: 0.4, kind: 'write' }] },
      }),
      values: { cpu: ['~35% peak', 'good'], p99: ['140 ms', 'good'], copies: ['1 (12 at most)', 'good'], fresh: ['~1 h, as before', 'good'] },
      see: { story: 'caching', step: 8 },
      go: {
        code: `var group singleflight.Group // golang.org/x/sync/singleflight

func (s *Server) weekEvents(ctx context.Context) ([]Event, error) {
	if ev, ok := s.cache.Get(ctx, "home:events"); ok {
		return ev, nil
	}
	v, err, _ := group.Do("home:events", func() (any, error) {
		// One caller giving up must not fail everyone waiting on this load.
		qctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		defer cancel()
		ev, err := s.db.WeekEvents(qctx)
		if err != nil {
			return nil, err
		}
		jitter := time.Duration(rand.Int64N(int64(10 * time.Minute)))
		s.cache.Set(ctx, "home:events", ev, 55*time.Minute+jitter)
		return ev, nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]Event), nil
}`,
        caption: 'Concurrent misses in one pod share one load. The load runs without the first caller\'s cancellation but with its own deadline, and the TTL gets jitter. `singleflight` lives in `golang.org/x/sync`, not the standard library; it only coalesces within one process.',
        lesson: 'b5-cache-invalidation-stampede',
      },
    },
    {
      text: 'Add a scheduled job that recomputes home:events every 50 minutes, before it can expire',
      verdict: 'ok',
      title: 'Works for this key, while the job runs',
      why: [
        'With the key refreshed every 50 minutes it never expires under traffic, and the spike disappears. For one famous key that is a perfectly respectable fix.',
        'The catch is the extra moving part. If the job fails, or its schedule drifts past the TTL, the stampede returns with nobody watching, and the next hot key needs its own job. Coalescing in the read path protects every key without a list.',
      ],
      scene: scene({
        apiLoad: 0.45,
        dbLoad: 0.3,
        heavy: 0.3,
        c: { tags: [{ text: 'rewritten every 50 min', tone: 'green', icon: 'refresh' }] },
        extra: {
          entities: { cron: { kind: 'job', x: 10, y: -1, label: 'refresh job', sub: 'every 50 min', state: 'new', tags: [{ text: 'if it fails: stampede', tone: 'amber', icon: 'alert' }] } },
          links: { jc: { from: 'cron', to: 'cache', style: 'dashed' }, jd: { from: 'cron', to: 'db', style: 'dashed' } },
          flows: [{ route: ['jc'], rate: 0.3, kind: 'write' }],
        },
      }),
      values: { cpu: ['~30% at refresh', 'good'], p99: ['130 ms', 'good'], copies: ['1, if the job runs', 'warn'], fresh: ['≤ 50 min', 'good'] },
      see: { story: 'caching', step: 4 },
    },
  ],
  thinking: [
    'Does the spike follow the clock? Regular, on-the-minute spikes point at expiry times, cron jobs or batch work, not at users.',
    'Why is the key missing: evicted, expired, or never set? The cache\'s own counters answer that.',
    'In the second after it goes missing, how many requests miss together, and does each one run the expensive work?',
    'Can readers keep using a slightly old value while one of them refreshes it?',
    'Do many keys share the same expiry moment?',
  ],
  takeaway: 'A cache miss on a hot key is not one miss, it is thousands at once. Make sure only **one** caller rebuilds a key (single flight or a lock), refresh before expiry while serving the old value, and **jitter** TTLs so keys do not expire in step.',
  lessons: ['b5-cache-invalidation-stampede', 'b5-scale-caching', 'l5-caching-strategies', 'b3-access-redis-caching'],
}
