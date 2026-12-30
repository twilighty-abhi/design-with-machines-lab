import type { SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type E = Partial<SceneEntity>
const t = (text: string, tone?: SceneTag['tone'], icon?: SceneTag['icon']): SceneTag => ({ text, tone, icon })
const mira = (x: E = {}): SceneEntity => ({ kind: 'phone', x: -14, y: 0, label: 'Mira', sub: 'meal-plan app user', ...x })
const api = (x: E = {}): SceneEntity => ({ kind: 'server', x: -5, y: -1, label: 'Meal-plan API', sub: 'Go service', ...x })
const db = (x: E = {}): SceneEntity => ({ kind: 'db', x: 1, y: 0, label: 'users db', sub: 'primary', ...x })
const replica = (x: E = {}): SceneEntity => ({ kind: 'replica', x: 9.5, y: 0, label: 'read replica', sub: 'follows primary', ...x })
const cache = (x: E = {}): SceneEntity => ({ kind: 'cache', x: -6, y: -7, label: 'profile cache', sub: 'TTL 24 h', ...x })
const search = (x: E = {}): SceneEntity => ({ kind: 'search', x: 2, y: -14, label: 'search index', sub: 'fed by CDC', ...x })
const backup = (x: E = {}): SceneEntity => ({ kind: 'storage', x: 10, y: -9, label: 'nightly backups', sub: 'kept 35 days', ...x })
const logs = (x: E = {}): SceneEntity => ({ kind: 'monitor', x: -15, y: 6, label: 'app logs', sub: 'kept 90 days', ...x })
const eraser = (x: E = {}): SceneEntity => ({ kind: 'job', x: -5, y: 7, label: 'erasure service', sub: 'one workflow per request', ...x })
const topic = (x: E = {}): SceneEntity => ({ kind: 'topic', x: 1, y: 7, label: 'user-events topic', sub: 'retention 30 days', ...x })
const warehouse = (x: E = {}): SceneEntity => ({ kind: 'storage', x: 12, y: 7, label: 'analytics warehouse', sub: 'raw event copies', ...x })
const keys = (x: E = {}): SceneEntity => ({ kind: 'vault', x: -13, y: -7, label: 'per-user keys', sub: 'one data key each', ...x })
const ledger = (x: E = {}): SceneEntity => ({ kind: 'kv', x: 15.5, y: 0, label: 'deletion ledger', sub: 'user ids only', ...x })
const vendor = (x: E = {}): SceneEntity => ({ kind: 'service', x: 17, y: 7, label: 'email vendor', sub: 'newsletter list', ...x })
const sweep = (x: E = {}): SceneEntity => ({ kind: 'monitor', x: 15.5, y: -7, label: 'erasure sweep', sub: 'canary user, daily', ...x })
const billing = (x: E = {}): SceneEntity => ({ kind: 'db', x: 8.5, y: -14.5, label: 'invoices', sub: 'kept as tax law needs', ...x })

const link = (from: string, to: string, extra: Partial<SceneLink> = {}): SceneLink => ({ from, to, ...extra })
const base = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  ua: link('mira', 'api', extra.ua),
  ad: link('api', 'db', extra.ad),
  dr: link('db', 'replica', extra.dr),
  ac: link('api', 'cache', extra.ac),
  ds: link('db', 'search', extra.ds),
  bk: link('db', 'backup', extra.bk),
  al: link('api', 'logs', { via: [[-5, 3.5], [-15, 3.5]], ...extra.al }),
  at: link('api', 'topic', extra.at),
  tw: link('topic', 'warehouse', extra.tw),
})
const everyday = [
  { route: ['ua', 'ad'], rate: 1.2, back: true },
  { route: ['ds'], kind: 'mine' as const, rate: 0.5 },
  { route: ['at', 'tw'], kind: 'msg' as const, rate: 0.7 },
  { route: ['al'], kind: 'mine' as const, rate: 0.5 },
]

