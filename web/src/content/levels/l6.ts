import type { Level } from '../../types/content.ts'

/**
 * LEVEL 6 structure (planned). Lesson ids are the contract for future lesson
 * files; status is derived at runtime from the lesson registry.
 */
export const level6: Level = {
  id: 'l6',
  number: 6,
  title: 'Advanced Go',
  goal: 'Understand how Go works under the hood — memory, the garbage collector, the compiler and the runtime — and use that knowledge to measure and optimize real programs.',
  objectives: [
    'State what the Go memory model guarantees and write race-free code that relies only on those guarantees',
    'Predict stack vs heap placement, confirm it with -gcflags=-m, and reduce avoidable allocations',
    'Explain the concurrent mark-sweep GC, tune it with GOGC and GOMEMLIMIT, and read GC traces',
    'Profile CPU, memory, blocking and goroutines with pprof, and diagnose latency with execution traces',
    'Explain interface values, reflection, maps and the scheduler as the gc runtime implements them, separating spec guarantees from implementation details',
    'Use unsafe, cgo, build constraints, cross-compilation and linker flags deliberately and safely',
    'Write advanced generic code, including generic methods (Go 1.27), and build CLI tools, analyzers and code generators',
  ],
  prerequisites: ['l4', 'l5'],
  estimatedHours: 60,
  completionCriteria: [
    'All Level 6 lessons completed',
    'Average quiz score of 75% or better',
    'At least one exercise passed in every module',
    'Produced and interpreted a CPU profile, a heap profile and an execution trace of your own program',
    'One Level 6 project finished, with a before/after benchmark showing a measured improvement',
  ],
  projectIds: ['p-task-scheduler', 'p-high-perf-http', 'p-di-framework', 'p-logging-library', 'p-dev-cli'],
  status: 'planned',
  contentPlan: `### How Level 6 will be built

Every lesson separates three layers explicitly: **spec guarantee** (go.dev/ref/spec, go.dev/ref/mem), **standard library contract** (pkg.go.dev docs) and **gc toolchain / runtime implementation detail** (may change between releases). Version-specific facts are stated with their release (e.g. Swiss-table maps 1.24, Green Tea GC default 1.26, generic methods 1.27).

### Module groups, visualizations and exercises
1. **Memory model, stack/heap, escape analysis, allocation (m01–m03, m06)** — \`exec\` traces with stack frames and heap objects, marking where escape analysis moves a value to the heap; \`concurrency\` *race* and *mutex* scenarios for happens-before. Exercises: *predict* (does it escape?), *debug* (data race fixed with sync/atomic), *test*-graded *challenge* that removes allocations verified with \`testing.AllocsPerRun\`.
2. **Garbage collection (m04–m05)** — \`gc\` viz with all presets: *basic* (roots, mark, sweep), *cycle* (unreachable cycles are collected), *slice-leak* (a small subslice keeps a large backing array alive; fix with \`slices.Clone\`). Exercises: *mcq* on GOGC/GOMEMLIMIT trade-offs, *debug* a retention leak.
3. **Struct layout and alignment (m07–m08)** — \`exec\` memory frames showing field offsets and padding (programs print \`unsafe.Sizeof/Alignof/Offsetof\`, so output is real). Exercises: *complete* a field reordering, *predict* sizes on amd64.
4. **Profiling, tracing and optimization (m09–m13)** — non-runnable walkthroughs of pprof/trace output (the sandbox can't serve pprof UIs), plus runnable benchmarks with \`b.Loop\`. Exercises: *challenge* optimize a function under a benchmark budget; *mcq* reading flame graphs.
5. **Compiler, interfaces, reflection, runtime (m14–m16, m22, m24)** — \`interface\` viz for itab/data pairs and nil-interface pitfalls, \`map\` viz annotated with the Swiss-table group model (labeled conceptual), \`concurrency\` *scheduler* scenario for G-M-P. Exercises: *predict* on interface equality and nil, *findbug* on reflection settability.
6. **unsafe, build constraints, cross-compilation, cgo, assembly, linker (m17–m21, m23)** — \`toolchain\` viz extended to GOOS/GOARCH and link steps; mostly non-runnable examples (cgo and assembly need a C toolchain / extra files). Exercises: *mcq* and *findbug* (unsafe.Pointer rules), one runnable \`-ldflags -X\` style version-variable exercise graded by output.
7. **Advanced generics and concurrency (m25–m26)** — \`exec\` traces of generic instantiation; \`concurrency\` *worker-pool*, *fan-in* and *mutex* scenarios for sharding and lock-free patterns. Exercises: *test*-graded *challenge* (generic container with a generic method), *debug* a sync.Pool misuse.
8. **Plugins, tooling, CLIs, code generation (m27–m30)** — no viz (text + code); exercises graded by *test* (an analyzer-like AST walk with go/ast over a source string; a flag-based CLI parser).

### Authoring order
m02–m06 (memory and GC — highest leverage) → m09–m13 (profiling) → m01 (memory model) → m15, m24 (interfaces and runtime internals) → m07–m08 → m25–m26 → m14, m16–m23 → m27–m30. Every runnable sample passes \`scripts/verify-content.ts\`; anything needing network, cgo, assembly files or a profiler UI is marked \`runnable: false\` with a reason.`,
  modules: [
    {
      id: 'l6-m01-memory-model',
      number: 1,
      title: 'The Go memory model',
      summary: 'What the spec-level memory model (go.dev/ref/mem) guarantees: happens-before, synchronizing operations, and why racy programs have no useful guarantees.',
      concepts: ['Happens-before', 'Synchronized before', 'Data races', 'Channel synchronization', 'Mutex synchronization', 'sync/atomic ordering', 'DRF-SC'],
      dependsOn: ['l4-m17-synchronization', 'l4-m22-atomics', 'l4-m23-race-conditions'],
      lessons: [
        { id: 'l6-memory-model-happens-before', title: 'Happens-before and synchronization', summary: 'How channel operations, mutexes, Once and atomics create ordering between goroutines.', minutes: 18, status: 'planned' },
        { id: 'l6-memory-model-races', title: 'What a data race really means', summary: 'Data-race-free programs behave sequentially consistently; racy ones can tear values and observe impossible states.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l6-m02-stack-heap',
      number: 2,
      title: 'Stack and heap',
      summary: 'The spec has no stack or heap; the gc implementation uses growable goroutine stacks and a GC-managed heap. Learn what lives where and why it matters for performance.',
      concepts: ['Goroutine stacks', 'Stack growth (copying)', 'Heap', 'Allocation cost', 'Spec vs implementation', 'Pointers to locals'],
      dependsOn: ['l2-m10-pointers', 'l4-m04-goroutine-internals'],
      lessons: [
        { id: 'l6-stack-heap-basics', title: 'Stacks, heaps and Go’s growable stacks', summary: 'Why returning a pointer to a local is safe in Go, and what it costs.', minutes: 16, status: 'planned' },
        { id: 'l6-stack-growth', title: 'How goroutine stacks grow', summary: 'Small initial stacks, stack copying on growth, and why pointers into the stack are rewritten.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l6-m03-escape-analysis',
      number: 3,
      title: 'Escape analysis',
      summary: 'How the compiler decides whether a value can stay on the stack, how to read -gcflags=-m output, and common reasons values escape.',
      concepts: ['-gcflags=-m', 'Escaping to heap', 'Interfaces and escapes', 'Closures capturing variables', 'Returning pointers', 'Slices of unknown size'],
      dependsOn: ['l6-m02-stack-heap', 'l1-m8-functions'],
      lessons: [
        { id: 'l6-escape-analysis-reading', title: 'Reading escape analysis output', summary: 'Run go build -gcflags=-m and interpret “moved to heap” and “escapes to heap”.', minutes: 16, status: 'planned' },
        { id: 'l6-escape-analysis-patterns', title: 'Why values escape and how to keep them local', summary: 'Interfaces, closures, unknown-size make and returned pointers — and when not to care.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l6-m04-garbage-collection',
      number: 4,
      title: 'Garbage collection',
      summary: 'Reachability, roots, and Go’s concurrent, non-moving, tri-color mark-sweep collector, plus how to tune it with GOGC and GOMEMLIMIT.',
      concepts: ['Reachability', 'Roots', 'Tri-color marking', 'Write barrier', 'Concurrent mark', 'Sweep', 'GOGC', 'GOMEMLIMIT', 'runtime/debug.SetMemoryLimit'],
      dependsOn: ['l6-m02-stack-heap'],
      lessons: [
        { id: 'l6-gc-reachability', title: 'Reachability and the mark-sweep cycle', summary: 'Roots, references, cycles, and what “garbage” means to the collector.', minutes: 16, status: 'planned' },
        { id: 'l6-gc-tuning', title: 'Tuning the GC: GOGC and GOMEMLIMIT', summary: 'The heap-growth target, the soft memory limit, and the CPU/memory trade-off.', minutes: 16, status: 'planned' },
        { id: 'l6-gc-retention', title: 'Memory that never becomes garbage', summary: 'Subslices pinning large arrays, growing maps, global caches and leaked goroutines.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m05-gc-internals',
      number: 5,
      title: 'GC internals',
      summary: 'Implementation details of the gc runtime collector: pacer, assists, write barriers, GODEBUG=gctrace, and the Green Tea collector (experiment in 1.25, default since 1.26).',
      concepts: ['GC pacer', 'Mark assists', 'Stop-the-world phases', 'gctrace', 'Green Tea GC', 'Finalizers vs runtime.AddCleanup', 'weak pointers'],
      dependsOn: ['l6-m04-garbage-collection'],
      lessons: [
        { id: 'l6-gc-pacer-assists', title: 'The pacer, assists and GC phases', summary: 'How the runtime schedules marking work and why allocation-heavy goroutines help mark.', minutes: 18, status: 'planned' },
        { id: 'l6-gc-green-tea', title: 'Green Tea: the current collector', summary: 'Why scanning small objects by memory span improves locality; experiment in Go 1.25, default in 1.26.', minutes: 14, status: 'planned' },
        { id: 'l6-gc-cleanup-weak', title: 'Cleanups, finalizers and weak pointers', summary: 'runtime.AddCleanup and the weak package (1.24) versus SetFinalizer, and their caveats.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m06-allocation',
      number: 6,
      title: 'Allocation',
      summary: 'How the gc runtime allocates: size classes, per-P caches, size-specialized allocation routines (1.27), and techniques for allocating less.',
      concepts: ['Size classes', 'mcache / mcentral / mheap', 'Tiny allocator', 'Size-specialized malloc (1.27)', 'Preallocation', 'sync.Pool', 'testing.AllocsPerRun'],
      dependsOn: ['l6-m03-escape-analysis', 'l2-m05-append-copy'],
      lessons: [
        { id: 'l6-allocation-runtime', title: 'How the runtime allocates memory', summary: 'Size classes, per-P caches and the Go 1.27 size-specialized fast paths for small objects.', minutes: 16, status: 'planned' },
        { id: 'l6-allocation-reducing', title: 'Allocating less', summary: 'Preallocating slices and maps, reusing buffers, strings.Builder and sync.Pool — measured, not guessed.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l6-m07-struct-layout',
      number: 7,
      title: 'Struct layout',
      summary: 'How struct fields are laid out in memory, how unsafe.Sizeof and Offsetof reveal it, and why layout affects cache behavior.',
      concepts: ['Field order', 'unsafe.Sizeof', 'unsafe.Offsetof', 'Zero-size fields', 'Cache lines', 'False sharing'],
      dependsOn: ['l2-m07-structs'],
      lessons: [
        { id: 'l6-struct-layout', title: 'Struct layout in memory', summary: 'Field offsets, sizes and the effect of field order, measured with package unsafe.', minutes: 14, status: 'planned' },
        { id: 'l6-false-sharing', title: 'Cache lines and false sharing', summary: 'Why two counters on one cache line slow down parallel code, and how padding fixes it.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l6-m08-alignment-padding',
      number: 8,
      title: 'Alignment and padding',
      summary: 'The spec’s size and alignment guarantees, platform-dependent alignment, padding, and 64-bit atomic alignment on 32-bit platforms.',
      concepts: ['unsafe.Alignof', 'Padding', 'Size and alignment guarantees', '32-bit vs 64-bit', 'atomic.Int64 alignment', 'fieldalignment'],
      dependsOn: ['l6-m07-struct-layout'],
      lessons: [
        { id: 'l6-alignment-padding', title: 'Alignment rules and padding', summary: 'What the spec guarantees, what amd64/arm64 do, and reordering fields to shrink structs.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m09-cpu-profiling',
      number: 9,
      title: 'CPU profiling',
      summary: 'Sample where CPU time goes using go test -cpuprofile and runtime/pprof, and read the result.',
      concepts: ['Sampling profiler', 'runtime/pprof.StartCPUProfile', 'go test -cpuprofile', 'Flat vs cumulative', 'Flame graphs'],
      dependsOn: ['l3-m25-benchmarks'],
      lessons: [
        { id: 'l6-cpu-profiling', title: 'Collecting and reading a CPU profile', summary: 'From benchmark to profile to the hot function, with flat vs cum explained.', minutes: 18, status: 'planned' },
      ],
    },
    {
      id: 'l6-m10-memory-profiling',
      number: 10,
      title: 'Memory profiling',
      summary: 'Heap and allocation profiles: inuse vs alloc space/objects, -memprofile, and finding allocation hot spots.',
      concepts: ['Heap profile', 'inuse_space / alloc_space', 'go test -memprofile', '-benchmem', 'runtime.MemStats', 'runtime/metrics'],
      dependsOn: ['l6-m09-cpu-profiling', 'l6-m06-allocation'],
      lessons: [
        { id: 'l6-memory-profiling', title: 'Heap and allocation profiles', summary: 'Find what allocates and what stays live, and tell the two apart.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l6-m11-pprof',
      number: 11,
      title: 'pprof in depth',
      summary: 'go tool pprof views (top, list, web UI), net/http/pprof endpoints, block/mutex/goroutine profiles and the goroutineleak profile (GA in 1.27).',
      concepts: ['go tool pprof', 'net/http/pprof', 'Block profile', 'Mutex profile', 'Goroutine profile', 'goroutineleak profile (1.27)', 'Profile comparison (-base)'],
      dependsOn: ['l6-m10-memory-profiling', 'l5-m03-net-http'],
      lessons: [
        { id: 'l6-pprof-tool', title: 'Driving go tool pprof', summary: 'top, list, peek, the web UI and diffing two profiles with -base.', minutes: 16, status: 'planned' },
        { id: 'l6-pprof-live', title: 'Profiling live services', summary: 'net/http/pprof safely, block and mutex profiles, and finding leaked goroutines with goroutineleak.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l6-m12-execution-tracing',
      number: 12,
      title: 'Execution tracing',
      summary: 'runtime/trace and go tool trace for latency problems profiles can’t show: scheduling delays, GC pauses, blocking — plus the FlightRecorder (1.25).',
      concepts: ['runtime/trace', 'go test -trace', 'go tool trace', 'Tasks and regions', 'Scheduler latency', 'trace.FlightRecorder'],
      dependsOn: ['l6-m11-pprof', 'l4-m05-scheduler'],
      lessons: [
        { id: 'l6-trace-basics', title: 'Recording and reading an execution trace', summary: 'Goroutine timelines, GC events, and annotating with tasks and regions.', minutes: 18, status: 'planned' },
        { id: 'l6-trace-flight-recorder', title: 'Flight recording in production', summary: 'Keep a ring buffer of recent trace data and snapshot it when something goes wrong (Go 1.25+).', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l6-m13-optimization',
      number: 13,
      title: 'Optimization',
      summary: 'A measurement-first workflow: benchmarks with b.Loop, benchstat comparisons, profile-guided optimization (default.pgo), and knowing when to stop.',
      concepts: ['Benchmark methodology', 'testing.B.Loop', 'benchstat', 'PGO (-pgo, default.pgo)', 'Algorithmic wins first', 'Allocation reduction'],
      dependsOn: ['l6-m09-cpu-profiling', 'l6-m10-memory-profiling'],
      lessons: [
        { id: 'l6-optimization-workflow', title: 'Measure, change, compare', summary: 'Reliable benchmarks, noise, and comparing runs statistically with benchstat.', minutes: 16, status: 'planned' },
        { id: 'l6-optimization-pgo', title: 'Profile-guided optimization', summary: 'Feeding a production CPU profile back to the compiler via default.pgo.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m14-compiler-fundamentals',
      number: 14,
      title: 'Compiler fundamentals',
      summary: 'The phases of the gc compiler — parsing, type checking, IR, SSA, code generation — and the tools to inspect them.',
      concepts: ['Parsing', 'Type checking', 'IR', 'SSA', 'go build -x', 'go tool compile', 'Build cache'],
      dependsOn: ['l1-m2-setup'],
      lessons: [
        { id: 'l6-compiler-pipeline', title: 'From source to object file', summary: 'What go build actually runs, and the compiler’s pipeline from syntax to SSA to machine code.', minutes: 16, status: 'planned' },
        { id: 'l6-compiler-inspecting', title: 'Inspecting compiler output', summary: 'gcflags -S for assembly, GOSSAFUNC for SSA, and -m for optimization decisions.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m15-interface-internals',
      number: 15,
      title: 'Interfaces internally',
      summary: 'How the gc runtime represents interface values (type/itab word + data word), dynamic dispatch, nil-interface pitfalls and allocation when boxing values.',
      concepts: ['iface / eface', 'itab', 'Dynamic dispatch', 'Boxing allocations', 'Typed nil in interface', 'Devirtualization'],
      dependsOn: ['l2-m17-interfaces', 'l2-m20-type-assertions', 'l6-m03-escape-analysis'],
      lessons: [
        { id: 'l6-interface-representation', title: 'Inside an interface value', summary: 'The two-word representation, itabs and how method calls are dispatched.', minutes: 16, status: 'planned' },
        { id: 'l6-interface-costs', title: 'Costs and pitfalls of interfaces', summary: 'Boxing allocations, typed-nil errors, and when the compiler devirtualizes.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m16-reflection-internals',
      number: 16,
      title: 'Reflection internals',
      summary: 'How reflect.Type and reflect.Value map onto runtime type descriptors, settability rules, and the performance cost of reflection.',
      concepts: ['Runtime type descriptors', 'reflect.Type / Value', 'Settability (CanSet)', 'reflect.TypeFor', 'Reflection cost', 'Caching reflected metadata'],
      dependsOn: ['l3-m18-reflection', 'l6-m15-interface-internals'],
      lessons: [
        { id: 'l6-reflection-internals', title: 'How reflection sees your types', summary: 'From interface value to reflect.Value, and why only addressable values are settable.', minutes: 16, status: 'planned' },
        { id: 'l6-reflection-performance', title: 'Making reflective code fast', summary: 'Cache per-type metadata once, avoid per-call reflection, or generate code instead.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l6-m17-unsafe',
      number: 17,
      title: 'unsafe',
      summary: 'Package unsafe and the documented unsafe.Pointer conversion rules; unsafe.Slice, unsafe.String and when (rarely) it is justified.',
      concepts: ['unsafe.Pointer rules', 'uintptr', 'unsafe.Slice', 'unsafe.String / StringData', 'go vet unsafeptr', 'Compatibility risk'],
      dependsOn: ['l6-m07-struct-layout', 'l2-m10-pointers'],
      lessons: [
        { id: 'l6-unsafe-pointer-rules', title: 'unsafe.Pointer and its rules', summary: 'The valid conversion patterns from the package docs and why the others break under GC.', minutes: 16, status: 'planned' },
        { id: 'l6-unsafe-slice-string', title: 'Zero-copy with unsafe.Slice and unsafe.String', summary: 'Converting without copying, and the immutability promise you must keep.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l6-m18-build-constraints',
      number: 18,
      title: 'Build constraints',
      summary: '//go:build expressions, filename suffixes (_linux, _amd64, _test), custom tags, and per-file language version downgrades.',
      concepts: ['//go:build', 'GOOS/GOARCH file suffixes', 'Custom tags (-tags)', 'go1.N tags', 'Integration-test tags'],
      dependsOn: ['l2-m14-packages', 'l1-m2-setup'],
      lessons: [
        { id: 'l6-build-constraints', title: 'Conditional compilation with //go:build', summary: 'Boolean tag expressions, filename conventions and testing with -tags.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m19-cross-compilation',
      number: 19,
      title: 'Cross-compilation',
      summary: 'Building for other platforms with GOOS/GOARCH, why pure-Go cross-compiles trivially, CGO_ENABLED, and reproducible builds with -trimpath.',
      concepts: ['GOOS / GOARCH', 'go tool dist list', 'CGO_ENABLED=0', 'Static binaries', '-trimpath', 'Reproducible builds'],
      dependsOn: ['l6-m18-build-constraints'],
      lessons: [
        { id: 'l6-cross-compilation', title: 'One machine, every platform', summary: 'GOOS/GOARCH matrices, static binaries and what cgo changes.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m20-cgo',
      number: 20,
      title: 'cgo',
      summary: 'Calling C from Go: the import "C" preamble, type conversions, pointer-passing rules, call overhead, and the build/deploy costs.',
      concepts: ['import "C"', 'C types and conversions', 'cgo pointer-passing rules', 'Call overhead', 'runtime/cgo.Handle', 'When to avoid cgo'],
      dependsOn: ['l6-m19-cross-compilation', 'l6-m17-unsafe'],
      lessons: [
        { id: 'l6-cgo-basics', title: 'Calling C from Go', summary: 'Preambles, C types and memory ownership across the boundary.', minutes: 16, status: 'planned' },
        { id: 'l6-cgo-tradeoffs', title: 'The real cost of cgo', summary: 'Per-call overhead, pointer rules, cross-compilation pain, and pure-Go alternatives.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l6-m21-assembly',
      number: 21,
      title: 'Assembly intro',
      summary: 'Reading Go’s Plan 9-style assembly, the go:noescape and ABI conventions, and writing a tiny assembly function with a Go fallback.',
      concepts: ['Plan 9 assembler syntax', 'Pseudo-registers (FP, SB, SP)', 'TEXT directives', 'ABI0 vs ABIInternal', 'go tool objdump', 'Pure-Go fallbacks'],
      dependsOn: ['l6-m14-compiler-fundamentals', 'l6-m18-build-constraints'],
      lessons: [
        { id: 'l6-assembly-reading', title: 'Reading Go assembly', summary: 'Map compiler output back to source with -S and objdump.', minutes: 16, status: 'planned' },
        { id: 'l6-assembly-writing', title: 'Writing a small assembly function', summary: 'A .s file, its Go declaration, build tags for the fallback, and why it’s rarely worth it.', minutes: 16, status: 'planned' },
      ],
    },
    {
      id: 'l6-m22-compiler-optimizations',
      number: 22,
      title: 'Compiler optimizations',
      summary: 'Inlining budgets, bounds-check elimination, dead-code elimination and devirtualization in the gc compiler, and how to write code they can optimize.',
      concepts: ['Inlining', 'Mid-stack inlining', 'Bounds-check elimination', '-d=ssa/check_bce', 'Dead code elimination', 'Devirtualization', 'PGO-driven inlining'],
      dependsOn: ['l6-m14-compiler-fundamentals', 'l6-m13-optimization'],
      lessons: [
        { id: 'l6-inlining', title: 'Inlining', summary: 'What gets inlined, how to see the decisions, and how PGO raises budgets for hot calls.', minutes: 14, status: 'planned' },
        { id: 'l6-bce', title: 'Bounds-check elimination', summary: 'Proving indexes are in range so the compiler can drop checks.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m23-linker',
      number: 23,
      title: 'The linker',
      summary: 'What the linker does, -ldflags (-X for version strings, -s -w to strip), embedded build info (debug.ReadBuildInfo, go version -m) and binary size.',
      concepts: ['go tool link', '-ldflags -X', '-s -w', 'runtime/debug.ReadBuildInfo', 'go version -m', 'Dead code elimination at link time', 'Binary size'],
      dependsOn: ['l6-m14-compiler-fundamentals'],
      lessons: [
        { id: 'l6-linker-flags', title: 'Linker flags and build metadata', summary: 'Inject versions with -X, strip symbols, and read embedded VCS/module info.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m24-runtime-internals',
      number: 24,
      title: 'Runtime internals',
      summary: 'How the gc runtime implements core features: Swiss-table maps (since 1.24), channels (hchan, wait queues), the G-M-P scheduler with preemption, and timers.',
      concepts: ['Swiss-table maps (1.24)', 'Map growth', 'hchan and sudog', 'G-M-P revisited', 'Async preemption', 'netpoller', 'Timers'],
      dependsOn: ['l4-m05-scheduler', 'l2-m06-maps', 'l4-m07-channels'],
      lessons: [
        { id: 'l6-runtime-maps', title: 'Inside maps: Swiss tables', summary: 'Groups, control bytes and probing in the Go 1.24+ map implementation — and what the spec leaves unspecified.', minutes: 18, status: 'planned' },
        { id: 'l6-runtime-channels', title: 'Inside channels', summary: 'The channel struct, buffers, wait queues and direct handoff between goroutines.', minutes: 16, status: 'planned' },
        { id: 'l6-runtime-scheduler', title: 'Scheduler deep dive', summary: 'Work stealing, syscalls and the netpoller, and asynchronous preemption.', minutes: 18, status: 'planned' },
      ],
    },
    {
      id: 'l6-m25-advanced-generics',
      number: 25,
      title: 'Advanced generics',
      summary: 'Generic methods (Go 1.27), self-referential constraints (1.26), generic type aliases (1.24), type inference limits, and how gc implements generics (GC-shape stenciling with dictionaries).',
      concepts: ['Generic methods (1.27)', 'Self-referential constraints (1.26)', 'Generic type aliases (1.24)', 'Type inference', 'Core types', 'GC shape stenciling', 'Generics vs interfaces performance'],
      dependsOn: ['l3-m21-constraints', 'l3-m20-generic-functions-types', 'l6-m15-interface-internals'],
      lessons: [
        { id: 'l6-generic-methods', title: 'Generic methods', summary: 'Methods with their own type parameters in Go 1.27, and why they cannot implement interface methods.', minutes: 16, status: 'planned' },
        { id: 'l6-generics-advanced-constraints', title: 'Advanced constraints and inference', summary: 'Self-referential constraints, generic aliases, and where inference gives up.', minutes: 16, status: 'planned' },
        { id: 'l6-generics-implementation', title: 'How generics are compiled', summary: 'GC-shape stenciling and dictionaries, and what that means for performance.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m26-advanced-concurrency',
      number: 26,
      title: 'Advanced concurrency',
      summary: 'Lock sharding, lock-free structures with sync/atomic, sync.Pool and sync.Map trade-offs, interning with unique, and bounding concurrency under load.',
      concepts: ['Lock sharding', 'atomic.Pointer / CAS loops', 'sync.Pool', 'sync.Map', 'unique.Make', 'Backpressure', 'Contention profiling'],
      dependsOn: ['l6-m01-memory-model', 'l4-m29-concurrency-patterns', 'l4-m22-atomics'],
      lessons: [
        { id: 'l6-concurrency-contention', title: 'Reducing contention', summary: 'Sharded locks, per-P style designs and reading the mutex profile.', minutes: 16, status: 'planned' },
        { id: 'l6-concurrency-lock-free', title: 'Lock-free with sync/atomic', summary: 'Compare-and-swap loops, atomic.Pointer, and the ABA-style pitfalls to respect.', minutes: 16, status: 'planned' },
        { id: 'l6-concurrency-pool-map-unique', title: 'sync.Pool, sync.Map and unique', summary: 'When each helps, when it hurts, and how the GC interacts with pools.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m27-plugins',
      number: 27,
      title: 'Plugins',
      summary: 'The plugin package (-buildmode=plugin), its strict limitations, and the extension mechanisms Go programs usually choose instead (subprocess/RPC, WebAssembly, compile-time registration).',
      concepts: ['-buildmode=plugin', 'plugin.Open / Lookup', 'Platform and version lock-step', 'Subprocess / RPC plugins', 'Registration via init'],
      dependsOn: ['l6-m23-linker', 'l2-m17-interfaces'],
      lessons: [
        { id: 'l6-plugins', title: 'Plugins and their alternatives', summary: 'What package plugin can do, why it’s rarely used, and safer extension designs.', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m28-custom-tooling',
      number: 28,
      title: 'Custom tooling',
      summary: 'Analyzing Go source with go/parser, go/ast and go/types, writing go/analysis analyzers, and the modernizers that power go fix (rewritten in 1.26).',
      concepts: ['go/parser', 'go/ast', 'go/types', 'golang.org/x/tools/go/analysis', 'go vet -vettool', 'go fix modernizers', '//go:fix inline'],
      dependsOn: ['l6-m14-compiler-fundamentals', 'l3-m18-reflection'],
      lessons: [
        { id: 'l6-tooling-ast', title: 'Parsing and walking Go code', summary: 'Build an AST, walk it, and type-check it with go/types.', minutes: 16, status: 'planned' },
        { id: 'l6-tooling-analyzers', title: 'Writing an analyzer', summary: 'The go/analysis framework, running it under go vet, and suggested fixes.', minutes: 16, status: 'planned' },
        { id: 'l6-tooling-go-fix', title: 'go fix and modernizers', summary: 'Apply modernizers, and use //go:fix inline to automate your own API migrations.', minutes: 12, status: 'planned' },
      ],
    },
    {
      id: 'l6-m29-cli-tools',
      number: 29,
      title: 'CLI tools',
      summary: 'Building polished command-line tools: flag and subcommands, stdin/stdout piping, exit codes, signals, configuration precedence and distribution.',
      concepts: ['flag package', 'flag.FlagSet subcommands', 'os.Args', 'Exit codes', 'stdin/stdout/stderr', 'signal.NotifyContext', 'go install distribution'],
      dependsOn: ['l3-m06-file-io', 'l4-m26-context-cancellation'],
      lessons: [
        { id: 'l6-cli-flags-subcommands', title: 'Flags and subcommands', summary: 'flag.FlagSet per subcommand, usage text and validation.', minutes: 14, status: 'planned' },
        { id: 'l6-cli-unix-citizen', title: 'Being a good Unix citizen', summary: 'Streams, exit codes, Ctrl-C handling and config precedence (flags > env > file).', minutes: 14, status: 'planned' },
      ],
    },
    {
      id: 'l6-m30-code-generation',
      number: 30,
      title: 'Code generation',
      summary: 'go generate, text/template-based generators, stringer, and formatting generated code with go/format — the alternative to reflection when performance or type safety matter.',
      concepts: ['//go:generate', 'go generate', 'text/template', 'go/format', 'stringer', '"Code generated ... DO NOT EDIT."', 'Generics vs generation'],
      dependsOn: ['l6-m28-custom-tooling', 'l3-m20-generic-functions-types'],
      lessons: [
        { id: 'l6-codegen-go-generate', title: 'go generate and generated code', summary: 'Directives, the generated-file header convention, and checking generated code into the repo.', minutes: 14, status: 'planned' },
        { id: 'l6-codegen-writing', title: 'Writing a generator', summary: 'Parse input, render with text/template, gofmt with go/format.', minutes: 16, status: 'planned' },
      ],
    },
  ],
}
