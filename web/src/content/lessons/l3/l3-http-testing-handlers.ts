import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3b.ts'

export const lesson: Lesson = {
  id: 'l3-http-testing-handlers',
  moduleId: 'l3-m11-http-servers',
  title: 'Testing handlers with httptest',
  minutes: 12,
  objectives: [
    'Unit-test handlers with httptest.NewRequest and httptest.NewRecorder, no network needed',
    'Read results through rec.Result() and test through the router so PathValue is populated',
    'Run end-to-end client tests against httptest.NewServer and its Client()',
    'Swap real dependencies for fakes behind small interfaces',
  ],
  skills: ['testing', 'backend'],
  intro: md(
    "Because a handler is just `ServeHTTP(w, r)`, you can test it by calling it. `net/http/httptest` supplies the two halves: `httptest.NewRequest` builds an incoming server-side `*http.Request`, and `httptest.NewRecorder` is an in-memory `ResponseWriter` that records the status, headers and body. No port, no goroutines, and each test case takes microseconds.",
    "For code that speaks HTTP **as a client** (an API wrapper, a webhook sender) you need a real server to talk to. `httptest.NewServer` starts one on a loopback port inside the test process and gives you its `URL` and a matching `Client()`. Together the two cover nearly all HTTP testing without touching the outside world.",
  ),
  analogy: md(
    "`NewRecorder` is testing a singer with a microphone plugged straight into a recorder: you hear exactly what they produced, with no venue. `NewServer` books a small rehearsal room with real speakers in your own building: the full path (client, network stack, server) runs, but nobody outside can hear it and it disappears when you close it.",
  ),
  internals: md(
    "### The recorder",
    "`ResponseRecorder` has `Code` (status), `Body` (`*bytes.Buffer`) and `HeaderMap`. Prefer `rec.Result()`: it returns an `*http.Response` as a client would see it, with headers **snapshotted at the moment the header was written**. `rec.Header()` is the live, mutable map, so a header set too late still shows up there even though a real client would never get it. Like a real server, the recorder defaults to 200 and sniffs `Content-Type` on the first write.",
    "### Requests for tests",
    "`httptest.NewRequest(method, target, body)` panics instead of returning an error (fine in tests), and fills in server-side fields: `RemoteAddr` is `192.0.2.1:1234`, `RequestURI` is set, and if the target has no host, `Host` is **`example.com`**. Since Go 1.23, `httptest.NewRequestWithContext` lets you attach a context.",
    "### Test through the router",
    "`r.PathValue(\"id\")` is filled in by `ServeMux` when it matches a pattern. Calling a handler function directly with `NewRequest(\"GET\", \"/items/7\", nil)` leaves path values empty. Either test via `mux.ServeHTTP` (recommended: it also tests your routes) or set them by hand with `req.SetPathValue(\"id\", \"7\")`.",
    "### The test server",
    "`httptest.NewServer(h)` listens on `127.0.0.1:0` (or `[::1]:0`), serves `h` with a real `http.Server`, and returns immediately. `srv.URL` is the base URL; `srv.Client()` is preconfigured for it (and trusts the certificate when using `NewTLSServer`). Always `defer srv.Close()`, which blocks until outstanding requests finish. `NewUnstartedServer` lets you tweak `srv.Config` before `Start()`.",
    "In this course's sandbox, network namespaces are isolated but the loopback interface is up, so `NewServer` works inside tests and examples. Still, prefer the recorder for handler logic: it's faster and has no moving parts. Go 1.27 adds `httptest.NewTestServer(t, h)`, a server on an in-memory fake network meant for use with `testing/synctest`.",
  ),
  deepDive: md(
    "### A table-driven handler test",
    fence(`func TestGetItem(t *testing.T) {
	app := routes(fakeStore{"1": "lamp"})
	tests := []struct {
		name, target string
		wantCode     int
		wantBody     string
	}{
		{"found", "/items/1", http.StatusOK, "lamp"},
		{"missing", "/items/2", http.StatusNotFound, "not found"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			app.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, tc.target, nil))
			res := rec.Result()
			body, _ := io.ReadAll(res.Body)
			if res.StatusCode != tc.wantCode {
				t.Errorf("status = %d, want %d", res.StatusCode, tc.wantCode)
			}
			if got := strings.TrimSpace(string(body)); got != tc.wantBody {
				t.Errorf("body = %q, want %q", got, tc.wantBody)
			}
		})
	}
}`),
    "### Faking upstreams for client code",
    "To test a client of a third-party API, stand up `httptest.NewServer` with a handler that returns canned responses (including 500s, slow responses and malformed JSON) and point the client's base URL at `srv.URL`. Making the base URL configurable is the design change that makes clients testable. The alternative is a fake `http.RoundTripper` in `Client.Transport`, which avoids even loopback.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
)

type Store interface {
	Get(id string) (string, bool)
}

type mapStore map[string]string

func (m mapStore) Get(id string) (string, bool) { v, ok := m[id]; return v, ok }

func routes(s Store) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /items/{id}", func(w http.ResponseWriter, r *http.Request) {
		name, ok := s.Get(r.PathValue("id"))
		if !ok {
			http.Error(w, "not found", http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "text/plain")
		fmt.Fprintln(w, name)
	})
	return mux
}

