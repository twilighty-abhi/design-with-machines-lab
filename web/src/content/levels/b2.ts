import type { Level } from '../../types/content.ts'

/**
 * TRACK B · LEVEL 2 structure (planned). Lesson ids are the contract for lesson files in
 * lessons/sd/b2/<id>.ts; status is derived at runtime from the lesson registry.
 */
export const levelB2: Level = {
  id: 'b2',
  track: 'sd',
  number: 2,
  title: 'Software Architecture Fundamentals',
  goal: 'Structure software so it can change: choose boundaries, dependency directions, architectural styles and API contracts deliberately, and record why.',
  objectives: [
    'Describe a system by its quality attributes (latency, availability, modifiability, cost) and reason about the trade-offs between them',
    'Judge coupling and cohesion in real code and point dependency arrows at the stable core',
    'Compare layered, hexagonal and clean architecture and implement ports and adapters in Go',
    'Decide between a monolith, a modular monolith and microservices for a given team, domain and load',
    'Find bounded contexts with domain-driven design and model aggregates that protect invariants',
    'Design REST, gRPC and event APIs with versioning, pagination, idempotency and consistent errors',
    'Apply the twelve-factor principles and record decisions as ADRs and C4 diagrams',
  ],
  prerequisites: ['b1', 'l2', 'l3'],
  estimatedHours: 22,
  completionCriteria: [
    'All Level B2 lessons completed',
    'Average quiz score of 70% or better',
    'Ports-and-adapters exercise passed (a domain service tested with an in-memory adapter)',
    'One ADR written for a decision in your own project',
    'Track C project "Production HTTP server architecture" finished',
  ],
  projectIds: ['pc-http-server-architecture'],
  status: 'planned',
  contentPlan: `Level B2 is about structure, so most visuals are architecture diagrams and most Go work is refactoring toward clear boundaries. Every lesson pairs a diagram with a runnable stdlib-only Go program; services that would need a network use \`net/http/httptest\` on loopback.

### Visuals and labs by module
- **m1 foundations**: \`arch\` diagrams of the same feature drawn with high and low coupling (edges show who calls whom); the validator's findings are used to discuss hidden dependencies.
- **m2 architecture styles**: \`arch\` designs for a monolith, a modular monolith (one \`go-service\` with internal modules) and microservices (several \`microservice\` nodes + \`kafka\`), with request \`flows\` showing how many network hops one checkout takes in each; \`http\` viz (middleware → handler → service → repository) for layered code.
- **m3 domain design**: \`arch\` context map (bounded contexts as services, upstream/downstream edges labeled).
- **m4 API design**: \`http\` viz with versioned routes (\`GET /v1/orders/{id}\`), \`arch\` comparison of REST vs gRPC vs events (\`https\`, \`grpc\`, \`kafka\` edges); \`dist\` experiment \`idempotency\` for retried POSTs; \`dist\` \`retries\` to show why non-idempotent APIs double-charge.
- **m5 communication**: \`concept\` \`message-queue\`, \`dist\` \`backpressure\`, \`arch\` choreography vs orchestration.
- **m6 twelve-factor**: \`cloud\` \`deployment-rollout\` (disposability, config from env), \`cloud\` \`cicd\` (build/release/run).
- **m7–m8 documentation and evolution**: \`arch\` before/after designs for the strangler fig migration with a flow routed through a \`reverse-proxy\`.

### Go implementation exercises (graded by real Go, \`test\` checks)
- m1: break an import cycle by introducing an interface owned by the consumer; a test asserts the domain package compiles without the storage package.
- m2: hexagonal \`OrderService\` with a \`Repository\` port; learners write the in-memory adapter that the given tests drive.
- m3: an \`Order\` aggregate whose methods enforce invariants (no lines after submit, total never negative).
- m4: cursor pagination encode/decode; an \`Idempotency-Key\` middleware that replays the stored response for a repeated key (httptest).
- m5: an in-process event bus with at-least-once delivery and an idempotent subscriber.
- m6: config loader from an injected \`map[string]string\` env with validation errors.
- m8: a strangler router that sends migrated paths to the new handler and the rest to the legacy one.

### Cross-links
Go track: interfaces (l2-m17), package design (l3-m02), REST (l5-m02), clean and hexagonal architecture (l7-m01, l7-m03), DDD (l7-m02), microservices (l7-m07), gRPC/protobuf (l7-m09, l7-m10).`,
  modules: [
    {
      id: 'b2-m1-foundations',
      number: 1,
      title: 'What architecture is for',
      summary: 'Quality attributes, coupling and cohesion, and pointing dependencies in the right direction.',
      concepts: ['Quality attributes', 'Trade-off analysis', 'Coupling', 'Cohesion', 'Modularity', 'Information hiding', 'Dependency direction', 'Stable abstractions'],
      dependsOn: ['b1-m4-estimation', 'l2-m17-interfaces', 'l3-m02-package-design'],
      lessons: [
        { id: 'b2-found-quality-attributes', title: 'Quality attributes and trade-offs', summary: 'Architecture as the decisions that are expensive to change, judged by latency, availability, modifiability, security and cost.', minutes: 14, status: 'planned' },
        { id: 'b2-found-coupling-cohesion', title: 'Coupling and cohesion', summary: 'Kinds of coupling (data, temporal, deployment), cohesive modules, and how to measure both in a Go codebase.', minutes: 16, status: 'planned' },
        { id: 'b2-found-modularity-dependencies', title: 'Modules and dependency direction', summary: 'Information hiding, acyclic dependencies, and the dependency inversion principle with Go interfaces.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'b2-m2-architecture-styles',
      number: 2,
      title: 'Architecture styles',
      summary: 'Layered, hexagonal and clean architecture inside a service; monoliths, modular monoliths and microservices across services.',
      concepts: ['Layered architecture', 'Ports and adapters', 'Clean architecture', 'Dependency rule', 'Monolith', 'Modular monolith', 'Microservices', 'Conway\'s law'],
      dependsOn: ['b2-m1-foundations', 'l7-m01-clean-architecture', 'l7-m03-hexagonal'],
      lessons: [
        { id: 'b2-arch-layered-hexagonal', title: 'Layered and hexagonal architecture', summary: 'Presentation/domain/data layers versus ports and adapters, and where each puts the database.', minutes: 18, status: 'planned' },
        { id: 'b2-arch-clean-dependency-rule', title: 'Clean architecture and the dependency rule', summary: 'Entities, use cases and adapters; what the dependency rule buys and when it is ceremony.', minutes: 14, status: 'planned' },
        { id: 'b2-arch-monolith-microservices', title: 'Monoliths, modular monoliths and microservices', summary: 'Deployment units versus modules: team size, domain clarity, operational maturity and the distributed-systems tax.', minutes: 20, status: 'planned' },
      ],
    },
    {
      id: 'b2-m3-domain-design',
      number: 3,
      title: 'Domain-driven design',
      summary: 'Finding boundaries in the business domain and modeling invariants in code.',
      concepts: ['Ubiquitous language', 'Bounded context', 'Context map', 'Anti-corruption layer', 'Entity', 'Value object', 'Aggregate', 'Domain event'],
      dependsOn: ['b2-m2-architecture-styles', 'l7-m02-ddd'],
      lessons: [
        { id: 'b2-ddd-bounded-contexts', title: 'Bounded contexts and context maps', summary: 'Ubiquitous language, context boundaries, upstream/downstream relationships and anti-corruption layers.', minutes: 16, status: 'planned' },
        { id: 'b2-ddd-aggregates', title: 'Entities, value objects and aggregates', summary: 'Consistency boundaries: one aggregate per transaction, references by id, domain events between aggregates.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'b2-m4-api-design',
      number: 4,
      title: 'API design',
      summary: 'Contracts between components: REST, gRPC and events, and how to evolve them without breaking clients.',
      concepts: ['Resource modeling', 'HTTP semantics', 'gRPC', 'Protocol Buffers', 'Event contracts', 'Versioning', 'Backward compatibility', 'Pagination', 'Idempotency keys', 'Error models'],
      dependsOn: ['b2-m1-foundations', 'b1-m3-web', 'l5-m02-rest-design', 'l7-m09-grpc'],
      lessons: [
        { id: 'b2-arch-api-design', title: 'API design: REST, gRPC and events', summary: 'When a resource API, an RPC contract or an event stream fits, and what each costs clients and operators.', minutes: 20, status: 'planned' },
        { id: 'b2-api-versioning-evolution', title: 'API versioning and evolution', summary: 'Additive change, deprecation, URL vs header versioning, and protobuf field rules for compatibility.', minutes: 14, status: 'planned' },
        { id: 'b2-api-pagination-idempotency', title: 'Pagination, errors and idempotent APIs', summary: 'Offset vs cursor pagination, problem-details errors (RFC 9457) and Idempotency-Key for safe retries.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'b2-m5-communication',
      number: 5,
      title: 'Communication patterns',
      summary: 'Synchronous calls versus asynchronous messages, and event-driven architecture.',
      concepts: ['Request-response', 'Temporal coupling', 'Commands vs events', 'Publish-subscribe', 'Choreography', 'Orchestration', 'Event-carried state transfer', 'Event sourcing'],
      dependsOn: ['b2-m4-api-design', 'l7-m11-service-communication'],
      lessons: [
        { id: 'b2-comm-sync-async', title: 'Synchronous and asynchronous communication', summary: 'Availability multiplies across synchronous chains; queues decouple time but add delivery semantics.', minutes: 14, status: 'planned' },
        { id: 'b2-comm-event-driven', title: 'Event-driven architecture', summary: 'Event notification, event-carried state transfer, event sourcing and CQRS, and their failure modes.', minutes: 18, status: 'planned' },
        { id: 'b2-comm-orchestration-choreography', title: 'Orchestration and choreography', summary: 'Central coordinators versus reacting services: visibility, coupling and change cost.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'b2-m6-twelve-factor',
      number: 6,
      title: 'Cloud-native application design',
      summary: 'The twelve-factor app and what statelessness and disposability mean for a Go service.',
      concepts: ['Twelve-factor', 'Config in the environment', 'Backing services', 'Build/release/run', 'Stateless processes', 'Disposability', 'Dev/prod parity', 'Logs as event streams'],
      dependsOn: ['b2-m2-architecture-styles', 'l5-m28-configuration', 'l5-m30-graceful-shutdown'],
      lessons: [
        { id: 'b2-ops-twelve-factor', title: 'The twelve-factor app', summary: 'All twelve factors, which still hold, and how each maps to a Go binary in a container.', minutes: 16, status: 'planned' },
        { id: 'b2-ops-stateless-disposable', title: 'Stateless, disposable processes', summary: 'Moving state to backing services, fast startup, graceful shutdown on SIGTERM.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'b2-m7-documentation',
      number: 7,
      title: 'Documenting architecture',
      summary: 'Recording decisions and drawing systems at the right level of detail.',
      concepts: ['Architecture decision record', 'Context/decision/consequences', 'C4 model', 'System context', 'Container diagram', 'Fitness functions'],
      dependsOn: ['b2-m2-architecture-styles'],
      lessons: [
        { id: 'b2-doc-adrs', title: 'Architecture decision records', summary: 'Small, immutable records of context, decision and consequences, and how teams use them.', minutes: 12, status: 'planned' },
        { id: 'b2-doc-c4-diagrams', title: 'Diagrams that communicate: the C4 model', summary: 'Context, container, component and code views; keeping diagrams honest and current.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'b2-m8-evolution',
      number: 8,
      title: 'Evolving architecture',
      summary: 'Changing a running system safely: incremental migration and guarding architectural properties.',
      concepts: ['Strangler fig', 'Branch by abstraction', 'Parallel run', 'Feature flags', 'Fitness functions', 'Technical debt'],
      dependsOn: ['b2-m2-architecture-styles', 'b2-m7-documentation'],
      lessons: [
        { id: 'b2-evo-strangler-fig', title: 'Incremental migration with the strangler fig', summary: 'Routing traffic piece by piece from legacy to new code, with branch by abstraction inside a codebase.', minutes: 14, status: 'planned' },
        { id: 'b2-evo-fitness-functions', title: 'Guarding architecture with fitness functions', summary: 'Automated checks for dependency rules, latency budgets and API compatibility in CI.', minutes: 12, status: 'planned' },
      ],
    },
  ],
}
