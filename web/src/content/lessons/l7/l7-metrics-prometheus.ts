import type { Lesson } from '../../../types/content.ts'
import { fence, go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-metrics-prometheus',
  moduleId: 'l7-m13-metrics-observability',
  title: 'Exposing metrics from Go',
  minutes: 14,
  glossary: ['sd-cardinality', 'http-handler', 'middleware', 'sd-red-method'],
  objectives: [
    'Instrument HTTP handlers with RED metrics in a middleware',
    'Capture response status codes by wrapping http.ResponseWriter correctly',
    'Expose metrics with Prometheus client_golang and know what the default registry includes',
    'Use the standard library\'s expvar and runtime/metrics where they fit',
  ],
  skills: ['production', 'backend', 'performance'],
  intro: md(
    "Prometheus pulls (\"scrapes\") metrics over HTTP from each process, typically from `/metrics`, every 15–60 seconds, and stores them as time series. The Go client library, `github.com/prometheus/client_golang`, gives you counters, gauges and histograms that are safe for concurrent use, a registry, and an HTTP handler that renders the text format.",
    "The standard library has two related tools. `expvar` publishes variables as JSON at `/debug/vars`: zero dependencies, handy for quick internal counters. `runtime/metrics` exposes the Go runtime's own measurements (goroutines, heap, GC pauses, scheduler latency) through a stable API. client_golang's Go collector reads from it. The runnable example uses the stdlib; the client_golang code is shown statically because the sandbox has no third-party modules.",
  ),
  analogy: md(
    "Instrumenting a handler is like installing a turnstile with a clicker at a stadium gate: every person going through increments a count, sorted by which gate and whether their ticket scanned. The scraper is the official who walks past every minute and writes down each clicker's reading. The clickers never reset during the match, and the official computes how fast each gate is moving from the difference between readings.",
  ),
  visual: {
    spec: { kind: 'http', props: { routes: ['GET /users/{id}', 'GET /metrics'], middleware: ['metrics', 'logging'] } },
    caption: md(
      "A metrics middleware sits outermost: it starts a timer, increments in-flight, lets the request through the rest of the chain, then records the status and duration under the matched **route pattern**. `/metrics` is just another handler that renders the registry. Conceptual model of a net/http server.",
    ),
  },
  internals: md(
    "### client_golang in a service",
    fence(go`var (
	requests = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "myapp_http_requests_total",
		Help: "HTTP requests by route and status code.",
	}, []string{"route", "code"})

	duration = promauto.NewHistogramVec(prometheus.HistogramOpts{
		Name:    "myapp_http_request_duration_seconds",
		Help:    "HTTP request latency.",
		Buckets: []float64{0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5},
	}, []string{"route"})
)

func metrics(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, code: http.StatusOK}
		next.ServeHTTP(sw, r)
		route := r.Pattern // "GET /users/{id}", bounded
		requests.WithLabelValues(route, strconv.Itoa(sw.code)).Inc()
		duration.WithLabelValues(route).Observe(time.Since(start).Seconds())
	})
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /users/{id}", getUser)
	mux.Handle("GET /metrics", promhttp.Handler())
	log.Fatal(http.ListenAndServe(":8080", metrics(mux)))
}`),
    list(
      "`promauto` registers with the **default registry**, which also includes a Go collector (goroutines, GC, memory via `runtime/metrics`) and a process collector (CPU, RSS, open file descriptors).",
      "`promhttp` also offers ready-made wrappers (`InstrumentHandlerCounter`, `InstrumentHandlerDuration`, `InstrumentHandlerInFlight`).",
      "`WithLabelValues` looks up (or creates) the child series on every call; for hot paths, keep the child (`requests.WithLabelValues(\"GET /health\", \"200\")`) in a variable.",
    ),
    "### Why r.Pattern after next",
    "`http.ServeMux` (Go 1.23+) records the matched pattern in `r.Pattern` while routing. When the middleware wraps the mux, it reads the field after `next.ServeHTTP` returns. If the mux wraps the middleware instead (per-route middleware), `r.Pattern` is already set before the handler runs.",
    "### Capturing the status code",
    "`http.ResponseWriter` doesn't expose the status it sent, so wrap it. Two details matter: a handler that only calls `Write` implicitly sends 200, and only the **first** `WriteHeader` takes effect. A wrapper hides optional interfaces such as `http.Flusher`; `http.ResponseController` (Go 1.20) finds them through an `Unwrap() http.ResponseWriter` method, so add one to wrappers.",
    "### Runtime metrics worth watching",
    list(
      "`/sched/goroutines:goroutines`: steady growth means a goroutine leak.",
      "`/gc/heap/live:bytes` and `/memory/classes/total:bytes`: memory, alongside your `GOMEMLIMIT`.",
      "`/sched/latencies:seconds`: a histogram of time goroutines wait to run; rises under CPU saturation.",
      "`/sched/pauses/total/gc:seconds`: GC stop-the-world pause distribution (it replaced the now-deprecated `/gc/pauses:seconds`).",
    ),
    "`metrics.All()` lists every supported metric with its description and kind, so code doesn't hard-code names that a future Go version may not have.",
  ),
  deepDive: md(
    "### expvar in one line",
    "Importing `expvar` registers `/debug/vars` on `http.DefaultServeMux` and publishes `cmdline` and `memstats` automatically. Variables (`expvar.NewInt`, `NewFloat`, `NewMap`, `NewString`, or anything with a `String() string` returning JSON) appear there. It's ideal for internal tools and quick debugging; Prometheus-based fleets usually standardise on client_golang (or OpenTelemetry metrics, next module) for labels, histograms and scraping.",
    "### Don't expose /metrics publicly",
    "Metrics can leak business data (order rates, error rates) and internal topology. Serve them on a separate internal port or protect the route.",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"expvar"
	"fmt"
	"net/http"
	"net/http/httptest"
	"runtime/metrics"
)

var (
	requests = expvar.NewMap("http_requests_total") // key: "<pattern> <code>"
	inFlight = expvar.NewInt("http_in_flight_requests")
)

type statusRecorder struct {
	http.ResponseWriter
	code int
}

func (s *statusRecorder) WriteHeader(code int) {
	s.code = code
	s.ResponseWriter.WriteHeader(code)
}

func instrument(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		inFlight.Add(1)
		defer inFlight.Add(-1)
		rec := &statusRecorder{ResponseWriter: w, code: http.StatusOK}
		next.ServeHTTP(rec, r)
		pattern := r.Pattern // set by ServeMux while routing
		if pattern == "" {
			pattern = "unmatched"
		}
		requests.Add(fmt.Sprintf("%s %d", pattern, rec.code), 1)
	})
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /users/{id}", func(w http.ResponseWriter, r *http.Request) {
		if r.PathValue("id") == "0" {
			http.Error(w, "no such user", http.StatusNotFound)
			return
		}
		fmt.Fprintln(w, "user", r.PathValue("id"))
	})
	h := instrument(mux)

	for _, path := range []string{"/users/1", "/users/2", "/users/0", "/nope"} {
		h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", path, nil))
	}
	fmt.Println(requests.String())
	fmt.Println("in flight:", inFlight.Value())

	// Go runtime metrics, the source client_golang's Go collector reads.
	s := []metrics.Sample{{Name: "/sched/goroutines:goroutines"}}
	metrics.Read(s)
	fmt.Println(s[0].Value.Kind() == metrics.KindUint64, s[0].Value.Uint64() >= 1)
}`,
    expectedOutput: `{"GET /users/{id} 200": 2, "GET /users/{id} 404": 1, "unmatched 404": 1}
