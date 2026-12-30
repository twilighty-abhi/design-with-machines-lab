import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
  id: 'l1-setup-commands',
  moduleId: 'l1-m2-setup',
  title: 'go run, go build and go install',
  minutes: 12,
  glossary: ['go-run', 'go-build', 'go-install', 'build-cache', 'go-command', 'package-main'],
  objectives: [
    'Explain what go run, go build and go install each produce and where',
    'Describe the build pipeline and the role of the build cache',
    'Pass command-line arguments and stamp a version with -ldflags -X',
    'Install a tool at a specific version with go install pkg@version',
  ],
  skills: ['fundamentals'],
  intro: `All three commands run the same pipeline - compile packages, link a binary - and differ only in **what happens to the binary**:

- \`go run .\` builds the main package and **executes** it right away. Arguments after the package go to your program: \`go run . Ana\`.
- \`go build\` builds and **writes the executable** to the current directory (named after the last element of the package's import path, e.g. \`todo\` for \`example.com/todo\`, or set with \`-o\`). For non-main packages or multiple packages it only checks that they compile.
- \`go install\` builds and **puts the executable in GOBIN** (default \`~/go/bin\`) so it is on your PATH.

Go needs no Makefile for this because the source itself describes the build: the \`package\` clause, the \`import\` lines and \`go.mod\` are all the go command needs to find, order and compile every dependency.`,
  analogy: `Think of a print shop. \`go run\` is "print me a copy, I'll read it at the counter" - the copy is not handed to you to keep. \`go build\` is "print it and give it to me here". \`go install\` is "print it and put it on my shelf at home" (GOBIN). In all three, plates already made for unchanged pages (the build cache) are reused.`,
  visual: {
    spec: { kind: 'toolchain', props: { command: 'run' } },
    caption: `**Conceptual model** of the pipeline. Switch between \`run\`, \`build\` and \`install\`: the compile and link stages are identical; only the destination of the executable changes. Packages whose inputs haven't changed come straight from the **build cache**, which is why the second build is much faster.`,
  },
  internals: `### What the go command does (gc implementation detail)
1. **Load** packages: read \`go.mod\`, resolve imports to packages (standard library, your module, or the module cache).
2. **Plan** a dependency graph; packages are compiled in dependency order, in parallel where possible.
3. For each package, compute a hash of its inputs (sources, flags, dependency results, Go version). If the **build cache** (\`go env GOCACHE\`) has an entry, reuse it; otherwise run the **compiler** (\`go tool compile\`).
4. **Link** (\`go tool link\`) the main package with all dependencies and the runtime into one executable.

Use \`go build -x\` to print every command it runs, and \`go build -n\` to print them without running.

### Where executables go
- \`go run\`: a temporary location; since Go 1.24, \`go run\` executables are also cached in the build cache, making repeated runs faster.
- \`go build\`: current directory; \`go build -o bin/app\` to choose.
- \`go install\`: \`$GOBIN\`, default \`$GOPATH/bin\`.

### Install a tool at a version
\`go install golang.org/x/tools/cmd/stringer@v0.30.0\` (or \`@latest\`) builds that tool in module-aware mode, **ignoring** the current directory's \`go.mod\`, so it never changes your project's dependencies.`,
  deepDive: `### Useful build flags
- \`-o path\` - output file or directory.
- \`-race\` - build with the data race detector (for testing; slower).
- \`-ldflags "-X main.version=1.2.0"\` - set a package-level **string variable** at link time. Common for version stamping.
- \`-ldflags "-s -w"\` - omit the symbol table and DWARF debug info for a smaller binary.
- \`-trimpath\` - remove local file system paths from the binary (reproducible builds).
- \`GOOS=windows GOARCH=amd64 go build\` - cross-compile.

### Build info is embedded
The binary records the module path, dependency versions, Go version and build settings. Since Go 1.24 \`go build\` also stamps the main module's version from VCS tags/commits. Inspect any binary with \`go version -m ./app\`.`,
  example: {
    code: `package main

import (
	"fmt"
	"os"
)

// version is replaced at link time, e.g.:
//
//	go build -ldflags "-X main.version=1.2.0"
var version = "dev"

func main() {
	fmt.Println("greet", version)

	name := "world"
	if len(os.Args) > 1 {
		name = os.Args[1] // go run . Ana  ->  os.Args[1] == "Ana"
	}
	fmt.Printf("hello, %s\\n", name)
}
`,
    runnable: true,
    expectedOutput: `greet dev
hello, world`,
  },
  walkthrough: [
    { lines: [8, 11], text: `A package-level \`string\` variable with a default. The linker flag \`-X main.version=1.2.0\` overwrites its initial value in the binary - no code change needed. It only works for string variables initialized with a constant (or not at all).` },
    { lines: [14, 14], text: `With a plain \`go run .\` or \`go build\`, nothing overrides it, so this prints \`greet dev\`.` },
    { lines: [16, 19], text: `\`os.Args[0]\` is the program path; real arguments start at index 1. Anything after the package in \`go run . Ana\` is passed to the program. The playground passes no arguments, so \`len(os.Args)\` is 1.` },
    { lines: [20, 20], text: `\`Printf\` with \`%s\` formats the string; note the explicit \`\\n\`.` },
  ],
  mistakes: [
    {
      title: 'Running a single file and missing the rest of the package',
      wrong: `go run main.go        # main.go calls helper() defined in util.go`,
      right: `go run .`,
      explanation: `Passing file names builds **only those files** as the package, so you get \`undefined: helper\`. \`go run .\` builds the whole package in the current directory.`,
    },
    {
      title: 'Trying to run a package that is not main',
      wrong: `package hello

func main() {}`,
      right: `package main

func main() {}`,
      explanation: `Only \`package main\` produces an executable. \`go run .\` fails with \`package example.com/hello is not a main package\`, and \`go build\` on a non-main package silently produces nothing (it just checks compilation).`,
    },
    {
      title: 'Using go get to install tools',
      wrong: `go get golang.org/x/tools/cmd/stringer`,
      right: `go install golang.org/x/tools/cmd/stringer@latest`,
      explanation: `Since Go 1.18 \`go get\` only manages dependencies in \`go.mod\`; it no longer builds or installs commands. \`go install pkg@version\` installs a tool without touching your module.`,
    },
  ],
  bestPractices: [
    `Use \`go run .\` while iterating, \`go build -o\` for artifacts, \`go install pkg@version\` for tools.`,
    `Refer to packages (\`.\`, \`./cmd/app\`, \`./...\`) rather than lists of files.`,
    `Run \`go vet ./...\` and \`go test ./...\` alongside builds; \`go build ./...\` is a fast "does everything compile" check.`,
    `Stamp versions with \`-ldflags -X\` (or rely on VCS stamping) and check them with \`go version -m\`.`,
    `Pin tool versions (\`@v1.2.3\`) in scripts and CI instead of \`@latest\` for reproducibility.`,
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Where does `go install` put an executable by default?',
      options: ['The current directory', '$GOROOT/bin', '$GOBIN, which defaults to $GOPATH/bin (~/go/bin)', 'A temporary directory that is deleted afterwards'],
      answer: 2,
      explanation: `\`go build\` writes to the current directory, \`go run\` uses a temporary/cached location, and \`go install\` writes to GOBIN.`,
    },
    {
      kind: 'mcq',
      prompt: 'What does `go build ./...` do in a module with several packages?',
      options: [
        'Writes one executable per package into the current directory',
        'Compiles all packages and discards the results - a check that everything builds',
        'Installs every command into GOBIN',
        'Runs all main packages',
      ],
      answer: 1,
      explanation: `When building multiple packages (or one non-main package) without \`-o\`, \`go build\` only verifies compilation. Compiled packages still land in the build cache, so later builds are faster.`,
    },
    {
      kind: 'mcq',
      prompt: 'Why is the second `go build` of an unchanged project almost instant?',
      options: [
        'The binary is never rebuilt once it exists',
        'Compiled packages are looked up in the build cache by a hash of their inputs',
        'Go compiles lazily at run time',
        'go.sum stores compiled code',
      ],
      answer: 1,
      explanation: `Each package's inputs (sources, flags, dependencies, Go version) are hashed; matching cache entries are reused. Change one file and only that package and its dependents are recompiled.`,
    },
    {
      kind: 'predict',
      prompt: 'The playground runs your program with no arguments. What does this print?',
      code: `package main

import (
	"fmt"
	"os"
)

var version = "dev"

func main() {
	fmt.Println(len(os.Args), version)
}
`,
      answer: `1 dev`,
      explanation: `\`os.Args\` always contains the program name at index 0, so its length is 1 when no arguments are passed. Nothing set \`-ldflags -X main.version=...\`, so \`version\` keeps its initial value.`,
    },
    {
      kind: 'findbug',
      prompt: '`go run .` refuses to run this program. Which line is the problem?',
      code: `package hello

import "fmt"

func main() {
	fmt.Println("hi")
}
`,
      bugLines: [1],
      explanation: `An executable must be in \`package main\`. A \`func main\` in any other package is just an ordinary function, and \`go run\` reports that the package is not a main package.`,
    },
  ],
  exercises: [
    {
      id: 'l1-setup-commands-ex1',
      title: 'Greet from command-line arguments',
      kind: 'complete',
      difficulty: 'easy',
      prompt: `Implement \`greeting(args []string) string\`. \`args\` has the same shape as \`os.Args\`: \`args[0]\` is the program name.

- No user arguments → \`"hello, world"\`
- Otherwise greet every argument, joined with \`" and "\`: \`["app", "Ana", "Bo"]\` → \`"hello, Ana and Bo"\`.

\`main\` passes the real \`os.Args\`; the test checks several argument lists.`,
      starter: `package main

import (
	"fmt"
	"os"
)

func greeting(args []string) string {
	// TODO: skip args[0]; join the rest with " and "
	return ""
}

func main() {
	fmt.Println(greeting(os.Args))
}
`,
      solution: `package main

import (
	"fmt"
	"os"
	"strings"
)

func greeting(args []string) string {
	if len(args) < 2 {
		return "hello, world"
	}
	return "hello, " + strings.Join(args[1:], " and ")
}

func main() {
	fmt.Println(greeting(os.Args))
}
`,
      hints: [
        'User arguments are `args[1:]` - everything after the program name.',
        'If `len(args) < 2` there are no user arguments.',
        '`strings.Join(args[1:], " and ")` builds the list; remember to import `"strings"`.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func TestGreeting(t *testing.T) {
	tests := []struct {
		args []string
		want string
	}{
		{[]string{"app"}, "hello, world"},
		{[]string{"app", "Ana"}, "hello, Ana"},
		{[]string{"app", "Ana", "Bo"}, "hello, Ana and Bo"},
	}
	for _, tt := range tests {
		if got := greeting(tt.args); got != tt.want {
			t.Errorf("greeting(%q) = %q, want %q", tt.args, got, tt.want)
		}
	}
}
`,
      },
      expectedOutputDescription: 'Tests pass for zero, one and two arguments.',
    },
  ],
  summary: [
    'go run = compile + execute (binary not kept in your directory); go build = compile + write executable here; go install = compile + write to GOBIN.',
    'All share one pipeline: load packages, compile in dependency order, link with the runtime; unchanged packages come from the build cache.',
    'Build packages (go run ., ./cmd/app), not individual files.',
    'go install pkg@version installs tools without touching your go.mod; go get only edits dependencies.',
    'Stamp versions with -ldflags "-X main.version=..." and inspect binaries with go version -m.',
  ],
  furtherReading: [
    { title: 'Tutorial: Compile and install the application', url: 'https://go.dev/doc/tutorial/compile-install', kind: 'tutorial' },
    { title: 'How to Write Go Code', url: 'https://go.dev/doc/code', kind: 'official', note: 'Modules, packages, go build/install in practice.' },
    { title: 'Command go', url: 'https://pkg.go.dev/cmd/go', kind: 'package', note: 'Full reference for every subcommand and flag.' },
    { title: 'Go Modules Reference: go install', url: 'https://go.dev/ref/mod#go-install', kind: 'official' },
  ],
  thinking: {
    model: 'Picture one pipeline (load packages, compile in dependency order, link) with three exits: `go run` executes the binary and throws it away, `go build` drops it here, `go install` drops it in GOBIN. The build cache sits in the middle, so only changed packages are recompiled.',
    questions: [
      'Do I want to execute once, ship a file, or put a tool on my PATH?',
      'Am I naming a package (`.`, `./cmd/app`) or a single file?',
      'Is the target package `main`?',
      'Should this change my `go.mod` (`go get`) or not (`go install pkg@version`)?',
    ],
    approach: [
      'Decide where the binary should end up; that picks the command.',
      'Name packages, not files, so every file in the package is compiled.',
      'Pass program arguments after the package path, and build flags before it.',
      'Check what you built with `go version -m <binary>`.',
    ],
    rulesOfThumb: [
      'Use `go run .`, not `go run main.go`; the file form silently ignores the package\'s other files.',
      'Install tools with `go install pkg@version`; `go get` is only for editing dependencies.',
      'Stamp release builds with `-ldflags "-X main.version=..."` so a running binary can report what it is.',
    ],
    misconceptions: [
      {
        myth: '`go run` is an interpreter.',
        reality: 'It compiles and links a real binary in a temporary location, runs it, and then removes it.',
      },
    ],
    models: ['short-feedback-loops', 'follow-one-request'],
  },
}
