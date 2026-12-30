import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3b.ts'

export const lesson: Lesson = {
  id: 'l3-http-server-config',
  moduleId: 'l3-m11-http-servers',
  title: 'Configuring http.Server',
  minutes: 12,
  objectives: [
    'Explain why http.ListenAndServe has no timeouts and what a slow client can do to it',
    'Configure ReadHeaderTimeout, ReadTimeout, WriteTimeout, IdleTimeout and MaxHeaderBytes',
    'Shut a server down gracefully with Server.Shutdown and handle http.ErrServerClosed',
  ],
  skills: ['backend', 'networking', 'production'],
  intro: md(
    "`http.ListenAndServe(\":8080\", mux)` is two lines and perfect for a demo. Under the hood it creates an `http.Server{Addr: addr, Handler: mux}` with **every timeout at zero**, which means none. A client that opens a connection and sends one header byte per minute holds a goroutine and a file descriptor forever. A few thousand such clients (the \"slowloris\" attack) exhaust the server without sending any real traffic.",
    "Production servers build an `http.Server` struct explicitly, set its timeouts, and stop it with `Shutdown` so in-flight requests finish during deploys instead of being cut off.",
  ),
  analogy: md(
    "A shop with no closing rules lets one customer stand at the counter mumbling their order for an hour while the queue grows. Timeouts are the house rules: you have 5 seconds to start your order (headers), a minute to finish it (read), a minute for us to hand it over (write), and if you just loiter after paying, we'll ask you to leave (idle). Graceful shutdown is closing the door to new customers while serving everyone already inside.",
  ),
  internals: md(
    "### What each timeout bounds",
    fence(`accept ─▶ [ read headers ] ─▶ [ read body … handler runs … write response ] ─▶ [ idle, keep-alive ] ─▶ next request
          └ReadHeaderTimeout┘
          └──────── ReadTimeout (headers + body) ────────┘
                        WriteTimeout: from end of headers read to end of response write
                                                                                └ IdleTimeout ┘`, 'text'),
    "- **ReadHeaderTimeout**: time to read the request line and headers. This is the main slowloris defense. If zero, `ReadTimeout` is used.\n- **ReadTimeout**: time to read the entire request, body included. It's a blunt per-connection deadline, so many servers set only `ReadHeaderTimeout` and let handlers limit bodies themselves.\n- **WriteTimeout**: deadline for writing the response, reset when a new request's headers are read. It also caps how long a handler effectively has: if it runs past this, its writes fail. Streaming endpoints need it long, or per-request overrides via `http.NewResponseController(w).SetWriteDeadline`.\n- **IdleTimeout**: how long to keep an idle keep-alive connection open. If zero, `ReadTimeout` is used; if both are zero there's no limit.\n- **MaxHeaderBytes**: cap on header size; zero means `http.DefaultMaxHeaderBytes` (1 MB).",
    "These semantics come from the `http.Server` documentation. They are enforced with `net.Conn` read/write deadlines on the connection; they do not cancel your handler's work. To stop work early, handlers watch `r.Context()` (context module).",
    "### Graceful shutdown",
    "`srv.Shutdown(ctx)` closes the listeners, closes idle connections, then waits for active connections to become idle (requests finish) or for `ctx` to expire. As soon as `Shutdown` is called, `Serve`/`ListenAndServe` return `http.ErrServerClosed`, which is the normal case and not a failure. `Shutdown` does not wait for hijacked connections such as WebSockets; register cleanup with `RegisterOnShutdown`. `srv.Close()` is the hard stop: it closes everything immediately.",
  ),
  deepDive: md(
    "### A production main",
    fence(`func main() {
	srv := &http.Server{
		Addr:              ":8080",
		Handler:           routes(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	go func() {
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("listen: %v", err)
		}
	}()

	<-ctx.Done() // SIGTERM from the orchestrator, or Ctrl-C
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("shutdown: %v", err)
	}
}`),
    "Kubernetes sends SIGTERM and waits `terminationGracePeriodSeconds` (30 s by default) before SIGKILL, so keep the shutdown timeout below that.",
    "### Per-handler limits",
    "- `http.MaxBytesReader(w, r.Body, n)` caps a request body; reads past `n` fail with `*http.MaxBytesError`.\n- `http.TimeoutHandler(h, d, msg)` replies `503` with `msg` if `h` takes longer than `d`.\n- `http.NewResponseController(w)` (Go 1.20) sets per-request read/write deadlines for long uploads or streams.",
    "### Static analysis",
    "Security linters such as gosec flag `http.ListenAndServe` and servers without `ReadHeaderTimeout` for exactly this reason.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"time"
)

func newServer(h http.Handler) *http.Server {
	return &http.Server{
		Handler:           h,
		ReadHeaderTimeout: 100 * time.Millisecond, // short for the demo; ~5s in production
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    64 << 10,
		ErrorLog:          log.New(io.Discard, "", 0),
	}
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /hello", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintln(w, "hello")
	})
	srv := newServer(mux)

	ln, err := net.Listen("tcp", "127.0.0.1:0") // loopback, any free port
	if err != nil {
		fmt.Println(err)
		return
	}
	done := make(chan error, 1)
	go func() { done <- srv.Serve(ln) }()

	// 1. A normal request.
	resp, err := http.Get("http://" + ln.Addr().String() + "/hello")
	if err != nil {
		fmt.Println(err)
		return
	}
	b, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	fmt.Printf("%d %s", resp.StatusCode, b)

	// 2. A slow client that never finishes its headers.
	conn, _ := net.Dial("tcp", ln.Addr().String())
	fmt.Fprint(conn, "GET /hello HTTP/1.1\\r\\nHost: x\\r\\n") // no final blank line
	start := time.Now()
	got, _ := io.ReadAll(conn) // returns when the server closes the connection
	fmt.Println("slow client cut off after", len(got), "bytes:", time.Since(start) < time.Second)
	conn.Close()

	// 3. Graceful shutdown: stop accepting, wait for in-flight requests.
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	fmt.Println("shutdown:", srv.Shutdown(ctx))
	fmt.Println("serve returned ErrServerClosed:", errors.Is(<-done, http.ErrServerClosed))
}`,
    expectedOutput: `200 hello
