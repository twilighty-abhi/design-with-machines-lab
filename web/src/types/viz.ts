/**
 * Visualization contract. Content files describe a visualization with a VizSpec;
 * the viz registry (src/viz/index.ts) maps `kind` to a React component that
 * receives `props`. Every component is interactive and must say whether it is a
 * conceptual model or an exact picture of Go behavior (see `fidelity`).
 *
 * Content authors: only use the kinds and props defined here.
 */

/** Markdown subset string (see src/types/content.ts: Md). */
export type Md = string

// ---------------------------------------------------------------------------
// exec — step-by-step code execution with call stack, memory, heap and output.
// Covers: variables, scope, pointers, closures, recursion, defer, structs.
// Traces are hand-authored by content writers and MUST match what the real
// program does (verify by running the program).
// ---------------------------------------------------------------------------
export interface ExecVar {
  name: string
  type: string
  /** Display value as Go would print it, e.g. `42`, `"hi"`, `0xc000012080`, `[1 2 3]`. */
  value: string
  /** Optional illustrative address, e.g. `0xc000012080`. Addresses are illustrative, not real. */
  addr?: string
  /** If this var is a pointer/reference: the `addr` of another var or the `id` of a heap object. */
  pointsTo?: string
  /** Highlight as changed in this step. */
  changed?: boolean
}
export interface ExecFrame {
  /** Function name, e.g. `main`, `add`, `factorial(3)`. Top of stack = last element. */
  func: string
  vars: ExecVar[]
  /** Deferred calls pending in this frame, in registration order. */
  deferred?: string[]
}
export interface ExecHeapObject {
  id: string
  /** e.g. `[4]int (backing array)`, `Point`, `closure env`. */
  label: string
  fields: ExecVar[]
  /** Set false to show the object as unreachable (garbage). */
  reachable?: boolean
}
export interface ExecStep {
  /** 1-based line in `code` that is about to run / just ran (see `note`). */
  line: number
  /** Short explanation of what this step does. */
  note: Md
  /** Full call stack snapshot (bottom first). */
  frames: ExecFrame[]
  heap?: ExecHeapObject[]
  /** Cumulative program stdout so far. */
  output?: string
  /**
   * Optional scope panel: the lexical blocks visible at this step, OUTERMOST
   * first (e.g. package, func main, if, for). An inner name that repeats an
   * outer one is shown as shadowing it.
   */
  scope?: ExecScopeBlock[]
}
export interface ExecScopeBlock {
  /** Block label, e.g. `package main`, `func main`, `if block`, `for i`. */
  block: string
  /** Names declared in this block that are in scope at this step. */
  names: string[]
}
export interface ExecVizProps {
  code: string
  steps: ExecStep[]
  /** Optional title over the panel. */
  title?: string
}

// ---------------------------------------------------------------------------
// slice — interactive slice playground: underlying array, len, cap, pointer.
// User runs operations (append, reslice s[a:b], s[a:b:c], copy, index write)
// and sees when a new backing array is allocated. Growth uses the real Go
// growth rule for small slices (double while cap < 256) and is labeled as
// "runtime implementation detail, may change between versions".
// ---------------------------------------------------------------------------
export interface SliceVizProps {
  /** Initial elements of the first slice `s`. */
  initial: number[]
  /** Initial capacity (>= initial.length). Defaults to initial.length. */
  cap?: number
  /** Optional preset sequence of Go statements to step through, e.g. ["t := s[1:3]", "t = append(t, 99)", "t[0] = 7"]. */
  script?: string[]
}

// ---------------------------------------------------------------------------
// bits — integer representation: bits, signed/unsigned, overflow, conversion.
// ---------------------------------------------------------------------------
export type IntType = 'int8' | 'uint8' | 'int16' | 'uint16' | 'int32' | 'uint32'
export interface BitsVizProps {
  type: IntType
  initial: number
  /** Allow switching the type to see conversion (e.g. int8(200) wraps). */
  allowTypeSwitch?: boolean
}

