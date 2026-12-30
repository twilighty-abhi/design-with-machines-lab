import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-api-pagination-idempotency',
  moduleId: 'b2-m4-api-design',
  title: 'Pagination, errors and idempotent APIs',
  minutes: 18,
  glossary: ['sd-cursor-pagination', 'sd-problem-details', 'sd-idempotency', 'sd-idempotency-key', 'sd-retry'],
  objectives: [
    'Explain why offset pagination duplicates and skips rows under concurrent writes, and what it costs on large tables',
    'Implement keyset (seek) pagination with a unique tie-breaker and opaque cursors',
    'Return consistent, machine-readable errors with RFC 9457 problem details',
    'Use the HTTP method semantics of RFC 9110 to decide which requests are safe to retry',
    'Design an Idempotency-Key store: request fingerprints, in-flight conflicts (409), payload mismatches (422) and expiry',
  ],
  skills: ['architecture', 'backend', 'networking'],
  intro: md(
    "Three small API details cause a surprising share of production incidents: list endpoints that return the same item twice (or never), errors that every endpoint formats differently, and retried requests that charge a card twice. Each has a well-understood fix.",
    "**Pagination**: `LIMIT 20 OFFSET 40` is easy but counts positions, and positions shift when rows are inserted or deleted between page loads; it also gets slower the deeper you page. **Keyset pagination** remembers *where you stopped* (the sort key of the last row) instead of *how many you skipped*.",
    "**Errors**: [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) defines *problem details*, a standard JSON shape (`type`, `title`, `status`, `detail`, `instance`) served as `application/problem+json`, so clients can handle every error the same way.",
    "**Idempotency**: networks lose responses, so clients retry. `GET`, `PUT` and `DELETE` are defined as idempotent by HTTP; `POST` is not. An `Idempotency-Key` header lets the server recognize a retry and return the original result instead of performing the operation again. The *API design* lesson built the basic replay middleware; this lesson covers the edge cases that make it correct.",
  ),
  analogy: md(
    "Offset pagination is reading a queue by position: \"I was 40th in line.\" If three people join ahead of you, position 40 is someone else. Keyset pagination is remembering the **person** in front of you: \"I was right after the man in the red coat\", which stays true no matter who joins.",
    "An idempotency key is the **order number on a restaurant ticket**. If the waiter brings the same ticket twice, the kitchen recognizes the number and doesn't cook the meal again. If the second ticket has the same number but a different dish, the kitchen refuses it rather than guessing; if the first meal is still cooking, it says \"already on it\".",
  ),
  visual: {
    spec: { kind: 'dist', props: { experiment: 'idempotency' } },
    caption: md(
      "A simulation of a client retrying a request whose response was lost. Without an idempotency key the server performs the operation twice; with one, the retry is recognized and the stored response is replayed. Note where the key must be recorded (before the side effect) for concurrent retries to be caught.",
    ),
  },
  internals: md(
    "### Offset pagination and its two problems",
    "- **Correctness under writes**: page 2 is \"rows 3–4 of the list *as it is now*\". Insert one row at the top between page loads and the last row of page 1 reappears on page 2; delete one and a row is skipped. The client cannot detect either.\n- **Cost**: `OFFSET 100000` makes the database produce and throw away 100,000 rows. The PostgreSQL docs say it plainly: rows skipped by `OFFSET` still have to be computed inside the server, so a large offset can be inefficient ([LIMIT and OFFSET](https://www.postgresql.org/docs/current/queries-limit.html)). Markus Winand's [no-offset](https://use-the-index-luke.com/no-offset) explains the index mechanics.",
    "Offset is still fine for small, rarely-changing lists and for UIs that need \"jump to page 7\".",
    "### Keyset (seek) pagination",
    "Sort by a key that is **unique and stable**, and ask for rows strictly after the last one seen:",
    fence(`SELECT id, created_at FROM orders
 WHERE (created_at, id) < ($1, $2)           -- the last row of the previous page
 ORDER BY created_at DESC, id DESC
 LIMIT 21;                                    -- page size + 1: is there a next page?`, 'sql'),
    "- `created_at` alone is not unique; two rows with the same timestamp could be split across pages and one lost. Adding `id` as a **tie-breaker** makes the order total.\n- PostgreSQL compares the row values `(created_at, id)` lexicographically ([row-wise comparison](https://www.postgresql.org/docs/current/functions-comparisons.html#ROW-WISE-COMPARISON)), and a composite index on `(created_at, id)` lets it seek directly to the start of the page, so page 1,000 costs the same as page 1.\n- Fetch `limit + 1` rows to know whether a next page exists without a `COUNT(*)`.",
    "### Opaque cursors",
    "Encode the last row's key into a **cursor** string (`next_cursor`) that clients pass back unchanged. Base64 of a small JSON object is common; sign or encrypt it if its contents must not be tampered with or read. Opaque cursors let you change the sort key later without breaking clients. A cursor is tied to its query: reject it if the filters or sort changed. Stripe's lists use `starting_after`/`ending_before` object ids ([pagination](https://docs.stripe.com/api/pagination)); GitHub returns `Link` headers with `rel=\"next\"` ([using pagination](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api)).",
    "### Problem details (RFC 9457)",
    "A problem object has `type` (a URI identifying the problem type; `about:blank` when there is nothing more specific), `title` (a short summary that doesn't change between occurrences), `status`, `detail` (this occurrence) and `instance` (a URI for this occurrence), plus any extension members you need (`errors` for per-field validation messages, a `trace_id`). Clients switch on `type`, not on the human-readable text.",
    "### Which requests may be retried",
    "[RFC 9110](https://www.rfc-editor.org/rfc/rfc9110) defines `GET`, `HEAD`, `OPTIONS` and `TRACE` as **safe** (no intended state change), and those plus `PUT` and `DELETE` as **idempotent**: sending the request twice has the same intended effect as once. Clients and proxies may retry idempotent requests automatically. `POST` and `PATCH` are not idempotent, so retrying them needs help from the API.",
    "### Idempotency-Key, in detail",
    "The IETF [Idempotency-Key header draft](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/) (an Internet-Draft, not yet an RFC) and Stripe's [idempotent requests](https://docs.stripe.com/api/idempotent_requests) agree on the core behaviour:",
    "- The client generates a unique key (a UUID) per **logical operation** and reuses it for every retry of that operation.\n- The server stores the key with a **fingerprint** of the request and, once finished, the response. A retry with the same key and fingerprint gets the stored response.\n- Same key, **different payload**: reject (the draft suggests 422); it is a client bug, not a retry.\n- Same key while the first request is **still being processed**: reject with 409 so two copies never run concurrently.\n- Missing key on an endpoint that requires one: 400.\n- Keys **expire** after a documented period (Stripe removes keys after they're at least 24 hours old).",
  ),
  deepDive: md(
    "### Making the key and the side effect atomic",
    "The store must record \"key in progress\" **before** doing the work, with an atomic insert-if-absent (`INSERT ... ON CONFLICT DO NOTHING` in PostgreSQL, `SET key value NX PX ttl` in Redis); a read-then-write check lets two concurrent retries both proceed. Best of all, store the idempotency record in the **same database transaction** as the business change, so either both exist or neither does.",
    "### What to do when the operation fails",
    "Policies differ. Stripe saves and replays the result even for 500 errors. Another common policy releases the key when the failure happened **before any side effect** (validation failed, a dependency was down), so the client's retry runs again. What you must never do is release the key after a side effect may have happened: the retry would repeat it. When calling a downstream provider, forward an idempotency key there too, so the whole chain is retry-safe.",
    "### Total counts",
    "\"Showing 1–20 of 48,213\" needs `COUNT(*)` over the whole filtered set, which on large tables can cost more than the page itself. Offer an approximate count, a capped count (\"10,000+\"), or just `has_more`.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'A retried POST /payments, recognized by its Idempotency-Key',
        design: {
          nodes: [
            { id: 'app', kind: 'client', label: 'Checkout app', x: 80, y: 300 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 250, y: 300, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Payments API', x: 470, y: 300, replicas: 3, config: { requires: 'Idempotency-Key on POST', psp_timeout: '5s' } },
            { id: 'keys', kind: 'redis', label: 'Idempotency keys (TTL 24h)', x: 470, y: 100, replicas: 2, config: { record: 'key → fingerprint, status, response' } },
            { id: 'db', kind: 'postgres', label: 'payments DB', x: 470, y: 510, replicas: 2 },
            { id: 'psp', kind: 'external-api', label: 'Card processor', x: 800, y: 300, config: { forwarded: 'our own idempotency key' } },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring: replays, 409s, 422s', x: 800, y: 510 },
          ],
          edges: [
            { id: 'a-g', from: 'app', to: 'gw', protocol: 'https' },
            { id: 'g-api', from: 'gw', to: 'api', protocol: 'https' },
            { id: 'api-keys', from: 'api', to: 'keys', protocol: 'redis', label: 'SET NX / GET' },
            { id: 'api-psp', from: 'api', to: 'psp', protocol: 'https', label: 'charge, Idempotency-Key forwarded' },
            { id: 'api-db', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'api-mon', from: 'api', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'first', name: 'First attempt: response lost', steps: [
                { edge: 'a-g', note: 'POST /payments, Idempotency-Key: 7c1e…' },
                { edge: 'g-api' },
                { edge: 'api-keys', note: 'SET NX: key is new, mark in progress with the body fingerprint' },
                { edge: 'api-keys', reverse: true },
                { edge: 'api-psp', note: 'charge the card' },
                { edge: 'api-psp', reverse: true },
                { edge: 'api-db', note: 'record the payment' },
                { edge: 'api-db', reverse: true },
                { edge: 'api-keys', note: 'store 201 + body under the key' },
                { edge: 'api-keys', reverse: true },
                { edge: 'g-api', reverse: true, note: '201 Created… and the connection drops before the app sees it' },
              ],
            },
            {
              id: 'retry', name: 'Retry with the same key: replayed', steps: [
                { edge: 'a-g', note: 'same request, same Idempotency-Key' },
                { edge: 'g-api' },
                { edge: 'api-keys', note: 'GET: completed, fingerprint matches' },
                { edge: 'api-keys', reverse: true, note: 'stored 201 response' },
                { edge: 'g-api', reverse: true, note: 'replayed; the card is not charged again' },
                { edge: 'a-g', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Play both flows. The first attempt does all the work, but its response is lost. The retry never reaches the card processor: the key store recognizes it and returns the stored response. Two details matter: the key is claimed **atomically before** the charge (so a concurrent retry gets 409 rather than a second charge), and the Payments API forwards its own key to the processor, so even a crash between charge and save can be retried safely.",
    ),
  },
  tradeoffs: md(
    "- **Offset pagination**: supports \"jump to page N\" and total page counts; simple SQL. Cost: duplicates and skips under concurrent writes, and cost that grows with the offset.\n- **Keyset/cursor pagination**: stable under writes, constant cost per page with the right index. Cost: no random access to page N, sorting only by indexed keys, and cursors to design and validate.\n- **Problem details vs ad-hoc errors**: a standard shape costs a little discipline and lets generic client code, gateways and logs understand every error. Never put stack traces or internal messages in `detail`.\n- **Idempotency keys**: make unsafe operations retry-safe. Cost: a key store on the write path (one extra round trip), storage for responses, expiry policy, and careful atomicity. Worth it for anything that moves money or sends messages; unnecessary for naturally idempotent operations (`PUT` a full resource, `DELETE` by id).",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"cmp"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"sync"
	"time"
)

type Order struct {
	ID      int       \`json:"id"\`
	Created time.Time \`json:"created"\`
}

// ===== An in-memory "table", listed newest first: ORDER BY created DESC, id DESC =====

type Table struct {
	mu   sync.Mutex
	rows []Order
}

func newer(a, b Order) int { // sort key with a unique tie-breaker (id)
	if c := b.Created.Compare(a.Created); c != 0 {
		return c
	}
	return cmp.Compare(b.ID, a.ID)
}

func (t *Table) Insert(o Order) { t.mu.Lock(); t.rows = append(t.rows, o); t.mu.Unlock() }

func (t *Table) sorted() []Order {
	t.mu.Lock()
	defer t.mu.Unlock()
	s := slices.Clone(t.rows)
	slices.SortFunc(s, newer)
	return s
}

// Offset: LIMIT n OFFSET k. Positions shift when rows are inserted.
func (t *Table) Offset(k, n int) []Order {
	s := t.sorted()
	return s[min(k, len(s)):min(k+n, len(s))]
}

// Keyset: WHERE (created, id) < ($1, $2) ORDER BY created DESC, id DESC LIMIT n.
func (t *Table) After(last *Order, n int) []Order {
	var out []Order
	for _, o := range t.sorted() {
		if last == nil || newer(*last, o) < 0 { // o sorts strictly after last
			out = append(out, o)
			if len(out) == n {
				break
			}
		}
	}
	return out
}

// ===== Opaque cursors and RFC 9457 problem details =====

func encodeCursor(o Order) string {
	b, _ := json.Marshal(o)
	return base64.RawURLEncoding.EncodeToString(b)
}

func decodeCursor(s string) (*Order, error) {
	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return nil, err
	}
	var o Order
	if err := json.Unmarshal(b, &o); err != nil {
		return nil, err
	}
	return &o, nil
}

type Problem struct {
	Type   string \`json:"type"\`
	Title  string \`json:"title"\`
	Status int    \`json:"status"\`
	Detail string \`json:"detail,omitempty"\`
}

func writeProblem(w http.ResponseWriter, p Problem) {
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(p.Status)
	json.NewEncoder(w).Encode(p)
}

func listOrders(t *Table) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		limit := 2
		if s := r.URL.Query().Get("limit"); s != "" {
			n, err := strconv.Atoi(s)
			if err != nil || n < 1 || n > 100 {
				writeProblem(w, Problem{"https://api.example.com/problems/invalid-parameter", "Invalid parameter", 400, "limit must be an integer from 1 to 100"})
				return
			}
			limit = n
		}
		var last *Order
		if s := r.URL.Query().Get("cursor"); s != "" {
			var err error
			if last, err = decodeCursor(s); err != nil {
				writeProblem(w, Problem{"https://api.example.com/problems/invalid-cursor", "Invalid cursor", 400, "use the next_cursor value from a previous page"})
				return
			}
		}
		page := t.After(last, limit+1) // one extra row tells us whether there is a next page
		resp := struct {
			Data []Order \`json:"data"\`
			Next string  \`json:"next_cursor,omitempty"\`
		}{Data: page[:min(limit, len(page))]}
		if len(page) > limit {
			resp.Next = encodeCursor(page[limit-1])
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(resp)
	}
}

func ids(orders []Order) []int {
	var out []int
	for _, o := range orders {
		out = append(out, o.ID)
	}
	return out
}

func seed() *Table {
	at := func(m int) time.Time { return time.Date(2026, 3, 1, 10, m, 0, 0, time.UTC) }
	t := &Table{}
	for i, m := range []int{0, 1, 1, 2, 3} { // orders 2 and 3 share a timestamp
		t.Insert(Order{ID: i + 1, Created: at(m)})
	}
	return t
}

func main() {
	newOrder := Order{ID: 6, Created: time.Date(2026, 3, 1, 10, 4, 0, 0, time.UTC)}

	a := seed()
	fmt.Println("offset page 1:", ids(a.Offset(0, 2)))
	a.Insert(newOrder) // someone places an order between page loads
	fmt.Println("offset page 2:", ids(a.Offset(2, 2)), "<- order 4 again")

	b := seed()
	srv := httptest.NewServer(listOrders(b))
	defer srv.Close()
	url := srv.URL + "/orders?limit=2"
	for page := 1; url != ""; page++ {
		resp, _ := http.Get(url)
		var body struct {
			Data []Order \`json:"data"\`
			Next string  \`json:"next_cursor"\`
		}
		json.NewDecoder(resp.Body).Decode(&body)
		resp.Body.Close()
		fmt.Println("keyset page", page, ids(body.Data), "next:", body.Next != "")
		if page == 1 {
			b.Insert(newOrder)
		}
		url = ""
		if body.Next != "" {
			url = srv.URL + "/orders?limit=2&cursor=" + body.Next
		}
	}

	for _, q := range []string{"?cursor=not-a-cursor", "?limit=1000"} {
		resp, _ := http.Get(srv.URL + "/orders" + q)
		msg, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		fmt.Printf("%d %s %s", resp.StatusCode, resp.Header.Get("Content-Type"), msg)
	}
}`,
    expectedOutput: `offset page 1: [5 4]
offset page 2: [4 3] <- order 4 again
keyset page 1 [5 4] next: true
keyset page 2 [3 2] next: true
keyset page 3 [1] next: false
400 application/problem+json {"type":"https://api.example.com/problems/invalid-cursor","title":"Invalid cursor","status":400,"detail":"use the next_cursor value from a previous page"}
400 application/problem+json {"type":"https://api.example.com/problems/invalid-parameter","title":"Invalid parameter","status":400,"detail":"limit must be an integer from 1 to 100"}`,
  },
  walkthrough: [
    { lines: [17, 44], text: "An in-memory table listed newest first. `newer` is the sort order **with a unique tie-breaker**: by `Created` descending, then `ID` descending, so orders 2 and 3 (same timestamp) always come out in the same order." },
    { lines: [46, 64], text: "Two ways to fetch a page. `Offset` counts positions. `After` is the keyset query: rows that sort strictly after the last row seen, the in-memory equivalent of `WHERE (created, id) < ($1, $2)`." },
    { lines: [66, 96], text: "Cursors are base64url-encoded JSON of the last row's sort key, opaque to clients. `writeProblem` emits RFC 9457 problem details with the `application/problem+json` media type." },
    { lines: [98, 128], text: "The list handler validates `limit` and `cursor` (answering with problem details), fetches `limit + 1` rows to learn whether there is a next page, and returns `next_cursor` only when there is." },
    { lines: [147, 153], text: "Offset pagination under a concurrent insert: order 6 arrives after page 1, everything shifts down by one, and order 4 is shown **twice**." },
    { lines: [155, 175], text: "The same scenario through the HTTP API with keyset cursors: pages `[5 4]`, `[3 2]`, `[1]`, no duplicates and no gaps. Order 6 does not appear in this walk because it is newer than where the walk started; a client sees it by reloading the first page." },
    { lines: [177, 182], text: "A tampered cursor and an out-of-range limit both get a 400 with a machine-readable problem `type`." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'retries' } },
    instructions: md(
      "**Experiment 1 (Go, real execution): drop the tie-breaker.** In `newer`, replace the last line with `return 0`, so orders 2 and 3 (both 10:01) compare as equal. Change the HTTP walk to `limit=3` so a page boundary falls between them, and run it. Page 1 ends with one of the two; the keyset condition `newer(*last, o) < 0` treats the other as *not after* the cursor, so it is silently **skipped**. Which one is lost is arbitrary: `slices.SortFunc` is not stable, so the order of elements that compare equal is unspecified (and in a database, rows with equal sort keys can come back in any order). A unique tie-breaker isn't optional.",
      "**Experiment 2 (Go): deep offsets.** Seed 100,000 rows and time `a.Offset(99990, 10)` against `b.After(&lastRow, 10)`. In this in-memory model both sort the whole slice, so the difference is small; in a database with an index on `(created_at, id)` the keyset query seeks straight to the right place, while the offset query still walks past 99,990 rows. Treat this as a reason to measure with `EXPLAIN ANALYZE` on real data, not as a benchmark.",
      "**Experiment 3 (simulation): retries without idempotency.** In the simulator, make the server process a payment but drop the response, and let the client retry. Count the charges. Then enable idempotency keys and repeat; finally send two retries **at the same time** and check that only one is processed.",
    ),
  },
  production: md(
    "- **Cap page size** (and document the default and the maximum); unbounded lists are a denial-of-service vector and a memory problem.\n- **Index the sort key** exactly as the query orders it, e.g. `CREATE INDEX ON orders (created_at DESC, id DESC)` or the ascending equivalent (B-trees can be scanned in both directions).\n- **Version or sign cursors** so you can change their format and detect tampering; return 400 with a problem `type` for invalid ones.\n- **One error writer** used by every handler and middleware, including the router's 404/405 and panics turned into 500. Add a `trace_id` extension so support can find the request in logs.\n- **Idempotency store**: claim keys atomically, scope them per account (two customers may pick the same UUID), store a fingerprint of method, path and body, expire keys on a documented schedule, and alert on spikes of 409/422, which usually indicate a buggy client.\n- **Clients**: generate one key per logical operation, reuse it for every retry, and retry with exponential backoff and jitter.",
  ),
  mistakes: [
    {
      title: 'Keyset pagination on a non-unique column',
      wrong: `SELECT * FROM orders WHERE created_at < $1
 ORDER BY created_at DESC LIMIT 20;`,
      right: `SELECT * FROM orders WHERE (created_at, id) < ($1, $2)
 ORDER BY created_at DESC, id DESC LIMIT 20;`,
      explanation: "When several rows share the boundary timestamp, `created_at < $1` skips those not yet returned. Make the sort order total with a unique tie-breaker and compare on the whole key.",
    },
    {
      title: 'Checking the idempotency key with a read, then a write',
      wrong: `if _, seen := store.Get(key); !seen {
	charge(card, amount)      // two concurrent retries both get here
	store.Put(key, response)
}`,
      right: `switch d, resp := store.Begin(key, fingerprint); d { // atomic claim
case Proceed:   // only one caller per key
case Replay:    // write resp
case Conflict:  // 409
case Mismatch:  // 422
}`,
      explanation: "Between `Get` and `Put` another request with the same key can pass the check, and the card is charged twice: precisely the case keys exist to prevent. Claim the key atomically (insert-if-absent) before the side effect.",
    },
    {
      title: 'Error responses in a different shape on every endpoint',
      wrong: `http.Error(w, "bad cursor", 400)                      // text/plain
json.NewEncoder(w).Encode(map[string]string{"err": "x"}) // 200, no status!`,
      right: `writeProblem(w, Problem{
	Type: "https://api.example.com/problems/invalid-cursor",
	Title: "Invalid cursor", Status: 400,
	Detail: "use the next_cursor value from a previous page",
})`,
      explanation: "Clients end up parsing strings per endpoint, and some errors are even sent with status 200. One problem-details writer gives every error the same media type and fields, with a stable `type` to switch on.",
    },
  ],
  bestPractices: [
    "Paginate every list endpoint with a default and a maximum page size.",
    "Prefer keyset pagination with a unique tie-breaker and opaque cursors; use offsets only for small or static lists.",
    "Return all errors as RFC 9457 problem details with a stable `type` URI and no internal details.",
    "Rely on HTTP method semantics: make PUT and DELETE truly idempotent; require an Idempotency-Key on POSTs with side effects.",
    "Claim idempotency keys atomically before the side effect; reject reused keys with different payloads (422) and concurrent duplicates (409).",
    "Expire keys on a documented schedule and forward idempotency keys to downstream providers.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'A row arrives between page 1 and page 2. What do keyset and offset pagination return?',
      code: `package main

import "fmt"

func main() {
	ids := []int{50, 40, 30, 20, 10} // newest first
	keyset := func(after, n int) []int {
		var out []int
		for _, id := range ids {
			if id < after && len(out) < n {
				out = append(out, id)
			}
		}
		return out
	}
	p1 := keyset(1<<31-1, 2)
	ids = append([]int{60}, ids...) // a new row arrives before page 2
	p2 := keyset(p1[len(p1)-1], 2)
	offsetP2 := ids[2:4] // LIMIT 2 OFFSET 2
	fmt.Println(p1, p2, offsetP2)
}`,
      answer: `[50 40] [30 20] [40 30]`,
      explanation: "Page 1 is `[50 40]`. Keyset asks for ids below 40 and gets `[30 20]`, unaffected by the new row 60. Offset takes positions 2–3 of the **new** list `[60 50 40 30 20 10]`, which is `[40 30]`: 40 appears on both pages.",
    },
    {
      kind: 'mcq',
      prompt: 'Which HTTP methods does RFC 9110 define as idempotent?',
      options: [
        'Only GET and HEAD',
        'GET, HEAD, OPTIONS, TRACE, PUT and DELETE',
        'All methods except DELETE',
        'POST and PUT, because they both write',
      ],
      answer: 1,
      explanation: "The safe methods (GET, HEAD, OPTIONS, TRACE) are idempotent, and so are PUT and DELETE. POST and PATCH are not, which is why they need idempotency keys to be retried safely.",
    },
    {
      kind: 'mcq',
      prompt: 'A client sends `POST /payments` with `Idempotency-Key: abc` and amount 500, then later the same key with amount 5000. What should the server do?',
      options: [
        'Replay the response of the first request',
        'Process the second request as a new payment',
        'Reject it (the draft suggests 422): the key was reused for a different payload',
        'Return 409 Conflict and ask the client to wait',
      ],
      answer: 2,
      explanation: "A key identifies one logical operation. Same key with a different payload is a client bug; replaying would hide it and processing would defeat the key. 409 is for a duplicate that is still being processed.",
    },
    {
      kind: 'findbug',
      prompt: 'This handler is meant to return RFC 9457 problem details. Which line is wrong?',
      code: `func writeProblem(w http.ResponseWriter, p Problem) {
	json.NewEncoder(w).Encode(p)
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(p.Status)
}`,
      bugLines: [2],
      explanation: "Writing the body first sends the headers immediately with status 200 and the default content type; the later `Header().Set` and `WriteHeader` have no effect (net/http logs a superfluous WriteHeader call). Set headers, then `WriteHeader`, then encode the body.",
    },
  ],
  exercises: [
    {
      id: 'b2-api-idempotency-store',
      title: 'An idempotency-key store with fingerprints and in-flight detection',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the decision logic behind an `Idempotency-Key` header. `Begin(key, fingerprint)` returns what the handler should do:",
        "- empty key → `MissingKey` (400)\n- unknown key → record it as **in progress** and return `Proceed`\n- known key with a **different fingerprint** → `Mismatch` (422), checked first\n- known key, same fingerprint, still in progress → `Conflict` (409)\n- known key, same fingerprint, completed → `Replay` plus the stored `Response`",
        "`Complete(key, resp)` stores the final response; `Abort(key)` forgets a key that is still in progress (the operation failed before any side effect), but never a completed one. Both ignore unknown keys. `Begin` must be safe for concurrent use: with 50 simultaneous calls for one key, exactly one gets `Proceed`.",
      ),
      starter: `package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"sync"
)

type Decision int

const (
	Proceed    Decision = iota + 1 // first request with this key: run the operation
	Replay                         // finished earlier with the same payload: return the stored response
	Conflict                       // same key, same payload, still running: 409 Conflict
	Mismatch                       // same key, different payload: 422 Unprocessable Content
	MissingKey                     // no Idempotency-Key header: 400 Bad Request
)

type Response struct {
	Status int
	Body   string
}

// Fingerprint identifies the request payload (given; do not change).
func Fingerprint(method, path string, body []byte) string {
	sum := sha256.Sum256([]byte(method + " " + path + "\\n" + string(body)))
	return hex.EncodeToString(sum[:])
}

type entry struct {
	fingerprint string
	done        bool
	resp        Response
}

type Store struct {
	mu      sync.Mutex
	entries map[string]*entry
}

func NewStore() *Store { return &Store{entries: map[string]*entry{}} }

// Begin decides what to do with a request carrying key and fingerprint.
//   - empty key                                   -> MissingKey
//   - unknown key                                 -> record it as in progress, Proceed
//   - known key, different fingerprint            -> Mismatch (checked before anything else)
//   - known key, same fingerprint, still running  -> Conflict
//   - known key, same fingerprint, completed      -> Replay plus the stored Response
// It must be safe for concurrent use: exactly one caller may Proceed per key.
func (s *Store) Begin(key, fingerprint string) (Decision, Response) {
	// TODO: lock, look up the key, and decide.
	return Proceed, Response{}
}

// Complete stores the final response for an in-progress key so retries replay it.
func (s *Store) Complete(key string, r Response) {
	// TODO: mark the entry done and keep r.
}

// Abort forgets an in-progress key (the operation failed without side effects),
// so the next request with this key runs again. Completed keys are kept.
func (s *Store) Abort(key string) {
	// TODO: delete the entry if it is still in progress.
}

func main() {
	s := NewStore()
	fp := Fingerprint("POST", "/payments", []byte(\`{"amount":500}\`))
	d, _ := s.Begin("k1", fp)
	fmt.Println(d == Proceed)
}`,
      solution: `package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"sync"
)

type Decision int

const (
	Proceed    Decision = iota + 1 // first request with this key: run the operation
	Replay                         // finished earlier with the same payload: return the stored response
	Conflict                       // same key, same payload, still running: 409 Conflict
	Mismatch                       // same key, different payload: 422 Unprocessable Content
	MissingKey                     // no Idempotency-Key header: 400 Bad Request
)

type Response struct {
	Status int
	Body   string
}

// Fingerprint identifies the request payload (given; do not change).
func Fingerprint(method, path string, body []byte) string {
	sum := sha256.Sum256([]byte(method + " " + path + "\\n" + string(body)))
	return hex.EncodeToString(sum[:])
}

type entry struct {
	fingerprint string
	done        bool
	resp        Response
}

type Store struct {
	mu      sync.Mutex
	entries map[string]*entry
}

func NewStore() *Store { return &Store{entries: map[string]*entry{}} }

// Begin decides what to do with a request carrying key and fingerprint.
//   - empty key                                   -> MissingKey
//   - unknown key                                 -> record it as in progress, Proceed
//   - known key, different fingerprint            -> Mismatch (checked before anything else)
//   - known key, same fingerprint, still running  -> Conflict
//   - known key, same fingerprint, completed      -> Replay plus the stored Response
// It must be safe for concurrent use: exactly one caller may Proceed per key.
func (s *Store) Begin(key, fingerprint string) (Decision, Response) {
	if key == "" {
		return MissingKey, Response{}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	e, ok := s.entries[key]
	switch {
	case !ok:
		s.entries[key] = &entry{fingerprint: fingerprint}
		return Proceed, Response{}
	case e.fingerprint != fingerprint:
		return Mismatch, Response{}
	case !e.done:
		return Conflict, Response{}
	default:
		return Replay, e.resp
	}
}

// Complete stores the final response for an in-progress key so retries replay it.
func (s *Store) Complete(key string, r Response) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if e, ok := s.entries[key]; ok {
		e.done, e.resp = true, r
	}
}

// Abort forgets an in-progress key (the operation failed without side effects),
// so the next request with this key runs again. Completed keys are kept.
func (s *Store) Abort(key string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if e, ok := s.entries[key]; ok && !e.done {
		delete(s.entries, key)
	}
}

func main() {
	s := NewStore()
	fp := Fingerprint("POST", "/payments", []byte(\`{"amount":500}\`))
	d, _ := s.Begin("k1", fp)
	fmt.Println(d == Proceed)
}`,
      hints: [
        "Lock `s.mu` for the whole check-and-insert in `Begin`; that is what makes the claim atomic.",
        "Order the cases: missing key, unknown key, fingerprint differs, not done, done.",
        "`Complete` and `Abort` look the key up first and do nothing if it is absent; `Abort` deletes only when `!e.done`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"sync"
	"testing"
)

var (
	fpA = Fingerprint("POST", "/payments", []byte(\`{"amount":500}\`))
	fpB = Fingerprint("POST", "/payments", []byte(\`{"amount":5000}\`))
)

func expect(t *testing.T, step string, got, want Decision) {
	t.Helper()
	if got != want {
		t.Fatalf("%s: decision = %d, want %d", step, got, want)
	}
}

func TestMissingKey(t *testing.T) {
	d, _ := NewStore().Begin("", fpA)
	expect(t, "empty key", d, MissingKey)
}

func TestLifecycle(t *testing.T) {
	s := NewStore()
	d, _ := s.Begin("k1", fpA)
	expect(t, "first request", d, Proceed)
	d, _ = s.Begin("k1", fpA)
	expect(t, "retry while the first is running", d, Conflict)
	d, _ = s.Begin("k1", fpB)
	expect(t, "same key, different body, while running", d, Mismatch)

	s.Complete("k1", Response{201, \`{"id":"pay_1"}\`})
	d, r := s.Begin("k1", fpA)
	expect(t, "retry after completion", d, Replay)
	if r != (Response{201, \`{"id":"pay_1"}\`}) {
		t.Fatalf("replayed %+v, want the stored 201 response", r)
	}
	d, _ = s.Begin("k1", fpB)
	expect(t, "same key, different body, after completion", d, Mismatch)

	d, _ = s.Begin("k2", fpA)
	expect(t, "a different key with the same body is a new request", d, Proceed)
}

func TestAbortAllowsRetry(t *testing.T) {
	s := NewStore()
	s.Begin("k1", fpA)
	s.Abort("k1")
	d, _ := s.Begin("k1", fpA)
	expect(t, "retry after abort", d, Proceed)

	s.Complete("k1", Response{201, "ok"})
	s.Abort("k1") // completed keys must survive Abort
	d, _ = s.Begin("k1", fpA)
	expect(t, "retry after completion and a stray Abort", d, Replay)

	s.Complete("unknown", Response{200, ""}) // no-ops, must not panic
	s.Abort("unknown")
	d, _ = s.Begin("unknown", fpA)
	expect(t, "Complete on an unknown key must not create it", d, Proceed)
}

func TestExactlyOneProceeds(t *testing.T) {
	s := NewStore()
	var mu sync.Mutex
	counts := map[Decision]int{}
	var wg sync.WaitGroup
	for range 50 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			d, _ := s.Begin("k-concurrent", fpA)
			mu.Lock()
			counts[d]++
			mu.Unlock()
		}()
	}
	wg.Wait()
	if counts[Proceed] != 1 || counts[Conflict] != 49 {
		t.Fatalf("decisions = %v, want exactly 1 Proceed and 49 Conflict", counts)
	}
}` },
      expectedOutputDescription: 'Every lifecycle step gives the right decision, completed keys survive Abort, and exactly one of 50 concurrent requests proceeds.',
    },
  ],
  realWorld: md(
    "- **Stripe** requires no special setup for idempotency: any `POST` may carry an `Idempotency-Key`; the result (including 500 errors) is saved and replayed, parameters are compared with the original request, and keys are removed after they are at least 24 hours old ([idempotent requests](https://docs.stripe.com/api/idempotent_requests)). Its list endpoints use cursor pagination via object ids ([pagination](https://docs.stripe.com/api/pagination)).\n- **GitHub's REST API** paginates with `Link` response headers (`rel=\"next\"`, `rel=\"last\"`) and documents that clients should follow them rather than build URLs ([using pagination](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api)).\n- **RFC 9457** (2023) replaced RFC 7807 as the standard for problem details; many frameworks emit `application/problem+json` natively.\n- The IETF HTTPAPI working group's **Idempotency-Key** draft documents the 400/409/422 responses used here; it is still an Internet-Draft, so treat it as guidance rather than a finished standard.",
  ),
  goConnection: {
    lessons: ['l3-http-handlers', 'l3-http-testing-handlers', 'l3-json-basics', 'l3-middleware-pattern', 'l5-rest-conventions', 'l5-responses-json', 'l5-validation', 'l5-sql-queries', 'l5-transactions', 'l2-maps', 'l3-table-tests'],
    note: md(
      "Everything here is standard library. Sorting with a tie-breaker is `slices.SortFunc` with `cmp.Compare` chained on the second key (and `time.Time.Compare` for the first). Cursors are `encoding/json` plus `encoding/base64.RawURLEncoding` (URL-safe, no padding). Problem details are a struct with JSON tags written after `w.Header().Set` and `w.WriteHeader`. The idempotency store is a map behind a `sync.Mutex` here; in production the same `Begin` logic is an `INSERT ... ON CONFLICT DO NOTHING` (via `database/sql`) or a Redis `SET NX`, wrapped in middleware that captures the response with a custom `http.ResponseWriter`.",
    ),
  },
  summary: [
    'Offset pagination duplicates or skips rows when data changes between pages and gets slower with depth.',
    'Keyset pagination seeks past the last row\'s sort key; make the key unique with a tie-breaker and hide it in an opaque cursor.',
    'RFC 9457 problem details give every error the same JSON shape and media type; clients switch on `type`.',
    'GET, HEAD, OPTIONS, TRACE, PUT and DELETE are idempotent by definition; POST needs an Idempotency-Key to be retried safely.',
    'An idempotency store claims keys atomically, compares request fingerprints (422 on mismatch), rejects in-flight duplicates (409) and replays completed responses.',
  ],
  furtherReading: [
    { title: 'RFC 9457: Problem Details for HTTP APIs', url: 'https://www.rfc-editor.org/rfc/rfc9457', kind: 'spec' },
    { title: 'RFC 9110: HTTP Semantics', url: 'https://www.rfc-editor.org/rfc/rfc9110', kind: 'spec' },
    { title: 'The Idempotency-Key HTTP Header Field (IETF draft)', url: 'https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/', kind: 'spec', note: 'Internet-Draft, work in progress' },
    { title: 'Stripe: Idempotent requests', url: 'https://docs.stripe.com/api/idempotent_requests', kind: 'official' },
    { title: 'We need tool support for keyset pagination (Use The Index, Luke)', url: 'https://use-the-index-luke.com/no-offset', kind: 'blog' },
    { title: 'PostgreSQL: LIMIT and OFFSET', url: 'https://www.postgresql.org/docs/current/queries-limit.html', kind: 'official' },
  ],
	thinking: {
		model: 'Two promises that look simple break the same way, because other requests happen in between. "Page 3" means nothing when rows are inserted while you read, so remember *where you stopped* (a cursor), not *how many you skipped* (an offset). "Send it again" is safe only if the server remembers the first attempt by its key.',
		questions: [
			'If a row is inserted or deleted while a client pages, will it see duplicates or miss rows?',
			'Is the sort key unique, or does it need a tie-breaker such as the id?',
			'If the same idempotency key arrives twice at the same moment, does exactly one request do the work?',
			'What happens when a retry reuses a key with a different request body?',
			'Can a client handle every error the same way, by reading one structured field?',
		],
		approach: [
			'Paginate by seeking past the last row\'s sort key plus a unique tie-breaker, backed by a matching index.',
			'Encode the position as an opaque cursor so you can change it later without breaking clients.',
			'For idempotency, claim the key atomically (insert with a unique constraint), store a fingerprint of the request, and replay the stored response on repeats.',
			'Return 409 while the first attempt is still running and 422 when the body differs from the original.',
			'Expire keys after a window clients can rely on, and return every error as problem details with a stable `type`.',
		],
		rulesOfThumb: [
			'Keyset pagination is fast at any depth because it seeks with an index; offset pagination reads and throws away every skipped row.',
			'Check-then-insert for an idempotency key is a race; let a unique constraint decide who wins.',
			'Store the response, not just "seen"; a retry should get the same answer the first call got.',
			'Clients switch on the problem `type`, never on the human-readable message.',
		],
		misconceptions: [
			{ myth: 'Idempotency keys are only needed when clients misbehave.', reality: 'Any timeout leaves a well-behaved client unsure whether the request succeeded; retrying is the correct behaviour, so the server must make it safe.' },
		],
		models: ['assume-it-happens-twice', 'run-it-in-your-head', 'invariants-first'],
	},
}
