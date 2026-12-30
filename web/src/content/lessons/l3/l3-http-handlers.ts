import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3b.ts'

export const lesson: Lesson = {
  id: 'l3-http-handlers',
  moduleId: 'l3-m11-http-servers',
  title: 'Handlers and ResponseWriter',
  minutes: 16,
  objectives: [
    'Implement http.Handler with a struct, and use http.HandlerFunc to adapt plain functions',
    'Write a response in the only order that works: headers, then status, then body',
    'Use http.Error and a writeJSON helper for consistent responses',
    'Explain why every request runs on its own goroutine and what that means for shared state',
  ],
  skills: ['backend', 'networking', 'interfaces'],
  intro: md(
    "The whole Go server model rests on one single-method interface:",
    fence(`type Handler interface {
	ServeHTTP(ResponseWriter, *Request)
}`),
    "Anything with that method can answer HTTP requests: a struct holding a database handle, a router, a middleware wrapper, a file server. The server's job is just to parse each request and call `ServeHTTP`; your job is to write the response through the `http.ResponseWriter`.",
    "Most handlers are plain functions, so `net/http` provides the adapter `http.HandlerFunc`, a **function type** with a `ServeHTTP` method that calls itself. `http.HandlerFunc(hello)` turns a function into a `Handler` with no wrapper struct.",
  ),
  analogy: md(
    "A `ResponseWriter` is a letter you're writing in pen. First you fill in the envelope (headers), then you stamp it with the delivery class (status code), then you write the letter (body). Once you start writing the letter, the envelope is sealed and posted: anything you add to it later is ignored.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: { routes: ['GET /notes', 'POST /notes', 'GET /hello'] },
    },
    caption: md(
      "Send `POST /notes` with a JSON body, then an invalid body, then `GET /notes`. Watch the handler code highlight the order of operations: read the request, then set headers, call `WriteHeader`, and write the body. Each request is served on a per-connection goroutine. The flow is a conceptual model; status codes and routing match real `net/http`.",
    ),
  },
  internals: md(
    "### HandlerFunc: a function type with a method",
    fence(`type HandlerFunc func(ResponseWriter, *Request)

func (f HandlerFunc) ServeHTTP(w ResponseWriter, r *Request) {
	f(w, r)
}`),
    "This is the real definition. Methods can be declared on any named type, including function types, so a conversion is all it takes. `mux.HandleFunc(pattern, fn)` does the conversion for you.",
    "### The ResponseWriter contract (documented on pkg.go.dev)",
    "- `Header()` returns the header map to be sent. Changing it **after** `WriteHeader` or `Write` has no effect (except trailers).\n- `WriteHeader(code)` sends the status line and headers. It can be called **once**; later calls are ignored and the server logs `http: superfluous response.WriteHeader call`.\n- `Write(b)` sends body bytes. If `WriteHeader` hasn't been called, `Write` calls `WriteHeader(http.StatusOK)` first. If no `Content-Type` was set, it sniffs the first 512 bytes with `http.DetectContentType`.\n- If the handler returns without writing anything, the client gets `200 OK` with an empty body.",
    "### Each request on its own goroutine",
    "`http.Server` accepts connections in a loop and starts one goroutine per connection. That goroutine reads requests and calls your handler for each. HTTP/2 goes further and runs each stream's handler on its own goroutine. Either way, **handlers run concurrently**: any state shared between requests (a map, a counter, a slice of notes) needs a mutex, an atomic or a channel. `go test -race` flags an unsynchronized map in a handler; the [race detector lesson](/lesson/l4-race-detector) shows how.",
    "### After the handler returns",
    "The server flushes buffered output, finishes the response and closes `r.Body`. The `ResponseWriter` must not be used once `ServeHTTP` returns, including from goroutines you started.",
  ),
  deepDive: md(
    "### http.Error",
    "`http.Error(w, msg, code)` deletes `Content-Length`, sets `Content-Type: text/plain; charset=utf-8` and `X-Content-Type-Options: nosniff`, writes the status and then `msg` plus a newline. The handler should `return` right after it; the function doesn't stop your handler.",
    "### Struct handlers vs closures",
    "Two idioms carry dependencies into handlers. A struct with methods: `func (s *Server) handleGet(w, r)`, registered as `mux.HandleFunc(\"GET /x\", s.handleGet)` (a method value). Or a constructor returning a closure: `func handleGet(db *DB) http.HandlerFunc { return func(w, r) {...} }`. Both avoid globals and make handlers testable with fakes.",
    "### Streaming",
    "A `ResponseWriter` buffers a few KB. To push partial output (server-sent events, progress), call `http.NewResponseController(w).Flush()` (Go 1.20) or assert `w.(http.Flusher)`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
)

