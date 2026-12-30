import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-routing-servemux',
  moduleId: 'l5-m04-routing',
  title: 'Routing with the standard ServeMux',
  minutes: 14,
  glossary: ['servemux', 'path-value', 'http-handler', 'net-http'],
  objectives: [
    'Write Go 1.22+ patterns with methods, wildcards {name}, {name...} and {$}',
    'Read wildcard values with Request.PathValue',
    'Predict which pattern wins using the most-specific-wins rule',
    'Recognize conflicting patterns, trailing-slash redirects, 404 and 405 behavior',
  ],
  skills: ['backend', 'networking'],
  intro: md(
    "Before Go 1.22 the standard `ServeMux` matched only path prefixes, so almost every project pulled in a third-party router to get `GET /users/{id}`. Go 1.22 extended the patterns: a pattern can now name an HTTP **method**, a **host**, and **wildcards** in path segments, and the handler reads them with `r.PathValue`. For most REST APIs the standard library is now enough.",
    "A pattern has the form `[METHOD ][HOST]/[PATH]`. Examples: `GET /users/{id}`, `POST /users`, `/static/{path...}`, `GET /{$}`, `api.example.com/`.",
  ),
  analogy: md(
    "Think of mail sorting. A letter addressed to *12 Baker Street, Flat 3* goes to the most specific box that fits. A box labelled *Baker Street* catches everything else on that street. If two boxes would both fit some letters, but neither is clearly more specific (*any street, flat 3* vs *Baker Street, any flat*), the sorting office refuses to set them up at all rather than guess. That's what ServeMux does at registration time.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /users/{id}', 'GET /users/me', 'POST /users', 'DELETE /users/{id}', 'GET /static/{path...}', 'GET /{$}'],
        middleware: ['logging'],
        withDB: true,
      },
    },
    caption: md(
      "Send `GET /users/me` and `GET /users/42`: both match `/users/{id}`'s shape, but the literal `me` is more specific, so it wins. Try `GET /static/css/site.css` for a multi-segment wildcard, `GET /` vs `GET /x` to see what `{$}` does, and `PUT /users/1` for a 405.",
    ),
  },
  internals: md(
    "### Pattern syntax (net/http docs)",
    "- **Method**: `GET /x` matches GET **and HEAD**; other methods must match exactly. No method matches every method.\n- **Wildcards**: `{id}` matches one full path segment. `{path...}` must be last and matches the rest of the path (possibly empty). Read them with `r.PathValue(\"id\")`; a name that isn't in the pattern returns \"\".\n- **`{$}`**: matches only the end of the path. `/` alone matches **everything** (it's a prefix pattern); `/{$}` matches only `/`.\n- **Trailing slash**: a pattern ending in `/` matches the whole subtree (`/admin/` matches `/admin/users`). If a request is for `/admin` and only `/admin/` is registered, the mux redirects to `/admin/` (307 in Go 1.27, as the example shows).\n- **Host**: `example.com/` matches only requests for that host.",
    "### Precedence: most specific wins",
    "If two patterns match a request, the one that matches a **strict subset** of the other's requests wins. `/users/me` beats `/users/{id}`; `GET /x` beats `/x`; `/files/{path...}` loses to `/files/readme`. There's one tie-breaker: a pattern with a host beats one without.",
    "If two patterns overlap and neither is more specific, for example `GET /posts/{id}` and `GET /{resource}/latest`, which both match `/posts/latest`, registration **panics**. You learn about ambiguity at startup, not from a misrouted request in production.",
    "### 404 vs 405",
    "If no pattern matches the path, the mux replies 404. If some pattern matches the path but not the method, it replies **405 Method Not Allowed** and sets `Allow` to the methods that would have matched.",
    "### Matching is on the cleaned, unescaped path",
    "Wildcards match segments after unescaping, so `/users/a%2Fb` gives `PathValue(\"id\") == \"a/b\"` for `/users/{id}`. Paths with `..` or `//` are cleaned and redirected before matching. The query string never takes part in routing.",
  ),
  deepDive: md(
    "### Trailing-slash redirects, precisely",
    "If `/admin/` is registered and a request arrives for `/admin`, the mux replies with a redirect to `/admin/`. In Go 1.27 the source uses `StatusTemporaryRedirect` (307), which tells clients to repeat the same method and body at the new URL. The same redirect is used when the mux cleans a path such as `/a/../b`. API clients that don't follow redirects will just see a 307, which is one more reason to register exact paths for API routes.",
    "### Version history",
    "The enhanced patterns arrived in Go 1.22. Setting `GODEBUG=httpmuxgo121=1` restores the old behavior, where `GET /x` would have been a literal path with a space in it. Module `go` lines below 1.22 get the old behavior by default.",
    "### Setting path values in tests",
    "If you call a handler directly (without the mux), `PathValue` returns \"\". Either route the request through the mux, or set the value yourself:",
    fence(`req := httptest.NewRequest("GET", "/users/42", nil)
req.SetPathValue("id", "42")
getUser(rec, req)`),
  ),
  example: {
    runnable: true,
    code: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func show(name string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "%s id=%q path=%q", name, r.PathValue("id"), r.PathValue("path"))
	}
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /users/{id}", show("getUser"))
	mux.HandleFunc("GET /users/me", show("me"))
	mux.HandleFunc("DELETE /users/{id}", show("deleteUser"))
	mux.HandleFunc("GET /files/{path...}", show("files"))
	mux.HandleFunc("/admin/", show("admin"))
	mux.HandleFunc("GET /{$}", show("home"))

	reqs := [][2]string{
		{"GET", "/users/42"},
		{"GET", "/users/me"},
		{"DELETE", "/users/7"},
		{"PUT", "/users/7"},
		{"GET", "/files/css/site.css"},
		{"GET", "/admin"},
		{"GET", "/"},
		{"GET", "/nope"},
	}
	for _, rq := range reqs {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(rq[0], rq[1], nil))
		body := rec.Body.String()
		if rec.Code != 200 {
			body = rec.Header().Get("Allow") + rec.Header().Get("Location")
		}
		fmt.Printf("%-6s %-19s %d %s\n", rq[0], rq[1], rec.Code, body)
	}
}
`,
    expectedOutput: `GET    /users/42           200 getUser id="42" path=""
