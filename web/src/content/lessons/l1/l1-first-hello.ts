import type { Lesson } from '../../../types/content.ts'

const code = `package main

import "fmt"

// greet builds a greeting for name.
func greet(name string) string {
	return "Hello, " + name + "!"
}

func main() {
	msg := greet("Gopher")
	fmt.Println(msg)
	fmt.Println("len:", len(msg))
}
`

export const lesson: Lesson = {
  id: 'l1-first-hello',
  moduleId: 'l1-m3-first-program',
  title: 'Anatomy of a Go program',
  minutes: 10,
  glossary: ['package', 'package-main', 'import-path', 'gofmt', 'exported-identifier'],
  objectives: [
    'Name the parts of a Go source file: package clause, imports, top-level declarations',
    'Explain what makes a package an executable (package main + func main)',
    'Understand exported vs unexported names (capitalization)',
    'Know why the opening brace must be on the same line',
  ],
  skills: ['fundamentals'],
  intro: `Every Go source file has the same shape, always in this order:

1. A **package clause** - \`package main\`. All files in one directory belong to one package.
2. **Import declarations** - the packages this file uses, by import path.
3. **Top-level declarations** - functions, types, variables, constants - in any order.

A program is a \`package main\` that declares \`func main()\` with no parameters and no results. When \`main\` returns, the program exits - even if other goroutines are still running. There is no class wrapper, no \`static void\`, no \`if __name__ == "__main__"\`.

Two Go rules show up immediately. **Capitalization is visibility**: \`fmt.Println\` is usable from your package because it starts with an upper-case letter; lower-case names are private to their package. And **unused imports and variables are compile errors**, keeping files honest.`,
  analogy: `A Go file is like a shipping label plus contents. The package clause says which warehouse it belongs to, the imports are the list of suppliers it relies on, and the declarations are the goods. \`package main\` with \`func main\` is the one warehouse with a front door - the entry point customers walk through.`,
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Calling greet from main',
        code,
        steps: [
          { line: 10, note: 'The runtime finishes initialization and calls `main.main`. A frame for `main` is pushed; `msg` is not declared yet.', frames: [{ func: 'main', vars: [] }] },
          { line: 11, note: 'Evaluating `greet("Gopher")`: a new frame is pushed with the parameter `name` bound to a copy of the argument.', frames: [{ func: 'main', vars: [] }, { func: 'greet', vars: [{ name: 'name', type: 'string', value: '"Gopher"', changed: true }] }] },
          { line: 7, note: 'String concatenation builds a new string. `return` hands it back to the caller.', frames: [{ func: 'main', vars: [] }, { func: 'greet', vars: [{ name: 'name', type: 'string', value: '"Gopher"' }] }] },
          { line: 11, note: '`greet`\'s frame is popped. `:=` declares `msg` with the inferred type `string`.', frames: [{ func: 'main', vars: [{ name: 'msg', type: 'string', value: '"Hello, Gopher!"', changed: true }] }] },
          { line: 12, note: '`fmt.Println` writes its operand and a newline to standard output.', frames: [{ func: 'main', vars: [{ name: 'msg', type: 'string', value: '"Hello, Gopher!"' }] }], output: 'Hello, Gopher!\n' },
          { line: 13, note: '`len(msg)` is the length in **bytes** (14). Println puts a space between operands.', frames: [{ func: 'main', vars: [{ name: 'msg', type: 'string', value: '"Hello, Gopher!"' }] }], output: 'Hello, Gopher!\nlen: 14\n' },
          { line: 14, note: '`main` returns, so the program exits with status 0.', frames: [], output: 'Hello, Gopher!\nlen: 14\n' },
        ],
      },
    },
    caption: `Step through the program: each function call pushes a **frame** holding its parameters and locals, and returning pops it. Arguments are passed **by value** - \`name\` is a copy of the caller's string header (the bytes themselves are shared, since strings are immutable).`,
  },
  internals: `### What the spec requires
- Program execution: initialize the \`main\` package (and everything it imports), then call \`main.main\`. "When that function invocation returns, the program exits. It does not wait for other (non-main) goroutines to complete."
- \`func main\` must take no arguments and return no values. Use \`os.Args\` for arguments and \`os.Exit(code)\` for a non-zero exit status.
- **Exported identifiers** start with a Unicode upper-case letter; everything else is visible only inside its package.

### Semicolons
The formal grammar uses semicolons, but the **lexer inserts them automatically** after a line's final token if it is an identifier, literal, \`return\`/\`break\`/\`continue\`/\`fallthrough\`, \`++\`/\`--\`, or a closing \`)\`, \`]\`, \`}\`. That is why \`func main()\` followed by \`{\` on the next line breaks: a semicolon is inserted after \`)\`.

### gc implementation detail
The entry point of the binary is not your \`main\`: the runtime starts first (sets up the heap, the scheduler and the main goroutine), runs package initialization, then calls \`main.main\`.`,
  example: {
    code,
    runnable: true,
    expectedOutput: `Hello, Gopher!
len: 14`,
  },
  walkthrough: [
    { lines: [1, 1], text: `The **package clause**. \`main\` is special: it tells the go command to build an executable rather than a library.` },
    { lines: [3, 3], text: `Imports the standard-library package \`fmt\`. Multiple imports use a parenthesized block: \`import ( "fmt"; "os" )\` - gofmt puts each on its own line.` },
    { lines: [5, 8], text: `A function declaration: \`func name(params) results { body }\`. Types come **after** names (\`name string\`). The comment directly above is a **doc comment**, picked up by \`go doc\`. \`greet\` is lower-case, so it is unexported - fine inside one program.` },
    { lines: [10, 11], text: `\`func main()\` is the entry point. \`:=\` declares \`msg\` and infers its type from \`greet\`'s result.` },
    { lines: [12, 13], text: `\`fmt.Println\` is exported (capital P). \`len\` is a **built-in** function needing no import; on a string it returns the byte count.` },
    { lines: [14, 14], text: `Returning from \`main\` ends the program with exit status 0.` },
  ],
  mistakes: [
    {
      title: 'Opening brace on its own line',
      wrong: `func main()
{
	fmt.Println("hi")
}`,
      right: `func main() {
	fmt.Println("hi")
}`,
      explanation: `Automatic semicolon insertion puts a \`;\` after \`)\`, so the compiler sees a function without a body: \`syntax error: unexpected semicolon or newline before {\`. gofmt style isn't optional here - it's the grammar.`,
    },
    {
      title: 'Lower-case names from another package',
      wrong: `fmt.println("hi")`,
      right: `fmt.Println("hi")`,
      explanation: `Only exported (capitalized) identifiers are visible outside their package. The compiler reports \`undefined: fmt.println (but have Println)\`.`,
    },
    {
      title: 'Giving main parameters or a return value',
      wrong: `func main() int {
	return 0
}`,
      right: `func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}`,
      explanation: `\`func main must have no arguments and no return values\`. Read arguments from \`os.Args\` (or the \`flag\` package) and report failure with \`os.Exit(code)\`. A common pattern is a \`run() error\` function that \`main\` calls.`,
    },
    {
      title: 'Leaving an unused import behind',
      wrong: `import (
	"fmt"
	"os" // no longer used
)`,
      explanation: `\`"os" imported and not used\` is a compile error. Editors running \`goimports\` (via gopls) add and remove imports on save, so you rarely fix this by hand.`,
    },
  ],
  bestPractices: [
    `Let gofmt (or goimports) format every file on save; never hand-align Go code.`,
    `Keep \`main\` small: parse input, call a \`run\` function, handle the error, exit.`,
    `Write a doc comment (\`// Name does ...\`) above every exported declaration.`,
    `Export only what other packages need; start with lower-case names.`,
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What is required for the go command to build an executable?',
      options: [
        'A file named main.go',
        'A package named main that declares func main() with no parameters and no results',
        'A class with a static main method',
        'An exported function called Main',
      ],
      answer: 1,
      explanation: `File names don't matter; the package name and \`func main()\` do. Declaring \`Main\` instead leaves \`main\` undeclared and the link fails with \`function main is undeclared in the main package\`.`,
    },
    {
      kind: 'mcq',
      prompt: 'Why must `{` be on the same line as `func main()`?',
      options: [
        'It is only a gofmt style rule',
        'The lexer inserts a semicolon after `)` at the end of a line, ending the declaration',
        'Go forbids blank lines inside functions',
        'Braces are optional in Go',
      ],
      answer: 1,
      explanation: `Automatic semicolon insertion happens after a line ending in \`)\`. A brace on the next line then starts a stray block, which is a syntax error.`,
    },
    {
      kind: 'predict',
      prompt: 'What does this program print?',
      code: `package main

import "fmt"

func shout(s string) string {
	return s + "!"
}

func main() {
	fmt.Println(shout("go"), len(shout("go")))
	fmt.Println("done")
}
`,
      answer: `go! 3
done`,
      explanation: `\`shout("go")\` is \`"go!"\`, 3 bytes long. \`Println\` separates operands with a space and ends the line.`,
    },
    {
      kind: 'findbug',
      prompt: 'Which line does not compile?',
      code: `package main

import "fmt"

func main() {
	name := "Gopher"
	fmt.Println("hi,", Name)
}
`,
      bugLines: [7],
      explanation: `Identifiers are case-sensitive: \`Name\` is undefined (\`undefined: Name\`). And since \`name\` is then unused, the compiler also reports \`declared and not used: name\` on line 6.`,
    },
  ],
  exercises: [
    {
      id: 'l1-first-hello-ex1',
      title: 'Fix the broken program',
      kind: 'debug',
      difficulty: 'easy',
      prompt: `This program has **three** compile errors. Fix them so it prints:

\`\`\`text
Hello, Ada!
Hello, Linus!
\`\`\``,
      starter: `package main

import (
	"fmt"
	"strings"
)

func greet(name string) string {
	return "Hello, " + name + "!"
}

func main()
{
	fmt.println(greet("Ada"))
	fmt.Println(greet("Linus"))
}
`,
      solution: `package main

import "fmt"

func greet(name string) string {
	return "Hello, " + name + "!"
}

func main() {
	fmt.Println(greet("Ada"))
	fmt.Println(greet("Linus"))
}
`,
      hints: [
        'Where does the opening brace of a function body have to go?',
        'Go is case-sensitive, and only capitalized names are exported from a package.',
        'Is every imported package actually used?',
      ],
      check: { type: 'output', expected: `Hello, Ada!
Hello, Linus!` },
      expectedOutputDescription: 'Two greeting lines.',
    },
    {
      id: 'l1-first-hello-ex2',
      title: 'Exit with a status code',
      kind: 'complete',
      difficulty: 'easy',
      prompt: `Write a function \`run(name string) (string, error)\` that returns \`"Hello, <name>!"\`, or an error with the message \`empty name\` when \`name\` is \`""\`.

\`main\` (already written) shows the idiomatic shape: \`main\` itself has no return value, so failures go through \`os.Exit\`.`,
      starter: `package main

import (
	"errors"
	"fmt"
	"os"
)

func run(name string) (string, error) {
	// TODO
	return "", errors.New("not implemented")
}

func main() {
	msg, err := run("Gopher")
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
	fmt.Println(msg)
}
`,
      solution: `package main

import (
	"errors"
	"fmt"
	"os"
)

func run(name string) (string, error) {
	if name == "" {
		return "", errors.New("empty name")
	}
	return "Hello, " + name + "!", nil
}

func main() {
	msg, err := run("Gopher")
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
	fmt.Println(msg)
}
`,
      hints: [
        'Check `if name == ""` first and return `"", errors.New("empty name")`.',
        'On success, return the greeting and `nil`.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestRun(t *testing.T) {
	got, err := run("Gopher")
	if err != nil || got != "Hello, Gopher!" {
		t.Fatalf("run(%q) = %q, %v; want %q, nil", "Gopher", got, err, "Hello, Gopher!")
	}
	if _, err := run(""); err == nil || err.Error() != "empty name" {
		t.Fatalf("run(\\"\\") error = %v; want \\"empty name\\"", err)
	}
}
`,
      },
      expectedOutputDescription: 'Tests pass for a valid name and for the empty name.',
    },
  ],
  summary: [
    'File order: package clause, imports, then top-level declarations in any order.',
    'An executable is package main with func main() taking and returning nothing; the program ends when main returns.',
    'Upper-case first letter = exported; lower-case = package-private.',
    'Semicolons are inserted automatically, so the opening brace must stay on the same line.',
    'Unused imports and variables are compile errors; let goimports manage imports.',
  ],
  furtherReading: [
    { title: 'A Tour of Go: Packages, variables, and functions', url: 'https://go.dev/tour/basics/1', kind: 'tutorial' },
    { title: 'Go spec: Program execution', url: 'https://go.dev/ref/spec#Program_execution', kind: 'spec' },
    { title: 'Go spec: Exported identifiers', url: 'https://go.dev/ref/spec#Exported_identifiers', kind: 'spec' },
    { title: 'Effective Go: Semicolons', url: 'https://go.dev/doc/effective_go#semicolons', kind: 'official' },
    { title: 'Go by Example: Hello World', url: 'https://gobyexample.com/hello-world', kind: 'tutorial' },
  ],
  thinking: {
    model: 'A Go file is always the same three layers: who I am (`package`), what I use (`import`), what I define (top-level declarations). Read every new file in that order, and remember two quiet rules: a capital first letter means public, and a hidden semicolon ends each line.',
    questions: [
      'Which package is this file in, and is it `main`?',
      'Which names here are exported (capitalised) and which are package-private?',
      'Does every import get used?',
      'Where does execution start, and what happens when `main` returns?',
    ],
    approach: [
      'Read the package clause and decide: library or program.',
      'Scan the imports to see what the file depends on.',
      'Find `func main` (for programs) and follow the calls from there.',
      'When the compiler complains about syntax, check brace placement and unused names first.',
    ],
    rulesOfThumb: [
      'Opening braces stay on the same line; a newline before `{` gets a semicolon inserted and breaks the code.',
      'Export the minimum; start lowercase and capitalise only when another package needs it.',
      'Let `goimports` (or your editor) manage the import block so unused imports never reach the compiler.',
    ],
    misconceptions: [
      {
        myth: 'The program waits for all running work before exiting.',
        reality: 'When `main` returns, the process ends, even if other goroutines are still running.',
      },
    ],
    models: ['run-it-in-your-head', 'boundaries-and-contracts'],
  },
}
