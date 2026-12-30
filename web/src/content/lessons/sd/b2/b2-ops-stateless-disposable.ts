import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

export const lesson: Lesson = {
  id: 'b2-ops-stateless-disposable',
  moduleId: 'b2-m6-twelve-factor',
  title: 'Stateless, disposable processes',
  minutes: 14,
  glossary: ['sd-stateless-service', 'sd-disposability', 'sd-backing-service', 'graceful-shutdown', 'sd-probe', 'sd-sticky-session', 'sd-connection-draining'],
  objectives: [
    'Explain what "stateless process" means in practice and where each kind of state should live instead',
    'Describe the termination sequence a container platform uses (SIGTERM, grace period, SIGKILL)',
    'Implement graceful shutdown in Go: stop being ready, stop accepting, drain in-flight requests, then release resources',
    'Move per-process session state into a shared backing service so any replica can serve any request',
  ],
  skills: ['architecture', 'cloud', 'production', 'backend'],
  intro: md(
    "Twelve-factor's **VI. Processes** says to run the app as stateless, share-nothing processes; **IX. Disposability** says those processes should start fast and shut down gracefully. Together they are what lets a platform treat your service as cattle: add ten replicas during a spike, kill one on an unhealthy node, replace all of them in a rolling deploy, and never lose a user's data or a request in flight.",
    "**Stateless** does not mean the system has no state. It means a **process** holds nothing that must outlive the request it is serving: sessions, uploaded files, job progress and caches that matter live in **backing services** (Redis, Postgres, object storage, a queue). Memory and local disk are scratch space only.",
    "**Disposable** means the process can be stopped at any moment without harm. On shutdown it receives `SIGTERM`, stops taking new work, finishes or hands back what it is doing, and exits before the platform's deadline. On startup it becomes useful in seconds, not minutes.",
  ),
  analogy: md(
    "A good call-center agent writes every customer interaction into the shared ticket system, not on sticky notes on their own desk. When their shift ends, they finish the current call, tell the switchboard to stop routing calls to them, and log off. The next caller reaches any free agent, who opens the ticket and carries on. An agent who keeps notes on their desk makes every customer ask for *them*, and when they go home, the notes go too.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'deployment-rollout' } },
    caption: md(
      "A rolling update starts new pods and terminates old ones a few at a time. Every terminated pod gets `SIGTERM` while some requests may still be in flight and while the load balancer may still be sending it traffic for a moment. Whether users notice depends entirely on how the process handles that signal, and on whether anything important lived only inside it.",
    ),
  },
  internals: md(
    "### Where state goes instead",
    "- **Sessions** → a shared store (Redis, the database), or a signed token the client carries (a JWT or signed cookie), so no server needs to remember it.\n- **Uploaded files** → object storage, not the container's filesystem (which disappears with the container and exists on only one replica).\n- **Background work** → a durable queue, not a goroutine that dies with the process.\n- **Caches** → fine in memory **if** losing them is only a performance cost. Anything you'd be upset to lose isn't a cache.\n- **Scheduled jobs** → a scheduler (a Kubernetes CronJob) or a lock, not \"the replica that happens to run the timer\": with three replicas the timer runs three times.",
    "Sticky sessions (the load balancer pins a user to one replica) are a workaround, not a fix: a deploy or crash still drops that replica's state, and load spreads unevenly.",
    "### The termination sequence",
    "On Kubernetes, when a pod is deleted (rollout, scale-down, node drain), the kubelet runs any `preStop` hook, then sends `SIGTERM` to the container's main process; if the process is still running when the grace period ends (`terminationGracePeriodSeconds`, **30 seconds by default** per the [pod lifecycle docs](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/)), it gets `SIGKILL`. At the same time, the pod is removed from Service endpoints, but that propagates asynchronously, so **new requests can still arrive for a short while after SIGTERM**. Other platforms (ECS, Cloud Run, systemd) follow the same SIGTERM-then-SIGKILL shape with their own timeouts.",
    "### Graceful shutdown in Go",
    "1. **Catch the signal**: `signal.NotifyContext(ctx, syscall.SIGTERM, os.Interrupt)` returns a context cancelled when the signal arrives.\n2. **Stop being ready**: make the readiness endpoint return 503 and, on platforms where endpoint removal lags, wait a few seconds so load balancers stop routing to you.\n3. **Stop accepting and drain**: [`http.Server.Shutdown(ctx)`](https://pkg.go.dev/net/http#Server.Shutdown) closes the listeners, closes idle connections, and waits for active requests to finish or for `ctx` to expire. `ListenAndServe`/`Serve` return `http.ErrServerClosed` immediately. Shutdown does not wait for hijacked connections such as WebSockets; those need their own signal.\n4. **Stop background work**: cancel worker contexts, stop pulling from queues, and let unacknowledged messages be redelivered to another replica.\n5. **Release resources**: close database pools, flush telemetry and logs, then return from `main`.\n6. **Fit the budget**: the whole sequence must finish inside the grace period, so the shutdown timeout is set below it (for example 20s of a 30s grace period).",
    fence(`func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()

	srv := &http.Server{Addr: ":" + cfg.Port, Handler: routes(&ready)}
	go func() {
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()

	<-ctx.Done() // SIGTERM
	ready.Store(false)
	time.Sleep(cfg.DrainDelay) // let endpoints/load balancers catch up

	shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("forced shutdown: %v", err) // some requests did not finish in time
	}
	db.Close()
}`),
    "### Fast startup",
    "A Go binary starts in milliseconds, but the **service** is only ready once its dependencies are: config validated, database pool connected, caches warmed if required. Report readiness only then, keep startup work bounded, and avoid multi-minute warm-ups that make scaling and recovery slow.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Stateless replicas: all durable state in backing services',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Users', x: 80, y: 280 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer (readiness-aware)', x: 250, y: 280, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'api replicas (stateless)', x: 470, y: 280, replicas: 3, config: { onSIGTERM: 'not ready → drain → Shutdown → close pools', gracePeriod: '30s' } },
            { id: 'redis', kind: 'redis', label: 'Redis: sessions', x: 720, y: 110, replicas: 2 },
            { id: 'db', kind: 'postgres', label: 'Postgres', x: 720, y: 280, replicas: 2 },
            { id: 's3', kind: 'object-storage', label: 'Object storage: uploads', x: 720, y: 450 },
            { id: 'cdn', kind: 'cdn', label: 'CDN', x: 250, y: 470 },
            { id: 'mon', kind: 'monitoring', label: 'Monitoring', x: 470, y: 500 },
          ],
          edges: [
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https' },
            { id: 'lb-a', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'a-r', from: 'api', to: 'redis', protocol: 'redis', label: 'session lookup' },
            { id: 'a-d', from: 'api', to: 'db', protocol: 'sql' },
            { id: 'a-s', from: 'api', to: 's3', protocol: 's3', label: 'store upload' },
            { id: 'c-cdn', from: 'client', to: 'cdn', protocol: 'https' },
            { id: 'cdn-s3', from: 'cdn', to: 's3', protocol: 's3', label: 'serve files' },
            { id: 'a-m', from: 'api', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'upload', name: 'Upload on one replica, read anywhere', steps: [
                { edge: 'c-lb', note: 'POST /avatar' },
                { edge: 'lb-a', note: 'lands on replica 2' },
                { edge: 'a-r', note: 'who is this? (session in Redis)' },
                { edge: 'a-r', reverse: true },
                { edge: 'a-s', note: 'file goes to object storage, not /tmp' },
                { edge: 'a-s', reverse: true },
                { edge: 'a-d', note: 'store the object key' },
                { edge: 'a-d', reverse: true },
                { edge: 'lb-a', reverse: true },
                { edge: 'c-lb', reverse: true },
                { edge: 'c-cdn', note: 'later: replica 2 may be gone; the file is not' },
                { edge: 'cdn-s3' },
                { edge: 'cdn-s3', reverse: true },
                { edge: 'c-cdn', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The three api replicas are interchangeable: sessions are in Redis, files in object storage, records in Postgres. Kill any replica during the flow and nothing durable is lost; at worst one in-flight request is retried. The load balancer routes only to replicas that report ready, which is what lets a terminating replica drain quietly.",
    ),
  },
  tradeoffs: md(
    "- **Stateless processes** scale horizontally, survive restarts and deploy without ceremony. Cost: every request that needs state pays a network hop to a backing service, and that service must itself be highly available.\n- **Server-side sessions in Redis** are revocable and small on the wire but add a dependency on every request. **Client-side signed tokens** remove the lookup but are hard to revoke before expiry and grow with what you put in them.\n- **In-memory caches** are fast and fine to lose, but each replica warms its own copy and they can disagree briefly; a shared cache is consistent across replicas but adds latency and a dependency.\n- **Long grace periods** let long requests finish but slow down every deploy and scale-in; short ones are faster but cut work off. Long-running work belongs in a queue, where an interrupted job is simply redelivered.\n- **Some components are legitimately stateful** (databases, brokers, consensus systems). They need different machinery (StatefulSets, persistent volumes, careful failover); the advice here is for application processes.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync/atomic"
	"time"
)

func main() {
	var ready atomic.Bool
	ready.Store(true)
	started, release := make(chan struct{}), make(chan struct{})

	mux := http.NewServeMux()
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if !ready.Load() {
			http.Error(w, "draining", http.StatusServiceUnavailable)
			return
		}
		fmt.Fprint(w, "ok")
	})
	mux.HandleFunc("GET /slow", func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-release // simulate work that is still running when SIGTERM arrives
		fmt.Fprint(w, "order saved")
	})

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		panic(err)
	}
	srv := &http.Server{Handler: mux}
	listenerClosed := make(chan struct{})
	srv.RegisterOnShutdown(func() { close(listenerClosed) })
	served := make(chan error, 1)
	go func() { served <- srv.Serve(ln) }()

	base := "http://" + ln.Addr().String()
	client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true}}
	get := func(path string) string {
		resp, err := client.Get(base + path)
		if err != nil {
			return "request failed: listener closed"
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return fmt.Sprintf("%d %s", resp.StatusCode, strings.TrimSpace(string(b)))
	}

	inflight := make(chan string, 1)
	go func() { inflight <- get("/slow") }()
	<-started
	fmt.Println("in-flight request started")

	// --- SIGTERM arrives (in production: signal.NotifyContext) ---
	fmt.Println("SIGTERM: stop reporting ready")
	ready.Store(false)
	fmt.Println("readyz:", get("/readyz"))

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	shutdown := make(chan error, 1)
	go func() { shutdown <- srv.Shutdown(ctx) }()
	<-listenerClosed
	fmt.Println("new request:", get("/readyz"))

	close(release) // the in-flight work finishes
	fmt.Println("in-flight response:", <-inflight)
	fmt.Println("Shutdown returned:", <-shutdown)
	fmt.Println("Serve returned:", <-served)
}`,
    expectedOutput: `in-flight request started
