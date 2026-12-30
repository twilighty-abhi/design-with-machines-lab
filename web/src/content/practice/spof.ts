import type { GaugeValues, Spot } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneFlow, SceneLink } from '../../types/story.ts'

// A shift-swap web app for a hospital's nurses: one Go binary on three VMs, behind one
// load balancer. Sessions live in a Redis node, a second Redis node caches rota pages,
// and Postgres holds the rota itself. A metrics server scrapes everything.
type E = Partial<SceneEntity>
type Part = 'lb' | 'a' | 'b' | 'c' | 'sess' | 'cache' | 'db' | 'mon'

const downTag = { text: 'down', tone: 'red' as const, icon: 'alert' as const }

const ents = (down: Part | undefined, patch: Partial<Record<string, E>>): Record<string, SceneEntity> => {
  const e = (id: string, base: SceneEntity): SceneEntity => ({
    ...base,
    ...(down === id ? { state: 'down' as const, load: 0, tags: [downTag] } : {}),
    ...patch[id],
  })
  return {
    users: e('users', { kind: 'users', x: -18, y: 2, count: 6, label: 'Nurses', sub: 'phones and ward PCs' }),
    lb: e('lb', { kind: 'lb', x: -12, y: 2, label: 'Load balancer', sub: 'one VM' }),
    a: e('a', { kind: 'server', x: -4, y: -7, label: 'App A', sub: 'Go app', go: 'http.Server', load: 0.35 }),
    b: e('b', { kind: 'server', x: -4, y: 0, label: 'App B', sub: 'Go app', go: 'http.Server', load: 0.35 }),
    c: e('c', { kind: 'server', x: -4, y: 7, label: 'App C', sub: 'Go app', go: 'http.Server', load: 0.35 }),
    sess: e('sess', { kind: 'kv', x: 6, y: -10, label: 'Session store', sub: 'Redis, one node', load: 0.2 }),
    cache: e('cache', { kind: 'cache', x: 6, y: 10, label: 'Page cache', sub: 'Redis, one node', load: 0.3 }),
    db: e('db', { kind: 'db', x: 12, y: 0, label: 'Postgres', sub: 'primary, no replica', load: 0.3 }),
    mon: e('mon', { kind: 'monitor', x: -16, y: 11, label: 'Metrics', sub: 'scrapes every 15 s' }),
  }
}

const servers = ['a', 'b', 'c'] as const
const lbLink: Record<string, string> = { a: 'la', b: 'lb2', c: 'lc' }
const laneX: Record<string, number> = { a: 2, b: 1, c: 3 }

const links = (down: Part | undefined, fail: Partial<Record<string, number>> = {}): Record<string, SceneLink> => {
  const l: Record<string, SceneLink> = {
    ul: { from: 'users', to: 'lb' },
    la: { from: 'lb', to: 'a' },
    lb2: { from: 'lb', to: 'b' },
    lc: { from: 'lb', to: 'c' },
    mon: { from: 'mon', to: 'lb', style: 'dashed', label: 'scrape', via: [[-12, 11]] },
  }
  for (const s of servers) {
    // each server has its own vertical lane between the servers and the stores, so the
    // nine wires never share a stretch or run behind another box
    const sy = ents(undefined, {})[s].y
    const lane = laneX[s]
    l[`${s}s`] = { from: s, to: 'sess', via: [[lane, sy]] }
    l[`${s}c`] = { from: s, to: 'cache', via: [[lane, sy]] }
    l[`${s}d`] = { from: s, to: 'db', via: [[lane, sy]] }
  }
  for (const [id, link] of Object.entries(l)) {
    if (down && (link.from === down || link.to === down)) link.style = 'cut'
    if (fail[id] !== undefined) link.fail = fail[id]
  }
  return l
}

/** The normal flows, skipping a dead server. Data-store flows can be dropped or re-rated. */
const flows = (skip?: Part, rates: { sess?: number; cache?: number; db?: number } = {}): SceneFlow[] => {
  const live = servers.filter((s) => s !== skip)
  const out: SceneFlow[] = [{ route: ['ul', live.map((s) => lbLink[s])], pick: 'rr', rate: 2.4, back: true }]
  const store = (suffix: string, rate: number | undefined, dflt: number) => {
    if (rate === 0) return
    out.push({ route: [live.map((s) => `${s}${suffix}`)], pick: 'rr', rate: rate ?? dflt, back: true })
  }
  store('s', rates.sess, 1)
  store('c', rates.cache, 1.2)
  store('d', rates.db, 0.6)
  return out
}

