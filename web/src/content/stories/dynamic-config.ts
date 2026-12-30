import type { SceneEntity, SceneFlow, SceneIcon, SceneLink, SceneTag, Story, Tone } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A shop's checkout API: a fleet of Go servers, drawn as four rollout slices (one canary host,
// zone A, region EU, everything else). Config comes from a pipeline on the left; shoppers arrive
// through a load balancer on the right.
type S = 's1' | 's2' | 's3' | 's4'
const SL: S[] = ['s1', 's2', 's3', 's4']
const Y: Record<S, number> = { s1: -10.5, s2: -3.5, s3: 3.5, s4: 10.5 }
const SUB: Record<S, string> = { s1: 'host 1 · canary', s2: 'zone A · 5%', s3: 'region EU · 30%', s4: 'all other regions' }
const t = (text: string, tone: Tone = 'gray', icon?: SceneIcon): SceneTag => ({ text, tone, icon })

type FleetOpts = Partial<Record<S, Partial<SceneEntity>>>
const fleet = (o: FleetOpts = {}, base: Partial<SceneEntity> = {}): Record<string, SceneEntity> =>
  Object.fromEntries(
    SL.map((s) => [
      s,
      { kind: 'server', x: 6, y: Y[s], label: 'Checkout API', sub: SUB[s], load: 0.4, tags: [t('cfg v41')], ...base, ...o[s] } as SceneEntity,
    ]),
  )
const edge = (): Record<string, SceneEntity> => ({
  users: { kind: 'users', x: 24, y: 0, count: 8, label: 'Shoppers' },
  lb: { kind: 'lb', x: 18, y: 0, label: 'Load balancer' },
})
const pipeline = (label: string, sub: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'ci', x: -6, y: -9, label, sub, ...extra,
})
const cfgSvc = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'kv', x: -6, y: 0, label: 'Config service', sub: 'stores + pushes versions', ...extra,
})
const monitor = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'monitor', x: -8, y: 14, label: 'Health + versions', sub: 'per host', ...extra,
})
const kill = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'kv', x: 1, y: 22, label: 'Kill switches', sub: 'tiny separate store', ...extra,
})
const oncall = (): SceneEntity => ({ kind: 'user', x: -9, y: 16, label: 'On-call', sub: '03:07' })
const recs = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 18, y: 15, label: 'Recs service', sub: '"you may also like"', go: 'http.Server', ...extra,
})

type PerS = Partial<Record<S, Partial<SceneLink>>>
const each = (prefix: string, from: string, extra: PerS = {}, base: Partial<SceneLink> = {}): Record<string, SceneLink> =>
  Object.fromEntries(SL.map((s) => [`${prefix}${s}`, { from, to: s, ...base, ...extra[s] }]))
const ids = (prefix: string, only: S[] = SL) => only.map((s) => `${prefix}${s}`)

const traffic = (extra: PerS = {}): Record<string, SceneLink> => ({ ul: { from: 'users', to: 'lb' }, ...each('l', 'lb', extra) })
const shoppers = (rate = 3, kind?: 'fail'): SceneFlow =>
  kind ? { route: ['ul', ids('l')], pick: 'weights', weights: [1, 2, 3, 4], rate, kind } : { route: ['ul', ids('l')], pick: 'weights', weights: [1, 2, 3, 4], rate, back: true }
const push = (extra: PerS = {}, base: Partial<SceneLink> = {}): Record<string, SceneLink> => ({ rc: { from: 'ci', to: 'cfg' }, ...each('c', 'cfg', extra, base) })
const pushTo = (only: S[] = SL, rate = 1, kind: 'write' | 'retry' = 'write'): SceneFlow => ({ route: [ids('c', only)], pick: 'rr', kind, rate })
const health = (): Record<string, SceneLink> => Object.fromEntries(SL.map((s) => [`m${s}`, { from: 'mon', to: s, style: 'beat', via: [[-2, 14], [-2, Y[s]]] }]))
// kill switches sit below the fleet: their wires climb a trunk left of the fleet, then turn in
const killLinks = (): Record<string, SceneLink> => Object.fromEntries(SL.map((s) => [`k${s}`, { from: 'ks', to: s, style: 'dashed', via: [[1, Y[s]]] }]))
const recsLinks = (style?: 'off'): Record<string, SceneLink> => Object.fromEntries(SL.map((s) => [`r${s}`, { from: s, to: 'recs', via: [[13, Y[s]]], ...(style ? { style } : {}) }]))
const pings: SceneFlow = { route: [ids('m')], pick: 'rr', kind: 'ping', bounce: true, rate: 1.2 }

