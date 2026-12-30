import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

const formatStarter = `package main

import (
	"fmt"
)

// formatWork renders a go.work file the way 'go work init' and
// 'go work use' write it: a go line, a blank line, then either
// "use <dir>" for a single module or a parenthesized, tab-indented
// block for several. Directories are sorted and de-duplicated.
func formatWork(goVersion string, dirs []string) string {
	// TODO
	return ""
}

func main() {
	fmt.Print(formatWork("1.27.5", []string{"./greet", "./app", "./app"}))
}`

const formatSolution = `package main

import (
	"fmt"
	"slices"
	"strings"
)

// formatWork renders a go.work file the way 'go work init' and
// 'go work use' write it: a go line, a blank line, then either
// "use <dir>" for a single module or a parenthesized, tab-indented
// block for several. Directories are sorted and de-duplicated.
func formatWork(goVersion string, dirs []string) string {
	dirs = slices.Compact(slices.Sorted(slices.Values(dirs)))
	var b strings.Builder
	fmt.Fprintf(&b, "go %s\\n", goVersion)
	switch len(dirs) {
	case 0:
	case 1:
		fmt.Fprintf(&b, "\\nuse %s\\n", dirs[0])
	default:
		b.WriteString("\\nuse (\\n")
		for _, d := range dirs {
			fmt.Fprintf(&b, "\\t%s\\n", d)
		}
		b.WriteString(")\\n")
	}
	return b.String()
}

func main() {
	fmt.Print(formatWork("1.27.5", []string{"./greet", "./app", "./app"}))
}`

