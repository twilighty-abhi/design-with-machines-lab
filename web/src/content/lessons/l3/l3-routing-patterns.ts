import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3b.ts'

export const lesson: Lesson = {
  id: 'l3-routing-patterns',
  moduleId: 'l3-m12-routing',
  title: 'ServeMux patterns (Go 1.22+)',
  minutes: 14,
  objectives: [
    'Write ServeMux patterns with a method, an optional host and a path',
    'Capture path segments with {name} and remainders with {name...}, and read them with Request.PathValue',
    'Use a trailing slash for subtrees and {$} for an exact match',
    'Recognize invalid patterns and the panics they cause at registration',
  ],
  skills: ['backend', 'networking'],
  intro: md(
    "Before Go 1.22, `http.ServeMux` only matched fixed path prefixes. Method checks and path parameters meant hand-written `switch r.Method` blocks and `strings.Split(r.URL.Path, \"/\")`, so most projects pulled in a third-party router.",
    "Go 1.22 extended the standard mux: a pattern can name an **HTTP method**, contain **wildcards** like `{id}`, and match a whole remainder with `{path...}`. The handler reads the captured values with `r.PathValue(\"id\")`. For typical REST APIs, the standard library router is now enough.",
    fence(`mux.HandleFunc("GET /items/{id}", getItem)
mux.HandleFunc("POST /items", createItem)
mux.HandleFunc("GET /files/{path...}", serveFile)`),
  ),
  analogy: md(
    "A mail room with labeled pigeonholes. \"`GET /items/{id}`\" is a hole labeled *items, any single number, read requests only*; the clerk writes the number on a sticky note (`PathValue`). \"`/files/`\" with a trailing slash is a whole shelf: anything addressed under it lands there. \"`/{$}`\" is the hole for letters addressed to exactly the front door and nowhere else.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: { routes: ['GET /items/{id}', 'POST /items', 'DELETE /items/{id}', 'GET /files/{path...}', 'GET /{$}'] },
    },
    caption: md(
      "Try `GET /items/42`, `HEAD /items/42`, `PUT /items/42`, `GET /files/a/b/c.txt`, `GET /` and `GET /about`. The mux panel shows which pattern matched, the captured wildcard values, and the automatic 404/405 responses. The routing decisions follow the real Go 1.22+ matching rules; the surrounding request flow is a conceptual model.",
    ),
  },
  internals: md(
    "### Pattern syntax",
    fence(`[METHOD ][HOST]/[PATH]

GET /items/{id}            method GET (and HEAD), any host, path with one wildcard segment
POST /items                exact path /items, POST only
/static/                   any method; trailing slash = this path and everything below it
GET /files/{path...}       {name...} matches the rest of the path (can be empty); must be last
GET /{$}                   {$} = exactly "/" (no subtree); only allowed at the end
api.example.com/           requests whose Host is api.example.com`, 'text'),
    "- Method names are case-sensitive and followed by **one or more spaces**. A pattern with `GET` also matches `HEAD`; other methods match only themselves. No method means any method.\n- A wildcard must be a **whole segment**: `/b_{bucket}` is invalid. Wildcard names must be valid Go identifiers and unique within a pattern.\n- `{name}` matches exactly one non-empty segment. Values are unescaped per segment, so `/items/a%2Fb` gives `id = \"a/b\"`.\n- A path without a trailing slash matches exactly. A path ending in `/` matches that path and **every path below it**, like the pre-1.22 mux. To match only the slash path itself, end it with `{$}`.",
    "### What you get in the handler",
    "- `r.PathValue(name)` returns the captured value, or `\"\"` if the matched pattern has no such wildcard.\n- `r.Pattern` (Go 1.23) is the pattern string that matched: handy as a low-cardinality label for metrics and logs.\n- `r.SetPathValue(name, value)` sets a value, for tests or for other routers that want to expose `PathValue`.",
    "### Automatic responses",
    "- No pattern matches the path → `404 page not found`.\n- A pattern matches the path but not the method → `405 Method Not Allowed` with an `Allow` header listing the methods that would match (`GET, HEAD` for a GET pattern).\n- A request for `/dir` when only `/dir/` is registered → a redirect to `/dir/` (`307 Temporary Redirect` in current Go).",
    "### Errors at registration",
    "`Handle`/`HandleFunc` **panic** on an invalid pattern or on a conflict with an already registered pattern (next lesson). That's deliberate: routing mistakes show up the moment the program starts, not on the first request.",
    "### Compatibility",
    "These rules apply when the main module's `go` line is 1.22 or later. Setting `GODEBUG=httpmuxgo121=1` restores the old prefix-only behavior for programs that relied on, for example, literal `{` in paths.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "home")
	})
	mux.HandleFunc("GET /items/{id}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "item id=%s", r.PathValue("id"))
	})
	mux.HandleFunc("POST /items", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusCreated)
		fmt.Fprint(w, "created")
	})
	mux.HandleFunc("GET /users/{uid}/posts/{pid}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "user=%s post=%s", r.PathValue("uid"), r.PathValue("pid"))
	})
	mux.HandleFunc("GET /files/{path...}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "file path=%q", r.PathValue("path"))
	})

	requests := []string{
		"GET /",
		"GET /about",
		"GET /items/42",
		"HEAD /items/42",
		"POST /items",
		"DELETE /items/42",
		"GET /users/7/posts/99",
		"GET /files/docs/2024/report.pdf",
		"GET /files/",
	}
	for _, req := range requests {
		var method, target string
		fmt.Sscan(req, &method, &target)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(method, target, nil))
		fmt.Printf("%-32s %d %s\\n", req, rec.Code, strings.TrimSpace(rec.Body.String()))
	}
}`,
    expectedOutput: `GET /                            200 home
