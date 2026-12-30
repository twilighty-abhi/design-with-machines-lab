import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6b.ts'

const exStarter = `package main

import "fmt"

// Phase reports the first front-end phase that rejects src:
// "syntax" if it doesn't parse, "types" if it doesn't type-check,
// or "ok" if both succeed.
func Phase(src string) string {
	// TODO: parse with go/parser, then type-check with go/types.
	return "ok"
}

func main() {
	fmt.Println(Phase("package x\\nvar n int = 1"))
	fmt.Println(Phase("package x\\nvar n int = \\"one\\""))
	fmt.Println(Phase("package x\\nvar n int = "))
}`

const exSolution = `package main

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"go/types"
)

// Phase reports the first front-end phase that rejects src:
// "syntax" if it doesn't parse, "types" if it doesn't type-check,
// or "ok" if both succeed.
func Phase(src string) string {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "x.go", src, 0)
	if err != nil {
		return "syntax"
	}
	var conf types.Config
	if _, err := conf.Check("x", fset, []*ast.File{f}, nil); err != nil {
		return "types"
	}
	return "ok"
}

func main() {
	fmt.Println(Phase("package x\\nvar n int = 1"))
	fmt.Println(Phase("package x\\nvar n int = \\"one\\""))
	fmt.Println(Phase("package x\\nvar n int = "))
}`

