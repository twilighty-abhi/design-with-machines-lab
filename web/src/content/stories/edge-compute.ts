import type { SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// An online bookshop: a Go API and its Postgres primary in Virginia, shoppers in Sydney,
// and a CDN point of presence (PoP) in Sydney that can run small functions.
// Positions are in screen units (sx right, sy down); `at` turns them into board x/y.
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })
const syd = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', ...at(-26, -2), count: 6, label: 'Sydney shoppers', ...extra,
})
const pop = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'cdn', ...at(-12, -2), label: 'Edge Sydney', sub: 'CDN PoP', load: 0.3, ...extra,
})
const fn = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'function', ...at(-12, 20), label: 'Edge function', sub: 'runs inside the PoP', load: 0.25, ...extra,
})
const origin = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', ...at(12, -2), label: 'Origin', sub: 'Virginia · Go API', go: 'http.Server', load, ...extra,
})
const db = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', ...at(26, 10), label: 'Postgres primary', sub: 'Virginia', load: 0.35, ...extra,
})
const kv = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'kv', ...at(4, 22), label: 'Edge KV', sub: 'replicated, read-only', ...extra,
})

const L: Record<string, SceneLink> = {
  u: { from: 'syd', to: 'pop' },
  pf: { from: 'pop', to: 'fn' },
  po: { from: 'pop', to: 'origin', label: '≈ 200 ms RTT' },
  od: { from: 'origin', to: 'db' },
  fk: { from: 'fn', to: 'kv' },
  kr: { from: 'origin', to: 'kv', style: 'dashed', label: 'publish', via: [[-9, 5]] },
}
const links = (...ids: string[]): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, L[id]]))

/** Decided at the edge (fast) versus forwarded to Virginia (slow). */
const split = (edge: number, toOrigin: number, edgeKind: SceneFlow['kind'] = 'req'): SceneFlow[] => [
  { route: ['u', 'pf'], rate: edge, kind: edgeKind, back: true },
  { route: ['u', 'po', 'od'], rate: toOrigin, kind: 'slow', back: true },
]

/** The common scene once edge functions exist. */
const base = (originLoad: number, f: Partial<SceneEntity> = {}, flows: SceneFlow[] = split(1.6, 0.6)) => ({
  entities: { syd: syd(), pop: pop(), fn: fn(f), origin: origin(originLoad), db: db() },
  links: links('u', 'pf', 'po', 'od'),
  flows,
})