GET /about                       404 404 page not found
GET /items/42                    200 item id=42
HEAD /items/42                   200 item id=42
POST /items                      201 created
DELETE /items/42                 405 Method Not Allowed
GET /users/7/posts/99            200 user=7 post=99
GET /files/docs/2024/report.pdf  200 file path="docs/2024/report.pdf"
GET /files/                      200 file path=""`,
  },
  walkthrough: [
    { lines: [12, 14], text: "`GET /{$}` matches only `/`. Without `{$}`, the pattern `/` would match **every** path, and `GET /about` would be served by the home handler instead of getting a 404." },
    { lines: [15, 17], text: "`{id}` captures one segment; `r.PathValue(\"id\")` returns it as a string. Converting and validating it (e.g. `strconv.Atoi`) is the handler's job." },
    { lines: [18, 21], text: "`POST /items` and `GET /items/{id}` coexist: different paths, different methods." },
    { lines: [22, 24], text: "Patterns can have several wildcards, each with its own name." },
    { lines: [25, 27], text: "`{path...}` takes the remainder of the path, slashes included, and may be empty: `/files/` gives `path = \"\"`." },
    { lines: [29, 47], text: "We feed requests through the mux with a recorder. `HEAD` is served by the `GET` pattern; `DELETE /items/42` matches a path but no method, so the mux answers 405 by itself; `/about` matches nothing, so 404." },
  ],
  mistakes: [
    {
      title: 'Forgetting the space after the method',
      wrong: `mux.HandleFunc("GET/items", listItems)`,
      right: `mux.HandleFunc("GET /items", listItems)`,
      explanation: "This doesn't panic: `GET/items` parses as **host** `GET` with path `/items`, so it only matches requests whose `Host` header is `GET`. Every real request gets a 404. Likewise `\"get /items\"` registers the method `get`, which never matches `GET` because methods are case-sensitive.",
    },
    {
      title: 'A wildcard that is only part of a segment',
      wrong: `mux.HandleFunc("GET /b_{bucket}", h)`,
      right: `mux.HandleFunc("GET /b/{bucket}", h)`,
      explanation: md(
        "Wildcards must be whole segments. Registration panics at startup:",
        fence(`parsing "GET /b_{bucket}": at offset 5: bad wildcard segment (must start with '{')`, 'text'),
        "If you really need a prefix inside a segment, capture the full segment and use `strings.CutPrefix` in the handler.",
      ),
    },
    {
      title: 'A {name...} wildcard that is not last',
      wrong: `mux.HandleFunc("GET /files/{path...}/meta", h)`,
      right: `mux.HandleFunc("GET /meta/files/{path...}", h)`,
      explanation: md(
        "The remainder wildcard has to end the pattern:",
        fence(`parsing "GET /files/{path...}/meta": at offset 11: {...} wildcard not at end`, 'text'),
      ),
    },
    {
      title: 'Registering "/" as a home page',
      wrong: `mux.HandleFunc("/", home) // also catches /typo, /favicon.ico, ...`,
      right: `mux.HandleFunc("GET /{$}", home)`,
      explanation: "`/` ends in a slash, so it's a subtree pattern matching everything not matched elsewhere. Your home page then answers 200 for every mistyped URL. Use `/{$}` for the exact root.",
    },
  ],
  bestPractices: [
    "Put the method in every API pattern (`GET /items/{id}`) and let the mux produce 405s with a correct `Allow` header.",
    "Use `/{$}` for an exact root and trailing-slash patterns only when you really want a subtree.",
    "Validate and convert `PathValue` strings in the handler; a wildcard only guarantees a non-empty segment.",
    "Register all routes in one `routes()` function so the full API is visible in one place and tested via the returned handler.",
    "Use `r.Pattern` (not `r.URL.Path`) as the route label in metrics to keep cardinality low.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does each request print?',
      code: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /docs/{name}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "doc %s", r.PathValue("name"))
	})
	mux.HandleFunc("/docs/", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "tree %s", r.URL.Path)
	})
	for _, p := range []string{"/docs/intro", "/docs/a/b", "/docs/"} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest("GET", p, nil))
		fmt.Println(rec.Code, rec.Body.String())
	}
}`,
      answer: `200 doc intro
