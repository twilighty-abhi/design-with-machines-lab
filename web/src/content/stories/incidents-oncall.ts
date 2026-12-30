import type { SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// Positions are in screen units (sx right, sy down); `at` turns them into board x/y.
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })

// --- scene helpers (local to this story) -----------------------------------
const E: Record<string, SceneEntity> = {
  users: { kind: 'users', ...at(6, -32), count: 8, label: 'Shoppers' },
  lb: { kind: 'lb', ...at(6, -17), label: 'Load balancer' },
  checkout: { kind: 'server', ...at(6, 0), label: 'checkout', sub: 'Go API · v2.13', go: 'http.Server', load: 0.45 },
  db: { kind: 'db', ...at(20, 8), label: 'orders db', load: 0.4 },
  recs: { kind: 'service', ...at(20, -8), label: 'recs-svc', sub: 'recommendations' },
  ci: { kind: 'ci', ...at(20, -24), label: 'Deploy pipeline' },
  monitor: { kind: 'monitor', ...at(-8, -8), label: 'Alerting', sub: 'metrics + rules' },
  tickets: { kind: 'queue', ...at(-22, -16), label: 'Ticket queue', count: 2, capacity: 6 },
  oncall: { kind: 'user', ...at(-10, 12), label: 'On-call engineer' },
  ops: { kind: 'user', ...at(4, 22), label: 'Ops lead', sub: 'hands on keyboard' },
  comms: { kind: 'user', ...at(-20, 26), label: 'Comms lead', sub: 'status + support' },
  status: { kind: 'browser', ...at(-32, 22), label: 'Status page' },
  timeline: { kind: 'log', ...at(-26, 6), label: 'Incident timeline' },
  next: { kind: 'user', ...at(16, 24), label: 'Next on-call', sub: 'takes over at 02:00' },
  review: { kind: 'log', ...at(-26, 6), label: 'Postmortem doc' },
}
const ents = (ids: string[], over: Record<string, Partial<SceneEntity>> = {}) =>
  Object.fromEntries(ids.map((id) => [id, { ...E[id], ...over[id] }]))

const L: Record<string, SceneLink> = {
  ul: { from: 'users', to: 'lb' },
  lc: { from: 'lb', to: 'checkout' },
  cd: { from: 'checkout', to: 'db' },
  cr: { from: 'checkout', to: 'recs' },
  dep: { from: 'ci', to: 'checkout', style: 'dashed', label: 'deploy' },
  scrape: { from: 'monitor', to: 'checkout', style: 'dashed' },
  page: { from: 'monitor', to: 'oncall', label: 'page' },
  ticket: { from: 'monitor', to: 'tickets', style: 'dashed', label: 'ticket' },
  icOps: { from: 'oncall', to: 'ops' },
  icComms: { from: 'oncall', to: 'comms' },
  opsC: { from: 'ops', to: 'checkout', style: 'dashed' },
  pub: { from: 'comms', to: 'status' },
  tl: { from: 'oncall', to: 'timeline', style: 'dashed' },
  hand: { from: 'oncall', to: 'next', label: 'handoff note' },
  pm: { from: 'oncall', to: 'review', style: 'dashed' },
}
const links = (ids: string[], over: Record<string, Partial<SceneLink>> = {}) =>
  Object.fromEntries(ids.map((id) => [id, { ...L[id], ...over[id] }]))

const core = ['users', 'lb', 'checkout', 'db', 'monitor', 'oncall']
const coreLinks = ['ul', 'lc', 'cd', 'scrape', 'page']
const traffic = (rate = 3, extra: Partial<SceneFlow> = {}): SceneFlow[] => [
  { route: ['ul', 'lc'], rate, back: true, ...extra },
  { route: ['cd'], rate: rate * 0.6, back: true },
  { route: ['scrape'], kind: 'ping', bounce: true, rate: 0.5 },
]
const roles = ['ops', 'comms']
const roleLinks = ['icOps', 'icComms']
const roleTalk: SceneFlow[] = [
  { route: ['icOps'], kind: 'msg', rate: 0.6 },
  { route: ['icComms'], kind: 'msg', rate: 0.4 },
]
const icTag = { label: 'Incident commander', tags: [{ text: 'IC: coordinates', tone: 'violet' as const, icon: 'flag' as const }] }

