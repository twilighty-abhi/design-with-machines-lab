import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l3a.ts'

export const lesson: Lesson = {
  id: 'l3-project-layout',
  moduleId: 'l3-m01-project-structure',
  title: 'Organizing a Go module',
  minutes: 14,
  glossary: ['module', 'module-path', 'internal-package', 'import-path', 'testdata', 'go-mod'],
  objectives: [
    'Choose between the single-package, multi-command and server layouts from the official guidance',
    'Put binaries under cmd/<name>/ and private code under internal/',
    'Explain exactly which packages may import an internal/ package',
    'Use testdata/ for fixtures and know which directories ./... skips',
    'Start flat and split packages only when a real boundary appears',
  ],
  skills: ['fundamentals', 'production'],
  intro: md(
    "A Go **module** is a tree of directories with a `go.mod` at the root. Every directory with `.go` files is one **package**, and its import path is the module path plus the directory path. There is no separate build file listing sources: the directory layout *is* the build graph.",
    "That makes layout an API decision. A directory name becomes part of every import path, `internal/` changes who may import you, and `cmd/<name>/` decides the name of the binary `go install` produces. This lesson covers the few layout rules the **go command enforces**, and the conventions from the official [Organizing a Go module](https://go.dev/doc/modules/layout) guide that build on them.",
    "The main advice from that guide is to **start small**. A new project is one package in the module root. You add `cmd/` when there is a second binary and `internal/` when there is code you don't want other modules to depend on, not before.",
  ),
  analogy: md(
    "Think of a module as an office building. The lobby (the module root) is open to visitors, and anything a visitor can reach is something you must keep stable. `internal/` is a staff-only floor: badge readers (the go command) let in anyone who works in the building, and nobody else. `cmd/` is the row of front doors, one per product that customers walk out with. `testdata/` is the storeroom, where the building inspector (`go build ./...`) never looks.",
  ),
  visual: {
    spec: { kind: 'toolchain', props: { command: 'build' } },
    caption: md(
      "`go build ./...` walks every package in the module, type-checks and compiles each one once (cached), and links a binary only for `package main` directories. In a layout with `cmd/todo` and `cmd/todoctl`, those two are the link targets and everything under `internal/` is compiled as a library they share. Step through `build` and then `install` to see where each binary lands.",
    ),
  },
  internals: md(
    "### Enforced by the go command",
    "- **One directory, one package.** All non-test `.go` files in a directory must declare the same package name (tests may add a `_test` package).\n- **Import path = module path + directory.** `example.com/todo/internal/store` lives in `internal/store/`. The package *name* is the `package` clause, conventionally the last path element.\n- **`internal/`.** A package whose path contains an `internal` element can be imported only by code in the tree rooted at the parent of that `internal` directory. The check runs at build time ([go help internal](https://pkg.go.dev/cmd/go#hdr-Internal_packages); introduced in Go 1.4 and enforced for all code since Go 1.5).\n- **`testdata/`, `_x`, `.x`.** Patterns like `./...` skip directories named `testdata` or `vendor`, names starting with `_` or `.`, and nested directories that have their own `go.mod`.\n- **Binary names.** `go build` and `go install` name a binary after the last element of its import path, so `cmd/todo` becomes `todo` (a trailing major version element like `/v2` is skipped).",
    "### Convention, not enforcement",
    "`cmd/`, `pkg/`, `api/` and friends mean nothing to the compiler. `cmd/` is a widely followed convention for binaries. `pkg/` adds a path element to every import and says nothing that the absence of `internal/` doesn't already say, so the official guide doesn't use it.",
    "Here is the error the go command gives when another module (`example.com/other`) imports a package under `example.com/todo/internal/` (recorded output, Go 1.27.5):",
    fence(`$ go build .
package example.com/other
	main.go:3:8: use of internal package example.com/todo/internal/store not allowed`, 'text'),
  ),
  deepDive: md(
    "### The official layouts",
    "The [module layout guide](https://go.dev/doc/modules/layout) walks through these shapes. In practice:",
    fence(`# 1. Basic package or command: everything in the root
todo/
  go.mod
  todo.go
  todo_test.go

# 2. Several commands sharing private code
todo/
  go.mod
  cmd/
    todo/main.go
    todoctl/main.go
  internal/
    store/store.go

# 3. Importable library plus a command
todo/
  go.mod
  todo.go          # import "example.com/todo"
  cmd/todo/main.go # go install example.com/todo/cmd/todo@latest
  internal/...`, 'text'),
    "For a **server**, which nobody imports, the guide suggests keeping nearly all Go packages under `internal/` and the entry points under `cmd/`. That leaves you free to refactor everything without breaking anyone.",
    "### Where the internal boundary sits",
    "The *last* `internal` element in the path decides. In `example.com/todo/internal/store/internal/wal`, only code under `example.com/todo/internal/store/` may import `wal`, not the rest of `example.com/todo`. Nested `internal/` directories let one package keep helpers private even from its siblings.",
    "### Splitting into multiple modules",
    "A second `go.mod` makes a separate module with its own versions and its own `./...`. That is rarely what you want inside one repository. Do it only when parts must be versioned and released independently.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"io/fs"
	"path"
	"strings"
	"testing/fstest"
)

// A module laid out like the official "server project" example.
var module = fstest.MapFS{
	"go.mod":                            {Data: []byte("module example.com/todo\\n")},
	"cmd/todo/main.go":                  {Data: []byte("package main")},
	"cmd/todoctl/main.go":               {Data: []byte("package main")},
	"internal/store/store.go":           {Data: []byte("package store")},
	"internal/store/store_test.go":      {Data: []byte("package store")},
	"internal/store/testdata/seed.json": {Data: []byte("[]")},
	"internal/api/api.go":               {Data: []byte("package api")},
}

// role describes what the go command does with a directory.
func role(dir string) string {
	switch {
	case strings.Contains(dir, "testdata"):
		return "ignored by the go tool (test fixtures)"
	case strings.HasPrefix(dir, "cmd/"):
		return "package main -> binary " + path.Base(dir)
	case strings.HasPrefix(dir, "internal/"):
		return "importable only inside example.com/todo"
	}
	return ""
}

func main() {
	err := fs.WalkDir(module, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || p == "." {
			return err
		}
		line := strings.Repeat("  ", strings.Count(p, "/")) + d.Name()
		if d.IsDir() {
			line += "/"
			if r := role(p); r != "" {
				line = fmt.Sprintf("%-22s # %s", line, r)
			}
		}
		fmt.Println(line)
		return nil
	})
	if err != nil {
		fmt.Println("walk:", err)
	}
}`,
    expectedOutput: `cmd/
  todo/                # package main -> binary todo
    main.go
  todoctl/             # package main -> binary todoctl
    main.go
