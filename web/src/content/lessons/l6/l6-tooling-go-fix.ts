import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6d.ts'

export const lesson: Lesson = {
  id: 'l6-tooling-go-fix',
  moduleId: 'l6-m28-custom-tooling',
  title: 'go fix and modernizers',
  minutes: 12,
  glossary: ['go-fix', 'modernizer', 'go-fix-inline', 'analyzer'],
  objectives: [
    'Run go fix (rewritten in Go 1.26) to preview and apply modernizers',
    'Recognize what the common modernizers change and why the changes are behavior-preserving',
    'Use //go:fix inline to let callers migrate off your deprecated APIs automatically',
    'Explain how fixes are applied as text edits and then formatted',
  ],
  skills: ['production', 'fundamentals'],
  intro: md(
    "Go adds a language feature or library API almost every release: `any` (1.18), `min`/`max` (1.21), `slices` and `maps` (1.21), range over integers (1.22), iterators (1.23), `WaitGroup.Go` (1.25). Old code keeps working, thanks to the compatibility promise, but it reads like old code, and new contributors copy its patterns.",
    "**Go 1.26 rewrote `go fix`** on the same analysis framework as `go vet`. It is now the home of the **modernizers**: analyzers whose suggested fixes update code to current idioms without changing behavior. It also includes a source-level **inliner** driven by `//go:fix inline` directives, so library authors can ship automated migrations for their own deprecated APIs.",
  ),
  analogy: md(
    "Modernizers are a careful copy editor applying the latest style guide: they replace \"utilize\" with \"use\" but never change what a sentence says. `//go:fix inline` is a forwarding address you leave when you move: everyone who writes to the old address gets told the new one, and the editor rewrites their address books for them.",
  ),
  internals: md(
    "### Running it",
    "`go fix ./...` applies all fixes; `go fix -diff ./...` prints them as a unified diff instead (and exits non-zero if there is any diff, which is handy in CI). `go tool fix help` lists the analyzers; select some with `-NAME` flags or disable some with `-NAME=false`. With Go 1.27.5 the list includes `any`, `atomictypes`, `forvar`, `inline`, `mapsloop`, `minmax`, `newexpr`, `rangeint`, `slicescontains`, `slicessort`, `stringscut`, `stringsseq`, `waitgroupgo` and more. Go 1.27 added `atomictypes`, `embedlit`, `slicesbackward` and `unsafefuncs`, removed `fmtappendf`, and renamed `waitgroup` to `waitgroupgo`.",
    "Here is a real run on a small package written in an older style (Go 1.27.5, module declares `go 1.27`):",
    fence(`--- report.go (old)
+++ report.go (new)
@@ -1,7 +1,7 @@
 package report
 
 import (
-	"sort"
+	"slices"
 	"strings"
 	"sync"
 )
@@ -10,37 +10,27 @@
 	out := make(map[string]int)
 	var mu sync.Mutex
 	var wg sync.WaitGroup
-	for i := 0; i < len(lines); i++ {
+	for i := range lines {
 		line := lines[i]
-		wg.Add(1)
-		go func() {
-			defer wg.Done()
+		wg.Go(func() {
 			if strings.HasPrefix(line, "#") {
 				return
 			}
-			n := len(line)
-			if n > limit {
-				n = limit
-			}
+			n := min(len(line), limit)
 			mu.Lock()
 			out[line] = n
 			mu.Unlock()
-		}()
+		})
 	}
 	wg.Wait()
 	return out
 }
 
 func Has(xs []string, x string) bool {
-	for _, v := range xs {
-		if v == x {
-			return true
-		}
-	}
-	return false
+	return slices.Contains(xs, x)
 }
 
 func Sorted(xs []string) []string {
-	sort.Slice(xs, func(i, j int) bool { return xs[i] < xs[j] })
+	slices.Sort(xs)
 	return xs
 }`, 'diff'),
    "Each hunk is one modernizer: `rangeint` (and it simplified `len(lines)` to `lines`), `waitgroupgo`, `minmax`, `slicescontains` and `slicessort`. The import of `sort` became `slices` because nothing else used `sort`.",
    "### Why fixes are safe",
    "A modernizer only fires when the rewrite provably keeps behavior: `rangeint` checks that the loop variable isn't modified in the body and the limit isn't changed by the loop; `slicessort` only applies to `sort.Slice` calls whose less function is a plain `<` on the elements. Modernizers also respect the **file's Go version**: they won't suggest `for range n` in a module that declares `go 1.21`, because the feature wouldn't compile there.",
    "### How the edits are applied",
    "Each analyzer reports diagnostics with `SuggestedFix` text edits (byte range plus replacement). The driver checks that edits don't conflict, applies them to the original bytes from the end of the file backwards (so earlier offsets stay valid), fixes up imports and formats the file. Working on text rather than reprinting the AST is what keeps comments and layout intact.",
  ),
  deepDive: md(
    "### //go:fix inline for your own APIs",
    "Mark a function or constant whose body is the replacement callers should use. Here is a library with three deprecated names:",
    fence(`package old

import "strings"

// Deprecated: use strings.ToUpper.
//
//go:fix inline
func Upper(s string) string { return strings.ToUpper(s) }

// Deprecated: use DefaultTimeoutSeconds.
//
//go:fix inline
const Timeout = DefaultTimeoutSeconds

const DefaultTimeoutSeconds = 30

// Deprecated: use NewClient(addr, true).
//
//go:fix inline
func NewSecureClient(addr string) *Client { return NewClient(addr, true) }

type Client struct{}

func NewClient(addr string, tls bool) *Client { return &Client{} }`),
    "Running `go fix -diff ./...` in a module that calls them (recorded, Go 1.27.5):",
    fence(`--- app/app.go (old)
+++ app/app.go (new)
@@ -2,11 +2,12 @@
 
 import (
 	"fmt"
+	"strings"
 
 	"example.com/fixi/old"
 )
 
 func Run() {
-	c := old.NewSecureClient("db:5432")
-	fmt.Println(old.Upper("ok"), old.Timeout, c)
+	c := old.NewClient("db:5432", true)
+	fmt.Println(strings.ToUpper("ok"), old.DefaultTimeoutSeconds, c)
 }`, 'diff'),
    "The inliner substituted arguments for parameters, added the `strings` import, and replaced the constant with the one it aliases. It is careful about semantics: if an argument has side effects or is used more than once, it introduces a variable rather than duplicating the expression. It also leaves a call alone when inlining would change behavior.",
    "### Good uses of the directive",
    "- Renames and moves: `func OldName(x T) R { return NewName(x) }`.\n- Default arguments: `func Dial(addr string) *Conn { return DialOpts(addr, Options{}) }`.\n- Deprecated constants: `const Timeout = DefaultTimeout`.",
    "Only mark functions whose body is a direct, simple expression of the new API. For anything with real logic, write a `// Deprecated:` comment and let humans migrate.",
    "### Adopting modernizers in a codebase",
    "Run `go fix -diff ./...` first and read the result. Apply in a dedicated commit with no other changes, so reviewers can check it mechanically. Then, optionally, add `go fix -diff ./...` to CI so new code stays modern; gopls also shows the same modernizer suggestions in the editor.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"go/ast"
	"go/format"
	"go/parser"
	"go/token"
	"slices"
)

// A TextEdit replaces src[Start:End] with New, like analysis.TextEdit.
type TextEdit struct {
	Start, End int
	New        string
}

// rangeInt finds \`for i := 0; i < n; i++\` loops and suggests
// \`for i := range n\` (Go 1.22). The real modernizer also checks that
// the loop body never assigns i; this sketch skips that check.
func rangeInt(fset *token.FileSet, f *ast.File, src []byte) []TextEdit {
	var edits []TextEdit
	off := func(p token.Pos) int { return fset.Position(p).Offset }
	ast.Inspect(f, func(n ast.Node) bool {
		loop, ok := n.(*ast.ForStmt)
		if !ok || loop.Init == nil || loop.Cond == nil || loop.Post == nil {
			return true
		}
		init, ok := loop.Init.(*ast.AssignStmt)
		if !ok || init.Tok != token.DEFINE || len(init.Lhs) != 1 {
			return true
		}
		i, ok := init.Lhs[0].(*ast.Ident)
		if lit, isLit := init.Rhs[0].(*ast.BasicLit); !ok || !isLit || lit.Value != "0" {
			return true
		}
		cond, ok := loop.Cond.(*ast.BinaryExpr)
		if !ok || cond.Op != token.LSS || !isIdent(cond.X, i.Name) {
			return true
		}
		post, ok := loop.Post.(*ast.IncDecStmt)
		if !ok || post.Tok != token.INC || !isIdent(post.X, i.Name) {
			return true
		}
		limit := string(src[off(cond.Y.Pos()):off(cond.Y.End())])
		edits = append(edits, TextEdit{
			Start: off(init.Pos()),
			End:   off(post.End()),
			New:   i.Name + " := range " + limit,
		})
		return true
	})
	return edits
}

func isIdent(e ast.Expr, name string) bool {
	id, ok := e.(*ast.Ident)
	return ok && id.Name == name
}

// apply applies non-overlapping edits from last to first, so earlier
// offsets stay valid, then gofmts the result.
func apply(src []byte, edits []TextEdit) ([]byte, error) {
	slices.SortFunc(edits, func(a, b TextEdit) int { return b.Start - a.Start })
	out := slices.Clone(src)
	for _, e := range edits {
		out = slices.Concat(out[:e.Start], []byte(e.New), out[e.End:])
	}
	return format.Source(out)
}

const src = \`package report

func Sum(xs []int) int {
	total := 0
	for i := 0; i < len(xs); i++ {
		total += xs[i]
	}
	for j := 1; j < 10; j++ {
		total += j
	}
	return total
}
\`

func main() {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "report.go", src, parser.ParseComments)
	if err != nil {
		fmt.Println(err)
		return
	}
	edits := rangeInt(fset, f, []byte(src))
	for _, e := range edits {
		fmt.Printf("edit %d-%d -> %q\\n", e.Start, e.End, e.New)
	}
	out, err := apply([]byte(src), edits)
	if err != nil {
		fmt.Println(err)
		return
	}
	fmt.Print(string(out))
}`,
    expectedOutput: `edit 58-82 -> "i := range len(xs)"
package report

func Sum(xs []int) int {
	total := 0
	for i := range len(xs) {
		total += xs[i]
	}
	for j := 1; j < 10; j++ {
		total += j
	}
	return total
}`,
  },
  walkthrough: [
    { lines: [12, 16], text: "A text edit is a byte range in the original source plus replacement text, the same idea as `analysis.TextEdit` (which uses `token.Pos` values instead of offsets)." },
    { lines: [18, 59], text: "A sketch of the `rangeint` modernizer. It pattern-matches the three clauses: `i := 0`, `i < limit` and `i++`. The second loop starts at 1, so it doesn't match. The real analyzer also verifies the body never assigns `i` and that `limit` can't change, and rewrites `len(xs)` to `xs`." },
    { lines: [45, 50], text: "The edit replaces the whole `init; cond; post` header with `i := range <limit>`, copying the limit expression's original text so comments and spelling are preserved." },
    { lines: [61, 70], text: "Edits are applied from the end of the file backwards: applying an earlier edit first would shift every later offset. `format.Source` then gofmts the result, as `go fix` does." },
    { lines: [86, 103], text: "Parse, collect edits, show them, apply them and print the new source: the same pipeline as `go fix -diff`, in miniature." },
  ],
  mistakes: [
    {
      title: 'Mixing modernization with feature work',
      wrong: `git commit -am "add export endpoint, also ran go fix"`,
      right: `go fix ./... && go test ./... && git commit -am "all: apply go fix modernizers"
# then the feature, in its own commit`,
      explanation: "A mechanical rewrite touching hundreds of lines hides the real change from reviewers and makes `git blame` and reverts painful. Keep modernization commits separate and purely mechanical.",
    },
    {
      title: 'Marking a function with logic as //go:fix inline',
      wrong: `// Deprecated: use Connect.
//
//go:fix inline
func Open(addr string) (*Conn, error) {
	if addr == "" {
		addr = defaultAddr
	}
	return Connect(addr)
}`,
      right: `// Deprecated: use Connect(addr), passing defaultAddr explicitly if needed.
func Open(addr string) (*Conn, error) { … }`,
      explanation: "Inlining copies the body into every caller. For a multi-statement body that spreads logic around the codebase and produces surprising rewrites. Use the directive only for simple forwarding wrappers and constant aliases.",
    },
    {
      title: 'Expecting modernizers to use features newer than your go.mod allows',
      wrong: `// go.mod: go 1.21
// "Why didn't go fix turn my loops into for range n?"`,
      right: `// Raise the go line deliberately (go get go@1.22 or later),
// then run go fix again.`,
      explanation: "Range over integers needs Go 1.22, so modernizers won't suggest it for a module that declares `go 1.21`: the result wouldn't compile for that language version. Upgrading the `go` line is a separate decision with consequences for your users.",
    },
  ],
  bestPractices: [
    "Preview with `go fix -diff ./...`, then apply in a separate, mechanical commit and run the tests.",
    "Add `go fix -diff ./...` to CI if you want new code to stay modern.",
    "Ship `//go:fix inline` on deprecated forwarding functions and constants so users can migrate with one command.",
    "Keep inlinable wrappers to a single call or expression of the new API.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What does `go fix -diff ./...` do in Go 1.27?',
      options: [
        'Applies all fixes and prints a summary',
        'Prints the suggested fixes as a unified diff without changing files, exiting non-zero if there are any',
        'Compares the module with the previous Go release',
        'Fixes compile errors',
      ],
      answer: 1,
      explanation: "`-diff` prints patches instead of applying them, and the non-zero exit status makes it usable as a CI check.",
    },
    {
      kind: 'mcq',
      prompt: 'Why are a file\'s fixes applied from the last edit to the first?',
      options: [
        'Because go/ast stores nodes in reverse order',
        'Because each edit can change the length of the text, which would shift the byte offsets of every later edit',
        'To keep imports sorted',
        'It doesn\'t matter; any order works',
      ],
      answer: 1,
      explanation: "Edits are expressed as offsets in the original source. Applying from the end keeps all not-yet-applied offsets valid.",
    },
    {
      kind: 'findbug',
      prompt: 'A library wants callers migrated automatically from `Fetch(url)` to `Get(ctx, url)` with `context.Background()`, but go fix never rewrites the callers. Click the line that prevents it.',
      code: `package client

import "context"

// Deprecated: use Get.
// go:fix inline
func Fetch(url string) ([]byte, error) {
	return Get(context.Background(), url)
}

func Get(ctx context.Context, url string) ([]byte, error) {
	return nil, nil
}`,
      bugLines: [6],
      explanation: "Directives must be written `//go:fix inline`, with no space after `//`. With the space it's an ordinary comment. Like other directives, it should also be separated from the doc text by a `//` line.",
    },
    {
      kind: 'mcq',
      prompt: 'Which rewrite would a behavior-preserving modernizer **not** make automatically?',
      options: [
        '`interface{}` to `any`',
        '`if a < b { m = a } else { m = b }` to `m := min(a, b)` for integers',
        '`sort.Slice(xs, func(i, j int) bool { return xs[i].Age < xs[j].Age })` to `slices.Sort(xs)`',
        'A 3-clause loop `for i := 0; i < n; i++` with an unmodified `i` to `for i := range n`',
      ],
      answer: 2,
      explanation: "`slices.Sort` sorts by the element's natural order, which doesn't exist for a struct. The `slicessort` modernizer only fires for basic element types compared with a plain `<` on the elements themselves.",
    },
  ],
  exercises: [
    {
      id: 'l6-tooling-go-fix-ex1',
      title: 'Write the "any" modernizer',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `ModernizeAny(src string) (string, error)`: a small version of go fix's `any` modernizer.",
        "- Replace every **empty** interface type `interface{}` with `any`: in parameters, results, map keys and values, slices, variadics.\n- Leave interfaces with methods (`interface{ String() string }`) or type elements (`interface{ ~int | ~float64 }`) unchanged.\n- Work with text edits on the original source (so comments survive), then return the `go/format`-formatted result.\n- Return the parse error for invalid input.",
      ),
      starter: `package main

import (
	"fmt"
	"go/parser"
	"go/token"
)

// ModernizeAny rewrites every empty interface type \`interface{}\` in src
// to \`any\` and returns the gofmt-formatted result. Interfaces that declare
// methods or type elements are left alone.
func ModernizeAny(src string) (string, error) {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "input.go", src, parser.ParseComments)
	if err != nil {
		return "", err
	}
	_ = f
	// TODO:
	// 1. Find every *ast.InterfaceType with no methods or type elements.
	// 2. Turn each one's Pos()/End() into byte offsets with fset.Position.
	// 3. Replace those byte ranges with "any", last range first.
	// 4. Return the result formatted with format.Source.
	return src, nil
}

func main() {
	out, err := ModernizeAny("package p\\n\\nvar x interface{}\\n")
	fmt.Print(out, err)
}`,
      solution: `package main

import (
	"fmt"
	"go/ast"
	"go/format"
	"go/parser"
	"go/token"
	"slices"
)

// ModernizeAny rewrites every empty interface type \`interface{}\` in src
// to \`any\` and returns the gofmt-formatted result. Interfaces that declare
// methods or type elements are left alone.
func ModernizeAny(src string) (string, error) {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "input.go", src, parser.ParseComments)
	if err != nil {
		return "", err
	}
	type edit struct{ start, end int }
	var edits []edit
	ast.Inspect(f, func(n ast.Node) bool {
		it, ok := n.(*ast.InterfaceType)
		if ok && len(it.Methods.List) == 0 {
			edits = append(edits, edit{
				start: fset.Position(it.Pos()).Offset,
				end:   fset.Position(it.End()).Offset,
			})
		}
		return true
	})
	// Apply from the end of the file backwards so offsets stay valid.
	slices.SortFunc(edits, func(a, b edit) int { return b.start - a.start })
	out := []byte(src)
	for _, e := range edits {
		out = slices.Concat(out[:e.start], []byte("any"), out[e.end:])
	}
	formatted, err := format.Source(out)
	return string(formatted), err
}

func main() {
	out, err := ModernizeAny("package p\\n\\nvar x interface{}\\n")
	fmt.Print(out, err)
}`,
      hints: [
        "Every `interface{ ... }` in the AST is an `*ast.InterfaceType`. It is empty when `len(it.Methods.List) == 0` (type elements are also stored in `Methods.List`).",
        "`fset.Position(it.Pos()).Offset` and `fset.Position(it.End()).Offset` give the byte range to replace.",
        "Sort the edits by start offset, descending, and splice `\"any\"` in with `slices.Concat(out[:start], []byte(\"any\"), out[end:])`. Finish with `format.Source`.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

const input = \`package p

import "fmt"

// Printer prints anything.
type Printer interface {
	Print(v interface{}) error
}

type Stringer interface{ String() string }

func Log(args ...interface{}) {
	fmt.Println(args...)
}

var cache = map[string]interface{}{}

func Keys(m map[interface{}][]interface{}) []interface{} { return nil }

type Number interface{ ~int | ~float64 }
\`

const want = \`package p

import "fmt"

// Printer prints anything.
type Printer interface {
	Print(v any) error
}

type Stringer interface{ String() string }

func Log(args ...any) {
	fmt.Println(args...)
}

var cache = map[string]any{}

func Keys(m map[any][]any) []any { return nil }

type Number interface{ ~int | ~float64 }
\`

func TestModernizeAny(t *testing.T) {
	got, err := ModernizeAny(input)
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("got:\\n%s\\nwant:\\n%s", got, want)
	}
}

func TestAlreadyModern(t *testing.T) {
	src := "package p\\n\\nvar x any\\n"
	got, err := ModernizeAny(src)
	if err != nil || got != src {
		t.Fatalf("ModernizeAny(%q) = %q, %v; want it unchanged", src, got, err)
	}
}

func TestParseError(t *testing.T) {
	if _, err := ModernizeAny("package p\\nvar x interface{"); err == nil {
		t.Fatal("expected a parse error")
	}
}` },
      expectedOutputDescription: '`TestModernizeAny`, `TestAlreadyModern` and `TestParseError` pass.',
    },
  ],
  summary: [
    'Since Go 1.26, go fix runs modernizers built on the go/analysis framework; -diff previews them.',
    'Modernizers only rewrite when behavior is preserved and the file\'s Go version allows the new feature.',
    '//go:fix inline lets library authors ship automated migrations for deprecated functions and constants.',
    'Fixes are text edits applied back to front and then formatted, which keeps comments and layout intact.',
  ],
  furtherReading: [
    { title: 'Go 1.26 release notes: Go command (go fix)', url: 'https://go.dev/doc/go1.26#go-command', kind: 'official' },
    { title: 'Command fix', url: 'https://pkg.go.dev/cmd/fix', kind: 'official' },
    { title: 'Package modernize (analyzer docs)', url: 'https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/modernize', kind: 'package' },
    { title: 'Package inline (//go:fix inline)', url: 'https://pkg.go.dev/golang.org/x/tools/go/analysis/passes/inline', kind: 'package' },
  ],
  thinking: {
    model:
      'go fix is a codemod that may change how code reads but never what it does, and only within the Go version each file is allowed to use. Treat its output like any reviewed refactor: its own commit, tests green, nothing else mixed in.',
    questions: [
      'Which Go version does go.mod declare, and so which features may the fixes use?',
      'Is this change only modernization, so a reviewer can skim it quickly?',
      'Would the tests catch a behavior change if a fix turned out wrong?',
      'For my own deprecated API, is the old function a pure forwarder that `//go:fix inline` can safely expand?',
    ],
    approach: [
      'Start from a clean working tree and preview with `go fix -diff`.',
      'Apply the fixes in a separate commit, or one commit per analyzer in a large repository.',
      'Run the full test suite and vet, and skim the diff for anything surprising.',
      'For a library API, reduce the deprecated function to one call to its replacement, add `//go:fix inline`, and release.',
    ],
    rulesOfThumb: [
      'Never mix modernization with feature work in one change.',
      'Mark a function `//go:fix inline` only when its body is a single forwarding call or expression.',
      'Raising the go directive in go.mod unlocks more modernizers; do the bump and the fixes as separate steps.',
    ],
    misconceptions: [
      {
        myth: 'go fix is risky because it rewrites your code.',
        reality: 'Modernizers rewrite only where behavior is preserved; run the tests anyway, as with any refactor.',
      },
      {
        myth: 'go fix upgrades code to the newest Go features.',
        reality: "It respects each file's Go version from go.mod and build constraints and never uses newer features.",
      },
    ],
    models: ['change-one-thing', 'reversible-decisions', 'short-feedback-loops'],
  },
}