export const story: Story = {
  id: 'incidents-oncall',
  part: 'engineering',
  title: 'Incidents & On-call',
  summary: 'Alerts that page a human, roles in an incident, mitigate before you fix, runbooks, and a blameless review.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'errors', label: 'Checkout errors', unit: 'pct', good: 'low' },
    { id: 'p99', label: 'p99 latency', unit: 'ms', good: 'low' },
    { id: 'burn', label: 'Budget burn rate', unit: 'none', good: 'low' },
    { id: 'pages', label: 'Pages per week', unit: 'count', good: 'low' },
  ],
  legend: ['req', 'res', { kind: 'slow', label: 'slow call' }, 'fail', { kind: 'msg', label: 'page or update' }, { kind: 'ping', label: 'metrics scrape' }, { kind: 'write', label: 'deploy or note' }, { kind: 'mine', label: 'traced request' }],
  goals: [
    { text: 'Why alerts on symptoms beat alerts on causes', step: 1 },
    { text: 'The roles in an incident and why the commander does not debug', step: 3 },
    { text: 'Mitigate first: rollback, feature flag, shed load', step: 4 },
    { text: 'Status updates, runbooks and clean handoffs', step: 5 },
    { text: 'Blameless postmortems with action items that get done', step: 9 },
  ],
  steps: [
    {
      short: 'Alert noise',
      chapter: 'problem',
      title: 'Thirty pages a week, none of them useful',
      body: [
        'Our checkout service is a Go API in front of an orders database. Over two years the team added an alert for every scare: CPU above 80%, disk above 70%, goroutines above 10,000, one replica restarting. The on-call phone buzzes about thirty times a week.',
        'Almost none of those pages meant a shopper was failing to pay. So the on-call learned to glance and swipe. That habit is the real danger: the night a page *does* matter, it looks like all the others.',
      ],
      callout: { kind: 'warn', text: '**Alert fatigue**: when most pages need no action, people stop acting on pages.' },
      metrics: { errors: 0.1, p99: 310, burn: '0.3×', pages: 31 },
      predict: { question: 'One server shows 92% CPU, but every checkout succeeds quickly. Should this wake someone at 3 a.m.?', hint: 'Who is hurt right now?' },
      scene: {
        entities: ents(core, {
          checkout: { load: 0.92, tags: [{ text: 'CPU 92%', tone: 'amber', icon: 'gauge' }] },
          monitor: { state: 'hot', tags: [{ text: '40 cause alerts', tone: 'red', icon: 'alert' }] },
          oncall: { tags: [{ text: 'swiping pages', tone: 'amber', icon: 'ban' }] },
        }),
        links: links(coreLinks),
        flows: [...traffic(), { route: ['page'], kind: 'msg', rate: 2.5 }],
      },
    },
    {
      short: 'Page on SLOs',
      chapter: 'solution',
      title: 'Page on symptoms, ticket the rest',
      body: [
        'The team writes one promise from the shopper\'s side, a **service level objective**: 99.9% of checkout requests succeed within 800 ms, measured over 30 days. The 0.1% that may fail is the **error budget**. A page now means "the budget is burning fast", which is something users feel.',
        'A common shape is a **burn-rate** alert: page when the last hour *and* the last five minutes both burn the budget about 14 times faster than allowed (at that pace 2% of a month\'s budget goes in one hour). A slow burn over days opens a **ticket** for working hours instead. CPU, disk and goroutine counts move to dashboards, where they help explain a symptom rather than announce one.',
      ],
      callout: { kind: 'tip', text: 'The page test: does a human need to act within minutes, and would a user notice if nobody did? If not, it is a ticket or a dashboard.' },
      changes: ['− 38 cause-based pages', '+ SLO: 99.9% under 800 ms', '+ Fast burn → page, slow burn → ticket', '~ Pages 31 → 2 a week'],
      metrics: { errors: 0.1, p99: 310, burn: '0.3×', pages: 2 },
      scene: {
        entities: ents([...core, 'tickets'], {
          checkout: { load: 0.9, tags: [{ text: 'CPU 90%: dashboard', tone: 'gray', icon: 'gauge' }] },
          monitor: { sub: 'SLO burn rate', tags: [{ text: '99.9% < 800 ms', tone: 'green', icon: 'check' }] },
        }),
        links: links([...coreLinks, 'ticket']),
        flows: [...traffic(), { route: ['ticket'], kind: 'msg', rate: 0.4 }],
      },
    },
    {
      short: 'Bad deploy',
      chapter: 'case',
      title: '21:40: a deploy, then a page',
      body: [
        'At 21:40 the pipeline rolls out v2.14. It adds "you may also like" to the checkout response by calling `recs-svc` on the request path. Tonight recs-svc is slow, and the new client has no timeout. Checkout handlers wait, connections pile up, and p99 climbs past four seconds.',
        'At 21:43 the burn-rate alert fires: the budget is burning about sixty times faster than allowed. This time the page is real, and because pages are rare, the on-call engineer takes it seriously at once.',
      ],
      callout: { kind: 'insight', text: 'A rare page carries information. That is what the noise cleanup bought.' },
      changes: ['+ v2.14 deployed at 21:40', '+ Checkout calls recs-svc in the request path', '~ p99 310 ms → 4.2 s', '+ Page at 21:43'],
      metrics: { errors: 6, p99: 4200, burn: '60×', pages: 3 },
      scene: {
        entities: ents([...core, 'recs', 'ci'], {
          checkout: { sub: 'Go API · v2.14', state: 'slow', load: 0.97, tags: [{ text: 'handlers waiting', tone: 'red', icon: 'hourglass' }] },
          recs: { state: 'slow', tags: [{ text: 'p99 6 s', tone: 'amber', icon: 'clock' }] },
          monitor: { sub: 'SLO burn rate', state: 'hot', tags: [{ text: 'burn 60×', tone: 'red', icon: 'alert' }] },
          ci: { tags: [{ text: 'v2.14 at 21:40', icon: 'go' }] },
        }),
        links: links([...coreLinks, 'cr', 'dep'], { ul: { fail: 0.25 } }),
        flows: [
          ...traffic(3),
          { route: ['cr'], kind: 'slow', rate: 1.5, speed: 0.4 },
          { route: ['dep'], kind: 'write', rate: 0.4 },
          { route: ['page'], kind: 'msg', rate: 1 },
        ],
      },
    },
    {
      short: 'Roles',
      chapter: 'technique',
      title: 'Declare it, and give everyone one job',
      body: [
        'The on-call acknowledges the page, sees real user impact on the SLO dashboard and **declares an incident**: severity 2, a dedicated channel, a video call. Declaring early is cheap; you can always downgrade.',
        'Then roles. The **incident commander** (IC) coordinates and decides; they do not debug, because someone has to keep the whole picture. The **ops lead** works the system. The **comms lead** handles customers, support and the status page. In a small team one person may hold two roles, but they are named out loud.',
      ],
      callout: { kind: 'tip', text: 'Without an IC, five engineers debug the same graph and nobody tells support anything.' },
      changes: ['+ Incident declared: SEV-2', '+ Incident commander', '+ Ops lead and comms lead'],
      metrics: { errors: 6, p99: 4200, burn: '60×', pages: 3 },
      scene: {
        entities: ents([...core, 'recs', ...roles], {
          checkout: { sub: 'Go API · v2.14', state: 'slow', load: 0.97 },
          recs: { state: 'slow' },
          monitor: { state: 'hot', tags: [{ text: 'burn 60×', tone: 'red', icon: 'alert' }] },
          oncall: icTag,
          ops: { state: 'new' },
          comms: { state: 'new' },
        }),
        links: links([...coreLinks, 'cr', ...roleLinks], { ul: { fail: 0.25 } }),
        flows: [...traffic(3), { route: ['cr'], kind: 'slow', rate: 1.5, speed: 0.4 }, ...roleTalk],
      },
    },
    {
      short: 'Mitigate',
      chapter: 'solution',
      title: 'Stop the bleeding before you understand it',
      body: [
        'The first question is not "what is the bug?" but "what is the fastest safe thing that makes users hurt less?" The usual menu: **roll back** the last change, **turn off a feature flag**, **shed load** or fail over, add capacity. Most incidents start with a change, so undoing the change is the strongest bet.',
        'The new call sits behind a flag. The ops lead turns `recs_on_checkout` off; every instance picks it up within seconds, faster than a rollback deploy. Errors fall back to normal by 21:52. Nobody knows the root cause yet, and that is fine.',
      ],
      callout: { kind: 'insight', text: 'Mitigation is reversible and fast; diagnosis is slow. Do the reversible thing first.' },
      changes: ['~ Flag recs_on_checkout: on → off', '− Checkout no longer waits on recs-svc', '~ Errors 6% → 0.2%', '~ p99 4.2 s → 420 ms'],
      metrics: { errors: 0.2, p99: 420, burn: '2×', pages: 3 },
      predict: { question: 'The page fires at 21:43 and a deploy went out at 21:40. Do you open the code to find the bug, or do something else first?' },
      scene: {
        entities: ents([...core, 'recs', ...roles], {
          checkout: { sub: 'Go API · v2.14', tags: [{ text: 'flag off', tone: 'green', icon: 'flag' }] },
          recs: { state: 'slow' },
          monitor: { tags: [{ text: 'burn falling', tone: 'green', icon: 'trend' }] },
          oncall: icTag,
          ops: { tags: [{ text: 'flipped the flag', tone: 'green', icon: 'check' }] },
        }),
        links: links([...coreLinks, 'cr', ...roleLinks, 'opsC'], { cr: { style: 'off' } }),
        flows: [...traffic(3), ...roleTalk, { route: ['opsC'], kind: 'req', rate: 0.4 }],
      },
      go: {
        code: `type Flags struct {
	recsOnCheckout atomic.Bool // refreshed from the flag store every few seconds
}

func (s *Server) checkout(w http.ResponseWriter, r *http.Request) {
	order, err := s.placeOrder(r.Context(), r)
	if err != nil {
		s.writeError(w, err)
		return
	}
	if s.flags.recsOnCheckout.Load() {
		ctx, cancel := context.WithTimeout(r.Context(), 150*time.Millisecond)
		defer cancel()
		order.Recs, _ = s.recs.For(ctx, order.UserID) // best effort: never fail checkout
	}
	writeJSON(w, http.StatusOK, order)
}`,
        caption: 'A kill switch is a boolean the handler checks on every request. An atomic makes the read cheap and safe while a background goroutine updates it; the timeout and the ignored error keep an optional feature from taking checkout down.',
        lesson: 'b7-res-bulkheads-degradation',
      },
    },
    {
      short: 'Updates',
      chapter: 'technique',
      title: 'Status updates on a clock',
      body: [
        'While ops works, the comms lead posts updates on a fixed rhythm, every 30 minutes for this severity: what users see, what we are doing, when the next update comes. "Checkout was failing for some customers from 21:40; a fix is in place and we are watching. Next update 22:30." They post on time even when nothing has changed.',
        'The IC keeps a **timeline**: when the deploy went out, when the page fired, who flipped what. It costs a line every few minutes and saves hours when writing the review.',
      ],
      callout: { kind: 'tip', text: 'Silence reads as chaos. A short update with a next-update time calms customers, support and executives alike.' },
      changes: ['+ Status page updates every 30 min', '+ Incident timeline'],
      metrics: { errors: 0.2, p99: 420, burn: '1.2×', pages: 3 },
      scene: {
        entities: ents([...core, ...roles, 'status', 'timeline'], {
          oncall: icTag,
          comms: { tags: [{ text: 'next: 22:30', tone: 'blue', icon: 'clock' }] },
          status: { state: 'new', tags: [{ text: 'investigating', tone: 'amber' }] },
          timeline: { state: 'new' },
        }),
        links: links([...coreLinks, ...roleLinks, 'pub', 'tl']),
        flows: [...traffic(3), ...roleTalk, { route: ['pub'], kind: 'msg', rate: 0.5 }, { route: ['tl'], kind: 'write', rate: 0.5 }],
      },
    },
    {
      short: 'Runbooks',
      chapter: 'technique',
      title: 'Runbooks and safe tools',
      body: [
        'Every page links to a **runbook**: what the alert means, the dashboards to open, the first three checks, and the safe mitigations with exact commands. A good runbook lets a tired engineer who has never touched checkout make the right first move.',
        'Debug tools belong in the runbook too. The service exposes profiles and current flag values on an internal port, behind an admin check, so ops can confirm the flag is off on every instance and grab a goroutine dump without shipping new code.',
      ],
      callout: { kind: 'warn', text: 'Never serve `/debug/pprof` on the public port: profiles leak internals and a CPU profile on demand is a cheap way to load a server.' },
      changes: ['+ Runbook linked from the alert', '+ Admin-only debug listener', '~ Ops checks flags on every instance'],
      metrics: { errors: 0.2, p99: 420, burn: '1×', pages: 3 },
      scene: {
        entities: ents([...core, 'recs', ...roles], {
          checkout: { tags: [{ text: ':6060 internal', tone: 'violet', icon: 'lock' }] },
          monitor: { tags: [{ text: 'runbook linked', tone: 'blue', icon: 'file' }] },
          oncall: icTag,
          ops: { tags: [{ text: 'GET /debug/flags', icon: 'search' }] },
        }),
        links: links([...coreLinks, 'cr', ...roleLinks, 'opsC'], { cr: { style: 'off' }, opsC: { label: 'admin only' } }),
        flows: [...traffic(3), { route: ['opsC'], kind: 'req', rate: 0.6, back: true }, ...roleTalk],
      },
      go: {
        code: `func startDebug(admins Authorizer, addr string) *http.Server {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /debug/pprof/", pprof.Index)
	mux.HandleFunc("GET /debug/pprof/profile", pprof.Profile)
	mux.HandleFunc("GET /debug/flags", showFlags)

	gated := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !admins.IsAdmin(r) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		mux.ServeHTTP(w, r)
	})
	// addr is an internal interface, never the public listener.
	srv := &http.Server{Addr: addr, Handler: gated, ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = srv.ListenAndServe() }()
	return srv
}`,
        caption: 'A separate `http.Server` on an internal address, with its own mux and an admin check in front, keeps `net/http/pprof` and flag inspection away from the public API.',
        lesson: 'l7-debugging-live',
      },
    },
    {
      short: 'Handoff',
      chapter: 'technique',
      title: 'Hand off, do not fade out',
      body: [
        'The service is stable but the incident stays open while the team watches. At 02:00 the IC hands over to the next on-call with a written note: current state, what is mitigated and how (flag off, not a fix), what is still unknown, what would make it worse, and who to wake for recs-svc.',
        'Tired people make bad calls, so rotations are short and handoffs are explicit. A good rotation also pays people back: time off after a rough night, and a follow-up ticket for every page so the same alert does not wake the next person.',
      ],
      callout: { kind: 'tip', text: 'The handoff note is the test: if the next person cannot act from it alone, it is not done.' },
      changes: ['+ Written handoff at 02:00', '~ Incident stays open, monitoring', '~ Flag stays off until the fix ships'],
      metrics: { errors: 0.1, p99: 330, burn: '0.4×', pages: 3 },
      scene: {
        entities: ents([...core, 'timeline', 'next'], {
          oncall: { ...icTag, state: 'off', tags: [{ text: 'off shift', tone: 'gray' }] },
          next: { state: 'new', tags: [{ text: 'IC now', tone: 'violet', icon: 'flag' }] },
          checkout: { tags: [{ text: 'flag off', tone: 'green', icon: 'flag' }] },
        }),
        links: links([...coreLinks, 'tl', 'hand']),
        flows: [...traffic(3), { route: ['hand'], kind: 'write', rate: 0.5 }],
      },
    },
    {
      short: 'Root cause',
      chapter: 'insight',
      title: 'Now, with nobody hurting, ask why',
      body: [
        'The next day the team reads traces and the timeline. There is no single root cause; there are **contributing factors**. The recs client had no timeout. Recs-svc had a cold cache after its own deploy an hour earlier. The canary compared error rates only, and errors stayed low while latency exploded. Checkout called an optional feature in the critical path.',
        'Some things went right too: the alert fired in three minutes, the flag existed, roles were clear. A review that lists only failures teaches people to hide what worked.',
      ],
      callout: { kind: 'insight', text: 'Ask "how did the system let this through?", not "who did this?". Each answer is something you can change.' },
      changes: ['+ Factor: no client timeout', '+ Factor: canary ignored latency', '+ Factor: optional call in critical path', '+ Went well: 3-minute detection'],
      metrics: { errors: 0.1, p99: 320, burn: '0.3×', pages: 3 },
      predict: { question: 'The engineer who wrote v2.14 is worried. Did they cause the outage?', hint: 'How many safety nets did the change slip through?' },
      scene: {
        entities: ents(['users', 'lb', 'checkout', 'db', 'recs', 'ci'], {
          checkout: { tags: [{ text: 'no client timeout', tone: 'red', icon: 'bug' }] },
          recs: { state: 'slow', tags: [{ text: 'cold cache', tone: 'amber', icon: 'clock' }] },
          ci: { tags: [{ text: 'canary: errors only', tone: 'amber', icon: 'alert' }] },
        }),
        links: links(['ul', 'lc', 'cd', 'cr', 'dep']),
        flows: [
          { route: ['ul', 'lc', 'cr'], kind: 'mine', rate: 0.5, speed: 0.6 },
          { route: ['cd'], rate: 1.5, back: true },
        ],
      },
    },
    {
      short: 'Postmortem',
      chapter: 'solution',
      title: 'A blameless review with owned actions',
      body: [
        'The **postmortem** tells the story from the timeline, lists impact (about 3,100 failed checkouts over 12 minutes), the contributing factors, what went well, and **action items**. Each item has one owner, a due date and a ticket: a 150 ms timeout on every outbound call, the canary also compares p99 latency, recommendations move off the critical path, and a runbook line for this flag.',
        'Blameless does not mean nobody is accountable. It means people describe what they saw and did without fear, so the review finds the real factors. The team reviews open action items weekly; a postmortem whose items never ship is just a story.',
      ],
      callout: { kind: 'tip', text: 'Sort actions into prevent, detect sooner and mitigate faster. Most good reviews have at least one of each.' },
      changes: ['+ Postmortem with 5 owned actions', '+ Canary checks p99', '+ 150 ms timeout on recs', '~ Recs loaded after checkout'],
      metrics: { errors: 0.1, p99: 300, burn: '0.3×', pages: 2 },
      scene: {
        entities: ents([...core, 'recs', 'ci', 'review'], {
          checkout: { sub: 'Go API · v2.15', tags: [{ text: '150 ms timeout', tone: 'green', icon: 'timer' }] },
          ci: { tags: [{ text: 'canary: p99 too', tone: 'green', icon: 'check' }] },
          oncall: { label: 'Team', tags: [{ text: '5 actions owned', tone: 'blue', icon: 'list' }] },
          review: { state: 'new', tags: [{ text: 'blameless', tone: 'green', icon: 'heart' }] },
        }),
        links: links([...coreLinks, 'cr', 'dep', 'pm'], { cr: { style: 'dashed' } }),
        flows: [...traffic(3), { route: ['cr'], kind: 'req', rate: 0.8, back: true }, { route: ['pm'], kind: 'write', rate: 0.5 }, { route: ['dep'], kind: 'write', rate: 0.3 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Page only on symptoms users feel, tied to an SLO, and send everything else to tickets and dashboards. When a page fires, declare early and split the roles: a commander who coordinates, an ops lead who acts, a comms lead who talks. Mitigate first with the fastest reversible move, keep a timeline, update on a clock, hand off in writing. Then, calmly, find the contributing factors and ship the actions.',
        'Many of those actions are about catching bad changes before they reach everyone. That is the next story: **CI/CD & Deployments**.',
      ],
      metrics: { errors: 0.1, p99: 300, burn: '0.3×', pages: 2 },
      scene: {
        entities: ents([...core, 'recs', 'tickets'], {
          checkout: { sub: 'Go API · v2.15', tags: [{ text: 'timeouts', tone: 'green', icon: 'timer' }] },
          monitor: { sub: 'SLO burn rate', tags: [{ text: 'quiet', tone: 'green', icon: 'check' }] },
        }),
        links: links([...coreLinks, 'cr', 'ticket'], { cr: { style: 'dashed' } }),
        flows: [...traffic(3), { route: ['cr'], kind: 'req', rate: 0.8, back: true }, { route: ['ticket'], kind: 'msg', rate: 0.3 }],
      },
    },
  ],
  lessons: ['l7-incident-response', 'l7-postmortems', 'b7-obs-alerting', 'l7-reliability-slos', 'b7-ops-error-budgets', 'l7-debugging-live'],
  goTakeaway:
    'In Go, incident readiness is mostly small habits in the code: every outbound call gets a `context.WithTimeout`, optional features sit behind a flag read from an `atomic.Bool` that a background goroutine refreshes, and errors from best-effort calls are logged, not returned. Expose SLO metrics (request count, errors, latency histogram) from middleware, keep `net/http/pprof` and flag inspection on a separate internal `http.Server` with an admin check, and make `log/slog` lines carry the request id and version so the timeline can be rebuilt from logs.',
  modelNote: 'A conceptual model: times, error rates and burn rates are illustrative, the scene compresses a 12-minute incident and a night of monitoring into a few steps, and real burn-rate alerts use several window pairs.',
  thinking: {
    model:
      'An incident is a race against user pain, not a puzzle. Stop the bleeding first with the fastest safe, reversible action, and understand it later when nobody is hurting. Alerts exist to start that race only when users are actually affected.',
    questions: [
      'Are users hurting right now, and how many?',
      'What changed just before it started: a deploy, a flag, a config, a traffic spike?',
      'What is the fastest reversible action that makes users hurt less?',
      'Who is coordinating, who is acting, and who is talking to customers?',
      'When is the next update due, and who needs it?',
      'What would have caught this sooner or made it smaller?',
    ],
    approach: [
      'Acknowledge the page and confirm user impact on the SLO dashboard.',
      'Declare an incident early with a severity and name an incident commander.',
      'Check what changed in the last hour and undo it (rollback, flag off) before debugging.',
      'Post updates on a fixed rhythm and keep a timeline as you go.',
      'Once stable, find contributing factors from traces, logs and the timeline.',
      'Write a blameless postmortem with owned, dated action items and track them to done.',
    ],
    rulesOfThumb: [
      'If it does not need a human within minutes, it is a ticket, not a page.',
      'Most incidents follow a change, so roll back first. The exception is a one-way change such as a destructive migration: there, roll forward with care.',
      'Declaring an incident is cheap and declaring it late is expensive; downgrade freely.',
      'Every page links to a runbook. A page with no clear next step trains people to ignore pages.',
    ],
    misconceptions: [
      { myth: 'More alerts mean better coverage.', reality: 'Noisy alerts get ignored, so the one real page gets missed. Fewer alerts on user-facing symptoms catch more real incidents.' },
      { myth: 'A postmortem finds the person who made the mistake.', reality: 'It finds how the system let an ordinary mistake reach users, and changes the system so the next one does not.' },
    ],
    models: ['reversible-decisions', 'blast-radius', 'what-if-it-fails'],
  },
}
