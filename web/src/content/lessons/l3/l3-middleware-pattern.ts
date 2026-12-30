import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3b.ts'

export const lesson: Lesson = {
  id: 'l3-middleware-pattern',
  moduleId: 'l3-m13-middleware',
  title: 'The middleware pattern',
  minutes: 14,
  objectives: [
    'Write middleware as func(http.Handler) http.Handler using closures',
    'Predict execution order in a chain: code before next runs outside-in, code after runs inside-out',
    'Short-circuit a request by not calling next',
    'Wrap http.ResponseWriter to capture the status code, including the implicit 200',
  ],
  skills: ['backend', 'interfaces'],
  intro: md(
    "Some behavior applies to many routes: logging every request, checking auth, adding headers, recovering from panics, timing. Copying that into every handler is noisy and easy to forget. **Middleware** is a handler that wraps another handler, adding behavior before and/or after it.",
    "In Go there's no framework type for this. Middleware is just a function using the `http.Handler` interface on both sides:",
    fence(`func logging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// before
		next.ServeHTTP(w, r)
		// after
	})
}`),
    "Because input and output have the same type, middlewares compose: `logging(auth(mux))` is itself a `Handler` you can pass to `http.Server`.",
  ),
  analogy: md(
    "Russian dolls, or an onion. A request travels inward through each layer (logging, then auth) to the handler at the core, then the response travels back out through the same layers in reverse. Any layer can stop the trip: the auth layer is a bouncer who turns you away at the door, so the inner layers never see you, but the outer logging layer still notes that you were turned away.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: { routes: ['GET /items/{id}', 'POST /items'], middleware: ['logging', 'auth'] },
    },
    caption: md(
      "Step a request through `logging` → `auth` → mux → handler and back out. Each middleware's code highlights the part that runs on the way **in** (before `next.ServeHTTP`) and the part that runs on the way **out**. Remove the `Authorization` header to see `auth` short-circuit with 401 while `logging` still runs its \"after\" code. The flow is a conceptual model of real `net/http` behavior.",
    ),
  },
  internals: md(
    "### It's closures and interfaces",
    "`logging(next)` returns a `HandlerFunc` closure that captures `next`. Nothing runs at wrap time except the outer function body; the closure runs per request. `http.HandlerFunc(...)` converts the closure into a `Handler`. That's the whole mechanism.",
    "### Ordering",
    "For `logging(auth(h))`, logging is **outermost**. On each request:",
    fence(`logging: before ─▶ auth: before ─▶ h ─▶ auth: after ─▶ logging: after`, 'text'),
    "A chain helper usually applies a list so that the **first element is outermost**, matching reading order: `Chain(h, logging, auth)` == `logging(auth(h))`. To get that, wrap from the end of the list backwards.",
    "Order matters for correctness: a recoverer only catches panics from the layers **inside** it; request-ID assignment must run before logging reads the ID; auth should run before handlers but usually inside logging, so rejected requests are still logged.",
    "### Capturing the status code",
    "`ResponseWriter` has no getter for the status. To log it, wrap the writer in a struct that embeds the original and overrides `WriteHeader` (and `Write`, because the first `Write` without a prior `WriteHeader` means 200). If the handler writes nothing at all, net/http sends 200, so treat \"no status recorded\" as 200.",
    "Embedding `http.ResponseWriter` promotes `Header`, `Write` and `WriteHeader`, but it **hides optional interfaces** such as `http.Flusher` that the underlying writer may implement. Since Go 1.20, adding `Unwrap() http.ResponseWriter` lets `http.NewResponseController` reach through your wrapper to flush or set deadlines.",
    "### Per-route vs global",
    "Wrap the whole mux for global middleware (`srv.Handler = Chain(mux, recoverer, logging)`), or wrap a single handler at registration for per-route middleware (`mux.Handle(\"POST /admin/users\", requireAdmin(createUser))`).",
  ),
  deepDive: md(
    "### Middleware with configuration",
    "When a middleware needs parameters, add one more function layer that returns the middleware:",
    fence(`func requireHeader(name string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get(name) == "" {
				http.Error(w, "missing "+name, http.StatusBadRequest)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

mux.Handle("POST /hooks", requireHeader("X-Signature")(hooks))`),
    "### Groups of routes",
    "Mount a sub-mux with its own middleware: `api := http.NewServeMux()` with API routes, then `mux.Handle(\"/api/\", authenticate(api))`. Patterns in the sub-mux must include the full path (`GET /api/items/{id}`), or you strip the prefix with `http.StripPrefix`.",
    "### Standard library middlewares",
    "`net/http` ships a few that follow the same shape: `http.StripPrefix`, `http.TimeoutHandler`, `http.MaxBytesHandler`, and `http.AllowQuerySemicolons`.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

type Middleware func(http.Handler) http.Handler

// Chain applies mws so that the first one is the outermost.
func Chain(h http.Handler, mws ...Middleware) http.Handler {
	for i := len(mws) - 1; i >= 0; i-- {
		h = mws[i](h)
	}
	return h
}

// statusWriter remembers the status code the handler sends.
type statusWriter struct {
	http.ResponseWriter
	status int
}

func (sw *statusWriter) WriteHeader(code int) {
	if sw.status == 0 { // later calls are ignored by net/http
		sw.status = code
	}
	sw.ResponseWriter.WriteHeader(code)
}

func (sw *statusWriter) Write(b []byte) (int, error) {
	if sw.status == 0 {
		sw.status = http.StatusOK // implicit WriteHeader(200)
	}
	return sw.ResponseWriter.Write(b)
}

func (sw *statusWriter) Unwrap() http.ResponseWriter { return sw.ResponseWriter }

func logging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Println("logging: in ", r.Method, r.URL.Path)
		sw := &statusWriter{ResponseWriter: w}
		next.ServeHTTP(sw, r)
		fmt.Println("logging: out", sw.status)
	})
}