SIGTERM: stop reporting ready
readyz: 503 draining
new request: request failed: listener closed
in-flight response: 200 order saved
Shutdown returned: <nil>
Serve returned: http: Server closed`,
  },
  walkthrough: [
    { lines: [15, 31], text: "A readiness endpoint driven by an `atomic.Bool`, and a slow handler that signals when it has started and then waits, standing in for work still running when the signal arrives." },
    { lines: [33, 41], text: "A real server on a loopback port. `RegisterOnShutdown` hooks run after `Shutdown` has closed the listeners, which the example uses to know when new connections are refused." },
    { lines: [43, 53], text: "A small client helper. Keep-alives are disabled so every request opens a fresh connection, which makes it visible when the listener is closed." },
    { lines: [55, 58], text: "A request is now in flight." },
    { lines: [60, 63], text: "On SIGTERM the first step is to report **not ready** (503). In production the load balancer or Kubernetes endpoints controller then stops sending new traffic; the process is still serving." },
    { lines: [65, 70], text: "`Shutdown` closes the listener at once (the new request fails) and then waits for active requests, bounded by the context's 5-second timeout." },
    { lines: [72, 76], text: "The in-flight request completes normally with 200, `Shutdown` returns `nil` because everything drained in time, and `Serve` returns `http.ErrServerClosed`, which a real `main` treats as a clean exit." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'horizontal-scaling' } },
    instructions: md(
      "**Experiment 1 (simulation).** Scale the service out and in while load is running. Horizontal scaling assumes that a new replica can serve any request immediately and that a removed one takes nothing with it. Ask, for each kind of state in your own service, what would happen to it when a replica is removed.",
      "**Experiment 2 (Go, real execution).** In the example, change the shutdown timeout from `5*time.Second` to `50*time.Millisecond` and move the `Shutdown returned` line up so it runs before `close(release)`. Now `Shutdown` gives up and returns `context deadline exceeded` while the request is still running. In this demo the process lives on and the request still completes; in production `main` would return (or the platform's SIGKILL would arrive) and the request would be cut off mid-write. Then remove the `ready.Store(false)` line: nothing in this single-process demo changes, but behind a real load balancer new requests would keep arriving until the listener closed and fail with connection errors. Both are how \"zero-downtime deploys\" quietly drop requests.",
    ),
  },
  production: md(
    "- **Run the Go binary as PID 1 or under a minimal init** so it receives `SIGTERM`. A shell-form Docker `CMD` (`CMD ./server --flag`) runs under `/bin/sh -c`, which typically does not forward signals; use the exec form `CMD [\"/server\"]`.\n- **Set the shutdown timeout below the grace period**, and the grace period above your longest legitimate request. Log when shutdown is forced.\n- **Separate liveness from readiness**: liveness says \"restart me\" (keep it cheap and dependency-free), readiness says \"send me traffic\" (false while starting and while draining).\n- **Make background work resumable**: acknowledge queue messages only after the work is committed, so a killed worker's messages are redelivered elsewhere.\n- **Test it**: send `SIGTERM` to a local process under load (`kill -TERM <pid>` during a load test) and count failed requests; it should be zero.\n- **Avoid local disk** except for scratch; if the platform gives you an ephemeral volume, assume it can vanish with the pod.",
  ),
  mistakes: [
    {
      title: 'Exiting immediately on SIGTERM',
      wrong: `go srv.ListenAndServe()
<-ctx.Done()
os.Exit(0) // in-flight requests are cut off`,
      right: `<-ctx.Done()
ready.Store(false)
shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
defer cancel()
_ = srv.Shutdown(shutdownCtx) // waits for active requests`,
      explanation: "Every rolling deploy then drops whatever was in flight on each terminated replica: users see connection resets and 502s. `Shutdown` drains; `Close` and `os.Exit` do not.",
    },
    {
      title: 'Treating ErrServerClosed as a failure',
      wrong: `if err := srv.ListenAndServe(); err != nil {
	log.Fatal(err) // fires on every graceful shutdown
}`,
      right: `if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
	log.Fatal(err)
}`,
      explanation: "`ListenAndServe` returns `http.ErrServerClosed` as soon as `Shutdown` is called. Calling `log.Fatal` on it exits the process before the drain finishes.",
    },
    {
      title: 'Sessions in a package-level map',
      wrong: `var sessions = map[string]User{} // per-process`,
      right: `type SessionStore interface {
	Get(ctx context.Context, id string) (User, error)
	Put(ctx context.Context, id string, u User) error
} // Redis adapter in production`,
      explanation: "With more than one replica, users are \"logged out\" whenever the load balancer picks a different replica, and everyone is logged out on each deploy. Keep sessions in a shared store or in a signed client token.",
    },
    {
      title: 'Background goroutines that die with the process',
      explanation: "`go sendWelcomeEmail(u)` from a handler is lost if the process is terminated before it runs, and nothing retries it. Put the work on a durable queue, or at least include it in the shutdown drain with a `sync.WaitGroup` and a deadline.",
    },
  ],
  bestPractices: [
    "Keep nothing in a process that must outlive a request: sessions, files, jobs and schedules go to backing services.",
    "On SIGTERM: report not ready, wait briefly for routing to update, `Shutdown` with a deadline, then close resources.",
    "Treat `http.ErrServerClosed` as a clean exit, and keep the shutdown deadline inside the platform's grace period.",
    "Report readiness only after dependencies are connected; keep startup fast and bounded.",
    "Acknowledge queue work only after it is committed so interrupted work is redelivered.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A pod is deleted on Kubernetes with default settings. What happens to its main process?',
      options: [
        'It receives SIGKILL immediately',
        'It receives SIGTERM, and SIGKILL if it is still running after the grace period (30s by default)',
        'It receives SIGHUP and is restarted in place',
        'It keeps running until all its connections close, however long that takes',
      ],
      answer: 1,
      explanation: "The kubelet runs any preStop hook, sends SIGTERM, and after `terminationGracePeriodSeconds` (default 30) sends SIGKILL. Your shutdown must fit in that window.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `http.Server.Shutdown(ctx)` do?',
      options: [
        'Closes all connections immediately, including active ones',
        'Closes listeners and idle connections, then waits for active requests to finish or for ctx to expire',
        'Stops accepting requests only after all clients disconnect on their own',
        'Sends SIGTERM to the process',
      ],
      answer: 1,
      explanation: "That is the documented behavior. `Close` is the abrupt version. Hijacked connections (WebSockets) are not waited for; handle them separately.",
    },
    {
      kind: 'findbug',
      prompt: 'This service runs as three replicas behind a load balancer. Which line makes it stateful in a way that breaks under scaling?',
      code: `type Server struct {
	db      *sql.DB
	carts   map[string][]Item
	limiter *rate.Limiter
}

func (s *Server) AddToCart(w http.ResponseWriter, r *http.Request) {
	user := userFromToken(r)
	item := decodeItem(r)
	s.carts[user] = append(s.carts[user], item)
	w.WriteHeader(http.StatusNoContent)
}`,
      bugLines: [3, 10],
      explanation: "The shopping cart lives in one replica's memory: the next request may hit another replica (empty cart), and a deploy erases every cart. Store carts in a shared backing service. (A per-replica rate limiter is also imprecise across replicas, but losing it is only a policy approximation, not lost user data.)",
    },
    {
      kind: 'mcq',
      prompt: 'Why do many services wait a few seconds after SIGTERM before calling `Shutdown`?',
      options: [
        'To let the Go garbage collector finish',
        'Because endpoint and load balancer updates propagate asynchronously, so new requests may still arrive briefly',
        'Because SIGTERM is delivered twice',
        'To give the process time to write its state to local disk',
      ],
      answer: 1,
      explanation: "Removal from load balancing is not instantaneous. Closing the listener immediately would refuse those late requests; reporting not-ready and waiting briefly lets routing catch up first.",
    },
  ],
  exercises: [
    {
      id: 'b2-stateless-sessions',
      title: 'Make the replicas stateless',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "Each `App` is one replica of a web process. Logging in on one replica and then calling `GET /me` on another returns 401, and every deploy logs everybody out: the sessions live in a per-process map.",
        "Fix `App` so it keeps **no session state of its own**: write sessions to, and read them from, the injected `SessionStore` (a shared backing service; Redis in production, `MemoryStore` here). The tests run two replicas that share one store, and a brand-new replica that must still recognize an existing session.",
      ),
      starter: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
)

