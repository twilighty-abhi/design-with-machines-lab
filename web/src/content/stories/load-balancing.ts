import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const users = (count = 8, label = '200k users'): SceneEntity => ({ kind: 'users', x: 0, y: -9, count, label })
const server = (x: number, name: string, load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x, y: 3, label: name, sub: 'Go API', go: 'http.Server', load, ...extra,
})
const pool = (a: Partial<SceneEntity> = {}, b: Partial<SceneEntity> = {}, c: Partial<SceneEntity> = {}) => ({
  a: server(-6, 'Server A', 0.35, a),
  b: server(0, 'Server B', 0.36, b),
  c: server(6, 'Server C', 0.34, c),
})
const lb = (tag?: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'lb', x: 0, y: -3, label: 'Load balancer', sub: 'one public address',
  tags: tag ? [{ text: tag, icon: 'replay' }] : undefined, ...extra,
})
const lbLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ul: { from: 'users', to: 'lb' },
  la: { from: 'lb', to: 'a', ...extra.la },
  lb2: { from: 'lb', to: 'b', ...extra.lb2 },
  lc: { from: 'lb', to: 'c', ...extra.lc },
})
const balanced = (rate = 4.5, extra = {}) => [{ route: ['ul', ['la', 'lb2', 'lc']], pick: 'rr' as const, rate, back: true, ...extra }]

const withLb = (tag?: string, p = pool()): Scene => ({
  entities: { users: users(), lb: lb(tag), ...p },
  links: lbLinks(),
  flows: balanced(),
})

