import type { SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const dev = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'user', x: -1.5, y: -15.5, label: 'Developer', sub: 'small commits', ...extra,
})
const ci = (tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'ci', x: 2.5, y: -11.5, label: 'CI pipeline', sub: 'clean runner', tags, ...extra,
})
const registry = (sub = 'catalog:3f9c2a1', extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'storage', x: 6.5, y: -7.5, label: 'Image registry', sub, tags: [{ text: 'immutable', icon: 'box' }], ...extra,
})
const staging = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 11, y: -3, label: 'Staging', sub: 'catalog:3f9c2a1', go: 'http.Server', ...extra,
})
const users = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: -8, y: -7, count: 8, label: 'Shoppers', ...extra,
})
const lb = (tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'lb', x: -2.5, y: -2.5, label: 'Load balancer', tags, ...extra,
})
// prod slots: one row along the bottom of the screen
const slot: Record<number, [number, number]> = { 1: [-9, 9], 2: [-5, 13], 3: [-1, 17] }
const prod = (n: number, name: string, version: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: slot[n][0], y: slot[n][1], label: name, sub: `Catalog API ${version}`, go: 'http.Server', load: 0.4, ...extra,
})
const fleet = (a: Partial<SceneEntity> = {}, b: Partial<SceneEntity> = {}, c: Partial<SceneEntity> = {}, v = ['v41', 'v41', 'v41']) => ({
  p1: prod(1, 'Prod 1', v[0], a),
  p2: prod(2, 'Prod 2', v[1], b),
  p3: prod(3, 'Prod 3', v[2], c),
})
const monitor = (tags?: SceneTag[]): SceneEntity => ({
  kind: 'monitor', x: 9.5, y: 9.5, label: 'Metrics', sub: 'errors, p99 by version', tags,
})
const link = (from: string, to: string, extra: Partial<SceneLink> = {}): SceneLink => ({ from, to, ...extra })
const prodLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ul: link('users', 'lb'),
  l1: link('lb', 'p1', extra.l1),
  l2: link('lb', 'p2', extra.l2),
  l3: link('lb', 'p3', extra.l3),
})
const pipeLinks = (): Record<string, SceneLink> => ({
  dc: link('dev', 'ci'),
  cr: link('ci', 'registry'),
  rs: link('registry', 'staging'),
})
const serve = (rate = 3, pick: string[] = ['l1', 'l2', 'l3']) => ({ route: ['ul', pick], pick: 'rr' as const, rate, back: true })
const pipeline = (rate = 0.8) => ({ route: ['dc', 'cr', 'rs'], kind: 'msg' as const, rate })

