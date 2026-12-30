import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6d.ts'

export const lesson: Lesson = {
  id: 'l6-tooling-ast',
  moduleId: 'l6-m28-custom-tooling',
  title: 'Parsing and walking Go code',
  minutes: 16,
  glossary: ['gofmt', 'analyzer'],
  objectives: [
    'Parse Go source into an AST with go/parser and map nodes back to file:line:col with go/token',
    'Walk the tree with ast.Inspect and type switches over node types',
    'Type-check a package with go/types and query the types of expressions',
    'Know which question needs syntax only and which needs type information',
  ],
  skills: ['production', 'fundamentals'],
  intro: md(
    "Go ships its own front end as ordinary packages. `go/scanner` and `go/parser` turn source text into an **abstract syntax tree** (`go/ast`), `go/token` tracks positions, `go/types` does full type checking, and `go/format` prints a tree back as gofmt-formatted code. `gofmt`, `go vet`, `gopls`, `stringer` and countless linters are built on them.",
    "Because the language is small and the packages are in the standard library, writing a tool that understands Go code is an afternoon's work, not a compiler project. This lesson covers the two layers every tool uses: **syntax** (what the code looks like) and **types** (what it means).",
  ),
  analogy: md(
    "Parsing is diagramming a sentence: subject, verb, object, regardless of meaning. \"The bank closed\" diagrams the same whether it's a riverbank or a financial bank. Type checking is reading it in context: it resolves *which* bank, i.e. which declaration each identifier refers to and what type every expression has.",
  ),
  internals: md(
    "### The pieces",
    "- **`token.FileSet`** records every file's position base. Nodes store compact `token.Pos` integers; `fset.Position(pos)` turns one into `file:line:col`. Always use one FileSet per set of files you parse together.\n- **`parser.ParseFile(fset, filename, src, mode)`** returns an `*ast.File`. `src` can be a `string`, `[]byte` or `io.Reader`; if it's nil the file is read from disk. Useful modes: `parser.ParseComments` (keep comments, needed for directives and doc comments), `parser.SkipObjectResolution` (faster; the old `ast.Object` resolution is deprecated in favor of `go/types`). `parser.ParseExpr` parses a single expression.\n- **`go/ast`** defines node types: declarations (`*ast.FuncDecl`, `*ast.GenDecl`), statements (`*ast.IfStmt`, `*ast.RangeStmt`), expressions (`*ast.CallExpr`, `*ast.SelectorExpr`, `*ast.Ident`). `ast.Inspect(node, f)` walks depth first, calling `f` for each node; returning false skips the children. `ast.Preorder` (Go 1.23) gives the same order as an iterator.\n- **`go/types`**: `types.Config.Check(path, fset, files, info)` type-checks one package and fills a `types.Info` with maps you request: `Types` (type of each expression), `Defs` and `Uses` (which object each identifier declares or refers to), `Selections`, `Implicits`, and so on.",
    "### What an AST looks like",
    "`ast.Print` dumps a tree. For the expression `r.W * 2` (real output, Go 1.27.5):",
    fence(`     0  *ast.BinaryExpr {
     1  .  X: *ast.SelectorExpr {
     2  .  .  X: *ast.Ident {
     3  .  .  .  NamePos: 1
     4  .  .  .  Name: "r"
     5  .  .  }
     6  .  .  Sel: *ast.Ident {
     7  .  .  .  NamePos: 3
     8  .  .  .  Name: "W"
     9  .  .  }
    10  .  }
    11  .  OpPos: 5
    12  .  Op: *
    13  .  Y: *ast.BasicLit {
    14  .  .  ValuePos: 7
    15  .  .  ValueEnd: 8
    16  .  .  Kind: INT
    17  .  .  Value: "2"
    18  .  }
    19  }`, 'text'),
    "The tree knows `r.W` is a selector, but not whether `r` is a struct, a package or a pointer. That's what types are for.",
    "### Importers",
    "Type-checking a file that imports packages needs a `types.Importer`. `importer.Default()` reads compiler export data (it may invoke `go list -export`, which builds packages), and `importer.ForCompiler(fset, \"source\", nil)` type-checks imported packages from source. Real tools use `golang.org/x/tools/go/packages`, which runs the go command to load whole module-aware package graphs with their dependencies. The runnable example avoids imports so it works anywhere.",
    "### Version note",
    "Since Go 1.27 the `gotypesalias` GODEBUG setting is gone: `go/types` always represents alias declarations as `*types.Alias` nodes. Tools that switch on type kinds should call `types.Unalias(t)` before inspecting a type that might be an alias.",
  ),
  deepDive: md(
    "### Syntax-only or typed?",
    "Many useful checks need only the AST: \"every exported function has a doc comment\", \"no `fmt.Println` in this package\" (approximately; a local variable could be named `fmt`), \"list all `//go:generate` lines\". Anything about *meaning* needs types: \"this call's argument implements `error`\", \"this `==` compares two interface values\", \"this method shadows an embedded one\". When in doubt, use types; guessing from names produces false positives.",
    "### Resolving an identifier with go/types",
    fence(`info := &types.Info{
	Uses: map[*ast.Ident]types.Object{},
}
// ...conf.Check(...)

ast.Inspect(f, func(n ast.Node) bool {
	call, ok := n.(*ast.CallExpr)
	if !ok {
		return true
	}
	sel, ok := call.Fun.(*ast.SelectorExpr)
	if !ok {
		return true
	}
	if fn, ok := info.Uses[sel.Sel].(*types.Func); ok && fn.Pkg() != nil &&
		fn.Pkg().Path() == "fmt" && fn.Name() == "Println" {
		fmt.Println("real fmt.Println at", fset.Position(call.Pos()))
	}
	return true
})`),
    "### Changing code",
    "You can modify an AST and print it with `go/format.Node` or `go/printer`, but comments are attached by position and easily end up in the wrong place. Production rewriting tools instead compute **text edits** (byte ranges plus replacement text) from AST positions and apply those to the original source, which is how analyzers' suggested fixes work.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"go/types"
)

const src = \`package shapes

type Rect struct{ W, H float64 }

func (r Rect) Area() float64 { return r.W * r.H }

func Total(rs []Rect) (sum float64) {
	for _, r := range rs {
		sum += r.Area()
	}
	return
}
\`

func main() {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "shapes.go", src, parser.ParseComments)
	if err != nil {
		fmt.Println(err)
		return
	}

	// 1. Syntax: walk the tree and report declarations and calls.
	ast.Inspect(f, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.FuncDecl:
			name := n.Name.Name
			if n.Recv != nil {
				name = "(method) " + name
			}
			fmt.Printf("%s: func %s\\n", fset.Position(n.Pos()), name)
		case *ast.CallExpr:
			fmt.Printf("%s: call %s\\n", fset.Position(n.Pos()), types.ExprString(n.Fun))
		}
		return true
	})

	// 2. Semantics: type-check and ask for the type of each expression.
	info := &types.Info{Types: map[ast.Expr]types.TypeAndValue{}}
	conf := types.Config{}
	pkg, err := conf.Check("shapes", fset, []*ast.File{f}, info)
	if err != nil {
		fmt.Println(err)
		return
	}
	ast.Inspect(f, func(n ast.Node) bool {
		if sel, ok := n.(*ast.SelectorExpr); ok {
			fmt.Printf("%-8s has type %s\\n", types.ExprString(sel), info.Types[sel].Type)
		}
		return true
	})
	fmt.Println("scope:", pkg.Scope().Names())
}`,
    expectedOutput: `shapes.go:5:1: func (method) Area
shapes.go:7:1: func Total
shapes.go:9:10: call r.Area
r.W      has type float64
r.H      has type float64
r.Area   has type func() float64
scope: [Rect Total]`,
  },
  walkthrough: [
    { lines: [10, 23], text: "The input is ordinary Go source in a string. Tools usually read files, but `ParseFile` accepts the source directly, which is handy for tests." },
    { lines: [26, 31], text: "`ParseFile` builds the AST and registers `shapes.go` in the `FileSet`. A syntax error would come back as an `error` with positions (a `scanner.ErrorList`)." },
    { lines: [33, 46], text: "`ast.Inspect` visits every node. The type switch picks out function declarations (`Recv != nil` means a method) and calls. `types.ExprString` prints an expression back as source text; `fset.Position` gives `file:line:col`." },
    { lines: [48, 55], text: "`conf.Check` type-checks the package. We request only the `Types` map. No `Importer` is configured, which is fine because the source imports nothing." },
    { lines: [56, 61], text: "Now each selector has a type. `r.W` is a `float64` field, and `r.Area` is a method value of type `func() float64`. The AST alone couldn't tell you either." },
    { lines: [62, 62], text: "The package scope holds the top-level names. Methods aren't in it; they belong to `Rect`'s method set." },
  ],
  mistakes: [
    {
      title: 'Matching on names instead of resolved objects',
      wrong: `if sel, ok := call.Fun.(*ast.SelectorExpr); ok {
	if x, ok := sel.X.(*ast.Ident); ok && x.Name == "fmt" {
		report(call) // also matches a variable named fmt, or an import renamed to fmt
	}
}`,
      right: `obj := info.Uses[sel.Sel]
if fn, ok := obj.(*types.Func); ok && fn.Pkg() != nil && fn.Pkg().Path() == "fmt" {
	report(call)
}`,
      explanation: "Identifiers are just names until type checking resolves them. An import can be renamed (`import f \"fmt\"`) and a local variable can shadow a package. Use `types.Info.Uses` to find what an identifier really refers to.",
    },
    {
      title: 'Using a separate FileSet per file, or none',
      wrong: `f1, _ := parser.ParseFile(token.NewFileSet(), "a.go", srcA, 0)
f2, _ := parser.ParseFile(token.NewFileSet(), "b.go", srcB, 0)
conf.Check("p", token.NewFileSet(), []*ast.File{f1, f2}, info)`,
      right: `fset := token.NewFileSet()
f1, _ := parser.ParseFile(fset, "a.go", srcA, 0)
f2, _ := parser.ParseFile(fset, "b.go", srcB, 0)
conf.Check("p", fset, []*ast.File{f1, f2}, info)`,
      explanation: "A `token.Pos` is only meaningful relative to the FileSet that created it. Mixing FileSets gives wrong or meaningless positions in every error and diagnostic.",
    },
    {
      title: 'Dropping comments when you need them',
      wrong: `f, _ := parser.ParseFile(fset, "x.go", src, 0)
ast.IsGenerated(f)     // always false: no comments were kept
f.Doc                  // nil`,
      right: `f, _ := parser.ParseFile(fset, "x.go", src, parser.ParseComments)`,
      explanation: "Comments, including doc comments, `//go:` directives and the \"Code generated … DO NOT EDIT.\" marker, are only kept with `parser.ParseComments`.",
    },
    {
      title: 'Forgetting that Inspect calls f(nil) after children',
      wrong: `ast.Inspect(f, func(n ast.Node) bool {
	fmt.Printf("%T\\n", n) // prints <nil> lines
	return true
})`,
      right: `ast.Inspect(f, func(n ast.Node) bool {
	if n == nil {
		return false
	}
	fmt.Printf("%T\\n", n)
	return true
})`,
      explanation: "`ast.Inspect` calls `f(nil)` after visiting a node's children, which lets you track depth with a stack. If you don't need that, ignore nil nodes. A type switch handles it for free, because nil matches no case.",
    },
  ],
  bestPractices: [
    "Use one `token.FileSet` for everything you parse together, and report positions with `fset.Position`.",
    "Parse with `parser.ParseComments` when comments or directives matter, and `parser.SkipObjectResolution` otherwise.",
    "Resolve identifiers through `go/types` (`Uses`, `Defs`, `Types`) rather than matching names.",
    "For multi-package tools, load code with `golang.org/x/tools/go/packages` instead of hand-wiring importers.",
    "Test tools on source strings, so tests need no files on disk.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which question can be answered from the AST alone, without go/types?',
      options: [
        'Does this call pass a value that implements `error`?',
        'Which top-level functions in this file have no doc comment?',
        'Is `x` in `x.Close()` a pointer or a value?',
        'Does this `==` compare two interface values?',
      ],
      answer: 1,
      explanation: "Doc comments are attached to `*ast.FuncDecl.Doc` (when parsed with `ParseComments`). The other questions depend on types, which only the type checker knows.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `fset.Position(n.Pos())` give you?',
      options: [
        'The byte offset of the node in memory',
        'A `token.Position` with filename, line and column for the node\'s start',
        'The node\'s depth in the tree',
        'The position of the enclosing function',
      ],
      answer: 1,
      explanation: "Nodes store compact `token.Pos` values; the FileSet translates them to filename, offset, line and column, printed as `file:line:col`.",
    },
    {
      kind: 'findbug',
      prompt: 'This check should find every `//go:generate` line in a file but never finds any. Click the faulty line.',
      code: `func directives(src string) []string {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "x.go", src, parser.SkipObjectResolution)
	if err != nil {
		return nil
	}
	var out []string
	for _, cg := range f.Comments {
		for _, c := range cg.List {
			if strings.HasPrefix(c.Text, "//go:generate ") {
				out = append(out, c.Text)
			}
		}
	}
	return out
}`,
      bugLines: [3],
      explanation: "Without `parser.ParseComments`, `f.Comments` is empty. Use `parser.ParseComments|parser.SkipObjectResolution`.",
    },
    {
      kind: 'mcq',
      prompt: 'Your tool must report calls to `(*sql.DB).Query` without the result being closed. Why does it need go/types?',
      options: [
        'Because go/parser can\'t parse method calls',
        'Because only type information tells you that the receiver of `.Query` is a `*sql.DB` and not some other type with a Query method',
        'Because go/ast has no CallExpr node',
        'It doesn\'t; matching the name "Query" is enough',
      ],
      answer: 1,
      explanation: "Many types have a `Query` method. The AST only knows the selector name; `types.Info.Selections` or `Uses` tells you which method of which type is called.",
    },
  ],
  exercises: [
    {
      id: 'l6-tooling-ast-ex1',
      title: 'List declared functions and methods',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `FuncNames(src string) ([]string, error)`. It parses `src` and returns every top-level function and method **in source order**.",
        "- A function is listed by name: `New`.\n- A method is `Type.Method` with the receiver stripped of `*` and type parameters: `func (l *List[T]) Len()` is `List.Len`, and `func (p Pair[K, V]) Key()` is `Pair.Key`.\n- Function literals are not declarations and must not appear.\n- Return the parse error if `src` doesn't parse.",
      ),
      starter: `package main

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
)

// FuncNames returns the top-level functions and methods declared in src,
// in source order. Methods are written "Type.Method", without any pointer
// or type parameters on the receiver: func (l *List[T]) Len() is "List.Len".
func FuncNames(src string) ([]string, error) {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "input.go", src, parser.SkipObjectResolution)
	if err != nil {
		return nil, err
	}
	_ = f // TODO: loop over f.Decls, keep the *ast.FuncDecl ones,
	// and build "Name" or "Recv.Name" (use recvName) for each.
	return nil, nil
}

// recvName strips *, [T] and [K, V] from a receiver type expression.
func recvName(e ast.Expr) string {
	switch t := e.(type) {
	case *ast.Ident:
		return t.Name
		// TODO: handle *ast.StarExpr (*T), *ast.IndexExpr (T[P])
		// and *ast.IndexListExpr (T[K, V]) by recursing into t.X.
	}
	return "?"
}

func main() {
	names, err := FuncNames(\`package p
func A() {}
type T struct{}
func (t *T) M() {}\`)
	fmt.Println(names, err)
}`,
      solution: `package main

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
)

// FuncNames returns the top-level functions and methods declared in src,
// in source order. Methods are written "Type.Method", without any pointer
// or type parameters on the receiver: func (l *List[T]) Len() is "List.Len".
func FuncNames(src string) ([]string, error) {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "input.go", src, parser.SkipObjectResolution)
	if err != nil {
		return nil, err
	}
	var names []string
	for _, decl := range f.Decls {
		fd, ok := decl.(*ast.FuncDecl)
		if !ok {
			continue
		}
		name := fd.Name.Name
		if fd.Recv != nil && len(fd.Recv.List) == 1 {
			name = recvName(fd.Recv.List[0].Type) + "." + name
		}
		names = append(names, name)
	}
	return names, nil
}

// recvName strips *, [T] and [K, V] from a receiver type expression.
func recvName(e ast.Expr) string {
	switch t := e.(type) {
	case *ast.StarExpr:
		return recvName(t.X)
	case *ast.IndexExpr:
		return recvName(t.X)
	case *ast.IndexListExpr:
		return recvName(t.X)
	case *ast.Ident:
		return t.Name
	}
	return "?"
}

func main() {
	names, err := FuncNames(\`package p
func A() {}
type T struct{}
func (t *T) M() {}\`)
	fmt.Println(names, err)
}`,
      hints: [
        "Top-level declarations are in `f.Decls`. Keep the ones that are `*ast.FuncDecl` (a type assertion).",
        "A method has `fd.Recv != nil`; its receiver type expression is `fd.Recv.List[0].Type`.",
        "`*T` is an `*ast.StarExpr`, `T[P]` is an `*ast.IndexExpr`, and `T[K, V]` is an `*ast.IndexListExpr`. Each has the inner expression in `.X`; recurse until you reach an `*ast.Ident`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

const input = \`package store

import "sync"

type List[T any] struct{ items []T }

func (l *List[T]) Len() int { return len(l.items) }

type Pair[K comparable, V any] struct{ k K; v V }

func (p Pair[K, V]) Key() K { return p.k }

var mu sync.Mutex

func New() *List[int] {
	helper := func() {} // a function literal, not a declaration
	helper()
	return &List[int]{}
}

type Cache struct{}

func (Cache) Get(key string) string { return "" }

func init() {}
\`

func TestFuncNames(t *testing.T) {
	got, err := FuncNames(input)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"List.Len", "Pair.Key", "New", "Cache.Get", "init"}
	if !slices.Equal(got, want) {
		t.Fatalf("FuncNames = %q\\nwant         %q", got, want)
	}
}

func TestFuncNamesSyntaxError(t *testing.T) {
	if _, err := FuncNames("package p\\nfunc broken( {"); err == nil {
		t.Fatal("expected a parse error")
	}
}` },
      expectedOutputDescription: '`TestFuncNames` and `TestFuncNamesSyntaxError` pass.',
    },
  ],
  summary: [
    'go/parser turns source into a go/ast tree; go/token positions map nodes back to file:line:col.',
    'ast.Inspect with a type switch is the basic way to find nodes of interest.',
    'go/types type-checks a package and answers what identifiers refer to and what type each expression has.',
    'Use syntax for shape questions and types for meaning questions; never match on names alone.',
    'Real tools load packages with golang.org/x/tools/go/packages and report fixes as text edits.',
  ],
  furtherReading: [
    { title: 'Package go/ast', url: 'https://pkg.go.dev/go/ast', kind: 'package' },
    { title: 'Package go/parser', url: 'https://pkg.go.dev/go/parser', kind: 'package' },
    { title: 'Package go/types', url: 'https://pkg.go.dev/go/types', kind: 'package' },
    { title: 'go/types tutorial (golang/example)', url: 'https://github.com/golang/example/tree/master/gotypes', kind: 'tutorial' },
  ],
  thinking: {
    model:
      'Every question a tool asks about code is about either shape or meaning. Shape (is there a call here? a defer inside a loop?) needs only the syntax tree; meaning (is this `time.Now` from package time, or a local variable named time?) needs go/types to resolve each identifier to the object it refers to.',
    questions: [
      'Is my question about how the code looks, or about what it refers to?',
      'Which node types carry the information I need (CallExpr, SelectorExpr, FuncDecl)?',
      'Do I need comments, and did I parse with parser.ParseComments?',
      'Do all parsed files share one FileSet, so positions print correctly?',
      'How will I load packages and their dependencies for type checking?',
    ],
    approach: [
      'Write a tiny sample file with a positive case and tricky negatives (a renamed import, a shadowed name).',
      'Dump its tree with ast.Print to see the exact node shapes you must match.',
      'Write an ast.Inspect walk with a type switch over those node types.',
      'If meaning matters, type-check and use `info.Uses` or `info.ObjectOf` instead of comparing names.',
      'Report file:line:col through the shared FileSet and test against the sample files.',
    ],
    rulesOfThumb: [
      'Match resolved objects, not identifier text; imports can be renamed and names shadowed.',
      'Use one token.FileSet per run, shared by every file you parse.',
      'Print the AST before writing a matcher; node shapes are often not what you guess.',
      'For real tools, load code with golang.org/x/tools/go/packages; hand-rolled loading misses build tags and modules.',
    ],
    misconceptions: [
      {
        myth: 'Finding calls to time.Now means searching for the text "time.Now".',
        reality: 'The package can be imported under another name or shadowed by a local; only type information settles it.',
      },
      {
        myth: 'The parsed tree always includes comments.',
        reality: 'Comments are kept only when you parse with the parser.ParseComments mode.',
      },
    ],
    models: ['predict-then-check', 'short-feedback-loops'],
  },
}