slow client cut off after 0 bytes: true
shutdown: <nil>
serve returned ErrServerClosed: true`,
  },
  walkthrough: [
    { lines: [14, 24], text: "The server is a struct you configure. `ReadHeaderTimeout` is tiny here so the demo finishes quickly. `ErrorLog` discards the server's own log lines to keep the output clean." },
    { lines: [33, 39], text: "Instead of `ListenAndServe`, we listen on `127.0.0.1:0` (the OS picks a free port) and call `Serve(ln)` in a goroutine. Splitting listen and serve lets us know the address before serving, which is handy in tests too." },
    { lines: [41, 49], text: "A normal request succeeds as usual." },
    { lines: [51, 57], text: "A raw TCP client sends a request line and one header but never the blank line that ends the headers. After 100 ms the server closes the connection without a response, so `io.ReadAll` returns 0 bytes well before a second." },
    { lines: [59, 63], text: "`Shutdown` stops accepting, waits for active requests (none here), and returns nil. `Serve` returns `http.ErrServerClosed`, which is the expected value after a shutdown." },
  ],
  mistakes: [
    {
      title: 'Shipping http.ListenAndServe',
      wrong: `log.Fatal(http.ListenAndServe(":8080", mux))`,
      right: `srv := &http.Server{
	Addr:              ":8080",
	Handler:           mux,
	ReadHeaderTimeout: 5 * time.Second,
	IdleTimeout:       120 * time.Second,
}
log.Fatal(srv.ListenAndServe())`,
      explanation: "The package-level helper uses a zero-value `http.Server`: no read, write, header or idle timeouts. Slow or stalled clients tie up connections indefinitely.",
    },
    {
      title: 'Treating ErrServerClosed as a failure',
      wrong: `if err := srv.ListenAndServe(); err != nil {
	log.Fatal(err) // fires on every graceful shutdown
}`,
      right: `if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
	log.Fatal(err)
}`,
      explanation: "After `Shutdown` or `Close`, `ListenAndServe` returns `http.ErrServerClosed` immediately. Calling `log.Fatal` on it exits the process before `Shutdown` has finished draining requests.",
    },
    {
      title: 'Exiting main right after calling Shutdown in a goroutine',
      wrong: `go srv.Shutdown(ctx)
