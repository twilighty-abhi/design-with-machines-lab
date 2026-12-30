import type { Lesson } from '../../../types/content.ts'
import { fence, go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-middleware-response-wrapping',
  moduleId: 'l5-m07-middleware',
  title: 'Capturing status and size',
  minutes: 12,
  glossary: ['middleware', 'embedding', 'response-controller', 'type-assertion'],
  objectives: [
    'Wrap http.ResponseWriter to record the status code and bytes written',
    'Handle the implicit 200 and repeated WriteHeader calls correctly',
    'Keep optional capabilities (Flush, deadlines, Hijack) working with an Unwrap method',
    'Know when a library such as httpsnoop is worth it',
  ],
  skills: ['backend', 'production'],
  intro: md(
    "An access log without the status code is half useful: you want `GET /users/7 404 53B 1.2ms`. But middleware can't ask the ResponseWriter which status was sent; the interface only lets you *write* one. The standard trick is to wrap the ResponseWriter in your own type that records what passes through it, and hand that wrapper to the inner handler.",
    "Wrapping looks trivial and has two classic bugs: forgetting that a handler may never call `WriteHeader` (an implicit 200), and hiding optional interfaces such as flushing, which breaks streaming endpoints. Go 1.20's `http.ResponseController` plus an `Unwrap` method fixes the second one cleanly.",
  ),
  analogy: md(
    "A wrapped ResponseWriter is a mail clerk who forwards every outgoing letter but writes the postage class and weight in a ledger first. The clerk must forward everything faithfully, including special services like \"express\" (flush). If the clerk doesn't know how to do express, they must at least point the sender to the real post office counter behind them, which is what `Unwrap` does.",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /users/{id}', 'POST /users'],
        middleware: ['logging', 'recover'],
        withDB: true,
      },
    },
    caption: md(
      "Watch the `logging` layer on the way out: its after-code runs once the inner handler has returned, which is when a wrapper has seen the final status and byte count. Request a missing user to see a 404 flow back through the same layers.",
    ),
  },
  internals: md(
    "### The wrapper",
    fence(`type statusWriter struct {
	http.ResponseWriter       // embedded: Header, Write, WriteHeader pass through
	status      int
	bytes       int
	wroteHeader bool
}`),
    "Override `WriteHeader` to remember the **first** status, and `Write` to count bytes and record an implicit 200 when the header hasn't been written yet. Everything else (`Header()`) is promoted from the embedded writer.",
    "### Why embedding hides capabilities",
    "The concrete writer the server passes in also has methods like `Flush`, `Hijack` and `ReadFrom`. Embedding the **interface** `http.ResponseWriter` promotes only the interface's three methods, so your wrapper has no `Flush`. Before Go 1.20 people wrote combinatorial wrapper types for every subset of optional interfaces, or used `github.com/felixge/httpsnoop`.",
    "### Unwrap + ResponseController",
    "`http.NewResponseController(w)` looks for `Flush`/`FlushError`, `Hijack`, `SetReadDeadline`, `SetWriteDeadline` and `EnableFullDuplex` on `w`, and if missing, calls `w.Unwrap()` and tries again. So a wrapper needs just one extra method:",
    fence(`func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }`),
    "Handlers that use `ResponseController` then work through any number of well-behaved wrappers. Handlers that still use `w.(http.Flusher)` don't see through `Unwrap`; that's one more reason to migrate them.",
    "### Status 0 and 1xx",
    "If the handler writes nothing at all, the server sends 200 with an empty body after `ServeHTTP` returns, so a wrapper whose status is still 0 should log 200. Informational 1xx statuses (such as 103 Early Hints) can be written before the final one; a precise wrapper ignores them when recording the final status.",
  ),
  deepDive: md(
    "### httpsnoop",
    "`github.com/felixge/httpsnoop` generates wrappers that preserve every combination of optional interfaces and exposes `httpsnoop.CaptureMetrics(h, w, r)` returning code, bytes and duration. It predates `ResponseController`; with modern handlers an `Unwrap` method usually suffices, but httpsnoop is still a solid choice if you must support older code that type-asserts `http.Flusher` or `http.Hijacker`.",
    "### io.ReaderFrom",
    "The server's writer implements `io.ReaderFrom`, which lets `io.Copy` from a file use `sendfile`. A wrapper hides it, so `io.Copy` falls back to a normal read/write loop through your `Write` (still correct, a bit slower for large static files). Static file servers are often left outside the logging wrapper or served by a CDN.",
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

type statusWriter struct {
	http.ResponseWriter
	status      int
	bytes       int
	wroteHeader bool
}

func (w *statusWriter) WriteHeader(code int) {
	if !w.wroteHeader {
		w.status, w.wroteHeader = code, true
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusWriter) Write(b []byte) (int, error) {
	if !w.wroteHeader {
		w.WriteHeader(http.StatusOK) // the implicit 200
	}
	n, err := w.ResponseWriter.Write(b)
	w.bytes += n
	return n, err
}

// Unwrap lets http.ResponseController reach Flush, deadlines, etc.
func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func accessLog(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sw := &statusWriter{ResponseWriter: w}
		next.ServeHTTP(sw, r)
		if sw.status == 0 {
			sw.status = http.StatusOK // handler wrote nothing
		}
		fmt.Printf("log: %s %s %d %dB\n", r.Method, r.URL.Path, sw.status, sw.bytes)
	})
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /hello", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "hello")
	})
	mux.HandleFunc("GET /empty", func(w http.ResponseWriter, r *http.Request) {})
	mux.HandleFunc("GET /stream", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "data: 1\n\n")
		err := http.NewResponseController(w).Flush()
		fmt.Println("flush through wrapper:", err)
	})

	h := accessLog(mux)
	for _, p := range []string{"/hello", "/missing", "/empty", "/stream"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("GET", p, nil))
		if p == "/stream" {
			fmt.Println("recorder flushed:", rec.Flushed)
		}
	}
}
`,
    expectedOutput: `log: GET /hello 200 5B