// SessionStore is a backing service (Redis in production) shared by every replica.
type SessionStore interface {
	Get(id string) (user string, ok bool)
	Put(id, user string)
}

// MemoryStore stands in for Redis in tests and in this playground.
type MemoryStore struct {
	mu sync.Mutex
	m  map[string]string
}

func NewMemoryStore() *MemoryStore { return &MemoryStore{m: map[string]string{}} }

func (s *MemoryStore) Get(id string) (string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	u, ok := s.m[id]
	return u, ok
}

func (s *MemoryStore) Put(id, user string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.m[id] = user
}

// App is one replica of the web process. It must keep no session state of
// its own, so any replica can serve any request.
type App struct {
	store    SessionStore
	nextID   func() string     // injected so tests are deterministic
	sessions map[string]string // BUG: state that lives only in this process
}

func NewApp(store SessionStore, nextID func() string) *App {
	return &App{store: store, nextID: nextID, sessions: map[string]string{}}
}

// Handler serves:
//
//	POST /login?user=NAME  -> creates a session, sets cookie "sid", 204
//	GET  /me               -> 200 "hello NAME" for a valid "sid" cookie, else 401
func (a *App) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /login", func(w http.ResponseWriter, r *http.Request) {
		id := a.nextID()
		a.sessions[id] = r.URL.Query().Get("user")
		http.SetCookie(w, &http.Cookie{Name: "sid", Value: id, HttpOnly: true})
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /me", func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("sid")
		if err != nil {
			http.Error(w, "no session", http.StatusUnauthorized)
			return
		}
		user, ok := a.sessions[c.Value]
		if !ok {
			http.Error(w, "no session", http.StatusUnauthorized)
			return
		}
		fmt.Fprintf(w, "hello %s", user)
	})
	return mux
}

