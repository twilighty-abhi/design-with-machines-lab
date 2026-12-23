import type { Level } from '../../types/content.ts'

/**
 * LEVEL 7 structure (planned). Lesson ids are the contract for future lesson
 * files; status is derived at runtime from the lesson registry.
 */
export const level7: Level = {
  id: 'l7',
  number: 7,
  title: 'Production Go',
  goal: 'Design, ship and operate production-grade Go services: architecture, distributed communication, observability, delivery, security and reliability.',
  objectives: [
    'Structure services with clean/hexagonal architecture and dependency inversion without over-abstracting',
    'Design service boundaries and communicate with gRPC/Protobuf and HTTP, handling partial failure',
    'Instrument services with structured logs, metrics and distributed traces using OpenTelemetry',
    'Package Go services as small, secure container images and deploy them to Kubernetes',
    'Automate testing, linting, vulnerability scanning and releases in CI/CD (GitHub Actions)',
    'Manage secrets, dependencies and vulnerabilities (govulncheck) responsibly',
    'Debug, load test and operate services; choose deployment strategies and run incidents calmly',
  ],
  prerequisites: ['l5', 'l6'],
  estimatedHours: 70,
  completionCriteria: [
    'All Level 7 lessons completed',
    'Average quiz score of 75% or better',
    'At least one exercise passed in every module',
    'One capstone delivered with tests, CI, container image, observability and a written runbook',
  ],
  projectIds: ['p-saas-backend', 'p-distributed-jobs', 'p-realtime-collab', 'p-microservices', 'p-production-api'],
  status: 'planned',
  contentPlan: `### How Level 7 will be built

Level 7 is mostly about systems around Go code, so many examples need networks, containers or clusters the sandbox does not have. Those samples are shown as static code / config (\`runnable: false\` with a reason); every concept that *can* be demonstrated in pure Go (interfaces at boundaries, retries with backoff, circuit breaking, context propagation, slog output, metrics counters) gets a runnable, verified example. Third-party tools are named precisely: gRPC-Go (\`google.golang.org/grpc\`), Protobuf (\`google.golang.org/protobuf\`) with \`protoc\` or buf, OpenTelemetry Go (\`go.opentelemetry.io/otel\`), Prometheus \`client_golang\`, govulncheck (\`golang.org/x/vuln/cmd/govulncheck\`), distroless base images.

### Module groups, visualizations and exercises
1. **Architecture (m01–m06)** — \`interface\` viz showing domain ports and adapter implementations (the dependency arrow points inward); \`http\` viz with handler → service → repository layers. Exercises: *test*-graded *challenge* refactors (extract a port, inject a fake), *findbug* on import cycles and leaky abstractions, *mcq* on package boundaries.
2. **Distributed systems and communication (m07–m11)** — \`http\` viz for service-to-service calls with middleware (timeouts, retries, auth); \`concurrency\` *fan-in* and *select* scenarios for hedged requests and timeouts. Exercises: runnable *challenge* implementing retry with exponential backoff + jitter and a circuit breaker (graded by *test*, deterministic via injected clocks); Protobuf/gRPC shown as non-runnable code with *mcq* on schema evolution rules.
3. **Observability (m12–m15)** — \`http\` viz annotated with trace/span ids flowing through middleware; runnable log/slog examples with JSON handler output graded by *output*. Exercises: *complete* a context-propagating logger, *mcq* on metric types and cardinality.
4. **Containers, Kubernetes, CI/CD (m16–m20)** — \`toolchain\` viz extended with multi-stage Docker build; static Dockerfile / manifest / workflow snippets. Exercises: *findbug* in Dockerfiles and workflows, *mcq* on probes, resource limits and GOMAXPROCS/GOMEMLIMIT in containers.
5. **Security and supply chain (m21–m23)** — runnable examples for input validation, crypto/rand tokens, constant-time comparison, html/template escaping. Exercises: *debug* (SQL injection, timing leak), *mcq* on govulncheck reachability results.
6. **Operations (m24–m29)** — \`gc\` and \`concurrency\` *deadlock*/*race* scenarios revisited for production debugging; \`db\` *pool* scenario for saturation under load. Exercises: *mcq* and *predict* on SLO/error-budget math, *challenge* implementing a load-shedding middleware graded by *test*.

### Authoring order
m01–m06 (architecture everything else builds on) → m12–m15 (observability) → m09–m11 (gRPC and communication) → m16–m20 (shipping) → m21–m23 (security) → m24–m29 (operations) → m07–m08 (distributed-systems theory, written last so it can reference concrete earlier examples).`,
  modules: [
    {
      id: 'l7-m01-clean-architecture',
      number: 1,
      title: 'Clean architecture',
      summary: 'Separating domain logic from delivery and infrastructure so business rules are testable and independent of frameworks and databases — applied with Go’s simplicity, not Java-style layers.',
      concepts: ['Layers and the dependency rule', 'Entities and use cases', 'Interfaces at boundaries', 'Avoiding over-abstraction', 'Package-per-layer vs package-per-feature'],
      dependsOn: ['l3-m02-package-design', 'l3-m27-mocking-di', 'l5-m20-repository-pattern'],
      lessons: [
        { id: 'l7-clean-architecture-principles', title: 'The dependency rule', summary: 'Why dependencies point inward and how a Go service looks when they do.', minutes: 16, status: 'planned' },
        { id: 'l7-clean-architecture-go', title: 'Clean architecture the Go way', summary: 'Small interfaces defined by consumers, few layers, and knowing when it’s overkill.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m02-ddd',
      number: 2,
      title: 'Domain-driven design',
      summary: 'Modeling the business domain: ubiquitous language, bounded contexts, entities, value objects and aggregates, expressed with Go types and constructors that enforce invariants.',
      concepts: ['Ubiquitous language', 'Bounded contexts', 'Entities vs value objects', 'Aggregates and invariants', 'Domain events', 'Constructors that validate'],
      dependsOn: ['l7-m01-clean-architecture', 'l2-m07-structs', 'l2-m15-exported-identifiers'],
      lessons: [
        { id: 'l7-ddd-strategic', title: 'Bounded contexts and ubiquitous language', summary: 'Drawing boundaries in the domain before drawing them in code.', minutes: 14, status: 'planned' },
        { id: 'l7-ddd-tactical-go', title: 'Entities, value objects and aggregates in Go', summary: 'Unexported fields, validating constructors and methods that protect invariants.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l7-m03-hexagonal',
      number: 3,
      title: 'Hexagonal architecture',
      summary: 'Ports and adapters: the application core exposes ports (Go interfaces) and adapters implement them for HTTP, gRPC, SQL, queues and tests.',
      concepts: ['Ports', 'Adapters', 'Driving vs driven sides', 'Swapping infrastructure', 'Test adapters (fakes)'],
      dependsOn: ['l7-m01-clean-architecture', 'l2-m18-implicit-implementation'],
      lessons: [
        { id: 'l7-hexagonal-ports-adapters', title: 'Ports and adapters', summary: 'Define ports where they are used, implement adapters at the edges.', minutes: 16, status: 'planned' },
        { id: 'l7-hexagonal-wiring', title: 'Wiring it together in main', summary: 'Composition root: construct adapters and inject them explicitly, no framework needed.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l7-m04-solid',
      number: 4,
      title: 'SOLID in Go',
      summary: 'What each SOLID principle means in a language with implicit interfaces, composition instead of inheritance, and package-level encapsulation.',
      concepts: ['Single responsibility', 'Open/closed via interfaces', 'Liskov and behavioral contracts', 'Interface segregation (small interfaces)', 'Dependency inversion'],
      dependsOn: ['l2-m17-interfaces', 'l2-m22-embedding'],
      lessons: [
        { id: 'l7-solid-in-go', title: 'SOLID, translated to Go', summary: 'Each principle with an idiomatic Go example — and where Go’s design already gives it to you.', minutes: 18, status: 'planned' },
      ],
    },
    {
      id: 'l7-m05-dependency-inversion',
      number: 5,
      title: 'Dependency inversion',
      summary: '“Accept interfaces, return structs”: consumer-defined interfaces, constructor injection, and why Go rarely needs a DI container.',
      concepts: ['Consumer-defined interfaces', 'Constructor injection', 'Accept interfaces, return structs', 'Functional options', 'DI containers vs explicit wiring'],
      dependsOn: ['l7-m04-solid', 'l3-m27-mocking-di'],
      lessons: [
        { id: 'l7-dependency-inversion', title: 'Inverting dependencies', summary: 'Let the high-level package own the interface the low-level package satisfies.', minutes: 14, status: 'planned' },
        { id: 'l7-functional-options', title: 'Constructors and functional options', summary: 'Configurable constructors without config structs exploding.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l7-m06-maintainable-packages',
      number: 6,
      title: 'Maintainable packages',
      summary: 'Package APIs that age well: naming, small surface area, internal/, avoiding cycles and util packages, documentation, deprecation and semantic import versioning.',
      concepts: ['internal/ packages', 'Avoiding import cycles', 'No util/common packages', 'Doc comments and examples', 'Deprecated: notices', 'Major versions (/v2)', 'API compatibility'],
      dependsOn: ['l3-m02-package-design', 'l2-m16-modules'],
      lessons: [
        { id: 'l7-packages-api-design', title: 'Designing package APIs that last', summary: 'Minimal exports, clear names, internal/ and avoiding cycles.', minutes: 14, status: 'planned' },
        { id: 'l7-packages-evolution', title: 'Evolving a module safely', summary: 'Deprecation, compatibility promises and when to publish a /v2.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m07-microservices',
      number: 7,
      title: 'Microservices',
      summary: 'When splitting into services pays off and when a modular monolith is better; service boundaries, data ownership and the operational cost of distribution.',
      concepts: ['Modular monolith', 'Service boundaries', 'Database per service', 'Synchronous vs asynchronous communication', 'Operational overhead'],
      dependsOn: ['l7-m02-ddd', 'l5-m02-rest-design'],
      lessons: [
        { id: 'l7-microservices-when', title: 'Monolith or microservices?', summary: 'The real trade-offs, and starting with a modular monolith.', minutes: 14, status: 'planned' },
        { id: 'l7-microservices-boundaries', title: 'Drawing service boundaries', summary: 'Data ownership, contracts and avoiding the distributed monolith.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m08-distributed-systems',
      number: 8,
      title: 'Distributed systems',
      summary: 'Partial failure, network unreliability, idempotency, retries with backoff, consistency models, and the patterns Go services use to stay correct.',
      concepts: ['Partial failure', 'Timeouts everywhere', 'Retries, backoff and jitter', 'Idempotency keys', 'At-least-once delivery', 'Consistency models', 'Outbox pattern'],
      dependsOn: ['l7-m07-microservices', 'l4-m27-timeouts-deadlines', 'l5-m24-message-queues'],
      lessons: [
        { id: 'l7-distributed-failure', title: 'Designing for partial failure', summary: 'Timeouts, retries with jittered backoff and idempotent operations.', minutes: 16, status: 'planned' },
        { id: 'l7-distributed-consistency', title: 'Consistency and messaging', summary: 'Eventual consistency, at-least-once delivery and the transactional outbox.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l7-m09-grpc',
      number: 9,
      title: 'gRPC',
      summary: 'gRPC-Go (google.golang.org/grpc): services, unary and streaming RPCs, status codes, deadlines via context, interceptors and metadata.',
      concepts: ['Unary RPC', 'Server/client/bidi streaming', 'status and codes', 'Deadlines and cancellation', 'Interceptors', 'Metadata', 'TLS credentials'],
      dependsOn: ['l7-m10-protobuf', 'l4-m26-context-cancellation', 'l5-m07-middleware'],
      lessons: [
        { id: 'l7-grpc-basics', title: 'A gRPC service in Go', summary: 'Generate code, implement the server, call it from a client with a deadline.', minutes: 18, status: 'planned' },
        { id: 'l7-grpc-streaming', title: 'Streaming RPCs', summary: 'Server, client and bidirectional streams, and flow control.', minutes: 16, status: 'planned' },
        { id: 'l7-grpc-interceptors', title: 'Interceptors, errors and metadata', summary: 'Cross-cutting concerns for RPCs, and mapping errors to status codes.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m10-protobuf',
      number: 10,
      title: 'Protocol Buffers',
      summary: 'Defining schemas in .proto files, generating Go code with protoc-gen-go (google.golang.org/protobuf) or buf, and evolving schemas without breaking clients.',
      concepts: ['proto3 syntax', 'Field numbers', 'protoc-gen-go', 'buf', 'Backward/forward compatibility', 'Reserved fields', 'Well-known types'],
      dependsOn: ['l3-m07-json', 'l6-m30-code-generation'],
      lessons: [
        { id: 'l7-protobuf-schemas', title: 'Writing .proto schemas', summary: 'Messages, enums, field numbers and generated Go types.', minutes: 14, status: 'planned' },
        { id: 'l7-protobuf-evolution', title: 'Evolving schemas safely', summary: 'Compatibility rules, reserved fields and breaking-change detection with buf.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l7-m11-service-communication',
      number: 11,
      title: 'Service-to-service communication',
      summary: 'Choosing HTTP/JSON, gRPC or messaging between services; resilient clients with timeouts, retries, circuit breakers, and propagating context and identity.',
      concepts: ['HTTP vs gRPC vs messaging', 'Client timeouts', 'Circuit breakers', 'Bulkheads', 'Service discovery', 'Propagating deadlines', 'mTLS'],
      dependsOn: ['l7-m08-distributed-systems', 'l7-m09-grpc', 'l3-m10-http-clients'],
      lessons: [
        { id: 'l7-communication-choosing', title: 'Choosing how services talk', summary: 'Request/response vs events, and the coupling each creates.', minutes: 14, status: 'planned' },
        { id: 'l7-communication-resilience', title: 'Resilient clients', summary: 'Timeouts, retry budgets, circuit breakers and bulkheads in Go.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l7-m12-distributed-tracing',
      number: 12,
      title: 'Distributed tracing',
      summary: 'Traces, spans and context propagation across services (W3C Trace Context), sampling, and reading a trace to find latency.',
      concepts: ['Traces and spans', 'Span attributes and events', 'W3C traceparent', 'Context propagation', 'Sampling', 'Trace-log correlation'],
      dependsOn: ['l7-m11-service-communication', 'l3-m14-context'],
      lessons: [
        { id: 'l7-tracing-concepts', title: 'Tracing a request across services', summary: 'Spans, parent/child relationships and propagating trace context.', minutes: 14, status: 'planned' },
        { id: 'l7-tracing-reading', title: 'Reading traces to find latency', summary: 'Critical paths, fan-out and sampling trade-offs.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l7-m13-metrics-observability',
      number: 13,
      title: 'Metrics and observability',
      summary: 'The three signals, metric types (counter, gauge, histogram), RED/USE methods, cardinality, and exposing metrics with Prometheus client_golang.',
      concepts: ['Logs, metrics, traces', 'Counters, gauges, histograms', 'RED and USE methods', 'Label cardinality', 'Prometheus client_golang', 'Runtime metrics'],
      dependsOn: ['l5-m07-middleware', 'l6-m10-memory-profiling'],
      lessons: [
        { id: 'l7-metrics-types', title: 'Metric types and what to measure', summary: 'RED for services, USE for resources, and avoiding cardinality explosions.', minutes: 14, status: 'planned' },
        { id: 'l7-metrics-prometheus', title: 'Exposing metrics from Go', summary: 'Instrument handlers with client_golang and Go runtime metrics.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m14-opentelemetry',
      number: 14,
      title: 'OpenTelemetry',
      summary: 'OpenTelemetry Go (go.opentelemetry.io/otel): the API/SDK split, tracer and meter providers, exporters, HTTP/gRPC instrumentation and the Collector.',
      concepts: ['API vs SDK', 'TracerProvider / MeterProvider', 'Exporters (OTLP)', 'Instrumentation libraries', 'Resources', 'OpenTelemetry Collector'],
      dependsOn: ['l7-m12-distributed-tracing', 'l7-m13-metrics-observability'],
      lessons: [
        { id: 'l7-otel-setup', title: 'Setting up OpenTelemetry in a Go service', summary: 'Providers, OTLP exporters, resources and clean shutdown.', minutes: 16, status: 'planned' },
        { id: 'l7-otel-instrumentation', title: 'Instrumenting HTTP, gRPC and your code', summary: 'Library instrumentation plus manual spans and metrics where it matters.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l7-m15-structured-logging',
      number: 15,
      title: 'Structured logging in production',
      summary: 'log/slog in services: JSON handlers, levels, request-scoped attributes, correlating logs with traces, redacting secrets, and log volume control.',
      concepts: ['slog.JSONHandler', 'Dynamic levels (slog.LevelVar)', 'Request-scoped loggers', 'Trace id correlation', 'LogValuer redaction', 'Sampling and volume'],
      dependsOn: ['l3-m29-structured-logging', 'l7-m12-distributed-tracing'],
      lessons: [
        { id: 'l7-logging-production', title: 'Production logging with slog', summary: 'Consistent fields, request context, dynamic levels and redaction.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m16-docker',
      number: 16,
      title: 'Docker',
      summary: 'Containers and images for Go developers: layers, build context, multi-stage Dockerfiles and the build cache.',
      concepts: ['Images and layers', 'Dockerfile', 'Multi-stage builds', 'Build cache mounts', '.dockerignore', 'docker compose for local deps'],
      dependsOn: ['l6-m19-cross-compilation'],
      lessons: [
        { id: 'l7-docker-basics', title: 'Containers for Go developers', summary: 'Images, layers and running dependencies locally with compose.', minutes: 14, status: 'planned' },
        { id: 'l7-docker-multistage', title: 'Multi-stage builds', summary: 'Build in a Go image, ship a minimal one, and cache modules effectively.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m17-containerized-go',
      number: 17,
      title: 'Containerized Go',
      summary: 'Small, secure Go images: static binaries (CGO_ENABLED=0), distroless or scratch bases, non-root users, CA certificates and time zones, and container-aware GOMAXPROCS (1.25) plus GOMEMLIMIT.',
      concepts: ['Static binaries', 'Distroless / scratch', 'Non-root user', 'CA certs and tzdata', 'Container-aware GOMAXPROCS (1.25)', 'GOMEMLIMIT in containers', 'Signal handling as PID 1'],
      dependsOn: ['l7-m16-docker', 'l4-m06-gomaxprocs', 'l6-m04-garbage-collection'],
      lessons: [
        { id: 'l7-container-images', title: 'Minimal, secure Go images', summary: 'Static builds on distroless, non-root, and what to copy into scratch.', minutes: 14, status: 'planned' },
        { id: 'l7-container-runtime-tuning', title: 'Go runtime inside containers', summary: 'CPU limits and GOMAXPROCS, memory limits and GOMEMLIMIT, SIGTERM handling.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m18-kubernetes',
      number: 18,
      title: 'Kubernetes',
      summary: 'Running Go services on Kubernetes: Deployments, Services, ConfigMaps/Secrets, liveness/readiness probes, resource requests/limits and graceful termination.',
      concepts: ['Pods and Deployments', 'Services', 'ConfigMaps and Secrets', 'Liveness vs readiness probes', 'Requests and limits', 'terminationGracePeriodSeconds'],
      dependsOn: ['l7-m17-containerized-go', 'l5-m30-graceful-shutdown'],
      lessons: [
        { id: 'l7-k8s-deploying', title: 'Deploying a Go service to Kubernetes', summary: 'The minimal manifests and how config reaches your process.', minutes: 16, status: 'planned' },
        { id: 'l7-k8s-probes-shutdown', title: 'Probes and graceful termination', summary: 'Health endpoints that mean something, and draining traffic on SIGTERM.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m19-ci-cd',
      number: 19,
      title: 'CI/CD',
      summary: 'A pipeline for Go: gofmt/vet/tests with -race, coverage, govulncheck, reproducible builds, versioned artifacts and promotion through environments.',
      concepts: ['Pipeline stages', 'go vet and staticcheck', 'go test -race -cover', 'govulncheck in CI', 'Build artifacts and versioning', 'Continuous delivery vs deployment'],
      dependsOn: ['l3-m22-testing', 'l4-m25-race-detector', 'l6-m23-linker'],
      lessons: [
        { id: 'l7-cicd-pipeline', title: 'Designing a Go CI pipeline', summary: 'Fast feedback first: format, vet, test, race, vuln-scan, build.', minutes: 14, status: 'planned' },
        { id: 'l7-cicd-delivery', title: 'From build to release', summary: 'Versioned artifacts, image tags and promotion between environments.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l7-m20-github-actions',
      number: 20,
      title: 'GitHub Actions',
      summary: 'Implementing the pipeline with GitHub Actions: workflows, actions/setup-go with caching, matrix builds, service containers for Postgres/Redis, and release workflows.',
      concepts: ['Workflows, jobs, steps', 'actions/setup-go', 'Module and build caching', 'Matrix builds', 'Service containers', 'Least-privilege permissions'],
      dependsOn: ['l7-m19-ci-cd'],
      lessons: [
        { id: 'l7-github-actions-ci', title: 'A Go CI workflow', summary: 'setup-go, caching, matrix and a Postgres service container for integration tests.', minutes: 14, status: 'planned' },
        { id: 'l7-github-actions-release', title: 'Release and image workflows', summary: 'Tag-triggered builds, pushing images and scoped permissions.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l7-m21-security',
      number: 21,
      title: 'Security',
      summary: 'Secure-by-default Go services: input validation, injection prevention, crypto/rand and constant-time comparison, TLS configuration, CSRF/CORS, and safe file access with os.Root.',
      concepts: ['OWASP risks', 'SQL injection and placeholders', 'html/template escaping', 'crypto/rand', 'crypto/subtle', 'TLS config', 'http.CrossOriginProtection', 'os.Root'],
      dependsOn: ['l5-m08-validation', 'l5-m09-authentication', 'l5-m15-database-sql'],
      lessons: [
        { id: 'l7-security-web', title: 'Web security essentials in Go', summary: 'Injection, XSS, CSRF and request limits, with the stdlib tools that prevent them.', minutes: 16, status: 'planned' },
        { id: 'l7-security-crypto', title: 'Using cryptography correctly', summary: 'crypto/rand, constant-time comparisons, TLS defaults and not rolling your own.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m22-vulnerability-management',
      number: 22,
      title: 'Vulnerability management',
      summary: 'Finding and fixing known vulnerabilities with govulncheck (reachability-aware), the Go vulnerability database, dependency hygiene and keeping the toolchain current.',
      concepts: ['govulncheck', 'Go vulnerability database', 'Reachability analysis', 'go list -m -u', 'Dependency pruning', 'Toolchain updates'],
      dependsOn: ['l3-m03-dependency-management', 'l7-m19-ci-cd'],
      lessons: [
        { id: 'l7-govulncheck', title: 'Scanning with govulncheck', summary: 'Why reachable vulnerabilities matter most, and how to act on a report.', minutes: 12, status: 'planned' },
        { id: 'l7-dependency-hygiene', title: 'Dependency hygiene', summary: 'Fewer, well-maintained dependencies and a routine for updating them.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l7-m23-secrets',
      number: 23,
      title: 'Secrets management',
      summary: 'Keeping credentials out of code, images and logs: environment and file-mounted secrets, secret managers, rotation, and redaction with slog.LogValuer.',
      concepts: ['Never in source or images', 'Env vs mounted files', 'Secret managers', 'Rotation', 'Redaction (LogValuer)', 'Least privilege'],
      dependsOn: ['l5-m29-env-vars', 'l7-m18-kubernetes'],
      lessons: [
        { id: 'l7-secrets', title: 'Handling secrets safely', summary: 'Where secrets come from, how they rotate, and how to keep them out of logs.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m24-production-debugging',
      number: 24,
      title: 'Production debugging',
      summary: 'Debugging live services: reading panics and goroutine dumps, delve, on-demand pprof, flight-recorder traces, and the goroutineleak profile (1.27).',
      concepts: ['Stack traces and SIGQUIT dumps', 'Delve (dlv)', 'Remote pprof', 'Flight recorder snapshots', 'goroutineleak profile', 'Core dumps (GOTRACEBACK=crash)'],
      dependsOn: ['l6-m11-pprof', 'l6-m12-execution-tracing'],
      lessons: [
        { id: 'l7-debugging-live', title: 'Debugging a running service', summary: 'Goroutine dumps, pprof endpoints and flight-recorder traces without restarts.', minutes: 16, status: 'planned' },
        { id: 'l7-debugging-delve', title: 'Delve and post-mortem debugging', summary: 'Breakpoints, goroutine inspection and core dumps.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m25-performance-monitoring',
      number: 25,
      title: 'Performance monitoring',
      summary: 'Watching latency percentiles, throughput, saturation and Go runtime health (GC, goroutines, heap) continuously, including continuous profiling.',
      concepts: ['Latency percentiles', 'Histograms', 'runtime/metrics', 'GC and heap dashboards', 'Continuous profiling', 'Regression detection'],
      dependsOn: ['l7-m13-metrics-observability', 'l6-m13-optimization'],
      lessons: [
        { id: 'l7-perf-monitoring', title: 'Monitoring performance in production', summary: 'p50/p99, saturation signals and Go runtime metrics worth alerting on.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m26-load-testing',
      number: 26,
      title: 'Load testing',
      summary: 'Measuring capacity before users do: open vs closed workload models, coordinated omission, realistic scenarios, and writing a simple load generator in Go.',
      concepts: ['Open vs closed models', 'Coordinated omission', 'Throughput vs latency curves', 'Ramp and soak tests', 'Load generators', 'Capacity planning'],
      dependsOn: ['l7-m25-performance-monitoring', 'l4-m14-worker-pools'],
      lessons: [
        { id: 'l7-load-testing-method', title: 'Load testing methodology', summary: 'Workload models, coordinated omission and reading latency under load.', minutes: 14, status: 'planned' },
        { id: 'l7-load-generator', title: 'A load generator in Go', summary: 'Constant-rate request scheduling with goroutines and histograms.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m27-reliability',
      number: 27,
      title: 'Reliability',
      summary: 'SLIs, SLOs and error budgets; timeouts, load shedding, backpressure and graceful degradation implemented in Go services.',
      concepts: ['SLIs / SLOs / error budgets', 'Timeouts and deadlines', 'Load shedding', 'Backpressure', 'Graceful degradation', 'Rate limiting'],
      dependsOn: ['l7-m08-distributed-systems', 'l5-m26-rate-limiting'],
      lessons: [
        { id: 'l7-reliability-slos', title: 'SLOs and error budgets', summary: 'Defining what “reliable enough” means and spending the budget deliberately.', minutes: 14, status: 'planned' },
        { id: 'l7-reliability-overload', title: 'Surviving overload', summary: 'Load shedding, backpressure and degrading gracefully instead of falling over.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l7-m28-deployment-strategies',
      number: 28,
      title: 'Deployment strategies',
      summary: 'Rolling, blue-green and canary deployments, feature flags, backward-compatible database migrations, and safe rollbacks.',
      concepts: ['Rolling updates', 'Blue-green', 'Canary releases', 'Feature flags', 'Expand/contract migrations', 'Rollback'],
      dependsOn: ['l7-m18-kubernetes', 'l5-m19-migrations'],
      lessons: [
        { id: 'l7-deployment-strategies', title: 'Rolling, blue-green and canary', summary: 'How each limits blast radius, and what your service must support for them.', minutes: 14, status: 'planned' },
        { id: 'l7-deployment-migrations', title: 'Zero-downtime schema changes', summary: 'Expand/contract migrations and decoupling deploys from releases with flags.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l7-m29-incident-handling',
      number: 29,
      title: 'Incident handling',
      summary: 'Responding to production incidents: alerting on symptoms, on-call, roles, mitigation before diagnosis, runbooks, and blameless postmortems.',
      concepts: ['Symptom-based alerting', 'Incident roles', 'Mitigate first', 'Runbooks', 'Blameless postmortems', 'Action items'],
      dependsOn: ['l7-m24-production-debugging', 'l7-m27-reliability'],
      lessons: [
        { id: 'l7-incident-response', title: 'Running an incident', summary: 'Detect, mitigate, communicate and resolve — with roles and runbooks.', minutes: 14, status: 'planned' },
        { id: 'l7-postmortems', title: 'Blameless postmortems', summary: 'Writing up what happened and turning it into lasting fixes.', minutes: 12, status: 'planned' },
      ],
    },
  ],
}