func main() {
	app := routes(mapStore{"1": "lamp"}) // a fake store, no database

	// Unit style: call the handler directly with a recorder.
	cases := []struct {
		target   string
		wantCode int
		wantBody string
	}{
		{"/items/1", 200, "lamp"},
		{"/items/2", 404, "not found"},
	}
	for _, tc := range cases {
		rec := httptest.NewRecorder()
		app.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, tc.target, nil))
		res := rec.Result()
		body := strings.TrimSpace(rec.Body.String())
		ok := res.StatusCode == tc.wantCode && body == tc.wantBody
		fmt.Printf("%-10s %d %-9q pass=%v\\n", tc.target, res.StatusCode, body, ok)
	}

	// End-to-end style: a real server on loopback and a real client.
	srv := httptest.NewServer(app)
	defer srv.Close()
	resp, err := srv.Client().Post(srv.URL+"/items/1", "text/plain", nil)
	if err != nil {
		fmt.Println(err)
		return
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	fmt.Println(resp.Status, resp.Header.Get("Allow"), strings.TrimSpace(string(b)))
}`,
    expectedOutput: `/items/1   200 "lamp"    pass=true
/items/2   404 "not found" pass=true
405 Method Not Allowed GET, HEAD Method Not Allowed`,
  },
  walkthrough: [
    { lines: [11, 17], text: "The handler depends on a one-method `Store` interface, not on a database. A `map` type satisfies it, which makes the fake one line long." },
    { lines: [19, 31], text: "`routes` returns the whole router as an `http.Handler`. Tests exercise this, so routing and `PathValue` are covered too." },
    { lines: [36, 51], text: "A table of cases, each served through `app.ServeHTTP` with a fresh recorder. In a `_test.go` file this loop body would be a `t.Run` subtest calling `t.Errorf` instead of printing." },
    { lines: [54, 64], text: "`httptest.NewServer` runs the same handler behind a real listener on loopback. A `POST` to a GET-only route exercises the real stack and gets the mux's automatic 405 with an `Allow: GET, HEAD` header." },
  ],
  mistakes: [
    {
      title: 'Calling the handler directly and expecting PathValue to work',
      wrong: `rec := httptest.NewRecorder()
