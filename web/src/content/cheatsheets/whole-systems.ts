import type { Cheatsheet } from '../../types/cheatsheet.ts'

export const cheatsheet: Cheatsheet = {
  part: 'whole-systems',
  title: 'Whole systems',
  blurb:
    'A repeatable way to run a design session or review, the questions that expose non-functional requirements, and the three worked designs boiled down to their numbers, decisions and traps.',
  sections: [
    // ---------------------------------------------------------------- method
    {
      title: 'Design method',
      cards: [
        {
          title: 'A design session, step by step',
          blocks: [
            {
              kind: 'table',
              head: ['Step', 'Time (of ~50 min)', 'Do', 'Ask or say'],
              rows: [
                ['1. Requirements', '5–8 min', 'List 3–5 core features; mark the rest out of scope. Pin down the non-functional targets.', '"Who uses it, and for what? What may be late? What may never be wrong?"'],
                ['2. Estimates', '3–5 min', 'Daily users → requests/s (average and peak), read:write ratio, storage per year, bandwidth.', '"Is this a scale problem or a correctness problem?"'],
                ['3. API and data', '5–8 min', 'Write the 3–5 calls with inputs, outputs and errors. Sketch the main tables or keys and the access pattern.', '"What is the hot query, and what is its key?"'],
                ['4. High-level design', '~10 min', 'Draw the simplest boxes that meet the features. Walk one write and one read through them.', '"This works at small size; here is what breaks first."'],
                ['5. Deep dives', '~15 min', 'Pick the 1–2 riskiest parts the numbers point to. Go to tables, algorithms, Go types.', '"I will spend time here because the numbers say so."'],
                ['6. Failures and trade-offs', '~5 min', 'Kill each box; slow each arrow; retry each call. Say what you gave up for each choice.', '"If this dies, users see X for Y seconds."'],
                ['7. Wrap-up', '2–3 min', 'Recap the design in one breath, name the open risks and what you would build next.', '"With more time I would look at..."'],
              ],
            },
            { kind: 'tip', text: 'Say the plan out loud at the start, and the time left as you go. Moving on with a note ("I will come back to IDs") beats getting stuck.' },
          ],
          see: [{ story: 'hld-lld', step: 11 }, { story: 'hld-lld', step: 1 }],
          lessons: ['b8-sd-method', 'b8-method-communicating'],
        },
        {
          title: 'Non-functional requirements checklist',
          blocks: [
            {
              kind: 'table',
              head: ['Quality', 'Question that settles it', 'Example target (illustrative)'],
              rows: [
                ['Latency', 'Which call must feel instant? At which percentile?', 'Redirect p99 < 50 ms server-side'],
                ['Throughput and peak', 'Average and peak requests/s? How spiky?', '8k/s peak, 3× the average'],
                ['Availability', 'What is the SLO, and what may degrade first?', '99.95% for reads, 99.9% for writes'],
                ['Durability', 'How much data may we lose (RPO)? How fast back (RTO)?', 'RPO 0 for messages, RTO 15 min'],
                ['Consistency', 'Who must see a write at once? Who can wait?', 'Read-your-writes for the author only'],
                ['Scalability', 'Growth over 1–3 years? Which dimension grows?', '10× users, 50× stored history'],
                ['Security and privacy', 'Who may see what? Personal data? Compliance rules?', 'Private links need auth, not obscurity'],
                ['Data residency and retention', 'Where must data live? How long do we keep it? Deletes?', 'EU users in EU; delete within 30 days'],
                ['Abuse', 'What would a spammer or scraper do? Per-user limits?', '100 creates/hour per account'],
                ['Cost', 'Budget per user or per request? What is the big line item?', 'Bandwidth, not compute, dominates'],
                ['Operability', 'How will we know it is broken? Who gets paged?', 'RED metrics, burn-rate alerts'],
                ['Deployability', 'Can we ship without downtime? Roll back in minutes?', 'Canary, reversible migrations'],
                ['Geography', 'Where are the users? Distance adds round trips.', 'CDN + one region per continent'],
              ],
            },
            { kind: 'warn', text: 'A design with no numbers attached to these is not finished. Ask for targets; if nobody has them, propose some and write them down.' },
          ],
          see: [{ story: 'design-url-shortener', step: 0 }, { story: 'design-chat', step: 11 }],
          lessons: ['b2-found-quality-attributes', 'b7-rel-observability-slos', 'b7-ops-disaster-recovery'],
        },
        {
          title: 'What the brief is telling you',
          blocks: [
            {
              kind: 'table',
              head: ['The brief says', 'Which means', 'Reach for'],
              rows: [
                ['"Mostly people reading"', 'Read-heavy; reads ≫ writes', 'Cache-aside, read replicas, CDN'],
                ['"Live", "instantly", "real time"', 'Server must push; many idle open connections', 'WebSockets or SSE, a connection registry'],
                ['"Never double-book / double-charge"', 'Correctness under races and retries', 'Unique constraints, transactions, idempotency keys'],
                ['"Flash sale", "launch day", "spiky"', 'Peak far above average', 'Queues, autoscaling, load shedding, pre-warming'],
                ['"Celebrity", "viral", "trending"', 'Skewed keys', 'Hybrid fan-out, hot-key replicas, local caches'],
                ['"Users worldwide"', 'Distance dominates latency; residency rules', 'Edge caching, regional stacks, async replication'],
                ['"Photos", "video", "files"', 'Large blobs, bandwidth bill', 'Object storage, direct uploads, CDN, async processing'],
                ['"History", "analytics", "audit"', 'Append-only volume, offline compute', 'Event log, batch or stream jobs, cold storage'],
                ['"Search", "typeahead"', 'Text lookup a B-tree cannot do', 'Separate search index fed from the database'],
                ['"Can be a minute late"', 'Permission to go async', 'Queues, TTL caches, eventual consistency'],
                ['"In order"', 'Order per key, rarely global', 'Per-key sequence numbers, partitions by key'],
              ],
            },
          ],
          see: [{ story: 'design-news-feed', step: 1 }, { story: 'design-chat', step: 1 }],
          lessons: ['b8-sd-method', 'b3-nosql-choosing'],
        },
        {
          title: 'Habits worth keeping',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Numbers before boxes.** The estimate tells you which part deserves your time.',
                '**Simplest design first.** One service and one database, then fix what the numbers break.',
                '**Name the trade-off.** For every choice: the alternative, what you gain, what you pay.',
                '**Walk a request.** Trace one write and one read through every box, out loud.',
                '**Truth versus derived.** Say which data is the source of truth and which you can rebuild.',
                '**Break it on purpose.** Each box dies, each arrow is slow, each call is retried.',
              ],
            },
            {
              kind: 'warn',
              text: 'Avoid: drawing twenty boxes for a system one Go binary could run; naming products instead of reasons ("Kafka" without "why a log"); skipping the API; ignoring abuse and deploys; claiming "exactly once" or "zero downtime" without saying how.',
            },
          ],
          see: [{ story: 'hld-lld', step: 3 }, { story: 'design-url-shortener', step: 2 }],
          lessons: ['b8-method-communicating', 'b2-doc-adrs'],
        },
        {
          title: "Reviewing someone else's design",
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Restate it.** Summarise the goal and numbers back. Mismatched assumptions are the most common bug.',
                '**Single points of failure.** Which box has no spare? Which spares share a zone, a config or a deploy?',
                '**Slow, not dead.** What happens when each dependency takes 10× longer? Timeouts, budgets, back-pressure?',
                '**Hot spots.** Which key, shard or account gets the skew? What happens on a viral day?',
                '**Retries.** Which calls can be repeated? Where are the idempotency keys and dedupe rules?',
                '**Data.** Source of truth, consistency per feature, backups, restore time, migrations.',
                '**Getting there.** Rollout plan, feature flags, how to roll back, how to migrate existing data.',
                '**Running it.** Metrics, alerts, runbooks, cost per request, who owns it at 3 a.m.',
              ],
            },
            { kind: 'tip', text: 'Ask questions, not verdicts: "What happens to a booking if the notifier is down?" finds more than "the notifier is a risk".' },
          ],
          see: [{ story: 'hld-lld', step: 10 }, { story: 'design-chat', step: 12 }],
          lessons: ['b8-critique-design-review', 'b8-critique-case-studies', 'b7-sec-threat-modeling'],
        },
      ],
    },

    // ---------------------------------------------------------------- hld-lld
    {
      title: 'HLD & LLD',
      story: 'hld-lld',
      cards: [
        {
          title: 'Two zoom levels',
          blocks: [
            {
              kind: 'table',
              head: ['', 'High-level design', 'Low-level design'],
              rows: [
                ['Answers', 'Which boxes, which arrows, sync or async', 'Types, interfaces, states, schema, errors'],
                ['Shows', 'Services, stores, queues, data flow', 'Packages, structs, tables, constraints'],
                ['Changes need', 'Other teams (it moves contracts)', 'Your team (inside one box)'],
                ['Goes wrong when', 'Nobody asks "what if this is slow?"', 'Nobody lists the states and edge cases'],
              ],
            },
            { kind: 'tip', text: 'Let the numbers pick the level. Desk booking at 60 writes/s is not a scale problem; the risk is two people booking one desk, so time goes to the LLD.' },
          ],
          see: [{ story: 'hld-lld', step: 1 }, { story: 'hld-lld', step: 2 }, { story: 'hld-lld', step: 5 }],
          lessons: ['b8-sd-method', 'b2-doc-c4-diagrams'],
        },
        {
          title: 'Where the levels meet: contracts',
          blocks: [
            {
              kind: 'list',
              items: [
                'An HLD arrow becomes a contract: `POST /bookings {desk_id, day}` → `201` or `409`.',
                'An event is a contract too: name, fields, who publishes, who may consume.',
                '**Safe:** add an optional field. **Breaking:** rename, remove, change meaning or type.',
                'Breaking changes need a new version and a period where both work.',
              ],
            },
            {
              kind: 'table',
              head: ['Arrow', 'Choice', 'Gave up'],
              rows: [
                ['Booking store', 'Postgres, not a KV store', 'Easy horizontal scale we do not need'],
                ['Confirmation email', 'Queue + notifier, after the reply', '"Email sent before the reply" guarantee'],
              ],
            },
          ],
          see: [{ story: 'hld-lld', step: 3 }, { story: 'hld-lld', step: 4 }],
          lessons: ['b2-api-versioning-evolution', 'l2-interface-design'],
        },
        {
          title: 'What the LLD pins down',
          blocks: [
            {
              kind: 'list',
              items: [
                '**States and moves:** booked → checked in, released or cancelled. Reject every other move.',
                '**Constraints:** a unique index on `(desk_id, day)` for active bookings; the second insert fails however requests interleave.',
                '**Error mapping:** store returns `ErrDeskTaken`, handler returns `409 Conflict`.',
                '**Small interfaces** at the consumer, so handlers test with a fake store.',
              ],
            },
            {
              kind: 'code',
              code: `var moves = map[State][]State{
	Booked: {CheckedIn, Released, Cancelled},
}

var ErrBadMove = errors.New("move not allowed")

func (b *Booking) MoveTo(next State) error {
	if !slices.Contains(moves[b.State], next) {
		return fmt.Errorf("booking %d: %v to %v: %w", b.ID, b.State, next, ErrBadMove)
	}
	b.State = next
	return nil
}`,
              caption: 'A table of allowed moves: a scan at 10:05 on a released desk is rejected by construction.',
            },
          ],
          see: [{ story: 'hld-lld', step: 6 }, { story: 'hld-lld', step: 8 }, { story: 'hld-lld', step: 9 }],
          lessons: ['l5-repository', 'l3-di-constructor', 'b3-schema-modeling'],
        },
        {
          title: 'Decisions that cross levels',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'Two people booked the same desk', likely: 'Check-then-insert race in code', act: 'Enforce it in the schema with a unique constraint' },
                { see: 'A retry says "desk taken" by your own booking', likely: 'HLD allows retries, LLD has no idempotency', act: 'Store `Idempotency-Key` with the result in the same transaction' },
              ],
            },
            { kind: 'warn', text: 'Starting at the wrong level wastes the session: package names before anyone knows if email is synchronous, or a twenty-box diagram for a single binary.' },
          ],
          see: [{ story: 'hld-lld', step: 7 }, { story: 'hld-lld', step: 10 }, { story: 'hld-lld', step: 11 }],
          lessons: ['b2-api-pagination-idempotency', 'b3-db-transactions-isolation'],
        },
      ],
    },

    // ---------------------------------------------------------------- url shortener
    {
      title: 'Design a URL Shortener',
      story: 'design-url-shortener',
      cards: [
        {
          title: 'The numbers',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '1.5 M/day', label: 'new links ≈ 17/s average, ~50/s peak' },
                { value: '150 : 1', label: 'reads per write: say "cache the read path"' },
                { value: '~8k/s', label: 'redirects at peak' },
                { value: '~2.7 B', label: 'links kept for five years' },
                { value: '~1.4 TB', label: 'at ~500 B a row, before indexes and copies' },
                { value: '62⁷ ≈ 3.5 T', label: 'codes from 7 base62 characters' },
              ],
            },
          ],
          see: [{ story: 'design-url-shortener', step: 1 }],
          lessons: ['b8-design-url-shortener', 'b1-est-back-of-envelope'],
        },
        {
          title: 'Where codes come from',
          blocks: [
            {
              kind: 'table',
              head: ['Option', 'Good', 'Bad'],
              rows: [
                ['Hash the URL, take 7 chars', 'Same URL, same code', 'Collisions need check-and-retry'],
                ['Counter + base62', 'Unique by construction, no checks', 'One counter is a bottleneck and SPOF'],
                ['Leased id ranges per instance', 'Coordinator touched once per million', 'Gaps after crashes (harmless)'],
                ['Random code + insert-if-absent', 'No coordination', 'Retries grow as the space fills'],
              ],
            },
            {
              kind: 'code',
              code: `const alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"

func encode(n uint64) string {
	if n == 0 {
		return "0"
	}
	var b []byte
	for n > 0 {
		b = append(b, alphabet[n%62])
		n /= 62
	}
	slices.Reverse(b)
	return string(b)
}`,
              caption: 'Base62: id 1,000,000 becomes `4c92`. Scramble the id first so neighbours do not look alike.',
            },
          ],
          see: [{ story: 'design-url-shortener', step: 3 }, { story: 'design-url-shortener', step: 4 }, { story: 'design-url-shortener', step: 5 }],
          lessons: ['b8-design-url-shortener', 'b4-repl-consistent-hashing'],
        },
        {
          title: 'The finished design',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Create:** rate limit per account and IP → take an id from the leased range → scramble → base62 → insert into the shard for that code.',
                '**Redirect:** cache-aside lookup (also caching "no such code") → `302` with `Cache-Control: private, max-age=0`.',
                '**Store:** shard by hash of the code, not by date; recent links are the hot ones.',
                '**Count:** push a click event into a buffered channel, batch to a stream, aggregate per minute.',
                '**Abuse:** check new links against bad-domain lists off the request path; block = mark in shard + delete from cache → `410 Gone`.',
              ],
            },
          ],
          see: [{ story: 'design-url-shortener', step: 7 }, { story: 'design-url-shortener', step: 9 }, { story: 'design-url-shortener', step: 13 }],
          lessons: ['b8-design-url-shortener', 'b5-cache-invalidation-stampede', 'l5-rate-limiting'],
        },
        {
          title: 'Details that bite',
          blocks: [
            {
              kind: 'table',
              head: ['Choice', 'Pick', 'Because'],
              rows: [
                ['301 or 302', '302 (or 307)', '301 may be cached by browsers: clicks go uncounted and links cannot be blocked'],
                ['Sequential codes', 'Scramble reversibly', 'Otherwise anyone can walk every link'],
                ['Counting clicks', 'Async, may drop', 'The redirect is the product; the count is a by-product'],
              ],
            },
            {
              kind: 'code',
              code: `select {
case clicks <- Click{Code: code, At: time.Now()}:
default:
	droppedClicks.Add(1) // buffer full: lose a count, never delay a redirect
}
http.Redirect(w, r, target, http.StatusFound)`,
            },
            { kind: 'warn', text: 'A hard-to-guess URL is not access control. Private targets need a login check.' },
          ],
          see: [{ story: 'design-url-shortener', step: 6 }, { story: 'design-url-shortener', step: 8 }, { story: 'design-url-shortener', step: 10 }],
          lessons: ['l4-buffered-channels', 'b5-cache-cdn-http'],
        },
      ],
    },

    // ---------------------------------------------------------------- news feed
    {
      title: 'Design a News Feed',
      story: 'design-news-feed',
      cards: [
        {
          title: 'The numbers',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~10k/s', label: 'feed loads (150 M users × 6 a day)' },
                { value: '~460/s', label: 'new posts (40 M a day)' },
                { value: '> 20 : 1', label: 'reads to writes' },
                { value: '~300', label: 'follows per account: sources per read, feeds per post' },
                { value: '~138k/s', label: 'list writes if every post is pushed to 300 followers' },
                { value: '~600 GB', label: 'of feed ids: 150 M lists × 500 ids × 8 B' },
              ],
            },
          ],
          see: [{ story: 'design-news-feed', step: 1 }, { story: 'design-news-feed', step: 4 }, { story: 'design-news-feed', step: 5 }],
          lessons: ['b8-design-news-feed', 'b1-est-back-of-envelope'],
        },
        {
          title: 'Pull, push or both',
          blocks: [
            {
              kind: 'table',
              head: ['', 'Pull (on read)', 'Push (on write)', 'Hybrid'],
              rows: [
                ['Work happens', 'Every feed load merges ~300 sources', 'Every post prepends to each follower list', 'Push for most, pull for huge accounts'],
                ['Cheap', 'Writes, celebrity posts', 'Reads: one list fetch', 'Both, mostly'],
                ['Expensive', 'Reads at 10k/s', 'A post to 30 M followers', 'A merge step on read'],
                ['Still needed for', 'Building and repairing lists', 'The common case', 'Production'],
              ],
            },
            { kind: 'tip', text: 'Split on the skewed dimension. Follower count is skewed, so the threshold (say 500k followers) decides push or pull per author.' },
          ],
          see: [{ story: 'design-news-feed', step: 2 }, { story: 'design-news-feed', step: 6 }, { story: 'design-news-feed', step: 7 }],
          lessons: ['b8-design-news-feed', 'l4-fan-out-fan-in'],
        },
        {
          title: 'The finished design',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Post:** save to the post store → enqueue → fan-out workers prepend the id to active followers\' lists (cap ~500 ids).',
                '**Skip the inactive:** no delivery to users idle for 30 days; build their list on return.',
                '**Read:** fetch 20 ids from your list + recent posts of the big accounts you follow → merge by id.',
                '**Hydrate:** one batched multi-get for posts and authors, not 20 calls.',
                '**Scroll:** an opaque cursor ("older than id N"), never page numbers.',
              ],
            },
            {
              kind: 'code',
              code: `type cursor struct {
	Before int64 \`json:"b"\`
}

func encodeCursor(before int64) string {
	b, _ := json.Marshal(cursor{Before: before})
	return base64.RawURLEncoding.EncodeToString(b)
}

// Next page: ... WHERE id < $before ORDER BY id DESC LIMIT 20`,
              caption: 'Time-ordered ids make "older than" a plain `id <`. Opaque tokens stop clients relying on the inside.',
            },
          ],
          see: [{ story: 'design-news-feed', step: 5 }, { story: 'design-news-feed', step: 8 }, { story: 'design-news-feed', step: 9 }],
          lessons: ['b2-api-pagination-idempotency', 'b3-access-redis-structures'],
        },
        {
          title: 'Truth and derived data',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Truth:** posts and follows in their databases. **Derived:** feed lists in the cache.',
                'Cache wiped? Rebuild only when a user opens the app, cap concurrent rebuilds, collapse duplicates per user.',
                'Delete or unfollow: mark at the source, skip during hydration, let old ids age out. Never fan out deletes.',
                'Fan-out is redelivered when a worker dies: keep each feed as a set ordered by post id so a repeat add changes nothing, ack after the last follower page, and alert on the age of the oldest queued post.',
              ],
            },
            { kind: 'warn', text: 'Rebuilding 150 M feeds at once flattens the databases. A cold cache needs a throttle, not a stampede.' },
          ],
          see: [{ story: 'design-news-feed', step: 10 }, { story: 'design-news-feed', step: 11 }, { story: 'design-news-feed', step: 12 }],
          lessons: ['b5-cache-invalidation-stampede', 'b8-design-news-feed'],
        },
      ],
    },

    // ---------------------------------------------------------------- chat
    {
      title: 'Design a Chat System',
      story: 'design-chat',
      cards: [
        {
          title: 'The numbers',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '2 B/day', label: 'messages (50 M users × 40)' },
                { value: '~70k/s', label: 'messages at peak (~23k/s average)' },
                { value: '~400 GB/day', label: 'new history at ~200 B a message' },
                { value: '15 M', label: 'open connections at peak, mostly idle' },
                { value: '~100k', label: 'connections planned per gateway (headroom, blast radius)' },
                { value: '~150', label: 'gateway servers' },
              ],
            },
            { kind: 'tip', text: 'For real-time systems, open connections are their own capacity number, separate from requests per second.' },
          ],
          see: [{ story: 'design-chat', step: 1 }],
          lessons: ['b8-design-chat', 'l5-websockets'],
        },
        {
          title: 'The finished design',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Connect:** phone holds a WebSocket to a gateway; gateway writes `user → gateway` to a registry with a 60 s expiry refreshed by heartbeats.',
                '**Send:** gateway passes the message to stateless chat-svc.',
                '**Store first:** chat-svc stores it with the next per-chat sequence number, in one atomic write. Then one tick.',
                '**Route:** look up the recipient in the registry, publish to that gateway\'s topic; the gateway writes to the socket.',
                '**Offline:** nothing to route; the phone syncs "everything after #N" when it reconnects. Push notification optional.',
                '**Receipts:** delivered and read are per-person cursors ("up to #127"), sent back like messages.',
              ],
            },
          ],
          see: [{ story: 'design-chat', step: 4 }, { story: 'design-chat', step: 5 }, { story: 'design-chat', step: 6 }],
          lessons: ['b8-design-chat', 'l5-websocket-hub', 'b4-msg-ordering-partitions'],
        },
        {
          title: 'Sent twice, shown once',
          blocks: [
            {
              kind: 'code',
              code: `// In one transaction; UNIQUE (chat_id, client_id) backs this up.
var seq int64
err := tx.QueryRowContext(ctx,
	"SELECT seq FROM messages WHERE chat_id = $1 AND client_id = $2",
	m.ChatID, m.ClientID).Scan(&seq)
if err == nil {
	return seq, nil // a retry: hand back the first answer
}
if !errors.Is(err, sql.ErrNoRows) {
	return 0, err
}
return s.insertNext(ctx, tx, m) // bump the chat's counter, then insert`,
              caption: 'The phone makes `client_id`; the server keeps one row per `(chat_id, client_id)`. The receiver also ignores a seq it already showed.',
            },
            { kind: 'tip', text: 'At-least-once delivery plus idempotent receivers gives "exactly once" on screen.' },
          ],
          see: [{ story: 'design-chat', step: 7 }, { story: 'design-chat', step: 8 }],
          lessons: ['b4-msg-inbox-dedup', 'b4-dist-sagas-idempotency'],
        },
        {
          title: 'Key decisions',
          blocks: [
            {
              kind: 'table',
              head: ['Decision', 'Pick', 'Why'],
              rows: [
                ['Order', 'Per-chat sequence number', 'Phone clocks lie; global order is not needed'],
                ['History store', 'Partition by chat id, sort by seq', 'One access pattern: latest messages of chat X'],
                ['Gateways', 'Only move bytes', 'Logic redeploys without dropping 15 M sockets'],
                ['Groups', 'Store once, publish once per gateway', 'Not once per member'],
                ['Presence, typing', 'Best effort, not stored', 'Dropping one is fine; the next replaces it'],
              ],
            },
          ],
          see: [{ story: 'design-chat', step: 9 }, { story: 'design-chat', step: 10 }, { story: 'design-chat', step: 11 }],
          lessons: ['b8-design-chat', 'b4-dist-cap-consistency'],
        },
        {
          title: 'When a gateway dies',
          blocks: [
            {
              kind: 'list',
              items: [
                '100k phones drop at once; each reconnects after a **random** delay, so they spread over seconds.',
                'The new gateway overwrites the registry entry; a dead gateway\'s entries simply expire.',
                'Phones sync from their last seq; stored messages are not lost.',
                'Planned deploys drain gateways slowly instead of cutting everyone at once.',
              ],
            },
            { kind: 'warn', text: 'Stateful servers fail loudly. Without jitter, a crash becomes a reconnect storm that takes down the next gateway too.' },
          ],
          see: [{ story: 'design-chat', step: 12 }, { story: 'design-chat', step: 13 }],
          lessons: ['b8-design-chat', 'b7-rel-resilience-patterns'],
        },
      ],
    },

    // ---------------------------------------------------------------- ticket booking
    {
      title: 'Design a Ticket Booking System',
      story: 'design-ticket-booking',
      cards: [
        {
          title: 'The numbers',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '50,000', label: 'seats per show, all on sale at one moment' },
                { value: '~1 M', label: 'fans online at opening: demand ~60× supply (illustrative)' },
                { value: '~200k/s', label: 'seat-map reads if everyone refreshes every 5 s' },
                { value: '≤ ~17k', label: 'orders ever, at 3 seats each: writes are tiny' },
                { value: '~300/s', label: 'payments the provider accepts (agree it in advance)' },
                { value: '~280/s', label: 'admission rate: 50k checkout slots ÷ ~3 min per checkout' },
              ],
            },
            { kind: 'tip', text: 'The limit is not CPU. It is the payment rate and how many people can be in checkout at once. Most visitors leave without a ticket, so make "wait" and "sold out" cheap.' },
          ],
          see: [{ story: 'design-ticket-booking', step: 0 }, { story: 'design-ticket-booking', step: 1 }],
          lessons: ['b8-sd-method', 'b1-est-back-of-envelope'],
        },
        {
          title: 'One seat, one buyer: claim in the write',
          blocks: [
            {
              kind: 'code',
              code: `res, err := tx.ExecContext(ctx, \`
\tUPDATE seats SET status = 'held', hold_id = $1,
\t       held_until = now() + interval '10 minutes'
\tWHERE event_id = $2 AND seat_id = $3
\t  AND (status = 'free' OR (status = 'held' AND held_until < now()))\`,
\tholdID, eventID, seatID)
if err != nil {
\treturn err
}
if n, _ := res.RowsAffected(); n == 0 {
\treturn ErrSeatTaken // lost the race: roll back the whole hold
}`,
              caption: 'The condition lives in the `UPDATE`, so the row lock decides who wins. Claim several seats in one transaction, in sorted order, so two buyers cannot deadlock.',
            },
            {
              kind: 'table',
              head: ['Approach', 'Safe?', 'Why'],
              rows: [
                ['Read, decide in Go, write', 'No', 'Two requests read `free` between the read and the write'],
                ['`sync.Mutex` in the service', 'No', 'Several instances; a lock in one process means nothing to the others'],
                ['Conditional `UPDATE` + rows affected', 'Yes', 'The database re-checks the condition after the competing write commits'],
                ['`SELECT ... FOR UPDATE` (`SKIP LOCKED` for "best available")', 'Yes', 'Lock first, then decide'],
                ['Redis `SET ... NX EX` gate', 'Yes, as a fast filter', 'The database confirm must still check the hold'],
              ],
            },
          ],
          see: [{ story: 'design-ticket-booking', step: 3 }, { story: 'design-ticket-booking', step: 4 }],
          lessons: ['b3-db-mvcc-locking', 'b3-db-transactions-isolation', 'l5-transactions'],
        },
        {
          title: 'The finished design',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Wait:** everyone joins a waiting room; early arrivals are shuffled at opening so refreshing early buys nothing.',
                '**Admit:** a paced loop lets fans in at checkout speed with a **signed, single-use admission token**; no token → `429`.',
                '**Browse:** the seat map is a snapshot rebuilt every ~2 s and served from the edge. Stale is fine because the claim is authoritative.',
                '**Hold:** a conditional write with `held_until` from the database clock. Freed lazily by the claim and actively by a sweeper; released at once on cancel or decline.',
                '**Pay:** confirm and charge with idempotency keys; flip `held` → `sold` only `WHERE hold_id = $1 AND status = \'held\'`.',
                '**Late charge:** hold expired and seat gone → refund automatically; `pending` orders are settled by a reconciliation job.',
              ],
            },
            { kind: 'warn', text: 'If the waiting room breaks, **fail closed**: admit nobody. Opening the floodgates recreates the herd inside your database.' },
          ],
          see: [{ story: 'design-ticket-booking', step: 7 }, { story: 'design-ticket-booking', step: 8 }, { story: 'design-ticket-booking', step: 13 }],
          lessons: ['b5-traffic-load-shedding', 'b2-api-pagination-idempotency', 'b8-design-payments'],
        },
        {
          title: 'Details that bite',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Timeout ≠ failed.** A charge that timed out is "unknown": retry with the same key or ask the provider before releasing the seat.',
                'Order the time limits: the provider call times out (~30 s) well inside the hold, and starting payment extends the hold once.',
                'Enforce the per-account seat limit **in the same transaction as the claim**, not in a check before it.',
                'Bots: verified accounts, one-use tokens bound to a session, edge limits per account, IP range and device, challenges rather than hard blocks (mobile users share IPs).',
                'Rehearse with a cliff, not a ramp: a million simulated arrivals in one second against production-sized data.',
                'Dashboard the invariant first: seats tied to more than one paid order must always be **0**; any other value pages.',
              ],
            },
          ],
          see: [{ story: 'design-ticket-booking', step: 10 }, { story: 'design-ticket-booking', step: 11 }, { story: 'design-ticket-booking', step: 12 }],
          lessons: ['b8-design-payments', 'b7-sec-owasp-api', 'b5-perf-load-testing'],
        },
      ],
    },

    // ---------------------------------------------------------------- ad clicks
    {
      title: 'Design Ad Click Aggregation',
      story: 'design-ad-click-aggregation',
      cards: [
        {
          title: 'The numbers',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~20 M/s', label: 'clicks at global peak (~6 M/s average, illustrative)' },
                { value: '~500 B/day', label: 'clicks; ~100 TB of raw events a day at ~200 B each' },
                { value: '~3 M', label: 'ads clicked in a given minute: one `(ad, minute)` row each' },
                { value: '100×+', label: 'fewer count rows than raw clicks: aggregate early, keep the raw' },
                { value: '~1,000', label: 'partitions at ~20k events/s per consumer' },
                { value: '~90 s', label: 'dashboard delay: 1-minute window + 30 s watermark bound' },
              ],
            },
            { kind: 'tip', text: 'Two readers, two paths: dashboards want **fresh**, invoices want **right**. Under-count rather than over-count when something breaks; it is the safe direction for money.' },
          ],
          see: [{ story: 'design-ad-click-aggregation', step: 0 }, { story: 'design-ad-click-aggregation', step: 1 }, { story: 'design-ad-click-aggregation', step: 3 }],
          lessons: ['b1-est-back-of-envelope', 'b5-async-kafka-rabbitmq'],
        },
        {
          title: 'Windows, watermarks, dedupe',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Tumbling 1-minute windows** by **event time** (stamped by click-svc, not the phone). A backlog or a replay then lands in the right minute.',
                '**Watermark** = largest event time seen − bound, per partition; the job uses the minimum. Past 9:01, emit 9:00.',
                '**Allowed lateness** (~5 min): late clicks re-emit a corrected row. Later still → a counted late output, never a silent drop.',
                '**Dedupe by click id** locally: the log is keyed by ad id, so every copy of a click reaches the same aggregator.',
              ],
            },
            {
              kind: 'code',
              code: `func (a *Agg) Add(c Click) {
\tminute := c.At.Truncate(time.Minute).Unix()
\t// One set per minute: expiring old ids drops a whole map.
\tseen := a.seen[minute]
\tif seen == nil {
\t\tseen = map[string]struct{}{}
\t\ta.seen[minute] = seen
\t}
\tif _, dup := seen[c.ID]; dup {
\t\treturn
\t}
\tseen[c.ID] = struct{}{}
\ta.counts[windowKey{AdID: c.AdID, Minute: minute}]++
}`,
              caption: 'A copy of a click has the same event time, so it always meets its twin in the same bucket. Keep buckets for allowed lateness plus a margin.',
            },
          ],
          see: [{ story: 'design-ad-click-aggregation', step: 4 }, { story: 'design-ad-click-aggregation', step: 5 }, { story: 'design-ad-click-aggregation', step: 7 }],
          lessons: ['b5-async-stream-processing', 'b4-fund-time-clocks', 'b4-msg-inbox-dedup'],
        },
        {
          title: 'Exactly once, honestly',
          blocks: [
            {
              kind: 'steps',
              items: [
                'Accept **at-least-once delivery**: batcher retries, lost acks and consumer restarts all make copies.',
                '**Checkpoint state with position**: counts, seen-id sets and offsets saved together, so a replay meets the ids that already counted.',
                '**Upsert full counts** (`(ad, minute) → 1,284`), never `count = count + 12`.',
                '**Nightly recount** from the raw archive, deduped over the whole day, is the billing truth; both paths share one Go package for parsing, dedupe and rules.',
                '**Reconcile** stream vs batch per `(ad, hour)`; alert above a small drift (~0.1%, illustrative).',
              ],
            },
            { kind: 'warn', text: 'A Bloom filter saves memory but its false positives drop real clicks. Fine for a dashboard estimate, wrong for an invoice unless you state how much you are willing to under-charge.' },
          ],
          see: [{ story: 'design-ad-click-aggregation', step: 6 }, { story: 'design-ad-click-aggregation', step: 8 }, { story: 'design-ad-click-aggregation', step: 11 }, { story: 'design-ad-click-aggregation', step: 12 }],
          lessons: ['b4-msg-delivery-semantics', 'b5-async-stream-processing'],
        },
        {
          title: 'Hot ads, bots and top-K',
          blocks: [
            {
              kind: 'table',
              head: ['Problem', 'Fix', 'Why it is safe'],
              rows: [
                ['One viral ad floods one partition; the min watermark freezes every dashboard', 'Salt hot keys: `ad_id#(hash(click_id) % 64)`, then sum the partials', 'Counts add; the salt comes from the click id, so copies still collide'],
                ['Scripted clicks', 'Mark `valid=false` with an invalid-click filter; bill only valid', 'Raw archive keeps everything, so better rules can re-score later'],
                ['Top 100 ads this minute', 'Per-partition heap of 100, merge 1,000 short lists', 'Exact, because each ad\'s full count lives on one partition'],
                ['Trending over a day, many keys', 'Count-min sketch + heap', 'Approximate (only over-estimates): never near an invoice'],
              ],
            },
          ],
          see: [{ story: 'design-ad-click-aggregation', step: 9 }, { story: 'design-ad-click-aggregation', step: 10 }, { story: 'design-ad-click-aggregation', step: 13 }],
          lessons: ['b4-msg-ordering-partitions', 'b3-rel-joins-aggregation', 'l2-maps-idioms'],
        },
      ],
    },

    // ---------------------------------------------------------------- web crawler
    {
      title: 'Design a Web Crawler',
      story: 'design-web-crawler',
      cards: [
        {
          title: 'The numbers',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~400/s', label: 'pages to fetch 1 B a month; plan ~1,000/s for peaks and retries' },
                { value: '~100 TB/month', label: 'raw HTML at ~100 KB a page (illustrative); object storage, not a database' },
                { value: '~20,000/s', label: 'URLs discovered (~50 links a page), almost all seen before' },
                { value: '~10 bits/URL', label: 'Bloom filter at ~1% false positives: ~12.5 GB for 10 B URLs' },
                { value: '≤ 24 h', label: 'how long RFC 9309 lets you reuse a cached robots.txt (unless unreachable)' },
                { value: '1 h – 60 days', label: 'bounds for an adaptive recrawl interval (illustrative)' },
              ],
            },
            { kind: 'tip', text: 'Fetching is the easy number. The design is deciding, 20,000 times a second, whether a URL is new and whether its host may be visited right now.' },
          ],
          see: [{ story: 'design-web-crawler', step: 1 }, { story: 'design-web-crawler', step: 7 }],
          lessons: ['b1-est-back-of-envelope', 'b8-sd-method'],
        },
        {
          title: 'The frontier: priority in front, politeness behind',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Front queues** order URLs by importance (link popularity, change rate).',
                '**Back queues**: one per host, so a host\'s URLs wait in a single line.',
                'A **min-heap of "next allowed time" per host** picks the next back queue; a fetcher takes one URL and books that host\'s next slot.',
                'The gap grows with the host\'s own response time; `429` / `503` push it out further and honour `Retry-After`.',
                'Check `robots.txt` before a URL enters a host queue; send an honest `User-Agent` with an opt-out page.',
                'Across machines, **partition by host**: one node owns each host\'s queue, robots rules, DNS answer and politeness clock.',
              ],
            },
            { kind: 'warn', text: 'Plain FIFO order hammers small sites: links are local, so the next thousands of URLs often share one host. Total crawl rate and per-host rate are separate limits.' },
          ],
          see: [{ story: 'design-web-crawler', step: 3 }, { story: 'design-web-crawler', step: 4 }, { story: 'design-web-crawler', step: 5 }, { story: 'design-web-crawler', step: 11 }],
          lessons: ['b5-scale-rate-limiting', 'l4-worker-pool', 'b5-part-partition-keys'],
        },
        {
          title: 'Fetching strangers\' URLs safely',
          blocks: [
            {
              kind: 'code',
              code: `d := &net.Dialer{
\tTimeout: 5 * time.Second,
\tControl: func(network, address string, _ syscall.RawConn) error {
\t\thost, _, err := net.SplitHostPort(address)
\t\tif err != nil {
\t\t\treturn err
\t\t}
\t\tip, err := netip.ParseAddr(host)
\t\tif err != nil || ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() {
\t\t\treturn fmt.Errorf("refusing to dial %s", address)
\t\t}
\t\treturn nil
\t},
}`,
              caption: '`Control` runs after DNS with the real address, so a link to `169.254.169.254` cannot read cloud metadata. Add header and whole-request deadlines, a body size cap and a redirect cap.',
            },
            { kind: 'list', items: ['Go does not cache DNS itself: run a caching resolver near the fetchers and respect TTLs.', 'Parse hostile HTML in a sandboxed process with memory and time limits.'] },
          ],
          see: [{ story: 'design-web-crawler', step: 6 }, { story: 'design-web-crawler', step: 11 }],
          lessons: ['l3-http-client-production', 'b1-net-dns'],
        },
        {
          title: 'Duplicates, traps and freshness',
          blocks: [
            {
              kind: 'table',
              head: ['Problem', 'Defence'],
              rows: [
                ['Same URL, many spellings', 'Normalise (case, default port, fragment, tracking params, query order), then a Bloom filter'],
                ['Bloom false positive', 'Skips ~1 in 100 new pages: acceptable for a crawler, not for payments'],
                ['Exact copies under other URLs', 'Hash the body (SHA-256) before storing'],
                ['Near copies', 'SimHash fingerprints; a few differing bits = near duplicate'],
                ['Endless calendars, session ids, repeating paths', 'Caps on URL length and depth, a page budget per host, alert on runaway host queues'],
                ['Stale pages', 'Per-URL next visit: halve the interval on change, double it when unchanged; `If-None-Match` → cheap `304`'],
              ],
            },
            { kind: 'tip', text: 'A trap never crashes anything. It quietly spends the budget, and the symptom is everything else going stale. Split the fetch budget on purpose between recrawl and discovery.' },
          ],
          see: [{ story: 'design-web-crawler', step: 7 }, { story: 'design-web-crawler', step: 8 }, { story: 'design-web-crawler', step: 9 }, { story: 'design-web-crawler', step: 10 }],
          lessons: ['b4-msg-inbox-dedup', 'b3-nosql-search'],
        },
      ],
    },

    // ---------------------------------------------------------------- distributed cache
    {
      title: 'Design a Distributed Cache',
      story: 'design-distributed-cache',
      cards: [
        {
          title: 'The numbers',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '2 M/s', label: 'reads at peak (200k/s writes), ~1 KB values (illustrative)' },
                { value: '~1 TB', label: 'hot working set → 16 nodes at 64 GB; plan ~20 for growth and N−1' },
                { value: '~100k/s', label: 'operations per node; ~100 MB/s each, so the NIC often fills first' },
                { value: '97.5%', label: 'hit-rate floor: 1 − 50k (DB capacity) ÷ 2 M reads' },
                { value: '20k/s', label: 'extra database reads per point of hit rate lost' },
                { value: '~1/N vs ~80%', label: 'keys that move when a node is added: consistent hashing vs `hash % N` going 4 → 5' },
              ],
            },
            { kind: 'tip', text: '"Only a cache" is true for data and false for capacity. Write down the hit rate the database can survive before anything else.' },
          ],
          see: [{ story: 'design-distributed-cache', step: 1 }, { story: 'design-distributed-cache', step: 3 }],
          lessons: ['b1-est-back-of-envelope', 'b8-design-key-value-store'],
        },
        {
          title: 'Placing keys: the ring',
          blocks: [
            {
              kind: 'code',
              code: `func (r *Ring) Owner(key string) string {
\th := hash32(key)
\ti := sort.Search(len(r.points), func(i int) bool { return r.points[i] >= h })
\tif i == len(r.points) {
\t\ti = 0 // wrap around the circle
\t}
\treturn r.owner[r.points[i]]
}`,
              caption: 'Each node owns 100–200 virtual points, so arcs even out and a dead node\'s keys spread over everyone. Build a new ring per membership change and swap it in with `atomic.Pointer`.',
            },
            {
              kind: 'table',
              head: ['Who holds the ring', 'Good', 'Costs'],
              rows: [
                ['Smart client library', 'One hop, no extra servers', 'A library per language; every process must get ring updates; N × M connections'],
                ['Proxy tier', 'Pooled connections, one place to change routing', 'An extra hop (~0.1 ms in a zone) and servers to run'],
                ['The nodes (hash slots + redirect)', 'Clients learn the map', 'Clients must handle redirects'],
              ],
            },
          ],
          see: [{ story: 'design-distributed-cache', step: 4 }, { story: 'design-distributed-cache', step: 5 }],
          lessons: ['b4-repl-consistent-hashing', 'b5-part-rebalancing'],
        },
        {
          title: 'Inside a node, and when one dies',
          blocks: [
            {
              kind: 'list',
              items: [
                '**Evict:** LRU (map + linked list, O(1)) is the default; one big scan can flush the hot set. LFU resists scans but needs decay. Real servers approximate.',
                '**Expire:** lazily on read plus a background sweep. Shard the map across many locks.',
                'Evictions of keys with TTL left mean the node is too small for its working set.',
                '**Lost node** = ~1/N of keys miss at once. Keep DB headroom for it, or replicate to the next node on the ring (writes and deletes to both; TTL as a safety net).',
                'Declare a node dead after **several** missed heartbeats; flapping churns more keys than a real outage. A slow node is worse than a dead one: short timeouts.',
              ],
            },
          ],
          see: [{ story: 'design-distributed-cache', step: 6 }, { story: 'design-distributed-cache', step: 7 }],
          lessons: ['l5-in-memory-cache', 'b4-coord-failure-detection'],
        },
        {
          title: 'Details that bite',
          blocks: [
            {
              kind: 'table',
              head: ['Case', 'Fix'],
              rows: [
                ['One key gets 3× a node\'s capacity', 'Find it with a sampled top-K; L1 cache in each app for 1–5 s; split into N copies (`key#0..9`)'],
                ['Hot key expires, a thousand misses hit the DB', 'Single-flight per process, a lease for the first misser, TTL jitter, early refresh'],
                ['New node starts empty', 'Raise its virtual-point weight over an hour, or read through to the previous owner for a while'],
                ['Proxies on different ring versions', 'One numbered ring from etcd or ZooKeeper; everyone switches together'],
                ['Racing writers leave an old value', 'After a DB write, **delete** the key, do not set it; TTLs bound any mistake'],
              ],
            },
            { kind: 'warn', text: 'Never change the hash function or virtual-node naming in place: every key remaps at once, the `% N` disaster again by configuration.' },
          ],
          see: [{ story: 'design-distributed-cache', step: 8 }, { story: 'design-distributed-cache', step: 9 }, { story: 'design-distributed-cache', step: 10 }, { story: 'design-distributed-cache', step: 11 }],
          lessons: ['b5-cache-invalidation-stampede', 'b5-scale-caching'],
        },
      ],
    },

    // ---------------------------------------------------------------- proximity
    {
      title: 'Design a Proximity Service',
      story: 'design-proximity-service',
      cards: [
        {
          title: 'The numbers: two opposite shapes',
          blocks: [
            {
              kind: 'table',
              head: ['', 'Places', 'Drivers'],
              rows: [
                ['Size', '100 M × ~1 KB = 100 GB; search fields ~2–3 GB (fits in RAM)', '~1 M online at peak'],
                ['Reads', '~20k searches/s at peak', 'Nearby-driver lookups per ride request'],
                ['Writes', 'Under one a second', '~250k/s (a GPS fix every 4 s)'],
                ['Freshness', 'Minutes is fine', 'Seconds, or it is useless'],
                ['Store', 'Read-only index in replicas, rebuilt and patched', 'In-memory cell store with TTLs, sharded by city'],
              ],
            },
            { kind: 'tip', text: 'One brief, two freshness promises → two designs. Never let a write-heavy, short-lived dataset share storage with a read-heavy, long-lived one.' },
          ],
          see: [{ story: 'design-proximity-service', step: 0 }, { story: 'design-proximity-service', step: 1 }, { story: 'design-proximity-service', step: 8 }],
          lessons: ['b1-est-back-of-envelope', 'b8-design-ride-sharing'],
        },
        {
          title: 'Cells: geohash, quadtree, S2, H3',
          blocks: [
            {
              kind: 'list',
              items: [
                'A B-tree on `lat` or `lng` finds a band around the whole planet. Make nearby places **sort next to each other** instead.',
                '**Geohash**: alternate longitude and latitude bits, 5 bits per base32 character. Same prefix = same cell, so a B-tree prefix scan finds a cell.',
                '**Quadtree**: split any node with more than ~100 places into four. Dense cities get small cells; built in memory and rebuilt.',
                '**S2** (sphere on a cube, Hilbert curve) and **H3** (hexagons, equal-distance neighbours) are widely used cell libraries.',
              ],
            },
            {
              kind: 'code',
              code: `cells := append(neighbours(cell), cell) // the 3 × 3 block
var out []Place
for _, c := range cells {
\tfor _, p := range idx.InCell(c) {
\t\tif d := distanceKm(lat, lng, p.Lat, p.Lng); d <= radiusKm {
\t\t\tp.Dist = d
\t\t\tout = append(out, p)
\t\t}
\t}
}
slices.SortFunc(out, func(a, b Place) int { return cmp.Compare(a.Dist, b.Dist) })`,
              caption: 'Close does not mean same prefix, so always search the 8 neighbours. Cells pick candidates; the haversine distance decides. Too few hits → drop one character and retry.',
            },
          ],
          see: [{ story: 'design-proximity-service', step: 2 }, { story: 'design-proximity-service', step: 3 }, { story: 'design-proximity-service', step: 4 }, { story: 'design-proximity-service', step: 5 }],
          lessons: ['b3-db-indexes-btree', 'b8-design-ride-sharing'],
        },
        {
          title: 'The finished design',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Search:** stateless replicas each hold the read-only index in memory; add replicas as searches grow.',
                '**Cache by cell, not coordinates:** "cell → place ids" for a few minutes, then details by id from a second cache.',
                '**Edits:** the places database takes the write; change data capture patches the index, periodic rebuilds repair drift. Track index version per replica.',
                '**Drivers:** per cell, who is there and when last seen; move between sets only on a cell change; drop anyone silent for 30 s. History goes to a stream, off the hot path.',
                '**Shard by geography:** city or cell ranges; border queries fan out to 2–3 shards and merge by distance.',
              ],
            },
          ],
          see: [{ story: 'design-proximity-service', step: 6 }, { story: 'design-proximity-service', step: 7 }, { story: 'design-proximity-service', step: 9 }, { story: 'design-proximity-service', step: 10 }],
          lessons: ['b5-scale-caching', 'b5-part-partition-keys', 'l4-rwmutex'],
        },
        {
          title: 'Details that bite',
          blocks: [
            {
              kind: 'list',
              items: [
                'Snap fuzzy inputs (location, time, price) to a grid before using them as cache keys, or every key is unique.',
                'Location is sensitive: keep raw traces only as long as needed, log cells not coordinates, audit who queries traces.',
                'Scrapers search a grid of points: rate limit per client and cap results per query.',
                'Reject latitude outside ±90 and longitude outside ±180 with `400`.',
              ],
            },
            { kind: 'warn', text: 'A broken shard returns zero results and raises no errors. Alert on drops in result counts and on the age of driver positions, not only on error rates.' },
          ],
          see: [{ story: 'design-proximity-service', step: 6 }, { story: 'design-proximity-service', step: 11 }],
          lessons: ['b7-sec-owasp-api', 'b5-scale-rate-limiting'],
        },
      ],
    },

    // ---------------------------------------------------------------- collaborative editor
    {
      title: 'Design a Collaborative Editor',
      story: 'design-collaborative-editor',
      cards: [
        {
          title: 'The numbers',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~1 M', label: 'documents open at peak; most with 1–2 editors (illustrative)' },
                { value: '~500k/s', label: 'operations if each keystroke went alone (100k typists × 5/s)' },
                { value: '50–100 ms', label: 'client batching window that cuts messages several times' },
                { value: '~200 ms', label: 'target for others to see an edit; typing never waits' },
                { value: 'tens of KB', label: 'a document\'s text; the op log is what grows (TB a day before compaction)' },
                { value: '~10/s', label: 'cursor broadcasts per document, latest value only' },
              ],
            },
            { kind: 'tip', text: 'Millions of tiny ordered writes over a million small, independent documents: partition by document and keep each document\'s ordering on one machine.' },
          ],
          see: [{ story: 'design-collaborative-editor', step: 0 }, { story: 'design-collaborative-editor', step: 1 }],
          lessons: ['b1-est-back-of-envelope', 'l5-websockets'],
        },
        {
          title: 'OT or CRDT',
          blocks: [
            {
              kind: 'table',
              head: ['', 'OT with a central server', 'Sequence CRDT'],
              rows: [
                ['Idea', 'Rewrite an op past the ops it did not know about', 'Name every character; insert "after id `a:7`"'],
                ['Order', 'The server numbers ops with revisions', 'Any order converges'],
                ['Offline, peer to peer', 'Limited; long offline = long transforms', 'Natural'],
                ['Memory', 'The text', 'Text + ids + tombstones'],
                ['Hard part', 'Transform rules for every op pair', 'Metadata size and tombstone collection'],
              ],
            },
            { kind: 'warn', text: 'Whole-document saves (last write wins) and raw positions both lose edits. Use a well-tested OT or CRDT library; spend your effort on the system around it.' },
          ],
          see: [{ story: 'design-collaborative-editor', step: 2 }, { story: 'design-collaborative-editor', step: 3 }, { story: 'design-collaborative-editor', step: 4 }, { story: 'design-collaborative-editor', step: 6 }, { story: 'design-collaborative-editor', step: 7 }],
          lessons: ['b4-cons-eventual-crdts', 'b4-fund-time-clocks'],
        },
        {
          title: 'One owner per document',
          blocks: [
            {
              kind: 'code',
              code: `func (s *Session) run(ctx context.Context) {
\tfor {
\t\tselect {
\t\tcase <-ctx.Done():
\t\t\treturn
\t\tcase op := <-s.ops:
\t\t\top = s.transformPast(op) // ops accepted since op.BaseRev
\t\t\tif err := s.log.Append(ctx, s.epoch, op); err != nil {
\t\t\t\top.Reply <- err // no ack: the client resends
\t\t\t\tcontinue
\t\t\t}
\t\t\top.Reply <- nil // ack = durable and ordered
\t\t\ts.broadcast(op)
\t\t}
\t}
}`,
              caption: 'One goroutine owns the document, so ordering needs no locks. The lease carries an increasing **epoch** and the log rejects older epochs, so a slow old owner cannot write.',
            },
          ],
          see: [{ story: 'design-collaborative-editor', step: 5 }, { story: 'design-collaborative-editor', step: 12 }],
          lessons: ['l4-csp-philosophy', 'b4-coord-distributed-locks'],
        },
        {
          title: 'The finished design',
          blocks: [
            {
              kind: 'steps',
              items: [
                '**Presence and cursors** travel on a separate, lossy, latest-wins channel with a TTL; never in the op log.',
                '**Offline ops** carry a base revision and a unique id (client + sequence), so resending is safe; flag regions both sides rewrote.',
                '**Snapshots + op log:** open = latest snapshot + later ops; history = snapshot before a time + ops up to it. Replicate the log before acking.',
                '**Permissions** checked on connect **and on every op**; revocations are pushed and close the connection within seconds.',
                '**Deploys** drain sessions and clients reconnect with jitter from their last acked revision.',
                '**Divergence checks:** clients send a checksum at a revision; a mismatch is a convergence bug no error rate shows.',
              ],
            },
            { kind: 'tip', text: 'Test convergence with randomised tests: concurrent edits delivered in shuffled orders must leave every replica identical.' },
          ],
          see: [{ story: 'design-collaborative-editor', step: 8 }, { story: 'design-collaborative-editor', step: 9 }, { story: 'design-collaborative-editor', step: 10 }, { story: 'design-collaborative-editor', step: 11 }, { story: 'design-collaborative-editor', step: 13 }],
          lessons: ['l5-websocket-hub', 'l5-authz', 'b4-cons-eventual-crdts'],
        },
      ],
    },

    // ---------------------------------------------------------------- numbers
    {
      title: 'Numbers to remember',
      cards: [
        {
          title: 'Converting load',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '86,400', label: 'seconds in a day; round to 10⁵ for napkin math' },
                { value: '1 M/day ≈ 12/s', label: 'requests a day to an average rate' },
                { value: '1 B/day ≈ 12k/s', label: 'the same at a thousand times the size' },
                { value: '2–3×', label: 'peak over average for a typical daily curve (spikes go higher)' },
                { value: '~2.6 M', label: 'seconds in a month' },
                { value: '~3.15 × 10⁷', label: 'seconds in a year' },
                { value: '1 KB × 1 M = 1 GB', label: 'storage shortcut' },
                { value: '× 3', label: 'copies for replication when sizing storage' },
              ],
            },
          ],
          see: [{ story: 'design-url-shortener', step: 1 }, { story: 'design-news-feed', step: 1 }],
          lessons: ['b1-est-back-of-envelope', 'b8-method-estimation-drills'],
        },
        {
          title: 'Latency ladder (order of magnitude)',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '~1 ns', label: 'CPU cache hit' },
                { value: '~100 ns', label: 'main memory read' },
                { value: '~10–100 µs', label: 'SSD random read' },
                { value: '~0.5 ms', label: 'round trip inside one data center' },
                { value: '~1 ms', label: 'cache lookup over the network (Redis-style)' },
                { value: '~1–10 ms', label: 'simple indexed database query' },
                { value: '~10–40 ms', label: 'round trip within a continent' },
                { value: '~70–150 ms', label: 'round trip across an ocean' },
              ],
            },
          ],
          see: [{ story: 'design-url-shortener', step: 7 }],
          lessons: ['b1-cs-memory-latency', 'b1-est-latency-throughput'],
        },
        {
          title: 'Availability',
          blocks: [
            {
              kind: 'table',
              head: ['SLO', 'Downtime per year', 'Downtime per 30 days'],
              rows: [
                ['99%', '~3.7 days', '~7.2 hours'],
                ['99.9%', '~8.8 hours', '~43 minutes'],
                ['99.95%', '~4.4 hours', '~22 minutes'],
                ['99.99%', '~53 minutes', '~4.3 minutes'],
                ['99.999%', '~5.3 minutes', '~26 seconds'],
              ],
            },
            { kind: 'tip', text: 'Parts in a chain multiply: three 99.9% services in series give about 99.7%. Spares in parallel add nines only if they fail independently.' },
          ],
          lessons: ['b7-rel-observability-slos', 'b7-ops-error-budgets'],
        },
        {
          title: 'Per-node capacity (order of magnitude)',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '1k–10k+/s', label: 'Go HTTP instance doing real work (JSON, a DB call)' },
                { value: '~1k–10k/s', label: 'simple writes on one well-tuned relational primary' },
                { value: '~100k/s', label: 'operations on one in-memory cache node' },
                { value: '100k–1M', label: 'mostly idle connections on one tuned server' },
                { value: '~10s of MB/s', label: 'per partition of a log-based message broker' },
                { value: '~1–10 TB', label: 'comfortable data on one database node before sharding talk' },
              ],
            },
            { kind: 'warn', text: 'These vary by ten times with hardware and workload. Use them to size a first draft, then load test.' },
          ],
          see: [{ story: 'design-chat', step: 1 }, { story: 'hld-lld', step: 1 }],
          lessons: ['b5-perf-capacity-planning', 'b5-perf-load-testing'],
        },
        {
          title: 'Rules of thumb from the designs',
          blocks: [
            {
              kind: 'numbers',
              items: [
                { value: '1 − DB ÷ reads', label: 'hit-rate floor for a load-bearing cache (2 M reads, 50k DB → 97.5%)' },
                { value: '~1/N', label: 'keys that move when a node joins a consistent-hash ring; `% N` moves most of them' },
                { value: '100–200', label: 'virtual nodes per physical cache node (typical)' },
                { value: '~10 bits', label: 'per item for a Bloom filter at ~1% false positives' },
                { value: '5 / 6 / 7 chars', label: 'geohash cells of ~4.9 km / ~1.2 × 0.6 km / ~150 m at the equator' },
                { value: '3 × 3', label: 'cells to search around a point, then filter by true distance' },
                { value: 'slots ÷ minutes', label: 'waiting-room admission rate: checkout capacity over time in checkout' },
                { value: '~90 s', label: 'stream dashboard delay with 1-minute windows and a 30 s watermark (illustrative)' },
              ],
            },
          ],
          see: [{ story: 'design-distributed-cache', step: 1 }, { story: 'design-distributed-cache', step: 4 }, { story: 'design-web-crawler', step: 7 }, { story: 'design-proximity-service', step: 3 }, { story: 'design-ticket-booking', step: 7 }],
          lessons: ['b4-repl-consistent-hashing', 'b1-est-back-of-envelope'],
        },
      ],
    },

    // ---------------------------------------------------------------- symptoms
    {
      title: 'If you see this',
      cards: [
        {
          title: 'Symptom → cause → action',
          blocks: [
            {
              kind: 'symptoms',
              rows: [
                { see: 'Two users hold the same desk, seat or code', likely: 'Check-then-insert race', act: 'Unique constraint; map the violation to `409`' },
                { see: 'A retry fails with "already taken" by the same user', likely: 'No idempotency on a retried write', act: 'Idempotency key stored with the result in one transaction' },
                { see: 'DB read rate tracks bot traffic on random codes', likely: 'Misses are not cached', act: 'Cache "not found" for a short TTL' },
                { see: 'Click counts too low, blocked links still redirect', likely: 'Browsers cached a `301`', act: 'Serve `302`/`307` with `Cache-Control: private, max-age=0`' },
                { see: 'A blocked link keeps working for hours', likely: 'Blocked in the store, not in the cache', act: 'Delete the cache entry as part of blocking' },
                { see: 'Fan-out queue backs up after one post', likely: 'Pushing to millions of followers', act: 'Pull for accounts above a follower threshold' },
                { see: 'Page 2 repeats items from page 1', likely: 'Offset paging while new items arrive', act: 'Cursor: "older than id N"' },
                { see: 'Databases melt after a cache restart', likely: 'Every derived list rebuilt at once', act: 'Rebuild on demand, cap concurrency, collapse duplicates' },
                { see: 'Chat messages appear twice', likely: 'Client retried after a lost ack', act: 'Dedupe on `(chat_id, client_id)`; skip seen seqs' },
                { see: 'Messages show in the wrong order', likely: 'Sorting by device clocks', act: 'Per-chat sequence number assigned at store time' },
                { see: 'Next gateways crash right after one dies', likely: 'Reconnect storm without jitter', act: 'Random reconnect delay; drain slowly on deploys' },
                { see: 'Followers see the same post twice after a worker restart', likely: 'Redelivered fan-out with a plain list prepend', act: 'Feeds as sets ordered by post id; ack after the last page' },
                { see: 'Seats sold twice in a load test', likely: 'Check-then-act in Go, or a lock inside one process', act: 'Conditional `UPDATE ... WHERE status = \'free\'`; check rows affected' },
                { see: 'Database falls over the second sales open', likely: 'Unbounded arrivals hitting a fixed resource', act: 'Waiting room admitting at checkout speed; fail closed if it breaks' },
                { see: 'Fan charged, seat not theirs', likely: 'Payment finished after the hold expired', act: 'Order time limits; re-claim or refund automatically; reconcile `pending`' },
                { see: 'Every ad dashboard frozen at once', likely: 'One hot partition holds the minimum watermark back', act: 'Salt hot keys and sum partials; watch watermark delay per partition' },
                { see: 'Stream totals below batch totals', likely: 'Events later than allowed lateness dropped silently', act: 'Counted late output, an alert on it, and a reconciler' },
                { see: 'Sites block the crawler; 429 rate climbing', likely: 'Many fetchers on one host at once', act: 'One back queue per host with a next-allowed time; honour `Retry-After`' },
                { see: 'One host has millions of queued URLs', likely: 'Crawler trap: endless calendar, session ids', act: 'Depth and length caps, a page budget per host, alert on runaway queues' },
                { see: 'Cache hit rate collapses after adding a node', likely: '`hash % N` placement, or a hash change in place', act: 'Consistent hashing with virtual nodes; warm new nodes gradually' },
                { see: 'One cache node slow, the rest idle', likely: 'A single hot key', act: 'Sampled top-K; L1 cache in the app; split the key into copies' },
                { see: '"Nearby" misses a place across the street', likely: 'Only the user\'s own cell searched', act: 'Search the 8 neighbours too, then filter by distance' },
                { see: 'Two editors see different text', likely: 'Convergence bug in transforms or merge', act: 'Client checksums at a revision; randomised convergence tests' },
                { see: 'A removed user keeps editing', likely: 'Permission checked only on connect', act: 'Check every op; push revocations and close the connection' },
              ],
            },
          ],
          see: [
            { story: 'hld-lld', step: 7 },
            { story: 'design-url-shortener', step: 11 },
            { story: 'design-news-feed', step: 10 },
            { story: 'design-chat', step: 12 },
            { story: 'design-ticket-booking', step: 3 },
            { story: 'design-ad-click-aggregation', step: 9 },
            { story: 'design-web-crawler', step: 9 },
            { story: 'design-distributed-cache', step: 3 },
            { story: 'design-proximity-service', step: 4 },
            { story: 'design-collaborative-editor', step: 12 },
          ],
          lessons: ['b8-critique-design-review', 'b7-ops-incident-response'],
        },
      ],
    },
  ],
}
