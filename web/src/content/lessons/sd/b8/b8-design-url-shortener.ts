import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-design-url-shortener',
  moduleId: 'b8-m2-foundational-designs',
  title: 'Designing a URL shortener',
  minutes: 22,
  glossary: ['sd-base62', 'sd-snowflake-id', 'sd-ticket-server', 'sd-negative-caching', 'sd-cache-aside'],
  objectives: [
    'Walk the URL-shortener design challenge end to end with stated numbers',
    'Compare four id-generation strategies (random + unique insert, counter ranges, Snowflake-style ids, hashing the URL) and pick one for given requirements',
    'Design a redirect path dominated by cache hits, and keep analytics off it',
    'Choose between 301 and 302, and handle expiry, deletion and malicious URLs',
    'Implement base62 encoding and a Snowflake-style id generator with an injected clock in Go',
  ],
  skills: ['system-design', 'scalability', 'databases'],
  intro: md(
    "A URL shortener is the \"hello world\" of system design because it is small enough to finish in one session and still has real decisions in it. `b8-sd-method` used it to demonstrate the method. This lesson goes further into the two parts that decide the design: **how codes are generated** and **how redirects stay fast** when they outnumber link creation by 100 to 1. It follows the steps of the `ch-url-shortener` design challenge, so sketch your own answer there first if you want to compare.",
    "The functional requirements fit in one line: create a short code for a long URL, and redirect the code to the URL. The non-functional ones carry the design: redirects in tens of milliseconds and highly available, codes unique forever and not trivially enumerable, analytics allowed to lag by minutes, and abuse (phishing and malware links) kept under control.",
  ),
  analogy: md(
    "A coat check. Handing in a coat (creating a link) happens once; claiming it (redirecting) can happen many times. The ticket number must never be given to two coats (uniqueness), a short ticket is easier to carry (short codes), and if tickets are just 1, 2, 3 a stranger can guess the next one and claim someone else's coat (enumeration). A busy coat check keeps the most-claimed coats near the counter (the cache) and the rest in the back room (the database).",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'consistent-hashing' } },
    caption: md(
      "When the cache (or the link table) outgrows one node, codes are spread across nodes by hashing. With consistent hashing, adding a node moves only the keys in one arc of the ring instead of reshuffling everything, so a cache resize does not empty the whole cache at once. Add and remove nodes and watch how many keys move.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'scale', props: { scenario: 'add-cache' } },
      caption: md(
        "The redirect path in numbers: with no cache every redirect hits the database. Raise the cache hit rate and watch database utilization and p99 latency fall. Redirects are a near-ideal cache workload: tiny values, immutable once created, and heavily skewed toward popular links. A queueing simulation with documented assumptions.",
      ),
    },
  ],
  internals: md(
    "### Requirements and numbers (from the challenge)",
    "Assumptions: 100M new links per month, 100:1 reads to writes, peak 5× average, about 500 B per record, 5-year retention. That gives about **39 writes/s** (200/s peak), about **3,900 redirects/s** (20,000/s peak), about **3 TB** of links over 5 years before replication, and a hot set of about **5 GB** for the 10M most-clicked links. Conclusion: one database primary is enough for writes for years; the read path and the code generator are the design.",
    "### Id generation: four strategies",
    "1. **Random code + unique insert.** Generate 7 random base62 characters (62^7 ≈ 3.5 × 10^12 codes) and `INSERT`; on a unique-key violation, retry. No coordination and not enumerable. After 6 × 10^9 links only about 0.2% of the space is used, so retries are rare. Cost: one extra round trip on the rare collision, and you need a good random source (`crypto/rand`).\n2. **Counter ranges (ticket server).** A database sequence hands each app instance a block of, say, 10,000 ids; the instance encodes them in base62 locally. Short codes, no collisions, one database call per 10,000 links. Cost: codes are sequential and guessable unless you pass them through a reversible scramble (a keyed permutation of the 64-bit space), and an instance that crashes wastes the rest of its block (harmless). Flickr described a ticket-server approach for its primary keys.\n3. **Snowflake-style ids.** Each node builds a 64-bit id from a millisecond timestamp, a node id and a per-millisecond sequence (Twitter's original Snowflake used 41 + 10 + 12 bits). No coordination after node ids are assigned, and ids sort by time. Cost: about 11 base62 characters (too long for a *short* link), clock steps backward must be handled, and node ids need assigning.\n4. **Hash the long URL** (for example the first 43 bits of SHA-256, in base62). The same URL always maps to the same code, which deduplicates for free. Cost: different owners share one code (and one set of analytics, and one delete button), and truncated hashes collide, so you still need collision handling.",
    "For this challenge's requirements (short, unique forever, not enumerable, per-owner links) **random + unique insert** or **counter ranges + scramble** both fit. Snowflake ids fit better as internal primary keys than as public short codes.",
    "### The redirect path",
    "`GET /{code}` → cache → (on miss) read replica → fill cache → `302 Location: ...`. Links are immutable, so cache entries can live for hours: the only invalidation event is deletion or expiry, and both can delete the cache key directly. Cache unknown codes briefly too (**negative caching**, say 60 s), or a bot scanning random codes turns into database load.",
    "### 301 or 302?",
    "A **301 Moved Permanently** is cacheable by default (RFC 9110 calls it heuristically cacheable), and browsers commonly keep it for a long time, so repeat clicks often never reach you: cheaper, but you lose click counts and cannot disable a link for clients that cached it. A **302 Found** (or 307) is cached only when the response says so explicitly, so every click is counted and deletions take effect. The challenge chooses 302 because analytics and the ability to disable abusive links matter more than the saved traffic.",
    "### Analytics off the hot path",
    "The redirect handler emits a click event (code, time, coarse referrer and country) to a log such as Kafka **without waiting**, and returns. Consumers aggregate per link per day and upsert counts. If the log is unavailable, the handler drops events (the requirement tolerates a small loss) rather than failing the redirect.",
  ),
  deepDive: md(
    "### API and data model",
    fence(`POST /v1/links   {"url": "...", "alias": "optional", "expiresAt": "optional"}
                 Idempotency-Key: <client uuid>
  → 201 {"code": "aZ3kP9q", "shortUrl": "https://s.example.com/aZ3kP9q"}
  → 400 invalid URL · 409 alias taken · 422 blocked domain · 429 rate limited
GET /{code}      → 302 Location: <long url>   · 404 unknown · 410 expired/deleted
DELETE /v1/links/{code}   → 204
GET /v1/links/{code}/stats?from=...&to=...  → daily clicks`, 'text'),
    fence(`links(code text PRIMARY KEY, long_url text NOT NULL, owner_id bigint,
      created_at timestamptz, expires_at timestamptz, deleted_at timestamptz)
INDEX links_owner (owner_id, created_at DESC)   -- "my links" pages
daily_clicks(code text, day date, clicks bigint, PRIMARY KEY (code, day))
id_blocks(next bigint)  -- only for the counter-range strategy`, 'sql'),
    "### Deep dive: custom aliases",
    "Aliases share the `code` namespace, so a unique insert settles races between two users asking for `launch`. Reserve words that would collide with routes (`v1`, `api`, `login`) and keep a minimum length so aliases cannot squat on short generated codes.",
    "### Deep dive: abuse",
    "Shorteners hide destinations, which makes them attractive for phishing. Check new URLs against a blocklist or a reputation service such as Google Safe Browsing with a short **timeout**. If the check is slow, create the link in a pending state and check it asynchronously. Re-scan popular links periodically and disable flagged ones (another reason for 302). Rate-limit anonymous creation per IP (see `b8-design-rate-limiter`).",
    "### Bottlenecks and failures",
    "- **Hot link** (a link in a viral post): one cache key gets a large share of traffic. Keep an in-process LRU of the top few thousand codes in each app instance in front of Redis.\n- **Redis down:** redirects fall through to the replicas, which must be sized for some miss traffic, or the service sheds load. Redirect availability depends on the cache *and* replica capacity.\n- **Primary down:** creates fail until failover; redirects continue from cache and replicas. That matches the requirement that creation may be less available than redirects.\n- **Replica lag:** a link created a moment ago may not be on the replica yet. On a miss for a code younger than the lag window, read from the primary, or write the new mapping into the cache at creation time.",
    "### Trade-offs summary",
    "Single primary over sharding (39 writes/s). Random or range-plus-scramble codes over Snowflake (shortness) and over hashing (per-owner links). 302 over 301 (analytics and takedowns). Asynchronous analytics over synchronous counters (redirect latency). Each would flip under different requirements, which is the point of stating them.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'URL shortener: reference design with analytics and abuse checks',
        design: {
          nodes: [
            { id: 'user', kind: 'client', label: 'Browsers and API clients', x: 70, y: 280 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer (TLS)', x: 230, y: 280, replicas: 2 },
            { id: 'svc', kind: 'go-service', label: 'Shortener (stateless Go)', x: 430, y: 280, replicas: 3, config: { codes: '7-char base62, random + unique insert', localLRU: 'top 10K codes' } },
            { id: 'cache', kind: 'redis', label: 'Redis (code → url)', x: 660, y: 100, replicas: 2, config: { ttl: '24h ± jitter', negativeTTL: '60s' } },
            { id: 'db', kind: 'postgres', label: 'Postgres links (primary + replicas)', x: 690, y: 290, replicas: 3, config: { size: '≈3 TB over 5 years' } },
            { id: 'safe', kind: 'external-api', label: 'URL reputation service', x: 430, y: 80, config: { timeout: '300ms', onTimeout: 'create as pending, recheck async' } },
            { id: 'log', kind: 'kafka', label: 'Kafka (click events)', x: 430, y: 470, replicas: 3 },
            { id: 'agg', kind: 'worker', label: 'Click aggregator', x: 690, y: 470, replicas: 2 },
            { id: 'stats', kind: 'postgres', label: 'Analytics DB (daily_clicks)', x: 900, y: 470, replicas: 2 },
            { id: 'mon', kind: 'monitoring', label: 'Metrics and traces', x: 900, y: 150 },
          ],
          edges: [
            { id: 'u-lb', from: 'user', to: 'lb', protocol: 'https' },
            { id: 'lb-s', from: 'lb', to: 'svc', protocol: 'http' },
            { id: 's-c', from: 'svc', to: 'cache', protocol: 'redis', label: 'GET/SET code' },
            { id: 's-db', from: 'svc', to: 'db', protocol: 'sql', label: 'insert / miss reads' },
            { id: 's-safe', from: 'svc', to: 'safe', protocol: 'https', label: 'check new URL' },
            { id: 's-log', from: 'svc', to: 'log', protocol: 'kafka', async: true, label: 'click event' },
            { id: 'log-agg', from: 'log', to: 'agg', protocol: 'kafka', async: true },
            { id: 'agg-stats', from: 'agg', to: 'stats', protocol: 'sql', label: 'upsert per day' },
            { id: 's-mon', from: 'svc', to: 'mon', protocol: 'otlp', async: true },
            { id: 'agg-mon', from: 'agg', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'redirect', name: 'GET /{code} (cache hit)', steps: [
                { edge: 'u-lb', note: 'GET /aZ3kP9q' },
                { edge: 'lb-s' },
                { edge: 's-c', note: 'hit for most requests' },
                { edge: 's-c', reverse: true },
                { edge: 's-log', note: 'fire-and-forget click event' },
                { edge: 'lb-s', reverse: true },
                { edge: 'u-lb', reverse: true, note: '302 Location: https://...' },
              ],
            },
            {
              id: 'miss', name: 'GET /{code} (cache miss)', steps: [
                { edge: 'u-lb' },
                { edge: 'lb-s' },
                { edge: 's-c', note: 'miss' },
                { edge: 's-c', reverse: true },
                { edge: 's-db', note: 'SELECT long_url ... (replica)' },
                { edge: 's-db', reverse: true },
                { edge: 's-c', note: 'fill cache (or a negative entry for unknown codes)' },
                { edge: 's-c', reverse: true },
                { edge: 'lb-s', reverse: true },
                { edge: 'u-lb', reverse: true, note: '302 or 404' },
              ],
            },
            {
              id: 'create', name: 'POST /v1/links', steps: [
                { edge: 'u-lb' },
                { edge: 'lb-s' },
                { edge: 's-safe', note: 'reputation check, 300 ms timeout' },
                { edge: 's-safe', reverse: true },
                { edge: 's-db', note: 'INSERT random code; retry on unique violation' },
                { edge: 's-db', reverse: true },
                { edge: 'lb-s', reverse: true },
                { edge: 'u-lb', reverse: true, note: '201 Created' },
              ],
            },
            {
              id: 'clicks', name: 'Click analytics', steps: [
                { edge: 's-log', note: 'event published after the redirect' },
                { edge: 'log-agg', note: 'consumer group, batched' },
                { edge: 'agg-stats', note: 'UPSERT daily_clicks' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Play the four flows. The redirect touches only the load balancer, the service and Redis in the common case; the click event leaves asynchronously and the redirect never waits for it. The reputation check is on the *create* path only, with a timeout. Analytics have their own database, so heavy stats queries cannot slow down redirects. Then try a failure: if Kafka is down, redirects still work and some click counts are lost, which the requirements accept.",
    ),
  },
  tradeoffs: md(
    "- **Random codes vs counter ranges.** Random: no shared state, not enumerable, rare retries. Ranges: no retries and denser (shorter) codes, but sequential unless scrambled, and the sequence is shared state (cheap, since it is touched once per block).\n- **Snowflake ids vs short codes.** Snowflake ids are great primary keys (time-ordered, generated locally) but about 11 base62 characters. If shortness is the product, use 7-character codes and keep Snowflake ids internal if you need them at all.\n- **Hashing the URL.** Free deduplication and idempotency for identical URLs, at the cost of shared codes between owners and collision handling. Fits a single-tenant or internal shortener; not this challenge.\n- **301 vs 302.** 301 saves traffic and latency for repeat visitors; 302 keeps analytics and takedowns working.\n- **Relational vs key-value store.** All hot access is by primary key, so a key-value store fits well. Postgres also fits at 3 TB and adds constraints, owner queries and transactions; at much larger scale, partition by hash of the code.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"errors"
	"fmt"
	"strings"
	"time"
)

const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

// Encode writes n in base62, most significant digit first.
func Encode(n uint64) string {
	if n == 0 {
		return "0"
	}
	var buf [11]byte // 62^11 > 2^64, so 11 digits always suffice
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = alphabet[n%62]
		n /= 62
	}
	return string(buf[i:])
}

// Decode reverses Encode; it rejects characters outside the alphabet.
func Decode(s string) (uint64, error) {
	var n uint64
	for _, c := range s {
		d := strings.IndexRune(alphabet, c)
		if d < 0 {
			return 0, fmt.Errorf("invalid character %q", c)
		}
		n = n*62 + uint64(d)
	}
	return n, nil
}

// Snowflake-style layout: 41 bits of milliseconds since a custom epoch,
// 10 bits of node id, 12 bits of per-millisecond sequence.
const (
	nodeBits = 10
	seqBits  = 12
	maxSeq   = 1<<seqBits - 1
)

var epoch = time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)

type Generator struct {
	node   uint64
	now    func() time.Time // injected: tests and examples use a fake clock
	lastMs int64
	seq    uint64
}

var ErrClockBackwards = errors.New("clock moved backwards")

func (g *Generator) Next() (uint64, error) {
	ms := g.now().Sub(epoch).Milliseconds()
	switch {
	case ms < g.lastMs:
		return 0, ErrClockBackwards // refuse rather than risk a duplicate
	case ms == g.lastMs:
		g.seq++
		if g.seq > maxSeq {
			return 0, errors.New("sequence exhausted for this millisecond")
		}
	default:
		g.lastMs, g.seq = ms, 0
	}
	return uint64(ms)<<(nodeBits+seqBits) | g.node<<seqBits | g.seq, nil
}

func main() {
	t := epoch.Add(400 * 24 * time.Hour) // a fixed "now"
	g := &Generator{node: 7, now: func() time.Time { return t }, lastMs: -1}

	for i := 0; i < 3; i++ {
		id, _ := g.Next()
		fmt.Printf("id %d -> code %s\\n", id, Encode(id))
	}
	t = t.Add(time.Millisecond)
	id, _ := g.Next()
	code := Encode(id)
	back, _ := Decode(code)
	fmt.Printf("next ms: %s (%d chars), round trip ok: %v\\n", code, len(code), back == id)

	t = t.Add(-5 * time.Millisecond) // NTP steps the clock back
	_, err := g.Next()
	fmt.Println("after clock step back:", err)

	fmt.Println("counter id 125 ->", Encode(125), "| 62^7 =", 62*62*62*62*62*62*62)
}`,
    expectedOutput: `id 144955146240028672 -> code AhtYdXc9Bo
id 144955146240028673 -> code AhtYdXc9Bp
id 144955146240028674 -> code AhtYdXc9Bq
next ms: AhtYdXtkJs (10 chars), round trip ok: true
after clock step back: clock moved backwards
counter id 125 -> 21 | 62^7 = 3521614606208`,
  },
  walkthrough: [
    { lines: [10, 26], text: "Base62 uses digits and both letter cases, so codes are URL-safe without escaping. `Encode` fills a fixed 11-byte buffer from the right, which is enough for any `uint64` because 62^11 > 2^64." },
    { lines: [28, 38], text: "`Decode` multiplies and adds digit by digit and rejects foreign characters. This version does **not** check for overflow on long inputs; the exercise adds that, since codes arrive from the internet." },
    { lines: [40, 55], text: "A Snowflake-style layout: 41 bits of milliseconds since a custom epoch, 10 bits of node id, 12 bits of sequence. The clock is a `func() time.Time` field, so the example (and tests) can control time." },
    { lines: [57, 73], text: "`Next` handles the three cases: same millisecond (bump the sequence, fail if all 4,096 are used), a new millisecond (reset), and a clock that went **backwards**, which it refuses rather than risk issuing a duplicate id." },
    { lines: [75, 87], text: "Three ids in one millisecond differ only in the sequence bits, so their codes differ in the last character. A new millisecond changes higher digits. Round-tripping through `Decode` returns the same id. Note the length: 10 characters, versus 7 for a random code." },
    { lines: [89, 93], text: "When NTP steps the clock back, the generator returns `ErrClockBackwards`. The last line shows why counters give short codes (id 125 is just `21`) and how big the 7-character space is." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'add-cache' } },
    instructions: md(
      "**Simulation: lose the cache.**",
      "1. Run at a high arrival rate with a 90% cache hit rate and note database utilization.\n2. Drop the hit rate to 0% (Redis restarted empty, or failed). How many times more load does the database see? Does it saturate?\n3. Add replicas until the 0% case survives. That is the capacity you need if redirect availability must survive a cache failure. Is it worth it, or is shedding load for a few minutes acceptable?",
      "**Try it in Go:** in the example, call `g.Next()` 4,097 times without advancing the clock. What error do you get, and what should a real generator do instead? (Wait for the next millisecond.) Then decode `\"zzzzzzzzzzzz\"` with the example's `Decode`: it wraps around silently and returns a wrong id, which the exercise fixes.",
    ),
  },
  production: md(
    "- **Monitor** redirect p99 and error rate (the SLO), cache hit ratio, replica lag, create rate per IP and per key, the share of creates rejected by the reputation check, and Kafka consumer lag for analytics.\n- **Security:** only allow `http` and `https` targets (no `javascript:` URLs), cap URL length (for example 2,048 bytes), never reveal whether another user's code exists in management APIs, and rate-limit anonymous creation.\n- **Expiry and deletion:** mark `deleted_at` and delete the cache key in the same request; a periodic job purges expired rows in batches. Never reuse a code.\n- **Cost:** storage is small; most cost is the always-on serving fleet and cache. A CDN can cache 302 responses for a few seconds to absorb viral spikes if analytics can tolerate some aggregation.",
  ),
  mistakes: [
    {
      title: 'Sequential codes exposed directly',
      explanation: "Encoding an auto-increment id gives `1`, `2`, `3`... Anyone can enumerate every link, including ones meant to be unlisted. Use random codes, or scramble the counter with a keyed reversible permutation before encoding.",
    },
    {
      title: 'Check-then-insert for uniqueness',
      wrong: `if !exists(code) {     // two requests can both see "not exists"
	insert(code, url)
}`,
      right: `// Let the database enforce it.
err := insertUnique(code, url) // INSERT ... ; unique violation → new code, retry`,
      explanation: "Between the check and the insert another request can take the same code. The unique constraint makes the insert itself the check, atomically.",
    },
    {
      title: 'Counting clicks synchronously in the redirect',
      explanation: "`UPDATE links SET clicks = clicks + 1` on every redirect turns a read-heavy system into a write-heavy one and makes the hottest link a row-lock hot spot. Emit an event and aggregate asynchronously.",
    },
    {
      title: 'Decoding untrusted codes without overflow checks',
      explanation: "A long code from the internet can overflow `uint64` and wrap to some other valid id, so a garbage URL redirects somewhere real. Reject codes longer than the maximum length and check for overflow before multiplying.",
    },
  ],
  bestPractices: [
    "Let the numbers pick the battles: here the code generator and the read path, not write scaling.",
    "Enforce uniqueness with a database constraint, not a prior lookup.",
    "Cache aggressively (links are immutable), including negative results for unknown codes.",
    "Keep analytics and abuse checks off the redirect path; give every external call a timeout.",
    "Prefer 302 when you need analytics or the ability to disable links.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'How many base62 characters do these ids need?',
      code: `package main

import "fmt"

// digits returns how many base62 characters n needs.
func digits(n uint64) int {
	d := 1
	for n >= 62 {
		n /= 62
		d++
	}
	return d
}

func main() {
	fmt.Println(digits(1_000_000))     // a young counter
	fmt.Println(digits(1_800_000_000)) // 5 years at 1M links/day
	fmt.Println(digits(1 << 63))       // a Snowflake-style 64-bit id
}`,
      answer: `4
6
11`,
      explanation: "62^3 = 238,328 < 10^6 < 62^4, so a million needs 4 characters. 1.8 × 10^9 is between 62^5 (≈ 9.2 × 10^8) and 62^6 (≈ 5.7 × 10^10), so 6. A 64-bit Snowflake-style id with its high bits set needs 11, which is why Snowflake ids make poor *short* codes.",
    },
    {
      kind: 'mcq',
      prompt: 'Product wants per-link click counts and the ability to disable phishing links quickly. Which redirect status fits best?',
      options: ['301 Moved Permanently', '302 Found', '200 with a meta refresh', '404 with a link'],
      answer: 1,
      explanation: "A 301 is cacheable by default and browsers often keep it for a long time, so later clicks may never reach you and a disabled link keeps working for those users. A 302 is cached only if you say so, so every click is counted and takedowns apply.",
    },
    {
      kind: 'mcq',
      prompt: 'Which id strategy deduplicates identical long URLs automatically, and what does it cost?',
      options: [
        'Random codes; costs extra storage',
        'Counter ranges; costs a shared sequence',
        'Hashing the long URL; different owners share one code and its analytics, and truncated hashes still collide',
        'Snowflake ids; costs clock synchronization',
      ],
      answer: 2,
      explanation: "A hash maps equal URLs to equal codes. That is free dedup, but it couples owners and still needs collision handling once you truncate the hash to a short code.",
    },
    {
      kind: 'findbug',
      prompt: 'This redirect handler should keep redirects fast and available. Which line breaks that?',
      code: `func (s *Server) redirect(w http.ResponseWriter, r *http.Request) {
	code := r.PathValue("code")
	url, err := s.lookup(r.Context(), code) // cache, then replica
	if err != nil {
		http.NotFound(w, r)
		return
	}
	s.db.ExecContext(r.Context(), "UPDATE links SET clicks = clicks + 1 WHERE code = $1", code)
	http.Redirect(w, r, url, http.StatusFound)
}`,
      bugLines: [8],
      explanation: "A synchronous write to the primary on every redirect puts the primary on the hot read path (its availability and latency now limit redirects) and creates row-lock contention on popular links. Publish a click event asynchronously instead. (The error from `ExecContext` is also ignored.)",
    },
  ],
  exercises: [
    {
      id: 'b8-url-base62',
      title: 'Base62 that survives the internet',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Encode(uint64) string` and `Decode(string) (uint64, error)` for base62 with the given alphabet.",
        "`Decode` handles untrusted input: return `ErrEmpty` for an empty string, `ErrInvalid` for any character outside the alphabet, and `ErrOverflow` when the value would not fit in a `uint64`. The tests include `math.MaxUint64` (which encodes to `LygHa16AHYF`) and the value one above it.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
)

const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

var (
	ErrEmpty    = errors.New("empty code")
	ErrInvalid  = errors.New("invalid character")
	ErrOverflow = errors.New("code does not fit in 64 bits")
)

// Encode returns n in base62 using alphabet, most significant digit first.
// Encode(0) is "0".
func Encode(n uint64) string {
	return "" // TODO
}

// Decode reverses Encode. It returns ErrEmpty for "", ErrInvalid for any
// character outside alphabet, and ErrOverflow if the value exceeds the
// range of uint64 (check BEFORE multiplying, or the value wraps silently).
func Decode(s string) (uint64, error) {
	return 0, nil // TODO
}

func main() {
	fmt.Println(Encode(125), Encode(3521614606207))
	fmt.Println(Decode("21"))
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"math"
	"strings"
)

const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

var (
	ErrEmpty    = errors.New("empty code")
	ErrInvalid  = errors.New("invalid character")
	ErrOverflow = errors.New("code does not fit in 64 bits")
)

// Encode returns n in base62 using alphabet, most significant digit first.
// Encode(0) is "0".
func Encode(n uint64) string {
	if n == 0 {
		return "0"
	}
	var buf [11]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = alphabet[n%62]
		n /= 62
	}
	return string(buf[i:])
}

// Decode reverses Encode. It returns ErrEmpty for "", ErrInvalid for any
// character outside alphabet, and ErrOverflow if the value exceeds the
// range of uint64 (check BEFORE multiplying, or the value wraps silently).
func Decode(s string) (uint64, error) {
	if s == "" {
		return 0, ErrEmpty
	}
	var n uint64
	for _, c := range s {
		d := strings.IndexRune(alphabet, c)
		if d < 0 {
			return 0, ErrInvalid
		}
		if n > (math.MaxUint64-uint64(d))/62 {
			return 0, ErrOverflow
		}
		n = n*62 + uint64(d)
	}
	return n, nil
}

func main() {
	fmt.Println(Encode(125), Encode(3521614606207))
	fmt.Println(Decode("21"))
}`,
      hints: [
        "Encode: repeatedly take `n % 62` as the next digit (from the right) and divide by 62. Handle 0 specially.",
        "Decode: `strings.IndexRune(alphabet, c)` gives the digit or -1.",
        "Before `n = n*62 + d`, check `n > (math.MaxUint64 - d) / 62`; if so, the result would overflow.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"math"
	"testing"
)

func TestEncodeKnown(t *testing.T) {
	cases := []struct {
		n    uint64
		want string
	}{
		{0, "0"}, {9, "9"}, {10, "A"}, {61, "z"}, {62, "10"}, {125, "21"},
		{3521614606207, "zzzzzzz"}, // 62^7 - 1: the largest 7-character code
		{math.MaxUint64, "LygHa16AHYF"},
	}
	for _, c := range cases {
		if got := Encode(c.n); got != c.want {
			t.Errorf("Encode(%d) = %q, want %q", c.n, got, c.want)
		}
	}
}

func TestRoundTrip(t *testing.T) {
	for _, n := range []uint64{0, 1, 61, 62, 63, 3843, 3844, 1 << 32, 1<<63 + 12345, math.MaxUint64} {
		got, err := Decode(Encode(n))
		if err != nil || got != n {
			t.Errorf("Decode(Encode(%d)) = %d, %v", n, got, err)
		}
	}
}

func TestDecodeErrors(t *testing.T) {
	cases := []struct {
		in   string
		want error
	}{
		{"", ErrEmpty},
		{"ab-c", ErrInvalid},
		{"héllo", ErrInvalid},
		{"LygHa16AHYG", ErrOverflow}, // MaxUint64 + 1
		{"zzzzzzzzzzzz", ErrOverflow},
	}
	for _, c := range cases {
		if _, err := Decode(c.in); !errors.Is(err, c.want) {
			t.Errorf("Decode(%q) error = %v, want %v", c.in, err, c.want)
		}
	}
}` },
      expectedOutputDescription: 'Known encodings match, every value round-trips, and empty, invalid and overflowing codes return the right errors.',
    },
    {
      id: 'b8-url-snowflake',
      title: 'A Snowflake-style id generator with an injected clock',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `New(node, now)` and `(*Generator).Next()` for 64-bit ids laid out as 41 bits of milliseconds since `Epoch`, 10 bits of node id and 12 bits of sequence.",
        "- `New` returns `ErrBadNode` if the node id does not fit in 10 bits.\n- Within one millisecond, sequences run 0..4095; the next call in the same millisecond returns `ErrExhausted`.\n- A later millisecond resets the sequence to 0.\n- If the clock reads earlier than the last millisecond used, return `ErrClockBackwards`.\n- The very first call may happen exactly at `Epoch` (millisecond 0), so do not use 0 as a \"not started\" marker.",
        "Time comes only from the injected `now` function, so the tests are deterministic.",
      ),
      starter: `package main

import (
	"errors"
	"fmt"
	"time"
)

// Layout (most significant first): 41 bits of milliseconds since Epoch,
// 10 bits of node id, 12 bits of sequence within the millisecond.
const (
	NodeBits = 10
	SeqBits  = 12
)

var Epoch = time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)

var (
	ErrBadNode        = errors.New("node id out of range")
	ErrClockBackwards = errors.New("clock moved backwards")
	ErrExhausted      = errors.New("sequence exhausted for this millisecond")
)

type Generator struct {
	// TODO: fields
}

// New returns a generator for node (0..1023) reading time from now.
// It returns ErrBadNode for a node id that does not fit in NodeBits.
func New(node uint64, now func() time.Time) (*Generator, error) {
	return &Generator{}, nil // TODO
}

// Next returns the next id. Within one millisecond the sequence counts
// 0, 1, 2, ... up to 4095; the 4097th call in the same millisecond returns
// ErrExhausted. A new millisecond resets the sequence to 0. If the clock
// reads earlier than the last millisecond used, return ErrClockBackwards.
func (g *Generator) Next() (uint64, error) {
	return 0, nil // TODO
}

func main() {
	t := Epoch.Add(time.Hour)
	g, _ := New(5, func() time.Time { return t })
	a, _ := g.Next()
	b, _ := g.Next()
	fmt.Println(a, b, b > a)
}`,
      solution: `package main

import (
	"errors"
	"fmt"
	"time"
)

// Layout (most significant first): 41 bits of milliseconds since Epoch,
// 10 bits of node id, 12 bits of sequence within the millisecond.
const (
	NodeBits = 10
	SeqBits  = 12
)

var Epoch = time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)

