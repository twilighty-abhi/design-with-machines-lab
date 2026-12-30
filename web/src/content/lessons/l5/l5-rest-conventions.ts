import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-rest-conventions',
  moduleId: 'l5-m02-rest-design',
  title: 'Pagination, filtering, versioning and errors',
  minutes: 14,
  glossary: ['sd-cursor-pagination', 'sd-problem-details', 'sd-api-versioning', 'sd-breaking-change', 'sd-rest'],
  objectives: [
    'Compare offset and cursor pagination and pick the right one',
    'Parse and bound list parameters (limit, cursor, filters) from the query string',
    'Choose a versioning strategy and know what counts as a breaking change',
    'Return one consistent JSON error shape, such as RFC 9457 problem details',
  ],
  skills: ['backend', 'networking'],
  intro: md(
    "Once an API has more than a handful of endpoints, consistency matters more than any single choice. Every list endpoint should paginate the same way, every error should have the same JSON shape, and clients should know how you will evolve the API without breaking them.",
    "This lesson covers the four conventions every public API needs: **pagination** (never return an unbounded list), **filtering and sorting** via query parameters, **versioning**, and a **standard error format**. The standard library has no opinion on any of them, which is exactly why you should decide once and write small helpers.",
  ),
  analogy: md(
    "Offset pagination is \"give me page 7 of the phone book\": if someone inserts 50 names on page 2 while you read, page 7 now starts with names you've already seen. Cursor pagination is a bookmark: \"continue after *Lovelace, Ada*\". Insertions elsewhere don't move your bookmark.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /v1/orders', 'GET /v1/orders/{id}', 'POST /v1/orders'],
        middleware: ['logging'],
        withDB: true,
      },
    },
    caption: md(
      "A versioned collection. Try `GET /v1/orders?limit=2` and `GET /v2/orders`: the query string never affects routing (the mux matches only method, host and path), and an unknown version prefix is simply a 404.",
    ),
  },
  internals: md(
    "### Offset vs cursor pagination",
    "**Offset** (`?limit=20&offset=40`) maps to SQL `LIMIT 20 OFFSET 40`. It's simple and allows jumping to page N, but the database still reads and discards the first 40 rows, so deep pages get slower, and concurrent inserts or deletes cause skipped or duplicated items.",
    "**Cursor** (keyset) pagination (`?limit=20&after=<cursor>`) maps to `WHERE id > $1 ORDER BY id LIMIT 20`, which an index answers directly at any depth and which is stable under inserts. The cursor is the sort key of the last item, usually encoded as an opaque string (base64) so clients don't build it themselves. You lose \"jump to page 37\". The response carries `next_cursor`, empty on the last page.",
    "Always **cap** `limit` on the server (for example, default 20, max 100). An unbounded list endpoint is a denial-of-service waiting to happen.",
    "### Query parameters in Go",
    "`r.URL.Query()` parses the query string into `url.Values` (a `map[string][]string`) on every call, so call it once. `Get` returns the first value or \"\". Convert with `strconv` and turn conversion errors into 400s. The `ServeMux` never looks at the query string when routing.",
    "### Versioning",
    "Options: a path prefix (`/v1/orders`), a header (`Accept: application/vnd.example.v2+json`), or a query parameter. Path prefixes are the most common because they're visible in logs and trivially routed. More important than the mechanism: **additive changes are not breaking** (new optional fields, new endpoints), while removing or renaming fields, changing types or tightening validation are. Clients must ignore unknown fields; that's what makes additive evolution work.",
    "### One error format: RFC 9457 problem details",
    "RFC 9457 (which obsoletes RFC 7807) defines `application/problem+json` with members `type` (a URI identifying the problem type), `title`, `status`, `detail` and `instance`, plus any extension members you need (for example a list of field errors). Using it, or any single documented shape, means clients write one error parser.",
  ),
  deepDive: md(
    "### Opaque cursors",
    "Encoding the cursor hides the implementation and lets you change it later (say, to a `(created_at, id)` pair):",
    fence(`func encodeCursor(id int) string {
	return base64.RawURLEncoding.EncodeToString([]byte(strconv.Itoa(id)))
}

func decodeCursor(s string) (int, error) {
	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return 0, err
	}
	return strconv.Atoi(string(b))
}`),
    "Opaque is not secret: anyone can decode base64. If a cursor must not be tampered with, sign it with HMAC (m10).",
    "### Sorting by a non-unique column",
    "Keyset pagination needs a total order. Sorting by `created_at` alone can skip rows that share a timestamp; sort by `(created_at, id)` and compare tuples: `WHERE (created_at, id) > ($1, $2)`.",
  ),
  example: {
    runnable: true,
    code: go`
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
)

type Problem struct {
	Type   string ´json:"type"´
	Title  string ´json:"title"´
	Status int    ´json:"status"´
	Detail string ´json:"detail,omitempty"´
}

func writeProblem(w http.ResponseWriter, status int, detail string) {
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(Problem{
		Type: "about:blank", Title: http.StatusText(status), Status: status, Detail: detail,
	})
}

type Page struct {
	Items      []int  ´json:"items"´
	NextCursor string ´json:"next_cursor"´
}

var ids = []int{3, 5, 8, 13, 21, 34, 55} // sorted, like an indexed column

func listOrders(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limit := 3
	if s := q.Get("limit"); s != "" {
		n, err := strconv.Atoi(s)
		if err != nil || n < 1 || n > 100 {
			writeProblem(w, http.StatusBadRequest, "limit must be an integer from 1 to 100")
			return
		}
		limit = n
	}
	after := 0 // no cursor: start from the beginning
	if s := q.Get("after"); s != "" {
		n, err := strconv.Atoi(s)
		if err != nil {
			writeProblem(w, http.StatusBadRequest, "after must be a cursor from a previous page")
			return
		}
		after = n
	}

	page := Page{Items: []int{}}
	for _, id := range ids {
		if id > after && len(page.Items) < limit {
			page.Items = append(page.Items, id)
		}
	}
	if n := len(page.Items); n == limit && page.Items[n-1] != ids[len(ids)-1] {
		page.NextCursor = strconv.Itoa(page.Items[n-1])
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(page)
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/orders", listOrders)

	for _, url := range []string{
		"/v1/orders",
		"/v1/orders?after=8",
		"/v1/orders?after=21",
		"/v1/orders?limit=0",
	} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest("GET", url, nil))
		fmt.Print(rec.Code, " ", rec.Body.String())
	}
}
`,
    expectedOutput: `200 {"items":[3,5,8],"next_cursor":"8"}
200 {"items":[13,21,34],"next_cursor":"34"}
200 {"items":[34,55],"next_cursor":""}
400 {"type":"about:blank","title":"Bad Request","status":400,"detail":"limit must be an integer from 1 to 100"}`,
  },
  walkthrough: [
    { lines: [11, 24], text: "`Problem` follows RFC 9457. `\"about:blank\"` is the RFC's default type, meaning \"no extra semantics beyond the status code\", and then `title` should be the standard status text, which `http.StatusText` provides." },
    { lines: [26, 31], text: "A page carries its items and the cursor for the next request. `ids` stands in for a table read in index order." },
    { lines: [33, 43], text: "Parse the query once, default `limit` to 3, and reject anything outside 1..100 with a problem response. Never let the client pick an unbounded limit." },
    { lines: [44, 59], text: "A missing `after` means start from the beginning; a malformed one is a 400, never silently 0. The loop is the in-memory version of `WHERE id > $after ORDER BY id LIMIT $limit`. `Items` starts as an empty slice so an empty page encodes as `[]`, not `null`." },
    { lines: [60, 64], text: "A next cursor is emitted only when the page is full and didn't end at the last item. An empty `next_cursor` tells the client it's done." },
    { lines: [67, 81], text: "Following cursors walks the list 3 → 13 → 34 without overlap. The last request shows the problem+json error." },
  ],
  mistakes: [
    {
      title: 'Returning `null` instead of an empty list',
      wrong: go`
var items []Order // nil slice
json.NewEncoder(w).Encode(map[string]any{"items": items}) // {"items":null}`,
      right: go`
items := []Order{} // empty, non-nil
json.NewEncoder(w).Encode(map[string]any{"items": items}) // {"items":[]}`,
      explanation: "`encoding/json` encodes a nil slice as `null`. Many clients then crash on `items.length`. Initialize collections you return in JSON.",
    },
    {
      title: 'Trusting the client-supplied limit',
      wrong: go`
limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
rows, err := db.Query("SELECT ... LIMIT $1", limit)`,
      right: go`
limit := 20
if s := r.URL.Query().Get("limit"); s != "" {
	n, err := strconv.Atoi(s)
	if err != nil || n < 1 || n > 100 {
		// 400 with a clear message
	}
	limit = n
}`,
      explanation: "`?limit=10000000` would make one request read your whole table. Ignoring the `Atoi` error also turns `?limit=abc` into `0`. Validate, default and cap every list parameter.",
    },
    {
      title: 'Different error shapes per endpoint',
      explanation: "One handler uses `http.Error` (plain text), another returns `{\"error\": \"...\"}`, a third `{\"message\": ...}`. Every client now needs per-endpoint error parsing. Pick one shape (RFC 9457 is a good default), write one helper and use it everywhere, including in middleware.",
    },
    {
      title: 'Breaking clients in place',
      explanation: "Renaming `user_name` to `username` in `/v1` breaks every deployed client. Add the new field alongside the old one, deprecate the old one, and save removals for `/v2`. Additive changes (new optional fields, new endpoints) are safe only if clients ignore unknown fields.",
    },
  ],
  bestPractices: [
    "Paginate every list endpoint, with a server-side default and maximum `limit`.",
    "Prefer cursor (keyset) pagination for large or frequently changing collections; use offset only for small, admin-style lists.",
    "Return opaque cursors and an explicit empty `next_cursor` (or omit it) on the last page.",
    "Version public APIs from day one (a `/v1` prefix is enough), and evolve within a version only additively.",
    "Use one documented error format, such as `application/problem+json`, for every error, from handlers and middleware alike.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Why does `OFFSET 100000` get slow on large tables?',
      options: [
        'Because PostgreSQL limits OFFSET to 10,000',
        'Because the database must still produce and discard the skipped rows',
        'Because the index is dropped for queries with OFFSET',
        'It isn\'t slow; OFFSET is constant time',
      ],
      answer: 1,
      explanation: "The database must still walk past the skipped rows before returning the page. Keyset pagination (`WHERE id > $1`) seeks straight to the start through the index.",
    },
    {
      kind: 'mcq',
      prompt: 'Which change to `/v1/users` is safe without a new version (assuming clients ignore unknown fields)?',
      options: [
        'Renaming `name` to `full_name`',
        'Making the optional `phone` field required on create',
        'Adding a new optional response field `avatar_url`',
        'Changing `id` from a number to a string',
      ],
      answer: 2,
      explanation: "Adding an optional field is additive. Renames, type changes and stricter validation all break existing clients.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: go`
package main

import (
	"encoding/json"
	"fmt"
)

type Page struct {
	Items []string ´json:"items"´
}

func main() {
	var a Page
	b := Page{Items: []string{}}
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	fmt.Println(string(x))
	fmt.Println(string(y))
}
`,
      answer: `{"items":null}
{"items":[]}`,
      explanation: "A nil slice encodes as `null`; an empty non-nil slice encodes as `[]`. Initialize list fields before encoding them.",
    },
    {
      kind: 'findbug',
      prompt: 'A list handler. Which line lets one request load the entire table?',
      code: go`
func list(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limit, err := strconv.Atoi(q.Get("limit"))
	if err != nil {
		limit = 20
	}
	items, err := store.List(r.Context(), q.Get("after"), limit)
	if err != nil {
		writeProblem(w, 500, "")
		return
	}
	writeJSON(w, 200, items)
}`,
      bugLines: [7],
      explanation: "A numeric `limit` is passed through unchecked, so `?limit=50000000` reaches the store. Clamp it (for example to 1..100) after parsing and before calling `store.List`.",
    },
  ],
  exercises: [
    {
      id: 'l5-rest-conventions-ex1',
      title: 'Keyset pagination helper',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Write `paginate(ids []int, after, limit int) (page []int, next int)`. `ids` is sorted ascending and unique.",
        "- `page` holds up to `limit` ids that are strictly greater than `after`, in order. Return an empty, non-nil slice when there are none.\n- `next` is the last id of `page` if more ids exist after it; otherwise `0` (no more pages).\n- Assume `limit >= 1`; the handler validates it.",
        "Example: `paginate([]int{3,5,8,13}, 3, 2)` returns `[5 8], 8`; `paginate([]int{3,5,8,13}, 8, 2)` returns `[13], 0`.",
      ),
      starter: go`
package main

import "fmt"

func paginate(ids []int, after, limit int) (page []int, next int) {
	// TODO
	return nil, 0
}

func main() {
	ids := []int{3, 5, 8, 13}
	fmt.Println(paginate(ids, 0, 2))
	fmt.Println(paginate(ids, 3, 2))
	fmt.Println(paginate(ids, 8, 2))
}
`,
      solution: go`
package main

import "fmt"

func paginate(ids []int, after, limit int) (page []int, next int) {
	page = []int{}
	i := 0
	for i < len(ids) && ids[i] <= after {
		i++
	}
	for ; i < len(ids) && len(page) < limit; i++ {
		page = append(page, ids[i])
	}
	if i < len(ids) && len(page) > 0 {
		next = page[len(page)-1]
	}
	return page, next
}

func main() {
	ids := []int{3, 5, 8, 13}
	fmt.Println(paginate(ids, 0, 2))
	fmt.Println(paginate(ids, 3, 2))
	fmt.Println(paginate(ids, 8, 2))
}
`,
      hints: [
        "Skip ids `<= after` first; that's the `WHERE id > $after` part.",
        "Then append while `len(page) < limit`. If the loop stopped with ids still left, more pages exist.",
        "Start with `page = []int{}` so an empty page encodes as `[]` in JSON, not `null`.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"slices"
	"testing"
)

func TestPaginate(t *testing.T) {
	ids := []int{3, 5, 8, 13, 21}
	cases := []struct {
		after, limit int
		page         []int
		next         int
	}{
		{0, 2, []int{3, 5}, 5},
		{5, 2, []int{8, 13}, 13},
		{13, 2, []int{21}, 0},
		{8, 2, []int{13, 21}, 0},
		{0, 10, []int{3, 5, 8, 13, 21}, 0},
		{21, 3, []int{}, 0},
		{4, 1, []int{5}, 5},
	}
	for _, c := range cases {
		page, next := paginate(ids, c.after, c.limit)
		if page == nil || !slices.Equal(page, c.page) || next != c.next {
			t.Errorf("paginate(after=%d, limit=%d) = %v, %d; want %v, %d", c.after, c.limit, page, next, c.page, c.next)
		}
	}
}

func TestWalkAll(t *testing.T) {
	ids := []int{1, 2, 3, 4, 5, 6, 7}
	var all []int
	after := 0
	for range 10 {
		page, next := paginate(ids, after, 3)
		all = append(all, page...)
		if next == 0 {
			break
		}
		after = next
	}
	if !slices.Equal(all, ids) {
		t.Fatalf("walking all pages gave %v, want %v", all, ids)
	}
}
`,
      },
      expectedOutputDescription: 'All cases pass and following `next` visits every id exactly once.',
    },
  ],
  summary: [
    'Every list endpoint paginates, with a default and a hard maximum limit.',
    'Cursor (keyset) pagination is fast at any depth and stable under inserts; offset allows page jumps but degrades.',
    'Read the query once with r.URL.Query(), convert with strconv, and turn bad input into 400s.',
    'Version public APIs (a /v1 prefix is common) and evolve additively within a version.',
    'Use one error shape everywhere; RFC 9457 problem details is a ready-made standard.',
  ],
  furtherReading: [
    { title: 'RFC 9457: Problem Details for HTTP APIs', url: 'https://www.rfc-editor.org/rfc/rfc9457.html', kind: 'spec' },
    { title: 'net/url: Values', url: 'https://pkg.go.dev/net/url#Values', kind: 'package' },
    { title: 'Google AIP-158: Pagination', url: 'https://google.aip.dev/158', kind: 'official' },
  ],
  thinking: {
    model:
      'An API is a contract that outlives the code behind it. Conventions (bounded lists, stable cursors, one error shape, additive change) exist so that a client written today still works next year against a table a thousand times bigger.',
    questions: [
      'How big can this list get, and what stops one request from reading all of it?',
      'Will a client paging through this list skip or repeat items while new rows arrive?',
      'Does the client need to jump to page 50, or only to scroll forward?',
      'Would this change break a client that was compiled before it shipped?',
      'Can a client handle every error from every endpoint with one parser?',
    ],
    approach: [
      'Assume every list grows without limit; set a default and a hard maximum page size before anything else.',
      'Pick pagination by access pattern: cursor for feeds and sync, offset only for small admin tables that need page jumps.',
      'Validate every query parameter at the edge and turn bad values into a 400 with the same error shape.',
      'Before each API change, sort it into additive (safe) or breaking (needs a new version or a deprecation window).',
      'Publish the conventions once (in docs or a shared helper) so new endpoints inherit them.',
    ],
    rulesOfThumb: [
      'Never trust a client-supplied limit; clamp it.',
      'Adding a field is safe; removing, renaming or changing the meaning of one is not.',
      'An empty list is `[]`, never `null`: clients iterate before they check.',
      'Offset pagination is fine when the table is small and stable; switch to keyset when depth or churn grows.',
    ],
    misconceptions: [
      {
        myth: 'Versioning means creating /v2 whenever anything changes.',
        reality: 'Most changes can be additive within /v1; a new version is for real breaks, and each one doubles what you maintain.',
      },
      {
        myth: 'OFFSET 100000 is as cheap as OFFSET 0.',
        reality: 'The database still reads and discards the skipped rows, so deep pages get slower; keyset pagination seeks straight to the cursor.',
      },
    ],
    models: ['data-outlives-code', 'boundaries-and-contracts', 'reversible-decisions'],
  },
}
