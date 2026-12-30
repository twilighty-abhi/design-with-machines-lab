import type { Blueprint } from '../../types/blueprint.ts'
import type { EntityKind, Scene, SceneEntity, SceneLink } from '../../types/story.ts'

// Scenes are authored in screen space: sx grows to the right of the screen, sy grows down it.
// `at` turns that into board coordinates (+x draws up-right, +y down-right).
const at = (sx: number, sy: number) => ({ x: (sx - sy) / 2, y: (sx + sy) / 2 })
type Extra = Partial<SceneEntity>
const ent = (kind: EntityKind, sx: number, sy: number, label: string, sub?: string, extra: Extra = {}): SceneEntity => ({
  kind, ...at(sx, sy), label, ...(sub ? { sub } : {}), ...extra,
})

// --- the parts, in the places they keep across stages -------------------------------
// Left: attachments, then the two people. Middle: connections and logic. Right: storage.
const media = (x: Extra = {}) => ent('storage', -35, -14, 'Attachments', 'object storage', x)
const cdn = (x: Extra = {}) => ent('cdn', -35, 14, 'CDN', 'photos, voice notes', x)
const ana = (x: Extra = {}) => ent('phone', -24, -14, "Ana's phone", 'sends', x)
const ben = (x: Extra = {}) => ent('phone', -24, 14, "Ben's phone", 'receives', x)
const gw1 = (sx: number, sy: number, x: Extra = {}) => ent('server', sx, sy, 'Gateway 1', 'holds WebSockets', { go: 'http.Server', ...x })
const gw2 = (x: Extra = {}) => ent('server', -12, 14, 'Gateway 2', 'holds WebSockets', { go: 'http.Server', ...x })
const chat = (x: Extra = {}) => ent('service', 1, 0, 'Chat service', 'stateless Go', { go: 'chat.Service', ...x })
const registry = (x: Extra = {}) => ent('kv', 10, -26, 'Who is where', 'user → gateway', x)
const presence = (x: Extra = {}) => ent('kv', -4, -30, 'Presence', 'online, typing', x)
const bus = (x: Extra = {}) => ent('topic', 1, 18, 'Gateway topics', 'one per gateway', x)
const db = (sx: number, sy: number, x: Extra = {}) => ent('db', sx, sy, 'Messages', 'by conversation, seq', x)
const db2 = (x: Extra = {}) => ent('shard', 21, 1, 'Messages shard 2', 'conversations B', x)
const db3 = (x: Extra = {}) => ent('shard', 20, 14, 'Messages shard 3', 'conversations C', x)
const push = (x: Extra = {}) => ent('worker', 12, 30, 'Push sender', 'for offline devices', { go: 'push.Run', ...x })
const apns = (x: Extra = {}) => ent('service', -18, 30, 'APNs / FCM', "Apple's + Google's", x)
const region2 = (x: Extra = {}) => ent('region', 38, 0, 'Second region', undefined, { w: 20, h: 14, ...x })
const relay = (x: Extra = {}) => ent('stream', 29, -24, 'Region relay', 'messages between regions', x)
const chat3 = (x: Extra = {}) => ent('service', 33, 0, 'Chat service', 'region 2', x)
const gw3 = (x: Extra = {}) => ent('server', 42, -12, 'Gateways', 'region 2', x)
const cara = (x: Extra = {}) => ent('phone', 51, -2, "Cara's phone", 'same group, far away', x)
const db4 = (x: Extra = {}) => ent('shard', 38, 14, 'Messages shards', 'region 2 chats', x)