GET    /users/me           200 me id="" path=""
DELETE /users/7            200 deleteUser id="7" path=""
PUT    /users/7            405 DELETE, GET, HEAD
GET    /files/css/site.css 200 files id="" path="css/site.css"
GET    /admin              307 /admin/
GET    /                   200 home id="" path=""
GET    /nope               404`,
  },
  walkthrough: [
    { lines: [9, 13], text: "One handler factory prints the handler name and both path values, so we can see exactly what matched." },
    { lines: [16, 22], text: "Six patterns: method + wildcard, a literal that overlaps a wildcard, a different method on the same path, a rest-of-path wildcard, a subtree prefix with no method, and `{$}` for the root only." },
    { lines: [25, 26], text: "`/users/42` matches only the wildcard pattern, so `id` is `\"42\"`. `/users/me` matches both, and the literal wins; registration order is irrelevant." },
    { lines: [27, 28], text: "`DELETE` has its own pattern on the same path. `PUT` matches the path but no method, so the mux answers **405** and lists every method registered for that path shape: `DELETE, GET, HEAD` (GET implies HEAD)." },
    { lines: [29, 30], text: "`{path...}` captures `css/site.css`, slashes included. `/admin` without the slash is redirected (307) to the registered subtree `/admin/`." },
    { lines: [31, 32], text: "`GET /{$}` matches only `/`. Because no catch-all `/` pattern exists, `/nope` is a clean 404." },
    { lines: [34, 42], text: "Each request goes through the mux. For non-200 responses the loop prints the `Allow` or `Location` header instead of the body." },
  ],
  mistakes: [
    {
      title: 'Registering "/" when you meant only the home page',
      wrong: go`
mux.HandleFunc("GET /", home) // also matches /favicon.ico, /typo, /anything`,
      right: go`
mux.HandleFunc("GET /{$}", home) // exactly "/"; unknown paths get a 404`,
      explanation: "A pattern ending in `/` matches the whole subtree, so `GET /` catches every GET that nothing else matched. Your home handler then answers 200 for typos and probes, and real 404s disappear. Use `{$}` to anchor the end.",
    },
    {
      title: 'Ambiguous overlapping patterns',
      wrong: go`
mux.HandleFunc("GET /posts/{id}", getPost)
mux.HandleFunc("GET /{resource}/latest", latest)`,
      right: go`
mux.HandleFunc("GET /posts/{id}", getPost)
mux.HandleFunc("GET /posts/latest", latestPost) // literal: strictly more specific`,
      explanation: md(
        "Both patterns match `/posts/latest` and neither is more specific, so the second registration panics (message shortened):",
        fence(`panic: pattern "GET /{resource}/latest" (registered at main.go:12) conflicts with pattern "GET /posts/{id}" (registered at main.go:11):
GET /{resource}/latest and GET /posts/{id} both match some paths, like "/posts/latest".
But neither is more specific than the other.`, 'text'),
        "Restructure so one pattern is clearly more specific.",
      ),
    },
    {
      title: 'Calling a handler directly and expecting PathValue',
      wrong: go`
req := httptest.NewRequest("GET", "/users/42", nil)
getUser(rec, req) // r.PathValue("id") == ""`,
      right: go`
req := httptest.NewRequest("GET", "/users/42", nil)
req.SetPathValue("id", "42")
getUser(rec, req)`,
      explanation: "Path values are filled in by the mux during matching. A test that bypasses the mux must route through it or call `SetPathValue`.",
    },
    {
      title: 'A go.mod older than 1.22',
      explanation: "If `go.mod` says `go 1.21`, the old mux semantics apply: `\"GET /users/{id}\"` is treated as a literal path, and nothing matches the way you expect. Keep the `go` line current (the course uses `go 1.27`).",
    },
  ],
  bestPractices: [
    "Put the method in every API pattern (`GET /users/{id}`) so other methods get a correct 405.",
    "Anchor exact paths with `{$}`; reserve trailing-slash subtree patterns for real subtrees like static files.",
    "Use literal segments for special cases (`/users/me`) and rely on most-specific-wins instead of ordering tricks.",
    "Treat registration panics as design feedback: they mean two routes are ambiguous.",
    "Parse and validate path values (`strconv.Atoi`) in the handler; the mux only guarantees a non-empty segment.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Patterns `GET /users/{id}` and `GET /users/me` are both registered. Which handles `GET /users/me`?',
      options: [
        'Whichever was registered first',
        'Whichever was registered last',
        '`GET /users/me`, because it matches a strict subset of requests',
        'Registration panics because they overlap',
      ],
      answer: 2,
      explanation: "Registration order doesn't matter. The literal pattern matches only `/users/me`, a subset of what `{id}` matches, so it is more specific and wins.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "root")
	})
	mux.HandleFunc("GET /api/{v}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "api ", r.PathValue("v"))
	})
	for _, p := range []string{"/", "/api/x", "/api/x/y", "/favicon.ico"} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest("GET", p, nil))
		fmt.Println(p, rec.Body.String())
	}
}
`,
      answer: `/ root
