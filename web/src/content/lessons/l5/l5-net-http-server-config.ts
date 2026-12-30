import type { Lesson } from '../../../types/content.ts'
import { go, md } from './md-l5a.ts'

export const lesson: Lesson = {
  id: 'l5-net-http-server-config',
  moduleId: 'l5-m03-net-http',
  title: 'Configuring http.Server',
  minutes: 14,
  glossary: ['slowloris', 'graceful-shutdown', 'sd-timeout', 'net-http', 'response-controller'],
  objectives: [
    'Explain why http.ListenAndServe with no timeouts is unsafe on the public internet',
    'Choose values for ReadHeaderTimeout, ReadTimeout, WriteTimeout and IdleTimeout',
    'Limit header size with MaxHeaderBytes and body size per handler',
    'Build an explicit *http.Server and handle the error from ListenAndServe correctly',
  ],
  skills: ['backend', 'production'],
  intro: md(
    "`http.ListenAndServe(\":8080\", mux)` is perfect for a tutorial and wrong for production. It builds a zero-value `http.Server`, and the zero value has **no timeouts at all**. A client can open a connection and send one header byte every few seconds, forever. Thousands of such clients (a *slowloris* attack) tie up a goroutine, a file descriptor and buffers each, until the server runs out of one of them.",
    "The fix is to construct the server yourself and set its timeouts. It's ten lines, and it's the first thing to check in any Go service review.",
  ),
  analogy: md(
    "A server without timeouts is a shop that lets every customer stand at the counter as long as they like, even if they say one word a minute. `ReadHeaderTimeout` is \"you have 5 seconds to say what you want\"; `WriteTimeout` is \"we'll spend at most 30 seconds serving you\"; `IdleTimeout` is \"if you don't order again within 2 minutes, please free the counter\".",
  ),
  visual: {
    spec: {
      kind: 'http',
      props: {
        routes: ['GET /health', 'GET /users/{id}'],
        middleware: ['logging', 'recover'],
        withDB: true,
      },
    },
    caption: md(
      "Step through a request and note where each timeout applies: `ReadHeaderTimeout` covers reading the request line and headers; `ReadTimeout` runs until the body is read; `WriteTimeout` runs until the response is written (it's reset when the next request's headers have been read); `IdleTimeout` covers the gap between requests on a keep-alive connection.",
    ),
  },
  internals: md(
    "### The timeouts (from the http.Server docs)",
    "- **ReadHeaderTimeout**: time allowed to read the request headers. After headers are read, the connection's read deadline is reset and the handler decides what's too slow for the body. *If zero, the value of ReadTimeout is used.* This is the one that stops slowloris.\n- **ReadTimeout**: maximum time to read the **entire** request, including the body. A global value is awkward for upload endpoints, which is why the docs say most users prefer ReadHeaderTimeout. It's valid to set both.\n- **WriteTimeout**: maximum time before timing out writes of the response; reset whenever a new request's header is read. It effectively bounds handler time + writing. It doesn't stop your handler: the handler keeps running, and its writes fail.\n- **IdleTimeout**: how long a keep-alive connection may wait for its next request. *If zero, the value of ReadTimeout is used*; if both are zero, idle connections never time out.\n- A zero or negative value means **no timeout** for ReadTimeout and WriteTimeout.",
    "### Size limits",
    "`MaxHeaderBytes` bounds the request line plus headers; if zero, `http.DefaultMaxHeaderBytes` (1 MB) is used. Go 1.27 adds `MaxHeaderValueCount` (default `DefaultMaxHeaderValueCount`) to cap the number of header values. Neither limits the **body**: wrap bodies with `http.MaxBytesReader` (m05) or the whole handler with `http.MaxBytesHandler`.",
    "### ListenAndServe always returns an error",
    "`ListenAndServe` blocks until the server stops and always returns a non-nil error. After `Shutdown` or `Close` it returns `http.ErrServerClosed`, which is the normal case, not a failure. Graceful shutdown with `Shutdown(ctx)` is covered in the operations modules.",
    "### Per-request deadlines",
    "Since Go 1.20, `http.NewResponseController(w).SetReadDeadline` and `SetWriteDeadline` let one handler extend or tighten the deadlines for its own connection, for example to allow a slow upload or a long stream while the server-wide values stay strict. Request-scoped work should also respect `r.Context()`, which is canceled when the client disconnects.",
  ),
  deepDive: md(
    "### Choosing numbers",
    "There's no universal answer, but a common starting point for a JSON API behind a load balancer: `ReadHeaderTimeout` 5s, `ReadTimeout` 10–15s, `WriteTimeout` 15–30s (longer than your slowest legitimate handler), `IdleTimeout` 60–120s. Set the proxy's own idle timeout **shorter** than the Go server's `IdleTimeout`, or the proxy may send a request on a connection that Go is just closing, which shows up as sporadic 502s.",
    "### What a timeout looks like to the client",
    "When `WriteTimeout` fires, Go doesn't send a 503; the write fails and the connection is closed, so the client sees an empty reply or a reset. If you want a clean 503 with a message for slow handlers, use `http.TimeoutHandler` (m07) with a duration shorter than `WriteTimeout`.",
    "### ErrorLog",
    "`Server.ErrorLog` is a `*log.Logger` for accept errors, handler panics and TLS handshake errors. To route it into structured logging use `slog.NewLogLogger(handler, slog.LevelError)`.",
  ),
  example: {
    runnable: false,
    notRunnableReason: 'Opens a real TCP listener and serves until stopped; the sandbox has no network.',
    code: go`
package main

import (
	"errors"
	"fmt"
	"log"
	"net/http"
	"time"
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintln(w, "ok")
	})

	srv := &http.Server{
		Addr:    ":8080",
		Handler: mux,

		ReadHeaderTimeout: 5 * time.Second,   // stop slowloris
		ReadTimeout:       15 * time.Second,  // whole request, including body
		WriteTimeout:      30 * time.Second,  // handler + writing the response
		IdleTimeout:       120 * time.Second, // keep-alive wait between requests
		MaxHeaderBytes:    64 << 10,          // 64 KiB of request line + headers
	}

	log.Printf("listening on %s", srv.Addr)
	err := srv.ListenAndServe()
	if err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatalf("server failed: %v", err)
	}
}
`,
  },
  walkthrough: [
    { lines: [12, 15], text: "Routes are registered on our own `ServeMux`, not on `http.DefaultServeMux`, so no package we import can silently add handlers (such as `net/http/pprof`'s debug endpoints) to the public server." },
    { lines: [17, 19], text: "An explicit `*http.Server`. `Addr` and `Handler` are what `http.ListenAndServe` would set; everything below is what it leaves at zero." },
    { lines: [21, 25], text: "The timeouts and header limit. With these set, a client that trickles headers is cut off after 5 seconds, and idle keep-alive connections are reclaimed after 2 minutes." },
    { lines: [27, 31], text: "`ListenAndServe` blocks. It always returns an error; `http.ErrServerClosed` means a deliberate `Shutdown`/`Close`, so only other errors (port in use, permission denied) are fatal." },
  ],
  mistakes: [
    {
      title: 'Using the package-level ListenAndServe in production',
      wrong: go`
log.Fatal(http.ListenAndServe(":8080", mux))`,
      right: go`
srv := &http.Server{
	Addr:              ":8080",
	Handler:           mux,
	ReadHeaderTimeout: 5 * time.Second,
	ReadTimeout:       15 * time.Second,
	WriteTimeout:      30 * time.Second,
	IdleTimeout:       120 * time.Second,
}
log.Fatal(srv.ListenAndServe())`,
      explanation: "The convenience function uses a zero-value `Server`: no read, write or idle timeouts. Linters such as gosec flag it (G114) for this reason. Always build a `Server` with timeouts for anything reachable from a network you don't control.",
    },
    {
      title: 'Treating ErrServerClosed as a crash',
      wrong: go`
if err := srv.ListenAndServe(); err != nil {
	log.Fatal(err) // fires on every graceful shutdown
}`,
      right: go`
if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
	log.Fatal(err)
}`,
      explanation: "After `Shutdown` is called, `ListenAndServe` returns `http.ErrServerClosed` immediately. Calling `log.Fatal` on it exits the process before `Shutdown` has finished draining in-flight requests.",
    },
    {
      title: 'Assuming MaxHeaderBytes limits uploads',
      explanation: "`MaxHeaderBytes` covers only the request line and headers. A client can still stream gigabytes in the body. Limit bodies per handler with `http.MaxBytesReader(w, r.Body, n)` or for a whole subtree with `http.MaxBytesHandler(h, n)`.",
    },
    {
      title: 'A WriteTimeout shorter than the slowest handler',
      explanation: "If a report endpoint legitimately takes 40 seconds and `WriteTimeout` is 30, every response is cut off and the client sees a dropped connection with no status code. Either raise the timeout, make that handler extend its own deadline with `http.NewResponseController(w).SetWriteDeadline`, or move the work to a background job.",
    },
  ],
  bestPractices: [
    "Always construct an `http.Server` with explicit `ReadHeaderTimeout`, `ReadTimeout` (or per-handler body limits), `WriteTimeout` and `IdleTimeout`.",
    "Register routes on your own `ServeMux`, not `http.DefaultServeMux`.",
    "Treat `http.ErrServerClosed` as normal termination.",
    "Bound request bodies separately with `http.MaxBytesReader` or `http.MaxBytesHandler`.",
    "Use `http.ResponseController` to give the few slow endpoints (uploads, streams) their own deadlines instead of loosening the global ones.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which `http.Server` field most directly defends against slowloris clients that trickle request headers?',
      options: ['WriteTimeout', 'IdleTimeout', 'ReadHeaderTimeout', 'MaxHeaderBytes'],
      answer: 2,
      explanation: "`ReadHeaderTimeout` bounds the time to read the request line and headers. `MaxHeaderBytes` limits size, not time; a slow client can stay well under it.",
    },
    {
      kind: 'mcq',
      prompt: 'A server sets `ReadTimeout: 10 * time.Second` and leaves `IdleTimeout` at zero. How long may a keep-alive connection sit idle?',
      options: ['Forever', '10 seconds, because IdleTimeout falls back to ReadTimeout', '2 minutes (the default)', '0 seconds: keep-alives are disabled'],
      answer: 1,
      explanation: "Per the docs: if `IdleTimeout` is zero, the value of `ReadTimeout` is used. Only if both are zero (or negative) is there no idle timeout.",
    },
    {
      kind: 'predict',
      prompt: 'What does the zero-value `http.Server` use for its timeouts and header limit?',
      code: go`
package main

import (
	"fmt"
	"net/http"
)

func main() {
	var srv http.Server
	fmt.Println(srv.ReadHeaderTimeout, srv.WriteTimeout, srv.IdleTimeout)
	fmt.Println(srv.MaxHeaderBytes, http.DefaultMaxHeaderBytes)
}
`,
      answer: `0s 0s 0s
0 1048576`,
      explanation: "All timeouts are zero, meaning none. `MaxHeaderBytes` is zero in the struct; the server then applies `http.DefaultMaxHeaderBytes` (1 << 20 bytes) when it reads headers.",
    },
    {
      kind: 'findbug',
      prompt: 'This service shuts down gracefully on SIGTERM, yet in-flight requests are cut off. Click the line responsible.',
      code: go`
func main() {
	srv := newServer()
	go func() {
		<-sigterm
		srv.Shutdown(context.Background())
	}()
	if err := srv.ListenAndServe(); err != nil {
		log.Fatal(err)
	}
	log.Println("bye")
}`,
      bugLines: [7, 8],
      explanation: "`ListenAndServe` returns `http.ErrServerClosed` as soon as `Shutdown` starts, and `log.Fatal` exits immediately, killing the requests `Shutdown` is draining. Ignore `ErrServerClosed` and wait for `Shutdown` to return before exiting.",
    },
  ],
  exercises: [
    {
      id: 'l5-net-http-server-config-ex1',
      title: 'A production-ready server constructor',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Write `newServer(addr string, h http.Handler) *http.Server` that returns a server with:",
        "- `Addr` and `Handler` set from the arguments;\n- `ReadHeaderTimeout` 5s, `ReadTimeout` 15s, `WriteTimeout` 30s, `IdleTimeout` 2 minutes;\n- `MaxHeaderBytes` 64 KiB (`64 << 10`).",
        "The test checks every field. (Nothing is started: constructing a server doesn't open a port.)",
      ),
      starter: go`
package main

import (
	"fmt"
	"net/http"
)

func newServer(addr string, h http.Handler) *http.Server {
	// TODO: set timeouts and header limit
	return &http.Server{Addr: addr, Handler: h}
}

func main() {
	srv := newServer(":8080", http.NewServeMux())
	fmt.Println(srv.Addr, srv.ReadHeaderTimeout, srv.WriteTimeout)
}
`,
      solution: go`
package main

import (
	"fmt"
	"net/http"
	"time"
)

func newServer(addr string, h http.Handler) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           h,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       2 * time.Minute,
		MaxHeaderBytes:    64 << 10,
	}
}

func main() {
	srv := newServer(":8080", http.NewServeMux())
	fmt.Println(srv.Addr, srv.ReadHeaderTimeout, srv.WriteTimeout)
}
`,
      hints: [
        "Import `time` and use `5 * time.Second` style durations.",
        "`2 * time.Minute` and `120 * time.Second` are the same value.",
        "`MaxHeaderBytes` is an `int` byte count: `64 << 10`.",
      ],
      check: {
        type: 'test',
        testCode: go`
package main

import (
	"net/http"
	"testing"
	"time"
)

func TestNewServer(t *testing.T) {
	mux := http.NewServeMux()
	srv := newServer(":9999", mux)
	if srv.Addr != ":9999" || srv.Handler != mux {
		t.Fatalf("Addr/Handler not set from arguments")
	}
	checks := []struct {
		name      string
		got, want time.Duration
	}{
		{"ReadHeaderTimeout", srv.ReadHeaderTimeout, 5 * time.Second},
		{"ReadTimeout", srv.ReadTimeout, 15 * time.Second},
		{"WriteTimeout", srv.WriteTimeout, 30 * time.Second},
		{"IdleTimeout", srv.IdleTimeout, 2 * time.Minute},
	}
	for _, c := range checks {
		if c.got != c.want {
			t.Errorf("%s = %v, want %v", c.name, c.got, c.want)
		}
	}
	if srv.MaxHeaderBytes != 64<<10 {
		t.Errorf("MaxHeaderBytes = %d, want %d", srv.MaxHeaderBytes, 64<<10)
	}
}
`,
      },
      expectedOutputDescription: 'Every timeout and the header limit match the specification.',
    },
  ],
  summary: [
    'http.ListenAndServe uses a zero-value Server: no timeouts. Build your own *http.Server.',
    'ReadHeaderTimeout stops slow-header attacks; ReadTimeout bounds the whole request; WriteTimeout bounds handler plus write; IdleTimeout reclaims keep-alive connections.',
    'IdleTimeout and ReadHeaderTimeout fall back to ReadTimeout when zero.',
    'MaxHeaderBytes (default 1 MB) does not limit bodies; use MaxBytesReader or MaxBytesHandler.',
    'ListenAndServe always returns an error; ErrServerClosed means a deliberate shutdown.',
  ],
  furtherReading: [
    { title: 'net/http: Server', url: 'https://pkg.go.dev/net/http#Server', kind: 'package' },
    { title: 'net/http: ResponseController', url: 'https://pkg.go.dev/net/http#ResponseController', kind: 'package' },
    { title: 'Cloudflare: The complete guide to Go net/http timeouts', url: 'https://blog.cloudflare.com/the-complete-guide-to-golang-net-http-timeouts/', kind: 'blog' },
  ],
  thinking: {
    model:
      'Every connection costs the server a goroutine and some memory for as long as the peer chooses to keep it open. Timeouts and size limits put a ceiling on what one client can make you hold, so a slow or hostile peer cannot run you out of resources.',
    questions: [
      'What is the slowest legitimate client I must serve, and the slowest handler?',
      'How long can a peer hold a connection without sending anything useful?',
      'How many bytes can one request make me read or buffer?',
      'What sits in front of this server (a proxy or load balancer), and what are its timeouts?',
      'How will I tell a deliberate shutdown from a crash?',
    ],
    approach: [
      'Start from the request phases: header, body, handler plus write, idle between requests; give each a ceiling.',
      'Set ReadHeaderTimeout short, then size ReadTimeout and WriteTimeout from the slowest endpoint you measured, not a guess.',
      'Bound bodies per route with MaxBytesReader; uploads get their own larger limit or a streaming design.',
      'Check the proxy in front: its idle timeout should be shorter than the server\'s, or it will reuse connections the server is closing.',
      'Treat ErrServerClosed as normal and anything else from ListenAndServe as fatal.',
    ],
    rulesOfThumb: [
      'Never ship the zero-value server to the public internet.',
      'A WriteTimeout shorter than your slowest handler turns slow responses into mysterious dropped connections.',
      'Long-running endpoints (streams, big exports) are the exception: give them per-request deadlines with ResponseController instead of raising the global timeout.',
    ],
    misconceptions: [
      {
        myth: 'MaxHeaderBytes protects me from huge uploads.',
        reality: 'It limits only the headers; the body needs MaxBytesReader or MaxBytesHandler.',
      },
      {
        myth: 'Timeouts are only about slow clients.',
        reality: 'They also cap how many goroutines and file descriptors an attacker can tie up, so they are a security control.',
      },
    ],
    models: ['think-like-an-attacker', 'what-if-it-fails', 'everything-is-a-queue'],
  },
}
