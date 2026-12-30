import type { Scene, SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type Over = Partial<SceneEntity>

const orders = (o: Over = {}): SceneEntity => ({ kind: 'service', x: -11, y: 0, label: 'orders service', sub: 'producer · Go', go: 'json.Marshal', ...o })
const topic = (o: Over = {}): SceneEntity => ({ kind: 'topic', x: -2, y: 0, label: 'orders.events', sub: 'retained 30 days', ...o })
const billing = (o: Over = {}): SceneEntity => ({ kind: 'service', x: 8, y: -8, label: 'billing', sub: 'consumer', load: 0.35, ...o })
const email = (o: Over = {}): SceneEntity => ({ kind: 'service', x: 7, y: 0, label: 'email', sub: 'consumer', load: 0.2, ...o })
const warehouse = (o: Over = {}): SceneEntity => ({ kind: 'job', x: 7, y: 5, label: 'warehouse loader', sub: 'analytics team', load: 0.3, ...o })
const registry = (o: Over = {}): SceneEntity => ({ kind: 'registry', x: -4, y: -7, label: 'schema registry', sub: 'mode: FULL', ...o })
const ci = (o: Over = {}): SceneEntity => ({ kind: 'ci', x: -13, y: -7, label: 'CI pipeline', sub: 'schema check', ...o })
const store = (o: Over = {}): SceneEntity => ({ kind: 'log', x: -6, y: 7, label: 'event archive', sub: 'kept for years', ...o })
const dlq = (o: Over = {}): SceneEntity => ({ kind: 'queue', x: -2, y: 13, label: 'dead letters', sub: 'failed validation', ...o })

const core = (o: { orders?: Over; topic?: Over; billing?: Over; email?: Over; warehouse?: Over } = {}) => ({
  orders: orders(o.orders),
  topic: topic(o.topic),
  billing: billing(o.billing),
  email: email(o.email),
  warehouse: warehouse(o.warehouse),
})

const coreLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ot: { from: 'orders', to: 'topic', ...extra.ot },
  tb: { from: 'topic', to: 'billing', ...extra.tb },
  te: { from: 'topic', to: 'email', ...extra.te },
  tw: { from: 'topic', to: 'warehouse', ...extra.tw },
})

const fanOut = (rate = 3, extra: Partial<SceneFlow> = {}): SceneFlow[] => [
  { route: ['ot', ['tb', 'te', 'tw']], pick: 'rr', rate, kind: 'msg', ...extra },
]

const withRegistry = (o: { registry?: Over } = {}): Scene => ({
  entities: { ...core(), registry: registry(o.registry) },
  links: {
    ...coreLinks(),
    or: { from: 'orders', to: 'registry', style: 'dashed', label: 'register' },
    rb: { from: 'registry', to: 'billing', style: 'dashed', label: 'fetch by id' },
  },
  flows: [
    ...fanOut(),
    { route: ['or'], kind: 'ping', bounce: true, rate: 0.4 },
    { route: ['rb'], kind: 'ping', bounce: true, rate: 0.3 },
  ],
})

