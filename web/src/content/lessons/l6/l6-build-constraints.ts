import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

export const lesson: Lesson = {
  id: 'l6-build-constraints',
  moduleId: 'l6-m18-build-constraints',
  title: 'Conditional compilation with //go:build',
  minutes: 14,
  glossary: ['build-constraint', 'go-build', 'cross-compilation'],
  objectives: [
    'Write //go:build expressions with &&, ||, ! and parentheses, and place them correctly',
    'Use GOOS/GOARCH filename suffixes and know which names are not suffixes',
    'Gate code behind custom tags with -tags, including integration tests',
    'Explain how go1.N tags set a per-file language version',
    'Inspect which files a build selects with go list',
  ],
  skills: ['production', 'testing'],
  intro: md(
    "Some code can't be the same on every platform: file locking, terminal handling, system calls, an assembly fast path for one CPU. Go has no preprocessor and no `#ifdef`. Instead, the **go command decides which files belong to a package** before the compiler ever sees them. A file is either in the build or out of it, never half in.",
    "That decision comes from two sources: a `//go:build` line at the top of the file, and the file's name (`_linux.go`, `_arm64.go`, `_test.go`). The rest of this lesson is the syntax, the tags that are set automatically, and the mistakes that make a file silently disappear from (or appear in) a build.",
  ),
  analogy: md(
    "Think of a package as a binder of loose pages, and the build as a photocopier with a filter. Each page has a sticky note on top (\"only for Windows\", \"only with the debug tag\"). Before copying, the filter pulls out the pages whose note doesn't match. The copier, which is the compiler, only ever sees the pages that made it through, and has to make sense of them as one document.",
  ),
  visual: {
    spec: { kind: 'toolchain', props: { command: 'build' } },
    caption: md(
      "Build constraints act in the **load packages** stage, before parsing and type-checking: the go command reads only the header comments of each file, evaluates its constraint against the target (GOOS, GOARCH, tags), and drops non-matching files. Changing GOOS or `-tags` changes the set of files, so the build cache treats it as a different build.",
    ),
  },
  internals: md(
    "### The syntax (go command contract, `go help buildconstraint`)",
    "A constraint is a line comment of the form `//go:build expr`, where `expr` combines tags with `||`, `&&`, `!` and parentheses, with Go's precedence:",
    fence(`//go:build (linux && 386) || (darwin && !cgo)

package mypkg`),
    "It must appear **before the package clause**, preceded only by blank lines and other line comments. By convention a blank line follows it, so it isn't mistaken for package documentation. A file can have only one `//go:build` line. The old `// +build` syntax (Go 1.16 and earlier) is still understood, and `gofmt` adds the equivalent `//go:build` line when it sees one.",
    "### Tags that are set for you",
    "- the target `GOOS` and `GOARCH` (`linux`, `windows`, `amd64`, `arm64`, ...)\n- `unix` if GOOS is Unix-like\n- the compiler: `gc` or `gccgo`\n- `cgo` if cgo is enabled for this build\n- `go1.1` through the current release, e.g. `go1.27`\n- architecture feature levels such as `amd64.v3` (from `GOAMD64`)\n- anything you pass with `-tags a,b`",
    "`ignore` is not special: it's just a tag nobody sets, so `//go:build ignore` excludes a file (often a `go run gen.go` generator) from every normal build.",
    "### Filename suffixes",
    "After stripping `.go` and an optional `_test`, a name ending in `_GOOS`, `_GOARCH` or `_GOOS_GOARCH` gets an implicit constraint: `dns_windows.go`, `sum_arm64.s`, `poll_linux_amd64_test.go`. Only **known GOOS/GOARCH values** count. `_unix` is not a GOOS, so `helpers_unix.go` is built everywhere; and a file named just `windows.go` has no prefix before the suffix, so it is not constrained either.",
    "### go1.N tags set the file's language version",
    "In modules whose `go.mod` says `go 1.21` or later, a `go1.N` term in a file's constraint sets **that file's language version** to the minimum version the expression implies. That works both ways: a file can use newer features than the module's version (`//go:build go1.27` for generic methods behind a fallback), or it can be pinned to older semantics. The example below pins a file to Go 1.21 and gets the pre-1.22 shared loop variable back.",
    "### Seeing what was selected",
    "`go list` shows the decision without building:",
    fence(`$ go list -f '{{.GoFiles}}' .
[debug_off.go main.go platform_linux.go]
$ GOOS=windows go list -f '{{.GoFiles}}' .
[debug_off.go main.go platform_windows.go]
$ GOOS=darwin go list -f '{{.GoFiles}}' .
[debug_off.go main.go platform_other.go]
$ go list -tags debug -f '{{.GoFiles}} ignored={{.IgnoredGoFiles}}' .
[debug_on.go main.go platform_linux.go] ignored=[debug_off.go platform_other.go platform_windows.go]`, 'text'),
    "Recorded with Go 1.27.5 on linux/amd64 for the package in the deep dive.",
  ),
  deepDive: md(
    "### A complete platform-split package",
    "The single-file sandbox can't hold several files, so here is the layout behind the `go list` output above. Each platform function has exactly one definition per target, and there is a fallback so other platforms still compile.",
    fence(`// main.go
package main

import "fmt"

func main() {
	fmt.Println("platform:", platform())
	if debug {
		fmt.Println("debug build")
	}
}

// platform_linux.go     (implicit constraint: linux)
package main

func platform() string { return "linux" }

// platform_windows.go   (implicit constraint: windows)
package main

func platform() string { return "windows" }

// platform_other.go
//go:build !linux && !windows

package main

func platform() string { return "something else" }

// debug_on.go
//go:build debug

package main

const debug = true

// debug_off.go
//go:build !debug

package main

const debug = false`),
    "Recorded runs:",
    fence(`$ go run .
platform: linux
$ go run -tags debug .
platform: linux
debug build`, 'text'),
    "### Integration tests behind a tag",
    "Slow tests that need a real database or network go in files like `store_integration_test.go` with `//go:build integration`. Plain `go test ./...` skips them; CI runs `go test -tags integration ./...`. Recorded:",
    fence(`$ go test -v .
=== RUN   TestPlatform
--- PASS: TestPlatform (0.00s)
PASS
$ go test -v -tags integration .
=== RUN   TestPlatform
--- PASS: TestPlatform (0.00s)
=== RUN   TestAgainstRealDB
    store_integration_test.go:8: would talk to a real database
--- PASS: TestAgainstRealDB (0.00s)
PASS`, 'text'),
    "### Build constraints vs runtime checks",
    "If both branches compile everywhere, a plain `if runtime.GOOS == \"windows\"` is simpler and keeps all code type-checked on every platform. Use build constraints when one branch **can't compile** elsewhere: it calls `syscall` functions or `golang.org/x/sys/windows` APIs that don't exist on other targets, or it's assembly.",
  ),
  example: {
    runnable: true,
    code: `//go:build go1.21

// This file asks for Go 1.21 language semantics,
// even though go.mod says go 1.27.
package main

import (
	"fmt"
	"runtime"
)

func main() {
	var fns []func() int
	for i := 0; i < 3; i++ {
		fns = append(fns, func() int { return i })
	}
	fmt.Println(fns[0](), fns[1](), fns[2]())

	// "gc" is itself a build tag: the compiler in use.
	fmt.Println(runtime.Compiler)
}`,
    expectedOutput: `3 3 3
gc`,
  },
  walkthrough: [
    { lines: [1, 1], text: "The constraint is always satisfied with Go 1.27 (the `go1.21` tag is set for every release from 1.21 on), so the file is built. But because the expression implies a minimum of Go 1.21, the compiler uses **Go 1.21 language semantics** for this file." },
    { lines: [2, 5], text: "A blank line separates the constraint from the package doc comment. The constraint must come before `package`." },
    { lines: [12, 17], text: "Under Go 1.21 rules, a 3-clause `for` loop has one `i` shared by all iterations, so all three closures see its final value: `3 3 3`. Change the tag to `go1.22` (or delete the line) and the same code prints `0 1 2`, because 1.22 gave each iteration its own variable." },
    { lines: [19, 20], text: "`runtime.Compiler` is `gc` for the standard toolchain. That same word is a build tag, so `//go:build gc` selects files only the gc compiler should see." },
  ],
  mistakes: [
    {
      title: 'Putting the constraint after the package clause',
      wrong: `package main

//go:build ignore

func helper() {}`,
      right: `//go:build ignore

package main

func helper() {}`,
      explanation: md(
        "The go command stops looking for constraints at the first non-comment line, so this file is **built**, not ignored. Nothing fails at build time; `go vet` catches it:",
        fence(`misplaced.go:3:1: misplaced //go:build comment`, 'text'),
      ),
    },
    {
      title: 'Expecting _unix.go (or windows.go) to be constrained',
      wrong: `helpers_unix.go   // "only on Unix"?
windows.go        // "only on Windows"?`,
      right: `// helpers_unix.go
//go:build unix

// for windows-only code: anything_windows.go`,
      explanation: "Only known GOOS and GOARCH values count as suffixes, and they need a `_` in front. `unix` is a build **tag** but not a GOOS, so `helpers_unix.go` builds everywhere unless it has `//go:build unix`. A file named exactly `windows.go` is also unconstrained. Recorded `go list` on linux listed both files as part of the build.",
    },
    {
      title: 'No fallback for other platforms',
      wrong: `platform_linux.go    // defines platform()
platform_windows.go  // defines platform()
// nothing for darwin, freebsd, ...`,
      right: `// platform_other.go
//go:build !linux && !windows

package main

func platform() string { return "something else" }`,
      explanation: md(
        "The package builds fine on your machine and in CI, and breaks for the first macOS user. Recorded `GOOS=darwin go build`:",
        fence(`# example.com/sysinfo
./main.go:6:27: undefined: platform`, 'text'),
        "Make the constraints cover every target, and cross-build in CI (`GOOS=darwin go build ./...`) to prove it.",
      ),
    },
    {
      title: 'Malformed expressions',
      wrong: `//go:build linux && || windows`,
      right: `//go:build linux || windows`,
      explanation: md(
        "This one at least fails loudly. `go build` reports:",
        fence(`bad.go: parsing //go:build line: unexpected token ||`, 'text'),
        "Old-style `// +build linux,amd64 darwin` lines used commas for AND and spaces for OR; don't mix that mental model into `//go:build`, which uses Go's operators.",
      ),
    },
  ],
  bestPractices: [
    "Prefer filename suffixes for pure GOOS/GOARCH splits; use `//go:build` for anything more complex, and always provide a fallback file with the negated expression.",
    "Use `if runtime.GOOS == ...` when every branch compiles everywhere; reserve build constraints for code that can't.",
    "Put slow or external-dependency tests behind an `integration` tag and run them explicitly in CI.",
    "Add a CI job that builds for each GOOS/GOARCH you support; constraint bugs only show up on the platform you didn't build.",
    "Use `go list -f '{{.GoFiles}}'` with `GOOS`/`-tags` to see exactly which files a build includes.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'The standard library package `go/build/constraint` parses and evaluates constraints exactly like the go command. What does this print?',
      code: `package main

import (
	"fmt"
	"go/build/constraint"
)

func main() {
	expr, err := constraint.Parse("//go:build (linux && 386) || (darwin && !cgo)")
	if err != nil {
		panic(err)
	}
	for _, tags := range [][]string{
		{"linux", "amd64", "cgo"},
		{"darwin", "arm64"},
		{"darwin", "arm64", "cgo"},
	} {
		ok := expr.Eval(func(tag string) bool {
			for _, t := range tags {
				if t == tag {
					return true
				}
			}
			return false
		})
		fmt.Println(tags, ok)
	}
	v, _ := constraint.Parse("//go:build linux && go1.22")
	fmt.Println(constraint.GoVersion(v))
}`,
      answer: `[linux amd64 cgo] false
[darwin arm64] true
[darwin arm64 cgo] false
go1.22`,
      explanation: "linux/amd64 fails the `386` term. darwin without cgo matches the second group; with cgo it doesn't. `GoVersion` reports the minimum Go version the expression requires, which is also the language version the file would get.",
    },
    {
      kind: 'mcq',
      prompt: 'Building with `GOOS=linux GOARCH=arm64`, which file is **excluded**?',
      options: [
        '`net_unix.go` with no //go:build line',
        '`sum_arm64.go`',
        '`poll_linux_test.go` (during go test)',
        '`fast_amd64.go`',
      ],
      answer: 3,
      explanation: "`_amd64` is a known GOARCH suffix, so `fast_amd64.go` requires amd64. `_unix` is not a GOOS, so `net_unix.go` is unconstrained; the other two match the target.",
    },
    {
      kind: 'findbug',
      prompt: 'This file is meant to build only with `-tags debug`, but it is always built. Click the line that causes it.',
      code: `// Package metrics exports debug counters.
package metrics

//go:build debug

import "expvar"

var Hits = expvar.NewInt("hits")`,
      bugLines: [4],
      explanation: "The constraint comes after the package clause, so it's an ordinary comment. Move it to the top of the file, followed by a blank line. `go vet` reports `misplaced //go:build comment`.",
    },
    {
      kind: 'mcq',
      prompt: '`go.mod` says `go 1.27`. One file begins with `//go:build go1.21`. What happens?',
      options: [
        'The file is excluded, because 1.27 is not 1.21',
        'The file is built with Go 1.21 language semantics (e.g. shared loop variables)',
        'Build error: constraint version lower than go.mod',
        'Nothing: go1.N tags only affect gccgo',
      ],
      answer: 1,
      explanation: "The tag `go1.21` is satisfied by every release from 1.21 on, so the file is built. Since Go 1.21, the minimum version implied by the constraint also sets the file's language version, so this file uses pre-1.22 loop semantics.",
    },
  ],
  exercises: [
    {
      id: 'l6-build-constraints-ex1',
      title: 'Would this file be built?',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Included(line, goos, goarch string, tags []string) (bool, error)`. It reports whether a file whose constraint line is `line` would be built for the given target.",
        "Use `go/build/constraint`: `Parse` the line, then `Eval` it with a function saying which tags are satisfied. For this exercise the satisfied tags are: `goos`, `goarch`, every entry in `tags`, `gc`, and `unix` when `goos` is one of `linux`, `darwin`, `freebsd`, `openbsd`, `netbsd`. Return the parse error for malformed lines.",
      ),
      starter: `package main

import "fmt"

// Included reports whether a file with this //go:build line is built for the target.
func Included(line, goos, goarch string, tags []string) (bool, error) {
	// TODO
	return false, nil
}

func main() {
	ok, err := Included("//go:build linux && !cgo", "linux", "amd64", nil)
	fmt.Println(ok, err)
}`,
      solution: `package main

import (
	"fmt"
	"go/build/constraint"
	"slices"
)

var unixes = []string{"linux", "darwin", "freebsd", "openbsd", "netbsd"}

// Included reports whether a file with this //go:build line is built for the target.
func Included(line, goos, goarch string, tags []string) (bool, error) {
	expr, err := constraint.Parse(line)
	if err != nil {
		return false, err
	}
	return expr.Eval(func(tag string) bool {
		switch {
		case tag == goos, tag == goarch, tag == "gc":
			return true
		case tag == "unix":
			return slices.Contains(unixes, goos)
		}
		return slices.Contains(tags, tag)
	}), nil
}

func main() {
	ok, err := Included("//go:build linux && !cgo", "linux", "amd64", nil)
	fmt.Println(ok, err)
}`,
      hints: [
        "`constraint.Parse(line)` returns an `Expr` and an error.",
        "`expr.Eval(ok)` calls `ok(tag)` for each tag it needs; return true for the satisfied ones.",
        "`slices.Contains` handles both the extra tags and the Unix list.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestIncluded(t *testing.T) {
	cases := []struct {
		line, goos, goarch string
		tags               []string
		want               bool
	}{
		{"//go:build linux && !cgo", "linux", "amd64", nil, true},
		{"//go:build linux && !cgo", "linux", "amd64", []string{"cgo"}, false},
		{"//go:build (linux && 386) || (darwin && !cgo)", "darwin", "arm64", nil, true},
		{"//go:build unix", "darwin", "arm64", nil, true},
		{"//go:build unix", "windows", "amd64", nil, false},
		{"//go:build integration", "linux", "amd64", nil, false},
		{"//go:build integration", "linux", "amd64", []string{"integration"}, true},
		{"//go:build gc && !windows", "linux", "riscv64", nil, true},
		{"//go:build ignore", "linux", "amd64", nil, false},
	}
	for _, c := range cases {
		got, err := Included(c.line, c.goos, c.goarch, c.tags)
		if err != nil {
			t.Fatalf("%q: unexpected error %v", c.line, err)
		}
		if got != c.want {
			t.Errorf("Included(%q, %s/%s, %v) = %v, want %v", c.line, c.goos, c.goarch, c.tags, got, c.want)
		}
	}
}

func TestBadLine(t *testing.T) {
	if _, err := Included("//go:build linux && || windows", "linux", "amd64", nil); err == nil {
		t.Fatal("expected a parse error for a malformed line")
	}
}`,
      },
      expectedOutputDescription: 'Both tests pass.',
    },
    {
      id: 'l6-build-constraints-ex2',
      title: 'Unpin the language version',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "This program should print `0 1 2`, but it prints `3 3 3`. The Go code is fine; the problem is in the file's header. Fix it without changing `main`.",
      ),
      starter: `//go:build go1.20

package main

import "fmt"

func main() {
	var fns []func() int
	for i := 0; i < 3; i++ {
		fns = append(fns, func() int { return i })
	}
	fmt.Println(fns[0](), fns[1](), fns[2]())
}`,
      solution: `package main

import "fmt"

func main() {
	var fns []func() int
	for i := 0; i < 3; i++ {
		fns = append(fns, func() int { return i })
	}
	fmt.Println(fns[0](), fns[1](), fns[2]())
}`,
      hints: [
        "The `go1.20` tag is satisfied, so the file is built. What else does a go1.N tag do?",
        "It sets the file's language version. Per-iteration loop variables arrived in Go 1.22.",
        "Delete the constraint line (the file then uses the module's go 1.27), or change it to `go1.22`.",
      ],
      check: { type: 'output', expected: '0 1 2' },
      expectedOutputDescription: '`0 1 2`',
    },
  ],
  summary: [
    'The go command picks a package\'s files before compiling; //go:build lines and _GOOS/_GOARCH suffixes decide.',
    '//go:build uses Go boolean operators, must come before the package clause, and is followed by a blank line.',
    'Automatic tags: GOOS, GOARCH, unix, gc, cgo, go1.N, feature levels; add your own with -tags.',
    '_unix.go is not a suffix and windows.go is not constrained; go vet catches a misplaced //go:build.',
    'A go1.N term sets the file\'s language version (modules at go 1.21+), in either direction.',
    'Always ship a fallback file and cross-build in CI.',
  ],
  furtherReading: [
    { title: 'Build constraints (cmd/go)', url: 'https://pkg.go.dev/cmd/go#hdr-Build_constraints', kind: 'official' },
    { title: 'Package go/build/constraint', url: 'https://pkg.go.dev/go/build/constraint', kind: 'package' },
    { title: 'Go 1.17 release notes: //go:build lines', url: 'https://go.dev/doc/go1.17#gofmt', kind: 'official' },
    { title: 'Fixing For Loops in Go 1.22', url: 'https://go.dev/blog/loopvar-preview', kind: 'blog' },
  ],
  thinking: {
    model: 'Build constraints decide, file by file, whether a file exists for this build. Before compiling, the go command evaluates each file\'s //go:build line and filename against the target\'s GOOS, GOARCH, tags and Go version; files that fail simply are not there.',
    questions: [
      'Which files does this build include for this GOOS, GOARCH and set of tags?',
      'Is the constraint line placed correctly: before the package clause, followed by a blank line?',
      'Is this filename suffix one the go command recognizes, or just part of the name?',
      'Does every target I support get exactly one implementation of each function?',
    ],
    approach: [
      'Write the condition as a boolean expression of tags using &&, ||, ! and parentheses.',
      'Prefer filename suffixes (_linux.go, _amd64.go) for plain platform splits and //go:build for anything richer.',
      'Provide a fallback file with the negated condition so other platforms still build.',
      'Check the selection with go list -f \'{{.GoFiles}}\' under the relevant GOOS, GOARCH and -tags.',
    ],
    rulesOfThumb: [
      '_unix.go is not a recognized filename suffix; unix works only as a //go:build tag.',
      'Gate slow integration tests behind a custom tag, and run them in CI with -tags.',
      'If you need one file per platform for many platforms, you probably want a smaller platform interface.',
      'A go1.N tag in a file also sets the language version for that file.',
    ],
    misconceptions: [
      { myth: 'A //go:build line anywhere near the top of the file works.', reality: 'It must appear before the package clause, with only blank lines and comments before it, and be followed by a blank line; otherwise it is an ordinary comment.' },
    ],
    models: ['run-it-in-your-head', 'boundaries-and-contracts'],
  },
}
