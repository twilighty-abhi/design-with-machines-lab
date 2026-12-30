import type { Lesson } from '../../../types/content.ts'

const code = `package main

import "fmt"

var x = "package"

func show() {
	fmt.Println("show sees:", x)
}

func main() {
	fmt.Println("1:", x)
	x := "main"
	fmt.Println("2:", x)
	if x := 42; x > 0 {
		fmt.Println("3:", x)
	}
	{
		x = "main, reassigned"
	}
	fmt.Println("4:", x)
	show()
}
`

const L = ['1: package\n', '2: main\n', '3: 42\n', '4: main, reassigned\n', 'show sees: package\n']
const out = (n: number) => L.slice(0, n).join('')
const pkg = { func: 'package block', vars: [{ name: 'x', type: 'string', value: '"package"' }] }
const mainX = (value: string, changed = false) => ({ func: 'main', vars: [{ name: 'x', type: 'string', value, changed }] })

export const lesson: Lesson = {
  id: 'l1-vars-scope',
  moduleId: 'l1-m4-variables',
  title: 'Scope, shadowing and naming',
  minutes: 12,
  glossary: ['scope', 'shadowing', 'exported-identifier', 'label'],
  objectives: [
    'Name Go\'s block hierarchy: universe, package, file, function and inner blocks',
    'Predict which declaration an identifier refers to, including in if/for/switch headers',
    'Recognize and avoid the := shadowing trap, especially with err',
    'Apply Go naming conventions: MixedCaps, short local names, initialisms, package names',
  ],
  skills: ['fundamentals'],
  intro: `Go is **lexically block-scoped**: an identifier is visible from its declaration to the end of the innermost block that contains it. Blocks nest - universe (predeclared names like \`int\`, \`len\`, \`nil\`), package, file (imports), function, and every \`{ }\` - including the implicit blocks of \`if\`, \`for\` and \`switch\`.

An inner declaration with the same name **shadows** the outer one for the rest of the inner block. That's legal and sometimes useful, but combined with \`:=\` it's the source of one of Go's classic bugs: you meant to assign an outer variable (often \`err\`) and instead silently declared a new one.

Names matter in Go beyond style: the first letter decides **visibility** (\`Exported\` vs \`unexported\`), and the community conventions - \`MixedCaps\`, short names for short scopes, \`userID\` not \`userId\` - are close to universal, which makes any Go codebase feel familiar.`,
  analogy: `Scopes are like nested rooms: a sign on the wall of a room ("x = 42") applies inside that room and any room inside it, until a closer sign with the same label overrides it. When you leave the room, the inner sign is gone and the outer one applies again. Shadowing is hanging a new sign with the same label - easy to do by accident when \`:=\` hangs one for you.`,
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Three different x variables',
        code,
        steps: [
          { line: 5, note: 'Package-level `x` lives in the **package block**: visible in every file of the package.', frames: [pkg], scope: [{ block: 'package main', names: ['x', 'show', 'main'] }, { block: 'file main.go', names: ['fmt'] }] },
          { line: 12, note: 'Inside `main`, no local `x` exists yet, so `x` resolves outward to the package-level one.', frames: [pkg, { func: 'main', vars: [] }], output: out(1), scope: [{ block: 'package main', names: ['x', 'show', 'main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: [] }] },
          { line: 13, note: '`x := "main"` declares a **new** `x` in main\'s block. From here to the end of `main`, it shadows the package `x`.', frames: [pkg, mainX('"main"', true)], output: out(1), scope: [{ block: 'package main', names: ['x', 'show', 'main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['x'] }] },
          { line: 14, note: 'The innermost declaration wins.', frames: [pkg, mainX('"main"')], output: out(2), scope: [{ block: 'package main', names: ['x', 'show', 'main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['x'] }] },
          { line: 15, note: 'The `if` header opens an implicit block. `x := 42` declares a third `x` - an `int` - visible only in the `if` (and any `else`).', frames: [pkg, mainX('"main"'), { func: 'if block', vars: [{ name: 'x', type: 'int', value: '42', changed: true }] }], output: out(2), scope: [{ block: 'package main', names: ['x', 'show', 'main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['x'] }, { block: 'if block', names: ['x'] }] },
          { line: 16, note: 'Inside the `if`, `x` is the `int`.', frames: [pkg, mainX('"main"'), { func: 'if block', vars: [{ name: 'x', type: 'int', value: '42' }] }], output: out(3), scope: [{ block: 'package main', names: ['x', 'show', 'main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['x'] }, { block: 'if block', names: ['x'] }] },
          { line: 17, note: 'The `if` block ends; its `x` is gone. main\'s `x` is visible again, unchanged.', frames: [pkg, mainX('"main"')], output: out(3), scope: [{ block: 'package main', names: ['x', 'show', 'main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['x'] }] },
          { line: 19, note: 'An explicit block. `=` declares nothing - it **assigns** to the nearest visible `x`, which is main\'s.', frames: [pkg, mainX('"main, reassigned"', true), { func: 'block { }', vars: [] }], output: out(3), scope: [{ block: 'package main', names: ['x', 'show', 'main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['x'] }, { block: 'block { }', names: [] }] },
          { line: 21, note: 'The assignment inside the block changed main\'s `x`.', frames: [pkg, mainX('"main, reassigned"')], output: out(4), scope: [{ block: 'package main', names: ['x', 'show', 'main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func main', names: ['x'] }] },
          { line: 8, note: '`show` is called. Scope is **lexical**: `show`\'s body is not inside `main`, so `x` there refers to the package-level variable - main\'s local is invisible to it.', frames: [pkg, mainX('"main, reassigned"'), { func: 'show', vars: [] }], output: out(5), scope: [{ block: 'package main', names: ['x', 'show', 'main'] }, { block: 'file main.go', names: ['fmt'] }, { block: 'func show', names: [] }] },
          { line: 23, note: '`main` returns.', frames: [pkg], output: out(5), scope: [{ block: 'package main', names: ['x', 'show', 'main'] }, { block: 'file main.go', names: ['fmt'] }] },
        ],
      },
    },
    caption: `The bottom box is the package block and boxes labeled *if block* / *block { }* are **scopes**, not real stack frames - they're drawn stacked to show nesting. Name lookup goes from the innermost scope outward and stops at the first match. Note that \`show\` (a real call) resolves \`x\` by where it's **written**, not where it's called from. The **Scope** panel shows the same lookup as nested blocks: a struck-through name is *shadowed* by an inner declaration, and inside \`show\` main's block is not visible at all.`,
  },
  internals: `### Scope rules (spec)
- **Universe block:** predeclared identifiers - types (\`int\`, \`string\`, \`error\`, \`any\`...), constants (\`true\`, \`false\`, \`iota\`), \`nil\`, and built-in functions (\`len\`, \`append\`, \`make\`, \`min\`, \`max\`, \`clear\`...). They are *not* keywords, so they can be shadowed.
- **Package block:** top-level constants, types, variables and functions - visible in all files of the package, regardless of declaration order.
- **File block:** import names. An import in \`a.go\` is not visible in \`b.go\`.
- **Function block:** parameters and results; local declarations are visible from the end of their declaration to the end of the innermost containing block.
- \`if\`, \`for\`, \`switch\` and each \`case\`/\`select\` clause are implicit blocks, so \`if v, err := f(); err != nil {}\` keeps \`v\` and \`err\` local to the \`if\`/\`else\` chain.
- Labels have their own function-wide scope; methods and struct fields are reached via selectors, not by scope.

### Shadowing and :=
\`:=\` reuses a variable only if it was declared **in the same block**; otherwise it declares a new one. So inside an \`if\` or \`for\` body, \`v, err := f()\` creates a *new* \`err\` even if one exists outside.

### Implementation note
Scope is purely a compile-time concept. After type-checking, every identifier is bound to exactly one object; shadowed variables are simply different variables, possibly in different stack slots or registers. \`go vet\` does not report shadowing by default; an optional \`shadow\` analyzer exists in \`golang.org/x/tools\`.`,
  deepDive: `### Naming conventions (Effective Go, Go Code Review Comments)
- **MixedCaps**, never underscores: \`maxRetries\`, \`ServeHTTP\`.
- **Initialisms keep a consistent case:** \`userID\`, \`HTTPClient\`, \`parseURL\`, \`ID\` - not \`userId\` or \`HttpClient\`.
- **Length proportional to scope:** \`i\`, \`n\`, \`r\` for a few lines; descriptive names for package-level identifiers.
- **Package names:** short, lower-case, single word, no underscores (\`strconv\`, \`httptest\`). Avoid stutter: callers write \`http.Server\`, so don't name it \`http.HTTPServer\`.
- **Getters** don't say Get: a field \`owner\` gets a method \`Owner()\`; the setter is \`SetOwner\`.
- **Interfaces** with one method: method name + \`er\` - \`Reader\`, \`Stringer\`.
- **Errors:** variables \`ErrNotFound\`, types \`NotFoundError\`.

### Deliberate shadowing that is fine
\`if err := do(); err != nil { ... }\` and per-iteration copies are idiomatic. Shadowing an imported package name is a common annoyance: \`url, err := url.Parse(s)\` compiles (the right side is resolved before the new \`url\` comes into scope), but for the rest of the block \`url\` is a \`*url.URL\`, so a later \`url.QueryEscape(...)\` fails. Name the variable \`u\` instead.`,
  example: {
    code,
    runnable: true,
    expectedOutput: L.join('').trimEnd(),
  },
  walkthrough: [
    { lines: [5, 9], text: `A package-level \`x\` and a function \`show\` that uses it. Package-level declarations are visible everywhere in the package.` },
    { lines: [12, 14], text: `Before line 13, \`x\` means the package variable. \`x := "main"\` then declares a new local \`x\` that shadows it for the rest of \`main\`.` },
    { lines: [15, 17], text: `The \`if\` header declares yet another \`x\` (an \`int\`!) scoped to the \`if\` statement. Shadowing can even change the type.` },
    { lines: [18, 21], text: `Inside a nested block, \`=\` assigns to the closest visible \`x\` - main's. No new variable is created.` },
    { lines: [22, 22], text: `\`show\` prints the package \`x\`: scope is determined by where code is written, not by the call stack.` },
  ],
  mistakes: [
    {
      title: 'Shadowing err (or any outer variable) with :=',
      wrong: `var err error
for _, s := range in {
	n, err := strconv.Atoi(s)  // new err, local to the loop body
	if err != nil {
		break
	}
	nums = append(nums, n)
}
return nums, err  // always nil!`,
      right: `for _, s := range in {
	n, err := strconv.Atoi(s)
	if err != nil {
		return nil, err
	}
	nums = append(nums, n)
}
return nums, nil`,
      explanation: `It compiles (the inner \`err\` is used), so nothing warns you. Handle errors where they occur, or assign with \`=\` after declaring \`n\` separately.`,
    },
    {
      title: 'Shadowing a predeclared identifier',
      wrong: `len := len(items)
fmt.Println(len(other))`,
      right: `n := len(items)
fmt.Println(len(other))`,
      explanation: `\`len\`, \`new\`, \`string\`, \`error\`, \`max\`... are predeclared, not keywords. After \`len := ...\`, \`len\` is an \`int\`: \`invalid operation: cannot call len (variable of type int): int is not a function\`.`,
    },
    {
      title: 'Using a variable declared in an if after the if',
      wrong: `if v, ok := cache[key]; ok {
	use(v)
}
fmt.Println(v)   // undefined: v`,
      right: `v, ok := cache[key]
if ok {
	use(v)
}
fmt.Println(v)`,
      explanation: `Variables declared in an \`if\` header are scoped to the \`if\`/\`else\` chain. Declare before the \`if\` when you need them afterwards.`,
    },
    {
      title: 'Non-Go naming',
      wrong: `var user_id int
func GetUserUrl() string`,
      right: `var userID int
func UserURL() string`,
      explanation: `It compiles, but linters (and reviewers) will flag it: Go uses MixedCaps, consistent-case initialisms, and no \`Get\` prefix on getters.`,
    },
  ],
  bestPractices: [
    `Declare variables in the narrowest scope that works; use \`if x := ...; cond\` for values only needed in the condition.`,
    `Prefer \`=\` when you mean to update an outer variable; be suspicious of \`:=\` inside \`if\`/\`for\` bodies.`,
    `Never shadow predeclared identifiers or imported package names.`,
    `Use MixedCaps, consistent initialisms (\`ID\`, \`URL\`, \`HTTP\`), and short names for short-lived variables.`,
    `Name packages with short lower-case nouns and avoid stutter (\`bytes.Buffer\`, not \`bytes.BytesBuffer\`).`,
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

func main() {
	n := 1
	for i := 0; i < 3; i++ {
		n := n * 10
		n++
	}
	if n := 5; n > 1 {
		fmt.Println("if:", n)
	}
	fmt.Println("after:", n)
}
`,
      answer: `if: 5
after: 1`,
      explanation: `Inside the loop, \`n := n * 10\` declares a new \`n\` each iteration (initialized from the outer \`n\`, which is still 1). The \`if\` declares another \`n\`. The outer \`n\` never changes.`,
    },
    {
      kind: 'findbug',
      prompt: 'On bad input this function returns a nil error. Which line causes it?',
      code: `package main

import (
	"fmt"
	"strconv"
)

func parse(s string) (int, error) {
	var n int
	var err error
	if s != "" {
		n, err := strconv.Atoi(s)
		fmt.Println("parsed", n)
		_ = err
	}
	return n, err
}

func main() {
	fmt.Println(parse("x"))
}
`,
      bugLines: [12],
      explanation: `\`:=\` inside the \`if\` body declares new \`n\` and \`err\` that shadow the outer ones. The outer variables stay \`0\` and \`nil\`. Use \`n, err = strconv.Atoi(s)\`.`,
    },
    {
      kind: 'mcq',
      prompt: 'In which block is an imported package name (like `fmt`) declared?',
      options: ['The universe block', 'The package block - visible in all files', 'The file block - only in the file that imports it', 'The function block of main'],
      answer: 2,
      explanation: `Imports are file-scoped. Each file must import what it uses, even if another file in the same package imports it too.`,
    },
    {
      kind: 'mcq',
      prompt: 'Which name follows Go conventions?',
      options: ['user_id', 'userId', 'userID', 'UserIdGetter'],
      answer: 2,
      explanation: `MixedCaps with initialisms in a consistent case: \`userID\` (unexported) or \`UserID\` (exported). No underscores.`,
    },
  ],
  exercises: [
    {
      id: 'l1-vars-scope-ex1',
      title: 'The vanishing error',
      kind: 'debug',
      difficulty: 'medium',
      prompt: `\`parseAll\` should convert every string to an int, and return an error as soon as one fails. Right now it returns a nil error for bad input. Find the shadowing bug and fix it. A test checks good and bad input.`,
      starter: `package main

import (
	"fmt"
	"strconv"
)

func parseAll(in []string) ([]int, error) {
	var nums []int
	var err error
	for _, s := range in {
		n, err := strconv.Atoi(s)
		if err != nil {
			break
		}
		nums = append(nums, n)
	}
	return nums, err
}

func main() {
	fmt.Println(parseAll([]string{"1", "2", "x"}))
}
`,
      solution: `package main

import (
	"fmt"
	"strconv"
)

func parseAll(in []string) ([]int, error) {
	var nums []int
	for _, s := range in {
		n, err := strconv.Atoi(s)
		if err != nil {
			return nil, err
		}
		nums = append(nums, n)
	}
	return nums, nil
}

func main() {
	fmt.Println(parseAll([]string{"1", "2", "x"}))
}
`,
      hints: [
        'How many different `err` variables exist in this function?',
        '`:=` inside the loop body declares a new `err` local to that body; the outer `err` is never assigned.',
        'Simplest fix: return the error right where it happens, and drop the outer `err`.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"slices"
	"testing"
)

func TestParseAll(t *testing.T) {
	got, err := parseAll([]string{"1", "2", "3"})
	if err != nil || !slices.Equal(got, []int{1, 2, 3}) {
		t.Fatalf("parseAll(good) = %v, %v; want [1 2 3], nil", got, err)
	}
	if _, err := parseAll([]string{"1", "x"}); err == nil {
		t.Fatal("parseAll with bad input returned nil error")
	}
}
`,
      },
      expectedOutputDescription: 'Tests pass: numbers for good input, an error for bad input.',
    },
    {
      id: 'l1-vars-scope-ex2',
      title: 'Don\'t shadow built-ins',
      kind: 'debug',
      difficulty: 'easy',
      prompt: `This program doesn't compile because a local variable shadows a predeclared function. Rename it (idiomatically) so the program prints:

\`\`\`text
words: 3
go 2
gopher 6
golang 6
\`\`\``,
      starter: `package main

import "fmt"

func main() {
	words := []string{"go", "gopher", "golang"}
	len := len(words)
	fmt.Println("words:", len)
	for _, w := range words {
		fmt.Println(w, len(w))
	}
}
`,
      solution: `package main

import "fmt"

func main() {
	words := []string{"go", "gopher", "golang"}
	n := len(words)
	fmt.Println("words:", n)
	for _, w := range words {
		fmt.Println(w, len(w))
	}
}
`,
      hints: [
        '`len` is a predeclared identifier in the universe block, not a keyword - so it can be shadowed.',
        'After `len := ...`, the name `len` refers to an int for the rest of `main`.',
        'Use a short name like `n` for the count.',
      ],
      check: { type: 'output', expected: `words: 3
go 2
gopher 6
golang 6` },
      expectedOutputDescription: 'The word count, then each word with its length.',
    },
  ],
  summary: [
    'Scopes nest: universe → package → file (imports) → function → inner blocks (including if/for/switch headers).',
    'Lookup goes innermost-outward; scope is lexical (where code is written), not dynamic.',
    'An inner declaration shadows outer ones; := inside a nested block always declares new variables.',
    'Watch for shadowed err in if/for bodies; never shadow predeclared names like len or error.',
    'Naming: MixedCaps, consistent initialisms (userID), short names for short scopes, no Get prefix, short package names.',
  ],
  furtherReading: [
    { title: 'Go spec: Declarations and scope', url: 'https://go.dev/ref/spec#Declarations_and_scope', kind: 'spec' },
    { title: 'Go spec: Blocks', url: 'https://go.dev/ref/spec#Blocks', kind: 'spec' },
    { title: 'Effective Go: Names', url: 'https://go.dev/doc/effective_go#names', kind: 'official' },
    { title: 'Go Code Review Comments', url: 'https://go.dev/wiki/CodeReviewComments', kind: 'official', note: 'Initialisms, receiver names, package names and more.' },
    { title: 'Uber Go Style Guide', url: 'https://github.com/uber-go/guide', kind: 'repo' },
  ],
  thinking: {
    model: 'Scopes are nested boxes drawn by the source text. To find what a name means, start in the innermost box at that line and walk outwards until you hit a declaration. Shadowing is just a closer box holding the same name.',
    questions: [
      'Which block am I in, including the hidden block of an `if`, `for` or `switch` header?',
      'Walking outwards, which declaration of this name do I hit first?',
      'Did a `:=` in a nested block create a new variable instead of assigning the outer one?',
      'Does the name follow Go conventions for its scope length and visibility?',
    ],
    approach: [
      'Mark each `{` and each `if`/`for`/`switch` header as the start of a block.',
      'For every `:=` inside a nested block, ask whether you meant to assign an outer variable.',
      'Trace the outer variable after the block: does it hold what you expected?',
      'Rename or use `=` to remove accidental shadowing; run `go vet` with a shadow checker if the code is large.',
    ],
    rulesOfThumb: [
      'Short names for short scopes (`i`, `r`), descriptive names for wide ones.',
      'Watch `err` inside `if` and `for` bodies; a fresh `err :=` there often hides the one you return.',
      'Never shadow predeclared names like `len`, `error`, `new` or `string`.',
      'Deliberate shadowing (`x := x` in a loop, `if v, ok := m[k]; ok`) is fine when the scope is tiny.',
    ],
    misconceptions: [
      {
        myth: 'Scope follows the call stack, so a called function can see the caller\'s locals.',
        reality: 'Go scope is lexical: only the source text nesting matters, not who called whom.',
      },
    ],
    models: ['run-it-in-your-head', 'predict-then-check'],
  },
}