/api/x api x
/api/x/y root
/favicon.ico root`,
      explanation: "`{v}` matches exactly one segment, so `/api/x/y` doesn't match it. `GET /` is a subtree pattern that catches everything else, including `/favicon.ico`. Use `GET /{$}` if you only want the root.",
    },
    {
      kind: 'mcq',
      prompt: 'Only `POST /orders` is registered. A client sends `GET /orders`. What happens?',
      options: [
        '404 Not Found',
        '405 Method Not Allowed with `Allow: POST`',
        'The POST handler runs with r.Method == "GET"',
        '400 Bad Request',
      ],
      answer: 1,
      explanation: "The path matches a pattern but the method doesn't, so ServeMux answers 405 and lists the allowed methods in the `Allow` header.",
    },
    {
      kind: 'findbug',
      prompt: 'The test expects `deleted 42`, but the handler prints `deleted ` (empty id). Click the line that causes it.',
      code: go`
func deleteItem(w http.ResponseWriter, r *http.Request) {
	fmt.Fprint(w, "deleted ", r.PathValue("id"))
}

func TestDelete(t *testing.T) {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest("DELETE", "/items/42", nil)
	deleteItem(rec, req)
	if rec.Body.String() != "deleted 42" {
		t.Fatal(rec.Body.String())
	}
}`,
      bugLines: [8],
      explanation: "The handler is called directly, so no mux ever matched `DELETE /items/{id}` and no path value was set. Route the request through a mux, or call `req.SetPathValue(\"id\", \"42\")` first.",
    },
  ],
  exercises: [
    {
      id: 'l5-routing-servemux-ex1',
      title: 'Route a bookshop API',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Fill in `routes()` so the mux serves these routes, writing exactly the bodies shown (200 unless stated):",
        "| Request | Body |\n|---|---|\n| `GET /books` | `list` |\n| `POST /books` | `created` with status **201** |\n| `GET /books/{id}` | `book <id>` |\n| `GET /books/{id}/chapters/{n}` | `book <id> chapter <n>` |\n| `GET /books/new` | `form` |\n| `GET /assets/<anything>` | `asset <rest of path>` |\n| `GET /` only | `home` |",
        "Any other path must be a 404 (in particular `/unknown`), and `DELETE /books/1` must be a 405.",
      ),
      starter: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func routes() *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /books", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "list")
	})
	// TODO: the remaining routes
	return mux
}