in flight: 0
true true`,
  },
  walkthrough: [
    { lines: [11, 14], text: "`expvar.NewMap` and `NewInt` create and publish variables in one step; they're safe for concurrent use. Importing `expvar` also registers `/debug/vars` on the default mux." },
    { lines: [16, 24], text: "A minimal status-capturing wrapper. (It ignores implicit 200 from `Write` by defaulting `code` to 200; the exercise handles the full rules.)" },
    { lines: [26, 38], text: "The middleware tracks in-flight requests with a deferred decrement, lets the mux route and handle, then counts by `r.Pattern` and status. Unmatched requests get one bounded label instead of their raw path." },
    { lines: [40, 49], text: "A Go 1.22+ pattern with a method and a wildcard. The middleware wraps the whole mux." },
    { lines: [51, 55], text: "`httptest` drives the handler in-process, with no network needed. `expvar.Map.String` renders JSON with keys in sorted order." },
    { lines: [57, 60], text: "`runtime/metrics` reads the goroutine count. The exact value varies, so the program prints only its kind and that it's at least 1." },
  ],
  mistakes: [
    {
      title: 'A wrapper that misses implicit 200s and duplicate WriteHeader calls',
      wrong: go`type statusWriter struct {
	http.ResponseWriter
	code int // zero if the handler only calls Write
}

