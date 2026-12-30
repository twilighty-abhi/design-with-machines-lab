import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-http-architecture',
  moduleId: 'l5-m01-http-architecture',
  title: 'Anatomy of a Go backend',
  minutes: 14,
  glossary: ['net-http', 'http-handler', 'middleware', 'servemux', 'sd-reverse-proxy', 'dependency-injection'],
  objectives: [
    'Trace a request from TCP accept through middleware, router and handler to storage and back',
    'Separate a backend into transport (HTTP), service (business rules) and storage layers',
    'Explain why net/http runs each connection in its own goroutine and what that means for shared state',
    'Keep services stateless so they can run behind a load balancer as several replicas',
  ],
  skills: ['backend', 'networking'],
  intro: md(
    "A Go backend is usually one binary that owns a listening socket and turns HTTP requests into calls on your code. The standard library does most of the plumbing: `net/http` accepts connections, parses requests, picks a handler and writes the response. Your job is to decide **where each concern lives**, so that HTTP details, business rules and database access don't tangle into one 300-line handler.",
    "The common layout has three layers. The **transport layer** (handlers and middleware) knows about HTTP: paths, headers, status codes, JSON. The **service layer** knows the business rules and nothing about HTTP. The **storage layer** talks to the database. Each layer depends only on the one below it, through small interfaces, which is what makes every layer testable on its own.",
    "This lesson is the map for the rest of Level 5. Later modules zoom into each box: routing (m04), requests (m05), responses (m06), middleware (m07), validation (m08) and authentication (m09–m10).",
  ),
  analogy: md(
    "Think of a restaurant. The **host** at the door (the listener) seats each party at its own table (a goroutine per connection). A **waiter** (the handler) takes the order in the customer's language (HTTP) and translates it into a ticket. The **kitchen** (the service) cooks by the recipe and does not care whether the order came from a table or a phone. The **pantry** (storage) holds the ingredients. Security at the door and the coat check (middleware) see every guest before the waiter does.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /users/{id}', 'POST /users', 'DELETE /users/{id}'],
        middleware: ['logging', 'recover', 'auth'],
        withDB: true,
      },
    },
    caption: md(
      "Send a request and step through it. The connection gets its own goroutine; the request then passes through each middleware (outermost first), the ServeMux picks the handler by method and path, the handler queries the (simulated) database, and the response travels back out through the same middleware in reverse. Untick the Authorization header to watch `auth` short-circuit with 401 before the router ever runs.",
    ),
  },
  internals: md(
    "### What net/http does for you",
    "`http.Server.Serve` loops on `Listener.Accept`. For every accepted connection it starts a **new goroutine** that reads requests from that connection and calls your top-level `Handler`'s `ServeHTTP` for each one. On HTTP/1.1 a keep-alive connection serves its requests one after another on that goroutine; on HTTP/2 each stream (request) gets its own goroutine. Either way, **many handler calls run concurrently**, so any state shared between requests needs a mutex, a channel, or a database that does the locking for you.",
    "### Spec guarantees vs implementation details",
    "- **Documented** (`net/http` package docs): `Serve` creates a new service goroutine for each incoming connection; handlers should read the body before writing the response; if a handler panics, the server recovers the panic, logs it and closes the connection (or resets the HTTP/2 stream), so one bad request does not crash the process.\n- **Implementation detail**: the exact goroutine layout for HTTP/2, buffer sizes and the order of internal checks. Don't depend on them.",
    "### The request lifecycle",
    "1. Accept the TCP (and TLS) connection; one goroutine per connection.\n2. Parse the request line and headers (bounded by `MaxHeaderBytes` and the server's read timeouts).\n3. Call the root handler: usually middleware wrapping a `ServeMux`.\n4. Middleware runs cross-cutting code (logging, recovery, auth) and calls `next.ServeHTTP`.\n5. The mux matches method + path and calls your handler.\n6. The handler decodes input, calls the service, encodes output.\n7. The response is flushed; the connection is kept alive for the next request or closed.",
    "### Stateless services",
    "In production you run several copies of the binary behind a **load balancer** or **reverse proxy** (nginx, Envoy, a cloud load balancer). Any replica may get any request, so a replica must not keep per-user state in memory that the next request depends on. Sessions, carts and rate-limit counters go to a shared store (database, Redis). In-memory caches are fine as long as losing them only costs speed.",
  ),
  deepDive: md(
    "### Where to put things",
    fence(`myapp/
  cmd/api/main.go        // wiring: config, DB pool, server, shutdown
  internal/httpapi/      // handlers, middleware, routes(), JSON helpers
  internal/user/         // service: User type, rules, Store interface
  internal/postgres/     // storage: implements user.Store with SQL`, 'text'),
    "`main` is the only place that knows every concrete type. It builds the store, passes it to the service, passes the service to the handlers, and hands the root handler to `http.Server`. This is plain constructor injection; Go needs no DI framework for it.",
    "### Behind a proxy",
    "A reverse proxy usually terminates TLS and forwards plain HTTP. Your server then sees the proxy's address in `r.RemoteAddr`, and the client address arrives in a header such as `X-Forwarded-For`. Only trust that header when you know a proxy you control set it; anyone can send it directly.",
  ),
  example: {
    runnable: true,
    code: go`
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
)

// ---- storage layer ----
type User struct {
	ID   int    ´json:"id"´
	Name string ´json:"name"´
}

var ErrNotFound = errors.New("not found")

type MemStore struct {
	mu    sync.Mutex
	users map[int]User
}

func (s *MemStore) Get(id int) (User, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	u, ok := s.users[id]
	if !ok {
		return User{}, ErrNotFound
	}
	return u, nil
}

// ---- service layer: no HTTP here ----
type UserStore interface {
	Get(id int) (User, error)
}

type UserService struct{ store UserStore }

func (s *UserService) Profile(id int) (User, error) {
	return s.store.Get(id)
}

// ---- transport layer: HTTP only ----
type API struct{ users *UserService }

func (a *API) getUser(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil {
		http.Error(w, "bad id", http.StatusBadRequest)
		return
	}
	u, err := a.users.Profile(id)
	if errors.Is(err, ErrNotFound) {
		http.Error(w, "no such user", http.StatusNotFound)
		return
	}
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(u)
}

func logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Println("->", r.Method, r.URL.Path)
		next.ServeHTTP(w, r)
	})
}

func (a *API) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /users/{id}", a.getUser)
	return logRequests(mux)
}

func main() {
	store := &MemStore{users: map[int]User{1: {ID: 1, Name: "Ada"}}}
	api := &API{users: &UserService{store: store}}
	h := api.routes()

	for _, path := range []string{"/users/1", "/users/7", "/users/x"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("GET", path, nil))
		fmt.Print(rec.Code, " ", rec.Body.String())
	}
}
`,
    expectedOutput: `-> GET /users/1
200 {"id":1,"name":"Ada"}
-> GET /users/7
404 no such user
-> GET /users/x
400 bad id`,
  },
  walkthrough: [
    { lines: [13, 34], text: "The **storage layer**: a map guarded by a mutex. Handlers run on many goroutines at once, so the lock is required even though this demo is sequential. A real version would run SQL instead." },
    { lines: [36, 45], text: "The **service layer** depends on the `UserStore` interface, not on `MemStore`. It has no `http` import: the same `Profile` method could serve a CLI or a gRPC API." },
    { lines: [47, 67], text: "The **transport layer** translates HTTP into a service call and back: parse the path value, map `ErrNotFound` to 404 and any other service error to 500, encode success as JSON. Each error branch `return`s right after writing." },
    { lines: [69, 80], text: "`logRequests` is middleware: it wraps the whole mux, so it sees every request, even ones that end up as 404 or 405. `routes()` returns the root handler." },
    { lines: [82, 85], text: "`main` wires concrete types together: store → service → API. This is the only function that knows them all." },
    { lines: [87, 91], text: "Instead of opening a port, the demo calls the root handler directly with `httptest.NewRecorder` and `httptest.NewRequest`. A real server would pass `h` to `http.Server` and the flow through middleware, mux and handler would be identical." },
  ],
  mistakes: [
    {
      title: 'Mutating shared state from handlers without synchronization',
      wrong: go`
var hits = map[string]int{}

func count(w http.ResponseWriter, r *http.Request) {
	hits[r.URL.Path]++ // runs on many goroutines at once
}`,
      right: go`
var (
	mu   sync.Mutex
	hits = map[string]int{}
)

func count(w http.ResponseWriter, r *http.Request) {
	mu.Lock()
	hits[r.URL.Path]++
	mu.Unlock()
}`,
      explanation: "Every connection has its own goroutine, so two requests can run the handler at the same moment. Unsynchronized map writes are a data race, and the runtime may abort the process with `fatal error: concurrent map writes`. That fatal error is not a panic, so the server's per-request recovery cannot catch it.",
    },
    {
      title: 'Putting business rules and SQL in the handler',
      wrong: go`
func createOrder(w http.ResponseWriter, r *http.Request) {
	// decode JSON, check stock with SQL, apply discount rules,
	// insert rows, send email... 200 lines, all here
}`,
      right: go`
func (a *API) createOrder(w http.ResponseWriter, r *http.Request) {
	var in CreateOrderInput
	// decode + validate input (HTTP concern)
	order, err := a.orders.Create(r.Context(), in) // business rules live in the service
	// map err to a status code, encode order as JSON
}`,
      explanation: "A fat handler can only be tested through HTTP, can't be reused from a worker or CLI, and mixes status-code decisions with business rules. Keep handlers thin: decode, call the service, encode.",
    },
    {
      title: 'Keeping per-user state in process memory',
      explanation: "A login session stored in a package-level map works on your laptop and breaks the moment you run two replicas: the load balancer sends the next request to the other replica, which has never seen the session. It also disappears on every deploy. Store sessions in a shared database or cache, or make the client carry signed state (m10).",
    },
  ],
  bestPractices: [
    "Keep handlers thin: parse and validate input, call a service method, translate the result and errors into HTTP.",
    "Make the service layer HTTP-free and have it depend on small interfaces for storage, so tests can pass fakes.",
    "Wire everything in `main` (or a `run` function it calls); avoid package-level globals for dependencies.",
    "Assume every handler runs concurrently with itself; guard shared memory or push state into the database.",
    "Design replicas to be stateless so you can scale horizontally and restart any instance at any time.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'How does a `net/http` server handle many simultaneous HTTP/1.1 clients?',
      options: [
        'A single goroutine processes requests from a queue, one at a time',
        'It starts a goroutine per accepted connection, so handlers run concurrently',
        'It forks a new OS process per request',
        'It uses a fixed pool of GOMAXPROCS worker goroutines',
      ],
      answer: 1,
      explanation: "`Serve` creates a new service goroutine for each incoming connection, which reads requests and calls your handler. Handlers therefore run concurrently and must protect shared state.",
    },
    {
      kind: 'mcq',
      prompt: 'A rule says "orders over $10,000 need manager approval". Which layer should enforce it?',
      options: [
        'The handler, because it has the request',
        'A middleware, so it runs for every route',
        'The service layer, so every entry point (HTTP, jobs, CLI) applies it',
        'The database driver',
      ],
      answer: 2,
      explanation: "Business rules belong in the service layer. The handler should only translate HTTP to and from service calls; the rule would otherwise be skipped by any non-HTTP caller.",
    },
    {
      kind: 'findbug',
      prompt: 'This service runs three replicas behind a load balancer. Users report being "logged out" at random. Click the line that causes it.',
      code: go`
var sessions = map[string]string{} // token -> user (guarded by mu)

func login(w http.ResponseWriter, r *http.Request) {
	user := r.FormValue("user")
	token := newToken()
	mu.Lock()
	sessions[token] = user
	mu.Unlock()
	http.SetCookie(w, &http.Cookie{Name: "sid", Value: token})
}`,
      bugLines: [1],
      explanation: "Sessions live in one replica's memory. The next request may hit another replica, which doesn't know the token. Store sessions in a shared store, or use signed tokens (m10).",
    },
    {
      kind: 'predict',
      prompt: 'Middleware wraps the mux. What does this print?',
      code: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func mw(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Println("before")
		next.ServeHTTP(w, r)
		fmt.Println("after")
	})
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /ping", func(w http.ResponseWriter, r *http.Request) {
		fmt.Println("handler")
	})
	h := mw(mux)
	for _, p := range []string{"/ping", "/nope"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("GET", p, nil))
		fmt.Println(rec.Code)
	}
}
`,
      answer: `before
