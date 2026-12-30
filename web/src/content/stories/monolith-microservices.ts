import type { Scene, SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// An online learning platform: courses, enrolments, billing and video.
type Tags = SceneEntity['tags']
const learners = (): SceneEntity => ({ kind: 'users', x: 0.5, y: -12.5, count: 8, label: 'Learners' })
const lb = (): SceneEntity => ({ kind: 'lb', x: 6, y: -6, label: 'Load balancer' })
const gw = (tags?: Tags): SceneEntity => ({ kind: 'gateway', x: 6, y: -6, label: 'API gateway', sub: 'routes by path', tags })
const mono = (x: number, load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: x * 0.75 - 3, y: x * 0.75 + 3, label: 'Monolith', sub: 'one Go binary, 4 copies', go: 'package main', load, ...extra,
})
const sharedDb = (x: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: x * 0.75 - 12, y: x * 0.75 + 12, label: 'Postgres', sub: 'one shared schema', load: 0.5, ...extra,
})

// The four services and their stores.
// service slots along one screen row (u = x + y), databases one row below
const X = { courses: -6.75, enrol: -2.25, billing: 2.25, video: 6.75 }
const service = (id: keyof typeof X, label: string, sub: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: X[id] - 2, y: X[id] + 2, label, sub, go: 'http.Server', load: 0.4, ...extra,
})
type SvcOpts = Partial<Record<'courses' | 'enrol' | 'billing' | 'video' | 'cdb' | 'edb' | 'bdb' | 'vstore', Partial<SceneEntity>>>
const services = (o: SvcOpts = {}, only: (keyof typeof X)[] = ['courses', 'enrol', 'billing', 'video']): Scene['entities'] => {
  const all: Scene['entities'] = {
    courses: service('courses', 'courses', 'catalog, lessons', o.courses),
    enrol: service('enrol', 'enrolment', 'who takes what', o.enrol),
    billing: service('billing', 'billing', 'invoices, refunds', o.billing),
    video: service('video', 'video', 'upload, transcode', o.video),
    cdb: { kind: 'db', x: X.courses - 10.5, y: X.courses + 10.5, label: 'courses db', ...o.cdb },
    edb: { kind: 'db', x: X.enrol - 10.5, y: X.enrol + 10.5, label: 'enrolment db', ...o.edb },
    bdb: { kind: 'db', x: X.billing - 10.5, y: X.billing + 10.5, label: 'billing db', ...o.bdb },
    vstore: { kind: 'storage', x: X.video - 10.5, y: X.video + 10.5, label: 'video store', sub: 'object storage', ...o.vstore },
  }
  const pairs: Record<string, string> = { courses: 'cdb', enrol: 'edb', billing: 'bdb', video: 'vstore' }
  const keep = new Set(only.flatMap((s) => [s, pairs[s]]))
  return Object.fromEntries(Object.entries(all).filter(([k]) => keep.has(k)))
}
const svcLinks = (only: (keyof typeof X)[] = ['courses', 'enrol', 'billing', 'video'], extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => {
  const l: Record<string, SceneLink> = { ug: { from: 'users', to: 'gw' } }
  const store: Record<string, string> = { courses: 'cdb', enrol: 'edb', billing: 'bdb', video: 'vstore' }
  for (const s of only) {
    l[`g-${s}`] = { from: 'gw', to: s, ...extra[`g-${s}`] }
    l[`d-${s}`] = { from: s, to: store[s], ...extra[`d-${s}`] }
  }
  return l
}
const svcFlows = (only: (keyof typeof X)[] = ['courses', 'enrol', 'billing', 'video'], rate = 3): SceneFlow[] => [
  { route: ['ug', only.map((s) => `g-${s}`)], pick: 'rr', rate, back: true },
  ...only.map((s) => ({ route: [`d-${s}`], rate: 0.7, back: true })),
]

const monoLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ul: { from: 'users', to: 'lb' },
  lm: { from: 'lb', to: 'mono', ...extra.lm },
  md: { from: 'mono', to: 'db', ...extra.md },
})
const monoFlows = (rate = 3, pattern?: ('req' | 'heavy')[]): SceneFlow[] => [
  { route: ['ul', 'lm'], rate, back: true, ...(pattern ? { pattern } : {}) },
  { route: ['md'], rate: rate / 2, back: true },
]

