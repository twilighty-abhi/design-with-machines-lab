import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-k8s-probes-shutdown',
  moduleId: 'l7-m18-kubernetes',
  title: 'Probes and graceful termination',
  minutes: 14,
  objectives: [
    'Distinguish startup, liveness and readiness probes and what each should check',
    'Implement /livez and /readyz handlers in Go and test them with httptest',
    'Explain the pod termination sequence and why a drain delay is needed before Shutdown',
    'Fit the drain delay and shutdown timeout inside terminationGracePeriodSeconds',
  ],
  skills: ['production', 'cloud', 'reliability'],
  intro: md(
    "Kubernetes can't see inside your process. It learns about it through **probes**: HTTP requests (or TCP connects, gRPC calls or commands) the kubelet makes on a schedule. Each probe answers a different question, and mixing them up causes outages:",
    "- **Startup**: has the process finished starting? Until it succeeds, the other probes are disabled.\n- **Liveness**: is the process stuck beyond recovery? Failing it gets the container **restarted**.\n- **Readiness**: should this pod receive traffic right now? Failing it removes the pod from Service endpoints, **without** restarting it.",
    "The other half is shutdown. Every deploy, scale-down and node drain terminates pods. If the Go process exits while load balancers still send it requests, or while requests are in flight, users see errors. Done right, a rolling update produces zero failed requests.",
  ),
  analogy: md(
    "A restaurant at closing time. Readiness is the OPEN sign: you flip it to CLOSED first so no new guests come in. Liveness is whether the chef is conscious; if not, the manager replaces him, which is drastic, so you only do it when there's no other way. Graceful termination is closing properly: turn the sign, wait for guests already walking in from the car park, finish serving the tables you have, then lock up. Locking the door the instant the manager says \"we're closing\" leaves guests mid-meal.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'deployment-rollout' } },
    caption: md(
      "A rolling update in a conceptual model. New pods receive traffic only once their readiness probe passes; old pods are terminated one by one. Watch an old pod: it's removed from endpoints, gets `SIGTERM`, drains, and exits. If readiness passed too early, or the old pod exited before draining, requests would fail during the rollout.",
    ),
  },
  internals: md(
    "### What each probe should check",
    "- **Liveness** should check only the process itself: \"can my HTTP server respond?\" A handler that returns 200 is usually enough. **Never** check dependencies in liveness: if the database goes down, every pod fails liveness, every pod is restarted, and you've turned a database outage into a restart storm that also drops cached state.\n- **Readiness** answers \"can I serve useful traffic?\" It fails during startup (until caches are warm), while draining, and optionally when a **pod-local** prerequisite is missing. Checking a shared dependency (the one database every pod uses) in readiness makes all pods unready at once, so the Service has no endpoints and clients get connection errors instead of your graceful 503s. Do it only if failing fast is truly better than serving degraded responses.\n- **Startup** protects slow starters: with `failureThreshold: 30` and `periodSeconds: 2`, a pod has 60 s to start before liveness takes over.",
    "### The termination sequence",
    "When a pod is deleted (rollout, scale-down, drain):",
    "1. The pod is marked Terminating. The EndpointSlice controller stops listing it as ready, and kube-proxy, ingress controllers and service meshes learn about that **asynchronously**, typically within a second or a few.\n2. At the same time, the kubelet runs the container's `preStop` hook, if any, then sends `SIGTERM`.\n3. After `terminationGracePeriodSeconds` (default 30) from the start of termination, anything still running gets `SIGKILL`.",
    "Because step 1 propagates asynchronously, new requests can arrive **after** `SIGTERM`. If the Go server calls `Shutdown` immediately, it closes its listener and those requests get connection refused. So the process (or a `preStop` hook) waits a few seconds first, then calls `http.Server.Shutdown`, which stops accepting new connections, closes idle ones, and waits for active requests to finish or for its context to expire.",
    "Budget: `drain delay + shutdown timeout + cleanup < terminationGracePeriodSeconds`. For example 5 s + 20 s < 30 s.",
    "### Go details",
    "`Shutdown` does not wait for hijacked connections (WebSockets) or for goroutines you started; track those yourself (`RegisterOnShutdown`, a `sync.WaitGroup`). After `Shutdown` is called, `ListenAndServe` returns `http.ErrServerClosed` immediately, so `main` must wait for `Shutdown` to return, not for `ListenAndServe`.",
  ),
  deepDive: md(
    "### Probe configuration",
    fence(`spec:
  terminationGracePeriodSeconds: 30
  containers:
    - name: api
      image: registry.example.com/orders-api:1.4.2
      ports:
        - name: http
          containerPort: 8080
      startupProbe:
        httpGet:
          path: /livez
          port: http
        periodSeconds: 2
        failureThreshold: 30
      livenessProbe:
        httpGet:
          path: /livez
          port: http
        periodSeconds: 10
        failureThreshold: 3
      readinessProbe:
        httpGet:
          path: /readyz
          port: http
        periodSeconds: 5
        failureThreshold: 2`, 'yaml fragment'),
    "Any status from 200 to 399 counts as success for an `httpGet` probe. Keep probe handlers cheap and fast: they run every few seconds on every pod, and the default `timeoutSeconds` is 1.",
    "### main with a drain delay",
    fence(`func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()

	probes := &Probes{}
	srv := &http.Server{Addr: ":8080", Handler: routes(probes)}
	go func() {
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	warmUp()
	probes.started.Store(true)

	<-ctx.Done()
	probes.draining.Store(true)
	time.Sleep(5 * time.Second) // let endpoint removal propagate

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("forced shutdown: %v", err)
	}
	// flush telemetry, close DB pools, etc.
}`),
    "Alternatively, put the delay in the manifest with a `preStop` hook. The `sleep` action needs no shell in the image (enabled by default since Kubernetes v1.30); an `exec` hook running `sleep` would fail on distroless:",
    fence(`lifecycle:
  preStop:
    sleep:
      seconds: 5`, 'yaml fragment'),
    "### Why also fail readiness while draining?",
    "Kubernetes already stops routing Service traffic to a terminating pod. Failing `/readyz` while draining additionally helps load balancers and meshes that health-check your pods directly, and it makes the state visible in `kubectl get pods`. It's cheap insurance.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"time"
)