func main() {
	n := 0
	ids := func() string { n++; return fmt.Sprintf("s%d", n) }
	store := NewMemoryStore()
	a, b := NewApp(store, ids), NewApp(store, ids)

	rec := httptest.NewRecorder()
	a.Handler().ServeHTTP(rec, httptest.NewRequest("POST", "/login?user=ada", nil))
	cookie := rec.Result().Cookies()[0]

	req := httptest.NewRequest("GET", "/me", nil)
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	b.Handler().ServeHTTP(rec, req) // a different replica
	fmt.Println(rec.Code, rec.Body.String())
}`,
      solution: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
)

// SessionStore is a backing service (Redis in production) shared by every replica.
type SessionStore interface {
	Get(id string) (user string, ok bool)
	Put(id, user string)
}

// MemoryStore stands in for Redis in tests and in this playground.
type MemoryStore struct {
	mu sync.Mutex
	m  map[string]string
}

func NewMemoryStore() *MemoryStore { return &MemoryStore{m: map[string]string{}} }

func (s *MemoryStore) Get(id string) (string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	u, ok := s.m[id]
	return u, ok
}

func (s *MemoryStore) Put(id, user string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.m[id] = user
}

// App is one replica of the web process. It must keep no session state of
// its own, so any replica can serve any request.
type App struct {
	store  SessionStore
	nextID func() string // injected so tests are deterministic
}

func NewApp(store SessionStore, nextID func() string) *App {
	return &App{store: store, nextID: nextID}
}

// Handler serves:
//
//	POST /login?user=NAME  -> creates a session, sets cookie "sid", 204
//	GET  /me               -> 200 "hello NAME" for a valid "sid" cookie, else 401
func (a *App) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /login", func(w http.ResponseWriter, r *http.Request) {
		id := a.nextID()
		a.store.Put(id, r.URL.Query().Get("user"))
		http.SetCookie(w, &http.Cookie{Name: "sid", Value: id, HttpOnly: true})
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /me", func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("sid")
		if err != nil {
			http.Error(w, "no session", http.StatusUnauthorized)
			return
		}
		user, ok := a.store.Get(c.Value)
		if !ok {
			http.Error(w, "no session", http.StatusUnauthorized)
			return
		}
		fmt.Fprintf(w, "hello %s", user)
	})
	return mux
}

func main() {
	n := 0
	ids := func() string { n++; return fmt.Sprintf("s%d", n) }
	store := NewMemoryStore()
	a, b := NewApp(store, ids), NewApp(store, ids)

	rec := httptest.NewRecorder()
	a.Handler().ServeHTTP(rec, httptest.NewRequest("POST", "/login?user=ada", nil))
	cookie := rec.Result().Cookies()[0]

	req := httptest.NewRequest("GET", "/me", nil)
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	b.Handler().ServeHTTP(rec, req) // a different replica
	fmt.Println(rec.Code, rec.Body.String())
}`,
      hints: [
        "Delete the `sessions` field; the replica should only hold the store and the ID generator.",
        "`POST /login` should call `a.store.Put(id, user)`; `GET /me` should call `a.store.Get(c.Value)`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func counter() func() string {
	n := 0
	return func() string { n++; return fmt.Sprintf("s%d", n) }
}

