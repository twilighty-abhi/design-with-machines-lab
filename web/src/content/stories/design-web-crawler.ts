import type { SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Every entity the design ever uses, at a fixed place, so ids animate between steps.
const base: Record<string, SceneEntity> = {
  seeds: { kind: 'storage', x: 0, y: -17, label: 'seed URLs', sub: 'hand-picked start list' },
  prio: { kind: 'queue', x: -6.5, y: -6.5, label: 'priority queues', sub: 'front: by importance', count: 6, capacity: 8 },
  hostq: { kind: 'queue', x: -1.75, y: -1.75, label: 'per-host queues', sub: 'back: one host each', count: 5, capacity: 8 },
  robots: { kind: 'kv', x: 4.5, y: -12.5, label: 'robots.txt cache', sub: 'rules per host' },
  fetch: { kind: 'worker', x: 2.75, y: 2.75, label: 'fetchers', sub: 'goroutine pool', go: 'http.Client', load: 0.5 },
  dns: { kind: 'dns', x: 9, y: -8, label: 'DNS cache', sub: 'local resolver' },
  web: { kind: 'server', x: 13.5, y: -3.5, label: 'websites', sub: 'millions of hosts' },
  parser: { kind: 'worker', x: 6.5, y: 7.5, label: 'parser', sub: 'extract links + text', load: 0.4 },
  store: { kind: 'storage', x: 17.5, y: 1.5, label: 'page store', sub: 'compressed HTML' },
  content: { kind: 'index', x: -2.5, y: 15.5, label: 'content hashes', sub: 'SHA-256 + SimHash' },
  urlseen: { kind: 'kv', x: -9, y: 11, label: 'URL seen?', sub: 'Bloom filter' },
  sched: { kind: 'job', x: -12.5, y: 4.5, label: 'recrawl scheduler', sub: 'next visit per URL' },
  monitor: { kind: 'monitor', x: -17, y: 0, label: 'crawl dashboard', sub: 'pages/s, 429s, dupes' },
}

const allLinks: Record<string, SceneLink> = {
  sp: { from: 'seeds', to: 'prio' },
  qf: { from: 'prio', to: 'fetch' },
  ph: { from: 'prio', to: 'hostq' },
  hr: { from: 'hostq', to: 'robots', label: 'allowed?' },
  hf: { from: 'hostq', to: 'fetch' },
  fd: { from: 'fetch', to: 'dns' },
  fw: { from: 'fetch', to: 'web', label: 'GET' },
  fp: { from: 'fetch', to: 'parser' },
  ps: { from: 'parser', to: 'store' },
  pc: { from: 'parser', to: 'content' },
  pq: { from: 'parser', to: 'prio', style: 'dashed', label: 'new links', via: [[-6.5, 7.5]] },
  pu: { from: 'parser', to: 'urlseen' },
  up: { from: 'urlseen', to: 'prio', label: 'only unseen' },
  sc: { from: 'sched', to: 'prio', style: 'dashed', label: 'due again' },
  mf: { from: 'monitor', to: 'sched', style: 'dashed' },
}

type Over = Partial<Record<string, Partial<SceneEntity>>>

/** Entities by id, with per-step overrides. */
const ents = (ids: string[], o: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...o[id] }]))

/** Links by id, with per-step overrides. Only links whose ends are present should be listed. */
const links = (ids: string[], o: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...o[id] }]))

// The draft: one FIFO (the "prio" entity relabelled), fetchers, a parser looping links back.
const fifo = { label: 'URL queue', sub: 'one FIFO', count: 7 }
const draft = ['seeds', 'prio', 'fetch', 'web', 'parser', 'store']
// The frontier from step 4 on.
const frontier = ['seeds', 'prio', 'hostq', 'fetch', 'web', 'parser', 'store']
const frontierLinks = ['sp', 'ph', 'hf', 'fw', 'fp', 'ps']
const crawl = (rate = 1.4) => [
  { route: ['ph', 'hf'], kind: 'msg' as const, rate },
  { route: ['fw'], rate, back: true },
  { route: ['fp', 'ps'], kind: 'heavy' as const, rate: rate * 0.7 },
]

