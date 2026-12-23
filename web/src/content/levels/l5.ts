import type { Level } from '../../types/content.ts'

/**
 * LEVEL 5 structure (planned). Lesson ids are the contract for future lesson
 * files; status is derived at runtime from the lesson registry.
 */
export const level5: Level = {
  id: 'l5',
  number: 5,
  title: 'Backend Development',
  goal: 'Build secure, database-backed HTTP services in Go that are ready to run in production.',
  objectives: [
    'Design REST APIs and implement them with net/http and Go 1.22+ ServeMux patterns',
    'Decode, validate and respond to requests safely, with consistent error responses',
    'Implement authentication (sessions, JWT), authorization and password hashing correctly',
    'Use SQL and PostgreSQL through database/sql or pgx with pooling, transactions and migrations',
    'Add caching with Redis, background jobs, message queues, WebSockets and rate limiting',
    'Configure services from the environment and shut them down gracefully',
  ],
  prerequisites: ['l3', 'l4'],
  estimatedHours: 40,
  completionCriteria: [
    'All Level 5 lessons completed',
    'Average quiz score of 70% or better',
    'At least one exercise passed in every module',
    'One Level 5 project finished with handler tests using net/http/httptest',
  ],
  projectIds: [
    'p-production-rest-api',
    'p-auth-service',
    'p-url-shortener-analytics',
    'p-task-backend',
    'p-notification-service',
  ],
  status: 'planned',
  contentPlan: `Level 5 teaches backend work with the standard library first and introduces third-party packages only where the standard library has no equivalent (PostgreSQL drivers, Redis, JWT, bcrypt, rate limiting, WebSockets). The sandbox has no network, database or Redis, so server and database programs are marked \`runnable: false\` with a reason; runnable examples and exercises use \`net/http/httptest\` (recorders and test servers run in-process) and in-memory fakes behind interfaces.

### Visualizations by module group
- **HTTP (m01–m08)**: \`http\` viz with real route patterns (e.g. \`GET /users/{id}\`, \`POST /users\`) and a middleware chain (\`logging\`, \`recover\`, \`auth\`); request/response headers, status codes and JSON bodies are shown per step.
- **Auth (m09–m12)**: \`http\` viz with an \`auth\` middleware step that rejects or annotates the request; \`exec\` traces for token verification and constant-time comparison.
- **Data (m13–m20)**: \`db\` viz, a **conceptual simulation** of database/sql: scenario \`pool\` (adjustable \`maxOpen\`, concurrent queries waiting for connections) for m15–m17 and scenario \`transaction\` (begin, statements, commit/rollback) for m18; \`http\` viz with \`withDB\` for the repository pattern in m20.
- **Async and real time (m21–m26)**: \`concurrency\` scenarios \`worker-pool\` (background jobs) and \`fan-in\` (fan-out of notifications), labeled as conceptual; \`http\` viz with a rate-limit middleware step.
- **Operations (m27–m30)**: \`concurrency\` scenario \`select\` for shutdown signalling; \`http\` viz for in-flight requests draining during Server.Shutdown.

### Exercises
- HTTP modules: \`test\`-graded exercises in which main_test.go drives handlers with httptest.NewRecorder and asserts status, headers and JSON; \`findbug\` questions for missing return after http.Error and unbounded request bodies.
- Auth: \`challenge\` exercises (HMAC-signed session cookies using crypto/hmac, role checks) graded by \`test\`; \`mcq\` on JWT pitfalls.
- Data: \`complete\` exercises against an in-memory repository interface (graded by \`test\`); SQL is taught with \`predict\`-free \`mcq\` and code-reading questions since no database runs in the sandbox.
- Async: \`debug\` exercises with leaking job workers; \`test\` checks that use testing/synctest for retries and backoff.

### Authoring order
1. m03, m04, m05, m06 (net/http core), then m07 and m08.
2. m13, m15, m17, m18, m20 (SQL and database/sql), then m14, m16, m19.
3. m09, m12, m10, m11 (authn before authz; password hashing before login).
4. m28, m29, m30 (config and shutdown, needed by every project).
5. m21–m27 and the architecture overviews m01–m02 last.`,
  modules: [
    {
      id: 'l5-m01-http-architecture',
      number: 1,
      title: 'HTTP server architecture',
      summary: 'How a Go backend is laid out: listener, router, middleware, handlers, services and storage.',
      concepts: ['Request lifecycle', 'Layers', 'Stateless services', 'Goroutine per connection', 'Reverse proxies and load balancers'],
      dependsOn: ['l3-m11-http-servers'],
      lessons: [
        { id: 'l5-http-architecture', title: 'Anatomy of a Go backend', summary: 'From TCP accept to handler to database and back, and where each concern lives.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m02-rest-design',
      number: 2,
      title: 'REST API design',
      summary: 'Resources, methods, status codes, idempotency, pagination, versioning and error formats.',
      concepts: ['Resources and URLs', 'HTTP method semantics', 'Status codes', 'Idempotency', 'Pagination', 'Versioning', 'Problem details (RFC 9457)'],
      dependsOn: ['l5-m01-http-architecture'],
      lessons: [
        { id: 'l5-rest-resources', title: 'Designing REST resources', summary: 'Nouns, methods, status codes and idempotency keys.', minutes: 14, status: 'planned' },
        { id: 'l5-rest-conventions', title: 'Pagination, filtering, versioning and errors', summary: 'Cursor vs offset pagination and a consistent JSON error shape.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m03-net-http',
      number: 3,
      title: 'net/http in depth',
      summary: 'Handler, HandlerFunc, ServeMux, http.Server configuration and timeouts.',
      concepts: ['http.Handler', 'http.HandlerFunc', 'http.Server', 'ReadHeaderTimeout / ReadTimeout / WriteTimeout / IdleTimeout', 'ListenAndServe', 'Handler panics are recovered per request'],
      dependsOn: ['l5-m01-http-architecture', 'l3-m11-http-servers', 'l2-m17-interfaces'],
      lessons: [
        { id: 'l5-net-http-handlers', title: 'Handlers all the way down', summary: 'The one-method Handler interface and how everything composes from it.', minutes: 14, status: 'planned' },
        { id: 'l5-net-http-server-config', title: 'Configuring http.Server', summary: 'Why the zero-config server is unsafe in production and which timeouts to set.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m04-routing',
      number: 4,
      title: 'Routing',
      summary: 'Go 1.22 ServeMux patterns (methods, wildcards, precedence) and when a router like chi helps.',
      concepts: ['Method patterns "GET /x"', 'Wildcards {id} and {path...}', 'Request.PathValue', 'Most-specific-wins precedence', '405 handling', 'github.com/go-chi/chi/v5'],
      dependsOn: ['l5-m03-net-http', 'l3-m12-routing'],
      lessons: [
        { id: 'l5-routing-servemux', title: 'Routing with the standard ServeMux', summary: 'Method and wildcard patterns, PathValue, precedence and conflicts (Go 1.22+).', minutes: 14, status: 'planned' },
        { id: 'l5-routing-routers', title: 'Third-party routers and sub-routing', summary: 'Mounting sub-muxes with StripPrefix, and what chi adds (route groups, middleware stacks).', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l5-m05-requests',
      number: 5,
      title: 'Handling requests',
      summary: 'Reading path, query, headers and bodies safely, including JSON decoding with size limits.',
      concepts: ['r.URL.Query()', 'r.Header', 'json.NewDecoder', 'DisallowUnknownFields', 'http.MaxBytesReader', 'Multipart forms', 'r.Context()'],
      dependsOn: ['l5-m04-routing', 'l3-m07-json'],
      lessons: [
        { id: 'l5-request-input', title: 'Reading request input', summary: 'Path values, query parameters and headers, parsed and type-converted.', minutes: 12, status: 'planned' },
        { id: 'l5-request-json', title: 'Decoding JSON bodies safely', summary: 'MaxBytesReader, DisallowUnknownFields, single-object checks and clear 400 errors.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m06-responses',
      number: 6,
      title: 'Writing responses',
      summary: 'Status codes, headers, JSON encoding helpers, streaming and consistent error responses.',
      concepts: ['WriteHeader order', 'Content-Type', 'JSON response helper', 'Error envelope', 'http.ResponseController', 'Streaming and flushing'],
      dependsOn: ['l5-m05-requests'],
      lessons: [
        { id: 'l5-responses-json', title: 'JSON responses and errors', summary: 'A writeJSON helper, headers before WriteHeader, and one error format for the API.', minutes: 14, status: 'planned' },
        { id: 'l5-responses-streaming', title: 'Streaming responses', summary: 'Flushing with http.ResponseController and server-sent events.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l5-m07-middleware',
      number: 7,
      title: 'Middleware',
      summary: 'Production middleware: request IDs, logging, panic recovery, CORS, timeouts and chaining.',
      concepts: ['func(http.Handler) http.Handler', 'Chaining order', 'Request ID', 'Recovery', 'Wrapping ResponseWriter', 'http.TimeoutHandler', 'CORS and http.CrossOriginProtection'],
      dependsOn: ['l5-m06-responses', 'l3-m13-middleware', 'l3-m29-structured-logging'],
      lessons: [
        { id: 'l5-middleware-essentials', title: 'Essential middleware', summary: 'Request IDs, access logs with log/slog, and panic recovery.', minutes: 14, status: 'planned' },
        { id: 'l5-middleware-response-wrapping', title: 'Capturing status and size', summary: 'Wrapping ResponseWriter correctly and keeping optional interfaces working via Unwrap.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l5-m08-validation',
      number: 8,
      title: 'Input validation',
      summary: 'Validating decoded input, returning field-level errors, and never trusting the client.',
      concepts: ['Validate after decode', 'Field errors', '422 vs 400', 'Normalization', 'github.com/go-playground/validator/v10', 'Allow-lists'],
      dependsOn: ['l5-m05-requests', 'l2-m24-custom-errors'],
      lessons: [
        { id: 'l5-validation', title: 'Validating requests', summary: 'A Validate method per request type and a field-error response.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m09-authentication',
      number: 9,
      title: 'Authentication',
      summary: 'Proving who the caller is: credentials, sessions vs tokens, API keys and secure cookies.',
      concepts: ['Authentication vs authorization', 'Login flow', 'Secure, HttpOnly, SameSite cookies', 'API keys', 'crypto/subtle.ConstantTimeCompare', 'Storing the user in context'],
      dependsOn: ['l5-m07-middleware', 'l3-m14-context'],
      lessons: [
        { id: 'l5-authn-basics', title: 'Authentication fundamentals', summary: 'Login flows, cookie flags, API keys and constant-time comparisons.', minutes: 14, status: 'planned' },
        { id: 'l5-authn-middleware', title: 'Authentication middleware', summary: 'Resolving the caller once and passing it via a typed context key.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l5-m10-jwt-sessions',
      number: 10,
      title: 'JWT and sessions',
      summary: 'Server-side sessions vs signed tokens, and using JWTs without the classic pitfalls.',
      concepts: ['Server-side sessions', 'Signed cookies (crypto/hmac)', 'JWT structure', 'github.com/golang-jwt/jwt/v5', 'Algorithm pinning', 'Expiry and refresh tokens', 'Revocation'],
      dependsOn: ['l5-m09-authentication'],
      lessons: [
        { id: 'l5-sessions', title: 'Sessions and signed cookies', summary: 'Session stores, HMAC-signed cookies and rotation on login.', minutes: 14, status: 'planned' },
        { id: 'l5-jwt', title: 'JSON Web Tokens', summary: 'Issuing and verifying JWTs with golang-jwt, pinning algorithms, expiry and refresh.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l5-m11-authorization',
      number: 11,
      title: 'Authorization',
      summary: 'Deciding what an authenticated caller may do: roles, permissions and resource ownership.',
      concepts: ['RBAC', 'Permissions', 'Resource ownership checks', 'Policy functions', '403 vs 404', 'Defense in depth'],
      dependsOn: ['l5-m09-authentication'],
      lessons: [
        { id: 'l5-authz', title: 'Roles, permissions and ownership', summary: 'Role middleware plus per-resource checks in the service layer.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m12-password-hashing',
      number: 12,
      title: 'Password hashing',
      summary: 'Storing passwords with slow, salted hashes (bcrypt, argon2id) and never with plain SHA-256.',
      concepts: ['golang.org/x/crypto/bcrypt', 'golang.org/x/crypto/argon2', 'Salt', 'Cost factor', 'bcrypt 72-byte limit', 'Timing-safe login'],
      dependsOn: ['l5-m09-authentication'],
      lessons: [
        { id: 'l5-password-hashing', title: 'Hashing passwords correctly', summary: 'bcrypt and argon2id, choosing cost, and rehashing on login.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l5-m13-sql',
      number: 13,
      title: 'SQL essentials',
      summary: 'The SQL a backend developer needs: schema design, joins, indexes and parameterized queries.',
      concepts: ['Tables and keys', 'Joins', 'Indexes', 'Constraints', 'Parameterized queries', 'SQL injection', 'NULL'],
      dependsOn: ['l5-m01-http-architecture'],
      lessons: [
        { id: 'l5-sql-schema', title: 'Schema design and constraints', summary: 'Primary and foreign keys, unique constraints and indexes for real queries.', minutes: 16, status: 'planned' },
        { id: 'l5-sql-queries', title: 'Queries, joins and injection safety', summary: 'SELECT/INSERT/UPDATE with placeholders, never string concatenation.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m14-postgresql',
      number: 14,
      title: 'PostgreSQL',
      summary: 'PostgreSQL features Go services rely on: types, RETURNING, upserts, JSONB and local setup.',
      concepts: ['Running Postgres locally', 'RETURNING', 'ON CONFLICT', 'JSONB', 'Timestamps with time zone', 'EXPLAIN'],
      dependsOn: ['l5-m13-sql'],
      lessons: [
        { id: 'l5-postgresql', title: 'PostgreSQL for Go developers', summary: 'Types that map cleanly to Go, upserts, RETURNING and reading EXPLAIN.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l5-m15-database-sql',
      number: 15,
      title: 'database/sql',
      summary: 'The standard database abstraction: DB, Query, QueryRow, Exec, Scan, Rows and NULL handling.',
      concepts: ['sql.Open', 'db.QueryContext', 'QueryRowContext', 'ExecContext', 'rows.Close and rows.Err', 'sql.ErrNoRows', 'sql.Null[T]'],
      dependsOn: ['l5-m13-sql', 'l2-m25-errors-is-as', 'l3-m14-context'],
      lessons: [
        { id: 'l5-database-sql-basics', title: 'Querying with database/sql', summary: 'Query, QueryRow and Exec with context, and scanning rows into structs.', minutes: 16, status: 'planned' },
        { id: 'l5-database-sql-pitfalls', title: 'database/sql pitfalls', summary: 'Unclosed rows, ignored rows.Err, ErrNoRows and NULL columns.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l5-m16-drivers',
      number: 16,
      title: 'Database drivers',
      summary: 'How drivers register with database/sql, and pgx used natively or through its stdlib adapter.',
      concepts: ['database/sql/driver', 'Blank import registration', 'github.com/jackc/pgx/v5', 'pgx/v5/stdlib', 'pgxpool', 'SQLite drivers for tests'],
      dependsOn: ['l5-m15-database-sql', 'l2-m16-modules'],
      lessons: [
        { id: 'l5-drivers', title: 'Drivers and pgx', summary: 'Driver registration, pgx native API vs database/sql, and when to choose each.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m17-connection-pooling',
      number: 17,
      title: 'Connection pooling',
      summary: 'How sql.DB pools connections and how to size and observe the pool.',
      concepts: ['sql.DB is a pool', 'SetMaxOpenConns', 'SetMaxIdleConns', 'SetConnMaxLifetime', 'SetConnMaxIdleTime', 'db.Stats()', 'Pool exhaustion'],
      dependsOn: ['l5-m15-database-sql', 'l4-m18-mutex'],
      lessons: [
        { id: 'l5-connection-pooling', title: 'Sizing the connection pool', summary: 'What the pool settings do, how exhaustion looks, and reading db.Stats().', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m18-transactions',
      number: 18,
      title: 'Transactions',
      summary: 'Atomic multi-statement work with BeginTx, commit/rollback, isolation levels and retries.',
      concepts: ['db.BeginTx', 'tx.Commit', 'defer tx.Rollback', 'Isolation levels', 'SELECT ... FOR UPDATE', 'Serialization failures and retry'],
      dependsOn: ['l5-m17-connection-pooling'],
      lessons: [
        { id: 'l5-transactions', title: 'Transactions in Go', summary: 'BeginTx, the defer-Rollback idiom, and a withTx helper.', minutes: 14, status: 'planned' },
        { id: 'l5-isolation', title: 'Isolation levels and concurrency', summary: 'Anomalies each level permits, row locks, and retrying serialization failures.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m19-migrations',
      number: 19,
      title: 'Migrations',
      summary: 'Versioned schema changes with up/down migrations, embedded SQL files and safe rollouts.',
      concepts: ['Versioned migrations', 'github.com/pressly/goose/v3', 'github.com/golang-migrate/migrate/v4', 'embed for SQL files', 'Expand/contract changes'],
      dependsOn: ['l5-m14-postgresql', 'l3-m05-files'],
      lessons: [
        { id: 'l5-migrations', title: 'Schema migrations', summary: 'Migration tools, embedding SQL with embed, and zero-downtime expand/contract.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m20-repository-pattern',
      number: 20,
      title: 'Repository pattern',
      summary: 'Hiding storage behind small interfaces defined by the consumer, and testing with fakes.',
      concepts: ['Repository interface', 'Consumer-defined interfaces', 'Domain errors (ErrNotFound)', 'In-memory fakes', 'Transactions across repositories'],
      dependsOn: ['l5-m18-transactions', 'l3-m27-mocking-di'],
      lessons: [
        { id: 'l5-repository', title: 'The repository pattern in Go', summary: 'A small store interface, a Postgres implementation and an in-memory fake.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l5-m21-caching',
      number: 21,
      title: 'Caching',
      summary: 'Cache-aside, TTLs, invalidation and stampede protection, in process and out of process.',
      concepts: ['Cache-aside', 'TTL', 'Invalidation', 'In-memory cache with mutex', 'Stampede / singleflight', 'HTTP caching headers'],
      dependsOn: ['l5-m20-repository-pattern', 'l4-m19-rwmutex'],
      lessons: [
        { id: 'l5-caching-strategies', title: 'Caching strategies', summary: 'Cache-aside with TTLs, invalidation choices, and ETag / Cache-Control.', minutes: 14, status: 'planned' },
        { id: 'l5-in-memory-cache', title: 'An in-process cache', summary: 'A TTL cache with RWMutex and coalescing concurrent misses.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m22-redis',
      number: 22,
      title: 'Redis',
      summary: 'Using Redis from Go with go-redis for caching, counters, sessions and pub/sub.',
      concepts: ['github.com/redis/go-redis/v9', 'GET/SET with expiry', 'INCR counters', 'Pipelines', 'Pub/Sub', 'redis.Nil'],
      dependsOn: ['l5-m21-caching'],
      lessons: [
        { id: 'l5-redis', title: 'Redis with go-redis', summary: 'Connecting, caching JSON with TTLs, atomic counters, and handling redis.Nil.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m23-background-jobs',
      number: 23,
      title: 'Background jobs',
      summary: 'Moving slow work out of the request path with in-process workers and durable job tables.',
      concepts: ['In-process worker pool', 'Durable job queue in Postgres', 'SELECT ... FOR UPDATE SKIP LOCKED', 'Retries with backoff', 'Idempotent jobs', 'context.WithoutCancel'],
      dependsOn: ['l4-m14-worker-pools', 'l5-m18-transactions'],
      lessons: [
        { id: 'l5-background-jobs', title: 'Background jobs', summary: 'Fire-and-forget pitfalls, request-detached contexts, and a Postgres-backed queue.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l5-m24-message-queues',
      number: 24,
      title: 'Message queues',
      summary: 'Asynchronous communication with brokers: delivery guarantees, acknowledgements and the outbox pattern.',
      concepts: ['At-most / at-least-once', 'Acknowledgements', 'Consumer groups', 'Dead-letter queues', 'Transactional outbox', 'github.com/nats-io/nats.go'],
      dependsOn: ['l5-m23-background-jobs'],
      lessons: [
        { id: 'l5-message-queues', title: 'Message queues and delivery guarantees', summary: 'Brokers, acks, retries and idempotent consumers.', minutes: 14, status: 'planned' },
        { id: 'l5-outbox', title: 'The transactional outbox', summary: 'Publishing events reliably alongside a database write.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l5-m25-websockets',
      number: 25,
      title: 'WebSockets',
      summary: 'Real-time bidirectional connections: upgrade, read/write loops, hubs and backpressure.',
      concepts: ['HTTP upgrade', 'github.com/coder/websocket', 'Read and write goroutines', 'Hub / broadcast', 'Ping/pong and timeouts', 'Slow consumers'],
      dependsOn: ['l5-m03-net-http', 'l4-m12-select', 'l4-m15-fan-in-fan-out'],
      lessons: [
        { id: 'l5-websockets', title: 'WebSockets in Go', summary: 'Upgrading a connection and running separate read and write loops.', minutes: 14, status: 'planned' },
        { id: 'l5-websocket-hub', title: 'Broadcasting with a hub', summary: 'A hub goroutine, per-client buffered channels and dropping slow clients.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m26-rate-limiting',
      number: 26,
      title: 'Rate limiting',
      summary: 'Protecting services with token buckets per client, in process and across instances.',
      concepts: ['Token bucket', 'golang.org/x/time/rate', 'Per-client limiters', '429 and Retry-After', 'Distributed limits with Redis', 'Load shedding'],
      dependsOn: ['l5-m07-middleware', 'l4-m18-mutex'],
      lessons: [
        { id: 'l5-rate-limiting', title: 'Rate limiting middleware', summary: 'Token buckets with x/time/rate, per-IP limiters and cleaning up idle ones.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l5-m27-api-docs',
      number: 27,
      title: 'API documentation',
      summary: 'Describing APIs with OpenAPI, spec-first vs code-first, and keeping docs in sync.',
      concepts: ['OpenAPI', 'Spec-first', 'Code-first (github.com/swaggo/swag)', 'Examples and error schemas', 'Contract tests'],
      dependsOn: ['l5-m02-rest-design'],
      lessons: [
        { id: 'l5-api-docs', title: 'Documenting APIs with OpenAPI', summary: 'Writing an OpenAPI document, generating from code, and testing against the contract.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l5-m28-configuration',
      number: 28,
      title: 'Configuration',
      summary: 'Loading, validating and passing configuration explicitly, with flags, files and defaults.',
      concepts: ['Config struct', 'flag package', 'Defaults', 'Validation at startup', 'Fail fast', 'No global config'],
      dependsOn: ['l2-m07-structs', 'l3-m02-package-design'],
      lessons: [
        { id: 'l5-configuration', title: 'Configuration done right', summary: 'One Config struct, loaded and validated at startup, passed explicitly.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l5-m29-env-vars',
      number: 29,
      title: 'Environment variables',
      summary: 'Twelve-factor configuration from the environment, parsing and secrets hygiene.',
      concepts: ['os.Getenv', 'os.LookupEnv', 'Parsing with strconv and time.ParseDuration', 'github.com/caarlos0/env/v11', '.env files in development only', 'Never log secrets'],
      dependsOn: ['l5-m28-configuration'],
      lessons: [
        { id: 'l5-env-vars', title: 'Configuration from environment variables', summary: 'LookupEnv vs Getenv, typed parsing, and keeping secrets out of logs.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l5-m30-graceful-shutdown',
      number: 30,
      title: 'Graceful shutdown',
      summary: 'Shutting down an HTTP service without dropping requests: Server.Shutdown, workers and connections.',
      concepts: ['signal.NotifyContext', 'http.Server.Shutdown', 'Draining in-flight requests', 'RegisterOnShutdown', 'Closing DB pools last', 'Readiness during shutdown'],
      dependsOn: ['l4-m28-graceful-shutdown', 'l5-m03-net-http'],
      lessons: [
        { id: 'l5-graceful-shutdown', title: 'Graceful shutdown of an HTTP service', summary: 'Ordering: stop accepting, drain requests, stop workers, close the database.', minutes: 14, status: 'planned' },
      ],
    },
  ],
}