type Probes struct {
	started  atomic.Bool // set once caches are warm, migrations checked, etc.
	draining atomic.Bool // set when SIGTERM arrives
}

// Livez answers "is the process healthy?" It never checks dependencies.
func (p *Probes) Livez(w http.ResponseWriter, r *http.Request) {
	fmt.Fprintln(w, "ok")
}

// Readyz answers "should this pod receive new traffic right now?"
func (p *Probes) Readyz(w http.ResponseWriter, r *http.Request) {
	switch {
	case p.draining.Load():
		http.Error(w, "draining", http.StatusServiceUnavailable)
	case !p.started.Load():
		http.Error(w, "starting", http.StatusServiceUnavailable)
	default:
		fmt.Fprintln(w, "ready")
	}
}

func status(c *http.Client, url string) string {
	resp, err := c.Get(url)
	if err != nil {
		return err.Error()
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	return fmt.Sprintf("%d %s", resp.StatusCode, body)
}

func main() {
	p := &Probes{}
	inHandler := make(chan struct{})
	release := make(chan struct{})

	mux := http.NewServeMux()
	mux.HandleFunc("GET /livez", p.Livez)
	mux.HandleFunc("GET /readyz", p.Readyz)
	mux.HandleFunc("GET /orders", func(w http.ResponseWriter, r *http.Request) {
		close(inHandler)
		<-release // a slow request that is in flight during shutdown
		fmt.Fprintln(w, "order list")
	})
	srv := httptest.NewServer(mux)
	c := srv.Client()

	fmt.Print("starting  readyz: ", status(c, srv.URL+"/readyz"))
	p.started.Store(true)
	fmt.Print("started   readyz: ", status(c, srv.URL+"/readyz"))

	slow := make(chan string)
	go func() { slow <- status(c, srv.URL+"/orders") }()
	<-inHandler

	// SIGTERM: fail readiness first, so endpoints stop routing to us.
	p.draining.Store(true)
	fmt.Print("SIGTERM   readyz: ", status(c, srv.URL+"/readyz"))
	fmt.Print("SIGTERM   livez:  ", status(c, srv.URL+"/livez"))

	// (In production: sleep a few seconds here for endpoint removal to propagate.)
	done := make(chan error)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		done <- srv.Config.Shutdown(ctx) // stop accepting, wait for in-flight
	}()
	time.Sleep(50 * time.Millisecond) // let Shutdown close the listener
	close(release)                    // the in-flight request finishes

	fmt.Print("in-flight request: ", <-slow)
	fmt.Println("shutdown error:", <-done)
}`,
    expectedOutput: `starting  readyz: 503 starting
