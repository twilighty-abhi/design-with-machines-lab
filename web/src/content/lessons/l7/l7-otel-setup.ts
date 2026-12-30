import type { Lesson } from '../../../types/content.ts'
import { fence, go, list, md } from './md-l7b.ts'

export const lesson: Lesson = {
  id: 'l7-otel-setup',
  moduleId: 'l7-m14-opentelemetry',
  title: 'Setting up OpenTelemetry in a Go service',
  minutes: 16,
  glossary: ['sd-opentelemetry', 'sd-otlp', 'sd-otel-collector', 'sd-trace', 'sd-context-propagation'],
  objectives: [
    'Explain the OpenTelemetry API/SDK split and why libraries depend only on the API',
    'Configure TracerProvider and MeterProvider with OTLP exporters, a resource and a sampler',
    'Install a propagator so trace context crosses process boundaries',
    'Shut down providers cleanly so buffered telemetry is flushed',
  ],
  skills: ['production', 'distributed', 'backend'],
  intro: md(
    "OpenTelemetry (OTel) is the vendor-neutral standard for producing traces, metrics and logs. Instead of instrumenting with one vendor's SDK and being locked in, you instrument once with OTel and send the data over **OTLP** (the OpenTelemetry Protocol) to a Collector or directly to any compatible backend. The Go implementation lives under `go.opentelemetry.io/otel`.",
    "The design that makes this work is the **API/SDK split**. Libraries (an HTTP framework, a database driver) call only the API: `otel.Tracer(...)`, `tracer.Start(...)`. Without an SDK those calls are cheap no-ops. The application's `main` installs the SDK once: providers that sample, batch and export. That way libraries can ship instrumentation without forcing any exporter or vendor on their users. This lesson sets up the SDK and builds the core of it, a batching span processor, with the standard library.",
  ),
  analogy: md(
    "The API is the electrical socket standard built into every appliance's plug; the SDK is the wiring and the utility contract you choose for your house. Appliance makers (libraries) only need the plug. Until the house is wired (SDK installed), plugging in does nothing, harmlessly. The batch processor is the postal van that collects letters and leaves when it's full, and at closing time (shutdown) it must make one last trip, or the day's letters are lost.",
  ),
  visual: {
    spec: {
      kind: 'arch',
      props: {
        title: 'From instrumentation to backend',
        showValidation: false,
        design: {
          nodes: [
            { id: 'svc', kind: 'go-service', label: 'orders (OTel SDK)', x: 150, y: 300, replicas: 3, config: { sampler: 'parentbased 10%', exporter: 'OTLP gRPC' } },
            { id: 'col', kind: 'monitoring', label: 'OTel Collector', x: 480, y: 300, config: { processors: 'batch, tail_sampling' } },
            { id: 'traces', kind: 'search', label: 'Trace backend', x: 820, y: 170 },
            { id: 'metrics', kind: 'monitoring', label: 'Metrics backend', x: 820, y: 430 },
          ],
          edges: [
            { id: 'e1', from: 'svc', to: 'col', protocol: 'otlp', async: true, label: 'OTLP :4317' },
            { id: 'e2', from: 'col', to: 'traces', protocol: 'otlp', async: true, label: 'traces' },
            { id: 'e3', from: 'col', to: 'metrics', protocol: 'http', async: true, label: 'metrics' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Export telemetry',
              steps: [
                { edge: 'e1', note: 'SDK batches spans and metric points, exports via OTLP' },
                { edge: 'e2', note: 'Collector processes (batch, filter, sample) and fans out' },
                { edge: 'e3' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The common deployment: services export OTLP to a Collector (often an agent per node or a gateway tier), which batches, samples, enriches and routes to one or more backends. Switching vendors becomes a Collector config change, not a code change. Diagram is a model.",
    ),
  },
  internals: md(
    "### The moving parts",
    list(
      "**API** (`go.opentelemetry.io/otel`, `.../otel/trace`, `.../otel/metric`): `otel.Tracer(name)`, `otel.Meter(name)`, span and instrument interfaces. Global accessors return no-op implementations until a provider is set, and tracers obtained earlier start delegating once it is.",
      "**SDK** (`go.opentelemetry.io/otel/sdk/trace`, `.../sdk/metric`): `TracerProvider` (sampler, span processors, resource) and `MeterProvider` (readers, views, resource).",
      "**Exporters**: `otlptracegrpc` / `otlptracehttp`, `otlpmetricgrpc` / `otlpmetrichttp`; `stdouttrace` for local debugging. They read standard environment variables such as `OTEL_EXPORTER_OTLP_ENDPOINT`.",
      "**Resource**: attributes describing the process (`service.name`, `service.version`, `deployment.environment`, host, container). Every span and metric carries it; `service.name` is the one you must set.",
      "**Propagator**: how span context is read from and written to carriers like HTTP headers. Set `propagation.TraceContext{}` (W3C `traceparent`) and usually `propagation.Baggage{}`.",
    ),
    "### Batching, and why shutdown matters",
    "`sdktrace.WithBatcher(exp)` installs a batch span processor: ended spans go into a bounded queue, a background goroutine exports them in batches (on a size threshold or a timer), and spans are **dropped** if the queue is full, because telemetry must never block or crash the application. On exit, whatever sits in the queue is lost unless you call `tp.Shutdown(ctx)`, which flushes and stops the processor. Use `WithSyncer` only for tests or debugging.",
    "### Setup",
    fence(go`func setupOTel(ctx context.Context) (func(context.Context) error, error) {
	res, err := resource.Merge(resource.Default(), resource.NewWithAttributes(
		semconv.SchemaURL,
		semconv.ServiceName("orders"),
		semconv.ServiceVersion("1.4.2"),
	))
	if err != nil {
		return nil, err
	}

	traceExp, err := otlptracegrpc.New(ctx) // endpoint from OTEL_EXPORTER_OTLP_ENDPOINT
	if err != nil {
		return nil, err
	}
	tp := sdktrace.NewTracerProvider(
		sdktrace.WithBatcher(traceExp),
		sdktrace.WithResource(res),
		sdktrace.WithSampler(sdktrace.ParentBased(sdktrace.TraceIDRatioBased(0.1))),
	)
	otel.SetTracerProvider(tp)
	otel.SetTextMapPropagator(propagation.NewCompositeTextMapPropagator(
		propagation.TraceContext{}, propagation.Baggage{}))

	metricExp, err := otlpmetricgrpc.New(ctx)
	if err != nil {
		return nil, errors.Join(err, tp.Shutdown(ctx))
	}
	mp := sdkmetric.NewMeterProvider(
		sdkmetric.WithReader(sdkmetric.NewPeriodicReader(metricExp)),
		sdkmetric.WithResource(res),
	)
	otel.SetMeterProvider(mp)

	return func(ctx context.Context) error {
		return errors.Join(tp.Shutdown(ctx), mp.Shutdown(ctx))
	}, nil
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	shutdown, err := setupOTel(ctx)
	if err != nil {
		log.Fatal(err)
	}
	defer func() {
		sctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := shutdown(sctx); err != nil {
			log.Print(err)
		}
	}()
	// ... run the server until ctx is done
}`),
    "`semconv` is imported from a versioned path (for example `go.opentelemetry.io/otel/semconv/v1.26.0`); use the version your OTel release documents. Parent-based ratio sampling keeps whole traces consistent: the root decides, children follow the `sampled` flag.",
  ),
  deepDive: md(
    "### Environment-driven configuration",
    "The SDK and exporters honour the standard `OTEL_*` variables: `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_TRACES_SAMPLER` and others. Using them lets operators change endpoints and sampling per environment without rebuilding. `resource.Default()` already picks up `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES`.",
    "### The Collector",
    "The OpenTelemetry Collector is a separate binary (written in Go) with receivers (OTLP, Prometheus scraping, …), processors (batch, memory limiter, attributes, tail sampling) and exporters to backends. Running one near your services keeps exporter config, retries and credentials out of application code and lets you do tail sampling.",
  ),
  example: {
    runnable: true,
    code: go`package main

import (
	"context"
	"fmt"
	"strings"
)

// ---- "API": what libraries and application code depend on ----

type Span interface{ End() }

type Tracer interface {
	Start(ctx context.Context, name string) (context.Context, Span)
}

type TracerProvider interface{ Tracer(scope string) Tracer }

var global TracerProvider = noopProvider{}

func SetTracerProvider(tp TracerProvider) { global = tp }
func GetTracer(scope string) Tracer       { return global.Tracer(scope) }

type noopProvider struct{}
type noopTracer struct{}
type noopSpan struct{}

func (noopProvider) Tracer(string) Tracer { return noopTracer{} }
func (noopTracer) Start(ctx context.Context, _ string) (context.Context, Span) {
	return ctx, noopSpan{}
}
func (noopSpan) End() {}

// ---- "SDK": installed once, in main, by the application ----

type sdkProvider struct {
	resource string
	batch    []string
	exported [][]string
}

type sdkTracer struct {
	p     *sdkProvider
	scope string
}

type sdkSpan struct {
	t    sdkTracer
	name string
}

func (p *sdkProvider) Tracer(scope string) Tracer { return sdkTracer{p, scope} }
func (t sdkTracer) Start(ctx context.Context, name string) (context.Context, Span) {
	return ctx, &sdkSpan{t, name}
}
func (s *sdkSpan) End() { // batched, not exported one by one
	s.t.p.batch = append(s.t.p.batch, s.t.scope+"/"+s.name)
	if len(s.t.p.batch) == 2 {
		s.t.p.flush()
	}
}
func (p *sdkProvider) flush() {
	if len(p.batch) > 0 {
		fmt.Printf("export [%s] %s\n", p.resource, strings.Join(p.batch, ", "))
		p.exported, p.batch = append(p.exported, p.batch), nil
	}
}
func (p *sdkProvider) Shutdown(context.Context) error { p.flush(); return nil }

// ---- a library instrumented against the API only ----

func queryDB(ctx context.Context, q string) {
	_, span := GetTracer("example.com/db").Start(ctx, q)
	defer span.End()
}

func main() {
	ctx := context.Background()
	queryDB(ctx, "SELECT 1") // no SDK installed yet: a no-op, zero cost

	tp := &sdkProvider{resource: "service.name=orders"}
	SetTracerProvider(tp)
	defer tp.Shutdown(ctx) // flush what is still buffered

	for _, q := range []string{"SELECT users", "SELECT orders", "UPDATE stock"} {
		queryDB(ctx, q)
	}
	fmt.Println("before shutdown, batches exported:", len(tp.exported))
}`,
    expectedOutput: `export [service.name=orders] example.com/db/SELECT users, example.com/db/SELECT orders
before shutdown, batches exported: 1
export [service.name=orders] example.com/db/UPDATE stock`,
  },
  walkthrough: [
    { lines: [9, 22], text: "The **API**: small interfaces plus a global provider with getters and setters, like `otel.Tracer` / `otel.SetTracerProvider`." },
    { lines: [24, 32], text: "The default is a **no-op** implementation, so instrumented libraries cost almost nothing when the application hasn't installed an SDK." },
    { lines: [34, 68], text: "A toy **SDK**: spans carry the provider's **resource**, are buffered on `End`, exported in batches of 2, and `Shutdown` flushes the remainder." },
    { lines: [70, 75], text: "Library code depends only on the API. It doesn't know or care whether telemetry is exported, or where." },
    { lines: [77, 80], text: "Before the SDK is installed, `queryDB` produces nothing. No error, no output." },
    { lines: [81, 89], text: "After `SetTracerProvider`, the same library code produces spans. Two are exported when the batch fills; the third waits in the buffer until the deferred `Shutdown` flushes it, which is why it prints **after** the last line of `main`. Forget `Shutdown` and that span is lost." },
  ],
  mistakes: [
    {
      title: 'Exiting without shutting down the provider',
      wrong: go`tp := sdktrace.NewTracerProvider(sdktrace.WithBatcher(exp))
otel.SetTracerProvider(tp)
runJob()
os.Exit(0) // buffered spans are never exported`,
      right: go`tp := sdktrace.NewTracerProvider(sdktrace.WithBatcher(exp))
otel.SetTracerProvider(tp)
runJob()
ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
defer cancel()
if err := tp.Shutdown(ctx); err != nil {
	log.Print(err)
}`,
      explanation: "The batch processor holds spans in memory until its timer or size threshold fires. Short-lived programs (CLIs, jobs) often export nothing at all without `Shutdown`. Also note `os.Exit` skips deferred calls.",
    },
    {
      title: 'Forgetting the propagator',
      wrong: go`otel.SetTracerProvider(tp)
// no otel.SetTextMapPropagator(...)`,
      right: go`otel.SetTracerProvider(tp)
otel.SetTextMapPropagator(propagation.NewCompositeTextMapPropagator(
	propagation.TraceContext{}, propagation.Baggage{}))`,
      explanation: "The global propagator is a no-op by default, so HTTP and gRPC instrumentation neither reads nor writes `traceparent`. Every service then starts its own trace and nothing connects.",
    },
    {
      title: 'No service.name',
      explanation: "Without a resource, spans arrive as `unknown_service:<binary>` and can't be told apart in the backend. Set `service.name` (and version and environment) in code or via `OTEL_SERVICE_NAME` / `OTEL_RESOURCE_ATTRIBUTES`.",
    },
    {
      title: 'Importing the SDK in a library',
      explanation: "A reusable package that creates its own `TracerProvider` or exporter takes that decision away from applications and can double-export. Libraries should accept a provider option or use the global API only.",
    },
  ],
  bestPractices: [
    "Libraries depend on the OTel API only; applications configure the SDK once in `main`.",
    "Set a resource with at least `service.name`, `service.version` and environment.",
    "Use the batch processor, a parent-based sampler, and the W3C TraceContext propagator.",
    "Always call `Shutdown` on providers with a timeout before exiting.",
    "Export OTLP to a Collector and configure endpoints with `OTEL_*` environment variables.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'A library calls `otel.Tracer("lib").Start(ctx, "op")` but the application never installed an SDK. What happens?',
      options: [
        'It panics',
        'It returns an error',
        'It returns a no-op span; nothing is recorded and almost no work is done',
        'Spans are buffered until an SDK is installed',
      ],
      answer: 2,
      explanation: "The global API defaults to no-op implementations so instrumented libraries are safe and cheap to use without telemetry.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does the batch span processor drop spans when its queue is full instead of blocking?',
      options: [
        'Blocking is not possible in Go',
        'Telemetry must never slow down or stall the application it observes',
        'The exporter cannot handle more spans',
        'Spans older than the queue are invalid',
      ],
      answer: 1,
      explanation: "Observability is a secondary concern. Dropping (and counting drops) bounds memory and latency impact when the backend is slow.",
    },
    {
      kind: 'mcq',
      prompt: 'Which setting makes every service in a trace make the same sampling decision?',
      options: [
        '`sdktrace.AlwaysSample()` everywhere',
        '`sdktrace.ParentBased(...)` so non-root spans follow the parent\'s sampled flag',
        'A different `TraceIDRatioBased` ratio per service',
        'Setting the `service.name` resource',
      ],
      answer: 1,
      explanation: "Parent-based sampling uses the root's decision carried in `traceparent`; only the root applies the ratio.",
    },
  ],
  exercises: [
    {
      id: 'l7-otel-setup-ex1',
      title: 'A batching span processor',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement the core of `sdktrace.WithBatcher` (without the timer goroutine):",
        list(
          "`OnEnd(span)`: ignore spans after shutdown. If `MaxQueue` spans are already buffered, drop the span and count it. Otherwise buffer it, and export when the buffer reaches `MaxBatch`.",
          "`exportLocked`: export the buffer in chunks of at most `MaxBatch`, emptying it. Never call `Export` with an empty batch.",
          "`Shutdown`: the first call flushes and marks the processor shut down; later calls return `ErrShutdown`.",
        ),
        "`ForceFlush` and `Dropped` are done. Everything must be safe for concurrent use (the mutex is there).",
      ),
      starter: go`package main

import (
	"context"
	"errors"
	"fmt"
	"sync"
)

type SpanData struct{ Name string }

type Exporter interface {
	Export(ctx context.Context, batch []SpanData) error
}

var ErrShutdown = errors.New("processor is shut down")

// BatchProcessor buffers ended spans and exports them in batches of MaxBatch.
// At most MaxQueue spans wait in the buffer; extra spans are dropped and
// counted. (The real SDK also exports on a timer from a background goroutine.)
type BatchProcessor struct {
	Exp      Exporter
	MaxBatch int
	MaxQueue int

	mu       sync.Mutex
	queue    []SpanData
	dropped  int
	shutdown bool
}

// OnEnd is called when a span ends.
func (p *BatchProcessor) OnEnd(s SpanData) {
	// TODO: drop after shutdown, enforce MaxQueue, export full batches.
	p.Exp.Export(context.Background(), []SpanData{s})
}

func (p *BatchProcessor) exportLocked(ctx context.Context) error {
	// TODO: export p.queue in chunks of MaxBatch and empty it.
	return nil
}

// ForceFlush exports everything buffered.
func (p *BatchProcessor) ForceFlush(ctx context.Context) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.exportLocked(ctx)
}

// Shutdown flushes and stops accepting spans. A second call returns ErrShutdown.
func (p *BatchProcessor) Shutdown(ctx context.Context) error {
	// TODO: flush once, then refuse further spans and calls.
	return nil
}

func (p *BatchProcessor) Dropped() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.dropped
}

type printExporter struct{}

func (printExporter) Export(_ context.Context, b []SpanData) error {
	fmt.Println("export", b)
	return nil
}

func main() {
	p := &BatchProcessor{Exp: printExporter{}, MaxBatch: 2, MaxQueue: 10}
	for _, n := range []string{"a", "b", "c"} {
		p.OnEnd(SpanData{n})
	}
	fmt.Println(p.Shutdown(context.Background()), p.Shutdown(context.Background()))
}`,
      solution: go`package main

import (
	"context"
	"errors"
	"fmt"
	"sync"
)

type SpanData struct{ Name string }

type Exporter interface {
	Export(ctx context.Context, batch []SpanData) error
}

var ErrShutdown = errors.New("processor is shut down")

// BatchProcessor buffers ended spans and exports them in batches of MaxBatch.
// At most MaxQueue spans wait in the buffer; extra spans are dropped and
// counted. (The real SDK also exports on a timer from a background goroutine.)
type BatchProcessor struct {
	Exp      Exporter
	MaxBatch int
	MaxQueue int

	mu       sync.Mutex
	queue    []SpanData
	dropped  int
	shutdown bool
}

// OnEnd is called when a span ends.
func (p *BatchProcessor) OnEnd(s SpanData) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.shutdown {
		return
	}
	if len(p.queue) >= p.MaxQueue {
		p.dropped++
		return
	}
	p.queue = append(p.queue, s)
	if len(p.queue) >= p.MaxBatch {
		p.exportLocked(context.Background())
	}
}

func (p *BatchProcessor) exportLocked(ctx context.Context) error {
	var errs []error
	for len(p.queue) > 0 {
		n := min(p.MaxBatch, len(p.queue))
		batch := p.queue[:n:n]
		p.queue = p.queue[n:]
		errs = append(errs, p.Exp.Export(ctx, batch))
	}
	return errors.Join(errs...)
}

// ForceFlush exports everything buffered.
func (p *BatchProcessor) ForceFlush(ctx context.Context) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.exportLocked(ctx)
}

// Shutdown flushes and stops accepting spans. A second call returns ErrShutdown.
func (p *BatchProcessor) Shutdown(ctx context.Context) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.shutdown {
		return ErrShutdown
	}
	p.shutdown = true
	return p.exportLocked(ctx)
}

func (p *BatchProcessor) Dropped() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.dropped
}

type printExporter struct{}

func (printExporter) Export(_ context.Context, b []SpanData) error {
	fmt.Println("export", b)
	return nil
}

func main() {
	p := &BatchProcessor{Exp: printExporter{}, MaxBatch: 2, MaxQueue: 10}
	for _, n := range []string{"a", "b", "c"} {
		p.OnEnd(SpanData{n})
	}
	fmt.Println(p.Shutdown(context.Background()), p.Shutdown(context.Background()))
}`,
      hints: [
        "In `OnEnd`, check `p.shutdown`, then `len(p.queue) >= p.MaxQueue`, then append and compare with `MaxBatch`.",
        "Loop `for len(p.queue) > 0` taking `min(p.MaxBatch, len(p.queue))` spans each time; collect errors with `errors.Join`.",
        "A full slice expression `p.queue[:n:n]` gives the exporter a batch that later appends can't overwrite.",
      ],
      check: { type: 'test', testCode: go`package main

import (
	"context"
	"errors"
	"testing"
)

type recExporter struct{ batches [][]string }

func (r *recExporter) Export(_ context.Context, b []SpanData) error {
	var names []string
	for _, s := range b {
		names = append(names, s.Name)
	}
	r.batches = append(r.batches, names)
	return nil
}

func names(n int) []SpanData {
	out := make([]SpanData, n)
	for i := range out {
		out[i] = SpanData{string(rune('a' + i))}
	}
	return out
}

func TestBatching(t *testing.T) {
	exp := &recExporter{}
	p := &BatchProcessor{Exp: exp, MaxBatch: 3, MaxQueue: 100}
	for _, s := range names(7) {
		p.OnEnd(s)
	}
	if len(exp.batches) != 2 || len(exp.batches[0]) != 3 || len(exp.batches[1]) != 3 {
		t.Fatalf("after 7 spans with MaxBatch 3: batches = %v, want two full batches", exp.batches)
	}
	if err := p.ForceFlush(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(exp.batches) != 3 || len(exp.batches[2]) != 1 || exp.batches[2][0] != "g" {
		t.Fatalf("ForceFlush should export the remaining span: %v", exp.batches)
	}
	if err := p.ForceFlush(context.Background()); err != nil || len(exp.batches) != 3 {
		t.Fatalf("ForceFlush with nothing buffered must not export an empty batch: %v", exp.batches)
	}
}

func TestShutdown(t *testing.T) {
	exp := &recExporter{}
	p := &BatchProcessor{Exp: exp, MaxBatch: 10, MaxQueue: 100}
	p.OnEnd(SpanData{"x"})
	p.OnEnd(SpanData{"y"})
	if len(exp.batches) != 0 {
		t.Fatalf("exported before the batch was full: %v", exp.batches)
	}
	if err := p.Shutdown(context.Background()); err != nil {
		t.Fatalf("Shutdown = %v", err)
	}
	if len(exp.batches) != 1 || len(exp.batches[0]) != 2 {
		t.Fatalf("Shutdown must flush buffered spans: %v", exp.batches)
	}
	p.OnEnd(SpanData{"late"})
	p.ForceFlush(context.Background())
	if len(exp.batches) != 1 {
		t.Fatalf("spans ended after Shutdown must be ignored: %v", exp.batches)
	}
	if err := p.Shutdown(context.Background()); !errors.Is(err, ErrShutdown) {
		t.Fatalf("second Shutdown = %v, want ErrShutdown", err)
	}
}

func TestQueueLimit(t *testing.T) {
	exp := &recExporter{}
	p := &BatchProcessor{Exp: exp, MaxBatch: 100, MaxQueue: 4}
	for _, s := range names(6) {
		p.OnEnd(s)
	}
	if p.Dropped() != 2 {
		t.Fatalf("Dropped() = %d, want 2", p.Dropped())
	}
	p.Shutdown(context.Background())
	if len(exp.batches) != 1 || len(exp.batches[0]) != 4 {
		t.Fatalf("batches = %v, want one batch of the 4 queued spans", exp.batches)
	}
}` },
      expectedOutputDescription: '`TestBatching`, `TestShutdown` and `TestQueueLimit` pass.',
    },
  ],
  summary: [
    'OpenTelemetry separates the API (used by libraries, no-op by default) from the SDK (configured by the app).',
    'TracerProvider and MeterProvider combine a resource, sampling or readers, and OTLP exporters.',
    'Set the TraceContext propagator or traces will not connect across services.',
    'Batching drops rather than blocks; always Shutdown providers to flush on exit.',
    'Send OTLP to a Collector and configure with OTEL_* environment variables.',
  ],
  furtherReading: [
    { title: 'OpenTelemetry Go: Getting started', url: 'https://opentelemetry.io/docs/languages/go/getting-started/', kind: 'official' },
    { title: 'OpenTelemetry Go: Exporters', url: 'https://opentelemetry.io/docs/languages/go/exporters/', kind: 'official' },
    { title: 'OpenTelemetry Go: Resources', url: 'https://opentelemetry.io/docs/languages/go/resources/', kind: 'official' },
    { title: 'OpenTelemetry Collector', url: 'https://opentelemetry.io/docs/collector/', kind: 'official' },
    { title: 'Package go.opentelemetry.io/otel/sdk/trace', url: 'https://pkg.go.dev/go.opentelemetry.io/otel/sdk/trace', kind: 'package' },
  ],
  thinking: {
    model:
      'OpenTelemetry splits telemetry like wall sockets and a power station. Libraries wire in sockets (the API), which do nothing until `main` connects the station (the SDK: providers, samplers, exporters). Only `main` may own the station, and it must switch it off cleanly or the last buffered data is lost.',
    questions: [
      'Is the SDK configured in exactly one place, `main`, and nowhere in libraries?',
      'Which resource attributes identify this process: `service.name`, version, environment?',
      'Is a propagator installed so trace context crosses process boundaries?',
      'Which sampler is in effect, and does it respect the parent\'s decision?',
      'Does every exit path call `Shutdown` with a deadline?',
    ],
    approach: [
      'Build the resource first so every signal carries the same identity.',
      'Create the exporters (usually OTLP to a nearby Collector), then the providers with batching and a sampler.',
      'Register the providers and the TraceContext and Baggage propagators globally.',
      'Return a shutdown function and defer it in `main` with a bounded context.',
      'Verify end to end: send one request and find its trace and metrics in the backend.',
    ],
    rulesOfThumb: [
      'Libraries import `go.opentelemetry.io/otel` only; the SDK packages belong to the application.',
      'Export to a Collector near the process rather than straight to a vendor, so changing backends is a config change.',
      'Prefer `OTEL_*` environment variables for endpoints and sampling, so operators can change them without a rebuild.',
      'A parent-based sampler keeps traces whole; independent per-service sampling produces traces with holes.',
    ],
    misconceptions: [
      {
        myth: 'If no telemetry shows up, the instrumentation is broken.',
        reality: 'Usually the API is working as designed: no SDK is installed (so calls are no-ops), the propagator is missing, or the process exited before the batcher flushed.',
      },
      {
        myth: 'A batching exporter slows requests when the backend is down.',
        reality: 'The batch span processor uses a bounded queue and drops spans when it is full rather than blocking callers. The cost is lost data, not latency.',
      },
    ],
    models: ['boundaries-and-contracts', 'one-owner-per-resource'],
  },
}