export const story: Story = {
  id: 'dynamic-config',
  part: 'engineering',
  title: 'Dynamic Config & Kill Switches',
  summary: 'Config changes are deploys too: validation, staged pushes, last-known-good fallback and kill switches that work at 3 a.m.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'change', label: 'Time to change a knob', unit: 'none', good: 'low' },
    { id: 'err', label: 'Checkout errors', unit: 'pct', good: 'low' },
    { id: 'bad', label: 'Fleet on bad config', unit: 'pct', good: 'low' },
    { id: 'versions', label: 'Config versions live', unit: 'count' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'write', label: 'config push' },
    { kind: 'slow', label: 'redeploy' },
    { kind: 'retry', label: 'rollback push' },
    { kind: 'msg', label: 'kill switch flip' },
    { kind: 'ping', label: 'health check' },
    'fail',
  ],
  goals: [
    { text: 'Why config baked into the binary is slow to change', step: 0 },
    { text: 'Swapping config at runtime without locks or torn reads', step: 1 },
    { text: 'The global bad push, and why it takes everything down at once', step: 2 },
    { text: 'Config as code: review, schema and CI with the real parser', step: 3 },
    { text: 'Validating again on read and keeping the current version', step: 4 },
    { text: 'Staged pushes with bake time and automatic halts', step: 5 },
    { text: 'Last-known-good on disk and static stability', step: 6 },
    { text: 'Kill switches that still work when everything else is broken', step: 7 },
    { text: 'Rollback, version-per-host metrics and the audit trail', step: 9 },
  ],
  steps: [
    {
      short: 'Baked in',
      chapter: 'problem',
      title: 'One number, one full redeploy',
      body: [
        'The checkout API reads its settings once at start-up: the payment timeout, the retry count, whether recommendations are shown. They come from environment variables set in the deploy manifest.',
        'Tonight the payment provider is slow and the 2 s timeout is failing good payments. Raising it to 5 s means a commit, a build, a test run and a rolling restart of the whole fleet. That is 45 minutes of errors while one number travels through a pipeline built for code.',
      ],
      callout: { kind: 'tip', text: 'Static config is fine for things that never change while the process runs: the listen port, the region name. The pain starts with knobs you need to turn *during* an incident.' },
      changes: ['~ Timeout read once at start-up', '~ Changing it needs a full redeploy'],
      metrics: { change: '45 min', err: 4.2, bad: 0, versions: 1 },
      scene: {
        entities: {
          ...edge(),
          ...fleet({}, { tags: [t('timeout 2s · env', 'amber', 'clock')] }),
          ci: pipeline('Build + deploy', 'CI pipeline', { tags: [t('redeploy · 45 min', 'amber', 'hourglass')] }),
        },
        links: { ...traffic(), ...Object.fromEntries(SL.map((s) => [`d${s}`, { from: 'ci', to: s, style: 'dashed' as const, via: [[-6, Y[s]]] as [number, number][] }])) },
        flows: [shoppers(3), { route: [ids('d')], pick: 'rr', kind: 'slow', rate: 0.5, speed: 0.4 }],
      },
    },
    {
      short: 'Push live',
      chapter: 'solution',
      title: 'Dynamic config: push values to running servers',
      body: [
        'Move the knobs out of the binary. A **config service** stores versioned config and pushes each new version to every server (or servers poll it every few seconds). Each Go server parses the new version into a fresh struct and swaps a pointer.',
        'Handlers load the pointer once per request and use that snapshot to the end, so a request never sees half of an update. No locks on the hot path, no restart. The timeout change now lands in about a minute.',
      ],
      changes: ['+ Config service with versions', '+ Servers swap config at runtime', '~ Time to change 45 min → ≈1 min'],
      metrics: { change: '≈1 min', err: 0.3, bad: 0, versions: 1 },
      scene: {
        entities: {
          ...edge(),
          ...fleet({}, { tags: [t('v41 · timeout 5s', 'green', 'check')] }),
          ci: pipeline('Config editor', 'web form, no review'),
          cfg: cfgSvc({ state: 'new' }),
        },
        links: { ...traffic(), ...push() },
        flows: [shoppers(3), { route: ['rc'], kind: 'write', rate: 0.5 }, pushTo(SL, 1.2)],
      },
      go: {
        code: `type Config struct {
	PaymentTimeout time.Duration
	MaxRetries     int
	RecsEnabled    bool
}

var current atomic.Pointer[Config]

func handleCheckout(w http.ResponseWriter, r *http.Request) {
	cfg := current.Load() // one consistent snapshot for this request
	ctx, cancel := context.WithTimeout(r.Context(), cfg.PaymentTimeout)
	defer cancel()
	if err := charge(ctx, r, cfg.MaxRetries); err != nil {
		http.Error(w, "payment failed", http.StatusBadGateway)
		return
	}
	w.WriteHeader(http.StatusCreated)
}

// apply replaces the whole struct; readers see the old one or the new one.
func apply(next *Config) { current.Store(next) }`,
        caption: '`atomic.Pointer[Config]` makes the swap safe without a mutex. Treat a loaded `*Config` as read-only: build a new struct for every version, never edit the live one.',
        lesson: 'l4-atomics',
      },
    },
    {
      short: 'Global push',
      chapter: 'problem',
      title: 'A bad value reaches every server in the same minute',
      body: [
        'A week later someone adds a new entry to a list in the config. The entry is malformed in a way the parser never expected, and parsing it panics. The config service does exactly what it was built to do: it delivers the file to every server within a minute.',
        'Every server crashes at once. Each restarts, fetches the same file and crashes again: a **crash loop** across the whole fleet. There is no healthy server left to compare with and no old version still running. Several large public outages have followed this exact pattern: a config or data file pushed globally, every machine failing together.',
      ],
      predict: {
        question: 'The new config reaches every server within a minute, and one field in it makes the parser panic. How much of the fleet breaks, and does restarting help?',
        hint: 'What does each server do first after a restart?',
      },
      callout: { kind: 'warn', text: 'Fast, global delivery is the feature that made config useful, and the same feature turns one typo into a total outage.' },
      changes: ['~ Malformed entry in v42', '~ Pushed to 100% at once', '− Every server crash-loops'],
      metrics: { change: '≈1 min', err: 97, bad: 100, versions: 1 },
      scene: {
        entities: {
          ...edge(),
          ...fleet({}, { state: 'down', load: 0, tags: [t('v42 · crash loop', 'red', 'alert')] }),
          ci: pipeline('Config editor', 'web form, no review', { tags: [t('saved v42', 'gray')] }),
          cfg: cfgSvc({ tags: [t('v42 → everyone', 'red', 'globe')] }),
        },
        links: { ...traffic({ s1: { fail: 1 }, s2: { fail: 1 }, s3: { fail: 1 }, s4: { fail: 1 } }), ...push() },
        flows: [shoppers(3, 'fail'), pushTo(SL, 1.5)],
      },
    },
    {
      short: 'Config is code',
      chapter: 'insight',
      title: 'A config change is a deploy with no safety net',
      body: [
        'A code change goes through review, compilation, tests and a staged rollout. The config change skipped all of it, then reached the fleet faster than any binary could. Collections of public postmortems keep finding config changes among the most common outage triggers.',
        'So treat config as code. Keep it in **version control**; every change is a pull request a second person reviews, with the diff in front of them. CI checks it against a **schema** (types, required fields, ranges, size limits, cross-field rules such as "retries × timeout under the request deadline") and, most importantly, loads it with **the same Go parser the service uses**. The panic from last week fails a test instead of the fleet.',
      ],
      callout: { kind: 'insight', text: 'Git history doubles as the audit log: who changed what, when, who approved it, and the exact previous version to go back to.' },
      changes: ['+ Config in a repo, changed by pull request', '+ Schema + real-parser test in CI', '~ Bad versions stop before the config service'],
      metrics: { change: '≈15 min', err: 0.3, bad: 0, versions: 1 },
      scene: {
        entities: {
          ...edge(),
          ...fleet(),
          ci: pipeline('config repo + CI', 'reviewed, validated', { state: 'new', tags: [t('review ✓', 'green', 'eye'), t('schema ✓', 'green', 'check'), t('real-parser test', 'blue', 'go')] }),
          cfg: cfgSvc(),
        },
        links: { ...traffic(), ...push({}), rc: { from: 'ci', to: 'cfg', fail: 0.35, label: 'bad ones stop here' } },
        flows: [shoppers(3), { route: ['rc'], kind: 'write', rate: 0.9 }],
      },
    },
    {
      short: 'Validate on read',
      chapter: 'technique',
      title: 'The server checks again, and may say no',
      body: [
        'CI validated the file against the code in the repo today. The servers reading it may run last week\'s binary, or next week\'s. So each server validates again before applying: cap the size it will read, parse without panicking, run the same semantic checks. If anything fails, it **rejects** the version, keeps serving the current one, logs why and bumps a `config_rejected_total` counter.',
        'A rejected config is now an alert, not an outage. The servers stay on v41, someone fixes v42, and shoppers notice nothing.',
      ],
      callout: { kind: 'tip', text: 'Validation must never take the process down. Return errors, cap input with `io.LimitReader`, and if a parsing library can panic, recover around it and treat the panic as a rejection.' },
      changes: ['+ Validate on every server before applying', '+ Reject → keep the current version', '+ Alert on config_rejected_total'],
      metrics: { change: '≈15 min', err: 0.3, bad: 0, versions: 1 },
      scene: {
        entities: {
          ...edge(),
          ...fleet({}, { tags: [t('v42 rejected · v41', 'amber', 'ban')] }),
          ci: pipeline('config repo + CI', 'reviewed, validated'),
          cfg: cfgSvc({ tags: [t('v42 (bad)', 'red', 'alert')] }),
        },
        links: { ...traffic(), ...push({}, { fail: 1 }) },
        flows: [shoppers(3), pushTo(SL, 1.2)],
      },
      go: {
        code: `func (c *Config) Validate() error {
	var errs []error
	if c.PaymentTimeout < 100*time.Millisecond || c.PaymentTimeout > 30*time.Second {
		errs = append(errs, fmt.Errorf("payment timeout %v out of range", c.PaymentTimeout))
	}
	if c.MaxRetries < 0 || c.MaxRetries > 5 {
		errs = append(errs, fmt.Errorf("max retries %d out of range", c.MaxRetries))
	}
	return errors.Join(errs...) // nil when errs is empty
}

func onNewVersion(raw []byte) {
	var next Config
	if err := json.Unmarshal(raw, &next); err != nil {
		rejected.Add(1)
		slog.Error("config rejected", "stage", "parse", "err", err)
		return // keep serving the current config
	}
	if err := next.Validate(); err != nil {
		rejected.Add(1)
		slog.Error("config rejected", "stage", "validate", "err", err)
		return
	}
	current.Store(&next)
}`,
        caption: '`errors.Join` reports every broken field at once, so one review round fixes them all. `rejected` is an `atomic.Int64` exported as a metric; the store happens only after both checks pass.',
        lesson: 'l5-configuration',
      },
    },
    {
      short: 'Staged push',
      chapter: 'technique',
      title: 'One host, one zone, one region, then everyone',
      body: [
        'Validation catches what you thought to check. A staged push catches the rest: values that parse fine but behave badly under real traffic. v42 goes to **one canary host** first, then **zone A**, then **region EU**, then everything else, with a *bake time* at each stage (here an illustrative 10 minutes).',
        'Between stages an automatic gate compares the new slice with the old one: error rate, latency, crash and restart counts, rejected configs. If any gets worse, the push **halts** on its own. The worst case is now one slice, not the fleet. The price is time: a routine change takes about an hour to reach everyone.',
      ],
      predict: {
        question: 'v42 has run on the canary host for 10 minutes with no errors. What kinds of problems could it still cause once it reaches the whole fleet?',
        hint: 'Think about what one host never sees: traffic volume, other regions, rare request types.',
      },
      changes: ['+ Stages: host → zone → region → all', '+ Bake time and automatic health gate', '~ Routine change ≈1 h, blast radius one slice'],
      metrics: { change: '≈1 h', err: 0.3, bad: 0, versions: 2 },
      scene: {
        entities: {
          ...edge(),
          ...fleet({
            s1: { tags: [t('v42 ✓ baked', 'green', 'check')] },
            s2: { tags: [t('v42 · baking', 'amber', 'hourglass')], state: 'new' },
            s3: { tags: [t('v41 · next', 'gray', 'clock')] },
            s4: { tags: [t('v41 · waiting', 'gray', 'clock')] },
          }),
          ci: pipeline('config repo + CI', 'reviewed, validated'),
          cfg: cfgSvc({ tags: [t('stage 2 of 4', 'violet', 'flag')] }),
          mon: monitor({ state: 'new', tags: [t('gate: canary vs base', 'blue', 'gauge')] }),
        },
        links: { ...traffic(), ...push(), ...health(), mh: { from: 'mon', to: 'cfg', label: 'halt if worse' } },
        flows: [shoppers(3), pushTo(['s1', 's2'], 0.8), pings, { route: ['mh'], kind: 'req', rate: 0.4 }],
      },
    },
    {
      short: 'Last known good',
      chapter: 'technique',
      title: 'Keep running when the config service is down',
      body: [
        'The config service is now a dependency of every server. When it goes down, nothing should notice. Running servers keep their in-memory config. Each server also writes the last version that passed validation to local disk, the **last known good** (LKG). A server that restarts while the service is unreachable boots from its LKG file instead of refusing to start.',
        'This is **static stability**: the data plane keeps serving with what it already has while the control plane is broken. And when there is no config at all, fall back to deliberately chosen defaults, never to Go zero values. A zero timeout or a rate limit of zero is an outage in disguise.',
      ],
      predict: {
        question: 'The config service is unreachable and a server restarts for an unrelated reason. What config should it start with?',
        hint: 'What did it last know to be good, and where could it have kept that?',
      },
      callout: { kind: 'warn', text: 'Decide per knob which way is safe. A fraud check should default to on; a non-essential widget can default to off. Write the choice down next to the field.' },
      changes: ['− Config service unreachable', '+ LKG file on every server', '~ Restarted server boots from LKG'],
      metrics: { change: 'paused', err: 0.3, bad: 0, versions: 1 },
      scene: {
        entities: {
          ...edge(),
          ...fleet(
            { s3: { state: 'new', tags: [t('restart → LKG v42', 'blue', 'file')] } },
            { tags: [t('v42 · LKG on disk', 'green', 'file')] },
          ),
          ci: pipeline('config repo + CI', 'reviewed, validated'),
          cfg: cfgSvc({ state: 'down', tags: [t('unreachable', 'red', 'alert')] }),
        },
        links: { ...traffic(), ...push({}, { style: 'cut' }) },
        flows: [shoppers(3)],
      },
      go: {
        code: `// saveLKG stores the last config that passed validation.
func saveLKG(path string, raw []byte) error {
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path) // old file or new file, never half of one
}

func loadAtStartup(ctx context.Context, path string) (*Config, error) {
	raw, err := fetchFromConfigService(ctx)
	if err != nil {
		slog.Warn("config service unreachable, using last known good", "err", err)
		if raw, err = os.ReadFile(path); err != nil {
			return nil, fmt.Errorf("no config and no LKG: %w", err)
		}
	}
	return parseAndValidate(raw)
}`,
        caption: 'Write to a temp file, then `os.Rename` over the old one: on POSIX systems the rename is atomic within one filesystem. Add an `fsync` before the rename if the file must survive power loss, and also fall back to the LKG when a freshly fetched version fails validation.',
        lesson: 'b7-res-bulkheads-degradation',
      },
    },
    {
      short: 'Kill switch',
      chapter: 'technique',
      title: 'Kill switches: a pre-built way to turn things off',
      body: [
        'Some actions must be fast even when everything else is slow. A **kill switch** is a named boolean, built in advance, that turns off one risky or optional thing: the recommendations widget, a new search ranker, outbound emails, a heavy background job. Code checks it on the hot path (an `atomic.Bool` is plenty) and takes a plain, tested fallback when it is off.',
        'Its rules differ from ordinary config. It flips in seconds, skipping the staged rollout, because "off" is the direction you have tested and know is safe. It lives in a **tiny store separate** from the config service and deploy pipeline, so it works when they are the thing that is broken. If a server cannot reach the store, it keeps the last value it saw. And every switch is in the runbook and gets flipped in game days, or nobody trusts it at 3 a.m.',
      ],
      callout: { kind: 'insight', text: 'Kill switches are long-lived and operational. Feature flags are usually short-lived and about product rollout or experiments. They may share tooling, but they are owned and reviewed differently.' },
      changes: ['+ Kill-switch store, separate path', '+ One switch per risky feature', '+ Runbook entry and game-day drill'],
      metrics: { change: '10 s (switch)', err: 0.3, bad: 0, versions: 1 },
      scene: {
        entities: {
          ...edge(),
          ...fleet({}, { tags: [t('v42 · recs on', 'green', 'flag')] }),
          cfg: cfgSvc(),
          ks: kill({ state: 'new', tags: [t('recs.enabled', 'blue', 'flag')] }),
          op: oncall(),
          recs: recs(),
        },
        links: {
          ...traffic(),
          ...each('c', 'cfg'),
          oks: { from: 'op', to: 'ks' },
          ...killLinks(),
          ...recsLinks(),
        },
        flows: [shoppers(3), { route: [ids('r')], pick: 'rr', rate: 1.2, back: true }, { route: [ids('k')], pick: 'rr', kind: 'ping', bounce: true, rate: 0.8 }],
      },
    },
    {
      short: '3 a.m.',
      chapter: 'case',
      title: 'Case: the recommendations service melts at 03:07',
      body: [
        'The recommendations service slows to multi-second responses. Checkout handlers wait on it, goroutines pile up, memory climbs, and checkout errors reach an illustrative 18%. Recommendations are nice to have; checkout is the business.',
        'The on-call engineer opens the runbook, runs one command to set `recs.enabled=false`, and within seconds every server skips the call and renders the page without suggestions. Errors fall below 1%. Nothing was built, reviewed or deployed at 3 a.m. The flip is in the audit log, and the morning team fixes the recommendations service and flips the switch back.',
      ],
      predict: {
        question: 'Recommendations are slow and dragging checkout down with them. Which is faster and safer right now: a config push with a lower timeout, or flipping the kill switch?',
        hint: 'Which one is staged, and which one has been rehearsed in the safe direction?',
      },
      changes: ['~ Recs service p99 in seconds', '+ On-call flips recs.enabled = false', '~ Checkout errors 18% → 0.6%'],
      metrics: { change: '10 s (switch)', err: 0.6, bad: 0, versions: 1 },
      scene: {
        entities: {
          ...edge(),
          ...fleet({}, { load: 0.55, tags: [t('v42 · recs off', 'amber', 'ban')] }),
          cfg: cfgSvc(),
          ks: kill({ tags: [t('recs.enabled = false', 'amber', 'flag')] }),
          op: oncall(),
          recs: recs({ state: 'slow', tags: [t('p99 seconds', 'red', 'clock')] }),
        },
        links: {
          ...traffic(),
          ...each('c', 'cfg'),
          oks: { from: 'op', to: 'ks' },
          ...killLinks(),
          ...recsLinks('off'),
        },
        flows: [shoppers(3), { route: ['oks', ids('k')], pick: 'rr', kind: 'msg', rate: 1 }],
      },
    },
    {
      short: 'Roll back',
      chapter: 'case',
      title: 'Case: the gate halts v43, and rollback is a push too',
      body: [
        'v43 lowers a connection-pool limit. It passes CI and the canary host, which sees little traffic. In zone A, under real load, requests start queueing for connections and errors rise. The health gate sees zone A worse than the baseline and **halts** the push before region EU.',
        'Rolling back means pushing v42 again, through the same pipeline but with a fast path, to the two slices on v43. The dashboard of **config version per host** shows the mix shrinking back to one version. Alerts fire when versions stay mixed longer than a push should take, or when any host rejects a config. In the postmortem, the audit trail answers who changed what, who approved it and when.',
      ],
      callout: { kind: 'tip', text: 'Make rollback a one-command, pre-approved action that reuses the push machinery. A rollback path you only use during outages is the one that breaks during outages.' },
      changes: ['~ v43 errors in zone A', '+ Gate halts the push automatically', '+ Rollback: push v42 to s1 and s2', '+ Alert on mixed versions'],
      metrics: { change: '≈5 min (rollback)', err: 1.1, bad: 6, versions: 2 },
      scene: {
        entities: {
          ...edge(),
          ...fleet({
            s1: { tags: [t('v43 → v42', 'blue', 'undo')] },
            s2: { state: 'hot', load: 0.9, tags: [t('v43 errors ↑ → v42', 'red', 'alert')] },
            s3: { tags: [t('v42 · not reached', 'green', 'check')] },
            s4: { tags: [t('v42 · not reached', 'green', 'check')] },
          }),
          ci: pipeline('config repo + CI', 'reviewed, validated', { tags: [t('revert v43', 'blue', 'undo')] }),
          cfg: cfgSvc({ tags: [t('halted · rollback', 'amber', 'ban')] }),
          mon: monitor({ tags: [t('2 versions live', 'amber', 'layers')] }),
        },
        links: { ...traffic({ s2: { fail: 0.25 } }), ...push(), ...health(), mh: { from: 'mon', to: 'cfg', label: 'halt' } },
        flows: [shoppers(3), pushTo(['s1', 's2'], 1, 'retry'), pings, { route: ['mh'], kind: 'req', rate: 0.6 }],
      },
    },
    {
      short: 'What goes where',
      chapter: 'tradeoff',
      title: 'Not everything belongs in dynamic config',
      body: [
        '**Secrets are not config.** Database passwords and API keys belong in a secrets manager with access control, rotation and audit, and never in the config repo, its diffs or its logs. **Feature flags** that target users or run experiments need their own tooling. Static settings that cannot change safely at runtime (listen address, pool sizes some libraries fix at start) stay static, so nobody pushes a change that silently does nothing.',
        'Every dynamic knob is a code path: test both values, give it an owner, and delete it when it stops being used. Watch for **config drift**: someone hand-edits one host "just this once", and now that host differs from the repo. The repo is the source of truth and the pipeline the only writer; anything else gets overwritten or alerted on.',
      ],
      callout: { kind: 'warn', text: 'Old knobs rot. A switch nobody has flipped in two years may no longer do what its name says, so retire it or drill it.' },
      changes: ['+ Secrets in a secrets manager', '~ Hand edit on one host = drift', '~ Repo is the single source of truth'],
      metrics: { change: '≈1 h', err: 0.3, bad: 0, versions: 1 },
      scene: {
        entities: {
          ...edge(),
          ...fleet({ s4: { tags: [t('drift · hand edit', 'red', 'alert')] } }, { tags: [t('cfg v42', 'green', 'check')] }),
          ci: pipeline('config repo + CI', 'source of truth', { tags: [t('only writer', 'violet', 'lock')] }),
          cfg: cfgSvc(),
          vault: { kind: 'vault', x: -12, y: 12, label: 'Secrets manager', sub: 'rotated, audited', state: 'new', tags: [t('not in config', 'blue', 'key')] },
        },
        links: { ...traffic(), ...push(), vs: { from: 'vault', to: 's3', style: 'dashed', label: 'secrets path' } },
        flows: [shoppers(3), pushTo(SL, 0.8), { route: ['vs'], kind: 'req', rate: 0.4, back: true }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Dynamic config lets you change behaviour in a minute instead of a redeploy, and that speed is exactly what makes a bad push global. So treat config as code: reviewed, schema-checked and tested with the real parser in CI, validated again on every server, rolled out host → zone → region → all with automatic halts, and rolled back with the same machinery. Servers keep a last-known-good copy so they survive a broken config service, defaults are chosen to fail safe, kill switches live on a separate path and get drilled, and version-per-host metrics plus an audit trail tell you what is running and who changed it.',
        'For turning product features on per user, gradual rollouts and experiments, read **Feature Flags & Experiments**.',
      ],
      metrics: { change: '≈1 h · 10 s', err: 0.3, bad: 0, versions: 1 },
      scene: {
        entities: {
          ...edge(),
          ...fleet({}, { tags: [t('v42 · LKG on disk', 'green', 'check')] }),
          ci: pipeline('config repo + CI', 'reviewed, validated', { tags: [t('review + schema', 'green', 'check')] }),
          cfg: cfgSvc({ tags: [t('staged pushes', 'violet', 'flag')] }),
          mon: monitor({ tags: [t('1 version live', 'green', 'layers')] }),
          ks: kill({ tags: [t('drilled monthly', 'green', 'flag')] }),
        },
        links: { ...traffic(), ...push(), ...health(), ...killLinks() },
        flows: [shoppers(3), pushTo(SL, 0.6), pings],
      },
    },
  ],
  lessons: ['l5-configuration', 'l4-atomics', 'b6-delivery-strategies', 'b6-k8s-config-probes', 'b7-res-bulkheads-degradation', 'b7-ops-incident-response'],
  goTakeaway:
    'In Go, dynamic config is a small, sharp pattern: parse each new version into a fresh, immutable struct, validate it with a method that returns `errors.Join` of every problem, and publish it with `atomic.Pointer[Config].Store` so handlers can `Load` one snapshot per request without locks. A watcher goroutine owns fetching (a `time.Ticker` or a long-poll loop that stops on `ctx.Done()`), never panics on bad input, counts rejections in an exported metric, and writes the last good version to disk with `os.WriteFile` plus `os.Rename`. Kill switches are `atomic.Bool` values fed from their own source and checked on the hot path, with a plain fallback branch you test as carefully as the main one.',
  thinking: {
    model: 'A config change is a deploy that skipped the safety net. Give it the net back (review, tests, staged rollout, one-command rollback) and make every server able to keep running on the last good version when the new version, or the config system itself, is broken.',
    questions: [
      'If this value is wrong, what breaks, and on how many servers at the same moment?',
      'Who validates it: the author, CI with the real parser, and the server that reads it?',
      'How does it roll out, and which signal stops the rollout without a human?',
      'What does a server do when the config service is down or the new version is bad?',
      'During an incident, which switch turns the risky thing off, and does it work when the rest is broken?',
    ],
    approach: [
      'List the knobs and sort them: static, dynamic config, feature flag, kill switch or secret.',
      'Give dynamic config a schema, a repo, review and a CI test that uses the service\'s own parser.',
      'Validate again on read; on failure keep the current version, count it and alert.',
      'Push in stages with bake time and an automatic gate, and make rollback the same push in reverse.',
      'Persist last-known-good locally, pick fail-safe defaults per knob, and drill every kill switch.',
    ],
    rulesOfThumb: [
      'Treat a config push like a binary deploy: reviewed, staged and reversible.',
      'Never let a routine config change reach every server in the same minute; turning a kill switch to its safe side is the exception.',
      'Prefer serving last-known-good over crashing, and refusing to start over starting with zero values.',
      'A kill switch you have not flipped in a drill is a hope, not a switch.',
    ],
    misconceptions: [
      { myth: 'Config changes are safer than code changes.', reality: 'They skip compilation, tests and staged rollout and reach the fleet faster, so a bad one has a bigger and quicker blast radius.' },
      { myth: 'If CI validated the file, servers can trust it.', reality: 'Servers may run a different binary version than CI assumed; validate again on read and keep the last good config when it fails.' },
    ],
    models: ['blast-radius', 'reversible-decisions', 'what-if-it-fails'],
  },
  modelNote: 'A conceptual model: four servers stand for slices of a much larger fleet, all timings and percentages are illustrative, and real config systems differ in whether servers poll or are pushed to. The scene leaves out the authentication and authorization every config and kill-switch path needs.',
}
