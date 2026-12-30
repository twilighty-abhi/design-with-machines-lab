import type { Scene, SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Laid out in screen space: sx grows to the right of the screen, sy grows down it.
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })
const SUB_SX = 16
const fans = (): SceneEntity => ({ kind: 'users', ...at(-20, 0), count: 7, label: 'Fans', sub: 'buying tickets' })
const booking = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', ...at(-8, 0), label: 'booking', sub: 'Go service', go: 'http.Server', load: 0.35, ...extra,
})
const bookingsDb = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', ...at(-8, 18), label: 'bookings db', ...extra,
})
const topic = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'topic', ...at(4, 0), label: 'TicketBooked', sub: 'topic', ...extra,
})
const sub = (sy: number, label: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', ...at(SUB_SX, sy), label, load: 0.3, ...extra,
})
type Subs = Partial<Record<'email' | 'loyalty' | 'analytics' | 'seats', Partial<SceneEntity>>>
const subscribers = (o: Subs = {}) => ({
  email: sub(-21, 'email', o.email),
  loyalty: sub(-7, 'loyalty points', o.loyalty),
  analytics: sub(7, 'analytics', o.analytics),
  seats: sub(21, 'seat map', o.seats),
})
const SUBS = ['email', 'loyalty', 'analytics', 'seats'] as const

const topicLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ub: { from: 'fans', to: 'booking' },
  bd: { from: 'booking', to: 'db' },
  bt: { from: 'booking', to: 'topic', label: 'publish' },
  ...Object.fromEntries(SUBS.map((s) => [`t-${s}`, { from: 'topic', to: s, style: 'dashed' as const, ...extra[`t-${s}`] }])),
})
const fanOut = (rate = 1, skip: string[] = []): SceneFlow[] =>
  SUBS.filter((s) => !skip.includes(s)).map((s) => ({ route: [`t-${s}`], rate, kind: 'msg' as const }))

const published = (o: Subs = {}, topicExtra: Partial<SceneEntity> = {}): Scene => ({
  entities: { fans: fans(), booking: booking(), db: bookingsDb(), topic: topic(topicExtra), ...subscribers(o) },
  links: topicLinks(),
  flows: [
    { route: ['ub'], rate: 1.2, back: true, speed: 1.5 },
    { route: ['bd'], rate: 1.2, kind: 'write' },
    { route: ['bt'], rate: 1.2, kind: 'msg' },
    ...fanOut(1.2),
  ],
})

// After the outbox step: booking writes only to its database; a relay publishes.
const withOutbox = (o: Subs = {}, topicExtra: Partial<SceneEntity> = {}, subFlows = fanOut(1.2)): Scene => ({
  entities: {
    fans: fans(),
    booking: booking(),
    db: bookingsDb({ label: 'bookings + outbox', tags: [{ text: 'one transaction', tone: 'green', icon: 'lock' }] }),
    relay: { kind: 'worker', ...at(4, 18), label: 'outbox relay', sub: 'Go goroutine', go: 'time.Ticker' },
    topic: topic(topicExtra),
    ...subscribers(o),
  },
  links: {
    ...topicLinks(),
    bt: { from: 'booking', to: 'topic', style: 'off' },
    dr: { from: 'db', to: 'relay' },
    rt: { from: 'relay', to: 'topic', label: 'publish, retry' },
  },
  flows: [
    { route: ['ub'], rate: 1.2, back: true, speed: 1.5 },
    { route: ['bd'], rate: 1.2, kind: 'write' },
    { route: ['dr', 'rt'], rate: 1.2, kind: 'msg' },
    ...subFlows,
  ],
})

