import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l6c.ts'

export const lesson: Lesson = {
  id: 'l6-linker-flags',
  moduleId: 'l6-m23-linker',
  title: 'Linker flags and build metadata',
  minutes: 14,
  glossary: ['ldflags-x', 'build-info', 'go-build', 'pseudo-version'],
  objectives: [
    'Describe what the Go linker does, including dead-code elimination',
    'Inject version strings with -ldflags -X and know when -X silently does nothing',
    'Shrink binaries with -s -w and understand what is lost',
    'Read embedded module and VCS metadata with runtime/debug.ReadBuildInfo and go version -m',
  ],
  skills: ['production'],
  intro: md(
    "After the compiler turns each package into an object file, the **linker** (`go tool link`) combines them into one executable. It resolves references between packages, lays out code and data, drops everything unreachable, and writes the platform's executable format (ELF, Mach-O, PE or wasm). It also embeds tables the runtime needs: type information for the GC and reflection, and the PC-to-line tables that make stack traces work.",
    "You talk to the linker through `go build -ldflags`. In practice three uses cover almost everything: **stamping a version** into the binary, **stripping** debug information to shrink it, and, without any flags at all, reading the **build metadata** the go command embeds automatically.",
  ),
  analogy: md(
    "If compiling is printing the chapters of a book, linking is binding them: ordering pages, writing the table of contents and index, leaving out chapters nobody references, and stamping the edition number on the spine. `-X` lets you choose what's printed on the spine; `-s -w` leaves out the appendix for debuggers; build info is the printer's colophon on the last page.",
  ),
  visual: {
    spec: { kind: 'toolchain', props: { command: 'build' } },
    caption: md(
      "Step to the **link** stage: every compiled package (from the cache or freshly compiled) is fed to the linker, which produces the single binary. `-ldflags` options apply here, so changing them relinks without recompiling packages. The go command also passes the linker the module and VCS information that `debug.ReadBuildInfo` reads back at run time.",
    ),
  },
  internals: md(
    "### Dead-code elimination (gc linker)",
    "The linker starts from `main.main`, package initializers and a few runtime roots, and keeps only symbols reachable from them. An unexported function nobody calls isn't in the binary at all; recorded with Go 1.27.5, `go tool nm app | grep main.unused` found nothing. Methods are kept conservatively when reflection or interface calls might reach them, which is one reason heavy `reflect` use (for example `reflect.Value.MethodByName` with a non-constant name) makes binaries larger.",
    "### -X: set a string variable at link time",
    fence(`var version = "dev" // in package main

$ go build -ldflags "-X main.version=v1.4.2" -o app .
$ ./app
version: v1.4.2`, 'text'),
    "The argument is `importpath.name=value`; for package main the import path is `main`, for others the full path (`-X example.com/app/internal/build.Version=v1.4.2`). From the `cmd/link` docs and recorded behavior:",
    "- It works only on a **package-level `string` variable**, uninitialized or initialized to a constant string. On another type it fails: `main.count: cannot set with -X: not a var of type string (type:int)`.\n- On a **constant**, or a variable initialized by a function call (`var v = strings.ToUpper(\"dev\")`), it has no effect and gives **no error**: the initializer runs at startup and overwrites the value.\n- A **misspelled name** is silently ignored too: `-X main.versoin=v1` left `version: dev`.",
    "### -s -w: strip symbols and DWARF",
    "`-s` omits the symbol table and `-w` omits DWARF debug information. Since Go 1.22, `-s` implies `-w` unless you write `-w=0`, so `-s -w` is redundant but common and harmless. Recorded for a small program:",
    fence(`2434370  app    (default)
1560736  app2   (-ldflags "-s -w" -trimpath)`, 'text'),
    "About a third smaller. **Panic stack traces still show function names and line numbers**, because the runtime uses its own PC-line tables, which are never stripped. What you lose is the ability to debug the binary with Delve or gdb and to inspect it with `go tool nm`. Many teams strip release builds and keep an unstripped copy for post-mortem debugging.",
    "### Build info: embedded automatically",
    "Since Go 1.18 the go command embeds the main module, every dependency with its version and checksum, and the build settings. When building inside a VCS checkout it adds `vcs.revision`, `vcs.time` and `vcs.modified` (`-buildvcs=auto`, the default). Since **Go 1.24**, the main module's version is also derived from VCS: a build at a tagged commit reports that tag, otherwise a pseudo-version, with `+dirty` if there are uncommitted changes. Recorded with Go 1.27.5 in a git repo whose HEAD is tagged `v1.4.2`:",
    fence(`$ go version -m app
app: go1.27.5
	path	example.com/app
	mod	example.com/app	v1.4.2
	build	-buildmode=exe
	build	-compiler=gc
	build	CGO_ENABLED=0
	build	GOARCH=amd64
	build	GOOS=linux
	build	GOAMD64=v1
	build	vcs=git
	build	vcs.revision=e31b1772ee9821bf8dd0fcccf42707908bf8c3cd
	build	vcs.time=2026-12-23T08:06:34Z
	build	vcs.modified=false`, 'text'),
    "A program reads the same data with `debug.ReadBuildInfo()`. That often makes `-X` unnecessary: tag the commit, build normally, and report `info.Main.Version` and `vcs.revision`.",
  ),
  deepDive: md(
    "### Other linker flags worth knowing",
    "- `-ldflags=-extldflags=-static` passes flags to the external C linker; only relevant with cgo.\n- `-linkmode=internal|external`: Go uses its own linker unless cgo requires the system one.\n- `-ldflags=-buildid=` sets the build ID; reproducible-build pipelines sometimes clear it, though `-trimpath` plus identical inputs is normally enough.\n- `go build -ldflags=-v` prints the linker's own steps, and `go tool link -help` lists every flag.\n- Go 1.27 adds `-macos` and `-macsdk` to set the macOS versions recorded in Mach-O binaries.",
    "### Finding what makes a binary big",
    "`go tool nm -size -sort size app | head` lists the largest symbols. Typical culprits are large dependencies pulled in by one import, generated tables (Unicode, timezone data via `time/tzdata`), and reflection-heavy packages. `go version -m` lists every dependency that made it into the binary.",
    "### -X versus build info",
    "`-X` is still useful for values the go command can't know: a CI build number, a release channel, a build host. For the version and commit, prefer the embedded VCS info: it can't be forgotten by a build script, and `go version -m` reads it even from a binary that won't start.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"runtime"
	"runtime/debug"
)

// Overridden at link time with:
//
//	go build -ldflags "-X main.version=v1.4.2" .
var version = "dev"

// buildVersion prefers the linker-injected version, then the module
// version the go command stamped from VCS tags, then "unknown".
func buildVersion(info *debug.BuildInfo) string {
	if version != "dev" {
		return version
	}
	if v := info.Main.Version; v != "" && v != "(devel)" {
		return v
	}
	return "unknown"
}

func setting(info *debug.BuildInfo, key string) string {
	for _, s := range info.Settings {
		if s.Key == key {
			return s.Value
		}
	}
	return "(not set)"
}

func main() {
	info, ok := debug.ReadBuildInfo()
	if !ok {
		fmt.Println("no build info (binary not built in module mode)")
		return
	}
	fmt.Println("version:", buildVersion(info))
	fmt.Println("main module version:", info.Main.Version)
	fmt.Println("same Go as runtime:", info.GoVersion == runtime.Version())
	fmt.Println("compiler:", setting(info, "-compiler"))
	fmt.Println("vcs.revision:", setting(info, "vcs.revision"))
}`,
    expectedOutput: `version: unknown
main module version: (devel)
same Go as runtime: true
compiler: gc
vcs.revision: (not set)`,
  },
  walkthrough: [
    { lines: [9, 12], text: "The `-X` target: a package-level `string` variable initialized to a constant. In the sandbox no `-ldflags` are passed, so it keeps `\"dev\"`." },
    { lines: [14, 24], text: "A common fallback chain. With `-X` the injected value wins; otherwise a tagged build reports its tag via `Main.Version`; a local build reports `(devel)`, treated as unknown here." },
    { lines: [35, 40], text: "`ReadBuildInfo` returns false only for binaries built without module support. Anything built by a modern go command has it." },
    { lines: [41, 45], text: "In the sandbox the program is built from a temporary directory with no git repository, so there is no VCS stamp and the main module is `(devel)`. Built in a tagged git checkout, the same program printed `version: v1.4.2` and a real `vcs.revision`." },
  ],
  mistakes: [
    {
      title: 'Using -X on a constant',
      wrong: `const version = "dev"

// go build -ldflags "-X main.version=v1.4.2"  → still prints "dev"`,
      right: `var version = "dev"`,
      explanation: "Constants are folded into the code at compile time; there's no variable for the linker to set. The linker gives **no error**. The same happens if the variable's initializer calls a function, because the initializer overwrites the linked value at startup.",
    },
    {
      title: 'Wrong import path in -X',
      wrong: `go build -ldflags "-X internal/build.Version=v1.4.2"
go build -ldflags "-X main.versoin=v1.4.2"`,
      right: `go build -ldflags "-X example.com/app/internal/build.Version=v1.4.2"`,
      explanation: "The symbol must be the full import path plus the name. A wrong path or typo is silently ignored (recorded: the misspelled `versoin` left `version: dev`). Add a CI check that runs `./app --version` and compares the output with the expected tag.",
    },
    {
      title: 'Expecting -s -w to hide your code',
      wrong: `go build -ldflags "-s -w"   # "now nobody can see function names"`,
      right: `// Stripping is for size. Function names, file paths (use -trimpath)
// and type names remain for stack traces and reflection.`,
      explanation: "The runtime's PC-line tables and type metadata are always kept: recorded panics from a stripped binary still showed `main.main()` with file and line. `-s -w` saves space; it isn't obfuscation.",
    },
  ],
  bestPractices: [
    "Tag releases in git and rely on the embedded module version and `vcs.revision`; add `-X` only for data the go command can't know.",
    "Keep `-X` targets as package-level `var name string` with a constant default, in one small `version` or `build` package.",
    "Strip release binaries with `-ldflags=\"-s -w\"` if size matters, and archive the unstripped build for debugging.",
    "Expose build info in a `--version` flag or a `/debug/version` endpoint.",
    "Use `go version -m` to audit exactly which dependency versions shipped.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'Which declaration can `-ldflags "-X main.commit=abc123"` set?',
      options: [
        '`const commit = "unknown"`',
        '`var commit string`',
        '`var commit = getCommit()`',
        '`var commit []byte`',
      ],
      answer: 1,
      explanation: "Only package-level string variables that are uninitialized or initialized to a constant. A const isn't a variable, a function-call initializer overwrites the value at startup, and non-string types are rejected with `cannot set with -X: not a var of type string`.",
    },
    {
      kind: 'mcq',
      prompt: 'After building with `-ldflags "-s -w"`, what still works?',
      options: [
        'Debugging with Delve',
        '`go tool nm` symbol listings',
        'Panic stack traces with function names and line numbers',
        'DWARF-based profilers',
      ],
      answer: 2,
      explanation: "The runtime has its own PC→function/line tables that are never stripped. The symbol table (-s) and DWARF (-w) are what debuggers and nm use.",
    },
    {
      kind: 'mcq',
      prompt: 'You build at a commit tagged `v2.0.1` with Go 1.27 and no `-ldflags`. What does `info.Main.Version` from `debug.ReadBuildInfo` report?',
      options: ['`(devel)`', '`v2.0.1`', 'An empty string', 'The Go version'],
      answer: 1,
      explanation: "Since Go 1.24 the go command stamps the main module's version from VCS: the tag at a tagged, clean commit, a pseudo-version otherwise, with `+dirty` for uncommitted changes.",
    },
    {
      kind: 'findbug',
      prompt: 'CI builds with `go build -ldflags "-X main.Version=$TAG"`, but every binary reports `dev`. Click the line responsible.',
      code: `package main

import "fmt"

var Version = defaultVersion()

func defaultVersion() string { return "dev" }

func main() {
	fmt.Println(Version)
}`,
      bugLines: [5],
      explanation: "The linker does set the variable's initial data, but the initializer `defaultVersion()` runs at startup and overwrites it. Use `var Version = \"dev\"`.",
    },
  ],
  exercises: [
    {
      id: 'l6-linker-flags-ex1',
      title: 'A --version string',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `VersionString(injected string, info *debug.BuildInfo) string` for a `--version` flag. Rules:",
        "1. The version is `injected` if it is not empty, else `info.Main.Version` unless that is empty or `(devel)`, else `devel`.\n2. If the `vcs.revision` setting exists, append ` (` + its first 7 characters + `)`; if `vcs.modified` is `true`, write ` (abc1234, modified)` instead.\n3. `info` may be nil (no build info): then use only rule 1 with `devel` as the fallback.",
        "Examples: `v1.4.2 (e31b177)`, `devel (e31b177, modified)`, `v2.0.0`.",
      ),
      starter: `package main

import (
	"fmt"
	"runtime/debug"
)

var version string // set with -ldflags "-X main.version=..."

// VersionString formats the version for --version.
func VersionString(injected string, info *debug.BuildInfo) string {
	// TODO
	return ""
}

func main() {
	info, _ := debug.ReadBuildInfo()
	fmt.Println(VersionString(version, info))
}`,
      solution: `package main

import (
	"fmt"
	"runtime/debug"
)

var version string // set with -ldflags "-X main.version=..."

// VersionString formats the version for --version.
func VersionString(injected string, info *debug.BuildInfo) string {
	v := injected
	if v == "" && info != nil && info.Main.Version != "" && info.Main.Version != "(devel)" {
		v = info.Main.Version
	}
	if v == "" {
		v = "devel"
	}
	if info == nil {
		return v
	}
	var rev string
	modified := false
	for _, s := range info.Settings {
		switch s.Key {
		case "vcs.revision":
			rev = s.Value
		case "vcs.modified":
			modified = s.Value == "true"
		}
	}
	if rev == "" {
		return v
	}
	if len(rev) > 7 {
		rev = rev[:7]
	}
	if modified {
		return fmt.Sprintf("%s (%s, modified)", v, rev)
	}
	return fmt.Sprintf("%s (%s)", v, rev)
}

func main() {
	info, _ := debug.ReadBuildInfo()
	fmt.Println(VersionString(version, info))
}`,
      hints: [
        "Decide the version first, then look for the two settings in `info.Settings` (a slice of `debug.BuildSetting{Key, Value}`).",
        "Guard against `info == nil` before touching `info.Main` or `info.Settings`.",
        "Shorten the revision with `rev[:7]` only if it's longer than 7.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"runtime/debug"
	"testing"
)

func bi(mainVersion string, settings ...string) *debug.BuildInfo {
	info := &debug.BuildInfo{Main: debug.Module{Path: "example.com/app", Version: mainVersion}}
	for i := 0; i+1 < len(settings); i += 2 {
		info.Settings = append(info.Settings, debug.BuildSetting{Key: settings[i], Value: settings[i+1]})
	}
	return info
}

func TestVersionString(t *testing.T) {
	rev := "e31b1772ee9821bf8dd0fcccf42707908bf8c3cd"
	cases := []struct {
		name     string
		injected string
		info     *debug.BuildInfo
		want     string
	}{
		{"tagged", "", bi("v1.4.2", "vcs.revision", rev, "vcs.modified", "false"), "v1.4.2 (e31b177)"},
		{"injected wins", "v9.9.9", bi("v1.4.2", "vcs.revision", rev), "v9.9.9 (e31b177)"},
		{"devel dirty", "", bi("(devel)", "vcs.revision", rev, "vcs.modified", "true"), "devel (e31b177, modified)"},
		{"no vcs", "", bi("v2.0.0"), "v2.0.0"},
		{"nil info", "", nil, "devel"},
		{"nil info injected", "v3", nil, "v3"},
		{"short rev", "", bi("", "vcs.revision", "abc"), "devel (abc)"},
	}
	for _, c := range cases {
		if got := VersionString(c.injected, c.info); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}`,
      },
      expectedOutputDescription: '`TestVersionString` passes.',
    },
    {
      id: 'l6-linker-flags-ex2',
      title: 'Parse go version -m',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Release tooling often parses `go version -m` output. Implement `BuildSettings(out string) map[string]string` that collects the `build` lines into a map. Each such line is a tab, `build`, a tab, then `key=value`; split at the **first** `=` (values like `-ldflags=-X main.v=1` contain more). Ignore all other lines.",
        fence(`app: go1.27.5
	path	example.com/app
	mod	example.com/app	v1.4.2
	build	-ldflags="-X main.version=v1.4.2"
	build	GOOS=linux
	build	vcs.modified=false`, 'text'),
      ),
      starter: `package main

import "fmt"

// BuildSettings returns the key=value pairs from the "build" lines.
func BuildSettings(out string) map[string]string {
	// TODO
	return nil
}

func main() {
	fmt.Println(BuildSettings("app: go1.27.5\\n\\tbuild\\tGOOS=linux\\n"))
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

// BuildSettings returns the key=value pairs from the "build" lines.
func BuildSettings(out string) map[string]string {
	m := make(map[string]string)
	for line := range strings.Lines(out) {
		rest, ok := strings.CutPrefix(strings.TrimRight(line, "\\n"), "\\tbuild\\t")
		if !ok {
			continue
		}
		if k, v, ok := strings.Cut(rest, "="); ok {
			m[k] = v
		}
	}
	return m
}

func main() {
	fmt.Println(BuildSettings("app: go1.27.5\\n\\tbuild\\tGOOS=linux\\n"))
}`,
      hints: [
        "Iterate over lines with `strings.Lines` (Go 1.24) or `strings.Split(out, \"\\n\")`.",
        "`strings.CutPrefix(line, \"\\tbuild\\t\")` both checks and removes the prefix.",
        "`strings.Cut(rest, \"=\")` splits at the first `=` only.",
      ],
      check: {
        type: 'test',
        testCode: `package main

import (
	"maps"
	"testing"
)

const out = "app: go1.27.5\\n" +
	"\\tpath\\texample.com/app\\n" +
	"\\tmod\\texample.com/app\\tv1.4.2\\t\\n" +
	"\\tbuild\\t-buildmode=exe\\n" +
	"\\tbuild\\t-ldflags=\\"-X main.version=v1.4.2\\"\\n" +
	"\\tbuild\\tGOOS=linux\\n" +
	"\\tbuild\\tvcs.modified=false\\n"

func TestBuildSettings(t *testing.T) {
	want := map[string]string{
		"-buildmode":   "exe",
		"-ldflags":     "\\"-X main.version=v1.4.2\\"",
		"GOOS":         "linux",
		"vcs.modified": "false",
	}
	if got := BuildSettings(out); !maps.Equal(got, want) {
		t.Fatalf("got %v\\nwant %v", got, want)
	}
	if got := BuildSettings(""); len(got) != 0 {
		t.Fatalf("empty input should give an empty map, got %v", got)
	}
}`,
      },
      expectedOutputDescription: '`TestBuildSettings` passes.',
    },
  ],
  summary: [
    'The linker joins packages into one binary, drops unreachable code, and embeds runtime tables.',
    '-ldflags "-X importpath.name=value" sets package-level string vars; consts, function-call initializers and typos are silently ignored.',
    '-s -w strips the symbol table and DWARF (about a third smaller here); stack traces still work.',
    'Build info (modules, settings, VCS revision) is embedded automatically; read it with debug.ReadBuildInfo or go version -m.',
    'Since Go 1.24 the main module version is stamped from VCS tags, so a tagged build knows its version without -X.',
  ],
  furtherReading: [
    { title: 'cmd/link documentation', url: 'https://pkg.go.dev/cmd/link', kind: 'official' },
    { title: 'runtime/debug.ReadBuildInfo', url: 'https://pkg.go.dev/runtime/debug#ReadBuildInfo', kind: 'package' },
    { title: 'Go 1.24 release notes (main module version from VCS)', url: 'https://go.dev/doc/go1.24', kind: 'official' },
    { title: 'Go 1.18 release notes (embedded build information)', url: 'https://go.dev/doc/go1.18', kind: 'official' },
  ],
  thinking: {
    model:
      'A binary should be able to answer "what am I and where did I come from?" on its own, long after the build machine is gone. The linker writes that label: build info and VCS data automatically, a version string with `-X` when you ask, while `-s -w` decides how much debugging help ships inside.',
    questions: [
      'When this binary misbehaves in production, how will we know which commit and settings built it?',
      'Is the go command already embedding what I need (module version, vcs.revision, vcs.modified)?',
      'Is the `-X` target a package-level string variable named by its full import path?',
      'Do we need DWARF on the target for debuggers, or is a smaller binary worth more?',
      'Is the build reproducible, with no timestamps or machine-specific values injected?',
    ],
    approach: [
      'Run `go version -m` on an existing binary to see what is already embedded.',
      'Read `debug.ReadBuildInfo` at startup and expose the version and revision in logs, a version endpoint and metric labels.',
      'Add `-X` only for values the go command cannot know (release channel, CI build number), targeting a var, never a const.',
      'Check the stamp in CI by running the built binary, because `-X` fails silently.',
      'Decide on `-s -w` per artefact: strip shipped images when size matters, keep symbols where you debug.',
    ],
    rulesOfThumb: [
      'Prefer build info to `-X` for version and commit; it cannot drift from the source and needs no flags.',
      'Every `-X` needs a test or CI check, since a typo in the path still builds and stamps nothing.',
      'Stripping saves size, not secrets: strings, type names and function names remain readable.',
      'Avoid injecting build timestamps; they break reproducible builds and the build cache.',
    ],
    misconceptions: [
      {
        myth: '`-s -w` makes stack traces useless.',
        reality:
          "The runtime keeps its own PC-to-line tables, so panics still show functions and lines; what you lose is DWARF for debuggers such as Delve.",
      },
      {
        myth: '`-X` can set any variable or constant.',
        reality:
          'It sets only package-level string variables that are uninitialized or initialized to a constant string; anything else is silently ignored.',
      },
    ],
    models: ['data-outlives-code', 'what-if-it-fails', 'short-feedback-loops'],
  },
}
