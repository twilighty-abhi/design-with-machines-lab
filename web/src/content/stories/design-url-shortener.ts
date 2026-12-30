import type { SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Every entity the design ever uses, at a fixed place, so ids animate between steps.
const base: Record<string, SceneEntity> = {
  readers: { kind: 'users', x: -11, y: -3, count: 8, label: 'readers', sub: 'click short links' },
  creator: { kind: 'user', x: -11, y: 4, label: 'creators', sub: 'make short links' },
  bot: { kind: 'user', x: -11, y: 9, label: 'scraper' },
  dest: { kind: 'server', x: -6, y: -7, label: 'target site', sub: 'the long URL' },
  lb: { kind: 'lb', x: -6, y: 0, label: 'Load balancer' },
  api: { kind: 'server', x: 0, y: 0, label: 'link-svc', sub: 'Go, stateless', go: 'http.Server', load: 0.4 },
  idgen: { kind: 'kv', x: 0, y: -6, label: 'id ranges', sub: 'hands out blocks' },
  cache: { kind: 'cache', x: 5, y: -5, label: 'redirect cache', sub: 'code → URL' },
  db: { kind: 'db', x: 6, y: 0, label: 'links', sub: 'code → URL, owner', load: 0.5 },
  sh1: { kind: 'shard', x: 10, y: -4, label: 'links shard 1', load: 0.2 },
  sh2: { kind: 'shard', x: 10, y: 0, label: 'links shard 2', load: 0.2 },
  sh3: { kind: 'shard', x: 10, y: 4, label: 'links shard 3', load: 0.2 },
  stream: { kind: 'stream', x: 0, y: 6, label: 'click events' },
  agg: { kind: 'worker', x: 5, y: 9, label: 'click counter', sub: 'per-minute totals', load: 0.3 },
  checker: { kind: 'worker', x: -5, y: 6, label: 'link checker', sub: 'known-bad domains' },
}

const allLinks: Record<string, SceneLink> = {
  ra: { from: 'readers', to: 'api', style: 'dashed' },
  ca: { from: 'creator', to: 'api', style: 'dashed' },
  rl: { from: 'readers', to: 'lb' },
  cl: { from: 'creator', to: 'lb' },
  bl: { from: 'bot', to: 'lb' },
  rd: { from: 'readers', to: 'dest', style: 'dashed', label: 'follows Location' },
  la: { from: 'lb', to: 'api' },
  ai: { from: 'api', to: 'idgen' },
  ac: { from: 'api', to: 'cache' },
  ad: { from: 'api', to: 'db' },
  a1: { from: 'api', to: 'sh1' },
  a2: { from: 'api', to: 'sh2' },
  a3: { from: 'api', to: 'sh3' },
  as: { from: 'api', to: 'stream', style: 'dashed' },
  sg: { from: 'stream', to: 'agg' },
  ak: { from: 'api', to: 'checker', style: 'dashed' },
}

type Over = Partial<Record<string, Partial<SceneEntity>>>

/** Entities by id, with per-step overrides. */
const ents = (ids: string[], o: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...o[id] }]))

/** Links by id, with per-step overrides. Only links whose ends are present should be listed. */
const links = (ids: string[], o: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...o[id] }]))

const simple = ['readers', 'creator', 'lb', 'api', 'db']
const simpleLinks = ['rl', 'cl', 'la', 'ad']
const shards = ['sh1', 'sh2', 'sh3']
const toShards = ['a1', 'a2', 'a3']
const cachedRead = (rate = 4) => ({ route: ['rl', 'la', ['ac', 'ad']], pick: 'weights' as const, weights: [0.92, 0.08], rate, back: true })

