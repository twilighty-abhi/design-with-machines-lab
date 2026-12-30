import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-middleware-essentials',
  moduleId: 'l5-m07-middleware',
  title: 'Essential middleware',
  minutes: 14,
  glossary: ['middleware', 'http-handler', 'slog', 'recover', 'cross-origin-protection', 'request-context'],
  objectives: [
    'Write middleware as func(http.Handler) http.Handler and chain it in a predictable order',
    'Assign a request ID, store it in the context with a typed key and echo it in a header',
    'Log one structured access-log line per request with log/slog',
    'Turn handler panics into 500 responses with a recover middleware',
  ],
  skills: ['backend', 'production'],
  intro: md(
    "Every production service needs the same handful of behaviors around every request: an ID to correlate logs, an access log line, protection against panics, often timeouts and CORS. Putting them in each handler would be repetitive and easy to forget. **Middleware** puts them around the handlers instead.",
    "In Go, middleware is just a function that takes a Handler and returns a Handler: `func(next http.Handler) http.Handler`. It can run code before calling `next.ServeHTTP`, after it returns, or instead of calling it at all. Because it's plain functions, you need no framework, and order is explicit in your code.",
  ),
  analogy: md(
    "Middleware layers are like the layers of an onion, or the security checks at an airport. You pass through each check on the way in (ID check, bag scan, boarding pass) in a fixed order, and some of them can turn you away. On the way back, you pass the same layers in reverse. The outermost layer sees everyone, including those rejected further in.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /users/{id}', 'POST /users'],
        middleware: ['requestid', 'logging', 'recover', 'auth'],
        withDB: true,
      },
    },
    caption: md(
      "Step through a request: `requestid` runs first and tags the response, `logging` starts its timer, `recover` installs its deferred `recover()`, `auth` checks credentials, then the mux and handler run. On the way out the layers finish in reverse order, so `logging` records the time after everything inside it is done. Untick Authorization to see `auth` short-circuit while the outer layers still run.",
    ),
  },
  internals: md(
    "### Shape and order",
    "`h := requestID(logging(recoverer(mux)))`: the **outermost** wrapper (`requestID`) runs first on the way in and last on the way out. A small `chain` helper makes long stacks readable; apply wrappers in reverse so the list reads outermost-first.",
    "Typical order, outermost first: request ID → access log → panic recovery → (timeouts, CORS, auth) → router. Request ID must come before logging so the log line can include it; recovery must sit **inside** logging, so a recovered panic is still logged with its 500 status.",
    "### Passing values down: context",
    "Middleware hands data to inner handlers through `r.Context()`. Use an **unexported key type** so no other package can collide with your key: `type ctxKey struct{}`, then `ctx := context.WithValue(r.Context(), ctxKey{}, id)` and `next.ServeHTTP(w, r.WithContext(ctx))`. Provide a typed accessor (`RequestID(ctx) string`) instead of exporting the key. Context values are for request-scoped data (IDs, the authenticated user), not for optional function parameters.",
    "### Recovery",
    "The server already recovers handler panics, but it does so by closing the connection: the client sees an error with no status (see `l5-net-http-handlers`). A recover middleware defers a function that calls `recover()`, logs the panic with the request ID, and writes a 500. Two caveats: if the handler already wrote the header, you can't change the status any more; and `http.ErrAbortHandler` is a deliberate abort, so re-panic with it. Panics in goroutines started by the handler are not caught by any middleware.",
    "### Standard library pieces",
    "- `http.TimeoutHandler(h, d, msg)` runs `h` with a deadline and answers **503** with `msg` if it takes longer; the handler's context is canceled and its later writes return `http.ErrHandlerTimeout`.\n- `http.CrossOriginProtection` (Go 1.25+) rejects cross-origin, non-safe browser requests using `Sec-Fetch-Site`/`Origin`, a modern CSRF defense. It is **not** CORS: CORS headers (`Access-Control-Allow-Origin`, preflight `OPTIONS`) let other origins *read* your responses, and you set them yourself or use a library such as `github.com/rs/cors`.\n- `http.MaxBytesHandler(h, n)` bounds request bodies for a whole subtree.",
  ),
  deepDive: md(
    "### A CORS middleware sketch",
    fence(`func cors(allowed map[string]bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			origin := r.Header.Get("Origin")
			w.Header().Add("Vary", "Origin") // the response depends on Origin, allowed or not
			if allowed[origin] {
				w.Header().Set("Access-Control-Allow-Origin", origin)
			}
			if r.Method == http.MethodOptions && r.Header.Get("Access-Control-Request-Method") != "" {
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE")
				w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
				w.WriteHeader(http.StatusNoContent) // preflight answered here
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}`),
    "Echo specific allowed origins rather than `*` when credentials (cookies) are involved; browsers reject `*` with credentials. `Vary: Origin` goes on every response, not only allowed ones, so caches never serve one origin's response (with or without the allow header) to another.",
    "### Request IDs from upstream",
    "If a trusted proxy or gateway already assigns `X-Request-Id`, reuse it so logs line up across services; otherwise generate one. Validate its length and characters before echoing it into headers and logs.",
  ),
  example: {
    runnable: true,
    code: go`
package main

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
)

type Middleware func(http.Handler) http.Handler

// chain applies mws so that mws[0] is the outermost layer.
func chain(h http.Handler, mws ...Middleware) http.Handler {
	for i := len(mws) - 1; i >= 0; i-- {
		h = mws[i](h)
	}
	return h
}

type ctxKey struct{}

func RequestID(ctx context.Context) string {
	id, _ := ctx.Value(ctxKey{}).(string)
	return id
}

func requestID(newID func() string) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id := newID()
			w.Header().Set("X-Request-Id", id)
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, id)))
		})
	}
}

func accessLog(log *slog.Logger) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			next.ServeHTTP(w, r)
			log.Info("request", "id", RequestID(r.Context()), "method", r.Method, "path", r.URL.Path)
		})
	}
}

func recoverer(log *slog.Logger) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if v := recover(); v != nil {
					if v == http.ErrAbortHandler {
						panic(v) // deliberate abort: let the server handle it
					}
					log.Error("panic", "id", RequestID(r.Context()), "value", fmt.Sprint(v))
					http.Error(w, "internal server error", http.StatusInternalServerError)
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}

func main() {
	// Text logs to stdout without timestamps, so the output is deterministic.
	log := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{}
			}
			return a
		},
	}))
	n := 0
	seq := func() string { n++; return fmt.Sprintf("req-%d", n) }

	mux := http.NewServeMux()
	mux.HandleFunc("GET /hello", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "hello (%s)", RequestID(r.Context()))
	})
	mux.HandleFunc("GET /boom", func(w http.ResponseWriter, r *http.Request) {
		var m map[string]int
		m["x"] = 1 // panics: assignment to entry in nil map
	})

	h := chain(mux, requestID(seq), accessLog(log), recoverer(log))
	for _, p := range []string{"/hello", "/boom"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("GET", p, nil))
		fmt.Printf("-> %d %s %q\n", rec.Code, rec.Header().Get("X-Request-Id"), rec.Body.String())
	}
}
`,
    expectedOutput: String.raw`level=INFO msg=request id=req-1 method=GET path=/hello
-> 200 req-1 "hello (req-1)"
level=ERROR msg=panic id=req-2 value="assignment to entry in nil map"
level=INFO msg=request id=req-2 method=GET path=/boom
-> 500 req-2 "internal server error\n"`,
  },
  walkthrough: [
    { lines: [12, 20], text: "`Middleware` names the shape. `chain` wraps from the last middleware to the first, so the first one in the list ends up outermost and runs first." },
    { lines: [22, 27], text: "An unexported key type means no other package can read or overwrite this context value by accident. `RequestID` is the typed accessor; it returns \"\" if no ID is set." },
    { lines: [29, 37], text: "`requestID` generates an ID (injected, so the demo is deterministic; production would use random bytes), echoes it as a response header, and passes a derived request carrying it in the context." },
    { lines: [39, 46], text: "`accessLog` does its work *after* `next` returns, so it logs once the inner layers, including recovery, have finished. (The next lesson adds status and size to this line.)" },
    { lines: [48, 64], text: "`recoverer` defers a `recover()`. A panic becomes a logged error plus a 500 response; `http.ErrAbortHandler` is re-panicked because it's a deliberate abort." },
    { lines: [66, 76], text: "slog writes key=value lines. The `ReplaceAttr` hook drops the timestamp only to make the demo output stable." },
    { lines: [78, 85], text: "Two routes: one normal, one that panics with a nil map write, a classic runtime panic." },
    { lines: [87, 92], text: "`chain(mux, requestID, accessLog, recoverer)` means requestID is outermost. For `/boom` the panic is logged first (by `recoverer`, deeper), then the access log line, and the client still gets a proper 500 with the request ID header." },
  ],
  mistakes: [
    {
      title: 'Recovery outside logging',
      wrong: go`
h := chain(mux, recoverer(log), accessLog(log)) // panic unwinds through accessLog`,
      right: go`
h := chain(mux, accessLog(log), recoverer(log)) // recoverer is inside: logging still runs`,
      explanation: "If the panic unwinds through `accessLog` before reaching `recoverer`, the code after `next.ServeHTTP` in `accessLog` never runs and the failed request is missing from your access log, exactly when you need it most.",
    },
    {
      title: 'String context keys',
      wrong: go`
ctx := context.WithValue(r.Context(), "user", u) // any package can use "user"`,
      right: go`
type userKey struct{}
ctx := context.WithValue(r.Context(), userKey{}, u)`,
      explanation: "Any package can use the string `\"user\"`, so keys collide silently. The `context.WithValue` docs say keys should not be of type string or any other built-in type, and staticcheck (SA1029) flags it. An unexported struct type is unique to your package and costs nothing.",
    },
    {
      title: 'Forgetting to call next (or calling it twice)',
      wrong: go`
func audit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		record(r)
		// next.ServeHTTP missing: every request gets an empty 200
	})
}`,
      right: go`
func audit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		record(r)
		next.ServeHTTP(w, r)
	})
}`,
      explanation: "Middleware either calls `next` exactly once or deliberately writes its own response and returns (as auth does on failure). Forgetting it yields empty 200s; calling it twice runs the handler twice.",
    },
    {
      title: 'Modifying the request instead of deriving it',
      wrong: go`
*r = *r.WithContext(ctx) // overwrites the caller's request`,
      right: go`
next.ServeHTTP(w, r.WithContext(ctx))`,
      explanation: "`WithContext` returns a shallow copy with the new context. The `Handler` docs say handlers should not modify the provided request; pass the derived copy down instead.",
    },
  ],
  bestPractices: [
    "Write middleware as `func(http.Handler) http.Handler`; for configuration, write a constructor that returns one.",
    "Order: request ID → logging → recovery → timeouts/CORS/auth → router. Make the order visible with a `chain` helper.",
    "Store request-scoped values in the context with unexported key types and typed accessors.",
    "Log one structured line per request with `log/slog`, including the request ID.",
    "Recover panics into 500s, re-panic `http.ErrAbortHandler`, and remember goroutines need their own recovery.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'In what order do the layers run?',
      code: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func layer(name string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fmt.Println("in ", name)
			next.ServeHTTP(w, r)
			fmt.Println("out", name)
		})
	}
}