// writeJSON sets headers, then the status, then the body, in that order.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

// NoteStore is a Handler: a struct with dependencies and a ServeHTTP method.
type NoteStore struct {
	mu    sync.Mutex
	notes []string
}

func (s *NoteStore) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		s.mu.Lock()
		defer s.mu.Unlock()
		writeJSON(w, http.StatusOK, s.notes)
	case http.MethodPost:
		var in struct{ Text string }
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Text == "" {
			http.Error(w, "need {\\"text\\": ...}", http.StatusBadRequest)
			return
		}
		s.mu.Lock()
		s.notes = append(s.notes, in.Text)
		s.mu.Unlock()
		writeJSON(w, http.StatusCreated, map[string]string{"added": in.Text})
	default:
		w.Header().Set("Allow", "GET, POST")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

func hello(w http.ResponseWriter, r *http.Request) {
	fmt.Fprintln(w, "hello")
}

func do(h http.Handler, method, body string) {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(method, "/", strings.NewReader(body))
	h.ServeHTTP(rec, req)
	fmt.Printf("%s -> %d %s | %s", method, rec.Code, rec.Header().Get("Content-Type"), rec.Body.String())
}

func main() {
	var h http.Handler = http.HandlerFunc(hello)
	do(h, "GET", "")

	store := &NoteStore{}
	do(store, "POST", \`{"text":"buy milk"}\`)
	do(store, "POST", \`not json\`)
	do(store, "GET", "")
	do(store, "PUT", "")
}`,
    expectedOutput: `GET -> 200 text/plain; charset=utf-8 | hello
POST -> 201 application/json | {"added":"buy milk"}
POST -> 400 text/plain; charset=utf-8 | need {"text": ...}
GET -> 200 application/json | ["buy milk"]
PUT -> 405 text/plain; charset=utf-8 | method not allowed`,
  },
  walkthrough: [
    { lines: [12, 17], text: "`writeJSON` encodes the response contract in one place: set `Content-Type` while headers are still mutable, send the status, then stream the body." },
    { lines: [19, 23], text: "`NoteStore` carries its own state. Because the server calls `ServeHTTP` from many goroutines at once, the slice is guarded by a mutex." },
    { lines: [25, 30], text: "One handler can branch on `r.Method`. (The routing module replaces this switch with `GET /notes` and `POST /notes` patterns.) The lock is held while encoding so a concurrent POST can't change the slice mid-write." },
    { lines: [31, 40], text: "Decode the JSON body; on failure respond 400 with `http.Error` and **return**. On success, append under the lock and reply `201 Created`." },
    { lines: [41, 44], text: "For other methods, set the `Allow` header before `http.Error` writes the 405. Setting it afterwards would be too late." },
    { lines: [47, 49], text: "`hello` is a plain function. It never sets `Content-Type` or a status, so `Write` (via `Fprintln`) sends 200 and sniffs `text/plain; charset=utf-8`." },
    { lines: [51, 56], text: "`httptest.NewRecorder` and `NewRequest` call the handler directly, with no network. This is how handlers are unit-tested (covered in two lessons' time)." },
    { lines: [58, 67], text: "`http.HandlerFunc(hello)` converts the function into a `Handler`. The store sees POST (201), a bad POST (400), GET (the list) and PUT (405)." },
  ],
  mistakes: [
    {
      title: 'Setting headers after writing',
      wrong: `w.WriteHeader(http.StatusCreated)
w.Header().Set("Content-Type", "application/json") // ignored
json.NewEncoder(w).Encode(v)`,
      right: `w.Header().Set("Content-Type", "application/json")
w.WriteHeader(http.StatusCreated)
json.NewEncoder(w).Encode(v)`,
      explanation: "Headers are sent with the status line. Once `WriteHeader` (or the first `Write`) has run, the header map is no longer consulted, so the client sees a sniffed `text/plain` type instead of JSON. Nothing errors; it's silently wrong.",
    },
    {
      title: 'Calling WriteHeader after Write',
      wrong: `fmt.Fprint(w, "created")
w.WriteHeader(http.StatusCreated)`,
      right: `w.WriteHeader(http.StatusCreated)
fmt.Fprint(w, "created")`,
      explanation: md(
        "The first `Write` already sent `200 OK`. The later call is ignored and the server logs:",
        fence(`http: superfluous response.WriteHeader call from main.main.func1 (main.go:18)`, 'text'),
      ),
    },
    {
      title: 'Forgetting to return after http.Error',
      wrong: `if err != nil {
	http.Error(w, "bad input", http.StatusBadRequest)
}
writeJSON(w, http.StatusOK, result)`,
      right: `if err != nil {
	http.Error(w, "bad input", http.StatusBadRequest)
	return
}
writeJSON(w, http.StatusOK, result)`,
      explanation: "`http.Error` only writes; it doesn't stop the handler. Execution falls through, the second `WriteHeader` is superfluous and the client receives the error text followed by JSON in one body.",
    },
    {
      title: 'Unsynchronized shared state in a handler',
      wrong: `var hits = map[string]int{}

func count(w http.ResponseWriter, r *http.Request) {
	hits[r.URL.Path]++
}`,
      right: `var (
	mu   sync.Mutex
	hits = map[string]int{}
)

func count(w http.ResponseWriter, r *http.Request) {
	mu.Lock()
	hits[r.URL.Path]++
	mu.Unlock()
}`,
      explanation: "Requests are served concurrently. Concurrent map writes crash the whole process with `fatal error: concurrent map writes`, which `recover` cannot catch.",
    },
  ],
  bestPractices: [
    "Always follow headers → `WriteHeader` → body; wrap it in a `writeJSON`/`writeError` helper so it's right everywhere.",
    "`return` immediately after writing an error response.",
    "Give handlers their dependencies through a struct or a closure, not package-level globals.",
    "Guard any state shared across requests; assume every handler runs concurrently with itself.",
    "Use the `http.Status*` constants and `http.Error` for plain-text errors.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'The handler writes before setting a header and a status. What does the recorder see? (`rec.Result()` returns a snapshot of what was actually sent.)',
      code: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func main() {
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "hi")
		w.Header().Set("X-Late", "1")
		w.WriteHeader(http.StatusTeapot)
	})
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	res := rec.Result()
	fmt.Println(res.StatusCode, res.Header.Get("X-Late") == "", rec.Body.String())
}`,
      answer: `200 true hi`,
      explanation: "`Fprint` triggered an implicit `WriteHeader(200)` and froze the headers. The late header isn't in the sent response, and the late `WriteHeader(418)` is ignored.",
    },
    {
      kind: 'mcq',
      prompt: 'Why can you pass the plain function `hello` to `http.Handle` as `http.HandlerFunc(hello)`?',
      options: [
        'Functions automatically implement every single-method interface',
        'HandlerFunc is a function type with a ServeHTTP method that calls the function itself',
        'http.Handle uses reflection to find a function',
        'The compiler generates a struct wrapper for every func value',
      ],
      answer: 1,
      explanation: "`type HandlerFunc func(ResponseWriter, *Request)` has `func (f HandlerFunc) ServeHTTP(w, r) { f(w, r) }`. Converting gives the function a method set containing `ServeHTTP`.",
    },
    {
      kind: 'findbug',
      prompt: 'Clients receive the right status but `Content-Type: text/plain` instead of JSON. Click the line to move.',
      code: `func getUser(w http.ResponseWriter, r *http.Request) {
	u, err := lookup(r.PathValue("id"))
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	w.WriteHeader(http.StatusOK)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(u)
}`,
      bugLines: [8],
      explanation: "The header is set after `WriteHeader` has already sent the headers. Move line 8 above line 7 (or drop the explicit `WriteHeader(200)`, since `Write` implies it).",
    },
    {
      kind: 'mcq',
      prompt: 'A handler returns without calling Write or WriteHeader. What does the client get?',
      options: ['No response; the connection hangs', '500 Internal Server Error', '200 OK with an empty body', '204 No Content'],
      answer: 2,
      explanation: "When the handler returns, the server finishes the response; with nothing written, that's an implicit `200 OK` and an empty body. Use `w.WriteHeader(http.StatusNoContent)` if you mean 204.",
    },
  ],
  exercises: [
    {
      id: 'l3-http-handlers-ex1',
      title: 'A greeting handler',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Greeter.ServeHTTP` so that:",
        "- `GET /?name=Ada` responds `200` with `Content-Type: application/json` and the body `{\"greeting\":\"Hello, Ada\"}` (using `g.Prefix`, which is `\"Hello\"` in the tests).\n- A GET without a `name` query parameter responds `400` (use `http.Error`).\n- Any other method responds `405` with header `Allow: GET`.",
        "Remember the order: headers, status, body. The tests read headers from `rec.Result()`, which shows only what was really sent.",
      ),
      starter: `package main

import (
	"encoding/json"
	"fmt"
	"net/http"
)

type Greeter struct {
	Prefix string
}

func (g Greeter) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	name := r.URL.Query().Get("name")
	// TODO: method check (405 + Allow), missing name (400), JSON reply
	w.WriteHeader(http.StatusOK)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"greeting": g.Prefix + ", " + name})
}

func main() {
	fmt.Println("see the tests")
}`,
      solution: `package main

import (
	"encoding/json"
	"fmt"
	"net/http"
)

type Greeter struct {
	Prefix string
}

func (g Greeter) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", http.MethodGet)
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	name := r.URL.Query().Get("name")
	if name == "" {
		http.Error(w, "missing name", http.StatusBadRequest)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]string{"greeting": g.Prefix + ", " + name})
}

func main() {
	fmt.Println("see the tests")
}`,
      hints: [
        "Handle the method first: set the `Allow` header, then `http.Error(w, ..., http.StatusMethodNotAllowed)`, then `return`.",
        "`r.URL.Query().Get(\"name\")` returns `\"\"` when the parameter is missing.",
        "In the success path, swap the starter's two lines so `Content-Type` is set before `WriteHeader`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func serve(method, target string) *http.Response {
	rec := httptest.NewRecorder()
	Greeter{Prefix: "Hello"}.ServeHTTP(rec, httptest.NewRequest(method, target, nil))
	return rec.Result()
}