const full = (o: SvcOpts = {}, gwTags?: Tags): Scene => ({
  entities: { users: learners(), gw: gw(gwTags), ...services(o) },
  links: { ...svcLinks(), ec: { from: 'enrol', to: 'courses' }, eb: { from: 'enrol', to: 'billing' } },
  flows: svcFlows(),
})

export const story: Story = {
  id: 'monolith-microservices',
  part: 'architecture',
  title: 'Monolith vs Microservices',
  summary: 'One deployable or many: what splitting buys, what it costs, and the modular monolith in between.',
  minutes: 12,
  level: 'intermediate',
  metrics: [
    { id: 'deploys', label: 'Deploys per week', unit: 'count', good: 'high' },
    { id: 'p95', label: 'Page p95', unit: 'ms', good: 'low' },
    { id: 'hops', label: 'Network hops per page', unit: 'count', good: 'low' },
    { id: 'blast', label: 'Blast radius of a bug', unit: 'none' },
  ],
  legend: ['req', 'res', { kind: 'heavy', label: 'transcoding job' }, { kind: 'msg', label: 'event' }, { kind: 'write', label: 'copied row (CDC)' }, 'fail'],
  goals: [
    { text: 'What a monolith is good at, and where it starts to hurt', step: 1 },
    { text: 'The modular monolith as a first step', step: 2 },
    { text: 'Strangler fig migration and database per service', step: 3 },
    { text: 'Moving a service\'s data safely: backfill, CDC, shadow reads', step: 4 },
    { text: 'What the network costs: latency, partial failure, N+1', step: 6 },
    { text: 'The distributed monolith and contract tests', step: 9 },
    { text: 'Conway\'s law, the paved road and choosing between the two', step: 10 },
  ],
  steps: [
    {
      short: 'One binary',
      chapter: 'setup',
      title: 'One binary, one database',
      body: [
        'Our learning platform is a **monolith**: one Go module, one binary with courses, enrolment, billing and video inside, four copies behind a load balancer and one Postgres database.',
        'For a small team this is excellent. A call between features is a function call: nanoseconds, never lost. One `go build` ships everything. Enrolling and charging happen in one database transaction. A stack trace shows the whole story.',
      ],
      callout: { kind: 'insight', text: 'Plenty of large, successful products run on a monolith. It is a good default, not a beginner\'s mistake.' },
      metrics: { deploys: 10, p95: 120, hops: 0, blast: 'whole site' },
      scene: {
        entities: { users: learners(), lb: lb(), mono: mono(0, 0.45, { tags: [{ text: 'courses · enrolment', icon: 'box' }, { text: 'billing · video', icon: 'box' }] }), db: sharedDb(0) },
        links: monoLinks(),
        flows: monoFlows(),
      },
    },
    {
      short: 'Growing pains',
      chapter: 'problem',
      title: 'Forty engineers, one release',
      predict: { question: 'A background goroutine in the reports code panics and nothing recovers it. What happens to learners paying for a course at that moment?', hint: 'Reports and billing are packages in the same process.' },
      body: [
        'Three years on, forty engineers in five teams change the same binary. Everything ships in one weekly release, so one team\'s half-finished change holds up everyone else\'s.',
        'Video transcoding eats CPU and slows checkout on the same machines; to give it more cores, you scale every copy of everything. And when a background goroutine in the reports code panics, the whole process dies, billing included. In Go, an unrecovered panic in any goroutine crashes the program.',
      ],
      callout: { kind: 'warn', text: 'Most monolith pain is about people and coupling: teams waiting on each other, and one team\'s bug becoming everyone\'s outage.' },
      changes: ['~ 5 teams share one weekly release', '+ Transcoding competes with page requests', '− Panic in reports crashes the process'],
      metrics: { deploys: 1, p95: 450, hops: 0, blast: 'whole site' },
      scene: {
        entities: {
          users: learners(),
          lb: lb(),
          mono: mono(0, 0.95, { state: 'hot', tags: [{ text: 'transcoding 70% CPU', tone: 'red', icon: 'gauge' }, { text: 'panic: reports', tone: 'red', icon: 'bug' }] }),
          db: sharedDb(0),
        },
        links: monoLinks({ lm: { fail: 0.2 } }),
        flows: monoFlows(3, ['req', 'req', 'heavy']),
      },
    },
    {
      short: 'Modular first',
      chapter: 'technique',
      title: 'Draw the lines inside first',
      body: [
        'Before splitting anything over a network, split the code. A **modular monolith** is still one deployable, but each module owns its tables and exposes a small interface. Nobody reaches into another module\'s internals or tables.',
        'This is cheap and reversible, and it tests your boundaries. If two modules constantly need each other\'s data, the line is in the wrong place, and you found out without paying for a network.',
      ],
      callout: { kind: 'tip', text: '`internal/` keeps packages private to the module, not to each other. Enforce module rules with a check in CI, for example a test that fails if enrolment imports billing\'s storage package.' },
      changes: ['+ Modules with explicit interfaces', '+ Each module owns its tables', '~ Still one binary, one deploy'],
      metrics: { deploys: 2, p95: 450, hops: 0, blast: 'whole site' },
      scene: {
        entities: {
          users: learners(),
          lb: lb(),
          mono: mono(0, 0.9, { state: 'hot', sub: 'modular, one binary', tags: [{ text: '4 modules', icon: 'layers' }, { text: 'transcoding 70% CPU', tone: 'amber', icon: 'gauge' }] }),
          db: sharedDb(0, { sub: 'one schema per module' }),
        },
        links: monoLinks(),
        flows: monoFlows(3, ['req', 'req', 'heavy']),
      },
      go: {
        code: `// One module, one binary, strict internal boundaries:
//
//	cmd/platform/main.go   wires the modules together
//	internal/courses/      owns the courses tables
//	internal/enrolment/    uses billing.Service, never billing's tables
//	internal/billing/      owns invoices and payments
package billing

import "context"

type ReceiptID string

// Service is the only door into billing.
type Service interface {
	Charge(ctx context.Context, learnerID string, cents int64) (ReceiptID, error)
	Refund(ctx context.Context, id ReceiptID) error
}`,
        caption: 'A module boundary in Go is a package with a small exported interface. Later, the same interface can be implemented by an HTTP or gRPC client without changing its callers.',
        lesson: 'l3-project-layout',
      },
    },
    {
      short: 'Strangler',
      chapter: 'solution',
      title: 'Split out what needs to be different',
      body: [
        'Video is the obvious first service: it needs different machines (CPU-heavy transcoding), scales on its own schedule and changes for its own reasons. Put a gateway in front, build a new video service with its own storage, and route only `/videos/` to it. Everything else still goes to the monolith.',
        'This is the **strangler fig** pattern: grow the new system around the old one, one capability at a time, each step shippable and reversible.',
      ],
      callout: { kind: 'warn', text: 'Avoid the big-bang rewrite. Moving one route at a time keeps the product shipping while the architecture changes.' },
      changes: ['+ Gateway in front of the monolith', '+ Video service with its own store', '~ /videos/ → new service', '~ Page p95 450 → 130 ms'],
      metrics: { deploys: 8, p95: 130, hops: 1, blast: 'site or video' },
      scene: {
        entities: {
          users: learners(),
          gw: gw([{ text: '/videos/ → video', icon: 'split' }]),
          mono: mono(-6, 0.45, { tags: [{ text: 'courses · enrolment', icon: 'box' }, { text: 'billing', icon: 'box' }] }),
          db: sharedDb(-6),
          video: { kind: 'service', x: 4.75, y: 8.75, label: 'video', sub: 'upload, transcode', go: 'http.Server', load: 0.7, state: 'new' },
          vstore: { kind: 'storage', x: -3.75, y: 17.25, label: 'video store', sub: 'object storage' },
        },
        links: {
          ug: { from: 'users', to: 'gw' },
          gm: { from: 'gw', to: 'mono' },
          gv: { from: 'gw', to: 'video' },
          md: { from: 'mono', to: 'db' },
          vs: { from: 'video', to: 'vstore' },
        },
        flows: [
          { route: ['ug', ['gm', 'gv']], pick: 'weights', weights: [0.75, 0.25], rate: 3, back: true },
          { route: ['md'], rate: 1.2, back: true },
          { route: ['vs'], rate: 0.6, kind: 'heavy' },
        ],
      },
      go: {
        code: `legacy := httputil.NewSingleHostReverseProxy(monolithURL)
video := httputil.NewSingleHostReverseProxy(videoURL)

mux := http.NewServeMux()
mux.Handle("/videos/", video) // moved: the new service
mux.Handle("/", legacy)       // everything else: still the monolith
log.Fatal(http.ListenAndServe(":8080", mux))`,
        caption: 'A strangler gateway in a few lines: `ServeMux` picks the most specific pattern, so each route you move is one more `Handle` line, and rolling back is deleting it.',
        lesson: 'b2-evo-strangler-fig',
      },
    },
    {
      short: 'Move data',
      chapter: 'case',
      title: 'Case: billing\'s tables have to move',
      body: [
        'Billing is next, and routing is the easy part. Its invoices and payments tables live in the shared Postgres, and the monolith still writes them. Moving them in one night means a long freeze and no way back.',
        'So move the data in reversible stages. **Backfill** existing rows into billing\'s own database and keep it in sync with **change data capture** (CDC) from the shared database\'s log. Run **shadow reads** on both copies and compare. Then flip writes to billing, which becomes the owner; the monolith now calls billing\'s API, and the old tables are dropped weeks later.',
      ],
      callout: { kind: 'tip', text: 'Moving traffic is a config change you can undo in seconds. Moving the **system of record** is the risky part: know how to switch back at each stage, and compare the data before every flip.' },
      changes: ['+ billing service and billing db', '+ Backfill, then CDC sync from Postgres', '~ Shadow reads compared before cutover', '~ Writes flip to billing last'],
      metrics: { deploys: 10, p95: 130, hops: 1, blast: 'site or one service' },
      scene: {
        entities: {
          users: learners(),
          gw: gw([{ text: '/billing/ → billing', icon: 'split' }]),
          mono: mono(-6, 0.45, { tags: [{ text: 'courses · enrolment', icon: 'box' }] }),
          db: sharedDb(-6, { tags: [{ text: 'old billing tables', tone: 'amber', icon: 'database' }] }),
          billing: { kind: 'service', x: 0.25, y: 4.25, label: 'billing', sub: 'invoices, refunds', go: 'http.Server', load: 0.4, state: 'new' },
          bdb: { kind: 'db', x: -8.75, y: 13.25, label: 'billing db', state: 'new', tags: [{ text: 'shadow reads match', tone: 'green', icon: 'check' }] },
          video: { kind: 'service', x: 4.75, y: 8.75, label: 'video', sub: 'upload, transcode', go: 'http.Server', load: 0.5 },
          vstore: { kind: 'storage', x: -3.75, y: 17.25, label: 'video store', sub: 'object storage' },
        },
        links: {
          ug: { from: 'users', to: 'gw' },
          gm: { from: 'gw', to: 'mono' },
          gb: { from: 'gw', to: 'billing' },
          gv: { from: 'gw', to: 'video' },
          md: { from: 'mono', to: 'db' },
          bb: { from: 'billing', to: 'bdb' },
          vs: { from: 'video', to: 'vstore' },
          cdc: { from: 'db', to: 'bdb', style: 'dashed', label: 'CDC' },
        },
        flows: [
          { route: ['ug', ['gm', 'gb', 'gv']], pick: 'weights', weights: [0.6, 0.15, 0.25], rate: 3, back: true },
          { route: ['md'], rate: 1.2, back: true },
          { route: ['bb'], rate: 0.6, back: true },
          { route: ['vs'], rate: 0.5, kind: 'heavy' },
          { route: ['cdc'], rate: 0.8, kind: 'write' },
        ],
      },
    },
    {
      short: 'Own data',
      chapter: 'technique',
      title: 'Each service owns its data',
      body: [
        'Courses and enrolment follow billing out the same way, each service owned by one team. If they still shared one schema, a column rename by one team could break three others, and every deploy would need coordination.',
        'So each service gets its **own database**, and nobody else reads or writes it. Enrolment needs to know whether an invoice is paid? It asks billing\'s API, or listens to billing\'s events.',
      ],
      callout: { kind: 'insight', text: 'Database per service is what makes independent deploys real. The price: no joins and no transactions across services. Multi-step work becomes a saga (see the Sagas story).' },
      changes: ['+ courses, enrolment, billing services', '+ One database per service', '− Cross-service joins and transactions'],
      metrics: { deploys: 20, p95: 140, hops: 1, blast: 'one service' },
      scene: full({ cdb: { state: 'new' }, edb: { state: 'new' }, bdb: { state: 'new' } }),
    },
    {
      short: 'Network cost',
      chapter: 'tradeoff',
      title: 'Now the network is in the middle',
      predict: { question: 'The "My learning" page needs four services, and each is up 99.9% of the time. Roughly how often is the page fully up?', hint: 'The page works only when all four work at once.' },
      body: [
        'The "My learning" page now needs the gateway, enrolment, courses and billing. Each hop adds latency, a function call of nanoseconds became a network call of around a millisecond, and each hop can be slow or fail on its own. Here billing times out.',
        'Availability multiplies too: a page that needs four services at 99.9% each is up about 0.999⁴ ≈ 99.6%. You need timeouts, retries, tracing and good dashboards just to stay where the monolith started.',
        'Every hop is also new attack surface. Calls that stayed inside one process now cross the network, so services must authenticate each other, typically with a service identity and mutual TLS, and check permissions on every call.',
      ],
      callout: { kind: 'warn', text: 'A function call never fails halfway. A network call can: slowly, partially, and after the other side already did the work.' },
      changes: ['+ 4 network hops per page', '− billing call times out', '~ Page p95 140 → 260 ms'],
      metrics: { deploys: 20, p95: 260, hops: 4, blast: 'one service' },
      scene: {
        ...full({ billing: { state: 'slow', tags: [{ text: 'timeouts', tone: 'amber', icon: 'clock' }] } }),
        links: { ...svcLinks(), ec: { from: 'enrol', to: 'courses' }, eb: { from: 'enrol', to: 'billing', fail: 0.4 } },
        flows: [...svcFlows(), { route: ['ec'], rate: 1, back: true }, { route: ['eb'], rate: 1, back: true }],
      },
    },
    {
      short: 'N+1 calls',
      chapter: 'problem',
      title: 'The join that became thirty calls',
      predict: { question: 'A learner is enrolled in 30 courses, and enrolment asks courses for each title separately. How many network calls does one page view now make?', hint: 'One call for the list, then one per row.' },
      body: [
        'The "My learning" page lists each enrolled course with its title and thumbnail. In the monolith that was one SQL join. Now enrolments live in enrolment\'s database and titles in courses\'.',
        'So enrolment calls courses once per course: 30 courses, 30 calls, the **N+1** problem over a network. The page takes 1.4 s, and when courses is down, "My learning" is down too.',
      ],
      callout: { kind: 'warn', text: 'Screens that combine data from several services are where microservices hurt most. Find them before you split.' },
      changes: ['+ "My learning" needs course titles', '− 30 calls to courses per page', '~ Page p95 260 ms → 1.4 s'],
      metrics: { deploys: 20, p95: 1400, hops: 31, blast: 'one service' },
      scene: {
        entities: { users: learners(), gw: gw(), ...services({ enrol: { tags: [{ text: '30 calls / page', tone: 'red', icon: 'replay' }] }, courses: { load: 0.85, state: 'hot' } }, ['courses', 'enrol', 'billing']) },
        links: { ...svcLinks(['courses', 'enrol', 'billing']), ec: { from: 'enrol', to: 'courses' } },
        flows: [...svcFlows(['courses', 'enrol', 'billing']), { route: ['ec'], rate: 5, back: true }],
      },
    },
    {
      short: 'Local copy',
      chapter: 'solution',
      title: 'Keep a local copy of what you show',
      body: [
        'Enrolment keeps its own small table of the course fields it displays, title and thumbnail. Courses publishes a `CourseUpdated` event whenever they change, and enrolment updates its copy.',
        '"My learning" is one query in enrolment\'s own database again, and it keeps working when courses is down. The copy is **eventually consistent**: a renamed course shows the new title a moment later, which is fine for this page.',
      ],
      callout: { kind: 'tip', text: 'Events can arrive twice or out of order. Make the handler an idempotent upsert, and include a version or timestamp if order matters.' },
      changes: ['+ course_cards table in enrolment db', '+ CourseUpdated events', '− 30 calls per page → 0'],
      metrics: { deploys: 20, p95: 150, hops: 2, blast: 'one service' },
      scene: {
        entities: {
          users: learners(),
          gw: gw(),
          ...services({ edb: { tags: [{ text: 'course_cards copy', icon: 'layers' }] } }, ['courses', 'enrol', 'billing']),
          events: { kind: 'topic', x: -5, y: -13, label: 'course events', state: 'new' },
        },
        links: {
          ...svcLinks(['courses', 'enrol', 'billing']),
          ce: { from: 'courses', to: 'events', style: 'dashed' },
          ee: { from: 'events', to: 'enrol', style: 'dashed' },
        },
        flows: [...svcFlows(['courses', 'enrol', 'billing']), { route: ['ce', 'ee'], rate: 0.6, kind: 'msg' }],
      },
      go: {
        code: `type CourseUpdated struct {
	ID    string \`json:"id"\`
	Title string \`json:"title"\`
	Thumb string \`json:"thumb"\`
}

func (p *Projector) Handle(ctx context.Context, body []byte) error {
	var ev CourseUpdated
	if err := json.Unmarshal(body, &ev); err != nil {
		return err
	}
	_, err := p.db.ExecContext(ctx, \`
		INSERT INTO course_cards (id, title, thumb) VALUES ($1, $2, $3)
		ON CONFLICT (id) DO UPDATE SET title = $2, thumb = $3\`,
		ev.ID, ev.Title, ev.Thumb)
	return err
}`,
        caption: 'The consumer is an upsert, so handling the same event twice leaves the same row. That makes at-least-once delivery safe.',
        lesson: 'l5-message-queues',
      },
    },
    {
      short: 'Distributed mono',
      chapter: 'case',
      title: 'Case: services that ship together',
      body: [
        'In a hurry, enrolment started reading courses\' tables directly, and billing reads enrolment\'s. Now every feature touches three services that must be released in a fixed order. Deploys drop to twice a week. The team has the network costs of microservices **and** the coupling of a monolith: a **distributed monolith**.',
        'The fix is to restore ownership, then protect it. With **consumer-driven contract tests**, enrolment publishes exactly which fields of billing\'s API it uses; billing\'s CI runs those contracts, so a breaking rename fails a build instead of production.',
      ],
      callout: { kind: 'insight', text: 'If two services must always deploy together, they are one service. Add fields freely; remove them only when no contract still needs them.' },
      changes: ['− Services read each other\'s tables', '~ Releases in lockstep: 20 → 2 deploys a week', '+ Contract tests in each provider\'s CI'],
      metrics: { deploys: 2, p95: 300, hops: 4, blast: '3 services' },
      scene: {
        entities: {
          users: learners(),
          gw: gw([{ text: 'release train', tone: 'amber', icon: 'clock' }]),
          ...services({}, ['courses', 'enrol', 'billing']),
          ci: { kind: 'ci', x: 4.75, y: 8.75, label: 'billing CI', sub: 'runs consumer contracts', tags: [{ text: 'contract broken', tone: 'red', icon: 'ban' }] },
        },
        links: {
          ...svcLinks(['courses', 'enrol', 'billing']),
          ecdb: { from: 'enrol', to: 'cdb', style: 'dashed', label: 'reads its tables', fail: 0.3 },
          bedb: { from: 'billing', to: 'edb', style: 'dashed', fail: 0.3 },
          bci: { from: 'billing', to: 'ci', style: 'dashed' },
        },
        flows: [...svcFlows(['courses', 'enrol', 'billing']), { route: ['ecdb'], rate: 0.8, back: true }, { route: ['bedb'], rate: 0.6, back: true }],
      },
    },
    {
      short: 'Conway',
      chapter: 'insight',
      title: 'Conway\'s law, and choosing',
      body: [
        '**Conway\'s law**: organisations build systems that mirror how their teams communicate. Four teams tend to produce four services whether you plan it or not. Use it on purpose: draw service boundaries along business capabilities that one team can own end to end.',
        '| | Modular monolith | Microservices |\n|---|---|---|\n| Teams | one to a few | many, each owning a service |\n| Deploys | together | each on its own schedule |\n| Scaling | the whole app | per service |\n| Calls | function calls | network calls that can fail |\n| Data | one database, joins, transactions | one per service, events, sagas |\n| Operations | one thing to run | discovery, tracing, CI per service |',
        'Microservices mainly solve an *organisational* scaling problem. Without that problem they mostly add cost, so start modular and split a module out when a team clearly needs independence. Before the second service, build a **paved road**: a template with health checks, metrics, tracing, CI, deploys and service-to-service auth, so each new service costs days, not months.',
      ],
      callout: { kind: 'tip', text: 'Split along business capabilities, not technical layers. A "database service" or "validation service" moves coupling around instead of removing it.' },
      changes: ['~ One team per service', '~ Ownership restored, contracts in CI', '~ Deploys back to 20 a week'],
      metrics: { deploys: 20, p95: 150, hops: 2, blast: 'one service' },
      scene: full({
        courses: { tags: [{ text: 'team Catalog', icon: 'users' }] },
        enrol: { tags: [{ text: 'team Learning', icon: 'users' }] },
        billing: { tags: [{ text: 'team Payments', icon: 'users' }] },
        video: { tags: [{ text: 'team Media', icon: 'users' }] },
      }),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'A monolith is simple and fast until many teams share one release. Draw module boundaries inside it first; split out a service when it needs to deploy, scale or fail independently, one route at a time with a strangler gateway. Move its data in reversible stages (backfill, CDC, shadow reads, then writes). Give each service its own data, keep local copies for screens that combine services, and guard independence with contract tests. Expect to pay in latency, partial failure and tooling.',
        'With services coming and going, callers need to find them. That is the next story: **Service Discovery**.',
      ],
      metrics: { deploys: 20, p95: 150, hops: 2, blast: 'one service' },
      scene: full(),
    },
  ],
  lessons: ['b2-arch-monolith-microservices', 'l7-microservices-when', 'l7-microservices-boundaries', 'b2-evo-strangler-fig', 'b2-ddd-bounded-contexts', 'l3-project-layout'],
  goTakeaway:
    'Go makes the modular monolith natural: one module, a package per business capability, small exported interfaces, `internal/` to hide implementation, and wiring in `main`. Because callers depend on an interface, a module can later move behind an HTTP or gRPC client without touching them. When you do split, each service is a small `net/http` or gRPC binary that builds to one static file, and the hard parts move to the edges: `context` deadlines on every call, idempotent event handlers, and contract tests in CI.',
  thinking: {
    model: 'A service boundary is a bet that two parts of the system change, scale and fail for different reasons. Draw it where data and teams naturally separate, because every boundary turns cheap function calls into slow, fallible network calls.',
    questions: [
      'What problem are we actually solving: team contention, independent scaling, isolation of failures, or none yet?',
      'Which business capability owns this data, and which team owns that capability?',
      'Which screens and transactions need data from both sides of the proposed line?',
      'If this part fails or is slow, what else must keep working?',
      'Can we try the boundary as a module inside the monolith before paying for a network?',
      'How do we move it back if the split turns out wrong?',
    ],
    approach: [
      'Name the pain with numbers: deploy wait times, incidents caused by other teams, cost of scaling everything.',
      'Find candidate boundaries along business capabilities and check which data each one must own.',
      'Enforce the boundary as a module first and watch how often it is crossed.',
      'Split out the part with the clearest need first, behind a strangler gateway, moving routes then data in reversible stages.',
      'Protect independence with contract tests, local read copies for combined screens, and a paved road for operations.',
    ],
    rulesOfThumb: [
      'Start with a modular monolith; split when a team clearly needs to deploy, scale or fail on its own.',
      'If two services always deploy together, they are one service.',
      'Never share a database between services; share data through APIs or events.',
      'Count the network hops on your busiest screen before and after a split.',
    ],
    misconceptions: [
      { myth: 'Microservices are the modern default and monoliths are legacy.', reality: 'Both are valid. A monolith is simpler and faster to change for a small team; microservices pay off when many teams need independence, and they cost latency, partial failure and tooling.' },
      { myth: 'Splitting the code into services removes coupling.', reality: 'Coupling moves to the network. Shared tables, lockstep releases or chatty calls give you a distributed monolith that is worse than the original.' },
    ],
    models: ['boundaries-and-contracts', 'coordination-is-expensive', 'simplest-thing-then-evolve'],
  },
  modelNote: 'A conceptual model: deploy counts, latencies and hop counts are illustrative, four services stand in for any number, and the migration is compressed into a few steps.',
}
