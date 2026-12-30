import type { Incident } from '../../types/practice.ts'
import type { Scene, SceneEntity, SceneFlow, SceneLink } from '../../types/story.ts'

// A travel site books a trip as three calls: flight, hotel, car. Each call goes to a separate
// Go service with its own database, and each service books with an outside partner.
type E = Partial<SceneEntity>

// Laid out in screen space: sx grows to the right of the screen, sy grows down it.
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })
const traveler = (x: E = {}): SceneEntity => ({ kind: 'user', ...at(-27, 0), label: 'Traveler', sub: 'books a trip', ...x })
const trip = (x: E = {}): SceneEntity => ({ kind: 'service', ...at(-13, 0), label: 'trip service', sub: 'runs the booking', go: 'http.Client', load: 0.4, ...x })
const flight = (x: E = {}): SceneEntity => ({ kind: 'service', ...at(0, -17), label: 'flights', sub: 'own Postgres', load: 0.4, ...x })
const hotel = (x: E = {}): SceneEntity => ({ kind: 'service', ...at(0, 0), label: 'hotels', sub: 'own Postgres', load: 0.4, ...x })
const car = (x: E = {}): SceneEntity => ({ kind: 'service', ...at(0, 17), label: 'cars', sub: 'own Postgres', load: 0.4, ...x })
const airline = (x: E = {}): SceneEntity => ({ kind: 'gateway', ...at(14, -17), label: 'airline API', sub: 'partner', ...x })
const chain = (x: E = {}): SceneEntity => ({ kind: 'gateway', ...at(14, 0), label: 'hotel chain API', sub: 'partner', ...x })
const rental = (x: E = {}): SceneEntity => ({ kind: 'gateway', ...at(14, 17), label: 'car rental API', sub: 'partner', ...x })

interface Opts {
  t?: E
  f?: E
  h?: E
  c?: E
  air?: E
  htl?: E
  rent?: E
  /** share of car bookings that fail at the partner */
  carFail?: number
  extra?: { entities?: Record<string, SceneEntity>; links?: Record<string, SceneLink>; flows?: SceneFlow[] }
}

const scene = (o: Opts): Scene => ({
  entities: {
    traveler: traveler(),
    trip: trip(o.t),
    flight: flight(o.f),
    hotel: hotel(o.h),
    car: car(o.c),
    airline: airline(o.air),
    chain: chain(o.htl),
    rental: rental(o.rent),
    ...o.extra?.entities,
  },
  links: {
    ut: { from: 'traveler', to: 'trip' },
    tf: { from: 'trip', to: 'flight', label: '1 · flight' },
    th: { from: 'trip', to: 'hotel', label: '2 · hotel' },
    tc: { from: 'trip', to: 'car', label: '3 · car' },
    fa: { from: 'flight', to: 'airline' },
    hc: { from: 'hotel', to: 'chain' },
    cr: { from: 'car', to: 'rental', fail: o.carFail ?? 0 },
    ...o.extra?.links,
  },
  flows: [
    { route: ['ut'], rate: 0.8, kind: 'req', back: true },
    { route: ['tf', 'fa'], rate: 0.8, kind: 'req', back: true },
    { route: ['th', 'hc'], rate: 0.8, kind: 'req', back: true },
    { route: ['tc', 'cr'], rate: 0.8, kind: 'req' },
    ...(o.extra?.flows ?? []),
  ],
})

const held = (text: string): E => ({ tags: [{ text, tone: 'amber', icon: 'clock' }] })
const carDown: E = { state: 'slow', tags: [{ text: 'partner timeout', tone: 'red', icon: 'timer' }] }

