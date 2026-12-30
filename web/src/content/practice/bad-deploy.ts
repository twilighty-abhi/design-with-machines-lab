import type { Incident } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneFlow, SceneLink } from '../../types/story.ts'

// A shop's Go pricing service is about to ship v5.4. It has a bug no test can see:
// promo codes in an old format, still in a few percent of real carts, make it return 500.
type E = Partial<SceneEntity>

const shoppers = (x: E = {}): SceneEntity => ({ kind: 'users', x: -14, y: 0, count: 8, label: 'Shoppers', sub: 'checking out', ...x })
const lb = (x: E = {}): SceneEntity => ({ kind: 'lb', x: -7, y: 0, label: 'load balancer', ...x })
const SY = [-7, 0, 7]
const server = (n: number, version: string, x: E = {}): SceneEntity => ({ kind: 'server', x: 1, y: SY[n - 1], label: `pricing ${n}`, sub: version, go: 'http.Server', load: 0.5, ...x })
const ci = (x: E = {}): SceneEntity => ({ kind: 'ci', x: -8, y: 10, label: 'pipeline', sub: 'v5.4 image built', ...x })

const old = (n: number, x: E = {}) => server(n, 'v5.3', x)
const bad = (n: number, x: E = {}) => server(n, 'v5.4', { tags: [{ text: '500 on old promo codes', tone: 'red', icon: 'bug' }], ...x })

interface Opts {
  s: [SceneEntity, SceneEntity, SceneEntity]
  /** share of requests failing on each server link (exaggerated so it is visible) */
  fail?: [number, number, number]
  weights?: [number, number, number]
  c?: E
  extra?: { entities?: Record<string, SceneEntity>; links?: Record<string, SceneLink>; flows?: SceneFlow[] }
}

const scene = (o: Opts): Scene => ({
  entities: { shoppers: shoppers(), lb: lb(), s1: o.s[0], s2: o.s[1], s3: o.s[2], ci: ci(o.c), ...o.extra?.entities },
  links: {
    ul: { from: 'shoppers', to: 'lb' },
    l1: { from: 'lb', to: 's1', fail: o.fail?.[0] ?? 0 },
    l2: { from: 'lb', to: 's2', fail: o.fail?.[1] ?? 0 },
    l3: { from: 'lb', to: 's3', fail: o.fail?.[2] ?? 0 },
    cl: { from: 'ci', to: 'lb', style: 'dashed', label: 'deploy' },
    ...o.extra?.links,
  },
  flows: [
    { route: ['ul'], rate: 2.4, back: true },
    o.weights
      ? { route: [['l1', 'l2', 'l3']], pick: 'weights', weights: o.weights, rate: 2.4, back: true }
      : { route: [['l1', 'l2', 'l3']], pick: 'rr', rate: 2.4, back: true },
    ...(o.extra?.flows ?? []),
  ],
})

const allBad: Opts = {
  s: [bad(1, { state: 'hot' }), bad(2, { state: 'hot' }), bad(3, { state: 'hot' })],
  fail: [0.15, 0.15, 0.15],
  c: { sub: 'v5.4 on every server' },
}

