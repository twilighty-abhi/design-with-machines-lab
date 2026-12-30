import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const code = `package main

import "fmt"

var total = trace("total", price*qty)

var price = trace("price", 20)

var qty = trace("qty", 3)

func trace(name string, v int) int {
	fmt.Println("var", name, "=", v)
	return v
}

func init() {
	fmt.Println("init #1: total is", total)
}

func init() {
	fmt.Println("init #2")
}

func main() {
	fmt.Println("main")
}`

const pkgVars = (total: string, price: string, qty: string, changed?: 'total' | 'price' | 'qty') => [
  { name: 'total', type: 'int', value: total, changed: changed === 'total' },
  { name: 'price', type: 'int', value: price, changed: changed === 'price' },
  { name: 'qty', type: 'int', value: qty, changed: changed === 'qty' },
]

export const lesson: Lesson = {
  id: 'l2-packages-init',
  moduleId: 'l2-m14-packages',
  title: 'Package initialization and import cycles',
  minutes: 12,
  glossary: ['package-initialization', 'init-function', 'import-path', 'package'],
  objectives: [
    'Predict the order in which package-level variables are initialized (by dependency, not by position)',
    'Describe when init functions run, in which order, and what they are for',
    'Explain the order in which imported packages are initialized relative to main',
    'Explain why Go forbids import cycles and how to break one',
  ],
  skills: ['fundamentals'],
  intro: md(
    "Before `main` runs, Go **initializes** every package in the program: it gives package-level variables their values and runs each package's `init` functions. A package is initialized only after every package it imports has been, so by the time your code touches `http.DefaultClient` or a `regexp.MustCompile` result, it is ready.",
    "Inside a package, variables are initialized in **dependency order**, not top-to-bottom: `var total = price * qty` can come first in the file and still see the right `price`. This is why Go can afford to forbid **import cycles**: the package graph is a DAG, so there is always a well-defined order in which to initialize (and compile) packages.",
  ),
  analogy: md(
    "Think of opening a restaurant. Suppliers (imported packages) must be set up before the kitchen (your package) opens, and within the kitchen you can't plate a dish (`total`) until its ingredients (`price`, `qty`) are prepped, whatever order the recipe card lists them in. `init` functions are the last-minute checklist the manager runs before unlocking the door (`main`). And two suppliers who each refuse to deliver until the other has delivered (an import cycle) means nobody ever opens, so Go refuses that arrangement up front.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Initialization order inside package main',
        code,
        steps: [
          {
            line: 5,
            note: 'Before any user code runs, package-level variables are zero. `total` is declared first, but it depends on `price` and `qty`, which are not initialized yet, so it must wait.',
            frames: [{ func: 'package main (init)', vars: pkgVars('0', '0', '0') }],
          },
          {
            line: 7,
            note: 'The earliest variable that is **ready** (no uninitialized dependencies) is `price`. Its initializer calls `trace`.',
            frames: [{ func: 'package main (init)', vars: pkgVars('0', '20', '0', 'price') }],
            output: 'var price = 20\n',
          },
          {
            line: 9,
            note: '`total` still waits on `qty`, so `qty` is next.',
            frames: [{ func: 'package main (init)', vars: pkgVars('0', '20', '3', 'qty') }],
            output: 'var price = 20\nvar qty = 3\n',
          },
          {
            line: 5,
            note: 'Now `total` is ready: `price*qty` = 60.',
            frames: [{ func: 'package main (init)', vars: pkgVars('60', '20', '3', 'total') }],
            output: 'var price = 20\nvar qty = 3\nvar total = 60\n',
          },
          {
            line: 17,
            note: 'All variables are set, so the `init` functions run, in the order they appear in the source. They can rely on every package-level variable.',
            frames: [
              { func: 'package main (init)', vars: pkgVars('60', '20', '3') },
              { func: 'main.init.0', vars: [] },
            ],
            output: 'var price = 20\nvar qty = 3\nvar total = 60\ninit #1: total is 60\n',
          },
          {
            line: 21,
            note: 'A package may have any number of `init` functions, even in one file.',
            frames: [
              { func: 'package main (init)', vars: pkgVars('60', '20', '3') },
              { func: 'main.init.1', vars: [] },
            ],
            output: 'var price = 20\nvar qty = 3\nvar total = 60\ninit #1: total is 60\ninit #2\n',
          },
          {
            line: 25,
            note: 'Only after every package (here: `fmt` and everything it imports, then `main`) is initialized does `main.main` run.',
            frames: [
              { func: 'package main (init)', vars: pkgVars('60', '20', '3') },
              { func: 'main', vars: [] },
            ],
            output: 'var price = 20\nvar qty = 3\nvar total = 60\ninit #1: total is 60\ninit #2\nmain\n',
          },
        ],
      },
    },
    caption: md(
      "Variables are initialized by repeatedly picking the **earliest-declared variable that is ready**, then `init` functions run in source order, then `main`. The frame labels `main.init.0` and `main.init.1` are the names the gc compiler gives the two `init` functions; the \"package main (init)\" frame is a model of package-level storage, not a real call frame.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- Package-level variables are initialized stepwise: at each step, the **earliest variable in declaration order** that has no dependencies on uninitialized variables is initialized. Dependencies are found by analysing references, including through functions the initializer calls.\n- A dependency loop among initializers is a compile error (`initialization cycle`).\n- After its variables, a package runs its `init()` functions in the order they are presented to the compiler. `init` takes no arguments and returns nothing; there may be several per package and even per file; it cannot be referred to or called from code.\n- Packages are initialized one at a time, each only after all packages it imports. Since Go 1.21 the spec pins the order: take all packages **sorted by import path**, and repeatedly initialize the first one whose imports are all initialized. A package imported by many others is initialized only once.\n- All initialization happens in a single goroutine; `main.main` starts after it completes.\n- A package may not import itself, directly or indirectly: import cycles are illegal.",
    "### go command / gc implementation detail",
    "The go command passes a package's files to the compiler sorted by **file name**, so `init` functions in `a.go` run before those in `b.go`. Relying on that across files is fragile; keep order-dependent setup in one place. Package-level variables with constant-like initializers (literals, composite literals of constants) are often laid out statically in the binary's data section and cost nothing at startup; function calls run at startup.",
    "### Why no import cycles?",
    "An acyclic package graph gives Go fast, parallel, cacheable builds: each package is compiled once after its dependencies, using only their export data. It also makes initialization order well-defined, and forces you to keep dependencies pointing in one direction, which keeps large codebases understandable.",
  ),
  deepDive: md(
    "### What an import cycle looks like (static: needs several packages)",
    fence(`example.com/app/a  imports  example.com/app/b
example.com/app/b  imports  example.com/app/a`, 'text'),
    fence(`package example.com/app
	imports example.com/app/a from main.go
	imports example.com/app/b from a.go
	imports example.com/app/a from b.go: import cycle not allowed`, 'text'),
    "Ways to break it:",
    "1. **Move the shared piece down** into a third package both can import (e.g. types both need go into `app/model`).\n2. **Invert the dependency with an interface**: `b` declares a small interface describing what it needs; `a` satisfies it implicitly and passes itself in. `b` no longer imports `a`.\n3. **Merge** the two packages if they really are one concept.",
    "### Good and bad uses of init",
    "Good: registering a driver or codec, computing a lookup table, verifying invariants that indicate a programming error. Bad: reading config files, connecting to a database, parsing flags, or anything that can fail at run time. Those make importing the package slow and side-effectful, and can't return errors; do them explicitly from `main` or a constructor instead.",
  ),
  example: {
    runnable: true,
    code,
    expectedOutput: `var price = 20
var qty = 3
var total = 60
init #1: total is 60
init #2
main`,
  },
  walkthrough: [
    { lines: [5, 9], text: "Three package-level variables, declared in the order total, price, qty. `total`'s initializer refers to the other two." },
    { lines: [11, 14], text: "`trace` prints each initialization so we can watch the order." },
    { lines: [5, 9], text: "The order is price, qty, total: dependencies first, otherwise declaration order. Swapping the declarations of `price` and `qty` would swap their lines; moving `total` changes nothing." },
    { lines: [16, 22], text: "Two `init` functions in one file: both run, in source order, after every variable is ready." },
    { lines: [24, 26], text: "`main` runs last." },
  ],
  mistakes: [
    {
      title: 'A variable initializer that depends on data filled in by init()',
      wrong: `var registry = map[string]Formatter{}

func init() {
	registry["upper"] = strings.ToUpper
}

var Default = registry["upper"] // nil!`,
      right: `var registry = map[string]Formatter{
	"upper": strings.ToUpper,
}

var Default = registry["upper"]`,
      explanation: "**All** package-level variables are initialized before **any** `init` runs, so `Default` reads the map while it's still empty and gets nil, and a later call to `Default(s)` panics. Put the data in the variable's initializer (the compiler then orders `Default` after `registry`), or set `Default` inside `init`.",
    },
    {
      title: 'Calling init explicitly',
      wrong: `func init() { setup() }

func reset() {
	init()
}`,
      right: `func init() { setup() }

func reset() {
	setup()
}`,
      explanation: md(
        "`init` is special: it can't be referenced from code.",
        fence(`./main.go:6:2: undefined: init`, 'text'),
        "Put the logic in a normal function and call that from both places.",
      ),
    },
    {
      title: 'Circular variable initialization',
      wrong: `var x = f()

func f() int { return x + 1 }`,
      right: `var x = 1

func f() int { return x + 1 }`,
      explanation: md(
        "Dependencies are traced through function bodies, so the compiler sees that `x` needs itself:",
        fence(`./main.go:3:5: initialization cycle for x
	./main.go:3:5: x refers to f
	./main.go:5:6: f refers to x`, 'text'),
      ),
    },
  ],
  bestPractices: [
    "Prefer initializing package-level variables with expressions over filling them in `init`; the compiler then orders them for you.",
    "Keep `init` small, fast and infallible: registration and table building, not I/O or network calls.",
    "Don't rely on `init` order across files of a package.",
    "Minimize package-level mutable state; pass dependencies explicitly from `main`.",
    "Break import cycles by moving shared types to a lower package or by having the lower package define the interface it needs.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: '`a` is declared before `b` but depends on it. What is printed?',
      code: `package main

import "fmt"

var a = b + 1

var b = f()

func f() int {
	fmt.Println("f")
	return 1
}

func init() {
	fmt.Println("init", a, b)
}

func main() {
	fmt.Println("main")
}`,
      answer: `f
init 2 1
main`,
      explanation: "`a` isn't ready (it needs `b`), so `b = f()` runs first and prints `f`. Then `a = 2`. All variables are set before `init`, which prints `init 2 1`, and `main` runs last.",
    },
    {
      kind: 'mcq',
      prompt: 'Package `main` imports `a` and `b`; `a` also imports `b`. In which order are the packages initialized?',
      options: ['main, a, b', 'b, a, main', 'a, b, main, with b initialized twice', 'The order is unspecified'],
      answer: 1,
      explanation: "A package is initialized only after everything it imports, and only once. `b` has no imports here, then `a` (needs `b`), then `main`.",
    },
    {
      kind: 'findbug',
      prompt: 'Calling `Format("x", "go")` panics with a nil function call. Click the line that causes it.',
      code: `type Formatter func(string) string

var registry = map[string]Formatter{}

func init() {
	registry["upper"] = strings.ToUpper
}

var Default = registry["upper"]

func Format(name, s string) string {
	f, ok := registry[name]
	if !ok {
		f = Default
	}
	return f(s)
}`,
      bugLines: [9],
      explanation: "`Default` is a package-level variable, so it's initialized before `init` fills the map, and it captures nil. Initialize the map with a composite literal, or assign `Default` inside `init`.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does Go reject import cycles?',
      options: [
        'Only to make the linker simpler',
        'Because an acyclic package graph gives a well-defined initialization order and lets each package be compiled once after its dependencies',
        'Cycles are allowed if both packages are in the same module',
        'Because packages cannot export functions',
      ],
      answer: 1,
      explanation: "The package graph must be a DAG: builds stay fast and cacheable, initialization order is well-defined, and dependencies flow in one direction.",
    },
  ],
  exercises: [
    {
      id: 'l2-packages-init-ex1',
      title: 'Fix the formatter registry',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Format(name, s)` looks up a formatter by name and falls back to `Default` (upper-casing) for unknown names. Unknown names currently crash the program.",
        "Fix the initialization so `Default` is the upper-case formatter. Keep `Default` as a package-level variable.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
)

type Formatter func(string) string

var registry = map[string]Formatter{}

func init() {
	registry["upper"] = strings.ToUpper
	registry["lower"] = strings.ToLower
}

// Default is used when Format is given an unknown name.
var Default = registry["upper"]

// Format applies the named formatter, or Default if the name is unknown.
func Format(name, s string) string {
	f, ok := registry[name]
	if !ok {
		f = Default
	}
	return f(s)
}

func main() {
	fmt.Println(Format("lower", "Go"), Format("title", "Go"))
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

type Formatter func(string) string

var registry = map[string]Formatter{
	"upper": strings.ToUpper,
	"lower": strings.ToLower,
}

// Default is used when Format is given an unknown name.
var Default = registry["upper"]

// Format applies the named formatter, or Default if the name is unknown.
func Format(name, s string) string {
	f, ok := registry[name]
	if !ok {
		f = Default
	}
	return f(s)
}

func main() {
	fmt.Println(Format("lower", "Go"), Format("title", "Go"))
}`,
      hints: [
        "When does `var Default = registry[\"upper\"]` run relative to `init`?",
        "All package-level variables are initialized before any `init` function. At that moment the map is still empty.",
        "Fill the map in its own initializer with a composite literal and delete `init`. The compiler then initializes `registry` before `Default`, because `Default` depends on it.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestFormat(t *testing.T) {
	if Default == nil {
		t.Fatal("Default is nil: it was initialized before the registry was filled")
	}
	cases := []struct{ name, in, want string }{
		{"upper", "go", "GO"},
		{"lower", "Go", "go"},
		{"unknown", "go", "GO"},
	}
	for _, c := range cases {
		if got := Format(c.name, c.in); got != c.want {
			t.Errorf("Format(%q, %q) = %q, want %q", c.name, c.in, got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestFormat` passes; the program prints `go GO`.',
    },
  ],
  summary: [
    'Every package is initialized once, after all the packages it imports; main.main runs last.',
    'Package-level variables are initialized in dependency order, falling back to declaration order.',
    'All variables of a package are initialized before any of its init functions run.',
    'init functions run in source order, can be repeated, and can\'t be called from code.',
    'Import cycles are compile errors; break them by moving shared code down or inverting the dependency with an interface.',
  ],
  furtherReading: [
    { title: 'Language spec: Package initialization', url: 'https://go.dev/ref/spec#Package_initialization', kind: 'spec' },
    { title: 'Language spec: Program initialization and execution', url: 'https://go.dev/ref/spec#Program_initialization_and_execution', kind: 'spec' },
    { title: 'Effective Go: The init function', url: 'https://go.dev/doc/effective_go#init', kind: 'official' },
  ],
  thinking: {
    model:
      'Program start-up is a topological sort: packages initialize leaves-first along the import graph, and inside a package each variable waits for the variables it reads. Order in the file is only a tie-breaker, which is exactly why the graph must have no cycles.',
    questions: [
      'What does this package-level variable read, and is that ready before it?',
      'Does any variable initializer depend on state that an `init` function sets? (It runs too early.)',
      'Does this `init` do anything that can fail, block or touch the network?',
      'Which packages import which, and is there a cycle?',
      'Could this setup be an explicit function called from `main` instead?',
    ],
    approach: [
      'Draw the dependencies among package-level variables and initialize them in that order, using source order only for ties.',
      'Remember all variables of a package are set before any of its `init` functions run.',
      'Order packages by the import graph: every import finishes initializing before the importer starts.',
      'For an import cycle, find the shared piece and move it into a lower package, or have one side depend on an interface.',
    ],
    rulesOfThumb: [
      'Keep `init` for cheap, infallible registration (codecs, drivers); put anything that can fail in an explicit setup function that returns an error.',
      'Never rely on initialization order across sibling packages that do not import each other.',
      'Package-level variables computed from flags or environment at init time are hard to test; read config in `main`.',
      'An import cycle is a design signal: two packages that need each other are usually one package or are missing a third.',
    ],
    misconceptions: [
      {
        myth: 'Package-level variables are initialized top to bottom in the file.',
        reality: 'They are initialized in dependency order; declaration order is only used between variables that do not depend on each other.',
      },
      {
        myth: '`init` can be called like a normal function to reset state.',
        reality: 'It cannot be referenced from code at all, and a package may declare several of them.',
      },
    ],
    models: ['run-it-in-your-head', 'boundaries-and-contracts'],
  },
}
