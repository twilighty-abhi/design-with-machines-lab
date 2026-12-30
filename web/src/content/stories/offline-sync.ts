import type { Scene, SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A field-service app: technicians edit work orders in basements with no signal.
const phone = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'phone', x: -10, y: -2, label: 'Tech phone', sub: 'field app v5.2', ...extra,
})
const local = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'kv', x: -10, y: 4, label: 'On-device DB', sub: 'SQLite', ...extra,
})
const outbox = (count: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'queue', x: -5, y: 9, label: 'Outbox', sub: 'pending edits', count, capacity: 12, ...extra,
})
const sync = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'service', x: 2, y: -1, label: 'Sync API', sub: 'Go service', go: 'http.Server', load: 0.35, ...extra,
})
const db = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 12, y: -3, label: 'Work orders', sub: 'Postgres', ...extra,
})
const clog = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'log', x: 8, y: 7, label: 'Change log', sub: 'seq per tenant', ...extra,
})
const office = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'browser', x: 2, y: -8, label: 'Dispatcher', sub: 'office web app', ...extra,
})
const oldPhone = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'phone', x: -4, y: -8, label: 'Old phone', sub: 'field app v3.9', ...extra,
})

const links = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  pl: { from: 'phone', to: 'local', ...extra.pl },
  lo: { from: 'local', to: 'outbox', ...extra.lo },
  os: { from: 'outbox', to: 'sync', label: 'push', via: [[2, 9]], ...extra.os },
  ps: { from: 'phone', to: 'sync', style: 'dashed', label: 'pull', ...extra.ps },
  sd: { from: 'sync', to: 'db', ...extra.sd },
  // clog → sync so change flows (['sc', 'ps']) start at the log and travel to the phone.
  sc: { from: 'clog', to: 'sync', ...extra.sc },
})

const pushFlow = (rate = 1.2, extra: Partial<SceneFlow> = {}): SceneFlow => ({ route: ['pl', 'lo', 'os', 'sd'], kind: 'write', rate, ...extra })
const pullFlow = (rate = 1, extra: Partial<SceneFlow> = {}): SceneFlow => ({ route: ['ps', 'sc'], kind: 'req', rate, back: true, ...extra })

const base = (n = 0, p: Partial<SceneEntity> = {}, s: Partial<SceneEntity> = {}, c: Partial<SceneEntity> = {}): Scene => ({
  entities: { phone: phone(p), local: local(), outbox: outbox(n), sync: sync(s), db: db(), clog: clog(c) },
  links: links(),
  flows: [pushFlow(), pullFlow()],
})