// ---------------------------------------------------------------------------
// utf8 — string vs bytes vs runes. Shows UTF-8 encoding per rune, len(s) vs
// rune count, s[i] (byte) vs for-range (rune) iteration.
// ---------------------------------------------------------------------------
export interface Utf8VizProps {
  initial: string
}

// ---------------------------------------------------------------------------
// toolchain — how `go run`, `go build`, `go install` flow from source to binary
// (parse → type-check → compile packages → link → binary; build cache; GOBIN).
// ---------------------------------------------------------------------------
export interface ToolchainVizProps {
  /** Which command to show first. */
  command?: 'run' | 'build' | 'install'
}

// ---------------------------------------------------------------------------
// expr — expression tree: parses a Go expression of int/bool literals and
// operators, shows the precedence tree and evaluates it step by step.
// Supported: + - * / % << >> & | ^ &^ == != < <= > >= && || ! unary -, parens.
// ---------------------------------------------------------------------------
export interface ExprVizProps {
  initial: string
  /** Extra examples the user can pick from. */
  presets?: string[]
}

// ---------------------------------------------------------------------------
// flow — control flow visualizer: if/switch/for drawn as a flowchart that
// highlights the path taken for a user-chosen input.
// ---------------------------------------------------------------------------
export interface FlowVizProps {
  /** Built-in program to visualize. */
  program: 'if-else' | 'switch' | 'switch-fallthrough' | 'for-classic' | 'for-while' | 'break-continue'
}

// ---------------------------------------------------------------------------
// map — hash map: keys hashed into buckets/groups, lookups, comma-ok, delete,
// random iteration order. Conceptual model (labeled), not the exact Swiss-table
// layout used since Go 1.24.
// ---------------------------------------------------------------------------
export interface MapVizProps {
  initial?: Record<string, number>
}

// ---------------------------------------------------------------------------
// interface — drag/connect concrete types to interfaces; shows method sets
// (value vs pointer receivers), satisfaction, interface value (type, data)
// pair, nil-interface vs interface holding nil pointer, type assertions.
// ---------------------------------------------------------------------------
export interface IfaceMethod {
  /** Signature, e.g. `Area() float64`. */
  sig: string
}
export interface IfaceTypeMethod extends IfaceMethod {
  receiver: 'value' | 'pointer'
}
export interface InterfaceVizProps {
  interfaces: { name: string; methods: IfaceMethod[] }[]
  types: { name: string; methods: IfaceTypeMethod[] }[]
}

// ---------------------------------------------------------------------------
// concurrency — goroutine/channel/mutex playground with timelines.
// The simulation is a CONCEPTUAL model and must be labeled as such.
// ---------------------------------------------------------------------------
export type ConcurrencyScenario =
  | 'goroutines' // N goroutines + main; main exiting kills them; WaitGroup fix
  | 'unbuffered' // send blocks until receive
  | 'buffered' // buffer fills, sender blocks when full
  | 'close-range' // close + range over channel
  | 'select' // select over multiple channels + timeout
  | 'race' // unsynchronized counter++ lost updates
  | 'mutex' // same counter with sync.Mutex
  | 'deadlock' // all goroutines asleep
  | 'worker-pool' // jobs channel, N workers, results
  | 'pipeline' // stage1 -> stage2 -> stage3
  | 'fan-in' // multiple producers merged
  | 'scheduler' // G-M-P model: goroutines on run queues across P's, GOMAXPROCS
  | 'rwmutex' // readers share an RWMutex, a writer excludes them, a waiting writer blocks new readers
  | 'pipeline-cancel' // consumer stops early; without a done channel the stages leak (toggle: done-channel fix)
  | 'done-broadcast' // close(done) wakes N waiting workers at once
export interface ConcurrencyVizProps {
  scenario: ConcurrencyScenario
  /** Initial goroutine/worker count where relevant. User can change it. */
  workers?: number
  /** Buffer size for buffered scenarios. */
  buffer?: number
  /** Initial state of the scenario's fix toggle (e.g. start with the WaitGroup fix applied). */
  fix?: boolean
}

