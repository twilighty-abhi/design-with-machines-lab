import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// The running example: a desk-booking service for a company with 60k employees.
type Over = Partial<Record<string, Partial<SceneEntity>>>

const without = (e: Record<string, SceneEntity>, ...ids: string[]): Record<string, SceneEntity> =>
  Object.fromEntries(Object.entries(e).filter(([id]) => !ids.includes(id)))

const hldEntities = (o: Over = {}): Record<string, SceneEntity> => ({
  users: { kind: 'users', x: -12, y: 0, count: 6, label: '60k employees', ...o.users },
  gw: { kind: 'gateway', x: -6, y: 0, label: 'API gateway', sub: 'TLS, login check', ...o.gw },
  sso: { kind: 'auth', x: -6, y: -5, label: 'Company SSO', ...o.sso },
  api: { kind: 'service', x: -1, y: -1, label: 'booking-svc', sub: 'Go, 3 replicas', go: 'http.Server', load: 0.3, ...o.api },
  db: { kind: 'db', x: 6, y: 0, label: 'Postgres', sub: 'desks, bookings', load: 0.25, ...o.db },
  queue: { kind: 'queue', x: 0, y: 6, label: 'booking events', count: 2, ...o.queue },
  worker: { kind: 'worker', x: 6, y: 5, label: 'notifier', sub: 'email + calendar', load: 0.2, ...o.worker },
  mail: { kind: 'service', x: 11, y: 5, label: 'Mail provider', sub: 'third party', ...o.mail },
})

const hldLinks = (o: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ug: { from: 'users', to: 'gw', ...o.ug },
  gs: { from: 'gw', to: 'sso', ...o.gs },
  ga: { from: 'gw', to: 'api', ...o.ga },
  ad: { from: 'api', to: 'db', ...o.ad },
  aq: { from: 'api', to: 'queue', style: 'dashed', ...o.aq },
  qw: { from: 'queue', to: 'worker', ...o.qw },
  wm: { from: 'worker', to: 'mail', ...o.wm },
})

const hldFlows = (rate = 3) => [
  { route: ['ug', 'ga', 'ad'], rate, back: true },
  { route: ['gs'], kind: 'ping' as const, bounce: true, rate: 0.5 },
  { route: ['aq', 'qw', 'wm'], kind: 'msg' as const, rate: 0.7 },
]

const hld = (o: Over = {}, links: Record<string, Partial<SceneLink>> = {}): Scene => ({
  entities: hldEntities(o),
  links: hldLinks(links),
  flows: hldFlows(),
})

// Zoomed in: the inside of booking-svc.
const lldEntities = (o: Over = {}): Record<string, SceneEntity> => ({
  req: { kind: 'browser', x: -11, y: 0, label: 'POST /bookings', ...o.req },
  handler: { kind: 'server', x: -5, y: 0, label: 'Handler', sub: 'decode, validate, reply', go: '*Handler', ...o.handler },
  booker: { kind: 'service', x: 1, y: 0, label: 'Booker', sub: 'the booking rules', go: 'Booker', ...o.booker },
  store: { kind: 'db', x: 7, y: -6, label: 'Store', sub: 'interface', go: 'Store', ...o.store },
  notifier: { kind: 'queue', x: 7, y: 4, label: 'Notifier', sub: 'interface', go: 'Notifier', count: 1, ...o.notifier },
  pg: { kind: 'db', x: 12, y: -4, label: 'Postgres', sub: 'the real one', state: 'ghost', ...o.pg },
})

const lldLinks: Record<string, SceneLink> = {
  rh: { from: 'req', to: 'handler' },
  hb: { from: 'handler', to: 'booker' },
  bs: { from: 'booker', to: 'store' },
  bn: { from: 'booker', to: 'notifier', style: 'dashed' },
  sp: { from: 'store', to: 'pg', style: 'dashed', label: 'implements' },
}

// Two people race for the same desk.
const raceEntities = (o: Over = {}): Record<string, SceneEntity> => ({
  ana: { kind: 'user', x: -10, y: -4, label: 'Ana', sub: 'desk 14, Tuesday', ...o.ana },
  ben: { kind: 'user', x: -10, y: 4, label: 'Ben', sub: 'desk 14, Tuesday', ...o.ben },
  api1: { kind: 'service', x: -3, y: -4, label: 'booking-svc #1', go: 'http.Server', load: 0.3, ...o.api1 },
  api2: { kind: 'service', x: -3, y: 4, label: 'booking-svc #2', go: 'http.Server', load: 0.3, ...o.api2 },
  db: { kind: 'db', x: 5, y: 0, label: 'Postgres', sub: 'bookings', load: 0.3, ...o.db },
})