func auth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Println("  auth: in")
		if r.Header.Get("Authorization") != "Bearer secret" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			fmt.Println("  auth: rejected")
			return // short-circuit: next never runs
		}
		next.ServeHTTP(w, r)
		fmt.Println("  auth: out")
	})
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /items/{id}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Println("    handler: item", r.PathValue("id"))
		fmt.Fprintln(w, "item", r.PathValue("id"))
	})
	app := Chain(mux, logging, auth) // logging(auth(mux))

	req := httptest.NewRequest("GET", "/items/7", nil)
	req.Header.Set("Authorization", "Bearer secret")
	app.ServeHTTP(httptest.NewRecorder(), req)

	fmt.Println("---")
	app.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/items/7", nil))
}`,
    expectedOutput: `logging: in  GET /items/7
  auth: in
    handler: item 7
  auth: out
logging: out 200
---
logging: in  GET /items/7
  auth: in
  auth: rejected
logging: out 401`,
  },
  walkthrough: [
    { lines: [9, 17], text: "A named type for the middleware shape, and `Chain`, which wraps from the last element backwards so the first listed middleware ends up outermost." },
    { lines: [19, 39], text: "`statusWriter` embeds the real writer (so `Header` and everything else still work) and overrides `WriteHeader` and `Write` to remember the status. `Unwrap` lets `http.NewResponseController` find the underlying writer." },
    { lines: [41, 48], text: "`logging` prints on the way in, passes a wrapped writer down, and after `next` returns reads the status that inner layers sent." },
    { lines: [50, 61], text: "`auth` checks a header. If it's wrong, it writes 401 and **returns without calling `next`**, so neither the mux nor the handler runs." },
    { lines: [63, 69], text: "The mux is the innermost handler. `Chain(mux, logging, auth)` builds `logging(auth(mux))` once at startup." },
    { lines: [71, 77], text: "With the token, the output nests like an onion: in, in, handler, out, out. Without it, `auth` short-circuits, yet `logging` still runs its after-code and sees the 401." },
  ],
  mistakes: [
    {
      title: 'Forgetting to call next',
      wrong: `func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
	})
}`,
      right: `func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		next.ServeHTTP(w, r)
	})
}`,
      explanation: "Every request returns an empty 200 because the wrapped handler never runs. It compiles fine, and `next` being unused isn't an error since it's a parameter.",
    },
    {
      title: 'Not returning after short-circuiting',
      wrong: `if !authorized(r) {
	http.Error(w, "unauthorized", http.StatusUnauthorized)
}
next.ServeHTTP(w, r)`,
      right: `if !authorized(r) {
	http.Error(w, "unauthorized", http.StatusUnauthorized)
	return
}
next.ServeHTTP(w, r)`,
      explanation: "Without `return`, the protected handler still runs for unauthorized users. Its writes are appended after the 401 body, and any side effects (deleting data!) happen anyway.",
    },
    {
      title: 'Building the chain in the wrong order',
      wrong: `// intended: recoverer(logging(auth(mux))), but listed inside-out:
app := Chain(mux, auth, logging, recoverer) // Chain makes the first outermost, so recoverer is innermost`,
      right: `app := Chain(mux, logging, recoverer, auth) // recoverer wraps auth and the handlers`,
      explanation: "With the recoverer innermost, a panic in `auth` escapes it entirely and logging never records the request. Know which end of your chain is outermost, and place recovery outside every layer whose panics it must catch. Keeping it just inside `logging` lets the log line show the resulting 500.",
    },
    {
      title: 'Status wrapper that misses the implicit 200',
      wrong: `func (sw *statusWriter) WriteHeader(code int) {
	sw.status = code
	sw.ResponseWriter.WriteHeader(code)
}
// handler only calls Write → logged status is 0`,
      right: `func (sw *statusWriter) Write(b []byte) (int, error) {
	if sw.status == 0 {
		sw.status = http.StatusOK
	}
	return sw.ResponseWriter.Write(b)
}`,
      explanation: "Most handlers never call `WriteHeader` explicitly. Because `Write` is promoted from the embedded writer, the real writer does the implicit 200 and your wrapper never hears about it. Override `Write` too, and treat a still-zero status after `next` as 200.",
    },
  ],
  bestPractices: [
    "Use the plain `func(http.Handler) http.Handler` shape; it composes with the standard library and every third-party router.",
    "Document chain order: request IDs first, then logging, then recovery around everything that can panic, then auth and per-route middleware.",
    "Always `return` after writing a short-circuit response.",
    "When wrapping `ResponseWriter`, override both `WriteHeader` and `Write`, and add `Unwrap()` for `http.ResponseController`.",
    "Apply middleware once at startup, not per request; wrapping inside a handler allocates on every call.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What order do the lines print in?',
      code: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func mw(name string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		fmt.Println("wrap", name)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fmt.Println(name, "before")
			next.ServeHTTP(w, r)
			fmt.Println(name, "after")
		})
	}
}

func main() {
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Println("handler")
	})
	app := mw("A")(mw("B")(h))
	app.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/", nil))
}`,
      answer: `wrap B
