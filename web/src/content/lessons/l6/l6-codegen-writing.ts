import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6d.ts'

export const lesson: Lesson = {
  id: 'l6-codegen-writing',
  moduleId: 'l6-m30-code-generation',
  title: 'Writing a generator',
  minutes: 16,
  glossary: ['go-generate', 'generated-code-header', 'gofmt', 'stringer'],
  objectives: [
    'Structure a generator as parse input, build a data model, render, format',
    'Extract a model from Go source with go/parser and go/ast (including the iota const pattern)',
    'Render code with text/template and control whitespace with {{- and -}}',
    'Run go/format.Source on the output so generated code is gofmt-clean and syntax errors show up immediately',
  ],
  skills: ['production', 'fundamentals'],
  intro: md(
    "Most generators have the same four stages. **Parse** the input: Go source, a schema file, a SQL file. **Build a model**: a small struct holding exactly what the output needs (type name, constant names, fields). **Render** the model with `text/template` (or a `bytes.Buffer` and `fmt.Fprintf`). **Format** the result with `go/format.Source`, which gofmts it and fails loudly if the output isn't valid Go.",
    "Keeping the stages separate is what makes generators maintainable: the template never touches the AST, the parser never thinks about output formatting, and each stage is testable on its own. Everything here runs in memory, so the example and exercise run in the sandbox as real programs.",
  ),
  analogy: md(
    "A generator is a mail-merge. The parser reads the address book (input), the model is the list of fields you merge (name, street), the template is the letter with blanks, and `go/format` is the typesetter who fixes spacing and refuses to print a letter with a sentence missing its end.",
  ),
  internals: md(
    "### text/template essentials (library contract)",
    "- `{{.Field}}` prints a field of the data; `{{range .Names}}…{{end}}` loops, with `.` rebound to each element; `{{range $i, $n := .Names}}` gives an index; `{{if $i}}, {{end}}` emits a separator before every element but the first.\n- **Whitespace trimming**: `{{-` removes all whitespace (including newlines) immediately before the action, and `-}}` removes it after. That's how you keep template source readable while controlling the output's line structure.\n- `text/template` does **no escaping**. `html/template` would escape `\"` and `<`, which corrupts Go code. Always use `text/template` for code, and quote string values deliberately (for example with `printf \"%q\"`).\n- `template.Must` panics on a parse error; fine for templates that are package constants, since a broken template is a bug you see on the first run.",
    "### go/format",
    "`format.Source(src []byte) ([]byte, error)` parses the bytes as a Go file and prints them in canonical gofmt style. You can therefore render sloppy whitespace (everything on one line, odd indentation) and let `format.Source` fix it. If the generated code has a syntax error, it returns an error with a position, and you print it **along with the unformatted output** so you can see the broken line. Note that formatting doesn't type-check: undefined names are only caught when the package compiles.",
    "### Modeling iota enums",
    "In a `const (...)` block, a spec with no type and no value repeats the previous spec's type and expression: `Paid` and `Shipped` below are `Status` values without saying so. A generator therefore has to track \"the current type\" across specs, as `enumConsts` does. A fully robust generator would type-check the package with `go/types` (via `golang.org/x/tools/go/packages`) and ask each constant's type and value directly, which is what `stringer` does.",
  ),
  deepDive: md(
    "### Writing the file",
    "A real generator writes to a file named after the input (`status_string.go`) in the package directory (go generate runs the command there). Write the whole file at once, and only after formatting succeeds:",
    fence(`out, err := format.Source(buf.Bytes())
if err != nil {
	// Write the raw output somewhere to debug it, but don't replace the real file.
	log.Fatalf("formatting generated code: %v\\n%s", err, buf.Bytes())
}
if err := os.WriteFile(*output, out, 0o644); err != nil {
	log.Fatal(err)
}`),
    "### Determinism",
    "Generated output must be byte-for-byte identical on every run, or the CI \"no diff after go generate\" check flaps. Never range over a map without sorting keys, and don't embed timestamps, absolute paths or tool versions that vary by machine.",
    "### Testing a generator",
    "Golden-file tests: feed fixed inputs, compare the output with checked-in `testdata/*.golden` files, and offer an `-update` flag that rewrites them. Also compile the output in a test (write it into a temporary module and run `go build` or `go vet`), because formatting alone doesn't catch type errors.",
    "### Templates or printf?",
    "Templates read well when output is mostly fixed text with a few holes. When logic dominates (nested conditions, recursion over types), building the output with a `bytes.Buffer` and `fmt.Fprintf`, then formatting, is often clearer. `stringer` itself uses `fmt.Fprintf` into a buffer.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bytes"
	"fmt"
	"go/ast"
	"go/format"
	"go/parser"
	"go/token"
	"text/template"
)

const input = \`package orders

type Status int

const (
	Pending Status = iota
	Paid
	Shipped
)
\`

// enumConsts returns the constants declared with type typ, in order.
// It handles the iota pattern: specs with no type and no value inherit it.
func enumConsts(f *ast.File, typ string) []string {
	var names []string
	for _, decl := range f.Decls {
		gd, ok := decl.(*ast.GenDecl)
		if !ok || gd.Tok != token.CONST {
			continue
		}
		inEnum := false
		for _, spec := range gd.Specs {
			vs := spec.(*ast.ValueSpec)
			if vs.Type != nil || vs.Values != nil { // not an implicit repetition
				id, ok := vs.Type.(*ast.Ident)
				inEnum = ok && id.Name == typ
			}
			if inEnum {
				for _, n := range vs.Names {
					names = append(names, n.Name)
				}
			}
		}
	}
	return names
}

var tmpl = template.Must(template.New("enum").Parse(\`// Code generated by "enumgen -type={{.Type}}"; DO NOT EDIT.

package {{.Package}}

import "fmt"

func (v {{.Type}}) String() string {
	switch v {
{{- range .Names}}
	case {{.}}: return "{{.}}"
{{- end}}
	}
	return fmt.Sprintf("{{.Type}}(%d)", int(v))
}

// Parse{{.Type}} is the inverse of String.
func Parse{{.Type}}(s string) ({{.Type}}, error) {
	switch s {
{{- range .Names}}
	case "{{.}}": return {{.}}, nil
{{- end}}
	}
	return 0, fmt.Errorf("invalid {{.Type}} %q", s)
}
\`))

func main() {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "orders.go", input, 0)
	if err != nil {
		fmt.Println(err)
		return
	}
	data := struct {
		Package, Type string
		Names         []string
	}{f.Name.Name, "Status", enumConsts(f, "Status")}

	var buf bytes.Buffer
	if err := tmpl.Execute(&buf, data); err != nil {
		fmt.Println(err)
		return
	}
	src, err := format.Source(buf.Bytes())
	if err != nil {
		fmt.Println("generated invalid Go:", err)
		return
	}
	fmt.Print(string(src))
}`,
    expectedOutput: `// Code generated by "enumgen -type=Status"; DO NOT EDIT.

package orders

import "fmt"

func (v Status) String() string {
	switch v {
	case Pending:
		return "Pending"
	case Paid:
		return "Paid"
	case Shipped:
		return "Shipped"
	}
	return fmt.Sprintf("Status(%d)", int(v))
}

// ParseStatus is the inverse of String.
func ParseStatus(s string) (Status, error) {
	switch s {
	case "Pending":
		return Pending, nil
	case "Paid":
		return Paid, nil
	case "Shipped":
		return Shipped, nil
	}
	return 0, fmt.Errorf("invalid Status %q", s)
}`,
  },
  walkthrough: [
    { lines: [13, 22], text: "The input: a normal Go file with an iota enum. A real generator would read the package's files from disk." },
    { lines: [24, 48], text: "**Parse and model.** Walk `const` declarations. A spec with an explicit type or value decides whether we are in the enum (`Max = 10` would be an untyped constant, not a `Status`). Specs with neither (`Paid`, `Shipped`) repeat the previous spec and inherit its type, mirroring the language rule. The model is just a slice of names." },
    { lines: [50, 74], text: "**Render.** The template writes the header, package clause and two functions. `{{- range .Names}}` trims the newline before each case so the output has no blank lines, and `case X: return \"X\"` is deliberately written on one line: formatting will fix the layout." },
    { lines: [76, 92], text: "Parse the input, fill the model (`f.Name.Name` is the package name), and execute the template into a buffer." },
    { lines: [93, 99], text: "**Format.** `format.Source` splits each `case X: return …` onto two lines and normalizes indentation. If the template had produced invalid Go, we'd get an error here instead of a broken file." },
  ],
  mistakes: [
    {
      title: 'Using html/template for Go code',
      wrong: `import "html/template"

// {{.Value}} with Value = "a<b" renders as "a&lt;b"`,
      right: `import "text/template"`,
      explanation: "`html/template` escapes values for HTML contexts: rendering `a<b & \"c\"` into `x := \"{{.}}\"` produced `x := \"a&lt;b &amp; &#34;c&#34;\"` (Go 1.27.5). The generated Go is wrong in ways that may even compile. Code generators must use `text/template`.",
    },
    {
      title: 'Writing unformatted output, or skipping the format error',
      wrong: `tmpl.Execute(&buf, data)
os.WriteFile("status_string.go", buf.Bytes(), 0o644)`,
      right: `if err := tmpl.Execute(&buf, data); err != nil {
	return err
}
out, err := format.Source(buf.Bytes())
if err != nil {
	return fmt.Errorf("generated invalid Go: %w\\n%s", err, buf.Bytes())
}
os.WriteFile("status_string.go", out, 0o644)`,
      explanation: "Unformatted output makes every regeneration produce noisy diffs and fails `gofmt -l` checks. Skipping the error means a template bug writes a broken file that only fails later at compile time, far from the cause.",
    },
    {
      title: 'Ranging over a map in a template',
      wrong: `{{range $name, $value := .ConstMap}}
	{{$name}} = {{$value}}
{{end}}`,
      right: `// Build a sorted slice in Go, and range over that:
names := slices.Sorted(maps.Keys(constMap))`,
      explanation: "`text/template` actually visits map keys in sorted order, but only for basic key types, and code that later switches to `range` in Go loses that. Building an explicitly ordered slice in the model makes the order a visible decision and keeps output deterministic.",
    },
    {
      title: 'Generating invalid identifiers from input',
      wrong: `// input value "in-progress" becomes:
case In-progress: return "In-progress"`,
      right: `// Map input to valid identifiers in the model stage, and
// check them: token.IsIdentifier(name) && !token.IsKeyword(name)`,
      explanation: "Schema values often contain dashes, spaces or keywords (`type`, `func`). Sanitize and validate names while building the model; `go/token` has `IsIdentifier`, `IsKeyword` and `IsExported` for this.",
    },
  ],
  bestPractices: [
    "Keep the stages separate: parse, then build a small model struct, then render, then format.",
    "Use `text/template` (never `html/template`) and trim whitespace with `{{-` / `-}}`.",
    "Always run `go/format.Source`, and print the raw output when it fails.",
    "Make output deterministic: sorted inputs, no timestamps or machine-specific paths.",
    "Test generators with golden files, and compile the generated code in tests.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Whitespace control in text/template. What is printed?',
      code: `package main

import (
	"os"
	"text/template"
)

func main() {
	t := template.Must(template.New("t").Parse(
		"[{{range .}}{{.}},{{end}}]\\n[{{- range . }} {{.}} {{- end}}]\\n"))
	t.Execute(os.Stdout, []string{"a", "b"})
}`,
      answer: `[a,b,]
[ a b]`,
      explanation: "The first range prints each element followed by a comma. In the second, `{{-` before `range` trims nothing (no whitespace precedes it), each iteration emits the space before `{{.}}` plus the element, and `{{- end}}` trims the space after the element. So each element is preceded by exactly one space.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `format.Source` do if the generated code has a syntax error?',
      options: [
        'Fixes the error automatically',
        'Returns an error describing the position of the problem',
        'Formats what it can and silently drops the rest',
        'Panics',
      ],
      answer: 1,
      explanation: "It must parse the source to format it, so invalid syntax yields an error with a line and column. It does not type-check, so undefined names still pass.",
    },
    {
      kind: 'findbug',
      prompt: 'Rendering the name `a<b` produces `return "a&lt;b"` in the generated file. Click the line to fix.',
      code: `package main

import (
	"bytes"
	"go/format"
	"html/template"
)

var tmpl = template.Must(template.New("t").Parse(
	"package p\\nfunc name() string { return \\"{{.}}\\" }\\n"))

func render(name string) ([]byte, error) {
	var buf bytes.Buffer
	if err := tmpl.Execute(&buf, name); err != nil {
		return nil, err
	}
	return format.Source(buf.Bytes())
}`,
      bugLines: [6],
      explanation: "`html/template` escapes values for HTML: `<` becomes `&lt;`, `&` becomes `&amp;` and `\"` becomes `&#34;`. Code generation needs `text/template`, which writes values verbatim.",
    },
    {
      kind: 'mcq',
      prompt: 'In `const ( A Kind = iota; B; C )`, how should a generator determine that B and C are of type Kind when walking the AST?',
      options: [
        'B and C have Type set to Kind in their ValueSpec',
        'Carry the type from the last spec that had one, because a spec without type and value repeats the previous one (or type-check with go/types)',
        'Assume every constant in the file is a Kind',
        'It cannot be determined from source',
      ],
      answer: 1,
      explanation: "In the AST, `B` and `C` have no `Type` and no `Values`; the language's implicit repetition rule gives them `Kind`. Either replicate that rule, as `enumConsts` does, or ask `go/types` for each constant's type.",
    },
  ],
  exercises: [
    {
      id: 'l6-codegen-writing-ex1',
      title: 'Generate a field list for a struct',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "`Generate(src, typ)` parses `src`, finds the struct type `typ` and renders a file declaring `var <typ>Fields = []string{...}`. Two things are missing:",
        "1. Only **exported** field names belong in the list (`password` must be skipped). Embedded fields (which have no names) are already skipped.\n2. The output must be **gofmt-formatted** with `go/format`, and a formatting error must be returned.",
        "The test compares the output byte for byte with the expected file.",
      ),
      starter: `package main

import (
	"bytes"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"text/template"
)

var tmpl = template.Must(template.New("fields").Parse(\`// Code generated by "fieldgen -type={{.Type}}"; DO NOT EDIT.

package {{.Package}}

// {{.Type}}Fields lists the exported fields of {{.Type}} in declaration order.
var {{.Type}}Fields = []string{ {{range .Fields}}"{{.}}" , {{end}} }
\`))

// Generate parses src, finds the struct type named typ, and returns
// gofmt-formatted Go source declaring <typ>Fields: the names of its
// exported, non-embedded fields in declaration order.
func Generate(src, typ string) (string, error) {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "input.go", src, parser.SkipObjectResolution)
	if err != nil {
		return "", err
	}
	var st *ast.StructType
	ast.Inspect(f, func(n ast.Node) bool {
		if ts, ok := n.(*ast.TypeSpec); ok && ts.Name.Name == typ {
			st, _ = ts.Type.(*ast.StructType)
		}
		return st == nil
	})
	if st == nil {
		return "", fmt.Errorf("no struct type %s", typ)
	}
	var fields []string
	for _, field := range st.Fields.List {
		for _, name := range field.Names { // embedded fields have no Names
			fields = append(fields, name.Name) // TODO: only exported names
		}
	}
	var buf bytes.Buffer
	data := struct {
		Package, Type string
		Fields        []string
	}{f.Name.Name, typ, fields}
	if err := tmpl.Execute(&buf, data); err != nil {
		return "", err
	}
	// TODO: the template output isn't gofmt-formatted yet.
	return buf.String(), nil
}

func main() {
	out, err := Generate("package p\\n\\ntype T struct {\\n\\tA, b int\\n\\tC string\\n}\\n", "T")
	fmt.Print(out, err, "\\n")
}`,
      solution: `package main

import (
	"bytes"
	"fmt"
	"go/ast"
	"go/format"
	"go/parser"
	"go/token"
	"text/template"
)

var tmpl = template.Must(template.New("fields").Parse(\`// Code generated by "fieldgen -type={{.Type}}"; DO NOT EDIT.

package {{.Package}}

// {{.Type}}Fields lists the exported fields of {{.Type}} in declaration order.
var {{.Type}}Fields = []string{ {{range .Fields}}"{{.}}" , {{end}} }
\`))

// Generate parses src, finds the struct type named typ, and returns
// gofmt-formatted Go source declaring <typ>Fields: the names of its
// exported, non-embedded fields in declaration order.
func Generate(src, typ string) (string, error) {
	fset := token.NewFileSet()
	f, err := parser.ParseFile(fset, "input.go", src, parser.SkipObjectResolution)
	if err != nil {
		return "", err
	}
	var st *ast.StructType
	ast.Inspect(f, func(n ast.Node) bool {
		if ts, ok := n.(*ast.TypeSpec); ok && ts.Name.Name == typ {
			st, _ = ts.Type.(*ast.StructType)
		}
		return st == nil
	})
	if st == nil {
		return "", fmt.Errorf("no struct type %s", typ)
	}
	var fields []string
	for _, field := range st.Fields.List {
		for _, name := range field.Names { // embedded fields have no Names
			if name.IsExported() {
				fields = append(fields, name.Name)
			}
		}
	}
	var buf bytes.Buffer
	data := struct {
		Package, Type string
		Fields        []string
	}{f.Name.Name, typ, fields}
	if err := tmpl.Execute(&buf, data); err != nil {
		return "", err
	}
	out, err := format.Source(buf.Bytes())
	return string(out), err
}

func main() {
	out, err := Generate("package p\\n\\ntype T struct {\\n\\tA, b int\\n\\tC string\\n}\\n", "T")
	fmt.Print(out, err, "\\n")
}`,
      hints: [
        "`*ast.Ident` has an `IsExported()` method; only append names for which it is true.",
        "After `tmpl.Execute`, call `format.Source(buf.Bytes())` (import `go/format`) and return `string(out), err`.",
        "The template is deliberately sloppy (`\"ID\" , \"Name\" ,` with a trailing comma). You don't need to touch it: `format.Source` turns it into `{\"ID\", \"Name\"}`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"go/parser"
	"go/token"
	"testing"
)

const input = \`package users

import "time"

type User struct {
	ID          int64
	Name, Email string
	password    string
	time.Time   // embedded: skipped
	Tags        []string
}

type Other struct{ X int }
\`

const want = \`// Code generated by "fieldgen -type=User"; DO NOT EDIT.

package users

// UserFields lists the exported fields of User in declaration order.
var UserFields = []string{"ID", "Name", "Email", "Tags"}
\`

func TestGenerate(t *testing.T) {
	got, err := Generate(input, "User")
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("got:\\n%s\\nwant:\\n%s", got, want)
	}
	if _, err := parser.ParseFile(token.NewFileSet(), "gen.go", got, 0); err != nil {
		t.Fatalf("generated code does not parse: %v", err)
	}
}

func TestGenerateErrors(t *testing.T) {
	if _, err := Generate(input, "Missing"); err == nil {
		t.Error("expected an error for a missing type")
	}
	if _, err := Generate("package p\\nfunc (", "T"); err == nil {
		t.Error("expected a parse error")
	}
}` },
      expectedOutputDescription: '`TestGenerate` and `TestGenerateErrors` pass.',
    },
  ],
  summary: [
    'A generator is four stages: parse input, build a minimal model, render, format.',
    'go/parser and go/ast extract models from Go source; remember implicit repetition in const blocks.',
    'text/template renders code; {{- and -}} trim whitespace; never use html/template for code.',
    'go/format.Source gofmts output and rejects syntax errors; compile generated code in tests to catch type errors.',
    'Keep output deterministic so regenerating never produces spurious diffs.',
  ],
  furtherReading: [
    { title: 'Package text/template', url: 'https://pkg.go.dev/text/template', kind: 'package' },
    { title: 'Package go/format', url: 'https://pkg.go.dev/go/format', kind: 'package' },
    { title: 'Go blog: Generating code', url: 'https://go.dev/blog/generate', kind: 'blog' },
    { title: 'stringer source (a real generator)', url: 'https://github.com/golang/tools/blob/master/cmd/stringer/stringer.go', kind: 'repo' },
  ],
  thinking: {
    model:
      'A generator is a tiny compiler: a front end that parses input, a middle that holds only what the output needs, and a back end of template plus go/format. Keep the stages from leaking into each other, and make the output a pure function of the input so regenerating twice gives identical bytes.',
    questions: [
      'What is the smallest model the template needs, and can I build it without the template knowing about the AST?',
      'Is the output deterministic: sorted keys, no maps ranged in templates, no timestamps?',
      'Which inputs could produce an invalid identifier or a Go keyword?',
      'Does the output pass go/format, and does it compile and pass tests?',
    ],
    approach: [
      'Write by hand the exact Go file you want generated for one example input.',
      'Design the model struct from the blanks in that file.',
      'Write the parser that fills the model and test it on its own.',
      'Turn the hand-written file into a text/template, run go/format.Source on the result, and fail loudly on error.',
      'Golden-test the output and compile it in a test to catch type errors.',
    ],
    rulesOfThumb: [
      'Use text/template, never html/template, for code.',
      'Sort everything before rendering; determinism prevents spurious diffs.',
      'Check names from input with go/token.IsIdentifier and IsKeyword before emitting them.',
      'When template logic grows, move it into the model-building stage.',
    ],
    misconceptions: [
      {
        myth: 'go/format will clean up whatever the template prints.',
        reality: 'It formats only valid Go; a syntax error makes it return an error that you must surface.',
      },
      {
        myth: 'If formatting succeeds, the generated code is correct.',
        reality: 'Formatting checks syntax, not types; compile the output in a test.',
      },
    ],
    models: ['boundaries-and-contracts', 'predict-then-check', 'short-feedback-loops'],
  },
}