go.mod
internal/
  api/                 # importable only inside example.com/todo
    api.go
  store/               # importable only inside example.com/todo
    store.go
    store_test.go
    testdata/          # ignored by the go tool (test fixtures)
      seed.json`,
  },
  walkthrough: [
    { lines: [11, 20], text: "The sandbox has no project on disk, so the layout is an in-memory file system (`fstest.MapFS`, covered in the files module). Keys are slash-separated paths; parent directories are implied." },
    { lines: [22, 33], text: "`role` encodes the rules from this lesson: `testdata` is skipped by the go tool, every `cmd/<name>` directory is a `package main` that links into a binary named `<name>`, and `internal/` packages are private to the module." },
    { lines: [36, 39], text: "`fs.WalkDir` visits entries in lexical order, so the output is deterministic. Returning the incoming `err` stops the walk if a directory can't be read." },
    { lines: [40, 47], text: "Indentation is the path depth. Directories get a trailing `/` and, where a rule applies, a comment explaining what the go command does with them." },
    { lines: [50, 52], text: "Even in a demo, the error returned by `WalkDir` is checked rather than dropped." },
  ],
  mistakes: [
    {
      title: 'Importing another module\'s internal package',
      wrong: `// in module example.com/other
import "example.com/todo/internal/store"`,
      right: `// Ask the owner to export what you need, e.g.
