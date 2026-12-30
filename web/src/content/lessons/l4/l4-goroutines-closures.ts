import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l4a.ts'

const traceCode = `package main

import "fmt"

func main() {
	var funcs []func()
	for i := range 3 {
		funcs = append(funcs, func() { fmt.Print(i, " ") })
	}
	for _, f := range funcs {
		f()
	}
	fmt.Println()
}`

export const lesson: Lesson = {
  id: 'l4-goroutines-closures',
  moduleId: 'l4-m03-goroutines',
  title: 'Goroutines and closures',
  minutes: 12,
  objectives: [
    'Explain that a closure captures variables, not values, and what that means for goroutines',
    'Explain per-iteration loop variables (Go 1.22+) and the go.mod version that turns them on',
    'Recognize the pre-1.22 loop-variable bug in older code and know when `i := i` is still needed',
    'Choose between capturing a variable and passing it as an argument',
  ],
  skills: ['concurrency', 'fundamentals'],
  intro: md(
    "Most goroutines are started with a function literal: `go func() { ... }()` or `wg.Go(func() { ... })`. A function literal is a **closure**: it can use variables from the surrounding function, and it uses those *variables themselves*, not a snapshot of their values.",
    "With goroutines that matters twice over. The closure runs later, so it sees whatever the variable holds *when it reads it*; and it may run at the same time as the code that started it, so if either side writes the variable, both are touching shared memory.",
    "For years the classic bug was loop variables: every goroutine started in a `for` loop shared one `i`. **Since Go 1.22** each iteration of a `for` loop declares a new variable, so `go func() { use(i) }()` inside a loop does what it looks like. This lesson covers both the rule and the remaining traps.",
  ),
  analogy: md(
    "Capturing a variable is like giving someone a key to a locker, not a photo of its contents. They see whatever is in the locker when they open it, and anyone else with a key can change it in between. Passing an argument is handing them a photo: fixed at the moment you took it. Since Go 1.22, each loop iteration gets its own locker.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Each iteration has its own i (Go 1.22+)',
        code: traceCode,
        steps: [
          {
            line: 6,
            note: '`funcs` starts as a nil slice.',
            frames: [{ func: 'main', vars: [{ name: 'funcs', type: '[]func()', value: '[]', changed: true }] }],
          },
          {
            line: 7,
            note: 'Iteration 0 declares a **new** variable `i` = 0. Because a closure will capture it and outlive the iteration, it is drawn on the heap (conceptual model; see Internals).',
            frames: [{ func: 'main', vars: [{ name: 'funcs', type: '[]func()', value: '[]' }, { name: 'i', type: 'int', value: '0', pointsTo: 'i0', changed: true }] }],
            heap: [{ id: 'i0', label: 'i (iteration 0)', fields: [{ name: 'value', type: 'int', value: '0', changed: true }] }],
          },
          {
            line: 8,
            note: 'The closure appended to `funcs` refers to *this iteration\'s* `i`.',
            frames: [{ func: 'main', vars: [{ name: 'funcs', type: '[]func()', value: '[closure#1]', changed: true }] }],
            heap: [
              { id: 'i0', label: 'i (iteration 0)', fields: [{ name: 'value', type: 'int', value: '0' }] },
              { id: 'c1', label: 'closure#1 env', fields: [{ name: 'i', type: '*int', value: '→ i (iteration 0)', pointsTo: 'i0', changed: true }] },
            ],
          },
          {
            line: 7,
            note: 'Iteration 1 declares another fresh `i`, initialized to 1. The first `i` is untouched.',
            frames: [{ func: 'main', vars: [{ name: 'funcs', type: '[]func()', value: '[closure#1]' }, { name: 'i', type: 'int', value: '1', pointsTo: 'i1', changed: true }] }],
            heap: [
              { id: 'i0', label: 'i (iteration 0)', fields: [{ name: 'value', type: 'int', value: '0' }] },
              { id: 'c1', label: 'closure#1 env', fields: [{ name: 'i', type: '*int', value: '→ i (iteration 0)', pointsTo: 'i0' }] },
              { id: 'i1', label: 'i (iteration 1)', fields: [{ name: 'value', type: 'int', value: '1', changed: true }] },
            ],
          },
          {
            line: 8,
            note: 'closure#2 captures iteration 1\'s `i`.',
            frames: [{ func: 'main', vars: [{ name: 'funcs', type: '[]func()', value: '[closure#1 closure#2]', changed: true }] }],
            heap: [
              { id: 'i0', label: 'i (iteration 0)', fields: [{ name: 'value', type: 'int', value: '0' }] },
              { id: 'c1', label: 'closure#1 env', fields: [{ name: 'i', type: '*int', value: '→ i (iteration 0)', pointsTo: 'i0' }] },
              { id: 'i1', label: 'i (iteration 1)', fields: [{ name: 'value', type: 'int', value: '1' }] },
              { id: 'c2', label: 'closure#2 env', fields: [{ name: 'i', type: '*int', value: '→ i (iteration 1)', pointsTo: 'i1', changed: true }] },
            ],
          },
          {
            line: 8,
            note: 'Iteration 2 repeats the pattern: a third `i` (= 2) and closure#3 pointing at it. The loop ends.',
            frames: [{ func: 'main', vars: [{ name: 'funcs', type: '[]func()', value: '[closure#1 closure#2 closure#3]', changed: true }] }],
            heap: [
              { id: 'i0', label: 'i (iteration 0)', fields: [{ name: 'value', type: 'int', value: '0' }] },
              { id: 'c1', label: 'closure#1 env', fields: [{ name: 'i', type: '*int', value: '→ i (iteration 0)', pointsTo: 'i0' }] },
              { id: 'i1', label: 'i (iteration 1)', fields: [{ name: 'value', type: 'int', value: '1' }] },
              { id: 'c2', label: 'closure#2 env', fields: [{ name: 'i', type: '*int', value: '→ i (iteration 1)', pointsTo: 'i1' }] },
              { id: 'i2', label: 'i (iteration 2)', fields: [{ name: 'value', type: 'int', value: '2', changed: true }] },
              { id: 'c3', label: 'closure#3 env', fields: [{ name: 'i', type: '*int', value: '→ i (iteration 2)', pointsTo: 'i2', changed: true }] },
            ],
          },
          {
            line: 11,
            note: 'Calling each closure reads the `i` it captured: 0, then 1, then 2. Before Go 1.22 all three closures pointed at **one** shared `i` that ended at 3, and this printed `3 3 3`.',
            frames: [
              { func: 'main', vars: [{ name: 'funcs', type: '[]func()', value: '[closure#1 closure#2 closure#3]' }] },
              { func: 'closure#3', vars: [{ name: 'i', type: 'int (captured)', value: '2', pointsTo: 'i2' }] },
            ],
            heap: [
              { id: 'i0', label: 'i (iteration 0)', fields: [{ name: 'value', type: 'int', value: '0' }] },
              { id: 'i1', label: 'i (iteration 1)', fields: [{ name: 'value', type: 'int', value: '1' }] },
              { id: 'i2', label: 'i (iteration 2)', fields: [{ name: 'value', type: 'int', value: '2' }] },
            ],
            output: '0 1 2 ',
          },
          {
            line: 13,
            note: 'A final newline. Output: `0 1 2`.',
            frames: [{ func: 'main', vars: [{ name: 'funcs', type: '[]func()', value: '[closure#1 closure#2 closure#3]' }] }],
            output: '0 1 2 \n',
          },
        ],
      },
    },
    caption: md(
      "The same rule applies whether the closure is called later in `main` (as here) or runs in a goroutine: it reads the variable it captured. Heap placement is the **conceptual model** for captured variables; the gc compiler may instead copy a captured variable that is never reassigned, which gives identical behavior.",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- Function literals are closures: \"they may refer to variables defined in a surrounding function. Those variables are then shared between the surrounding function and the function literal, and they survive as long as they are accessible.\"\n- **Go 1.22+:** in a `for` statement with a short variable declaration (`for i := ...` and `for i, v := range ...`), \"each iteration has its own separate declared variable (or variables)\". The three-clause form copies the previous iteration's value into the new variable before the post statement runs.\n- The arguments of a `go` call are evaluated at the `go` statement. Passing `v` as an argument gives the goroutine its own copy.",
    "### Which semantics does my code get?",
    "Per-iteration variables are tied to the **language version of the file**, set by the `go` line in `go.mod` (or a `//go:build go1.N` constraint). A module that says `go 1.21` keeps the old shared-variable behavior even when built with Go 1.27. Recorded with Go 1.27.5 and `go 1.21` in go.mod, the loop in the first mistake below prints:",
    fence(`3
3
3`, 'text'),
    "and `go vet` warns about it (it only reports this for files older than 1.22):",
    fence(`main.go:14:16: loop variable i captured by func literal`, 'text'),
    "### gc implementation detail",
    "A captured variable that is reassigned after capture is shared by reference, usually by moving it to the heap. A small variable that is never reassigned may be captured by value instead. Escape analysis also keeps per-iteration variables on the stack when no closure outlives the iteration, so the 1.22 change costs nothing in the common case.",
    "### Forms that still share one variable",
    "Only the `:=` forms get a new variable per iteration. `for i = 0; ...` and `for _, v = range ...` assign to a variable declared **outside** the loop, which is still a single shared variable.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	var wg sync.WaitGroup

	// 1. Since Go 1.22 each iteration has its own i.
	seen := make([]int, 3)
	for i := range 3 {
		wg.Go(func() {
			seen[i] = i * 10
		})
	}
	wg.Wait()
	fmt.Println("per-iteration:", seen)

	// 2. A closure captures the variable, not its current value.
	msg := "hello"
	show := func() { fmt.Println("captured:", msg) }
	msg = "goodbye"
	wg.Go(show)
	wg.Wait()

	// 3. An argument is a copy taken at the go statement.
	msg = "hello"
	wg.Add(1)
	go func(m string) {
		defer wg.Done()
		fmt.Println("argument:", m)
	}(msg)
	wg.Wait()
	msg = "changed after Wait"
	fmt.Println("main:", msg)
}`,
    expectedOutput: `per-iteration: [0 10 20]
