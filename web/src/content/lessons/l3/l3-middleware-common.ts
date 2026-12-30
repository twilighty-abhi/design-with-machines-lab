import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3b.ts'

export const lesson: Lesson = {
  id: 'l3-middleware-common',
  moduleId: 'l3-m13-middleware',
  title: 'Logging, recovery and request IDs',
  minutes: 14,
  objectives: [
    'Build a request-ID middleware that stores the ID in the request context with an unexported key type',
    'Build an access-log middleware with log/slog that records method, path, status and duration',
    'Build a recovery middleware that turns panics into 500s and re-panics http.ErrAbortHandler',
    'Order the three so each one can see what it needs',
  ],
  skills: ['backend', 'production'],
  intro: md(
    "Three middlewares show up in nearly every Go service. **Request IDs** tag each request with an identifier that appears in every log line and is echoed to the client, so one failing request can be traced across logs and services. **Access logging** records one line per request: method, path, status, duration. **Recovery** catches a panic in a handler and returns a clean `500` instead of a dropped connection.",
    "Each is a dozen lines, and building them yourself shows how the pieces from the last lesson combine: closures for configuration, a `ResponseWriter` wrapper for the status, and the request context for passing values to inner handlers.",
  ),
  analogy: md(
    "A hospital intake desk. Reception (request ID) puts a wristband with a number on every patient. The ward log (logging) writes down each patient's wristband number, what they came in for, and how they left. The crash team (recovery) is on the floor: if something goes badly wrong in a treatment room, they stabilize the patient and report it, instead of the building's fire alarm emptying the whole hospital.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: { routes: ['GET /hello', 'GET /items/{id}'], middleware: ['requestid', 'logging', 'recover'] },
    },
    caption: md(
      "Follow a request through `requestid` → `logging` → `recover` → mux. The request ID header is set on the way in, logging measures the time around everything inside it, and the recoverer's deferred function is armed before the handler runs. The flow is a conceptual model of real `net/http` behavior.",
    ),
  },
  internals: md(
    "### Passing values to inner handlers: the request context",
    "`*http.Request` is effectively immutable once created. To hand a value (like a request ID) to everything downstream, a middleware derives a new context and a shallow copy of the request: `r.WithContext(context.WithValue(r.Context(), key, val))`. Handlers read it with `r.Context().Value(key)`.",
    "The key should be an **unexported type** (`type ctxKey struct{}`), so no other package can collide with it, even by accident. Expose typed accessor functions such as `RequestIDFrom(ctx) string` instead of the key. Plain string keys are flagged by linters (staticcheck SA1029) because two packages can both use `\"id\"`. Context values are for request-scoped data that crosses API boundaries, not for optional function parameters; the context module covers this.",
    "### What net/http already does with panics",
    "If a handler panics, the server recovers it, logs the stack trace to `Server.ErrorLog`, and **closes the connection** (HTTP/1) or resets the stream (HTTP/2). The client gets no status code at all, just a broken connection. A recovery middleware improves on that: it sends a proper `500`, logs with the request ID, and keeps the connection usable.",
    "The documented exception is `http.ErrAbortHandler`: a handler panics with it on purpose to abort a response, and the server suppresses its stack trace. A recoverer should re-panic it.",
    "A recoverer only sees panics on **its own goroutine**. A panic in a goroutine the handler started crashes the whole process; recover must be inside that goroutine.",
    "### Ordering",
    fence(`requestID ─▶ logging ─▶ recoverer ─▶ mux ─▶ handler
  sets ID      reads ID,     turns panic
               times, logs   into 500
               status`, 'text'),
    "Request ID is outermost so every later layer can read it. The recoverer sits just inside logging so the log line shows the resulting 500. (If the recoverer were outside logging, a panic would unwind through logging's after-code and skip the log line, unless logging logs in a `defer`.)",
  ),
  deepDive: md(
    "### Generating IDs",
    "`crypto/rand.Text()` (Go 1.24) returns a random base32 string with at least 128 bits of randomness, which is plenty for request IDs. Accepting an incoming `X-Request-Id` lets IDs flow across services, but treat it as untrusted input: cap its length and character set before logging it.",
    "### A logger per request",
    "Instead of passing the ID to every log call, a middleware can store a child logger in the context: `logger.With(\"request_id\", id)`. Handlers fetch it with an accessor, and every line they log carries the ID automatically. Structured logging with `log/slog` gets its own module later in this level.",
    "### Panics after the response started",
    "If the handler already wrote part of a response before panicking, the recoverer's `http.Error` can't change the status (headers are gone): the client gets a 200 whose body is the partial output with `internal server error` appended, which looks like success. The error log still records the panic, and the access log shows the 200 that was really sent. Recoverers that track whether the response has started (with the status wrapper) can instead re-panic with `http.ErrAbortHandler` in that case, so the server drops the connection and the client sees a failure.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"time"
)

