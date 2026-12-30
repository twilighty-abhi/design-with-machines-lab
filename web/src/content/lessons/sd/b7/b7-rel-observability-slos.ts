import type { Lesson } from '../../../../types/content.ts'
import type { ArchDesign } from '../../../../types/viz.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"bytes"
	"fmt"
	"log/slog"
	"math"
	"slices"
	"time"
)

// Histogram with cumulative "le" (less-or-equal) buckets, like Prometheus.
type Histogram struct {
	Bounds []float64 // upper bounds in ms; +Inf is implicit
	Counts []int     // Counts[i] = observations <= Bounds[i] (last = +Inf)
	Total  int
}

func NewHistogram(bounds ...float64) *Histogram {
	return &Histogram{Bounds: bounds, Counts: make([]int, len(bounds)+1)}
}

func (h *Histogram) Observe(ms float64) {
	h.Total++
	for i, b := range h.Bounds {
		if ms <= b {
			h.Counts[i]++
		}
	}
	h.Counts[len(h.Bounds)]++
}

// Quantile estimates q by linear interpolation inside the bucket that holds it.
func (h *Histogram) Quantile(q float64) float64 {
	rank := q * float64(h.Total)
	lower, prev := 0.0, 0
	for i, b := range h.Bounds {
		if float64(h.Counts[i]) >= rank {
			return lower + (b-lower)*(rank-float64(prev))/float64(h.Counts[i]-prev)
		}
		lower, prev = b, h.Counts[i]
	}
	return lower // in the +Inf bucket: best we can say is "above the last bound"
}

func main() {
	// 1. Structured logs: JSON with a fixed time so this output is deterministic.
	var buf bytes.Buffer
	fixed := time.Date(2026, 12, 23, 10, 0, 0, 0, time.UTC)
	logger := slog.New(slog.NewJSONHandler(&buf, &slog.HandlerOptions{
		ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey && len(groups) == 0 {
				a.Value = slog.TimeValue(fixed)
			}
			return a
		},
	})).With("service", "checkout")
	logger.Info("request", "route", "/orders/{id}", "status", 200, "duration_ms", 12,
		"trace_id", "4bf92f3577b34da6a3ce929d0e0e4736")
	logger.Error("request", "route", "/pay", "status", 503, "duration_ms", 950,
		slog.Group("err", "kind", "upstream_timeout", "dep", "payments"))
	fmt.Print(buf.String())

	// 2. Latency: 1000 requests, mostly fast with a slow tail.
	h := NewHistogram(25, 50, 100, 250, 500, 1000)
	var samples []float64
	for i := range 1000 {
		ms := float64(10 + i%40) // 10..49 ms
		if i%50 == 0 {
			ms = float64(300 + i/2) // 20 slow requests (2%): 300..775 ms
		}
		samples = append(samples, ms)
		h.Observe(ms)
	}
	slices.Sort(samples)
	exact := samples[int(math.Ceil(0.99*float64(len(samples))))-1] // nearest-rank
	fmt.Println("buckets le=25,50,100,250,500,1000,+Inf:", h.Counts)
	fmt.Printf("p50=%.0fms exact p99=%.0fms histogram p99≈%.0fms\\n", samples[499], exact, h.Quantile(0.99))

	// 3. SLO: 99.9% of requests succeed over 30 days.
	const slo = 0.999
	total, failed := 2_000_000.0, 1_200.0
	budget := (1 - slo) * total
	fmt.Printf("error budget: %.0f failures, used %.0f%%, remaining %.0f%%\\n",
		budget, 100*failed/budget, 100*(1-failed/budget))

	// Burn rate over the last hour: observed error ratio / allowed error ratio.
	lastHourTotal, lastHourFailed := 5_000.0, 72.0
	burn := (lastHourFailed / lastHourTotal) / (1 - slo)
	fmt.Printf("1h burn rate: %.1f (page if >= 14.4)\\n", burn)
}`

const budgetStarter = `package main

import "fmt"

// ErrorBudgetRemaining returns the fraction of the error budget left for an
// availability SLO (e.g. 0.999) after total requests with failed failures.
// 1 = untouched, 0 = exactly used up, negative = SLO violated.
// With no traffic the budget is untouched.
func ErrorBudgetRemaining(sloTarget float64, total, failed int) float64 {
	// TODO
	return 0
}

// BurnRate is how fast the budget is being spent in a window: the observed
// error ratio divided by the allowed error ratio (1 - sloTarget).
// 1 means "exactly on track to use the whole budget by the end of the period".
// With no traffic the burn rate is 0.
func BurnRate(sloTarget float64, total, failed int) float64 {
	// TODO
	return 0
}

func main() {
	fmt.Printf("%.2f\\n", ErrorBudgetRemaining(0.999, 1_000_000, 250))
	fmt.Printf("%.1f\\n", BurnRate(0.999, 10_000, 144))
}
`

const budgetSolution = `package main

import "fmt"

// ErrorBudgetRemaining returns the fraction of the error budget left for an
// availability SLO (e.g. 0.999) after total requests with failed failures.
// 1 = untouched, 0 = exactly used up, negative = SLO violated.
// With no traffic the budget is untouched.
func ErrorBudgetRemaining(sloTarget float64, total, failed int) float64 {
	if total == 0 {
		return 1
	}
	allowed := (1 - sloTarget) * float64(total)
	return 1 - float64(failed)/allowed
}

// BurnRate is how fast the budget is being spent in a window: the observed
// error ratio divided by the allowed error ratio (1 - sloTarget).
// 1 means "exactly on track to use the whole budget by the end of the period".
// With no traffic the burn rate is 0.
func BurnRate(sloTarget float64, total, failed int) float64 {
	if total == 0 {
		return 0
	}
	return (float64(failed) / float64(total)) / (1 - sloTarget)
}

