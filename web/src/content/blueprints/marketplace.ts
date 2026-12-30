import type { Blueprint } from '../../types/blueprint.ts'
import type { EntityKind, SceneEntity } from '../../types/story.ts'

// Board positions, one per part, so parts keep their place (and glide) between stages.
// Sellers enter top-left, buyers top-centre; data sits bottom-right; money moves to the right.
const P = {
  buyers: [5, -16],
  sellers: [-7, -7],
  cdn: [-13, -2],
  photos: [-16, 5],
  lb: [1, -6],
  chat: [10, -7],
  pay: [15, -7],
  app: [-4, 0],
  app2: [4, 0],
  cache: [-10, 1],
  queue: [10, 0],
  workers: [14, 4],
  messages: [17, -3],
  risk: [-10, 6],
  db: [0, 11],
  search: [-5, 11],
  money: [10, 4],
  ledger: [12, 8],
  events: [4, 17],
  recon: [18, 7],
} satisfies Record<string, [number, number]>

const at = (id: keyof typeof P, kind: EntityKind, label: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind,
  x: P[id][0],
  y: P[id][1],
  label,
  ...extra,
})

export const blueprint: Blueprint = {
  id: 'marketplace',
  title: 'A two-sided marketplace',
  blurb: 'Buyers and sellers meet on your site and money passes through it. It grows from one small server to search-first, with messaging, fraud controls, a ledger of its own and a split by geography.',
  example: 'Think of a handmade-goods marketplace, a second-hand app or a site for booking local services.',
  traits: ['Two kinds of customer', 'Search is the product', 'Money and trust pass through you'],
  assumes:
    'All numbers are rough, order-of-magnitude guides. Users counts everyone active in a month, buyers and sellers together (sellers are maybe 5–10% of them). About a quarter are active on a given day, and an active user makes about 100 requests to your servers (searches, listing pages, messages); evenings run about 3× the daily average. Photos are not counted in Data after stage 2 because they live in object storage behind the CDN. The monthly bill is a public-cloud list-price ballpark for servers, databases, search clusters, storage and bandwidth; payment processing fees are a percentage of each order and are not included.',
  legend: ['req', 'res', { kind: 'write', label: 'write or copy' }, { kind: 'msg', label: 'job, event or message' }],
  gauges: [
    { key: 'users', label: 'Monthly users' },
    { key: 'peak', label: 'Peak traffic' },
    { key: 'data', label: 'Data' },
    { key: 'servers', label: 'App servers' },
    { key: 'bill', label: 'Monthly bill' },
  ],
  parts: {
    buyers: {
      name: 'Buyers',
      what: 'People searching, browsing listings, messaging sellers and paying. They are most of the traffic, and almost all of it is reads.',
      see: { story: 'request-journey', step: 0 },
    },
    sellers: {
      name: 'Sellers',
      what: 'People creating listings, uploading photos, answering buyers and getting paid out. Fewer requests, but they write, and each may edit only their own listings.',
      see: { story: 'authorization', step: 1 },
    },
    app: {
      name: 'App server',
      what: 'The Go service for both sides: listings, search pages, orders, messages. It checks on every write that the seller owns what they change.',
      go: 'A `net/http` service with handlers grouped by area (`listings`, `orders`, `messages`), auth middleware and `database/sql` with pgx.',
      see: { story: 'go-request-lifecycle', step: 3 },
    },
    app2: {
      name: 'More app servers',
      what: 'Identical copies behind the balancer. Nothing lives in their memory that another copy would need.',
      go: 'The same image started N times; sessions in signed cookies; graceful shutdown on `SIGTERM` so deploys drop nothing.',
      see: { story: 'stateless-services', step: 5 },
    },
    db: {
      name: 'Main database',
      what: 'Postgres with users, listings, orders and reviews. It stays the source of truth even after search and caches take most reads.',
      go: '`database/sql` with pgx, transactions for orders, and an outbox table written in the same transaction as listing changes.',
      see: { story: 'transactions-isolation', step: 0 },
    },
    pay: {
      name: 'Payments platform',
      what: 'A payment provider with marketplace features: it onboards and verifies sellers, takes the buyer\'s card, splits the money and pays sellers out. You never hold card numbers or, at first, the money itself.',
      go: 'The provider\'s Go SDK or `net/http` calls with an idempotency key on every request; webhooks verified by signature and handled idempotently.',
      see: { story: 'encryption-secrets', step: 10 },
    },
    photos: {
      name: 'Photo storage',
      what: 'Listing photos in object storage. Sellers upload straight to it, so large files never pass through a Go process.',
      go: 'A handler returns a short-lived presigned upload URL from the cloud SDK; a worker resizes the original into thumbnails.',
      see: { story: 'files-media', step: 3 },
    },
    cdn: {
      name: 'CDN',
      what: 'Serves listing photos, thumbnails and static assets from edges near buyers. Photos are most of the bytes on every search page.',
      go: 'Image URLs carry a content hash so they can be cached for a long time; handlers never serve image bytes.',
      see: { story: 'content-delivery', step: 2 },
    },
    lb: {
      name: 'Load balancer',
      what: 'Spreads requests over the app servers and holds the first defence against abuse: limits per IP and per account on sign-up, login, messaging and listing creation.',
      go: 'A managed balancer plus rate-limit middleware in Go keyed by account id, with counters in Redis so every server agrees.',
      see: { story: 'rate-limiting', step: 5 },
    },
    search: {
      name: 'Search index',
      what: 'The product, really: full-text, filters, location, sorting by relevance. Kept in sync from the database through an outbox, seconds behind at most.',
      go: 'An OpenSearch or Elasticsearch client behind a `Search(ctx, Query)` interface; an indexer goroutine pool upserts changed listings.',
      see: { story: 'search-at-scale', step: 5 },
    },
    queue: {
      name: 'Job queue',
      what: 'Work that follows a change: re-index a listing, make thumbnails, send notifications, score a new account for fraud.',
      go: 'An outbox or `jobs` table read with `FOR UPDATE SKIP LOCKED` first; a broker such as SQS or NATS when the volume grows.',
      see: { story: 'message-queues', step: 1 },
    },
    workers: {
      name: 'Workers',
      what: 'Processes that run the jobs with retries and backoff. A job that keeps failing goes to a dead-letter list for a human to look at, instead of blocking the rest.',
      go: 'A `cmd/worker` binary with a bounded pool of goroutines and a `context.WithTimeout` per job.',
      see: { story: 'message-queues', step: 6 },
    },
    cache: {
      name: 'Cache',
      what: 'Holds hot listings, seller profiles and popular search results. A viral listing can get thousands of views a minute; they should all be served from memory.',
      go: 'Redis via go-redis, cache-aside with a TTL, and `singleflight` so an expiring hot key is rebuilt once.',
      see: { story: 'caching', step: 7 },
    },
    chat: {
      name: 'Chat gateway',
      what: 'Keeps a live connection to each online user so a message between buyer and seller arrives at once. It stores before it delivers.',
      go: 'A Go service holding WebSocket connections, one goroutine pair per connection, publishing through a shared pub/sub so any gateway can reach any user.',
      see: { story: 'realtime-updates', step: 5 },
    },
    messages: {
      name: 'Message store',
      what: 'Every conversation, written once and read by conversation id in time order. It also feeds abuse checks: scams often start with "let\'s talk off the site".',
      go: 'A table keyed by `(conversation_id, sent_at)` in Postgres or a wide-column store; ids from UUIDv7 so they sort by time.',
      see: { story: 'design-chat', step: 6 },
    },
    risk: {
      name: 'Risk checks',
      what: 'Scores sign-ups, listings, messages and orders for fraud using rules first (velocity, new account, mismatched country) and models later. Checkout asks it with a strict time budget.',
      go: 'A Go service with a `Score(ctx, Event)` API called under `context.WithTimeout`; slower checks run asynchronously from the queue.',
      see: { story: 'go-context-deadlines', step: 3 },
    },
    money: {
      name: 'Payments service',
      what: 'The only service that talks to the payment provider and writes the ledger. Orders ask it to charge, refund, hold or pay out; it makes every request idempotent.',
      go: 'Its own Go service, own database and own deploy; every API call takes an idempotency key and returns the first result on a retry.',
      see: { story: 'sagas', step: 3 },
    },
    ledger: {
      name: 'Ledger',
      what: 'A double-entry record of every money movement: buyer paid, fee earned, seller owed, seller paid out. Entries are only ever added; a mistake is fixed by a new, reversing entry.',
      go: 'Postgres tables `postings` and `entries` with integer minor units, a unique idempotency key per posting and a check that each posting sums to zero.',
      see: { story: 'transactions-isolation', step: 3 },
    },
    events: {
      name: 'Event stream',
      what: 'Facts such as "order paid", "payout sent" and "listing sold" published from the ledger and orders through an outbox. The app, search, email and analytics react to them.',
      go: 'Kafka or NATS JetStream; Go consumers keep their own offsets and are idempotent by event id.',
      see: { story: 'pubsub-events', step: 8 },
    },
    recon: {
      name: 'Reconciliation',
      what: 'A nightly job that matches the ledger line by line against the provider\'s settlement reports. Any difference is a bug or a lost webhook, found within a day instead of at audit time.',
      go: 'A `cmd/reconcile` batch job that streams both sides sorted by provider reference and reports every mismatch.',
      see: { story: 'batch-stream', step: 1 },
    },
    edge: {
      name: 'Geo routing',
      what: 'Sends each user to the region that holds their market. Most searches are local (you buy a sofa near you), which is what makes the split natural.',
      go: 'Geo DNS or the CDN\'s edge routing on the market in the URL, such as `/de/` or `fr.example.com`.',
      see: { story: 'redundancy-failover', step: 9 },
    },
    euapp: {
      name: 'EU app servers',
      what: 'The same Go binary serving European markets from a European region, close to its users and its data.',
      go: 'Region and market list come from configuration; the code is identical everywhere.',
    },
    eusearch: {
      name: 'EU search index',
      what: 'An index holding only European listings. Smaller indexes answer faster, and a local query never crosses an ocean.',
      go: 'The same indexer, fed only the events for its markets.',
      see: { story: 'sharding', step: 4 },
    },
    eudb: {
      name: 'EU listings data',
      what: 'Listings, users and messages for European markets, kept in the region for latency and for data-protection rules.',
      go: 'Ordinary pools from the region\'s config; a user\'s home region is recorded at sign-up.',
      see: { story: 'multi-region', step: 4 },
    },
  },
  stages: [
    {
      title: 'Two crowds, one small server',
      scale: 'up to ~2k monthly users',
      body: [
        'One server runs the Go app and Postgres. Buyers search and pay; sellers list items and get paid. The hard part is not traffic but **trust and money**, so give both to a **payments platform** built for marketplaces: it verifies sellers, takes cards, splits each payment and pays out.',
        'Holding buyers\' money yourself, even for a day, can make you a regulated money transmitter. Letting the platform hold it is a legal decision as much as a technical one.',
        'Not yet: a search engine, live chat, clever ranking. SQL filters over a few thousand listings are fine, and email notifications can stand in for chat.',
      ],
      changes: ['+ One server: Go app and Postgres', '+ Marketplace payments platform', '+ Seller onboarding through the platform', '+ Ownership checks on every seller write'],
      watch: ['Seller photo uploads fill the disk and tie up the server', 'Search pages slow down as listings grow', 'A restart takes both sides offline'],
      values: { users: ['2k', 'none'], peak: ['~2 req/s', 'none'], data: ['3 GB', 'none'], servers: ['1', 'none'], bill: ['~$60', 'none'] },
      scene: {
        entities: {
          buyers: at('buyers', 'users', 'Buyers', { count: 3 }),
          sellers: at('sellers', 'users', 'Sellers', { count: 2 }),
          box: { kind: 'zone', x: -1.5, y: 3.5, w: 11, h: 17, label: 'one server' },
          app: at('app', 'server', 'App server', { sub: 'Go: both sides', go: 'http.Server', load: 0.2 }),
          db: at('db', 'db', 'Postgres', { sub: 'listings, orders', load: 0.15 }),
          pay: at('pay', 'service', 'Payments platform', { sub: 'split pay, payouts', tags: [{ text: 'holds the money', icon: 'lock', tone: 'green' }] }),
        },
        links: {
          ba: { from: 'buyers', to: 'app' },
          sa: { from: 'sellers', to: 'app' },
          ad: { from: 'app', to: 'db' },
          ap: { from: 'app', to: 'pay', label: 'charge, split' },
          sp: { from: 'sellers', to: 'pay', style: 'dashed', label: 'onboarding' },
        },
        flows: [
          { route: ['ba', 'ad'], rate: 2, back: true },
          { route: ['sa', 'ad'], rate: 0.6, kind: 'write' },
          { route: ['ap'], rate: 0.4, back: true },
          { route: ['sp'], rate: 0.2, back: true },
        ],
      },
    },
    {
      title: 'Uploads go around the server',
      scale: 'up to ~20k monthly users',
      trigger: 'Sellers uploading ten 5 MB photos each tied up the server for seconds per listing, and the disk kept filling.',
      body: [
        'Sellers now upload photos **straight to object storage** with a short-lived presigned URL the app hands out; the app only records the key. Buyers get photos and assets from a **CDN**.',
        'Move Postgres to a managed service with automatic backups and point-in-time restore. The app server holds nothing it would miss, so it can be replaced or doubled freely.',
      ],
      changes: ['+ Object storage for listing photos', '+ Presigned direct uploads', '+ CDN for photos and assets', '~ Postgres becomes managed'],
      watch: ['Search is slow and misses obvious matches (typos, plurals, nearby places)', 'One server is still a single point of failure', 'Thumbnails and emails slow down requests'],
      values: { users: ['20k', 'none'], peak: ['~20 req/s', 'none'], data: ['20 GB + 300 GB photos', 'none'], servers: ['1', 'good'], bill: ['~$400', 'none'] },
      scene: {
        entities: {
          buyers: at('buyers', 'users', 'Buyers', { count: 5 }),
          sellers: at('sellers', 'users', 'Sellers', { count: 3 }),
          cdn: at('cdn', 'cdn', 'CDN', { sub: 'photos, assets', state: 'new' }),
          photos: at('photos', 'storage', 'Photo storage', { sub: 'object storage', state: 'new' }),
          app: at('app', 'server', 'App server', { sub: 'signs upload URLs', go: 'http.Server', load: 0.35 }),
          db: at('db', 'db', 'Postgres', { sub: 'managed', load: 0.25 }),
          pay: at('pay', 'service', 'Payments platform'),
        },
        links: {
          bc: { from: 'buyers', to: 'cdn' },
          cp: { from: 'cdn', to: 'photos' },
          su: { from: 'sellers', to: 'photos', via: [[-18, -7], [-18, 5]], label: 'direct upload' },
          ba: { from: 'buyers', to: 'app' },
          sa: { from: 'sellers', to: 'app' },
          ad: { from: 'app', to: 'db' },
          ap: { from: 'app', to: 'pay' },
        },
        flows: [
          { route: ['bc'], rate: 3, back: true },
          { route: ['cp'], rate: 0.6, back: true },
          { route: ['su'], rate: 0.6, kind: 'write' },
          { route: ['ba', 'ad'], rate: 2.5, back: true },
          { route: ['sa', 'ad'], rate: 0.6, kind: 'write' },
          { route: ['ap'], rate: 0.4, back: true },
        ],
      },
    },
    {
      title: 'Search is the product',
      scale: 'up to ~100k monthly users',
      trigger: 'Buyers left after searches that missed "sofa" when a listing said "sofas", and `ILIKE` queries over every listing pinned the database every evening.',
      body: [
        'In a marketplace, buyers who cannot find a listing leave, and sellers who are never found leave next. Add a **search index** for text, filters, location and relevance. The database writes each listing change to an **outbox** in the same transaction, and **workers** feed the index from it.',
        'Put a **load balancer** in front of two app servers and turn on the database standby. Workers also take thumbnails and notifications out of the request.',
        'Not yet: personalised ranking. Simple relevance plus freshness and seller quality is easy to explain and to debug when a seller asks why they rank low.',
      ],
      changes: ['+ Search index', '+ Outbox feeding the index', '+ Job queue and workers', '+ Load balancer and second app server', '+ Standby database in another zone'],
      watch: ['A few viral listings take a large share of all reads', 'Buyers and sellers ask to message each other', 'Fake accounts and scam listings appear faster than you remove them'],
      values: { users: ['100k', 'none'], peak: ['~100 req/s', 'none'], data: ['80 GB', 'none'], servers: ['2–3', 'none'], bill: ['~$2k', 'none'] },
      scene: {
        entities: {
          buyers: at('buyers', 'users', 'Buyers', { count: 7 }),
          sellers: at('sellers', 'users', 'Sellers', { count: 4 }),
          cdn: at('cdn', 'cdn', 'CDN'),
          photos: at('photos', 'storage', 'Photo storage'),
          lb: at('lb', 'lb', 'Load balancer', { state: 'new' }),
          app: at('app', 'server', 'App server A', { go: 'http.Server', load: 0.4 }),
          app2: at('app2', 'server', 'App server B', { go: 'http.Server', load: 0.4, state: 'new' }),
          db: at('db', 'db', 'Postgres', { load: 0.4, tags: [{ text: '+ standby', icon: 'shield', tone: 'gray' }] }),
          search: at('search', 'search', 'Search index', { sub: 'text, filters, geo', state: 'new' }),
          queue: at('queue', 'queue', 'Outbox / jobs', { count: 4, capacity: 8, state: 'new' }),
          workers: at('workers', 'worker', 'Workers', { sub: 'index, thumbs, email', go: 'cmd/worker', state: 'new', load: 0.4 }),
          pay: at('pay', 'service', 'Payments platform'),
        },
        links: {
          bc: { from: 'buyers', to: 'cdn' },
          cp: { from: 'cdn', to: 'photos' },
          bl: { from: 'buyers', to: 'lb' },
          sl: { from: 'sellers', to: 'lb' },
          la: { from: 'lb', to: 'app' },
          lb2: { from: 'lb', to: 'app2' },
          as: { from: 'app', to: 'search', label: 'search' },
          ad: { from: 'app', to: 'db' },
          bd: { from: 'app2', to: 'db' },
          dq: { from: 'db', to: 'queue', label: 'outbox' },
          qw: { from: 'queue', to: 'workers' },
          ws: { from: 'workers', to: 'search', via: [[15, 12], [-6, 12]], style: 'dashed', label: 'index' },
          bp: { from: 'app2', to: 'pay', via: [[4, -7]] },
        },
        flows: [
          { route: ['bc'], rate: 3, back: true },
          { route: ['bl', ['la', 'lb2']], pick: 'rr', rate: 3.5, back: true },
          { route: ['sl', 'lb2'], rate: 0.8, kind: 'write' },
          { route: ['as'], rate: 2.5, back: true },
          { route: ['ad'], rate: 0.8, back: true },
          { route: ['bd'], rate: 0.8, kind: 'write' },
          { route: ['dq', 'qw', 'ws'], rate: 0.8, kind: 'msg' },
          { route: ['bp'], rate: 0.4, back: true },
        ],
      },
      go: {
        code: `// runBatch moves up to 100 listing changes from the outbox into the search index.
func (ix *Indexer) runBatch(ctx context.Context) (int, error) {
	tx, err := ix.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	// claimOutbox runs SELECT ... FOR UPDATE SKIP LOCKED, so several indexers
	// can share the outbox without taking the same rows.
	ids, listingIDs, err := claimOutbox(ctx, tx, 100)
	if err != nil || len(ids) == 0 {
		return 0, err
	}
	docs, err := ix.loadListings(ctx, tx, listingIDs) // current state, not the old event
	if err != nil {
		return 0, err
	}
	if err := ix.search.Upsert(ctx, docs); err != nil {
		return 0, err // rows stay in the outbox and the next batch retries them
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM outbox WHERE id = ANY($1)", ids); err != nil {
		return 0, err
	}
	return len(ids), tx.Commit()
}`,
        caption: 'An outbox relay for search. Re-reading the listing makes the upsert idempotent and order-safe: whatever happened in between, the index ends up matching the database.',
        lesson: 'l5-outbox',
      },
    },
    {
      title: 'Hot listings, messages and bad actors',
      scale: 'up to ~500k monthly users',
      trigger: 'A listing went viral and its page hammered the database; buyers swapped phone numbers to talk to sellers; and a wave of fake accounts posted scam listings overnight.',
      body: [
        'A **cache** in front of hot listings and popular searches absorbs viral spikes. A **chat gateway** with a **message store** lets buyers and sellers talk on the site, where you can see scams, instead of off it, where you cannot.',
        'Abuse is now a scaling problem. **Limits** at the front door slow sign-up and message floods. **Risk checks** score accounts, listings and orders with rules first; checkout asks with a strict time budget and a deliberate answer for when the risk service is slow.',
        'Not yet: building your own fraud models. Rules, velocity limits and the payment platform\'s own fraud tools catch most early abuse.',
      ],
      changes: ['+ Cache for hot listings and searches', '+ Chat gateway (WebSockets)', '+ Message store', '+ Risk checks on sign-up, listing, order', '~ Limits per IP and per account'],
      watch: ['Payout disputes: support cannot say where a seller\'s money is', 'Refunds, fees and partial payouts tangled through the orders code', 'Payment provider reports disagree with your own numbers'],
      values: { users: ['500k', 'none'], peak: ['~500 req/s', 'warn'], data: ['300 GB + messages', 'none'], servers: ['5', 'none'], bill: ['~$8k', 'none'] },
      scene: {
        entities: {
          buyers: at('buyers', 'users', 'Buyers', { count: 9 }),
          sellers: at('sellers', 'users', 'Sellers', { count: 5 }),
          cdn: at('cdn', 'cdn', 'CDN'),
          lb: at('lb', 'lb', 'Load balancer', { tags: [{ text: 'limits: IP + account', icon: 'shield', tone: 'blue' }] }),
          chat: at('chat', 'service', 'Chat gateway', { sub: 'WebSockets', state: 'new' }),
          messages: at('messages', 'kv', 'Message store', { sub: 'by conversation', state: 'new' }),
          app: at('app', 'server', 'App servers', { go: 'http.Server', load: 0.45 }),
          app2: at('app2', 'server', 'App servers', { go: 'http.Server', load: 0.45 }),
          cache: at('cache', 'cache', 'Cache', { sub: 'hot listings', state: 'new', tags: [{ text: 'viral item', icon: 'trend', tone: 'amber' }] }),
          risk: at('risk', 'service', 'Risk checks', { sub: 'rules first', state: 'new' }),
          db: at('db', 'db', 'Postgres', { load: 0.4 }),
          search: at('search', 'search', 'Search index'),
          queue: at('queue', 'queue', 'Outbox / jobs', { count: 3, capacity: 8 }),
          workers: at('workers', 'worker', 'Workers', { go: 'cmd/worker', load: 0.4 }),
        },
        links: {
          bc: { from: 'buyers', to: 'cdn' },
          bl: { from: 'buyers', to: 'lb' },
          sl: { from: 'sellers', to: 'lb' },
          lc: { from: 'lb', to: 'chat', label: 'live' },
          cm: { from: 'chat', to: 'messages' },
          la: { from: 'lb', to: 'app' },
          lb2: { from: 'lb', to: 'app2' },
          ac: { from: 'app', to: 'cache' },
          as: { from: 'app', to: 'search' },
          ar: { from: 'app', to: 'risk', label: 'score' },
          bd: { from: 'app2', to: 'db' },
          dq: { from: 'db', to: 'queue' },
          qw: { from: 'queue', to: 'workers' },
        },
        flows: [
          { route: ['bc'], rate: 3, back: true },
          { route: ['bl', ['la', 'lb2']], pick: 'rr', rate: 4, back: true },
          { route: ['sl', 'lc', 'cm'], rate: 1, kind: 'msg' },
          { route: ['ac'], rate: 3, back: true },
          { route: ['as'], rate: 1.5, back: true },
          { route: ['ar'], rate: 0.8, back: true },
          { route: ['bd'], rate: 1, kind: 'write' },
          { route: ['dq', 'qw'], rate: 0.8, kind: 'msg' },
        ],
      },
      go: {
        code: `// riskDecision never lets a slow risk service stall checkout for long.
func (c *Checkout) riskDecision(ctx context.Context, o Order) Decision {
	ctx, cancel := context.WithTimeout(ctx, 150*time.Millisecond)
	defer cancel()
	score, err := c.risk.Score(ctx, o)
	if err != nil {
		// Down or slow: choose a side on purpose, and log it for review.
		slog.Warn("risk unavailable", "order", o.ID, "err", err)
		if o.TotalMinor < 50_00 {
			return Allow // small orders go through and are checked later
		}
		return Hold // large ones wait for a retry or a human
	}
	switch {
	case score >= 0.9:
		return Block
	case score >= 0.6:
		return Hold
	default:
		return Allow
	}
}`,
        caption: 'A time budget plus an explicit fallback. Failing open for everything invites fraud; failing closed for everything turns a risk outage into a checkout outage. Splitting by order size is one common middle ground.',
        lesson: 'b7-rel-resilience-patterns',
      },
    },
    {
      title: 'Money gets its own system',
      scale: 'up to ~2M monthly users',
      trigger: 'Support could not answer "where is my payout?", refunds and fees were patched into order rows by hand, and month-end totals never matched the provider\'s reports.',
      body: [
        'Pull money out into a **payments service** with its own database: a double-entry **ledger** where every movement (paid, fee, owed to seller, paid out, refunded) is a balanced set of entries that is never edited. Only this service talks to the payments platform.',
        'Every request into it carries an **idempotency key**, so a retried "charge" or "pay out" returns the first result instead of moving money twice. It publishes facts to an **event stream** through an outbox, and a nightly **reconciliation** job matches the ledger against the provider\'s settlement reports.',
        'Not yet: two-phase commit between orders and payments. A saga (charge, then confirm the order, refund if the order cannot be confirmed) with idempotent steps is simpler and survives partial failures.',
      ],
      changes: ['+ Payments service, its own deploy and DB', '+ Double-entry ledger, append-only', '+ Idempotency keys on every money call', '+ Event stream via outbox', '+ Nightly reconciliation job'],
      watch: ['Users in other continents see slow searches', 'Data-protection rules ask where personal data is stored', 'One region\'s outage takes every market down'],
      values: { users: ['2M', 'none'], peak: ['~2k req/s', 'none'], data: ['1 TB', 'none'], servers: ['12', 'none'], bill: ['~$30k', 'none'] },
      scene: {
        entities: {
          buyers: at('buyers', 'users', 'Buyers', { count: 10 }),
          sellers: at('sellers', 'users', 'Sellers', { count: 6 }),
          lb: at('lb', 'lb', 'Load balancer', { tags: [{ text: 'limits: IP + account', icon: 'shield', tone: 'blue' }] }),
          app: at('app', 'server', 'App servers', { go: 'http.Server', load: 0.45 }),
          app2: at('app2', 'server', 'App servers', { sub: 'orders', go: 'http.Server', load: 0.45 }),
          cache: at('cache', 'cache', 'Cache'),
          risk: at('risk', 'service', 'Risk checks'),
          search: at('search', 'search', 'Search index'),
          db: at('db', 'db', 'Postgres', { sub: 'listings, orders', load: 0.4 }),
          money: at('money', 'service', 'Payments service', { sub: 'idempotent API', go: 'http.Server', state: 'new' }),
          ledger: at('ledger', 'db', 'Ledger', { sub: 'double-entry', state: 'new', tags: [{ text: 'append-only', icon: 'lock', tone: 'violet' }] }),
          events: at('events', 'stream', 'Event stream', { sub: 'paid, payout, sold', state: 'new' }),
          pay: at('pay', 'service', 'Payments platform'),
          recon: at('recon', 'job', 'Reconciliation', { sub: 'nightly', state: 'new' }),
        },
        links: {
          bl: { from: 'buyers', to: 'lb' },
          sl: { from: 'sellers', to: 'lb' },
          la: { from: 'lb', to: 'app' },
          lb2: { from: 'lb', to: 'app2' },
          ac: { from: 'app', to: 'cache' },
          as: { from: 'app', to: 'search' },
          ar: { from: 'app', to: 'risk' },
          bd: { from: 'app2', to: 'db' },
          bm: { from: 'app2', to: 'money', label: 'charge (key)' },
          mp: { from: 'money', to: 'pay' },
          ml: { from: 'money', to: 'ledger' },
          le: { from: 'ledger', to: 'events', label: 'outbox' },
          ea: { from: 'events', to: 'db', style: 'dashed', label: 'order paid' },
          rl: { from: 'recon', to: 'ledger', style: 'dashed' },
          rp: { from: 'recon', to: 'pay', style: 'dashed', label: 'reports' },
        },
        flows: [
          { route: ['bl', ['la', 'lb2']], pick: 'rr', rate: 4, back: true },
          { route: ['sl', 'lb2'], rate: 0.8, back: true },
          { route: ['ac'], rate: 2.5, back: true },
          { route: ['as'], rate: 1.5, back: true },
          { route: ['ar'], rate: 0.6, back: true },
          { route: ['bd'], rate: 0.8, kind: 'write' },
          { route: ['bm', 'mp'], rate: 0.6, back: true },
          { route: ['ml'], rate: 0.8, kind: 'write' },
          { route: ['le', 'ea'], rate: 0.6, kind: 'msg' },
          { route: ['rp'], rate: 0.2, back: true },
          { route: ['rl'], rate: 0.2, back: true },
        ],
      },
      go: {
        code: `func (l *Ledger) Post(ctx context.Context, key string, entries []Entry) error {
	if err := balanced(entries); err != nil {
		return fmt.Errorf("posting %q: %w", key, err)
	}
	tx, err := l.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var id int64
	err = tx.QueryRowContext(ctx, "INSERT INTO postings (idem_key) VALUES ($1) "+
		"ON CONFLICT (idem_key) DO NOTHING RETURNING id", key).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil // posted before: this is a retry, not a second payment
	} else if err != nil {
		return err
	}
	for _, e := range entries {
		if _, err := tx.ExecContext(ctx, "INSERT INTO entries (posting_id, account, amount_minor) "+
			"VALUES ($1, $2, $3)", id, e.Account, e.AmountMinor); err != nil {
			return err
		}
	}
	return tx.Commit()
}`,
        caption: 'Double entry with an idempotency key. Amounts are integer minor units in one currency per posting; balances are sums of entries, never a number someone overwrites. A unique key turns a retried request into a no-op.',
        lesson: 'b8-design-payments',
      },
    },
    {
      title: 'Split along the map',
      scale: '10M+ monthly users, several regions',
      trigger: 'European buyers waited 250 ms per search round trip to a US region, regulators asked where EU users\' data lived, and one regional outage closed every market at once.',
      body: [
        'Marketplaces split naturally by geography: most buyers want things near them. **Geo routing** sends each user to the region holding their market, and each region runs its own app servers, **search index** and listings data. Smaller regional indexes are also faster.',
        'Money is the exception. The **payments service** and **ledger** stay single-homed in one region (with a standby in another), because a ledger that accepts writes in two places can disagree about a balance. Regions call it over the network; a few extra milliseconds on checkout is a fair price for one truth about money.',
        'The cost: a buyer searching another market, or a seller selling abroad, now crosses regions. Make that the explicit, slower path rather than pretending one global index is free.',
      ],
      changes: ['+ Geo routing by market', '+ EU region: app, search, listings data', '~ Search split into regional indexes', '~ Payments and ledger stay single-homed', '− One global search index'],
      watch: ['Cross-market searches and sellers who sell abroad', 'The ledger\'s single home becomes the throughput limit', 'Regions drift in config and versions'],
      values: { users: ['10M+', 'none'], peak: ['~10k req/s', 'none'], data: ['5 TB', 'none'], servers: ['40 (two regions)', 'none'], bill: ['~$100k', 'warn'] },
      scene: {
        entities: {
          buyers: at('buyers', 'users', 'Buyers', { count: 12 }),
          sellers: at('sellers', 'users', 'Sellers', { count: 6 }),
          edge: { kind: 'gateway', x: 0, y: -7, label: 'Geo routing', sub: 'edge, by market', state: 'new' },
          us: { kind: 'region', x: -8, y: 5, w: 12, h: 14, label: 'Americas' },
          app: { kind: 'server', x: -8, y: 1, label: 'App servers', go: 'http.Server', load: 0.5 },
          search: { kind: 'search', x: -11, y: 9, label: 'Search index', sub: 'Americas listings' },
          db: { kind: 'db', x: -6, y: 12, label: 'Listings data', sub: 'Americas', load: 0.4 },
          eu: { kind: 'region', x: 8, y: 5, w: 10, h: 14, label: 'Europe' },
          euapp: { kind: 'server', x: 8, y: 1, label: 'EU app servers', go: 'http.Server', load: 0.45, state: 'new' },
          eusearch: { kind: 'search', x: 6, y: 9, label: 'EU search index', sub: 'EU listings', state: 'new' },
          eudb: { kind: 'db', x: 14, y: 6, label: 'EU listings data', sub: 'stays in the EU', load: 0.35, state: 'new' },
          money: { kind: 'service', x: 0, y: 16, label: 'Payments service', sub: 'single home', go: 'http.Server' },
          ledger: { kind: 'db', x: 9, y: 16, label: 'Ledger', sub: 'standby in 2nd region', tags: [{ text: 'one writer', icon: 'lock', tone: 'violet' }] },
        },
        links: {
          be: { from: 'buyers', to: 'edge' },
          se: { from: 'sellers', to: 'edge' },
          ea: { from: 'edge', to: 'app' },
          ee: { from: 'edge', to: 'euapp' },
          as: { from: 'app', to: 'search' },
          ad: { from: 'app', to: 'db' },
          es: { from: 'euapp', to: 'eusearch' },
          ed: { from: 'euapp', to: 'eudb' },
          am: { from: 'app', to: 'money', via: [[-1.5, 1], [-1.5, 16]], style: 'dashed', label: 'pay' },
          em: { from: 'euapp', to: 'money', via: [[2.5, 1], [2.5, 16]], style: 'dashed', label: 'pay' },
          ml: { from: 'money', to: 'ledger' },
        },
        flows: [
          { route: ['be', ['ea', 'ee']], pick: 'weights', weights: [3, 2], rate: 4, back: true },
          { route: ['se', ['ea', 'ee']], pick: 'rr', rate: 1, kind: 'write' },
          { route: ['as'], rate: 2, back: true },
          { route: ['ad'], rate: 1, back: true },
          { route: ['es'], rate: 1.5, back: true },
          { route: ['ed'], rate: 0.8, back: true },
          { route: ['em', 'ml'], rate: 0.5, kind: 'write' },
          { route: ['am', 'ml'], rate: 0.5, kind: 'write' },
        ],
      },
    },
  ],
  thinking: [
    'Serve both sides, but protect the scarce one. Early on, sellers (supply) are scarce: make listing easy and make sure listings are found. Search quality is a growth lever, not a nice-to-have.',
    'Treat money as its own system with its own rules: an append-only, double-entry ledger, idempotency keys on every call, one writer, and daily reconciliation against the provider. Move it out early, before the shortcuts in order rows set.',
    'Trust is load too. Fraud, spam and scams grow with the user count, so limits, risk checks and reporting tools are part of the architecture, with a deliberate answer for what happens when the risk check is slow.',
    'Split along how the product is used. Search and listings split by geography because buying is local; money stays single-homed because consistency matters more than milliseconds there.',
    'Let derived data lag and say so. Search indexes, caches and analytics are copies fed from the source of truth through an outbox; they may be seconds behind, and the UI and support tools should be honest about it.',
  ],
  lessons: ['b3-nosql-search', 'l5-outbox', 'b8-design-payments', 'b4-dist-sagas-idempotency', 'l5-websockets', 'b5-scale-rate-limiting'],
}
