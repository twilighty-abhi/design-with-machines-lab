import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const watchers = (count = 6, label = '1,000 watching', extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: -11, y: 2, count, label, sub: 'auction #7 page', ...extra,
})
const ana = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'user', x: -11, y: -5, label: 'Ana', sub: 'places a bid', ...extra })
const server = (y: number, label: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 0, y, label, sub: 'Go', go: 'http.Server', load: 0.3, ...extra,
})
const db = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'db', x: 6, y: 3, label: 'auctions db', sub: 'bids, in order', ...extra })

/** One server: Ana bids, watchers connect over `wl`. */
const single = (opts: {
  watchers?: SceneEntity
  s2?: Partial<SceneEntity>
  wl?: Partial<SceneLink>
  wlFrom?: 's2' | 'watchers'
  flows?: Scene['flows']
}): Scene => ({
  entities: { ana: ana(), watchers: opts.watchers ?? watchers(), s2: server(0, 'auction server', opts.s2), db: db() },
  links: {
    as: { from: 'ana', to: 's2' },
    sd: { from: 's2', to: 'db' },
    wl: opts.wlFrom === 's2' ? { from: 's2', to: 'watchers', ...opts.wl } : { from: 'watchers', to: 's2', ...opts.wl },
  },
  flows: [
    { route: ['as'], rate: 0.5, back: true },
    { route: ['sd'], rate: 0.5, kind: 'write' },
    ...(opts.flows ?? []),
  ],
})

/** Three servers behind a balancer, joined by a pub/sub channel. */
const cluster = (extra: Partial<Record<string, Partial<SceneEntity>>> = {}, withBus = true): Scene => ({
  entities: {
    ana: ana(),
    watchers: watchers(12, '300k watching'),
    lb: { kind: 'lb', x: -6, y: 0, label: 'Load balancer', sub: 'long-lived connections', ...extra.lb },
    s1: server(-5, 'server 1', { tags: [{ text: '100k sockets', icon: 'network' }], ...extra.s1 }),
    s2: server(0, 'server 2', { tags: [{ text: '100k sockets', icon: 'network' }], ...extra.s2 }),
    s3: server(5, 'server 3', { tags: [{ text: '100k sockets', icon: 'network' }], ...extra.s3 }),
    db: db(),
    ...(withBus ? { bus: { kind: 'topic' as const, x: 6, y: -4, label: 'pub/sub', sub: 'channel auction:7', ...extra.bus } } : {}),
  },
  links: {
    al: { from: 'ana', to: 'lb' },
    wl: { from: 'watchers', to: 'lb', label: 'WebSocket' },
    l1: { from: 's1', to: 'lb' },
    l2: { from: 's2', to: 'lb' },
    l3: { from: 's3', to: 'lb' },
    sd: { from: 's1', to: 'db', via: [[3, -5], [3, 3]] },
    ...(withBus
      ? {
          b1: { from: 's1', to: 'bus', style: 'dashed' as const },
          b2: { from: 's2', to: 'bus', style: 'dashed' as const },
          b3: { from: 's3', to: 'bus', style: 'dashed' as const, via: [[10, 5], [10, -4]] as [number, number][] },
        }
      : {}),
  },
  flows: withBus
    ? [
        { route: ['al', 'l1'], rate: 0.6, kind: 'mine' },
        { route: ['sd'], rate: 0.6, kind: 'write' },
        { route: ['b1'], rate: 0.6, kind: 'msg' },
        { route: [['b1', 'b2', 'b3']], pick: 'rr', rate: 1.8, kind: 'msg' },
        { route: [['l1', 'l2', 'l3'], 'wl'], pick: 'rr', rate: 2.4, kind: 'msg' },
      ]
    : [
        { route: ['al', 'l1'], rate: 0.6, kind: 'mine' },
        { route: ['sd'], rate: 0.6, kind: 'write' },
        { route: [['l1', 'l2', 'l3'], 'wl'], pick: 'rr', rate: 2.4, kind: 'msg' },
      ],
})

