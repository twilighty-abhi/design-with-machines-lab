import type { SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A recipe site with one origin in Frankfurt and readers on other continents.
const usp = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: -1.5, y: -15.5, count: 6, label: 'São Paulo readers', ...extra,
})
const usg = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: 15.5, y: 1.5, count: 6, label: 'Singapore readers', ...extra,
})
const origin = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: -5.5, y: 13.5, label: 'Origin', sub: 'Frankfurt · Go API', go: 'http.Server', load, ...extra,
})
const edge = (x: number, label: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'cdn', x: x * 0.65, y: x * 0.65, label, sub: 'CDN edge', load: 0.3, ...extra,
})
const shield = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'cdn', x: -4, y: 4, label: 'Origin shield', sub: 'mid-tier cache', load: 0.25, ...extra,
})

const edgeLinks = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  u1: { from: 'usp', to: 'esp', ...extra.u1 },
  u2: { from: 'usg', to: 'esg', ...extra.u2 },
  o1: { from: 'esp', to: 'origin', ...extra.o1 },
  o2: { from: 'esg', to: 'origin', ...extra.o2 },
})

/** Hits stop at the edge; misses continue to the origin. */
const served = (hit1: number, miss1: number, hit2 = hit1, miss2 = miss1): SceneFlow[] => [
  { route: ['u1'], rate: hit1, back: true },
  { route: ['u1', 'o1'], rate: miss1, kind: 'slow', back: true },
  { route: ['u2'], rate: hit2, back: true },
  { route: ['u2', 'o2'], rate: miss2, kind: 'slow', back: true },
]

const withEdges = (
  originLoad: number,
  sp: Partial<SceneEntity> = {},
  sg: Partial<SceneEntity> = {},
  flows: SceneFlow[] = served(2.4, 0.4),
) => ({
  entities: { usp: usp(), usg: usg(), esp: edge(-7, 'Edge São Paulo', sp), esg: edge(7, 'Edge Singapore', sg), origin: origin(originLoad) },
  links: edgeLinks(),
  flows,
})

