import type { SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Every entity the story ever uses, at a fixed place, so ids animate between steps.
const base: Record<string, SceneEntity> = {
  devs: { kind: 'users', x: -12, y: 0, count: 8, label: 'team of 8', sub: 'one Go service' },
  brA: { kind: 'log', x: -6, y: -6, label: 'feature/checkout', sub: 'branch' },
  brB: { kind: 'log', x: -6, y: 0, label: 'feature/refunds', sub: 'branch' },
  brC: { kind: 'log', x: -6, y: 6, label: 'feature/search', sub: 'branch' },
  pr: { kind: 'queue', x: -6, y: 0, label: 'review queue', sub: 'small PRs', count: 3, capacity: 8 },
  main: { kind: 'log', x: 2, y: 1, label: 'main', sub: 'the trunk' },
  ci: { kind: 'ci', x: 4, y: -10, label: 'CI', sub: 'build, vet, test' },
  prod: { kind: 'service', x: 9, y: 0, label: 'orders-svc', sub: 'production', go: 'http.Server', load: 0.4 },
  flags: { kind: 'kv', x: 9, y: -10, label: 'flag config', sub: 'on/off per feature' },
  oldpay: { kind: 'service', x: 15, y: -9, label: 'legacy payments', sub: 'old client' },
  newpay: { kind: 'service', x: 15, y: 4, label: 'payments v2', sub: 'new client' },
  monitor: { kind: 'monitor', x: 13, y: 5, label: 'dashboards', sub: 'SLOs, DORA keys' },
  debt: { kind: 'note', x: 1, y: 10, label: 'debt register', sub: 'item, interest, owner' },
  // monorepo vs polyrepo
  mono: { kind: 'region', x: -7, y: 0, w: 10, h: 14, label: 'monorepo: one go.mod' },
  mA: { kind: 'service', x: -11, y: 5, label: 'orders', sub: 'cmd/orders' },
  mB: { kind: 'service', x: -4, y: 5, label: 'billing', sub: 'cmd/billing' },
  mL: { kind: 'service', x: -5, y: -3, label: 'internal/log', sub: 'shared package' },
  poly: { kind: 'region', x: 7, y: 0, w: 10, h: 14, label: 'polyrepo: 3 modules' },
  pA: { kind: 'service', x: 3, y: 5, label: 'orders', sub: 'own repo' },
  pB: { kind: 'service', x: 10, y: 5, label: 'billing', sub: 'own repo' },
  pL: { kind: 'service', x: 9, y: -3, label: 'example.com/log', sub: 'tagged releases' },
}

const allLinks: Record<string, SceneLink> = {
  dA: { from: 'devs', to: 'brA' },
  dB: { from: 'devs', to: 'brB' },
  dC: { from: 'devs', to: 'brC' },
  aM: { from: 'brA', to: 'main' },
  bM: { from: 'brB', to: 'main' },
  cM: { from: 'brC', to: 'main' },
  dP: { from: 'devs', to: 'pr' },
  pM: { from: 'pr', to: 'main', label: 'merge' },
  mC: { from: 'main', to: 'ci' },
  cP: { from: 'ci', to: 'prod', label: 'deploy' },
  fP: { from: 'flags', to: 'prod', style: 'dashed' },
  pO: { from: 'prod', to: 'oldpay' },
  pN: { from: 'prod', to: 'newpay' },
  pMon: { from: 'prod', to: 'monitor', style: 'dashed' },
  monD: { from: 'monitor', to: 'debt', style: 'dashed', label: 'incidents' },
  dPr: { from: 'debt', to: 'pr', style: 'dashed', label: 'paydown PRs' },
  lA: { from: 'mL', to: 'mA', label: 'same commit', via: [[-11, -3]] },
  lB: { from: 'mL', to: 'mB' },
  qA: { from: 'pL', to: 'pA', label: 'v1.9.0', via: [[3, -3]] },
  qB: { from: 'pL', to: 'pB', label: 'v1.4.0' },
}

type Over = Partial<Record<string, Partial<SceneEntity>>>

/** Entities by id, with per-step overrides. */
const ents = (ids: string[], o: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...o[id] }]))

/** Links by id, with per-step overrides. Only links whose ends are present should be listed. */
const links = (ids: string[], o: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...o[id] }]))