func main() {
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Println("handler")
	})
	var root http.Handler = layer("A")(layer("B")(h))
	root.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/", nil))
}
`,
      answer: `in  A
in  B
handler
out B
out A`,
      explanation: "`A` wraps `B` wraps the handler. Each layer's before-code runs outermost first; after-code runs innermost first, like nested function calls.",
    },
    {
      kind: 'mcq',
      prompt: 'Why should `recoverer` be placed inside (closer to the handler than) the access-log middleware?',
      options: [
        'Because recover() only works in the outermost middleware',
        'So the access logger\'s after-code still runs and logs the failed request',
        'Because slog panics if called during a panic',
        'It doesn\'t matter where it goes',
      ],
      answer: 1,
      explanation: "A panic unwinds every frame until a deferred `recover` stops it. If the logger is inside the recovery layer, the panic skips its after-code, and the request disappears from the access log.",
    },
    {
      kind: 'mcq',
      prompt: 'What is `http.CrossOriginProtection` (Go 1.25+) for?',
      options: [
        'Adding CORS headers so other origins can read your API',
        'Rejecting cross-origin non-safe browser requests (CSRF protection) using Sec-Fetch-Site and Origin',
        'Blocking requests from foreign IP addresses',
        'Encrypting cookies',
      ],
      answer: 1,
      explanation: "It's a CSRF defense: cross-origin POST/PUT/DELETE from browsers are rejected unless the origin is trusted. CORS is the opposite direction, granting other origins permission to read responses.",
    },
    {
      kind: 'findbug',
      prompt: 'Requests through this middleware never reach the handler. Click the line with the bug.',
      code: go`
