import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Laid out in screen space: sx grows to the right of the screen, sy grows down it.
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })
/** Where each server stands: one column, far enough apart that tags clear the label above. */
const SERVER_AT = { s1: at(2, -21), s2: at(2, 0), s3: at(2, 21) } as const
const watchers = (count = 6, label = '1,000 watching', extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', ...at(-23, 9), count, label, sub: 'auction #7 page', ...extra,
})
const ana = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'user', ...at(-22, -8), label: 'Ana', sub: 'places a bid', ...extra })
const server = (id: keyof typeof SERVER_AT, label: string, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', ...SERVER_AT[id], label, sub: 'Go', go: 'http.Server', load: 0.3, ...extra,
})
const db = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'db', ...at(14, -19), label: 'auctions db', sub: 'bids, in order', ...extra })

/** One server: Ana bids, watchers connect over `wl`. */
const single = (opts: {
  watchers?: SceneEntity
  s2?: Partial<SceneEntity>
  wl?: Partial<SceneLink>
  wlFrom?: 's2' | 'watchers'
  flows?: Scene['flows']
}): Scene => ({
  entities: { ana: ana(), watchers: opts.watchers ?? watchers(), s2: server('s2', 'auction server', opts.s2), db: db() },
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
    lb: { kind: 'lb', ...at(-9, 0), label: 'Load balancer', sub: 'long-lived connections', ...extra.lb },
    s1: server('s1', 'server 1', { tags: [{ text: '100k sockets', icon: 'network' }], ...extra.s1 }),
    s2: server('s2', 'server 2', { tags: [{ text: '100k sockets', icon: 'network' }], ...extra.s2 }),
    s3: server('s3', 'server 3', { tags: [{ text: '100k sockets', icon: 'network' }], ...extra.s3 }),
    db: db(),
    ...(withBus ? { bus: { kind: 'topic' as const, ...at(14, 0), label: 'pub/sub', sub: 'channel auction:7', ...extra.bus } } : {}),
  },
  links: {
    al: { from: 'ana', to: 'lb' },
    wl: { from: 'watchers', to: 'lb', label: 'WebSocket', via: [[-16, -3]] },
    l1: { from: 's1', to: 'lb' },
    l2: { from: 's2', to: 'lb' },
    l3: { from: 's3', to: 'lb' },
    sd: { from: 's1', to: 'db' },
    ...(withBus
      ? {
          b1: { from: 's1', to: 'bus', style: 'dashed' as const },
          b2: { from: 's2', to: 'bus', style: 'dashed' as const },
          b3: { from: 's3', to: 'bus', style: 'dashed' as const },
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
    { text: 'Offline clients and catch-up from stored data', step: 8 },
    { text: 'Presence with heartbeats and expiring keys', step: 9 },
    { text: 'Securing, measuring and deploying long-lived connections', step: 10 },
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
      predict: { question: '300,000 people each poll every 3 seconds. Roughly how many requests per second hit the servers?', hint: 'Divide watchers by the interval.' },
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
      predict: { question: 'Ana\'s bid reaches server 1. How do watchers whose sockets live on server 2 find out about it?', hint: 'Server 1 holds none of their connections.' },
      body: [
        'Ana\'s bid lands on server 1. Server 1 can push to its own 100,000 sockets, but the watchers on servers 2 and 3 never hear about it. Each server only knows the connections it holds.',
        'So the servers talk through **pub/sub**. After saving the bid, server 1 publishes it on channel `auction:7` (Redis pub/sub, NATS or a broker topic). Every server subscribes, receives the bid and pushes it to its own local sockets.',
        'A message for **one** person, such as "you have been outbid", needs to know which server holds that person\'s socket. Either keep a connection registry in a key-value store (`user:ben → server 3`, written on connect, removed on disconnect, with an expiry in case a server dies), or give every user a channel such as `user:ben` that only the server holding Ben subscribes to.',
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
      predict: { question: 'Ben\'s phone is offline while three bids happen. When it reconnects, where should those three bids come from?', hint: 'No server was holding a socket for him.' },
      body: [
        'Ben\'s phone loses signal for a minute and misses three bids. No server held a socket for him, so nothing was pushed. That is fine, because every bid was **saved first**. When the phone reconnects it sends the last sequence number it saw, and the server replies with everything newer from the database.',
        'Catch-up has a limit. If Ben was away for a day, replaying thousands of events is slower than sending a fresh snapshot, so cap the replay (say, the last 500 events or 10 minutes) and send "reload the current state" beyond that.',
      ],
      callout: { kind: 'insight', text: 'Push is an optimisation. The stored data, fetched on reconnect, is the source of truth.' },
      changes: ['− Ben offline for a minute', '+ Catch-up from last sequence', '+ Snapshot when the gap is too big'],
      metrics: { delay: 60, rps: 200, conns: 299999, empty: 0 },
      scene: {
        ...cluster(),
        entities: {
          ...cluster().entities,
          ben: { kind: 'phone', ...at(-22, 25), label: 'Ben', sub: 'last seen seq 1041', state: 'off', tags: [{ text: 'offline · tunnel', tone: 'gray', icon: 'ban' }] },
          db: db({ tags: [{ text: 'saved: 1042–1044', tone: 'green', icon: 'database' }] }),
        },
        links: {
          ...cluster().links,
          bl: { from: 'ben', to: 'lb', style: 'cut', via: [[-4.5, 2]] },
        },
        flows: [
          ...(cluster().flows ?? []),
          { route: ['bl'], rate: 0.4, kind: 'fail' },
        ],
      },
    },
    {
      short: 'Presence',
      chapter: 'technique',
      title: 'Presence: who is here right now',
      body: [
        '"312 people watching" and the green dot next to a seller look simple, but nobody tells the server when they leave. Phones lose signal, laptops sleep, tabs crash. A clean "goodbye" message is a bonus, never something to rely on.',
        'So presence is built on **heartbeats and expiry**. Each server refreshes a key per connected user every 30 seconds, such as `presence:auction7:ben`, with a 60-second expiry. If the heartbeats stop, the key simply disappears. The count is "keys that still exist", so it can be up to a minute stale, which nobody minds.',
        'Watch the cost: presence changes far more often than bids. Do not broadcast every arrival and departure to 300,000 screens. Send the count every few seconds, and show individual dots only to the people who can see them, such as the seller\'s own contacts.',
      ],
      callout: { kind: 'tip', text: 'Presence should be cheap and approximate. If a feature needs an exact answer ("is Ben definitely online before I charge him?"), it is not a presence question.' },
      changes: ['+ presence store with 60 s expiry', '+ Heartbeat from each server', '~ Count sent every few seconds, not per change'],
      metrics: { delay: 60, rps: 200, conns: 300000, empty: 0 },
      scene: {
        ...cluster(),
        entities: {
          ...cluster().entities,
          presence: { kind: 'kv', ...at(14, 22), label: 'presence', sub: 'keys expire after 60 s', state: 'new', tags: [{ text: '312 watching', icon: 'users' }, { text: 'heartbeat 30 s', icon: 'heart' }] },
        },
        links: {
          ...cluster().links,
          hb2: { from: 's2', to: 'presence', style: 'beat' },
          hb3: { from: 's3', to: 'presence', style: 'beat' },
        },
        flows: [
          ...(cluster().flows ?? []),
          { route: ['hb2'], rate: 0.5, kind: 'ping', bounce: true },
          { route: ['hb3'], rate: 0.5, kind: 'ping', bounce: true },
        ],
      },
    },
    {
      short: 'Operate',
      chapter: 'technique',
      title: 'Running 300,000 sockets safely',
      body: [
        '**Security.** Authenticate during the upgrade request, with a short-lived token, and re-check it when it expires; a socket can outlive the session that opened it. Browsers do not apply CORS to WebSockets, so check the `Origin` header yourself. Cap message size and messages per second on every connection, because one socket can be a firehose.',
        '**Measurement.** Requests per second no longer describe health. Track open connections per server, **delivery lag** (bid saved to message written to the socket, at p99), messages dropped for slow clients and the reconnect rate. A spike in reconnects usually means a deploy, a balancer timeout or a network problem.',
        '**Deploys.** Do not kill a server holding 100,000 sockets. Stop sending it new connections, tell its clients to reconnect, spread over a few minutes, and let them land on the other servers. Keep enough spare capacity to absorb one server\'s worth of clients.',
      ],
      callout: { kind: 'warn', text: 'An idle timeout on the balancer that is shorter than your ping interval silently cuts every quiet connection. Make the ping interval comfortably shorter than every timeout on the path.' },
      changes: ['+ Token and Origin check on upgrade', '+ Per-connection limits', '+ Delivery lag and reconnect metrics', '~ Server 3 draining for a deploy'],
      metrics: { delay: 60, rps: 200, conns: 300000, empty: 0 },
      scene: {
        entities: {
          ...cluster({
            lb: { tags: [{ text: 'token on upgrade', icon: 'key' }, { text: 'Origin check', icon: 'shield' }] },
            s3: { state: 'slow', load: 0.15, tags: [{ text: 'draining for deploy', tone: 'amber', icon: 'hourglass' }] },
          }).entities,
          mon: { kind: 'monitor', ...at(14, 22), label: 'metrics', sub: 'per server', state: 'new', tags: [{ text: 'p99 lag 60 ms', icon: 'gauge' }, { text: 'reconnects 40/s', icon: 'refresh' }] },
        },
        links: {
          ...cluster().links,
          m2: { from: 's2', to: 'mon', style: 'dashed' },
        },
        flows: [
          { route: ['al', 'l1'], rate: 0.6, kind: 'mine' },
          { route: ['sd'], rate: 0.6, kind: 'write' },
          { route: ['b1'], rate: 0.6, kind: 'msg' },
          { route: [['b1', 'b2']], pick: 'rr', rate: 1.2, kind: 'msg' },
          { route: [['l1', 'l2'], 'wl'], pick: 'rr', rate: 2.4, kind: 'msg' },
          { route: ['m2'], rate: 0.5, kind: 'ping' },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'The server cannot open a connection to a browser, so every technique reuses one the client opened. Polling is simple but wasteful at scale. Long polling holds a request until there is news. SSE streams one endless response, server to client. WebSockets carry messages both ways. At scale you plan for connections held, fan out between servers with pub/sub, store first and let clients catch up after a disconnect. Presence rides on heartbeats and expiring keys, and running it well means auth on upgrade, per-connection limits, delivery-lag metrics and slow, drained deploys.',
        'The fan-out between servers is pub/sub at work; see **Pub/Sub & Events** for how topics and subscribers behave.',
      ],
      metrics: { delay: 60, rps: 200, conns: 300000, empty: 0 },
      scene: cluster(),
    },
  ],
  lessons: ['l5-websockets', 'l5-websocket-hub', 'l5-responses-streaming', 'l3-context-http', 'b8-design-chat', 'b8-design-notifications'],
  goTakeaway:
    'Go is unusually good at holding many connections: each long poll, SSE stream or WebSocket is a goroutine blocked in `select` on a channel and the request context, and goroutines are cheap. Use `http.NewResponseController` to flush SSE events and adjust write deadlines per handler, give each socket a buffered send channel with a writer goroutine, broadcast with non-blocking sends so slow clients get dropped instead of stalling everyone, and bridge servers by subscribing to a pub/sub channel in a goroutine that feeds the local hub.',
  thinking: {
    model: 'The client must open the channel, so every design is a trade between how long a connection stays open and how much empty traffic you send. Push is only a fast path: the saved data is the truth, and clients must be able to catch up from it.',
    questions: [
      'Who needs to send: only the server, or the client too, and how often?',
      'How fresh must updates be: seconds, or milliseconds?',
      'How many clients are connected at the peak, and how many updates per second go to each?',
      'Which server holds each connection, and how does an update reach the others?',
      'What happens when a client disconnects for a minute, or a day?',
    ],
    approach: [
      'Start with polling and work out its cost at peak: clients divided by interval, and the share of empty answers.',
      'If that is too slow or too wasteful, pick SSE for one-way feeds and WebSockets only when clients send often.',
      'Size for connections held, not requests: sockets per server, memory per socket, spare room for one server failing.',
      'Fan out between servers with pub/sub, and route one-user messages through a registry or per-user channel.',
      'Store every event with a sequence number first, so a reconnecting client asks for "everything after N".',
    ],
    rulesOfThumb: [
      'Slow-changing data (build status, parcel tracking) is fine with polling every 10–30 seconds.',
      'One-way feed: SSE. Frequent client messages: WebSockets. Long polling is the fallback when proxies get in the way.',
      'Drop or disconnect a slow client rather than let it block a broadcast; it can resync from stored data.',
      'Reconnects need exponential backoff with jitter, or a deploy turns into a self-made traffic spike.',
    ],
    misconceptions: [
      { myth: 'WebSockets are always the best real-time choice.', reality: 'They add state, balancer settings and libraries. SSE or polling is simpler and often enough when the client rarely sends.' },
      { myth: 'If a message was pushed, the client has it.', reality: 'Phones drop off without notice. Delivery is only reliable when clients catch up from stored, sequenced data.' },
    ],
    models: ['where-is-the-state', 'estimate-first', 'what-if-it-fails'],
  },
  modelNote: 'A conceptual model: watcher counts, request rates and delays are illustrative, per-server connection capacity depends heavily on tuning and message rates, and all updates are slowed down so you can follow them.',
}