export const story: Story = {
  id: 'offline-sync',
  part: 'communication',
  title: 'Offline-first Sync & Old Clients',
  summary: 'Phones go offline and never upgrade: sync cursors, conflict handling, delta sync, and supporting app versions from last year.',
  minutes: 11,
  level: 'advanced',
  metrics: [
    { id: 'pending', label: 'Pending edits', unit: 'count', good: 'low' },
    { id: 'lag', label: 'p95 sync lag', unit: 'ms', good: 'low' },
    { id: 'payload', label: 'Pull size', unit: 'bytes', good: 'low' },
    { id: 'lost', label: 'Lost edits / day', unit: 'count', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'write', label: 'queued edit' },
    { kind: 'msg', label: 'change from server' },
    { kind: 'heavy', label: 'full download' },
    'retry',
    'fail',
  ],
  goals: [
    { text: 'Why the local database, not the network, must serve the screen', step: 1 },
    { text: 'An outbox with client-made ids that is safe to replay', step: 2 },
    { text: 'Delta sync with opaque cursors instead of timestamps', step: 4 },
    { text: 'Tombstones, retention and the full-resync fallback', step: 5 },
    { text: 'Choosing a conflict policy: last writer, field merge, CRDT or ask the user', step: 8 },
    { text: 'Keeping year-old app versions safe: unknown fields, gating, forced upgrade', step: 10 },
    { text: 'What to measure and how to roll out sync changes', step: 11 },
  ],
  steps: [
    {
      short: 'No signal',
      chapter: 'problem',
      title: 'The basement has no signal',
      body: [
        'Our technicians close work orders in plant rooms and car parks. The first version of the app called the Go API on every save. Underground, every save spun for 30 seconds and then failed.',
        'Technicians learned to write notes on paper and type them in later, or not at all. The app was online-only, and the job is not.',
      ],
      callout: { kind: 'warn', text: 'If the network is on the path of every tap, the app is only as reliable as the worst cell coverage your users visit.' },
      metrics: { pending: 0, lag: '—', payload: 40_000_000, lost: 340 },
      scene: {
        entities: {
          phone: phone({ state: 'slow', tags: [{ text: 'no signal', tone: 'red', icon: 'ban' }] }),
          sync: sync({ load: 0.2 }),
          db: db(),
        },
        links: { ps: { from: 'phone', to: 'sync', fail: 0.9, label: 'every save' }, sd: { from: 'sync', to: 'db' } },
        flows: [{ route: ['ps'], kind: 'req', rate: 1.4, back: true }],
      },
    },
    {
      short: 'Local first',
      chapter: 'solution',
      title: 'Write locally, sync later',
      body: [
        'Flip it around. The screen reads and writes an **on-device database**, so a save takes milliseconds with or without signal. Each change is also appended to an **outbox**: a durable list of pending edits.',
        'When the phone is online, a background job pushes the outbox to the Sync API in order, and pulls changes other people made. The server stays the source of truth; the phone holds a working copy plus a list of what it still owes.',
      ],
      callout: { kind: 'insight', text: 'Offline-first moves the hard part from "is the network up?" to "how do two copies agree later?" The rest of this story is that second question.' },
      changes: ['+ On-device DB serves the UI', '+ Outbox of pending edits', '~ Saves no longer touch the network'],
      metrics: { pending: 12, lag: 95_000, payload: 40_000_000, lost: 0 },
      scene: {
        ...base(9, { tags: [{ text: 'offline', tone: 'amber', icon: 'ban' }] }),
        links: links({ os: { style: 'off' }, ps: { style: 'off' } }),
        flows: [{ route: ['pl', 'lo'], kind: 'write', rate: 1.2 }],
      },
    },
    {
      short: 'Replay safely',
      chapter: 'technique',
      title: 'Every edit gets an id from the phone',
      predict: {
        question: 'The push reaches the server and is saved, but the reply is lost when the train enters a tunnel. The phone retries. What stops the edit being applied twice?',
        hint: 'The phone cannot tell "never arrived" from "arrived, reply lost".',
      },
      body: [
        'The phone gives each outbox entry a random **mutation id** (a UUID) when the user taps save, not when it uploads. A retry sends the same id. The server records applied ids in the same transaction as the change, so a repeat finds the id and does nothing.',
        'Records created offline need ids too, so the phone mints those as well. Then a new work order can be edited, photographed and linked before the server has ever heard of it, and nothing needs renumbering later.',
        'The phone removes an entry from the outbox only after the server confirms it. Push in order, one batch at a time: an edit to a record must not arrive before the record exists.',
      ],
      callout: { kind: 'tip', text: 'Scope mutation ids by user on the server. A phone is an untrusted client, and ids it sends must not let it collide with, or probe for, other users\u2019 writes.' },
      changes: ['+ Mutation id per edit', '+ applied_mutations table', '~ Retries are harmless'],
      metrics: { pending: 0, lag: 95_000, payload: 40_000_000, lost: 0 },
      scene: {
        ...base(0, { tags: [{ text: 'back online', tone: 'green', icon: 'check' }] }, { tags: [{ text: 'dedupe by id', icon: 'id' }] }),
        flows: [
          pushFlow(1.2),
          { route: ['os'], kind: 'retry', rate: 0.5 },
        ],
      },
      go: {
        code: `func (s *Store) Apply(ctx context.Context, m Mutation) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	res, err := tx.ExecContext(ctx,
		\`INSERT INTO applied_mutations (user_id, id) VALUES ($1, $2)
		 ON CONFLICT (user_id, id) DO NOTHING\`, m.UserID, m.ID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil // a retry: already applied
	}
	if err := applyChange(ctx, tx, m); err != nil {
		return err
	}
	return tx.Commit()
}`,
        caption: 'Recording the id and applying the change commit together, so there is no window where one happened without the other. `ON CONFLICT` is Postgres syntax; other databases have an equivalent.',
        lesson: 'b2-api-pagination-idempotency',
      },
    },
    {
      short: 'Full download',
      chapter: 'problem',
      title: 'Downloading everything, every time',
      body: [
        'Pulling was simple: "give me all my work orders". With 6,000 orders and their checklists, that is about 40 MB on every app open, over a metered connection, draining a battery that has to last a shift.',
        'Almost none of it changed since the last pull. We are paying for the whole table to learn about three edits.',
      ],
      callout: { kind: 'warn', text: 'Full downloads also scale badly on the server: every app open becomes a big read query and a big response.' },
      changes: ['~ Each pull returns every record', '~ Sync API load rises at shift start'],
      metrics: { pending: 0, lag: 95_000, payload: 40_000_000, lost: 0 },
      scene: {
        ...base(0, {}, { load: 0.82, state: 'hot', tags: [{ text: 'big reads', tone: 'red', icon: 'alert' }] }),
        flows: [pushFlow(0.6), { route: ['ps', 'sc'], kind: 'heavy', rate: 0.8, back: true, speed: 0.5 }],
      },
    },
    {
      short: 'Cursors',
      chapter: 'technique',
      title: 'Delta sync with a cursor',
      predict: {
        question: 'Why not simply ask the server for "everything updated after 10:42:07", the time of the last pull?',
        hint: 'Think about two transactions: one stamps 10:42:06 but commits at 10:42:09.',
      },
      body: [
        'Every write also appends a row to a **change log** with a sequence number that grows per tenant. The phone keeps a **cursor**, the last sequence it has applied, and asks "changes after cursor". The reply is a page of changes plus the new cursor.',
        'Timestamps are a trap. Clocks differ between servers, and a transaction can stamp a row at 10:42:06 but commit at 10:42:09, after a pull at 10:42:07 already moved past it. That change is skipped forever. A sequence assigned in commit order, or a database change stream, does not have this gap.',
        'Make the cursor **opaque** (an encoded token, not a raw number) so you can change what is inside it later. The phone saves the new cursor in the same local transaction that applies the page, so a crash halfway never skips or doubles a page.',
      ],
      callout: { kind: 'insight', text: 'A cursor turns "what do I have?" into one small number the client owns. The server keeps no per-device state.' },
      changes: ['+ Change log with sequence numbers', '+ Opaque cursor on the phone', '~ Pull size 40 MB → about 18 kB'],
      metrics: { pending: 0, lag: 4_000, payload: 18_000, lost: 0 },
      scene: {
        ...base(0, { tags: [{ text: 'cursor c_8f21', icon: 'hash' }] }, { load: 0.3 }, { state: 'new', tags: [{ text: 'seq 48113', icon: 'list' }] }),
        flows: [pushFlow(0.8), { route: ['sd'], kind: 'write', rate: 0.6 }, { route: ['sc', 'ps'], kind: 'msg', rate: 1.2 }],
      },
      go: {
        code: `func (h *SyncHandler) Changes(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user := userFrom(ctx)
	after, err := decodeCursor(r.URL.Query().Get("cursor"))
	if err != nil {
		http.Error(w, "bad cursor", http.StatusBadRequest)
		return
	}
	if after < h.oldestKept(ctx, user.TenantID) {
		http.Error(w, "resync required", http.StatusGone)
		return
	}
	page, err := h.changesAfter(ctx, user, after, 500)
	if err != nil {
		http.Error(w, "try again", http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"changes": page.Changes,
		"cursor":  encodeCursor(page.LastSeq),
		"more":    page.More,
	})
}`,
        caption: 'Pages are bounded (500 changes), the cursor is decoded and checked on every call, and changes are always filtered by the caller, never trusted from the token. The `410 Gone` branch is the next two steps.',
        lesson: 'l5-rest-conventions',
      },
    },
    {
      short: 'Tombstones',
      chapter: 'technique',
      title: 'Deletes leave a tombstone',
      body: [
        'A dispatcher deletes a cancelled order. If the row simply disappears, there is nothing to put in the change log, and every phone keeps showing the cancelled job forever.',
        'So a delete writes a **tombstone**: a change that says "order 7731 was deleted at seq 48120". Phones apply it and drop the row. Tombstones cannot live forever either, or the log grows without bound, so the server keeps changes for a **retention window**, say 30 days, and then compacts them away.',
      ],
      callout: { kind: 'tip', text: 'Deletes that arrive from a phone are tombstones too. Treat "delete" as an edit with a mutation id, so a delete and a later edit of the same record can be put in order.' },
      changes: ['+ Tombstones in the change log', '+ 30-day retention (illustrative)', '~ Compaction drops older changes'],
      metrics: { pending: 0, lag: 4_000, payload: 19_000, lost: 0 },
      scene: {
        entities: {
          phone: phone(),
          local: local({ tags: [{ text: 'order 7731 removed', icon: 'check' }] }),
          outbox: outbox(0),
          sync: sync(),
          db: db(),
          clog: clog({ tags: [{ text: 'tombstone 7731', tone: 'gray', icon: 'ban' }, { text: 'keep 30 days', icon: 'clock' }] }),
          office: office({ tags: [{ text: 'delete order', tone: 'amber' }] }),
        },
        links: { ...links(), bs: { from: 'office', to: 'sync' } },
        flows: [{ route: ['bs', 'sc'], kind: 'write', rate: 0.6 }, { route: ['sc', 'ps'], kind: 'msg', rate: 1 }],
      },
    },
    {
      short: 'Full resync',
      chapter: 'technique',
      title: 'Cursor too old: start again, keep the outbox',
      predict: {
        question: 'A phone sat in a drawer for 45 days and the server keeps 30 days of changes. What must happen when it asks for changes after its old cursor?',
      },
      body: [
        'The changes after its cursor, including some tombstones, are gone. Sending the rest would leave deleted orders alive on the phone. The server must refuse, with a distinct answer such as `410 Gone`, and the phone does a **full resync**: download a fresh snapshot with a new cursor, replace its local copy, then push its outbox again on top.',
        'The outbox is the part you must not lose. The technician\u2019s unsent notes survive the resync because they live in the outbox, not in the local tables being replaced.',
        'Full resync is also your escape hatch for local corruption and for client bugs. Rate-limit it on the server: after an outage or a bad release, thousands of phones may resync at once.',
      ],
      callout: { kind: 'warn', text: 'Build and test the resync path from day one. It is rare, so it is the path most likely to be broken when you finally need it.' },
      changes: ['+ 410 → snapshot + new cursor', '~ Outbox replayed after resync', '~ Resyncs rate-limited per tenant'],
      metrics: { pending: 3, lag: 4_000, payload: 21_000, lost: 0 },
      scene: {
        ...base(3, { sub: 'offline 45 days', tags: [{ text: 'cursor expired', tone: 'amber', icon: 'clock' }] }, { tags: [{ text: '410 resync', tone: 'amber', icon: 'refresh' }] }),
        flows: [
          { route: ['ps'], kind: 'fail', rate: 0.4 },
          { route: ['ps', 'sd'], kind: 'heavy', rate: 0.4, back: true, speed: 0.6 },
          { route: ['lo', 'os'], kind: 'write', rate: 0.8 },
        ],
      },
    },
    {
      short: 'Conflict',
      chapter: 'problem',
      title: 'Two people edit the same order',
      predict: {
        question: 'The technician edits the notes offline at 14:05 phone time; the dispatcher edits them online at 14:02. The phone\u2019s clock is 6 minutes fast. With last-writer-wins on device timestamps, whose edit survives?',
        hint: 'Ask what each timestamp really measures.',
      },
      body: [
        'Offline edits mean concurrent edits. While the technician was underground, the dispatcher changed the same order. When the phone reconnects, the server has two versions and no way to ask what anyone meant.',
        'The easy answer, **last writer wins** by timestamp, trusts device clocks. A phone set 6 minutes fast wins every argument; one set wrong by a day can overwrite a week of office work. Either way one person\u2019s edit vanishes and nobody is told.',
      ],
      callout: { kind: 'warn', text: 'Silent data loss is the worst sync bug: nothing errors, nobody notices, and the trust in the app goes first.' },
      changes: ['+ Dispatcher edits the same order', '~ Phone clock 6 min fast', '~ Lost edits 0 → 25 / day'],
      metrics: { pending: 2, lag: 4_000, payload: 19_000, lost: 25 },
      scene: {
        entities: {
          phone: phone({ tags: [{ text: 'clock +6 min', tone: 'amber', icon: 'clock' }] }),
          local: local(),
          outbox: outbox(2),
          sync: sync({ state: 'hot', tags: [{ text: 'two versions', tone: 'red', icon: 'split' }] }),
          db: db({ tags: [{ text: 'notes overwritten', tone: 'red', icon: 'alert' }] }),
          clog: clog(),
          office: office({ tags: [{ text: 'edited notes', icon: 'file' }] }),
        },
        links: { ...links(), bs: { from: 'office', to: 'sync' } },
        flows: [pushFlow(0.8), { route: ['bs', 'sd'], kind: 'write', rate: 0.8 }],
      },
    },
    {
      short: 'Merge policy',
      chapter: 'technique',
      title: 'Choose a conflict policy per field',
      body: [
        'First, detect conflicts honestly. Each record carries a **version** the server bumps on every write; an edit from the phone says which version it was based on. Same version: apply it. Older version: someone else got there first, so run the policy.',
        'Then pick per field, not per app. **Field-level merge** keeps both edits when they touched different fields (status from the office, notes from the phone). **Last writer wins**, ordered by the server, is fine for things like "last viewed". **CRDTs** merge sets, counters and shared text automatically, at the cost of extra metadata and no way to enforce rules like "stock never below zero". For what really matters, a signed-off inspection, **ask the user** and show both versions.',
      ],
      callout: { kind: 'tip', text: 'Prefer sending intent ("add photo P", "set status to done") over whole records. Small, specific operations conflict far less than full-record overwrites.' },
      changes: ['+ Base version on every edit', '+ Field-level merge', '+ "Review conflict" screen for sign-offs', '~ Lost edits 25 → 2 / day'],
      metrics: { pending: 0, lag: 4_000, payload: 19_000, lost: 2 },
      scene: {
        entities: {
          phone: phone({ tags: [{ text: 'base v14', icon: 'hash' }] }),
          local: local(),
          outbox: outbox(0),
          sync: sync({ tags: [{ text: 'merge per field', tone: 'green', icon: 'merge' }] }),
          db: db({ tags: [{ text: 'v16: both kept', tone: 'green', icon: 'check' }] }),
          clog: clog(),
          office: office({ tags: [{ text: 'status: done', icon: 'file' }] }),
        },
        links: { ...links(), bs: { from: 'office', to: 'sync' } },
        flows: [pushFlow(0.8), { route: ['bs', 'sd'], kind: 'write', rate: 0.8 }, { route: ['sc', 'ps'], kind: 'msg', rate: 0.8 }],
      },
    },
    {
      short: 'Old apps',
      chapter: 'case',
      title: 'Case: last year\u2019s app wipes a new field',
      body: [
        'We added photo checklists in v5. A month later, checklists started vanishing. The cause: about 9% of active phones still ran v3.9 (people turn off auto-update), and v3.9 saved a work order by sending the **whole record** it knew about. It did not know about checklists, so every save from an old phone erased them.',
        'Two rules prevent this. Old clients must **keep fields they do not understand**: store the record as received and send back only what the user changed. And the server must never treat a missing field from a client as "set to empty"; patches name the fields they change.',
        'New record types are a second trap. A v3.9 phone that receives a checklist change it cannot render may crash in a loop. The server knows the client version, so it can leave those changes out, or send a placeholder the old app already knows how to show.',
      ],
      callout: { kind: 'warn', text: 'You can redeploy your server in minutes. Some phones will run today\u2019s app for years. Every sync change has to be safe for all of them.' },
      changes: ['+ Old phone on v3.9', '~ Full-record saves erase checklists', '~ Lost edits 2 → 60 / day'],
      metrics: { pending: 1, lag: 4_000, payload: 19_000, lost: 60 },
      scene: {
        entities: {
          phone: phone(),
          local: local(),
          outbox: outbox(0),
          sync: sync(),
          db: db({ state: 'hot', tags: [{ text: 'checklists erased', tone: 'red', icon: 'alert' }] }),
          clog: clog(),
          old: oldPhone({ tags: [{ text: 'sends whole record', tone: 'red', icon: 'bug' }] }),
        },
        links: { ...links(), os2: { from: 'old', to: 'sync', fail: 0.3 } },
        flows: [pushFlow(0.6), { route: ['os2', 'sd'], kind: 'write', rate: 0.9 }],
      },
    },
    {
      short: 'Version gate',
      chapter: 'technique',
      title: 'Minimum versions and a forced upgrade',
      body: [
        'Every request carries the app version and a **sync protocol version**. The server uses them three ways: shape responses for what the client can handle, refuse risky writes, and below a **minimum supported version**, reply "upgrade required" so the app shows a blocking upgrade screen.',
        'Ship that check in your very first release. An app that does not understand "upgrade required" can never be told to upgrade. Show a soft prompt first and a hard block only for versions that are unsafe, and always accept the outbox before blocking, so the technician\u2019s unsent work reaches the server.',
        'Pick the minimum from data, not hope: a dashboard of active devices by version tells you how many people a new floor will lock out.',
      ],
      callout: { kind: 'insight', text: 'Old-client support is a contract with an end date. Write down how long you support a version, and raise the floor on a schedule.' },
      changes: ['+ App and protocol version on every call', '+ Minimum version from config', '+ Upgrade screen (push still accepted)', '~ Lost edits 60 → 2 / day'],
      metrics: { pending: 0, lag: 4_000, payload: 19_000, lost: 2 },
      scene: {
        entities: {
          phone: phone({ tags: [{ text: 'v5.2 ok', tone: 'green', icon: 'check' }] }),
          local: local(),
          outbox: outbox(0),
          sync: sync({ tags: [{ text: 'min v4.0', icon: 'shield' }] }),
          db: db(),
          clog: clog(),
          old: oldPhone({ state: 'off', tags: [{ text: 'upgrade required', tone: 'amber', icon: 'ban' }] }),
        },
        links: { ...links(), os2: { from: 'old', to: 'sync', style: 'dashed', label: 'push only' } },
        flows: [pushFlow(0.8), pullFlow(0.8), { route: ['os2'], kind: 'req', rate: 0.4, back: true }],
      },
      go: {
        code: `func requireVersion(minimum func() Version, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		v, err := ParseVersion(r.Header.Get("X-App-Version"))
		if err != nil {
			http.Error(w, "missing app version", http.StatusBadRequest)
			return
		}
		if v.Less(minimum()) && r.URL.Path != "/sync/push" {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUpgradeRequired)
			io.WriteString(w, \`{"error":"upgrade_required"}\`)
			return
		}
		ctx := withClientVersion(r.Context(), v)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}`,
        caption: 'Middleware reads the version once and puts it in the context, so handlers can filter changes the client cannot render. `minimum` is a function so the floor can come from dynamic config without a deploy. Pushes are always let through so no unsent work is lost; `426` is one choice, any code the old app understands works.',
        lesson: 'b2-api-versioning-evolution',
      },
    },
    {
      short: 'Operate it',
      chapter: 'case',
      title: 'Running sync in production',
      body: [
        'Sync fails quietly, on phones you cannot log in to, so measure from both ends. On the server: pull and push rates, page sizes, `410` resync rate, conflicts per field, and changes held back by version. From the app (with consent): **outbox age**, the oldest unsent edit on each device, and time from save to server confirmation. Alert when outbox age climbs; that is a technician whose work is not reaching the office.',
        'Roll out sync changes slowly. Server changes stay backward compatible and sit behind a flag; app releases go out in staged rollouts while you watch conflict and resync rates by version. Keep a server switch that forces affected devices to resync if a bad build corrupts local data.',
        'Security lives on the server. Every pull re-checks who the user is and filters by tenant, whatever the cursor says. The local database holds customer data on a device that can be lost, so encrypt it and wipe it on logout or remote sign-out.',
      ],
      callout: { kind: 'tip', text: 'Test sync with a fake clock and a flaky network in CI: airplane mode mid-push, duplicate replies, a 45-day-old cursor, an old client version. These cases are cheap to script and expensive to find in the field.' },
      changes: ['+ Outbox age from devices', '+ Conflict and resync dashboards by version', '+ Force-resync switch', '~ p95 sync lag 4 s → 3.5 s'],
      metrics: { pending: 0, lag: 3_500, payload: 19_000, lost: 2 },
      scene: {
        entities: {
          phone: phone({ tags: [{ text: 'outbox age 40 s', icon: 'timer' }] }),
          local: local({ tags: [{ text: 'encrypted', icon: 'lock' }] }),
          outbox: outbox(1),
          sync: sync({ tags: [{ text: 'tenant check', icon: 'shield' }] }),
          db: db(),
          clog: clog(),
          mon: { kind: 'monitor', x: 2, y: 14, label: 'Sync dashboards', sub: 'lag, conflicts, versions', state: 'new' },
        },
        links: { ...links(), sm: { from: 'sync', to: 'mon', style: 'dashed' } },
        flows: [pushFlow(0.8), pullFlow(0.8), { route: ['sm'], kind: 'msg', rate: 0.6 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'The phone\u2019s own database serves the screen; an outbox of edits with phone-made ids replays safely; a change log and an opaque cursor make pulls small; tombstones carry deletes, and a `410` sends expired cursors to a full resync that keeps the outbox. Conflicts are detected with base versions and settled per field. Old apps keep unknown fields, send patches, and meet a minimum version they were built to understand.',
        'Sync tells the phone what changed when it asks. To tell an online phone to ask *now*, see **Real-time Updates**.',
      ],
      metrics: { pending: 0, lag: 3_500, payload: 19_000, lost: 2 },
      scene: base(0, { tags: [{ text: 'cursor c_9a07', icon: 'hash' }] }),
    },
  ],
  lessons: ['b4-cons-eventual-crdts', 'b4-repl-multi-leader-leaderless', 'b8-design-file-storage', 'b2-api-pagination-idempotency', 'b2-api-versioning-evolution', 'b4-dtx-outbox-cdc'],
  goTakeaway:
    'On the Go side, sync is ordinary HTTP plus careful transactions. A push handler decodes a batch with `encoding/json`, applies each mutation inside a `database/sql` transaction that also records its id, and returns per-mutation results so the client knows what to drop from its outbox. A pull handler decodes an opaque cursor (often `encoding/base64` over a small struct), runs a bounded query on the change log and returns the next cursor. Middleware parses the app version once and stores it in the `context.Context`, so every handler can tailor what it sends. Write table tests for the awkward cases: duplicate mutation ids, an expired cursor that must return `410`, and a patch from an old client that omits fields it does not know.',
  thinking: {
    model: 'An offline-first app is a tiny replica that is allowed to disagree for a while. Every design choice answers one of three questions: how does each side learn what changed, what happens when the same change arrives twice, and who wins when two changes collide?',
    questions: [
      'Where is the source of truth, and what exactly does the phone owe the server when it reconnects?',
      'If this push or pull is sent twice, or stops halfway, what breaks?',
      'How does a client learn about deletes, and for how long can it be away before that information is gone?',
      'Which fields can two people edit at once, and what should happen to each when they do?',
      'What does the oldest app version still in use do with this change?',
    ],
    approach: [
      'List the record types and, for each field, who edits it and how bad losing an edit would be.',
      'Make the local database the only thing the UI reads; route every write through a durable outbox with phone-made ids.',
      'Add a server-side change log with sequence numbers and an opaque cursor; define retention and the full-resync path.',
      'Pick a conflict policy per field: server-ordered last writer, field merge, CRDT, or a user-facing conflict screen.',
      'Version the sync protocol, ship the "upgrade required" check in the first release, and keep every server change additive.',
      'Measure outbox age, conflict rate, resync rate and version spread before and during every rollout.',
    ],
    rulesOfThumb: [
      'Order changes with server sequence numbers or versions, never with device clocks.',
      'Send small intents ("set status", "add photo") rather than whole records; they conflict less and are safe for old clients.',
      'Every client must keep fields it does not understand and never send them back as empty.',
      'Retention must be longer than most offline periods; whatever it is, the full-resync path has to work and keep the outbox.',
      'Assume a few percent of users run versions over a year old unless your version dashboard says otherwise.',
    ],
    misconceptions: [
      { myth: 'Last writer wins is a safe default.', reality: 'It silently discards one edit and, with device timestamps, picks the winner by whose clock is most wrong.' },
      { myth: 'CRDTs solve conflicts, so you do not need to think about them.', reality: 'They guarantee replicas converge, not that the result is what users meant, and they cannot enforce invariants such as a balance never going negative.' },
      { myth: 'We can add a forced-upgrade check when we need it.', reality: 'Only builds that already contain the check can be forced; ship it in version one.' },
    ],
    models: ['where-is-the-state', 'assume-it-happens-twice', 'clocks-lie'],
  },
  modelNote: 'A conceptual model: device counts, payload sizes, lag and lost-edit numbers are illustrative, one phone stands for the fleet, and sync runs continuously here instead of on reconnect.',
}