export const item: Incident = {
  id: 'bad-deploy',
  kind: 'incident',
  title: 'The bug only customers can find',
  blurb: 'Every test passes, yet v5.4 breaks one checkout in twenty-five. You do not know that yet. How do you ship it?',
  part: 'shipping',
  level: 'intermediate',
  minutes: 4,
  legend: [
    { kind: 'req', label: 'checkout request' },
    'res',
    { kind: 'msg', label: 'release' },
    { kind: 'ping', label: 'canary check' },
  ],
  gauges: [
    { key: 'hurt', label: 'Checkouts broken' },
    { key: 'detect', label: 'Time to notice' },
    { key: 'undo', label: 'Time to undo' },
    { key: 'cost', label: 'Extra cost' },
  ],
  brief: [
    'Version 5.4 of the Go `pricing` service is built and every test is green: unit, integration, and a full run on staging. It changes how promo codes are parsed.',
    'Here is what nobody knows yet: carts that still carry a promo code in the **old format**, from emails sent years ago, make v5.4 return a 500. That is about **4% of real checkouts**. No fixture and no staging script uses the old format. Normal checkout errors run at **0.1%**, and the on-call alert fires when errors stay above **1%** for 10 minutes.',
  ],
  ask: 'How do you roll out v5.4?',
  start: {
    scene: scene({
      s: [old(1), old(2), old(3)],
      c: { tags: [{ text: 'all tests green', tone: 'green', icon: 'check' }] },
      extra: { flows: [{ route: ['cl'], rate: 0.4, kind: 'msg' }] },
    }),
    values: { hurt: ['0 so far', 'none'], detect: ['not yet', 'none'], undo: ['not yet', 'none'], cost: ['none', 'none'] },
  },
  options: [
    {
      text: 'Deploy to all servers at once; the tests passed',
      verdict: 'bad',
      title: 'Every shopper is in the test now',
      why: [
        'Within a minute every server runs v5.4 and 4% of all checkouts fail. Errors cross the alert threshold, but the alert needs 10 minutes of it, and by then customers are already posting screenshots.',
        'Undoing means building or finding the old image and deploying it everywhere again: about 15 minutes. In all, roughly 4% of checkouts fail for 26 minutes.',
      ],
      scene: scene({ ...allBad, extra: { entities: { lb: lb({ tags: [{ text: '5xx 4.1%', tone: 'red', icon: 'alert' }] }) } } }),
      values: { hurt: ['~4% of all, for 26 min', 'bad'], detect: ['11 min (alert)', 'bad'], undo: ['15 min redeploy', 'bad'], cost: ['none', 'good'] },
      see: { story: 'cicd-deployments', step: 0 },
    },
    {
      text: 'Hold the release for a week of extra staging tests, then deploy it',
      verdict: 'bad',
      title: 'A week later, the same outage',
      why: [
        'Staging runs the same fixtures and synthetic scripts as before, so a week of it finds nothing new: nothing there sends an old-format promo code. The bug is a fact about real traffic, and staging does not have real traffic.',
        'v5.4 then goes out the same way and breaks the same 4% of checkouts, a week late, with a week of other changes queued behind it.',
      ],
      scene: scene({
        ...allBad,
        extra: {
          entities: { staging: { kind: 'zone', x: -14, y: 9, w: 6, h: 5, label: 'staging', sub: '7 days · 0 errors', tags: [{ text: 'synthetic traffic only', tone: 'gray', icon: 'bot' }] } },
        },
      }),
      values: { hurt: ['~4% of all, a week later', 'bad'], detect: ['11 min (alert)', 'bad'], undo: ['15 min redeploy', 'bad'], cost: ['a week of delay', 'warn'] },
      see: { story: 'cicd-deployments', step: 6 },
    },
    {
      text: 'Rolling deploy: replace one server at a time, moving on when its health check passes',
      verdict: 'bad',
      title: 'Healthy, and broken',
      why: [
        'The health check asks "is the process up?", and v5.4 is up. So each server passes and the rollout keeps going. Errors climb from 1.3% to 4% as servers switch, and the rollout finishes before the alert fires.',
        'A rolling deploy limits *capacity* risk, not *correctness* risk, unless it watches error rates between batches. Rolling back is another rolling deploy, server by server, about 12 minutes.',
      ],
      scene: scene({
        s: [bad(1, { state: 'hot', tags: [{ text: 'healthz 200 ✓', tone: 'green', icon: 'heart' }, { text: '500 on old codes', tone: 'red', icon: 'bug' }] }), bad(2, { state: 'hot' }), old(3, { state: 'slow', tags: [{ text: 'replacing next…', tone: 'amber', icon: 'refresh' }] })],
        fail: [0.15, 0.15, 0],
        c: { sub: 'rolling: 2 of 3 done' },
      }),
      values: { hurt: ['1% → 4%, for ~25 min', 'bad'], detect: ['9 min (alert)', 'bad'], undo: ['~12 min, one by one', 'warn'], cost: ['none', 'good'] },
      see: { story: 'cicd-deployments', step: 4 },
    },
    {
      text: 'Canary: send 5% of traffic to one v5.4 server, compare its error rate and p99 with v5.3, and roll back automatically if it is worse',
      verdict: 'best',
      title: 'That\'s the fix',
      why: [
        'The canary takes 5% of checkouts. Within six minutes it has seen enough requests to judge: 4.1% errors against 0.1% on v5.3. The pipeline rolls it back on its own in about 40 seconds and pages nobody at night. Damage: 5% of traffic × 4% failing, about **0.2% of checkouts** for six minutes.',
        'The comparison is the point. The canary is judged against the old version on the same live traffic at the same time, so a real regression stands out from normal noise. The team gets a failed release with the failing requests attached, and the old promo format becomes a test fixture.',
      ],
      scene: scene({
        s: [old(1, { load: 0.55 }), old(2, { load: 0.55 }), bad(3, { label: 'canary', state: 'hot', tags: [{ text: '5xx 4.1% vs 0.1%', tone: 'red', icon: 'bug' }, { text: 'auto-rollback', tone: 'blue', icon: 'undo' }] })],
        fail: [0, 0, 0.4],
        weights: [0.475, 0.475, 0.05],
        c: { sub: 'canary at 5%', tags: [{ text: 'rollback in 40 s', tone: 'blue', icon: 'undo' }] },
        extra: {
          entities: { watch: { kind: 'monitor', x: 10, y: 0, label: 'canary judge', sub: 'v5.4 vs v5.3 errors, p99', state: 'new' } },
          links: { w3: { from: 's3', to: 'watch', style: 'beat' }, w2: { from: 's2', to: 'watch', style: 'beat' } },
          flows: [{ route: ['w3'], rate: 0.8, kind: 'ping', bounce: true }, { route: ['w2'], rate: 0.5, kind: 'ping', bounce: true }],
        },
      }),
      values: { hurt: ['~0.2%, for 6 min', 'good'], detect: ['6 min, automatic', 'good'], undo: ['~40 s, automatic', 'good'], cost: ['1 server for an hour', 'good'] },
      see: { story: 'cicd-deployments', step: 6 },
      go: {
        code: `// judge runs every minute while the canary takes 5% of traffic.
func judge(canary, base Window) Decision {
	if canary.Requests < 1000 {
		return Wait // too few requests to tell noise from a bug
	}
	if canary.ErrorRate() > max(2*base.ErrorRate(), 0.005) {
		return Rollback
	}
	if canary.P99 > base.P99*12/10 {
		return Rollback // 20% slower is a regression too
	}
	if canary.Elapsed < 15*time.Minute {
		return Wait
	}
	return Promote
}`,
        caption: 'The rollback rule in code. It waits for enough requests, compares against the live baseline rather than a fixed number, and treats a latency regression as seriously as errors. Thresholds are illustrative.',
        lesson: 'l7-deployment-strategies',
      },
    },
    {
      text: 'Blue-green: start a full set of v5.4 servers, smoke-test them, then switch all traffic over',
      verdict: 'ok',
      title: 'Fast to undo, but everyone saw it',
      why: [
        'The smoke tests pass, because they use new-format codes. When the load balancer flips, 4% of all checkouts fail at once. The error alert fires after about four minutes and the switch back to blue takes seconds, since blue is still running.',
        'Blue-green buys a very fast, very clean rollback, and that is worth a lot. It does not limit how many users meet the bug, and it needs twice the servers during each release.',
      ],
      scene: scene({
        s: [
          server(1, 'v5.4 · green', { label: 'green 1', state: 'hot' }),
          server(2, 'v5.4 · green', { label: 'green 2', state: 'hot', tags: [{ text: '5xx 4.1% for everyone', tone: 'red', icon: 'bug' }] }),
          server(3, 'v5.4 · green', { label: 'green 3', state: 'hot' }),
        ],
        fail: [0.15, 0.15, 0.15],
        c: { sub: 'switched: green is live' },
        extra: {
          entities: {
            b1: old(1, { x: 13, label: 'blue 1', sub: 'v5.3 · idle', state: 'off', load: 0 }),
            b2: old(2, { x: 13, label: 'blue 2', sub: 'v5.3 · idle', state: 'off', load: 0, tags: [{ text: 'flip back in 10 s', tone: 'blue', icon: 'undo' }] }),
            b3: old(3, { x: 13, label: 'blue 3', sub: 'v5.3 · idle', state: 'off', load: 0 }),
          },
        },
      }),
      values: { hurt: ['~4% of all, for 5 min', 'warn'], detect: ['4 min (alert)', 'warn'], undo: ['~10 s, flip back', 'good'], cost: ['2× servers per release', 'warn'] },
      see: { story: 'cicd-deployments', step: 5 },
    },
  ],
  thinking: [
    'Can any test I control reproduce this traffic? If the honest answer is "not all of it", production is part of the test plan.',
    'How many users will meet a bug before something notices, and is that something a machine or a customer?',
    'What exactly decides "worse": a fixed threshold, or a comparison with the old version on the same traffic?',
    'How long does undo take, and does it need a human awake to start it?',
    'What does this rollout cost in servers and in time, and is the blast radius worth that?',
  ],
  takeaway: 'Tests catch the bugs you can imagine; real traffic finds the rest. Ship to a small slice first, compare it with the old version, and let the pipeline **roll back automatically** when error rate or latency gets worse.',
  lessons: ['b6-delivery-strategies', 'l7-deployment-strategies', 'l7-reliability-slos', 'b6-delivery-cicd'],
}
