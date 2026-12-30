import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-design-chat',
  moduleId: 'b8-m3-realtime-social',
  title: 'Designing a chat system',
  minutes: 24,
  glossary: ['sd-websocket', 'sd-heartbeat', 'sd-idempotency-key', 'sd-fan-out-on-write', 'sd-collapse-key'],
  objectives: [
    'Scope a chat system: 1:1 and group chat, delivery and ordering guarantees, history, presence and offline delivery',
    'Size the connection tier and message storage from stated assumptions',
    'Design persistent connections with a gateway tier, a routing registry and a message log',
    'Guarantee per-conversation ordering with server-assigned sequence numbers and make retries idempotent with client message ids',
    'Implement an ordered, deduplicating conversation log in Go that is safe under concurrent senders',
  ],
  skills: ['system-design', 'distributed', 'networking'],
  intro: md(
    "Chat looks like a CRUD app with a `messages` table, until you list what users expect: a message appears on the other person's screen within a fraction of a second, messages in a conversation are in the same order for everyone, nothing is lost or shown twice when a phone switches from Wi-Fi to 4G, a friend who was offline for a week gets everything when they return, and a green dot says who is online right now.",
    "Those expectations translate into a specific architecture. **Persistent connections** (WebSockets) let the server push instead of clients polling. A **gateway tier** holds millions of those connections and does little else. A **chat service** assigns each message a **sequence number within its conversation** and stores it durably *before* acknowledging it. A **routing layer** knows which gateway each online user is connected to. And clients keep a cursor (\"last seq I have\") so that reconnecting is just \"give me everything after 1,234\".",
    "This lesson works through the design using the method from `b8-sd-method` and the `ch-chat` design challenge, discusses the main alternatives (polling vs WebSockets, relational vs wide-column storage, direct routing vs a broker), and implements the ordering-and-dedup core in Go.",
  ),
  analogy: md(
    "A hotel switchboard. Every guest's room has a phone line that stays connected (**WebSocket to a gateway**). When a message for room 512 arrives, the operator checks the board for which floor's switch that room is on (**routing registry**) and patches it through. Every message is also written into the hotel's logbook with a running number per conversation (**durable log with sequence numbers**). A guest who was out comes back and asks the front desk for \"everything after note 17\" (**sync by cursor**). If a caller isn't sure the note was taken and repeats it, the operator sees the same reference number and doesn't write it twice (**client message id**).",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'message-queue' } },
    caption: md(
      "The message-queue primitive behind the gateway fan-out: producers publish, consumers read at their own pace, and the queue absorbs bursts. In the chat design, the chat service publishes each stored message for the gateways that hold the recipients' connections, so a slow gateway never blocks the sender.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'idempotency' } },
      caption: md(
        "Why client message ids matter: a send whose acknowledgement is lost gets retried. Without an idempotency key the server stores it twice and everyone sees a duplicate; with one, the retry returns the original message and its sequence number. A simulation of the general pattern.",
      ),
    },
  ],
  internals: md(
    "### Connections",
    "- **WebSockets** (RFC 6455) start as an HTTP request that is upgraded to a long-lived, full-duplex TCP connection, so the server can push messages the moment they exist. Alternatives: **long polling** (a request that the server holds open until there is data; works everywhere, costs a request per message batch) and **server-sent events** (server → client only, over plain HTTP). Mobile apps also rely on platform **push notifications** (APNs, FCM) to wake the app when the socket is closed.\n- A **gateway** process holds many connections. Its job is narrow: authenticate the connection, keep heartbeats (ping/pong) to detect dead peers, forward client frames to the chat service and push server events down. Keeping it thin means it rarely needs to be redeployed, which matters because a redeploy drops every connection it holds.\n- Because connections are stateful, the load balancer must support WebSockets and long idle timeouts, and clients must reconnect with **jittered backoff**; otherwise a gateway restart causes a synchronized reconnect storm.",
    "### Ordering, delivery and dedup",
    "- **Order per conversation, not globally.** A global order would need one sequencer for the whole system. Users only perceive order within a conversation, so the chat service assigns `seq = last_seq + 1` per conversation, atomically with the insert (one writer per conversation at a time: a row lock, a conditional write, or routing each conversation to one owner).\n- **Ack after durable write.** The sender's client shows a message as \"sent\" only after the server returns its `seq`, which happens after the message is stored. Until then the client keeps it in an outbox and retries.\n- **Idempotent sends.** The client generates a unique `client_msg_id` per message. A retried send with the same id returns the already-stored message: at-least-once transport with exactly-once *effect*.\n- **Delivery is a push plus a pull.** Pushing to online recipients is a best-effort optimization. Correctness comes from the **cursor**: each device stores the highest `seq` it has per conversation and, on reconnect or when it sees a gap (got 4 while holding 2), fetches `after=2`. Pushes may be dropped, duplicated or reordered without breaking anything.\n- **Receipts** (delivered, read) are just more events, usually stored as a per-member \"read up to seq\" pointer rather than a flag per message.",
    "### Presence",
    "Presence (\"online\", \"last seen\") is high-churn, low-value data. Gateways write `user → {gateway, last_heartbeat}` to an in-memory store with a short TTL; a user is online while the key exists. Fan-out of presence changes is the expensive part (a user with 500 contacts going online is 500 events), so systems batch, rate-limit, or only send presence for conversations currently on screen.",
  ),
  deepDive: md(
    "### Worked design (the method, step by step)",
    "**1. Requirements.** Functional: 1:1 and group chat (groups up to 500 members), text messages and attachments (via object storage, out of scope here), message history on any device, online presence, delivered/read receipts, push notifications when offline. Non-functional: end-to-end delivery p99 under ~500 ms for online recipients; no message lost once acknowledged; same order for all members of a conversation; highly available (users notice chat outages immediately); history kept indefinitely. Out of scope: end-to-end encryption protocol, voice/video.",
    "**2. Estimates** (assumptions stated): 50M daily active users, 40 messages sent per user per day → 2B messages/day ≈ 23K/s average; peak factor 3 → ~70K messages/s. Average stored message 200 B with metadata → 400 GB/day, ≈ 146 TB/year, ≈ 440 TB/year with 3 replicas. Concurrent connections at peak: assume 30% of DAU → 15M sockets; at an assumed 50K connections per gateway (to leave memory and CPU headroom; measure yours) → ~300 gateways. Group fan-out: if the average message reaches 5 recipients, deliveries are ~350K/s at peak. Conclusions: storage is **write-heavy and append-only**, partitioned by conversation; the connection tier is the largest fleet; fan-out, not storage, dominates delivery traffic.",
    "**3. API.**",
    fence(`WebSocket wss://chat.example.com/v1/connect   (auth token in the upgrade request)
  client → server  {"type":"send","conv":"c42","client_msg_id":"u7-8f3a","text":"hi"}
  server → client  {"type":"ack","client_msg_id":"u7-8f3a","seq":1234}
  server → client  {"type":"msg","conv":"c42","seq":1235,"from":"u9","text":"hey"}
  client → server  {"type":"read","conv":"c42","up_to":1235}
HTTP (history and catch-up)
  GET  /v1/conversations/c42/messages?after=1200&limit=100   → messages in seq order
  POST /v1/conversations                                       → create a group`, 'text'),
    "**4. Data model.** `messages(conv_id, seq, sender_id, client_msg_id, body, created_at)` with primary key `(conv_id, seq)`, a unique constraint on `(conv_id, client_msg_id)` for dedup, partitioned by `conv_id` so a conversation's history is one contiguous range read. `conversations(conv_id, last_seq, ...)`, `members(conv_id, user_id, read_up_to)`, and a per-user `inbox(user_id, conv_id, last_seq)` index for \"my conversations, most recent first\". Very large or very old conversations can bucket the partition by time (`conv_id, month`) so partitions stay bounded.",
    "**5. High-level design.** See the diagram: clients → load balancer → gateway tier (WebSockets) → chat service, which assigns sequence numbers and writes to the message store, then publishes the stored message to Kafka. Gateways consume the events for the users they hold. A presence/session registry in Redis maps users to gateways. A push worker sends notifications to offline users through APNs/FCM.",
    "**6. Deep dives.** *Sequence assignment*: an `UPDATE conversations SET last_seq = last_seq + 1 ... RETURNING last_seq` and the insert in one transaction serializes writers per conversation; at very high per-conversation rates, route each conversation to an owner process that assigns sequence numbers in memory and batches writes. *Fan-out to gateways*: (a) the chat service looks up each recipient's gateway in the registry and calls it directly: lowest latency, but the chat service now depends on every gateway's health; (b) publish to a log partitioned by conversation and let gateways subscribe to the conversations their users are in: decoupled and replayable, at the cost of a hop and more consumer state. This design uses (b) with per-gateway routing from the registry. *Large groups*: a 500-member group message is 500 deliveries; cap group size, or for very large \"channels\" switch to pull (clients fetch when they open the channel) like the hybrid in `b8-design-news-feed`.",
    "**7. Bottlenecks and failures.** *Gateway crash*: 50K clients reconnect; with jittered backoff they spread over the remaining gateways and resync by cursor, losing nothing. *Chat service or store slow*: sends queue in client outboxes; the UI shows \"sending\"; nothing is acked that isn't stored. *Kafka lag*: pushes are late but history fetches are correct; alert on consumer lag. *Hot conversation*: one partition takes all writes; per-conversation rate limits and the owner-process approach help. *Registry stale*: a push goes to the wrong gateway and is dropped; the cursor sync repairs it.",
    "**8. Trade-offs.** WebSockets over long polling (lower latency and overhead, at the cost of stateful connections and careful deploys). Per-conversation order over global order (scales horizontally; users never notice cross-conversation order). At-least-once transport plus idempotency keys and cursors over trying to build exactly-once delivery. A wide-column or partitioned store over a single relational database once message volume passes what one primary can absorb; a relational database is a fine start for a smaller product.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Chat: WebSocket gateways, ordered message store, Kafka fan-out and push',
        design: {
          nodes: [
            { id: 'user', kind: 'client', label: 'Mobile & web clients', x: 70, y: 280 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer (WebSocket-aware)', x: 220, y: 280, replicas: 2, config: { idleTimeout: '1h' } },
            { id: 'gw', kind: 'go-service', label: 'Gateways (hold sockets)', x: 400, y: 280, replicas: 300, config: { connsPerGateway: '≈50K (assumed)', heartbeat: '30s ping/pong' } },
            { id: 'chat', kind: 'go-service', label: 'Chat service', x: 600, y: 180, replicas: 20, config: { assigns: 'seq per conversation', dedup: 'client_msg_id' } },
            { id: 'store', kind: 'postgres', label: 'Message store (partitioned by conv_id)', x: 860, y: 110, replicas: 3, config: { key: '(conv_id, seq)', unique: '(conv_id, client_msg_id)' } },
            { id: 'reg', kind: 'redis', label: 'Presence & session registry', x: 600, y: 470, replicas: 2, config: { role: 'session registry (user → gateway, TTL 60s)' } },
            { id: 'bus', kind: 'kafka', label: 'Kafka (stored messages)', x: 860, y: 300, replicas: 3, config: { partitionKey: 'conv_id' } },
            { id: 'push', kind: 'worker', label: 'Push notifier', x: 860, y: 480, replicas: 3 },
            { id: 'apns', kind: 'external-api', label: 'APNs / FCM', x: 940, y: 560, config: { timeout: '5s' } },
            { id: 'mon', kind: 'monitoring', label: 'Metrics & traces', x: 220, y: 500 },
          ],
          edges: [
            { id: 'u-lb', from: 'user', to: 'lb', protocol: 'websocket', label: 'wss://' },
            { id: 'lb-gw', from: 'lb', to: 'gw', protocol: 'websocket' },
            { id: 'gw-chat', from: 'gw', to: 'chat', protocol: 'grpc', label: 'send / history' },
            { id: 'chat-store', from: 'chat', to: 'store', protocol: 'sql', label: 'seq + insert in one tx' },
            { id: 'chat-bus', from: 'chat', to: 'bus', protocol: 'kafka', async: true, label: 'publish stored msg' },
            { id: 'bus-gw', from: 'bus', to: 'gw', protocol: 'kafka', async: true, label: 'deliver to online users' },
            { id: 'gw-reg', from: 'gw', to: 'reg', protocol: 'redis', label: 'register / heartbeat' },
            { id: 'chat-reg', from: 'chat', to: 'reg', protocol: 'redis', label: 'who is online, where' },
            { id: 'bus-push', from: 'bus', to: 'push', protocol: 'kafka', async: true },
            { id: 'push-reg', from: 'push', to: 'reg', protocol: 'redis', label: 'offline?' },
            { id: 'push-apns', from: 'push', to: 'apns', protocol: 'https' },
            { id: 'gw-mon', from: 'gw', to: 'mon', protocol: 'otlp', async: true },
            { id: 'chat-mon', from: 'chat', to: 'mon', protocol: 'otlp', async: true },
            { id: 'push-mon', from: 'push', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'send', name: 'Send a message to an online friend', steps: [
                { edge: 'u-lb', note: 'send {conv, client_msg_id, text} over the open socket' },
                { edge: 'lb-gw' },
                { edge: 'gw-chat' },
                { edge: 'chat-store', note: 'last_seq+1 and INSERT in one transaction; duplicate client_msg_id returns the stored row' },
                { edge: 'chat-store', reverse: true, note: 'seq = 1235' },
                { edge: 'chat-bus', note: 'publish the stored message (keyed by conv_id)' },
                { edge: 'gw-chat', reverse: true, note: 'ack only after the durable write' },
                { edge: 'lb-gw', reverse: true },
                { edge: 'u-lb', reverse: true, note: 'sender sees ✓ with seq 1235' },
                { edge: 'bus-gw', note: "the recipient's gateway consumes it" },
                { edge: 'lb-gw', reverse: true },
                { edge: 'u-lb', reverse: true, note: 'recipient gets {seq 1235}; a gap triggers GET ?after=' },
              ],
            },
            {
              id: 'offline', name: 'Recipient offline: push notification', steps: [
                { edge: 'bus-push', note: 'push notifier consumes every stored message' },
                { edge: 'push-reg', note: 'is the recipient connected anywhere?' },
                { edge: 'push-reg', reverse: true, note: 'no key: offline' },
                { edge: 'push-apns', note: 'notify, collapse key per conversation' },
                { edge: 'push-apns', reverse: true },
              ],
            },
            {
              id: 'reconnect', name: 'Reconnect and catch up', steps: [
                { edge: 'u-lb', note: 'new socket after a network change (jittered backoff)' },
                { edge: 'lb-gw' },
                { edge: 'gw-reg', note: 'register user → this gateway' },
                { edge: 'gw-reg', reverse: true },
                { edge: 'gw-chat', note: 'history after last seen seq, per conversation' },
                { edge: 'chat-store', note: 'range read on (conv_id, seq > cursor)' },
                { edge: 'chat-store', reverse: true },
                { edge: 'gw-chat', reverse: true },
                { edge: 'lb-gw', reverse: true },
                { edge: 'u-lb', reverse: true, note: 'missed messages, in order' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The gateway tier is the biggest fleet and deliberately thin. The chat service is the only writer of sequence numbers, and it acknowledges a message only after storing it. Kafka decouples storing from delivering: gateways and the push notifier consume stored messages at their own pace. Play the three flows; note that the push to the recipient is an optimization, while the reconnect flow (a range read after a cursor) is what makes delivery reliable. The diagram draws one chat service; at large scale each conversation is routed to an owner instance so sequence assignment stays cheap.",
    ),
  },
  tradeoffs: md(
    "- **WebSockets vs long polling vs SSE.** WebSockets: lowest latency, bidirectional, but stateful connections complicate deploys, load balancing and autoscaling. Long polling: works through any proxy and keeps servers stateless, but costs a request per batch and adds latency. SSE: simple server push over HTTP, but client → server still needs separate requests.\n- **Storage: relational vs wide-column.** A partitioned relational database gives transactions for seq assignment and dedup and is the simpler start. Wide-column stores (Cassandra, ScyllaDB, HBase/Bigtable) are built for huge append-heavy, partition-keyed data and multi-datacenter replication, but you implement sequence assignment and uniqueness yourself (owner process, conditional writes).\n- **Push to gateways directly vs via a log.** Direct RPC is one hop faster; a log adds replay, buffering during gateway restarts and independent consumers (push, search indexing, analytics) at the cost of latency and an extra system.\n- **Per-conversation sequence vs time-ordered ids.** A dense per-conversation `seq` makes gaps detectable (\"I have 2, got 4\"), which drives the catch-up logic. Snowflake-style time-ordered ids avoid a per-conversation counter but have gaps by design, so clients need another way to know they missed something.\n- **Fan-out on write for large groups.** Fine for groups of hundreds; for channels with tens of thousands of members, store once and let clients pull.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
)

type Msg struct {
	Conv     string
	Seq      int // assigned by the server, per conversation
	From     string
	ClientID string // generated by the sender; makes retries idempotent
	Text     string
}

type conversation struct {
	members []string
	nextSeq int
	log     []Msg
	byID    map[string]Msg // ClientID -> stored message
}

// Hub is the chat service core: it orders messages per conversation, stores
// them, and pushes them to connected members. Offline members catch up later.
type Hub struct {
	mu     sync.Mutex
	convs  map[string]*conversation
	online map[string]chan Msg // user -> their connection's outbound queue
}

func NewHub() *Hub {
	return &Hub{convs: map[string]*conversation{}, online: map[string]chan Msg{}}
}

func (h *Hub) Create(conv string, members ...string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.convs[conv] = &conversation{members: members, byID: map[string]Msg{}}
}

func (h *Hub) Connect(user string) <-chan Msg {
	h.mu.Lock()
	defer h.mu.Unlock()
	ch := make(chan Msg, 16) // bounded: a slow client must not block the hub
	h.online[user] = ch
	return ch
}

func (h *Hub) Disconnect(user string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.online, user)
}

// Send stores the message with the next sequence number and fans it out.
// A retry with the same ClientID returns the original message unchanged.
func (h *Hub) Send(conv, from, clientID, text string) Msg {
	h.mu.Lock()
	defer h.mu.Unlock()
	c := h.convs[conv]
	if m, dup := c.byID[clientID]; dup {
		return m
	}
	c.nextSeq++
	m := Msg{Conv: conv, Seq: c.nextSeq, From: from, ClientID: clientID, Text: text}
	c.log = append(c.log, m)
	c.byID[clientID] = m
	for _, u := range c.members {
		if ch, ok := h.online[u]; ok && u != from {
			select {
			case ch <- m:
			default: // queue full: drop the push; the client will sync
			}
		}
	}
	return m
}

// Since returns the messages after the client's last seen sequence number.
func (h *Hub) Since(conv string, after int) []Msg {
	h.mu.Lock()
	defer h.mu.Unlock()
	log := h.convs[conv].log
	if after >= len(log) {
		return nil
	}
	return append([]Msg(nil), log[after:]...)
}

func drain(user string, ch <-chan Msg) {
	for {
		select {
		case m := <-ch:
			fmt.Printf("  push to %s: #%d %s: %s\\n", user, m.Seq, m.From, m.Text)
		default:
			return
		}
	}
}

func main() {
	h := NewHub()
	h.Create("trip", "ana", "ben", "cai")
	ben := h.Connect("ben")
	h.Connect("ana")

	fmt.Println("ana sends two messages; cai is offline")
	h.Send("trip", "ana", "a-1", "train at 9?")
	h.Send("trip", "ana", "a-2", "or 10")
	drain("ben", ben)

	fmt.Println("ben's ack was lost, so his client retries with the same id")
	m1 := h.Send("trip", "ben", "b-1", "9 works")
	m2 := h.Send("trip", "ben", "b-1", "9 works")
	fmt.Printf("  first #%d, retry #%d (stored once)\\n", m1.Seq, m2.Seq)

	fmt.Println("cai comes online with last seen seq 0 and syncs")
	for _, m := range h.Since("trip", 0) {
		fmt.Printf("  sync: #%d %s: %s\\n", m.Seq, m.From, m.Text)
	}
}`,
    expectedOutput: `ana sends two messages; cai is offline
  push to ben: #1 ana: train at 9?
  push to ben: #2 ana: or 10
ben's ack was lost, so his client retries with the same id
  first #3, retry #3 (stored once)
cai comes online with last seen seq 0 and syncs
  sync: #1 ana: train at 9?
  sync: #2 ana: or 10
  sync: #3 ben: 9 works`,
  },
  walkthrough: [
    { lines: [8, 21], text: "A message carries a server-assigned `Seq` (the order everyone agrees on) and a sender-generated `ClientID` (the idempotency key). Each conversation keeps its own counter, its log, and an index from `ClientID` to the stored message." },
    { lines: [23, 53], text: "The hub maps users to their connection's outbound channel. The channel is **bounded**: in a real gateway, a slow client must never block delivery to everyone else." },
    { lines: [55, 77], text: "`Send` is the core. Under the lock: a known `ClientID` returns the original message (a retry); otherwise assign `nextSeq`, append to the log (the durable write in a real system), remember the id, then push to online members with a non-blocking `select`. A full queue drops the push, which is safe because clients sync by cursor." },
    { lines: [79, 88], text: "`Since` is the catch-up API: everything after the client's cursor, as a copy so callers cannot modify the log. Because `seq` values are dense (1, 2, 3...), `log[after:]` is exactly the missing range." },
    { lines: [90, 99], text: "`drain` reads whatever is queued for a connection without blocking, standing in for the gateway writing frames to the socket." },
    { lines: [101, 110], text: "Ana sends two messages. Ben is online and receives pushes #1 and #2. Cai is offline and receives nothing yet." },
    { lines: [112, 115], text: "Ben's client didn't get the ack and resends with the same id. The hub returns the stored message #3 both times: one row, one sequence number, no duplicate on anyone's screen." },
    { lines: [117, 120], text: "Cai reconnects with cursor 0 and fetches everything after it, in order. Delivery correctness comes from this pull, not from the pushes." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'retries' } },
    instructions: md(
      "**Simulation: retries without idempotency.**",
      "1. Send a request and drop the response. Let the client retry. How many times did the server apply the operation? In chat terms, how many copies of the message does the recipient see?\n2. Turn on an idempotency key and repeat. What does the server return to the retry?\n3. Add jittered backoff and crash a server with many clients attached. Compare the reconnect spike with and without jitter.",
      "**Try it in Go:** in the example, change the retry to use a new id (`\"b-2\"`). What does the sync now print? Then make the outbound channel capacity 1 and send three messages to Ben before draining: which pushes are dropped, and does Ben still end up with every message if he calls `Since` with his last seen seq?",
      "**In the architecture diagram:** mark the Kafka cluster as down. Which flows still work (sending and history: yes; live pushes and notifications: delayed)? That is the point of acknowledging after the store write rather than after publishing.",
    ),
  },
  production: md(
    "- **Deploying gateways**: drain gradually (stop accepting, ask clients to reconnect elsewhere in batches) instead of killing processes with 50K sockets; budget connection churn per minute.\n- **Limits**: maximum message size, messages per second per user and per conversation, group size, and connection attempts per IP, enforced at the gateway.\n- **Observability**: connections per gateway, send → ack latency, ack → recipient push latency (end-to-end), Kafka consumer lag, reconnect rate, sync (catch-up) request rate. A rise in catch-up requests often reveals dropped pushes.\n- **Security**: authenticate the WebSocket upgrade (token, not a cookie alone, to avoid cross-site WebSocket hijacking; check the `Origin` header), authorize every send against conversation membership, TLS everywhere; end-to-end encryption changes the server into a relay of ciphertext and moves search and moderation to clients.\n- **Retention and privacy**: deletion must remove messages from the store, caches, search indexes and backups within the promised time.\n- **Cost**: the connection tier is mostly memory; measure per-connection memory in your gateway (goroutines and buffers per socket) before sizing the fleet.",
  ),
  mistakes: [
    {
      title: 'Acknowledging before the message is durable',
      explanation: "If the server acks when it has published to a broker or pushed to recipients but before the store write commits, a crash between the two loses a message the sender believes was delivered. Ack after the durable write; everything else (pushes, notifications) can be retried from the stored message.",
    },
    {
      title: 'Ordering by client timestamps',
      explanation: "Phone clocks are wrong by seconds to minutes, and two members' clocks disagree. Sorting by sender time shows different orders on different devices. The server assigns the order (`seq`) when it stores the message; client timestamps are display-only.",
    },
    {
      title: 'Treating pushes as the delivery guarantee',
      explanation: "Sockets drop, gateways restart and pushes get lost. If clients only learn about messages from pushes, they silently miss some. Clients must track a cursor per conversation and fetch `after=cursor` on reconnect and whenever they see a gap.",
    },
    {
      title: 'Blocking the hub on a slow connection',
      wrong: `for _, u := range members {
	h.online[u] <- m // blocks if this client's buffer is full
}`,
      right: `for _, u := range members {
	select {
	case h.online[u] <- m:
	default: // drop; the client catches up by cursor
	}
}`,
      explanation: "One slow mobile client with a full buffer would stall delivery to the whole conversation (and with a global lock, the whole hub). Use bounded queues and drop or disconnect slow consumers.",
    },
  ],
  bestPractices: [
    "Assign order on the server, per conversation, at the moment of the durable write.",
    "Make sends idempotent with client-generated message ids and a uniqueness constraint.",
    "Treat push delivery as best effort; make cursor-based sync the source of truth.",
    "Keep gateways thin and stateless apart from the sockets; reconnect with jittered backoff.",
    "Partition message storage by conversation and bound partition size by time buckets.",
    "Rate-limit presence fan-out and large-group deliveries.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A client receives pushes out of order and buffers them by sequence number. Its last shown seq is 0. What does it print?',
      code: `package main

import (
	"fmt"
	"slices"
)

type M struct {
	Seq  int
	Text string
}

func main() {
	arrived := []M{{2, "b"}, {1, "a"}, {4, "d"}}
	slices.SortFunc(arrived, func(x, y M) int { return x.Seq - y.Seq })
	next := 1
	for _, m := range arrived {
		if m.Seq != next {
			fmt.Println("gap before", m.Seq, "- fetch", next)
			break
		}
		fmt.Println("show", m.Text)
		next++
	}
}`,
      answer: `show a
show b
gap before 4 - fetch 3`,
      explanation: "After sorting, 1 and 2 are contiguous and can be shown. 4 arrives but 3 is missing, so the client must not show 4 yet; it asks the server for messages after 2. Dense per-conversation sequence numbers make the gap detectable.",
    },
    {
      kind: 'mcq',
      prompt: 'A sender\'s phone loses its connection right after sending, before receiving the ack. It reconnects and resends. What prevents a duplicate message?',
      options: [
        'TCP retransmission',
        'The server deduplicates on a client-generated message id (unique per conversation)',
        'Kafka exactly-once semantics',
        'Ordering messages by timestamp',
      ],
      answer: 1,
      explanation: "The resend is a new request on a new connection, so TCP can't help, and broker settings don't cover the client → server hop. An idempotency key stored with the message lets the server return the original instead of inserting again.",
    },
    {
      kind: 'mcq',
      prompt: 'Which ordering guarantee does a large chat system usually provide?',
      options: [
        'A single global order of all messages',
        'Order within each conversation, assigned by the server',
        'Order by each sender\'s device clock',
        'No ordering; clients sort however they like',
      ],
      answer: 1,
      explanation: "Users only perceive order inside a conversation. Per-conversation sequence numbers scale horizontally; a global order would need one sequencer for everything.",
    },
    {
      kind: 'mcq',
      prompt: 'Estimates say 15M concurrent connections at peak. What is the main sizing input for the gateway fleet?',
      options: [
        'Message storage per year',
        'Connections per gateway you have measured to be safe (memory, CPU, file descriptors)',
        'The number of Kafka partitions',
        'Database IOPS',
      ],
      answer: 1,
      explanation: "The gateway fleet is sized by concurrent connections divided by safe connections per instance, which depends on per-connection memory and heartbeat/CPU cost. Measure it under load rather than guessing.",
    },
  ],
  exercises: [
    {
      id: 'b8-chat-conversation-log',
      title: 'An ordered, deduplicating conversation log',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the core of the chat service for one conversation.",
        "- `Append(from, clientID, text)` assigns the next sequence number (1, 2, 3, ...) and stores the message. If `clientID` was already used, return the stored message and store nothing.\n- `Since(after)` returns a **copy** of the messages with `Seq > after`, in order.\n- Both must be safe for concurrent use: the tests run 20 goroutines that each send 50 messages and retry every one of them. The result must be exactly 1,000 messages numbered 1..1000 with no gaps.",
        "Note that the zero value `var c Conversation` must work, so create the map lazily.",
      ),
      starter: `package main

import (
	"fmt"
	"sync"
)

type Msg struct {
	Seq      int
	From     string
	ClientID string
	Text     string
}

// Conversation orders and stores the messages of one chat. It is used by many
// connection goroutines at once, so it must be safe for concurrent use.
type Conversation struct {
	mu   sync.Mutex
	log  []Msg
	byID map[string]Msg
}

// Append assigns the next sequence number (1, 2, 3, ...) and stores the
// message. If clientID was already seen, it returns the stored message and
// does not store a duplicate.
func (c *Conversation) Append(from, clientID, text string) Msg {
	// TODO: lock, dedupe by clientID, assign Seq, store.
	return Msg{}
}

// Since returns a copy of the messages with Seq > after, in order.
func (c *Conversation) Since(after int) []Msg {
	// TODO
	return nil
}

func main() {
	var c Conversation
	c.Append("ana", "a-1", "hi")
	c.Append("ben", "b-1", "hey")
	c.Append("ben", "b-1", "hey") // retry
	for _, m := range c.Since(0) {
		fmt.Println(m.Seq, m.From, m.Text)
	}
}`,
      solution: `package main

import (
	"fmt"
	"sync"
)

type Msg struct {
	Seq      int
	From     string
	ClientID string
	Text     string
}

// Conversation orders and stores the messages of one chat. It is used by many
// connection goroutines at once, so it must be safe for concurrent use.
type Conversation struct {
	mu   sync.Mutex
	log  []Msg
	byID map[string]Msg
}

// Append assigns the next sequence number (1, 2, 3, ...) and stores the
// message. If clientID was already seen, it returns the stored message and
// does not store a duplicate.
func (c *Conversation) Append(from, clientID, text string) Msg {
	c.mu.Lock()
	defer c.mu.Unlock()
	if m, ok := c.byID[clientID]; ok {
		return m
	}
	if c.byID == nil {
		c.byID = map[string]Msg{}
	}
	m := Msg{Seq: len(c.log) + 1, From: from, ClientID: clientID, Text: text}
	c.log = append(c.log, m)
	c.byID[clientID] = m
	return m
}

// Since returns a copy of the messages with Seq > after, in order.
func (c *Conversation) Since(after int) []Msg {
	c.mu.Lock()
	defer c.mu.Unlock()
	if after < 0 {
		after = 0
	}
	if after >= len(c.log) {
		return nil
	}
	return append([]Msg(nil), c.log[after:]...)
}

func main() {
	var c Conversation
	c.Append("ana", "a-1", "hi")
	c.Append("ben", "b-1", "hey")
	c.Append("ben", "b-1", "hey") // retry
	for _, m := range c.Since(0) {
		fmt.Println(m.Seq, m.From, m.Text)
	}
}`,
      hints: [
        "Lock `c.mu` at the top of both methods and `defer` the unlock.",
        "Check `c.byID[clientID]` before assigning a sequence number; reading from a nil map is fine, writing is not.",
        "`Seq` can be `len(c.log) + 1`, and `append([]Msg(nil), c.log[after:]...)` makes the copy.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"fmt"
	"sync"
	"testing"
)

func TestOrderAndDedup(t *testing.T) {
	var c Conversation
	a := c.Append("ana", "a-1", "hi")
	b := c.Append("ben", "b-1", "hey")
	again := c.Append("ben", "b-1", "hey (retry)")
	if a.Seq != 1 || b.Seq != 2 {
		t.Fatalf("seqs = %d, %d; want 1, 2", a.Seq, b.Seq)
	}
	if again != b {
		t.Fatalf("retry returned %+v, want the stored %+v", again, b)
	}
	all := c.Since(0)
	if len(all) != 2 {
		t.Fatalf("Since(0) has %d messages, want 2 (retry must not be stored)", len(all))
	}
	if got := c.Since(1); len(got) != 1 || got[0].Seq != 2 {
		t.Fatalf("Since(1) = %+v, want only seq 2", got)
	}
	if got := c.Since(2); len(got) != 0 {
		t.Fatalf("Since(2) = %+v, want none", got)
	}
}

func TestSinceReturnsCopy(t *testing.T) {
	var c Conversation
	c.Append("ana", "a-1", "hi")
	got := c.Since(0)
	got[0].Text = "changed"
	if c.Since(0)[0].Text != "hi" {
		t.Fatal("Since must return a copy; callers changed the stored log")
	}
}

func TestConcurrentSenders(t *testing.T) {
	var c Conversation
	var wg sync.WaitGroup
	for g := range 20 {
		wg.Go(func() {
			for i := range 50 {
				id := fmt.Sprintf("u%d-%d", g, i)
				c.Append(fmt.Sprintf("u%d", g), id, "x")
				c.Append(fmt.Sprintf("u%d", g), id, "x") // every message retried once
			}
		})
	}
	wg.Wait()
	all := c.Since(0)
	if len(all) != 1000 {
		t.Fatalf("stored %d messages, want 1000", len(all))
	}
	for i, m := range all {
		if m.Seq != i+1 {
			t.Fatalf("message %d has seq %d: sequence numbers must be 1..n with no gaps", i, m.Seq)
		}
	}
}` },
      expectedOutputDescription: 'Sequence numbers are dense and ordered, retries are not stored twice, Since returns a copy, and concurrent senders produce exactly 1..1000.',
    },
  ],
  realWorld: md(
    "- **Discord** has written publicly about its message storage: in 2017 it moved messages from MongoDB to Cassandra, partitioning by channel and a time bucket ([How Discord Stores Billions of Messages](https://discord.com/blog/how-discord-stores-billions-of-messages)), and in 2023 it described migrating to ScyllaDB with an intermediate data-service layer that coalesces concurrent reads of the same hot data ([How Discord Stores Trillions of Messages](https://discord.com/blog/how-discord-stores-trillions-of-messages)). Both posts are good examples of partition-size and hot-partition problems in chat storage.\n- **Slack** describes its real-time messaging architecture, with gateway servers holding client WebSocket connections and separate servers that own channels and fan messages out ([Real-time Messaging](https://slack.engineering/real-time-messaging/)).\n- The **WebSocket protocol** is specified in [RFC 6455](https://www.rfc-editor.org/rfc/rfc6455), including the opening handshake, ping/pong control frames and the `Origin` header servers should check.\n- Other details of large chat products (exact fleet sizes, ordering schemes) are mostly not public; treat numbers you see quoted without a source with suspicion.",
  ),
  goConnection: {
    lessons: ['l5-websockets', 'l5-websocket-hub', 'l4-select-basics', 'l4-buffered-channels', 'l4-mutex', 'l4-waitgroup', 'l5-graceful-shutdown'],
    note: md(
      "A Go gateway is a natural fit: one goroutine (or a reader/writer pair) per connection is cheap, and the hub pattern from `l5-websocket-hub` is the in-process version of this lesson's design. The example's non-blocking `select` send to a bounded channel is the standard way to stop one slow client from stalling a broadcast. `sync.Mutex` serializes sequence assignment per conversation, and `sync.WaitGroup.Go` (used in the exercise tests) is a tidy way to run concurrent senders. Graceful shutdown (`l5-graceful-shutdown`) matters even more for gateways, which must drain sockets rather than cut them.",
    ),
  },
  summary: [
    'Chat needs persistent connections, per-conversation ordering, durable acks, idempotent sends, offline catch-up and presence.',
    'A thin WebSocket gateway tier holds connections; a chat service assigns sequence numbers and stores before acking.',
    'Pushes are best effort; cursor-based sync ("after seq N") is what guarantees nothing is missed.',
    'Client message ids turn at-least-once retries into exactly-once effects.',
    'Partition storage by conversation; switch very large groups from push to pull.',
  ],
  furtherReading: [
    { title: 'RFC 6455: The WebSocket Protocol', url: 'https://www.rfc-editor.org/rfc/rfc6455', kind: 'spec' },
    { title: 'MDN: The WebSocket API', url: 'https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API', kind: 'official' },
    { title: 'Discord: How Discord Stores Billions of Messages', url: 'https://discord.com/blog/how-discord-stores-billions-of-messages', kind: 'blog' },
    { title: 'Discord: How Discord Stores Trillions of Messages', url: 'https://discord.com/blog/how-discord-stores-trillions-of-messages', kind: 'blog' },
    { title: 'Slack Engineering: Real-time Messaging', url: 'https://slack.engineering/real-time-messaging/', kind: 'blog' },
  ],
  thinking: {
    model:
      'Chat is a **per-conversation append-only log plus a doorbell**. The log (durable, sequence-numbered) is the truth; pushing over a WebSocket is just a doorbell that says "there is more". If a client can always ask "give me everything after N", lost pushes, reconnects and offline weeks all become the same easy case.',
    questions: [
      'What are the guarantees: ordering within a conversation, no loss, no duplicates, delivery within how long?',
      'How many concurrent connections at peak, and how many gateways does that need?',
      'At what point is a message acknowledged to the sender: before or after it is durable?',
      'Who assigns the order, and what makes a retried send harmless?',
      'How does a client that was offline or switched networks catch up?',
    ],
    approach: [
      'Size concurrent connections and messages per second; let connection count size the gateway tier and message rate size storage.',
      'Keep gateways thin: hold sockets, authenticate, forward; put logic in a chat service behind them.',
      'In the chat service, assign a per-conversation sequence number, store the message, then acknowledge.',
      'Make sends idempotent with a client message id, and make clients sync by cursor after every reconnect.',
      'Route pushes through a registry of user to gateway, and switch very large groups from push to pull.',
    ],
    rulesOfThumb: [
      'Never acknowledge a message the system could still lose.',
      'Order by a server-assigned sequence per conversation, never by client clocks.',
      'A slow client must not slow the others: give each connection a bounded outbound buffer and drop or disconnect when it fills.',
      'Presence is soft state with a TTL; it is fine for it to be a few seconds wrong.',
    ],
    misconceptions: [
      {
        myth: 'WebSocket delivery is the delivery guarantee.',
        reality: 'Pushes can be lost at any time. The guarantee comes from the durable log and cursor-based sync.',
      },
      {
        myth: 'Chat needs global ordering of all messages.',
        reality: 'Users only see order within a conversation, so ordering per conversation is enough and scales far better.',
      },
    ],
    models: ['everything-is-a-queue', 'assume-it-happens-twice', 'where-is-the-state'],
  },
}
