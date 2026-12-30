import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3b.ts'

export const lesson: Lesson = {
  id: 'l3-routing-precedence',
  moduleId: 'l3-m12-routing',
  title: 'Route precedence and conflicts',
  minutes: 10,
  objectives: [
    'Apply the "most specific pattern wins" rule, which does not depend on registration order',
    'Predict when two patterns conflict and make registration panic',
    'Explain when the mux answers 404 and when it answers 405',
    'Fix conflicts by making one pattern strictly more specific',
  ],
  skills: ['backend', 'networking'],
  intro: md(
    "Once patterns have wildcards, several can match one request: `/posts/latest` matches both `GET /posts/{id}` and `GET /posts/latest`. Many routers resolve this by registration order (first match wins), which makes behavior depend on where a line sits in a file.",
    "Go's `ServeMux` uses one rule instead: **the most specific pattern wins**, and if two patterns overlap without either being more specific, that's a **conflict** and registration panics. Order of registration never matters.",
  ),
  analogy: md(
    "Sorting post: a letter for \"Flat 3, 12 High St\" goes to the pigeonhole for that flat, not the one for \"anything on High St\", because the flat is a narrower address. But if one hole says \"any flat 3, any street\" and another says \"any flat, 12 High St\", a letter for Flat 3 at 12 High St fits both and neither is narrower. Go's mail room refuses to open until you relabel them.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: { routes: ['GET /posts/{id}', 'GET /posts/latest', '/posts/', 'GET /{$}', '/'] },
    },
    caption: md(
      "Send `GET /posts/latest`, `GET /posts/7`, `DELETE /posts/7`, `GET /posts/7/comments`, `GET /` and `POST /`, and watch which pattern the mux chooses. Then add a route like `/{section}/latest` and see the conflict reported. Matching and conflict detection follow the real ServeMux rules; the rest of the request flow is a conceptual model.",
    ),
  },
  internals: md(
    "### Specificity (from the ServeMux documentation)",
    "Pattern **P1 is more specific than P2** if P1 matches a strict subset of P2's requests. In practice:",
    "- A literal segment beats a wildcard in the same position: `/posts/latest` beats `/posts/{id}`.\n- A single wildcard beats a remainder or subtree: `/posts/{id}` beats `/posts/{rest...}` and `/posts/`.\n- With equal paths, a pattern with a method beats one without: `GET /posts/{id}` beats `/posts/{id}`.\n- Special case: a pattern **with a host** beats one without, regardless of path. `api.local/` wins over `GET /posts/{id}` for requests to `api.local`.",
    "### Conflicts",
    "Two patterns **conflict** if some request matches both and neither is more specific. `Handle` panics when you register the second one (here `/y/{b}` after `/{a}/x`), with a message explaining why:",
    fence(`/y/{b} and /{a}/x both match some paths, like "/y/x".
But neither is more specific than the other.
/y/{b} matches "/y/b", but /{a}/x doesn't.
/{a}/x matches "/a/x", but /y/{b} doesn't.`, 'text'),
    "A subtler case mixes method and path: `GET /posts/{id}` and `/posts/latest`. The second has the more specific path, the first the more specific method, so neither wins:",
    fence(`/posts/latest matches more methods than GET /posts/{id}, but has a more specific path pattern`, 'text'),
    "Fix it by making one strictly more specific: `GET /posts/latest` is more specific than `GET /posts/{id}` on both counts. Identical patterns registered twice also panic.",
    "### 404 vs 405",
    "The mux first looks for a pattern matching the host, method and path. If none matches, it checks whether some pattern would match **the path with another method**. If so, the reply is `405 Method Not Allowed` with `Allow` listing those methods; otherwise `404`. A method-less subtree pattern such as `/posts/` matches every method, so with it registered, `DELETE /posts/7` goes to that handler rather than producing a 405.",
  ),
  deepDive: md(
    "### Why panic instead of picking one?",
    "Order-based routers produce bugs that depend on file layout: a refactor moves a line and `/users/me` starts hitting the `/users/{id}` handler with `id = \"me\"`. Go's design makes routing a property of the set of patterns. Any ambiguity is found at startup (or in any test that builds the router), not in production. The Go blog post on routing enhancements explains the reasoning.",
    "### Cost",
    "The mux indexes patterns in a tree keyed by segments, so matching doesn't scan every pattern. Conflict checking happens at registration, where the cost is paid once.",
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
	for _, p := range []string{
		"/",
		"GET /{$}",
		"/posts/",
		"GET /posts/{id}",
		"GET /posts/latest",
		"POST /posts/{id}",
		"api.local/",
	} {
		mux.HandleFunc(p, func(w http.ResponseWriter, r *http.Request) {
			fmt.Fprint(w, r.Pattern) // Go 1.23+: the pattern that matched
		})
	}

	for _, t := range []struct{ method, target, host string }{
		{"GET", "/", ""},
		{"POST", "/", ""},
		{"GET", "/posts/latest", ""},
		{"GET", "/posts/7", ""},
		{"DELETE", "/posts/7", ""},
		{"GET", "/posts/7/comments", ""},
		{"GET", "/posts/7", "api.local"},
	} {
		req := httptest.NewRequest(t.method, t.target, nil)
		if t.host != "" {
			req.Host = t.host
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		fmt.Printf("%-6s %-18s %-9s -> %q\\n", t.method, t.target, t.host, rec.Body.String())
	}

	defer func() {
		_, why, _ := strings.Cut(fmt.Sprint(recover()), "\\n")
		fmt.Println("panic:", why)
	}()
	mux.HandleFunc("/{section}/latest", func(http.ResponseWriter, *http.Request) {})
}`,
    expectedOutput: `GET    /                            -> "GET /{$}"
POST   /                            -> "/"
GET    /posts/latest                -> "GET /posts/latest"
GET    /posts/7                     -> "GET /posts/{id}"
DELETE /posts/7                     -> "/posts/"
GET    /posts/7/comments            -> "/posts/"
GET    /posts/7           api.local -> "api.local/"
panic: /{section}/latest and /posts/ both match some paths, like "/posts/latest".
But neither is more specific than the other.
/{section}/latest matches "/section/latest", but /posts/ doesn't.
/posts/ matches "/posts/", but /{section}/latest doesn't.`,
  },
  walkthrough: [
    { lines: [11, 24], text: "Seven overlapping patterns registered in an arbitrary order. Each handler just writes `r.Pattern`, so we can see which one won." },
    { lines: [26, 28], text: "`GET /` matches `/`, `GET /{$}`. The exact `{$}` pattern with a method is more specific. `POST /` can't use `GET /{$}`, so it falls back to `/`." },
    { lines: [29, 30], text: "`/posts/latest` matches four patterns; the literal `GET /posts/latest` is the most specific. `/posts/7` picks `GET /posts/{id}`." },
    { lines: [31, 32], text: "`DELETE /posts/7` doesn't get a 405: the method-less subtree `/posts/` matches any method, so it handles it. A deeper path also only fits the subtree." },
    { lines: [33, 33], text: "With `Host: api.local`, the host pattern wins over every host-less pattern, even though its path `/` is the least specific." },
    { lines: [44, 48], text: "Registering `/{section}/latest` panics: it and `/posts/` both match `/posts/latest`, but each also matches paths the other doesn't. We print the explanation part of the panic message (the first line contains file paths)." },
  ],
  mistakes: [
    {
      title: 'A method on the wildcard route but not on the literal one',
      wrong: `mux.HandleFunc("GET /users/{id}", getUser)
mux.HandleFunc("/users/me", getMe) // panics`,
      right: `mux.HandleFunc("GET /users/{id}", getUser)
mux.HandleFunc("GET /users/me", getMe)`,
      explanation: md(
        "`/users/me` has the more specific path but matches more methods, so neither pattern wins:",
        fence(`/users/me matches more methods than GET /users/{id}, but has a more specific path pattern`, 'text'),
        "Give both the same method and the literal path wins cleanly.",
      ),
    },
    {
      title: 'Generic wildcard routes that cross specific ones',
      wrong: `mux.HandleFunc("GET /users/{id}", getUser)
mux.HandleFunc("GET /{resource}/count", count) // panics: /users/count`,
      right: `mux.HandleFunc("GET /users/{id}", getUser)
mux.HandleFunc("GET /users/count", countUsers)
mux.HandleFunc("GET /orders/count", countOrders)`,
      explanation: "`/users/count` matches both, and each pattern also matches paths the other doesn't. Spell out the literal routes, or restructure the URL space (e.g. `GET /stats/{resource}/count`).",
    },
    {
      title: 'Expecting a 405 when a method-less subtree exists',
      wrong: `mux.HandleFunc("GET /api/items/{id}", getItem)
mux.Handle("/api/", apiFallback)
// DELETE /api/items/1 → apiFallback, not 405`,
      right: `mux.HandleFunc("GET /api/items/{id}", getItem)
mux.Handle("GET /api/", apiFallback)`,
      explanation: "A pattern without a method matches every method, so the request always finds a handler and the mux never produces a 405. Add methods to fallback patterns, or have the fallback return 404/405 itself.",
    },
  ],
  bestPractices: [
    "Give every API pattern a method; mixing method and method-less patterns on overlapping paths is the most common source of conflicts.",
    "Prefer literal segments for special resources (`/users/me`) alongside wildcards: the literal wins regardless of order.",
    "Build the router in a function that tests call, so a conflict panic fails `go test`, not a deploy.",
    "Read the panic message: it names both patterns, an example path that hits both, and a path only each one matches.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Which pattern serves each request? (Registration order is deliberately shuffled.)',
      code: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func main() {
	mux := http.NewServeMux()
	for _, p := range []string{"/docs/{rest...}", "GET /docs/{name}", "GET /docs/faq", "/docs/{name}"} {
		mux.HandleFunc(p, func(w http.ResponseWriter, r *http.Request) {
			fmt.Fprint(w, r.Pattern)
		})
	}
	for _, t := range [][2]string{{"GET", "/docs/faq"}, {"GET", "/docs/api"}, {"PUT", "/docs/api"}, {"GET", "/docs/a/b"}} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(t[0], t[1], nil))
		fmt.Println(t[0], t[1], "->", rec.Body.String())
	}
}`,
      answer: `GET /docs/faq -> GET /docs/faq
