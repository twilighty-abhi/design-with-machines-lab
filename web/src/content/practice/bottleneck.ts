import type { GaugeValues, Spot } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneFlow, SceneLink, SceneTag } from '../../types/story.ts'

// A recipe site's Go API. Monday's launch added a "recently viewed" panel, and each page
// now makes several more Redis calls. Traffic is up only 10%, but p99 is up about 7×.
type E = Partial<SceneEntity>
type Patch = Partial<Record<string, E>>

const tag = (text: string, tone: SceneTag['tone'], icon?: SceneTag['icon']): SceneTag => ({ text, tone, icon })

const base = (p: Patch = {}): Record<string, SceneEntity> => {
  const e = (id: string, b: SceneEntity): SceneEntity => ({ ...b, ...p[id] })
  return {
    users: e('users', { kind: 'users', x: -14, y: -8, count: 8, label: 'Cooks', sub: '≈ 2,200 req/s' }),
    lb: e('lb', { kind: 'lb', x: -9.5, y: -3.5, label: 'Load balancer', load: 0.15, tags: [tag('CPU 15%', 'green', 'gauge')] }),
    a: e('a', { kind: 'server', x: 2, y: -5, label: 'App A', sub: 'Go API', go: 'http.Server', load: 0.72, tags: [tag('CPU 72%', 'amber', 'gauge'), tag('goroutines ×6', 'amber', 'activity')] }),
    b: e('b', { kind: 'server', x: -9.5, y: 8.5, label: 'App B', sub: 'Go API', go: 'http.Server', load: 0.72, tags: [tag('CPU 72%', 'amber', 'gauge'), tag('goroutines ×6', 'amber', 'activity')] }),
    redis: e('redis', { kind: 'cache', x: 8, y: 3, label: 'Redis', sub: '4 vCPU host', load: 0.99, state: 'hot', tags: [tag('host CPU 27%', 'green', 'gauge'), tag('main thread 99%', 'red', 'alert')] }),
    db: e('db', { kind: 'db', x: -1, y: 13, label: 'Postgres', sub: 'recipes', load: 0.58, tags: [tag('CPU 58%', 'amber', 'gauge'), tag('disk 40%', 'green')] }),
  }
}

const baseLinks = (): Record<string, SceneLink> => ({
  ul: { from: 'users', to: 'lb' },
  la: { from: 'lb', to: 'a' },
  lb2: { from: 'lb', to: 'b' },
  ar: { from: 'a', to: 'redis' },
  br: { from: 'b', to: 'redis' },
  ad: { from: 'a', to: 'db', via: [[2, 13]] },
  bd: { from: 'b', to: 'db' },
})

const baseFlows = (slow: boolean): SceneFlow[] => [
  { route: ['ul', ['la', 'lb2']], pick: 'rr', rate: 3, back: true },
  { route: [['ar', 'br']], pick: 'rr', rate: 3.5, kind: slow ? 'slow' : 'req', back: true },
  { route: [['ad', 'bd']], pick: 'rr', rate: 0.8, back: true },
]

const start: Scene = { entities: base(), links: baseLinks(), flows: baseFlows(true) }

const v = (p99: string, p99t: GaugeValues[string][1], rps: string, rpst: GaugeValues[string][1], busiest: string, bt: GaugeValues[string][1]): GaugeValues => ({
  p99: [p99, p99t],
  rps: [rps, rpst],
  busiest: [busiest, bt],
})
const unchanged = v('640 ms', 'bad', '2,200 / s', 'warn', 'Redis thread 99%', 'bad')