captured: goodbye
argument: hello
main: changed after Wait`,
  },
  walkthrough: [
    { lines: [11, 19], text: "Each goroutine captures its own iteration's `i`, so each writes a different slot: `[0 10 20]`. In a module at `go 1.21` or older (where `range 3` would not even compile), the equivalent `for i := 0; i < 3; i++` loop would share one `i` and race on it." },
    { lines: [21, 26], text: "`show` captures `msg` itself. By the time it runs, `msg` is \"goodbye\", so that is what it prints. Note that `msg` is written *before* `wg.Go` starts the goroutine, so there is no race." },
    { lines: [28, 35], text: "Passing `msg` as an argument copies \"hello\" into `m` at the `go` statement. The goroutine never touches `msg`." },
    { lines: [36, 37], text: "`main` only changes `msg` after `Wait`, when no goroutine can be reading it. Writing it while a capturing goroutine runs would be a data race." },
  ],
  mistakes: [
    {
      title: 'Relying on old loop semantics (or fearing them in new code)',
      wrong: `// go.mod: go 1.21
for i := 0; i < 3; i++ {
	wg.Add(1)
	go func() {
		defer wg.Done()
		fmt.Println(i) // all goroutines share one i: prints 3 3 3
	}()
}`,
      right: `// go.mod: go 1.22 or later: each iteration has its own i