func requireJSON(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost && r.Header.Get("Content-Type") != "application/json" {
			http.Error(w, "need JSON", http.StatusUnsupportedMediaType)
			return
		}
		next.ServeHTTP(w, r.WithContext(nil))
	})
}`,
      bugLines: [7],
      explanation: "`r.WithContext(nil)` panics (\"nil context\"). Pass `r` unchanged (`next.ServeHTTP(w, r)`) when there's nothing to add to the context.",
    },
  ],
  exercises: [
    {
      id: 'l5-middleware-essentials-ex1',
      title: 'Recover and chain',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement two functions:",
        "- `recoverer(next http.Handler) http.Handler`: if `next` panics, respond **500** with body `internal server error` (via `http.Error`). If the panic value is `http.ErrAbortHandler`, re-panic with it instead. Normal requests pass through untouched.\n- `chain(h http.Handler, mws ...func(http.Handler) http.Handler) http.Handler`: wrap `h` so that `mws[0]` is the **outermost** layer.",
      ),
      starter: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func recoverer(next http.Handler) http.Handler {
	// TODO
	return next
}

func chain(h http.Handler, mws ...func(http.Handler) http.Handler) http.Handler {
	// TODO
	return h
}

func main() {
	boom := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { panic("boom") })
	rec := httptest.NewRecorder()
	defer func() { fmt.Println(rec.Code, recover()) }()
	chain(boom, recoverer).ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
}
`,
      solution: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

