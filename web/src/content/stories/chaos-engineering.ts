import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type Over = Record<string, Partial<SceneEntity>>
// Laid out in screen space: sx grows to the right of the screen, sy grows down it.
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })

const base: Record<string, SceneEntity> = {
  zoneA: { kind: 'zone', ...at(0, -11), w: 6, h: 5, label: 'Zone A' },
  zoneB: { kind: 'zone', ...at(0, 13), w: 6, h: 5, label: 'Zone B' },
  users: { kind: 'users', ...at(-24, -8), count: 8, label: 'Shoppers' },
  lb: { kind: 'lb', ...at(-12, 2), label: 'Load balancer' },
  a: { kind: 'server', ...at(0, -11), label: 'checkout A', sub: 'Go service', go: 'http.Server', load: 0.4 },
  b: { kind: 'server', ...at(0, 13), label: 'checkout B', sub: 'Go service', go: 'http.Server', load: 0.4 },
  pay: { kind: 'service', ...at(13, 2), label: 'payments', sub: 'another team', load: 0.35 },
  mon: { kind: 'monitor', ...at(-25, 10), label: 'SLO dashboard', sub: 'checkout success, p99' },
  ctl: { kind: 'job', ...at(-25, 27), label: 'Chaos controller', sub: 'flags, time box, abort' },
  runbook: { kind: 'note', ...at(-11, 28), label: 'Runbooks', sub: 'updated after each run' },
}

const allLinks: Record<string, SceneLink> = {
  ul: { from: 'users', to: 'lb' },
  la: { from: 'lb', to: 'a' },
  lbb: { from: 'lb', to: 'b' },
  ap: { from: 'a', to: 'pay' },
  bp: { from: 'b', to: 'pay' },
  ml: { from: 'mon', to: 'lb', style: 'beat' },
  cp: { from: 'ctl', to: 'pay', style: 'dashed', via: [[5.5, 2]] },
  cb: { from: 'ctl', to: 'b', style: 'dashed' },
  cm: { from: 'ctl', to: 'mon', style: 'dashed' },
}

const core = ['users', 'lb', 'a', 'b', 'pay']
const coreLinks = ['ul', 'la', 'lbb', 'ap', 'bp']

const ents = (ids: string[], over: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...over[id] }]))
const links = (ids: string[], over: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...over[id] }]))

const traffic = (rate = 3) => [
  { route: ['ul', ['la', 'lbb']], pick: 'rr' as const, rate, back: true },
  { route: ['ap'], rate: rate / 3, back: true },
  { route: ['bp'], rate: rate / 3, back: true },
]
const watch = { route: ['ml'], kind: 'ping' as const, bounce: true, rate: 0.5 }

const experiment = (over: Over = {}, extraLinks: Record<string, Partial<SceneLink>> = {}): Scene => ({
  entities: ents([...core, 'mon', 'ctl'], over),
  links: links([...coreLinks, 'ml', 'cp', 'cm'], extraLinks),
  flows: [...traffic(), watch, { route: ['cm'], kind: 'ping', bounce: true, rate: 0.4 }],
})

