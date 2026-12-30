import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'communication',
  title: 'Communication',
  blurb: 'How services talk: ask and wait, hand off work, announce what happened, or keep a line open. Pick by who must wait for whom, and what happens when the other side is down. Then the long-lived edges: phones that sync offline, webhooks to servers you do not run, and event shapes that outlive their code.',
  sections: [
    {
      title: 'REST, RPC & GraphQL',
      story: 'rest-rpc-graphql',
      cards: [
        {
          title: 'Which style, where',
          blocks: [
            {
              kind: 'table',
              head: ['Style', 'Shines for', 'Pays with'],
              rows: [
                ['REST over HTTP', 'Public and partner APIs; anything cacheable with `GET`', 'Fixed shapes: extra round trips or extra bytes per screen'],
                ['GraphQL', 'Your own apps with many screens over the same data', 'Harder caching; one query can be very expensive; needs cost limits'],
                ['gRPC (RPC)', 'Service to service inside the data center; streaming', 'Not browser-native; needs generated code and a schema pipeline'],
              ],
            },
            { kind: 'tip', text: 'First question: **who is the client?** Strangers on the internet want REST. Your own mobile app may want GraphQL or a backend-for-frontend. Your own services want typed RPC.' },
          ],
          see: [{ story: 'rest-rpc-graphql', step: 9 }, { story: 'rest-rpc-graphql', step: 5 }],
          lessons: ['b2-arch-api-design', 'l7-communication-choosing'],
        },
        {
          title: 'REST methods',
          blocks: [
            {
              kind: 'table',
              head: ['Method', 'Safe', 'Idempotent', 'Use'],
              rows: [
                ['`GET`', 'yes', 'yes', 'Read; cacheable'],
                ['`PUT`', 'no', 'yes', 'Replace the whole resource'],
                ['`PATCH`', 'no', 'not by default', 'Change some fields'],
                ['`DELETE`', 'no', 'yes', 'Remove (a second call finds nothing to do)'],
                ['`POST`', 'no', 'no', 'Create, or an action; make it safe to retry with an idempotency key'],
              ],
            },
            { kind: 'list', items: ['`200` ok, `201` created, `202` accepted (work continues later), `204` no body', '`400` bad input, `401` who are you, `403` not allowed, `404` not found, `409` conflict, `429` slow down', '`500` our bug, `502`/`504` a dependency failed or timed out, `503` overloaded or down'] },
          ],
          see: [{ story: 'rest-rpc-graphql', step: 1 }],
          lessons: ['l5-rest-resources', 'l5-rest-conventions'],
        },
        {
          title: 'Routes in plain net/http',
          blocks: [
            {
              kind: 'code',
              code: `mux := http.NewServeMux()
mux.HandleFunc("GET /shows/{id}", func(w http.ResponseWriter, r *http.Request) {
	show, err := store.Show(r.Context(), r.PathValue("id"))
	if errors.Is(err, ErrNotFound) {
		http.Error(w, "no such show", http.StatusNotFound)
		return
	}
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(show)
})`,
              caption: 'Since Go 1.22 the standard mux matches method and path pattern. Map domain errors to status codes in one place.',
            },
          ],
          see: [{ story: 'rest-rpc-graphql', step: 1 }],
          lessons: ['l3-routing-patterns', 'l5-responses-json'],
        },
        {
          title: 'A screen on a phone',
          blocks: [
            { kind: 'list', items: ['**Under-fetching**: one screen needs three calls in a chain. Each costs a full round trip on a slow mobile link.', '**Over-fetching**: an endpoint returns 40 fields; the screen shows 4.', 'Fixes: a backend-for-frontend endpoint per screen, sparse fields (`?fields=`), or GraphQL.', 'GraphQL guards: depth and cost limits, persisted (allow-listed) queries, and batching loaders so nested fields do not become N+1 queries.'] },
            { kind: 'warn', text: 'A flexible query language hands the client a way to write expensive queries. Price each query before running it.' },
          ],
          see: [{ story: 'rest-rpc-graphql', step: 2 }, { story: 'rest-rpc-graphql', step: 3 }, { story: 'rest-rpc-graphql', step: 4 }],
          lessons: ['b2-arch-api-design'],
        },
        {
          title: 'Paging and changing',
          blocks: [
            { kind: 'table', head: ['Paging', 'How', 'Deep pages'], rows: [['Offset', '`?offset=40000&limit=20`', 'Slow: the database reads and throws away 40,000 rows; rows shift under inserts'], ['Cursor (keyset)', '`WHERE id > $last ORDER BY id LIMIT 20`', 'Fast at any depth with an index; stable under inserts']] },
            { kind: 'list', items: ['Add fields; never rename or remove one that old clients read. Old app versions live for years.', 'Clients ignore fields they do not know (tolerant reader).', 'In protobuf, never reuse a field number; mark removed ones `reserved`.', 'Breaking change: a new version beside the old one, with a deprecation date and usage metrics.'] },
          ],
          see: [{ story: 'rest-rpc-graphql', step: 6 }, { story: 'rest-rpc-graphql', step: 7 }],
          lessons: ['b2-api-pagination-idempotency', 'b2-api-versioning-evolution', 'l7-protobuf-evolution'],
        },
      ],
    },
    {
      title: 'Message Queues',
      story: 'message-queues',
      cards: [
        {
          title: 'What a queue buys',
          blocks: [
            { kind: 'list', items: ['**Answer now, work later**: the handler stores the input, enqueues `{id}`, replies `202` with a status URL.', '**Spikes become backlog** instead of errors; workers drain it at their own pace.', '**Competing consumers**: each message goes to one worker; add workers to drain faster.', '**Isolation**: a slow or broken worker does not slow the API.'] },
            { kind: 'tip', text: 'Ask: **does the user need the result before the response?** If not, it is a candidate for a queue.' },
          ],
          see: [{ story: 'message-queues', step: 1 }, { story: 'message-queues', step: 2 }, { story: 'message-queues', step: 3 }],
          lessons: ['l5-message-queues', 'l5-background-jobs'],
        },
        {
          title: 'Never lose a job',
          blocks: [
            { kind: 'steps', items: ['Worker receives a message; the queue hides it for a **visibility timeout**.', 'Worker does the work and writes results to deterministic keys.', 'Worker **acks**; only now is the message deleted.', 'No ack before the timeout (crash, deploy): the message reappears for another worker.'] },
            { kind: 'warn', text: 'This is **at-least-once** delivery. Duplicates will happen, so every handler must be idempotent: dedupe by message id, or make the write naturally repeatable.' },
          ],
          see: [{ story: 'message-queues', step: 4 }, { story: 'message-queues', step: 5 }],
          lessons: ['b4-msg-delivery-semantics', 'b4-msg-inbox-dedup'],
        },
        {
          title: 'Do the work, then ack',
          blocks: [
            {
              kind: 'code',
              code: `for d := range deliveries {
	err := resize(ctx, d.Job)
	switch {
	case err == nil:
		d.Ack()
	case d.Attempts >= 5:
		deadLetter(ctx, d, err) // park it for a human
		d.Ack()
	default:
		d.Nack() // redeliver later, with backoff
	}
}`,
              caption: 'Ack after success. Cap attempts so one poison message cannot loop forever.',
            },
          ],
          see: [{ story: 'message-queues', step: 5 }, { story: 'message-queues', step: 6 }],
          lessons: ['l4-worker-pool', 'l5-message-queues'],
        },
        {
          title: 'Order and backlog',
          blocks: [
            {
              kind: 'table',
              head: ['Problem', 'Fix'],
              rows: [
                ['Poison message fails forever', 'Retry limit, then a **dead-letter queue** with an alert and a replay tool'],
                ['Two edits applied out of order', 'Partition by entity id, or carry a version and ignore older writes'],
                ['Arrivals > completions all day', 'Backlog grows without limit: add capacity, or bound the queue and refuse early (`429`/`503`)'],
                ['Spiky, short backlog', 'Fine: that is what the queue is for. Autoscale on queue age, not length'],
              ],
            },
            { kind: 'tip', text: 'Watch the **age of the oldest message**. Length says how much; age says how late users are.' },
          ],
          see: [{ story: 'message-queues', step: 6 }, { story: 'message-queues', step: 7 }, { story: 'message-queues', step: 8 }],
          lessons: ['b5-scale-queues-backpressure', 'b4-msg-ordering-partitions'],
        },
      ],
    },
    {
      title: 'Pub/Sub & Events',
      story: 'pubsub-events',
      cards: [
        {
          title: 'Queue or topic',
          blocks: [
            { kind: 'table', head: ['', 'Queue', 'Topic'], rows: [['Means', '"Someone do this"', '"This happened"'], ['Each message reaches', 'One consumer', 'Every subscriber (one copy per group)'], ['Publisher knows', 'The job', 'Nothing about who listens'], ['Typical use', 'Background jobs', 'Fan-out to email, points, analytics, search']] },
            { kind: 'list', items: ['A **consumer group** shares one subscription: instances in a group split the events; each group gets them all.', 'Name events in the past tense: `TicketBooked`, not `SendEmail`.'] },
          ],
          see: [{ story: 'pubsub-events', step: 2 }, { story: 'pubsub-events', step: 3 }],
          lessons: ['b2-comm-event-driven', 'b5-async-kafka-rabbitmq'],
        },
        {
          title: 'Why publish, and the bill',
          blocks: [
            { kind: 'list', items: ['A chain of synchronous calls multiplies downtime: four dependencies at 99.9% each give about 99.6% for the whole call.', 'With events, one subscriber down only delays its own feature.', 'New features subscribe without touching the publisher.'] },
            { kind: 'table', head: ['You get', 'You pay'], rows: [['Loose coupling', 'Eventual consistency: effects arrive seconds later'], ['Independent deploys', 'Harder debugging: trace ids must ride in every event'], ['Fan-out for free', 'Schema discipline: events are a public contract'], ['Replays', 'Duplicates and reordering to handle in every consumer']] },
          ],
          see: [{ story: 'pubsub-events', step: 1 }, { story: 'pubsub-events', step: 5 }, { story: 'pubsub-events', step: 6 }],
          lessons: ['b2-comm-sync-async', 'b2-comm-event-driven'],
        },
        {
          title: 'Order per key',
          blocks: [
            {
              kind: 'code',
              code: `func partitionFor(key string, partitions int) int {
	h := fnv.New32a()
	h.Write([]byte(key))
	return int(h.Sum32() % uint32(partitions))
}`,
              caption: 'Same key, same partition, same order. Order holds per key, never across the whole topic.',
            },
            { kind: 'warn', text: 'Changing the partition count moves keys. Pick it with growth in mind; one consumer per partition caps parallelism.' },
          ],
          see: [{ story: 'pubsub-events', step: 4 }],
          lessons: ['b4-msg-ordering-partitions'],
        },
        {
          title: 'Saved but never announced',
          blocks: [
            { kind: 'steps', items: ['In one database transaction: write the business row **and** an `outbox` row describing the event.', 'Commit. Either both exist or neither does.', 'A relay reads unsent outbox rows (or change data capture tails the log) and publishes them.', 'Mark sent after the broker confirms. A crash in between republishes: consumers dedupe by event id.'] },
            { kind: 'tip', text: 'A log-based broker keeps events for days. Fix a buggy consumer, reset its offset, and replay to rebuild its data.' },
          ],
          see: [{ story: 'pubsub-events', step: 8 }, { story: 'pubsub-events', step: 9 }],
          lessons: ['b4-dtx-outbox-cdc', 'l5-outbox'],
        },
      ],
    },
    {
      title: 'Real-time Updates',
      story: 'realtime-updates',
      cards: [
        {
          title: 'Four ways to push news',
          blocks: [
            {
              kind: 'table',
              head: ['Technique', 'How', 'Good for', 'Watch out'],
              rows: [
                ['Polling', 'Ask every N seconds', 'Rare changes, few clients, simplest ops', 'Most answers are "no change"; delay up to N'],
                ['Long polling', 'Server holds the request until news or ~25 s', 'Works through any proxy', 'One request per update; reconnect churn'],
                ['Server-sent events', 'One response that keeps streaming text events', 'Server to client feeds, live prices', 'One direction; set no write timeout for the stream'],
                ['WebSocket', 'Upgrade to a two-way connection', 'Chat, games, collaborative editing', 'Stateful servers; need a fan-out layer'],
              ],
            },
            { kind: 'tip', text: 'Ask: **who talks, and how often?** Mostly server to client: SSE. Both ways and chatty: WebSocket. Rare changes: just poll.' },
          ],
          see: [{ story: 'realtime-updates', step: 1 }, { story: 'realtime-updates', step: 3 }, { story: 'realtime-updates', step: 4 }, { story: 'realtime-updates', step: 5 }],
          lessons: ['l5-websockets', 'l5-responses-streaming'],
        },
        {
          title: 'A server-sent event stream',
          blocks: [
            {
              kind: 'code',
              code: `w.Header().Set("Content-Type", "text/event-stream")
w.Header().Set("Cache-Control", "no-cache")
rc := http.NewResponseController(w)
for {
	select {
	case <-r.Context().Done():
		return // client went away
	case bid := <-updates:
		fmt.Fprintf(w, "data: %s\\n\\n", bid)
		rc.Flush()
	}
}`,
              caption: 'The request context ends when the client disconnects, so abandoned streams do not leak goroutines.',
            },
          ],
          see: [{ story: 'realtime-updates', step: 4 }],
          lessons: ['l5-responses-streaming', 'l3-context-http'],
        },
        {
          title: 'Many servers, many sockets',
          blocks: [
            { kind: 'list', items: ['Scale by **connections held**, not requests per second. Each socket costs a file descriptor, buffers and a goroutine or two.', 'A bid lands on one server, but watchers sit on all of them: publish to a shared channel (pub/sub) that every server subscribes to.', 'Give each client a bounded send buffer; drop or disconnect a client that falls behind, never block the broadcast.', 'Raise the open-file limit, and drain connections slowly on deploy so clients do not reconnect all at once.'] },
          ],
          see: [{ story: 'realtime-updates', step: 6 }, { story: 'realtime-updates', step: 7 }],
          lessons: ['l5-websocket-hub', 'b8-design-chat'],
        },
        {
          title: 'When the phone goes offline',
          blocks: [
            { kind: 'steps', items: ['Save every update durably with a sequence number before pushing it.', 'The client remembers the last number it saw.', 'On reconnect it asks for everything after that number (SSE sends `Last-Event-ID` for this).', 'Push is a speed-up; the stored history is the truth.'] },
            { kind: 'tip', text: 'Reconnect with exponential backoff and jitter, or a server restart becomes a reconnect storm.' },
          ],
          see: [{ story: 'realtime-updates', step: 8 }],
          lessons: ['b8-design-notifications', 'l5-websockets'],
        },
      ],
    },
    {
      title: 'Offline-first Sync & Old Clients',
      story: 'offline-sync',
      cards: [
        {
          title: 'The sync loop',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Write locally.** The screen reads and writes an on-device database; each change also goes into an **outbox** of pending edits.',
                '**Phone-made ids.** Each outbox entry gets a random mutation id (a UUID) at tap time; new records get phone-made ids too. Retries resend the same id.',
                '**Push in order.** The server records applied ids (scoped per user) in the same transaction as the change, so a repeat does nothing. The phone drops an entry only after the server confirms.',
                '**Pull changes after a cursor.** Every write appends to a per-tenant change log with a sequence in commit order. The phone sends its opaque cursor, applies the page and saves the new cursor in the same local transaction.',
                '**Deletes are tombstones,** kept for a retention window (say 30 days). A cursor older than that gets `410 Gone`: full resync, then push the outbox again on top.',
              ],
            },
            { kind: 'warn', text: 'Timestamp cursors skip rows: a transaction stamped 10:42:06 that commits at 10:42:09 lands behind a pull made at 10:42:07. Use a sequence assigned in commit order, or a change stream.' },
          ],
          see: [{ story: 'offline-sync', step: 1 }, { story: 'offline-sync', step: 2 }, { story: 'offline-sync', step: 4 }, { story: 'offline-sync', step: 6 }],
          lessons: ['b8-design-file-storage', 'b2-api-pagination-idempotency', 'b4-msg-inbox-dedup'],
        },
        {
          title: 'Conflicts: detect honestly, decide per field',
          blocks: [
            {
              kind: 'code',
              code: `// Apply the edit only if it was based on the current version.
res, err := tx.ExecContext(ctx, \`UPDATE work_orders
	SET status = $1, version = version + 1
	WHERE id = $2 AND version = $3\`, e.Status, e.ID, e.BaseVersion)
if err != nil {
	return err
}
if n, _ := res.RowsAffected(); n == 0 {
	return resolve(ctx, tx, e) // someone else wrote first: run the policy
}`,
              caption: 'Each edit says which version it started from. The server, not a phone clock, decides what happened first.',
            },
            {
              kind: 'table',
              head: ['Data', 'Policy', 'Why'],
              rows: [
                ['Different fields edited (status in the office, notes on the phone)', 'Field-level merge', 'Both edits survive'],
                ['Low stakes ("last viewed", UI preferences)', 'Last writer wins, ordered by the server', 'Simple; never trust device clocks'],
                ['Sets, counters, shared text', 'CRDT', 'Merges automatically; cannot enforce rules like "stock ≥ 0"'],
                ['A signed-off inspection, money', 'Ask the user, show both', 'A wrong merge costs more than a prompt'],
              ],
            },
            { kind: 'tip', text: 'Send intent ("set status to done", "add photo P"), not whole records. Small operations conflict far less than full overwrites.' },
          ],
          see: [{ story: 'offline-sync', step: 7 }, { story: 'offline-sync', step: 8 }],
          lessons: ['b4-cons-eventual-crdts', 'b4-fund-time-clocks'],
        },
        {
          title: 'Old clients live for years',
          blocks: [
            {
              kind: 'list',
              items: [
                'Old apps **keep fields they do not understand** and send patches naming only changed fields; the server never reads a missing field as "set to empty".',
                'New record types an old app cannot render: leave them out for that version, or send a placeholder it already knows.',
                'Every request carries the app version and a sync protocol version. Pick the minimum supported version from a dashboard of active devices by version.',
                'Ship the "upgrade required" handling in the very first release: an app that does not understand it can never be told to upgrade.',
              ],
            },
            {
              kind: 'code',
              code: `func requireVersion(floor Version, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		v, err := ParseVersion(r.Header.Get("X-App-Version"))
		if err != nil {
			http.Error(w, "missing app version", http.StatusBadRequest)
			return
		}
		if v.Less(floor) && r.URL.Path != "/sync/push" { // accept unsent work first
			http.Error(w, "upgrade required", http.StatusUpgradeRequired)
			return
		}
		next.ServeHTTP(w, r)
	})
}`,
              caption: '`426` is one common choice; what matters is that every shipped app version already understands the answer.',
            },
          ],
          see: [{ story: 'offline-sync', step: 9 }, { story: 'offline-sync', step: 10 }],
          lessons: ['b2-api-versioning-evolution', 'l7-protobuf-evolution'],
        },
        {
          title: 'Running sync in production',
          blocks: [
            {
              kind: 'table',
              head: ['Watch', 'Where', 'Means'],
              rows: [
                ['Outbox age (oldest unsent edit)', 'App telemetry, with consent', 'A technician’s work is not reaching the office'],
                ['`410` full-resync rate', 'Server', 'Cursors expiring, or a bad build forcing resyncs'],
                ['Conflicts per field', 'Server', 'A policy or a screen that invites clashes'],
                ['Changes held back by version', 'Server', 'How many people a new floor would lock out'],
              ],
            },
            { kind: 'list', items: ['Rate-limit full resyncs: after an outage thousands of phones resync at once.', 'Every pull re-checks the user and tenant, whatever the cursor says. Encrypt the local database; wipe it on logout or remote sign-out.', 'Test in CI with a fake clock and a flaky network: airplane mode mid-push, duplicate replies, a 45-day-old cursor, an old app version.'] },
          ],
          see: [{ story: 'offline-sync', step: 5 }, { story: 'offline-sync', step: 11 }],
          lessons: ['b7-rel-observability-slos', 'l4-synctest'],
        },
      ],
    },
    {
      title: 'Running a Webhook Platform',
      story: 'webhooks',
      cards: [
        {
          title: 'The delivery pipeline',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Outbox.** The business change and an outbox row (`event_id`, `type`, `payload`) commit in one transaction. The event id is assigned once and never changes.',
                '**Per-endpoint queue.** A dispatcher fans out to deliveries keyed by endpoint, each with its own concurrency cap (say 4) and a hard timeout (say 10 s). One slow customer cannot hold every worker.',
                '**Retry from the database.** Non-`2xx` or timeout counts as a failure; `next_attempt_at` grows (1 min, 5 min, 30 min, 2 h, 6 h, then every 12 h for ~3 days, illustrative) with jitter. Honour `429` with `Retry-After`.',
                '**Back off the endpoint, not each delivery.** A failing endpoint gets one probe, not 3,000 knocks.',
                '**Disable on sustained failure** (days, never one bad hour); email the owner; keep dead letters for 30 days.',
                '**Replay** sends a new timestamp and signature with the **same** `event_id`, through the same queue and cap.',
              ],
            },
            { kind: 'tip', text: 'Per-endpoint caps are a **bulkhead**. With a million endpoints the "queues" are rows in a deliveries table plus a fair scheduler, not a million brokers.' },
          ],
          see: [{ story: 'webhooks', step: 1 }, { story: 'webhooks', step: 3 }, { story: 'webhooks', step: 6 }, { story: 'webhooks', step: 9 }],
          lessons: ['b4-dtx-outbox-cdc', 'b7-res-bulkheads-degradation', 'b7-rel-resilience-patterns'],
        },
        {
          title: 'Sign every delivery',
          blocks: [
            {
              kind: 'code',
              code: `func sign(secret []byte, ts int64, body []byte) string {
	mac := hmac.New(sha256.New, secret)
	fmt.Fprintf(mac, "%d.", ts)
	mac.Write(body)
	return hex.EncodeToString(mac.Sum(nil))
}

func valid(secret []byte, ts int64, body []byte, got string, now time.Time) bool {
	age := now.Sub(time.Unix(ts, 0))
	if age > 5*time.Minute || age < -5*time.Minute {
		return false // outside the window: a replay or a broken clock
	}
	return hmac.Equal([]byte(sign(secret, ts, body)), []byte(got))
}`,
              caption: 'HMAC-SHA256 over timestamp + "." + raw body, compared in constant time. The timestamp is inside the signature, so it cannot be changed.',
            },
            {
              kind: 'list',
              items: [
                'Verify the **raw body bytes** before decoding JSON: re-encoding changes spacing and key order.',
                'Rotation: two valid secrets, two signatures per delivery; drop the old one when the customer says so or after a deadline (say 24 h).',
                'Store secrets encrypted, show them once, and log which secret version signed each delivery.',
              ],
            },
          ],
          see: [{ story: 'webhooks', step: 4 }, { story: 'webhooks', step: 5 }],
          lessons: ['l7-security-crypto', 'b7-sec-secrets'],
        },
        {
          title: 'Receivers, SSRF and on-call',
          blocks: [
            {
              kind: 'table',
              head: ['Risk', 'Defence'],
              rows: [
                ['Duplicates: delivery is at least once', 'Receivers store `event_id` under a unique constraint before working; a repeat returns success'],
                ['Out of order: a retried `created` after `paid`', 'A version or `occurred_at` in each event, or thin events ("invoice 81 changed") and fetch current state'],
                ['SSRF: a customer registers `169.254.169.254` or a `10.x` address', 'Check the IP **at connect time** (a `net.Dialer` `Control` hook) for every dial and redirect; HTTPS only; block loopback, private and link-local; isolated egress'],
                ['Leaking what we fetched', 'Show customers only a trimmed response body from their own endpoint'],
              ],
            },
            { kind: 'tip', text: 'On-call question: **is it us or them?** One endpoint at 0% is a customer problem (email them). Success falling across many unrelated endpoints is ours (DNS, egress, a deploy, a certificate): page. Alert on outbox lag too.' },
          ],
          see: [{ story: 'webhooks', step: 7 }, { story: 'webhooks', step: 10 }, { story: 'webhooks', step: 11 }],
          lessons: ['b4-msg-inbox-dedup', 'l7-security-web', 'b7-sec-owasp-api'],
        },
      ],
    },
    {
      title: 'Event Schemas & Data Contracts',
      story: 'event-schemas',
      cards: [
        {
          title: 'Compatibility modes: who upgrades first',
          blocks: [
            {
              kind: 'table',
              head: ['Mode', 'A new version may', 'Upgrade first', 'Fits'],
              rows: [
                ['Backward', 'Delete fields; add fields with defaults', 'Consumers', 'You run every consumer'],
                ['Forward', 'Add fields; delete fields that had defaults', 'Producers', 'Many teams read the topic'],
                ['Full', 'Add or remove only optional fields with defaults', 'Either', 'Shared topics: the safe default'],
                ['…_TRANSITIVE', 'The same, checked against every earlier version', '—', 'Anyone replays from the start'],
              ],
            },
            { kind: 'list', items: ['A **schema registry** stores every version, gives each an id the producer puts in each message, and **refuses** versions that break the subject’s rule.', 'It sits on the publish path: run it highly available and cache schemas in every client.', 'Events are stored for days or years: the question is whether *any* reader can read *any* event still on disk.'] },
            { kind: 'warn', text: 'Backward alone would have allowed deleting `amount`. Pick the mode from your deploy order: a producer with many readers can never wait for all of them.' },
          ],
          see: [{ story: 'event-schemas', step: 2 }, { story: 'event-schemas', step: 3 }, { story: 'event-schemas', step: 4 }],
          lessons: ['l7-protobuf-evolution', 'b2-comm-event-driven'],
        },
        {
          title: 'Safe and unsafe changes',
          blocks: [
            {
              kind: 'table',
              head: ['Change', 'Verdict'],
              rows: [
                ['Add an optional field with a default', 'Safe'],
                ['Remove an optional field', 'Safe for new readers; old readers get the default'],
                ['Rename a field', 'Breaking: a delete plus an add (Go decodes the missing key as zero)'],
                ['Change a type or unit (dollars → cents)', 'Breaking: add a new field instead'],
                ['Add an enum value', 'Old readers must handle unknown values'],
                ['Reuse a Protobuf field number', 'Silent corruption: mark old numbers and names `reserved`'],
                ['Change what a field means (tax now included)', 'Passes every schema check: needs a new version and a contract'],
              ],
            },
            { kind: 'tip', text: 'Fail the pull request, not the consumers: CI asks the registry whether the schema is compatible. In production only the pipeline registers schemas; producers do not auto-register.' },
          ],
          see: [{ story: 'event-schemas', step: 1 }, { story: 'event-schemas', step: 5 }, { story: 'event-schemas', step: 6 }],
          lessons: ['l7-protobuf-schemas', 'l7-protobuf-evolution', 'b2-api-versioning-evolution'],
        },
        {
          title: 'Envelopes, v2 beside v1, upcasting',
          blocks: [
            {
              kind: 'code',
              code: `func decodeOrderPlaced(env Envelope) (OrderPlacedV2, error) {
	switch env.Version {
	case 1:
		var v OrderPlacedV1
		if err := json.Unmarshal(env.Data, &v); err != nil {
			return OrderPlacedV2{}, err
		}
		return upcastV1(v), nil // documented default: every v1 order was USD
	case 2:
		var v OrderPlacedV2
		err := json.Unmarshal(env.Data, &v)
		return v, err
	}
	return OrderPlacedV2{}, fmt.Errorf("unknown order_placed version %d", env.Version)
}`,
              caption: 'Upcast on read: business code sees only v2 and the stored bytes stay untouched, so a conversion bug can be fixed and replayed.',
            },
            {
              kind: 'list',
              items: [
                'Every event shares an **envelope**: id (for dedupe), type, version, time, source, then data. CloudEvents is a published spec for this.',
                'To break, publish **v2 beside v1** from the same outbox; track "consumers still on v1" as a number with a deadline.',
              ],
            },
          ],
          see: [{ story: 'event-schemas', step: 7 }, { story: 'event-schemas', step: 8 }, { story: 'event-schemas', step: 9 }],
          lessons: ['b2-comm-event-driven', 'l3-json-streaming-custom'],
        },
        {
          title: 'Contracts and poison events',
          blocks: [
            {
              kind: 'list',
              items: [
                'Schemas catch shape, not values. Validate after decoding; send failures to a **dead-letter** queue with the reason and move on, so one bad event cannot block a partition.',
                'Alert on dead-letter depth and give it an owner. Replay after the fix; that is safe only because consumers dedupe by envelope id.',
                'A **data contract** names the owner, the meaning (cents, tax excluded, ISO 4217 currency), the guarantees (at-least-once, usually within 5 minutes, ordered per order id), field classification (PII) and a deprecation policy.',
                'Consumers can add contract tests that run in the producer’s CI, so producers learn who depends on what before they merge.',
              ],
            },
            { kind: 'tip', text: 'Schemas describe bytes; contracts describe promises. Both need a team name next to them.' },
          ],
          see: [{ story: 'event-schemas', step: 10 }, { story: 'event-schemas', step: 11 }],
          lessons: ['b4-msg-inbox-dedup', 'b2-ddd-bounded-contexts'],
        },
      ],
    },
    {
      title: 'Numbers to remember',
      cards: [
        {
          title: 'Talking costs',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~0.5 ms', label: 'Round trip inside one data center (order of magnitude)' },
                { value: '50–150 ms', label: 'Round trip across a continent or ocean (order of magnitude)' },
                { value: '100–300 ms', label: 'Extra on a busy mobile network, per round trip (illustrative)' },
                { value: '202', label: 'Status for "accepted, work continues later"' },
                { value: '~0.996', label: 'Availability of a call needing four 99.9% services in a row' },
                { value: '1 per partition', label: 'Max active consumers per partition in a group' },
              ],
            },
          ],
          see: [{ story: 'rest-rpc-graphql', step: 2 }, { story: 'pubsub-events', step: 1 }],
          lessons: ['b1-est-latency-throughput', 'b2-comm-sync-async'],
        },
        {
          title: 'Live connections',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~25 s', label: 'Typical long-poll hold, under common proxy idle timeouts (illustrative)' },
                { value: '10k–100k+', label: 'Idle WebSocket connections one tuned Go server can hold (order of magnitude; memory-bound)' },
                { value: '~10s of KB', label: 'Memory per idle connection: goroutine stacks plus buffers (order of magnitude)' },
                { value: 'watchers ÷ interval', label: 'Polling load: 300k watchers every 3 s = 100k requests/s' },
              ],
            },
          ],
          see: [{ story: 'realtime-updates', step: 2 }, { story: 'realtime-updates', step: 6 }],
          lessons: ['l5-websockets', 'b1-est-back-of-envelope'],
        },
        {
          title: 'Sync, webhooks and event contracts',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '410 Gone', label: 'Answer for a sync cursor older than the change-log retention: full resync, keep the outbox' },
                { value: '~30 days', label: 'Change-log and tombstone retention window (illustrative)' },
                { value: 'years', label: 'How long some phones run an old app version: every sync change must be safe for them' },
                { value: '±5 min', label: 'Webhook signature timestamp tolerance (illustrative)' },
                { value: '~3 days', label: 'Webhook retry horizon with backoff and jitter (illustrative)' },
                { value: '2', label: 'Valid signing secrets on an endpoint during rotation' },
                { value: '169.254.169.254', label: 'Cloud metadata address: block it, and all private ranges, at connect time' },
                { value: 'v1 + v2', label: 'Event versions published side by side until the last v1 consumer moves' },
              ],
            },
          ],
          see: [{ story: 'offline-sync', step: 6 }, { story: 'webhooks', step: 4 }, { story: 'webhooks', step: 6 }, { story: 'event-schemas', step: 8 }],
          lessons: ['b2-api-versioning-evolution', 'l7-security-crypto'],
        },
      ],
    },
    {
      title: 'If you see this',
      cards: [
        {
          title: 'Symptom, cause, action',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'Screens slow on phones, fast on office Wi-Fi', likely: 'Several chained API calls per screen', act: 'One endpoint per screen (BFF), sparse fields, or GraphQL' },
                { see: 'Deep pages of a list get slower and slower', likely: 'Offset pagination scanning skipped rows', act: 'Switch to cursor (keyset) paging on an indexed column' },
                { see: 'Old app versions crash after a deploy', likely: 'A field renamed or removed', act: 'Add the new field beside the old; deprecate with metrics and a date' },
                { see: 'Users wait seconds for an upload to "finish"', likely: 'Slow work inside the request', act: 'Store, enqueue, reply `202`; do the work in a worker' },
                { see: 'The same job runs twice', likely: 'At-least-once delivery after a timeout or crash', act: 'Idempotent handlers: dedupe by message id, deterministic writes' },
                { see: 'A worker keeps failing on one message', likely: 'Poison message', act: 'Retry limit, dead-letter queue, alert, replay after fixing' },
                { see: 'Queue age climbs all day', likely: 'Arrivals exceed completions', act: 'Scale workers or speed them up; bound the queue and shed early' },
                { see: 'Purchases fail when an unrelated feature is down', likely: 'Synchronous calls to non-critical services', act: 'Publish an event; let that service catch up later' },
                { see: 'Order saved but no email or points', likely: 'Publish failed after commit (dual write)', act: 'Transactional outbox or change data capture' },
                { see: 'Stale state after events: old value wins', likely: 'Same entity handled in parallel, out of order', act: 'Partition by entity id, or version-check writes' },
                { see: 'Live updates reach some users, not others', likely: 'Broadcast only to sockets on the receiving server', act: 'Fan out through a shared pub/sub to every server' },
                { see: 'Connection count spikes after every deploy', likely: 'All clients reconnect at once', act: 'Drain gradually; client backoff with jitter' },
                { see: 'Offline edits vanish after sync, no error anywhere', likely: 'Last writer wins by device clock', act: 'Base versions on every edit; merge per field; ask the user for what matters' },
                { see: 'A field set on the web keeps getting erased', likely: 'Old app versions save whole records without fields they do not know', act: 'Patches that name changed fields; keep unknown fields; hide new types from old versions' },
                { see: 'Phones keep showing deleted records', likely: 'Hard deletes leave nothing in the change log', act: 'Tombstones with a retention window; `410` forces a full resync' },
                { see: 'Webhooks to every customer arrive minutes late', likely: 'One slow endpoint holds the shared worker pool', act: 'Per-endpoint queue and concurrency cap; a hard timeout per attempt' },
                { see: 'Customers report actions done twice from webhooks', likely: 'At-least-once delivery and a receiver that does not dedupe', act: 'Document `event_id` dedupe loudly; consider thin events' },
                { see: 'Webhook success drops across many unrelated endpoints', likely: 'Our side: DNS, egress, a deploy, a certificate', act: 'Page on platform-wide success; check outbox lag and recent deploys' },
                { see: 'Invoices for $0.00 after a producer deploy', likely: 'A field renamed; consumers decode the missing key as zero', act: 'Registry compatibility check in CI; add the new field beside the old' },
                { see: 'A dashboard number jumps with no schema change', likely: 'A field changed meaning (tax now included)', act: 'A data contract with semantics and an owner; a new version for a new meaning' },
              ],
            },
          ],
          see: [{ story: 'message-queues', step: 8 }, { story: 'pubsub-events', step: 8 }, { story: 'realtime-updates', step: 7 }, { story: 'webhooks', step: 2 }],
          lessons: ['b5-scale-queues-backpressure', 'b4-msg-delivery-semantics'],
        },
      ],
    },
  ],
}