func main() {
	rec := httptest.NewRecorder()
	routes().ServeHTTP(rec, httptest.NewRequest("GET", "/books/7/chapters/2", nil))
	fmt.Println(rec.Code, rec.Body.String())
}
`,
      solution: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func routes() *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /books", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "list")
	})
	mux.HandleFunc("POST /books", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusCreated)
		fmt.Fprint(w, "created")
	})
	mux.HandleFunc("GET /books/{id}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "book ", r.PathValue("id"))
	})
	mux.HandleFunc("GET /books/{id}/chapters/{n}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "book %s chapter %s", r.PathValue("id"), r.PathValue("n"))
	})
	mux.HandleFunc("GET /books/new", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "form")
	})
	mux.HandleFunc("GET /assets/{path...}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "asset ", r.PathValue("path"))
	})
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "home")
	})
	return mux
}

func main() {
	rec := httptest.NewRecorder()
	routes().ServeHTTP(rec, httptest.NewRequest("GET", "/books/7/chapters/2", nil))
	fmt.Println(rec.Code, rec.Body.String())
}
`,
      hints: [
        "Each row is one `mux.HandleFunc(\"METHOD /path\", ...)`. Read wildcards with `r.PathValue`.",
        "`GET /books/new` and `GET /books/{id}` can coexist: the literal is more specific. Registration order doesn't matter.",
        "Use `{path...}` for the assets subtree and `GET /{$}` for the home page, so `/unknown` stays a 404.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"net/http/httptest"
	"testing"
)

