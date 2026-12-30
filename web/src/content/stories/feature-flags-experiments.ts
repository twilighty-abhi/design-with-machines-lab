import type { Scene, SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const users = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: -13, y: 0, count: 8, label: 'shoppers', sub: '~2,000 req/s', ...extra,
})
const lb = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'lb', x: -7, y: 0, label: 'Load balancer', ...extra })
const api = (n: 1 | 2, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: n === 1 ? -2 : 0, y: n === 1 ? -7 : 5, label: `checkout-api ${n}`, sub: 'Go service', go: 'http.Server', load: 0.4, ...extra,
})
const db = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 12, y: 1, label: 'orders db', sub: 'PostgreSQL', load: 0.35, ...extra,
})
const flagsvc = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 9, y: -8, label: 'flag service', sub: 'rules · audit log', ...extra,
})
const topic = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'topic', x: 7, y: 8, label: 'exposure events', sub: 'flag · variant · user', ...extra,
})
const analysis = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'job', x: 15, y: 6, label: 'experiment analysis', sub: 'joins exposures + orders', ...extra,
})
const mon = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'monitor', x: -9, y: -7, label: 'Dashboards', sub: 'split by variant', ...extra,
})

const baseLinks = (): Record<string, SceneLink> => ({
  ul: { from: 'users', to: 'lb' },
  la: { from: 'lb', to: 'a' },
  lbb: { from: 'lb', to: 'b' },
  ad: { from: 'a', to: 'db' },
  bd: { from: 'b', to: 'db' },
})
const streamLinks = (): Record<string, SceneLink> => ({
  fa: { from: 'flags', to: 'a', style: 'dashed', label: 'stream' },
  fb: { from: 'flags', to: 'b', style: 'dashed' },
})
const exposureLinks = (): Record<string, SceneLink> => ({
  ae: { from: 'a', to: 'topic', style: 'dashed' },
  be: { from: 'b', to: 'topic', style: 'dashed' },
  tn: { from: 'topic', to: 'ana' },
})

/** Shopper traffic. `pattern` mixes in `mine` packets for users on the new path. */
const traffic = (rate = 2.4, pattern?: SceneFlow['pattern']): SceneFlow[] => [
  { route: ['ul', ['la', 'lbb']], pick: 'rr', rate, back: true, ...(pattern ? { pattern } : {}) },
  { route: [['ad', 'bd']], pick: 'rr', rate: 1, back: true },
]
const streamFlow = (rate = 0.4): SceneFlow => ({ route: [['fa', 'fb']], pick: 'rr', rate, kind: 'msg' })
const exposureFlow = (rate = 1): SceneFlow => ({ route: [['ae', 'be'], 'tn'], pick: 'rr', rate, kind: 'write' })

const inMemory = { text: 'rules v42 in memory', tone: 'green', icon: 'layers' } as const

/** The steady state from step 2 on: rules streamed to both servers, evaluated locally. */
const localScene = (ex: { a?: Partial<SceneEntity>; b?: Partial<SceneEntity>; flags?: Partial<SceneEntity> } = {}, pattern?: SceneFlow['pattern']): Scene => ({
  entities: {
    users: users(), lb: lb(),
    a: api(1, { tags: [inMemory], ...ex.a }),
    b: api(2, { tags: [inMemory], ...ex.b }),
    db: db(),
    flags: flagsvc(ex.flags),
  },
  links: { ...baseLinks(), ...streamLinks() },
  flows: [...traffic(2.4, pattern), streamFlow()],
})