// ---------------------------------------------------------------------------
// http — request lifecycle through a Go net/http server.
// ---------------------------------------------------------------------------
export interface HttpVizProps {
  /** Routes registered on the ServeMux, e.g. ["GET /users/{id}", "POST /users"]. */
  routes?: string[]
  /** Middleware chain names in order, e.g. ["logging", "auth"]. */
  middleware?: string[]
  /** Whether the handler performs a DB query step. */
  withDB?: boolean
  /**
   * How the `auth` middleware behaves. 'header' (default): 401 when the
   * Authorization header is missing. 'identify': no credentials → continue
   * anonymously; invalid credentials → 401; valid → user in the context.
   */
  auth?: 'header' | 'identify'
  /** With auth 'identify': route patterns wrapped in requireUser (401 for anonymous callers). */
  protected?: string[]
}

// ---------------------------------------------------------------------------
// gc — heap objects, roots, references; user adds/removes references and runs
// a mark phase (tri-color) then sweep. Conceptual model of Go's concurrent
// mark-sweep collector.
// ---------------------------------------------------------------------------
export interface GcVizProps {
  preset?: 'basic' | 'cycle' | 'slice-leak'
}

// ---------------------------------------------------------------------------
// db — database/sql connection pool, concurrent queries, transactions,
// commit/rollback, SetMaxOpenConns. Conceptual simulation.
// ---------------------------------------------------------------------------
export interface DbVizProps {
  maxOpen?: number
  scenario?: 'pool' | 'transaction'
}


// ===========================================================================
// TRACK B — system design visualizations and labs
// Every one is a simulation/model: badge 'model', with assumptions listed.
// ===========================================================================

// arch — architecture diagram with animated request flows and validation.
// The same engine powers the full Architecture Designer lab (/labs/architecture).
export type ArchComponentKind =
  | 'client' | 'cdn' | 'dns' | 'load-balancer' | 'api-gateway' | 'reverse-proxy'
  | 'go-service' | 'microservice' | 'postgres' | 'redis' | 'kafka' | 'rabbitmq'
  | 'object-storage' | 'worker' | 'monitoring' | 'search' | 'external-api'
  | 'etcd' | 'kube-apiserver' | 'secret-manager'
export type ArchProtocol = 'http' | 'https' | 'grpc' | 'websocket' | 'tcp' | 'udp' | 'sql' | 'redis' | 'amqp' | 'kafka' | 's3' | 'otlp'
export interface ArchNode {
  id: string
  kind: ArchComponentKind
  label: string
  /** Centre of the node on the canvas, in px (canvas is 1000×600 logical units). */
  x: number
  y: number
  /** Number of instances (>1 removes it as a single point of failure where applicable). */
  replicas?: number
  /** Free-form config shown in the inspector, e.g. { "maxConns": 50, "region": "eu-west-1" }. */
  config?: Record<string, string | number | boolean>
}
export interface ArchEdge {
  id: string
  from: string
  to: string
  protocol: ArchProtocol
  /** Asynchronous (fire-and-forget / via a broker) vs request-response. */
  async?: boolean
  label?: string
  /**
   * 'consume': the arrow points from a consumer to the broker it pulls from
   * (Kafka fetch, SQS poll). Drawn as a pull, and the consumer is only
   * degraded (not down) when the broker fails. Replaces label-based guessing.
   */
  role?: 'consume'
}
export interface ArchFlow {
  id: string
  name: string
  /** Ordered hops; `reverse` animates a response travelling back along the edge. */
  steps: { edge: string; reverse?: boolean; note?: string }[]
}
export interface ArchDesign {
  nodes: ArchNode[]
  edges: ArchEdge[]
  flows?: ArchFlow[]
}
export interface ArchVizProps {
  design: ArchDesign
  title?: string
  /** Show the validator's findings next to the diagram. Default true. */
  showValidation?: boolean
  /** Allow editing (drag/connect) inside the lesson; edits are not saved. Default false. */
  editable?: boolean
}

// dist — distributed systems simulator (nodes, network, failures) with guided experiments.
export type DistExperiment =
  | 'cap' | 'eventual-consistency' | 'strong-consistency' | 'leader-follower' | 'quorum'
  | 'leader-election' | 'two-phase-commit' | 'saga' | 'idempotency' | 'backpressure'
  | 'distributed-lock' | 'retries'
  | 'gossip' | 'hash-ring' | 'outbox'
