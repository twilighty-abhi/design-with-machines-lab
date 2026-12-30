import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
  id: 'l1-setup-modules',
  moduleId: 'l1-m2-setup',
  title: 'Go modules',
  minutes: 14,
  glossary: ['module', 'module-path', 'go-mod', 'go-sum', 'go-mod-tidy', 'import-path', 'mvs', 'toolchain-directive'],
  objectives: [
    'Distinguish modules, packages and import paths',
    'Read every line of a go.mod file, including the go and toolchain directives',
    'Explain what go.sum protects against and why it is committed',
    'Use go mod init, go get, go mod tidy and go list -m all',
  ],
  skills: ['fundamentals'],
  intro: `A **module** is a tree of Go packages that is versioned and released together. Its root directory contains a \`go.mod\` file that declares the **module path** (e.g. \`github.com/ana/todo\`), the minimum Go version, and the versions of other modules it depends on.

Modules exist because the original GOPATH model had no versions: every project on a machine shared one copy of each dependency, and builds were not reproducible. Modules (introduced in Go 1.11, default since Go 1.16) make each project self-describing: \`go.mod\` says *what* you need, \`go.sum\` proves you got *exactly* the bytes everyone else got.

The vocabulary: a **package** is one directory of \`.go\` files compiled together; its **import path** is the module path plus the directory, e.g. \`github.com/ana/todo/store\`. You import packages, but you version and download modules.`,
  analogy: `A module is like a published book edition: \`go.mod\` is its copyright page (title = module path, "requires Go 1.27", and a bibliography of other editions it cites), packages are its chapters, and \`go.sum\` is a list of fingerprints of every cited edition so nobody can slip you a tampered copy.`,
  visual: {
    spec: { kind: 'modgraph', props: { preset: 'quote' } },
    caption: "Step through **minimal version selection** for a module that requires `rsc.io/quote v1.5.2` (the requirements shown are copied from the real go.mod files). The go command walks the `require` edges and, per module path, keeps the highest version it reaches. Newer releases nobody requires, such as `rsc.io/sampler v1.99.99`, are never picked. Tick the `go get` box to raise a requirement yourself and watch the selection follow.",
  },
  internals: `### Anatomy of go.mod
\`\`\`text
module github.com/ana/todo

go 1.27.0

toolchain go1.27.5

require (
	github.com/google/uuid v1.6.0
	golang.org/x/text v0.21.0 // indirect
)
\`\`\`
- **module** - the module path: the import prefix for all its packages, usually where it can be downloaded.
- **go** - the *minimum* Go version required. Before Go 1.21 it was advisory; since Go 1.21 it is **mandatory**: older toolchains refuse the module (or, with \`GOTOOLCHAIN=auto\`, switch to a newer one). It also selects **language semantics**: the compiler rejects features newer than this version, and version-gated changes (such as Go 1.22's per-iteration loop variables) apply only when the line is new enough.
- **toolchain** - a *suggested* toolchain, never lower than the \`go\` line. It only takes effect for the main module and only when your local toolchain is older.
- **require** - the *minimum* version of each dependency. \`// indirect\` marks modules not imported directly by your packages.
- Also possible: \`replace\` (use a fork or local directory), \`exclude\`, \`retract\` (withdraw your own bad versions), \`tool\` (Go 1.24+, track tool dependencies), \`godebug\`.

### Version selection
Go uses **Minimal Version Selection (MVS)**: for each module, pick the *highest* of the minimum versions anyone in the graph requires. The result is determined by the \`go.mod\` files alone - no solver, no separate lock file.

### go.sum
\`go.sum\` lists cryptographic hashes (\`h1:\` = SHA-256 based) of each module version's contents and of its \`go.mod\`. On first download the \`go\` command checks them against the public checksum database (\`sum.golang.org\`); later builds verify the module cache against \`go.sum\`. Commit it: it is what makes builds tamper-evident for everyone on the team.`,
  deepDive: `### Semantic import versioning
Module versions are semver tags like \`v1.6.0\`. A breaking change requires a new **major version**, and from v2 on the major version is part of the module path: \`github.com/ana/todo/v2\`. Two majors can therefore coexist in one build.

### Where downloads come from
By default modules are fetched from the module mirror \`proxy.golang.org\` (\`GOPROXY=https://proxy.golang.org,direct\`), cached read-only in \`$GOPATH/pkg/mod\`, and verified against \`sum.golang.org\`. For private code set \`GOPRIVATE=github.com/yourcorp/*\` so those paths bypass the public proxy and checksum database.

### Go 1.27 detail
For modules declaring \`go 1.27\` or later, \`go mod tidy\` consolidates scattered \`require\` blocks into at most two: one for direct and one for indirect dependencies.`,
  example: {
    code: `package main

import (
	"fmt"
	"runtime/debug"
)

func main() {
	// Every binary built in module mode embeds its module information.
	info, ok := debug.ReadBuildInfo()
	if !ok {
		fmt.Println("no build info")
		return
	}
	fmt.Println("module path: ", info.Main.Path)
	fmt.Println("main package:", info.Path)
	fmt.Println("dependencies:", len(info.Deps))
	for _, dep := range info.Deps {
		fmt.Println("  ", dep.Path, dep.Version)
	}
}
`,
    runnable: true,
    expectedOutput: `module path:  play
main package: play
dependencies: 0`,
  },
  walkthrough: [
    { lines: [3, 6], text: `\`runtime/debug\` is a standard-library package: its import path has no domain, and it ships with Go - no \`require\` line needed.` },
    { lines: [9, 14], text: `\`debug.ReadBuildInfo\` returns the module data the linker embedded in the binary. The comma-ok result \`ok\` is false only for binaries built without module support.` },
    { lines: [15, 16], text: `The playground's \`go.mod\` is just \`module play\` + \`go 1.27\`, so the main module path is \`play\`, and the main package lives at the module root, so its import path is also \`play\`.` },
    { lines: [17, 20], text: `No \`require\` lines means zero dependencies. Add an import of a third-party package to a real project, run \`go mod tidy\`, and this list (and \`go.sum\`) would grow. \`go version -m <binary>\` shows the same data from outside.` },
  ],
  mistakes: [
    {
      title: 'Importing by directory name instead of module path',
      wrong: `// go.mod: module example.com/todo
import "todo/store"`,
      right: `import "example.com/todo/store"`,
      explanation: `Import paths always start with the module path. The wrong form fails with \`package todo/store is not in std\` - a path without a dot in its first element is assumed to be a standard-library package.`,
    },
    {
      title: 'Importing a package without requiring its module',
      wrong: `import "github.com/google/uuid"   // nothing in go.mod`,
      right: `go get github.com/google/uuid   # or: go mod tidy`,
      explanation: `The build fails with \`no required module provides package github.com/google/uuid; to add it: go get github.com/google/uuid\`. Build commands never silently add requirements; \`go get\` or \`go mod tidy\` does.`,
    },
    {
      title: 'Not committing go.sum (or hand-editing it)',
      explanation: `Without \`go.sum\`, teammates' and CI builds cannot verify they got the same module contents, and builds fail with \`missing go.sum entry\`. Never edit it by hand; let \`go mod tidy\` maintain it, and resolve merge conflicts by re-running tidy.`,
    },
    {
      title: 'Treating the go line as "latest version I tested"',
      explanation: `The \`go\` line is a **minimum requirement** for everyone who builds or depends on your module. Raising it for a library forces all users to upgrade Go. Raise it when you actually need a newer language feature or library API.`,
    },
  ],
  bestPractices: [
    `Name modules by where they live (\`github.com/org/repo\`), even if private; use \`example.com/...\` for throwaway experiments.`,
    `Run \`go mod tidy\` before committing; commit both \`go.mod\` and \`go.sum\`.`,
    `Upgrade deliberately: \`go get example.com/mod@v1.4.0\`, then run tests; inspect with \`go list -m all\` and \`go mod why\`.`,
    `Keep the \`go\` line of libraries as low as your code allows; applications can track the latest release.`,
    `Use \`replace\` only for local development or temporary forks, and remove it before release.`,
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'What is go.sum for?',
      options: [
        'It is a lock file listing the exact version of every dependency',
        'It records cryptographic hashes of module contents so downloads can be verified as untampered',
        'It caches compiled packages',
        'It lists the files in the current module',
      ],
      answer: 1,
      explanation: `Versions are chosen by MVS from \`go.mod\`; \`go.sum\` only stores hashes that let the go command verify module zips and \`go.mod\` files. Compiled packages live in the build cache.`,
    },
    {
      kind: 'mcq',
      prompt: 'Since Go 1.21, what does `go 1.27.0` in go.mod mean?',
      options: [
        'The module was last tested with Go 1.27.0 (advisory only)',
        'The module requires at least Go 1.27.0; older toolchains refuse it or switch to a newer toolchain',
        'The module must be built with exactly Go 1.27.0',
        'It pins the toolchain for all dependent modules',
      ],
      answer: 1,
      explanation: `The \`go\` line is a mandatory minimum since Go 1.21, and it also selects the language semantics for the module's packages. Exact pinning for local development is what the \`toolchain\` line suggests.`,
    },
    {
      kind: 'mcq',
      prompt: 'Which command adds missing requirements and removes unused ones from go.mod and go.sum?',
      options: ['go mod init', 'go build', 'go mod tidy', 'go mod verify'],
      answer: 2,
      explanation: `\`go mod tidy\` makes go.mod/go.sum match what your packages (and their tests) import. \`go mod verify\` re-checks the module cache against go.sum.`,
    },
    {
      kind: 'predict',
      prompt: 'The playground\'s go.mod says `go 1.27`. What does this print? (The go line decides loop-variable semantics.)',
      code: `package main

import "fmt"

func main() {
	var prints []func()
	for i := 0; i < 3; i++ {
		prints = append(prints, func() { fmt.Print(i, " ") })
	}
	for _, p := range prints {
		p()
	}
	fmt.Println()
}
`,
      answer: `0 1 2`,
      explanation: `Because the module declares Go 1.22 or later, each iteration gets a fresh \`i\`, and each closure prints its own value. In a module with \`go 1.21\` or earlier the closures would share one variable and print \`3 3 3\`. The \`go\` line really does change program meaning.`,
    },
    {
      kind: 'findbug',
      prompt: 'The module is `example.com/todo` with a package in `store/`. Which line breaks the build?',
      code: `// go.mod: module example.com/todo
package main

import (
	"fmt"

	"todo/store"
)

func main() {
	fmt.Println(store.Count())
}
`,
      bugLines: [7],
      explanation: `Imports use the full path: \`"example.com/todo/store"\`. The build reports \`package todo/store is not in std\`.`,
    },
  ],
  exercises: [
    {
      id: 'l1-setup-modules-ex1',
      title: 'Read a go.mod file',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: `Write \`parseGoMod(src string) (module, goVersion string)\` that returns the module path and the \`go\` directive version from the text of a go.mod file.

- Look at each line; split it into fields with \`strings.Fields\`.
- A line whose first field is \`module\` gives the module path; \`go\` gives the version.
- Ignore everything else (\`toolchain\`, \`require\` blocks, blank lines, comments).

A test checks your function against several go.mod files.`,
      starter: `package main

import (
	"fmt"
	"strings"
)

func parseGoMod(src string) (module, goVersion string) {
	for _, line := range strings.Split(src, "\\n") {
		// TODO: inspect the fields of each line
		_ = line
	}
	return module, goVersion
}

func main() {
	mod, v := parseGoMod("module example.com/hello\\n\\ngo 1.27.0\\n")
	fmt.Println(mod, v)
}
`,
      solution: `package main

import (
	"fmt"
	"strings"
)

func parseGoMod(src string) (module, goVersion string) {
	for _, line := range strings.Split(src, "\\n") {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		switch fields[0] {
		case "module":
			module = fields[1]
		case "go":
			goVersion = fields[1]
		}
	}
	return module, goVersion
}

func main() {
	mod, v := parseGoMod("module example.com/hello\\n\\ngo 1.27.0\\n")
	fmt.Println(mod, v)
}
`,
      hints: [
        '`strings.Fields(line)` splits on any run of spaces/tabs and drops empty strings - blank lines give an empty slice.',
        'Skip lines with fewer than two fields, then `switch fields[0]` on `"module"` and `"go"`.',
        'The results are named, so assigning `module = fields[1]` and a bare `return module, goVersion` works.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestParseGoMod(t *testing.T) {
	tests := []struct {
		src, module, goVersion string
	}{
		{"module play\\n\\ngo 1.27\\n", "play", "1.27"},
		{"module github.com/ana/todo\\n\\ngo 1.27.0\\n\\ntoolchain go1.27.5\\n\\nrequire (\\n\\tgithub.com/google/uuid v1.6.0\\n\\tgolang.org/x/text v0.21.0 // indirect\\n)\\n", "github.com/ana/todo", "1.27.0"},
		{"// a comment\\nmodule   example.com/x/v2\\ngo 1.24\\n", "example.com/x/v2", "1.24"},
	}
	for _, tt := range tests {
		m, v := parseGoMod(tt.src)
		if m != tt.module || v != tt.goVersion {
			t.Errorf("parseGoMod(%q) = %q, %q; want %q, %q", tt.src, m, v, tt.module, tt.goVersion)
		}
	}
}
`,
      },
      expectedOutputDescription: 'All three go.mod samples parse to the right module path and go version.',
    },
  ],
  summary: [
    'A module is a versioned tree of packages rooted at go.mod; a package is a directory; import path = module path + directory.',
    'The go line is a mandatory minimum Go version (Go 1.21+) and selects language semantics; toolchain suggests a toolchain for the main module.',
    'require lists minimum versions; Minimal Version Selection picks the highest minimum - no lock file needed.',
    'go.sum stores hashes that make downloads verifiable; commit it, never hand-edit it.',
    'Workflow: go mod init, import, go mod tidy (or go get pkg@version), commit go.mod + go.sum.',
  ],
  furtherReading: [
    { title: 'Tutorial: Create a Go module', url: 'https://go.dev/doc/tutorial/getting-started', kind: 'tutorial' },
    { title: 'go.mod file reference', url: 'https://go.dev/doc/modules/gomod-ref', kind: 'official' },
    { title: 'Go Modules Reference: go directive', url: 'https://go.dev/ref/mod#go-mod-file-go', kind: 'official' },
    { title: 'Go Modules Reference: go.sum files', url: 'https://go.dev/ref/mod#go-sum-files', kind: 'official' },
    { title: 'Managing dependencies', url: 'https://go.dev/doc/modules/managing-dependencies', kind: 'official' },
  ],
  thinking: {
    model: '`go.mod` is a list of promises ("I need at least version X of Y"), and `go.sum` is a list of fingerprints ("and the bytes must hash to this"). The build picks the smallest set of versions that keeps every promise, so the same inputs always give the same build without a lock file.',
    questions: [
      'What is the module path, and does my import path start with it?',
      'Which module provides this package, and is it in `require`?',
      'Which version will Minimal Version Selection actually choose (`go list -m all`)?',
      'Does `go.sum` contain hashes for everything, and is it committed?',
    ],
    approach: [
      'Split the import path into module path plus directory inside the module.',
      'Check `go.mod` for the module and its minimum version.',
      'Run `go mod tidy` to add missing and remove unused requirements, then read the diff.',
      'Use `go mod why` or `go mod graph` when a version is higher than you expected.',
      'Commit `go.mod` and `go.sum` together.',
    ],
    rulesOfThumb: [
      'Never hand-edit `go.sum`; let the go command regenerate it.',
      'The `go` line is a minimum language version, not "the version I tested with"; raise it only when you need a newer feature.',
      'A version is higher than you asked for because some dependency asked for it; trace the graph instead of fighting it.',
      'Use `replace` for local development only; do not ship a library that depends on it.',
    ],
    misconceptions: [
      {
        myth: 'Go picks the newest available version of each dependency.',
        reality: 'Minimal Version Selection picks the highest of the minimums that modules require, which is often older than the latest release.',
      },
      {
        myth: '`go.sum` is a lock file you can delete.',
        reality: 'It is a set of checksums that lets every build verify it got the same bytes; deleting it weakens that check.',
      },
    ],
    models: ['boundaries-and-contracts', 'invariants-first'],
  },
}