type ctxKey struct{}

// RequestIDFrom returns the ID stored by the requestID middleware.
func RequestIDFrom(ctx context.Context) string {
	id, _ := ctx.Value(ctxKey{}).(string)
	return id
}

func requestID(newID func() string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id := r.Header.Get("X-Request-Id")
			if id == "" {
				id = newID()
			}
			w.Header().Set("X-Request-Id", id)
			ctx := context.WithValue(r.Context(), ctxKey{}, id)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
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

func logging(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			sw := &statusWriter{ResponseWriter: w}
			next.ServeHTTP(sw, r)
			if sw.status == 0 {
				sw.status = http.StatusOK
			}
			log.Info("request",
				"id", RequestIDFrom(r.Context()),
				"method", r.Method,
				"path", r.URL.Path,
				"status", sw.status,
				"dur", time.Since(start).Round(time.Hour), // rounded so the demo output is stable
			)
		})
	}
}

func recoverer(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if v := recover(); v != nil {
					if v == http.ErrAbortHandler {
						panic(v) // let net/http abort the response
					}
					log.Error("panic", "id", RequestIDFrom(r.Context()), "value", fmt.Sprint(v))
					http.Error(w, "internal server error", http.StatusInternalServerError)
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}

func main() {
	// A text logger without timestamps, so the output is deterministic.
	log := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{
		ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey && len(groups) == 0 {
				return slog.Attr{}
			}
			return a
		},
	}))

	mux := http.NewServeMux()
	mux.HandleFunc("GET /hello", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "hello (request %s)\\n", RequestIDFrom(r.Context()))
	})
	mux.HandleFunc("GET /boom", func(w http.ResponseWriter, r *http.Request) {
		var m map[string]int
		m["x"] = 1 // panics: assignment to entry in nil map
	})

	n := 0
	newID := func() string { n++; return fmt.Sprintf("req-%d", n) } // crypto/rand.Text() in production

	// Outermost first: request ID, then logging, then recovery.
	app := requestID(newID)(logging(log)(recoverer(log)(mux)))

	for _, path := range []string{"/hello", "/boom"} {
		rec := httptest.NewRecorder()
		app.ServeHTTP(rec, httptest.NewRequest("GET", path, nil))
		fmt.Printf("-> %d %s %q\\n", rec.Code, rec.Header().Get("X-Request-Id"), rec.Body.String())
	}
}`,
    expectedOutput: `level=INFO msg=request id=req-1 method=GET path=/hello status=200 dur=0s