// Doubling the app tier: four app servers, half as busy, all still queuing on Redis.
const appDoubled = (): Scene => {
  const entities = base({
    a: { load: 0.36, tags: [tag('CPU 36%', 'green', 'gauge'), tag('waiting on Redis', 'amber', 'hourglass')] },
    b: { load: 0.36, tags: [tag('CPU 36%', 'green', 'gauge'), tag('waiting on Redis', 'amber', 'hourglass')] },
  })
  entities.c = { kind: 'server', x: -1, y: -13, label: 'App C', sub: 'new', go: 'http.Server', load: 0.36, state: 'new' }
  entities.d = { kind: 'server', x: -19, y: 5, label: 'App D', sub: 'new', go: 'http.Server', load: 0.36, state: 'new' }
  const links: Record<string, SceneLink> = {
    ...baseLinks(),
    lc: { from: 'lb', to: 'c' },
    ld: { from: 'lb', to: 'd' },
    cr: { from: 'c', to: 'redis', via: [[8, -13]] },
    dr: { from: 'd', to: 'redis', via: [[-19, 16], [8, 16]] },
  }
  return {
    entities,
    links,
    flows: [
      { route: ['ul', ['la', 'lb2', 'lc', 'ld']], pick: 'rr', rate: 3, back: true },
      { route: [['ar', 'br', 'cr', 'dr']], pick: 'rr', rate: 3.5, kind: 'slow', back: true },
      { route: [['ad', 'bd']], pick: 'rr', rate: 0.8, back: true },
    ],
  }
}

// Doubling Redis: a second node, keys split between the two by hash.
const redisDoubled = (): Scene => {
  const relaxed = (t: string) => ({ load: 0.5, state: 'ok' as const, tags: [tag(t, 'green', 'gauge'), tag('main thread 50%', 'green', 'check')] })
  const entities = base({
    redis: { label: 'Redis 1', sub: 'half the keys', ...relaxed('host CPU 14%') },
    a: { load: 0.7, tags: [tag('CPU 70%', 'amber', 'gauge'), tag('goroutines normal', 'green', 'check')] },
    b: { load: 0.7, tags: [tag('CPU 70%', 'amber', 'gauge'), tag('goroutines normal', 'green', 'check')] },
  })
  entities.redis2 = { kind: 'cache', x: 17, y: -9, label: 'Redis 2', sub: 'the other half', ...relaxed('host CPU 13%'), state: 'new' }
  return {
    entities,
    links: { ...baseLinks(), ar2: { from: 'a', to: 'redis2' }, br2: { from: 'b', to: 'redis2', via: [[11, 8.5], [11, -9]] } },
    flows: [
      { route: ['ul', ['la', 'lb2']], pick: 'rr', rate: 3, back: true },
      { route: [['ar', 'br', 'ar2', 'br2']], pick: 'rr', rate: 3.5, back: true },
      { route: [['ad', 'bd']], pick: 'rr', rate: 0.8, back: true },
    ],
  }
}