getItem(rec, httptest.NewRequest("GET", "/items/1", nil))
// r.PathValue("id") == "" inside getItem → 404`,
      right: `app.ServeHTTP(rec, httptest.NewRequest("GET", "/items/1", nil)) // through the mux
// or: req.SetPathValue("id", "1")`,
      explanation: "Path values are set by `ServeMux` during matching. Without the mux, nothing parses `{id}` out of the URL.",
    },
    {
      title: 'Asserting headers on rec.Header()',
      wrong: `if rec.Header().Get("Content-Type") != "application/json" { ... }`,
      right: `res := rec.Result()
if res.Header.Get("Content-Type") != "application/json" { ... }`,
      explanation: "`rec.Header()` is the handler's live map and includes headers set **after** `WriteHeader`, which a real client never receives. `Result()` snapshots what was actually sent, so the \"header set too late\" bug shows up in the test.",
    },
    {
      title: 'Forgetting to close the test server',
      wrong: `srv := httptest.NewServer(app)
resp, _ := http.Get(srv.URL)`,
      right: `srv := httptest.NewServer(app)
defer srv.Close()
resp, err := srv.Client().Get(srv.URL)`,
      explanation: "Each unclosed server keeps a listener and goroutines alive for the rest of the test binary. Use `defer srv.Close()` (or `t.Cleanup(srv.Close)`) and `srv.Client()`, which is also required for `NewTLSServer`'s self-signed certificate.",
    },
    {
      title: 'Using example.com in a Host pattern',
      wrong: `mux.Handle("example.com/", adminSite)
// every httptest.NewRequest("GET", "/x", nil) now hits adminSite`,
      right: `req := httptest.NewRequest("GET", "/x", nil)
req.Host = "api.local"`,
      explanation: "`NewRequest` defaults `Host` to `example.com`, so a host-specific pattern for that name matches every test request. Set `req.Host` explicitly when testing host routing.",
    },
  ],
  bestPractices: [
    "Test handlers through the router you ship (`routes(deps).ServeHTTP`), using `NewRecorder` and table-driven subtests.",
    "Assert on `rec.Result()`: status code, headers and decoded body.",
    "Put dependencies behind small interfaces and pass fakes; no database or network in handler unit tests.",
    "Use `httptest.NewServer` (with `defer srv.Close()` and `srv.Client()`) for testing HTTP **client** code and full-stack behavior.",
    "Cover error paths: missing resources, bad JSON, wrong methods, and upstream 500s.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Calling a handler without the mux. What is printed?',
      code: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func main() {
	h := func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "id=%q", r.PathValue("id"))
	}
	r := httptest.NewRequest("GET", "/items/7", nil)
	fmt.Println(r.Host, r.RemoteAddr)

	rec := httptest.NewRecorder()
	h(rec, r)
	fmt.Println(rec.Body.String())

	r.SetPathValue("id", "7")
	rec = httptest.NewRecorder()
	h(rec, r)
	fmt.Println(rec.Body.String())
}`,
      answer: `example.com 192.0.2.1:1234