// --- every wire used in any stage --------------------------------------------------
const L: Record<string, SceneLink> = {
  ag: { from: 'ana', to: 'gw1', label: 'WebSocket' },
  gd: { from: 'gw1', to: 'db' },
  gb: { from: 'gw1', to: 'ben' },
  gp: { from: 'gw1', to: 'push', style: 'dashed' },
  pa: { from: 'push', to: 'apns' },
  an: { from: 'apns', to: 'ben', style: 'dashed', label: 'wake up' },
  gc: { from: 'gw1', to: 'chat' },
  cd: { from: 'chat', to: 'db' },
  cr: { from: 'chat', to: 'registry' },
  cb: { from: 'chat', to: 'bus' },
  bg: { from: 'bus', to: 'gw2' },
  g2b: { from: 'gw2', to: 'ben', label: 'WebSocket' },
  cp: { from: 'chat', to: 'push', style: 'dashed', via: [[0.5, 21]] },
  am: { from: 'ana', to: 'media', label: 'upload' },
  bc: { from: 'ben', to: 'cdn' },
  cm: { from: 'cdn', to: 'media' },
  g1p: { from: 'gw1', to: 'presence', style: 'beat' },
  g2p: { from: 'gw2', to: 'presence', style: 'beat', via: [[-13, -6], [13, -6]] },
  cd2: { from: 'chat', to: 'db2' },
  cd3: { from: 'chat', to: 'db3' },
  cx: { from: 'chat', to: 'relay', style: 'dashed', via: [[0.5, -3], [26.5, -3]] },
  xc: { from: 'relay', to: 'chat3', style: 'dashed' },
  c3g: { from: 'chat3', to: 'gw3' },
  g3c: { from: 'gw3', to: 'cara', label: 'WebSocket' },
  c3d: { from: 'chat3', to: 'db4' },
}
const links = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, L[id]]))

// --- stage scenes --------------------------------------------------------------------
const s0: Scene = {
  entities: {
    ana: ana(),
    ben: ben(),
    gw1: gw1(-10, 0, { label: 'Chat server', sub: 'every socket + logic', load: 0.25 }),
    db: db(14, 0, { sub: 'managed Postgres', load: 0.1 }),
  },
  links: links('ag', 'gd', 'gb'),
  flows: [
    { route: ['ag', 'gb'], rate: 1.2, kind: 'msg' },
    { route: ['gd'], rate: 1.2, kind: 'write' },
    { route: ['gb'], rate: 0.3, kind: 'ping', bounce: true },
  ],
}

const s1: Scene = {
  entities: {
    ana: ana({ tags: [{ text: 'outbox + local DB', tone: 'green', icon: 'database' }] }),
    ben: ben({ state: 'off', tags: [{ text: 'offline · cursor 41', tone: 'gray', icon: 'clock' }] }),
    gw1: gw1(-10, 0, { label: 'Chat server', sub: 'every socket + logic', load: 0.3 }),
    db: db(14, 0, { load: 0.2, tags: [{ text: 'stored before sent', tone: 'green', icon: 'check' }] }),
    push: push({ state: 'new', load: 0.2 }),
    apns: apns({ state: 'new' }),
  },
  links: links('ag', 'gd', 'gb', 'gp', 'pa', 'an'),
  flows: [
    { route: ['ag', 'gd'], rate: 1.2, kind: 'write' },
    { route: ['ag'], rate: 1.2, kind: 'res', speed: 1.2 },
    { route: ['gp', 'pa', 'an'], rate: 0.5, kind: 'msg' },
  ],
}

const s2: Scene = {
  entities: {
    ana: ana(),
    ben: ben(),
    gw1: gw1(-12, -14, { load: 0.4 }),
    gw2: gw2({ state: 'new', load: 0.4 }),
    chat: chat({ state: 'new', load: 0.35 }),
    registry: registry({ state: 'new' }),
    bus: bus({ state: 'new' }),
    db: db(14, 0, { load: 0.3 }),
    push: push({ load: 0.3 }),
    apns: apns(),
  },
  links: links('ag', 'gc', 'cd', 'cr', 'cb', 'bg', 'g2b', 'cp', 'pa', 'an'),
  flows: [
    { route: ['ag', 'gc'], rate: 1.6, kind: 'msg' },
    { route: ['cd'], rate: 1.6, kind: 'write' },
    { route: ['cr'], rate: 1.2, back: true },
    { route: ['cb', 'bg', 'g2b'], rate: 1.4, kind: 'msg' },
    { route: ['cp', 'pa', 'an'], rate: 0.3, kind: 'msg' },
  ],
}

