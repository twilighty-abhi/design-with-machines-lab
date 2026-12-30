import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

const stackStarter = `package main

import "fmt"

type Stack struct {
	items []int
}

func NewStack() *Stack {
	return &Stack{}
}

func (s *Stack) Push(v int) {
	s.items = append(s.items, v)
}

func (s *Stack) Pop() (int, bool) {
	// TODO: remove and return the top item; report false when empty.
	return 0, false
}

func main() {
	s := NewStack()
	s.Push(1)
	s.Push(2)
	fmt.Println(s.Pop())
}`

const stackSolution = `package main

import "fmt"

// Stack is a last-in, first-out stack of ints.
// The zero value is an empty stack ready to use.
type Stack struct {
	items []int
}

// NewStack returns an empty stack.
func NewStack() *Stack {
	return &Stack{}
}

// Push adds v to the top of the stack.
func (s *Stack) Push(v int) {
	s.items = append(s.items, v)
}

// Pop removes and returns the top item.
// It reports false if the stack is empty.
func (s *Stack) Pop() (int, bool) {
	if len(s.items) == 0 {
		return 0, false
	}
	v := s.items[len(s.items)-1]
	s.items = s.items[:len(s.items)-1]
	return v, true
}

func main() {
	s := NewStack()
	s.Push(1)
	s.Push(2)
	fmt.Println(s.Pop())
}`