var (
	ErrBadNode        = errors.New("node id out of range")
	ErrClockBackwards = errors.New("clock moved backwards")
	ErrExhausted      = errors.New("sequence exhausted for this millisecond")
)

type Generator struct {
	node    uint64
	now     func() time.Time
	lastMs  int64
	seq     uint64
	started bool
}

// New returns a generator for node (0..1023) reading time from now.
// It returns ErrBadNode for a node id that does not fit in NodeBits.
func New(node uint64, now func() time.Time) (*Generator, error) {
	if node >= 1<<NodeBits {
		return nil, ErrBadNode
	}
	return &Generator{node: node, now: now}, nil
}

// Next returns the next id. Within one millisecond the sequence counts
// 0, 1, 2, ... up to 4095; the 4097th call in the same millisecond returns
// ErrExhausted. A new millisecond resets the sequence to 0. If the clock
// reads earlier than the last millisecond used, return ErrClockBackwards.
func (g *Generator) Next() (uint64, error) {
	ms := g.now().Sub(Epoch).Milliseconds()
	switch {
	case g.started && ms < g.lastMs:
		return 0, ErrClockBackwards
	case g.started && ms == g.lastMs:
		if g.seq == 1<<SeqBits-1 {
			return 0, ErrExhausted
		}
		g.seq++
	default:
		g.lastMs, g.seq, g.started = ms, 0, true
	}
	return uint64(ms)<<(NodeBits+SeqBits) | g.node<<SeqBits | g.seq, nil
}