started   readyz: 200 ready
SIGTERM   readyz: 503 draining
SIGTERM   livez:  200 ok
in-flight request: 200 order list
shutdown error: <nil>`,
  },
  walkthrough: [
    { lines: [13, 21], text: "Two atomic flags hold the pod's state, read by probe handlers on other goroutines. `Livez` checks nothing but the fact that the server can answer: that's what liveness is for." },
    { lines: [23, 33], text: "`Readyz` fails while starting and while draining. `http.Error` writes the status and a text body with a trailing newline, which is what the probe (and our output) sees." },
    { lines: [50, 59], text: "A real `net/http` server on a loopback port via `httptest.NewServer`. The `/orders` handler blocks until released, standing in for a slow request that is still running when termination starts." },
    { lines: [61, 63], text: "Readiness is 503 until startup work is done, so the Service won't send traffic to a cold pod during a rollout." },
    { lines: [65, 72], text: "A request is now in flight. `SIGTERM` arrives (simulated): readiness flips to 503 while liveness stays 200. Failing liveness here would get the container restarted instead of drained." },
    { lines: [74, 82], text: "`Shutdown` closes the listener and waits for active requests, bounded by its context. The in-flight request is then released and completes. In production a drain delay of a few seconds comes before `Shutdown`." },
    { lines: [84, 85], text: "The in-flight request got a full 200 response, and `Shutdown` returned `nil` because everything finished before its 5 s deadline. Had the deadline passed, it would return `context.DeadlineExceeded` and you'd log it." },
  ],
  mistakes: [
    {
      title: 'Checking the database in the liveness probe',
      wrong: `func livez(w http.ResponseWriter, r *http.Request) {
	if err := db.PingContext(r.Context()); err != nil {
		http.Error(w, "db down", http.StatusServiceUnavailable)
		return
	}
	fmt.Fprintln(w, "ok")
}`,
      right: `func livez(w http.ResponseWriter, r *http.Request) {
	fmt.Fprintln(w, "ok")
}`,
      explanation: "A database blip fails liveness on every pod, and Kubernetes restarts all of them. Restarting can't fix the database, and the restarts make recovery slower (cold caches, connection storms). Liveness should only detect a stuck process.",
    },
    {
      title: 'Calling Shutdown the moment SIGTERM arrives',
      wrong: `<-ctx.Done()
srv.Shutdown(shutdownCtx)`,
      right: `<-ctx.Done()
probes.draining.Store(true)
time.Sleep(5 * time.Second)
srv.Shutdown(shutdownCtx)`,
      explanation: "Endpoint removal reaches kube-proxy and ingress controllers asynchronously, so a few requests still arrive after `SIGTERM`. With an immediate `Shutdown`, the listener is closed and those requests fail with connection refused or 502. Wait briefly first (in code or with a `preStop` sleep).",
    },
    {
      title: 'A shutdown budget longer than the grace period',
      wrong: `# terminationGracePeriodSeconds: 30 (default)
time.Sleep(15 * time.Second)
ctx, _ := context.WithTimeout(context.Background(), 30*time.Second)
srv.Shutdown(ctx)`,
      right: `terminationGracePeriodSeconds: 45