handler
after
200
before
after
404`,
      explanation: "Middleware around the mux runs for every request, including unmatched ones: for `/nope` the mux itself writes 404, so `handler` never prints but `before` and `after` still do.",
    },
  ],
  exercises: [
    {
      id: 'l5-http-architecture-ex1',
      title: 'A thin handler over a service interface',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "The service layer is described by the interface `Greeter`. Write `greetHandler(g Greeter) http.HandlerFunc` for the route `GET /greet/{name}`:",
        "- call `g.Greet(name)` with the `{name}` path value;\n- if it returns `ErrBlocked`, respond **403** using `http.Error(w, \"blocked\", http.StatusForbidden)`;\n- otherwise respond **200** with the greeting as the plain-text body (no trailing newline).",
        "The tests use a fake `Greeter`; no real service is needed. That is the point of the layering.",
      ),
      starter: go`
package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
)

var ErrBlocked = errors.New("blocked")

type Greeter interface {
	Greet(name string) (string, error)
}

func greetHandler(g Greeter) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// TODO: read the {name} path value, call g.Greet,
		// map ErrBlocked to 403, otherwise write the greeting.
	}
}

type politeGreeter struct{}

func (politeGreeter) Greet(name string) (string, error) {
	if name == "mallory" {
		return "", ErrBlocked
	}
	return "hello, " + name, nil
}

func main() {
	mux := http.NewServeMux()
	mux.Handle("GET /greet/{name}", greetHandler(politeGreeter{}))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("GET", "/greet/ada", nil))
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
)

var ErrBlocked = errors.New("blocked")

type Greeter interface {
	Greet(name string) (string, error)
}

func greetHandler(g Greeter) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		msg, err := g.Greet(r.PathValue("name"))
		if errors.Is(err, ErrBlocked) {
			http.Error(w, "blocked", http.StatusForbidden)
			return
		}
		if err != nil {
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
		fmt.Fprint(w, msg)
	}
}

type politeGreeter struct{}

func (politeGreeter) Greet(name string) (string, error) {
	if name == "mallory" {
		return "", ErrBlocked
	}
	return "hello, " + name, nil
}

func main() {
	mux := http.NewServeMux()
	mux.Handle("GET /greet/{name}", greetHandler(politeGreeter{}))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("GET", "/greet/ada", nil))
	fmt.Println(rec.Code, rec.Body.String())
}
`,
      hints: [
        "`r.PathValue(\"name\")` returns the wildcard value, because the handler is registered with `GET /greet/{name}`.",
        "Check the error with `errors.Is(err, ErrBlocked)` and `return` right after `http.Error`.",
        "For success, `fmt.Fprint(w, msg)` writes the body; the status defaults to 200.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakeGreeter struct {
	got string
	msg string
	err error
}

