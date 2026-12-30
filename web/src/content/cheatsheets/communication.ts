import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'communication',
  title: 'Communication',
  blurb: 'How services talk: ask and wait, hand off work, announce what happened, or keep a line open. Pick by who must wait for whom, and what happens when the other side is down.',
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
          see: [{ story: 'rest-rpc-graphql', step: 8 }, { story: 'rest-rpc-graphql', step: 0 }],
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
          see: [{ story: 'pubsub-events', step: 7 }, { story: 'pubsub-events', step: 8 }],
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
              ],
            },
          ],
          see: [{ story: 'message-queues', step: 8 }, { story: 'pubsub-events', step: 7 }, { story: 'realtime-updates', step: 7 }],
          lessons: ['b5-scale-queues-backpressure', 'b4-msg-delivery-semantics'],
        },
      ],
    },
  ],
}
