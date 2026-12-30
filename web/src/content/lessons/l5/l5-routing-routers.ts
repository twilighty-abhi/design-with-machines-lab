import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-routing-routers',
  moduleId: 'l5-m04-routing',
  title: 'Third-party routers and sub-routing',
  minutes: 12,
  glossary: ['servemux', 'middleware', 'http-handler'],
  objectives: [
    'Split routes into groups by mounting sub-muxes, with or without http.StripPrefix',
    'Apply middleware to one group of routes only',
    'Describe what a router such as chi adds over the standard ServeMux',
    'Decide when the standard library is enough',
  ],
  skills: ['backend'],
  intro: md(
    "Real services have route groups: public endpoints, an authenticated API, an admin area, maybe `/api/v1` and `/api/v2` side by side. Each group wants its own middleware (auth for the API, an admin role check for admin) and you want to define each group in its own file.",
    "The standard library handles this with plain composition: a `ServeMux` is a Handler, so you can register one mux inside another, wrap it in middleware first, and optionally strip a prefix with `http.StripPrefix`. Third-party routers like **chi** wrap the same idea in a friendlier API (`Route`, `Group`, `Mount`, `Use`). This lesson shows both so you can choose.",
  ),
  analogy: md(
    "A building directory. The lobby directory says \"Floors 3–5: Acme Corp\" and sends you to Acme's reception (a sub-mux), which has its own directory and its own badge check (middleware). The lobby doesn't need to know Acme's room numbers. `StripPrefix` is Acme's reception numbering rooms from its own front door (\"room 12\") instead of the building's (\"floor 4, room 12\").",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /health', 'GET /api/v1/users/{id}', 'POST /api/v1/users', 'GET /admin/stats'],
        middleware: ['logging', 'auth'],
        withDB: true,
      },
    },
    caption: md(
      "In this visual the `auth` middleware wraps the entire mux, so even `/health` requires a token. Step through `GET /health` with the Authorization box unticked and watch it get a 401. The example below fixes exactly that: middleware is applied per group, so the public route stays public.",
    ),
  },
  internals: md(
    "### Mounting a sub-mux",
    "Two ways to group with the standard library:",
    "1. **Full paths in the sub-mux.** `admin` registers `GET /admin/stats`; the root registers `root.Handle(\"/admin/\", requireAdmin(admin))`. The trailing slash sends the whole `/admin/` subtree to the wrapped sub-mux. Simple, and the paths in the sub-mux match the URLs you see in logs.\n2. **Relative paths with `http.StripPrefix`.** `v1` registers `GET /users/{id}`; the root registers `root.Handle(\"/api/v1/\", http.StripPrefix(\"/api/v1\", v1))`. `StripPrefix` removes the prefix from `r.URL.Path` (and `RawPath`) on a **copy** of the request before calling the inner handler, so the same `v1` mux could be mounted anywhere. If the path doesn't start with the prefix, it replies 404.",
    "The inner mux runs its own matching, so method patterns, wildcards, `PathValue`, 404 and 405 all work inside the group.",
    "### Per-group middleware",
    "Middleware is `func(http.Handler) http.Handler`. Wrapping a sub-mux applies it to that group only. The order of wrapping is the order of execution: `logging(root)` sees everything; `requireAdmin(admin)` sees only `/admin/` requests.",
    "### What chi adds",
    "[chi](https://github.com/go-chi/chi) (`github.com/go-chi/chi/v5`) is a small router built on `net/http` types: handlers are still `http.Handler`, middleware is still `func(http.Handler) http.Handler`. On top it gives you `r.Use(mw)` to stack middleware, `r.Route(\"/admin\", fn)` and `r.Group(fn)` for nested groups, `r.Mount` for sub-routers, regexp-constrained params like `{id:[0-9]+}`, and a library of ready middleware (request IDs, real IP, timeouts, compression). Since Go 1.22, the big reason to adopt a router, method and wildcard matching, is gone; the remaining reason is ergonomics for large route trees.",
  ),
  deepDive: md(
    "### The same API with chi (not runnable here: third-party module)",
    fence(`import (
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

r := chi.NewRouter()
r.Use(middleware.RequestID, middleware.Logger, middleware.Recoverer)

r.Get("/health", health)

r.Route("/api/v1", func(r chi.Router) {
	r.Use(requireToken)
	r.Get("/users/{id}", getUser) // chi.URLParam(r, "id")
	r.Post("/users", createUser)
})

r.Route("/admin", func(r chi.Router) {
	r.Use(requireAdmin)
	r.Get("/stats", stats)
})

srv := &http.Server{Addr: ":8080", Handler: r /* plus timeouts */}`),
    "### Other routers",
    "`gorilla/mux` is a long-standing router (the project was archived in 2022 and later revived under new maintainers). Frameworks such as Gin and Echo use their own handler signatures (`func(*gin.Context)`), which means standard `net/http` middleware doesn't plug in directly. Prefer routers that keep `http.Handler` as the unit of composition.",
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

func requireToken(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer good" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func text(s string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, s, r.PathValue("id"))
	}
}

