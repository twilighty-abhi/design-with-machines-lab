import type { Lesson } from '../../../types/content.ts'

const code = `package main

import "fmt"

func main() {
	var count int           // zero value: 0
	var name = "gopher"     // type inferred: string
	var ratio float64 = 0.5 // explicit type and value
	lang, year := "Go", 2009

	count = 3
	year, month := 2012, "March" // year assigned, month declared
	x, y := 1, 2
	x, y = y, x // swap: right side is evaluated first

	fmt.Println(count, name, ratio, lang, year, month)
	fmt.Println(x, y)
}
`

type V = { name: string; type: string; value: string; changed?: boolean }
const v = (name: string, type: string, value: string, changed = false): V => ({ name, type, value, changed })

export const lesson: Lesson = {
  id: 'l1-vars-declaring',
  moduleId: 'l1-m4-variables',
  title: 'Declaring variables',
  minutes: 12,
  glossary: ['short-variable-declaration', 'type-inference-variables', 'blank-identifier', 'zero-value', 'scope'],
  objectives: [
    'Use the three forms of var and the short declaration :=',
    'Know exactly when := declares and when it assigns',
    'Predict the type Go infers from an initializer',
    'Use tuple assignment (e.g. swaps) and the blank identifier',
  ],
  skills: ['fundamentals'],
  intro: `Go has two ways to declare a variable:

- \`var name Type = value\` - either the type or the value may be omitted, and it works at package level and inside functions.
- \`name := value\` - the **short variable declaration**, only inside functions; the type is always inferred.

Notice the order: **name first, type second** (\`var ratio float64\`). Go's designers chose this so declarations read left to right ("ratio is a float64") and stay readable for complex types like \`func(int) []string\`.

Every declared variable has a value from the start - either its initializer or the type's **zero value** (next lesson). And every local variable must be used: \`declared and not used: x\` is a compile error, catching typos and leftovers early.`,
  analogy: `\`var\` is filling in a full form ("Name: count, Type: int, Value: —"), which you can do anywhere, including the building's front desk (package level). \`:=\` is the express lane inside an office (a function): hand over a value and the clerk writes down the type for you.`,
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Declarations, assignment and a swap',
        code,
        steps: [
          { line: 6, note: '`var count int` with no initializer: `count` exists and holds the zero value `0`.', frames: [{ func: 'main', vars: [v('count', 'int', '0', true)] }] },
          { line: 7, note: 'Type omitted: inferred from `"gopher"` as `string`.', frames: [{ func: 'main', vars: [v('count', 'int', '0'), v('name', 'string', '"gopher"', true)] }] },
          { line: 8, note: 'Type and value both given. The constant 0.5 is converted to `float64`.', frames: [{ func: 'main', vars: [v('count', 'int', '0'), v('name', 'string', '"gopher"'), v('ratio', 'float64', '0.5', true)] }] },
          { line: 9, note: '`:=` declares two variables at once; `2009` is an untyped constant whose default type is `int`.', frames: [{ func: 'main', vars: [v('count', 'int', '0'), v('name', 'string', '"gopher"'), v('ratio', 'float64', '0.5'), v('lang', 'string', '"Go"', true), v('year', 'int', '2009', true)] }] },
          { line: 11, note: 'Plain assignment `=` to an existing variable.', frames: [{ func: 'main', vars: [v('count', 'int', '3', true), v('name', 'string', '"gopher"'), v('ratio', 'float64', '0.5'), v('lang', 'string', '"Go"'), v('year', 'int', '2009')] }] },
          { line: 12, note: '`:=` with one new name (`month`): `year` already exists in this scope, so it is **assigned**, not redeclared.', frames: [{ func: 'main', vars: [v('count', 'int', '3'), v('name', 'string', '"gopher"'), v('ratio', 'float64', '0.5'), v('lang', 'string', '"Go"'), v('year', 'int', '2012', true), v('month', 'string', '"March"', true)] }] },
          { line: 13, note: 'Two more ints.', frames: [{ func: 'main', vars: [v('count', 'int', '3'), v('name', 'string', '"gopher"'), v('ratio', 'float64', '0.5'), v('lang', 'string', '"Go"'), v('year', 'int', '2012'), v('month', 'string', '"March"'), v('x', 'int', '1', true), v('y', 'int', '2', true)] }] },
          { line: 14, note: 'Tuple assignment: the right side `(y, x)` = `(2, 1)` is evaluated **first**, then assigned. No temp variable needed.', frames: [{ func: 'main', vars: [v('count', 'int', '3'), v('name', 'string', '"gopher"'), v('ratio', 'float64', '0.5'), v('lang', 'string', '"Go"'), v('year', 'int', '2012'), v('month', 'string', '"March"'), v('x', 'int', '2', true), v('y', 'int', '1', true)] }] },
          { line: 16, note: 'Print the first six.', frames: [{ func: 'main', vars: [v('count', 'int', '3'), v('name', 'string', '"gopher"'), v('ratio', 'float64', '0.5'), v('lang', 'string', '"Go"'), v('year', 'int', '2012'), v('month', 'string', '"March"'), v('x', 'int', '2'), v('y', 'int', '1')] }], output: '3 gopher 0.5 Go 2012 March\n' },
          { line: 17, note: 'The swapped pair.', frames: [{ func: 'main', vars: [v('count', 'int', '3'), v('name', 'string', '"gopher"'), v('ratio', 'float64', '0.5'), v('lang', 'string', '"Go"'), v('year', 'int', '2012'), v('month', 'string', '"March"'), v('x', 'int', '2'), v('y', 'int', '1')] }], output: '3 gopher 0.5 Go 2012 March\n2 1\n' },
        ],
      },
    },
    caption: `Each variable appears in \`main\`'s frame the moment it is declared, always with a value (\`count\` starts at its zero value). Watch line 12: \`:=\` **reuses** \`year\` and only creates \`month\`.`,
  },
  internals: `### Spec rules
- \`var x T\` → \`x\` gets the zero value of \`T\`. \`var x = expr\` → type from \`expr\`; untyped constants use their **default type**: \`int\` for \`42\`, \`float64\` for \`4.2\`, \`rune\` (\`int32\`) for \`'a'\`, \`string\` for \`"a"\`, \`bool\` for \`true\`, \`complex128\` for \`1i\`.
- \`x := expr\` is shorthand for \`var x = expr\`, but **only inside function bodies** (and in \`if\`/\`for\`/\`switch\` headers).
- Redeclaration: in \`a, b := ...\`, existing variables **declared earlier in the same block** with the same type are just assigned, but at least one non-blank variable on the left must be new. Variables from an *outer* block are not reused - a new one is created (shadowing; see the scope lesson).
- Assignment of several values happens in two phases: operands on the left and all expressions on the right are evaluated first, then assignments happen left to right. That makes \`x, y = y, x\` a correct swap.
- The **blank identifier** \`_\` discards a value: \`_, err := f()\`.
- Unused **local** variables are a compile error; unused package-level variables are allowed.

### gc implementation detail
\`var x = 1\` and \`x := 1\` compile to identical code. Where the variable lives - a register, the goroutine's stack, or the heap - is decided by the compiler's **escape analysis**, not by how you declared it. A local whose address outlives the function (e.g. returned as a pointer) is moved to the heap automatically; you never \`free\` it.`,
  deepDive: `### Choosing a form (idiomatic usage)
- Inside functions with an initial value: \`x := value\`.
- When the zero value *is* the intended start: \`var buf bytes.Buffer\`, \`var count int\` - it signals "starting empty".
- When the inferred type would be wrong: \`var ratio float64 = 1\` (\`:=\` would make an \`int\`).
- Package level: \`var\` only, often grouped:
\`\`\`go
var (
	version = "dev"
	maxConn = 100
)
\`\`\`

### Why name-then-type?
The Go blog post "Go's Declaration Syntax" compares C's spiral-reading declarations (\`int (*fp)(int (*)(int, int), int)\`) with Go's left-to-right \`fp func(func(int, int) int, int) int\`. Types read the same way wherever they appear.`,
  example: {
    code,
    runnable: true,
    expectedOutput: `3 gopher 0.5 Go 2012 March
2 1`,
  },
  walkthrough: [
    { lines: [6, 8], text: `The three \`var\` forms: type only (zero value), value only (type inferred), both (value converted to the type).` },
    { lines: [9, 9], text: `Short declaration of two variables; the types are \`string\` and \`int\`.` },
    { lines: [11, 12], text: `\`=\` assigns; \`:=\` with at least one new variable on the left declares the new one and assigns the existing one in the same scope.` },
    { lines: [13, 14], text: `Tuple assignment evaluates the whole right side before assigning, so the swap is correct.` },
    { lines: [16, 17], text: `\`Println\` prints \`0.5\` for the \`float64\` and separates operands with spaces.` },
  ],
  mistakes: [
    {
      title: 'Using := outside a function',
      wrong: `package main

version := "1.0"`,
      right: `var version = "1.0"`,
      explanation: `Every top-level statement must start with a keyword (\`var\`, \`const\`, \`func\`, \`type\`, \`import\`). The compiler says \`syntax error: non-declaration statement outside function body\`.`,
    },
    {
      title: ':= with no new variables',
      wrong: `count := 0
count := 5`,
      right: `count := 0
count = 5`,
      explanation: `\`no new variables on left side of :=\`. Use \`=\` to assign to an existing variable.`,
    },
    {
      title: 'Declared and not used',
      wrong: `func main() {
	result := compute()
}`,
      right: `func main() {
	result := compute()
	fmt.Println(result)
}   // or: _ = compute()`,
      explanation: `\`declared and not used: result\` is an error, not a warning. Use the value, or explicitly discard it with \`_\`.`,
    },
    {
      title: 'Getting int when you wanted float64',
      wrong: `rate := 1        // int
rate = rate / 3  // integer division: 0`,
      right: `rate := 1.0      // float64
// or: var rate float64 = 1`,
      explanation: `An integer literal's default type is \`int\`, so \`rate\` can never hold a fraction (\`rate = 0.5\` would not compile). Write a floating-point literal or give the type explicitly.`,
    },
  ],
  bestPractices: [
    `Prefer \`:=\` inside functions when you have an initial value.`,
    `Use \`var x T\` when the zero value is the intended starting state.`,
    `Declare variables close to first use, in the smallest scope that works.`,
    `Use tuple assignment for swaps and multi-value results; discard unwanted values with \`_\`.`,
    `Group related package-level variables in a \`var ( ... )\` block.`,
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What type does Go infer for `v` in `v := 2.0`?',
      options: ['int', 'float32', 'float64', 'untyped float'],
      answer: 2,
      explanation: `\`2.0\` is an untyped floating-point constant; its default type is \`float64\`. Variables always have a concrete type - "untyped" exists only for constants.`,
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

func main() {
	a, b, c := 1, 2, 3
	a, b, c = b, c, a
	b, d := 10, a+b
	fmt.Println(a, b, c, d)
}
`,
      answer: `2 10 1 5`,
      explanation: `The rotation makes \`a, b, c\` = \`2, 3, 1\`. Then \`b, d := 10, a+b\`: the right side is evaluated first (\`a+b\` = 2+3 = 5), \`b\` is assigned 10 (it already exists), \`d\` is new.`,
    },
    {
      kind: 'findbug',
      prompt: 'Which line fails to compile?',
      code: `package main

import "fmt"

func main() {
	total := 0
	for _, n := range []int{1, 2, 3} {
		total += n
	}
	total := total * 2
	fmt.Println(total)
}
`,
      bugLines: [10],
      explanation: `\`no new variables on left side of :=\` - \`total\` already exists in this block. Use \`total = total * 2\` (or \`total *= 2\`).`,
    },
    {
      kind: 'mcq',
      prompt: 'Where can you use `x := 1`?',
      options: [
        'Anywhere, including package level',
        'Only inside function bodies (including if/for/switch headers)',
        'Only at package level',
        'Only inside for loops',
      ],
      answer: 1,
      explanation: `Short variable declarations are statements, and only declarations may appear at package level. There, write \`var x = 1\`.`,
    },
  ],
  exercises: [
    {
      id: 'l1-vars-declaring-ex1',
      title: 'Fix the declarations',
      kind: 'debug',
      difficulty: 'easy',
      prompt: `This program has three declaration errors. Fix them so it prints \`1.0 6\`. Keep the same idea: \`version\` is package-level, \`count\` is twice the number of items.`,
      starter: `package main

import "fmt"

version := "1.0"

func main() {
	unused := true
	items := []string{"a", "b", "c"}
	count := 0
	count := len(items) * 2
	fmt.Println(version, count)
}
`,
      solution: `package main

import "fmt"

var version = "1.0"

func main() {
	items := []string{"a", "b", "c"}
	count := len(items) * 2
	fmt.Println(version, count)
}
`,
      hints: [
        'Package-level declarations must begin with a keyword such as `var`.',
        'A variable that is never read is a compile error - delete it or use it.',
        '`:=` needs at least one *new* variable on its left; otherwise use `=` (or declare once).',
      ],
      check: { type: 'output', expected: '1.0 6' },
      expectedOutputDescription: '`1.0 6`',
    },
    {
      id: 'l1-vars-declaring-ex2',
      title: 'Rotate without a temporary',
      kind: 'complete',
      difficulty: 'easy',
      prompt: `Using **one** tuple assignment statement and no extra variables, rotate \`a, b, c\` left so that the program prints \`b c a\`, i.e. \`2 3 1\`. Then declare \`ratio\` as a \`float64\` holding \`a\` divided by \`b\` (after rotation) and print it.

Expected output:
\`\`\`text
2 3 1
0.6666666666666666
\`\`\``,
      starter: `package main

import "fmt"

func main() {
	a, b, c := 1, 2, 3
	// TODO: rotate left in one statement
	fmt.Println(a, b, c)
	// TODO: declare ratio (float64) = a / b
	var ratio float64
	fmt.Println(ratio)
}
`,
      solution: `package main

import "fmt"

func main() {
	a, b, c := 1, 2, 3
	a, b, c = b, c, a
	fmt.Println(a, b, c)
	ratio := float64(a) / float64(b)
	fmt.Println(ratio)
}
`,
      hints: [
        'Tuple assignment evaluates the right side first: `a, b, c = b, c, a`.',
        '`a / b` on two ints is integer division (0). Convert first.',
        '`ratio := float64(a) / float64(b)` gives a `float64`.',
      ],
      check: { type: 'output', expected: `2 3 1
0.6666666666666666` },
      expectedOutputDescription: 'The rotated values, then 2/3 as a float64.',
    },
  ],
  summary: [
    'var name Type = value: type or value may be omitted; works everywhere.',
    'name := value: inside functions only; type inferred from the value\'s default type.',
    ':= needs at least one new variable; existing ones in the same block are assigned.',
    'Multi-assignment evaluates the right side first - swaps need no temporary.',
    'Unused locals are compile errors; _ discards values.',
    'Stack vs heap is decided by escape analysis, not by the declaration form.',
  ],
  furtherReading: [
    { title: 'Go spec: Variable declarations', url: 'https://go.dev/ref/spec#Variable_declarations', kind: 'spec' },
    { title: 'Go spec: Short variable declarations', url: 'https://go.dev/ref/spec#Short_variable_declarations', kind: 'spec' },
    { title: 'Go\'s Declaration Syntax', url: 'https://go.dev/blog/declaration-syntax', kind: 'blog' },
    { title: 'Go by Example: Variables', url: 'https://gobyexample.com/variables', kind: 'tutorial' },
  ],
  thinking: {
    model: 'A declaration answers three questions: what is the name, what is the type, where does it live (its block). `var` lets you state the type; `:=` lets the value decide it. The trap is that `:=` decides per name whether it is declaring or assigning.',
    questions: [
      'Am I inside a function (where `:=` is allowed) or at package level?',
      'What type will the initialiser give this variable by default?',
      'For each name on the left of `:=`, is it new in this block or already declared here?',
      'Is every variable I declared actually used?',
    ],
    approach: [
      'Use `var x T` when the zero value is the starting point or the type must be explicit.',
      'Use `x := value` when the value already makes the type obvious.',
      'In a multi-name `:=`, check each name: new ones are declared, existing ones in the same block are assigned.',
      'When you need a non-default type, write the type (`var ratio float64 = 1`) rather than hoping inference picks it.',
    ],
    rulesOfThumb: [
      '`:=` for most locals, `var` for zero-value starts and package-level state.',
      'Untyped integer constants become `int` and untyped floats become `float64`; spell the type when you need another.',
      'The right side of a multi-assignment is evaluated fully before any assignment, so `a, b = b, a` is safe.',
    ],
    misconceptions: [
      {
        myth: '`var` puts a variable on the stack and `new` or `&` puts it on the heap.',
        reality: 'Escape analysis decides placement from how the variable is used, not from the declaration form.',
      },
    ],
    models: ['run-it-in-your-head', 'predict-then-check'],
  },
}