export interface DistVizProps {
  experiment: DistExperiment
  /** Node count where relevant (default chosen by the experiment). */
  nodes?: number
  /** Initial PRNG seed (default 1). Pick one whose run shows the effect the caption describes. */
  seed?: number
}

// dblab — database internals lab: in-browser mini SQL engine + internals views.
export type DbLabScenario =
  | 'sql-execution' | 'index-btree' | 'transactions-acid' | 'isolation-levels' | 'mvcc'
  | 'row-locking' | 'deadlock' | 'replication' | 'sharding' | 'connection-pool' | 'caching' | 'data-growth'
export interface DbLabVizProps {
  scenario: DbLabScenario
  /** Start a step-based scenario at this 0-based step (earlier steps are replayed). Default 0. */
  initialStep?: number
}

// scale — workload/capacity simulator with documented queueing assumptions.
export type ScaleScenario = 'single-server' | 'horizontal-scaling' | 'add-cache' | 'queue-backpressure' | 'db-bottleneck' | 'custom'
  | 'bulkhead'
/** Simulator knobs a lesson may preset (a subset of the simulator's config; unspecified knobs keep the scenario's values). */
export interface ScaleInitial {
  rps?: number
  arrival?: 'open' | 'closed'
  users?: number
  ramp?: boolean
  lb?: boolean
  servers?: number
  cores?: number
  cpuMs?: number
  memPerReqMB?: number
  timeoutMs?: number
  queueBounded?: boolean
  queueCap?: number
  db?: boolean
  dbConns?: number
  dbMs?: number
  writeFrac?: number
  replicas?: number
  cache?: boolean
  hitRate?: number
  async?: boolean
  /** A second downstream dependency (e.g. a recommendations API) called by a fraction of requests. */
  dep?: boolean
  /** Fraction of requests (0..1) that call the dependency. */
  depFrac?: number
  /** Dependency response time (ms). */
  depMs?: number
  /** Per-dependency bulkhead: cap concurrent calls to the dependency per server; excess calls fail fast to a fallback. */
  bulkhead?: boolean
  /** Bulkhead size (concurrent dependency calls per server). */
  bulkheadCap?: number
}
export interface ScaleVizProps {
  scenario: ScaleScenario
  /** Override some knobs of the scenario's starting configuration. */
  initial?: ScaleInitial
}

// concept — focused system design primitives.
export type SdConcept = 'load-balancing' | 'consistent-hashing' | 'token-bucket' | 'cache-patterns' | 'cdn' | 'message-queue'
export interface ConceptVizProps {
  concept: SdConcept
}

// net — networking & web foundations.
export type NetScenario = 'latency-numbers' | 'osi-layers' | 'tcp-handshake' | 'dns-resolution' | 'tls-handshake' | 'http-evolution' | 'url-to-page'
export interface NetVizProps {
  scenario: NetScenario
}

// cloud — infrastructure lab: processes, containers, Kubernetes, delivery.
export type CloudScenario =
  | 'linux-processes' | 'containers' | 'container-networking' | 'k8s-architecture' | 'pods'
  | 'deployment-rollout' | 'services' | 'ingress' | 'service-discovery' | 'cicd' | 'reverse-proxy' | 'iac'
export interface CloudVizProps {
  scenario: CloudScenario
}


// circuit-breaker — closed → open → half-open state machine driven by a
// dependency whose health changes over time. Step-based, deterministic.
export type BreakerScenario =
  | 'outage' // dependency fails for a while, then recovers
  | 'flapping' // dependency recovers briefly and fails again: probes re-open the breaker
  | 'slow-calls' // calls time out instead of erroring: timeouts count as failures
export interface CircuitBreakerVizProps {
  scenario?: BreakerScenario
  /** Consecutive failures that open the breaker. Default 3. */
  threshold?: number
  /** Cooldown while open before a half-open probe, in ticks. Default 4. */
  cooldown?: number
  /** Successful probes needed in half-open to close again. Default 1. */
  probes?: number
  /** Start with the breaker disabled (every call goes to the dependency) to compare. Default false. */
  disabled?: boolean
}