import "example.com/todo/store"
// or copy the small piece you need.`,
      explanation: md(
        "The build fails at the import:",
        fence(`main.go:3:8: use of internal package example.com/todo/internal/store not allowed`, 'text'),
        "That is the point of `internal/`: its authors may change it any time. A `replace` directive or vendoring does not get around the rule.",
      ),
    },
    {
      title: 'Starting with a deep enterprise layout',
      wrong: `myapp/
  cmd/myapp/main.go
  pkg/models/models.go
  pkg/services/services.go
  pkg/utils/utils.go
  internal/handlers/handlers.go`,
      right: `myapp/
  go.mod
  main.go
  store.go
  handlers.go
  main_test.go`,
      explanation: "Six directories for a 300-line program forces exported identifiers across artificial boundaries and invites import cycles. One package is fine until there is a second binary, code you want to hide, or a clear subsystem with its own vocabulary. The \"standard Go project layout\" repositories on GitHub are community collections, not an official Go standard.",
    },
    {
      title: 'Two package names in one directory',
      wrong: `// store/store.go
package store

// store/helpers.go
package helpers`,
      right: `// store/store.go
package store

// store/helpers.go
package store`,
      explanation: md(
        "A directory is exactly one package. The go command refuses to build it:",
        fence(`found packages helpers (helpers.go) and store (store.go) in /src/todo/store`, 'text'),
        "If the helpers deserve their own name, give them their own directory.",
      ),
    },
  ],
  bestPractices: [
    "Start with one package in the module root, and add directories when a real boundary appears.",
    "Put each binary in `cmd/<binary-name>/main.go` once there is more than one, and keep shared code beside it in `internal/`.",
    "For servers and tools nobody imports, put nearly everything under `internal/` so you can refactor freely.",
    "Keep test fixtures in a `testdata/` directory next to the test that uses them.",
    "Skip `pkg/`: it lengthens every import path without adding information.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Module `example.com/shop` contains `internal/money`. Which of these packages may import `example.com/shop/internal/money`?',
      options: [
        'Only `example.com/shop` itself (the module root package)',
        'Any package whose path starts with `example.com/shop/`, plus the root package',
        'Any package in any module, as long as it uses a `replace` directive',
        'Only packages inside `example.com/shop/internal/`',
      ],
      answer: 1,
      explanation: "The importer must be in the tree rooted at the parent of `internal`, which here is the module root `example.com/shop`. So `example.com/shop/cmd/shop`, `example.com/shop/api` and the root package can all import it; no other module can, `replace` or not.",
    },
    {
      kind: 'mcq',
      prompt: 'What does `go install example.com/todo/cmd/todoctl@latest` produce?',
      options: [
        'A binary named `cmd` in `$GOBIN`',
        'A binary named `todoctl` in `$GOBIN` (default `$HOME/go/bin`)',
        'A binary named `main` in the current directory',
        'Nothing; only packages directly in the module root can be installed',
      ],
      answer: 1,
      explanation: "The binary is named after the last element of the import path, `todoctl`, and `go install` writes it to `$GOBIN` (or `$GOPATH/bin`, by default `$HOME/go/bin`). That's why the convention is `cmd/<binary-name>/`.",
    },
    {
      kind: 'findbug',
      prompt: 'In module `example.com/blog`, `post_test.go` reads its sample inputs from the fixtures directory. `go build ./...` fails because it tries to compile `broken.go`, a deliberately invalid input file. Click the line that should be renamed so the go tool ignores the fixture files.',
      code: `blog/
  go.mod
  post/
    post.go
    post_test.go
    fixtures/
      broken.go
      hello.md`,
      bugLines: [6],
      explanation: "Only a directory named exactly `testdata` (or one starting with `_` or `.`) is skipped by `./...`. `fixtures/broken.go` is treated as a package and gets built. Rename the directory to `testdata/`.",
    },
    {
      kind: 'mcq',
      prompt: 'In `example.com/db/internal/engine/internal/wal`, which code may import `wal`?',
      options: [
        'Anything in `example.com/db/...`',
        'Only code under `example.com/db/internal/engine/...`',
        'Only `example.com/db/internal/engine/internal/...`',
        'Nothing; nested internal directories are a compile error',
      ],
      answer: 1,
      explanation: "The last `internal` element decides: its parent is `example.com/db/internal/engine`, so only that package and its subdirectories may import `wal`.",
    },
  ],
  exercises: [
    {
      id: 'l3-project-layout-ex1',
      title: 'Implement the internal/ rule',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Write `canImport(importer, imported string) bool`, which reports whether the package with import path `importer` may import `imported` under the go command's `internal` rule:",
        "- If `imported` has no path element named `internal`, any importer may import it.\n- Otherwise find the **last** `internal` element. Its parent path (everything before `/internal`) is the root. The importer must be that root or a path below it (`root + \"/...\"`).\n- An element only counts if it is exactly `internal`: `example.com/internalize` is an ordinary path.",
        "You can assume every path is a module-style path such as `example.com/todo/internal/store` (never starting with `internal`).",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
)

// canImport reports whether importer may import imported under the internal/ rule.
func canImport(importer, imported string) bool {
	// TODO: find the last "/internal" path element of imported, take its
	// parent as the root, and check that importer is the root or below it.
	_ = strings.LastIndex
	return true
}

func main() {
	fmt.Println(canImport("example.com/todo/cmd/todo", "example.com/todo/internal/store"))
	fmt.Println(canImport("example.com/other", "example.com/todo/internal/store"))
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

// canImport reports whether importer may import imported under the internal/ rule.
func canImport(importer, imported string) bool {
	var i int
	switch {
	case strings.HasSuffix(imported, "/internal"):
		i = len(imported) - len("/internal")
	case strings.Contains(imported, "/internal/"):
		i = strings.LastIndex(imported, "/internal/")
	default:
		return true
	}
	root := imported[:i]
	return importer == root || strings.HasPrefix(importer, root+"/")
}

func main() {
	fmt.Println(canImport("example.com/todo/cmd/todo", "example.com/todo/internal/store"))
	fmt.Println(canImport("example.com/other", "example.com/todo/internal/store"))
}`,
      hints: [
        "Handle two shapes: the path ends in `/internal`, or it contains `/internal/`. Searching for the bare word `internal` would match `internalize`.",
        "`strings.LastIndex(imported, \"/internal/\")` gives the start of the last such element; `imported[:i]` is the root.",
        "Compare with `root + \"/\"` as the prefix, so `example.com/todoapp` does not count as being below `example.com/todo`.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestCanImport(t *testing.T) {
	tests := []struct {
		importer, imported string
		want               bool
	}{
		{"example.com/todo/cmd/todo", "example.com/todo/internal/store", true},
		{"example.com/todo", "example.com/todo/internal/store", true},
		{"example.com/todo/internal/api", "example.com/todo/internal/store", true},
		{"example.com/other", "example.com/todo/internal/store", false},
		{"example.com/todoapp", "example.com/todo/internal/store", false},
		{"example.com/other", "example.com/todo/store", true},
		{"example.com/other", "example.com/internalize/x", true},
		{"example.com/db", "example.com/db/internal", true},
		{"example.com/other", "example.com/db/internal", false},
		{"example.com/db/internal/engine/x", "example.com/db/internal/engine/internal/wal", true},
		{"example.com/db/internal/engine", "example.com/db/internal/engine/internal/wal", true},
		{"example.com/db/cmd/db", "example.com/db/internal/engine/internal/wal", false},
	}
	for _, tt := range tests {
		if got := canImport(tt.importer, tt.imported); got != tt.want {
			t.Errorf("canImport(%q, %q) = %v, want %v", tt.importer, tt.imported, got, tt.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestCanImport` passes for direct, nested and look-alike paths.',
    },
  ],
  summary: [
    'A directory is a package; its import path is the module path plus the directory.',
    'internal/ packages can be imported only from the tree rooted at the parent of the last internal element; the go command enforces it.',
    'Binaries go in cmd/<name>/, and the binary takes the directory name.',
    './... skips testdata/, vendor/, names starting with _ or ., and nested modules.',
    'Start flat; add cmd/ and internal/ when there is a reason. pkg/ is optional and usually noise.',
  ],
  furtherReading: [
    { title: 'Organizing a Go module', url: 'https://go.dev/doc/modules/layout', kind: 'official' },
    { title: 'go command: Internal packages', url: 'https://pkg.go.dev/cmd/go#hdr-Internal_packages', kind: 'official' },
    { title: 'How to Write Go Code', url: 'https://go.dev/doc/code', kind: 'official' },
    { title: 'Go 1.4 release notes: internal packages', url: 'https://go.dev/doc/go1.4#internalpackages', kind: 'official' },
  ],
  thinking: {
    model: 'In Go the directory tree is the build graph and part of the public API: each directory is a package, its path is its import path, and `internal/` is a wall the go command enforces. Every directory you add is a promise about who may import what.',
    questions: [
      'Who will import this code: only this module, or other modules too?',
      'How many binaries does this module produce?',
      'Is there a real boundary here, or am I splitting for tidiness?',
      'Under which parent does this internal directory sit, and so who may import it?',
      'Does this need its own module, with its own versions and release cycle?',
    ],
    approach: [
      'Start with one package at the module root.',
      'Add cmd/NAME/ when a second binary appears, naming the directory after the binary.',
      'Move code other modules must not depend on under internal/.',
      'Split a package only where its parts meet through a small, clear interface, not by layer names.',
      'Keep fixtures in testdata/, and split into multiple modules only when release cycles truly differ.',
    ],
    rulesOfThumb: [
      'Stay flat until it hurts; every package split creates an API boundary to maintain.',
      'When unsure, put it under internal/: making code public later is easy, taking it back is a breaking change.',
      'One directory holds one package (plus its external _test package).',
      'Avoid deep layouts copied from other ecosystems (pkg/, models/, utils/) unless a real need appears.',
    ],
    misconceptions: [
      {
        myth: 'Go projects need src/ and pkg/ directories.',
        reality: 'Neither is required, and the official layout guide does not ask for them; cmd/ is a convention, and internal/ is the only layout rule the go command enforces.',
      },
      {
        myth: 'internal/ hides code from everything outside that directory.',
        reality: 'Any package in the tree rooted at the parent of internal/ may import it, including sibling directories of internal/.',
      },
    ],
    models: ['boundaries-and-contracts', 'simplest-thing-then-evolve', 'reversible-decisions'],
  },
}
