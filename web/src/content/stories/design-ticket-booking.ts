import type { SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Every entity the design ever uses, at a fixed place, so ids animate between steps.
const base: Record<string, SceneEntity> = {
  fans: { kind: 'users', x: -14, y: 1, count: 10, label: 'fans', sub: 'want 2–6 seats each' },
  bot: { kind: 'user', x: -11, y: 7, label: 'scalper bots', sub: 'scripted buyers' },
  edge: { kind: 'gateway', x: -9, y: -4, label: 'edge', sub: 'TLS, limits, checks' },
  room: { kind: 'queue', x: -5, y: -1, label: 'waiting room', sub: 'admits at a set rate', count: 8, capacity: 10 },
  api: { kind: 'server', x: 1, y: -1, label: 'booking-svc', sub: 'Go, stateless', go: 'http.Server', load: 0.4 },
  db: { kind: 'db', x: 8, y: 0, label: 'seats + orders', sub: 'Postgres primary', load: 0.4 },
  seatmap: { kind: 'cache', x: 2, y: -8, label: 'seat map cache', sub: 'snapshot every 2 s' },
  pay: { kind: 'service', x: 2, y: 7, label: 'payment provider', sub: 'external API' },
  sweeper: { kind: 'worker', x: 8, y: 6, label: 'hold sweeper', sub: 'frees expired holds' },
  monitor: { kind: 'monitor', x: -7, y: 9, label: 'on-sale dashboard', sub: 'invariants + funnel' },
}

const allLinks: Record<string, SceneLink> = {
  fa: { from: 'fans', to: 'api' },
  fe: { from: 'fans', to: 'edge' },
  be: { from: 'bot', to: 'edge' },
  er: { from: 'edge', to: 'room' },
  ra: { from: 'room', to: 'api', label: 'admission token' },
  ad: { from: 'api', to: 'db' },
  es: { from: 'edge', to: 'seatmap', via: [[-9, -8]] },
  sm: { from: 'seatmap', to: 'db', style: 'dashed', via: [[8, -8]] },
  ap: { from: 'api', to: 'pay' },
  sd: { from: 'sweeper', to: 'db' },
  ma: { from: 'monitor', to: 'api', style: 'dashed' },
  mr: { from: 'monitor', to: 'room', style: 'dashed' },
}

type Over = Partial<Record<string, Partial<SceneEntity>>>

/** Entities by id, with per-step overrides. */
const ents = (ids: string[], o: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...o[id] }]))

/** Links by id, with per-step overrides. Only links whose ends are present should be listed. */
const links = (ids: string[], o: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...o[id] }]))

const ghostApi = { label: 'booking system', sub: 'not designed yet', state: 'ghost' as const, go: undefined, load: undefined }
const front = ['fans', 'edge', 'room', 'api', 'db']
const frontLinks = ['fe', 'er', 'ra', 'ad']
const admitted = (rate = 1.2) => ({ route: ['ra', 'ad'], kind: 'write' as const, rate, back: true })
const arriving = (rate = 4) => ({ route: ['fe', 'er'], rate })
const mapReads = (rate = 3) => ({ route: ['fe', 'es'], rate, back: true })