export const story: Story = {
  id: 'design-web-crawler',
  part: 'whole-systems',
  title: 'Design a Web Crawler',
  summary: 'Fetch a billion pages politely: the frontier, per-host politeness, dedupe of URLs and content, and recrawl scheduling.',
  minutes: 13,
  level: 'advanced',
  metrics: [
    { id: 'pages', label: 'Pages fetched', unit: 'rps', good: 'high' },
    { id: 'wasted', label: 'Wasted fetches', unit: 'pct', good: 'low' },
    { id: 'blocked', label: 'Refused (429/403)', unit: 'pct', good: 'low' },
  ],
  legend: [
    { kind: 'req', label: 'page fetch' },
    { kind: 'res', label: 'page body' },
    { kind: 'msg', label: 'URL' },
    { kind: 'heavy', label: 'parsed page' },
    { kind: 'ping', label: 'robots / DNS check' },
    { kind: 'retry', label: 'recrawl' },
    'fail',
  ],
  goals: [
    { text: 'Turn "crawl the web" into requirements and numbers', step: 1 },
    { text: 'Why one FIFO queue turns a crawler into an attack', step: 3 },
    { text: 'The frontier: priority queues in front, per-host queues behind', step: 4 },
    { text: 'robots.txt, back-off and DNS caching as part of politeness', step: 5 },
    { text: 'Normalising URLs and remembering billions of them in a Bloom filter', step: 7 },
    { text: 'Spotting duplicate and near-duplicate pages', step: 8 },
    { text: 'Escaping crawler traps and scheduling recrawls by change rate', step: 9 },
    { text: 'Running it: partitioning, SSRF, monitoring and cost', step: 11 },
  ],
  steps: [
    {
      short: 'The brief',
      chapter: 'setup',
      title: 'The brief: download the web, nicely',
      body: [
        'A search team needs a fresh copy of the public web to build an index from. The loop sounds simple: start from some seed URLs, download each page, pull out its links, add the new ones to the list, repeat.',
        '**Must do:** fetch about a billion HTML pages a month, store them for the indexer, and revisit pages that change. **Must be:** *polite* (never overload a site, obey `robots.txt`), *robust* (bad HTML, endless pages and hostile servers are normal), *fresh* for pages that matter, and easy to extend with new content types later. Ranking and indexing are someone else\'s job.',
      ],
      callout: { kind: 'tip', text: 'Politeness is a hard requirement, not a nice-to-have. A crawler that hurts sites gets blocked, complained about, and eventually sees nothing.' },
      scene: {
        entities: ents(['seeds', 'fetch', 'web'], { fetch: { label: 'crawler', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined } }),
        links: links(['fw']),
        flows: [{ route: ['fw'], rate: 1.2, back: true }],
      },
    },
    {
      short: 'Numbers',
      chapter: 'setup',
      title: 'Put numbers on it',
      body: [
        'A billion pages in 30 days is about **400 pages a second** on average; plan for 1,000 at peak and for retries. At an illustrative 100 KB per page that is **100 TB a month** of raw HTML, maybe 20–25 TB after compression. Keep a year of versions and the page store is a few hundred terabytes: object storage, not a database.',
        'Each page holds dozens of links, say 50. So the crawler discovers about **20,000 URLs a second**, and almost all of them were seen before. Over time it knows of many billions of URLs, far more than it fetches. Every fetch also needs a DNS answer and a `robots.txt` check for its host.',
      ],
      callout: { kind: 'insight', text: 'Fetching is not the hard number. Deciding, 20,000 times a second, whether a URL is new and whether its host may be visited right now: that is the design.' },
      changes: ['+ ~400 pages/s average, ~1,000 at peak', '+ ~100 TB/month raw HTML', '+ ~20k discovered URLs/s to dedupe', '+ Billions of known URLs'],
      scene: {
        entities: ents(['seeds', 'fetch', 'web'], {
          fetch: { label: 'crawler', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined, tags: [{ text: '1k pages/s peak', icon: 'trend' }] },
          web: { tags: [{ text: '~100 TB/month', icon: 'database' }] },
        }),
        links: links(['fw']),
        flows: [{ route: ['fw'], rate: 3, back: true }],
      },
    },
    {
      short: 'First draft',
      chapter: 'solution',
      title: 'The textbook loop: a queue and workers',
      body: [
        'Put the seeds in a FIFO queue. A pool of fetcher goroutines takes URLs, downloads them, hands the HTML to a parser, stores the page and pushes every link it finds back on the queue. That is breadth-first search over the web graph.',
        'It works on a laptop for a few thousand pages. Scale it up and three things go wrong at once: it hits single sites far too hard, it fetches the same pages again and again, and it gets lost in sites that never end. The rest of the story fixes each one.',
      ],
      changes: ['+ One FIFO queue of URLs', '+ Fetcher goroutine pool', '+ Parser pushes links back', '+ Page store'],
      metrics: { pages: 300, wasted: 40, blocked: 3 },
      scene: {
        entities: ents(draft, { prio: { ...fifo, state: 'new' }, fetch: { state: 'new' }, parser: { state: 'new' }, store: { state: 'new' } }),
        links: links(['sp', 'qf', 'fw', 'fp', 'ps', 'pq']),
        flows: [{ route: ['qf'], kind: 'msg', rate: 1.5 }, { route: ['fw'], rate: 1.5, back: true }, { route: ['fp', 'ps'], kind: 'heavy', rate: 1 }, { route: ['pq'], kind: 'msg', rate: 2 }],
      },
    },
    {
      short: 'Hammering',
      chapter: 'problem',
      title: 'FIFO order is an attack on small sites',
      predict: {
        question: 'A small blog has 3,000 pages, all linked from its archive page. With a plain FIFO and 500 fetchers, what does the blog see right after the crawler parses that archive page?',
        hint: 'Most links on a page point to the same site, and they all land in the queue next to each other.',
      },
      body: [
        'Links are local: most links on a page point back to the same site. Parse one archive page and the next 3,000 URLs in the queue all belong to one host. Hundreds of idle fetchers grab them together, and a blog running on one small server gets hundreds of requests a second. To its owner this looks exactly like a denial-of-service attack.',
        'The site slows down, starts answering `429 Too Many Requests` or `503`, and its owner blocks our IP range. Meanwhile our fetchers sit waiting on one slow host while millions of other hosts get no visits at all.',
      ],
      callout: { kind: 'warn', text: 'Total crawl rate and per-host rate are different limits. You want the first as high as possible and the second low and steady.' },
      changes: ['~ 3,000 URLs from one host queued together', '+ Hundreds of parallel requests to one blog', '+ 429s, then a block'],
      metrics: { pages: 300, wasted: 40, blocked: 18 },
      scene: {
        entities: ents(draft, {
          prio: { ...fifo, count: 8, tags: [{ text: 'blog.example × 3,000', tone: 'amber', icon: 'list' }] },
          fetch: { load: 0.9 },
          web: { label: 'one small blog', sub: '1 server', state: 'hot', tags: [{ text: '300 req/s', tone: 'red', icon: 'alert' }, { text: '429 Too Many', tone: 'red' }] },
        }),
        links: links(['sp', 'qf', 'fw', 'fp', 'ps', 'pq'], { fw: { fail: 0.4 } }),
        flows: [{ route: ['qf'], kind: 'msg', rate: 4 }, { route: ['fw'], rate: 5, back: true }, { route: ['pq'], kind: 'msg', rate: 3 }],
      },
    },
    {
      short: 'Frontier',
      chapter: 'technique',
      title: 'The frontier: priority in front, politeness behind',
      body: [
        'Split the queue in two layers, a shape known from the classic Mercator crawler. **Front queues** order URLs by importance: a few queues from "crawl first" to "whenever", fed by signals like the site\'s link popularity and how often the page changes. **Back queues** hold URLs for exactly one host each, so a host\'s URLs wait in a single line.',
        'A min-heap keyed by "earliest time this host may be fetched again" picks the next back queue. A fetcher pops the host whose time has come, takes one URL, fetches it, and books that host\'s next slot a few seconds later. When a back queue empties, it refills from the front queues, favouring the high-priority ones. Now 500 fetchers visit 500 different hosts, and no host sees more than one request at a time.',
        'The frontier is far too big for memory: billions of URLs. Real frontiers keep each queue on disk with small in-memory buffers at its head and tail.',
      ],
      callout: { kind: 'insight', text: 'Politeness and throughput stop fighting once work is grouped by host: the crawler gets fast by being wide, not by being pushy.' },
      changes: ['~ One FIFO → front queues by priority', '+ Back queues, one host each', '+ Heap of "next allowed time" per host', '~ Parallel across hosts, serial per host'],
      metrics: { pages: 550, wasted: 40, blocked: 4 },
      scene: {
        entities: ents(frontier, {
          prio: { state: 'new', tags: [{ text: 'P1 … P4', icon: 'layers' }] },
          hostq: { state: 'new', tags: [{ text: 'heap: next fetch time', icon: 'clock' }] },
          web: { tags: [{ text: '1 req / few s per host', tone: 'green', icon: 'check' }] },
        }),
        links: links([...frontierLinks, 'pq']),
        flows: [...crawl(1.6), { route: ['pq'], kind: 'msg', rate: 2 }],
      },
      go: {
        code: `// Polite books one fetch at a time per host.
type Polite struct {
	mu   sync.Mutex
	next map[string]time.Time // host → earliest next fetch
	min  time.Duration        // floor between two fetches
}

// Book reports whether host may be fetched now. If not, it says how
// long to wait. took is how long the previous fetch from host lasted.
func (p *Polite) Book(host string, now time.Time, took time.Duration) (time.Duration, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if t := p.next[host]; now.Before(t) {
		return t.Sub(now), false
	}
	gap := max(p.min, 10*took) // slow host: back off further
	p.next[host] = now.Add(gap)
	return 0, true
}`,
        caption: 'The gap grows with the host\'s own response time, so a struggling site automatically gets fewer visits. A real frontier keeps these times in a `container/heap` so fetchers pop the next ready host instead of polling.',
        lesson: 'b5-scale-rate-limiting',
      },
    },
    {
      short: 'robots.txt',
      chapter: 'technique',
      title: 'Ask first: robots.txt and back-off',
      body: [
        'Before the first fetch from a host, get `https://host/robots.txt`, the Robots Exclusion Protocol (standardised as RFC 9309). It lists paths our user agent must not fetch. Cache the parsed rules per host and refresh them regularly; the RFC says not to use a cached copy for more than 24 hours unless the file is unreachable. A URL is checked against the rules *before* it enters a host\'s queue.',
        'Politeness goes further than the file. Send an honest `User-Agent` with a URL that explains the crawler and how to opt out. Treat `429` and `503` as "slow down": push that host\'s next slot out, honour `Retry-After` if present, and back off exponentially on repeated errors. `Crawl-delay` is a common extension that RFC 9309 does not define; many crawlers honour it anyway.',
      ],
      callout: { kind: 'tip', text: '`robots.txt` is a request, not access control. Obeying it is about being a good citizen and keeping the right to crawl; it protects nothing on its own.' },
      changes: ['+ robots.txt fetched and cached per host', '+ Rules checked before queueing', '+ Back off on 429/503, honour Retry-After', '+ Honest User-Agent with contact URL'],
      metrics: { pages: 550, wasted: 40, blocked: 1 },
      scene: {
        entities: ents([...frontier, 'robots'], {
          robots: { state: 'new', tags: [{ text: 'refresh ≤ 24 h', icon: 'timer' }] },
          hostq: { tags: [{ text: 'Disallow: /cart', tone: 'amber', icon: 'ban' }] },
        }),
        links: links([...frontierLinks, 'hr']),
        flows: [...crawl(1.4), { route: ['hr'], kind: 'ping', bounce: true, rate: 0.8 }],
      },
    },
    {
      short: 'DNS + fetch',
      chapter: 'technique',
      title: 'DNS and fetching are where time goes',
      body: [
        'Each fetch needs the host\'s IP address. An uncached DNS lookup can take tens to hundreds of milliseconds, and at 1,000 fetches a second across millions of hosts the resolver becomes a bottleneck before the network does. Go\'s resolver does not cache answers itself, so run a caching resolver close to the fetchers and respect record TTLs. Crawlers often resolve a host once when its queue is created and reuse the answer while it is valid.',
        'Fetching untrusted servers needs hard limits: a connect timeout, a header timeout, a whole-request deadline, a cap on body size and on redirects, and a check of the content type before parsing. Some servers trickle one byte a second forever; without deadlines they would quietly eat the goroutine pool.',
      ],
      callout: { kind: 'warn', text: 'A crawler fetches URLs chosen by strangers from inside your network. Refuse private and link-local addresses at dial time, or a link to `169.254.169.254` will read your cloud metadata.' },
      changes: ['+ Local caching DNS resolver', '+ Timeouts at every stage', '+ Body size and redirect caps', '+ Private IP ranges refused at dial'],
      metrics: { pages: 1000, wasted: 40, blocked: 1 },
      scene: {
        entities: ents([...frontier, 'robots', 'dns'], {
          dns: { state: 'new', tags: [{ text: 'TTL-aware cache', icon: 'globe' }] },
          fetch: { load: 0.6, tags: [{ text: '5 MB cap, 30 s deadline', icon: 'timer' }, { text: 'no private IPs', icon: 'shield' }] },
        }),
        links: links([...frontierLinks, 'hr', 'fd']),
        flows: [...crawl(2), { route: ['fd'], kind: 'ping', bounce: true, rate: 1 }],
      },
      go: {
        code: `var client = &http.Client{
	Timeout: 30 * time.Second, // whole request, body included
	Transport: &http.Transport{
		DialContext: (&net.Dialer{
			Timeout: 5 * time.Second,
			// Control sees the resolved IP, so DNS tricks cannot dodge it.
			Control: refusePrivateIPs,
		}).DialContext,
		ResponseHeaderTimeout: 10 * time.Second,
		MaxIdleConnsPerHost:   1, // one connection per host is polite
	},
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 5 {
			return http.ErrUseLastResponse
		}
		return nil
	},
}

func readPage(resp *http.Response) ([]byte, error) {
	defer resp.Body.Close()
	return io.ReadAll(io.LimitReader(resp.Body, 5<<20)) // 5 MB max
}`,
        caption: '`net.Dialer.Control` runs after DNS resolution with the real address, the right place to refuse `10.0.0.0/8`, `127.0.0.0/8` and `169.254.0.0/16`. Redirect targets need the same robots and politeness checks as any other URL.',
        lesson: 'l3-http-client-production',
      },
    },
    {
      short: 'URL dedupe',
      chapter: 'technique',
      title: 'Seen it already? Normalise, then ask a Bloom filter',
      body: [
        'The same page hides behind many spellings: `HTTP://Example.com:80/a#top` and `http://example.com/a` are one URL. Normalise before comparing: lowercase scheme and host, drop default ports and fragments, resolve relative links, strip known tracking parameters, and sort the query. Some normalisations are judgement calls, so keep the rules in config and measure their effect.',
        'Then ask "have we seen this?" 20,000 times a second over billions of URLs. Storing them all (around 100 bytes each) is about a terabyte per 10 billion. A **Bloom filter** answers the same question in roughly 10 bits per URL at about 1% false positives: around 12.5 GB for 10 billion, small enough to keep in memory across a few machines.',
        'Its mistakes are one-sided. It never says "new" for a URL it has seen, but about 1 time in 100 it says "seen" for a new one, and we skip a page we never fetched. For a crawler that is an acceptable loss; for a payment system it would not be.',
      ],
      callout: { kind: 'tip', text: '**Probabilistic Data Structures** covers sizing Bloom filters and their cousins (cuckoo filters, HyperLogLog).' },
      changes: ['+ URL normalisation rules', '+ Bloom filter of seen URLs', '− Duplicate URLs entering the frontier', '~ Wasted fetches 40% → 22%'],
      metrics: { pages: 1000, wasted: 22, blocked: 1 },
      scene: {
        entities: ents([...frontier, 'dns', 'urlseen'], {
          urlseen: { state: 'new', tags: [{ text: '~10 bits per URL', icon: 'filter' }, { text: '~1% false "seen"', tone: 'amber' }] },
          parser: { tags: [{ text: '50 links per page', icon: 'list' }] },
        }),
        links: links([...frontierLinks, 'fd', 'pu', 'up']),
        flows: [...crawl(1.6), { route: ['pu', 'up'], kind: 'msg', rate: 3 }, { route: ['pu'], kind: 'fail', rate: 2.4 }],
      },
      go: {
        code: `// Normalize returns the canonical form used as the dedupe key.
func Normalize(page *url.URL, href string) (string, error) {
	u, err := page.Parse(href) // resolves relative links; lowercases scheme
	if err != nil {
		return "", err
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", errSkip // mailto:, javascript:, ftp:...
	}
	u.Host = strings.ToLower(u.Host)
	if p := u.Port(); (u.Scheme == "http" && p == "80") || (u.Scheme == "https" && p == "443") {
		u.Host = u.Hostname()
	}
	u.Fragment, u.RawFragment = "", ""
	q := u.Query()
	for _, k := range trackingParams { // e.g. utm_source, from config
		q.Del(k)
	}
	u.RawQuery = q.Encode() // Encode sorts by key
	if u.Path == "" {
		u.Path = "/"
	}
	return u.String(), nil
}`,
        caption: 'Built on `net/url`. Sorting query keys is a judgement call (rare sites care about order); the point is that every rule is deliberate, tested and the same in every fetcher.',
        lesson: 'b4-msg-inbox-dedup',
      },
    },
    {
      short: 'Same page',
      chapter: 'technique',
      title: 'Different URL, same content',
      body: [
        'Normalised URLs still hide duplicates: mirrors, `?sessionid=` links, print versions, the same article syndicated on ten sites. Studies of web crawls have found a large share of pages are exact or near copies. Storing and indexing them all wastes disk and pollutes search results.',
        '**Exact copies:** hash the page body (for example SHA-256) and look the hash up before storing. **Near copies** (same article, different ads or dates) need a similarity fingerprint. **SimHash** turns a page\'s words into a 64-bit fingerprint where similar pages differ in only a few bits; a well-known Google study treated fingerprints within 3 bits as near-duplicates. Finding all fingerprints within a few bits uses tables keyed by chunks of the fingerprint, not a scan.',
      ],
      callout: { kind: 'insight', text: 'Duplicate content is also a signal. A host that serves the same page under endless URLs is probably a trap; lower its priority and budget.' },
      changes: ['+ Exact dedupe by body hash', '+ Near-dupe dedupe by SimHash', '~ Duplicates linked, not stored twice', '~ Wasted fetches 22% → 12%'],
      metrics: { pages: 1000, wasted: 12, blocked: 1 },
      scene: {
        entities: ents([...frontier, 'urlseen', 'content'], {
          content: { state: 'new', tags: [{ text: '≤ 3 bits apart = dupe', icon: 'hash' }] },
          store: { tags: [{ text: 'unique pages only', tone: 'green', icon: 'check' }] },
        }),
        links: links([...frontierLinks, 'pu', 'up', 'pc']),
        flows: [...crawl(1.6), { route: ['pc'], kind: 'ping', bounce: true, rate: 1.2 }, { route: ['pu', 'up'], kind: 'msg', rate: 1.5 }],
      },
    },
    {
      short: 'Traps',
      chapter: 'case',
      title: 'Case: the calendar that never ends',
      predict: {
        question: 'An events site has a calendar with a "next month" link on every page. Our URL dedupe works perfectly. How many pages will we fetch from it?',
        hint: 'Every next month is a genuinely new URL.',
      },
      body: [
        'One Monday the crawl dashboard shows a single host with 40 million queued URLs. Its calendar links to next month, forever: `/cal?m=2026-12`, `/cal?m=2027-01`… Every URL is new, so dedupe never fires. Other traps look different: session ids in every link, paths that repeat (`/a/b/a/b/a/b/…`), or sites that deliberately generate infinite pages to catch bots.',
        'No single rule catches every trap, so layer cheap ones. Cap URL length and path depth. Give each host a **page budget** per crawl cycle that grows with its importance, and cap how many of its URLs the frontier will hold. Flag hosts whose new pages are mostly near-duplicates. Let the priority signal starve deep, low-value URLs. Then alert on any host whose queue grows far faster than the rest.',
      ],
      callout: { kind: 'warn', text: 'A trap does not crash the crawler. It silently spends the budget, and the symptom is everything else getting stale.' },
      changes: ['+ Max URL length and path depth', '+ Per-host page budget', '+ Cap on frontier URLs per host', '+ Alert on runaway host queues', '~ Wasted fetches 12% → 5%'],
      metrics: { pages: 1000, wasted: 5, blocked: 1 },
      scene: {
        entities: ents([...frontier, 'urlseen'], {
          web: { label: 'events.example', sub: 'infinite calendar', state: 'hot', tags: [{ text: '?m=2027-01, 2027-02…', tone: 'red', icon: 'replay' }] },
          hostq: { count: 8, tags: [{ text: 'budget: 5k pages/host', tone: 'amber', icon: 'gauge' }] },
          urlseen: { tags: [{ text: 'all "new"', tone: 'amber', icon: 'alert' }] },
        }),
        links: links([...frontierLinks, 'pu', 'up'], { up: { fail: 0.6 } }),
        flows: [...crawl(1.4), { route: ['pu', 'up'], kind: 'msg', rate: 3 }],
      },
    },
    {
      short: 'Recrawl',
      chapter: 'technique',
      title: 'Freshness: revisit by how often pages change',
      body: [
        'A news front page changes every few minutes; an old research paper almost never. Recrawling everything on one cycle wastes most fetches on pages that did not change and still leaves the fast ones stale. So each URL gets its own **next visit time**, learned from history.',
        'A simple adaptive rule: if the content hash changed since last time, shorten the interval (halve it); if not, lengthen it (double it), within bounds such as one hour to 60 days. Weight by importance, so popular pages are checked more often for the same change rate. Use cheap checks too: send `If-None-Match` with the stored `ETag` or `If-Modified-Since`, and a `304 Not Modified` costs a few hundred bytes instead of the page. Sitemaps with `lastmod` dates are hints, not promises.',
        'Recrawls and new URLs compete for the same fetch budget. Decide the split on purpose (say 60% recrawl, 40% discovery) and watch both.',
      ],
      callout: { kind: 'tip', text: 'Freshness is measurable: sample pages, compare your copy with the live page, and track the share that is stale.' },
      changes: ['+ Recrawl scheduler, next visit per URL', '~ Changed → sooner, unchanged → later', '+ Conditional GET (ETag / 304)', '+ Budget split: recrawl vs discovery'],
      metrics: { pages: 1000, wasted: 5, blocked: 1 },
      scene: {
        entities: ents([...frontier, 'urlseen', 'content', 'sched'], {
          sched: { state: 'new', tags: [{ text: '1 h … 60 days', icon: 'refresh' }] },
          web: { tags: [{ text: '304 Not Modified', tone: 'green', icon: 'check' }] },
        }),
        links: links([...frontierLinks, 'pu', 'up', 'pc', 'sc']),
        flows: [...crawl(1.4), { route: ['sc', 'ph'], kind: 'retry', rate: 1 }, { route: ['pu', 'up'], kind: 'msg', rate: 1 }],
      },
    },
    {
      short: 'Run it',
      chapter: 'insight',
      title: 'Day two: many machines, monitoring, security, cost',
      predict: {
        question: 'We spread the crawl over 40 machines. Should URLs be split between them by hash of the full URL, or by hash of the host?',
        hint: 'Where does the "next allowed time" for a host have to live?',
      },
      body: [
        '**Partition by host.** Hash the hostname to pick a crawler node, so one node owns each host\'s queue, robots rules, DNS answer and politeness clock. Splitting by full URL would let two nodes hit one host at once. Links found for other hosts are batched to their owners. Checkpoint the frontier and the seen-filter so a restart resumes instead of starting over, and use consistent hashing so adding a node moves only some hosts.',
        '**Watch:** pages per second, errors by class (DNS, timeout, 4xx, 5xx), the 429 rate per host, frontier size and its fastest-growing hosts, duplicate rate, DNS latency, and sampled freshness. Alert on the 429 rate and on runaway hosts: they are how politeness and trap bugs show up first.',
        '**Security and cost.** Parse hostile HTML in a sandboxed process with memory and time caps. Keep an abuse contact and honour opt-out requests quickly. The bill is bandwidth and storage: compress, skip unwanted content types early from `Content-Type`, and stop recrawling pages nobody needs.',
      ],
      callout: { kind: 'insight', text: 'Ownership by host makes politeness a local decision. No global lock is needed to keep two machines off the same small site.' },
      changes: ['+ Nodes own hosts by hash(host)', '+ Frontier and filter checkpointed', '+ Alerts: 429 rate, runaway hosts', '+ Sandboxed parser, abuse contact'],
      metrics: { pages: 1000, wasted: 5, blocked: 1 },
      scene: {
        entities: ents([...frontier, 'robots', 'dns', 'urlseen', 'content', 'sched', 'monitor'], {
          hostq: { tags: [{ text: 'node = hash(host)', icon: 'split' }] },
          parser: { tags: [{ text: 'sandboxed', icon: 'shield' }] },
          monitor: { state: 'new', tags: [{ text: '429 rate 0.8%', tone: 'green', icon: 'activity' }] },
        }),
        links: links([...frontierLinks, 'hr', 'fd', 'pu', 'up', 'pc', 'sc', 'mf']),
        flows: [...crawl(1.4), { route: ['pu', 'up'], kind: 'msg', rate: 1 }, { route: ['sc'], kind: 'retry', rate: 0.6 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'The finished crawler',
      body: [
        'Numbers first: 400 pages a second is easy; 20,000 dedupe checks a second and politeness across millions of hosts are not. The frontier puts priority queues in front and one queue per host behind, with a heap of next-allowed times. `robots.txt`, back-off and an honest user agent keep the crawler welcome; a caching resolver and strict fetch limits keep it fast and safe. Normalised URLs meet a Bloom filter, page bodies meet exact and SimHash fingerprints, budgets defuse traps, and recrawls follow each page\'s change rate.',
        'The pages are fetched; to see what happens when someone searches them, read **Search at Scale**.',
      ],
      metrics: { pages: 1000, wasted: 5, blocked: 1 },
      scene: {
        entities: ents([...frontier, 'robots', 'dns', 'urlseen', 'content', 'sched']),
        links: links([...frontierLinks, 'hr', 'fd', 'pu', 'up', 'pc', 'sc']),
        flows: [...crawl(1.4), { route: ['pu', 'up'], kind: 'msg', rate: 1 }, { route: ['sc'], kind: 'retry', rate: 0.6 }],
      },
    },
  ],
  lessons: ['b8-sd-method', 'b1-est-back-of-envelope', 'b1-net-dns', 'l4-worker-pool', 'b4-msg-inbox-dedup', 'l3-http-client-production'],
  goTakeaway:
    'A Go crawler is a pipeline of goroutines joined by channels: a frontier goroutine hands URLs to a bounded pool of fetchers, fetchers pass bodies to parsers, parsers send links back. Politeness is a small piece of state owned in one place (a map of host → next allowed time behind a `sync.Mutex`, or a `container/heap`), and `golang.org/x/time/rate` works for per-host limiters. The `http.Client` is configured, never the zero value: timeouts on dial, headers and the whole request, `io.LimitReader` on bodies, a capped `CheckRedirect`, and a `net.Dialer.Control` hook that refuses private addresses. `net/url` does the normalising, `crypto/sha256` the exact dedupe, and `context` deadlines make sure one slow host can never hold a goroutine forever.',
  thinking: {
    model: 'A crawler is a giant to-do list that grows faster than you can work through it. The design is about choosing what to do next: important before unimportant, new before seen, and never the same small host twice in a row.',
    questions: [
      'What are the two rates that matter: total pages per second, and requests per host?',
      'How many URLs are discovered per page fetched, and how do we decide cheaply which are new?',
      'Which mistakes are acceptable: skipping a few new pages, or hitting a site too hard?',
      'How do we notice we are stuck in a trap before it eats the budget?',
      'How often does each page actually change, and how do we learn that?',
      'What can a hostile server or a malicious link do to our crawler?',
    ],
    approach: [
      'Write the requirements with politeness and robustness as hard constraints, not extras.',
      'Estimate pages per second, storage per month and discovered URLs per second.',
      'Group work by host: priority queues in front, one queue per host behind, a heap of next-allowed times.',
      'Put cheap filters in order: robots rules, URL normalisation, a seen-filter, content fingerprints.',
      'Add budgets and alerts for traps, then a recrawl scheduler driven by observed change.',
      'Partition by host across machines and walk each failure: hostile server, DNS outage, trap, restart.',
    ],
    rulesOfThumb: [
      'Partition crawl work by host, not by URL: politeness state must live in one place.',
      'Use a Bloom filter when a rare false "seen" is cheap; never when a false "seen" loses money or data.',
      'Every fetch needs a deadline and a size cap; the web is full of servers that never finish.',
      'Recrawl by observed change rate and importance; a fixed cycle wastes most fetches.',
    ],
    misconceptions: [
      { myth: 'Crawling is limited by bandwidth, so more fetchers means a faster crawl.', reality: 'Politeness limits each host, so speed comes from crawling many hosts in parallel. More fetchers aimed at the same few hosts only gets you blocked.' },
      { myth: 'If URL dedupe works, the crawler will not fetch the same thing twice.', reality: 'Many different URLs serve the same or nearly the same content. You need content fingerprints too, and budgets for sites that generate endless new URLs.' },
    ],
    models: ['estimate-first', 'find-the-bottleneck', 'think-like-an-attacker'],
  },
  modelNote: 'A conceptual model: page counts, sizes, false-positive rates and percentages are illustrative round numbers, packet rates are slowed down so they can be followed, and hostnames such as blog.example are placeholders.',
}