const scene = (down?: Part, patch: Partial<Record<string, E>> = {}, fail: Partial<Record<string, number>> = {}, f?: SceneFlow[]): Scene => ({
  entities: ents(down, patch),
  links: links(down, fail),
  flows: f ?? flows(down),
})

const v = (served: GaugeValues[string], signin: GaugeValues[string], up: GaugeValues[string], p95: GaugeValues[string]): GaugeValues => ({ served, signin, up, p95 })

const appServer = (id: 'a' | 'b' | 'c', name: string) => ({
  name,
  right: false,
  verdict: 'bad' as const,
  title: 'The site keeps going',
  why: [
    `The load balancer health-checks every app server. A few seconds after ${name} stops answering \`/healthz\`, it drops out of the pool and the other two take its share. Requests that were in flight on ${name} fail; nurses see one error and press again.`,
    'Nothing a user needs lives only on that VM: sessions are in Redis and the rota is in Postgres. That is what makes the three copies real copies.',
    'Check the headroom, though: two servers now carry what three did. At 35% each before, they sit near 53% now. Fine here; at 70% before, the survivors would tip over too.',
  ],
  scene: scene(id, Object.fromEntries(servers.filter((s) => s !== id).map((s) => [s, { load: 0.53 }]))),
  values: v(['≈100%', 'good'], ['everyone', 'good'], ['2 / 3', 'warn'], ['210 ms', 'good']),
  see: { story: 'redundancy-failover', step: 2 },
})