export const story: Story = {
  id: 'chaos-engineering',
  part: 'engineering',
  title: 'Chaos Engineering & Game Days',
  summary: 'Break things on purpose, in small controlled steps, to find weaknesses before an outage does.',
  minutes: 10,
  level: 'advanced',
  metrics: [
    { id: 'success', label: 'Checkout success', unit: 'pct', good: 'high' },
    { id: 'p99', label: 'Checkout p99', unit: 'ms', good: 'low' },
    { id: 'exposed', label: 'Traffic in experiment', unit: 'pct', good: 'low' },
    { id: 'findings', label: 'Weaknesses found', unit: 'none' },
  ],
  legend: ['req', 'res', { kind: 'slow', label: 'injected latency' }, { kind: 'fail', label: 'injected error' }, { kind: 'ping', label: 'steady-state check' }],
  goals: [
    { text: 'Why untested resilience features are only hopes', step: 0 },
    { text: 'Writing a steady-state hypothesis', step: 1 },
    { text: 'Limiting blast radius and aborting automatically', step: 2 },
    { text: 'Injecting latency and errors with a flag-guarded middleware', step: 3 },
    { text: 'Moving from staging to production with guardrails', step: 6 },
    { text: 'Running a game day and feeding the learning loop', step: 7 },
  ],
  steps: [
    {
      short: 'Untested',
      chapter: 'setup',
      title: 'The design says it is resilient. Has anyone checked?',
      body: [
        'Our Go `checkout` runs in two zones behind a load balancer and calls the `payments` service. The design doc promises timeouts, retries, failover between zones and alerts that page the right person.',
        'None of it has ever been exercised for real. Code paths that only run during failures are the least tested code we own, and we usually discover they are broken during the outage they were meant to handle.',
      ],
      callout: { kind: 'insight', text: 'Chaos engineering is running careful experiments that inject real failures, to learn how the system actually behaves before an outage teaches you the hard way. It is not breaking things at random.' },
      metrics: { success: 99.9, p99: 320, exposed: 0, findings: 0 },
      scene: {
        entities: ents([...core, 'zoneA', 'zoneB'], { pay: { tags: [{ text: 'timeouts?', tone: 'amber', icon: 'clock' }] }, lb: { tags: [{ text: 'failover?', tone: 'amber', icon: 'refresh' }] } }),
        links: links(coreLinks),
        flows: traffic(),
      },
    },
    {
      short: 'Steady state',
      chapter: 'technique',
      title: 'Start with a hypothesis you can measure',
      body: [
        'Pick a **steady state** that customers feel, not a machine metric: checkout success at least 99.5% and p99 under 400 ms. CPU can spike while customers notice nothing; success rate cannot drop without them noticing.',
        'Then write a **hypothesis**: "If 5% of payments calls take 2 extra seconds, checkout success stays at or above 99.5% and p99 stays under 1 s, because the client times out at 800 ms." An experiment either confirms it or teaches you something. Both are wins.',
      ],
      callout: { kind: 'warn', text: 'If you cannot see the steady state on a dashboard in real time, you are not ready for chaos experiments. Fix observability first.' },
      changes: ['+ SLO dashboard with live steady state', '+ Written hypothesis'],
      metrics: { success: 99.9, p99: 320, exposed: 0, findings: 0 },
      scene: {
        entities: ents([...core, 'mon'], { mon: { state: 'new', tags: [{ text: 'success ≥ 99.5%', tone: 'green', icon: 'check' }, { text: 'p99 < 400 ms', icon: 'gauge' }] } }),
        links: links([...coreLinks, 'ml']),
        flows: [...traffic(), watch],
      },
    },
    {
      short: 'Blast radius',
      chapter: 'technique',
      title: 'Small blast radius, automatic abort',
      body: [
        'Begin where mistakes are cheap: staging first, a small share of traffic, a short time box. Announce the experiment, make sure on-call knows, and agree the **abort conditions** before starting: stop at once if success drops below 99% for even one check, or if anyone calls it.',
        'Abort must be automatic and fast. A controller watches the steady state and flips the fault flag off the moment it is violated, without waiting for a human to notice.',
      ],
      callout: { kind: 'tip', text: 'Every experiment needs a big red button that works even when the thing you broke is the thing the button depends on. Test the abort first.' },
      changes: ['+ Chaos controller with abort rule', '+ Time box: 15 minutes', '~ Scope: staging, 1% of traffic'],
      metrics: { success: 99.9, p99: 320, exposed: 1, findings: 0 },
      predict: {
        question: 'Why decide the abort conditions before the experiment starts, rather than watching and deciding during it?',
      },
      scene: experiment({
        ctl: { state: 'new', tags: [{ text: 'abort if < 99%', tone: 'amber', icon: 'ban' }, { text: '15 min box', icon: 'timer' }] },
        pay: { tags: [{ text: 'staging, 1%', icon: 'filter' }] },
      }),
      go: {
        code: `// guard switches the experiment off as soon as the steady state breaks.
func guard(ctx context.Context, enabled *atomic.Bool, successRate func() float64) {
	t := time.NewTicker(5 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			enabled.Store(false) // time box over
			return
		case <-t.C:
			if r := successRate(); r < 0.99 {
				enabled.Store(false)
				slog.Warn("chaos experiment aborted", "success_rate", r)
				return
			}
		}
	}
}`,
        caption: 'The time box is a context deadline and the abort rule is a ticker loop. Either way, the flag goes off without a human in the loop.',
        lesson: 'l4-select-timeouts',
      },
    },
    {
      short: 'Inject',
      chapter: 'technique',
      title: 'What to break, and where',
      body: [
        'Useful faults mirror real outages: **latency** on a dependency, **errors** from it, a lost **instance**, a whole dependency **unreachable**, a full disk, exhausted CPU or memory, DNS failures, clock skew, a network partition between zones.',
        'Inject at the level that matches the question. Inside the process, a flag-guarded middleware is precise and easy to switch off. In a service mesh or proxy, fault-injection rules need no code changes. At the infrastructure level, kill instances or degrade the network to test what the application cannot see.',
      ],
      callout: { kind: 'tip', text: 'Prefer turning faults on with a flag or rule you can flip instantly over deploying special builds; the abort path must be faster than the damage.' },
      changes: ['+ Fault middleware in payments (staging)', '~ Flag off by default', '~ Percent, latency and error rate configurable'],
      metrics: { success: 99.9, p99: 320, exposed: 1, findings: 0 },
      scene: experiment({
        pay: { tags: [{ text: 'faults: flag off', icon: 'flag' }] },
        ctl: { tags: [{ text: 'latency · errors · kill', icon: 'zap' }] },
      }),
      go: {
        code: `type Faults struct {
	Enabled  atomic.Bool
	Percent  float64       // share of requests affected, 0..1 (set before enabling)
	Latency  time.Duration // delay added to affected requests
	ErrorPct float64       // share of affected requests that then fail
}

func (f *Faults) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if f.Enabled.Load() && rand.Float64() < f.Percent {
			select {
			case <-time.After(f.Latency):
			case <-r.Context().Done():
				return
			}
			if rand.Float64() < f.ErrorPct {
				http.Error(w, "injected fault", http.StatusServiceUnavailable)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}`,
        caption: 'A fault-injection middleware: off unless the atomic flag is set, it delays a percentage of requests (respecting cancellation) and fails some of them. `rand` is `math/rand/v2`.',
        lesson: 'l3-middleware-pattern',
      },
    },
    {
      short: 'Latency run',
      chapter: 'case',
      title: 'Case: two slow seconds take down everything',
      body: [
        'We turn on 2 s of latency for 5% of payments calls in staging. The hypothesis says checkout barely notices. Instead, success falls to 96% within a minute, for *all* requests, not just the delayed 5%.',
        'The payments client has no timeout. Slow calls hold their connections and goroutines, the shared connection pool runs dry, and fast requests queue behind slow ones. The guard aborts after 40 seconds. Finding #1, and it cost nothing because it happened in staging.',
      ],
      callout: { kind: 'insight', text: 'A slow dependency is often worse than a dead one: dead fails fast, slow holds resources until everything waits.' },
      changes: ['~ Fault on: +2 s for 5% of payments calls', '~ Success 99.9% → 96%', '~ Guard aborts after 40 s', '+ Finding: no client timeout'],
      metrics: { success: 96, p99: 2600, exposed: 5, findings: 1 },
      predict: {
        question: 'Payments now takes 2 extra seconds on 5% of calls, and checkout\'s client has no timeout. What happens to the other 95% of checkouts?',
        hint: 'What do the slow calls hold while they wait?',
      },
      scene: {
        entities: ents([...core, 'mon', 'ctl'], {
          pay: { state: 'slow', tags: [{ text: '+2 s on 5%', tone: 'amber', icon: 'clock' }] },
          a: { state: 'hot', load: 0.96, tags: [{ text: 'pool exhausted', tone: 'red', icon: 'alert' }] },
          b: { state: 'hot', load: 0.95, tags: [{ text: 'pool exhausted', tone: 'red', icon: 'alert' }] },
          mon: { tags: [{ text: 'success 96%', tone: 'red', icon: 'alert' }] },
          ctl: { tags: [{ text: 'aborted at 40 s', tone: 'red', icon: 'ban' }] },
        }),
        links: links([...coreLinks, 'ml', 'cp', 'cm'], { la: { fail: 0.1 }, lbb: { fail: 0.1 } }),
        flows: [
          { route: ['ul', ['la', 'lbb']], pick: 'rr', rate: 3, back: true },
          { route: ['ap'], kind: 'slow', rate: 1, speed: 0.4 },
          { route: ['bp'], kind: 'slow', rate: 1, speed: 0.4 },
          watch,
          { route: ['cm'], kind: 'ping', bounce: true, rate: 0.4 },
        ],
      },
    },
    {
      short: 'Fix, rerun',
      chapter: 'solution',
      title: 'Fix the weakness, then run it again',
      body: [
        'The fix: an 800 ms deadline on every payments call, a **bulkhead** that caps payments calls in flight so they cannot eat every goroutine and connection, and a clear "payment is slow, try again" error instead of a hanging page. A circuit breaker comes next sprint.',
        'Then the most important part: rerun the same experiment. Success holds at 99.6% and p99 at 850 ms. The hypothesis is now true, and we have proof rather than a design doc.',
      ],
      callout: { kind: 'tip', text: 'An experiment is not finished when you find a weakness. It is finished when the rerun passes.' },
      changes: ['+ 800 ms deadline on payments calls', '+ Bulkhead: 50 calls in flight', '~ Rerun: success 99.6%, p99 850 ms'],
      metrics: { success: 99.6, p99: 850, exposed: 5, findings: 1 },
      scene: {
        entities: ents([...core, 'mon', 'ctl'], {
          pay: { state: 'slow', tags: [{ text: '+2 s on 5%', tone: 'amber', icon: 'clock' }] },
          a: { tags: [{ text: 'timeout 800 ms', tone: 'green', icon: 'timer' }, { text: 'bulkhead 50', icon: 'layers' }] },
          b: { tags: [{ text: 'timeout 800 ms', tone: 'green', icon: 'timer' }, { text: 'bulkhead 50', icon: 'layers' }] },
          mon: { tags: [{ text: 'success 99.6%', tone: 'green', icon: 'check' }] },
        }),
        links: links([...coreLinks, 'ml', 'cp', 'cm']),
        flows: [
          { route: ['ul', ['la', 'lbb']], pick: 'rr', rate: 3, back: true },
          { route: ['ap'], rate: 1, pattern: ['req', 'req', 'req', 'fail'], back: true },
          { route: ['bp'], rate: 1, pattern: ['req', 'req', 'req', 'fail'], back: true },
          watch,
        ],
      },
      go: {
        code: `var paySlots = make(chan struct{}, 50) // bulkhead: at most 50 calls in flight

func (c *Checkout) charge(ctx context.Context, o Order) error {
	select {
	case paySlots <- struct{}{}:
		defer func() { <-paySlots }()
	default:
		return ErrPaymentsBusy // fail fast instead of piling up
	}
	ctx, cancel := context.WithTimeout(ctx, 800*time.Millisecond)
	defer cancel()
	if err := c.payments.Charge(ctx, o); err != nil {
		return fmt.Errorf("charge order %s: %w", o.ID, err)
	}
	return nil
}`,
        caption: 'A buffered channel as a semaphore caps concurrent payments calls, and a context deadline bounds each one. Slow payments can now only hurt the payments path.',
        lesson: 'b7-res-bulkheads-degradation',
      },
    },
    {
      short: 'Production',
      chapter: 'technique',
      title: 'Into production, with guardrails',
      body: [
        'Staging has different traffic, data, sizes and configuration, so some weaknesses only exist in production. Once an experiment passes in staging, repeat it in production: one canary instance first, then 1%, 5%, one zone. Run in working hours with the owning team present, the abort guard on, and a budget for customer impact that fits inside the month\'s error budget.',
        'Do not run experiments on something you already know is fragile; fix the known problem first. Skip days with launches, peak sales or an ongoing incident.',
      ],
      callout: { kind: 'warn', text: 'Production chaos without automated abort and a clear owner is just an outage you scheduled.' },
      changes: ['~ Scope: production canary, then 1% → 5%', '+ Working hours, owners present', '+ Impact budget from the error budget'],
      metrics: { success: 99.8, p99: 410, exposed: 2, findings: 1 },
      scene: {
        entities: ents([...core, 'mon', 'ctl', 'zoneA', 'zoneB'], {
          a: { tags: [{ text: 'canary: in experiment', tone: 'violet', icon: 'flag' }] },
          ctl: { tags: [{ text: 'prod: 2%', icon: 'filter' }, { text: 'abort armed', tone: 'green', icon: 'shield' }] },
        }),
        links: links([...coreLinks, 'ml', 'cp', 'cm']),
        flows: [...traffic(), watch, { route: ['cm'], kind: 'ping', bounce: true, rate: 0.4 }],
      },
    },
    {
      short: 'Game day',
      chapter: 'case',
      title: 'Case: a game day that loses zone B',
      body: [
        'A **game day** is a planned exercise for the whole team: a facilitator runs the scenario, operators respond as if it were real, observers and a scribe record what happens. Today\'s scenario: zone B disappears at 14:00. The controller cuts it off.',
        'The load balancer moves all traffic to zone A within 30 seconds and success barely dips. But the page went to a channel nobody watches since the reorg, the runbook links to a deleted dashboard, and zone A ran at 85% CPU because autoscaling took 6 minutes. Three findings about people and process that no unit test would ever catch.',
      ],
      callout: { kind: 'insight', text: 'Game days test the socio-technical system: alerts, runbooks, access and decisions, not just failover code.' },
      changes: ['− Zone B cut off', '~ Traffic fails over to zone A in 30 s', '+ Findings: alert route, runbook, slow autoscaling'],
      metrics: { success: 99.4, p99: 520, exposed: 50, findings: 4 },
      predict: {
        question: 'Traffic failed over in 30 seconds and customers barely noticed. Was the game day a success, and what else should you check?',
        hint: 'Who was supposed to find out, and how?',
      },
      scene: {
        entities: ents([...core, 'mon', 'ctl', 'zoneA', 'zoneB'], {
          b: { state: 'down', load: 0, tags: [{ text: 'zone lost', tone: 'red', icon: 'alert' }] },
          zoneB: { state: 'down' },
          a: { load: 0.85, state: 'hot', tags: [{ text: 'all traffic', tone: 'amber', icon: 'trend' }] },
          mon: { tags: [{ text: 'paged old channel', tone: 'amber', icon: 'mail' }] },
          ctl: { tags: [{ text: 'game day 14:00', icon: 'users' }] },
        }),
        links: links([...coreLinks, 'ml', 'cb', 'cm'], { lbb: { style: 'cut' }, bp: { style: 'off' } }),
        flows: [
          { route: ['ul', 'la'], rate: 3, back: true },
          { route: ['ap'], rate: 1.6, back: true },
          { route: ['cb'], kind: 'fail', rate: 0.5 },
          watch,
        ],
      },
    },
    {
      short: 'Learning loop',
      chapter: 'technique',
      title: 'Close the loop',
      body: [
        'Each experiment ends with a short, blameless write-up: hypothesis, what happened, what surprised us. Every finding becomes a ticket with an owner and a date: alert routes fixed, runbook rewritten and rehearsed, autoscaling tuned. Finding a weakness counts as a success, never as someone\'s fault.',
        'Experiments that passed become regression tests. The latency experiment now runs nightly in staging and the zone failover weekly in production, so a later change that removes the timeout is caught by the next run, not by the next outage.',
      ],
      callout: { kind: 'tip', text: 'Track findings opened versus closed. A chaos programme that finds problems nobody fixes is just a list of known outages.' },
      changes: ['+ Blameless write-up per experiment', '+ Every finding: owner and date', '+ Passing experiments run on a schedule'],
      metrics: { success: 99.9, p99: 330, exposed: 0, findings: '4 (all fixed)' },
      scene: {
        entities: ents([...core, 'mon', 'ctl', 'runbook'], {
          runbook: { state: 'new', tags: [{ text: 'rehearsed', tone: 'green', icon: 'check' }] },
          ctl: { tags: [{ text: 'nightly: latency', icon: 'refresh' }, { text: 'weekly: zone loss', icon: 'refresh' }] },
        }),
        links: links([...coreLinks, 'ml', 'cp', 'cm']),
        flows: [...traffic(), watch, { route: ['cm'], kind: 'ping', bounce: true, rate: 0.4 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Chaos engineering turns resilience claims into evidence. Define a customer-facing steady state, write a hypothesis, keep the blast radius small with automatic abort and a time box, inject realistic faults with a switch you can flip instantly, fix what you find and rerun. Move from staging to production with guardrails, use game days to test people and runbooks too, and turn passing experiments into scheduled regression checks.',
        'What the team does when a real failure arrives is the subject of **Incidents & On-call**.',
      ],
      metrics: { success: 99.9, p99: 320, exposed: 0, findings: '4 (all fixed)' },
      scene: {
        entities: ents([...core, 'mon', 'ctl', 'zoneA', 'zoneB'], {
          a: { tags: [{ text: 'timeout + bulkhead', tone: 'green', icon: 'shield' }] },
          b: { tags: [{ text: 'timeout + bulkhead', tone: 'green', icon: 'shield' }] },
        }),
        links: links([...coreLinks, 'ml', 'cm']),
        flows: [...traffic(), watch],
      },
    },
  ],
  lessons: ['b7-chaos-engineering', 'b7-chaos-game-days', 'b7-res-bulkheads-degradation', 'b7-rel-resilience-patterns', 'l7-reliability-slos', 'l7-incident-response'],
  goTakeaway:
    'In Go, the hooks for chaos experiments are small and boring on purpose: an `http.Handler` middleware (or a wrapping `http.RoundTripper` on the client side) that adds latency or errors when an `atomic.Bool` flag is set, a goroutine with a `time.Ticker` and a context deadline that turns the flag off when the steady state breaks, and the defences the experiments test: `context.WithTimeout` on every outbound call, buffered-channel semaphores as bulkheads, and errors wrapped with `%w` so callers can choose a fallback.',
  modelNote: 'A conceptual model: success rates, latencies, percentages and times are illustrative. Real experiments run for minutes to hours and use dedicated tooling for scheduling, targeting and abort.',
  thinking: {
    model: 'Every resilience feature is a hypothesis until a real failure has exercised it. Chaos engineering tests those hypotheses on purpose, in small, reversible, measured steps, so the surprise happens on your schedule.',
    questions: [
      'What steady state do customers feel, and can we see it live?',
      'Which failure are we most afraid of, and what do we believe happens when it occurs?',
      'How small can the first experiment be and still teach us something?',
      'What stops the experiment automatically, and have we tested that stop?',
      'Who needs to know, and what will we do with each possible result?',
    ],
    approach: [
      'Define the steady state as a customer-facing metric with a threshold.',
      'Write a hypothesis naming the fault, the expected behaviour and the reason.',
      'Choose the smallest scope, set a time box and automatic abort conditions, and tell on-call.',
      'Inject the fault, watch the steady state, and stop on any violation.',
      'Fix findings, rerun until the hypothesis holds, then widen scope or schedule the experiment as a regression check.',
    ],
    rulesOfThumb: [
      'Staging first, production second, and never without an automatic abort.',
      'Slow is often worse than down: test latency, not only crashes.',
      'Do not experiment on what you already know is broken; fix that first.',
      'A game day that only tests the code has missed half the system: alerts, runbooks and people.',
    ],
    misconceptions: [
      { myth: 'Chaos engineering means randomly breaking production.', reality: 'It is controlled experimentation: a hypothesis, a small blast radius, monitoring and an abort plan.' },
      { myth: 'If failover worked, the exercise passed.', reality: 'Detection, paging, runbooks and recovery time matter as much as the automatic failover.' },
    ],
    models: ['what-if-it-fails', 'blast-radius', 'predict-then-check'],
  },
}