wrap A
A before
B before
handler
B after
A after`,
      explanation: "Wrapping happens once, innermost first: `mw(\"B\")(h)` is evaluated as the argument before `mw(\"A\")` is applied. At request time the outermost (A) runs first, and the after-code unwinds in reverse.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does a status-capturing wrapper need to override Write as well as WriteHeader?',
      options: [
        'Because Write is not part of http.ResponseWriter',
        'Because a handler that only calls Write gets an implicit 200 inside the embedded writer, which the wrapper never sees',
        'Because Write must add a Content-Length header',
        'It doesn’t; WriteHeader is always called',
      ],
      answer: 1,
      explanation: "With embedding, a call to `sw.Write` goes straight to the real writer, which internally does `WriteHeader(200)`. Your override of `WriteHeader` is bypassed.",
    },
    {
      kind: 'findbug',
      prompt: 'Requests without a valid key still reach the delete handler. Click the bug.',
      code: `func apiKey(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-API-Key") != os.Getenv("API_KEY") {
			http.Error(w, "forbidden", http.StatusForbidden)
		}
		next.ServeHTTP(w, r)
	})
}`,
      bugLines: [4, 5],
      explanation: "After writing 403 the middleware falls through and calls `next` anyway. Add `return` after `http.Error`.",
    },
  ],
  exercises: [
    {
      id: 'l3-middleware-pattern-ex1',
      title: 'Chain and capture the status',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Finish two pieces:",
        "1. `Chain(h, mws...)` must make `mws[0]` the **outermost** middleware: `Chain(h, A, B, C)` behaves like `A(B(C(h)))`.\n2. `StatusRecorder(record)` returns a middleware that calls `record(status)` after each request with the status code the client received. Complete `statusWriter` so it handles explicit `WriteHeader`, the implicit 200 from `Write`, a handler that writes nothing (also 200), and a late `WriteHeader` after `Write` (ignored by net/http, so the status stays 200). Pass `WriteHeader` through to the real writer.",
      ),
      starter: `package main

import (
	"fmt"
	"net/http"
)

type Middleware func(http.Handler) http.Handler

// Chain wraps h so that mws[0] is the outermost middleware.
func Chain(h http.Handler, mws ...Middleware) http.Handler {
	for _, m := range mws {
		h = m(h)
	}
	return h
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (sw *statusWriter) WriteHeader(code int) {
	// TODO: remember the first status code
	sw.ResponseWriter.WriteHeader(code)
}

// TODO: override Write to catch the implicit 200

// StatusRecorder calls record with the status code each request was answered with.
func StatusRecorder(record func(status int)) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			sw := &statusWriter{ResponseWriter: w}
			next.ServeHTTP(sw, r)
			record(sw.status)
		})
	}
}

func main() { fmt.Println("see the tests") }`,
      solution: `package main

import (
	"fmt"
	"net/http"
)

type Middleware func(http.Handler) http.Handler

// Chain wraps h so that mws[0] is the outermost middleware.
func Chain(h http.Handler, mws ...Middleware) http.Handler {
	for i := len(mws) - 1; i >= 0; i-- {
		h = mws[i](h)
	}
	return h
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (sw *statusWriter) WriteHeader(code int) {
	if sw.status == 0 {
		sw.status = code
	}
	sw.ResponseWriter.WriteHeader(code)
}

func (sw *statusWriter) Write(b []byte) (int, error) {
	if sw.status == 0 {
		sw.status = http.StatusOK
	}
	return sw.ResponseWriter.Write(b)
}

// StatusRecorder calls record with the status code each request was answered with.
func StatusRecorder(record func(status int)) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			sw := &statusWriter{ResponseWriter: w}
			next.ServeHTTP(sw, r)
			if sw.status == 0 {
				sw.status = http.StatusOK
			}
			record(sw.status)
		})
	}
}

func main() { fmt.Println("see the tests") }`,
      hints: [
        "Wrapping in list order makes the **last** middleware outermost. Loop from `len(mws)-1` down to 0.",
        "In `WriteHeader`, only record the code if `sw.status == 0`; a second call is ignored by net/http, so it shouldn't change what you log.",
        "Add `func (sw *statusWriter) Write(b []byte) (int, error)` that sets 200 when nothing was recorded yet, then delegates. After `next.ServeHTTP`, a status still at 0 means 200.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
)

func tracer(name string, trace *[]string) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			*trace = append(*trace, name+" in")
			next.ServeHTTP(w, r)
			*trace = append(*trace, name+" out")
		})
	}
}

func TestChainOrder(t *testing.T) {
	var trace []string
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		trace = append(trace, "handler")
	})
	app := Chain(h, tracer("A", &trace), tracer("B", &trace), tracer("C", &trace))
	app.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/", nil))
	want := []string{"A in", "B in", "C in", "handler", "C out", "B out", "A out"}
	if !reflect.DeepEqual(trace, want) {
		t.Fatalf("trace = %v\\nwant    %v", trace, want)
	}
	if Chain(h) == nil {
		t.Fatal("Chain with no middleware must return the handler")
	}
}