-> 200 req-1 "hello (request req-1)\\n"
level=ERROR msg=panic id=req-2 value="assignment to entry in nil map"
level=INFO msg=request id=req-2 method=GET path=/boom status=500 dur=0s
-> 500 req-2 "internal server error\\n"`,
  },
  walkthrough: [
    { lines: [13, 19], text: "An unexported, empty struct type as the context key, plus an accessor. The comma-ok type assertion returns `\"\"` when no ID was stored." },
    { lines: [21, 33], text: "`requestID` reuses an incoming `X-Request-Id` or generates one, echoes it in the response header, and passes a request carrying a derived context to `next`." },
    { lines: [35, 52], text: "The status-capturing wrapper from the previous lesson." },
    { lines: [54, 72], text: "`logging` times the inner chain and writes one structured line with the request ID, method, path, status and duration. The duration is rounded only to keep this demo's output stable." },
    { lines: [74, 89], text: "`recoverer` arms a deferred `recover` before calling `next`. A panic becomes an error log with the request ID and a 500. `http.ErrAbortHandler` is re-panicked so the server can abort the response as intended." },
    { lines: [92, 100], text: "An `slog` text handler writing to stdout, with `ReplaceAttr` dropping the timestamp so the output is repeatable." },
    { lines: [102, 112], text: "Two routes: one normal, one with a real runtime panic (writing to a nil map). The ID generator is a counter here; use `crypto/rand.Text()` in production." },
    { lines: [114, 121], text: "The chain is built once. `/hello` logs a 200; `/boom` logs the panic, then the access line with status 500, and the client gets a clean 500 carrying the same request ID." },
  ],
  mistakes: [
    {
      title: 'Using a string as a context key',
      wrong: `ctx := context.WithValue(r.Context(), "requestID", id)`,
      right: `type ctxKey struct{}

ctx := context.WithValue(r.Context(), ctxKey{}, id)`,
      explanation: "Any package can use the string `\"requestID\"`, so values can be overwritten or read by accident. A key of an unexported type is unique to your package. `context.WithValue`'s documentation says keys should not be of built-in types, and linters flag it.",
    },
    {
      title: 'Modifying the request instead of deriving a new one',
      wrong: `ctx := context.WithValue(r.Context(), ctxKey{}, id)
next.ServeHTTP(w, r) // ctx is never used`,
      right: `ctx := context.WithValue(r.Context(), ctxKey{}, id)
next.ServeHTTP(w, r.WithContext(ctx))`,
      explanation: "`WithValue` returns a new context; it doesn't modify the request's. You have to pass the request copy from `r.WithContext(ctx)` down the chain, or inner handlers see no ID. Go reports this one as `declared and not used: ctx`, but the subtler variant (assigning to a variable that is used elsewhere) compiles silently.",
    },
    {
      title: 'Swallowing http.ErrAbortHandler',
      wrong: `defer func() {
	if v := recover(); v != nil {
		http.Error(w, "internal error", 500)
	}
}()`,
      right: `defer func() {
	if v := recover(); v != nil {
		if v == http.ErrAbortHandler {
			panic(v)
		}
		http.Error(w, "internal error", 500)
	}
}()`,
      explanation: "Handlers (and `httputil.ReverseProxy`) panic with `http.ErrAbortHandler` to abort a response mid-stream. Converting that into a 500 corrupts the half-written response and logs a spurious error.",
    },
    {
      title: 'Expecting the recoverer to catch panics in spawned goroutines',
      wrong: `func handler(w http.ResponseWriter, r *http.Request) {
	go sendEmail(r) // panics → whole process exits
}`,
      right: `go func() {
	defer func() {
		if v := recover(); v != nil {
			log.Printf("sendEmail panic: %v", v)
		}
	}()
	sendEmail(data)
}()`,
      explanation: "`recover` only works in the panicking goroutine. An unrecovered panic in any goroutine terminates the program, middleware or not.",
    },
  ],
  bestPractices: [
    "Use an unexported key type and exported typed accessors for every context value you add.",
    "Echo the request ID in a response header and include it in every log line and error report.",
    "Chain as request ID → logging → recovery → routes, so the log sees the ID and the final status.",
    "Re-panic `http.ErrAbortHandler`; recover in every goroutine you start from a handler.",
    "Log structured fields (`slog`) instead of formatted strings, so logs can be filtered by status, path or ID.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Without any recovery middleware, a handler panics on an HTTP/1.1 connection. What does the client see?',
      options: [
        'A 500 Internal Server Error',
        'The connection is closed with no response; the server logs the stack trace and keeps running',
        'The whole server process exits',
        'A 200 with an empty body',
      ],
      answer: 1,
      explanation: "`net/http` recovers handler panics on the connection goroutine, logs them to `ErrorLog`, and closes the connection. The process survives, but the client gets no status code. A recovery middleware turns this into a proper 500.",
    },
    {
      kind: 'findbug',
      prompt: 'Handlers always see an empty request ID. Click the bug.',
      code: `func requestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := rand.Text()
		w.Header().Set("X-Request-Id", id)
		r.Context().Done()
		ctx := context.WithValue(r.Context(), ctxKey{}, id)
		_ = ctx
		next.ServeHTTP(w, r)
	})
}`,
      bugLines: [8],
      explanation: "The derived context is thrown away: `next` receives the original `r`. Pass `r.WithContext(ctx)`. (Line 5 is pointless but harmless: `Done()` just returns a channel.)",
    },
    {
      kind: 'mcq',
      prompt: 'Why should a context key be a value of an unexported type like `type ctxKey struct{}`?',
      options: [
        'Because context.WithValue only accepts struct keys',
        'So no other package can create an equal key and collide with or read your value',
        'Because it uses less memory than a string',
        'Because unexported types are faster to compare',
      ],
      answer: 1,
      explanation: "Context lookup compares keys with `==`, which includes the type. Only your package can construct a `ctxKey`, so the key is collision-proof.",
    },
  ],
  exercises: [
    {
      id: 'l3-middleware-common-ex1',
      title: 'Request IDs and panic recovery',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the two middlewares:",
        "- `RequestID(newID)`: use the incoming `X-Request-Id` header if present, otherwise call `newID()`. Set the ID as the `X-Request-Id` response header and store it in the request context so `RequestIDFrom(r.Context())` returns it in inner handlers. Don't call `newID` when the client supplied an ID.\n- `Recoverer(onPanic)`: if the inner handler panics, call `onPanic(v)` with the panic value and reply `500` with the body `internal server error`. If the value is `http.ErrAbortHandler`, re-panic it without calling `onPanic`.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
	"net/http"
)

type ctxKey struct{}

// RequestIDFrom returns the request ID stored in ctx, or "".
func RequestIDFrom(ctx context.Context) string {
	id, _ := ctx.Value(ctxKey{}).(string)
	return id
}

// RequestID reuses an incoming X-Request-Id header or generates one with newID,
// echoes it in the response header and stores it in the request context.
func RequestID(newID func() string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			// TODO
			next.ServeHTTP(w, r)
		})
	}
}