const branches = ['brA', 'brB', 'brC']
const branchLinks = ['dA', 'dB', 'dC', 'aM', 'bM', 'cM']
const trunk = ['devs', 'pr', 'main', 'ci', 'prod']
const trunkLinks = ['dP', 'pM', 'mC', 'cP']
const trunkFlows = (rate = 2) => [
  { route: ['dP', 'pM'], kind: 'msg' as const, rate },
  { route: ['mC'], kind: 'ping' as const, rate: 1, bounce: true },
  { route: ['cP'], kind: 'mine' as const, rate: 0.6 },
]
const after = { leadTime: '1 day', deploys: 12, prSize: 150, cfr: 12 }

export const story: Story = {
  id: 'team-delivery',
  part: 'engineering',
  title: 'Trunk-based Delivery & Tech Debt',
  summary: 'Small changes merged daily, monorepo or many repos, and paying down tech debt on purpose instead of by outage.',
  minutes: 9,
  level: 'beginner',
  metrics: [
    { id: 'leadTime', label: 'Lead time', unit: 'none', good: 'low' },
    { id: 'deploys', label: 'Deploys / week', unit: 'count', good: 'high' },
    { id: 'prSize', label: 'Median PR (lines)', unit: 'count', good: 'low' },
    { id: 'cfr', label: 'Change failure rate', unit: 'pct', good: 'low' },
  ],
  legend: [
    { kind: 'write', label: 'commit' },
    { kind: 'heavy', label: 'big-bang merge' },
    { kind: 'msg', label: 'small PR' },
    { kind: 'ping', label: 'CI check' },
    { kind: 'mine', label: 'deploy' },
    { kind: 'req', label: 'user request' },
    { kind: 'fail', label: 'conflict or incident' },
  ],
  goals: [
    { text: 'Why long-lived branches turn merging into a risky event', step: 1 },
    { text: 'Trunk-based development and what it demands', step: 2 },
    { text: 'Ship unfinished work dark, behind a flag', step: 4 },
    { text: 'Replace a big component on trunk with branch by abstraction', step: 5 },
    { text: 'Monorepo or polyrepo, and how Go workspaces fit', step: 7 },
    { text: 'Keep a tech debt register and pay debt down on purpose', step: 10 },
  ],
  steps: [
    {
      short: 'The team',
      chapter: 'setup',
      title: 'Eight people, three long branches',
      body: [
        'A team of eight runs `orders-svc`, a Go service. Each feature lives on its own branch until it is "done": checkout has been on `feature/checkout` for three weeks, refunds for two, search for four. Everything merges into `main` the day before the fortnightly release.',
        'It feels safe. Unfinished code never touches `main`, and each developer works without being disturbed by the others.',
      ],
      callout: { kind: 'tip', text: 'Watch the numbers above the scene: lead time (commit to production), deploys per week, PR size and the share of deploys that cause trouble. Together they tell you how healthy delivery is.' },
      metrics: { leadTime: '12 days', deploys: 0.5, prSize: 1800, cfr: 30 },
      scene: {
        entities: ents(['devs', ...branches, 'main', 'ci', 'prod'], {
          brA: { tags: [{ text: '3 weeks old', icon: 'clock' }] },
          brC: { tags: [{ text: '4 weeks old', tone: 'amber', icon: 'clock' }] },
        }),
        links: links([...branchLinks, 'mC', 'cP']),
        flows: [
          { route: [['dA', 'dB', 'dC']], pick: 'rr', kind: 'write', rate: 3 },
          { route: ['cP'], kind: 'mine', rate: 0.2 },
        ],
      },
    },
    {
      short: 'Merge day',
      chapter: 'problem',
      title: 'Merge day: everything collides at once',
      predict: {
        question: 'Three branches each change a few shared files for three weeks. Why is merging them so much harder than merging three one-day branches?',
        hint: 'Think about how far each branch has drifted from the others, and how many pairs of branches can conflict.',
      },
      body: [
        'On merge day the branches meet for the first time. Refunds renamed a field that checkout now uses in twelve places. Search changed a shared SQL query. Some conflicts show up as red text in git; the worst ones compile fine and **behave** wrong, because two changes that were each correct do not fit together.',
        'The pull requests are 1,800 lines each, so reviewers skim and approve. Integration bugs are found in production, all in the same release, and nobody can tell which change caused which failure. Drift grows with branch age, and the number of pairs that can clash grows with the number of branches.',
      ],
      callout: { kind: 'insight', text: 'Long branches do not remove integration work. They save it up and pay it all at once, with interest, right before a release.' },
      changes: ['+ Three branches merge on the same day', '+ Text conflicts and silent semantic conflicts', '~ 1,800-line PRs get skimmed, not reviewed'],
      metrics: { leadTime: '12 days', deploys: 0.5, prSize: 1800, cfr: 30 },
      scene: {
        entities: ents(['devs', ...branches, 'main', 'ci', 'prod'], {
          brA: { state: 'hot', tags: [{ text: '412 commits behind', tone: 'red', icon: 'alert' }] },
          brB: { state: 'hot' },
          brC: { state: 'hot', tags: [{ text: 'conflicts: 9 files', tone: 'red', icon: 'merge' }] },
          main: { state: 'hot', tags: [{ text: 'release eve', tone: 'amber', icon: 'clock' }] },
          prod: { state: 'slow', tags: [{ text: 'which change broke it?', tone: 'red', icon: 'bug' }] },
        }),
        links: links([...branchLinks, 'mC', 'cP'], { aM: { fail: 0.4 }, cM: { fail: 0.4 } }),
        flows: [
          { route: [['aM', 'bM', 'cM']], pick: 'rr', kind: 'heavy', rate: 1.2, speed: 0.5 },
          { route: ['cP'], kind: 'fail', rate: 0.5 },
        ],
      },
    },
    {
      short: 'Trunk',
      chapter: 'technique',
      title: 'Trunk-based development: integrate every day',
      body: [
        'Turn it around: everyone merges into `main` at least once a day. Branches still exist, but they live for hours, not weeks, and each becomes a pull request that someone reviews the same day. `main` is always releasable, so any commit can go to production.',
        'Conflicts still happen, but they are tiny and fresh: you clash with yesterday\'s change, while its author still remembers why. CI runs on every merge, so a broken integration shows up within minutes and points at one small change.',
        'DORA\'s research, published in *Accelerate* and the yearly State of DevOps reports, found that teams working this way with short-lived branches tend to deliver both faster and more reliably. That is a correlation across many teams, not a guarantee for yours, but it matches what the scene shows.',
      ],
      callout: { kind: 'warn', text: 'Trunk-based development is a commitment, not a git setting. It needs fast CI, quick reviews, and a way to merge work that is not finished yet.' },
      changes: ['− Long-lived feature branches', '+ Branches that live less than a day', '+ CI on every merge to main', '~ main is always releasable'],
      metrics: { leadTime: '3 days', deploys: 4, prSize: 400, cfr: 18 },
      scene: {
        entities: ents([...trunk], {
          pr: { state: 'new', tags: [{ text: 'branches < 1 day', tone: 'green', icon: 'clock' }] },
          main: { tags: [{ text: 'always releasable', tone: 'green', icon: 'check' }] },
        }),
        links: links(trunkLinks),
        flows: trunkFlows(2.5),
      },
    },
    {
      short: 'Small PRs',
      chapter: 'technique',
      title: 'Small pull requests, reviewed fast',
      body: [
        'Daily merging only works if each change is small enough to review properly in a few minutes. Split work by intent: a pure refactor first (no behaviour change, easy to approve), then the new behaviour with its tests, then the clean-up. One concern per PR; tests travel in the same PR as the code they cover.',
        'Review speed matters as much as size. A small PR that waits two days in the queue is a long-lived branch again. Teams that do this well agree on a target, such as a first review within a few working hours, and treat reviewing as real work, not an interruption.',
      ],
      callout: { kind: 'tip', text: 'A good size test: can the reviewer say what the PR does in one sentence? If they need "and", it is probably two PRs.' },
      changes: ['~ Median PR 400 → 150 lines', '+ Refactor, behaviour and clean-up as separate PRs', '+ Review within hours, not days'],
      metrics: { leadTime: '1 day', deploys: 8, prSize: 150, cfr: 14 },
      scene: {
        entities: ents([...trunk], {
          pr: { count: 2, tags: [{ text: '~150 lines each', tone: 'green', icon: 'file' }, { text: 'first review < 4 h', icon: 'timer' }] },
        }),
        links: links(trunkLinks),
        flows: trunkFlows(3),
      },
    },
    {
      short: 'Ship dark',
      chapter: 'technique',
      title: 'Merge unfinished work, switched off',
      body: [
        'The new checkout takes three weeks to build. On trunk it merges in daily slices behind a **feature flag**: the code is deployed but the old path still serves every user. When it is ready, the team turns it on for staff, then 5% of users, then everyone, and turns it off in seconds if errors rise.',
        'This splits **deploy** (code reaches production) from **release** (users see it). Deploys become boring and frequent; releases become a business decision you can undo without a rollback.',
      ],
      callout: { kind: 'warn', text: 'Every flag is a fork in your code. Give each one an owner and a removal date when you add it, or flags become the next layer of tech debt.' },
      changes: ['+ Flag config read at request time', '~ Deploy and release are separate steps', '+ New checkout merged daily, off for users'],
      metrics: after,
      scene: {
        entities: ents([...trunk, 'flags'], {
          flags: { state: 'new', tags: [{ text: 'new-checkout: off', icon: 'flag' }] },
          prod: { tags: [{ text: 'old + new code deployed', icon: 'layers' }] },
        }),
        links: links([...trunkLinks, 'fP']),
        flows: [...trunkFlows(3), { route: ['fP'], kind: 'ping', rate: 0.5 }],
      },
      go: {
        code: `type Flags interface {
	Enabled(ctx context.Context, name string) bool
}

func (s *Server) checkout(w http.ResponseWriter, r *http.Request) {
	if s.flags.Enabled(r.Context(), "new-checkout") {
		s.newCheckout(w, r) // merged daily, dark until switched on
		return
	}
	s.oldCheckout(w, r)
}`,
        caption: 'A small interface keeps the flag source swappable (a config file today, a flag service later) and lets tests force either path.',
        lesson: 'b6-delivery-strategies',
      },
    },
    {
      short: 'Abstraction',
      chapter: 'technique',
      title: 'Branch by abstraction: swap a part on trunk',
      predict: {
        question: 'You must replace the payments client used in 40 places, a two-month job. How can you do it without a long branch and without breaking main for a single day?',
        hint: 'What if the 40 callers did not know which client they were using?',
      },
      body: [
        'Some changes are too big for a flag around one handler, like replacing the payments client. **Branch by abstraction** does it in small, safe merges: (1) add an interface in front of the old client, (2) move the 40 callers onto the interface, one PR at a time, (3) build the new client behind the same interface, (4) switch traffic over with a flag, a slice at a time, (5) delete the old client and, if it no longer earns its keep, the flag.',
        'Every step merges to `main` and every commit is releasable. The "branch" lives in the code, as two implementations of one seam, instead of in git.',
      ],
      callout: { kind: 'insight', text: 'This is also how you pay down a large piece of debt without a risky rewrite: build the seam first, then move across behind it.' },
      changes: ['+ PaymentGateway interface in front of both clients', '+ payments v2 built behind the same seam', '~ Traffic shifts by flag, 5% at a time'],
      metrics: after,
      scene: {
        entities: ents([...trunk, 'flags', 'oldpay', 'newpay'], {
          flags: { tags: [{ text: 'payments-v2: 5%', icon: 'flag' }] },
          prod: { tags: [{ text: 'PaymentGateway', icon: 'split' }] },
          oldpay: { load: 0.7 },
          newpay: { state: 'new', load: 0.1 },
        }),
        links: links([...trunkLinks, 'fP', 'pO', 'pN']),
        flows: [
          ...trunkFlows(2),
          { route: [['pO', 'pN']], pick: 'weights', weights: [0.95, 0.05], rate: 3 },
        ],
      },
      go: {
        code: `// The seam: callers depend on this, not on a concrete client.
type PaymentGateway interface {
	Charge(ctx context.Context, orderID string, cents int64) (chargeID string, err error)
}

type Server struct {
	flags  Flags
	legacy PaymentGateway // the old client, wrapped
	v2     PaymentGateway // the new client, built behind the same seam
}

// gateway picks an implementation per request, so the cut-over is a
// flag change, not a deploy, and going back is just as quick.
func (s *Server) gateway(ctx context.Context) PaymentGateway {
	if s.flags.Enabled(ctx, "payments-v2") {
		return s.v2
	}
	return s.legacy
}`,
        caption: 'Go interfaces are satisfied implicitly, so the old client needs only a thin wrapper to fit the seam. When v2 has taken all traffic, delete `legacy` and the flag.',
        lesson: 'l7-dependency-inversion',
      },
    },
    {
      short: 'Green main',
      chapter: 'tradeoff',
      title: 'The price: main must stay green',
      body: [
        'When everyone merges daily, a broken `main` blocks everyone. So trunk-based teams invest in the pipeline: CI that finishes in about ten minutes (`go vet`, `go test -race ./...`, a build), flaky tests fixed or quarantined the day they flake, and a **merge queue** that tests each PR on top of the ones ahead of it, so two PRs that pass alone cannot break `main` together.',
        'Protect the branch: required checks and at least one review before merge, no direct pushes. Code owners (a `CODEOWNERS` file, which GitHub and GitLab both support) route each PR to the people who know that code. If `main` does break, the rule is **revert first, debug second**: one small commit is cheap to undo.',
      ],
      callout: { kind: 'tip', text: 'Go helps here: `go test` caches results for packages whose inputs did not change, so a CI job that keeps its build cache reruns only what a PR could affect.' },
      changes: ['+ Merge queue in front of main', '+ Required checks and review on main', '+ Revert first, debug second', '~ CI budget: about 10 minutes'],
      metrics: { ...after, deploys: 15, cfr: 10 },
      scene: {
        entities: ents([...trunk], {
          ci: { load: 0.6, tags: [{ text: 'merge queue', icon: 'list' }, { text: '~10 min', tone: 'green', icon: 'timer' }] },
          main: { tags: [{ text: 'protected', icon: 'lock' }] },
          pr: { count: 4 },
        }),
        links: links(trunkLinks),
        flows: [
          { route: ['dP', 'pM'], kind: 'msg', rate: 3 },
          { route: ['mC'], kind: 'ping', rate: 2, bounce: true },
          { route: ['cP'], kind: 'mine', rate: 0.8 },
        ],
      },
    },
    {
      short: 'Mono or poly',
      chapter: 'tradeoff',
      title: 'One repository or many?',
      predict: {
        question: 'The shared logging package needs a breaking change used by every service. How many pull requests and releases does that take in each layout?',
        hint: 'In one layout the library and its callers can change in the same commit. In the other, the library ships a version and each caller upgrades on its own schedule.',
      },
      body: [
        'In a **monorepo** all services and shared code live together. A breaking change to `internal/log` and every caller lands in **one atomic commit**, there is one version of each dependency, and tooling is shared. The costs: CI must avoid testing everything on every change, ownership needs `CODEOWNERS`, and repository access is coarse.',
        'In a **polyrepo** each service has its own repo, pipeline and permissions. Ownership is obvious and pipelines stay small. The costs: a shared library change is a tagged release plus one upgrade PR per service, versions drift apart (here billing is five minor versions behind), and a change that spans repos needs ordering and coordination.',
      ],
      callout: { kind: 'insight', text: 'Neither is "the scalable choice". Monorepos move cost into build tooling; polyrepos move it into coordination between repos. Pick the cost your team is better at paying.' },
      changes: ['+ Monorepo: one commit changes library and callers', '+ Polyrepo: release, then one upgrade per repo', '~ Drift: billing still on log v1.4.0'],
      metrics: { ...after, deploys: 15, cfr: 10 },
      scene: {
        entities: ents(['mono', 'mA', 'mB', 'mL', 'poly', 'pA', 'pB', 'pL'], {
          mL: { tags: [{ text: 'breaking change', tone: 'amber', icon: 'alert' }] },
          pB: { state: 'slow', tags: [{ text: '5 versions behind', tone: 'amber', icon: 'clock' }] },
        }),
        links: links(['lA', 'lB', 'qA', 'qB'], { qB: { style: 'dashed' } }),
        flows: [
          { route: [['lA', 'lB']], pick: 'rr', kind: 'write', rate: 2 },
          { route: ['qA'], kind: 'msg', rate: 1 },
          { route: ['qB'], kind: 'msg', rate: 0.3, speed: 0.5 },
        ],
      },
    },
    {
      short: 'Go modules',
      chapter: 'case',
      title: 'How it looks in Go: modules and workspaces',
      body: [
        'The simplest Go monorepo is **one module**: a single `go.mod` at the root, services under `cmd/`, shared code under `internal/`. Every package sees the same dependency versions and `go test ./...` covers everything. Split into several modules only when parts truly need separate versions or release cycles.',
        'With several modules, in one repo or many, a **workspace** helps when you change a library and its caller together: `go work init ./app ./log` makes both local copies resolve to each other with no `replace` lines in `go.mod`. The workspace design proposal advises against committing `go.work` in repositories whose modules others depend on, and CI should test each module as its users will see it, for example with `GOWORK=off`.',
        'In a polyrepo the library ships a tag and each service runs `go get example.com/log@v1.9.0` when it is ready. Go\'s minimal version selection then uses the highest version any module in the build requires, so a service cannot quietly fall back to an older one.',
      ],
      callout: { kind: 'tip', text: 'Treat a module boundary like a public API: once other modules import it, breaking changes need a new major version (`/v2` in the import path).' },
      changes: ['+ One module: one go.mod, cmd/ and internal/', '+ go.work for local multi-module edits', '~ CI tests each module with GOWORK=off'],
      metrics: { ...after, deploys: 15, cfr: 10 },
      scene: {
        entities: ents(['mono', 'mA', 'mB', 'mL', 'poly', 'pA', 'pB', 'pL'], {
          mL: { tags: [{ text: 'go test ./...', tone: 'green', icon: 'check' }] },
          pL: { tags: [{ text: 'go.work (local only)', icon: 'go' }] },
          pB: { tags: [{ text: 'go get log@v1.9.0', icon: 'refresh' }] },
        }),
        links: links(['lA', 'lB', 'qA', 'qB'], { qB: { label: 'v1.9.0' } }),
        flows: [
          { route: [['lA', 'lB']], pick: 'rr', kind: 'write', rate: 2 },
          { route: [['qA', 'qB']], pick: 'rr', kind: 'msg', rate: 1.5 },
        ],
      },
    },
    {
      short: 'Debt bites',
      chapter: 'problem',
      title: 'Tech debt, paid by outage',
      predict: {
        question: 'A flag added two years ago is still in the code. Nobody remembers what its "off" path does. What could go wrong?',
        hint: 'Code that has not run in production for two years has also not been tested against two years of changes.',
      },
      body: [
        'A year later, delivery is fast, but shortcuts have piled up: forty flags nobody removed, the legacy payments client still wired in "just in case", a hand-rolled retry loop with no backoff. Each was a reasonable trade at the time. That is **tech debt**: you borrowed speed and now pay interest on every change near it.',
        'Then the bill arrives the expensive way. A config clean-up flips an old flag, traffic falls onto a code path that has not run in two years, and orders fail for forty minutes. Debt that nobody tracks gets paid at the worst possible moment.',
      ],
      callout: { kind: 'insight', text: 'Debt is not bad code by definition. Deliberate, recorded debt is a tool. Hidden debt is a risk you have not priced.' },
      changes: ['+ 40 stale flags, 1 dead client, 1 bad retry loop', '+ Old flag flipped: dead path runs', '~ 40-minute incident'],
      metrics: { ...after, deploys: 15, cfr: 16 },
      scene: {
        entities: ents([...trunk, 'flags', 'oldpay', 'monitor'], {
          flags: { state: 'hot', tags: [{ text: '40 flags, 31 stale', tone: 'red', icon: 'flag' }] },
          prod: { state: 'hot', tags: [{ text: 'orders failing', tone: 'red', icon: 'alert' }] },
          oldpay: { state: 'slow', tags: [{ text: 'unused for 2 years', tone: 'amber', icon: 'clock' }] },
          monitor: { tags: [{ text: 'error rate 14%', tone: 'red', icon: 'activity' }] },
        }),
        links: links([...trunkLinks, 'fP', 'pO', 'pMon'], { pO: { fail: 0.6 } }),
        flows: [
          { route: ['dP', 'pM'], kind: 'msg', rate: 2 },
          { route: ['pO'], kind: 'req', rate: 3 },
          { route: ['pMon'], kind: 'fail', rate: 1 },
        ],
      },
    },
    {
      short: 'Register',
      chapter: 'technique',
      title: 'Write the debt down: a register',
      body: [
        'Keep a **tech debt register**: one short entry per item with where it is, what it costs to carry (the interest: incidents, hours lost, changes it slows down, security exposure), what it costs to fix, the risk if it stays, and an owner. Incidents and postmortems feed it; so does every "we\'ll fix it later" in a PR.',
        'Rank by interest, not by how ugly the code is. A messy package nobody touches costs almost nothing; a small hack in the checkout path that every change trips over costs every week. Martin Fowler\'s debt quadrant is a handy label: debt is deliberate or accidental, and prudent or reckless.',
      ],
      callout: { kind: 'tip', text: 'Make debt visible where decisions are made: review the top of the register in planning, and put its biggest items into the roadmap as real work with real estimates.' },
      changes: ['+ Debt register: item, interest, fix cost, owner', '+ Postmortems and PRs add entries', '~ Ranked by interest paid, not by ugliness'],
      metrics: { ...after, deploys: 15, cfr: 16 },
      scene: {
        entities: ents([...trunk, 'monitor', 'debt'], {
          debt: { state: 'new', tags: [{ text: '1. stale flags: high', tone: 'red', icon: 'list' }, { text: '2. retry loop: medium', tone: 'amber', icon: 'list' }] },
          monitor: { tags: [{ text: 'postmortem', icon: 'file' }] },
        }),
        links: links([...trunkLinks, 'pMon', 'monD']),
        flows: [
          ...trunkFlows(2),
          { route: ['pMon', 'monD'], kind: 'write', rate: 0.6 },
        ],
      },
    },
    {
      short: 'Pay it down',
      chapter: 'technique',
      title: 'Pay it down on purpose, and keep it paid',
      body: [
        'Pay down continuously instead of in a heroic "clean-up quarter": reserve a steady slice of each cycle for the top of the register (many teams pick something like 10–20%; the right share depends on how much interest you are paying), and leave code a little better whenever a feature passes through it. Large items use the same safe moves as features: branch by abstraction, a strangler fig, small PRs.',
        'Then stop the debt from coming back with **fitness functions**: automated checks in CI that encode a decision. A test fails when a flag outlives its removal date; another fails if anything imports the deleted payments package. Watch the DORA keys (deploy frequency, lead time, change failure rate, time to restore) on a dashboard to see whether the work is paying off.',
      ],
      callout: { kind: 'warn', text: 'A date-based test can turn CI red for someone who never touched that flag. Many teams warn two weeks early, or run the check nightly and open a ticket for the owner instead of failing every PR.' },
      changes: ['+ Steady share of each cycle for paydown', '+ Flags expire: CI checks removal dates', '− Legacy payments client deleted', '~ Change failure rate 16% → 8%'],
      metrics: { leadTime: '6 hours', deploys: 25, prSize: 140, cfr: 8 },
      scene: {
        entities: ents([...trunk, 'flags', 'monitor', 'debt'], {
          flags: { tags: [{ text: '9 flags, all dated', tone: 'green', icon: 'flag' }] },
          ci: { tags: [{ text: 'fitness checks', tone: 'green', icon: 'shield' }] },
          debt: { tags: [{ text: '1. retry loop: in progress', icon: 'refresh' }] },
          monitor: { tags: [{ text: 'DORA keys trending up', tone: 'green', icon: 'trend' }] },
        }),
        links: links([...trunkLinks, 'fP', 'pMon', 'monD', 'dPr']),
        flows: [
          ...trunkFlows(2.5),
          { route: ['dPr', 'pM'], kind: 'msg', rate: 0.8 },
          { route: ['pMon'], kind: 'ping', rate: 0.6 },
        ],
      },
      go: {
        code: `type Flag struct {
	Name    string
	Owner   string
	Expires time.Time // remove the flag, or renew it with a reason
}

var flags = []Flag{
	{Name: "new-checkout", Owner: "team-orders", Expires: time.Date(2027, 3, 1, 0, 0, 0, 0, time.UTC)},
	{Name: "payments-v2", Owner: "team-payments", Expires: time.Date(2027, 2, 1, 0, 0, 0, 0, time.UTC)},
}

func TestFlagsHaveNotExpired(t *testing.T) {
	for _, f := range flags {
		if time.Now().After(f.Expires) {
			t.Errorf("flag %q (owner %s) expired on %s",
				f.Name, f.Owner, f.Expires.Format(time.DateOnly))
		}
	}
}`,
        caption: 'A fitness function as a plain Go test: the flag list is data, and the decision "flags are temporary" is enforced by CI instead of by memory.',
        lesson: 'b2-evo-fitness-functions',
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Small, often, and on purpose',
      body: [
        'Long-lived branches save integration pain up for merge day. Trunk-based development pays it daily in small amounts: short branches, small PRs reviewed within hours, unfinished work merged dark behind flags, and big replacements done by branch by abstraction. In return the team must keep `main` green with fast CI, a merge queue and a revert-first habit.',
        'Monorepo or polyrepo is a choice of which cost to pay: build tooling or cross-repo coordination; in Go, start with one module and use workspaces only for local multi-module work. Tech debt is borrowed speed: write it in a register, rank it by interest, pay it steadily, and let CI keep it paid. To see how those daily merges reach users safely, continue with **CI/CD & Deployments**.',
      ],
      metrics: { leadTime: '6 hours', deploys: 25, prSize: 140, cfr: 8 },
      scene: {
        entities: ents([...trunk, 'flags', 'monitor', 'debt']),
        links: links([...trunkLinks, 'fP', 'pMon', 'monD', 'dPr']),
        flows: [...trunkFlows(2.5), { route: ['pMon'], kind: 'ping', rate: 0.5 }],
      },
    },
  ],
  lessons: ['b6-delivery-cicd', 'l7-cicd-pipeline', 'l7-dependency-inversion', 'l3-deps-workspaces-tools', 'b2-evo-strangler-fig', 'b2-evo-fitness-functions'],
  goTakeaway:
    'Go makes trunk-based work cheap. Implicit interfaces let you put a seam in front of any concrete type with a few lines, which is all branch by abstraction needs. `go vet` and `go test -race ./...` with the build cache give fast, trustworthy CI, and ordinary tests double as fitness functions that enforce team decisions, like flag removal dates. For repository layout, start with one module (`cmd/` for binaries, `internal/` for shared code), split modules only when parts need their own versions, and use `go work` for local multi-module edits while CI tests each module as its users see it.',
  thinking: {
    model: 'Integration pain grows with the time between merges, so make merges small and frequent. Debt is borrowed time: borrow on purpose, write it down, and pay it before it pays you back as an incident.',
    questions: [
      'How long does a change wait between the first commit and production, and where does it wait?',
      'How big is a typical PR, and can a reviewer explain it in one sentence?',
      'How do we merge work that is not finished without exposing it to users?',
      'If main breaks right now, how fast can we revert and who is blocked meanwhile?',
      'Which piece of debt costs us the most each week, and who owns it?',
    ],
    approach: [
      'Measure the four DORA keys first so you know where delivery hurts.',
      'Shorten branch life: merge daily, behind flags when the work is unfinished.',
      'Cut PRs by intent (refactor, behaviour, clean-up) and set a review-time target.',
      'Invest in CI speed, a merge queue and a revert-first habit before asking everyone to merge daily.',
      'Record debt as it is created, rank it by interest, and reserve steady capacity to pay it.',
      'Encode decisions you never want to revisit as fitness functions in CI.',
    ],
    rulesOfThumb: [
      'A branch older than a couple of days is a merge problem in waiting.',
      'If a PR takes longer than about fifteen minutes to review well, split it.',
      'Every flag gets an owner and a removal date on the day it is created.',
      'Rank debt by the interest it charges, not by how ugly it looks.',
      'Start a Go repo as one module; split only when parts truly need separate versions.',
    ],
    misconceptions: [
      { myth: 'Long-lived branches keep main safer.', reality: 'They hide integration problems until merge day, when they arrive together and are hardest to untangle. Small daily merges surface them early and one at a time.' },
      { myth: 'Monorepos are for giant companies; small teams should use many repos.', reality: 'A small team often benefits most from one repo with atomic changes and one set of tools. The deciding cost is build tooling versus cross-repo coordination, not company size.' },
      { myth: 'Tech debt should be paid off in a dedicated clean-up project.', reality: 'Big clean-up projects compete with features and often stall. A steady share of every cycle, aimed at the highest-interest items, keeps debt under control.' },
    ],
    models: ['short-feedback-loops', 'reversible-decisions', 'blast-radius'],
  },
  modelNote: 'A conceptual model: team size, branch ages, PR sizes, deploy counts, lead times and failure rates are illustrative round numbers, not benchmarks. The scene shows commits, PRs and deploys as packets; real pipelines have more stages. example.com/log is a placeholder module path.',
}