export const story: Story = {
  id: 'design-url-shortener',
  part: 'whole-systems',
  title: 'Design a URL Shortener',
  summary: 'Short codes, a read-heavy redirect path, caching and analytics without slowing the redirect.',
  minutes: 14,
  level: 'intermediate',
  metrics: [
    { id: 'redirects', label: 'Peak redirects', unit: 'rps' },
    { id: 'p99', label: 'Redirect p99', unit: 'ms', good: 'low' },
    { id: 'dbReads', label: 'Database reads', unit: 'rps', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'write', label: 'new link' },
    { kind: 'retry', label: 'retry after collision' },
    { kind: 'msg', label: 'click event' },
    { kind: 'slow', label: 'range lease' },
    'fail',
  ],
  goals: [
    { text: 'Turn a brief into requirements and numbers', step: 1 },
    { text: 'Why truncated hashes collide, and counters with base62 do not', step: 4 },
    { text: 'Handing out id ranges so no single counter is a bottleneck', step: 5 },
    { text: 'Caching the redirect path, including "not found"', step: 7 },
    { text: '301 versus 302: who gets to cache the redirect', step: 8 },
    { text: 'Counting clicks and fighting abuse off the critical path', step: 10 },
    { text: 'Expiry, failure modes and what to alert on', step: 12 },
  ],
  steps: [
    {
      short: 'The brief',
      chapter: 'setup',
      title: 'The brief: make long links short',
      body: [
        'A newsletter company wants its own link shortener. Paste a long URL, get back something like `go.example/4c92`; anyone who opens the short link lands on the long one.',
        '**Must do:** create a link (optionally with a custom alias and an expiry), redirect, and show the owner a click count. **Must be:** a redirect that feels instant and almost never fails; codes nobody else can take over; click counts may be a minute or two behind.',
      ],
      callout: { kind: 'tip', text: 'Notice what is allowed to be late. "Counts can lag" will save us a lot of work later.' },
      scene: {
        entities: ents(['readers', 'creator', 'api'], { api: { label: 'shortener', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined } }),
        links: links(['ra', 'ca']),
        flows: [{ route: ['ra'], rate: 2, back: true }, { route: ['ca'], kind: 'write', rate: 0.4 }],
      },
    },
    {
      short: 'Numbers',
      chapter: 'setup',
      title: 'Put numbers on it',
      body: [
        'Assume **1.5 million new links a day**: about 17 a second on average, call it 50 at peak. Each link is opened about 150 times over its life, so redirects run near 2,600 a second on average and **8,000 a second** at peak.',
        'Keep links for five years: 1.5 M × 365 × 5 ≈ **2.7 billion links**. At around 500 bytes each that is roughly 1.4 TB before indexes and replicas. Codes from 62 characters (`0-9a-zA-Z`): six give 57 billion combinations, seven give 3.5 trillion. Seven leaves plenty of room.',
      ],
      callout: { kind: 'insight', text: 'Two numbers shape the design: 150 reads per write says "cache the read path", and over a terabyte of small rows says "plan to spread the data out".' },
      changes: ['+ ~50 creates/s, ~8k redirects/s at peak', '+ ~2.7 B links, ~1.4 TB over 5 years', '+ 7-character base62 codes'],
      metrics: { redirects: 8000 },
      scene: {
        entities: ents(['readers', 'creator', 'api'], {
          readers: { tags: [{ text: '8k redirects/s', icon: 'trend' }] },
          creator: { tags: [{ text: '50 creates/s', icon: 'trend' }] },
          api: { label: 'shortener', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined, tags: [{ text: '~1.4 TB in 5 yrs', icon: 'database' }] },
        }),
        links: links(['ra', 'ca']),
        flows: [{ route: ['ra'], rate: 5, back: true }, { route: ['ca'], kind: 'write', rate: 0.4 }],
      },
    },
    {
      short: 'First draft',
      chapter: 'solution',
      title: 'The simplest design that works',
      body: [
        'A load balancer, a stateless Go service and one table: `links(code PRIMARY KEY, url, owner, expires_at)`. `POST /links` inserts a row and returns the code. `GET /{code}` looks the code up and answers with a redirect.',
        'This would run a small company for years. Two questions stay open: where does a unique code come from, and what happens at 8,000 lookups a second?',
      ],
      changes: ['+ Load balancer', '+ link-svc (Go)', '+ links table, primary key on code'],
      metrics: { redirects: 8000, p99: 45, dbReads: 8000 },
      scene: {
        entities: ents(simple, { lb: { state: 'new' }, api: { state: 'new' }, db: { state: 'new', load: 0.7 } }),
        links: links(simpleLinks),
        flows: [{ route: ['rl', 'la', 'ad'], rate: 4, back: true }, { route: ['cl', 'la', 'ad'], kind: 'write', rate: 0.5, back: true }],
      },
    },
    {
      short: 'Hash it?',
      chapter: 'problem',
      title: 'Idea one: hash the URL',
      predict: {
        question: 'Seven base62 characters give about 3.5 trillion codes. Roughly how many hashed links can we make before two of them probably share a code?',
        hint: 'Birthday problem: the answer is near the square root of the number of codes, not half of it.',
      },
      body: [
        'Hash the long URL, encode it in base62, keep the first seven characters. It is simple and needs no coordination. But seven characters of a hash are just a random-looking number, and random numbers collide early: this is the **birthday problem**.',
        'With 3.5 trillion possible codes there is already a 50% chance of some clash after about 2.2 million links, and we make 1.5 million a day. So every insert must check whether the code is taken and, if it is, retry with a changed input. Two people shortening the same URL also get the same code, which breaks per-owner stats.',
      ],
      callout: { kind: 'warn', text: 'Truncated hashes are fine for spotting duplicates, but as unique keys they need a check-and-retry on every write.' },
      changes: ['~ code = base62(hash(url))[:7]', '+ Collision check on every insert', '+ Retries when the code is taken'],
      metrics: { redirects: 8000, p99: 45, dbReads: 8000 },
      scene: {
        entities: ents(simple, {
          api: { tags: [{ text: 'hash(url)[:7]', icon: 'hash' }] },
          db: { load: 0.7, tags: [{ text: 'code taken', tone: 'red', icon: 'alert' }] },
        }),
        links: links(simpleLinks),
        flows: [{ route: ['rl', 'la', 'ad'], rate: 3, back: true }, { route: ['cl', 'la', 'ad'], pattern: ['write', 'retry', 'write'], rate: 1, back: true }],
      },
    },
    {
      short: 'Counter',
      chapter: 'solution',
      title: 'Idea two: count, then encode',
      body: [
        'Give every link the next number from a counter, then write the number in base62. Link 1,000,000 becomes `4c92`. Distinct numbers give distinct codes, so there is nothing to check and nothing to retry, and decoding the code gives back the id.',
        'Custom aliases use the same table with an insert that fails if the code exists; the generator simply skips any number whose code a person already claimed.',
      ],
      callout: { kind: 'insight', text: 'Uniqueness moved from "hope and check" to "guaranteed by construction".' },
      changes: ['+ Counter for link ids', '~ code = base62(id)', '− Collision retries'],
      metrics: { redirects: 8000, p99: 45, dbReads: 8000 },
      scene: {
        entities: ents([...simple, 'idgen'], {
          idgen: { label: 'id counter', sub: 'one sequence', state: 'new' },
          api: { tags: [{ text: 'base62(id)', icon: 'id' }] },
          db: { load: 0.7 },
        }),
        links: links([...simpleLinks, 'ai']),
        flows: [
          { route: ['rl', 'la', 'ad'], rate: 3, back: true },
          { route: ['cl', 'la', 'ai'], rate: 0.6, back: true },
          { route: ['ad'], kind: 'write', rate: 0.6 },
        ],
      },
      go: {
        code: `const alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"

// Encode writes id in base 62: Encode(1_000_000) == "4c92".
func Encode(id uint64) string {
	if id == 0 {
		return "0"
	}
	var buf [11]byte // 62^11 > 2^64, so 11 digits always fit
	i := len(buf)
	for id > 0 {
		i--
		buf[i] = alphabet[id%62]
		id /= 62
	}
	return string(buf[i:])
}`,
        caption: 'Repeated division by 62, filling a fixed array from the right. No allocations except the final string.',
        lesson: 'b8-design-url-shortener',
      },
    },
    {
      short: 'Ranges',
      chapter: 'technique',
      title: 'No single counter: lease ranges',
      body: [
        'One shared counter means a network round trip per link and one machine everyone depends on. Instead, each link-svc instance **leases a block** of ids, say 1,000,000 at a time, from a small coordinator, and hands them out from memory.',
        'The coordinator is touched once per million links. If an instance crashes, the rest of its block is never used; a gap in the numbers costs nothing.',
      ],
      callout: { kind: 'tip', text: 'Ranges, Snowflake-style time-ordered ids and UUIDs are all covered in **Unique IDs at Scale**.' },
      changes: ['~ Counter → range coordinator', '+ Each instance holds a block in memory', '~ One coordinator call per million links'],
      metrics: { redirects: 8000, p99: 45, dbReads: 8000 },
      scene: {
        entities: ents([...simple, 'idgen'], {
          idgen: { tags: [{ text: 'next block: 7,000,000', icon: 'layers' }] },
          api: { tags: [{ text: 'block 6M–7M', icon: 'id' }] },
          db: { load: 0.7 },
        }),
        links: links([...simpleLinks, 'ai']),
        flows: [
          { route: ['rl', 'la', 'ad'], rate: 3, back: true },
          { route: ['cl', 'la', 'ad'], kind: 'write', rate: 0.8 },
          { route: ['ai'], kind: 'slow', rate: 0.4 },
        ],
      },
      go: {
        code: `type IDBlock struct {
	mu    sync.Mutex
	next  uint64
	end   uint64 // exclusive
	lease func(ctx context.Context) (start, end uint64, err error)
}

func (b *IDBlock) Next(ctx context.Context) (uint64, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.next == b.end {
		start, end, err := b.lease(ctx)
		if err != nil {
			return 0, err
		}
		b.next, b.end = start, end
	}
	id := b.next
	b.next++
	return id, nil
}`,
        caption: 'Thousands of handler goroutines share one block behind a mutex; only when it runs out does one of them call the coordinator.',
        lesson: 'b8-design-url-shortener',
      },
    },
    {
      short: 'Guessable',
      chapter: 'tradeoff',
      title: 'The next code is easy to guess',
      body: [
        'Sequential ids make sequential codes. Someone who sees `4c92` can try `4c93`, `4c94` and walk through every link anyone ever made, including ones that were only meant for a few people.',
        'A fix that keeps uniqueness: scramble the id with a reversible step before encoding, for example multiply it by a large constant that shares no factor with 62⁷ (any odd number not divisible by 31), modulo 62⁷. Every id still maps to its own 7-character code, but neighbours look unrelated. Multiplication is easy to undo once someone collects a few codes, so if guessing really matters use a **keyed permutation** (a small cipher over the id range, with the key kept secret).',
        'The other common answer drops the counter: pick seven **random** characters and insert with the unique key. Even after five years (2.7 billion of 3.5 trillion codes taken) fewer than 1 insert in 1,000 hits a taken code, and one retry fixes it. We give up "decode the code to get the id" and gain codes with no order at all.',
      ],
      callout: { kind: 'warn', text: 'Scrambling slows scraping down. It is not access control: anything truly private needs a login check, not a hard-to-guess URL.' },
      changes: ['+ Scraper walking codes in order', '~ code = base62(scramble(id))', '~ Neighbouring ids no longer look alike'],
      metrics: { redirects: 8000, p99: 45, dbReads: 8000 },
      scene: {
        entities: ents([...simple, 'idgen', 'bot'], {
          bot: { state: 'hot', tags: [{ text: '/4c92, /4c93, /4c94…', tone: 'red', icon: 'search' }] },
          api: { tags: [{ text: 'base62(scramble(id))', icon: 'shield' }] },
          db: { load: 0.75 },
        }),
        links: links([...simpleLinks, 'ai', 'bl']),
        flows: [{ route: ['rl', 'la', 'ad'], rate: 3, back: true }, { route: ['bl', 'la', 'ad'], rate: 2, back: true }],
      },
    },
    {
      short: 'Cache',
      chapter: 'technique',
      title: 'Reads dominate: cache them',
      body: [
        'Clicks are very uneven: a link in today\'s newsletter gets thousands of opens, a link from 2023 gets one. A cache of code → URL in front of the database catches most of them; here about 92% hit, and database reads drop from 8,000 to around 600 a second.',
        'Cache the misses too. Bots try random codes all day; caching "no such code" for a minute stops each of them becoming a database query. Links rarely change, so a long expiry is safe, as long as deleting or blocking a link also deletes its cache entry.',
        'Watch the hottest key. When a viral link\'s entry expires, thousands of requests miss in the same second and all ask the shard. Collapse them so one request per code reaches the database and the rest wait for its answer (`singleflight` in Go), and add a little random jitter to expiry times.',
      ],
      callout: { kind: 'tip', text: 'Cache-aside: read the cache, on a miss read the database and fill the cache. **Caching** covers expiry and stampedes.' },
      changes: ['+ Redirect cache (cache-aside)', '+ Negative entries for unknown codes', '~ DB reads 8k/s → ~600/s', '~ p99 45 ms → 8 ms'],
      metrics: { redirects: 8000, p99: 8, dbReads: 600 },
      scene: {
        entities: ents(['readers', 'lb', 'api', 'cache', 'db'], {
          cache: { state: 'new', load: 0.4, tags: [{ text: '92% hits', tone: 'green', icon: 'zap' }, { text: 'caches "not found"', icon: 'ban' }] },
          db: { load: 0.15 },
        }),
        links: links(['rl', 'la', 'ac', 'ad']),
        flows: [cachedRead()],
      },
    },
    {
      short: '301 or 302',
      chapter: 'tradeoff',
      title: 'Which redirect: 301 or 302?',
      predict: {
        question: 'A 301 lets the browser remember the redirect, so the second click never reaches us. What do we lose by not seeing that click?',
        hint: 'Think about the owner\'s dashboard, and about a link we need to block tomorrow.',
      },
      body: [
        '`301 Moved Permanently` may be cached by browsers without being told to, so a reader\'s second click can skip us entirely. That saves load, but those clicks are never counted, and we can no longer expire, edit or block that link for that browser.',
        '`302 Found` (or `307`) is only cached when the response says so. Every click comes back to us, which costs a request but keeps counts honest and every link under our control. We choose 302 with `Cache-Control: private, max-age=0`, and our own cache keeps each request cheap.',
      ],
      callout: { kind: 'insight', text: 'A status code decides who may cache the answer, and so who sees each click.' },
      changes: ['+ Browser follows the Location header', '~ 302 Found, so every click reaches us', '~ Counts stay accurate; links stay editable'],
      metrics: { redirects: 8000, p99: 8, dbReads: 600 },
      scene: {
        entities: ents(['readers', 'lb', 'api', 'cache', 'db', 'dest'], {
          api: { tags: [{ text: '302 Found', icon: 'replay' }] },
          dest: { state: 'new' },
          cache: { load: 0.4 },
          db: { load: 0.15 },
        }),
        links: links(['rl', 'la', 'ac', 'ad', 'rd']),
        flows: [cachedRead(3), { route: ['rd'], rate: 1.5 }],
      },
    },
    {
      short: 'Shard',
      chapter: 'technique',
      title: 'Spread a terabyte of keys',
      body: [
        'The access pattern is pure key → value: always "find this code". That spreads out easily. Split the links table into shards by **hash of the code**; since scrambled codes already look random, each shard gets an even share.',
        'Do not split by creation date. Nearly all clicks are on recent links, so a "this month" shard would take most of the traffic while older shards sat idle. A managed key-value store would do the same job; a sharded Postgres works too.',
        'Each shard keeps **three copies in different zones**. A link never changes after it is created, so redirects can read any copy, and losing a machine means a failover, not dead links. A dead shortener breaks every link anyone ever shared, so this is not optional.',
      ],
      callout: { kind: 'tip', text: '**Sharding** and **Consistent Hashing** show how to add shards later without moving everything.' },
      changes: ['− Single links database', '+ 3 shards by hash(code)', '~ Even load, no hot "today" shard'],
      metrics: { redirects: 8000, p99: 8, dbReads: 600 },
      scene: {
        entities: ents(['readers', 'lb', 'api', 'cache', 'idgen', ...shards], {
          sh1: { state: 'new' },
          sh2: { state: 'new' },
          sh3: { state: 'new' },
          api: { tags: [{ text: 'shard = hash(code)', icon: 'split' }] },
          cache: { load: 0.4 },
        }),
        links: links(['rl', 'la', 'ac', 'ai', ...toShards]),
        flows: [
          { route: ['rl', 'la', 'ac'], rate: 3.5, back: true },
          { route: [['a1', 'a2', 'a3']], pick: 'rr', rate: 0.9, back: true },
        ],
      },
    },
    {
      short: 'Clicks',
      chapter: 'technique',
      title: 'Count clicks without slowing them',
      body: [
        'Updating a counter row on every click would add a database write to every redirect, 8,000 a second, piled onto the most popular rows. Instead the handler drops a small click event into a buffered channel and redirects at once.',
        'A goroutine drains the channel in batches into an event stream; a separate worker adds them up into per-minute totals per link. Owners see counts a minute late, which the brief allowed. If the buffer is ever full, we drop a count rather than delay a redirect.',
      ],
      callout: { kind: 'insight', text: 'The redirect is the product. The count is a by-product, so it never waits on the request path.' },
      changes: ['+ Buffered channel of click events', '+ Click event stream', '+ Click counter worker', '~ Counts are ~1 min behind'],
      metrics: { redirects: 8000, p99: 8, dbReads: 600 },
      scene: {
        entities: ents(['readers', 'lb', 'api', 'cache', ...shards, 'stream', 'agg'], {
          api: { tags: [{ text: 'chan Click (buffered)', icon: 'go' }] },
          stream: { state: 'new' },
          agg: { state: 'new' },
          cache: { load: 0.4 },
        }),
        links: links(['rl', 'la', 'ac', ...toShards, 'as', 'sg']),
        flows: [
          { route: ['rl', 'la', 'ac'], rate: 3.5, back: true },
          { route: [['a1', 'a2', 'a3']], pick: 'rr', rate: 0.6, back: true },
          { route: ['as', 'sg'], kind: 'msg', rate: 2 },
        ],
      },
      go: {
        code: `func (s *Server) redirect(w http.ResponseWriter, r *http.Request) {
	code := r.PathValue("code")
	url, err := s.links.Lookup(r.Context(), code) // cache, then shard
	if errors.Is(err, ErrNotFound) {
		http.NotFound(w, r)
		return
	} else if err != nil {
		http.Error(w, "try again", http.StatusServiceUnavailable)
		return
	}

	select {
	case s.clicks <- Click{Code: code, At: s.now()}:
	default: // buffer full: lose one count, never delay a redirect
		s.droppedClicks.Add(1)
	}
	w.Header().Set("Cache-Control", "private, max-age=0")
	http.Redirect(w, r, url, http.StatusFound)
}`,
        caption: 'A `select` with `default` makes the send non-blocking. `droppedClicks` is an `atomic.Int64`, so you can alert if counts start going missing.',
        lesson: 'b5-scale-queues-backpressure',
      },
    },
    {
      short: 'Abuse',
      chapter: 'case',
      title: 'Case: a spam script finds us',
      body: [
        'Saturday night, one account creates 40,000 links in an hour, all pointing at a fake bank login page, and mails them out. Short links hide the destination, which is exactly what phishers want.',
        'Limit creation per account and per IP with a token bucket at the edge. Send every new link to a checker that compares its domain with lists of known-bad sites, off the request path. A blocked link is marked in its shard **and deleted from the cache**, then answers `410 Gone`. Without that cache delete, the bad redirect would keep working until it expired.',
        'Check again later, too: a page that was clean at creation can turn malicious a week on. The stakes are shared: if mail filters and browsers put our domain on a blocklist, **every** customer\'s links stop working. Letting unused links expire shrinks what we have to watch.',
      ],
      callout: { kind: 'tip', text: 'For many shorteners the first serious incident is abuse, not load. Plan for it in the design, not after.' },
      changes: ['+ Rate limit on link creation', '+ Async link checker', '+ Block = mark in shard + purge cache', '~ Blocked links answer 410'],
      metrics: { redirects: 8000, p99: 8, dbReads: 600 },
      scene: {
        entities: ents(['readers', 'bot', 'lb', 'api', 'cache', ...shards, 'checker'], {
          bot: { label: 'spam script', state: 'hot', tags: [{ text: '40k links/hour', tone: 'red', icon: 'alert' }] },
          lb: { tags: [{ text: 'limit: 20 links/min', tone: 'amber', icon: 'gauge' }] },
          cache: { load: 0.4, tags: [{ text: 'purge on block', icon: 'refresh' }] },
          checker: { state: 'new' },
        }),
        links: links(['rl', 'bl', 'la', 'ac', ...toShards, 'ak'], { bl: { fail: 0.85 } }),
        flows: [
          { route: ['rl', 'la', 'ac'], rate: 3, back: true },
          { route: ['bl', 'la', 'a2'], kind: 'write', rate: 3 },
          { route: ['ak'], kind: 'msg', rate: 0.6 },
        ],
      },
    },
    {
      short: 'Run it',
      chapter: 'insight',
      title: 'Day two: expiry, failures, alerts',
      predict: {
        question: 'The id range coordinator goes down for an hour. Which requests fail: redirects, new links, or both?',
        hint: 'What does a redirect need from the coordinator? And how long does a block of a million ids last?',
      },
      body: [
        '**Expiry.** The redirect checks `expires_at` on every read and answers `410 Gone` once it passes; cache entries never live longer than the link has left. A nightly job deletes long-expired rows in small batches. Codes are **never reused**: a recycled code would send an old printed flyer to a stranger\'s page.',
        '**Failures, one at a time.** The coordinator down: redirects do not touch it, and each instance keeps creating links from its block (a million ids lasts hours here), so nobody notices. The cache down: shards suddenly see all 8,000 reads a second, so each instance caps its in-flight shard queries and sheds the excess with a fast `503` instead of queueing. A shard primary down: a replica takes over; redirects keep reading replicas meanwhile.',
        '**Alerts on symptoms.** Page someone on redirect p99 and error rate, the promise users feel. Watch cache hit rate (a drop predicts shard overload), dropped click events and links blocked per hour as early warnings.',
      ],
      callout: { kind: 'tip', text: 'Walk every box in the diagram and ask "what if this one dies?". Write down what users see before it happens.' },
      changes: ['+ Expiry checked on read, swept nightly', '+ Codes never reused', '~ Coordinator down: redirects unaffected', '+ Alerts: p99, errors, hit rate, drops'],
      metrics: { redirects: 8000, p99: 8, dbReads: 600 },
      scene: {
        entities: ents(['readers', 'creator', 'lb', 'api', 'idgen', 'cache', ...shards], {
          idgen: { state: 'down', tags: [{ text: 'coordinator down', tone: 'red', icon: 'alert' }] },
          api: { tags: [{ text: 'block: 400k ids left', tone: 'green', icon: 'id' }] },
          cache: { load: 0.4, tags: [{ text: 'TTL ≤ time left', icon: 'timer' }] },
          sh1: { tags: [{ text: '3 copies, 3 zones', icon: 'layers' }] },
        }),
        links: links(['rl', 'cl', 'la', 'ai', 'ac', ...toShards], { ai: { style: 'cut' } }),
        flows: [
          { route: ['rl', 'la', 'ac'], rate: 3.5, back: true },
          { route: [['a1', 'a2', 'a3']], pick: 'rr', rate: 0.6, back: true },
          { route: ['cl', 'la', 'a2'], kind: 'write', rate: 0.5 },
          { route: ['ai'], kind: 'fail', rate: 0.4 },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'The finished design',
      body: [
        'Requirements and numbers first: 150 reads per write and terabytes of tiny rows. Codes come from leased id ranges, scrambled and written in base62, so they never collide. Redirects are `302`s served from a cache that also remembers misses. Links are sharded by hash of the code and replicated across zones, clicks flow through a channel and a stream into per-minute totals, abuse is rate limited and checked off the hot path, and every dependency has a known failure mode that leaves redirects working.',
        'Next, a system where the hard part is deciding *when* to do the work: **Design a News Feed**.',
      ],
      metrics: { redirects: 8000, p99: 8, dbReads: 600 },
      scene: {
        entities: ents(['readers', 'lb', 'api', 'idgen', 'cache', ...shards, 'stream', 'agg'], { cache: { load: 0.4 } }),
        links: links(['rl', 'la', 'ai', 'ac', ...toShards, 'as', 'sg']),
        flows: [
          { route: ['rl', 'la', 'ac'], rate: 3.5, back: true },
          { route: [['a1', 'a2', 'a3']], pick: 'rr', rate: 0.5, back: true },
          { route: ['as', 'sg'], kind: 'msg', rate: 1.5 },
          { route: ['ai'], kind: 'slow', rate: 0.4 },
        ],
      },
    },
  ],
  lessons: ['b8-design-url-shortener', 'b1-est-back-of-envelope', 'b5-cache-invalidation-stampede', 'b4-repl-consistent-hashing', 'b5-scale-queues-backpressure', 'l5-rate-limiting'],
  goTakeaway:
    'A Go shortener is a small `net/http` service: `mux.HandleFunc("GET /{code}", ...)` with `r.PathValue("code")`, a base62 encoder that is a dozen lines over a fixed byte array, and an id block shared by all handler goroutines behind a `sync.Mutex`. The hot path reads a cache, then a shard chosen by hashing the code (`hash/fnv` is enough), and ends in `http.Redirect(w, r, url, http.StatusFound)`. Anything that is not the redirect, like click counting or abuse checks, leaves through a buffered channel with a non-blocking `select`, so a slow consumer can cost you a count but never a user\'s wait.',
  thinking: {
    model: 'A shortener is a huge, read-mostly dictionary with a redirect on top. Protect the redirect path above everything; ids, counts and abuse checks happen beside it, never in front of it.',
    questions: [
      'What is the read-to-write ratio, and how big does the data get over its whole life?',
      'Where do unique codes come from, and who has to coordinate to keep them unique?',
      'Which work must finish before the redirect returns, and which can happen after?',
      'Who may cache the answer: our cache, the browser, or nobody?',
      'How will people abuse this, and how do we take a bad link down everywhere at once?',
      'If each dependency fails in turn, do redirects keep working?',
    ],
    approach: [
      'Write down the must-dos and the may-lag items from the brief before drawing anything.',
      'Estimate peak redirects, peak creates and five-year storage; let the ratio pick the shape.',
      'Choose a code scheme that is unique by construction, then check that it is not guessable.',
      'Put a cache in front of the lookup, including "not found", and choose the status code on purpose.',
      'Move counting and checking off the request path through a buffer, and decide what you drop when it fills.',
      'Walk each box failing in turn and write down what users see.',
    ],
    rulesOfThumb: [
      'At 100+ reads per write, the read path deserves most of your design time.',
      'Prefer ids that are unique by construction over random values you must check, unless codes must be unguessable.',
      'Anything a user is not waiting for leaves the request path through a queue or channel.',
      'Every cached value needs a delete path: blocked and expired links must leave the cache, not just the database.',
    ],
    misconceptions: [
      { myth: 'A hard-to-guess short code keeps a link private.', reality: 'Codes leak through chats, browser history and scraping. Unguessable codes slow enumeration down; only an access check protects private content.' },
      { myth: '301 is the better redirect because it is cheaper.', reality: 'It is cheaper because browsers stop asking you, which also loses click counts, edits, expiry and blocking for those browsers.' },
    ],
    models: ['read-write-ratio', 'estimate-first', 'what-if-it-fails'],
  },
  modelNote: 'A conceptual model: traffic, sizes, hit rates and latencies are illustrative round numbers, packet rates are slowed down so they can be followed, and the domain go.example is a placeholder.',
}