// trace-waterfall — a distributed trace as a span waterfall with the
// critical path and the slowest span (by self time) highlighted.
export interface TraceSpan {
  id: string
  /** Parent span id; omit for the root span. */
  parent?: string
  service: string
  name: string
  /** Start offset from the trace start, in ms. */
  start: number
  /** Duration in ms. */
  duration: number
  kind?: 'server' | 'client' | 'internal' | 'producer' | 'consumer'
  status?: 'ok' | 'error'
  attrs?: Record<string, string | number | boolean>
}
export type TracePreset = 'checkout' | 'n-plus-one' | 'fan-out' | 'async-queue'
export interface TraceWaterfallVizProps {
  /** Built-in example trace (ignored when `spans` is given). Default 'checkout'. */
  preset?: TracePreset
  /** A hand-authored trace. Times are illustrative; label them as such in the caption. */
  spans?: TraceSpan[]
  title?: string
}

// stream-windows — event time vs processing time: tumbling or sliding
// windows, a watermark, allowed lateness and late events.
export interface StreamEvent {
  id: string
  /** When it happened (event time), in seconds. */
  eventTime: number
  /** When the processor sees it (processing time), in seconds. */
  arrival: number
  /** Optional key shown on the event. */
  key?: string
}
export interface StreamWindowsVizProps {
  window?: 'tumbling' | 'sliding'
  /** Window length in seconds. Default 10. */
  size?: number
  /** Sliding windows only: slide in seconds. Default size / 2. */
  slide?: number
  /** Watermark = max event time seen − this delay. Default 4. */
  watermarkDelay?: number
  /** Accept late events into a fired window for this long after its end (updates the result). Default 0. */
  allowedLateness?: number
  /** Event set (default: a built-in set with out-of-order and late events). */
  events?: StreamEvent[]
}

// latency-histogram — latency samples, histogram buckets, mean vs percentiles,
// histogram_quantile interpolation error and an SLO line.
export type LatencyPreset = 'healthy' | 'long-tail' | 'bimodal' | 'saturated'
export interface LatencyHistogramVizProps {
  preset?: LatencyPreset
  /** Bucket upper bounds in ms (Prometheus `le`), ascending. Default 5..2500 ms. */
  buckets?: number[]
  /** SLO latency threshold in ms. Default 300. */
  sloMs?: number
  /** Number of synthetic samples. Default 2000. */
  samples?: number
}

export type VizSpec =
  | { kind: 'exec'; props: ExecVizProps }
  | { kind: 'slice'; props: SliceVizProps }
  | { kind: 'bits'; props: BitsVizProps }
  | { kind: 'utf8'; props: Utf8VizProps }
  | { kind: 'toolchain'; props: ToolchainVizProps }
  | { kind: 'expr'; props: ExprVizProps }
  | { kind: 'flow'; props: FlowVizProps }
  | { kind: 'map'; props: MapVizProps }
  | { kind: 'interface'; props: InterfaceVizProps }
  | { kind: 'concurrency'; props: ConcurrencyVizProps }
  | { kind: 'http'; props: HttpVizProps }
  | { kind: 'gc'; props: GcVizProps }
  | { kind: 'db'; props: DbVizProps }
  | { kind: 'arch'; props: ArchVizProps }
  | { kind: 'dist'; props: DistVizProps }
  | { kind: 'dblab'; props: DbLabVizProps }
  | { kind: 'scale'; props: ScaleVizProps }
  | { kind: 'concept'; props: ConceptVizProps }
  | { kind: 'net'; props: NetVizProps }
  | { kind: 'cloud'; props: CloudVizProps }
  | { kind: 'circuit-breaker'; props: CircuitBreakerVizProps }
  | { kind: 'trace-waterfall'; props: TraceWaterfallVizProps }
  | { kind: 'stream-windows'; props: StreamWindowsVizProps }
  | { kind: 'latency-histogram'; props: LatencyHistogramVizProps }
  | { kind: 'modgraph'; props: ModGraphVizProps }
  | { kind: 'visibility'; props: VisibilityVizProps }
  | { kind: 'structjson'; props: StructJsonVizProps }
  | { kind: 'ifacelayout'; props: IfaceLayoutVizProps }
  | { kind: 'scene'; props: SceneVizProps }

