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
          see: [{ story: 'design-url-shortener', step: 7 }, { story: 'design-url-shortener', step: 9 }, { story: 'design-url-shortener', step: 12 }],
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
              ],
            },
            { kind: 'warn', text: 'Rebuilding 150 M feeds at once flattens the databases. A cold cache needs a throttle, not a stampede.' },
          ],
          see: [{ story: 'design-news-feed', step: 10 }, { story: 'design-news-feed', step: 11 }],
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
              ],
            },
          ],
          see: [
            { story: 'hld-lld', step: 7 },
            { story: 'design-url-shortener', step: 11 },
            { story: 'design-news-feed', step: 10 },
            { story: 'design-chat', step: 12 },
          ],
          lessons: ['b8-critique-design-review', 'b7-ops-incident-response'],
        },
      ],
    },
  ],
}