func main() {
	fmt.Printf("%.2f\\n", ErrorBudgetRemaining(0.999, 1_000_000, 250))
	fmt.Printf("%.1f\\n", BurnRate(0.999, 10_000, 144))
}
`

const budgetTest = `package main

import (
	"math"
	"testing"
)

func near(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func TestErrorBudgetRemaining(t *testing.T) {
	tests := []struct {
		slo           float64
		total, failed int
		want          float64
	}{
		{0.999, 1_000_000, 0, 1},
		{0.999, 1_000_000, 250, 0.75},
		{0.999, 1_000_000, 1_000, 0},
		{0.999, 1_000_000, 1_500, -0.5},
		{0.99, 10_000, 40, 0.6},
		{0.999, 0, 0, 1},
	}
	for _, tt := range tests {
		if got := ErrorBudgetRemaining(tt.slo, tt.total, tt.failed); !near(got, tt.want) {
			t.Errorf("ErrorBudgetRemaining(%v, %d, %d) = %v, want %v", tt.slo, tt.total, tt.failed, got, tt.want)
		}
	}
}

func TestBurnRate(t *testing.T) {
	tests := []struct {
		slo           float64
		total, failed int
		want          float64
	}{
		{0.999, 10_000, 10, 1},
		{0.999, 10_000, 144, 14.4},
		{0.999, 10_000, 60, 6},
		{0.99, 1_000, 5, 0.5},
		{0.999, 0, 0, 0},
	}
	for _, tt := range tests {
		if got := BurnRate(tt.slo, tt.total, tt.failed); !near(got, tt.want) {
			t.Errorf("BurnRate(%v, %d, %d) = %v, want %v", tt.slo, tt.total, tt.failed, got, tt.want)
		}
	}
}
`

const loggerStarter = `package main

import (
	"io"
	"log/slog"
	"os"
)

// NewLogger returns a JSON logger for w that drops the time attribute
// (so output is reproducible) and redacts secrets: any attribute whose key
// is "password", "token" or "authorization" (any case, at any group depth)
// has its value replaced with "[REDACTED]".
func NewLogger(w io.Writer) *slog.Logger {
	// TODO: use slog.HandlerOptions{ReplaceAttr: ...}
	return slog.New(slog.NewJSONHandler(w, nil))
}

func main() {
	log := NewLogger(os.Stdout)
	log.Info("login", "user", "ada", "password", "hunter2")
}
`

const loggerSolution = `package main

import (
	"io"
	"log/slog"
	"os"
	"strings"
)

// NewLogger returns a JSON logger for w that drops the time attribute
// (so output is reproducible) and redacts secrets: any attribute whose key
// is "password", "token" or "authorization" (any case, at any group depth)
// has its value replaced with "[REDACTED]".
func NewLogger(w io.Writer) *slog.Logger {
	return slog.New(slog.NewJSONHandler(w, &slog.HandlerOptions{
		ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey && len(groups) == 0 {
				return slog.Attr{} // an empty Attr is dropped
			}
			switch strings.ToLower(a.Key) {
			case "password", "token", "authorization":
				return slog.String(a.Key, "[REDACTED]")
			}
			return a
		},
	}))
}

func main() {
	log := NewLogger(os.Stdout)
	log.Info("login", "user", "ada", "password", "hunter2")
}
`

const loggerTest = `package main

import (
	"bytes"
	"log/slog"
	"strings"
	"testing"
)