# 5s delay + 30s shutdown + cleanup < 45s`,
      explanation: "The grace period counts from the start of termination, including `preStop`. If the delay plus shutdown timeout exceeds it, the kubelet sends `SIGKILL` mid-drain and you lose exactly the requests you were trying to save, plus any cleanup such as flushing traces.",
    },
    {
      title: 'Returning from main when ListenAndServe returns',
      wrong: `go func() { <-ctx.Done(); srv.Shutdown(context.Background()) }()
log.Fatal(srv.ListenAndServe())`,
      right: `go func() { /* ListenAndServe, ignore ErrServerClosed */ }()
<-ctx.Done()
srv.Shutdown(shutdownCtx) // main waits here`,
      explanation: "`ListenAndServe` returns `http.ErrServerClosed` as soon as `Shutdown` **starts**. If `main` exits then (here via `log.Fatal`), in-flight requests are killed. `main` must block on `Shutdown` itself.",
    },
  ],
  bestPractices: [
    "Keep liveness trivial; use readiness for startup and draining, and think hard before putting shared dependencies in it.",
    "Use a startup probe for slow-starting services instead of a long liveness `initialDelaySeconds`.",
    "On SIGTERM: fail readiness, wait a few seconds, then `Shutdown` with a deadline, then clean up.",
    "Size `terminationGracePeriodSeconds` to cover drain delay + shutdown timeout + cleanup.",
    "Test probe handlers with `httptest`, and test the full shutdown path, including an in-flight request.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'The shared Postgres database is down for 2 minutes. Your readiness probe pings it; liveness does not. What happens?',
      options: [
        'All pods are restarted repeatedly',
        'All pods become unready, the Service has no endpoints, and clients get connection errors instead of your 503 responses',
        'Nothing; readiness is only checked at startup',
        'Only one pod at a time is removed from the Service',
      ],
      answer: 1,
      explanation: "Readiness failures remove pods from endpoints without restarts, but because the dependency is shared, every pod fails together. That may or may not be what you want; often serving fast, explicit errors is better.",
    },
    {
      kind: 'mcq',
      prompt: 'Why should a Go service wait a few seconds after SIGTERM before calling `http.Server.Shutdown`?',
      options: [
        'To let the garbage collector finish',
        'Because SIGTERM is delivered before the pod is removed from load balancers, and that removal propagates asynchronously',
        'Because Shutdown is not safe to call immediately',
        'To give liveness probes time to fail',
      ],
      answer: 1,
      explanation: "Endpoint updates reach every proxy and load balancer with some delay. Requests routed in that window would hit a closed listener.",
    },
    {
      kind: 'findbug',
      prompt: 'During every rollout, a few requests fail with "connection reset". Click the line that ends the process too early.',
      code: `func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM)
	defer stop()
	srv := &http.Server{Addr: ":8080", Handler: mux}
	go func() {
		<-ctx.Done()
		time.Sleep(5 * time.Second)
		sctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		srv.Shutdown(sctx)
	}()
	if err := srv.ListenAndServe(); err != nil {
		log.Fatal(err)
	}
}`,
      bugLines: [13],
      explanation: "When `Shutdown` starts, `ListenAndServe` immediately returns `http.ErrServerClosed`, and `log.Fatal` exits the process while requests are still being served. Ignore `ErrServerClosed` and make `main` wait for `Shutdown` to return.",
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about `http.Server.Shutdown` is correct?',
      options: [
        'It forcibly closes active connections immediately',
        'It stops accepting new connections and waits for active requests, until its context expires',
        'It also waits for WebSocket (hijacked) connections to close',
        'It waits for every goroutine the handlers started',
      ],
      answer: 1,
      explanation: "Shutdown closes listeners and idle connections, then waits for active ones to become idle. It does not track hijacked connections or your own goroutines; use `RegisterOnShutdown` and your own synchronization for those.",
    },
  ],
  exercises: [
    {
      id: 'l7-k8s-probes-shutdown-ex1',
      title: 'A readiness handler with checks and timeouts',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `(*Readiness).ServeHTTP`:",
        "- While `Draining` is true: `503` with body `draining` (use `http.Error`), and don't run any checks.\n- Otherwise run every check in `Checks`, each with its own context derived from the request's context with `Timeout` applied (`context.WithTimeout`). A check that returns an error, including a timeout, has failed.\n- If any failed: `503` with body `failed: ` plus the failing names **sorted** and joined with commas, for example `failed: cache,queue`.\n- Otherwise `200` with body `ready` and a newline.",
        "Map iteration order is random, so sorting is what makes the response deterministic.",
      ),
      starter: `package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"time"
)

type Readiness struct {
	Draining atomic.Bool
	Checks   map[string]func(context.Context) error
	Timeout  time.Duration // per check
}

// ServeHTTP reports 503 "draining" while draining, 503 "failed: a,b" (sorted
// names) if any check fails or times out, and 200 "ready" otherwise.
func (rd *Readiness) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// TODO: 503 "draining" while draining; run every check with its own
	// timeout context; 503 "failed: <sorted,names>" if any fail.
	fmt.Fprintln(w, "ready")
}

func main() {
	rd := &Readiness{
		Timeout: 50 * time.Millisecond,
		Checks: map[string]func(context.Context) error{
			"db":    func(ctx context.Context) error { return nil },
			"cache": func(ctx context.Context) error { return errors.New("dial tcp: connection refused") },
		},
	}
	rec := httptest.NewRecorder()
	rd.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/readyz", nil))
	fmt.Print(rec.Code, " ", rec.Body.String())
}`,
      solution: `package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync/atomic"
	"time"
)

type Readiness struct {
	Draining atomic.Bool
	Checks   map[string]func(context.Context) error
	Timeout  time.Duration // per check
}

// ServeHTTP reports 503 "draining" while draining, 503 "failed: a,b" (sorted
// names) if any check fails or times out, and 200 "ready" otherwise.
func (rd *Readiness) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if rd.Draining.Load() {
		http.Error(w, "draining", http.StatusServiceUnavailable)
		return
	}
	var failed []string
	for name, check := range rd.Checks {
		ctx, cancel := context.WithTimeout(r.Context(), rd.Timeout)
		err := check(ctx)
		cancel()
		if err != nil {
			failed = append(failed, name)
		}
	}
	if len(failed) > 0 {
		slices.Sort(failed)
		http.Error(w, "failed: "+strings.Join(failed, ","), http.StatusServiceUnavailable)
		return
	}
	fmt.Fprintln(w, "ready")
}

func main() {
	rd := &Readiness{
		Timeout: 50 * time.Millisecond,
		Checks: map[string]func(context.Context) error{
			"db":    func(ctx context.Context) error { return nil },
			"cache": func(ctx context.Context) error { return errors.New("dial tcp: connection refused") },
		},
	}
	rec := httptest.NewRecorder()
	rd.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/readyz", nil))
	fmt.Print(rec.Code, " ", rec.Body.String())
}`,
      hints: [
        "`ctx, cancel := context.WithTimeout(r.Context(), rd.Timeout)`, call the check, then `cancel()` right away (not `defer` inside a loop).",
        "Collect failing names in a slice, then `slices.Sort(failed)` and `strings.Join(failed, \",\")`.",
        "`http.Error(w, msg, http.StatusServiceUnavailable)` writes the status and `msg` followed by a newline.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func get(rd *Readiness) (int, string) {
	rec := httptest.NewRecorder()
	rd.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/readyz", nil))
	return rec.Code, rec.Body.String()
}

func ok(context.Context) error   { return nil }
func fail(context.Context) error { return errors.New("down") }

// hang blocks until its context is done (or 3s pass), like a check
// against a host that never answers.
func hang(ctx context.Context) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(3 * time.Second):
		return errors.New("hung for 3s")
	}
}