func main() {
	t := Epoch.Add(time.Hour)
	g, _ := New(5, func() time.Time { return t })
	a, _ := g.Next()
	b, _ := g.Next()
	fmt.Println(a, b, b > a)
}`,
      hints: [
        "Store node, now, the last millisecond used, the sequence, and a `started` flag.",
        "Milliseconds: `now().Sub(Epoch).Milliseconds()`.",
        "Assemble with shifts and ORs: `ms<<(NodeBits+SeqBits) | node<<SeqBits | seq`.",
        "Check `seq == 4095` before incrementing to detect exhaustion.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"errors"
	"testing"
	"time"
)

type clock struct{ t time.Time }

func (c *clock) now() time.Time { return c.t }

func parts(id uint64) (ms int64, node, seq uint64) {
	return int64(id >> (NodeBits + SeqBits)), id >> SeqBits & (1<<NodeBits - 1), id & (1<<SeqBits - 1)
}

func TestLayout(t *testing.T) {
	c := &clock{Epoch.Add(1234 * time.Millisecond)}
	g, err := New(5, c.now)
	if err != nil {
		t.Fatal(err)
	}
	id, err := g.Next()
	if err != nil {
		t.Fatal(err)
	}
	ms, node, seq := parts(id)
	if ms != 1234 || node != 5 || seq != 0 {
		t.Fatalf("first id decodes to ms=%d node=%d seq=%d, want 1234, 5, 0", ms, node, seq)
	}
	if id != 1234<<22|5<<12 {
		t.Fatalf("id = %d, want %d", id, uint64(1234<<22|5<<12))
	}
}

func TestIncreasingAndSequence(t *testing.T) {
	c := &clock{Epoch.Add(time.Hour)}
	g, _ := New(1, c.now)
	var last uint64
	for i := 0; i < 4096; i++ {
		id, err := g.Next()
		if err != nil {
			t.Fatalf("call %d: %v", i, err)
		}
		if _, _, seq := parts(id); seq != uint64(i) {
			t.Fatalf("call %d: seq = %d, want %d", i, seq, i)
		}
		if i > 0 && id <= last {
			t.Fatalf("ids not increasing: %d then %d", last, id)
		}
		last = id
	}
	if _, err := g.Next(); !errors.Is(err, ErrExhausted) {
		t.Fatalf("4097th call in one ms: err = %v, want ErrExhausted", err)
	}
	c.t = c.t.Add(time.Millisecond)
	id, err := g.Next()
	if err != nil {
		t.Fatalf("next ms: %v", err)
	}
	if _, _, seq := parts(id); seq != 0 || id <= last {
		t.Fatalf("next ms: seq = %d (want 0), id %d must exceed %d", seq, id, last)
	}
}

func TestClockBackwards(t *testing.T) {
	c := &clock{Epoch.Add(time.Hour)}
	g, _ := New(1, c.now)
	if _, err := g.Next(); err != nil {
		t.Fatal(err)
	}
	c.t = c.t.Add(-3 * time.Millisecond)
	if _, err := g.Next(); !errors.Is(err, ErrClockBackwards) {
		t.Fatalf("err = %v, want ErrClockBackwards", err)
	}
	c.t = c.t.Add(10 * time.Millisecond)
	if _, err := g.Next(); err != nil {
		t.Fatalf("after the clock catches up: %v", err)
	}
}

func TestNodeRange(t *testing.T) {
	c := &clock{Epoch}
	if _, err := New(1023, c.now); err != nil {
		t.Fatalf("New(1023): %v", err)
	}
	if _, err := New(1024, c.now); !errors.Is(err, ErrBadNode) {
		t.Fatalf("New(1024): err = %v, want ErrBadNode", err)
	}
}

func TestEpochStart(t *testing.T) {
	// The very first millisecond after Epoch is a valid timestamp (ms == 0).
	c := &clock{Epoch}
	g, _ := New(0, c.now)
	a, err1 := g.Next()
	b, err2 := g.Next()
	if err1 != nil || err2 != nil || a != 0 || b != 1 {
		t.Fatalf("at Epoch: got %d, %v and %d, %v; want 0 and 1", a, err1, b, err2)
	}
}` },
      expectedOutputDescription: 'Ids decode to the right fields, increase strictly, exhaust after 4,096 per millisecond, reject a backward clock, and work from millisecond 0.',
    },
  ],
  realWorld: md(
    "- Twitter's original [Snowflake](https://github.com/twitter-archive/snowflake/tree/snowflake-2010) README documents the 41-bit time, 10-bit machine id and 12-bit sequence layout and explains that the generator refuses to issue ids while the clock is behind the last id's time.\n- Flickr's engineering blog post [Ticket Servers: Distributed Unique Primary Keys on the Cheap](https://code.flickr.net/2010/02/08/ticket-servers-distributed-unique-primary-keys-on-the-cheap/) describes generating ids from dedicated database servers, the idea behind counter ranges.\n- [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#name-redirection-3xx) defines the redirect status codes, including the caching difference between 301 and 302.\n- [Google Safe Browsing](https://developers.google.com/safe-browsing) is one public example of a URL reputation service a shortener can check new links against.",
  ),
  goConnection: {
    lessons: ['l1-types-strings', 'l3-time-basics', 'l2-errors', 'l3-table-tests', 'l5-caching-strategies', 'l5-in-memory-cache'],
    note: md(
      "The core is plain Go: integer division and a byte buffer for base62, bit shifts for the id layout, sentinel errors (`ErrClockBackwards`) that callers test with `errors.Is`, and a `func() time.Time` field so time can be controlled in tests instead of calling `time.Now()` directly. The redirect service itself is the handler-plus-cache pattern from the Go track's HTTP and caching lessons.",
    ),
  },
  summary: [
    'The URL shortener is read-heavy (100:1); its design is the code generator and the cached redirect path.',
    'Random codes with a unique insert, or counter ranges with a scramble, give short, unique, non-enumerable codes; Snowflake ids are better as internal keys.',
    'Links are immutable, so cache them for hours and cache negative lookups too.',
    'Use 302 when analytics and takedowns matter; emit click events asynchronously.',
    'Keep external checks off the redirect path and give them timeouts.',
  ],
  furtherReading: [
    { title: 'Twitter Snowflake (2010 README)', url: 'https://github.com/twitter-archive/snowflake/tree/snowflake-2010', kind: 'repo' },
    { title: 'Flickr: Ticket Servers: Distributed Unique Primary Keys on the Cheap', url: 'https://code.flickr.net/2010/02/08/ticket-servers-distributed-unique-primary-keys-on-the-cheap/', kind: 'blog' },
    { title: 'RFC 9110: HTTP Semantics, redirection 3xx', url: 'https://www.rfc-editor.org/rfc/rfc9110.html#name-redirection-3xx', kind: 'spec' },
    { title: 'System Design Primer: design Pastebin.com (or Bit.ly)', url: 'https://github.com/donnemartin/system-design-primer/blob/master/solutions/system_design/pastebin/README.md', kind: 'repo' },
  ],
  thinking: {
    model:
      'A shortener is **two systems with opposite shapes glued by one table**: a rare, careful write path that mints a unique code, and a hot, dumb read path that must answer from cache almost every time. Design each path for its own numbers and keep anything slow (analytics, safety scans) off the hot one.',
    questions: [
      'What is the read-to-write ratio and peak redirect QPS, and does the hot set fit in memory?',
      'How long must codes be unique, and how short must they be (code space versus link count)?',
      'Does it matter if someone can guess the next code?',
      'Do we need click analytics or takedowns after the fact (which decides 301 versus 302)?',
      'What on the redirect path could block: database, cache, malware check, click counter?',
    ],
    approach: [
      'Estimate links per year and redirect QPS, then pick a code length whose space is far larger than the links you will ever create.',
      'Choose a generator from the uniqueness and guessability needs: random code with a unique insert, or counter ranges scrambled before encoding.',
      'Let the database enforce uniqueness with a unique constraint, and retry on conflict.',
      'Serve redirects from a cache with long TTLs (links rarely change) and cache misses too, so unknown codes do not hammer the database.',
      'Emit click events to a queue asynchronously, and run abuse checks at creation time or in the background with timeouts.',
    ],
    rulesOfThumb: [
      'Seven base62 characters give about 3.5 trillion codes; length is rarely the constraint, collisions and guessability are.',
      'Check-then-insert races; let the unique index decide and handle the conflict.',
      'Use 301 only if you never need analytics or takedowns; browsers cache it and you lose control.',
      'Anything not needed to send the Location header does not belong in the redirect handler.',
    ],
    misconceptions: [
      {
        myth: 'Hashing the long URL is the natural way to get a code.',
        reality: 'Truncated hashes collide, leak whether a URL was shortened before, and tie one URL to one code; most designs mint codes independently.',
      },
    ],
    models: ['read-write-ratio', 'estimate-first', 'invariants-first'],
  },
}
