import type { SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Left of the scene is paper and process (author, doc, reviewers, ADRs, pull requests);
// right of it is production (the API, the outbox, delivery workers, customer endpoints).
const E: Record<string, SceneEntity> = {
  author: { kind: 'user', x: -10, y: -10, label: 'Author', sub: 'backend engineer' },
  doc: { kind: 'note', x: -7, y: -6, label: 'Design doc', sub: 'Webhooks v1' },
  reviewers: { kind: 'users', x: -1, y: -8, count: 3, label: 'Reviewers' },
  adr: { kind: 'log', x: -8, y: -1, label: 'ADR log', sub: 'docs/adr/' },
  prs: { kind: 'queue', x: -2, y: -1, label: 'Open pull requests', count: 1, capacity: 8 },
  ci: { kind: 'ci', x: 2, y: 2, label: 'CI pipeline', sub: 'vet · test · race' },
  api: { kind: 'server', x: 6, y: 5, label: 'orders API', sub: 'Go', go: 'http.Server', load: 0.4 },
  outbox: { kind: 'db', x: 5, y: 11, label: 'outbox table', sub: 'same tx as the order' },
  worker: { kind: 'worker', x: 11, y: 10, label: 'delivery workers', go: 'Sender' },
  cust: { kind: 'users', x: 13, y: 14, count: 5, label: 'Customer endpoints' },
  monitor: { kind: 'monitor', x: 12, y: 4, label: 'Dashboards', sub: 'delivery success, lag' },
}
const ents = (ids: string[], over: Record<string, Partial<SceneEntity>> = {}) =>
  Object.fromEntries(ids.map((id) => [id, { ...E[id], ...over[id] }]))

const L: Record<string, SceneLink> = {
  aDoc: { from: 'author', to: 'doc' },
  docRev: { from: 'doc', to: 'reviewers' },
  docAdr: { from: 'doc', to: 'adr' },
  aPr: { from: 'author', to: 'prs' },
  prRev: { from: 'prs', to: 'reviewers' },
  revA: { from: 'reviewers', to: 'author', style: 'dashed' },
  prCi: { from: 'prs', to: 'ci' },
  ciApi: { from: 'ci', to: 'api', label: 'deploy' },
  inline: { from: 'api', to: 'cust', style: 'off', label: 'option A: inline' },
  apiOut: { from: 'api', to: 'outbox' },
  outW: { from: 'outbox', to: 'worker' },
  wCust: { from: 'worker', to: 'cust' },
  mon: { from: 'monitor', to: 'worker', style: 'dashed' },
}
const links = (ids: string[], over: Record<string, Partial<SceneLink>> = {}) =>
  Object.fromEntries(ids.map((id) => [id, { ...L[id], ...over[id] }]))

const prod = ['api', 'outbox', 'worker', 'cust']
const prodLinks = ['apiOut', 'outW', 'wCust']
const ghostProd = { api: { state: 'ghost' as const }, outbox: { state: 'ghost' as const }, worker: { state: 'ghost' as const }, cust: { state: 'ghost' as const } }
const delivering = (rate = 1.2): SceneFlow[] => [{ route: ['apiOut', 'outW', 'wCust'], kind: 'msg', rate, back: true }]
const smallPrs: SceneFlow[] = [
  { route: ['aPr', 'prRev'], rate: 1.2, back: true },
  { route: ['prCi', 'ciApi'], kind: 'write', rate: 0.8 },
]

const before = { pr: 4200, wait: '2 days', lead: '9 wk', bugs: 4 }

export const story: Story = {
  id: 'design-docs-reviews',
  part: 'engineering',
  title: 'Design Docs & Code Review',
  summary: 'Decide on paper before code: a design doc, a review that finds the hard questions, ADRs, and pull requests that stay small.',
  minutes: 10,
  level: 'beginner',
  metrics: [
    { id: 'pr', label: 'Median PR size (lines)', unit: 'count', good: 'low' },
    { id: 'wait', label: 'Wait for first review', unit: 'none', good: 'low' },
    { id: 'lead', label: 'Idea to production', unit: 'none', good: 'low' },
    { id: 'bugs', label: 'Escaped bugs / quarter', unit: 'count', good: 'low' },
  ],
  legend: [{ kind: 'msg', label: 'doc, comment or event' }, { kind: 'req', label: 'pull request' }, { kind: 'res', label: 'review or reply' }, { kind: 'heavy', label: 'huge pull request' }, { kind: 'write', label: 'commit or deploy' }, { kind: 'slow', label: 'stalled review' }, { kind: 'ping', label: 'dashboard check' }, 'fail'],
  goals: [
    { text: 'When a change deserves a design doc', step: 1 },
    { text: 'The sections of a doc and why non-goals matter', step: 2 },
    { text: 'Reviews that hunt for failure, scale and security questions', step: 4 },
    { text: 'Recording decisions as ADRs', step: 5 },
    { text: 'Small pull requests and a code review checklist', step: 6 },
    { text: 'Review latency as a team metric', step: 8 },
  ],
  steps: [
    {
      short: 'Big PR',
      chapter: 'problem',
      title: 'Three weeks of code, one awkward review',
      body: [
        'Customers asked to be told when an order changes, so an engineer built **webhooks**: when an order is created, POST it to the customer\'s URL. Three weeks later a 4,200-line pull request arrives.',
        'The review is painful. The handler calls customer URLs inline, so a slow customer makes *our* API slow. Nothing retries. Nothing signs the payload. Every one of these is a design question, and the team is answering it after the code exists. Most of the work gets redone.',
      ],
      callout: { kind: 'warn', text: 'The most expensive time to discover a design problem is in a finished pull request. The second most expensive is in production.' },
      metrics: before,
      scene: {
        entities: ents(['author', 'prs', 'reviewers', 'ci'], {
          prs: { state: 'hot', tags: [{ text: '4,200 lines', tone: 'red', icon: 'file' }] },
          reviewers: { tags: [{ text: '63 comments', tone: 'amber', icon: 'alert' }] },
        }),
        links: links(['aPr', 'prRev', 'revA', 'prCi'], { prRev: { fail: 0.5 } }),
        flows: [
          { route: ['aPr', 'prRev'], kind: 'heavy', rate: 0.5, speed: 0.6 },
          { route: ['revA'], kind: 'msg', rate: 1.5 },
        ],
      },
    },
    {
      short: 'When to write',
      chapter: 'solution',
      title: 'Write a doc when the decision is hard to undo',
      body: [
        'A design doc is a few pages that describe a change before it is built, so people can disagree cheaply. Not every change needs one. Good triggers: the decision is **hard to reverse** (a public API, a data model, a new datastore), it **crosses teams**, it touches **security or money**, or it is more than a couple of weeks of work.',
        'Webhooks hit three triggers at once: customers will write code against the payload, it adds a new failure path to customer systems, and it sends our data to URLs we do not control.',
      ],
      callout: { kind: 'tip', text: 'For a two-way door (easy to undo), just build it and learn. Save the doc for one-way doors.' },
      changes: ['+ Design doc before code', '~ Trigger: public contract', '~ Trigger: security-sensitive'],
      metrics: before,
      predict: { question: 'Which needs a design doc: renaming a field inside one internal handler, or adding webhooks that customers will build against?', hint: 'Which one could you undo next week without telling anyone?' },
      scene: {
        entities: ents(['author', 'doc', 'reviewers', ...prod], {
          doc: { state: 'new', tags: [{ text: 'one-way door', tone: 'violet', icon: 'lock' }] },
          ...ghostProd,
        }),
        links: links(['aDoc', 'docRev']),
        flows: [{ route: ['aDoc', 'docRev'], kind: 'msg', rate: 0.8 }],
      },
    },
    {
      short: 'Doc shape',
      chapter: 'technique',
      title: 'What goes in the doc',
      body: [
        'A useful shape: **context** (what exists, why now), **goals** and **non-goals**, **options** with their trade-offs, the **decision**, **risks** and open questions, the **rollout** plan, and **observability**: which numbers tell us it works.',
        'Non-goals do the most work. "No ordering guarantee in v1" and "no per-event filtering in v1" stop weeks of scope creep and tell reviewers what *not* to ask for. Keep it short: two to five pages that people actually read beat twenty that they skim.',
      ],
      callout: { kind: 'insight', text: 'If you cannot write a non-goal, the scope is not clear yet.' },
      changes: ['+ Goals and non-goals', '+ Options, decision, risks', '+ Rollout and observability plan'],
      metrics: before,
      scene: {
        entities: ents(['author', 'doc', 'reviewers', ...prod], {
          doc: { tags: [{ text: 'goals / non-goals', icon: 'list' }, { text: 'options + trade-offs', icon: 'split' }, { text: 'rollout + metrics', icon: 'activity' }] },
          ...ghostProd,
        }),
        links: links(['aDoc', 'docRev']),
        flows: [{ route: ['aDoc'], kind: 'write', rate: 0.8 }],
      },
    },
    {
      short: 'Options',
      chapter: 'technique',
      title: 'At least two real options',
      body: [
        'Option A: call the customer inside the request handler. Simple, but our latency now includes theirs, and a failed call loses the event. Option B: fire a goroutine. Fast, but a restart loses everything in flight and nothing retries. Option C: write the event to an **outbox table** in the same transaction as the order, and let **delivery workers** send it with retries.',
        'C has more parts, and it delivers **at least once**, so customers may see a duplicate and must dedupe by event id. The doc says so plainly. Naming what each option gives up is the whole point of the section. The doc also sketches the seams in Go, so reviewers can see what will be testable.',
      ],
      callout: { kind: 'tip', text: 'An option list with one real option and two straw men is a decision looking for approval, not a design.' },
      changes: ['+ A: inline (rejected)', '+ B: goroutine (rejected)', '+ C: outbox + workers (chosen)'],
      metrics: before,
      scene: {
        entities: ents(['doc', 'reviewers', ...prod], {
          doc: { tags: [{ text: 'chose C', tone: 'green', icon: 'check' }] },
          api: { state: 'new' },
          outbox: { state: 'new' },
          worker: { state: 'new' },
        }),
        links: links(['docRev', 'inline', ...prodLinks]),
        flows: delivering(),
      },
      go: {
        code: `// Delivery is one attempt to send one event to one endpoint.
type Delivery struct {
	ID      string
	EventID string // receivers dedupe on this: delivery is at least once
	URL     string
	Secret  []byte
	Attempt int
	NextTry time.Time
}

// Sender is all a worker needs; tests pass a fake.
type Sender interface {
	Send(ctx context.Context, d Delivery, body []byte) error
}`,
        caption: 'A design doc can carry the key types and interfaces. Reviewers see the contract (event id for dedupe, attempt count for backoff) and the seam that makes workers testable before any code is written.',
        lesson: 'l7-packages-api-design',
      },
    },
    {
      short: 'Hard questions',
      chapter: 'technique',
      title: 'A review that hunts for the hard questions',
      body: [
        'Good reviewers skip the typos and ask what happens at the edges. A customer endpoint is down for a day: how long do we retry, and then what? One customer takes 30 seconds to answer: does that starve deliveries to everyone else? A customer registers `http://10.0.0.1/admin` as their URL: do we just POST to our own internal network?',
        'Others: how do receivers know the request is from us (sign it), how do they reject a replay (signed timestamp), how big does the outbox grow, and who gets paged when delivery lag climbs? Each answer goes back into the doc, or into the open questions list with an owner.',
      ],
      callout: { kind: 'insight', text: 'A checklist for design review: failure, scale, security, operations, migration and rollback, cost.' },
      changes: ['+ Retry 3 days with backoff, then disable', '+ Per-endpoint concurrency cap', '+ Block private IPs in URLs', '+ HMAC signature + timestamp'],
      metrics: before,
      predict: { question: 'The doc says "failed deliveries are retried". What question should a reviewer ask next?', hint: 'Think about how long, how often, and what happens to everyone else meanwhile.' },
      scene: {
        entities: ents(['author', 'doc', 'reviewers', ...prod], {
          doc: { tags: [{ text: 'open: slow endpoints', tone: 'amber', icon: 'clock' }, { text: 'open: SSRF', tone: 'red', icon: 'shield' }] },
          reviewers: { tags: [{ text: 'what if it fails?', tone: 'violet', icon: 'search' }] },
          cust: { state: 'slow', tags: [{ text: 'down for a day?', tone: 'amber', icon: 'alert' }] },
        }),
        links: links(['aDoc', 'docRev', ...prodLinks], { wCust: { fail: 0.3 } }),
        flows: [
          { route: ['docRev'], kind: 'res', rate: 1.4 },
          { route: ['aDoc'], kind: 'write', rate: 0.6 },
          { route: ['apiOut', 'outW', 'wCust'], kind: 'msg', rate: 0.8 },
        ],
      },
    },
    {
      short: 'ADR',
      chapter: 'solution',
      title: 'Record the decision where code lives',
      body: [
        'The decision lands in an **architecture decision record**: a short numbered file in the repo, `docs/adr/0042-webhook-delivery-outbox.md`, with context, the decision, its status and its consequences. The design doc explains the exploration; the ADR is the one-paragraph verdict someone will search for in two years.',
        'ADRs are not edited after they are accepted. If the team later changes its mind, a new ADR says "supersedes 0042", so the history of *why* stays readable.',
      ],
      callout: { kind: 'tip', text: 'Write consequences honestly, including the bad ones: "receivers must dedupe" is exactly what a future engineer needs to know.' },
      changes: ['+ ADR-0042 accepted', '~ Doc status: approved', '~ Open questions: 0 blocking'],
      metrics: before,
      scene: {
        entities: ents(['author', 'doc', 'reviewers', 'adr', ...prod], {
          doc: { tags: [{ text: 'approved', tone: 'green', icon: 'check' }] },
          adr: { state: 'new', tags: [{ text: 'ADR-0042 accepted', tone: 'green', icon: 'file' }] },
          ...ghostProd,
        }),
        links: links(['aDoc', 'docRev', 'docAdr']),
        flows: [{ route: ['docRev'], kind: 'res', rate: 0.5 }, { route: ['docAdr'], kind: 'write', rate: 0.6 }],
      },
    },
    {
      short: 'Small PRs',
      chapter: 'technique',
      title: 'Six small pull requests instead of one big one',
      body: [
        'The author splits the work along the doc\'s seams: the outbox migration; writing events in the order transaction; the worker and sender; signing; retries and disabling dead endpoints; turning it on for one customer. Each is a few hundred lines at most and reviewable in one sitting.',
        'A **feature flag** lets unfinished pieces merge to main and deploy *dark*: the code ships, nothing sends yet. Small changes get better reviews, merge sooner, conflict less and are easy to revert.',
      ],
      callout: { kind: 'insight', text: 'Review quality drops as size grows: a reviewer finds more problems in five 200-line changes than in one 1,000-line change.' },
      changes: ['~ One 4,200-line PR → six small PRs', '+ Feature flag: webhooks off', '~ Median PR 4,200 → 280 lines'],
      metrics: { pr: 280, wait: '20 h', lead: '5 wk', bugs: 4 },
      scene: {
        entities: ents(['author', 'prs', 'reviewers', 'ci', 'api', 'outbox'], {
          prs: { count: 6, tags: [{ text: '~280 lines each', tone: 'green', icon: 'list' }] },
          api: { tags: [{ text: 'flag: off', tone: 'gray', icon: 'flag' }] },
          outbox: { state: 'new' },
        }),
        links: links(['aPr', 'prRev', 'prCi', 'ciApi', 'apiOut']),
        flows: smallPrs,
      },
      go: {
        code: `func (s *OrderStore) Create(ctx context.Context, o Order) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := insertOrder(ctx, tx, o); err != nil {
		return err
	}
	// PR 2 of 6: record the event in the same transaction. Nothing sends it yet.
	if s.flags.WebhooksEnabled(o.CustomerID) {
		if err := insertOutbox(ctx, tx, "order.created", o); err != nil {
			return err
		}
	}
	return tx.Commit()
}`,
        caption: 'One small, safe step: the event is written atomically with the order, behind a flag. It can merge and deploy today, and reviewers only have to reason about one thing.',
        lesson: 'l5-outbox',
      },
    },
    {
      short: 'Checklist',
      chapter: 'technique',
      title: 'What a code reviewer looks for',
      body: [
        'Machines check formatting and lint: `gofmt`, `go vet`, a linter, tests with `-race`, all in CI before a human looks. People review what machines cannot: **correctness** (does it do what the doc says?), **concurrency** (shared state, goroutine leaks), **errors** (wrapped with context, never silently dropped), **tests** (do they fail if the code is wrong?), **observability** (can we see it working?) and **security** (input, secrets, outbound calls).',
        'Comments say *why* and separate must-fix from nit. Approving means "I would be fine being paged for this".',
      ],
      callout: { kind: 'tip', text: 'Prefix optional comments with "nit:" so the author knows what blocks the merge.' },
      changes: ['+ CI: gofmt, vet, lint, test -race', '+ Review checklist', '~ Escaped bugs 4 → 2'],
      metrics: { pr: 280, wait: '20 h', lead: '5 wk', bugs: 2 },
      scene: {
        entities: ents(['author', 'prs', 'reviewers', 'ci', 'api'], {
          prs: { count: 4 },
          reviewers: { tags: [{ text: 'correctness', icon: 'check' }, { text: 'errors + tests', icon: 'bug' }, { text: 'security', icon: 'shield' }] },
          ci: { tags: [{ text: 'machines check style', tone: 'green', icon: 'bot' }] },
          api: { tags: [{ text: 'flag: off', tone: 'gray', icon: 'flag' }] },
        }),
        links: links(['aPr', 'prRev', 'revA', 'prCi', 'ciApi']),
        flows: [...smallPrs, { route: ['revA'], kind: 'msg', rate: 0.5 }],
      },
      go: {
        code: `func (s *HTTPSender) Send(ctx context.Context, d Delivery, body []byte) error {
	// review: bound every outbound call so a slow customer cannot hold a worker.
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, d.URL, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("build request: %w", err)
	}
	// review: sign timestamp + body so receivers can verify us and reject replays.
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	req.Header.Set("Webhook-Timestamp", ts)
	req.Header.Set("Webhook-Signature", sign(d.Secret, ts, body))
	resp, err := s.client.Do(req) // review: client's dialer refuses private IPs
	if err != nil {
		return fmt.Errorf("deliver %s: %w", d.ID, err)
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64<<10)) // lets the connection be reused
	if resp.StatusCode >= 300 {
		return fmt.Errorf("deliver %s: status %d", d.ID, resp.StatusCode)
	}
	return nil
}`,
        caption: 'The version that passed review: a timeout per call, errors wrapped with the delivery id, a signed timestamp, a bounded body drain for connection reuse, and an HTTP client built to refuse private addresses.',
        lesson: 'l3-http-client-production',
      },
    },
    {
      short: 'Review queue',
      chapter: 'problem',
      title: 'When reviews wait a day, PRs grow',
      body: [
        'A month later the habit slips. Pull requests wait 26 hours for a first look. Authors respond the natural way: if each review costs a day, batch more into each PR. Bigger PRs take longer to review, so they wait longer still.',
        'A review queue is a queue like any other: when work arrives faster than it is served, waiting time climbs fast. And every waiting PR is finished work that users do not have yet.',
      ],
      callout: { kind: 'warn', text: 'Slow reviews quietly undo small pull requests. Treat review latency as a team metric, not a personal failing.' },
      changes: ['~ First review 20 h → 26 h', '~ Median PR 280 → 900 lines', '+ 9 PRs waiting'],
      metrics: { pr: 900, wait: '26 h', lead: '6 wk', bugs: 2 },
      predict: { question: 'Reviews take a day to start. What do authors start doing, and what does that do to the next review?' },
      scene: {
        entities: ents(['author', 'prs', 'reviewers', 'ci'], {
          prs: { count: 9, state: 'hot', tags: [{ text: 'waiting 26 h', tone: 'red', icon: 'hourglass' }] },
          reviewers: { state: 'slow', tags: [{ text: 'reviews "later"', tone: 'amber', icon: 'clock' }] },
        }),
        links: links(['aPr', 'prRev', 'prCi']),
        flows: [
          { route: ['aPr'], pattern: ['req', 'heavy'], rate: 1.4 },
          { route: ['prRev'], kind: 'slow', rate: 0.4, speed: 0.4 },
        ],
      },
    },
    {
      short: 'Team norms',
      chapter: 'solution',
      title: 'Make review a first-class job',
      body: [
        'The team agrees on norms: first response within about four working hours; review before starting new work; a rotating reviewer of the day so nobody waits for one expert; and a dashboard of time-to-first-review next to deploy frequency.',
        'They also make reviews cheaper: CI runs before a human is asked, PR descriptions say what changed, why and how it was tested, and anything over roughly 400 lines needs a sentence explaining why it could not be split.',
      ],
      callout: { kind: 'tip', text: 'Faster reviews make smaller PRs worth it, and smaller PRs make faster reviews possible. Push both ends of the loop.' },
      changes: ['+ First response within ~4 working hours', '+ Reviewer of the day', '~ First review 26 h → 3 h', '~ Median PR 900 → 250 lines'],
      metrics: { pr: 250, wait: '3 h', lead: '3 wk', bugs: 1 },
      scene: {
        entities: ents(['author', 'prs', 'reviewers', 'ci', 'api'], {
          prs: { count: 2, tags: [{ text: 'waiting 3 h', tone: 'green', icon: 'clock' }] },
          reviewers: { tags: [{ text: 'reviewer of the day', tone: 'blue', icon: 'user' }] },
        }),
        links: links(['aPr', 'prRev', 'prCi', 'ciApi']),
        flows: [{ route: ['aPr', 'prRev'], rate: 1.6, back: true }, { route: ['prCi', 'ciApi'], kind: 'write', rate: 1 }],
      },
    },
    {
      short: 'Rollout',
      chapter: 'case',
      title: 'Case: the rollout the doc promised',
      body: [
        'The doc\'s rollout section now runs as written. Flag on for one internal account; watch the dashboards the observability section named (delivery success rate, outbox lag, retries per endpoint). Then 5% of customers, then 50%, then everyone. Rollback at every stage is one flag flip.',
        'On day two the dashboards show one customer endpoint timing out constantly. The per-endpoint concurrency cap from review keeps it from slowing anyone else. After launch, the author adds a short "what we learned" section to the doc and links it from the ADR.',
      ],
      callout: { kind: 'insight', text: 'The review question "what about slow endpoints?" was answered on paper in week one and paid off in production in week six.' },
      changes: ['~ Flag: 1 account → 5% → 100%', '+ Dashboards from the doc', '~ Escaped bugs 1 → 0'],
      metrics: { pr: 250, wait: '3 h', lead: '3 wk', bugs: 0 },
      scene: {
        entities: ents(['ci', ...prod, 'monitor'], {
          api: { tags: [{ text: 'flag: 5% → 100%', tone: 'green', icon: 'flag' }] },
          worker: { tags: [{ text: 'cap per endpoint', tone: 'blue', icon: 'gauge' }] },
          monitor: { state: 'new', tags: [{ text: '99.7% delivered', tone: 'green', icon: 'check' }] },
        }),
        links: links(['ciApi', ...prodLinks, 'mon'], { wCust: { fail: 0.05 } }),
        flows: [...delivering(1.5), { route: ['mon'], kind: 'ping', rate: 0.5, bounce: true }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Write a short design doc for decisions that are hard to undo: context, goals and non-goals, real options with what each gives up, a decision, risks, rollout and observability. Let reviewers hunt for failure, scale and security questions on paper. Record the verdict in an ADR. Then build in small, flagged pull requests, let CI check style, review for correctness, concurrency, errors, tests, observability and security, and keep review latency low as a team.',
        'Writing a design down is half the skill; drawing it at the right level of detail is the other half. That is the next story: **HLD & LLD**.',
      ],
      metrics: { pr: 250, wait: '3 h', lead: '3 wk', bugs: 0 },
      scene: {
        entities: ents(['author', 'doc', 'reviewers', 'adr', 'prs', 'ci', 'api', 'outbox', 'worker', 'cust']),
        links: links(['aDoc', 'docRev', 'docAdr', 'aPr', 'prRev', 'prCi', 'ciApi', ...prodLinks]),
        flows: [{ route: ['aDoc', 'docRev'], kind: 'msg', rate: 0.5 }, ...smallPrs, ...delivering(1)],
      },
    },
  ],
  lessons: ['b2-doc-adrs', 'b8-critique-design-review', 'b8-method-communicating', 'b2-doc-c4-diagrams', 'l5-outbox', 'l7-cicd-pipeline'],
  goTakeaway:
    'Go makes the cheap parts of review automatic: `gofmt` ends formatting debates, `go vet`, a linter and `go test -race` run in CI before anyone is asked to look. That frees reviewers for what matters in Go code: every outbound call has a `context` deadline, errors are wrapped with `%w` and never dropped, goroutines have an owner and a way to stop, and interfaces are small and defined where they are used. A design doc can sketch those interfaces and key structs in real Go, and each pull request then fills in one seam behind a feature flag.',
  modelNote: 'A conceptual model: PR sizes, review times and bug counts are illustrative, the timeline is compressed, and real teams tune the norms (response times, size guidelines) to their own context.',
  thinking: {
    model:
      'Writing is thinking that other people can review. A design doc moves the expensive arguments to the cheapest moment, before code exists, and small pull requests keep every later review cheap too.',
    questions: [
      'Is this decision hard to reverse, or does it cross a team boundary?',
      'What problem are we solving, and what are we explicitly not solving?',
      'What are at least two real alternatives, and what does each give up?',
      'What happens when it fails, at ten times the load, or when someone attacks it?',
      'How will we roll it out, see that it works, and roll it back?',
      'Can this change be split so each piece is reviewable in one sitting?',
    ],
    approach: [
      'Decide whether a doc is needed: one-way door, cross-team, security or money, or weeks of work.',
      'Write context, goals and non-goals first; get agreement on those before options.',
      'Lay out real options with trade-offs, pick one, and name its costs honestly.',
      'Invite reviewers to attack failure, scale, security, operations and rollback.',
      'Record the decision as an ADR, then plan the work as small, flagged pull requests.',
    ],
    rulesOfThumb: [
      'If you cannot state a non-goal, the scope is not clear yet.',
      'Aim for pull requests a reviewer can read in one sitting, a few hundred lines. Mechanical changes such as renames can be larger if they are kept separate.',
      'Let machines check formatting and lint so people spend review time on design, correctness and failure modes.',
      'A design doc is a tool, not a ceremony: a page or two is enough for most changes, and two-way doors usually need none.',
    ],
    misconceptions: [
      { myth: 'Design docs are bureaucracy that slows teams down.', reality: 'A short doc for a hard-to-undo change usually costs a few days and saves weeks of rework in a giant pull request or in production.' },
      { myth: 'A good reviewer catches typos and style issues.', reality: 'Tools catch those. A good reviewer asks what happens on failure, under concurrency and at scale, and whether the tests would catch a bug.' },
    ],
    models: ['reversible-decisions', 'name-the-tradeoff', 'short-feedback-loops'],
  },
}
