import type { Scene, SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const browser = (tags?: SceneTag[], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'browser', x: -9, y: 3, label: 'Reader’s browser', sub: 'recipes.example', tags, ...extra,
})
const dns = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'dns', x: -9, y: -5, label: 'DNS resolver', sub: 'caches answers', ...extra,
})
const api = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 0, y: 3, label: 'Recipes API', sub: 'Go service', go: 'http.Server', load: 0.2, ...extra,
})
const db = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: 8, y: 3, label: 'Postgres', sub: 'recipes table', load: 0.15, ...extra,
})
const links = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  q: { from: 'browser', to: 'dns', style: 'dashed', ...extra.q },
  h: { from: 'browser', to: 'api', ...extra.h },
  s: { from: 'api', to: 'db', ...extra.s },
})
const fullTrip = (rate = 0.9, extra = {}) => [{ route: ['h', 's'], rate, back: true, ...extra }]
const whole = (browserTags?: SceneTag[], hLabel?: string): Scene => ({
  entities: { browser: browser(browserTags), dns: dns(), api: api(), db: db() },
  links: links({ q: { style: 'off' }, h: { label: hLabel } }),
  flows: fullTrip(),
})
const ready: SceneTag = { text: 'page ready', tone: 'green', icon: 'check' }

export const story: Story = {
  id: 'request-journey',
  part: 'foundations',
  title: 'How a Request Travels',
  summary: 'DNS, a connection, the request, the database and the way back: where every millisecond goes.',
  minutes: 11,
  level: 'beginner',
  metrics: [
    { id: 'rtt', label: 'Round trip', unit: 'ms', good: 'low' },
    { id: 'dns', label: 'DNS', unit: 'ms', good: 'low' },
    { id: 'connect', label: 'Connect', unit: 'ms', good: 'low' },
    { id: 'server', label: 'Server work', unit: 'ms', good: 'low' },
    { id: 'total', label: 'Page ready', unit: 'ms', good: 'low' },
  ],
  legend: ['req', 'res', { kind: 'ping', label: 'handshake' }, { kind: 'slow', label: 'slow query' }],
  goals: [
    { text: 'What DNS does and why answers are cached', step: 1 },
    { text: 'Why opening a connection costs round trips', step: 2 },
    { text: 'What a Go handler does with the request', step: 3 },
    { text: 'Where the milliseconds of one page load go', step: 4 },
    { text: 'Reusing connections and HTTP/2', step: 5 },
    { text: 'Two cases: a slow query and a distant reader', step: 7 },
    { text: 'Measuring real readers at the percentiles, not one trace', step: 9 },
  ],
  steps: [
    {
      short: 'One click',
      chapter: 'setup',
      title: 'A reader clicks a recipe',
      body: [
        'Our recipe site is a Go API in front of a Postgres database. A reader taps a link to `recipes.example/recipes/42`, and under a fifth of a second later the page is on screen.',
        'Readers say it sometimes feels slow. Before we change anything, we follow that one click from start to finish and write down what each part costs.',
      ],
      callout: { kind: 'insight', text: 'You cannot speed up what you have not measured. Most "slow" pages are slow somewhere other than you expect.' },
      metrics: { rtt: 40, dns: '—', connect: '—', server: '—', total: '—' },
      scene: {
        entities: {
          browser: browser([{ text: 'GET /recipes/42', tone: 'blue', icon: 'globe' }]),
          dns: dns({ state: 'ghost' }),
          api: api({ state: 'ghost', load: 0 }),
          db: db({ state: 'ghost', load: 0 }),
        },
      },
    },
    {
      short: 'DNS',
      chapter: 'technique',
      title: 'First, find the address',
      body: [
        'Networks deliver packets to numeric IP addresses, not names. So the browser asks a **DNS resolver** which address belongs to `recipes.example`. Here the answer takes 25 ms.',
        'Every answer carries a **TTL** (time to live) set by the domain owner. The browser, the operating system and the resolver all keep the answer until it expires, so the next lookups cost nothing.',
      ],
      callout: { kind: 'tip', text: 'A short TTL lets you move traffic quickly; a long TTL saves lookups. Lower it a day before a planned move.' },
      changes: ['+ DNS resolver', '+ Lookup: 25 ms', '~ Answer cached for its TTL'],
      metrics: { rtt: 40, dns: 25, connect: '—', server: '—', total: 25 },
      scene: {
        entities: {
          browser: browser(),
          dns: dns({ tags: [{ text: 'TTL 300 s', icon: 'clock' }] }),
          api: api({ state: 'ghost', load: 0 }),
          db: db({ state: 'ghost', load: 0 }),
        },
        links: { q: { from: 'browser', to: 'dns', label: 'where is recipes.example?' } },
        flows: [{ route: ['q'], rate: 0.8, back: true }],
      },
    },
    {
      short: 'Handshakes',
      chapter: 'technique',
      title: 'Open a connection: two round trips',
      predict: {
        question: 'The address is known. How many round trips does a brand-new HTTPS connection cost before the request itself can be sent?',
        hint: 'One to agree on the connection, then count what encryption needs with TLS 1.3.',
      },
      body: [
        'Now the browser connects to that address. TCP needs one **round trip** to agree on a connection. TLS 1.3 then needs one more to agree on encryption keys. Older TLS 1.2 needed two.',
        'A round trip here is 40 ms, so we spend 80 ms before the request itself is even sent. Your server is not doing any of your work yet.',
      ],
      callout: { kind: 'insight', text: 'Round-trip time depends on distance and the network path, not on how fast your server is.' },
      changes: ['+ Recipes API', '~ DNS answer now cached', '+ TCP + TLS 1.3: 2 × 40 ms = 80 ms'],
      metrics: { rtt: 40, dns: 25, connect: 80, server: '—', total: 105 },
      scene: {
        entities: { browser: browser(), dns: dns(), api: api({ load: 0.1 }), db: db({ state: 'ghost', load: 0 }) },
        links: { q: { from: 'browser', to: 'dns', style: 'off' }, h: { from: 'browser', to: 'api', label: 'TCP, then TLS' } },
        flows: [{ route: ['h'], kind: 'ping', bounce: true, rate: 1.2 }],
      },
    },
    {
      short: 'Handler',
      chapter: 'technique',
      title: 'Your Go handler runs',
      body: [
        '`GET /recipes/42` crosses the open connection (one more round trip, there and back). Go’s `net/http` runs each request’s handler on its own **goroutine**, so thousands of readers can be served at once.',
        'The handler spends about 6 ms on its own logic and 12 ms waiting for one query to Postgres. Server work in total: 18 ms.',
      ],
      callout: { kind: 'tip', text: 'Pass `r.Context()` to the database. If the reader closes the tab, the context is cancelled and the query can stop early.' },
      changes: ['+ Postgres', '+ Request round trip: 40 ms', '+ Handler 6 ms + query 12 ms'],
      metrics: { rtt: 40, dns: 25, connect: 80, server: 18, total: 163 },
      scene: {
        entities: { browser: browser(), dns: dns(), api: api({ load: 0.3, tags: [{ text: '6 ms Go code', icon: 'go' }] }), db: db({ tags: [{ text: '12 ms query', icon: 'database' }] }) },
        links: links({ q: { style: 'off' }, h: { label: 'GET /recipes/42' } }),
        flows: fullTrip(0.8),
      },
      go: {
        code: `func (a *App) recipe(w http.ResponseWriter, r *http.Request) {
	var rec Recipe
	err := a.db.QueryRowContext(r.Context(),
		"SELECT title, body FROM recipes WHERE id = $1", r.PathValue("id"),
	).Scan(&rec.Title, &rec.Body)
	if errors.Is(err, sql.ErrNoRows) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(rec)
}`,
        caption: 'Registered with `mux.HandleFunc("GET /recipes/{id}", app.recipe)`. The query gets the request’s context, so a reader who gives up cancels the database work too.',
        lesson: 'l3-context-http',
      },
    },
    {
      short: 'Time spent',
      chapter: 'insight',
      title: 'Where the 178 ms went',
      body: [
        'The response takes another 15 ms to download, and the page is ready after **178 ms**: 25 DNS + 80 connect + 40 request round trip + 18 server + 15 download.',
        'Only 18 ms of that was our code and our database. The other 160 ms was messages crossing the network. Faster Go code would barely change what the reader feels.',
      ],
      callout: { kind: 'insight', text: 'On a first visit, round trips usually cost more than server work. Count them before you optimise code.' },
      changes: ['+ Download: 15 ms', '~ Page ready after 178 ms', '~ Network 160 ms, server 18 ms'],
      metrics: { rtt: 40, dns: 25, connect: 80, server: 18, total: 178 },
      scene: whole([ready, { text: '178 ms', tone: 'green', icon: 'timer' }], 'network: 160 ms'),
      go: {
        code: `start := time.Now()
at := func(step string) { log.Printf("%-10s %v", step, time.Since(start)) }
trace := &httptrace.ClientTrace{
	DNSDone:              func(httptrace.DNSDoneInfo) { at("dns") },
	ConnectDone:          func(_, _ string, _ error) { at("tcp") },
	TLSHandshakeDone:     func(tls.ConnectionState, error) { at("tls") },
	GotFirstResponseByte: func() { at("first byte") },
}
req, err := http.NewRequest(http.MethodGet, "https://recipes.example/recipes/42", nil)
if err != nil {
	log.Fatal(err)
}
req = req.WithContext(httptrace.WithClientTrace(req.Context(), trace))
resp, err := http.DefaultClient.Do(req)
if err != nil {
	log.Fatal(err)
}
defer resp.Body.Close()
io.Copy(io.Discard, resp.Body)
at("done")`,
        caption: '`net/http/httptrace` calls your hooks as each phase finishes, so a Go client can print its own breakdown of DNS, connect, TLS and waiting.',
        lesson: 'l3-http-client-production',
      },
    },
    {
      short: 'Reuse',
      chapter: 'solution',
      title: 'The second click is much cheaper',
      predict: {
        question: 'The reader clicks a second recipe a minute later. Which costs from the first visit disappear, and which stay?',
        hint: 'Think about what the browser kept from last time: an answer and a connection.',
      },
      body: [
        'The reader clicks another recipe. The address is still cached, so DNS costs 0 ms. The browser kept the connection open (**keep-alive**), so the handshakes cost 0 ms too.',
        'What is left: one round trip, server work and the download. 40 + 18 + 15 = **73 ms**, less than half of the first visit.',
      ],
      callout: { kind: 'tip', text: 'Your Go services are clients too. Share one `http.Client` so its connections get reused; a new client per call pays the handshakes every time.' },
      changes: ['~ DNS 25 → 0 ms (cached)', '~ Connect 80 → 0 ms (kept open)', '~ Page ready 178 → 73 ms'],
      metrics: { rtt: 40, dns: 0, connect: 0, server: 18, total: 73 },
      scene: whole([{ text: 'connection reused', tone: 'violet', icon: 'replay' }, { text: '73 ms', tone: 'green', icon: 'timer' }], 'kept open'),
      go: {
        code: `// One client for the whole program. Its Transport keeps idle
// connections open and reuses them for later requests.
var client = &http.Client{
	Timeout: 5 * time.Second,
	Transport: &http.Transport{
		MaxIdleConnsPerHost: 32,
		IdleConnTimeout:     90 * time.Second,
	},
}

func fetch(ctx context.Context, url string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	return io.ReadAll(resp.Body) // read to the end so the connection can be reused
}`,
        caption: 'A connection goes back to the pool only after the body is read and closed. Forgetting either quietly turns every call into a fresh handshake.',
        lesson: 'l3-http-client-production',
      },
    },
    {
      short: 'More files',
      chapter: 'technique',
      title: 'Thirty more files on one connection',
      body: [
        'The HTML names about 30 other files: images, CSS, scripts, fonts. With HTTP/1.1 a connection carries one request at a time, so browsers open around six connections per site and queue the rest.',
        '**HTTP/2** sends all of them at once as separate streams over the single connection we already opened. **HTTP/3** goes a step further: it runs over QUIC on UDP and folds the transport and TLS handshakes into one round trip.',
      ],
      callout: { kind: 'tip', text: 'Fewer bytes still matter: compress text, size images for the screen, and lazy-load what is below the fold.' },
      changes: ['+ 30 asset requests', '~ Multiplexed over one HTTP/2 connection', '~ No new handshakes'],
      metrics: { rtt: 40, dns: 0, connect: 0, server: 18, total: 73 },
      scene: {
        entities: { browser: browser([{ text: '30 files, 1 conn', tone: 'violet', icon: 'layers' }]), dns: dns(), api: api({ load: 0.35, tags: [{ text: 'HTTP/2', icon: 'split' }] }), db: db() },
        links: links({ q: { style: 'off' }, h: { label: 'many streams at once' } }),
        flows: [{ route: ['h'], rate: 4.5, back: true, speed: 1.3 }],
      },
    },
    {
      short: 'Slow query',
      chapter: 'case',
      title: 'Case: one new query',
      body: [
        'A "similar recipes" box ships. Its query compares the current recipe with every other row on each page view, and Postgres now takes **350 ms** to answer.',
        'The network did not change at all. A warm click goes from 73 ms to 40 + 356 + 15 = **411 ms**, and every bit of the extra time sits at the database.',
      ],
      callout: { kind: 'warn', text: 'Measure each phase before guessing. Here an index or a precomputed table fixes it; a CDN or a faster server would not.' },
      changes: ['+ "Similar recipes" query', '~ Query 12 → 350 ms', '~ Server work 18 → 356 ms', '~ Page ready 73 → 411 ms'],
      metrics: { rtt: 40, dns: 0, connect: 0, server: 356, total: 411 },
      scene: {
        entities: {
          browser: browser([{ text: '411 ms', tone: 'amber', icon: 'timer' }]),
          dns: dns(),
          api: api({ load: 0.25, tags: [{ text: 'waiting on db', tone: 'amber', icon: 'hourglass' }] }),
          db: db({ load: 0.9, state: 'slow', tags: [{ text: 'full scan · 350 ms', tone: 'red', icon: 'search' }] }),
        },
        links: links({ q: { style: 'off' }, s: { label: 'similar recipes' } }),
        flows: [{ route: ['h'], rate: 0.6, back: true }, { route: ['s'], kind: 'slow', rate: 0.6, back: true, speed: 0.5 }],
      },
    },
    {
      short: 'Far away',
      chapter: 'case',
      title: 'Case: a reader on another continent',
      predict: {
        question: 'The round trip grows from 40 ms to 200 ms. Which phases of the first visit grow, and which stay exactly the same?',
        hint: 'Server work does not know where the reader is. Everything that crosses the ocean does.',
      },
      body: [
        'The query is fixed. Now a reader in Toronto opens the site, which runs in Mumbai. A round trip there and back is now about **200 ms** instead of 40.',
        'First visit: 25 DNS + 400 connect + 200 request + 18 server + 40 download = **683 ms**. Same code, same server, almost four times slower. The download grows too, because TCP raises its sending rate one round trip at a time.',
      ],
      callout: { kind: 'tip', text: 'Cut round trips (TLS 1.3, HTTP/3, keep-alive) and move the work closer: a CDN for static files, or a second region near the readers.' },
      changes: ['~ Reader in Toronto, server in Mumbai', '~ Round trip 40 → 200 ms', '~ Connect 80 → 400 ms', '~ Page ready 178 → 683 ms'],
      metrics: { rtt: 200, dns: 25, connect: 400, server: 18, total: 683 },
      scene: {
        entities: {
          browser: browser([{ text: 'Toronto', icon: 'globe' }, { text: '683 ms', tone: 'red', icon: 'timer' }], { x: -15 }),
          dns: dns({ x: -15 }),
          api: api({ tags: [{ text: 'Mumbai', icon: 'globe' }] }),
          db: db(),
        },
        links: links({ q: { style: 'off' }, h: { label: '≈ 200 ms per round trip' } }),
        flows: fullTrip(0.8, { speed: 0.45 }),
      },
    },
    {
      short: 'Measure all',
      chapter: 'technique',
      title: 'One trace is an anecdote',
      body: [
        'Everything so far came from one click on one good connection. Real readers sit on phones, hotel Wi-Fi and other continents, so the same page has a **distribution** of load times. Track the p50, p95 and p99, not the average: the slowest 5% are often your most loyal readers on bad networks.',
        'Measure from both ends. On the server, record a latency histogram per route and a trace span for each query, so a slow p99 points at a phase. In the browser, the Navigation Timing API reports DNS, connect, TLS and first byte for every real visit (real user monitoring). A `Server-Timing` response header such as `db;dur=12` shows your server phases right in the browser\'s developer tools.',
      ],
      callout: { kind: 'insight', text: 'Time to first byte minus server time is roughly the network\'s share. If p99 TTFB is high but server spans are fast, look at distance, handshakes or queuing in front of the service.' },
      changes: ['+ Latency histogram per route', '+ Trace span per query', '+ Real user timings from browsers', '~ Watch p95 and p99, not one sample'],
      metrics: { rtt: 40, dns: 25, connect: 80, server: 18, total: 178 },
      scene: {
        entities: {
          browser: browser([{ text: 'p50 178 · p99 900 ms', tone: 'amber', icon: 'gauge' }]),
          dns: dns(),
          api: api({ tags: [{ text: 'Server-Timing: db;dur=12', icon: 'timer' }] }),
          db: db(),
          mon: { kind: 'monitor', x: 8, y: -4, label: 'Metrics + traces', sub: 'p50 / p95 / p99', state: 'new', tags: [{ text: 'per phase', icon: 'activity' }] },
        },
        links: { ...links({ q: { style: 'off' } }), m: { from: 'api', to: 'mon', style: 'dashed', label: 'spans, histograms' } },
        flows: [...fullTrip(0.8), { route: ['m'], rate: 0.6 }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'DNS turns a name into an address and caches it. TCP and TLS cost round trips before any work starts, so keep connections open and reuse them. Your Go handler and database are often the smallest slice, until one slow query takes over. Distance multiplies every round trip. And one trace is only a sample: judge the page by the p95 and p99 of real readers.',
        'So far we followed one reader. Next, thousands arrive at once: **Latency & Throughput**.',
      ],
      metrics: { rtt: 40, dns: 25, connect: 80, server: 18, total: 178 },
      scene: whole([ready], '25 + 80 + 40 + 18 + 15 ms'),
    },
  ],
  lessons: ['b1-net-dns', 'b1-net-tcp-udp', 'b1-web-tls', 'b1-web-http', 'l3-http-client-production', 'l7-tracing-reading'],
  goTakeaway:
    'In Go you see both ends of this journey. On the server, `net/http` runs each request on a goroutine and hands you `r.Context()`, which you pass to every database call so abandoned requests stop working. On the client, one shared `http.Client` reuses connections through its `Transport` (read and close every body), and `net/http/httptrace` tells you exactly how long DNS, connect, TLS and the first byte took.',
  modelNote: 'A conceptual model: every number is illustrative, real round trips vary from moment to moment, and packets are slowed down so you can follow them.',
  thinking: {
    model:
      'A page load is a chain of round trips with a little work at the end. Count the round trips, multiply by the distance, add server time, and spend your effort on whichever term is biggest.',
    questions: [
      'Is this a first visit or a warm one, with DNS cached and a connection already open?',
      'How many round trips happen before the first byte arrives?',
      'What is the round-trip time for this reader, and where are they?',
      'How much of the total is server work, and how much of that is waiting on a query or a call?',
      'Which phase changed since the page was last fast?',
      'Am I looking at one sample, or the p95 and p99 of real readers?',
    ],
    approach: [
      'Write the timeline as phases: DNS, connect, TLS, request, server, download.',
      'Put a measured number on each phase, from httptrace, browser timings or server spans.',
      'Find the biggest term and name what drives it: distance, the number of round trips, or work.',
      'Attack that driver: reuse connections, TLS 1.3 or HTTP/3 for round trips; a CDN or nearer region for distance; an index or cache for work.',
      'Measure again at the percentile readers feel, and keep the per-phase metrics so the next regression points at itself.',
    ],
    rulesOfThumb: [
      'On a first visit the network usually outweighs server work; a slow query flips that.',
      'A new HTTPS connection costs at least two round trips with TLS 1.3; reuse connections everywhere, including between your own services.',
      'Hundreds of milliseconds of server time almost always mean waiting on something, not CPU.',
      'Distance multiplies every round trip, so cut round trips before you speed up code for far-away readers.',
    ],
    misconceptions: [
      { myth: 'A faster server makes every page faster.', reality: 'If 160 of 178 ms are network round trips, faster code changes little. Fix the biggest phase.' },
      { myth: 'HTTP/2 makes each round trip quicker.', reality: 'It removes queuing and extra connections by sending many requests at once. Each round trip still costs the same distance.' },
    ],
    models: ['follow-one-request', 'first-principles-physics', 'measure-before-optimizing'],
  },
}