func routes() http.Handler {
	// Group 1: API v1, defined with paths relative to its mount point.
	v1 := http.NewServeMux()
	v1.HandleFunc("GET /users/{id}", text("user "))
	v1.HandleFunc("POST /users", text("created"))

	// Group 2: admin, defined with full paths.
	admin := http.NewServeMux()
	admin.HandleFunc("GET /admin/stats", text("stats"))

	root := http.NewServeMux()
	root.HandleFunc("GET /health", text("ok")) // public
	root.Handle("/api/v1/", http.StripPrefix("/api/v1", requireToken(v1)))
	root.Handle("/admin/", requireToken(admin))
	return root
}

func main() {
	h := routes()
	for _, c := range []struct{ method, path, auth string }{
		{"GET", "/health", ""},
		{"GET", "/api/v1/users/7", ""},
		{"GET", "/api/v1/users/7", "Bearer good"},
		{"DELETE", "/api/v1/users/7", "Bearer good"},
		{"GET", "/admin/stats", "Bearer good"},
		{"GET", "/admin/nope", "Bearer good"},
	} {
		req := httptest.NewRequest(c.method, c.path, nil)
		if c.auth != "" {
			req.Header.Set("Authorization", c.auth)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		fmt.Printf("%-6s %-16s %d %q\n", c.method, c.path, rec.Code, rec.Body.String())
	}
}
`,
    expectedOutput: String.raw`GET    /health          200 "ok"
GET    /api/v1/users/7  401 "unauthorized\n"
GET    /api/v1/users/7  200 "user 7"
DELETE /api/v1/users/7  405 "Method Not Allowed\n"
GET    /admin/stats     200 "stats"
GET    /admin/nope      404 "404 page not found\n"`,
  },
  walkthrough: [
    { lines: [9, 17], text: "A group-level middleware: reject without the right bearer token, otherwise call `next`. (Real token checks come in m09–m10.)" },
    { lines: [26, 29], text: "The v1 group knows nothing about `/api/v1`; its patterns are relative. It could be mounted at `/api/v2` unchanged." },
    { lines: [31, 33], text: "The admin group uses full paths, so no prefix stripping is needed." },
    { lines: [35, 39], text: "The root mux: `/health` is public. `/api/v1/` sends the subtree through `StripPrefix` (outermost, runs first), then `requireToken`, then `v1`. `/admin/` gets only the token check. Each wrapper is just another Handler." },
    { lines: [42, 59], text: "Without a token the API returns 401 before routing inside the group. With it, `/users/7` matches inside `v1` after stripping. `DELETE` reaches `v1`, which answers 405 for its own patterns. Unknown admin paths are a 404 from the admin mux." },
  ],
  mistakes: [
    {
      title: 'Mounting without the trailing slash',
      wrong: go`
root.Handle("/api/v1", http.StripPrefix("/api/v1", v1))`,
      right: go`
root.Handle("/api/v1/", http.StripPrefix("/api/v1", v1))`,
      explanation: "Without the trailing slash the pattern matches only the exact path `/api/v1`, so `/api/v1/users/7` is a 404 at the root. A pattern ending in `/` matches the whole subtree.",
    },
    {
      title: 'Stripping the slash too',
      wrong: go`
root.Handle("/api/v1/", http.StripPrefix("/api/v1/", v1))
// inner mux sees "users/7" (no leading slash): no pattern matches`,
      right: go`
root.Handle("/api/v1/", http.StripPrefix("/api/v1", v1))
// inner mux sees "/users/7"`,
      explanation: "Patterns in the inner mux start with `/`. Strip the prefix **without** its trailing slash so the remaining path keeps its leading slash.",
    },
    {
      title: 'Wrapping the whole mux when only one group needs the middleware',
      wrong: go`
srv.Handler = requireToken(root) // /health now needs a token too`,
      right: go`
root.Handle("/api/", requireToken(api)) // only the API group`,
      explanation: "Load balancers and uptime checks call `/health` without credentials. Middleware wrapped around the root runs for every route; scope auth to the groups that need it, and keep truly global middleware (logging, recovery) at the root.",
    },
  ],
  bestPractices: [
    "Start with the standard `ServeMux`; reach for chi when the route tree and middleware stacks become hard to read.",
    "Group routes in sub-muxes and wrap each group with the middleware it needs.",
    "Mount relative sub-muxes with `root.Handle(\"/prefix/\", http.StripPrefix(\"/prefix\", sub))`.",
    "Pick routers whose handlers and middleware are plain `http.Handler`s, so they interoperate with the ecosystem.",
    "Keep global middleware (logging, recovery, request IDs) at the root and access-control middleware on groups.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What does `http.StripPrefix("/api", h)` do to a request for `/api/users`?',
      options: [
        'Redirects the client to /users',
        'Calls h with a copy of the request whose URL.Path is /users',
        'Modifies the original request in place and calls h',
        'Returns 404 because h has no /api routes',
      ],
      answer: 1,
      explanation: "StripPrefix clones the request (and its URL), removes the prefix from Path and RawPath and calls h. Requests that don't have the prefix get a 404.",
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
	inner := http.NewServeMux()
	inner.HandleFunc("GET /items/{id}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, r.URL.Path, " ", r.PathValue("id"))
	})
	root := http.NewServeMux()
	root.Handle("/shop/", http.StripPrefix("/shop", inner))
	for _, p := range []string{"/shop/items/3", "/items/3"} {
		rec := httptest.NewRecorder()
		root.ServeHTTP(rec, httptest.NewRequest("GET", p, nil))
		fmt.Println(rec.Code, rec.Body.String())
	}
}
`,
      answer: `200 /items/3 3