export const lesson: Lesson = {
  id: 'l3-stdlib-reading-docs',
  moduleId: 'l3-m04-stdlib-tour',
  title: 'Reading Go documentation',
  minutes: 10,
  glossary: ['go-doc', 'doc-comment', 'exported-identifier', 'example-test'],
  objectives: [
    'Look up packages, symbols and methods from the terminal with go doc',
    'Use go doc -ex (Go 1.27) to find and print executable examples, and -src, -short, -all',
    'Read docs for a specific dependency version with go doc pkg@version (Go 1.27)',
    'Navigate pkg.go.dev and write doc comments that both tools render well',
  ],
  skills: ['fundamentals'],
  intro: md(
    "Go documentation is generated from the source: the comment directly above a declaration **is** its documentation. There is no separate doc format to keep in sync, and the same text shows up in your editor, in `go doc` on the terminal, and on pkg.go.dev.",
    "That makes reading docs fast and reliable, and it makes **writing** them cheap. Two tools cover nearly everything: `go doc` for quick, offline answers while you code, and pkg.go.dev for browsing, versions and the list of importers. Go 1.27 made `go doc` noticeably better: `-ex` lists executable examples and `pkg@version` reads docs for any published version without changing your `go.mod`.",
  ),
  analogy: md(
    "Doc comments are labels printed on the parts themselves rather than a manual kept in a drawer: whoever holds the part can read the label. `go doc` is a magnifying glass you carry; pkg.go.dev is the catalog that collects every label for every version, with worked examples you can run.",
  ),
  internals: md(
    "### go doc, by example (recorded with Go 1.27.5)",
    fence(`$ go doc strings.Cut
package strings // import "strings"

func Cut(s, sep string) (before, after string, found bool)
    Cut slices s around the first instance of sep, returning the text before and
    after sep. The found result reports whether sep appears in s. If sep does
    not appear in s, cut returns s, "", false.

$ go doc -ex strings.Cut          # Go 1.27: list examples for the symbol
...
    func ExampleCut()

$ go doc strings.ExampleCut       # Go 1.27: print an example's source and output
package main

import (
	"fmt"
	"strings"
)

func main() {
	show := func(s, sep string) {
		before, after, found := strings.Cut(s, sep)
		fmt.Printf("Cut(%q, %q) = %q, %q, %v\\n", s, sep, before, after, found)
	}
	show("Gopher", "Go")
	...
}

Output:
Cut("Gopher", "Go") = "", "pher", true
...`, 'text'),
    "Argument forms: `go doc json` (package by suffix), `go doc json.Decoder` (type plus its constructors and method list), `go doc json.Decoder.Decode` (one method). Lower-case letters match either case, so `go doc json.decoder.decode` works too. With no arguments, `go doc` documents the package in the current directory.",
    "Useful flags: `-short` (one line per symbol), `-all` (the whole package), `-src` (the declaration's source, including unexported details), `-u` (include unexported symbols), `-cmd` (show exported symbols of a `package main`, which are otherwise hidden), `-http` (serve HTML docs locally).",
    "### Any version, without touching go.mod (Go 1.27)",
    fence(`$ go doc golang.org/x/text/language@v0.14.0 Parse
package language // import "golang.org/x/text/language"

func Parse(s string) (t Tag, err error)
    Parse parses the given BCP 47 string and returns a valid Tag.
    ...`, 'text'),
    "Use the two-argument form for a symbol: the version belongs to the package path, so `language@v0.14.0.Parse` is read as a (bad) version string. This form downloads the module into the cache, so it needs the module proxy.",
    "### What makes a doc comment (spec of the tools, not the language)",
    "The language spec ignores comments; the convention is defined by `go/doc` and the [Go Doc Comments](https://go.dev/doc/comment) guide: a comment immediately before a top-level declaration, with no blank line, documents it. It should be a full sentence starting with the name being declared. The first sentence is the **synopsis** shown in package listings. `go/doc` groups a function that returns a type `T` (or `*T`) under `T` as a constructor, which is why `go doc json.Decoder` shows `NewDecoder`.",
    "### pkg.go.dev",
    "pkg.go.dev renders the same comments for every published version, with a version picker, the module's license, the **Imported by** count, runnable examples (the playground runs them), and source links. Look at the import count and the last published version as quick health signals before adding a dependency.",
  ),
  deepDive: md(
    "### Examples are tests",
    "An example is a function named `Example`, `ExampleF`, `ExampleT` or `ExampleT_M` in a `_test.go` file. `go test` runs it and compares stdout to its `// Output:` comment, so documented examples can't silently rot. Recorded on a tiny module:",
    fence(`// example_test.go
package temperature_test

func ExampleCelsius_Fahrenheit() {
	fmt.Println(temperature.Celsius(100).Fahrenheit())
	// Output: 212
}`),
    fence(`$ go test
PASS
$ go doc -ex Celsius
package temperature // import "example.com/temperature"

type Celsius float64
    Celsius is a temperature in degrees Celsius.

func (c Celsius) Fahrenheit() float64
    func ExampleCelsius_Fahrenheit()`, 'text'),
    "### Doc comment syntax",
    "Since Go 1.19, doc comments support headings (`# Heading`), lists, code blocks (indented lines), links (`[text]: https://...`) and doc links to other symbols (`[io.Reader]`, `[Buffer.Write]`). `gofmt` reformats doc comments to the canonical form.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"go/ast"
	"go/doc"
	"go/parser"
	"go/token"
)

const src = \`// Package temperature converts between temperature scales.
package temperature

// Celsius is a temperature in degrees Celsius.
type Celsius float64

// Fahrenheit converts c to degrees Fahrenheit.
func (c Celsius) Fahrenheit() float64 { return float64(c)*9/5 + 32 }

// Parse reads a value such as "21.5C".
func Parse(s string) (Celsius, error) { return 0, nil }

func helper() {}
\`

const exampleSrc = \`package temperature_test

func ExampleCelsius_Fahrenheit() {
	fmt.Println(temperature.Celsius(100).Fahrenheit())
	// Output: 212
}
\`

func main() {
	fset := token.NewFileSet()
	f1, err := parser.ParseFile(fset, "temperature.go", src, parser.ParseComments)
	if err != nil {
		panic(err)
	}
	f2, err := parser.ParseFile(fset, "example_test.go", exampleSrc, parser.ParseComments)
	if err != nil {
		panic(err)
	}
	pkg, err := doc.NewFromFiles(fset, []*ast.File{f1, f2}, "example.com/temperature")
	if err != nil {
		panic(err)
	}

	fmt.Println("package", pkg.Name, "-", pkg.Synopsis(pkg.Doc))
	for _, fn := range pkg.Funcs {
		fmt.Println("func", fn.Name, "-", pkg.Synopsis(fn.Doc))
	}
	for _, t := range pkg.Types {
		fmt.Println("type", t.Name, "-", pkg.Synopsis(t.Doc))
		for _, fn := range t.Funcs {
			fmt.Println("  constructor", fn.Name, "-", pkg.Synopsis(fn.Doc))
		}
		for _, m := range t.Methods {
			fmt.Println("  method", m.Name, "-", pkg.Synopsis(m.Doc))
			for _, ex := range m.Examples {
				fmt.Printf("    example %q output %q\\n", ex.Suffix, ex.Output)
			}
		}
	}
}`,
    expectedOutput: `package temperature - Package temperature converts between temperature scales.
type Celsius - Celsius is a temperature in degrees Celsius.
  constructor Parse - Parse reads a value such as "21.5C".
  method Fahrenheit - Fahrenheit converts c to degrees Fahrenheit.
    example "" output "212\\n"`,
  },
  walkthrough: [
    { lines: [11, 24], text: "A package source with doc comments on the package, a type, a method and a function, plus an unexported `helper` with none. This is exactly what `go doc` reads." },
    { lines: [26, 32], text: "An example file. The name `ExampleCelsius_Fahrenheit` attaches it to method `Fahrenheit` of type `Celsius`; the `// Output:` comment is what `go test` checks." },
    { lines: [34, 47], text: "`go/parser` with `ParseComments` keeps the comments, and `doc.NewFromFiles` builds the same model `go doc` and pkg.go.dev use, attaching examples from `_test.go` files." },
    { lines: [49, 52], text: "`pkg.Funcs` is empty: `Parse` returns a `Celsius`, so `go/doc` files it under that type as a constructor. `helper` is unexported and omitted." },
    { lines: [53, 64], text: "`Synopsis` extracts the first sentence, which is what package listings show. The example's recorded output is `\"212\\n\"`." },
  ],
  mistakes: [
    {
      title: 'A blank line between the comment and the declaration',
      wrong: `// Parse reads a value such as "21.5C".

func Parse(s string) (Celsius, error)`,
      right: `// Parse reads a value such as "21.5C".
func Parse(s string) (Celsius, error)`,
      explanation: "A doc comment must sit **immediately** above the declaration. With a blank line it is just a floating comment, and `go doc Parse` shows the signature with no text.",
    },
    {
      title: 'Doc comments that do not start with the name',
      wrong: `// This function returns an empty stack.
func NewStack() *Stack`,
      right: `// NewStack returns an empty stack.
func NewStack() *Stack`,
      explanation: "The first sentence becomes the synopsis in listings and search results, where it is read next to the name. Starting with the name reads naturally there and makes `grep '// NewStack'` work. Linters such as staticcheck and revive flag this.",
    },
    {
      title: 'Putting the version on the symbol in go doc pkg@version',
      wrong: `$ go doc golang.org/x/text/language@v0.14.0.Parse`,
      right: `$ go doc golang.org/x/text/language@v0.14.0 Parse`,
      explanation: md(
        "Everything after `@` up to the end of the argument is taken as the version (recorded):",
        fence(`doc: golang.org/x/text/language@v0.14.0.Parse: golang.org/x/text/language@v0.14.0.Parse: invalid version: unknown revision v0.14.0.Parse`, 'text'),
      ),
    },
    {
      title: 'Expecting go doc to summarize a package main',
      wrong: `$ go doc        # in a package main directory
$                # (recorded: prints nothing)`,
      right: `$ go doc -cmd
package main // import "play"

type Stack struct{ ... }
    func NewStack() *Stack`,
      explanation: "For commands, `go doc` elides exported symbols from the package summary, since a `package main` is not meant to be imported. Add `-cmd` (recorded output above), or ask for a symbol directly (`go doc Stack`).",
    },
  ],
  bestPractices: [
    "Keep `go doc` in your loop: check the exact signature and documented edge cases before guessing.",
    "Read the package overview and the examples first; they show the intended usage better than the symbol list.",
    "Document every exported identifier with a sentence that starts with its name; the first sentence should stand alone.",
    "Write `ExampleXxx` functions with `// Output:` for the main use cases; they are docs that `go test` keeps honest.",
    "Use `go doc pkg@version` (Go 1.27) to compare APIs before upgrading a dependency.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which command prints the source and expected output of the `strings.Cut` example in Go 1.27?',
      options: ['go doc -src strings.Cut', 'go doc strings.ExampleCut', 'go test -run ExampleCut strings', 'go doc -all strings'],
      answer: 1,
      explanation: "Since Go 1.27, passing an example's name prints its code and `Output`. `go doc -ex strings.Cut` lists which examples exist; `-src` prints the function's own source.",
    },
    {
      kind: 'findbug',
      prompt: '`go doc Area` prints the signature but no description. Click the line that causes it.',
      code: `package shapes

// Rect is an axis-aligned rectangle.
type Rect struct{ W, H float64 }

// Area returns the rectangle's area.

func (r Rect) Area() float64 {
	return r.W * r.H
}`,
      bugLines: [7],
      explanation: "The blank line detaches the comment from the method. Doc comments must directly precede the declaration.",
    },
    {
      kind: 'predict',
      prompt: '`Synopsis` returns the first sentence of a doc comment. What does this print?',
      code: `package main

import (
	"fmt"
	"go/doc"
)

func main() {
	var p doc.Package
	fmt.Println(p.Synopsis("Cut slices s around sep. It returns found."))
	fmt.Println(p.Synopsis("Copyright 2026 Example Inc. All rights reserved."))
}`,
      answer: `Cut slices s around sep.`,
      explanation: "The first call returns the first sentence. The second returns an empty string: `go/doc` deliberately drops synopses that start with \"Copyright\" (and similar boilerplate), which is why license headers belong **above** a blank line before `package`, not in the package comment.",
    },
    {
      kind: 'mcq',
      prompt: 'Where does `go doc json.Decoder` list `NewDecoder`?',
      options: [
        'Nowhere; constructors are not documented',
        'Under the Decoder type, because it returns *Decoder',
        'Only with -all',
        'In a separate FUNCTIONS section of the json package',
      ],
      answer: 1,
      explanation: "`go/doc` associates functions that return `T` or `*T` with type `T`, so the type's page shows how to create one.",
    },
  ],
  exercises: [
    {
      id: 'l3-stdlib-reading-docs-ex1',
      title: 'Document a Stack so go doc can explain it',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Finish `Pop` (remove and return the top item; return `0, false` on an empty stack), and add doc comments to `Stack`, `NewStack`, `Push` and `Pop`.",
        "The test parses your `main.go` with `go/doc`, the same model `go doc` uses, and checks that each exported type, function and method has a doc comment directly above it that starts with its name (or with \"A\"/\"An\").",
      ),
      starter: stackStarter,
      solution: stackSolution,
      hints: [
        "A doc comment is a `//` comment on the line(s) immediately above the declaration, with no blank line in between.",
        "Start each with the identifier: `// Pop removes and returns ...`. Mention the empty-stack behavior; that is exactly what callers look up.",
        "For `Pop`, check `len(s.items) == 0`, then take `s.items[len(s.items)-1]` and shrink the slice with `s.items[:len(s.items)-1]`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"go/ast"
	"go/doc"
	"go/parser"
	"go/token"
	"strings"
	"testing"
)

func checkDoc(t *testing.T, kind, name, text string) {
	t.Helper()
	if text == "" {
		t.Errorf("%s %s has no doc comment", kind, name)
		return
	}
	if first, _, _ := strings.Cut(text, " "); first != name && first != "A" && first != "An" {
		t.Errorf("doc comment of %s %s should start with %q (or A/An), got %q", kind, name, name, strings.TrimSpace(text))
	}
}

func TestDocComments(t *testing.T) {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "main.go", nil, parser.ParseComments)
	if err != nil {
		t.Fatal(err)
	}
	pkg, err := doc.NewFromFiles(fset, []*ast.File{f}, "play")
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]bool{}
	for _, typ := range pkg.Types {
		found[typ.Name] = true
		checkDoc(t, "type", typ.Name, typ.Doc)
		for _, fn := range typ.Funcs {
			found[fn.Name] = true
			checkDoc(t, "func", fn.Name, fn.Doc)
		}
		for _, m := range typ.Methods {
			found[typ.Name+"."+m.Name] = true
			checkDoc(t, "method", m.Name, m.Doc)
		}
	}
	for _, fn := range pkg.Funcs {
		if fn.Name != "main" {
			checkDoc(t, "func", fn.Name, fn.Doc)
		}
	}
	for _, want := range []string{"Stack", "NewStack", "Stack.Push", "Stack.Pop"} {
		if !found[want] {
			t.Errorf("missing exported %s", want)
		}
	}
}

