import type { Incident } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneLink } from '../../types/story.ts'

// A podcast directory: a Go API behind a load balancer, one Postgres primary.
// Show pages are read all day; hosts edit show details a few times a week.
type E = Partial<SceneEntity>

const listeners = (x: E = {}): SceneEntity => ({ kind: 'users', x: 0, y: -14, count: 9, label: 'Listeners', sub: 'opening show pages', ...x })
const lb = (x: E = {}): SceneEntity => ({ kind: 'lb', x: 0, y: -8, label: 'Load balancer', ...x })
const api = (name: string, ax: number, load: number, x: E = {}): SceneEntity => ({
  kind: 'server', x: ax, y: -1, label: name, sub: 'Go API', go: 'http.Server', load, ...x,
})
const pg = (load: number, x: E = {}): SceneEntity => ({ kind: 'db', x: 2, y: 11, label: 'Postgres', sub: 'one primary', load, ...x })

const base = (apiLoad: number, dbLoad: number, db: E = {}, dbFail = 0): Scene => ({
  entities: {
    listeners: listeners(),
    lb: lb(),
    a: api('API 1', -4, apiLoad),
    b: api('API 2', 4, apiLoad),
    db: pg(dbLoad, db),
  },
  links: {
    ul: { from: 'listeners', to: 'lb' },
    la: { from: 'lb', to: 'a' },
    lbb: { from: 'lb', to: 'b' },
    ad: { from: 'a', to: 'db', fail: dbFail },
    bd: { from: 'b', to: 'db', fail: dbFail },
  },
  flows: [
    { route: ['ul', ['la', 'lbb']], pick: 'rr', rate: 3, back: true },
    { route: ['ad'], rate: 1.6, kind: 'slow', back: true },
    { route: ['bd'], rate: 1.6, kind: 'slow', back: true },
  ],
})

const sixServers = (): Scene => {
  const xs = [-12, -7, -2, 3, 8, 13]
  const entities: Record<string, SceneEntity> = { listeners: listeners(), lb: lb() }
  const links: Record<string, SceneLink> = { ul: { from: 'listeners', to: 'lb' } }
  xs.forEach((x, i) => {
    const id = `s${i}`
    entities[id] = api(`API ${i + 1}`, x, 0.12, i >= 2 ? { state: 'new' } : {})
    links[`l${i}`] = { from: 'lb', to: id, via: [[x, -8]] }
    links[`d${i}`] = { from: id, to: 'db', fail: 0.2, via: [[x, 11]] }
  })
  entities.db = pg(0.99, {
    state: 'hot',
    tags: [
      { text: '420 connections', tone: 'red', icon: 'network' },
      { text: 'CPU 99%', tone: 'red', icon: 'alert' },
    ],
  })
  return {
    entities,
    links,
    flows: [
      { route: ['ul', xs.map((_, i) => `l${i}`)], pick: 'rr', rate: 3, back: true },
      { route: [xs.map((_, i) => `d${i}`)], pick: 'rr', rate: 3.4, kind: 'slow', back: true },
    ],
  }
}

const withCdn = (): Scene => {
  const s = base(0.3, 0.93, { state: 'hot', tags: [{ text: 'CPU 93%', tone: 'red', icon: 'alert' }] }, 0.05)
  s.entities.cdn = {
    kind: 'cdn', x: 9, y: -9, label: 'CDN', sub: 'cover art, CSS', state: 'new',
    tags: [{ text: 'HTML is private', tone: 'amber', icon: 'lock' }],
  }
  s.links = { ...s.links, uc: { from: 'listeners', to: 'cdn' } }
  s.flows = [...(s.flows ?? []), { route: ['uc'], rate: 2, back: true }]
  return s
}