func TestStatusRecorder(t *testing.T) {
	tests := []struct {
		name    string
		handler http.HandlerFunc
		want    int
	}{
		{"explicit", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusNotFound) }, 404},
		{"implicit via Write", func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "hi") }, 200},
		{"nothing written", func(w http.ResponseWriter, r *http.Request) {}, 200},
		{"http.Error", func(w http.ResponseWriter, r *http.Request) { http.Error(w, "x", http.StatusTeapot) }, 418},
		{"write then late WriteHeader", func(w http.ResponseWriter, r *http.Request) {
			fmt.Fprint(w, "hi")
			w.WriteHeader(http.StatusInternalServerError) // ignored by net/http
		}, 200},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := -1
			rec := httptest.NewRecorder()
			Chain(tc.handler, StatusRecorder(func(s int) { got = s })).ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
			if got != tc.want {
				t.Errorf("recorded %d, want %d", got, tc.want)
			}
			if rec.Code != tc.want {
				t.Errorf("client saw %d, want %d (pass WriteHeader through)", rec.Code, tc.want)
			}
		})
	}
}`,
      },
      expectedOutputDescription: '`TestChainOrder` and all `TestStatusRecorder` subtests pass.',
    },
  ],
  summary: [
    'Middleware is func(http.Handler) http.Handler: a closure that runs code before and after next.ServeHTTP.',
    'In A(B(h)), A is outermost: before-code runs A, B, h; after-code unwinds h, B, A.',
    'Short-circuit by writing a response and returning without calling next.',
    'Capture the status with a wrapper overriding WriteHeader and Write, defaulting to 200; add Unwrap for ResponseController.',
    'Wrap the mux for global middleware, or individual handlers at registration for per-route middleware.',
  ],
  furtherReading: [
    { title: 'net/http: HandlerFunc', url: 'https://pkg.go.dev/net/http#HandlerFunc', kind: 'package' },
    { title: 'net/http: ResponseController', url: 'https://pkg.go.dev/net/http#ResponseController', kind: 'package', note: 'Explains the Unwrap convention for ResponseWriter wrappers.' },
    { title: 'net/http: StripPrefix', url: 'https://pkg.go.dev/net/http#StripPrefix', kind: 'package', note: 'A standard-library middleware with the same shape.' },
  ],
  glossary: ['middleware', 'http-handler', 'closure', 'net-http', 'response-controller'],
  thinking: {
    model:
      'Middleware is an onion: each layer wraps the next, does something on the way in, passes the request inward, and does something on the way out. A layer may also refuse to pass the request on and answer from where it stands.',
    questions: [
      'Does this concern apply to every request, or only to some routes?',
      'Does it need to act before the handler, after it, or both?',
      'Which layers must sit outside this one so it can see what it needs?',
      'When it short-circuits, does it write a response and return?',
      'If it wraps the `ResponseWriter`, does it keep optional behaviour working (`Unwrap`, flushing)?',
    ],
    approach: [
      'Write the layer as `func(next http.Handler) http.Handler` returning an `http.HandlerFunc` closure.',
      'Put setup before `next.ServeHTTP` and observation (timing, status) after it.',
      'Draw the chain from outermost to innermost and trace one request in and back out.',
      'Wrap the writer only when you need the status or byte count; default the status to 200 and add `Unwrap`.',
      'Test each layer alone with a tiny inner handler and a recorder.',
    ],
    rulesOfThumb: [
      'In `A(B(h))`, the leftmost wrapper runs first on the way in and last on the way out.',
      'Global concerns wrap the mux; per-route concerns wrap individual handlers at registration.',
      'A layer that does not call `next` must write a response itself.',
    ],
    misconceptions: [
      {
        myth: 'Code after `next.ServeHTTP` can still change the response.',
        reality: 'Once the handler has written, status and headers are on the wire. After-code can observe, not rewrite, unless the layer buffered the whole response.',
      },
    ],
    models: ['run-it-in-your-head', 'follow-one-request', 'small-interfaces'],
  },
}
