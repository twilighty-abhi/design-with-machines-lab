import type { SceneEntity, SceneFlow, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
const base: Record<string, SceneEntity> = {
  alice: { kind: 'phone', x: -11, y: -3, label: 'Alice' },
  bob: { kind: 'phone', x: 11, y: -3, label: 'Bob' },
  carol: { kind: 'phone', x: 11, y: 4, label: 'Carol' },
  gw1: { kind: 'server', x: -6, y: -3, label: 'gateway 1', sub: 'holds WebSockets', go: 'http.Server', load: 0.5 },
  gw2: { kind: 'server', x: 6, y: -3, label: 'gateway 2', sub: 'holds WebSockets', go: 'http.Server', load: 0.5 },
  gw3: { kind: 'server', x: 6, y: 4, label: 'gateway 3', sub: 'holds WebSockets', go: 'http.Server', load: 0.5 },
  registry: { kind: 'kv', x: 0, y: -9, label: 'connections', sub: 'user → gateway' },
  bus: { kind: 'topic', x: 0, y: -4, label: 'gateway topics', sub: 'one per gateway' },
  chatsvc: { kind: 'service', x: 0, y: 1, label: 'chat-svc', sub: 'Go, stateless', go: 'ChatService', load: 0.4 },
  store: { kind: 'db', x: 0, y: 7, label: 'message store', sub: 'by chat, then seq', load: 0.4 },
  push: { kind: 'worker', x: 6, y: 10, label: 'push-svc', sub: 'APNs / FCM' },
}

const allLinks: Record<string, SceneLink> = {
  a1: { from: 'alice', to: 'gw1', label: 'WebSocket' },
  b1: { from: 'bob', to: 'gw1', label: 'WebSocket' },
  b2: { from: 'bob', to: 'gw2', label: 'WebSocket' },
  b3: { from: 'bob', to: 'gw3', via: [[9, -3], [9, 1]] },
  c3: { from: 'carol', to: 'gw3' },
  g12: { from: 'gw1', to: 'gw2', via: [[-6, -6], [6, -6]] },
  r1: { from: 'gw1', to: 'registry', style: 'beat' },
  r2: { from: 'gw2', to: 'registry', style: 'beat' },
  r3: { from: 'gw3', to: 'registry', style: 'beat', via: [[8, 4], [8, -9]] },
  g1c: { from: 'gw1', to: 'chatsvc' },
  g2c: { from: 'gw2', to: 'chatsvc' },
  cb: { from: 'chatsvc', to: 'bus' },
  bg1: { from: 'bus', to: 'gw1' },
  bg2: { from: 'bus', to: 'gw2' },
  bg3: { from: 'bus', to: 'gw3', via: [[3, -4], [3, 4]] },
  cr: { from: 'chatsvc', to: 'registry', via: [[-3, 1], [-3, -9]] },
  cs: { from: 'chatsvc', to: 'store' },
  cp: { from: 'chatsvc', to: 'push', via: [[4, 1], [4, 10]], style: 'dashed' },
  pb: { from: 'push', to: 'bob', via: [[12, 10], [12, -3]], style: 'dashed' },
}

type Over = Partial<Record<string, Partial<SceneEntity>>>
const ents = (ids: string[], o: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...o[id] }]))
const links = (ids: string[], o: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...o[id] }]))

// The core design from step 6 on: gateways, chat-svc, registry, bus, store.
const core = ['alice', 'bob', 'gw1', 'gw2', 'registry', 'bus', 'chatsvc', 'store']
const coreLinks = ['a1', 'b2', 'r1', 'r2', 'g1c', 'cb', 'bg2', 'cr', 'cs']
const deliver = (rate = 1.2): SceneFlow[] => [
  { route: ['a1', 'g1c', 'cs'], kind: 'msg', rate },
  { route: ['cb', 'bg2', 'b2'], kind: 'msg', rate },
  { route: ['cr'], kind: 'req', rate: rate / 2, back: true },
]
const beats = (ids: string[] = ['r1', 'r2']): SceneFlow[] => ids.map((id) => ({ route: [id], kind: 'ping' as const, bounce: true, rate: 0.4 }))