404 404 page not found`,
      explanation: "Inside the group the handler sees the stripped path `/items/3`, and the inner mux fills in the `id` wildcard. `/items/3` at the root matches nothing, so the root mux answers 404.",
    },
    {
      kind: 'mcq',
      prompt: 'Since Go 1.22, which is the strongest remaining reason to adopt a router like chi?',
      options: [
        'Method-based routing (GET vs POST)',
        'Path wildcards like {id}',
        'Ergonomic nested route groups with their own middleware stacks, plus its middleware library',
        'Only chi supports http.Handler',
      ],
      answer: 2,
      explanation: "Methods and wildcards are built into ServeMux now. chi's value is its API for large trees (`Route`, `Group`, `Use`, `Mount`), regexp params and bundled middleware.",
    },
  ],
  exercises: [
    {
      id: 'l5-routing-routers-ex1',
      title: 'Public, API and admin groups',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Complete `routes()`:",
        "- `GET /health` → `ok`, public.\n- An API group mounted at `/api/v1/` with **relative** patterns: `GET /ping` → `pong`. It requires the header `Authorization: Bearer good`, otherwise 401. Use `http.StripPrefix`.\n- An admin group under `/admin/`: `GET /admin/stats` → `stats`. It requires `requireRole(\"admin\")`, which checks the header `X-Role` and answers 403 if it isn't `admin`.",
        "`requireToken` is given. Write `requireRole` and wire the groups.",
        "The `X-Role` header keeps the exercise small; it is **not** a real authorization scheme. Any client can send `X-Role: admin`. In a real service the role comes from the authenticated identity that the auth middleware resolved ([Authentication middleware](/lesson/l5-authn-middleware), [Roles, permissions and ownership](/lesson/l5-authz)).",
      ),
      starter: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func requireToken(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer good" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// requireRole returns middleware that answers 403 unless X-Role equals role.
func requireRole(role string) func(http.Handler) http.Handler {
	// TODO
	return func(next http.Handler) http.Handler { return next }
}

func routes() http.Handler {
	root := http.NewServeMux()
	root.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "ok")
	})
	// TODO: the API group (StripPrefix + requireToken) and the admin group (requireRole)
	return root
}

func main() {
	rec := httptest.NewRecorder()
	routes().ServeHTTP(rec, httptest.NewRequest("GET", "/health", nil))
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

func requireToken(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer good" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// requireRole returns middleware that answers 403 unless X-Role equals role.
func requireRole(role string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("X-Role") != role {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func routes() http.Handler {
	root := http.NewServeMux()
	root.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "ok")
	})

	api := http.NewServeMux()
	api.HandleFunc("GET /ping", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "pong")
	})
	root.Handle("/api/v1/", http.StripPrefix("/api/v1", requireToken(api)))

	admin := http.NewServeMux()
	admin.HandleFunc("GET /admin/stats", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "stats")
	})
	root.Handle("/admin/", requireRole("admin")(admin))
	return root
}

func main() {
	rec := httptest.NewRecorder()
	routes().ServeHTTP(rec, httptest.NewRequest("GET", "/health", nil))
	fmt.Println(rec.Code, rec.Body.String())
}
`,
      hints: [
        "`requireRole` is a function that returns middleware: `return func(next http.Handler) http.Handler { return http.HandlerFunc(...) }`.",
        "For the API: `api := http.NewServeMux()`, register `GET /ping`, then `root.Handle(\"/api/v1/\", http.StripPrefix(\"/api/v1\", requireToken(api)))`.",
        "For admin: register `GET /admin/stats` on its own mux and mount it with `root.Handle(\"/admin/\", requireRole(\"admin\")(admin))`.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"net/http/httptest"
	"testing"
)