export const item: Incident = {
  id: 'db-melting',
  kind: 'incident',
  title: 'The database is melting',
  blurb: 'Show pages crawl, Postgres is pinned at 94% CPU and the API servers are bored. What do you change?',
  part: 'scaling',
  level: 'beginner',
  minutes: 4,
  legend: ['req', 'res', { kind: 'slow', label: 'query to Postgres' }, { kind: 'write', label: 'cache fill' }],
  gauges: [
    { key: 'p95', label: 'Page load (p95)' },
    { key: 'db', label: 'Postgres CPU' },
    { key: 'err', label: 'Failed page loads' },
    { key: 'cost', label: 'Monthly bill' },
  ],
  brief: [
    'You run a podcast directory. Two Go API servers sit behind a load balancer and share one Postgres primary. Since a podcast app started linking to you, show pages take over half a second and about 3% of them time out.',
    'The dashboards: Postgres CPU **94%**, both API servers around **30%** CPU. **97% of queries are SELECTs.** The top 1,000 shows (out of 400,000) get about 80% of page views. Hosts edit their show details a few times a week; nobody minds if an edit takes a minute to appear.',
  ],
  ask: 'What do you do first?',
  start: {
    scene: base(0.3, 0.94, {
      state: 'hot',
      tags: [
        { text: 'CPU 94%', tone: 'red', icon: 'alert' },
        { text: '97% reads', tone: 'amber', icon: 'replay' },
      ],
    }, 0.05),
    values: { p95: ['620 ms', 'bad'], db: ['94%', 'bad'], err: ['3.1%', 'bad'], cost: ['$1.9k', 'none'] },
  },
  options: [
    {
      text: 'Add four more API servers behind the load balancer',
      verdict: 'bad',
      title: 'Six servers, the same database, more connections',
      why: [
        'The API servers were at 30%. They were never the bottleneck, so adding more did not speed anything up. Every page still runs the same queries against the same Postgres.',
        'It got worse: each new server opened its own connection pool, so Postgres went from 180 to 420 connections. Each connection costs memory and scheduling work on the database, and lock and buffer contention rose with them. Postgres hit 99% and more page loads timed out.',
      ],
      scene: sixServers(),
      values: { p95: ['910 ms', 'bad'], db: ['99%', 'bad'], err: ['6.4%', 'bad'], cost: ['$2.6k', 'warn'] },
      see: { story: 'scale-up-out', step: 10 },
    },
    {
      text: 'Move Postgres to a machine with twice the CPU and memory',
      verdict: 'ok',
      title: 'It works, for a while, at a price',
      why: [
        'A bigger primary absorbs the load: CPU drops to about half and page loads are fast again. It is a legitimate move and sometimes the fastest one.',
        'But it costs the most, the switch needs a failover window, and it does not remove a single query. Traffic is growing about 5% a month, so you are back here in roughly a year, with fewer and pricier sizes left to move up to.',
      ],
      scene: base(0.3, 0.52, { sub: '2× CPU and memory', tags: [{ text: 'CPU 52%', tone: 'amber', icon: 'gauge' }] }),
      values: { p95: ['190 ms', 'warn'], db: ['52%', 'warn'], err: ['0.2%', 'good'], cost: ['$3.4k', 'bad'] },
      see: { story: 'scale-up-out', step: 3 },
    },
    {
      text: 'Cache hot show pages in Redis (cache-aside, 60 s TTL)',
      verdict: 'best',
      title: 'That is the fix: stop asking the same question',
      why: [
        'The load was a few popular, rarely changing reads asked thousands of times. Now the handler checks Redis first and only goes to Postgres on a miss, then stores the answer for 60 seconds. With the traffic this skewed, about 92% of reads hit the cache.',
        'Postgres drops from 94% to under 20%, page loads fall to tens of milliseconds, and the extra cost is a small Redis node. A host edit shows up within a minute, which the product already accepts. Delete the key when a host saves, and it shows up at once.',
        'Watch the hit rate and Redis memory from day one, and make sure a Redis outage falls back to Postgres rather than failing pages.',
      ],
      scene: {
        entities: {
          listeners: listeners(),
          lb: lb(),
          a: api('API 1', -4, 0.28),
          b: api('API 2', 4, 0.28),
          cache: { kind: 'cache', x: -11, y: 8, label: 'Redis', sub: 'show pages, 60 s TTL', load: 0.35, state: 'new', tags: [{ text: 'hit rate 92%', tone: 'green', icon: 'check' }] },
          db: pg(0.18, { tags: [{ text: 'CPU 18%', tone: 'green', icon: 'check' }] }),
        },
        links: {
          ul: { from: 'listeners', to: 'lb' },
          la: { from: 'lb', to: 'a' },
          lbb: { from: 'lb', to: 'b' },
          ac: { from: 'a', to: 'cache' },
          bc: { from: 'b', to: 'cache', via: [[4, 3], [-11, 3]] },
          ad: { from: 'a', to: 'db' },
          bd: { from: 'b', to: 'db' },
        },
        flows: [
          { route: ['ul', ['la', 'lbb']], pick: 'rr', rate: 3, back: true },
          { route: [['ac', 'bc']], pick: 'rr', rate: 2.8, back: true },
          { route: [['ad', 'bd']], pick: 'rr', rate: 0.3, kind: 'slow', back: true },
          { route: ['ac'], rate: 0.3, kind: 'write' },
        ],
      },
      values: { p95: ['45 ms', 'good'], db: ['18%', 'good'], err: ['0%', 'good'], cost: ['$2.1k', 'good'] },
      see: { story: 'caching', step: 1 },
      go: {
        code: `func (s *Shows) Page(ctx context.Context, id string) ([]byte, error) {
	key := "show:" + id
	if b, err := s.redis.Get(ctx, key); err == nil {
		return b, nil // hit: no query at all
	}
	// Miss, or Redis is down: fall back to the source of truth.
	b, err := s.renderFromDB(ctx, id)
	if err != nil {
		return nil, err
	}
	_ = s.redis.Set(ctx, key, b, 60*time.Second) // best effort
	return b, nil
}`,
        caption: 'Cache-aside: try Redis, fall back to Postgres, fill the cache on the way out. A cache error never fails the page.',
        lesson: 'l5-caching-strategies',
      },
    },
    {
      text: 'Put a CDN in front of the whole site',
      verdict: 'bad',
      title: 'The CDN caches the pictures, not the queries',
      why: [
        'Show pages are personalised: a signed-in listener sees a Follow button and a "continue listening" bar, so the HTML is sent with `Cache-Control: private` and the CDN correctly passes it through to the origin. Caching it would show one person\'s page to another.',
        'The CDN now serves cover art and CSS, which never touched Postgres. Bandwidth is cheaper and images load faster, but the database stays at 93%. A CDN helps only for responses that are the same for everyone.',
      ],
      scene: withCdn(),
      values: { p95: ['590 ms', 'bad'], db: ['93%', 'bad'], err: ['2.9%', 'bad'], cost: ['$2.2k', 'warn'] },
      see: { story: 'content-delivery', step: 1 },
    },
  ],
  thinking: [
    'What is actually out of capacity: the API servers or the database?',
    'Are the expensive queries reads or writes, and how skewed are they toward a few keys?',
    'How stale can this data be before a user or the business notices?',
    'Does this change remove work from the bottleneck, or only move it somewhere else?',
    'When traffic doubles next year, does the fix still hold, and what does it cost?',
  ],
  takeaway: 'Find the resource that is actually full before you add capacity. For a read-heavy, skewed workload that tolerates a little staleness, a cache removes the work instead of buying a bigger box to do it.',
  lessons: ['b5-scale-caching', 'l5-caching-strategies', 'b3-access-redis-caching', 'b5-perf-capacity-planning'],
}
