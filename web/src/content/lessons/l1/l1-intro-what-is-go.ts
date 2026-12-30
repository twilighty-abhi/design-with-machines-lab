import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
  id: 'l1-intro-what-is-go',
  moduleId: 'l1-m1-intro',
  title: 'What Go is and why it exists',
  minutes: 12,
  glossary: ['goroutine', 'concurrency', 'garbage-collector', 'gofmt', 'multiple-return-values'],
  objectives: [
    'State where Go came from and the problems it was designed to solve',
    'Describe the core design principles: simplicity, fast builds, built-in concurrency, explicit errors',
    'Explain what the Go 1 compatibility promise guarantees',
    'Recognize where Go is a strong choice and where it is not',
  ],
  skills: ['fundamentals'],
  intro: `Go is a statically typed, compiled, garbage-collected language with built-in concurrency. Robert Griesemer, Rob Pike and Ken Thompson started sketching it at Google on **September 21, 2007**; it became a public open-source project on **November 10, 2009**, and **Go 1.0** shipped on **March 28, 2012**.

It was born out of frustration. In the Go FAQ's words, one had to choose "either efficient compilation, efficient execution, or ease of programming; all three were not available in the same mainstream language." Google's C++ builds took tens of minutes, dependencies were hard to control, and multicore, networked servers were being worked around rather than addressed.

Go's answer is deliberately small: few keywords, one formatting style (\`gofmt\`), no type hierarchy, errors as ordinary return values, and goroutines plus channels for concurrency. The design goal is **software engineering at scale** - code that many people can read, build fast, and change safely - rather than language research.

This course targets **Go 1.27** (current: go1.27.5).`,
  analogy: `Think of Go as a well-run professional kitchen rather than a gourmet experimental one. The menu is short, every cook uses the same knives and the same station layout (\`gofmt\`, one build tool), and orders flow through a clear ticket system (goroutines and channels). You give up some exotic techniques, but a new cook can be productive on day one and the kitchen still works when it has 500 cooks.`,
  visual: {
    spec: { kind: 'concurrency', props: { scenario: 'goroutines', workers: 4 } },
    caption: `**Preview (conceptual simulation):** concurrency is part of the language, not a library bolted on. \`main\` starts several goroutines; if it exits without waiting, they are killed - a \`sync.WaitGroup\` fixes that. The example below uses exactly this pattern. You will study goroutines properly in the concurrency level; for now, notice how little ceremony it takes.`,
  },
  internals: `### Spec vs implementation
Go is defined by a short **language specification** (go.dev/ref/spec). The main implementation, usually called **gc**, ships with the \`go\` command; **gccgo** is an independent GCC-based front end. When this course says "Go does X", it means the spec unless it says *gc implementation detail*.

### What a Go program is made of (gc)
- Source is compiled **ahead of time** to native machine code - there is no virtual machine or bytecode interpreter.
- Every binary links in the Go **runtime**: the garbage collector, the goroutine scheduler, growable goroutine stacks, maps, and panic tracebacks. The FAQ compares it to libc, not to the JVM.
- The linker produces a **statically linked** binary by default, so deployment is usually "copy one file". (Using cgo can introduce dynamic linking to the C library.)
- Since Go 1.5 the compiler and runtime are written in Go itself (plus some assembly).

### The compatibility promise
Go 1 promised that programs written to the Go 1 spec keep compiling and running correctly for every Go 1.x release. That is why code from 2012 still builds with Go 1.27, and why there is no "Go 2" breaking release.`,
  deepDive: `Rob Pike's 2012 talk *Go at Google: Language Design in the Service of Software Engineering* lists the pain points Go targeted: slow builds, uncontrolled dependencies, each programmer using a different subset of the language, poor program understanding, duplication of effort, cost of updates, version skew, difficulty of writing automatic tools, and cross-language builds.

Several Go features map directly to these: unused imports are a **compile error** (keeps dependency graphs honest and builds fast); imports are explicit and cycles are forbidden; \`gofmt\` ends style debates and makes automated rewriting tools (\`go fix\`) safe; the grammar is simple enough to parse without a symbol table, which made tools like \`gopls\` and \`go vet\` easier to build.

Features were added slowly and deliberately: generics arrived in Go 1.18 (2022), range-over-func iterators in Go 1.23, and generic methods in Go 1.27.`,
  example: {
    code: `package main

import (
	"errors"
	"fmt"
	"sync"
)

// square returns n*n, or an error for negative input.
func square(n int) (int, error) {
	if n < 0 {
		return 0, errors.New("negative input")
	}
	return n * n, nil
}

func main() {
	inputs := []int{2, 3, -1, 4}
	results := make([]string, len(inputs))

	var wg sync.WaitGroup
	for i, n := range inputs {
		wg.Go(func() {
			sq, err := square(n)
			if err != nil {
				results[i] = fmt.Sprintf("%d: error: %v", n, err)
				return
			}
			results[i] = fmt.Sprintf("%d: %d", n, sq)
		})
	}
	wg.Wait()

	for _, r := range results {
		fmt.Println(r)
	}
}
`,
    runnable: true,
    expectedOutput: `2: 4
3: 9
-1: error: negative input
4: 16`,
  },
  walkthrough: [
    { lines: [1, 7], text: `Every file starts with its **package**; \`main\` means "this builds an executable". Imports are explicit, and an unused import would be a compile error.` },
    { lines: [9, 15], text: `\`square\` returns **two values**: a result and an \`error\`. Go has no exceptions for ordinary failures - the caller gets the error as a value and must decide what to do. \`nil\` means "no error".` },
    { lines: [17, 19], text: `\`:=\` declares and infers types: \`inputs\` is a \`[]int\`, \`results\` a \`[]string\` with one slot per input.` },
    { lines: [21, 31], text: `\`wg.Go\` (added in Go 1.25) starts each call in its own **goroutine** - a lightweight thread managed by the Go runtime. Each goroutine writes only its own slot \`results[i]\`, so there is no data race. Since Go 1.22 each loop iteration has fresh \`i\` and \`n\` variables, so the closures capture the right values.` },
    { lines: [32, 32], text: `\`wg.Wait()\` blocks until every goroutine is done. Without it, \`main\` could return first and the program would exit.` },
    { lines: [34, 36], text: `Results are printed in input order, because we stored them by index - so the output is deterministic even though the goroutines ran in an unpredictable order.` },
  ],
  mistakes: [
    {
      title: 'Treating Go like a "better Java" and building class hierarchies',
      explanation: `Go has no classes and no inheritance. Types have methods, and **interfaces are satisfied implicitly** - any type with the right methods fits. Engineers who try to recreate deep hierarchies with embedding end up fighting the language. Prefer small concrete types and small interfaces; composition over inheritance.`,
    },
    {
      title: 'Expecting exceptions for ordinary errors',
      wrong: `result := square(-1) // ignore the possibility of failure`,
      right: `result, err := square(-1)
if err != nil {
	return fmt.Errorf("square: %w", err)
}`,
      explanation: `A function that returns \`(int, error)\` cannot be used as if it returned one value: the compiler rejects it with \`assignment mismatch: 1 variable but square returns 2 values\`. \`panic\` exists, but it is for truly unrecoverable situations (programmer bugs), not for "file not found".`,
    },
    {
      title: 'Assuming "simple" means "limited"',
      explanation: `Go's small feature set is a deliberate trade: less to learn and less to argue about in review, at the cost of some expressiveness (e.g. no sum types, more explicit error checks). Large systems such as Docker, Kubernetes and Prometheus are written in Go. Judge it on readability and maintainability at scale, not on feature checklists.`,
    },
  ],
  bestPractices: [
    `Embrace the defaults: \`gofmt\` formatting, the standard library, and the \`go\` command cover most needs before you reach for third-party tools.`,
    `Write code for the reader. Clear is better than clever; Go code is read far more often than written.`,
    `Return errors as values and handle them where you have context; reserve \`panic\` for bugs.`,
    `Use concurrency where it models the problem (I/O, independent work), not by default - and always know how each goroutine ends.`,
    `Read the official docs first: the spec, Effective Go and the FAQ are short and authoritative.`,
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'When did Go become a public open-source project?',
      options: ['September 2007', 'November 2009', 'March 2012', 'August 2015'],
      answer: 1,
      explanation: `Design started on **September 21, 2007**; Go was open-sourced on **November 10, 2009**; Go 1.0 (the first stable release with the compatibility promise) followed on **March 28, 2012**.`,
    },
    {
      kind: 'mcq',
      prompt: 'What does the Go 1 compatibility promise guarantee?',
      options: [
        'Binaries built with Go 1.0 run on any OS',
        'Programs written to the Go 1 spec continue to compile and run correctly with later Go 1.x releases',
        'The standard library will never gain new packages',
        'Performance will never regress between releases',
      ],
      answer: 1,
      explanation: `It is a **source** compatibility promise for the language and standard library across Go 1.x. New features and packages are added; existing correct programs keep working. (There are documented exceptions, such as fixing security bugs or spec inconsistencies.)`,
    },
    {
      kind: 'mcq',
      prompt: 'Which of these is **not** part of Go\'s design?',
      options: ['Garbage collection', 'Goroutines and channels', 'Class inheritance', 'Multiple return values'],
      answer: 2,
      explanation: `Go has no classes or type hierarchy. Reuse comes from composition (embedding) and implicitly satisfied interfaces.`,
    },
    {
      kind: 'predict',
      prompt: 'What does this program print?',
      code: `package main

import (
	"errors"
	"fmt"
)

func half(n int) (int, error) {
	if n%2 != 0 {
		return 0, errors.New("odd number")
	}
	return n / 2, nil
}

func main() {
	for _, n := range []int{8, 5} {
		h, err := half(n)
		fmt.Println(h, err)
	}
}
`,
      answer: `4 <nil>
0 odd number`,
      explanation: `For 8 the function returns \`4, nil\`; \`fmt.Println\` prints a nil error as \`<nil>\`. For 5 it returns the zero value \`0\` plus an error, printed via its message.`,
    },
    {
      kind: 'findbug',
      prompt: 'This program does not compile. Click the offending line.',
      code: `package main

import (
	"fmt"
	"os"
)

func main() {
	fmt.Println("hello")
}
`,
      bugLines: [5],
      explanation: `\`"os" imported and not used\` is a **compile error** in Go, not a warning. Keeping imports exact keeps dependency graphs small and builds fast - one of Go's original design goals.`,
    },
  ],
  exercises: [
    {
      id: 'l1-intro-what-is-go-ex1',
      title: 'Go release years (with errors as values)',
      kind: 'complete',
      difficulty: 'easy',
      prompt: `Implement \`releaseYear(version string) (int, error)\`:

- \`"go1.0"\` → \`2012\` (the first stable release)
- \`"go1.18"\` → \`2022\` (generics)
- anything else → \`0\` and an error whose message is \`unknown version "<version>"\` (use \`fmt.Errorf\` with \`%q\`).

\`main\` is already written; make its output match exactly.`,
      starter: `package main

import "fmt"

func releaseYear(version string) (int, error) {
	// TODO: return the year for "go1.0" and "go1.18",
	// otherwise 0 and an error.
	return 0, nil
}

func main() {
	for _, v := range []string{"go1.0", "go1.18", "go2"} {
		year, err := releaseYear(v)
		if err != nil {
			fmt.Printf("%s: error: %v\\n", v, err)
			continue
		}
		fmt.Printf("%s: %d\\n", v, year)
	}
}
`,
      solution: `package main

import "fmt"

func releaseYear(version string) (int, error) {
	switch version {
	case "go1.0":
		return 2012, nil
	case "go1.18":
		return 2022, nil
	}
	return 0, fmt.Errorf("unknown version %q", version)
}

func main() {
	for _, v := range []string{"go1.0", "go1.18", "go2"} {
		year, err := releaseYear(v)
		if err != nil {
			fmt.Printf("%s: error: %v\\n", v, err)
			continue
		}
		fmt.Printf("%s: %d\\n", v, year)
	}
}
`,
      hints: [
        'A `switch version { case "go1.0": ... }` keeps the lookup readable.',
        'Successful cases return the year and `nil` as the error.',
        'For the fallback: `return 0, fmt.Errorf("unknown version %q", version)` - `%q` adds the quotes.',
      ],
      check: { type: 'output', expected: `go1.0: 2012
go1.18: 2022
go2: error: unknown version "go2"` },
      expectedOutputDescription: 'Three lines: two years, then an error line for `go2`.',
    },
  ],
  summary: [
    'Go was designed at Google from 2007 by Griesemer, Pike and Thompson; open-sourced Nov 10, 2009; Go 1.0 on March 28, 2012.',
    'Its goal is productive software engineering at scale: fast builds, readable code, controlled dependencies, easy concurrency.',
    'Go compiles ahead of time to native code; every binary includes a runtime (GC, scheduler) but no VM.',
    'Errors are values, interfaces are implicit, there is no inheritance, and gofmt defines the one style.',
    'The Go 1 compatibility promise means code keeps compiling across 1.x releases.',
  ],
  furtherReading: [
    { title: 'Go FAQ: history and design', url: 'https://go.dev/doc/faq', kind: 'official', note: 'Origins, design decisions, and why features were left out.' },
    { title: 'Go at Google: Language Design in the Service of Software Engineering', url: 'https://go.dev/talks/2012/splash.article', kind: 'official', note: 'Rob Pike on the problems Go was built to solve.' },
    { title: 'Go version 1 is released', url: 'https://go.dev/blog/go1', kind: 'blog' },
    { title: 'Go 1 and the Future of Go Programs', url: 'https://go.dev/doc/go1compat', kind: 'official', note: 'The compatibility promise, including its exceptions.' },
    { title: 'Why Go: case studies and use cases', url: 'https://go.dev/solutions/', kind: 'official' },
  ],
  thinking: {
    model: 'Go is a language designed backwards from the pain of large teams: slow builds, tangled dependencies and code nobody else can read. When a Go rule feels strict or a feature seems missing, ask which of those pains it prevents, and the rule usually makes sense.',
    questions: [
      'Which team-scale problem does this feature or omission address?',
      'Is my expectation coming from another language (classes, exceptions, a VM)?',
      'Would ten engineers I have never met read this code the same way?',
      'Is this workload network services, tools or infrastructure, where Go is strong, or something else?',
    ],
    approach: [
      'Write down what you expected Go to do and which language taught you that expectation.',
      'Look up the Go FAQ or the spec entry for the feature instead of guessing the reason.',
      'Name the trade Go made: what it gave up and what it bought (build speed, readability, one style).',
      'Decide whether that trade fits your project, and say so in one sentence.',
    ],
    rulesOfThumb: [
      'If you are fighting the language to build a class hierarchy, step back and use small interfaces and composition.',
      'Boring, explicit Go is good Go; clever Go is a code review comment waiting to happen.',
      'The Go 1 promise covers the language and standard library, not third-party modules or behaviour the spec leaves unspecified.',
      'Go is a weak fit when you need a GC-free hard real-time loop or a heavy numeric ecosystem; it is a strong fit for servers and CLIs.',
    ],
    misconceptions: [
      {
        myth: 'Go is simple because its designers did not know about advanced features.',
        reality: 'The omissions were deliberate trade-offs made by experienced language designers to keep large codebases readable and builds fast.',
      },
      {
        myth: 'Go runs on a virtual machine like Java.',
        reality: 'Go compiles ahead of time to native code; the runtime (GC, scheduler) is a library linked into the binary, not a VM.',
      },
    ],
    models: ['name-the-tradeoff', 'explain-it-simply'],
  },
}