func (f *fakeGreeter) Greet(name string) (string, error) {
	f.got = name
	return f.msg, f.err
}

func serve(g Greeter, path string) *httptest.ResponseRecorder {
	mux := http.NewServeMux()
	mux.Handle("GET /greet/{name}", greetHandler(g))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("GET", path, nil))
	return rec
}

func TestGreetOK(t *testing.T) {
	f := &fakeGreeter{msg: "hi there"}
	rec := serve(f, "/greet/gopher")
	if f.got != "gopher" {
		t.Fatalf("service got name %q, want %q", f.got, "gopher")
	}
	if rec.Code != 200 || rec.Body.String() != "hi there" {
		t.Fatalf("got %d %q, want 200 %q", rec.Code, rec.Body.String(), "hi there")
	}
}

func TestGreetBlocked(t *testing.T) {
	rec := serve(&fakeGreeter{err: ErrBlocked}, "/greet/mallory")
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "blocked") {
		t.Fatalf("body = %q, want it to mention blocked", rec.Body.String())
	}
}

func TestGreetOtherError(t *testing.T) {
	rec := serve(&fakeGreeter{err: errors.New("db down")}, "/greet/x")
	if rec.Code == 200 {
		t.Fatalf("an unexpected service error must not return 200")
	}
}
`,
      },
      expectedOutputDescription: 'All three tests pass: success, blocked (403) and an unexpected error (not 200).',
    },
  ],
  summary: [
    'net/http accepts connections and runs a goroutine per connection, so handlers run concurrently.',
    'Requests flow: listener → middleware → ServeMux → handler → service → storage, and back out.',
    'Handlers translate HTTP; services hold business rules; storage talks to the database.',
    'Layers depend on small interfaces, which makes each one testable with fakes and httptest.',
    'Replicas behind a load balancer must be stateless: shared state goes to a shared store.',
  ],
  furtherReading: [
    { title: 'net/http package documentation', url: 'https://pkg.go.dev/net/http', kind: 'package' },
    { title: 'net/http/httptest package documentation', url: 'https://pkg.go.dev/net/http/httptest', kind: 'package' },
    { title: 'Organizing a Go module', url: 'https://go.dev/doc/modules/layout', kind: 'official' },
    { title: 'Writing Web Applications (Go tutorial)', url: 'https://go.dev/doc/articles/wiki/', kind: 'tutorial' },
  ],
  thinking: {
    model:
      'A Go backend is a pipeline that many goroutines walk at once: listener, middleware, router, handler, service, store. Each layer translates one language into the next (bytes to HTTP, HTTP to domain calls, domain calls to SQL), and anything shared between the goroutines walking it must be safe or live outside the process.',
    questions: [
      'Where does this request enter, and which layers does it cross before it touches data?',
      'Which layer owns this decision: protocol (status codes), business rule, or storage detail?',
      'What state is shared between concurrent requests, and who protects it?',
      'If I run three replicas, does anything break because a request lands on a different one?',
      'Can I test the business rule without starting an HTTP server or a database?',
    ],
    approach: [
      'Follow one request end to end and write down each hop and what it translates.',
      'For each piece of logic, ask which layer would have to change if the transport or the database changed, and put it in the other one.',
      'Mark every variable reachable from more than one handler and decide: immutable, guarded by a mutex, or moved to a shared store.',
      'Imagine a load balancer sending the next request from the same user to a different replica, and find what would be missing.',
      'Define the small interfaces between layers from the caller\'s side, then write one fake for each in tests.',
    ],
    rulesOfThumb: [
      'Handlers should read like translation: parse, call one service method, map the result to a response.',
      'If a service imports net/http, a layer boundary has leaked.',
      'In-process state is a cache at best; anything that must survive a restart or be seen by another replica belongs in a shared store.',
      'Three layers is a default, not a law: a tiny internal tool can live in one package until the rules grow.',
    ],
    misconceptions: [
      {
        myth: 'My handler runs once at a time, like a script.',
        reality: 'net/http serves each connection in its own goroutine, so the same handler runs concurrently for many requests.',
      },
      {
        myth: 'Layering is ceremony that only big teams need.',
        reality: 'Its main payoff is testability and safe change at any size; the cost is a few small interfaces.',
      },
    ],
    models: ['follow-one-request', 'where-is-the-state', 'boundaries-and-contracts'],
  },
}
