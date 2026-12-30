import type { SceneEntity, SceneFlow, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type E = Partial<SceneEntity>
const t = (text: string, tone?: SceneTag['tone'], icon?: SceneTag['icon']): SceneTag => ({ text, tone, icon })
const shoppers = (x: E = {}): SceneEntity => ({ kind: 'users', x: -15, y: -2, count: 7, label: 'shoppers', sub: 'phones and browsers', ...x })
const bots = (x: E = {}): SceneEntity => ({ kind: 'users', x: -15, y: 7, count: 10, label: 'botnet', sub: '50k hijacked devices', tags: [t('attacker', 'red', 'bot')], ...x })
const edge = (y: number, name: string, x: E = {}): SceneEntity => ({ kind: 'cdn', x: -6, y, label: `edge PoP ${name}`, sub: 'same anycast IP', ...x })
const lb = (x: E = {}): SceneEntity => ({ kind: 'lb', x: 0, y: 0, label: 'origin LB', sub: '10 Gbps uplink', ...x })
const api = (x: E = {}): SceneEntity => ({ kind: 'server', x: 7, y: 0, label: 'Grocery API', sub: 'Go service, 12 pods', go: 'http.Server', ...x })
const db = (x: E = {}): SceneEntity => ({ kind: 'db', x: 13, y: 0, label: 'catalog + orders db', ...x })
const auth = (x: E = {}): SceneEntity => ({ kind: 'auth', x: 6, y: -7, label: 'login service', sub: 'POST /login', ...x })

const link = (from: string, to: string, extra: Partial<SceneLink> = {}): SceneLink => ({ from, to, ...extra })
const origin = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  la: link('lb', 'api', extra.la),
  ad: link('api', 'db', extra.ad),
})
// With the edge in front: every client reaches the nearest PoP, PoPs forward to the origin.
const edged = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  // each client turns at its own column (shoppers x = -11, bots x = -9) so the six wires never share a stretch
  sA: link('shoppers', 'eA', { via: [[-11, -2], [-11, -8]] }), sB: link('shoppers', 'eB', { via: [[-11, -2], [-11, 0]] }), sC: link('shoppers', 'eC', { via: [[-11, -2], [-11, 8]] }),
  bA: link('bots', 'eA', { via: [[-9, 7], [-9, -8]], ...extra.bA }), bB: link('bots', 'eB', { via: [[-9, 7], [-9, 0]], ...extra.bB }), bC: link('bots', 'eC', { via: [[-9, 7], [-9, 8]], ...extra.bC }),
  Al: link('eA', 'lb'), Bl: link('eB', 'lb'), Cl: link('eC', 'lb'),
  ...origin(extra),
})
const pops = (a: E = {}, b: E = {}, c: E = {}) => ({ eA: edge(-8, 'A', a), eB: edge(0, 'B', b), eC: edge(8, 'C', c) })
// Clean shopper traffic: one flow per PoP so each packet follows a connected path.
const clean = (rate = 0.6, to: string[] = ['la', 'ad']): SceneFlow[] => [
  { route: ['sA', 'Al', ...to], rate, back: true },
  { route: ['sB', 'Bl', ...to], rate, back: true },
  { route: ['sC', 'Cl', ...to], rate, back: true },
]