func TestStack(t *testing.T) {
	s := NewStack()
	if _, ok := s.Pop(); ok {
		t.Fatal("Pop on empty stack returned ok = true")
	}
	s.Push(1)
	s.Push(2)
	if v, ok := s.Pop(); !ok || v != 2 {
		t.Fatalf("Pop() = %d, %v; want 2, true", v, ok)
	}
	if v, ok := s.Pop(); !ok || v != 1 {
		t.Fatalf("Pop() = %d, %v; want 1, true", v, ok)
	}
	if _, ok := s.Pop(); ok {
		t.Fatal("stack should be empty again")
	}
}`,
      },
      expectedOutputDescription: '`TestDocComments` and `TestStack` pass.',
    },
  ],
  summary: [
    'The comment directly above a declaration is its documentation; go doc, editors and pkg.go.dev all render it.',
    'go doc pkg, pkg.Sym and pkg.Type.Method answer API questions offline; -short, -all, -src, -u and -cmd adjust the view.',
    'Go 1.27 adds go doc -ex to list examples, example names to print them, and pkg@version to read any published version.',
    'Start doc comments with the name; the first sentence is the synopsis.',
    'Example functions with // Output: are documentation that go test verifies.',
  ],
  furtherReading: [
    { title: 'Go Doc Comments', url: 'https://go.dev/doc/comment', kind: 'official' },
    { title: 'go command: Show documentation for package or symbol', url: 'https://pkg.go.dev/cmd/go#hdr-Show_documentation_for_package_or_symbol', kind: 'official' },
    { title: 'Testable Examples in Go', url: 'https://go.dev/blog/examples', kind: 'blog' },
    { title: 'About pkg.go.dev', url: 'https://pkg.go.dev/about', kind: 'official' },
    { title: 'Go 1.27 release notes (go doc changes)', url: 'https://go.dev/doc/go1.27', kind: 'official' },
  ],
  thinking: {
    model: md(
      'In Go the source is the manual: the comment above a declaration is its documentation, and the signature is half the answer. Read the signature first, the prose second, and run an Example third to check your reading.',
    ),
    questions: [
      'What does the signature already tell me: does it take a context, return an error, return a concrete type or an interface?',
      'Who owns what afterwards: must I Close it, may I keep the slice it returned, is it safe for concurrent use?',
      'What do the docs say about the zero value, nil arguments and error cases?',
      'Is there an Example I can run to confirm my reading?',
      'Am I reading the docs for the version in my `go.mod`?',
    ],
    approach: [
      'Start at the package overview (`go doc pkg`) to learn its vocabulary and main types.',
      'Jump to the symbol (`go doc pkg.Sym` or `pkg.Type.Method`) and read the signature before the prose.',
      'Scan the prose for ownership, concurrency and error words: "must", "caller", "safe for concurrent use", "returns".',
      'Run or copy an Example; if behaviour still surprises you, read the source with `-src`.',
      'When you write docs, answer the same questions for your readers, starting each comment with the name.',
    ],
    rulesOfThumb: [
      'If the docs do not say a type is safe for concurrent use, assume it is not.',
      'Constructors that return a type are listed under that type in `go doc`; look there before searching the whole package.',
      'The first sentence is the synopsis shown in lists; if you cannot write it, the declaration probably does too much.',
    ],
    misconceptions: [
      {
        myth: 'Documentation is a separate artefact that drifts away from the code.',
        reality: 'Go docs are extracted from comments in the source, and Examples with `// Output:` are compiled and checked by `go test`, so the checked parts cannot drift silently.',
      },
    ],
    models: ['predict-then-check', 'explain-it-simply'],
  },
}
