import type { Blueprint } from '../../types/blueprint.ts'
import type { EntityKind, SceneEntity } from '../../types/story.ts'

// Board positions, one per part, so parts keep their place (and glide) between stages.
// Shoppers enter top-left; data sits bottom-right; the payment provider stays outside, far right.
const P = {
  users: [0, -12],
  room: [6, -10],
  cdn: [-9, -7],
  lb: [0, -6],
  pay: [16, -6],
  shop: [-4, 0],
  shop2: [4, 0],
  catalog: [-4, 0],
  checkout: [6, 1],
  cache: [-11, 1],
  queue: [10, -1],
  workers: [15, 3],
  db: [0, 7],
  photos: [-14, 6],
  search: [-9, 13],
  replica: [6, 12],
  cdb: [-5, 8],
  stock: [12, 4],
  events: [9, 15],
  shard2: [10, 9],
} satisfies Record<string, [number, number]>

const at = (id: keyof typeof P, kind: EntityKind, label: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind,
  x: P[id][0],
  y: P[id][1],
  label,
  ...extra,
})

export const blueprint: Blueprint = {
  id: 'shop',
  title: 'An online shop',
  blurb: 'A web shop that starts on one server with a payment provider and grows until a sale day can bring a year of traffic in an hour.',
  example: 'Think of an independent clothing brand, a bookshop or a store selling electronics online.',
  traits: ['Browsing dwarfs buying', 'Spiky: promos and sale days', 'Every order is money: no losing, no doubling'],
  assumes:
    'All numbers are rough, order-of-magnitude guides. A visit is about 8 page views and each page view makes about 5 requests to your servers (page, cart, stock, recommendations) until pages are cached at the edge. About 2–3% of visits end in an order. A normal busy hour is about 3× the daily average; a sale day packs a large share of its traffic into the first hour, with the first minutes several times busier still. The monthly bill is a public-cloud list-price ballpark for servers, databases, storage and bandwidth; card fees (a percentage of every order) are paid to the payment provider and are not included.',
  legend: ['req', 'res', { kind: 'write', label: 'write or copy' }, { kind: 'msg', label: 'job, event or webhook' }],
  gauges: [
    { key: 'users', label: 'Shoppers a day' },
    { key: 'peak', label: 'Peak traffic' },
    { key: 'data', label: 'Data' },
    { key: 'servers', label: 'App servers' },
    { key: 'bill', label: 'Monthly bill' },
  ],
  parts: {
    users: {
      name: 'Shoppers',
      what: 'People browsing and buying. Most only look: for every order there are dozens of visits and hundreds of page views.',
      see: { story: 'request-journey', step: 0 },
    },
    shop: {
      name: 'Shop server',
      what: 'One Go binary that renders product pages, runs the cart and creates orders. It never sees a card number.',
      go: 'A `net/http` server with `html/template` pages and JSON handlers for the cart; `database/sql` with pgx for products and orders.',
      see: { story: 'go-request-lifecycle', step: 3 },
    },
    shop2: {
      name: 'Second shop server',
      what: 'An identical copy behind the balancer. Carts live in the database or a shared store, so a shopper can land on either server.',
      go: 'The same image; the cart id sits in a signed cookie and the cart itself in Postgres or Redis.',
      see: { story: 'stateless-services', step: 4 },
    },
    db: {
      name: 'Orders database',
      what: 'Postgres holding products, carts, orders and stock. Orders are the records you can never lose, so they always go to the primary inside a transaction.',
      go: '`database/sql` transactions (`BeginTx`) around every order; amounts stored as integer cents, never floats.',
      see: { story: 'transactions-isolation', step: 0 },
    },
    pay: {
      name: 'Payment provider',
      what: 'Takes the card on its own hosted page or widget and tells you the result by webhook. Card data never touches your servers, which keeps most of PCI DSS off your plate.',
      go: 'The provider\'s Go SDK or plain `net/http` calls with an idempotency key; a webhook handler that verifies the signature and tolerates duplicates.',
      see: { story: 'encryption-secrets', step: 10 },
    },
    photos: {
      name: 'Photo storage',
      what: 'Product photos in several sizes. First on the server\'s disk, then in an object storage bucket where they cannot fill a disk or vanish with a server.',
      go: 'An upload handler in the admin streams to the bucket with the cloud SDK; a worker makes the thumbnails.',
      see: { story: 'files-media', step: 1 },
    },
    cdn: {
      name: 'CDN',
      what: 'Serves photos, CSS and JavaScript from edges near shoppers. Later it also serves whole product and category pages for a short time, which is what makes sale days survivable.',
      go: 'Handlers set `Cache-Control: public, s-maxage=60` on public pages and `private, no-store` on cart and account pages; a purge call runs when a price changes.',
      see: { story: 'content-delivery', step: 7 },
    },
    lb: {
      name: 'Load balancer',
      what: 'One public address that spreads requests across the shop servers and routes around a sick one. Later it splits traffic by path: browsing to the catalog, buying to checkout.',
      go: 'A managed balancer with path rules; each Go service exposes `/readyz` and drains on `SIGTERM`.',
      see: { story: 'load-balancing', step: 5 },
    },
    cache: {
      name: 'Cache',
      what: 'Keeps product data, category listings and sessions in memory, so busy pages rarely reach the database.',
      go: 'Redis with go-redis; cache-aside reads with a TTL, and `singleflight` so a hot expired key is rebuilt once, not a thousand times.',
      see: { story: 'caching', step: 1 },
    },
    queue: {
      name: 'Order jobs',
      what: 'Work that follows an order but must not slow it down: the confirmation email, the invoice PDF, telling the warehouse to ship.',
      go: 'A `jobs` table written in the same transaction as the order, read by workers with `FOR UPDATE SKIP LOCKED`.',
      see: { story: 'message-queues', step: 1 },
    },
    workers: {
      name: 'Workers',
      what: 'Run the jobs and later consume order events: emails, invoices, fulfilment, search updates. A job may run twice after a crash, so each one is safe to repeat.',
      go: 'A `cmd/worker` binary with a bounded goroutine pool; each job checks "already done?" before acting.',
      see: { story: 'message-queues', step: 5 },
    },
    search: {
      name: 'Search index',
      what: 'Full-text search, typo tolerance and filters (size, colour, price) over the catalog. SQL `LIKE` cannot do this well at any size.',
      go: 'An OpenSearch or Elasticsearch client behind a `Search(ctx, Query)` interface, updated by workers when products change.',
      see: { story: 'search-at-scale', step: 1 },
    },
    replica: {
      name: 'Read replica',
      what: 'A read-only copy for product and category reads that miss the cache. A second of lag is fine for a product page and never used for an order.',
      go: 'A separate read-only `*sql.DB`; the catalog code uses it, checkout never does.',
      see: { story: 'replication', step: 3 },
    },
    catalog: {
      name: 'Catalog service',
      what: 'Everything about browsing: products, categories, search, prices to display. Read-heavy, cache-friendly, and allowed to be a little stale.',
      go: 'Its own Go service and deploy, scaled wide; it owns the catalog store and publishes price changes.',
      see: { story: 'monolith-microservices', step: 3 },
    },
    checkout: {
      name: 'Checkout service',
      what: 'Cart to paid order: reserve stock, create the order, take payment. Few requests but each one is worth money, so it gets its own servers, its own database and the strictest rules.',
      go: 'A separate Go service with strict timeouts, idempotency keys on every write and its own connection pool, so a browsing flood cannot use its capacity.',
      see: { story: 'timeouts-retries', step: 10 },
    },
    cdb: {
      name: 'Catalog store',
      what: 'Product data shaped for reading: one document per product with its variants, images and attributes, ready to render.',
      go: 'Often still Postgres (a `jsonb` column per product), owned by the catalog service alone.',
      see: { story: 'sql-vs-nosql', step: 3 },
    },
    stock: {
      name: 'Stock counters',
      what: 'How many of each item can still be sold. Taking one is a single atomic check-and-decrement, so two buyers can never get the last unit; unpaid reservations expire.',
      go: 'A conditional `UPDATE ... WHERE available >= $2`, or a Redis counter for the hottest items with the database as the record.',
      see: { story: 'transactions-isolation', step: 3 },
    },
    events: {
      name: 'Order events',
      what: 'A stream of facts such as "order placed" and "order paid". Fulfilment, email, analytics and search each read it at their own pace.',
      go: 'An outbox table relayed to Kafka, SQS or NATS; every consumer is idempotent and keyed by order id.',
      see: { story: 'pubsub-events', step: 7 },
    },
    room: {
      name: 'Waiting room',
      what: 'On a sale day it lets shoppers into checkout at the rate checkout was load-tested for and gives everyone else a fair place in line, instead of letting everyone in to fail together.',
      go: 'An edge rule or a small Go service issuing signed, time-limited admission tokens that checkout verifies.',
      see: { story: 'design-ticket-booking', step: 7 },
    },
    shard2: {
      name: 'Order shards',
      what: 'Orders split across databases by order or customer id, so the sale-day write rate is shared. Each shard is small enough to back up and fail over quickly.',
      go: 'One pool per shard and a `shardFor(customerID)` function; order ids carry their shard so lookups go straight there.',
      see: { story: 'sharding', step: 3 },
    },
  },
  stages: [
    {
      title: 'One server, someone else takes the cards',
      scale: 'up to ~500 shoppers a day',
      body: [
        'One server runs the Go shop and Postgres; product photos sit on its disk. The **payment provider** shows the card form on its own page and calls your **webhook** when a payment succeeds.',
        'Handing cards to a provider is the most important decision of this stage. You never store card numbers, so a breach of your server cannot leak them, and most PCI DSS duties stay with the provider.',
        'Not yet: microservices or a search engine. A few hundred products fit in one page of SQL results.',
      ],
      changes: ['+ One server: Go shop and Postgres', '+ Payment provider with hosted checkout', '+ Webhook handler for payment results', '+ Nightly database backup off the server'],
      watch: ['Photos fill the disk', 'Pages load slowly for shoppers far away', 'A deploy or restart takes the shop offline'],
      values: { users: ['500', 'none'], peak: ['~2 req/s', 'none'], data: ['2 GB', 'none'], servers: ['1', 'none'], bill: ['~$40', 'good'] },
      scene: {
        entities: {
          users: at('users', 'users', 'Shoppers', { count: 3 }),
          box: { kind: 'zone', x: -3.5, y: 3.5, w: 12, h: 13, label: 'one server' },
          shop: at('shop', 'server', 'Shop server', { sub: 'Go: pages + cart', go: 'http.Server', load: 0.2 }),
          db: at('db', 'db', 'Postgres', { sub: 'orders, products', load: 0.15 }),
          photos: { ...at('photos', 'storage', 'Photos on disk'), x: -8, y: 6 },
          pay: at('pay', 'service', 'Payment provider', { sub: 'hosted card page', tags: [{ text: 'no cards here', icon: 'lock', tone: 'green' }] }),
        },
        links: {
          us: { from: 'users', to: 'shop' },
          sd: { from: 'shop', to: 'db' },
          sp: { from: 'shop', to: 'photos' },
          up: { from: 'users', to: 'pay', style: 'dashed', label: 'pay' },
          ps: { from: 'pay', to: 'shop', label: 'webhook' },
        },
        flows: [
          { route: ['us', 'sd'], rate: 2, back: true },
          { route: ['sp'], rate: 1, back: true },
          { route: ['up'], rate: 0.4, back: true },
          { route: ['ps', 'sd'], rate: 0.4, kind: 'msg' },
        ],
      },
      go: {
        code: `func (h *Handler) PaymentWebhook(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	var ev paymentEvent // ID, OrderID, Status
	if err != nil || !h.validSignature(r.Header, body) || json.Unmarshal(body, &ev) != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	// Providers retry until they get a 2xx, so the same event can arrive twice.
	err = h.inTx(r.Context(), func(tx *sql.Tx) error {
		res, err := tx.ExecContext(r.Context(),
			"INSERT INTO payment_events (id) VALUES ($1) ON CONFLICT DO NOTHING", ev.ID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return nil // seen before: nothing to do
		}
		return markPaid(r.Context(), tx, ev.OrderID, ev.Status)
	})
	if err != nil {
		http.Error(w, "retry later", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}`,
        caption: 'An idempotent webhook: verify the signature, record the event id and update the order in one transaction. A duplicate delivery inserts nothing and changes nothing; a failure returns 500 so the provider tries again.',
        lesson: 'b2-api-pagination-idempotency',
      },
    },
    {
      title: 'Photos and pages go to the edge',
      scale: 'up to ~5k shoppers a day',
      trigger: 'The disk filled with product photos, and shoppers abroad waited seconds for 2 MB images to cross an ocean.',
      body: [
        'Move photos to **object storage** and put a **CDN** in front of them and of the CSS and JavaScript. Most bytes on a product page are images, and now none of them come from your server.',
        'Move Postgres to a **managed database** with automatic backups. The shop server keeps no data of its own any more, which the next stage depends on.',
      ],
      changes: ['~ Photos move to object storage', '+ CDN for photos and assets', '~ Postgres becomes a managed database', '~ Asset names carry a content hash'],
      watch: ['A newsletter or promo makes the one server run hot', 'Order confirmation emails slow down checkout', 'One server crash means no shop at all'],
      values: { users: ['5k', 'none'], peak: ['~10 req/s', 'none'], data: ['5 GB + 100 GB photos', 'none'], servers: ['1', 'none'], bill: ['~$200', 'none'] },
      scene: {
        entities: {
          users: at('users', 'users', 'Shoppers', { count: 5 }),
          cdn: at('cdn', 'cdn', 'CDN', { sub: 'photos, CSS, JS', state: 'new' }),
          photos: at('photos', 'storage', 'Photo storage', { sub: 'object storage', state: 'new' }),
          shop: at('shop', 'server', 'Shop server', { sub: 'no local files', go: 'http.Server', load: 0.35 }),
          db: at('db', 'db', 'Postgres', { sub: 'managed', load: 0.25 }),
          pay: at('pay', 'service', 'Payment provider', { sub: 'hosted card page' }),
        },
        links: {
          uc: { from: 'users', to: 'cdn' },
          cp: { from: 'cdn', to: 'photos' },
          us: { from: 'users', to: 'shop' },
          sd: { from: 'shop', to: 'db' },
          up: { from: 'users', to: 'pay', style: 'dashed', label: 'pay' },
          ps: { from: 'pay', to: 'shop', label: 'webhook' },
        },
        flows: [
          { route: ['uc'], rate: 3, back: true },
          { route: ['cp'], rate: 0.5, back: true },
          { route: ['us', 'sd'], rate: 2.5, back: true },
          { route: ['up'], rate: 0.5, back: true },
          { route: ['ps', 'sd'], rate: 0.5, kind: 'msg' },
        ],
      },
    },
    {
      title: 'Stay open on a busy day',
      scale: 'up to ~50k shoppers a day',
      trigger: 'A promo email went out at 9 am, the single server pinned at 100% CPU, and checkout timed out for twenty minutes while emails were being sent inside the order request.',
      body: [
        'Run two shop servers behind a **load balancer**, with carts in the database instead of server memory. Turn on the database\'s standby in a second zone.',
        'Take slow work out of checkout: the order and an **order job** row commit together, and **workers** send the email, make the invoice and notify the warehouse afterwards. Add a **cache** for product and category data.',
        'Not yet: splitting into services. One codebase with clear packages (catalog, cart, orders) is easier to change while the shop is still finding its shape.',
      ],
      changes: ['+ Load balancer', '+ Second shop server', '+ Cache for products and categories', '+ Order jobs and workers', '+ Standby database in another zone'],
      watch: ['Most database time goes to browsing reads', 'Shoppers search and get poor results from SQL', 'Promo spikes outgrow the servers you keep running'],
      values: { users: ['50k', 'none'], peak: ['~100 req/s', 'none'], data: ['30 GB', 'none'], servers: ['2–3', 'good'], bill: ['~$1k', 'none'] },
      scene: {
        entities: {
          users: at('users', 'users', 'Shoppers', { count: 7 }),
          cdn: at('cdn', 'cdn', 'CDN', { sub: 'photos, CSS, JS' }),
          photos: at('photos', 'storage', 'Photo storage'),
          lb: at('lb', 'lb', 'Load balancer', { state: 'new' }),
          shop: at('shop', 'server', 'Shop server A', { go: 'http.Server', load: 0.4 }),
          shop2: at('shop2', 'server', 'Shop server B', { go: 'http.Server', load: 0.4, state: 'new' }),
          cache: at('cache', 'cache', 'Cache', { sub: 'products, carts', state: 'new' }),
          db: at('db', 'db', 'Postgres', { load: 0.45, tags: [{ text: '+ standby', icon: 'shield', tone: 'gray' }] }),
          queue: at('queue', 'queue', 'Order jobs', { count: 3, capacity: 8, state: 'new' }),
          workers: at('workers', 'worker', 'Workers', { sub: 'email, invoice, ship', go: 'cmd/worker', state: 'new', load: 0.3 }),
          pay: at('pay', 'service', 'Payment provider'),
        },
        links: {
          uc: { from: 'users', to: 'cdn' },
          cp: { from: 'cdn', to: 'photos' },
          ul: { from: 'users', to: 'lb' },
          ls: { from: 'lb', to: 'shop' },
          ls2: { from: 'lb', to: 'shop2' },
          sc: { from: 'shop', to: 'cache' },
          sd: { from: 'shop', to: 'db' },
          s2d: { from: 'shop2', to: 'db' },
          s2q: { from: 'shop2', to: 'queue', label: 'jobs' },
          qw: { from: 'queue', to: 'workers' },
          up: { from: 'users', to: 'pay', style: 'dashed', label: 'pay' },
          pl: { from: 'pay', to: 'lb', label: 'webhook' },
        },
        flows: [
          { route: ['uc'], rate: 3, back: true },
          { route: ['ul', ['ls', 'ls2']], pick: 'rr', rate: 4, back: true },
          { route: ['sc'], rate: 2.5, back: true },
          { route: ['sd'], rate: 1, back: true },
          { route: ['s2d'], rate: 0.8, kind: 'write' },
          { route: ['s2q', 'qw'], rate: 0.8, kind: 'msg' },
          { route: ['pl'], rate: 0.5, kind: 'msg' },
        ],
      },
      go: {
        code: `func (s *Store) PlaceOrder(ctx context.Context, o Order) (int64, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback() // a no-op after Commit

	var id int64
	err = tx.QueryRowContext(ctx,
		"INSERT INTO orders (customer_id, total_cents) VALUES ($1, $2) RETURNING id",
		o.CustomerID, o.TotalCents).Scan(&id)
	if err != nil {
		return 0, err
	}
	// The job commits with the order or not at all: no order without its email,
	// and no email for an order that rolled back.
	_, err = tx.ExecContext(ctx,
		"INSERT INTO jobs (kind, order_id) VALUES ('order_placed', $1)", id)
	if err != nil {
		return 0, err
	}
	return id, tx.Commit()
}`,
        caption: 'Enqueue in the same transaction as the write. Workers poll the `jobs` table; nothing slow happens while the shopper waits, and a crash cannot leave an order without its follow-up work.',
        lesson: 'l5-background-jobs',
      },
    },
    {
      title: 'Browsing never reaches the database',
      scale: 'up to ~300k shoppers a day',
      trigger: 'Database CPU tracked page views, not orders: 95% of queries were people looking at the same few hundred products, and SQL search returned poor results slowly.',
      body: [
        'Serve whole **product and category pages from the CDN** for a short time (say 60 seconds), and purge a page when its price changes. Most page views now end at an edge and never reach a Go process.',
        'Move search to a **search index**, and send the remaining catalog reads to a **read replica**. The primary is left with what only it can do: carts, orders and stock.',
        'The stock number on a product page may be a minute old; that is fine because the real check happens at checkout. Not yet: exact live stock on every page, which would make every page uncacheable.',
      ],
      changes: ['~ CDN caches whole public pages (~60 s)', '+ Purge on price or stock-out changes', '+ Search index for the catalog', '+ Read replica for catalog reads', '~ Cart and checkout stay uncached'],
      watch: ['Checkout slows down whenever browsing spikes, because they share servers and a database', 'Catalog and checkout teams block each other\'s releases', 'Sale-day tests show the order write rate near the primary\'s limit'],
      values: { users: ['300k', 'none'], peak: ['~600 req/s', 'none'], data: ['100 GB', 'none'], servers: ['4–6', 'none'], bill: ['~$4k', 'none'] },
      scene: {
        entities: {
          users: at('users', 'users', 'Shoppers', { count: 9 }),
          cdn: at('cdn', 'cdn', 'CDN', { sub: 'photos + whole pages', tags: [{ text: 'pages 60 s', icon: 'clock', tone: 'green' }] }),
          photos: at('photos', 'storage', 'Photo storage'),
          lb: at('lb', 'lb', 'Load balancer'),
          shop: at('shop', 'server', 'Shop servers', { go: 'http.Server', load: 0.35 }),
          shop2: at('shop2', 'server', 'Shop servers', { go: 'http.Server', load: 0.35 }),
          cache: at('cache', 'cache', 'Cache'),
          search: at('search', 'search', 'Search index', { sub: 'catalog', state: 'new' }),
          db: at('db', 'db', 'Postgres primary', { sub: 'carts, orders, stock', load: 0.35 }),
          replica: at('replica', 'replica', 'Read replica', { sub: 'catalog reads', state: 'new' }),
          queue: at('queue', 'queue', 'Order jobs', { count: 3, capacity: 8 }),
          workers: at('workers', 'worker', 'Workers', { go: 'cmd/worker', load: 0.35 }),
          pay: at('pay', 'service', 'Payment provider'),
        },
        links: {
          uc: { from: 'users', to: 'cdn' },
          cp: { from: 'cdn', to: 'photos' },
          cl: { from: 'cdn', to: 'lb', label: 'misses' },
          ul: { from: 'users', to: 'lb', label: 'cart, checkout' },
          ls: { from: 'lb', to: 'shop' },
          ls2: { from: 'lb', to: 'shop2' },
          sc: { from: 'shop', to: 'cache' },
          ss: { from: 'shop', to: 'search' },
          sr: { from: 'shop', to: 'replica' },
          s2d: { from: 'shop2', to: 'db' },
          rep: { from: 'db', to: 'replica', style: 'dashed' },
          s2q: { from: 'shop2', to: 'queue' },
          qw: { from: 'queue', to: 'workers' },
          pl: { from: 'pay', to: 'lb', label: 'webhook' },
        },
        flows: [
          { route: ['uc'], rate: 6, back: true },
          { route: ['cl', 'ls'], rate: 1, back: true },
          { route: ['ul', 'ls2'], rate: 1.5, back: true },
          { route: ['sc'], rate: 1.5, back: true },
          { route: ['ss'], rate: 1, back: true },
          { route: ['sr'], rate: 0.6, back: true },
          { route: ['s2d'], rate: 1, kind: 'write' },
          { route: ['rep'], rate: 0.8, kind: 'write' },
          { route: ['s2q', 'qw'], rate: 0.8, kind: 'msg' },
          { route: ['pl'], rate: 0.5, kind: 'msg' },
        ],
      },
    },
    {
      title: 'Browse and buy, apart',
      scale: 'up to ~1M shoppers a day',
      trigger: 'During a flash promo, browsing traffic used every server and database connection, and checkout (the only part that makes money) timed out with it.',
      body: [
        'Split along the line that matters: a **catalog service** for browsing and a **checkout service** for buying, each with its own servers, data and deploys. The balancer routes by path. A browsing flood can now slow the catalog but cannot touch checkout\'s capacity.',
        'Checkout takes **stock** with an atomic reservation that expires if payment does not arrive, writes the order, and publishes **order events** through an outbox. Fulfilment, email, analytics and search updates all read those events.',
        'Not yet: a service for every noun. Two services split by how they behave (read-heavy and forgiving versus write-heavy and strict) buy most of the benefit.',
      ],
      changes: ['+ Catalog service and catalog store', '+ Checkout service with its own database', '+ Stock reservations that expire', '+ Order events (outbox)', '~ Load balancer routes by path', '− Shared shop servers'],
      watch: ['Sale-day load tests fail at checkout, not at the catalog', 'One hot product\'s stock row becomes a lock queue', 'Order writes near the limit of one primary'],
      values: { users: ['1M', 'none'], peak: ['~3k req/s', 'none'], data: ['500 GB', 'none'], servers: ['15 (2 services)', 'none'], bill: ['~$15k', 'none'] },
      scene: {
        entities: {
          users: at('users', 'users', 'Shoppers', { count: 10 }),
          cdn: at('cdn', 'cdn', 'CDN', { sub: 'photos + pages' }),
          lb: at('lb', 'lb', 'Load balancer', { tags: [{ text: 'route by path', icon: 'split', tone: 'blue' }] }),
          catalog: at('catalog', 'service', 'Catalog service', { sub: 'browse, read-heavy', go: 'http.Server', load: 0.4, state: 'new' }),
          checkout: at('checkout', 'service', 'Checkout service', { sub: 'buy, strict', go: 'http.Server', load: 0.3, state: 'new' }),
          cache: at('cache', 'cache', 'Cache'),
          search: at('search', 'search', 'Search index'),
          cdb: at('cdb', 'db', 'Catalog store', { sub: 'product documents', state: 'new' }),
          db: { ...at('db', 'db', 'Orders database', { sub: 'checkout only', load: 0.35 }), x: 5, y: 8 },
          stock: at('stock', 'kv', 'Stock counters', { sub: 'reserve, expire', state: 'new' }),
          events: at('events', 'topic', 'Order events', { sub: 'via outbox', state: 'new' }),
          workers: { ...at('workers', 'worker', 'Consumers', { sub: 'email, ship, search', go: 'cmd/worker', load: 0.35 }), x: 16, y: 10 },
          pay: at('pay', 'service', 'Payment provider'),
        },
        links: {
          uc: { from: 'users', to: 'cdn' },
          cl: { from: 'cdn', to: 'lb', label: 'misses' },
          ul: { from: 'users', to: 'lb' },
          lc: { from: 'lb', to: 'catalog', label: '/p, /c' },
          lk: { from: 'lb', to: 'checkout', label: '/checkout' },
          cc: { from: 'catalog', to: 'cache' },
          cs: { from: 'catalog', to: 'search' },
          cd: { from: 'catalog', to: 'cdb' },
          kd: { from: 'checkout', to: 'db' },
          ks: { from: 'checkout', to: 'stock' },
          kp: { from: 'checkout', to: 'pay' },
          de: { from: 'db', to: 'events', label: 'outbox' },
          ew: { from: 'events', to: 'workers' },
        },
        flows: [
          { route: ['uc'], rate: 6, back: true },
          { route: ['cl', 'lc'], rate: 1.5, back: true },
          { route: ['cc'], rate: 1.2, back: true },
          { route: ['cs'], rate: 0.8, back: true },
          { route: ['cd'], rate: 0.5, back: true },
          { route: ['ul', 'lk'], rate: 1, back: true },
          { route: ['ks'], rate: 1, kind: 'write' },
          { route: ['kd'], rate: 1, kind: 'write' },
          { route: ['kp'], rate: 0.6, back: true },
          { route: ['de', 'ew'], rate: 0.8, kind: 'msg' },
        ],
      },
      go: {
        code: `var ErrSoldOut = errors.New("sold out")

// Reserve takes n units of a SKU or none. The WHERE clause makes the check and the
// decrement one atomic step, so two buyers can never both get the last unit.
func (s *Stock) Reserve(ctx context.Context, orderID int64, sku string, n int) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx,
		"UPDATE stock SET available = available - $2 WHERE sku = $1 AND available >= $2", sku, n)
	if err != nil {
		return err
	}
	if rows, _ := res.RowsAffected(); rows == 0 {
		return ErrSoldOut
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO reservations (order_id, sku, qty, expires_at) "+
		"VALUES ($1, $2, $3, now() + interval '15 minutes')", orderID, sku, n)
	if err != nil {
		return err
	}
	return tx.Commit()
}`,
        caption: 'A reservation, not a read-then-write. A job returns expired, unpaid reservations to stock. For one extremely hot SKU, every buyer queues on the same row lock; that is what the next stage deals with.',
        lesson: 'l5-transactions',
      },
    },
    {
      title: 'Sale day, every day',
      scale: '~5M shoppers on a sale day',
      trigger: 'The load test for the big sale showed checkout collapsing at 4× normal peak: one row lock per hot product, and a single orders primary that could not take the burst of writes.',
      body: [
        'Admit shoppers to checkout through a **waiting room** at the rate the load test proved checkout can handle, with a fair queue for everyone else. A slower checkout that works beats a fast one that fails for everyone.',
        'Hold the hottest **stock counters** in memory (Redis, or a counter split into buckets) with the database as the record, and spread orders over **order shards** by customer. Scale out the day before from a tested runbook, freeze deploys, and keep feature flags ready to switch off recommendations and other extras.',
        'Not yet: exactly-once delivery or a strongly consistent stock number on product pages. Idempotent consumers and a final check at checkout give the same result for far less.',
      ],
      changes: ['+ Waiting room in front of checkout', '~ Hot stock counters in memory, DB as record', '+ Order shards by customer', '~ Capacity scaled out ahead of the sale', '~ Deploy freeze and kill switches for extras'],
      watch: ['Payment provider rate limits or latency during the burst', 'Workers fall hours behind on emails and fulfilment', 'Cache hit rate at the CDN drops when a purge storm runs'],
      values: { users: ['5M (sale day)', 'none'], peak: ['~50k req/s at the edge', 'warn'], data: ['2 TB', 'none'], servers: ['15 → 60 for the sale', 'warn'], bill: ['~$40k (sale month)', 'none'] },
      scene: {
        entities: {
          users: { ...at('users', 'users', 'Shoppers', { count: 12, sub: 'sale starts now' }), y: -14 },
          room: at('room', 'gateway', 'Waiting room', { sub: 'admit N per second', state: 'new', tags: [{ text: 'queue: 40k', icon: 'hourglass', tone: 'amber' }] }),
          cdn: at('cdn', 'cdn', 'CDN', { sub: 'photos + pages', tags: [{ text: 'hit 97%', icon: 'zap', tone: 'green' }] }),
          lb: at('lb', 'lb', 'Load balancer', { tags: [{ text: 'route by path', icon: 'split', tone: 'blue' }] }),
          catalog: at('catalog', 'service', 'Catalog service', { sub: 'scaled out', go: 'http.Server', load: 0.55 }),
          checkout: at('checkout', 'service', 'Checkout service', { sub: 'at tested rate', go: 'http.Server', load: 0.7 }),
          cache: at('cache', 'cache', 'Cache'),
          search: at('search', 'search', 'Search index'),
          stock: at('stock', 'kv', 'Stock counters', { sub: 'hot SKUs in memory', load: 0.6, tags: [{ text: 'atomic decr', icon: 'lock', tone: 'violet' }] }),
          db: { ...at('db', 'shard', 'Orders shard 1', { load: 0.5 }), x: 4, y: 9 },
          shard2: at('shard2', 'shard', 'Orders shard 2', { load: 0.5, state: 'new' }),
          events: at('events', 'topic', 'Order events', { sub: 'backlog drains later' }),
          workers: { ...at('workers', 'worker', 'Consumers', { go: 'cmd/worker', load: 0.8 }), x: 16, y: 10 },
          pay: at('pay', 'service', 'Payment provider', { tags: [{ text: 'rate limits', icon: 'gauge', tone: 'amber' }] }),
        },
        links: {
          uc: { from: 'users', to: 'cdn' },
          cl: { from: 'cdn', to: 'lb' },
          ur: { from: 'users', to: 'room', label: 'buy' },
          rl: { from: 'room', to: 'lb', label: 'admitted' },
          lc: { from: 'lb', to: 'catalog' },
          lk: { from: 'lb', to: 'checkout' },
          cc: { from: 'catalog', to: 'cache' },
          cs: { from: 'catalog', to: 'search' },
          ks: { from: 'checkout', to: 'stock' },
          k1: { from: 'checkout', to: 'db' },
          k2: { from: 'checkout', to: 'shard2' },
          kp: { from: 'checkout', to: 'pay' },
          se: { from: 'shard2', to: 'events', label: 'outbox' },
          ew: { from: 'events', to: 'workers' },
        },
        flows: [
          { route: ['uc'], rate: 8, back: true },
          { route: ['cl', 'lc'], rate: 1, back: true },
          { route: ['cc'], rate: 1, back: true },
          { route: ['cs'], rate: 0.6, back: true },
          { route: ['ur'], rate: 4, back: true },
          { route: ['rl', 'lk'], rate: 1.5, back: true },
          { route: ['ks'], rate: 1.5, kind: 'write' },
          { route: [['k1', 'k2']], pick: 'rr', rate: 1.4, kind: 'write' },
          { route: ['kp'], rate: 0.8, back: true },
          { route: ['se', 'ew'], rate: 1, kind: 'msg' },
        ],
      },
    },
  ],
  thinking: [
    'Separate browsing from buying. Browsing is huge, forgiving and cacheable; buying is small, strict and worth money. Every big step in this blueprint widens that gap: edge caching, a read replica, then separate services and data.',
    'Design for the peak, not the average. A shop lives or dies on its busiest hour, so load-test to the sale-day number, then decide what to admit, queue, degrade or switch off before the day arrives.',
    'Every money path must be safe to repeat. Webhooks, payment calls and order jobs are retried by someone, so idempotency keys, unique event ids and atomic reservations come before any performance work.',
    'Let things be slightly stale where nobody pays for it. A product page a minute old is fine; a stock check at checkout is not. Decide per screen, and write the decision down.',
    'Keep card data out. Using a payment provider is a scaling decision too: it removes the most expensive security and compliance work from every later stage.',
  ],
  lessons: ['b2-api-pagination-idempotency', 'l5-background-jobs', 'b5-cache-cdn-http', 'l5-outbox', 'b5-traffic-load-shedding', 'b5-perf-load-testing'],
}
