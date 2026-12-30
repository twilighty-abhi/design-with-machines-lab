import type { Lesson } from '../../../types/content.ts'

const code = `package main

import "fmt"

var a = trace("a", b+1) // needs b, so b is initialized first
var b = trace("b", 1)

func trace(name string, v int) int {
	fmt.Printf("init var %s = %d\\n", name, v)
	return v
}

func init() {
	fmt.Println("init #1: a+b =", a+b)
}

func init() {
	fmt.Println("init #2")
}

func main() {
	fmt.Println("main starts")
	defer fmt.Println("deferred call runs as main returns")
	fmt.Println("main ends")
}
`

const lines = [
  'init var b = 1\n',
  'init var a = 2\n',
  'init #1: a+b = 3\n',
  'init #2\n',
  'main starts\n',
  'main ends\n',
  'deferred call runs as main returns\n',
]
const out = (n: number) => lines.slice(0, n).join('')
const PKG = 'package main (vars)'
const pkg = (a: string, b: string, changed?: 'a' | 'b') => ({
  func: PKG,
  vars: [
    { name: 'a', type: 'int', value: a, changed: changed === 'a' },
    { name: 'b', type: 'int', value: b, changed: changed === 'b' },
  ],
})
const DEFER = 'fmt.Println("deferred call runs as main returns")'