log: GET /missing 404 19B
log: GET /empty 200 0B
flush through wrapper: <nil>
log: GET /stream 200 9B
recorder flushed: true`,
  },
  walkthrough: [
    { lines: [9, 14], text: "The wrapper embeds the interface, so `Header()` and anything we don't override pass straight through." },
    { lines: [16, 21], text: "Record only the **first** status: the server ignores later `WriteHeader` calls, so the log must too. Always forward the call." },
    { lines: [23, 30], text: "A handler that calls `Write` without `WriteHeader` gets an implicit 200; the wrapper records it before forwarding, then counts the bytes actually written." },
    { lines: [32, 33], text: "`Unwrap` is the escape hatch for optional capabilities: `ResponseController` follows it to reach the recorder's `Flush`." },
    { lines: [35, 44], text: "The middleware creates one wrapper per request, passes it **down** instead of `w`, and logs after `next` returns. A status still at 0 means nothing was written, and the server sends 200." },
    { lines: [46, 56], text: "Three handler styles: implicit 200 with a body, no output at all, and a streaming handler that flushes through `ResponseController`." },
    { lines: [58, 65], text: "The mux's own 404 is captured too (19 bytes: `404 page not found\\n`), because the wrapper sits outside the mux. The flush reached the underlying recorder via `Unwrap`." },
  ],
  mistakes: [
    {
      title: 'Only recording status in WriteHeader',
      wrong: go`
