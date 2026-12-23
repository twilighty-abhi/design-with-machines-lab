import type { Level } from '../../types/content.ts'

/**
 * TRACK B · LEVEL 7 structure (planned). Lesson ids are the contract for lesson files in
 * lessons/sd/b7/<id>.ts; status is derived at runtime from the lesson registry.
 */
export const levelB7: Level = {
  id: 'b7',
  track: 'sd',
  number: 7,
  title: 'Reliability & Security',
  goal: 'Keep systems up and safe: design for failure, see inside running systems, run incidents well, and defend against the attacks that actually happen.',
  objectives: [
    'Apply timeouts, retries with backoff and jitter, circuit breakers, bulkheads and fallbacks — and know when retries make things worse',
    'Instrument a Go service with logs, metrics and traces through OpenTelemetry',
    'Define SLIs and SLOs, compute error budgets and alert on burn rate',
    'Run an incident from detection to blameless postmortem, and plan disaster recovery with RTO and RPO',
    'Design chaos experiments with a hypothesis and a bounded blast radius',
    'Choose between sessions and JWTs, and use OAuth 2.0 / OpenID Connect correctly',
    'Manage secrets, enforce TLS/mTLS, threat-model with STRIDE, and defend against the OWASP API Security Top 10 and supply-chain attacks',
  ],
  prerequisites: ['b4', 'b5', 'b6', 'l7'],
  estimatedHours: 28,
  completionCriteria: [
    'All Level B7 lessons completed',
    'Average quiz score of 70% or better',
    'Retry-with-backoff, circuit breaker and burn-rate exercises passed',
    'A STRIDE threat model written for one of your Track C projects',
    'Track C project "Observable service with OpenTelemetry" finished',
  ],
  projectIds: ['pc-otel-instrumentation'],
  status: 'planned',
  contentPlan: `Level B7 combines failure experiments in the simulators with runnable Go implementations of each resilience mechanism. Security lessons use \`arch\` designs annotated with trust boundaries and the \`http\` viz with auth middleware; no lesson ships attack tooling, only defensive code and tests.

### Visuals and labs by module
- **m1 resilience**: \`dist\` \`retries\` (retry storms, backoff with jitter); \`scale\` \`custom\` (a slow dependency exhausts the caller's workers without timeouts; bulkheads contain it); \`arch\` multi-AZ design with replicated nodes.
- **m2 observability**: \`arch\` design with \`monitoring\` node and \`otlp\` edges from each \`go-service\` to a collector; \`http\` viz showing trace context propagation through middleware.
- **m3 operations**: \`scale\` \`custom\` to produce an SLO burn; incident timelines as Markdown tables.
- **m4 chaos**: \`dist\` \`leader-election\`, \`leader-follower\`, \`backpressure\` used as chaos experiments (kill, partition, slow a node) with written hypotheses.
- **m5 identity**: \`http\` viz with \`auth\` middleware; \`arch\` OAuth 2.0 authorization-code flow (client, authorization server as \`external-api\`, resource server).
- **m6 secrets and transport**: \`net\` \`tls-handshake\`; \`cloud\` \`k8s-architecture\` for where Secrets live.
- **m7 secure design**: \`arch\` designs with trust boundaries for STRIDE walk-throughs; \`cloud\` \`cicd\` for supply-chain controls.

### Go implementation exercises (graded by real Go, injected clocks and seeded randomness)
- m1: \`Retry\` with capped exponential backoff and full jitter (sleep func injected); a circuit breaker state machine (closed → open → half-open); a bulkhead with a semaphore.
- m2: a metrics recorder (counter, histogram buckets) and a RED middleware (httptest); W3C \`traceparent\` header parse/propagate.
- m3: error budget and multi-window burn-rate calculation from request counts.
- m5: HMAC-signed session cookie verify with constant-time comparison; a JWT claims validator (exp, nbf, aud, iss) on pre-decoded claims; RBAC policy check.
- m6: secret loading from a mounted file with redaction via slog.LogValuer.
- m7: object-level authorization check (BOLA) in a handler; input size limits with http.MaxBytesReader.

### Cross-links
Go track: context and timeouts (l4-m26, l4-m27), tracing, metrics and OpenTelemetry (l7-m12–l7-m14), structured logging (l7-m15), security and secrets (l7-m21, l7-m23), vulnerability management (l7-m22), reliability and incidents (l7-m27, l7-m29), authn/authz (l5-m09–l5-m11).`,
  modules: [
    {
      id: 'b7-m1-resilience',
      number: 1,
      title: 'Resilience patterns',
      summary: 'Containing failure so one slow or broken dependency does not take the whole system down.',
      concepts: ['Timeouts and deadlines', 'Retries', 'Exponential backoff', 'Jitter', 'Retry budgets', 'Circuit breaker', 'Bulkhead', 'Fallback', 'Graceful degradation', 'Redundancy', 'Failover', 'Multi-AZ / multi-region'],
      dependsOn: ['b4-m1-fundamentals', 'b5-m4-traffic-control', 'l4-m27-timeouts-deadlines', 'l7-m11-service-communication'],
      lessons: [
        { id: 'b7-rel-resilience-patterns', title: 'Timeouts, retries and circuit breakers', summary: 'Deadlines that propagate, retries that do not amplify outages, and breakers that fail fast.', minutes: 22, status: 'planned' },
        { id: 'b7-res-bulkheads-degradation', title: 'Bulkheads, fallbacks and graceful degradation', summary: 'Isolating resources per dependency and serving a reduced experience instead of an error.', minutes: 14, status: 'planned' },
        { id: 'b7-res-redundancy-failover', title: 'Redundancy, failover and multi-region', summary: 'Removing single points of failure, active-passive vs active-active, and the cost of each nine.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'b7-m2-observability',
      number: 2,
      title: 'Observability',
      summary: 'Knowing what a running system is doing — and whether users are happy.',
      concepts: ['Logs', 'Metrics', 'Traces', 'Cardinality', 'SLI', 'SLO', 'OpenTelemetry API/SDK', 'OTLP', 'Collector', 'Context propagation', 'Symptom-based alerting', 'Burn rate'],
      dependsOn: ['b7-m1-resilience', 'l7-m12-distributed-tracing', 'l7-m13-metrics-observability', 'l7-m14-opentelemetry'],
      lessons: [
        { id: 'b7-rel-observability-slos', title: 'Observability and SLOs', summary: 'Logs, metrics and traces and what each answers; SLIs that reflect user experience and SLOs that set targets.', minutes: 22, status: 'planned' },
        { id: 'b7-obs-opentelemetry', title: 'Instrumenting with OpenTelemetry', summary: 'API vs SDK, spans and attributes, metrics instruments, the collector and OTLP export from Go.', minutes: 18, status: 'planned' },
        { id: 'b7-obs-alerting', title: 'Alerting on symptoms and burn rates', summary: 'Pages that matter: multi-window burn-rate alerts instead of CPU thresholds.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b7-m3-operations',
      number: 3,
      title: 'Operating production',
      summary: 'Error budgets as policy, incident response, postmortems and disaster recovery.',
      concepts: ['Error budget', 'Release policy', 'Toil', 'On-call', 'Incident commander', 'Mitigation before root cause', 'Blameless postmortem', 'RTO', 'RPO', 'Backups and restore tests'],
      dependsOn: ['b7-m2-observability', 'l7-m29-incident-handling'],
      lessons: [
        { id: 'b7-ops-error-budgets', title: 'Error budgets and release policy', summary: 'Turning an SLO into a budget that decides when to ship features and when to fix reliability.', minutes: 12, status: 'planned' },
        { id: 'b7-ops-incident-response', title: 'Incident response and postmortems', summary: 'Roles, communication, mitigate-first, and blameless postmortems with actionable follow-ups.', minutes: 16, status: 'planned' },
        { id: 'b7-ops-disaster-recovery', title: 'Backups and disaster recovery', summary: 'RTO and RPO, backup strategies, point-in-time recovery, and why untested restores are not backups.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b7-m4-chaos',
      number: 4,
      title: 'Chaos engineering',
      summary: 'Finding weaknesses on purpose, with a hypothesis and a small blast radius.',
      concepts: ['Steady state', 'Hypothesis', 'Fault injection', 'Blast radius', 'Game day', 'Abort conditions'],
      dependsOn: ['b7-m1-resilience', 'b7-m2-observability'],
      lessons: [
        { id: 'b7-chaos-engineering', title: 'Chaos engineering', summary: 'The principles, designing an experiment, and injecting faults into a Go service safely.', minutes: 16, status: 'planned' },
        { id: 'b7-chaos-game-days', title: 'Game days', summary: 'Rehearsing failures with people in the loop: runbooks, observation and follow-up.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'b7-m5-identity',
      number: 5,
      title: 'Identity and access',
      summary: 'Authentication and authorization across users, services and third parties.',
      concepts: ['Authentication vs authorization', 'Sessions', 'JWT', 'Token revocation', 'OAuth 2.0', 'Authorization code + PKCE', 'OpenID Connect', 'Scopes', 'RBAC', 'ABAC', 'ReBAC', 'Service identity'],
      dependsOn: ['b1-m3-web', 'l5-m09-authentication', 'l5-m10-jwt-sessions', 'l5-m11-authorization'],
      lessons: [
        { id: 'b7-sec-sessions-jwt', title: 'Sessions vs JWTs', summary: 'Server-side sessions and self-contained tokens: revocation, size, rotation and where each fits.', minutes: 14, status: 'planned' },
        { id: 'b7-sec-oauth-oidc', title: 'OAuth 2.0 and OpenID Connect', summary: 'Delegated authorization vs authentication, the authorization-code flow with PKCE, and validating ID tokens.', minutes: 18, status: 'planned' },
        { id: 'b7-sec-authz-models', title: 'Authorization models: RBAC, ABAC and ReBAC', summary: 'Roles, attributes and relationships; centralizing policy and checking at the object level.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b7-m6-secrets-transport',
      number: 6,
      title: 'Secrets and transport security',
      summary: 'Keeping credentials and traffic confidential.',
      concepts: ['Secret store', 'Rotation', 'Least privilege', 'Envelope encryption', 'KMS', 'TLS termination', 'mTLS', 'Certificate rotation'],
      dependsOn: ['b7-m5-identity', 'b1-m3-web', 'l7-m23-secrets'],
      lessons: [
        { id: 'b7-sec-secrets', title: 'Secrets management', summary: 'Where secrets live, how they reach a process, rotation, and envelope encryption with a KMS.', minutes: 14, status: 'planned' },
        { id: 'b7-sec-tls-mtls', title: 'TLS everywhere and mutual TLS', summary: 'Encrypting service-to-service traffic, workload identity with mTLS, and certificate lifecycle.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b7-m7-secure-design',
      number: 7,
      title: 'Secure design',
      summary: 'Thinking like an attacker before shipping: threat models, API risks and the supply chain.',
      concepts: ['Trust boundary', 'STRIDE', 'Attack surface', 'BOLA', 'Broken authentication', 'Unrestricted resource consumption', 'SSRF', 'SBOM', 'Provenance', 'SLSA', 'Dependency pinning'],
      dependsOn: ['b7-m5-identity', 'b7-m6-secrets-transport', 'l7-m21-security', 'l7-m22-vulnerability-management'],
      lessons: [
        { id: 'b7-sec-threat-modeling', title: 'Threat modeling with STRIDE', summary: 'Data-flow diagrams, trust boundaries, and walking STRIDE across a design to find mitigations.', minutes: 16, status: 'planned' },
        { id: 'b7-sec-owasp-api', title: 'The OWASP API Security Top 10', summary: 'The most common API risks (BOLA first) with Go handler code that prevents each.', minutes: 18, status: 'planned' },
        { id: 'b7-sec-supply-chain', title: 'Software supply-chain security', summary: 'Dependency risk, go.sum and the checksum database, govulncheck, SBOMs, signed artifacts and SLSA.', minutes: 14, status: 'planned' },
      ],
    },
  ],
}
