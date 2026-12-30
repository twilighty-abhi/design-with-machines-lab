import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-net-http-handlers',
  moduleId: 'l5-m03-net-http',
  title: 'Handlers all the way down',
  minutes: 14,
  glossary: ['http-handler', 'servemux', 'middleware', 'closure', 'method-value'],
  objectives: [
    'Implement http.Handler on your own types and use the http.HandlerFunc adapter',
    'Explain why ServeMux, middleware and the standard helpers are all just Handlers',
    'Give handlers dependencies through struct fields or closures instead of globals',
    'Describe what the server does when a handler panics',
  ],
  skills: ['backend', 'interfaces'],
  intro: md(
    "Everything in `net/http` that answers requests satisfies one interface with one method:",
    fence(`type Handler interface {
	ServeHTTP(ResponseWriter, *Request)
}`),
    "Your endpoint is a Handler. The router (`*http.ServeMux`) is a Handler that picks another Handler. Middleware is a function that takes a Handler and returns a Handler. `http.StripPrefix`, `http.TimeoutHandler`, `http.FileServerFS` and `http.MaxBytesHandler` all take and return Handlers. Once this clicks, the whole package is composition of a single small interface, the same idea as `io.Reader`.",
  ),
  analogy: md(
    "A Handler is like a standard electrical plug. A lamp has one, and so does a power strip, which you can plug into the wall and plug lamps into. A surge protector plugs in and takes plugs. You can chain them because they all share one shape. `ServeMux` is the power strip, middleware is the surge protector, your handler is the lamp.",
  ),
  visual: {
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'http.Handler', methods: [{ sig: 'ServeHTTP(w http.ResponseWriter, r *http.Request)' }] },
        ],
        types: [
          { name: 'http.HandlerFunc', methods: [{ sig: 'ServeHTTP(w http.ResponseWriter, r *http.Request)', receiver: 'value' }] },
          { name: 'http.ServeMux', methods: [{ sig: 'ServeHTTP(w http.ResponseWriter, r *http.Request)', receiver: 'pointer' }] },
          { name: 'Counter', methods: [{ sig: 'ServeHTTP(w http.ResponseWriter, r *http.Request)', receiver: 'pointer' }] },
        ],
      },
    },
    caption: md(
      "Connect each type to `http.Handler`. `HandlerFunc` has a value receiver, so both `HandlerFunc` and `*HandlerFunc` satisfy it. `ServeMux` and the example's `Counter` use pointer receivers, so only `*ServeMux` and `*Counter` do. That's why you always pass `mux` from `http.NewServeMux()` (a pointer) and `&Counter{}`.",
    ),
  },
  internals: md(
    "### HandlerFunc is a function type with a method",
    "The adapter is three lines in the standard library:",
    fence(`type HandlerFunc func(ResponseWriter, *Request)

func (f HandlerFunc) ServeHTTP(w ResponseWriter, r *Request) {
	f(w, r)
}`),
    "`http.HandlerFunc(myFunc)` is a **conversion**, not a call: it gives your ordinary function the `ServeHTTP` method so it satisfies `Handler`. `mux.HandleFunc(pattern, f)` simply does that conversion for you and calls `mux.Handle`.",
    "### ResponseWriter and Request",
    "`http.ResponseWriter` is itself an interface (`Header()`, `Write`, `WriteHeader`), which is what lets `httptest.ResponseRecorder` stand in for a real connection in tests. `*http.Request` is a struct: method, URL, headers, body, context. Per the `Handler` docs, handlers should not modify the request (except reading the body), and must not use either one after `ServeHTTP` returns: returning means the response is finished.",
    "### Panics (documented behavior)",
    "If `ServeHTTP` panics, the server assumes the damage is limited to that request. It recovers, logs a stack trace to `Server.ErrorLog`, and closes the connection (HTTP/1) or resets the stream (HTTP/2). The client sees a dropped connection, not a 500. Panicking with `http.ErrAbortHandler` aborts the response without the log. Recovery only covers the handler's own goroutine: a panic in a goroutine the handler started crashes the whole process. This is why production stacks add a **recover middleware** that turns panics into proper 500 responses (m07).",
    "### Dependencies",
    "Handlers need a database, a logger, config. Two idiomatic ways: methods on a struct that holds the dependencies (`func (a *API) getUser(w, r)`, registered as `a.getUser`, a method value), or a constructor that returns a closure (`func handleGetUser(store Store) http.HandlerFunc`). Both avoid globals and make tests easy.",
  ),
  example: {
    runnable: true,
    code: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
)