return // process exits, in-flight requests are killed`,
      right: `if err := srv.Shutdown(ctx); err != nil {
	log.Printf("shutdown: %v", err)
}`,
      explanation: "`Shutdown` blocks until active requests finish or `ctx` expires; that wait is the whole point. Call it synchronously from `main` (or wait for it) before returning.",
    },
    {
      title: 'A WriteTimeout shorter than your slowest handler',
      wrong: `WriteTimeout: 2 * time.Second // but /export takes 30 s`,
      right: `WriteTimeout: 60 * time.Second
// or extend it for one request:
// http.NewResponseController(w).SetWriteDeadline(time.Now().Add(5 * time.Minute))`,
      explanation: "When the write deadline passes, the handler keeps running but its writes fail, and the client sees a dropped connection with no status code. Size `WriteTimeout` for your slowest legitimate response, or extend it per request.",
    },
  ],
  bestPractices: [
    "Always construct an `http.Server` explicitly with at least `ReadHeaderTimeout` and `IdleTimeout`; add `ReadTimeout`/`WriteTimeout` sized for your endpoints.",
    "Shut down with `Shutdown(ctx)` on SIGTERM, with a deadline shorter than your orchestrator's grace period.",
    "Treat `http.ErrServerClosed` from `Serve`/`ListenAndServe` as success.",
    "Limit request bodies with `http.MaxBytesReader` and long handlers with contexts or `http.TimeoutHandler`.",
    "Split `net.Listen` and `srv.Serve(ln)` when you need the bound address (port 0 in tests).",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which single field is the main defense against clients that send headers extremely slowly?',
      options: ['WriteTimeout', 'IdleTimeout', 'ReadHeaderTimeout', 'MaxHeaderBytes'],
      answer: 2,
      explanation: "`ReadHeaderTimeout` bounds the time to read the request line and headers. `MaxHeaderBytes` limits size, not speed; a slow client can send very few bytes.",
    },
    {
      kind: 'mcq',
      prompt: 'Right after `srv.Shutdown(ctx)` is called, what does the goroutine blocked in `srv.ListenAndServe()` get?',
      options: [
        'nil, once all requests have finished',
        'http.ErrServerClosed, immediately',
        'context.Canceled',
        'It keeps blocking until the process exits',
      ],
      answer: 1,
      explanation: "`ListenAndServe` returns `ErrServerClosed` as soon as shutdown begins. `Shutdown` itself is what blocks until requests drain, so `main` must wait on `Shutdown`, not on `ListenAndServe`.",
    },
    {
      kind: 'findbug',
      prompt: 'On SIGTERM this server drops in-flight requests instead of finishing them. Click the culprit line.',
      code: `func main() {
	srv := &http.Server{Addr: ":8080", Handler: routes(), ReadHeaderTimeout: 5 * time.Second}
	go func() {
		if err := srv.ListenAndServe(); err != nil {
			log.Fatal(err)
		}
	}()
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM)
	defer stop()
	<-ctx.Done()
	sctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	srv.Shutdown(sctx)
}`,
      bugLines: [4, 5],
      explanation: "Once `Shutdown` starts, `ListenAndServe` returns `http.ErrServerClosed`, which is non-nil, and `log.Fatal` exits the whole process before `Shutdown` can wait for active requests. Check `!errors.Is(err, http.ErrServerClosed)`.",
    },
  ],
  exercises: [
    {
      id: 'l3-http-server-config-ex1',
      title: 'A configured server with graceful shutdown',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement two functions:",
        "1. `NewServer(h http.Handler) *http.Server` with a handler and sane timeouts: `ReadHeaderTimeout` 1–30 s, `ReadTimeout` and `WriteTimeout` 1 s–5 min, `IdleTimeout` 10 s–10 min.\n2. `Run(ctx context.Context, srv *http.Server, ln net.Listener) error` serves on `ln` until `ctx` is cancelled, then shuts down **gracefully** (in-flight requests must complete) and returns `nil`. If `Serve` fails on its own, return that error.",
        "The test starts a slow request, cancels `ctx`, checks that `Run` waits for the request, and then that it returns `nil`. It uses a real loopback listener inside the test process.",
      ),
      starter: `package main

import (
	"context"
	"fmt"
	"net"
	"net/http"
)

func NewServer(h http.Handler) *http.Server {
	// TODO: set ReadHeaderTimeout, ReadTimeout, WriteTimeout and IdleTimeout
	return &http.Server{Handler: h}
}

// Run serves on ln until ctx is cancelled, then shuts down gracefully.
func Run(ctx context.Context, srv *http.Server, ln net.Listener) error {
	// TODO: serve in a goroutine; on ctx.Done(), call srv.Shutdown
	return srv.Serve(ln)
}

func main() { fmt.Println("see the tests") }`,
      solution: `package main

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"time"
)

func NewServer(h http.Handler) *http.Server {
	return &http.Server{
		Handler:           h,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
}

// Run serves on ln until ctx is cancelled, then shuts down gracefully.
func Run(ctx context.Context, srv *http.Server, ln net.Listener) error {
	errc := make(chan error, 1)
	go func() { errc <- srv.Serve(ln) }()
	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	shutCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutCtx); err != nil {
		return err
	}
	if err := <-errc; !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func main() { fmt.Println("see the tests") }`,
      hints: [
        "Run `srv.Serve(ln)` in a goroutine that sends its result on a buffered `chan error`.",
        "`select` on that channel and `ctx.Done()`. On cancellation call `srv.Shutdown` with a fresh context that has its own timeout (the cancelled `ctx` would make it give up instantly).",
        "After `Shutdown` returns, receive from the error channel; `http.ErrServerClosed` means a clean stop, so return `nil` for it.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"context"
	"io"
	"net"
	"net/http"
	"testing"
	"time"
)

func TestTimeouts(t *testing.T) {
	srv := NewServer(http.NotFoundHandler())
	if srv.Handler == nil {
		t.Error("Handler not set")
	}
	check := func(name string, d, lo, hi time.Duration) {
		if d < lo || d > hi {
			t.Errorf("%s = %v, want between %v and %v", name, d, lo, hi)
		}
	}
	check("ReadHeaderTimeout", srv.ReadHeaderTimeout, time.Second, 30*time.Second)
	check("ReadTimeout", srv.ReadTimeout, time.Second, 5*time.Minute)
	check("WriteTimeout", srv.WriteTimeout, time.Second, 5*time.Minute)
	check("IdleTimeout", srv.IdleTimeout, 10*time.Second, 10*time.Minute)
}

func TestRunShutsDownGracefully(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Skip("loopback unavailable:", err)
	}
	release := make(chan struct{})
	started := make(chan struct{})
	mux := http.NewServeMux()
	mux.HandleFunc("GET /slow", func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-release
		io.WriteString(w, "finished")
	})
	srv := NewServer(mux)
	ctx, cancel := context.WithCancel(context.Background())
	runErr := make(chan error, 1)
	go func() { runErr <- Run(ctx, srv, ln) }()

	// Start an in-flight request, then ask the server to stop.
	got := make(chan string, 1)
	go func() {
		resp, err := http.Get("http://" + ln.Addr().String() + "/slow")
		if err != nil {
			got <- "error: " + err.Error()
			return
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		got <- string(b)
	}()
	select {
	case <-started: // the request is in flight
	case <-time.After(3 * time.Second):
		t.Fatal("request never reached the handler")
	}
	cancel()

	select {
	case err := <-runErr:
		t.Fatalf("Run returned %v before the in-flight request finished", err)
	case <-time.After(100 * time.Millisecond):
	}
	close(release)

	select {
	case err := <-runErr:
		if err != nil {
			t.Fatalf("Run returned %v, want nil after a graceful shutdown", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("Run did not return after shutdown")
	}
	if b := <-got; b != "finished" {
		t.Fatalf("in-flight request got %q, want %q", b, "finished")
	}
}`,
      },
      expectedOutputDescription: '`TestTimeouts` and `TestRunShutsDownGracefully` pass.',
    },
  ],
  summary: [
    'http.ListenAndServe uses a zero http.Server: no timeouts, so slow clients can hold connections forever.',
    'ReadHeaderTimeout stops slowloris; ReadTimeout, WriteTimeout and IdleTimeout bound the rest of a connection’s life.',
    'Timeouts are connection deadlines, not handler cancellation; handlers watch r.Context() for that.',
    'Shutdown(ctx) stops accepting and waits for in-flight requests; Serve then returns http.ErrServerClosed, which is normal.',
  ],
  furtherReading: [
    { title: 'net/http: Server', url: 'https://pkg.go.dev/net/http#Server', kind: 'package', note: 'Field-by-field timeout semantics.' },
    { title: 'net/http: Server.Shutdown', url: 'https://pkg.go.dev/net/http#Server.Shutdown', kind: 'package' },
    { title: 'Cloudflare: The complete guide to Go net/http timeouts', url: 'https://blog.cloudflare.com/the-complete-guide-to-golang-net-http-timeouts/', kind: 'blog' },
    { title: 'os/signal: NotifyContext', url: 'https://pkg.go.dev/os/signal#NotifyContext', kind: 'package' },
  ],
  glossary: ['net-http', 'slowloris', 'graceful-shutdown', 'sd-timeout', 'context', 'http-handler'],
  thinking: {
    model:
      'Each connection is a guest holding a seat; without timeouts a guest may sit forever without ordering. Server timeouts are the rules for how long each stage of the visit may take, and `Shutdown` is locking the front door while letting seated guests finish their meal.',
    questions: [
      'How long may a client take to send headers, to send the whole request, and to read the response?',
      'What is my slowest legitimate handler or streaming response, and does `WriteTimeout` allow it?',
      'How long should idle keep-alive connections stay open?',
      'Which signal stops this process, and how long does the orchestrator wait before killing it?',
      'How do handlers learn that they should stop early?',
    ],
    approach: [
      'Replace `http.ListenAndServe` with an explicit `&http.Server{...}` and set `ReadHeaderTimeout` first.',
      'Size `ReadTimeout` and `WriteTimeout` from real request sizes and handler latencies; use `http.ResponseController` to extend deadlines for the rare streaming route.',
      'Run `Serve` in a goroutine and treat `http.ErrServerClosed` as a clean exit.',
      'On SIGTERM, call `Shutdown` with a deadline shorter than the orchestrator\'s grace period, and wait for it before `main` returns.',
      'Make long handlers watch `r.Context()` so they stop when the client goes away.',
    ],
    rulesOfThumb: [
      'A `ReadHeaderTimeout` of a few seconds is almost always right; it is the slowloris guard.',
      '`WriteTimeout` must exceed your slowest handler plus write time, or long responses get cut off with no error the client can read.',
      '`Shutdown` does not wait for hijacked connections such as WebSockets; close those yourself, for example from `RegisterOnShutdown`.',
    ],
    misconceptions: [
      {
        myth: '`WriteTimeout` cancels a slow handler.',
        reality: 'It is a deadline on the connection\'s writes. The handler keeps running unless it watches its context or notices a failed write.',
      },
      {
        myth: '`http.ErrServerClosed` means something broke.',
        reality: 'It is the expected return from `Serve` after `Shutdown` or `Close`.',
      },
    ],
    models: ['what-if-it-fails', 'think-like-an-attacker', 'one-owner-per-resource'],
  },
}