export const item: Spot = {
  id: 'spof',
  kind: 'spot',
  title: 'Find the single points of failure',
  blurb: 'One box in this hospital shift app will die tonight. Which deaths take the whole app down?',
  part: 'reliability',
  level: 'beginner',
  minutes: 5,
  legend: ['req', 'res', 'fail'],
  lessons: ['b7-res-redundancy-failover', 'b5-scale-load-balancing', 'b3-scale-read-replicas', 'l5-sessions'],
  gauges: [
    { key: 'served', label: 'Requests served' },
    { key: 'signin', label: 'Nurses signed in' },
    { key: 'up', label: 'App servers up' },
    { key: 'p95', label: 'p95 latency' },
  ],
  brief: [
    'Nurses use this app to swap shifts. Every page needs a signed-in user. The Go app runs on three VMs behind **one** load balancer VM. Each request looks up its session in a Redis node, reads rota pages through a second Redis node used as a cache, and falls back to Postgres on a cache miss. Writes go straight to Postgres, which has **no replica**.',
    'The handlers treat any cache error as a miss: if the page cache is unreachable, they read Postgres instead. A metrics server scrapes the load balancer and the apps for dashboards and alerts.',
  ],
  ask: 'Click the three parts whose failure alone takes the whole app down.',
  start: { scene: scene(), values: v(['100%', 'good'], ['everyone', 'good'], ['3 / 3', 'good'], ['180 ms', 'good']) },
  targets: {
    lb: {
      name: 'Load balancer',
      right: true,
      verdict: 'best',
      title: 'Yes: everything enters through one VM',
      why: [
        'Three healthy app servers, a healthy database, and nobody can reach any of it. The balancer is the only way in, and there is one of it.',
        'The usual fixes: a pair of balancers sharing a floating IP (one active, one standby, with a heartbeat), or a managed cloud load balancer that is already spread across zones. Either way, test the takeover, not just the config.',
      ],
      scene: scene('lb', {}, { ul: 1 }, [{ route: ['ul'], rate: 2.4 }]),
      values: v(['0%', 'bad'], ['unreachable', 'bad'], ['3 / 3', 'good'], ['timeouts', 'bad']),
      see: { story: 'load-balancing', step: 6 },
    },
    a: appServer('a', 'App A'),
    b: appServer('b', 'App B'),
    c: appServer('c', 'App C'),
    sess: {
      name: 'Session store',
      right: true,
      verdict: 'best',
      title: 'Yes: no sessions, no signed-in users',
      why: [
        'Every page asks Redis "who is this cookie?". With the node gone, every lookup fails, so every request is treated as signed out. The app servers are fine and fast: they are quickly answering "please sign in" to everyone, and sign-in itself cannot store a session either.',
        'It is easy to miss because it looks like a cache. It is not: it holds state nobody else has. Fixes: a Redis replica with automatic failover (Sentinel or a managed service), or signed session cookies so there is no store to lose. Keep the session lifetime short either way.',
      ],
      scene: scene('sess', { a: { tags: [{ text: '401 sign in', tone: 'red', icon: 'lock' }] }, b: { tags: [{ text: '401 sign in', tone: 'red', icon: 'lock' }] }, c: { tags: [{ text: '401 sign in', tone: 'red', icon: 'lock' }] } }, { as: 1, bs: 1, cs: 1 }, flows(undefined, { cache: 0, db: 0 })),
      values: v(['0% useful', 'bad'], ['nobody', 'bad'], ['3 / 3', 'good'], ['40 ms', 'none']),
      see: { story: 'stateless-services', step: 4 },
      go: {
        code: `sess, err := store.Get(ctx, cookie.Value)
if err != nil {
	// Redis is down: we cannot tell who this is.
	// There is no safe fallback, so every page fails.
	http.Redirect(w, r, "/login", http.StatusSeeOther)
	return
}`,
        caption: 'Compare with the page cache below: a cache miss has a fallback (ask Postgres); a missing session has none.',
        lesson: 'l5-sessions',
      },
    },
    cache: {
      name: 'Page cache',
      right: false,
      verdict: 'ok',
      title: 'Slower, but up',
      why: [
        'One node, so it *looks* like a single point of failure. But the code treats a cache error as a miss and reads Postgres. Every rota page now costs a query: Postgres goes from 30% to about 80% busy and p95 more than doubles. Nobody is locked out.',
        'Two lessons. A cache with a fallback is a performance part, not an availability part. And check that the fallback can carry the load: if Postgres had been at 60% before, losing the cache would have taken it down too. Size the database for a cold cache, or shed load when the cache is gone.',
      ],
      scene: scene('cache', { db: { load: 0.8, state: 'slow', tags: [{ text: 'every read', tone: 'amber', icon: 'database' }] } }, {}, flows(undefined, { cache: 0, db: 2.2 })),
      values: v(['100%', 'good'], ['everyone', 'good'], ['3 / 3', 'good'], ['450 ms', 'warn']),
      see: { story: 'caching', step: 1 },
      go: {
        code: `page, err := cache.Get(ctx, key)
if err != nil { // a miss, or Redis is down: same path
	page, err = loadRota(ctx, db, wardID, week)
	if err != nil {
		http.Error(w, "try again", http.StatusServiceUnavailable)
		return
	}
}`,
        caption: 'Treating a cache error as a miss is what keeps this node off the list of single points of failure.',
      },
    },
    db: {
      name: 'Postgres',
      right: true,
      verdict: 'best',
      title: 'Yes: the only copy of the rota',
      why: [
        'Writes fail at once: nobody can swap a shift. Reads survive only for pages already in the cache, and fail on every miss. Within minutes the app is useless.',
        'The fix is a streaming replica in another zone and a tested way to promote it: automatic with a managed database or a failover manager, or a short runbook a human follows. Also decide what you lose: with asynchronous replication, the last second or so of writes may not have reached the replica.',
      ],
      scene: scene('db', { cache: { tags: [{ text: 'old pages only', tone: 'amber', icon: 'clock' }] } }, { ad: 1, bd: 1, cd: 1 }, flows(undefined, { db: 1.2 })),
      values: v(['≈10% (cached)', 'bad'], ['everyone', 'good'], ['3 / 3', 'good'], ['errors', 'bad']),
      see: { story: 'replication', step: 6 },
    },
    mon: {
      name: 'Metrics server',
      right: false,
      verdict: 'ok',
      title: 'Users notice nothing, but you are blind',
      why: [
        'The metrics server is beside the request path, not on it. Requests keep flowing at full speed.',
        'It still matters: your dashboards go flat and your alerts stop. If something else fails now, nobody gets paged. Alert on the monitor itself, from somewhere outside it (a dead-man\'s switch: an alert that fires when the "I am alive" signal stops).',
      ],
      scene: scene('mon'),
      values: v(['100%', 'good'], ['everyone', 'good'], ['3 / 3', 'good'], ['180 ms', 'good']),
      see: { story: 'observability', step: 6 },
    },
  },
  thinking: [
    'Follow one request from the nurse\'s phone to the data and back. Which boxes does it touch on the way?',
    'For each box on that path: how many copies are there, and does something route around a dead one automatically?',
    'Does the code have a fallback when this box errors (cache miss → database), or does the request simply fail?',
    'Is the box on the request path or beside it (metrics, async jobs)? Beside-the-path failures hurt later, not now.',
    'Once each box has a twin: do the twins share a fate, such as one zone, one power feed, one config push?',
  ],
  takeaway: 'A **single point of failure** is anything with one copy on the request path and no fallback in code. Look past the obvious boxes: a "cache" that holds sessions is state, while a real cache with a fallback is only speed.',
}