GET /docs/api -> GET /docs/{name}
PUT /docs/api -> /docs/{name}
GET /docs/a/b -> /docs/{rest...}`,
      explanation: "A literal beats a wildcard; a method beats no method on the same path; a single wildcard beats a remainder. `PUT` can't use `GET /docs/{name}`, so the method-less `/docs/{name}` takes it. Two segments only fit `{rest...}`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which pair of patterns makes the second registration panic?',
      options: [
        '"GET /items/{id}" then "GET /items/new"',
        '"/items/{id}" then "GET /items/{id}"',
        '"GET /{kind}/latest" then "GET /items/{id}"',
        '"GET /items/{id}" then "POST /items/{slug}"',
      ],
      answer: 2,
      explanation: "`/items/latest` matches both `GET /{kind}/latest` and `GET /items/{id}`, and neither is a subset of the other. In the other pairs one pattern is strictly more specific, or the methods differ so no request matches both.",
    },
    {
      kind: 'mcq',
      prompt: 'Does the order in which you call mux.Handle affect which handler serves a request?',
      options: [
        'Yes: the first registered match wins',
        'Yes: the last registered match wins',
        'No: the most specific pattern wins, and ambiguous overlaps panic at registration',
        'Only for patterns with hosts',
      ],
      answer: 2,
      explanation: "ServeMux precedence is defined purely by specificity. Order-independence is a design goal of the Go 1.22 mux.",
    },
  ],
  exercises: [
    {
      id: 'l3-routing-precedence-ex1',
      title: 'Untangle the conflicts',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`NewRouter` panics as soon as it's built. Read the panic message, then fix the patterns so that:",
        "- `GET /users/42` → `user 42`\n- `GET /users/me` → `me`\n- `GET /users/count` → `count users` and `GET /orders/count` → `count orders`\n- `DELETE` on any of those user paths → `405`\n- `GET /users/42/posts` → `404`",
        "Keep using the `text` helper. You may add, remove or change patterns.",
      ),
      starter: `package main