const raceLinks = (o: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  a1: { from: 'ana', to: 'api1' },
  b2: { from: 'ben', to: 'api2' },
  d1: { from: 'api1', to: 'db', ...o.d1 },
  d2: { from: 'api2', to: 'db', ...o.d2 },
})

export const story: Story = {
  id: 'hld-lld',
  part: 'whole-systems',
  title: 'HLD & LLD',
  summary: 'Zoom from boxes and arrows down to types, interfaces and functions: two levels of the same design.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'writes', label: 'Peak bookings', unit: 'rps' },
    { id: 'reads', label: 'Peak reads', unit: 'rps' },
    { id: 'p95', label: 'Booking p95', unit: 'ms', good: 'low' },
    { id: 'dupes', label: 'Double bookings / wk', unit: 'count', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'msg', label: 'event' },
    { kind: 'ping', label: 'login check' },
    { kind: 'slow', label: 'slow call' },
    { kind: 'write', label: 'insert' },
    { kind: 'mine', label: 'the booking we follow' },
    { kind: 'retry', label: 'retried request' },
    'fail',
  ],
  goals: [
    { text: 'Turn a brief into requirements and rough numbers', step: 1 },
    { text: 'What a high-level design decides, and what it gives up', step: 3 },
    { text: 'Contracts: where the two levels meet', step: 4 },
    { text: 'Low-level design in Go: types, interfaces, injected dependencies', step: 5 },
    { text: 'Edge cases live in the low level: states, constraints, retries', step: 8 },
    { text: 'The order of a design session', step: 11 },
  ],
  steps: [
    {
      short: 'The brief',
      chapter: 'setup',
      title: 'A one-line brief: desk booking',
      body: [
        'The brief: *"Let staff book a desk in any of our 40 offices for a given day."* Before drawing anything, split it into what the system must **do** and how **well** it must do it.',
        'Must do: show free desks on a floor map, book one, cancel, check in on arrival, and release desks nobody checked in to by 10:00. Must be: never two people on one desk, fast enough to feel instant, and available on Monday morning when everyone books at once.',
      ],
      callout: { kind: 'tip', text: 'Write the non-functional needs down. They choose the design far more often than the features do.' },
      scene: {
        entities: {
          users: { kind: 'users', x: -9, y: 0, count: 6, label: '60k employees' },
          api: { kind: 'service', x: -1, y: -1, label: 'desk booking', sub: 'not designed yet', state: 'ghost' },
          db: { kind: 'db', x: 6, y: 0, label: 'data?', state: 'ghost' },
        },
        links: { ua: { from: 'users', to: 'api', style: 'dashed' }, ad: { from: 'api', to: 'db', style: 'dashed' } },
        flows: [{ route: ['ua'], rate: 1, back: true }],
      },
    },
    {
      short: 'Numbers',
      chapter: 'setup',
      title: 'Napkin numbers before boxes',
      body: [
        '60k staff, about one booking each per working day, and most of them land in the hour before 9:00 on a Monday. Call it **60 bookings a second** at the peak. People look at floor maps about twenty times for every booking: roughly **1,200 reads a second**.',
        'Storage is tiny: 60k bookings a day at a few hundred bytes is a few GB a year. One Postgres instance handles this comfortably. So this design is not about scale. The hard part is **correctness**: two people grabbing the same desk at the same second.',
      ],
      callout: { kind: 'insight', text: 'The numbers tell you which level deserves your time. Here they point away from sharding and towards the booking logic.' },
      changes: ['+ Peak: ~60 bookings/s, ~1.2k reads/s', '+ Storage: a few GB a year', '~ Verdict: one database is plenty'],
      metrics: { writes: 60, reads: 1200 },
      scene: {
        entities: {
          users: { kind: 'users', x: -9, y: 0, count: 6, label: '60k employees', tags: [{ text: '60 bookings/s', icon: 'trend' }, { text: '1.2k reads/s', icon: 'eye' }] },
          api: { kind: 'service', x: -1, y: -1, label: 'desk booking', sub: 'not designed yet', state: 'ghost' },
          db: { kind: 'db', x: 6, y: 0, label: 'data?', state: 'ghost', tags: [{ text: 'a few GB/yr', icon: 'database' }] },
        },
        links: { ua: { from: 'users', to: 'api', style: 'dashed' }, ad: { from: 'api', to: 'db', style: 'dashed' } },
        flows: [{ route: ['ua'], rate: 2.5, back: true }],
      },
    },
    {
      short: 'HLD map',
      chapter: 'technique',
      title: 'High-level design: the map',
      body: [
        'The **high-level design** (HLD) shows the boxes and the arrows between them: who calls whom, where data lives, what is synchronous. A gateway checks logins against the company SSO, a Go service holds the booking logic, Postgres stores desks and bookings.',
        'It fits on one page and leaves out everything inside the boxes. Its readers are other teams, operations and future you, asking "what talks to what, and what breaks if this dies?"',
      ],
      callout: { kind: 'warn', text: 'First sketch: the service emails the confirmation itself, inside the request. Watch the p95.' },
      changes: ['+ API gateway and SSO', '+ booking-svc (Go)', '+ Postgres', '+ Mail provider, called inline'],
      metrics: { writes: 60, reads: 1200, p95: 420, dupes: 0 },
      scene: {
        entities: without(
          hldEntities({
            gw: { state: 'new' },
            sso: { state: 'new' },
            api: { state: 'new', load: 0.45 },
            db: { state: 'new' },
            mail: { x: 6, y: 5, state: 'slow', tags: [{ text: '~350 ms per send', tone: 'amber', icon: 'clock' }] },
          }),
          'queue',
          'worker',
        ),
        links: {
          ug: { from: 'users', to: 'gw' },
          gs: { from: 'gw', to: 'sso' },
          ga: { from: 'gw', to: 'api' },
          ad: { from: 'api', to: 'db' },
          am: { from: 'api', to: 'mail' },
        },
        flows: [
          { route: ['ug', 'ga', 'ad'], rate: 3, back: true },
          { route: ['gs'], kind: 'ping', bounce: true, rate: 0.5 },
          { route: ['am'], kind: 'slow', rate: 0.8, back: true },
        ],
      },
    },
    {
      short: 'Trade-offs',
      chapter: 'tradeoff',
      title: 'Every arrow is a decision',
      predict: {
        question: 'The first sketch sends the confirmation email inside the booking request. What happens to booking when the mail provider is slow for an hour, or down?',
        hint: 'Follow one booking request and add up everything it waits for.',
      },
      body: [
        '**SQL or a key-value store?** A key-value store would scale further, but we need a uniqueness rule across desk and day plus transactions, and our numbers are small. Postgres wins; we give up easy horizontal scaling we do not need.',
        '**Email inside the request or after it?** Nobody needs the email before the booking screen says "done". So the service writes an event to a queue and a separate notifier sends it. We give up "email guaranteed before the reply" and gain a fast booking and a mail outage that no longer breaks booking.',
        'That arrow raises a low-level question at once: the booking row and the event go to two different systems, so one can succeed while the other fails. A common answer is an **outbox** table written in the same transaction as the booking and relayed to the queue afterwards. Delivery becomes at-least-once, so the notifier must cope with seeing an event twice.',
      ],
      callout: { kind: 'insight', text: 'For each box and arrow, be ready to name the alternative you rejected and what you gave up.' },
      changes: ['+ Queue of booking events', '+ Notifier worker', '~ Mail moves off the request path', '~ p95 420 ms → 70 ms'],
      metrics: { writes: 60, reads: 1200, p95: 70, dupes: 0 },
      scene: hld({
        db: { tags: [{ text: 'UNIQUE + transactions', icon: 'lock' }] },
        queue: { state: 'new', tags: [{ text: 'async', tone: 'violet' }] },
        worker: { state: 'new' },
      }),
    },
    {
      short: 'Contracts',
      chapter: 'technique',
      title: 'Where the levels meet: contracts',
      body: [
        'The arrows in the HLD become **contracts** in detail: `POST /bookings` takes `{desk_id, day}` and answers `201` or `409 desk taken`; the event `BookingCreated` carries `booking_id`, `user_id`, `desk_id` and `day`.',
        'Inside a box you can rename anything any day. A contract is different: other teams build against it. Adding an optional field is safe; renaming or removing one needs a new version and a period where old and new both work.',
      ],
      callout: { kind: 'tip', text: 'Changing a contract is an HLD change. It needs the people on the other side of the arrow.' },
      changes: ['+ API contract on gateway → service', '+ Event contract on service → queue'],
      metrics: { writes: 60, reads: 1200, p95: 70, dupes: 0 },
      scene: {
        ...hld(
          { api: { tags: [{ text: 'POST /bookings', icon: 'file' }] }, queue: { tags: [{ text: 'BookingCreated v1', icon: 'file' }] } },
          { ga: { label: 'HTTP + JSON' }, aq: { label: 'event' } },
        ),
        flows: [{ route: ['ug', 'ga', 'ad'], rate: 1, kind: 'mine', back: true }, { route: ['aq', 'qw'], kind: 'msg', rate: 0.6 }],
      },
    },
    {
      short: 'Zoom in',
      chapter: 'technique',
      title: 'Low-level design: inside one box',
      body: [
        'Now zoom into booking-svc. The **low-level design** (LLD) names the types, interfaces and functions. A `Handler` decodes and validates HTTP. A `Booker` holds the rules. The database and the event publisher sit behind two small interfaces, `Store` and `Notifier`.',
        'The handler does not create its dependencies; it is handed them in a constructor. `main` wires the real Postgres store in; a test wires an in-memory one.',
      ],
      callout: { kind: 'insight', text: 'Interfaces belong to the code that uses them. Booker says what it needs from a store; Postgres code just happens to satisfy it.' },
      changes: ['~ Zoomed into booking-svc', '+ Handler, Booker', '+ Store and Notifier interfaces'],
      metrics: { writes: 60, reads: 1200, p95: 70, dupes: 0 },
      scene: {
        entities: lldEntities({ handler: { state: 'new' }, booker: { state: 'new' }, store: { state: 'new' }, notifier: { state: 'new' } }),
        links: lldLinks,
        flows: [{ route: ['rh', 'hb', 'bs'], kind: 'mine', rate: 1, back: true }, { route: ['bn'], kind: 'msg', rate: 0.5 }],
      },
      go: {
        code: `type Store interface {
	CreateBooking(ctx context.Context, b Booking) (int64, error)
	FreeDesks(ctx context.Context, office int, day time.Time) ([]Desk, error)
}

type Notifier interface {
	BookingCreated(ctx context.Context, b Booking) error
}

type Handler struct {
	store  Store
	notify Notifier
	now    func() time.Time
	log    *slog.Logger
}

func NewHandler(s Store, n Notifier, now func() time.Time, l *slog.Logger) *Handler {
	return &Handler{store: s, notify: n, now: now, log: l}
}`,
        caption: 'Small interfaces defined where they are used, and a struct that receives its dependencies. Even the clock is injected, so a test can say what "now" is.',
        lesson: 'l3-di-constructor',
      },
    },
    {
      short: 'States',
      chapter: 'technique',
      title: 'LLD decides the states',
      body: [
        'A booking is not just a row; it has a life. It starts **booked**. Scanning the desk QR code makes it **checked in**. Nobody by 10:00 means **released**, so someone else can take the desk. The owner can **cancel** before that.',
        'Writing the allowed moves down catches bugs before they ship. What if Ana scans the QR code at 10:05, after her desk was released and given to Ben? The table of moves says no, so the code says no.',
      ],
      callout: { kind: 'warn', text: 'Many production bugs are a state change nobody planned for. List the moves; reject everything else.' },
      changes: ['+ Four states, three allowed moves', '+ Late check-in is rejected'],
      metrics: { writes: 60, reads: 1200, p95: 70, dupes: 0 },
      scene: {
        entities: {
          booked: { kind: 'note', x: -7, y: 0, label: 'booked', sub: 'start here' },
          checkedin: { kind: 'note', x: 2, y: -5, label: 'checked in', sub: 'QR scan before 10:00' },
          released: { kind: 'note', x: 2, y: 5, label: 'released', sub: 'no-show at 10:00' },
          cancelled: { kind: 'note', x: -7, y: 7, label: 'cancelled', sub: 'by the owner' },
        },
        links: {
          bc: { from: 'booked', to: 'checkedin', label: 'scan' },
          br: { from: 'booked', to: 'released', label: '10:00 timer' },
          bx: { from: 'booked', to: 'cancelled', label: 'cancel' },
          rc: { from: 'released', to: 'checkedin', style: 'cut', label: 'late scan' },
        },
        flows: [
          { route: ['bc'], kind: 'mine', rate: 0.6 },
          { route: ['br'], kind: 'msg', rate: 0.4 },
          { route: ['rc'], kind: 'fail', rate: 0.4 },
        ],
      },
      go: {
        code: `type Status string

const (
	Booked    Status = "booked"
	CheckedIn Status = "checked_in"
	Released  Status = "released"
	Cancelled Status = "cancelled"
)

var allowed = map[Status][]Status{
	Booked: {CheckedIn, Released, Cancelled},
}

var ErrBadMove = errors.New("booking: move not allowed")

func (b *Booking) MoveTo(s Status) error {
	if !slices.Contains(allowed[b.Status], s) {
		return fmt.Errorf("%w: %s -> %s", ErrBadMove, b.Status, s)
	}
	b.Status = s
	return nil
}`,
        caption: 'The state machine as data. Every move goes through `MoveTo`, so "checked in after released" fails with an error callers can test with `errors.Is`.',
        lesson: 'l2-interfaces',
      },
    },
    {
      short: 'Race',
      chapter: 'problem',
      title: 'Edge case: the same desk, the same second',
      predict: {
        question: 'Each replica runs "SELECT: is desk 14 free?" and then "INSERT the booking". Ana and Ben tap desk 14 at the same second on different replicas. What can happen?',
        hint: 'Interleave the four statements: both SELECTs first, then both INSERTs.',
      },
      body: [
        'Monday, 08:59:59. Ana and Ben both tap desk 14 for Tuesday. Their requests hit different replicas. Each replica asks "is desk 14 free?", hears "yes", and inserts a booking.',
        'Both get a green tick. On Tuesday two people walk up to one desk. The HLD looked fine; the bug is in how one function talks to the database.',
      ],
      callout: { kind: 'warn', text: 'Check-then-insert is a race whenever two requests can run at once, and in Go they always can.' },
      changes: ['+ Two replicas, two requests', '~ Both see "free", both insert', '~ Double bookings 0 → 23 a week'],
      metrics: { writes: 60, reads: 1200, p95: 70, dupes: 23 },
      scene: {
        entities: raceEntities({ db: { state: 'hot', tags: [{ text: '2 rows: desk 14', tone: 'red', icon: 'alert' }] } }),
        links: raceLinks(),
        flows: [
          { route: ['a1', 'd1'], kind: 'write', rate: 0.8, back: true },
          { route: ['b2', 'd2'], kind: 'write', rate: 0.8, back: true },
        ],
      },
    },
    {
      short: 'Constraint',
      chapter: 'solution',
      title: 'Let the schema say no',
      body: [
        'Put the rule where every replica must pass through it: the database. A unique constraint on `(desk_id, day)` for active bookings means the second insert fails, however the requests interleave.',
        'The store turns that failure into `ErrDeskTaken`; the handler turns `ErrDeskTaken` into `409 Conflict`. Ben sees "someone just took this desk" and picks another. An index on `(user_id, day)` makes "my bookings" fast as well.',
      ],
      callout: { kind: 'tip', text: 'Schemas, constraints and indexes are low-level design too. A constraint is a rule no code path can forget.' },
      changes: ['+ UNIQUE (desk_id, day) for active bookings', '+ Index (user_id, day)', '~ Second insert fails → 409', '~ Double bookings 23 → 0'],
      metrics: { writes: 60, reads: 1200, p95: 72, dupes: 0 },
      scene: {
        entities: raceEntities({
          db: { tags: [{ text: 'UNIQUE (desk_id, day)', tone: 'green', icon: 'lock' }] },
          ben: { tags: [{ text: '409: taken', tone: 'amber' }] },
        }),
        links: raceLinks({ d2: { fail: 0.9 } }),
        flows: [
          { route: ['a1', 'd1'], kind: 'write', rate: 0.8, back: true },
          { route: ['b2', 'd2'], kind: 'write', rate: 0.8 },
        ],
      },
    },
    {
      short: 'Testable',
      chapter: 'insight',
      title: 'Small interfaces make it testable',
      body: [
        'Because the handler only knows `Store` and `Notifier`, a test can hand it a map behind a mutex and a notifier that does nothing. No database, no network, and the whole suite runs in milliseconds.',
        'The double-booking rule gets its own test: book desk 14 twice, expect `201` then `409`. A separate, slower integration test checks that the real Postgres constraint behaves the same way.',
      ],
      changes: ['+ In-memory Store for tests', '+ No-op Notifier', '~ Real Postgres only in integration tests'],
      metrics: { writes: 60, reads: 1200, p95: 72, dupes: 0 },
      scene: {
        entities: lldEntities({
          req: { kind: 'ci', label: 'go test', sub: '0.03 s' },
          store: { label: 'memStore', sub: 'map + sync.Mutex', go: 'Store', state: 'new' },
          notifier: { label: 'nopNotifier', sub: 'does nothing', go: 'Notifier', state: 'new', count: 0 },
          pg: { sub: 'integration tests only' },
        }),
        links: { ...lldLinks, sp: { from: 'store', to: 'pg', style: 'off' } },
        flows: [{ route: ['rh', 'hb', 'bs'], rate: 2.5, back: true }],
      },
      go: {
        code: `func TestSecondBookingConflicts(t *testing.T) {
	h := NewHandler(newMemStore(), nopNotifier{}, fixedNow, slog.Default())
	body := \`{"desk_id":14,"day":"2027-03-02"}\`

	for i, want := range []int{http.StatusCreated, http.StatusConflict} {
		req := httptest.NewRequest(http.MethodPost, "/bookings", strings.NewReader(body))
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != want {
			t.Fatalf("booking %d: got %d, want %d", i+1, rec.Code, want)
		}
	}
}`,
        caption: '`httptest` drives the real handler with fake dependencies. The edge case from the design review is now a test that runs on every commit.',
        lesson: 'l3-http-testing-handlers',
      },
    },
    {
      short: 'Retries',
      chapter: 'case',
      title: 'Case: a retry crosses both levels',
      predict: {
        question: 'Ana\'s booking is saved, but the reply is lost and her app retries the same request. With the unique constraint in place, what does she see?',
        hint: 'The database cannot tell "Ana again" from "someone else" unless the request says so.',
      },
      body: [
        'Ana books from a train. Her request reaches the server and the booking is saved, but the reply is lost in a tunnel. The app retries. The retry hits the unique constraint and Ana is told "desk taken", by her own booking.',
        'The HLD said "clients retry on timeout". The LLD has to make that safe. The app sends an `Idempotency-Key` header; the service stores the key with the result in the same transaction, and a repeat with the same key gets the original `201` back.',
      ],
      callout: { kind: 'insight', text: 'A decision at one level often needs an answer at the other. Retries in the HLD mean idempotency in the LLD.' },
      changes: ['+ Idempotency-Key on POST /bookings', '+ Keys stored with the booking', '~ Retry returns the first result'],
      metrics: { writes: 60, reads: 1200, p95: 72, dupes: 0 },
      scene: {
        ...hld({
          users: { tags: [{ text: 'reply lost', tone: 'amber', icon: 'replay' }] },
          db: { tags: [{ text: 'UNIQUE (desk_id, day)', icon: 'lock' }, { text: 'idempotency keys', tone: 'green', icon: 'key' }] },
        }),
        flows: [
          { route: ['ug', 'ga', 'ad'], pattern: ['mine', 'retry'], rate: 1.2, back: true },
          { route: ['aq', 'qw', 'wm'], kind: 'msg', rate: 0.5 },
        ],
      },
    },
    {
      short: 'Session',
      chapter: 'technique',
      title: 'How a design session moves',
      body: [
        'A good design session switches levels on purpose. Start with the brief and the numbers. Agree the API and the data model. Draw the boxes. Then zoom into the one or two boxes where the risk is, here the booking rules, and finish by breaking things: what if this dies, what if that retries?',
        'The common mistake is starting at the wrong level: arguing about package names before anyone knows whether email is synchronous, or drawing twenty boxes for a system one Go binary could run.',
        'Write the result down as a short design doc: the requirements and numbers, the diagram, each decision with the alternative you rejected, and the operational side. Which metrics and alerts tell you it is healthy, how it rolls out, and what it costs. A reviewer can disagree with a written trade-off; nobody can review a decision that only lived in a meeting.',
      ],
      callout: { kind: 'tip', text: 'The next three stories follow this order: brief, numbers, API, data, boxes, deep dives, failures.' },
      changes: ['~ Tags show the order of the session'],
      metrics: { writes: 60, reads: 1200, p95: 72, dupes: 0 },
      scene: hld({
        users: { tags: [{ text: '1 brief', icon: 'list' }, { text: '2 numbers', icon: 'hash' }] },
        gw: { tags: [{ text: '3 API', icon: 'file' }] },
        db: { tags: [{ text: '4 data model', icon: 'database' }] },
        api: { tags: [{ text: '5 boxes', icon: 'layers' }, { text: '6 deep dive', icon: 'search' }] },
        mail: { tags: [{ text: '7 failures', icon: 'alert' }] },
      }),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'The HLD is the map: boxes, arrows, stores, and the trade-off behind each one. The LLD is the inside of a box: types, interfaces with injected dependencies, states, schemas and the edge cases where most bugs live. Contracts join them, and changing one is a conversation, not a commit.',
        'Next, the whole method on a real product: **Design a URL Shortener**.',
      ],
      metrics: { writes: 60, reads: 1200, p95: 72, dupes: 0 },
      scene: hld(),
    },
  ],
  lessons: ['b8-sd-method', 'b2-arch-clean-dependency-rule', 'l3-di-constructor', 'l2-interface-design', 'l5-repository', 'b2-api-pagination-idempotency'],
  goTakeaway:
    'Go makes the low level of a design explicit. Each box in the HLD is usually one binary, and inside it a handler struct receives its dependencies through a constructor; the database, clock and event publisher sit behind small interfaces declared by the package that uses them, which is what lets `httptest` and an in-memory fake test the rules without a database. States become typed constants with one function that moves between them, edge cases become sentinel errors checked with `errors.Is`, and contracts become exported request, response and event types that you change with care.',
  thinking: {
    model: 'One design, two zoom levels. The high level decides what talks to what and what breaks if a box dies; the low level decides what each box does when inputs arrive at once, twice or in the wrong order. Pick the level the current risk lives at, and switch on purpose.',
    questions: [
      'What must the system do, and how well: latency, availability, correctness, cost?',
      'What do the rough numbers say: is the hard part scale, or correctness, or something else?',
      'For each arrow: is it synchronous, and what happens to the caller when the other side is slow or gone?',
      'Which rule must never break, and where is it enforced so that every code path passes through it?',
      'What happens when this request arrives twice, at the same time as another, or after a state has moved on?',
      'Which contracts do other teams depend on, and how would we change one safely?',
    ],
    approach: [
      'Turn the brief into functional and non-functional requirements, then estimate peak reads, writes and storage.',
      'Draw the HLD: boxes, stores, arrows, and which arrows are synchronous. Name the alternative rejected for each.',
      'Pin the contracts on the arrows: endpoints, status codes, event fields, versioning.',
      'Zoom into the riskiest box: types, interfaces, states and allowed moves, schema, constraints and indexes.',
      'Break it on purpose at both levels: concurrent requests, retries, dependency outages.',
      'Write it down with the operational side: metrics, alerts, rollout and cost.',
    ],
    rulesOfThumb: [
      'Let the numbers decide which level deserves the time; small numbers mean the risk is in the logic.',
      'Put invariants in the database (constraints, transactions), not in a check-then-act in code.',
      'If the HLD says "clients retry", the LLD owes an idempotency key.',
      'Anything a user does not need before the reply can usually leave the request path.',
      'Changing a box is a commit; changing a contract is a conversation.',
    ],
    misconceptions: [
      { myth: 'Once the boxes and arrows look right, the design is done.', reality: 'Most production bugs live inside a box: races, retries and unplanned state changes the diagram never shows.' },
      { myth: 'Low-level design means drawing class diagrams.', reality: 'In Go it is mostly small interfaces, injected dependencies, explicit states, error values and the schema, chosen to make edge cases impossible or testable.' },
    ],
    models: ['invariants-first', 'boundaries-and-contracts', 'estimate-first'],
  },
  modelNote: 'A conceptual model: the company, its numbers and the latency figures are illustrative, packet rates are slowed down so they can be followed, and SQL details are described rather than tied to one driver.',
}