export const story: Story = {
  id: 'abuse-defence',
  part: 'security',
  title: 'DDoS, Bots & Abuse',
  summary: 'Volumetric floods, layer-7 attacks, credential stuffing and scraping: edge scrubbing, WAFs, bot signals and per-identity limits.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'origin', label: 'Requests at origin', unit: 'rps', good: 'low' },
    { id: 'served', label: 'Real shoppers served', unit: 'pct', good: 'high' },
    { id: 'bad', label: 'Attack share at origin', unit: 'pct', good: 'low' },
    { id: 'cost', label: 'Extra spend per hour', unit: 'usd', good: 'low' },
    { id: 'takeovers', label: 'Accounts taken over', unit: 'count', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'heavy', label: 'flood traffic' },
    { kind: 'slow', label: 'expensive request' },
    { kind: 'poison', label: 'attack request' },
    { kind: 'fail', label: 'dropped or blocked' },
    { kind: 'retry', label: 'challenged' },
    { kind: 'ping', label: 'probe' },
  ],
  goals: [
    { text: 'Three kinds of attack: volumetric, protocol and layer 7', step: 1 },
    { text: 'Anycast edges that absorb and scrub floods', step: 2 },
    { text: 'Why the origin must accept traffic only from the edge', step: 3 },
    { text: 'Cost asymmetry: make attacks expensive for them and cheap for you', step: 5 },
    { text: 'WAF rules and bot signals, applied in graduated steps', step: 7 },
    { text: 'Credential stuffing and per-identity limits', step: 8 },
  ],
  steps: [
    {
      short: 'Friday',
      chapter: 'setup',
      title: 'A normal Friday evening',
      body: [
        'Our grocery app takes orders for weekend delivery. Shoppers hit a load balancer in one region, which spreads requests over twelve Go pods; the pods read the catalog and write orders to a database. Friday evening peaks at about 2,000 requests per second.',
        'Every request costs us something: bandwidth, a goroutine, a database query. Abuse is anyone making us pay that cost for nothing, or for their gain. It comes in very different shapes, and each shape is stopped at a different layer.',
      ],
      metrics: { origin: 2000, served: 99.9, bad: 0, cost: 0, takeovers: 0 },
      scene: {
        entities: { shoppers: shoppers(), lb: lb(), api: api({ load: 0.4 }), db: db({ load: 0.3 }) },
        links: { sl: link('shoppers', 'lb'), ...origin() },
        flows: [{ route: ['sl', 'la', 'ad'], rate: 1.6, back: true }],
      },
    },
    {
      short: 'Flood',
      chapter: 'problem',
      title: 'A flood that never reaches the code',
      body: [
        'At 18:40 traffic jumps to 300 Gbps (an illustrative figure). It is a **reflection attack**: the attacker sends small queries with our IP forged as the source to thousands of open DNS, NTP or memcached servers, and their much larger replies all land on us. Our 10 Gbps uplink is full before a single packet reaches a Go process.',
        'That is a **volumetric** attack: it attacks bandwidth. **Protocol** attacks, such as SYN floods, attack state instead, filling connection tables in load balancers and firewalls with half-open connections. **Layer 7** attacks send real-looking HTTP requests that make the application do expensive work. The first two are lost causes inside your own network; you cannot out-code a full pipe.',
      ],
      callout: { kind: 'warn', text: 'Adding API pods does nothing here. The bottleneck is the link in front of them, and the attacker\'s capacity is far larger than anything one region can buy.' },
      predict: {
        question: 'Would a faster Go handler or ten more API pods help against a 300 Gbps flood?',
        hint: 'Find where the traffic piles up first, before any handler runs.',
      },
      changes: ['+ Reflection flood, 300 Gbps', '~ Uplink full, LB state table full', '~ Real shoppers time out'],
      metrics: { origin: 300, served: 4, bad: 99, cost: 0, takeovers: 0 },
      scene: {
        entities: {
          shoppers: shoppers({ tags: [t('timeouts', 'red', 'clock')] }),
          bots: bots({ label: 'open reflectors', sub: 'DNS, NTP, memcached', tags: [t('spoofed replies', 'red', 'zap')] }),
          lb: lb({ state: 'hot', load: 1, tags: [t('uplink 100%', 'red', 'gauge')] }),
          api: api({ load: 0.05, tags: [t('idle, unreachable', 'amber', 'alert')] }),
          db: db({ load: 0.05 }),
        },
        links: { sl: link('shoppers', 'lb', { fail: 0.9 }), bl: link('bots', 'lb', { label: '300 Gbps' }), ...origin() },
        flows: [{ route: ['bl'], kind: 'heavy', rate: 5 }, { route: ['sl'], kind: 'req', rate: 1.2 }, { route: ['la', 'ad'], rate: 0.3, back: true }],
      },
    },
    {
      short: 'Anycast edge',
      chapter: 'solution',
      title: 'Spread it out and scrub it at the edge',
      body: [
        'Put a CDN or DDoS protection network in front. It announces our address from hundreds of points of presence with **anycast**, so each packet goes to the nearest PoP. A flood from devices all over the world is split across all of them, and each PoP has far more capacity than our uplink.',
        'The PoPs terminate TCP and TLS themselves, so SYN floods and malformed packets die there (SYN cookies, connection limits), and reflected UDP never matches a real HTTP request. Only clean HTTP requests travel on to the origin. That is called **scrubbing**.',
      ],
      callout: { kind: 'insight', text: 'Defence against volume is bought, not built: it comes from someone else\'s much bigger network. Decide on the provider before the attack, not during it.' },
      changes: ['+ Anycast edge, 3 PoPs shown', '+ TCP and TLS end at the edge', '~ Flood absorbed and dropped there'],
      metrics: { origin: 2000, served: 99.8, bad: 0, cost: 0, takeovers: 0 },
      scene: {
        entities: {
          shoppers: shoppers(),
          bots: bots({ label: 'open reflectors', sub: 'DNS, NTP, memcached' }),
          ...pops({ load: 0.5, tags: [t('scrubbing', 'green', 'filter')] }, { load: 0.6, tags: [t('scrubbing', 'green', 'filter')] }, { load: 0.5, tags: [t('scrubbing', 'green', 'filter')] }),
          lb: lb({ load: 0.3 }),
          api: api({ load: 0.4 }),
          db: db({ load: 0.3 }),
        },
        links: edged(),
        flows: [{ route: [['bA', 'bB', 'bC']], pick: 'rr', kind: 'heavy', rate: 4 }, ...clean()],
      },
    },
    {
      short: 'Lock origin',
      chapter: 'technique',
      title: 'Lock the back door: origin only talks to the edge',
      body: [
        'Two days later the attacker finds our origin\'s real IP in an old DNS record and floods it directly, around the edge. An edge only protects you if the origin refuses everything else.',
        'So the origin firewall accepts traffic only from the provider\'s published IP ranges, and the application checks proof that a request came through the edge: a secret header the edge adds, or better, mutual TLS between edge and origin. Then move the origin to fresh addresses that never appear in public DNS.',
      ],
      changes: ['+ Firewall: edge IP ranges only', '+ Origin checks edge secret', '~ Direct path cut'],
      metrics: { origin: 2000, served: 99.8, bad: 0, cost: 0, takeovers: 0 },
      scene: {
        entities: {
          shoppers: shoppers(),
          bots: bots({ tags: [t('found origin IP', 'red', 'search')] }),
          ...pops(),
          lb: lb({ tags: [t('edge IPs only', 'green', 'shield')] }),
          api: api({ load: 0.4, tags: [t('checks edge secret', 'green', 'key')] }),
          db: db({ load: 0.3 }),
        },
        links: { ...edged(), bd: link('bots', 'lb', { via: [[-15, 11], [0, 11]], style: 'cut', fail: 1, label: 'direct' }) },
        flows: [{ route: ['bd'], kind: 'fail', rate: 2 }, ...clean()],
      },
      go: {
        code: `// fromEdge rejects requests that did not come through our edge. The edge adds
// a secret header; the origin firewall also allows only the edge's IP ranges.
func fromEdge(secret []byte, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got := []byte(r.Header.Get("X-Origin-Auth"))
		if subtle.ConstantTimeCompare(got, secret) != 1 {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}`,
        caption: 'Middleware with `crypto/subtle.ConstantTimeCompare` so response timing does not leak the secret. The header name is our own choice; rotate the secret like any other.',
        lesson: 'l7-security-web',
      },
    },
    {
      short: 'Layer 7',
      chapter: 'problem',
      title: 'Requests that look exactly like shoppers',
      body: [
        'The next attack is quieter. The botnet sends 40,000 valid HTTPS requests per second to `/search?q=` with a random word each time. The edge happily forwards them: they are well-formed and every query is different, so none is cached. Each one costs our database a full-text search. Pods autoscale from 12 to 80, the database saturates, and real shoppers wait 9 seconds.',
        'Our per-IP limit of 60 requests a minute does nothing. The botnet has 50,000 addresses, many of them home and mobile connections, and each sends fewer than one request a second.',
      ],
      predict: {
        question: 'Each attacking IP sends under one request per second. Why doesn\'t our 60-per-minute per-IP limit stop this?',
        hint: 'Multiply: how many addresses, and how much does each request cost us?',
      },
      changes: ['+ 40k rps of random searches', '~ Cache hit rate 0%', '~ Pods 12 → 80, db saturated'],
      metrics: { origin: 42000, served: 35, bad: 95, cost: 900, takeovers: 0 },
      scene: {
        entities: {
          shoppers: shoppers({ tags: [t('9 s waits', 'red', 'clock')] }),
          bots: bots({ tags: [t('/search?q=random', 'red', 'search')] }),
          ...pops(),
          lb: lb({ load: 0.8 }),
          api: api({ state: 'hot', load: 0.97, sub: 'autoscaled to 80 pods' }),
          db: db({ state: 'hot', load: 1, tags: [t('full-text scans', 'red', 'database')] }),
        },
        links: edged(),
        flows: [
          { route: ['bA', 'Al', 'la', 'ad'], kind: 'slow', rate: 1.6 },
          { route: ['bB', 'Bl', 'la', 'ad'], kind: 'slow', rate: 1.6 },
          { route: ['bC', 'Cl', 'la', 'ad'], kind: 'slow', rate: 1.6 },
          ...clean(0.3),
        ],
      },
    },
    {
      short: 'Cost',
      chapter: 'technique',
      title: 'Make it cheap for you, expensive for them',
      body: [
        'Layer 7 abuse is an economics problem. A request costs the attacker almost nothing and costs us a query, so flip the ratio. **Cache what you can at the edge**: normalise query strings, drop unknown parameters, and cache popular searches for a minute. **Bound every request**: header and body size limits, timeouts, page size caps. **Shed early**: a fixed number of slots for expensive endpoints, and a fast 503 with `Retry-After` when they are full, rather than queueing until everything is slow.',
        'Also watch autoscaling. Scaling out to absorb an attack turns a denial of service into a large bill, sometimes called *denial of wallet*. Cap the maximum, and alert when scale-out happens without a matching rise in real orders.',
      ],
      callout: { kind: 'tip', text: 'Put the most expensive operations (search, exports, price checks) behind sign-in where you can. An anonymous request should only ever be able to trigger cheap work.' },
      changes: ['+ Edge caches normalised searches', '+ Slots cap concurrent searches', '+ Size limits and timeouts', '~ Autoscale max 30 pods'],
      metrics: { origin: 2600, served: 97, bad: 20, cost: 120, takeovers: 0 },
      scene: {
        entities: {
          shoppers: shoppers(),
          bots: bots(),
          ...pops({ tags: [t('cache: 92% hit', 'green', 'layers')] }, { tags: [t('cache: 92% hit', 'green', 'layers')] }, { tags: [t('cache: 92% hit', 'green', 'layers')] }),
          lb: lb({ load: 0.3 }),
          api: api({ load: 0.55, sub: 'max 30 pods', tags: [t('64 search slots', 'blue', 'gauge'), t('fast 503 when full', 'amber', 'ban')] }),
          db: db({ load: 0.45 }),
        },
        links: edged(),
        flows: [
          { route: [['bA', 'bB', 'bC']], pick: 'rr', kind: 'poison', rate: 3, back: true },
          { route: ['bB', 'Bl', 'la'], kind: 'slow', rate: 0.5 },
          ...clean(),
        ],
      },
      go: {
        code: `var srv = &http.Server{
	Addr:              ":8080",
	Handler:           limitBody(mux, 1<<20), // 1 MiB per request body
	ReadHeaderTimeout: 5 * time.Second,       // drip-feeding clients get cut off
	ReadTimeout:       10 * time.Second,
	WriteTimeout:      15 * time.Second,
	IdleTimeout:       60 * time.Second,
	MaxHeaderBytes:    16 << 10,
}

// searchSlots caps expensive work: past 64 searches at once, shed fast.
var searchSlots = make(chan struct{}, 64)

func limitBody(next http.Handler, n int64) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, n)
		next.ServeHTTP(w, r)
	})
}`,
        caption: 'The zero-value `http.Server` has no timeouts, so slow clients can hold connections forever. Set them, cap header and body sizes, and use a buffered channel as a semaphore: a non-blocking send into `searchSlots` either gets a slot or returns 503 at once.',
        lesson: 'b5-scale-rate-limiting',
      },
    },
    {
      short: 'WAF',
      chapter: 'technique',
      title: 'WAF rules at the edge',
      body: [
        'A **web application firewall** inspects HTTP requests at the edge. **Managed rules** catch known exploit shapes (SQL injection strings, path traversal, attacks on popular frameworks). **Custom rules** encode what you know about your own app: `/search` must have a `q` under 100 characters, `/admin` is only reachable from the office VPN, an emergency rule that challenges one country or network for an hour. **Rate rules** at the edge count by IP, by header or by path before traffic costs you anything.',
        'Roll rules out like code. Start a new rule in *log* or *count* mode, look at what it would have blocked, then switch it to *challenge* or *block*. Keep rules in version control and review them; a typo in a WAF rule is an outage.',
      ],
      callout: { kind: 'warn', text: 'A WAF is a filter, not a fix. It buys time against an exploit; the patch to your code is still needed.' },
      changes: ['+ Managed exploit rules', '+ Custom rules for /search and /admin', '+ Rules start in log mode'],
      metrics: { origin: 2300, served: 99, bad: 10, cost: 60, takeovers: 0 },
      scene: {
        entities: {
          shoppers: shoppers(),
          bots: bots(),
          ...pops({ tags: [t('WAF: block', 'green', 'shield')] }, { tags: [t('WAF: block', 'green', 'shield')] }, { tags: [t('new rule: log only', 'amber', 'eye')] }),
          lb: lb({ load: 0.3 }),
          api: api({ load: 0.45 }),
          db: db({ load: 0.35 }),
        },
        links: edged({ bA: { fail: 0.9 }, bB: { fail: 0.9 } }),
        flows: [
          { route: [['bA', 'bB']], pick: 'rr', kind: 'poison', rate: 2.4 },
          { route: ['bC', 'Cl', 'la'], kind: 'poison', rate: 0.6 },
          ...clean(),
        ],
      },
    },
    {
      short: 'Bot signals',
      chapter: 'technique',
      title: 'Is this a person? Signals, not a verdict',
      body: [
        'No single signal identifies a bot. Edges and bot-management tools combine many: **network** (datacenter or residential, IP and network reputation), **client** (does the TLS and HTTP/2 fingerprint match the browser the User-Agent claims, does a JavaScript or device check pass), and **behaviour** (perfectly regular timing, walking product ids in order, no page loads before an API call, brand-new accounts). The output is a score.',
        'Respond in steps, not with one big block: allow, slow down, challenge, block, or for scrapers serve cached or degraded data. Treat known good bots, such as search engine crawlers, as their operators document, typically by verifying them with reverse DNS rather than trusting the User-Agent.',
        'For **scraping** of prices and catalogue data, the strongest controls are product ones: require an account for bulk views, cap page sizes, give partners an API with keys and quotas, and watch per-account volume.',
      ],
      changes: ['+ Bot score at the edge', '+ Graduated responses', '+ Verified good crawlers allowed'],
      metrics: { origin: 2100, served: 99.5, bad: 4, cost: 40, takeovers: 0 },
      scene: {
        entities: {
          shoppers: shoppers({ tags: [t('score: human', 'green', 'user')] }),
          bots: bots({ tags: [t('score: bot', 'red', 'bot')] }),
          ...pops({ tags: [t('challenge', 'amber', 'shield')] }, { tags: [t('block', 'red', 'ban')] }, { tags: [t('slow down', 'amber', 'hourglass')] }),
          lb: lb({ load: 0.3 }),
          api: api({ load: 0.4 }),
          db: db({ load: 0.3 }),
        },
        links: edged({ bB: { fail: 1 } }),
        flows: [
          { route: ['bA'], kind: 'retry', rate: 1.2, back: true },
          { route: ['bB'], kind: 'fail', rate: 1.2 },
          { route: ['bC'], kind: 'slow', rate: 0.8 },
          ...clean(),
        ],
      },
    },
    {
      short: 'Stuffing',
      chapter: 'case',
      title: 'Case: credential stuffing on the login page',
      body: [
        'Monday brings a different attack. Someone has a list of a few million email and password pairs leaked from other sites, and tries each one on our `/login`. About 1 in 200 works, because people reuse passwords. Requests come from tens of thousands of residential IPs at a few per minute each, so per-IP limits barely notice. By morning 300 accounts have new delivery addresses.',
        'The tell is the shape, not the volume: a login **failure ratio** far above normal, many different emails per device or network, and successful logins from devices never seen before. Defend in layers keyed by identity: limit failures **per account**, per IP, per network prefix and per device fingerprint; check new passwords against known breached passwords (for example with a k-anonymity range service such as Have I Been Pwned\'s Pwned Passwords); offer passkeys or require MFA, and ask for step-up verification on risky logins; email the owner about new-device sign-ins.',
        'Return the same error and similar timing whether the email exists or not, so the login form cannot be used to test which emails have accounts.',
      ],
      callout: { kind: 'insight', text: 'Credential stuffing succeeds with perfectly valid requests. Only identity-aware limits and signals catch it; volume limits alone cannot.' },
      changes: ['+ Login failure ratio alert', '+ Limits per account, IP, prefix, device', '+ Breached-password check', '+ Step-up and new-device emails'],
      metrics: { origin: 2100, served: 99.5, bad: 3, cost: 40, takeovers: 300 },
      scene: {
        entities: {
          shoppers: shoppers(),
          bots: bots({ sub: 'leaked password lists', tags: [t('1 in 200 works', 'red', 'key')] }),
          ...pops(),
          lb: lb({ load: 0.3 }),
          api: api({ load: 0.4 }),
          db: db({ load: 0.3 }),
          auth: auth({ state: 'new', tags: [t('per-account limit', 'green', 'user'), t('step-up on risk', 'amber', 'shield')] }),
        },
        links: { ...edged(), lauth: link('lb', 'auth', { fail: 0.8 }) },
        flows: [
          { route: ['bA', 'Al', 'lauth'], kind: 'poison', rate: 1.2 },
          { route: ['bC', 'Cl', 'lauth'], kind: 'poison', rate: 1.2 },
          ...clean(0.5),
        ],
      },
      go: {
        code: `// limiters holds one token bucket per key: "acct:…", "ip:…", "net:…".
// In production this lives in a shared store with expiry, not one process.
type limiters struct {
	mu sync.Mutex
	m  map[string]*rate.Limiter
}

func (l *limiters) allow(key string, r rate.Limit, burst int) bool {
	l.mu.Lock()
	lim, ok := l.m[key]
	if !ok {
		lim = rate.NewLimiter(r, burst)
		l.m[key] = lim
	}
	l.mu.Unlock()
	return lim.Allow()
}

// allowLogin must pass every layer; any one of them can say no.
func (l *limiters) allowLogin(email string, ip netip.Addr, subnet netip.Prefix) bool {
	return l.allow("acct:"+email, rate.Every(time.Minute), 5) &&
		l.allow("ip:"+ip.String(), rate.Every(time.Second), 20) &&
		l.allow("net:"+subnet.String(), 50, 500)
}`,
        caption: '`golang.org/x/time/rate` token buckets keyed by identity. The per-account bucket stops a slow attack on one account from thousands of IPs; the network-prefix bucket (`netip.Prefix`, such as an IPv4 /24 or IPv6 /64) catches many addresses from one block.',
        lesson: 'l5-rate-limiting',
      },
    },
    {
      short: 'Shared IPs',
      chapter: 'tradeoff',
      title: 'False positives: one IP can be thousands of people',
      body: [
        'Every block is a guess, and guesses hit real people. Mobile carriers put thousands of phones behind one address (carrier-grade NAT); offices, universities and VPNs do the same. An IP block that stops a bot also stops everyone behind it, and a strict challenge loses shoppers who cannot or will not solve it.',
        'So measure the cost of defence as carefully as the attack: checkout conversion by network, challenge solve rates, support tickets that mention "blocked". Prefer limits on accounts, sessions and API keys over limits on IPs. Give partners API keys with their own quotas instead of allowlisting IPs. And make every rule expire or be reviewed, because emergency rules tend to stay forever.',
      ],
      predict: {
        question: 'A rule blocks the IP sending the most failed logins. Who else might that rule block?',
        hint: 'Think about how mobile networks and offices share addresses.',
      },
      changes: ['~ IP blocks → account and session limits', '+ Conversion watched per network', '+ Emergency rules expire'],
      metrics: { origin: 2100, served: 99.7, bad: 3, cost: 40, takeovers: 4 },
      scene: {
        entities: {
          shoppers: shoppers({ label: 'carrier NAT', sub: '1 IP, 4,000 phones', tags: [t('was blocked', 'amber', 'ban')] }),
          bots: bots({ state: 'off' }),
          ...pops({ tags: [t('per-session limit', 'green', 'user')] }, {}, {}),
          lb: lb({ load: 0.3 }),
          api: api({ load: 0.4 }),
          db: db({ load: 0.3 }),
          auth: auth({ tags: [t('per-account limit', 'green', 'user')] }),
        },
        links: { ...edged(), lauth: link('lb', 'auth') },
        flows: [...clean(0.7), { route: ['sA', 'Al', 'lauth'], rate: 0.5, back: true }],
      },
    },
    {
      short: 'Operate',
      chapter: 'insight',
      title: 'Run it: dashboards, runbook, rehearsal',
      body: [
        'Abuse defence is an operational practice. Watch **edge requests next to origin requests** (a gap means the edge is absorbing something), block and challenge counts per rule, 429s per identity, login failure ratio, and cost per hour. Alert on symptoms real users feel, such as checkout errors and latency, not on attack volume alone.',
        'Write a runbook before you need it: who can switch the edge into its strictest mode, which emergency rules exist and are tested, how to reach the provider\'s support, and when to switch back. Rehearse it in a game day with a load test against a staging origin, from outside, through the edge.',
      ],
      changes: ['+ Edge vs origin dashboard', '+ Attack runbook and owners', '+ Game day through the edge'],
      metrics: { origin: 2000, served: 99.9, bad: 2, cost: 15, takeovers: 0 },
      scene: {
        entities: {
          shoppers: shoppers(),
          bots: bots({ state: 'off' }),
          ...pops(),
          lb: lb({ load: 0.3 }),
          api: api({ load: 0.4 }),
          db: db({ load: 0.3 }),
          mon: { kind: 'monitor', x: 6, y: 7, label: 'edge vs origin', sub: 'per-rule counts', state: 'new', tags: [t('runbook linked', 'blue', 'file')] },
        },
        links: { ...edged(), mE: link('mon', 'eC', { style: 'beat', via: [[6, 9], [-6, 9]] }), mL: link('mon', 'lb', { style: 'beat' }) },
        flows: [...clean(0.6), { route: ['mE'], kind: 'ping', rate: 0.5, bounce: true }, { route: ['mL'], kind: 'ping', rate: 0.5, bounce: true }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Match the defence to the layer. Volumetric and protocol floods are absorbed by an anycast edge with far more capacity than you have, and the origin must accept traffic only from that edge. Layer 7 attacks are an economics problem: cache at the edge, bound every request, shed expensive work early and cap autoscaling. WAF rules and bot scores filter at the edge, rolled out in log mode first, with graduated responses. Credential stuffing and scraping need limits keyed by account, session, device and network, plus passkeys or MFA. Measure false positives as seriously as attacks.',
        'The per-identity token buckets used here, and how to share them across many servers, are the story **Rate Limiting**.',
      ],
      metrics: { origin: 2000, served: 99.9, bad: 2, cost: 15, takeovers: 0 },
      scene: {
        entities: {
          shoppers: shoppers(),
          bots: bots({ tags: [t('absorbed at edge', 'gray', 'shield')] }),
          ...pops({ tags: [t('WAF + bot score', 'green', 'shield')] }, { tags: [t('anycast', 'green', 'globe')] }, { tags: [t('cache', 'green', 'layers')] }),
          lb: lb({ tags: [t('edge IPs only', 'green', 'lock')] }),
          api: api({ load: 0.4, tags: [t('bounded work', 'green', 'gauge')] }),
          db: db({ load: 0.3 }),
          auth: auth({ tags: [t('per-identity limits', 'green', 'user')] }),
        },
        links: edged({ bA: { fail: 1 }, bB: { fail: 1 }, bC: { fail: 1 } }),
        flows: [{ route: [['bA', 'bB', 'bC']], pick: 'rr', kind: 'fail', rate: 2 }, ...clean()],
      },
    },
  ],
  lessons: ['b5-scale-rate-limiting', 'b8-design-rate-limiter', 'l5-rate-limiting', 'b5-cache-cdn-http', 'b7-sec-owasp-api', 'l7-security-web'],
  goTakeaway:
    'A Go service cannot stop a flood, but it can refuse to be cheap to abuse. Set every `http.Server` timeout and `MaxHeaderBytes`, wrap bodies with `http.MaxBytesReader`, and guard expensive handlers with a buffered-channel semaphore that sheds with a fast 503. Check that requests came through the edge with `crypto/subtle.ConstantTimeCompare` or mutual TLS. Key `golang.org/x/time/rate` limiters by account, session and `netip.Prefix`, not only by IP, and keep them in a shared store when you run more than one replica.',
  modelNote: 'A conceptual model: traffic volumes, costs and takeover counts are illustrative, the edge is drawn as three PoPs instead of hundreds, and real bot-management products combine many more signals than shown.',
  thinking: {
    model:
      'Every attack spends the attacker\'s resources to consume yours. Find which resource is being consumed (bandwidth, connection state, CPU and queries, or trust in a login) and defend at the layer that owns it, as early and as cheaply as possible.',
    questions: [
      'Which resource is the attack consuming: bandwidth, connection state, application work, or accounts?',
      'Where is the first place we could tell good traffic from bad, and how cheap is it to drop there?',
      'What does one attack request cost them, and what does it cost us?',
      'What identity can we key limits on: IP, network, device, session, account or API key?',
      'Who else gets hurt by this rule: shared IPs, real users who fail challenges, partners?',
      'How will we see the attack, and who is allowed to turn on the strict mode?',
    ],
    approach: [
      'Classify the attack by layer: volumetric, protocol, or application.',
      'For volume and protocol floods, rely on an anycast edge and lock the origin to it.',
      'For layer 7, make each request cheap: edge caching, bounded work, early shedding, capped autoscaling.',
      'Add identity-aware limits and signals for logins, sign-ups and scraping, with graduated responses.',
      'Roll every rule out in log mode, measure false positives, and keep a rehearsed runbook.',
    ],
    rulesOfThumb: [
      'You cannot out-scale a botnet in your own region; buy capacity from an edge network.',
      'An edge you can route around is no protection: allow only edge traffic at the origin.',
      'Anonymous requests should only reach cheap work; put expensive work behind sign-in or a cache.',
      'Limit by identity before IP; IP limits are coarse because many people share one address.',
    ],
    misconceptions: [
      { myth: 'Autoscaling protects us from DDoS.', reality: 'It can absorb small layer 7 bursts, but it turns a big attack into a big bill and does nothing for a full uplink. Cap it and defend at the edge.' },
      { myth: 'A per-IP rate limit stops bots.', reality: 'Botnets spread requests over tens of thousands of residential addresses, so each IP stays under any sane limit. Identity, behaviour and cost controls matter more.' },
    ],
    models: ['think-like-an-attacker', 'find-the-bottleneck', 'name-the-tradeoff'],
  },
}