// Recoverer turns a panic into a 500 response and reports it via onPanic.
// http.ErrAbortHandler must be re-panicked.
func Recoverer(onPanic func(v any)) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			// TODO: defer a recover
			next.ServeHTTP(w, r)
		})
	}
}

func main() { fmt.Println("see the tests") }`,
      solution: `package main

import (
	"context"
	"fmt"
	"net/http"
)

type ctxKey struct{}

// RequestIDFrom returns the request ID stored in ctx, or "".
func RequestIDFrom(ctx context.Context) string {
	id, _ := ctx.Value(ctxKey{}).(string)
	return id
}

// RequestID reuses an incoming X-Request-Id header or generates one with newID,
// echoes it in the response header and stores it in the request context.
func RequestID(newID func() string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id := r.Header.Get("X-Request-Id")
			if id == "" {
				id = newID()
			}
			w.Header().Set("X-Request-Id", id)
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, id)))
		})
	}
}

// Recoverer turns a panic into a 500 response and reports it via onPanic.
// http.ErrAbortHandler must be re-panicked.
func Recoverer(onPanic func(v any)) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				v := recover()
				if v == nil {
					return
				}
				if v == http.ErrAbortHandler {
					panic(v)
				}
				onPanic(v)
				http.Error(w, "internal server error", http.StatusInternalServerError)
			}()
			next.ServeHTTP(w, r)
		})
	}
}

func main() { fmt.Println("see the tests") }`,
      hints: [
        "RequestID: `id := r.Header.Get(\"X-Request-Id\")`; generate only if it's empty. Set the response header before calling `next`.",
        "Pass `r.WithContext(context.WithValue(r.Context(), ctxKey{}, id))` to `next`, not `r`.",
        "Recoverer: `defer func() { v := recover(); ... }()` before `next.ServeHTTP`. Compare `v == http.ErrAbortHandler` and `panic(v)` for it.",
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

func TestRequestIDGenerated(t *testing.T) {
	var seen string
	h := RequestID(func() string { return "gen-1" })(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen = RequestIDFrom(r.Context())
	}))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	if seen != "gen-1" {
		t.Errorf("handler saw request ID %q, want gen-1", seen)
	}
	if got := rec.Result().Header.Get("X-Request-Id"); got != "gen-1" {
		t.Errorf("response X-Request-Id = %q, want gen-1", got)
	}
}

func TestRequestIDPropagated(t *testing.T) {
	var seen string
	h := RequestID(func() string { t.Error("newID called although the client sent an ID"); return "" })(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { seen = RequestIDFrom(r.Context()) }))
	req := httptest.NewRequest("GET", "/", nil)
	req.Header.Set("X-Request-Id", "from-client")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if seen != "from-client" || rec.Result().Header.Get("X-Request-Id") != "from-client" {
		t.Errorf("seen %q, header %q; want from-client for both", seen, rec.Result().Header.Get("X-Request-Id"))
	}
}