export const story: Story = {
  id: 'content-delivery',
  part: 'scaling',
  title: 'Content Delivery',
  summary: 'Serve bytes from a city near the user: edge caches, cache keys and purges.',
  minutes: 9,
  level: 'beginner',
  metrics: [
    { id: 'load', label: 'Page load (far users)', unit: 'ms', good: 'low' },
    { id: 'hit', label: 'Edge hit rate', unit: 'pct', good: 'high' },
    { id: 'origin', label: 'Origin requests', unit: 'rps', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'slow', label: 'miss → origin' },
    { kind: 'mine', label: 'personal page' },
    { kind: 'fail', label: 'attack traffic' },
  ],
  goals: [
    { text: 'Why distance sets a floor on latency', step: 0 },
    { text: 'How edges pull, keep and serve copies', step: 2 },
    { text: 'What a cache key is and how it splinters', step: 4 },
    { text: 'Shipping updates with fingerprinted file names', step: 6 },
    { text: 'Keeping personal pages out of shared caches', step: 8 },
    { text: 'Serving stale copies when the origin fails, and locking the origin down', step: 10 },
  ],
  steps: [
    {
      short: 'Too far',
      chapter: 'problem',
      title: 'Every byte crosses an ocean',
      body: [
        'Our recipe site runs in Frankfurt. A reader in São Paulo or Singapore is well over 150 ms away per round trip, and a page needs many trips: a TCP handshake, a TLS handshake, the HTML, then scripts, styles and photos.',
        'Far-away readers wait over two seconds, and every photo for every reader on Earth comes out of the same origin.',
      ],
      callout: { kind: 'insight', text: 'Light in fibre is fast but not instant. The only way to cut distance latency is to answer from closer.' },
      metrics: { load: 2400, hit: 0, origin: 9000 },
      scene: {
        entities: {
          usp: usp(),
          usg: usg(),
          origin: origin(0.9, { state: 'hot', tags: [{ text: 'serves the world', tone: 'red', icon: 'globe' }] }),
        },
        links: { d1: { from: 'usp', to: 'origin', label: '≈ 200 ms RTT' }, d2: { from: 'usg', to: 'origin', label: '≈ 160 ms RTT' } },
        flows: [
          { route: ['d1'], rate: 1.5, kind: 'slow', back: true, speed: 0.6 },
          { route: ['d2'], rate: 1.5, kind: 'slow', back: true, speed: 0.6 },
        ],
      },
    },
    {
      short: 'Same bytes',
      chapter: 'insight',
      title: 'Most of a page is the same for everyone',
      body: [
        'Break down one recipe page. The HTML with the reader\'s name and saved recipes is a few kilobytes. The photos, fonts, JavaScript and CSS are megabytes, and they are identical for every reader.',
        'Identical files that rarely change can be copied anywhere, including to machines we do not run, near readers we have never met.',
      ],
      callout: { kind: 'tip', text: 'Open your browser\'s network tab and sort by size. Static files are usually most of the bytes.' },
      metrics: { load: 2400, hit: 0, origin: 9000 },
      scene: {
        entities: {
          usp: usp(),
          usg: usg(),
          origin: origin(0.9, { state: 'hot' }),
          bytes: { kind: 'note', x: 6, y: -6, label: 'HTML 20 KB · per user', sub: 'static 2.1 MB · shared' },
        },
        links: { d1: { from: 'usp', to: 'origin' }, d2: { from: 'usg', to: 'origin' } },
        flows: [
          { route: ['d1'], rate: 1.5, pattern: ['req', 'slow', 'slow'], back: true, speed: 0.6 },
          { route: ['d2'], rate: 1.5, pattern: ['req', 'slow', 'slow'], back: true, speed: 0.6 },
        ],
      },
    },
    {
      short: 'Edges',
      chapter: 'solution',
      title: 'Rent caches in hundreds of cities',
      body: [
        'A **CDN** (content delivery network) runs **edge servers** in many cities. Point a hostname such as `static.example.com` at it, and DNS or anycast routing sends each reader to a nearby edge.',
        'The edge is a cache in front of our origin. If it has the file, it answers in a few milliseconds. If not, it fetches the file from Frankfurt, keeps a copy and serves it to everyone after that.',
        'Even a miss gets faster. The reader\'s TCP and TLS handshakes now end at the nearby edge, and the edge keeps a few long-lived, already-encrypted connections open to Frankfurt. The long trip happens once per request instead of three or four times.',
      ],
      callout: { kind: 'insight', text: 'This is cache-aside again, spread across the planet: check locally, fetch on a miss, keep a copy.' },
      changes: ['+ Edges in São Paulo and Singapore', '~ 90% of requests answered at the edge', '~ Origin 9k → 900 req/s'],
      metrics: { load: 600, hit: 90, origin: 900 },
      scene: withEdges(0.2),
    },
    {
      short: 'Cold edge',
      chapter: 'technique',
      predict: {
        question: 'A brand-new edge goes live in Singapore. In its first minute, what is its hit rate, and where do its requests end up?',
        hint: 'A pull-through cache only holds what someone has already asked for.',
      },
      title: 'Edges start empty',
      body: [
        'CDN edges are **pull-through** caches: nothing is there until someone asks. São Paulo has been busy all week and is warm. The provider just routed Singapore readers to a new edge, and it starts cold.',
        'For a while most Singapore requests miss and make the long trip to Frankfurt. As the popular files land, the hit rate climbs on its own.',
      ],
      callout: { kind: 'tip', text: 'For a big launch, some teams warm edges by requesting key files in advance. Usually it is enough to let the first readers fill them.' },
      changes: ['~ Singapore edge: cold, filling up', '~ Edge hit rate 90% → 78% for now'],
      metrics: { load: 900, hit: 78, origin: 2000 },
      scene: withEdges(
        0.35,
        { load: 0.35, tags: [{ text: 'warm', tone: 'green', icon: 'check' }] },
        { load: 0.3, state: 'new', tags: [{ text: 'cold', tone: 'amber', icon: 'hourglass' }] },
        served(2.4, 0.4, 0.8, 1.6),
      ),
    },
    {
      short: 'Cache key',
      chapter: 'technique',
      title: 'One file, a thousand cache entries',
      body: [
        'An edge files each response under a **cache key**, by default the host, path and query string. A newsletter adds `?utm_source=…` to every link, so `hero.jpg?utm_source=mail1` and `?utm_source=mail2` become different entries. Each one is a fresh miss.',
        'Tell the CDN to ignore query parameters the origin does not use. Be just as careful with `Vary`: a response that varies on `Cookie` gets one copy per visitor, which is no shared cache at all.',
      ],
      callout: { kind: 'warn', text: 'Every input in the key splits the cache. Keep only what really changes the response, such as `Accept-Encoding` for gzip versus Brotli.' },
      changes: ['~ Key: host + path, tracking params ignored', '− One copy per newsletter link', '~ Edge hit rate 78% → 92%'],
      metrics: { load: 560, hit: 92, origin: 720 },
      scene: withEdges(
        0.2,
        { tags: [{ text: 'key: host + path', icon: 'key' }] },
        { tags: [{ text: 'key: host + path', icon: 'key' }] },
      ),
    },
    {
      short: 'Old CSS',
      chapter: 'problem',
      predict: {
        question: 'You deploy a new `style.css` under the same name, and the edges cached the old one with a one-day TTL. What does a reader in Singapore see for the next few hours?',
      },
      title: 'We shipped a redesign. Half the world sees the old one.',
      body: [
        'We deploy new CSS as `style.css`. The edges cached the old file with a one-day TTL, so readers get the new HTML with the old styles, and the page looks broken in some cities for hours.',
        'We can **purge** the file from every edge, and most CDNs do that within seconds. But someone must remember to, every deploy, and no purge reaches the copies already in readers\' browsers.',
      ],
      callout: { kind: 'warn', text: 'Long TTLs make a CDN fast. They also make changes slow to appear, unless the name changes with the content.' },
      changes: ['~ Origin: style.css updated', '− Edges still serve the old copy', '− Browsers hold it for a day'],
      metrics: { load: 560, hit: 92, origin: 720 },
      scene: withEdges(
        0.2,
        { tags: [{ text: 'style.css: old', tone: 'red', icon: 'alert' }] },
        { tags: [{ text: 'style.css: old', tone: 'red', icon: 'alert' }] },
      ),
    },
    {
      short: 'Fingerprints',
      chapter: 'solution',
      title: 'A new file gets a new name',
      body: [
        'Put a hash of the contents in the name: `style.7c41e2.css`. Change one byte and the name changes, so an old copy can never be mistaken for the new one. These files can be cached for a year and marked `immutable`.',
        'The HTML stays short-lived. It is sent with `Cache-Control: no-cache`, which means "check with the origin first". The origin answers `304 Not Modified` when its `ETag` still matches, so the check costs a round trip but almost no bytes.',
      ],
      callout: { kind: 'tip', text: 'Bundlers such as Vite and esbuild can add content hashes to file names for you.' },
      changes: ['~ style.css → style.7c41e2.css', '~ Static TTL 1 day → 1 year', '~ HTML: revalidate with ETag', '~ Origin 720 → 380 req/s'],
      metrics: { load: 520, hit: 96, origin: 380 },
      scene: withEdges(
        0.12,
        { tags: [{ text: 'max-age 1 year', tone: 'green', icon: 'timer' }] },
        { tags: [{ text: 'max-age 1 year', tone: 'green', icon: 'timer' }] },
        served(2.6, 0.4),
      ),
      go: {
        code: `//go:embed dist
var dist embed.FS

func assets() http.Handler {
	sub, err := fs.Sub(dist, "dist")
	if err != nil {
		panic(err)
	}
	files := http.FileServerFS(sub)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Fingerprinted names never change content, so cache them for a year.
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		files.ServeHTTP(w, r)
	})
}`,
        caption: 'A Go origin can embed the built assets and serve them with a long-lived `Cache-Control`. Only use this for fingerprinted files; the HTML gets a short or `no-cache` policy.',
        lesson: 'b5-cache-cdn-http',
      },
    },
    {
      short: 'Spike',
      chapter: 'case',
      title: 'Case: a recipe goes viral',
      body: [
        'A celebrity shares our lasagne recipe. Traffic jumps twentyfold within minutes. The edges answer almost all of it from their copies, and the origin sees a few thousand requests a second instead of a few hundred thousand.',
        'The same spread-out capacity soaks up floods of junk traffic. A botnet hammering the site is split across many edges, which can filter it before it gets near Frankfurt.',
        'Watch two numbers on the CDN dashboard during a spike: **hit rate by bytes** (not just by requests, since one missed video outweighs a thousand icons) and **origin egress**. CDNs bill per gigabyte served, and cloud providers bill for data leaving the origin, so every miss costs twice.',
      ],
      callout: { kind: 'insight', text: 'A CDN is three things at once: a cache, a fast global network and a shield in front of the origin.' },
      changes: ['~ Traffic ×20', '+ Botnet traffic filtered at the edges', '~ Edge hit rate 96% → 98%', '~ Origin 380 → 3,600 req/s'],
      metrics: { load: 540, hit: 98, origin: 3600 },
      scene: {
        entities: {
          usp: usp({ count: 12 }),
          usg: usg({ count: 12 }),
          bots: { kind: 'users', x: 7, y: -7, count: 5, label: 'Botnet', tags: [{ text: 'junk requests', tone: 'red', icon: 'bug' }] },
          esp: edge(-7, 'Edge São Paulo', { load: 0.8, tags: [{ text: 'absorbing', icon: 'shield' }] }),
          esg: edge(7, 'Edge Singapore', { load: 0.8, tags: [{ text: 'absorbing', icon: 'shield' }] }),
          origin: origin(0.45),
        },
        links: { ...edgeLinks(), b1: { from: 'bots', to: 'esp' }, b2: { from: 'bots', to: 'esg' } },
        flows: [
          ...served(5, 0.4),
          { route: [['b1', 'b2']], pick: 'rr', rate: 2, kind: 'fail' },
        ],
      },
    },
    {
      short: 'Private pages',
      chapter: 'case',
      predict: {
        question: 'Someone sets the CDN to cache every response for five minutes. What does the second reader in a city get when they open `/orders`?',
        hint: 'The cache key is the URL. It knows nothing about who is signed in.',
      },
      title: 'Case: someone else\'s order history',
      body: [
        'A well-meant config change tells the CDN to cache *every* response for five minutes. One reader opens their order history; the edge keeps it. The next reader in that city opens the same URL and gets the first reader\'s name, address and orders.',
        'Responses built for one person must say so: `Cache-Control: private` (only the browser may keep it) or `no-store` (nobody may). Edges then pass those requests straight to the origin every time.',
      ],
      callout: { kind: 'warn', text: 'Default to not caching, and make public caching a deliberate choice per route. Leaking personal data from a CDN is a real and repeated kind of incident.' },
      changes: ['+ Account pages: Cache-Control: private, no-store', '~ Personal pages always reach the origin', '~ Origin 3,600 → 450 req/s after the spike'],
      metrics: { load: 540, hit: 95, origin: 450 },
      scene: {
        ...withEdges(
          0.22,
          { tags: [{ text: 'private: pass through', icon: 'lock' }] },
          { tags: [{ text: 'private: pass through', icon: 'lock' }] },
        ),
        flows: [...served(2.4, 0.4), { route: ['u1', 'o1'], rate: 0.6, kind: 'mine', back: true }],
      },
      go: {
        code: `func private(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Built for one user: shared caches must never store it.
		w.Header().Set("Cache-Control", "private, no-store")
		next.ServeHTTP(w, r)
	})
}`,
        caption: 'Middleware is a good place for cache policy: wrap every signed-in route so no handler can forget the header.',
        lesson: 'l5-middleware-essentials',
      },
    },
    {
      short: 'Shield',
      chapter: 'technique',
      title: 'An origin shield: one more layer',
      body: [
        'A real CDN has hundreds of edges. When a new photo goes viral, every edge misses once, and hundreds of identical requests reach Frankfurt in the same second.',
        'An **origin shield** is a mid-tier cache close to the origin. Edges miss to the shield, and only the shield asks the origin, so each file is fetched once. Many CDNs also collapse simultaneous misses for the same URL into one request.',
      ],
      callout: { kind: 'tip', text: 'Pick a shield location near your origin. It turns "one miss per edge" into "one miss per file".' },
      changes: ['+ Origin shield near Frankfurt', '~ Edges miss to the shield', '~ Origin 450 → 120 req/s'],
      metrics: { load: 530, hit: 96, origin: 120 },
      scene: {
        entities: {
          usp: usp(),
          usg: usg(),
          esp: edge(-7, 'Edge São Paulo'),
          esg: edge(7, 'Edge Singapore'),
          shield: shield({ state: 'new' }),
          origin: origin(0.06),
        },
        links: {
          u1: { from: 'usp', to: 'esp' },
          u2: { from: 'usg', to: 'esg' },
          s1: { from: 'esp', to: 'shield' },
          s2: { from: 'esg', to: 'shield' },
          so: { from: 'shield', to: 'origin' },
        },
        flows: [
          { route: ['u1'], rate: 2.4, back: true },
          { route: ['u2'], rate: 2.4, back: true },
          { route: [['s1', 's2']], pick: 'rr', rate: 1, kind: 'slow', back: true },
          { route: ['so'], rate: 0.4, kind: 'slow', back: true },
        ],
      },
    },
    {
      short: 'Origin down',
      chapter: 'technique',
      title: 'When Frankfurt goes dark',
      predict: {
        question: 'The origin is down for ten minutes. What do readers get for photos the edges already hold, but whose TTL ran out a minute ago?',
        hint: 'An expired copy is still a copy. The question is whether the origin allowed the edge to use it.',
      },
      body: [
        'A bad deploy takes the origin down. Without help, every edge copy whose TTL expires turns into an error page. Two `Cache-Control` extensions (RFC 5861) change that: `stale-while-revalidate=60` lets an edge serve the expired copy while it refetches in the background, and `stale-if-error=86400` lets it keep serving that copy for a day if the origin answers with errors. Support varies by CDN, so check yours.',
        'Readers keep seeing recipes; only brand-new and personal pages fail. The other half of protection is the reverse direction: attackers can skip the CDN and hit the origin\'s IP directly. Accept traffic only from the CDN (its published IP ranges, a secret header it adds, or mutual TLS), and alert when the error rate *from the edges* rises, because your own health checks may never see what readers see.',
      ],
      callout: { kind: 'tip', text: 'Decide per route how stale is acceptable. A recipe photo can be a day old; a price or stock count usually cannot.' },
      changes: ['+ stale-while-revalidate, stale-if-error', '+ Origin accepts CDN traffic only', '~ Origin down: cached pages still served'],
      metrics: { load: 540, hit: 97, origin: 0 },
      scene: {
        entities: {
          usp: usp(),
          usg: usg(),
          esp: edge(-7, 'Edge São Paulo', { tags: [{ text: 'serving stale', tone: 'amber', icon: 'clock' }] }),
          esg: edge(7, 'Edge Singapore', { tags: [{ text: 'serving stale', tone: 'amber', icon: 'clock' }] }),
          shield: shield(),
          origin: origin(0, { state: 'down', tags: [{ text: 'CDN-only access', icon: 'lock' }] }),
        },
        links: {
          u1: { from: 'usp', to: 'esp' },
          u2: { from: 'usg', to: 'esg' },
          s1: { from: 'esp', to: 'shield' },
          s2: { from: 'esg', to: 'shield' },
          so: { from: 'shield', to: 'origin', fail: 1 },
        },
        flows: [
          { route: ['u1'], rate: 2.4, back: true },
          { route: ['u2'], rate: 2.4, back: true },
          { route: [['s1', 's2']], pick: 'rr', rate: 0.5, kind: 'slow', back: true },
          { route: ['so'], rate: 0.4, kind: 'fail' },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Distance costs round trips, so answer from nearby. Edges pull files on a miss and keep them; keep cache keys tight so one file is one entry; fingerprint file names so long TTLs never serve stale code; mark personal responses `private`; add a shield so the origin sees each file once; let edges serve stale copies when the origin fails, and let only the CDN reach the origin.',
        'Photos and videos are the heaviest bytes of all, and they need somewhere to live behind the CDN. That is the story **Files & Media**.',
      ],
      metrics: { load: 520, hit: 96, origin: 120 },
      scene: {
        entities: {
          usp: usp(),
          usg: usg(),
          esp: edge(-7, 'Edge São Paulo'),
          esg: edge(7, 'Edge Singapore'),
          shield: shield(),
          origin: origin(0.06),
        },
        links: {
          u1: { from: 'usp', to: 'esp' },
          u2: { from: 'usg', to: 'esg' },
          s1: { from: 'esp', to: 'shield' },
          s2: { from: 'esg', to: 'shield' },
          so: { from: 'shield', to: 'origin' },
        },
        flows: [
          { route: ['u1'], rate: 2.4, back: true },
          { route: ['u2'], rate: 2.4, back: true },
          { route: [['s1', 's2']], pick: 'rr', rate: 0.8, kind: 'slow', back: true },
          { route: ['so'], rate: 0.4, kind: 'slow', back: true },
        ],
      },
    },
  ],
  lessons: ['b5-cache-cdn-http', 'b5-scale-caching', 'b1-web-http', 'l3-files-fs-embed', 'l5-middleware-essentials'],
  goTakeaway:
    'For a Go service, a CDN mostly changes which headers you send. Serve fingerprinted assets (often from an `embed.FS` via `http.FileServerFS`) with `Cache-Control: public, max-age=31536000, immutable`, send HTML with `no-cache` and an `ETag` so revalidation is cheap (`http.ServeContent` answers conditional requests for you), and put `private, no-store` on signed-in routes in middleware so no handler forgets. Set `Vary` only on headers that truly change the response, and keep the origin\'s own handlers fast, because every edge miss lands on them.',
  modelNote: 'A conceptual model: round-trip times, hit rates and request rates are illustrative, two edges stand in for a CDN\'s hundreds, and packets are slowed so they can be followed.',
  thinking: {
    model: 'A CDN is a shared cache sitting between the reader and you, run by someone else, in hundreds of places. Everything about it follows from two facts: it answers from close by, and it hands the same bytes to everyone whose request has the same cache key.',
    questions: [
      'Which bytes are the same for every reader, and which are built for one person?',
      'What exactly goes into the cache key, and does each part really change the response?',
      'When the content changes, how does every copy, in edges and browsers, find out?',
      'What happens to readers when the origin is slow or down?',
      'What is the hit rate by bytes, and what does each miss cost in latency and egress?',
    ],
    approach: [
      'Open the network tab and sort by size: list the static, shared bytes versus per-user responses.',
      'Give each route an explicit `Cache-Control`: immutable for fingerprinted assets, `no-cache` plus `ETag` for HTML, `private, no-store` for anything personal.',
      'Trim the cache key to what changes the response, and set `Vary` only on those headers.',
      'Add an origin shield and stale-if-error so the origin sees each file once and survives short outages.',
      'Watch hit rate, origin egress and edge error rate, and lock the origin so only the CDN can reach it.',
    ],
    rulesOfThumb: [
      'If a file can change, its name should change with it; then cache it for a year.',
      'Default to not caching in a shared cache; opt routes in one by one.',
      'A low hit rate is usually a cache-key problem (query strings, cookies, `Vary`), not a capacity problem.',
      'Purge is for emergencies, not for deploys. A deploy that needs a purge to look right will one day look wrong.',
    ],
    misconceptions: [
      { myth: 'A CDN only helps static files.', reality: 'Even uncacheable requests get faster: handshakes end nearby and the edge reuses warm connections to the origin.' },
      { myth: 'Purging the CDN makes everyone see the new version.', reality: 'Purge clears the edges, not copies already in readers\' browsers. Only a new file name reaches those.' },
    ],
    models: ['first-principles-physics', 'where-is-the-state', 'think-like-an-attacker'],
  },
}