id=""
id="7"`,
      explanation: "`NewRequest` fills in `Host` and `RemoteAddr` with documented defaults. With no mux involved, `PathValue` returns an empty string until you call `SetPathValue`.",
    },
    {
      kind: 'mcq',
      prompt: 'You are testing a Go wrapper for a payment provider’s REST API. Which tool fits best?',
      options: [
        'httptest.NewRecorder',
        'httptest.NewServer with a handler returning canned provider responses, and the wrapper pointed at srv.URL',
        'The real provider sandbox from unit tests',
        'Mocking net.Conn',
      ],
      answer: 1,
      explanation: "Client code needs a server to talk to. A local `httptest.Server` returns whatever you script, including errors and malformed responses, deterministically and offline. The recorder is for testing handlers.",
    },
    {
      kind: 'findbug',
      prompt: 'This test passes, yet production clients never receive the `ETag` header. Click the line that makes the test blind to the bug.',
      code: `func TestETag(t *testing.T) {
	rec := httptest.NewRecorder()
	app.ServeHTTP(rec, httptest.NewRequest("GET", "/doc", nil))
	if rec.Code != 200 {
		t.Fatalf("status %d", rec.Code)
	}
	if rec.Header().Get("ETag") == "" {
		t.Error("missing ETag")
	}
}`,
      bugLines: [7],
      explanation: "`rec.Header()` is the live map, which includes headers the handler set after `WriteHeader`. Assert on `rec.Result().Header` instead, which only contains what was sent.",
    },
  ],
  exercises: [
    {
      id: 'l3-http-testing-handlers-ex1',
      title: 'A testable items API',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Routes(s Store) http.Handler` so the hidden tests pass. The tests use a fake `Store`, call your router through `httptest.NewRecorder`, and also run it behind `httptest.NewServer`.",
        "- `GET /items/{id}`: `200` with `Content-Type: application/json` and the item as JSON, or `404` if `s.Get` reports it missing.\n- `POST /items` with body `{\"name\":\"...\"}`: call `s.Add(name)` and reply `201` with `Location: /items/<id>` and the new item as JSON. A body that doesn't decode or has an empty name gets `400`.\n- Use method patterns so other methods get the mux's automatic `405`.",
      ),
      starter: `package main

import (
	"encoding/json"
	"fmt"
	"net/http"
)

type Item struct {
	ID   string \`json:"id"\`
	Name string \`json:"name"\`
}

type Store interface {
	Get(id string) (Item, bool)
	Add(name string) Item
}

func Routes(s Store) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /items/{id}", func(w http.ResponseWriter, r *http.Request) {
		// TODO: look up r.PathValue("id"); 404 or JSON
		_ = json.NewEncoder(w)
	})
	// TODO: POST /items
	return mux
}

func main() { fmt.Println("see the tests") }`,
      solution: `package main

import (
	"encoding/json"
	"fmt"
	"net/http"
)

type Item struct {
	ID   string \`json:"id"\`
	Name string \`json:"name"\`
}

type Store interface {
	Get(id string) (Item, bool)
	Add(name string) Item
}

func Routes(s Store) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /items/{id}", func(w http.ResponseWriter, r *http.Request) {
		it, ok := s.Get(r.PathValue("id"))
		if !ok {
			http.Error(w, "not found", http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(it)
	})
	mux.HandleFunc("POST /items", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Name string \`json:"name"\`
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Name == "" {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		it := s.Add(in.Name)
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Location", "/items/"+it.ID)
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(it)
	})
	return mux
}

func main() { fmt.Println("see the tests") }`,
      hints: [
        "In the GET handler: `it, ok := s.Get(r.PathValue(\"id\"))`; on `!ok` use `http.Error(..., http.StatusNotFound)` and return.",
        "For POST, decode into a small struct with a `Name string` field tagged `json:\"name\"`, and reject decode errors or an empty name with 400.",
        "Set `Content-Type` and `Location` **before** `w.WriteHeader(http.StatusCreated)`, then encode the item.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
)

type fakeStore struct{ items map[string]Item }

func (f *fakeStore) Get(id string) (Item, bool) { it, ok := f.items[id]; return it, ok }
func (f *fakeStore) Add(name string) Item {
	it := Item{ID: strconv.Itoa(len(f.items) + 1), Name: name}
	f.items[it.ID] = it
	return it
}

func newFake() *fakeStore { return &fakeStore{items: map[string]Item{"1": {ID: "1", Name: "lamp"}}} }

func TestGetItem(t *testing.T) {
	h := Routes(newFake())
	tests := []struct {
		name, target string
		code         int
	}{
		{"found", "/items/1", 200},
		{"missing", "/items/9", 404},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, tc.target, nil))
			res := rec.Result()
			if res.StatusCode != tc.code {
				t.Fatalf("GET %s: status %d, want %d", tc.target, res.StatusCode, tc.code)
			}
			if tc.code == 200 {
				if ct := res.Header.Get("Content-Type"); ct != "application/json" {
					t.Errorf("Content-Type = %q", ct)
				}
				var it Item
				if err := json.NewDecoder(res.Body).Decode(&it); err != nil || it != (Item{ID: "1", Name: "lamp"}) {
					t.Errorf("body decoded to %+v, %v", it, err)
				}
			}
		})
	}
}