export const story: Story = {
  id: 'realtime-updates',
  part: 'communication',
  title: 'Real-time Updates',
  summary: 'Polling, long polling, server-sent events and WebSockets: keeping a screen live at scale.',
  minutes: 11,
  level: 'intermediate',
  metrics: [
    { id: 'delay', label: 'Update delay', unit: 'ms', good: 'low' },
    { id: 'rps', label: 'HTTP requests', unit: 'rps', good: 'low' },
    { id: 'conns', label: 'Open connections', unit: 'count' },
    { id: 'empty', label: 'Empty responses', unit: 'pct', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'msg', label: 'pushed update' },
    { kind: 'write', label: 'bid saved' },
    { kind: 'slow', label: 'held request' },
    { kind: 'mine', label: 'Ana\'s bid' },
    { kind: 'ping', label: 'heartbeat' },
    'fail',
  ],
  goals: [
    { text: 'Why the server cannot simply call the browser', step: 0 },
    { text: 'Polling and what it costs at scale', step: 2 },
    { text: 'Long polling, server-sent events and WebSockets', step: 3 },
    { text: 'Holding hundreds of thousands of connections', step: 6 },
    { text: 'Fanning out across servers with pub/sub', step: 7 },
    { text: 'Offline clients, catch-up and presence', step: 8 },
  ],
  steps: [
    {
      short: 'No push',
      chapter: 'problem',
      title: 'A new bid, and nobody hears about it',
      body: [
        'Our Go auction site shows the current price of lot #7. Ana bids 120; the server saves it. A thousand other people are looking at the old price of 110.',
        'The server cannot just call them. HTTP is request and response: the client asks, the server answers. And phones and laptops sit behind home routers, mobile networks and firewalls that refuse incoming connections. Every update has to travel over a connection the *client* opened.',
      ],
      callout: { kind: 'insight', text: 'Every real-time technique is a way to keep a client-opened channel available for the server to answer on.' },
      metrics: { delay: 'never', rps: 2000, conns: 0, empty: 0 },
      scene: single({
        s2: { tags: [{ text: 'new bid: 120', icon: 'zap' }] },
        watchers: watchers(6, '1,000 watching', { tags: [{ text: 'still sees 110', tone: 'amber', icon: 'clock' }] }),
        wlFrom: 's2',
        wl: { style: 'cut', label: 'cannot start a request' },
        flows: [{ route: ['wl'], rate: 0.5, kind: 'fail' }],
      }),
    },
    {
      short: 'Polling',
      chapter: 'technique',
      title: 'Polling: ask again every few seconds',
      body: [
        'The simplest fix: every page asks `GET /auctions/7` every 3 seconds. A new bid shows up within 3 seconds, 1.5 on average. It works with any server, proxy and browser.',
        'For things that change slowly, such as a build status or a parcel tracker, polling with a sensible interval is the right answer. Nothing to keep open, nothing new to run.',
      ],
      changes: ['+ GET every 3 s from each page', '~ Update delay ≈ 1.5 s on average'],
      metrics: { delay: 1500, rps: 330, conns: 0, empty: 95 },
      scene: single({
        s2: { tags: [{ text: 'GET /auctions/7', icon: 'refresh' }] },
        wl: { label: 'every 3 s' },
        flows: [{ route: ['wl'], rate: 2, back: true }],
      }),
    },
    {
      short: 'At scale',
      chapter: 'problem',
      title: 'Polling with 300,000 watchers',
      body: [
        'The final minutes of a famous auction draw 300,000 watchers. Each asks every 3 seconds: 100,000 requests per second. About 97% of the answers say "no change".',
        'And people want it faster. Polling every second triples the load again. With polling, freshness and cost pull in opposite directions: halve the delay, double the requests.',
      ],
      callout: { kind: 'warn', text: 'Almost all of this traffic carries no news, but it still costs a request, a goroutine and often a database read.' },
      changes: ['~ Watchers 1,000 → 300,000', '~ Requests 330/s → 100k/s', '~ Server CPU 30% → 96%'],
      metrics: { delay: 1500, rps: 100000, conns: 0, empty: 97 },
      scene: single({
        watchers: watchers(12, '300k watching'),
        s2: { load: 0.96, state: 'hot', tags: [{ text: '100k req/s', tone: 'red', icon: 'alert' }, { text: '97% unchanged', tone: 'amber' }] },
        wl: { label: 'every 3 s', fail: 0.1 },
        flows: [{ route: ['wl'], rate: 6, back: true, speed: 1.4 }],
      }),
    },
    {
      short: 'Long poll',
      chapter: 'technique',
      title: 'Long polling: hold the request until there is news',
      body: [
        'With **long polling** the server does not answer straight away. It holds the request open until a new bid arrives or about 25 seconds pass, then responds. The client immediately asks again.',
        'Updates now arrive within milliseconds and almost no response is empty. It is plain HTTP, so it works through any proxy, which is why it survives as a fallback. The cost: a fresh request after every update, and a held request per watcher.',
      ],
      callout: { kind: 'tip', text: 'Keep the hold shorter than every timeout on the path: load balancer idle timeouts, proxies and your own `http.Server.WriteTimeout`.' },
      changes: ['~ Requests held up to 25 s', '~ Update delay 1.5 s → 80 ms', '~ Requests 100k/s → 12k/s'],
      metrics: { delay: 80, rps: 12000, conns: 300000, empty: 15 },
      scene: single({
        watchers: watchers(12, '300k watching'),
        s2: { load: 0.45, tags: [{ text: 'holding until news', icon: 'hourglass' }] },
        wl: { label: 'held open' },
        flows: [{ route: ['wl'], rate: 1, kind: 'slow', back: true, speed: 0.4 }],
      }),
      go: {
        code: `func (h *Handler) waitForBid(w http.ResponseWriter, r *http.Request) {
	updates := h.hub.Subscribe(r.PathValue("id"))
	defer h.hub.Unsubscribe(updates)

	select {
	case bid := <-updates:
		json.NewEncoder(w).Encode(bid)
	case <-time.After(25 * time.Second):
		w.WriteHeader(http.StatusNoContent) // nothing new: ask again
	case <-r.Context().Done():
		// the client went away: return and free the goroutine
	}
}`,
        caption: 'A held request in Go is just a handler blocked in `select`. The request context ends when the client disconnects, so abandoned waits do not leak.',
        lesson: 'l3-context-http',
      },
    },
    {
      short: 'SSE',
      chapter: 'technique',
      title: 'Server-sent events: one response that never ends',
      body: [
        'With **server-sent events (SSE)** the client makes one request and the server never finishes the response. It writes a small text event, `data: {"price":120}`, whenever there is news, and flushes it down the open connection.',
        'Browsers have this built in as `EventSource`: it reconnects automatically and sends the last event id it saw (`Last-Event-ID`), so the server can resend what was missed. SSE is one way only, server to client, which is exactly what a price feed, a notification bell or a streamed AI answer needs.',
      ],
      callout: { kind: 'tip', text: 'Serve SSE over HTTP/2. Over HTTP/1.1 browsers allow only about six connections per site, and every open tab holds one.' },
      changes: ['~ One long response per watcher', '~ Updates pushed as text events', '~ Empty responses 15% → 0%'],
      metrics: { delay: 50, rps: 2000, conns: 300000, empty: 0 },
      scene: single({
        watchers: watchers(12, '300k watching'),
        s2: { load: 0.35, tags: [{ text: 'text/event-stream', icon: 'activity' }] },
        wlFrom: 's2',
        wl: { label: 'event stream' },
        flows: [{ route: ['wl'], rate: 1.6, kind: 'msg' }],
      }),
      go: {
        code: `func (h *Handler) stream(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	rc := http.NewResponseController(w)

	updates := h.hub.Subscribe(r.PathValue("id"))
	defer h.hub.Unsubscribe(updates)
	for {
		select {
		case bid := <-updates:
			fmt.Fprintf(w, "id: %d\\ndata: %s\\n\\n", bid.Seq, bid.JSON)
			if err := rc.Flush(); err != nil {
				return // connection gone
			}
		case <-r.Context().Done():
			return
		}
	}
}`,
        caption: '`http.ResponseController.Flush` pushes each event out immediately instead of buffering it. A long-lived stream also needs no `WriteTimeout`, or `rc.SetWriteDeadline(time.Time{})` to lift it for this handler.',
        lesson: 'l5-responses-streaming',
      },
    },
    {
      short: 'WebSockets',
      chapter: 'technique',
      title: 'WebSockets: both directions on one connection',
      body: [
        'We add live chat beside the auction, and bids should feel instant. Now the client talks a lot too. A **WebSocket** starts as an HTTP request that asks to *upgrade*; after that the same TCP connection carries messages both ways, whenever either side wants.',
        'Use WebSockets when the client sends often: chat, multiplayer games, collaborative editing, trading screens. For one-way feeds, SSE is simpler. Go\'s standard library has no WebSocket server, so Go services use a package such as `github.com/coder/websocket` or `github.com/gorilla/websocket`.',
      ],
      callout: { kind: 'warn', text: 'A socket is state on one particular server. Load balancers must allow the upgrade and long idle times, and you need application-level pings to notice dead connections.' },
      changes: ['+ Chat and bids over the socket', '~ Event stream → WebSocket', '~ Messages flow both ways'],
      metrics: { delay: 40, rps: 200, conns: 300000, empty: 0 },
      scene: single({
        watchers: watchers(12, '300k connected'),
        s2: { load: 0.4, tags: [{ text: 'WebSocket', icon: 'network' }] },
        wl: { label: 'both ways' },
        flows: [
          { route: ['wl'], rate: 1, kind: 'req' },
          { route: ['wl'], rate: 1.6, kind: 'msg', speed: 1.2 },
        ],
      }),
    },
    {
      short: 'Connections',
      chapter: 'insight',
      title: '300,000 open connections',
      body: [
        'Persistent connections change the scaling question from requests per second to **connections held**. Each socket needs a file descriptor, kernel buffers and, in Go, at least one goroutine. Goroutines start with a stack of a few kilobytes, so 100,000 per server is a realistic target for a well-tuned Go process.',
        'We spread them across three servers behind a balancer that supports long-lived connections. Deploys now matter more: restarting a server drops 100,000 sockets at once, so clients must reconnect with backoff and **jitter**, or they return in one wave.',
      ],
      callout: { kind: 'tip', text: 'Raise the open-file limit (`ulimit -n`), set idle timeouts on purpose, and drain servers slowly during deploys.' },
      changes: ['+ Load balancer', '+ Servers 1 and 3', '~ 100k sockets per server'],
      metrics: { delay: 40, rps: 200, conns: 300000, empty: 0 },
      scene: cluster({ s1: { state: 'new' }, s3: { state: 'new' }, lb: { state: 'new' } }, false),
    },
    {
      short: 'Fan-out',
      chapter: 'technique',
      title: 'Ana is on server 1; her watchers are everywhere',
      body: [
        'Ana\'s bid lands on server 1. Server 1 can push to its own 100,000 sockets, but the watchers on servers 2 and 3 never hear about it. Each server only knows the connections it holds.',
        'So the servers talk through **pub/sub**. After saving the bid, server 1 publishes it on channel `auction:7` (Redis pub/sub, NATS or a broker topic). Every server subscribes, receives the bid and pushes it to its own local sockets.',
      ],
      callout: { kind: 'insight', text: 'This is the Pub/Sub & Events story again, one level closer to the user: pub/sub between servers, sockets to the screens.' },
      changes: ['+ Pub/sub channel auction:7', '~ Server 1 publishes every bid', '~ All servers push to local sockets'],
      metrics: { delay: 60, rps: 200, conns: 300000, empty: 0 },
      scene: cluster({ bus: { state: 'new' } }),
      go: {
        code: `type Hub struct {
	mu      sync.Mutex
	clients map[*Client]struct{}
}

// Broadcast runs for every event this server receives from pub/sub.
func (h *Hub) Broadcast(msg []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		select {
		case c.send <- msg:
		default: // too slow to keep up: drop it, the client will resync
			close(c.send)
			delete(h.clients, c)
		}
	}
}`,
        caption: 'Each socket has its own writer goroutine reading `c.send`. The non-blocking send means one stalled phone cannot hold up the broadcast for everyone else.',
        lesson: 'l5-websocket-hub',
      },
    },
    {
      short: 'Offline',
      chapter: 'case',
      title: 'Case: Ben goes into a tunnel',
      body: [
        'Ben\'s phone loses signal for a minute and misses three bids. No server held a socket for him, so nothing was pushed. That is fine, because every bid was **saved first**. When the phone reconnects it sends the last sequence number it saw, and the server replies with everything newer from the database.',
        '**Presence** ("312 people watching", "Ben is online") works the same relaxed way: clients send a heartbeat every 30 seconds and a key-value store keeps each with a short expiry. Being a few seconds out of date is fine and saves a lot of traffic.',
      ],
      callout: { kind: 'insight', text: 'Push is an optimisation. The stored data, fetched on reconnect, is the source of truth.' },
      changes: ['− Ben offline for a minute', '+ Catch-up from last sequence', '+ Presence with heartbeats'],
      metrics: { delay: 60, rps: 200, conns: 299999, empty: 0 },
      scene: {
        ...cluster(),
        entities: {
          ...cluster().entities,
          ben: { kind: 'phone', x: -11, y: 8, label: 'Ben', sub: 'last seen seq 1041', state: 'off', tags: [{ text: 'offline · tunnel', tone: 'gray', icon: 'ban' }] },
          db: db({ tags: [{ text: 'saved: 1042–1044', tone: 'green', icon: 'database' }] }),
          presence: { kind: 'kv', x: 6, y: 9, label: 'presence', sub: 'expires after 60 s', tags: [{ text: '312 watching', icon: 'users' }] },
        },
        links: {
          ...cluster().links,
          bl: { from: 'ben', to: 'lb', style: 'cut' },
          hb: { from: 's3', to: 'presence', style: 'beat' },
        },
        flows: [
          ...(cluster().flows ?? []),
          { route: ['bl'], rate: 0.4, kind: 'fail' },
          { route: ['hb'], rate: 0.6, kind: 'ping', bounce: true },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'The server cannot open a connection to a browser, so every technique reuses one the client opened. Polling is simple but wasteful at scale. Long polling holds a request until there is news. SSE streams one endless response, server to client. WebSockets carry messages both ways. At scale you plan for connections held, fan out between servers with pub/sub, store first and let clients catch up after a disconnect.',
        'The fan-out between servers is pub/sub at work; see **Pub/Sub & Events** for how topics and subscribers behave.',
      ],
      metrics: { delay: 60, rps: 200, conns: 300000, empty: 0 },
      scene: cluster(),
    },
  ],
  lessons: ['l5-websockets', 'l5-websocket-hub', 'l5-responses-streaming', 'l3-context-http', 'b8-design-chat', 'b8-design-notifications'],
  goTakeaway:
    'Go is unusually good at holding many connections: each long poll, SSE stream or WebSocket is a goroutine blocked in `select` on a channel and the request context, and goroutines are cheap. Use `http.NewResponseController` to flush SSE events and adjust write deadlines per handler, give each socket a buffered send channel with a writer goroutine, broadcast with non-blocking sends so slow clients get dropped instead of stalling everyone, and bridge servers by subscribing to a pub/sub channel in a goroutine that feeds the local hub.',
  modelNote: 'A conceptual model: watcher counts, request rates and delays are illustrative, per-server connection capacity depends heavily on tuning and message rates, and all updates are slowed down so you can follow them.',
}