func TestRedactsAndDropsTime(t *testing.T) {
	var buf bytes.Buffer
	log := NewLogger(&buf)
	log.Info("login", "user", "ada", "password", "hunter2")
	log.With("Token", "t-123").Warn("call", slog.Group("req", "Authorization", "Bearer abc", "path", "/v1/pay"))
	log.Debug("hidden") // below the default Info level

	want := strings.Join([]string{
		\`{"level":"INFO","msg":"login","user":"ada","password":"[REDACTED]"}\`,
		\`{"level":"WARN","msg":"call","Token":"[REDACTED]","req":{"Authorization":"[REDACTED]","path":"/v1/pay"}}\`,
	}, "\\n") + "\\n"
	if got := buf.String(); got != want {
		t.Errorf("log output:\\n%s\\nwant:\\n%s", got, want)
	}
}

func TestKeepsOrdinaryFields(t *testing.T) {
	var buf bytes.Buffer
	NewLogger(&buf).Error("request", "status", 503, "token_count", 7)
	want := \`{"level":"ERROR","msg":"request","status":503,"token_count":7}\` + "\\n"
	if got := buf.String(); got != want {
		t.Errorf("got %s want %s", got, want)
	}
}
`

const traceDesign: ArchDesign = {
  nodes: [
    { id: 'client', kind: 'client', label: 'Browser', x: 60, y: 260 },
    { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 240, y: 260, replicas: 2 },
    { id: 'api', kind: 'go-service', label: 'checkout (Go)', x: 440, y: 260, replicas: 3, config: { span: 'POST /checkout (SERVER)' } },
    { id: 'pay', kind: 'microservice', label: 'payments (Go)', x: 660, y: 140, replicas: 2, config: { span: 'Charge (SERVER)', lb: 'gRPC client-side via DNS' } },
    { id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 660, y: 380, replicas: 2, config: { span: 'INSERT orders (CLIENT, from checkout)' } },
    { id: 'col', kind: 'monitoring', label: 'OTel Collector', x: 440, y: 500, replicas: 2 },
  ],
  edges: [
    { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
    { id: 'e2', from: 'lb', to: 'api', protocol: 'http', label: 'traceparent: 00-4bf9…4736-00f0…02b7-01' },
    { id: 'e3', from: 'api', to: 'pay', protocol: 'grpc', label: 'same trace id, new parent span id' },
    { id: 'e4', from: 'api', to: 'db', protocol: 'sql' },
    { id: 'e5', from: 'pay', to: 'db', protocol: 'sql' },
    { id: 'e6', from: 'api', to: 'col', protocol: 'otlp', async: true, label: 'spans, metrics, logs' },
    { id: 'e7', from: 'pay', to: 'col', protocol: 'otlp', async: true },
  ],
  flows: [
    {
      id: 'f1',
      name: 'One trace across three services',
      steps: [
        { edge: 'e1' },
        { edge: 'e2', note: 'checkout starts a SERVER span. If the request carries a W3C traceparent header, the span joins that trace; otherwise a new trace id is generated.' },
        { edge: 'e3', note: 'The gRPC client injects traceparent with the same trace id and the client span as parent; payments continues the trace.' },
        { edge: 'e5', note: 'payments records a CLIENT span for its query.' },
        { edge: 'e5', reverse: true },
        { edge: 'e3', reverse: true },
        { edge: 'e4', note: 'checkout records a CLIENT span for its INSERT. Every log line written meanwhile carries trace_id and span_id.' },
        { edge: 'e4', reverse: true },
        { edge: 'e2', reverse: true },
        { edge: 'e1', reverse: true },
        { edge: 'e6', note: 'Spans are batched and exported asynchronously over OTLP; the request never waits for telemetry.' },
      ],
    },
  ],
}

const pipelineDesign: ArchDesign = {
  nodes: [
    { id: 'client', kind: 'client', label: 'Users', x: 60, y: 200 },
    { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 230, y: 200, replicas: 2, config: { 'access logs': 'on' } },
    { id: 'api', kind: 'go-service', label: 'orders (Go + OTel SDK)', x: 430, y: 200, replicas: 3, config: { exporter: 'OTLP gRPC :4317', sampler: 'parentbased_traceidratio 0.1', logs: 'slog JSON to stdout' } },
    { id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 430, y: 60, replicas: 2 },
    { id: 'col', kind: 'monitoring', label: 'OTel Collector', x: 430, y: 380, replicas: 2, config: { receivers: 'otlp', processors: 'memory_limiter, batch, tail_sampling', exporters: 'prometheus, otlp (traces), logs backend' } },
    { id: 'metrics', kind: 'monitoring', label: 'Metrics (Prometheus)', x: 700, y: 260, config: { alerts: 'SLO burn rate' } },
    { id: 'traces', kind: 'monitoring', label: 'Traces (Tempo / Jaeger)', x: 700, y: 390 },
    { id: 'logs', kind: 'monitoring', label: 'Logs (Loki / Elasticsearch)', x: 700, y: 520 },
  ],
  edges: [
    { id: 'e1', from: 'client', to: 'lb', protocol: 'https' },
    { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
    { id: 'e3', from: 'api', to: 'db', protocol: 'sql' },
    { id: 'e4', from: 'api', to: 'col', protocol: 'otlp', async: true, label: 'traces + metrics (OTLP)' },
    { id: 'e5', from: 'col', to: 'metrics', protocol: 'otlp', async: true, label: 'remote write / scrape' },
    { id: 'e6', from: 'col', to: 'traces', protocol: 'otlp', async: true },
    { id: 'e7', from: 'col', to: 'logs', protocol: 'otlp', async: true, label: 'stdout logs collected per node' },
  ],
  flows: [
    {
      id: 'f1',
      name: 'Telemetry for one request',
      steps: [
        { edge: 'e1' },
        { edge: 'e2' },
        { edge: 'e3' },
        { edge: 'e3', reverse: true },
        { edge: 'e2', reverse: true },
        { edge: 'e1', reverse: true },
        { edge: 'e4', note: 'The SDK batches spans and metric points and exports them over OTLP.' },
        { edge: 'e5', note: 'The Collector converts and routes: metrics to Prometheus,' },
        { edge: 'e5', reverse: true },
        { edge: 'e6', note: 'traces (after tail sampling keeps errors and slow traces) to the trace store,' },
        { edge: 'e6', reverse: true },
        { edge: 'e7', note: 'and logs to the log store, all queryable by trace_id.' },
      ],
    },
  ],
}

export const lesson: Lesson = {
  id: 'b7-rel-observability-slos',
  moduleId: 'b7-m2-observability',
  title: 'Observability and SLOs',
  minutes: 60,
  glossary: ['sd-observability', 'sd-sli', 'sd-slo', 'sd-error-budget', 'sd-burn-rate', 'sd-trace', 'sd-red-method', 'sd-cardinality', 'sd-sla'],
  objectives: [
    'Distinguish logs, metrics and traces and what question each answers',
    'Explain OpenTelemetry concepts: signals, context propagation, SDK, OTLP, Collector, sampling',
    'Measure latency with histograms and percentiles, and explain why averages mislead',
    'Define SLIs, SLOs and error budgets, and alert on burn rate instead of raw thresholds',
    'Produce deterministic, structured JSON logs in Go with log/slog',
  ],
  skills: ['reliability', 'production'],
  intro: md(
    "Monitoring tells you **that** something is wrong (CPU is high, error rate crossed 1%). **Observability** is being able to ask **why**, including questions you did not anticipate, from the telemetry your system already emits. In a monolith a stack trace often suffices. In a system of services, one slow user request may touch ten processes, and the only way to explain it is telemetry that can be correlated across all of them.",
    "This lesson covers the three main signals (logs, metrics, traces), the open standard for producing them (**OpenTelemetry**), and the discipline that decides what is worth alerting on: **SLOs and error budgets**. The last part matters most: without an explicit target, every graph looks alarming or nothing does.",
  ),
  analogy: md(
    "Think of a hospital. **Metrics** are the vital-sign monitors: heart rate and blood pressure as numbers over time, cheap to record for every patient, great for spotting that something changed. **Logs** are the nurses' notes: detailed, timestamped events (\"14:02 patient reported chest pain\"). **Traces** are the patient's journey through the hospital: admission → triage → X-ray → surgery, with how long each step took and who handled it.",
    "The **SLO** is the hospital's promise (\"99.9% of emergency patients seen within 15 minutes\"). The **error budget** is the 0.1% that may miss it. As long as budget remains, the hospital can take risks (try a new triage process); when it is spent, it focuses on reliability first.",
  ),
  visual: {
    spec: { kind: 'arch', props: { design: traceDesign, title: 'A distributed trace, hop by hop', showValidation: false } },
    caption: md(
      "Simulation (model). Play the flow to follow one request. Each service creates **spans** that share one **trace id**; the W3C `traceparent` header carries the trace id and the parent span id across the network (the ids shown are the examples from the W3C Trace Context spec). Export happens asynchronously, off the request path.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'http', props: { routes: ['POST /checkout', 'GET /orders/{id}'], middleware: ['tracing', 'metrics', 'logging'], withDB: true } },
      caption: md("Model. In a Go service, telemetry is usually added as `net/http` middleware wrapping the mux: tracing starts the span and puts it in the request context, metrics time the request into a histogram labelled by route pattern and status class, logging writes one structured line with the trace id."),
    },
    {
      spec: { kind: 'scale', props: { scenario: 'queue-backpressure' } },
      caption: md("Simulation (model, documented queueing assumptions). Push arrivals toward capacity and compare average latency with p99: the tail explodes long before the average moves much. This is why latency SLOs are written on percentiles."),
    },
  ],
  internals: md(
    "### The three signals",
    "- **Metrics**: numeric time series aggregated in the process (counters, gauges, histograms) and identified by a name plus **labels/attributes**. Cheap per event and fast to query over long ranges; ideal for dashboards and alerts. They cannot explain an individual request.\n- **Logs**: timestamped records of discrete events. Structured (JSON key/value) logs can be filtered and aggregated like data. Rich but costly at volume.\n- **Traces**: a tree of **spans** for one request. A span has a name, start/end time, attributes, status, a span id, its parent's id and the trace id. Traces show **where** time went across services.",
    "The SRE book's **four golden signals** for a user-facing system are latency, traffic, errors and saturation; measure those first.",
    "### OpenTelemetry (OTel)",
    "OpenTelemetry is a CNCF project defining vendor-neutral APIs, SDKs, a wire protocol and a collector for traces, metrics and logs (baggage is a fourth signal; profiles are in development). In Go, traces, metrics and logs are all stable.",
    "- **API vs SDK**: libraries depend only on the API (no-op unless configured). The application configures the SDK: resource attributes (`service.name`, `service.version`, `deployment.environment.name`), samplers, processors, exporters.\n- **Context propagation**: the active span lives in Go's `context.Context`. Propagators inject it into outgoing requests and extract it from incoming ones, normally using the W3C Trace Context headers (OTel's standard default; in Go the global propagator is a no-op until you install one with `otel.SetTextMapPropagator`, as in the sketch below) `traceparent` (version, 16-byte trace id, 8-byte parent span id, flags) and `tracestate`.\n- **Semantic conventions** standardize attribute names (`http.request.method`, `http.route`, `http.response.status_code`, `db.system`...), so dashboards and backends work across languages.\n- **OTLP** is the protocol (gRPC on port 4317, HTTP on 4318 by convention). The **Collector** receives (receivers), transforms (processors: batching, memory limiting, attribute filtering, tail sampling) and sends (exporters) telemetry to any backend.",
    "### Histograms and percentiles",
    "Latency must be recorded as a **distribution**. Averages hide the tail: 98 requests at 30 ms and 2 at 3 s average 89 ms, which describes nobody. A histogram counts observations per bucket; percentiles are **estimated** from buckets by interpolation (PromQL's `histogram_quantile` assumes a uniform distribution within a bucket), so bucket boundaries must be dense around your SLO threshold. Percentiles cannot be averaged across instances; histograms can be summed and the percentile computed afterwards.",
    "### SLI, SLO, error budget, burn rate",
    "- **SLI** (indicator): a ratio of good events to valid events, e.g. \"requests answered with a non-5xx status within 300 ms\" / \"all requests\".\n- **SLO** (objective): a target for the SLI over a window, e.g. 99.9% over 30 days. (An **SLA** is a contract with consequences, usually looser than the SLO.)\n- **Error budget** = 1 − SLO: 0.1% of requests, about 43 minutes of full downtime in 30 days.\n- **Burn rate** = observed error ratio ÷ allowed error ratio. A burn rate of 1 spends exactly the budget over the window; 14.4 sustained for 1 hour spends 2% of a 30-day budget (14.4 × 1 h ÷ 720 h). The SRE Workbook recommends paging on 2% budget consumed in 1 hour or 5% in 6 hours and ticketing on 10% in 3 days, each paired with a shorter window so alerts reset quickly.",
  ),
  deepDive: md(
    "### Instrumenting a Go HTTP server with OpenTelemetry (sketch)",
    fence(`// go get go.opentelemetry.io/otel go.opentelemetry.io/otel/sdk \\
//   go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracegrpc \\
//   go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp
exp, err := otlptracegrpc.New(ctx) // endpoint from OTEL_EXPORTER_OTLP_ENDPOINT
if err != nil {
	return err
}
tp := sdktrace.NewTracerProvider(
	sdktrace.WithBatcher(exp),
	sdktrace.WithSampler(sdktrace.ParentBased(sdktrace.TraceIDRatioBased(0.1))),
)
defer tp.Shutdown(context.Background()) // flush spans on exit
otel.SetTracerProvider(tp)
otel.SetTextMapPropagator(propagation.TraceContext{})

handler := otelhttp.NewHandler(mux, "orders") // server spans + context extraction
client := &http.Client{Transport: otelhttp.NewTransport(http.DefaultTransport)} // client spans + injection`),
    "The service name usually comes from `OTEL_SERVICE_NAME` or a resource. Flushing on shutdown matters: without `tp.Shutdown`, the spans of the last few seconds before a `SIGTERM` are lost.",
    "### Correlating the signals",
    "Put `trace_id` and `span_id` in every log line (read them from `trace.SpanContextFromContext(ctx)`), and attach **exemplars** (a trace id sampled into a histogram bucket) to metrics. Then an alert on p99 leads to an example slow trace, and the trace leads to the exact log lines.",
    "### Head vs tail sampling",
    "**Head sampling** decides at the root span (e.g. keep 10% by trace id hash); `ParentBased` makes downstream services follow the decision so traces stay complete. It is cheap and simple, but cannot know whether a trace will turn out slow or failed. **Tail sampling** (in the Collector) buffers whole traces and decides afterwards (keep all errors, all traces over 1 s, 1% of the rest), at the cost of memory, and of routing every span of a trace to the same collector instance.",
  ),
  architecture: {
    spec: { kind: 'arch', props: { design: pipelineDesign, title: 'Go services → OTLP → Collector → backends' } },
    caption: md(
      "Services export over OTLP to a Collector (often an agent per node plus a gateway tier), not straight to a vendor. The Collector protects the backends (memory limiter, batching), applies tail sampling and lets you change backends without redeploying services. Logs often still flow as JSON on stdout, collected by a node agent and enriched with Kubernetes metadata. Telemetry edges are asynchronous: if the pipeline is down, requests must keep working.",
    ),
  },
  tradeoffs: md(
    "### Metrics cardinality vs detail",
    "Every unique combination of label values is a separate time series (Prometheus docs). `http_requests_total{route, method, status_class}` might be 50 × 4 × 5 = 1,000 series per instance. Add `user_id` and it becomes millions, which can take down the metrics backend. Keep metric labels **bounded** (route **pattern** `/orders/{id}`, not the raw path; status class `5xx`, not the error message). Put unbounded detail (user id, order id) in traces and logs, which are designed for high cardinality.",
    "### Head vs tail sampling",
    "Head sampling: cheap, done in the SDK, consistent across services, but blind to outcome, so at 1% you keep 1% of the errors too. Tail sampling: keeps exactly the interesting traces, but needs a stateful collector tier with enough memory to buffer traces for the decision window and trace-id-aware load balancing. Many teams combine a generous head rate with tail rules.",
    "### Logs vs metrics for counting",
    "Deriving request rates from logs works at small scale and becomes expensive as volume grows (you store and scan every line to produce one number). Count in-process with metrics; log the events you may need to read individually. Sampling debug logs or logging only errors and slow requests is a legitimate cost control.",
    "### How many nines?",
    "Each extra nine costs roughly an order of magnitude more effort and leaves less room for change. 99.9% allows ~43 min/month of total failure; 99.99% allows ~4 min, which is less than many deploy-and-rollback cycles. Choose the SLO from what users need and what your dependencies can deliver (you cannot beat the availability of a hard dependency on the request path), not from what sounds impressive.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `{"time":"2026-12-23T10:00:00Z","level":"INFO","msg":"request","service":"checkout","route":"/orders/{id}","status":200,"duration_ms":12,"trace_id":"4bf92f3577b34da6a3ce929d0e0e4736"}
{"time":"2026-12-23T10:00:00Z","level":"ERROR","msg":"request","service":"checkout","route":"/pay","status":503,"duration_ms":950,"err":{"kind":"upstream_timeout","dep":"payments"}}
buckets le=25,50,100,250,500,1000,+Inf: [390 980 980 980 989 1000 1000]
p50=30ms exact p99=525ms histogram p99≈545ms
error budget: 2000 failures, used 60%, remaining 40%
1h burn rate: 14.4 (page if >= 14.4)`,
  },
  walkthrough: [
    { lines: [12, 31], text: "A Prometheus-style histogram: each bucket counts observations **less than or equal to** its upper bound, so counts are cumulative and the implicit `+Inf` bucket equals the total. Recording is O(buckets) and memory is fixed no matter how many requests you observe, which is why histograms scale where storing every latency does not." },
    { lines: [33, 44], text: "Estimating a quantile: find the first bucket whose cumulative count reaches `q × total`, then interpolate linearly between its lower and upper bound, the same assumption PromQL's `histogram_quantile` makes. In the `+Inf` bucket all we can return is the last finite bound." },
    { lines: [47, 57], text: "`log/slog` (Go 1.21) with a JSON handler writing to a buffer. `ReplaceAttr` runs for every attribute; here it pins the top-level `time` to a fixed value so the output is reproducible. In production you keep the real time and write to stdout. `With` adds `service` to every record." },
    { lines: [58, 62], text: "Key/value pairs become JSON fields with their types preserved (`status` is a number). `slog.Group` nests fields. The `trace_id` field is what lets you jump from a log line to the trace; with OpenTelemetry you would read it from the span in the request context." },
    { lines: [64, 78], text: "1,000 synthetic latencies: 98% between 10 and 49 ms, 2% (20 requests) between 300 and 775 ms. The median is 30 ms; the exact p99 by nearest rank is 525 ms; the histogram estimate is 545 ms because it only knows that 11 observations fell between 500 and 1000 ms. The average (about 40 ms) would hide the tail completely." },
    { lines: [80, 85], text: "Error budget for a 99.9% SLO: 2,000,000 requests allow 2,000 failures. 1,200 have happened, so 60% is used and 40% remains for the rest of the window." },
    { lines: [87, 90], text: "Burn rate over the last hour: 72/5000 = 1.44% errors against an allowed 0.1% is 14.4×. Sustained for one hour that burns 2% of the 30-day budget, the SRE Workbook's suggested threshold for paging." },
  ],
  failureExperiment: {
    spec: { kind: 'scale', props: { scenario: 'queue-backpressure' } },
    instructions: md(
      "**In the simulation:**",
      "1. Run at about 50% of capacity and note average and p99 latency. Raise load to about 90%: the average rises modestly, p99 rises sharply. Exceed 100% with an unbounded queue: both grow without limit, and requests start missing any latency SLO.\n2. Enable a bounded queue with rejection. Latency for accepted requests stays bounded, while errors (rejections) appear instead: the SLI now shows the overload as errors, and the burn-rate alert can fire.",
      "**In the Go example (real execution):**",
      "1. On line 69 change `i%50 == 0` to `i%200 == 0` (5 slow requests, 0.5%). Now `exact p99=49ms` and the histogram says `≈50ms`: a tail smaller than 1% is **invisible** at p99. If 0.5% of users matter, you need p99.9 or a \"good events\" SLI with a latency threshold.\n2. Restore it and on line 65 use coarse buckets `NewHistogram(100, 5000)`. The bucket line becomes `[980 1000 1000]` (the labels on line 77 no longer match; ignore them) and the estimate becomes `histogram p99≈2550ms`, almost 5× the true 525 ms. Place bucket bounds around your SLO threshold.\n3. On line 88 change `72.0` to `30.0`: `1h burn rate: 6.0`. That does not page under the 1-hour rule, but sustained for 6 hours it would spend 5% of the budget, the 6-hour paging threshold. Multiwindow alerts catch both fast and slow burns.",
    ),
  },
  production: md(
    "### Alerting on burn rate",
    fence(`groups:
  - name: orders-slo
    rules:
      - alert: OrdersErrorBudgetFastBurn
        expr: |
          (
            sum(rate(http_server_requests_total{service="orders",status_class="5xx"}[1h]))
            / sum(rate(http_server_requests_total{service="orders"}[1h]))
          ) > (14.4 * 0.001)
          and
          (
            sum(rate(http_server_requests_total{service="orders",status_class="5xx"}[5m]))
            / sum(rate(http_server_requests_total{service="orders"}[5m]))
          ) > (14.4 * 0.001)
        labels:
          severity: page
        annotations:
          summary: "orders is burning its 30-day error budget 14.4x too fast"
          runbook_url: "https://runbooks.example.com/orders/error-budget"`, 'yaml'),
    "This follows the SRE Workbook's multiwindow pattern: the long window proves the burn is significant, the short window makes the alert stop soon after the problem ends. Add a 6-hour/30-minute pair at 6× for pages and a 3-day/6-hour pair at 1× for tickets. (Metric names here are illustrative; with OTel semantic conventions the server histogram is `http.server.request.duration`.)",
    "### Runbooks and dashboards",
    "- Every page links a **runbook**: what the alert means for users, the dashboard to open, how to tell which dependency is failing (traces, breaker metrics), mitigations (roll back, shed load, fail over) and who to escalate to.\n- One SLO dashboard per service: SLI vs target, budget remaining, burn rate; then golden signals per route; then dependencies.\n- **Error budget policy**: agree in advance what happens when the budget is exhausted (e.g. freeze risky launches, prioritize reliability work). That turns the SLO from a number into a decision tool.",
    "### Go-specific production notes",
    "- Log JSON to stdout with `slog`; set the level from config; never log secrets or full request bodies (redact in `ReplaceAttr`).\n- Label metrics by `r.Pattern` (Go 1.23+ records the matched `ServeMux` pattern on the request), not by `r.URL.Path`, to keep cardinality bounded.\n- Export Go runtime metrics (goroutines, GC pauses, heap) and watch them alongside saturation signals; call the tracer provider's `Shutdown` during graceful shutdown to flush telemetry.\n- Budget the cost: telemetry volume (and vendor bills) scales with traffic × cardinality × sampling rate. Review it like any other capacity.",
  ),
  mistakes: [
    {
      title: 'Unbounded label values on a metric',
      wrong: `requests.WithLabelValues(r.URL.Path, userID).Inc()
// /orders/1, /orders/2, ... × every user = millions of series`,
      right: `requests.WithLabelValues(r.Pattern, statusClass(code)).Inc()
// "GET /orders/{id}" × "2xx".."5xx" = a handful of series`,
      explanation: "Each distinct label combination is a new time series held in memory by the metrics backend. Raw paths and user ids grow without bound until scrapes slow down, queries time out or the backend runs out of memory. Use route patterns and small enums as labels; put ids in traces and logs.",
    },
    {
      title: 'Averaging percentiles or alerting on averages',
      wrong: `avg(http_request_duration_p99) by (service)   # average of per-pod p99s
avg_latency > 200ms                             # page`,
      right: `histogram_quantile(0.99,
  sum by (le) (rate(http_request_duration_seconds_bucket[5m])))`,
      explanation: "The average of per-instance p99s is not the p99 of the service; one overloaded pod among ten barely moves it. Aggregate histogram buckets first, then compute the quantile. And an average latency alert stays quiet while 2% of users wait seconds.",
    },
    {
      title: 'Logging with fmt.Sprintf instead of attributes',
      wrong: `slog.Info(fmt.Sprintf("payment failed for order %s: %v", orderID, err))`,
      right: `slog.ErrorContext(ctx, "payment failed", "order_id", orderID, "err", err)`,
      explanation: "A formatted message is one opaque string: you cannot filter by `order_id`, count failures per error kind or join with traces. `go vet` also flags the common slip `slog.Info(\"msg\", \"key\")` with `call to slog.Info missing a final value`. Use a constant message plus key/value attributes, at the right level, with the context so handlers can add the trace id.",
    },
    {
      title: 'Alerting on causes instead of symptoms',
      wrong: `- alert: HighCPU
  expr: avg(rate(process_cpu_seconds_total[5m])) > 0.8`,
      right: `- alert: OrdersErrorBudgetFastBurn
  expr: <1h and 5m error ratios> > (14.4 * 0.001)`,
      explanation: "High CPU may be harmless (a batch job, efficient use of what you pay for) and pages people for nothing, while many real outages (a bad config returning 500s at low CPU) never trigger it. Page on user-visible symptoms tied to the SLO; keep cause metrics on dashboards for diagnosis.",
    },
  ],
  bestPractices: [
    "Write SLOs on user-visible SLIs (availability, latency at a percentile) with an explicit window, and page on multiwindow burn rate, not on raw thresholds.",
    "Record latency as histograms with buckets around your SLO threshold; aggregate buckets before computing percentiles.",
    "Keep metric labels bounded (route pattern, method, status class); put high-cardinality detail in traces and logs.",
    "Instrument with OpenTelemetry, propagate W3C trace context, export OTLP to a Collector, and include `trace_id` in every log line.",
    "Use `log/slog` with JSON to stdout, constant messages plus attributes, redaction of secrets in `ReplaceAttr`, and a runbook link on every alert.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A 30-day SLO is 99.9%. Over the last hour, 0.72% of requests failed. What is the burn rate, and what does it mean?",
      options: [
        '0.72: the budget lasts longer than 30 days',
        '7.2: at this rate the 30-day budget would be gone in about 4 days',
        '72: the SLO is already violated',
        '1.44: the budget is spent exactly at the end of the window',
      ],
      answer: 1,
      explanation: "Burn rate = 0.72% ÷ 0.1% = 7.2. A burn rate of 1 spends the budget in exactly 30 days, so 7.2 spends it in 30 ÷ 7.2 ≈ 4.2 days. One hour at that rate used 7.2/720 = 1% of the budget: below the 1-hour paging threshold (14.4), but it would trip the 6-hour rule (6×) if it continued.",
    },
    {
      kind: 'predict',
      prompt: "What does this `slog` program print?",
      code: `package main

import (
	"log/slog"
	"os"
)

func main() {
	h := slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		Level: slog.LevelWarn,
		ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
			if a.Key == slog.TimeKey {
				return slog.Attr{}
			}
			return a
		},
	})
	log := slog.New(h).With("svc", "api")
	log.Info("started", "port", 8080)
	log.Warn("slow", "ms", 950, slog.Group("db", "table", "orders"))
	log.Error("failed", "retryable", true)
}`,
      answer: `{"level":"WARN","msg":"slow","svc":"api","ms":950,"db":{"table":"orders"}}
{"level":"ERROR","msg":"failed","svc":"api","retryable":true}`,
      explanation: "The handler's minimum level is Warn, so the Info record is dropped. Returning an empty `slog.Attr` from `ReplaceAttr` removes the time. `With` attributes come right after the message, groups become nested objects, and numbers and booleans keep their JSON types.",
    },
    {
      kind: 'findbug',
      prompt: "This middleware records request metrics. Which line will eventually overload the metrics backend?",
      code: `func metrics(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, code: 200}
		next.ServeHTTP(rec, r)
		duration.WithLabelValues(
			r.Method,
			r.URL.Path,
			strconv.Itoa(rec.code/100)+"xx",
		).Observe(time.Since(start).Seconds())
	})
}`,
      bugLines: [8],
      explanation: "`r.URL.Path` contains ids (`/orders/123`, `/orders/124`, ...) and anything a client sends, so every distinct path creates new histogram series (one per bucket). Use the route pattern (`r.Pattern` with Go 1.23+ `ServeMux`) so the label has a small, fixed set of values.",
    },
    {
      kind: 'mcq',
      prompt: "You want to keep **every** trace that contains an error, plus 1% of the others. Which approach can do that?",
      options: [
        'Head sampling at 1% in each service SDK',
        'ParentBased(TraceIDRatioBased(0.01)) in the root service',
        'Tail sampling in the Collector, after the whole trace has been seen',
        'Lowering the log level to Debug',
      ],
      answer: 2,
      explanation: "Head sampling decides when the trace starts, before anyone knows whether it will fail, so it keeps 1% of errors too. Only a tail-based decision, made after all spans arrive (in the OpenTelemetry Collector), can select on outcome or duration.",
    },
  ],
  exercises: [
    {
      id: 'b7-observability-ex1',
      title: 'Error budget and burn rate',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `ErrorBudgetRemaining(sloTarget, total, failed)`: the fraction of the error budget left (1 untouched, 0 used up, negative when the SLO is violated; 1 when there was no traffic). Then `BurnRate(sloTarget, total, failed)`: the observed error ratio divided by the allowed one (0 when there was no traffic).",
        "Example: SLO 0.999, 1,000,000 requests, 250 failures → 0.75 remaining. 144 failures in 10,000 requests → burn rate 14.4.",
      ),
      starter: budgetStarter,
      solution: budgetSolution,
      hints: [
        "Allowed failures = (1 − sloTarget) × total.",
        "Remaining = 1 − failed / allowed. Handle `total == 0` first to avoid dividing by zero.",
        "Burn rate = (failed / total) / (1 − sloTarget). Convert ints with `float64(...)`.",
      ],
      check: { type: 'test', testCode: budgetTest },
      expectedOutputDescription: "`go test` passes `TestErrorBudgetRemaining` and `TestBurnRate` (compared with a 1e-9 tolerance).",
    },
    {
      id: 'b7-observability-ex2',
      title: 'A redacting, reproducible slog logger',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `NewLogger(w)` returning a JSON `*slog.Logger` that:",
        "- drops the top-level `time` attribute (so tests are deterministic), and\n- replaces the value of any attribute named `password`, `token` or `authorization` (case-insensitive, at any group depth, including attributes added with `With`) with `\"[REDACTED]\"`, keeping the original key.",
        "Other attributes must pass through unchanged (`token_count` is not a secret). Use `slog.HandlerOptions.ReplaceAttr`.",
      ),
      starter: loggerStarter,
      solution: loggerSolution,
      hints: [
        "`ReplaceAttr(groups []string, a slog.Attr) slog.Attr` is called for every non-group attribute, including built-ins like time and level.",
        "Returning an empty `slog.Attr{}` removes the attribute; check `a.Key == slog.TimeKey && len(groups) == 0`.",
        "Compare `strings.ToLower(a.Key)` against the secret names and return `slog.String(a.Key, \"[REDACTED]\")`.",
      ],
      check: { type: 'test', testCode: loggerTest },
      expectedOutputDescription: "`go test` passes `TestRedactsAndDropsTime` and `TestKeepsOrdinaryFields`.",
    },
  ],
  realWorld: md(
    "- **Google SRE**: the SRE book chapters \"Service Level Objectives\", \"Embracing Risk\" (error budgets) and \"Monitoring Distributed Systems\" (the four golden signals, symptoms vs causes) introduced much of this vocabulary. The SRE Workbook chapter \"Alerting on SLOs\" derives the multiwindow, multi-burn-rate alerts used above (14.4× over 1 h, 6× over 6 h, 1× over 3 days).\n- **OpenTelemetry** merged OpenTracing and OpenCensus and is a CNCF project; its docs define the signals, context propagation, sampling (head and tail) and the Collector's receiver/processor/exporter pipeline. Its Go SDK lists traces, metrics and logs as stable.\n- **W3C Trace Context** is the standard for the `traceparent`/`tracestate` headers, which is why a trace can cross services written in different languages and vendors' agents.\n- **Prometheus** documents histogram vs summary trade-offs and warns explicitly against high-cardinality labels such as user ids.",
  ),
  goConnection: {
    lessons: ['l2-errors', 'l3-slog-basics', 'l3-slog-advanced', 'l3-middleware-pattern', 'l3-context-http', 'l7-logging-production', 'l7-metrics-types', 'l7-metrics-prometheus', 'l7-tracing-concepts', 'l7-otel-setup', 'l7-otel-instrumentation', 'l7-reliability-slos'],
    note: md(
      "In Go, observability is built from pieces you already know: `log/slog` for structured logs (Level 3), `net/http` middleware to time requests and record status codes, and `context.Context` to carry the active span from handler to database call. OpenTelemetry's Go SDK plugs into exactly these: `otelhttp` wraps handlers and transports, and spans travel in the context. Level 7 instruments a real service end to end (metrics, traces, OTel setup) and defines its SLOs.",
    ),
  },
  summary: [
    'Metrics are cheap aggregated numbers for alerting and trends; logs are detailed events; traces show where time went across services.',
    'OpenTelemetry standardizes APIs, SDKs, semantic conventions, context propagation (W3C traceparent), OTLP and the Collector.',
    'Record latency as histograms and alert on percentiles; percentiles are estimated from buckets and must be computed from aggregated buckets.',
    'SLO = target for a user-centred SLI; error budget = 1 − SLO; burn rate = observed error ratio ÷ allowed error ratio.',
    'Page on multiwindow burn rates (e.g. 14.4× over 1 h and 5 min), link a runbook, and keep cause metrics for diagnosis.',
    'Keep metric labels bounded; choose head sampling for cost and simplicity, tail sampling to keep errors and slow traces.',
  ],
  furtherReading: [
    { title: 'Google SRE book: Service Level Objectives', url: 'https://sre.google/sre-book/service-level-objectives/', kind: 'book' },
    { title: 'Google SRE Workbook: Alerting on SLOs', url: 'https://sre.google/workbook/alerting-on-slos/', kind: 'book' },
    { title: 'OpenTelemetry: Signals', url: 'https://opentelemetry.io/docs/concepts/signals/', kind: 'official' },
    { title: 'OpenTelemetry: Sampling', url: 'https://opentelemetry.io/docs/concepts/sampling/', kind: 'official' },
    { title: 'Go: package log/slog', url: 'https://pkg.go.dev/log/slog', kind: 'package' },
  ],
	thinking: {
		model: 'Observability is being able to answer a question about production that you did not think of in advance. Metrics tell you that something is wrong, traces tell you where, logs tell you why. An SLO turns "is it good enough?" into a number, and the error budget tells you how much unreliability you can still spend.',
		questions: [
			'What does a user experience as "broken" or "slow" here, and which measurement captures exactly that (the SLI)?',
			'How much failure is acceptable over a month (the SLO), and how fast are we spending the budget right now?',
			'If this alert fires at 3 a.m., is a user affected, and does the page link to what to do?',
			'Can I follow one slow request across every service it touched?',
			'Are metric labels bounded, or could a user id or URL create millions of series?',
		],
		approach: [
			'Define SLIs from the user\'s side (successful requests, latency under a threshold) at the edge closest to users.',
			'Set an SLO a little below what users need and what the system already achieves, and compute the error budget.',
			'Alert on burn rate over a long and a short window, so pages mean budget is actually at risk.',
			'Instrument with histograms for latency, structured `slog` logs with trace ids, and traces propagated by OpenTelemetry.',
			'Keep cause metrics (CPU, queue depth, pool usage) on dashboards for diagnosis, not as pages.',
		],
		rulesOfThumb: [
			'Page on symptoms users feel; put causes on dashboards.',
			'Latency goes in histograms; percentiles are computed from merged buckets, never averaged.',
			'Never put unbounded values (user ids, raw paths, error messages) in metric labels; put them in logs or trace attributes.',
			'A 100 percent SLO is the wrong target: it forbids change and is never reached anyway.',
		],
		misconceptions: [
			{ myth: 'More dashboards and alerts mean better monitoring.', reality: 'Noisy alerts get ignored; a few burn-rate alerts on user-facing SLOs catch more real incidents with less fatigue.' },
		],
		models: ['tails-not-averages', 'measure-before-optimizing', 'follow-one-request'],
	},
}