export const item: Spot = {
  id: 'bottleneck',
  kind: 'spot',
  title: 'One part to double',
  blurb: 'p99 is up seven times after a feature launch. You may double one part of the system. Which one helps?',
  part: 'foundations',
  level: 'intermediate',
  minutes: 5,
  legend: ['req', 'res', { kind: 'slow', label: 'queued call' }],
  lessons: ['b5-perf-bottlenecks', 'b1-est-latency-throughput', 'b5-scale-caching', 'b5-perf-load-testing'],
  gauges: [
    { key: 'p99', label: 'p99 latency' },
    { key: 'rps', label: 'Throughput' },
    { key: 'busiest', label: 'Busiest resource' },
  ],
  brief: [
    'Monday\'s release added a "recently viewed" panel to every recipe page. Each page now makes about eight Redis calls instead of two. Traffic is up only 10%, but p99 went from 90 ms to 640 ms.',
    'Your dashboards show utilisation per part, on the tags in the scene. The app servers look busy. Postgres looks busy too. Redis says its host CPU is 27%. Remember one fact about Redis: it runs commands **one at a time on a single main thread**, so a 4-core host at 27% can still be out of room.',
    'The budget allows doubling exactly one part: twice the app servers, a second Redis node sharing the keys, a Postgres instance twice the size, or a second load balancer.',
  ],
  ask: 'Click the one part you would double. Only one choice brings p99 back down.',
  start: { scene: start, values: unchanged },
  targets: {
    lb: {
      name: 'Load balancer',
      right: false,
      verdict: 'bad',
      title: 'Nothing changes',
      why: [
        'At 15% the balancer is idle most of the time. A second one is good for redundancy, but no request was waiting on it, so no request gets faster.',
      ],
      scene: { ...start, entities: base({ lb: { sub: 'now two', tags: [tag('CPU 8%', 'green', 'gauge')] } }) },
      values: unchanged,
      see: { story: 'latency-throughput', step: 2 },
    },
    a: {
      name: 'App servers',
      right: false,
      verdict: 'bad',
      title: 'Busy is not the same as the bottleneck',
      why: [
        'CPU on the app servers halves, from 72% to 36%, and p99 does not move. At 72% the servers had room: a request spends a few milliseconds of CPU there and most of its 640 ms waiting for Redis.',
        'The clue was "goroutines ×6". By Little\'s law, in-flight work = arrival rate × time in system. Arrivals barely changed, so six times the goroutines means each request now takes several times longer *somewhere downstream*. Goroutines parked on a network call cost memory, not CPU.',
        'Worse, four servers open more connections to Redis and push the same commands into the same single thread.',
      ],
      scene: appDoubled(),
      values: v('630 ms', 'bad', '2,200 / s', 'warn', 'Redis thread 99%', 'bad'),
      see: { story: 'latency-throughput', step: 7 },
    },
    b: {
      name: 'App servers',
      right: false,
      verdict: 'bad',
      title: 'Busy is not the same as the bottleneck',
      why: [
        'CPU on the app servers halves and p99 does not move. Requests were not waiting for app CPU; they were waiting in line for Redis.',
        'The clue was "goroutines ×6" with traffic up only 10%: when in-flight work grows much faster than arrivals, the time per request has grown, and the growth is downstream.',
      ],
      scene: appDoubled(),
      values: v('630 ms', 'bad', '2,200 / s', 'warn', 'Redis thread 99%', 'bad'),
      see: { story: 'latency-throughput', step: 7 },
    },
    redis: {
      name: 'Redis',
      right: true,
      verdict: 'best',
      title: 'The bottleneck',
      why: [
        'Redis was the one saturated resource. Its host CPU read 27% because one core of four was pegged: the main thread that runs every command was at 99%. At that utilisation every burst forms a queue, and waiting time grows much faster than load (the "last 20%" effect).',
        'With a second node and the keys split between them by hash, each main thread sits near 50%. Queues drain, goroutine counts fall back to normal and p99 returns to about 110 ms.',
        'Cheaper follow-ups: fetch the panel\'s keys in one round trip (a pipeline or a multi-key get) instead of six separate calls, and cache the panel for a few seconds in process. Then measure again before buying more.',
      ],
      scene: redisDoubled(),
      values: v('110 ms', 'good', '2,200 / s', 'good', 'App CPU 70%', 'warn'),
      see: { story: 'latency-throughput', step: 2 },
    },
    db: {
      name: 'Postgres',
      right: false,
      verdict: 'bad',
      title: 'A bigger database, same latency',
      why: [
        'At 58% CPU and 40% disk, Postgres had headroom, and most reads never reach it because they hit Redis first. Doubling it lowers its utilisation to about 30%, which nobody notices.',
        'This is the most common wasted upgrade: the database is the usual suspect, so it gets the money. Find the resource that is *saturated or queuing* first (the USE method: utilisation, saturation, errors, per resource), then spend.',
      ],
      scene: { ...start, entities: base({ db: { sub: '2× size', load: 0.3, tags: [tag('CPU 30%', 'green', 'gauge')] } }) },
      values: unchanged,
      see: { story: 'observability', step: 2 },
    },
  },
  thinking: [
    'What changed? Traffic grew 10%, latency grew 7×: something hit a limit, it did not just get more work.',
    'Which resource is near 100%, measured where the work is serialised (one thread, one lock, one disk), not averaged over the whole host?',
    'Where are requests *waiting*? Rising in-flight counts with flat arrivals mean time is being spent downstream.',
    'If I double this part, does the queue in front of the slow part get shorter, or do I just send it work faster?',
    'Is there a cheaper fix than buying hardware: fewer calls per request, batching, a short in-process cache?',
  ],
  takeaway: 'Speed up the **one resource that is saturated**, and measure utilisation where work queues up. A busy-looking part with headroom is not the constraint, and averaged host CPU can hide a single maxed-out thread.',
}