for i := range 3 {
	wg.Go(func() {
		fmt.Println(i) // 0, 1 and 2 in some order
	})
}`,
      explanation: "Pre-1.22 code often contains `i := i` or `go func(i int) {...}(i)` to work around the shared variable. In a module at `go 1.22` or later those copies are redundant (harmless; `go fix` removes the `x := x` form in range loops). If you maintain a module with an older `go` line, the old bug is still live.",
    },
    {
      title: 'Writing a captured variable while the goroutine runs',
      wrong: `count := 0
wg.Go(func() {
	fmt.Println(count) // reads count...
})
count = 10 // ...while main writes it: data race
wg.Wait()`,
      right: `count := 10 // finish writing before the goroutine starts
wg.Go(func() {
	fmt.Println(count)
})
wg.Wait()
count = 0 // safe: the goroutine has finished`,
      explanation: "A captured variable is shared memory. If the starting goroutine writes it after the `go` statement and before the goroutine is known to be done, it is a data race: the output depends on timing and the race detector reports it. Finish all writes before starting the goroutine, pass a copy, or synchronize.",
    },
    {
      title: 'Using the assignment form of a loop',
      wrong: `var name string
for _, name = range names { // name is declared outside: one variable
	wg.Go(func() { greet(name) })
}`,
      right: `for _, name := range names { // := gives a new name per iteration
	wg.Go(func() { greet(name) })
}`,
      explanation: "Per-iteration semantics only apply to variables *declared* by the loop with `:=`. With `=`, every goroutine captures the same outer variable, which the loop keeps overwriting: a data race and usually repeated names.",
    },
  ],
  bestPractices: [
    "Keep the `go` line in go.mod current (at least `go 1.22`) so loops get per-iteration variables.",
    "Don't add `i := i` copies in new code; they are noise since Go 1.22.",
    "Treat every variable a goroutine closure captures as shared memory: finish writing it before the `go`, or synchronize.",
    "Pass a value as an argument when you want a snapshot taken at the `go` statement.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'The closure runs after two assignments. What is printed?',
      code: `package main

import (
	"fmt"
	"sync"
)

func main() {
	var wg sync.WaitGroup
	x := 1
	f := func() { fmt.Println("closure:", x) }
	x = 2
	wg.Go(f)
	wg.Wait()
	x = 3
	f()
}`,
      answer: `closure: 2
closure: 3`,
      explanation: "`f` captures the variable `x`. The goroutine runs after `x = 2` and before `x = 3` (thanks to `Wait`), so it prints 2. The second direct call sees 3.",
    },
    {
      kind: 'mcq',
      prompt: 'A module\'s go.mod says `go 1.21`. It is built with Go 1.27. How do goroutine closures in `for i := 0; i < n; i++` loops behave?',
      options: [
        'Per-iteration variables, because the compiler is 1.27',
        'One shared i, because loop semantics follow the go version declared for the module/file',
        'Compile error: go 1.21 is no longer supported',
        'It depends on GOMAXPROCS',
      ],
      answer: 1,
      explanation: "The 1.22 loop change is gated on the language version of the file, which comes from the `go` line in go.mod (or a build constraint). Raise it to 1.22+ to get per-iteration variables.",
    },
    {
      kind: 'findbug',
      prompt: 'This sometimes prints the same word twice and misses others. Click the line responsible.',
      code: `func printAll(words []string) {
	var wg sync.WaitGroup
	var w string
	for _, w = range words {
		wg.Go(func() {
			fmt.Println(w)
		})
	}
	wg.Wait()
}`,
      bugLines: [4],
      explanation: "`for _, w = range` assigns to the single variable `w` declared on line 3, so every goroutine shares it. Use `for _, w := range words` (and delete line 3) to get a new `w` per iteration.",
    },
    {
      kind: 'mcq',
      prompt: 'Which change makes a goroutine immune to later writes of `v` by its starter?',
      options: [
        'Starting it with `go func() { use(v) }()`',
        'Starting it with `go func(v int) { use(v) }(v)`',
        'Calling runtime.Gosched() after the go statement',
        'Declaring v with var instead of :=',
      ],
      answer: 1,
      explanation: "An argument is evaluated and copied at the `go` statement. The goroutine's parameter `v` is a separate variable that later writes to the outer `v` cannot affect.",
    },
  ],
  exercises: [
    {
      id: 'l4-goroutines-closures-ex1',
      title: 'Every multiplier is the same',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "`Multipliers(n)` should return `n` functions where the k-th (1-based) multiplies its argument by `k`. Right now every function multiplies by `n+1`, because all closures capture the same variable.",
        "Fix `Multipliers` so each closure captures its own `k`. The test calls the functions from separate goroutines, so it also checks they are safe to run concurrently.",
      ),
      starter: `package main

import "fmt"

// Multipliers returns n functions; the k-th multiplies by k (k = 1..n).
func Multipliers(n int) []func(int) int {
	var fs []func(int) int
	var k int
	for k = 1; k <= n; k++ {
		fs = append(fs, func(x int) int { return x * k })
	}
	return fs
}

func main() {
	for _, f := range Multipliers(3) {
		fmt.Println(f(10))
	}
}`,
      solution: `package main

import "fmt"

// Multipliers returns n functions; the k-th multiplies by k (k = 1..n).
func Multipliers(n int) []func(int) int {
	var fs []func(int) int
	for k := 1; k <= n; k++ {
		fs = append(fs, func(x int) int { return x * k })
	}
	return fs
}

func main() {
	for _, f := range Multipliers(3) {
		fmt.Println(f(10))
	}
}`,
      hints: [
        "Which variable do all the closures capture? Where is it declared?",
        "`for k = 1` assigns to the `k` declared outside the loop, so there is only one `k`, and it ends at `n+1`.",
        "Declare `k` in the loop with `for k := 1; ...` (and remove `var k int`) to get a fresh `k` per iteration.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"sync"
	"testing"
)

func TestMultipliers(t *testing.T) {
	fs := Multipliers(5)
	if len(fs) != 5 {
		t.Fatalf("len = %d, want 5", len(fs))
	}
	got := make([]int, len(fs))
	var wg sync.WaitGroup
	for i, f := range fs {
		wg.Go(func() {
			got[i] = f(7)
		})
	}
	wg.Wait()
	for i, g := range got {
		if want := 7 * (i + 1); g != want {
			t.Errorf("Multipliers(5)[%d](7) = %d, want %d", i, g, want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestMultipliers` passes; `main` prints `10`, `20`, `30`.',
    },
  ],
  summary: [
    'A closure captures variables, not values; a goroutine closure reads them whenever it runs.',
    'Since Go 1.22, `for` loops with `:=` declare a new variable per iteration, gated on the go version in go.mod.',
    '`i := i` copies are unnecessary in modules at go 1.22+, but the old bug is live in older modules and in `for x = range` loops.',
    'Captured variables are shared memory: don\'t write them while a goroutine might read them; pass an argument for a snapshot.',
  ],
  furtherReading: [
    { title: 'Fixing For Loops in Go 1.22 (Go blog)', url: 'https://go.dev/blog/loopvar-preview', kind: 'blog' },
    { title: 'Go wiki: LoopvarExperiment', url: 'https://go.dev/wiki/LoopvarExperiment', kind: 'official' },
    { title: 'Go FAQ: What happens with closures running as goroutines?', url: 'https://go.dev/doc/faq#closures_and_goroutines', kind: 'official' },
    { title: 'Go 1.22 release notes', url: 'https://go.dev/doc/go1.22', kind: 'official' },
  ],
  glossary: ['closure', 'loop-variable', 'goroutine', 'data-race', 'race-detector', 'anonymous-function'],
  thinking: {
    model: 'A closure handed to `go` does not get a snapshot; it gets a live line to the variable itself. For every func literal, ask which variables it points at and who else can write to them before the goroutine reads.',
    questions: [
      'Which variables does this func literal use that it does not declare itself?',
      'Is each one per-iteration (a `for` loop in a module whose go.mod says 1.22 or later) or shared across iterations?',
      'Does anything write that variable after the `go` statement, while the goroutine may still read it?',
      'Would passing the value as an argument make the data flow obvious?',
    ],
    approach: [
      'List every free variable in the closure.',
      'For each, find its declaration: inside the loop body, in the loop header, or outside the loop.',
      "Check the module's go.mod `go` line to know which loop semantics apply.",
      'Look for writes after the `go` statement; any unsynchronized one is a data race.',
      'Pass values as arguments when the goroutine needs a value; capture only state it really shares.',
    ],
    rulesOfThumb: [
      'In a module on Go 1.22 or later, `i := i` inside a `for` loop is noise; keep it only where an older `go` line applies.',
      'A variable declared outside the loop is shared by every goroutine, whatever the Go version.',
      'If you cannot say in one sentence who writes a captured variable and when, pass it as an argument instead.',
    ],
    misconceptions: [
      {
        myth: 'Go 1.22 made closures capture values.',
        reality: 'Closures still capture variables. Go 1.22 only gave each `for` loop iteration a fresh variable; anything declared outside the loop is still shared.',
      },
      {
        myth: 'Building with a new toolchain is enough to get the new loop behavior.',
        reality: "The semantics follow the `go` line in each module's go.mod, not the toolchain that compiles it.",
      },
    ],
    models: ['run-it-in-your-head', 'where-is-the-state'],
  },
}
