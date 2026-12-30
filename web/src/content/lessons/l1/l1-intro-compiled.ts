import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
  id: 'l1-intro-compiled',
  moduleId: 'l1-m1-intro',
  title: 'Compiled languages and how Go compares',
  minutes: 14,
  glossary: ['go-build', 'garbage-collector', 'scheduler', 'cross-compilation', 'inlining', 'escape-analysis'],
  objectives: [
    'Explain the difference between ahead-of-time compilation, bytecode VMs and interpreters',
    'Describe what the Go compiler produces and what the Go runtime does at run time',
    'Compare Go with Python, JavaScript, Java and Rust on concrete trade-offs',
    'Choose Go (or not) for a project with clear reasons',
  ],
  skills: ['fundamentals'],
  intro: `"Compiled" describes **when** your source is turned into machine instructions. Go compiles **ahead of time (AOT)**: \`go build\` type-checks your whole program, translates it to native machine code for one OS/CPU pair, and links it with the Go runtime into a single executable. At run time there is no interpreter and no JIT warming up.

That choice explains much of Go's character: type errors are caught before the program ever runs, startup is near-instant, and deployment is "copy one binary". The cost is a compile step and a separate binary per target platform - which Go mitigates with very fast compilation and trivial cross-compilation (\`GOOS=linux GOARCH=arm64 go build\`).

No language wins everywhere. This lesson places Go next to Python, JavaScript, Java and Rust so you can recognize the trade-offs rather than repeat slogans.`,
  analogy: `An interpreter is a live translator at a meeting: flexible, starts instantly, but every sentence pays the translation cost. A JIT-compiled VM (Java, V8) is a translator who memorizes phrases you repeat and gets faster over time. Go is a book translated once before publication: you wait for the translation up front, then every reader reads native text at full speed - but you need a separate edition per language (OS/architecture).`,
  visual: {
    spec: { kind: 'toolchain', props: { command: 'build' } },
    caption: `**Conceptual model** of \`go build\`: each package is parsed, type-checked and compiled to object code (reusing the **build cache** for unchanged packages), then the linker combines your packages, their dependencies and the runtime into one executable. Errors such as type mismatches stop the pipeline at the type-check stage - before anything runs.`,
  },
  internals: `### Execution models, compared
- **Go (gc):** AOT-compiled to native code; runtime (GC, scheduler) linked into the binary.
- **Python (CPython):** compiled to bytecode, executed by an interpreter loop.
- **JavaScript (V8 / Node.js):** parsed and interpreted, hot code JIT-compiled to native code.
- **Java (HotSpot JVM):** compiled to bytecode by \`javac\`; the JVM interprets and JIT-compiles hot code.
- **Rust (rustc):** AOT-compiled via LLVM to native code; no GC, minimal runtime.

### What Go's compiler does (gc implementation detail)
1. **Parse** each file into a syntax tree.
2. **Type-check** the package against the exported data of its imports (not their source - this is one reason builds are fast).
3. Convert to an SSA intermediate form, optimize (inlining, escape analysis, bounds-check elimination), and generate machine code.
4. **Link** all packages plus the runtime into one executable, statically linked by default.

### What the spec guarantees
The spec defines the language's meaning - types, evaluation order, memory model - not how it is executed. "AOT to native code" is a property of the gc (and gccgo) implementations. Note that a **garbage collector** and a **scheduler** still run inside your process: compiled does not mean "no runtime".`,
  deepDive: `### Fair trade-offs, one by one
**Go vs Python.** Python wins on ecosystem breadth for data science/ML, REPL-driven exploration and terse scripting. Go typically runs CPU-bound code much faster, uses multiple cores from one process (CPython's default build has a global interpreter lock), catches type errors at compile time, and ships as one binary instead of an interpreter plus dependencies.

**Go vs JavaScript/TypeScript (Node.js).** Node runs your code on a single-threaded event loop with \`async\`/\`await\`; it shines for I/O and shares a language with the browser. Go lets you write straightforward *blocking* code in goroutines while the runtime multiplexes them over all cores, so CPU-heavy work does not stall other requests. TypeScript's types are erased at run time; Go's are enforced by the compiler and runtime.

**Go vs Java.** The JVM has a huge, mature ecosystem, several sophisticated GCs and excellent long-run JIT performance. Java 21's virtual threads narrowed Go's concurrency advantage. Go tends to win on startup time, memory footprint, build speed, deployment simplicity and a smaller language; Java offers richer abstractions (inheritance, annotations, a larger type system).

**Go vs Rust.** Rust has no garbage collector and its borrow checker proves memory safety *and* absence of data races at compile time, giving predictable latency and top performance. The price is a steeper learning curve and slower compiles. Go is simpler and faster to compile; data races are possible and are caught at run time with the race detector (\`go test -race\`). GC pauses are short but non-zero.

**Where Go fits best:** network services and APIs, cloud infrastructure (Docker, Kubernetes, Terraform, Prometheus), CLIs and DevOps tooling. **Weaker fits:** GUI/desktop apps, ML research, hard-real-time or tiny embedded systems.`,
  example: {
    code: `package main

import "fmt"

type language struct {
	name     string
	model    string
	typing   string
	parallel bool // can one process run code on several cores at once?
}

func main() {
	langs := []language{
		{"Go", "AOT native", "static", true},
		{"Python", "bytecode VM", "dynamic", false},
		{"Java", "bytecode + JIT", "static", true},
		{"Rust", "AOT native", "static", true},
	}

	fmt.Printf("%-8s %-15s %-8s %s\\n", "LANG", "EXECUTION", "TYPING", "PARALLEL")
	for _, l := range langs {
		fmt.Printf("%-8s %-15s %-8s %t\\n", l.name, l.model, l.typing, l.parallel)
	}
}
`,
    runnable: true,
    expectedOutput: `LANG     EXECUTION       TYPING   PARALLEL
Go       AOT native      static   true
Python   bytecode VM     dynamic  false
Java     bytecode + JIT  static   true
Rust     AOT native      static   true`,
  },
  walkthrough: [
    { lines: [5, 10], text: `A **struct** groups fields. Field types are fixed at compile time; putting a number in \`name\` would be a compile error, not a runtime surprise.` },
    { lines: [12, 18], text: `A slice literal of structs. Positional struct literals like \`{"Go", ...}\` must list every field in order. (Python's row says \`false\` because CPython's default build has a global interpreter lock.)` },
    { lines: [20, 20], text: `\`%-8s\` left-aligns a string in an 8-character column; \`%t\` prints a bool. \`go vet\` checks that verbs match argument types.` },
    { lines: [21, 23], text: `\`for _, l := range langs\` iterates over the slice; \`_\` discards the index. The whole program was compiled to machine code before this loop ever ran.` },
  ],
  mistakes: [
    {
      title: 'Thinking "compiled" means "no runtime"',
      explanation: `Go binaries contain a runtime: a garbage collector, a goroutine scheduler and stack management. It is not a VM, but it does use CPU and memory. Profile before assuming Go behaves like C.`,
    },
    {
      title: 'Expecting a binary to run on any OS or CPU',
      wrong: `go build            # on a Mac (arm64)
scp app server:     # Linux amd64 server: "exec format error"`,
      right: `GOOS=linux GOARCH=amd64 go build -o app
scp app server:`,
      explanation: `A native binary targets one OS/architecture. Cross-compiling is built in: set \`GOOS\` and \`GOARCH\` (list them with \`go tool dist list\`). Pure-Go programs cross-compile without extra tooling; cgo complicates it.`,
    },
    {
      title: 'Picking a language by benchmark alone',
      explanation: `Rust can beat Go on raw speed and Python has unmatched ML libraries. The deciding factors are usually team skills, ecosystem, latency requirements, deployment and maintenance cost. Go's strength is the *combination*: good performance, simple language, fast builds, easy deployment.`,
    },
  ],
  bestPractices: [
    `Let the compiler work for you: lean on static types so mistakes show up at build time, not in production.`,
    `Build one static binary per target with \`GOOS\`/\`GOARCH\`; prefer pure-Go dependencies to keep cross-compilation trivial.`,
    `Measure (benchmarks, pprof) before claiming Go is faster or slower than an alternative.`,
    `Use Go where its strengths matter - network services, infrastructure, CLIs - and be honest about weaker fits.`,
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which statement about a binary produced by `go build` is true?',
      options: [
        'It contains bytecode that a Go VM interprets',
        'It contains native machine code plus the Go runtime (GC, scheduler)',
        'It is JIT-compiled the first time it runs',
        'It requires a Go installation on the machine that runs it',
      ],
      answer: 1,
      explanation: `gc compiles ahead of time to native code and statically links the runtime. The target machine does not need Go installed.`,
    },
    {
      kind: 'mcq',
      prompt: 'Compared with Rust, what is a genuine trade-off Go makes?',
      options: [
        'Go cannot use multiple CPU cores',
        'Go uses a garbage collector and catches data races only at run time (race detector), in exchange for a simpler language and faster builds',
        'Go is interpreted, Rust is compiled',
        'Go has no static types',
      ],
      answer: 1,
      explanation: `Both compile to native code and are statically typed. Rust proves memory safety and data-race freedom at compile time without a GC; Go chooses GC and simplicity, and offers \`-race\` to detect races while testing.`,
    },
    {
      kind: 'predict',
      prompt: 'What does this program print? (Watch the column widths.)',
      code: `package main

import "fmt"

func main() {
	fmt.Printf("[%-6s|%4d]\\n", "Go", 7)
	fmt.Printf("[%6s|%-4d]\\n", "Rust", 42)
}
`,
      answer: `[Go    |   7]
[  Rust|42  ]`,
      explanation: `\`%-6s\` pads on the right to 6 characters; \`%6s\` pads on the left. The same applies to \`%4d\` (right-aligned) and \`%-4d\` (left-aligned).`,
    },
    {
      kind: 'findbug',
      prompt: 'Which line stops this program from compiling? (Go catches it before anything runs.)',
      code: `package main

import "fmt"

func main() {
	count := 3
	price := 2.5
	total := count * price
	fmt.Println(total)
}
`,
      bugLines: [8],
      explanation: `\`invalid operation: count * price (mismatched types int and float64)\`. Go never converts numeric types implicitly; write \`float64(count) * price\`. A dynamic language would only discover type problems at run time.`,
    },
  ],
  exercises: [
    {
      id: 'l1-intro-compiled-ex1',
      title: 'Add JavaScript to the comparison table',
      kind: 'complete',
      difficulty: 'easy',
      prompt: `Extend the table so it has a row for **JavaScript (Node.js)** between Python and Java, with execution model \`interp + JIT\`, typing \`dynamic\`, and \`false\` for parallel (a single Node process runs your JavaScript on one event-loop thread unless you use worker threads).

Then fix the header so the output matches exactly.`,
      starter: `package main

import "fmt"

type language struct {
	name     string
	model    string
	typing   string
	parallel bool
}

func main() {
	langs := []language{
		{"Go", "AOT native", "static", true},
		{"Python", "bytecode VM", "dynamic", false},
		// TODO: add JavaScript here
		{"Java", "bytecode + JIT", "static", true},
	}

	// TODO: the header should be LANG, EXECUTION, TYPING, PARALLEL
	fmt.Printf("%-11s %-15s %-8s %s\\n", "?", "?", "?", "?")
	for _, l := range langs {
		fmt.Printf("%-11s %-15s %-8s %t\\n", l.name, l.model, l.typing, l.parallel)
	}
}
`,
      solution: `package main

import "fmt"

type language struct {
	name     string
	model    string
	typing   string
	parallel bool
}

func main() {
	langs := []language{
		{"Go", "AOT native", "static", true},
		{"Python", "bytecode VM", "dynamic", false},
		{"JavaScript", "interp + JIT", "dynamic", false},
		{"Java", "bytecode + JIT", "static", true},
	}

	fmt.Printf("%-11s %-15s %-8s %s\\n", "LANG", "EXECUTION", "TYPING", "PARALLEL")
	for _, l := range langs {
		fmt.Printf("%-11s %-15s %-8s %t\\n", l.name, l.model, l.typing, l.parallel)
	}
}
`,
      hints: [
        'A positional struct literal lists the fields in declaration order: `{name, model, typing, parallel}`.',
        'Add `{"JavaScript", "interp + JIT", "dynamic", false},` between the Python and Java rows.',
        'Replace the four `"?"` arguments with `"LANG", "EXECUTION", "TYPING", "PARALLEL"`.',
      ],
      check: { type: 'output', expected: `LANG        EXECUTION       TYPING   PARALLEL
Go          AOT native      static   true
Python      bytecode VM     dynamic  false
JavaScript  interp + JIT    dynamic  false
Java        bytecode + JIT  static   true` },
      expectedOutputDescription: 'A five-line aligned table with a JavaScript row between Python and Java.',
    },
  ],
  summary: [
    'Go compiles ahead of time to native machine code and links a runtime (GC, scheduler) into one executable - no VM, no JIT.',
    'Type errors are compile errors; numeric types never convert implicitly.',
    'Binaries target one OS/arch; cross-compile with GOOS and GOARCH.',
    'Python and JavaScript trade run-time speed and type safety for flexibility and ecosystem; Java trades footprint and startup for a mature JIT/JVM; Rust trades simplicity and build speed for GC-free, compile-time-proven safety.',
    'Go is strongest for network services, cloud infrastructure and CLIs.',
  ],
  furtherReading: [
    { title: 'Go FAQ: Does Go have a runtime? / Why is my binary large?', url: 'https://go.dev/doc/faq', kind: 'official' },
    { title: 'Go at Google: Language Design in the Service of Software Engineering', url: 'https://go.dev/talks/2012/splash.article', kind: 'official', note: 'Why dependency handling makes Go builds fast.' },
    { title: 'cmd/compile: the Go compiler', url: 'https://pkg.go.dev/cmd/compile', kind: 'package' },
    { title: 'A Guide to the Go Garbage Collector', url: 'https://go.dev/doc/gc-guide', kind: 'official', note: 'What the runtime\'s GC does and how to tune it.' },
  ],
  thinking: {
    model: 'Every language picks *when* the hard work happens: before the program runs (compile), while it warms up (JIT), or on every line (interpreter). Go pays at build time so run time is fast and predictable, and the runtime it ships is a helper inside the binary, not a VM around it.',
    questions: [
      'When does this language turn source into machine code: before shipping, at start-up, or line by line?',
      'Which mistakes does that let it catch before the program ever runs?',
      'Which OS and CPU will the binary run on, and did I build for that target?',
      'Does my workload care most about start-up, steady-state speed, memory, or developer speed?',
    ],
    approach: [
      'List the constraints that actually matter for the project: latency, memory, deploy target, team skills, libraries.',
      'Place each candidate language on the timeline of when work happens (AOT, JIT, interpreted).',
      'Compare on those constraints only, not on headline benchmarks.',
      'Check the deployment story: one static binary per GOOS/GOARCH versus a runtime to install.',
    ],
    rulesOfThumb: [
      'A Go binary is built for one OS/CPU pair; cross-compile with `GOOS` and `GOARCH` rather than expecting portability.',
      'Pick a language for the team and the ecosystem first, raw speed second; the exception is a proven hot path.',
      'Compiled does not mean runtime-free: Go still has a GC and a scheduler, and their behaviour shows up under load.',
    ],
    misconceptions: [
      {
        myth: 'Compiled languages have no runtime.',
        reality: 'Go links its runtime (GC, goroutine scheduler, maps) into every binary; it just has no interpreter or JIT.',
      },
      {
        myth: 'The fastest language in a benchmark is the right choice.',
        reality: 'Benchmarks measure one workload; build time, safety, hiring and libraries usually matter more for a service.',
      },
    ],
    models: ['name-the-tradeoff', 'first-principles-physics'],
  },
}