const s3: Scene = {
  entities: {
    media: media({ state: 'new' }),
    cdn: cdn({ state: 'new', load: 0.3 }),
    ana: ana({ tags: [{ text: 'group of 40', tone: 'blue', icon: 'users' }] }),
    ben: ben(),
    gw1: gw1(-12, -14, { load: 0.5 }),
    gw2: gw2({ load: 0.5 }),
    chat: chat({ load: 0.45, tags: [{ text: 'store once, fan out', tone: 'blue', icon: 'split' }] }),
    registry: registry(),
    presence: presence({ state: 'new', tags: [{ text: 'TTL 60 s', tone: 'gray', icon: 'timer' }] }),
    bus: bus({ load: 0.4 }),
    db: db(14, 0, { load: 0.45 }),
    push: push({ load: 0.4 }),
    apns: apns(),
  },
  links: links('am', 'bc', 'cm', 'ag', 'gc', 'cd', 'cr', 'cb', 'bg', 'g2b', 'g1p', 'g2p', 'cp', 'pa', 'an'),
  flows: [
    { route: ['am'], rate: 0.4, kind: 'heavy', speed: 0.7 },
    { route: ['bc'], rate: 0.5, kind: 'heavy', speed: 0.8 },
    { route: ['ag', 'gc'], rate: 1.6, kind: 'msg' },
    { route: ['cd'], rate: 1.6, kind: 'write' },
    { route: ['cb', 'bg', 'g2b'], rate: 2.4, kind: 'msg' },
    { route: ['g1p'], rate: 0.5, kind: 'ping', bounce: true },
    { route: ['g2p'], rate: 0.5, kind: 'ping', bounce: true },
    { route: ['cp', 'pa', 'an'], rate: 0.4, kind: 'msg' },
  ],
}

const s4: Scene = {
  entities: {
    media: media(),
    cdn: cdn({ load: 0.4 }),
    ana: ana(),
    ben: ben(),
    gw1: gw1(-12, -14, { sub: '~100k sockets each', load: 0.55 }),
    gw2: gw2({ sub: '~100k sockets each', load: 0.55 }),
    chat: chat({ load: 0.5, tags: [{ text: 'hash(chat id) → shard', tone: 'blue', icon: 'hash' }] }),
    registry: registry(),
    presence: presence(),
    bus: bus({ sub: 'partitioned by chat id', load: 0.5 }),
    db: db(20, -14, { kind: 'shard', label: 'Messages shard 1', sub: 'conversations A', load: 0.45 }),
    db2: db2({ state: 'new', load: 0.45 }),
    db3: db3({ state: 'new', load: 0.45 }),
    push: push({ load: 0.45 }),
    apns: apns(),
  },
  links: links('am', 'bc', 'cm', 'ag', 'gc', 'cd', 'cd2', 'cd3', 'cr', 'cb', 'bg', 'g2b', 'g1p', 'g2p', 'cp', 'pa', 'an'),
  flows: [
    { route: ['ag', 'gc'], rate: 2, kind: 'msg' },
    { route: [['cd', 'cd2', 'cd3']], pick: 'rr', rate: 2, kind: 'write' },
    { route: ['cb', 'bg', 'g2b'], rate: 2.4, kind: 'msg' },
    { route: ['g1p'], rate: 0.5, kind: 'ping', bounce: true },
    { route: ['g2p'], rate: 0.5, kind: 'ping', bounce: true },
    { route: ['bc'], rate: 0.5, kind: 'heavy', speed: 0.8 },
    { route: ['cp', 'pa', 'an'], rate: 0.4, kind: 'msg' },
  ],
}