export const story: Story = {
  id: 'design-ticket-booking',
  part: 'whole-systems',
  title: 'Design a Ticket Booking System',
  summary: 'A flash sale for 50,000 seats: holds that expire, a waiting room, no double booking, and payments that may fail.',
  minutes: 14,
  level: 'advanced',
  metrics: [
    { id: 'online', label: 'Fans online', unit: 'count' },
    { id: 'p99', label: 'Reserve p99', unit: 'ms', good: 'low' },
    { id: 'twice', label: 'Seats sold twice', unit: 'count', good: 'low' },
    { id: 'sold', label: 'Seats sold', unit: 'count', good: 'high' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'write', label: 'seat claim' },
    { kind: 'mine', label: 'two fans, one seat' },
    { kind: 'msg', label: 'admitted fan' },
    { kind: 'heavy', label: 'payment' },
    { kind: 'slow', label: 'hold released' },
    { kind: 'retry', label: 'impatient refresh' },
    { kind: 'ping', label: 'metrics scrape' },
    'fail',
  ],
  goals: [
    { text: 'Turn an on-sale brief into numbers that expose the real bottleneck', step: 1 },
    { text: 'Why read-then-write double books, and how a conditional update cannot', step: 3 },
    { text: 'Holds with an expiry, freed lazily and by a sweeper', step: 5 },
    { text: 'A waiting room that admits fans at the rate checkout can absorb', step: 7 },
    { text: 'Idempotent confirm and payment, and what to do with a late success', step: 10 },
    { text: 'Layered defences against bots, and what to watch on sale day', step: 12 },
  ],
  steps: [
    {
      short: 'The brief',
      chapter: 'setup',
      title: 'The brief: one stadium, one morning',
      body: [
        'A promoter sells a stadium tour. Each show has **50,000 assigned seats**, and sales open for everyone at 10:00. Fans pick seats on a map, have a few minutes to pay, and get e-tickets.',
        '**Must do:** show the seat map, hold the seats a fan picked while they pay, take payment, issue tickets, cap each account at 6 seats. **Must be:** never sell one seat to two people, survive the opening minute, feel fair, and tell people quickly when it is over. The seat map may be a second or two out of date.',
      ],
      callout: { kind: 'tip', text: 'Write the one rule that may never break before anything else. Here it is "one seat, at most one buyer". Every later choice is checked against it.' },
      scene: {
        entities: ents(['fans', 'api'], { api: ghostApi }),
        links: links(['fa'], { fa: { style: 'dashed' } }),
        flows: [{ route: ['fa'], rate: 2, back: true }],
      },
    },
    {
      short: 'Numbers',
      chapter: 'setup',
      title: 'Put numbers on the opening minute',
      predict: {
        question: 'One million fans want 50,000 seats. Which number limits how fast we can sell: web servers, database writes, or something else?',
        hint: 'Count how many seats there are to write, and how many payments per second an outside provider will take.',
      },
      body: [
        'Assume about **1 million fans** are online at 10:00 and each wants three seats, so demand is roughly 60 times supply. If everyone refreshes the seat map every 5 seconds, that is **200,000 reads a second**. Writes are tiny by comparison: 50,000 seats means at most about 17,000 orders, ever.',
        'Say a fan spends about 3 minutes in checkout and the payment provider is comfortable with around 300 payments a second (an illustrative limit you would agree with them in advance). Then the whole show could sell in a few minutes, and the real limits are the **payment rate** and how many people can be in checkout at once, not CPU.',
      ],
      callout: { kind: 'insight', text: 'Most visitors will leave without a ticket. The design is mostly about saying "wait" and "sold out" fairly and cheaply, and saying "yes" exactly once per seat.' },
      changes: ['+ ~1 M fans for 50k seats', '+ ~200k seat-map reads/s if unchecked', '+ ≤ ~17k orders in total', '+ Payments: ~300/s (illustrative)'],
      metrics: { online: 1000000 },
      scene: {
        entities: ents(['fans', 'api'], {
          fans: { tags: [{ text: '1M at 10:00', icon: 'users' }] },
          api: { ...ghostApi, tags: [{ text: '50,000 seats', icon: 'database' }, { text: '~300 payments/s', icon: 'gauge' }] },
        }),
        links: links(['fa'], { fa: { style: 'dashed' } }),
        flows: [{ route: ['fa'], rate: 5, back: true }],
      },
    },
    {
      short: 'First draft',
      chapter: 'solution',
      title: 'The simplest design that works',
      body: [
        'A stateless Go service and one Postgres table: `seats(event_id, seat_id, status, hold_id, held_until, order_id)` with status `free`, `held` or `sold`. `GET /events/{id}/seats` reads the map. `POST /holds` checks the chosen seats are free and marks them held.',
        'On a quiet Tuesday this works. We test it with a script that sends 2,000 fans at once at the same section, which is exactly what 10:00 will look like.',
      ],
      changes: ['+ booking-svc (Go)', '+ seats table: free, held, sold', '+ GET seat map, POST hold'],
      metrics: { online: 1000000, p99: 40, twice: 0, sold: 0 },
      scene: {
        entities: ents(['fans', 'api', 'db'], { api: { state: 'new' }, db: { state: 'new', tags: [{ text: 'seats table', icon: 'database' }] } }),
        links: links(['fa', 'ad']),
        flows: [{ route: ['fa', 'ad'], rate: 3, back: true }],
      },
    },
    {
      short: 'Race',
      chapter: 'problem',
      title: 'Two fans, one seat, one millisecond',
      predict: {
        question: 'Two requests for seat F12 arrive together. Both run `SELECT status` and see `free`. Then both run `UPDATE ... SET status = \'held\'`. What ends up in the table?',
        hint: 'Nothing between the read and the write stops the other request from doing the same.',
      },
      body: [
        'The handler reads the row, decides in Go that the seat is free, then writes. Between the read and the write, another request can read the same `free`. Both write `held`, the second write silently wins, and **both fans see "your seats are held"**. Later both pay.',
        'The load test sold 212 seats twice. Default `READ COMMITTED` isolation allows this. A Go `sync.Mutex` does not fix it either: there are several booking-svc instances, and a lock inside one process means nothing to the others.',
      ],
      callout: { kind: 'warn', text: 'Check-then-act across two statements is the classic race. If the decision is made outside the database, the database cannot protect it.' },
      changes: ['~ Load test: 2,000 fans, one section', '+ 212 seats sold twice', '~ Read in one statement, write in another'],
      metrics: { online: 1000000, p99: 55, twice: 212, sold: 0 },
      scene: {
        entities: ents(['fans', 'api', 'db'], {
          api: { load: 0.6, tags: [{ text: 'read, then write', tone: 'amber', icon: 'alert' }] },
          db: { load: 0.6, tags: [{ text: 'F12 held twice', tone: 'red', icon: 'alert' }] },
        }),
        links: links(['fa', 'ad']),
        flows: [{ route: ['fa', 'ad'], kind: 'mine', rate: 2, back: true }, { route: ['ad'], kind: 'write', rate: 1.5 }],
      },
    },
    {
      short: 'Atomic claim',
      chapter: 'solution',
      title: 'Let the database decide, in one statement',
      body: [
        'Put the condition inside the write: `UPDATE seats SET status = \'held\' ... WHERE seat_id = $1 AND status = \'free\'`. The row lock makes concurrent updates of one row take turns, and the second one re-checks the condition after the first commits (PostgreSQL does this under READ COMMITTED; check your database\'s rules), finds `held`, and changes **0 rows**. Rows affected tells us who won. For several seats, claim them in one transaction, in sorted order so two buyers cannot deadlock, and roll back if any seat was lost.',
        'Two other correct shapes: `SELECT ... FOR UPDATE` locks rows before you decide (and `FOR UPDATE SKIP LOCKED` lets a "best available" search skip seats another buyer is claiming instead of waiting for them). Or put a fast gate in Redis with `SET seat:F12 hold-id NX EX 600`, or a Lua script for several seats at once; then the database confirm must still check the hold, because two stores can disagree.',
      ],
      callout: { kind: 'insight', text: 'The invariant lives where the data lives. A conditional write turns "hope nobody else is here" into "exactly one of us changes the row".' },
      changes: ['~ Claim = UPDATE … WHERE status = free', '+ Check rows affected, roll back on loss', '+ Seats claimed in sorted order', '~ Sold twice: 212 → 0'],
      metrics: { online: 1000000, p99: 35, twice: 0, sold: 0 },
      scene: {
        entities: ents(['fans', 'api', 'db'], {
          api: { tags: [{ text: 'rows affected = 1?', icon: 'check' }] },
          db: { tags: [{ text: 'UPDATE … WHERE free', tone: 'green', icon: 'lock' }] },
        }),
        links: links(['fa', 'ad'], { ad: { fail: 0.15 } }),
        flows: [{ route: ['fa', 'ad'], kind: 'write', rate: 2.5, back: true }],
      },
      go: {
        code: `func (s *Store) Hold(ctx context.Context, event int64, seats []string, hold string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() // no-op after Commit

	slices.Sort(seats) // same lock order for everyone: no deadlocks
	for _, seat := range seats {
		res, err := tx.ExecContext(ctx, \`UPDATE seats
			SET status = 'held', hold_id = $1, held_until = now() + interval '10 minutes'
			WHERE event_id = $2 AND seat_id = $3
			  AND (status = 'free' OR (status = 'held' AND held_until < now()))\`,
			hold, event, seat)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil || n != 1 {
			return ErrTaken // the deferred Rollback frees seats claimed so far
		}
	}
	return tx.Commit()
}`,
        caption: 'Each `UPDATE` claims one seat only if it is free or its hold has run out; `RowsAffected` says whether we won. All-or-nothing comes from the transaction.',
        lesson: 'l5-transactions',
      },
    },
    {
      short: 'Holds expire',
      chapter: 'technique',
      title: 'A hold is a lease, not a sale',
      body: [
        'A held seat is off the market, so a hold must end on its own. Each hold gets `held_until`, here 10 minutes, and the fan sees a countdown. Expiry works two ways: **lazily**, because the claim statement already treats an expired hold as free, and **actively**, because a sweeper resets expired holds every few seconds so the seat map shows them as free again.',
        'Release early when you can: a fan who closes checkout or whose card is declined gives the seats back at once instead of after ten minutes. The sweeper works in small batches with an index on `held_until`, so it never locks a large part of the table.',
      ],
      callout: { kind: 'tip', text: 'Use the database clock (`now()`) for expiry, not each server\'s clock. Different machines disagree by a little, and a little is enough for an argument about one seat.' },
      changes: ['+ held_until on every hold (10 min)', '+ Lazy expiry inside the claim', '+ Sweeper frees expired holds in batches', '+ Early release on cancel or decline'],
      metrics: { online: 1000000, p99: 35, twice: 0, sold: 0 },
      scene: {
        entities: ents(['fans', 'api', 'db', 'sweeper'], {
          db: { tags: [{ text: 'held_until', icon: 'timer' }] },
          sweeper: { state: 'new', tags: [{ text: 'every 5 s', icon: 'clock' }] },
        }),
        links: links(['fa', 'ad', 'sd']),
        flows: [{ route: ['fa', 'ad'], kind: 'write', rate: 2, back: true }, { route: ['sd'], kind: 'slow', rate: 0.6 }],
      },
    },
    {
      short: 'Herd',
      chapter: 'problem',
      title: 'Problem: 10:00:00 arrives all at once',
      predict: {
        question: 'At 10:00 the database is at 100% and p99 is 9 seconds. Would doubling the booking-svc instances help?',
        hint: 'Where is the queue forming? More servers send more queries to the same 50,000 rows.',
      },
      body: [
        'A full-scale rehearsal sends a million simulated fans at 10:00:00. Every one loads the seat map and clicks the best seats in the same second. Database connections run out, lock waits pile up on the front rows, and p99 climbs to 9 seconds. Fans refresh, which doubles the load.',
        'More web servers do not help: they only open more connections to the same database and send more payments to the same provider. Nearly all of this work is wasted, because only a few thousand people can possibly succeed in the first minute.',
      ],
      callout: { kind: 'warn', text: 'Unbounded demand meeting a fixed resource always forms a queue. The only choice is whether the queue is designed, or happens inside your database.' },
      changes: ['~ Rehearsal: 1 M fans at 10:00:00', '+ Pool exhausted, lock waits on front rows', '~ p99 35 ms → 9 s', '+ Refresh storm doubles the load'],
      metrics: { online: 1000000, p99: 9000, twice: 0, sold: 0 },
      scene: {
        entities: ents(['fans', 'api', 'db', 'sweeper'], {
          fans: { count: 12, state: 'hot', tags: [{ text: 'all at 10:00:00', tone: 'red', icon: 'users' }] },
          api: { state: 'hot', load: 1 },
          db: { state: 'hot', load: 1, tags: [{ text: 'pool exhausted', tone: 'red', icon: 'alert' }] },
        }),
        links: links(['fa', 'ad', 'sd'], { fa: { fail: 0.4 } }),
        flows: [{ route: ['fa', 'ad'], pattern: ['heavy', 'retry', 'heavy'], rate: 5 }],
      },
    },
    {
      short: 'Waiting room',
      chapter: 'solution',
      title: 'A waiting room that admits at checkout speed',
      body: [
        'Put a queue in front of booking. Everyone who arrives gets a place and a rough wait. A small admission loop lets people through at the rate checkout can absorb: with about 3 minutes per checkout and room for 50,000 active sessions, that is roughly 280 a second. An admitted fan gets a **signed admission token** (session id, expiry) that booking-svc checks on every call; without one, booking-svc answers `429` and points back to the queue.',
        '**Fairness** is a product choice. A common one: everyone who arrives before opening is put in random order at 10:00, so refreshing at 09:59:59 buys nothing; later arrivals join the back. When the seats are gone or held, stop admitting and tell everyone still waiting right away.',
      ],
      callout: { kind: 'insight', text: 'The queue turns a spike into a steady flow the database was sized for. It is load shedding with manners: people wait in a cheap place, not inside your connection pool.' },
      changes: ['+ Edge in front of everything', '+ Waiting room with positions', '+ Admission at ~280/s, capped by active sessions', '+ Signed admission tokens', '~ p99 9 s → 60 ms'],
      metrics: { online: 1000000, p99: 60, twice: 0, sold: 4000 },
      scene: {
        entities: ents([...front, 'sweeper'], {
          edge: { state: 'new' },
          room: { state: 'new', count: 10, tags: [{ text: 'admit ~280/s', icon: 'gauge' }, { text: 'random order at 10:00', icon: 'list' }] },
          api: { load: 0.55, tags: [{ text: 'token required', icon: 'key' }] },
          db: { load: 0.5 },
        }),
        links: links([...frontLinks, 'sd']),
        flows: [arriving(5), { route: ['ra'], kind: 'msg', rate: 1.2 }, admitted(1)],
      },
      go: {
        code: `// admit lets people through every tick, never more than
// checkout can hold at once.
func (r *Room) admit(ctx context.Context, perTick int, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			free := r.maxActive - int(r.active.Load())
			for range min(perTick, free) {
				sess, ok := r.next() // next session in line
				if !ok {
					break // queue empty, or sold out
				}
				exp := time.Now().Add(15 * time.Minute)
				r.grant(sess, r.sign(sess, exp))
			}
		}
	}
}`,
        caption: 'A ticker paces admissions and `active` (an `atomic.Int64`) caps sessions in checkout. `r.sign` would be an HMAC over session id and expiry, checked by booking-svc.',
        lesson: 'b5-traffic-load-shedding',
      },
    },
    {
      short: 'Seat map',
      chapter: 'technique',
      title: 'Serve the seat map from a snapshot',
      body: [
        'Even admitted fans refresh the map constantly. Instead of querying 50,000 rows per view, a job builds a compact snapshot (sections and free counts, plus a bitmap of free seats per section) every 2 seconds and serves it from a cache at the edge. Database reads for the map drop to one query per section per refresh.',
        'The snapshot is allowed to be stale **because the claim is authoritative**. A fan may click a seat that was taken a second ago; the conditional update says no, and the UI answers "just taken, here are the nearest free seats". Stale reads are fine wherever a correct write stands behind them.',
      ],
      callout: { kind: 'tip', text: 'Ask of every read: what is the worst thing a stale answer causes? Here it is one extra click, so a 2-second-old map is a good trade.' },
      changes: ['+ Seat map snapshot every 2 s', '+ Cached at the edge', '~ Map reads leave the database', '~ "Just taken" answer offers nearby seats'],
      metrics: { online: 1000000, p99: 45, twice: 0, sold: 9000 },
      scene: {
        entities: ents([...front, 'seatmap', 'sweeper'], {
          seatmap: { state: 'new', load: 0.5, tags: [{ text: '≤ 2 s stale', icon: 'clock' }] },
          db: { load: 0.4 },
          api: { load: 0.5 },
        }),
        links: links([...frontLinks, 'es', 'sm', 'sd']),
        flows: [mapReads(4), arriving(3), admitted(1), { route: ['sm'], kind: 'slow', rate: 0.5 }],
      },
    },
    {
      short: 'Pay once',
      chapter: 'technique',
      title: 'Confirm and pay exactly once',
      body: [
        'Checkout is two outside actions that may each be retried: the fan double-clicks or their phone resends, and our call to the payment provider times out with an unknown result. Make both **idempotent**. The client sends an `Idempotency-Key` with confirm; we store one order row per key, so a retry finds the first attempt instead of starting a second.',
        'We pass a key derived from the order to the payment provider too, since providers that support idempotency keys return the original result for a repeated key instead of charging again. Only after a successful charge do we flip seats from `held` to `sold`, and only `WHERE hold_id = $1 AND status = \'held\'`, so the sale is also a conditional write.',
      ],
      callout: { kind: 'insight', text: 'Assume every request arrives twice. A key that names the attempt lets the second one find the first instead of repeating it.' },
      changes: ['+ Payment provider', '+ One order row per Idempotency-Key', '+ Same key passed to the provider', '~ Sell = UPDATE … WHERE hold_id matches'],
      metrics: { online: 1000000, p99: 45, twice: 0, sold: 18000 },
      scene: {
        entities: ents([...front, 'seatmap', 'pay', 'sweeper'], {
          pay: { state: 'new', load: 0.5, tags: [{ text: 'idempotency key', icon: 'key' }] },
          api: { load: 0.5, tags: [{ text: 'one order per key', icon: 'id' }] },
        }),
        links: links([...frontLinks, 'es', 'sm', 'ap', 'sd']),
        flows: [mapReads(2.5), arriving(3), admitted(1), { route: ['ap'], kind: 'heavy', rate: 0.8, back: true }],
      },
      go: {
        code: `func (s *Server) confirm(w http.ResponseWriter, r *http.Request) {
	key := r.Header.Get("Idempotency-Key")
	if key == "" {
		http.Error(w, "missing Idempotency-Key", http.StatusBadRequest)
		return
	}
	// INSERT ... ON CONFLICT (key) DO NOTHING, then read the row back.
	order, err := s.orders.FirstOrCreate(r.Context(), key, r.PathValue("hold"))
	if err == nil && order.Status == "pending" {
		ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
		defer cancel()
		order, err = s.checkout(ctx, order) // charge with key, then sell seats
	}
	if err != nil {
		http.Error(w, "try again with the same key", http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(order)
}`,
        caption: 'A retry with the same key reads the order the first attempt created. If that attempt already finished, it returns the stored result; nothing is charged or sold twice.',
        lesson: 'b2-api-pagination-idempotency',
      },
    },
    {
      short: 'Late payment',
      chapter: 'case',
      title: 'Case: the provider has a slow minute',
      predict: {
        question: 'A fan\'s payment succeeds 11 minutes after their 10-minute hold began, and the sweeper already gave the seat to someone else. What should happen?',
        hint: 'One rule may never break. What can you do for this fan without breaking it?',
      },
      body: [
        'At 10:06 the provider slows down and 40% of charges time out. Holds keep ticking, and some fans are charged after their hold has expired. The rule decides the outcome: the sell statement finds the seats no longer held by this hold and changes 0 rows. If the same seats are still free we claim them again; otherwise we **refund automatically** and offer nearby seats. We never sell the seat twice.',
        'Prevent most of it by ordering time limits: the provider call times out after 30 seconds, and starting payment extends the hold once by a few minutes, so a hold always outlives its payment attempt. A **reconciliation job** asks the provider about every order left `pending` after a timeout and settles it; "unknown" is a state to resolve, not a failure to forget.',
      ],
      callout: { kind: 'warn', text: 'A timeout does not mean the charge failed. Treat it as "unknown", retry with the same key or ask the provider, and only then release or sell.' },
      changes: ['~ Provider: 40% of charges time out', '+ Hold extended once when payment starts', '+ Late success: re-claim or auto-refund', '+ Reconciler settles "pending" orders'],
      metrics: { online: 1000000, p99: 70, twice: 0, sold: 31000 },
      scene: {
        entities: ents([...front, 'seatmap', 'pay', 'sweeper'], {
          pay: { state: 'slow', load: 0.9, tags: [{ text: '40% timeouts', tone: 'amber', icon: 'clock' }] },
          api: { load: 0.6, tags: [{ text: 'pending → ask provider', icon: 'refresh' }] },
          sweeper: { tags: [{ text: 'releasing holds', icon: 'undo' }] },
        }),
        links: links([...frontLinks, 'es', 'sm', 'ap', 'sd'], { ap: { fail: 0.4 } }),
        flows: [mapReads(2), arriving(2.5), admitted(0.8), { route: ['ap'], kind: 'heavy', rate: 1, back: true }, { route: ['sd'], kind: 'slow', rate: 1 }],
      },
    },
    {
      short: 'Bots',
      chapter: 'case',
      title: 'Case: the scalpers show up',
      body: [
        'Resellers run scripts that join the queue from thousands of sessions and try to buy the moment they are admitted. No single defence stops them, so stack several that each raise the cost: require a verified account before the sale, enforce the **6-seat limit per account in the same transaction as the claim**, bind each admission token to one session and let it be used once, and rate limit per account, IP range and device at the edge.',
        'Send suspicious traffic to a challenge (a CAPTCHA-style check or a proof-of-work puzzle) instead of blocking outright, since real fans share IPs on mobile networks. Random queue order at opening already removes the reward for being a millisecond early. Review orders after the sale too: many accounts sharing one card or address is a strong signal.',
      ],
      callout: { kind: 'tip', text: 'You will not reach zero bots. Aim for "a bot gets no better odds than a fan", and measure it after every on-sale.' },
      changes: ['+ Verified accounts before the sale', '+ Seat limit checked inside the claim tx', '+ Tokens bound to one session, single use', '+ Edge rate limits and challenges'],
      metrics: { online: 1000000, p99: 50, twice: 0, sold: 42000 },
      scene: {
        entities: ents(['fans', 'bot', 'edge', 'room', 'api', 'db', 'seatmap', 'pay', 'sweeper'], {
          bot: { state: 'hot', tags: [{ text: '3k sessions', tone: 'red', icon: 'bot' }] },
          edge: { tags: [{ text: 'challenge', icon: 'shield' }, { text: 'per-account limits', icon: 'gauge' }] },
          api: { tags: [{ text: '≤ 6 seats / account', icon: 'ban' }] },
        }),
        links: links(['fe', 'be', 'er', 'ra', 'ad', 'es', 'sm', 'ap', 'sd'], { be: { fail: 0.8 } }),
        flows: [arriving(3), { route: ['be', 'er'], rate: 3 }, admitted(1), mapReads(2), { route: ['ap'], kind: 'heavy', rate: 0.7, back: true }],
      },
    },
    {
      short: 'Sale day',
      chapter: 'insight',
      title: 'Running the on-sale',
      body: [
        '**Before:** rehearse with a load test shaped like 10:00 (a cliff, not a ramp) against production-sized data, pre-scale everything, warm the snapshot cache, and agree payment limits with the provider. **Fail closed:** if the waiting room breaks, nobody is admitted; opening the floodgates would recreate the herd.',
        '**During:** the dashboard shows the invariant first: a query for seats tied to more than one paid order must always return zero, and any non-zero value pages someone. Then the funnel: queue length and wait, admission rate, hold-to-sale conversion, payment errors and latency, database lock waits. A kill switch pauses admission without a deploy.',
        '**After:** reconcile every order with the provider, release orphan holds, and write down what the bots tried.',
      ],
      callout: { kind: 'tip', text: 'Monitor the invariant, not just the symptoms. Latency tells you fans are unhappy; "seats sold twice" tells you the system is wrong.' },
      changes: ['+ Cliff-shaped load test beforehand', '+ Waiting room fails closed', '+ Alert: seats sold twice > 0', '+ Funnel: queue, admits, conversion, payments', '+ Kill switch for admission'],
      metrics: { online: 1000000, p99: 45, twice: 0, sold: 50000 },
      scene: {
        entities: ents([...front, 'seatmap', 'pay', 'sweeper', 'monitor'], {
          monitor: { state: 'new', tags: [{ text: 'sold twice: 0', tone: 'green', icon: 'check' }, { text: 'conversion 71%', icon: 'trend' }] },
          room: { count: 3, tags: [{ text: 'sold out: stop admits', icon: 'flag' }] },
        }),
        links: links([...frontLinks, 'es', 'sm', 'ap', 'sd', 'ma', 'mr']),
        flows: [arriving(2), admitted(0.8), mapReads(2), { route: ['ap'], kind: 'heavy', rate: 0.6, back: true }, { route: ['ma'], kind: 'ping', rate: 0.5, bounce: true }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'The finished design',
      body: [
        'One invariant, one seat per buyer, enforced by conditional writes in the database rather than by checks in Go. Holds are leases with a database-clock expiry, freed lazily and by a sweeper. A waiting room turns a million arrivals into a steady flow that checkout can absorb, with signed tokens and random order at opening. The seat map is a stale-but-safe snapshot, confirm and payment are idempotent, late payments are re-claimed or refunded, bots meet layered limits, and the dashboard watches the invariant first.',
        'Next, a system that must count rather than reserve, at a scale where exact and cheap pull in opposite directions: **Design Ad Click Aggregation**.',
      ],
      metrics: { online: 1000000, p99: 45, twice: 0, sold: 50000 },
      scene: {
        entities: ents([...front, 'seatmap', 'pay', 'sweeper', 'monitor']),
        links: links([...frontLinks, 'es', 'sm', 'ap', 'sd', 'ma']),
        flows: [arriving(3), { route: ['ra'], kind: 'msg', rate: 1 }, admitted(1), mapReads(2), { route: ['ap'], kind: 'heavy', rate: 0.6, back: true }],
      },
    },
  ],
  lessons: ['b3-db-mvcc-locking', 'b3-db-transactions-isolation', 'b2-api-pagination-idempotency', 'b8-design-payments', 'b5-traffic-load-shedding', 'b4-coord-distributed-locks'],
  goTakeaway:
    'In Go the seat rule lives in SQL, not in a `sync.Mutex`: a `database/sql` transaction runs one conditional `UPDATE` per seat in sorted order, reads `res.RowsAffected()` and returns a sentinel like `ErrTaken` that the handler turns into "just taken" with `errors.Is`. Every handler takes `r.Context()` and wraps outside calls in `context.WithTimeout`, with the payment timeout kept shorter than the hold. The waiting room\'s admission loop is a `time.Ticker` in a `select` with `ctx.Done()`, capped by an `atomic.Int64` of active sessions, and admission tokens are an HMAC (`crypto/hmac`) over the session id and expiry that any instance can verify without shared state.',
  thinking: {
    model: 'A flash sale is a tiny amount of inventory behind a huge queue. Protect one invariant (each seat has at most one buyer) with atomic writes where the data lives, and design the queue on purpose so demand reaches that write at a pace it can handle.',
    questions: [
      'What rule may never break, and which single component can enforce it atomically?',
      'How much demand arrives versus how much can possibly succeed, and where will the excess wait?',
      'What is the real bottleneck: compute, the hot rows, or an outside dependency like payments?',
      'How long is a seat out of the market while someone decides, and who ends that hold if they vanish?',
      'Which requests can arrive twice or have an unknown outcome, and how is each made idempotent?',
      'Who is trying to cheat, and what does a bot gain from each part of the flow?',
    ],
    approach: [
      'Write the invariant and the may-be-stale items from the brief before drawing.',
      'Estimate arrivals, seats, orders and the payment rate; find the smallest of them.',
      'Make the claim a single conditional write and check rows affected; never decide outside the database.',
      'Give every hold an expiry on one clock, and order timeouts so the hold outlives the payment attempt.',
      'Put a waiting room in front sized to checkout capacity, then cache every read that a correct write stands behind.',
      'Walk retries, timeouts, late successes and bots through the flow, and decide what to watch on the day.',
    ],
    rulesOfThumb: [
      'If two requests can both read "free" before either writes, you have a race; move the check into the write.',
      'Admit work at the rate of your slowest dependency; a designed queue beats one that forms in your connection pool.',
      'Stale reads are fine when an authoritative write stands behind them; stale writes never are.',
      'Every hold, lease or lock needs an expiry and an early-release path.',
      'A timeout is an unknown outcome, not a failure: retry with the same key or ask, then decide.',
    ],
    misconceptions: [
      { myth: 'A mutex in the booking service stops double booking.', reality: 'It only orders goroutines inside one process. With several instances, the database row (or another shared store) must make the decision.' },
      { myth: 'More servers fix an on-sale meltdown.', reality: 'The limits are 50,000 rows and the payment rate. More servers send more contention to the same places; a waiting room is what helps.' },
      { myth: 'If the payment call timed out, the charge failed and the seat can be released.', reality: 'The charge may have gone through. Settle the unknown with the idempotency key or a status query before releasing or refunding.' },
    ],
    models: ['invariants-first', 'everything-is-a-queue', 'assume-it-happens-twice'],
  },
  modelNote: 'A conceptual model: fan counts, rates, the payment limit, latencies and conversion are illustrative round numbers, packet rates are slowed down so they can be followed, and real ticketing systems differ in queueing, fairness and anti-bot policy.',
}