export type VizKind = VizSpec['kind']

// ===========================================================================
// More Go-track visualizations (appended; keep new kinds at the end)
// ===========================================================================

// modgraph — module requirement graph with Minimal Version Selection: walks
// the graph from the main module and selects, per module path, the highest
// required version. `/vN` major versions are separate module paths.
export interface ModGraphModule {
  path: string
  version: string
  /** Requirements as `path@version`, e.g. `example.com/c@v1.3.0`. */
  requires?: string[]
}
export interface ModGraph {
  /** Main module path, e.g. `example.com/app`. */
  main: string
  /** The main module's own requirements (`path@version`). */
  requires: string[]
  /** Every module version in the graph, including ones nobody requires (shown faded). */
  modules: ModGraphModule[]
  /** Optional `go get` the learner can toggle: requirements added to (or raised in) the main go.mod. */
  upgrade?: { command: string; add: string[] }
}
export type ModGraphPreset = 'quote' | 'basic' | 'major'
export interface ModGraphVizProps {
  /** Built-in graph. Ignored when `graph` is given. Default 'basic'. */
  preset?: ModGraphPreset
  graph?: ModGraph
  title?: string
}

// visibility — which identifiers and packages a package may use: exported vs
// unexported names, and the `internal/` import rule.
export interface VisPackage {
  /** Full import path, e.g. `example.com/shop/internal/db`. */
  path: string
  /** Declared identifiers: `Name`, or `Type.field` / `Type.Method` for fields and methods. */
  idents?: string[]
}
export type VisibilityPreset = 'exported' | 'internal'
export interface VisibilityVizProps {
  /** Built-in example. Ignored when `packages` is given. Default 'exported'. */
  preset?: VisibilityPreset
  /** Main module path, e.g. `example.com/shop`. */
  module?: string
  packages?: VisPackage[]
  /** Guided steps: importing package + the reference it makes, e.g. `example.com/shop/cart.Cart.discount`. */
  tour?: { from: string; ref: string }[]
}

// structjson — struct fields ⇄ JSON object keys via `json` struct tags
// (renaming, `-`, `omitempty`, `omitzero`, `string`), marshal and unmarshal.
export interface JsonField {
  name: string
  /** Go type as written, e.g. `string`, `int`, `[]string`, `*Address`, `time.Time`. */
  type: string
  /** Full raw tag (without backquotes), e.g. `json:"name,omitempty"`. */
  tag?: string
  /** The field's value as encoding/json would encode it: `"Ada"`, `0`, `null`, `[]`, `{"City":"Oslo"}`. */
  value: string
  /** For struct-typed fields: is the value the zero value (for `omitzero`)? Auto-detected for other types. */
  zero?: boolean
}
export type StructJsonPreset = 'tags' | 'omit' | 'decode'
export interface StructJsonVizProps {
  /** Built-in example. Ignored when `fields` is given. Default 'tags'. */
  preset?: StructJsonPreset
  typeName?: string
  fields?: JsonField[]
  /** JSON object to decode in unmarshal mode. */
  input?: string
  /** Initial direction. Default 'marshal'. */
  mode?: 'marshal' | 'unmarshal'
}

// ifacelayout — the two-word interface value: eface (_type, data) for `any`,
// iface (itab, data) for non-empty interfaces; itab contents; nil vs
// interface holding a nil pointer. gc implementation detail, labeled as such.
export type IfaceLayoutPreset = 'eface-iface' | 'nil-pointer'
export interface IfaceLayoutVizProps {
  preset?: IfaceLayoutPreset
}

// scene — embeds a story's animated isometric scene (src/content/stories/<storyId>.ts) with its
// step player. `steps` picks which steps to show (0-based, in order); default: all of them.
export interface SceneVizProps {
  storyId: string
  steps?: number[]
}