export const story: Story = {
  id: 'privacy-engineering',
  part: 'security',
  title: 'Privacy Engineering & Data Deletion',
  summary: 'Delete a user everywhere: databases, backups, logs, events and caches; PII classification, retention and crypto-shredding.',
  minutes: 11,
  level: 'advanced',
  metrics: [
    { id: 'places', label: 'Places still holding her', unit: 'count', good: 'low' },
    { id: 'mapped', label: 'Stores on the data map', unit: 'pct', good: 'high' },
    { id: 'longest', label: 'Longest readable copy', unit: 'none', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'mine', label: 'her personal data' },
    { kind: 'msg', label: 'event' },
    { kind: 'write', label: 'delete / tombstone' },
    { kind: 'heavy', label: 'restore' },
    { kind: 'ping', label: 'sweep check' },
    { kind: 'fail', label: 'unreadable' },
  ],
  goals: [
    { text: 'Why one DELETE statement does not delete a person', step: 1 },
    { text: 'A data map: classify personal data and know every place it lives', step: 2 },
    { text: 'Retention limits as the safety net under every deletion', step: 3 },
    { text: 'Deletion as a tracked, idempotent workflow across stores', step: 4 },
    { text: 'Event logs, backups and crypto-shredding with per-user keys', step: 7 },
    { text: 'Pseudonymisation, and proving deletion works with a canary user', step: 9 },
  ],
  steps: [
    {
      short: 'Delete me',
      chapter: 'problem',
      title: 'Mira taps "Delete my account"',
      body: [
        'Mira used our meal-plan app for two years. Her profile holds her email, her name and her food allergies. She asks us to delete her account, and the Go handler runs `DELETE FROM users WHERE id = $1`. The row is gone from the primary, the read replica follows a second later, and the API returns 204.',
        'The ticket is closed. But that row was only the most obvious copy. Every system that ever read Mira\'s data may have kept its own.',
      ],
      callout: { kind: 'warn', text: 'Privacy laws such as the GDPR give people a right to have their personal data erased, with some exceptions. "We deleted the main row" is not what that right means.' },
      predict: {
        question: 'The DELETE committed and replicated. Can you name three other places Mira\'s email might still live?',
        hint: 'Think about everything that reads users: caches, search, events, logs, copies made for safety.',
      },
      metrics: { places: 6, mapped: 20, longest: 'forever' },
      scene: {
        entities: {
          mira: mira({ tags: [t('delete my account', 'blue', 'user')] }),
          api: api(),
          db: db({ tags: [t('row deleted', 'green', 'check')] }),
          replica: replica({ tags: [t('delete replicated', 'green', 'check')] }),
          cache: cache({ state: 'ghost' }),
          search: search({ state: 'ghost' }),
          topic: topic({ state: 'ghost' }),
        },
        links: { ua: link('mira', 'api'), ad: link('api', 'db'), dr: link('db', 'replica') },
        flows: [{ route: ['ua', 'ad', 'dr'], kind: 'write', rate: 0.8 }],
      },
    },
    {
      short: 'Copies',
      chapter: 'problem',
      title: 'Her data lives in eight places, not one',
      body: [
        'Follow Mira\'s email through the system. The **cache** still serves her profile until the TTL runs out. The **search index**, fed by change data capture, still finds her by name. Her signup event sits in the **topic** for 30 days, and the **warehouse** copied it into a table nobody ever cleans. Error **logs** printed her email on 400 lines. And 35 **nightly backups** each hold a full copy of the users table.',
        'None of these copies is a bug. Each one was a reasonable choice for speed, safety or insight. Together they mean deletion is a distributed systems problem, not a SQL statement.',
      ],
      changes: ['+ Cache, search, topic, warehouse found', '+ Logs and 35 backups found', '~ 6 places still hold her data'],
      metrics: { places: 6, mapped: 20, longest: 'forever' },
      scene: {
        entities: {
          mira: mira({ state: 'off' }),
          api: api(),
          db: db({ tags: [t('row deleted', 'green', 'check')] }),
          replica: replica({ tags: [t('delete replicated', 'green', 'check')] }),
          cache: cache({ tags: [t('until TTL', 'amber', 'clock')] }),
          search: search({ state: 'hot', tags: [t('still searchable', 'red', 'search')] }),
          backup: backup({ state: 'hot', tags: [t('35 full copies', 'red', 'layers')] }),
          logs: logs({ state: 'hot', tags: [t('email in 400 lines', 'red', 'file')] }),
          topic: topic({ state: 'hot', tags: [t('signup event', 'red', 'mail')] }),
          warehouse: warehouse({ state: 'hot', tags: [t('never cleaned', 'red', 'database')] }),
        },
        links: base(),
        flows: everyday,
      },
    },
    {
      short: 'Data map',
      chapter: 'technique',
      title: 'Classify the data, then map where it goes',
      body: [
        'You cannot delete what you cannot find. Start with a **classification**: *public* (a recipe title), *internal* (feature flags), *personal* (email, name, IP address, device id) and *sensitive* (health data such as allergies, which many laws treat as a special category). Every column, event field and log attribute gets a class.',
        'Then build a **data map**: for each store, which classes it holds, who owns it, how long it keeps data and how a person is deleted from it. Keep the classes next to the schema, and make CI fail when a new column or event field has none. A map that lives in a wiki goes stale in a month.',
        'Classification also changes code. Types that hold personal data decide how they are logged, so a careless `slog.Info("saved", "user", u)` prints an id, not an email.',
      ],
      callout: { kind: 'tip', text: 'The same map answers the other big privacy request, "send me a copy of my data", and the security question "what leaks if this store leaks?".' },
      changes: ['+ Four data classes', '+ Owner, retention, delete method per store', '+ CI check for unclassified fields'],
      metrics: { places: 6, mapped: 100, longest: 'forever' },
      scene: {
        entities: {
          mira: mira({ state: 'off' }),
          api: api({ tags: [t('logs ids only', 'green', 'check')] }),
          db: db({ tags: [t('email: personal', 'blue', 'id'), t('allergies: sensitive', 'violet', 'shield')] }),
          replica: replica({ tags: [t('owner: data team', 'gray', 'user')] }),
          cache: cache({ tags: [t('owner: profile team', 'gray', 'user')] }),
          search: search({ tags: [t('personal', 'blue', 'id')] }),
          backup: backup({ tags: [t('all classes', 'violet', 'layers')] }),
          logs: logs({ tags: [t('should be none', 'amber', 'alert')] }),
          topic: topic({ tags: [t('personal', 'blue', 'id')] }),
          warehouse: warehouse({ tags: [t('personal', 'blue', 'id')] }),
        },
        links: base(),
        flows: everyday,
      },
      go: {
        code: `type User struct {
	ID        string
	Email     string   // personal
	Allergies []string // sensitive: health data
}

// LogValue makes slog print only the ID, whatever a caller passes in.
// slog.Any("user", u) and slog.Info("...", "user", u) both go through it.
func (u User) LogValue() slog.Value {
	return slog.GroupValue(slog.String("id", u.ID))
}`,
        caption: 'A type that implements `slog.LogValuer` controls its own log output. The classification lives in the type, so every call site is safe by default.',
        lesson: 'l7-logging-production',
      },
    },
    {
      short: 'Retention',
      chapter: 'technique',
      title: 'Keep less, for less time',
      body: [
        'Data you never stored cannot leak and never needs deleting. So decide a **retention period** per class and per store, and let machines enforce it: topic retention, object storage lifecycle rules, daily table partitions that are dropped, TTLs on cache keys. A rule a human must remember is not a rule.',
        'Here: logs keep 14 days and must not contain personal data at all, the topic keeps 7 days, backups 35 days, and the warehouse keeps aggregates plus pseudonymous ids instead of raw events.',
        'Retention is the safety net under deletion. If every deletion job failed, the longest copy would still die at 35 days, except in the stores with no limit. Those are the ones to fix first.',
      ],
      callout: { kind: 'insight', text: 'The longest retention period of any store that holds personal data is your real worst-case deletion time. Write it down and shrink it.' },
      changes: ['~ Logs 90 → 14 days, no personal data', '~ Topic 30 → 7 days', '~ Warehouse: aggregates, not raw events', '+ Lifecycle rules enforce all of it'],
      metrics: { places: 6, mapped: 100, longest: '35 days' },
      scene: {
        entities: {
          mira: mira({ state: 'off' }),
          api: api(),
          db: db(),
          replica: replica(),
          cache: cache({ tags: [t('TTL 24 h', 'green', 'timer')] }),
          search: search({ tags: [t('no limit yet', 'amber', 'alert')] }),
          backup: backup({ tags: [t('lifecycle: 35 d', 'green', 'timer')] }),
          logs: logs({ sub: 'kept 14 days', tags: [t('14 d, redacted', 'green', 'timer')] }),
          topic: topic({ sub: 'retention 7 days', tags: [t('7 d', 'green', 'timer')] }),
          warehouse: warehouse({ sub: 'aggregates only', tags: [t('raw events dropped', 'green', 'check')] }),
        },
        links: base(),
        flows: [{ route: ['ua', 'ad'], rate: 1.2, back: true }, { route: ['at', 'tw'], kind: 'msg', rate: 0.7 }, { route: ['ds'], kind: 'mine', rate: 0.4 }],
      },
    },
    {
      short: 'Workflow',
      chapter: 'solution',
      title: 'Deletion is a workflow, not a statement',
      body: [
        'Now make deletion explicit. The API records a **deletion request** (who, when, deadline) and hands it to an erasure service. The service deletes from the stores it can reach directly and publishes a `user.erased` event; every team that owns a store consumes it and deletes from its own system. Each store reports back, and the request is done only when every store on the data map has said so.',
        'Each step must be **idempotent**, because the workflow retries until it succeeds. Deleting an already deleted row is fine; failing the whole request because one cache node was down is not. Watch two numbers: how many requests are open, and the age of the oldest one. The GDPR expects action without undue delay, generally within a month, so page well before that.',
      ],
      callout: { kind: 'tip', text: 'Delete the account first in a way users can see (sign-in disabled, profile hidden), then let the slower background deletion finish. Users get an instant answer; stores get time to retry.' },
      changes: ['+ Deletion request with a deadline', '+ Erasure service, one Eraser per store', '+ user.erased event for store owners', '+ Alert on oldest open request'],
      metrics: { places: 2, mapped: 100, longest: '35 days' },
      scene: {
        entities: {
          mira: mira({ tags: [t('request #4812', 'blue', 'list')] }),
          api: api(),
          db: db({ tags: [t('erased', 'green', 'check')] }),
          replica: replica({ tags: [t('erased', 'green', 'check')] }),
          cache: cache({ tags: [t('key evicted', 'green', 'check')] }),
          search: search({ tags: [t('doc deleted', 'green', 'check')] }),
          backup: backup({ tags: [t('cannot edit', 'amber', 'lock')] }),
          logs: logs({ sub: 'kept 14 days', tags: [t('no personal data', 'green', 'check')] }),
          eraser: eraser({ state: 'new', tags: [t('5 of 7 stores done', 'amber', 'list')] }),
          topic: topic({ x: 3, tags: [t('user.erased', 'blue', 'mail')] }),
          warehouse: warehouse({ tags: [t('rows deleted', 'green', 'check')] }),
        },
        links: {
          ...base(),
          ue: link('api', 'eraser'),
          et: link('eraser', 'topic'),
          ed: link('eraser', 'db', { via: [[-2.5, 7], [-2.5, 2.5], [1, 2.5]] }),
          tc: link('topic', 'cache', { via: [[-2.5, 9.5], [-9.5, 9.5], [-9.5, -7]] }),
          ts: link('topic', 'search', { via: [[5, 7], [5, -14]] }),
        },
        flows: [
          { route: ['ue', 'et'], kind: 'msg', rate: 0.6 },
          { route: ['ed', 'dr'], kind: 'write', rate: 0.6 },
          { route: ['tw'], kind: 'write', rate: 0.6 },
          { route: ['ts'], kind: 'write', rate: 0.6 },
          { route: ['tc'], kind: 'write', rate: 0.5 },
        ],
      },
      go: {
        code: `// Eraser is written once per store that holds personal data. Erase must be
// idempotent: the workflow retries until every store reports done.
type Eraser interface {
	Name() string
	Erase(ctx context.Context, userID string) error
}

func runErasure(ctx context.Context, req Request, stores []Eraser, p *Progress) error {
	var errs []error
	for _, s := range stores {
		if p.Done(req.ID, s.Name()) {
			continue // finished on an earlier attempt
		}
		if err := s.Erase(ctx, req.UserID); err != nil {
			errs = append(errs, fmt.Errorf("%s: %w", s.Name(), err))
			continue
		}
		p.MarkDone(req.ID, s.Name())
	}
	return errors.Join(errs...) // non-nil: retry later; page if past the deadline
}`,
        caption: 'A small interface per store and a durable progress record turn deletion into a retryable loop. `errors.Join` reports every failing store at once instead of stopping at the first.',
        lesson: 'b4-dtx-outbox-cdc',
      },
    },
    {
      short: 'Event logs',
      chapter: 'technique',
      title: 'Logs you cannot edit: topics and event stores',
      body: [
        'An event log is append-only by design: you cannot reach into a Kafka partition and remove one record. Three tools help. **Time retention** drops whole old segments, so a 7-day topic forgets Mira in 7 days. A **compacted topic** keyed by user id keeps only the latest value per key; writing a *tombstone* (the key with an empty value) makes compaction remove her earlier records, and later the tombstone itself.',
        'The third tool is design. An event store kept forever, as in event sourcing, should not carry personal data at all. Put the user id in the event and look the details up when needed, or encrypt the personal fields so they can be made unreadable later.',
      ],
      callout: { kind: 'warn', text: 'Compaction runs in the background, not at the moment you write the tombstone. Count the delay until compaction plus the tombstone retention in your deletion deadline.' },
      changes: ['+ Tombstone for key u_81', '~ Events carry user ids, not emails', '~ Compaction removes older records later'],
      metrics: { places: 1, mapped: 100, longest: '35 days' },
      scene: {
        entities: {
          mira: mira({ state: 'off' }),
          api: api({ tags: [t('events: ids only', 'green', 'id')] }),
          db: db(),
          eraser: eraser(),
          topic: topic({ sub: 'compacted by user id', tags: [t('tombstone: u_81', 'blue', 'ban'), t('compaction pending', 'amber', 'hourglass')] }),
          warehouse: warehouse({ sub: 'aggregates only' }),
          logs: logs({ sub: 'kept 14 days' }),
        },
        links: { ad: link('api', 'db'), ue: link('api', 'eraser'), et: link('eraser', 'topic'), at: link('api', 'topic'), tw: link('topic', 'warehouse'), al: link('api', 'logs', { via: [[-6, 3.5], [-15, 3.5]] }) },
        flows: [{ route: ['ue', 'et'], kind: 'write', rate: 0.7 }, { route: ['at', 'tw'], kind: 'msg', rate: 0.9 }],
      },
    },
    {
      short: 'Backups',
      chapter: 'problem',
      title: 'The backup that brings her back',
      body: [
        'Two weeks later a bad migration corrupts the users table, and we restore last Tuesday\'s backup. Mira\'s row comes back with it. So do the rows of everyone else who left that week. Rewriting every backup on each deletion is impractical, and editing backups weakens them as a recovery tool.',
        'The usual answer is two parts. Backups expire on a short, fixed schedule, so each deletion is complete once the oldest backup that held the person is gone. And a **deletion ledger** records the ids (only the ids) of everyone erased; re-applying it is a mandatory step in the restore runbook, before the restored database takes traffic.',
      ],
      callout: { kind: 'tip', text: 'Keep the ledger as small as possible: an internal id is enough. A list of erased people\'s emails would be a new copy of exactly the data you promised to remove.' },
      predict: {
        question: 'We restore a backup taken before Mira asked to be deleted. What has to happen before that database serves traffic?',
        hint: 'The backup does not know about any deletion that happened after it was taken.',
      },
      changes: ['+ Restore from last Tuesday', '+ Deletion ledger of erased ids', '~ Restore runbook re-applies erasures'],
      metrics: { places: 1, mapped: 100, longest: '35 days' },
      scene: {
        entities: {
          mira: mira({ state: 'off' }),
          api: api({ state: 'off', tags: [t('held until replay', 'amber', 'hourglass')] }),
          db: db({ state: 'hot', tags: [t('Mira is back', 'red', 'undo')] }),
          replica: replica({ state: 'off' }),
          backup: backup({ tags: [t('restoring', 'amber', 'replay')] }),
          ledger: ledger({ state: 'new', tags: [t('re-apply after restore', 'green', 'list')] }),
          eraser: eraser(),
        },
        links: {
          ad: link('api', 'db', { style: 'off' }),
          dr: link('db', 'replica', { style: 'off' }),
          bk: link('backup', 'db'),
          ld: link('ledger', 'db', { via: [[15.5, 3.5], [1, 3.5]] }),
          el: link('eraser', 'ledger', { via: [[-5, 11], [15.5, 11]] }),
        },
        flows: [{ route: ['bk'], kind: 'heavy', rate: 0.8 }, { route: ['ld'], kind: 'write', rate: 0.8 }, { route: ['el'], kind: 'write', rate: 0.3 }],
      },
    },
    {
      short: 'Crypto-shred',
      chapter: 'technique',
      title: 'Crypto-shredding: delete the key, not every copy',
      body: [
        'Some copies are hard to reach: backups, long-lived event stores, archived exports. **Crypto-shredding** handles them. Give each user their own data key, kept in a key store and wrapped by a master key in a KMS. Encrypt Mira\'s personal fields with her key before they are written anywhere. Every copy, in every backup, holds only ciphertext.',
        'To erase her, delete her key. All those copies become unreadable at once, without touching them. The rest of each row (order counts, timestamps, non-personal fields) stays usable.',
        'The limits matter. The key store itself must not live forever in backups, or the key comes back on restore; give it a short backup retention of its own. Plain copies made after decryption (a search index, a log line, a spreadsheet export) are not covered. And whether shredded data counts as erased in law is a question for your counsel; treat it as a strong technical measure.',
      ],
      callout: { kind: 'insight', text: 'This is envelope encryption used in reverse: instead of protecting data by keeping the key, you destroy data by losing the key on purpose.' },
      changes: ['+ One data key per user', '+ Personal fields encrypted before writing', '− Mira\'s key deleted', '~ Backups and events: unreadable for her'],
      metrics: { places: 0, mapped: 100, longest: '7 days' },
      scene: {
        entities: {
          mira: mira({ state: 'off' }),
          api: api({ tags: [t('encrypts per user', 'green', 'lock')] }),
          db: db({ tags: [t('fields: ciphertext', 'green', 'lock')] }),
          replica: replica(),
          cache: cache(),
          search: search(),
          backup: backup({ tags: [t('her rows unreadable', 'green', 'ban')] }),
          logs: logs({ sub: 'kept 14 days' }),
          keys: keys({ state: 'new', tags: [t('u_81 key deleted', 'red', 'key')] }),
          eraser: eraser(),
          topic: topic({ tags: [t('her fields unreadable', 'green', 'ban')] }),
          warehouse: warehouse(),
        },
        links: {
          ...base(),
          ak: link('api', 'keys', { via: [[-9.5, -3.5], [-13, -3.5]] }),
          ek: link('eraser', 'keys', { via: [[-9.5, 7], [-9.5, -7]] }),
        },
        flows: [
          { route: ['ua', 'ad'], rate: 1, back: true },
          { route: ['ak'], kind: 'msg', rate: 0.6, bounce: true },
          { route: ['ek'], kind: 'write', rate: 0.5 },
          { route: ['bk'], kind: 'fail', rate: 0.5 },
        ],
      },
    },
    {
      short: 'Pseudonyms',
      chapter: 'technique',
      title: 'Analytics without names: pseudonyms',
      body: [
        'The product team still wants to know how many people plan meals on Sundays. They do not need to know it was Mira. **Pseudonymisation** replaces the user id with a value that cannot be linked back without a separately kept secret, for example an HMAC of the id with a key only the pipeline holds.',
        'Be precise about what this buys. Pseudonymised data is still personal data under the GDPR, because someone with the key can re-link it. It lowers the risk of a warehouse leak and makes access easier to grant. **Anonymous** data is different: aggregates with small groups suppressed, where no one can be singled out. Destroying or rotating the HMAC key turns old pseudonyms into ids that point at nobody.',
      ],
      changes: ['+ Warehouse uses HMAC pseudonyms', '+ Key held by the pipeline only', '~ Dashboards read aggregates'],
      metrics: { places: 0, mapped: 100, longest: '7 days' },
      scene: {
        entities: {
          mira: mira({ state: 'off' }),
          api: api(),
          db: db(),
          eraser: eraser(),
          topic: topic({ sub: 'retention 7 days' }),
          warehouse: warehouse({ sub: 'pseudonymous ids', tags: [t('id → HMAC', 'green', 'hash'), t('still personal data', 'amber', 'alert')] }),
          keys: keys({ label: 'pipeline HMAC key', sub: 'rotated quarterly', x: 20, y: 8 }),
        },
        links: { ad: link('api', 'db'), at: link('api', 'topic'), tw: link('topic', 'warehouse'), kw: link('keys', 'warehouse') },
        flows: [{ route: ['ad'], rate: 1, back: true }, { route: ['at', 'tw'], kind: 'msg', rate: 1.2 }, { route: ['kw'], kind: 'msg', rate: 0.3 }],
      },
      go: {
        code: `// pseudonym maps a user ID to a stable analytics ID. Without the key nobody
// can link it back; destroy the key and the link is gone for good.
func pseudonym(key []byte, userID string) string {
	m := hmac.New(sha256.New, key)
	m.Write([]byte(userID))
	return hex.EncodeToString(m.Sum(nil))
}`,
        caption: '`crypto/hmac` with SHA-256 gives the same output for the same id, so joins still work. A plain hash of the id would not do: anyone can hash every id and match.',
        lesson: 'l7-security-crypto',
      },
    },
    {
      short: 'Canary user',
      chapter: 'case',
      title: 'Case: the sweep that found two leaks',
      body: [
        'How do you know deletion works? Test it like any other feature. Every day a job creates a synthetic **canary user** with a unique marker in the name and email, uses the app as a person would, then requests erasure. After the deadline, a sweep searches every store for the marker.',
        'The first week it fails twice. A request-logging middleware printed full bodies on 4xx errors, so the marker sat in the logs. And the email vendor still had the canary on the newsletter list: the vendor was never on the data map. The fixes: redact at the logger and stop logging bodies, and add the vendor\'s deletion API to the workflow as another `Eraser`. Third parties that hold your users\' data are part of your system.',
      ],
      callout: { kind: 'tip', text: 'Alert on the sweep, not only on the workflow. A workflow can report success for every store it knows about while a store it does not know about keeps the data.' },
      predict: {
        question: 'Every Eraser reports success. Why might the canary\'s marker still be found somewhere?',
        hint: 'The workflow can only delete from stores it knows about.',
      },
      changes: ['+ Daily canary user and sweep', '+ Logger redaction, no request bodies', '+ Vendor added as an Eraser', '~ Data map gains a store'],
      metrics: { places: 2, mapped: 90, longest: '7 days' },
      scene: {
        entities: {
          mira: mira({ label: 'canary user', sub: 'synthetic, daily', tags: [t('marker c-7f3', 'blue', 'flag')] }),
          api: api(),
          db: db({ tags: [t('clean', 'green', 'check')] }),
          cache: cache(),
          search: search({ tags: [t('clean', 'green', 'check')] }),
          logs: logs({ sub: 'kept 14 days', state: 'hot', tags: [t('marker found', 'red', 'search')] }),
          eraser: eraser(),
          topic: topic({ sub: 'retention 7 days' }),
          warehouse: warehouse({ sub: 'pseudonymous ids', tags: [t('clean', 'green', 'check')] }),
          vendor: vendor({ state: 'hot', tags: [t('not on the map', 'red', 'alert')] }),
          sweep: sweep({ state: 'new' }),
        },
        links: {
          ua: link('mira', 'api'),
          ad: link('api', 'db'),
          ds: link('db', 'search'),
          ac: link('api', 'cache'),
          al: link('api', 'logs', { via: [[-5, 3.5], [-15, 3.5]] }),
          at: link('api', 'topic'),
          tw: link('topic', 'warehouse'),
          tv: link('topic', 'vendor', { via: [[1, 11], [17, 11]] }),
          ss: link('sweep', 'search', { via: [[15.5, -16], [2, -16]] }),
          sw: link('sweep', 'warehouse', { via: [[12, -7], [12, 7]] }),
          sv: link('sweep', 'vendor', { via: [[19, -7], [19, 7]] }),
        },
        flows: [
          { route: ['ua', 'ad'], rate: 0.8, back: true },
          { route: ['al'], kind: 'mine', rate: 0.6 },
          { route: ['at', 'tv'], kind: 'mine', rate: 0.5 },
          { route: ['ss'], kind: 'ping', rate: 0.5, bounce: true },
          { route: ['sw'], kind: 'ping', rate: 0.5, bounce: true },
          { route: ['sv'], kind: 'ping', rate: 0.5, bounce: true },
        ],
      },
    },
    {
      short: 'Must keep',
      chapter: 'tradeoff',
      title: 'What you must keep, and why',
      body: [
        'Erasure is not absolute. Tax law can require invoices for years (how many depends on the country). Fraud and abuse records, and data under a **legal hold** for a lawsuit, may also have to stay. The right to erasure has exceptions for exactly these cases.',
        'Handle them on purpose. Keep only the fields the obligation needs (an invoice needs a billing name and amount, not allergies), move them out of everyday reach, give them their own retention date, and tell the user what you kept and why. A legal hold pauses deletion for the named records only, and is lifted when the case ends.',
      ],
      callout: { kind: 'warn', text: 'Audit logs have the same tension: they must survive, yet they record who did what. Log actor ids rather than names and emails, and give the audit store its own retention rule.' },
      changes: ['+ Invoices kept, minimal fields', '+ Legal hold flag pauses deletion', '~ User told what is kept and why'],
      metrics: { places: 1, mapped: 100, longest: '7 days' },
      scene: {
        entities: {
          mira: mira({ state: 'off', tags: [t('told what is kept', 'blue', 'mail')] }),
          api: api(),
          db: db({ tags: [t('profile erased', 'green', 'check')] }),
          search: search({ tags: [t('erased', 'green', 'check')] }),
          backup: backup({ tags: [t('expires in 35 d', 'green', 'timer')] }),
          eraser: eraser({ tags: [t('skips held records', 'amber', 'flag')] }),
          billing: billing({ tags: [t('name + amounts only', 'amber', 'file'), t('delete after term', 'gray', 'timer')] }),
        },
        links: { ua: link('mira', 'api'), ad: link('api', 'db'), ds: link('db', 'search'), bk: link('db', 'backup'), ue: link('api', 'eraser'), ed: link('eraser', 'db', { via: [[-2.5, 7], [-2.5, 2.5], [1, 2.5]] }) },
        flows: [{ route: ['ue', 'ed'], kind: 'write', rate: 0.6 }, { route: ['ds'], kind: 'write', rate: 0.4 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Deleting a person means deleting every copy: primary and replicas, caches, search indexes, topics, warehouses, logs, vendors and backups. Classify personal data and keep a data map next to the code. Bound every store with machine-enforced retention. Run deletion as an idempotent workflow with a deadline and an alert on the oldest open request. Keep personal data out of append-only logs, re-apply a deletion ledger after restores, and use per-user keys so crypto-shredding reaches copies you cannot edit. Prove it all daily with a canary user.',
        'Some records must survive deletion, and the most important of them is the record of who did what. That is the story **Audit Logging**.',
      ],
      metrics: { places: 0, mapped: 100, longest: '7 days' },
      scene: {
        entities: {
          mira: mira({ state: 'off', tags: [t('erased', 'green', 'check')] }),
          api: api(),
          db: db({ tags: [t('ciphertext fields', 'green', 'lock')] }),
          replica: replica(),
          cache: cache(),
          search: search(),
          backup: backup({ tags: [t('35 d, then gone', 'green', 'timer')] }),
          logs: logs({ sub: 'kept 14 days, redacted' }),
          eraser: eraser(),
          topic: topic({ sub: 'ids, not emails' }),
          warehouse: warehouse({ sub: 'pseudonymous ids' }),
          keys: keys(),
          ledger: ledger(),
        },
        links: {
          ...base(),
          ue: link('api', 'eraser'),
          et: link('eraser', 'topic'),
          ak: link('api', 'keys', { via: [[-9.5, -3.5], [-13, -3.5]] }),
          ld: link('ledger', 'db', { via: [[15.5, 3.5], [1, 3.5]] }),
        },
        flows: [{ route: ['ua', 'ad'], rate: 1, back: true }, { route: ['ue', 'et', 'tw'], kind: 'write', rate: 0.5 }, { route: ['ak'], kind: 'msg', rate: 0.4, bounce: true }],
      },
    },
  ],
  lessons: ['b4-dtx-outbox-cdc', 'b5-async-kafka-rabbitmq', 'b7-ops-disaster-recovery', 'l7-logging-production', 'l7-security-crypto', 'b7-sec-threat-modeling'],
  goTakeaway:
    'In Go, privacy starts in the types. Give types that hold personal data a `LogValue` method so `log/slog` prints ids, not emails, and never log request bodies. Model deletion as a small `Eraser` interface per store, called from a retrying workflow that records progress durably and reports every failure with `errors.Join`. Use `crypto/hmac` for pseudonyms, and `crypto/aes` with `crypto/cipher` (AES-GCM) under per-user data keys wrapped by your KMS, so deleting one key crypto-shreds every copy of that user\'s fields.',
  modelNote: 'A conceptual model: store counts, retention periods and timings are illustrative, packets are slowed down, and legal rules are stated in general terms. Real retention and erasure duties depend on the laws that apply to you; check them with counsel.',
  thinking: {
    model:
      'A person\'s data is not a row; it is every copy that row ever produced. Deletion is a fan-out problem: find every place the data flows and rests, give each a way to forget, and put a time limit on all of them so even failures end.',
    questions: [
      'Where does this personal data flow after it is written: caches, indexes, events, logs, exports, vendors, backups?',
      'Which class is each field, and does this store really need it?',
      'How long does each store keep it, and what enforces that limit?',
      'How is one person removed from each store, and is that operation idempotent?',
      'Which copies cannot be edited (backups, append-only logs), and what makes them forget?',
      'How would we know deletion is broken before a user or regulator tells us?',
    ],
    approach: [
      'Draw the data map: every store, its data classes, owner, retention and delete method.',
      'Shrink first: drop fields you do not need, shorten retention, keep personal data out of logs and long-lived events.',
      'Build deletion as a tracked workflow with one idempotent step per store and a deadline alert.',
      'Cover the uneditable copies: backup expiry plus a deletion ledger, and per-user keys for crypto-shredding.',
      'Verify continuously with a canary user and a sweep across every store, vendors included.',
    ],
    rulesOfThumb: [
      'If a store holds personal data and has no retention limit, that store is your worst-case deletion time.',
      'Logs should contain ids, never emails, names or request bodies; redact in the logger, not at each call site.',
      'Every new store, topic or vendor is a new deletion obligation; add it to the map in the same pull request.',
      'Pseudonymised is not anonymous: if a key can re-link it, treat it as personal data.',
    ],
    misconceptions: [
      { myth: 'We deleted the user row, so the user is deleted.', reality: 'Caches, indexes, events, warehouses, logs, vendors and backups each hold their own copy. Each needs its own deletion path or a retention limit.' },
      { myth: 'Hashing an email anonymises it.', reality: 'Emails are guessable, so a plain hash can be matched by hashing candidate emails. Even a keyed hash is pseudonymous, not anonymous, while the key exists.' },
    ],
    models: ['where-is-the-state', 'data-outlives-code', 'invariants-first'],
  },
}