200 tree /docs/a/b
200 tree /docs/`,
      explanation: "`{name}` matches exactly one non-empty segment, so only `/docs/intro` fits it. `/docs/a/b` has two segments and `/docs/` has an empty one, so both fall to the subtree pattern `/docs/`.",
    },
    {
      kind: 'mcq',
      prompt: 'Only `GET /items/{id}` is registered for that path. A client sends `PATCH /items/3`. What happens?',
      options: [
        '404 page not found',
        '405 Method Not Allowed with "Allow: GET, HEAD"',
        'The GET handler runs with r.Method == "PATCH"',
        'The mux panics',
      ],
      answer: 1,
      explanation: "The path matches but the method doesn't, so the mux replies 405 and lists the methods that would have matched. GET patterns also accept HEAD.",
    },
    {
      kind: 'findbug',
      prompt: 'Requests to `/users/7` always return 404. Click the buggy line.',
      code: `func routes() *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /users", listUsers)
	mux.HandleFunc("GET/users/{id}", getUser)
	mux.HandleFunc("POST /users", createUser)
	return mux
}`,
      bugLines: [4],
      explanation: "Without a space, `GET/users/{id}` is parsed as host `GET` plus path `/users/{id}`. It's a valid pattern, so nothing panics, but it only matches requests with `Host: GET`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which pattern serves `/` and nothing else?',
      options: ['"/"', '"GET /"', '"GET /{$}"', '"GET /{path...}"'],
      answer: 2,
      explanation: "`{$}` anchors the match at the end of the path. `/` and `GET /` are subtree patterns (they end in a slash), and `{path...}` matches every path.",
    },
  ],
  exercises: [
    {
      id: 'l3-routing-patterns-ex1',
      title: 'Route a books API',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `NewRouter() http.Handler` using only `http.NewServeMux` patterns, with no manual method or path parsing. Responses are plain text written with `fmt.Fprintf`:",
        "- `GET /` → `index` (but `GET /nope` must be a 404)\n- `GET /books/{id}` → `book <id>`\n- `GET /books/{id}/chapters/{n}` → `book <id> chapter <n>`\n- `DELETE /books/{id}` → status `204`, no body\n- `GET /static/{path...}` → `static <path>`\n- Any other method on `/books/{id}` must get the mux's automatic `405`.",
      ),
      starter: `package main

import (
	"fmt"
	"net/http"
)

func NewRouter() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "index")
	})
	// TODO: the other routes
	return mux
}

func main() { fmt.Println("see the tests") }`,
      solution: `package main

import (
	"fmt"
	"net/http"
)

func NewRouter() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "index")
	})
	mux.HandleFunc("GET /books/{id}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "book %s", r.PathValue("id"))
	})
	mux.HandleFunc("GET /books/{id}/chapters/{n}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "book %s chapter %s", r.PathValue("id"), r.PathValue("n"))
	})
	mux.HandleFunc("DELETE /books/{id}", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /static/{path...}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "static %s", r.PathValue("path"))
	})
	return mux
}