func login(t *testing.T, h http.Handler, user string) *http.Cookie {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("POST", "/login?user="+user, nil))
	if rec.Code != http.StatusNoContent {
		t.Fatalf("login status = %d, want 204", rec.Code)
	}
	for _, c := range rec.Result().Cookies() {
		if c.Name == "sid" {
			return c
		}
	}
	t.Fatal("login did not set a sid cookie")
	return nil
}

func me(h http.Handler, c *http.Cookie) *httptest.ResponseRecorder {
	req := httptest.NewRequest("GET", "/me", nil)
	if c != nil {
		req.AddCookie(c)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestSessionWorksOnAnyReplica(t *testing.T) {
	store := NewMemoryStore()
	ids := counter()
	a, b := NewApp(store, ids).Handler(), NewApp(store, ids).Handler()
	c := login(t, a, "ada")
	for name, h := range map[string]http.Handler{"same replica": a, "other replica": b} {
		rec := me(h, c)
		if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != "hello ada" {
			t.Fatalf("%s: GET /me = %d %q, want 200 \\"hello ada\\"", name, rec.Code, rec.Body.String())
		}
	}
}

func TestSessionLivesInTheStore(t *testing.T) {
	store := NewMemoryStore()
	c := login(t, NewApp(store, counter()).Handler(), "grace")
	if u, ok := store.Get(c.Value); !ok || u != "grace" {
		t.Fatalf("store.Get(%q) = %q, %v; the session must be written to the shared store", c.Value, u, ok)
	}
	// A brand-new replica (e.g. after a deploy replaced the old one) still knows the user.
	if rec := me(NewApp(store, counter()).Handler(), c); rec.Code != http.StatusOK {
		t.Fatalf("new replica: GET /me = %d, want 200", rec.Code)
	}
}

func TestNoOrUnknownSession(t *testing.T) {
	h := NewApp(NewMemoryStore(), counter()).Handler()
	if rec := me(h, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("no cookie: %d, want 401", rec.Code)
	}
	if rec := me(h, &http.Cookie{Name: "sid", Value: "forged"}); rec.Code != http.StatusUnauthorized {
		t.Fatalf("unknown sid: %d, want 401", rec.Code)
	}
}` },
      expectedOutputDescription: 'A session created on one replica is recognized by any other replica, including a new one.',
    },
  ],
  realWorld: md(
    "- The Kubernetes [Pod Lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/) page documents the termination sequence (preStop hook, SIGTERM, grace period defaulting to 30 seconds, SIGKILL) and [Container Lifecycle Hooks](https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/) documents `preStop`, which teams commonly use for a short sleep so endpoint removal completes before the app stops accepting connections.\n- Twelve-factor's [Processes](https://12factor.net/processes) page explicitly calls sticky sessions a violation, and its [Disposability](https://12factor.net/disposability) page describes graceful shutdown on SIGTERM for web processes and returning the current job to the queue for workers.\n- The Go standard library's [`http.Server.Shutdown`](https://pkg.go.dev/net/http#Server.Shutdown) and [`signal.NotifyContext`](https://pkg.go.dev/os/signal#NotifyContext) are all most Go services need for graceful shutdown; no framework is required.",
  ),
  goConnection: {
    lessons: ['l5-graceful-shutdown', 'l3-context-basics', 'l3-http-server-config', 'l5-sessions', 'l5-redis', 'l7-k8s-probes-shutdown', 'l3-http-testing-handlers'],
    note: md(
      "Disposability in Go is `signal.NotifyContext` + an `atomic.Bool` for readiness + `http.Server.Shutdown` with a `context.WithTimeout`, and `errors.Is(err, http.ErrServerClosed)` to tell a clean stop from a crash. Statelessness is an interface (`SessionStore`) whose production adapter talks to Redis and whose test adapter is a mutex-guarded map, so handlers can be tested with `httptest.NewRecorder` across several \"replicas\" as in the exercise.",
    ),
  },
  summary: [
    'Stateless means no process holds state that must outlive a request; sessions, files and jobs live in backing services.',
    'Platforms stop processes with SIGTERM, then SIGKILL after a grace period (30s by default on Kubernetes).',
    'Graceful shutdown: not ready → brief drain delay → Shutdown with a deadline → close resources.',
    'http.Server.Shutdown closes listeners and waits for active requests; ErrServerClosed is the normal result of Serve.',
    'Fast, honest startup (ready only when dependencies are) makes scaling and recovery quick.',
  ],
  furtherReading: [
    { title: 'Twelve-factor VI: Processes', url: 'https://12factor.net/processes', kind: 'official' },
    { title: 'Twelve-factor IX: Disposability', url: 'https://12factor.net/disposability', kind: 'official' },
    { title: 'Kubernetes: Pod Lifecycle', url: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/', kind: 'official' },
    { title: 'Kubernetes: Container Lifecycle Hooks', url: 'https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/', kind: 'official' },
    { title: 'net/http: Server.Shutdown', url: 'https://pkg.go.dev/net/http#Server.Shutdown', kind: 'package' },
    { title: 'os/signal: NotifyContext', url: 'https://pkg.go.dev/os/signal#NotifyContext', kind: 'package' },
  ],
  thinking: {
    model: 'Assume every process is on death row with an unknown date: it may be killed at any moment and replaced by an identical twin. Design so the twin can carry on without asking the dead process anything, and so a planned death drops no request.',
    questions: [
      'What does this process hold in memory or on local disk that a request after a restart would need?',
      'When SIGTERM arrives, what is in flight and how long does it need to finish?',
      'Does the load balancer stop sending traffic before or after the listener closes?',
      'Which goroutines are not tied to a request, and who tells them to stop?',
      'How long does start-up take, and does the readiness check tell the truth about dependencies?',
    ],
    approach: [
      'List each kind of state the process keeps (sessions, uploads, caches, queued jobs) and give each a home outside the process, or accept losing it.',
      'Write the shutdown sequence as a timeline against the grace period: fail readiness, wait for routing to update, call `Shutdown` with a deadline, stop workers, close pools.',
      'Make sure every background goroutine receives a context or channel that shutdown cancels, and that shutdown waits for it.',
      'Test it: send traffic, kill a replica with SIGTERM, and count failed requests; the target is zero.',
    ],
    rulesOfThumb: [
      'A local cache is fine if losing it only costs speed, never correctness.',
      'Keep total shutdown time well under the platform grace period; leave headroom for the readiness delay.',
      'If a job must not be lost, it belongs in a durable queue, not a goroutine.',
      'Sticky sessions hide state problems until a node dies; use them as an optimisation, not a crutch.',
    ],
    misconceptions: [
      { myth: 'Stateless means the service has no state.', reality: 'The service has plenty of state; it just lives in databases, caches and queues that outlive any one process.' },
      { myth: '`Shutdown` also stops my background workers.', reality: 'It only closes listeners and waits for HTTP handlers; anything else you started must be stopped by your own code.' },
    ],
    models: ['where-is-the-state', 'what-if-it-fails', 'one-owner-per-resource'],
  },
}
