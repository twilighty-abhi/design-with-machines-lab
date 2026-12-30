import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-request-input',
  moduleId: 'l5-m05-requests',
  title: 'Reading request input',
  minutes: 12,
  glossary: ['path-value', 'strconv', 'net-http'],
  objectives: [
    'Read path values, query parameters, headers and form fields from *http.Request',
    'Handle missing, repeated and malformed values with defaults and 400 responses',
    'Explain header canonicalization and why Header.Get is case-insensitive',
    'Use r.Context() for request-scoped cancellation',
  ],
  skills: ['backend', 'networking'],
  intro: md(
    "Everything a client sends arrives in `*http.Request`: the path (`r.URL.Path`, plus wildcards via `r.PathValue`), the query string (`r.URL.RawQuery`, parsed by `r.URL.Query()`), headers (`r.Header`), the body (`r.Body`), and a context that is canceled when the client goes away (`r.Context()`).",
    "All of it is **strings from an untrusted source**. The handler's first job is to turn those strings into typed values with clear rules: what's required, what the defaults are, what's out of range, and which mistakes deserve a 400 with a useful message. This lesson covers the non-body inputs; the next one covers JSON bodies.",
  ),
  analogy: md(
    "A request is an envelope. The address (path) says where it goes, notes scribbled on the outside (query parameters) tweak what you want, the stamps and postmarks (headers) are metadata, and the letter inside (body) is the main content. A careful clerk checks every part before acting on it, and rejects envelopes that are illegible instead of guessing.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /users/{id}', 'GET /users/{id}/orders', 'POST /users'],
        middleware: ['logging'],
        withDB: true,
      },
    },
    caption: md(
      "Send `GET /users/42/orders?status=open&limit=5` and inspect the request panel: the method and path pick the route, `{id}` becomes `r.PathValue(\"id\")`, and the query string and headers travel along untouched by routing for the handler to parse.",
    ),
  },
  internals: md(
    "### Query strings",
    "`r.URL.Query()` parses `RawQuery` into `url.Values`, a `map[string][]string`, **each time you call it**, so call it once and keep the result. `q.Get(\"k\")` returns the first value or \"\"; `q[\"k\"]` returns all values (`?tag=a&tag=b`); `q.Has(\"k\")` distinguishes `?k=` (present, empty) from absent. Malformed pairs are silently skipped by `Query()`; use `url.ParseQuery(r.URL.RawQuery)` when you want the error.",
    "### Headers",
    "`http.Header` is `map[string][]string` with **canonical** keys: `content-type` is stored as `Content-Type`. `Get`, `Set`, `Add`, `Values` and `Del` canonicalize the key you pass, so they're case-insensitive; indexing the map directly is not. The `Host` header is moved to `r.Host` and removed from `r.Header`.",
    "### Forms",
    "`r.ParseForm()` fills `r.Form` (query + url-encoded body) and `r.PostForm` (body only, for POST/PUT/PATCH). `r.FormValue(\"k\")` calls `ParseForm` (and `ParseMultipartForm`) for you and **ignores errors**, returning \"\" on failure. For file uploads, `r.ParseMultipartForm(maxMemory)` keeps up to `maxMemory` bytes of parts in memory and spills larger files to temporary files; access them with `r.FormFile(\"file\")`. Bound the body with `http.MaxBytesReader` first.",
    "### Context",
    "`r.Context()` is canceled when the client disconnects, when the HTTP/2 stream is reset, or when `ServeHTTP` returns. Pass it to every database call and outgoing request so abandoned requests stop consuming resources.",
    "### Client-controlled values",
    "`r.RemoteAddr` is the TCP peer, which behind a proxy is the proxy. Headers like `X-Forwarded-For` and `X-Real-IP` can be set by anyone; trust them only from a proxy you control, and only the entry that proxy added.",
  ),
  deepDive: md(
    "### A tiny parsing helper",
    "When a handler reads several integer parameters, a helper keeps the rules uniform:",
    fence(`func intParam(q url.Values, key string, def, min, max int) (int, error) {
	s := q.Get(key)
	if s == "" {
		return def, nil
	}
	n, err := strconv.Atoi(s)
	if err != nil || n < min || n > max {
		return 0, fmt.Errorf("%s must be an integer from %d to %d", key, min, max)
	}
	return n, nil
}`),
    "### Semicolons",
    "Since Go 1.17, `url.ParseQuery` rejects semicolons as separators (`?a=1;b=2`) with an error, and `r.URL.Query()`, which discards errors, silently drops such pairs. `http.AllowQuerySemicolons` restores the old behavior if a legacy client needs it.",
  ),
  example: {
    runnable: true,
    code: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
)

