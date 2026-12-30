import type { Lesson } from '../../../types/content.ts'

const code = `package main

import "fmt"

type point struct{ X, Y int }

func main() {
	name, age := "Ada", 36
	p := point{1, 2}

	fmt.Print("a", "b", 1, 2, "\\n")
	fmt.Println("a", "b", 1, 2)
	fmt.Printf("%s is %d years old\\n", name, age)
	fmt.Printf("%v %+v %#v %T\\n", p, p, p, p)
	fmt.Printf("%q|%6.2f|%-5d|%x\\n", name, 3.14159, 42, 255)

	s := fmt.Sprintf("%03d", 7)
	fmt.Println(s, len(s))
}
`

const out = [
  'ab1 2\n',
  'a b 1 2\n',
  'Ada is 36 years old\n',
  '{1 2} {X:1 Y:2} main.point{X:1, Y:2} main.point\n',
  '"Ada"|  3.14|42   |ff\n',
  '007 3\n',
]
const upTo = (n: number) => out.slice(0, n).join('')
const vars = (extra: { s?: boolean } = {}) => [
  { name: 'name', type: 'string', value: '"Ada"' },
  { name: 'age', type: 'int', value: '36' },
  { name: 'p', type: 'point', value: '{1 2}' },
  ...(extra.s ? [{ name: 's', type: 'string', value: '"007"', changed: true }] : []),
]