export const story: Story = {
  id: 'edge-compute',
  part: 'scaling',
  title: 'Edge Compute',
  summary: 'Run small pieces of logic in the CDN, near users: what fits at the edge, what must stay at the origin, and why data locality decides.',
  minutes: 9,
  level: 'intermediate',
  metrics: [
    { id: 'ttfb', label: 'Sydney time to first byte', unit: 'ms', good: 'low' },
    { id: 'edge', label: 'Answered at the edge', unit: 'pct', good: 'high' },
    { id: 'origin', label: 'Origin requests', unit: 'rps', good: 'low' },
    { id: 'err', label: 'Error rate', unit: 'pct', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'slow', label: 'trip to Virginia' },
    { kind: 'mine', label: 'variant B' },
    { kind: 'fail', label: 'rejected / error' },
    { kind: 'write', label: 'config or deploy push' },
  ],
  goals: [
    { text: 'Why small decisions still cost a full round trip to the origin', step: 0 },
    { text: 'What an edge function is and where it runs', step: 1 },
    { text: 'Auth checks, redirects, A/B bucketing and cookie personalisation at the edge', step: 3 },
    { text: 'Why data locality decides what can move to the edge', step: 6 },
    { text: 'Runtime limits, cost and global blast radius', step: 8 },
    { text: 'Making the origin trust only the edge', step: 10 },
  ],
  steps: [
    {
      short: 'Small decisions',
      chapter: 'problem',
      title: 'Tiny decisions, long trips',
      body: [
        'Our bookshop already serves images, scripts and styles from a CDN (see **Content Delivery**). But every page still asks Virginia a few small questions first. Is this shopper signed in? Should `/book?id=42` redirect to `/books/dune`? Which checkout design is this visitor testing? Which currency?',
        'Each answer is a few lines of logic and a few bytes of state. Yet each one costs a round trip of about 200 ms from Sydney, and the HTML cannot start until it comes back.',
      ],
      callout: { kind: 'insight', text: 'The latency is not in the work. It is in the distance between the shopper and the place that is allowed to decide.' },
      metrics: { ttfb: 520, edge: 60, origin: 4000, err: 0.1 },
      scene: {
        entities: {
          syd: syd(),
          pop: pop({ tags: [{ text: 'static: cached', tone: 'green', icon: 'check' }] }),
          origin: origin(0.7, { tags: [{ text: 'every decision', tone: 'amber', icon: 'globe' }] }),
          db: db(),
        },
        links: links('u', 'po', 'od'),
        flows: [
          { route: ['u'], rate: 1.4, back: true },
          { route: ['u', 'po', 'od'], rate: 1.2, kind: 'slow', back: true },
        ],
      },
    },
    {
      short: 'Edge functions',
      chapter: 'solution',
      title: 'Run a little code inside the CDN',
      body: [
        'Many CDNs let you deploy small functions that run in every PoP, on the request path. A function can run before the cache lookup (to redirect, reject or rewrite the request) or after it (to adjust the response).',
        'To start fast in hundreds of cities, edge runtimes are usually lightweight sandboxes such as JavaScript isolates or WebAssembly, not full containers. That buys millisecond startup and costs you a smaller toolbox: tight CPU and memory limits and a restricted set of APIs. The exact limits differ by provider, so read yours before you design around them.',
      ],
      callout: { kind: 'tip', text: 'Think of an edge function as middleware that happens to run 200 ms closer to the user. Anything that is not middleware-shaped is a warning sign.' },
      changes: ['+ Edge function in every PoP', '~ Some decisions answered in Sydney', '~ Origin 4k → 2.6k req/s'],
      metrics: { ttfb: 320, edge: 70, origin: 2600, err: 0.1 },
      scene: base(0.5, { state: 'new' }, split(1.2, 0.9)),
    },
    {
      short: 'Redirects',
      chapter: 'technique',
      title: 'Redirects that never leave Sydney',
      body: [
        'We renamed our URLs last year. Old links from blogs and search results still arrive as `/book?id=42`, and the origin answers each one with a `301` after a database lookup.',
        'A redirect table of a few thousand rows is static data. Ship it with the function and answer the `301` in the PoP. The shopper saves a full round trip before the real page even starts.',
      ],
      callout: { kind: 'tip', text: 'Keep the table small and versioned with the deploy. A redirect map that needs a database query per request belongs at the origin.' },
      changes: ['+ Redirect table bundled with the function', '~ 301s answered at the edge', '~ Origin 2.6k → 2.3k req/s'],
      metrics: { ttfb: 290, edge: 74, origin: 2300, err: 0.1 },
      scene: base(0.45, { tags: [{ text: '301 table', icon: 'list' }] }, split(1.4, 0.8)),
    },
    {
      short: 'Auth check',
      chapter: 'technique',
      predict: {
        question: 'An admin bans a shopper. Their signed session cookie is still valid for 15 minutes. Does the edge let their next request through?',
        hint: 'What does the edge have to look at, and what would it need to know about the ban?',
      },
      title: 'Check the signature, not the account',
      body: [
        'Bots hammer `/account` with no cookie or a forged one. The edge can verify a **signed** session token by itself: check the signature and the expiry, and reject on failure. Junk never crosses the ocean. With an asymmetric token (for example a JWT signed with ES256) the PoPs hold only the public key, so a leaked edge config cannot mint sessions.',
        'What the edge cannot know is anything that lives in the database. A ban, a revoked session or a changed role is state in Virginia. So the edge does **authentication** (is this token genuine and unexpired?), and the origin still does **authorisation** (may this user do this?) and revocation checks. Short token lifetimes keep that gap small.',
      ],
      callout: { kind: 'warn', text: 'An edge auth check is a filter, not the lock. The origin must still check every request it serves.' },
      changes: ['+ Signed cookie verified at the edge', '+ Forged and expired tokens rejected in Sydney', '~ Origin 2.3k → 1.9k req/s'],
      metrics: { ttfb: 250, edge: 78, origin: 1900, err: 0.1 },
      scene: {
        entities: {
          syd: syd(),
          bots: { kind: 'users', ...at(-26, 14), count: 4, label: 'Credential bots', tags: [{ text: 'forged cookies', tone: 'red', icon: 'bug' }] },
          pop: pop(),
          fn: fn({ tags: [{ text: 'verify signature', icon: 'key' }] }),
          origin: origin(0.4, { tags: [{ text: 'authorise + revoke', icon: 'shield' }] }),
          db: db(),
        },
        links: { ...links('u', 'pf', 'po', 'od'), b: { from: 'bots', to: 'pop' } },
        flows: [
          ...split(1.4, 0.7),
          { route: ['b', 'pf'], rate: 1, kind: 'fail' },
        ],
      },
      go: {
        code: `// verify checks a cookie shaped "<user>.<expiryUnix>.<base64 MAC>".
func verify(secret []byte, cookie string, now time.Time) (string, bool) {
	parts := strings.Split(cookie, ".")
	if len(parts) != 3 {
		return "", false
	}
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(parts[0] + "." + parts[1]))
	got, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || !hmac.Equal(got, mac.Sum(nil)) {
		return "", false
	}
	exp, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil || now.Unix() >= exp {
		return "", false
	}
	return parts[0], true
}`,
        caption: 'A stateless check: a secret, the cookie and the clock, nothing else. That is exactly what fits at the edge (where it is often written in JavaScript or compiled to WebAssembly); the same Go runs at the origin. `hmac.Equal` compares in constant time.',
        lesson: 'l5-sessions',
      },
    },
    {
      short: 'A/B buckets',
      chapter: 'technique',
      predict: {
        question: 'Why hash the visitor ID to pick a variant, instead of rolling a random number on each request?',
        hint: 'The same visitor may hit Sydney today and Singapore tomorrow.',
      },
      title: 'The same variant, in every city, every time',
      body: [
        'We are testing a new checkout on 10% of visitors. If each PoP rolled dice per request, one shopper would flip between designs and the experiment data would be noise.',
        'Instead, hash a stable visitor ID from a cookie together with the experiment name, and take the result modulo 100. Every PoP computes the same answer with no shared state. Then rewrite the path to `/b/checkout` or `/a/checkout`. Each variant is a normal cacheable page: two cache entries instead of one per visitor, and the origin is not involved at all.',
      ],
      callout: { kind: 'insight', text: 'Deterministic hashing is how you get consistency without coordination: everyone runs the same function on the same input.' },
      changes: ['+ Visitor bucketed by hash at the edge', '~ Path rewritten per variant, both cached', '~ Origin 1.9k → 1.2k req/s'],
      metrics: { ttfb: 170, edge: 86, origin: 1200, err: 0.1 },
      scene: base(
        0.3,
        { tags: [{ text: 'hash(visitor) % 100', icon: 'split' }] },
        [
          { route: ['u', 'pf'], rate: 1.8, pattern: ['req', 'req', 'mine'], back: true },
          { route: ['u', 'po', 'od'], rate: 0.5, kind: 'slow', back: true },
        ],
      ),
      go: {
        code: `func abTest(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("visitor")
		if err != nil {
			next.ServeHTTP(w, r) // no stable ID yet: show the control
			return
		}
		h := fnv.New32a()
		h.Write([]byte("checkout-v2:" + c.Value))
		variant := "/a"
		if h.Sum32()%100 < 10 { // 10% get the new checkout
			variant = "/b"
		}
		r.URL.Path = variant + r.URL.Path // the variant becomes part of the cache key
		next.ServeHTTP(w, r)
	})
}`,
        caption: 'Bucketing is a pure function of the visitor ID and the experiment name, so every PoP (and the origin, for analytics) agrees. Salting with the experiment name keeps buckets independent across experiments.',
        lesson: 'l5-middleware-essentials',
      },
    },
    {
      short: 'Personalise',
      chapter: 'technique',
      title: 'Personalise from what the request already carries',
      body: [
        'Currency, language and the "free shipping to Australia" banner depend only on facts in the request: the country the CDN derived from the client IP, the `Accept-Language` header, and a preferences cookie. The function reads them and picks one of a handful of pre-rendered variants.',
        'The rule is **bounded inputs**. A key built from country and language has maybe a few hundred combinations, so the cache still works. A key built from the user ID has one entry per user, which is no cache at all, and anything genuinely per-user (cart, order history) must come from the origin anyway.',
      ],
      callout: { kind: 'warn', text: 'IP-derived country is a guess: VPNs, travellers and mobile carriers get it wrong. Let a cookie or an explicit choice override it, and never use it for anything legal or security-sensitive.' },
      changes: ['+ Country, language and currency chosen at the edge', '~ Cache key: path + country + language', '~ Origin 1.2k → 800 req/s'],
      metrics: { ttfb: 130, edge: 90, origin: 800, err: 0.1 },
      scene: base(0.22, { tags: [{ text: 'country · lang', icon: 'globe' }] }, split(2, 0.4)),
    },
    {
      short: 'Far data',
      chapter: 'problem',
      predict: {
        question: 'A teammate moves the stock-and-cart page into the edge function. It runs three sequential queries against the database in Virginia. Is the page faster or slower than before?',
        hint: 'Count the ocean crossings, and remember the origin sits next to the database.',
      },
      title: 'The function moved; the data did not',
      body: [
        'Encouraged, a teammate ports the cart page to the edge. It reads the cart, then stock for each line, then shipping options: three sequential queries. From the origin each query took about 1 ms. From Sydney each one crosses the Pacific, so the page now spends around 600 ms just waiting on the network, plus a fresh TLS connection because the edge runtime cannot keep a pool of database connections open.',
        'This is the core rule of edge compute: **code is cheap to move, data is not.** A request that needs the primary database is fastest next to the primary database. Moving the code only moved the round trips to a worse place.',
      ],
      callout: { kind: 'insight', text: 'Count round trips to the data, not lines of code. One trip from far away beats three, and zero beats one.' },
      changes: ['~ Cart page moved to the edge function', '− 3 cross-ocean queries per page', '~ Sydney TTFB 130 → 760 ms on cart pages'],
      metrics: { ttfb: 760, edge: 90, origin: 800, err: 0.1 },
      scene: {
        entities: {
          syd: syd(),
          pop: pop(),
          fn: fn({ state: 'slow', tags: [{ text: '3 × 200 ms', tone: 'amber', icon: 'clock' }, { text: 'no conn pool', tone: 'amber' }] }),
          origin: origin(0.2),
          db: db({ tags: [{ text: 'far from Sydney', tone: 'amber', icon: 'globe' }] }),
        },
        links: { ...links('u', 'pf', 'po', 'od'), fd: { from: 'fn', to: 'db', label: 'query × 3' } },
        flows: [
          { route: ['u', 'pf'], rate: 1.4, back: true },
          { route: ['u', 'pf', 'fd'], rate: 0.9, kind: 'slow', back: true, speed: 0.6 },
        ],
      },
    },
    {
      short: 'Data nearby',
      chapter: 'solution',
      title: 'Bring read-mostly data to the edge; keep writes home',
      body: [
        'We split the cart page by what its data is like. Writes and anything that must be exact (cart contents, the final stock check at checkout) go back to the origin in **one** request, where the Go handler runs its queries 1 ms from Postgres.',
        'Read-mostly, slightly-stale-is-fine data goes to an **edge key-value store**: feature flags, the redirect table, a "low stock" hint per book. The origin publishes changes and the provider replicates them to every PoP. These stores are typically eventually consistent: a write can take seconds or longer to appear everywhere, so never use one for anything that needs read-your-writes.',
      ],
      callout: { kind: 'tip', text: 'Ask of each piece of data: who writes it, how often, and how stale may a reader see it? Rare writes plus tolerant readers can live at the edge. Everything else stays with the primary.' },
      changes: ['+ Edge KV for flags, redirects, stock hints', '~ Cart reads and writes: one trip to origin', '~ Sydney TTFB 760 → 140 ms'],
      metrics: { ttfb: 140, edge: 88, origin: 850, err: 0.1 },
      scene: {
        entities: {
          syd: syd(),
          pop: pop(),
          fn: fn({ tags: [{ text: 'reads edge KV', icon: 'database' }] }),
          origin: origin(0.24, { tags: [{ text: 'cart + checkout', icon: 'lock' }] }),
          db: db(),
          kv: kv({ state: 'new', tags: [{ text: 'eventually consistent', tone: 'amber', icon: 'clock' }] }),
        },
        links: links('u', 'pf', 'po', 'od', 'fk', 'kr'),
        flows: [
          { route: ['u', 'pf', 'fk'], rate: 1.6, back: true },
          { route: ['u', 'po', 'od'], rate: 0.5, kind: 'slow', back: true },
          { route: ['kr'], rate: 0.3, kind: 'write' },
        ],
      },
    },
    {
      short: 'Limits',
      chapter: 'tradeoff',
      title: 'What the edge costs you',
      body: [
        '**Runtime limits.** Per-request CPU time and memory are capped, some APIs (raw TCP, long-lived connection pools, background goroutine-style work) may be missing, and large dependencies may not fit the bundle size limit. Heavy rendering, image processing or ML inference usually belong in a region, not a PoP.',
        '**Money and operations.** Edge functions are often billed per invocation, and a function on every request runs on *every* request, including cache hits that used to cost almost nothing. Logs and traces now come from hundreds of locations, local testing needs the provider\'s emulator, and the APIs are not portable between vendors, so moving off a CDN later means rewriting this code.',
      ],
      callout: { kind: 'tip', text: 'Route functions narrowly: attach them only to the paths that need them, so static files keep their near-free cache hits.' },
      changes: ['~ Function attached to /account, /checkout, /books/* only', '~ Edge invocations −60%'],
      metrics: { ttfb: 140, edge: 88, origin: 850, err: 0.1 },
      scene: {
        entities: {
          syd: syd(),
          pop: pop(),
          fn: fn({ tags: [{ text: 'CPU + memory caps', tone: 'amber', icon: 'gauge' }, { text: 'billed per call', tone: 'amber', icon: 'trend' }] }),
          origin: origin(0.24),
          db: db(),
          kv: kv(),
        },
        links: links('u', 'pf', 'po', 'od', 'fk', 'kr'),
        flows: [
          { route: ['u'], rate: 1.2, back: true },
          { route: ['u', 'pf', 'fk'], rate: 0.9, back: true },
          { route: ['u', 'po', 'od'], rate: 0.5, kind: 'slow', back: true },
        ],
      },
    },
    {
      short: 'Global bug',
      chapter: 'case',
      title: 'Case: one bad deploy, every city at once',
      body: [
        'Version 42 of the function throws when the `visitor` cookie is malformed. Edge deploys propagate worldwide in seconds, so within a minute every PoP returns errors for a slice of traffic. The origin dashboards look perfect, because those requests never reach the origin.',
        'What saves us: an alert on the **edge** error rate per PoP and per function version, and an instant rollback to v41. What would have prevented it: a staged rollout (a few percent of traffic or a few PoPs first), and a decision per function about failure. A/B bucketing should **fail open** to the control variant; an auth check must **fail closed**.',
      ],
      callout: { kind: 'warn', text: 'The edge is the widest blast radius you own. Treat its deploys with at least the care of a database migration: staged, watched, and one click to undo.' },
      changes: ['+ Function v42 deployed globally', '− Malformed cookie → exception', '~ Error rate 0.1% → 18%', '+ Rollback to v41, staged rollouts from now on'],
      metrics: { ttfb: 140, edge: 72, origin: 850, err: 18 },
      scene: {
        entities: {
          syd: syd(),
          pop: pop(),
          fn: fn({ state: 'hot', tags: [{ text: 'v42: throws', tone: 'red', icon: 'bug' }] }),
          ci: { kind: 'ci', ...at(-26, 30), label: 'Edge deploy', sub: 'all PoPs in seconds', tags: [{ text: 'rollback → v41', icon: 'undo' }] },
          origin: origin(0.24, { tags: [{ text: 'looks healthy', tone: 'green', icon: 'check' }] }),
          db: db(),
          mon: { kind: 'monitor', ...at(20, 26), label: 'Edge metrics', sub: 'errors by PoP + version', tags: [{ text: 'alert', tone: 'red', icon: 'alert' }] },
        },
        links: { ...links('u', 'pf', 'po', 'od'), cf: { from: 'ci', to: 'fn', style: 'dashed', label: 'global deploy' }, fm: { from: 'fn', to: 'mon', style: 'dashed' } },
        flows: [
          { route: ['u', 'pf'], rate: 1.6, pattern: ['req', 'fail', 'req', 'fail'] },
          { route: ['u', 'po', 'od'], rate: 0.5, kind: 'slow', back: true },
          { route: ['cf'], rate: 0.3, kind: 'write' },
          { route: ['fm'], rate: 0.6, kind: 'fail' },
        ],
      },
    },
    {
      short: 'Trust',
      chapter: 'case',
      predict: {
        question: 'The edge adds an `X-Edge-User: 812` header after checking the cookie, and the origin trusts it. What can an attacker who finds the origin\'s IP do?',
      },
      title: 'Case: a header anyone can type',
      body: [
        'To spare the origin a second check, the edge forwards the verified user ID in a header. An attacker finds the origin\'s public IP, skips the CDN and sends `X-Edge-User: 1` themselves. The origin happily serves user 1\'s account.',
        'Fix both halves. The edge **strips** any incoming copy of its own headers before adding them. The origin accepts that header only with proof it came from the edge: an HMAC over the value and a timestamp with a shared key, or mutual TLS between CDN and origin. And the origin should not accept traffic from anywhere but the CDN in the first place.',
      ],
      callout: { kind: 'warn', text: 'A header is just text the client can set. It means something only if the origin can prove who set it.' },
      changes: ['+ Edge strips and re-signs X-Edge-User', '+ Origin verifies signature and freshness', '− Direct requests with forged headers'],
      metrics: { ttfb: 140, edge: 88, origin: 850, err: 0.1 },
      scene: {
        entities: {
          syd: syd(),
          pop: pop(),
          fn: fn({ tags: [{ text: 'strip + sign header', icon: 'key' }] }),
          origin: origin(0.24, { tags: [{ text: 'verifies edge sig', tone: 'green', icon: 'shield' }] }),
          db: db(),
          attacker: { kind: 'user', ...at(26, -14), label: 'Attacker', sub: 'found the origin IP', tags: [{ text: 'forged header', tone: 'red', icon: 'bug' }] },
        },
        links: { ...links('u', 'pf', 'po', 'od'), ao: { from: 'attacker', to: 'origin', fail: 1, label: 'direct hit' } },
        flows: [
          ...split(1.6, 0.5),
          { route: ['ao'], rate: 0.6, kind: 'fail' },
        ],
      },
      go: {
        code: `// fromEdge trusts X-Edge-User only if the edge signed it recently.
func fromEdge(key []byte, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, ts := r.Header.Get("X-Edge-User"), r.Header.Get("X-Edge-Time")
		sig, err := hex.DecodeString(r.Header.Get("X-Edge-Sig"))
		mac := hmac.New(sha256.New, key)
		mac.Write([]byte(user + "|" + ts))
		sent, perr := strconv.ParseInt(ts, 10, 64)
		fresh := perr == nil && time.Since(time.Unix(sent, 0)).Abs() < 30*time.Second
		if err != nil || !fresh || !hmac.Equal(sig, mac.Sum(nil)) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		ctx := context.WithValue(r.Context(), userKey{}, user)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}`,
        caption: 'The origin treats edge-asserted identity like any other input: verify it. The timestamp limits replay of a captured header; mutual TLS between CDN and origin is the stronger alternative if your provider supports it.',
        lesson: 'l5-authn-middleware',
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Edge functions run small, middleware-shaped logic in the PoP: redirects from a bundled table, signature and expiry checks on signed cookies, deterministic A/B bucketing, and personalisation from bounded request facts like country and language. Anything that needs the primary database stays at the origin, because code moves easily and data does not; read-mostly data can follow it into an eventually consistent edge store. Route functions narrowly, watch edge error rates per version, roll out in stages, decide fail-open or fail-closed per function, and make the origin verify everything the edge tells it.',
        'When the data itself has to live closer to users, the answer is no longer a function but a second region, which is the story **Going Multi-region**.',
      ],
      metrics: { ttfb: 140, edge: 88, origin: 850, err: 0.1 },
      scene: {
        entities: {
          syd: syd(),
          pop: pop(),
          fn: fn(),
          origin: origin(0.24),
          db: db(),
          kv: kv(),
        },
        links: links('u', 'pf', 'po', 'od', 'fk', 'kr'),
        flows: [
          { route: ['u'], rate: 1, back: true },
          { route: ['u', 'pf', 'fk'], rate: 1.2, back: true },
          { route: ['u', 'po', 'od'], rate: 0.5, kind: 'slow', back: true },
          { route: ['kr'], rate: 0.25, kind: 'write' },
        ],
      },
    },
  ],
  lessons: ['b5-cache-cdn-http', 'l5-sessions', 'b7-sec-sessions-jwt', 'b6-cloud-compute', 'b7-sec-tls-mtls', 'b5-lb-affinity-global'],
  goTakeaway:
    'Most edge logic is Go middleware in disguise, which makes Go a good place to design and test it even when the edge runtime itself runs JavaScript or WebAssembly. Write each piece as a pure function of the request (`func(r *http.Request) decision`) with no database handle: verify cookies with `crypto/hmac` and `hmac.Equal`, bucket visitors with `hash/fnv` over a stable ID plus the experiment name, and pick variants from bounded inputs. Table-test those functions, then port or compile them to the edge. On the origin, keep the same checks behind middleware and treat every edge-supplied header as untrusted input until a signature or mutual TLS proves otherwise.',
  modelNote: 'A conceptual model: one Sydney PoP stands in for hundreds, round-trip times, request rates and error rates are illustrative, edge runtime limits vary by provider, and packets are slowed so they can be followed.',
  thinking: {
    model: 'An edge function is middleware that runs next to the user instead of next to the data. It wins exactly when the decision needs only what the request carries plus small, rarely changing data; the moment it needs the primary database, distance to the data decides, and the origin wins.',
    questions: [
      'What does this decision need to read: only the request, static config, or live database state?',
      'How many round trips to the data does the request make, and from where?',
      'How stale may the data be, and who writes it, how often?',
      'If this function breaks, does it fail open or fail closed, and in how many cities at once?',
      'What does the origin still have to verify, assuming someone bypasses the edge?',
    ],
    approach: [
      'List the small decisions each page makes before it can render, and the state each one reads.',
      'Move only the stateless or static-data ones (redirects, signature checks, bucketing, locale) to the edge.',
      'For data the edge needs, decide its staleness budget; publish read-mostly data to an edge store and keep writes at the primary.',
      'Attach functions to the narrowest set of paths, roll them out in stages, and alert on edge errors per PoP and version.',
      'Keep authorisation at the origin and make it verify anything the edge asserts.',
    ],
    rulesOfThumb: [
      'If it would be a database query at the origin, it is a cross-ocean query at the edge.',
      'Bounded inputs only in a cache key: country and language, yes; user ID, no.',
      'Authentication filters can live at the edge; authorisation and revocation live with the data.',
      'Personalisation that needs the user\'s own records is per-user work: do it at the origin or in the browser.',
    ],
    misconceptions: [
      { myth: 'Moving code to the edge always makes it faster.', reality: 'Only if the data it needs is there too. Code that queries a faraway database gets slower, because every query now crosses the ocean.' },
      { myth: 'If the edge checked the token, the origin can trust the request.', reality: 'Attackers can skip the CDN and forge headers. The origin must verify edge-asserted facts and still authorise every action.' },
    ],
    models: ['first-principles-physics', 'where-is-the-state', 'blast-radius'],
  },
}