func (w *statusWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}
// no Write override: handlers that only call Write log status 0`,
      right: go`
func (w *statusWriter) Write(b []byte) (int, error) {
	if !w.wroteHeader {
		w.WriteHeader(http.StatusOK)
	}
	n, err := w.ResponseWriter.Write(b)
	w.bytes += n
	return n, err
}`,
      explanation: "Most successful handlers never call `WriteHeader`; the first `Write` implies 200 inside the *real* writer, bypassing your override. Without a `Write` override your logs show status 0 for most successes.",
    },
    {
      title: 'Hiding Flush from streaming handlers',
      wrong: go`
type statusWriter struct {
	http.ResponseWriter
	status int
}
// no Unwrap: ResponseController.Flush returns ErrNotSupported`,
      right: go`
func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }`,
      explanation: "The embedded interface exposes only `Header`, `Write` and `WriteHeader`. SSE and download endpoints behind the logger stop streaming (or fail outright). Adding `Unwrap` restores every capability for handlers using `http.NewResponseController`.",
    },
    {
      title: 'Overwriting the status on repeated WriteHeader',
      wrong: go`
func (w *statusWriter) WriteHeader(code int) {
	w.status = code // a buggy second call changes the logged status
	w.ResponseWriter.WriteHeader(code)
}`,
      right: go`
func (w *statusWriter) WriteHeader(code int) {
	if !w.wroteHeader {
		w.status, w.wroteHeader = code, true
	}
	w.ResponseWriter.WriteHeader(code)
}`,
      explanation: "The client received the first status; later calls are ignored (and logged as superfluous). If your wrapper records the last one, your logs disagree with what clients saw, which is very confusing during an incident.",
    },
  ],
  bestPractices: [
    "Wrap ResponseWriter in middleware with a pointer type that overrides `WriteHeader` and `Write`.",
    "Record the first status and count bytes from the inner `Write`'s return value.",
    "Always add `Unwrap() http.ResponseWriter` to wrappers.",
    "Use `http.NewResponseController` in handlers instead of type-asserting optional interfaces.",
    "Treat a status of 0 after `ServeHTTP` as 200 with an empty body.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A logging wrapper embeds `http.ResponseWriter` and overrides only `WriteHeader`. What status does it log for a handler that only calls `fmt.Fprint(w, "ok")`?',
      options: ['200', '0 (never recorded)', '204', 'It panics'],
      answer: 1,
      explanation: "`Fprint` calls the wrapper's promoted `Write`, which goes to the real writer, and the real writer sends the implicit 200 internally. The wrapper's `WriteHeader` is never called, so its field stays 0.",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: go`
package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
)

type plain struct{ http.ResponseWriter }

type unwrapping struct{ http.ResponseWriter }

func (u unwrapping) Unwrap() http.ResponseWriter { return u.ResponseWriter }

func main() {
	rec := httptest.NewRecorder()
	_, isFlusher := any(plain{rec}).(http.Flusher)
	err1 := http.NewResponseController(plain{rec}).Flush()
	err2 := http.NewResponseController(unwrapping{rec}).Flush()
	fmt.Println(isFlusher, errors.Is(err1, http.ErrNotSupported), err2)
}
`,
      answer: `false true <nil>`,
      explanation: "Embedding the interface hides the recorder's `Flush`, so the type assertion fails and `ResponseController` can't find it. With `Unwrap`, the controller reaches the recorder and flushing succeeds.",
    },
    {
      kind: 'findbug',
      prompt: 'The access log always shows status 0 and 0 bytes. Click the buggy line.',
      code: go`
func accessLog(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sw := &statusWriter{ResponseWriter: w}
		start := time.Now()
		next.ServeHTTP(w, r)
		slog.Info("req", "path", r.URL.Path, "status", sw.status,
			"bytes", sw.bytes, "dur", time.Since(start))
	})
}`,
      bugLines: [5],
      explanation: "The wrapper is created but the original `w` is passed to `next`, so nothing ever goes through `sw`. Pass `sw` instead.",
    },
  ],
  exercises: [
    {
      id: 'l5-middleware-response-wrapping-ex1',
      title: 'A complete status-capturing writer',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Finish `statusWriter` so that:",
        "- `Status()` returns the **first** status written, `200` if the handler only called `Write`, and `200` if nothing was written at all;\n- `Bytes()` returns the number of body bytes written;\n- `http.NewResponseController(sw).Flush()` reaches the underlying writer (add `Unwrap`).",
        "All calls must still be forwarded to the wrapped writer.",
      ),
      starter: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

type statusWriter struct {
	http.ResponseWriter
	status int
	bytes  int
}

// TODO: override WriteHeader and Write, add Unwrap.

func (w *statusWriter) Status() int { return w.status }
func (w *statusWriter) Bytes() int  { return w.bytes }

func main() {
	sw := &statusWriter{ResponseWriter: httptest.NewRecorder()}
	fmt.Fprint(sw, "hello")
	fmt.Println(sw.Status(), sw.Bytes())
}
`,
      solution: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
)

type statusWriter struct {
	http.ResponseWriter
	status int
	bytes  int
}

func (w *statusWriter) WriteHeader(code int) {
	if w.status == 0 {
		w.status = code
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusWriter) Write(b []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	n, err := w.ResponseWriter.Write(b)
	w.bytes += n
	return n, err
}

func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func (w *statusWriter) Status() int {
	if w.status == 0 {
		return http.StatusOK
	}
	return w.status
}
func (w *statusWriter) Bytes() int { return w.bytes }

func main() {
	sw := &statusWriter{ResponseWriter: httptest.NewRecorder()}
	fmt.Fprint(sw, "hello")
	fmt.Println(sw.Status(), sw.Bytes())
}
`,
      hints: [
        "In `WriteHeader`, record `code` only if no status has been recorded yet; always forward the call.",
        "In `Write`, set the status to 200 if it's still 0, forward, and add the returned `n` to `bytes`.",
        "`Status()` should map a still-zero status to 200. `Unwrap` returns the embedded writer.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestImplicit200(t *testing.T) {
	rec := httptest.NewRecorder()
	sw := &statusWriter{ResponseWriter: rec}
	fmt.Fprint(sw, "hello")
	if sw.Status() != 200 || sw.Bytes() != 5 || rec.Body.String() != "hello" {
		t.Fatalf("got status %d bytes %d body %q", sw.Status(), sw.Bytes(), rec.Body.String())
	}
}

func TestFirstStatusWins(t *testing.T) {
	rec := httptest.NewRecorder()
	sw := &statusWriter{ResponseWriter: rec}
	sw.WriteHeader(404)
	sw.WriteHeader(500)
	sw.Write([]byte("nope"))
	if sw.Status() != 404 || rec.Code != 404 || sw.Bytes() != 4 {
		t.Fatalf("got status %d (recorder %d) bytes %d, want 404 404 4", sw.Status(), rec.Code, sw.Bytes())
	}
}

func TestNothingWritten(t *testing.T) {
	sw := &statusWriter{ResponseWriter: httptest.NewRecorder()}
	if sw.Status() != 200 || sw.Bytes() != 0 {
		t.Fatalf("empty response: status %d bytes %d, want 200 0", sw.Status(), sw.Bytes())
	}
}

func TestFlushThroughUnwrap(t *testing.T) {
	rec := httptest.NewRecorder()
	sw := &statusWriter{ResponseWriter: rec}
	if err := http.NewResponseController(sw).Flush(); err != nil {
		t.Fatalf("Flush through wrapper: %v (add Unwrap)", err)
	}
	if !rec.Flushed {
		t.Fatal("underlying recorder was not flushed")
	}
}
`,
      },
      expectedOutputDescription: 'Implicit and explicit statuses are captured correctly, bytes are counted, and Flush passes through the wrapper.',
    },
  ],
  summary: [
    'Middleware learns the response status and size by wrapping ResponseWriter.',
    'Override both WriteHeader (first status wins) and Write (implicit 200, byte count).',
    'Embedding the interface hides optional methods like Flush; add Unwrap so ResponseController can reach them.',
    'Prefer http.NewResponseController in handlers over type assertions to http.Flusher.',
    'httpsnoop remains an option when legacy handlers type-assert optional interfaces.',
  ],
  furtherReading: [
    { title: 'net/http: NewResponseController', url: 'https://pkg.go.dev/net/http#NewResponseController', kind: 'package' },
    { title: 'Go 1.20 release notes: ResponseController', url: 'https://go.dev/doc/go1.20#http_responsecontroller', kind: 'official' },
    { title: 'httpsnoop', url: 'https://github.com/felixge/httpsnoop', kind: 'repo' },
  ],
  thinking: {
    model:
      'ResponseWriter is an interface with hidden extras (Flush, deadlines, Hijack) that some concrete writers also have. Wrapping it to observe the response is easy; wrapping it without hiding those extras from the handler is the real job.',
    questions: [
      'What do I need to observe: status, byte count, timing, or the body itself?',
      'What status does the response have if the handler never calls WriteHeader?',
      'Which optional capabilities do handlers behind me rely on (Flush for streams, Hijack for WebSockets)?',
      'Will ResponseController find them through my wrapper?',
    ],
    approach: [
      'Override WriteHeader to record only the first status, and Write to default to 200 and count bytes.',
      'Add an Unwrap method returning the inner writer.',
      'Run a streaming handler and a WebSocket upgrade behind the wrapper to prove the extras still work.',
      'If old code type-asserts http.Flusher directly, decide whether to fix that code or use a library like httpsnoop.',
    ],
    rulesOfThumb: [
      'Record, do not change: an observing wrapper should pass every call straight through.',
      'Handlers should use http.NewResponseController instead of type assertions; that is what makes Unwrap enough.',
      'Never buffer the whole body in a logging wrapper unless you have bounded its size.',
    ],
    misconceptions: [
      {
        myth: 'Embedding http.ResponseWriter in my struct keeps all its methods.',
        reality: 'Embedding an interface only promotes that interface\'s methods; Flush and Hijack from the concrete type disappear.',
      },
    ],
    models: ['small-interfaces', 'boundaries-and-contracts', 'run-it-in-your-head'],
  },
}