const s5: Scene = {
  entities: {
    region2: region2(),
    media: media({ sub: 'copied per region' }),
    cdn: cdn({ load: 0.4 }),
    ana: ana(),
    ben: ben(),
    gw1: gw1(-12, -14, { sub: '~100k sockets each', load: 0.55 }),
    gw2: gw2({ sub: '~100k sockets each', load: 0.55 }),
    chat: chat({ load: 0.5 }),
    registry: registry({ sub: 'per region' }),
    presence: presence({ sub: 'per region' }),
    bus: bus({ sub: 'partitioned by chat id', load: 0.5 }),
    db: db(20, -14, { kind: 'shard', label: 'Messages shard 1', sub: 'conversations A', load: 0.45 }),
    db2: db2({ load: 0.45 }),
    db3: db3({ load: 0.45 }),
    relay: relay({ state: 'new', load: 0.35 }),
    chat3: chat3({ state: 'new', load: 0.45 }),
    gw3: gw3({ state: 'new', load: 0.5 }),
    cara: cara({ state: 'new' }),
    db4: db4({ state: 'new', load: 0.4 }),
    push: push({ load: 0.45 }),
    apns: apns(),
  },
  links: links('ag', 'gc', 'cd', 'cd2', 'cd3', 'cr', 'cb', 'bg', 'g2b', 'g1p', 'g2p', 'bc', 'cm', 'cx', 'xc', 'c3g', 'g3c', 'c3d', 'cp', 'pa', 'an'),
  flows: [
    { route: ['ag', 'gc'], rate: 2, kind: 'msg' },
    { route: [['cd', 'cd2', 'cd3']], pick: 'rr', rate: 2, kind: 'write' },
    { route: ['cb', 'bg', 'g2b'], rate: 2, kind: 'msg' },
    { route: ['cx', 'xc', 'c3g', 'g3c'], rate: 0.8, kind: 'msg', speed: 0.8 },
    { route: ['c3d'], rate: 0.8, kind: 'write' },
    { route: ['g1p'], rate: 0.4, kind: 'ping', bounce: true },
    { route: ['cp', 'pa', 'an'], rate: 0.3, kind: 'msg' },
  ],
}

