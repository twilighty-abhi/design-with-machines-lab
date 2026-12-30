import type { SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A fitness app: accounts and subscriptions, workout logs, sessions and streaks, search.
const users = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: 0, y: -10, count: 8, label: 'Athletes', ...extra,
})
const api = (load = 0.35, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 0, y: -4, label: 'Fitness API', sub: 'Go service', go: 'http.Server', load, ...extra,
})
const sql = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: -10, y: 4, label: 'Postgres', sub: 'accounts · payments', go: 'database/sql', load, ...extra,
})
const docs = (load = 0.35, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 0, y: 4, label: 'Document store', sub: 'workout logs', load, ...extra,
})
const kv = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'kv', x: 10.5, y: 0.5, label: 'Key-value store', sub: 'sessions · streaks', load: 0.25, ...extra,
})
const stream = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'stream', x: -17, y: 5, label: 'Change stream', sub: 'row changes', ...extra,
})
const search = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'search', x: -6, y: 12, label: 'Search engine', sub: 'trainers · classes', load: 0.3, ...extra,
})

const L: Record<string, SceneLink> = {
  ua: { from: 'users', to: 'api' },
  as: { from: 'api', to: 'sql' },
  ad: { from: 'api', to: 'docs' },
  ak: { from: 'api', to: 'kv' },
  ss: { from: 'sql', to: 'stream', style: 'dashed' },
  sx: { from: 'stream', to: 'search', style: 'dashed' },
  ax: { from: 'api', to: 'search', via: [[-4, -1]] },
  sd: { from: 'stream', to: 'docs', style: 'dashed', via: [[-17, 8], [0, 8]] },
}
const pick = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, L[id]]))

const sqlOnly = (load: number, extra: Partial<SceneEntity> = {}) => ({
  entities: { users: users(), api: api(), sql: sql(load, extra) },
  links: pick('ua', 'as'),
  flows: [{ route: ['ua', 'as'], rate: 3, back: true }],
})

const threeStores = (sqlLoad = 0.25, d: Partial<SceneEntity> = {}, k: Partial<SceneEntity> = {}) => ({
  entities: { users: users(), api: api(), sql: sql(sqlLoad), docs: docs(0.35, d), kv: kv(k) },
  links: pick('ua', 'as', 'ad', 'ak'),
  flows: [
    { route: ['ua', ['as', 'ad', 'ak']], pick: 'weights' as const, weights: [0.2, 0.45, 0.35], rate: 4, back: true },
  ],
})