func main() { fmt.Println("see the tests") }`,
      hints: [
        "`\"/\"` matches every path. Which pattern matches only the root?",
        "Each route is one `mux.HandleFunc(\"METHOD /path/{wildcard}\", ...)`; read wildcards with `r.PathValue`.",
        "For DELETE, `w.WriteHeader(http.StatusNoContent)` and write nothing. The 405 for other methods comes for free once every pattern has a method.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"net/http/httptest"
	"testing"
)

func TestRoutes(t *testing.T) {
	h := NewRouter()
	tests := []struct {
		method, target string
		code           int
		body           string
	}{
		{"GET", "/", 200, "index"},
		{"GET", "/nope", 404, ""},
		{"GET", "/books/7", 200, "book 7"},
		{"GET", "/books/7/chapters/3", 200, "book 7 chapter 3"},
		{"DELETE", "/books/7", 204, ""},
		{"PUT", "/books/7", 405, ""},
		{"GET", "/static/css/site.css", 200, "static css/site.css"},
		{"HEAD", "/books/9", 200, ""},
	}
	for _, tc := range tests {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(tc.method, tc.target, nil))
		if rec.Code != tc.code {
			t.Errorf("%s %s: status %d, want %d", tc.method, tc.target, rec.Code, tc.code)
			continue
		}
		if tc.body != "" && rec.Body.String() != tc.body {
			t.Errorf("%s %s: body %q, want %q", tc.method, tc.target, rec.Body.String(), tc.body)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestRoutes` passes for all eight requests.',
    },
  ],
  summary: [
    'Since Go 1.22, ServeMux patterns are [METHOD ][HOST]/PATH with {name} and {name...} wildcards.',
    'r.PathValue(name) returns the captured segment; r.Pattern (Go 1.23) is the pattern that matched.',
    'A trailing slash matches a subtree; {$} matches exactly; GET also matches HEAD.',
    'The mux replies 404 when no path matches and 405 with an Allow header when only the method is wrong.',
    'Invalid patterns panic at registration, so routing bugs surface at startup.',
  ],
  furtherReading: [
    { title: 'Go blog: Routing Enhancements for Go 1.22', url: 'https://go.dev/blog/routing-enhancements', kind: 'blog' },
    { title: 'net/http: ServeMux (pattern syntax)', url: 'https://pkg.go.dev/net/http#ServeMux', kind: 'package' },
    { title: 'net/http: Request.PathValue', url: 'https://pkg.go.dev/net/http#Request.PathValue', kind: 'package' },
    { title: 'Go 1.22 release notes: enhanced routing patterns', url: 'https://go.dev/doc/go1.22#enhanced_routing_patterns', kind: 'official' },
  ],
  glossary: ['net-http', 'http-handler', 'servemux', 'path-value'],
  thinking: {
    model:
      'A pattern is a template laid over the URL **segment by segment**: literals must match exactly, `{name}` grabs one segment, `{name...}` grabs the rest, and a trailing slash means "this path and everything below it". The mux checks every template at registration, so a bad route fails at startup, not in production.',
    questions: [
      'Should this route match one exact path, or a whole subtree?',
      'Which segments vary, and what should they be called?',
      'Which methods should this route accept, and what should other methods get?',
      'Is there a catch-all (`"/"`) that will swallow unknown paths?',
    ],
    approach: [
      'List the endpoints as `METHOD /path` lines before writing any code.',
      'Turn each variable segment into `{name}`, and a trailing file-path-like remainder into `{name...}`.',
      'Add `{$}` to any route ending in `/` that should match only that exact path.',
      'Register everything at startup and let a panic flag any invalid pattern.',
      'Read captured values with `r.PathValue` and validate them like any other user input.',
    ],
    rulesOfThumb: [
      'Exactly one space after the method: `"GET /items/{id}"`.',
      'Use `"/{$}"` for a home page; plain `"/"` matches every path.',
      'Wildcards are whole segments; parse prefixes such as `v1-` inside the handler.',
    ],
    misconceptions: [
      {
        myth: '`"/"` registers the home page.',
        reality: 'The trailing slash makes it a subtree, so it matches every path nothing else matched, and typos come back as 200 instead of 404.',
      },
      {
        myth: 'A value from `PathValue` is already validated.',
        reality: 'It is the raw segment text. Parse and check it (for example with `strconv.Atoi`) before using it.',
      },
    ],
    models: ['boundaries-and-contracts', 'short-feedback-loops'],
  },
}