func TestRequestIDFromEmpty(t *testing.T) {
	if got := RequestIDFrom(httptest.NewRequest("GET", "/", nil).Context()); got != "" {
		t.Errorf("RequestIDFrom(plain ctx) = %q, want empty", got)
	}
}

func TestRecoverer(t *testing.T) {
	var reported any
	h := Recoverer(func(v any) { reported = v })(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		panic("kaboom")
	}))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	if rec.Code != http.StatusInternalServerError {
		t.Errorf("status %d, want 500", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "internal server error") {
		t.Errorf("body %q", rec.Body.String())
	}
	if reported != "kaboom" {
		t.Errorf("onPanic got %v, want kaboom", reported)
	}
}

func TestRecovererPassThrough(t *testing.T) {
	called := false
	h := Recoverer(func(any) { called = true })(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusAccepted)
	}))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	if rec.Code != http.StatusAccepted || called {
		t.Errorf("status %d, onPanic called %v; want 202 and false", rec.Code, called)
	}
}

func TestRecovererAbort(t *testing.T) {
	h := Recoverer(func(any) { t.Error("onPanic must not be called for ErrAbortHandler") })(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { panic(http.ErrAbortHandler) }))
	defer func() {
		if v := recover(); v != http.ErrAbortHandler {
			t.Errorf("recovered %v, want http.ErrAbortHandler re-panicked", v)
		}
	}()
	h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/", nil))
}`,
      },
      expectedOutputDescription: 'All six tests pass.',
    },
  ],
  summary: [
    'Request IDs: reuse or generate, echo in a header, store in the context under an unexported key type with a typed accessor.',
    'Access logging wraps the writer to capture the status and logs method, path, status, duration and ID with slog.',
    'net/http survives handler panics but drops the connection; a recoverer returns a 500 and logs with context.',
    'Re-panic http.ErrAbortHandler, and remember recover only covers the current goroutine.',
    'Order: request ID → logging → recovery → routes.',
  ],
  furtherReading: [
    { title: 'net/http: Handler (panic behavior)', url: 'https://pkg.go.dev/net/http#Handler', kind: 'package', note: 'Documents how the server recovers panics and ErrAbortHandler.' },
    { title: 'context.WithValue', url: 'https://pkg.go.dev/context#WithValue', kind: 'package', note: 'Guidance on key types.' },
    { title: 'Package log/slog', url: 'https://pkg.go.dev/log/slog', kind: 'package' },
    { title: 'crypto/rand.Text', url: 'https://pkg.go.dev/crypto/rand#Text', kind: 'package' },
  ],
  glossary: ['middleware', 'context', 'slog', 'request-context', 'recover', 'panic'],
  thinking: {
    model:
      'Three layers, three jobs: the request ID labels the request so every log line can be joined up, the logger measures it on the way out, and the recoverer catches it if it falls. Order matters because each layer can only use what the layers outside it have already set up.',
    questions: [
      'Does every log line for this request carry the same ID?',
      'Does the logger see the final status, including the 500 written after a recovered panic?',
      'What should a client see when a handler panics, and what should operators see?',
      'Could a panic happen in a goroutine the recoverer does not cover?',
      'Is an incoming ID header trusted, and is its length bounded?',
    ],
    approach: [
      'Accept or generate an ID, store it in the context under an unexported key type, and echo it in a response header.',
      'Wrap the writer in the logging layer to capture status and duration; log one structured line per request.',
      'Inside the logger, recover panics, log the stack with the request ID, and write a 500 if nothing was written yet.',
      'Re-panic `http.ErrAbortHandler` so deliberate aborts still abort.',
      'Test with three handlers: one that panics, one that writes 404, one that writes nothing.',
    ],
    rulesOfThumb: [
      'Order: request ID, then logging, then recovery, then routes.',
      'Context keys are unexported types with a typed accessor, never a bare string.',
      'Validate incoming request IDs (length, allowed characters) before logging or echoing them.',
      'Every goroutine a handler starts needs its own `recover` if it can panic.',
    ],
    misconceptions: [
      {
        myth: 'A recovery middleware protects the whole process.',
        reality: '`recover` only works in the goroutine that panicked. A panic in a goroutine the handler started still crashes the program.',
      },
    ],
    models: ['follow-one-request', 'what-if-it-fails', 'one-owner-per-resource'],
  },
}