func body(t *testing.T, r *http.Response) string {
	t.Helper()
	var sb strings.Builder
	buf := make([]byte, 512)
	for {
		n, err := r.Body.Read(buf)
		sb.Write(buf[:n])
		if err != nil {
			break
		}
	}
	return strings.TrimSpace(sb.String())
}

func TestGreet(t *testing.T) {
	res := serve("GET", "/?name=Ada")
	if res.StatusCode != 200 {
		t.Fatalf("status = %d, want 200", res.StatusCode)
	}
	if ct := res.Header.Get("Content-Type"); ct != "application/json" {
		t.Errorf("Content-Type = %q, want application/json (set it before WriteHeader)", ct)
	}
	if got := body(t, res); got != \`{"greeting":"Hello, Ada"}\` {
		t.Errorf("body = %s", got)
	}
}

func TestMissingName(t *testing.T) {
	if res := serve("GET", "/"); res.StatusCode != 400 {
		t.Fatalf("status = %d, want 400", res.StatusCode)
	}
}

func TestMethod(t *testing.T) {
	res := serve("POST", "/?name=Ada")
	if res.StatusCode != 405 {
		t.Fatalf("status = %d, want 405", res.StatusCode)
	}
	if a := res.Header.Get("Allow"); a != "GET" {
		t.Errorf("Allow = %q, want GET", a)
	}
}`,
      },
      expectedOutputDescription: '`TestGreet`, `TestMissingName` and `TestMethod` pass.',
    },
  ],
  summary: [
    'http.Handler is one method, ServeHTTP(ResponseWriter, *Request); HandlerFunc adapts plain functions.',
    'Write responses as headers → WriteHeader(status) → body; later header changes and extra WriteHeader calls are ignored.',
    'The first Write implies 200 and may sniff Content-Type; a handler that writes nothing sends 200 with an empty body.',
    'http.Error writes a plain-text error but does not return for you.',
    'Handlers run concurrently, one goroutine per connection (per stream in HTTP/2): protect shared state.',
  ],
  furtherReading: [
    { title: 'net/http: Handler', url: 'https://pkg.go.dev/net/http#Handler', kind: 'package' },
    { title: 'net/http: ResponseWriter', url: 'https://pkg.go.dev/net/http#ResponseWriter', kind: 'package', note: 'The contract for Header, WriteHeader and Write.' },
    { title: 'Go by Example: HTTP Server', url: 'https://gobyexample.com/http-server', kind: 'tutorial' },
    { title: 'Writing Web Applications (official tutorial)', url: 'https://go.dev/doc/articles/wiki/', kind: 'tutorial' },
  ],
  glossary: ['http-handler', 'net-http', 'httptest', 'request-context', 'closure'],
  thinking: {
    model:
      'A handler writes a letter in one pass: the envelope (headers), the stamp (status), then the contents (body). Once the first body byte leaves, the envelope is sealed. And many copies of the same function run **at the same time**, one per request.',
    questions: [
      'What state does this handler touch that another request could touch concurrently?',
      'Is every header set before the first `WriteHeader` or `Write`?',
      'On each error path, did I write a response and then return?',
      'What does the client receive if the handler writes nothing at all?',
      'Where do the dependencies come from: a struct field, or a package-level global?',
    ],
    approach: [
      'Make the handler a method on a struct that holds its dependencies, or a closure that returns `http.HandlerFunc`.',
      'Parse and validate input first; on failure, write the error and return.',
      'Do the work, then set headers, call `WriteHeader`, and write the body, in that order.',
      'Route every response through small helpers (`writeJSON`, `writeError`) so all paths look the same.',
      'Run the tests with `-race` to catch shared-state bugs early.',
    ],
    rulesOfThumb: [
      'Every `http.Error` or `writeError` is followed by `return`.',
      'Treat any package-level variable a handler writes as a data race until proven otherwise.',
      'Set `Content-Type` explicitly rather than relying on content sniffing.',
    ],
    misconceptions: [
      {
        myth: 'Requests are handled one at a time, so a plain map field is fine.',
        reality: 'The server runs handlers concurrently; any shared map or counter needs a mutex, an atomic or a single owning goroutine.',
      },
      {
        myth: 'A later `WriteHeader` call can correct the status.',
        reality: 'Only the first status counts. Later calls are ignored and logged as superfluous.',
      },
    ],
    models: ['run-it-in-your-head', 'one-owner-per-resource', 'small-interfaces'],
  },
}