func TestReady(t *testing.T) {
	rd := &Readiness{Timeout: time.Second, Checks: map[string]func(context.Context) error{"db": ok, "cache": ok}}
	if code, body := get(rd); code != 200 || body != "ready\\n" {
		t.Fatalf("got %d %q, want 200 \\"ready\\\\n\\"", code, body)
	}
}

func TestNoChecks(t *testing.T) {
	rd := &Readiness{Timeout: time.Second}
	if code, _ := get(rd); code != 200 {
		t.Fatalf("got %d, want 200 with no checks", code)
	}
}

func TestFailedSorted(t *testing.T) {
	rd := &Readiness{Timeout: time.Second, Checks: map[string]func(context.Context) error{
		"queue": fail, "db": ok, "cache": fail,
	}}
	for range 5 { // map order varies; output must not
		if code, body := get(rd); code != 503 || body != "failed: cache,queue\\n" {
			t.Fatalf("got %d %q, want 503 \\"failed: cache,queue\\\\n\\"", code, body)
		}
	}
}

func TestTimeout(t *testing.T) {
	rd := &Readiness{Timeout: 20 * time.Millisecond, Checks: map[string]func(context.Context) error{"slowdb": hang, "db": ok}}
	start := time.Now()
	code, body := get(rd)
	if code != 503 || body != "failed: slowdb\\n" {
		t.Fatalf("got %d %q, want 503 \\"failed: slowdb\\\\n\\"", code, body)
	}
	if d := time.Since(start); d > 2*time.Second {
		t.Fatalf("took %v; each check must get a context with Timeout", d)
	}
}