export const story: Story = {
  id: 'event-schemas',
  part: 'communication',
  title: 'Event Schemas & Data Contracts',
  summary: 'Events outlive the code that wrote them: schema registries, compatibility rules, versioned events and upcasting.',
  minutes: 9,
  level: 'intermediate',
  metrics: [
    { id: 'errors', label: 'Consumer errors', unit: 'pct', good: 'low' },
    { id: 'lag', label: 'Consumer lag', unit: 'count', good: 'low' },
    { id: 'dlq', label: 'Dead letters', unit: 'count', good: 'low' },
    { id: 'versions', label: 'Live versions', unit: 'none' },
  ],
  legend: [
    { kind: 'msg', label: 'event' },
    { kind: 'ping', label: 'schema lookup' },
    { kind: 'write', label: 'schema change' },
    { kind: 'mine', label: 'v2 event' },
    { kind: 'poison', label: 'invalid event' },
    'fail',
  ],
  goals: [
    { text: 'Why a rename in a producer silently breaks consumers', step: 1 },
    { text: 'Why events need stricter compatibility than requests', step: 2 },
    { text: 'What a schema registry does', step: 3 },
    { text: 'Backward, forward and full compatibility, and who upgrades first', step: 4 },
    { text: 'Running OrderPlaced v1 and v2 side by side', step: 8 },
    { text: 'Upcasting old events when you read them', step: 9 },
    { text: 'Data contracts: owners, meaning, SLAs and PII', step: 11 },
  ],
  steps: [
    {
      short: 'The contract',
      chapter: 'setup',
      title: 'One event, three readers',
      body: [
        'The orders service publishes `order_placed` every time someone checks out. Billing turns it into an invoice, email sends a receipt, and the analytics team loads it into the warehouse.',
        'The orders team never calls these services. They might not even know the warehouse loader exists. The **shape of the event** is the only thing they share, so that shape is a contract, even if nobody wrote it down.',
      ],
      callout: { kind: 'insight', text: 'Pub/sub removes the runtime coupling between services. It does not remove the coupling to the data format. That coupling just becomes invisible.' },
      metrics: { errors: 0, lag: 120, dlq: 0, versions: '1' },
      scene: { entities: core(), links: coreLinks(), flows: fanOut() },
    },
    {
      short: 'A rename',
      chapter: 'problem',
      title: 'A tidy rename charges customers nothing',
      predict: {
        question: 'Billing decodes the event into a Go struct whose `Amount float64` field is tagged `json:"amount"`. The producer renamed the field to `total_cents`. What does billing do?',
        hint: '`json.Unmarshal` ignores keys it does not know and leaves missing fields at their zero value.',
      },
      body: [
        'An engineer on the orders team cleans up: `amount` (dollars, a float) becomes `total_cents` (an integer). Tests pass, because the orders service only tests itself. The change ships at 5 p.m.',
        'Billing does not crash. `json.Unmarshal` finds no `amount` key, leaves `Amount` at `0`, and billing happily issues invoices for $0.00. The warehouse loader validates strictly, so it fails every row and its lag climbs. Email works fine, because it never read the amount.',
        'One change, three different outcomes, and the worst one (silent wrong data) raised no alarm at all.',
      ],
      callout: { kind: 'warn', text: 'A rename is a delete plus an add. Every reader of the old name is now reading nothing.' },
      changes: ['~ amount → total_cents', '~ billing: invoices for $0', '− warehouse loader failing', '~ email unaffected'],
      metrics: { errors: 33, lag: 48000, dlq: 0, versions: '1 (changed)' },
      scene: {
        entities: core({
          orders: { tags: [{ text: 'renamed field', tone: 'amber', icon: 'alert' }] },
          billing: { state: 'slow', tags: [{ text: '$0 invoices', tone: 'red', icon: 'bug' }] },
          warehouse: { state: 'down', load: 0, tags: [{ text: 'lag 48k', tone: 'red', icon: 'hourglass' }] },
        }),
        links: coreLinks({ tw: { fail: 1 } }),
        flows: [
          { route: ['ot', ['tb', 'te']], pick: 'rr', rate: 2, kind: 'msg' },
          { route: ['ot', 'tw'], rate: 1, kind: 'fail' },
        ],
      },
    },
    {
      short: 'Outlives code',
      chapter: 'insight',
      title: 'Events outlive the code that wrote them',
      body: [
        'An HTTP request lives for a few hundred milliseconds. If client and server disagree, they disagree for one deploy. An event is **stored**: the topic keeps it for 30 days, the archive keeps it for years, and a new consumer may read it from the very beginning next spring.',
        'So the question is never only "can today\'s consumers read today\'s events?" It is "can *any* consumer, old or new, read *any* event still on disk?" The writer of an old event is long gone; its bytes are not.',
      ],
      callout: { kind: 'insight', text: 'With an API you negotiate with clients. With events you also negotiate with your own past.' },
      changes: ['+ Event archive', '~ Rename rolled back', '~ Warehouse replays from the archive'],
      metrics: { errors: 0, lag: 900, dlq: 0, versions: '1' },
      scene: {
        entities: { ...core({ warehouse: { load: 0.7, tags: [{ text: 'replaying', icon: 'replay' }] } }), store: store() },
        links: { ...coreLinks(), ts: { from: 'store', to: 'topic', style: 'dashed', label: 'replay' } },
        flows: [...fanOut(2.4), { route: ['ts', 'tw'], rate: 1.6, kind: 'msg', speed: 1.4 }],
      },
    },
    {
      short: 'Registry',
      chapter: 'solution',
      title: 'Write the contract down: a schema registry',
      body: [
        'A **schema registry** stores every version of every event schema (Avro, Protobuf or JSON Schema) under a name, often one per topic. Each version gets an id, and the producer puts that small id in each message instead of the whole schema.',
        'A consumer sees the id, fetches the schema once and caches it, then decodes. Most importantly, the registry **refuses** a new version that breaks the compatibility rule set for that subject. The $0 invoice change would have been rejected before a single event was written.',
        'The registry is now on the publish path, so treat it like a database: run it highly available, cache schemas in every client, and alert if lookups fail.',
      ],
      callout: { kind: 'tip', text: 'Producers and consumers cache schemas by id, so a short registry outage usually stops only *new* schemas, not traffic. Check what your client library does when the cache is cold.' },
      changes: ['+ Schema registry', '+ Schema id in every message', '~ Incompatible versions rejected'],
      metrics: { errors: 0, lag: 120, dlq: 0, versions: '1' },
      scene: withRegistry(),
    },
    {
      short: 'Compatibility',
      chapter: 'technique',
      title: 'Backward, forward, full: who upgrades first',
      predict: {
        question: 'The registry is in BACKWARD mode. You add a required field `currency` with no default. Does the registry accept it?',
        hint: 'BACKWARD asks whether a consumer on the new schema can read events written with the old one.',
      },
      body: [
        '**Backward**: consumers using the *new* schema can read data written with the *previous* one. You may delete fields and add fields that have defaults. Upgrade **consumers first**. A required `currency` with no default fails: a new reader would meet old events without it.',
        '**Forward**: consumers using the *previous* schema can read data written with the *new* one. You may add fields and delete fields that had defaults. Upgrade **producers first**. **Full** means both, so the order does not matter, and only optional fields with defaults can come or go.',
        'Each mode has a **transitive** twin that checks against *all* earlier versions, not just the last. If consumers ever replay a topic from the start, transitive is the honest choice.',
      ],
      callout: { kind: 'insight', text: 'Pick the mode from your deploy order. On a topic with many teams reading, the producer can never wait for every consumer to upgrade, so forward or full is what actually protects them. BACKWARD alone would have allowed deleting `amount`.' },
      changes: ['~ Subject mode: FULL', '~ New fields need defaults', '~ Deletes only of optional fields'],
      metrics: { errors: 0, lag: 120, dlq: 0, versions: '1' },
      scene: withRegistry({ registry: { tags: [{ text: 'FULL_TRANSITIVE', icon: 'check', tone: 'green' }] } }),
    },
    {
      short: 'Safe changes',
      chapter: 'technique',
      title: 'Safe changes, unsafe changes',
      body: [
        '| Change | Usually |\n|---|---|\n| Add an optional field with a default | safe |\n| Remove an optional field | safe for new readers; old readers get the default |\n| Rename a field | breaking (it is a delete plus an add) |\n| Change a type or unit (dollars → cents) | breaking: add a new field instead |\n| Add an enum value | old readers must handle unknown values |\n| Reuse a Protobuf field number | corrupts data silently |',
        'In Protobuf the **field number** is what goes on the wire, not the name. Never renumber, never reuse a number, and mark deleted numbers and names `reserved` so nobody can reuse them by accident.',
        'Readers help too. A **tolerant reader** ignores fields it does not know and treats unknown enum values as "other" instead of crashing. The story **Evolving an API** goes deeper on these rules for request and response bodies.',
      ],
      callout: { kind: 'warn', text: 'Changing what a field *means* (tax now included) passes every schema check. Only a written contract and a version bump catch that.' },
      metrics: { errors: 0, lag: 120, dlq: 0, versions: '1' },
      scene: withRegistry({ registry: { tags: [{ text: 'FULL_TRANSITIVE', icon: 'check', tone: 'green' }, { text: 'reserved: 3', icon: 'lock' }] } }),
    },
    {
      short: 'Gate in CI',
      chapter: 'technique',
      title: 'Fail the pull request, not the consumers',
      body: [
        'Rejection at publish time is good; rejection at review time is better. CI asks the registry "is this new schema compatible with what is registered?" and fails the build if not. The engineer sees the problem with the code still open in their editor.',
        'In production, turn off auto-registration by producers. Only the pipeline registers schemas, after review. A producer running an unexpected schema then fails loudly on startup instead of publishing something nobody approved.',
      ],
      callout: { kind: 'tip', text: 'Keep schemas in the producer\'s repo next to the code, owned by the producing team, and run the check on every change to them.' },
      changes: ['+ CI compatibility check', '− Auto-registration in production', '~ Rename caught at review'],
      metrics: { errors: 0, lag: 120, dlq: 0, versions: '1' },
      scene: {
        entities: {
          ...core(),
          registry: registry({ tags: [{ text: 'FULL_TRANSITIVE', icon: 'check', tone: 'green' }] }),
          ci: ci({ state: 'hot', tags: [{ text: 'incompatible', tone: 'red', icon: 'ban' }] }),
        },
        links: {
          ...coreLinks(),
          cr: { from: 'ci', to: 'registry', label: 'check', fail: 1 },
          or: { from: 'orders', to: 'registry', style: 'dashed' },
        },
        flows: [...fanOut(), { route: ['cr'], kind: 'write', rate: 0.6 }, { route: ['or'], kind: 'ping', bounce: true, rate: 0.4 }],
      },
    },
    {
      short: 'Envelope',
      chapter: 'technique',
      title: 'Wrap every event in an envelope',
      body: [
        'Give every event the same outer fields: a unique **id** (so consumers can drop duplicates), a **type**, a **version**, the **time** it happened, the **source** that produced it, and then the **data**. Consumers can route, dedupe and log any event without understanding its body.',
        'CloudEvents is a published spec for exactly this kind of envelope; using it, or something close to it, saves every team from inventing its own.',
      ],
      callout: { kind: 'tip', text: 'Put the version in the envelope, not only in the registry. A consumer reading an archive file years later may not have the registry at hand.' },
      changes: ['+ Envelope: id, type, version, time, source', '~ Body stays raw until routed'],
      metrics: { errors: 0, lag: 120, dlq: 0, versions: '1' },
      scene: {
        ...withRegistry(),
        entities: { ...withRegistry().entities, topic: topic({ tags: [{ text: 'id·type·version', icon: 'id' }] }) },
      },
      go: {
        code: `type Envelope struct {
	ID      string          \`json:"id"\`
	Type    string          \`json:"type"\` // "orders.order_placed"
	Version int             \`json:"version"\`
	Time    time.Time       \`json:"time"\`
	Source  string          \`json:"source"\`
	Data    json.RawMessage \`json:"data"\`
}`,
        caption: '`json.RawMessage` keeps the body as raw bytes, so a consumer reads the envelope first and decodes the body only once it knows the type and version.',
        lesson: 'l3-json-streaming-custom',
      },
    },
    {
      short: 'v1 and v2',
      chapter: 'technique',
      title: 'When you must break: publish v2 beside v1',
      body: [
        'Dollars to cents with a currency really is a new meaning, so it gets a new version: `order_placed` **v2**. The producer publishes both v1 and v2 for a while (on two topics, or one topic with the version in the envelope). Nothing old breaks.',
        'Each consumer team moves to v2 on its own schedule. The producer watches who still reads v1 (consumer groups, registry lookups) and announces a date. When the last reader has moved, v1 stops.',
        'Dual publishing costs double the events for a while. Publish both from the same transaction or outbox, or the two versions can drift apart.',
      ],
      callout: { kind: 'tip', text: 'Track "consumers still on v1" as a number with a deadline. Without it, the old version lives forever.' },
      changes: ['+ order_placed v2', '~ Producer publishes v1 and v2', '~ Billing moved to v2'],
      metrics: { errors: 0, lag: 140, dlq: 0, versions: '1 + 2' },
      scene: {
        entities: core({
          orders: { tags: [{ text: 'v1 + v2', icon: 'layers' }] },
          billing: { tags: [{ text: 'on v2', tone: 'green', icon: 'check' }] },
          email: { tags: [{ text: 'on v1', tone: 'amber' }] },
          warehouse: { tags: [{ text: 'on v1', tone: 'amber' }] },
        }),
        links: coreLinks(),
        flows: [
          { route: ['ot', ['te', 'tw']], pick: 'rr', rate: 2, kind: 'msg' },
          { route: ['ot', 'tb'], rate: 1.2, kind: 'mine' },
        ],
      },
    },
    {
      short: 'Upcasting',
      chapter: 'technique',
      title: 'Upcast old events as you read them',
      predict: {
        question: 'The archive holds 40 million v1 events. Billing wants to replay them with v2 code. Rewrite the archive, or convert each event on read?',
        hint: 'An archive or event store is often treated as append-only history that nobody edits.',
      },
      body: [
        'In an event-sourced system the stored events *are* the history, and you do not edit history. Instead, the reader **upcasts**: it decodes a v1 event and converts it into a v2 value before the business code sees it. The rest of the code knows only v2.',
        'Upcasters chain (v1 → v2 → v3), so each new version adds one small function. They must be pure and fast, because a replay runs them millions of times. If old data lacks something v2 needs, the upcaster supplies a documented default, here "every v1 order was in USD".',
      ],
      callout: { kind: 'insight', text: 'Rewriting history is a one-way door. Upcasting on read keeps the original bytes, so a bug in the conversion can be fixed and replayed.' },
      changes: ['+ Upcaster v1 → v2', '~ Billing replays the archive', '~ Business code sees only v2'],
      metrics: { errors: 0, lag: 2600, dlq: 0, versions: '1 + 2' },
      scene: {
        entities: {
          ...core({ billing: { load: 0.75, go: 'upcastV1', tags: [{ text: 'v1 → v2', icon: 'refresh' }] } }),
          store: store({ sub: '40M v1 events' }),
        },
        links: { ...coreLinks(), ts: { from: 'store', to: 'topic', style: 'dashed', label: 'replay' } },
        flows: [
          { route: ['ot', ['te', 'tw']], pick: 'rr', rate: 1.6, kind: 'msg' },
          { route: ['ts', 'tb'], rate: 2.2, kind: 'msg', speed: 1.4 },
        ],
      },
      go: {
        code: `func decodeOrderPlaced(env Envelope) (OrderPlacedV2, error) {
	switch env.Version {
	case 1:
		var v OrderPlacedV1
		if err := json.Unmarshal(env.Data, &v); err != nil {
			return OrderPlacedV2{}, err
		}
		return upcastV1(v), nil
	case 2:
		var v OrderPlacedV2
		err := json.Unmarshal(env.Data, &v)
		return v, err
	}
	return OrderPlacedV2{}, fmt.Errorf("order_placed: unknown version %d", env.Version)
}

func upcastV1(v OrderPlacedV1) OrderPlacedV2 {
	return OrderPlacedV2{
		OrderID:    v.OrderID,
		TotalCents: int64(math.Round(v.Amount * 100)),
		Currency:   "USD", // every v1 order was in USD
	}
}`,
        caption: 'One decode function hides every past version. Adding v3 means one new case and one small upcaster; the business logic never changes.',
        lesson: 'b2-api-versioning-evolution',
      },
    },
    {
      short: 'Dead letters',
      chapter: 'technique',
      title: 'Validate, and dead-letter what fails',
      body: [
        'Schemas catch shape problems, not every bad value: a negative total, an empty order id, a currency nobody supports. Consumers validate after decoding. An event that fails goes to a **dead-letter** queue with the reason attached, and the consumer moves on.',
        'Without that, one bad event at the head of a partition blocks everything behind it (a *poison* message) and lag grows without limit. With it, lag stays flat, the dead-letter count rises, and an alert tells the owner.',
        'After the fix, replay the dead letters. That only works if processing is idempotent, which is why the envelope carries an id.',
      ],
      callout: { kind: 'warn', text: 'A dead-letter queue nobody watches is a slow data-loss bug. Alert on its depth and give it an owner.' },
      changes: ['+ Validation in the consumer', '+ Dead-letter queue', '+ Alert: dead letters > 0'],
      metrics: { errors: 0, lag: 130, dlq: 37, versions: '1 + 2' },
      scene: {
        entities: {
          ...core({ warehouse: { tags: [{ text: 'validates', icon: 'filter' }] } }),
          dlq: dlq({ count: 4, capacity: 8, tags: [{ text: '37 events', tone: 'amber', icon: 'alert' }] }),
        },
        links: { ...coreLinks(), wd: { from: 'warehouse', to: 'dlq', style: 'dashed', label: 'reason attached' } },
        flows: [
          ...fanOut(2.6),
          { route: ['ot', 'tw', 'wd'], rate: 0.5, kind: 'poison' },
        ],
      },
      go: {
        code: `func (c *Consumer) handle(ctx context.Context, m Message) error {
	var env Envelope
	if err := json.Unmarshal(m.Value, &env); err != nil {
		return c.deadLetter(ctx, m, fmt.Errorf("envelope: %w", err))
	}
	ev, err := decodeOrderPlaced(env)
	if err == nil {
		err = ev.Validate()
	}
	if err != nil {
		return c.deadLetter(ctx, m, err)
	}
	if c.seen(ctx, env.ID) {
		return nil // duplicate delivery, already processed
	}
	return c.process(ctx, ev)
}`,
        caption: 'Bad events leave the main path with their reason; good ones are deduplicated by envelope id, so replaying dead letters later is safe.',
        lesson: 'l5-message-queues',
      },
    },
    {
      short: 'Data contract',
      chapter: 'case',
      title: 'Case: the schema passed, the meaning changed',
      body: [
        'Months later, revenue on the analytics dashboard jumps 8% overnight. No schema check failed. The orders team had started including tax in `total_cents`: same name, same type, new meaning.',
        'The fix is a **data contract**: the schema plus what it means and who stands behind it. It names the **owner** (orders team, on-call rota), the **semantics** (cents, tax excluded, currency ISO 4217), the **guarantees** (at-least-once, usually within 5 minutes, ordered per order id), the **classification** of each field (the customer email is PII, so the warehouse masks it), and the **deprecation policy** (90 days\' notice before a version ends).',
        'Changes to meaning get a new version, just like changes to shape. Consumers can add contract tests that run in the producer\'s CI, so the orders team learns who depends on what before they merge.',
      ],
      callout: { kind: 'insight', text: 'Schemas describe bytes. Contracts describe promises. You need both, and the contract needs a name next to it.' },
      changes: ['+ Data contract per event', '+ Owner and on-call named', '+ PII fields tagged', '~ Meaning changes need a new version'],
      metrics: { errors: 0, lag: 120, dlq: 0, versions: '1 + 2' },
      scene: {
        entities: {
          ...core({
            topic: { tags: [{ text: 'owner: orders', icon: 'user' }, { text: 'PII: email', icon: 'shield', tone: 'violet' }, { text: '≤ 5 min', icon: 'clock' }] },
            warehouse: { state: 'slow', tags: [{ text: 'revenue +8%?', tone: 'amber', icon: 'alert' }] },
          }),
          registry: registry({ sub: 'schemas + contracts' }),
        },
        links: { ...coreLinks(), or: { from: 'orders', to: 'registry', style: 'dashed', label: 'contract' } },
        flows: [...fanOut(), { route: ['or'], kind: 'write', rate: 0.4 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Events are stored and read by teams you have never met, so their shape is a contract that must hold across time. A schema registry records every version and rejects breaking ones; CI checks them before merge. Choose backward, forward or full from who deploys first, and the transitive mode if anyone replays history.',
        'Add optional fields with defaults, never reuse field numbers, and put id, type and version in an envelope. When you must break, publish v2 beside v1 and upcast old events on read. Validate and dead-letter bad events, and write a data contract that names an owner and says what each field means.',
        'The same rules apply to request and response bodies that strangers depend on; that is the story **Evolving an API**.',
      ],
      metrics: { errors: 0, lag: 120, dlq: 0, versions: '2' },
      scene: withRegistry({ registry: { tags: [{ text: 'FULL_TRANSITIVE', icon: 'check', tone: 'green' }] } }),
    },
  ],
  lessons: ['b2-comm-event-driven', 'l7-protobuf-evolution', 'l7-protobuf-schemas', 'b2-api-versioning-evolution', 'b4-dtx-outbox-cdc', 'l3-json-streaming-custom'],
  goTakeaway:
    'In Go an event consumer usually decodes an envelope struct with a `json.RawMessage` body, switches on type and version, and upcasts old versions into the one struct the business code uses. Remember that `encoding/json` is a tolerant reader by default: unknown keys are ignored and missing keys become zero values, which is good for evolution but means a renamed field turns into a silent `0`, so validate required fields explicitly after decoding. With Protobuf, the generated Go types keep unknown fields, and `reserved` in the `.proto` file stops anyone from reusing a deleted field number.',
  thinking: {
    model: 'An event is a letter to readers you will never meet, some of whom will open it years from now. Every change to its shape or meaning must still read correctly to all of them, or it needs a new name.',
    questions: [
      'Who reads this event today, and who might read the stored copies later (replays, the archive, the warehouse)?',
      'Who deploys first after this change, producer or consumers? That decides backward, forward or full.',
      'Is this a change to shape or to meaning? Schema checks only see shape.',
      'What does an old reader do with this new event, and a new reader with an old event?',
      'Who owns this event, and how would a consumer find out it is about to change?',
    ],
    approach: [
      'Write the schema down and register it; put id, type, version, time and source in an envelope.',
      'Choose the compatibility mode from deploy order and replay needs (full transitive when unsure).',
      'Check compatibility in CI and disable auto-registration in production.',
      'For a breaking change, publish a new version beside the old, migrate readers, then retire the old version on a date.',
      'Upcast old versions on read instead of rewriting stored history.',
      'Validate after decoding, dead-letter failures with a reason, and alert on dead-letter depth.',
    ],
    rulesOfThumb: [
      'New fields are optional with a default; required fields are only safe in a brand-new version.',
      'Never rename, renumber or change the unit of a field in place: add a new field or a new version.',
      'If any consumer may replay from the beginning, use a transitive compatibility mode.',
      'Every event type has exactly one owning team, named in its contract.',
    ],
    misconceptions: [
      { myth: 'If it decodes without an error, the consumer is fine.', reality: 'Tolerant decoders turn missing fields into zero values; a renamed field decodes cleanly into wrong data.' },
      { myth: 'Backward compatibility protects existing consumers.', reality: 'Backward protects new readers reading old data. Existing consumers reading new data need forward (or full) compatibility.' },
      { myth: 'A schema registry stops all breaking changes.', reality: 'It stops shape changes. A change in meaning, like including tax, passes every check.' },
    ],
    models: ['data-outlives-code', 'boundaries-and-contracts', 'reversible-decisions'],
  },
  modelNote:
    'A conceptual model: numbers are illustrative, one topic stands in for a whole event platform, and the registry checks happen instantly here. Compatibility modes follow the definitions popularised by Confluent Schema Registry; other registries use similar but not identical names and rules.',
}
