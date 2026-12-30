import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6d.ts'

export const lesson: Lesson = {
  id: 'l6-tooling-analyzers',
  moduleId: 'l6-m28-custom-tooling',
  title: 'Writing an analyzer',
  minutes: 16,
  glossary: ['analyzer', 'go-vet', 'testdata'],
  objectives: [
    'Describe the go/analysis model: Analyzer, Pass, diagnostics, Requires and facts',
    'Write an analyzer that uses the inspect pass and type information to report problems',
    'Attach suggested fixes as text edits',
    'Run an analyzer standalone, under go vet -vettool, and test it with analysistest',
  ],
  skills: ['production', 'testing'],
  intro: md(
    "`go vet`, `gopls` diagnostics, `staticcheck` and the modernizers behind `go fix` are all built from **analyzers**: small, independent checks written against one interface in `golang.org/x/tools/go/analysis`. An analyzer receives a parsed and type-checked package and reports **diagnostics** (position plus message), optionally with **suggested fixes**.",
    "The framework separates *what* a check does from *how* it's run. The same analyzer runs as a standalone command, inside `go vet`, inside your editor through gopls, and in tests, without changes. Once you know `go/ast` and `go/types`, writing a project-specific check (\"don't call `time.Now` in this package\", \"every handler must check auth\") is a few dozen lines.",
    "This course's sandbox can't download `golang.org/x/tools`, so the framework code is shown statically. The runnable example rebuilds the core idea with the standard library alone, and the exercise is an analyzer-style AST walk.",
  ),
  analogy: md(
    "An analyzer is a building inspector with one specialty: electrical, plumbing or fire exits. The framework is the city office: it hands each inspector the plans (syntax) and the engineering specs (types), lets an inspector reuse another's report (`Requires`), and collects all the findings in one format. Some inspectors also leave a note saying exactly which part to replace (a suggested fix).",
  ),
  internals: md(
    "### The model (golang.org/x/tools/go/analysis)",
    "- **`analysis.Analyzer`**: `Name`, `Doc`, `Run func(*analysis.Pass) (any, error)`, plus optional `Requires []*Analyzer` (analyzers whose results this one needs), `ResultType`, `Flags` and `FactTypes`.\n- **`analysis.Pass`**: one package's worth of input: `Fset`, `Files []*ast.File`, `Pkg *types.Package`, `TypesInfo *types.Info`, `ResultOf map[*Analyzer]any` (results of required analyzers), and `Report`/`Reportf` to emit diagnostics.\n- **`analysis.Diagnostic`**: `Pos`, `End`, `Category`, `Message`, and `SuggestedFixes []SuggestedFix`. A `SuggestedFix` has a `Message` and `TextEdits`, each a `{Pos, End, NewText}` replacement.\n- **Facts** let an analyzer attach information to objects or packages and read it in dependent packages. The printf checker uses facts to learn that *your* `Logf` wraps `fmt.Sprintf`.",
    "### A complete analyzer (static: needs golang.org/x/tools)",
    fence(`package uncheckederr

import (
	"go/ast"
	"go/types"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"
)

var Analyzer = &analysis.Analyzer{
	Name:     "uncheckederr",
	Doc:      "report calls whose error result is silently discarded",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

var errorType = types.Universe.Lookup("error").Type()

func run(pass *analysis.Pass) (any, error) {
	insp := pass.ResultOf[inspect.Analyzer].(*inspector.Inspector)
	filter := []ast.Node{(*ast.ExprStmt)(nil)}
	insp.Preorder(filter, func(n ast.Node) {
		call, ok := n.(*ast.ExprStmt).X.(*ast.CallExpr)
		if !ok || !types.Identical(pass.TypesInfo.TypeOf(call), errorType) {
			return
		}
		pass.Report(analysis.Diagnostic{
			Pos:     call.Pos(),
			End:     call.End(),
			Message: "error result of " + types.ExprString(call.Fun) + " is not checked",
			SuggestedFixes: []analysis.SuggestedFix{{
				Message: "Explicitly discard the error",
				TextEdits: []analysis.TextEdit{{
					Pos:     call.Pos(),
					End:     call.Pos(), // pure insertion
					NewText: []byte("_ = "),
				}},
			}},
		})
	})
	return nil, nil
}`),
    "The `inspect` pass builds an `*inspector.Inspector` once per package. Its `Preorder` with a node-type filter is much faster than each analyzer calling `ast.Inspect` on every file, because the filter skips whole subtrees that can't contain the requested node types.",
    "### Drivers: how it runs",
    "- **Standalone**: `func main() { singlechecker.Main(uncheckederr.Analyzer) }` (package `golang.org/x/tools/go/analysis/singlechecker`; `multichecker` runs several). It loads packages like the go command: `uncheckederr ./...`. The `-fix` flag applies suggested fixes.\n- **Under go vet**: `go help vet` says alternative vet tools should be built on `golang.org/x/tools/go/analysis/unitchecker` (`unitchecker.Main(a1, a2, …)`). Then `go vet -vettool=$(which mytool) ./...` runs them with vet's caching and per-package build integration.\n- **In gopls**: analyzers registered in gopls show up as editor diagnostics with quick fixes.",
    "### What go vet's own analyzers report",
    "Real `go vet` output on a small program (Go 1.27.5). The first diagnostic comes from the printf check, extended in Go 1.27 to flag `%w` with a pointer to a type whose value form implements `error`:",
    fence(`$ go vet .
main.go:14:29: %w wants operand of error type NotFound, not pointer type *NotFound (defeats errors.Is)
main.go:18:14: fmt.Printf format %d has arg "three" of wrong type string`, 'text'),
  ),
  deepDive: md(
    "### Testing with analysistest",
    "`golang.org/x/tools/go/analysis/analysistest` runs an analyzer on packages under `testdata/src` and checks diagnostics against `// want` comments, which hold regular expressions:",
    fence(`// testdata/src/a/a.go
package a

type DB struct{}

func (DB) Save(string) error { return nil }

func use(db DB) {
	db.Save("x") // want \`error result of db.Save is not checked\`
	_ = db.Save("y")
}`),
    fence(`func TestAnalyzer(t *testing.T) {
	analysistest.Run(t, analysistest.TestData(), uncheckederr.Analyzer, "a")
}

func TestFix(t *testing.T) {
	// Applies suggested fixes and compares with testdata/src/a/a.go.golden.
	analysistest.RunWithSuggestedFixes(t, analysistest.TestData(), uncheckederr.Analyzer, "a")
}`),
    "A missing expected diagnostic and an unexpected extra one both fail the test, so the testdata doubles as documentation of what the analyzer does and does not flag.",
    "### Designing a good analyzer",
    "- **Low false positives beat coverage.** A check that cries wolf gets disabled. When in doubt, stay silent.\n- **Use types, not names.** Match `*types.Func` objects (`fn.Pkg().Path() == \"time\" && fn.Name() == \"Now\"`), never the identifier text.\n- **Fixes must be safe.** A suggested fix should preserve behavior or make the intent explicit; edits from different diagnostics must not overlap.\n- **Skip generated code** with `ast.IsGenerated(file)` unless the check is about generated code.",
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

// A miniature of golang.org/x/tools/go/analysis: an Analyzer has a Run
// function that receives a Pass with the syntax and type information.
type Analyzer struct {
	Name string
	Doc  string
	Run  func(*Pass)
}

type Pass struct {
	Fset      *token.FileSet
	Files     []*ast.File
	TypesInfo *types.Info
	report    func(pos token.Pos, msg string)
}

func (p *Pass) Reportf(pos token.Pos, format string, args ...any) {
	p.report(pos, fmt.Sprintf(format, args...))
}

var errorType = types.Universe.Lookup("error").Type()

// UncheckedErr reports call statements whose error result is dropped.
var UncheckedErr = &Analyzer{
	Name: "uncheckederr",
	Doc:  "report calls whose error result is silently discarded",
	Run: func(pass *Pass) {
		for _, f := range pass.Files {
			ast.Inspect(f, func(n ast.Node) bool {
				stmt, ok := n.(*ast.ExprStmt) // a call used as a statement
				if !ok {
					return true
				}
				call, ok := stmt.X.(*ast.CallExpr)
				if !ok {
					return true
				}
				if returnsError(pass.TypesInfo.Types[call].Type) {
					pass.Reportf(call.Pos(), "result of %s contains an error that is not checked",
						types.ExprString(call.Fun))
				}
				return true
			})
		}
	},
}

func returnsError(t types.Type) bool {
	switch t := t.(type) {
	case *types.Tuple:
		for v := range t.Variables() {
			if types.Identical(v.Type(), errorType) {
				return true
			}
		}
	case nil:
		return false
	default:
		return types.Identical(t, errorType)
	}
	return false
}

const src = \`package store

type DB struct{}

func (DB) Save(key string) error { return nil }
func (DB) Load(key string) (string, error) { return "", nil }
func (DB) Close() {}

func Use(db DB) {
	db.Save("a")
	_ = db.Save("b")
	if err := db.Save("c"); err != nil {
		return
	}
	db.Load("d")
	db.Close()
}
\`

func main() {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "store.go", src, 0)
	if err != nil {
		fmt.Println(err)
		return
	}
	info := &types.Info{Types: map[ast.Expr]types.TypeAndValue{}}
	if _, err := (&types.Config{}).Check("store", fset, []*ast.File{f}, info); err != nil {
		fmt.Println(err)
		return
	}
	pass := &Pass{
		Fset: fset, Files: []*ast.File{f}, TypesInfo: info,
		report: func(pos token.Pos, msg string) {
			fmt.Printf("%s: %s\\n", fset.Position(pos), msg)
		},
	}
	UncheckedErr.Run(pass)
}`,
    expectedOutput: `store.go:10:2: result of db.Save contains an error that is not checked
store.go:15:2: result of db.Load contains an error that is not checked`,
  },
  walkthrough: [
    { lines: [11, 28], text: "A stripped-down copy of the framework's shape: an `Analyzer` with a `Run` function, and a `Pass` holding the FileSet, files and type info, with `Reportf` for diagnostics. The real `analysis.Pass` has the same field names." },
    { lines: [30, 30], text: "`error` is a predeclared type, found in the **universe** scope. Comparing with `types.Identical` against it is how analyzers recognize error values without matching names." },
    { lines: [32, 55], text: "The check: find expression statements (`*ast.ExprStmt`) whose expression is a call. A call used as a statement throws away all its results. If the call's type includes `error`, report it." },
    { lines: [57, 71], text: "A call's type is a single type or, for multiple results, a `*types.Tuple`. `t.Variables()` (an iterator over the tuple's elements) lets us check each result. A call with no results has a nil type in `Types`, handled by the `nil` case." },
    { lines: [73, 90], text: "The package under analysis. Line 10 drops `Save`'s error, line 11 discards it explicitly with `_ =` (not an `ExprStmt`, so not flagged), line 12 checks it, line 15 drops `Load`'s error, and `Close` returns nothing." },
    { lines: [92, 111], text: "The \"driver\": parse, type-check, build a `Pass`, run the analyzer and print diagnostics as `file:line:col: message`, the same format `go vet` uses." },
  ],
  mistakes: [
    {
      title: 'Walking every file with ast.Inspect in every analyzer',
      wrong: `func run(pass *analysis.Pass) (any, error) {
	for _, f := range pass.Files {
		ast.Inspect(f, func(n ast.Node) bool { … })
	}
	return nil, nil
}`,
      right: `Requires: []*analysis.Analyzer{inspect.Analyzer},

insp := pass.ResultOf[inspect.Analyzer].(*inspector.Inspector)
insp.Preorder([]ast.Node{(*ast.CallExpr)(nil)}, func(n ast.Node) { … })`,
      explanation: "It works, but with dozens of analyzers in `go vet` or gopls, each full traversal adds up. Requiring `inspect.Analyzer` shares one pre-built index of the tree, and the type filter skips irrelevant nodes.",
    },
    {
      title: 'Reporting on generated code',
      wrong: `insp.Preorder(filter, func(n ast.Node) {
	pass.Reportf(n.Pos(), "…") // flags stringer and protobuf output too
})`,
      right: `for _, f := range pass.Files {
	if ast.IsGenerated(f) {
		continue // nobody can act on a finding in generated code
	}
	…
}`,
      explanation: "Users can't fix generated files by hand; findings there are noise. Skip them (`ast.IsGenerated`, Go 1.21) unless the problem is in the generator's output itself.",
    },
    {
      title: 'Suggested fixes that change behavior',
      wrong: `// "fix" for an unchecked error:
NewText: []byte("if err := " + callText + "; err != nil { panic(err) }")`,
      right: `// make the existing behavior explicit, and let humans decide:
NewText: []byte("_ = ")`,
      explanation: "Tools like `-fix` and editors may apply fixes in bulk. A fix that silently turns ignored errors into panics changes program behavior. Safe fixes either preserve behavior or only make it explicit; anything else belongs in the message.",
    },
  ],
  bestPractices: [
    "Build checks as `analysis.Analyzer`s so one implementation runs in tests, CI, `go vet` and the editor.",
    "Require `inspect.Analyzer` and use filtered `Preorder` traversal.",
    "Match on `go/types` objects, not identifier names; skip generated files.",
    "Test with `analysistest` and `// want` comments, including cases that must not be reported.",
    "Offer suggested fixes only when they are behavior-preserving.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What does `Requires: []*analysis.Analyzer{inspect.Analyzer}` give your analyzer?',
      options: [
        'Permission to modify source files',
        'The result of the inspect pass, an *inspector.Inspector, in pass.ResultOf',
        'Access to other packages\' private identifiers',
        'Automatic suggested fixes',
      ],
      answer: 1,
      explanation: "The framework runs required analyzers first and passes their results via `pass.ResultOf[inspect.Analyzer]`, here a shared, efficiently traversable index of the package's syntax.",
    },
    {
      kind: 'mcq',
      prompt: 'How do you run a custom analyzer as part of `go vet`?',
      options: [
        'Copy it into $GOROOT/src/cmd/vet',
        'Build a command with unitchecker.Main(analyzer) and run go vet -vettool=/path/to/it ./...',
        'Add it to go.mod under a vet directive',
        'go vet -analyzer=name',
      ],
      answer: 1,
      explanation: "`go help vet` documents `-vettool=prog` and says alternative vet tools should be built on `golang.org/x/tools/go/analysis/unitchecker`.",
    },
    {
      kind: 'findbug',
      prompt: 'This analyzer is meant to flag calls to `time.Now` in a package that must be deterministic, but it also flags a method called `Now` on the package\'s own `Clock` type, and misses `import t "time"`. Click the line responsible.',
      code: `func run(pass *analysis.Pass) (any, error) {
	insp := pass.ResultOf[inspect.Analyzer].(*inspector.Inspector)
	insp.Preorder([]ast.Node{(*ast.CallExpr)(nil)}, func(n ast.Node) {
		call := n.(*ast.CallExpr)
		sel, ok := call.Fun.(*ast.SelectorExpr)
		if ok && sel.Sel.Name == "Now" {
			pass.Reportf(call.Pos(), "time.Now in deterministic code")
		}
	})
	return nil, nil
}`,
      bugLines: [6],
      explanation: "Line 6 matches by name only. Resolve the callee instead: `fn, ok := pass.TypesInfo.Uses[sel.Sel].(*types.Func)` and check `fn.Pkg().Path() == \"time\" && fn.Name() == \"Now\"`. That ignores `Clock.Now` and handles renamed imports.",
    },
    {
      kind: 'mcq',
      prompt: 'In an analysistest testdata file, what does the comment `// want "unchecked"` at the end of a line mean?',
      options: [
        'The line is skipped by the analyzer',
        'The analyzer must report a diagnostic on that line whose message matches the regexp `unchecked`',
        'The test wants the user to fix the line',
        'It is an ordinary comment with no effect',
      ],
      answer: 1,
      explanation: "Each `// want` comment is an expectation: a diagnostic on that line matching the pattern. Missing and unexpected diagnostics both fail the test.",
    },
  ],
  exercises: [
    {
      id: 'l6-tooling-analyzers-ex1',
      title: 'An analyzer-style check: defer inside a loop',
      kind: 'challenge',
      difficulty: 'hard',
      prompt: md(
        "A `defer` inside a loop doesn't run at the end of each iteration; it runs when the **function** returns. Deferring `f.Close()` in a loop over 10,000 files keeps 10,000 files open.",
        "Implement `Lint(src string) ([]string, error)`, which reports every `defer` statement inside a `for` or `range` loop body **of the same function** as `\"line:col: defer inside loop\"`, in source order.",
        "A function literal starts a new function. A `defer` inside a literal is not reported, even when the literal sits in a loop (wrapping the body in `func() { … }()` is the standard fix). A `defer` of a function literal *in* a loop is still reported.",
        "The starter reports every `defer`, which is wrong. Return parse errors unchanged.",
      ),
      starter: `package main

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
)

// Lint reports every defer statement that runs inside a for or range loop
// of the same function, as "line:col: defer inside loop".
// A function literal starts a new function: a defer inside it is fine,
// even if the literal itself is inside a loop.
func Lint(src string) ([]string, error) {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "input.go", src, parser.SkipObjectResolution)
	if err != nil {
		return nil, err
	}
	var out []string
	ast.Inspect(f, func(n ast.Node) bool {
		// TODO: this reports every defer. Only report defers that are
		// inside a for/range loop body of the same function.
		if d, ok := n.(*ast.DeferStmt); ok {
			p := fset.Position(d.Pos())
			out = append(out, fmt.Sprintf("%d:%d: defer inside loop", p.Line, p.Column))
		}
		return true
	})
	return out, nil
}

func main() {
	msgs, err := Lint(\`package p

func f(names []string) {
	for _, n := range names {
		defer println(n)
	}
}\`)
	fmt.Println(msgs, err)
}`,
      solution: `package main

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
)

// Lint reports every defer statement that runs inside a for or range loop
// of the same function, as "line:col: defer inside loop".
// A function literal starts a new function: a defer inside it is fine,
// even if the literal itself is inside a loop.
func Lint(src string) ([]string, error) {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "input.go", src, parser.SkipObjectResolution)
	if err != nil {
		return nil, err
	}
	var out []string
	var visit func(root ast.Node, inLoop bool)
	visit = func(root ast.Node, inLoop bool) {
		ast.Inspect(root, func(n ast.Node) bool {
			if n == root {
				return true
			}
			switch n := n.(type) {
			case *ast.FuncLit:
				visit(n.Body, false)
				return false
			case *ast.ForStmt:
				visit(n.Body, true)
				return false
			case *ast.RangeStmt:
				visit(n.Body, true)
				return false
			case *ast.DeferStmt:
				if inLoop {
					p := fset.Position(n.Pos())
					out = append(out, fmt.Sprintf("%d:%d: defer inside loop", p.Line, p.Column))
				}
			}
			return true
		})
	}
	visit(f, false)
	return out, nil
}

func main() {
	msgs, err := Lint(\`package p

func f(names []string) {
	for _, n := range names {
		defer println(n)
	}
}\`)
	fmt.Println(msgs, err)
}`,
      hints: [
        "You need to know, at each `defer`, whether you're inside a loop of the current function. Carry that as a parameter of a recursive helper: `visit(node, inLoop bool)`.",
        "Inside `visit`, call `ast.Inspect`. On `*ast.ForStmt` or `*ast.RangeStmt`, call `visit(n.Body, true)` and return false so Inspect doesn't walk the body again.",
        "On `*ast.FuncLit`, call `visit(n.Body, false)` and return false. On `*ast.DeferStmt`, report only if `inLoop`. Skip the root node itself (`if n == root { return true }`).",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

const input = \`package files

import "os"

func good(path string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	return nil
}

func bad(paths []string) {
	for _, p := range paths {
		f, _ := os.Open(p)
		defer f.Close()
	}
}

func nested() {
	for i := 0; i < 3; i++ {
		for j := range 2 {
			defer println(i, j)
		}
	}
}

func fixed(paths []string) {
	for _, p := range paths {
		func() {
			f, _ := os.Open(p)
			defer f.Close()
		}()
	}
}

func closureInLoop() {
	for range 3 {
		defer func() {
			defer println("inner")
		}()
	}
}
\`

func TestLint(t *testing.T) {
	got, err := Lint(input)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"17:3: defer inside loop",
		"24:4: defer inside loop",
		"40:3: defer inside loop",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("Lint =\\n  %q\\nwant\\n  %q", got, want)
	}
}

func TestLintClean(t *testing.T) {
	got, err := Lint("package p\\n\\nfunc f() { defer println() }\\n")
	if err != nil || len(got) != 0 {
		t.Fatalf("Lint = %q, %v; want no findings", got, err)
	}
}` },
      expectedOutputDescription: '`TestLint` and `TestLintClean` pass.',
    },
  ],
  summary: [
    'An analysis.Analyzer is a named Run(*Pass) function; the Pass supplies syntax, types and a Report method.',
    'Analyzers compose through Requires (e.g. inspect.Analyzer) and share information across packages with facts.',
    'Diagnostics can carry suggested fixes as text edits; keep them behavior-preserving.',
    'Run analyzers with singlechecker/multichecker, under go vet -vettool (unitchecker), or in gopls; test with analysistest.',
  ],
  furtherReading: [
    { title: 'Package golang.org/x/tools/go/analysis', url: 'https://pkg.go.dev/golang.org/x/tools/go/analysis', kind: 'package' },
    { title: 'Package analysistest', url: 'https://pkg.go.dev/golang.org/x/tools/go/analysis/analysistest', kind: 'package' },
    { title: 'Command vet', url: 'https://pkg.go.dev/cmd/vet', kind: 'official' },
    { title: 'Package go/ast/inspector', url: 'https://pkg.go.dev/golang.org/x/tools/go/ast/inspector', kind: 'package' },
  ],
  thinking: {
    model:
      'An analyzer is one narrow inspector: it is handed a parsed, type-checked package, looks for one pattern, and reports positions with an optional fix. The framework does the rest (loading, running inside vet, gopls or tests), so the craft is choosing a precise rule with almost no false positives.',
    questions: [
      'What exact rule am I enforcing, and can I state it in one sentence?',
      'Where could it misfire: generated code, tests, shadowed names, legitimate exceptions?',
      'Does it need type information or cross-package facts, or is syntax enough?',
      'Is a suggested fix always behavior-preserving, or should the analyzer only report?',
      'Where will it run: CI through go vet -vettool, editors through gopls, or both?',
    ],
    approach: [
      'Write analysistest testdata first: files with `// want` comments for hits and clean files for near misses.',
      'Require inspect.Analyzer and filter by node type instead of walking every file yourself.',
      'Resolve identifiers through `pass.TypesInfo`, then report with `pass.Reportf`.',
      'Add a SuggestedFix only when the edit is mechanical and provably safe.',
      'Run it over the whole repository and triage every finding before turning it on in CI.',
    ],
    rulesOfThumb: [
      'A check that cries wolf gets disabled; prefer zero false positives to full coverage.',
      'Skip generated files unless the rule is about the generator itself.',
      'One analyzer, one rule; compose through Requires instead of growing a mega-check.',
      'Reporting without a fix beats shipping a fix that might change behavior.',
    ],
    misconceptions: [
      {
        myth: 'Writing a linter means building your own parser and package loader.',
        reality: 'go/analysis hands you parsed, type-checked packages; the analyzer itself is often a few dozen lines.',
      },
      {
        myth: 'Suggested fixes are applied automatically wherever the analyzer runs.',
        reality: 'The driver decides: editors offer them as code actions, and command-line drivers apply them only when asked, for example with a -fix flag.',
      },
    ],
    models: ['short-feedback-loops', 'boundaries-and-contracts', 'predict-then-check'],
  },
}