export const story: Story = {
  id: 'load-balancing',
  part: 'scaling',
  title: 'Load Balancing',
  summary: 'One front door for many servers, and the rules that decide who gets which request.',
  minutes: 12,
  level: 'beginner',
  metrics: [
    { id: 'rps', label: 'Requests', unit: 'rps' },
    { id: 'p95', label: 'p95 latency', unit: 'ms', good: 'low' },
    { id: 'errors', label: 'Errors', unit: 'pct', good: 'low' },
    { id: 'healthy', label: 'Healthy servers', unit: 'none', good: 'high' },
  ],
  legend: ['req', 'res', { kind: 'heavy', label: 'expensive request' }, { kind: 'ping', label: 'health check' }, 'fail'],
  goals: [
    { text: 'Why more servers need one front door', step: 0 },
    { text: 'Round robin versus least connections', step: 2 },
    { text: 'Health checks that route around a crash', step: 5 },
    { text: 'Removing the balancer as a single point of failure', step: 6 },
    { text: 'Deploying without downtime', step: 8 },
  ],
  steps: [
    {
      short: 'Hot spot',
      chapter: 'problem',
      title: 'Three servers, one address',
      body: [
        'Traffic grew, so we started two more copies of our Go API. But DNS still hands every user the address of Server B, so all the traffic goes there while A and C do nothing.',
        'The new machines cost money and helped no one. Something has to spread requests across them.',
      ],
      callout: { kind: 'warn', text: 'Extra servers only help if requests actually reach them.' },
      metrics: { rps: 6000, p95: 1800, errors: 12, healthy: '3 / 3' },
      scene: {
        entities: {
          users: users(),
          ...pool({ load: 0.04 }, { load: 1, state: 'hot', tags: [{ text: 'all traffic', tone: 'red', icon: 'alert' }] }, { load: 0.04 }),
        },
        links: { ub: { from: 'users', to: 'b', fail: 0.2 } },
        flows: [{ route: ['ub'], rate: 6, back: true }],
      },
    },
    {
      short: 'Add an LB',
      chapter: 'solution',
      title: 'Put a load balancer in front',
      body: [
        'A **load balancer** becomes the one public address. Users connect to it, it forwards each request to a server behind it and passes the answer back.',
        'The servers behind it are its **pool**. Servers can join or leave the pool and users never notice.',
      ],
      callout: { kind: 'insight', text: 'Clients now depend on one stable address, not on any particular machine.' },
      changes: ['+ Load balancer', '~ Users talk to the balancer, not to servers', '~ CPU 4 / 100 / 4% → about 35% each'],
      metrics: { rps: 6000, p95: 90, errors: 0, healthy: '3 / 3' },
      scene: withLb(),
    },
    {
      short: 'Round robin',
      chapter: 'technique',
      title: 'Round robin: take turns',
      body: [
        'The simplest rule is **round robin**: A, then B, then C, then A again. The animation is slowed down so you can follow each request.',
        'It is cheap and fair when the servers are the same size and every request costs about the same.',
      ],
      callout: { kind: 'tip', text: '**Weighted** round robin sends a bigger machine a bigger share, for example 2 : 1 : 1.' },
      changes: ['~ Strategy: round robin', '~ Slowed down to follow each request'],
      metrics: { rps: 6000, p95: 90, errors: 0, healthy: '3 / 3' },
      scene: { ...withLb('round robin'), flows: balanced(1.4) },
      go: {
        code: `type RoundRobin struct {
	next    atomic.Uint64
	backends []*url.URL
}

func (r *RoundRobin) Pick() *url.URL {
	n := r.next.Add(1) - 1
	return r.backends[n%uint64(len(r.backends))]
}`,
        caption: 'An atomic counter makes the turn-taking safe when thousands of goroutines pick at once, without a mutex.',
        lesson: 'b5-scale-load-balancing',
      },
    },
    {
      short: 'Uneven work',
      chapter: 'problem',
      title: 'When requests are not equal',
      body: [
        'Real traffic is lumpy. Rendering a page takes 5 ms; exporting a year of invoices takes 5 seconds. Round robin counts *requests*, not *work*.',
        'Here every third request is heavy, and the rotation happens to give all of them to Server B. B falls behind while A and C coast.',
      ],
      callout: { kind: 'warn', text: 'Round robin does not know how busy a server is.' },
      changes: ['+ Heavy requests', '~ Server B CPU 36% → 97%', '~ p95 latency 90 ms → 1.2 s'],
      metrics: { rps: 6000, p95: 1200, errors: 3, healthy: '3 / 3' },
      scene: {
        entities: {
          users: users(),
          lb: lb('round robin'),
          ...pool({ load: 0.25 }, { load: 0.97, state: 'hot', tags: [{ text: '23 queued', tone: 'red', icon: 'hourglass' }] }, { load: 0.26 }),
        },
        links: lbLinks(),
        flows: balanced(3, { pattern: ['req', 'heavy', 'req'] }),
      },
    },
    {
      short: 'Least conns',
      chapter: 'technique',
      title: 'Least connections',
      body: [
        'With **least connections** the balancer counts how many requests each server is still working on and sends the next one to the least busy.',
        'A server stuck on slow work holds more open requests, so it gets fewer new ones. The load evens out by itself.',
      ],
      callout: { kind: 'tip', text: 'Other rules: least response time, hashing the client IP (same client, same server) and **power of two choices**: pick two servers at random and use the less busy one.' },
      changes: ['~ Strategy: least connections', '~ Server B CPU 97% → 52%', '~ p95 latency 1.2 s → 140 ms'],
      metrics: { rps: 6000, p95: 140, errors: 0, healthy: '3 / 3' },
      scene: {
        entities: {
          users: users(),
          lb: lb(undefined, { tags: [{ text: 'least connections', icon: 'gauge' }] }),
          ...pool(
            { load: 0.5, tags: [{ text: '4 active' }] },
            { load: 0.52, tags: [{ text: '9 active' }] },
            { load: 0.48, tags: [{ text: '4 active' }] },
          ),
        },
        links: lbLinks(),
        flows: [{ route: ['ul', ['la', 'lb2', 'lc']], pick: 'weights', weights: [0.42, 0.16, 0.42], rate: 3, pattern: ['req', 'heavy', 'req'], back: true }],
      },
    },
    {
      short: 'Health checks',
      chapter: 'technique',
      title: 'Health checks route around a crash',
      body: [
        'Every few seconds the balancer calls `GET /healthz` on each server. A server that fails several checks in a row leaves the pool; when it passes again, it comes back.',
        'Server C just crashed. Users did not see a single error: their requests simply went to A and B.',
      ],
      callout: { kind: 'insight', text: 'Health checks plus spare capacity mean no single server can take the site down.' },
      changes: ['− Server C crashed', '+ Health checks', '~ C removed from the pool', '~ Errors stay at 0%'],
      metrics: { rps: 6000, p95: 150, errors: 0, healthy: '2 / 3' },
      scene: {
        entities: {
          users: users(),
          lb: lb(undefined, { tags: [{ text: 'least connections', icon: 'gauge' }] }),
          ...pool({ load: 0.55 }, { load: 0.57 }, { load: 0, state: 'down', tags: [{ text: 'out of pool', tone: 'gray', icon: 'ban' }] }),
        },
        links: lbLinks({ lc: { style: 'off' } }),
        flows: [
          { route: ['ul', ['la', 'lb2']], pick: 'rr', rate: 3.4, back: true },
          { route: ['la'], kind: 'ping', bounce: true, rate: 0.5 },
          { route: ['lb2'], kind: 'ping', bounce: true, rate: 0.5 },
          { route: ['lc'], kind: 'fail', rate: 0.5 },
        ],
      },
      go: {
        code: `mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 500*time.Millisecond)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		http.Error(w, "db unreachable", http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusOK)
})`,
        caption: 'A health endpoint should answer quickly and say whether this instance can really serve traffic, for example whether it can reach its database.',
        lesson: 'b6-k8s-config-probes',
      },
    },
    {
      short: 'One LB?',
      chapter: 'problem',
      title: 'Who balances the balancer?',
      body: [
        'We removed every single point of failure among the servers and added a new one: the balancer itself. If it dies, nothing gets through, however healthy the servers are.',
      ],
      callout: { kind: 'warn', text: 'A component with no spare is a single point of failure, wherever it sits.' },
      changes: ['− Load balancer crashed', '~ Errors 0% → 100%'],
      metrics: { rps: 0, p95: 0, errors: 100, healthy: '3 / 3' },
      scene: {
        entities: { users: users(), lb: lb(undefined, { state: 'down', tags: [{ text: 'down', tone: 'red', icon: 'alert' }] }), ...pool({ load: 0.02 }, { load: 0.02 }, { load: 0.02 }) },
        links: lbLinks({ la: { style: 'off' }, lb2: { style: 'off' }, lc: { style: 'off' } }),
        flows: [{ route: ['ul'], kind: 'fail', rate: 3 }],
      },
    },
    {
      short: 'Failover',
      chapter: 'solution',
      title: 'A standby takes over the address',
      body: [
        'Run two balancers. The active one owns the public address; the standby watches it with heartbeats. When the heartbeats stop, the standby claims the address and carries on, usually within seconds.',
        'Managed cloud balancers do this for you across several machines and zones.',
      ],
      changes: ['+ Standby balancer', '+ Heartbeats between the pair', '~ Failover in seconds'],
      metrics: { rps: 6000, p95: 95, errors: 0, healthy: '3 / 3' },
      scene: {
        entities: {
          users: users(),
          lb: lb(undefined, { x: -3, tags: [{ text: 'active', tone: 'green', icon: 'check' }] }),
          lb2x: { kind: 'lb', x: 3, y: -3, label: 'Standby LB', state: 'off', tags: [{ text: 'standby', tone: 'gray' }] },
          ...pool(),
        },
        links: { ...lbLinks(), hb: { from: 'lb', to: 'lb2x', style: 'beat' } },
        flows: [...balanced(), { route: ['hb'], kind: 'ping', bounce: true, rate: 0.6 }],
      },
    },
    {
      short: 'Zero downtime',
      chapter: 'case',
      title: 'Case: deploying without downtime',
      body: [
        'Deploy day. Take Server A out of the pool and let its in-flight requests finish (*draining*). Upgrade it, wait for its health check to pass, put it back. Then B, then C.',
        'At every moment two servers are serving, so users never see a gap. This is a **rolling deploy**, and it only works because the balancer can add and remove servers.',
      ],
      callout: { kind: 'tip', text: 'In Go, draining is `http.Server.Shutdown`: stop accepting, finish in-flight requests, then return.' },
      changes: ['~ Server A draining for upgrade', '~ B and C carry the traffic'],
      metrics: { rps: 6000, p95: 110, errors: 0, healthy: '2 / 3' },
      scene: {
        entities: {
          users: users(),
          lb: lb(undefined, { tags: [{ text: 'least connections', icon: 'gauge' }] }),
          ...pool({ load: 0.1, state: 'off', sub: 'v1 → v2', tags: [{ text: 'draining', tone: 'amber', icon: 'hourglass' }] }, { load: 0.55, sub: 'v1' }, { load: 0.54, sub: 'v1' }),
        },
        links: lbLinks({ la: { style: 'dashed' } }),
        flows: [{ route: ['ul', ['lb2', 'lc']], pick: 'rr', rate: 4.5, back: true }],
      },
      go: {
        code: `ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
defer cancel()
if err := srv.Shutdown(ctx); err != nil {
	log.Printf("forced shutdown: %v", err)
}`,
        caption: '`Shutdown` closes the listeners, waits for active requests to finish and gives up when the context expires.',
        lesson: 'l4-graceful-shutdown',
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'A load balancer gives many servers one address. Round robin is simple; least connections adapts to uneven work. Health checks remove dead servers automatically, a standby removes the balancer as a single point of failure, and draining makes deploys invisible.',
        'All of this assumes any server can handle any request. That is the next story: **stateless services**.',
      ],
      metrics: { rps: 6000, p95: 90, errors: 0, healthy: '3 / 3' },
      scene: withLb('least connections'),
    },
  ],
  lessons: ['b5-scale-load-balancing', 'b5-lb-affinity-global', 'b6-traffic-reverse-proxies', 'b7-res-redundancy-failover'],
  goTakeaway:
    'In Go a small load balancer is `httputil.ReverseProxy` plus a `Rewrite` function that picks a backend, an atomic counter or a per-backend in-flight count for the strategy, and a goroutine with a `time.Ticker` that health-checks each backend. Your services cooperate by exposing a fast `/healthz` handler and calling `http.Server.Shutdown` on SIGTERM so they drain instead of dropping requests.',
  modelNote: 'A conceptual model: numbers are illustrative, request rates are slowed down so individual packets can be followed, and failover happens instantly here.',
}