func listOrders(w http.ResponseWriter, r *http.Request) {
	userID, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || userID < 1 {
		http.Error(w, "user id must be a positive integer", http.StatusBadRequest)
		return
	}

	q := r.URL.Query() // parse once
	limit := 20
	if s := q.Get("limit"); s != "" {
		if limit, err = strconv.Atoi(s); err != nil || limit < 1 || limit > 100 {
			http.Error(w, "limit must be 1..100", http.StatusBadRequest)
			return
		}
	}
	statuses := q["status"] // repeated: ?status=open&status=paid
	_, verbose := q["verbose"]

	reqID := r.Header.Get("x-request-id") // case-insensitive

	fmt.Fprintf(w, "user=%d limit=%d statuses=%q verbose=%t reqID=%q",
		userID, limit, statuses, verbose, reqID)
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /users/{id}/orders", listOrders)

	for _, url := range []string{
		"/users/42/orders?status=open&status=paid&limit=5&verbose",
		"/users/42/orders",
		"/users/abc/orders",
		"/users/42/orders?limit=1000",
	} {
		req := httptest.NewRequest("GET", url, nil)
		req.Header.Set("X-Request-ID", "r-1")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		fmt.Println(rec.Code, rec.Body.String())
	}
}
`,
    expectedOutput: `200 user=42 limit=5 statuses=["open" "paid"] verbose=true reqID="r-1"
200 user=42 limit=20 statuses=[] verbose=false reqID="r-1"
400 user id must be a positive integer