export const blueprint: Blueprint = {
  id: 'realtime',
  title: 'A real-time chat and collaboration app',
  blurb: 'Messages, groups, presence and live updates. The hard part is not answering requests but holding millions of open connections and delivering every message exactly where it needs to go.',
  example: 'Think of a team chat, a family messenger or the live comments and cursors in a shared document.',
  traits: ['Long-lived connections', 'Order matters per conversation', 'Phones are offline half the time'],
  assumes: 'Half of monthly users open the app each day and about one in ten is connected at the evening peak. A connected person sends a message every two minutes or so at peak (connections ÷ 120 per second); groups multiply deliveries roughly tenfold once they arrive. A stored message is about 0.5 KB with its indexes, and an active user sends about 40 a day. A Go gateway holds on the order of 100k idle WebSockets, depending on memory per connection. Bills are order-of-magnitude list prices. Read them as "hundreds" or "millions", not as quotes.',
  legend: [
    { kind: 'msg', label: 'chat message' },
    { kind: 'write', label: 'stored message' },
    'req',
    'res',
    { kind: 'ping', label: 'heartbeat' },
    { kind: 'heavy', label: 'attachment bytes' },
  ],
  gauges: [
    { key: 'users', label: 'Monthly users' },
    { key: 'online', label: 'Connections at peak' },
    { key: 'msgs', label: 'Messages at peak' },
    { key: 'data', label: 'Data stored' },
    { key: 'servers', label: 'Servers' },
    { key: 'bill', label: 'Monthly bill' },
  ],
  parts: {
    ana: {
      name: "Ana's phone",
      what: 'Keeps its own copy of her conversations and an outbox. A message gets a client id when she taps send and waits in the outbox until the server confirms it.',
      go: 'Not Go, but the Go server must accept the same client id twice and store the message once.',
      see: { story: 'design-chat', step: 8 },
    },
    ben: {
      name: "Ben's phone",
      what: 'Often asleep, in a tunnel or out of battery. When it reconnects it asks for everything after the last sequence number it has, per conversation.',
      go: 'His reconnect calls a Go sync handler: for each conversation, messages with `seq > cursor`, in pages.',
      see: { story: 'realtime-updates', step: 8 },
    },
    gw1: {
      name: 'Chat server, later gateway 1',
      what: 'At first one process holds every connection and runs all the logic. Once the gateways split off, it only holds WebSockets: it authenticates the connection, relays frames and knows nothing about conversations.',
      go: 'One goroutine to read and one to write per connection, a buffered send channel, and `http.Server.Shutdown` plus a "reconnect elsewhere" frame on deploy.',
      see: { story: 'realtime-updates', step: 5 },
    },
    gw2: {
      name: 'Gateway 2',
      what: 'Another connection holder. Ben happens to be connected here, which is why the system needs to know who is where.',
      go: 'The same gateway binary; it subscribes to its own topic at startup and renews its registry entries on a ticker.',
      see: { story: 'design-chat', step: 3 },
    },
    chat: {
      name: 'Chat service',
      what: 'Does the thinking: checks membership, assigns the next sequence number, stores the message, then hands it to every gateway that holds a member. Stateless, so it scales and deploys like any web service.',
      go: 'A plain Go service called by the gateways over gRPC or HTTP; no sockets of its own.',
      see: { story: 'design-chat', step: 6 },
    },
    registry: {
      name: 'Connection registry',
      what: 'Which gateway holds each user’s connections right now. Entries expire if a gateway stops renewing them, so a dead gateway does not leave ghosts behind.',
      go: 'Keys like `conn:<user>` with a TTL in Redis, renewed by each gateway every few seconds.',
      see: { story: 'design-chat', step: 4 },
    },
    presence: {
      name: 'Presence',
      what: 'Online and typing state, kept in memory with short expiries and sent only to people looking at that conversation. Losing it is harmless; it rebuilds from the next heartbeats.',
      go: 'Keys with a TTL in Redis, refreshed by each gateway on a heartbeat ticker.',
      see: { story: 'design-chat', step: 11 },
    },
    bus: {
      name: 'Gateway topics',
      what: 'Pub/sub between the chat service and the gateways. Each gateway subscribes to its own topic, so a message reaches Ben without the service knowing his socket.',
      go: 'A pub/sub client in each gateway; one goroutine reads the topic and hands frames to local connections.',
      see: { story: 'design-chat', step: 5 },
    },
    db: {
      name: 'Message store, later shard 1',
      what: 'Every message, keyed by conversation and a per-conversation sequence number. Written before anything is delivered, so a crash loses nothing that was acknowledged.',
      go: '`database/sql` with a unique key on (conversation, client id), which turns resends into no-ops.',
      see: { story: 'sharding', step: 4 },
    },
    db2: {
      name: 'Message shard 2',
      what: 'Another slice of the conversations. A whole conversation always lives on one shard, so reading its history never crosses shards.',
      go: 'Reached through the same router; handlers ask for the conversation’s shard and get a `*sql.DB` back.',
      see: { story: 'sharding', step: 3 },
    },
    db3: {
      name: 'Message shard 3',
      what: 'Shards hold many small buckets of conversations, so adding a shard moves a few buckets, not almost everything.',
      go: 'Same schema as every other shard; migrations run shard by shard.',
      see: { story: 'sharding', step: 9 },
    },
    push: {
      name: 'Push sender',
      what: 'For members with no live connection, sends a notification through Apple or Google so the phone wakes up and syncs.',
      go: 'A worker reading delivery jobs from a queue, with retries and backoff when the provider throttles.',
      see: { story: 'design-chat', step: 7 },
    },
    apns: {
      name: 'APNs / FCM',
      what: "Apple's and Google's push services. The only way to reach a phone whose app is not running.",
      go: 'Called only by the push sender, over long-lived HTTP/2 connections, never inside a message send.',
      see: { story: 'design-chat', step: 7 },
    },
    media: {
      name: 'Attachments',
      what: 'Photos, files and voice notes go to object storage; the message carries only a reference. A chat message stays small whatever is attached.',
      go: 'The chat service signs an upload URL; the client uploads, then sends a message with the object key.',
      see: { story: 'files-media', step: 3 },
    },
    cdn: {
      name: 'CDN',
      what: 'Serves attachments near each reader with short-lived signed URLs, because chat files are private.',
      go: 'The Go service signs short-lived URLs for each attachment a member is allowed to read.',
      see: { story: 'files-media', step: 6 },
    },
    relay: {
      name: 'Region relay',
      what: 'Carries messages between regions for conversations whose members live on different continents. Each conversation still has one home region that orders it.',
      go: 'A Go consumer per region reads the relay stream and calls the local chat service to deliver.',
      see: { story: 'pubsub-events', step: 4 },
    },
    chat3: {
      name: 'Region 2 chat service',
      what: 'The same service in another region, owning the conversations whose home is there and delivering relayed messages to local members.',
      go: 'The same binary as region 1; the region it serves is configuration.',
      see: { story: 'redundancy-failover', step: 9 },
    },
    gw3: {
      name: 'Region 2 gateways',
      what: 'People connect to the nearest region, so the WebSocket round trip stays short even when the conversation lives elsewhere.',
      go: 'The same gateway binary, deployed in every region behind latency-based DNS.',
      see: { story: 'realtime-updates', step: 7 },
    },
    cara: {
      name: "Cara's phone",
      what: 'A member of Ana’s group on another continent. She sees messages a little later than Ben, but in the same order.',
      go: 'Her phone runs the same sync loop as Ben’s; the cursor is per conversation, so distance never reorders it.',
      see: { story: 'cap-consistency', step: 8 },
    },
    db4: {
      name: 'Region 2 shards',
      what: 'Messages of the conversations whose home is this region, plus their backups. Each conversation is written in one place.',
      go: 'The router knows each conversation’s home region as well as its shard.',
      see: { story: 'replication', step: 10 },
    },
  },
  stages: [
    {
      title: 'One server holding every connection',
      scale: 'up to ~100 people online',
      body: [
        'A hundred people online at once. One Go server holds every WebSocket, keeps a map from conversation to connected clients, stores each message in Postgres and writes it to the other members’ sockets. That really is enough.',
        'The work here is not answering requests but keeping connections open: each one is a goroutine or two and some buffer memory, for hours. Heartbeats tell you when a phone has silently gone away.',
        'Give every connection a bounded send buffer. One slow phone must never stall delivery to the others.',
      ],
      changes: ['+ one Go server holding WebSockets', '+ an in-memory hub: conversation → clients', '+ managed Postgres for messages', '+ heartbeats on every connection'],
      watch: [
        'Messages sent while someone is offline never arrive',
        'A retry after a flaky send shows the same message twice',
        'Every deploy disconnects everyone at once',
      ],
      values: {
        users: ['1,000', 'none'],
        online: ['≈ 100', 'none'],
        msgs: ['≈ 1 / s', 'none'],
        data: ['≈ 2 GB', 'none'],
        servers: ['1 + managed DB', 'good'],
        bill: ['≈ $40', 'none'],
      },
      scene: s0,
      go: {
        code: `type client struct {
	send chan []byte // buffered: a slow phone must not block the hub
}

type Hub struct {
	mu      sync.Mutex
	members map[string]map[*client]bool // conversation id → connected clients
}

func (h *Hub) Deliver(convID string, msg []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.members[convID] {
		select {
		case c.send <- msg:
		default:
			c.kick() // too slow: disconnect it; it reconnects and syncs
			delete(h.members[convID], c)
		}
	}
}`,
        caption: 'Delivery never waits on a socket. Each client has its own writer goroutine draining `send`; if the buffer is full, that client is dropped and catches up by syncing.',
        lesson: 'l5-websocket-hub',
      },
    },
    {
      title: 'Offline is the normal case',
      scale: 'up to ~1,000 online',
      trigger: 'Phones drop off all day: tunnels, flights, a closed app. Messages sent to them vanished, and a send retried after a timeout appeared twice.',
      body: [
        'The server writes every message down before it delivers anything, with a sequence number per conversation. A phone that reconnects says "I have up to 41 here" and gets the rest. Live delivery is just the fast path; sync is the truth.',
        'Each phone keeps a local database and an outbox. A message gets a client id when it is tapped; the server stores it once however many times it is sent, and the phone clears it from the outbox when the server confirms.',
        'Members with no open connection get a push notification, which wakes the app so it can sync. Read receipts and "delivered" ticks are just more small messages through the same path.',
      ],
      changes: ['+ per-conversation sequence numbers', '+ outbox and local database on the phone', '+ client ids make resends harmless', '+ push sender for offline members'],
      watch: [
        'One server runs out of memory or file descriptors for sockets',
        'A deploy reconnects every phone in the same second',
        'CPU for message logic competes with holding connections',
      ],
      values: {
        users: ['10,000', 'none'],
        online: ['≈ 1,000', 'none'],
        msgs: ['≈ 8 / s', 'none'],
        data: ['≈ 20 GB', 'none'],
        servers: ['≈ 2 + managed DB', 'none'],
        bill: ['≈ $150', 'none'],
      },
      scene: s1,
      go: {
        code: `func (s *Store) Save(ctx context.Context, m Msg) (seq int64, err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	// A resend of the same tap finds the row it already wrote.
	err = tx.QueryRowContext(ctx, qFindByClientID, m.ConvID, m.ClientID).Scan(&seq)
	if err == nil {
		return seq, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return 0, err
	}
	// Locking the conversation row orders concurrent senders.
	if err = tx.QueryRowContext(ctx, qNextSeq, m.ConvID).Scan(&seq); err != nil {
		return 0, err
	}
	if _, err = tx.ExecContext(ctx, qInsert, m.ConvID, seq, m.ClientID, m.Body); err != nil {
		return 0, err
	}
	return seq, tx.Commit()
}`,
        caption: '`qNextSeq` is `UPDATE conversations SET last_seq = last_seq + 1 ... RETURNING last_seq`. A unique key on (conversation, client id) backs up the check if two resends race.',
        lesson: 'b2-api-pagination-idempotency',
      },
    },
    {
      title: 'Gateways hold connections, a service does the thinking',
      scale: 'up to ~10k online',
      trigger: 'Holding sockets and running message logic in one process meant that every deploy dropped every connection, and one machine’s memory capped how many people could be online.',
      body: [
        'The server splits in two. **Gateways** hold WebSockets and do almost nothing else, so they rarely need deploying. A stateless **chat service** does the logic and deploys as often as it likes.',
        'Ana and Ben now sit on different gateways. A registry records which gateway holds each user, with entries that expire if a gateway stops renewing them. The service stores the message, then publishes it to the topic of each gateway that holds a member.',
        'When a gateway does restart, it drains slowly and tells clients to reconnect with a random delay, so thousands of phones do not reconnect in the same second.',
      ],
      changes: ['+ gateways that only hold connections', '+ stateless chat service', '+ registry: user → gateway', '+ a topic per gateway', '~ deploys drain gateways with jittered reconnects'],
      watch: [
        'Groups: one message must reach hundreds of members',
        'Photos and voice notes bloat messages and the database',
        'Presence updates outnumber real messages',
      ],
      values: {
        users: ['100,000', 'none'],
        online: ['≈ 10,000', 'none'],
        msgs: ['≈ 80 / s', 'none'],
        data: ['≈ 200 GB', 'none'],
        servers: ['≈ 8', 'none'],
        bill: ['≈ $2k', 'none'],
      },
      scene: s2,
    },
    {
      title: 'Groups, attachments and presence',
      scale: 'up to ~100k online',
      trigger: 'Groups multiplied the work: one message now meant forty deliveries. Attachments made messages heavy, and every "online" and "typing" flicker went to everyone.',
      body: [
        'A group message is stored once and fanned out at delivery: the service looks up which gateways hold members and publishes once per gateway, not once per person. Very large groups switch to pull: members fetch new messages when they open the conversation.',
        'Attachments go to object storage and are read through a CDN with short-lived signed URLs; the message carries only a reference.',
        'Presence gets its own rules. It lives in memory with short expiries, refreshed by heartbeats, and is sent only to people looking at that conversation. If it is lost, nobody loses data.',
      ],
      changes: ['+ group fan-out per gateway, not per member', '+ object storage and CDN for attachments', '+ presence store with short TTLs', '~ huge groups switch to pull'],
      watch: [
        'Message rows outgrow one database leader',
        'History queries for old conversations slow everyone down',
        'One giant community channel overloads whichever node owns it',
      ],
      values: {
        users: ['1 million', 'none'],
        online: ['≈ 100,000', 'none'],
        msgs: ['≈ 800 / s, ~8k deliveries', 'warn'],
        data: ['≈ 2 TB + 80 TB files', 'none'],
        servers: ['≈ 30', 'none'],
        bill: ['≈ $20k', 'none'],
      },
      scene: s3,
    },
    {
      title: 'Messages, split by conversation',
      scale: 'up to ~1M online',
      trigger: 'Thousands of writes a second and tens of terabytes of history were too much for one leader, and an index on all messages could no longer fit in memory.',
      body: [
        'Messages are partitioned by conversation id. A conversation’s whole history lives on one shard, ordered by its sequence number, so reading or appending never crosses shards. The topics between service and gateways are partitioned the same way, which keeps each conversation in order.',
        'Conversations hash into many small buckets and each shard owns a set of buckets. Adding a shard means moving some buckets, not reshuffling everything.',
        'The usual hot-key problem appears: a channel with a million members is one key. Give such channels their own capacity, cache their recent messages, and fan out to readers through the same per-gateway path.',
      ],
      changes: ['+ message shards keyed by conversation id', '+ bucket map: conversation → shard', '~ topics partitioned by conversation id', '~ hot channels get dedicated capacity'],
      watch: [
        'People on other continents wait 200 ms or more on every send',
        'A full regional outage would stop all conversations',
        'Laws require some users’ data to stay in their country',
      ],
      values: {
        users: ['10 million', 'none'],
        online: ['≈ 1 million', 'none'],
        msgs: ['≈ 8,000 / s, ~80k deliveries', 'none'],
        data: ['≈ 30 TB + 1 PB files', 'none'],
        servers: ['≈ 250', 'none'],
        bill: ['≈ $200k', 'none'],
      },
      scene: s4,
      go: {
        code: `const buckets = 4096

// Router maps a conversation to the shard that owns it. Moving a bucket is a
// data copy plus one map update; the hash of a conversation never changes.
type Router struct {
	owners atomic.Pointer[[buckets]int]
}

func (r *Router) ShardFor(convID string) int {
	h := fnv.New64a()
	h.Write([]byte(convID))
	return r.owners.Load()[h.Sum64()%buckets]
}`,
        caption: 'Hash into many fixed buckets, then look up the owner. The map is swapped atomically, so routing never takes a lock on the hot path.',
        lesson: 'b5-part-rebalancing',
      },
    },
    {
      title: 'Regions that pass messages to each other',
      scale: '~10M online, worldwide',
      trigger: 'Distance dominated: a send from Asia to a service in one region added hundreds of milliseconds, and that one region was a single point of failure for everyone.',
      body: [
        'People connect to gateways in the nearest region. Each conversation has a home region that assigns its sequence numbers, so order is decided in exactly one place. Messages for members elsewhere travel through a relay between regions.',
        'Cara sees Ana’s message a little later than Ben does, but in the same order, and nothing waits for another continent before Ana sees her own message as sent. Presence and the connection registry stay regional; only conversation data crosses.',
        'From here the moves repeat: connections stay near people, each conversation is ordered by one owner, and anything soft (presence, typing) never pays for a global round trip.',
      ],
      changes: ['+ second region with gateways, service and shards', '+ relay between regions', '~ each conversation has a home region', '~ registry and presence are regional'],
      watch: [
        'A region fails and its conversations must move home',
        'Members moving countries shift where their chats should live',
        'Cross-region bandwidth for big groups grows quietly',
      ],
      values: {
        users: ['100 million', 'none'],
        online: ['≈ 10 million', 'none'],
        msgs: ['≈ 80,000 / s, ~800k deliveries', 'none'],
        data: ['≈ 300 TB + 10 PB files', 'none'],
        servers: ['≈ 2,500 in 4 regions', 'none'],
        bill: ['≈ $2M', 'warn'],
      },
      scene: s5,
    },
  ],
  thinking: [
    'Count connections, not just requests. Memory per socket and reconnect storms size this system more than CPU does.',
    'Store first, deliver second. Live delivery is a fast path; sync from a sequence number is what makes the app correct.',
    'Order belongs to the conversation. Give each conversation one owner (a shard, a partition, a home region) and everything else can scale freely.',
    'Keep the parts that hold state apart from the parts that think: gateways rarely deploy, the stateless service deploys all day.',
    'Not everything needs the same guarantees. Messages must never be lost; presence and typing can be dropped, delayed or rebuilt.',
  ],
  lessons: ['b8-design-chat', 'l5-websockets', 'l5-websocket-hub', 'b4-cons-eventual-crdts', 'b3-db-replication-sharding', 'b5-part-rebalancing'],
}