export const story: Story = {
  id: 'pubsub-events',
  part: 'communication',
  title: 'Pub/Sub & Events',
  summary: 'Announce that something happened and let any service react, without the publisher knowing who listens.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'latency', label: 'Booking response', unit: 'ms', good: 'low' },
    { id: 'avail', label: 'Booking availability', unit: 'none', good: 'high' },
    { id: 'deps', label: 'Services booking calls', unit: 'none', good: 'low' },
    { id: 'lag', label: 'Slowest subscriber lag', unit: 'count', good: 'low' },
  ],
  legend: [
    { kind: 'req', label: 'request or call' },
    'res',
    { kind: 'msg', label: 'event' },
    { kind: 'write', label: 'database write' },
    { kind: 'retry', label: 'duplicate delivery' },
    'fail',
  ],
  goals: [
    { text: 'Why direct calls couple services and multiply downtime', step: 1 },
    { text: 'Publishers, topics and subscribers', step: 2 },
    { text: 'Queue versus topic, and consumer groups', step: 3 },
    { text: 'Ordering per partition key', step: 4 },
    { text: 'What events cost: lag, duplicates, harder debugging', step: 6 },
    { text: 'Designing events as contracts: envelope, versions, data and access', step: 7 },
    { text: 'The outbox pattern and replaying history', step: 8 },
  ],
  steps: [
    {
      short: 'Call everyone',
      chapter: 'problem',
      title: 'Booking a ticket calls four services',
      body: [
        'When a fan books a concert ticket, our Go booking service saves it and then calls email, loyalty points, analytics and the seat map, one after another, before it replies. The fan waits for all four.',
        'Worse, booking now *knows* all four. When the marketing team wants a "first concert" badge, someone has to change, test and redeploy the booking service.',
      ],
      callout: { kind: 'warn', text: 'Every new reaction to a booking becomes a change to the booking service.' },
      metrics: { latency: 900, avail: '99.5%', deps: 4, lag: 0 },
      scene: {
        entities: { fans: fans(), booking: booking({ tags: [{ text: 'waits for 4 calls', tone: 'amber', icon: 'hourglass' }] }), db: bookingsDb(), ...subscribers() },
        links: {
          ub: { from: 'fans', to: 'booking' },
          bd: { from: 'booking', to: 'db' },
          ...Object.fromEntries(SUBS.map((s) => [`b-${s}`, { from: 'booking', to: s }])),
        },
        flows: [
          { route: ['ub'], rate: 0.8, back: true, speed: 0.6 },
          { route: ['bd'], rate: 0.8, kind: 'write' },
          { route: [SUBS.map((s) => `b-${s}`)], pick: 'rr', rate: 3, back: true },
        ],
      },
    },
    {
      short: 'One down',
      chapter: 'problem',
      title: 'Loyalty is down, so nobody can buy',
      predict: {
        question: 'Booking needs its own server plus four services, each up 99.9% of the time, to answer. What is the best availability booking can have?',
        hint: 'Every one of the five must be up at once.',
      },
      body: [
        'The loyalty service has a bad deploy. Its calls time out, the booking handler returns an error, and fans cannot buy tickets because of a points feature.',
        'Availability multiplies along a chain of required calls. Booking plus four dependencies, each up 99.9% of the time, gives about 0.999⁵ ≈ **99.5%**: roughly five times the downtime of any one of them.',
      ],
      callout: { kind: 'insight', text: 'With synchronous calls, the least reliable dependency sets the ceiling for everyone upstream.' },
      changes: ['− Loyalty service down', '~ Bookings fail on timeout'],
      metrics: { latency: 3000, avail: '99.5%', deps: 4, lag: 0 },
      scene: {
        entities: {
          fans: fans(),
          booking: booking({ state: 'slow', tags: [{ text: 'booking failed', tone: 'red', icon: 'alert' }] }),
          db: bookingsDb(),
          ...subscribers({ loyalty: { state: 'down', load: 0, tags: [{ text: 'bad deploy', tone: 'red', icon: 'bug' }] } }),
        },
        links: {
          ub: { from: 'fans', to: 'booking', fail: 0.6 },
          bd: { from: 'booking', to: 'db' },
          ...Object.fromEntries(SUBS.map((s) => [`b-${s}`, { from: 'booking', to: s, ...(s === 'loyalty' ? { style: 'cut' as const } : {}) }])),
        },
        flows: [
          { route: ['ub'], rate: 1, back: true, speed: 0.6 },
          { route: ['b-loyalty'], rate: 1, kind: 'fail' },
          { route: [['b-email', 'b-analytics', 'b-seats']], pick: 'rr', rate: 1.5, back: true },
        ],
      },
    },
    {
      short: 'Publish',
      chapter: 'solution',
      title: 'Announce what happened instead',
      body: [
        'Booking now saves the ticket and **publishes** one event, `TicketBooked`, to a **topic** on a message broker, then replies. It no longer calls anyone.',
        'Email, loyalty, analytics and the seat map each **subscribe** to the topic and react in their own time. Booking does not know they exist; it only knows the event it promised to publish.',
      ],
      callout: { kind: 'tip', text: 'Brokers that do this include Kafka, NATS, Google Cloud Pub/Sub, Amazon SNS with SQS, RabbitMQ fanout exchanges and Redis Streams.' },
      changes: ['+ TicketBooked topic', '− Direct calls from booking', '~ Booking response 900 → 120 ms'],
      metrics: { latency: 120, avail: '99.8%', deps: 1, lag: 0 },
      scene: published({}, { state: 'new' }),
    },
    {
      short: 'Topic vs queue',
      chapter: 'technique',
      title: 'Topics, queues and consumer groups',
      predict: {
        question: 'We start a second email instance in the same consumer group. Does each booking now send one confirmation email or two?',
      },
      body: [
        'A **queue** means "someone do this": each message goes to one consumer. A **topic** means "this happened": every subscriber gets its own copy of every event.',
        'Real systems combine the two with **consumer groups**. Each group (email, loyalty...) receives every event, and the instances *inside* a group share them out. We run two email instances; each event reaches exactly one of them, while loyalty still sees them all.',
      ],
      changes: ['+ Second email instance', '~ Email group splits the events', '~ Every group still sees every event'],
      metrics: { latency: 120, avail: '99.8%', deps: 1, lag: 0 },
      scene: {
        entities: {
          ...published().entities,
          email: sub(-21, 'email #1', { tags: [{ text: 'group: email', icon: 'users' }] }),
          email2: { kind: 'service', ...at(SUB_SX + 12, -21), label: 'email #2', load: 0.3, state: 'new', tags: [{ text: 'group: email', icon: 'users' }] },
        },
        links: { ...topicLinks(), 't-email2': { from: 'topic', to: 'email2', style: 'dashed', via: [[24.5, 1]] } },
        flows: [
          { route: ['ub'], rate: 1.2, back: true, speed: 1.5 },
          { route: ['bd'], rate: 1.2, kind: 'write' },
          { route: ['bt'], rate: 1.2, kind: 'msg' },
          { route: [['t-email', 't-email2']], pick: 'rr', rate: 1.2, kind: 'msg' },
          ...fanOut(1.2, ['email']),
        ],
      },
      go: {
        code: `type Bus struct {
	mu   sync.RWMutex
	subs map[string][]chan Event
}

func (b *Bus) Subscribe(topic string) <-chan Event {
	ch := make(chan Event, 64)
	b.mu.Lock()
	b.subs[topic] = append(b.subs[topic], ch)
	b.mu.Unlock()
	return ch
}

func (b *Bus) Publish(topic string, e Event) {
	b.mu.RLock()
	defer b.mu.RUnlock()
	for _, ch := range b.subs[topic] {
		ch <- e // every subscriber gets its own copy
	}
}`,
        caption: 'An in-process pub/sub in Go: one channel per subscriber. Here a slow subscriber blocks `Publish` once its buffer fills; a real broker avoids that by keeping a durable log and a read position per group.',
        lesson: 'l4-fan-out-fan-in',
      },
    },
    {
      short: 'Partitions',
      chapter: 'technique',
      title: 'Order per key with partitions',
      body: [
        'The seat map receives `SeatHeld` and `SeatReleased` events. If two instances handle the same seat\'s events in the wrong order, a free seat shows as taken.',
        'So the topic is split into **partitions**, and the publisher picks one by hashing a **key**, here the show id. Every event for show 81 lands in the same partition, in publish order. Within a group, each partition is read by one instance at a time, so order holds per show while different shows run in parallel.',
      ],
      callout: { kind: 'insight', text: 'The partition count caps a group\'s parallelism: 12 partitions keep at most 12 instances busy. Choose a key that spreads load evenly.' },
      changes: ['+ 3 partitions keyed by show id', '+ 3 seat map instances', '~ Order kept per show'],
      metrics: { latency: 120, avail: '99.8%', deps: 1, lag: 0 },
      scene: {
        entities: {
          fans: fans(),
          booking: booking({ tags: [{ text: 'key = show id', icon: 'key' }] }),
          db: bookingsDb(),
          p0: topic({ ...at(4, -15), label: 'partition 0', sub: 'shows 12, 40…' }),
          topic: topic({ label: 'partition 1', sub: 'show 81: held → released', tags: [{ text: 'in order', tone: 'green', icon: 'check' }] }),
          p2: topic({ ...at(4, 15), label: 'partition 2', sub: 'shows 7, 66…' }),
          seats0: sub(-14, 'seat map #1'),
          seats: sub(0, 'seat map #2'),
          seats2: sub(14, 'seat map #3'),
        },
        links: {
          ub: { from: 'fans', to: 'booking' },
          bd: { from: 'booking', to: 'db' },
          b0: { from: 'booking', to: 'p0' },
          bt: { from: 'booking', to: 'topic' },
          b2: { from: 'booking', to: 'p2' },
          s0: { from: 'p0', to: 'seats0' },
          s1: { from: 'topic', to: 'seats' },
          s2: { from: 'p2', to: 'seats2' },
        },
        flows: [
          { route: ['ub'], rate: 1.2, back: true, speed: 1.5 },
          { route: [['b0', 'bt', 'b2']], pick: 'rr', rate: 2.4, kind: 'msg' },
          { route: ['s0'], rate: 0.8, kind: 'msg' },
          { route: ['s1'], rate: 0.8, kind: 'msg' },
          { route: ['s2'], rate: 0.8, kind: 'msg' },
        ],
      },
      go: {
        code: `func partitionFor(key string, partitions int) int {
	h := fnv.New32a()
	h.Write([]byte(key))
	return int(h.Sum32() % uint32(partitions))
}

// Every event for show 81 goes to the same partition.
var p = partitionFor("show-81", 12)`,
        caption: 'Key-based partitioning is a stable hash modulo the partition count. Same key, same partition, so per-key order survives. Changing the count moves keys, which is why it is chosen up front.',
        lesson: 'b4-msg-ordering-partitions',
      },
    },
    {
      short: 'Subscribe',
      chapter: 'insight',
      title: 'New features just subscribe',
      body: [
        'The recommendations team wants "fans who booked this also liked". They subscribe a new service to `TicketBooked`. Booking is not changed, tested or redeployed.',
        'Meanwhile analytics is down for an hour. Events for it wait in the broker, and when it comes back it works through its **lag** of 4,200 events. Nobody else noticed: a slow or broken subscriber only delays itself.',
      ],
      callout: { kind: 'tip', text: 'Subscriptions are durable: the broker remembers each group\'s position, so a subscriber that restarts carries on where it stopped. Alert on each group\'s **lag** (events behind, or age of the oldest unread event), because a stuck subscriber is silent.' },
      changes: ['+ Recommendations subscribes', '− Analytics down for an hour', '~ Analytics lag 0 → 4,200 events'],
      metrics: { latency: 120, avail: '99.8%', deps: 1, lag: 4200 },
      scene: {
        entities: {
          ...published({ analytics: { state: 'down', load: 0, tags: [{ text: '4,200 waiting', tone: 'amber', icon: 'list' }] } }).entities,
          recs: { kind: 'service', ...at(4, 18), label: 'recommendations', load: 0.2, state: 'new', tags: [{ text: 'new subscriber', tone: 'green', icon: 'zap' }] },
        },
        links: { ...topicLinks({ 't-analytics': { style: 'off' } }), 't-recs': { from: 'topic', to: 'recs', style: 'dashed' } },
        flows: [
          { route: ['ub'], rate: 1.2, back: true, speed: 1.5 },
          { route: ['bd'], rate: 1.2, kind: 'write' },
          { route: ['bt'], rate: 1.2, kind: 'msg' },
          ...fanOut(1.2, ['analytics']),
          { route: ['t-recs'], rate: 1.2, kind: 'msg' },
        ],
      },
    },
    {
      short: 'Costs',
      chapter: 'tradeoff',
      title: 'What events cost',
      body: [
        'Decoupling is not free. The system is now **eventually consistent**: the confirmation email may arrive seconds after the booking, and points appear later still. Screens must be designed for that.',
        'Following one booking means following events through several services, so you need correlation ids and tracing. Brokers deliver at least once, so the same event can arrive twice: every subscriber must be **idempotent**. And event shapes are a contract, just like an API.',
      ],
      callout: { kind: 'tip', text: 'Name events as facts in the past tense (`TicketBooked`, `PaymentFailed`), not as commands to someone (`SendEmail`).' },
      changes: ['~ Email arrives seconds later', '+ Duplicate deliveries happen', '+ Correlation ids for tracing'],
      metrics: { latency: 120, avail: '99.8%', deps: 1, lag: 0 },
      scene: {
        ...published({
          email: { tags: [{ text: '~3 s later', tone: 'amber', icon: 'clock' }] },
          loyalty: { tags: [{ text: 'dedupe by event id', icon: 'id' }] },
        }),
        flows: [
          { route: ['ub'], rate: 1.2, back: true, speed: 1.5 },
          { route: ['bd'], rate: 1.2, kind: 'write' },
          { route: ['bt'], rate: 1.2, kind: 'msg' },
          ...fanOut(1.2, ['loyalty']),
          { route: ['t-loyalty'], rate: 1.2, pattern: ['msg', 'retry'] },
        ],
      },
    },
    {
      short: 'Event design',
      chapter: 'technique',
      title: 'Design the event, not just the pipe',
      body: [
        'Every event travels in the same **envelope**: a unique event id (for dedupe), the type, a schema version, when it happened, the key, and a correlation id. The body then holds the facts. A *thin* event says "booking 77 happened" and makes subscribers call back for details; a *fat* one carries the show, seat and price, so nobody has to call booking, at the cost of a bigger contract.',
        'Events outlive the code that wrote them, especially with retention and replays. So evolve them like a public API: add optional fields, never rename or retype, and publish a new event type for a real break. Many teams keep schemas in a registry and check compatibility in CI before a publisher can ship.',
        'Treat the topic as a data store too: control who may publish and who may subscribe, and keep personal data out of events where you can (send the fan id, not the email address), because a 7-day log is hard to scrub.',
      ],
      callout: { kind: 'warn', text: 'Old events come back in replays and slow subscribers. Every consumer must read every version still inside the retention window.' },
      changes: ['+ Envelope: id, type, version, time, key', '+ Schema checks in CI', '+ Publish and subscribe permissions', '~ Fan id, not email, in events'],
      metrics: { latency: 120, avail: '99.8%', deps: 1, lag: 0 },
      scene: published(
        {
          email: { tags: [{ text: 'reads v1 and v2', icon: 'layers' }] },
          analytics: { tags: [{ text: 'may subscribe', tone: 'green', icon: 'shield' }] },
        },
        { tags: [{ text: 'schema v2 · fan id', icon: 'file' }] },
      ),
    },
    {
      short: 'Outbox',
      chapter: 'case',
      title: 'Case: saved, but never announced',
      predict: {
        question: 'Booking commits the ticket, then the publish to the broker fails. Who never hears about this booking?',
        hint: 'The event was the only way subscribers learn of it.',
      },
      body: [
        'One night the broker blips. Booking commits the ticket to its database, then the publish fails. The fan is charged, but no email, no points and the seat map still shows the seat free. Publishing first is no better: the event goes out and the database write fails.',
        'The **transactional outbox** fixes this. In the same database transaction as the booking, insert the event into an `outbox` table. A relay reads unsent rows, publishes them and marks them sent, retrying until the broker accepts. Both are saved, or neither is.',
      ],
      callout: { kind: 'insight', text: 'The relay may publish a row twice (crash after publish, before marking it sent), which is fine because subscribers are idempotent. Instead of polling, the relay can tail the database log (*change data capture*).' },
      changes: ['+ Outbox table, same transaction', '+ Relay publishes with retries', '− Publish from the request path'],
      metrics: { latency: 130, avail: '99.9%', deps: 0, lag: 0 },
      scene: withOutbox(),
      go: {
        code: `tx, err := db.BeginTx(ctx, nil)
if err != nil {
	return err
}
defer tx.Rollback()

if _, err := tx.ExecContext(ctx,
	\`INSERT INTO bookings (id, show_id, seat) VALUES ($1, $2, $3)\`,
	b.ID, b.ShowID, b.Seat); err != nil {
	return err
}
payload, _ := json.Marshal(TicketBooked{BookingID: b.ID, ShowID: b.ShowID})
if _, err := tx.ExecContext(ctx,
	\`INSERT INTO outbox (topic, key, payload) VALUES ($1, $2, $3)\`,
	"ticket-booked", b.ShowID, payload); err != nil {
	return err
}
return tx.Commit() // the booking and its event, or neither`,
        caption: 'Two inserts, one `database/sql` transaction. `Rollback` after a successful `Commit` is a harmless no-op, so `defer` covers every early return.',
        lesson: 'l5-outbox',
      },
    },
    {
      short: 'Replay',
      chapter: 'case',
      title: 'Case: replaying last week',
      predict: {
        question: 'Analytics rewinds three days to fix its numbers. Why must the email service not rewind with it?',
      },
      body: [
        'A bug in analytics counted every ticket twice for three days. The fix is deployed, but the numbers are wrong.',
        'Because the broker **retains** events (say for 7 days) instead of deleting them once read, analytics resets its position to three days ago and processes the history again into a fresh table. The same trick lets a brand-new service build its data from past events instead of starting empty.',
      ],
      callout: { kind: 'warn', text: 'Replays re-deliver old events on purpose. Anything with side effects, such as sending email, must not run again: keep replays to subscribers that only rebuild data.' },
      changes: ['~ Analytics rewound 3 days', '~ Replaying at full speed', '+ Retention: 7 days'],
      metrics: { latency: 130, avail: '99.9%', deps: 0, lag: 260000 },
      scene: withOutbox(
        { analytics: { load: 0.9, tags: [{ text: 'replaying −3 days', tone: 'violet', icon: 'replay' }] } },
        { tags: [{ text: 'retains 7 days', icon: 'clock' }] },
        [...fanOut(1.2, ['analytics']), { route: ['t-analytics'], rate: 5, kind: 'msg', speed: 2 }],
      ),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Direct calls couple services and multiply downtime. Publishing an event lets any number of subscribers react without the publisher knowing them. Topics give every consumer group a copy, instances in a group share the work, and partition keys keep order per key. The costs are eventual consistency, duplicates and harder tracing, and events are contracts that need versions and access rules; the outbox makes sure every saved change is announced, and retention makes replays possible.',
        'Events still have to reach the user\'s screen. That is the next story: **Real-time Updates**.',
      ],
      metrics: { latency: 130, avail: '99.9%', deps: 0, lag: 0 },
      scene: withOutbox(),
    },
  ],
  lessons: ['b2-comm-event-driven', 'b4-msg-ordering-partitions', 'b4-dtx-outbox-cdc', 'l5-outbox', 'b5-async-kafka-rabbitmq', 'b4-msg-inbox-dedup'],
  goTakeaway:
    'In Go a publisher is a broker client called after (or, with an outbox, instead of) the database write, and a subscriber is a goroutine that loops over messages, handles each with a `context.Context` and acks after success. Inside one process, channels give you fan-out directly: one channel per subscriber, with buffering and a policy for slow readers. Make handlers idempotent with a processed-event table keyed by event id, carry a correlation id in event metadata into `log/slog` and traces, and keep event structs additive like any other contract.',
  thinking: {
    model: 'An event is a fact that something already happened, announced once to whoever cares. The publisher stops waiting on its listeners, and in return every listener must cope with arriving late, twice, or out of order.',
    questions: [
      'Does the caller need an answer from this service, or only to tell the world something happened?',
      'Who else will care about this fact next year, and should the publisher have to know them?',
      'What happens if this event is delivered twice, late, or not at all?',
      'Does order matter, and per which key?',
      'Is the database change and its event saved together, or can one happen without the other?',
    ],
    approach: [
      'List the reactions to the change and mark which must finish before replying; only those stay synchronous.',
      'Name the event as a past-tense fact and design its envelope and payload as a contract.',
      'Publish through an outbox so the change and its event commit together.',
      'Give each reacting service its own consumer group, make it idempotent by event id, and alert on its lag.',
      'Choose a partition key where order matters and a retention period that covers replays and new subscribers.',
    ],
    rulesOfThumb: [
      'Commands ("send this email") go to a queue; facts ("ticket booked") go to a topic.',
      'If the user needs the result in the response, an event is the wrong tool.',
      'Every subscriber is idempotent, keyed by the event id.',
      'Never publish from the request path after a commit without an outbox; the gap will bite on a bad night.',
    ],
    misconceptions: [
      { myth: 'Events make services independent, so nothing can break across them.', reality: 'They remove runtime coupling but keep a contract coupling: change an event shape carelessly and every subscriber breaks, now and during replays.' },
      { myth: 'Pub/sub delivers each event exactly once, in order.', reality: 'Most brokers deliver at least once, and order holds only within a partition.' },
    ],
    models: ['boundaries-and-contracts', 'assume-it-happens-twice', 'what-if-it-fails'],
  },
  modelNote: 'A conceptual model: latencies, availability figures and lag counts are illustrative, the broker is drawn as a single topic box though real brokers are clusters, and event rates are slowed down so you can follow them.',
}