400 limit must be 1..100
`,
  },
  walkthrough: [
    { lines: [10, 15], text: "Path values are strings. Convert and range-check them; a non-numeric id is the client's mistake, so 400." },
    { lines: [17, 24], text: "Parse the query once. `limit` has a default, and an explicit value must parse **and** be in range. The `if` reuses the outer `limit` and `err` (`=`, not `:=`), so a valid value replaces the default." },
    { lines: [25, 26], text: "`q[\"status\"]` returns every value of a repeated parameter (nil if absent). Testing for the key (`_, ok := q[\"verbose\"]`) detects a flag-style parameter with no value." },
    { lines: [28, 28], text: "`Header.Get` canonicalizes its argument, so `x-request-id` finds the header the client sent as `X-Request-ID`." },
    { lines: [38, 50], text: "Four requests: all inputs present, all defaults, a bad path value, and an out-of-range limit. `http.Error` appends a newline to its message, which is why the 400 lines are followed by a blank line." },
  ],
  mistakes: [
    {
      title: 'Ignoring conversion errors',
      wrong: go`
page, _ := strconv.Atoi(r.URL.Query().Get("page")) // "abc" -> 0`,
      right: go`
page := 1
if s := r.URL.Query().Get("page"); s != "" {
	n, err := strconv.Atoi(s)
	if err != nil || n < 1 {
		http.Error(w, "page must be a positive integer", http.StatusBadRequest)
		return
	}
	page = n
}`,
      explanation: "Discarding the error turns garbage into a zero value that looks legitimate (page 0, limit 0, id 0). Distinguish *absent* (use the default) from *invalid* (400 with a message).",
    },
    {
      title: 'Indexing the header map with a non-canonical key',
      wrong: go`
token := r.Header["authorization"] // always nil`,
      right: go`
token := r.Header.Get("Authorization") // or Values(...) for all of them`,
      explanation: "The server stores header keys in canonical form (`Authorization`). Direct map access is case-sensitive; the methods canonicalize for you.",
    },
    {
      title: 'Calling r.URL.Query() repeatedly in a loop',
      wrong: go`
for _, k := range keys {
	v := r.URL.Query().Get(k) // re-parses the whole query each time
	// ...
}`,
      right: go`
q := r.URL.Query()
for _, k := range keys {
	v := q.Get(k)
	// ...
}`,
      explanation: "`Query()` parses `RawQuery` from scratch and allocates a new map on every call. Parse once per request.",
    },
    {
      title: 'Using FormValue when errors matter',
      explanation: "`r.FormValue` silently ignores parse errors (including a body that exceeds `MaxBytesReader`), returning \"\". For anything beyond a quick prototype, call `r.ParseForm()` or `r.ParseMultipartForm(n)` yourself, check the error, then read `r.PostForm`.",
    },
  ],
  bestPractices: [
    "Parse every input into a typed value at the top of the handler, with explicit defaults and ranges.",
    "Distinguish missing from invalid: defaults for missing, 400 with a specific message for invalid.",
    "Call `r.URL.Query()` once; use `q[key]` for repeated parameters and `q.Has(key)` for presence.",
    "Use `r.Header.Get`/`Values`, never raw map indexing, for headers.",
    "Pass `r.Context()` to downstream calls so work stops when the client goes away.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: go`
package main

import (
	"fmt"
	"net/http/httptest"
)

func main() {
	r := httptest.NewRequest("GET", "/s?tag=go&tag=web&empty=&n=3", nil)
	r.Header.Set("x-api-key", "k1")
	q := r.URL.Query()
	fmt.Println(q.Get("tag"), q["tag"], len(q["missing"]))
	fmt.Println(q.Has("empty"), q.Get("empty") == "", q.Has("nope"))
	fmt.Println(r.Header.Get("X-API-KEY"), r.Header["x-api-key"] == nil)
}
`,
      answer: `go [go web] 0
true true false
k1 true`,
      explanation: "`Get` returns the first value; indexing returns all. `Has` distinguishes an empty value from a missing key. `Header.Set` stored the key as `X-Api-Key`, so `Get` with any case works while raw indexing with lowercase finds nothing.",
    },
    {
      kind: 'mcq',
      prompt: 'Why should you avoid trusting `X-Forwarded-For` blindly for rate limiting by IP?',
      options: [
        'Because Go removes it from r.Header',
        'Because any client can send it with any value unless your own proxy overwrites or appends it',
        'Because it only contains IPv6 addresses',
        'Because it is only set on HTTPS requests',
      ],
      answer: 1,
      explanation: "It's an ordinary request header. Only the entries appended by proxies you control are trustworthy; otherwise attackers can rotate fake IPs to bypass limits.",
    },
    {
      kind: 'findbug',
      prompt: '`?limit=abc` should give a 400, but it returns an empty list. Click the buggy line.',
      code: go`
func list(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	if limit > 100 {
		limit = 100
	}
	items := store.First(limit)
	writeJSON(w, http.StatusOK, items)
}`,
      bugLines: [3],
      explanation: "The `Atoi` error is discarded, so `abc` becomes 0 and the store returns zero items with a 200. Check the error, default when absent, and answer 400 when invalid.",
    },
  ],
  exercises: [
    {
      id: 'l5-request-input-ex1',
      title: 'Parse search parameters',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Write `parseSearch(r *http.Request) (Search, error)` for `GET /search`:",
        "- `q` is **required** and non-empty; otherwise return an error.\n- `page` is optional, default `1`; if present it must be an integer ≥ 1, otherwise an error.\n- `tag` may repeat; collect all values in order into `Tags` (nil when absent is fine).\n- `sort` is optional, default `\"relevance\"`; it must be one of `relevance`, `newest`, `oldest` (an allow-list), otherwise an error.",
        "The handler `search` is given: it maps any error to a 400 with the error text.",
      ),
      starter: go`
package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
)

type Search struct {
	Q    string
	Page int
	Tags []string
	Sort string
}

func parseSearch(r *http.Request) (Search, error) {
	// TODO
	return Search{}, errors.New("not implemented")
}

func search(w http.ResponseWriter, r *http.Request) {
	s, err := parseSearch(r)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	fmt.Fprintf(w, "%+v", s)
}

func main() {
	rec := httptest.NewRecorder()
	search(rec, httptest.NewRequest("GET", "/search?q=go&tag=web&tag=api&page=2", nil))
	fmt.Println(rec.Code, rec.Body.String())
}
`,
      solution: go`
package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
)

type Search struct {
	Q    string
	Page int
	Tags []string
	Sort string
}

func parseSearch(r *http.Request) (Search, error) {
	q := r.URL.Query()
	s := Search{Q: q.Get("q"), Page: 1, Tags: q["tag"], Sort: "relevance"}
	if s.Q == "" {
		return Search{}, errors.New("q is required")
	}
	if v := q.Get("page"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return Search{}, errors.New("page must be an integer >= 1")
		}
		s.Page = n
	}
	if v := q.Get("sort"); v != "" {
		switch v {
		case "relevance", "newest", "oldest":
			s.Sort = v
		default:
			return Search{}, fmt.Errorf("sort must be relevance, newest or oldest, not %q", v)
		}
	}
	return s, nil
}

func search(w http.ResponseWriter, r *http.Request) {
	s, err := parseSearch(r)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	fmt.Fprintf(w, "%+v", s)
}

func main() {
	rec := httptest.NewRecorder()
	search(rec, httptest.NewRequest("GET", "/search?q=go&tag=web&tag=api&page=2", nil))
	fmt.Println(rec.Code, rec.Body.String())
}
`,
      hints: [
        "Call `q := r.URL.Query()` once. Start from a `Search` holding the defaults.",
        "`q[\"tag\"]` gives every `tag` value in order.",
        "For `sort`, a `switch` with the three allowed values is the allow-list; anything else is an error.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"net/http/httptest"
	"slices"
	"testing"
)