// A custom type that implements http.Handler.
type Counter struct {
	mu sync.Mutex
	n  int
}

func (c *Counter) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	c.mu.Lock()
	c.n++
	n := c.n
	c.mu.Unlock()
	fmt.Fprintf(w, "visit %d", n)
}

// A constructor that returns a closure over its dependency.
func hello(greeting string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "%s, %s", greeting, r.URL.Query().Get("name"))
	}
}

func main() {
	mux := http.NewServeMux()
	mux.Handle("GET /count", &Counter{})
	mux.Handle("GET /hello", hello("hi"))
	mux.Handle("GET /old", http.RedirectHandler("/hello", http.StatusMovedPermanently))

	var root http.Handler = mux // the mux is a Handler too
	for _, url := range []string{"/count", "/count", "/hello?name=gopher", "/old", "/missing"} {
		rec := httptest.NewRecorder()
		root.ServeHTTP(rec, httptest.NewRequest("GET", url, nil))
		fmt.Printf("%-18s %d %q %s\n", url, rec.Code, rec.Body.String(), rec.Header().Get("Location"))
	}
}
`,
    expectedOutput: String.raw`/count             200 "visit 1"
/count             200 "visit 2"
/hello?name=gopher 200 "hi, gopher"
/old               301 "<a href=\"/hello\">Moved Permanently</a>.\n\n" /hello
/missing           404 "404 page not found\n" `,
  },
  walkthrough: [
    { lines: [10, 22], text: "`*Counter` has a `ServeHTTP` method, so it **is** a Handler. The state lives in the struct and is guarded by a mutex, because concurrent requests call the same `*Counter`." },
    { lines: [24, 29], text: "`hello` returns a closure. The return type `http.HandlerFunc` converts the function literal so it gets the `ServeHTTP` method. The `greeting` dependency is captured by the closure." },
    { lines: [32, 35], text: "`mux.Handle` takes any Handler: our type, our closure, and a ready-made one from the standard library (`http.RedirectHandler`)." },
    { lines: [37, 37], text: "`*ServeMux` satisfies `Handler`, so it can be stored in a `Handler` variable, wrapped by middleware or passed to `http.Server`." },
    { lines: [38, 42], text: "The same `*Counter` serves both `/count` requests, so its count goes 1, 2. `RedirectHandler` answers 301 with a `Location` header and a tiny HTML body (because the request is a GET); unknown paths get the mux's built-in `404 page not found`." },
  ],
  mistakes: [
    {
      title: 'Value receiver on a stateful handler',
      wrong: go`
type Counter struct{ n int }

func (c Counter) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	c.n++ // increments a copy
	fmt.Fprint(w, c.n)
}`,
      right: go`
type Counter struct {
	mu sync.Mutex
	n  int
}

func (c *Counter) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.n++
	fmt.Fprint(w, c.n)
}`,
      explanation: "With a value receiver every request works on a copy, so the count is always 1. Use a pointer receiver for handlers with state, and remember the state is shared by concurrent requests, so lock it.",
    },
    {
      title: 'Calling the function instead of converting it',
      wrong: go`
mux.Handle("/", http.HandlerFunc(index(w, r)))`,
      right: go`