export const lesson: Lesson = {
  id: 'l1-first-fmt',
  moduleId: 'l1-m3-first-program',
  title: 'Printing, formatting and comments',
  minutes: 14,
  glossary: ['fmt-verbs', 'stringer', 'doc-comment', 'go-doc', 'go-vet', 'io-writer'],
  objectives: [
    'Choose between Print, Println, Printf and the S/F variants',
    'Use the core formatting verbs: %v %+v %#v %T %d %s %q %f %x and width/precision flags',
    'Read fmt\'s error markers like %!d(MISSING) and let go vet catch them',
    'Write line, block and doc comments the way go doc expects',
  ],
  skills: ['fundamentals'],
  intro: `The \`fmt\` package does formatted I/O, modeled on C's \`printf\` but **type-aware**: every value carries its type at run time, so \`%v\` can print any value sensibly and a wrong verb produces a visible marker instead of memory garbage.

The functions come in a grid. The **suffix** picks the style - \`Print\` (operands as-is), \`Println\` (spaces between operands, newline at the end), \`Printf\` (a format string with verbs). The **prefix** picks the destination - none for standard output, \`S\` to return a \`string\` (\`Sprintf\`), \`F\` to write to any \`io.Writer\` such as a file or \`os.Stderr\` (\`Fprintf\`).

Comments are \`//\` to end of line or \`/* ... */\`. A comment directly above a declaration is its **doc comment**; \`go doc\` and pkg.go.dev render it, so Go has no separate Javadoc-style syntax.`,
  analogy: `\`Println\` is speaking naturally - words separated by spaces, a pause at the end. \`Printf\` is filling in a form: the format string is the printed form, the verbs are the blanks (\`%d\` "a number goes here"), and the arguments are your answers, in order. \`Sprintf\` fills in the form but hands it back to you instead of mailing it.`,
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Watch the output build up',
        code,
        steps: [
          { line: 8, note: 'Two variables declared in one statement; types inferred as `string` and `int`.', frames: [{ func: 'main', vars: [{ name: 'name', type: 'string', value: '"Ada"', changed: true }, { name: 'age', type: 'int', value: '36', changed: true }] }] },
          { line: 9, note: 'A struct value of the named type `point`.', frames: [{ func: 'main', vars: [{ name: 'name', type: 'string', value: '"Ada"' }, { name: 'age', type: 'int', value: '36' }, { name: 'p', type: 'point', value: '{1 2}', changed: true }] }] },
          { line: 11, note: '`Print` adds a space between operands **only when neither is a string**: "a""b" → `ab`, "b",1 → `b1`, 1,2 → `1 2`. No newline unless you pass one.', frames: [{ func: 'main', vars: vars() }], output: upTo(1) },
          { line: 12, note: '`Println` always puts spaces between operands and appends a newline.', frames: [{ func: 'main', vars: vars() }], output: upTo(2) },
          { line: 13, note: '`Printf` substitutes arguments into verbs in order: `%s` ← name, `%d` ← age. You must write `\\n` yourself.', frames: [{ func: 'main', vars: vars() }], output: upTo(3) },
          { line: 14, note: 'Four views of one struct: `%v` values, `%+v` with field names, `%#v` Go syntax, `%T` the type.', frames: [{ func: 'main', vars: vars() }], output: upTo(4) },
          { line: 15, note: '`%q` quotes, `%6.2f` = width 6 with 2 decimals (right-aligned), `%-5d` = left-aligned width 5, `%x` = hex.', frames: [{ func: 'main', vars: vars() }], output: upTo(5) },
          { line: 17, note: '`Sprintf` returns the string instead of printing. `%03d` zero-pads to width 3.', frames: [{ func: 'main', vars: vars({ s: true }) }], output: upTo(5) },
          { line: 18, note: '`s` is the 3-byte string "007".', frames: [{ func: 'main', vars: vars({ s: false }).concat([{ name: 's', type: 'string', value: '"007"' }]) }], output: upTo(6) },
        ],
      },
    },
    caption: `Step through and watch **stdout** grow. Notice what each function adds on its own (spaces, newlines) and what you must add yourself. The trace matches the real program's output exactly.`,
  },
  internals: `### How fmt formats (standard library behavior)
Each argument is passed as an interface value, which carries both the **dynamic type** and the value. \`fmt\` inspects the type (via reflection) to decide how to print it. That is why \`%v\` works for any type, and why a mismatched verb can be reported at run time as \`%!d(string=hi)\` instead of corrupting memory as C's printf might.

Before falling back to reflection, \`fmt\` checks whether the value implements \`error\` (uses \`Error()\`) or \`fmt.Stringer\` (uses \`String()\`) for verbs like \`%v\` and \`%s\` - that's how your own types will control their printed form.

### Error markers
- \`%!d(string=hi)\` - wrong verb for the type.
- \`%!d(MISSING)\` - not enough arguments.
- \`%!(EXTRA int=2)\` - too many arguments.

### go vet's printf check
\`go vet\` (run automatically by \`go test\`) statically checks calls to \`Printf\`-like functions: wrong verb types, argument counts, \`Println\` calls containing \`%\` directives, and (since Go 1.24) a non-constant format string with no other arguments.

### Comments (spec)
Comments don't nest. A doc comment is an ordinary comment placed immediately before a top-level declaration, with no blank line in between. Convention: it is a full sentence starting with the declared name - \`// Greet returns ...\`. A package comment starts \`// Package name ...\`.`,
  deepDive: `### Choosing a verb
- \`%v\` default format; \`%+v\` adds struct field names; \`%#v\` Go-syntax representation; \`%T\` type.
- \`%d\` integer, \`%b\` binary, \`%o\` octal, \`%x\`/\`%X\` hex, \`%c\` character for a rune, \`%U\` Unicode code point.
- \`%f\` decimal, \`%e\` scientific, \`%g\` shortest of the two.
- \`%s\` string, \`%q\` double-quoted and escaped string.
- \`%t\` bool, \`%p\` pointer, \`%%\` a literal percent sign.
- Width and precision: \`%8.2f\`; \`-\` left-aligns; \`0\` zero-pads; \`*\` takes the width from an argument: \`Printf("%*d", 5, 42)\`.
- Explicit argument indexes: \`Printf("%[1]d %[1]x", 255)\` prints \`255 ff\`.

### Doc comment syntax (Go 1.19+)
Doc comments support paragraphs, \`# Headings\`, lists, indented code blocks and \`[Name]\` links to identifiers. \`gofmt\` reformats them to the canonical style.`,
  example: { code, runnable: true, expectedOutput: out.join('').trimEnd() },
  walkthrough: [
    { lines: [5, 5], text: `A tiny struct type so we can see how \`fmt\` prints composite values.` },
    { lines: [11, 12], text: `\`Print\` vs \`Println\`: Print only inserts a space between two **non-string** operands; Println always separates with spaces and adds a newline.` },
    { lines: [13, 13], text: `\`Printf\`: the format string is a template; arguments fill the verbs left to right.` },
    { lines: [14, 14], text: `\`%v\`, \`%+v\`, \`%#v\` and \`%T\` - the four most useful debugging verbs. \`%+v\` is the go-to for printing structs in logs.` },
    { lines: [15, 15], text: `Width/precision/flags: \`%6.2f\` → \`  3.14\`, \`%-5d\` → \`42   \`, \`%x\` → \`ff\`; \`%q\` → \`"Ada"\`.` },
    { lines: [17, 18], text: `\`Sprintf\` builds a string. Use it to construct messages, keys, or file names without printing.` },
  ],
  mistakes: [
    {
      title: 'Format verbs in Println',
      wrong: `fmt.Println("total: %d", n)`,
      right: `fmt.Printf("total: %d\\n", n)`,
      explanation: `Println does not interpret verbs; it prints \`total: %d 3\`. \`go vet\` reports \`fmt.Println call has possible Printf formatting directive %d\`.`,
    },
    {
      title: 'Forgetting the newline in Printf',
      wrong: `fmt.Printf("a=%d", a)
fmt.Printf("b=%d", b)`,
      right: `fmt.Printf("a=%d\\n", a)
fmt.Printf("b=%d\\n", b)`,
      explanation: `Printf adds nothing on its own; the output runs together as \`a=1b=2\`.`,
    },
    {
      title: 'Using data as the format string',
      wrong: `msg := "100% done"
fmt.Printf(msg)`,
      right: `fmt.Print(msg)   // or fmt.Printf("%s", msg)`,
      explanation: `\`% d\` is parsed as a verb (\`%d\` with the space flag), so this prints \`100%!d(MISSING)one\`. \`go vet\` reports \`non-constant format string in call to fmt.Printf\`. Never pass user data as a format string.`,
    },
    {
      title: 'Mismatched verb or argument count',
      wrong: `fmt.Printf("%d %d\\n", 1)
fmt.Printf("%d\\n", "hi")`,
      explanation: `These compile, but print \`1 %!d(MISSING)\` and \`%!d(string=hi)\`. \`go vet\` catches both: \`fmt.Printf format %d reads arg #2, but call has 1 arg\` and \`fmt.Printf format %d has arg "hi" of wrong type string\`.`,
    },
  ],
  bestPractices: [
    `Use \`Println\` for quick output, \`Printf\` when you need layout, \`Sprintf\` to build strings, \`Fprintln(os.Stderr, ...)\` for errors.`,
    `Reach for \`%v\`/\`%+v\` when debugging and \`%q\` when whitespace or empty strings matter.`,
    `Run \`go vet\` - it turns most printf mistakes into build-time findings.`,
    `Write doc comments as full sentences beginning with the identifier's name.`,
    `Comment *why*, not *what*; well-named code already says what.`,
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print? (Mind the spaces.)',
      code: `package main

import "fmt"

func main() {
	fmt.Print("x", 1, 2, "y", "\\n")
	fmt.Println("x", 1, 2, "y")
}
`,
      answer: `x1 2y
x 1 2 y`,
      explanation: `\`Print\` adds a space only between two operands that are both non-strings (1 and 2). \`Println\` always separates operands with spaces.`,
    },
    {
      kind: 'mcq',
      prompt: 'Given `type user struct{ Name string; Age int }` and `u := user{"Bo", 30}`, what does `fmt.Printf("%+v", u)` print?',
      options: ['{Bo 30}', '{Name:Bo Age:30}', 'main.user{Name:"Bo", Age:30}', 'user'],
      answer: 1,
      explanation: `\`%v\` → \`{Bo 30}\`, \`%+v\` adds field names → \`{Name:Bo Age:30}\`, \`%#v\` gives Go syntax → \`main.user{Name:"Bo", Age:30}\`.`,
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

func main() {
	fmt.Printf("[%5s][%-5s][%05.1f]\\n", "go", "go", 3.14159)
	fmt.Printf("%[1]d %[1]x %[1]b\\n", 10)
}
`,
      answer: `[   go][go   ][003.1]
10 a 1010`,
      explanation: `Width 5 right-aligns by default; \`-\` left-aligns; \`0\` zero-pads numbers, and \`.1\` keeps one decimal. \`%[1]\` reuses the first argument in decimal, hex and binary.`,
    },
    {
      kind: 'findbug',
      prompt: '`go vet` flags one line. Which?',
      code: `package main

import "fmt"

func main() {
	n := 3
	fmt.Printf("n=%d\\n", n)
	fmt.Println("n=%d", n)
	fmt.Println("n =", n)
}
`,
      bugLines: [8],
      explanation: `Println doesn't process verbs; it prints \`n=%d 3\`. vet: \`fmt.Println call has possible Printf formatting directive %d\`.`,
    },
    {
      kind: 'mcq',
      prompt: 'Which comment will `go doc` show as the documentation of `Area`?',
      code: `// Geometry helpers.

// Area returns the area of a w×h rectangle.
func Area(w, h float64) float64 { return w * h }`,
      options: ['"Geometry helpers."', '"Area returns the area of a w×h rectangle."', 'Both, joined together', 'Neither - doc comments need /** */'],
      answer: 1,
      explanation: `A doc comment is the comment immediately preceding the declaration with no blank line between. The first comment is separated by a blank line, so it's not attached.`,
    },
  ],
  exercises: [
    {
      id: 'l1-first-fmt-ex1',
      title: 'Format a receipt',
      kind: 'complete',
      difficulty: 'easy',
      prompt: `Print the receipt as an aligned table using \`Printf\` verbs with widths:

- ITEM column: left-aligned, width 12
- QTY column: right-aligned, width 3
- SUBTOTAL column: right-aligned, width 8, two decimals
- The TOTAL line: \`TOTAL\` left-aligned in width 16, then the total like the subtotals.

Columns are separated by one space. Match the expected output exactly.`,
      starter: `package main

import "fmt"

type item struct {
	name  string
	qty   int
	price float64
}

func main() {
	items := []item{{"coffee", 2, 3.5}, {"bagel", 1, 2.25}, {"orange juice", 3, 4}}
	total := 0.0
	// TODO: print the header with Printf
	fmt.Println("ITEM", "QTY", "SUBTOTAL")
	for _, it := range items {
		sub := float64(it.qty) * it.price
		total += sub
		// TODO: use Printf with widths
		fmt.Println(it.name, it.qty, sub)
	}
	fmt.Println("TOTAL", total)
}
`,
      solution: `package main

import "fmt"

type item struct {
	name  string
	qty   int
	price float64
}

func main() {
	items := []item{{"coffee", 2, 3.5}, {"bagel", 1, 2.25}, {"orange juice", 3, 4}}
	total := 0.0
	fmt.Printf("%-12s %3s %8s\\n", "ITEM", "QTY", "SUBTOTAL")
	for _, it := range items {
		sub := float64(it.qty) * it.price
		total += sub
		fmt.Printf("%-12s %3d %8.2f\\n", it.name, it.qty, sub)
	}
	fmt.Printf("%-16s %8.2f\\n", "TOTAL", total)
}
`,
      hints: [
        '`%-12s` left-aligns a string in 12 columns; `%3d` right-aligns an int in 3.',
        '`%8.2f` prints a float right-aligned in 8 columns with 2 decimals. The header uses `%3s` and `%8s` so it lines up.',
        'TOTAL spans the first two columns: 12 + 1 + 3 = 16, so use `%-16s %8.2f\\n`.',
      ],
      check: { type: 'output', expected: `ITEM         QTY SUBTOTAL
coffee         2     7.00
bagel          1     2.25
orange juice   3    12.00
TOTAL               21.25` },
      expectedOutputDescription: 'A five-line receipt with right-aligned numbers.',
    },
  ],
  summary: [
    'Print / Println / Printf to stdout; Sprint* return a string; Fprint* write to any io.Writer (e.g. os.Stderr).',
    'Println separates with spaces and adds a newline; Print only spaces non-string neighbors; Printf adds nothing you did not write.',
    'Key verbs: %v %+v %#v %T, %d %x, %f with width.precision, %s %q, %t; flags - (left) and 0 (zero-pad).',
    'Wrong verbs and counts show up as %!d(...) markers at run time - go vet catches them at build time.',
    'Doc comments are plain // comments directly above a declaration, starting with its name.',
  ],
  furtherReading: [
    { title: 'Package fmt', url: 'https://pkg.go.dev/fmt', kind: 'package', note: 'The full list of verbs and flags.' },
    { title: 'Go by Example: String Formatting', url: 'https://gobyexample.com/string-formatting', kind: 'tutorial' },
    { title: 'Go Doc Comments', url: 'https://go.dev/doc/comment', kind: 'official' },
    { title: 'Effective Go: Printing', url: 'https://go.dev/doc/effective_go#printing', kind: 'official' },
  ],
  thinking: {
    model: '`fmt` is a grid: the prefix picks *where* text goes (stdout, a string, any `io.Writer`), the suffix picks *how* it is laid out (raw, spaced with a newline, or a format string). Pick a row and a column, and remember that a format string is a contract between the verbs and the arguments.',
    questions: [
      'Where should this text go: the terminal, a string, a file or `os.Stderr`?',
      'Do I need precise layout (Printf) or just values (Println)?',
      'Does every verb have a matching argument of a compatible type?',
      'Could this format string ever come from user data?',
    ],
    approach: [
      'Pick the destination first (none, `S`, `F`).',
      'Pick the layout (Print, Println, Printf).',
      'Start with `%v`; reach for `%+v`, `%#v` or `%T` when debugging an unknown value.',
      'Run `go vet` to catch verb and argument mismatches before they become `%!d(...)` in your output.',
    ],
    rulesOfThumb: [
      'Never pass data as the format string; use `Printf("%s", msg)` or `Print(msg)`.',
      'Printf adds nothing you did not write, including the newline.',
      'Write diagnostics to `os.Stderr` with `Fprintln` so they do not mix with program output.',
      'Doc comments start with the name they document; `go doc` and pkg.go.dev rely on it.',
    ],
    misconceptions: [
      {
        myth: 'A wrong format verb crashes the program or prints garbage memory.',
        reality: 'fmt is type-aware: it prints a visible marker like `%!d(string=hi)` and keeps going.',
      },
    ],
    models: ['predict-then-check', 'boundaries-and-contracts'],
  },
}