export const story: Story = {
  id: 'sql-vs-nosql',
  part: 'data',
  title: 'SQL vs NoSQL',
  summary: 'Tables with joins and transactions, or documents and keys built to spread out: choose by access pattern.',
  minutes: 11,
  level: 'beginner',
  metrics: [
    { id: 'p95', label: 'p95 latency', unit: 'ms', good: 'low' },
    { id: 'primary', label: 'Postgres CPU', unit: 'pct', good: 'low' },
    { id: 'stores', label: 'Data stores to run', unit: 'count', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'write', label: 'write' },
    { kind: 'heavy', label: 'expensive query' },
    { kind: 'msg', label: 'change event' },
  ],
  goals: [
    { text: 'What tables, joins and transactions give you', step: 1 },
    { text: 'Where a single relational database strains', step: 2 },
    { text: 'Document and key-value stores, and what they give up', step: 5 },
    { text: 'Keeping two stores in step with an outbox, not dual writes', step: 6 },
    { text: 'Choosing by access pattern, store by store', step: 8 },
    { text: 'Search engines and other specialists', step: 9 },
  ],
  steps: [
    {
      short: 'Tables',
      chapter: 'setup',
      title: 'One Postgres, many tables',
      body: [
        'Our fitness app starts like most apps: a Go API and one **relational** database. Data lives in tables with fixed columns, the **schema**: `users`, `subscriptions`, `workouts`.',
        'Rows point at each other through keys, and a **join** combines them in one query, such as "the latest workouts from everyone in my running club, with their names". The database plans how to fetch it; we just describe what we want.',
      ],
      callout: { kind: 'tip', text: 'Relational databases have decades of tools, docs and operational know-how behind them. When unsure, they are a very safe default.' },
      metrics: { p95: 60, primary: 45, stores: 1 },
      scene: sqlOnly(0.45),
      go: {
        code: `rows, err := db.QueryContext(ctx,
	"SELECT w.id, w.kind, w.started_at, u.name FROM workouts w "+
		"JOIN users u ON u.id = w.user_id WHERE u.club_id = $1 "+
		"ORDER BY w.started_at DESC LIMIT 20", clubID)
if err != nil {
	return nil, err
}
defer rows.Close()
var feed []FeedItem
for rows.Next() {
	var it FeedItem
	if err := rows.Scan(&it.ID, &it.Kind, &it.Started, &it.Name); err != nil {
		return nil, err
	}
	feed = append(feed, it)
}
return feed, rows.Err()`,
        caption: 'One query joins two tables. Placeholders (`$1`) keep values out of the SQL text, and `rows.Err()` reports errors that ended the loop early.',
        lesson: 'l5-database-sql-basics',
      },
    },
    {
      short: 'Transactions',
      chapter: 'technique',
      predict: {
        question: 'Without a transaction, the process crashes after the payment INSERT but before the plan UPDATE. What state is the athlete left in?',
      },
      title: 'All or nothing',
      body: [
        'Upgrading to Pro is two writes: record the payment and change the plan. If the process dies between them, someone paid and got nothing, or got Pro for free.',
        'A **transaction** groups the writes: both commit or neither does. Relational databases guarantee this with the **ACID** properties: atomic, consistent (constraints hold), isolated (others never see half a change) and durable (committed means saved).',
      ],
      callout: { kind: 'insight', text: 'Money, orders, stock and anything with invariants across rows is where transactions earn their keep.' },
      changes: ['+ Payment and plan change in one transaction'],
      metrics: { p95: 60, primary: 45, stores: 1 },
      scene: {
        ...sqlOnly(0.45, { tags: [{ text: 'BEGIN … COMMIT', tone: 'green', icon: 'lock' }] }),
        flows: [
          { route: ['ua', 'as'], rate: 3, back: true },
          { route: ['as'], rate: 0.8, kind: 'write' },
        ],
      },
      go: {
        code: `tx, err := db.BeginTx(ctx, nil)
if err != nil {
	return err
}
defer tx.Rollback() // does nothing once Commit succeeds

if _, err := tx.ExecContext(ctx,
	"INSERT INTO payments (user_id, cents) VALUES ($1, $2)", userID, 999); err != nil {
	return err
}
if _, err := tx.ExecContext(ctx,
	"UPDATE subscriptions SET plan = 'pro' WHERE user_id = $1", userID); err != nil {
	return err
}
return tx.Commit()`,
        caption: 'Begin, defer a rollback, commit at the end. Any early return undoes both writes.',
        lesson: 'l5-transactions',
      },
    },
    {
      short: 'Strain',
      chapter: 'problem',
      title: 'Workouts do not fit one shape',
      body: [
        'A run has distance, GPS points and per-kilometre splits. A lifting session has exercises, sets, reps and weights. A swim has laps and strokes. Squeezing them into one `workouts` table means dozens of mostly empty columns, or side tables joined back together on every read, and a migration for every new sport.',
        'Meanwhile watches upload samples all day, and every write in the app goes through the one Postgres primary. It sits at 92% CPU.',
        'Before adding a new kind of database, check the cheap fixes: are the hot queries indexed, can reads move to a **read replica**, would a bigger machine buy a year, can old workouts be **partitioned** by month? Here those buy time, but the shape problem remains, so we look further.',
      ],
      callout: { kind: 'warn', text: 'The classic strains of one relational database at scale: rigid shapes for varied data, and a single machine taking every write.' },
      changes: ['+ Many workout types', '~ workouts: 80 columns, mostly empty', '~ Postgres CPU 45% → 92%'],
      metrics: { p95: 380, primary: 92, stores: 1 },
      scene: {
        entities: {
          users: users({ count: 12 }),
          api: api(0.6),
          sql: sql(0.92, { state: 'hot', tags: [{ text: '80 columns', tone: 'amber', icon: 'list' }, { text: 'all writes', tone: 'red', icon: 'alert' }] }),
        },
        links: pick('ua', 'as'),
        flows: [{ route: ['ua', 'as'], rate: 4.5, pattern: ['write', 'write', 'req'], back: true }],
      },
    },
    {
      short: 'Documents',
      chapter: 'solution',
      title: 'Each workout its own document',
      body: [
        'A **document store** such as MongoDB keeps each record as a self-contained JSON-like document. A run and a lifting session can have completely different fields in the same collection, and a new sport needs no migration.',
        'Everything about one workout lives together, so showing it is a single read with no joins. Documents are usually spread across nodes by a key such as the user id, so writes scale out too.',
      ],
      callout: { kind: 'warn', text: 'Schema-free storage is not schema-free data. The shape checks move from the database into your code.' },
      changes: ['+ Document store for workout logs', '~ Postgres keeps accounts and payments', '~ Postgres CPU 92% → 35%'],
      metrics: { p95: 70, primary: 35, stores: 2 },
      scene: {
        entities: { users: users(), api: api(), sql: sql(0.35), docs: docs(0.4, { state: 'new', tags: [{ text: 'run ≠ lift ≠ swim', icon: 'file' }] }) },
        links: pick('ua', 'as', 'ad'),
        flows: [{ route: ['ua', ['as', 'ad']], pick: 'weights', weights: [0.3, 0.7], rate: 4, back: true }],
      },
      go: {
        code: `type Workout struct {
	ID      string
	UserID  string
	Kind    string          // "run", "lift", "swim"
	Details json.RawMessage // shape depends on Kind
}

type RunDetails struct {
	DistanceM int
	Splits    []time.Duration
}

func runDetails(w Workout) (RunDetails, error) {
	if w.Kind != "run" {
		return RunDetails{}, fmt.Errorf("workout %s is a %s, not a run", w.ID, w.Kind)
	}
	var d RunDetails
	err := json.Unmarshal(w.Details, &d)
	return d, err
}`,
        caption: '`json.RawMessage` keeps the variable part undecoded until you know its kind. Your Go types become the schema the database no longer enforces.',
        lesson: 'l3-json-basics',
      },
    },
    {
      short: 'Key-value',
      chapter: 'technique',
      title: 'Just look it up by key',
      body: [
        'Sessions, daily streaks and "is this feature on for me" are always fetched by one id. A **key-value** store such as Redis or DynamoDB maps a key to a value: get, set, delete, in about a millisecond.',
        'Each key stands alone, so the data splits across many nodes almost for free. There is nothing to query, and that is the point.',
        'The one design decision that matters is the **partition key**. Spread by user id and load spreads evenly. Key a counter by date, such as `streaks:2026-12-30`, and every write today lands on one node: a **hot partition**.',
      ],
      callout: { kind: 'tip', text: 'Good fits: sessions, carts, counters, rate-limit buckets, feature flags. Anything you never need to search.' },
      changes: ['+ Key-value store for sessions and streaks', '~ Postgres CPU 35% → 25%', '~ p95 70 → 45 ms'],
      metrics: { p95: 45, primary: 25, stores: 3 },
      scene: threeStores(0.25, {}, { state: 'new', tags: [{ text: 'session:7f3a → user 42', icon: 'key' }] }),
    },
    {
      short: 'Trade-offs',
      chapter: 'tradeoff',
      title: 'What spreading out costs',
      body: [
        'NoSQL stores scale out easily largely *because* they give things up: joins across records, transactions across many records (often limited or slower), and sometimes strong consistency by default. You design the data around the queries you know in advance.',
        'These are defaults, not laws, and the lines keep blurring. Postgres stores and indexes JSON with `jsonb`. MongoDB and DynamoDB offer multi-record transactions. Distributed SQL databases such as Spanner and CockroachDB spread SQL tables across machines.',
      ],
      callout: { kind: 'warn', text: 'Choosing NoSQL for scale you do not have yet often means rebuilding joins and transactions by hand in application code.' },
      changes: ['~ No joins across stores', '~ No transaction spans Postgres and the document store'],
      metrics: { p95: 45, primary: 25, stores: 3 },
      scene: threeStores(0.25, { tags: [{ text: 'no joins', tone: 'gray', icon: 'ban' }] }, { tags: [{ text: 'lookups only', tone: 'gray', icon: 'key' }] }),
    },
    {
      short: 'Two stores',
      chapter: 'case',
      title: 'Case: half a deletion',
      predict: {
        question: 'The API deletes an account in Postgres, then crashes before deleting that athlete\'s workout documents. What is left behind, and who will notice?',
        hint: 'There is no transaction that spans both stores.',
      },
      body: [
        'An athlete asks us to delete their account. The handler deletes the Postgres row, then deletes their workout documents. One deploy restarts the pod between the two calls. Now thousands of workout documents point at a user who no longer exists, and nobody finds out until a privacy audit. Writing to two stores from one request, a **dual write**, fails this way sooner or later.',
        'The fix is the **outbox pattern**. In the same Postgres transaction that deletes the user, insert a row into an `outbox` table: "account 42 deleted". A relay reads new outbox rows (or the change stream) and publishes them; a consumer deletes the documents and can retry until it succeeds. Make the consumer **idempotent**, because the relay may deliver the same event twice.',
      ],
      callout: { kind: 'warn', text: 'Every extra store needs an answer to "how does it hear about changes?" If the answer is "the handler writes both", expect drift. Add a nightly job that counts orphans, so drift is seen, not assumed away.' },
      changes: ['+ outbox table, written in the same transaction', '+ Relay publishes outbox rows', '~ Document deletes: retried, idempotent', '− Dual writes from the handler'],
      metrics: { p95: 45, primary: 26, stores: 3 },
      scene: {
        entities: {
          users: users(),
          api: api(),
          sql: sql(0.26, { tags: [{ text: 'DELETE + outbox row', tone: 'green', icon: 'lock' }] }),
          docs: docs(0.35, { tags: [{ text: 'deletes retried', icon: 'replay' }] }),
          kv: kv(),
          stream: stream({ state: 'new', sub: 'outbox rows → events' }),
        },
        links: pick('ua', 'as', 'ad', 'ak', 'ss', 'sd'),
        flows: [
          { route: ['ua', ['ad', 'ak']], pick: 'rr', rate: 2.4, back: true },
          { route: ['ua', 'as'], rate: 0.8, kind: 'write', back: true },
          { route: ['ss', 'sd'], rate: 0.8, kind: 'msg' },
        ],
      },
    },
    {
      short: 'New question',
      chapter: 'case',
      title: 'Case: the query nobody planned for',
      predict: {
        question: 'Product wants average running pace by age group and city. Ages live in Postgres; runs are documents spread by user id. What does answering it cost?',
      },
      body: [
        'The product team asks: "average running pace by age group, per city, last month". In Postgres that is a join and a `GROUP BY`. Our workouts are now documents spread by user id, and ages live in Postgres, so the answer means reading every run document and joining in Go.',
        'The fix is not to bend the operational store. Copy the data into a store built for that question, such as an analytics warehouse fed from both databases, and query it there.',
      ],
      callout: { kind: 'insight', text: 'Document and key-value stores answer the questions you designed for, very fast. New questions are where relational databases shine.' },
      changes: ['+ Ad-hoc analytics query', '~ Full scan of all run documents', '~ p95 45 → 900 ms while it runs'],
      metrics: { p95: 900, primary: 25, stores: 3 },
      scene: {
        ...threeStores(0.25, { load: 0.95, state: 'hot', tags: [{ text: 'scanning every run', tone: 'red', icon: 'search' }] }),
        flows: [
          { route: ['ua', ['as', 'ak']], pick: 'rr', rate: 2, back: true },
          { route: ['ad'], rate: 2, kind: 'heavy', back: true },
        ],
      },
    },
    {
      short: 'Mix them',
      chapter: 'solution',
      title: 'One store per kind of data',
      body: [
        'Real systems mix stores, which is called **polyglot persistence**. Accounts and payments stay relational for transactions and ad-hoc questions. Workout logs live as documents, read whole. Sessions and streaks go to key-value.',
        'Start with one database and add another only when a kind of data clearly wants it. The question is never "SQL or NoSQL?" but "what does this data need: relations and transactions, flexible shapes, or raw lookup speed?"',
        'Count the running cost too. Each store needs backups you have restored at least once, monitoring, upgrades, access control and someone on call who understands it. A managed service removes some of that work, not the need to understand failure modes.',
      ],
      callout: { kind: 'tip', text: 'Write down each feature\'s main reads and writes first. The access pattern picks the store.' },
      changes: ['~ Payments, accounts → Postgres', '~ Workout logs → documents', '~ Sessions, streaks → key-value', '~ Analytics → a separate copy'],
      metrics: { p95: 45, primary: 25, stores: 3 },
      scene: threeStores(0.25, { tags: [{ text: 'read whole', icon: 'file' }] }, { tags: [{ text: 'by key', icon: 'key' }] }),
    },
    {
      short: 'Search',
      chapter: 'case',
      title: 'Case: "beginner yoga near me"',
      body: [
        'Athletes type free text to find trainers and classes. In SQL that becomes `WHERE description ILIKE \'%yoga%\'`: a scan of every row, with no ranking, no typo tolerance and no idea that "beginner" and "beginners" match.',
        'A **search engine** such as Elasticsearch or OpenSearch keeps an **inverted index**: for every word, the list of documents that contain it, plus scores for ranking. It is fed from Postgres by a stream of row changes.',
      ],
      callout: { kind: 'insight', text: 'The search index is a copy, not the source of truth. If it breaks, rebuild it from the database.' },
      changes: ['+ Search engine for trainers and classes', '+ Change stream: Postgres → search', '~ Postgres CPU 25% → 22%'],
      metrics: { p95: 48, primary: 22, stores: 4 },
      scene: {
        entities: {
          users: users(),
          api: api(),
          sql: sql(0.22),
          docs: docs(0.35),
          kv: kv(),
          stream: stream({ state: 'new' }),
          search: search({ state: 'new', tags: [{ text: 'inverted index', icon: 'search' }] }),
        },
        links: pick('ua', 'as', 'ad', 'ak', 'ss', 'sx', 'ax'),
        flows: [
          { route: ['ua', ['as', 'ad', 'ak', 'ax']], pick: 'weights', weights: [0.2, 0.35, 0.3, 0.15], rate: 4, back: true },
          { route: ['ss', 'sx'], rate: 0.8, kind: 'msg' },
        ],
      },
    },
    {
      short: 'Specialists',
      chapter: 'insight',
      title: 'More specialists, each for one job',
      body: [
        'Search is one store built for one access pattern. Heart-rate samples every second suit a **time-series** database. "Friends of friends who ran this route" suits a **graph** database. Huge append-heavy write volumes suit a **wide-column** store such as Cassandra. Files belong in **object storage**.',
        'Each is much better than a general database at its job and worse at everything else, and every extra store is more to run, secure, back up and keep in sync. Here the time-series and graph stores stay ghosts until a measured need appears.',
      ],
      callout: { kind: 'tip', text: 'Many systems run on one relational database for years. Add specialists one at a time, for a reason you can measure.' },
      changes: ['~ Time-series and graph stores: not yet', '~ Stores stay at 4'],
      metrics: { p95: 48, primary: 22, stores: 4 },
      scene: {
        entities: {
          users: users(),
          api: api(),
          sql: sql(0.22),
          docs: docs(0.35),
          kv: kv(),
          stream: stream(),
          search: search(),
          tsdb: { kind: 'db', x: 4, y: 10, label: 'Time-series DB', sub: 'heart-rate samples', state: 'ghost' },
          graph: { kind: 'db', x: 11, y: 8, label: 'Graph DB', sub: 'friends of friends', state: 'ghost' },
        },
        links: pick('ua', 'as', 'ad', 'ak', 'ss', 'sx', 'ax'),
        flows: [
          { route: ['ua', ['as', 'ad', 'ak', 'ax']], pick: 'weights', weights: [0.2, 0.35, 0.3, 0.15], rate: 4, back: true },
          { route: ['ss', 'sx'], rate: 0.6, kind: 'msg' },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Relational databases give you schemas, joins, transactions and answers to questions you did not plan. Document stores give flexible shapes read whole; key-value stores give fast lookups by id; both spread out easily by giving things up. Choose per kind of data, by access pattern, and add stores only for a measured need. When data lives in two stores, sync it through an outbox or change stream, never two writes in one handler.',
        'Whichever store you pick, a query that cannot find its rows quickly reads all of them. The next story, **Indexes**, shows how databases jump straight to the row.',
      ],
      metrics: { p95: 48, primary: 22, stores: 4 },
      scene: {
        entities: { users: users(), api: api(), sql: sql(0.22), docs: docs(0.35), kv: kv(), stream: stream(), search: search() },
        links: pick('ua', 'as', 'ad', 'ak', 'ss', 'sx', 'ax'),
        flows: [
          { route: ['ua', ['as', 'ad', 'ak', 'ax']], pick: 'weights', weights: [0.2, 0.35, 0.3, 0.15], rate: 4, back: true },
          { route: ['ss', 'sx'], rate: 0.6, kind: 'msg' },
        ],
      },
    },
  ],
  lessons: ['b3-rel-model-sql', 'b3-nosql-families', 'b3-nosql-choosing', 'b3-nosql-search', 'l5-database-sql-basics', 'l5-transactions'],
  goTakeaway:
    'In Go, SQL means `database/sql` (or pgx) with placeholders, `QueryContext`, `rows.Scan` and `BeginTx` for transactions, and your structs mirror tables. With a document or key-value store your Go types become the schema: validate on the way in, use `json.RawMessage` or a `Kind` field for varied shapes, and version documents so old ones still decode. Hide each store behind a small repository interface shaped by your access patterns, so a feature that outgrows its store can move without touching handlers.',
  modelNote: 'A conceptual model: latencies, CPU figures and store counts are illustrative, product names are examples rather than endorsements, and the change stream is drawn as one box although it can be logical replication, CDC or an outbox.',
  thinking: {
    model: 'A database is a bet on how data will be read and written. Relational stores bet on not knowing the questions yet; document and key-value stores bet on knowing them exactly. Pick the bet each kind of data can win.',
    questions: [
      'What are the main reads and writes for this data, and how often each?',
      'Which invariants span several records (money, stock, uniqueness) and need a transaction?',
      'Will people ask new questions of this data later, or only the ones we know today?',
      'How big will it get, and how will it split: what is the partition key, and could one key get hot?',
      'If this data lives in two stores, how does the second one hear about changes?',
      'Who will run, back up and restore this store at 3 a.m.?',
    ],
    approach: [
      'List each feature\'s access patterns: lookup by id, list by owner, ad-hoc filters, full-text, aggregates.',
      'Start everything in one relational database unless a pattern clearly fails there.',
      'When something strains, try indexes, replicas, a bigger machine and partitioning before a new store.',
      'Move one kind of data at a time to a store shaped for its pattern, and sync it with an outbox or change stream.',
      'Keep copies (search, analytics, caches) rebuildable from the source of truth.',
    ],
    rulesOfThumb: [
      'Money and anything with cross-row invariants stays relational.',
      'If you always fetch it by one id and never search it, key-value is fine.',
      'Schemaless storage moves the schema into your code; version documents from day one.',
      'Every new store costs about as much in operations as in code. Add one only for a need you can measure.',
    ],
    misconceptions: [
      { myth: 'NoSQL is faster than SQL.', reality: 'Each is fast for the access pattern it was designed for. A key lookup is fast in Postgres too; an ad-hoc join is slow in a key-value store.' },
      { myth: 'SQL databases cannot scale.', reality: 'Replicas, partitioning and bigger machines take one relational database very far, and distributed SQL exists. Most apps never outgrow one well-run Postgres.' },
    ],
    models: ['read-write-ratio', 'invariants-first', 'data-outlives-code'],
  },
}