func (w *statusWriter) WriteHeader(code int) { w.code = code; w.ResponseWriter.WriteHeader(code) }`,
      right: go`func (w *statusWriter) WriteHeader(code int) {
	if !w.wroteHeader {
		w.code, w.wroteHeader = code, true
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusWriter) Write(b []byte) (int, error) {
	if !w.wroteHeader {
		w.code, w.wroteHeader = http.StatusOK, true
	}
	return w.ResponseWriter.Write(b)
}`,
      explanation: "Handlers that just `Write` are recorded with code 0, and a handler that calls `WriteHeader` twice is recorded with the ignored second code. Your error-rate metric is then wrong exactly when you need it.",
    },
    {
      title: 'Creating metrics inside the handler',
      wrong: go`func handler(w http.ResponseWriter, r *http.Request) {
	c := prometheus.NewCounter(prometheus.CounterOpts{Name: "hits_total"})
	prometheus.MustRegister(c) // panics on the second request: duplicate registration
	c.Inc()
}`,
      right: go`var hits = promauto.NewCounter(prometheus.CounterOpts{Name: "hits_total", Help: "Hits."})

func handler(w http.ResponseWriter, r *http.Request) {
	hits.Inc()
}`,
      explanation: "Metrics are long-lived, registered once at startup. Registering per request panics with a duplicate-registration error, and creating unregistered ones counts nothing.",
    },
    {
      title: 'Labelling by raw URL path',
      wrong: go`requests.WithLabelValues(r.URL.Path, code).Inc()`,
      right: go`requests.WithLabelValues(r.Pattern, code).Inc()`,
      explanation: "Each user ID and each random path a scanner hits becomes a new series that never goes away. Use the matched pattern.",
    },
  ],
  bestPractices: [
    "Instrument once, in middleware, with RED metrics keyed by route pattern.",
    "Define metrics as package-level variables registered at startup.",
    "Wrap ResponseWriter carefully (first WriteHeader wins, Write implies 200) and add `Unwrap`.",
    "Keep the Go and process collectors; alert on goroutine growth and scheduler latency.",
    "Serve /metrics on an internal port or behind auth.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which statement about Prometheus collection is correct?',
      options: [
        'Applications push every metric update to Prometheus',
        'Prometheus scrapes each target\'s metrics endpoint periodically and stores the samples',
        'Prometheus reads metrics from application logs',
        'Metrics are only available after the process exits',
      ],
      answer: 1,
      explanation: "Prometheus uses a pull model: it scrapes HTTP endpoints at an interval. (A Pushgateway exists for short-lived batch jobs.)",
    },
    {
      kind: 'mcq',
      prompt: 'A handler writes a body with `fmt.Fprint(w, \"ok\")` and never calls `WriteHeader`. What status does the client receive?',
      options: ['0', '200', '204', '500'],
      answer: 1,
      explanation: "The first `Write` sends an implicit `WriteHeader(http.StatusOK)`. A status-capturing wrapper must account for it.",
    },
    {
      kind: 'findbug',
      prompt: 'The in-flight gauge slowly climbs forever even though traffic is flat. Click the bug.',
      code: go`func inflight(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		inFlight.Add(1)
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
		inFlight.Add(-1)
	})
}`,
      bugLines: [9],
      explanation: "The early return for OPTIONS (and any panic in `next`) skips the decrement. Use `defer inFlight.Add(-1)` immediately after incrementing.",
    },
  ],
  exercises: [
    {
      id: 'l7-metrics-prometheus-ex1',
      title: 'RED middleware with expvar',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Finish the status-capturing writer and the middleware:",
        list(
          "`statusWriter` must record the **first** status code: `WriteHeader` only sets it the first time, and `Write` before any `WriteHeader` implies 200.",
          "`Instrument` wraps the writer, calls `next`, then adds 1 to `reqs` under the key `\"<pattern> <class>\"`, where class is `2xx`, `4xx`, `5xx`… and pattern is `r.Pattern` or `unmatched` when empty. Every 5xx also adds 1 to `errs`.",
        ),
      ),
      starter: go`package main

import (
	"expvar"
	"fmt"
	"net/http"
	"net/http/httptest"
)

// statusWriter remembers the first status code written (200 if the handler
// only calls Write).
type statusWriter struct {
	http.ResponseWriter
	code        int
	wroteHeader bool
}

func (w *statusWriter) WriteHeader(code int) {
	w.code = code // TODO: keep only the first code
	w.ResponseWriter.WriteHeader(code)
}

// TODO: also intercept Write, which implies 200 when WriteHeader was not called.

// Instrument counts requests in reqs under "<pattern> <class>" (class is
// "2xx", "4xx", "5xx", ...; pattern is "unmatched" when empty) and counts
// 5xx responses in errs.
func Instrument(reqs *expvar.Map, errs *expvar.Int, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// TODO: wrap w, call next, then count by pattern and status class.
		next.ServeHTTP(w, r)
	})
}

func main() {
	reqs, errs := new(expvar.Map), new(expvar.Int)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /ok", func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "fine") })
	mux.HandleFunc("GET /boom", func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "boom", http.StatusInternalServerError)
	})
	h := Instrument(reqs, errs, mux)
	for _, p := range []string{"/ok", "/boom", "/ok", "/missing"} {
		h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", p, nil))
	}
	fmt.Println(reqs, errs)
}`,
      solution: go`package main

import (
	"expvar"
	"fmt"
	"net/http"
	"net/http/httptest"
)

// statusWriter remembers the first status code written (200 if the handler
// only calls Write).
type statusWriter struct {
	http.ResponseWriter
	code        int
	wroteHeader bool
}

func (w *statusWriter) WriteHeader(code int) {
	if !w.wroteHeader {
		w.code, w.wroteHeader = code, true
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusWriter) Write(b []byte) (int, error) {
	if !w.wroteHeader {
		w.code, w.wroteHeader = http.StatusOK, true
	}
	return w.ResponseWriter.Write(b)
}

// Instrument counts requests in reqs under "<pattern> <class>" (class is
// "2xx", "4xx", "5xx", ...; pattern is "unmatched" when empty) and counts
// 5xx responses in errs.
func Instrument(reqs *expvar.Map, errs *expvar.Int, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sw := &statusWriter{ResponseWriter: w, code: http.StatusOK}
		next.ServeHTTP(sw, r)
		pattern := r.Pattern
		if pattern == "" {
			pattern = "unmatched"
		}
		reqs.Add(fmt.Sprintf("%s %dxx", pattern, sw.code/100), 1)
		if sw.code >= 500 {
			errs.Add(1)
		}
	})
}

func main() {
	reqs, errs := new(expvar.Map), new(expvar.Int)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /ok", func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "fine") })
	mux.HandleFunc("GET /boom", func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "boom", http.StatusInternalServerError)
	})
	h := Instrument(reqs, errs, mux)
	for _, p := range []string{"/ok", "/boom", "/ok", "/missing"} {
		h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", p, nil))
	}
	fmt.Println(reqs, errs)
}`,
      hints: [
        "Add a `wroteHeader bool` to the wrapper; both `WriteHeader` and `Write` check it.",
        "The class is `code/100` followed by `xx`: `fmt.Sprintf(\"%s %dxx\", pattern, code/100)`.",
        "Read `r.Pattern` **after** `next.ServeHTTP` returns: the mux sets it while routing.",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"expvar"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestInstrument(t *testing.T) {
	reqs, errs := new(expvar.Map), new(expvar.Int)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /items/{id}", func(w http.ResponseWriter, r *http.Request) {
		switch r.PathValue("id") {
		case "bad":
			http.Error(w, "bad id", http.StatusBadRequest)
		case "crash":
			w.WriteHeader(http.StatusServiceUnavailable)
			w.WriteHeader(http.StatusOK) // superfluous; the first code is what the client got
		default:
			fmt.Fprint(w, "item") // implicit 200
		}
	})
	mux.HandleFunc("POST /items", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusCreated)
	})
	h := Instrument(reqs, errs, mux)

	reqsToSend := []struct{ method, path string }{
		{"GET", "/items/1"}, {"GET", "/items/2"}, {"GET", "/items/bad"},
		{"GET", "/items/crash"}, {"POST", "/items"}, {"GET", "/nowhere"},
	}
	for _, rq := range reqsToSend {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(rq.method, rq.path, nil))
	}
	want := map[string]int64{
		"GET /items/{id} 2xx": 2,
		"GET /items/{id} 4xx": 1,
		"GET /items/{id} 5xx": 1,
		"POST /items 2xx":     1,
		"unmatched 4xx":       1,
	}
	got := map[string]int64{}
	reqs.Do(func(kv expvar.KeyValue) { got[kv.Key] = kv.Value.(*expvar.Int).Value() })
	for k, v := range want {
		if got[k] != v {
			t.Errorf("reqs[%q] = %d, want %d (all: %v)", k, got[k], v, reqs)
		}
	}
	if len(got) != len(want) {
		t.Errorf("unexpected keys: %v", reqs)
	}
	if errs.Value() != 1 {
		t.Errorf("errs = %d, want 1 (only the 503)", errs.Value())
	}
}` },
      expectedOutputDescription: '`TestInstrument` passes.',
    },
  ],
  summary: [
    'client_golang provides concurrent-safe metrics, a registry and promhttp.Handler for /metrics.',
    'Instrument in middleware with route-pattern labels; r.Pattern is set by ServeMux (Go 1.23+).',
    'Capture status codes with a wrapper that handles implicit 200 and first-WriteHeader-wins.',
    'expvar publishes JSON at /debug/vars with no dependencies; runtime/metrics exposes runtime internals.',
    'Register metrics once at startup and keep /metrics internal.',
  ],
  furtherReading: [
    { title: 'Prometheus: Instrumenting a Go application', url: 'https://prometheus.io/docs/guides/go-application/', kind: 'official' },
    { title: 'Package github.com/prometheus/client_golang/prometheus', url: 'https://pkg.go.dev/github.com/prometheus/client_golang/prometheus', kind: 'package' },
    { title: 'Package expvar', url: 'https://pkg.go.dev/expvar', kind: 'package' },
    { title: 'Package runtime/metrics', url: 'https://pkg.go.dev/runtime/metrics', kind: 'package' },
  ],
  thinking: {
    model:
      'Instrumentation is a thin skin around every request: one middleware, registered once, that sees each request\'s route pattern, status and duration and folds them into a few shared counters and histograms for Prometheus to read later.',
    questions: [
      'What is the single place every request passes through, so I instrument once?',
      'What will the status label say if the handler never calls `WriteHeader`, or calls it twice?',
      'Is the path label a route pattern or a raw URL?',
      'Are metrics created once at startup, or somewhere on the request path?',
      'Who can reach `/metrics`, and what does it reveal about the service?',
    ],
    approach: [
      'Define the metrics once, as package-level values or in a constructor, and register them.',
      'Wrap the handler in middleware that starts a timer and wraps the `ResponseWriter`.',
      'After the inner handler returns, read the route pattern from the request and the status from the wrapper.',
      'Serve `/metrics` on an internal listener or port.',
      'Drive the handler with `httptest`, scrape the output, and check the series you expect are there.',
    ],
    rulesOfThumb: [
      'Default the recorded status to 200 and let the first `WriteHeader` win, exactly as `net/http` does.',
      'Label by `r.Pattern` (Go 1.23+) or the router\'s template, never by `r.URL.Path`.',
      '`expvar` for a quick internal counter; client_golang once you need labels, histograms or Prometheus scraping.',
    ],
    misconceptions: [
      {
        myth: 'Creating a metric inside a handler is harmless.',
        reality: 'Registering the same metric twice panics with `MustRegister` (or returns an error with `Register`), and an unregistered metric created per request records nothing anyone can scrape.',
      },
      {
        myth: 'A `ResponseWriter` wrapper only needs to override `WriteHeader`.',
        reality: 'Handlers that only call `Write` send an implicit 200, and a wrapper hides optional interfaces such as `http.Flusher` unless it also offers `Unwrap` for `http.ResponseController`.',
      },
    ],
    models: ['boundaries-and-contracts', 'predict-then-check'],
  },
}