export const item: Incident = {
  id: 'half-trip',
  kind: 'incident',
  title: 'Two thirds of a trip',
  blurb: 'The flight and the hotel are booked, the car fails, and the traveler is told nothing worked.',
  part: 'architecture',
  level: 'advanced',
  minutes: 5,
  legend: [
    { kind: 'req', label: 'booking call' },
    'res',
    { kind: 'write', label: 'saga log entry' },
    { kind: 'retry', label: 'compensation (undo)' },
  ],
  gauges: [
    { key: 'orphans', label: 'Orphan holds a week' },
    { key: 'dupes', label: 'Double bookings a week' },
    { key: 'p95', label: 'Booking p95' },
    { key: 'support', label: 'Support tickets a day' },
  ],
  brief: [
    'A travel site sells trips. The Go `trip` service books one in three calls: `flights`, then `hotels`, then `cars`. Each is a separate service with its **own Postgres**, and each one books with an outside partner (an airline, a hotel chain, a car rental firm) over HTTP.',
    'When the car partner times out, `trip` returns an error and stops. The seat and the room it already booked stay booked: about **210 orphan holds a week**, many of them charged. Travelers who see the error press "Book" again and get a second seat and a second room, about **40 times a week**. Support spends most of its day cancelling by hand.',
  ],
  ask: 'How should a trip be booked?',
  start: {
    scene: scene({
      t: { tags: [{ text: 'trip T-4471: 2 of 3, then error', tone: 'red', icon: 'alert' }] },
      f: { tags: [{ text: 'seat booked', tone: 'green', icon: 'check' }] },
      h: { tags: [{ text: 'room booked', tone: 'green', icon: 'check' }] },
      c: carDown,
      air: held('seat 22A, no trip'),
      htl: held('room 508, no trip'),
      rent: { state: 'down' },
      carFail: 0.9,
    }),
    values: { orphans: ['~210', 'bad'], dupes: ['~40', 'bad'], p95: ['1.4 s', 'good'], support: ['~35', 'bad'] },
  },
  options: [
    {
      text: 'Make it atomic: one distributed transaction (two-phase commit) across the three databases',
      verdict: 'bad',
      title: 'Atomic on paper, stuck in practice',
      why: [
        'Two-phase commit asks all three databases to **prepare**, then commits only if all say yes. Prepared rows stay locked until the coordinator decides. When the car service hangs on its partner, the flight and hotel databases sit with locked rows; if the coordinator crashes between the phases, those rows stay in doubt until it comes back. p95 nearly triples and every trip now needs all three services up at once.',
        'Worst of all, it does not reach the real bookings. The airline, hotel chain and rental firm are not in your transaction, so aborting it does not give back the seat already held at the airline. The orphans move outside, and retries still double book.',
      ],
      scene: scene({
        t: { tags: [{ text: 'coordinator: waiting', tone: 'amber', icon: 'hourglass' }] },
        f: { state: 'slow', tags: [{ text: 'prepared · rows locked', tone: 'amber', icon: 'lock' }] },
        h: { state: 'slow', tags: [{ text: 'prepared · rows locked', tone: 'amber', icon: 'lock' }] },
        c: { state: 'slow', tags: [{ text: 'cannot prepare', tone: 'red', icon: 'timer' }] },
        air: held('seat held · not in the tx'),
        htl: held('room held · not in the tx'),
        rent: { state: 'down' },
        carFail: 0.9,
      }),
      values: { orphans: ['~150, at the partners', 'bad'], dupes: ['~40', 'bad'], p95: ['3.8 s', 'bad'], support: ['~30 + stuck locks', 'bad'] },
      see: { story: 'sagas', step: 2 },
    },
    {
      text: 'Leave the flow alone; add a nightly script and a support runbook to cancel orphans',
      verdict: 'bad',
      title: 'The mess is now a job description',
      why: [
        'The script finds holds with no finished trip and cancels them the next morning. By then many fares have changed or the cancellation fee applies, and travelers have been charged overnight.',
        'Double bookings are still created every time someone presses "Book" twice, because nothing tells the partners that the second call is the same trip. Support load barely moves.',
      ],
      scene: scene({
        t: { tags: [{ text: 'error: try again', tone: 'red', icon: 'alert' }] },
        f: { tags: [{ text: 'seat booked twice', tone: 'red', icon: 'replay' }] },
        h: { tags: [{ text: 'room booked twice', tone: 'red', icon: 'replay' }] },
        c: carDown,
        air: held('released next morning'),
        htl: held('released next morning'),
        rent: { state: 'down' },
        carFail: 0.9,
        extra: {
          entities: { script: { kind: 'job', ...at(-13, -19), label: 'nightly cleanup', sub: 'runs 03:00', tags: [{ text: 'cancels a day late', tone: 'amber', icon: 'clock' }] } },
          links: { sf: { from: 'script', to: 'flight', style: 'dashed' } },
        },
      }),
      values: { orphans: ['~210, released next day', 'bad'], dupes: ['~40', 'bad'], p95: ['1.4 s', 'good'], support: ['~33 + a script to own', 'bad'] },
      see: { story: 'sagas', step: 8 },
    },
    {
      text: 'Run it as a saga: log each step, undo finished steps in reverse when one fails, and send an idempotency key with every call',
      verdict: 'best',
      title: 'That\'s the fix',
      why: [
        '`trip` now records each step in a **saga log** before and after it runs. When the car partner fails, it runs the **compensations** in reverse: release room 508, then cancel seat 22A. Each call carries a key such as `T-4471/hotel`, so a retry by the traveler or by `trip` returns the booking that already exists instead of making a second one.',
        'A timeout is treated as *unknown*: `trip` retries with the same key or asks the partner for the booking\'s status before it undoes anything. Two costs remain. There is no isolation, so for about 30 seconds the room looked taken. And an undo can fail (a non-refundable fare), so those few go to a person with the whole history in the log.',
      ],
      scene: scene({
        t: { tags: [{ text: 'car failed → compensating', tone: 'blue', icon: 'undo' }, { text: 'key T-4471/<step>', tone: 'violet', icon: 'key' }] },
        f: { tags: [{ text: 'seat cancelled', tone: 'blue', icon: 'undo' }] },
        h: { tags: [{ text: 'room released', tone: 'blue', icon: 'undo' }] },
        c: carDown,
        air: { tags: [{ text: 'seat 22A free again', tone: 'green', icon: 'check' }] },
        htl: { tags: [{ text: 'room 508 free again', tone: 'green', icon: 'check' }] },
        rent: { state: 'down' },
        carFail: 0.9,
        extra: {
          entities: { log: { kind: 'log', ...at(-13, 17), label: 'saga log', sub: 'step, status, key', state: 'new' } },
          links: { tl: { from: 'trip', to: 'log' } },
          flows: [
            { route: ['tl'], rate: 1, kind: 'write' },
            { route: ['th', 'hc'], rate: 0.5, kind: 'retry' },
            { route: ['tf', 'fa'], rate: 0.5, kind: 'retry' },
          ],
        },
      }),
      values: { orphans: ['0, undone in ~30 s', 'good'], dupes: ['0', 'good'], p95: ['1.5 s', 'good'], support: ['~2 (undo failed)', 'good'] },
      see: { story: 'sagas', step: 3 },
      go: {
        code: `type step struct {
	name     string
	do, undo func(ctx context.Context, key string) error
}

func (o *Orchestrator) run(ctx context.Context, tripID string, steps []step) error {
	for i, s := range steps {
		o.log.Save(ctx, tripID, s.name, "started") // durable: a restart resumes here
		if err := s.do(ctx, tripID+"/"+s.name); err != nil {
			for j := i - 1; j >= 0; j-- { // undo in reverse order
				u := steps[j]
				if uerr := u.undo(ctx, tripID+"/"+u.name+"/undo"); uerr != nil {
					return fmt.Errorf("undo %s: %w", u.name, uerr) // retried, then a person
				}
				o.log.Save(ctx, tripID, u.name, "compensated")
			}
			return fmt.Errorf("trip %s: %s failed: %w", tripID, s.name, err)
		}
		o.log.Save(ctx, tripID, s.name, "done")
	}
	return nil
}`,
        caption: 'An orchestrated saga: every step has an undo, the log makes it resumable after a crash, and the per-step key makes retries safe. Each service must store the key and return the earlier result when it sees it again.',
        lesson: 'b4-dist-sagas-idempotency',
      },
    },
    {
      text: 'Merge the three services\' tables into one shared database so a single transaction covers the whole trip',
      verdict: 'bad',
      title: 'One transaction around the wrong thing',
      why: [
        'Now the three local rows commit or roll back together, which is tidy. But the bookings that matter live at the airline, the hotel chain and the rental firm. Rolling back your rows does not cancel seat 22A, so the orphans are still there, just harder to see.',
        'You also paid for it: three teams share one schema, every migration needs all of them, and the shared database is now the thing that takes all three services down together. Retries still double book.',
      ],
      scene: scene({
        t: { tags: [{ text: 'local tx rolled back', tone: 'gray', icon: 'undo' }] },
        f: { sub: 'shared Postgres' },
        h: { sub: 'shared Postgres' },
        c: { ...carDown, sub: 'shared Postgres' },
        air: held('seat 22A still held'),
        htl: held('room 508 still held'),
        rent: { state: 'down' },
        carFail: 0.9,
        extra: {
          entities: { shared: { kind: 'db', ...at(-14, -20), label: 'one shared Postgres', sub: '3 teams, 1 schema', load: 0.7, state: 'new', tags: [{ text: 'one tx ✓', tone: 'green', icon: 'check' }] } },
          links: { fs: { from: 'flight', to: 'shared', style: 'dashed' }, hs: { from: 'hotel', to: 'shared', style: 'dashed' }, cs: { from: 'car', to: 'shared', style: 'dashed' } },
        },
      }),
      values: { orphans: ['~210, at the partners', 'bad'], dupes: ['~40', 'bad'], p95: ['1.6 s', 'warn'], support: ['~32', 'bad'] },
      see: { story: 'sagas', step: 0 },
    },
  ],
  thinking: [
    'Where does each booking really live? If the truth is at a partner, no database transaction of yours can roll it back.',
    'For every step, what is the undo, and can the undo itself fail?',
    'If a call times out, did it happen or not? How would you find out before undoing it?',
    'What makes a second "Book" press or an automatic retry harmless?',
    'If the trip service crashes halfway, where does it read what it had already done?',
  ],
  takeaway: 'Across services and partners you cannot have one transaction, so make every step undoable and every call repeatable: a **saga** with logged steps, reverse-order **compensations** and an **idempotency key** per step.',
  lessons: ['b4-dist-sagas-idempotency', 'b2-api-pagination-idempotency', 'b4-dtx-outbox-cdc', 'l5-outbox'],
}