export const story: Story = {
  id: 'cicd-deployments',
  part: 'shipping',
  title: 'CI/CD & Deployments',
  summary: 'Every commit built and tested, then rolled out gradually with a way back: rolling, blue-green and canary.',
  minutes: 12,
  level: 'intermediate',
  metrics: [
    { id: 'freq', label: 'Deploy frequency', unit: 'none', good: 'high' },
    { id: 'lead', label: 'Commit to production', unit: 'none', good: 'low' },
    { id: 'cfr', label: 'Deploys causing a failure', unit: 'pct', good: 'low' },
    { id: 'restore', label: 'Time to restore', unit: 'none', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'msg', label: 'commit or artifact' },
    { kind: 'mine', label: 'new version traffic' },
    { kind: 'fail', label: 'error' },
    { kind: 'ping', label: 'health check' },
    { kind: 'write', label: 'migration' },
  ],
  goals: [
    { text: 'Continuous integration: every push built and tested on a clean machine', step: 1 },
    { text: 'Build once, promote the same artifact to every environment', step: 2 },
    { text: 'Rolling, blue-green and canary releases, and how each rolls back', step: 6 },
    { text: 'Schema changes that old and new versions both survive', step: 7 },
    { text: 'Feature flags separate deploy from release; DORA metrics measure delivery', step: 9 },
  ],
  steps: [
    {
      short: 'By hand',
      chapter: 'problem',
      title: 'Release day, once a month',
      body: [
        'Our Go **Catalog API** ships once a month. Someone builds the binary on their laptop, copies it to the production server and restarts it. Sixty commits from five people go out together.',
        'This month the laptop build included an uncommitted local change, and production lacked a new environment variable. The service will not start. Which of the sixty commits is to blame? Nobody kept the previous binary, so even going back means rebuilding an old commit and hoping.',
      ],
      callout: { kind: 'warn', text: 'Big, rare releases are risky because they are big and rare: more changes at once, less practice, no clear way back.' },
      metrics: { freq: '1 / month', lead: '3 weeks', cfr: 40, restore: '5 h' },
      scene: {
        entities: {
          dev: dev({ label: 'Developer laptop', sub: '60 commits + local edit' }),
          users: users(),
          lb: lb(),
          p2: prod(2, 'Prod server', 'v?', { state: 'down', load: 0, tags: [{ text: 'won\'t start', tone: 'red', icon: 'alert' }] }),
        },
        links: {
          dp: link('dev', 'p2', { via: [[3, -15.5]], style: 'dashed', label: 'copy + restart' }),
          ul: link('users', 'lb'),
          l2: link('lb', 'p2'),
        },
        flows: [{ route: ['dp'], kind: 'msg', rate: 0.4 }, { route: ['ul', 'l2'], kind: 'fail', rate: 2 }],
      },
    },
    {
      short: 'CI',
      chapter: 'solution',
      title: 'Continuous integration',
      body: [
        'Every push now starts a **pipeline** on a fresh machine: `go vet`, the linters, `go test -race ./...`, then `go build`. Nothing depends on anyone\'s laptop, and the result is the same for everyone.',
        'The team merges small changes into `main` several times a day. A red pipeline means "stop and fix it now", so `main` always builds and passes. That habit, not the tool, is **continuous integration**.',
      ],
      callout: { kind: 'tip', text: 'Keep the pipeline fast, ideally under ten minutes. A slow pipeline makes people batch changes again.' },
      changes: ['+ Pipeline on every push', '+ vet, lint, test -race, build', '~ Small merges to main daily'],
      metrics: { freq: '1 / month', lead: '2 weeks', cfr: 30, restore: '5 h' },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'vet · test · build', icon: 'check', tone: 'green' }], { state: 'new' }),
          users: users(),
          lb: lb(),
          ...fleet(),
        },
        links: { dc: link('dev', 'ci'), ...prodLinks() },
        flows: [{ route: ['dc'], kind: 'msg', rate: 1.2, back: true }, serve(2.5)],
      },
      go: {
        code: `// buildCommit reports the git commit this binary was built from.
func buildCommit() string {
	info, ok := debug.ReadBuildInfo()
	if !ok {
		return "unknown"
	}
	for _, s := range info.Settings {
		if s.Key == "vcs.revision" {
			return s.Value
		}
	}
	return "unknown"
}`,
        caption: '`runtime/debug.ReadBuildInfo` exposes the VCS stamp that `go build` records when building inside a git checkout. Serve it on `/version` so you always know what is running. (Builds without `.git`, such as some container builds, can pass it with `-ldflags -X` instead.)',
        lesson: 'l6-linker-flags',
      },
    },
    {
      short: 'Build once',
      chapter: 'technique',
      title: 'Build once, promote the same image',
      body: [
        'The last pipeline stage packages the binary into an **immutable artifact**, a container image tagged with its commit, `catalog:3f9c2a1`, and pushes it to a registry. That exact image is what staging tests and what production runs. Nobody rebuilds it per environment.',
        'Only configuration differs between environments: addresses, feature settings and secrets, injected at start-up. What you tested is byte for byte what you ship, and the previous image is always there to go back to.',
        'Because the image is what runs, guard how it is made. `go.sum` pins the exact content of every module, `govulncheck` in the pipeline flags known vulnerabilities in code you actually call, and signing the image lets production refuse anything the pipeline did not build. Give each pipeline job short-lived credentials that can do only its own job.',
      ],
      callout: { kind: 'insight', text: 'Deploy by digest (`catalog@sha256:…`), not by a moving tag like `latest`, so "what is running?" has one exact answer.' },
      changes: ['+ Image tagged with the commit', '+ Registry keeps every version', '~ Same image to staging and prod', '+ govulncheck, signed images', '~ Time to restore 5 h → 1 h'],
      metrics: { freq: '1 / month', lead: '2 weeks', cfr: 25, restore: '1 h' },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'go build → image', icon: 'box' }]),
          registry: registry(undefined, { state: 'new' }),
          staging: staging(),
          users: users(),
          lb: lb(),
          ...fleet(),
        },
        links: { ...pipeLinks(), ...prodLinks() },
        flows: [pipeline(), serve(2.5)],
      },
      go: {
        code: `type Config struct {
	Addr        string
	DatabaseURL string
	Env         string
}

// LoadConfig reads per-environment settings; the image is identical everywhere.
func LoadConfig() (Config, error) {
	c := Config{
		Addr:        envOr("ADDR", ":8080"),
		DatabaseURL: os.Getenv("DATABASE_URL"),
		Env:         envOr("APP_ENV", "dev"),
	}
	if c.DatabaseURL == "" {
		return c, errors.New("DATABASE_URL is required")
	}
	return c, nil
}

func envOr(key, def string) string {
	if v, ok := os.LookupEnv(key); ok {
		return v
	}
	return def
}`,
        caption: 'Config from the environment, checked at start-up. A missing variable fails fast and loudly in staging instead of half-working in production.',
        lesson: 'l7-cicd-delivery',
      },
    },
    {
      short: 'Delivery',
      chapter: 'technique',
      title: 'Always ready to ship',
      body: [
        'Every image that passes CI deploys to **staging** automatically, where smoke tests walk through the main journeys. From there it can go to production at any time.',
        'With **continuous delivery**, production is one approved click away. With **continuous deployment**, there is no click: every green change goes out by itself. Either way, releases become small and boring.',
      ],
      changes: ['+ Auto-deploy to staging', '+ Smoke tests after deploy', '~ Production: one click', '~ 1 / month → 3 / week'],
      metrics: { freq: '3 / week', lead: '2 days', cfr: 20, restore: '1 h' },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'green', icon: 'check', tone: 'green' }]),
          registry: registry(),
          staging: staging({ tags: [{ text: 'smoke tests pass', icon: 'check', tone: 'green' }] }),
          users: users(),
          lb: lb(),
          ...fleet(),
        },
        links: { ...pipeLinks(), sl: link('staging', 'lb', { style: 'dashed', label: 'promote · 1 click' }), ...prodLinks() },
        flows: [pipeline(), { route: ['rs'], kind: 'ping', rate: 0.6, bounce: true }, serve(2.5)],
      },
    },
    {
      short: 'Rolling',
      chapter: 'technique',
      title: 'Rolling: a few servers at a time',
      predict: {
        question: 'We replace three servers one at a time, waiting for each to pass its readiness check. Halfway through, which versions are answering shoppers, and what does that require of v42?',
        hint: 'Count the servers on each version at that moment.',
      },
      body: [
        'A **rolling** deploy replaces instances in small batches. The balancer drains Prod 1, it restarts on v42, and only when its readiness check passes does it take traffic again. Then Prod 2, then Prod 3.',
        'Capacity stays up and no extra servers are needed. But for a while **v41 and v42 serve side by side**, and rolling back means another rolling deploy of the old image.',
        'Draining only works if the Go server cooperates. On SIGTERM it should first fail its readiness check so the balancer stops sending new requests, then let in-flight requests finish before it exits. A server that just dies drops every request it was holding, on every deploy.',
      ],
      callout: { kind: 'tip', text: 'Kubernetes Deployments do this by default; `maxSurge` and `maxUnavailable` set how many pods change at once.' },
      changes: ['~ Prod 1 → v42, ready', '~ Prod 2 draining', '~ Two versions live at once'],
      metrics: { freq: 'daily', lead: '1 day', cfr: 15, restore: '30 min' },
      scene: {
        entities: {
          registry: registry('catalog:v42'),
          users: users(),
          lb: lb([{ text: 'rolling', icon: 'refresh' }]),
          ...fleet(
            { sub: 'Catalog API v42', state: 'new', tags: [{ text: 'ready', tone: 'green', icon: 'check' }] },
            { load: 0.1, state: 'off', tags: [{ text: 'draining', tone: 'amber', icon: 'hourglass' }] },
            { load: 0.6 },
          ),
        },
        links: { ...prodLinks({ l2: { style: 'dashed' } }), r1: link('registry', 'p1', { style: 'dashed', label: 'pull v42' }) },
        flows: [
          { route: ['ul', ['l1', 'l3']], pick: 'rr', rate: 3, back: true },
          { route: ['l1'], kind: 'ping', rate: 0.5, bounce: true },
          { route: ['r1'], kind: 'msg', rate: 0.4 },
        ],
      },
      go: {
        code: `func serve(srv *http.Server, ready *atomic.Bool) error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM)
	defer stop()

	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	ready.Store(true)

	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	// Fail /readyz first, give the balancer time to notice, then drain.
	ready.Store(false)
	time.Sleep(5 * time.Second)

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	return srv.Shutdown(shutdownCtx)
}`,
        caption: '`http.Server.Shutdown` stops accepting connections and waits for active requests to finish, up to the context deadline. The readiness flag going false first is what lets a rolling deploy lose zero requests.',
        lesson: 'l5-graceful-shutdown',
      },
    },
    {
      short: 'Blue-green',
      chapter: 'technique',
      title: 'Blue-green: switch, don\'t replace',
      body: [
        'With **blue-green**, there are two full production environments. Blue serves everyone on v41 while v42 starts on green, warms up and passes its checks with no real users.',
        'Then the balancer switches all traffic to green at once. If anything looks wrong, switching back is seconds, because blue is still running untouched. The cost: twice the capacity during the switch, and both colours share the same database.',
      ],
      changes: ['+ Green environment on v42', '~ Traffic switched blue → green', '~ Rollback: flip back in seconds'],
      metrics: { freq: 'daily', lead: '1 day', cfr: 12, restore: '2 min' },
      scene: {
        entities: {
          users: users(),
          lb: lb([{ text: 'all → green', icon: 'split' }]),
          blue: { kind: 'server', x: -7.5, y: 9.5, label: 'Blue', sub: 'Catalog API v41', go: 'http.Server', load: 0.05, state: 'off', tags: [{ text: 'standby', tone: 'gray', icon: 'undo' }] },
          green: { kind: 'server', x: -2, y: 15, label: 'Green', sub: 'Catalog API v42', go: 'http.Server', load: 0.45, state: 'new', tags: [{ text: 'live', tone: 'green', icon: 'check' }] },
        },
        links: { ul: link('users', 'lb'), lbl: link('lb', 'blue', { style: 'off' }), lg: link('lb', 'green') },
        flows: [{ route: ['ul', 'lg'], kind: 'mine', rate: 3, back: true }],
      },
    },
    {
      short: 'Canary',
      chapter: 'technique',
      title: 'Canary: a few users first',
      predict: {
        question: 'v42 takes 5% of traffic and shows 4% errors while v41 shows 0.3%. What should happen next, and roughly what share of all requests saw the bad version?',
        hint: 'Multiply the slice by the error rate, and think about who should press the button.',
      },
      body: [
        'A **canary** release sends a small slice of real traffic, say 5%, to v42 and compares it with v41 on the same dashboard: error rate, p99 latency, key business numbers.',
        'Here v42 errors more than the baseline. The pipeline notices and rolls back automatically, and only a small share of requests ever touched it. When a canary holds up, the slice grows: 5%, 25%, 50%, everyone.',
        'Give each stage a **bake time** and enough requests for the comparison to mean something: 5% of a quiet hour may be a few hundred requests, too few to tell 0.3% from 0.6%. Write the rollback rule down before the rollout starts, so nobody argues with a graph at 2 a.m.',
      ],
      callout: { kind: 'insight', text: 'A canary is only as good as the metrics it watches. Compare against the old version at the same moment, not against yesterday.' },
      changes: ['+ 5% of traffic on v42', '+ Automatic comparison with v41', '~ v42 worse → rolled back'],
      metrics: { freq: 'several / day', lead: '4 h', cfr: 8, restore: '2 min' },
      scene: {
        entities: {
          users: users(),
          lb: lb([{ text: '95 / 5 split', icon: 'split' }]),
          ...fleet(
            {},
            {},
            { sub: 'Catalog API v42', state: 'hot', load: 0.2, tags: [{ text: 'canary 5%', icon: 'flag' }, { text: 'errors 4%', tone: 'red', icon: 'alert' }] },
            ['v41', 'v41', 'v42'],
          ),
          monitor: monitor([{ text: 'v42 worse: roll back', tone: 'red', icon: 'undo' }]),
        },
        links: { ...prodLinks({ l3: { fail: 0.3 } }), m3: link('p3', 'monitor', { style: 'dashed' }), m2: link('p2', 'monitor', { style: 'dashed' }) },
        flows: [
          { route: ['ul', ['l1', 'l2', 'l3']], pick: 'weights', weights: [0.475, 0.475, 0.05], rate: 4, back: true },
          { route: ['l3'], kind: 'mine', rate: 0.5, back: true },
          { route: ['m3'], kind: 'ping', rate: 0.6 },
          { route: ['m2'], kind: 'ping', rate: 0.6 },
        ],
      },
    },
    {
      short: 'Migrations',
      chapter: 'case',
      title: 'Case: the column the old version still reads',
      predict: {
        question: 'v42 runs a migration that renames `price` to `price_cents` as the rollout begins. Two servers still run v41. What happens to the requests they serve?',
        hint: 'What does v41\'s SQL ask the database for?',
      },
      body: [
        'v42 changes `price` (a decimal) into `price_cents` (an integer) and its migration renames the column. v42 is happy. But mid-rollout, two servers still run v41, which selects `price` and now gets an error on every product page.',
        'Fix it with **expand and contract**: add `price_cents` and have the code write both; backfill old rows; switch reads to `price_cents`; stop writing `price`; and only drop it once no running version uses it. Each step is a separate, safe deploy, and every step can be rolled back.',
      ],
      callout: { kind: 'warn', text: 'Rolling back code is easy; rolling back data is not. Every migration must work with both the current and the previous version of the code.' },
      changes: ['+ Rename migration', '~ v41 queries a missing column', '+ Expand → backfill → switch → contract'],
      metrics: { freq: 'several / day', lead: '4 h', cfr: 8, restore: '2 min' },
      scene: {
        entities: {
          users: users(),
          lb: lb(),
          ...fleet(
            { state: 'hot', tags: [{ text: 'column "price"?', tone: 'red', icon: 'alert' }] },
            { state: 'hot', tags: [{ text: 'column "price"?', tone: 'red', icon: 'alert' }] },
            { sub: 'Catalog API v42', tags: [{ text: 'ok', tone: 'green', icon: 'check' }] },
            ['v41', 'v41', 'v42'],
          ),
          db: { kind: 'db', x: 9.5, y: 9.5, label: 'products table', sub: 'price → price_cents', tags: [{ text: 'renamed', tone: 'amber', icon: 'database' }] },
        },
        links: {
          ...prodLinks({ l1: { fail: 0.6 }, l2: { fail: 0.6 } }),
          d1: link('p1', 'db', { fail: 0.9 }),
          d2: link('p2', 'db', { fail: 0.9 }),
          d3: link('p3', 'db'),
        },
        flows: [
          { route: ['ul', ['l1', 'l2', 'l3']], pick: 'rr', rate: 3, back: true },
          { route: ['d1'], kind: 'fail', rate: 0.8 },
          { route: ['d2'], kind: 'fail', rate: 0.8 },
          { route: ['d3'], kind: 'write', rate: 0.6 },
        ],
      },
    },
    {
      short: 'Feature flags',
      chapter: 'technique',
      title: 'Feature flags: deploy is not release',
      body: [
        'The new search ranking is merged and deployed weeks before launch, switched off. A **feature flag** decides per request who sees it: first the team, then 1% of shoppers, then everyone.',
        'Turning it off is a config change, not a deploy, so a bad launch is undone in seconds. **Deploying** (code on servers) and **releasing** (users see it) become two separate decisions.',
        'Evaluate flags in process from a cached copy of the config, not with a network call per request, and give every flag a safe default for when the flag service is unreachable: usually *off*.',
      ],
      callout: { kind: 'tip', text: 'Flags are debt. Give each one an owner and a removal date, and delete the code path once the rollout is done.' },
      changes: ['+ Flag service', '+ new-ranking: 1% of shoppers', '~ Turn off in seconds, no deploy'],
      metrics: { freq: 'several / day', lead: '2 h', cfr: 5, restore: '< 1 min' },
      scene: {
        entities: {
          users: users(),
          lb: lb(),
          ...fleet({ tags: [{ text: 'flag: 1%', icon: 'flag' }] }, { tags: [{ text: 'flag: 1%', icon: 'flag' }] }, { tags: [{ text: 'flag: 1%', icon: 'flag' }] }, ['v42', 'v42', 'v42']),
          flags: { kind: 'kv', x: 9.5, y: 9.5, label: 'Flag config', sub: 'new-ranking = 1%', state: 'new', tags: [{ text: 'kill switch', icon: 'ban' }] },
        },
        links: {
          ...prodLinks(),
          f1: link('flags', 'p1', { style: 'dashed' }),
          f2: link('flags', 'p2', { style: 'dashed' }),
          f3: link('flags', 'p3', { style: 'dashed' }),
        },
        flows: [
          { route: ['ul', ['l1', 'l2', 'l3']], pick: 'rr', rate: 3, pattern: ['req', 'req', 'req', 'req', 'mine'], back: true },
          { route: ['f2'], kind: 'msg', rate: 0.4 },
        ],
      },
      go: {
        code: `// inRollout puts each user in a stable bucket from 0 to 99, so the same
// user keeps the same answer while the percentage grows.
func inRollout(flag, userID string, percent uint32) bool {
	h := fnv.New32a()
	h.Write([]byte(flag + ":" + userID))
	return h.Sum32()%100 < percent
}

func (s *Server) search(w http.ResponseWriter, r *http.Request) {
	if inRollout("new-ranking", UserID(r), s.flags.Percent("new-ranking")) {
		s.searchRanked(w, r)
		return
	}
	s.searchClassic(w, r)
}`,
        caption: 'Hashing flag and user with `hash/fnv` gives a sticky, evenly spread bucket with no stored state. Raising the percentage only adds users; nobody flips back and forth.',
        lesson: 'l7-deployment-strategies',
      },
    },
    {
      short: 'DORA',
      chapter: 'insight',
      title: 'Measure the delivery itself',
      body: [
        'Four numbers, the **DORA metrics**, describe how well a team delivers: how often it deploys, how long a commit takes to reach production, what share of deploys cause a failure, and how fast service is restored when one does. They are the four numbers above this scene.',
        'DORA\'s research across many organisations keeps finding that speed and stability go together rather than trading off. Small, frequent, reversible changes are both faster *and* safer, which is what this whole story has been doing.',
      ],
      callout: { kind: 'insight', text: 'Track the numbers to find bottlenecks, not to rank teams. A target on deploy count alone just produces empty deploys.' },
      changes: ['~ 1 / month → several / day', '~ Failure rate 40% → 5%', '~ Restore 5 h → under a minute'],
      metrics: { freq: 'several / day', lead: '2 h', cfr: 5, restore: '< 1 min' },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'every push', icon: 'check', tone: 'green' }]),
          registry: registry('catalog:v43'),
          staging: staging({ sub: 'catalog:v43' }),
          users: users(),
          lb: lb(),
          ...fleet({}, {}, {}, ['v43', 'v43', 'v43']),
          monitor: monitor([{ text: 'DORA dashboard', icon: 'gauge' }]),
        },
        links: { ...pipeLinks(), ...prodLinks(), m2: link('p2', 'monitor', { style: 'dashed' }) },
        flows: [pipeline(1.2), serve(3), { route: ['m2'], kind: 'ping', rate: 0.6 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Merge small changes often and test every push on a clean machine. Build one immutable image per commit and promote it unchanged, with config injected per environment. Keep production one click away or fully automatic. Roll out gradually: rolling for simplicity, blue-green for an instant switch back, canaries to limit the blast radius. Make migrations expand-and-contract, release with feature flags, and watch the four DORA numbers.',
        'Canaries and automatic rollback only work if you can see what each version is doing. That is the story **Observability**.',
      ],
      metrics: { freq: 'several / day', lead: '2 h', cfr: 5, restore: '< 1 min' },
      scene: {
        entities: {
          dev: dev(),
          ci: ci([{ text: 'green', icon: 'check', tone: 'green' }]),
          registry: registry('catalog:v43'),
          staging: staging({ sub: 'catalog:v43' }),
          users: users(),
          lb: lb([{ text: 'canary 5%', icon: 'split' }]),
          ...fleet({}, {}, { sub: 'Catalog API v44', tags: [{ text: 'canary', icon: 'flag' }] }, ['v43', 'v43', 'v44']),
          monitor: monitor([{ text: 'v44 healthy', tone: 'green', icon: 'check' }]),
        },
        links: { ...pipeLinks(), ...prodLinks(), m3: link('p3', 'monitor', { style: 'dashed' }) },
        flows: [
          pipeline(1),
          { route: ['ul', ['l1', 'l2', 'l3']], pick: 'weights', weights: [0.475, 0.475, 0.05], rate: 3.5, back: true },
          { route: ['m3'], kind: 'ping', rate: 0.6 },
        ],
      },
    },
  ],
  lessons: ['b6-delivery-cicd', 'b6-delivery-strategies', 'l7-cicd-delivery', 'l7-deployment-strategies', 'l7-deployment-migrations', 'l7-docker-multistage'],
  goTakeaway:
    'Go makes the artifact side simple: `go build` produces one static binary, so a multi-stage Dockerfile can ship it in a tiny image tagged with the commit, and `runtime/debug.ReadBuildInfo` or `-ldflags -X` lets the binary report which commit it is. Read per-environment config from the environment at start-up and fail fast if something is missing. For safe rollouts, serve a readiness endpoint that reports ready only once dependencies are reachable, call `http.Server.Shutdown` on SIGTERM so rolling deploys drain cleanly, and gate new code paths behind flags with sticky percentage buckets.',
  thinking: {
    model: 'Every deploy is a bet. Make each bet small, make it easy to see whether you are losing, and make it cheap to take back. Speed and safety come from the same habits.',
    questions: [
      'What exactly is changing: code, config, schema or data? Data is the part that is hard to undo.',
      'Is the thing we tested byte for byte the thing we are about to run?',
      'Can the old and the new version run side by side against the same database and the same messages?',
      'How many users see the change first, and which number tells us within minutes that it is bad?',
      'How do we go back, how long does it take, and when did we last practise it?',
    ],
    approach: [
      'Merge small changes often, and keep main green on a clean CI runner.',
      'Build one immutable, signed image per commit and promote it unchanged; vary only config.',
      'Make schema changes expand-and-contract so the previous version always keeps working.',
      'Roll out gradually: canary or rolling, with readiness checks and graceful drain.',
      'Compare the new version with the old at the same moment, and roll back automatically on a pre-agreed rule.',
      'Release risky features behind flags, then remove the flag once the rollout is done.',
    ],
    rulesOfThumb: [
      'When a deploy looks bad, roll back first and debug afterwards; roll forward only when going back is impossible.',
      'Every migration must work with both the current and the previous code.',
      'If the pipeline takes more than about ten minutes, people start batching changes again.',
      'Deploy is not release: ship code dark, then turn it on for a few users.',
      'Track the four delivery numbers to find bottlenecks, never to rank teams.',
    ],
    misconceptions: [
      { myth: 'Deploying less often is safer.', reality: 'Rare deploys are big deploys: more changes at once, less practice and a murkier way back. Small, frequent deploys fail less and recover faster.' },
      { myth: 'Rolling back the code undoes the change.', reality: 'It undoes the code, not the data. A destructive migration or a changed message format survives the rollback.' },
    ],
    models: ['reversible-decisions', 'blast-radius', 'short-feedback-loops'],
  },
  modelNote: 'A conceptual model: the four delivery numbers are illustrative, not measurements, rollouts are compressed into single steps, and packets are slowed down so traffic splits can be seen.',
}