func recoverer(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				if v == http.ErrAbortHandler {
					panic(v)
				}
				http.Error(w, "internal server error", http.StatusInternalServerError)
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func chain(h http.Handler, mws ...func(http.Handler) http.Handler) http.Handler {
	for i := len(mws) - 1; i >= 0; i-- {
		h = mws[i](h)
	}
	return h
}

func main() {
	boom := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { panic("boom") })
	rec := httptest.NewRecorder()
	defer func() { fmt.Println(rec.Code, recover()) }()
	chain(boom, recoverer).ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
}
`,
      hints: [
        "Inside the returned HandlerFunc, `defer func() { if v := recover(); v != nil { ... } }()` before calling `next.ServeHTTP`.",
        "Compare the recovered value with `http.ErrAbortHandler` using `==` and `panic(v)` again in that case.",
        "In `chain`, loop from the last middleware to the first: `h = mws[i](h)`.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func serve(h http.Handler) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	return rec
}

func TestRecoverPanic(t *testing.T) {
	boom := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { panic("boom") })
	rec := serve(recoverer(boom))
	if rec.Code != 500 || strings.TrimSpace(rec.Body.String()) != "internal server error" {
		t.Fatalf("got %d %q, want 500 internal server error", rec.Code, rec.Body.String())
	}
}

func TestPassThrough(t *testing.T) {
	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("fine")) })
	rec := serve(recoverer(ok))
	if rec.Code != 200 || rec.Body.String() != "fine" {
		t.Fatalf("got %d %q, want 200 fine", rec.Code, rec.Body.String())
	}
}

func TestAbortRepanics(t *testing.T) {
	abort := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { panic(http.ErrAbortHandler) })
	defer func() {
		if v := recover(); v != http.ErrAbortHandler {
			t.Fatalf("recovered %v, want http.ErrAbortHandler to propagate", v)
		}
	}()
	serve(recoverer(abort))
	t.Fatal("ErrAbortHandler was swallowed")
}

func TestChainOrder(t *testing.T) {
	var order []string
	mw := func(name string) func(http.Handler) http.Handler {
		return func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				order = append(order, name)
				next.ServeHTTP(w, r)
			})
		}
	}
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { order = append(order, "h") })
	serve(chain(h, mw("a"), mw("b"), mw("c")))
	if strings.Join(order, ",") != "a,b,c,h" {
		t.Fatalf("order = %v, want [a b c h]", order)
	}
}
`,
      },
      expectedOutputDescription: 'Panics become 500s, ErrAbortHandler propagates, normal requests pass through, and chain runs middleware in list order.',
    },
  ],
  summary: [
    'Middleware is func(http.Handler) http.Handler; it runs code before and after next.ServeHTTP, or short-circuits.',
    'The outermost wrapper runs first in and last out; use a chain helper to make order explicit.',
    'Pass request-scoped values with context.WithValue and an unexported key type.',
    'Log one structured slog line per request with its request ID.',
    'Recover panics into 500s inside the logger; re-panic http.ErrAbortHandler.',
    'TimeoutHandler (503 on timeout) and CrossOriginProtection (CSRF, Go 1.25+) are ready-made standard middleware.',
  ],
  furtherReading: [
    { title: 'log/slog package documentation', url: 'https://pkg.go.dev/log/slog', kind: 'package' },
    { title: 'net/http: CrossOriginProtection', url: 'https://pkg.go.dev/net/http#CrossOriginProtection', kind: 'package' },
    { title: 'net/http: TimeoutHandler', url: 'https://pkg.go.dev/net/http#TimeoutHandler', kind: 'package' },
    { title: 'Go Concurrency Patterns: Context (Go blog)', url: 'https://go.dev/blog/context', kind: 'blog' },
  ],
  thinking: {
    model:
      'Middleware is an onion: each layer runs code on the way in, hands the request to the next layer, and runs code on the way out. Order is behaviour, so decide the layer order the way you would decide statement order in a function.',
    questions: [
      'Does this concern apply to every request, to a group, or to one route?',
      'Must this layer see the request before others (request ID, recover) or after them?',
      'Does it need to run after the handler (logging status, timing)?',
      'Can it stop the request early, and what does the client see if it does?',
      'What does it add to the context, and who reads it?',
    ],
    approach: [
      'List the cross-cutting concerns you need: ID, recover, logging, timeout, auth, CSRF.',
      'Order them by dependency: anything others rely on (request ID) goes outside; recover must sit inside the logger so the 500 is logged.',
      'Write each one as func(http.Handler) http.Handler and compose them with one explicit chain helper.',
      'For each layer, check every path calls next exactly once or writes a response and returns.',
      'Test the whole chain with a handler that panics and one that is slow.',
    ],
    rulesOfThumb: [
      'One structured access-log line per request, with the request ID, beats scattered prints.',
      'Derive a new request with r.WithContext; never mutate the one you were given.',
      'Use middleware for concerns that are truly cross-cutting; business rules belong in handlers or services.',
    ],
    misconceptions: [
      {
        myth: 'Middleware runs in the order I list it in the chain, top to bottom, and that is it.',
        reality: 'The outermost runs first on the way in and last on the way out, so its after-code sees everything the inner layers did.',
      },
    ],
    models: ['follow-one-request', 'run-it-in-your-head', 'boundaries-and-contracts'],
  },
}