func parse(url string) (Search, error) {
	return parseSearch(httptest.NewRequest("GET", url, nil))
}

func TestValid(t *testing.T) {
	s, err := parse("/search?q=go&tag=web&tag=api&page=3&sort=newest")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if s.Q != "go" || s.Page != 3 || s.Sort != "newest" || !slices.Equal(s.Tags, []string{"web", "api"}) {
		t.Fatalf("got %+v", s)
	}
}

func TestDefaults(t *testing.T) {
	s, err := parse("/search?q=x")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if s.Page != 1 || s.Sort != "relevance" || len(s.Tags) != 0 {
		t.Fatalf("defaults wrong: %+v", s)
	}
}

func TestInvalid(t *testing.T) {
	for _, url := range []string{
		"/search",
		"/search?q=",
		"/search?q=x&page=0",
		"/search?q=x&page=two",
		"/search?q=x&sort=price",
	} {
		if _, err := parse(url); err == nil {
			t.Errorf("%s: expected an error", url)
		}
	}
}

func TestHandler400(t *testing.T) {
	rec := httptest.NewRecorder()
	search(rec, httptest.NewRequest("GET", "/search?q=x&page=-1", nil))
	if rec.Code != 400 {
		t.Fatalf("status %d, want 400", rec.Code)
	}
}
`,
      },
      expectedOutputDescription: 'Valid queries parse with defaults; missing q, bad page and unknown sort return errors (400).',
    },
  ],
  summary: [
    'Path values, query, headers and body all arrive as untrusted strings on *http.Request.',
    'r.URL.Query() parses on every call; parse once and use Get, q[key] and Has.',
    'Header methods canonicalize keys; raw map indexing does not.',
    'Absent input gets a default; invalid input gets a 400 with a clear message.',
    'r.Context() is canceled when the client goes away; pass it downstream.',
  ],
  furtherReading: [
    { title: 'net/http: Request', url: 'https://pkg.go.dev/net/http#Request', kind: 'package' },
    { title: 'net/url: Values', url: 'https://pkg.go.dev/net/url#Values', kind: 'package' },
    { title: 'net/http: CanonicalHeaderKey', url: 'https://pkg.go.dev/net/http#CanonicalHeaderKey', kind: 'package' },
  ],
  thinking: {
    model:
      'Every byte of a request is an untrusted string that arrived from a stranger. A handler\'s first job is to turn those strings into typed, checked values, or to stop with a 400 that tells the client exactly what was wrong.',
    questions: [
      'Where does each input come from: path, query, header, form or body?',
      'What should happen if it is missing, repeated, empty or malformed?',
      'What type and range does the rest of the code expect?',
      'Should this request keep working if the client has already gone away?',
    ],
    approach: [
      'List the inputs the handler needs and the source of each.',
      'For each, write down its default (if optional) and its valid range (if present).',
      'Parse once at the top of the handler into a typed struct, collecting errors into a 400.',
      'Pass r.Context() to every downstream call so a vanished client stops the work.',
      'Test with missing, repeated, oversized and nonsense values, not just the happy path.',
    ],
    rulesOfThumb: [
      'Absent means default; present but invalid means 400. Never silently treat garbage as the default.',
      'Use Header.Get, not map indexing, unless you have canonicalized the key yourself.',
      'Parse at the edge, pass typed values inward; services should never see raw strings from HTTP.',
    ],
    misconceptions: [
      {
        myth: 'strconv.Atoi failing just gives 0, which is fine as a default.',
        reality: 'Ignoring the error turns `limit=abc` into 0 silently; the client never learns it sent bad input.',
      },
      {
        myth: 'Headers are a plain map, so keys must match exactly.',
        reality: 'Header methods canonicalize keys, so Get is case-insensitive; direct map indexing is not.',
      },
    ],
    models: ['think-like-an-attacker', 'boundaries-and-contracts', 'errors-are-values'],
  },
}