mux.Handle("/", http.HandlerFunc(index)) // or: mux.HandleFunc("/", index)`,
      explanation: "`http.HandlerFunc(index)` is a type conversion of the function value. Writing `index(w, r)` tries to call it at registration time, which doesn't compile (`w` and `r` don't exist there) and isn't what you mean.",
    },
    {
      title: 'Starting a goroutine that panics or outlives the request',
      wrong: go`
func upload(w http.ResponseWriter, r *http.Request) {
	go process(r.Body) // reads the body after the handler returns
	w.WriteHeader(http.StatusAccepted)
}`,
      right: go`
func upload(w http.ResponseWriter, r *http.Request) {
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 10<<20))
	if err != nil {
		http.Error(w, "bad body", http.StatusBadRequest)
		return
	}
	jobs <- data // hand a copy to a worker you own
	w.WriteHeader(http.StatusAccepted)
}`,
      explanation: "The request body is invalid once `ServeHTTP` returns. And the server's panic recovery only covers the handler goroutine: a panic inside `process` kills the whole server. Copy what you need, and hand work to background workers that have their own `recover` and lifecycle.",
    },
  ],
  bestPractices: [
    "Think of every piece (endpoint, router, middleware) as an `http.Handler`; compose them instead of special-casing.",
    "Use `mux.HandleFunc` for plain functions and `mux.Handle` for types or constructed handlers.",
    "Inject dependencies through struct fields or closure constructors, not package globals.",
    "Use pointer receivers for handler types with state, and protect that state from concurrent requests.",
    "Don't rely on the server's panic recovery for user-facing errors; add recover middleware that returns 500.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What does `http.HandlerFunc(f)` do?',
      options: [
        'Calls f with a fresh ResponseWriter and Request',
        'Converts f to a function type that has a ServeHTTP method, so it satisfies http.Handler',
        'Registers f on http.DefaultServeMux',
        'Starts a goroutine running f',
      ],
      answer: 1,
      explanation: "`HandlerFunc` is a named function type with a `ServeHTTP` method that calls the function. The expression is a conversion; nothing runs until a request arrives.",
    },
    {
      kind: 'mcq',
      prompt: 'A handler panics while serving an HTTP/1.1 request on a default `http.Server`. What happens?',
      options: [
        'The whole process crashes',
        'The client receives a 500 Internal Server Error',
        'The server recovers, logs a stack trace and closes that connection; other requests continue',
        'The panic is silently ignored and the response completes normally',
      ],
      answer: 2,
      explanation: "This is documented on `http.Handler`. The client sees an aborted connection, not a 500; a recover middleware is how you return a proper 500. Panics in other goroutines are not recovered.",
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

type Greeter struct{ Name string }

func (g Greeter) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	g.Name = "changed"
	fmt.Fprint(w, "hello ", g.Name)
}

func main() {
	g := Greeter{Name: "ada"}
	var h http.Handler = g
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	fmt.Println(rec.Body.String())
	fmt.Println(g.Name)
}
`,
      answer: `hello changed
ada`,
      explanation: "The value receiver works on a copy: the response uses the modified copy, but `g` in `main` is untouched. (Assigning `g` to the interface also copied it.)",
    },
    {
      kind: 'findbug',
      prompt: 'This compiles, but `/stats` always reports 0 requests. Click the line responsible.',
      code: go`
type Stats struct {
	mu    sync.Mutex
	count int
}

func (s Stats) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	fmt.Fprintf(w, "%d requests", s.count)
}

func (s *Stats) Inc() { s.mu.Lock(); s.count++; s.mu.Unlock() }

func main() {
	s := &Stats{}
	http.Handle("/stats", *s)
	// ... middleware calls s.Inc() on every request
}`,
      bugLines: [14],
      explanation: "`*s` copies the struct (and its mutex) into the handler at registration, so the handler forever reads the copy's count of 0. Register the pointer `s` with a pointer-receiver `ServeHTTP`. `go vet` also flags this: passing `*s` copies a `sync.Mutex`.",
    },
  ],
  exercises: [
    {
      id: 'l5-net-http-handlers-ex1',
      title: 'A map that serves itself',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Make `Pages` (a `map[string]string` from path to body) implement `http.Handler`:",
        "- If `r.URL.Path` is a key, respond 200 with `Content-Type: text/plain; charset=utf-8` and the body exactly as stored.\n- Otherwise respond with `http.NotFound(w, r)`.",
        "Then `Pages` can be passed anywhere a Handler goes: to a mux, to `http.StripPrefix`, to a server.",
      ),
      starter: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

type Pages map[string]string

// TODO: add the ServeHTTP method so Pages implements http.Handler.

func main() {
	var h http.Handler // = Pages{"/": "home"} once ServeHTTP exists
	_ = h
	rec := httptest.NewRecorder()
	fmt.Println(rec.Code)
}
`,
      solution: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

type Pages map[string]string

func (p Pages) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	body, ok := p[r.URL.Path]
	if !ok {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	fmt.Fprint(w, body)
}

