import type { Lesson } from '../../../types/content.ts'

export const lesson: Lesson = {
  id: 'l1-setup-install',
  moduleId: 'l1-m2-setup',
  title: 'Installing Go and the toolchain',
  minutes: 12,
  glossary: ['goroot', 'gopath', 'go-command', 'module-cache', 'build-cache', 'go-install'],
  objectives: [
    'Install Go from go.dev/dl and verify it with go version and go env',
    'Explain what GOROOT, GOPATH, GOBIN, GOMODCACHE and GOCACHE hold today',
    'Understand automatic toolchain switching (GOTOOLCHAIN, Go 1.21+)',
    'Set up an editor with gopls',
  ],
  skills: ['fundamentals'],
  intro: `A Go installation is one directory tree: the \`go\` command, the compiler and linker, and the full standard library source. Download it from **go.dev/dl** (installer for macOS/Windows, a tarball for Linux), put its \`bin\` directory on your \`PATH\`, and run \`go version\`.

Go is unusually self-contained: the \`go\` command is the build system, dependency manager, test runner, formatter front end and documentation tool. There is no separate Maven/npm/pip to install. That is a deliberate choice - one standard toolchain means every Go project builds the same way.

Two environment names confuse newcomers because their meaning changed over time: **GOROOT** (where Go itself is installed) and **GOPATH** (a per-user work area). Since Go 1.16, **module mode** is the default, so you no longer put your code inside GOPATH.`,
  analogy: `GOROOT is the factory that came in the box: the machines (compiler, linker) and the parts catalog (standard library). You never modify it. GOPATH is your personal warehouse: downloaded third-party parts live on its shelves (\`pkg/mod\`) and finished tools you installed sit by the door (\`bin\`). Your actual projects can live anywhere you like.`,
  visual: {
    spec: { kind: 'toolchain', props: { command: 'install' } },
    caption: `**Conceptual model** of where the toolchain puts things. \`go install\` compiles a command and writes the executable to **GOBIN** (default \`$GOPATH/bin\`, i.e. \`~/go/bin\`). Compiled packages are reused from the **build cache** (\`GOCACHE\`), and downloaded modules live in the **module cache** (\`GOMODCACHE\`, default \`$GOPATH/pkg/mod\`).`,
  },
  internals: `### The directories that matter (\`go env\` shows them all)
- **GOROOT** - the Go installation (e.g. \`/usr/local/go\`). The \`go\` command finds it from its own location; **do not set it** unless you really know why.
- **GOPATH** - defaults to \`$HOME/go\`. In module mode it no longer decides how imports resolve; it still holds the **module cache** (\`$GOPATH/pkg/mod\`) and is the default parent of **GOBIN** (\`$GOPATH/bin\`).
- **GOBIN** - where \`go install\` writes executables. Add it to \`PATH\`: \`export PATH="$PATH:$(go env GOPATH)/bin"\`.
- **GOCACHE** - the build cache (e.g. \`~/.cache/go-build\` on Linux). It is why rebuilding unchanged code is nearly instant.
- **GOPROXY / GOSUMDB** - where modules are downloaded from (default \`https://proxy.golang.org,direct\`) and the checksum database that verifies them (\`sum.golang.org\`).

### Toolchain switching (Go 1.21+)
A Go distribution is a \`go\` command plus a bundled toolchain. With the default \`GOTOOLCHAIN=auto\`, if a module's \`go.mod\` says \`go 1.28.0\` but you have Go 1.27.5, the \`go\` command looks for (or downloads and caches) a go1.28.0 toolchain and runs it. Set \`GOTOOLCHAIN=local\` to forbid that; then the command refuses to build a module that requires a newer Go.

### Persisting settings
\`go env -w NAME=value\` writes to a per-user config file (see \`go env GOENV\`), so you don't need shell exports for Go-specific settings.`,
  deepDive: `### Why GOPATH used to matter
Before modules (Go 1.11 introduced them, Go 1.16 made them default), all code had to live under \`$GOPATH/src/<import path>\`, there was one version of each dependency per machine, and builds were not reproducible. Module mode replaced that with per-project \`go.mod\` files and versioned, read-only module cache entries. \`GO111MODULE=off\` still selects the old GOPATH mode, but you should not need it.

### Multiple Go versions
Besides automatic switching, you can install a specific release side by side: \`go install golang.org/dl/go1.26.0@latest\` then \`go1.26.0 download\`, and run it as \`go1.26.0 version\`.

### Editor setup
Install **gopls**, the official Go language server: VS Code's Go extension and GoLand handle it for you; Neovim, Emacs, Helix and others talk to it via LSP. It provides completion, go-to-definition, rename, diagnostics, and runs \`gofmt\`/\`goimports\` on save.`,
  example: {
    code: `package main

import (
	"fmt"
	"runtime"
)

func main() {
	// Facts about the toolchain that built this binary and where it runs.
	fmt.Println("Go version:", runtime.Version())
	fmt.Println("OS/arch:   ", runtime.GOOS+"/"+runtime.GOARCH)
	fmt.Println("compiler:  ", runtime.Compiler)
	fmt.Println("CPUs:      ", runtime.NumCPU())
}
`,
    runnable: true,
    nondeterministic: true,
  },
  walkthrough: [
    { lines: [3, 6], text: `The \`runtime\` package exposes facts about the running program. It is part of the standard library that lives under GOROOT.` },
    { lines: [10, 10], text: `\`runtime.Version()\` returns the Go version the binary was **built with** (e.g. \`go1.27.5\`), not whatever \`go\` happens to be on your PATH now.` },
    { lines: [11, 11], text: `\`GOOS\` and \`GOARCH\` are constants fixed at compile time: the target the binary was compiled for. Cross-compiling changes them.` },
    { lines: [12, 13], text: `\`runtime.Compiler\` is \`"gc"\` for the standard toolchain. \`NumCPU\` is the number of logical CPUs usable by this process - the output varies by machine, which is why this example has no fixed expected output.` },
  ],
  mistakes: [
    {
      title: 'Setting GOROOT by hand',
      wrong: `export GOROOT=/usr/local/go-old   # left over from an old install`,
      right: `# don't set GOROOT; put the right go on PATH
export PATH="$PATH:/usr/local/go/bin"`,
      explanation: `The \`go\` command locates its own installation. A stale GOROOT pointing at a different version produces confusing errors like a compiler and standard library that don't match. Remove the export and check \`go env GOROOT\`.`,
    },
    {
      title: 'Putting projects in $GOPATH/src and expecting GOPATH mode',
      explanation: `In module mode (default since Go 1.16) imports resolve through \`go.mod\`, not your directory location. Create a module anywhere with \`go mod init\`. Error messages like \`go: go.mod file not found in current directory or any parent directory\` mean you are outside a module.`,
    },
    {
      title: 'Installed tools are "command not found"',
      wrong: `go install golang.org/x/tools/cmd/stringer@latest
stringer -help   # command not found`,
      right: `export PATH="$PATH:$(go env GOPATH)/bin"
stringer -help`,
      explanation: `\`go install\` writes to GOBIN (default \`$GOPATH/bin\`), which is not on PATH by default.`,
    },
    {
      title: 'Untarring over an existing install',
      explanation: `On Linux, the official instructions say to \`rm -rf /usr/local/go\` *before* extracting a new tarball. Extracting on top of an old tree leaves stale files and is known to produce broken installations.`,
    },
  ],
  bestPractices: [
    `Install from go.dev/dl (or a package manager that tracks it) and verify with \`go version\` and \`go env\`.`,
    `Leave GOROOT and GOPATH at their defaults; add \`$(go env GOPATH)/bin\` to PATH.`,
    `Use \`go env -w\` for persistent Go settings instead of scattering shell exports.`,
    `Let \`GOTOOLCHAIN=auto\` pick the toolchain a module asks for; pin versions in \`go.mod\`, not on each laptop.`,
    `Use gopls in your editor and format on save.`,
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'In module mode (Go 1.16+), what does GOPATH still hold by default?',
      options: [
        'Nothing - it was removed',
        'All of your project source code, under src/',
        'The module cache (pkg/mod) and the default install directory for commands (bin)',
        'The compiler and standard library',
      ],
      answer: 2,
      explanation: `GOPATH no longer defines import resolution, but \`$GOPATH/pkg/mod\` is the default module cache and \`$GOPATH/bin\` is the default GOBIN. The compiler and standard library live in GOROOT.`,
    },
    {
      kind: 'mcq',
      prompt: 'You have Go 1.27.5 with default settings and open a module whose go.mod says `go 1.28.0`. What happens when you run `go build`?',
      options: [
        'It fails with a syntax error in go.mod',
        'It builds with 1.27.5 and ignores the line',
        'The go command switches to (finding or downloading) a go1.28.0 toolchain and builds with it',
        'It upgrades your system installation in GOROOT',
      ],
      answer: 2,
      explanation: `With \`GOTOOLCHAIN=auto\` (the default since Go 1.21), a newer \`go\` line triggers toolchain switching; downloaded toolchains are cached in the module cache, GOROOT is not modified. With \`GOTOOLCHAIN=local\` the build would refuse instead.`,
    },
    {
      kind: 'predict',
      prompt: 'Given a GOPATH of /home/ana/go, what does this print?',
      code: `package main

import (
	"fmt"
	"path/filepath"
)

func main() {
	gopath := "/home/ana/go"
	fmt.Println(filepath.Join(gopath, "bin"))
	fmt.Println(filepath.Join(gopath, "pkg", "mod"))
}
`,
      answer: `/home/ana/go/bin
/home/ana/go/pkg/mod`,
      explanation: `These are the default GOBIN and GOMODCACHE locations derived from GOPATH. (\`filepath.Join\` uses \`/\` on Linux and macOS.)`,
    },
    {
      kind: 'findbug',
      prompt: '`go vet` flags one line of this program. Which one?',
      code: `package main

import (
	"fmt"
	"runtime"
)

func main() {
	fmt.Println("os:", runtime.GOOS)
	fmt.Println("version:", runtime.Version)
}
`,
      bugLines: [10],
      explanation: `\`runtime.Version\` is a function; without \`()\` you pass the function value itself, and vet reports \`fmt.Println arg runtime.Version is a func value, not called\`. \`runtime.GOOS\` is a constant, so line 9 is fine.`,
    },
  ],
  exercises: [
    {
      id: 'l1-setup-install-ex1',
      title: 'Report the build target',
      kind: 'complete',
      difficulty: 'easy',
      prompt: `Implement \`target() string\` so it returns the OS and architecture this binary was compiled for, in the same \`os/arch\` form that \`go version\` prints - for example \`linux/amd64\` or \`darwin/arm64\`.

A test compares your result with the \`runtime\` constants, so it passes on any machine.`,
      starter: `package main

import "fmt"

// target returns "GOOS/GOARCH" for this binary, e.g. "linux/amd64".
func target() string {
	// TODO: use the runtime package
	return ""
}

func main() {
	fmt.Println("built for", target())
}
`,
      solution: `package main

import (
	"fmt"
	"runtime"
)

// target returns "GOOS/GOARCH" for this binary, e.g. "linux/amd64".
func target() string {
	return runtime.GOOS + "/" + runtime.GOARCH
}

func main() {
	fmt.Println("built for", target())
}
`,
      hints: [
        'Import `"runtime"` - it is part of the standard library.',
        '`runtime.GOOS` and `runtime.GOARCH` are string constants.',
        'Concatenate with `+`: `runtime.GOOS + "/" + runtime.GOARCH`.',
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"runtime"
	"testing"
)

func TestTarget(t *testing.T) {
	want := runtime.GOOS + "/" + runtime.GOARCH
	if got := target(); got != want {
		t.Fatalf("target() = %q, want %q", got, want)
	}
}
`,
      },
      expectedOutputDescription: 'The test passes when `target()` returns e.g. `linux/amd64`.',
    },
  ],
  summary: [
    'Install from go.dev/dl, add the bin directory to PATH, verify with go version and go env.',
    'GOROOT is the Go installation - let the go command find it.',
    'GOPATH (default ~/go) still holds the module cache (pkg/mod) and default GOBIN (bin); code can live anywhere since module mode became default in Go 1.16.',
    'Since Go 1.21, GOTOOLCHAIN=auto lets the go command run the toolchain version a module requires.',
    'Use gopls for editor support.',
  ],
  furtherReading: [
    { title: 'Download and install', url: 'https://go.dev/doc/install', kind: 'official' },
    { title: 'Managing Go installations', url: 'https://go.dev/doc/manage-install', kind: 'official', note: 'Multiple versions side by side; uninstalling.' },
    { title: 'Go Toolchains', url: 'https://go.dev/doc/toolchain', kind: 'official', note: 'GOTOOLCHAIN and automatic switching.' },
    { title: 'Go Modules Reference: environment variables', url: 'https://go.dev/ref/mod#environment-variables', kind: 'official' },
    { title: 'gopls, the Go language server', url: 'https://go.dev/gopls/', kind: 'official' },
  ],
  thinking: {
    model: 'A Go install is one self-contained folder plus a few caches in your home directory. When something "cannot be found", the question is always which of three places is involved: the toolchain (`GOROOT`), the module and build caches (`GOMODCACHE`, `GOCACHE`), or where installed binaries land (`GOBIN`) and whether that is on `PATH`.',
    questions: [
      'Which `go` binary is my shell actually running (`which go`, `go version`)?',
      'What does `go env` say for GOROOT, GOPATH, GOBIN and GOTOOLCHAIN?',
      'Is the missing thing a toolchain, a dependency, or an installed command?',
      'Did a `go.mod` line ask for a newer toolchain and trigger a download?',
    ],
    approach: [
      'Run `go version` and `go env` before changing anything.',
      'Classify the symptom: wrong version, missing package, or command not found.',
      'Fix the one variable that controls it (PATH for commands, GOTOOLCHAIN for versions) instead of setting everything.',
      'Open a new shell and re-run `go env` to confirm the change stuck.',
    ],
    rulesOfThumb: [
      'Never set GOROOT by hand unless you have several installs and know why; the `go` command finds its own root.',
      'Put `$(go env GOBIN)` or `$(go env GOPATH)/bin` on PATH once, and installed tools just work.',
      'Install a new Go by removing the old tree first; untarring over it leaves stale files.',
      'Let `GOTOOLCHAIN=auto` handle per-project versions; pin with a `toolchain` line only when the project needs it.',
    ],
    misconceptions: [
      {
        myth: 'Your code must live inside GOPATH/src.',
        reality: 'Since module mode became the default (Go 1.16), code can live anywhere; GOPATH now mainly holds the module cache and default bin directory.',
      },
    ],
    models: ['change-one-thing', 'short-feedback-loops'],
  },
}