export const story: Story = {
  id: 'design-chat',
  part: 'whole-systems',
  title: 'Design a Chat System',
  summary: 'Persistent connections, delivery across servers, ordering, offline users and receipts.',
  minutes: 14,
  level: 'advanced',
  metrics: [
    { id: 'conns', label: 'Open connections', unit: 'count' },
    { id: 'msgs', label: 'Peak messages', unit: 'rps' },
    { id: 'p99', label: 'Delivery p99', unit: 'ms', good: 'low' },
    { id: 'lost', label: 'Messages lost', unit: 'pct', good: 'low' },
  ],
  legend: [
    { kind: 'msg', label: 'chat message' },
    { kind: 'req', label: 'lookup' },
    'res',
    { kind: 'write', label: 'stored message' },
    { kind: 'ping', label: 'heartbeat' },
    { kind: 'mine', label: 'receipt or typing' },
    { kind: 'retry', label: 'retry / reconnect' },
    'fail',
  ],
  goals: [
    { text: 'Size connections, not just messages', step: 1 },
    { text: 'Find and reach a user on another gateway', step: 5 },
    { text: 'Store first, with a sequence number per chat', step: 6 },
    { text: 'Offline delivery, push and sync from a cursor', step: 7 },
    { text: 'Retries without duplicates, and receipts as cursors', step: 9 },
    { text: 'Presence is best-effort; a gateway crash is routine', step: 12 },
  ],
  steps: [
    {
      short: 'The brief',
      chapter: 'setup',
      title: 'The brief: a messaging app',
      body: [
        'One-to-one chats and groups of up to 200 people. **Must do:** deliver messages live, keep history, notify people who are offline, show ticks for sent, delivered and read, and show who is online or typing.',
        '**Must be:** no message ever lost, messages in the same order for everyone in a chat, nothing shown twice, and live delivery in well under a second. Compare the news feed, which could be late and a little approximate. Chat has to be complete and ordered.',
      ],
      callout: { kind: 'insight', text: 'Same building blocks as the feed, opposite priorities. The brief, not the components, decides the design.' },
      scene: {
        entities: ents(['alice', 'bob', 'chatsvc'], { chatsvc: { label: 'chat', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined } }),
        links: { ac: { from: 'alice', to: 'chatsvc', style: 'dashed' }, cb: { from: 'chatsvc', to: 'bob', style: 'dashed' } },
        flows: [{ route: ['ac', 'cb'], kind: 'msg', rate: 1 }],
      },
    },
    {
      short: 'Numbers',
      chapter: 'setup',
      title: 'Count connections, not just messages',
      body: [
        '50 million people a day, each sending about 40 messages: 2 billion a day, around 23,000 a second and maybe **70,000 a second** at peak. At 200 bytes each that is about 400 GB of new history a day.',
        'The unusual number is connections. At peak **15 million phones** hold a connection open, mostly idle. A tuned server can hold far more than 100,000, but planning for 100,000 each keeps headroom and limits the blast radius: about **150 gateway servers** whose main job is holding sockets.',
      ],
      callout: { kind: 'tip', text: 'For real-time systems, open connections are a capacity number of their own, separate from requests per second.' },
      changes: ['+ ~70k messages/s at peak', '+ ~400 GB of history a day', '+ ~15M open connections → ~150 gateways'],
      metrics: { conns: 15000000, msgs: 70000 },
      scene: {
        entities: ents(['alice', 'bob', 'chatsvc'], {
          alice: { tags: [{ text: '15M phones online', icon: 'users' }] },
          chatsvc: { label: 'chat', sub: '~150 gateways', state: 'ghost', go: undefined, load: undefined, tags: [{ text: '70k msgs/s', icon: 'trend' }] },
          bob: { tags: [{ text: '400 GB/day', icon: 'database' }] },
        }),
        links: { ac: { from: 'alice', to: 'chatsvc', style: 'dashed' }, cb: { from: 'chatsvc', to: 'bob', style: 'dashed' } },
        flows: [{ route: ['ac', 'cb'], kind: 'msg', rate: 3 }],
      },
    },
    {
      short: 'One server',
      chapter: 'solution',
      title: 'First draft: one server, open sockets',
      body: [
        'Plain HTTP only answers when asked, and polling every second from 15 million phones would be mostly empty requests. So each phone opens a **WebSocket**: one long-lived connection the server can push down at any time.',
        'With one server it is easy. Alice\'s message arrives on her socket and the server writes it to Bob\'s. But notice the server is now **stateful**: Bob\'s connection lives on this machine and nowhere else.',
        'Authenticate once, at the upgrade: the phone presents a short-lived token in the handshake, and every frame on that socket belongs to that user. Browsers also need an `Origin` check. Cap frame size and per-socket send rate, because an open socket is an open door.',
      ],
      callout: { kind: 'tip', text: '**Real-time Updates** compares polling, long polling, server-sent events and WebSockets.' },
      changes: ['+ One chat server', '+ A WebSocket per phone', '~ The server holds connection state'],
      metrics: { conns: 50000, msgs: 400, p99: 30, lost: 0 },
      scene: {
        entities: ents(['alice', 'bob', 'gw1'], { gw1: { x: 0, label: 'chat server', state: 'new', tags: [{ text: 'sockets: alice, bob', icon: 'network' }] } }),
        links: links(['a1', 'b1']),
        flows: [{ route: ['a1', 'b1'], kind: 'msg', rate: 1.2 }],
      },
      go: {
        code: `type Client struct {
	userID string
	send   chan []byte // buffered: a slow phone cannot block senders
}

func (c *Client) writeLoop(ctx context.Context, ws Conn) {
	ping := time.NewTicker(25 * time.Second)
	defer ping.Stop()
	for {
		select {
		case msg := <-c.send:
			if err := ws.Write(ctx, msg); err != nil {
				return
			}
		case <-ping.C:
			if err := ws.Ping(ctx); err != nil {
				return
			}
		case <-ctx.Done():
			return
		}
	}
}`,
        caption: 'One goroutine writes to each socket, fed by a buffered channel; another reads. `Conn` is a small interface over the WebSocket library you pick, since the standard library has none.',
        lesson: 'l5-websocket-hub',
      },
    },
    {
      short: 'Where is Bob?',
      chapter: 'problem',
      title: '150 gateways: where is Bob?',
      predict: {
        question: 'Gateway 1 holds Alice\'s message; Bob\'s socket is on one of 149 other gateways. What would you add so gateway 1 can find the right one without asking them all?',
        hint: 'Who knows the moment Bob connects, and where could they write that down?',
      },
      body: [
        'A load balancer spreads 15 million connections over 150 gateways. Alice lands on gateway 1, Bob on gateway 2. Gateway 1 receives Alice\'s message and has no idea where Bob is.',
        'Sending it to all 150 gateways would multiply traffic 150 times. Guessing loses it. We need a way to find the one gateway that holds Bob\'s socket.',
      ],
      callout: { kind: 'warn', text: 'Stateless tricks from earlier stories do not apply here: only one machine can talk to Bob\'s phone.' },
      changes: ['+ Gateway 2', '~ Alice and Bob on different gateways', '~ Most messages go nowhere'],
      metrics: { conns: 15000000, msgs: 70000, p99: 30, lost: 99 },
      scene: {
        entities: ents(['alice', 'bob', 'gw1', 'gw2'], {
          gw1: { tags: [{ text: 'which gateway has Bob?', tone: 'amber', icon: 'search' }] },
          gw2: { state: 'new' },
        }),
        links: links(['a1', 'b2', 'g12'], { g12: { style: 'dashed', label: '?', fail: 1 } }),
        flows: [{ route: ['a1', 'g12'], kind: 'msg', rate: 1.2 }],
      },
    },
    {
      short: 'Registry',
      chapter: 'solution',
      title: 'A registry of who is connected where',
      body: [
        'When Bob connects, gateway 2 writes `bob → gateway 2` into a fast key-value store, with a 60-second expiry that it refreshes on every heartbeat. When Bob disconnects, the entry is deleted; if gateway 2 dies, the entry simply expires.',
        'Now gateway 1 looks Bob up and forwards the message to gateway 2. A missing or stale entry is not a disaster: Bob is treated as offline. That raises the next question: where does his message wait?',
        'This is service discovery at the scale of single users, kept honest by heartbeats. People have several devices, so the entry is really a small map, `bob → {phone: gateway 2, laptop: gateway 7}`, and every online device gets its own copy. For up to 60 seconds after a crash an entry can point at a dead gateway; that message is not delivered live, but the next step makes sure it is never lost.',
      ],
      changes: ['+ Connection registry with expiry', '+ Gateways heartbeat their users', '~ Gateway 1 forwards to gateway 2'],
      metrics: { conns: 15000000, msgs: 70000, p99: 60, lost: 0.4 },
      scene: {
        entities: ents(['alice', 'bob', 'gw1', 'gw2', 'registry'], {
          registry: { state: 'new', tags: [{ text: 'bob → gateway 2', icon: 'key' }, { text: 'one entry per device', icon: 'layers' }] },
        }),
        links: links(['a1', 'b2', 'g12', 'r1', 'r2']),
        flows: [{ route: ['a1', 'g12', 'b2'], kind: 'msg', rate: 1.2 }, { route: ['r1'], kind: 'req', rate: 0.6, back: true }, ...beats(['r2'])],
      },
    },
    {
      short: 'Pub/sub',
      chapter: 'technique',
      title: 'Keep gateways dumb, route by topic',
      body: [
        'Chat rules change every week; gateways hold 15 million connections and should rarely restart. So gateways only move bytes. A stateless **chat-svc** behind them does the thinking: it checks the registry, then publishes the message to `gateway.2`, a pub/sub topic only gateway 2 subscribes to.',
        'Gateway 2 receives it and writes it to Bob\'s socket. Deploying a new chat-svc no longer drops a single connection.',
      ],
      callout: { kind: 'insight', text: 'Put the state where it must be (sockets on gateways) and the logic where it can be redeployed freely.' },
      changes: ['+ chat-svc (stateless)', '+ One pub/sub topic per gateway', '− Gateway-to-gateway forwarding'],
      metrics: { conns: 15000000, msgs: 70000, p99: 70, lost: 0.4 },
      scene: {
        entities: ents(['alice', 'bob', 'gw1', 'gw2', 'registry', 'bus', 'chatsvc'], { chatsvc: { state: 'new' }, bus: { state: 'new' } }),
        links: links(['a1', 'b2', 'r1', 'r2', 'g1c', 'cb', 'bg2', 'cr']),
        flows: [
          { route: ['a1', 'g1c', 'cb', 'bg2', 'b2'], kind: 'msg', rate: 1.2 },
          { route: ['cr'], kind: 'req', rate: 0.6, back: true },
          ...beats(),
        ],
      },
    },
    {
      short: 'Store first',
      chapter: 'technique',
      title: 'Write it down, then pass it on',
      predict: {
        question: 'A gateway restarts while Alice\'s message is in its memory, on the way to Bob. What must already have happened for that message to survive?',
      },
      body: [
        'If a gateway restarts mid-delivery, a message held only in memory is gone. So chat-svc **stores every message before delivering it**, and gives it the next **sequence number** in its chat: 41, 42, 43. Only then does Alice see one tick, and only then is the message published.',
        'Order is per chat, not global: one counter per conversation, so clients sort by sequence number, never by phone clocks. The store is written constantly and read one way, "latest messages of chat X", so partition by chat id and sort by sequence: a wide-column store or a sharded table keyed by `(chat_id, seq)`.',
        'When two group members send at the same instant, the store serialises them: one gets 43, the other 44, and every phone shows them in that order. History grows by roughly 150 TB a year, almost all of it rarely read, so older partitions can move to cheaper storage. Apps with end-to-end encryption store only ciphertext; routing needs nothing more than chat id and seq, so the design is unchanged.',
      ],
      callout: { kind: 'tip', text: 'Assign the sequence number in the same atomic write that stores the message, so a failed write cannot leave a gap.' },
      changes: ['+ Message store (by chat, then seq)', '+ Sequence number per chat', '~ Ack the sender only after storing', '~ Lost 0.4% → 0%'],
      metrics: { conns: 15000000, msgs: 70000, p99: 90, lost: 0 },
      scene: {
        entities: ents(core, { store: { state: 'new', tags: [{ text: 'chat 7: next seq 43', icon: 'hash' }] } }),
        links: links(coreLinks),
        flows: [
          { route: ['a1', 'g1c', 'cs'], kind: 'write', rate: 1.2, back: true },
          { route: ['cb', 'bg2', 'b2'], kind: 'msg', rate: 1.2 },
          { route: ['cr'], kind: 'req', rate: 0.6, back: true },
          ...beats(),
        ],
      },
      go: {
        code: `func (s *ChatService) Send(ctx context.Context, m Message) (Message, error) {
	// Append assigns the next seq for m.ChatID in the same atomic write.
	m, err := s.store.Append(ctx, m)
	if err != nil {
		return Message{}, err // nothing acked: the client will retry
	}
	// Stored: the sender may show one tick. Delivery is best-effort from here.
	for _, user := range s.members(ctx, m.ChatID) {
		if gw, ok := s.registry.Lookup(ctx, user); ok {
			s.bus.Publish(ctx, "gateway."+gw, m)
		} else {
			s.push.Enqueue(ctx, user, m)
		}
	}
	return m, nil
}`,
        caption: 'Durability first, delivery second. If publishing fails, nothing is lost: the message is in the store and the next sync will bring it.',
        lesson: 'b8-design-chat',
      },
    },
    {
      short: 'Offline',
      chapter: 'case',
      title: 'Case: Bob is on a plane',
      body: [
        'Bob\'s phone has been offline for three hours. The registry has no entry for him, so chat-svc hands the message to push-svc, which asks Apple\'s or Google\'s push service to show "Alice: are we still on for Friday?" on his lock screen.',
        'When Bob lands and reconnects, his app says "in chat 7 I have everything up to #118". The server sends #119 to #126 from the store, in order. Live delivery was only ever a shortcut; the real protocol is **store, then sync from a cursor**.',
        'Push services are best-effort: they may delay, merge or drop notifications, so they only ever *wake* the app; the sync delivers the messages. Keep the payload small (or encrypted), since it passes through a third party and shows on a lock screen.',
      ],
      callout: { kind: 'insight', text: 'Sync-from-cursor makes offline, reconnects and new devices the same code path.' },
      changes: ['~ Bob offline: no registry entry', '+ push-svc sends a notification', '+ Sync from last seq on reconnect'],
      metrics: { conns: 15000000, msgs: 70000, p99: 90, lost: 0 },
      scene: {
        entities: ents([...core, 'push'], {
          bob: { state: 'off', sub: 'offline, has up to #118', tags: [{ text: '8 new messages', icon: 'mail' }] },
          registry: { tags: [{ text: 'bob: no entry', tone: 'gray', icon: 'ban' }] },
          store: { tags: [{ text: 'chat 7: #119–#126 waiting', icon: 'hourglass' }] },
          push: { state: 'new' },
        }),
        links: links([...coreLinks, 'cp', 'pb'], { b2: { style: 'off' } }),
        flows: [
          { route: ['a1', 'g1c', 'cs'], kind: 'write', rate: 1, back: true },
          { route: ['cr'], kind: 'req', rate: 0.5, back: true },
          { route: ['cp', 'pb'], kind: 'msg', rate: 0.5 },
          ...beats(['r1']),
        ],
      },
    },
    {
      short: 'Duplicates',
      chapter: 'technique',
      title: 'Sent twice, shown once',
      body: [
        'Alice sends in a lift. The server stores the message, but the ack never reaches her phone, so the app sends it again. Without care, Bob sees it twice.',
        'Each message carries a **client id** made on Alice\'s phone. The store keeps one copy per `(chat_id, client_id)`: a retry gets back the original sequence number instead of a new row. Bob\'s phone also ignores any seq it has already shown. At-least-once delivery plus idempotent receivers gives "exactly once" on screen.',
      ],
      callout: { kind: 'tip', text: 'Retries are unavoidable on mobile networks. Make every step safe to repeat rather than trying to never repeat.' },
      changes: ['+ Client message id on every send', '+ Store dedupes by (chat, client id)', '+ Devices drop seq already shown'],
      metrics: { conns: 15000000, msgs: 70000, p99: 90, lost: 0 },
      scene: {
        entities: ents(core, {
          alice: { tags: [{ text: 'retry, same id 5e1f', tone: 'amber', icon: 'replay' }] },
          store: { tags: [{ text: '5e1f seen → seq 127', tone: 'green', icon: 'check' }] },
          bob: { tags: [{ text: 'shows #127 once', icon: 'check' }] },
        }),
        links: links(coreLinks),
        flows: [
          { route: ['a1', 'g1c', 'cs'], pattern: ['write', 'retry'], rate: 1.2, back: true },
          { route: ['cb', 'bg2', 'b2'], kind: 'msg', rate: 0.8 },
          ...beats(),
        ],
      },
      go: {
        code: `// On the device: show each message once, in seq order.
func (c *Chat) Receive(m Message) {
	switch {
	case m.Seq <= c.lastSeq:
		c.ack(c.lastSeq) // already shown: confirm again, show nothing
	case m.Seq > c.lastSeq+1:
		c.syncFrom(c.lastSeq) // a gap: fetch the missing ones first
	default:
		c.show(m)
		c.lastSeq = m.Seq
		c.ack(m.Seq)
	}
}`,
        caption: 'One integer per chat handles duplicates, order and gaps. The same logic works in a Go bot or test client talking to the real service.',
        lesson: 'b4-dist-sagas-idempotency',
      },
    },
    {
      short: 'Receipts',
      chapter: 'technique',
      title: 'Ticks are just more messages',
      body: [
        'One tick: the server stored it. Two ticks: Bob\'s phone acked it. Read: Bob opened the chat. The delivered and read signals travel back to Alice through the same gateways, chat-svc and topics as any message.',
        'They are cheap because they are **cursors**, not per-message flags: the store keeps "Bob has received up to #127, read up to #125". One number per person per chat covers every message before it.',
      ],
      callout: { kind: 'insight', text: 'Sequence numbers keep paying off: sync, dedupe and receipts all become "up to #N".' },
      changes: ['+ Delivered and read cursors per member', '+ Receipts flow back to the sender'],
      metrics: { conns: 15000000, msgs: 70000, p99: 90, lost: 0 },
      scene: {
        entities: ents(core, {
          alice: { tags: [{ text: '✓✓ delivered', tone: 'green', icon: 'check' }] },
          store: { tags: [{ text: 'bob: got #127, read #125', icon: 'eye' }] },
        }),
        links: links([...coreLinks, 'g2c', 'bg1']),
        flows: [
          ...deliver(0.8),
          { route: ['b2', 'g2c', 'cb', 'bg1', 'a1'], kind: 'mine', rate: 0.8 },
          ...beats(),
        ],
      },
    },
    {
      short: 'Groups',
      chapter: 'technique',
      title: 'Groups: store once, deliver to many',
      body: [
        'A message to a 200-person group is stored **once**, with one sequence number in that group. chat-svc looks up all members in the registry in one batch, groups them by gateway and publishes once per gateway, not once per member.',
        'Offline members cost nothing extra: each syncs from their own cursor later. Huge broadcast channels with millions of members are a different problem, closer to the news feed: readers pull instead of the server pushing.',
      ],
      changes: ['+ Carol on gateway 3', '+ One publish per gateway', '~ Group message stored once'],
      metrics: { conns: 15000000, msgs: 70000, p99: 95, lost: 0 },
      scene: {
        entities: ents([...core, 'carol', 'gw3'], {
          carol: { state: 'new' },
          gw3: { state: 'new' },
          chatsvc: { tags: [{ text: 'group: 3 members', icon: 'users' }] },
        }),
        links: links([...coreLinks, 'c3', 'bg3', 'r3']),
        flows: [
          { route: ['a1', 'g1c', 'cs'], kind: 'write', rate: 1 },
          { route: ['cb', 'bg2', 'b2'], kind: 'msg', rate: 1 },
          { route: ['bg3', 'c3'], kind: 'msg', rate: 1 },
          { route: ['cr'], kind: 'req', rate: 0.5, back: true },
          ...beats(['r1', 'r2', 'r3']),
        ],
      },
    },
    {
      short: 'Presence',
      chapter: 'tradeoff',
      title: 'Online and typing play by other rules',
      body: [
        '"Online" comes straight from the registry: an entry that is refreshed by heartbeats and expires 60 seconds after the last one. "Typing…" is a tiny signal sent to people who have the chat open. Neither is stored, retried or numbered; if one is dropped, the next replaces it.',
        'So one product has two consistency levels: messages are durable and ordered, presence is best-effort and may be a minute stale. Making typing indicators as safe as messages would cost a lot and nobody would notice.',
        'Presence is also a fan-out trap: every connect and disconnect could notify hundreds of contacts, millions of times an hour. So send presence only to people who have that chat or contact list **open right now**, and wait 20–30 seconds before announcing "offline", so a phone passing through a tunnel does not flicker.',
      ],
      callout: { kind: 'insight', text: 'Choose consistency per feature, not per system. That is the CAP trade-off in daily practice.' },
      changes: ['+ Presence from registry expiry', '+ Typing signals: not stored, not retried'],
      metrics: { conns: 15000000, msgs: 70000, p99: 90, lost: 0 },
      scene: {
        entities: ents(core, {
          registry: { tags: [{ text: 'bob: online, 60 s expiry', icon: 'timer' }] },
          bob: { tags: [{ text: 'typing…', icon: 'activity' }] },
          alice: { tags: [{ text: 'sees: Bob is typing', icon: 'eye' }] },
        }),
        links: links([...coreLinks, 'g2c', 'bg1']),
        flows: [
          { route: ['b2', 'g2c', 'cb', 'bg1', 'a1'], kind: 'mine', rate: 1.2 },
          { route: ['r1'], kind: 'ping', bounce: true, rate: 0.8 },
          { route: ['r2'], kind: 'ping', bounce: true, rate: 0.8 },
        ],
      },
    },
    {
      short: 'Gateway dies',
      chapter: 'case',
      title: 'Case: a gateway dies',
      predict: {
        question: 'Gateway 2 dies and its 100,000 phones notice within a second. What goes wrong if every one of them reconnects immediately?',
        hint: 'Where do they all land, and how much work is a reconnect plus a sync?',
      },
      body: [
        'Gateway 2 runs out of memory and dies. 100,000 phones lose their connection at once. Each reconnects with **exponential backoff and jitter**: a random wait of up to a second or two, doubling after each failure, with a cap. They arrive spread over seconds instead of in one instant, and the load balancer sends them to healthy gateways.',
        'Bob lands on gateway 3, which overwrites his registry entry, and his app syncs from #127. Messages sent during the gap were stored, so nothing is lost. For planned deploys, drain gateways slowly instead of cutting everyone off together.',
        'Watch the numbers that warn early: connections and memory per gateway, reconnects per second, send buffers that fill up (a phone that cannot keep up is disconnected and left to sync, never allowed to block others), and delivery p99 measured from "stored" to the device\'s ack.',
      ],
      callout: { kind: 'warn', text: 'Stateful servers fail loudly. Jittered reconnects and gentle draining turn a crash into a blip.' },
      changes: ['− Gateway 2 down', '+ Jittered reconnects to gateway 3', '~ Registry: bob → gateway 3', '~ Sync from #127, nothing lost'],
      metrics: { conns: 14900000, msgs: 70000, p99: 1500, lost: 0 },
      scene: {
        entities: ents([...core, 'gw3'], {
          gw2: { state: 'down', load: 0, tags: [{ text: 'out of memory', tone: 'red', icon: 'alert' }] },
          gw3: { load: 0.8, tags: [{ text: 'taking reconnects', tone: 'amber', icon: 'refresh' }] },
          bob: { sub: 'reconnected, synced', tags: [{ text: 'synced from #127', tone: 'green', icon: 'check' }] },
          registry: { tags: [{ text: 'bob → gateway 3', icon: 'key' }] },
        }),
        links: links([...coreLinks, 'b3', 'bg3', 'r3'], { b2: { style: 'cut' }, bg2: { style: 'off' }, r2: { style: 'off' } }),
        flows: [
          { route: ['a1', 'g1c', 'cs'], kind: 'write', rate: 1 },
          { route: ['cb', 'bg3', 'b3'], kind: 'msg', rate: 1 },
          { route: ['b3'], kind: 'retry', rate: 1.5 },
          { route: ['b2'], kind: 'fail', rate: 0.6 },
          ...beats(['r1', 'r3']),
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'The finished design',
      body: [
        'Phones hold WebSockets to dumb gateways; a registry with expiring entries says who is where; stateless chat-svc stores each message with a per-chat sequence number, then publishes it to the right gateway topic or hands it to push. Offline users, reconnects and new devices all sync from a cursor; client ids and seq checks remove duplicates; receipts are cursors too; presence is deliberately best-effort.',
        'The same pieces drive live dashboards and multiplayer games. To compare the transport options in depth, read **Real-time Updates**.',
      ],
      metrics: { conns: 15000000, msgs: 70000, p99: 90, lost: 0 },
      scene: {
        entities: ents([...core, 'push']),
        links: links([...coreLinks, 'cp']),
        flows: [...deliver(1.2), { route: ['cp'], kind: 'msg', rate: 0.4 }, ...beats()],
      },
    },
  ],
  lessons: ['b8-design-chat', 'l5-websockets', 'l5-websocket-hub', 'b4-msg-ordering-partitions', 'b4-dist-sagas-idempotency', 'b8-design-notifications'],
  goTakeaway:
    'Go fits chat gateways well: each connection is a reader goroutine and a writer goroutine joined by a buffered `chan []byte`, so tens of thousands of mostly idle sockets cost little memory, and a `time.Ticker` in the writer sends keep-alive pings. A `select` with `default` lets you drop or disconnect a phone that cannot keep up instead of blocking everyone else. Behind the gateways a stateless chat service stores first and publishes second, every send carries a client id so retries are idempotent, and on shutdown a gateway drains connections gradually so phones reconnect elsewhere with jittered backoff.',
  thinking: {
    model: 'Chat is a durable, ordered log per conversation with a fast but unreliable delivery shortcut on top. Whenever the shortcut fails, the log plus a cursor on each device puts things right.',
    questions: [
      'How many connections are open at peak, apart from messages per second?',
      'Where does each user\'s connection live, and how does anyone else find it?',
      'At what moment is a message safe, and what does the sender see before and after it?',
      'Who decides the order, and is it per chat or global?',
      'What happens when a send is retried, a phone is offline, or a gateway dies?',
      'Which features must be durable, and which may be best-effort?',
    ],
    approach: [
      'Size connections and messages separately; connections size the gateway fleet.',
      'Split stateful connection holders from stateless logic you deploy often.',
      'Store each message with a per-chat sequence number before any delivery.',
      'Treat live delivery as an optimisation and sync from a cursor as the real protocol.',
      'Give every send a client id and make every receiver drop what it has already seen.',
      'Kill a gateway in your head, then in staging, and check that reconnects spread out.',
    ],
    rulesOfThumb: [
      'Store before you acknowledge; acknowledge before you deliver.',
      'Order by a server-assigned sequence per conversation, never by device clocks.',
      'One integer per reader per chat (a cursor) covers sync, duplicates and receipts.',
      'Signals like typing and presence should be cheap to lose, so never retry them.',
    ],
    misconceptions: [
      { myth: 'A WebSocket is reliable, so the server can simply forward messages.', reality: 'A socket can die with messages in flight either way. Reliability comes from storing first, acks and sync from a cursor.' },
      { myth: 'Exactly-once delivery is something the network can give you.', reality: 'Networks give at-most-once or at-least-once. "Exactly once on screen" comes from retries plus receivers that ignore duplicates.' },
    ],
    models: ['where-is-the-state', 'assume-it-happens-twice', 'clocks-lie'],
  },
  modelNote: 'A conceptual model: user counts, sizes and latencies are illustrative round numbers, three gateways stand in for about 150, and packets are slowed down so they can be followed.',
}