export const lesson: Lesson = {
  id: 'l6-compiler-pipeline',
  moduleId: 'l6-m14-compiler-fundamentals',
  title: 'From source to object file',
  minutes: 16,
  glossary: ['ssa', 'inlining', 'escape-analysis', 'devirtualization', 'build-cache'],
  objectives: [
    'Describe what go build actually runs: the go command, compile per package, then link',
    'Name the gc compiler\'s phases: parsing, type checking, IR construction, middle end, walk, SSA, code generation, export',
    'Explain why Go compiles fast: per-package compilation, export data and the build cache',
    'Use go/scanner, go/parser and go/types to see the front-end phases on real code',
  ],
  skills: ['fundamentals', 'performance'],
  intro: md(
    "`go build` feels like one step, but it is an orchestrator. The **go command** resolves packages and modules, decides what is stale using a content-addressed **build cache**, runs the **compiler** (`compile`) once per package that needs rebuilding, and finally runs the **linker** (`link`) to produce an executable. Each tool can be invoked directly as `go tool compile` and `go tool link`.",
    "Knowing the pipeline explains everyday behavior: why the second build is instant, why an unused import is an error reported before any code generation, why escape analysis and inlining decisions are made per package, and where flags like `-gcflags` and `-ldflags` go. It is also the map for the next lesson, which inspects each phase's output.",
  ),
  analogy: md(
    "A publishing house printing a multi-volume encyclopedia. Each volume (package) goes through spell-check (parsing), fact-check (type checking), editing (optimization) and typesetting (code generation) on its own, and the typesetter leaves a short summary for the volumes that cite it (export data). Unchanged volumes come straight off the warehouse shelf (build cache). Finally the binder (linker) assembles all volumes into one book.",
  ),
  visual: {
    spec: { kind: 'toolchain', props: { command: 'build' } },
    caption: md(
      "Step through `go build`: parse and type-check, compile each package (or reuse it from the build cache), link, and write the binary. The internals below show the same flow in the real `go build -x` output.",
    ),
  },
  internals: md(
    "### What go build runs",
    "`go build -x` prints every command. Recorded after editing `main.go` of a hello-world module (paths shortened to `$GOROOT`, `$WORK`, `$GOCACHE`; long lists of `packagefile` lines elided):",
    fence(`$ go build -x -o hello .
WORK=$WORK
mkdir -p $WORK/b001/
cat >$WORK/b001/importcfg << 'EOF' # internal
# import config
packagefile fmt=$GOCACHE/a9/a90bef...-d
packagefile runtime=$GOCACHE/c6/c675a1...-d
EOF
$GOROOT/pkg/tool/linux_amd64/compile -o $WORK/b001/_pkg_.a -trimpath "$WORK/b001=>" -p main -lang=go1.27 -complete -buildid ... -goversion go1.27.5 -c=16 -nolocalimports -importcfg $WORK/b001/importcfg -pack ./main.go
cp $WORK/b001/_pkg_.a $GOCACHE/e5/e57333...-d # internal
cat >$WORK/b001/importcfg.link << 'EOF' # internal
packagefile example.com/hello=$WORK/b001/_pkg_.a
packagefile fmt=$GOCACHE/a9/a90bef...-d
... (one line per dependency: runtime, os, reflect, sync, internal/...)
EOF
GOROOT='$GOROOT' $GOROOT/pkg/tool/linux_amd64/link -o $WORK/b001/exe/a.out -importcfg $WORK/b001/importcfg.link -buildmode=exe ... $WORK/b001/_pkg_.a
mv $WORK/b001/exe/a.out hello`, 'text'),
    "- Only `main` was compiled. `fmt`, `runtime` and the other ~60 dependencies came from `$GOCACHE`, keyed by a hash of their inputs (source, flags, Go version, dependencies).\n- The compiler reads only the **direct** imports' compiled output (`importcfg`), thanks to export data. The linker needs every package (`importcfg.link`).\n- `-lang=go1.27` comes from the `go` line in `go.mod`; it gates language features. `-c=16` is the compiler's internal parallelism.",
    "### Inside compile (gc implementation)",
    "The compiler's own [README](https://go.dev/src/cmd/compile/README.md) describes these phases:",
    "1. **Parsing** (`cmd/compile/internal/syntax`): tokens, then a syntax tree per file with positions for errors and debug info. Automatic semicolon insertion happens in the lexer.\n2. **Type checking** (`types2`, a port of `go/types`): resolves identifiers, computes types and constants, and reports errors such as unused variables and imports.\n3. **IR construction (\"noding\")**: converts to the compiler's IR via **Unified IR**, which is also the format for export data and cross-package inlining.\n4. **Middle end**: dead code elimination, devirtualization, **inlining**, **escape analysis**.\n5. **Walk**: fixes order of evaluation with temporaries and desugars constructs: `switch` into binary search or jump tables, map and channel operations into runtime calls.\n6. **Generic SSA**: converts to Static Single Assignment form, applies intrinsics (e.g. `math/bits` functions become single instructions), then machine-independent passes: dead code, nil-check and bounds-check elimination, constant folding.\n7. **Machine code**: the `lower` pass rewrites to architecture-specific operations, then register allocation, stack frame layout, pointer liveness maps for the GC, and assembly into an object file with reflect data and debug info.\n8. **Export data** (section 7a in the README): types of exported declarations, inlinable function bodies, generic bodies and escape-analysis summaries, so importers never re-read this package's source.",
    "### Spec vs implementation",
    "The spec defines what a valid program is and what it means; everything above is how the **gc** toolchain implements it. Other compilers (gccgo, TinyGo) have entirely different pipelines. Inlining budgets, SSA passes and object formats change between releases; the language does not.",
  ),
  deepDive: md(
    "### Why Go compiles fast",
    "- Imports are explicit and acyclic, so packages compile in dependency order and in parallel.\n- Export data means compiling a package reads only its direct imports' summaries, not their transitive source. Unused imports are errors partly to keep this graph lean.\n- The build cache is content-addressed and shared by all builds and tests on the machine (`go env GOCACHE`), so a dependency is compiled once per configuration.\n- No header files, no preprocessor, a grammar that parses without a symbol table.",
    "### Useful flags",
    fence(`go build -n           # print the commands without running them
go build -x           # run and print them
go build -a           # rebuild everything, ignoring the cache
go build -gcflags='-m' ./...          # compiler flags for listed packages
go build -gcflags='all=-N -l' .       # all packages: disable optimizations and inlining (debugging)
go build -ldflags='-s -w -X main.version=1.2.3' .   # linker flags
go clean -cache       # empty the build cache`, 'text'),
    "`-gcflags` applies to the packages named on the command line unless prefixed with a pattern like `all=`.",
    "### The linker",
    "`link` resolves symbols across packages, discards unreachable functions (dead code elimination at the symbol level), lays out the binary, writes runtime metadata (type descriptors, itabs, the function table for stack traces) and the build info that `go version -m binary` prints.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/scanner"
	"go/token"
	"go/types"
)

const src = \`package demo

func area(w, h int) int {
	scale := 2
	return w * h * scale
}

var bad string = area(3, 4)
\`

func main() {
	fset := token.NewFileSet()

	// 1. Lexing: source text -> tokens.
	var s scanner.Scanner
	file := fset.AddFile("demo.go", -1, len(src))
	s.Init(file, []byte(src), nil, 0)
	n := 0
	for {
		_, tok, lit := s.Scan()
		if tok == token.EOF {
			break
		}
		if n < 8 {
			fmt.Printf("%s %q\\n", tok, lit)
		}
		n++
	}
	fmt.Println("tokens:", n)

	// 2. Parsing: tokens -> syntax tree.
	f, err := parser.ParseFile(fset, "demo.go", src, 0)
	if err != nil {
		fmt.Println("syntax error:", err)
		return
	}
	ast.Inspect(f, func(node ast.Node) bool {
		if bin, ok := node.(*ast.BinaryExpr); ok {
			fmt.Printf("binary %s at %s\\n", bin.Op, fset.Position(bin.OpPos))
		}
		return true
	})

	// 3. Type checking: syntax tree -> types, or errors.
	info := &types.Info{Types: map[ast.Expr]types.TypeAndValue{}}
	conf := types.Config{Error: func(err error) { fmt.Println("type error:", err) }}
	conf.Check("demo", fset, []*ast.File{f}, info)
	for expr, tv := range info.Types {
		if id, ok := expr.(*ast.Ident); ok && id.Name == "scale" {
			fmt.Println("scale has type", tv.Type)
		}
	}
}`,
    expectedOutput: `package "package"
IDENT "demo"
; "\\n"
func "func"
IDENT "area"
( ""
IDENT "w"
, ""
tokens: 37
binary * at demo.go:5:15
binary * at demo.go:5:11
type error: demo.go:8:18: cannot use area(3, 4) (value of type int) as string value in variable declaration
scale has type int`,
  },
  walkthrough: [
    { lines: [12, 20], text: "A tiny package with one deliberate type error: assigning an `int` result to a `string` variable. It is syntactically fine." },
    { lines: [25, 40], text: "`go/scanner` turns text into tokens. Note the third token: a `;` with literal `\"\\n\"`. Go's lexer inserts semicolons at line ends after certain tokens, which is why you never type them." },
    { lines: [42, 53], text: "`go/parser` builds the syntax tree. `w * h * scale` is left-associative, so the outer `BinaryExpr` (column 15) is `(w * h) * scale`, visited before the inner one (column 11)." },
    { lines: [55, 58], text: "`go/types` resolves names and computes types. Errors carry exact positions; this is the same message the compiler prints, because the compiler's `types2` is a port of this package." },
    { lines: [59, 63], text: "The type checker records the type of every expression. `scale` was declared with `:=`, and its type `int` was inferred from the constant `2`." },
  ],
  mistakes: [
    {
      title: 'Thinking -gcflags applies to dependencies',
      wrong: `go build -gcflags='-N -l' .   # "disable optimizations everywhere"`,
      right: `go build -gcflags='all=-N -l' .`,
      explanation: "Without a package pattern, `-gcflags` applies only to the packages named on the command line. Debuggers need `all=-N -l` to step through dependencies unoptimized.",
    },
    {
      title: 'Clearing the cache to "fix" builds',
      wrong: `go clean -cache && go build   # every time something looks odd`,
      explanation: "The build cache is keyed by content hashes of every input, so stale results are very rare. Clearing it makes the next builds slow and usually hides the real cause (a changed environment variable, a `replace` directive, a generated file). Use `go build -x` or `go list -f` to see what the go command is doing instead.",
    },
    {
      title: 'Treating compiler output as a language guarantee',
      explanation: "Whether a function is inlined, a check eliminated or a value kept on the stack is decided by the current gc compiler and changes between releases. Write code for clarity, measure, and only depend on what the spec guarantees.",
    },
  ],
  bestPractices: [
    "Use `go build -x` (or `-n`) when you need to know what the toolchain actually runs.",
    "Remember the order: syntax errors stop everything, type errors stop code generation, optimizations happen after.",
    "Scope `-gcflags` deliberately: the named packages by default, `all=` for everything.",
    "Trust the build cache; investigate inputs rather than clearing it.",
    "Use `go/parser` and `go/types` for your own tools; they match the compiler's front end.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'You edit one file in package `main` of a large project and run `go build`. What gets compiled?',
      options: [
        'Every package in the module and the standard library',
        'Package main (and any package whose inputs changed); everything else comes from the build cache; then the linker runs',
        'Only the edited file; the linker patches it into the old binary',
        'Nothing until you run go clean',
      ],
      answer: 1,
      explanation: "Compilation is per package and cached by content hash. Only stale packages are recompiled, but the final link always runs to produce the new binary.",
    },
    {
      kind: 'mcq',
      prompt: 'In which gc compiler phase are escape analysis and inlining performed?',
      options: ['Parsing', 'Type checking', 'The middle end, on the IR', 'The linker'],
      answer: 2,
      explanation: "After the IR is built, the middle end runs dead code elimination, devirtualization, inlining and escape analysis. Their results also go into export data for importers.",
    },
    {
      kind: 'predict',
      prompt: 'How many tokens does the scanner produce, and what is the last one?',
      code: `package main

import (
	"fmt"
	"go/scanner"
	"go/token"
)

func main() {
	src := []byte("x := 1\\n")
	fset := token.NewFileSet()
	var s scanner.Scanner
	s.Init(fset.AddFile("", -1, len(src)), src, nil, 0)
	n, last := 0, token.ILLEGAL
	for {
		_, tok, _ := s.Scan()
		if tok == token.EOF {
			break
		}
		n, last = n+1, tok
	}
	fmt.Println(n, last)
}`,
      answer: '4 ;',
      explanation: "`x`, `:=`, `1`, then an automatically inserted semicolon at the newline after the literal `1`.",
    },
    {
      kind: 'mcq',
      prompt: 'What does export data let the compiler avoid?',
      options: [
        'Linking the standard library',
        'Re-reading the source of imported packages (and their transitive imports) when compiling an importer',
        'Type checking the current package',
        'Garbage collection during compilation',
      ],
      answer: 1,
      explanation: "Each compiled package carries a summary of its exported types, inlinable bodies and escape results. Importers read just their direct imports' summaries.",
    },
  ],
  exercises: [
    {
      id: 'l6-compiler-pipeline-ex1',
      title: 'Which phase rejects this code?',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Phase(src)` using the standard library front end: return `\"syntax\"` if `go/parser` can't parse the file, `\"types\"` if it parses but `go/types` reports an error (no imports are used, so the zero `types.Config` is enough), and `\"ok\"` otherwise.",
        "The test includes an unused variable: the spec itself doesn't mention unused variables, but the spec's implementation restriction allows compilers to reject them, and both gc and `go/types` do.",
      ),
      starter: exStarter,
      solution: exSolution,
      hints: [
        "`parser.ParseFile(fset, \"x.go\", src, 0)` returns a `*ast.File` and an error.",
        "`var conf types.Config; _, err := conf.Check(\"x\", fset, []*ast.File{f}, nil)` type-checks a package of one file.",
        "Check the parse error first; only type-check a file that parsed.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestPhase(t *testing.T) {
	cases := []struct{ src, want string }{
		{"package x\\nfunc f() int { return 1 }", "ok"},
		{"package x\\nfunc f() int { return \\"1\\" }", "types"},
		{"package x\\nfunc f() int { return 1 ", "syntax"},
		{"package x\\nfunc f() { x := 1 }", "types"},
		{"package x\\nfunc f() { for i := 0; i < 3; i++ { } }", "ok"},
		{"package x\\nvar v = undefinedName", "types"},
		{"package x\\nfunc f( { }", "syntax"},
	}
	for _, c := range cases {
		if got := Phase(c.src); got != c.want {
			t.Errorf("Phase(%q) = %q, want %q", c.src, got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestPhase` passes.',
    },
  ],
  summary: [
    'go build = go command (resolve, cache check) → compile per stale package → link.',
    'gc phases: parse → type-check (types2) → Unified IR → middle end (inline, devirtualize, escape) → walk → SSA → machine code → export data.',
    'Export data and the content-addressed build cache make builds fast and incremental.',
    'go build -x / -n show the real commands; -gcflags applies to named packages unless prefixed with all=.',
    'All of this is gc implementation detail; the spec defines only the language.',
  ],
  furtherReading: [
    { title: 'Introduction to the Go compiler (cmd/compile README)', url: 'https://go.dev/src/cmd/compile/README.md', kind: 'official' },
    { title: 'go command: Build and test caching', url: 'https://pkg.go.dev/cmd/go#hdr-Build_and_test_caching', kind: 'official' },
    { title: 'Package go/types', url: 'https://pkg.go.dev/go/types', kind: 'package' },
    { title: 'Language spec: Semicolons', url: 'https://go.dev/ref/spec#Semicolons', kind: 'spec' },
  ],
  thinking: {
    model: 'go build is a pipeline of separate jobs: the go command plans the work, compile turns each package into an object file plus export data, and link joins them. Fast builds come from compiling each package once and caching it by the hash of its inputs.',
    questions: [
      'Which stage reports this error: parsing, type checking, or something later?',
      'Which packages does this flag or change actually affect?',
      'Why is this package being rebuilt: did its source, its dependencies\' export data, or the flags change?',
      'Is this behaviour a language guarantee, or a choice made by the gc compiler?',
    ],
    approach: [
      'Use go build -x or -n to see the actual compile and link commands.',
      'Locate a problem by phase: syntax errors from the parser, type errors from the type checker, inlining and escape decisions in the middle end.',
      'Experiment with go/parser and go/types to see the front end\'s view of the code.',
      'Trust the build cache; investigate why a cache entry changed before wiping it.',
    ],
    rulesOfThumb: [
      '-gcflags=X applies to the packages named on the command line; use -gcflags=all=X for everything.',
      'Clearing the build cache almost never fixes a correct build; it only makes the next one slower.',
      'The spec defines what a program means; everything about how it is compiled can change between releases.',
    ],
    misconceptions: [
      { myth: 'Go compiles fast mainly because the compiler does fewer optimizations.', reality: 'A large part is the design: no header files, per-package compilation with compact export data, and a content-addressed build cache.' },
    ],
    models: ['boundaries-and-contracts', 'run-it-in-your-head'],
  },
}