export const story: Story = {
  id: 'feature-flags-experiments',
  part: 'shipping',
  title: 'Feature Flags & Experiments',
  summary: 'Deploy is not release: a flag service, local evaluation, sticky assignment, exposure logging and A/B test pitfalls.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'check', label: 'Flag check cost', unit: 'ms', good: 'low' },
    { id: 'newpath', label: 'Users on new path', unit: 'pct' },
    { id: 'conv', label: 'Checkout conversion', unit: 'pct', good: 'high' },
    { id: 'stale', label: 'Stale flags', unit: 'count', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'mine', label: 'request on the new path' },
    { kind: 'msg', label: 'flag rule update' },
    { kind: 'write', label: 'exposure event' },
    { kind: 'slow', label: 'slow call' },
    'fail',
  ],
  goals: [
    { text: 'Why deploying code and releasing a feature are separate steps', step: 0 },
    { text: 'Local evaluation with streamed rules, and why remote flag calls hurt', step: 2 },
    { text: 'Release, ops, experiment and permission flags', step: 3 },
    { text: 'Sticky, salted hashing so each user sees one world', step: 4 },
    { text: 'Ramping with guardrails and flipping a kill switch', step: 6 },
    { text: 'Exposure logging and designing an A/B test up front', step: 7 },
    { text: 'Peeking, sample ratio mismatch and too many metrics', step: 9 },
    { text: 'Paying down flag debt before it bites', step: 10 },
  ],
  steps: [
    {
      short: 'Dark launch',
      chapter: 'setup',
      title: 'Deploy is not release',
      body: [
        'Our Go service `checkout-api` is getting **one-click pay**. The code merged on Monday and went out with Tuesday\'s routine deploy, version 2.14. No shopper has seen it, because every call into the new code sits behind `if flags.Enabled("one-click-pay", ...)`, and that flag is off.',
        'This splits two things that used to happen at once. A **deploy** moves code onto servers; it is a technical event the CI pipeline does many times a day. A **release** decides who runs that code; it is a product decision, made later, in small steps, and undone in seconds without a build.',
      ],
      callout: { kind: 'insight', text: 'Shipping dark lets small changes merge to main every day (trunk-based development) without half-built features reaching users.' },
      changes: ['+ v2.14 deployed with one-click pay', '~ Flag one-click-pay: off', '~ All shoppers still on the old path'],
      metrics: { check: 0, newpath: 0, conv: 3.0, stale: 58 },
      scene: {
        entities: {
          users: users(), lb: lb(),
          a: api(1, { tags: [{ text: 'v2.14: code dark', tone: 'gray', icon: 'eye' }] }),
          b: api(2, { tags: [{ text: 'v2.14: code dark', tone: 'gray', icon: 'eye' }] }),
          db: db(),
          ci: { kind: 'ci', x: -6, y: -9, label: 'deploy pipeline', sub: 'many deploys a day', state: 'new', tags: [{ text: 'v2.14 rolled out', tone: 'green', icon: 'check' }] },
        },
        links: { ...baseLinks(), ca: { from: 'ci', to: 'a', style: 'dashed', label: 'deploy' }, cb: { from: 'ci', to: 'b', style: 'dashed' } },
        flows: traffic(),
      },
    },
    {
      short: 'Remote checks',
      chapter: 'problem',
      title: 'A flag check that crosses the network',
      body: [
        'The first version of the flag client asks the flag service over HTTP on every check. Checkout checks three flags per request, so a 2,000 req/s service sends 6,000 req/s to the flag service, and each check adds a network round trip: about 35 ms at p99 on a bad minute.',
        'Worse, the flag service is now **on the critical path**. When it slows down, checkout slows down. When it is down, checkout either fails or waits for a timeout on every request. A tool meant to make releases safer has become a new way to take the whole shop offline.',
      ],
      callout: { kind: 'warn', text: 'Any dependency you call per request multiplies into your own availability. Three calls to a 99.9% service cost you up to 0.3% of requests.' },
      changes: ['+ Per-request HTTP call to the flag service', '~ 3 flag calls per checkout', '~ Flag service gets 3× checkout traffic'],
      metrics: { check: 35, newpath: 0, conv: 3.0, stale: 58 },
      scene: {
        entities: {
          users: users(), lb: lb(),
          a: api(1, { load: 0.7, state: 'slow', tags: [{ text: 'waits on flags', tone: 'amber', icon: 'hourglass' }] }),
          b: api(2, { load: 0.7, state: 'slow', tags: [{ text: 'waits on flags', tone: 'amber', icon: 'hourglass' }] }),
          db: db(),
          flags: flagsvc({ load: 0.95, state: 'hot', tags: [{ text: '6,000 req/s', tone: 'red', icon: 'alert' }] }),
        },
        links: { ...baseLinks(), af: { from: 'a', to: 'flags', fail: 0.2 }, bf: { from: 'b', to: 'flags', fail: 0.2 } },
        flows: [...traffic(2), { route: [['af', 'bf']], pick: 'rr', rate: 3.6, back: true }],
      },
    },
    {
      short: 'Local eval',
      chapter: 'solution',
      title: 'Rules in memory, changes streamed',
      body: [
        'Flip the direction. Each server keeps the **whole rule set** in memory and evaluates flags locally: a map lookup and a hash, well under a microsecond. The flag service **pushes** changes over a long-lived stream (server-sent events, gRPC streaming or long polling all work) and sends a full snapshot with a version number whenever a client reconnects.',
        'Now a flag service outage means rules stop *changing*, not that checkout stops working. On startup, the client waits briefly for the first snapshot, then falls back to the last rules saved on disk or to the defaults written in code. Server-side SDKs from the common flag vendors and the open-source ones work this way.',
      ],
      callout: { kind: 'tip', text: 'Alert on rule staleness: if a server\'s rule version has not changed while others moved on, its stream is broken and it will ignore your next kill switch.' },
      changes: ['− Per-request flag calls', '+ Rule set held in memory per server', '+ Push stream with versioned snapshots', '~ Flag check 35 ms → about 1 µs'],
      metrics: { check: '~1 µs', newpath: 0, conv: 3.0, stale: 58 },
      scene: localScene({ flags: { tags: [{ text: 'pushes changes', tone: 'green', icon: 'zap' }] } }),
      go: {
        code: `type Flag struct {
	On      bool
	Percent int // 0..100 of users who get it
}

type Client struct{ rules atomic.Pointer[map[string]Flag] }

// Update is called by the stream goroutine when a new snapshot arrives.
func (c *Client) Update(r map[string]Flag) { c.rules.Store(&r) }

// Enabled runs in memory on every request: no network call.
func (c *Client) Enabled(key, userID string, def bool) bool {
	r := c.rules.Load()
	if r == nil {
		return def // no rules yet: use the safe default from code
	}
	f, ok := (*r)[key]
	if !ok {
		return def
	}
	return f.On && bucket(key, userID) < f.Percent*100
}`,
        caption: 'The stream goroutine swaps in a whole new map with one atomic store; request goroutines load it without a lock and never see a half-updated rule set. The `def` argument is the value used when nothing else is known, so choose it to be the safe path.',
        lesson: 'l4-atomics',
      },
    },
    {
      short: 'Flag types',
      chapter: 'technique',
      title: 'Four kinds of flag, four lifetimes',
      body: [
        '**Release** flags hide unfinished or unproven code and should die within weeks of reaching 100%. **Ops** flags, including **kill switches**, turn off an expensive or risky path under load; they live long and must flip in seconds. **Experiment** flags split users into variants to measure an effect; they end when the decision is made. **Permission** flags gate features by plan, tenant or role; they live as long as the product does.',
        'Name the type when you create the flag, because it decides the rules. Release and experiment flags get an owner and an expiry date. Kill switches get a runbook and a regular test. Long-lived permission flags often outgrow the flag tool and belong in a real entitlements or authorization service, with the same review a permission change deserves.',
      ],
      callout: { kind: 'warn', text: 'Flag rules in browser or mobile SDKs are shipped to the client. Never put secrets, unreleased product names or sensitive targeting in client-side flags; evaluate those on the server.' },
      changes: ['+ Type, owner and expiry on every flag', '~ Kill switches get a runbook', '~ Permission flags reviewed like access changes'],
      metrics: { check: '~1 µs', newpath: 0, conv: 3.0, stale: 58 },
      scene: localScene({
        a: { tags: [{ text: 'release: one-click-pay', tone: 'blue', icon: 'flag' }, { text: 'ops: fraud-v2', tone: 'red', icon: 'ban' }] },
        b: { tags: [{ text: 'experiment: pay-button', tone: 'violet', icon: 'split' }, { text: 'permission: invoices', tone: 'gray', icon: 'lock' }] },
      }),
    },
    {
      short: 'Sticky hash',
      chapter: 'technique',
      title: 'Same user, same answer, everywhere',
      body: [
        'We start one-click pay at 5%. If each server rolled a die per request, a shopper would see the new button on one page load and lose it on the next. Instead, hash the **flag key plus the user id** into one of 10,000 buckets and turn the flag on for buckets below 500. Every server computes the same bucket with nothing stored and no coordination.',
        'Raising the rollout to 25% moves the threshold to 2,500, so everyone already in stays in. Putting the flag key into the hash is the **salt**: it gives each flag a different ordering of users, so the same unlucky 5% are not the first to get every new feature. For experiments, hash on the unit you analyse: a user id for signed-in users, an account id for team features, a stable device id for logged-out traffic.',
      ],
      callout: { kind: 'insight', text: 'Deterministic assignment is what makes local evaluation possible: every server, and the analysis job later, can recompute any user\'s variant from the rule and the id.' },
      changes: ['+ Bucket = hash(flag key, user id) mod 10,000', '~ one-click-pay on for buckets < 500 (5%)', '~ User 81723 lands in bucket 347 on both servers'],
      metrics: { check: '~1 µs', newpath: 5, conv: 3.0, stale: 58 },
      predict: {
        question: 'Suppose each server decided with `rand.IntN(100) < 5` on every request. What does one shopper see across ten page loads, and what does that do to the checkout data?',
        hint: 'Count how many of those ten loads show the new button, and which variant gets credit for the order.',
      },
      scene: {
        entities: {
          users: users({ y: 3 }), lb: lb(),
          me: { kind: 'user', x: -13, y: -5, label: 'user 81723', sub: 'bucket 347', tags: [{ text: 'always on', tone: 'green', icon: 'check' }] },
          a: api(1, { tags: [{ text: 'bucket 347 → on', tone: 'green', icon: 'hash' }] }),
          b: api(2, { tags: [{ text: 'bucket 347 → on', tone: 'green', icon: 'hash' }] }),
          db: db(),
          flags: flagsvc({ tags: [{ text: 'one-click-pay 5%', tone: 'blue', icon: 'flag' }] }),
        },
        links: { ...baseLinks(), ...streamLinks(), ml: { from: 'me', to: 'lb' } },
        flows: [
          ...traffic(2),
          { route: ['ml', ['la', 'lbb']], pick: 'rr', rate: 0.6, kind: 'mine', back: true },
          streamFlow(),
        ],
      },
      go: {
        code: `// bucket maps a user to 0..9999 for one flag. Same inputs give the
// same bucket on every server, with nothing stored anywhere.
func bucket(flagKey, userID string) int {
	h := fnv.New32a()
	h.Write([]byte(flagKey)) // salt: each flag orders users differently
	h.Write([]byte{0})       // separator: "ab"+"c" differs from "a"+"bc"
	h.Write([]byte(userID))
	return int(h.Sum32() % 10000)
}

func variant(expKey, userID string, treatmentPct int) string {
	if bucket(expKey, userID) < treatmentPct*100 {
		return "treatment"
	}
	return "control"
}`,
        caption: '`hash/fnv` is in the standard library and enough to show the idea. Vendor SDKs use their own well-mixed hashes (MurmurHash3 is common); whichever you use, check the split is even on real ids, and never change the hash mid-rollout, or users jump between variants.',
        lesson: 'b4-repl-consistent-hashing',
      },
    },
    {
      short: 'Guardrails',
      chapter: 'technique',
      title: 'Ramp in steps, watch by variant',
      body: [
        'A release is a ramp: staff accounts first, then 1%, 5%, 25%, 50%, 100%, holding each step long enough to see real traffic (hours for a busy service, days for a quiet one). The dashboards that matter are **split by variant**: error rate, p99 latency and payment success for the new path next to the old one. A global graph hides a broken 5% inside a healthy 95%.',
        'Write the **guardrails** down before you start: for example, stop if the new path\'s error rate is more than 0.5 points above the old one, or its p99 is 20% higher. Many teams let the rollout tool pause or reverse the ramp automatically when a guardrail trips, the same way a canary deploy does.',
      ],
      callout: { kind: 'tip', text: 'Flag ramps and canary deploys answer different questions. A canary asks "is this build healthy?"; a flag ramp asks "is this feature healthy for these users?". Use both.' },
      changes: ['~ Ramp 5% → 25%', '+ Dashboards split by variant', '+ Written guardrails with auto-pause'],
      metrics: { check: '~1 µs', newpath: 25, conv: 3.0, stale: 58 },
      scene: {
        ...localScene({ flags: { tags: [{ text: 'one-click-pay 25%', tone: 'blue', icon: 'trend' }] } }, ['mine', 'req', 'req', 'req']),
        entities: {
          ...localScene({ flags: { tags: [{ text: 'one-click-pay 25%', tone: 'blue', icon: 'trend' }] } }).entities,
          mon: mon({ tags: [{ text: 'new: err 0.3% · p99 180 ms', tone: 'green' }, { text: 'old: err 0.3% · p99 170 ms' }, { text: 'auto-pause armed', icon: 'shield' }] }),
        },
      },
    },
    {
      short: 'Kill switch',
      chapter: 'case',
      title: 'Off in seconds, no deploy',
      body: [
        'At 50%, Friday evening, the new path starts calling `fraud-check v2`, which slows down under the extra load. The guardrail trips: p99 on the new path doubles. The on-call engineer turns `one-click-pay` off in the flag console. The change streams to every server, and within seconds half the shoppers are back on the old path. No build, no rollback, no waiting for a deploy pipeline.',
        'Treat that click as a production change. The flag service records **who changed what, when and why** in an audit log, only on-call and the owning team can change production flags, and risky flips can require a second person. A kill switch that has never been flipped is a hope, not a control: flip it in a game day.',
      ],
      callout: { kind: 'warn', text: 'If the flag service itself is down, nobody can flip anything. Keep a break-glass path that does not depend on it, such as an environment override read at startup, and document it in the runbook.' },
      changes: ['~ fraud-check v2 slows under load', '~ Guardrail trips: new-path p99 doubles', '~ one-click-pay → off by on-call', '+ Audit log entry: who, when, why'],
      metrics: { check: '~1 µs', newpath: 0, conv: 3.0, stale: 58 },
      predict: {
        question: 'Servers hold rules in memory. The flag service goes down at the exact moment you need the kill switch. What still works, and what does not?',
        hint: 'Separate evaluating rules from changing them.',
      },
      scene: {
        entities: {
          users: users(), lb: lb(),
          a: api(1, { load: 0.6, tags: [{ text: 'rules v43: off', tone: 'green', icon: 'refresh' }] }),
          b: api(2, { load: 0.6, tags: [{ text: 'rules v43: off', tone: 'green', icon: 'refresh' }] }),
          db: db(),
          flags: flagsvc({ tags: [{ text: 'audit: on-call, 19:42', icon: 'file' }] }),
          fraud: { kind: 'service', x: 13, y: -4, label: 'fraud-check v2', sub: 'new path only', state: 'slow', tags: [{ text: 'p99 2.1 s', tone: 'amber', icon: 'hourglass' }] },
          oncall: { kind: 'user', x: -2, y: -16, label: 'on-call engineer', sub: 'flag console', tags: [{ text: 'flip: off', tone: 'red', icon: 'ban' }] },
        },
        links: {
          ...baseLinks(), ...streamLinks(),
          of: { from: 'oncall', to: 'flags', label: 'flip' },
          afr: { from: 'a', to: 'fraud', style: 'dashed' },
          bfr: { from: 'b', to: 'fraud', style: 'dashed' },
        },
        flows: [
          ...traffic(2.4),
          { route: ['of', ['fa', 'fb']], pick: 'rr', rate: 1.2, kind: 'msg', speed: 1.6 },
          { route: [['afr', 'bfr']], pick: 'rr', rate: 0.6, kind: 'slow', speed: 0.4 },
        ],
      },
    },
    {
      short: 'Exposures',
      chapter: 'technique',
      title: 'Log exposure, not assignment',
      body: [
        'Now product wants an A/B test: a bigger "Pay now" button (`pay-button` experiment) against the current one, 50/50. To measure it, the analysis job must know who actually **saw** each variant. Log an **exposure event** at the moment the code branches on the flag: flag key, variant, user id, rule version, time.',
        'Do not log at assignment time for everyone. Every user has a bucket, but only the ones who reach the payment page can be affected; counting the rest adds noise and shrinks the measured effect. Exposures go into a buffered channel and are shipped in batches, so the experiment never slows checkout. The analysis job joins exposures to orders and deduplicates by user.',
      ],
      callout: { kind: 'warn', text: 'Dropped exposures are not harmless: if one variant\'s path is busier and drops more events, the two groups stop being comparable. Count drops and alert on them.' },
      changes: ['+ pay-button experiment, 50/50', '+ Exposure event where the code branches', '+ Buffered, batched pipeline to analysis'],
      metrics: { check: '~1 µs', newpath: 50, conv: 3.0, stale: 58 },
      scene: {
        entities: {
          users: users(), lb: lb(),
          a: api(1, { tags: [{ text: 'pay-button 50/50', tone: 'violet', icon: 'split' }] }),
          b: api(2, { tags: [{ text: 'pay-button 50/50', tone: 'violet', icon: 'split' }] }),
          db: db(),
          flags: flagsvc(),
          topic: topic({ state: 'new' }),
          ana: analysis({ state: 'new' }),
        },
        links: { ...baseLinks(), ...streamLinks(), ...exposureLinks() },
        flows: [...traffic(2.4, ['mine', 'req']), streamFlow(), exposureFlow(1.2)],
      },
      go: {
        code: `type Exposure struct {
	Flag, Variant, UserID string
	At                    time.Time
}

type ExposureLog struct {
	ch      chan Exposure // drained in batches by one goroutine
	dropped atomic.Int64  // export as a metric and alert on it
}

// Record is called where the code actually branches on the variant.
// It never blocks checkout: a full buffer drops and counts the event.
func (l *ExposureLog) Record(flag, variant, userID string) {
	e := Exposure{flag, variant, userID, time.Now()}
	select {
	case l.ch <- e:
	default:
		l.dropped.Add(1)
	}
}`,
        caption: 'A `select` with a `default` case makes the send non-blocking. A separate goroutine reads `ch`, groups events into batches by count or time, and writes them to the event pipeline; on shutdown it drains the channel before the process exits.',
        lesson: 'l4-select-basics',
      },
    },
    {
      short: 'Design test',
      chapter: 'technique',
      title: 'Decide the test before you run it',
      body: [
        'Write the plan before the first user is exposed. **Hypothesis**: the bigger button raises checkout conversion. **Primary metric**: conversion per exposed user, one number. **Guardrails**: p99 latency, payment errors, refund rate, which must not get worse. **Minimum effect worth detecting**: a 5% relative lift, from 3.0% to 3.15%.',
        'That last choice sets the **sample size**. With the usual 80% power and 5% significance, detecting a 0.15-point change on a 3% base needs roughly 200,000 exposed users per variant (illustrative; use a power calculator with your own numbers). At our traffic that is about two weeks, so we commit to **two full weeks**: whole weeks, because weekday and weekend shoppers behave differently.',
      ],
      callout: { kind: 'insight', text: 'Randomise and analyse on the same unit. Assigning by user but counting conversion per page view treats one keen shopper\'s twenty views as twenty independent results.' },
      changes: ['+ Written hypothesis and one primary metric', '+ Guardrail metrics', '+ Sample size: ~200k users per variant', '~ Fixed length: two full weeks'],
      metrics: { check: '~1 µs', newpath: 50, conv: 3.1, stale: 58 },
      scene: {
        entities: {
          users: users(), lb: lb(),
          a: api(1, { tags: [{ text: 'pay-button 50/50', tone: 'violet', icon: 'split' }] }),
          b: api(2, { tags: [{ text: 'pay-button 50/50', tone: 'violet', icon: 'split' }] }),
          db: db(),
          flags: flagsvc(),
          topic: topic({ count: 6 }),
          ana: analysis({ tags: [{ text: 'primary: conversion', tone: 'blue', icon: 'gauge' }, { text: 'n: 200k per arm', icon: 'users' }, { text: 'ends: day 14', icon: 'clock' }] }),
        },
        links: { ...baseLinks(), ...streamLinks(), ...exposureLinks() },
        flows: [...traffic(2.4, ['mine', 'req']), streamFlow(), exposureFlow(1.2)],
      },
    },
    {
      short: 'Pitfalls',
      chapter: 'insight',
      title: 'Three ways to fool yourself',
      body: [
        '**Peeking.** On day 3 the dashboard shows the new button winning with p < 0.05 and someone wants to ship. Checking every day and stopping at the first significant result raises the false positive rate far above 5%, because noise crosses the line by chance along the way. Stick to the fixed length, or use a sequential method built for continuous monitoring.',
        '**Sample ratio mismatch (SRM).** The split is configured 50/50, but after 400,000 users the exposures read 202,400 and 197,600. That gap is about 7.6 standard deviations: not chance, a bug. Some users are missing from one arm (a cache that skips the server, a crash before the event, a bot filter that treats the variants differently). Check SRM **first**; if it fails, no metric from the test can be trusted.',
        '**Too many metrics.** Look at 20 independent metrics at a 5% threshold and you expect about one false "win" by luck alone. Decide the one primary metric up front, treat the rest as guardrails or as ideas for the next test, and correct for multiple comparisons when you must read many.',
      ],
      callout: { kind: 'tip', text: 'Two more traps: novelty (users click anything new for a week, then stop) and interference (two experiments on the same page change each other\'s results). Full-length runs and mutually exclusive layers help.' },
      changes: ['~ Day-3 "win" ignored: fixed horizon kept', '~ SRM check fails: 202,400 vs 197,600', '~ Bug fixed, test restarted', '~ One primary metric, rest are guardrails'],
      metrics: { check: '~1 µs', newpath: 50, conv: 3.2, stale: 58 },
      predict: {
        question: 'A 50/50 experiment has 400,000 exposed users: 202,400 in control and 197,600 in treatment. Is that ordinary random variation, or a sign of a bug?',
        hint: 'For a fair coin flipped 400,000 times, the standard deviation of the heads count is about 316.',
      },
      scene: {
        entities: {
          users: users(), lb: lb(),
          a: api(1, { tags: [{ text: 'control 202,400', tone: 'amber', icon: 'users' }] }),
          b: api(2, { tags: [{ text: 'treatment 197,600', tone: 'amber', icon: 'users' }] }),
          db: db(),
          flags: flagsvc(),
          topic: topic({ count: 6 }),
          ana: analysis({ state: 'hot', tags: [{ text: 'SRM check: fail', tone: 'red', icon: 'alert' }, { text: 'peeked on day 3', tone: 'amber', icon: 'eye' }, { text: '20 metrics read', tone: 'amber', icon: 'list' }] }),
        },
        links: { ...baseLinks(), ...streamLinks(), ...exposureLinks(), be: { from: 'b', to: 'topic', style: 'dashed', fail: 0.15 } },
        flows: [...traffic(2.4, ['mine', 'req']), streamFlow(), exposureFlow(1.2)],
      },
    },
    {
      short: 'Flag debt',
      chapter: 'case',
      title: 'Every flag is a branch you must delete',
      body: [
        'A year later the flag service holds 180 flags. 58 have been at 100% or 0% for more than 90 days. Each one is an `if` with a dead side that nobody tests, and flags nest: three flags around one function make eight paths, most of them never run. A new engineer reuses an old flag name for a new feature and silently turns on long-dead code in one region. A well-known 2012 trading loss at Knight Capital involved exactly this pattern: a repurposed flag woke old code on a server that had missed a deploy.',
        'Make removal part of the work. Every release and experiment flag gets an **owner and an expiry** at creation. A weekly job lists flags that have not changed in 30 days and opens a ticket for the owner; CI can warn on references to flags that no longer exist. Remove the code first, deploy, then delete the flag, and **never reuse a flag key**.',
      ],
      callout: { kind: 'insight', text: 'Count flag removals as part of finishing a feature. A feature is done when its release flag is gone, not when it reaches 100%.' },
      changes: ['~ 180 flags, 58 stale for 90+ days', '+ Owner and expiry required at creation', '+ Weekly stale-flag report and tickets', '~ Remove code, then flag; never reuse keys'],
      metrics: { check: '~1 µs', newpath: 100, conv: 3.15, stale: 58 },
      predict: {
        question: 'Three independent boolean flags guard parts of the same checkout function. How many code paths can that function take, and how many does your test suite cover?',
        hint: 'Each flag doubles the count.',
      },
      scene: localScene({
        a: { tags: [{ text: '14 dead branches', tone: 'amber', icon: 'bug' }] },
        b: { tags: [{ text: '14 dead branches', tone: 'amber', icon: 'bug' }] },
        flags: { load: 0.6, tags: [{ text: '180 flags', icon: 'flag' }, { text: '58 stale > 90 days', tone: 'red', icon: 'alert' }, { text: 'no owner: 21', tone: 'amber', icon: 'user' }] },
      }),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Deploy code dark and release it with a flag. Evaluate flags **locally** from a streamed, versioned rule set with safe defaults, so the flag service is never on the request path. Give every flag a type, owner and expiry. Assign users with a **salted, deterministic hash** so each sees one world and ramps only add users. Ramp with guardrails split by variant, and keep a tested kill switch with a break-glass path.',
        'For experiments, log **exposures** where the code branches, fix the metric, sample size and length before starting, check **sample ratio mismatch** before reading results, and do not peek or fish across many metrics. Then delete the flag. To see how flags fit next to builds, canaries and rollbacks, read **CI/CD & Deployments**.',
      ],
      metrics: { check: '~1 µs', newpath: 100, conv: 3.15, stale: 6 },
      scene: {
        entities: {
          users: users(), lb: lb(),
          a: api(1, { tags: [inMemory] }),
          b: api(2, { tags: [inMemory] }),
          db: db(),
          flags: flagsvc({ tags: [{ text: 'owner + expiry on all', tone: 'green', icon: 'check' }, { text: '6 stale', tone: 'green' }] }),
          topic: topic(),
          ana: analysis({ tags: [{ text: 'SRM check: pass', tone: 'green', icon: 'check' }] }),
        },
        links: { ...baseLinks(), ...streamLinks(), ...exposureLinks() },
        flows: [...traffic(2.4, ['mine', 'req']), streamFlow(), exposureFlow(0.8)],
      },
    },
  ],
  lessons: ['b6-delivery-strategies', 'l7-deployment-strategies', 'l4-atomics', 'l4-select-basics', 'b7-rel-observability-slos', 'l7-metrics-types'],
  goTakeaway:
    'In Go, a flag client is a small struct holding an `atomic.Pointer` to an immutable rule set: one goroutine reads the stream and swaps in new snapshots, and request handlers call `Enabled(key, userID, default)` with no locks and no network. Pass the default explicitly at every call site so the safe behaviour is visible in code review. Assign variants with a hash of flag key and user id (`hash/fnv` shows the idea), record exposures with a non-blocking `select` send into a buffered channel drained by a batching goroutine, and export rule version, stream health and dropped-event counts as metrics. Wrap flag checks behind a small interface so tests can force each variant, and delete the branch, the call and the flag together when the rollout ends.',
  modelNote: 'A conceptual model: traffic, latencies, sample sizes, flag counts and conversion rates are illustrative, not benchmarks. The sample size is an order-of-magnitude example for the stated baseline, lift, power and significance; compute your own with a power calculator. Flag service behaviour is described in general terms rather than for any one product. Packet rates are slowed down so you can follow them.',
  thinking: {
    model: 'A flag is a runtime `if` with an owner and an expiry. Deploys move code; flags decide who runs it. Make the check as cheap and reliable as a local branch, make assignment deterministic so each user sees one world, and treat every experiment as a measurement that can lie unless you designed it before looking.',
    questions: [
      'What kind of flag is this (release, ops, experiment, permission), and how long should it live?',
      'What happens on this code path if the flag service is unreachable at startup, or mid-incident?',
      'Is assignment sticky on the right unit (user, account, device) and salted per flag or experiment?',
      'Which guardrail metrics, split by variant, would make me stop the ramp?',
      'For an experiment: what is the one primary metric, the sample size and the end date, decided before launch?',
      'Does the exposure split match the configured split, and who will delete this flag?',
    ],
    approach: [
      'At creation, record the flag type, owner, expiry and the safe default that runs when nothing else is known.',
      'Evaluate locally from streamed rules; alert on stale rule versions and test the break-glass path.',
      'Ramp in steps with dashboards split by variant and written guardrails, ready to flip off in seconds.',
      'For experiments, pre-register hypothesis, primary metric, guardrails and sample size; log exposures where the code branches.',
      'Check sample ratio mismatch first, read the primary metric only at the planned end, then remove the code and the flag.',
    ],
    rulesOfThumb: [
      'A release flag that is still around after a quarter is debt; most should be gone within weeks of reaching 100%.',
      'The default value is the behaviour during an outage of the flag system: choose the safe, old path unless that is itself the danger.',
      'If the sample ratio check fails, stop reading results and find the bug; a rerun is cheaper than a wrong decision.',
      'Expect about one false win per twenty metrics at a 5% threshold, so commit to one primary metric before looking.',
      'Keep secrets and sensitive targeting rules out of client-side flags; anything shipped to a browser can be read.',
    ],
    misconceptions: [
      { myth: 'Checking a flag is free, so it can call the flag service each time.', reality: 'A remote check adds latency and puts the flag service on the critical path. Local evaluation from streamed rules is what makes flags cheap and safe.' },
      { myth: 'We can stop the test as soon as it reaches significance.', reality: 'Repeated peeking inflates false positives far beyond the nominal 5%. Use a fixed horizon or a sequential method designed for it.' },
      { myth: 'Flags are just config, so flipping one is not a real change.', reality: 'A flip changes production behaviour for real users. It needs permissions, an audit trail and sometimes a second reviewer, like a deploy.' },
    ],
    models: ['reversible-decisions', 'what-if-it-fails', 'blast-radius'],
  },
}