import (
	"fmt"
	"net/http"
)

func text(format string, names ...string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		args := make([]any, len(names))
		for i, n := range names {
			args[i] = r.PathValue(n)
		}
		fmt.Fprintf(w, format, args...)
	}
}

// NewRouter panics at startup. Read the panic message and fix the patterns.
func NewRouter() http.Handler {
	mux := http.NewServeMux()
	mux.Handle("GET /users/{id}", text("user %s", "id"))
	mux.Handle("/users/me", text("me"))
	mux.Handle("GET /{resource}/count", text("count %s", "resource"))
	return mux
}

func main() { fmt.Println("see the tests") }`,
      solution: `package main

import (
	"fmt"
	"net/http"
)

func text(format string, names ...string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		args := make([]any, len(names))
		for i, n := range names {
			args[i] = r.PathValue(n)
		}
		fmt.Fprintf(w, format, args...)
	}
}

func NewRouter() http.Handler {
	mux := http.NewServeMux()
	mux.Handle("GET /users/{id}", text("user %s", "id"))
	mux.Handle("GET /users/me", text("me"))
	mux.Handle("GET /users/count", text("count users"))
	mux.Handle("GET /orders/count", text("count orders"))
	return mux
}

func main() { fmt.Println("see the tests") }`,
      hints: [
        "The first panic: `/users/me` matches more methods than `GET /users/{id}` but has a more specific path. Give it the same method.",
        "The second: `GET /{resource}/count` and `GET /users/{id}` both match `/users/count`, and neither is more specific.",
        "Replace the generic count route with two literal ones, `GET /users/count` and `GET /orders/count`; literals beat `{id}`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"net/http/httptest"
	"testing"
)

func TestRouter(t *testing.T) {
	h := NewRouter()
	tests := []struct {
		method, target string
		code           int
		body           string
	}{
		{"GET", "/users/42", 200, "user 42"},
		{"GET", "/users/me", 200, "me"},
		{"GET", "/users/count", 200, "count users"},
		{"GET", "/orders/count", 200, "count orders"},
		{"DELETE", "/users/me", 405, ""},
		{"DELETE", "/users/42", 405, ""},
		{"GET", "/users/42/posts", 404, ""},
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
      expectedOutputDescription: '`NewRouter` builds without panicking and `TestRouter` passes.',
    },
  ],
  summary: [
    'When several patterns match, the most specific one wins; registration order is irrelevant.',
    'Literal beats wildcard, single wildcard beats remainder/subtree, method beats no method, and a host pattern beats host-less ones.',
    'Overlapping patterns where neither is more specific conflict, and Handle panics with an explanation.',
    '405 is returned only when no pattern matches but some pattern would with another method; method-less subtrees prevent 405s.',
  ],
  furtherReading: [
    { title: 'net/http: ServeMux (Precedence)', url: 'https://pkg.go.dev/net/http#hdr-Precedence-ServeMux', kind: 'package' },
    { title: 'Go blog: Routing Enhancements for Go 1.22', url: 'https://go.dev/blog/routing-enhancements', kind: 'blog', note: 'Explains why conflicts panic instead of using registration order.' },
    { title: 'Proposal: net/http enhanced ServeMux routing (#61410)', url: 'https://github.com/golang/go/issues/61410', kind: 'repo' },
  ],
  glossary: ['net-http', 'servemux', 'path-value', 'http-handler'],
  thinking: {
    model:
      'Routing is a **specificity contest**, not an ordered list: when patterns overlap, the one that matches a strict subset of the other\'s requests wins, whatever the registration order. If neither is strictly narrower, the mux refuses to guess and panics.',
    questions: [
      'Which patterns could match this request?',
      'Of those, does one match only a subset of what each other one matches?',
      'Do two patterns overlap with neither narrower than the other (a conflict)?',
      'If nothing matches this method, does some pattern match with another method (405) or none at all (404)?',
    ],
    approach: [
      'Write down the request and every pattern that could match it.',
      'Compare patterns in pairs: does every request matching A also match B?',
      'The strict subset wins; if neither is a subset of the other, expect a registration panic.',
      'Fix a conflict by registering a pattern that covers exactly the overlap, or by narrowing one side.',
      'Add tests for the paths that sit on each overlap.',
    ],
    rulesOfThumb: [
      'Registration order never matters for `ServeMux`; reordering routes fixes nothing.',
      'Literal beats wildcard, method beats no method, host beats no host.',
      'A method-less subtree route swallows the 405s you would otherwise get.',
    ],
    misconceptions: [
      {
        myth: 'The first registered route wins, as in many third-party routers.',
        reality: '`ServeMux` picks the most specific pattern regardless of order, and panics at registration on an ambiguous overlap.',
      },
    ],
    models: ['invariants-first', 'run-it-in-your-head'],
  },
}
