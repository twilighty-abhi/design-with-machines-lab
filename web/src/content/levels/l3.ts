import type { Level } from '../../types/content.ts'

/**
 * LEVEL 3 structure (planned). Lesson ids are the contract with future lesson
 * files in src/content/lessons/. Status is derived at runtime from the registry.
 */
export const level3: Level = {
  id: 'l3',
  number: 3,
  title: 'Intermediate Go',
  goal: 'Build real programs with the standard library: structured projects, files, JSON, HTTP clients and servers, generics, thorough tests and structured logs.',
  objectives: [
    'Lay out a multi-package module and design packages with clear, minimal APIs',
    'Read and write files and streams with os, io, bufio and io/fs',
    'Encode and decode JSON and CSV, including custom marshaling',
    'Write HTTP clients with timeouts and HTTP servers with Go 1.22 method-and-wildcard routing and middleware',
    'Propagate cancellation and deadlines with context.Context',
    'Work with time, strings, regular expressions and (sparingly) reflection',
    'Write generic functions, types and methods (generic methods are new in Go 1.27) and custom constraints, and consume iterators',
    'Test with table-driven tests, fixtures, benchmarks (testing.B.Loop), fuzzing and fakes; log with log/slog',
  ],
  prerequisites: ['l2'],
  estimatedHours: 40,
  completionCriteria: [
    'All Level 3 lessons completed',
    'Average quiz score of 70% or better',
    'At least one exercise passed in every module',
    'Two Level 3 projects finished, each with table-driven tests and at least 70% statement coverage',
  ],
  projectIds: ['p-rest-api', 'p-url-shortener', 'p-weather-client', 'p-markdown-tool', 'p-file-indexer', 'p-simple-auth'],
  status: 'planned',
  contentPlan: `Level 3 is authored in six groups, in this order. Network, file-system and server code cannot run in the sandbox (no network, no host files), so those examples are \`runnable: false\` with a reason, and their exercises are graded with \`test\` checks against in-memory fakes (\`strings.Reader\`, \`bytes.Buffer\`, \`testing/fstest.MapFS\`, \`net/http/httptest\`).

### 1. Project and package design (modules 1–4)
- **Visuals:** \`toolchain\` viz for how a multi-package module builds; static directory trees for layouts (cmd/, internal/).
- **Exercises:** \`mcq\` and \`findbug\` questions on package boundaries, import cycles and exported API; one \`complete\` exercise that refactors a single file into well-named functions/types.

### 2. Files and encodings (modules 5–8)
- **Visuals:** \`exec\` traces of an \`io.Reader\` being drained in chunks through \`bufio\`; \`exec\` trace of \`json.Unmarshal\` filling a struct (fields matched by tag).
- **Exercises:** \`test\`-checked \`challenge\` exercises over \`io.Reader\` inputs (line counter, CSV aggregator, JSON round-trip with tags and a custom \`MarshalJSON\`). The encoding/json/v2 package (GA in Go 1.27) is introduced as a deep dive next to the v1 API.

### 3. HTTP and context (modules 9–14)
- **Visuals:** \`http\` viz for the request lifecycle with routes like \`GET /items/{id}\` and \`POST /items\` (Go 1.22 ServeMux patterns) and middleware chains \`["logging", "auth"]\`; \`concurrency\` \`select\` scenario to show a context deadline racing a slow operation (labeled conceptual).
- **Exercises:** \`test\` checks using \`httptest.NewRecorder\` and \`httptest.NewServer\` (loopback-only inside the test process) for handlers, routing with \`Request.PathValue\`, middleware ordering and client timeouts; \`findbug\` on unclosed response bodies and ignored \`ctx\`.

### 4. Standard-library toolbox (modules 15–18)
- **Visuals:** \`utf8\` viz reused for string iteration and \`strings.Builder\`; \`exec\` traces for time arithmetic; \`interface\` viz reused to show how \`reflect\` reads an interface value’s (type, value) pair.
- **Exercises:** \`predict\` questions on time formatting with the reference time and on regexp matches; \`test\`-checked exercises (log-line parser with \`regexp\`, struct-tag validator with \`reflect\`).

### 5. Generics (modules 19–21)
- **Visuals:** \`exec\` trace of instantiation and type inference; \`interface\` viz for constraints as type sets.
- **Exercises:** \`test\`-checked \`challenge\` exercises: generic \`Map/Filter/Reduce\`, a generic \`Set[T comparable]\` with iterator methods (\`iter.Seq\`, range-over-func since Go 1.23), a generic method (Go 1.27), a constraint with \`~\` terms; \`debug\` exercises with real compiler errors (missing constraint, non-comparable type argument).

### 6. Testing and logging (modules 22–29)
- **Visuals:** an \`exec\`-style trace of \`go test\` running subtests and cleanups.
- **Exercises:** the exercises in this group are themselves tests: learners write \`main_test.go\` content (table-driven tests, \`t.Run\` subtests, \`t.Cleanup\`, \`t.TempDir\`, golden files, a fuzz target with a seed corpus, a benchmark using \`b.Loop\` from Go 1.24). Logging exercises use \`log/slog\` (Go 1.21) with a \`TextHandler\`/\`JSONHandler\` writing to a buffer whose content is checked.`,
  modules: [
    {
      id: 'l3-m01-project-structure',
      number: 1,
      title: 'Project structure',
      summary: 'Laying out a module that grows: cmd/ for binaries, internal/ for private code, and why flat is fine at first.',
      concepts: ['Module root', 'cmd/<app>/main.go', 'internal/', 'Flat vs nested layouts', 'testdata/', 'Avoiding premature pkg/', 'Official module layout guidance'],
      dependsOn: ['l2-m16-modules', 'l2-m15-exported-identifiers'],
      lessons: [
        { id: 'l3-project-layout', title: 'Organizing a Go module', summary: 'Single-package, multi-command and server layouts from the official guidance, and when to split.', minutes: 14, status: 'planned' },
        { id: 'l3-project-main', title: 'Keeping main small', summary: 'A thin main that wires dependencies and calls run(), making the program testable.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l3-m02-package-design',
      number: 2,
      title: 'Package design',
      summary: 'Packages organized by responsibility, with short names, small APIs and no cycles.',
      concepts: ['Package naming', 'Avoiding util/common', 'Cohesion', 'Minimal exported API', 'Breaking import cycles', 'Doc comments and godoc', 'Examples as documentation'],
      dependsOn: ['l3-m01-project-structure', 'l2-m14-packages', 'l2-m17-interfaces'],
      lessons: [
        { id: 'l3-package-naming', title: 'Naming and scoping packages', summary: 'Names that read well at the call site (http.Client, not http.HTTPClient), and why util packages rot.', minutes: 12, status: 'planned' },
        { id: 'l3-package-api', title: 'Designing a package API', summary: 'Exporting the minimum, breaking cycles with interfaces, and documenting with doc comments and examples.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l3-m03-dependency-management',
      number: 3,
      title: 'Dependency management',
      summary: 'Managing third-party code over time: upgrades, replace directives, workspaces, tools and vulnerability checks.',
      concepts: ['go get -u / @version', 'go list -m all', 'replace and exclude', 'go work workspaces', 'tool directives (Go 1.24)', 'GOPROXY and GOSUMDB', 'govulncheck', 'Vendoring'],
      dependsOn: ['l2-m16-modules'],
      lessons: [
        { id: 'l3-deps-upgrading', title: 'Upgrading, pinning and replacing', summary: 'go get with versions, go list -m, replace for local forks, and the module proxy and checksum database.', minutes: 14, status: 'planned' },
        { id: 'l3-deps-workspaces-tools', title: 'Workspaces and tool dependencies', summary: 'go work for multi-module development, and tracking tools with tool directives (Go 1.24).', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l3-m04-stdlib-tour',
      number: 4,
      title: 'Exploring the standard library',
      summary: 'A map of the batteries included, and how to read package docs with go doc and pkg.go.dev.',
      concepts: ['go doc', 'pkg.go.dev', 'Package groups (io, encoding, net, sync, testing)', 'Reading examples', 'go doc -ex (Go 1.27)', 'cmp, slices, maps', 'Standard library before dependencies'],
      dependsOn: ['l2-m14-packages'],
      lessons: [
        { id: 'l3-stdlib-map', title: 'A map of the standard library', summary: 'The major package families and what each is for, so you reach for stdlib first.', minutes: 12, status: 'planned' },
        { id: 'l3-stdlib-reading-docs', title: 'Reading Go documentation', summary: 'go doc for symbols, -ex for examples (Go 1.27), pkg@version lookups, and pkg.go.dev.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l3-m05-files',
      number: 5,
      title: 'Working with files',
      summary: 'Opening, creating and closing files, paths, permissions, directories and the io/fs abstraction.',
      concepts: ['os.Open / os.Create / os.OpenFile', 'defer f.Close()', 'File modes', 'path/filepath', 'os.ReadDir', 'filepath.WalkDir', 'io/fs.FS', 'os.DirFS', 'os.Root (Go 1.24)', 'embed'],
      dependsOn: ['l2-m23-error-handling', 'l2-m17-interfaces'],
      lessons: [
        { id: 'l3-files-open-close', title: 'Opening, creating and closing files', summary: 'os.Open, os.Create and os.OpenFile flags, permissions, and closing reliably (including write errors).', minutes: 14, status: 'planned' },
        { id: 'l3-files-paths-dirs', title: 'Paths, directories and walking trees', summary: 'path/filepath, os.ReadDir, filepath.WalkDir, and confining access with os.Root.', minutes: 14, status: 'planned' },
        { id: 'l3-files-fs-embed', title: 'io/fs and embedded files', summary: 'Writing code against fs.FS so it works with disk, embed.FS and fstest.MapFS.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l3-m06-file-io',
      number: 6,
      title: 'Reading and writing files',
      summary: 'Streams with io.Reader and io.Writer, buffered I/O with bufio, and whole-file helpers.',
      concepts: ['os.ReadFile / os.WriteFile', 'io.Reader / io.Writer', 'io.Copy', 'bufio.Scanner', 'bufio.Writer and Flush', 'Scanner token limits', 'Atomic writes via rename'],
      dependsOn: ['l3-m05-files'],
      lessons: [
        { id: 'l3-io-readers-writers', title: 'io.Reader and io.Writer', summary: 'The two interfaces behind files, network and buffers, and composing them with io.Copy.', minutes: 16, status: 'planned' },
        { id: 'l3-io-bufio', title: 'Buffered I/O with bufio', summary: 'Line-by-line reading with Scanner, buffered writing, and remembering to Flush.', minutes: 12, status: 'planned' },
        { id: 'l3-io-safe-writes', title: 'Writing files safely', summary: 'os.WriteFile vs streaming, checking Close errors, and atomic replace via a temp file and rename.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l3-m07-json',
      number: 7,
      title: 'JSON',
      summary: 'encoding/json: struct mapping, streaming encoders/decoders, custom marshaling, and the new v2 API.',
      concepts: ['json.Marshal / Unmarshal', 'Struct tags', 'omitempty', 'json.Decoder / Encoder', 'DisallowUnknownFields', 'json.RawMessage', 'Marshaler / Unmarshaler', 'encoding/json/v2 (Go 1.27)'],
      dependsOn: ['l2-m09-struct-tags', 'l3-m06-file-io'],
      lessons: [
        { id: 'l3-json-basics', title: 'Encoding and decoding JSON', summary: 'Marshal and Unmarshal with tags, maps vs structs, and how unknown and missing fields behave.', minutes: 16, status: 'planned' },
        { id: 'l3-json-streaming-custom', title: 'Streaming and custom marshaling', summary: 'Encoder/Decoder over streams, RawMessage, and implementing MarshalJSON/UnmarshalJSON.', minutes: 14, status: 'planned' },
        { id: 'l3-json-v2', title: 'encoding/json/v2', summary: 'What changed in v2 (GA in Go 1.27): stricter defaults, options, and coexisting with v1.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l3-m08-csv',
      number: 8,
      title: 'CSV',
      summary: 'Reading and writing tabular data with encoding/csv.',
      concepts: ['csv.Reader', 'Read vs ReadAll', 'Quoting rules', 'FieldsPerRecord', 'csv.Writer and Flush', 'Error', 'Mapping rows to structs'],
      dependsOn: ['l3-m06-file-io', 'l2-m07-structs'],
      lessons: [
        { id: 'l3-csv', title: 'Reading and writing CSV', summary: 'Streaming records, handling quotes and ragged rows, writing with Flush and checking Error.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l3-m09-http-fundamentals',
      number: 9,
      title: 'HTTP fundamentals',
      summary: 'HTTP as Go models it: requests, responses, methods, status codes, headers and bodies.',
      concepts: ['Request / response', 'Methods and idempotency', 'Status codes', 'Headers', 'Bodies as streams', 'http.Request / http.Response', 'HTTP/1.1 vs HTTP/2'],
      dependsOn: ['l3-m06-file-io'],
      lessons: [
        { id: 'l3-http-protocol', title: 'HTTP for Go programmers', summary: 'Methods, status codes, headers and bodies, mapped onto net/http types.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l3-m10-http-clients',
      number: 10,
      title: 'HTTP clients',
      summary: 'Making requests correctly: timeouts, closing bodies, status checks and connection reuse.',
      concepts: ['http.Get vs http.Client', 'Client.Timeout', 'NewRequestWithContext', 'resp.Body.Close', 'Checking StatusCode', 'Transport and connection reuse', 'Decoding JSON responses'],
      dependsOn: ['l3-m09-http-fundamentals', 'l3-m07-json'],
      lessons: [
        { id: 'l3-http-client-basics', title: 'Making HTTP requests', summary: 'http.Client, building requests, reading and closing bodies, and checking status codes.', minutes: 14, status: 'planned' },
        { id: 'l3-http-client-production', title: 'Production-ready clients', summary: 'Never use a client without a timeout; contexts per request, Transport tuning and retries.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l3-m11-http-servers',
      number: 11,
      title: 'HTTP servers',
      summary: 'Handlers, the ServeMux, http.Server configuration and writing responses.',
      concepts: ['http.Handler', 'http.HandlerFunc', 'ResponseWriter', 'WriteHeader ordering', 'http.Server timeouts', 'Each request on its own goroutine', 'httptest'],
      dependsOn: ['l3-m09-http-fundamentals', 'l2-m17-interfaces'],
      lessons: [
        { id: 'l3-http-handlers', title: 'Handlers and ResponseWriter', summary: 'The Handler interface, HandlerFunc adapter, and writing headers, status and body in the right order.', minutes: 16, status: 'planned' },
        { id: 'l3-http-server-config', title: 'Configuring http.Server', summary: 'ReadTimeout, WriteTimeout, IdleTimeout and why ListenAndServe defaults are not production-ready.', minutes: 12, status: 'planned' },
        { id: 'l3-http-testing-handlers', title: 'Testing handlers with httptest', summary: 'ResponseRecorder for unit tests and httptest.Server for end-to-end client tests.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l3-m12-routing',
      number: 12,
      title: 'Routing',
      summary: 'The Go 1.22 ServeMux: method matching, path wildcards, precedence and Request.PathValue.',
      concepts: ['Patterns "GET /items/{id}"', 'Wildcards {name} and {path...}', '{$} exact match', 'Request.PathValue', 'Most-specific-wins precedence', '405 handling', 'Host patterns'],
      dependsOn: ['l3-m11-http-servers'],
      lessons: [
        { id: 'l3-routing-patterns', title: 'ServeMux patterns (Go 1.22+)', summary: 'Methods, wildcards, {$} and PathValue in the standard router.', minutes: 14, status: 'planned' },
        { id: 'l3-routing-precedence', title: 'Route precedence and conflicts', summary: 'How the mux picks the most specific pattern, panics on conflicts, and returns 405 vs 404.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l3-m13-middleware',
      number: 13,
      title: 'Middleware',
      summary: 'Wrapping handlers to add cross-cutting behavior: logging, recovery, auth and request IDs.',
      concepts: ['func(http.Handler) http.Handler', 'Chaining order', 'Wrapping ResponseWriter to capture status', 'Panic recovery', 'Passing values via context', 'Per-route vs global middleware'],
      dependsOn: ['l3-m12-routing', 'l1-m8-functions'],
      lessons: [
        { id: 'l3-middleware-pattern', title: 'The middleware pattern', summary: 'Handlers that wrap handlers, chaining order, and capturing the status code.', minutes: 14, status: 'planned' },
        { id: 'l3-middleware-common', title: 'Logging, recovery and request IDs', summary: 'Three middlewares every server needs, built from scratch and tested.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l3-m14-context',
      number: 14,
      title: 'context',
      summary: 'Carrying cancellation, deadlines and request-scoped values across API boundaries.',
      concepts: ['context.Context', 'Background / TODO', 'WithCancel', 'WithTimeout / WithDeadline', 'ctx.Done and ctx.Err', 'context.Cause', 'WithValue and key types', 'ctx as first parameter', 'Request.Context'],
      dependsOn: ['l3-m11-http-servers', 'l3-m10-http-clients'],
      lessons: [
        { id: 'l3-context-basics', title: 'context.Context', summary: 'The interface, the derivation tree, and cancelling with WithCancel and WithTimeout.', minutes: 16, status: 'planned' },
        { id: 'l3-context-http', title: 'Context in HTTP clients and servers', summary: 'Request.Context, client disconnects, outbound request deadlines, and context values done right.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l3-m15-time',
      number: 15,
      title: 'Time and dates',
      summary: 'time.Time, durations, formatting with the reference time, time zones and monotonic clocks.',
      concepts: ['time.Time', 'time.Duration', 'Reference time "2006-01-02 15:04:05"', 'Parse / Format', 'Locations and UTC', 'Monotonic clock readings', 'Timers and tickers', 'Comparing with Equal'],
      dependsOn: ['l2-m12-value-pointer-semantics', 'l1-m5-types'],
      lessons: [
        { id: 'l3-time-basics', title: 'Times and durations', summary: 'time.Time as a value, Duration arithmetic, Since/Until, and comparing with Equal.', minutes: 12, status: 'planned' },
        { id: 'l3-time-format-zones', title: 'Formatting, parsing and time zones', summary: 'The reference-time layout, RFC 3339, locations, and storing times in UTC.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l3-m16-strings',
      number: 16,
      title: 'Strings',
      summary: 'Efficient text processing with strings, strings.Builder, bytes, unicode and strconv.',
      concepts: ['strings package', 'strings.Builder', 'Cut / CutPrefix / CutLast (Go 1.27)', 'Fields and Split', 'strings.Lines / SplitSeq (Go 1.24)', 'bytes vs strings', 'unicode', 'strconv'],
      dependsOn: ['l1-m5-types', 'l2-m02-slices'],
      lessons: [
        { id: 'l3-strings-toolkit', title: 'The strings toolkit', summary: 'Searching, splitting, cutting, trimming and replacing, including iterator-returning helpers.', minutes: 14, status: 'planned' },
        { id: 'l3-strings-building', title: 'Building strings efficiently', summary: 'Why += in a loop is quadratic, strings.Builder, and when to work in []byte.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l3-m17-regexp',
      number: 17,
      title: 'Regular expressions',
      summary: 'The regexp package: RE2 syntax with linear-time matching, compiling once, and extracting groups.',
      concepts: ['regexp.MustCompile', 'RE2 syntax', 'Linear-time guarantee', 'No backreferences', 'FindStringSubmatch', 'Named groups', 'ReplaceAllString', 'Raw string literals for patterns'],
      dependsOn: ['l3-m16-strings'],
      lessons: [
        { id: 'l3-regexp', title: 'Regular expressions with regexp', summary: 'Compiling patterns, matching, submatches and replacement, and why Go uses RE2.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l3-m18-reflection',
      number: 18,
      title: 'Reflection',
      summary: 'Inspecting types and values at run time with reflect, and why it should be a last resort.',
      concepts: ['reflect.TypeOf / ValueOf', 'reflect.TypeFor', 'Kind vs Type', 'Struct fields and tags', 'Settability', 'Laws of reflection', 'Performance and safety costs'],
      dependsOn: ['l2-m19-empty-interface-any', 'l2-m09-struct-tags'],
      lessons: [
        { id: 'l3-reflect-basics', title: 'Types, values and kinds', summary: 'reflect.Type and reflect.Value, Kind, and walking struct fields and tags.', minutes: 14, status: 'planned' },
        { id: 'l3-reflect-setting', title: 'Setting values and the laws of reflection', summary: 'Addressability and settability, and when generics or interfaces are the better tool.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l3-m19-generics',
      number: 19,
      title: 'Generics',
      summary: 'Why Go added type parameters in 1.18, what problems they solve, and when an interface is still better.',
      concepts: ['Type parameters', 'Type arguments', 'Instantiation', 'Type inference', 'Generics vs interfaces vs any', 'When not to use generics'],
      dependsOn: ['l2-m17-interfaces', 'l2-m19-empty-interface-any', 'l1-m8-functions'],
      lessons: [
        { id: 'l3-generics-why', title: 'Why generics', summary: 'Code duplication vs any-based containers, and the design choices behind Go generics.', minutes: 12, status: 'planned' },
        { id: 'l3-generics-first', title: 'Your first generic function', summary: 'Type parameter lists, instantiation and inference with a generic Max and Map.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l3-m20-generic-functions-types',
      number: 20,
      title: 'Generic functions and types',
      summary: 'Generic data structures, generic methods (Go 1.27), and iterators built on range-over-func (Go 1.23).',
      concepts: ['Generic functions', 'Generic types (Stack[T])', 'Methods on generic types', 'Generic methods (Go 1.27)', 'Generic type aliases (Go 1.24)', 'iter.Seq / iter.Seq2', 'range-over-func (Go 1.23)', 'slices and maps generic helpers'],
      dependsOn: ['l3-m19-generics', 'l2-m13-methods'],
      lessons: [
        { id: 'l3-generic-types', title: 'Generic types and their methods', summary: 'Stack[T], Set[T], and methods that use the type’s parameters.', minutes: 14, status: 'planned' },
        { id: 'l3-generic-methods', title: 'Generic methods (Go 1.27)', summary: 'Methods that declare their own type parameters, and why they cannot implement interface methods.', minutes: 12, status: 'planned' },
        { id: 'l3-iterators', title: 'Iterators: iter.Seq and range-over-func', summary: 'Writing push iterators, ranging over them (Go 1.23), and using slices.Collect and maps.Keys.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l3-m21-constraints',
      number: 21,
      title: 'Constraints',
      summary: 'Interfaces as type sets: comparable, cmp.Ordered, union and ~ terms, and custom constraints.',
      concepts: ['Constraints are interfaces', 'Type sets', 'any', 'comparable', 'cmp.Ordered', 'Union terms A | B', '~T underlying-type terms', 'Self-referential constraints (Go 1.26)'],
      dependsOn: ['l3-m20-generic-functions-types'],
      lessons: [
        { id: 'l3-constraints-type-sets', title: 'Constraints as type sets', summary: 'any, comparable, cmp.Ordered, unions and ~ terms, and what operations each permits.', minutes: 14, status: 'planned' },
        { id: 'l3-constraints-custom', title: 'Writing custom constraints', summary: 'Method constraints, combining methods and type terms, and reading constraint errors.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l3-m22-testing',
      number: 22,
      title: 'Testing fundamentals',
      summary: 'The testing package and go test: test functions, failures, subtests, coverage and examples.',
      concepts: ['_test.go files', 'func TestX(t *testing.T)', 't.Error vs t.Fatal', 't.Run subtests', 'go test -run / -v / -cover', 'Example functions', 'Black-box tests (package x_test)', 't.Helper'],
      dependsOn: ['l2-m14-packages', 'l1-m8-functions'],
      lessons: [
        { id: 'l3-testing-basics', title: 'Writing and running tests', summary: 'Test functions, Error vs Fatal, go test flags and reading failures.', minutes: 14, status: 'planned' },
        { id: 'l3-testing-coverage-examples', title: 'Coverage and testable examples', summary: 'go test -cover, coverage profiles, and Example functions that double as docs.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l3-m23-table-driven-tests',
      number: 23,
      title: 'Table-driven tests',
      summary: 'The idiomatic way to test many cases: a slice of cases, a loop, and named subtests.',
      concepts: ['Case structs', 't.Run with case names', 'Parallel subtests', 'Loop variables (Go 1.22) and t.Parallel', 'Comparing with reflect.DeepEqual / slices.Equal', 'Readable failure messages'],
      dependsOn: ['l3-m22-testing', 'l2-m07-structs'],
      lessons: [
        { id: 'l3-table-tests', title: 'Table-driven tests', summary: 'Case tables, named subtests, and failure messages that say got vs want.', minutes: 14, status: 'planned' },
        { id: 'l3-table-tests-parallel', title: 'Parallel subtests', summary: 't.Parallel, shared state, and why per-iteration loop variables made this safe in Go 1.22.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l3-m24-test-fixtures',
      number: 24,
      title: 'Test fixtures',
      summary: 'Setting up and tearing down test state: testdata, temp dirs, golden files and TestMain.',
      concepts: ['testdata/ directory', 't.TempDir', 't.Cleanup', 't.Setenv', 't.Chdir (Go 1.24)', 't.Context (Go 1.24)', 'Golden files with -update flag', 'TestMain', 'fstest.MapFS'],
      dependsOn: ['l3-m23-table-driven-tests', 'l3-m05-files'],
      lessons: [
        { id: 'l3-fixtures-setup', title: 'Setup, cleanup and temporary state', summary: 't.TempDir, t.Cleanup, t.Setenv, t.Context and TestMain.', minutes: 12, status: 'planned' },
        { id: 'l3-fixtures-golden', title: 'testdata and golden files', summary: 'Reading fixtures from testdata/ and updating golden outputs with a flag.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l3-m25-benchmarks',
      number: 25,
      title: 'Benchmarks',
      summary: 'Measuring performance with testing.B: b.Loop (Go 1.24), allocations and comparing results.',
      concepts: ['func BenchmarkX(b *testing.B)', 'b.Loop (Go 1.24)', 'b.N (older style)', 'go test -bench / -benchmem', 'b.ReportAllocs', 'Sub-benchmarks', 'benchstat', 'Dead-code elimination pitfalls'],
      dependsOn: ['l3-m22-testing'],
      lessons: [
        { id: 'l3-benchmarks', title: 'Writing benchmarks with b.Loop', summary: 'Benchmark functions, b.Loop vs b.N, -benchmem, and reading ns/op and allocs/op.', minutes: 14, status: 'planned' },
        { id: 'l3-benchmarks-compare', title: 'Comparing benchmark results', summary: 'Noise, -count, and comparing runs with benchstat.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l3-m26-fuzzing',
      number: 26,
      title: 'Fuzzing',
      summary: 'Native coverage-guided fuzzing: fuzz targets, seed corpora and turning crashes into regression tests.',
      concepts: ['func FuzzX(f *testing.F)', 'f.Add seed corpus', 'f.Fuzz', 'go test -fuzz', 'testdata/fuzz corpus', 'Properties and round-trip checks', 'Supported argument types'],
      dependsOn: ['l3-m22-testing'],
      lessons: [
        { id: 'l3-fuzzing', title: 'Fuzz testing', summary: 'Writing a fuzz target, seeding it, running -fuzz, and keeping failing inputs as tests.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l3-m27-mocking-di',
      number: 27,
      title: 'Mocking and dependency injection',
      summary: 'Testing code with dependencies through small interfaces, constructor injection and hand-written fakes.',
      concepts: ['Constructor injection', 'Consumer-side interfaces', 'Fakes vs mocks vs stubs', 'Function-typed dependencies', 'httptest servers as fakes', 'Avoiding global state', 'Clock injection'],
      dependsOn: ['l3-m22-testing', 'l2-m18-implicit-implementation'],
      lessons: [
        { id: 'l3-di-constructor', title: 'Dependency injection without a framework', summary: 'Passing dependencies into constructors, and designing for testability.', minutes: 12, status: 'planned' },
        { id: 'l3-fakes-mocks', title: 'Fakes, stubs and mocks', summary: 'Hand-written fakes behind small interfaces, function fields, and when a mock library helps.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l3-m28-logging',
      number: 28,
      title: 'Logging',
      summary: 'The log package: what to log, where it goes, and why libraries should not log.',
      concepts: ['log.Printf / Println', 'log.Fatal and os.Exit', 'log.SetFlags / SetPrefix', 'log.New with io.Writer', 'Logging levels in practice', 'Libraries return errors, apps log'],
      dependsOn: ['l3-m06-file-io', 'l2-m23-error-handling'],
      lessons: [
        { id: 'l3-logging-log', title: 'The log package', summary: 'Loggers, flags, prefixes and outputs, and the os.Exit trap in log.Fatal.', minutes: 10, status: 'planned' },
        { id: 'l3-logging-practice', title: 'What and where to log', summary: 'Log at boundaries, not everywhere; errors vs logs; never log secrets.', minutes: 10, status: 'planned' },
      ],
    },
    {
      id: 'l3-m29-structured-logging',
      number: 29,
      title: 'Structured logging',
      summary: 'log/slog (Go 1.21): key-value records, levels, handlers, groups and context-aware logging.',
      concepts: ['slog.Info / Error with key-value pairs', 'slog.Attr', 'TextHandler / JSONHandler', 'HandlerOptions and Level', 'Logger.With', 'slog.Group', 'LogValuer', 'slog.SetDefault', 'Custom handlers'],
      dependsOn: ['l3-m28-logging', 'l3-m14-context'],
      lessons: [
        { id: 'l3-slog-basics', title: 'Structured logging with log/slog', summary: 'Records, attributes, levels and the Text and JSON handlers.', minutes: 14, status: 'planned' },
        { id: 'l3-slog-advanced', title: 'Loggers with context, groups and custom handlers', summary: 'Logger.With, groups, LogValuer for redaction, and wrapping a handler.', minutes: 14, status: 'planned' },
      ],
    },
  ],
}