func TestRoutes(t *testing.T) {
	mux := routes()
	cases := []struct {
		method, path string
		code         int
		body         string
	}{
		{"GET", "/books", 200, "list"},
		{"POST", "/books", 201, "created"},
		{"GET", "/books/9", 200, "book 9"},
		{"GET", "/books/9/chapters/3", 200, "book 9 chapter 3"},
		{"GET", "/books/new", 200, "form"},
		{"GET", "/assets/img/logo.png", 200, "asset img/logo.png"},
		{"GET", "/", 200, "home"},
		{"HEAD", "/books", 200, ""},
	}
	for _, c := range cases {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(c.method, c.path, nil))
		if rec.Code != c.code || (c.method != "HEAD" && rec.Body.String() != c.body) {
			t.Errorf("%s %s = %d %q, want %d %q", c.method, c.path, rec.Code, rec.Body.String(), c.code, c.body)
		}
	}
}

func TestNotFoundAndMethod(t *testing.T) {
	mux := routes()
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("GET", "/unknown", nil))
	if rec.Code != 404 {
		t.Errorf("GET /unknown = %d, want 404 (is the home route anchored with {$}?)", rec.Code)
	}
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("DELETE", "/books/1", nil))
	if rec.Code != 405 {
		t.Errorf("DELETE /books/1 = %d, want 405", rec.Code)
	}
}
`,
      },
      expectedOutputDescription: 'Every route returns its body, `/unknown` is 404 and `DELETE /books/1` is 405.',
    },
  ],
  summary: [
    'Go 1.22+ ServeMux patterns: [METHOD ][HOST]/path with {name}, {name...} and {$}.',
    'GET patterns also match HEAD; read wildcards with r.PathValue.',
    'The most specific pattern wins regardless of registration order; ambiguous overlaps panic at registration.',
    'A trailing slash means "this subtree"; use {$} to match an exact path.',
    'Unmatched paths get 404; matched paths with the wrong method get 405 with an Allow header.',
  ],
  furtherReading: [
    { title: 'Routing Enhancements for Go 1.22', url: 'https://go.dev/blog/routing-enhancements', kind: 'blog' },
    { title: 'net/http: ServeMux (patterns and precedence)', url: 'https://pkg.go.dev/net/http#ServeMux', kind: 'package' },
    { title: 'Go 1.22 release notes: enhanced routing patterns', url: 'https://go.dev/doc/go1.22#enhanced_routing_patterns', kind: 'official' },
  ],
  thinking: {
    model:
      'ServeMux does not check patterns in order; it picks the most specific pattern that matches, and refuses at startup to accept two patterns where neither is more specific. Think of routing as a contest that the narrowest pattern always wins.',
    questions: [
      'Which patterns match this request at all?',
      'Of those, is one strictly more specific than all the others?',
      'Does a trailing slash here mean "this exact path" or "this whole subtree"?',
      'What should the client get for an unknown path versus a known path with the wrong method?',
      'Is the module\'s go.mod new enough for the 1.22 pattern syntax?',
    ],
    approach: [
      'Write the route table first as a list of method + pattern lines, before any handler code.',
      'For a tricky URL, list every pattern that matches it and pick the one that matches a subset of what the others match.',
      'Check each pattern ending in `/` and decide whether it should be a subtree or `{$}`.',
      'Register all routes in one function so conflicting patterns panic in a test, not in production.',
      'Hit the server with a wrong method and an unknown path and check you get 405 and 404.',
    ],
    rulesOfThumb: [
      'Registration order never matters; if you find yourself reordering routes to fix a bug, the patterns overlap.',
      '`/` catches everything; use `/{$}` for the home page.',
      'Read path values only inside handlers reached through the mux; a direct call has no PathValue unless you set it.',
    ],
    misconceptions: [
      {
        myth: 'The first matching route wins, as in many other frameworks.',
        reality: 'The most specific match wins regardless of order, and ambiguous overlaps panic at registration.',
      },
    ],
    models: ['run-it-in-your-head', 'predict-then-check', 'boundaries-and-contracts'],
  },
}
