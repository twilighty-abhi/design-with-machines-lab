import type { DesignChallenge } from '../types/content.ts'

/**
 * System design challenges (spec 02 §8): beginner → intermediate → advanced.
 * Every step hides its reference until the learner has written an answer. Estimation numbers
 * are stated assumptions, not facts; references discuss trade-offs and alternatives.
 */
export const challenges: DesignChallenge[] = [
  // ===========================================================================
  // 1. URL shortener
  // ===========================================================================
  {
    id: 'ch-url-shortener',
    title: 'Design a URL shortener',
    tier: 'beginner',
    summary: 'Turn long URLs into short links and redirect billions of clicks quickly — a read-heavy system where id generation and caching decide the design.',
    problem: `Build a service like a link shortener: a user submits a long URL and receives a short one such as \`https://sho.rt/aZ3kP9q\`. Anyone who opens the short link is redirected to the original URL. Owners can see basic click counts.

The interesting parts are small but deep: how to generate short, unique, non-guessable-enough codes without a bottleneck; how to serve redirects with very low latency when reads outnumber writes by two orders of magnitude; and how to record analytics without slowing the redirect.`,
    functional: [
      'Create a short link for a long URL (optionally with a custom alias and an expiry date)',
      'Redirect GET /{code} to the long URL with an HTTP redirect',
      'Return 404 for unknown codes and 410 for expired or deleted links',
      'Owners can list and delete their links',
      'Owners can see click counts per link (per day), eventually consistent',
    ],
    nonFunctional: [
      'Redirect latency p99 under 50 ms at the server (excluding client network)',
      'Redirects highly available (target 99.95%); link creation can tolerate slightly lower availability',
      'A created link must never point to a different URL later (codes are never reused)',
      'Codes should not be trivially enumerable (no sequential 1, 2, 3...)',
      'Analytics may lag by minutes; losing a small fraction of click events is acceptable',
      'Scale to billions of stored links over five years',
    ],
    clarifyingQuestions: [
      { q: 'What is the expected scale — links created and redirects served?', a: 'Assume 100 million new links per month and a 100:1 read-to-write ratio. These are assumptions for the exercise; in an interview, ask and write them down.' },
      { q: 'How short must codes be, and which characters are allowed?', a: 'As short as practical; use base62 (a–z, A–Z, 0–9). Seven characters give 62^7 ≈ 3.5 × 10^12 codes, far more than we will issue in five years.' },
      { q: 'Should the same long URL always produce the same short code?', a: 'No. Different users shortening the same URL get different codes, so each owner has their own analytics and can delete their own link. Dedup per owner is a nice-to-have.' },
      { q: 'Which redirect status code: 301 or 302?', a: '302 (or 307). A 301 is cached by browsers indefinitely, which saves our traffic but means we never see repeat clicks and cannot change or delete the target for those clients. Product chose analytics accuracy, so 302.' },
      { q: 'Do links expire? Can they be edited?', a: 'Optional expiry chosen at creation. Targets cannot be edited (safer against bait-and-switch abuse); owners can delete.' },
      { q: 'Do we need to stop malicious URLs?', a: 'Yes, at a basic level: check new URLs against a blocklist / safe-browsing style service asynchronously and disable flagged links. Abuse is a real operational cost of this product.' },
      { q: 'Is there authentication?', a: 'Anonymous creation is rate-limited per IP; authenticated users (API keys) get higher limits plus list/delete/analytics.' },
    ],
    estimation: {
      prompt: `Estimate write QPS, read QPS (average and peak), storage over five years, and the memory needed to cache the hot set. State every assumption.`,
      reference: `**Assumptions** (all invented for the exercise): 100 M new links/month; reads:writes = 100:1; peak = 5× average; one record ≈ 500 bytes (long URL averages ~100 bytes, plus code, owner, timestamps, index overhead); keep links for 5 years.

**Writes**: 100 M / (30 × 86,400 s) = 100,000,000 / 2,592,000 ≈ **39 writes/s** average, ≈ **200/s** peak.

**Reads**: 39 × 100 ≈ **3,900 redirects/s** average, ≈ **20,000/s** peak.

**Storage**: 100 M × 12 × 5 = 6 × 10^9 links × 500 B = **3 TB** over five years (before replication). With 2 replicas plus backups, plan for ~10 TB of raw disk. This fits a single well-provisioned PostgreSQL primary for a long time, but it is also a natural candidate for hash partitioning by code later.

**Code space**: 62^7 ≈ 3.5 × 10^12 ≫ 6 × 10^9, so seven characters leave a sparse space (≈ 0.2% used after 5 years), which also makes random guessing mostly miss.

**Cache**: click traffic is highly skewed (assumption: a small fraction of links gets most clicks). Caching the 10 M hottest mappings × ~500 B ≈ **5 GB** — fits comfortably in one Redis node with a replica. At a 90% hit ratio (assumption), the database sees ≈ 2,000 reads/s at peak instead of 20,000.

**Bandwidth**: redirect responses are tiny (~300–500 B with headers): 20,000/s × 500 B ≈ 10 MB/s ≈ 80 Mbit/s at peak — not a concern.

> The numbers say: the write path is easy; the read path and the code generator are the design.`,
    },
    api: {
      prompt: 'Define the public API: create, redirect, delete, list, stats. Include payloads and status codes.',
      reference: `### Create
\`POST /v1/links\` (header \`Authorization: Bearer <api key>\` optional; \`Idempotency-Key\` recommended)
\`\`\`json
{ "url": "https://example.com/some/very/long/path?x=1", "alias": "launch", "expiresAt": "2027-06-01T00:00:00Z" }
\`\`\`
→ \`201 Created\`, \`Location: /v1/links/aZ3kP9q\`
\`\`\`json
{ "code": "aZ3kP9q", "shortUrl": "https://sho.rt/aZ3kP9q", "url": "https://example.com/...", "expiresAt": "2027-06-01T00:00:00Z", "createdAt": "2026-12-23T10:00:00Z" }
\`\`\`
Errors: \`400\` invalid URL (not http/https, too long — cap at e.g. 2,048 bytes), \`409\` alias taken, \`422\` blocked domain, \`429\` rate limited (with \`Retry-After\`).

### Redirect
\`GET /{code}\` → \`302 Found\` with \`Location: <long url>\` and \`Cache-Control: private, max-age=0\` (or a short max-age if analytics can tolerate it). \`404\` unknown, \`410 Gone\` expired/deleted.

### Manage
- \`GET /v1/links?cursor=...&limit=50\` → \`200\` \`{ "items": [...], "nextCursor": "..." }\` (cursor = opaque encoding of (created_at, code))
- \`DELETE /v1/links/{code}\` → \`204\`; \`404\` if not owned (do not reveal existence of other users' links)
- \`GET /v1/links/{code}/stats?from=2026-12-01&to=2026-12-23\` → \`200\` \`{ "code": "aZ3kP9q", "daily": [{ "date": "2026-12-22", "clicks": 1042 }] }\`

**Design notes**: the redirect lives on the bare domain (short!), the management API is versioned under \`/v1\`. Idempotency-Key on create makes client retries safe — without it a retried POST after a timeout creates a second link. An alternative is to dedup by (owner, url), which changes semantics; say which you chose.`,
    },
    schema: {
      prompt: 'Design the data model: tables, keys, indexes. Where do click events go?',
      reference: `### PostgreSQL (source of truth)
\`\`\`sql
CREATE TABLE links (
  code        text PRIMARY KEY,            -- base62, 7 chars (aliases may be longer)
  long_url    text NOT NULL,
  owner_id    bigint,                       -- NULL for anonymous
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz,
  deleted_at  timestamptz,
  status      smallint NOT NULL DEFAULT 0   -- 0 active, 1 blocked
);
CREATE INDEX links_owner_created ON links (owner_id, created_at DESC, code) WHERE owner_id IS NOT NULL;
CREATE INDEX links_expires ON links (expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE idempotency_keys (
  owner_id bigint, key text, code text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, key)
);

CREATE TABLE daily_clicks (
  code text NOT NULL, day date NOT NULL, clicks bigint NOT NULL,
  PRIMARY KEY (code, day)
);
\`\`\`
The redirect path is a primary-key lookup on \`links.code\` — one B-tree descent. The owner index serves the list page with cursor pagination. A partial index on \`expires_at\` lets a cleanup job find expired links cheaply.

**Click events** do not go into \`links\` (that would turn every read into a write and create hot rows). They go to a log (Kafka) and are aggregated into \`daily_clicks\` by a worker using upserts (\`INSERT ... ON CONFLICT (code, day) DO UPDATE SET clicks = daily_clicks.clicks + EXCLUDED.clicks\`).

### Alternative: key-value store
The access pattern is almost pure get-by-key, so a key-value / wide-column store (partition key = code) is a legitimate choice and scales horizontally without manual sharding. You give up ad-hoc queries (list by owner needs a second table keyed by owner) and multi-row transactions. At 3 TB and ~2,000 uncached reads/s, PostgreSQL is sufficient and simpler to operate; switch when the numbers say so.`,
    },
    highLevel: {
      prompt: 'Sketch the components and the two main flows (create link, redirect) in the architecture designer. Where does the code generator live? How do clicks reach analytics without slowing redirects?',
      reference: {
        nodes: [
          { id: 'client', kind: 'client', label: 'Browser / API client', x: 70, y: 280 },
          { id: 'lb', kind: 'load-balancer', label: 'Load balancer (L7, TLS)', x: 230, y: 280, replicas: 2 },
          { id: 'api', kind: 'go-service', label: 'Shortener service (Go)', x: 430, y: 280, replicas: 3, config: { idBlock: 1000 } },
          { id: 'cache', kind: 'redis', label: 'Redis cache (code → url)', x: 660, y: 110, replicas: 2, config: { ttl: '24h', eviction: 'allkeys-lru' } },
          { id: 'db', kind: 'postgres', label: 'PostgreSQL (links)', x: 660, y: 280, replicas: 2, config: { replication: 'async streaming' } },
          { id: 'log', kind: 'kafka', label: 'Kafka (click events)', x: 660, y: 460, replicas: 3, config: { partitions: 12 } },
          { id: 'agg', kind: 'worker', label: 'Click aggregator', x: 880, y: 460, replicas: 2 },
          { id: 'mon', kind: 'monitoring', label: 'Metrics & traces', x: 430, y: 500 },
        ],
        edges: [
          { id: 'e-client-lb', from: 'client', to: 'lb', protocol: 'https' },
          { id: 'e-lb-api', from: 'lb', to: 'api', protocol: 'http' },
          { id: 'e-api-cache', from: 'api', to: 'cache', protocol: 'redis', label: 'GET/SET code' },
          { id: 'e-api-db', from: 'api', to: 'db', protocol: 'sql', label: 'lookup / insert, id blocks' },
          { id: 'e-api-log', from: 'api', to: 'log', protocol: 'kafka', async: true, label: 'click event' },
          { id: 'e-log-agg', from: 'log', to: 'agg', protocol: 'kafka', async: true },
          { id: 'e-agg-db', from: 'agg', to: 'db', protocol: 'sql', label: 'upsert daily_clicks' },
          { id: 'e-api-mon', from: 'api', to: 'mon', protocol: 'otlp', async: true },
        ],
        flows: [
          {
            id: 'f-redirect',
            name: 'Redirect (cache hit)',
            steps: [
              { edge: 'e-client-lb', note: 'GET /aZ3kP9q' },
              { edge: 'e-lb-api' },
              { edge: 'e-api-cache', note: 'GET link:aZ3kP9q → hit' },
              { edge: 'e-api-cache', reverse: true },
              { edge: 'e-api-log', note: 'publish click event (async, buffered)' },
              { edge: 'e-lb-api', reverse: true, note: '302 Location: long URL' },
              { edge: 'e-client-lb', reverse: true },
            ],
          },
          {
            id: 'f-create',
            name: 'Create link',
            steps: [
              { edge: 'e-client-lb', note: 'POST /v1/links' },
              { edge: 'e-lb-api', note: 'validate URL, check rate limit' },
              { edge: 'e-api-db', note: 'INSERT with code from local id block' },
              { edge: 'e-api-db', reverse: true },
              { edge: 'e-api-cache', note: 'optional write-through' },
              { edge: 'e-lb-api', reverse: true, note: '201 Created' },
              { edge: 'e-client-lb', reverse: true },
            ],
          },
        ],
      },
      explanation: `Stateless Go replicas behind a redundant L7 load balancer serve both paths. Redirects check Redis first (cache-aside) and fall back to a primary-key lookup in PostgreSQL; with an assumed 90% hit ratio the database sees a tenth of the read traffic. Click events are published asynchronously to Kafka so analytics never sit on the redirect's critical path; an aggregator turns them into daily counters.

**Code generation** happens inside the service: each replica leases a block of 1,000 sequence numbers from PostgreSQL (one \`UPDATE ... RETURNING\` per block), then maps each number through a keyed bijective scramble (e.g. a small Feistel network over the 7-character space) before base62 encoding. Codes are unique (from the sequence), short, and not sequential. Alternatives: random 7-char codes with insert-and-retry on conflict (simple, no coordination, collision rate grows slowly with fill); a Snowflake-style 64-bit id (no DB round trip but ~11 base62 chars); hashing the URL (deterministic but needs collision handling and leaks equality).

**What this design does not need**: a CDN for redirects (responses are tiny and must be counted), or a microservice split — one service with two endpoints groups is the right size. The validator should show no single points of failure on the redirect path: LB, service, cache and DB all have replicas; the monitoring node is off the critical path.`,
    },
    lowLevel: {
      prompt: 'Go deeper into the id generator and the redirect handler. How do you guarantee uniqueness without a global lock on every request? What happens on a cache miss for a hot link?',
      reference: `**Id blocks.** A table \`id_blocks(name text primary key, next bigint)\`. A replica takes a block with \`UPDATE id_blocks SET next = next + 1000 WHERE name='links' RETURNING next - 1000\`. It hands out numbers from memory (a mutex-protected counter); when 80% used, it prefetches the next block in the background. If a replica crashes, its unused numbers are simply skipped — gaps are harmless. Uniqueness comes from the database row lock on one row per thousand links, i.e. ~0.2 lock acquisitions per second at peak.

**Scrambling.** \`code = base62(permute(n))\` where \`permute\` is a bijection on [0, 62^7). A 4-round Feistel network with a secret key does this; because it is a bijection, distinct n give distinct codes. Alternative: skip scrambling and accept guessable codes — fine for internal tools, not for a public service.

**Custom aliases** go through the same table: \`INSERT\` and map unique-violation (\`23505\`) to \`409\`. Reserve aliases that collide with routes (\`v1\`, \`healthz\`).

**Redirect handler** (in order): validate code charset/length (reject early, cheap) → \`GET link:{code}\` in Redis → on miss, query the DB through a **singleflight** group so 1,000 concurrent misses on the same hot code produce one DB query → cache the result (including a short negative-cache entry for 404s to blunt enumeration) → check \`expires_at\`/\`deleted_at\`/\`status\` → enqueue the click event into an in-process buffered channel drained by a producer goroutine (drop and count if full — analytics loss is acceptable, redirect latency is not) → write 302.

**Deletion** updates the row then deletes the cache key; a cache TTL (24 h) bounds staleness if the delete is lost.`,
    },
    scalability: {
      prompt: 'Traffic grows 10×. What breaks first and what do you change?',
      reference: `At 10× (≈ 200,000 redirects/s peak, 2,000 creates/s):

1. **Application tier** scales horizontally — it is stateless. Add replicas; autoscale on CPU or request rate.
2. **Cache** becomes the main read store: shard Redis (Redis Cluster or client-side consistent hashing) and keep replicas per shard. Watch for **hot keys** (one viral link): add a tiny in-process LRU (a few seconds' TTL) in each Go replica; that absorbs hot-key load at the cost of seconds of staleness after deletion.
3. **Database reads** on misses: add read replicas; replication lag is harmless here because links are immutable (a just-created link is read from the cache populated on write, or from the primary on miss within a few seconds of creation).
4. **Database size and writes**: 2,000 inserts/s is still fine for one primary, but 30 TB over five years suggests **hash partitioning by code** (PostgreSQL declarative partitioning first, sharding across servers later). Code-based partitioning keeps every redirect a single-shard lookup; listing by owner then needs a secondary table partitioned by owner.
5. **Analytics**: add Kafka partitions and aggregator replicas; aggregate in memory per minute before upserting so database writes scale with distinct (code, minute) pairs, not with clicks.

Alternatives: move redirects to edge compute with a replicated key-value store at the edge — lowest latency globally, but more moving parts and eventual consistency on deletes. Worth it only for a global audience.`,
    },
    reliability: {
      prompt: 'List failure scenarios and how the system behaves: Redis down, primary DB down, Kafka down, a bad deploy.',
      reference: `- **Redis down**: redirects fall back to the database. Danger: the DB was sized for ~10% of reads. Mitigations: per-replica in-process LRU, singleflight, a DB concurrency limit (bulkhead) so excess requests get a fast 503 instead of collapsing the DB, and Redis replicas with automatic failover.
- **PostgreSQL primary down**: redirects for cached links keep working; misses are served from read replicas. Creates fail with 503 until failover promotes a replica (async replication means the last few seconds of creates could be lost — acceptable? If not, use synchronous replication to one standby at a latency cost). Id blocks already leased keep working.
- **Kafka down**: the producer's in-process buffer fills; we drop click events and increment a counter. Redirects are unaffected — this is the point of making analytics asynchronous. Alternative: spill to local disk and replay — more complete analytics, more complexity.
- **Bad deploy**: canary 5% of traffic, compare redirect error rate and latency SLIs, auto-rollback.
- **Data loss / corruption**: point-in-time recovery from WAL archives; links are immutable so restores are straightforward.

**SLOs**: redirect availability 99.95% and p99 < 50 ms measured at the load balancer; create availability 99.9%. Alert on burn rate, not on CPU.`,
    },
    security: {
      prompt: 'What are the abuse and security risks of a public shortener, and how do you mitigate them?',
      reference: `- **Phishing/malware links**: scan new URLs asynchronously against blocklists/safe-browsing style feeds; re-scan periodically; disabled links return 410 or an interstitial warning page. Report-abuse endpoint.
- **Spam creation**: rate limit anonymous creation per IP and per /24 (token bucket); API keys for higher quotas; CAPTCHA on the web form if abused.
- **Enumeration**: non-sequential codes (scrambled ids), negative caching, and rate limits on 404s per IP. Never put private data behind "unlisted" short links and call it secure.
- **Open-redirect concerns**: we are an intentional redirector; only allow http/https schemes (reject \`javascript:\`, \`data:\`), normalize and length-limit URLs.
- **Management API**: authorize at the object level — \`DELETE /v1/links/{code}\` must check ownership (BOLA is the top OWASP API risk); return 404, not 403, for others' links to avoid leaking existence.
- **Transport and secrets**: TLS at the load balancer; the Feistel key and DB credentials come from a secret store, never from code.`,
    },
    cost: {
      prompt: 'Where does the money go, and what are the cheaper and more expensive alternatives?',
      reference: `At the base scale the bill is dominated by **always-on capacity**, not traffic: 3 small Go replicas, a Redis primary + replica (~5–10 GB), a PostgreSQL primary + standby with ~10 TB of disk over time, and a small Kafka cluster.

- **Kafka is the most expensive piece relative to value** at this scale. Cheaper alternatives: batch click events in each replica and write them to PostgreSQL every few seconds, or to object storage as files processed by a periodic job. Kafka earns its keep when several consumers (fraud, analytics, billing) want the stream.
- **Cache size vs DB size**: a larger cache lets you run a smaller database; measure hit ratio before buying either.
- **Storage**: old links rarely clicked could move to a cheaper tier (partition by creation month, move old partitions to cheaper storage), but immutability and small row size make this low priority.
- **Managed vs self-hosted**: managed PostgreSQL/Redis cost more per GB but remove operational toil — usually right for a small team.

The cost-aware answer is a single service, one database, one cache, and asynchronous analytics in the cheapest form that meets the analytics requirements.`,
    },
    evaluation: [
      'States assumptions and derives write/read QPS, peak, storage and cache size with visible arithmetic',
      'Chooses an id strategy and explains uniqueness, length and guessability trade-offs versus at least one alternative',
      'Puts a cache in front of the read path and handles misses for hot keys (coalescing) and negative results',
      'Keeps analytics off the redirect critical path and accepts (and states) the data-loss trade-off',
      'Justifies 301 vs 302 in terms of caching and analytics',
      'Removes single points of failure on the redirect path and describes behavior when each dependency fails',
      'Addresses abuse: malicious URLs, spam creation, enumeration, object-level authorization',
      'Explains what changes at 10× and avoids premature sharding or microservices',
    ],
    relatedLessons: [
      'b1-est-back-of-envelope',
      'b1-web-http',
      'b2-api-pagination-idempotency',
      'b3-db-indexes-btree',
      'b3-access-redis-caching',
      'b4-repl-consistent-hashing',
      'b5-scale-caching',
      'b5-cache-invalidation-stampede',
      'b5-scale-rate-limiting',
      'b8-sd-method',
      'b8-design-url-shortener',
      'l5-rest-resources',
      'l5-redis',
      'l5-caching-strategies',
      'l5-database-sql-basics',
    ],
    goImplementation: `A single Go module with \`cmd/shortener\` and packages \`internal/idgen\`, \`internal/links\` (domain + repository interface), \`internal/postgres\`, \`internal/cache\`, \`internal/httpapi\`.

- **idgen**: \`type Generator struct { mu sync.Mutex; next, end uint64; lease func(ctx context.Context, n uint64) (uint64, error) }\` with \`Next(ctx) (uint64, error)\`; \`Permute(n uint64, key [4]uint32) uint64\` (Feistel) and \`Base62(n uint64) string\` / \`ParseBase62(string) (uint64, error)\`. Test: property test that \`Permute\` is a bijection on a small domain and that \`ParseBase62(Base62(n)) == n\`; a concurrency test with \`-race\` that 100 goroutines × 1,000 ids produce no duplicates.
- **Redirect handler**: \`GET /{code}\` with Go 1.22+ ServeMux patterns and \`r.PathValue("code")\`; cache-aside via an interface \`Cache { Get(ctx, code) (string, bool, error); Set(...) }\`; \`golang.org/x/sync/singleflight\` for coalescing; clicks sent to a buffered channel with a non-blocking \`select\` + \`default\` that increments a dropped counter.
- **Storage**: \`database/sql\` with the pgx stdlib driver; map \`23505\` to \`ErrAliasTaken\`.
- **Tests**: handler tests with \`httptest.NewRecorder\` and in-memory fakes (302, 404, 410, 409, 429 paths); a load test with an open-loop generator to confirm the p99 target with and without the cache.`,
  },

  // ===========================================================================
  // 2. Pastebin
  // ===========================================================================
  {
    id: 'ch-pastebin',
    title: 'Design a pastebin',
    tier: 'beginner',
    summary: 'Store and serve text snippets of up to a megabyte — separating small metadata from large blobs, with expiry and CDN-friendly reads.',
    problem: `Build a service where users paste text (code, logs, notes), get a URL, and share it. Pastes can be public, unlisted (anyone with the link) or private (owner only), and can expire after a chosen time or after first read ("burn after reading").

Compared to a URL shortener, the payload is much larger (kilobytes to a megabyte), which pushes you to separate **metadata** (small, queried) from **content** (large, immutable blobs) and to think about where bytes are stored and served from.`,
    functional: [
      'Create a paste with text content (max 1 MB), optional title, syntax language, visibility and expiry',
      'Read a paste by id (rendered page and raw text)',
      'Expire pastes at a given time or after the first read',
      'Owners can list and delete their pastes',
      'Unlisted and private pastes never appear in public listings or search',
    ],
    nonFunctional: [
      'Read p99 under 200 ms for raw content from the edge region',
      'Durability: once a paste is acknowledged it must not be lost before it expires',
      'Availability target 99.9% for reads; creates may degrade first',
      'Paste content is immutable after creation',
      'Expired pastes must stop being served promptly (within a minute) even if physical deletion is later',
    ],
    clarifyingQuestions: [
      { q: 'What is the size distribution of pastes?', a: 'Assume an average of 10 KB and a hard limit of 1 MB. Most pastes are small; a few are large logs.' },
      { q: 'What is the traffic?', a: 'Assume 1 M new pastes/day and 10 reads per paste on average over its life, with reads concentrated in the first day.' },
      { q: 'How long do pastes live by default?', a: 'Default expiry 30 days; options from 10 minutes to "never". Assume half of pastes use the default.' },
      { q: 'Can pastes be edited?', a: 'No. Content is immutable; an "edit" creates a new paste. Immutability makes caching and CDN serving easy.' },
      { q: 'Do we need full-text search?', a: 'Only over public pastes, and it is a later phase. Keep it off the critical path.' },
      { q: 'What does "private" mean?', a: 'Only the authenticated owner can read it. That rules out caching private content at a shared CDN without per-user auth.' },
    ],
    estimation: {
      prompt: 'Estimate QPS, content and metadata storage per year, and egress bandwidth. State assumptions.',
      reference: `**Assumptions**: 1 M pastes/day; average content 10 KB; metadata row ≈ 300 B; 10 reads/paste; peak = 3× average; default retention 30 days but assume, pessimistically, that 20% of pastes are kept forever.

**Writes**: 1,000,000 / 86,400 ≈ **12 creates/s** average, ≈ **35/s** peak.

**Reads**: 12 × 10 ≈ **116 reads/s** average, ≈ **350/s** peak. Small.

**Content storage**: 1 M × 10 KB = **10 GB/day**. With 30-day expiry the live set from expiring pastes is ≈ 0.8 × 10 GB × 30 = 240 GB, plus the forever pastes: 0.2 × 10 GB × 365 = **730 GB/year** of growth. Comfortable for object storage; awkward (but possible) inside a relational database.

**Metadata**: 1 M × 300 B = 300 MB/day ≈ **110 GB/year** if never deleted — fine for PostgreSQL.

**Egress**: 350 reads/s × 10 KB = 3.5 MB/s ≈ 28 Mbit/s at peak. If one paste goes viral (100,000 reads in an hour of a 1 MB log), that is 100 GB of egress — the case a CDN handles well for public pastes.

> Conclusion: the system is small in QPS; the decisions are about where bytes live (object storage vs DB), expiry, and caching public content at the edge.`,
    },
    api: {
      prompt: 'Define create, read (page and raw), delete and list endpoints with payloads and status codes.',
      reference: `### Create
\`POST /v1/pastes\` (max body 1 MB + JSON overhead, enforced with a body size limit; \`Idempotency-Key\` supported)
\`\`\`json
{ "content": "package main\\n...", "title": "repro", "language": "go", "visibility": "unlisted", "expiresIn": "24h", "burnAfterRead": false }
\`\`\`
→ \`201 Created\`
\`\`\`json
{ "id": "k7Qm2xPa9T", "url": "https://paste.example/k7Qm2xPa9T", "rawUrl": "https://paste.example/raw/k7Qm2xPa9T", "expiresAt": "2026-12-24T10:00:00Z" }
\`\`\`
Errors: \`400\` invalid fields, \`413\` content too large, \`429\` rate limited.

### Read
- \`GET /v1/pastes/{id}\` → \`200\` metadata + content as JSON (for the web UI)
- \`GET /raw/{id}\` → \`200\` \`Content-Type: text/plain; charset=utf-8\`, \`X-Content-Type-Options: nosniff\`; public pastes add \`Cache-Control: public, max-age=300\` and an \`ETag\`; unlisted pastes \`Cache-Control: private\`; private pastes require auth.
- \`404\` unknown, private-and-not-yours, or burned; \`410 Gone\` expired (optional: 404 to avoid leaking history).

### Manage
- \`DELETE /v1/pastes/{id}\` → \`204\` (owner only)
- \`GET /v1/me/pastes?cursor=...&limit=50\` → \`200\` \`{ "items": [...], "nextCursor": "..." }\`

**Note**: ids are 10 random base62 characters (≈ 59 bits of entropy) because unlisted pastes rely on the id being unguessable — a different requirement from the URL shortener, where shortness mattered more.`,
    },
    schema: {
      prompt: 'Design the metadata schema and decide where content lives. How is expiry represented?',
      reference: `### PostgreSQL metadata
\`\`\`sql
CREATE TABLE pastes (
  id            text PRIMARY KEY,              -- 10 random base62 chars
  owner_id      bigint,                         -- NULL for anonymous
  title         text,
  language      text,
  visibility    smallint NOT NULL,              -- 0 public, 1 unlisted, 2 private
  size_bytes    integer NOT NULL,
  content_key   text NOT NULL,                  -- object key, e.g. "p/k7/k7Qm2xPa9T"
  sha256        bytea NOT NULL,
  burn_after_read boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz,
  deleted_at    timestamptz
);
CREATE INDEX pastes_owner_created ON pastes (owner_id, created_at DESC) WHERE owner_id IS NOT NULL;
CREATE INDEX pastes_expires ON pastes (expires_at) WHERE expires_at IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX pastes_public_recent ON pastes (created_at DESC) WHERE visibility = 0 AND deleted_at IS NULL;
\`\`\`

### Content
Stored in **object storage** under \`content_key\`, written once, never modified. Object storage gives cheap, durable storage and can serve reads directly or via a CDN.

**Expiry** is enforced in two places: logically on every read (\`expires_at < now()\` → not found) so expired pastes disappear immediately, and physically by a cleanup worker that pages through \`pastes_expires\` and deletes objects + rows in batches. Object-store lifecycle rules (delete after N days by prefix) are a cheaper alternative when expiry options are coarse.

### Alternatives
- **Content in PostgreSQL** (\`text\` column, TOASTed): one system, transactional create, simpler. Fine at hundreds of GB; worse for egress, backups and replica size as it grows. A defensible v1.
- **Small inline, large external**: store content under ~16 KB inline, larger in object storage. Fewer round trips for the common case, two code paths.`,
    },
    highLevel: {
      prompt: 'Sketch the architecture: how a paste is created (metadata + content) and how a public paste is read at scale.',
      reference: {
        nodes: [
          { id: 'client', kind: 'client', label: 'Browser / CLI', x: 70, y: 260 },
          { id: 'cdn', kind: 'cdn', label: 'CDN (public raw pastes)', x: 230, y: 260 },
          { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 390, y: 260, replicas: 2 },
          { id: 'api', kind: 'go-service', label: 'Paste service (Go)', x: 570, y: 260, replicas: 3 },
          { id: 'cache', kind: 'redis', label: 'Redis (metadata cache)', x: 800, y: 90, replicas: 2 },
          { id: 'db', kind: 'postgres', label: 'PostgreSQL (metadata)', x: 800, y: 260, replicas: 2 },
          { id: 'blob', kind: 'object-storage', label: 'Object storage (content)', x: 800, y: 440 },
          { id: 'janitor', kind: 'worker', label: 'Expiry cleaner', x: 570, y: 500, replicas: 2 },
        ],
        edges: [
          { id: 'e-client-cdn', from: 'client', to: 'cdn', protocol: 'https' },
          { id: 'e-cdn-lb', from: 'cdn', to: 'lb', protocol: 'https', label: 'cache miss / uncacheable' },
          { id: 'e-lb-api', from: 'lb', to: 'api', protocol: 'http' },
          { id: 'e-api-cache', from: 'api', to: 'cache', protocol: 'redis' },
          { id: 'e-api-db', from: 'api', to: 'db', protocol: 'sql' },
          { id: 'e-api-blob', from: 'api', to: 'blob', protocol: 's3', label: 'PUT / GET content' },
          { id: 'e-janitor-db', from: 'janitor', to: 'db', protocol: 'sql', label: 'find expired' },
          { id: 'e-janitor-blob', from: 'janitor', to: 'blob', protocol: 's3', label: 'delete objects' },
        ],
        flows: [
          {
            id: 'f-create',
            name: 'Create paste',
            steps: [
              { edge: 'e-client-cdn', note: 'POST /v1/pastes (not cached, passed through)' },
              { edge: 'e-cdn-lb' },
              { edge: 'e-lb-api', note: 'validate, size limit, rate limit' },
              { edge: 'e-api-blob', note: '1. PUT content object' },
              { edge: 'e-api-db', note: '2. INSERT metadata row (commit point)' },
              { edge: 'e-lb-api', reverse: true, note: '201 Created' },
              { edge: 'e-cdn-lb', reverse: true },
              { edge: 'e-client-cdn', reverse: true },
            ],
          },
          {
            id: 'f-read',
            name: 'Read public raw paste (CDN miss)',
            steps: [
              { edge: 'e-client-cdn', note: 'GET /raw/{id}' },
              { edge: 'e-cdn-lb', note: 'edge miss' },
              { edge: 'e-lb-api' },
              { edge: 'e-api-cache', note: 'metadata: visibility, expiry' },
              { edge: 'e-api-blob', note: 'GET content' },
              { edge: 'e-lb-api', reverse: true, note: '200, Cache-Control: public, max-age=300' },
              { edge: 'e-cdn-lb', reverse: true, note: 'CDN stores it' },
              { edge: 'e-client-cdn', reverse: true },
            ],
          },
        ],
      },
      explanation: `Metadata and content are split: PostgreSQL holds small, queryable rows; object storage holds immutable blobs. The **write order** matters — content first, metadata second. If the service crashes between the two, we leave an orphan object (harmless, garbage-collected later), never a metadata row pointing at nothing. The metadata insert is the commit point.

Public raw pastes are served through a CDN with a short max-age (5 minutes) so a viral paste costs one origin fetch per edge location per TTL rather than one per reader. The short TTL bounds how long a deleted or expired public paste stays visible at the edge; explicit CDN purge on delete tightens that. Unlisted and private pastes are marked \`private\` and always reach the origin.

**Alternatives**: (1) Serve content directly from object storage with short-lived presigned URLs — offloads bytes from the Go service entirely, but expiry and burn-after-read are harder to enforce, and URLs are uglier. (2) Content in PostgreSQL for v1 — fewer components; reconsider at hundreds of GB. (3) Skip Redis — at ~350 reads/s, PostgreSQL alone handles metadata lookups; Redis is optional and shown here for the viral-paste case. Dropping it is a reasonable cost decision.`,
    },
    lowLevel: {
      prompt: 'Detail id generation, the create transaction, burn-after-read and the expiry cleaner. Where can races occur?',
      reference: `**Ids**: 10 characters from \`crypto/rand\` mapped to base62 (reject-sampling bytes ≥ 248 to avoid modulo bias). Collision probability is negligible at this scale, but the insert still uses the primary key and retries on \`unique_violation\`.

**Create**: stream the request body through \`http.MaxBytesReader\` (1 MB), compute SHA-256 while uploading to object storage, then insert the metadata row. Dedup by hash is possible (same content → same object), but it couples pastes' lifetimes — skip it unless storage cost demands it.

**Burn after read** is a race: two simultaneous readers could both see the paste. Make the read itself the atomic claim: \`UPDATE pastes SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL AND burn_after_read RETURNING content_key\`. Exactly one reader gets a row; others get 404. Never cache burn-after-read pastes anywhere (Redis or CDN).

**Expiry cleaner**: a worker loop selects \`WHERE expires_at < now() AND deleted_at IS NULL ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED\`, marks rows deleted, deletes objects, then hard-deletes rows later. \`SKIP LOCKED\` lets two cleaner replicas run without double work or blocking. Deleting the object after marking the row means a crash can leave an orphan object, never a live row without content.

**Reads** check visibility and expiry from metadata (cached in Redis with a TTL no longer than the time to expiry) before fetching content.`,
    },
    scalability: {
      prompt: 'What scales first if usage grows 100×, and what would you change?',
      reference: `At 100× (≈ 35,000 reads/s and 3,500 creates/s peak, ~1 TB/day of content):

- **Reads**: the CDN absorbs public traffic; the Go tier scales horizontally; Redis caches metadata. Unlisted reads still hit origin — add replicas and read replicas for PostgreSQL.
- **Content bandwidth through the service** becomes the main cost and CPU sink. Switch reads of unlisted pastes to short-lived presigned object-storage URLs (redirect or proxy-less) so bytes bypass the Go tier.
- **Metadata writes**: 3,500 inserts/s is within reach of a tuned PostgreSQL primary but the table grows by ~30 GB/day; partition \`pastes\` by \`created_at\` month so expiry becomes dropping old partitions (for default-expiry pastes) instead of row deletes.
- **Cleaner throughput**: parallelize by partition; use object-store lifecycle rules for coarse expiry classes.
- **Search** (if added): index public pastes asynchronously from an event stream into a search engine; never synchronously on create.

Alternative path: a key-value store for metadata (partition key = id) removes partitioning work but makes "list my pastes" and the expiry scan need secondary structures.`,
    },
    reliability: {
      prompt: 'How do you guarantee durability of acknowledged pastes, and what happens when each dependency fails?',
      reference: `- **Durability**: object storage is designed for very high durability with multi-zone replication (check your provider's documented durability); PostgreSQL commits with synchronous WAL flush and a streaming standby. Acknowledge only after both writes succeed.
- **Object storage unavailable**: creates fail with 503 (we will not acknowledge content we have not stored); reads of CDN-cached public pastes continue; others fail. Retry object PUTs with backoff and a deadline inside the request budget.
- **PostgreSQL primary down**: reads continue from replica/cache; creates fail until failover. Orphaned objects from failed creates are collected by a periodic sweeper comparing object keys to metadata.
- **Redis down**: fall back to PostgreSQL — read volume is low enough that this is safe; use timeouts so a hung Redis does not stall requests.
- **CDN incident**: origin must survive uncached traffic for a while — rate limit per IP at the origin and autoscale.
- **Backups**: PostgreSQL point-in-time recovery; object-store versioning for a short window protects against buggy deletes by the cleaner.`,
    },
    security: {
      prompt: 'What are the security and abuse risks of hosting arbitrary user text?',
      reference: `- **XSS**: user content must never execute. Serve raw content as \`text/plain\` with \`X-Content-Type-Options: nosniff\`, ideally from a **separate domain** (cookie-less) so even a sniffing bug cannot reach session cookies. Escape content in HTML views (Go's \`html/template\` escapes by context).
- **Unguessable ids** for unlisted pastes (≈ 59 bits of randomness) plus rate limiting on 404s to slow enumeration. Unlisted is not private — say so in the UI.
- **Private pastes**: object-level authorization on every read; never cached at the CDN; no presigned URLs that outlive the session.
- **Secret leakage**: users paste API keys by accident. Optional: scan for common secret formats and warn; honor takedown requests quickly.
- **Abuse** (malware payloads, illegal content, spam): rate limits per IP/account, size limits, report mechanism, and the ability to disable a paste everywhere (DB flag + CDN purge).
- **Resource exhaustion**: body size limits, request timeouts, and limits on concurrent uploads per client.`,
    },
    cost: {
      prompt: 'What dominates cost and how can you reduce it?',
      reference: `- **Storage**: object storage is cheap per GB and the live set is modest; expiry keeps it bounded. Lifecycle transitions to infrequent-access tiers for "forever" pastes older than N months cut cost further at the price of retrieval fees.
- **Egress** is likely the biggest variable cost if pastes go viral. CDN egress is usually priced lower than origin egress and saves origin compute; offloading public reads is both a performance and a cost decision.
- **Compute**: tiny at base scale — two or three small instances. Do not over-provision for the viral case; the CDN handles it.
- **Redis**: optional at this scale; removing it saves a component and on-call burden. Add it when PostgreSQL read latency or load says so.
- **Managed services** (object storage, managed PostgreSQL) cost more than self-hosting per unit but remove backup, patching and failover work — typically the right trade for a small product.`,
    },
    evaluation: [
      'Separates metadata from content and justifies the storage choice with numbers, mentioning the all-in-PostgreSQL alternative',
      'Orders writes so failures leave garbage rather than dangling references',
      'Enforces expiry logically on read and physically with a safe, concurrent cleaner',
      'Handles burn-after-read atomically',
      'Uses a CDN for public content only and explains cache headers and staleness on delete',
      'Mitigates XSS (plain text, nosniff, separate domain) and enumeration of unlisted pastes',
      'Estimates storage and egress with stated assumptions',
    ],
    relatedLessons: [
      'b1-est-back-of-envelope',
      'b1-web-http',
      'b3-schema-modeling',
      'b3-scale-partitioning',
      'b3-db-mvcc-locking',
      'b5-cache-cdn-http',
      'b5-scale-caching',
      'b6-cloud-storage',
      'b7-sec-owasp-api',
      'b8-sd-method',
      'l5-request-input',
      'l5-responses-streaming',
      'l5-validation',
      'l5-postgresql',
    ],
    goImplementation: `Packages: \`internal/paste\` (domain, \`Visibility\`, validation), \`internal/store\` (\`MetaStore\` and \`BlobStore\` interfaces with PostgreSQL and S3-compatible implementations), \`internal/httpapi\`, \`cmd/pastebin\`, \`cmd/janitor\`.

- **Ids**: \`NewID() (string, error)\` using \`crypto/rand\` and rejection sampling; test the alphabet and length, and that 10^5 ids have no duplicates.
- **Create handler**: \`http.MaxBytesReader(w, r.Body, 1<<20)\`; \`io.TeeReader\` into \`sha256.New()\` while streaming to \`BlobStore.Put(ctx, key, r)\`; then \`MetaStore.Insert\`. Return \`413\` when \`errors.As(err, &*http.MaxBytesError{})\`.
- **Raw handler**: set \`Content-Type\`, \`X-Content-Type-Options\`, \`Cache-Control\` by visibility; \`http.ServeContent\` gives ETag/Range handling if you provide a modtime and \`io.ReadSeeker\`.
- **Burn after read**: one \`UPDATE ... RETURNING\` through \`QueryRowContext\`; test concurrency with two goroutines against a fake store that simulates the atomic claim.
- **Janitor**: a loop with \`time.Ticker\`, \`context\` cancellation and \`FOR UPDATE SKIP LOCKED\` batches.
- **Tests**: httptest for every status code; an in-memory \`BlobStore\` to inject failures (PUT fails → 503 and no metadata row).`,
  },

  // ===========================================================================
  // 3. Rate limiter
  // ===========================================================================
  {
    id: 'ch-rate-limiter',
    title: 'Design a distributed rate limiter',
    tier: 'beginner',
    summary: 'Limit how many requests each client can make across a fleet of API servers — algorithms, shared state, latency budget and failing open or closed.',
    problem: `Your public API runs on many gateway instances. You must enforce per-client limits such as "100 requests per minute per API key" and "10 login attempts per minute per IP", consistently across all instances, adding only a millisecond or two to each request.

Rate limiting protects the service from abuse and overload, enforces pricing tiers, and keeps one noisy tenant from hurting others. The design questions: which algorithm, where it runs, where counters live, how accurate it must be, and what to do when the counter store is unavailable.`,
    functional: [
      'Enforce configurable limits per key (API key, user id, IP, route) with multiple rules per request (e.g. per-key and per-IP)',
      'Return 429 Too Many Requests with Retry-After and rate-limit headers when a limit is exceeded',
      'Support different limits per pricing tier and per endpoint',
      'Change rules without redeploying the gateway',
      'Expose metrics: allowed/limited counts per rule',
    ],
    nonFunctional: [
      'Added latency p99 ≤ 2 ms per request for the limit check',
      'Limits enforced across all gateway instances (a client cannot multiply its quota by hitting different instances)',
      'Approximate accuracy acceptable (within a few percent of the limit), but never wildly over',
      'The limiter must not become the reason the API is down',
      'Handle 100,000 checks per second at peak',
    ],
    clarifyingQuestions: [
      { q: 'Is this a client-side limiter, a server-side middleware, or a separate service?', a: 'Server side, enforced at the API gateway layer, so all backend services are protected uniformly. Services may add their own local limits for expensive operations.' },
      { q: 'How strict must limits be? Is it OK to allow 105 requests instead of 100?', a: 'Slight overshoot is fine; consistent large overshoot (e.g. N × limit with N gateways) is not. Billing-grade accuracy is out of scope.' },
      { q: 'Should bursts be allowed?', a: 'Yes: a client idle for a while may burst up to its per-minute allowance, then is held to the average rate. That points to a token bucket.' },
      { q: 'What if the shared counter store is down — fail open or fail closed?', a: 'Fail open for general API limits (availability matters more than a short window of unlimited traffic), but fall back to a conservative local limit per instance. Fail closed for login attempts, where abuse is the bigger risk.' },
      { q: 'How many distinct keys?', a: 'Assume 10 M distinct keys per day (API keys + IPs), 100,000 requests/s at peak.' },
      { q: 'Are limits per region or global?', a: 'Per region for v1. Global limits across regions add cross-region latency or complexity; discuss as an extension.' },
    ],
    estimation: {
      prompt: 'Estimate the operations per second on the counter store, memory for counter state, and the latency budget.',
      reference: `**Assumptions**: 100,000 requests/s at peak; on average 2 rules evaluated per request (per-key + per-IP); 10 M distinct keys/day; each token-bucket state ≈ 2 numbers + key name; allow ~200 B per key in the store including overhead (an assumption — measure in your store).

**Store operations**: if both rules are checked in **one** round trip (a single server-side script that updates both buckets), that is **100,000 round trips/s**. Done naively as separate GET + SET per rule it would be 400,000 ops/s — batching matters.

**Shards**: suppose load testing shows one counter-store shard comfortably handles 50,000 scripted calls/s with headroom (a planning number you must measure, not a fact). 100,000 / 50,000 = 2 shards; with 2× headroom for growth and failover → **4 shards**, each with a replica.

**Memory**: 10 M keys × 2 buckets × 200 B = **4 GB**, spread over 4 shards ≈ 1 GB each. Buckets expire when idle (TTL ≈ time to refill completely), so memory tracks active keys, not all-time keys.

**Latency budget**: 2 ms p99 total. A same-zone network round trip is typically sub-millisecond (order of magnitude, measure yours), leaving room for one round trip — not two. This rules out "read, then write" protocols and argues for an atomic server-side script.

**Gateway count**: at an assumed 10,000 requests/s per gateway instance, 100,000 / 10,000 = 10 instances, +50% headroom → 15. Without shared state, a 100 req/min limit would effectively become up to 1,500 req/min — the problem we are solving.`,
    },
    api: {
      prompt: 'Define the client-facing behavior (headers, status codes) and the internal rules-management API.',
      reference: `### Client-facing (every API response)
Allowed: \`200\` (or whatever the backend returns) plus informational headers:
\`\`\`
RateLimit-Limit: 100
RateLimit-Remaining: 37
RateLimit-Reset: 23
\`\`\`
(These follow the IETF httpapi RateLimit header drafts; the older \`X-RateLimit-*\` names are common too — pick one and document it.)

Limited: \`429 Too Many Requests\` with \`Retry-After: 23\` (seconds) and a problem-details body:
\`\`\`json
{ "type": "https://api.example/problems/rate-limited", "title": "Too many requests", "status": 429, "detail": "Limit 100/min for key ak_...9f2 exceeded", "retryAfter": 23 }
\`\`\`
\`429\` and \`Retry-After\` are defined in HTTP standards; clients should back off with jitter.

### Internal rules API (admin only)
- \`PUT /admin/v1/rules/{id}\`
\`\`\`json
{ "id": "free-tier-per-key", "match": { "tier": "free", "route": "*" }, "key": "api_key", "algorithm": "token_bucket", "rate": 100, "per": "1m", "burst": 100, "failMode": "open" }
\`\`\`
→ \`200\`; \`400\` invalid; versioned with an \`etag\` for optimistic concurrency (\`If-Match\`).
- \`GET /admin/v1/rules\` → \`200\` list. Gateways poll (or watch) this and hot-reload.

### Internal check (if the limiter is a separate service rather than a library)
\`POST /internal/v1/check\` \`{ "keys": ["key:ak_123", "ip:203.0.113.7"], "cost": 1 }\` → \`{ "allowed": false, "retryAfterMs": 23000, "remaining": 0 }\` — a gRPC unary call is a better fit for this hot path.`,
    },
    schema: {
      prompt: 'Where do rules and counters live, and what does a counter record look like for your chosen algorithm?',
      reference: `### Rules (durable, small, rarely changing) — PostgreSQL
\`\`\`sql
CREATE TABLE rate_rules (
  id          text PRIMARY KEY,
  match_tier  text,            -- NULL = any
  match_route text NOT NULL,   -- '*' or a route pattern
  key_kind    text NOT NULL,   -- 'api_key' | 'user' | 'ip'
  algorithm   text NOT NULL,   -- 'token_bucket' | 'sliding_window'
  rate        integer NOT NULL,
  period_ms   integer NOT NULL,
  burst       integer NOT NULL,
  fail_mode   text NOT NULL,   -- 'open' | 'closed'
  version     bigint NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
\`\`\`
Gateways cache the full rule set in memory (it is small) and refresh every few seconds or on a change notification.

### Counters (hot, ephemeral) — Redis
Token bucket per (rule, key): a hash \`rl:{rule}:{key}\` with fields \`tokens\` (float) and \`ts\` (ms of last refill), TTL = time to refill a full bucket (so idle keys disappear). A server-side Lua script does refill-and-take atomically:
\`\`\`
tokens = min(burst, tokens + (now - ts) * rate / period)
if tokens >= cost then tokens -= cost; allowed = 1 else allowed = 0 end
\`\`\`
Use the **store's clock** (or pass one gateway clock consistently) — mixing gateway clocks with skew makes refill math wrong.

### Alternatives
- **Fixed window counter** (\`INCR rl:{rule}:{key}:{minute}\` + \`EXPIRE\`): one integer, trivially cheap, but allows up to 2× the limit around window boundaries.
- **Sliding window log** (sorted set of timestamps): exact, but memory grows with the limit (100 entries per key at 100/min).
- **Sliding window counter** (weighted current + previous window): near-exact, two integers. A good default if bursts should not be allowed.`,
    },
    highLevel: {
      prompt: 'Place the limiter in the request path. Is it a library in the gateway or a separate service? Where is state, and how do rules propagate?',
      reference: {
        nodes: [
          { id: 'client', kind: 'client', label: 'API clients', x: 70, y: 270 },
          { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 220, y: 270, replicas: 2 },
          { id: 'gw', kind: 'api-gateway', label: 'Go API gateway + limiter middleware', x: 420, y: 270, replicas: 15, config: { localFallback: '1/15 of limit', timeoutMs: 5 } },
          { id: 'redis', kind: 'redis', label: 'Redis cluster (buckets)', x: 420, y: 80, replicas: 8, config: { shards: 4, replicasPerShard: 1 } },
          { id: 'orders', kind: 'microservice', label: 'Backend services', x: 680, y: 270, replicas: 3 },
          { id: 'rulesvc', kind: 'go-service', label: 'Rules admin service', x: 680, y: 470, replicas: 2 },
          { id: 'rulesdb', kind: 'postgres', label: 'PostgreSQL (rules)', x: 900, y: 470, replicas: 2 },
          { id: 'mon', kind: 'monitoring', label: 'Metrics (allowed/limited)', x: 420, y: 480 },
        ],
        edges: [
          { id: 'e-client-lb', from: 'client', to: 'lb', protocol: 'https' },
          { id: 'e-lb-gw', from: 'lb', to: 'gw', protocol: 'http' },
          { id: 'e-gw-redis', from: 'gw', to: 'redis', protocol: 'redis', label: 'EVALSHA token bucket' },
          { id: 'e-gw-backend', from: 'gw', to: 'orders', protocol: 'grpc' },
          { id: 'e-gw-rules', from: 'gw', to: 'rulesvc', protocol: 'http', label: 'poll rules (cached)' },
          { id: 'e-rules-db', from: 'rulesvc', to: 'rulesdb', protocol: 'sql' },
          { id: 'e-gw-mon', from: 'gw', to: 'mon', protocol: 'otlp', async: true },
        ],
        flows: [
          {
            id: 'f-allowed',
            name: 'Request within limit',
            steps: [
              { edge: 'e-client-lb', note: 'GET /v1/orders' },
              { edge: 'e-lb-gw', note: 'auth → identify key → match rules (in memory)' },
              { edge: 'e-gw-redis', note: 'one script call updates both buckets' },
              { edge: 'e-gw-redis', reverse: true, note: 'allowed, remaining=37' },
              { edge: 'e-gw-backend' },
              { edge: 'e-gw-backend', reverse: true },
              { edge: 'e-lb-gw', reverse: true, note: '200 + RateLimit-* headers' },
              { edge: 'e-client-lb', reverse: true },
            ],
          },
          {
            id: 'f-limited',
            name: 'Request over limit',
            steps: [
              { edge: 'e-client-lb' },
              { edge: 'e-lb-gw' },
              { edge: 'e-gw-redis', note: 'bucket empty' },
              { edge: 'e-gw-redis', reverse: true, note: 'denied, retry after 23 s' },
              { edge: 'e-lb-gw', reverse: true, note: '429 + Retry-After (backend never touched)' },
              { edge: 'e-client-lb', reverse: true },
            ],
          },
        ],
      },
      explanation: `The limiter is a **middleware library inside the gateway**, not a separate network service: that saves a hop on every request (the latency budget allows only one round trip, and it goes to Redis). Counters live in a sharded, replicated Redis cluster keyed by rule and client key, so all 15 gateway instances share one bucket per client. Rules are small and change rarely, so gateways cache them in memory and refresh from a rules service backed by PostgreSQL; the rules path is off the request hot path.

Limited requests are rejected at the edge of the system, before any backend work — the cheapest possible rejection.

**Alternatives and trade-offs**:
- **Local-only limiting** (each gateway enforces limit / N): zero network cost and no shared dependency, but inaccurate when traffic is unevenly balanced or N changes during autoscaling. Excellent as the **fallback** when Redis is unavailable.
- **Separate limiter service** (gRPC): centralizes logic for many gateways written in different languages, at the cost of an extra hop and another service to keep available.
- **Local token buckets with periodic sync** (each instance takes a lease of tokens from the shared store in batches): far fewer store calls, slightly less accurate — a strong choice when store load, not latency, becomes the limit.
- **Managed gateway rate limiting** (cloud API gateways, service mesh rate-limit services): less code, less flexibility.`,
    },
    lowLevel: {
      prompt: 'Specify the token bucket algorithm precisely, the atomicity mechanism, and how the middleware behaves on errors and timeouts.',
      reference: `**Token bucket**: capacity \`burst\`, refill \`rate\` tokens per \`period\`. State (tokens, ts). On each check at time \`now\`: \`tokens = min(burst, tokens + (now − ts) × rate / period)\`, \`ts = now\`; if \`tokens ≥ cost\`, subtract and allow; else deny with \`retryAfter = (cost − tokens) × period / rate\`. A request costs 1 by default; expensive endpoints can cost more.

**Atomicity**: two gateways checking the same key concurrently must not both read 1 token and both allow. A Lua script executes atomically in Redis, so read-modify-write happens without races. Both keys for a request (per-key and per-IP) must be in the same shard to be updated in one script — use hash tags (\`rl:{ak_123}:...\`) carefully, or call the shards separately and accept two round trips in parallel. Alternative without scripting: optimistic \`WATCH/MULTI/EXEC\` — more round trips under contention.

**Clock**: use the Redis server time inside the script (\`TIME\`) or a single source; gateway clocks drift.

**Middleware**:
1. Identify key (API key from auth, client IP from the trusted proxy header — only trust \`X-Forwarded-For\` entries added by your own load balancer).
2. Match rules (precomputed lookup by tier + route).
3. Call the script with a **5 ms timeout** via context.
4. On timeout/error: apply the rule's \`failMode\`; for \`open\`, use a local in-memory token bucket at limit / instanceCount; record a metric.
5. Set headers; on deny, write 429 and stop.

**Hot keys**: a single abusive key hammers one shard. A local "deny cache" (key → deniedUntil) short-circuits repeat requests from a client already over its limit without touching Redis.`,
    },
    scalability: {
      prompt: 'How does the design behave at 10× traffic and with millions of keys? What about global limits across regions?',
      reference: `- **More requests**: shard the counter store further; keys spread by hash, so load spreads unless a few keys dominate. The local deny cache absorbs abusive hot keys.
- **Fewer store calls**: switch from per-request checks to **token leasing** — each gateway grabs, say, 10 tokens at a time for a key and spends them locally. Store calls drop up to 10×, accuracy loosens by at most (instances × lease size).
- **Many keys**: memory tracks active keys thanks to TTLs; 10× keys ≈ 40 GB — add shards.
- **Rules**: thousands of rules stay small in memory; match them with a precomputed map, not a linear scan per request.
- **Global (multi-region) limits**: options — (1) split the limit across regions statically (simple, unfair when traffic shifts), (2) per-region enforcement with asynchronous count exchange (approximate, tolerant of partitions), (3) a single global store (accurate, adds cross-region latency to every request — usually unacceptable). Most systems pick (1) or (2) and accept approximation.`,
    },
    reliability: {
      prompt: 'What happens when Redis is slow or down, when a shard fails over, or when gateways scale up and down?',
      reference: `- **Redis slow**: the 5 ms timeout caps added latency; beyond it we fail open with a local fallback limiter. Without a timeout, a slow Redis would make the entire API slow — the limiter would cause the outage it exists to prevent.
- **Redis down**: fail-open rules use local buckets at limit / N (approximate but bounded); fail-closed rules (login) deny with 503/429 — a deliberate choice to prefer security there. Alert, because limits are degraded.
- **Shard failover**: an asynchronously replicated replica may lose recent bucket updates; clients may get a few extra requests. Acceptable given the accuracy requirement.
- **Autoscaling**: shared state means scaling gateways does not change effective limits; only the fallback's N must be refreshed (read instance count from service discovery).
- **Bad rule pushed** (e.g. limit 0 for everyone): validate rules, roll them out gradually (canary gateways first), keep version history and one-click revert.
- **Retry storms**: \`Retry-After\` plus documented client backoff with jitter prevents synchronized retries after a limit resets.`,
    },
    security: {
      prompt: 'How can an attacker evade or abuse the rate limiter, and how do you prevent that?',
      reference: `- **Key spoofing**: never take the client IP from an arbitrary \`X-Forwarded-For\`; trust only entries appended by your own proxies. Limit unauthenticated traffic by IP and authenticated traffic by verified identity.
- **Distributed attacks** (many IPs): per-IP limits cannot stop a botnet; add per-account and per-route global limits, and rely on upstream DDoS protection (CDN/edge) for volumetric attacks — an application limiter is not a DDoS shield.
- **Credential stuffing**: separate strict limits for login keyed by IP **and** by target account, fail closed, and add progressive delays.
- **Cost amplification**: weight expensive endpoints (search, exports) with higher token cost.
- **Information leakage**: rate-limit headers reveal limits — fine for API keys, but avoid revealing per-account security limits on login endpoints.
- **Admin API**: rules can disable protection; require strong auth, audit logs and review.`,
    },
    cost: {
      prompt: 'What does the limiter cost to run, and how would you make it cheaper?',
      reference: `- The **counter store** is the main cost: a 4-shard replicated cluster with a few GB of memory. Memory is cheap here; the real driver is ops/s, which sets the shard count.
- **Token leasing** or a local deny cache can cut store calls several-fold, potentially halving the cluster — at the cost of accuracy.
- **Local-only limiting** costs nothing extra and may be enough when traffic is well balanced and limits are coarse; it is a legitimate choice for internal APIs.
- **Managed rate limiting** in an API gateway product trades per-request fees for zero operations; compare at your request volume.
- **Engineering cost**: a library in the gateway is a few hundred lines of Go plus tests; a separate service adds deployment and on-call cost — only worth it with many heterogeneous gateways.`,
    },
    evaluation: [
      'Compares at least two algorithms (token bucket, fixed window, sliding window log/counter) and justifies the choice by burst and accuracy needs',
      'Explains why per-instance limits fail behind a load balancer and how shared state fixes it',
      'Makes the check atomic (script or transaction) and keeps it within one round trip and a strict timeout',
      'Chooses fail-open vs fail-closed per rule with reasons and provides a local fallback',
      'Returns 429 with Retry-After and communicates limits to clients',
      'Handles key identification securely (trusted proxy headers, authenticated identity)',
      'Estimates store ops/s, memory and latency budget from stated assumptions',
    ],
    relatedLessons: [
      'b1-est-latency-throughput',
      'b1-est-back-of-envelope',
      'b4-fund-time-clocks',
      'b5-scale-rate-limiting',
      'b5-traffic-load-shedding',
      'b3-access-redis-structures',
      'b6-traffic-ingress-gateways',
      'b7-rel-resilience-patterns',
      'b7-sec-owasp-api',
      'b8-design-rate-limiter',
      'l5-rate-limiting',
      'l5-middleware-essentials',
      'l5-redis',
      'l4-mutex',
      'l4-timeouts',
    ],
    goImplementation: `Packages: \`ratelimit\` (algorithms), \`ratelimit/redisstore\`, \`gateway\` (middleware).

- **Algorithm**: \`type Bucket struct { tokens float64; last time.Time; rate float64; burst float64 }\` and \`func (b *Bucket) Allow(now time.Time, cost float64) (ok bool, retryAfter time.Duration)\` — pure, with the clock passed in, so tests are deterministic (no \`time.Sleep\`). A \`Local\` limiter wraps a \`map[string]*Bucket\` behind a \`sync.Mutex\` (or sharded mutexes) with idle eviction.
- **Interface**: \`type Limiter interface { Allow(ctx context.Context, keys []string, cost int) (Decision, error) }\` implemented by \`Local\`, \`RedisLimiter\` (runs the Lua script via a Redis client such as go-redis), and \`Fallback{Primary, Secondary Limiter}\` which applies fail mode on error.
- **Middleware**: \`func RateLimit(l Limiter, rules *Rules) func(http.Handler) http.Handler\`; \`context.WithTimeout(r.Context(), 5*time.Millisecond)\` around the store call; writes \`RateLimit-*\` and \`Retry-After\` headers.
- **Reference implementation to compare with**: \`golang.org/x/time/rate\` (token bucket for a single process).
- **Tests**: table tests for \`Allow\` with a fake clock (burst, refill, retryAfter); \`-race\` test with 100 goroutines on one key asserting at most \`burst\` allowed at t=0; httptest middleware tests for 429 + headers; a failing fake store to verify fail-open/closed.`,
  },
  // ===========================================================================
  // Notification system
  // ===========================================================================
  {
    id: 'ch-notification-system',
    title: 'Design a notification system',
    tier: 'intermediate',
    summary: 'Deliver push, email and SMS notifications for many internal services through third-party providers, with preferences, deduplication, rate limits and retries.',
    problem: `Many product teams (orders, payments, social, marketing) need to notify users. Today each team calls email and push providers directly, with duplicated retry logic, no shared opt-out handling, and users who get the same message three times.

Design a shared **notification platform**: internal services submit a notification request once; the platform decides which channels to use (mobile push, email, SMS, in-app), respects user preferences and quiet hours, deduplicates, rate-limits, delivers through third-party providers (APNs/FCM, an email provider, an SMS provider) with retries, and records delivery status.

The hard parts are not the happy path: providers are slow, rate-limited and occasionally down; requests are retried by callers; marketing campaigns create huge bursts; and a duplicate SMS costs money and trust.`,
    functional: [
      'Internal services submit a notification (user id, template, parameters, priority, optional channels) via an API',
      'Support channels: mobile push (iOS/Android), email, SMS and an in-app inbox',
      'Respect per-user, per-category channel preferences, unsubscribes and quiet hours',
      'Render templates per channel and locale',
      'Deduplicate requests carrying the same idempotency key',
      'Retry transient provider failures; record final delivery status per channel',
      'Bulk sends (campaigns) to a user segment, scheduled for a time',
      'Users can list and mark read their in-app notifications',
    ],
    nonFunctional: [
      'Transactional notifications (password reset, payment receipt) delivered to the provider within a few seconds at p99; campaigns may take minutes',
      'At-least-once delivery attempt to the provider, with deduplication so the user effectively sees each notification once',
      'Campaign bursts must not delay transactional traffic',
      'Never exceed provider rate limits; degrade by queueing, not by dropping',
      'Available even when one provider is down (queue and retry, or fail over to a secondary provider)',
      'Auditable: who sent what to whom and when',
    ],
    clarifyingQuestions: [
      { q: 'What scale are we designing for?', a: 'Assume 100 million registered users, 20 million daily active, about 5 notifications per active user per day on average, and marketing campaigns that can target 10 million users at once.' },
      { q: 'Is exactly-once delivery required?', a: 'No system can guarantee exactly-once delivery through third-party providers (a timeout does not tell you whether the provider sent the SMS). Target at-least-once attempts plus deduplication by idempotency key, which gives exactly-once *effect* in the common case and rare duplicates in the worst case. For SMS, prefer the rare duplicate over silently dropping a one-time password? Ask the product owner: for OTPs, a duplicate is acceptable; for marketing, dropping is acceptable.' },
      { q: 'Do we own the device tokens and email addresses?', a: 'Yes. The platform stores device tokens (registered by the mobile apps) and contact details, and must remove tokens the push service reports as invalid.' },
      { q: 'What priorities exist?', a: 'Two classes: transactional (high priority, small volume, latency-sensitive) and promotional (low priority, bursty, can be throttled and must respect quiet hours and unsubscribes).' },
      { q: 'How long do we keep notification history?', a: 'In-app inbox items for 90 days; delivery logs for 90 days hot, then archived to object storage for one year for audits.' },
      { q: 'Do callers need a synchronous result?', a: 'No. The API acknowledges acceptance (202) and returns a notification id; callers can query status or subscribe to a status event.' },
      { q: 'Are there regulatory constraints?', a: 'Yes: marketing email must honor unsubscribe (e.g. one-click unsubscribe headers), SMS must honor opt-out keywords, and personal data must be deletable on request. Treat these as requirements, not nice-to-haves.' },
    ],
    estimation: {
      prompt: `Estimate average and peak request rate, per-channel provider throughput, storage for notification records and the deduplication store. State every assumption.`,
      reference: `All numbers below are **assumptions** chosen for the exercise, not measurements.

### Request rate
- 20M DAU × 5 notifications/day = **100M notifications/day**.
- 100,000,000 / 86,400 s ≈ **1,160 notifications/s** average.
- Assume daily peak is 3× average for transactional traffic: ≈ **3,500/s**.
- Campaign: 10M users to be sent within 30 minutes: 10,000,000 / 1,800 s ≈ **5,600/s** extra. Combined worst case ≈ **9,000–10,000/s** of fan-out work.

### Per channel (assumed split: push 70%, email 25%, SMS 5%)
- Push: 0.70 × 100M = 70M/day ≈ 810/s average.
- Email: 25M/day ≈ 290/s average.
- SMS: 5M/day ≈ 58/s average. SMS is the smallest volume but the most expensive and usually has the tightest provider rate limit, so it gets its own queue and limiter.

### Storage
- Notification record (ids, user, template, params, channel statuses, timestamps): assume ~500 bytes.
- 100M/day × 500 B = **50 GB/day**; 90 days hot = **4.5 TB** (before indexes and replication). This is why records are partitioned by time (daily or weekly partitions dropped after 90 days) rather than deleted row by row.
- Deduplication keys: assume 64 bytes per key + overhead ≈ 100 bytes, kept 24 h: 100M × 100 B ≈ **10 GB** in Redis — fits a small replicated cluster.

### Workers
- If one push send takes ~50 ms of provider latency (assumption) and a worker keeps 100 requests in flight, one worker handles ~2,000/s; even the 10,000/s peak needs only a handful of workers. The real limit is **provider rate limits**, not our CPU — so the design must queue and throttle rather than simply add workers.`,
    },
    api: {
      prompt: `Define the internal API used by producer services, the user-facing in-app inbox API, and the device registration API. Include payloads and status codes.`,
      reference: `### Submit a notification (internal, service-to-service, authenticated with mTLS or a service token)
\`\`\`
POST /v1/notifications
Idempotency-Key: order-123-shipped
{
  "user_id": "u_42",
  "category": "order_updates",
  "priority": "transactional",
  "template": "order_shipped",
  "params": { "order_id": "123", "eta": "2026-12-28" },
  "channels": ["push", "email"],
  "send_at": null
}
→ 202 Accepted  { "notification_id": "n_8f3c", "status": "accepted" }
→ 200 OK        (same body) when the Idempotency-Key was seen before
→ 400 invalid template/params, 404 unknown user, 429 caller over its quota
\`\`\`
Returning **202** makes the asynchronous contract explicit. The idempotency key is scoped to the calling service so two teams cannot collide.

### Campaigns
\`\`\`
POST /v1/campaigns
{ "segment_id": "seg_winter_sale", "template": "winter_sale", "send_at": "2026-12-26T09:00:00Z", "respect_quiet_hours": true }
→ 202 { "campaign_id": "c_17" }
GET /v1/campaigns/c_17 → { "status": "sending", "targeted": 10000000, "sent": 4200000, "failed": 3100 }
\`\`\`

### Status
\`GET /v1/notifications/n_8f3c\` → \`{ "channels": { "push": "delivered_to_provider", "email": "retrying" } }\`. Optionally publish a \`notification.status_changed\` event for callers that need it.

### Device and preference management (user-facing, end-user auth)
\`\`\`
PUT  /v1/me/devices/{device_id}   { "platform": "ios", "token": "..." }  → 204
GET  /v1/me/preferences                                                → 200 { "order_updates": ["push","email"], "marketing": [] }
PATCH /v1/me/preferences          { "marketing": ["email"] }            → 200
GET  /v1/me/inbox?cursor=...&limit=20                                  → 200 { "items": [...], "next_cursor": "..." }
POST /v1/me/inbox/{id}/read                                            → 204
\`\`\`
**Alternative**: producers publish a \`NotificationRequested\` event to a topic instead of calling HTTP. That removes the synchronous dependency on the notification API but loses immediate validation feedback (bad template → caller learns later). A common compromise is HTTP for transactional sends and events for domain-driven triggers.`,
    },
    schema: {
      prompt: `Design the data model: notifications, per-channel deliveries, preferences, devices, templates, and deduplication. Name keys and indexes.`,
      reference: `### PostgreSQL (source of truth)
\`\`\`
templates(id PK, name, channel, locale, subject, body, version, created_at)
  UNIQUE (name, channel, locale, version)

user_preferences(user_id, category, channels text[], quiet_start time, quiet_end time, tz,
  PRIMARY KEY (user_id, category))

devices(device_id PK, user_id, platform, token, last_seen_at, invalid_at NULL)
  INDEX (user_id) WHERE invalid_at IS NULL

notifications(id PK, caller, idempotency_key, user_id, category, priority, template, params jsonb,
  created_at, send_at)
  UNIQUE (caller, idempotency_key)          -- durable dedup backstop
  INDEX (user_id, created_at DESC)           -- inbox / history
  PARTITION BY RANGE (created_at)            -- daily or weekly partitions, drop after 90 days

deliveries(notification_id, channel, status, attempts, provider, provider_msg_id, last_error, updated_at,
  PRIMARY KEY (notification_id, channel))
  INDEX (status, updated_at) WHERE status IN ('queued','retrying')  -- stuck-delivery sweeper
\`\`\`
### Redis
- \`dedup:{caller}:{key}\` → notification id, SET NX with 24 h TTL: fast-path dedup before touching PostgreSQL.
- \`rl:{provider}\` token buckets, \`ulimit:{user_id}:{category}\` per-user frequency caps (e.g. max 3 marketing pushes/day).
- \`prefs:{user_id}\` cached preferences with short TTL, invalidated on PATCH.

### Why the unique constraint *and* Redis?
Redis is fast but its keys can be lost on failover or eviction; the \`UNIQUE (caller, idempotency_key)\` constraint is the durable guarantee. Inserting the notification row and checking uniqueness in one statement (\`INSERT ... ON CONFLICT DO NOTHING RETURNING id\`) makes dedup race-free.

### Alternative
The delivery log is append-heavy and rarely updated after 24 h; at much larger scale it is a good fit for a wide-column store (partition key user_id, clustering key created_at) while preferences and templates stay relational.`,
    },
    highLevel: {
      prompt: `Sketch the architecture in the designer: how producer services submit requests, where dedup and preference checks happen, how work is queued per channel and priority, how workers call providers, and where status is recorded. Show at least one request flow.`,
      reference: {
        nodes: [
          { id: 'producers', kind: 'microservice', label: 'Producer services', x: 80, y: 300, replicas: 3 },
          { id: 'lb', kind: 'load-balancer', label: 'Internal LB', x: 230, y: 300, replicas: 2 },
          { id: 'api', kind: 'go-service', label: 'Notification API', x: 400, y: 300, replicas: 3, config: { validates: 'templates, prefs, dedup' } },
          { id: 'redis', kind: 'redis', label: 'Dedup + limits + prefs cache', x: 400, y: 110, replicas: 3 },
          { id: 'pg', kind: 'postgres', label: 'Notifications DB', x: 400, y: 490, replicas: 2, config: { partitioning: 'weekly by created_at' } },
          { id: 'kafka', kind: 'kafka', label: 'Topics per channel × priority', x: 590, y: 300, replicas: 3 },
          { id: 'wpush', kind: 'worker', label: 'Push workers', x: 760, y: 140, replicas: 4 },
          { id: 'wemail', kind: 'worker', label: 'Email workers', x: 760, y: 300, replicas: 3 },
          { id: 'wsms', kind: 'worker', label: 'SMS workers', x: 760, y: 460, replicas: 2 },
          { id: 'apns', kind: 'external-api', label: 'APNs / FCM', x: 930, y: 140 },
          { id: 'esp', kind: 'external-api', label: 'Email provider', x: 930, y: 300 },
          { id: 'smsp', kind: 'external-api', label: 'SMS provider', x: 930, y: 460 },
          { id: 'mon', kind: 'monitoring', label: 'Metrics + traces', x: 590, y: 520 },
        ],
        edges: [
          { id: 'e1', from: 'producers', to: 'lb', protocol: 'https', label: 'POST /v1/notifications' },
          { id: 'e2', from: 'lb', to: 'api', protocol: 'https' },
          { id: 'e3', from: 'api', to: 'redis', protocol: 'redis', label: 'SET NX dedup, prefs' },
          { id: 'e4', from: 'api', to: 'pg', protocol: 'sql', label: 'insert notification + deliveries' },
          { id: 'e5', from: 'api', to: 'kafka', protocol: 'kafka', async: true, label: 'enqueue per channel' },
          { id: 'e6', from: 'kafka', to: 'wpush', protocol: 'kafka', async: true },
          { id: 'e7', from: 'kafka', to: 'wemail', protocol: 'kafka', async: true },
          { id: 'e8', from: 'kafka', to: 'wsms', protocol: 'kafka', async: true },
          { id: 'e9', from: 'wpush', to: 'apns', protocol: 'https', label: 'HTTP/2 push' },
          { id: 'e10', from: 'wemail', to: 'esp', protocol: 'https' },
          { id: 'e11', from: 'wsms', to: 'smsp', protocol: 'https' },
          { id: 'e12', from: 'wpush', to: 'redis', protocol: 'redis', label: 'provider token bucket' },
          { id: 'e13', from: 'wsms', to: 'pg', protocol: 'sql', label: 'delivery status' },
          { id: 'e14', from: 'api', to: 'mon', protocol: 'otlp', async: true },
        ],
        flows: [
          {
            id: 'f1',
            name: 'Transactional push notification',
            steps: [
              { edge: 'e1', note: 'Order service submits with Idempotency-Key' },
              { edge: 'e2' },
              { edge: 'e3', note: 'SET NX dedup key; read cached preferences' },
              { edge: 'e4', note: 'Insert row; UNIQUE(caller,key) is the durable dedup' },
              { edge: 'e5', note: 'Publish to push.transactional, keyed by user_id' },
              { edge: 'e2', reverse: true, note: '202 Accepted returned before delivery' },
              { edge: 'e6' },
              { edge: 'e12', note: 'Take a token from the provider bucket' },
              { edge: 'e9', note: 'Send; retry with backoff on 429/5xx' },
            ],
          },
          {
            id: 'f2',
            name: 'SMS with status recording',
            steps: [
              { edge: 'e8', note: 'SMS worker consumes from sms.transactional' },
              { edge: 'e11', note: 'Provider accepts, returns message id' },
              { edge: 'e13', note: 'Record provider_msg_id and status' },
            ],
          },
        ],
      },
      explanation: `The API does the cheap, synchronous work (validation, dedup, preference filtering, persistence) and hands delivery to **per-channel, per-priority topics**, so a 10M-user campaign on \`push.promotional\` never sits in front of a password reset on \`push.transactional\`. Workers are scaled and rate-limited per provider; a slow SMS provider only backs up the SMS topic.

Persist-then-publish has a dual-write gap (row written, publish fails). Fix it with a **transactional outbox**: write the delivery rows and an outbox row in one transaction, and let a relay publish. Simpler alternative: a sweeper that re-enqueues deliveries stuck in \`queued\` for more than N seconds — cheaper to build, slightly slower recovery.

**Kafka vs RabbitMQ**: Kafka gives replay, per-key ordering and very high throughput, and consumer lag is a clear backpressure signal; but per-message delayed retry is awkward (you need retry topics). RabbitMQ gives per-message acks, dead-letter exchanges and priorities natively, which maps neatly onto "retry this one SMS in 30 s"; it is a strong choice at this volume (≈10k msgs/s peak is within what either can handle with suitable sizing). A managed queue (SQS/Pub/Sub) removes the operations burden at a per-message cost. Any of these is defensible if you explain retries and ordering.`,
    },
    lowLevel: {
      prompt: `Detail the delivery worker: how it consumes, renders, rate-limits, calls the provider, retries, handles invalid tokens and records status. What exactly happens when the provider times out?`,
      reference: `### Worker loop (per channel)
1. Consume a message \`{notification_id, channel, user_id, attempt}\` from the topic (consumer group; partitions keyed by user_id so one user's notifications are processed in order).
2. Load the delivery row; if status is already \`sent\` or \`cancelled\`, ack and skip (**idempotent consumer** — redeliveries are normal).
3. Re-check preferences and quiet hours (they may have changed since enqueue). Promotional + quiet hours → reschedule.
4. Render the template for the user's locale (templates cached in memory by name+version).
5. Acquire a token from the provider's bucket (Redis, shared across workers). If none, wait up to a small budget, otherwise requeue with delay — never spin.
6. Call the provider with a **timeout** and the provider's own idempotency mechanism when it has one (some email/SMS APIs accept a client reference id).
7. Classify the result:
   - success → status \`sent\`, store provider_msg_id.
   - 4xx permanent (invalid token, unsubscribed number) → status \`failed\`; for push "unregistered" responses, mark the device token invalid.
   - 429 / 5xx / timeout → transient: schedule retry with capped exponential backoff + jitter (e.g. 1 s, 2 s, 4 s … max 10 min, max 8 attempts), then dead-letter.
8. Commit the offset / ack only after the status update is durable.

### The timeout case
A timeout is ambiguous: the provider may have sent the SMS. Retrying risks a duplicate; not retrying risks a lost OTP. Mitigations: pass a provider-side idempotency reference if supported; for OTP-style messages accept the duplicate; for marketing, do not retry ambiguous failures. Make this a **per-category policy**, not a global constant.

### Retry topics vs delayed queues
With Kafka, implement delay via tiered retry topics (\`sms.retry.30s\`, \`sms.retry.5m\`) whose consumers sleep until the message's due time. With RabbitMQ, use per-message TTL + dead-letter exchange back to the main queue. Both are valid; the trade-off is operational familiarity.

### Provider failover
Keep a health score per provider (error rate over the last minute). A circuit breaker opens on sustained failure and routes email/SMS to a secondary provider if configured — at the cost of maintaining two integrations and templates that render for both.`,
    },
    scalability: {
      prompt: `How does the system handle a 10M-user campaign, growth to 10× volume, and hot users or hot categories?`,
      reference: `- **Campaign expansion is a batch job, not a request**: a campaign scheduler pages through the segment (keyset pagination over user ids) and enqueues in chunks of e.g. 1,000 onto the promotional topics. It paces itself by watching consumer lag (backpressure) instead of flooding the topic.
- **Separate topics and worker pools per priority** keep promotional bursts from consuming transactional capacity. Alternative: one topic with priority queues (RabbitMQ supports priorities); simpler topology but weaker isolation.
- **Partitioning**: topics partitioned by user_id spread load evenly; add partitions ahead of need since repartitioning changes key→partition mapping.
- **Database**: the notifications table is append-mostly; time partitioning keeps indexes small and lets retention drop whole partitions. At 10× volume, shard by user_id or move the delivery log to a wide-column store; preferences remain small and cacheable.
- **Provider limits are the real ceiling**: scaling workers past the provider's allowed rate only creates 429s. Negotiate higher limits, spread across multiple sender accounts/providers, or accept longer campaign windows.
- **Per-user frequency caps** (Redis counters with daily TTL) prevent one buggy producer from spamming a user — a scalability and trust protection at once.`,
    },
    reliability: {
      prompt: `List the failure modes (API, Redis, Kafka, PostgreSQL, providers, workers) and how the system behaves under each. Where can duplicates or losses still occur?`,
      reference: `| Failure | Behavior | Mitigation |
|---|---|---|
| API instance dies mid-request | Caller times out and retries | Idempotency key → same notification id, no duplicate |
| Redis unavailable | Fast-path dedup and rate limits lost | Fall back to the DB unique constraint for dedup; fail **closed** on per-user caps for promotional, **open** for transactional |
| Kafka partition leader fails | Short publish/consume pause | Replication factor 3, acks=all, producer retries with idempotent producer enabled |
| PostgreSQL primary fails | Submissions fail until failover | Synchronous standby or managed failover; API returns 503 with Retry-After; callers retry with same key |
| Provider down / slow | Retries pile up | Circuit breaker, backoff with jitter, secondary provider, DLQ after max attempts; alert on DLQ growth |
| Worker crashes after provider accepted, before status write | Message redelivered → **possible duplicate send** | Provider idempotency reference when available; otherwise accepted at-least-once risk |
| Poison message (template render error) | Blocks partition if retried forever | Max attempts → DLQ, alert, fix template, replay |

Observability: per-channel enqueue→sent latency histograms, consumer lag, provider error rates, DLQ depth, and an SLO such as "99% of transactional notifications handed to a provider within 10 s".

Honest summary: losses are prevented by durable persistence before ack; duplicates are minimized, not eliminated, because the provider boundary is not transactional.`,
    },
    security: {
      prompt: `What are the security and privacy risks of a notification platform, and how do you mitigate them?`,
      reference: `- **Abuse as a spam/phishing cannon**: only authenticated internal services may submit (mTLS or signed service tokens), each with a quota and an allowed set of templates/categories. Free-form message bodies from callers are not allowed for SMS/email — templates are reviewed and versioned.
- **Template injection**: parameters are escaped per channel (HTML escaping for email via html/template, length limits for SMS); never evaluate caller-supplied templates.
- **PII**: phone numbers, emails and device tokens are personal data: encrypt at rest, restrict access, redact in logs (log user ids, not addresses), support deletion requests by purging contact data and history.
- **Provider credentials**: API keys for APNs/FCM/email/SMS live in a secret manager, rotated, scoped per environment; workers get them at startup, never in images.
- **Account takeover via OTP**: rate-limit OTP sends per user and per destination number to prevent SMS pumping fraud (attackers triggering expensive SMS to premium numbers); block unusual destination countries.
- **Unsubscribe integrity**: one-click unsubscribe links carry a signed (HMAC) token so they cannot be forged to unsubscribe others, and are honored immediately.
- **Webhook spoofing**: provider delivery-receipt webhooks are verified with the provider's signature mechanism before updating status.`,
    },
    cost: {
      prompt: `Where does the money go, and which design choices change the bill the most?`,
      reference: `- **SMS dominates**: per-message SMS prices are orders of magnitude above push (often effectively free) and email. With the assumed 5M SMS/day, even small per-message prices add up fast — so channel selection logic ("push first, SMS only if push is not delivered/opened within N minutes" or "SMS only for OTP") is the biggest cost lever. Check your provider's actual price list; do not design from assumed prices.
- **Duplicates cost real money** on SMS, which is a financial argument for the dedup investment.
- **Infrastructure**: Kafka/RabbitMQ cluster, a modest PostgreSQL, a small Redis, and a few workers — small relative to SMS spend. A managed queue may be cheaper than running a broker at this volume once engineer time is counted.
- **Storage**: 4.5 TB hot (assumed) plus replicas; moving logs older than 90 days to object storage cuts storage cost substantially versus keeping them in the primary database.
- **Trade-off**: a secondary provider improves availability but adds integration, testing and template maintenance cost; justify it with the cost of an outage of password-reset emails.`,
    },
    evaluation: [
      'Separated synchronous acceptance (202 + id) from asynchronous delivery',
      'Idempotency keys with a durable uniqueness guarantee, not only a cache',
      'Priority isolation so campaigns cannot starve transactional notifications',
      'Per-provider rate limiting and retries with backoff, jitter and a dead-letter path',
      'Explained why exactly-once delivery through providers is impossible and chose per-category policies for ambiguous failures',
      'Preferences, quiet hours and unsubscribe handled, including re-checking at send time',
      'Estimates with stated assumptions that identify provider limits and SMS cost as the real constraints',
      'Security covers caller authentication, template safety, PII and SMS fraud',
    ],
    relatedLessons: [
      'b8-design-notifications',
      'b8-sd-method',
      'b4-msg-delivery-semantics',
      'b4-msg-inbox-dedup',
      'b4-dtx-outbox-cdc',
      'b4-dist-sagas-idempotency',
      'b2-api-pagination-idempotency',
      'b5-scale-queues-backpressure',
      'b5-async-kafka-rabbitmq',
      'b5-scale-rate-limiting',
      'b7-rel-resilience-patterns',
      'b7-sec-secrets',
      'l5-background-jobs',
      'l5-message-queues',
      'l5-outbox',
      'l4-worker-pool',
    ],
    goImplementation: `Build the core as a Go module with three binaries: \`cmd/api\`, \`cmd/worker\`, \`cmd/campaigns\`.

- **API**: net/http with Go 1.22+ patterns (\`POST /v1/notifications\`), an \`IdempotencyStore\` interface (Redis SET NX implementation + PostgreSQL ON CONFLICT backstop), \`PreferenceStore\` and \`Publisher\` interfaces so handlers are tested with httptest and in-memory fakes.
- **Worker**: a \`Sender\` interface per channel (\`Send(ctx, Message) (ProviderResult, error)\`) with fake providers that can be told to time out, return 429, or fail permanently. A \`Classify(err) Outcome\` function decides retry vs fail. Backoff uses an injected \`sleep func(time.Duration)\` and seeded jitter for deterministic tests. Concurrency via a bounded worker pool (\`errgroup\` with \`SetLimit\`) and \`context\` deadlines on every provider call.
- **Rate limiting**: \`golang.org/x/time/rate\` per worker for local smoothing, plus a Redis-backed token bucket (Lua script for atomic take) shared across workers.
- **Templates**: \`html/template\` for email (auto-escaping), \`text/template\` with length checks for SMS/push.
- **Tests**: table-driven tests for Classify and preference/quiet-hour logic with an injected clock; an integration test that submits the same idempotency key concurrently from 10 goroutines and asserts one row; a chaos test where the fake SMS provider fails 50% of calls and every notification still ends \`sent\` or \`dead-lettered\`.`,
  },

  // ===========================================================================
  // Chat
  // ===========================================================================
  {
    id: 'ch-chat',
    title: 'Design a chat system',
    tier: 'intermediate',
    summary: 'One-to-one and group messaging with real-time delivery over WebSockets, offline delivery, ordering per conversation, read receipts and presence.',
    problem: `Design a messaging service like a typical mobile chat app. Users send text messages (and attachments) in one-to-one and group conversations, see messages in real time when online, receive them when they come back online, and see delivery/read receipts and whether contacts are online.

The interesting problems: keeping millions of long-lived connections, routing a message to whichever server holds the recipient's connection, ordering messages within a conversation, never losing a message the server acknowledged, syncing multiple devices per user, and fanning out to large groups.`,
    functional: [
      'Send and receive one-to-one and group messages (groups up to an assumed 500 members)',
      'Real-time delivery to online recipients; offline recipients receive messages on reconnect plus a push notification',
      'Message history per conversation, paginated, synced across a user\'s devices',
      'Delivery and read receipts',
      'Presence (online / last seen) for contacts',
      'Attachments (images, files) up to an assumed 100 MB',
    ],
    nonFunctional: [
      'Low latency: assume a target of p99 < 500 ms sender-to-recipient when both are online in the same region',
      'Durability: a message acknowledged to the sender is never lost',
      'Ordering: all participants see a conversation\'s messages in the same order',
      'High availability; a gateway restart must not lose messages (clients reconnect and resync)',
      'Scales to tens of millions of concurrent connections',
      'Privacy: message content protected in transit and at rest (end-to-end encryption as a discussed option)',
    ],
    clarifyingQuestions: [
      { q: 'How many users and how active are they?', a: 'Assume 50 million DAU, each sending 40 messages per day on average, and 20% of DAU connected at peak.' },
      { q: 'Maximum group size?', a: '500 members (assumed). Very large broadcast channels (100k+ subscribers) are out of scope; they need a different fan-out design similar to a news feed.' },
      { q: 'Multiple devices per user?', a: 'Yes: phone plus desktop/web. Each device keeps its own sync position, so history sync must work per device.' },
      { q: 'How long are messages stored?', a: 'Indefinitely on the server for history sync (assumption; some products store only until delivered — that drastically changes storage).' },
      { q: 'Is end-to-end encryption required?', a: 'Discuss it. With E2EE the server stores only ciphertext and cannot search or moderate content; group key management becomes the hard part. For the core design assume TLS in transit and encryption at rest, and explain what E2EE changes.' },
      { q: 'What ordering guarantee is needed?', a: 'A single total order per conversation as assigned by the server. No global order across conversations is needed.' },
    ],
    estimation: {
      prompt: `Estimate message rate (average and peak), concurrent connections and gateway fleet size, storage per day and over five years, and bandwidth. State assumptions.`,
      reference: `All figures are **assumptions** for the exercise.

### Messages
- 50M DAU × 40 messages/day = **2 billion messages/day**.
- 2,000,000,000 / 86,400 ≈ **23,000 messages/s** average; assume peak 3× ≈ **70,000/s**.
- Group fan-out: assume 20% of messages go to groups with an average of 20 recipients. Deliveries/day = 0.8 × 2B × 1 + 0.2 × 2B × 20 = 1.6B + 8B = **9.6B deliveries/day** ≈ 111,000/s average, ≈ 330,000/s at peak. Fan-out, not ingest, sizes the delivery tier.

### Connections
- 20% of 50M online at peak = **10M concurrent WebSocket connections**.
- Assume one gateway node holds 100,000 idle-ish connections (an assumption that must be validated by load testing; Go goroutine-per-connection memory, TLS buffers and kernel socket buffers dominate). 10M / 100k = 100 nodes; with 50% headroom for failover and deploys ≈ **150 gateway nodes**.

### Storage
- Assume 300 bytes per stored message (100 B text average + ids, timestamps, metadata).
- 2B × 300 B = **600 GB/day** ≈ 219 TB/year ≈ **1.1 PB over 5 years**, before replication (×3 ≈ 3.3 PB). Attachments go to object storage and are counted separately.

### Bandwidth
- Ingress text: 70,000 msg/s × 300 B ≈ 21 MB/s at peak. Egress deliveries: 330,000/s × 300 B ≈ 100 MB/s ≈ 0.8 Gbit/s — modest. Attachments and connection keepalives, not text, dominate bandwidth.

The takeaways: the system is **connection-bound** at the gateway and **write-bound** at the message store; text bandwidth is not the problem.`,
    },
    api: {
      prompt: `Define the WebSocket protocol (frames in both directions) and the REST endpoints for history, conversations and attachments. Include how the client acknowledges and how resync after reconnect works.`,
      reference: `### WebSocket (wss://chat.example.com/v1/ws, authenticated with a short-lived access token at upgrade)
Client → server:
\`\`\`json
{ "type": "send", "client_msg_id": "c-7f1e", "conversation_id": "cv_9", "body": "hi", "attachments": [] }
{ "type": "ack", "conversation_id": "cv_9", "up_to_seq": 1042 }
{ "type": "read", "conversation_id": "cv_9", "up_to_seq": 1042 }
{ "type": "sync", "cursors": { "cv_9": 1040, "cv_12": 77 } }
{ "type": "ping" }
\`\`\`
Server → client:
\`\`\`json
{ "type": "sent", "client_msg_id": "c-7f1e", "conversation_id": "cv_9", "seq": 1043, "ts": "2026-12-23T10:00:00Z" }
{ "type": "message", "conversation_id": "cv_9", "seq": 1043, "sender": "u_1", "body": "hi", "ts": "..." }
{ "type": "receipt", "conversation_id": "cv_9", "user_id": "u_2", "kind": "read", "up_to_seq": 1043 }
{ "type": "presence", "user_id": "u_2", "status": "online" }
{ "type": "error", "client_msg_id": "c-7f1e", "code": "forbidden" }
\`\`\`
- \`client_msg_id\` makes sends **idempotent**: if the client reconnects and resends, the server returns the same \`seq\`.
- \`sent\` is only emitted after the message is durably stored — that is the durability promise.
- \`seq\` is a per-conversation sequence number; clients detect gaps and request them via \`sync\`.

### REST
\`\`\`
GET  /v1/conversations?cursor=...                       → 200 { "items": [{ "id": "cv_9", "last_seq": 1043, "unread": 2 }], "next_cursor": "..." }
POST /v1/conversations  { "members": ["u_2","u_3"], "title": "Trip" } → 201 { "id": "cv_31" }
GET  /v1/conversations/cv_9/messages?before_seq=1000&limit=50 → 200 { "messages": [...] }
POST /v1/attachments    { "content_type": "image/jpeg", "size": 2400000 } → 201 { "attachment_id": "a_5", "upload_url": "<presigned PUT>", "expires_in": 900 }
\`\`\`
**Alternatives**: long polling or Server-Sent Events + POST work where WebSockets are blocked, at higher latency/overhead; MQTT is used by some mobile messengers for its small overhead on constrained networks.`,
    },
    schema: {
      prompt: `Model conversations, members, messages, per-device sync state and receipts. Which store and which partition/clustering keys? Discuss a wide-column alternative.`,
      reference: `### Access patterns drive the model
1. Append a message to a conversation and assign the next seq.
2. Read the latest N messages of a conversation, or messages after seq X (sync).
3. List a user's conversations ordered by last activity.

### Messages — wide-column store (one common choice)
\`\`\`
messages
  partition key: (conversation_id, bucket)      -- bucket = seq / 10000, bounds partition size
  clustering key: seq DESC
  columns: sender_id, body, attachments, created_at, client_msg_id
\`\`\`
All reads are "one partition, range by seq" — exactly what wide-column stores (Cassandra-style, Bigtable-style) do well, and writes are append-only, which suits LSM-tree storage. Bucketing prevents one very old, busy group from creating an unbounded partition.

### Alternative — sharded PostgreSQL
\`\`\`
messages(conversation_id, seq, sender_id, body, client_msg_id, created_at,
  PRIMARY KEY (conversation_id, seq),
  UNIQUE (conversation_id, sender_id, client_msg_id))   -- idempotent sends
shard = hash(conversation_id) mod N_shards
\`\`\`
Gives transactions (seq assignment + insert in one statement), constraints and familiar tooling; resharding at petabyte scale is the main cost. A reasonable path: PostgreSQL until the numbers force a move, with conversation_id as the shard key from day one.

### Other tables (relational, smaller)
\`\`\`
conversations(id PK, kind 'direct'|'group', title, created_at, last_seq, last_activity_at)
members(conversation_id, user_id, role, joined_at, PRIMARY KEY (conversation_id, user_id))
user_conversations(user_id, last_activity_at, conversation_id, PRIMARY KEY (user_id, conversation_id))
  INDEX (user_id, last_activity_at DESC)               -- inbox list
device_cursors(user_id, device_id, conversation_id, delivered_seq, read_seq,
  PRIMARY KEY (user_id, device_id, conversation_id))
\`\`\`
### Redis (ephemeral)
- \`conn:{user_id}\` → set of {gateway_id, device_id} with TTL refreshed by heartbeats (routing table).
- \`presence:{user_id}\` → last_seen timestamp.

**Seq assignment**: per-conversation counter. In PostgreSQL, \`UPDATE conversations SET last_seq = last_seq + 1 ... RETURNING last_seq\` in the same transaction as the insert (row lock serializes writers to one conversation, which is fine — a conversation has low write concurrency). In a wide-column store, route all writes of a conversation to one message-service owner (consistent hashing) that assigns seq in memory and persists it.`,
    },
    highLevel: {
      prompt: `Draw the architecture: how clients connect, how a gateway forwards a message, where it is persisted and ordered, how it reaches the recipient's gateway (or push notification if offline), and where attachments go. Show the send flow.`,
      reference: {
        nodes: [
          { id: 'client', kind: 'client', label: 'Mobile / web clients', x: 70, y: 300 },
          { id: 'lb', kind: 'load-balancer', label: 'L4 LB (WebSocket)', x: 210, y: 300, replicas: 2 },
          { id: 'gw', kind: 'go-service', label: 'Chat gateways', x: 370, y: 300, replicas: 150, config: { conns_per_node: 100000 } },
          { id: 'redis', kind: 'redis', label: 'Connection routing + presence', x: 370, y: 100, replicas: 3 },
          { id: 'msg', kind: 'microservice', label: 'Message service', x: 540, y: 300, replicas: 6, config: { owns: 'seq per conversation' } },
          { id: 'store', kind: 'postgres', label: 'Message store (sharded)', x: 540, y: 500, replicas: 3, config: { shard_key: 'conversation_id' } },
          { id: 'kafka', kind: 'kafka', label: 'Message log (key = conversation)', x: 710, y: 300, replicas: 3 },
          { id: 'fanout', kind: 'worker', label: 'Delivery / fan-out workers', x: 870, y: 300, replicas: 6 },
          { id: 'push', kind: 'external-api', label: 'APNs / FCM', x: 870, y: 100 },
          { id: 'obj', kind: 'object-storage', label: 'Attachments', x: 210, y: 500 },
          { id: 'mon', kind: 'monitoring', label: 'Metrics + traces', x: 710, y: 520 },
        ],
        edges: [
          { id: 'e1', from: 'client', to: 'lb', protocol: 'websocket', label: 'wss' },
          { id: 'e2', from: 'lb', to: 'gw', protocol: 'websocket' },
          { id: 'e3', from: 'gw', to: 'redis', protocol: 'redis', label: 'register conn, presence' },
          { id: 'e4', from: 'gw', to: 'msg', protocol: 'grpc', label: 'Send(conv, client_msg_id)' },
          { id: 'e5', from: 'msg', to: 'store', protocol: 'sql', label: 'assign seq + insert' },
          { id: 'e6', from: 'msg', to: 'kafka', protocol: 'kafka', async: true, label: 'MessageStored' },
          { id: 'e7', from: 'kafka', to: 'fanout', protocol: 'kafka', async: true },
          { id: 'e8', from: 'fanout', to: 'redis', protocol: 'redis', label: 'lookup recipients\' gateways' },
          { id: 'e9', from: 'fanout', to: 'gw', protocol: 'grpc', label: 'Deliver(user, msg)' },
          { id: 'e10', from: 'fanout', to: 'push', protocol: 'https', label: 'offline → push' },
          { id: 'e11', from: 'client', to: 'obj', protocol: 's3', label: 'presigned PUT/GET' },
          { id: 'e12', from: 'msg', to: 'mon', protocol: 'otlp', async: true },
        ],
        flows: [
          {
            id: 'f1',
            name: 'Send a message to an online recipient',
            steps: [
              { edge: 'e1', note: 'send frame with client_msg_id' },
              { edge: 'e2' },
              { edge: 'e4', note: 'Gateway forwards to the message service' },
              { edge: 'e5', note: 'seq assigned, row committed (durable)' },
              { edge: 'e4', reverse: true, note: 'seq returned' },
              { edge: 'e2', reverse: true, note: '"sent" ack to sender' },
              { edge: 'e6', note: 'Event published after commit (outbox)' },
              { edge: 'e7' },
              { edge: 'e8', note: 'Recipient connected on gateway gw-17' },
              { edge: 'e9', note: 'gw-17 pushes "message" frame over the recipient\'s socket' },
            ],
          },
          {
            id: 'f2',
            name: 'Recipient offline',
            steps: [
              { edge: 'e7' },
              { edge: 'e8', note: 'No live connection found' },
              { edge: 'e10', note: 'Push notification; message waits in the store for sync' },
            ],
          },
        ],
      },
      explanation: `Gateways are **stateful only in connections**: they terminate WebSockets, authenticate, and forward. All durable state lives in the message store, so a gateway crash just means clients reconnect (to any gateway) and resync from their cursors. The **message service** is the single place that orders a conversation (assigns seq) and confirms durability before the sender sees "sent".

Delivery is asynchronous through a partitioned log keyed by conversation_id, which preserves per-conversation order for the fan-out workers and lets them scale independently of ingestion. The routing table in Redis maps user → gateway; it is a cache of soft state that heartbeats rebuild, so losing it degrades to "push + resync", not to message loss.

**Alternatives**: (1) Gateways forward directly to recipients' gateways via a pub/sub channel per user (Redis pub/sub or NATS) — lower latency and fewer hops, but pub/sub is fire-and-forget, so correctness relies on resync from the store. (2) Skip the log: the message service calls gateways directly — simpler but couples ingest latency to fan-out and makes large groups slow. (3) A single all-in-one Erlang/Go "chat server" per user shard — fewer moving parts, harder to scale unevenly loaded components.`,
    },
    lowLevel: {
      prompt: `Detail the gateway's connection handling and the exact send/deliver/ack protocol. How are ordering, duplicates and gaps handled? How does multi-device sync work?`,
      reference: `### Gateway (Go)
- One goroutine reads, one goroutine writes per connection; the writer drains a **bounded** per-connection outbound channel. If a slow client fills it, the gateway closes the connection (the client will resync) rather than buffering unboundedly — backpressure at the edge.
- Heartbeats: client ping every ~30 s; the gateway refreshes \`conn:{user}\` TTL (e.g. 90 s). Missing heartbeats → connection closed, routing entry expires.
- On connect: authenticate the token, register \`{gateway_id, device_id}\`, send \`presence online\` (debounced), then the client sends \`sync\` with its per-conversation cursors.

### Send path
1. Gateway → message service \`Send(conv, sender, client_msg_id, body)\` with a deadline.
2. Message service checks membership, then in one transaction: increments conversation.last_seq, inserts the message with \`UNIQUE (conversation_id, sender_id, client_msg_id)\`. A duplicate client_msg_id returns the existing seq (**idempotent retry**).
3. Writes an outbox row in the same transaction; a relay publishes \`MessageStored{conv, seq}\` to the log.
4. Returns seq → gateway sends \`sent\` to the sender's device, and the sender's *other* devices receive it through normal fan-out.

### Deliver path
- Fan-out worker loads members (cached), looks up each member's live connections, calls \`Deliver\` on those gateways. Delivery to a gateway is best-effort; **the store is the source of truth**.
- Each device acks with \`up_to_seq\`; the server stores \`device_cursors.delivered_seq\`. Receipts are batched (ack up to seq, not per message) to keep write volume down.

### Ordering and gaps
- Clients render by seq. If a device receives seq 1045 while its cursor is 1043, it requests 1044 via \`sync\`. Duplicates (same seq twice) are dropped by the client.
- Ordering is per conversation only; across conversations the client sorts by last activity.

### Offline
- If no live connection, enqueue a push notification (collapsed per conversation so a burst of 50 messages yields one notification). On reconnect, \`sync\` pulls everything after each cursor, paginated.`,
    },
    scalability: {
      prompt: `How do you scale connections, message writes, fan-out for groups, and presence? What happens with a very active group?`,
      reference: `- **Connections**: gateways scale horizontally behind L4 load balancers; spread reconnect storms with randomized client backoff (a gateway deploy otherwise drops 100k sockets that all reconnect in the same second). Drain gateways during deploys by telling clients to reconnect gradually.
- **Writes**: shard the message store by conversation_id. Seq assignment serializes writes *within* one conversation, which is acceptable because a single conversation's write rate is small; it would not be acceptable for a 100k-member broadcast channel.
- **Fan-out**: cost ∝ group size × online members. For 500-member groups, fan-out workers batch deliveries per gateway (one RPC per gateway carrying many recipients). For much larger channels switch to **fan-out on read**: clients pull new messages when they open the channel, and only a "channel has updates" hint is pushed.
- **Presence**: naive presence broadcasts every status change to every contact (N × contacts messages). Mitigate with debouncing, only sending presence for conversations currently open on screen, and lazy "last seen" fetched on demand.
- **Hot conversation**: a very active group lands on one store shard and one log partition; that is usually fine (it is still small), but monitor per-partition lag; split a pathological channel into its own partition if needed.
- **Multi-region**: home each conversation in one region (where most members are) to keep ordering simple; cross-region users connect locally and their gateway forwards to the home region — higher latency for them, but no cross-region consensus on seq.`,
    },
    reliability: {
      prompt: `Walk through failures: gateway crash, message service crash mid-send, store shard failover, log unavailability, Redis loss, network flaps on mobile. Where could a message be lost or duplicated?`,
      reference: `- **Gateway crash**: sockets drop; clients reconnect with backoff to another gateway and \`sync\` from their cursors. No acknowledged message is lost because "sent" was only emitted after the store commit.
- **Message service crash after commit, before reply**: sender times out and resends with the same client_msg_id → unique constraint returns the existing seq → no duplicate.
- **Crash before commit**: nothing stored; the client never got "sent", shows a retry indicator, resends. No loss.
- **Store shard failover**: writes to that shard fail for the failover window; gateways return \`error: retry\`; clients retry. Use synchronous replication to at least one replica if "acknowledged means durable" must survive the loss of the primary's disk.
- **Log unavailable**: outbox rows accumulate; delivery is delayed but not lost; clients still get messages via sync on next open. Alert on outbox age.
- **Redis routing loss**: deliveries fall back to push notifications until gateways re-register (they re-register on heartbeat). Degraded latency, no loss.
- **Flaky mobile networks**: idempotent sends + seq-based sync make retries safe; the client keeps unsent messages in a local outbox.

Remaining risk: push notifications are best-effort and can be dropped by the OS/provider; correctness never depends on them.`,
    },
    security: {
      prompt: `How do you authenticate connections, authorize conversation access, protect content, and limit abuse? What changes with end-to-end encryption?`,
      reference: `- **Authentication**: short-lived access token checked at WebSocket upgrade; tokens expire, so long-lived sockets must re-authenticate or be closed when the token expires/revoked (push a revocation event to gateways). Validate the Origin header for browser clients to prevent cross-site WebSocket hijacking.
- **Authorization**: every send and history read checks membership of the conversation server-side (classic BOLA risk: \`GET /v1/conversations/{id}/messages\` for someone else's id). Never trust a conversation id from the client without the check.
- **Transport and storage**: TLS for all client and internal hops (mTLS between gateways and services); encryption at rest for the store and attachments; attachments served via short-lived presigned URLs after an authorization check.
- **Abuse**: per-user send rate limits, per-new-account limits, attachment size and type validation, malware scanning of uploads, report/block features.
- **End-to-end encryption** (Signal-protocol style): the server sees only ciphertext and metadata. Consequences: no server-side search or content moderation, multi-device requires per-device keys, group messages require per-member key distribution, and history sync to a new device needs a key backup design. It is a large product decision, not a toggle.
- **Metadata**: even with E2EE, who-talks-to-whom is sensitive; restrict and audit access, minimize retention of logs.`,
    },
    cost: {
      prompt: `What dominates cost and how would you reduce it?`,
      reference: `- **Storage** grows forever under the "keep history indefinitely" assumption: ~600 GB/day assumed raw, ×3 replication. Levers: compression (text compresses well), tiering old messages to cheaper storage, and product retention limits. A policy of "delete after delivery" (some messengers do this) changes the cost profile completely — ask.
- **Gateway fleet**: 150 assumed nodes mostly hold idle connections; memory per connection is the cost driver. Tune buffer sizes, avoid per-connection goroutines that are not needed, and measure — doubling connections per node halves this fleet.
- **Attachments**: object storage + CDN egress usually cost more than all the text; deduplicate identical uploads by content hash, generate thumbnails, and expire unused media in groups.
- **Push notifications**: provider pushes are typically free of per-message charges, but collapsing notifications reduces device and battery cost and user annoyance.
- **Trade-off**: running a wide-column cluster yourself vs a managed one vs sharded PostgreSQL — the managed option trades a higher bill for fewer on-call hours; pick based on team skills.`,
    },
    evaluation: [
      'Identified the system as connection-bound (gateways) and write/fan-out bound, with numbers',
      'Durability promise defined: "sent" only after a durable commit',
      'Per-conversation sequence numbers for ordering, gap detection and resync',
      'Idempotent sends via client message ids',
      'Routing table for user → gateway treated as soft state; store is the source of truth',
      'Offline delivery via push plus sync, without depending on push for correctness',
      'Group fan-out strategy and a stated limit where fan-out on read takes over',
      'Membership authorization on every read/write; E2EE trade-offs discussed',
    ],
    relatedLessons: [
      'b8-design-chat',
      'b8-sd-method',
      'b1-web-http',
      'b1-net-tcp-udp',
      'b2-arch-api-design',
      'b4-msg-ordering-partitions',
      'b4-msg-delivery-semantics',
      'b4-dtx-outbox-cdc',
      'b4-repl-consistent-hashing',
      'b3-nosql-families',
      'b3-db-replication-sharding',
      'b5-scale-queues-backpressure',
      'b5-scale-load-balancing',
      'b7-sec-owasp-api',
      'l5-websockets',
      'l5-websocket-hub',
      'l4-select-basics',
    ],
    goImplementation: `Gateway: \`net/http\` server upgrading to WebSocket (e.g. github.com/coder/websocket or github.com/gorilla/websocket — the standard library has no WebSocket server). Per connection: a \`Conn\` struct with a reader goroutine, a writer goroutine and a bounded \`chan Frame\` (e.g. 256); a \`Hub\` mapping userID → set of *Conn protected by a mutex or owned by a single goroutine (see l5-websocket-hub). Close slow consumers when \`select { case c.out <- f: default: close }\` hits the default.

Message service: gRPC (\`google.golang.org/grpc\`) \`Send\` RPC; a \`Store\` interface with \`Append(ctx, conv, sender, clientMsgID, body) (seq int64, dup bool, err error)\` implemented on PostgreSQL with a transaction (\`UPDATE ... RETURNING last_seq\` + INSERT ... ON CONFLICT) and an in-memory fake for tests.

Tests: a deterministic test that sends 1,000 messages from 10 goroutines to one conversation and asserts seqs are 1..1000 with no gaps; an idempotency test that calls Append twice with the same client id; a gateway test with \`httptest.NewServer\` and two WebSocket clients verifying real-time delivery and that a reconnecting client receives missed messages via sync; a slow-consumer test asserting the gateway disconnects rather than growing memory.`,
  },

  // ===========================================================================
  // News feed
  // ===========================================================================
  {
    id: 'ch-news-feed',
    title: 'Design a news feed',
    tier: 'intermediate',
    summary: 'A home timeline built from the posts of accounts a user follows: fan-out on write vs read, the high-follower problem, ranking, caching and pagination.',
    problem: `Design the home feed of a social network. Users follow other users; when a user opens the app they see recent posts from the accounts they follow, newest (or best-ranked) first, and can scroll back in time. Users publish text posts with optional images.

The central question is **when** to do the work of assembling a feed: when a post is written (push it into every follower's timeline) or when a feed is read (pull from every followee and merge). Accounts with millions of followers make either extreme painful.`,
    functional: [
      'Publish a post (text up to an assumed 500 characters, optional images)',
      'Follow and unfollow accounts',
      'Read the home feed: posts from followed accounts, newest first, with infinite scroll',
      'Optionally rank the feed (relevance) instead of pure chronological order',
      'Likes and comment counts displayed on posts',
      'Deleted posts and posts from unfollowed or blocked accounts disappear from feeds',
    ],
    nonFunctional: [
      'Feed read latency: assume p99 < 300 ms for the first page',
      'Read-heavy: reads vastly outnumber posts',
      'Eventual consistency is acceptable: a new post may take a few seconds to appear in followers\' feeds',
      'Highly available reads; a degraded feed (stale or unranked) is better than an error',
      'Handles accounts with tens of millions of followers',
    ],
    clarifyingQuestions: [
      { q: 'How many users and how active?', a: 'Assume 100M DAU; each opens the feed 10 times a day; 10% of DAU post once a day; average 200 follows per user; a few thousand accounts have more than 1M followers.' },
      { q: 'Chronological or ranked?', a: 'Start chronological; design so a ranking stage can be inserted later. Ranking changes what is precomputed (candidates instead of final order).' },
      { q: 'How far back can users scroll?', a: 'Assume the precomputed timeline holds the latest ~500 entries per user; older content is served by a slower fallback path or not at all.' },
      { q: 'How quickly must a new post appear?', a: 'Within a few seconds for most followers is fine; strict real-time is not required.' },
      { q: 'Do we show media?', a: 'Yes: images are uploaded to object storage and served via a CDN; the feed carries only URLs.' },
      { q: 'What about inactive users?', a: 'Users inactive for 30+ days (assumption) need not have precomputed timelines; build theirs on their next visit.' },
    ],
    estimation: {
      prompt: `Estimate feed reads/s, posts/s, fan-out writes/s, timeline cache size and post storage. Show the arithmetic and assumptions.`,
      reference: `All numbers are **assumptions** for the exercise.

### Reads
- 100M DAU × 10 feed loads/day = **1B feed reads/day** ≈ 1,000,000,000 / 86,400 ≈ **11,600 reads/s** average; assume peak 2.5× ≈ **29,000 reads/s**.

### Writes
- 10% × 100M = **10M posts/day** ≈ 116 posts/s average; peak ≈ 350/s.
- Fan-out on write: 10M posts × 200 average followers = **2B timeline inserts/day** ≈ 23,000/s average, ~70,000/s at peak. (The average hides the tail: one post by a 50M-follower account alone is 50M inserts.)

### Timeline cache
- Store the latest 500 post ids per user: 500 × 8 bytes = 4 KB; assume ~2× overhead in a sorted-set structure ≈ **8 KB per user**.
- Only active users (assume 150M over 30 days): 150M × 8 KB = **1.2 TB** of cache. With an assumed ~64 GB usable per cache node: 1,200 / 64 ≈ 19 nodes, plus replicas ≈ **40 nodes**. Large but feasible; this is why inactive users are excluded.

### Posts
- 10M posts/day × ~1 KB (text + metadata) = **10 GB/day** ≈ 3.65 TB/year of post rows — modest. Images, at an assumed 200 KB average for 30% of posts: 10M × 0.3 × 200 KB = **600 GB/day** in object storage, served mostly from the CDN.

### Conclusion
Reads are ~100× posts, so precomputing timelines (fan-out on write) pays off — except for very high-follower accounts, where 50M writes per post are wasteful when most of those followers will not open the app before the post is stale.`,
    },
    api: {
      prompt: `Define endpoints for publishing, following and reading the feed, with pagination. What does a feed item contain?`,
      reference: `\`\`\`
POST /v1/posts
Idempotency-Key: 6c1e...
{ "text": "Shipped it!", "media_ids": ["m_33"] }
→ 201 Created  Location: /v1/posts/p_901  { "id": "p_901", "created_at": "2026-12-23T10:00:00Z" }

DELETE /v1/posts/p_901                       → 204

PUT    /v1/users/me/following/u_77           → 204   (idempotent follow)
DELETE /v1/users/me/following/u_77           → 204

GET /v1/feed?limit=20&cursor=eyJ0cyI6...     → 200
{
  "items": [
    { "post_id": "p_901", "author": { "id": "u_77", "name": "Ada", "avatar_url": "https://cdn.../a.jpg" },
      "text": "Shipped it!", "media": [{ "url": "https://cdn.../m_33.jpg", "w": 1080, "h": 720 }],
      "like_count": 12, "comment_count": 3, "liked_by_me": false, "created_at": "..." }
  ],
  "next_cursor": "eyJ0cyI6MTczNTAwMDAwMCwiaWQiOiJwXzg4OCJ9"
}
\`\`\`
- **Cursor pagination** (opaque, encoding the last item's (timestamp, post_id)) is stable while new posts arrive; offset pagination would skip or repeat items as the head of the feed moves.
- \`PUT\`/\`DELETE\` on a following resource are naturally idempotent; post creation uses an Idempotency-Key so a retried POST does not double-post.
- Media are uploaded first (\`POST /v1/media\` → presigned upload URL), then referenced by id.
- **Alternative**: GraphQL lets clients pick fields per screen and reduces over-fetching, at the cost of harder caching and query-cost limits; a resource API is simpler to cache at the edge.`,
    },
    schema: {
      prompt: `Model posts, the follow graph, timelines and counters. Which data lives in a relational store and which in a cache? Index the queries you need.`,
      reference: `### PostgreSQL (sharded by author for posts, by user for follows)
\`\`\`
posts(id PK (time-ordered, e.g. Snowflake-style), author_id, text, media jsonb, created_at, deleted_at NULL)
  INDEX (author_id, created_at DESC)        -- "posts by author" for pull path and profile pages

follows(follower_id, followee_id, created_at, PRIMARY KEY (follower_id, followee_id))
  INDEX (followee_id, follower_id)          -- "who follows X" for fan-out

users(id PK, name, avatar_url, follower_count, is_high_fanout bool)
\`\`\`
The follow edge is stored and indexed in both directions because fan-out needs followers-of-X while the pull path needs followees-of-Y. At very large scale the graph often moves into a dedicated service or store sharded by user id, with both directions materialized.

### Timeline cache (Redis sorted sets)
\`\`\`
timeline:{user_id}  ZSET  member = post_id, score = created_at (ms)   -- trimmed to 500 entries
\`\`\`
ZADD on fan-out, ZREMRANGEBYRANK to trim, ZREVRANGEBYSCORE with the cursor's score for pagination.

### Counters
\`post_stats(post_id PK, like_count, comment_count)\` updated asynchronously (aggregate like events in batches) to avoid one hot row per viral post; or Redis INCR with periodic flush.

### Post cache
\`post:{id}\` hash of the hydrated post, read-through, so feed hydration is a multi-get of ~20 keys.

**Alternative**: store timelines in a wide-column store (partition key user_id, clustering key created_at DESC) instead of Redis: durable and cheaper per GB, slower than memory. A common hybrid is Redis for active users, rebuilt from the database on a miss.`,
    },
    highLevel: {
      prompt: `Draw the read path (fetch timeline ids, hydrate posts) and the write path (publish, fan out). Show where high-follower accounts are handled differently.`,
      reference: {
        nodes: [
          { id: 'client', kind: 'client', label: 'Mobile / web app', x: 70, y: 300 },
          { id: 'cdn', kind: 'cdn', label: 'CDN (images)', x: 220, y: 100, replicas: 2 },
          { id: 'obj', kind: 'object-storage', label: 'Media bucket', x: 400, y: 100 },
          { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 220, y: 300, replicas: 2 },
          { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 360, y: 300, replicas: 2, config: { auth: 'token', ratelimit: true } },
          { id: 'feed', kind: 'go-service', label: 'Feed service', x: 520, y: 200, replicas: 6 },
          { id: 'post', kind: 'go-service', label: 'Post service', x: 520, y: 420, replicas: 4 },
          { id: 'redis', kind: 'redis', label: 'Timeline + post cache', x: 700, y: 140, replicas: 6, config: { structure: 'ZSET per user' } },
          { id: 'kafka', kind: 'kafka', label: 'post-created events', x: 700, y: 330, replicas: 3 },
          { id: 'pg', kind: 'postgres', label: 'Posts + follows (sharded)', x: 700, y: 510, replicas: 3 },
          { id: 'fanout', kind: 'worker', label: 'Fan-out workers', x: 880, y: 330, replicas: 8 },
          { id: 'mon', kind: 'monitoring', label: 'Metrics + traces', x: 880, y: 520 },
        ],
        edges: [
          { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
          { id: 'e2', from: 'lb', to: 'gw', protocol: 'https' },
          { id: 'e3', from: 'gw', to: 'feed', protocol: 'grpc', label: 'GetFeed' },
          { id: 'e4', from: 'gw', to: 'post', protocol: 'grpc', label: 'CreatePost' },
          { id: 'e5', from: 'feed', to: 'redis', protocol: 'redis', label: 'ZREVRANGE + MGET posts' },
          { id: 'e6', from: 'feed', to: 'pg', protocol: 'sql', label: 'pull high-follower authors / cache miss' },
          { id: 'e7', from: 'post', to: 'pg', protocol: 'sql', label: 'insert post + outbox' },
          { id: 'e8', from: 'post', to: 'kafka', protocol: 'kafka', async: true, label: 'PostCreated' },
          { id: 'e9', from: 'kafka', to: 'fanout', protocol: 'kafka', async: true },
          { id: 'e10', from: 'fanout', to: 'pg', protocol: 'sql', label: 'page followers' },
          { id: 'e11', from: 'fanout', to: 'redis', protocol: 'redis', label: 'ZADD to follower timelines' },
          { id: 'e12', from: 'client', to: 'cdn', protocol: 'https', label: 'images' },
          { id: 'e13', from: 'cdn', to: 'obj', protocol: 'https', label: 'origin fetch on miss' },
          { id: 'e14', from: 'feed', to: 'mon', protocol: 'otlp', async: true },
        ],
        flows: [
          {
            id: 'f1',
            name: 'Read the home feed',
            steps: [
              { edge: 'e1' },
              { edge: 'e2' },
              { edge: 'e3' },
              { edge: 'e5', note: 'Precomputed ids from timeline ZSET, then multi-get post bodies' },
              { edge: 'e6', note: 'Merge in recent posts of followed high-follower accounts (pull)' },
              { edge: 'e3', reverse: true },
              { edge: 'e1', reverse: true, note: 'JSON with CDN image URLs' },
              { edge: 'e12', note: 'Images load from the CDN' },
            ],
          },
          {
            id: 'f2',
            name: 'Publish a post (normal account)',
            steps: [
              { edge: 'e1' },
              { edge: 'e2' },
              { edge: 'e4' },
              { edge: 'e7', note: 'Post + outbox row in one transaction' },
              { edge: 'e8', note: 'Relay publishes PostCreated' },
              { edge: 'e9' },
              { edge: 'e10', note: 'Page through followers (active only)' },
              { edge: 'e11', note: 'ZADD + trim each follower timeline' },
            ],
          },
        ],
      },
      explanation: `This is the **hybrid** model. Normal accounts use **fan-out on write**: the cost is paid once per post, and reads are a cheap cache lookup — the right trade for a 100:1 read/write ratio. Accounts above a follower threshold (e.g. 100k, a tunable assumption) are flagged \`is_high_fanout\` and **not** fanned out; instead the feed service pulls their recent posts at read time and merges them in (a k-way merge of a few sorted lists).

Alternatives and when they fit:
- **Pure fan-out on read** (query followees' recent posts at read time): simple writes, always fresh, no giant cache — fits small networks or low read volume; at 29k reads/s × 200 followees it becomes 5.8M index lookups/s, which is why it struggles at this scale.
- **Pure fan-out on write**: fastest reads, but a 50M-follower post triggers 50M cache writes and delays everyone else's fan-out.
- The follower threshold and "only fan out to users active in the last N days" are the two knobs that keep the hybrid affordable.

Writes go through an **outbox** so a post is never stored without its fan-out event. Fan-out is asynchronous, so followers see a new post after seconds — acceptable per the requirements.`,
    },
    lowLevel: {
      prompt: `Detail the fan-out worker and the feed read algorithm, including pagination with merged sources, deletes and unfollows, and where ranking would plug in.`,
      reference: `### Fan-out worker
1. Consume \`PostCreated{post_id, author_id, created_at}\` (partitioned by author_id).
2. If author is high-fanout → skip (pull path handles it).
3. Page through \`follows\` where followee_id = author (keyset pagination by follower_id, 5,000 at a time). Filter to active followers (last-seen within 30 days, from a cache/bitmap).
4. Pipeline ZADD timeline:{follower} score=created_at member=post_id, then ZREMRANGEBYRANK to keep 500 entries. ZADD is idempotent for the same member/score, so a redelivered event is harmless.
5. Commit the offset after the batch. Large fan-outs checkpoint progress so a crash resumes mid-list instead of restarting.

### Feed read
1. Read up to \`limit + k\` ids from timeline:{user} with score < cursor.ts (or tie-broken by id).
2. Fetch the user's followed high-fanout authors (cached list, usually small) and their latest posts with created_at < cursor.ts from a per-author recent-posts cache.
3. **K-way merge** by (created_at, post_id) descending using a heap; take \`limit\` items.
4. Hydrate posts with a multi-get from the post cache (read-through to PostgreSQL), drop deleted posts and authors the user blocked or unfollowed (filtering at read time is cheap and covers races).
5. Return items and \`next_cursor\` = (created_at, post_id) of the last item.

### Deletes and unfollows
- Delete: mark deleted_at; read-time filtering hides it immediately; an async job removes it from timelines (optional — trimming will evict it eventually).
- Unfollow: read-time filter by the current follow set (or a small "recently unfollowed" set), plus an async cleanup of the timeline.

### Cache miss / cold user
Rebuild the timeline by pulling recent posts from each followee (the fan-out-on-read path), write it to the cache, and serve. This also bounds the damage of losing a Redis shard.

### Ranking (later)
Replace step 3 with: gather a few hundred candidates (same sources), score them with a ranking service (features: recency, affinity with author, engagement), and cache the ranked page per session so pagination is stable.`,
    },
    scalability: {
      prompt: `How does the design scale to 10× users and posts? What are the hot spots (celebrity posts, viral posts, cache) and how do you handle them?`,
      reference: `- **Timeline cache** is the biggest component: shard Redis by user_id (cluster mode) and keep timelines only for active users; trim length is a direct cost knob (500 → 300 entries cuts memory ~40%).
- **Fan-out throughput**: scale workers horizontally by topic partitions; separate topics/worker pools by author size tier so a 90k-follower author does not delay the rest. Watch consumer lag as the backpressure signal; fan-out delay is the user-visible metric ("time to appear in feed").
- **Celebrity reads**: the pull path reads the same celebrity's recent posts for millions of feeds — cache each high-fanout author's recent posts in memory on each feed instance (short TTL) so this is a local lookup, not a Redis hot key.
- **Viral post counters**: one post receiving likes at very high rates creates a hot row/key. Batch increments (aggregate in the like service, flush every second) or shard the counter across N keys and sum on read.
- **Database**: posts sharded by author_id (author's posts together for the pull path and profile page); follows stored twice, sharded by follower and by followee. Read replicas serve hydration misses.
- **Media**: offloaded to object storage + CDN; the feed API never proxies image bytes.`,
    },
    reliability: {
      prompt: `What happens when Redis nodes fail, fan-out lags, the post database is unavailable, or events are duplicated? How does the feed degrade?`,
      reference: `- **Redis timeline shard lost**: affected users get timelines rebuilt on demand from the database (slower first load, higher DB load). Protect the DB with request coalescing and a concurrency limit on rebuilds; replicas in the Redis cluster make this rare.
- **Fan-out lag** (broker or worker trouble): new posts appear late; reads still succeed. Alert on lag; consider falling back to pull for authors whose events are older than a threshold.
- **Duplicate events**: ZADD with the same member is idempotent — duplicates are harmless by construction.
- **Post DB unavailable**: publishing fails (return 503, client retries with the same Idempotency-Key); reading still works from cache with hydration from the post cache, so the feed degrades to "slightly stale, no new posts".
- **Ranking service down**: fall back to chronological order — a graceful degradation path that should be tested.
- **Feed service overload**: shed load by serving cached first pages, reducing page size, or skipping the celebrity merge, before returning errors.

The guiding principle: the feed is a **derived view**; the source of truth is posts + follows, so any cache can be rebuilt and an eventually-consistent, slightly stale feed is acceptable by requirement.`,
    },
    security: {
      prompt: `What privacy and abuse issues matter for a feed, and where are they enforced?`,
      reference: `- **Visibility rules**: private accounts, blocks and mutes must be enforced at **read time** in the feed service (and in post/profile endpoints), not only at fan-out time — fan-out data may be stale relative to a new block.
- **Authorization on object endpoints**: \`GET /v1/posts/{id}\` must check that the viewer may see the author's posts (BOLA). Deleting a post must check ownership.
- **Abuse and spam**: rate-limit posting and following per account (follow-spam inflates fan-out cost too); new-account limits; content moderation pipeline consuming PostCreated events.
- **Media**: validate file type and size, strip metadata such as GPS location from images before publishing, scan uploads.
- **Scraping**: per-user and per-IP rate limits on feed reads and cursor tampering checks (sign cursors with HMAC so clients cannot craft arbitrary queries).
- **Privacy**: who-follows-whom is personal data; restrict internal access and support account deletion (remove posts, follows, timelines).`,
    },
    cost: {
      prompt: `Where does the cost go, and what knobs trade cost for freshness or latency?`,
      reference: `- **Memory for timelines** (assumed ~1.2 TB across ~40 nodes with replicas) is usually the largest infrastructure line. Knobs: timeline length, active-user window, storing compact ids (8 bytes) instead of full posts, and moving cold users' timelines to a disk-based store.
- **Fan-out compute and writes** scale with followers × posts; the high-fanout threshold trades write cost for read-time merge cost. Measure both and tune the threshold.
- **CDN egress for images** often exceeds compute cost; image resizing per device and modern formats reduce it.
- **Ranking** adds model-serving cost on every feed load; cache ranked pages per session and rank only the first pages.
- **Trade-off summary**: pure pull minimizes storage and write cost but costs read latency and DB load; pure push minimizes read cost but costs memory and write amplification; the hybrid is chosen because reads dominate, and its thresholds are where you tune cost.`,
    },
    evaluation: [
      'Quantified the read/write ratio and used it to justify fan-out strategy',
      'Explained fan-out on write vs on read and chose a hybrid with an explicit follower threshold',
      'Timeline cache sized from stated assumptions, limited to active users',
      'Cursor-based pagination that stays stable while new posts arrive, including merged sources',
      'Idempotent fan-out and an outbox (or equivalent) so posts are not stored without events',
      'Visibility rules (blocks, deletes, private accounts) enforced at read time',
      'Graceful degradation: cache rebuild, chronological fallback, load shedding',
      'Hot spots addressed: celebrity reads, viral counters',
    ],
    relatedLessons: [
      'b8-design-news-feed',
      'b8-sd-method',
      'b8-method-estimation-drills',
      'b1-est-back-of-envelope',
      'b2-api-pagination-idempotency',
      'b3-db-replication-sharding',
      'b3-access-redis-structures',
      'b4-dtx-outbox-cdc',
      'b5-scale-caching',
      'b5-cache-invalidation-stampede',
      'b5-scale-queues-backpressure',
      'b5-part-partition-keys',
      'b5-cache-cdn-http',
      'b7-res-bulkheads-degradation',
      'l5-caching-strategies',
      'l5-redis',
      'l4-fan-out-fan-in',
    ],
    goImplementation: `Core packages: \`feed\` (read path), \`fanout\` (worker), \`post\` (write path), each behind interfaces: \`TimelineStore\` (\`Add(ctx, userID, postID, ts)\`, \`Range(ctx, userID, beforeTS, limit)\`), \`FollowStore\` (\`Followers(ctx, authorID, afterID, limit)\`), \`PostStore\` (\`GetMany(ctx, ids)\`). Production implementations use \`github.com/redis/go-redis/v9\` (ZADD/ZREVRANGEBYSCORE with pipelining) and PostgreSQL via \`database/sql\` or pgx; tests use in-memory fakes.

The k-way merge is a small \`container/heap\` over per-source iterators (a Go 1.23 \`iter.Seq\` per source fits well) ordered by (createdAt, postID) descending. Cursor encode/decode: base64url of a small JSON struct, HMAC-signed with \`crypto/hmac\` to prevent tampering.

The fan-out worker uses a bounded worker pool (\`errgroup.Group\` with \`SetLimit\`) to write follower batches with pipelined Redis commands, checkpointing the last follower id per event.

Tests: merge correctness (table-driven: overlapping timestamps, ties broken by id, empty sources); pagination stability test that inserts new posts between page requests and asserts no duplicates/skips; idempotency test delivering the same PostCreated twice; a fan-out test with a 10k-follower author against the fake store measuring writes, and a high-fanout author verifying no fan-out happens and the post still appears via the pull merge.`,
  },
  // ===========================================================================
  // ADVANCED · Distributed job scheduler
  // ===========================================================================
  {
    id: 'ch-job-scheduler',
    title: 'Design a distributed job scheduler',
    tier: 'advanced',
    summary: 'Run millions of cron and one-off delayed jobs reliably: durable schedules, leased execution, retries, and at-least-once execution that is safe to repeat.',
    problem: `Teams across a company need to run work later or on a schedule: "send this reminder in 3 days", "rebuild the search index every night at 02:00 UTC", "retry this webhook in 5 minutes". Today each team runs its own cron box, which is a single point of failure, has no history, and double-runs jobs after failovers.

Design a multi-tenant **job scheduler service**. Clients register jobs (an HTTP callback or a message to a queue) with either a cron expression or a run-at time. The system must fire each job close to its scheduled time, execute it on a fleet of workers, retry failures with backoff, record every execution, and survive the loss of any single machine without losing or silently skipping jobs.

The central difficulty: a scheduler cannot guarantee a job runs *exactly* once — a worker can finish the work and crash before recording success. Your design must make **at-least-once execution** safe and make duplicates rare and detectable.`,
    functional: [
      'Create, update, pause, resume and delete jobs (cron expression with time zone, or a one-off run-at timestamp)',
      'Job targets: an HTTPS callback (method, URL, headers, body) or a message published to a named topic',
      'Fire each due job within the scheduling tolerance and execute it on a worker',
      'Retry failed executions with configurable max attempts and exponential backoff; move exhausted ones to a dead-letter state',
      'Per-job concurrency policy for recurring jobs: allow overlap, skip if the previous run is still active, or queue',
      'Execution history per job: attempts, status, start/end, response code, error',
      'Manual "run now" and re-run of a failed execution',
    ],
    nonFunctional: [
      'Durability: an accepted job is never lost (acknowledged only after a durable write)',
      'Timeliness: p99 delay between scheduled time and start of execution under 5 s at normal load (assumed target; clarify)',
      'At-least-once execution with an idempotency key passed to the target; duplicate executions under 0.01% in steady state',
      'High availability: no single point of failure; tolerate loss of one availability zone',
      'Scale: 1 M recurring schedules and 50 M executions/day, with sharp top-of-the-hour peaks',
      'Multi-tenant isolation: one noisy tenant cannot delay others (quotas, fair scheduling)',
    ],
    clarifyingQuestions: [
      { q: 'Is exactly-once execution required?', a: `No system can guarantee it when the job's side effect is outside our transaction (an HTTP call to another service). We commit to **at-least-once** and pass a stable \`Idempotency-Key: <job_id>:<scheduled_for>\` header so targets can deduplicate. Targets that cannot be idempotent should use the "skip" overlap policy and accept rare duplicates or rare skips — that choice belongs to the job owner.` },
      { q: 'How precise must firing be?', a: 'Seconds, not milliseconds. Assume p99 start delay under 5 s. Sub-second precision would push us towards in-memory timer wheels per shard and makes durability much harder; nobody asked for it.' },
      { q: 'What is the smallest cron interval?', a: 'One minute (standard 5-field cron). Sub-minute recurring jobs are better modeled as a long-running consumer, not a scheduled job.' },
      { q: 'How long can a job run?', a: 'Callbacks must respond within a configurable timeout (default 30 s, max 15 min). Longer work should be acknowledged quickly by the target and run asynchronously there. This bounds lease length.' },
      { q: 'What happens to runs missed during an outage?', a: 'Configurable "misfire policy": fire once on recovery (default), fire all missed runs, or skip. Firing every missed run of an every-minute job after a 2-hour outage (120 runs) is rarely what owners want.' },
      { q: 'Are time zones and DST in scope?', a: 'Yes — cron expressions carry an IANA time zone. During DST transitions a local time can occur twice or not at all; we document the rule (run once at the first occurrence; skipped local times run at the next valid instant).' },
      { q: 'How many tenants, and do they need isolation?', a: 'Assume ~2 000 internal teams. Each gets quotas (max schedules, max executions/minute) and the dispatcher schedules fairly across tenants so one tenant\'s 500 k jobs at 00:00 cannot starve others.' },
    ],
    estimation: {
      prompt: 'Estimate executions per second (average and peak), the top-of-the-hour spike, storage for job definitions and execution history, and the worker fleet size. State every assumption.',
      reference: `### Assumptions (stated, not facts)
- 1 M recurring schedules + one-off jobs; **50 M executions/day** in total.
- Job definition ≈ 1 KB (cron, target, headers, body template). Execution record ≈ 500 B.
- 40% of recurring schedules are hourly or daily and, as humans write cron, most use minute 0.
- Average callback duration 300 ms; workers run 200 concurrent callbacks each (I/O-bound goroutines).
- History retained 30 days.

### Rate
- Average: 50 000 000 / 86 400 s ≈ **580 executions/s**.
- Top-of-the-hour spike: 40% × 1 M = 400 k schedules can be due at hh:00:00. Firing them in the same second would be 400 k/s — two to three orders of magnitude above average.
- If we allow spreading over the 5 s tolerance: 400 000 / 5 ≈ **80 k/s** for a few seconds. Still large, so the design must either (a) pre-load due jobs before the minute, (b) let owners opt into jitter (default ±30 s for hourly jobs, spreading to ≈ 400 000 / 60 ≈ 6.7 k/s), or both. This single number drives the dispatcher design.

### Storage
- Definitions: 1 M × 1 KB = **1 GB** — fits comfortably in one PostgreSQL primary, indexes included.
- History: 50 M/day × 500 B = **25 GB/day**; × 30 days ≈ **750 GB**. Partition by day and drop old partitions (no expensive DELETEs).

### Workers
- Little's law: concurrency = rate × duration. Average: 580/s × 0.3 s ≈ 175 in flight; spike at 6.7 k/s × 0.3 s ≈ 2 000 in flight.
- At 200 concurrent callbacks per worker: ≈ 10 workers for the jittered spike; provision **15+** across 3 zones for headroom and one-zone loss (N+1 per zone).

### Dispatcher DB load
- Claiming due jobs in batches of 500: 6.7 k/s ÷ 500 ≈ 14 claim queries/s at the spike — trivial. Without batching, 6.7 k single-row claims/s on one table would be the hot spot.`,
    },
    api: {
      prompt: 'Define the public API for managing jobs and reading execution history, including idempotent creation, errors and pagination. What does the target receive?',
      reference: `### Management API (HTTPS, JSON, tenant from the auth token)
\`\`\`
POST   /v1/jobs                     Idempotency-Key: <client uuid>
GET    /v1/jobs/{id}
PATCH  /v1/jobs/{id}                If-Match: "<version>"
DELETE /v1/jobs/{id}
POST   /v1/jobs/{id}:pause | :resume | :run-now
GET    /v1/jobs/{id}/executions?status=failed&limit=50&cursor=...
POST   /v1/executions/{id}:retry
\`\`\`

Create request:
\`\`\`json
{
  "name": "nightly-reindex",
  "schedule": { "cron": "0 2 * * *", "timeZone": "Europe/Berlin", "jitterSeconds": 60 },
  "target": { "type": "http", "method": "POST", "url": "https://search.internal/reindex",
              "headers": { "X-Team": "search" }, "body": "{\\"full\\":true}", "timeoutSeconds": 600 },
  "retry": { "maxAttempts": 5, "initialBackoffSeconds": 10, "maxBackoffSeconds": 600 },
  "overlapPolicy": "skip",
  "misfirePolicy": "fire_once"
}
\`\`\`
A one-off job replaces \`schedule.cron\` with \`"runAt": "2027-01-05T09:00:00Z"\`.

Responses: \`201 Created\` + \`Location\` and the job with \`nextRunAt\` and \`version\`; \`200\` with the original body when the same \`Idempotency-Key\` is replayed; \`400\`/\`422\` for an invalid cron or time zone (field errors in an RFC 9457 problem body); \`409\` when \`If-Match\` is stale; \`429\` + \`Retry-After\` when the tenant exceeds its schedule quota.

### What the target receives
\`\`\`
POST https://search.internal/reindex
Idempotency-Key: job_8f3...:2027-01-05T01:00:00Z
X-Scheduler-Attempt: 2
X-Scheduler-Signature: t=...,v1=<HMAC-SHA256 of body>
\`\`\`
2xx = success; 4xx (except 408/429) = permanent failure, no retry; 5xx, 408, 429, timeouts = retry with backoff.

### Trade-offs
- Colon-verb sub-resources (\`:pause\`) read clearly for actions that are not CRUD; the alternative \`PATCH {"paused": true}\` is more RESTful but hides intent in audit logs. Either is defensible if consistent.
- A gRPC API would suit internal callers and streaming execution updates; REST/JSON is chosen because job owners often script it with curl.`,
    },
    schema: {
      prompt: 'Design the tables (or keyspaces) for job definitions, the due-time index the dispatcher scans, executions and leases. Give keys, indexes and constraints.',
      reference: `PostgreSQL, because job definitions are relational, small (≈ 1 GB) and need transactions for "claim + insert execution" atomically.

\`\`\`sql
CREATE TABLE jobs (
  id             uuid PRIMARY KEY,
  tenant_id      text NOT NULL,
  name           text NOT NULL,
  cron           text,                      -- NULL for one-off jobs
  time_zone      text NOT NULL DEFAULT 'UTC',
  run_at         timestamptz,               -- for one-off jobs
  target         jsonb NOT NULL,
  retry_policy   jsonb NOT NULL,
  overlap_policy text NOT NULL CHECK (overlap_policy IN ('allow','skip','queue')),
  paused         boolean NOT NULL DEFAULT false,
  next_run_at    timestamptz,               -- precomputed; NULL when finished or paused
  shard          smallint NOT NULL,         -- hash(id) % 64, see scalability
  version        bigint NOT NULL DEFAULT 1, -- optimistic concurrency for PATCH
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name),
  CHECK ((cron IS NULL) <> (run_at IS NULL))
);
-- The dispatcher's hot path: due, unpaused jobs per shard in time order.
CREATE INDEX jobs_due ON jobs (shard, next_run_at) WHERE next_run_at IS NOT NULL AND NOT paused;

CREATE TABLE executions (
  id             uuid NOT NULL,
  job_id         uuid NOT NULL,
  scheduled_for  timestamptz NOT NULL,      -- the logical fire time
  attempt        int NOT NULL,
  status         text NOT NULL CHECK (status IN ('queued','running','succeeded','failed','dead')),
  lease_owner    text,
  lease_until    timestamptz,
  next_attempt_at timestamptz,
  started_at     timestamptz, finished_at timestamptz,
  http_status    int, error text,
  PRIMARY KEY (id, scheduled_for),
  UNIQUE (job_id, scheduled_for)           -- one row per logical run; attempt is updated in place
) PARTITION BY RANGE (scheduled_for);      -- daily partitions, dropped after 30 days
CREATE INDEX exec_expired ON executions (lease_until) WHERE status = 'running';
CREATE INDEX exec_retry   ON executions (next_attempt_at) WHERE status = 'failed';
CREATE INDEX exec_by_job  ON executions (job_id, scheduled_for DESC);

CREATE TABLE idempotency_keys (
  tenant_id text, key text, response jsonb, created_at timestamptz,
  PRIMARY KEY (tenant_id, key)
);
\`\`\`

Key decisions:
- \`(job_id, scheduled_for)\` is the **logical run identity**. Uniqueness on it means two dispatchers that both claim the same due job cannot both create a run — the second insert fails and is ignored. It is also the idempotency key sent to the target.
- Partitioned tables in PostgreSQL require unique constraints to include the partition key, which is why \`scheduled_for\` appears in them.
- \`next_run_at\` is precomputed when the job is created or fires, so the dispatcher never evaluates cron expressions in SQL.

Alternative: a wide-column store (Cassandra-style) with a partition per (shard, minute bucket) scales writes further but loses the atomic "claim and insert" — you would then need lightweight transactions or a separate lease mechanism. At 1 GB of definitions that complexity is not yet earned.`,
    },
    highLevel: {
      prompt: 'Sketch the components: how jobs are created, how due jobs are found and claimed, how they reach workers, and how results and retries flow back. Where is state, and what is replicated?',
      reference: {
        nodes: [
          { id: 'client', kind: 'client', label: 'Team services / CLI', x: 70, y: 300 },
          { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 210, y: 300, replicas: 2 },
          { id: 'api', kind: 'go-service', label: 'Scheduler API', x: 370, y: 300, replicas: 3 },
          { id: 'db', kind: 'postgres', label: 'Jobs + executions DB', x: 560, y: 440, replicas: 2, config: { replication: 'sync standby in 2nd AZ' } },
          { id: 'disp', kind: 'worker', label: 'Dispatchers (64 shards)', x: 560, y: 160, replicas: 3, config: { claimBatch: 500, lookaheadSeconds: 10 } },
          { id: 'kafka', kind: 'kafka', label: 'Execution topic', x: 760, y: 160, replicas: 3, config: { partitions: 64 } },
          { id: 'exec', kind: 'worker', label: 'Executors', x: 900, y: 300, replicas: 15, config: { concurrentCallbacks: 200 } },
          { id: 'target', kind: 'external-api', label: 'Job targets (HTTP)', x: 900, y: 500 },
          { id: 'mon', kind: 'monitoring', label: 'Metrics / traces', x: 370, y: 520 },
        ],
        edges: [
          { id: 'e1', from: 'client', to: 'lb', protocol: 'https', label: 'create / manage jobs' },
          { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
          { id: 'e3', from: 'api', to: 'db', protocol: 'sql', label: 'insert job, next_run_at' },
          { id: 'e4', from: 'disp', to: 'db', protocol: 'sql', label: 'claim due (SKIP LOCKED), insert run' },
          { id: 'e5', from: 'disp', to: 'kafka', protocol: 'kafka', async: true, label: 'publish run (key = job_id)' },
          { id: 'e6', from: 'kafka', to: 'exec', protocol: 'kafka', async: true, label: 'consume' },
          { id: 'e7', from: 'exec', to: 'target', protocol: 'https', label: 'callback + Idempotency-Key' },
          { id: 'e8', from: 'exec', to: 'db', protocol: 'sql', label: 'lease, heartbeat, result' },
          { id: 'e9', from: 'api', to: 'mon', protocol: 'otlp', async: true },
          { id: 'e10', from: 'exec', to: 'mon', protocol: 'otlp', async: true },
        ],
        flows: [
          { id: 'f-create', name: 'Create a job', steps: [
            { edge: 'e1' }, { edge: 'e2' }, { edge: 'e3', note: 'Job + next_run_at committed' },
            { edge: 'e3', reverse: true }, { edge: 'e2', reverse: true }, { edge: 'e1', reverse: true, note: '201 Created' },
          ] },
          { id: 'f-fire', name: 'Fire and execute a due job', steps: [
            { edge: 'e4', note: 'Claim batch; insert execution; advance next_run_at — one transaction' },
            { edge: 'e5', note: 'Publish after commit' },
            { edge: 'e6' },
            { edge: 'e8', note: 'Take lease (status running, lease_until)' },
            { edge: 'e7', note: 'Callback with Idempotency-Key job_id:scheduled_for' },
            { edge: 'e7', reverse: true },
            { edge: 'e8', note: 'Record succeeded / schedule retry' },
          ] },
        ],
      },
      explanation: `**State lives in one place**: PostgreSQL holds definitions, the due index and execution records. Everything else is stateless or replayable, so any dispatcher or executor can die at any time.

**Dispatchers** own shards (64 logical shards spread across 3 dispatcher instances via a lease in the DB or a coordination service). Each loop runs, per owned shard:
\`SELECT ... FROM jobs WHERE shard = $1 AND next_run_at <= now() + interval '10 s' ORDER BY next_run_at LIMIT 500 FOR UPDATE SKIP LOCKED\`, inserts execution rows (unique on job_id + scheduled_for), advances \`next_run_at\` to the next cron instant, commits, and only then publishes to Kafka. The 10 s lookahead pre-loads the top-of-the-hour spike; executors hold messages until \`scheduled_for\`.

**Why Kafka between dispatcher and executors?** It absorbs the spike (bursts of tens of thousands per second) and decouples claim rate from execution rate. Keying by \`job_id\` keeps one job's runs in order on one partition.

**Alternatives worth defending**
- *No broker*: executors poll the executions table directly with SKIP LOCKED. Simpler (one fewer system) and adequate up to a few thousand executions/s; the DB becomes the queue and its hot spot. A very reasonable v1.
- *Timer wheel in memory per shard* (Kafka-free, lowest latency): precise and cheap, but you must rebuild it from the DB after failover and guard against two owners of a shard — exactly the problem leases with fencing tokens solve.
- *Managed offerings* (a cloud scheduler service, or Kubernetes CronJobs for a handful of jobs): far less to operate; limits on job counts, precision and multi-tenancy are the reasons to build.

**Publish-after-commit gap**: if the dispatcher commits and crashes before publishing, the execution row stays \`queued\`. A sweeper republishes \`queued\` rows older than 30 s. This is the outbox idea; the alternative is a CDC connector streaming the executions table into Kafka.`,
    },
    lowLevel: {
      prompt: 'Detail the execution lifecycle: claiming, leases, heartbeats, retries with backoff, overlap policies, and how duplicate runs are prevented or made harmless. Include the state machine.',
      reference: `### Execution state machine
\`queued → running → succeeded\`; \`running → failed → (backoff) → queued\`; \`failed → dead\` after maxAttempts; \`running → queued\` when the lease expires without a result.

### Leases and fencing
1. Executor receives a message for execution E, then runs \`UPDATE executions SET status='running', lease_owner=$me, lease_until=now()+$timeout+30s, attempt=attempt+1 WHERE id=$E AND status='queued' RETURNING attempt\`. Zero rows = someone else has it (or it is done) → ack and skip. This conditional update is the de-duplication point for redelivered Kafka messages.
2. For long jobs the executor heartbeats every timeout/3, extending \`lease_until\`.
3. On completion: \`UPDATE ... SET status='succeeded' WHERE id=$E AND lease_owner=$me AND attempt=$attempt\`. The \`attempt\` check is a **fencing token**: a paused executor whose lease expired and was re-run cannot overwrite the newer attempt's result.
4. A sweeper finds \`status='running' AND lease_until < now()\` and requeues them. That re-run is the "at-least-once" duplicate: the first executor may have actually called the target. Hence the idempotency key is \`job_id:scheduled_for\` — identical across attempts — so the target can dedupe.

### Retries
Backoff = min(maxBackoff, initial × 2^(attempt−1)) with **full jitter** (uniform in [0, backoff]) so a target outage does not produce synchronized retry waves. \`next_attempt_at\` is stored and a retry loop requeues due rows. Permanent errors (4xx) skip retries.

### Overlap policies (recurring jobs)
- *allow*: every fire creates a run.
- *skip*: in the claim transaction, check for a \`running\` execution of the same job; if present, advance \`next_run_at\` and record a \`skipped\` row (visible in history).
- *queue*: create the run but executors process a job's runs serially (same Kafka key → same partition → executor processes sequentially per key).

### Cron evaluation in Go
Compute \`next_run_at\` in Go with the IANA zone loaded via \`time.LoadLocation\`; iterate minute candidates in local time and convert to UTC, handling DST gaps (skip to next valid) and overlaps (first occurrence). Unit-test against a table of DST transition dates.

### Alternatives
- Leases in Redis (SET NX PX) instead of the DB: faster, but now correctness spans two stores; you still need the fencing check where the result is written.
- Exactly-once *recording* via the unique (job_id, scheduled_for) is achievable; exactly-once *effect* on the target is only achievable with the target's cooperation (idempotency key or transactional consumption).`,
    },
    scalability: {
      prompt: 'How does the design scale to 10× (500 M executions/day, 10 M schedules)? Where are the bottlenecks, and how do you handle the top-of-the-hour spike and noisy tenants?',
      reference: `**Bottleneck 1 — the due-time scan.** One table with a partial index is fine at 1 M schedules. At 10 M, split by \`shard\`: first logically (64 shards, dispatchers own subsets), then physically (move shard ranges to separate PostgreSQL clusters; the shard id is already in every row). Hash partitioning by job id spreads both definitions and firing load evenly — unlike partitioning by time, which would put every due job on one "now" partition.

**Bottleneck 2 — the spike.** Three levers, usually combined:
1. *Lookahead pre-loading* (claim jobs due in the next 10–30 s and park them in executors) converts a one-second spike into a ramp.
2. *Default jitter* for hourly/daily jobs that do not need exact second alignment (opt-out for those that do).
3. *Broker buffering*: Kafka partitions absorb the burst while executors drain at their own pace. Watch consumer lag as the SLO signal for timeliness.

**Bottleneck 3 — execution history writes.** 500 M/day ≈ 5 800 rows/s average, more at peaks. Options: batch inserts and updates from executors; move history to an append-only store (a log-structured or columnar store) and keep only active executions in PostgreSQL. Daily partitions keep retention cheap.

**Noisy tenants.** Per-tenant quotas at creation (max schedules) and per-tenant token buckets at dispatch; dispatchers claim in round-robin across tenants within a shard (weighted fair queuing) rather than strictly by \`next_run_at\`, so 500 k jobs from one tenant at 00:00 delay only that tenant. Separate executor pools (bulkheads) for very large tenants or slow targets.

**Executors** are stateless and scale on Kafka lag and in-flight callbacks; adding partitions requires planning, since Kafka partition counts can be increased but changing them remaps keys.

Trade-off: physical sharding adds operational cost (more clusters, cross-shard admin queries). Do it when measurements show the primary's write rate or vacuum is the limit, not before.`,
    },
    reliability: {
      prompt: 'Walk through failures: dispatcher crash, executor crash mid-callback, DB failover, Kafka broker loss, a target that is down for an hour, and a full AZ outage. What is lost, duplicated or delayed?',
      reference: `| Failure | Effect | Mitigation |
|---|---|---|
| Dispatcher crash after commit, before publish | Run stays \`queued\` | Sweeper republishes queued rows older than 30 s (delay, no loss) |
| Dispatcher crash before commit | Transaction rolls back; rows unlocked | Another dispatcher takes over the shard when its lease expires (fencing on shard ownership epoch so the old owner cannot keep dispatching) |
| Two dispatchers think they own a shard | Both try to fire the same job | Unique (job_id, scheduled_for) rejects the second insert — duplicates prevented at the source |
| Executor crash mid-callback | Lease expires, run re-queued | Target sees a repeat with the same Idempotency-Key (at-least-once) |
| Executor paused (GC, VM stall) past lease | Old and new attempt both running | Attempt number fences the result write; target dedupes by key |
| PostgreSQL primary loss | Writes fail for the failover window (typically tens of seconds with an automated manager such as Patroni) | Synchronous standby in a second AZ means no committed job is lost; dispatchers back off and catch up via misfire policy |
| Kafka broker loss | Replication factor 3, min.insync.replicas 2, acks=all | Producers retry; no acknowledged message lost |
| Target down for an hour | Retries with backoff, then \`dead\` | Circuit breaker per target host so 50 k retries do not hammer a recovering service; dead-letter view + bulk re-run |
| AZ outage | One-third of dispatchers/executors gone | N+1 sizing per AZ; shard leases move; DB fails over to standby AZ |

**Detecting silent skips** — the worst failure is a job that silently never runs. Emit a "fired" metric per run and alert on \`expected fires (from schedules) − actual fires\` and on the age of the oldest due-but-unclaimed job.

Trade-off: synchronous replication adds commit latency (one cross-AZ round trip) to every claim; asynchronous replication is faster but can lose recently created jobs or fired runs on failover — acceptable for some schedulers, not for one advertised as durable.`,
    },
    security: {
      prompt: 'This service makes HTTP calls to URLs that tenants choose, on a schedule. What can go wrong, and how do you secure it?',
      reference: `**SSRF is the headline risk.** A tenant can register \`http://169.254.169.254/...\` (cloud metadata) or internal admin endpoints and have the scheduler call them with its network position. Mitigations: an allowlist of target hosts per tenant; resolve the hostname and refuse private, loopback and link-local addresses at *connect time* (custom \`net.Dialer.Control\` in Go) to defeat DNS rebinding; run executors in a network segment with egress policy; never follow redirects to disallowed hosts.

**Authenticity of callbacks.** Sign each request (\`HMAC-SHA256\` over timestamp + body with a per-job secret) so targets can verify the scheduler sent it and reject replays older than a few minutes.

**Secrets in job definitions.** Headers often contain tokens. Store them encrypted (envelope encryption with a KMS key), reference secrets by name instead of value where possible, and redact them in API responses and logs.

**Authorization.** Tenant id comes from the authenticated principal, never the request body; every job and execution lookup filters by tenant (prevents BOLA — reading another team's jobs by guessing ids).

**Abuse and resource exhaustion.** Quotas on schedules and executions per tenant; max body size; max timeout; minimum interval.

**Audit.** Who created, changed, paused or ran each job, kept longer than execution history.

Trade-off: strict egress allowlists add onboarding friction for teams; a looser policy with metadata-IP blocking is common for internal-only deployments, but say explicitly which risk you are accepting.`,
    },
    cost: {
      prompt: 'Where does the money go, and what would you simplify for a smaller deployment?',
      reference: `**Cost drivers (relative, not priced):**
1. *Executors* — mostly idle waiting on I/O; Go goroutines make 200+ concurrent callbacks per small instance cheap. Autoscale on lag; keep a floor for the hourly spike.
2. *PostgreSQL* — a replicated primary + synchronous standby (+ a read replica for history queries). History storage is the growing part; 30-day partitions bound it (~750 GB at our assumptions).
3. *Kafka* — three brokers minimum for RF 3; the largest fixed cost for a small installation.
4. *Egress* — callbacks to targets outside the VPC may incur data-transfer charges.

**Simplify when smaller:** at a few hundred executions/s, drop Kafka and let executors claim directly from PostgreSQL with \`FOR UPDATE SKIP LOCKED\`; run dispatcher and executor in one binary with leader election for shard ownership. This removes a whole cluster and its on-call burden at the cost of DB load and less spike absorption.

**Spend more when:** timeliness is a product promise (pay for lookahead capacity and over-provisioned executors) or history is needed for compliance (cheap object storage archive of old partitions instead of keeping them in the database).

Managed scheduler products trade per-invocation fees for zero operations; at 50 M executions/day compare their pricing against the fixed cost of the components above before deciding — the break-even depends on your provider's current prices.`,
    },
    evaluation: [
      'States at-least-once explicitly and makes duplicates harmless with a stable idempotency key (job_id + scheduled_for)',
      'Identifies the top-of-the-hour spike from the estimate and designs for it (lookahead, jitter, buffering)',
      'Claims due work atomically (SKIP LOCKED or equivalent) and prevents double-firing with a uniqueness constraint',
      'Uses leases with expiry and a fencing token so a paused worker cannot overwrite a newer attempt',
      'Retries with capped exponential backoff and jitter, distinguishes permanent from transient errors, and has a dead-letter path',
      'Partitions history for cheap retention and partitions the due index by hash, not by time',
      'Addresses SSRF and callback authenticity',
      'Discusses at least one simpler alternative (DB-as-queue) and when it is the better choice',
    ],
    relatedLessons: [
      'b8-design-job-scheduler', 'b8-sd-method', 'b4-coord-distributed-locks', 'b4-msg-delivery-semantics', 'b4-dist-sagas-idempotency',
      'b4-dtx-outbox-cdc', 'b4-dist-consensus-election', 'b3-db-mvcc-locking', 'b3-scale-partitioning', 'b5-scale-queues-backpressure',
      'b7-rel-resilience-patterns', 'b7-sec-owasp-api', 'b4-fund-time-clocks',
      'l4-worker-pool', 'l4-context-cancel', 'l4-timeouts', 'l3-time-format-zones', 'l5-background-jobs', 'l5-outbox',
    ],
    goImplementation: `Build the core as a single Go module with clear seams:

- \`schedule\` package: \`Next(cron Expr, after time.Time, loc *time.Location) time.Time\` — pure and table-tested across DST transitions (load zones with \`time.LoadLocation\`; never use \`time.Now()\` inside, inject it).
- \`dispatch\`: a loop per owned shard using \`database/sql\` (pgx stdlib driver): \`BeginTx\`, \`SELECT ... FOR UPDATE SKIP LOCKED\`, insert executions (ignore unique violations), update \`next_run_at\`, commit, then publish. Driven by a \`time.Ticker\` and stopped by \`context\` cancellation.
- \`execute\`: a Kafka consumer (e.g. franz-go or segmentio/kafka-go) feeding a bounded worker pool (\`errgroup\` with \`SetLimit\` or a semaphore channel). Each run: conditional UPDATE to take the lease, a heartbeat goroutine with \`time.Ticker\`, an \`http.Client\` with a per-request \`context.WithTimeout\`, and a fenced result write.
- \`backoff\`: \`Delay(attempt int, rnd func() float64) time.Duration\` with full jitter — inject the random source so tests are deterministic.
- SSRF guard: a custom \`net.Dialer{Control: ...}\` that rejects private/loopback/link-local addresses after DNS resolution.
- Test the at-least-once property with \`testing/synctest\` (fake time) by crashing an executor between callback and result write and asserting the target saw the same Idempotency-Key twice and the history shows one success.`,
  },

  // ===========================================================================
  // ADVANCED · Payment system
  // ===========================================================================
  {
    id: 'ch-payments',
    title: 'Design a payment system with exactly-once effect',
    tier: 'advanced',
    summary: 'Accept card payments for a marketplace through an external payment service provider without ever charging twice or losing money: idempotency, a double-entry ledger, webhooks and reconciliation.',
    problem: `A marketplace lets buyers pay sellers. The company does not process cards itself; it integrates with an external **payment service provider (PSP)** that authorizes and captures card payments and later settles money to the company's bank account. The company must track who owes whom — buyer charges, platform fees, seller balances, refunds — and pay sellers out weekly.

Design the payment backend: the API the checkout calls, the integration with the PSP, the internal **ledger**, and the processes that keep our records and the PSP's records in agreement.

The hard requirement: a customer must **never be charged twice** for one order, and the books must always balance — even though networks time out, clients retry, PSP webhooks arrive late, duplicated or out of order, and services crash between steps. Delivery can't be exactly once; the *effect* must be.`,
    functional: [
      'Create a payment for an order (amount, currency, buyer, seller); authorize and capture through the PSP',
      'Report payment status to checkout (pending, succeeded, failed, requires_action for 3-D Secure)',
      'Receive and process PSP webhooks (payment succeeded/failed, refund, dispute)',
      'Refunds (full and partial) and dispute handling',
      'Double-entry ledger of all money movements: buyer charge, platform fee, seller payable, refunds, payouts',
      'Weekly seller payouts from ledger balances',
      'Daily reconciliation of our ledger against PSP settlement reports, with a queue of mismatches for humans',
    ],
    nonFunctional: [
      'Correctness over availability: never double-charge, never lose a ledger entry; reject rather than guess',
      'Exactly-once effect for payment creation and webhook processing under retries and duplicates',
      'Durability: committed ledger entries are never lost (synchronous replication)',
      'Auditability: the ledger is append-only; corrections are new entries, never updates',
      'Latency: payment creation p99 dominated by the PSP call (assume PSP p99 ≈ 2 s; our overhead < 200 ms)',
      'Availability target for the payment API 99.95% (assumed); degrade by queueing payouts, never by skipping checks',
      'Security: PCI DSS scope minimized — card data never touches our servers',
    ],
    clarifyingQuestions: [
      { q: 'Do we store card numbers?', a: 'No. The checkout page uses the PSP\'s hosted fields/SDK, which tokenizes the card in the browser; we only see a payment-method token. This keeps most of our systems out of PCI DSS cardholder-data scope — a deliberate architectural decision, not a detail.' },
      { q: 'Authorize and capture together, or separately?', a: 'Separately for marketplaces that ship goods: authorize at checkout, capture at shipment (authorizations expire after a PSP- and network-dependent number of days). For digital goods, capture immediately. The design supports both with a state machine.' },
      { q: 'How many currencies, and do we convert?', a: 'Assume multiple presentment currencies, no FX conversion by us. Amounts are stored as integer minor units (e.g. cents) with an ISO 4217 currency code — never floating point. Ledger entries in different currencies never net against each other.' },
      { q: 'What volume?', a: 'Assume 2 M payments/day, growing 3×/year, with 10× peaks during sales events.' },
      { q: 'Is the PSP\'s API idempotent?', a: 'Assume yes: like many PSPs it accepts an idempotency key on create requests and returns the original result on retries for some retention window (Stripe documents this pattern). We still need our own idempotency because our clients retry us, and the PSP window is finite.' },
      { q: 'Who is the source of truth for whether money moved?', a: 'The PSP (and ultimately the bank settlement). Our ledger is our *record*; reconciliation proves it matches the PSP\'s reports and flags differences. Neither side is trusted blindly.' },
    ],
    estimation: {
      prompt: 'Estimate request rates (payments, webhooks, status reads), ledger write volume and storage over the retention period. State assumptions, including retention.',
      reference: `### Assumptions (explicit)
- **2 M payments/day** today; peak factor 10× during sales events.
- Each payment produces ~3 PSP webhooks (e.g. created, succeeded, later settled/charge updated) and ~5 status reads from checkout and order services.
- Ledger: a captured payment writes one journal transaction with **4 entries** (debit buyer-receivable, credit seller-payable, credit platform-fee-revenue, debit PSP-clearing…); refunds and payouts add more. Assume 5 entries/payment on average.
- Row sizes: payment ≈ 1 KB, ledger entry ≈ 200 B, idempotency record ≈ 2 KB (stores the response), webhook event ≈ 2 KB (raw payload kept for audit).
- Retention: financial records kept **7 years** (assumption — actual retention depends on jurisdiction; confirm with finance/legal).

### Rates
- Payments: 2 000 000 / 86 400 ≈ **23/s** average, **≈ 230/s** at a 10× peak.
- Webhooks: 3 × 23 ≈ **70/s**, ≈ 700/s peak (PSPs may also burst retries after their own incidents).
- Status reads: 5 × 23 ≈ **115/s**, ≈ 1 150/s peak — cacheable for terminal states only.
- Ledger entries: 5 × 23 ≈ **115 inserts/s**, ≈ 1 150/s peak — comfortably within a single well-tuned PostgreSQL primary.

### Storage per day
- Payments 2 M × 1 KB = 2 GB; ledger 2 M × 5 × 200 B = 2 GB; idempotency 2 M × 2 KB = 4 GB (expires after e.g. 7 days, so steady-state ≈ 28 GB); webhooks 6 M × 2 KB = 12 GB.
- Long-lived per day ≈ 2 + 2 + 12 = **16 GB/day ≈ 5.8 TB/year**; × 7 years ≈ **41 TB** before growth. With 3×/year growth this is dominated by later years.

### Conclusions
- The **rate** is small; this is not a throughput problem. It is a **correctness** problem — which favors a single relational primary with strong transactions over a sharded or eventually consistent store.
- **Storage** is the scaling issue: partition by month, move closed months (raw webhook payloads first) to cheaper storage or an archive store, keep recent months hot.`,
    },
    api: {
      prompt: 'Design the API checkout uses to create and query payments, the refund API, and the webhook endpoint. Show how idempotency works on the wire and what each status code means.',
      reference: `### Create a payment
\`\`\`
POST /v1/payments
Idempotency-Key: 6f1c...   (client-generated UUID, one per checkout attempt)
Authorization: Bearer <service token>

{ "orderId": "ord_123", "amount": 4599, "currency": "EUR",
  "buyerId": "u_9", "sellerId": "s_42", "paymentMethodToken": "pm_tok_...",
  "captureMethod": "manual" }
\`\`\`
Responses:
- \`201\` \`{ "id": "pay_...", "status": "authorized" | "requires_action" | "failed", "nextAction": {...} }\`
- Same key + same body replayed → the **stored** original response (same status code and body), even if the first call is still running → \`409\` "request in progress, retry later".
- Same key + *different* body → \`422\` (key reuse is a client bug; never silently charge a different amount).
- \`402\`-style business declines are returned as \`201\` with \`status: "failed"\` and a decline code: the payment resource exists and failed. Reserve \`5xx\` for "we do not know the outcome" — clients must retry with the **same** key.

### Other endpoints
\`\`\`
GET  /v1/payments/{id}
POST /v1/payments/{id}/capture          Idempotency-Key required   { "amount": 4599 }
POST /v1/payments/{id}/refunds          Idempotency-Key required   { "amount": 1000, "reason": "damaged" }
POST /v1/psp/webhooks                    (called by the PSP; signature header verified)
GET  /v1/sellers/{id}/balance
\`\`\`
Also enforce at the domain level: \`orders.payment_id\` is unique, so even two different idempotency keys for the same order cannot create two successful payments (a second create for an order with a live payment returns \`409\`).

### Webhook endpoint contract
Verify the PSP signature over the raw body *before* parsing; store the event by PSP event id (unique) and return \`200\` quickly; process asynchronously. Return \`2xx\` for duplicates too — otherwise the PSP keeps retrying.

### Trade-offs
- Synchronous create (wait for PSP) gives checkout an immediate answer but couples our latency to the PSP. The alternative is \`202 Accepted\` + polling/push — better under PSP slowness, worse UX for 3-D Secure flows that need an immediate redirect. Most designs keep create synchronous with a strict timeout and fall back to "pending" on timeout.
- The emerging IETF \`Idempotency-Key\` header draft standardizes this pattern; following it (or the PSP's convention) helps client libraries.`,
    },
    schema: {
      prompt: 'Design the schema: payments and their state machine, idempotency records, webhook events, and a double-entry ledger. Which constraints enforce correctness in the database itself?',
      reference: `PostgreSQL (serializable or carefully locked read-committed transactions; synchronous standby).

\`\`\`sql
CREATE TABLE payments (
  id            text PRIMARY KEY,                -- pay_<ulid>
  order_id      text NOT NULL UNIQUE,             -- one payment per order (retries reuse it)
  amount        bigint NOT NULL CHECK (amount > 0),   -- minor units
  currency      char(3) NOT NULL,
  buyer_id text NOT NULL, seller_id text NOT NULL,
  status        text NOT NULL CHECK (status IN
                 ('created','requires_action','authorized','captured','failed','canceled','refunded','partially_refunded')),
  psp_payment_id text UNIQUE,
  version       bigint NOT NULL DEFAULT 1,       -- optimistic concurrency on transitions
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
);

CREATE TABLE idempotency_keys (
  client_id     text NOT NULL,
  key           text NOT NULL,
  request_hash  bytea NOT NULL,                  -- SHA-256 of method+path+body
  status        text NOT NULL CHECK (status IN ('in_progress','completed')),
  response_code int, response_body jsonb,
  locked_until  timestamptz,                      -- recover keys stuck by crashed requests
  created_at    timestamptz NOT NULL,
  PRIMARY KEY (client_id, key)
);

CREATE TABLE psp_events (
  psp_event_id  text PRIMARY KEY,                 -- dedupe webhooks by the PSP's id
  type          text NOT NULL,
  payload       jsonb NOT NULL,
  received_at   timestamptz NOT NULL,
  processed_at  timestamptz
);

-- Double-entry ledger: append-only.
CREATE TABLE accounts (
  id text PRIMARY KEY,                            -- e.g. seller:s_42:payable, platform:fees, psp:clearing
  currency char(3) NOT NULL,
  normal_side text NOT NULL CHECK (normal_side IN ('debit','credit'))
);
CREATE TABLE journal_transactions (
  id            text PRIMARY KEY,
  idempotency   text NOT NULL UNIQUE,             -- e.g. 'capture:pay_123' — a business event posts once
  description   text, created_at timestamptz NOT NULL
);
CREATE TABLE ledger_entries (
  id            bigserial PRIMARY KEY,
  txn_id        text NOT NULL REFERENCES journal_transactions(id),
  account_id    text NOT NULL REFERENCES accounts(id),
  direction     text NOT NULL CHECK (direction IN ('debit','credit')),
  amount        bigint NOT NULL CHECK (amount > 0),
  currency      char(3) NOT NULL,
  created_at    timestamptz NOT NULL
);
CREATE INDEX ledger_by_account ON ledger_entries (account_id, created_at);

CREATE TABLE outbox (id bigserial PRIMARY KEY, topic text, key text, payload jsonb, created_at timestamptz, published_at timestamptz);
\`\`\`

**Correctness in the database, not just the code:**
- \`payments.order_id UNIQUE\` — the domain guard against double charging, independent of idempotency keys.
- \`journal_transactions.idempotency UNIQUE\` — a webhook processed twice cannot post twice.
- \`psp_events.psp_event_id\` primary key — duplicate webhooks are no-ops.
- **Balanced transactions**: sum(debits) = sum(credits) per txn and currency. Enforce in the single Go function that posts transactions (all writes go through it) *and* verify with a deferred constraint trigger or a nightly invariant check. Revoke UPDATE/DELETE on ledger tables from the application role to make append-only real.
- Balances are derived (\`SUM\` per account) and cached in a \`account_balances\` table updated in the same transaction, with a periodic recompute to detect drift.

Alternative: a purpose-built ledger database or an event-sourced store gives immutability by construction; the cost is new technology on the most critical path. PostgreSQL with constraints is a common, defensible default.`,
    },
    highLevel: {
      prompt: 'Sketch the architecture: checkout → payment service → PSP; webhook intake; ledger; event publication to the rest of the company; reconciliation. Show where retries and duplicates are absorbed.',
      reference: {
        nodes: [
          { id: 'client', kind: 'client', label: 'Checkout / order service', x: 70, y: 300 },
          { id: 'gw', kind: 'api-gateway', label: 'API gateway (authn, rate limit)', x: 210, y: 300, replicas: 2 },
          { id: 'rl', kind: 'redis', label: 'Rate-limit counters', x: 210, y: 500, replicas: 2 },
          { id: 'pay', kind: 'go-service', label: 'Payment service', x: 390, y: 300, replicas: 3 },
          { id: 'db', kind: 'postgres', label: 'Payments + ledger DB', x: 600, y: 300, replicas: 2, config: { replication: 'synchronous standby', isolation: 'serializable for postings' } },
          { id: 'psp', kind: 'external-api', label: 'PSP (card processing)', x: 600, y: 80 },
          { id: 'hook', kind: 'go-service', label: 'Webhook receiver', x: 820, y: 80, replicas: 2 },
          { id: 'relay', kind: 'worker', label: 'Outbox relay', x: 820, y: 300, replicas: 2 },
          { id: 'kafka', kind: 'kafka', label: 'payment-events', x: 820, y: 500, replicas: 3 },
          { id: 'recon', kind: 'worker', label: 'Reconciliation + payouts (batch)', x: 600, y: 520 },
          { id: 'store', kind: 'object-storage', label: 'Settlement reports archive', x: 390, y: 520 },
        ],
        edges: [
          { id: 'p1', from: 'client', to: 'gw', protocol: 'https', label: 'POST /v1/payments + Idempotency-Key' },
          { id: 'p2', from: 'gw', to: 'rl', protocol: 'redis' },
          { id: 'p3', from: 'gw', to: 'pay', protocol: 'grpc' },
          { id: 'p4', from: 'pay', to: 'db', protocol: 'sql', label: 'idempotency, payment state, ledger, outbox' },
          { id: 'p5', from: 'pay', to: 'psp', protocol: 'https', label: 'authorize/capture (PSP idempotency key)' },
          { id: 'p6', from: 'psp', to: 'hook', protocol: 'https', async: true, label: 'signed webhooks' },
          { id: 'p7', from: 'hook', to: 'db', protocol: 'sql', label: 'insert event (dedupe), apply transition' },
          { id: 'p8', from: 'relay', to: 'db', protocol: 'sql', label: 'read unpublished outbox rows' },
          { id: 'p9', from: 'relay', to: 'kafka', protocol: 'kafka', async: true, label: 'PaymentCaptured, Refunded…' },
          { id: 'p10', from: 'recon', to: 'psp', protocol: 'https', label: 'download settlement report' },
          { id: 'p11', from: 'recon', to: 'store', protocol: 's3', label: 'archive raw reports' },
          { id: 'p12', from: 'recon', to: 'db', protocol: 'sql', label: 'match, post adjustments, payouts' },
        ],
        flows: [
          { id: 'f-pay', name: 'Create payment (happy path)', steps: [
            { edge: 'p1' }, { edge: 'p2', note: 'Per-client rate limit' }, { edge: 'p3' },
            { edge: 'p4', note: 'Insert idempotency key (in_progress) + payment(created) in one tx' },
            { edge: 'p5', note: 'Authorize with PSP idempotency key = payment id' },
            { edge: 'p5', reverse: true },
            { edge: 'p4', note: 'Transition → authorized; store response on key; outbox row' },
            { edge: 'p3', reverse: true }, { edge: 'p1', reverse: true, note: '201 authorized' },
          ] },
          { id: 'f-hook', name: 'Webhook to ledger to events', steps: [
            { edge: 'p6', note: 'charge.succeeded (may be duplicated or late)' },
            { edge: 'p7', note: 'Event id unique → post ledger txn once; outbox row' },
            { edge: 'p8' }, { edge: 'p9', note: 'Consumers dedupe by event id' },
          ] },
        ],
      },
      explanation: `**One database, one transaction per business step.** Payment state, idempotency records, ledger postings and outbox rows live in the same PostgreSQL database, so each step (create, authorize result, capture, webhook) commits atomically. This is what makes exactly-once *effect* achievable: every external input (client request, PSP response, webhook) is turned into a single local transaction guarded by a unique key.

**The PSP call is outside any transaction** — you cannot roll back a card charge. So the flow is: (1) commit "intent" (payment created, key in progress); (2) call the PSP with an idempotency key derived from our payment id; (3) commit the result. If we crash between 2 and 3, a recovery worker re-sends the *same* PSP request with the *same* key (the PSP returns the original result) or queries the PSP for the payment's status. Unknown outcomes are resolved by asking, never by charging again.

**Events leave via the outbox**, so "ledger posted" and "PaymentCaptured published" cannot disagree (no dual write). Kafka consumers (orders, emails, analytics) receive at-least-once and dedupe by event id.

**Reconciliation** is the safety net: daily, compare every PSP settlement line with ledger entries; unmatched or mismatched items go to a review queue. It catches bugs, missed webhooks and PSP-side errors that no amount of idempotency prevents.

**Alternatives**
- *Orchestrated saga across services* (separate payment, ledger and payout services each with its own DB): better team autonomy and independent scaling, at the cost of compensations and eventual consistency between payment status and ledger. At ~230 TPS peak a single payments database is not the bottleneck, so splitting is an organizational choice, not a scaling one.
- *Event-sourced ledger*: state is the fold of events; strong audit story, more complex queries and migrations.
- *Multiple PSPs* for redundancy and cost routing: adds a routing layer and per-PSP reconciliation; worth it at larger scale or in markets where one PSP has poor acceptance rates.`,
    },
    lowLevel: {
      prompt: 'Detail the idempotency algorithm, the payment state machine, how a webhook updates the ledger exactly once, and what happens when the PSP call times out.',
      reference: `### Idempotent request handling (per request)
1. \`INSERT INTO idempotency_keys (client_id, key, request_hash, status, locked_until) VALUES (..., 'in_progress', now()+60s) ON CONFLICT DO NOTHING\`.
2. If inserted → we own it; proceed.
3. If it existed: compare \`request_hash\` (mismatch → \`422\`); if \`completed\` → return the stored response; if \`in_progress\` and \`locked_until\` in the future → \`409\` (retry later); if lock expired → take it over (\`UPDATE ... WHERE locked_until < now()\`) and **resume from recorded progress**, not from scratch.
4. Record progress as "recovery points" (e.g. \`payment_created\`, \`psp_called\`, \`finished\`) in the same transactions that perform each step, so a resumed request knows whether it must re-query the PSP.
5. On finish, store response code/body and \`status='completed'\` in the same transaction as the final state change.

### Payment state machine
\`created → requires_action → authorized → captured → (partially_)refunded\`; \`created/authorized → failed | canceled\`. Transitions are applied with optimistic concurrency: \`UPDATE payments SET status=$new, version=version+1 WHERE id=$id AND version=$v AND status = ANY($allowedFrom)\`. Zero rows means another actor (often a webhook) already moved it; re-read and decide — out-of-order webhooks (e.g. "succeeded" before our own "authorized" response is recorded) are absorbed because transitions are monotonic and duplicates are no-ops.

### Webhook → ledger exactly once
In one transaction: insert \`psp_events\` (PK conflict → already processed, return 200); apply the payment transition; post the journal transaction with \`idempotency = 'capture:' || payment_id\` (unique); insert outbox rows; commit. Any duplicate at any layer hits a unique constraint and becomes a no-op.

### Posting a capture of €45.99 with a 10% fee (example, minor units)
| Account | Debit | Credit |
|---|---|---|
| psp:clearing (EUR) | 4599 | |
| seller:s_42:payable (EUR) | | 4139 |
| platform:fees (EUR) | | 460 |
Debits 4599 = credits 4139 + 460. Rounding of fees is a business rule (state it; e.g. round half-even on the fee, give the remainder to the seller) — never floating point.

### PSP timeout
The outcome is unknown. Do **not** mark failed. Mark \`psp_pending\`, return \`5xx\`/\`pending\` to the client (who will retry with the same key), and let a recovery worker re-issue the identical PSP request with the same PSP idempotency key or fetch status by our reference. Only the PSP's answer moves the state.`,
    },
    scalability: {
      prompt: 'Volume grows 3× per year. What scales first, and how would you scale the ledger without giving up correctness?',
      reference: `**Rates stay modest for a long time** (≈ 230 TPS peak today, ≈ 2 000 after two years of 3× growth). A single PostgreSQL primary on good hardware handles that write rate for this workload; the first pressures are elsewhere:

1. **Storage and vacuum** — monthly partitions for ledger entries, payments and webhook events; detach and archive old partitions (raw webhook payloads to object storage after N months, keeping hashes and extracted fields online).
2. **Hot accounts** — every capture credits \`platform:fees\` and debits \`psp:clearing\`. If balances are maintained by \`UPDATE account_balances\` row per posting, those rows become lock hot spots at high TPS. Options: don't maintain running balances for high-volume internal accounts (compute from entries + periodic snapshots), or split them into N sub-accounts (\`platform:fees:0..15\`) chosen by hash and summed on read.
3. **Read load** — status reads and balance queries go to a read replica, **except** reads that decide money movement (refund eligibility, payout amounts), which go to the primary to avoid acting on stale data.

**When one primary is not enough**: shard by **seller** (or by merchant account). Most postings touch one seller plus internal accounts; internal accounts get per-shard sub-accounts, and a cross-shard summary rolls them up. A posting then stays inside a single shard's transaction. Cross-shard flows (transfers between sellers) become sagas with explicit pending/clearing accounts — more complex, so delay sharding until measurements demand it.

**Webhook bursts** (PSPs retry en masse after their incidents) are absorbed by the receiver storing raw events quickly and a worker pool applying them; ordering is per payment, not global.

Trade-off: sharding a ledger trades simple global invariants ("sum of all accounts = 0" in one query) for scale. Many companies run very large volumes on a single well-tuned relational primary first; choose based on your measured write and storage curves, not on day-one fear.`,
    },
    reliability: {
      prompt: 'Enumerate failure scenarios — client retries, crash after PSP charge, duplicate and out-of-order webhooks, PSP outage, DB failover, a bug that posts wrong entries — and how each is handled without double-charging or losing money.',
      reference: `| Scenario | Outcome without care | Handling |
|---|---|---|
| Client times out and retries | Second charge | Same Idempotency-Key → stored response or 409 in-progress; order_id unique as a second guard |
| Crash after PSP authorized, before we committed | We think "created"; customer is authorized | Recovery worker re-sends with the same PSP idempotency key or queries PSP status; webhook also arrives and completes the transition |
| Webhook duplicated | Double ledger posting | psp_event_id PK + journal idempotency unique |
| Webhook out of order / late | State regression | Monotonic transitions with allowed-from sets; late "authorized" after "captured" is ignored |
| Webhook never arrives | Payment stuck pending | Poll PSP for payments pending > N minutes; reconciliation catches the rest |
| PSP outage | Payments fail | Circuit breaker + fast failure so checkout can show "try again"; optional secondary PSP routing for new payments only (never re-route an attempt whose outcome is unknown) |
| PostgreSQL primary loss | Writes stop for the failover window | Synchronous standby → no committed money movement lost; API returns 503, clients retry with the same keys |
| Outbox relay down | Events delayed | Rows wait; at-least-once publish on recovery; consumers dedupe |
| Bug posts wrong amounts | Books wrong | Append-only ledger: fix with reversing + correcting transactions; nightly invariants (every txn balanced, balance table = sum(entries)) page on-call; reconciliation against PSP settlement |

**Retries must be bounded and jittered**, and the retry of an unknown-outcome PSP call must reuse the identical request and key. Never "retry by creating a new payment".

**Observability for money**: alert on count of payments in non-terminal states older than thresholds, reconciliation mismatch counts and amounts, ledger invariant failures, and webhook signature failures (possible attack or key rotation issue).

Trade-off: choosing correctness over availability means the API returns errors during DB failover instead of accepting payments it cannot durably record. For payments, that is usually the right side of the trade; state it.`,
    },
    security: {
      prompt: 'What are the main threats to a payment system and the controls you would put in place?',
      reference: `- **Card data scope**: tokenization in the browser via PSP-hosted fields keeps PANs off our servers; only tokens transit our systems, shrinking PCI DSS scope. Never log request bodies from the checkout path wholesale.
- **Webhook forgery**: verify the PSP's signature over the *raw* body with a constant-time comparison and a timestamp tolerance to limit replays; reject before parsing. Rotate webhook secrets with overlap.
- **Amount tampering**: the amount comes from our order service (server-side), not from the browser. The payment API is service-to-service (mTLS or signed service tokens), never called directly by end users.
- **Broken object-level authorization**: a seller must only see their own balances and payouts; check ownership on every object access (OWASP API #1).
- **Payout fraud and account takeover**: changing a seller's bank account triggers re-verification, a cooling-off delay, and notification to the old contact; payouts above thresholds require review.
- **Insider risk**: ledger tables are append-only for the app role; manual adjustments go through a reviewed tool that posts balanced correcting entries with two-person approval and audit logs.
- **Secrets**: PSP API keys in a secret manager, restricted by environment, rotated; separate restricted keys for read-only reconciliation.
- **Rate limiting and fraud screening**: per-client and per-card-fingerprint limits slow card-testing attacks; integrate the PSP's fraud signals.
- **Encryption**: TLS everywhere; encryption at rest for databases and archived reports.

Trade-off: every control adds friction (delayed payouts, review queues). Calibrate thresholds with the fraud/finance team and measure false positives.`,
    },
    cost: {
      prompt: 'What are the cost drivers, and where would you deliberately spend more or less?',
      reference: `**The dominant cost is usually not infrastructure.** PSP fees (a percentage plus a fixed amount per transaction, set by your contract) typically dwarf compute and storage for a system at this rate. Design decisions with direct fee impact:
- Avoiding duplicate authorizations (each may incur fees and hurts approval rates).
- Capture timing: expired authorizations that must be re-authorized cost money and conversion.
- Multi-PSP routing can lower fees or raise acceptance — and costs engineering and reconciliation effort.

**Infrastructure** (relative):
- A replicated PostgreSQL primary with synchronous standby and a read replica — spend here; it is the system of record.
- Long-term storage (≈ 41 TB over 7 years at our assumptions) — tier it: hot recent partitions on database storage, older raw payloads in object storage with lifecycle rules to colder classes.
- Kafka only if many consumers need payment events; with one or two consumers, polling the outbox or a simple queue is cheaper.

**Spend less**: on horizontal scale-out (not needed at these rates), on microservice splits before team size demands them.
**Spend more**: on reconciliation tooling, observability of money states, and review tools for finance — they prevent losses that would exceed the infrastructure bill.`,
    },
    evaluation: [
      'Separates "delivery" from "effect": idempotency keys on our API and on PSP calls, plus unique business keys (order_id, journal idempotency, PSP event id) enforced by the database',
      'Never treats a PSP timeout as failure; resolves unknown outcomes by retrying the identical request or querying status',
      'Designs a balanced, append-only double-entry ledger with integer minor units and correcting entries instead of updates',
      'Avoids dual writes (outbox or CDC) between the database and the event stream',
      'Handles duplicate, late and out-of-order webhooks with monotonic state transitions',
      'Includes daily reconciliation against PSP settlement as an independent check',
      'Minimizes PCI scope via tokenization and covers webhook signature verification and object-level authorization',
      'Explains why a single strongly consistent database is acceptable at the estimated rate, and when/how it would shard',
    ],
    relatedLessons: [
      'b8-design-payments', 'b8-sd-method', 'b4-dist-sagas-idempotency', 'b4-dtx-outbox-cdc', 'b4-msg-delivery-semantics',
      'b4-msg-inbox-dedup', 'b4-dtx-two-phase-commit', 'b3-db-transactions-isolation', 'b3-db-mvcc-locking', 'b3-tx-wal-durability',
      'b3-scale-partitioning', 'b2-api-pagination-idempotency', 'b7-rel-resilience-patterns', 'b7-sec-owasp-api', 'b7-sec-secrets',
      'l5-transactions', 'l5-isolation', 'l5-outbox', 'l5-middleware-essentials', 'l7-security-crypto',
    ],
    goImplementation: `Implement the correctness core first, in plain Go with tests, before touching a real PSP:

- \`money\`: \`type Amount struct{ Minor int64; Currency string }\` with checked add/sub (overflow → error) and an explicit fee-splitting function that returns parts summing exactly to the input.
- \`ledger\`: \`Post(ctx, tx *sql.Tx, t Transaction) error\` — the only way to write entries. It validates that debits equal credits per currency, inserts the journal row (unique idempotency → returns \`ErrAlreadyPosted\`, treated as success) and entries in the caller's transaction. Table-driven tests for unbalanced, multi-currency and duplicate postings.
- \`idempotency\`: HTTP middleware storing keys in PostgreSQL (\`INSERT ... ON CONFLICT DO NOTHING\`), hashing the request with \`crypto/sha256\`, replaying stored responses, and capturing the response via a \`ResponseWriter\` wrapper. Test with \`httptest\` by sending the same request concurrently from several goroutines and asserting exactly one PSP call on a fake PSP.
- \`psp\`: an interface (\`Authorize\`, \`Capture\`, \`Refund\`, \`Get\`) with a fake that can be told to time out *after* succeeding — the key failure to test.
- \`webhooks\`: verify an HMAC-SHA256 signature with \`hmac.Equal\`, insert event by id, apply the transition and posting in one \`BeginTx\`.
- \`recon\`: parse a settlement CSV (\`encoding/csv\`), match by PSP id and amount, emit mismatches. Property test: random sequences of duplicated/reordered webhooks always produce the same final ledger.`,
  },
  // ===========================================================================
  // VIDEO STREAMING
  // ===========================================================================
  {
    id: 'ch-video-streaming',
    title: 'Design a video streaming platform',
    tier: 'advanced',
    summary: 'Upload, transcode into a bitrate ladder, package as HLS/DASH segments and stream through CDNs to millions of viewers.',
    problem: `Design a video-on-demand platform in the spirit of a public video site: creators upload videos, the platform processes them, and viewers anywhere watch them on phones, laptops and TVs with smooth playback that adapts to their network.

The hard parts are not the web pages. They are (1) moving and storing enormous amounts of bytes cheaply, (2) a compute-heavy, failure-prone processing pipeline that turns one upload into many renditions, and (3) serving terabits per second of video without the origin melting. Live streaming is out of scope unless you choose to discuss it as an extension.`,
    functional: [
      'Creators upload a video file (up to a few GB) with title, description and visibility; uploads survive flaky connections',
      'The platform transcodes each upload into multiple resolutions/bitrates and packages them for adaptive streaming (HLS and/or DASH)',
      'Viewers open a video page and start playback; the player switches quality based on measured bandwidth',
      'Creators see processing status (uploading, processing, ready, failed) and can delete a video',
      'View counts are shown (approximate is fine)',
      'Thumbnails are generated automatically',
    ],
    nonFunctional: [
      'Playback start (time to first frame) under ~2 s for most viewers; rebuffering rare',
      'Very high availability for playback (it is the product); upload/processing can tolerate minutes of delay',
      'Durable storage: an accepted upload must never be lost',
      'Global audience: serve bytes close to viewers',
      'Cost-efficient: storage and egress dominate the bill',
      'Processing scales elastically with upload bursts',
    ],
    clarifyingQuestions: [
      { q: 'Video on demand only, or live streaming too?', a: 'VOD only for the core design. Live changes the pipeline (low-latency segmenting, no time to transcode "eventually") and is a good extension question.' },
      { q: 'How many viewers and uploads should we plan for?', a: 'Assume 50 M daily active viewers watching ~30 min/day on average, and 500 k uploads/day with an average length of 5 minutes. These are planning assumptions, not data.' },
      { q: 'Which devices and formats?', a: 'Web, iOS, Android and smart TVs. Apple devices play HLS natively; most other players support both HLS and DASH. Using CMAF (fragmented MP4) segments lets one set of media files be referenced by both HLS and DASH manifests.' },
      { q: 'Do we need DRM, geo-restrictions or monetization?', a: 'No DRM for v1; private/unlisted videos must not be fetchable by guessing URLs. Ads and DRM are extensions.' },
      { q: 'How fast must a video be available after upload?', a: 'Minutes are acceptable. A useful trick: publish a low-resolution rendition first and add higher ones as they finish.' },
      { q: 'Do view counts need to be exact and real-time?', a: 'No. Eventually consistent counts updated within a minute or so are fine; they must not be trivially inflatable.' },
      { q: 'Is search/recommendation in scope?', a: 'Out of scope beyond fetching metadata by id and listing a channel\'s videos.' },
    ],
    estimation: {
      prompt: 'Estimate viewing egress bandwidth (average and peak), segment request rate, daily and yearly storage growth for sources and renditions, metadata QPS and transcoding compute. State every assumption.',
      reference: `### Assumptions (planning numbers, not measurements)
- 50 M DAU viewers × 30 min/day watch time; average delivered bitrate 3 Mbps (a mix of mobile 480p/720p and TV 1080p).
- Peak-to-average ratio 2×.
- 500 k uploads/day, average 5 min (300 s), average source bitrate 10 Mbps.
- Bitrate ladder (6 renditions, H.264): 1080p 5 Mbps, 720p 3 Mbps, 480p 1.5 Mbps, 360p 0.8 Mbps, 240p 0.4 Mbps, 144p 0.2 Mbps → sum ≈ 10.9 Mbps.
- Segment duration 4 s. A viewer opens ~6 videos/day.

### Viewing egress
- Watch seconds/day = 50e6 × 1,800 s = 9e10 s.
- Bits/day = 9e10 × 3e6 = 2.7e17 bits ≈ 3.4e16 bytes ≈ **34 PB/day**.
- Average bandwidth = 2.7e17 / 86,400 ≈ 3.1e12 bit/s ≈ **3.1 Tbps**; peak ≈ **6 Tbps**.
- This is why a CDN is not optional: no single origin serves this, and egress pricing dominates cost.

### Segment requests
- 9e10 watch-seconds / 4 s per segment = 2.25e10 segment GETs/day ≈ **260 k req/s** average, ~520 k/s peak (plus playlist refreshes). With a ~95%+ CDN hit ratio (assumption), origin sees on the order of 10–25 k req/s.

### Storage
- Source per video = 300 s × 10e6 / 8 = 375 MB → 500 k × 375 MB ≈ **188 TB/day** of originals.
- Renditions per video = 300 s × 10.9e6 / 8 ≈ 409 MB → **≈ 204 TB/day**.
- Total ≈ 392 TB/day ≈ **143 PB/year** before object-store replication (the provider's durability scheme is included in its price, not ours to multiply).
- Decision lever: move originals to an archival storage class after processing, and consider not generating 1080p for videos that rarely get views.

### Metadata
- Plays/day ≈ 50e6 × 6 = 3e8 → ~3.5 k QPS average, ~7 k peak for "get video + manifest URL". Easily cacheable.
- Upload creations: 500 k / 86,400 ≈ 6/s average. Tiny.

### Transcoding compute
- Assume 1 CPU-second per video-second per rendition (very codec- and preset-dependent; measure it).
- 500 k × 300 s × 6 renditions = 9e8 CPU-s/day ÷ 86,400 ≈ **10.4 k cores busy on average**, more at peak: an autoscaled worker fleet, possibly spot/preemptible capacity because jobs are retryable.`,
    },
    api: {
      prompt: 'Design the public APIs for uploading (resumable), checking status, fetching playback info, and recording views. Include payloads and status codes.',
      reference: `### Upload (resumable, direct to object storage)
\`\`\`
POST /v1/videos                     → 201 Created
{ "title": "Go channels", "description": "...", "visibility": "public", "sizeBytes": 412000000, "contentType": "video/mp4" }
← { "videoId": "v_8Jd2k", "upload": { "uploadId": "u_...", "partSize": 16777216,
     "parts": [{ "partNumber": 1, "url": "https://upload.example/...signed..." }, ...] } }

PUT <presigned part URL>  (client → object storage directly, per part)  → 200 + ETag

POST /v1/videos/{videoId}/upload:complete  → 202 Accepted
{ "uploadId": "u_...", "parts": [{ "partNumber": 1, "etag": "\\"9b2c...\\"" }, ...] }
← { "status": "processing" }
\`\`\`
- Presigned multipart URLs keep GBs of bytes off the API fleet and let a client resume by re-uploading only the missing parts.
- 400 invalid metadata, 413 above size limit, 409 if complete is called twice with different parts, 403 not owner.

### Status and management
\`\`\`
GET /v1/videos/{videoId}            → 200
{ "videoId": "v_8Jd2k", "status": "ready", "renditions": ["1080p","720p","480p","360p"],
  "durationSec": 300, "thumbnailUrl": "https://cdn.example/t/v_8Jd2k/0.jpg" }
DELETE /v1/videos/{videoId}         → 204 (asynchronous purge from storage and CDN)
\`\`\`

### Playback
\`\`\`
GET /v1/videos/{videoId}/playback   → 200
{ "hls": "https://cdn.example/v/v_8Jd2k/master.m3u8?token=...&exp=...",
  "dash": "https://cdn.example/v/v_8Jd2k/manifest.mpd?token=...&exp=..." }
\`\`\`
- 404 unknown or deleted, 403 private and not authorized, 425/409-style "not ready" can be expressed as 200 with \`status: processing\`.
- Signed, expiring URLs (or signed cookies) protect private videos at the CDN; public videos can use long-lived unsigned URLs for better cache sharing.

### Views
\`\`\`
POST /v1/videos/{videoId}/views     → 202 Accepted
{ "sessionId": "s_...", "watchedSec": 34 }
\`\`\`
Fire-and-forget into a stream; counted asynchronously with de-duplication per session.

**Alternatives**: a tus-style resumable upload protocol through your own upload service gives more control (virus scanning inline, uniform API across clouds) at the cost of carrying all bytes through your fleet.`,
    },
    schema: {
      prompt: 'Design the metadata schema (videos, renditions, processing jobs, view counts). Where do the bytes live? Which keys and indexes do you need?',
      reference: `Bytes live in **object storage**; the database only holds metadata and object keys.

\`\`\`sql
CREATE TABLE videos (
  id            text PRIMARY KEY,            -- random, unguessable (e.g. 11 base62 chars)
  owner_id      bigint NOT NULL,
  title         text NOT NULL,
  description   text NOT NULL DEFAULT '',
  visibility    text NOT NULL CHECK (visibility IN ('public','unlisted','private')),
  status        text NOT NULL CHECK (status IN ('uploading','processing','ready','failed','deleted')),
  source_key    text,                        -- raw/v_8Jd2k/source.mp4
  duration_ms   integer,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX videos_owner_created ON videos (owner_id, created_at DESC);   -- channel listing

CREATE TABLE renditions (
  video_id      text REFERENCES videos(id),
  name          text,                         -- '720p'
  bitrate_kbps  integer NOT NULL,
  width int, height int,
  playlist_key  text NOT NULL,                -- v/v_8Jd2k/720p/index.m3u8
  PRIMARY KEY (video_id, name)
);

CREATE TABLE transcode_jobs (
  video_id      text,
  rendition     text,
  state         text NOT NULL,                -- queued|running|done|failed
  attempts      smallint NOT NULL DEFAULT 0,
  lease_until   timestamptz,
  error         text,
  PRIMARY KEY (video_id, rendition)
);

CREATE TABLE view_counts (                     -- aggregated, not per-view rows
  video_id      text PRIMARY KEY,
  views         bigint NOT NULL
);
\`\`\`

- Per-view events go to a stream (Kafka) and an aggregator; storing 300 M view rows/day in the OLTP database would be wasteful.
- Object key layout: \`v/{videoId}/{rendition}/seg_{n}.m4s\` + \`index.m3u8\`, \`master.m3u8\`, \`manifest.mpd\`. Prefixing by video id spreads keys and makes deletion a prefix operation.
- At 500 k videos/day (~180 M/year) the videos table is large but simple; partition by created_at or shard by video id later. A wide-column/key-value store is a reasonable alternative for the video table since access is almost entirely by primary key.`,
    },
    highLevel: {
      prompt: 'Sketch the upload/processing path and the playback path. Show where bytes flow versus where control/metadata flows, and where the CDN sits.',
      reference: {
        nodes: [
          { id: 'client', kind: 'client', label: 'Player / creator app', x: 80, y: 300 },
          { id: 'cdn', kind: 'cdn', label: 'CDN (multi-PoP)', x: 270, y: 110, replicas: 3 },
          { id: 'lb', kind: 'load-balancer', label: 'API load balancer', x: 270, y: 440, replicas: 2 },
          { id: 'api', kind: 'go-service', label: 'Video API (Go)', x: 470, y: 330, replicas: 4 },
          { id: 'upload', kind: 'go-service', label: 'Upload service (Go)', x: 470, y: 500, replicas: 3 },
          { id: 'raw', kind: 'object-storage', label: 'Raw uploads bucket', x: 690, y: 540 },
          { id: 'segments', kind: 'object-storage', label: 'Segments bucket (origin)', x: 690, y: 90 },
          { id: 'jobs', kind: 'kafka', label: 'Transcode job topic', x: 690, y: 420, replicas: 3 },
          { id: 'transcoder', kind: 'worker', label: 'Transcoder workers', x: 900, y: 420, replicas: 20, config: { capacity: 'spot, autoscaled on lag' } },
          { id: 'db', kind: 'postgres', label: 'Metadata DB', x: 690, y: 270, replicas: 2 },
          { id: 'cache', kind: 'redis', label: 'Metadata cache', x: 900, y: 250, replicas: 2 },
          { id: 'mon', kind: 'monitoring', label: 'Metrics / traces', x: 900, y: 90 },
        ],
        edges: [
          { id: 'e1', from: 'client', to: 'lb', protocol: 'https', label: 'API calls' },
          { id: 'e2', from: 'lb', to: 'api', protocol: 'http', label: 'metadata, playback info' },
          { id: 'e3', from: 'lb', to: 'upload', protocol: 'http', label: 'create / complete upload' },
          { id: 'e4', from: 'client', to: 'raw', protocol: 's3', label: 'presigned multipart PUT' },
          { id: 'e5', from: 'upload', to: 'db', protocol: 'sql', label: 'video row, status' },
          { id: 'e6', from: 'upload', to: 'jobs', protocol: 'kafka', async: true, label: 'one job per rendition' },
          { id: 'e7', from: 'jobs', to: 'transcoder', protocol: 'kafka', async: true },
          { id: 'e8', from: 'transcoder', to: 'raw', protocol: 's3', label: 'read source' },
          { id: 'e9', from: 'transcoder', to: 'segments', protocol: 's3', label: 'write CMAF segments + playlists' },
          { id: 'e10', from: 'transcoder', to: 'api', protocol: 'grpc', label: 'rendition done' },
          { id: 'e11', from: 'api', to: 'cache', protocol: 'redis' },
          { id: 'e12', from: 'api', to: 'db', protocol: 'sql' },
          { id: 'e13', from: 'client', to: 'cdn', protocol: 'https', label: 'manifests + segments' },
          { id: 'e14', from: 'cdn', to: 'segments', protocol: 's3', label: 'origin pull on miss' },
          { id: 'e15', from: 'transcoder', to: 'mon', protocol: 'otlp', async: true },
        ],
        flows: [
          {
            id: 'f-upload',
            name: 'Upload and process',
            steps: [
              { edge: 'e1', note: 'POST /v1/videos' },
              { edge: 'e3' },
              { edge: 'e5', note: 'insert video (status=uploading)' },
              { edge: 'e3', reverse: true, note: 'presigned part URLs' },
              { edge: 'e1', reverse: true },
              { edge: 'e4', note: 'bytes go straight to object storage' },
              { edge: 'e1', note: 'upload:complete' },
              { edge: 'e3' },
              { edge: 'e6', note: 'enqueue 6 rendition jobs (keyed by video id)' },
              { edge: 'e7' },
              { edge: 'e8' },
              { edge: 'e9' },
              { edge: 'e10', note: 'mark rendition ready; first one flips status to ready' },
            ],
          },
          {
            id: 'f-play',
            name: 'Playback',
            steps: [
              { edge: 'e1', note: 'GET /playback' },
              { edge: 'e2' },
              { edge: 'e11', note: 'cache hit for hot videos' },
              { edge: 'e2', reverse: true, note: 'signed manifest URL' },
              { edge: 'e1', reverse: true },
              { edge: 'e13', note: 'master.m3u8, then segments' },
              { edge: 'e14', note: 'only on CDN miss' },
              { edge: 'e13', reverse: true, note: 'player adapts bitrate per segment' },
            ],
          },
        ],
      },
      explanation: `Two very different paths share one diagram:

- **Control plane** (left/middle): small JSON requests through a replicated load balancer to stateless Go services backed by PostgreSQL and a Redis cache. Thousands of QPS — ordinary web scale.
- **Data plane**: video bytes never touch the Go services. Uploads go client → object storage via presigned multipart URLs; playback goes client → CDN → object storage origin. This is what makes the Tbps numbers tractable.

The pipeline is asynchronous: completing an upload enqueues one job per rendition on a durable topic; a large, autoscaled worker pool pulls jobs, reads the source, writes segments and playlists, and reports back. Workers are disposable (spot capacity is fine) because jobs are idempotent: re-running a rendition overwrites the same object keys.

**Alternatives and trade-offs**
- *Managed transcoding/media services* instead of your own workers: far less operational work and fast time-to-market, higher per-minute cost and less control over the ladder and codecs. A common path is managed first, in-house when volume justifies it.
- *RabbitMQ or a database-backed job queue* instead of Kafka: per-message acks and delays fit job queues naturally; Kafka gives replay and very high throughput but requires care with long-running jobs (offset commit after completion, or a separate lease table). At ~3 M jobs/day either works.
- *Multi-CDN* adds resilience and price leverage at the cost of more complex routing and cache fragmentation; an origin shield tier in front of object storage reduces origin load.
- *Per-title encoding* (choosing a ladder from content complexity) saves bandwidth for simple videos but costs analysis compute.`,
    },
    lowLevel: {
      prompt: 'Go deeper on the transcoding pipeline and the packaging format: how is one upload split into work, how do retries stay safe, and what does the player actually download?',
      reference: `### Pipeline as a DAG
1. **Probe** the source (duration, codec, resolution, rotation); reject unsupported inputs early.
2. **Split** long videos into chunks at keyframes (e.g. 30–60 s) so many workers encode one video in parallel; short videos can be encoded whole.
3. **Encode** each (chunk × rendition) — the expensive step.
4. **Package**: segment into ~2–6 s CMAF fragments and write an HLS media playlist per rendition, a master playlist listing renditions with BANDWIDTH/RESOLUTION, and/or a DASH MPD.
5. **Thumbnails** and **finalize**: write status, invalidate cache.

Model jobs as rows in \`transcode_jobs\` keyed (video_id, rendition[, chunk]) with a state machine \`queued → running → done | failed\`. A worker takes a **lease** (\`lease_until\`) and heartbeats; if it dies, the lease expires and another worker retries. Because output object keys are deterministic, a duplicate execution just overwrites identical files: **idempotent by construction**. Cap attempts (e.g. 3) and send poison inputs to a dead-letter state with the error for humans.

### Ordering of "ready"
Publish when the lowest renditions finish so viewers can start early; the master playlist is rewritten as higher renditions complete. Write segments first, playlists last, so a player never sees a playlist referencing missing segments.

### What the player downloads
- \`master.m3u8\` (HLS) → picks a variant by estimated bandwidth → that variant's \`index.m3u8\` → segments sequentially, re-measuring throughput and buffer level to switch variants at segment boundaries. HLS is specified in RFC 8216.
- With CMAF, the same fMP4 segments can be referenced by an HLS playlist and a DASH MPD, halving storage versus separate TS and MP4 packaging.

### Trade-off: segment length
Shorter segments (2 s) adapt faster and start faster but multiply request count and per-request overhead (≈2× the 4 s estimate); longer segments (6–10 s) are CDN-friendlier but react slowly to bandwidth drops.`,
    },
    scalability: {
      prompt: 'Where are the bottlenecks as viewing and uploads grow 10×? Address CDN hit ratio, hot videos, long-tail videos, the transcoder fleet and metadata.',
      reference: `- **Egress** is the dominant scale and cost problem. CDN hit ratio is the key metric: viral videos are cached everywhere, but a long tail of rarely watched videos misses at the edge. An **origin shield** (mid-tier cache) collapses misses from many PoPs into one origin fetch. Very large platforms place caches inside ISP networks; at smaller scale, multi-CDN contracts are the lever.
- **Hot video at launch**: thousands of PoPs miss simultaneously on the first segments. Request coalescing at the shield/CDN and pre-warming manifests for scheduled premieres help.
- **Long tail storage**: tier renditions by popularity — keep all renditions hot for popular videos; for videos with no views after N days, move originals to archival storage and optionally drop top renditions (re-transcode on demand if a video becomes popular again — trading compute later for storage now).
- **Transcoding**: scale workers on queue lag (consumer lag or queued-job count), not CPU. Chunk-level parallelism keeps per-video latency bounded even for 2-hour uploads. Priority queues let short or premium uploads jump ahead of backfills.
- **Metadata**: read-heavy and cacheable; Redis cache-aside plus read replicas. The write rate (status updates ~ tens/s) is trivial. Shard by video id only when the table outgrows one primary.
- **View counting**: aggregate in a stream processor (per-minute per-video counts) and apply batched increments; never \`UPDATE ... SET views = views + 1\` per view on a hot row.`,
    },
    reliability: {
      prompt: 'What fails, and what does the viewer or creator experience? Cover object storage, CDN, transcoder crashes, queue outages, and region loss.',
      reference: `- **Accepted upload never lost**: the upload is "accepted" only after object storage confirms multipart completion; object storage provides high durability. Record status in the DB in the same request; if enqueueing fails afterwards, a periodic **reconciler** finds videos stuck in \`processing\` without jobs and re-enqueues (or use an outbox row written in the same transaction as the status change).
- **Transcoder crash**: lease expiry + retry; deterministic outputs make retries safe. Poison videos go to \`failed\` after N attempts with a creator-visible error.
- **Queue outage**: uploads still complete and are recorded; jobs are enqueued by the reconciler once the broker returns. Processing is delayed, playback is unaffected.
- **Metadata DB down**: playback for cached videos continues (cache + CDN); serve stale cache entries rather than errors (stale-if-error). New uploads fail fast with 503.
- **CDN PoP or provider outage**: DNS/anycast steers to other PoPs; with multi-CDN, the playback API can hand out a different CDN hostname. Players retry segment fetches and can switch variants or hosts.
- **Region loss**: object storage replication to a second region for originals and renditions (cost!) or accept re-transcoding from cross-region-replicated originals only. Stateless services redeploy elsewhere; DB has a cross-region replica with a documented RPO.
- **Partial renditions**: never publish a playlist before its segments exist; write-then-publish ordering prevents 404s mid-playback.

Trade-off: replicating every rendition across regions roughly doubles storage cost; replicating only originals keeps durability of the asset but extends recovery time (RTO) to the time it takes to re-transcode.`,
    },
    security: {
      prompt: 'How do you protect private videos, prevent abuse of uploads, and keep the pipeline safe from malicious files?',
      reference: `- **Access control at the edge**: private/unlisted videos are served with short-lived signed URLs or signed cookies verified by the CDN; video ids are random and unguessable but that is not authorization. Authorization (owner or allowed viewer) is checked by the playback API before issuing the signature.
- **Presigned upload URLs** are scoped to one object key, one content length range and expire quickly; the upload bucket is not publicly readable.
- **Malicious media**: decoders have a long history of parser vulnerabilities. Run transcoders in isolated sandboxes/containers with no credentials beyond the two buckets they need, no inbound network, and resource limits; keep media libraries patched.
- **Abuse**: per-user upload quotas and rate limits; content moderation hooks in the pipeline (out of scope to design but must have a place).
- **API security**: authn on creator endpoints, object-level authorization on every \`videoId\` (BOLA is the classic bug: \`DELETE /v1/videos/{id}\` must check ownership).
- **View-count fraud**: de-duplicate by session, rate-limit per IP/device, and accept that counts are approximate.
- **Secrets**: storage credentials via workload identity rather than static keys in workers.`,
    },
    cost: {
      prompt: 'What dominates cost and which levers reduce it? Compare at least two options for each major cost.',
      reference: `From the estimate: ~34 PB/day egress, ~390 TB/day new storage, ~10 k cores of transcoding.

- **Egress (largest)**: CDN pricing is volume-tiered and negotiated; the levers are hit ratio (shield tier), efficient codecs (newer codecs such as HEVC/AV1 cut bitrate for the same quality but cost much more encode CPU and are not supported by every device — so you store *more* renditions), and sensible default qualities on mobile. Trade-off: every codec added multiplies storage and encode cost to save egress on supported devices.
- **Storage**: lifecycle policies (archive originals, drop unwatched top renditions) vs. paying to keep everything hot. Re-transcoding on demand costs compute and latency for the rare viewer.
- **Compute**: spot/preemptible workers are much cheaper and suit retryable jobs; on-demand capacity for a guaranteed floor. Managed transcoding services trade a per-minute fee for zero fleet operations — usually cheaper at low volume, more expensive at high volume.
- **Metadata tier** is a rounding error at this scale; do not over-engineer it.

Rule of thumb for the discussion: put a number on cost per thousand views (egress + amortized storage + encode) and show how each lever moves it.`,
    },
    evaluation: [
      'Separates the control path (metadata APIs) from the data path (bytes via object storage and CDN), and keeps video bytes off application servers',
      'Estimates egress, storage and transcoding compute with explicit assumptions and shows the arithmetic',
      'Designs an asynchronous, idempotent, retryable transcoding pipeline with leases or acks and a dead-letter path',
      'Explains adaptive bitrate streaming (ladder, manifests, segments) and the segment-length trade-off',
      'Addresses CDN hit ratio, hot videos and the long tail, with an origin shield or equivalent',
      'Protects private videos with signed URLs and checks object-level authorization',
      'Discusses cost levers (codecs, lifecycle tiers, spot compute, managed services) as trade-offs, not absolutes',
    ],
    relatedLessons: [
      'b8-design-video-streaming',
      'b8-sd-method',
      'b8-method-estimation-drills',
      'b5-cache-cdn-http',
      'b5-scale-caching',
      'b5-scale-queues-backpressure',
      'b5-async-kafka-rabbitmq',
      'b6-cloud-storage',
      'b4-coord-distributed-locks',
      'b4-msg-delivery-semantics',
      'b7-res-redundancy-failover',
      'b7-sec-owasp-api',
      'b1-web-http',
      'l4-worker-pool',
      'l4-context-cancel',
      'l5-background-jobs',
    ],
    goImplementation: `Build the pipeline control plane in Go; leave codecs to a battle-tested encoder invoked as a subprocess.

- **Upload service**: \`net/http\` handlers that create the video row and return presigned multipart URLs from your object-store SDK; validate \`sizeBytes\` and content type; \`upload:complete\` is idempotent (same parts → same 202).
- **Worker**: a pool of goroutines (\`errgroup\` with a limit) consuming jobs; each job runs the encoder with \`exec.CommandContext\` so a cancelled context (lease lost, SIGTERM) kills the child process. A heartbeat goroutine extends the lease with a \`time.Ticker\`; if extension fails, cancel the job context.
- **Idempotent outputs**: derive object keys from (videoId, rendition, segment index); upload playlists only after all segments succeed.
- **Reconciler**: a periodic loop that finds \`processing\` videos with missing or expired jobs and re-enqueues them.
- **Testable core**: put the job state machine (\`Next(state, event) (state, error)\`) and the master-playlist writer (a pure function from renditions to text) behind small functions with table-driven tests; inject a fake clock for lease expiry.`,
  },

  // ===========================================================================
  // RIDE SHARING
  // ===========================================================================
  {
    id: 'ch-ride-sharing',
    title: 'Design a ride-sharing service',
    tier: 'advanced',
    summary: 'Ingest high-rate driver locations, find nearby drivers fast, match riders to drivers without double-booking, and run the trip lifecycle reliably.',
    problem: `Design the backend of a ride-hailing app. Riders request a ride from a pickup point; the system finds nearby available drivers, offers the trip to one (or a few), and once a driver accepts, both parties see each other's live location until the trip ends and is paid for.

The challenge combines a very high write rate of ephemeral data (driver locations every few seconds), low-latency geospatial queries, a correctness-critical assignment step (one driver, one trip at a time — never double-booked), and a long-running trip state machine that must survive crashes and flaky mobile networks.`,
    functional: [
      'Drivers go online/offline and send their location every few seconds while online',
      'Riders see an ETA and price estimate, then request a ride from pickup to destination',
      'The system matches the request to a nearby available driver; the driver can accept or decline within a timeout',
      'Rider and driver see each other\'s live location during pickup and the trip',
      'Trip lifecycle: requested → matched → driver arriving → in progress → completed (or cancelled), with fare computed at the end',
      'Trip history for riders and drivers',
    ],
    nonFunctional: [
      'Matching latency: a driver offer within a few seconds of the request',
      'Correctness: a driver is never assigned two active trips; a rider never gets two drivers for one request',
      'High availability per city; an outage in one city/region should not affect others',
      'Location ingest scales to the peak number of online drivers',
      'Trip records are durable (they drive payments and disputes); location pings are ephemeral',
      'Tolerant of mobile networks: duplicate requests and reconnects are normal',
    ],
    clarifyingQuestions: [
      { q: 'What scale should we plan for?', a: 'Assume 1 M drivers online at global peak, 10 M trips/day, and the same order of rider sessions. These are planning assumptions.' },
      { q: 'How often do drivers send location?', a: 'Every 4 s while online. More often improves map smoothness and ETA accuracy but multiplies ingest cost and battery use.' },
      { q: 'Is pricing (surge) in scope?', a: 'Optional. A price estimate is needed; surge based on supply/demand per area is an extension you can discuss.' },
      { q: 'One offer at a time, or broadcast to several drivers?', a: 'Your choice — state it. Sequential offers are fair and simple but slower; parallel offers are faster but need a first-accept-wins guard.' },
      { q: 'Do we store full location history?', a: 'Keep the trip route (for fare and disputes) durably; raw pings of idle drivers can be kept briefly for analytics or dropped.' },
      { q: 'Is payment processing in scope?', a: 'Out of scope beyond emitting a "trip completed with fare" event that a payment system consumes idempotently.' },
      { q: 'Multiple cities and regions?', a: 'Yes. Rides are local: a trip never spans cities, which is a natural partitioning boundary.' },
    ],
    estimation: {
      prompt: 'Estimate location-update QPS (average and peak), trip request QPS, geo-index memory, inbound bandwidth, and storage for trips and routes. State every assumption.',
      reference: `### Assumptions (planning numbers)
- 1 M drivers online at peak; average online drivers over the day 400 k.
- Location update every 4 s, ~200 bytes per update on the wire (JSON/protobuf + headers over an existing WebSocket).
- 10 M trips/day; peak-to-average 3×; average trip 20 min.
- A stored route point ~50 bytes; trip record ~2 KB.

### Location ingest
- Peak: 1e6 / 4 s = **250 k updates/s**. Average: 4e5 / 4 = **100 k updates/s**.
- Inbound bandwidth at peak: 250 k × 200 B = 50 MB/s ≈ **400 Mbps** — modest; the challenge is request rate and connection count (1 M concurrent WebSockets), not bytes.
- Connection count: at an assumed ~50 k connections per gateway instance (depends on memory and tuning — measure), ~20 instances at peak plus headroom for failover.

### Geo index
- Current position for 1 M drivers × ~100 bytes (id, lat/lng, status, timestamp, index overhead) ≈ **100 MB**. It fits in memory on one machine; we partition for write throughput and isolation (per city), not for size.

### Trips
- 10 M / 86,400 ≈ **116 requests/s** average, ~350/s at peak. Each request triggers a nearby-drivers query and a few offer messages — low QPS compared with location ingest.
- Trip records: 10 M × 2 KB = 20 GB/day ≈ **7.3 TB/year**.
- Trip routes: a point every 4 s for 20 min = 300 points × 50 B = 15 KB/trip → 10 M × 15 KB = **150 GB/day** ≈ 55 TB/year. Good fit for object storage or a time-series/wide-column store, not the OLTP database.
- Raw pings of all drivers (if kept): 100 k/s avg × 86,400 × 50 B ≈ **430 GB/day** — keep for a short retention window or sample.

Takeaway: the write-heavy, ephemeral location stream and the low-QPS, correctness-critical trip path need different storage and different guarantees.`,
    },
    api: {
      prompt: 'Design the rider and driver APIs, including the real-time channel for driver locations and offers. Include payloads, status codes and how duplicates are handled.',
      reference: `### Rider (HTTPS)
\`\`\`
POST /v1/estimates                       → 200
{ "pickup": {"lat": 52.52, "lng": 13.405}, "dropoff": {"lat": 52.50, "lng": 13.39}, "product": "standard" }
← { "estimateId": "est_...", "fare": {"amount": 1450, "currency": "EUR"}, "pickupEtaSec": 240, "expiresAt": "..." }

POST /v1/trips   Idempotency-Key: 7f0c...  → 201 Created (or 200 with the same trip on replay)
{ "estimateId": "est_...", "paymentMethodId": "pm_..." }
← { "tripId": "t_...", "status": "requested" }

GET  /v1/trips/{tripId}                  → 200 { "status": "driver_arriving", "driver": {...}, "driverLocation": {...}, "etaSec": 180 }
POST /v1/trips/{tripId}:cancel           → 200 | 409 (already completed)
\`\`\`
- The rider subscribes to trip updates over a WebSocket or server-sent events instead of polling \`GET\`.
- 409 if the rider already has an active trip; 410 if the estimate expired; 422 for unserviceable areas.

### Driver (WebSocket, one long-lived connection)
\`\`\`
→ {"type":"status","online":true}
→ {"type":"loc","seq":1832,"lat":52.5201,"lng":13.4049,"heading":90,"speed":8.3,"ts":1766491200123}
← {"type":"offer","offerId":"o_...","tripId":"t_...","pickup":{...},"expiresInSec":15}
→ {"type":"offer_response","offerId":"o_...","accept":true}
← {"type":"offer_result","offerId":"o_...","assigned":true}      // or assigned:false if the offer expired / was taken
→ {"type":"trip_event","tripId":"t_...","event":"arrived","eventId":"ev_..."}
\`\`\`
- Location messages carry a monotonically increasing \`seq\` and a device timestamp so the server drops out-of-order or stale updates after reconnects.
- Trip events carry an \`eventId\` so a retried "start trip" after a dropped connection is applied once.

**Alternative**: drivers could POST location batches over HTTPS every few seconds (simpler infrastructure, worse latency for offers, more request overhead). gRPC bidirectional streaming is another option for native apps.`,
    },
    schema: {
      prompt: 'Which data lives where? Design the trip schema with keys and indexes, and the representation of live driver locations.',
      reference: `### Live locations (ephemeral, in memory)
- Per city: a geo index of available drivers, e.g. a Redis sorted set used through the GEO commands (\`GEOADD\`, \`GEOSEARCH ... BYRADIUS\`), keyed \`drivers:{city}:available\`, plus a hash \`driver:{id}\` with status, last seq, last ts and vehicle type. Entries with a stale timestamp are ignored or swept.
- Alternative: an in-process grid of geohash/H3 cells owned by location-service shards (consistent hashing by cell). Faster and no extra hop, but you build replication and rebalancing yourself.

### Trips (durable, PostgreSQL per region)
\`\`\`sql
CREATE TABLE trips (
  id              uuid PRIMARY KEY,
  city_id         int  NOT NULL,
  rider_id        bigint NOT NULL,
  driver_id       bigint,
  status          text NOT NULL,    -- requested|matched|arriving|in_progress|completed|cancelled
  pickup          point NOT NULL,
  dropoff         point NOT NULL,
  fare_cents      int,
  currency        char(3),
  idempotency_key text NOT NULL,
  version         int NOT NULL DEFAULT 0,      -- optimistic concurrency for state transitions
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rider_id, idempotency_key)
);
-- at most one active trip per driver and per rider (enforced by the database, not by hope)
CREATE UNIQUE INDEX one_active_trip_per_driver ON trips (driver_id)
  WHERE status IN ('matched','arriving','in_progress');
CREATE UNIQUE INDEX one_active_trip_per_rider ON trips (rider_id)
  WHERE status IN ('requested','matched','arriving','in_progress');
CREATE INDEX trips_rider_history  ON trips (rider_id, created_at DESC);
CREATE INDEX trips_driver_history ON trips (driver_id, created_at DESC);

CREATE TABLE trip_events (            -- append-only audit of the state machine
  trip_id  uuid REFERENCES trips(id),
  event_id text,
  event    text NOT NULL,
  at       timestamptz NOT NULL,
  PRIMARY KEY (trip_id, event_id)       -- dedups retried events
);
\`\`\`
- Partial unique indexes make double-booking impossible at the storage layer even if two matchers race.
- Routes: append points to a stream (Kafka) and compact them into one object per trip in object storage at trip end.
- Drivers, riders, vehicles: ordinary relational tables owned by their own services.`,
    },
    highLevel: {
      prompt: 'Sketch the location ingest path and the request/match/accept path. Where do the WebSocket connections terminate? What is in memory vs durable?',
      reference: {
        nodes: [
          { id: 'rider', kind: 'client', label: 'Rider app', x: 80, y: 170 },
          { id: 'driver', kind: 'client', label: 'Driver app', x: 80, y: 450 },
          { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 260, y: 170, replicas: 3 },
          { id: 'lb', kind: 'load-balancer', label: 'WebSocket LB (L4)', x: 260, y: 450, replicas: 2 },
          { id: 'trip', kind: 'go-service', label: 'Trip service (Go)', x: 470, y: 170, replicas: 4 },
          { id: 'loc', kind: 'go-service', label: 'Driver gateway / location (Go)', x: 470, y: 450, replicas: 24, config: { conns: '~50k per instance (assumed)' } },
          { id: 'match', kind: 'microservice', label: 'Matching (per city)', x: 660, y: 310, replicas: 4 },
          { id: 'geo', kind: 'redis', label: 'Geo index per city', x: 680, y: 520, replicas: 3 },
          { id: 'db', kind: 'postgres', label: 'Trips DB (per region)', x: 680, y: 80, replicas: 2 },
          { id: 'bus', kind: 'kafka', label: 'Location + trip events', x: 900, y: 450, replicas: 3 },
          { id: 'pricing', kind: 'microservice', label: 'Pricing & ETA', x: 900, y: 260, replicas: 3 },
          { id: 'push', kind: 'external-api', label: 'Push (APNs / FCM)', x: 900, y: 90 },
        ],
        edges: [
          { id: 'r1', from: 'rider', to: 'gw', protocol: 'https' },
          { id: 'r2', from: 'gw', to: 'trip', protocol: 'grpc' },
          { id: 'r3', from: 'trip', to: 'pricing', protocol: 'grpc', label: 'fare + ETA' },
          { id: 'r4', from: 'trip', to: 'db', protocol: 'sql', label: 'trip state (unique active trip)' },
          { id: 'r5', from: 'trip', to: 'match', protocol: 'grpc', label: 'find driver' },
          { id: 'r6', from: 'match', to: 'geo', protocol: 'redis', label: 'GEOSEARCH nearby available' },
          { id: 'r7', from: 'match', to: 'loc', protocol: 'grpc', label: 'send offer to driver connection' },
          { id: 'd1', from: 'driver', to: 'lb', protocol: 'websocket' },
          { id: 'd2', from: 'lb', to: 'loc', protocol: 'websocket' },
          { id: 'd3', from: 'loc', to: 'geo', protocol: 'redis', label: 'GEOADD current position' },
          { id: 'd4', from: 'loc', to: 'bus', protocol: 'kafka', async: true, label: 'pings, keyed by driver' },
          { id: 'd5', from: 'loc', to: 'trip', protocol: 'grpc', label: 'accept / trip events' },
          { id: 'd6', from: 'bus', to: 'pricing', protocol: 'kafka', async: true, label: 'supply/demand per cell' },
          { id: 'd7', from: 'trip', to: 'push', protocol: 'https', async: true, label: 'notify rider' },
        ],
        flows: [
          {
            id: 'f-loc',
            name: 'Driver location update',
            steps: [
              { edge: 'd1', note: 'loc message every 4 s' },
              { edge: 'd2' },
              { edge: 'd3', note: 'drop if seq <= last seq' },
              { edge: 'd4', note: 'async: route history, surge inputs' },
            ],
          },
          {
            id: 'f-match',
            name: 'Request, match, accept',
            steps: [
              { edge: 'r1', note: 'POST /v1/trips with Idempotency-Key' },
              { edge: 'r2' },
              { edge: 'r4', note: 'insert trip (requested)' },
              { edge: 'r5' },
              { edge: 'r6', note: 'k nearest available drivers' },
              { edge: 'r7', note: 'offer to best candidate, 15 s timeout' },
              { edge: 'd2', reverse: true },
              { edge: 'd1', reverse: true, note: 'offer shown to driver' },
              { edge: 'd1', note: 'accept' },
              { edge: 'd2' },
              { edge: 'd5' },
              { edge: 'r4', note: 'conditional UPDATE ... WHERE status=requested; unique index blocks double booking' },
              { edge: 'd7', note: 'rider notified' },
            ],
          },
        ],
      },
      explanation: `The design splits into two paths with different guarantees:

- **Location path** (high rate, ephemeral): driver WebSockets terminate on a horizontally scaled driver gateway behind an L4 load balancer. Each update overwrites the driver's position in a per-city in-memory geo index and is published asynchronously to a log for route history and supply/demand analytics. Losing a ping is harmless — another arrives in 4 s — so this path favors availability and latency over durability.
- **Trip path** (low rate, correctness-critical): the trip service owns the state machine in PostgreSQL. Matching reads candidates from the geo index (possibly slightly stale — acceptable) and sends an offer through the gateway holding the driver's connection. The **assignment** is a conditional write in the database guarded by partial unique indexes, so even racing matchers cannot double-book.

**Partitioning by city/region** keeps the blast radius small and matches the domain (trips are local). Cities near region boundaries and very large metros may need finer partitions (cells).

**Alternatives and trade-offs**
- *In-memory geo grid inside the matching service* (sharded by geohash/H3 cell) instead of Redis: fewer hops, more control over ranking, but you own replication and rebalancing.
- *Parallel offers* to the top 3 drivers cut matching latency but annoy drivers who lose races; the DB guard keeps it correct either way.
- *Batch matching* (collect requests for a second or two and solve an assignment problem per area) gives globally better matches than greedy nearest-driver at the cost of a small added delay.
- The driver gateway needs a way to find "which instance holds driver X's connection": a connection registry in Redis (driver → instance) or routing offers through a per-driver topic.`,
    },
    lowLevel: {
      prompt: 'Detail the matching algorithm, the geospatial lookup, and the trip state machine. How do you prevent double assignment and handle offer timeouts?',
      reference: `### Geospatial lookup
- Encode positions with a hierarchical cell scheme: **geohash** (string prefixes = nested rectangles) or **H3** (hexagonal cells with uniform neighbor distances). To find drivers near a point, compute the pickup cell plus its neighbors at a resolution where the search radius covers ~1–2 rings, then filter by exact distance. Redis GEO uses a geohash-derived score in a sorted set and does this for you.
- Rank candidates by **ETA**, not straight-line distance (rivers, one-way streets): take the nearest k by distance (e.g. 10), then ask the ETA service for road-network times.

### Matching (greedy, sequential offers)
1. Load candidates: available, right vehicle type, not currently holding an offer.
2. Reserve the best candidate with a short **offer lease**: \`SET offer:{driverId} {tripId} NX PX 15000\` — prevents two trips offering the same driver concurrently.
3. Send the offer; wait for accept, decline or timeout.
4. On accept: transactional update
   \`UPDATE trips SET driver_id=$1, status='matched', version=version+1 WHERE id=$2 AND status='requested'\` — 0 rows means the rider cancelled or another path matched; the partial unique index rejects a driver with another active trip. Mark the driver unavailable in the geo index.
5. On decline/timeout: release the lease and try the next candidate; after N attempts or T seconds, tell the rider no drivers are available.

The Redis lease is an optimization (avoids pointless offers); **the database constraint is the correctness guarantee** — a lease can expire during a GC pause or network hiccup, the unique index cannot be bypassed.

### Trip state machine
\`requested → matched → arriving → in_progress → completed\`, with \`cancelled\` reachable from the first three. Every transition is a conditional update on (status, version) plus an insert into \`trip_events\` keyed by the client's \`eventId\` in the same transaction — duplicate "start trip" messages after reconnects become no-ops. Completion computes the fare from the stored route and emits \`TripCompleted\` through an outbox for the payment system.

### Location freshness
Drop updates whose \`seq\` is not greater than the stored one; treat drivers with no update for ~30 s as unavailable (heartbeat-based failure detection).`,
    },
    scalability: {
      prompt: 'How does the system scale to more cities and more drivers? What are the hot spots (airports, stadiums, rush hour) and how do you handle them?',
      reference: `- **Location ingest** scales horizontally: the gateway is stateless apart from connections; add instances and rebalance connections gradually (clients reconnect with jitter to avoid thundering herds after a deploy).
- **Geo index**: partition by city first; split large metros by cell ranges onto separate shards. 100 MB of state is tiny — the limit is update rate per shard (~tens of thousands of writes/s per Redis primary is a reasonable planning figure, but measure). Coalescing (only write when the driver moved more than a few meters or every Nth update) cuts writes substantially.
- **Hot spots**: an airport or stadium concentrates demand and drivers in a few cells. Use finer cells there, queue-based dispatch (airport driver queues are first-in-first-out by policy), and batch matching to avoid many matchers fighting over the same drivers.
- **Trip DB**: ~350 writes/s peak plus state transitions is comfortable for one PostgreSQL primary per region; shard by city when needed. History reads go to replicas.
- **Fan-out of live location to riders**: only the matched rider subscribes to a driver's position — a 1:1 stream, not a broadcast — so cost scales with active trips, not with all drivers.
- **Surge/pricing** consumes the event log per cell with windowed aggregation; it is off the critical path and can lag a little.

Trade-off: per-city partitioning gives isolation and simple locality, but cross-city features (a trip from city A to airport in city B) need explicit handling at the boundary.`,
    },
    reliability: {
      prompt: 'Walk through failures: a gateway instance dies, Redis shard fails, matching crashes mid-offer, the DB fails over, a region goes down, the phone loses connectivity mid-trip.',
      reference: `- **Gateway instance dies**: its ~50 k drivers reconnect (with jittered backoff) to other instances through the L4 LB; the connection registry is updated; positions resume within seconds. Offers in flight time out and are retried with the next candidate.
- **Geo index shard fails**: fail over to its replica (asynchronous replication can lose the last few seconds of positions — harmless, they refresh in 4 s). The index is **rebuildable** from the next round of pings, so no backups are needed for it.
- **Matcher crashes mid-offer**: offer leases expire; the trip remains \`requested\` in the DB; a sweeper re-drives requested trips older than a few seconds without an active offer. Idempotent trip creation (Idempotency-Key) means a rider retrying does not create a second trip.
- **Driver accepts twice / network duplicates**: conditional update + unique index → one assignment; the second response returns the existing result.
- **DB primary failover**: trip writes fail for the failover window; clients retry with the same keys; live location continues independently (graceful degradation: riders still see cars on the map).
- **Region down**: cities are pinned to a home region; a warm standby region with replicated trip data can take over (RPO = replication lag). Active trips continue on the apps' local state and resync.
- **Phone offline mid-trip**: the driver app buffers events with eventIds and route points with timestamps and uploads them on reconnect; fare calculation tolerates gaps (interpolate or fall back to map distance).

Trade-off: strong consistency is reserved for assignment and trip state; everything location-related is deliberately eventually consistent.`,
    },
    security: {
      prompt: 'What are the main security and privacy risks? Consider location privacy, spoofed GPS, account takeover, and authorization between riders and drivers.',
      reference: `- **Location privacy**: precise location is sensitive personal data. Riders see a driver's location only while matched; drivers see a rider's exact pickup only after accepting. Retain raw pings briefly; anonymize/aggregate for analytics; restrict internal access with audited tooling.
- **Authorization (BOLA)**: \`GET /v1/trips/{id}\` must verify the caller is that trip's rider or driver; trip ids are random UUIDs but that is not access control.
- **GPS spoofing / fraud**: plausibility checks on speed and jumps between consecutive points, device attestation where available, and anomaly detection on fares and routes.
- **Authentication**: short-lived access tokens for APIs and the WebSocket (validated at connect and periodically re-validated); driver accounts need stronger verification (documents, 2FA).
- **Abuse and DoS**: rate-limit trip requests and cancellations per account and device; limit WebSocket message rates per connection; cap message size.
- **Payments data** never flows through the trip service beyond a payment method reference token.
- **Transport**: TLS for client traffic, mTLS or workload identity between services.`,
    },
    cost: {
      prompt: 'What drives cost here and how would you reduce it without hurting matching quality?',
      reference: `- **Location ingest and connections** dominate compute: 1 M persistent connections and 250 k msgs/s at peak. Levers: adaptive update frequency (every 4 s while en route, every 10–15 s while idle and stationary), binary encoding (protobuf) instead of JSON, and write coalescing into the geo index. Trade-off: less frequent updates → slightly stale candidate positions and less smooth maps.
- **Event log storage**: keeping every ping costs ~430 GB/day; short retention plus per-trip compacted routes in object storage keeps what matters for fares and disputes cheaply.
- **Maps/ETA**: third-party routing APIs are often priced per request; cache ETAs between cell pairs for short periods and only compute road ETAs for the top-k candidates.
- **Managed Redis vs self-run in-memory grid**: managed costs more per GB but saves operations; the in-process grid is cheapest at scale but is engineering effort you must justify.
- **Regional footprint**: running every region active-active doubles infrastructure; warm standby is cheaper at the price of a longer recovery time.`,
    },
    evaluation: [
      'Separates the high-rate ephemeral location path from the low-rate durable trip path and justifies different consistency for each',
      'Estimates location-update QPS, connection count, geo-index memory and storage with explicit assumptions',
      'Uses a sensible geospatial index (geohash/H3/Redis GEO) with neighbor-cell search and ETA-based ranking',
      'Prevents double assignment with a database-level guarantee (conditional update, unique constraint), not just a cache lock',
      'Models the trip lifecycle as a state machine with idempotent transitions and duplicate-safe client events',
      'Partitions by city/region and handles hot spots and connection rebalancing',
      'Covers failure scenarios (gateway, geo shard, matcher, DB failover, offline phones) and location-privacy controls',
    ],
    relatedLessons: [
      'b8-design-ride-sharing',
      'b8-sd-method',
      'b8-method-estimation-drills',
      'b4-coord-distributed-locks',
      'b4-coord-failure-detection',
      'b4-dist-sagas-idempotency',
      'b4-dtx-outbox-cdc',
      'b4-repl-consistent-hashing',
      'b5-part-partition-keys',
      'b3-db-mvcc-locking',
      'b3-access-redis-structures',
      'b6-traffic-service-discovery',
      'b7-sec-owasp-api',
      'b7-res-bulkheads-degradation',
      'l5-websockets',
      'l5-websocket-hub',
      'l4-select-timeouts',
      'l4-context-cancel',
    ],
    goImplementation: `Implement the core pieces as small, testable Go packages:

- **Geohash**: \`Encode(lat, lng float64, precision int) string\` and \`Neighbors(hash string) []string\`; table-driven tests against known coordinates. A \`Grid\` (map from cell to set of driver ids, guarded by a \`sync.RWMutex\`, or sharded maps to reduce contention) with \`Update(driverID, lat, lng, seq)\` that ignores stale \`seq\` and \`Nearby(lat, lng, k)\` that searches the cell and its neighbors.
- **Driver gateway**: one goroutine per WebSocket connection for reads plus a writer goroutine fed by a buffered channel (drop or disconnect slow consumers — backpressure). A registry \`map[driverID]chan<- Message\` lets matching deliver offers.
- **Offer with timeout**: \`select\` on the driver's response channel, \`time.After\`/context deadline, and \`ctx.Done()\`; release the lease on every exit path with \`defer\`.
- **Trip state machine**: \`func Transition(t Trip, ev Event) (Trip, error)\` as a pure function with exhaustive tests; persistence executes it as \`UPDATE ... WHERE id=$1 AND status=$2 AND version=$3\` and treats 0 rows affected as a conflict.
- **Determinism**: inject a clock and a seeded random source so matching and timeout tests are reproducible.`,
  },
]