export const lesson: Lesson = {
  id: 'l1-first-execution',
  moduleId: 'l1-m3-first-program',
  title: 'How a Go program runs',
  minutes: 12,
  glossary: ['package-initialization', 'init-function', 'package-main', 'import-path', 'goroutine'],
  objectives: [
    'Describe the order: imported packages, package-level variables, init functions, main',
    'Predict variable initialization order from dependencies, not just source order',
    'Know when to use init (rarely) and its rules',
    'Explain how a program exits: main returning, os.Exit, panics, and what happens to goroutines and defers',
  ],
  skills: ['fundamentals'],
  intro: `Before your \`main\` runs, Go **initializes** every package in the program. For each package: first everything it imports, then its package-level variables, then its \`init\` functions. Only when the \`main\` package is fully initialized does the runtime call \`main.main\`. When \`main\` returns, the program exits.

Why so formal? Package-level variables can depend on each other and on other packages, and Go has no constructors or static blocks with ad-hoc ordering. A precise, dependency-driven order means a variable is never read before it's computed, and the same program initializes the same way every time.

The surprise for newcomers: package-level variables are initialized in **dependency order**, not strictly top to bottom - and an \`init\` function runs automatically, cannot be called, and you can have several per file.`,
  analogy: `Opening a restaurant each morning: suppliers' deliveries arrive first (imported packages), then the prep cooks make stocks in the order recipes require - you can't make the sauce before the stock it uses (dependency-ordered variables) - then the opening checklist runs (\`init\` functions, in order). Only then do the doors open (\`main\`). When the manager closes the doors (\`main\` returns), everyone goes home, mid-task or not.`,
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Initialization, then main',
        code,
        steps: [
          { line: 3, note: 'Imported packages are initialized first - here `fmt` (and everything it imports). Our package-level variables already exist, holding their **zero values**.', frames: [pkg('0', '0')] },
          { line: 5, note: '`a` comes first in source, but its initializer references `b`, which is not initialized yet. `a` is not "ready", so Go picks the earliest ready variable: `b`.', frames: [pkg('0', '0')] },
          { line: 6, note: 'Initializing `b`: call `trace("b", 1)`.', frames: [pkg('0', '0'), { func: 'trace', vars: [{ name: 'name', type: 'string', value: '"b"', changed: true }, { name: 'v', type: 'int', value: '1', changed: true }] }] },
          { line: 9, note: '`trace` prints and returns 1.', frames: [pkg('0', '0'), { func: 'trace', vars: [{ name: 'name', type: 'string', value: '"b"' }, { name: 'v', type: 'int', value: '1' }] }], output: out(1) },
          { line: 6, note: '`b` = 1. Now `a` is ready.', frames: [pkg('0', '1', 'b')], output: out(1) },
          { line: 5, note: 'Initializing `a`: `b+1` is 2, call `trace("a", 2)`, which prints.', frames: [pkg('0', '1'), { func: 'trace', vars: [{ name: 'name', type: 'string', value: '"a"', changed: true }, { name: 'v', type: 'int', value: '2', changed: true }] }], output: out(2) },
          { line: 5, note: '`a` = 2. All package-level variables are initialized.', frames: [pkg('2', '1', 'a')], output: out(2) },
          { line: 14, note: 'Then the `init` functions run, in the order they appear. The first sees fully initialized variables.', frames: [pkg('2', '1'), { func: 'init #1', vars: [] }], output: out(3) },
          { line: 18, note: 'The second `init` runs only after the first has returned.', frames: [pkg('2', '1'), { func: 'init #2', vars: [] }], output: out(4) },
          { line: 22, note: 'Package `main` is initialized; the runtime calls `main.main`.', frames: [pkg('2', '1'), { func: 'main', vars: [] }], output: out(5) },
          { line: 23, note: '`defer` registers a call to run when `main` returns. Its arguments are evaluated now.', frames: [pkg('2', '1'), { func: 'main', vars: [], deferred: [DEFER] }], output: out(5) },
          { line: 24, note: 'Normal statement.', frames: [pkg('2', '1'), { func: 'main', vars: [], deferred: [DEFER] }], output: out(6) },
          { line: 25, note: '`main` returns: deferred calls run (last-in, first-out), then the program exits with status 0.', frames: [pkg('2', '1'), { func: 'main', vars: [] }], output: out(7) },
        ],
      },
    },
    caption: `The bottom box stands for package-level storage (not a real stack frame); boxes above it are function calls. Note that \`a\` is declared first but initialized **second**, because it depends on \`b\`. Output matches the real program exactly.`,
  },
  internals: `### Spec guarantees
- **Package order:** a package is initialized after all packages it imports; each package is initialized once. Since Go 1.21 the spec fixes the order fully: of the packages sorted by import path, repeatedly initialize the first one whose imports are all done.
- **Variables:** "each step selecting the variable earliest in declaration order which has no dependencies on uninitialized variables." Dependencies are found **lexically**, including through function bodies: if \`x\`'s initializer calls \`f\` and \`f\` reads \`y\`, then \`x\` depends on \`y\`. A cycle is a compile error: \`initialization cycle for x\`.
- **Multiple files:** build tools are encouraged to present files in lexical file-name order; the \`go\` command does.
- **init functions:** \`func init()\` takes no arguments and returns nothing; any number may appear in any file; they run in source order after all package variables are initialized. They cannot be referenced: calling \`init()\` gives \`undefined: init\`.
- **Single goroutine:** all initialization happens sequentially in one goroutine.
- **Exit:** when \`main.main\` returns, the program exits. It **does not wait** for other goroutines.

### gc implementation detail
The runtime starts first (memory allocator, GC, scheduler), creates the main goroutine, runs package initializers (the compiler generates an init task per package), then calls \`main.main\`. Variables whose initializers are constants are usually laid out directly in the binary's data section, so no code runs for them at all.`,
  deepDive: `### Ways a program ends
- \`main\` returns → deferred calls in \`main\` run, exit status 0.
- \`os.Exit(code)\` → exits **immediately**: deferred calls do **not** run, buffered output you haven't flushed is lost.
- An unrecovered **panic** in any goroutine → deferred calls of that goroutine run, then the program prints the panic and a stack trace and exits with status 2.
- \`log.Fatal\` → prints, then calls \`os.Exit(1)\` (so no defers).

### When to use init
Rarely. Good uses: registering drivers/plugins (\`database/sql\` drivers do this, imported for side effects with \`import _ "pkg"\`), computing lookup tables that can't be written as a literal, validating build-time configuration. Avoid I/O, network calls or reading flags in \`init\` - it runs in tests too, can't return errors, and hides control flow. Prefer explicit setup called from \`main\`.`,
  example: {
    code,
    runnable: true,
    expectedOutput: lines.join('').trimEnd(),
  },
  walkthrough: [
    { lines: [5, 6], text: `Two package-level variables. \`a\` depends on \`b\` (it reads \`b\` in its initializer), so Go initializes \`b\` first even though \`a\` is written first.` },
    { lines: [8, 11], text: `\`trace\` prints when it's called, revealing the initialization order. Package-level initializers may call functions and do real work.` },
    { lines: [13, 19], text: `Two \`init\` functions in one file - allowed. They run in source order, after all package variables are set, and nobody can call them explicitly.` },
    { lines: [21, 22], text: `\`main\` starts only after the whole package (and its imports) is initialized.` },
    { lines: [23, 25], text: `A deferred call runs when \`main\` returns, which is the last output. Had we called \`os.Exit\`, it would never run.` },
  ],
  mistakes: [
    {
      title: 'Assuming package variables initialize top to bottom',
      wrong: `var total = price * qty   // "price is still 0 here", right?
var price = 5
var qty = 2`,
      explanation: `No: \`total\` depends on \`price\` and \`qty\`, so they are initialized first and \`total\` is 10. Order is by **dependency**, falling back to declaration order only among ready variables. Don't write code whose meaning hinges on this - keep initializers simple.`,
    },
    {
      title: 'Expecting main to wait for goroutines',
      wrong: `func main() {
	go fmt.Println("from goroutine")
}   // usually prints nothing`,
      right: `func main() {
	var wg sync.WaitGroup
	wg.Go(func() { fmt.Println("from goroutine") })
	wg.Wait()
}`,
      explanation: `When \`main\` returns the process exits, killing other goroutines mid-flight. Wait for them explicitly (\`sync.WaitGroup\`, channels).`,
    },
    {
      title: 'Using os.Exit and expecting defers to run',
      wrong: `defer file.Close()
if err != nil {
	os.Exit(1)   // file.Close never runs
}`,
      right: `func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}   // run() owns the defers`,
      explanation: `\`os.Exit\` terminates immediately without running deferred calls. Put the real work in \`run() error\` so its defers execute before \`main\` decides the exit code.`,
    },
    {
      title: 'Doing heavy or fallible work in init',
      explanation: `\`init\` can't return an error, so failures become panics or silent defaults; it runs in every test binary that imports the package; and readers can't see it being called. Prefer an explicit \`setup()\`/constructor called from \`main\`.`,
    },
  ],
  bestPractices: [
    `Keep package-level state minimal; pass dependencies explicitly from \`main\`.`,
    `Use \`init\` only for cheap, infallible registration or table setup.`,
    `Structure programs as \`main\` → \`run() error\` → exit code, so defers always run.`,
    `Never rely on subtle initialization order across files - if order matters, make it an explicit call sequence.`,
    `Always make \`main\` wait for goroutines it started.`,
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this program print?',
      code: `package main

import "fmt"

var x = y * 2
var y = 3

func init() {
	fmt.Println("init:", x, y)
	y = 10
}

func main() {
	fmt.Println("main:", x, y)
}
`,
      answer: `init: 6 3
main: 6 10`,
      explanation: `\`y\` (3) is initialized before \`x\` because \`x\` depends on it, so \`x\` = 6. Then \`init\` runs and changes \`y\`; \`x\` is not recomputed - initialization happens once.`,
    },
    {
      kind: 'mcq',
      prompt: 'In what order does Go prepare and run a program?',
      options: [
        'main, then init functions, then package variables',
        'Imported packages, then this package\'s variables, then its init functions, then main',
        'init functions, then package variables, then main',
        'Package variables of all packages at once, then all init functions, then main',
      ],
      answer: 1,
      explanation: `Each package is fully initialized (variables, then init functions) after the packages it imports. The \`main\` package is last, then \`main.main\` runs.`,
    },
    {
      kind: 'mcq',
      prompt: 'Which statement about `init` is true?',
      options: [
        'Each package may have at most one init function',
        'You can call init() to re-run initialization',
        'A file may declare several init functions; they run in order after package variables are initialized',
        'init runs after main returns',
      ],
      answer: 2,
      explanation: `Any number of \`init\` functions are allowed per file and package. They can't be called or referenced (\`undefined: init\`).`,
    },
    {
      kind: 'findbug',
      prompt: 'This program prints "working" but never "cleanup". Which line causes that?',
      code: `package main

import (
	"fmt"
	"os"
)

func main() {
	defer fmt.Println("cleanup")
	fmt.Println("working")
	os.Exit(1)
}
`,
      bugLines: [11],
      explanation: `\`os.Exit\` ends the process immediately; deferred calls are skipped. Return an error from a \`run\` function and call \`os.Exit\` only in \`main\` after everything has been cleaned up.`,
    },
  ],
  exercises: [
    {
      id: 'l1-first-execution-ex1',
      title: 'Prepare state in init',
      kind: 'complete',
      difficulty: 'easy',
      prompt: `Add an \`init\` function that:

1. sets the package-level \`greeting\` to \`"Hello, " + name + "!"\`, and
2. prints \`init: greeting ready\`.

Do not change \`main\`. Notice that \`name\` is already initialized by the time \`init\` runs.`,
      starter: `package main

import "fmt"

var name = defaultName()
var greeting string

func defaultName() string { return "gopher" }

// TODO: add an init function

func main() {
	fmt.Println("main:", greeting)
}
`,
      solution: `package main

import "fmt"

var name = defaultName()
var greeting string

func defaultName() string { return "gopher" }

func init() {
	greeting = "Hello, " + name + "!"
	fmt.Println("init: greeting ready")
}

func main() {
	fmt.Println("main:", greeting)
}
`,
      hints: [
        'The signature is exactly `func init()` - no parameters, no results.',
        'Assign to the package-level variable with `=`, not `:=` (that would declare a new local).',
        'The init output appears before main\'s, because init runs first.',
      ],
      check: { type: 'output', expected: `init: greeting ready
main: Hello, gopher!` },
      expectedOutputDescription: 'The init line, then main\'s greeting.',
    },
  ],
  summary: [
    'Order: imported packages → package-level variables → init functions → main.main.',
    'Package variables initialize in dependency order (earliest ready variable first); cycles are compile errors.',
    'init: no args, no results, many allowed, run in source order, cannot be called.',
    'Initialization happens sequentially in one goroutine.',
    'Returning from main exits the program without waiting for goroutines; os.Exit skips defers.',
  ],
  furtherReading: [
    { title: 'Go spec: Package initialization', url: 'https://go.dev/ref/spec#Package_initialization', kind: 'spec' },
    { title: 'Go spec: Program initialization and execution', url: 'https://go.dev/ref/spec#Program_initialization_and_execution', kind: 'spec' },
    { title: 'Effective Go: The init function', url: 'https://go.dev/doc/effective_go#init', kind: 'official' },
  ],
  thinking: {
    model: 'Before `main` runs, the program builds itself bottom-up like a dependency graph: imported packages first, then each package\'s variables in the order their values become computable, then its `init` functions. `main` is the last thing to start, and when it returns, everything stops.',
    questions: [
      'Which packages does this one import, and what do they initialise?',
      'Which package-level variable depends on which, regardless of source order?',
      'Is anything in `init` slow, fallible or dependent on the environment?',
      'How does this program end: `main` returning, `os.Exit`, or a panic, and what runs on each path?',
    ],
    approach: [
      'Draw the import graph; initialisation follows it from the leaves up.',
      'For package variables, order by dependency: a variable is initialised once everything it reads is ready.',
      'Run each `init` in file and source order.',
      'For shutdown, list which defers run (return and panic) and which do not (`os.Exit`).',
    ],
    rulesOfThumb: [
      'Prefer explicit setup called from `main` over `init`; it can return errors and is easy to test.',
      'Keep `init` for registering things (drivers, flags) that cannot fail.',
      '`os.Exit` skips deferred calls, so flush logs and close files before calling it.',
      'If `main` starts goroutines, it must wait for them (WaitGroup, channel) or their work is lost.',
    ],
    misconceptions: [
      {
        myth: 'Package-level variables initialise top to bottom.',
        reality: 'They initialise in dependency order; source order only breaks ties between variables that are ready.',
      },
    ],
    models: ['run-it-in-your-head', 'one-owner-per-resource'],
  },
}