export const lesson: Lesson = {
  id: 'l3-deps-workspaces-tools',
  moduleId: 'l3-m03-dependency-management',
  title: 'Workspaces and tool dependencies',
  minutes: 12,
  glossary: ['workspace', 'tool-directive', 'go-mod', 'go-generate'],
  objectives: [
    'Develop several modules together with go work init, go work use and GOWORK=off',
    'Explain why go.work is usually not committed and how it differs from replace',
    'Track developer tools in go.mod with tool directives (Go 1.24) and run them with go tool',
    'Upgrade and install all tools with the tool meta-pattern',
  ],
  skills: ['production', 'fundamentals'],
  intro: md(
    "Two everyday situations strain a single `go.mod`. First, you change a library and the app that uses it **at the same time**, and you don't want to publish the library or commit a `replace` just to try the change. Second, your project depends on **programs** such as code generators and linters, and every developer and CI job needs the same version of them.",
    "Go has a tool for each. A **workspace** (`go.work`, Go 1.18) makes several local modules act as main modules together, so imports between them resolve to your working copies. A **tool directive** (Go 1.24) records an executable dependency in `go.mod`, so `go tool stringer` runs exactly the version pinned by your module graph.",
  ),
  analogy: md(
    "A workspace is a workbench where you lay several projects side by side and wire them directly to each other while you work. When you are done you clear the bench; each project still ships on its own, with its own parts list (`go.mod`). Tool directives are the tools hanging on the wall of the shop with a label for the exact model: everyone who works there picks up the same wrench.",
  ),
  internals: md(
    "### Workspaces (Go 1.18)",
    "`go.work` lists module directories with `use`. In workspace mode every listed module is a **main module**: an import of `example.com/greet` resolves to `./greet` instead of the module cache, and MVS runs over the combined requirements of all of them. The `go` command finds `go.work` by walking up from the current directory, or uses the `GOWORK` environment variable; `GOWORK=off` disables workspace mode. Recorded with Go 1.27.5:",
    fence(`$ go work init ./app ./greet
$ cat go.work
go 1.27.5

use (
	./app
	./greet
)
$ cd app && go run .
hello, workspace
$ go env GOWORK
/home/me/ws/go.work          (home directory shortened)
$ GOWORK=off go run .
main.go:6:2: no required module provides package example.com/greet; to add it:
	go get example.com/greet`, 'text'),
    "The last command shows the point: `app`'s own `go.mod` does not require `greet` yet. The workspace made it build locally, but the module on its own is not finished until you publish `greet` and `go get` it.",
    "- `go work use ./dir` adds a module; `go work use -r .` adds every module below the current directory.\n- `go work edit` makes low-level edits (`-dropuse`, `-replace`, `-json`).\n- `go work sync` writes the workspace's build list back into each module's `go.mod`.\n- A `replace` in `go.work` overrides replaces in the modules' `go.mod` files. Hashes for workspace-only dependencies go to `go.work.sum`.",
    "The [workspace design proposal](https://go.googlesource.com/proposal/+/master/design/45713-workspace.md) says **`go.work` files should not be checked into** repositories containing modules: a committed file can override a developer's own workspace, and it can make CI test with versions that users of the module will never get. Add `go.work` and `go.work.sum` to `.gitignore` unless your repository deliberately builds as one workspace.",
    "### Tool dependencies (Go 1.24)",
    "`go get -tool <pkg>` adds a `tool` line naming a `package main` and requires its module. Tools take part in MVS like any requirement. Recorded:",
    fence(`$ go get -tool golang.org/x/tools/cmd/stringer
go: added golang.org/x/mod v0.44.0
go: added golang.org/x/sync v0.25.0
go: added golang.org/x/tools v0.54.0
$ cat go.mod
module example.com/shop

go 1.27.5

tool golang.org/x/tools/cmd/stringer

require (
	golang.org/x/mod v0.44.0 // indirect
	golang.org/x/sync v0.25.0 // indirect
	golang.org/x/tools v0.54.0 // indirect
)
$ go tool | tail -1
stringer (golang.org/x/tools/cmd/stringer)`, 'text'),
    "`go tool stringer` (or the full path) builds the tool from the module cache, caches the binary, and runs it. The short name works when the last path element is unique among declared tools. The `tool` meta-pattern means \"every declared tool\": `go get tool` upgrades them all, `go install tool` installs them to `$GOBIN`. Remove one with `go get -tool pkg@none`.",
    "Before Go 1.24 the convention was a `tools.go` file with blank imports behind a `//go:build tools` constraint, then `go run pkg/path`. You will still see it in older repositories.",
  ),
  deepDive: md(
    "### Layout of a typical workspace",
    fence(`~/work/                  <- not a module, just a folder
├── go.work              <- local only, in .gitignore
├── shop/                <- repo 1: module example.com/shop
│   ├── go.mod
│   └── cmd/shop/main.go
└── payments/            <- repo 2: module example.com/payments
    ├── go.mod
    └── payments.go`, 'text'),
    "Each repository stays independently buildable and testable (CI runs with `GOWORK=off` or simply without a `go.work`). The workspace exists only on your machine while you change both.",
    "### Workspace vs replace",
    "Both point an import at a local directory. `replace` lives in a module's `go.mod` and travels with every commit; `use` lives in `go.work` outside any module and doesn't. Prefer the workspace for local multi-module work; keep `replace` for forks that everyone building the module needs.",
    "### Tools with go generate",
    fence(`//go:generate go tool stringer -type=Color

type Color int`, 'go'),
    "`go generate` then runs the pinned stringer version, so generated files don't change just because two developers installed different versions globally.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"strings"
)

const goWork = \`go 1.27.5

use (
	./app
	./greet
)

replace example.com/greet v1.2.0 => ./greet-hotfix
\`

const goMod = \`module example.com/shop

go 1.27.5

tool golang.org/x/tools/cmd/stringer

require (
	golang.org/x/mod v0.44.0 // indirect
	golang.org/x/tools v0.54.0 // indirect
)
\`

// directives returns the arguments of every keyword line, in both the
// single-line form ("use ./x") and the block form ("use ( ... )").
func directives(src, keyword string) []string {
	var out []string
	inBlock := false
	for line := range strings.Lines(src) {
		line, _, _ = strings.Cut(line, "//")
		fields := strings.Fields(line)
		switch {
		case len(fields) == 0:
		case inBlock && fields[0] == ")":
			inBlock = false
		case inBlock:
			out = append(out, strings.Join(fields, " "))
		case fields[0] == keyword && len(fields) == 2 && fields[1] == "(":
			inBlock = true
		case fields[0] == keyword:
			out = append(out, strings.Join(fields[1:], " "))
		}
	}
	return out
}

func main() {
	fmt.Println("workspace modules:", directives(goWork, "use"))
	fmt.Println("workspace replaces:", directives(goWork, "replace"))
	fmt.Println("tools:", directives(goMod, "tool"))
	for _, r := range directives(goMod, "require") {
		fmt.Println("require", r)
	}
}`,
    expectedOutput: `workspace modules: [./app ./greet]
workspace replaces: [example.com/greet v1.2.0 => ./greet-hotfix]
tools: [golang.org/x/tools/cmd/stringer]
require golang.org/x/mod v0.44.0
require golang.org/x/tools v0.54.0`,
  },
  walkthrough: [
    { lines: [8, 28], text: "Two real-shaped files: a `go.work` with a `use` block and a workspace `replace`, and a `go.mod` with a `tool` line. Both formats are line-oriented: a keyword and its arguments, optionally factored into a `( ... )` block like imports." },
    { lines: [32, 37], text: "`strings.Lines` (Go 1.24) iterates lines including their newline; `strings.Cut` drops `//` comments such as `// indirect`, and `strings.Fields` splits on whitespace." },
    { lines: [38, 48], text: "A small state machine: `keyword (` opens a block, `)` closes it, lines inside a block are arguments, and `keyword arg...` on one line is the single form. This is a toy; real tools use `golang.org/x/mod/modfile`." },
    { lines: [53, 60], text: "The output lists what the `go` command would treat as main modules in the workspace, the replace that overrides any `go.mod` replace, the declared tool, and the requirements." },
  ],
  mistakes: [
    {
      title: 'Committing go.work and letting CI build in workspace mode',
      wrong: `$ git add go.work go.work.sum
$ git commit -m "add workspace"`,
      right: `# .gitignore
go.work
go.work.sum

# CI: make sure each module builds on its own
$ GOWORK=off go test ./...`,
      explanation: "With a committed `go.work`, CI tests the module against your local checkouts rather than the versions its `go.mod` requires, so a release can pass CI and still fail for users. The workspace design proposal says `go.work` files should not be checked in.",
    },
    {
      title: 'Forgetting the go.mod requirement behind a workspace',
      wrong: `# works in the workspace...
$ go run ./app
hello, workspace
# ...but app/go.mod never required greet`,
      right: `# after publishing greet v1.3.0
$ cd app && GOWORK=off go get example.com/greet@v1.3.0`,
      explanation: md(
        "The workspace satisfies imports that the module's own `go.mod` doesn't. Check with `GOWORK=off` before you push; otherwise others see (recorded):",
        fence(`main.go:6:2: no required module provides package example.com/greet; to add it:
	go get example.com/greet`, 'text'),
      ),
    },
    {
      title: 'Installing tools globally with @latest',
      wrong: `# README: "first run go install golang.org/x/tools/cmd/stringer@latest"
//go:generate stringer -type=Color`,
      right: `$ go get -tool golang.org/x/tools/cmd/stringer
//go:generate go tool stringer -type=Color`,
      explanation: "A global `@latest` install gives every developer whatever version was newest on the day they ran it, so generated code drifts. A `tool` directive pins the version in `go.mod`, verifies it through `go.sum`, and upgrades only when someone runs `go get tool`.",
    },
  ],
  bestPractices: [
    "Use `go.work` for local multi-module development and keep it out of version control.",
    "Before pushing, build and test each module with `GOWORK=off` so its own `go.mod` is complete.",
    "Declare code generators and linters as `tool` dependencies and run them via `go tool` in `go:generate` lines and CI.",
    "Upgrade tools deliberately with `go get tool` (or one at a time) and review the `go.mod` diff like any dependency change.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'In workspace mode with `use ./app` and `use ./greet`, where does `import "example.com/greet"` in app resolve to?',
      options: [
        'The version in app/go.mod, from the module cache',
        'The local ./greet directory, because it is a main module of the workspace',
        'The latest version on the module proxy',
        'Nothing: workspaces only affect go test',
      ],
      answer: 1,
      explanation: "Every `use` directory is a main module, so its packages resolve to the working copy, whatever version `app/go.mod` requires.",
    },
    {
      kind: 'findbug',
      prompt: 'This go.mod is meant to pin a code generator for everyone. Which line does not do what the author intended?',
      code: `module example.com/shop

go 1.27.5

require golang.org/x/tools v0.54.0

tool stringer`,
      bugLines: [7],
      explanation: "A `tool` directive takes the full **package path** (`golang.org/x/tools/cmd/stringer`), not the short name. Let `go get -tool golang.org/x/tools/cmd/stringer` write the line for you; you then run it as `go tool stringer`.",
    },
    {
      kind: 'mcq',
      prompt: 'Which command upgrades every tool declared in go.mod?',
      options: ['go install tool', 'go get tool', 'go tool -u', 'go work sync'],
      answer: 1,
      explanation: "`tool` is a package meta-pattern for all declared tools; `go get tool` is the same as `go get tool@upgrade`. `go install tool` installs them to `$GOBIN`. `go work sync` is about workspaces.",
    },
    {
      kind: 'mcq',
      prompt: 'Why should CI usually run without your go.work file?',
      options: [
        'go.work makes builds slower',
        'go test refuses to run in workspace mode',
        'It would test against local module copies instead of the versions the module requires for its users',
        'go.work files are not portable between operating systems',
      ],
      answer: 2,
      explanation: "In workspace mode MVS runs over all workspace modules and their local code, which can hide missing or outdated requirements in a single module's `go.mod`.",
    },
  ],
  exercises: [
    {
      id: 'l3-deps-workspaces-tools-ex1',
      title: 'Write a go.work file',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `formatWork(goVersion, dirs)` so it produces the exact text `go work init`/`go work use` write (recorded with Go 1.27.5):",
        fence(`go 1.27.5

use ./app`, 'text'),
        "for one directory, and for several:",
        fence(`go 1.27.5

use (
	./app
	./greet
)`, 'text'),
        "Sort the directories and drop duplicates. With no directories, output only the `go` line. Every line ends with `\\n`; block entries are indented with one tab.",
      ),
      starter: formatStarter,
      solution: formatSolution,
      hints: [
        "`slices.Sorted(slices.Values(dirs))` returns a sorted copy; `slices.Compact` then removes adjacent duplicates.",
        "Build the text with a `strings.Builder` and `fmt.Fprintf(&b, ...)`.",
        "Switch on `len(dirs)`: 0 means no `use` section, 1 the single-line form, more the block form.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestFormatWork(t *testing.T) {
	tests := []struct {
		name string
		dirs []string
		want string
	}{
		{"none", nil, "go 1.27.5\\n"},
		{"one", []string{"./app"}, "go 1.27.5\\n\\nuse ./app\\n"},
		{"many", []string{"./greet", "./app", "./app"}, "go 1.27.5\\n\\nuse (\\n\\t./app\\n\\t./greet\\n)\\n"},
		{"dupes collapse to one", []string{"./x", "./x"}, "go 1.27.5\\n\\nuse ./x\\n"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := formatWork("1.27.5", tt.dirs); got != tt.want {
				t.Errorf("formatWork(%v) =\\n%q\\nwant\\n%q", tt.dirs, got, tt.want)
			}
		})
	}
}`,
      },
      expectedOutputDescription: 'All `TestFormatWork` subtests pass.',
    },
  ],
  summary: [
    'go.work (Go 1.18) makes several local modules main modules at once, so imports between them use your working copies.',
    'go work init, go work use [-r], go work edit and go work sync manage the file; GOWORK=off turns workspace mode off.',
    'Keep go.work out of version control and check each module with GOWORK=off before pushing.',
    'tool directives (Go 1.24) pin executables in go.mod; run them with go tool <name>, upgrade them with go get tool.',
  ],
  furtherReading: [
    { title: 'Tutorial: Getting started with multi-module workspaces', url: 'https://go.dev/doc/tutorial/workspaces', kind: 'tutorial' },
    { title: 'Go Modules Reference: Workspaces', url: 'https://go.dev/ref/mod#workspaces', kind: 'spec' },
    { title: 'Managing dependencies: Tracking executable dependencies', url: 'https://go.dev/doc/modules/managing-dependencies#tools', kind: 'official' },
    { title: 'Go Modules Reference: tool directive', url: 'https://go.dev/ref/mod#go-mod-file-tool', kind: 'spec' },
  ],
  thinking: {
    model: md(
      'A workspace is scaffolding around several modules while you change them together; it comes down before anything ships, so each module must still stand on its own `go.mod`. A tool directive is the opposite: a permanent, versioned line in `go.mod` for programs your build needs, so they travel with the code.',
    ),
    questions: [
      'Am I changing more than one module at once, or just pointing at a fork?',
      'Will this still build when someone clones one module with no `go.work` around it?',
      'Which version of this generator or linter produced the committed files, and can CI reproduce it?',
      'Should this tool live in this module graph, or in a separate tools module that keeps its dependencies out of the main build list?',
    ],
    approach: [
      'For cross-module work: `go work init`, then `go work use` the modules you are editing; keep `go.work` out of git.',
      'Make the change in both modules and test them together in workspace mode.',
      'Before pushing, build and test each module with `GOWORK=off`, which is what CI and users see. Publish the library, then raise the requirement in the app.',
      'For tools: `go get -tool` the exact program, run it with `go tool <name>`, and have CI regenerate and diff the generated files.',
    ],
    rulesOfThumb: [
      'If the build passes only with `go.work` present, the release is broken; CI should build with `GOWORK=off` unless the repo deliberately ships a workspace.',
      'For local multi-module work, prefer `go.work` over a directory `replace`: it is per developer and never leaks into `go.mod`.',
      "A tool directive adds the tool's dependencies to your module graph. Usually fine; for heavy tools, a separate tools module keeps them from raising versions in your main build.",
    ],
    misconceptions: [
      {
        myth: '`go.work` is just a bundle of replaces, so committing it is harmless.',
        reality: 'It changes how every module in it resolves imports, and nothing downstream reads it. Code that only builds in workspace mode looks green locally and fails for everyone else.',
      },
      {
        myth: '`go install tool@latest` in the README is good enough to pin tools.',
        reality: '`@latest` drifts between machines and over time. A tool directive pins the version in `go.mod` and `go.sum` like any other dependency.',
      },
    ],
    models: ['boundaries-and-contracts', 'short-feedback-loops'],
  },
}