func TestCreateItemOverRealServer(t *testing.T) {
	store := newFake()
	srv := httptest.NewServer(Routes(store))
	defer srv.Close()

	resp, err := srv.Client().Post(srv.URL+"/items", "application/json", strings.NewReader(\`{"name":"desk"}\`))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("status %d, want 201", resp.StatusCode)
	}
	if loc := resp.Header.Get("Location"); loc != "/items/2" {
		t.Errorf("Location = %q, want /items/2", loc)
	}
	var it Item
	if err := json.NewDecoder(resp.Body).Decode(&it); err != nil || it.Name != "desk" {
		t.Errorf("body = %+v, %v", it, err)
	}

	bad, err := srv.Client().Post(srv.URL+"/items", "application/json", strings.NewReader(\`{}\`))
	if err != nil {
		t.Fatal(err)
	}
	bad.Body.Close()
	if bad.StatusCode != http.StatusBadRequest {
		t.Errorf("empty name: status %d, want 400", bad.StatusCode)
	}

	wrong, err := srv.Client().Get(srv.URL + "/items")
	if err != nil {
		t.Fatal(err)
	}
	wrong.Body.Close()
	if wrong.StatusCode != http.StatusMethodNotAllowed {
		t.Errorf("GET /items: status %d, want 405 (use method patterns)", wrong.StatusCode)
	}
}`,
      },
      expectedOutputDescription: '`TestGetItem` (recorder) and `TestCreateItemOverRealServer` (httptest.Server) pass.',
    },
  ],
  summary: [
    'httptest.NewRequest + httptest.NewRecorder test a handler in-process with no network.',
    'Assert on rec.Result(), which shows only what a client would really receive.',
    'Serve tests through the router so patterns and PathValue are exercised; or use SetPathValue.',
    'httptest.NewServer runs a real loopback server for client and end-to-end tests: use srv.URL, srv.Client() and defer srv.Close().',
    'Small interfaces plus fakes keep handler tests fast and deterministic.',
  ],
  furtherReading: [
    { title: 'Package net/http/httptest', url: 'https://pkg.go.dev/net/http/httptest', kind: 'package' },
    { title: 'httptest.ResponseRecorder.Result', url: 'https://pkg.go.dev/net/http/httptest#ResponseRecorder.Result', kind: 'package' },
    { title: 'Go wiki: Table-driven tests', url: 'https://go.dev/wiki/TableDrivenTests', kind: 'official' },
  ],
  glossary: ['httptest', 'http-handler', 'servemux', 'test-double', 'net-http'],
  thinking: {
    model:
      'A handler is just a function from a request to a written response, so you can feed it a fake request and inspect a fake writer with no network at all. Step up one level (through the router) to test routing, and up another (a real loopback server) only when the thing under test is a client.',
    questions: [
      'What am I really testing: handler logic, routing, or HTTP client behaviour?',
      'Does the handler read `PathValue`, so the request must go through the mux?',
      'Which dependencies does it reach for, and can I pass a fake through a small interface?',
      'Am I asserting on what a client would see (`rec.Result()`), or on internal state?',
    ],
    approach: [
      'Construct the handler with fakes for its dependencies.',
      'Build requests with `httptest.NewRequest` and serve them through the real router into an `httptest.NewRecorder`.',
      'Assert on `rec.Result()`: status, headers and the decoded body.',
      'Turn it into a table over methods, paths and bodies, including the error cases.',
      'Reach for `httptest.NewServer` only when the code under test makes HTTP calls or needs real connections.',
    ],
    rulesOfThumb: [
      'Recorder for handlers; `NewServer` for clients.',
      'If routing or `PathValue` matters, test through the mux, or you are testing a call path the server never uses.',
      'Write `defer srv.Close()` on the line after `httptest.NewServer`.',
    ],
    misconceptions: [
      {
        myth: 'Testing HTTP code needs a running server and a free port.',
        reality: 'A `ResponseRecorder` runs the handler in-process in microseconds; a loopback server is only needed for client-side tests.',
      },
    ],
    models: ['short-feedback-loops', 'small-interfaces', 'boundaries-and-contracts'],
  },
}