func TestDraining(t *testing.T) {
	called := false
	rd := &Readiness{Timeout: time.Second, Checks: map[string]func(context.Context) error{
		"db": func(context.Context) error { called = true; return nil },
	}}
	rd.Draining.Store(true)
	if code, body := get(rd); code != 503 || body != "draining\\n" {
		t.Fatalf("got %d %q, want 503 \\"draining\\\\n\\"", code, body)
	}
	if called {
		t.Fatal("checks should not run while draining")
	}
}` },
      expectedOutputDescription: 'All five tests pass, including the timeout test, which must finish well under 2 seconds.',
    },
  ],
  summary: [
    'Startup gates the other probes, liveness failures restart the container, readiness failures only remove it from endpoints.',
    'Liveness should never depend on shared dependencies; readiness should reflect startup and draining.',
    'Endpoint removal is asynchronous, so after SIGTERM wait a few seconds before calling Shutdown.',
    'http.Server.Shutdown stops accepting and waits for in-flight requests; main must wait for it, not for ListenAndServe.',
    'Drain delay + shutdown timeout + cleanup must fit inside terminationGracePeriodSeconds.',
  ],
  furtherReading: [
    { title: 'Kubernetes: Configure liveness, readiness and startup probes', url: 'https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/', kind: 'official' },
    { title: 'Kubernetes: Pod lifecycle (termination of pods)', url: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination', kind: 'official' },
    { title: 'Kubernetes: Container lifecycle hooks', url: 'https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/', kind: 'official' },
    { title: 'Package net/http: Server.Shutdown', url: 'https://pkg.go.dev/net/http#Server.Shutdown', kind: 'package' },
  ],
  glossary: ['graceful-shutdown', 'httptest', 'context', 'sd-probe', 'sd-pod', 'sd-rolling-update', 'sd-connection-draining', 'sd-pid-1'],
  thinking: {
    model:
      'Each probe asks a different question with a different penalty: startup asks "are you up yet?", liveness asks "should I restart you?" and readiness asks "should I send you traffic?". Shutdown is readiness in reverse: stop receiving traffic first, finish what you have, then exit.',
    questions: [
      'If this check fails, is restarting the container the right fix, or only pausing its traffic?',
      'Does the liveness probe depend on anything shared, like the database, that could fail every pod at once?',
      'After SIGTERM, how long until endpoints and load balancers stop sending new requests?',
      'Does `main` wait for `Shutdown` to finish, rather than returning as soon as `ListenAndServe` does?',
      'Do drain delay plus shutdown timeout plus cleanup fit inside `terminationGracePeriodSeconds`?',
    ],
    approach: [
      'Make liveness check only the process itself: can it serve a trivial request?',
      'Make readiness reflect startup and draining, and only carefully any dependency.',
      'On SIGTERM: report not ready, wait a few seconds for endpoint removal, then call `Shutdown` with a timeout.',
      'Add up the time budget and set the grace period to cover it with margin.',
      'Test the handlers with `httptest`, and the whole path with a rolling restart under load while counting errors.',
    ],
    rulesOfThumb: [
      'Liveness never checks dependencies; a database outage should not restart every pod.',
      'Expect to need a drain delay of a few seconds before `Shutdown`, because endpoint removal is asynchronous.',
      'Use a startup probe for slow starters instead of a long liveness initial delay.',
      'Zero failed requests during a rolling restart under load is the test that matters.',
    ],
    misconceptions: [
      {
        myth: 'Kubernetes stops sending traffic before it sends SIGTERM.',
        reality: 'Endpoint removal and SIGTERM happen concurrently, so new requests can still arrive for a moment after the signal.',
      },
      {
        myth: 'A failing readiness probe restarts the pod.',
        reality: 'It only removes the pod from Service endpoints. Only liveness (and startup) failures restart the container.',
      },
    ],
    models: ['what-if-it-fails', 'blast-radius'],
  },
}