func call(method, path string, hdr map[string]string) (int, string) {
	req := httptest.NewRequest(method, path, nil)
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	routes().ServeHTTP(rec, req)
	return rec.Code, rec.Body.String()
}

func TestGroups(t *testing.T) {
	tok := map[string]string{"Authorization": "Bearer good"}
	admin := map[string]string{"X-Role": "admin"}
	cases := []struct {
		method, path string
		hdr          map[string]string
		code         int
		body         string
	}{
		{"GET", "/health", nil, 200, "ok"},
		{"GET", "/api/v1/ping", tok, 200, "pong"},
		{"GET", "/admin/stats", admin, 200, "stats"},
	}
	for _, c := range cases {
		code, body := call(c.method, c.path, c.hdr)
		if code != c.code || body != c.body {
			t.Errorf("%s %s = %d %q, want %d %q", c.method, c.path, code, body, c.code, c.body)
		}
	}
}

func TestProtection(t *testing.T) {
	if code, _ := call("GET", "/api/v1/ping", nil); code != 401 {
		t.Errorf("API without token = %d, want 401", code)
	}
	if code, _ := call("GET", "/admin/stats", map[string]string{"X-Role": "user"}); code != 403 {
		t.Errorf("admin as user = %d, want 403", code)
	}
	if code, _ := call("GET", "/admin/stats", nil); code != 403 {
		t.Errorf("admin without role = %d, want 403", code)
	}
	if code, _ := call("GET", "/ping", map[string]string{"Authorization": "Bearer good"}); code != 404 {
		t.Errorf("/ping at the root = %d, want 404 (the API must be mounted under /api/v1/)", code)
	}
}
`,
      },
      expectedOutputDescription: 'Public, API and admin routes work; the API requires a token (401) and admin requires the role (403).',
    },
  ],
  summary: [
    'A ServeMux is a Handler, so sub-muxes can be mounted inside a root mux.',
    'Mount a subtree with a trailing-slash pattern; use http.StripPrefix (prefix without the trailing slash) for relative sub-muxes.',
    'Wrap a sub-mux with middleware to scope it to that group; keep global middleware at the root.',
    'chi adds Route/Group/Mount/Use ergonomics and a middleware library while staying on http.Handler.',
    'Since Go 1.22, the standard library covers method and wildcard routing for most services.',
  ],
  furtherReading: [
    { title: 'net/http: StripPrefix', url: 'https://pkg.go.dev/net/http#StripPrefix', kind: 'package' },
    { title: 'chi router (github.com/go-chi/chi)', url: 'https://github.com/go-chi/chi', kind: 'repo' },
    { title: 'chi v5 package documentation', url: 'https://pkg.go.dev/github.com/go-chi/chi/v5', kind: 'package' },
    { title: 'Routing Enhancements for Go 1.22', url: 'https://go.dev/blog/routing-enhancements', kind: 'blog' },
  ],
  thinking: {
    model:
      'Because a mux is a Handler, a route table is a tree: a root mux can mount smaller muxes, and wrapping a branch with middleware applies it to that branch only. Structure the tree around who needs which middleware.',
    questions: [
      'Which groups of routes share middleware (auth, admin checks, rate limits)?',
      'Should the sub-tree see full paths or paths relative to its mount point?',
      'What does a third-party router give me that the standard mux now does not?',
      'Who will maintain this dependency, and what happens if it stops being maintained?',
    ],
    approach: [
      'Group routes by the middleware they need, not by URL prefix alone.',
      'Mount each group on the root with a trailing-slash pattern, and decide whether to strip the prefix.',
      'Wrap each group with its own middleware; keep only truly global middleware at the root.',
      'Write a test that hits one route from each group and checks the expected middleware ran.',
      'Reach for chi or another router only when you need something concrete it offers, such as route groups with less boilerplate or a ready middleware set.',
    ],
    rulesOfThumb: [
      'Default to the standard library since Go 1.22; add a router for ergonomics, not for basic matching.',
      'Middleware on the whole mux runs for 404s and health checks too; scope expensive or strict middleware to the routes that need it.',
      'Pick one routing style per service; two routers in one codebase confuse every new reader.',
    ],
    misconceptions: [
      {
        myth: 'Routers like chi are faster, so they are needed for production.',
        reality: 'Routing is rarely the bottleneck; the reason to adopt one is structure and ergonomics.',
      },
    ],
    models: ['simplest-thing-then-evolve', 'blast-radius', 'name-the-tradeoff'],
  },
}
