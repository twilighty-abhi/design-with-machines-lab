import type { Scene, SceneEntity, SceneFlow, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type Part = 'users' | 'gw' | 'a' | 'b' | 'db' | 'tax' | 'q'
type Extra = Partial<Record<Part, Partial<SceneEntity>>>

const api = (y: number, n: number, load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: -1, y, label: `receipts-api ${n}`, sub: 'Go service', load, ...extra,
})

/** The service and its dependencies: the same seven boxes in every step. */
const core = (load = 0.35, ex: Extra = {}): Record<string, SceneEntity> => ({
  users: { kind: 'users', x: -21.5, y: 5.5, count: 6, label: 'customers', sub: 'web + mobile', ...ex.users },
  gw: { kind: 'gateway', x: -11.5, y: 5.5, label: 'API gateway', sub: 'TLS, auth, limits', ...ex.gw },
  a: api(-4, 1, load, ex.a),
  b: api(4, 2, load, { x: 0, ...ex.b }),
  db: { kind: 'db', x: 10, y: -11, label: 'receipts db', sub: 'PostgreSQL', load: 0.3, ...ex.db },
  tax: { kind: 'service', x: 12, y: -2, label: 'tax-rates', sub: 'another team', ...ex.tax },
  q: { kind: 'queue', x: 5, y: 12, label: 'email jobs', sub: 'sent async', count: 2, capacity: 6, ...ex.q },
})
const mon = (tags: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'monitor', x: -10, y: -7, label: 'Dashboards', sub: 'SLO · golden signals', tags, ...extra,
})
const oncall = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'user', x: -12, y: -17, label: 'on-call', sub: 'receipts team', ...extra,
})

const coreLinks = (extra: Partial<Record<string, Partial<SceneLink>>> = {}): Record<string, SceneLink> => ({
  ug: { from: 'users', to: 'gw', ...extra.ug },
  ga: { from: 'gw', to: 'a', ...extra.ga },
  gb: { from: 'gw', to: 'b', ...extra.gb },
  ad: { from: 'a', to: 'db', ...extra.ad },
  bd: { from: 'b', to: 'db', via: [[4, 4], [4, -11]], ...extra.bd },
  at: { from: 'a', to: 'tax', via: [[3, -4], [3, -2]], ...extra.at },
  bt: { from: 'b', to: 'tax', via: [[3, 4], [3, -2]], ...extra.bt },
  bq: { from: 'b', to: 'q', style: 'dashed', ...extra.bq },
})
const monLinks = (page = false): Record<string, SceneLink> => ({
  am: { from: 'a', to: 'mon', style: 'dashed' },
  ...(page ? { mo: { from: 'mon', to: 'oncall', label: 'page' } } : {}),
})

const traffic = (rate = 2.4, extra: Partial<SceneFlow> = {}): SceneFlow[] => [
  { route: ['ug', ['ga', 'gb']], pick: 'rr', rate, back: true, ...extra },
  { route: [['ad', 'bd']], pick: 'rr', rate: rate * 0.6, back: true },
]
const taxCalls = (rate = 0.8, extra: Partial<SceneFlow> = {}): SceneFlow[] => [
  { route: [['at', 'bt']], pick: 'rr', rate, back: true, ...extra },
]
const emails: SceneFlow = { route: ['bq'], rate: 0.5, kind: 'msg' }
const metricsFlow: SceneFlow = { route: ['am'], rate: 0.6, kind: 'ping' }

const operable = (tags: SceneTag[], ex: Extra = {}): Scene => ({
  entities: { ...core(0.35, ex), mon: mon(tags), oncall: oncall() },
  links: { ...coreLinks(), ...monLinks(true) },
  flows: [...traffic(), ...taxCalls(), emails, metricsFlow],
})