func main() {
	var h http.Handler = Pages{"/": "home"}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	fmt.Println(rec.Code, rec.Body.String())
}
`,
      hints: [
        "The method signature is `func (p Pages) ServeHTTP(w http.ResponseWriter, r *http.Request)`. A value receiver is fine: a map value already refers to shared data.",
        "Look up `p[r.URL.Path]` with the comma-ok form.",
        "Set the header before writing the body; `fmt.Fprint(w, body)` writes it.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPages(t *testing.T) {
	var h http.Handler = Pages{"/": "home", "/about": "about us"}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/about", nil))
	if rec.Code != 200 || rec.Body.String() != "about us" {
		t.Fatalf("/about: got %d %q, want 200 %q", rec.Code, rec.Body.String(), "about us")
	}
	if ct := rec.Header().Get("Content-Type"); ct != "text/plain; charset=utf-8" {
		t.Fatalf("Content-Type = %q", ct)
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/nope", nil))
	if rec.Code != 404 {
		t.Fatalf("/nope: status %d, want 404", rec.Code)
	}
}

func TestPagesUnderStripPrefix(t *testing.T) {
	mux := http.NewServeMux()
	mux.Handle("/docs/", http.StripPrefix("/docs", Pages{"/intro": "welcome"}))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("GET", "/docs/intro", nil))
	if rec.Code != 200 || rec.Body.String() != "welcome" {
		t.Fatalf("/docs/intro: got %d %q, want 200 welcome", rec.Code, rec.Body.String())
	}
}
`,
      },
      expectedOutputDescription: '`Pages` serves known paths with 200 and text/plain, unknown ones with 404, and composes with StripPrefix.',
    },
  ],
  summary: [
    'http.Handler has one method, ServeHTTP; everything that answers requests implements it.',
    'http.HandlerFunc converts an ordinary function into a Handler.',
    'ServeMux, middleware and helpers like StripPrefix and TimeoutHandler are Handlers that wrap or choose Handlers.',
    'Inject dependencies through struct fields or closures; use pointer receivers for stateful handlers.',
    'The server recovers handler panics per request by closing the connection; add recover middleware for proper 500s.',
  ],
  furtherReading: [
    { title: 'net/http: Handler', url: 'https://pkg.go.dev/net/http#Handler', kind: 'package' },
    { title: 'net/http: HandlerFunc', url: 'https://pkg.go.dev/net/http#HandlerFunc', kind: 'package' },
    { title: 'Effective Go: Interfaces and methods', url: 'https://go.dev/doc/effective_go#interface_methods', kind: 'official' },
  ],
  thinking: {
    model:
      'net/http has one shape: something that takes a request and writes a response. Muxes, middleware and helpers are Handlers that hold other Handlers, so a whole server is one tree of nested Handlers and you can reason about any part of it with the same single method.',
    questions: [
      'What does this Handler wrap, and what wraps it?',
      'Where do its dependencies come from: struct fields, a closure, or a global?',
      'Does it hold mutable state, and is that state safe across concurrent requests?',
      'What happens to the client if this code panics or starts a goroutine that outlives the request?',
    ],
    approach: [
      'Draw the Handler tree from the server down to the leaf for one route.',
      'For each node, name its dependencies and check they arrive through fields or closures, not package variables.',
      'Check receivers: stateful handlers need pointer receivers, and the state needs a lock or must be immutable.',
      'Trace a panic through the tree: who recovers it, what status the client sees, and what gets logged.',
      'Write the handler test with httptest.NewRecorder, which works because every node is just a Handler.',
    ],
    rulesOfThumb: [
      'Prefer a struct with dependencies and methods for groups of related routes; prefer a closure for one small handler.',
      'If you need a new kind of cross-cutting behaviour, write a function from Handler to Handler.',
      'Any goroutine a handler starts must either finish before the handler returns or get its own context and lifetime.',
    ],
    misconceptions: [
      {
        myth: 'The server crashes when a handler panics.',
        reality: 'The server recovers the panic for that connection and closes it; the client sees a dropped connection, not a 500, unless you add recover middleware.',
      },
      {
        myth: 'ServeMux is a special router, separate from handlers.',
        reality: 'It is just another Handler whose ServeHTTP picks a child Handler.',
      },
    ],
    models: ['small-interfaces', 'one-owner-per-resource', 'run-it-in-your-head'],
  },
}