export const story: Story = {
  id: 'production-readiness',
  part: 'engineering',
  title: 'Production Readiness Reviews',
  summary: 'From it works to it can be operated: the launch checklist for monitoring, capacity, failure, security, rollback and ownership.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'ready', label: 'Checklist covered', unit: 'none', good: 'high' },
    { id: 'p99', label: 'p99 latency', unit: 'ms', good: 'low' },
    { id: 'errors', label: 'Errors', unit: 'pct', good: 'low' },
    { id: 'ttm', label: 'Time to mitigate', unit: 'none', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'msg', label: 'queued email job' },
    { kind: 'ping', label: 'metrics / alert' },
    { kind: 'heavy', label: 'batch export query' },
    { kind: 'slow', label: 'slow dependency call' },
    'fail',
  ],
  goals: [
    { text: 'Why "it works" and "it can be operated" are different claims', step: 1 },
    { text: 'Running a readiness review as a conversation scaled by risk', step: 2 },
    { text: 'SLOs, dashboards and symptom-based alerts with runbooks', step: 4 },
    { text: 'Hard versus soft dependencies, and what degrades when one fails', step: 6 },
    { text: 'Rollback plans that survive schema changes', step: 9 },
    { text: 'Treating the checklist as a living document fed by incidents', step: 11 },
  ],
  steps: [
    {
      short: 'It works',
      chapter: 'setup',
      title: 'Green tests, launch on Monday',
      body: [
        'Our team built `receipts-api`, a Go service that stores a receipt for every order and lets customers fetch it. It reads and writes PostgreSQL, asks another team\'s `tax-rates` service for the tax line, and queues an email job for each new receipt.',
        'Tests pass, the staging demo went well, and checkout will call it from Monday. The question for this story: when it misbehaves at 03:00 on a Saturday, can someone who did not write it notice, understand and fix it?',
      ],
      callout: { kind: 'insight', text: 'A production readiness review (PRR) asks whether a service can be *operated*, not whether it works. Those are different claims, and only the first one is tested by unit tests.' },
      metrics: { ready: '0 / 10', p99: 180, errors: 0.2, ttm: '?' },
      scene: {
        entities: core(0.3),
        links: coreLinks(),
        flows: [...traffic(2), ...taxCalls(0.7), emails],
      },
    },
    {
      short: 'Unanswered',
      chapter: 'problem',
      title: 'Questions nobody can answer',
      body: [
        'Ask the team a few plain questions. What does *normal* look like: how many requests, how fast? Who gets woken up if errors climb, and how would they know? What happens to receipts if `tax-rates` is down for an hour? How do we roll back, and does that still work after Tuesday\'s migration? What does this cost per month?',
        'Each answer is "we would figure it out". That is fine for a prototype. For a service in the checkout path it means the first real incident becomes the first time anyone thinks about any of this, while customers wait.',
      ],
      callout: { kind: 'warn', text: 'No dashboard, no alert, no owner: the service fails silently until a customer complains, and the person paged has never seen the code.' },
      changes: ['~ Same system, new questions', '+ Missing: dashboards (ghost)', '+ Missing: an on-call owner (ghost)'],
      metrics: { ready: '0 / 10', p99: 180, errors: 0.2, ttm: '?' },
      scene: {
        entities: {
          ...core(0.3, { tax: { tags: [{ text: 'down: then what?', tone: 'amber', icon: 'alert' }] } }),
          mon: mon([{ text: 'what is normal?', tone: 'gray' }], { state: 'ghost' }),
          oncall: oncall({ state: 'ghost', label: 'who is paged?', sub: 'nobody yet' }),
        },
        links: coreLinks(),
        flows: [...traffic(2), ...taxCalls(0.7), emails],
      },
    },
    {
      short: 'The review',
      chapter: 'technique',
      title: 'A conversation, scaled by risk',
      body: [
        'A readiness review walks a checklist with the team that will run the service and someone experienced who did not build it (an SRE, a senior engineer from another team). The goal is shared understanding and a short list of fixes with owners, not a pass/fail stamp handed down by a gatekeeper.',
        'Scale it to the risk. An internal admin tool might need an owner, a dashboard and a rollback note. A service in the money path, holding personal data, gets all ten items: **SLOs, dashboards, alerts with runbooks, capacity, failure modes, dependencies, security, rollback, on-call ownership, cost**. Most items are cheap once someone asks the question.',
      ],
      callout: { kind: 'tip', text: 'Write the answers down in the service\'s repo or design doc, next to the code. A review that only happens in a meeting is forgotten by the next incident.' },
      changes: ['+ Review: builders plus one outside reviewer', '+ Ten-item checklist for a high-risk service', '~ Output: fixes with owners and dates'],
      metrics: { ready: '0 / 10', p99: 180, errors: 0.2, ttm: '?' },
      scene: {
        entities: {
          ...core(0.3),
          mon: mon([{ text: 'checklist: 0 / 10', icon: 'list' }], { kind: 'note', label: 'PRR checklist', sub: 'tier: money path' }),
          oncall: oncall({ label: 'reviewer', sub: 'SRE, not a builder', tags: [{ text: 'asks, not blocks', tone: 'blue', icon: 'search' }] }),
        },
        links: coreLinks(),
        flows: [...traffic(2), ...taxCalls(0.7), emails],
      },
    },
    {
      short: 'SLOs',
      chapter: 'technique',
      title: 'Define good, then show it on one page',
      body: [
        'Start from what the customer feels. Pick **SLIs** measured at the gateway: the share of receipt requests that succeed, and the share answered within 300 ms. Set an **SLO** with checkout: 99.9% of requests succeed and are fast enough over 28 days. That leaves an **error budget** of 0.1%, about 40 minutes of full outage per 28 days, to spend on deploys, experiments and bad luck.',
        'Then build one dashboard a stranger can read at 03:00: the SLO and budget left at the top, then the four golden signals (traffic, errors, latency percentiles, saturation such as the connection pool and goroutine count), then each dependency\'s latency and errors, with deploy markers on every graph.',
      ],
      callout: { kind: 'insight', text: 'An SLO is a decision, not a measurement: it says how unreliable you are allowed to be. Pick a target your users need and your dependencies can support, not 100%.' },
      changes: ['+ SLIs: success and latency at the gateway', '+ SLO 99.9% over 28 days', '+ One dashboard with deploy markers'],
      metrics: { ready: '2 / 10', p99: 180, errors: 0.2, ttm: '?' },
      scene: {
        entities: {
          ...core(0.35),
          mon: mon([{ text: 'SLO 99.9% / 28 d', tone: 'green', icon: 'gauge' }, { text: 'budget left 92%', icon: 'activity' }], { state: 'new' }),
        },
        links: { ...coreLinks(), ...monLinks() },
        flows: [...traffic(), ...taxCalls(), emails, metricsFlow],
      },
    },
    {
      short: 'Alerts',
      chapter: 'technique',
      title: 'Page on symptoms, link a runbook',
      body: [
        'Page a human only when users are hurt or soon will be. Alert on **error-budget burn rate**, not on causes: "at this rate the 28-day budget is gone in two days" pages; "CPU is 90%" goes to a dashboard. A common pattern pairs a long window with a short one (say one hour and five minutes) so the alert fires fast on a real outage and clears fast once it is fixed. Slow burns open a ticket instead of waking someone.',
        'Every page links a **runbook**: what this alert means, the graphs to check first, the safe first moves (roll back the last deploy, turn off the new feature flag, scale out), and who to escalate to. If an alert has no clear action, it should not page.',
      ],
      callout: { kind: 'tip', text: 'Test the pipeline end to end before launch: trigger the alert in staging and confirm the page reaches a phone, with a working runbook link.' },
      changes: ['+ Burn-rate alerts, two windows', '+ Runbook linked from every page', '+ On-call receives pages', '− CPU and memory pages (dashboards only)'],
      metrics: { ready: '3 / 10', p99: 180, errors: 0.2, ttm: '~15 min target' },
      predict: {
        question: 'Should the on-call engineer be paged when a server\'s CPU reaches 90%?',
        hint: 'Ask whether any customer is hurt, and what the engineer is supposed to do when the phone rings.',
      },
      scene: {
        entities: {
          ...core(0.35),
          mon: mon([{ text: 'burn rate 1h + 5m', icon: 'alert' }, { text: 'runbook linked', tone: 'green', icon: 'file' }]),
          oncall: oncall({ state: 'new' }),
        },
        links: { ...coreLinks(), ...monLinks(true) },
        flows: [...traffic(), ...taxCalls(), emails, metricsFlow, { route: ['mo'], rate: 0.4, kind: 'ping' }],
      },
    },
    {
      short: 'Capacity',
      chapter: 'technique',
      title: 'Measured headroom, not hope',
      body: [
        'Checkout forecasts a peak of about 800 receipts per second at launch and three times that during the yearly sale (illustrative). A ramped load test finds the knee near 2,000 req/s, set by the database connection pool. So launch peak uses about 40%, but the sale does not fit: the review adds "raise the pool and retest before the sale" as a dated fix.',
        'Capacity also means *other people\'s* limits. The email provider allows a fixed number of messages per second on our plan, and `tax-rates` was sized for its current callers. Both teams need our forecast, and our queue must absorb bursts instead of passing them straight through.',
      ],
      callout: { kind: 'warn', text: 'Ask every dependency for its limits and tell it your forecast. Your launch can become their incident.' },
      changes: ['+ Load test: knee ~2,000 req/s', '~ Launch peak at ~40% of the knee', '+ Fix: pool and retest before the sale', '+ Forecast shared with dependencies'],
      metrics: { ready: '4 / 10', p99: 240, errors: 0.2, ttm: '~15 min target' },
      scene: {
        entities: {
          ...core(0.55, {
            db: { load: 0.55, tags: [{ text: 'pool sets the knee', tone: 'amber', icon: 'database' }] },
            tax: { tags: [{ text: 'told our forecast', icon: 'check' }] },
            q: { count: 5, tags: [{ text: 'absorbs bursts', icon: 'layers' }] },
          }),
          mon: mon([{ text: 'knee ~2,000/s', tone: 'green', icon: 'gauge' }, { text: 'peak ~40%', icon: 'trend' }]),
          oncall: oncall(),
        },
        links: { ...coreLinks(), ...monLinks(true) },
        flows: [...traffic(3.6), ...taxCalls(1.2), { ...emails, rate: 1 }, metricsFlow],
      },
    },
    {
      short: 'Failure modes',
      chapter: 'technique',
      title: 'Walk every box: what if it breaks?',
      body: [
        'For each dependency ask: what if it is down, slow, or returns nonsense? Then decide what the service does. The **database is hard**: without it there are no receipts, so fail fast with a clear 503 rather than hang. `tax-rates` is **soft**: keep the last good rate per region and serve it, marked on the dashboard. The **email queue is async**: if the provider is down, jobs wait and retry; nobody\'s checkout blocks on an email.',
        'Health endpoints must match those decisions. **Liveness** asks only "is this process stuck?". **Readiness** asks "should this instance get traffic?" and looks at local state. If readiness checked `tax-rates`, one outage of a soft dependency would pull every instance out of the load balancer at the same moment.',
      ],
      callout: { kind: 'insight', text: 'A dependency you can degrade without is one less way to go down. The review decides which kind each dependency is, on purpose, before an outage decides it for you.' },
      changes: ['~ db: hard, fail fast with 503', '~ tax-rates: soft, cached last good rate', '~ email: async, retry later', '+ /healthz and /readyz on local state'],
      metrics: { ready: '5 / 10', p99: 190, errors: 0.2, ttm: '~15 min target' },
      predict: {
        question: 'The readiness check calls tax-rates. Tax-rates goes down for ten minutes. What happens to receipts-api?',
        hint: 'Every instance runs the same readiness check at the same time.',
      },
      scene: {
        entities: {
          ...core(0.35, {
            a: { tags: [{ text: 'cached tax rate', tone: 'amber', icon: 'layers' }] },
            b: { tags: [{ text: 'ready: local only', tone: 'green', icon: 'check' }] },
            tax: { state: 'down', tags: [{ text: 'soft dependency', tone: 'amber' }] },
            db: { tags: [{ text: 'hard dependency', tone: 'red', icon: 'lock' }] },
          }),
          mon: mon([{ text: 'degraded: cached rates', tone: 'amber', icon: 'eye' }]),
          oncall: oncall(),
        },
        links: { ...coreLinks({ at: { fail: 1 }, bt: { fail: 1 } }), ...monLinks(true) },
        flows: [...traffic(), ...taxCalls(0.6, { kind: 'fail', back: false }), emails, metricsFlow],
      },
      go: {
        code: `var ready, draining atomic.Bool // ready: config loaded, tax cache warm

// Liveness: can this process answer at all? Never checks
// dependencies, or a database blip restarts every pod.
mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusOK)
})

// Readiness: should this instance get traffic? Local state only:
// a shared dependency here pulls every instance out at once.
mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
	if !ready.Load() || draining.Load() {
		http.Error(w, "not ready", http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusOK)
})`,
        caption: '`draining` flips to true when shutdown starts, so the balancer stops sending new requests before the server closes. Dependency health belongs on the dashboard and in each handler\'s error path, not in these probes.',
        lesson: 'l7-k8s-probes-shutdown',
      },
    },
    {
      short: 'Dependencies',
      chapter: 'technique',
      title: 'Every call has a deadline and a fallback',
      body: [
        'List every outbound call with its owner, its criticality and its limits. Then check the client code. Go\'s default `http.Client` has **no timeout**: a hung `tax-rates` would hold goroutines and connections until the service runs out of both. Give every call a deadline that fits inside our own latency target.',
        'Retries need the same care: retry only idempotent calls, with backoff and jitter, and cap them (a retry budget) so a struggling dependency is not hit three times harder. Each fallback is counted, so the dashboard shows when we are serving degraded answers instead of hiding it.',
      ],
      callout: { kind: 'warn', text: 'A timeout longer than your own deadline is no timeout at all: the caller has already given up while you are still waiting.' },
      changes: ['+ Dependency list: owner, criticality, limits', '+ Client timeout 300 ms on tax-rates', '+ Capped retries with jitter', '+ Fallbacks counted on the dashboard'],
      metrics: { ready: '6 / 10', p99: 185, errors: 0.2, ttm: '~15 min target' },
      scene: {
        entities: {
          ...core(0.35, {
            tax: { state: 'slow', tags: [{ text: 'timeout 300 ms', icon: 'timer' }] },
            db: { tags: [{ text: 'ctx deadline', icon: 'clock' }] },
          }),
          mon: mon([{ text: 'fallbacks 0.4%', tone: 'amber', icon: 'activity' }]),
          oncall: oncall(),
        },
        links: { ...coreLinks(), ...monLinks(true) },
        flows: [...traffic(), ...taxCalls(0.8, { kind: 'slow', speed: 0.5 }), emails, metricsFlow],
      },
      go: {
        code: `var (
	taxClient = &http.Client{Timeout: 300 * time.Millisecond} // whole call, body included
	lastGood  sync.Map                                        // region -> float64
	fallbacks atomic.Int64                                    // exported as a metric
)

func taxRate(ctx context.Context, region string) (float64, error) {
	ctx, cancel := context.WithTimeout(ctx, 250*time.Millisecond)
	defer cancel()
	rate, err := fetchRate(ctx, taxClient, region)
	if err == nil {
		lastGood.Store(region, rate)
		return rate, nil
	}
	if v, ok := lastGood.Load(region); ok {
		fallbacks.Add(1)
		slog.WarnContext(ctx, "tax-rates failed, using last good rate", "region", region, "err", err)
		return v.(float64), nil
	}
	return 0, fmt.Errorf("tax rate for %s: %w", region, err)
}`,
        caption: 'Two limits: the client timeout guards every use of the client, and the context deadline ties this call to the request it serves. The fallback is a decision made in the review, visible as a metric, not a silent `return 0`.',
        lesson: 'l3-http-client-production',
      },
    },
    {
      short: 'Security',
      chapter: 'technique',
      title: 'Who can read whose receipt?',
      body: [
        'Receipts hold names, addresses and what people bought, so the review includes a short **threat model**: who would attack this, through which door, for what? The biggest finding: `GET /receipts/{id}` checked that the caller was logged in, but not that the receipt was **theirs**. Any customer could walk the ids and read others\' receipts. The fix checks ownership in the query itself.',
        'The rest is a checklist: TLS everywhere, the database password from the secrets manager (not an env file in the repo), no personal data or tokens in logs, dependencies scanned in CI, least-privilege database roles, and a data retention period agreed with legal.',
      ],
      callout: { kind: 'tip', text: 'Broken object-level authorization (one user reading another\'s object by changing an id) tops the OWASP API Security Top 10. Test it explicitly: log in as user A, request user B\'s receipt, expect 404.' },
      changes: ['+ Threat model for a personal-data service', '~ Ownership checked on every receipt read', '+ Secrets from the vault, not env files', '+ Logs scrubbed of personal data'],
      metrics: { ready: '7 / 10', p99: 185, errors: 0.2, ttm: '~15 min target' },
      scene: {
        entities: {
          ...core(0.35, {
            gw: { tags: [{ text: 'authn: who are you', icon: 'user' }] },
            a: { tags: [{ text: 'authz: is it yours', tone: 'green', icon: 'shield' }] },
            users: { tags: [{ text: 'id walking: 404', tone: 'red', icon: 'ban' }] },
          }),
          mon: mon([{ text: 'no PII in logs', icon: 'eye' }]),
          oncall: { kind: 'vault', x: -12, y: -17, label: 'secrets manager', sub: 'db password, rotated', state: 'new' },
        },
        links: { ...coreLinks(), am: { from: 'a', to: 'mon', style: 'dashed' }, va: { from: 'oncall', to: 'a', style: 'dashed', label: 'secret', via: [[-12, -13], [-1, -13]] } },
        flows: [...traffic(), ...taxCalls(), emails, metricsFlow],
      },
    },
    {
      short: 'Rollback',
      chapter: 'technique',
      title: 'Know how to undo it, and practise once',
      body: [
        'Write the rollback plan before launch and run it once in staging: deploy v2, roll back to v1, confirm traffic is healthy. Ship with a canary (a few percent of traffic first) and put the risky new code paths behind a feature flag, so the first move in most incidents is fast and boring.',
        'Schema changes are where rollback breaks. If v2 drops a column that v1 reads, rolling back the code does not bring the column back. Use expand and contract: add the new column, deploy code that works with both, migrate, and drop the old column only weeks later. When rollback really is impossible, say so in the runbook and plan the **roll-forward** fix instead. And make sure anyone can see exactly which version is running.',
      ],
      callout: { kind: 'insight', text: 'An untested rollback plan is a hope. Rolling back is the cheapest mitigation you have, so it should take minutes and need no thinking.' },
      changes: ['+ Rollback rehearsed in staging', '+ Canary first, risky paths behind a flag', '~ Migrations: expand, migrate, contract', '+ /version shows the running commit'],
      metrics: { ready: '8 / 10', p99: 185, errors: 0.2, ttm: '~10 min target' },
      predict: {
        question: 'Version 2 renamed a column with a single migration and is now failing. Can you fix it by redeploying version 1?',
        hint: 'Version 1 still reads the old column name.',
      },
      scene: {
        entities: {
          ...core(0.35, {
            a: { label: 'receipts-api v1', sub: 'stable', tags: [{ text: '95% traffic', icon: 'check' }] },
            b: { label: 'receipts-api v2', sub: 'canary', state: 'new', tags: [{ text: '5% traffic', tone: 'amber', icon: 'flag' }] },
            db: { tags: [{ text: 'old + new columns', icon: 'layers' }] },
          }),
          mon: mon([{ text: 'canary vs stable', icon: 'split' }]),
          oncall: { kind: 'ci', x: -12, y: -17, label: 'deploy pipeline', sub: 'one-click rollback', tags: [{ text: 'rehearsed', tone: 'green', icon: 'undo' }] },
        },
        links: {
          ...coreLinks(),
          am: { from: 'a', to: 'mon', style: 'dashed' },
          cg: { from: 'oncall', to: 'gw', style: 'dashed', label: 'deploy', via: [[-12, -12], [-6, -12], [-6, 5.5]] },
        },
        flows: [
          { route: ['ug', ['ga', 'gb']], pick: 'weights', weights: [0.85, 0.15], rate: 2.4, back: true },
          { route: [['ad', 'bd']], pick: 'weights', weights: [0.85, 0.15], rate: 1.4, back: true },
          ...taxCalls(),
          emails,
          metricsFlow,
        ],
      },
      go: {
        code: `func version(w http.ResponseWriter, r *http.Request) {
	info, ok := debug.ReadBuildInfo()
	if !ok {
		http.Error(w, "no build info", http.StatusInternalServerError)
		return
	}
	v := map[string]string{"go": info.GoVersion, "module": info.Main.Version}
	for _, s := range info.Settings {
		switch s.Key {
		case "vcs.revision", "vcs.time", "vcs.modified":
			v[s.Key] = s.Value
		}
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}`,
        caption: 'The Go toolchain stamps the commit into the binary when it builds inside a git checkout. A container build that copies sources without `.git` loses those settings, so pass the commit in with `-ldflags -X` there instead.',
        lesson: 'l6-linker-flags',
      },
    },
    {
      short: 'Owner & cost',
      chapter: 'tradeoff',
      title: 'Who owns it, and what it costs',
      body: [
        'A service needs a named team, an on-call rotation big enough that nobody is paged every other week, and an escalation path (the database team, the `tax-rates` team, the incident commander). The builders carry the pager at first; they learn fastest what hurts, and they can fix it.',
        'Cost is part of readiness too. Estimate the monthly bill (instances, database, log volume, email sends) and a cost per thousand receipts, then set a budget alert. In this review, debug logging on every request turned out to cost more than the servers, so it was sampled before launch.',
      ],
      callout: { kind: 'tip', text: 'Readiness has a price: each item takes engineer time. Spend it where the risk is, and accept a lighter checklist for low-risk services.' },
      changes: ['+ Named owning team and rotation', '+ Escalation path to dependency owners', '+ Monthly cost estimate and budget alert', '~ Debug logs sampled'],
      metrics: { ready: '10 / 10', p99: 180, errors: 0.2, ttm: '~10 min target' },
      scene: operable([{ text: 'cost / 1k receipts', icon: 'trend' }, { text: 'budget alert set', tone: 'green', icon: 'check' }]),
    },
    {
      short: 'Gap bites',
      chapter: 'case',
      title: 'Month end finds the missing item',
      body: [
        'Three weeks after launch, at 00:05 on the first of the month, the finance team\'s export job starts reading every receipt from last month straight from the primary database. Pool waits climb, p99 jumps past a second and errors reach 3%. The burn-rate alert pages within minutes; the runbook says "check recent deploys, then heavy queries"; the on-call engineer finds the export and pauses it. Mitigated in 12 minutes.',
        'The review worked: an owner, a page and a runbook turned a long night into a short one. But it had a gap: capacity planning only modelled API traffic, and nobody listed the batch readers. The blameless postmortem moves the export to a read replica and adds a checklist question: **who else reads or writes our data?**',
      ],
      callout: { kind: 'insight', text: 'The checklist is never finished. Each incident should add or sharpen a question, and big changes (a new dependency, ten times the traffic, a new kind of data) trigger a fresh review.' },
      changes: ['+ Finance export hits the primary', '~ p99 180 ms → 1.4 s, errors 3%', '+ Burn-rate page, runbook, export paused', '+ Checklist item: batch and other readers'],
      metrics: { ready: '11 / 11', p99: 1400, errors: 3, ttm: '12 min' },
      scene: {
        entities: {
          ...core(0.8, {
            a: { state: 'hot', tags: [{ text: 'pool wait', tone: 'red', icon: 'hourglass' }] },
            b: { state: 'hot' },
            db: { load: 0.95, state: 'hot', tags: [{ text: 'export scan', tone: 'red', icon: 'alert' }] },
          }),
          q: { kind: 'job', x: 5, y: 12, label: 'finance export', sub: 'monthly batch', state: 'new', tags: [{ text: 'paused by on-call', tone: 'amber', icon: 'ban' }] },
          mon: mon([{ text: 'burn rate x30', tone: 'red', icon: 'alert' }, { text: 'runbook: heavy queries', icon: 'file' }]),
          oncall: oncall({ tags: [{ text: 'paged 00:09', tone: 'amber', icon: 'clock' }] }),
        },
        links: {
          ...coreLinks({ ad: { fail: 0.08 }, bd: { fail: 0.08 }, bq: { style: 'off' } }),
          qd: { from: 'q', to: 'db', label: 'full scan', via: [[5, -11]] },
          ...monLinks(true),
        },
        flows: [
          ...traffic(2.4),
          ...taxCalls(),
          { route: ['qd'], rate: 1, kind: 'heavy', speed: 0.5 },
          metricsFlow,
          { route: ['mo'], rate: 1, kind: 'ping' },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'A readiness review turns "it works" into "it can be operated". Define good with **SLOs**, show it on one dashboard, page on **burn rate** with a runbook for every alert. Measure capacity and tell dependencies your forecast. Decide which dependencies are hard and which can degrade, give every call a deadline, threat-model the data, rehearse rollback with expand-and-contract migrations, name an owner and know the cost.',
        'Run it as a conversation scaled by risk, write the answers next to the code, and feed every incident back into the checklist. What happens after the page arrives is the subject of **Incidents & On-call**.',
      ],
      metrics: { ready: '11 / 11', p99: 180, errors: 0.2, ttm: '12 min' },
      scene: operable([{ text: 'SLO met', tone: 'green', icon: 'check' }, { text: 'runbooks linked', icon: 'file' }], {
        db: { tags: [{ text: 'export on replica', tone: 'green', icon: 'database' }] },
      }),
    },
  ],
  lessons: ['l7-reliability-slos', 'b7-obs-alerting', 'b7-rel-observability-slos', 'b5-perf-capacity-planning', 'b7-sec-threat-modeling', 'l7-postmortems'],
  goTakeaway:
    'Much of readiness lives in ordinary Go code. Give every outbound `http.Client` a `Timeout` and every call a `context` deadline that fits your own latency target. Keep `/healthz` trivial and base `/readyz` on local state such as warm caches and a draining flag that flips at shutdown. Count fallbacks and pool waits (`sql.DBStats`) as metrics so degradation is visible, log with `log/slog` and a request id but without personal data, and expose the running commit from `debug.ReadBuildInfo` so on-call can tell which version is misbehaving.',
  modelNote: 'A conceptual model: traffic, knees, latencies, the error budget arithmetic and the ten-item checklist are illustrative, not a standard. Real review checklists differ by company and risk tier. The incident is invented to show how a gap surfaces. Packet rates are slowed down so you can follow them.',
  thinking: {
    model: 'Picture the service at 03:00 with a stranger holding the pager. Readiness is everything that stranger needs: a definition of good, a signal when it breaks, a known first move, and limits that were measured instead of assumed.',
    questions: [
      'What does the user feel when this breaks, and how will we know before they tell us?',
      'For each dependency: is it hard or soft, and what do we do when it is slow, down or wrong?',
      'What load can we take, measured, and whose limits do we hit first, ours or a dependency\'s?',
      'What is the first safe move in an incident, and has anyone actually tried it?',
      'Who can read or change this data who should not?',
      'Who owns it, who gets paged, and what does it cost per month?',
    ],
    approach: [
      'Decide the risk tier first, so the depth of the review fits the service.',
      'Write the SLOs, then build the dashboard and burn-rate alerts from them, each alert with a runbook.',
      'Draw the dependency diagram and walk every box and arrow asking what happens when it fails.',
      'Measure capacity with a load test and share the forecast with every dependency.',
      'Rehearse rollback, check migrations are reversible, name the owner, and record open fixes with dates.',
      'After launch, feed every incident back into the checklist and re-review on big changes.',
    ],
    rulesOfThumb: [
      'If an alert has no action a human should take now, it is a dashboard or a ticket, not a page.',
      'Readiness probes check this instance, not shared dependencies.',
      'Every network call gets a deadline shorter than the caller\'s; the default `http.Client` has none.',
      'A rollback you have never run does not count as a plan; rehearse it at least once.',
      'Scale the checklist to the risk: a money or personal-data path gets the full review, an internal tool a light one.',
    ],
    misconceptions: [
      { myth: 'Passing tests means the service is ready for production.', reality: 'Tests show the code does what we expected. Readiness asks whether people can see, understand and fix it when the world does something we did not expect.' },
      { myth: 'A readiness review is a gate run by another team.', reality: 'It works best as a conversation with the owning team that produces a short list of fixes. A gate invites box-ticking.' },
      { myth: 'More alerts make a service safer.', reality: 'Noisy alerts train people to ignore pages. A few symptom-based alerts tied to the SLO catch what matters.' },
    ],
    models: ['what-if-it-fails', 'blast-radius', 'reversible-decisions'],
  },
}
